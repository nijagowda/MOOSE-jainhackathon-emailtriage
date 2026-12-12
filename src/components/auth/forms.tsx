"use client";

import { useState } from "react";
import { ArrowRight, Loader2, PlayCircle } from "lucide-react";
import { cn } from "@/lib/format";

type Fields = Record<string, string>;

async function post(url: string, body?: unknown): Promise<{ ok: boolean; error?: string; fieldErrors: Fields }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const j = (await res.json()) as { ok: boolean; error?: string; details?: string[] };
    const fieldErrors: Fields = {};
    for (const d of j.details ?? []) {
      const [field, ...msg] = d.split(": ");
      if (field && !fieldErrors[field]) fieldErrors[field] = msg.join(": ");
    }
    return { ok: j.ok, error: j.ok ? undefined : Object.keys(fieldErrors).length ? "Please fix the highlighted fields." : j.error, fieldErrors };
  } catch {
    return { ok: false, error: "Couldn't reach the server. Check your connection and try again.", fieldErrors: {} };
  }
}

/** Only allow redirects back into this app. */
const safeNext = (n?: string) => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/mission");

function Field({ id, label, hint, error, ...input }: { id: string; label: string; hint?: string; error?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-zinc-700">
        {label}
      </label>
      <input
        id={id}
        name={id}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={cn(
          "h-11 w-full rounded-xl border bg-white px-3.5 text-[14px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2",
          error ? "border-red-400 focus:ring-red-200" : "border-zinc-300 focus:border-green-700 focus:ring-green-700/20",
        )}
        {...input}
      />
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-[12px] text-red-700">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1 text-[12px] text-zinc-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function Banner({ text }: { text: string }) {
  return (
    <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">
      {text}
    </div>
  );
}

const primaryBtn = "inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-green-800 px-4 text-[14px] font-medium text-white hover:bg-green-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-800/40 focus-visible:ring-offset-2 disabled:opacity-60";

export function DemoButton({ className, label = "Try the demo workspace", next, primary, light }: { className?: string; label?: string; next?: string; primary?: boolean; light?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="w-full">
      <button data-tour="demo-button"
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr(null);
          const r = await post("/api/auth/demo");
          if (r.ok) {
            // Full load: nothing rendered for a previous session can be reused.
            window.location.assign(safeNext(next));
          } else {
            setErr(r.error ?? "Couldn't open the demo.");
            setBusy(false);
          }
        }}
        className={cn(
          "inline-flex h-10 w-full items-center justify-center gap-2 px-4 text-[14px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-800/40 focus-visible:ring-offset-2 disabled:opacity-60",
          "rounded-full",
          light ? "bg-white font-semibold text-green-900 shadow-sm hover:bg-green-50" : primary ? "bg-green-800 text-white hover:bg-green-900" : "border border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50",
          className,
        )}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlayCircle className={cn("h-4 w-4", primary && !light ? "text-white" : "text-green-800")} />} {label}
      </button>
      {err && <p className="mt-1 text-center text-[12px] text-red-700">{err}</p>}
    </div>
  );
}

function Divider() {
  return (
    <div className="my-5 flex items-center gap-3 text-[12px] text-zinc-500">
      <span className="h-px flex-1 bg-zinc-200" /> or <span className="h-px flex-1 bg-zinc-200" />
    </div>
  );
}

export function LoginForm({ next }: { next?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<Fields>({});
  return (
    <>
      {error && <Banner text={error} />}
      <form
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setBusy(true);
          setError(null);
          const r = await post("/api/auth/login", { email: f.get("email"), password: f.get("password") });
          if (r.ok) {
            window.location.assign(safeNext(next));
            return;
          }
          setFe(r.fieldErrors);
          setError(r.error ?? "Couldn't log in.");
          setBusy(false);
        }}
        className="space-y-4"
      >
        <Field id="email" label="Work email" type="email" autoComplete="email" required placeholder="you@company.com" error={fe.email} />
        <Field id="password" label="Password" type="password" autoComplete="current-password" required error={fe.password} />
        <button type="submit" disabled={busy} className={primaryBtn}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Log in
        </button>
      </form>
      <Divider />
      <DemoButton next={next} className="h-11" />
      <p className="mt-2 text-center text-[12px] text-zinc-500">No sign-up needed. Opens a shared workspace with a sample inbox.</p>
    </>
  );
}

export function RegisterForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<Fields>({});
  return (
    <>
      {error && <Banner text={error} />}
      <form
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setBusy(true);
          setError(null);
          const r = await post("/api/auth/register", { companyName: f.get("companyName"), name: f.get("name"), email: f.get("email"), password: f.get("password") });
          if (r.ok) {
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load on purpose: the session just changed
            window.location.assign("/mission");
            return;
          }
          setFe(r.fieldErrors);
          setError(r.error ?? "Couldn't create the account.");
          setBusy(false);
        }}
        className="space-y-4"
      >
        <Field id="companyName" label="Company name" autoComplete="organization" required placeholder="Acme Support Ltd" error={fe.companyName} />
        <Field id="name" label="Your name" autoComplete="name" required placeholder="Priya Sharma" error={fe.name} />
        <Field id="email" label="Work email" type="email" autoComplete="email" required placeholder="you@company.com" hint="You'll use this to log in." error={fe.email} />
        <Field id="password" label="Password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters." error={fe.password} />
        <button type="submit" disabled={busy} className={primaryBtn}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Create company account <ArrowRight className="h-4 w-4" />
        </button>
        <p className="text-[12px] leading-relaxed text-zinc-500">You&apos;ll be the admin of a new, empty workspace. Your company&apos;s emails and tickets are stored separately from every other company&apos;s.</p>
      </form>
    </>
  );
}
