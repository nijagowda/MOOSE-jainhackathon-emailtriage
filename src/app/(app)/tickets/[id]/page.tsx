"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Bot, CheckCircle2, ChevronDown, Copy, GitMerge, Mail, Radar, ShieldAlert, Sparkles, User, Wand2 } from "lucide-react";
import { Button, Card, CardHeader, EmptyState, ErrorBanner, Skeleton, Textarea } from "@/components/ui";
import { CategoryBadge, PriorityBadge, SentimentTag, StatusBadge, Tag } from "@/components/badges";
import { SlaBar, SlaCountdown } from "@/components/sla";
import { api, useApi, useServerClock } from "@/lib/api";
import { notifyDataChanged } from "@/lib/ops";
import { OPS_LOCK_TEXT, lockedFor, useTeam } from "@/lib/team";
import { OpsNotice } from "@/components/ticket-drawer";
import { DEPARTMENT_LABEL, STATUSES, STATUS_LABEL, cn, fmtDateTime, fmtRelative, type Category, type Status, type Urgency } from "@/lib/format";

interface Analysis {
  category: Category;
  categorySource: string;
  reasoning: string;
  reasoningTags: string[];
  sentiment: string;
  llmUrgency: Urgency | null;
  ruleUrgency: Urgency;
  finalUrgency: Urgency;
  urgencyFactors: string[];
  urgencyExplanation: string[];
  summary: string;
  requestedAction: string | null;
  product: string | null;
  amount: number | null;
  currency: string | null;
  isFollowUp: boolean;
  injectionSuspected: boolean;
  provider: string;
  model: string | null;
  latencyMs: number | null;
  aiError: string | null;
}
interface ThreadEmail {
  id: number;
  messageId: string | null;
  fromName: string | null;
  fromEmail: string;
  subject: string;
  body: string;
  receivedAt: number;
  source: string;
  inReplyTo: string | null;
  analysis: Analysis | null;
  identifiers: Array<{ kind: string; value: string; raw: string; source: string }>;
  match: null | { decision: string; totalScore: number | null; senderScore: number | null; identifierScore: number | null; subjectScore: number | null; semanticScore: number | null; semanticMethod: string | null; explanation: string[]; blockers: string[] };
}
interface Detail {
  serverNow: number;
  ticket: {
    id: number;
    label: string;
    title: string;
    summary: string;
    category: Category;
    sentiment: string;
    baseUrgency: Urgency;
    effectivePriority: Urgency;
    priorityReasons: string[];
    status: Status;
    department: string | null;
    routingReason: string | null;
    followUpCount: number;
    escalationLevel: number;
    slaPolicyName: string;
    slaDeadline: number;
    createdAt: number;
    lastActivityAt: number;
    resolvedAt: number | null;
    atRiskFraction: number;
  };
  customer: { id: number; name: string | null; email: string };
  thread: ThreadEmail[];
  sent: Array<{ id: number; toEmail: string; subject: string; body: string; kind: string; sentBy: string; sentVia?: string | null; createdAt: number }>;
  drafts: Array<{ id: number; body: string; source: string; provider: string | null; warnings: string[]; version: number; createdAt: number }>;
  activity: Array<{ id: number; type: string; actor: string; message: string; createdAt: number }>;
  incident: null | { id: number; title: string; summary: string; severity: Urgency; suggestedInvestigation: string; relatedTickets: Array<{ id: number; label: string; title: string }> };
  otherTickets: Array<{ id: number; label: string; title: string; status: string }>;
}

const pct = (n: number | null) => (n == null ? "n/a" : `${Math.round(n * 100)}%`);

