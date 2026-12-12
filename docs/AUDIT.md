# ResolveIQ audit — 13 Dec 2026

Full test of the website before hosting: a new 38-email test set, a fresh company account, every page at desktop and phone size, and a production build.

## 1. New test set

`test-data/judge-sim-set.json`: 38 emails with expected answers. They are written like the "unseen follow-up sequences" the brief says judges will use.
`test-data/judge-sim-upload.json` is the same emails without the answers, ready for Inbox → Upload.

| What it tests | Emails |
|---|---|
| Follow-up with a new subject and no reply header ("Still no response!!") | js-001 → 003 |
| Same person writing from a different address | js-004, 005 |
| Same customer, two unrelated issues (must stay separate) | js-006, 007 |
| Vague nudge ("Hello??") | js-008, 009 |
| "Never mind, it works now" | js-010, 011 |
| Exact re-send, and the same text with a new message id | js-012, 013 (+ duplicates) |
| Outage: 4 customers, same error, within 1 hour | js-015 → 018 |
| Same subject "Refund request", different customers | js-019, 020 |
| Angry about a font, polite about a POS outage, prompt injection, refund-policy question, phishing, Hinglish, account takeover, $1,850 refund, 47 h-old question, 7 h-old data leak | js-021 → 037 |

Run it: `npm run eval:file -- test-data/judge-sim-set.json` (add `AI_DISABLED=1` for rules only).

### Results

| Measure | With AI (Gemini) | Rules only |
|---|---|---|
| Classification | **94.4%** | 86.1% |
| Urgency exact / within one level | 86.1% / 100% | 75% / 97.2% |
| Order, account and transaction IDs | 93.8% | 87.5% |
| Amounts | 100% | 100% |
| Duplicates caught | **100%** | 100% |
| Thread merges: wrong merges / missed | **0 / 0** | 0 / 0 |
| Outage: tickets linked | **4 / 4** | 4 / 4 |
| Spam kept out of tickets | 3 / 3 | **1 / 3** |

These are first-run numbers. Nothing was tuned to this set.

## 2. Fix before judging — all 4 fixed (13 Dec)

1. **Follow-up after autopilot closes a ticket.** ✅ Fixed.
   - Before: the follow-up became a new ticket.
   - Now: if the customer has no open ticket, a follow-up ("any update?", or strongly similar content) reopens their most recently closed ticket within the 7-day reopen window. With another ticket still open, it goes there instead.
   - Code: `src/server/services/threading.ts`. Tests: `tests/pipeline.test.ts`, `tests/autopilot.test.ts`.
2. **Same person writing from a second address.** ✅ Fixed.
   - A reply (In-Reply-To/References) to a message in a ticket, from a different address, now goes to *Needs you* as "Same issue or a new one?" instead of silently starting a second ticket.
   - The reviewer can merge it into the suggested ticket. Any other customer's ticket is still refused.
   - A shared order id alone does not trigger this: a stranger quoting someone else's order keeps its own ticket and the refund check flags it.
   - Eval: ambiguous to review went from 0/1 to **1/1**, with AI and with rules only. Still 0 wrong merges.
3. **Vercel storage.** ✅ Made safe for a demo link (a persistent database would be a bigger change).
   - On Vercel, the login and sign-up pages say plainly that this is a hosted preview whose data can reset.
   - A lost session now lands on login with "Your session ended…" and an explanation, instead of a silent bounce.
   - `/api/health` reports `"storage": "temporary"`, and the README is updated.
   - The production build passes. Recommendation unchanged: present from a laptop with `npm run dev`, and share the Vercel link as a backup.
4. **Phone layout.** ✅ Fixed.
   - New phone header: logo, team switch (Operations still asks for the password), search, sign out, and a tab row that scrolls sideways.
   - Every page measured exactly 375 px wide at 375 px (Mission Control, Inbox, Board, Dashboard, Operations, Settings, ticket page, landing, login, sign-up).

## 3. Accuracy improvements (from the test set)

| Case | Got | Expected | Suggestion |
|---|---|---|---|
| "Orders page shows other customers' addresses" (js-036) | high (rules said medium) | critical | Treat privacy or data exposure wording as critical in the rules |
| "YOUR NEW FONT IS HIDEOUS" and "Typo on About page" | general inquiry | bug report (low) | Cosmetic site problems are low-urgency bugs |
| "Invoice needed" plus one "Hello??" (TKT-0004) | ticket priority critical | medium/high | Follow-up escalation and deadline escalation stack up; cap an inquiry's escalation at high |
| Prompt-injection email (js-023) | extracted ACC-99999 from the injected text | no IDs | Harmless, since nothing acts on it, but IDs from flagged text could be ignored |
| Rules-only mode | 2 of 3 spam became tickets | 0 | Add phishing ("verify your password", look-alike domains) and "guaranteed returns" patterns |
| Double charge €59.90 (js-012) | medium | high | A double charge is money taken in error, so raise it one level |

## 4. Website test

| Area | Result |
|---|---|
| Landing page, guided tour (26 steps) | ✅ |
| Create account: empty form shows 4 field errors; real sign-up opens an empty workspace | ✅ |
| Upload of the 38-email set | ✅ 36 accepted, 2 duplicates stopped (one by message id, one by content) |
| Mission Control, Inbox, Board, Dashboard, Operations, Settings, ticket page | ✅ all load and match the data |
| Switch to Operations: wrong password refused, right one works, "until" time shown | ✅ |
| Sign out, then visiting /inbox sends you to login | ✅ |
| Wrong login password shows "That email and password don't match" | ✅ |
| Correct login; new session starts as Support | ✅ |
| AI connection test (Gemini 599 ms, Groq 449 ms) | ✅ |
| MCP server: 13 tools, read-only key refused, wrong key 401 | ✅ |
| Production build | ✅ |
| Type check, 83 tests | ✅ |

Fixed during the test: the sidebar "Operations until" time caused a hydration error, because the server and browser formatted it differently. It now renders in the browser only.

## 5. Polish

- **Ticket page** (`/tickets/[id]`) still has the old dense layout. It's the only screen not yet redesigned to match the rest.
- **404 page** is the plain black Next.js default. A branded one with a "Back to Mission Control" button would look finished.
- **Login loses where you were going.** Visiting /inbox while signed out lands on /login without `?next=`, so you end up on Mission Control after logging in.
- **Guided tour on phones:** the sidebar steps (team switch, demo clock) show as a centred card because the sidebar is hidden.
- **Refunds use simulated order records.** They are labelled "(simulated)" in the app. Say this out loud in the demo, so judges know nothing real is charged or refunded.
- **Lint:** 3 older errors remain: `src/app/(app)/tickets/[id]/page.tsx:411` and `src/lib/api.ts:63,80`.

## 6. Before you deploy

- Add `GEMINI_API_KEY` and `GROQ_API_KEY` (and the optional model variables) in Vercel → Project → Settings → Environment Variables. Never upload `.env.local`.
- Don't upload `data/`, `node_modules/`, `.next/` or `test-data/*.local.md` (the last holds the local QA test password and is git-ignored).
- After deploying:
  - open `/api/health`;
  - run Settings → System → Test;
  - load the sample inbox once, to check AI quota and that data persists between refreshes.
