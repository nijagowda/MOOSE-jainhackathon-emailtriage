"use client";

import Link from "next/link";
import { Logo } from "./logo";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Building2, Clock, Compass, Headset, Inbox, KanbanSquare, LayoutDashboard, Lock, LogOut, RotateCcw, Search, Settings, Wrench, Zap } from "lucide-react";
import { TeamProvider, useTeam, type TeamRole } from "@/lib/team";
import { useServerClock } from "@/lib/api";
import { OpsProvider, useOps } from "@/lib/ops";
import { cn, fmtDuration } from "@/lib/format";
import { CommandPalette } from "./command";
import { DemoGuide } from "./demo-guide";
import { OPEN_CHECKLIST_EVENT, startTour } from "./tour";

export interface ShellAccount {
  companyName: string;
  userName: string;
  email: string;
  isDemo: boolean;
  role: TeamRole;
  opsUntil: number | null;
}

export function AppShell({ children, account }: { children: React.ReactNode; account: ShellAccount }) {
  return (
    <OpsProvider>
      <TeamProvider initialRole={account.role} isDemo={account.isDemo} initialOpsUntil={account.opsUntil}>
        <Shell account={account}>{children}</Shell>
        <CommandPalette />
        <DemoGuide />
      </TeamProvider>
    </OpsProvider>
  );
}

