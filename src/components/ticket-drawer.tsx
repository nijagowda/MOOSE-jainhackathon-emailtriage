"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowUpRight, Lock, Mail, MessagesSquare, Radar, Wrench, X } from "lucide-react";
import { OPS_LOCK_TEXT, lockedFor, useTeam } from "@/lib/team";
import { api, useServerClock } from "@/lib/api";
import { notifyDataChanged } from "@/lib/ops";
import { DEPARTMENT_LABEL, STATUSES, STATUS_LABEL, cn, fmtRelative, type Category, type Status, type Urgency } from "@/lib/format";
import { CategoryBadge, PriorityBadge, SentimentTag } from "./badges";
import { SlaBar, SlaCountdown } from "./sla";
import { Button, Skeleton } from "./ui";

interface DrawerDetail {
  serverNow: number;
  ticket: {
    id: number;
    label: string;
    title: string;
    summary: string;
    category: Category;
    sentiment: string;
    effectivePriority: Urgency;
    priorityReasons: string[];
    status: Status;
    department: string | null;
    routingReason: string | null;
    followUpCount: number;
    slaPolicyName: string | null;
    slaDeadline: number;
    createdAt: number;
    resolvedAt: number | null;
    incidentId: number | null;
  };
  customer: { name: string | null; email: string } | null;
  thread: Array<{ id: number; fromName: string | null; fromEmail: string; subject: string; body: string; receivedAt: number; analysis: { requestedAction: string | null; isFollowUp: boolean } | null }>;
}

