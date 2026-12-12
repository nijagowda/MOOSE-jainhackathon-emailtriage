"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Check, Copy, KeyRound, Trash2 } from "lucide-react";
import { api, useApi } from "@/lib/api";
import { cn } from "@/lib/format";
import { Button, Hint, Input, Label, Select } from "./ui";
import { useTeam } from "@/lib/team";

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
  const team = useTeam();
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
    <div data-tour="agent-keys" className="space-y-4">
      <p className="flex items-center gap-1.5 text-[13px] text-zinc-600">
        Your team&apos;s AI agent works this queue: &ldquo;clear my ResolveIQ queue&rdquo;.
        <Hint>It gets the same rights as a person on the chosen team. Every action shows in Mission Control with the key&apos;s name and can be undone. Customer text reaches the agent marked as untrusted, and emails that try to give it instructions can only be decided by a person.</Hint>
      </p>

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1">
          <Label>Key name</Label>
          <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Priya's Claude Code" />
        </div>
        <div>
          <Label>Team</Label>
          <Select value={role} onChange={(e) => setRole(e.target.value as "support" | "operations")}>
            <option value="support">Support</option>
            <option value="operations" disabled={team.role !== "operations"}>
              {team.role === "operations" ? "Operations" : "Operations (switch to Operations first)"}
            </option>
          </Select>
        </div>
        <div>
          <Label>Permission</Label>
          <Select value={scope} onChange={(e) => setScope(e.target.value as "read" | "act")}>
            <option value="act">Can act (approve, reply, add emails)</option>
            <option value="read">Read only</option>
          </Select>
        </div>
        <Button variant="primary" className="rounded-full" loading={busy} disabled={!name.trim()} onClick={() => void create()}>
          <KeyRound className="h-4 w-4" /> Create key
        </Button>
      </div>

      {created && (
        <div className="space-y-3 rounded-2xl border border-green-200 bg-green-50/50 p-4">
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
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Active keys</div>
        {!data ? (
          <p className="text-[13px] text-zinc-500">Loading…</p>
        ) : data.keys.length === 0 ? (
          <p className="rounded-xl bg-zinc-50 px-3 py-6 text-center text-[13px] text-zinc-500">No keys yet.</p>
        ) : (
          <ul className="space-y-1.5">
            {data.keys.map((k) => {
              const live = k.idleSeconds != null && k.idleSeconds < 600;
              return (
                <li key={k.id} className="group/k flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-zinc-50 px-3 py-2.5 text-[13px]" title={`${k.prefix}… · ${ago(k.idleSeconds)} · ${k.calls} calls`}>
                  <span className={cn("h-2 w-2 rounded-full", live ? "bg-green-600" : "bg-zinc-300")} title={live ? "Used in the last 10 minutes" : "Idle"} />
                  <span className="font-medium text-zinc-900">{k.name}</span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[11px] text-zinc-700 ring-1 ring-zinc-200">{k.role === "operations" ? "Operations" : "Support"}</span>
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] ring-1", k.scope === "act" ? "bg-amber-50 text-amber-800 ring-amber-200" : "bg-white text-zinc-700 ring-zinc-200")}>{k.scope === "act" ? "Can act" : "Read only"}</span>
                  <span className="text-[12px] text-zinc-400">{k.calls} calls</span>
                  <Button size="sm" variant="danger" className="ml-auto rounded-full opacity-0 transition focus-visible:opacity-100 group-hover/k:opacity-100 pointer-coarse:opacity-100" onClick={() => void revoke(k)}>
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
