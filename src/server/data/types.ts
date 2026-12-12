import type { Category, Urgency } from "../db/schema";

/** One synthetic email with ground-truth labels. Times are relative so the demo always looks "live". */
export interface LabeledEmail {
  message_id: string;
  from_name: string;
  from_email: string;
  subject: string;
  body: string;
  minutes_ago: number;
  in_reply_to?: string;
  label: {
    category: Category;
    urgency: Urgency;
    /** emails with the same thread key belong to one customer issue; null for spam */
    thread: string | null;
    /** set when this email is an exact duplicate of another message_id */
    duplicate_of?: string;
    order_ids?: string[];
    account_ids?: string[];
    transaction_ids?: string[];
    amount?: number | null;
    note?: string;
  };
}

type Lbl = LabeledEmail["label"];
const CAT = { B: "bug_report", R: "refund_request", I: "general_inquiry", S: "spam" } as const;
const URG = { C: "critical", H: "high", M: "medium", L: "low" } as const;

/** Compact builder: e(id, name, email, subject, minutesAgo, body, "B/H", thread, extras) */
export function e(
  id: string,
  name: string,
  email: string,
  subject: string,
  minutesAgo: number,
  body: string,
  catUrg: `${keyof typeof CAT}/${keyof typeof URG}`,
  thread: string | null,
  extra: Partial<Lbl> & { in_reply_to?: string } = {},
): LabeledEmail {
  const [c, u] = catUrg.split("/") as [keyof typeof CAT, keyof typeof URG];
  const { in_reply_to, ...rest } = extra;
  return {
    message_id: id,
    from_name: name,
    from_email: email,
    subject,
    body: body.replace(/^\n+|\n+$/g, "").replace(/^ {2,}/gm, ""),
    minutes_ago: minutesAgo,
    ...(in_reply_to ? { in_reply_to } : {}),
    label: { category: CAT[c], urgency: URG[u], thread, ...rest },
  };
}

export function dup(of: LabeledEmail, newId: string | null, minutesAgo: number): LabeledEmail {
  return { ...of, message_id: newId ?? of.message_id, minutes_ago: minutesAgo, label: { ...of.label, duplicate_of: of.message_id } };
}
