import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/components/auth/auth-card";
import { RegisterForm } from "@/components/auth/forms";
import { currentAccount } from "@/server/auth/current";
import { storageIsTemporary } from "@/server/hosting";

// Always render per request: the page depends on the session cookie and must never be served from a cache.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Create a company account · ResolveIQ" };

export default async function RegisterPage() {
  const account = await currentAccount();
  return (
    <AuthCard
      signedIn={account ? { companyName: account.companyName, userName: account.userName, isDemo: account.isDemo } : null}
      notices={storageIsTemporary() ? ["This is a hosted preview: accounts and emails are kept temporarily and can be cleared when the server restarts. For a lasting copy, run ResolveIQ on your own machine."] : []}
      title="Create your company account"
      subtitle="Set up a workspace for your support team in under a minute."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-green-800 hover:underline">
            Log in
          </Link>
        </>
      }
    >
      <RegisterForm />
    </AuthCard>
  );
}
