"use client";

import { LazyMount } from "@/components/marketing/lazy-mount";
import { DottedMap } from "@/components/ui/dotted-map";

/**
 * Where hosted PostgreSQL and MySQL commonly run (large public cloud regions), plus where Vyuham is
 * made. These are illustrative regions, not customers: Vyuham connects to a database in any of them.
 */
const REGIONS = [
  { lat: 22.5, lng: 79, size: 1.1, pulse: true }, // India: where Vyuham is built
  { lat: 1.35, lng: 103.82, size: 0.55 }, // Singapore
  { lat: 35.68, lng: 139.69, size: 0.55 }, // Tokyo
  { lat: -33.87, lng: 151.21, size: 0.55 }, // Sydney
  { lat: 50.11, lng: 8.68, size: 0.55 }, // Frankfurt
  { lat: 51.51, lng: -0.13, size: 0.55 }, // London
  { lat: 38.95, lng: -77.45, size: 0.55 }, // N. Virginia
  { lat: 45.6, lng: -121.2, size: 0.55 }, // Oregon
  { lat: -23.55, lng: -46.63, size: 0.55 }, // São Paulo
];

export function RegionsMap() {
  return (
    <figure>
      {/* Built only when it nears the viewport: ~1,850 dots. The 2:1 box holds the space until then. */}
      <LazyMount minHeight="0px" className="aspect-[2/1] text-line-strong">
        <DottedMap
          role="img"
          aria-label="World map marking India, where Vyuham is built, and eight common cloud regions for hosted databases"
          markers={REGIONS}
          markerColor="#f76b15"
          dotRadius={0.22}
          className="h-auto w-full"
        />
      </LazyMount>
      <figcaption className="mt-4 flex flex-wrap gap-x-6 gap-y-2 font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
        <span className="flex items-center gap-2">
          <span aria-hidden className="size-2 rounded-full bg-primary" /> Built in India
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden className="size-1.5 rounded-full bg-primary/70" /> Common cloud regions for hosted databases
        </span>
      </figcaption>
    </figure>
  );
}
