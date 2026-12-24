"use client";

import { useEffect, useRef } from "react";

/** Holds the drawings inside on their first frame until they scroll into view, then plays them once. Without JS they simply show. */
export function Seen({ className, children, onSeen }: { className?: string; children: React.ReactNode; onSeen?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const callback = useRef(onSeen);
  useEffect(() => {
    callback.current = onSeen;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.getBoundingClientRect().top > window.innerHeight * 0.8) {
      // The drawings began playing when the HTML arrived, out of sight. Send them back to the first frame, then hold.
      el.dataset.seen = "reset";
      void el.offsetWidth;
      el.dataset.seen = "wait";
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        el.dataset.seen = "in";
        callback.current?.();
        observer.disconnect();
      },
      { threshold: 0.35 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
