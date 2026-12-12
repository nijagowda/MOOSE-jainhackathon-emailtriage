import { getSettings } from "./settings";

/**
 * Application clock. Equals the real time plus a demo offset stored in the database,
 * so "fast-forward 3h" survives refreshes and restarts and every SLA calculation agrees.
 */
export function now(): number {
  return Date.now() + getSettings().demo.clockOffsetMs;
}

export function clockOffset(): number {
  return getSettings().demo.clockOffsetMs;
}