function Shell({ children, account }: { children: React.ReactNode; account: ShellAccount }) {
  const path = usePathname();
  const { metrics, setPaletteOpen, advanceClock, resetClock, guideOpen, setGuideOpen } = useOps();
  const nowMs = useServerClock(metrics?.serverNow);
  const offset = metrics?.clockOffsetMs ?? 0;
  const t = metrics?.totals;

  // The tour's last step offers the live proof checklist.
  useEffect(() => {
    const open = () => setGuideOpen(true);
    window.addEventListener(OPEN_CHECKLIST_EVENT, open);
    return () => window.removeEventListener(OPEN_CHECKLIST_EVENT, open);
  }, [setGuideOpen]);

  // Badges point at what needs a human: emails awaiting review, tickets past their SLA.
  const nav = [
    { href: "/mission", label: "Mission Control", icon: Zap, badge: (t?.needsYou ? { n: t.needsYou, tone: "amber" as const, title: "Decisions waiting for a person" } : null) as null | { n: number; tone: "red" | "amber" | "zinc"; title: string } },
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, badge: null },
    {
      href: "/inbox",
      label: "Inbox",
      icon: Inbox,
      badge: t?.needsReview ? { n: t.needsReview, tone: "amber" as const, title: "Emails waiting for human review" } : t?.pending ? { n: t.pending, tone: "zinc" as const, title: "Emails being analysed" } : null,
    },
    { href: "/board", label: "Action Board", icon: KanbanSquare, badge: t?.breachedOpen ? { n: t.breachedOpen, tone: "red" as const, title: "Open tickets past their SLA" } : null },
    { href: "/operations", label: "Operations", icon: Wrench, badge: t?.openIncidents ? { n: t.openIncidents, tone: "amber" as const, title: "Bugs reported by several customers, waiting on Operations" } : null },
    { href: "/settings", label: "Settings", icon: Settings, badge: null },
  ];
  const isActive = (href: string) => (path.startsWith(href) || (href === "/board" && path.startsWith("/tickets")));

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r border-zinc-200 bg-white md:flex">
        <div className="flex h-14 items-center border-b border-zinc-100 px-4">
          <Logo subtitle="Support operations" />
        </div>
        <div className="p-2 pb-0">
          <button
            onClick={() => setPaletteOpen(true)}
            className="flex h-8 w-full items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 text-[12px] text-zinc-500 hover:bg-zinc-100"
          >
            <Search className="h-3.5 w-3.5" /> Search…
            <kbd className="ml-auto rounded border border-zinc-200 bg-white px-1 text-[10px]">⌘K</kbd>
          </button>
        </div>
        <nav className="flex-1 space-y-0.5 p-2">
          {nav.map(({ href, label, icon: Icon, badge }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium",
                isActive(href) ? "bg-zinc-100 text-zinc-900" : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900",
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
              {badge && (
                <span
                  title={badge.title}
                  className={cn(
                    "ml-auto min-w-[20px] rounded-full px-1.5 text-center text-[11px] font-semibold tabular",
                    badge.tone === "red" ? "bg-red-100 text-red-700" : badge.tone === "amber" ? "bg-amber-100 text-amber-800" : "bg-zinc-100 text-zinc-600",
                  )}
                >
                  {badge.n}
                </span>
              )}
            </Link>
          ))}
        </nav>
        <div className="space-y-2.5 border-t border-zinc-100 p-3 text-[11px]">
          <TeamSwitch />

          {/* Demo tools: the clock moves deadlines forward so escalations can be shown live. */}
          <div className="rounded-xl bg-zinc-50 p-2 ring-1 ring-inset ring-zinc-200/70">
            <div className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-zinc-400" aria-hidden />
              <span className="tabular text-[12px] font-semibold text-zinc-800" title="Demo clock: move it forward to see deadlines escalate">
                {metrics ? new Date(nowMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}
              </span>
              {offset !== 0 && <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800">+{fmtDuration(offset)}</span>}
              <button
                onClick={() => (guideOpen ? setGuideOpen(false) : startTour("mission"))}
                title={guideOpen ? "Hide the proof checklist" : "Guided tour of every screen"}
                aria-label={guideOpen ? "Hide the proof checklist" : "Start the guided tour"}
                className={cn("ml-auto flex h-6 w-6 items-center justify-center rounded-full transition", guideOpen ? "bg-green-800 text-white" : "text-zinc-500 hover:bg-white hover:text-zinc-900")}
              >
                <Compass className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-1.5 flex gap-1">
              {[60, 180, 1440].map((m) => (
                <button key={m} onClick={() => void advanceClock(m)} className="h-6 flex-1 rounded-full bg-white text-[11px] font-medium text-zinc-700 ring-1 ring-inset ring-zinc-200 transition hover:ring-zinc-300" title={`Move the demo clock forward ${m === 1440 ? "1 day" : `${m / 60}h`}`}>
                  {m === 1440 ? "+1d" : `+${m / 60}h`}
                </button>
              ))}
              <button onClick={() => void resetClock()} disabled={offset === 0} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-zinc-600 ring-1 ring-inset ring-zinc-200 transition hover:ring-zinc-300 disabled:opacity-40" title="Back to real time" aria-label="Reset demo clock">
                <RotateCcw className="h-3 w-3" />
              </button>
            </div>
          </div>

          <AccountBox account={account} ai={metrics ? (metrics.aiMode === "ai" ? "on" : "rules") : "checking"} />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white md:hidden">
          <div className="flex h-12 items-center gap-2 px-3">
            <Logo href="/mission" />
            <span className="flex-1" />
            <PhoneTeamToggle />
            <button onClick={() => setPaletteOpen(true)} className="rounded-full p-2 text-zinc-500 hover:bg-zinc-100" aria-label="Search">
              <Search className="h-4 w-4" />
            </button>
            <button onClick={() => void signOut()} className="rounded-full p-2 text-zinc-500 hover:bg-zinc-100" aria-label="Sign out">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
          <nav aria-label="Sections" className="flex gap-1 overflow-x-auto px-2 pb-2 [scrollbar-width:none]">
            {nav.map(({ href, label, badge }) => (
              <Link key={href} href={href} className={cn("flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium", isActive(href) ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-600")}>
                {label}
                {badge && <span className={cn("rounded-full px-1 text-[10px] font-semibold", badge.tone === "red" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800")}>{badge.n}</span>}
              </Link>
            ))}
          </nav>
        </header>
        <main className="mx-auto w-full min-w-0 max-w-[1400px] flex-1 px-4 py-5 md:px-5 md:py-6">{children}</main>
      </div>
    </div>
  );
}

/** Demo role switch: work as the Support team or the Operations team (saved per login session). */
function TeamSwitch() {
  const { role, switching, setRole, isDemo, opsUntil } = useTeam();
  const opts: Array<{ r: TeamRole; label: string; icon: typeof Headset }> = [
    { r: "support", label: "Support", icon: Headset },
    { r: "operations", label: "Operations", icon: Wrench },
  ];
  return (
    <div title={isDemo ? "Demo: switch teams freely. In a company account, Operations asks for your password." : undefined}>
      <div role="radiogroup" aria-label="Working as team" className="grid grid-cols-2 gap-0.5 rounded-full bg-zinc-100 p-0.5">
        {opts.map(({ r, label, icon: Icon }) => (
          <button
            key={r}
            role="radio"
            aria-checked={role === r}
            disabled={switching}
            onClick={() => void setRole(r)}
            className={cn(
              "inline-flex h-7 items-center justify-center gap-1 rounded-full px-1.5 text-[12px] font-medium transition disabled:opacity-60",
              role === r ? (r === "operations" ? "bg-green-800 text-white shadow-sm" : "bg-white text-zinc-900 shadow-sm") : "text-zinc-500 hover:text-zinc-900",
            )}
          >
            <Icon className="h-3.5 w-3.5" /> {label}
            {r === "operations" && !isDemo && role !== "operations" && <Lock className="h-2.5 w-2.5 opacity-60" aria-label="asks for your password" />}
          </button>
        ))}
      </div>
      {!isDemo && role === "operations" && opsUntil && (
        <p className="mt-1 flex items-center justify-center gap-1 text-[10px] text-zinc-400">
          <Lock className="h-2.5 w-2.5" /> Operations until <LocalTime ms={opsUntil} />
        </p>
      )}
    </div>
  );
}

function AccountBox({ account, ai }: { account: ShellAccount; ai: "on" | "rules" | "checking" }) {
  const [busy, setBusy] = useState(false);
  const initials = account.companyName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  const aiText = ai === "on" ? "AI on" : ai === "rules" ? "Rules only" : "Checking AI";
  return (
    <div className="flex items-center gap-2 px-0.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-green-800 text-[11px] font-semibold text-white" aria-hidden>
        {initials || <Building2 className="h-3.5 w-3.5" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <span className="truncate text-[12px] font-semibold text-zinc-900" title={account.companyName}>
            {account.companyName}
          </span>
        </div>
        <div
          className="flex items-center gap-1 text-zinc-500"
          title={ai === "rules" ? "No AI key answered: emails are sorted by the built-in rules" : ai === "on" ? `Emails are read by AI · signed in as ${account.userName} (${account.email})` : undefined}
        >
          <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", ai === "on" ? "bg-green-600" : ai === "rules" ? "bg-amber-500" : "bg-zinc-300")} />
          <span className="truncate">{aiText}</span>
          {account.isDemo && <span className="ml-0.5 shrink-0 rounded-full bg-amber-100 px-1.5 text-[9px] font-semibold text-amber-800">DEMO</span>}
        </div>
      </div>
      <button
        onClick={() => {
          setBusy(true);
          void signOut();
        }}
        disabled={busy}
        title={account.isDemo ? "Exit demo" : "Sign out"}
        aria-label={account.isDemo ? "Exit demo" : "Sign out"}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-50"
      >
        <LogOut className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

const noSubscribe = () => () => {};
/** A time in the visitor's own clock and locale. Rendered in the browser only, so server and client HTML always match. */
function LocalTime({ ms }: { ms: number }) {
  const client = useSyncExternalStore(noSubscribe, () => true, () => false);
  return <>{client ? new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}</>;
}

async function signOut() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full reload clears every cached page of the old account
  window.location.assign("/login");
}

/** Phone header: one tap switches team (Operations still asks for the password). */
function PhoneTeamToggle() {
  const { role, switching, setRole } = useTeam();
  const ops = role === "operations";
  return (
    <button
      onClick={() => setRole(ops ? "support" : "operations")}
      disabled={switching}
      aria-label={ops ? "Working as Operations. Switch to Support" : "Working as Support. Switch to Operations"}
      className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold", ops ? "bg-green-800 text-white" : "bg-zinc-100 text-zinc-700")}
    >
      {ops ? <Wrench className="h-3 w-3" /> : <Headset className="h-3 w-3" />}
      {ops ? "Operations" : "Support"}
    </button>
  );
}
