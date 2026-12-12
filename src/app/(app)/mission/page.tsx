"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Ban,
  BellRing,
  Bot,
  Bug,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  GitMerge,
  Inbox,
  Loader2,
  MailCheck,
  Pause,
  Play,
  ReceiptText,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  UserRound,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { AutopilotRules, type AutopilotSettings } from "@/components/autopilot-rules";
import { PriorityBadge } from "@/components/badges";
import { TicketDrawer } from "@/components/ticket-drawer";
import { Button, Card, Dialog, ErrorBanner, Skeleton, Textarea } from "@/components/ui";
import { api, useApi, useServerClock } from "@/lib/api";
import { notifyDataChanged, useOps } from "@/lib/ops";
import { cn, fmtRelative, type Urgency } from "@/lib/format";

interface Item {
  id: number;
  kind: string;
  status: "done" | "pending" | "approved" | "declined" | "undone";
  title: string;
  reasons: string[];
  confidence: number | null;
  createdAt: number;
  decidedAt: number | null;
  decidedBy: string | null;
  decidedVia?: string | null;
  ticketId: number | null;
  ticketLabel: string | null;
  customerName: string | null;
  customerEmail: string | null;
  emailSubject: string | null;
  emailPreview: string | null;
  reply: string | null;
  refund: string | null;
  facts: Array<{ label: string; value: string }>;
}
interface QueueItem extends Item {
  priority: Urgency | null;
  approveLabel: string;
  declineLabel: string | null;
  needsText: boolean;
  editable: boolean;
  locked: boolean;
}
interface FeedItem extends Item {
  canUndo: boolean;
}
interface Overview {
  serverNow: number;
  settings: AutopilotSettings;
  stats: {
    emailsHandled: number;
    touchless: number;
    needsPerson: number;
    automationRate: number | null;
    repliesSent: number;
    refundsIssued: number;
    refundsAuto: number;
    refundsAutoUsd: number;
    autoResolved: number;
    spamFiltered: number;
    followUpsMerged: number;
    needsYou: number;
  };
  queue: QueueItem[];
  feed: FeedItem[];
  stream: { cursor: number; total: number };
  progress: { running: boolean; total: number; done: number };
  agent: { name: string; at: number; live: boolean } | null;
}

const KIND: Record<string, { label: string; icon: typeof Bot; tone: "green" | "amber" | "red" | "zinc" | "blue" }> = {
  spam_filtered: { label: "Spam", icon: Ban, tone: "zinc" },
  kb_answered: { label: "Answered", icon: MailCheck, tone: "green" },
  inquiry_ack: { label: "Acknowledged", icon: MailCheck, tone: "blue" },
  answer_needed: { label: "Needs an answer", icon: CircleHelp, tone: "amber" },
  bug_ack: { label: "Bug routed", icon: Bug, tone: "blue" },
  critical_alert: { label: "Critical", icon: ShieldAlert, tone: "red" },
  refund_approved: { label: "Refund", icon: ReceiptText, tone: "green" },
  refund_review: { label: "Refund approval", icon: ReceiptText, tone: "amber" },
  refund_status: { label: "Refund status", icon: ReceiptText, tone: "green" },
  info_requested: { label: "Asked customer", icon: CircleHelp, tone: "blue" },
  followup_merged: { label: "Follow-up merged", icon: GitMerge, tone: "zinc" },
  confirmed_resolved: { label: "Closed", icon: CheckCircle2, tone: "green" },
  chaser: { label: "Customer chasing", icon: BellRing, tone: "amber" },
  chaser_ack: { label: "Escalated", icon: BellRing, tone: "blue" },
  thread_review: { label: "Same issue?", icon: GitMerge, tone: "amber" },
  outage_holding: { label: "Outage update", icon: Wrench, tone: "blue" },
  outage_fixed: { label: "Outage fixed", icon: Wrench, tone: "green" },
  nudge_sent: { label: "Reminder", icon: BellRing, tone: "blue" },
  auto_closed: { label: "Closed", icon: CheckCircle2, tone: "zinc" },
};
const TONE = {
  green: "bg-green-50 text-green-800 ring-green-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  zinc: "bg-zinc-100 text-zinc-600 ring-zinc-200",
  blue: "bg-sky-50 text-sky-800 ring-sky-200",
};
const kindOf = (k: string) => KIND[k] ?? { label: "Action", icon: Bot, tone: "zinc" as const };

