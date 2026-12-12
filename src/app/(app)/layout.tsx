import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell";
import { currentAccount } from "@/server/auth/current";
import { SESSION_COOKIE } from "@/server/auth/session";

/** Everything behind the landing page needs a logged-in company account and shares the sidebar shell. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const account = await currentAccount();
  if (!account) {
    // A cookie that no longer matches a session: it expired, or a hosted preview lost its data. Say so on the login page.
    const hadSession = Boolean((await cookies()).get(SESSION_COOKIE)?.value);
    redirect(hadSession ? "/login?expired=1" : "/login");
  }
  return <AppShell account={{ companyName: account.companyName, userName: account.userName, email: account.email, isDemo: account.isDemo, role: account.role, opsUntil: account.opsUntil ?? null }}>{children}</AppShell>;
}
