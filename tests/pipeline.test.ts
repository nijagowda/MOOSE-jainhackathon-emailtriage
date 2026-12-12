import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { closeDb, getDb } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { ingestEmails, parseCsv, parseJsonUpload, parseRawEmail } from "@/server/services/ingest";
import { kickProcessing, resolveReview, retryFailed } from "@/server/services/pipeline";
import { escalationSweep } from "@/server/services/sla";
import { getSettings, updateSettings } from "@/server/services/settings";
import { changeStatus } from "@/server/services/tickets";
import { ago, emailBySubject, freshDb, ingestAndProcess, ticketOf } from "./helpers";

const H = 3_600_000;

beforeEach(() => {
  freshDb();
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.GEMINI_API_KEY;
});

describe("ingestion & validation", () => {
  it("rejects invalid records with per-row errors and keeps valid ones", () => {
    const r = ingestEmails(
      [
        { from_email: "not-an-email", subject: "x", body: "hello" },
        { from_email: "ok@example.com", subject: "x", body: "" },
        { from_email: "ok@example.com", subject: "Hi", body: "valid body", received_at: "not a date" },
        { from_email: "ok@example.com", subject: "Hi", body: "valid body" },
      ],
      "json",
    );
    expect(r.accepted).toBe(1);
    expect(r.invalid.map((i) => i.index)).toEqual([0, 1, 2]);
  });
  it("parses raw pasted emails, CSV and JSON (malformed files reported)", () => {
    const rec = parseRawEmail("From: Jane Doe <jane@x.com>\nSubject: Help\nMessage-ID: <abc@x>\n\nBody text");
    expect(rec).toMatchObject({ from_email: "jane@x.com", from_name: "Jane Doe", subject: "Help", message_id: "abc@x", body: "Body text" });
    expect(parseCsv("sender,subject,body\na@x.com,Hi,Hello").records[0]).toMatchObject({ sender: "a@x.com" });
    expect(parseJsonUpload("{not json").errors[0]).toMatch(/Invalid JSON/);
    expect(parseJsonUpload('{"foo":1}').errors[0]).toMatch(/array/);
  });
});

describe("exact duplicate detection", () => {
  it("suppresses the same Message-ID and the same content under a new Message-ID", async () => {
    const base = { message_id: "m1@x", from_email: "a@x.com", subject: "Refund please", body: "Refund order ORD-1111", received_at: ago(2) };
    const r1 = await ingestAndProcess([base]);
    const r2 = ingestEmails([base], "json");
    const r3 = ingestEmails([{ ...base, message_id: "m2@x", subject: "RE: Refund please", body: "Refund   order ORD-1111" }], "json");
    expect(r1.accepted).toBe(1);
    expect(r2.duplicates[0].matchedOn).toBe("message_id");
    expect(r3.duplicates[0].matchedOn).toBe("content_hash");
    expect(getDb().select().from(s.emails).all()).toHaveLength(1);
    expect(getDb().select().from(s.duplicateSuppressions).all()).toHaveLength(2);
    expect(getDb().select().from(s.tickets).all()).toHaveLength(1);
  });
  it("database unique constraints block duplicates even if application checks are bypassed", () => {
    ingestEmails([{ message_id: "m1@x", from_email: "a@x.com", subject: "s", body: "b" }], "json");
    const db = getDb();
    const e = db.select().from(s.emails).get()!;
    expect(() => db.insert(s.emails).values({ ...e, id: undefined }).run()).toThrow(/UNIQUE/);
  });
});

