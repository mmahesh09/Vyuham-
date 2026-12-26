"use client";

import { useEffect, useRef } from "react";

/** Holds the drawings inside on their first frame until they scroll into view, then plays them once, or with `replay` each time they come back into view. Without JS they simply show. */
export function Seen({ className, children, onSeen, replay = false }: { className?: string; children: React.ReactNode; onSeen?: () => void; replay?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const callback = useRef(onSeen);
  useEffect(() => {
    callback.current = onSeen;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Back to the first frame, then hold
    const rewind = () => {
      el.dataset.seen = "reset";
      void el.offsetWidth;
      el.dataset.seen = "wait";
    };
    // The drawings began playing when the HTML arrived, out of sight
    if (el.getBoundingClientRect().top > window.innerHeight * 0.8) rewind();
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio < 0.35) {
          if (replay && !entry.isIntersecting) rewind();
          return;
        }
        el.dataset.seen = "in";
        callback.current?.();
        if (!replay) observer.disconnect();
      },
      { threshold: [0, 0.35] },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [replay]);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