/** Side panel to triage a ticket without leaving the board. */
export function TicketDrawer({ ticketId, onClose, onChanged }: { ticketId: number | null; onClose: () => void; onChanged: () => void }) {
  // Results are keyed by ticket id, so switching tickets never shows the previous one's data.
  const [loaded, setLoaded] = useState<{ id: number; d?: DrawerDetail; error?: string } | null>(null);
  const d = loaded && loaded.id === ticketId ? (loaded.d ?? null) : null;
  const error = loaded && loaded.id === ticketId ? (loaded.error ?? null) : null;
  const setD = (next: DrawerDetail) => setLoaded({ id: next.ticket.id, d: next });
  const [busy, setBusy] = useState<Status | null>(null);
  const { role } = useTeam();
  const nowMs = useServerClock(d?.serverNow);

  useEffect(() => {
    if (ticketId == null) return;
    api<DrawerDetail>(`/api/tickets/${ticketId}`)
      .then((next) => setLoaded({ id: ticketId, d: next }))
      .catch((e) => setLoaded({ id: ticketId, error: (e as Error).message }));
  }, [ticketId]);

  useEffect(() => {
    if (ticketId == null) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [ticketId, onClose]);

  if (ticketId == null) return null;
  const locked = lockedFor(role, d?.ticket.department);

  async function setStatus(to: Status) {
    if (!d || d.ticket.status === to) return;
    setBusy(to);
    try {
      await api(`/api/tickets/${d.ticket.id}`, { method: "PATCH", json: { status: to } });
      setD({ ...d, ticket: { ...d.ticket, status: to, resolvedAt: to === "resolved" ? nowMs : null } });
      toast.success(`${d.ticket.label} → ${STATUS_LABEL[to]}`);
      onChanged();
      notifyDataChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const t = d?.ticket;
  const latest = d?.thread[d.thread.length - 1];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-zinc-900/20" onMouseDown={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Ticket quick view"
        className="flex h-full w-full max-w-md flex-col border-l border-zinc-200 bg-white shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-zinc-500">{t?.label ?? "…"}</span>
            {t && <PriorityBadge value={t.effectivePriority} />}
          </div>
          <div className="flex items-center gap-1">
            {t && (
              <Link href={`/tickets/${t.id}`} className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-green-800 hover:bg-green-50">
                Full ticket <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            )}
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="thin-scroll flex-1 space-y-4 overflow-y-auto p-4">
          {error && <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</div>}
          {!t && !error && (
            <div className="space-y-3">
              <Skeleton className="h-6 w-3/4" />
              <Skeleton className="h-16" />
              <Skeleton className="h-24" />
            </div>
          )}
          {t && d && (
            <>
              <div>
                <h2 className="text-[15px] font-semibold leading-snug text-zinc-900">{t.title}</h2>
                <div className="mt-1 text-xs text-zinc-500">
                  {d.customer?.name ?? d.customer?.email} · {d.customer?.email}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <CategoryBadge value={t.category} />
                  <SentimentTag value={t.sentiment} />
                  {t.followUpCount > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-[11px] text-zinc-600">
                      <MessagesSquare className="h-3 w-3" /> {t.followUpCount} follow-up{t.followUpCount > 1 ? "s" : ""}
                    </span>
                  )}
                  {t.incidentId && (
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-red-700">
                      <Radar className="h-3 w-3" /> INC-{t.incidentId}
                    </span>
                  )}
                </div>
              </div>

              {t.department === "operations" && <OpsNotice locked={locked} incidentId={t.incidentId} />}

              <section>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Status</div>
                <div className="grid grid-cols-4 gap-1 rounded-md bg-zinc-100 p-0.5">
                  {STATUSES.map((s) => (
                    <button
                      key={s}
                      onClick={() => void setStatus(s)}
                      disabled={busy != null || locked}
                      title={locked ? OPS_LOCK_TEXT : undefined}
                      className={cn("rounded px-1 py-1 text-[11px] font-medium", t.status === s ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-600 hover:text-zinc-900")}
                    >
                      {STATUS_LABEL[s]}
                    </button>
                  ))}
                </div>
              </section>

              <section className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">SLA · {t.slaPolicyName ?? "policy"}</span>
                  <SlaCountdown t={t} nowMs={nowMs} />
                </div>
                <SlaBar t={t} nowMs={nowMs} />
              </section>

              <section>
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Summary</div>
                <p className="text-[13px] leading-relaxed text-zinc-800">{t.summary}</p>
                {latest?.analysis?.requestedAction && (
                  <p className="mt-1.5 text-xs text-zinc-600">
                    <span className="font-medium">Asks for:</span> {latest.analysis.requestedAction}
                  </p>
                )}
              </section>

              {t.priorityReasons.length > 0 && (
                <section>
                  <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Why this priority</div>
                  <ul className="list-disc space-y-0.5 pl-4 text-xs text-zinc-700">
                    {t.priorityReasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </section>
              )}

              <section>
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Routing</div>
                <p className="text-xs text-zinc-700">
                  {t.department ? DEPARTMENT_LABEL[t.department] ?? t.department : "Unassigned"}
                  {t.routingReason && <span className="text-zinc-500"> — {t.routingReason}</span>}
                </p>
              </section>

              <section>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Latest emails</div>
                <ol className="space-y-2">
                  {d.thread
                    .slice(-3)
                    .reverse()
                    .map((e) => (
                      <li key={e.id} className="rounded-md border border-zinc-200 p-2.5">
                        <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                          <Mail className="h-3 w-3" />
                          <span className="truncate font-medium text-zinc-700">{e.fromName ?? e.fromEmail}</span>
                          {e.analysis?.isFollowUp && <span className="rounded bg-zinc-100 px-1">follow-up</span>}
                          <span className="ml-auto shrink-0">{fmtRelative(e.receivedAt, nowMs)}</span>
                        </div>
                        <div className="mt-1 text-xs font-medium text-zinc-800">{e.subject}</div>
                        <p className="mt-0.5 line-clamp-3 whitespace-pre-line text-xs text-zinc-600">{e.body}</p>
                      </li>
                    ))}
                </ol>
                {d.thread.length > 3 && <p className="mt-1.5 text-[11px] text-zinc-500">+{d.thread.length - 3} earlier email(s) in the full ticket.</p>}
              </section>
            </>
          )}
        </div>

        {t && locked && (
          <div className="flex items-center gap-2 border-t border-zinc-100 px-4 py-3">
            <Link href="/operations" className="flex-1">
              <Button className="w-full">
                <Wrench className="h-4 w-4" /> See it on the Operations page
              </Button>
            </Link>
          </div>
        )}
        {t && !locked && (
          <div className="flex items-center gap-2 border-t border-zinc-100 px-4 py-3">
            <Link href={`/tickets/${t.id}#reply`} className="flex-1">
              <Button variant="primary" className="w-full">
                Draft a reply
              </Button>
            </Link>
            {t.status !== "resolved" && (
              <Button loading={busy === "resolved"} onClick={() => void setStatus("resolved")}>
                Resolve
              </Button>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

/** Shown on tickets handed to the Operations team (a bug several customers reported). */
export function OpsNotice({ locked, incidentId }: { locked: boolean; incidentId: number | null }) {
  return (
    <div className={cn("flex gap-2 rounded-md border px-3 py-2 text-xs", locked ? "border-amber-200 bg-amber-50 text-amber-900" : "border-green-200 bg-green-50 text-green-900")}>
      {locked ? <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
      <div>
        <div className="font-semibold">With Operations{incidentId ? ` · INC-${incidentId}` : ""}</div>
        <div className="mt-0.5">
          {locked ? "Several customers reported this bug, so the Operations team owns it. You can read it; only Operations can reply, move or resolve it." : "Your team owns this ticket. Reply to all affected customers at once from the Operations page."}
        </div>
      </div>
    </div>
  );
}
