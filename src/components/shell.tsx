"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Clock, Compass, Inbox, KanbanSquare, LayoutDashboard, RotateCcw, Search, Settings, Sparkles, Zap } from "lucide-react";
import { useServerClock } from "@/lib/api";
import { OpsProvider, useOps } from "@/lib/ops";
import { cn, fmtDuration } from "@/lib/format";
import { CommandPalette } from "./command";
import { DemoGuide } from "./demo-guide";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <OpsProvider>
      <Shell>{children}</Shell>
      <CommandPalette />
      <DemoGuide />
    </OpsProvider>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { metrics, setPaletteOpen, advanceClock, resetClock, guideOpen, setGuideOpen } = useOps();
  const nowMs = useServerClock(metrics?.serverNow);
  const offset = metrics?.clockOffsetMs ?? 0;
  const t = metrics?.totals;

  // Badges point at what needs a human: emails awaiting review, tickets past their SLA.
  const nav = [
    { href: "/", label: "Dashboard", icon: LayoutDashboard, badge: null as null | { n: number; tone: "red" | "amber" | "zinc"; title: string } },
    {
      href: "/inbox",
      label: "Inbox",
      icon: Inbox,
      badge: t?.needsReview ? { n: t.needsReview, tone: "amber" as const, title: "Emails waiting for human review" } : t?.pending ? { n: t.pending, tone: "zinc" as const, title: "Emails being analysed" } : null,
    },
    { href: "/board", label: "Action Board", icon: KanbanSquare, badge: t?.breachedOpen ? { n: t.breachedOpen, tone: "red" as const, title: "Open tickets past their SLA" } : null },
    { href: "/settings", label: "Settings", icon: Settings, badge: null },
  ];
  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href) || (href === "/board" && path.startsWith("/tickets")));

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r border-zinc-200 bg-white md:flex">
        <div className="flex h-14 items-center gap-2 border-b border-zinc-100 px-4">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-zinc-900 text-white">
            <Zap className="h-4 w-4" />
          </div>
          <div>
            <div className="text-[13px] font-semibold leading-tight">Triage</div>
            <div className="text-[11px] leading-tight text-zinc-500">Support operations</div>
          </div>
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
          <button
            onClick={() => setGuideOpen(!guideOpen)}
            className={cn("flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 font-medium", guideOpen ? "bg-blue-50 text-blue-700" : "text-zinc-600 hover:bg-zinc-50")}
          >
            <Compass className="h-3.5 w-3.5" /> {guideOpen ? "Hide demo guide" : "Demo guide"}
          </button>
          <div className="flex items-center gap-1.5 text-zinc-500">
            <Sparkles className="h-3.5 w-3.5" />
            {metrics ? metrics.aiMode === "ai" ? <span>AI analysis on</span> : <span className="text-amber-700">Rules-only mode (no AI key)</span> : <span>Checking AI…</span>}
          </div>
          <div className="rounded-md border border-zinc-200 p-1.5">
            <div className="flex items-center gap-1.5 text-zinc-600">
              <Clock className="h-3.5 w-3.5" />
              <span className="tabular font-medium">{metrics ? new Date(nowMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—"}</span>
              {offset !== 0 && <span className="ml-auto rounded bg-amber-100 px-1 font-semibold text-amber-800">+{fmtDuration(offset)}</span>}
            </div>
            <div className="mt-1.5 flex gap-1">
              {[60, 180].map((m) => (
                <button key={m} onClick={() => void advanceClock(m)} className="flex-1 rounded border border-zinc-200 py-0.5 font-medium text-zinc-700 hover:bg-zinc-50" title={`Move the demo clock forward ${m / 60}h`}>
                  +{m / 60}h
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
