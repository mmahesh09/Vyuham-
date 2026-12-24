"use client";

import { MessageSquareText } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** Marks its box `data-seen` the first time it is well on screen; apple-visuals.css plays the drawing from that. */
export function Seen({ className, children, label }: { className?: string; children: React.ReactNode; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        setSeen(true);
        io.disconnect();
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={className} data-seen={seen || undefined} {...(label && { role: "img", "aria-label": label })}>
      {children}
    </div>
  );
}

/* Three questions on the sample workspace, with the same answers and shapes as the app's own captures
 * (ai-ask.webp and dashboard.webp). `size` is each bar's height against the tallest. */
type Bar = { label: string; size: number };
const ANSWERS: { q: string; a: string; note: string; bars?: Bar[]; line?: number[] }[] = [
  {
    q: "Revenue by channel",
    a: "Direct leads with 41% of total revenue",
    note: "3.2M of 7.8M comes from Direct",
    bars: [{ label: "Direct", size: 100 }, { label: "Email", size: 57 }, { label: "Ads", size: 51 }, { label: "Referral", size: 33 }],
  },
  {
    q: "Revenue by month",
    a: "Revenue is up 25% in Nov 2026",
    note: "From 872.5K in October to 1.1M",
    line: [34, 36, 37, 50, 49, 56, 61, 73, 72, 73, 80, 100],
  },
  {
    q: "Revenue by product",
    a: "Brass lamp leads with 31% of total revenue",
    note: "Six products, highest first",
    bars: [{ label: "Brass lamp", size: 100 }, { label: "", size: 63 }, { label: "", size: 53 }, { label: "Teak tray", size: 43 }, { label: "", size: 41 }, { label: "", size: 17 }],
  },
];

/** The Ask box, asking by itself until the reader picks a question. Stands still under reduced motion. */
export function AskDemo() {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [auto, setAuto] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const io = new IntersectionObserver(([e]) => setAuto(e.isIntersecting), { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const [picked, setPicked] = useState(false);
  const running = auto && !picked;
  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(() => setAt((i) => (i + 1) % ANSWERS.length), 5200);
    return () => window.clearTimeout(timer);
  }, [running, at]);

  const { q, a, note, bars, line } = ANSWERS[at];
  const points = line?.map((v, i) => `${(i / (line.length - 1)) * 1000},${300 - v * 2.8}`).join(" ");

  return (
    <div ref={ref} className="a-demo">
      <div className="a-demo__box">
        <MessageSquareText aria-hidden />
        <p>
          <span key={at} style={{ "--len": q.length } as React.CSSProperties}>
            {q}
          </span>
        </p>
        <span className="a-demo__go" aria-hidden>
          Ask
        </span>
      </div>
      <div className="a-demo__picks" role="group" aria-label="Pick a question">
        {ANSWERS.map((x, i) => (
          <button
            key={x.q}
            type="button"
            aria-pressed={at === i}
            onClick={() => {
              setPicked(true);
              setAt(i);
            }}
          >
            {x.q}
          </button>
        ))}
      </div>
      <div key={at} className="a-demo__answer">
        <p className="a-demo__a">{a}</p>
        <p className="a-demo__note">{note}</p>
        {bars && (
          <div className="a-demo__bars" aria-hidden>
            {bars.map((b, i) => (
              <div key={i} style={{ "--h": `${b.size}%`, "--i": i } as React.CSSProperties}>
                <i />
                <span>{b.label}</span>
              </div>
            ))}
          </div>
        )}
        {points && (
          <div className="a-demo__line" aria-hidden>
            <svg viewBox="0 0 1000 300" preserveAspectRatio="none">
              <polygon points={`0,300 ${points} 1000,300`} />
              <polyline points={points} pathLength={1} />
            </svg>
            <p>
              <span>Dec 2025</span>
              <span>Nov 2026</span>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
