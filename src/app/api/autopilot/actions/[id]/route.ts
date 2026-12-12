import { z } from "zod";
import { handle, idParam, ok, readJson } from "@/server/http";
import { decideAction } from "@/server/services/autopilot-decide";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const Body = z.object({ decision: z.enum(["approve", "decline", "undo"]), body: z.string().max(5000).optional() });

/** A person approves, declines or undoes one autopilot action. Policy code runs the result — never the LLM. */
export const POST = handle(async (req: Request, ctx: Ctx) => {
  const id = idParam((await ctx.params).id);
  const { decision, body } = Body.parse(await readJson(req));
  return ok(decideAction(id, decision, body));
});
