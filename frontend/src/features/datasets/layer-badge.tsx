import { cn } from "@/lib/utils";

import type { Layer } from "./api";

// Medallion layers: a small metal-toned square plus the word, readable in light and dark.
const SWATCH: Record<Layer, string> = {
  bronze: "bg-[#b27346]",
  silver: "bg-[#9aa3ad]",
  gold: "bg-[#d0a43a]",
};
const LABEL: Record<Layer, string> = { bronze: "Bronze", silver: "Silver", gold: "Gold" };

/** Bronze / Silver / Gold tag for a dataset. */
export function LayerBadge({ layer, compact = false }: { layer: Layer; compact?: boolean }) {
  return (
    <span
      title={`${LABEL[layer]} layer`}
      className={cn("inline-flex shrink-0 items-center gap-1 text-muted", compact ? "text-[11px]" : "text-[12px]")}
    >
      <span className={cn("size-2 rounded-[2px]", SWATCH[layer])} aria-hidden />
      {compact ? <span className="sr-only">{LABEL[layer]}</span> : LABEL[layer]}
    </span>
  );
}
