"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Loader2, LogOut } from "lucide-react";
import type { SignedInAs } from "./auth-card";

/**
 * Shown on the login and sign-up pages when a session already exists, instead of silently
 * redirecting into the app (which looked like a stale, "cached" page).
 */
export function SignedInNotice({ account }: { account: SignedInAs }) {
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    await fetch("/api/auth/logout", { method: "POST", cache: "no-store" }).catch(() => null);
    // A full reload drops every cached page that was rendered for the old session.
    window.location.reload();
  }
  return (
    <div data-tour="signed-in" className="mt-5 rounded-2xl border border-green-200 bg-green-50/70 p-4">
      <p className="text-[13px] text-zinc-700">
        You&apos;re signed in to <b className="font-semibold text-zinc-900">{account.companyName}</b>
        {account.isDemo ? " (demo)" : ` as ${account.userName}`}.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href="/mission" className="inline-flex h-9 items-center gap-1.5 rounded-full bg-green-800 px-4 text-[13px] font-medium text-white transition hover:bg-green-900">
          Continue <ArrowRight className="h-3.5 w-3.5" />
        </Link>
        <button onClick={() => void signOut()} disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium text-zinc-700 ring-1 ring-zinc-300 transition hover:bg-white disabled:opacity-60">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />} Sign out to use another account
        </button>
      </div>
    </div>
  );
}
