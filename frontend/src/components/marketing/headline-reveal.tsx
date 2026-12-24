"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import "./headline-reveal.css";

/** `.s-words` headings play their own word rise (RevealWords), so they are left out here. */
const HEADLINES = ".site :is(.s-h2, .s-statement, .d-h2):not(.s-words)";

/**
 * Section headlines reveal line by line as they scroll into view (see headline-reveal.css).
 *
 * Only headlines below the fold when a page opens are hidden, and only by a class this component adds, so a
 * headline it never saw (rendered later, or replaced by React) is simply shown. Each scroll frame checks the
 * waiting headlines: one that reaches the lower part of the screen plays its reveal, one that was scrolled past
 * in a single jump is just shown. Runs again on each marketing route change, because the layout that mounts it
 * stays in place between pages. Nothing is hidden without JS or with reduced motion.
 */
export function HeadlineReveal() {
  const pathname = usePathname();

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const waiting = new Set(
      Array.from(document.querySelectorAll<HTMLElement>(HEADLINES)).filter(
        (el) => el.getBoundingClientRect().top >= window.innerHeight,
      ),
    );
    waiting.forEach((el) => el.classList.add("hr-wait"));

    // Only the headline's own sweep ends the reveal: animations inside it (a <Key> phrase) bubble here too.
    const done = (e: AnimationEvent) => {
      if (e.target !== e.currentTarget) return;
      (e.currentTarget as HTMLElement).classList.remove("hr-in");
      e.currentTarget?.removeEventListener("animationend", done as EventListener);
    };
    let frame = 0;
    const check = () => {
      frame = 0;
      for (const el of waiting) {
        const box = el.getBoundingClientRect();
        if (!el.isConnected || box.top >= window.innerHeight * 0.88) continue;
        waiting.delete(el);
        el.classList.remove("hr-wait");
        if (box.bottom > 0) {
          el.addEventListener("animationend", done);
          el.classList.add("hr-in");
        }
      }
      if (!waiting.size) window.removeEventListener("scroll", onScroll);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    check();

    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
      waiting.forEach((el) => el.classList.remove("hr-wait"));
    };
  }, [pathname]);

  return null;
}
