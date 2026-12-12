"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertCircle, CheckCircle2, ClipboardPaste, Code2, CornerDownRight, EyeOff, FileUp, GitMerge, Inbox, Loader2, RefreshCw, Search, ShieldAlert, X } from "lucide-react";
import { Button, Dialog, EmptyState, ErrorBanner, Input, Label, PageHeader, Select, Skeleton, Textarea } from "@/components/ui";
import { Tag } from "@/components/badges";
import { api, useApi } from "@/lib/api";
import { notifyDataChanged } from "@/lib/ops";
import { CATEGORY_COLOR, CATEGORY_LABEL, URGENCY_COLOR, cn, fmtRelative, type Category, type Urgency } from "@/lib/format";

interface EmailItem {
  id: number;
  messageId: string | null;
  fromName: string | null;
  fromEmail: string;
  subject: string;
  preview: string;
  receivedAt: number;
  source: string;
  status: "pending" | "processing" | "processed" | "needs_review" | "failed";
  attempts: number;
  lastError: string | null;
  ticketId: number | null;
  ticketLabel: string | null;
  duplicatesSuppressed: number;
  analysis: null | { category: Category; categorySource: string; sentiment: string; urgency: Urgency; summary: string; provider: string; model: string | null; injectionSuspected: boolean; isFollowUp: boolean; reasoningTags: string[] };
  review: null | { suggestedTicketId: number | null; explanation: string[]; options: Array<{ id: number; label: string; title: string; status: string }> };
}
interface InboxData {
  serverNow: number;
  emails: EmailItem[];
  progress: { running: boolean; total: number; done: number; failed: number; lastRunMs: number | null };
}
interface IngestSummary {
  received: number;
  accepted: number;
  duplicates: Array<{ index: number; matchedOn: string; originalEmailId: number; subject: string }>;
  invalid: Array<{ index: number; errors: string[] }>;
  parseErrors?: string[];
}

const STATUS_META: Record<EmailItem["status"], { label: string; cls: string }> = {
  pending: { label: "Waiting to be read", cls: "text-zinc-500" },
  processing: { label: "Reading…", cls: "text-green-800" },
  processed: { label: "Sorted", cls: "text-green-800" },
  needs_review: { label: "Needs your decision", cls: "text-amber-700" },
  failed: { label: "Couldn't read", cls: "text-red-700" },
};

const DECISION_TEXT: Record<string, string> = {
  auto_merged: "Added to the customer's existing ticket",
  new_ticket: "Started a new ticket",
  needs_review: "Waiting for you to choose the ticket",
  review_merged: "Added to an existing ticket by a person",
  review_new_ticket: "A person started a new ticket for it",
  skipped_spam: "Spam: no ticket was created",
};

const SOURCE_TEXT: Record<string, string> = {
  llm: "decided by AI",
  rules: "decided by built-in rules (AI was unavailable)",
  llm_rules_agree: "AI and built-in rules agreed",
  rules_override: "built-in rules overrode the AI",
};

const PASTE_EXAMPLE = `From: Jane Doe <jane.doe@example.com>
Subject: Re: Charged twice for order ORD-58213

Any update? I still see two charges of $49 on my card.`;

