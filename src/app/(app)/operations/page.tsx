"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, CornerDownRight, FileText, Hourglass, Loader2, Lock, Radar, Search, Users, Wand2 } from "lucide-react";
import { Button, ErrorBanner, Skeleton, Textarea } from "@/components/ui";
import { TicketDrawer } from "@/components/ticket-drawer";
import { OpsUpdatesList, type OpsUpdate } from "@/components/ops-updates";
import { api, useApi, useServerClock } from "@/lib/api";
import { notifyDataChanged } from "@/lib/ops";
import { useTeam } from "@/lib/team";
import { STATUS_LABEL, URGENCY_COLOR, cn, fmtDuration, fmtRelative, liveSlaState, type Status, type Urgency } from "@/lib/format";

interface OpsTicket {
  id: number;
  label: string;
  title: string;
  customerName: string | null;
  customerEmail: string;
  status: Status;
  priority: Urgency;
  slaDeadline: number;
  createdAt: number;
  resolvedAt: number | null;
  followUpCount: number;
  hasDraft: boolean;
}
interface OpsIncident {
  id: number;
  label: string;
  title: string;
  summary: string;
  severity: Urgency;
  status: "open" | "resolved";
  suggestedInvestigation: string;
  firstReportedAt: number;
  lastReportedAt: number;
  affectedCustomers: number;
  openTickets: number;
  tickets: OpsTicket[];
}
interface OpsData {
  serverNow: number;
  incidents: OpsIncident[];
  updates: OpsUpdate[];
}

