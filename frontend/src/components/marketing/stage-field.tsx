"use client";

import { easeCubicOut } from "d3-ease";
import { timer, type Timer } from "d3-timer";
import { useEffect, useRef } from "react";

import { RAMPS } from "@/components/marketing/service-figure";
import { whenNear } from "@/components/marketing/when-near";

/*
 * The field of dots behind each service's drawing, in the same dots as the figures below it and the blog covers. It moves
 * while the drawing plays, slows down and rests; with reduced motion it is one still frame.
 */

export type Field = "rows" | "lanes" | "nodes";

const PITCH = 7; // px between dots
const ROW = PITCH * 0.866; // px between rows
const SECONDS = 5; // how long it moves each time it comes into view
const LEVELS = 14; // shades per ramp
const CELL = 6; // the box one dot is stamped in: it holds the largest dot and clears its neighbours

const ridge = (distance: number, width: number) => Math.exp(-((distance / width) ** 2));

/** How bright a dot is, 0 to 1. `x` and `y` run from 0 to 1 across the stage; `t` is seconds. */
const FIELDS: Record<Field, (x: number, y: number, t: number) => number> = {
  // Analytics: series that swell and cross
  rows: (x, y, t) => {
    let light = 0;
    for (let k = 0; k < 7; k++) {
      const line = 0.04 + k * 0.155 + 0.055 * Math.sin(x * 7 + k * 1.7 + t * 0.7) + 0.03 * Math.sin(x * 15 - k + t * 0.5);
      light = Math.max(light, ridge(y - line, 0.034) * (0.55 + 0.45 * Math.sin(x * 5 - k * 2.1 + t)));
    }
    return light;
  },
  // Engineering: batches travelling left to right along their lanes
  lanes: (x, y, t) => {
    const lane = Math.floor(y * 13);
    const across = Math.abs(y * 13 - lane - 0.5);
    const along = (((x * 2.2 - t * 0.22 + lane * 0.37) % 1) + 1) % 1;
    return across > 0.33 ? 0 : 0.12 + 0.88 * along ** 2.4;
  },
  // Machine learning: contours around two groups
  nodes: (x, y, t) => {
    const a = Math.hypot(x - 0.06, y - 0.1), b = Math.hypot(x - 0.96, y - 0.92);
    const rings = 0.5 + 0.5 * Math.sin((Math.min(a, b) * 9 - t * 0.14) * Math.PI * 2);
    return rings ** 2 * (1 - 0.75 * Math.min(1, Math.min(a, b) / 0.75));
  },
};

export function StageField({ kind }: { kind: Field }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d", { willReadFrequently: true }); // kept in memory: one upload a frame, not thousands of GPU stamps
    if (!canvas || !ctx) return;
    let clock: Timer | null = null;
    let now = 0, width = 0, height = 0;

    let ratio = 1;
    let stamps: HTMLCanvasElement[][] = [];
    let dots: { x: number; y: number; u: number; v: number; tone: number; level: number; hidden: boolean }[] = [];

    /** One picture of a dot per ramp and shade: stamping them is far cheaper than drawing thousands of circles. */
    const cut = () => {
      const theme = document.documentElement.classList.contains("light") ? "light" : "dark";
      stamps = (kind === "lanes" ? [RAMPS.bronze, RAMPS.gold] : [RAMPS.orange]).map((ramp) =>
        Array.from({ length: LEVELS + 1 }, (_, level) => {
          const stamp = document.createElement("canvas");
          stamp.width = stamp.height = Math.ceil(CELL * ratio);
          const pen = stamp.getContext("2d");
          if (pen && level > 0) {
            pen.scale(ratio, ratio);
            pen.fillStyle = ramp[theme]((level / LEVELS) * 0.8);
            pen.arc(CELL / 2, CELL / 2, PITCH * (0.15 + 0.25 * (level / LEVELS)), 0, 7);
            pen.fill();
          }
          return stamp;
        }),
      );
      for (const dot of dots) dot.level = 0;
      ctx.clearRect(0, 0, width, height);
    };

    /** Repaints only the dots whose shade changed. They never touch, so each can be wiped on its own. */
    const draw = (moving = false) => {
      for (const dot of dots) {
        if (moving && dot.hidden) continue;
        const level = Math.round(Math.min(1, Math.max(0, FIELDS[kind](dot.u, dot.v, now))) * LEVELS);
        if (level === dot.level) continue;
        dot.level = level;
        ctx.clearRect(dot.x, dot.y, CELL, CELL);
        if (level) ctx.drawImage(stamps[dot.tone][level], dot.x, dot.y, CELL, CELL);
      }
    };

    const measure = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      ratio = Math.min(devicePixelRatio, 2);
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      dots = [];
      // Dots behind the drawing are painted once, for while it fades in, and then left alone
      const box = canvas.getBoundingClientRect();
      const covers = [...(canvas.parentElement?.querySelectorAll(".v-card, .v-ask__box") ?? [])].map((el) => el.getBoundingClientRect());
      const covered = (x: number, y: number) =>
        covers.some((c) => x - CELL > c.left - box.left && x + CELL < c.right - box.left && y - CELL > c.top - box.top && y + CELL < c.bottom - box.top);
      for (let row = 0; row * ROW < height + PITCH; row++) {
        for (let col = 0; col * PITCH < width + PITCH; col++) {
          const px = col * PITCH + (row % 2 ? PITCH / 2 : 0), py = row * ROW;
          // Lanes refine from bronze to gold, as the pipeline's stages do
          const grain = Math.abs((Math.sin(row * 78.233 + col * 12.9898) * 43758.5453) % 1);
          const tone = kind === "lanes" && px / width > 0.3 + 0.4 * grain ? 1 : 0;
          dots.push({ x: px - CELL / 2, y: py - CELL / 2, u: px / width, v: py / height, tone, level: 0, hidden: covered(px, py) });
        }
      }
      cut();
      draw();
    };
    const resize = new ResizeObserver(measure);
    const theme = new MutationObserver(() => {
      cut();
      draw();
    });
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const seen = new IntersectionObserver(
      ([entry]) => {
        clock?.stop();
        if (still || !entry.isIntersecting) return;
        const from = now;
        let last = -1;
        clock = timer((ms) => {
          if (ms - last < 48) return; // 20 frames a second is plenty for a slow drift
          last = ms;
          const done = Math.min(1, ms / (SECONDS * 1000));
          now = from + SECONDS * easeCubicOut(done);
          draw(true);
          if (done === 1) clock?.stop();
        });
      },
      { threshold: 0.35 },
    );
    const stopWaiting = whenNear(canvas, () => {
      resize.observe(canvas);
      theme.observe(document.documentElement, { attributeFilter: ["class"] });
      seen.observe(canvas);
    });
    return () => {
      clock?.stop();
      stopWaiting();
      resize.disconnect();
      theme.disconnect();
      seen.disconnect();
    };
  }, [kind]);

  return <canvas ref={ref} className="d-stage__field" aria-hidden />;
}
