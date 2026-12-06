"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { FigureStep } from "./figures.generated";

const TOUR_MS = 2800;
const RESUME_MS = 6000;

/** "translate(12.3 -4)" (an SVG transform attribute) as a CSS transform, so it can transition. */
const cssTranslate = (value: string) => value.replace(/translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)/, "translate($1px, $2px)");

/**
 * Moves an isometric figure between its poses. The art starts as an <img> of its SVG file, so it shows with no
 * script and costs nothing until it nears the viewport; then the same file is fetched and inlined, and this
 * only writes styles on its `[data-part]` groups, so nothing re-renders per pose. It tours by itself while on
 * screen, pauses while the pointer is over it, and steps on tap, click or the arrow keys. With reduced motion
 * it holds still and changes only when asked.
 */
export function IsoStage({
  steps,
  label,
  src,
  width,
  height,
  description,
}: {
  steps: FigureStep[];
  label: string;
  src: string;
  width: number;
  height: number;
  description: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const art = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [live, setLive] = useState(false);

  // Inline the SVG once the figure is within a screen or so of the viewport.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let cancelled = false;
    const near = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        near.disconnect();
        fetch(src)
          .then((response) => (response.ok ? response.text() : Promise.reject(new Error(String(response.status)))))
          .then((text) => {
            if (cancelled || !art.current) return;
            const svg = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
            if (svg.nodeName !== "svg") return;
            svg.querySelector("style")?.remove();
            svg.classList.remove("iso");
            svg.removeAttribute("data-theme");
            art.current.replaceChildren(document.importNode(svg, true));
            setLive(true);
          })
          .catch(() => {
            /* The <img> stays: the figure still shows, it just doesn't move. */
          });
      },
      { rootMargin: "600px 0px" },
    );
    near.observe(el);
    return () => {
      cancelled = true;
      near.disconnect();
    };
  }, [src]);
  const touring = useRef(true);
  const resume = useRef<number>(0);

  // Write the pose onto the parts.
  useEffect(() => {
    const el = root.current;
    if (!el || !live) return;
    for (const [part, pose] of Object.entries(steps[step].parts)) {
      const node = el.querySelector<SVGElement>(`[data-part="${part}"]`);
      if (!node) continue;
      if (pose.transform) node.style.transform = cssTranslate(pose.transform);
      if (pose.d) node.style.setProperty("d", `path("${pose.d}")`);
      if (pose.opacity) node.style.opacity = pose.opacity;
    }
    const readout = el.closest(".iso-card")?.querySelector("[data-readout]");
    if (readout) readout.textContent = steps[step].readout;
  }, [step, steps, live]);

  // The idle tour: only while visible, never with reduced motion.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let timer = 0;
    const schedule = () => {
      window.clearInterval(timer);
      if (visible && !still.matches) {
        timer = window.setInterval(() => {
          if (touring.current) setStep((s) => (s + 1) % steps.length);
        }, TOUR_MS);
      }
    };
    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    }, { threshold: 0.35 });
    seen.observe(el);
    still.addEventListener("change", schedule);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(resume.current);
      seen.disconnect();
      still.removeEventListener("change", schedule);
    };
  }, [steps.length]);

  const hold = useCallback(() => {
    touring.current = false;
    window.clearTimeout(resume.current);
    resume.current = window.setTimeout(() => (touring.current = true), RESUME_MS);
  }, []);

  const go = useCallback(
    (next: number) => {
      hold();
      setStep(((next % steps.length) + steps.length) % steps.length);
    },
    [hold, steps.length],
  );

  return (
    <>
      <div
        ref={root}
        className="iso-stage"
        role="group"
        aria-roledescription="figure"
        aria-label={label}
        tabIndex={0}
        onPointerEnter={(e) => e.pointerType === "mouse" && hold()}
        onClick={() => go(step + 1)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowDown") go(step + 1);
          else if (e.key === "ArrowLeft" || e.key === "ArrowUp") go(step - 1);
          else if (e.key === "Home") go(0);
          else if (e.key === "End") go(steps.length - 1);
          else return;
          e.preventDefault();
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- an SVG that is swapped for its inline copy */}
        <img src={src} width={width} height={height} alt={description} loading="lazy" decoding="async" hidden={live} className="iso-still" />
        <div ref={art} className="iso-art" aria-hidden />
      </div>
      <ol className="iso-steps" aria-label={`${label}: steps`}>
        {steps.map((s, i) => (
          <li key={s.readout}>
            <button type="button" aria-label={s.readout} aria-current={i === step ? "step" : undefined} onClick={() => go(i)} />
          </li>
        ))}
      </ol>
    </>
  );
}
