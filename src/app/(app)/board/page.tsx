"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ChevronRight, KanbanSquare, MessagesSquare, Radar } from "lucide-react";
import { Button, EmptyState, ErrorBanner, Input, PageHeader, Select, Skeleton } from "@/components/ui";
import { CategoryBadge, PriorityBadge, SentimentTag } from "@/components/badges";
import { SlaCountdown } from "@/components/sla";
import { TicketDrawer } from "@/components/ticket-drawer";
import { notifyDataChanged } from "@/lib/ops";
import { api, useApi, useServerClock } from "@/lib/api";
import { CATEGORY_LABEL, DEPARTMENT_LABEL, STATUSES, STATUS_LABEL, cn, liveSlaState, type Category, type Status, type Urgency } from "@/lib/format";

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

const COLUMN_HINT: Record<Status, string> = {
  new: "Triaged, awaiting a reply",
  draft_ready: "Reply drafted, needs review",
  ticket_created: "Being worked on",
  resolved: "Closed",
};

export default function BoardPage() {
  const { data, error, loading, reload, setData } = useApi<{ serverNow: number; tickets: TicketCard[] }>("/api/tickets", 10_000);
  const nowMs = useServerClock(data?.serverNow);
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
  const chips = [
    { key: "breached" as const, label: "SLA breached", n: breached, tone: "border-red-200 text-red-700 data-[on=true]:bg-red-600 data-[on=true]:border-red-600 data-[on=true]:text-white" },
    { key: "at_risk" as const, label: "At risk", n: atRisk, tone: "border-amber-200 text-amber-800 data-[on=true]:bg-amber-500 data-[on=true]:border-amber-500 data-[on=true]:text-white" },
    { key: "incident" as const, label: "In an incident", n: incidents, tone: "border-zinc-200 text-zinc-700 data-[on=true]:bg-zinc-900 data-[on=true]:border-zinc-900 data-[on=true]:text-white" },
    { key: "followups" as const, label: "Has follow-ups", n: withFollowUps, tone: "border-zinc-200 text-zinc-700 data-[on=true]:bg-zinc-900 data-[on=true]:border-zinc-900 data-[on=true]:text-white" },
  ];
  const filtersActive = !!(q || cat || sent || prio || dept || quick);

  return (
    <div>
      <PageHeader
        title="Action Board"
        description="Click a card for a quick view. Drag between columns or use the arrow to move it. Every move is saved and logged."
      />
      {error && <ErrorBanner message={error} onRetry={reload} />}

      {tickets.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          {chips.map((c) => (
            <button
              key={c.key}
              data-on={quick === c.key}
              onClick={() => setQuick(quick === c.key ? "" : c.key)}
              disabled={c.n === 0 && quick !== c.key}
              className={cn("inline-flex h-7 items-center gap-1.5 rounded-full border bg-white px-2.5 text-[12px] font-medium disabled:opacity-40", c.tone)}
            >
              {c.label} <span className="tabular opacity-80">{c.n}</span>
            </button>
          ))}
          {filtersActive && (
            <button
              onClick={() => {
                setQ("");
                setCat("");
                setSent("");
                setPrio("");
                setDept("");
                setQuick("");
              }}
              className="ml-1 text-[12px] font-medium text-green-800 hover:underline"
            >
              Clear filters
            </button>
          )}
          {filtersActive && <span className="text-[12px] text-zinc-500">Showing {filtered.length} of {tickets.length}</span>}
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input placeholder="Search tickets, customers…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        <Select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          {Object.entries(CATEGORY_LABEL)
            .filter(([k]) => k !== "spam")
            .map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
        </Select>
        <Select value={prio} onChange={(e) => setPrio(e.target.value)} aria-label="Priority">
          <option value="">All priorities</option>
          {["critical", "high", "medium", "low"].map((u) => (
            <option key={u} value={u}>
              {u[0].toUpperCase() + u.slice(1)}
            </option>
          ))}
        </Select>
        <Select value={sent} onChange={(e) => setSent(e.target.value)} aria-label="Sentiment">
          <option value="">All sentiment</option>
          <option value="negative">Negative</option>
          <option value="neutral">Neutral</option>
          <option value="positive">Positive</option>
        </Select>
        <Select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department">
          <option value="">All teams</option>
          {Object.entries(DEPARTMENT_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <div className="ml-auto flex items-center gap-1.5 text-xs text-zinc-500">
          Sort
          <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort">
            <option value="priority">Priority, then SLA</option>
            <option value="sla">SLA deadline (soonest)</option>
            <option value="recent">Last activity</option>
          </Select>
        </div>
      </div>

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
                    <p className="text-[11px] text-zinc-500">{COLUMN_HINT[col]}</p>
                  </div>
                </header>
                <div className="thin-scroll flex-1 space-y-2 overflow-y-auto px-2 pb-2" style={{ maxHeight: "72vh" }}>
                  {items.length === 0 && <div className="rounded-md border border-dashed border-zinc-300 px-3 py-6 text-center text-[11px] text-zinc-400">Drop tickets here</div>}
                  {items.map((t) => (
                    <TicketCardView key={t.id} t={t} nowMs={nowMs} dragging={dragId === t.id} onDragStart={() => setDragId(t.id)} onDragEnd={() => setDragId(null)} onMove={move} onOpen={() => setOpenId(t.id)} />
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

function TicketCardView({ t, nowMs, dragging, onDragStart, onDragEnd, onMove, onOpen }: { t: TicketCard; nowMs: number; dragging: boolean; onDragStart: () => void; onDragEnd: () => void; onMove: (id: number, to: Status) => void; onOpen: () => void }) {
  const next = STATUSES[STATUSES.indexOf(t.status) + 1] as Status | undefined;
  const state = liveSlaState(t, nowMs);
  return (
    <article
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={cn(
        "group cursor-grab rounded-md border bg-white p-2.5 shadow-[0_1px_0_rgba(0,0,0,0.03)] active:cursor-grabbing",
        dragging && "opacity-40",
        t.status !== "resolved" && state === "breached" ? "border-l-[3px] border-red-300 border-l-red-500" : t.status !== "resolved" && state === "at_risk" ? "border-l-[3px] border-amber-300 border-l-amber-500" : "border-zinc-200",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] text-zinc-500">{t.label}</span>
        <PriorityBadge value={t.priority} />
      </div>
      <button onClick={onOpen} className="mt-1 block w-full text-left text-[13px] font-medium leading-snug text-zinc-900 hover:underline" draggable={false}>
        {t.title}
      </button>
      <div className="mt-1 truncate text-xs text-zinc-500">{t.customerName ?? t.customerEmail}</div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <CategoryBadge value={t.category} />
        {t.followUpCount > 0 && (
          <span className="inline-flex items-center gap-0.5 text-[11px] text-zinc-600" title="Follow-up emails merged into this ticket">
            <MessagesSquare className="h-3 w-3" /> {t.followUpCount}
          </span>
        )}
        {t.incidentId && (
          <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-red-700" title="Linked to a cross-customer incident">
            <Radar className="h-3 w-3" /> INC-{t.incidentId}
          </span>
        )}
        <SentimentTag value={t.sentiment} />
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <SlaCountdown t={t} nowMs={nowMs} />
        {next && (
          <Button size="sm" variant="ghost" className="h-6 px-1.5 text-[11px] opacity-70 group-hover:opacity-100" onClick={() => onMove(t.id, next)} title={`Move to ${STATUS_LABEL[next]}`}>
            {STATUS_LABEL[next]} <ChevronRight className="h-3 w-3" />
          </Button>
        )}
      </div>
    </article>
  );
}
