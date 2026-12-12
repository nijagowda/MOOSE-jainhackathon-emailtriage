import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type * as schema from "./schema";

/** Either the database or an open transaction — services take this so callers control atomicity. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Exec = BaseSQLiteDatabase<"sync", any, typeof schema>;

export type TicketRow = typeof schema.tickets.$inferSelect;
export type EmailRow = typeof schema.emails.$inferSelect;
export type AnalysisRow = typeof schema.emailAnalyses.$inferSelect;
export type SlaPolicyRow = typeof schema.slaPolicies.$inferSelect;
