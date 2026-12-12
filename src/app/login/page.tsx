import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/forms";
import { currentAccount } from "@/server/auth/current";
import { storageIsTemporary } from "@/server/hosting";

// Always render per request: the page depends on the session cookie and must never be served from a cache.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Log in · ResolveIQ" };

const HOSTED_NOTE = "This is a hosted preview: accounts and emails are kept temporarily and can be cleared when the server restarts. The demo workspace always works.";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; expired?: string }> }) {
  const account = await currentAccount();
  const { next, expired } = await searchParams;
  const notices = [
    ...(expired && !account ? [storageIsTemporary() ? "Your session ended. The hosted preview may have restarted and cleared its data: log in again, create the account again, or try the demo." : "Your session ended. Please log in again."] : []),
    ...(storageIsTemporary() && !expired ? [HOSTED_NOTE] : []),
  ];
  return (
    <AuthCard
      signedIn={account ? { companyName: account.companyName, userName: account.userName, isDemo: account.isDemo } : null}
      notices={notices}
      title="Log in to ResolveIQ"
      subtitle="Welcome back. Log in to your company's workspace."
      footer={
        <>
          New to ResolveIQ?{" "}
          <Link href="/register" className="font-medium text-green-800 hover:underline">
            Create a company account
          </Link>
        </>
      }
    >
      <LoginForm next={next} />
    </AuthCard>
  );
}
