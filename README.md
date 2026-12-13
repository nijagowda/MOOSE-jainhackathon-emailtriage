<p align="center">
  <img src="public/brand/ResolveIQ-logo-transparent.png" width="360" alt="ResolveIQ">
</p>

# ResolveIQ · AI email triage for customer support

ResolveIQ turns a crowded support inbox into a prioritised ticket board. It connects follow-ups to the right complaint, flags approaching deadlines and groups reports of the same outage while keeping each customer's conversation separate.

**[Try the live demo](https://resolveiq-psi.vercel.app)** · [Run locally](#run-locally) · [How it works](docs/ARCHITECTURE.md) · [Connect an AI agent](docs/MCP.md) · [Deploy](docs/DEVELOPMENT.md#deploy-to-vercel)

> **Demo privacy** — The public demo workspace is shared. Use fictional data only. Replies go to a simulated outbox, and refunds affect simulated orders. Use a private local workspace for experiments that change settings or clear data.

## Try it in two minutes

Open the [demo login](https://resolveiq-psi.vercel.app/login) and choose the demo workspace. If the inbox is empty, use **Inbox → Load sample inbox**. For a repeatable walkthrough, start with an empty local workspace.

| Find this example | What to look for |
| --- | --- |
| Search for `ORD-58213` | Open the double-charge ticket. A follow-up titled “Still waiting for my money!!” belongs to the same conversation even though its subject changed. |
| Compare `ORD-70001` and `ORD-70002` | Two refund requests have the same subject and sender. Different order numbers keep them separate. |
| Open **Operations** | Look for reports of a checkout failure. The team can investigate one incident while each customer keeps their own ticket. |
| Open **Mission Control** | Inspect the reason behind an automated decision and see which items are waiting for a person. |

## Run locally

Use Node.js 24 and npm. The default setup needs no cloud database or AI key.

```sh
git clone https://github.com/nijagowda/resolveiq.git
cd resolveiq
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). ResolveIQ initialises SQLite automatically. To try your own synthetic inbox, upload [the 56-email showcase](test-data/showcase-upload.json) as JSON. Its dates are fixed. [Regenerate the examples](docs/DEVELOPMENT.md#evaluation) for a live deadline demo.

## What happens to a support email?

1. **Ingest and deduplicate.** Paste an email, upload CSV or JSON, or use the sample inbox. Message IDs and content hashes catch repeat deliveries.
2. **Classify and prioritise.** Separate bugs, refunds, inquiries and spam. Extract identifiers and amounts. Evaluate business impact separately from customer sentiment.
3. **Match the conversation.** Compare the sender, identifiers, subject and message content. Send close calls to a human reviewer.
4. **Track resolution.** Follow tickets on the Kanban board, see why priority changed and escalate approaching SLA breaches.
5. **Choose how much to automate.** Set Autopilot to Off, Suggest or Auto. Connect an external assistant through 13 Model Context Protocol (MCP) tools.

## Choose a setup

| Goal | Configuration |
| --- | --- |
| Explore offline after installation | Built-in TypeScript rules and local SQLite. Set `AI_DISABLED=1` to force rules-only processing. |
| Try AI-assisted triage | Add Gemini or Groq keys to `.env.local`. When both are configured, Gemini is tried first, followed by Groq and then rules. |
| Host a small shared demo | Deploy on Vercel with Turso for persistent workspace and session snapshots. |
| Inspect the queue from an AI assistant | Start with a read-only MCP key scoped to a single company and team. |

## Project guide

- [Architecture and decision rules](docs/ARCHITECTURE.md) — threading, escalation, incident detection and safety checks.
- [Development and deployment](docs/DEVELOPMENT.md) — configuration, tests, evaluation, Turso and troubleshooting.
- [MCP integration](docs/MCP.md) — client setup, permissions and all 13 tools.
- [Historical evaluation results](docs/EVALUATION.md) — small synthetic benchmarks and their limitations.
- [Contributing](CONTRIBUTING.md) — report a reproducible issue or propose a change.

Built by **Team MOOSE** for HackIgnite PS01 with Next.js, React, TypeScript, Tailwind CSS, Drizzle ORM and SQLite.