describe("thread matching", () => {
  it("merges follow-ups (reply, changed subject, contentless) into one ticket and never resets the SLA", async () => {
    await ingestAndProcess([
      { message_id: "t1@x", from_email: "priya@x.com", subject: "Charged twice for order ORD-58213", body: "I was charged twice for order ORD-58213. Please refund the duplicate.", received_at: ago(10) },
    ]);
    const before = ticketOf("Charged twice for order ORD-58213")!;
    await ingestAndProcess([
      { message_id: "t2@x", from_email: "priya@x.com", subject: "Re: Charged twice for order ORD-58213", body: "Any update?", in_reply_to: "t1@x", received_at: ago(5) },
      { message_id: "t3@x", from_email: "priya@x.com", subject: "Still waiting for my money", body: "This is my third email. I haven't received my money back.", received_at: ago(1) },
    ]);
    const after = getDb().select().from(s.tickets).where(eq(s.tickets.id, before.id)).get()!;
    expect(emailBySubject("Re: Charged twice for order ORD-58213").ticketId).toBe(before.id);
    expect(emailBySubject("Still waiting for my money").ticketId).toBe(before.id);
    expect(after.followUpCount).toBe(2);
    expect(after.slaDeadline.getTime()).toBeLessThanOrEqual(before.slaDeadline.getTime()); // never extended
    expect(after.lastActivityAt.getTime()).toBeGreaterThan(before.lastActivityAt.getTime());
    const logs = getDb().select().from(s.activityLogs).where(eq(s.activityLogs.ticketId, before.id)).all();
    expect(logs.filter((l) => l.type === "merged")).toHaveLength(2);
  });

  it("keeps a new, unrelated issue from the same customer as a separate ticket", async () => {
    await ingestAndProcess([{ from_email: "priya@x.com", subject: "App crashes on checkout", body: "The app crashes when I tap Pay now.", received_at: ago(3) }]);
    await ingestAndProcess([{ from_email: "priya@x.com", subject: "Change delivery address", body: "How do I change the default delivery address on my profile?", received_at: ago(1) }]);
    expect(ticketOf("App crashes on checkout")!.id).not.toBe(ticketOf("Change delivery address")!.id);
  });

  it("never merges conflicting order ids, even with identical subjects", async () => {
    await ingestAndProcess([{ from_email: "john@x.com", subject: "Refund request", body: "Please refund order ORD-70001, headphones broke.", received_at: ago(3) }]);
    await ingestAndProcess([{ from_email: "john@x.com", subject: "Refund request ", body: "Please refund order ORD-70002, wrong colour case.", received_at: ago(2) }]);
    const tickets = getDb().select().from(s.tickets).all();
    expect(tickets).toHaveLength(2);
    const m = getDb().select().from(s.threadMatches).all().at(-1)!;
    expect(m.blockers.join(" ")).toMatch(/conflicting_order_id/);
  });

  it("never merges different customers; similar reports are linked to an incident instead", async () => {
    const body = (n: string) => `Payment fails at checkout with 502 bad gateway error. ${n}`;
    await ingestAndProcess([
      { from_email: "a@x.com", subject: "Payment error at checkout", body: body("Tried twice."), received_at: ago(0.9) },
      { from_email: "b@y.com", subject: "Checkout payment failing", body: body("Card is fine."), received_at: ago(0.7) },
      { from_email: "c@z.com", subject: "payment page error", body: body("Two browsers."), received_at: ago(0.5) },
    ]);
    const tickets = getDb().select().from(s.tickets).all();
    expect(tickets).toHaveLength(3);
    expect(new Set(tickets.map((t) => t.incidentId)).size).toBe(1);
    expect(tickets[0].incidentId).not.toBeNull();
  });

  it("missing identifiers are not scored as mismatches (reply with no ids still merges)", async () => {
    await ingestAndProcess([{ from_email: "m@x.com", subject: "Damaged blender order ORD-60111", body: "Blender for ORD-60111 arrived cracked, refund please.", received_at: ago(5) }]);
    await ingestAndProcess([{ from_email: "m@x.com", subject: "Re: Damaged blender order ORD-60111", body: "Here are more photos of the cracked jar.", received_at: ago(4) }]);
    expect(getDb().select().from(s.tickets).all()).toHaveLength(1);
  });

  it("sends an ambiguous contentless follow-up to human review, and the review merges it", async () => {
    await ingestAndProcess([
      { from_email: "t@x.com", subject: "Bulk upload error", body: "Bulk product upload fails with Unexpected token error at row 120.", received_at: ago(5) },
      { from_email: "t@x.com", subject: "Billed twice", body: "I was billed twice for the Business plan, please refund one charge.", received_at: ago(4) },
    ]);
    await ingestAndProcess([{ from_email: "t@x.com", subject: "hello?", body: "Any update?", received_at: ago(1) }]);
    const e = emailBySubject("hello?");
    expect(e.status).toBe("needs_review");
    const target = ticketOf("Billed twice")!;
    resolveReview(e.id, { type: "merge", ticketId: target.id });
    expect(emailBySubject("hello?").ticketId).toBe(target.id);
    expect(() => resolveReview(e.id, { type: "new" })).toThrow(/not awaiting/);
  });

  it("a follow-up after the ticket was closed reopens it instead of starting a new ticket", async () => {
    await ingestAndProcess([{ from_email: "p@x.com", subject: "Refund for damaged blender ORD-55120", body: "My blender ORD-55120 arrived cracked. Please refund.", received_at: ago(6) }]);
    const first = ticketOf("Refund for damaged blender ORD-55120")!;
    changeStatus(getDb(), first.id, "resolved", Date.now() - 5 * H, "system");
    await ingestAndProcess([{ from_email: "p@x.com", subject: "Still no response!!", body: "Any update?", received_at: ago(1) }]);
    expect(emailBySubject("Still no response!!").ticketId).toBe(first.id);
    expect(getDb().select().from(s.tickets).all()).toHaveLength(1);
    expect(getDb().select().from(s.tickets).where(eq(s.tickets.id, first.id)).get()!.status).not.toBe("resolved");
  });

  it("a closed ticket is not reopened by a follow-up when the customer has another open ticket", async () => {
    await ingestAndProcess([
      { from_email: "q@x.com", subject: "Bulk upload error", body: "Bulk product upload fails with Unexpected token error at row 120.", received_at: ago(8) },
      { from_email: "q@x.com", subject: "Billed twice", body: "I was billed twice for the Business plan, please refund one charge.", received_at: ago(7) },
    ]);
    changeStatus(getDb(), ticketOf("Bulk upload error")!.id, "resolved", Date.now() - 6 * H, "system");
    await ingestAndProcess([{ from_email: "q@x.com", subject: "hello?", body: "Any update?", received_at: ago(1) }]);
    expect(emailBySubject("hello?").ticketId).toBe(ticketOf("Billed twice")!.id);
  });

  it("a reply from the customer's other address goes to review and a person can merge it", async () => {
    await ingestAndProcess([
      { message_id: "m1@acme", from_email: "rahul@acme.example", subject: "Can't log in - 2FA codes never arrive", body: "Team locked out, 2FA codes never arrive. Account ACC-88104.", received_at: ago(4) },
    ]);
    await ingestAndProcess([
      { message_id: "m2@home", in_reply_to: "m1@acme", from_email: "rahul@home.example", subject: "Re: Can't log in - 2FA codes never arrive", body: "Writing from my personal email. Still locked out of ACC-88104.", received_at: ago(1) },
    ]);
    const e = emailBySubject("Re: Can't log in - 2FA codes never arrive");
    expect(e.status).toBe("needs_review");
    expect(getDb().select().from(s.tickets).all()).toHaveLength(1);
    const target = ticketOf("Can't log in - 2FA codes never arrive")!;
    resolveReview(e.id, { type: "merge", ticketId: target.id });
    expect(emailBySubject("Re: Can't log in - 2FA codes never arrive").ticketId).toBe(target.id);
  });

  it("an unrelated customer's ticket still cannot be chosen when reviewing", async () => {
    await ingestAndProcess([
      { message_id: "n1@a", from_email: "one@a.example", subject: "Promo code broken", body: "Promo code SAVE20 fails at checkout.", received_at: ago(4) },
      { from_email: "two@b.example", subject: "Refund please", body: "Please refund order ORD-70001, it never arrived.", received_at: ago(3) },
    ]);
    await ingestAndProcess([{ message_id: "n2@c", in_reply_to: "n1@a", from_email: "three@c.example", subject: "Re: Promo code broken", body: "Same here, SAVE20 fails.", received_at: ago(1) }]);
    const e = emailBySubject("Re: Promo code broken");
    expect(e.status).toBe("needs_review");
    expect(() => resolveReview(e.id, { type: "merge", ticketId: ticketOf("Refund please")!.id })).toThrow(/another customer/);
  });
});

