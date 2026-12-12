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
  if (!list.length) return <p className="px-4 py-8 text-center text-[13px] text-zinc-500">No updates yet.</p>;
  return (
    <ol className="relative">
      <span aria-hidden className="absolute bottom-4 left-[21px] top-4 w-px bg-zinc-200" />
      {list.map((u) => {
        const meta = ICON[u.kind] ?? { icon: Wrench, cls: "bg-zinc-100 text-zinc-700" };
        const Icon = meta.icon;
        const who = u.actor === "system" ? "ResolveIQ" : u.actor === "operations" ? "Operations" : "Support";
        return (
          <li key={u.id} className="relative flex gap-3 rounded-xl px-2.5 py-2 transition hover:bg-zinc-50" title={`${who}${u.incidentLabel ? ` · ${u.incidentLabel}` : ""}`}>
            <span className={cn("relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-2 ring-white", meta.cls)}>
              <Icon className="h-3 w-3" />
            </span>
            <div className="min-w-0 flex-1">
              {onSelectIncident && u.incidentId ? (
                <button className="block text-left text-[13px] leading-snug text-zinc-800 hover:text-zinc-950" onClick={() => onSelectIncident(u.incidentId!)}>
                  {u.message}
                </button>
              ) : (
                <p className="text-[13px] leading-snug text-zinc-800">{u.message}</p>
              )}
              <div className="mt-0.5 text-[11px] text-zinc-400">{fmtRelative(u.createdAt, nowMs)}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
