"use client";

import { animate } from "animejs";
import { useEffect, useRef, useState } from "react";

export type TourStep = {
  /** Anchor for links to this feature (#analytics, #pipelines…). */
  id: string;
  title: string;
  text: string;
  points: string[];
  caption: string;
  visual: React.ReactNode;
};

/**
 * The product, one feature at a time. On wide screens the steps scroll on the left while the figure
 * on the right stays pinned and swaps to the step in the middle of the viewport (anime.js brings the
 * new one in). Below lg each step simply carries its own figure. Native scrolling throughout: the
 * page is never hijacked.
 */
export function FeatureTour({ steps }: { steps: TourStep[] }) {
  const [active, setActive] = useState(0);
  const stepRefs = useRef<(HTMLLIElement | null)[]>([]);
  const panelRefs = useRef<(HTMLDivElement | null)[]>([]);
  const mounted = useRef(false);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(Number((entry.target as HTMLElement).dataset.index));
        }
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    stepRefs.current.forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const panel = panelRefs.current[active];
    if (panel) animate(panel, { opacity: [0, 1], y: [24, 0], duration: 700, ease: "outExpo" });
  }, [active]);

  const figure = (step: TourStep, i: number) => (
    <figure>
      {step.visual}
      <figcaption className="mt-4 font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
        <span className="text-highlight">Fig. {String(i + 2).padStart(2, "0")}</span> — {step.caption}
      </figcaption>
    </figure>
  );

  return (
    <div className="grid gap-x-12 lg:grid-cols-12">
      <ol className="lg:col-span-5">
        {steps.map((step, i) => {
          const on = i === active;
          return (
            <li
              key={step.title}
              ref={(el) => {
                stepRefs.current[i] = el;
              }}
              id={step.id}
              data-index={i}
              aria-current={on ? "step" : undefined}
              className={`flex scroll-mt-16 flex-col justify-center border-t border-line py-12 transition-opacity duration-300 lg:min-h-[72vh] lg:py-16 ${on ? "" : "lg:opacity-35"}`}
            >
              <span className={`font-mono text-[12px] tabular-nums transition-colors ${on ? "text-highlight" : "text-faint"}`}>
                {String(i + 1).padStart(2, "0")} / {String(steps.length).padStart(2, "0")}
              </span>
              <h3 className="mt-4 text-[clamp(26px,2.6vw,36px)] font-semibold leading-[1.08] tracking-[-0.035em] text-white">{step.title}</h3>
              <p className="mt-4 max-w-[42ch] text-[17px] leading-[1.6] text-muted">{step.text}</p>
              <ul className="mt-6 flex flex-col gap-2">
                {step.points.map((point) => (
                  <li key={point} className="flex items-baseline gap-3 text-[15px] text-muted">
                    <span aria-hidden className="h-px w-3 shrink-0 translate-y-[-4px] bg-primary" />
                    {point}
                  </li>
                ))}
              </ul>
              <div className="mt-10 lg:hidden">{figure(step, i)}</div>
            </li>
          );
        })}
      </ol>

      <div aria-hidden className="hidden lg:col-span-7 lg:block">
        <div className="sticky top-[max(96px,calc(50vh-300px))] grid">
          {steps.map((step, i) => (
            <div
              key={step.title}
              ref={(el) => {
                panelRefs.current[i] = el;
              }}
              className={`[grid-area:1/1] ${i === active ? "visible" : "invisible"}`}
            >
              {figure(step, i)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
