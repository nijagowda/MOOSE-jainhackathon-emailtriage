import { eq } from "drizzle-orm";
import { z } from "zod";
import { handle, ok, readJson } from "@/server/http";
import { getDb } from "@/server/db/client";
import { slaPolicies } from "@/server/db/schema";
import { listPolicies } from "@/server/services/queries";

export const dynamic = "force-dynamic";

const PolicyUpdate = z.array(
  z.object({
    id: z.number().int().positive(),
    resolutionMinutes: z.number().int().min(5, "minimum 5 minutes").max(60 * 24 * 30),
    enabled: z.boolean(),
  }),
);

/** Policy changes apply to tickets created afterwards; existing deadlines are never silently moved. */
export const PUT = handle(async (req: Request) => {
  const rows = PolicyUpdate.parse(await readJson(req));
  const db = getDb();
  db.transaction((tx) => {
    for (const r of rows) tx.update(slaPolicies).set({ resolutionMinutes: r.resolutionMinutes, enabled: r.enabled }).where(eq(slaPolicies.id, r.id)).run();
  });
  return ok(listPolicies());
});
