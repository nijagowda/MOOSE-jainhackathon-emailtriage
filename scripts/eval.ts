/**
 * Offline evaluation. Runs the real pipeline on a labeled set in a fresh in-memory database and
 * reports measured metrics. Usage:  npm run eval            (held-out set)
 *                                   npm run eval -- --dev   (development set)
 * Whatever AI keys are in the environment are used; with none, this measures the rules engine.
 */
import fs from "node:fs";
import path from "node:path";

process.env.DATABASE_PATH = ":memory:";

async function main() {
  const which = process.argv.includes("--dev") ? "dev" : process.argv.includes("--v2") ? "heldout-v2" : "heldout";
  const { DEV_SET } = await import("../src/server/data/dev-set");
  const { HELDOUT_SET } = await import("../src/server/data/heldout-set");
  const { HELDOUT_V2_SET } = await import("../src/server/data/heldout-v2-set");
  const { getDb } = await import("../src/server/db/client");
  const { ingestEmails } = await import("../src/server/services/ingest");
  const { toInbound } = await import("../src/server/services/sample");
  const { kickProcessing } = await import("../src/server/services/pipeline");
  const { aiStatus } = await import("../src/server/services/pipeline");
  const schema = await import("../src/server/db/schema");

  const set = which === "dev" ? DEV_SET : which === "heldout-v2" ? HELDOUT_V2_SET : HELDOUT_SET;
  const db = getDb();
  // The evaluation measures triage (classification, urgency, threading). Autopilot is switched off so that
  // automatic replies and closures cannot change what is being measured.
  {
    const { updateSettings } = await import("../src/server/services/settings");
    const { DEFAULT_SETTINGS } = await import("../src/server/services/settings-defaults");
    updateSettings({ autopilot: { ...DEFAULT_SETTINGS.autopilot, enabled: false } });
  }
  const started = performance.now();
  const summary = ingestEmails(toInbound(set, Date.now()), "json");
  await kickProcessing();
  const totalMs = performance.now() - started;

  const rows = db.select().from(schema.emails).all();
  const analyses = db.select().from(schema.emailAnalyses).all();
  const idents = db.select().from(schema.emailIdentifiers).all();
  const byMsg = new Map(rows.map((r) => [r.messageId, r]));

  // ---- duplicate detection ----
  const dupIdx = new Set(summary.duplicates.map((d) => d.index));
  let dupCorrect = 0;
  set.forEach((m, i) => {
    const predicted = dupIdx.has(i);
    const actual = !!m.label.duplicate_of;
    if (predicted === actual) dupCorrect++;
  });

  // ---- classification ----
  const cats = ["bug_report", "refund_request", "general_inquiry", "spam"] as const;
  const evalRows = set.filter((m) => !m.label.duplicate_of).map((m) => ({ m, row: byMsg.get(m.message_id)! })).filter((x) => x.row);
  const pairs = evalRows.map(({ m, row }) => ({ m, row, a: analyses.find((a) => a.emailId === row.id)! })).filter((x) => x.a);
  const correct = pairs.filter((p) => p.a.category === p.m.label.category).length;
  const f1s = cats.map((c) => {
    const tp = pairs.filter((p) => p.a.category === c && p.m.label.category === c).length;
    const fp = pairs.filter((p) => p.a.category === c && p.m.label.category !== c).length;
    const fn = pairs.filter((p) => p.a.category !== c && p.m.label.category === c).length;
    const prec = tp + fp ? tp / (tp + fp) : 0;
    const rec = tp + fn ? tp / (tp + fn) : 0;
    return { c, prec, rec, f1: prec + rec ? (2 * prec * rec) / (prec + rec) : 0, support: tp + fn };
  });
  const confusion = cats.map((actual) => cats.map((pred) => pairs.filter((p) => p.m.label.category === actual && p.a.category === pred).length));

  // ---- urgency ----
  const rank = { low: 0, medium: 1, high: 2, critical: 3 } as const;
  const urgExact = pairs.filter((p) => p.a.finalUrgency === p.m.label.urgency).length;
  const urgWithin1 = pairs.filter((p) => Math.abs(rank[p.a.finalUrgency] - rank[p.m.label.urgency]) <= 1).length;

  // ---- extraction (ids + amount), only on emails with labeled values ----
  let idTotal = 0,
    idCorrect = 0,
    amtTotal = 0,
    amtCorrect = 0;
  for (const p of pairs) {
    const got = idents.filter((i) => i.emailId === p.row.id);
    for (const kind of ["order", "account", "transaction"] as const) {
      const expected = (p.m.label[`${kind}_ids` as const] ?? []).slice().sort();
      if (expected.length === 0 && !got.some((g) => g.kind === kind)) continue;
      idTotal++;
      const actual = got.filter((g) => g.kind === kind).map((g) => g.value).sort();
      if (JSON.stringify(actual) === JSON.stringify(expected)) idCorrect++;
    }
    if (p.m.label.amount != null) {
      amtTotal++;
      if (p.a.amount != null && Math.abs(p.a.amount - p.m.label.amount) < 0.01) amtCorrect++;
    }
  }

  // ---- threading: pairwise precision / recall over non-spam, non-duplicate emails ----
  const threaded = pairs.filter((p) => p.m.label.thread);
  let tp = 0,
    fp = 0,
    fn = 0;
  for (let i = 0; i < threaded.length; i++)
    for (let j = i + 1; j < threaded.length; j++) {
      const same = threaded[i].m.label.thread === threaded[j].m.label.thread;
      const ti = threaded[i].row.ticketId,
        tj = threaded[j].row.ticketId;
      const predSame = ti != null && ti === tj;
      if (predSame && same) tp++;
      else if (predSame && !same) fp++;
      else if (!predSame && same) fn++;
    }
  const reviewCount = rows.filter((r) => r.status === "needs_review").length;
  const latencies = analyses.map((a) => a.latencyMs).filter((x): x is number => x != null);
  const providerCounts = analyses.reduce<Record<string, number>>((acc, a) => ((acc[a.provider] = (acc[a.provider] ?? 0) + 1), acc), {});

  const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null);
  const result = {
    dataset: which,
    ranAt: new Date().toISOString(),
    ai: aiStatus(),
    providersUsed: providerCounts,
    aiErrors: [...new Set(analyses.map((a) => a.aiError).filter(Boolean).map((e) => String(e).slice(0, 300)))],
    emails: set.length,
    classification: { accuracyPct: pct(correct, pairs.length), macroF1: Math.round((f1s.reduce((s, x) => s + x.f1, 0) / f1s.length) * 1000) / 1000, perClass: f1s, confusion: { labels: cats, rowsActual_colsPredicted: confusion }, n: pairs.length },
    urgency: { exactPct: pct(urgExact, pairs.length), withinOneLevelPct: pct(urgWithin1, pairs.length) },
    extraction: { identifierAccuracyPct: pct(idCorrect, idTotal), identifierChecks: idTotal, amountAccuracyPct: pct(amtCorrect, amtTotal), amountChecks: amtTotal },
    threading: { pairwisePrecision: tp + fp ? Math.round((tp / (tp + fp)) * 1000) / 1000 : null, pairwiseRecall: tp + fn ? Math.round((tp / (tp + fn)) * 1000) / 1000 : null, truePairs: tp, falseMergePairs: fp, missedPairs: fn, sentToHumanReview: reviewCount },
    duplicates: { accuracyPct: pct(dupCorrect, set.length), suppressed: summary.duplicates.length, labeled: set.filter((m) => m.label.duplicate_of).length },
    performance: { totalProcessingMs: Math.round(totalMs), avgInferenceLatencyMs: latencies.length ? Math.round(latencies.reduce((s, x) => s + x, 0) / latencies.length) : null },
    misclassified: pairs.filter((p) => p.a.category !== p.m.label.category).map((p) => ({ id: p.m.message_id, subject: p.m.subject, expected: p.m.label.category, got: p.a.category, source: p.a.categorySource })),
    urgencyMisses: pairs.filter((p) => p.a.finalUrgency !== p.m.label.urgency).map((p) => ({ id: p.m.message_id, subject: p.m.subject, expected: p.m.label.urgency, got: p.a.finalUrgency })),
  };

  const outDir = path.join(process.cwd(), "eval-results");
  fs.mkdirSync(outDir, { recursive: true });
  const usedBy = Object.keys(result.providersUsed).sort().join("+") || "rules";
  const file = path.join(outDir, `${result.dataset}-${usedBy}.json`);
  fs.writeFileSync(file, JSON.stringify(result, null, 2));
  const { misclassified, urgencyMisses, ...headline } = result;
  console.log(JSON.stringify(headline, (k, v) => (k === "perClass" || k === "confusion" ? undefined : v), 2));
  console.log(`misclassified: ${misclassified.length}, urgency misses: ${urgencyMisses.length}`);
  console.log(`full report → ${file}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
