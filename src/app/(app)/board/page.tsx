"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, ChevronRight, CornerDownRight, Hourglass, Inbox, KanbanSquare, Lock, PenLine, Radar, Search, SlidersHorizontal, Wrench, X, type LucideIcon } from "lucide-react";
import { OPS_LOCK_TEXT, lockedFor, useTeam } from "@/lib/team";
import { EmptyState, ErrorBanner, PageHeader, Select, Skeleton } from "@/components/ui";
import { TicketDrawer } from "@/components/ticket-drawer";
import { notifyDataChanged } from "@/lib/ops";
import { api, useApi, useServerClock } from "@/lib/api";
import { CATEGORY_COLOR, CATEGORY_LABEL, DEPARTMENT_LABEL, STATUSES, STATUS_LABEL, URGENCY_COLOR, URGENCY_ORDER, cn, fmtDuration, liveSlaState, type Category, type Status, type Urgency } from "@/lib/format";

interface TicketCard {
  id: number;
  label: string;
  title: string;
  summary: string;
  category: Category;
  sentiment: string;
  priority: Urgency;
  priorityRank: number;
  status: Status;
  department: string | null;
  followUpCount: number;
  escalationLevel: number;
  customerName: string | null;
  customerEmail: string;
  incidentId: number | null;
  createdAt: number;
  lastActivityAt: number;
  slaDeadline: number;
  resolvedAt: number | null;
}

/** What each column means, and what to do with a card in it. */
const COLUMN_HINT: Record<Status, string> = {
  new: "Just arrived and sorted. Read it and draft a reply.",
  draft_ready: "A reply is drafted. Check it, then send or escalate.",
  ticket_created: "Being fixed by a team (engineering, billing…).",
  resolved: "Done. Reopens if the customer writes again.",
};

const COLUMN_ICON: Record<Status, LucideIcon> = { new: Inbox, draft_ready: PenLine, ticket_created: Wrench, resolved: CheckCircle2 };

