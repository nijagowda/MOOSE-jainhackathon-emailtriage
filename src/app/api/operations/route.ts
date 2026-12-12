import { handle, ok } from "@/server/http";
import { listOperations } from "@/server/services/operations";

export const dynamic = "force-dynamic";

/** Bugs handed to the Operations team, their customer tickets, and the recent-updates timeline. */
export const GET = handle(() => ok(listOperations()));