export default function InboxPage() {
  const router = useRouter();
  const { data, error, loading, reload } = useApi<InboxData>("/api/emails", 2500);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [status, setStatus] = useState<"" | EmailItem["status"]>("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [summary, setSummary] = useState<IngestSummary | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [detail, setDetail] = useState<EmailItem | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const emails = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.emails ?? []).filter(
      (e) =>
        (!cat || e.analysis?.category === cat) &&
        (!status || e.status === status) &&
        (!needle || `${e.subject} ${e.fromEmail} ${e.fromName ?? ""} ${e.preview} ${e.ticketLabel ?? ""}`.toLowerCase().includes(needle)),
    );
  }, [data, q, cat, status]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const e of data?.emails ?? []) c[e.status] = (c[e.status] ?? 0) + 1;
    return c;
  }, [data]);

  async function run<T>(key: string, fn: () => Promise<T>, onOk?: (r: T) => void) {
    setBusy(key);
    try {
      const r = await fn();
      onOk?.(r);
      notifyDataChanged();
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const showSummary = (s: IngestSummary, what: string) => {
    setSummary(s);
    toast.success(`${what}: ${s.accepted} accepted, ${s.duplicates.length} duplicates suppressed${s.invalid.length ? `, ${s.invalid.length} invalid` : ""}`, {
      description: s.accepted ? "Analysis runs in the background; tickets appear on the board as it finishes." : undefined,
      action: s.accepted ? { label: "Open board", onClick: () => router.push("/board") } : undefined,
    });
  };

  async function onFile(f: File) {
    if (f.size > 10_000_000) return toast.error("File too large (10 MB max)");
    const content = await f.text();
    await run("upload", () => api<IngestSummary>("/api/emails/upload", { method: "POST", json: { filename: f.name, content } }), (s) => showSummary(s, `Uploaded ${f.name}`));
    if (fileRef.current) fileRef.current.value = "";
  }

  const p = data?.progress;
  const all = data?.emails ?? [];
  const catCount = (c: string) => all.filter((e) => e.analysis?.category === c).length;
  const attention = (
    [
      ["needs_review", "Needs your decision", counts.needs_review ?? 0],
      ["failed", "Couldn't read", counts.failed ?? 0],
      ["pending", "Waiting", (counts.pending ?? 0) + (counts.processing ?? 0)],
    ] as Array<[EmailItem["status"], string, number]>
  ).filter(([k, , n]) => n > 0 || status === k);

  return (
    <div>
      <PageHeader
        title="Inbox"
        actions={
          <>
            <Button variant="secondary" onClick={() => setPasteOpen(true)} title="Paste a single raw email">
              <ClipboardPaste className="h-3.5 w-3.5" /> Paste
            </Button>
            <Button variant="secondary" loading={busy === "upload"} onClick={() => fileRef.current?.click()} title="A CSV or JSON file of emails (up to 10 MB)">
              <FileUp className="h-3.5 w-3.5" /> Upload
            </Button>
            <input ref={fileRef} type="file" accept=".csv,.json,application/json,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
            <Button variant="primary" loading={busy === "sample"} onClick={() => run("sample", () => api<IngestSummary>("/api/emails/sample", { method: "POST" }), (s) => showSummary(s, "Sample inbox"))} title="104 realistic emails with follow-ups, duplicates and an outage">
              <Inbox className="h-3.5 w-3.5" /> Load sample
            </Button>
          </>
        }
      />

      {error && <ErrorBanner message={error} onRetry={reload} />}

      {p?.running && (
        <div className="mb-3 flex items-center gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-2.5 text-[13px] text-green-900">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          <span className="shrink-0 tabular">
            Reading {p.done + p.failed} of {p.total}
          </span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-green-100">
            <div className="h-full rounded-full bg-green-700 transition-all" style={{ width: `${p.total ? ((p.done + p.failed) / p.total) * 100 : 0}%` }} />
          </div>
        </div>
      )}

      {summary && (
        <div className="mb-3 flex items-center gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-[13px]">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-green-700" />
          <span className="group relative min-w-0 flex-1 text-zinc-800">
            <b className="font-semibold">{summary.accepted} added</b>
            <span className="text-zinc-500">
              {" "}
              · {summary.duplicates.length} copies ignored{summary.invalid.length > 0 && <span className="text-red-700"> · {summary.invalid.length} couldn&apos;t be read</span>}
            </span>
            {(summary.duplicates.length > 0 || summary.invalid.length > 0 || (summary.parseErrors?.length ?? 0) > 0) && (
              <span className="pointer-events-none absolute left-0 top-full z-30 mt-2 w-[28rem] max-w-[80vw] rounded-lg border border-zinc-200 bg-white p-3 text-[12px] text-zinc-600 opacity-0 shadow-xl transition group-hover:opacity-100">
                {summary.duplicates.slice(0, 4).map((d) => (
                  <span key={d.index} className="block">
                    Row {d.index + 1} “{d.subject}” is the same as email #{d.originalEmailId} (same {d.matchedOn.replace("_", " ")})
                  </span>
                ))}
                {[...(summary.parseErrors ?? []), ...summary.invalid.slice(0, 6).map((i) => `Row ${i.index + 1}: ${i.errors.join("; ")}`)].map((m, i) => (
                  <span key={i} className="block text-red-700">
                    {m}
                  </span>
                ))}
              </span>
            )}
          </span>
          <Button variant="ghost" size="icon" onClick={() => setSummary(null)} aria-label="Dismiss">
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}

      <div className="rounded-2xl border border-zinc-200 bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-100 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Type of email">
            <FilterChip active={!cat && !status} onClick={() => { setCat(""); setStatus(""); }} label="All" n={all.length} />
            {(Object.keys(CATEGORY_LABEL) as Category[]).map((c) => (
              <FilterChip key={c} active={cat === c} onClick={() => setCat(cat === c ? "" : c)} label={CATEGORY_LABEL[c]} n={catCount(c)} dot={CATEGORY_COLOR[c]} />
            ))}
            {attention.length > 0 && <span className="mx-1 h-5 w-px bg-zinc-200" aria-hidden />}
            {attention.map(([k, label, n]) => (
              <FilterChip key={k} active={status === k} onClick={() => setStatus(status === k ? "" : k)} label={label} n={n} warn />
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2">
            {(counts.failed ?? 0) > 0 && (
              <Button size="sm" variant="danger" loading={busy === "retry"} onClick={() => run("retry", () => api<{ requeued: number }>("/api/emails/process", { method: "POST" }), (r) => toast.success(`Trying ${r.requeued} emails again`))}>
                <RefreshCw className="h-3.5 w-3.5" /> Retry {counts.failed}
              </Button>
            )}
            <label className="relative block w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" aria-hidden />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search"
                aria-label="Search emails"
                className="h-8 w-full rounded-full border border-zinc-200 bg-zinc-50 pl-8 pr-3 text-[13px] outline-none transition placeholder:text-zinc-400 focus:border-green-700 focus:bg-white"
              />
            </label>
          </div>
        </div>

        {loading && !data ? (
          <div className="space-y-2 p-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : emails.length === 0 ? (
          <EmptyState icon={<Inbox className="h-10 w-10" />} title={all.length ? "No emails match" : "Inbox is empty"}>
            {all.length ? (
              <button onClick={() => { setQ(""); setCat(""); setStatus(""); }} className="font-medium text-green-800 hover:underline">
                Show all emails
              </button>
            ) : (
              "Load the sample, paste an email or upload a file."
            )}
          </EmptyState>
        ) : (
          <ul className="p-1.5">
            {emails.map((e) => (
              <EmailRow key={e.id} e={e} nowMs={data?.serverNow ?? 0} onOpen={() => setDetail(e)} busy={busy} run={run} />
            ))}
          </ul>
        )}
      </div>

      <PasteDialog
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        onDone={(s) => {
          setPasteOpen(false);
          showSummary(s, "Pasted email");
          notifyDataChanged();
          void reload();
        }}
      />
      <EmailDetailDialog email={detail} onClose={() => setDetail(null)} />
    </div>
  );
}

function FilterChip({ active, onClick, label, n, dot, warn }: { active: boolean; onClick: () => void; label: string; n: number; dot?: string; warn?: boolean }) {
  return (
    <button
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition",
        active ? (warn ? "bg-amber-600 text-white" : "bg-zinc-900 text-white") : warn ? "bg-amber-50 text-amber-800 hover:bg-amber-100" : "text-zinc-600 hover:bg-zinc-100",
      )}
    >
      {dot && <span className="h-2 w-2 rounded-full" style={{ background: dot }} aria-hidden />}
      {label}
      <span className={cn("tabular", active ? "text-white/70" : "text-zinc-400")}>{n}</span>
    </button>
  );
}

function Avatar({ name }: { name: string }) {
  const parts = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  const initials = ((parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "")).toUpperCase();
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-zinc-100 to-zinc-200 text-[12px] font-semibold text-zinc-600 ring-1 ring-white" aria-hidden>
      {initials}
    </span>
  );
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function EmailRow({ e, nowMs, onOpen, busy, run }: { e: EmailItem; nowMs: number; onOpen: () => void; busy: string | null; run: <T>(key: string, fn: () => Promise<T>, onOk?: (r: T) => void) => Promise<void> }) {
  const a = e.analysis;
  const name = e.fromName ?? e.fromEmail;
  const tags = [
    a?.isFollowUp && "Follow-up to an earlier email",
    a?.sentiment === "negative" && "Customer sounds upset",
    e.duplicatesSuppressed > 0 && (e.duplicatesSuppressed === 1 ? "A duplicate copy was ignored" : `${e.duplicatesSuppressed} duplicate copies ignored`),
  ].filter(Boolean) as string[];
  return (
    <li className={cn("rounded-xl", e.status === "needs_review" && "bg-amber-50/70", e.status === "failed" && "bg-red-50/50")}>
      <div className="group/row relative flex items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-zinc-50">
        <button onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <Avatar name={name} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-[14px] font-semibold text-zinc-900">{name}</span>
              {a?.isFollowUp && <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-label="Follow-up" />}
              {a?.injectionSuspected && <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-600" aria-label="Hidden instructions ignored" />}
            </span>
            <span className="block truncate text-[13px] text-zinc-500">{e.subject || "(no subject)"}</span>
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-3">
          {e.status !== "processed" ? (
            <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", e.status === "needs_review" ? "bg-amber-100 text-amber-800" : e.status === "failed" ? "bg-red-100 text-red-700" : "bg-zinc-100 text-zinc-600")}>
              {e.status === "processing" || e.status === "pending" ? <Loader2 className="h-3 w-3 animate-spin" /> : e.status === "failed" ? <AlertCircle className="h-3 w-3" /> : <GitMerge className="h-3 w-3" />}
              {STATUS_META[e.status].label}
            </span>
          ) : null}
          {a && (
            <span className="hidden w-32 items-center gap-1.5 text-[12px] text-zinc-600 md:flex">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: CATEGORY_COLOR[a.category] }} aria-hidden />
              {CATEGORY_LABEL[a.category]}
            </span>
          )}
          <span className="hidden w-16 sm:block">
            {a && a.category !== "spam" && (
              <span className="inline-flex items-center gap-1 text-[12px] text-zinc-600">
                <span className="h-1.5 w-3 rounded-full" style={{ background: URGENCY_COLOR[a.urgency] }} aria-hidden />
                {cap(a.urgency)}
              </span>
            )}
          </span>
          <span className="w-[4.5rem] text-right">
            {e.ticketLabel ? (
              <Link href={`/tickets/${e.ticketId}`} className="rounded-md bg-green-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-green-800 transition hover:bg-green-100">
                {e.ticketLabel}
              </Link>
            ) : a?.category === "spam" ? (
              <span className="text-[11px] text-zinc-400">no ticket</span>
            ) : null}
          </span>
          <span className="w-12 text-right text-[11px] text-zinc-400 tabular">{nowMs ? fmtRelative(e.receivedAt, nowMs) : ""}</span>
        </div>

        {(a || e.preview) && (
          <div
            role="tooltip"
            className="pointer-events-none absolute left-14 top-full z-30 -mt-1 w-[min(30rem,calc(100%-4rem))] translate-y-1 rounded-xl border border-zinc-200 bg-white p-3 text-[12px] opacity-0 shadow-xl ring-1 ring-black/5 transition delay-0 group-hover/row:translate-y-0 group-hover/row:opacity-100 group-hover/row:delay-300"
          >
            <p className="leading-relaxed text-zinc-700">{a?.summary ?? e.preview}</p>
            {a && (
              <p className="mt-2 text-[11px] text-zinc-500">
                {CATEGORY_LABEL[a.category]}
                {a.category !== "spam" && ` · ${cap(a.urgency)} urgency`}
                {` · ${a.sentiment === "negative" ? "upset" : a.sentiment === "positive" ? "happy" : "neutral"} tone`}
                {` · read by ${a.provider}`}
                {e.ticketLabel && ` · went to ${e.ticketLabel}`}
              </p>
            )}
            {(tags.length > 0 || a?.injectionSuspected) && (
              <div className="mt-2 flex flex-wrap gap-1">
                {tags.map((t) => (
                  <Tag key={t}>{t}</Tag>
                ))}
                {a?.injectionSuspected && <Tag tone="red">Hidden instructions ignored</Tag>}
              </div>
            )}
            <p className="mt-2 text-[11px] text-zinc-400">Click for the full email and reasoning</p>
          </div>
        )}
      </div>
      {e.status === "failed" && (
        <div className="ml-14 flex items-center gap-2 px-2.5 pb-2 text-xs text-red-700">
          <span className="truncate">{e.lastError}</span>
          <Button size="sm" variant="danger" loading={busy === `retry-${e.id}`} onClick={() => run(`retry-${e.id}`, () => api(`/api/emails/${e.id}/retry`, { method: "POST" }))}>
            Retry
          </Button>
        </div>
      )}
      {e.review && <ReviewPanel email={e} busy={busy} run={run} />}
    </li>
  );
}

function ReviewPanel({ email, busy, run }: { email: EmailItem; busy: string | null; run: <T>(key: string, fn: () => Promise<T>, onOk?: (r: T) => void) => Promise<void> }) {
  const r = email.review!;
  const [target, setTarget] = useState<string>(r.suggestedTicketId ? String(r.suggestedTicketId) : (r.options[0]?.id.toString() ?? ""));
  return (
    <div className="mx-2.5 mb-2.5 ml-14 rounded-lg border border-amber-200 bg-white p-2.5 text-xs">
      <div className="font-medium text-amber-800">Which ticket does this email belong to? ResolveIQ isn&apos;t sure enough to decide on its own.</div>
      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-zinc-600">
        {r.explanation.slice(0, 3).map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Ticket to merge into">
          {r.options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label} — {o.title.slice(0, 50)} ({o.status.replace("_", " ")})
            </option>
          ))}
        </Select>
        <Button size="sm" variant="primary" disabled={!target} loading={busy === `merge-${email.id}`} onClick={() => run(`merge-${email.id}`, () => api(`/api/emails/${email.id}/review`, { method: "POST", json: { type: "merge", ticketId: Number(target) } }), () => toast.success("Added to the ticket"))}>
          <GitMerge className="h-3.5 w-3.5" /> Add to this ticket
        </Button>
        <Button size="sm" loading={busy === `new-${email.id}`} onClick={() => run(`new-${email.id}`, () => api(`/api/emails/${email.id}/review`, { method: "POST", json: { type: "new" } }), () => toast.success("New ticket created"))}>
          No, start a new ticket
        </Button>
      </div>
    </div>
  );
}

function PasteDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (s: IngestSummary) => void }) {
  const [mode, setMode] = useState<"raw" | "fields">("raw");
  const [raw, setRaw] = useState("");
  const [f, setF] = useState({ from_name: "", from_email: "", subject: "", body: "", message_id: "", in_reply_to: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setErr(null);
    setBusy(true);
    try {
      const payload = mode === "raw" ? { raw } : { email: Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim() !== "")) };
      const s = await api<IngestSummary>("/api/emails", { method: "POST", json: payload });
      if (s.invalid.length) setErr(s.invalid[0].errors.join("; "));
      else {
        onDone(s);
        setRaw("");
        setF({ from_name: "", from_email: "", subject: "", body: "", message_id: "", in_reply_to: "" });
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Paste an email" wide>
      <div className="mb-3 inline-flex rounded-md border border-zinc-200 p-0.5 text-xs">
        {(["raw", "fields"] as const).map((m) => (
          <button key={m} onClick={() => setMode(m)} className={cn("rounded px-2.5 py-1", mode === m ? "bg-green-800 text-white" : "text-zinc-600")}>
            {m === "raw" ? "Paste the whole email" : "Fill in the fields"}
          </button>
        ))}
      </div>
      {mode === "raw" ? (
        <div>
          <Label>Copy the email from your mail app and paste it here. Lines like From:, Subject: and Date: help ResolveIQ match it to the right conversation.</Label>
          <Textarea rows={12} value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={PASTE_EXAMPLE} className="font-mono text-xs" />
          <p className="mt-1 text-[11px] text-zinc-500">Needed: a “From:” line with the sender&apos;s email address.</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Sender name</Label>
            <Input value={f.from_name} onChange={(e) => setF({ ...f, from_name: e.target.value })} />
          </div>
          <div>
            <Label>Sender email *</Label>
            <Input type="email" value={f.from_email} onChange={(e) => setF({ ...f, from_email: e.target.value })} />
          </div>
          <div className="col-span-2">
            <Label>Subject</Label>
            <Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} />
          </div>
          <div className="col-span-2">
            <Label>Body *</Label>
            <Textarea rows={7} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
          </div>
          <div>
            <Label>Message-ID (optional)</Label>
            <Input value={f.message_id} onChange={(e) => setF({ ...f, message_id: e.target.value })} />
          </div>
          <div>
            <Label>In-Reply-To (optional)</Label>
            <Input value={f.in_reply_to} onChange={(e) => setF({ ...f, in_reply_to: e.target.value })} />
          </div>
        </div>
      )}
      {err && <div className="mt-3"><ErrorBanner message={err} /></div>}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" loading={busy} onClick={submit}>
          Add email
        </Button>
      </div>
    </Dialog>
  );
}

