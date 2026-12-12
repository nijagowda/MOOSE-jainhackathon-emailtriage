import { AlertTriangle, ArrowDown, ArrowUp, ChevronsUp, Minus } from "lucide-react";
import { CATEGORY_LABEL, SLA_LABEL, STATUS_LABEL, cn, type Category, type SlaState, type Status, type Urgency } from "@/lib/format";

const base = "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap";

const PRIORITY_STYLE: Record<Urgency, string> = {
  critical: "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200",
  high: "bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200",
  medium: "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200",
  low: "bg-zinc-50 text-zinc-600 ring-1 ring-inset ring-zinc-200",
};
const PRIORITY_ICON: Record<Urgency, typeof ArrowUp> = { critical: ChevronsUp, high: ArrowUp, medium: Minus, low: ArrowDown };

export function PriorityBadge({ value, className }: { value: Urgency; className?: string }) {
  const Icon = PRIORITY_ICON[value];
  return (
    <span className={cn(base, PRIORITY_STYLE[value], className)}>
      <Icon className="h-3 w-3" />
      {value[0].toUpperCase() + value.slice(1)}
    </span>
  );
}

const CATEGORY_DOT: Record<Category, string> = {
  bug_report: "bg-[#257de0]",
  refund_request: "bg-[#f47230]",
  general_inquiry: "bg-[#00b894]",
  spam: "bg-zinc-400",
};

export function CategoryBadge({ value }: { value: Category }) {
  return (
    <span className={cn(base, "bg-white text-zinc-700 ring-1 ring-inset ring-zinc-200")}>
      <span className={cn("h-1.5 w-1.5 rounded-full", CATEGORY_DOT[value])} />
      {CATEGORY_LABEL[value]}
    </span>
  );
}

const SLA_STYLE: Record<SlaState, string> = {
  on_track: "text-zinc-600 bg-zinc-50 ring-zinc-200",
  at_risk: "text-amber-800 bg-amber-50 ring-amber-300",
  breached: "text-red-700 bg-red-50 ring-red-200",
  met: "text-green-800 bg-green-50 ring-green-200",
  missed: "text-red-700 bg-red-50 ring-red-200",
};
export function SlaBadge({ state, children }: { state: SlaState; children?: React.ReactNode }) {
  return (
    <span className={cn(base, "ring-1 ring-inset tabular", SLA_STYLE[state])}>
      {(state === "breached" || state === "at_risk") && <AlertTriangle className="h-3 w-3" />}
      {children ?? SLA_LABEL[state]}
    </span>
  );
}

const STATUS_STYLE: Record<Status, string> = {
  new: "bg-white text-gray-700 ring-gray-300",
  draft_ready: "bg-gray-100 text-gray-800 ring-gray-300",
  ticket_created: "bg-gray-800 text-white ring-gray-800",
  resolved: "bg-green-50 text-green-800 ring-green-200",
};
export function StatusBadge({ value }: { value: Status }) {
  return <span className={cn(base, "ring-1 ring-inset", STATUS_STYLE[value])}>{STATUS_LABEL[value]}</span>;
}

const SENT_STYLE: Record<string, string> = {
  negative: "text-red-700",
  neutral: "text-zinc-500",
  positive: "text-green-800",
};
export function SentimentTag({ value }: { value: string }) {
  return <span className={cn("text-[11px] font-medium capitalize", SENT_STYLE[value] ?? "text-zinc-500")}>{value}</span>;
}

export function Tag({ children, tone = "zinc" }: { children: React.ReactNode; tone?: "zinc" | "blue" | "red" | "amber" | "green" }) {
  const tones = {
    zinc: "bg-zinc-100 text-zinc-700",
    blue: "bg-[#F3F4F6] text-gray-800 ring-1 ring-inset ring-gray-200",
    red: "bg-red-50 text-red-700",
    amber: "bg-amber-50 text-amber-800",
    green: "bg-green-50 text-green-800",
  };
  return <span className={cn(base, tone === "blue" ? "font-mono font-normal" : "font-normal", tones[tone])}>{children}</span>;
}
