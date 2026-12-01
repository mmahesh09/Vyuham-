"use client";

import { Check, ChevronDown, Search, X } from "lucide-react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/** Search, filters and a clear action above a table. Put `Facet`s (or any small control) in `children`. */
export function FilterBar({
  search,
  onSearch,
  placeholder = "Search…",
  onClear,
  children,
  trailing,
  className,
}: {
  search: string;
  onSearch: (v: string) => void;
  placeholder?: string;
  /** Shown as "Clear" when given; pass it only while a filter is active. */
  onClear?: () => void;
  children?: React.ReactNode;
  /** Right-aligned extras: a count, a view switch. */
  trailing?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <label className="relative flex h-8 w-full items-center sm:w-64">
        <span className="sr-only">{placeholder}</span>
        <Search className="pointer-events-none absolute left-2.5 size-3.5 text-faint" aria-hidden />
        <input
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder={placeholder}
          className="h-8 w-full rounded-md border border-line-strong bg-surface pl-8 pr-2.5 text-[13px] text-text outline-none placeholder:text-faint focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 [&::-webkit-search-cancel-button]:hidden"
        />
      </label>
      {children}
      {onClear && (
        <button type="button" onClick={onClear} className="flex h-8 items-center gap-1 rounded-md px-2 text-[12.5px] text-faint transition-colors hover:bg-surface-2 hover:text-text">
          <X className="size-3.5" aria-hidden />
          Clear
        </button>
      )}
      {trailing && <div className="ml-auto flex items-center gap-2">{trailing}</div>}
    </div>
  );
}

export type FacetOption<V extends string> = { value: V; label: React.ReactNode; count?: number };

/** A single-choice filter as a dashed button that shows its value once picked. `null` means any. */
export function Facet<V extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: V | null;
  onChange: (v: V | null) => void;
  options: FacetOption<V>[];
}) {
  const picked = options.find((o) => o.value === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12.5px] transition-colors",
              picked ? "border-line-strong bg-surface text-text" : "border-dashed border-line-strong text-muted hover:bg-surface hover:text-text",
            )}
          />
        }
      >
        {label}
        {picked && (
          <>
            <span className="h-3.5 w-px bg-line-strong" aria-hidden />
            <span className="font-medium">{picked.label}</span>
          </>
        )}
        <ChevronDown className="size-3.5 text-faint" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-44">
        <DropdownMenuItem onClick={() => onChange(null)}>
          <Check className={cn("size-3.5", value === null ? "opacity-100" : "opacity-0")} aria-hidden />
          Any {label.toLowerCase()}
        </DropdownMenuItem>
        {options.map((o) => (
          <DropdownMenuItem key={o.value} onClick={() => onChange(o.value)}>
            <Check className={cn("size-3.5", value === o.value ? "opacity-100" : "opacity-0")} aria-hidden />
            <span className="flex-1">{o.label}</span>
            {o.count != null && <span className="font-mono text-[11.5px] tabular-nums text-faint">{o.count}</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
