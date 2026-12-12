import { handle, ok } from "@/server/http";
import { listIncidents } from "@/server/services/queries";

export const dynamic = "force-dynamic";

export const GET = handle(() => ok(listIncidents()));
