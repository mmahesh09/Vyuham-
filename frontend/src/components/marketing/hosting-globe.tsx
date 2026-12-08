"use client";

import type { COBEOptions } from "cobe";
import { useCallback, useRef, useState } from "react";

import { Globe, phiFacing, projectLocation } from "@/components/ui/globe";

/**
 * A turning globe in the site's dark palette. The orange markers sit on common cloud regions where hosted
 * PostgreSQL and MySQL often run; they are not customers. Drag to turn it, or pick a region and it turns there.
 */
const REGIONS: { name: string; location: [number, number] }[] = [
  { name: "Northern Virginia", location: [38.9, -77.4] },
  { name: "Oregon", location: [45.6, -121.2] },
  { name: "São Paulo", location: [-23.55, -46.63] },
  { name: "Dublin", location: [53.35, -6.26] },
  { name: "Frankfurt", location: [50.11, 8.68] },
  { name: "Mumbai", location: [19.08, 72.88] },
  { name: "Singapore", location: [1.35, 103.82] },
  { name: "Tokyo", location: [35.68, 139.69] },
  { name: "Sydney", location: [-33.87, 151.21] },
];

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
  markers: REGIONS.map((r) => ({ location: r.location, size: 0.06 })),
};

export function HostingGlobe() {
  const [active, setActive] = useState<number | null>(null);
  const pins = useRef<(HTMLSpanElement | null)[]>([]);

  // Place each label over its marker; labels on the far side fade out and stop taking the pointer.
  const onFrame = useCallback((phi: number, theta: number) => {
    REGIONS.forEach((region, i) => {
      const pin = pins.current[i];
      if (!pin) return;
      const { x, y, front } = projectLocation(region.location, phi, theta);
      pin.style.transform = `translate3d(${(x * 100).toFixed(2)}cqw, ${(y * 100).toFixed(2)}cqw, 0)`;
      const seen = front > 0.12;
      pin.style.opacity = seen ? "1" : "0";
      pin.dataset.hidden = seen ? "false" : "true";
    });
  }, []);

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="relative mx-auto aspect-square w-full max-w-[520px] [container-type:inline-size]">
        <Globe config={CONFIG} className="max-w-none" focus={active === null ? null : phiFacing(REGIONS[active].location[1])} onFrame={onFrame} />
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          {REGIONS.map((region, i) => (
            <span
              key={region.name}
              ref={(el) => {
                pins.current[i] = el;
              }}
              className="absolute left-0 top-0 opacity-0 transition-opacity duration-300 will-change-transform"
            >
              <span
                className={`block -translate-x-1/2 -translate-y-[calc(100%+10px)] whitespace-nowrap rounded-md border px-2 py-1 text-[12px] leading-none transition-[opacity,transform] duration-200 ${
                  active === i
                    ? "border-primary/60 bg-surface text-text opacity-100"
                    : "border-line bg-surface/80 text-muted opacity-0"
                }`}
              >
                {region.name}
              </span>
            </span>
          ))}
        </div>
      </div>
      <ul className="flex max-w-[520px] flex-wrap justify-center gap-2" aria-label="Turn the globe to a cloud region">
        {REGIONS.map((region, i) => (
          <li key={region.name}>
            <button
              type="button"
              aria-pressed={active === i}
              onClick={() => setActive(active === i ? null : i)}
              className="min-h-11 rounded-full border border-line px-3 text-[13px] text-muted transition-colors duration-150 active:bg-surface-2 hover:border-line-strong hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-pressed:border-primary/60 aria-pressed:text-text"
            >
              {region.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
