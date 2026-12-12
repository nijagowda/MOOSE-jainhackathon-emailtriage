import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import { customers, emailIdentifiers, emails, tickets } from "../db/schema";
import { REPLY_SYSTEM, sanitizeForPrompt } from "../ai/prompts";
import { callJson, configuredProviders } from "../ai/providers";
import { now } from "./clock";
import { stripQuoted } from "./normalize";
import { getSettings } from "./settings";
import { saveDraft, TICKET_LABEL } from "./tickets";
import { requireTeam } from "../tenant";

const guardOps = (t: { department: string | null }) => {
  if (t.department === "operations") requireTeam("operations", "write replies for tickets handed to Operations");
};

/** Phrases a draft must never contain: they would be unauthorized commitments or invented facts. */
export const FORBIDDEN_CLAIMS: Array<{ re: RegExp; warning: string }> = [
  { re: /\b(has|have) been (refunded|approved|processed|credited|reversed)\b/i, warning: "Claims a refund/credit was already processed" },
  { re: /\bwe (will|'ll) (refund|reimburse|credit)\b/i, warning: "Promises a refund or credit" },
  { re: /\b(refund|credit) (is|was) approved\b/i, warning: "States a refund approval" },
  { re: /\b(tracking (number|id)|has shipped|out for delivery|will (arrive|be delivered) (on|by))\b/i, warning: "Mentions shipping status or delivery dates" },
  { re: /\bwithin \d+\s*(business )?(hours|days)\b/i, warning: "Commits to a specific timeline" },
  { re: /\b(compensation|free month|voucher|discount code)\b/i, warning: "Offers compensation" },
];

export function checkDraft(text: string): string[] {
  return FORBIDDEN_CLAIMS.filter((f) => f.re.test(text)).map((f) => f.warning);
}

const ReplySchema = z.object({ reply: z.string().min(20).max(3000) });

export function templateReply(t: { category: string; sentiment: string; title: string }, name: string | null, ids: string[]): string {
  const hi = `Hi ${name?.split(" ")[0] ?? "there"},`;
  const sorry = t.sentiment === "negative" ? "I'm sorry for the trouble this has caused, and thank you for your patience." : "Thank you for reaching out.";
  const ref = ids.length ? ` regarding ${ids.join(", ")}` : "";
  const body: Record<string, string> = {
    bug_report: `We've logged the issue you reported${ref} ("${t.title}") and our engineering team is investigating. If you can share any error messages, screenshots or the steps that lead to the problem, it will help us resolve it faster.`,
    refund_request: `We've received your refund request${ref}. Our billing team will review the charge and get back to you with the outcome.${ids.length ? "" : " Could you please confirm your order ID so we can locate the transaction?"}`,
    general_inquiry: `We've received your question${ref} and a member of our team will follow up with the details you need.`,
  };
  return `${hi}\n\n${sorry} ${body[t.category] ?? body.general_inquiry}\n\nWe'll keep you updated on this ticket.\n\nBest regards,\nCustomer Support Team`;
}

/** Generates a draft grounded in the whole thread. Always saved as a draft for human review; never sent. */
export async function generateDraft(ticketId: number) {
  const db = getDb();
  const t = db.select().from(tickets).where(eq(tickets.id, ticketId)).get();
  if (!t) throw new Error("Ticket not found");
  guardOps(t);
  const cust = db.select().from(customers).where(eq(customers.id, t.customerId)).get();
  const thread = db.select().from(emails).where(eq(emails.ticketId, ticketId)).orderBy(asc(emails.receivedAt)).all();
  const ids = [
    ...new Set(
      thread.flatMap((e) =>
        db
          .select()
          .from(emailIdentifiers)
          .where(eq(emailIdentifiers.emailId, e.id))
          .all()
          .map((i) => i.raw),
      ),
    ),
  ];

  const providers = configuredProviders();
  let errorNote: string | null = null;
  for (const provider of providers) {
    try {
      const convo = thread
        .slice(-6) // the latest messages carry the context; older ones are summarised in the ticket summary
        .map((e) => `<email from="customer" at="${e.receivedAt.toISOString()}">\nSubject: ${sanitizeForPrompt(e.subject, 200)}\n${sanitizeForPrompt(stripQuoted(e.body), 1500)}\n</email>`)
        .join("\n");
      const user = `Ticket ${TICKET_LABEL(t.id)} | category: ${t.category} | customer sentiment: ${t.sentiment} | customer name: ${cust?.name ?? "unknown"}\nKnown identifiers: ${ids.join(", ") || "none"}\nTicket summary: ${t.summary}\n\nConversation (oldest first):\n${convo}`;
      const r = await callJson(provider, REPLY_SYSTEM, user, "reasoning", getSettings().ai.timeoutMs);
      const parsed = ReplySchema.safeParse(r.data);
      if (!parsed.success) throw new Error(`${provider} reply failed validation`);
      const warnings = checkDraft(parsed.data.reply);
      return saveDraft(db, ticketId, parsed.data.reply, "ai", `${provider}:${r.model}`, warnings, now());
    } catch (e) {
      errorNote = (e as Error).message;
    }
  }
  const body = templateReply(t, cust?.name ?? null, ids);
  const warnings = errorNote ? [`AI unavailable, template used: ${errorNote.slice(0, 200)}`] : providers.length ? [] : ["No AI provider configured — template draft"];
  return saveDraft(db, ticketId, body, "template", null, warnings, now());
}

export function saveHumanDraft(ticketId: number, body: string) {
  const db = getDb();
  const t = db.select({ department: tickets.department }).from(tickets).where(eq(tickets.id, ticketId)).get();
  if (t) guardOps(t);
  return saveDraft(db, ticketId, body, "human", null, checkDraft(body), now());
}
