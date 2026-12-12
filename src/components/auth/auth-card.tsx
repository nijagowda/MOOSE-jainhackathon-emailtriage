import Link from "next/link";
import { CheckCircle2, Info, ShieldCheck, Sparkles } from "lucide-react";
import { Logo } from "@/components/logo";
import { SignedInNotice } from "./signed-in-notice";

export interface SignedInAs {
  companyName: string;
  userName: string;
  isDemo: boolean;
}

const POINTS = ["Routine emails answered, refunded and closed", "You only see the ones that need a person", "Rules decide every action, not the AI"];

/** Shared frame for the login and registration pages: brand panel on the left, the form on the right. */
export function AuthCard({ title, subtitle, children, footer, signedIn, notices = [] }: { title: string; subtitle: string; children: React.ReactNode; footer: React.ReactNode; signedIn?: SignedInAs | null; notices?: string[] }) {
  return (
    <div className="flex min-h-screen bg-white">
      <aside className="relative hidden w-[44%] max-w-xl flex-col justify-between overflow-hidden bg-gradient-to-br from-[#0b3b22] via-[#125a32] to-[#1b7a44] p-10 text-white lg:flex">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-32 h-96 w-96 rounded-full bg-white/5" />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-20 h-80 w-80 rounded-full bg-white/5" />
        <div className="relative inline-flex w-fit items-center rounded-xl bg-white px-3 py-2">
          <Logo href="/" />
        </div>
        <div className="relative">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold text-green-50">
            <Sparkles className="h-3.5 w-3.5" /> AI email triage
          </span>
          <h2 className="mt-4 text-4xl font-semibold leading-tight tracking-tight">
            Your support inbox,
            <br />
            <span className="text-green-200">on autopilot.</span>
          </h2>
          <ul className="mt-6 space-y-2.5 text-[15px] text-green-50/85">
            {POINTS.map((p) => (
              <li key={p} className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-green-200" /> {p}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative flex items-center gap-1.5 text-[12px] text-green-50/60">
          <ShieldCheck className="h-3.5 w-3.5" /> Each company&apos;s emails and tickets are stored separately.
        </p>
      </aside>

      <div className="flex flex-1 flex-col">
        <header className="flex h-16 items-center justify-between px-5 lg:justify-end lg:px-10">
          <span className="lg:hidden">
            <Logo />
          </span>
          <Link href="/" className="rounded-full px-3 py-1.5 text-[13px] text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900">
            ← Home
          </Link>
        </header>
        <main className="flex flex-1 items-start justify-center px-5 pb-16 pt-4 md:items-center md:pt-0">
          <div className="w-full max-w-sm">
            <h1 className="text-[28px] font-semibold tracking-tight text-zinc-900">{title}</h1>
            <p className="mt-1.5 text-[14px] text-zinc-500">{subtitle}</p>
            {signedIn && <SignedInNotice account={signedIn} />}
            {notices.map((n) => (
              <p key={n} role="status" className="mt-4 flex gap-2 rounded-xl bg-amber-50 px-3.5 py-3 text-[13px] leading-snug text-amber-900 ring-1 ring-amber-200">
                <Info className="mt-0.5 h-4 w-4 shrink-0" /> {n}
              </p>
            ))}
            <div className="mt-7">{children}</div>
            <div className="mt-6 text-center text-[14px] text-zinc-500">{footer}</div>
          </div>
        </main>
      </div>
    </div>
  );
}
