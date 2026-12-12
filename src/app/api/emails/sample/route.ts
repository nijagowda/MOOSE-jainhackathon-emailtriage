import { after } from "next/server";
import { bindTenant } from "@/server/tenant";
import { handle, ok } from "@/server/http";
import { kickProcessing } from "@/server/services/pipeline";
import { loadSampleInbox } from "@/server/services/sample";

export const dynamic = "force-dynamic";
// AI analysis of a batch keeps running after the response; allow up to 5 minutes.
export const maxDuration = 300;

export const POST = handle(() => {
  const summary = loadSampleInbox();
  if (summary.accepted) after(bindTenant(kickProcessing)); // keeps serverless functions alive until processing finishes; same company
  return ok(summary);
});
