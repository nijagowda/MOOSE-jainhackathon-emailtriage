"use client";

import Link from "next/link";
import { useState } from "react";
import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, AlertTriangle, ChevronRight, Compass, Inbox, Radar, Upload } from "lucide-react";
import { Card, CardHeader, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui";
import { PriorityBadge } from "@/components/badges";
import { SlaCountdown } from "@/components/sla";
import { TicketDrawer } from "@/components/ticket-drawer";
import { useApi, useServerClock } from "@/lib/api";
import { useOps } from "@/lib/ops";
import { CATEGORY_LABEL, cn, fmtDateTime, fmtRelative, liveSlaState, type Category, type Urgency } from "@/lib/format";

interface TicketLite {
  id: number;
  label: string;
  title: string;
  priority: Urgency;
  priorityRank: number;
  status: string;
  customerName: string | null;
  customerEmail: string;
  createdAt: number;
  slaDeadline: number;
  resolvedAt: number | null;
}

interface Metrics {
  serverNow: number;
  clockOffsetMs: number;
  aiMode: "ai" | "rules_only";
  totals: Record<string, number | null>;
  categoryDistribution: Record<Category, number>;
  priorityDistribution: Record<Urgency, number>;
  statusDistribution: Record<string, number>;
  ai: { byProvider: Record<string, number>; avgLatencyMs: number | null };
  recentActivity: Array<{ id: number; ticketId: number | null; ticketLabel: string | null; title: string | null; type: string; actor: string; message: string; createdAt: number }>;
  incidents: Array<{ id: number; title: string; severity: Urgency; affectedCustomers: number; firstReportedAt: number; suggestedInvestigation: string; tickets: Array<{ id: number; label: string }> }>;
  progress: { running: boolean; total: number; done: number };
}

function Kpi({ label, value, hint, tone, href }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "red" | "amber" | "green"; href?: string }) {
  const body = (
    <div className={cn("h-full rounded-lg border bg-white px-4 py-3", tone === "red" ? "border-red-200" : tone === "amber" ? "border-amber-200" : "border-zinc-200", href && "hover:border-zinc-300")}>
      <div className="text-xs font-medium text-zinc-500">{label}</div>
      <div className={cn("mt-1 text-2xl font-semibold tracking-tight tabular", tone === "red" ? "text-red-700" : tone === "green" ? "text-green-800" : "text-zinc-900")}>{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-zinc-500">{hint}</div>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

function HBar({ data, color, unit }: { data: Array<{ name: string; value: number }>; color: string; unit: string }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (total === 0) return <EmptyState title="No data yet" />;
  return (
    <div style={{ height: data.length * 40 + 16 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 40, bottom: 4, left: 4 }} barCategoryGap={10}>
          <XAxis type="number" hide allowDecimals={false} />
          <YAxis type="category" dataKey="name" width={120} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "#52525b" }} />
          <Tooltip cursor={{ fill: "#f4f4f5" }} formatter={(v) => [`${v} ${unit}`, ""]} separator="" contentStyle={{ fontSize: 12, borderRadius: 6, borderColor: "#e4e4e7" }} />
          <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false}>
            {data.map((d) => (
              <Cell key={d.name} fill={color} />
            ))}
            <LabelList dataKey="value" position="right" style={{ fontSize: 12, fill: "#3f3f46" }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function DashboardPage() {
  const { data: m, error, loading, reload } = useApi<Metrics>("/api/metrics", 5000);
  const tk = useApi<{ serverNow: number; tickets: TicketLite[] }>("/api/tickets", 10_000);
  const nowMs = useServerClock(tk.data?.serverNow);
  const { loadSample, setGuideOpen } = useOps();
  const [openId, setOpenId] = useState<number | null>(null);
  const [loadingSample, setLoadingSample] = useState(false);

  if (loading && !m)
    return (
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-20" />
        ))}
      </div>
    );

  const t = m?.totals ?? {};
  const empty = m && (t.emailsReceived ?? 0) === 0;

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="Live figures computed from the database. Nothing here is static."
        actions={
          m?.progress.running ? (
            <div className="w-48">
              <div className="mb-1 text-right text-xs text-zinc-500 tabular">
                Analysing {m.progress.done}/{m.progress.total}…
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
                <div className="h-full bg-green-800 transition-all" style={{ width: `${(m.progress.done / Math.max(1, m.progress.total)) * 100}%` }} />
              </div>
            </div>
          ) : null
        }
      />
      {error && <ErrorBanner message={error} onRetry={reload} />}

      {empty ? (
        <Card className="p-6">
          <h2 className="text-base font-semibold text-zinc-900">Get started</h2>
          <p className="mt-1 text-[13px] text-zinc-500">Bring emails in. Each one is classified, de-duplicated, threaded and given an SLA automatically.</p>
          <div className="mt-5 grid gap-3 md:grid-cols-3">
            <button
              disabled={loadingSample}
              onClick={async () => {
                setLoadingSample(true);
                await loadSample();
                setLoadingSample(false);
                void reload();
              }}
              className="group rounded-lg border border-green-200 bg-green-50/50 p-4 text-left hover:border-green-600 disabled:opacity-60"
            >
              <Inbox className="h-5 w-5 text-green-800" />
              <div className="mt-2 text-[13px] font-semibold text-zinc-900">{loadingSample ? "Loading…" : "Load sample inbox"}</div>
              <div className="mt-0.5 text-xs text-zinc-500">101 realistic emails with follow-ups, duplicates, an outage and SLA breaches.</div>
            </button>
            <Link href="/inbox" className="rounded-lg border border-zinc-200 p-4 hover:border-zinc-300">
              <Upload className="h-5 w-5 text-zinc-600" />
              <div className="mt-2 text-[13px] font-semibold text-zinc-900">Paste or upload</div>
              <div className="mt-0.5 text-xs text-zinc-500">Paste a raw email, or upload a CSV / JSON file of emails.</div>
            </Link>
            <button onClick={() => setGuideOpen(true)} className="rounded-lg border border-zinc-200 p-4 text-left hover:border-zinc-300">
              <Compass className="h-5 w-5 text-zinc-600" />
              <div className="mt-2 text-[13px] font-semibold text-zinc-900">Open the demo guide</div>
              <div className="mt-0.5 text-xs text-zinc-500">A live checklist: duplicates, thread merges, SLA escalation, incidents.</div>
            </button>
          </div>
        </Card>
      ) : (
        m && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
              <Kpi label="Emails processed" value={t.emailsProcessed} hint={`${t.pending ?? 0} pending · ${t.failed ?? 0} failed`} href="/inbox" />
              <Kpi label="Open tickets" value={t.openTickets} hint={`${t.needsReview ?? 0} emails need review`} href="/board" />
              <Kpi label="Critical open" value={t.criticalOpen} tone={(t.criticalOpen ?? 0) > 0 ? "red" : undefined} hint="effective priority" href="/board" />
              <Kpi label="Resolved" value={t.resolved} tone="green" />
              <Kpi label="Duplicates prevented" value={t.duplicatesPrevented} hint="exact duplicates suppressed" />
              <Kpi label="Follow-ups merged" value={t.followUpsMerged} hint="into existing tickets" />
              <Kpi label="SLA breaches" value={t.slaBreaches} tone={(t.slaBreaches ?? 0) > 0 ? "red" : undefined} hint={`${t.atRisk ?? 0} at risk now`} />
              <Kpi label="SLA compliance" value={t.slaCompliance == null ? "—" : `${t.slaCompliance}%`} hint={t.slaEvaluated ? `of ${t.slaEvaluated} decided tickets` : "no tickets decided yet"} />
            </div>

            <NeedsAttention tickets={tk.data?.tickets ?? []} nowMs={nowMs} onOpen={setOpenId} />

            {m.incidents.length > 0 && (
              <Card className="border-red-200">
                <CardHeader title={<span className="flex items-center gap-1.5 text-red-800"><Radar className="h-4 w-4" /> Emerging incidents</span>} subtitle="Several different customers reporting the same problem. Tickets stay separate and are linked." />
                <div className="divide-y divide-zinc-100">
                  {m.incidents.map((i) => (
                    <div key={i.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[13px] font-medium">
                          <span className="font-mono text-xs text-zinc-500">INC-{i.id}</span>
                          {i.title}
                        </div>
                        <div className="mt-1 text-xs text-zinc-500">
                          {i.affectedCustomers} customers affected · first reported {fmtDateTime(i.firstReportedAt)} · {i.suggestedInvestigation}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {i.tickets.map((tk) => (
                            <Link key={tk.id} href={`/tickets/${tk.id}`} className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] text-zinc-700 hover:bg-zinc-200">
                              {tk.label}
                            </Link>
                          ))}
                        </div>
                      </div>
                      <PriorityBadge value={i.severity} />
                    </div>
                  ))}
                </div>
              </Card>
            )}

            <div className="grid gap-4 lg:grid-cols-3">
              <Card>
                <CardHeader title="Emails by category" subtitle="All analysed emails" />
                <div className="px-3 py-2">
                  <HBar unit="emails" color="#374151" data={(Object.keys(CATEGORY_LABEL) as Category[]).map((c) => ({ name: CATEGORY_LABEL[c], value: m.categoryDistribution[c] ?? 0 }))} />
                </div>
              </Card>
              <Card>
                <CardHeader title="Open tickets by priority" subtitle="Effective priority after escalation" />
                <div className="px-3 py-2">
                  <HBar unit="tickets" color="#374151" data={(["critical", "high", "medium", "low"] as Urgency[]).map((u) => ({ name: u[0].toUpperCase() + u.slice(1), value: m.priorityDistribution[u] ?? 0 }))} />
                </div>
              </Card>
              <Card>
                <CardHeader title="Workflow" subtitle="Tickets per board column" />
                <div className="px-3 py-2">
                  <HBar unit="tickets" color="#374151" data={[["new", "New"], ["draft_ready", "Draft Ready"], ["ticket_created", "Ticket Created"], ["resolved", "Resolved"]].map(([k, n]) => ({ name: n, value: m.statusDistribution[k] ?? 0 }))} />
                </div>
                <div className="border-t border-zinc-100 px-4 py-2 text-[11px] text-zinc-500">
                  Analysis source: {Object.entries(m.ai.byProvider).filter(([, n]) => n > 0).map(([p, n]) => `${p} ${n}`).join(" · ") || "—"}
                  {m.ai.avgLatencyMs != null && ` · avg AI latency ${m.ai.avgLatencyMs} ms/email`}
                </div>
              </Card>
            </div>

            <Card>
              <CardHeader title={<span className="flex items-center gap-1.5"><Activity className="h-4 w-4" /> Recent activity</span>} />
              {m.recentActivity.length === 0 ? (
                <EmptyState title="No activity yet" />
              ) : (
                <ul className="divide-y divide-zinc-100">
                  {m.recentActivity.map((a) => (
                    <li key={a.id} className="flex items-start gap-3 px-4 py-2 text-[13px]">
                      <span className="w-16 shrink-0 pt-0.5 text-[11px] text-zinc-400 tabular">{fmtRelative(a.createdAt, m.serverNow)}</span>
                      <span className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", a.type === "escalated" ? "bg-red-500" : a.type === "merged" ? "bg-green-700" : a.type === "resolved" ? "bg-green-600" : "bg-zinc-300")} />
                      <div className="min-w-0">
                        {a.ticketLabel && (
                          <Link href={`/tickets/${a.ticketId}`} className="mr-1.5 font-mono text-xs text-green-800 hover:underline">
                            {a.ticketLabel}
                          </Link>
                        )}
                        <span className="text-zinc-700">{a.message}</span>
                      </div>
                      {a.type === "escalated" && <AlertTriangle className="ml-auto h-3.5 w-3.5 shrink-0 text-red-500" />}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )
      )}
      <TicketDrawer
        ticketId={openId}
        onClose={() => setOpenId(null)}
        onChanged={() => {
          void tk.reload();
          void reload();
        }}
      />
    </div>
  );
}

/** The queue an agent should work next: breached first, then at risk, then critical — soonest deadline first. */
function NeedsAttention({ tickets, nowMs, onOpen }: { tickets: TicketLite[]; nowMs: number; onOpen: (id: number) => void }) {
  const rank = (t: TicketLite) => {
    const s = liveSlaState(t, nowMs);
    return s === "breached" ? 0 : s === "at_risk" ? 1 : t.priority === "critical" ? 2 : 9;
  };
  const queue = tickets
    .filter((t) => t.status !== "resolved" && rank(t) < 9)
    .sort((a, b) => rank(a) - rank(b) || a.slaDeadline - b.slaDeadline)
    .slice(0, 6);
  if (tickets.length === 0) return null;
  return (
    <Card>
      <CardHeader
        title={<span className="flex items-center gap-1.5"><AlertTriangle className="h-4 w-4 text-red-600" /> Needs attention now</span>}
        subtitle="Breached first, then at risk, then critical — soonest deadline first. Click to triage."
        action={
          <Link href="/board" className="text-xs font-medium text-green-800 hover:underline">
            Open board
          </Link>
        }
      />
      {queue.length === 0 ? (
        <EmptyState title="Nothing urgent. Every open ticket is on track." />
      ) : (
        <ul className="divide-y divide-zinc-100">
          {queue.map((t) => (
            <li key={t.id}>
              <button onClick={() => onOpen(t.id)} className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-zinc-50">
                <span className="w-20 shrink-0 font-mono text-xs text-zinc-500">{t.label}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-zinc-900">{t.title}</span>
                  <span className="block truncate text-[11px] text-zinc-500">{t.customerName ?? t.customerEmail}</span>
                </span>
                <PriorityBadge value={t.priority} />
                <span className="w-32 shrink-0 text-right">
                  <SlaCountdown t={t} nowMs={nowMs} />
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-zinc-300" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
