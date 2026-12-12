import { z } from "zod";
import { handle, idParam, ok, readJson } from "@/server/http";
import { generateDraft, saveHumanDraft } from "@/server/services/replies";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Generate a reply draft from the full thread (AI, or a safe template when AI is unavailable). */
export const POST = handle(async (_req: Request, ctx: Ctx) => ok(await generateDraft(idParam((await ctx.params).id)), 201));

const SaveBody = z.object({ body: z.string().trim().min(1, "Draft cannot be empty").max(10_000) });

/** Save an agent-edited draft as a new version. Nothing is ever sent. */
export const PUT = handle(async (req: Request, ctx: Ctx) => {
  const id = idParam((await ctx.params).id);
  const { body } = SaveBody.parse(await readJson(req));
  return ok(saveHumanDraft(id, body));
});
