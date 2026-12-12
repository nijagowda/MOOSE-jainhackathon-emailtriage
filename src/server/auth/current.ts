import { cookies } from "next/headers";
import { SESSION_COOKIE } from "./session";
import { accountForSession, type Account } from "./store";

/** The logged-in account for a server component or layout, or null. */
export async function currentAccount(): Promise<Account | null> {
  const jar = await cookies();
  return accountForSession(jar.get(SESSION_COOKIE)?.value);
}
