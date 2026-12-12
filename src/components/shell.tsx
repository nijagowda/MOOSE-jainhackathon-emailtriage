"use client";

import Link from "next/link";
import { Logo } from "./logo";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Building2, Clock, Compass, Headset, Inbox, KanbanSquare, LayoutDashboard, LogOut, RotateCcw, Search, Settings, Sparkles, Wrench, Zap } from "lucide-react";
import { TeamProvider, useTeam, type TeamRole } from "@/lib/team";
import { useServerClock } from "@/lib/api";
import { OpsProvider, useOps } from "@/lib/ops";
import { cn, fmtDuration } from "@/lib/format";
import { CommandPalette } from "./command";
import { DemoGuide } from "./demo-guide";

export interface ShellAccount {
  companyName: string;
  userName: string;
  email: string;
  isDemo: boolean;
  role: TeamRole;
}

export function AppShell({ children, account }: { children: React.ReactNode; account: ShellAccount }) {
  return (
    <OpsProvider>
      <TeamProvider initialRole={account.role}>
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
        <div className="space-y-2 border-t border-zinc-100 p-3 text-[11px]">
          <TeamSwitch />
          <AccountBox account={account} />
          <button
            onClick={() => setGuideOpen(!guideOpen)}
            className={cn("flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 font-medium", guideOpen ? "bg-green-50 text-green-800" : "text-zinc-600 hover:bg-zinc-50")}
          >
            <Compass className="h-3.5 w-3.5" /> {guideOpen ? "Hide demo guide" : "Demo guide"}
          </button>
          <div className="flex items-center gap-1.5 text-zinc-500">
            <Sparkles className="h-3.5 w-3.5" />
            {metrics ? metrics.aiMode === "ai" ? <span>AI analysis on{metrics.totals.autopilotOn ? " · autopilot on" : ""}</span> : <span className="text-amber-700">Rules-only mode (no AI key)</span> : <span>Checking AI…</span>}
          </div>
          <div className="rounded-md border border-zinc-200 p-1.5">
            <div className="flex items-center gap-1.5 text-zinc-600">
              <Clock className="h-3.5 w-3.5" />
              <span className="tabular font-medium">{metrics ? new Date(nowMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—"}</span>
              {offset !== 0 && <span className="ml-auto rounded bg-amber-100 px-1 font-semibold text-amber-800">+{fmtDuration(offset)}</span>}
            </div>
            <div className="mt-1.5 flex gap-1">
              {[60, 180, 1440].map((m) => (
                <button key={m} onClick={() => void advanceClock(m)} className="flex-1 rounded border border-zinc-200 py-0.5 font-medium text-zinc-700 hover:bg-zinc-50" title={`Move the demo clock forward ${m / 60}h`}>
                  {m === 1440 ? "+1d" : `+${m / 60}h`}
                </button>
              ))}
              <button onClick={() => void resetClock()} disabled={offset === 0} className="rounded border border-zinc-200 px-1.5 py-0.5 text-zinc-600 hover:bg-zinc-50 disabled:opacity-40" title="Reset to real time" aria-label="Reset demo clock">
                <RotateCcw className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 items-center gap-1 border-b border-zinc-200 bg-white px-3 md:hidden">
          {nav.map(({ href, label, badge }) => (
            <Link key={href} href={href} className={cn("flex items-center gap-1 rounded px-2 py-1 text-xs font-medium", isActive(href) ? "bg-zinc-100" : "text-zinc-600")}>
              {label}
              {badge && <span className={cn("rounded-full px-1 text-[10px] font-semibold", badge.tone === "red" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800")}>{badge.n}</span>}
            </Link>
          ))}
          <button onClick={() => setPaletteOpen(true)} className="ml-auto rounded p-1.5 text-zinc-500" aria-label="Search">
            <Search className="h-4 w-4" />
          </button>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-5 py-6">{children}</main>
      </div>
    </div>
  );
}

/** Demo role switch: work as the Support team or the Operations team (saved per login session). */
function TeamSwitch() {
  const { role, switching, setRole } = useTeam();
  const opts: Array<{ r: TeamRole; label: string; icon: typeof Headset }> = [
    { r: "support", label: "Support", icon: Headset },
    { r: "operations", label: "Operations", icon: Wrench },
  ];
  return (
    <div>
      <div className="mb-1 px-0.5 font-medium text-zinc-500">Working as</div>
      <div role="radiogroup" aria-label="Working as team" className="grid grid-cols-2 gap-0.5 rounded-md bg-[#F3F4F6] p-0.5">
        {opts.map(({ r, label, icon: Icon }) => (
          <button
            key={r}
            role="radio"
            aria-checked={role === r}
            disabled={switching}
            onClick={() => void setRole(r)}
            className={cn(
              "inline-flex items-center justify-center gap-1 rounded px-1.5 py-1 font-medium transition-colors disabled:opacity-60",
              role === r ? (r === "operations" ? "bg-green-800 text-white shadow-sm" : "bg-white text-zinc-900 shadow-sm") : "text-zinc-600 hover:text-zinc-900",
            )}
          >
            <Icon className="h-3 w-3" /> {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function AccountBox({ account }: { account: ShellAccount }) {
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    window.location.assign("/login");
  }
  return (
    <div className="rounded-md bg-[#F3F4F6] px-2 py-1.5">
      <div className="flex items-center gap-1.5">
        <Building2 className="h-3.5 w-3.5 shrink-0 text-green-800" aria-hidden />
        <span className="truncate text-[12px] font-semibold text-zinc-900" title={account.companyName}>
          {account.companyName}
        </span>
        {account.isDemo && <span className="ml-auto shrink-0 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800">DEMO</span>}
      </div>
      <div className="mt-0.5 flex items-center justify-between gap-2">
        <span className="truncate text-zinc-500" title={account.email}>
          {account.userName}
        </span>
        <button onClick={() => void signOut()} disabled={busy} className="inline-flex shrink-0 items-center gap-1 font-medium text-zinc-600 hover:text-zinc-900 disabled:opacity-50">
          <LogOut className="h-3 w-3" /> {account.isDemo ? "Exit demo" : "Sign out"}
        </button>
      </div>
    </div>
  );
}
