"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public details?: unknown,
  ) {
    super(message);
  }
}

export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(url, {
    ...rest,
    headers: { ...(json !== undefined ? { "content-type": "application/json" } : {}), ...rest.headers },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    cache: "no-store",
  });
  let payload: { ok: boolean; data?: T; error?: string; details?: unknown };
  try {
    payload = await res.json();
  } catch {
    throw new ApiError(`Server returned ${res.status}`, res.status);
  }
  if (!payload.ok) {
    // Session expired or logged out in another tab: go to the login page instead of showing errors.
    if (res.status === 401 && !url.startsWith("/api/auth/") && typeof window !== "undefined") {
      window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
    }
    const detail = Array.isArray(payload.details) ? ` — ${payload.details.slice(0, 3).join("; ")}` : "";
    throw new ApiError(`${payload.error ?? "Request failed"}${detail}`, res.status, payload.details);
  }
  return payload.data as T;
}

/** Small data hook: loads on mount, optional polling, exposes reload(). Keeps stale data on error. */
export function useApi<T>(url: string | null, pollMs?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const alive = useRef(true);

  const reload = useCallback(async () => {
    if (!url) return;
    try {
      const d = await api<T>(url);
      if (!alive.current) return;
      setData(d);
      setError(null);
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    alive.current = true;
    void reload();
    if (!pollMs) return () => void (alive.current = false);
    const t = setInterval(() => void reload(), pollMs);
    return () => {
      alive.current = false;
      clearInterval(t);
    };
  }, [reload, pollMs]);

  return { data, error, loading, reload, setData };
}

/** Client clock aligned to the server's (demo-offset) clock: serverNow captured at fetch time. */
export function useServerClock(serverNow: number | undefined) {
  const [offset, setOffset] = useState(0);
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (serverNow) setOffset(serverNow - Date.now());
  }, [serverNow]);
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return tick + offset;
}
