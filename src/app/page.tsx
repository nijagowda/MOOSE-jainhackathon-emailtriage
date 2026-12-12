import Link from "next/link";
import {
  ArrowRight,
  Ban,
  Bot,
  CheckCircle2,
  CircleHelp,
  Copy,
  FileText,
  GitMerge,
  Hourglass,
  Inbox,
  MailCheck,
  Radar,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  Gauge,
  Compass,
  Terminal,
  UserRound,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { DemoButton } from "@/components/auth/forms";
import { TourButton } from "@/components/tour";

/*
 * Landing page, in the same look as the app: forest-green gradient hero, white rounded cards,
 * short visible copy with the detail revealed on hover.
 */

const STEPS = [
  { icon: Inbox, title: "An email arrives", body: "Pasted, uploaded, or streamed in live." },
  { icon: Sparkles, title: "It's understood", body: "Type, urgency, mood and order IDs, with reasons." },
  { icon: Bot, title: "Autopilot handles it", body: "Or hands it to you with everything prepared." },
];

const FEATURES = [
  { icon: GitMerge, title: "Follow-ups find their ticket", short: "One thread per problem.", body: "“Still waiting??” under a new subject joins the original ticket. Emails from different customers are never merged." },
  { icon: Copy, title: "Duplicates stop at the door", short: "Same email twice, one ticket.", body: "Every suppressed copy is logged, never silently dropped." },
  { icon: Hourglass, title: "Deadlines that escalate", short: "Nothing slips quietly.", body: "Reply deadlines by type and urgency. Due-soon and overdue tickets move up automatically, and a follow-up never resets the clock." },
  { icon: Gauge, title: "Urgency by impact", short: "Not by tone.", body: "An angry note about a font colour stays low. A polite note saying nobody can pay goes straight to critical." },
  { icon: Radar, title: "Outages spotted early", short: "Many reports, one incident.", body: "When several customers report the same failure, Operations gets one incident and can update everyone at once." },
  { icon: ReceiptText, title: "Refunds within policy", short: "Checked, approved, explained.", body: "Small refunds on recent orders the customer owns are approved automatically. Anything else waits for one click." },
];

const SAFETY = [
  { title: "AI reads, rules decide", body: "Statuses, deadlines, merges and refunds are decided by deterministic code, never by the model." },
  { title: "Hidden instructions ignored", body: "Text that tries to instruct the AI is detected; those emails can only be decided by a person." },
  { title: "Works without AI", body: "If Gemini and Groq are both down, the built-in rules keep triaging and label their work." },
  { title: "Every action undoable", body: "Each decision shows its reasons, and anything autopilot did can be undone with one click." },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-white text-zinc-900">
      <header className="sticky top-0 z-30 border-b border-zinc-100 bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Logo />
          <nav className="hidden items-center gap-1 text-[14px] text-zinc-600 md:flex" aria-label="Page sections">
            {[
              ["#how", "How it works"],
              ["#features", "Features"],
              ["#agents", "AI agents"],
              ["#safety", "Safety"],
            ].map(([h, l]) => (
              <a key={h} href={h} className="rounded-full px-3 py-1.5 transition hover:bg-zinc-100 hover:text-zinc-900">
                {l}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="inline-flex h-9 items-center whitespace-nowrap rounded-full px-3 text-[14px] font-medium text-zinc-800 transition hover:bg-zinc-100">
              Log in
            </Link>
            <Link href="/register" className="inline-flex h-9 items-center whitespace-nowrap rounded-full bg-green-800 px-4 text-[14px] font-medium text-white transition hover:bg-green-900">
              <span className="sm:hidden">Sign up</span>
              <span className="hidden sm:inline">Create account</span>
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="px-3 pt-3 md:px-5 md:pt-5">
          <div className="relative mx-auto max-w-7xl overflow-hidden rounded-[28px] bg-gradient-to-br from-[#0b3b22] via-[#125a32] to-[#1b7a44] text-white">
            <div aria-hidden className="pointer-events-none absolute -right-24 -top-32 h-[28rem] w-[28rem] rounded-full bg-white/5" />
            <div aria-hidden className="pointer-events-none absolute -bottom-40 left-1/4 h-80 w-80 rounded-full bg-white/5" />
            <div data-tour="hero" className="relative mx-auto grid max-w-6xl items-center gap-12 px-6 py-16 md:px-10 md:py-24 lg:grid-cols-[1.05fr_1fr] [&>*]:min-w-0">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold text-green-50">
                  <Sparkles className="h-3.5 w-3.5" /> AI email triage for support teams
                </span>
                <h1 className="mt-5 text-4xl font-semibold leading-[1.05] tracking-tight md:text-6xl">
                  Your support inbox,
                  <br />
                  <span className="text-green-200">on autopilot.</span>
                </h1>
                <p className="mt-5 max-w-lg text-lg leading-relaxed text-green-50/80">Routine emails get answered, refunded and closed. You only see the ones that really need a person.</p>
                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <div>
                    <DemoButton light label="Try the live demo" className="h-12 px-6 text-[15px]" />
                  </div>
                  <Link href="/register" className="inline-flex h-12 items-center gap-2 rounded-full px-5 text-[15px] font-medium text-white ring-1 ring-white/30 transition hover:bg-white/10">
                    Create a company account <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
                <TourButton className="mt-5 inline-flex items-center gap-2 rounded-full bg-white/10 py-1.5 pl-1.5 pr-4 text-[14px] font-medium text-green-50 ring-1 ring-white/20 transition hover:bg-white/20">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-green-300 text-green-950">
                    <Compass className="h-4 w-4" />
                  </span>
                  New here? Take the 3-minute guided tour
                </TourButton>
              </div>
              <MissionPreview />
            </div>
          </div>
        </section>

        {/* Facts strip: true statements about the product, not marketing metrics. */}
        <section className="mx-auto max-w-6xl px-5 py-12">
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ["4", "email types", "Bug, refund, question and spam"],
              ["3", "layers of reading", "Gemini, then Groq, then built-in rules"],
              ["13", "agent tools", "For Claude Code, Cursor or Claude Desktop over MCP"],
              ["0", "actions by the AI alone", "Every action is decided by rules or a person"],
            ].map(([n, l, d]) => (
              <div key={l} className="group relative rounded-2xl bg-zinc-50 px-5 py-4 transition hover:bg-zinc-100">
                <dt className="text-[13px] text-zinc-500">{l}</dt>
                <dd className="mt-0.5 text-3xl font-semibold tracking-tight text-zinc-900 tabular">{n}</dd>
                <span role="tooltip" className="pointer-events-none absolute left-4 right-4 top-full z-10 mt-1.5 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-[12px] text-white opacity-0 shadow-lg transition group-hover:opacity-100">
                  {d}
                </span>
              </div>
            ))}
          </dl>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-20 py-16">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="text-center text-3xl font-semibold tracking-tight md:text-4xl">How it works</h2>
            <ol className="relative mt-12 grid gap-6 md:grid-cols-3">
              <span aria-hidden className="absolute left-[16.6%] right-[16.6%] top-7 hidden h-px bg-gradient-to-r from-green-200 via-green-600 to-green-200 md:block" />
              {STEPS.map((s, i) => (
                <li key={s.title} className="relative flex flex-col items-center text-center">
                  <span className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-green-800 shadow-md ring-1 ring-zinc-200">
                    <s.icon className="h-6 w-6" aria-hidden />
                    <span className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-green-800 text-[11px] font-semibold text-white">{i + 1}</span>
                  </span>
                  <h3 className="mt-4 text-lg font-semibold">{s.title}</h3>
                  <p className="mt-1 text-[15px] text-zinc-500">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Features: short line visible, the detail appears on hover. */}
        <section id="features" className="scroll-mt-20 bg-zinc-50 py-20">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">The judgement calls, handled.</h2>
            <p className="mt-2 text-zinc-500">Hover a card for the detail.</p>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((f) => (
                <div key={f.title} tabIndex={0} className="group relative overflow-hidden rounded-2xl bg-white p-6 ring-1 ring-zinc-200 transition hover:-translate-y-1 hover:shadow-xl hover:ring-zinc-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-700">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-green-50 text-green-800 transition group-hover:bg-green-800 group-hover:text-white">
                    <f.icon className="h-5 w-5" aria-hidden />
                  </span>
                  <h3 className="mt-4 text-[17px] font-semibold">{f.title}</h3>
                  {/* Both lines share one grid cell, so the card is tall enough for the longer one and they swap in place. */}
                  <div className="mt-1 grid">
                    <p className="col-start-1 row-start-1 text-[14px] text-zinc-500 transition group-hover:opacity-0 group-focus:opacity-0">{f.short}</p>
                    <p className="col-start-1 row-start-1 translate-y-1 text-[13px] leading-relaxed text-zinc-700 opacity-0 transition group-hover:translate-y-0 group-hover:opacity-100 group-focus:translate-y-0 group-focus:opacity-100">{f.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* AI agents over MCP */}
        <section id="agents" className="scroll-mt-20 py-20">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 lg:grid-cols-2 [&>*]:min-w-0">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-3 py-1 text-[12px] font-semibold text-violet-800 ring-1 ring-violet-200">
                <Bot className="h-3.5 w-3.5" /> Model Context Protocol
              </span>
              <h2 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">Bring your own AI agent.</h2>
              <p className="mt-3 max-w-md text-[17px] leading-relaxed text-zinc-500">Connect Claude Code, Cursor or Claude Desktop with one key. Your agent clears the queue under the same rules as your team.</p>
              <ul className="mt-6 space-y-2.5 text-[15px]">
                {["Same rights as a person on its team", "Every action labelled “via” the agent and undoable", "Customer text is passed as untrusted"].map((x) => (
                  <li key={x} className="flex items-center gap-2.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-green-700" /> {x}
                  </li>
                ))}
              </ul>
            </div>
            <AgentPreview />
          </div>
        </section>

        {/* Safety */}
        <section id="safety" className="scroll-mt-20 bg-zinc-50 py-20">
          <div className="mx-auto max-w-6xl px-5">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-green-800 text-white">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">Safe by design.</h2>
            </div>
            <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {SAFETY.map((s) => (
                <div key={s.title} className="rounded-2xl bg-white p-5 ring-1 ring-zinc-200">
                  <h3 className="text-[15px] font-semibold">{s.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-500">{s.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="px-3 py-16 md:px-5">
          <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[28px] bg-gradient-to-br from-[#0b3b22] via-[#125a32] to-[#1b7a44] px-6 py-14 text-center text-white">
            <div aria-hidden className="pointer-events-none absolute -left-20 -top-24 h-72 w-72 rounded-full bg-white/5" />
            <h2 className="relative text-3xl font-semibold tracking-tight md:text-4xl">Watch an inbox clear itself.</h2>
            <p className="relative mx-auto mt-3 max-w-md text-green-50/80">Open the demo and start the live inbox. No sign-up needed.</p>
            <div className="relative mx-auto mt-7 flex max-w-md flex-col gap-3 sm:flex-row">
              <DemoButton light label="Try the live demo" className="h-12 text-[15px]" />
              <Link href="/register" className="inline-flex h-12 w-full items-center justify-center rounded-full px-5 text-[15px] font-medium text-white ring-1 ring-white/30 transition hover:bg-white/10">
                Create an account
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-100 py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 text-sm text-zinc-500">
          <Logo small />
          <span className="flex items-center gap-1.5">
            <FileText className="h-4 w-4" aria-hidden /> Built for HackIgnite 1.0 · PS01
          </span>
        </div>
      </footer>
    </div>
  );
}

/** Illustrative Mission Control card (static example content, not live data). */
function MissionPreview() {
  const r = 46;
  const c = 2 * Math.PI * r;
  const feed = [
    { icon: MailCheck, tone: "bg-green-50 text-green-800", text: "Answered “Where is my order?” from a help article" },
    { icon: ReceiptText, tone: "bg-green-50 text-green-800", text: "Refunded $35.00 for ORD-71201 within policy" },
    { icon: GitMerge, tone: "bg-zinc-100 text-zinc-600", text: "Merged a follow-up into TKT-0511" },
    { icon: Ban, tone: "bg-zinc-100 text-zinc-600", text: "Filtered a phishing email as spam" },
  ];
  return (
    <div className="relative" role="img" aria-label="Example of ResolveIQ Mission Control: most emails handled automatically, one refund waiting for approval">
      <div className="rounded-3xl bg-white p-4 pb-24 text-zinc-900 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.45)]" aria-hidden>
        <div className="flex items-center gap-4 rounded-2xl bg-gradient-to-br from-[#0b3b22] to-[#1b7a44] p-4 text-white">
          <div className="relative h-24 w-24 shrink-0">
            <svg viewBox="0 0 110 110" className="h-full w-full -rotate-90">
              <circle cx="55" cy="55" r={r} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="9" />
              <circle cx="55" cy="55" r={r} fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${0.81 * c} ${c}`} />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-xl font-semibold">81%</span>
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-green-100/80">Autopilot</div>
            <div className="text-lg font-semibold leading-tight">21 of 26 emails needed no person</div>
          </div>
        </div>
        <ul className="mt-3 space-y-1">
          {feed.map((f) => (
            <li key={f.text} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5">
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${f.tone}`}>
                <f.icon className="h-3 w-3" />
              </span>
              <span className="truncate text-[13px] text-zinc-700">{f.text}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="absolute -bottom-6 -left-4 w-64 rounded-2xl bg-white p-3.5 text-zinc-900 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.4)] ring-1 ring-zinc-200 md:-left-10" aria-hidden>
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800 ring-1 ring-inset ring-amber-200">
          <CircleHelp className="h-3 w-3" /> Needs you
        </span>
        <div className="mt-1.5 text-[13px] font-semibold leading-snug">Refund $640 for ORD-71212?</div>
        <div className="mt-1 flex items-center gap-1 text-[11px] text-zinc-500">
          <UserRound className="h-3 w-3" /> Over the $100 auto-refund limit
        </div>
        <div className="mt-2.5 flex gap-1.5">
          <span className="rounded-full bg-green-800 px-2.5 py-1 text-[11px] font-medium text-white">Approve refund</span>
          <span className="rounded-full px-2.5 py-1 text-[11px] font-medium text-zinc-600 ring-1 ring-zinc-200">Decline</span>
        </div>
      </div>
    </div>
  );
}

/** Illustrative terminal: connecting an agent and asking it to clear the queue (static example). */
function AgentPreview() {
  return (
    <div className="overflow-hidden rounded-3xl bg-zinc-950 text-[13px] shadow-[0_30px_80px_-25px_rgba(0,0,0,0.5)] ring-1 ring-zinc-800" role="img" aria-label="Example terminal: an AI agent connects to ResolveIQ and clears the queue">
      <div className="flex items-center gap-1.5 border-b border-zinc-800 px-4 py-3" aria-hidden>
        <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
        <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
        <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
        <span className="ml-2 inline-flex items-center gap-1 text-[11px] text-zinc-500">
          <Terminal className="h-3 w-3" /> terminal
        </span>
      </div>
      <div className="space-y-3 p-5 font-mono leading-relaxed" aria-hidden>
        <p className="text-zinc-400">
          <span className="text-green-400">$</span> claude mcp add --transport http resolveiq …/api/mcp
        </p>
        <p className="text-zinc-100">
          <span className="text-violet-300">&gt;</span> clear my ResolveIQ queue, refunds up to $700
        </p>
        <div className="space-y-1.5 border-l-2 border-zinc-800 pl-3 text-zinc-400">
          <p>
            <span className="text-zinc-500">list_needs_you</span> → 4 items
          </p>
          <p>
            <span className="text-zinc-500">lookup_order</span> ORD-71212 → $640, 19 days, owner matches
          </p>
          <p className="text-green-400">
            <span className="text-zinc-500">approve_action</span> → refund issued, customer told
          </p>
          <p className="text-amber-300">
            <span className="text-zinc-500">skip</span> → hidden instructions found, left for a person
          </p>
        </div>
      </div>
    </div>
  );
}
