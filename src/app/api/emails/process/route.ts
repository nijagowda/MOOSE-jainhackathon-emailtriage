import { after } from "next/server";
import { bindTenant } from "@/server/tenant";
import { handle, ok } from "@/server/http";
import { kickProcessing, pipelineProgress, retryFailed } from "@/server/services/pipeline";

export const dynamic = "force-dynamic";
// AI analysis of a batch keeps running after the response; allow up to 5 minutes.
export const maxDuration = 300;

export const GET = handle(() => ok(pipelineProgress()));

/** Re-queues all failed emails and (re)starts processing of anything pending. */
export const POST = handle(() => {
  const requeued = retryFailed();
  after(bindTenant(kickProcessing)); // keeps serverless functions alive until processing finishes; same company
  return ok({ requeued, progress: pipelineProgress() });
});
