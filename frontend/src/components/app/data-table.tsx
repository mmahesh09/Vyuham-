"use client";

import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type Column<T> = {
  id: string;
  header: React.ReactNode;
  cell: (row: T) => React.ReactNode;
  /** Makes the column sortable by this value. */
  sortValue?: (row: T) => string | number | null | undefined;
  align?: "left" | "right";
  /** Tailwind width class, e.g. "w-32". Unset columns share the rest. */
  width?: string;
  /** Hidden below this breakpoint so phones keep the essentials. */
  hideBelow?: "sm" | "md" | "lg" | "xl";
  /** Mono, tabular figures: IDs, counts, sizes, timestamps. */
  mono?: boolean;
};

const HIDE: Record<NonNullable<Column<unknown>["hideBelow"]>, string> = {
  sm: "max-sm:hidden",
  md: "max-md:hidden",
  lg: "max-lg:hidden",
  xl: "max-xl:hidden",
};

type Sort = { id: string; dir: "asc" | "desc" } | null;

/**
 * Dense list table for workspace objects (datasets, pipelines, runs, members). Sticky header,
 * click-to-sort, 36px rows, a whole-row link when `href` is given, and its own loading, empty and
 * error rows so callers never hand-roll them. For browsing a dataset's rows use the data grid instead.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  href,
  onRowClick,
  loading,
  error,
  empty,
  defaultSort = null,
  className,
  maxHeight,
  caption,
}: {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  href?: (row: T) => string;
  onRowClick?: (row: T) => void;
  loading?: boolean;
  error?: React.ReactNode;
  /** Shown when there are no rows (after filters). */
  empty?: React.ReactNode;
  defaultSort?: Sort;
  className?: string;
  /** Scroll inside the table past this height, keeping the header visible. */
  maxHeight?: string;
  /** Accessible name for the table. */
  caption?: string;
}) {
  const router = useRouter();
  const [sort, setSort] = useState<Sort>(defaultSort);

  const sorted = useMemo(() => {
    if (!rows) return [];
    const col = sort && columns.find((c) => c.id === sort.id);
    if (!col?.sortValue) return rows;
    const get = col.sortValue;
    const dir = sort!.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = get(a);
      const y = get(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1; // blanks last, whichever direction
      if (y == null) return -1;
      if (typeof x === "number" && typeof y === "number") return (x - y) * dir;
      return String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" }) * dir;
    });
  }, [rows, sort, columns]);

  const toggleSort = (id: string) =>
    setSort((s) => (s?.id !== id ? { id, dir: "asc" } : s.dir === "asc" ? { id, dir: "desc" } : null));

  const clickable = !!(href || onRowClick);
  const open = (row: T, e: React.MouseEvent | React.KeyboardEvent) => {
    // Let inner links, buttons and menus do their own thing.
    if ((e.target as HTMLElement).closest("a,button,input,select,textarea,[role=menuitem],[data-row-stop]")) return;
    if (onRowClick) onRowClick(row);
    else if (href) {
      const to = href(row);
      if ("metaKey" in e && (e.metaKey || e.ctrlKey)) window.open(to, "_blank");
      else router.push(to);
    }
  };

  return (
    <div
      className={cn("relative overflow-auto rounded-lg border border-line bg-surface", className)}
      style={maxHeight ? { maxHeight } : undefined}
    >
      <table className="w-full border-collapse text-[13px]">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="sticky top-0 z-10 bg-surface-2">
          <tr className="shadow-[inset_0_-1px_0_var(--line)]">
            {columns.map((c) => {
              const active = sort?.id === c.id;
              return (
                <th
                  key={c.id}
                  scope="col"
                  aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}
                  className={cn(
                    "h-8 whitespace-nowrap px-3 text-[12px] font-medium text-faint first:pl-4 last:pr-4",
                    c.align === "right" ? "text-right" : "text-left",
                    c.width,
                    c.hideBelow && HIDE[c.hideBelow],
                  )}
                >
                  {c.sortValue ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(c.id)}
                      className={cn("-mx-1 inline-flex items-center gap-1 rounded px-1 transition-colors hover:text-text", active && "text-text", c.align === "right" && "flex-row-reverse")}
                    >
                      {c.header}
                      {active ? (
                        sort!.dir === "asc" ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />
                      ) : (
                        <ChevronsUpDown className="size-3 opacity-50" aria-hidden />
                      )}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {loading && !rows
            ? Array.from({ length: 6 }, (_, i) => (
                <tr key={i} className="border-b border-line last:border-0">
                  {columns.map((c) => (
                    <td key={c.id} className={cn("h-9 px-3 first:pl-4 last:pr-4", c.hideBelow && HIDE[c.hideBelow])}>
                      <Skeleton className={cn("h-3.5", c.align === "right" ? "ml-auto w-12" : "w-3/5")} />
                    </td>
                  ))}
                </tr>
              ))
            : error
              ? (
                  <tr>
                    <td colSpan={columns.length} className="p-3">
                      <InlineAlert>{error}</InlineAlert>
                    </td>
                  </tr>
                )
              : sorted.length === 0
                ? (
                    <tr>
                      <td colSpan={columns.length} className="px-4 py-10 text-center text-[13px] text-faint">
                        {empty ?? "Nothing here yet."}
                      </td>
                    </tr>
                  )
                : sorted.map((row) => (
                    <tr
                      key={rowKey(row)}
                      onClick={clickable ? (e) => open(row, e) : undefined}
                      onKeyDown={clickable ? (e) => e.key === "Enter" && open(row, e) : undefined}
                      tabIndex={clickable ? 0 : undefined}
                      className={cn(
                        "border-b border-line last:border-0",
                        clickable && "cursor-pointer transition-colors duration-75 hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none",
                      )}
                    >
                      {columns.map((c) => (
                        <td
                          key={c.id}
                          className={cn(
                            "h-9 whitespace-nowrap px-3 text-text first:pl-4 last:pr-4",
                            c.align === "right" && "text-right",
                            c.mono && "font-mono text-[12.5px] tabular-nums",
                            c.width,
                            c.hideBelow && HIDE[c.hideBelow],
                          )}
                        >
                          {c.cell(row)}
                        </td>
                      ))}
                    </tr>
                  ))}
        </tbody>
      </table>
    </div>
  );
}
