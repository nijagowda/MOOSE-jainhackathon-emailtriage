import Link from "next/link";
import { Logo } from "@/components/logo";

/** Shared frame for the login and registration pages. */
export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle: string; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#F3F4F6]">
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center px-5">
        <Logo />
      </header>
      <main className="flex flex-1 items-start justify-center px-5 pb-16 pt-6 md:pt-12">
        <div className="w-full max-w-md">
          <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-[0_20px_50px_-30px_rgba(17,24,39,0.35)] md:p-8">
            <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">{title}</h1>
            <p className="mt-1.5 text-[14px] text-zinc-600">{subtitle}</p>
            <div className="mt-6">{children}</div>
          </div>
          <div className="mt-5 text-center text-[14px] text-zinc-600">{footer}</div>
          <p className="mt-6 text-center text-[12px] text-zinc-500">
            <Link href="/" className="hover:underline">
              ← Back to the ResolveIQ home page
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