export default function BoardPage() {
  const { data, error, loading, reload, setData } = useApi<{ serverNow: number; tickets: TicketCard[] }>("/api/tickets", 10_000);
  const nowMs = useServerClock(data?.serverNow);
  const { role } = useTeam();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [sent, setSent] = useState("");
  const [prio, setPrio] = useState("");
  const [dept, setDept] = useState("");
  const [sort, setSort] = useState<"priority" | "sla" | "recent">("priority");
  const [dragId, setDragId] = useState<number | null>(null);
  const [overCol, setOverCol] = useState<Status | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [quick, setQuick] = useState<"" | "breached" | "at_risk" | "incident" | "followups">("");
  const [moreFilters, setMoreFilters] = useState(false);

  // nowMs only matters for the SLA quick filters: re-filter every 30 s then, never every second.
  const slaBucket = quick === "breached" || quick === "at_risk" ? Math.floor(nowMs / 30_000) : 0;
  const filtered = useMemo(() => {
    const at = slaBucket ? slaBucket * 30_000 : nowMs;
    const needle = q.trim().toLowerCase();
    const list = (data?.tickets ?? []).filter(
      (t) =>
        (!cat || t.category === cat) &&
        (!sent || t.sentiment === sent) &&
        (!prio || t.priority === prio) &&
        (!dept || t.department === dept) &&
        (!quick ||
          (quick === "breached" && t.status !== "resolved" && liveSlaState(t, at) === "breached") ||
          (quick === "at_risk" && t.status !== "resolved" && liveSlaState(t, at) === "at_risk") ||
          (quick === "incident" && t.incidentId != null) ||
          (quick === "followups" && t.followUpCount > 0)) &&
        (!needle || `${t.label} ${t.title} ${t.summary} ${t.customerEmail} ${t.customerName ?? ""}`.toLowerCase().includes(needle)),
    );
    const bySla = (a: TicketCard, b: TicketCard) => a.slaDeadline - b.slaDeadline;
    return list.sort((a, b) =>
      sort === "priority" ? b.priorityRank - a.priorityRank || bySla(a, b) : sort === "sla" ? bySla(a, b) : b.lastActivityAt - a.lastActivityAt,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nowMs is only read when slaBucket is 0 (no SLA filter)
  }, [data, q, cat, sent, prio, dept, sort, quick, slaBucket]);

  async function move(id: number, to: Status) {
    const t = data?.tickets.find((x) => x.id === id);
    if (!t || t.status === to) return;
    if (lockedFor(role, t.department)) {
      toast.error("Only the Operations team can move this ticket", { description: OPS_LOCK_TEXT });
      return;
    }
    const prev = data!;
    setData({ ...prev, tickets: prev.tickets.map((x) => (x.id === id ? { ...x, status: to, resolvedAt: to === "resolved" ? nowMs : null } : x)) });
    try {
      await api(`/api/tickets/${id}`, { method: "PATCH", json: { status: to } });
      toast.success(`${t.label} → ${STATUS_LABEL[to]}`);
      notifyDataChanged();
      await reload();
    } catch (e) {
      setData(prev);
      toast.error((e as Error).message);
    }
  }

  const tickets = data?.tickets ?? [];
  const breached = tickets.filter((t) => t.status !== "resolved" && liveSlaState(t, nowMs) === "breached").length;
  const atRisk = tickets.filter((t) => t.status !== "resolved" && liveSlaState(t, nowMs) === "at_risk").length;
  const incidents = tickets.filter((t) => t.incidentId != null).length;
  const withFollowUps = tickets.filter((t) => t.followUpCount > 0).length;
  const views = [
    { key: "" as const, label: "All", n: tickets.length, title: "Show every ticket", tone: "" },
    { key: "breached" as const, label: "Overdue", n: breached, title: "The reply deadline has passed", tone: "#b91c1c" },
    { key: "at_risk" as const, label: "Due soon", n: atRisk, title: "Less than a quarter of the reply time is left", tone: "#f59e0b" },
    { key: "followups" as const, label: "Wrote again", n: withFollowUps, title: "The customer sent more emails; they were added to the same ticket", tone: "" },
    { key: "incident" as const, label: "Outage", n: incidents, title: "Several customers report the same problem", tone: "" },
  ].filter((v) => v.key === "" || v.n > 0 || quick === v.key);
  const extraFilters = [cat, sent, prio, dept].filter(Boolean).length + (sort !== "priority" ? 1 : 0);
  const filtersActive = !!(q || cat || sent || prio || dept || quick);
  const showMore = moreFilters || extraFilters > 0;
  const clearAll = () => {
    setQ("");
    setCat("");
    setSent("");
    setPrio("");
    setDept("");
    setQuick("");
  };

  return (
    <div>
      <PageHeader title="Action Board" />
      {error && <ErrorBanner message={error} onRetry={reload} />}

      {tickets.length > 0 && (
        <div className="mb-4 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Quick views">
              {views.map((v) => (
                <button
                  key={v.key || "all"}
                  title={v.title}
                  aria-pressed={quick === v.key}
                  onClick={() => setQuick(quick === v.key ? "" : v.key)}
                  className={cn("inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition", quick === v.key ? "bg-zinc-900 text-white" : "text-zinc-600 hover:bg-zinc-100")}
                >
                  {v.tone && <span className="h-2 w-2 rounded-full" style={{ background: v.tone }} aria-hidden />}
                  {v.label}
                  <span className={cn("tabular", quick === v.key ? "text-white/70" : "text-zinc-400")}>{v.n}</span>
                </button>
              ))}
              {filtersActive && (
                <button onClick={clearAll} className="ml-1 inline-flex h-8 items-center gap-1 rounded-full px-2 text-[12px] text-zinc-500 hover:text-zinc-900" title="Clear search and filters">
                  <X className="h-3.5 w-3.5" /> Clear
                </button>
              )}
            </div>
            <div className="ml-auto flex items-center gap-2">
              <label className="relative block w-56">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" aria-hidden />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search"
                  aria-label="Search tickets"
                  className="h-8 w-full rounded-full border border-zinc-200 bg-white pl-8 pr-3 text-[13px] outline-none transition placeholder:text-zinc-400 focus:border-green-700"
                />
              </label>
              <button
                onClick={() => setMoreFilters(!showMore)}
                aria-expanded={showMore}
                title="Filter by type, urgency, mood or team, and change the order"
                className={cn("relative inline-flex h-8 w-8 items-center justify-center rounded-full border transition", showMore ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300")}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {extraFilters > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-green-700 px-1 text-[10px] font-semibold text-white">{extraFilters}</span>}
              </button>
            </div>
          </div>

          {showMore && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 bg-white p-2">
              <Select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Type of request">
                <option value="">Any type</option>
                {Object.entries(CATEGORY_LABEL)
                  .filter(([k]) => k !== "spam")
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </Select>
              <Select value={prio} onChange={(e) => setPrio(e.target.value)} aria-label="Priority">
                <option value="">Any urgency</option>
                {URGENCY_ORDER.map((u) => (
                  <option key={u} value={u}>
                    {cap(u)}
                  </option>
                ))}
              </Select>
              <Select value={sent} onChange={(e) => setSent(e.target.value)} aria-label="Customer mood">
                <option value="">Any mood</option>
                <option value="negative">Upset</option>
                <option value="neutral">Neutral</option>
                <option value="positive">Happy</option>
              </Select>
              <Select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Team">
                <option value="">Any team</option>
                {Object.entries(DEPARTMENT_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
              <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Order by">
                <option value="priority">Most urgent first</option>
                <option value="sla">Deadline first</option>
                <option value="recent">Latest activity</option>
              </Select>
            </div>
          )}
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          {STATUSES.map((s) => (
            <Skeleton key={s} className="h-96" />
          ))}
        </div>
      ) : tickets.length === 0 ? (
        <div className="rounded-2xl border border-zinc-200 bg-white">
          <EmptyState icon={<KanbanSquare className="h-10 w-10" />} title="No tickets yet">
            <Link href="/inbox" className="font-medium text-green-800 hover:underline">
              Load the sample inbox
            </Link>
          </EmptyState>
        </div>
      ) : (
        <div data-tour="board-columns" className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-4">
          {STATUSES.map((col) => {
            const items = filtered.filter((t) => t.status === col);
            const Icon = COLUMN_ICON[col];
            return (
              <section
                key={col}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOverCol(col);
                }}
                onDragLeave={() => setOverCol((c) => (c === col ? null : c))}
                onDrop={(e) => {
                  e.preventDefault();
                  setOverCol(null);
                  if (dragId != null) void move(dragId, col);
                  setDragId(null);
                }}
                className={cn("flex min-h-[50vh] flex-col rounded-2xl p-1.5 transition", overCol === col ? "bg-green-50 ring-2 ring-green-600/40" : "bg-zinc-100/70")}
                aria-label={STATUS_LABEL[col]}
              >
                <header className="group/col relative flex items-center gap-2 px-2 pb-2 pt-1.5">
                  <Icon className={cn("h-4 w-4", col === "resolved" ? "text-green-700" : "text-zinc-500")} aria-hidden />
                  <h2 className="text-[13px] font-semibold text-zinc-800">{STATUS_LABEL[col]}</h2>
                  <span className="rounded-full bg-white px-1.5 text-[11px] font-medium text-zinc-500 tabular shadow-sm">{items.length}</span>
                  <span role="tooltip" className="pointer-events-none absolute left-2 top-full z-30 w-60 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-[11px] leading-snug text-white opacity-0 shadow-lg transition group-hover/col:opacity-100 group-hover/col:delay-300">
                    {COLUMN_HINT[col]}
                  </span>
                </header>
                <div className="flex-1 space-y-1.5">
                  {items.length === 0 && <div className="rounded-xl border border-dashed border-zinc-300 px-3 py-8 text-center text-[11px] text-zinc-400">{filtersActive ? "No matches" : "Drop a card here"}</div>}
                  {items.map((t) => (
                    <TicketCardView key={t.id} t={t} nowMs={nowMs} locked={lockedFor(role, t.department)} dragging={dragId === t.id} onDragStart={() => setDragId(t.id)} onDragEnd={() => setDragId(null)} onMove={move} onOpen={() => setOpenId(t.id)} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
      <TicketDrawer ticketId={openId} onClose={() => setOpenId(null)} onChanged={() => void reload()} />
    </div>
  );
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function initials(name: string) {
  const parts = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

/** Plain words for the reply deadline, plus how much of the window is used. */
function deadline(t: TicketCard, nowMs: number) {
  const state = liveSlaState(t, nowMs);
  const used = Math.min(100, Math.max(3, ((nowMs - t.createdAt) / Math.max(1, t.slaDeadline - t.createdAt)) * 100));
  if (state === "met") return { state, used: 100, text: "On time", cls: "text-green-800", bar: "bg-green-600" };
  if (state === "missed") return { state, used: 100, text: "Answered late", cls: "text-zinc-500", bar: "bg-zinc-300" };
  const left = t.slaDeadline - nowMs;
  if (state === "breached") return { state, used: 100, text: `${fmtDuration(-left)} late`, cls: "text-red-700", bar: "bg-red-700" };
  if (state === "at_risk") return { state, used, text: `${fmtDuration(left)} left`, cls: "text-amber-700", bar: "bg-amber-500" };
  return { state, used, text: `${fmtDuration(left)} left`, cls: "text-zinc-500", bar: "bg-green-600" };
}

function TicketCardView({ t, nowMs, locked, dragging, onDragStart, onDragEnd, onMove, onOpen }: { t: TicketCard; nowMs: number; locked: boolean; dragging: boolean; onDragStart: () => void; onDragEnd: () => void; onMove: (id: number, to: Status) => void; onOpen: () => void }) {
  const next = STATUSES[STATUSES.indexOf(t.status) + 1] as Status | undefined;
  const d = deadline(t, nowMs);
  const done = t.status === "resolved";
  const name = t.customerName ?? t.customerEmail;
  const details = [
    `${t.label} · ${CATEGORY_LABEL[t.category]} · ${cap(t.priority)} urgency`,
    t.followUpCount > 0 && `Customer wrote ${t.followUpCount === 1 ? "again" : `${t.followUpCount} more times`}`,
    t.sentiment === "negative" && "Customer sounds upset",
    t.incidentId != null && "Part of a possible outage",
    t.department && `Team: ${DEPARTMENT_LABEL[t.department] ?? t.department}`,
    locked && OPS_LOCK_TEXT,
  ].filter(Boolean) as string[];
  return (
    <article
      draggable={!locked}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={cn(
        "group/card relative rounded-xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-zinc-200/80 transition hover:shadow-md hover:ring-zinc-300",
        locked ? "cursor-default" : "cursor-grab active:cursor-grabbing",
        dragging && "opacity-40",
        done && "opacity-75 hover:opacity-100",
      )}
    >
      <button onClick={onOpen} className="block w-full px-3 pb-2 pt-2.5 text-left" draggable={false} aria-label={`Open ${t.label}: ${t.title}`}>
        <span className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-zinc-500">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: CATEGORY_COLOR[t.category] }} aria-hidden />
            <span className="truncate">{CATEGORY_LABEL[t.category]}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5 text-zinc-400">
            {t.followUpCount > 0 && (
              <span className="inline-flex items-center gap-0.5 text-[11px]" aria-label={`${t.followUpCount} follow-ups`}>
                <CornerDownRight className="h-3 w-3" />
                {t.followUpCount}
              </span>
            )}
            {t.incidentId != null && <Radar className="h-3.5 w-3.5 text-red-600" aria-label="Possible outage" />}
            {locked && <Lock className="h-3 w-3" aria-label="With Operations" />}
            {!done && (t.priority === "critical" || t.priority === "high") && (
              <span className="rounded-full px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-white" style={{ background: URGENCY_COLOR[t.priority] }}>
                {t.priority}
              </span>
            )}
          </span>
        </span>
        <span className="mt-1.5 line-clamp-2 block text-[13px] font-medium leading-snug text-zinc-900">{t.title}</span>
        <span className="mt-2 flex items-center gap-2">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-[9px] font-semibold text-zinc-600" aria-hidden>
            {initials(name)}
          </span>
          <span className="min-w-0 flex-1 truncate text-[12px] text-zinc-500">{name}</span>
          <span className={cn("inline-flex shrink-0 items-center gap-1 text-[11px] font-medium tabular", d.cls)}>
            {done ? <CheckCircle2 className="h-3 w-3" aria-hidden /> : <Hourglass className={cn("h-3 w-3", d.state === "breached" && "animate-pulse")} aria-hidden />}
            {d.text}
          </span>
        </span>
        {!done && (
          <span className="mt-2 block h-1 overflow-hidden rounded-full bg-zinc-100">
            <span className={cn("block h-full rounded-full", d.bar)} style={{ width: `${d.used}%` }} />
          </span>
        )}
      </button>

      {next && !locked && (
        <button
          onClick={() => onMove(t.id, next)}
          title={`Move to ${STATUS_LABEL[next]}`}
          className="absolute -top-2.5 right-2 z-10 inline-flex h-5 items-center gap-0.5 rounded-full bg-green-700 pl-2 pr-1.5 text-[11px] font-medium text-white opacity-0 shadow-md transition hover:bg-green-800 focus-visible:opacity-100 group-hover/card:opacity-100 pointer-coarse:opacity-100"
        >
          {STATUS_LABEL[next]} <ChevronRight className="h-3 w-3" />
        </button>
      )}

      <div
        role="tooltip"
        className="pointer-events-none absolute inset-x-0 top-full z-30 mt-1 rounded-xl bg-zinc-900 p-3 text-[12px] text-white opacity-0 shadow-xl transition group-hover/card:opacity-100 group-hover/card:delay-500"
      >
        {t.summary && <p className="leading-relaxed text-zinc-100">{t.summary}</p>}
        <ul className={cn("space-y-0.5 text-[11px] text-zinc-400", t.summary && "mt-2")}>
          {details.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </div>
    </article>
  );
}
