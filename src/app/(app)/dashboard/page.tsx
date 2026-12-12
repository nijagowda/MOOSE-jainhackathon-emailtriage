"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ArrowRight, Bot, CheckCircle2, ChevronRight, Clock, Compass, Inbox, MailCheck, Radar, Upload, UserRound } from "lucide-react";
import { EmptyState, ErrorBanner, PageHeader, Skeleton } from "@/components/ui";
import { TicketDrawer } from "@/components/ticket-drawer";
import { useApi, useServerClock } from "@/lib/api";
import { useOps } from "@/lib/ops";
import { CATEGORY_LABEL, URGENCY_COLOR, URGENCY_ORDER, cn, fmtDuration, fmtRelative, liveSlaState, type Category, type Urgency } from "@/lib/format";

interface TicketLite {
  id: number;
  title: string;
  priority: Urgency;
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
  totals: Record<string, number | null>;
  categoryDistribution: Record<Category, number>;
  priorityDistribution: Record<Urgency, number>;
  incidents: Array<{ id: number; title: string; affectedCustomers: number; firstReportedAt: number }>;
  progress: { running: boolean; total: number; done: number };
}

interface AutopilotStats {
  stats: { emailsHandled: number; touchless: number; needsPerson: number; automationRate: number | null; repliesSent: number; needsYou: number };
}

