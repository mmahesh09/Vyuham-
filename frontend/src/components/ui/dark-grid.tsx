import type { LucideIcon } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type GridFeature = { title: string; icon: LucideIcon; desc: string; badge?: string };

/**
 * A three-across grid of feature cards on the dark site. On hover a card's
 * edge lifts a step and four small squares mark its corners (decoration only; the cards are not controls). Colours come from the site tokens.
 */
export function DarkGrid({
  label,
  title,
  titleId,
  items,
  className,
}: {
  label?: string;
  title: string;
  titleId?: string;
  items: GridFeature[];
  className?: string;
}) {
  return (
    <div className={cn("w-full", className)}>
      <h3
        id={titleId}
        className="max-w-[24ch] text-balance font-display text-[clamp(26px,2.2vw,36px)] font-semibold leading-[1.1] tracking-[-0.02em] text-text"
      >
        {title}
      </h3>
      {label && <p className="mt-2 text-[15px] text-muted">{label}</p>}

      <ul className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {items.map(({ title: name, icon: Icon, desc, badge }) => (
          <li key={name} className="flex">
            <Card
              className="group relative w-full gap-0 overflow-visible rounded-[14px] bg-surface/40 py-0 ring-1 ring-line transition-[box-shadow,background-color] duration-300 hover:bg-surface/70 hover:ring-line-strong motion-reduce:transition-none"
            >
              {/* A faint light from the top-left corner, on hover */}
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 rounded-[14px] bg-gradient-to-br from-white/[0.06] via-white/[0.02] to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100 motion-reduce:transition-none"
              />

              {/* Corner squares, just outside the card */}
              <div aria-hidden className="pointer-events-none absolute inset-0 hidden group-hover:block">
                <span className="absolute -left-1.5 -top-1.5 size-2.5 bg-text" />
                <span className="absolute -right-1.5 -top-1.5 size-2.5 bg-text" />
                <span className="absolute -bottom-1.5 -left-1.5 size-2.5 bg-text" />
                <span className="absolute -bottom-1.5 -right-1.5 size-2.5 bg-text" />
              </div>

              <CardHeader className="relative z-10 flex flex-row items-center gap-3 p-6 pb-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] border border-line-strong bg-surface-2 text-text">
                  <Icon className="size-5" strokeWidth={1.5} aria-hidden />
                </span>
                <CardTitle className="flex flex-wrap items-center gap-2 font-display text-[18px] font-semibold leading-snug tracking-[-0.01em] text-text">
                  <h4 className="contents">{name}</h4>
                  {badge && (
                    <span className="rounded-full border border-line-strong px-2 py-0.5 text-[12px] font-medium leading-none text-muted">
                      {badge}
                    </span>
                  )}
                </CardTitle>
              </CardHeader>

              <CardContent className="relative z-10 px-6 pb-6 text-[16px] leading-[1.6] text-muted">{desc}</CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
