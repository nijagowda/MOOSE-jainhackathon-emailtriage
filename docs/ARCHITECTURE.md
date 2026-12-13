[ResolveIQ](../README.md) / Architecture

# From customer email to resolution

A message is one delivery. A ticket tracks one customer's issue. An incident links tickets from multiple customers when the evidence points to a shared technical problem.

```mermaid
flowchart TD
  A[Paste, upload or sample] --> B{Duplicate?}
  B -->|Yes| C[Suppress repeat]
  B -->|No| D[Analyse intent, urgency and identifiers]
  D --> E{Spam?}
  E -->|Yes| F[Filter or review]
  E -->|No| G{Thread match}
  G -->|Confident| H[Update ticket]
  G -->|Ambiguous| I[Human review]
  G -->|Unrelated| J[Create ticket]
  H --> K[Track SLA and follow-ups]
  J --> K
  K --> L[Support board]
  K -->|Shared bug| M[Operations incident]
```

## How decisions are made

| Stage | Implementation | Default behaviour |
| --- | --- | --- |
| Ingestion | [Pipeline](../src/server/services/pipeline.ts) | Normalise messages, suppress duplicate deliveries and queue analysis. |
| Analysis | [Hybrid engine](../src/server/services/hybrid.ts) · [Rules](../src/server/services/rules.ts) | Rules establish the initial urgency floor. A model can raise it by at most one level. Later SLA escalations are independent. |
| Thread matching | [Threading](../src/server/services/threading.ts) | Sender 25%, identifiers 30%, subject 15%, semantic similarity 30%. Available signals are reweighted. Conflicting identifiers or different customers block automatic merging. |
| Incident detection | [Incidents](../src/server/services/incidents.ts) | Similar bug reports from at least three customers within two hours can trigger an Operations handoff. |
| Reply drafting | [Replies](../src/server/services/replies.ts) | The model gets up to six recent customer emails, a ticket summary and known identifiers. The application retrieves context again for each draft. |

The default automatic merge threshold is 0.70. Scores from 0.50 to below 0.70 normally require review. A short “any update?” can match a sole open ticket. If several tickets are plausible, a person decides. A match score is a heuristic, not a calibrated probability.

## Resolution deadlines

The [SLA engine](../src/server/services/sla.ts) selects the shortest enabled [matching policy](../src/server/db/seed-defaults.ts). A critical bug gets four hours even though the general bug policy allows 24.

| Policy | Default resolution window |
| --- | ---: |
| Critical | 4 hours |
| High | 12 hours |
| Bug or refund | 24 hours |
| Inquiry or no matching policy | 48 hours |

Time runs continuously, including weekends. Filtered spam has no ordinary ticket deadline. Two follow-ups raise priority one level. With 25% or less of the window remaining, priority rises to at least high. An unresolved breach becomes critical. Follow-ups do not extend the original deadline.

To test this in your own workspace, open an unresolved ticket, note its deadline and advance the demo clock. Check the status on the board, then reset the clock. The offset affects the whole workspace.

## Automation boundaries

[Autopilot](../src/server/services/autopilot.ts) applies configured policies after triage. Start in Suggest mode to inspect proposed actions. Auto mode can write replies to the demo outbox or update simulated orders.

Customer content is untrusted. [Prompt formatting](../src/server/ai/prompts.ts) strips email boundary tags and limits length. The model and pattern checks can independently flag suspected instruction manipulation. A flag sets the confidence score to 0.20 and prevents automatic approval. The [MCP server](../src/server/mcp/server.ts) also blocks approval of flagged actions. These checks can miss unfamiliar attacks.

## Storage and runtime

Next.js routes run on Node.js. [Request handlers](../src/server/http.ts) select the authenticated company. Local development uses SQLite files and Drizzle migrations. In [Turso mode](../src/server/turso.ts), each request loads a compressed SQLite snapshot into memory. Changed snapshots are saved with a version check so a stale writer cannot overwrite a newer version. See [deployment guidance](DEVELOPMENT.md#deploy-to-vercel) for trade-offs.
