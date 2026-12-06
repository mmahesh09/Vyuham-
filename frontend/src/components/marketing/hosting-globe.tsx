"use client";

import type { COBEOptions } from "cobe";

import { Globe } from "@/components/ui/globe";

/**
 * A slowly turning globe in the site's dark palette. The orange markers sit on common cloud regions
 * (Virginia, Oregon, São Paulo, Dublin, Frankfurt, Mumbai, Singapore, Tokyo, Sydney); they are not customers.
 */
const CONFIG: COBEOptions = {
  width: 800,
  height: 800,
  onRender: () => {},
  devicePixelRatio: 2,
  phi: 0,
  theta: 0.25,
  dark: 1,
  diffuse: 1.2,
  mapSamples: 16000,
  mapBrightness: 3,
  baseColor: [0.16, 0.16, 0.18],
  markerColor: [247 / 255, 107 / 255, 21 / 255],
  glowColor: [0.12, 0.12, 0.13],
  markers: [
    { location: [38.9, -77.4], size: 0.07 },
    { location: [45.6, -121.2], size: 0.05 },
    { location: [-23.55, -46.63], size: 0.05 },
    { location: [53.35, -6.26], size: 0.05 },
    { location: [50.11, 8.68], size: 0.06 },
    { location: [19.08, 72.88], size: 0.07 },
    { location: [1.35, 103.82], size: 0.06 },
    { location: [35.68, 139.69], size: 0.05 },
    { location: [-33.87, 151.21], size: 0.04 },
  ],
};

export function HostingGlobe() {
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[520px]">
      <Globe config={CONFIG} className="max-w-none" />
    </div>
  );
}
