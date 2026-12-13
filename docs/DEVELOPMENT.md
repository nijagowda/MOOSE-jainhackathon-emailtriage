[ResolveIQ](../README.md) / Development

# Development and deployment

Use Node.js 24, npm and the committed lockfile. The app uses native SQLite bindings and needs a Node.js runtime. Run the [quick start](../README.md#run-locally) first.

## Configuration

The local rules engine works with no configuration. For optional services, copy [the environment template](../.env.example) to `.env.local` if that file does not already exist. Restart the dev server after editing it.

| Variable | Purpose |
| --- | --- |
| `AI_DISABLED` | Set to `1` for rules-only analysis even with provider keys present. |
| `GEMINI_API_KEY`, `GROQ_API_KEY` | Optional inference providers. Email content may leave your deployment when providers are enabled. |
| `GEMINI_CLASSIFY_MODEL`, `GEMINI_REASONING_MODEL`, `GEMINI_EMBED_MODEL`, `GROQ_MODEL` | Model overrides. Choose models available to your account and check them in Settings. |
| `DATABASE_PATH`, `AUTH_DATABASE_PATH` | Local demo and authentication file paths. Defaults are `data/triage.db` and `data/auth.db`. Company files live in a sibling `tenants/` directory. |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Set together for snapshot storage. Leave both unset for local SQLite. |

Keep credentials server-side. Never commit local env files, database files, session cookies or customer messages. Use synthetic data in shared environments.

## Evaluation

Run from the repository root with Turso variables unset. Use a separate local configuration for evaluation because the AI and file scripts can load `.env.local`.

```sh
npm test
AI_DISABLED=1 npm run eval -- --v2
AI_DISABLED=1 npm run eval:file -- test-data/showcase-set.json
```

The evaluation uses an in-memory database. Check `eval-results/` for reports and the provider actually used. To compare with configured providers, set `AI_DISABLED=0` and run `npm run eval:ai -- --v2`. These requests use provider quota. [Earlier results](EVALUATION.md) give context for comparisons.

| File | Use |
| --- | --- |
| [showcase-upload.json](../test-data/showcase-upload.json) | Inbox upload without expected labels |
| [showcase-set.json](../test-data/showcase-set.json) | The same examples with expected results for evaluation |
| [judge-sim-upload.json](../test-data/judge-sim-upload.json) | A second inbox for testing unfamiliar sequences |

For current timestamps, run `python3 test-data/make-showcase-set.py`. This overwrites both showcase JSON files. Run it in a disposable checkout if you want to preserve your originals.

## Deploy to Vercel

1. Import your own copy of the repository as a Next.js project. Keep the repository root as the build root.
2. For durable demo storage, create a dedicated Turso database. In Vercel, set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` for Production. The token needs permission to create the snapshot table and read and write rows. Use separate storage for previews.
3. Leave local SQLite path overrides unset. Add optional AI keys only if your deployment should use them. Deploy again after changing variables.
4. Sign in, then visit `/api/health` in the same browser. Check `data.storage` for `persistent`. This route also tests configured AI providers. The storage label reflects configuration, so verify persistence separately.
5. In a private test workspace, create a synthetic ticket with a unique subject. After a redeploy, sign in again and check that the ticket is still present.

Without Turso, the default Vercel files under `/tmp` can disappear or differ across instances. Enabling Turso starts using the remote snapshots. It does not import existing local files or temporary Vercel data.

**Scale limits.** The app reads compressed SQLite snapshots and saves changed snapshots as whole rows in `resolveiq_snapshots`. This works best for small demos. Larger workspaces increase transfer costs and concurrent writers can conflict. Plan a row-level database design and background workers before high-volume use.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| SQLite native binding fails | Check `node -v` and rerun `npm ci` with Node 24 on the target machine. |
| A sample upload adds no messages | Previously imported messages may be duplicates. Use a fresh private workspace. |
| App stays in rules-only mode | Check `AI_DISABLED`, provider credentials and model access. Restart or redeploy after changes. |
| Incomplete Turso configuration | Supply both Turso variables in the same environment or remove both. |
| Workspace changed, HTTP 409 | Refresh and inspect the latest state before retrying an action. |