export default function OperationsPage() {
  const { data, error, loading, reload } = useApi<OpsData>("/api/operations", 10_000);
  const nowMs = useServerClock(data?.serverNow);
  const { role, setRole, switching } = useTeam();
  const [view, setView] = useState<"open" | "resolved">("open");
  const [openTicket, setOpenTicket] = useState<number | null>(null);
  const isOps = role === "operations";

  const incidents = data?.incidents ?? [];
  const shown = incidents.filter((i) => i.status === view);
  const openCount = incidents.filter((i) => i.status === "open").length;
  const refresh = async () => {
    notifyDataChanged();
    await reload();
  };
  const focusIncident = (id: number) => {
    const inc = incidents.find((i) => i.id === id);
    if (inc && inc.status !== view) setView(inc.status);
    setTimeout(() => document.getElementById(`inc-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold tracking-tight text-zinc-900">Operations</h1>
        <div className="flex flex-wrap items-center gap-2">
          {!isOps && (
            <button
              onClick={() => void setRole("operations")}
              disabled={switching}
              title="You're working as Support, so this page is read-only. Only the Operations team can reply to, move or resolve these tickets."
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-amber-50 px-3 text-[12px] font-medium text-amber-900 ring-1 ring-amber-200 transition hover:bg-amber-100 disabled:opacity-60"
            >
              {switching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5" />} Read-only · Switch to Operations
            </button>
          )}
          <div role="tablist" aria-label="Bug status" className="inline-flex gap-0.5 rounded-full bg-zinc-100 p-0.5 text-[12px]">
            {(["open", "resolved"] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={cn("inline-flex h-7 items-center gap-1.5 rounded-full px-3 font-medium transition", view === v ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-600 hover:text-zinc-900")}
              >
                {v === "open" ? "Needs fixing" : "Resolved"}
                <span className="text-zinc-400 tabular">{v === "open" ? openCount : incidents.length - openCount}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && !data && <ErrorBanner message={error} onRetry={reload} />}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          {loading && !data && (
            <div className="space-y-3">
              <Skeleton className="h-56 rounded-2xl" />
              <Skeleton className="h-56 rounded-2xl" />
            </div>
          )}
          {data && shown.length === 0 && (
            <div className="flex flex-col items-center rounded-2xl border border-zinc-200 bg-white px-6 py-14 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-green-50">
                {view === "open" ? <CheckCircle2 className="h-6 w-6 text-green-700" /> : <Radar className="h-6 w-6 text-zinc-400" />}
              </span>
              <p className="mt-3 text-[15px] font-semibold text-zinc-900">{view === "open" ? "No outages right now" : "Nothing resolved yet"}</p>
              <p className="mt-0.5 max-w-sm text-[13px] text-zinc-500" title="When 3 or more different customers report the same bug within 2 hours, ResolveIQ groups their tickets and sends them here.">
                {view === "open" ? "Bugs reported by several customers land here." : "Fixed outages move here."}
              </p>
            </div>
          )}
          {shown.map((inc) => (
            <IncidentCard key={inc.id} inc={inc} nowMs={nowMs} isOps={isOps} onOpenTicket={setOpenTicket} onChanged={refresh} />
          ))}
        </div>

        <aside className="lg:sticky lg:top-4">
          <h2 className="mb-2.5 text-[15px] font-semibold text-zinc-900">Recent updates</h2>
          <div className="rounded-2xl border border-zinc-200 bg-white p-2">{data ? <OpsUpdatesList updates={data.updates} nowMs={nowMs} limit={20} onSelectIncident={focusIncident} /> : <Skeleton className="m-2 h-40" />}</div>
        </aside>
      </div>

      <TicketDrawer ticketId={openTicket} onClose={() => setOpenTicket(null)} onChanged={() => void refresh()} />
    </div>
  );
}

function initials(name: string) {
  const parts = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

function deadline(t: OpsTicket, nowMs: number) {
  const s = liveSlaState(t, nowMs);
  if (s === "met") return { done: true, text: "On time", cls: "text-green-800" };
  if (s === "missed") return { done: true, text: "Answered late", cls: "text-zinc-500" };
  const left = t.slaDeadline - nowMs;
  if (s === "breached") return { done: false, text: `${fmtDuration(-left)} late`, cls: "text-red-700" };
  return { done: false, text: `${fmtDuration(left)} left`, cls: s === "at_risk" ? "text-amber-700" : "text-zinc-500" };
}

function IncidentCard({ inc, nowMs, isOps, onOpenTicket, onChanged }: { inc: OpsIncident; nowMs: number; isOps: boolean; onOpenTicket: (id: number) => void; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);

  async function resolveOne(t: OpsTicket) {
    setBusy(`t${t.id}`);
    try {
      await api(`/api/tickets/${t.id}`, { method: "PATCH", json: { status: "resolved" } });
      toast.success(`${t.label} resolved`);
      await onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function resolveAll() {
    if (!confirmAll) {
      setConfirmAll(true);
      setTimeout(() => setConfirmAll(false), 4000);
      return;
    }
    setBusy("all");
    try {
      const r = await api<{ resolved: number; notified?: number }>(`/api/operations/incidents/${inc.id}/resolve`, { method: "POST" });
      toast.success(`${inc.label} resolved`, { description: `${r.notified ? `${r.notified} customer${r.notified === 1 ? "" : "s"} told it is fixed. ` : ""}${r.resolved} ticket${r.resolved === 1 ? "" : "s"} closed.` });
      await onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
      setConfirmAll(false);
    }
  }

  const resolved = inc.status === "resolved";
  const total = inc.tickets.length;
  const fixed = inc.tickets.filter((t) => t.status === "resolved").length;
  const pct = total ? (fixed / total) * 100 : 0;
  return (
    <section id={`inc-${inc.id}`} className="scroll-mt-4 overflow-hidden rounded-2xl border border-zinc-200 bg-white">
      <header className={cn("relative px-5 pb-4 pt-4", resolved ? "bg-gradient-to-br from-green-50 to-white" : "bg-gradient-to-br from-red-50 via-orange-50/60 to-white")}>
        <div className="flex items-start gap-3">
          <span className={cn("relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", resolved ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700")}>
            {!resolved && <span className="absolute inset-0 animate-ping rounded-xl bg-red-200 opacity-40" />}
            {resolved ? <CheckCircle2 className="relative h-5 w-5" /> : <Radar className="relative h-5 w-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="font-mono text-zinc-500">{inc.label}</span>
              {!resolved && (
                <span className="rounded-full px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-white" style={{ background: URGENCY_COLOR[inc.severity] }}>
                  {inc.severity}
                </span>
              )}
              <span className="text-zinc-400">· first reported {fmtRelative(inc.firstReportedAt, nowMs)}</span>
            </div>
            <h2 className="mt-1 text-[17px] font-semibold leading-snug tracking-tight text-zinc-900">{inc.title.replace(/^Possible incident:\s*/i, "")}</h2>
          </div>
          <span className="group/look relative shrink-0">
            <span className="inline-flex h-8 cursor-help items-center gap-1.5 rounded-full bg-white px-3 text-[12px] font-medium text-zinc-700 shadow-sm ring-1 ring-zinc-200">
              <Search className="h-3.5 w-3.5" /> Where to look
            </span>
            <span role="tooltip" className="pointer-events-none absolute right-0 top-full z-30 mt-1.5 w-80 max-w-[80vw] rounded-xl bg-zinc-900 p-3 text-[12px] leading-relaxed text-white opacity-0 shadow-xl transition group-hover/look:opacity-100 group-hover/look:delay-200">
              <span className="block text-[10px] font-semibold uppercase tracking-wide text-zinc-400">What customers report</span>
              <span className="mt-0.5 block text-zinc-100">{inc.summary}</span>
              <span className="mt-2 block text-[10px] font-semibold uppercase tracking-wide text-zinc-400">Where to look</span>
              <span className="mt-0.5 block text-zinc-100">{inc.suggestedInvestigation}</span>
            </span>
          </span>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <div className="flex -space-x-2" aria-hidden>
            {inc.tickets.slice(0, 5).map((t) => (
              <span key={t.id} className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-[10px] font-semibold text-zinc-600 ring-2 ring-white shadow-sm">
                {initials(t.customerName ?? t.customerEmail)}
              </span>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between text-[12px]">
              <span className="font-medium text-zinc-800">
                <Users className="mr-1 inline h-3.5 w-3.5 text-zinc-400" />
                {inc.affectedCustomers} customers affected
              </span>
              <span className="text-zinc-500 tabular">
                {fixed} of {total} fixed
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white ring-1 ring-inset ring-zinc-200" role="img" aria-label={`${fixed} of ${total} customer tickets resolved`}>
              <div className="h-full rounded-full bg-green-600 transition-all duration-700" style={{ width: `${pct}%` }} />
            </div>
          </div>
        </div>
      </header>

      <ul className="p-1.5">
        {inc.tickets.map((t) => {
          const d = deadline(t, nowMs);
          const done = t.status === "resolved";
          const name = t.customerName ?? t.customerEmail;
          return (
            <li key={t.id} className="group/t flex items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-zinc-50">
              <button
                onClick={() => onOpenTicket(t.id)}
                title={`${t.label} · ${t.customerEmail} · ${STATUS_LABEL[t.status]}${t.followUpCount > 0 ? ` · wrote ${t.followUpCount === 1 ? "again" : `${t.followUpCount} more times`}` : ""}${t.hasDraft && !done ? " · reply draft saved" : ""}`}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                aria-label={`Open ${t.label} from ${name}`}
              >
                <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-[11px] font-semibold text-zinc-600">
                  {initials(name)}
                  <span className={cn("absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white", done ? "bg-green-600" : "bg-red-600")} aria-hidden />
                </span>
                <span className={cn("truncate text-[13px] font-medium", done ? "text-zinc-500" : "text-zinc-900")}>{name}</span>
                {t.followUpCount > 0 && <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-label="Wrote again" />}
                {t.hasDraft && !done && <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-label="Reply draft saved" />}
              </button>
              <span className={cn("inline-flex shrink-0 items-center gap-1 text-[11px] font-medium tabular", d.cls)}>
                {d.done ? <CheckCircle2 className="h-3 w-3" /> : <Hourglass className="h-3 w-3" />}
                {d.text}
              </span>
              {isOps && !done && (
                <button
                  onClick={() => void resolveOne(t)}
                  disabled={busy === `t${t.id}`}
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-green-700 px-2 text-[11px] font-medium text-white opacity-0 shadow-sm transition hover:bg-green-800 focus-visible:opacity-100 group-hover/t:opacity-100 pointer-coarse:opacity-100 disabled:opacity-60"
                >
                  {busy === `t${t.id}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />} Resolve
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {isOps && !resolved && (
        <div className="border-t border-zinc-100 px-4 py-3">
          {replyOpen ? (
            <SharedReply inc={inc} onDone={async () => { setReplyOpen(false); await onChanged(); }} onCancel={() => setReplyOpen(false)} />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" className="rounded-full" loading={busy === "all"} onClick={() => void resolveAll()} title="Tell every affected customer it's fixed and close their tickets">
                <CheckCircle2 className="h-3.5 w-3.5" /> {confirmAll ? `Click again to notify ${inc.openTickets}` : "Mark fixed & notify all"}
              </Button>
              <Button className="rounded-full" onClick={() => setReplyOpen(true)} title={`Save one reply as a draft on all ${inc.openTickets} open tickets`}>
                <FileText className="h-3.5 w-3.5" /> One reply for all
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

const TOKEN = "{{first_name}}";

function SharedReply({ inc, onDone, onCancel }: { inc: OpsIncident; onDone: () => Promise<void>; onCancel: () => void }) {
  const [text, setText] = useState(`Hi ${TOKEN},\n\n`);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState<"gen" | "save" | null>(null);
  const firstOpen = inc.tickets.find((t) => t.status !== "resolved");
  const previewName = firstOpen?.customerName?.split(/\s+/)[0] ?? "there";

  async function generate() {
    setBusy("gen");
    try {
      const r = await api<{ body: string; source: string; provider: string | null; warnings: string[] }>(`/api/operations/incidents/${inc.id}/draft`, { method: "POST" });
      setText(r.body);
      setWarnings(r.warnings);
      toast.success(r.source === "ai" ? "Reply written by AI. Review it before saving." : "Safe template used (AI unavailable)");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function save() {
    setBusy("save");
    try {
      const r = await api<{ saved: number }>(`/api/operations/incidents/${inc.id}/draft`, { method: "PUT", json: { body: text } });
      toast.success(`Draft saved to ${r.saved} ticket${r.saved === 1 ? "" : "s"}`, { description: "Each one has the customer's own first name. Nothing has been sent." });
      await onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[13px] font-semibold text-zinc-900">One reply for all {inc.openTickets} customers</div>
          <div className="text-[11px] text-zinc-500">
            <code className="rounded bg-zinc-100 px-1">{TOKEN}</code> becomes each customer&apos;s first name. It&apos;s saved as a draft on every open ticket; nothing is sent.
          </div>
        </div>
        <Button size="sm" variant="secondary" loading={busy === "gen"} onClick={() => void generate()}>
          <Wand2 className="h-3.5 w-3.5" /> Write with AI
        </Button>
      </div>
      {warnings.map((w) => (
        <div key={w} className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-800">
          ⚠ {w}
        </div>
      ))}
      <Textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} aria-label="Shared reply" />
      {text.includes(TOKEN) && (
        <p className="text-[11px] text-zinc-500">
          Preview for {firstOpen?.customerName ?? "the first customer"}: <span className="text-zinc-700">&ldquo;{text.split(TOKEN).join(previewName).split("\n")[0]}&rdquo;</span>
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" variant="primary" disabled={text.trim().length < 20} loading={busy === "save"} onClick={() => void save()}>
          Save draft to {inc.openTickets} ticket{inc.openTickets === 1 ? "" : "s"}
        </Button>
      </div>
    </div>
  );
}
