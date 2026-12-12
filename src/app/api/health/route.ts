import { handle, ok } from "@/server/http";
import { checkProvider, configuredProviders } from "@/server/ai/providers";
import { aiStatus } from "@/server/services/pipeline";
import { storageIsTemporary } from "@/server/hosting";

export const dynamic = "force-dynamic";

/** Live connectivity check for each configured AI provider (never exposes keys). */
export const GET = handle(async () => {
  const providers = configuredProviders();
  const checks = await Promise.all(providers.map(async (p) => ({ provider: p, ...(await checkProvider(p)) })));
  return ok({ ...aiStatus(), checks, storage: storageIsTemporary() ? "temporary" : "persistent" });
});
