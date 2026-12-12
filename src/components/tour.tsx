"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Compass, ListChecks, MousePointerClick, X } from "lucide-react";

/*
 * Guided product tour: landing page → sign-up → log in → every screen of the app.
 * It spotlights the real element on each page (found by CSS selector) and moves between pages by itself.
 * The step is kept in sessionStorage, so it survives the full page loads of signing in.
 */

interface Step {
  id: string;
  chapter: string;
  path: string;
  hash?: string;
  /** CSS selectors tried in order; the first one on the page is spotlit. None = a centred card. */
  target?: string[];
  /** Spotlight the target's ancestor this many levels up. */
  up?: number;
  title: string;
  body: ReactNode;
  /** A button that clicks the target for the visitor (used to open the demo). */
  clickLabel?: string;
  /** The step finishes on its own when this page opens. */
  advanceOn?: string;
}

const STEPS: Step[] = [
  {
    id: "welcome",
    chapter: "Welcome",
    path: "/",
    title: "Welcome to ResolveIQ",
    body: (
      <>
        ResolveIQ reads every customer email, sorts it into <b>Bug</b>, <b>Refund</b>, <b>Question</b> or <b>Spam</b>, and lets an autopilot handle the routine ones.
        <br />
        <br />
        This tour takes about 3 minutes: the website, signing up, then every screen of the app.
      </>
    ),
  },
  { id: "hero", chapter: "Website", path: "/", target: ['[data-tour="hero"]'], title: "The promise", body: "Support teams drown in email. ResolveIQ answers, refunds and closes routine emails by itself, and hands people only the ones that need judgement." },
  { id: "facts", chapter: "Website", path: "/", target: ["main dl"], title: "Plain facts, no hype", body: "4 email types, 3 layers of reading (Gemini, then Groq, then built-in rules), 13 tools for AI agents, and no action ever taken by the AI alone. Hover a box for more." },
  { id: "how", chapter: "Website", path: "/", target: ["#how"], title: "How it works", body: "An email arrives. AI reads it: type, urgency, mood and order numbers, each with its reasons. Then autopilot acts, or prepares everything for a person." },
  { id: "features", chapter: "Website", path: "/", target: ["#features"], title: "The hard parts, handled", body: "Follow-ups join their ticket, duplicates stop at the door, deadlines escalate, urgency follows impact not tone, outages are spotted, refunds stay within policy. Hover a card for detail." },
  { id: "agents", chapter: "Website", path: "/", target: ["#agents"], title: "Bring your own AI agent", body: "Connect Claude Code, Cursor or Claude Desktop with one key. The agent works under the same rules as your team, and every action it takes is labelled and undoable." },
  { id: "safety", chapter: "Website", path: "/", target: ["#safety"], title: "Safe by design", body: "The AI only reads. Statuses, refunds and merges are decided by rules. Emails that try to give the AI instructions always go to a person." },
  {
    id: "register",
    chapter: "Sign up & log in",
    path: "/register",
    target: ["main form", '[data-tour="signed-in"]'],
    title: "Create a company account",
    body: (
      <>
        Each company gets its own private workspace: its emails and tickets are never shared with another company. The person who signs up becomes its admin.
        <br />
        <br />
        <span className="text-zinc-500">For this tour we&apos;ll use the demo, so there&apos;s no need to sign up now.</span>
      </>
    ),
  },
  { id: "login", chapter: "Sign up & log in", path: "/login", target: ["main form", '[data-tour="signed-in"]'], title: "Log in", body: "Team members log in with their work email and password. Later, switching to the Operations team asks for the password again." },
  {
    id: "demo",
    chapter: "Sign up & log in",
    path: "/login",
    target: ['[data-tour="signed-in"] a', '[data-tour="demo-button"]'],
    title: "Open the demo workspace",
    body: "Click the highlighted button. It opens a shared demo company with a sample inbox, with no sign-up needed.",
    clickLabel: "Open it for me",
    advanceOn: "/mission",
  },
  { id: "mission", chapter: "Mission Control", path: "/mission", target: ['[data-tour="mc-hero"]'], title: "Mission Control", body: "Your home screen. The ring shows the share of emails handled with no person, and the line below says what autopilot did." },
  {
    id: "autopilot",
    chapter: "Mission Control",
    path: "/mission",
    target: ['main button[role="switch"]'],
    title: "The autopilot switch",
    body: (
      <>
        <b>On:</b> routine emails are replied to, refunded and closed automatically, within the rules you set.
        <br />
        <b>Paused:</b> everything is still sorted, but people send every reply.
        <br />
        <br />
        Turn it on for the demo.
      </>
    ),
  },
  { id: "live", chapter: "Mission Control", path: "/mission", target: ['button[title^="A scripted inbox"]'], title: "Live inbox", body: "Plays a scripted inbox of 26 emails, one every few seconds, so you can watch each one get handled in real time." },
  {
    id: "needs",
    chapter: "Mission Control",
    path: "/mission",
    target: ['section[aria-label="Needs you"]'],
    title: "Needs you",
    body: "Only the decisions autopilot won't make alone, like a refund over the limit or an order that belongs to someone else. Hover “More” for the reasons and order details, then approve or decline. Keys: J / K move, A approve, D decline.",
  },
  { id: "feed", chapter: "Mission Control", path: "/mission", target: ['section[aria-label="Autopilot activity"]'], title: "What autopilot did", body: "Every automatic action, newest first. Hover a row for the reasons and the reply sent, and Undo reverses it. A purple robot icon means an AI agent did it." },
  { id: "inbox-add", chapter: "Inbox", path: "/inbox", target: ['button[title="Paste a single raw email"]'], up: 1, title: "Bring emails in", body: "Paste one email, upload a JSON, CSV or .eml file, or load the 104-email sample. An email sent twice is stored once." },
  { id: "inbox-list", chapter: "Inbox", path: "/inbox", target: ['[aria-label="Type of email"]'], up: 2, title: "Every email, read and sorted", body: "Each row shows the type, urgency and ticket. Hover a row for the AI's summary. An arrow marks a follow-up; a shield marks an email that tried to instruct the AI." },
  { id: "board-views", chapter: "Action Board", path: "/board", target: ['[aria-label="Quick views"]'], title: "The Action Board", body: "Tickets move from New to Replied or In progress, then Resolved. Quick views jump straight to Overdue, Due soon, Wrote again or Outage." },
  {
    id: "board-cols",
    chapter: "Action Board",
    path: "/board",
    target: ['[data-tour="board-columns"]'],
    title: "Deadlines you can see",
    body: "Each card shows its reply deadline with an hourglass and a bar that turns amber, then red. Overdue tickets escalate on their own, and a follow-up never resets the clock. Hover a card for its summary.",
  },
  { id: "dashboard", chapter: "Dashboard", path: "/dashboard", target: ['[data-tour="dash-hero"]'], title: "Dashboard", body: "The day at a glance: what was handled, what's waiting, how many replies were on time, and the most urgent tickets to open next." },
  {
    id: "ops",
    chapter: "Operations",
    path: "/operations",
    target: ['[id^="inc-"]', '[aria-label="Bug status"]'],
    title: "Operations: outages",
    body: "When several customers report the same failure within hours, their tickets are linked into one incident, never merged. Operations fixes it once and updates everyone with a single reply.",
  },
  {
    id: "team",
    chapter: "Teams & demo clock",
    path: "/operations",
    target: ['[aria-label="Working as team"]'],
    title: "Two teams",
    body: "Support talks to customers. Operations owns outage tickets, which are read-only for Support. In a company account, switching to Operations asks for the password and lasts 30 minutes.",
  },
  { id: "clock", chapter: "Teams & demo clock", path: "/operations", target: ['button[aria-label="Reset demo clock"]'], up: 2, title: "The demo clock", body: "Move time forward by an hour, three hours or a day to watch deadlines pass and tickets escalate, without waiting. The reset button brings back real time." },
  {
    id: "settings",
    chapter: "Settings & agents",
    path: "/settings",
    hash: "autopilot",
    target: ['[aria-label="Settings sections"]'],
    title: "Settings",
    body: "Autopilot: what it may do alone, such as the refund limit. Deadlines: reply time per email type. Rules: escalation and thread matching. System: AI connection test and demo reset.",
  },
  {
    id: "keys",
    chapter: "Settings & agents",
    path: "/settings",
    hash: "agents",
    target: ['[data-tour="agent-keys"]'],
    title: "Connect an AI agent",
    body: "Create a key, paste the command into Claude Code, and ask it to “clear my ResolveIQ queue”. The agent gets 13 tools and follows the same rules. A read-only key can only look.",
  },
  {
    id: "done",
    chapter: "Finish",
    path: "/mission",
    title: "You've seen it all",
    body: "To show it off: turn autopilot on, press Start live inbox, and watch the queue clear itself. The proof checklist ticks off each required moment as it happens.",
  },
];

