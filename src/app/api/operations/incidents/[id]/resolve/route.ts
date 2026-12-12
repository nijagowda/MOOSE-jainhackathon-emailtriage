import { handle, idParam, ok } from "@/server/http";
import { resolveIncident } from "@/server/services/operations";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Resolve every open customer ticket of this bug (Operations team only). */
export const POST = handle(async (_req: Request, ctx: Ctx) => ok(resolveIncident(idParam((await ctx.params).id))));
