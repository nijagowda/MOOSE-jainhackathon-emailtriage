import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/forms";
import { currentAccount } from "@/server/auth/current";

export const metadata: Metadata = { title: "Log in · ResolveIQ" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await currentAccount()) redirect("/dashboard");
  const { next } = await searchParams;
  return (
    <AuthCard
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
