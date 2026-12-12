/**
 * Reply texts autopilot sends. They are fixed templates filled with facts from our own database
 * (order, amount, ticket number), so an automatic reply can never contain something the AI made up.
 */
const SIGN = "Best regards,\nCustomer Support Team";
const hi = (name: string | null) => `Hi ${name?.trim().split(/\s+/)[0] || "there"},`;
const wrap = (name: string | null, ...paragraphs: string[]) => [hi(name), ...paragraphs.filter(Boolean), SIGN].join("\n\n");

export function fmtMoney(amount: number, currency: string | null): string {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: currency || "USD", maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${currency ?? ""} ${amount.toFixed(2)}`.trim();
  }
}

export const replySubject = (title: string, label: string) => `Re: ${title} [${label}]`;

export const T = {
  bugAck: (name: string | null, label: string, negative: boolean) =>
    wrap(
      name,
      `${negative ? "I'm sorry for the trouble this is causing. " : "Thank you for reporting this. "}We've logged the problem as ${label} and our engineering team is looking into it.`,
      "If you can share a screenshot, the exact error message or the steps that lead to the problem, simply reply to this email and we'll add it to the investigation.",
      "We'll write to you again as soon as there is news.",
    ),
  holding: (name: string | null, problem: string, customers: number) =>
    wrap(
      name,
      `Thank you for reporting this, and I'm sorry for the disruption. You are not the only one affected: ${customers} customers have reported the same problem ("${problem}"), and our operations team is working on it now as a priority.`,
      "You don't need to do anything else. We'll email you as soon as it is fixed.",
    ),
  fixed: (name: string | null, problem: string) =>
    wrap(
      name,
      `Good news: the problem you reported ("${problem}") has been fixed by our operations team.`,
      "Everything should work normally again. If you still see the problem, just reply to this email and your ticket will be reopened straight away.",
      "Thank you for your patience, and sorry again for the trouble.",
    ),
  refundApproved: (name: string | null, amount: string, order: string) =>
    wrap(
      name,
      `Your refund of ${amount} for order ${order} has been approved and sent back to your original payment method.`,
      "It usually appears on your statement within 5–7 business days, depending on your bank.",
      "I'm sorry for the inconvenience. If the money hasn't arrived after that, reply to this email and we'll look into it.",
    ),
  refundAlready: (name: string | null, amount: string, order: string, when: string) =>
    wrap(name, `I checked order ${order}: a refund of ${amount} was already issued on ${when}.`, "Refunds usually appear on your statement within 5–7 business days, depending on your bank. If it still hasn't arrived after that, reply to this email and we'll trace it with the payment provider."),
  refundDeclined: (name: string | null, order: string, why: string) =>
    wrap(name, `Thank you for your patience while we reviewed your refund request for order ${order}.`, `Unfortunately we can't approve this refund: ${why}`, "If you think this is a mistake or there is something we have missed, reply to this email and a member of the team will look at it again."),
  askOrderId: (name: string | null) =>
    wrap(name, "Thank you for getting in touch about your refund.", "To find the payment, I need your order number. It starts with ORD- and is in your order confirmation email and under Account → Orders.", "Reply with the order number and we'll take it from there."),
  verifyOwner: (name: string | null, order: string) =>
    wrap(name, `Thank you for your message about order ${order}.`, "This order was placed with a different email address, so for security we can't discuss or refund it from this address. Please write to us from the email address used for the order, or reply with the order confirmation email attached."),
  kbAnswer: (name: string | null, answers: string[]) => wrap(name, "Thank you for your question.", ...answers, "I hope this helps. If you need anything else, just reply to this email."),
  feedbackThanks: (name: string | null, answer: string) => wrap(name, answer, "We really appreciate it."),
  inquiryAck: (name: string | null, label: string) => wrap(name, `Thank you for your message. We've logged it as ${label} and a member of our team will reply with the details you need.`),
  chaserAck: (name: string | null, label: string) =>
    wrap(name, `I'm sorry you've had to write again. I've raised the priority of your request (${label}) and alerted a team member, who will reply to you personally.`),
  nudge: (name: string | null, label: string) => wrap(name, `We're still waiting for the details we asked for on your request ${label}.`, "Just reply to this email when you have them. If we don't hear from you, we'll close the request for now; you can reopen it at any time by replying."),
  autoClosed: (name: string | null, label: string) => wrap(name, `We haven't heard back from you, so we've closed your request ${label} for now.`, "If you still need help, simply reply to this email and it will be reopened."),
  confirmed: (name: string | null) => wrap(name, "Thank you for letting us know. I'm glad it's sorted, and I've closed the request.", "If anything else comes up, just reply to this email."),
};
