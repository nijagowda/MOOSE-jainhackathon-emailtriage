import { cookies } from "next/headers";
import { withSnapshot } from "../turso";
import { SESSION_COOKIE } from "./session";
import { accountForSession, type Account } from "./store";

/** The logged-in account for a server component or layout, or null. */
export async function currentAccount(): Promise<Account | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  return token ? withSnapshot("auth", () => accountForSession(token)) : null;
}
