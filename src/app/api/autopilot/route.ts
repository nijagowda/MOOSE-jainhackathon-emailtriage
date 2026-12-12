import { lastAgentActivity } from "@/server/auth/store";
import { handle, ok } from "@/server/http";
import { currentCompanyId } from "@/server/tenant";
import { getAutopilotOverview } from "@/server/services/autopilot";
import { pipelineProgress } from "@/server/services/pipeline";
import { streamStatus } from "@/server/services/stream";

export const dynamic = "force-dynamic";

/** Mission Control: what autopilot did, what is waiting for a person, and the automation rate. */
export const GET = handle(() => ok({ ...getAutopilotOverview(), stream: streamStatus(), progress: pipelineProgress(), agent: lastAgentActivity(currentCompanyId() ?? "") }));
