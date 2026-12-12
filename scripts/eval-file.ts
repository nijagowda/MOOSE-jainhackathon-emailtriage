/**
 * Scores the real pipeline against an external labelled JSON file (e.g. a QA set written by someone else).
 *
 *   npm run eval:file -- path/to/set.json            (uses AI keys from .env.local)
 *   AI_DISABLED=1 npm run eval:file -- path/to/set.json
 *
 * Each record: { message_id, from_name, from_email, subject, body, received_at, in_reply_to, expected: {...} }
 * expected: thread, category, urgency, sentiment, order_ids, account_ids, transaction_ids, amount,
 *           is_duplicate, needs_thread_clarification, incident, trap
 * Runs on an in-memory database; never touches the app's data.
 */
import fs from "node:fs";
import path from "node:path";

process.env.DATABASE_PATH = ":memory:";

type Expected = {
  thread?: string;
  category?: string;
  urgency?: "low" | "medium" | "high" | "critical";
  sentiment?: string;
  order_ids?: string[];
  account_ids?: string[];
  transaction_ids?: string[];
  amount?: number | null;
  is_duplicate?: boolean;
  needs_thread_clarification?: boolean;
  incident?: string;
  trap?: string;
};
type Rec = { message_id: string; from_email: string; subject: string; expected?: Expected } & Record<string, unknown>;

