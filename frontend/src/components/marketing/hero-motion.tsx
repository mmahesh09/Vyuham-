"use client";

import { createTimeline, stagger } from "animejs";
import { useEffect } from "react";

/**
 * The hero's entrance, as one anime.js timeline: the metadata row settles, the headline's two lines
 * rise through their masks, then the pitch, the actions and the product follow. Elements carry
 * `data-hero` ("line", "text", "media"); the marketing layout hides them before first paint
 * (`.motion-ok`), and a CSS fallback shows them if this never runs.
 */
export function HeroMotion() {
  useEffect(() => {
    if (!document.documentElement.classList.contains("motion-ok")) return;

    const q = (kind: string) => document.querySelectorAll<HTMLElement>(`[data-hero='${kind}']`);
    const [meta, ...rest] = Array.from(q("text"));
    const tl = createTimeline({ defaults: { ease: "outExpo" } });
    if (meta) tl.add(meta, { opacity: [0, 1], duration: 700 });
    tl.add(q("line"), { opacity: [0, 1], y: ["105%", "0%"], duration: 1200, delay: stagger(110) }, "-=500")
      .add(rest, { opacity: [0, 1], y: [16, 0], duration: 900, delay: stagger(80) }, "-=800")
      .add(q("media"), { opacity: [0, 1], y: [40, 0], duration: 1200 }, "-=700");

    return () => {
      tl.revert();
    };
  }, []);

  return null;
}
