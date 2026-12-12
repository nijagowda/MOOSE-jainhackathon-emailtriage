"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2, Circle, Compass, X } from "lucide-react";
import { api } from "@/lib/api";
import { useOps } from "@/lib/ops";
import { cn } from "@/lib/format";
import { Button } from "./ui";

interface TicketLite {
  id: number;
  label: string;
  title: string;
  followUpCount: number;
  escalationLevel: number;
  status: string;
  incidentId: number | null;
}

/**
 * Live checklist of the moments the problem statement requires in the demo.
 * Every tick is computed from real data, never toggled by hand.
 */
export function DemoGuide() {
  const { guideOpen, setGuideOpen, metrics, loadSample, advanceClock } = useOps();
  const [tickets, setTickets] = useState<TicketLite[]>([]);

  useEffect(() => {
    if (!guideOpen) return;
    api<{ tickets: TicketLite[] }>("/api/tickets")
      .then((d) => setTickets(d.tickets))
      .catch(() => undefined);
  }, [guideOpen, metrics]);

  if (!guideOpen) return null;
  const t = metrics?.totals;
  const merged = [...tickets].sort((a, b) => b.followUpCount - a.followUpCount)[0];
  const escalated = tickets.find((x) => x.escalationLevel >= 2 && x.status !== "resolved") ?? tickets.find((x) => x.escalationLevel >= 1);
  const resolved = tickets.find((x) => x.status === "resolved");
  const incident = tickets.find((x) => x.incidentId != null);

  const steps: Array<{ done: boolean; title: string; detail: string; action?: React.ReactNode }> = [
    {
      done: (t?.emailsReceived ?? 0) > 0,
      title: "Ingest the inbox",
      detail: t?.emailsReceived ? `${t.emailsProcessed}/${t.emailsReceived} emails analysed` : "Load the sample inbox (or paste / upload).",
      action: !t?.emailsReceived && (
        <Button size="sm" variant="primary" onClick={() => void loadSample()}>
          Load sample
        </Button>
      ),
    },
    {
      done: (t?.duplicatesPrevented ?? 0) > 0,
      title: "Duplicate suppressed",
      detail: t?.duplicatesPrevented ? `${t.duplicatesPrevented} exact duplicates never created tickets` : "Sent twice → stored once.",
      action: (t?.duplicatesPrevented ?? 0) > 0 && <GuideLink href="/inbox">See inbox</GuideLink>,
    },
    {
      done: (t?.followUpsMerged ?? 0) > 0,
      title: "Thread merge",
      detail: merged?.followUpCount ? `${merged.label}: ${merged.followUpCount} follow-ups merged, SLA kept` : "Follow-ups join the original ticket.",
      action: merged?.followUpCount ? <GuideLink href={`/tickets/${merged.id}`}>Open {merged.label}</GuideLink> : null,
    },
    {
      done: !!escalated && escalated.escalationLevel >= 2,
      title: "SLA breach → escalation",
      detail: escalated ? `${escalated.label} escalated (level ${escalated.escalationLevel})` : "Fast-forward the clock to breach a deadline.",
      action: (
        <div className="flex gap-1">
          {escalated && <GuideLink href={`/tickets/${escalated.id}`}>Open</GuideLink>}
          <Button size="sm" onClick={() => void advanceClock(60)} disabled={!t?.openTickets}>
            +1h clock
          </Button>
        </div>
      ),
    },
    {
      done: !!incident,
      title: "Cross-customer incident",
      detail: incident ? `${t?.openIncidents ?? 1} incident(s): similar reports linked, not merged` : "3+ customers, same problem, within 2h.",
      action: incident && <GuideLink href="/dashboard">Dashboard</GuideLink>,
    },
    {
      done: !!resolved,
      title: "Reply sent → resolved",
      detail: resolved ? `${resolved.label} resolved` : "Autopilot replies and closes routine tickets; approve the rest in Mission Control.",
      action: !resolved && <GuideLink href="/mission">Mission Control</GuideLink>,
    },
  ];
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <aside className="fixed bottom-4 right-4 z-40 w-[320px] rounded-lg border border-zinc-200 bg-white shadow-xl" aria-label="Demo guide">
      <div className="flex items-center justify-between border-b border-zinc-100 px-3 py-2">
        <div className="flex items-center gap-1.5 text-[13px] font-semibold">
          <Compass className="h-4 w-4 text-green-800" /> Demo guide
          <span className="font-normal text-zinc-400 tabular">
            {doneCount}/{steps.length}
          </span>
        </div>
        <Button variant="ghost" size="icon" onClick={() => setGuideOpen(false)} aria-label="Close demo guide">
          <X className="h-4 w-4" />
        </Button>
      </div>
      <div className="h-1 bg-zinc-100">
        <div className="h-full bg-green-800 transition-all" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      <ol className="max-h-[60vh] space-y-0.5 overflow-y-auto p-2">
        {steps.map((s) => (
          <li key={s.title} className="flex items-start gap-2 rounded-md px-1.5 py-1.5">
            {s.done ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-700" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-zinc-300" />}
            <div className="min-w-0 flex-1">
              <div className={cn("text-[12px] font-medium", s.done ? "text-zinc-900" : "text-zinc-700")}>{s.title}</div>
              <div className="text-[11px] leading-snug text-zinc-500">{s.detail}</div>
            </div>
            {s.action && <div className="shrink-0">{s.action}</div>}
          </li>
        ))}
      </ol>
    </aside>
  );
}

function GuideLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex h-7 items-center rounded-md border border-zinc-200 px-2 text-[12px] font-medium text-zinc-800 hover:bg-zinc-50">
      {children}
    </Link>
  );
}
