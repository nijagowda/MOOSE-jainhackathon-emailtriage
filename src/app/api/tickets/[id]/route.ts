import { z } from "zod";
import { fail, handle, idParam, ok, readJson } from "@/server/http";
import { getDb } from "@/server/db/client";
import { STATUSES } from "@/server/db/schema";
import { now } from "@/server/services/clock";
import { getTicketDetail } from "@/server/services/queries";
import { changeStatus } from "@/server/services/tickets";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const d = getTicketDetail(idParam((await ctx.params).id));
  return d ? ok(d) : fail("Ticket not found", 404);
});

const PatchBody = z.object({ status: z.enum(STATUSES) });

/** Workflow transition. Deterministic code changes state — never the LLM. */
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const id = idParam((await ctx.params).id);
  const { status } = PatchBody.parse(await readJson(req));
  const db = getDb();
  const t = db.transaction((tx) => changeStatus(tx, id, status, now(), "user"));
  return ok({ id: t.id, status: t.status, resolvedAt: t.resolvedAt?.getTime() ?? null });
});
