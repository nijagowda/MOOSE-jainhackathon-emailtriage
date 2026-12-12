"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Ban, Bug, CornerDownRight, HelpCircle, ReceiptText } from "lucide-react";
import { api } from "@/lib/api";
import { notifyDataChanged } from "@/lib/ops";
import { cn } from "@/lib/format";
import { Button, Hint, Input } from "./ui";

export type Mode = "off" | "suggest" | "auto";
export interface AutopilotSettings {
  enabled: boolean;
  spam: Mode;
  inquiry: Mode;
  refund: Mode;
  bug: Mode;
  followUp: Mode;
  minConfidence: number;
  refundAutoLimit: number;
  refundWindowDays: number;
  nudgeAfterHours: number;
  closeAfterHours: number;
  simulateOrders: boolean;
}

const ROWS: Array<{ key: "spam" | "inquiry" | "refund" | "bug" | "followUp"; label: string; icon: typeof Ban; auto: string }> = [
  { key: "inquiry", label: "Questions", icon: HelpCircle, auto: "Answers from a help article and closes the ticket. Anything else gets an acknowledgement and goes to a person." },
  { key: "refund", label: "Refunds", icon: ReceiptText, auto: "Checks the order, then refunds within the limits below. Anything outside the policy waits for approval." },
  { key: "bug", label: "Bug reports", icon: Bug, auto: "Acknowledges, routes to the right team, and sends outage updates when several customers report the same bug." },
  { key: "followUp", label: "Follow-ups", icon: CornerDownRight, auto: "Closes when the customer confirms it is fixed, reminds silent customers, and flags customers who are chasing." },
  { key: "spam", label: "Spam", icon: Ban, auto: "Filters spam without creating a ticket. You can restore any email with one click." },
];
const MODES: Array<{ v: Mode; label: string; hint: string }> = [
  { v: "off", label: "Off", hint: "Autopilot does nothing; people handle it" },
  { v: "suggest", label: "Suggest", hint: "Autopilot prepares the action and waits for your approval" },
  { v: "auto", label: "Auto", hint: "Autopilot acts on its own when it is confident" },
];

/** The autopilot dial: how much the system may do on its own, per kind of email. */
export function AutopilotRules({ value, onSaved }: { value: AutopilotSettings; onSaved?: () => void }) {
  const [s, setS] = useState(value);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(s) !== JSON.stringify(value);
  const set = <K extends keyof AutopilotSettings>(k: K, v: AutopilotSettings[K]) => setS((p) => ({ ...p, [k]: v }));
  const num = (k: "refundAutoLimit" | "refundWindowDays" | "nudgeAfterHours" | "closeAfterHours", v: string) => set(k, Math.max(0, Number(v) || 0));

  async function save() {
    setBusy(true);
    try {
      await api("/api/settings", { method: "PUT", json: { autopilot: s } });
      toast.success("Autopilot rules saved", { description: "They apply to every email that arrives from now on." });
      notifyDataChanged();
      onSaved?.();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2.5">
        {ROWS.map(({ key, label, icon: Icon, auto }) => (
          <div key={key} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-zinc-50 px-3 py-2.5">
            <div className="flex min-w-0 flex-1 basis-40 items-center gap-2.5">
              <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", s[key] === "auto" ? "bg-green-100 text-green-800" : s[key] === "suggest" ? "bg-amber-50 text-amber-700" : "bg-zinc-200/70 text-zinc-500")}>
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <span className="text-[13px] font-semibold text-zinc-900">{label}</span>
              <Hint>{s[key] === "off" ? "Autopilot leaves these to your team." : s[key] === "suggest" ? "Autopilot prepares the action; nothing happens until someone approves it." : auto}</Hint>
            </div>
            <div role="radiogroup" aria-label={`Autopilot for ${label}`} className="grid shrink-0 grid-cols-3 gap-0.5 rounded-full bg-white p-0.5 ring-1 ring-zinc-200">
              {MODES.map((m) => (
                <button
                  key={m.v}
                  role="radio"
                  aria-checked={s[key] === m.v}
                  title={m.hint}
                  onClick={() => set(key, m.v)}
                  className={cn(
                    "rounded-full px-3.5 py-1 text-xs font-medium transition-colors",
                    s[key] === m.v ? (m.v === "auto" ? "bg-green-700 text-white shadow-sm" : m.v === "suggest" ? "bg-amber-500 text-white shadow-sm" : "bg-zinc-600 text-white shadow-sm") : "text-zinc-600 hover:text-zinc-900",
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div>
        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Limits</h4>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <Field label={`Act alone only above ${Math.round(s.minConfidence * 100)}% confidence`} hint="Below this, the action waits for a person. Confidence comes from the AI and the rules engine agreeing.">
            <input type="range" min={50} max={99} step={1} value={Math.round(s.minConfidence * 100)} onChange={(e) => set("minConfidence", Number(e.target.value) / 100)} className="w-full accent-green-800" aria-label="Minimum confidence" />
          </Field>
          <Field label="Refund without approval up to (USD)" hint="Larger refunds are prepared and wait for one click.">
            <Input type="number" min={0} value={s.refundAutoLimit} onChange={(e) => num("refundAutoLimit", e.target.value)} />
          </Field>
          <Field label="Refund window (days since the order)" hint="Older orders always go to a person.">
            <Input type="number" min={1} value={s.refundWindowDays} onChange={(e) => num("refundWindowDays", e.target.value)} />
          </Field>
          <Field label="Remind a silent customer after (hours)" hint={`Then close the ticket ${s.closeAfterHours} hours after the reminder.`}>
            <div className="flex gap-2">
              <Input type="number" min={1} value={s.nudgeAfterHours} onChange={(e) => num("nudgeAfterHours", e.target.value)} aria-label="Remind after hours" />
              <Input type="number" min={1} value={s.closeAfterHours} onChange={(e) => num("closeAfterHours", e.target.value)} aria-label="Close after hours" />
            </div>
          </Field>
        </div>
        <label className="mt-3 flex items-center gap-2 text-[12px] font-medium text-zinc-700">
          <input type="checkbox" checked={s.simulateOrders} onChange={(e) => set("simulateOrders", e.target.checked)} className="h-4 w-4 accent-green-700" />
          Simulate the order system
          <Hint>No real shop database is connected, so an unknown order number gets a generated order. Turn off to send unknown orders to a person.</Hint>
        </label>
      </div>

      <div className="flex items-center justify-end gap-3 border-t border-zinc-100 pt-3">
        {dirty && <span className="text-[12px] text-amber-700">Unsaved changes</span>}
        <Button variant="primary" className="rounded-full" onClick={() => void save()} loading={busy} disabled={!dirty}>
          Save rules
        </Button>
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 flex items-center gap-1.5 text-[12px] font-medium text-zinc-600">
        {label}
        <Hint>{hint}</Hint>
      </div>
      {children}
    </div>
  );
}
