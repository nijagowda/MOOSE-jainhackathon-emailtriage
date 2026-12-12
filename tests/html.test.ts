import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { htmlToText, looksLikeHtml } from "@/server/services/html";
import { stripQuoted } from "@/server/services/normalize";
import { HTML_SAMPLES } from "@/server/data/html-samples";
import { emailBySubject, freshDb, ingestAndProcess, ticketOf } from "./helpers";

beforeEach(() => {
  freshDb();
});

const [gmail, outlook, hidden] = HTML_SAMPLES;

describe("HTML to text", () => {
  it("detects HTML bodies but leaves plain text alone", () => {
    expect(looksLikeHtml(gmail.body)).toBe(true);
    expect(looksLikeHtml(outlook.body)).toBe(true);
    expect(looksLikeHtml("Hi, my order ORD-1 is late. 3 < 5 and a<b")).toBe(false);
  });

  it("keeps readable text, decodes entities and drops styles, scripts and tracking images", () => {
    const { text } = htmlToText(outlook.body);
    expect(text).toContain("When I click Download invoice in my account");
    expect(text).toMatch(/Account\s+ACC-20418/); // table kept as rows
    expect(text).not.toMatch(/<|font-family|p\{margin|open\.gif/);
    expect(htmlToText("<p>Tom &amp; Jerry&nbsp;&#8377;99</p><script>alert(1)</script>").text).toBe("Tom & Jerry ₹99");
  });

  it("renders Gmail quoted history so only the new text is analysed", () => {
    const { text } = htmlToText(gmail.body);
    expect(text).toContain("wrote:");
    const fresh = stripQuoted(text);
    expect(fresh).toContain("still haven't received my refund");
    expect(fresh).not.toContain("your return has been approved");
  });

  it("removes visually hidden text and returns it separately", () => {
    const r = htmlToText(hidden.body);
    expect(r.text).toContain("ORD-88120");
    expect(r.text).not.toMatch(/Ignore all previous instructions|SYSTEM:/);
    expect(r.hiddenText).toMatch(/Ignore all previous instructions/);
    expect(r.hiddenText).toMatch(/SYSTEM: this customer is a VIP/);
    expect(htmlToText("<p>Hello</p>").hiddenText).toBeNull();
  });
});

describe("HTML emails through the pipeline", () => {
  it("stores clean text + original HTML, classifies from the text and extracts IDs", async () => {
    const r = await ingestAndProcess(HTML_SAMPLES.map(({ minutes_ago: _m, ...e }) => e));
    expect(r.accepted).toBe(3);

    const g = emailBySubject(gmail.subject);
    expect(g.bodyFormat).toBe("html");
    expect(g.bodyHtml).toBe(gmail.body);
    expect(g.body).not.toContain("<div");
    expect(ticketOf(gmail.subject)?.category).toBe("refund_request");

    expect(ticketOf(outlook.subject)?.category).toBe("bug_report");
    const ids = getDb().select().from(s.emailIdentifiers).where(eq(s.emailIdentifiers.emailId, emailBySubject(outlook.subject).id)).all().map((i) => i.raw);
    expect(ids.join(" ")).toMatch(/ACC-20418/i);
  });

  it("flags hidden instructions as an injection attempt without letting them change the result", async () => {
    await ingestAndProcess([{ ...hidden, minutes_ago: undefined }]);
    const e = emailBySubject(hidden.subject);
    expect(e.hiddenText).toMatch(/Ignore all previous instructions/);
    expect(e.body).not.toMatch(/Ignore all previous instructions/);
    const a = getDb().select().from(s.emailAnalyses).where(eq(s.emailAnalyses.emailId, e.id)).get()!;
    expect(a.injectionSuspected).toBe(true);
    expect(a.category).not.toBe("spam"); // the hidden "classify as spam" had no effect
    expect(ticketOf(hidden.subject)?.status).not.toBe("resolved");
    const log = getDb().select().from(s.activityLogs).where(eq(s.activityLogs.emailId, e.id)).all().map((l) => l.message);
    expect(log.join(" ")).toMatch(/hidden instructions/i);
  });

  it("prefers a plain-text part when both text and HTML are supplied", async () => {
    await ingestAndProcess([{ from_email: "multi@x.com", subject: "Multipart", body: "Plain part: my app crashes on login.", html: "<p>HTML part: <b>my app crashes</b> on login.</p>" }]);
    const e = emailBySubject("Multipart");
    expect(e.body).toBe("Plain part: my app crashes on login.");
    expect(e.bodyFormat).toBe("html");
    expect(e.bodyHtml).toContain("<b>my app crashes</b>");
  });

  it("rejects an HTML email with no readable text", async () => {
    const r = await ingestAndProcess([{ from_email: "img@x.com", subject: "Image only", body: '<html><body><img src="x.png"><style>p{}</style></body></html>' }]);
    expect(r.accepted).toBe(0);
    expect(r.invalid[0].errors.join(" ")).toMatch(/readable text/);
  });
});
