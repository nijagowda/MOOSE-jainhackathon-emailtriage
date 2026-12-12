"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, ChevronDown, FileText, Lock, Radar, Users, Wand2, Wrench } from "lucide-react";
import { Button, Card, CardHeader, EmptyState, ErrorBanner, PageHeader, Skeleton, Textarea } from "@/components/ui";
import { PriorityBadge, StatusBadge } from "@/components/badges";
import { SlaCountdown } from "@/components/sla";
import { TicketDrawer } from "@/components/ticket-drawer";
import { OpsUpdatesList, type OpsUpdate } from "@/components/ops-updates";
import { api, useApi, useServerClock } from "@/lib/api";
import { notifyDataChanged } from "@/lib/ops";
import { useTeam } from "@/lib/team";
import { cn, fmtRelative, type Status, type Urgency } from "@/lib/format";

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
      <PageHeader title="Operations" description="Bugs that several customers reported. Find the cause, reply to everyone at once, then close each customer's ticket." />

      {!isOps && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
          <Lock className="h-4 w-4 shrink-0" />
          <span className="flex-1">
            You&apos;re working as <b>Support</b>, so this page is read-only. Only the Operations team can reply to, move or resolve these tickets.
          </span>
          <Button size="sm" variant="primary" loading={switching} onClick={() => void setRole("operations")}>
            <Wrench className="h-3.5 w-3.5" /> Switch to Operations
          </Button>
        </div>
      )}

      {error && !data && <ErrorBanner message={error} onRetry={reload} />}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-3">
          <div role="tablist" aria-label="Bug status" className="inline-flex gap-0.5 rounded-md bg-[#F3F4F6] p-0.5 text-[12px]">
            {(["open", "resolved"] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={cn("rounded px-3 py-1 font-medium", view === v ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-600 hover:text-zinc-900")}
              >
                {v === "open" ? `Needs fixing (${openCount})` : `Resolved (${incidents.length - openCount})`}
              </button>
            ))}
          </div>

          {loading && !data && (
            <div className="space-y-3">
              <Skeleton className="h-48" />
              <Skeleton className="h-48" />
            </div>
          )}
          {data && shown.length === 0 && (
            <Card>
              <EmptyState icon={<Radar className="h-8 w-8" />} title={view === "open" ? "No bugs waiting on Operations" : "Nothing resolved yet"}>
                {view === "open"
                  ? "When 3 or more different customers report the same bug within 2 hours, ResolveIQ groups their tickets and sends them here."
                  : "Bugs move here once every affected customer's ticket is resolved."}
              </EmptyState>
            </Card>
          )}
          {shown.map((inc) => (
            <IncidentCard key={inc.id} inc={inc} nowMs={nowMs} isOps={isOps} onOpenTicket={setOpenTicket} onChanged={refresh} />
          ))}
        </div>

        <aside className="lg:sticky lg:top-4 lg:self-start">
          <Card>
            <CardHeader title="Recent updates" subtitle="What happened to bugs handed to Operations" />
            <div className="thin-scroll max-h-[70vh] overflow-y-auto">{data ? <OpsUpdatesList updates={data.updates} nowMs={nowMs} onSelectIncident={focusIncident} /> : <Skeleton className="m-4 h-40" />}</div>
          </Card>
        </aside>
      </div>

      <TicketDrawer ticketId={openTicket} onClose={() => setOpenTicket(null)} onChanged={() => void refresh()} />
    </div>
  );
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
  return (
    <section id={`inc-${inc.id}`} className={cn("scroll-mt-4 rounded-lg border bg-white", resolved ? "border-zinc-200" : "border-zinc-200 border-l-[3px] border-l-amber-500")}>
      <header className="flex flex-wrap items-start justify-between gap-3 px-4 pb-3 pt-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-zinc-500">{inc.label}</span>
            {!resolved && <PriorityBadge value={inc.severity} />}
            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", resolved ? "bg-green-50 text-green-800" : "bg-amber-100 text-amber-900")}>{resolved ? "Resolved" : `${inc.openTickets} open`}</span>
          </div>
          <h2 className="mt-1 text-[15px] font-semibold leading-snug text-zinc-900">{inc.title}</h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-zinc-500">
            <Users className="h-3.5 w-3.5" /> {inc.affectedCustomers} customers affected · first reported {fmtRelative(inc.firstReportedAt, nowMs)} · latest {fmtRelative(inc.lastReportedAt, nowMs)}
          </p>
        </div>
        {isOps && !resolved && (
          <Button size="sm" variant={confirmAll ? "danger" : "secondary"} loading={busy === "all"} onClick={() => void resolveAll()}>
            <CheckCircle2 className="h-3.5 w-3.5" /> {confirmAll ? `Click again: tell ${inc.openTickets} customer${inc.openTickets === 1 ? "" : "s"} and close` : "Mark fixed and notify everyone"}
          </Button>
        )}
      </header>

      <details className="group border-t border-zinc-100 px-4 py-2 text-[12.5px]">
        <summary className="flex cursor-pointer list-none items-center gap-1 font-medium text-zinc-700 hover:text-zinc-900">
          <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" /> What customers report and where to look
        </summary>
        <p className="mt-1.5 text-zinc-700">{inc.summary}</p>
        <p className="mt-1.5 text-zinc-600">
          <span className="font-medium text-zinc-800">Where to look: </span>
          {inc.suggestedInvestigation}
        </p>
      </details>

      <div className="border-t border-zinc-100">
        <div className="px-4 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Customer tickets ({inc.tickets.length})</div>
        <ul className="divide-y divide-zinc-100">
          {inc.tickets.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
              <button onClick={() => onOpenTicket(t.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-label={`Open ${t.label} from ${t.customerName ?? t.customerEmail}`}>
                <span className="font-mono text-[11px] text-zinc-500">{t.label}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium text-zinc-900 hover:underline">{t.customerName ?? t.customerEmail}</span>
                  <span className="block truncate text-[11px] text-zinc-500">
                    {t.customerEmail}
                    {t.followUpCount > 0 && ` · wrote ${t.followUpCount === 1 ? "again" : `${t.followUpCount} more times`}`}
                  </span>
                </span>
              </button>
              {t.hasDraft && t.status !== "resolved" && (
                <span className="inline-flex items-center gap-0.5 text-[11px] text-zinc-500" title="A reply draft is saved on this ticket">
                  <FileText className="h-3 w-3" /> draft
                </span>
              )}
              <StatusBadge value={t.status} />
              <span className="w-28 text-right text-[11px]">
                <SlaCountdown t={t} nowMs={nowMs} />
              </span>
              {isOps && t.status !== "resolved" && (
                <Button size="sm" variant="ghost" className="h-7 px-2 text-[12px] text-green-800" loading={busy === `t${t.id}`} onClick={() => void resolveOne(t)}>
                  Resolve
                </Button>
              )}
            </li>
          ))}
        </ul>
      </div>

      {isOps && !resolved && (
        <div className="border-t border-zinc-100 px-4 py-3">
          {replyOpen ? (
            <SharedReply inc={inc} onDone={async () => { setReplyOpen(false); await onChanged(); }} onCancel={() => setReplyOpen(false)} />
          ) : (
            <Button size="sm" variant="primary" onClick={() => setReplyOpen(true)}>
              <FileText className="h-3.5 w-3.5" /> Write one reply for all {inc.openTickets} customers
            </Button>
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
