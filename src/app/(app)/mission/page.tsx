"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Ban,
  BellRing,
  Bot,
  Bug,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  GitMerge,
  Inbox,
  Keyboard,
  Loader2,
  Lock,
  MailCheck,
  Pause,
  PenLine,
  Play,
  ReceiptText,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { AutopilotRules, type AutopilotSettings } from "@/components/autopilot-rules";
import { TicketDrawer } from "@/components/ticket-drawer";
import { Button, Dialog, ErrorBanner, Skeleton, Textarea } from "@/components/ui";
import { api, useApi, useServerClock } from "@/lib/api";
import { notifyDataChanged, useOps } from "@/lib/ops";
import { URGENCY_COLOR, cn, fmtRelative, type Urgency } from "@/lib/format";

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
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold tracking-tight text-zinc-900">Mission Control</h1>
        <div className="flex flex-wrap items-center gap-2">
          <button
            role="switch"
            aria-checked={settings.enabled}
            disabled={switching}
            onClick={() => void toggleAutopilot()}
            title={settings.enabled ? "Routine emails are handled automatically. Click to pause." : "Paused: emails are still sorted, but people do every reply. Click to turn on."}
            className={cn("inline-flex h-8 items-center gap-2 rounded-full pl-1 pr-3 text-[13px] font-medium transition-colors disabled:opacity-60", settings.enabled ? "bg-green-50 text-green-900 ring-1 ring-green-200" : "bg-amber-50 text-amber-900 ring-1 ring-amber-200")}
          >
            <span className={cn("flex h-6 w-10 items-center rounded-full p-0.5 transition-colors", settings.enabled ? "justify-end bg-green-700" : "justify-start bg-zinc-300")}>
              <span className="h-5 w-5 rounded-full bg-white shadow" />
            </span>
            Autopilot {settings.enabled ? "on" : "paused"}
          </button>
          <AgentChip agent={data.agent} />
          <button onClick={() => setRulesOpen(true)} title="Autopilot rules: what it may do on its own" aria-label="Autopilot rules" className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-600 transition hover:border-zinc-300 hover:text-zinc-900">
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
          <Button variant={live ? "secondary" : "primary"} className="rounded-full" onClick={() => (streamDone && !live ? void restart() : setLive(!live))} title={`A scripted inbox of ${stream.total} emails, delivered one every few seconds`}>
            {live ? <Pause className="h-3.5 w-3.5" /> : streamDone ? <RotateCcw className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {live ? "Pause" : streamDone ? "Replay live inbox" : stream.cursor > 0 ? "Resume live inbox" : "Start live inbox"}
          </Button>
        </div>
      </div>

      {empty ? (
        <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0b3b22] via-[#125a32] to-[#1b7a44] px-6 py-14 text-center text-white">
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-white/5" />
          <div className="relative mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20">
            <Bot className="h-7 w-7" />
          </div>
          <h2 className="relative mt-4 text-2xl font-semibold tracking-tight">Autopilot is ready</h2>
          <p className="relative mx-auto mt-1 max-w-md text-[14px] text-green-50/80">Watch {stream.total} emails arrive and get handled one by one.</p>
          <div className="relative mt-6 flex flex-wrap justify-center gap-2">
            <button onClick={() => setLive(true)} className="inline-flex h-10 items-center gap-2 rounded-lg bg-white px-4 text-[14px] font-semibold text-green-900 shadow-sm transition hover:bg-green-50">
              <Play className="h-4 w-4" /> Start live inbox
            </button>
            <button onClick={() => void loadSample().then(reload)} className="inline-flex h-10 items-center gap-2 rounded-lg bg-white/10 px-4 text-[14px] font-medium text-white ring-1 ring-white/25 transition hover:bg-white/20">
              <Inbox className="h-4 w-4" /> Load 104 at once
            </button>
          </div>
        </section>
      ) : (
        <>
          <Hero stats={stats} working={working} live={live} stream={stream} progress={progress} />
          <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
            <section aria-label="Needs you">
              <div className="mb-2.5 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-[15px] font-semibold text-zinc-900">
                  Needs you
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold tabular", queue.length ? "bg-amber-100 text-amber-900" : "bg-zinc-100 text-zinc-500")}>{queue.length}</span>
                </h2>
                {queue.length > 0 && (
                  <span className="group/kb relative hidden sm:block">
                    <Keyboard className="h-4 w-4 text-zinc-400" aria-label="Keyboard shortcuts" />
                    <span role="tooltip" className="pointer-events-none absolute right-0 top-full z-30 mt-1.5 whitespace-nowrap rounded-lg bg-zinc-900 px-2.5 py-1.5 text-[11px] text-white opacity-0 shadow-lg transition group-hover/kb:opacity-100">
                      J / K move · A approve · D decline
                    </span>
                  </span>
                )}
              </div>
              {queue.length === 0 ? (
                <div className="flex flex-col items-center rounded-2xl border border-zinc-200 bg-white px-6 py-14 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-green-50">
                    <CheckCircle2 className="h-6 w-6 text-green-700" />
                  </span>
                  <p className="mt-3 text-[15px] font-semibold text-zinc-900">All clear</p>
                  <p className="mt-0.5 text-[13px] text-zinc-500">Nothing needs you right now.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {queue.map((q, i) => (
                    <QueueCard key={q.id} q={q} nowMs={nowMs} selected={i === sel} busy={busyId === q.id} onSelect={() => setSelected(i)} onDecide={decide} onOpen={() => q.ticketId && setDrawer(q.ticketId)} />
                  ))}
                </div>
              )}
            </section>

            <section aria-label="Autopilot activity">
              <h2 className="mb-2.5 text-[15px] font-semibold text-zinc-900">What autopilot did</h2>
              <div className="rounded-2xl border border-zinc-200 bg-white p-2">
                {data.feed.length === 0 ? (
                  <p className="px-4 py-10 text-center text-[13px] text-zinc-500">Actions appear here as emails arrive.</p>
                ) : (
                  <Feed feed={data.feed} nowMs={nowMs} busyId={busyId} onUndo={(f) => void decide(f, "undo")} onOpen={(id) => setDrawer(id)} />
                )}
              </div>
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

function Tip({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span role="tooltip" className={cn("pointer-events-none absolute z-30 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-[11px] font-normal leading-snug text-white opacity-0 shadow-lg transition", className)}>
      {children}
    </span>
  );
}

function Hero({ stats, working, live, stream, progress }: { stats: Overview["stats"]; working: boolean; live: boolean; stream: Overview["stream"]; progress: Overview["progress"] }) {
  const rate = stats.automationRate ?? 0;
  const share = stats.emailsHandled ? (stats.touchless / stats.emailsHandled) * 100 : 0;
  const r = 52;
  const c = 2 * Math.PI * r;
  const tiles = [
    { icon: MailCheck, label: "Replies sent", value: stats.repliesSent, note: "Sent by autopilot (simulated send)" },
    { icon: ReceiptText, label: "Refunds", value: stats.refundsAuto, note: stats.refundsAuto ? `About $${stats.refundsAutoUsd} approved within the refund policy` : "Small refunds within policy are approved automatically" },
    { icon: CheckCircle2, label: "Closed", value: stats.autoResolved, note: "Tickets answered or confirmed fixed" },
    { icon: Ban, label: "Spam", value: stats.spamFiltered, note: `${stats.spamFiltered} spam filtered · ${stats.followUpsMerged} follow-ups merged into their ticket` },
  ];
  return (
    <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0b3b22] via-[#125a32] to-[#1b7a44] p-5 text-white shadow-sm md:p-6">
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-white/5" />
      <div aria-hidden className="pointer-events-none absolute -bottom-28 left-1/3 h-56 w-56 rounded-full bg-white/5" />
      <div className="relative flex flex-col gap-6 md:flex-row md:items-center">
        <div className="flex items-center gap-5">
          <div className="relative h-32 w-32 shrink-0" role="img" aria-label={`${rate}% handled with no person`}>
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
              <circle cx="60" cy="60" r={r} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="10" />
              <circle cx="60" cy="60" r={r} fill="none" stroke="#fff" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(rate / 100) * c} ${c}`} className="transition-[stroke-dasharray] duration-700 ease-out" />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-3xl font-semibold tracking-tight tabular">{stats.automationRate == null ? "—" : `${rate}%`}</span>
              <span className="text-[10px] font-medium uppercase tracking-wider text-green-50/70">automated</span>
            </div>
          </div>
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-green-50">
              {working ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {live ? `Live · email ${Math.min(stream.cursor, stream.total)} of ${stream.total}` : progress.running ? "Reading emails…" : "Autopilot"}
            </span>
            <p className="mt-2.5 text-[22px] font-semibold leading-tight tracking-tight">
              {stats.touchless} of {stats.emailsHandled} emails
              <br />
              <span className="text-green-50/80">needed no person</span>
            </p>
            <div className="group/bar relative mt-3 flex h-2 w-56 max-w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`${stats.touchless} handled automatically, ${stats.needsPerson} needed a person`}>
              <div className="rounded-l-full bg-white transition-all duration-500" style={{ width: `${share}%` }} />
              <div className="flex-1 rounded-r-full bg-amber-300" />
            </div>
            <p className="mt-1.5 flex items-center gap-3 text-[11px] text-green-50/75">
              <span className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-white" /> Autopilot {stats.touchless}
              </span>
              <span className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-300" /> A person {stats.needsPerson}
              </span>
            </p>
          </div>
        </div>
        <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-4">
          {tiles.map((t) => (
            <div key={t.label} className="group/t relative rounded-xl bg-white/10 p-3 ring-1 ring-white/10 transition hover:bg-white/15">
              <t.icon className="h-4 w-4 text-green-100/80" aria-hidden />
              <div className="mt-2 text-2xl font-semibold leading-none tabular">{t.value}</div>
              <div className="mt-1 text-[12px] text-green-50/80">{t.label}</div>
              <Tip className="left-1/2 top-full mt-1.5 w-48 -translate-x-1/2 group-hover/t:opacity-100">{t.note}</Tip>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function KindChip({ kind }: { kind: string }) {
  const k = kindOf(kind);
  const Icon = k.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", TONE[k.tone])}>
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

  const name = q.customerName ?? q.customerEmail ?? "Unknown sender";
  const critical = q.kind === "critical_alert" || q.priority === "critical";
  // The headline reason skips scoring steps like "Base for bug report: medium." and shows the one that decided it.
  const lead = q.reasons.find((r) => !/^base for /i.test(r)) ?? q.reasons[0];
  return (
    <div
      ref={ref}
      onClick={onSelect}
      className={cn("relative rounded-2xl border bg-white transition-shadow", selected ? "border-green-700 shadow-[0_0_0_3px_rgba(21,128,61,0.12)]" : "border-zinc-200 hover:shadow-md")}
    >
      {critical && <span aria-hidden className="absolute inset-y-3 left-0 w-1 rounded-r-full bg-red-700" />}
      <div className="p-4">
        <div className="flex items-center gap-2">
          <KindChip kind={q.kind} />
          {q.priority && (q.priority === "critical" || q.priority === "high") && q.kind !== "critical_alert" && (
            <span className="rounded-full px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-white" style={{ background: URGENCY_COLOR[q.priority] }}>
              {q.priority}
            </span>
          )}
          <span className="ml-auto text-[11px] text-zinc-400">{fmtRelative(q.createdAt, nowMs)}</span>
        </div>
        <h3 className="mt-2 text-[15px] font-semibold leading-snug text-zinc-900">{q.title}</h3>
        <div className="mt-1 flex items-center gap-1.5 text-[12px] text-zinc-500">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-zinc-100 text-[9px] font-semibold text-zinc-600" aria-hidden>
            {initials(name)}
          </span>
          <span className="truncate">{name}</span>
          {q.ticketLabel && (
            <button onClick={onOpen} className="shrink-0 rounded-md bg-green-50 px-1.5 py-px font-mono text-[11px] font-medium text-green-800 hover:bg-green-100">
              {q.ticketLabel}
            </button>
          )}
        </div>

        <div className="group/why relative mt-3">
          <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-950">
            <CircleHelp className="mt-px h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-1">{lead ?? "Autopilot wants a person to decide."}</span>
            </span>
            {(q.reasons.length > 1 || q.emailPreview) && <span className="shrink-0 text-[11px] font-medium text-amber-700">More</span>}
          </div>
          {(q.reasons.length > 1 || q.emailPreview) && (
            <Tip className="inset-x-0 top-full mt-1.5 p-3 text-[12px] group-hover/why:opacity-100 group-hover/why:delay-200">
              <span className="block text-[10px] font-semibold uppercase tracking-wide text-zinc-400">Why autopilot stopped</span>
              <span className="mt-1 block space-y-0.5">
                {q.reasons.map((r, i) => (
                  <span key={i} className="block">
                    · {r}
                  </span>
                ))}
              </span>
              {q.emailPreview && (
                <span className="mt-2 block border-t border-white/10 pt-2 text-zinc-300">
                  <span className="font-medium text-white">{q.emailSubject}</span> — {q.emailPreview}
                </span>
              )}
            </Tip>
          )}
        </div>

        {q.facts.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {q.facts.map((f) => (
              <span key={f.label} className="inline-flex items-baseline gap-1 rounded-lg bg-zinc-50 px-2 py-1 text-[11px] ring-1 ring-inset ring-zinc-200">
                <span className="text-zinc-500">{f.label}</span>
                <span className="font-semibold text-zinc-900">{f.value}</span>
              </span>
            ))}
          </div>
        )}

        {q.editable && (
          <div className="mt-3">
            {editing ? (
              <>
                <Textarea rows={6} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write your reply, or let the AI draft one." disabled={q.locked} />
                <div className="mt-1 flex justify-end gap-1">
                  {q.ticketId && (
                    <Button size="sm" variant="ghost" onClick={() => void writeWithAi()} loading={writing} disabled={q.locked}>
                      {!writing && <Sparkles className="h-3 w-3" />} Write with AI
                    </Button>
                  )}
                  {!q.needsText && (
                    <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                      Done
                    </Button>
                  )}
                </div>
              </>
            ) : (
              <button onClick={() => setEditing(true)} disabled={q.locked} className="group/reply relative block w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-left transition hover:border-zinc-300" title="Click to edit the reply">
                <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                  <MailCheck className="h-3 w-3" /> Reply
                  <PenLine className="ml-auto h-3 w-3 opacity-0 transition group-hover/reply:opacity-100" />
                </span>
                <span className="mt-0.5 line-clamp-2 whitespace-pre-line text-[12px] leading-relaxed text-zinc-700">{body}</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 px-4 py-2.5">
        {q.locked ? (
          <span className="inline-flex items-center gap-1.5 text-[12px] text-zinc-500">
            <Lock className="h-3.5 w-3.5" /> With Operations
          </span>
        ) : (
          <>
            <Button variant="primary" className="rounded-full" loading={busy} disabled={q.editable && !body.trim()} onClick={() => void onDecide(q, "approve", q.editable ? body : undefined)}>
              {q.approveLabel}
            </Button>
            {q.declineLabel && (
              <Button className="rounded-full" disabled={busy} onClick={() => void onDecide(q, "decline")}>
                {q.declineLabel}
              </Button>
            )}
          </>
        )}
        {q.ticketId && (
          <button onClick={onOpen} className="ml-auto inline-flex items-center gap-1 text-[12px] font-medium text-zinc-500 hover:text-zinc-900">
            Open ticket <ChevronRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

function initials(name: string) {
  const parts = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
}

/** Shows whether an AI agent is working this inbox over MCP; links to Settings to connect one. */
function AgentChip({ agent }: { agent: Overview["agent"] }) {
  const live = agent?.live ?? false;
  return (
    <Link
      href="/settings#agents"
      title={live ? `"${agent!.name}" called ResolveIQ in the last 10 minutes` : "Connect Claude Code, Cursor or Claude Desktop to work this inbox"}
      aria-label={live ? `Agent connected: ${agent!.name}` : "Connect an AI agent"}
      className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors", live ? "border-violet-200 bg-violet-50 text-violet-900 hover:bg-violet-100" : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900")}
    >
      {live ? <span className="h-2 w-2 animate-pulse rounded-full bg-violet-600" /> : <Bot className="h-3.5 w-3.5" />}
      {live ? agent!.name : "Agent"}
    </Link>
  );
}

const FEED_PAGE = 15;

function Feed({ feed, nowMs, busyId, onUndo, onOpen }: { feed: FeedItem[]; nowMs: number; busyId: number | null; onUndo: (f: FeedItem) => void; onOpen: (ticketId: number) => void }) {
  const [shown, setShown] = useState(FEED_PAGE);
  return (
    <>
      <ol className="relative">
        <span aria-hidden className="absolute bottom-4 left-[21px] top-4 w-px bg-zinc-200" />
        {feed.slice(0, shown).map((f) => (
          <FeedRow key={f.id} f={f} nowMs={nowMs} busy={busyId === f.id} onUndo={() => onUndo(f)} onOpen={() => f.ticketId && onOpen(f.ticketId)} />
        ))}
      </ol>
      {feed.length > shown && (
        <button onClick={() => setShown(shown + FEED_PAGE)} className="mt-1 w-full rounded-xl py-2 text-[12px] font-medium text-zinc-500 transition hover:bg-zinc-50 hover:text-zinc-900">
          Show {Math.min(FEED_PAGE, feed.length - shown)} more
        </button>
      )}
    </>
  );
}

function FeedRow({ f, nowMs, busy, onUndo, onOpen }: { f: FeedItem; nowMs: number; busy: boolean; onUndo: () => void; onOpen: () => void }) {
  const k = kindOf(f.kind);
  const Icon = k.icon;
  const byPerson = f.decidedBy && f.decidedBy !== "autopilot";
  return (
    <li className={cn("group/f relative flex items-start gap-3 rounded-xl px-2.5 py-2 transition hover:bg-zinc-50", f.status === "undone" && "opacity-60")}>
      <span className={cn("relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-2 ring-white", TONE[k.tone])}>
        <Icon className="h-3 w-3" />
      </span>
      <div className="min-w-0 flex-1">
        <button onClick={onOpen} className={cn("block w-full text-left text-[13px] leading-snug text-zinc-900", f.status === "undone" && "line-through")}>
          {f.title}
        </button>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-zinc-400">
          <span>{fmtRelative(f.decidedAt ?? f.createdAt, nowMs)}</span>
          {f.customerName && <span>· {f.customerName}</span>}
          {f.status === "undone" ? (
            <span className="font-medium text-zinc-600">· undone</span>
          ) : byPerson ? (
            <span className="font-medium text-zinc-600">· {f.status === "declined" ? "declined" : "approved"} by {f.decidedBy === "operations" ? "Operations" : "Support"}</span>
          ) : null}
          {f.decidedVia && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-violet-50 px-1.5 py-px font-medium text-violet-800 ring-1 ring-inset ring-violet-200">
              <Bot className="h-3 w-3" /> via {f.decidedVia}
            </span>
          )}
        </div>
      </div>
      {f.canUndo && (
        <button
          onClick={onUndo}
          disabled={busy}
          title={f.kind === "spam_filtered" ? "Not spam: create a ticket" : "Undo this action"}
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-600 opacity-0 transition hover:border-zinc-300 hover:text-zinc-900 focus-visible:opacity-100 group-hover/f:opacity-100 pointer-coarse:opacity-100 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Undo2 className="h-3 w-3" />}
          {f.kind === "spam_filtered" ? "Not spam" : "Undo"}
        </button>
      )}
      {(f.reasons.length > 0 || f.reply) && (
        <Tip className="left-11 right-2 top-full -mt-1 p-3 text-[12px] group-hover/f:opacity-100 group-hover/f:delay-500">
          {f.reasons.map((r, i) => (
            <span key={i} className="block">
              · {r}
            </span>
          ))}
          {f.reply && <span className={cn("line-clamp-4 block whitespace-pre-line text-zinc-300", f.reasons.length > 0 && "mt-2 border-t border-white/10 pt-2")}>{f.reply}</span>}
        </Tip>
      )}
    </li>
  );
}
