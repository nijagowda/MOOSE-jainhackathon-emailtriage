import { after } from "next/server";
import { bindTenant } from "@/server/tenant";
import { z } from "zod";
import { handle, ok, readJson } from "@/server/http";
import { ingestEmails, parseRawEmail } from "@/server/services/ingest";
import { kickProcessing, pipelineProgress } from "@/server/services/pipeline";
import { listEmails } from "@/server/services/queries";

export const dynamic = "force-dynamic";
// AI analysis of a batch keeps running after the response; allow up to 5 minutes.
export const maxDuration = 300;

export const GET = handle(() => ok({ ...listEmails(), progress: pipelineProgress() }));

const PasteBody = z.union([
  z.object({ raw: z.string().min(1, "Paste an email first").max(60_000) }),
  z.object({ email: z.record(z.string(), z.unknown()) }),
]);

/** Paste one email: either raw text (headers optional) or structured fields. */
export const POST = handle(async (req: Request) => {
  const body = PasteBody.parse(await readJson(req));
  const record = "raw" in body ? parseRawEmail(body.raw) : body.email;
  const summary = ingestEmails([record], "paste");
  if (summary.accepted) after(bindTenant(kickProcessing)); // keeps serverless functions alive until processing finishes; same company
  return ok(summary, summary.accepted ? 201 : 200);
});
