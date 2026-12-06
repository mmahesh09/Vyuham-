import { PlusIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/** A partner's logo, once there is one. Until then a slot shows a plus. */
export type Logo = { src: string; alt: string; width?: number; height?: number };

/**
 * A four-across (two on phones) grid of logo slots ruled by hairlines that run to the screen's
 * edges, with plus marks where the rules cross. Pass `logos` to fill slots in order; empty slots
 * stay open, so the grid can stand before anyone is on it.
 */
export function LogoCloud({
  logos = [],
  slots = 8,
  className,
  ...props
}: React.ComponentProps<"div"> & { logos?: Logo[]; slots?: number }) {
  const cells = Array.from({ length: Math.max(slots, logos.length) }, (_, i) => logos[i]);
  const cols = 4;
  const rows = Math.ceil(cells.length / cols);

  return (
    <div className={cn("relative grid grid-cols-2 border-x border-line md:grid-cols-4", className)} {...props}>
      <div aria-hidden className="pointer-events-none absolute -top-px left-1/2 w-screen -translate-x-1/2 border-t border-line" />

      {cells.map((logo, i) => {
        const mdRow = Math.floor(i / cols);
        const mdCol = i % cols;
        const smRow = Math.floor(i / 2);
        const smRows = Math.ceil(cells.length / 2);
        // Alternate fills like a chequerboard, per breakpoint.
        const tintSm = (smRow + (i % 2)) % 2 === 0;
        const tintMd = (mdRow + mdCol) % 2 === 0;
        return (
          <div
            key={logo?.alt ?? `slot-${i}`}
            className={cn(
              "relative flex min-h-[104px] items-center justify-center px-4 py-8 md:p-8",
              tintSm ? "bg-surface/50" : "bg-bg",
              tintMd ? "md:bg-surface/50" : "md:bg-bg",
              // Inner rules only: right edge except on the last column, bottom edge except on the last row.
              i % 2 === 0 && "border-r border-line",
              mdCol < cols - 1 ? "md:border-r md:border-line" : "md:border-r-0",
              smRow < smRows - 1 && "border-b border-line",
              mdRow < rows - 1 ? "md:border-b md:border-line" : "md:border-b-0",
            )}
          >
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element -- partner SVGs at their own size
              <img
                alt={logo.alt}
                src={logo.src}
                width={logo.width}
                height={logo.height}
                className="pointer-events-none h-5 w-auto select-none brightness-0 invert"
              />
            ) : (
              <PlusIcon className="size-5 text-faint" strokeWidth={1} aria-hidden />
            )}

            {/* Cross marks where the inner rules meet (desktop grid) */}
            {mdCol < cols - 1 && mdRow < rows - 1 && (
              <PlusIcon
                aria-hidden
                strokeWidth={1}
                className="absolute -bottom-3 -right-3 z-10 hidden size-6 text-muted md:block"
              />
            )}
          </div>
        );
      })}

      <div aria-hidden className="pointer-events-none absolute -bottom-px left-1/2 w-screen -translate-x-1/2 border-b border-line" />
    </div>
  );
}
