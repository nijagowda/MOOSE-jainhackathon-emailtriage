import type { Department, TicketCategory, Urgency } from "../db/schema";
import type { Settings } from "./settings-defaults";

/** Deterministic, configurable routing. The LLM never decides where a ticket goes. */
export function routeTicket(
  category: TicketCategory,
  priority: Urgency,
  amount: number | null,
  cfg: Settings["routing"],
): { department: Department; reason: string } {
  if (category === "refund_request" && amount != null && amount >= cfg.highValueRefundAmount) {
    return { department: "senior_review", reason: `Refund ≈ ${Math.round(amount)} USD ≥ high-value threshold ${cfg.highValueRefundAmount} USD` };
  }
  if (cfg.criticalToSeniorReview && priority === "critical" && category !== "bug_report") {
    return { department: "senior_review", reason: "Critical non-technical issue" };
  }
  if (category === "bug_report") return { department: "engineering", reason: "Bug reports go to Engineering" };
  if (category === "refund_request") return { department: "finance", reason: "Refund requests go to Finance" };
  return { department: "support", reason: "General inquiries go to Customer Support" };
}
