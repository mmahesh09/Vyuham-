import Link from "next/link";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type Stat = {
  label: string;
  value: React.ReactNode;
  /** One short line under the value (a unit, a comparison, a cause). */
  hint?: React.ReactNode;
  /** Colours the value when something needs attention. */
  tone?: "default" | "bad" | "warn";
  href?: string;
};

/** Key numbers as a row of small cards: label, the figure in mono, one line of context. */
export function StatStrip({ stats, loading, className }: { stats: Stat[]; loading?: boolean; className?: string }) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-2.5 sm:grid-cols-3",
        stats.length >= 5 ? "xl:grid-cols-5" : stats.length === 4 ? "lg:grid-cols-4" : "",
        "[&>*]:rounded-2xl [&>*]:border [&>*]:border-line [&>*]:bg-surface",
        className,
      )}
    >
      {stats.map((s) => {
        const body = (
          <>
            <span className="text-[12px] text-faint">{s.label}</span>
            <span className="mt-1 flex flex-col gap-0.5">
              {loading ? (
                <Skeleton className="h-6 w-16" />
              ) : (
                <span className={cn("type-kpi", s.tone === "bad" ? "text-destructive" : s.tone === "warn" ? "text-warning-foreground" : "text-text")}>{s.value}</span>
              )}
              {s.hint && <span className="truncate text-[12px] text-faint">{s.hint}</span>}
            </span>
          </>
        );
        return s.href ? (
          <Link key={s.label} href={s.href} className="flex min-w-0 flex-col px-4 py-3.5 transition-colors hover:border-line-strong">
            {body}
          </Link>
        ) : (
          <div key={s.label} className="flex min-w-0 flex-col px-4 py-3.5">
            {body}
          </div>
        );
      })}
    </div>
  );
}
