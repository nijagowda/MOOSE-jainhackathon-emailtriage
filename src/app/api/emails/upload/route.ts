import { after } from "next/server";
import { bindTenant } from "@/server/tenant";
import { z } from "zod";
import { fail, handle, ok, readJson } from "@/server/http";
import { ingestEmails, parseCsv, parseJsonUpload } from "@/server/services/ingest";
import { kickProcessing } from "@/server/services/pipeline";

export const dynamic = "force-dynamic";
// AI analysis of a batch keeps running after the response; allow up to 5 minutes.
export const maxDuration = 300;

const UploadBody = z.object({
  filename: z.string().max(300),
  content: z.string().max(10_000_000, "File too large (10 MB max)"),
});

/** Bulk CSV / JSON upload. Malformed rows are reported individually; valid rows are still ingested. */
export const POST = handle(async (req: Request) => {
  const { filename, content } = UploadBody.parse(await readJson(req));
  const isCsv = /\.csv$/i.test(filename) || (!/\.json$/i.test(filename) && !content.trim().startsWith("[") && !content.trim().startsWith("{"));
  const parsed = isCsv ? parseCsv(content) : parseJsonUpload(content);
  if (parsed.records.length === 0) return fail(parsed.errors[0] ?? "No emails found in file", 400, parsed.errors);
  if (parsed.records.length > 2000) return fail("Too many rows (max 2000 per upload)", 400);
  const summary = ingestEmails(parsed.records, isCsv ? "csv" : "json");
  if (summary.accepted) after(bindTenant(kickProcessing)); // keeps serverless functions alive until processing finishes; same company
  return ok({ ...summary, parseErrors: parsed.errors });
});
