"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertCircle, ClipboardPaste, Code2, EyeOff, FileUp, GitMerge, Inbox, Loader2, RefreshCw, ShieldAlert, X } from "lucide-react";
import { Button, Card, Dialog, EmptyState, ErrorBanner, Input, Label, PageHeader, Select, Skeleton, Textarea } from "@/components/ui";
import { Tag } from "@/components/badges";
import { api, useApi } from "@/lib/api";
import { notifyDataChanged } from "@/lib/ops";
import { CATEGORY_LABEL, cn, fmtRelative, type Category, type Urgency } from "@/lib/format";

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
  return (
    <div>
      <PageHeader
        title="Inbox"
        description="Every email that came in, what ResolveIQ understood from it, and which ticket it went to. Click an email to see why."
        actions={
          <>
            <Button variant="secondary" onClick={() => setPasteOpen(true)}>
              <ClipboardPaste className="h-3.5 w-3.5" /> Paste an email
            </Button>
            <Button variant="secondary" loading={busy === "upload"} onClick={() => fileRef.current?.click()} title="A CSV or JSON file of emails (up to 10 MB)">
              <FileUp className="h-3.5 w-3.5" /> Upload a file
            </Button>
            <input ref={fileRef} type="file" accept=".csv,.json,application/json,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
            <Button variant="primary" loading={busy === "sample"} onClick={() => run("sample", () => api<IngestSummary>("/api/emails/sample", { method: "POST" }), (s) => showSummary(s, "Sample inbox"))}>
              <Inbox className="h-3.5 w-3.5" /> Load sample inbox
            </Button>
          </>
        }
      />

      {error && <ErrorBanner message={error} onRetry={reload} />}

      {p?.running && (
        <div className="mb-3 rounded-md border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-900">
          <div className="flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading and sorting emails: {p.done + p.failed} of {p.total} done. Tickets appear on the board as each one finishes.
          </div>
          <div className="mt-1.5 h-1 overflow-hidden rounded bg-green-100">
            <div className="h-full bg-green-800 transition-all" style={{ width: `${p.total ? ((p.done + p.failed) / p.total) * 100 : 0}%` }} />
          </div>
        </div>
      )}

      {summary && (
        <Card className="mb-3">
          <div className="flex items-start justify-between gap-3 px-4 py-3 text-[13px]">
            <div className="space-y-1">
              <div className="font-medium">
                {summary.accepted} new {summary.accepted === 1 ? "email" : "emails"} added
              </div>
              <div className="text-zinc-600">
                {summary.received} received · {summary.duplicates.length} exact {summary.duplicates.length === 1 ? "copy was" : "copies were"} ignored because we already had {summary.duplicates.length === 1 ? "it" : "them"}
                {summary.invalid.length > 0 && <span className="text-red-700"> · {summary.invalid.length} couldn&apos;t be read</span>}
              </div>
              {summary.duplicates.slice(0, 4).map((d) => (
                <div key={d.index} className="text-xs text-zinc-500">
                  Row {d.index + 1} “{d.subject}” is the same as email #{d.originalEmailId} (same {d.matchedOn.replace("_", " ")})
                </div>
              ))}
              {[...(summary.parseErrors ?? []), ...summary.invalid.slice(0, 6).map((i) => `Row ${i.index + 1}: ${i.errors.join("; ")}`)].map((m, i) => (
                <div key={i} className="text-xs text-red-700">
                  {m}
                </div>
              ))}
            </div>
            <Button variant="ghost" size="icon" onClick={() => setSummary(null)} aria-label="Dismiss">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </Card>
      )}

      {(counts.needs_review ?? 0) > 0 && status !== "needs_review" && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13px]">
          <GitMerge className="h-4 w-4 shrink-0 text-amber-700" aria-hidden />
          <span className="min-w-0 flex-1 text-zinc-800">
            <b className="font-semibold">
              {counts.needs_review} {counts.needs_review === 1 ? "email needs" : "emails need"} your decision.
            </b>{" "}
            ResolveIQ isn&apos;t sure which ticket {counts.needs_review === 1 ? "it belongs" : "they belong"} to, so it asks instead of guessing.
          </span>
          <Button size="sm" variant="primary" onClick={() => setStatus("needs_review")}>
            Show {counts.needs_review === 1 ? "it" : "them"}
          </Button>
        </div>
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-100 p-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show emails">
            {(
              [
                ["", "All", data?.emails.length ?? 0],
                ["needs_review", "Needs your decision", counts.needs_review ?? 0],
                ["failed", "Couldn't read", counts.failed ?? 0],
                ["pending", "Waiting", (counts.pending ?? 0) + (counts.processing ?? 0)],
              ] as Array<["" | EmailItem["status"], string, number]>
            )
              .filter(([k, , n]) => k === "" || n > 0 || status === k)
              .map(([k, label, n]) => (
                <button
                  key={k || "all"}
                  aria-pressed={status === k}
                  onClick={() => setStatus(k)}
                  className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium", status === k ? "border-green-800 bg-green-800 text-white" : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300")}
                >
                  {label} <span className={cn("tabular", status === k ? "text-white/80" : "text-zinc-400")}>{n}</span>
                </button>
              ))}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="w-60">
              <Input placeholder="Search by sender, subject or ticket…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search emails" />
            </div>
            <Select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Type of email">
              <option value="">Any type of email</option>
              {Object.entries(CATEGORY_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
            {(counts.failed ?? 0) > 0 && (
              <Button size="sm" variant="danger" loading={busy === "retry"} onClick={() => run("retry", () => api<{ requeued: number }>("/api/emails/process", { method: "POST" }), (r) => toast.success(`Trying ${r.requeued} emails again`))}>
                <RefreshCw className="h-3.5 w-3.5" /> Try {counts.failed} again
              </Button>
            )}
          </div>
        </div>
        {(q || cat || status) && (
          <div className="border-b border-zinc-100 px-3 py-1.5 text-[12px] text-zinc-500">
            Showing {emails.length} of {data?.emails.length ?? 0} emails.{" "}
            <button
              onClick={() => {
                setQ("");
                setCat("");
                setStatus("");
              }}
              className="font-medium text-green-800 hover:underline"
            >
              Show all
            </button>
          </div>
        )}

        {loading && !data ? (
          <div className="space-y-2 p-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : emails.length === 0 ? (
          <EmptyState icon={<Inbox className="h-10 w-10" />} title={data?.emails.length ? "No emails match these filters" : "Inbox is empty"}>
            {data?.emails.length ? "Try a different search, or show all emails." : "Use the buttons above: load the sample inbox to try ResolveIQ, paste a single email, or upload a CSV or JSON file of emails."}
          </EmptyState>
        ) : (
          <div className="divide-y divide-zinc-100">
            {emails.map((e) => (
              <div key={e.id} className={cn("px-3 py-2.5", e.status === "needs_review" && "bg-amber-50/40")}>
                <div className="flex items-start gap-3">
                  <div className="w-24 shrink-0 pt-0.5">
                    <div className="text-[11px] text-zinc-500 tabular">{data && fmtRelative(e.receivedAt, data.serverNow)}</div>
                    {e.status !== "processed" && (
                      <div className={cn("mt-0.5 flex items-center gap-1 text-[11px] font-medium", STATUS_META[e.status].cls)}>
                        {e.status === "processing" || e.status === "pending" ? <Loader2 className="h-3 w-3 animate-spin" /> : e.status === "failed" ? <AlertCircle className="h-3 w-3" /> : <GitMerge className="h-3 w-3" />}
                        {STATUS_META[e.status].label}
                      </div>
                    )}
                  </div>
                  <button className="min-w-0 flex-1 text-left" onClick={() => setDetail(e)}>
                    <div className="flex items-center gap-2 text-[13px]">
                      <span className="truncate font-medium text-zinc-900">{e.fromName ?? e.fromEmail}</span>
                      <span className="truncate text-[13px] text-zinc-700">{e.subject || "(no subject)"}</span>
                    </div>
                    <div className="truncate text-[12px] text-zinc-500">{e.analysis?.summary ?? e.preview}</div>
                    {e.analysis && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {e.analysis.isFollowUp && <Tag>Follow-up</Tag>}
                        {e.analysis.sentiment === "negative" && <Tag>Upset</Tag>}
                        {e.duplicatesSuppressed > 0 && <Tag>{e.duplicatesSuppressed === 1 ? "Duplicate copy ignored" : `${e.duplicatesSuppressed} duplicate copies ignored`}</Tag>}
                        {e.analysis.injectionSuspected && (
                          <Tag tone="red">
                            <ShieldAlert className="mr-0.5 inline h-3 w-3" /> Hidden instructions ignored
                          </Tag>
                        )}
                      </div>
                    )}
                  </button>
                  <div className="flex w-44 shrink-0 flex-col items-end gap-1 text-right">
                    {e.analysis ? (
                      <span className="text-[12px] text-zinc-600">
                        {CATEGORY_LABEL[e.analysis.category]}
                        {e.analysis.category !== "spam" && (
                          <>
                            {" · "}
                            <span className={cn("font-medium", e.analysis.urgency === "critical" ? "text-red-700" : e.analysis.urgency === "high" ? "text-zinc-900" : "text-zinc-600")}>{e.analysis.urgency[0].toUpperCase() + e.analysis.urgency.slice(1)}</span>
                          </>
                        )}
                      </span>
                    ) : (
                      <span className="text-[12px] text-zinc-400">Not read yet</span>
                    )}
                    {e.ticketLabel ? (
                      <Link href={`/tickets/${e.ticketId}`} className="text-[12px] font-medium text-green-800 hover:underline">
                        → {e.ticketLabel}
                      </Link>
                    ) : e.analysis?.category === "spam" ? (
                      <span className="text-[11px] text-zinc-400">No ticket (spam)</span>
                    ) : null}
                  </div>
                </div>
                {e.status === "failed" && (
                  <div className="ml-[108px] mt-1.5 flex items-center gap-2 text-xs text-red-700">
                    <span className="truncate">{e.lastError}</span>
                    <Button size="sm" variant="danger" loading={busy === `retry-${e.id}`} onClick={() => run(`retry-${e.id}`, () => api(`/api/emails/${e.id}/retry`, { method: "POST" }))}>
                      Retry
                    </Button>
                  </div>
                )}
                {e.review && <ReviewPanel email={e} busy={busy} run={run} />}
              </div>
            ))}
          </div>
        )}
      </Card>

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

function ReviewPanel({ email, busy, run }: { email: EmailItem; busy: string | null; run: <T>(key: string, fn: () => Promise<T>, onOk?: (r: T) => void) => Promise<void> }) {
  const r = email.review!;
  const [target, setTarget] = useState<string>(r.suggestedTicketId ? String(r.suggestedTicketId) : (r.options[0]?.id.toString() ?? ""));
  return (
    <div className="ml-[108px] mt-2 rounded-md border border-amber-200 bg-white p-2.5 text-xs">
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
