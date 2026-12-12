"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { ChevronRight, KanbanSquare, Lock, SlidersHorizontal } from "lucide-react";
import { OPS_LOCK_TEXT, lockedFor, useTeam } from "@/lib/team";
import { Button, EmptyState, ErrorBanner, Input, PageHeader, Select, Skeleton } from "@/components/ui";
import { PriorityBadge } from "@/components/badges";
import { TicketDrawer } from "@/components/ticket-drawer";
import { notifyDataChanged } from "@/lib/ops";
import { api, useApi, useServerClock } from "@/lib/api";
import { CATEGORY_LABEL, DEPARTMENT_LABEL, STATUSES, STATUS_LABEL, cn, fmtDuration, liveSlaState, type Category, type Status, type Urgency } from "@/lib/format";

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

const TIPS_KEY = "resolveiq.board.tips.hidden";
function subscribeTips(cb: () => void) {
  window.addEventListener(TIPS_KEY, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(TIPS_KEY, cb);
    window.removeEventListener("storage", cb);
  };
}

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
  const tipsHidden = useSyncExternalStore(subscribeTips, () => window.localStorage.getItem(TIPS_KEY) === "1", () => false);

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
    { key: "" as const, label: "Everything", n: tickets.length, title: "Show every ticket" },
    { key: "breached" as const, label: "Overdue", n: breached, title: "The reply deadline has passed" },
    { key: "at_risk" as const, label: "Due soon", n: atRisk, title: "Less than a quarter of the reply time is left" },
    { key: "followups" as const, label: "Customer wrote again", n: withFollowUps, title: "The customer sent more emails; they were added to the same ticket" },
    { key: "incident" as const, label: "Possible outage", n: incidents, title: "Several customers report the same problem" },
  ];
  const extraFilters = [cat, sent, prio, dept].filter(Boolean).length + (sort !== "priority" ? 1 : 0);
  const filtersActive = !!(q || cat || sent || prio || dept || quick);
  const showMore = moreFilters || extraFilters > 0;

  return (
    <div>
      <PageHeader
        title="Action Board"
        description="Every customer problem is one card. Cards move left to right as you work on them, from New to Resolved."
      />
      {error && <ErrorBanner message={error} onRetry={reload} />}

      {tickets.length > 0 && !tipsHidden && (
        <div className="mb-4 flex flex-wrap items-start gap-x-8 gap-y-2 rounded-lg border border-green-200 bg-green-50/60 px-4 py-3 text-[13px] text-zinc-700">
          <span className="flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-green-800 text-[11px] font-semibold text-white">1</span> Click a card to read the emails and reply.
          </span>
          <span className="flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-green-800 text-[11px] font-semibold text-white">2</span> Move it with the button on the card, or drag it.
          </span>
          <span className="flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-green-800 text-[11px] font-semibold text-white">3</span>
            <span>
              <span className="mr-1 inline-block h-3 w-1 rounded-sm bg-red-600 align-middle" /> Red edge = overdue, <span className="mx-1 inline-block h-3 w-1 rounded-sm bg-amber-500 align-middle" /> amber = due soon.
            </span>
          </span>
          <button
            onClick={() => {
              window.localStorage.setItem(TIPS_KEY, "1");
              window.dispatchEvent(new Event(TIPS_KEY));
            }}
            className="ml-auto text-[12px] font-medium text-green-800 hover:underline"
          >
            Got it, hide tips
          </button>
        </div>
      )}

      {tickets.length > 0 && (
        <div className="mb-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-medium text-zinc-500">Show:</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick views">
              {views.map((v) => (
                <button
                  key={v.key || "all"}
                  title={v.title}
                  aria-pressed={quick === v.key}
                  onClick={() => setQuick(v.key)}
                  disabled={v.n === 0 && quick !== v.key}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium disabled:opacity-40",
                    quick === v.key ? "border-green-800 bg-green-800 text-white" : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300",
                  )}
                >
                  {v.label}
                  <span className={cn("tabular", quick === v.key ? "text-white/80" : v.key === "breached" && v.n > 0 ? "text-red-700" : "text-zinc-400")}>{v.n}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 xl:ml-auto">
              <div className="w-56">
                <Input placeholder="Search by customer, order or title…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tickets" />
              </div>
              <button
                onClick={() => setMoreFilters(!showMore)}
                aria-expanded={showMore}
                className={cn("inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-[12px] font-medium", showMore ? "border-zinc-300 bg-zinc-50 text-zinc-900" : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300")}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" /> More filters{extraFilters > 0 && <span className="rounded-full bg-green-800 px-1.5 text-[10px] text-white">{extraFilters}</span>}
              </button>
            </div>
          </div>

          {showMore && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 bg-white p-2">
              <Select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Type of request">
                <option value="">Any type of request</option>
                {Object.entries(CATEGORY_LABEL)
                  .filter(([k]) => k !== "spam")
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </Select>
              <Select value={prio} onChange={(e) => setPrio(e.target.value)} aria-label="Priority">
                <option value="">Any priority</option>
                {["critical", "high", "medium", "low"].map((u) => (
                  <option key={u} value={u}>
                    {u[0].toUpperCase() + u.slice(1)}
                  </option>
                ))}
              </Select>
              <Select value={sent} onChange={(e) => setSent(e.target.value)} aria-label="Customer mood">
                <option value="">Any customer mood</option>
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
              <div className="flex items-center gap-1.5 text-[12px] text-zinc-500">
                Order by
                <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Order by">
                  <option value="priority">Most urgent first</option>
                  <option value="sla">Deadline, soonest first</option>
                  <option value="recent">Latest activity first</option>
                </Select>
              </div>
            </div>
          )}

          {filtersActive && (
            <div className="text-[12px] text-zinc-500">
              Showing {filtered.length} of {tickets.length} tickets.{" "}
              <button
                onClick={() => {
                  setQ("");
                  setCat("");
                  setSent("");
                  setPrio("");
                  setDept("");
                  setQuick("");
                }}
                className="font-medium text-green-800 hover:underline"
              >
                Show everything
              </button>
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
        <div className="rounded-lg border border-zinc-200 bg-white">
          <EmptyState icon={<KanbanSquare className="h-10 w-10" />} title="No tickets yet">
            Tickets are created automatically when emails are processed.{" "}
            <Link href="/inbox" className="text-green-800 underline">
              Load the sample inbox
            </Link>
            .
          </EmptyState>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {STATUSES.map((col) => {
            const items = filtered.filter((t) => t.status === col);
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
                className={cn("flex min-h-[60vh] flex-col rounded-lg border bg-[#F3F4F6]", overCol === col ? "border-green-600 bg-green-50/50" : "border-zinc-200")}
                aria-label={STATUS_LABEL[col]}
              >
                <header className="flex items-center justify-between px-3 pb-2 pt-3">
                  <div>
                    <h2 className="text-[13px] font-semibold text-zinc-800">
                      {STATUS_LABEL[col]} <span className="ml-1 font-normal text-zinc-400 tabular">{items.length}</span>
                    </h2>
                    <p className="mt-0.5 text-[11px] leading-snug text-zinc-500">{COLUMN_HINT[col]}</p>
                  </div>
                </header>
                <div className="thin-scroll flex-1 space-y-2 overflow-y-auto px-2 pb-2" style={{ maxHeight: "72vh" }}>
                  {items.length === 0 && <div className="rounded-md border border-dashed border-zinc-300 px-3 py-6 text-center text-[11px] text-zinc-400">{filtersActive ? "No matching tickets here" : "No tickets here yet. Move one here when it gets to this stage."}</div>}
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

/** Plain words for the reply deadline. */
function deadlineText(t: TicketCard, nowMs: number) {
  const state = liveSlaState(t, nowMs);
  if (state === "met") return { text: "Answered on time", cls: "text-green-800" };
  if (state === "missed") return { text: "Answered late", cls: "text-zinc-500" };
  const left = t.slaDeadline - nowMs;
  if (state === "breached") return { text: `Overdue by ${fmtDuration(-left)}`, cls: "text-red-700" };
  if (state === "at_risk") return { text: `Reply due in ${fmtDuration(left)}`, cls: "text-amber-700" };
  return { text: `Reply due in ${fmtDuration(left)}`, cls: "text-zinc-500" };
}

function TicketCardView({ t, nowMs, locked, dragging, onDragStart, onDragEnd, onMove, onOpen }: { t: TicketCard; nowMs: number; locked: boolean; dragging: boolean; onDragStart: () => void; onDragEnd: () => void; onMove: (id: number, to: Status) => void; onOpen: () => void }) {
  const next = STATUSES[STATUSES.indexOf(t.status) + 1] as Status | undefined;
  const state = liveSlaState(t, nowMs);
  const due = deadlineText(t, nowMs);
  const notes = [
    t.followUpCount > 0 && `Wrote ${t.followUpCount === 1 ? "again" : `${t.followUpCount} more times`}`,
    t.sentiment === "negative" && "Upset",
    t.incidentId != null && t.department !== "operations" && "Possible outage",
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
        "group rounded-md border bg-white shadow-[0_1px_0_rgba(0,0,0,0.03)]",
        locked ? "cursor-default" : "cursor-grab active:cursor-grabbing",
        dragging && "opacity-40",
        t.status !== "resolved" && state === "breached" ? "border-zinc-200 border-l-[3px] border-l-red-600" : t.status !== "resolved" && state === "at_risk" ? "border-zinc-200 border-l-[3px] border-l-amber-500" : "border-zinc-200",
      )}
    >
      <button onClick={onOpen} className="block w-full px-3 pb-2 pt-2.5 text-left" draggable={false} aria-label={`Open ${t.label}: ${t.title}`}>
        <span className="flex items-center justify-between gap-2 text-[11px] text-zinc-500">
          <span className="truncate">{CATEGORY_LABEL[t.category] ?? t.category}</span>
          {(t.priority === "critical" || t.priority === "high") && t.status !== "resolved" ? <PriorityBadge value={t.priority} /> : <span className="font-mono">{t.label}</span>}
        </span>
        <span className="mt-1 block text-[13px] font-medium leading-snug text-zinc-900 group-hover:underline">{t.title}</span>
        <span className="mt-0.5 block truncate text-[12px] text-zinc-500">{t.customerName ?? t.customerEmail}</span>
        {(notes.length > 0 || t.department === "operations") && (
          <span className="mt-1.5 flex flex-wrap gap-1">
            {t.department === "operations" && (
              <span className="inline-flex items-center gap-0.5 rounded bg-green-50 px-1.5 py-0.5 text-[11px] font-medium text-green-800" title={locked ? OPS_LOCK_TEXT : "Several customers reported this bug: your team owns it."}>
                {locked && <Lock className="h-2.5 w-2.5" />} With Operations
              </span>
            )}
            {notes.map((n) => (
              <span key={n} className={cn("rounded px-1.5 py-0.5 text-[11px]", n === "Possible outage" ? "bg-red-50 text-red-700" : "bg-[#F3F4F6] text-zinc-700")}>
                {n}
              </span>
            ))}
          </span>
        )}
      </button>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 border-t border-zinc-100 px-3 py-1.5">
        <span className={cn("whitespace-nowrap text-[11px] font-medium tabular", due.cls)}>{due.text}</span>
        {next && !locked && (
          <Button size="sm" variant="ghost" className="-mr-1.5 ml-auto h-6 whitespace-nowrap px-1.5 text-[11px] text-green-800" onClick={() => onMove(t.id, next)} title={`Move this ticket to ${STATUS_LABEL[next]}`}>
            {STATUS_LABEL[next]} <ChevronRight className="h-3 w-3" />
          </Button>
        )}
      </div>
    </article>
  );
}
