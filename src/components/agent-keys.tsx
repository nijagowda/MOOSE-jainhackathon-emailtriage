"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Bot, Check, Copy, KeyRound, Trash2 } from "lucide-react";
import { api, useApi } from "@/lib/api";
import { cn } from "@/lib/format";
import { Button, Input, Label, Select } from "./ui";

interface KeyInfo {
  id: number;
  name: string;
  prefix: string;
  role: "support" | "operations";
  scope: "read" | "act";
  createdAt: number;
  lastUsedAt: number | null;
  idleSeconds: number | null;
  calls: number;
}

function ago(s: number | null) {
  if (s == null) return "never used";
  if (s < 60) return "used just now";
  if (s < 3600) return `used ${Math.round(s / 60)} min ago`;
  if (s < 86400) return `used ${Math.round(s / 3600)} h ago`;
  return `used ${Math.round(s / 86400)} d ago`;
}

function CopyBlock({ label, text }: { label: string; text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[12px] font-medium text-zinc-600">{label}</span>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] text-zinc-600 hover:bg-zinc-100"
          onClick={() => {
            void navigator.clipboard.writeText(text).then(() => {
              setDone(true);
              setTimeout(() => setDone(false), 1500);
            });
          }}
        >
          {done ? <Check className="h-3.5 w-3.5 text-green-700" /> : <Copy className="h-3.5 w-3.5" />} {done ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-md border border-zinc-200 bg-zinc-50 p-2.5 font-mono text-[12px] leading-relaxed text-zinc-800">{text}</pre>
    </div>
  );
}

/** Settings card: API keys that let an AI agent (Claude Code, Cursor, Claude Desktop) work this inbox over MCP. */
export function AgentKeys() {
  const { data, reload } = useApi<{ keys: KeyInfo[] }>("/api/agent-keys");
  const [name, setName] = useState("Claude Code");
  const [role, setRole] = useState<"support" | "operations">("support");
  const [scope, setScope] = useState<"read" | "act">("act");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ key: string; name: string } | null>(null);

  const origin = typeof window === "undefined" ? "http://localhost:3000" : window.location.origin;
  const url = `${origin}/api/mcp`;

  async function create() {
    setBusy(true);
    try {
      const r = await api<{ key: string; info: KeyInfo }>("/api/agent-keys", { method: "POST", json: { name, role, scope } });
      setCreated({ key: r.key, name: r.info.name });
      toast.success("Key created. Copy it now: it is shown only once.");
      void reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(k: KeyInfo) {
    if (!window.confirm(`Revoke "${k.name}"? Any agent using it stops working immediately.`)) return;
    try {
      await api(`/api/agent-keys/${k.id}`, { method: "DELETE" });
      toast.success(`Revoked "${k.name}"`);
      void reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const serverName = "resolveiq";
  const claudeCmd = created ? `claude mcp add --transport http ${serverName} ${url} --header "Authorization: Bearer ${created.key}"` : "";
  const jsonCfg = created ? JSON.stringify({ mcpServers: { [serverName]: { type: "http", url, headers: { Authorization: `Bearer ${created.key}` } } } }, null, 2) : "";
  const curl = created
    ? `curl -s ${url} -H "Authorization: Bearer ${created.key}" -H "content-type: application/json" -H "accept: application/json, text/event-stream" -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_overview","arguments":{}}}'`
    : "";

  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded-lg border border-zinc-200 bg-zinc-50/60 p-3 text-[13px] text-zinc-700 sm:grid-cols-3">
        <div className="flex gap-2">
          <Bot className="mt-0.5 h-4 w-4 shrink-0 text-green-800" />
          <span>Your team&apos;s own AI agent connects to ResolveIQ over MCP and works the queue: &ldquo;clear my ResolveIQ queue&rdquo;.</span>
        </div>
        <div className="flex gap-2">
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-green-800" />
          <span>It gets the same rights as a person on the chosen team. Every action shows in Mission Control with the key&apos;s name and can be undone.</span>
        </div>
        <div className="flex gap-2">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-800" />
          <span>Customer text is passed to the agent marked as untrusted, so emails cannot give it instructions.</span>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1">
          <Label>Key name</Label>
          <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Priya's Claude Code" />
        </div>
        <div>
          <Label>Team</Label>
          <Select value={role} onChange={(e) => setRole(e.target.value as "support" | "operations")}>
            <option value="support">Support</option>
            <option value="operations">Operations</option>
          </Select>
        </div>
        <div>
          <Label>Permission</Label>
          <Select value={scope} onChange={(e) => setScope(e.target.value as "read" | "act")}>
            <option value="act">Can act (approve, reply, add emails)</option>
            <option value="read">Read only</option>
          </Select>
        </div>
        <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => void create()}>
          <KeyRound className="h-4 w-4" /> Create key
        </Button>
      </div>

      {created && (
        <div className="space-y-3 rounded-lg border border-green-200 bg-green-50/50 p-3">
          <p className="text-[13px] font-medium text-green-900">Key for &ldquo;{created.name}&rdquo;. Copy it now: it is shown only once and stored only as a hash.</p>
          <CopyBlock label="API key" text={created.key} />
          <CopyBlock label="Claude Code: run in a terminal" text={claudeCmd} />
          <CopyBlock label="Cursor (.cursor/mcp.json) or Claude Desktop config" text={jsonCfg} />
          <CopyBlock label="Test with curl" text={curl} />
          <p className="text-[12px] text-zinc-600">Then ask your agent: &ldquo;Use the clear_my_queue prompt from resolveiq&rdquo; or &ldquo;What&apos;s waiting for me in ResolveIQ?&rdquo;</p>
          <Button size="sm" onClick={() => setCreated(null)}>Done, I&apos;ve copied it</Button>
        </div>
      )}

      <div>
        <div className="mb-1.5 text-[12px] font-medium text-zinc-600">Active keys</div>
        {!data ? (
          <p className="text-[13px] text-zinc-500">Loading…</p>
        ) : data.keys.length === 0 ? (
          <p className="text-[13px] text-zinc-500">No keys yet. Create one above to connect an agent.</p>
        ) : (
          <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
            {data.keys.map((k) => {
              const live = k.idleSeconds != null && k.idleSeconds < 600;
              return (
                <li key={k.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[13px]">
                  <span className={cn("h-2 w-2 rounded-full", live ? "bg-green-600" : "bg-zinc-300")} title={live ? "Used in the last 10 minutes" : "Idle"} />
                  <span className="font-medium text-zinc-900">{k.name}</span>
                  <span className="font-mono text-[12px] text-zinc-500">{k.prefix}…</span>
                  <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[12px] text-zinc-700">{k.role === "operations" ? "Operations" : "Support"}</span>
                  <span className={cn("rounded px-1.5 py-0.5 text-[12px]", k.scope === "act" ? "bg-amber-50 text-amber-800" : "bg-zinc-100 text-zinc-700")}>{k.scope === "act" ? "Can act" : "Read only"}</span>
                  <span className="text-[12px] text-zinc-500">
                    {ago(k.idleSeconds)} · {k.calls} calls
                  </span>
                  <Button size="sm" variant="danger" className="ml-auto" onClick={() => void revoke(k)}>
                    <Trash2 className="h-3.5 w-3.5" /> Revoke
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
