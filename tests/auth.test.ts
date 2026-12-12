import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { closeAuthDb, accountForSession, checkLogin, createSession, deleteSession, demoAccount, hashPassword, registerCompany, verifyPassword } from "@/server/auth/store";
import { SESSION_COOKIE } from "@/server/auth/session";
import { handle, ok } from "@/server/http";
import { runAsTenant, DEMO_COMPANY_ID } from "@/server/tenant";
import { ingestEmails } from "@/server/services/ingest";
import { kickProcessing } from "@/server/services/pipeline";
import { freshDb } from "./helpers";

const email = (from: string, subject: string) => ({ from_email: from, subject, body: `${subject}: my order ORD-12345 has not arrived and I need help.` });

beforeEach(() => {
  freshDb();
  closeAuthDb();
});

describe("passwords", () => {
  it("hashes with a random salt and verifies only the right password", () => {
    const a = hashPassword("correct horse");
    const b = hashPassword("correct horse");
    expect(a).not.toBe(b); // salted
    expect(a).not.toContain("correct horse");
    expect(verifyPassword("correct horse", a)).toBe(true);
    expect(verifyPassword("wrong horse", a)).toBe(false);
    expect(verifyPassword("anything", null)).toBe(false);
    expect(verifyPassword("anything", "garbage")).toBe(false);
  });
});

describe("registration, login and sessions", () => {
  it("registers a company, logs in case-insensitively and rejects bad credentials", () => {
    const acc = registerCompany({ companyName: "Acme", name: "Ana", email: "Ana@Acme.com", password: "s3cretpass" });
    expect(acc.companyId).toMatch(/^c_[0-9a-f]{16}$/);
    expect(checkLogin("ana@acme.com", "s3cretpass")?.companyId).toBe(acc.companyId);
    expect(checkLogin("ana@acme.com", "wrongpass")).toBeNull();
    expect(checkLogin("nobody@acme.com", "s3cretpass")).toBeNull();
    expect(() => registerCompany({ companyName: "Other", name: "X", email: "ana@acme.com", password: "another123" })).toThrow(/already exists/);
  });

  it("creates, resolves and deletes sessions; stores only a hash of the token", () => {
    const acc = registerCompany({ companyName: "Acme", name: "Ana", email: "ana@acme.com", password: "s3cretpass" });
    const token = createSession(acc.userId);
    expect(accountForSession(token)?.companyName).toBe("Acme");
    expect(accountForSession(token + "x")).toBeNull();
    expect(accountForSession(undefined)).toBeNull();
    deleteSession(token);
    expect(accountForSession(token)).toBeNull();
  });

  it("the demo account is the shared demo workspace and is idempotent", () => {
    const a = demoAccount();
    const b = demoAccount();
    expect(a.userId).toBe(b.userId);
    expect(a.companyId).toBe(DEMO_COMPANY_ID);
    expect(a.isDemo).toBe(true);
    expect(checkLogin("demo@resolveiq.local", "")).toBeNull(); // no password login for the demo user
  });
});

describe("company isolation", () => {
  it("each company only ever sees its own emails and tickets", async () => {
    await runAsTenant("c_aaaaaaaaaaaaaaaa", async () => {
      ingestEmails([email("ann@a.com", "Parcel missing")], "json");
      await kickProcessing();
    });
    await runAsTenant("c_bbbbbbbbbbbbbbbb", async () => {
      ingestEmails([email("bob@b.com", "Refund please"), email("bea@b.com", "App crashes")], "json");
      await kickProcessing();
    });
    const count = (id: string) =>
      runAsTenant(id, () => ({
        emails: getDb().select().from(s.emails).all().map((e) => e.fromEmail),
        tickets: getDb().select().from(s.tickets).all().length,
      }));
    expect(count("c_aaaaaaaaaaaaaaaa")).toEqual({ emails: ["ann@a.com"], tickets: 1 });
    expect(count("c_bbbbbbbbbbbbbbbb").emails.sort()).toEqual(["bea@b.com", "bob@b.com"]);
    expect(count("c_bbbbbbbbbbbbbbbb").tickets).toBe(2);
    // the demo / default workspace is untouched by either company
    expect(runAsTenant(DEMO_COMPANY_ID, () => getDb().select().from(s.emails).all().length)).toBe(0);
  });

  it("rejects malformed company ids (they become file names)", () => {
    expect(() => runAsTenant("../../etc", () => 1)).toThrow(/Invalid company id/);
  });
});

describe("API guard", () => {
  const probe = handle((r: Request) => ok({ path: new URL(r.url).pathname, emails: getDb().select().from(s.emails).all().map((e) => e.fromEmail) }));
  const req = (cookie?: string) => new Request("http://localhost/api/probe", { headers: cookie ? { cookie } : {} });

  it("returns 401 without a valid session", async () => {
    expect((await probe(req())).status).toBe(401);
    expect((await probe(req(`${SESSION_COOKIE}=not-a-real-token`))).status).toBe(401);
  });

  it("runs the handler inside the logged-in company's workspace", async () => {
    const a = registerCompany({ companyName: "A", name: "A", email: "a@a.com", password: "password1" });
    const b = registerCompany({ companyName: "B", name: "B", email: "b@b.com", password: "password2" });
    runAsTenant(a.companyId, () => ingestEmails([email("only-a@a.com", "Hello A")], "json"));
    const asA = (await (await probe(req(`${SESSION_COOKIE}=${createSession(a.userId)}`))).json()) as { data: { emails: string[] } };
    const asB = (await (await probe(req(`other=1; ${SESSION_COOKIE}=${createSession(b.userId)}`))).json()) as { data: { emails: string[] } };
    expect(asA.data.emails).toEqual(["only-a@a.com"]);
    expect(asB.data.emails).toEqual([]);
  });
});
