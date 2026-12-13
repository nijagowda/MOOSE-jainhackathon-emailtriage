[ResolveIQ](../README.md) / MCP

# Connect a support assistant over MCP

ResolveIQ exposes 13 tools over the Model Context Protocol. Use a client that supports Streamable HTTP and bearer authentication. The assistant can read ticket content, so start in a private workspace with synthetic data.

## First connection

1. In **Settings → Connect an AI agent**, create a named key. Choose Support or Operations and start with read-only access.
2. Set the client endpoint to `http://localhost:3000/api/mcp` for local development or `https://YOUR-HOST/api/mcp` for your own deployment.
3. Store the key in the client's secret manager and configure the HTTP header `Authorization: Bearer <your-key>`. Keep the actual key out of chats, issues and tracked client configuration.
4. Ask the assistant to “Call get_overview and report my team, whether I can act, and how many tickets are open. Do not change anything.”

The response includes `you_are.team`, `you_are.can_act` and `open_tickets`. For a read-only key, confirm that `can_act` is false. If authentication fails, check that the key was created on this deployment and has not been revoked.

## Tool reference

| Access | Task | Tools |
| --- | --- | --- |
| Read | Review workload and pending decisions | `get_overview`, `list_needs_you` |
| Read | Find a ticket and inspect its history | `list_tickets`, `get_ticket` |
| Read | Check orders, help articles and shared outages | `lookup_order`, `search_help_articles`, `list_incidents` |
| Can act | Decide a pending item or reverse an eligible action | `approve_action`, `decline_action`, `undo_action` |
| Can act | Reply, move tickets or import messages | `send_reply`, `set_ticket_status`, `add_emails` |

## Before granting write access

- Each key belongs to one company and team. Give each integration its own name for activity tracking. Revoke any exposed key and replace it in the client.
- A Support key cannot move or reply to tickets assigned to Operations. Actions flagged for prompt injection cannot be approved through the agent.
- Declining an item can also close its ticket. Undo applies only to supported completed actions. It cannot recall a sent reply.
- The prototype records replies in an outbox and simulates refunds. Use Suggest mode to inspect a decision before enabling automation.

See the [HTTP endpoint](../src/app/api/mcp/route.ts) and [tool implementations](../src/server/mcp/server.ts) for request handling and checks.
