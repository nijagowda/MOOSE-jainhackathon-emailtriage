"use client";

import { CheckCircle2, FileText, RotateCcw, Send, UserPlus, Wrench } from "lucide-react";
import { cn, fmtRelative } from "@/lib/format";

export interface OpsUpdate {
  id: number;
  incidentId: number | null;
  incidentLabel: string | null;
  ticketId: number | null;
  kind: string;
  actor: "system" | "support" | "operations";
  message: string;
  createdAt: number;
}

const ICON: Record<string, { icon: typeof Send; cls: string }> = {
  handed_over: { icon: Send, cls: "bg-amber-100 text-amber-800" },
  customer_joined: { icon: UserPlus, cls: "bg-amber-50 text-amber-700" },
  shared_draft: { icon: FileText, cls: "bg-zinc-100 text-zinc-700" },
  ticket_moved: { icon: Wrench, cls: "bg-zinc-100 text-zinc-700" },
  ticket_resolved: { icon: CheckCircle2, cls: "bg-green-50 text-green-800" },
  incident_resolved: { icon: CheckCircle2, cls: "bg-green-800 text-white" },
  ticket_reopened: { icon: RotateCcw, cls: "bg-red-50 text-red-700" },
  reopened: { icon: RotateCcw, cls: "bg-red-50 text-red-700" },
};

/** "Recent updates": a short timeline of what happened to bugs handed to the Operations team. */
export function OpsUpdatesList({ updates, nowMs, limit, onSelectIncident }: { updates: OpsUpdate[]; nowMs: number; limit?: number; onSelectIncident?: (id: number) => void }) {
  const list = limit ? updates.slice(0, limit) : updates;
  if (!list.length) return <p className="px-4 py-6 text-center text-xs text-zinc-500">No updates yet. When several customers report the same bug, it&apos;s sent to Operations and every step shows up here.</p>;
  return (
    <ol className="divide-y divide-zinc-100">
      {list.map((u) => {
        const meta = ICON[u.kind] ?? { icon: Wrench, cls: "bg-zinc-100 text-zinc-700" };
        const Icon = meta.icon;
        return (
          <li key={u.id} className="flex gap-2.5 px-4 py-2.5">
            <span className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full", meta.cls)}>
              <Icon className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] leading-snug text-zinc-800">{u.message}</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-zinc-500">
                <span>{fmtRelative(u.createdAt, nowMs)}</span>
                {u.incidentLabel && (
                  <>
                    <span aria-hidden>·</span>
                    {onSelectIncident && u.incidentId ? (
                      <button className="font-mono text-green-800 hover:underline" onClick={() => onSelectIncident(u.incidentId!)}>
                        {u.incidentLabel}
                      </button>
                    ) : (
                      <span className="font-mono">{u.incidentLabel}</span>
                    )}
                  </>
                )}
                <span aria-hidden>·</span>
                <span>{u.actor === "system" ? "ResolveIQ" : u.actor === "operations" ? "Operations" : "Support"}</span>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
