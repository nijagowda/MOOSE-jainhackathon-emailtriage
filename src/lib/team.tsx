"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api } from "./api";
import { notifyDataChanged } from "./ops";

export type TeamRole = "support" | "operations";

interface Team {
  role: TeamRole;
  switching: boolean;
  setRole: (r: TeamRole) => Promise<void>;
}

const Ctx = createContext<Team | null>(null);

export function TeamProvider({ initialRole, children }: { initialRole: TeamRole; children: ReactNode }) {
  const router = useRouter();
  const [role, setLocal] = useState<TeamRole>(initialRole);
  const [switching, setSwitching] = useState(false);
  const setRole = useCallback(
    async (r: TeamRole) => {
      if (r === role) return;
      setSwitching(true);
      try {
        await api("/api/auth/role", { method: "POST", json: { role: r } });
        setLocal(r);
        toast.success(r === "operations" ? "You're now working as the Operations team" : "You're now working as the Support team");
        router.refresh();
        notifyDataChanged();
      } catch (e) {
        toast.error((e as Error).message);
      } finally {
        setSwitching(false);
      }
    },
    [role, router],
  );
  return <Ctx.Provider value={{ role, switching, setRole }}>{children}</Ctx.Provider>;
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