const KEY = "riq-tour";
const EVT = "riq-tour-change";
export const OPEN_CHECKLIST_EVENT = "riq-open-checklist";

/** Starts the tour at the beginning, or at a step id. */
export function startTour(at?: string) {
  const i = Math.max(0, at ? STEPS.findIndex((s) => s.id === at) : 0);
  sessionStorage.setItem(KEY, String(i));
  window.dispatchEvent(new Event(EVT));
}

function setStep(i: number | null) {
  if (i == null) sessionStorage.removeItem(KEY);
  else sessionStorage.setItem(KEY, String(i));
  window.dispatchEvent(new Event(EVT));
}

const subscribe = (cb: () => void) => {
  window.addEventListener(EVT, cb);
  return () => window.removeEventListener(EVT, cb);
};
const getStep = () => sessionStorage.getItem(KEY);

type Box = { top: number; left: number; width: number; height: number };
const CARD_W = 340;

export function Tour() {
  const raw = useSyncExternalStore(subscribe, getStep, () => null);
  const index = raw == null ? null : Math.min(Math.max(0, Number(raw) || 0), STEPS.length - 1);
  if (index == null) return null;
  return <TourStep key={index} index={index} />;
}

function findTarget(step: Step): HTMLElement | null {
  for (const sel of step.target ?? []) {
    let el = document.querySelector<HTMLElement>(sel);
    if (!el) continue;
    for (let i = 0; i < (step.up ?? 0) && el.parentElement; i++) el = el.parentElement;
    return el;
  }
  return null;
}

