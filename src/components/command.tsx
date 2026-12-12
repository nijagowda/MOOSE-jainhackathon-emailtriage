"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Compass, Inbox, KanbanSquare, LayoutDashboard, RotateCcw, Search, Settings, Ticket } from "lucide-react";
import { api } from "@/lib/api";
import { useOps } from "@/lib/ops";
import { cn } from "@/lib/format";
import { PriorityBadge } from "./badges";
import type { Urgency } from "@/lib/format";

interface TicketLite {
  id: number;
  label: string;
  title: string;
  customerName: string | null;
  customerEmail: string;
  priority: Urgency;
  status: string;
}

interface Item {
  key: string;
  group: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  priority?: Urgency;
  run: () => void;
}

/** ⌘K palette: jump to any ticket or page, or run a demo action, without leaving the keyboard. */
export function CommandPalette() {
  const { paletteOpen } = useOps();
  // Mounted only while open, so every opening starts with a fresh query.
  return paletteOpen ? <Palette /> : null;
}

function Palette() {
  const { setPaletteOpen, advanceClock, resetClock, loadSample, setGuideOpen, guideOpen } = useOps();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [tickets, setTickets] = useState<TicketLite[]>([]);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    api<{ tickets: TicketLite[] }>("/api/tickets")
      .then((d) => setTickets(d.tickets))
      .catch(() => setTickets([]));
  }, []);

  const close = () => setPaletteOpen(false);

  const items = useMemo<Item[]>(() => {
    const go = (href: string) => () => {
      close();
      router.push(href);
    };
    const act = (fn: () => unknown) => () => {
      close();
      void fn();
    };
    const base: Item[] = [
      { key: "p-mission", group: "Pages", label: "Mission Control", icon: <LayoutDashboard className="h-4 w-4" />, run: go("/mission") },
      { key: "p-dash", group: "Pages", label: "Dashboard", icon: <LayoutDashboard className="h-4 w-4" />, run: go("/dashboard") },
      { key: "p-inbox", group: "Pages", label: "Inbox", icon: <Inbox className="h-4 w-4" />, run: go("/inbox") },
      { key: "p-board", group: "Pages", label: "Action Board", icon: <KanbanSquare className="h-4 w-4" />, run: go("/board") },
      { key: "p-settings", group: "Pages", label: "Settings", icon: <Settings className="h-4 w-4" />, run: go("/settings") },
      { key: "a-sample", group: "Actions", label: "Load sample inbox", icon: <Inbox className="h-4 w-4" />, run: act(loadSample) },
      { key: "a-1h", group: "Actions", label: "Demo clock +1 hour", hint: "trigger SLA escalations", icon: <Clock className="h-4 w-4" />, run: act(() => advanceClock(60)) },
      { key: "a-3h", group: "Actions", label: "Demo clock +3 hours", icon: <Clock className="h-4 w-4" />, run: act(() => advanceClock(180)) },
      { key: "a-reset", group: "Actions", label: "Reset demo clock", icon: <RotateCcw className="h-4 w-4" />, run: act(resetClock) },
      { key: "a-guide", group: "Actions", label: guideOpen ? "Hide demo guide" : "Show demo guide", icon: <Compass className="h-4 w-4" />, run: act(() => setGuideOpen(!guideOpen)) },
    ];
    const ticketItems: Item[] = tickets.map((t) => ({
      key: `t-${t.id}`,
      group: "Tickets",
      label: `${t.label} · ${t.title}`,
      hint: t.customerName ?? t.customerEmail,
      icon: <Ticket className="h-4 w-4" />,
      priority: t.priority,
      run: go(`/tickets/${t.id}`),
    }));
    const needle = q.trim().toLowerCase();
    if (!needle) return [...base, ...ticketItems.slice(0, 6)];
    const words = needle.split(/\s+/);
    const match = (i: Item) => words.every((w) => `${i.label} ${i.hint ?? ""}`.toLowerCase().includes(w));
    return [...base.filter(match), ...ticketItems.filter(match).slice(0, 30)];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, tickets, guideOpen]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(items.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      items[active]?.run();
    }
  }

  let lastGroup = "";
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-zinc-900/30 p-4 pt-[12vh]" onMouseDown={close}>
      <div role="dialog" aria-modal="true" aria-label="Command palette" className="w-full max-w-xl overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-zinc-100 px-3">
          <Search className="h-4 w-4 text-zinc-400" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKey}
            placeholder="Search tickets, customers, pages or actions…"
            className="h-11 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-400"
            aria-label="Search"
          />
          <kbd className="rounded border border-zinc-200 px-1.5 text-[10px] text-zinc-500">Esc</kbd>
        </div>
        <div ref={listRef} className="thin-scroll max-h-[55vh] overflow-y-auto p-1.5" role="listbox">
          {items.length === 0 && <div className="px-3 py-8 text-center text-xs text-zinc-500">No matches for “{q}”.</div>}
          {items.map((it, i) => {
            const header = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            return (
              <div key={it.key}>
                {header && <div className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">{header}</div>}
                <button
                  data-idx={i}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={it.run}
                  className={cn("flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px]", i === active ? "bg-zinc-100 text-zinc-900" : "text-zinc-700")}
                >
                  <span className="text-zinc-400">{it.icon}</span>
                  <span className="min-w-0 flex-1 truncate">{it.label}</span>
                  {it.hint && <span className="max-w-[40%] truncate text-[11px] text-zinc-400">{it.hint}</span>}
                  {it.priority && <PriorityBadge value={it.priority} />}
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-3 border-t border-zinc-100 px-3 py-1.5 text-[10px] text-zinc-400">
          <span>↑↓ navigate</span>
          <span>↵ open</span>
          <span className="ml-auto">⌘K anywhere</span>
        </div>
      </div>
    </div>
  );
}
