import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell";
import { currentAccount } from "@/server/auth/current";

/** Everything behind the landing page needs a logged-in company account and shares the sidebar shell. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const account = await currentAccount();
  if (!account) redirect("/login");
  return <AppShell account={{ companyName: account.companyName, userName: account.userName, email: account.email, isDemo: account.isDemo, role: account.role }}>{children}</AppShell>;
}
