import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { runAsTenant, DEMO_COMPANY_ID, type TeamRole } from "@/server/tenant";
import { applySharedDraft, listOperations, resolveIncident } from "@/server/services/operations";
import { changeStatus, latestDraft } from "@/server/services/tickets";
import { saveHumanDraft } from "@/server/services/replies";
import { now } from "@/server/services/clock";
import { closeAuthDb, createSession, demoAccount, setSessionRole } from "@/server/auth/store";
import { SESSION_COOKIE } from "@/server/auth/session";
import { handle, ok } from "@/server/http";
import { ago, freshDb, ingestAndProcess } from "./helpers";

const as = <T,>(role: TeamRole, fn: () => T) => runAsTenant(DEMO_COMPANY_ID, fn, role);
const body = (n: string) => `Payment fails at checkout with 502 bad gateway error. ${n}`;

async function outage() {
  await ingestAndProcess([
    { from_name: "Asha Kumar", from_email: "a@x.com", subject: "Payment error at checkout", body: body("Tried twice."), received_at: ago(0.9) },
    { from_name: "Ben Ortiz", from_email: "b@y.com", subject: "Checkout payment failing", body: body("Card is fine."), received_at: ago(0.7) },
    { from_name: "Chen Li", from_email: "c@z.com", subject: "payment page error", body: body("Two browsers."), received_at: ago(0.5) },
    { from_name: "Dana", from_email: "d@w.com", subject: "How do I change my address?", body: "Hi, how can I change the delivery address on my account?", received_at: ago(0.4) },
  ]);
  const db = getDb();
  const inc = db.select().from(s.incidents).get()!;
  const members = db.select().from(s.tickets).where(eq(s.tickets.incidentId, inc.id)).all();
  return { db, inc, members };
}

beforeEach(() => {
  freshDb();
  closeAuthDb();
});

describe("bugs reported by several customers go to Operations", () => {
  it("routes the incident's tickets to Operations and logs it; unrelated tickets stay with Support", async () => {
    const { db, inc, members } = await outage();
    expect(members).toHaveLength(3);
    expect(members.every((t) => t.department === "operations")).toBe(true);
    const other = db.select().from(s.tickets).all().find((t) => !t.incidentId)!;
    expect(other.department).not.toBe("operations");

    const ops = listOperations();
    expect(ops.incidents).toHaveLength(1);
    expect(ops.incidents[0].tickets.map((t) => t.customerName).sort()).toEqual(["Asha Kumar", "Ben Ortiz", "Chen Li"]);
    expect(ops.updates.some((u) => u.kind === "handed_over" && u.incidentId === inc.id)).toBe(true);
  });

  it("only Operations can move, reply to or resolve those tickets", async () => {
    const { db, members } = await outage();
    const t = members[0];
    expect(() => as("support", () => changeStatus(db, t.id, "resolved", now(), "user"))).toThrow(/Only the Operations team/);
    expect(() => as("support", () => saveHumanDraft(t.id, "Hello, we are looking into it right now for you."))).toThrow(/Only the Operations team/);
    expect(() => as("support", () => resolveIncident(t.incidentId!))).toThrow(/Only the Operations team/);
    expect(as("operations", () => changeStatus(db, t.id, "ticket_created", now(), "user")).status).toBe("ticket_created");
    // Support keeps full control of ordinary tickets
    const other = db.select().from(s.tickets).all().find((x) => !x.incidentId)!;
    expect(as("support", () => changeStatus(db, other.id, "resolved", now(), "user")).status).toBe("resolved");
  });

  it("one shared reply is saved to every open ticket with each customer's first name", async () => {
    const { db, inc, members } = await outage();
    const r = as("operations", () => applySharedDraft(inc.id, "Hi {{first_name}},\n\nWe know about the checkout problem and are fixing it now.\n\nCustomer Support Team"));
    expect(r.saved).toBe(3);
    const drafts = members.map((m) => latestDraft(db, m.id)!.body.split("\n")[0]).sort();
    expect(drafts).toEqual(["Hi Asha,", "Hi Ben,", "Hi Chen,"]);
    expect(db.select().from(s.tickets).where(eq(s.tickets.incidentId, inc.id)).all().every((t) => t.status === "draft_ready")).toBe(true);
    expect(listOperations().updates[0].message).toMatch(/Shared reply drafted for 3 customers/);
  });

  it("the bug is resolved when its last ticket is resolved, and reopens if a ticket reopens", async () => {
    const { db, inc, members } = await outage();
    as("operations", () => {
      changeStatus(db, members[0].id, "resolved", now(), "user");
      changeStatus(db, members[1].id, "resolved", now(), "user");
    });
    expect(db.select().from(s.incidents).get()!.status).toBe("open");
    as("operations", () => changeStatus(db, members[2].id, "resolved", now(), "user"));
    expect(db.select().from(s.incidents).get()!.status).toBe("resolved");
    changeStatus(db, members[2].id, "new", now(), "system"); // customer wrote again
    expect(db.select().from(s.incidents).get()!.status).toBe("open");
    expect(as("operations", () => resolveIncident(inc.id)).resolved).toBe(1);
    const kinds = listOperations().updates.map((u) => u.kind);
    expect(kinds).toEqual(expect.arrayContaining(["ticket_resolved", "incident_resolved", "ticket_reopened"]));
  });

  it("the team is chosen per login session and reaches the API handler", async () => {
    const acc = demoAccount();
    const tokenA = createSession(acc.userId);
    const tokenB = createSession(acc.userId);
    setSessionRole(tokenA, "operations");
    const probe = handle((_r: Request) => ok({ role: listOperations().role }));
    const roleOf = async (tok: string) => ((await (await probe(new Request("http://x/api", { headers: { cookie: `${SESSION_COOKIE}=${tok}` } }))).json()) as { data: { role: string } }).data.role;
    expect(await roleOf(tokenA)).toBe("operations");
    expect(await roleOf(tokenB)).toBe("support"); // another judge on the same demo account is unaffected
  });
});
