import { handle, ok } from "@/server/http";
import { kickProcessing } from "@/server/services/pipeline";
import { loadSampleInbox } from "@/server/services/sample";

export const dynamic = "force-dynamic";

export const POST = handle(() => {
  const summary = loadSampleInbox();
  if (summary.accepted) void kickProcessing();
  return ok(summary);
});