const BRAND = "#166534";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function DashboardPage() {
  const { data: m, error, loading, reload } = useApi<Metrics>("/api/metrics", 5000);
  const ap = useApi<AutopilotStats>("/api/autopilot", 10_000);
  const tk = useApi<{ serverNow: number; tickets: TicketLite[] }>("/api/tickets", 10_000);
  const nowMs = useServerClock(tk.data?.serverNow);
  const [openId, setOpenId] = useState<number | null>(null);

  if (loading && !m)
    return (
      <div className="space-y-4">
        <Skeleton className="h-48" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      </div>
    );

  const t = m?.totals ?? {};
  const tickets = tk.data?.tickets ?? [];
  const empty = m && (t.emailsReceived ?? 0) === 0;

  return (
    <div>
      <PageHeader title="Dashboard" actions={m?.progress.running ? <Progress done={m.progress.done} total={m.progress.total} /> : null} />
      {error && <ErrorBanner message={error} onRetry={reload} />}

      {empty ? (
        <GetStarted onLoaded={reload} />
      ) : (
        m && (
          <div className="space-y-4">
            <Hero tickets={tickets} nowMs={nowMs} stats={ap.data?.stats ?? null} onOpen={setOpenId} />

            {m.incidents.map((i) => (
              <Link key={i.id} href="/operations" className="group flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 transition hover:border-red-300">
                <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-100">
                  <span className="absolute inset-0 animate-ping rounded-full bg-red-200 opacity-60" />
                  <Radar className="relative h-4 w-4 text-red-700" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-semibold text-zinc-900">
                    Possible outage: {plural(i.affectedCustomers, "customer")} report the same problem
                  </span>
                  <span className="block truncate text-[12px] text-zinc-600">
                    “{i.title.replace(/^Possible incident:\s*/i, "")}” · first reported {fmtRelative(i.firstReportedAt, m.serverNow)} · Operations is on it
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-red-400 transition group-hover:translate-x-0.5" aria-hidden />
              </Link>
            ))}

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat icon={Inbox} label="Emails read" value={t.emailsProcessed ?? 0} note={`${t.spam ?? 0} spam filtered out`} href="/inbox" />
              <Stat icon={MailCheck} label="Replies sent for you" value={ap.data?.stats.repliesSent ?? 0} note={`${(t.followUpsMerged ?? 0) + (t.duplicatesPrevented ?? 0)} repeats merged`} href="/mission" />
              <Stat icon={UserRound} label="Waiting for a person" value={ap.data?.stats.needsYou ?? t.needsYou ?? 0} note="decisions only you can make" href="/mission" accent={(ap.data?.stats.needsYou ?? 0) > 0} />
              <SlaStat pct={t.slaCompliance ?? null} evaluated={t.slaEvaluated ?? 0} />
            </div>

            <div className="grid gap-4 lg:grid-cols-5">
              <DoNext tickets={tickets} nowMs={nowMs} onOpen={setOpenId} className="lg:col-span-3" />
              <div className="space-y-4 lg:col-span-2">
                <UrgencyCard dist={m.priorityDistribution} />
                <CategoryCard dist={m.categoryDistribution} />
              </div>
            </div>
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

/* ---------- hero ---------- */

/** Overdue first, then due soon, then critical; soonest deadline first. */
function workQueue(tickets: TicketLite[], nowMs: number) {
  const rank = (t: TicketLite) => {
    const s = liveSlaState(t, nowMs);
    return s === "breached" ? 0 : s === "at_risk" ? 1 : t.priority === "critical" ? 2 : t.priority === "high" ? 3 : 4;
  };
  return tickets.filter((t) => t.status !== "resolved").sort((a, b) => rank(a) - rank(b) || a.slaDeadline - b.slaDeadline);
}

function Hero({ tickets, nowMs, stats, onOpen }: { tickets: TicketLite[]; nowMs: number; stats: AutopilotStats["stats"] | null; onOpen: (id: number) => void }) {
  const open = tickets.filter((t) => t.status !== "resolved");
  const overdue = open.filter((t) => liveSlaState(t, nowMs) === "breached").length;
  const dueSoon = open.filter((t) => liveSlaState(t, nowMs) === "at_risk").length;
  const first = workQueue(tickets, nowMs)[0];
  const tone = overdue > 0 ? "late" : dueSoon > 0 ? "soon" : "good";
  const headline =
    overdue > 0
      ? `${plural(overdue, "ticket is", "tickets are")} past the reply deadline.`
      : dueSoon > 0
        ? `${plural(dueSoon, "ticket is", "tickets are")} close to the reply deadline.`
        : open.length > 0
          ? "You're on track."
          : "All caught up.";
  const sub =
    open.length > 0
      ? `${plural(open.length, "conversation")} open. ResolveIQ has put them in order, most urgent first.`
      : "No open tickets. New emails are sorted the moment they arrive.";
  const rate = stats?.automationRate ?? null;

  return (
    <section data-tour="dash-hero" className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0b3b22] via-[#125a32] to-[#1b7a44] p-5 text-white shadow-sm md:p-7">
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-white/5" />
      <div aria-hidden className="pointer-events-none absolute -bottom-28 right-40 h-56 w-56 rounded-full bg-white/5" />
      <div className="relative flex flex-col gap-6 md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide",
              tone === "late" ? "bg-red-500/20 text-red-100" : tone === "soon" ? "bg-amber-400/20 text-amber-100" : "bg-white/15 text-green-50",
            )}
          >
            {tone === "good" ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
            {tone === "late" ? "Needs attention" : tone === "soon" ? "Deadlines coming up" : "Healthy"}
          </span>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight md:text-[28px] md:leading-tight">{headline}</h2>
          <p className="mt-1.5 max-w-xl text-[14px] text-green-50/80">{sub}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            {first && (
              <button onClick={() => onOpen(first.id)} className="inline-flex h-10 items-center gap-2 rounded-lg bg-white px-4 text-[14px] font-semibold text-green-900 shadow-sm transition hover:bg-green-50">
                Open the most urgent <ArrowRight className="h-4 w-4" />
              </button>
            )}
            <Link href="/mission" className="inline-flex h-10 items-center gap-2 rounded-lg bg-white/10 px-4 text-[14px] font-medium text-white ring-1 ring-white/25 transition hover:bg-white/20">
              <Bot className="h-4 w-4" /> Mission Control
            </Link>
          </div>
        </div>

        <div className="flex items-center gap-4 md:flex-col md:gap-2">
          <Ring pct={rate ?? 0} />
          <p className="max-w-[11rem] text-[13px] leading-snug text-green-50/85 md:text-center">
            {rate == null || !stats ? (
              "Autopilot hasn't handled an email yet."
            ) : (
              <>
                <b className="font-semibold text-white">{stats.touchless}</b> of {stats.emailsHandled} emails handled with no person needed
              </>
            )}
          </p>
        </div>
      </div>
    </section>
  );
}

function Ring({ pct }: { pct: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const dash = (Math.max(0, Math.min(100, pct)) / 100) * c;
  return (
    <div className="relative h-32 w-32 shrink-0" role="img" aria-label={`${pct}% handled automatically`}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="10" />
        <circle cx="60" cy="60" r={r} fill="none" stroke="#ffffff" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${dash} ${c}`} className="transition-[stroke-dasharray] duration-700 ease-out" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-semibold tracking-tight tabular">{pct}%</span>
        <span className="text-[10px] font-medium uppercase tracking-wider text-green-50/70">automated</span>
      </div>
    </div>
  );
}

/* ---------- stat tiles ---------- */

function Tile({ children, href, className }: { children: ReactNode; href?: string; className?: string }) {
  const cls = cn("group relative rounded-xl border border-zinc-200 bg-white p-4 transition", href && "hover:-translate-y-0.5 hover:border-zinc-300 hover:shadow-md", className);
  return href ? (
    <Link href={href} className={cls}>
      {children}
    </Link>
  ) : (
    <div className={cls}>{children}</div>
  );
}

function Stat({ icon: Icon, label, value, note, href, accent }: { icon: typeof Inbox; label: string; value: number; note: string; href: string; accent?: boolean }) {
  return (
    <Tile href={href}>
      <div className="flex items-center justify-between">
        <span className={cn("flex h-8 w-8 items-center justify-center rounded-lg", accent ? "bg-amber-50 text-amber-700" : "bg-green-50 text-green-800")}>
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <ChevronRight className="h-4 w-4 text-zinc-300 transition group-hover:translate-x-0.5 group-hover:text-zinc-500" aria-hidden />
      </div>
      <div className="mt-3 text-[28px] font-semibold leading-none tracking-tight text-zinc-900 tabular">{value}</div>
      <div className="mt-1.5 text-[13px] font-medium text-zinc-700">{label}</div>
      <Tip>{note}</Tip>
    </Tile>
  );
}

function SlaStat({ pct, evaluated }: { pct: number | null; evaluated: number }) {
  const v = pct ?? 0;
  const good = v >= 90;
  return (
    <Tile>
      <div className="flex items-center justify-between">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-green-50 text-green-800">
          <Clock className="h-4 w-4" aria-hidden />
        </span>
      </div>
      <div className="mt-3 text-[28px] font-semibold leading-none tracking-tight text-zinc-900 tabular">{pct == null ? "—" : `${Math.round(v)}%`}</div>
      <div className="mt-1.5 text-[13px] font-medium text-zinc-700">Replied on time</div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-100" role="img" aria-label={`${Math.round(v)}% of tickets answered before the deadline`}>
        <div className={cn("h-full rounded-full transition-all duration-700", good ? "bg-green-700" : v >= 60 ? "bg-amber-500" : "bg-red-700")} style={{ width: `${v}%` }} />
      </div>
      <Tip>{evaluated ? `${Math.round(v)}% of ${plural(evaluated, "ticket")} answered before the deadline` : "No deadlines reached yet"}</Tip>
    </Tile>
  );
}

/* ---------- work list ---------- */

function DoNext({ tickets, nowMs, onOpen, className }: { tickets: TicketLite[]; nowMs: number; onOpen: (id: number) => void; className?: string }) {
  const queue = workQueue(tickets, nowMs);
  return (
    <section className={cn("rounded-xl border border-zinc-200 bg-white", className)}>
      <header className="flex items-center justify-between gap-3 px-4 pb-2 pt-4">
        <h2 className="text-[15px] font-semibold text-zinc-900">Do these next</h2>
        <Link href="/board" className="shrink-0 text-[12px] font-medium text-green-800 hover:underline">
          {queue.length > 6 ? `All ${queue.length}` : "Board"} →
        </Link>
      </header>
      {queue.length === 0 ? (
        <EmptyState title="Nothing open. Nice work." />
      ) : (
        <ul className="px-2 pb-2">
          {queue.slice(0, 6).map((t) => {
            const s = liveSlaState(t, nowMs);
            const left = t.slaDeadline - nowMs;
            const used = Math.min(100, Math.max(2, ((nowMs - t.createdAt) / Math.max(1, t.slaDeadline - t.createdAt)) * 100));
            const tone = s === "breached" ? "bg-red-700" : s === "at_risk" ? "bg-amber-500" : "bg-green-700";
            return (
              <li key={t.id}>
                <button
                  onClick={() => onOpen(t.id)}
                  title={`${t.customerName ?? t.customerEmail} · ${CATEGORY_LABEL[t.category]} · ${cap(t.priority)} urgency${t.incidentId != null ? " · part of an outage" : ""} · ${Math.round(used)}% of the reply window used`}
                  className="group flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition hover:bg-zinc-50">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: URGENCY_COLOR[t.priority] }} title={`${t.priority} urgency`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-[14px] font-medium text-zinc-900">{t.title}</span>
                      <span className={cn("shrink-0 text-[12px] font-medium tabular", s === "breached" ? "text-red-700" : s === "at_risk" ? "text-amber-700" : "text-zinc-500")}>
                        {s === "breached" ? `${fmtDuration(-left)} late` : `${fmtDuration(left)} left`}
                      </span>
                    </span>
                    <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-zinc-100">
                      <span className={cn("block h-full rounded-full", tone)} style={{ width: `${used}%` }} />
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* ---------- charts ---------- */

function ChartCard({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4">
      <h2 className="flex items-baseline justify-between gap-2 text-[15px] font-semibold text-zinc-900">
        {title}
        <span className="text-[12px] font-normal text-zinc-500 tabular">{subtitle}</span>
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** Part of a whole with an order: one tall segmented bar plus a labelled legend. */
function UrgencyCard({ dist }: { dist: Record<Urgency, number> }) {
  const total = URGENCY_ORDER.reduce((s, u) => s + (dist[u] ?? 0), 0);
  return (
    <ChartCard title="Open tickets by urgency" subtitle={total ? `${total} open` : "none open"}>
      {total === 0 ? (
        <div className="h-8 rounded-md bg-zinc-100" />
      ) : (
        <div className="flex h-8 gap-0.5 overflow-hidden rounded-md">
          {URGENCY_ORDER.filter((u) => dist[u] > 0).map((u) => (
            <div key={u} className="group relative h-full transition-[filter] hover:brightness-110" style={{ flexGrow: dist[u], background: URGENCY_COLOR[u] }}>
              <Tip>
                {cap(u)}: {plural(dist[u], "ticket")} ({Math.round((dist[u] / total) * 100)}%)
              </Tip>
            </div>
          ))}
        </div>
      )}
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5">
        {URGENCY_ORDER.map((u) => (
          <li key={u} className="flex items-center gap-2 text-[13px] text-zinc-700">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: URGENCY_COLOR[u] }} aria-hidden />
            {cap(u)}
            <span className="ml-auto font-medium text-zinc-900 tabular">{dist[u] ?? 0}</span>
          </li>
        ))}
      </ul>
    </ChartCard>
  );
}

/** One measure across unordered categories: ranked bars in a single colour. */
function CategoryCard({ dist }: { dist: Record<Category, number> }) {
  const rows = (Object.keys(CATEGORY_LABEL) as Category[]).map((c) => ({ c, n: dist[c] ?? 0 })).sort((a, b) => b.n - a.n);
  const max = Math.max(1, ...rows.map((r) => r.n));
  const total = rows.reduce((s, r) => s + r.n, 0);
  return (
    <ChartCard title="What customers write about" subtitle={`${total} emails`}>
      <ul className="space-y-2.5">
        {rows.map((r) => (
          <li key={r.c} className="group relative">
            <div className="flex items-baseline justify-between text-[13px]">
              <span className="text-zinc-700">{CATEGORY_LABEL[r.c]}</span>
              <span className="font-medium text-zinc-900 tabular">{r.n}</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-zinc-100">
              <div className="h-full rounded-full transition-all duration-700" style={{ width: `${(r.n / max) * 100}%`, minWidth: r.n ? 4 : 0, background: BRAND }} />
            </div>
            <Tip>
              {CATEGORY_LABEL[r.c]}: {total ? Math.round((r.n / total) * 100) : 0}% of emails
            </Tip>
          </li>
        ))}
      </ul>
    </ChartCard>
  );
}

function Tip({ children }: { children: ReactNode }) {
  return (
    <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-zinc-900 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-lg transition group-hover:opacity-100">
      {children}
    </span>
  );
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/* ---------- empty + progress ---------- */

function Progress({ done, total }: { done: number; total: number }) {
  return (
    <div className="w-48">
      <div className="mb-1 text-right text-xs text-zinc-500 tabular">
        Reading emails {done}/{total}…
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
        <div className="h-full bg-green-700 transition-all" style={{ width: `${(done / Math.max(1, total)) * 100}%` }} />
      </div>
    </div>
  );
}

function GetStarted({ onLoaded }: { onLoaded: () => void }) {
  const { loadSample, setGuideOpen } = useOps();
  const [busy, setBusy] = useState(false);
  const card = "group rounded-xl border p-5 text-left transition hover:-translate-y-0.5 hover:shadow-md";
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-6 md:p-8">
      <h2 className="text-2xl font-semibold tracking-tight text-zinc-900">Let&apos;s fill your inbox</h2>
      <p className="mt-1 text-[14px] text-zinc-500">Every email is sorted, merged with its thread and given a reply deadline automatically.</p>
      <div className="mt-6 grid gap-3 md:grid-cols-3">
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await loadSample();
            setBusy(false);
            onLoaded();
          }}
          className={cn(card, "border-green-200 bg-green-50/60 hover:border-green-600 disabled:opacity-60")}
        >
          <Inbox className="h-5 w-5 text-green-800" />
          <div className="mt-3 text-[14px] font-semibold text-zinc-900">{busy ? "Loading…" : "Load the sample inbox"}</div>
          <div className="mt-1 text-[12px] text-zinc-500">104 realistic emails with follow-ups, duplicates and an outage.</div>
        </button>
        <Link href="/inbox" className={cn(card, "border-zinc-200 hover:border-zinc-300")}>
          <Upload className="h-5 w-5 text-zinc-600" />
          <div className="mt-3 text-[14px] font-semibold text-zinc-900">Paste or upload</div>
          <div className="mt-1 text-[12px] text-zinc-500">A raw email, or a CSV / JSON file of emails.</div>
        </Link>
        <button onClick={() => setGuideOpen(true)} className={cn(card, "border-zinc-200 hover:border-zinc-300")}>
          <Compass className="h-5 w-5 text-zinc-600" />
          <div className="mt-3 text-[14px] font-semibold text-zinc-900">Take the tour</div>
          <div className="mt-1 text-[12px] text-zinc-500">A short checklist of what ResolveIQ does.</div>
        </button>
      </div>
    </section>
  );
}
