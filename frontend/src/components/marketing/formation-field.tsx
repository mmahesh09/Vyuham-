"use client";

import { easeCubicInOut } from "d3-ease";
import { interpolateRgb } from "d3-interpolate";
import { timer, type Timer } from "d3-timer";
import { useEffect, useRef, useState } from "react";

import { LOGO_PIECES } from "@/components/layout/logo-shapes";

/*
 * What the name means, drawn in the homepage's dots: five separate tools, whose dots gather into the Vyuham mark. It plays
 * once when it comes into view, then the two buttons replay it either way. With reduced motion it switches without moving.
 */

/** Clockwise from the top, as shares of the drawing's side: where each tool's dots sit on their own. */
const TOOLS = [
  { name: "Pipelines", x: 0.72, y: 0.16 },
  { name: "BI", x: 0.84, y: 0.56 },
  { name: "AI", x: 0.49, y: 0.8 },
  { name: "Monitoring", x: 0.16, y: 0.6 },
  { name: "Sync", x: 0.26, y: 0.17 },
];
const ACROSS = 76; // dots along one side
const MARK = 0.84; // the mark's share of the side
const HOLD_MS = 1300; // the five tools rest before they gather
const MOVE_MS = 2400;
const STAGGER = 0.7; // how far the last dot trails the first, in dot-journeys
const SHADES = 16; // steps from a tool's grey to the mark's orange

type Dot = { from: [number, number]; to: [number, number]; late: number; warm: number; bend: number };

/** Every dot's two places, in shares of the side. */
function arrange(ctx: CanvasRenderingContext2D): Dot[] {
  const pieces = LOGO_PIECES.map((piece) => new Path2D(piece.d));
  const step = 1 / ACROSS;
  const mark: { x: number; y: number; warm: number; angle: number }[] = [];
  for (let row = 0; row * step * 0.866 < 1; row++) {
    for (let col = 0; col < ACROSS; col++) {
      const x = (col + (row % 2 ? 0.75 : 0.25)) * step, y = (row + 0.5) * step * 0.866;
      const u = ((x - 0.5) / MARK + 0.5) * 660, v = ((y - 0.5) / MARK + 0.5) * 660;
      const piece = pieces.findIndex((path) => ctx.isPointInPath(path, u, v));
      if (piece < 0) continue;
      const { from, to } = LOGO_PIECES[piece];
      const dx = to[0] - from[0], dy = to[1] - from[1];
      const warm = Math.min(1, Math.max(0, ((u - from[0]) * dx + (v - from[1]) * dy) / (dx * dx + dy * dy)));
      mark.push({ x, y, warm, angle: (Math.atan2(x - 0.5, 0.5 - y) + Math.PI * 2) % (Math.PI * 2) });
    }
  }
  // Each tool takes the slice of the mark nearest to it, so the dots gather instead of crossing
  mark.sort((a, b) => a.angle - b.angle);
  const share = Math.ceil(mark.length / TOOLS.length);
  return mark.map((dot, i) => {
    const tool = TOOLS[Math.floor(i / share)];
    const n = i % share;
    // A sunflower's packing: an even disc for any number of dots
    const r = Math.sqrt(n + 0.5) * step * 0.56, turn = n * 2.39996;
    const grain = Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1);
    return { from: [tool.x + r * Math.cos(turn), tool.y + r * Math.sin(turn)], to: [dot.x, dot.y], late: grain, warm: dot.warm, bend: 0.05 + 0.07 * grain };
  });
}

export function FormationField() {
  const ref = useRef<HTMLCanvasElement>(null);
  const goRef = useRef<(formed: boolean) => void>(() => {});
  const [formed, setFormed] = useState(false);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dots = arrange(ctx);
    let side = 0;
    let mix = 0; // 0 is five tools, 1 the mark
    let mover: Timer | null = null;
    let hold = 0;
    let shades: string[][] = []; // by place in the mark's gradient, then by how far the dot has come

    const paint = () => {
      const grey = getComputedStyle(canvas).color;
      const light = document.documentElement.classList.contains("light");
      const ramp = light ? interpolateRgb("#f08a1d", "#c94a05") : interpolateRgb("#ffb01b", "#f55a05");
      shades = Array.from({ length: 9 }, (_, w) => {
        const tint = interpolateRgb(grey, ramp(w / 8));
        return Array.from({ length: SHADES + 1 }, (_, s) => tint(s / SHADES));
      });
    };
    const draw = () => {
      ctx.clearRect(0, 0, side, side);
      const r = (side / ACROSS) * 0.37;
      for (const { from, to, late, warm, bend } of dots) {
        const e = easeCubicInOut(Math.min(1, Math.max(0, mix * (1 + STAGGER) - late * STAGGER)));
        const dx = to[0] - from[0], dy = to[1] - from[1];
        const arc = Math.sin(e * Math.PI) * bend;
        ctx.fillStyle = shades[Math.round(warm * 8)][Math.round(e * SHADES)];
        ctx.beginPath();
        ctx.arc((from[0] + dx * e - dy * arc) * side, (from[1] + dy * e + dx * arc) * side, r, 0, 7);
        ctx.fill();
      }
    };
    const go = (on: boolean) => {
      window.clearTimeout(hold);
      mover?.stop();
      setFormed(on);
      const start = mix, end = on ? 1 : 0;
      if (still) {
        mix = end;
        return draw();
      }
      mover = timer((ms) => {
        const done = Math.min(1, ms / (MOVE_MS * Math.abs(end - start) || 1));
        mix = start + (end - start) * done;
        draw();
        if (done === 1) mover?.stop();
      });
    };
    goRef.current = go;

    const resize = new ResizeObserver(() => {
      side = canvas.clientWidth;
      const ratio = Math.min(devicePixelRatio, 2);
      canvas.width = canvas.height = side * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw();
    });
    const theme = new MutationObserver(() => {
      paint();
      draw();
    });
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        seen.disconnect();
        if (still) go(true);
        else hold = window.setTimeout(() => go(true), HOLD_MS);
      },
      { threshold: 0.5 },
    );
    paint();
    resize.observe(canvas);
    theme.observe(document.documentElement, { attributeFilter: ["class"] });
    seen.observe(canvas);
    return () => {
      window.clearTimeout(hold);
      mover?.stop();
      resize.disconnect();
      theme.disconnect();
      seen.disconnect();
    };
  }, []);

  return (
    <div className="a-form">
      <div className="a-form__art" data-formed={formed || undefined}>
        <canvas ref={ref} role="img" aria-label="Five separate clusters of dots, one each for sync, pipelines, BI, AI and monitoring, gather into the Vyuham mark: three pieces around an open centre." />
        <ul aria-hidden>
          {TOOLS.map(({ name, x, y }) => (
            <li key={name} style={{ left: `${x * 100}%`, top: `${(y + 0.155) * 100}%` }}>
              {name}
            </li>
          ))}
        </ul>
      </div>
      <div className="d-views" role="group" aria-label="What the drawing shows">
        <button type="button" aria-pressed={!formed} onClick={() => goRef.current(false)}>
          Five tools
        </button>
        <button type="button" aria-pressed={formed} onClick={() => goRef.current(true)}>
          One formation
        </button>
      </div>
    </div>
  );
}