describe("SLA, escalation & workflow", () => {
  it("escalation sweep is idempotent: repeated runs log each escalation once", async () => {
    await ingestAndProcess([{ from_email: "r@x.com", subject: "Refund for cancelled order ORD-55410", body: "Please refund order ORD-55410, I cancelled it.", received_at: ago(1) }]);
    const db = getDb();
    const later = Date.now() + 30 * H;
    escalationSweep(db, later, getSettings());
    escalationSweep(db, later, getSettings());
    escalationSweep(db, later + H, getSettings());
    const t = db.select().from(s.tickets).get()!;
    expect(t.effectivePriority).toBe("critical");
    expect(t.escalationLevel).toBe(2);
    const esc = db.select().from(s.activityLogs).where(eq(s.activityLogs.type, "escalated")).all();
    expect(esc.map((e) => e.idempotencyKey).sort()).toEqual([`escalate:${t.id}:L2`]);
  });

  it("spam never enters the SLA queue", async () => {
    await ingestAndProcess([{ from_email: "spam@x.com", subject: "You have won", body: "Congratulations! You've won the lottery jackpot. Click here to claim your prize. Unsubscribe.", received_at: ago(1) }]);
    expect(getDb().select().from(s.tickets).all()).toHaveLength(0);
    expect(emailBySubject("You have won").status).toBe("processed");
  });

  it("workflow transitions persist and resolving records SLA outcome", async () => {
    await ingestAndProcess([{ from_email: "q@x.com", subject: "Pricing", body: "What is the price of the Pro plan?", received_at: ago(1) }]);
    const db = getDb();
    const t = db.select().from(s.tickets).get()!;
    for (const st of ["draft_ready", "ticket_created", "resolved"] as const) changeStatus(db, t.id, st, Date.now());
    const r = db.select().from(s.tickets).get()!;
    expect(r.status).toBe("resolved");
    expect(r.resolvedAt).not.toBeNull();
    const msgs = db.select().from(s.activityLogs).where(eq(s.activityLogs.ticketId, t.id)).all().map((a) => a.message);
    expect(msgs.some((m) => /Resolved within SLA/.test(m))).toBe(true);
    changeStatus(db, t.id, "new", Date.now());
    expect(db.select().from(s.tickets).get()!.resolvedAt).toBeNull();
  });

  it("data and deadlines persist across a restart (file database)", async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "triage-")), "t.db");
    closeDb();
    process.env.DATABASE_PATH = file;
    await ingestAndProcess([{ from_email: "p@x.com", subject: "Login broken", body: "I cannot log in, error 500.", received_at: ago(2) }]);
    const before = getDb().select().from(s.tickets).get()!;
    closeDb(); // simulate server restart
    const after = getDb().select().from(s.tickets).get()!;
    expect(after.slaDeadline.getTime()).toBe(before.slaDeadline.getTime());
    expect(after.id).toBe(before.id);
    closeDb();
  });
});

