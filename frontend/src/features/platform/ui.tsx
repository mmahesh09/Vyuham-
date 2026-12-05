"use client";

import { formatDistanceToNow } from "date-fns";

import { cn } from "@/lib/utils";

/** Run, refresh and budget states: a coloured dot plus the word. */
const DOTS: Record<string, string> = {
  success: "bg-success",
  ok: "bg-success",
  failed: "bg-destructive",
  error: "bg-destructive",
  over: "bg-destructive",
  running: "bg-primary animate-pulse",
  refreshing: "bg-primary animate-pulse",
  queued: "bg-faint",
  pending: "bg-faint",
  skipped: "bg-line-strong",
  cancelled: "bg-line-strong",
  not_run: "bg-line-strong",
  paused: "bg-warning",
  warn: "bg-warning",
};

/** Data classifications are labels, not states: a quiet tag whose weight rises with sensitivity. */
const TAGS: Record<string, string> = {
  restricted: "border-destructive/30 text-destructive",
  confidential: "border-warning/40 text-warning-foreground",
  internal: "border-line-strong text-muted",
  public: "border-line text-faint",
};

const WORDS: Record<string, string> = {
  success: "Succeeded", ok: "Up to date", failed: "Failed", running: "Running", refreshing: "Refreshing", queued: "Queued",
  pending: "Waiting", skipped: "Skipped", cancelled: "Cancelled", not_run: "Not run", paused: "Paused", warn: "Near budget", over: "Over budget", error: "Error",
};

/** A small status label. Colour is never the only signal: the word is always there. */
export function Chip({ tone, children, className }: { tone: string; children?: React.ReactNode; className?: string }) {
  const label = children ?? WORDS[tone] ?? tone;
  if (TAGS[tone]) {
    return (
      <span className={cn("inline-flex items-center rounded border px-1.5 text-[11px] font-medium capitalize leading-[18px] whitespace-nowrap", TAGS[tone], className)}>
        {label}
      </span>
    );
  }
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[12px] leading-4 whitespace-nowrap text-muted", className)}>
      <span className={cn("size-1.5 shrink-0 rounded-full", DOTS[tone] ?? DOTS.pending)} aria-hidden />
      {label}
    </span>
  );
}

export function Stat({ label, value, hint, className }: { label: string; value: React.ReactNode; hint?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-lg border border-line bg-surface px-4 py-3", className)}>
      <p className="text-[12px] text-faint">{label}</p>
      <p className="type-kpi mt-1 text-text">{value}</p>
      {hint && <p className="mt-0.5 text-[12px] text-faint">{hint}</p>}
    </div>
  );
}

export function ago(at: string | null | undefined) {
  if (!at) return "never";
  try {
    return formatDistanceToNow(new Date(at), { addSuffix: true });
  } catch {
    return at;
  }
}

/** A plain scrolling table for result rows (previews, samples). */
export function RowsTable({ columns, rows, max = 100, empty = "No rows." }: { columns: string[]; rows: Record<string, unknown>[]; max?: number; empty?: string }) {
  if (!rows.length) return <p className="text-[13px] text-faint">{empty}</p>;
  return (
    <div className="max-h-80 overflow-auto rounded-md border border-line bg-surface">
      <table className="w-full text-left text-[12px]">
        <thead className="sticky top-0 bg-surface-2 text-faint">
          <tr className="shadow-[inset_0_-1px_0_var(--line)]">
            {columns.map((c) => (
              <th key={c} className="h-7 whitespace-nowrap px-3 font-mono text-[11.5px] font-medium">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.slice(0, max).map((r, i) => (
            <tr key={i} className="hover:bg-surface-2/60">
              {columns.map((c) => (
                <td key={c} className="h-7 max-w-[260px] truncate px-3 font-mono tabular-nums text-text">
                  {r[c] == null ? <span className="text-faint">null</span> : String(r[c])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-3">
      <h2 className="text-[13px] font-semibold text-text">{children}</h2>
      {action}
    </div>
  );
}

export function ErrorLine({ error }: { error: unknown }) {
  if (!error) return null;
  return <p role="alert" className="text-[13px] text-destructive">{error instanceof Error ? error.message : String(error)}</p>;
}