export default function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error, loading, reload } = useApi<Detail>(`/api/tickets/${id}`, 15_000);
  const nowMs = useServerClock(data?.serverNow);
  const [busy, setBusy] = useState<string | null>(null);
  const { role } = useTeam();

  if (loading && !data)
    return (
      <div className="space-y-3">
        <Skeleton className="h-16" />
        <Skeleton className="h-96" />
      </div>
    );
  if (error && !data) return <ErrorBanner message={error} onRetry={reload} />;
  if (!data) return null;
  const t = data.ticket;
  const locked = lockedFor(role, t.department);

  async function setStatus(to: Status) {
    setBusy(to);
    try {
      await api(`/api/tickets/${t.id}`, { method: "PATCH", json: { status: to } });
      toast.success(`Moved to ${STATUS_LABEL[to]}`);
      notifyDataChanged();
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const ids = [...new Map(data.thread.flatMap((e) => e.identifiers).map((i) => [`${i.kind}:${i.value}`, i])).values()];
  const latest = [...data.thread].reverse().find((e) => e.analysis)?.analysis;
  const amounts = data.thread.map((e) => e.analysis).filter((a) => a?.amount != null);

  return (
    <div>
      <Link href="/board" className="mb-3 inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900">
        <ArrowLeft className="h-3.5 w-3.5" /> Action Board
      </Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-zinc-500">{t.label}</span>
            <StatusBadge value={t.status} />
            <PriorityBadge value={t.effectivePriority} />
            <CategoryBadge value={t.category} />
            <SentimentTag value={t.sentiment} />
          </div>
          <h1 className="mt-1 text-lg font-semibold tracking-tight">{t.title}</h1>
          <p className="text-xs text-zinc-500">
            {data.customer.name ?? data.customer.email} · {data.customer.email} · opened {fmtDateTime(t.createdAt)} · {t.followUpCount} follow-up{t.followUpCount === 1 ? "" : "s"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {!locked && STATUSES.filter((s) => s !== t.status).map((s) => (
            <Button key={s} size="sm" variant={s === "resolved" ? "primary" : "secondary"} loading={busy === s} onClick={() => setStatus(s)}>
              {s === "resolved" && <CheckCircle2 className="h-3.5 w-3.5" />}
              {t.status === "resolved" && s !== "resolved" ? `Reopen → ${STATUS_LABEL[s]}` : STATUS_LABEL[s]}
            </Button>
          ))}
        </div>
      </div>

      {t.department === "operations" && (
        <div className="mb-4" title={locked ? OPS_LOCK_TEXT : undefined}>
          <OpsNotice locked={locked} incidentId={data.incident?.id ?? null} />
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Summary" />
            <div className="whitespace-pre-line px-4 py-3 text-[13px] text-zinc-700">{t.summary}</div>
          </Card>

          <Card>
            <CardHeader title={`Conversation (${data.thread.length} email${data.thread.length === 1 ? "" : "s"}, oldest first)`} />
            <ol className="divide-y divide-zinc-100">
              {data.thread.map((e, i) => (
                <ThreadItem key={e.id} e={e} index={i} nowMs={nowMs} />
              ))}
            </ol>
          </Card>

          {data.sent.length > 0 && (
            <Card>
              <CardHeader title={`Replies sent (${data.sent.length})`} subtitle="Sending is simulated in this prototype: messages are stored here instead of being emailed." />
              <ol className="divide-y divide-zinc-100">
                {data.sent.map((m) => (
                  <li key={m.id} className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-zinc-500">
                      <span className={cn("rounded px-1.5 py-0.5 font-medium", m.sentBy === "autopilot" ? "bg-green-50 text-green-800" : "bg-zinc-100 text-zinc-700")}>{m.sentBy === "autopilot" ? "Autopilot" : m.sentBy === "operations" ? "Operations" : "Support"}</span>
                      {m.sentVia && <span className="rounded bg-violet-50 px-1.5 py-0.5 font-medium text-violet-800">via AI agent {m.sentVia}</span>}
                      <span>to {m.toEmail}</span>
                      <span>· {fmtDateTime(m.createdAt)}</span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-line text-[13px] leading-relaxed text-zinc-700">{m.body}</p>
                  </li>
                ))}
              </ol>
            </Card>
          )}

          <ReplyEditor ticketId={t.id} drafts={data.drafts} onSaved={reload} locked={locked} resolved={t.status === "resolved"} />
        </div>

        <aside className="space-y-4">
          <Card>
            <CardHeader title="SLA" subtitle={t.slaPolicyName} action={<SlaCountdown t={t} nowMs={nowMs} atRisk={t.atRiskFraction} />} />
            <div className="space-y-2 px-4 py-3 text-xs">
              <SlaBar t={t} nowMs={nowMs} />
              <Row k="Deadline" v={fmtDateTime(t.slaDeadline)} />
              <Row k="Created" v={fmtDateTime(t.createdAt)} />
              <Row k="Last activity" v={fmtRelative(t.lastActivityAt, nowMs)} />
              {t.resolvedAt && <Row k="Resolved" v={fmtDateTime(t.resolvedAt)} />}
              <Row k="Escalation" v={t.escalationLevel === 2 ? "Breached (L2)" : t.escalationLevel === 1 ? "Approaching breach (L1)" : "None"} />
              <p className="pt-1 text-[11px] text-zinc-500">Follow-up emails never reset this deadline; it can only move earlier if urgency rises.</p>
            </div>
          </Card>

          <Card>
            <CardHeader title="Priority reasoning" subtitle={`Base urgency ${t.baseUrgency} → effective ${t.effectivePriority}`} />
            <ul className="list-disc space-y-1 py-3 pl-8 pr-4 text-xs text-zinc-700">
              {t.priorityReasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardHeader title="Extracted data" />
            <div className="space-y-2 px-4 py-3 text-xs">
              <Row k="Customer" v={`${data.customer.name ?? "—"} <${data.customer.email}>`} />
              <Row
                k="Identifiers"
                v={
                  ids.length ? (
                    <span className="flex flex-wrap justify-end gap-1">
                      {ids.map((i) => (
                        <Tag key={`${i.kind}${i.value}`} tone="blue">
                          {i.kind}: {i.raw}
                        </Tag>
                      ))}
                    </span>
                  ) : (
                    <span className="text-zinc-400">none found</span>
                  )
                }
              />
              <Row k="Amount" v={amounts.length ? `${amounts[0]!.amount} ${amounts[0]!.currency ?? ""}` : <span className="text-zinc-400">null</span>} />
              <Row k="Product" v={latest?.product ?? <span className="text-zinc-400">null</span>} />
              <Row k="Requested action" v={latest?.requestedAction ?? <span className="text-zinc-400">null</span>} />
              <Row k="Routed to" v={t.department ? DEPARTMENT_LABEL[t.department] : "—"} />
              {t.routingReason && <p className="text-[11px] text-zinc-500">{t.routingReason}</p>}
            </div>
          </Card>

          {data.incident && (
            <Card className="border-red-200">
              <CardHeader title={<span className="flex items-center gap-1.5 text-red-800"><Radar className="h-4 w-4" /> INC-{data.incident.id}</span>} subtitle={data.incident.title} />
              <div className="space-y-2 px-4 py-3 text-xs text-zinc-700">
                <p>{data.incident.summary}</p>
                <p className="text-zinc-500">{data.incident.suggestedInvestigation}</p>
                <div className="flex flex-wrap gap-1">
                  {data.incident.relatedTickets.map((r) => (
                    <Link key={r.id} href={`/tickets/${r.id}`} className={cn("rounded px-1.5 py-0.5 font-mono text-[11px]", r.id === t.id ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200")}>
                      {r.label}
                    </Link>
                  ))}
                </div>
              </div>
            </Card>
          )}

          {data.otherTickets.length > 0 && (
            <Card>
              <CardHeader title="Other tickets from this customer" subtitle="Kept separate: different issues" />
              <ul className="divide-y divide-zinc-100 text-xs">
                {data.otherTickets.map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-2 px-4 py-2">
                    <Link href={`/tickets/${o.id}`} className="truncate text-green-800 hover:underline">
                      <span className="font-mono">{o.label}</span> {o.title}
                    </Link>
                    <span className="shrink-0 text-zinc-500">{STATUS_LABEL[o.status as Status]}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <CardHeader title="Activity" />
            {data.activity.length === 0 ? (
              <EmptyState title="No activity" />
            ) : (
              <ol className="relative space-y-3 px-4 py-3">
                {data.activity.map((a) => (
                  <li key={a.id} className="flex gap-2 text-xs">
                    <span className={cn("mt-1 h-2 w-2 shrink-0 rounded-full", a.type === "escalated" ? "bg-red-500" : a.type === "merged" ? "bg-green-700" : a.type === "resolved" ? "bg-green-600" : a.actor === "user" ? "bg-zinc-800" : "bg-zinc-300")} />
                    <div>
                      <div className="text-zinc-700">{a.message}</div>
                      <div className="text-[11px] text-zinc-400">
                        {fmtDateTime(a.createdAt)} · {a.actor}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </aside>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="shrink-0 text-zinc-500">{k}</span>
      <span className="text-right text-zinc-800">{v}</span>
    </div>
  );
}

function ThreadItem({ e, index, nowMs }: { e: ThreadEmail; index: number; nowMs: number }) {
  const [open, setOpen] = useState(index === 0);
  const a = e.analysis;
  return (
    <li className="px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 text-[13px]">
          <Mail className="h-3.5 w-3.5 text-zinc-400" />
          <span className="font-medium">{e.fromName ?? e.fromEmail}</span>
          <span className="text-xs text-zinc-400">{fmtDateTime(e.receivedAt)} · {fmtRelative(e.receivedAt, nowMs)}</span>
          {index > 0 && <Tag tone="blue">follow-up #{index}</Tag>}
          {a?.injectionSuspected && (
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-red-700">
              <ShieldAlert className="h-3 w-3" /> injection neutralised
            </span>
          )}
        </div>
        {a && <PriorityBadge value={a.finalUrgency} />}
      </div>
      <div className="mt-1 text-[13px] font-medium text-zinc-800">{e.subject}</div>
      <pre className="mt-1.5 whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-zinc-700">{e.body}</pre>

      <button onClick={() => setOpen(!open)} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900">
        <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} /> AI analysis, urgency & threading explanation
      </button>
      {open && a && (
        <div className="mt-2 grid gap-3 rounded-md border border-zinc-200 bg-zinc-50/60 p-3 text-xs md:grid-cols-2">
          <div>
            <div className="mb-1 flex items-center gap-1 font-medium text-zinc-500">
              <Sparkles className="h-3 w-3" /> Classification · {a.categorySource.replace(/_/g, " ")} · {a.provider}
              {a.model ? ` (${a.model})` : ""}
              {a.latencyMs != null ? ` · ${a.latencyMs} ms` : ""}
            </div>
            <div className="flex items-center gap-1.5">
              <CategoryBadge value={a.category} /> <SentimentTag value={a.sentiment} />
            </div>
            <p className="mt-1 text-zinc-700">{a.reasoning}</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {a.reasoningTags.map((x) => (
                <Tag key={x}>{x}</Tag>
              ))}
            </div>
            {a.aiError && <p className="mt-1 text-amber-700">AI note: {a.aiError}</p>}
          </div>
          <div>
            <div className="mb-1 font-medium text-zinc-500">
              Urgency · rules {a.ruleUrgency}
              {a.llmUrgency ? ` · LLM ${a.llmUrgency}` : ""} → final {a.finalUrgency}
            </div>
            <ul className="list-disc space-y-0.5 pl-4 text-zinc-700">
              {a.urgencyExplanation.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
            {e.identifiers.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {e.identifiers.map((i) => (
                  <Tag key={i.kind + i.value} tone="blue">
                    {i.kind}: {i.raw} ({i.source})
                  </Tag>
                ))}
              </div>
            )}
          </div>
          {e.match && (
            <div className="md:col-span-2">
              <div className="mb-1 flex items-center gap-1 font-medium text-zinc-500">
                <GitMerge className="h-3 w-3" /> Threading: {e.match.decision.replace(/_/g, " ")}
                {e.match.totalScore != null && ` · score ${e.match.totalScore.toFixed(2)}`}
              </div>
              {e.match.totalScore != null && (
                <div className="mb-1 flex flex-wrap gap-1">
                  <Tag>sender {pct(e.match.senderScore)}</Tag>
                  <Tag>identifiers {pct(e.match.identifierScore)}</Tag>
                  <Tag>subject {pct(e.match.subjectScore)}</Tag>
                  <Tag>content {pct(e.match.semanticScore)}{e.match.semanticMethod ? ` (${e.match.semanticMethod})` : ""}</Tag>
                </div>
              )}
              <ul className="list-disc space-y-0.5 pl-4 text-zinc-700">
                {e.match.explanation.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function ReplyEditor({ ticketId, drafts, onSaved, locked, resolved }: { ticketId: number; drafts: Detail["drafts"]; onSaved: () => Promise<void>; locked: boolean; resolved: boolean }) {
  const latest = drafts[0];
  const [text, setText] = useState(latest?.body ?? "");
  const [busy, setBusy] = useState<"gen" | "save" | "send" | "sendclose" | null>(null);
  useEffect(() => setText(latest?.body ?? ""), [latest?.id, latest?.body]);
  const dirty = text.trim() !== (latest?.body ?? "").trim();

  async function generate() {
    setBusy("gen");
    try {
      await api(`/api/tickets/${ticketId}/draft`, { method: "POST" });
      toast.success("Draft generated — review before sending");
      notifyDataChanged();
      await onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function save() {
    setBusy("save");
    try {
      await api(`/api/tickets/${ticketId}/draft`, { method: "PUT", json: { body: text } });
      toast.success("Draft saved", { description: "Ticket moved to Draft Ready if it was New." });
      notifyDataChanged();
      await onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function send(resolve: boolean) {
    setBusy(resolve ? "sendclose" : "send");
    try {
      await api(`/api/tickets/${ticketId}/send`, { method: "POST", json: { body: text, resolve } });
      toast.success(resolve ? "Reply sent and ticket resolved" : "Reply sent", { description: "Simulated send: the message is stored under Replies sent." });
      notifyDataChanged();
      await onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Reply copied — paste it into your email client");
    } catch {
      toast.error("Clipboard unavailable — select the text and copy manually");
    }
  }
  function onKeyDown(e: React.KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (text.trim() && dirty && !busy) void save();
    }
  }

  return (
    <Card>
      <div id="reply" className="scroll-mt-4" />
      <CardHeader
        title="Reply"
        subtitle="Write it yourself or let the AI draft it from the whole thread, then send."
        action={
          <Button size="sm" variant="secondary" loading={busy === "gen"} onClick={generate} disabled={locked}>
            <Wand2 className="h-3.5 w-3.5" /> {latest ? "Regenerate" : "Generate draft"}
          </Button>
        }
      />
      <div className="space-y-2 p-4">
        {latest && (
          <div className="flex items-center gap-2 text-[11px] text-zinc-500">
            {latest.source === "human" ? <User className="h-3 w-3" /> : <Bot className="h-3 w-3" />}v{latest.version} · {latest.source === "ai" ? `AI (${latest.provider})` : latest.source === "template" ? "safe template" : "edited by agent"} · {fmtDateTime(latest.createdAt)}
          </div>
        )}
        {latest?.warnings.map((w) => (
          <div key={w} className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-800">
            ⚠ {w}
          </div>
        ))}
        <Textarea rows={9} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} readOnly={locked} placeholder={locked ? "Only the Operations team can write the reply for this ticket." : "Generate a draft or write a reply…"} />
        <div className="flex items-center justify-end gap-2">
          <span className="mr-auto text-[11px] text-zinc-400">
            {drafts.length > 1 ? `${drafts.length} versions saved · ` : ""}
            {dirty ? "Unsaved changes · ⌘S to save" : latest ? "Saved" : ""}
          </span>
          <Button size="sm" variant="secondary" disabled={!text.trim()} onClick={() => void copy()}>
            <Copy className="h-3.5 w-3.5" /> Copy
          </Button>
          <Button size="sm" variant="secondary" disabled={locked || !text.trim() || !dirty} loading={busy === "save"} onClick={save}>
            Save draft
          </Button>
          <Button size="sm" variant="secondary" disabled={locked || text.trim().length < 5 || busy != null} loading={busy === "send"} onClick={() => void send(false)}>
            Send
          </Button>
          {!resolved && (
            <Button size="sm" variant="primary" disabled={locked || text.trim().length < 5 || busy != null} loading={busy === "sendclose"} onClick={() => void send(true)}>
              Send and resolve
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