function TourStep({ index }: { index: number }) {
  const step = STEPS[index];
  const path = usePathname();
  const router = useRouter();
  const [box, setBox] = useState<Box | null>(null);
  const [view, setView] = useState({ w: 1280, h: 800, card: 250 });
  const cardRef = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  const navigated = useRef(false);
  const onPage = path === step.path;

  const go = useCallback((i: number) => setStep(Math.max(0, Math.min(STEPS.length - 1, i))), []);
  const close = useCallback(() => setStep(null), []);

  // Move to the step's page (and settings tab). App pages bounce a signed-out visitor to /login: go back to the demo step then.
  useEffect(() => {
    if (step.advanceOn && path === step.advanceOn) {
      go(index + 1);
      return;
    }
    const appStep = index > STEPS.findIndex((s) => s.id === "demo");
    if (appStep && path.startsWith("/login")) {
      go(STEPS.findIndex((s) => s.id === "demo"));
      return;
    }
    if (!onPage) {
      if (!navigated.current) {
        navigated.current = true;
        router.push(step.path + (step.hash ? `#${step.hash}` : ""));
      }
      return;
    }
    if (step.hash && window.location.hash !== `#${step.hash}`) window.location.hash = step.hash;
  }, [path, onPage, step, index, go, router]);

  // Track the target's position (pages load their data after render, so keep looking).
  useEffect(() => {
    if (!onPage) return;
    const measure = () => {
      const ch = cardRef.current?.offsetHeight ?? 250;
      setView((v) => (v.w === window.innerWidth && v.h === window.innerHeight && v.card === ch ? v : { w: window.innerWidth, h: window.innerHeight, card: ch }));
      const el = findTarget(step);
      if (!el) {
        setBox(null);
        return;
      }
      if (!scrolled.current) {
        scrolled.current = true;
        const r0 = el.getBoundingClientRect();
        if (r0.top < 70 || r0.bottom > window.innerHeight - 40) el.scrollIntoView({ block: r0.height > window.innerHeight * 0.7 ? "start" : "center", behavior: "smooth" });
      }
      const r = el.getBoundingClientRect();
      setBox((b) => (b && Math.abs(b.top - r.top) < 1 && Math.abs(b.left - r.left) < 1 && Math.abs(b.width - r.width) < 1 && Math.abs(b.height - r.height) < 1 ? b : { top: r.top, left: r.left, width: r.width, height: r.height }));
    };
    const t0 = setTimeout(measure, 0);
    const t = setInterval(measure, 200);
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    return () => {
      clearTimeout(t0);
      clearInterval(t);
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
    };
  }, [onPage, step]);

  // Keyboard: arrows move, Escape closes.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight" && !step.advanceOn) go(index + 1);
      else if (e.key === "ArrowLeft") go(index - 1);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [index, step, go, close]);

  // Spotlight clipped to the viewport, with a little breathing room.
  const pad = 8;
  const spot = box && {
    top: Math.max(6, box.top - pad),
    left: Math.max(6, box.left - pad),
    right: Math.min(view.w - 6, box.left + box.width + pad),
    bottom: Math.min(view.h - 6, box.top + box.height + pad),
  };
  const visible = spot && spot.bottom > spot.top + 10 && spot.right > spot.left + 10;

  // Card placement: below, above, right, left of the spotlight, else bottom centre.
  const cardH = view.card;
  const w = Math.min(CARD_W, view.w - 24);
  let card: React.CSSProperties;
  if (visible && spot) {
    const clampX = (x: number) => Math.max(12, Math.min(view.w - w - 12, x));
    const clampY = (y: number) => Math.max(12, Math.min(view.h - cardH - 12, y));
    if (spot.bottom + 14 + cardH < view.h) card = { top: spot.bottom + 14, left: clampX(spot.left) };
    else if (spot.top - 14 - cardH > 0) card = { top: spot.top - 14 - cardH, left: clampX(spot.left) };
    else if (spot.right + 14 + w < view.w) card = { top: clampY(spot.top), left: spot.right + 14 };
    else if (spot.left - 14 - w > 0) card = { top: clampY(spot.top), left: spot.left - 14 - w };
    else card = { bottom: 20, left: (view.w - w) / 2 };
  } else {
    card = { top: Math.max(20, view.h / 2 - cardH / 2), left: (view.w - w) / 2 };
  }

  const chapters = [...new Set(STEPS.map((s) => s.chapter))];
  const chapterIdx = chapters.indexOf(step.chapter);
  const last = index === STEPS.length - 1;

  return (
    <div className="pointer-events-none fixed inset-0 z-[70]" aria-live="polite">
      {visible && spot ? (
        <div
          className="absolute rounded-2xl ring-2 ring-green-400 transition-all duration-300 ease-out"
          style={{ top: spot.top, left: spot.left, width: spot.right - spot.left, height: spot.bottom - spot.top, boxShadow: "0 0 0 9999px rgba(9, 30, 18, 0.55)" }}
        />
      ) : (
        <div className="absolute inset-0 bg-[rgba(9,30,18,0.55)] transition-opacity" />
      )}

      <div ref={cardRef} role="dialog" aria-label={`Tour step ${index + 1} of ${STEPS.length}: ${step.title}`} className="pointer-events-auto absolute rounded-2xl bg-white p-5 shadow-2xl ring-1 ring-black/5 transition-all duration-300 ease-out" style={{ ...card, width: w }}>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-800">
            <Compass className="h-3 w-3" /> {step.chapter}
          </span>
          <span className="text-[11px] text-zinc-400 tabular">
            {index + 1} / {STEPS.length}
          </span>
          <button onClick={close} className="ml-auto flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-900" aria-label="Close the tour" title="Close the tour (Esc)">
            <X className="h-4 w-4" />
          </button>
        </div>

        <h2 className="mt-3 text-[17px] font-semibold tracking-tight text-zinc-900">{step.title}</h2>
        <div className="mt-1.5 text-[13px] leading-relaxed text-zinc-600">{step.body}</div>

        <div className="mt-4 flex gap-1" aria-hidden>
          {chapters.map((c, i) => (
            <span key={c} title={c} className={`h-1 flex-1 rounded-full ${i < chapterIdx ? "bg-green-700" : i === chapterIdx ? "bg-green-400" : "bg-zinc-200"}`} />
          ))}
        </div>

        <div className="mt-4 flex items-center gap-2">
          {index > 0 && (
            <button onClick={() => go(index - 1)} className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-[13px] font-medium text-zinc-600 ring-1 ring-zinc-200 transition hover:bg-zinc-50" aria-label="Previous step">
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </button>
          )}
          <div className="ml-auto flex gap-2">
            {step.clickLabel ? (
              <button
                onClick={() => findTarget(step)?.click()}
                disabled={!box}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-green-800 px-4 text-[13px] font-medium text-white transition hover:bg-green-900 disabled:opacity-60"
              >
                <MousePointerClick className="h-3.5 w-3.5" /> {step.clickLabel}
              </button>
            ) : last ? (
              <>
                <button
                  onClick={() => {
                    close();
                    window.dispatchEvent(new Event(OPEN_CHECKLIST_EVENT));
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-zinc-700 ring-1 ring-zinc-200 transition hover:bg-zinc-50"
                >
                  <ListChecks className="h-3.5 w-3.5" /> Proof checklist
                </button>
                <button onClick={close} className="inline-flex h-9 items-center rounded-full bg-green-800 px-4 text-[13px] font-medium text-white transition hover:bg-green-900">
                  Finish
                </button>
              </>
            ) : (
              <button onClick={() => go(index + 1)} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-green-800 px-4 text-[13px] font-medium text-white transition hover:bg-green-900">
                {index === 0 ? "Start the tour" : "Next"} <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** "Take the tour" button for the landing page (a server component can't call startTour itself). */
export function TourButton({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <button type="button" onClick={() => startTour()} className={className}>
      {children}
    </button>
  );
}