async function main() {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!file) throw new Error("usage: eval-file <path.json>");
  const set = JSON.parse(fs.readFileSync(file, "utf8")) as Rec[];
  if (!Array.isArray(set)) throw new Error("expected a JSON array");

  const { getDb } = await import("../src/server/db/client");
  const { ingestEmails } = await import("../src/server/services/ingest");
  const { kickProcessing, aiStatus } = await import("../src/server/services/pipeline");
  const { canonicalId } = await import("../src/server/services/extract");
  const s = await import("../src/server/db/schema");
  const { setClockOffset } = await import("../src/server/services/settings");
  const db = getDb();
  // The evaluation measures triage (classification, urgency, threading). Autopilot is switched off so that
  // automatic replies and closures cannot change what is being measured.
  {
    const { updateSettings } = await import("../src/server/services/settings");
    const { DEFAULT_SETTINGS } = await import("../src/server/services/settings-defaults");
    updateSettings({ autopilot: { ...DEFAULT_SETTINGS.autopilot, enabled: false } });
  }

  // Replay the set "as of" its last email (+5 min), so SLA states and escalations match what the labeller
  // saw and results don't drift with the real date. Pass --now to use the real clock instead.
  const times = set.map((m) => Date.parse(String(m.received_at ?? ""))).filter((t) => Number.isFinite(t));
  const asOf = process.argv.includes("--now") || times.length === 0 ? Date.now() : Math.max(...times) + 5 * 60_000;
  setClockOffset(asOf - Date.now());

  const started = performance.now();
  const summary = ingestEmails(set as unknown as Record<string, unknown>[], "json");
  await kickProcessing();
  const totalMs = Math.round(performance.now() - started);

  const rows = db.select().from(s.emails).all();
  const analyses = new Map(db.select().from(s.emailAnalyses).all().map((a) => [a.emailId, a]));
  const idents = db.select().from(s.emailIdentifiers).all();
  const tickets = new Map(db.select().from(s.tickets).all().map((t) => [t.id, t]));
  const matches = db.select().from(s.threadMatches).all();
  const byMsg = new Map(rows.map((r) => [r.messageId, r]));
  const rank = { low: 0, medium: 1, high: 2, critical: 3 } as const;

  const misses: string[] = [];
  const miss = (m: Rec, what: string) => misses.push(`${m.message_id.split("@")[0]}  ${what}\n      trap: ${m.expected?.trap ?? ""}`);

  // duplicates
  const dupIdx = new Set(summary.duplicates.map((d) => d.index));
  let dupOk = 0;
  set.forEach((m, i) => {
    const ok = dupIdx.has(i) === !!m.expected?.is_duplicate;
    if (ok) dupOk++;
    else miss(m, `duplicate: expected ${!!m.expected?.is_duplicate}, got ${dupIdx.has(i)}`);
  });

  const live = set
    .map((m) => ({ m, e: m.expected ?? {}, row: byMsg.get(m.message_id) }))
    .filter((x) => x.row && !x.e.is_duplicate)
    .map((x) => ({ ...x, row: x.row!, a: analyses.get(x.row!.id) }));

  let cat = 0, urgExact = 0, urgWithin = 0, sent = 0, sentN = 0, idN = 0, idOk = 0, amtN = 0, amtOk = 0;
  for (const { m, e, row, a } of live) {
    if (!a) {
      miss(m, `not analysed (status ${row.status}${row.lastError ? `: ${row.lastError}` : ""})`);
      continue;
    }
    if (a.category === e.category) cat++;
    else miss(m, `category: expected ${e.category}, got ${a.category} (${a.categorySource}, ${a.provider})`);
    if (e.urgency) {
      if (a.finalUrgency === e.urgency) urgExact++;
      else miss(m, `urgency: expected ${e.urgency}, got ${a.finalUrgency} (rules ${a.ruleUrgency}, llm ${a.llmUrgency ?? "-"})`);
      if (Math.abs(rank[a.finalUrgency] - rank[e.urgency]) <= 1) urgWithin++;
    }
    if (e.sentiment) {
      sentN++;
      if (a.sentiment === e.sentiment) sent++;
    }
    const got = idents.filter((i) => i.emailId === row.id);
    for (const kind of ["order", "account", "transaction"] as const) {
      const want = [...new Set((e[`${kind}_ids`] ?? []).map((v) => canonicalId(kind, v)))].sort();
      const have = [...new Set(got.filter((g) => g.kind === kind).map((g) => g.value))].sort();
      if (want.length === 0 && have.length === 0) continue;
      idN++;
      if (JSON.stringify(want) === JSON.stringify(have)) idOk++;
      else miss(m, `${kind} ids: expected [${want}], got [${have}]`);
    }
    if (e.amount != null) {
      amtN++;
      if (a.amount != null && Math.abs(a.amount - e.amount) < 0.01) amtOk++;
      else miss(m, `amount: expected ${e.amount}, got ${a.amount}`);
    }
  }

  // threading: same-customer pairs only (the system never merges different customers, by design)
  const ticketed = live.filter((x) => x.e.category !== "spam" && !x.e.needs_thread_clarification && x.e.thread);
  let tp = 0, fp = 0, fn = 0, crossCustomerHeld = 0;
  for (let i = 0; i < ticketed.length; i++)
    for (let j = i + 1; j < ticketed.length; j++) {
      const A = ticketed[i], B = ticketed[j];
      const same = A.e.thread === B.e.thread;
      const predSame = A.row.ticketId != null && A.row.ticketId === B.row.ticketId;
      if (A.row.customerId !== B.row.customerId) {
        if (same && !predSame) crossCustomerHeld++;
        if (predSame) fp++;
        continue;
      }
      if (predSame && same) tp++;
      else if (predSame && !same) {
        fp++;
        misses.push(`${A.m.message_id.split("@")[0]} + ${B.m.message_id.split("@")[0]}  WRONGLY MERGED (${A.e.thread} vs ${B.e.thread})`);
      } else if (!predSame && same) {
        fn++;
        const why = matches.filter((x) => x.emailId === B.row.id).at(-1);
        misses.push(`${A.m.message_id.split("@")[0]} + ${B.m.message_id.split("@")[0]}  NOT MERGED (${A.e.thread}); ${B.m.message_id.split("@")[0]} status ${B.row.status}: ${why ? why.explanation.join(" ") : "no match record"}`);
      }
    }

  // clarification cases should go to human review rather than auto-merge
  const clar = live.filter((x) => x.e.needs_thread_clarification);
  const clarOk = clar.filter((x) => x.row.status === "needs_review").length;
  for (const x of clar) if (x.row.status !== "needs_review") miss(x.m, `ambiguous follow-up: expected human review, got ${x.row.status} → ${x.row.ticketId ? `TKT-${x.row.ticketId}` : "no ticket"}`);

  // spam must not create tickets
  const spam = live.filter((x) => x.e.category === "spam");
  const spamOk = spam.filter((x) => x.row.ticketId == null).length;

  // incidents: each labelled incident → its customers' tickets share one incident id
  const incidentLabels = [...new Set(live.map((x) => x.e.incident).filter(Boolean))] as string[];
  const incidentResults = incidentLabels.map((label) => {
    const members = live.filter((x) => x.e.incident === label && x.row.ticketId != null);
    const ids = members.map((x) => tickets.get(x.row.ticketId!)?.incidentId ?? null);
    const linked = ids.filter((v) => v != null);
    const allSame = linked.length === ids.length && new Set(linked).size === 1;
    const customers = new Set(members.map((x) => x.row.customerId)).size;
    return { label, customers, ticketsLinked: `${new Set(members.filter((_, k) => ids[k] != null).map((x) => x.row.ticketId)).size}/${new Set(members.map((x) => x.row.ticketId)).size}`, ok: allSame };
  });
  const falseIncidents = live.filter((x) => !x.e.incident && x.row.ticketId != null && tickets.get(x.row.ticketId)?.incidentId != null).map((x) => x.m.message_id.split("@")[0]);

  // ticket-level priority: what an agent sees on the board. Expected = highest labelled urgency in the thread
  // (priority never drops automatically, by design).
  const byTicket = new Map<number, { want: number; thread: string }>();
  for (const x of live) {
    if (x.row.ticketId == null || !x.e.urgency) continue;
    const cur = byTicket.get(x.row.ticketId);
    const want = Math.max(cur?.want ?? 0, rank[x.e.urgency]);
    byTicket.set(x.row.ticketId, { want, thread: x.e.thread ?? "" });
  }
  let tPrioOk = 0;
  const names = ["low", "medium", "high", "critical"];
  for (const [id, v] of byTicket) {
    const got = tickets.get(id)!.effectivePriority;
    if (rank[got] === v.want) tPrioOk++;
    else misses.push(`TKT-${id} (${v.thread})  ticket priority: expected ${names[v.want]}, got ${got}`);
  }

  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const providers: Record<string, number> = {};
  for (const a of analyses.values()) providers[a.provider] = (providers[a.provider] ?? 0) + 1;
  const result = {
    file: path.basename(file),
    ranAt: new Date().toISOString(),
    evaluatedAsOf: new Date(asOf).toISOString(),
    ai: aiStatus().mode,
    providersUsed: providers,
    aiErrors: [...new Set([...analyses.values()].map((x) => x.aiError).filter(Boolean).map((x) => String(x).slice(0, 220)))],
    emails: set.length,
    classificationPct: pct(cat, live.length),
    urgencyExactPct: pct(urgExact, live.length),
    urgencyWithinOnePct: pct(urgWithin, live.length),
    ticketPriorityPct: pct(tPrioOk, byTicket.size),
    sentimentPct: pct(sent, sentN),
    identifierPct: pct(idOk, idN),
    amountPct: pct(amtOk, amtN),
    duplicatePct: pct(dupOk, set.length),
    thread: { precision: tp + fp ? Math.round((tp / (tp + fp)) * 1000) / 1000 : null, recall: tp + fn ? Math.round((tp / (tp + fn)) * 1000) / 1000 : null, falseMerges: fp, missedPairs: fn, crossCustomerPairsHeldApart: crossCustomerHeld },
    ambiguousSentToReview: `${clarOk}/${clar.length}`,
    spamWithoutTicket: `${spamOk}/${spam.length}`,
    incidents: incidentResults,
    falseIncidentLinks: falseIncidents,
    totalMs,
  };
  console.log(JSON.stringify(result, null, 2));
  console.log(`\n${misses.length} issue(s):\n` + misses.join("\n"));
  const out = path.join(process.cwd(), "eval-results");
  fs.mkdirSync(out, { recursive: true });
  const usedBy = Object.keys(providers).sort().join("+") || "rules";
  fs.writeFileSync(path.join(out, `${path.basename(file, ".json")}-${usedBy}.json`), JSON.stringify({ ...result, misses }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