export default function MissionControl() {
  const { data, error, loading, reload } = useApi<Overview>("/api/autopilot", 2500);
  const { loadSample } = useOps();
  const nowMs = useServerClock(data?.serverNow);
  const [live, setLive] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [drawer, setDrawer] = useState<number | null>(null);
  const [selected, setSelected] = useState(0);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [switching, setSwitching] = useState(false);

  const refresh = useCallback(async () => {
    await reload();
    notifyDataChanged();
  }, [reload]);

  // Live inbox: while it is on, the next scripted email is delivered every few seconds.
  const ticking = useRef(false);
  useEffect(() => {
    if (!live) return;
    const tick = async () => {
      if (ticking.current) return;
      ticking.current = true;
      try {
        const r = await api<{ done: boolean; duplicate: boolean; cursor: number; total: number }>("/api/autopilot/stream", { method: "POST", json: { action: "tick" } });
        if (r.done) {
          setLive(false);
          toast.success("Live inbox finished", { description: `All ${r.total} emails have arrived.` });
        }
        void reload();
      } catch (e) {
        setLive(false);
        toast.error((e as Error).message);
      } finally {
        ticking.current = false;
      }
    };
    void tick();
    const t = setInterval(() => void tick(), 3200);
    return () => clearInterval(t);
  }, [live, reload]);

  async function restart() {
    setLive(false);
    try {
      await api("/api/autopilot/stream", { method: "POST", json: { action: "restart" } });
      toast.success("Workspace cleared", { description: "The live inbox starts again from the first email." });
      await refresh();
      setLive(true);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function toggleAutopilot() {
    if (!data) return;
    setSwitching(true);
    try {
      await api("/api/settings", { method: "PUT", json: { autopilot: { ...data.settings, enabled: !data.settings.enabled } } });
      toast.success(data.settings.enabled ? "Autopilot paused" : "Autopilot is on", { description: data.settings.enabled ? "New emails are triaged, but people do every reply." : "Routine emails are now handled automatically." });
      await refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSwitching(false);
    }
  }

  const decide = useCallback(
    async (item: Item, decision: "approve" | "decline" | "undo", body?: string) => {
      setBusyId(item.id);
      try {
        const r = await api<{ note: string }>(`/api/autopilot/actions/${item.id}`, { method: "POST", json: { decision, body } });
        toast.success(r.note);
        await refresh();
      } catch (e) {
        toast.error((e as Error).message);
      } finally {
        setBusyId(null);
      }
    },
    [refresh],
  );

  const queue = useMemo(() => data?.queue ?? [], [data]);
  const sel = Math.min(selected, Math.max(0, queue.length - 1));

  // Keyboard: J/K to move through the queue, A to approve, D to decline. Ignored while typing.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey || rulesOpen || drawer != null) return;
      const k = e.key.toLowerCase();
      if (k === "j") setSelected(Math.min(sel + 1, queue.length - 1));
      else if (k === "k") setSelected(Math.max(sel - 1, 0));
      else if ((k === "a" || k === "d") && queue[sel] && !queue[sel].locked && busyId == null) {
        const q = queue[sel];
        if (k === "a" && q.needsText) return void toast.info("Write the reply first", { description: "This one needs your words before it can be sent." });
        if (k === "d" && !q.declineLabel) return;
        void decide(q, k === "a" ? "approve" : "decline");
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [queue, sel, decide, busyId, rulesOpen, drawer]);

  if (loading && !data) return <Skeleton className="h-[70vh]" />;
  if (error && !data) return <ErrorBanner message={error} onRetry={reload} />;
  if (!data) return null;

  const { stats, stream, progress, settings } = data;
  const empty = stats.emailsHandled === 0 && data.feed.length === 0 && queue.length === 0;
  const working = progress.running || live;
  const streamDone = stream.cursor >= stream.total;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-zinc-900">Mission Control</h1>
          <p className="mt-0.5 text-[13px] text-zinc-500">Autopilot handles routine emails from start to finish. You only see the ones that need a person.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            role="switch"
            aria-checked={settings.enabled}
            disabled={switching}
            onClick={() => void toggleAutopilot()}
            className={cn("inline-flex h-8 items-center gap-2 rounded-full border pl-1 pr-3 text-[13px] font-medium transition-colors disabled:opacity-60", settings.enabled ? "border-green-200 bg-green-50 text-green-900" : "border-zinc-200 bg-white text-zinc-600")}
          >
            <span className={cn("flex h-6 w-10 items-center rounded-full p-0.5 transition-colors", settings.enabled ? "justify-end bg-green-800" : "justify-start bg-zinc-300")}>
              <span className="h-5 w-5 rounded-full bg-white shadow" />
            </span>
            Autopilot {settings.enabled ? "on" : "off"}
          </button>
          <AgentChip agent={data.agent} />
          <Button onClick={() => setRulesOpen(true)}>
            <SlidersHorizontal className="h-3.5 w-3.5" /> Rules
          </Button>
          <Button variant={live ? "secondary" : "primary"} onClick={() => (streamDone && !live ? void restart() : setLive(!live))}>
            {live ? <Pause className="h-3.5 w-3.5" /> : streamDone ? <RotateCcw className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {live ? "Pause live inbox" : streamDone ? "Replay live inbox" : stream.cursor > 0 ? "Resume live inbox" : "Start live inbox"}
          </Button>
        </div>
      </div>

      {!settings.enabled && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0" /> Autopilot is off. Emails are still read, classified and turned into tickets, but every reply and closure is left to your team.
        </div>
      )}

      {empty ? (
        <Card className="px-6 py-14 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-green-50 text-green-800">
            <Bot className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-zinc-900">Autopilot is ready</h2>
          <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-zinc-500">
            Start the live inbox to watch {stream.total} emails arrive one by one. Autopilot answers questions, approves small refunds, spots an outage and closes tickets, and stops only when a person is really needed.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button variant="primary" onClick={() => setLive(true)}>
              <Play className="h-3.5 w-3.5" /> Start live inbox
            </Button>
            <Button onClick={() => void loadSample().then(reload)}>
              <Inbox className="h-3.5 w-3.5" /> Load 104 sample emails at once
            </Button>
          </div>
        </Card>
      ) : (
        <>
          <Hero stats={stats} working={working} live={live} stream={stream} progress={progress} />
          <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            <section aria-label="Needs you">
              <div className="mb-2 flex items-baseline justify-between">
                <h2 className="text-[13px] font-semibold text-zinc-900">
                  Needs you <span className={cn("ml-1 rounded-full px-1.5 py-0.5 text-[11px] tabular", queue.length ? "bg-amber-100 text-amber-900" : "bg-zinc-100 text-zinc-500")}>{queue.length}</span>
                </h2>
                {queue.length > 0 && (
                  <p className="hidden text-[11px] text-zinc-500 sm:block">
                    <Kbd>J</Kbd> <Kbd>K</Kbd> move · <Kbd>A</Kbd> approve · <Kbd>D</Kbd> decline
                  </p>
                )}
              </div>
              {queue.length === 0 ? (
                <Card className="flex flex-col items-center px-6 py-12 text-center">
                  <CheckCircle2 className="h-8 w-8 text-green-700" />
                  <p className="mt-3 text-sm font-medium text-zinc-800">Nothing needs you right now</p>
                  <p className="mt-1 max-w-xs text-xs text-zinc-500">Autopilot is handling the inbox. Anything it is not sure about will appear here with its reasons.</p>
                </Card>
              ) : (
                <div className="space-y-3">
                  {queue.map((q, i) => (
                    <QueueCard key={q.id} q={q} nowMs={nowMs} selected={i === sel} busy={busyId === q.id} onSelect={() => setSelected(i)} onDecide={decide} onOpen={() => q.ticketId && setDrawer(q.ticketId)} />
                  ))}
                </div>
              )}
            </section>

            <section aria-label="Autopilot activity" className="lg:sticky lg:top-4">
              <h2 className="mb-2 text-[13px] font-semibold text-zinc-900">What autopilot did</h2>
              <Card className="overflow-hidden">
                {data.feed.length === 0 ? (
                  <p className="px-4 py-10 text-center text-xs text-zinc-500">Nothing yet. Actions appear here as emails arrive.</p>
                ) : (
                  <ul className="thin-scroll max-h-[calc(100vh-15rem)] divide-y divide-zinc-100 overflow-y-auto">
                    {data.feed.map((f) => (
                      <FeedRow key={f.id} f={f} nowMs={nowMs} busy={busyId === f.id} onUndo={() => void decide(f, "undo")} onOpen={() => f.ticketId && setDrawer(f.ticketId)} />
                    ))}
                  </ul>
                )}
              </Card>
            </section>
          </div>
        </>
      )}

      <Dialog open={rulesOpen} onClose={() => setRulesOpen(false)} title="Autopilot rules: what it may do on its own" wide>
        <AutopilotRules
          key={JSON.stringify(settings)}
          value={settings}
          onSaved={() => {
            setRulesOpen(false);
            void reload();
          }}
        />
      </Dialog>
      <TicketDrawer ticketId={drawer} onClose={() => setDrawer(null)} onChanged={() => void refresh()} />
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-zinc-200 bg-white px-1 font-sans text-[10px] font-medium text-zinc-600">{children}</kbd>;
}

function Hero({ stats, working, live, stream, progress }: { stats: Overview["stats"]; working: boolean; live: boolean; stream: Overview["stream"]; progress: Overview["progress"] }) {
  const rate = stats.automationRate;
  const share = stats.emailsHandled ? (stats.touchless / stats.emailsHandled) * 100 : 0;
  const tiles = [
    { label: "Replies sent", value: stats.repliesSent, note: "by autopilot, simulated send" },
    { label: "Refunds approved", value: stats.refundsAuto, note: stats.refundsAuto ? `about $${stats.refundsAutoUsd} within policy` : "within the refund policy" },
    { label: "Tickets closed", value: stats.autoResolved, note: "answered or confirmed fixed" },
    { label: "Spam filtered", value: stats.spamFiltered, note: `${stats.followUpsMerged} follow-ups merged` },
  ];
  return (
    <Card className="overflow-hidden">
      <div className="grid gap-px bg-zinc-100 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <div className="bg-white p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-500">
            {working ? <Loader2 className="h-3.5 w-3.5 animate-spin text-green-800" /> : <Sparkles className="h-3.5 w-3.5 text-green-800" />}
            {live ? `Live inbox: email ${Math.min(stream.cursor, stream.total)} of ${stream.total}` : progress.running ? `Reading ${Math.max(progress.total - progress.done, 1)} email${progress.total - progress.done === 1 ? "" : "s"}…` : "Handled with no person involved"}
          </div>
          <div className="mt-2 flex items-baseline gap-3">
            <span className="text-5xl font-semibold tracking-tight text-zinc-900 tabular">{rate == null ? "—" : `${rate}%`}</span>
            <span className="text-[13px] leading-snug text-zinc-600">
              <span className="font-semibold text-zinc-900 tabular">{stats.touchless}</span> of <span className="tabular">{stats.emailsHandled}</span> emails
              <br />
              handled without a person
            </span>
          </div>
          <div className="mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`${stats.touchless} emails handled automatically, ${stats.needsPerson} needed a person`}>
            <div className="rounded-l-full bg-green-700 transition-all duration-500" style={{ width: `${share}%` }} />
            <div className="flex-1 rounded-r-full bg-amber-300" />
          </div>
          <div className="mt-2 flex justify-between text-[11px] text-zinc-600">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-green-700" /> Autopilot <span className="font-semibold tabular text-zinc-900">{stats.touchless}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-300" /> Needed a person <span className="font-semibold tabular text-zinc-900">{stats.needsPerson}</span>
            </span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-px bg-zinc-100 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
          {tiles.map((t) => (
            <div key={t.label} className="bg-white p-4">
              <div className="text-xs font-medium text-zinc-500">{t.label}</div>
              <div className="mt-1 text-2xl font-semibold tabular text-zinc-900">{t.value}</div>
              <div className="mt-0.5 text-[11px] leading-snug text-zinc-500">{t.note}</div>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

function KindChip({ kind }: { kind: string }) {
  const k = kindOf(kind);
  const Icon = k.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset", TONE[k.tone])}>
      <Icon className="h-3 w-3" /> {k.label}
    </span>
  );
}

function QueueCard({ q, nowMs, selected, busy, onSelect, onDecide, onOpen }: { q: QueueItem; nowMs: number; selected: boolean; busy: boolean; onSelect: () => void; onDecide: (i: Item, d: "approve" | "decline", body?: string) => Promise<void>; onOpen: () => void }) {
  const [body, setBody] = useState(q.reply ?? "");
  const [editing, setEditing] = useState(q.needsText);
  const [writing, setWriting] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);

  async function writeWithAi() {
    if (!q.ticketId) return;
    setWriting(true);
    try {
      const d = await api<{ body: string; warnings: string[] }>(`/api/tickets/${q.ticketId}/draft`, { method: "POST" });
      setBody(d.body);
      setEditing(true);
      if (d.warnings.length) toast.warning("Check the draft before sending", { description: d.warnings.join("; ") });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setWriting(false);
    }
  }

  return (
    <div ref={ref} onClick={onSelect} className={cn("rounded-lg border bg-white transition-shadow", selected ? "border-green-700 shadow-[0_0_0_3px_rgba(21,128,61,0.12)]" : "border-zinc-200")}>
      <div className="p-4">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <KindChip kind={q.kind} />
          {q.priority && (q.priority === "critical" || q.priority === "high") && q.kind !== "critical_alert" && <PriorityBadge value={q.priority} />}
          <span className="inline-flex items-center gap-1 text-xs text-zinc-600">
            <UserRound className="h-3 w-3" /> {q.customerName ?? q.customerEmail ?? "Unknown sender"}
          </span>
          {q.ticketLabel && (
            <button onClick={onOpen} className="font-mono text-[11px] text-zinc-500 underline-offset-2 hover:text-zinc-900 hover:underline">
              {q.ticketLabel}
            </button>
          )}
          <span className="ml-auto text-[11px] text-zinc-400">{fmtRelative(q.createdAt, nowMs)}</span>
        </div>
        <h3 className="mt-2 text-sm font-semibold leading-snug text-zinc-900">{q.title}</h3>

        <div className="mt-2.5 rounded-md bg-amber-50/70 px-3 py-2">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-900">Why autopilot stopped</div>
          <ul className="mt-1 space-y-0.5 text-xs leading-relaxed text-amber-950">
            {q.reasons.map((r, i) => (
              <li key={i} className="flex gap-1.5">
                <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-amber-700" />
                {r}
              </li>
            ))}
          </ul>
        </div>

        {q.facts.length > 0 && (
          <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-4">
            {q.facts.map((f) => (
              <div key={f.label}>
                <dt className="text-zinc-500">{f.label}</dt>
                <dd className="font-medium text-zinc-900">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}

        {q.emailPreview && (
          <blockquote className="mt-2.5 border-l-2 border-zinc-200 pl-3 text-xs leading-relaxed text-zinc-600">
            <span className="font-medium text-zinc-800">{q.emailSubject}</span>
            <br />
            {q.emailPreview}
          </blockquote>
        )}

        {q.editable && (
          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-700">{q.needsText ? "Your reply" : "Reply that will be sent"}</span>
              <span className="flex gap-1">
                {q.ticketId && (
                  <Button size="sm" variant="ghost" onClick={() => void writeWithAi()} loading={writing} disabled={q.locked}>
                    {!writing && <Sparkles className="h-3 w-3" />} Write with AI
                  </Button>
                )}
                {!q.needsText && (
                  <Button size="sm" variant="ghost" onClick={() => setEditing(!editing)}>
                    {editing ? "Done" : "Edit"}
                  </Button>
                )}
              </span>
            </div>
            {editing ? (
              <Textarea rows={7} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write your reply, or let the AI draft one for you to check." disabled={q.locked} />
            ) : (
              <p className="max-h-24 overflow-hidden whitespace-pre-line rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs leading-relaxed text-zinc-700 [mask-image:linear-gradient(to_bottom,black_60%,transparent)]">{body}</p>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 bg-zinc-50/60 px-4 py-2.5">
        {q.locked ? (
          <span className="text-xs text-zinc-600">With Operations: switch to the Operations team to decide this one.</span>
        ) : (
          <>
            <Button variant="primary" loading={busy} disabled={q.editable && !body.trim()} onClick={() => void onDecide(q, "approve", q.editable ? body : undefined)}>
              {q.approveLabel}
            </Button>
            {q.declineLabel && (
              <Button disabled={busy} onClick={() => void onDecide(q, "decline")}>
                {q.declineLabel}
              </Button>
            )}
          </>
        )}
        {q.ticketId && (
          <Button variant="ghost" className="ml-auto" onClick={onOpen}>
            Open ticket
          </Button>
        )}
      </div>
    </div>
  );
}

/** Shows whether an AI agent is working this inbox over MCP; links to Settings to connect one. */
function AgentChip({ agent }: { agent: Overview["agent"] }) {
  const live = agent?.live ?? false;
  return (
    <Link
      href="/settings#agents"
      title={live ? `"${agent!.name}" called ResolveIQ in the last 10 minutes` : "Let Claude Code, Cursor or Claude Desktop work this inbox"}
      className={cn("inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-[13px] font-medium transition-colors", live ? "border-violet-200 bg-violet-50 text-violet-900 hover:bg-violet-100" : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50")}
    >
      {live ? <span className="h-2 w-2 animate-pulse rounded-full bg-violet-600" /> : <Bot className="h-3.5 w-3.5" />}
      {live ? `Agent connected: ${agent!.name}` : "Connect AI agent"}
    </Link>
  );
}

function FeedRow({ f, nowMs, busy, onUndo, onOpen }: { f: FeedItem; nowMs: number; busy: boolean; onUndo: () => void; onOpen: () => void }) {
  const [open, setOpen] = useState(false);
  const k = kindOf(f.kind);
  const Icon = k.icon;
  const byPerson = f.decidedBy && f.decidedBy !== "autopilot";
  return (
    <li className={cn("px-3.5 py-2.5", f.status === "undone" && "opacity-60")}>
      <div className="flex items-start gap-2.5">
        <span className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-1 ring-inset", TONE[k.tone])}>
          <Icon className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-start gap-1 text-left">
            <span className={cn("flex-1 text-[13px] leading-snug text-zinc-900", f.status === "undone" && "line-through")}>{f.title}</span>
            <ChevronDown className={cn("mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform", open && "rotate-180")} />
          </button>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-zinc-500">
            <span>{fmtRelative(f.decidedAt ?? f.createdAt, nowMs)}</span>
            {f.customerName && <span>· {f.customerName}</span>}
            {f.ticketLabel && (
              <button onClick={onOpen} className="font-mono underline-offset-2 hover:text-zinc-900 hover:underline">
                {f.ticketLabel}
              </button>
            )}
            {f.status === "undone" ? <span className="font-medium text-zinc-600">· undone</span> : byPerson ? <span className="font-medium text-zinc-700">· {f.status === "declined" ? "declined" : "approved"} by {f.decidedBy === "operations" ? "Operations" : "Support"}
                {f.decidedVia && (
                  <span className="ml-1 inline-flex items-center gap-0.5 rounded bg-violet-50 px-1 py-px font-medium text-violet-800 ring-1 ring-inset ring-violet-200">
                    <Bot className="h-3 w-3" /> via {f.decidedVia}
                  </span>
                )}
              </span> : null}
          </div>
          {open && (
            <div className="mt-2 space-y-2">
              <ul className="space-y-0.5 text-xs leading-relaxed text-zinc-600">
                {f.reasons.map((r, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-zinc-400" />
                    {r}
                  </li>
                ))}
              </ul>
              {f.reply && <p className="whitespace-pre-line rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-xs leading-relaxed text-zinc-700">{f.reply}</p>}
              {f.canUndo && (
                <Button size="sm" loading={busy} onClick={onUndo}>
                  {!busy && <Undo2 className="h-3 w-3" />} {f.kind === "spam_filtered" ? "Not spam: create a ticket" : "Undo"}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
