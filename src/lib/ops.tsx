"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api, useApi } from "./api";
import { fmtDuration } from "./format";

/** App-wide live state shared by the shell, command palette and demo guide (one poll, not one per widget). */
export interface OpsMetrics {
  serverNow: number;
  clockOffsetMs: number;
  aiMode: "ai" | "rules_only";
  totals: {
    emailsReceived: number;
    emailsProcessed: number;
    pending: number;
    failed: number;
    needsReview: number;
    openTickets: number;
    criticalOpen: number;
    resolved: number;
    duplicatesPrevented: number;
    followUpsMerged: number;
    slaBreaches: number;
    breachedOpen: number;
    atRisk: number;
    openIncidents: number;
    needsYou: number;
    autopilotOn: number;
  };
  recentActivity: Array<{ id: number; ticketId: number | null; ticketLabel: string | null; title: string | null; type: string; message: string; createdAt: number }>;
}

interface Ops {
  metrics: OpsMetrics | null;
  reload: () => Promise<void>;
  advanceClock: (minutes: number) => Promise<void>;
  resetClock: () => Promise<void>;
  loadSample: () => Promise<void>;
  paletteOpen: boolean;
  setPaletteOpen: (v: boolean) => void;
  guideOpen: boolean;
  setGuideOpen: (v: boolean) => void;
}

const Ctx = createContext<Ops | null>(null);

export function useOps() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useOps must be used inside <OpsProvider>");
  return v;
}

/** Pages call this after they change data so badges and the guide update immediately. */
export function notifyDataChanged() {
  window.dispatchEvent(new Event("triage:changed"));
}

export function OpsProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { data: metrics, reload } = useApi<OpsMetrics>("/api/metrics", 8_000);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Persisted in localStorage; read through an external store so server and first client render agree.
  const guideOpen = useSyncExternalStore(
    (cb) => {
      window.addEventListener("triage:guide", cb);
      return () => window.removeEventListener("triage:guide", cb);
    },
    () => localStorage.getItem("triage:guide") === "1",
    () => false,
  );
  const setGuideOpen = useCallback((v: boolean) => {
    localStorage.setItem("triage:guide", v ? "1" : "0");
    window.dispatchEvent(new Event("triage:guide"));
  }, []);

  useEffect(() => {
    const h = () => void reload();
    window.addEventListener("triage:changed", h);
    return () => window.removeEventListener("triage:changed", h);
  }, [reload]);

  // ⌘K / Ctrl+K opens the command palette from anywhere.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // Live alerts: toast escalations that happen while the app is open (never replays history on load).
  const seen = useRef<number | null>(null);
  useEffect(() => {
    const acts = metrics?.recentActivity ?? [];
    const maxId = acts.reduce((m, a) => Math.max(m, a.id), 0);
    if (seen.current == null) {
      seen.current = maxId;
      return;
    }
    const fresh = acts.filter((a) => a.id > seen.current! && a.type === "escalated");
    seen.current = Math.max(seen.current, maxId);
    if (fresh.length > 3) {
      toast.warning(`${fresh.length} tickets escalated`, { description: "SLA deadlines are approaching or breached.", action: { label: "Open board", onClick: () => router.push("/board") } });
    } else {
      for (const a of fresh) {
        toast.warning(`${a.ticketLabel} escalated`, {
          description: a.message,
          action: a.ticketId ? { label: "Open", onClick: () => router.push(`/tickets/${a.ticketId}`) } : undefined,
        });
      }
    }
  }, [metrics, router]);

  const advanceClock = useCallback(
    async (minutes: number) => {
      try {
        const r = await api<{ offsetMs: number; escalated: number; nudged?: number; closed?: number }>("/api/clock", { method: "POST", json: { advanceMinutes: minutes } });
        toast.success(`Demo clock moved +${fmtDuration(minutes * 60_000)}`, { description: [r.escalated ? `${r.escalated} escalation(s) triggered.` : "No new escalations.", r.nudged ? `${r.nudged} reminder(s) sent.` : "", r.closed ? `${r.closed} silent ticket(s) closed.` : ""].filter(Boolean).join(" ") });
        notifyDataChanged();
      } catch (e) {
        toast.error((e as Error).message);
      }
    },
    [],
  );
  const resetClock = useCallback(async () => {
    try {
      await api("/api/clock", { method: "POST", json: { reset: true } });
      toast.success("Demo clock reset to real time");
      notifyDataChanged();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, []);
  const loadSample = useCallback(async () => {
    try {
      const s = await api<{ accepted: number; duplicates: unknown[] }>("/api/emails/sample", { method: "POST" });
      toast.success(`Sample inbox: ${s.accepted} accepted, ${s.duplicates.length} duplicates suppressed`, {
        description: "AI analysis runs in the background.",
        action: { label: "Open board", onClick: () => router.push("/board") },
      });
      notifyDataChanged();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, [router]);

  return (
    <Ctx.Provider value={{ metrics, reload, advanceClock, resetClock, loadSample, paletteOpen, setPaletteOpen, guideOpen, setGuideOpen }}>
      {children}
    </Ctx.Provider>
  );
}
