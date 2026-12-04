"use client";

import { Check, CircleAlert, LoaderCircle } from "lucide-react";
import Link from "next/link";

import { isCopying, useDataset, type Dataset } from "@/features/datasets/api";
import { cn } from "@/lib/utils";

const nf = new Intl.NumberFormat("en-US");

/** One newly added dataset, followed until its first copy succeeds or fails. */
export function CopyStatus({ dataset, onOpen }: { dataset: Dataset; onOpen: () => void }) {
  const d = useDataset(dataset.id).data ?? dataset;
  const copying = isCopying(d);
  const failed = !!d.sync_error;
  const Icon = failed ? CircleAlert : d.last_synced_at ? Check : LoaderCircle;
  return (
    <Link href={`/data/${d.id}`} onClick={onOpen} className="flex items-center gap-3 rounded-xl border border-line p-3 transition-colors hover:border-primary/40">
      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", failed ? "bg-destructive/15 text-destructive" : d.last_synced_at ? "bg-success/15 text-success" : "bg-surface-2 text-muted")}>
        <Icon className={cn("size-4", copying && "animate-spin")} aria-hidden />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium text-text">{d.name}</span>
        <span role="status" className={cn("break-words text-[12.5px]", failed ? "text-accent" : "text-faint")}>
          {failed ? `Couldn't copy: ${d.sync_error}` : d.last_synced_at ? `${nf.format(d.row_count)} rows · ${d.columns.length} columns` : copying ? "Copying…" : "Still waiting. Open it to check."}
        </span>
      </span>
    </Link>
  );
}