interface EmailDetail {
  body: string;
  bodyFormat: "text" | "html";
  bodyHtml: string | null;
  hiddenText: string | null;
  messageId: string | null;
  inReplyTo: string | null;
  analysis: null | { reasoning: string; reasoningTags: string[]; urgencyExplanation: string[]; requestedAction: string | null; aiError: string | null; categorySource: string };
  identifiers: Array<{ kind: string; raw: string; source: string }>;
  matches: Array<{ decision: string; explanation: string[] }>;
  duplicates: Array<{ id: number; matchedOn: string; attemptedAt: string }>;
}

function EmailDetailDialog({ email, onClose }: { email: EmailItem | null; onClose: () => void }) {
  const { data } = useApi<EmailDetail>(email ? `/api/emails/${email.id}` : null);
  if (!email) return null;
  return (
    <Dialog open onClose={onClose} title={email.subject || "(no subject)"} wide>
      <div className="space-y-3 text-[13px]">
        <div className="text-xs text-zinc-500">
          From {email.fromName} &lt;{email.fromEmail}&gt; · {new Date(email.receivedAt).toLocaleString()}
        </div>
        <pre className="whitespace-pre-wrap rounded-md border border-zinc-200 bg-zinc-50 p-3 font-sans text-[13px] text-zinc-800">{data?.body ?? email.preview}</pre>
        {data?.bodyFormat === "html" && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
              <Code2 className="h-3.5 w-3.5" /> This email arrived as HTML. ResolveIQ converted it to plain text before reading it.
            </div>
            {data.hiddenText && (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-[12px] text-amber-900">
                <div className="flex items-center gap-1.5 font-semibold">
                  <EyeOff className="h-3.5 w-3.5" /> Hidden text was removed before analysis
                </div>
                <p className="mt-0.5 text-amber-800">The sender hid this text so a person reading the email wouldn&apos;t see it. The AI never read it either.</p>
                <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap rounded border border-amber-200 bg-white p-2 font-sans text-[12px] text-zinc-700">{data.hiddenText}</pre>
              </div>
            )}
            {data.bodyHtml && (
              <details className="text-[12px]">
                <summary className="cursor-pointer text-zinc-600 hover:text-zinc-900">View the original HTML source</summary>
                <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-md border border-zinc-200 bg-zinc-50 p-2 font-mono text-[11px] text-zinc-600">{data.bodyHtml}</pre>
              </details>
            )}
          </div>
        )}
        {email.analysis && (
          <div className="rounded-md border border-zinc-200 p-3">
            <div className="text-[12px] font-semibold text-zinc-900">What ResolveIQ understood</div>
            <div className="mt-1 text-zinc-700">{email.analysis.summary}</div>
            <div className="mt-2 grid gap-1 text-[12px] text-zinc-600 sm:grid-cols-3">
              <span>
                Type: <b className="font-medium text-zinc-900">{CATEGORY_LABEL[email.analysis.category]}</b>
              </span>
              <span>
                Urgency: <b className="font-medium text-zinc-900">{email.analysis.urgency}</b>
              </span>
              <span>
                Mood: <b className="font-medium text-zinc-900">{email.analysis.sentiment === "negative" ? "upset" : email.analysis.sentiment === "positive" ? "happy" : "neutral"}</b>
              </span>
            </div>
          </div>
        )}
        {data?.analysis && (
          <div className="space-y-3">
            <div>
              <div className="text-[12px] font-semibold text-zinc-900">Why this type</div>
              <div className="text-zinc-700">{data.analysis.reasoning || "Matched by the built-in rules."}</div>
              <div className="mt-0.5 text-[11px] text-zinc-500">
                {SOURCE_TEXT[data.analysis.categorySource] ?? data.analysis.categorySource}
                {email.analysis && ` · read by ${email.analysis.provider}`}
              </div>
            </div>
            {data.analysis.urgencyExplanation.length > 0 && (
              <div>
                <div className="text-[12px] font-semibold text-zinc-900">Why this urgency</div>
                <ul className="list-disc pl-4 text-zinc-700">
                  {data.analysis.urgencyExplanation.map((x, i) => (
                    <li key={i}>{x}</li>
                  ))}
                </ul>
              </div>
            )}
            {data.identifiers.length > 0 && (
              <div>
                <div className="text-[12px] font-semibold text-zinc-900">Order numbers, IDs and amounts found</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {data.identifiers.map((i, k) => (
                    <Tag key={k} tone="blue">
                      {i.kind.replace(/_/g, " ")}: {i.raw}
                    </Tag>
                  ))}
                </div>
              </div>
            )}
            {data.analysis.aiError && <div className="text-xs text-amber-700">Note: the AI had a problem with this email ({data.analysis.aiError}), so built-in rules were used.</div>}
          </div>
        )}
        {data?.matches[0] && (
          <div>
            <div className="text-[12px] font-semibold text-zinc-900">Where it went: {DECISION_TEXT[data.matches[0].decision] ?? data.matches[0].decision.replace(/_/g, " ")}</div>
            <ul className="list-disc pl-4 text-zinc-700">
              {data.matches[0].explanation.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </div>
        )}
        {(data?.duplicates.length ?? 0) > 0 && <div className="text-xs text-amber-700">{data!.duplicates.length === 1 ? "An exact copy of this email arrived again and was ignored." : `${data!.duplicates.length} exact copies of this email arrived again and were ignored.`}</div>}
        {email.ticketId && (
          <Link href={`/tickets/${email.ticketId}`}>
            <Button variant="primary">Open ticket {email.ticketLabel}</Button>
          </Link>
        )}
      </div>
    </Dialog>
  );
}
