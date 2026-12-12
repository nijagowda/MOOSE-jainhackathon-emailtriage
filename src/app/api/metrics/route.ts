import { handle, ok } from "@/server/http";
import { pipelineProgress, aiStatus } from "@/server/services/pipeline";
import { getMetrics, listIncidents } from "@/server/services/queries";

export const dynamic = "force-dynamic";

export const GET = handle(() => ok({ ...getMetrics(), incidents: listIncidents().filter((i) => i.status === "open").slice(0, 5), progress: pipelineProgress(), aiMode: aiStatus().mode }));