describe("LLM failure handling", () => {
  it("falls back to labeled rules and records the real error when the provider fails", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("upstream exploded", { status: 500 })));
    await ingestAndProcess([{ from_email: "f@x.com", subject: "App crashes", body: "The app crashes on launch.", received_at: ago(1) }]);
    const e = emailBySubject("App crashes");
    const a = getDb().select().from(s.emailAnalyses).where(eq(s.emailAnalyses.emailId, e.id)).get()!;
    expect(a.provider).toBe("rules");
    expect(a.aiError).toMatch(/HTTP 500/);
    expect(e.status).toBe("processed");
  });

  it("with rules fallback disabled, emails are kept as failed (not lost) and can be retried", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    updateSettings({ ai: { ...getSettings().ai, fallbackToRules: false } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad json", { status: 200 })));
    await ingestAndProcess([{ from_email: "g@x.com", subject: "Refund", body: "Refund order ORD-1234 please.", received_at: ago(1) }]);
    expect(emailBySubject("Refund").status).toBe("failed");
    expect(emailBySubject("Refund").lastError).toBeTruthy();

    // provider recovers → retry succeeds with a validated LLM answer
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const ref = /ref="(\d+)"/.exec(String(JSON.parse(String(init.body)).contents[0].parts[0].text))![1];
        const out = { results: [{ ref, category: "refund_request", reasoning_tags: ["refund"], reasoning: "Asks for a refund.", sentiment: "neutral", urgency: "medium", urgency_factors: [], summary: "Refund for ORD-1234", requested_action: "Refund", product: null, order_ids: ["ORD-1234"], account_ids: [], transaction_ids: [], amount: null, currency: null, is_follow_up: false, injection_suspected: false }] };
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }), { status: 200 });
      }),
    );
    expect(retryFailed()).toBe(1);
    await kickProcessing();
    const e = emailBySubject("Refund");
    expect(e.status).toBe("processed");
    const a = getDb().select().from(s.emailAnalyses).where(eq(s.emailAnalyses.emailId, e.id)).get()!;
    expect(a.provider).toBe("gemini");
    expect(a.categorySource).toBe("llm_rules_agree");
  });
});
