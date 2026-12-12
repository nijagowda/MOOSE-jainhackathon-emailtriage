"use client";

import Link from "next/link";
import { useState } from "react";
import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowRight, CheckCircle2, ChevronRight, Compass, Inbox, KanbanSquare, Radar, Sparkles, Upload, Wrench } from "lucide-react";
import { OpsUpdatesList, type OpsUpdate } from "@/components/ops-updates";
import { Card, EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui";
import { TicketDrawer } from "@/components/ticket-drawer";
import { useApi, useServerClock } from "@/lib/api";
import { useOps } from "@/lib/ops";
import { CATEGORY_LABEL, cn, fmtDateTime, fmtDuration, fmtRelative, liveSlaState, type Category, type Urgency } from "@/lib/format";

interface TicketLite {
  id: number;
  label: string;
  title: string;
  priority: Urgency;
  priorityRank: number;
  status: string;
  category: Category;
  followUpCount: number;
  incidentId: number | null;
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
        description="Your support inbox at a glance: what needs you now, and what ResolveIQ already handled."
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
              <div className="mt-0.5 text-xs text-zinc-500">104 realistic emails (3 in HTML) with follow-ups, duplicates, an outage and SLA breaches.</div>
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
          <div className="space-y-5">
            <TodaySummary tickets={tk.data?.tickets ?? []} nowMs={nowMs} critical={t.criticalOpen ?? 0} onOpen={setOpenId} />
            <Pipeline t={t} />
            <DoNext tickets={tk.data?.tickets ?? []} nowMs={nowMs} onOpen={setOpenId} />

            {m.incidents.map((i) => (
              <Link key={i.id} href="/operations" className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50/40 px-4 py-3 hover:border-red-300">
                <Radar className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-semibold text-zinc-900">
                    Possible outage: {i.affectedCustomers} different customers report the same problem
                  </span>
                  <span className="mt-0.5 block text-[13px] text-zinc-600">
                    “{i.title.replace(/^Possible incident:\s*/i, "")}”. Sent to the Operations team: they fix the cause and reply to all {i.affectedCustomers} customers at once. First reported {fmtRelative(i.firstReportedAt, m.serverNow)}.
                  </span>
                </span>
                <span className="shrink-0 self-center text-[13px] font-medium text-red-700">Operations →</span>
              </Link>
            ))}

            <OpsUpdatesCard nowMs={nowMs} />

            <Collapsible title="Insights" hint="Charts for managers: what kinds of emails arrive, how urgent the open work is, and where tickets sit on the board.">
              <div className="grid gap-4 p-4 lg:grid-cols-3">
                <ChartBlock title="What customers write about" subtitle="All analysed emails, by category">
                  <HBar unit="emails" color="#374151" data={(Object.keys(CATEGORY_LABEL) as Category[]).map((c) => ({ name: CATEGORY_LABEL[c], value: m.categoryDistribution[c] ?? 0 }))} />
                </ChartBlock>
                <ChartBlock title="How urgent the open work is" subtitle="Open tickets, by current priority">
                  <HBar unit="tickets" color="#374151" data={(["critical", "high", "medium", "low"] as Urgency[]).map((u) => ({ name: u[0].toUpperCase() + u.slice(1), value: m.priorityDistribution[u] ?? 0 }))} />
                </ChartBlock>
                <ChartBlock title="Where tickets are on the board" subtitle="Tickets in each column">
                  <HBar unit="tickets" color="#374151" data={[["new", "New"], ["draft_ready", "Draft Ready"], ["ticket_created", "Ticket Created"], ["resolved", "Resolved"]].map(([k, n]) => ({ name: n, value: m.statusDistribution[k] ?? 0 }))} />
                </ChartBlock>
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-zinc-100 px-4 py-3 text-[12px] text-zinc-600">
                <span>
                  <b className="font-semibold text-zinc-900">SLA kept:</b> {t.slaCompliance == null ? "no tickets closed yet" : `${t.slaCompliance}% of ${t.slaEvaluated} tickets were answered on time`}
                </span>
                <span>
                  <b className="font-semibold text-zinc-900">Read by:</b>{" "}
                  {Object.entries(m.ai.byProvider).filter(([, n]) => n > 0).map(([p, n]) => `${p} ${n}`).join(" · ") || "—"}
                  {m.ai.avgLatencyMs != null && ` · about ${m.ai.avgLatencyMs} ms per email`}
                </span>
              </div>
            </Collapsible>

            <Collapsible title="Recent activity" hint="Everything ResolveIQ and your team did, newest first: merges, escalations, status changes.">
              {m.recentActivity.length === 0 ? (
                <EmptyState title="No activity yet" />
              ) : (
                <ul className="divide-y divide-zinc-100">
                  {m.recentActivity.map((a) => (
                    <li key={a.id} className="flex items-start gap-3 px-4 py-2 text-[13px]">
                      <span className="w-16 shrink-0 pt-0.5 text-[11px] text-zinc-400 tabular">{fmtRelative(a.createdAt, m.serverNow)}</span>
                      <span className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", a.type === "escalated" ? "bg-red-600" : a.type === "merged" || a.type === "resolved" ? "bg-green-700" : "bg-zinc-300")} />
                      <div className="min-w-0">
                        {a.ticketLabel && (
                          <Link href={`/tickets/${a.ticketId}`} className="mr-1.5 font-mono text-xs text-green-800 hover:underline">
                            {a.ticketLabel}
                          </Link>
                        )}
                        <span className="text-zinc-700">{humanize(a.message)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Collapsible>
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

/** Breached first, then due soon, then critical; soonest deadline first. */
function workQueue(tickets: TicketLite[], nowMs: number) {
  const rank = (t: TicketLite) => {
    const s = liveSlaState(t, nowMs);
    return s === "breached" ? 0 : s === "at_risk" ? 1 : t.priority === "critical" ? 2 : 9;
  };
  return tickets.filter((t) => t.status !== "resolved" && rank(t) < 9).sort((a, b) => rank(a) - rank(b) || a.slaDeadline - b.slaDeadline);
}

/** Replace machine timestamps in activity messages with readable dates. */
function humanize(msg: string) {
  return msg
    .replace(/\s*\(deadline \d{4}-\d\d-\d\dT[\d:.]+Z\)/g, "")
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, (iso) => fmtDateTime(Date.parse(iso)));
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One sentence that says how things stand, and one button that says where to start. */
function TodaySummary({ tickets, nowMs, critical, onOpen }: { tickets: TicketLite[]; nowMs: number; critical: number; onOpen: (id: number) => void }) {
  const open = tickets.filter((t) => t.status !== "resolved");
  const overdue = open.filter((t) => liveSlaState(t, nowMs) === "breached").length;
  const dueSoon = open.filter((t) => liveSlaState(t, nowMs) === "at_risk").length;
  const first = workQueue(tickets, nowMs)[0];
  const headline =
    overdue > 0
      ? `${plural(overdue, "ticket has", "tickets have")} missed the reply deadline.`
      : dueSoon > 0
        ? `Nothing is overdue, but ${plural(dueSoon, "ticket is", "tickets are")} close to the deadline.`
        : open.length > 0
          ? "You're on track. Every open ticket is within its deadline."
          : "All caught up. There are no open tickets.";
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-5 md:p-6">
      <h2 className="text-xl font-semibold tracking-tight text-zinc-900 md:text-2xl">{headline}</h2>
      <p className="mt-1.5 text-[14px] text-zinc-600">
        {open.length > 0 ? (
          <>
            {plural(open.length, "customer conversation is", "customer conversations are")} waiting for a reply
            {critical > 0 && <>, and {plural(critical, "is", "are")} marked critical</>}
            {dueSoon > 0 && overdue > 0 && <>; {dueSoon} more will be overdue soon</>}. ResolveIQ has already put them in order for you.
          </>
        ) : (
          "New emails will appear here as soon as they arrive."
        )}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {first && (
          <button onClick={() => onOpen(first.id)} className="inline-flex h-10 items-center gap-2 rounded-md bg-green-800 px-4 text-[14px] font-medium text-white hover:bg-green-900">
            Start with the most urgent ticket <ArrowRight className="h-4 w-4" />
          </button>
        )}
        <Link href="/board" className="inline-flex h-10 items-center rounded-md border border-zinc-200 px-4 text-[14px] font-medium text-zinc-800 hover:bg-zinc-50">
          See all tickets on the board
        </Link>
      </div>
    </section>
  );
}

/** The product explained as its own pipeline: each step has a number and a plain sentence. */
function Pipeline({ t }: { t: Record<string, number | null> }) {
  const auto = (t.duplicatesPrevented ?? 0) + (t.followUpsMerged ?? 0);
  const steps = [
    { icon: Inbox, n: t.emailsProcessed ?? 0, label: "Emails read", body: "Every incoming email is read, sorted by type and given an urgency.", href: "/inbox", cta: "Open inbox" },
    { icon: Sparkles, n: auto, label: "Handled automatically", body: `${t.followUpsMerged ?? 0} follow-ups joined their original ticket and ${t.duplicatesPrevented ?? 0} duplicates were ignored, so nobody answers twice.`, href: null, cta: null },
    { icon: KanbanSquare, n: t.openTickets ?? 0, label: "Waiting for you", body: "One ticket per customer problem, each with a reply deadline.", href: "/board", cta: "Open board" },
    { icon: CheckCircle2, n: t.resolved ?? 0, label: "Resolved", body: "Closed tickets. If the customer writes again, the ticket reopens.", href: "/board", cta: null },
  ];
  return (
    <section aria-labelledby="flow-title">
      <h2 id="flow-title" className="mb-2 text-[13px] font-semibold text-zinc-900">
        How ResolveIQ handled your inbox
      </h2>
      <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.label} className="relative rounded-lg bg-[#F3F4F6] p-4">
            <div className="flex items-center gap-2 text-[12px] font-medium text-zinc-600">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-[11px] font-semibold text-green-800">{i + 1}</span>
              <s.icon className="h-4 w-4 text-green-800" aria-hidden />
              {s.label}
            </div>
            <div className="mt-2 text-2xl font-semibold tracking-tight text-zinc-900 tabular">{s.n}</div>
            <p className="mt-1 text-[12px] leading-relaxed text-zinc-600">{s.body}</p>
            {s.href && s.cta && (
              <Link href={s.href} className="mt-2 inline-block text-[12px] font-medium text-green-800 hover:underline">
                {s.cta} →
              </Link>
            )}
            {i < steps.length - 1 && <ChevronRight className="absolute -right-2.5 top-1/2 z-10 hidden h-4 w-4 -translate-y-1/2 text-zinc-400 lg:block" aria-hidden />}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The next five tickets to work, each with the reason it is on the list. */
function DoNext({ tickets, nowMs, onOpen }: { tickets: TicketLite[]; nowMs: number; onOpen: (id: number) => void }) {
  const queue = workQueue(tickets, nowMs);
  if (tickets.length === 0) return null;
  return (
    <section className="rounded-lg border border-zinc-200 bg-white">
      <div className="flex items-end justify-between gap-3 border-b border-zinc-100 px-4 py-3">
        <div>
          <h2 className="text-[15px] font-semibold text-zinc-900">Do these next</h2>
          <p className="mt-0.5 text-[12px] text-zinc-500">Overdue first, then the ones due soonest. Click a ticket to read it and reply.</p>
        </div>
        {queue.length > 5 && (
          <Link href="/board" className="shrink-0 text-[12px] font-medium text-green-800 hover:underline">
            All {queue.length} →
          </Link>
        )}
      </div>
      {queue.length === 0 ? (
        <EmptyState title="Nothing urgent. Every open ticket is on track." />
      ) : (
        <ul className="divide-y divide-zinc-100">
          {queue.slice(0, 5).map((t) => {
            const s = liveSlaState(t, nowMs);
            const left = t.slaDeadline - nowMs;
            return (
              <li key={t.id}>
                <button onClick={() => onOpen(t.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-zinc-50">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-zinc-900">{t.title}</span>
                    <span className="mt-0.5 block truncate text-[12px] text-zinc-500">
                      {t.customerName ?? t.customerEmail} · {CATEGORY_LABEL[t.category] ?? t.category}
                      {t.priority === "critical" && " · Critical"}
                      {t.followUpCount > 0 && ` · ${plural(t.followUpCount, "follow-up")}`}
                      {t.incidentId != null && " · Part of a possible outage"}
                    </span>
                  </span>
                  <span className={cn("shrink-0 text-right text-[12px] font-medium tabular", s === "breached" ? "text-red-700" : s === "at_risk" ? "text-amber-700" : "text-zinc-600")}>
                    {s === "breached" ? `Overdue by ${fmtDuration(-left)}` : `Reply due in ${fmtDuration(left)}`}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-zinc-300" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Collapsible({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-lg border border-zinc-200 bg-white">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400 transition-transform group-open:rotate-90" aria-hidden />
        <span className="text-[14px] font-semibold text-zinc-900">{title}</span>
        <span className="hidden truncate text-[12px] text-zinc-500 sm:inline">· {hint}</span>
      </summary>
      <div className="border-t border-zinc-100">{children}</div>
    </details>
  );
}

function ChartBlock({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-[13px] font-semibold text-zinc-900">{title}</h3>
      <p className="text-[12px] text-zinc-500">{subtitle}</p>
      <div className="mt-2">{children}</div>
    </div>
  );
}

/** Latest steps on bugs handed to the Operations team, so Support can see progress without leaving the dashboard. */
function OpsUpdatesCard({ nowMs }: { nowMs: number }) {
  const { data } = useApi<{ updates: OpsUpdate[] }>("/api/operations", 15_000);
  if (!data || data.updates.length === 0) return null;
  return (
    <Card>
      <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-4 py-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-zinc-900">
            <Wrench className="h-4 w-4 text-green-800" /> Operations updates
          </h2>
          <p className="text-xs text-zinc-500">Bugs several customers reported, and what the Operations team has done about them.</p>
        </div>
        <Link href="/operations" className="shrink-0 text-[13px] font-medium text-green-800 hover:underline">
          Open Operations →
        </Link>
      </div>
      <OpsUpdatesList updates={data.updates} nowMs={nowMs} limit={5} />
    </Card>
  );
}
