import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { RegisterForm } from "@/components/auth/forms";
import { currentAccount } from "@/server/auth/current";

export const metadata: Metadata = { title: "Create a company account · ResolveIQ" };

export default async function RegisterPage() {
  if (await currentAccount()) redirect("/dashboard");
  return (
    <AuthCard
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
