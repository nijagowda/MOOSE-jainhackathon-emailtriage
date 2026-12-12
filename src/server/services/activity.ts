import { activityLogs } from "../db/schema";
import type { Exec } from "../db/types";

export interface ActivityInput {
  ticketId?: number | null;
  emailId?: number | null;
  type: string;
  actor: "system" | "ai" | "user";
  message: string;
  meta?: unknown;
  idempotencyKey?: string;
  at: number;
}

/** Inserts an activity entry. With an idempotency key, a repeat call is a no-op and returns false. */
export function logActivity(db: Exec, a: ActivityInput): boolean {
  const res = db
    .insert(activityLogs)
    .values({
      ticketId: a.ticketId ?? null,
      emailId: a.emailId ?? null,
      type: a.type,
      actor: a.actor,
      message: a.message,
      meta: a.meta ?? null,
      idempotencyKey: a.idempotencyKey ?? null,
      createdAt: new Date(a.at),
    })
    .onConflictDoNothing({ target: activityLogs.idempotencyKey })
    .run();
  return res.changes > 0;
}
