import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { settings } from "../db/schema";
import { DEFAULT_SETTINGS, SettingsSchema, type Settings } from "./settings-defaults";

export type { Settings };

export function getSettings(): Settings {
  const db = getDb();
  const rows = db.select().from(settings).all();
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    const def = (DEFAULT_SETTINGS as Record<string, unknown>)[r.key];
    if (def && typeof def === "object" && r.value && typeof r.value === "object") {
      merged[r.key] = { ...(def as object), ...(r.value as object) };
    }
  }
  const parsed = SettingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

/** Validates a partial update section-by-section; throws a ZodError on invalid input. */
export function updateSettings(patch: Partial<Settings>): Settings {
  const current = getSettings();
  const next = { ...current } as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in current) || v == null) continue;
    next[k] = { ...(current as Record<string, object>)[k], ...(v as object) };
  }
  const valid = SettingsSchema.parse(next);
  const db = getDb();
  db.transaction((tx) => {
    for (const [key, value] of Object.entries(valid)) {
      tx.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
    }
  });
  return valid;
}

export function setClockOffset(offsetMs: number) {
  const db = getDb();
  db.update(settings)
    .set({ value: { clockOffsetMs: Math.round(offsetMs) } })
    .where(eq(settings.key, "demo"))
    .run();
}
