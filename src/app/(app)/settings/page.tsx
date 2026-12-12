"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Clock, FastForward, PlugZap, RotateCcw, Trash2 } from "lucide-react";
import { AgentKeys } from "@/components/agent-keys";
import { AutopilotRules, type AutopilotSettings } from "@/components/autopilot-rules";
import { Button, Card, CardHeader, ErrorBanner, Input, Label, PageHeader, Skeleton } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { CATEGORY_LABEL, fmtDuration, type Category } from "@/lib/format";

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

function NumField({ label, value, onChange, step = 1, min, max, hint }: { label: string; value: number; onChange: (n: number) => void; step?: number; min?: number; max?: number; hint?: string }) {
  return (
    <div>
      <Label>{label}</Label>
      <Input type="number" value={Number.isFinite(value) ? value : ""} step={step} min={min} max={max} onChange={(e) => onChange(e.target.valueAsNumber)} />
      {hint && <p className="mt-0.5 text-[11px] text-zinc-500">{hint}</p>}
    </div>
  );
}

export default function SettingsPage() {
  const { data, error, loading, reload } = useApi<SettingsData>("/api/settings");
  const [s, setS] = useState<S | null>(null);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [health, setHealth] = useState<Array<{ provider: string; ok: boolean; model: string; latencyMs?: number; error?: string }> | null>(null);

  useEffect(() => {
    if (data) {
      setS(data.settings);
      setPolicies(data.policies);
    }
  }, [data]);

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

  if (loading && !data) return <Skeleton className="h-96" />;
  if (error && !data) return <ErrorBanner message={error} onRetry={reload} />;
  if (!s || !data) return null;

  const w = s.matching.weights;
  const wsum = w.sender + w.identifier + w.subject + w.semantic;
  const offset = data.settings.demo.clockOffsetMs;

  return (
    <div className="space-y-4">
      <PageHeader title="Settings" description="Business rules are configuration, applied by deterministic code. The AI never changes them." />

      <Card>
        <CardHeader title="Autopilot" subtitle="How much the system may do on its own, for each kind of email. Off = your team does it, Suggest = prepared for approval, Auto = done automatically." />
        <div className="p-4">
          <AutopilotRules key={JSON.stringify(data.settings.autopilot)} value={data.settings.autopilot} onSaved={() => void reload()} />
        </div>
      </Card>

      <Card>
        <div id="agents" className="scroll-mt-4" />
        <CardHeader title="Connect an AI agent (MCP)" subtitle="Let Claude Code, Cursor or Claude Desktop work this inbox through the Model Context Protocol, with the same rules as your team." />
        <div className="p-4">
          <AgentKeys />
        </div>
      </Card>

      <Card>
        <CardHeader
          title="SLA policies"
          subtitle="Every enabled policy matching a ticket's category or urgency applies; the shortest deadline wins. Changes apply to new tickets."
          action={
            <Button size="sm" variant="primary" loading={busy === "pol"} onClick={() => act("pol", () => api("/api/sla-policies", { method: "PUT", json: policies.map(({ id, resolutionMinutes, enabled }) => ({ id, resolutionMinutes, enabled })) }), "SLA policies saved")}>
              Save policies
            </Button>
          }
        />
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-zinc-100 text-left text-xs text-zinc-500">
              <th className="px-4 py-2 font-medium">Policy</th>
              <th className="px-4 py-2 font-medium">Applies to</th>
              <th className="px-4 py-2 font-medium">Resolution time (hours)</th>
              <th className="px-4 py-2 font-medium">Enabled</th>
            </tr>
          </thead>
          <tbody>
            {policies.map((p, i) => (
              <tr key={p.id} className="border-b border-zinc-50">
                <td className="px-4 py-2 font-medium">{p.name}</td>
                <td className="px-4 py-2 text-zinc-600">
                  {p.category ? CATEGORY_LABEL[p.category] : "Any category"} · {p.urgency ? `${p.urgency} urgency` : "any urgency"}
                </td>
                <td className="px-4 py-2">
                  <Input
                    type="number"
                    step={0.25}
                    min={0.1}
                    className="w-28"
                    value={p.resolutionMinutes / 60}
                    onChange={(e) => setPolicies(policies.map((x, j) => (j === i ? { ...x, resolutionMinutes: Math.round(e.target.valueAsNumber * 60) } : x)))}
                  />
                </td>
                <td className="px-4 py-2">
                  <input type="checkbox" className="h-4 w-4 accent-zinc-900" checked={p.enabled} onChange={(e) => setPolicies(policies.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)))} aria-label={`Enable ${p.name}`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Escalation & routing"
            action={
              <Button size="sm" variant="primary" loading={busy === "esc"} onClick={() => act("esc", () => api("/api/settings", { method: "PUT", json: { escalation: s.escalation, routing: s.routing, incidents: s.incidents } }), "Saved")}>
                Save
              </Button>
            }
          />
          <div className="grid grid-cols-2 gap-3 p-4">
            <NumField label="Approaching-breach threshold (%)" value={Math.round(s.escalation.atRiskFraction * 100)} min={1} max={90} onChange={(n) => setS({ ...s, escalation: { ...s.escalation, atRiskFraction: n / 100 } })} hint="Escalate when this share of the SLA window is left" />
            <NumField label="Follow-ups before +1 priority" value={s.escalation.followUpBumpCount} min={1} onChange={(n) => setS({ ...s, escalation: { ...s.escalation, followUpBumpCount: n } })} />
            <NumField label="High-value refund (USD)" value={s.routing.highValueRefundAmount} min={0} onChange={(n) => setS({ ...s, routing: { ...s.routing, highValueRefundAmount: n } })} hint="At or above → Senior Review queue" />
            <div>
              <Label>Critical non-bug → Senior Review</Label>
              <input type="checkbox" className="mt-2 h-4 w-4 accent-zinc-900" checked={s.routing.criticalToSeniorReview} onChange={(e) => setS({ ...s, routing: { ...s.routing, criticalToSeniorReview: e.target.checked } })} />
            </div>
            <NumField label="Incident window (min)" value={s.incidents.windowMinutes} min={5} onChange={(n) => setS({ ...s, incidents: { ...s.incidents, windowMinutes: n } })} />
            <NumField label="Incident: min. distinct customers" value={s.incidents.minCustomers} min={2} onChange={(n) => setS({ ...s, incidents: { ...s.incidents, minCustomers: n } })} />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Thread matching"
            subtitle="Initial experimental weights — tune only on the development set."
            action={
              <Button size="sm" variant="primary" loading={busy === "match"} onClick={() => act("match", () => api("/api/settings", { method: "PUT", json: { matching: s.matching } }), "Matching settings saved")}>
                Save
              </Button>
            }
          />
          <div className="grid grid-cols-2 gap-3 p-4">
            {(["sender", "identifier", "subject", "semantic"] as const).map((k) => (
              <NumField key={k} label={`Weight: ${k}`} value={w[k]} step={0.05} min={0} max={1} onChange={(n) => setS({ ...s, matching: { ...s.matching, weights: { ...w, [k]: n } } })} />
            ))}
            <p className="col-span-2 -mt-1 text-[11px] text-zinc-500">Weights are renormalised over available signals (sum now {wsum.toFixed(2)}). Missing identifiers are dropped, not scored as 0.</p>
            <NumField label="Auto-merge at score ≥" value={s.matching.autoMergeThreshold} step={0.05} min={0} max={1} onChange={(n) => setS({ ...s, matching: { ...s.matching, autoMergeThreshold: n } })} />
            <NumField label="Human review at score ≥" value={s.matching.reviewThreshold} step={0.05} min={0} max={1} onChange={(n) => setS({ ...s, matching: { ...s.matching, reviewThreshold: n } })} />
            <NumField label="Reopen window (days)" value={s.matching.reopenWindowDays} min={0} onChange={(n) => setS({ ...s, matching: { ...s.matching, reopenWindowDays: n } })} />
            <NumField label="Candidate window (days)" value={s.matching.candidateWindowDays} min={1} onChange={(n) => setS({ ...s, matching: { ...s.matching, candidateWindowDays: n } })} />
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="AI model connection"
            subtitle={data.ai.mode === "ai" ? "Gemini → Groq → rules fallback chain" : "No API key configured: deterministic rules engine only"}
            action={
              <Button size="sm" loading={busy === "health"} onClick={async () => {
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
              }}>
                <PlugZap className="h-3.5 w-3.5" /> Test connection
              </Button>
            }
          />
          <div className="space-y-2 p-4 text-xs">
            {data.ai.providers.map((p) => {
              const h = health?.find((x) => x.provider === p.name);
              return (
                <div key={p.name} className="rounded-md border border-zinc-200 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-medium capitalize">{p.name}</span>
                    <span className={p.configured ? "text-green-800" : "text-zinc-400"}>{p.configured ? "API key set" : "not configured"}</span>
                  </div>
                  <div className="mt-1 text-zinc-500">
                    {Object.entries(p.models).map(([k, v]) => (
                      <span key={k} className="mr-3">
                        {k}: <span className="font-mono">{v}</span>
                      </span>
                    ))}
                  </div>
                  {h && <div className={h.ok ? "mt-1 text-green-800" : "mt-1 text-red-700"}>{h.ok ? `Reachable · ${h.latencyMs} ms` : `Error: ${h.error}`}</div>}
                </div>
              );
            })}
            <p className="text-[11px] text-zinc-500">
              Keys live only in <span className="font-mono">.env.local</span> on the server (GEMINI_API_KEY, GROQ_API_KEY). Batch size {s.ai.batchSize}, concurrency {s.ai.concurrency}, timeout {s.ai.timeoutMs / 1000}s.
            </p>
          </div>
        </Card>

        <Card>
          <div id="demo" />
          <CardHeader title={<span className="flex items-center gap-1.5"><Clock className="h-4 w-4" /> Demo mode — SLA clock</span>} subtitle="Moves the application clock forward so SLA breaches can be shown live. Deadlines themselves are never changed." />
          <div className="space-y-3 p-4">
            <div className="text-[13px]">
              Clock offset: <span className="font-semibold tabular">{offset === 0 ? "none (real time)" : `+${fmtDuration(offset)}`}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {[30, 60, 180, 720, 1440].map((m) => (
                <Button key={m} size="sm" loading={busy === `ff${m}`} onClick={() => act(`ff${m}`, () => api<{ escalated: number }>("/api/clock", { method: "POST", json: { advanceMinutes: m } }), (r) => `Clock +${m >= 60 ? `${m / 60}h` : `${m}m`} · ${r.escalated} escalation(s)`)}>
                  <FastForward className="h-3.5 w-3.5" /> +{m >= 60 ? `${m / 60}h` : `${m}m`}
                </Button>
              ))}
              <Button size="sm" variant="ghost" disabled={offset === 0} loading={busy === "reset-clock"} onClick={() => act("reset-clock", () => api("/api/clock", { method: "POST", json: { reset: true } }), "Clock reset to real time")}>
                <RotateCcw className="h-3.5 w-3.5" /> Reset clock
              </Button>
            </div>
            <div className="border-t border-zinc-100 pt-3">
              <Button
                size="sm"
                variant="danger"
                loading={busy === "wipe"}
                onClick={() => {
                  if (confirm("Delete all emails, tickets and activity? SLA policies and settings are kept. This cannot be undone.")) void act("wipe", () => api("/api/reset", { method: "POST" }), "All demo data cleared");
                }}
              >
                <Trash2 className="h-3.5 w-3.5" /> Reset all demo data
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
