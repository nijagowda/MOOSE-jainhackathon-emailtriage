import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { orders } from "../db/schema";
import type { Exec } from "../db/types";

/**
 * Mock order system. A real deployment would call the shop's order database here. This prototype is not
 * connected to one, so (when the "simulate orders" setting is on) the first lookup of an unknown order number
 * creates a plausible order for the sender and stores it. Later lookups return the same order, so a second
 * refund for it is refused and another customer claiming it is caught.
 */
export type OrderRow = typeof orders.$inferSelect;
const DAY = 86_400_000;
const ITEMS = ["Wireless earbuds", "Cotton bedsheet set", "Stainless steel bottle", "Yoga mat", "Desk lamp", "Running shoes", "Phone case", "Coffee grinder", "Backpack", "Plus subscription (monthly)"];

const seedOf = (orderId: string) => parseInt(createHash("sha256").update(orderId).digest("hex").slice(0, 8), 16);

export function lookupOrder(
  db: Exec,
  id: { value: string; raw: string },
  customerEmail: string,
  claimed: { amount: number | null; currency: string | null },
  simulate: boolean,
  nowMs: number,
): OrderRow | null {
  const found = db.select().from(orders).where(eq(orders.orderId, id.value)).get();
  if (found || !simulate) return found ?? null;
  const seed = seedOf(id.value);
  return db
    .insert(orders)
    .values({
      orderId: id.value,
      raw: id.raw,
      customerEmail: customerEmail.toLowerCase(),
      item: ITEMS[seed % ITEMS.length],
      total: claimed.amount ?? 20 + (seed % 180),
      currency: claimed.currency ?? "USD",
      placedAt: new Date(nowMs - (1 + (seed % 40)) * DAY),
      simulated: true,
    })
    .returning()
    .get();
}

export function issueRefund(db: Exec, orderId: string, amount: number, nowMs: number) {
  const o = db.select().from(orders).where(eq(orders.orderId, orderId)).get();
  if (!o) throw new Error(`Refused: order ${orderId} not found`);
  if (amount <= 0 || o.refundedAmount + amount > o.total + 0.005) throw new Error(`Refused: refund would exceed the order total for ${o.raw}`);
  db.update(orders).set({ refundedAmount: o.refundedAmount + amount, refundedAt: new Date(nowMs) }).where(eq(orders.id, o.id)).run();
}

export function reverseRefund(db: Exec, orderId: string, amount: number) {
  const o = db.select().from(orders).where(eq(orders.orderId, orderId)).get();
  if (!o) return;
  const left = Math.max(0, o.refundedAmount - amount);
  db.update(orders).set({ refundedAmount: left, refundedAt: left > 0 ? o.refundedAt : null }).where(eq(orders.id, o.id)).run();
}

export const orderAgeDays = (o: OrderRow, nowMs: number) => Math.floor((nowMs - o.placedAt.getTime()) / DAY);
