import { sql } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";
import { DEFAULT_SETTINGS } from "../services/settings-defaults";

/** Default SLA policies. Precedence: every enabled matching policy applies and the SHORTEST deadline wins. */
export const DEFAULT_SLA_POLICIES: Array<typeof schema.slaPolicies.$inferInsert> = [
  { name: "Critical issue", category: null, urgency: "critical", resolutionMinutes: 4 * 60 },
  { name: "High-priority issue", category: null, urgency: "high", resolutionMinutes: 12 * 60 },
  { name: "Bug report", category: "bug_report", urgency: null, resolutionMinutes: 24 * 60 },
  { name: "Refund request", category: "refund_request", urgency: null, resolutionMinutes: 24 * 60 },
  { name: "General inquiry", category: "general_inquiry", urgency: null, resolutionMinutes: 48 * 60 },
];

export function seedDefaults(db: BetterSQLite3Database<typeof schema>) {
  const count = db.select({ n: sql<number>`count(*)` }).from(schema.slaPolicies).get();
  if (!count || count.n === 0) {
    db.insert(schema.slaPolicies).values(DEFAULT_SLA_POLICIES).run();
  }
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    db.insert(schema.settings).values({ key, value }).onConflictDoNothing().run();
  }
}
