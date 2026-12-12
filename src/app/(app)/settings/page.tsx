"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { toast } from "sonner";
import { Bot, Clock, FastForward, Gauge, PlugZap, RotateCcw, Server, SlidersHorizontal, Timer, Trash2, type LucideIcon } from "lucide-react";
import { AgentKeys } from "@/components/agent-keys";
import { AutopilotRules, type AutopilotSettings } from "@/components/autopilot-rules";
import { Button, ErrorBanner, Hint, Skeleton } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { CATEGORY_COLOR, CATEGORY_LABEL, URGENCY_COLOR, cn, fmtDuration, type Category, type Urgency } from "@/lib/format";

interface Policy {
  id: number;
  name: string;
  category: Category | null;
  urgency: string | null;
  resolutionMinutes: number;
  enabled: boolean;
}
interface SettingsData {
  settings: {
    autopilot: AutopilotSettings;
    matching: { weights: { sender: number; identifier: number; subject: number; semantic: number }; autoMergeThreshold: number; reviewThreshold: number; reopenWindowDays: number; candidateWindowDays: number };
    escalation: { atRiskFraction: number; followUpBumpCount: number };
    routing: { highValueRefundAmount: number; criticalToSeniorReview: boolean };
    incidents: { windowMinutes: number; minCustomers: number; similarityThreshold: number };
    ai: { batchSize: number; concurrency: number; timeoutMs: number; fallbackToRules: boolean };
    demo: { clockOffsetMs: number };
  };
  policies: Policy[];
  ai: { mode: string; providers: Array<{ name: string; configured: boolean; models: Record<string, string> }> };
}
type S = SettingsData["settings"];

const TABS: Array<{ id: string; label: string; icon: LucideIcon }> = [
  { id: "autopilot", label: "Autopilot", icon: Gauge },
  { id: "agents", label: "AI agents", icon: Bot },
  { id: "deadlines", label: "Deadlines", icon: Timer },
  { id: "rules", label: "Rules", icon: SlidersHorizontal },
  { id: "system", label: "System", icon: Server },
];
// Old links (#demo) land on the tab that now holds them.
const ALIAS: Record<string, string> = { demo: "system" };

/** The selected tab lives in the URL hash, so /settings#agents opens that tab directly. */
function subscribeHash(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}
function useTab() {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash.slice(1), () => "");
  const id = ALIAS[hash] ?? hash;
  const tab = TABS.some((t) => t.id === id) ? id : "autopilot";
  const setTab = (next: string) => {
    window.history.replaceState(null, "", `#${next}`);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  };
  return [tab, setTab] as const;
}

export default function SettingsPage() {
  const { data, error, loading, reload } = useApi<SettingsData>("/api/settings");
  const [tab, setTab] = useTab();

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold tracking-tight text-zinc-900">Settings</h1>
        <span className="inline-flex items-center gap-1.5 text-[12px] text-zinc-500">
          Rules decide every action, not the AI
          <Hint align="end">Business rules are configuration applied by deterministic code. The AI only reads and classifies emails; it never changes these settings or takes an action on its own.</Hint>
        </span>
      </div>

      <div role="tablist" aria-label="Settings sections" className="mb-5 flex gap-1 overflow-x-auto rounded-full bg-zinc-100 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition", tab === t.id ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-600 hover:text-zinc-900")}
          >
            <t.icon className={cn("h-3.5 w-3.5", tab === t.id ? "text-green-700" : "text-zinc-400")} />
            {t.label}
          </button>
        ))}
      </div>

      {loading && !data ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : error && !data ? (
        <ErrorBanner message={error} onRetry={reload} />
      ) : data ? (
        <SettingsBody key={JSON.stringify(data)} data={data} tab={tab} reload={reload} />
      ) : null}
    </div>
  );
}

function Section({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white">
      <header className="flex items-center justify-between gap-3 px-5 pb-1 pt-4">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold text-zinc-900">
          {title}
          {hint && <Hint>{hint}</Hint>}
        </h2>
        {action}
      </header>
      <div className="p-5 pt-3">{children}</div>
    </section>
  );
}

