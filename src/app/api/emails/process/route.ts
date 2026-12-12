import { handle, ok } from "@/server/http";
import { kickProcessing, pipelineProgress, retryFailed } from "@/server/services/pipeline";

export const dynamic = "force-dynamic";

export const GET = handle(() => ok(pipelineProgress()));

/** Re-queues all failed emails and (re)starts processing of anything pending. */
export const POST = handle(() => {
  const requeued = retryFailed();
  void kickProcessing();
  return ok({ requeued, progress: pipelineProgress() });
});
