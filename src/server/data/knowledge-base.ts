/**
 * Help-centre articles autopilot may answer from. An inquiry is answered automatically only when it matches
 * an article here; the answer text is copied from the article, never written freely by the AI, so it cannot
 * invent a policy. Written for the fictional shop used in the sample data ("Brightcart").
 */
export interface KbArticle {
  id: string;
  title: string;
  patterns: RegExp[];
  answer: string;
  /** true = a thank-you / feedback note rather than a question */
  feedback?: boolean;
}

export const KNOWLEDGE_BASE: KbArticle[] = [
  {
    id: "shipping-times",
    title: "Delivery times",
    patterns: [/\bhow long\b.{0,60}\b(shipping|delivery|deliver|ship|arrive)\b/i, /\b(shipping|delivery) (time|times|duration|estimate)\b/i, /\bwhen will (it|my order|orders?) (arrive|be delivered)\b.{0,40}\?/i],
    answer:
      "Standard delivery takes 3–5 business days within the country and 7–14 business days for international orders. Express delivery (1–2 business days) can be chosen at checkout where it is available. You can follow any order from Account → Orders.",
  },
  {
    id: "international-shipping",
    title: "International delivery",
    patterns: [/\b(ship|deliver|delivery|shipping)\b.{0,40}\b(international|internationally|abroad|overseas|outside)\b/i, /\bdo you (ship|deliver) to\b/i, /\bcan you (ship|deliver) to\b/i, /\bPO box(es)?\b/i],
    answer:
      "We deliver to most countries. Delivery cost and time are shown at checkout once you enter the destination address, before you pay. We can deliver to PO boxes with standard delivery, but not with express couriers.",
  },
  {
    id: "returns",
    title: "Returns and partial refunds",
    patterns: [/\b(return|refund) policy\b/i, /\bhow (do|can) i return\b/i, /\bpartial refund\b/i, /\breturn (one|an|a single) item\b/i],
    answer:
      "You can return any item within 30 days of delivery from Account → Orders → Return items. If you return only part of an order, you are refunded for the returned items; the rest of the order is not affected. Refunds go back to the original payment method once the return is received.",
  },
  {
    id: "address",
    title: "Changing your delivery address",
    patterns: [/\b(change|update|edit)\b.{0,40}\b(delivery|shipping|default)? ?address\b/i],
    answer:
      "You can change your default delivery address under Account → Addresses: add the new address and choose \"Set as default\". Orders that have not shipped yet can be redirected from Account → Orders → Change address.",
  },
  {
    id: "account-email",
    title: "Changing your account email",
    patterns: [/\b(change|update)\b.{0,40}\bemail( address)?\b.{0,40}\b(account|profile|login)\b/i, /\bemail address on my account\b/i],
    answer:
      "You can change the email address on your account under Account → Profile → Email. We send a confirmation link to the new address; the change takes effect once you click it. For security we cannot change it for you over email.",
  },
  {
    id: "password",
    title: "Resetting your password",
    patterns: [/\b(reset|forgot|forgotten|change)\b.{0,30}\bpassword\b/i],
    answer:
      "You can reset your password from the login page with \"Forgot password?\". We email you a reset link that is valid for one hour. If the email does not arrive, please check your spam folder and that you used the address you registered with.",
  },
  {
    id: "invoice",
    title: "Invoices and GST details",
    patterns: [/\b(copy of|download|send me|get)\b.{0,40}\binvoices?\b/i, /\bGST(IN)?\b.{0,60}\binvoices?\b/i, /\binvoices?\b.{0,60}\bGST(IN)?\b/i],
    answer:
      "Every invoice can be downloaded as a PDF from Account → Orders → Invoice. To have your company's GSTIN printed on invoices, add it under Account → Billing details → Tax information; it then appears on all new invoices.",
  },
  {
    id: "plans",
    title: "Plans and free trial",
    patterns: [/\b(difference|compare|comparison)\b.{0,60}\bplans?\b/i, /\b(pro|business|plus)\b.{0,40}\b(plan|plans)\b.{0,80}\?/i, /\bfree trial\b/i],
    answer:
      "Pro is for a single seller: one user, standard reports and email support. Business adds unlimited team members, advanced reports, API access and priority support. Both plans can be tried free for 14 days, and you can switch plans at any time under Account → Subscription.",
  },
  {
    id: "pause-subscription",
    title: "Pausing or cancelling a subscription",
    patterns: [/\bpause\b.{0,40}\bsubscription\b/i, /\bhow (do|can) i cancel\b.{0,40}\bsubscription\b/i],
    answer:
      "You can pause your subscription for up to three months under Account → Subscription → Pause. You are not charged while it is paused and it restarts automatically on the date you choose. You can also cancel there at any time; the plan stays active until the end of the period you have paid for.",
  },
  {
    id: "hours",
    title: "Support hours",
    patterns: [/\b(business|support|opening|working) hours\b/i, /\bwhen (are|is) (you|support|your team) (open|available)\b/i],
    answer: "Our support team is available Monday to Friday, 9:00–18:00, and Saturday 10:00–14:00. Emails sent outside these hours are answered the next working day.",
  },
  {
    id: "bulk",
    title: "Bulk and business orders",
    patterns: [/\bbulk (pricing|order|orders|discount)\b/i, /\b(wholesale|corporate) (pricing|order|orders)\b/i, /\borders? (above|over|of) \d{2,} units\b/i],
    answer:
      "Yes, we offer bulk pricing for orders of 100 units or more. The discount depends on the product and quantity, so our sales team prepares a quote for each request. I've passed your message to them and they will send you a quote.",
  },
  {
    id: "students",
    title: "Student discount",
    patterns: [/\bstudent (discount|programme|program|offer|pricing)\b/i, /\bdiscount for students\b/i],
    answer: "Yes. Students get 10% off with a valid student email address. You can verify your student status under Account → Discounts, and the discount is then applied automatically at checkout.",
  },
  {
    id: "loyalty",
    title: "Loyalty points",
    patterns: [/\bloyalty points?\b/i, /\breward points?\b/i],
    answer: "You earn 1 loyalty point for every 100 spent, added when the order is delivered. Points can be used at checkout and expire 12 months after they are earned. Your balance is shown under Account → Rewards.",
  },
  {
    id: "gift-wrap",
    title: "Gift wrapping",
    patterns: [/\bgift[- ]?wrap(ping|ped)?\b/i, /\bsend (it|a present|a gift) (directly )?to\b/i],
    answer: "Yes, gift wrapping is available for most items. Tick \"This is a gift\" at checkout to add wrapping and a short message, and enter the recipient's address as the delivery address. No prices are shown on the delivery note.",
  },
  {
    id: "data-export",
    title: "Exporting or deleting personal data",
    patterns: [/\bexport\b.{0,40}\b(personal|my) data\b/i, /\b(delete|erase|remove)\b.{0,40}\b(my account|personal data|my data)\b/i, /\bdata (export|portability)\b/i],
    answer:
      "You can request a full export of your personal data under Account → Privacy → Export my data. The file is prepared and emailed to your registered address. The same page lets you request deletion of your account and data.",
  },
  {
    id: "api-docs",
    title: "API documentation and integrations",
    patterns: [/\bAPI (documentation|docs|reference)\b/i, /\b(import|importing|migrate)\b.{0,40}\b(products?|catalog(ue)?)\b.{0,40}\bfrom\b/i],
    answer:
      "The API documentation, including the orders endpoint, is in the Developer section of the Help Centre (Help → Developers). Product catalogues can be imported from other shop platforms or a CSV file under Settings → Import; there is no limit on the number of products.",
  },
  {
    id: "payment-methods",
    title: "Payment methods and security",
    patterns: [/\b(which|what) payment (methods|options)\b/i, /\bis it (still )?(safe|secure) to (enter|pay|use)\b/i, /\bdo you accept\b.{0,30}\b(cards?|upi|paypal|net ?banking)\b/i],
    answer:
      "We accept credit and debit cards, UPI, net banking and major wallets. Card details are entered on our payment partner's secure page and are never stored on our servers. A genuine payment page always shows the padlock and our own domain in the address bar; if anything looks different, please do not enter your details and let us know.",
  },
  {
    id: "feedback",
    title: "Feedback and thanks",
    feedback: true,
    patterns: [/\bjust wanted to say thank(s| you)\b/i, /\bgreat service\b/i, /\b(feature request|it would be great if|any plans (for|to))\b/i, /\bkeep up the (good|great) work\b/i],
    answer: "Thank you for taking the time to write to us. I've shared your message with the team so it reaches the right people.",
  },
];

export interface KbMatch {
  article: KbArticle;
  hits: number;
}

/** Articles whose patterns appear in the email, best match first. */
export function matchKnowledgeBase(subject: string, body: string): KbMatch[] {
  const text = `${subject}\n${body}`;
  return KNOWLEDGE_BASE.map((article) => ({ article, hits: article.patterns.filter((p) => p.test(text)).length }))
    .filter((m) => m.hits > 0)
    .sort((a, b) => b.hits - a.hits);
}