function Num({ label, hint, value, onChange, step = 1, min, max, suffix }: { label: string; hint?: string; value: number; onChange: (n: number) => void; step?: number; min?: number; max?: number; suffix?: string }) {
  return (
    <label className="block">
      <span className="mb-1 flex items-center gap-1.5 text-[12px] font-medium text-zinc-600">
        {label}
        {hint && <Hint>{hint}</Hint>}
      </span>
      <span className="flex h-9 items-center rounded-xl border border-zinc-200 bg-white pr-3 transition focus-within:border-green-700">
        <input type="number" value={Number.isFinite(value) ? value : ""} step={step} min={min} max={max} onChange={(e) => onChange(e.target.valueAsNumber)} className="h-full w-full min-w-0 rounded-xl bg-transparent px-3 text-[13px] text-zinc-900 outline-none tabular" />
        {suffix && <span className="shrink-0 text-[12px] text-zinc-400">{suffix}</span>}
      </span>
    </label>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={cn("flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors", checked ? "justify-end bg-green-700" : "justify-start bg-zinc-300")}>
      <span className="h-4 w-4 rounded-full bg-white shadow" />
    </button>
  );
}

function SettingsBody({ data, tab, reload }: { data: SettingsData; tab: string; reload: () => Promise<unknown> }) {
  const [s, setS] = useState<S>(data.settings);
  const [policies, setPolicies] = useState<Policy[]>(data.policies);
  const [busy, setBusy] = useState<string | null>(null);
  const [health, setHealth] = useState<Array<{ provider: string; ok: boolean; model: string; latencyMs?: number; error?: string }> | null>(null);

  async function act<T>(key: string, fn: () => Promise<T>, msg: string | ((r: T) => string)) {
    setBusy(key);
    try {
      const r = await fn();
      toast.success(typeof msg === "string" ? msg : msg(r));
      await reload();
      return r;
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const w = s.matching.weights;
  const wsum = w.sender + w.identifier + w.subject + w.semantic;
  const offset = data.settings.demo.clockOffsetMs;
  const policiesDirty = JSON.stringify(policies) !== JSON.stringify(data.policies);
  const rulesDirty = JSON.stringify({ e: s.escalation, r: s.routing, i: s.incidents }) !== JSON.stringify({ e: data.settings.escalation, r: data.settings.routing, i: data.settings.incidents });
  const matchDirty = JSON.stringify(s.matching) !== JSON.stringify(data.settings.matching);
  const maxHours = Math.max(1, ...policies.map((p) => p.resolutionMinutes / 60));

  if (tab === "autopilot")
    return (
      <Section title="What autopilot may do on its own" hint="For each kind of email: Off = your team does it, Suggest = prepared and waits for one-click approval, Auto = done automatically when confident.">
        <AutopilotRules key={JSON.stringify(data.settings.autopilot)} value={data.settings.autopilot} onSaved={() => void reload()} />
      </Section>
    );

  if (tab === "agents")
    return (
      <Section title="Connect an AI agent" hint="Let Claude Code, Cursor or Claude Desktop work this inbox over the Model Context Protocol (MCP), with the same rules and rights as a person on the chosen team.">
        <AgentKeys />
      </Section>
    );

  if (tab === "deadlines")
    return (
      <Section
        title="Reply deadlines"
        hint="Every enabled policy that matches a ticket's type or urgency applies, and the shortest deadline wins. Changes apply to new tickets."
        action={
          <Button
            size="sm"
            variant="primary"
            className="rounded-full"
            disabled={!policiesDirty}
            loading={busy === "pol"}
            onClick={() => act("pol", () => api("/api/sla-policies", { method: "PUT", json: policies.map(({ id, resolutionMinutes, enabled }) => ({ id, resolutionMinutes, enabled })) }), "Deadlines saved")}
          >
            Save
          </Button>
        }
      >
        <ul className="space-y-1.5">
          {policies.map((p, i) => {
            const hours = p.resolutionMinutes / 60;
            const dot = p.category ? CATEGORY_COLOR[p.category] : p.urgency ? URGENCY_COLOR[p.urgency as Urgency] : "#a1a1aa";
            return (
              <li key={p.id} className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-3 py-2.5 transition", p.enabled ? "bg-zinc-50" : "bg-zinc-50/50 opacity-60")}>
                <Toggle checked={p.enabled} label={`Enable ${p.name}`} onChange={(v) => setPolicies(policies.map((x, j) => (j === i ? { ...x, enabled: v } : x)))} />
                <span className="flex min-w-0 flex-1 basis-48 items-center gap-2" title={`${p.category ? CATEGORY_LABEL[p.category] : "Any type"} · ${p.urgency ? `${p.urgency} urgency` : "any urgency"}`}>
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: dot }} aria-hidden />
                  <span className="truncate text-[13px] font-medium text-zinc-900">{p.name}</span>
                </span>
                <span className="hidden h-1.5 w-40 overflow-hidden rounded-full bg-zinc-200 md:block" aria-hidden>
                  <span className="block h-full rounded-full bg-green-700/80" style={{ width: `${Math.max(3, (hours / maxHours) * 100)}%` }} />
                </span>
                <span className="flex h-8 w-28 items-center rounded-lg border border-zinc-200 bg-white pr-2.5 focus-within:border-green-700">
                  <input
                    type="number"
                    step={0.25}
                    min={0.1}
                    aria-label={`${p.name} hours`}
                    value={hours}
                    onChange={(e) => setPolicies(policies.map((x, j) => (j === i ? { ...x, resolutionMinutes: Math.round(e.target.valueAsNumber * 60) } : x)))}
                    className="h-full w-full min-w-0 bg-transparent px-2.5 text-[13px] outline-none tabular"
                  />
                  <span className="text-[12px] text-zinc-400">hours</span>
                </span>
              </li>
            );
          })}
        </ul>
      </Section>
    );

  if (tab === "rules")
    return (
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section
          title="Escalation, routing & outages"
          action={
            <Button size="sm" variant="primary" className="rounded-full" disabled={!rulesDirty} loading={busy === "esc"} onClick={() => act("esc", () => api("/api/settings", { method: "PUT", json: { escalation: s.escalation, routing: s.routing, incidents: s.incidents } }), "Saved")}>
              Save
            </Button>
          }
        >
          <div className="grid grid-cols-2 gap-3">
            <Num label="Due soon at" suffix="% left" hint="A ticket turns amber and is escalated when only this share of its reply time is left." value={Math.round(s.escalation.atRiskFraction * 100)} min={1} max={90} onChange={(n) => setS({ ...s, escalation: { ...s.escalation, atRiskFraction: n / 100 } })} />
            <Num label="Raise urgency after" suffix="follow-ups" hint="Each time the customer writes this many more times, the ticket's urgency goes up one level." value={s.escalation.followUpBumpCount} min={1} onChange={(n) => setS({ ...s, escalation: { ...s.escalation, followUpBumpCount: n } })} />
            <Num label="High-value refund" suffix="USD" hint="Refunds at or above this amount go to the Senior Review queue." value={s.routing.highValueRefundAmount} min={0} onChange={(n) => setS({ ...s, routing: { ...s.routing, highValueRefundAmount: n } })} />
            <label className="flex flex-col">
              <span className="mb-1 flex items-center gap-1.5 text-[12px] font-medium text-zinc-600">
                Critical → Senior Review
                <Hint>Critical tickets that are not bugs go to the Senior Review queue.</Hint>
              </span>
              <span className="flex h-9 items-center">
                <Toggle checked={s.routing.criticalToSeniorReview} label="Critical non-bug tickets to Senior Review" onChange={(v) => setS({ ...s, routing: { ...s.routing, criticalToSeniorReview: v } })} />
              </span>
            </label>
            <Num label="Outage window" suffix="min" hint="Reports of the same bug within this window are grouped into one possible outage." value={s.incidents.windowMinutes} min={5} onChange={(n) => setS({ ...s, incidents: { ...s.incidents, windowMinutes: n } })} />
            <Num label="Outage after" suffix="customers" hint="How many different customers must report the same bug before it is treated as an outage and sent to Operations." value={s.incidents.minCustomers} min={2} onChange={(n) => setS({ ...s, incidents: { ...s.incidents, minCustomers: n } })} />
          </div>
        </Section>

        <Section
          title="Thread matching"
          hint="How ResolveIQ decides whether a new email belongs to an existing ticket. Initial experimental weights: tune only on the development set."
          action={
            <Button size="sm" variant="primary" className="rounded-full" disabled={!matchDirty} loading={busy === "match"} onClick={() => act("match", () => api("/api/settings", { method: "PUT", json: { matching: s.matching } }), "Matching settings saved")}>
              Save
            </Button>
          }
        >
          <div className="space-y-2.5">
            {(["sender", "identifier", "subject", "semantic"] as const).map((k) => (
              <label key={k} className="flex items-center gap-3 text-[12px]">
                <span className="w-20 font-medium capitalize text-zinc-600">{k}</span>
                <input type="range" min={0} max={1} step={0.05} value={w[k]} onChange={(e) => setS({ ...s, matching: { ...s.matching, weights: { ...w, [k]: Number(e.target.value) } } })} className="flex-1 accent-green-700" aria-label={`Weight: ${k}`} />
                <span className="w-10 text-right font-medium text-zinc-900 tabular">{w[k].toFixed(2)}</span>
              </label>
            ))}
            <p className="flex items-center gap-1.5 text-[11px] text-zinc-500">
              Sum {wsum.toFixed(2)}
              <Hint>Weights are renormalised over the signals that are present. A missing identifier is dropped, not scored as 0.</Hint>
            </p>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Num label="Auto-merge at" hint="Scores at or above this merge the email into the ticket automatically." value={s.matching.autoMergeThreshold} step={0.05} min={0} max={1} onChange={(n) => setS({ ...s, matching: { ...s.matching, autoMergeThreshold: n } })} />
            <Num label="Ask a person at" hint="Scores between this and the auto-merge score ask a person which ticket it belongs to." value={s.matching.reviewThreshold} step={0.05} min={0} max={1} onChange={(n) => setS({ ...s, matching: { ...s.matching, reviewThreshold: n } })} />
            <Num label="Reopen within" suffix="days" hint="A reply to a resolved ticket within this many days reopens it instead of starting a new one." value={s.matching.reopenWindowDays} min={0} onChange={(n) => setS({ ...s, matching: { ...s.matching, reopenWindowDays: n } })} />
            <Num label="Look back" suffix="days" hint="How far back to look for an existing ticket to match." value={s.matching.candidateWindowDays} min={1} onChange={(n) => setS({ ...s, matching: { ...s.matching, candidateWindowDays: n } })} />
          </div>
        </Section>
      </div>
    );

  // System: AI connection + demo clock.
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Section
        title="AI connection"
        hint={`${data.ai.mode === "ai" ? "Gemini first, then Groq, then the built-in rules if both fail." : "No API key is set, so only the built-in rules engine runs."} Keys live only in .env.local on the server. Batch ${s.ai.batchSize}, concurrency ${s.ai.concurrency}, timeout ${s.ai.timeoutMs / 1000}s.`}
        action={
          <Button
            size="sm"
            className="rounded-full"
            loading={busy === "health"}
            onClick={async () => {
              setBusy("health");
              try {
                const r = await api<{ checks: typeof health }>("/api/health");
                setHealth(r.checks);
                if (!r.checks?.length) toast.info("No providers configured");
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setBusy(null);
              }
            }}
          >
            <PlugZap className="h-3.5 w-3.5" /> Test
          </Button>
        }
      >
        <ol className="space-y-2">
          {data.ai.providers.map((p, i) => {
            const h = health?.find((x) => x.provider === p.name);
            const state = h ? (h.ok ? "ok" : "error") : p.configured ? "set" : "none";
            return (
              <li key={p.name} className="flex items-center gap-3 rounded-xl bg-zinc-50 px-3 py-2.5" title={Object.entries(p.models).map(([k, v]) => `${k}: ${v}`).join(" · ")}>
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-semibold text-zinc-500 ring-1 ring-zinc-200">{i + 1}</span>
                <span className="flex-1 text-[13px] font-medium capitalize text-zinc-900">{p.name}</span>
                <span className={cn("inline-flex items-center gap-1.5 text-[12px]", state === "ok" ? "text-green-800" : state === "error" ? "text-red-700" : state === "set" ? "text-zinc-600" : "text-zinc-400")}>
                  <span className={cn("h-2 w-2 rounded-full", state === "ok" ? "bg-green-600" : state === "error" ? "bg-red-600" : state === "set" ? "bg-zinc-400" : "bg-zinc-300")} />
                  {state === "ok" ? `Reachable · ${h!.latencyMs} ms` : state === "error" ? "Error" : state === "set" ? "Key set" : "Not set"}
                </span>
              </li>
            );
          })}
          <li className="flex items-center gap-3 rounded-xl bg-zinc-50 px-3 py-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-semibold text-zinc-500 ring-1 ring-zinc-200">{data.ai.providers.length + 1}</span>
            <span className="flex-1 text-[13px] font-medium text-zinc-900">Built-in rules</span>
            <span className="inline-flex items-center gap-1.5 text-[12px] text-green-800">
              <span className="h-2 w-2 rounded-full bg-green-600" /> Always on
            </span>
          </li>
        </ol>
        {health?.some((h) => !h.ok) && <p className="mt-2 text-[12px] text-red-700">{health.filter((h) => !h.ok).map((h) => `${h.provider}: ${h.error}`).join(" · ")}</p>}
      </Section>

      <Section title="Demo clock" hint="Moves the application clock forward so deadline breaches and escalations can be shown live. Deadlines themselves are never changed.">
        <div className="flex items-center gap-3 rounded-xl bg-zinc-50 px-4 py-3">
          <Clock className="h-5 w-5 text-zinc-400" />
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">Clock offset</div>
            <div className="text-xl font-semibold tracking-tight text-zinc-900 tabular">{offset === 0 ? "Real time" : `+${fmtDuration(offset)}`}</div>
          </div>
          {offset !== 0 && (
            <button
              onClick={() => void act("reset-clock", () => api("/api/clock", { method: "POST", json: { reset: true } }), "Clock reset to real time")}
              className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-zinc-600 hover:bg-white hover:text-zinc-900"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
          )}
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {[30, 60, 180, 720, 1440].map((m) => (
            <Button key={m} size="sm" className="rounded-full" loading={busy === `ff${m}`} onClick={() => act(`ff${m}`, () => api<{ escalated: number }>("/api/clock", { method: "POST", json: { advanceMinutes: m } }), (r) => `Clock +${m >= 60 ? `${m / 60}h` : `${m}m`} · ${r.escalated} escalation(s)`)}>
              <FastForward className="h-3.5 w-3.5" /> {m >= 60 ? `${m / 60}h` : `${m}m`}
            </Button>
          ))}
        </div>

        <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/50 px-4 py-3">
          <div className="flex items-center gap-1.5 text-[13px] font-medium text-red-800">
            Reset all demo data
            <Hint>Deletes every email, ticket and activity entry. SLA policies and settings are kept. This cannot be undone.</Hint>
          </div>
          <Button
            size="sm"
            variant="danger"
            className="rounded-full"
            loading={busy === "wipe"}
            onClick={() => {
              if (confirm("Delete all emails, tickets and activity? SLA policies and settings are kept. This cannot be undone.")) void act("wipe", () => api("/api/reset", { method: "POST" }), "All demo data cleared");
            }}
          >
            <Trash2 className="h-3.5 w-3.5" /> Reset
          </Button>
        </div>
      </Section>
    </div>
  );
}
