import { handle, ok } from "@/server/http";
import { listTickets } from "@/server/services/queries";

export const dynamic = "force-dynamic";

export const GET = handle(() => ok(listTickets()));
