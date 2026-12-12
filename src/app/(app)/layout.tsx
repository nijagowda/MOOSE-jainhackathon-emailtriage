import { AppShell } from "@/components/shell";

/** Everything behind the landing page shares the sidebar shell. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
