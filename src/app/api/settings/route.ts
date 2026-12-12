import { handle, ok, readJson } from "@/server/http";
import { SettingsSchema } from "@/server/services/settings-defaults";
import { getSettings, updateSettings } from "@/server/services/settings";
import { aiStatus } from "@/server/services/pipeline";
import { listPolicies } from "@/server/services/queries";

export const dynamic = "force-dynamic";

export const GET = handle(() => ok({ settings: getSettings(), policies: listPolicies(), ai: aiStatus() }));

export const PUT = handle(async (req: Request) => {
  const patch = SettingsSchema.partial().parse(await readJson(req));
  return ok(updateSettings(patch));
});
