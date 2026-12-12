import { handle, ok } from "@/server/http";
import { resetData } from "@/server/services/sample";

export const dynamic = "force-dynamic";

/** Clears all emails/tickets (keeps settings & SLA policies). Used to restart the demo. */
export const POST = handle(() => {
  resetData();
  return ok({ reset: true });
});
