import Link from "next/link";
import {
  AlarmClock,
  ArrowRight,
  Copy,
  FileText,
  GitMerge,
  Inbox,
  KanbanSquare,
  MessageSquareText,
  Radar,
  ShieldCheck,
  Sparkles,
  Gauge,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { DemoButton } from "@/components/auth/forms";

/*
 * Landing page. Palette: white #FFFFFF surfaces, forest green #166534 primary/brand/resolved,
 * deep red #B91C1C critical/breach, charcoal #111827 text, soft gray #F3F4F6 secondary surfaces.
 */

const STEPS = [
  {
    icon: Inbox,
    title: "Bring your emails in",
    body: "Paste a single email, upload a CSV or JSON export, or load the sample inbox to see it work.",
  },
  {
    icon: Sparkles,
    title: "ResolveIQ sorts every email",
    body: "Each email gets a category, an urgency, a sentiment and its order or account IDs, with the reasoning shown.",
  },
  {
    icon: KanbanSquare,
    title: "Your team works the board",
    body: "Tickets move from New to Draft Ready, Ticket Created and Resolved, each with a live SLA countdown.",
  },
];

const FEATURES = [
  {
    icon: GitMerge,
    title: "Follow-ups find their ticket",
    body: "“Still waiting??” under a new subject joins the original ticket. Emails from different customers are never merged.",
  },
  {
    icon: Copy,
    title: "Duplicates stop at the door",
    body: "The same email sent twice creates one ticket. Every suppressed copy is logged, never silently dropped.",
  },
  {
    icon: AlarmClock,
    title: "SLAs that escalate themselves",
    body: "Deadlines by category and urgency. At-risk and breached tickets move up automatically, and a follow-up never resets the clock.",
  },
  {
    icon: Gauge,
    title: "Urgency by impact, not tone",
    body: "An angry note about a font colour stays low. A polite note saying nobody can pay goes straight to critical.",
  },
  {
    icon: Radar,
    title: "Outages spotted early",
    body: "When several customers report the same failure, their tickets are linked into one incident, while each customer keeps their own ticket.",
  },
  {
    icon: MessageSquareText,
    title: "Autopilot for routine emails",
    body: "Known questions are answered, small refunds approved and fixed tickets closed automatically. Anything unusual stops and waits for a person, with the reasons shown.",
  },
];

const SAFETY = [
  "AI suggests; deterministic rules decide ticket status, SLAs and merges.",
  "Instructions hidden inside an email are detected and ignored.",
  "If the AI is unavailable, a rules engine keeps triaging and labels its work.",
  "Every decision comes with a reason an agent can read and override.",
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-white text-[#111827]">
      {/* Navigation */}
      <header className="sticky top-0 z-30 border-b border-[#F3F4F6] bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Logo />
          <nav className="hidden items-center gap-7 text-sm text-gray-600 md:flex" aria-label="Page sections">
            <a href="#how" className="hover:text-[#111827]">
              How it works
            </a>
            <a href="#features" className="hover:text-[#111827]">
              Features
            </a>
            <a href="#safety" className="hover:text-[#111827]">
              Safety
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="inline-flex h-9 items-center rounded-md px-3 text-sm font-medium text-[#111827] hover:bg-[#F3F4F6]">
              Log in
            </Link>
            <Link href="/register" className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#166534] px-4 text-sm font-medium text-white hover:bg-[#14532d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#166534]/40 focus-visible:ring-offset-2">
              Create account
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-16 md:pt-24 lg:grid-cols-[1.05fr_1fr]">
          <div>
            <p className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-[#F3F4F6] px-3 py-1 text-xs font-medium text-[#166534]">
              <ShieldCheck className="h-3.5 w-3.5" /> Email triage for customer support teams
            </p>
            <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight md:text-5xl">Every customer email, sorted before you open it.</h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-gray-600">
              ResolveIQ reads your support inbox, turns each email into a prioritised ticket, merges follow-ups into the right conversation, and escalates anything about to miss its SLA.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <div className="w-auto">
                <DemoButton primary label="Try the live demo" className="h-11 px-5 text-[15px]" />
              </div>
              <Link href="/register" className="inline-flex h-11 items-center gap-2 rounded-md border border-gray-200 px-5 text-[15px] font-medium text-[#111827] hover:bg-[#F3F4F6]">
                Create a company account <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
          <BoardPreview />
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-16 bg-[#F3F4F6] py-20">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="text-3xl font-semibold tracking-tight">How it works</h2>
            <p className="mt-2 max-w-2xl text-gray-600">From a messy inbox to a working queue in three steps.</p>
            <ol className="mt-10 grid gap-5 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title} className="rounded-xl bg-white p-6">
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#166534] text-sm font-semibold text-white">{i + 1}</span>
                    <s.icon className="h-5 w-5 text-[#166534]" aria-hidden />
                  </div>
                  <h3 className="mt-4 text-lg font-semibold">{s.title}</h3>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-gray-600">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-16 py-20">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="text-3xl font-semibold tracking-tight">What ResolveIQ handles for you</h2>
            <p className="mt-2 max-w-2xl text-gray-600">The repetitive judgement calls of a support inbox, done consistently and explained every time.</p>
            <div className="mt-10 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((f) => (
                <div key={f.title}>
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#F3F4F6]">
                    <f.icon className="h-5 w-5 text-[#166534]" aria-hidden />
                  </div>
                  <h3 className="mt-4 text-base font-semibold">{f.title}</h3>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-gray-600">{f.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Safety */}
        <section id="safety" className="scroll-mt-16 border-y border-[#F3F4F6] bg-white py-20">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 lg:grid-cols-[1fr_1.2fr]">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight">AI assists. Rules decide.</h2>
              <p className="mt-3 text-gray-600">Customer emails are untrusted input. ResolveIQ uses AI to read them, never to take actions on its own.</p>
            </div>
            <ul className="space-y-4">
              {SAFETY.map((s) => (
                <li key={s} className="flex items-start gap-3 rounded-lg bg-[#F3F4F6] px-4 py-3.5">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#166534]" aria-hidden />
                  <span className="text-[15px] leading-relaxed">{s}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Final CTA */}
        <section className="py-20">
          <div className="mx-auto max-w-3xl px-5 text-center">
            <h2 className="text-3xl font-semibold tracking-tight">See your inbox sorted.</h2>
            <p className="mt-3 text-gray-600">Open the demo workspace and watch follow-ups merge, duplicates disappear and SLA breaches escalate. Or create an account for your own team.</p>
            <div className="mx-auto mt-7 flex max-w-md flex-col gap-3 sm:flex-row">
              <DemoButton primary label="Try the live demo" className="h-11 text-[15px]" />
              <Link href="/register" className="inline-flex h-11 w-full items-center justify-center rounded-md border border-gray-200 px-5 text-[15px] font-medium text-[#111827] hover:bg-[#F3F4F6]">
                Create a company account
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#F3F4F6] py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 text-sm text-gray-500">
          <Logo small />
          <span className="flex items-center gap-1.5">
            <FileText className="h-4 w-4" aria-hidden /> Built for HackIgnite 1.0 · Problem statement PS01
          </span>
        </div>
      </footer>
    </div>
  );
}

/** Illustrative mini board (static example content, not live data). */
function BoardPreview() {
  const columns: Array<{ name: string; cards: Array<{ id: string; title: string; tag: string; sla: string; tone: "red" | "green" | "gray"; note?: string }> }> = [
    {
      name: "New",
      cards: [
        { id: "TKT-0055", title: "Entire team cannot log in", tag: "Critical", sla: "SLA breached", tone: "red" },
        { id: "TKT-0020", title: "Charged twice for ORD-58213", tag: "High", sla: "3 emails merged", tone: "gray", note: "merge" },
      ],
    },
    {
      name: "Draft Ready",
      cards: [{ id: "TKT-0031", title: "Refund for cancelled order", tag: "Medium", sla: "18h left", tone: "gray" }],
    },
    {
      name: "Resolved",
      cards: [{ id: "TKT-0012", title: "Export gives empty CSV", tag: "Resolved", sla: "Within SLA", tone: "green" }],
    },
  ];
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-3 shadow-[0_20px_50px_-20px_rgba(17,24,39,0.25)]" role="img" aria-label="Example of the ResolveIQ action board: tickets in New, Draft Ready and Resolved columns with SLA status">
      <div className="mb-3 flex items-center gap-1.5 px-1" aria-hidden>
        <span className="h-2.5 w-2.5 rounded-full bg-gray-200" />
        <span className="h-2.5 w-2.5 rounded-full bg-gray-200" />
        <span className="h-2.5 w-2.5 rounded-full bg-gray-200" />
        <span className="ml-2 text-xs font-medium text-gray-500">Action board</span>
      </div>
      <div className="grid grid-cols-3 gap-2" aria-hidden>
        {columns.map((c) => (
          <div key={c.name} className="min-h-[260px] rounded-lg bg-[#F3F4F6] p-2">
            <div className="mb-2 px-1 text-xs font-semibold text-gray-700">
              {c.name} <span className="font-normal text-gray-400">{c.cards.length}</span>
            </div>
            <div className="space-y-2">
              {c.cards.map((k) => (
                <div key={k.id} className={`rounded-md border bg-white p-2.5 ${k.tone === "red" ? "border-gray-200 border-l-[3px] border-l-[#B91C1C]" : "border-gray-200"}`}>
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-[10px] text-gray-500">{k.id}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        k.tone === "red" ? "bg-[#B91C1C]/10 text-[#B91C1C]" : k.tone === "green" ? "bg-[#166534]/10 text-[#166534]" : "bg-[#F3F4F6] text-gray-700"
                      }`}
                    >
                      {k.tag}
                    </span>
                  </div>
                  <div className="mt-1 text-[12px] font-medium leading-snug">{k.title}</div>
                  <div className={`mt-1.5 flex items-center gap-1 text-[10px] font-medium ${k.tone === "red" ? "text-[#B91C1C]" : k.tone === "green" ? "text-[#166534]" : "text-gray-500"}`}>
                    {k.note === "merge" ? <GitMerge className="h-3 w-3" /> : <AlarmClock className="h-3 w-3" />}
                    {k.sla}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
