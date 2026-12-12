"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Lock, Wrench } from "lucide-react";
import { api, ApiError } from "./api";
import { notifyDataChanged } from "./ops";

export type TeamRole = "support" | "operations";

interface Team {
  role: TeamRole;
  switching: boolean;
  /** True in the demo workspace, where switching needs no password. */
  isDemo: boolean;
  /** When Operations access ends (ms), or null. */
  opsUntil: number | null;
  setRole: (r: TeamRole) => Promise<void>;
}

const Ctx = createContext<Team | null>(null);

export function TeamProvider({ initialRole, isDemo, initialOpsUntil, children }: { initialRole: TeamRole; isDemo: boolean; initialOpsUntil: number | null; children: ReactNode }) {
  const router = useRouter();
  const [role, setLocal] = useState<TeamRole>(initialRole);
  const [opsUntil, setOpsUntil] = useState<number | null>(initialOpsUntil);
  const [switching, setSwitching] = useState(false);
  const [asking, setAsking] = useState(false);

  const apply = useCallback(
    (r: TeamRole, until: number | null) => {
      setLocal(r);
      setOpsUntil(until);
      router.refresh();
      notifyDataChanged();
    },
    [router],
  );

  const setRole = useCallback(
    async (r: TeamRole) => {
      if (r === role) return;
      // Operations in a real workspace needs the password again: ask in a dialog first.
      if (r === "operations" && !isDemo) {
        setAsking(true);
        return;
      }
      setSwitching(true);
      try {
        const res = await api<{ opsUntil: number | null }>("/api/auth/role", { method: "POST", json: { role: r } });
        apply(r, res.opsUntil);
        toast.success(r === "operations" ? "You're now working as the Operations team" : "You're now working as the Support team");
      } catch (e) {
        toast.error((e as Error).message);
      } finally {
        setSwitching(false);
      }
    },
    [role, isDemo, apply],
  );

  // Operations access ends on its own: drop back to Support when the time is up (the server already treats it so).
  useEffect(() => {
    if (role !== "operations" || !opsUntil) return;
    const t = setTimeout(() => {
      apply("support", null);
      toast.info("Operations access ended after 30 minutes. You're back on Support.");
    }, Math.max(0, opsUntil - Date.now()));
    return () => clearTimeout(t);
  }, [role, opsUntil, apply]);

  return (
    <Ctx.Provider value={{ role, switching, isDemo, opsUntil, setRole }}>
      {children}
      {asking && (
        <OpsPasswordDialog
          onClose={() => setAsking(false)}
          onDone={(until) => {
            setAsking(false);
            apply("operations", until);
            toast.success("You're now working as the Operations team for 30 minutes");
          }}
        />
      )}
    </Ctx.Provider>
  );
}

function OpsPasswordDialog({ onClose, onDone }: { onClose: () => void; onDone: (opsUntil: number | null) => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-zinc-900/40 p-4 pt-[18vh] backdrop-blur-[2px]" onMouseDown={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="ops-pw-title"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!password) return;
          setBusy(true);
          setError(null);
          try {
            const r = await api<{ opsUntil: number | null }>("/api/auth/role", { method: "POST", json: { role: "operations", password } });
            onDone(r.opsUntil);
          } catch (err) {
            setError(err instanceof ApiError ? err.message : "Couldn't switch. Try again.");
            setPassword("");
            setBusy(false);
          }
        }}
        className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl"
      >
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-green-800 text-white">
          <Wrench className="h-5 w-5" />
        </span>
        <h2 id="ops-pw-title" className="mt-4 text-lg font-semibold tracking-tight text-zinc-900">
          Switch to Operations
        </h2>
        <p className="mt-1 text-[13px] text-zinc-500">Operations can resolve incidents and reply to every affected customer. Enter your password to confirm it&apos;s you. Access lasts 30 minutes.</p>
        <label htmlFor="ops-password" className="mb-1.5 mt-5 block text-[13px] font-medium text-zinc-700">
          Password
        </label>
        <div className="relative">
          <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            id="ops-password"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={!!error}
            aria-describedby={error ? "ops-password-error" : undefined}
            className={`h-11 w-full rounded-xl border bg-white pl-10 pr-3.5 text-[14px] focus:outline-none focus:ring-2 ${error ? "border-red-400 focus:ring-red-200" : "border-zinc-300 focus:border-green-700 focus:ring-green-700/20"}`}
          />
        </div>
        {error && (
          <p id="ops-password-error" role="alert" className="mt-1.5 text-[12px] text-red-700">
            {error}
          </p>
        )}
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={onClose} className="h-10 flex-1 rounded-full text-[14px] font-medium text-zinc-700 ring-1 ring-zinc-300 transition hover:bg-zinc-50">
            Cancel
          </button>
          <button type="submit" disabled={busy || !password} className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-green-800 text-[14px] font-medium text-white transition hover:bg-green-900 disabled:opacity-60">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Switch
          </button>
        </div>
      </form>
    </div>
  );
}

export function useTeam(): Team {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTeam must be used inside <TeamProvider>");
  return v;
}

/** Tickets handed to Operations are read-only for Support. */
export function lockedFor(role: TeamRole, department: string | null | undefined): boolean {
  return department === "operations" && role !== "operations";
}

export const OPS_LOCK_TEXT = "With Operations: several customers reported this bug, so only the Operations team can reply to, move or resolve it.";
