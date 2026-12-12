"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertCircle, CheckCircle2, ClipboardPaste, FileUp, GitMerge, Inbox, Loader2, RefreshCw, ShieldAlert, Sparkles, X } from "lucide-react";
import { Button, Card, Dialog, EmptyState, ErrorBanner, Input, Label, PageHeader, Select, Skeleton, Textarea } from "@/components/ui";
import { CategoryBadge, PriorityBadge, SentimentTag, Tag } from "@/components/badges";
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
  pending: { label: "Queued", cls: "text-zinc-500" },
  processing: { label: "Processing", cls: "text-green-800" },
  processed: { label: "Processed", cls: "text-green-800" },
  needs_review: { label: "Needs review", cls: "text-amber-700" },
  failed: { label: "Failed", cls: "text-red-700" },
};

const PASTE_EXAMPLE = `From: Jane Doe <jane.doe@example.com>
Subject: Re: Charged twice for order ORD-58213

Any update? I still see two charges of $49 on my card.`;

export default function InboxPage() {
  const router = useRouter();
  const { data, error, loading, reload } = useApi<InboxData>("/api/emails", 2500);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [status, setStatus] = useState("");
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
        description="Every inbound email, its analysis and where it went. Paste, upload or load the sample inbox."
        actions={
          <>
            <Button variant="secondary" onClick={() => setPasteOpen(true)}>
              <ClipboardPaste className="h-3.5 w-3.5" /> Paste email
            </Button>
            <Button variant="secondary" loading={busy === "upload"} onClick={() => fileRef.current?.click()}>
              <FileUp className="h-3.5 w-3.5" /> Upload CSV / JSON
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
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Processing emails — {p.done + p.failed} of {p.total} done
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
              <div className="font-medium">Ingestion summary</div>
              <div className="text-zinc-600">
                {summary.received} received · <span className="text-green-800">{summary.accepted} accepted</span> · {summary.duplicates.length} exact duplicates suppressed ·{" "}
                <span className={summary.invalid.length ? "text-red-700" : ""}>{summary.invalid.length} invalid</span>
              </div>
              {summary.duplicates.slice(0, 4).map((d) => (
                <div key={d.index} className="text-xs text-zinc-500">
                  Row {d.index + 1} “{d.subject}” — duplicate of email #{d.originalEmailId} (matched on {d.matchedOn.replace("_", " ")})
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

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-100 p-3">
          <Input placeholder="Search subject, sender, ticket…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
          <Select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category filter">
            <option value="">All categories</option>
            {Object.entries(CATEGORY_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status filter">
            <option value="">All statuses</option>
            {Object.entries(STATUS_META).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label} {counts[k] ? `(${counts[k]})` : ""}
              </option>
            ))}
          </Select>
          <div className="ml-auto flex items-center gap-2">
            {(counts.failed ?? 0) > 0 && (
              <Button size="sm" variant="danger" loading={busy === "retry"} onClick={() => run("retry", () => api<{ requeued: number }>("/api/emails/process", { method: "POST" }), (r) => toast.success(`Re-queued ${r.requeued} failed emails`))}>
                <RefreshCw className="h-3.5 w-3.5" /> Retry {counts.failed} failed
              </Button>
            )}
            <span className="text-xs text-zinc-500 tabular">{emails.length} emails</span>
          </div>
        </div>

        {loading && !data ? (
          <div className="space-y-2 p-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : emails.length === 0 ? (
          <EmptyState icon={<Inbox className="h-10 w-10" />} title={data?.emails.length ? "No emails match these filters" : "Inbox is empty"}>
            {data?.emails.length ? "Clear the search or filters." : "Load the sample inbox, paste an email or upload a CSV/JSON file."}
          </EmptyState>
        ) : (
          <div className="divide-y divide-zinc-100">
            {emails.map((e) => (
              <div key={e.id} className={cn("px-3 py-2.5", e.status === "needs_review" && "bg-amber-50/40")}>
                <div className="flex items-start gap-3">
                  <div className="w-24 shrink-0 pt-0.5">
                    <div className={cn("flex items-center gap-1 text-[11px] font-medium", STATUS_META[e.status].cls)}>
                      {e.status === "processing" || e.status === "pending" ? <Loader2 className="h-3 w-3 animate-spin" /> : e.status === "failed" ? <AlertCircle className="h-3 w-3" /> : e.status === "needs_review" ? <GitMerge className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                      {STATUS_META[e.status].label}
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-400 tabular">{data && fmtRelative(e.receivedAt, data.serverNow)}</div>
                  </div>
                  <button className="min-w-0 flex-1 text-left" onClick={() => setDetail(e)}>
                    <div className="flex items-center gap-2 text-[13px]">
                      <span className="truncate font-medium text-zinc-900">{e.fromName ?? e.fromEmail}</span>
                      <span className="truncate text-xs text-zinc-400">{e.fromEmail}</span>
                    </div>
                    <div className="truncate text-[13px] text-zinc-800">{e.subject || "(no subject)"}</div>
                    <div className="truncate text-xs text-zinc-500">{e.analysis?.summary ?? e.preview}</div>
                  </button>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <div className="flex items-center gap-1.5">
                      {e.analysis?.injectionSuspected && (
                        <span title="Prompt-injection attempt detected and neutralised" className="text-red-600">
                          <ShieldAlert className="h-3.5 w-3.5" />
                        </span>
                      )}
                      {e.analysis && <CategoryBadge value={e.analysis.category} />}
                      {e.analysis && e.analysis.category !== "spam" && <PriorityBadge value={e.analysis.urgency} />}
                    </div>
                    <div className="flex items-center gap-2 text-[11px]">
                      {e.analysis && <SentimentTag value={e.analysis.sentiment} />}
                      {e.analysis && (
                        <span className="text-zinc-400" title={e.analysis.model ?? ""}>
                          <Sparkles className="mr-0.5 inline h-3 w-3" />
                          {e.analysis.provider}
                        </span>
                      )}
                      {e.duplicatesSuppressed > 0 && <Tag tone="amber">+{e.duplicatesSuppressed} dup suppressed</Tag>}
                      {e.ticketLabel && (
                        <Link href={`/tickets/${e.ticketId}`} className="font-mono text-green-800 hover:underline">
                          {e.ticketLabel}
                        </Link>
                      )}
                    </div>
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
      <div className="font-medium text-amber-800">Human review needed — the matcher is not confident enough to merge automatically.</div>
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
        <Button size="sm" variant="primary" disabled={!target} loading={busy === `merge-${email.id}`} onClick={() => run(`merge-${email.id}`, () => api(`/api/emails/${email.id}/review`, { method: "POST", json: { type: "merge", ticketId: Number(target) } }), () => toast.success("Merged into ticket"))}>
          <GitMerge className="h-3.5 w-3.5" /> Merge
        </Button>
        <Button size="sm" loading={busy === `new-${email.id}`} onClick={() => run(`new-${email.id}`, () => api(`/api/emails/${email.id}/review`, { method: "POST", json: { type: "new" } }), () => toast.success("New ticket created"))}>
          Create new ticket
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
          <button key={m} onClick={() => setMode(m)} className={cn("rounded px-2.5 py-1", mode === m ? "bg-zinc-900 text-white" : "text-zinc-600")}>
            {m === "raw" ? "Raw email text" : "Fields"}
          </button>
        ))}
      </div>
      {mode === "raw" ? (
        <div>
          <Label>Paste the full email. Headers (From, Subject, Date, Message-ID, In-Reply-To) are optional but help.</Label>
          <Textarea rows={12} value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={PASTE_EXAMPLE} className="font-mono text-xs" />
          <p className="mt-1 text-[11px] text-zinc-500">A sender address is required: include a “From:” line.</p>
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
          Ingest email
        </Button>
      </div>
    </Dialog>
  );
}

interface EmailDetail {
  body: string;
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
          From {email.fromName} &lt;{email.fromEmail}&gt; · {new Date(email.receivedAt).toLocaleString()} · via {email.source}
          {data?.messageId && <> · Message-ID {data.messageId}</>}
        </div>
        <pre className="whitespace-pre-wrap rounded-md border border-zinc-200 bg-zinc-50 p-3 font-sans text-[13px] text-zinc-800">{data?.body ?? email.preview}</pre>
        {data?.analysis && (
          <div className="space-y-2">
            <div>
              <div className="text-xs font-medium text-zinc-500">Classification reasoning ({data.analysis.categorySource.replace(/_/g, " ")})</div>
              <div>{data.analysis.reasoning}</div>
              <div className="mt-1 flex flex-wrap gap-1">
                {data.analysis.reasoningTags.map((t) => (
                  <Tag key={t}>{t}</Tag>
                ))}
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-zinc-500">Urgency reasoning</div>
              <ul className="list-disc pl-4 text-zinc-700">
                {data.analysis.urgencyExplanation.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </div>
            {data.identifiers.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {data.identifiers.map((i, k) => (
                  <Tag key={k} tone="blue">
                    {i.kind}: {i.raw}
                  </Tag>
                ))}
              </div>
            )}
            {data.analysis.aiError && <div className="text-xs text-amber-700">AI note: {data.analysis.aiError}</div>}
          </div>
        )}
        {data?.matches[0] && (
          <div>
            <div className="text-xs font-medium text-zinc-500">Threading decision: {data.matches[0].decision.replace(/_/g, " ")}</div>
            <ul className="list-disc pl-4 text-zinc-700">
              {data.matches[0].explanation.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </div>
        )}
        {(data?.duplicates.length ?? 0) > 0 && <div className="text-xs text-amber-700">{data!.duplicates.length} exact duplicate(s) of this email were suppressed.</div>}
        {email.ticketId && (
          <Link href={`/tickets/${email.ticketId}`}>
            <Button variant="primary">Open {email.ticketLabel}</Button>
          </Link>
        )}
      </div>
    </Dialog>
  );
}
