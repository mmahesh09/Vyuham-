import { cn } from "@/lib/utils";

import type { ColumnProfile, ColumnType } from "./types";

const TYPE_LABEL: Record<ColumnType, string> = { number: "number", date: "date", category: "category", text: "text" };
// A faint tint per type so a column list scans by type, without turning into confetti.
const TYPE_TINT: Record<ColumnType, string> = {
  number: "text-[#1f6f8b] dark:text-[#6cc3df]",
  date: "text-[#7a4fb5] dark:text-[#b69bea]",
  category: "text-[#8a5a0b] dark:text-[#e0b25c]",
  text: "text-faint",
};

/** A column's type as a small mono tag, as an editor would show it. */
export function TypeBadge({ type }: { type: ColumnType }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded border border-line bg-surface-2 px-1 font-mono text-[11px] leading-[18px]", TYPE_TINT[type])}>
      {TYPE_LABEL[type]}
    </span>
  );
}

/** What we detected about each column before saving: type, how often it's empty, a few examples. */
export function ColumnSummary({ columns }: { columns: ColumnProfile[] }) {
  return (
    <div className="overflow-auto rounded-lg border border-line bg-surface">
      <table className="w-full text-[13px]">
        <thead className="bg-surface-2 text-left text-[12px] text-faint">
          <tr className="shadow-[inset_0_-1px_0_var(--line)]">
            <th className="h-8 px-4 font-medium">Column</th>
            <th className="h-8 w-28 px-3 font-medium">Type</th>
            <th className="h-8 w-24 px-3 text-right font-medium">Empty</th>
            <th className="h-8 px-3 pr-4 font-medium max-sm:hidden">Examples</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {columns.map((c) => (
            <tr key={c.name}>
              <td className="h-8 px-4">
                <code className="font-mono text-[12.5px] text-text">{c.name}</code>
              </td>
              <td className="px-3">
                <TypeBadge type={c.type} />
              </td>
              <td className={cn("px-3 text-right font-mono text-[12.5px] tabular-nums", c.emptyRatio > 0.2 ? "text-warning-foreground" : "text-faint")}>
                {Math.round(c.emptyRatio * 100)}%
              </td>
              <td className="max-w-[420px] truncate px-3 pr-4 text-muted max-sm:hidden">{c.examples.length ? c.examples.join(" · ") : "No values in preview"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
