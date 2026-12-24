"use client";

import { useEffect, useRef } from "react";

/**
 * A 2px orange line along the top of the window that fills as the article is read. Tracks the element with
 * `targetId` (the article body), not the whole page, so it reaches the end with the last paragraph.
 * Transform-only and rAF-throttled; hidden for people who prefer reduced motion.
 */
export function ReadingProgress({ targetId }: { targetId: string }) {
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const target = document.getElementById(targetId);
    const el = bar.current;
    if (!target || !el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = target.getBoundingClientRect();
      const total = rect.height - window.innerHeight * 0.5;
      const progress = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 1;
      el.style.transform = `scaleX(${progress})`;
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [targetId]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-30 h-0.5 motion-reduce:hidden">
      <div ref={bar} className="h-full origin-left scale-x-0 bg-primary" />
    </div>
  );
}
