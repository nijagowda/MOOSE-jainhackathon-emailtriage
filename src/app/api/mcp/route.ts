import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { rateLimited } from "@/server/auth/session";
import { authenticateApiKey } from "@/server/auth/store";
import { buildMcpServer } from "@/server/mcp/server";
import { runAsTenant } from "@/server/tenant";
import { withSnapshot, WriteConflict } from "@/server/turso";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * ResolveIQ MCP endpoint (Streamable HTTP, stateless). An AI agent sends `Authorization: Bearer riq_...`;
 * the key decides the company (database), the team and whether the agent may act. Each request gets a fresh
 * server, so nothing is shared between requests or companies.
 */
function rpcError(status: number, message: string, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message }, id: null }), {
    status,
    headers: { "content-type": "application/json", ...extra },
  });
}

async function serve(req: Request): Promise<Response> {
  try {
    return await withSnapshot("auth", () => authenticated(req));
  } catch (error) {
    return error instanceof WriteConflict ? rpcError(409, error.message) : rpcError(503, "Storage unavailable");
  }
}

async function authenticated(req: Request): Promise<Response> {
  const header = req.headers.get("authorization") ?? "";
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim();
  const key = authenticateApiKey(token);
  if (!key) {
    return rpcError(401, "Missing or invalid API key. Create one in ResolveIQ: Settings → Connect an AI agent, then send it as 'Authorization: Bearer riq_...'.", {
      "www-authenticate": 'Bearer realm="resolveiq"',
    });
  }
  if (rateLimited(`mcp:${key.keyId}`, 240, 60_000)) return rpcError(429, "Too many requests for this API key. Wait a minute and try again.", { "retry-after": "60" });

  return runAsTenant(
    key.companyId,
    () => withSnapshot("workspace:" + key.companyId, async () => {
      const server = buildMcpServer(key);
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      await server.connect(transport);
      try {
        return await transport.handleRequest(req);
      } finally {
        void server.close();
      }
    }),
    key.role,
    key.name,
  );
}

export const POST = serve;
export const GET = serve;
export const DELETE = serve;
