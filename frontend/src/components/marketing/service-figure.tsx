"use client";

import { easeCubicInOut, easeCubicOut } from "d3-ease";
import { interpolateRgbBasis } from "d3-interpolate";
import { timer, type Timer } from "d3-timer";
import { useEffect, useRef } from "react";

import { whenNear } from "@/components/marketing/when-near";

/*
 * The three services as solids drawn in dots, after modal.com's hero shapes. Each frame sends one ray per dot into a
 * small scene (boxes and spheres in a [-1, 1] space) and lights the dot by the face it meets. D3 supplies the clock,
 * the easing and the colour ramp. It runs only while on screen; with reduced motion it draws one still frame.
 */

export type Service = "analytics" | "engineering" | "learning";
type Vec = [number, number, number];
type Tone = keyof typeof RAMPS;
type Box = { min: Vec; max: Vec; lift?: number; tone?: Tone };
type Ball = { at: Vec; r: number; lift: number };
type Wire = { from: Vec; to: Vec; pulse: number };
type Scene = { boxes: Box[]; balls: Ball[]; wires: Wire[] };

const PITCH = 6.5; // px between dots
const TILT = 0.52; // the camera looks down by this much, in radians
/** Dim to bright, in the dark theme and the light one. The metals are the pipeline's own stages. */
export const RAMPS = {
  orange: {
    dark: interpolateRgbBasis(["#4a1d06", "#a8430a", "#f76b15", "#ffa63d", "#ffd98a"]),
    light: interpolateRgbBasis(["#e3c3b0", "#e08a55", "#d9560f", "#b4400a", "#7c2a05"]),
  },
  bronze: {
    dark: interpolateRgbBasis(["#331709", "#7e3c18", "#bd6530", "#e08f58", "#f5c299"]),
    light: interpolateRgbBasis(["#e2cbbd", "#c99270", "#a8592a", "#8a431a", "#5e2b0e"]),
  },
  silver: {
    dark: interpolateRgbBasis(["#22272a", "#525b61", "#8f999f", "#c6ced3", "#f4f6f8"]),
    light: interpolateRgbBasis(["#d3d6d8", "#a9afb4", "#7c848a", "#596067", "#3a4046"]),
  },
  gold: {
    dark: interpolateRgbBasis(["#3f2904", "#946108", "#dc9d14", "#ffc53d", "#ffebae"]),
    light: interpolateRgbBasis(["#eadcb0", "#d3ad45", "#b98a0c", "#946b00", "#664900"]),
  },
};
const STAGES: Tone[] = ["bronze", "silver", "gold"];

/** 0 to 1 and back, once every `seconds`. */
const wave = (t: number, seconds: number, shift = 0) => easeCubicInOut(1 - Math.abs(((((t / seconds + shift) % 1) + 1) % 1) * 2 - 1));

/** Four bars that keep rising from left to right while each one breathes. */
function analytics(t: number): Scene {
  const heights = [0.6, 1, 1.4, 2];
  return {
    boxes: heights.map((h, i) => {
      const grown = h * (0.82 + 0.18 * wave(t, 6, i * 0.14)) * easeCubicOut(Math.min(1, t / 1.2));
      const x = -1 + i * 0.56;
      return { min: [x, -0.95, -0.16], max: [x + 0.32, -0.95 + grown, 0.16], lift: i === 3 ? 0.22 : 0 };
    }),
    balls: [],
    wires: [],
  };
}

/** Bronze, Silver, Gold: three slabs, lit in turn from the bottom up. */
function engineering(t: number): Scene {
  const lit = (t / 1.6) % 3;
  return {
    boxes: [-0.78, -0.08, 0.62].map((y, i) => {
      const near = Math.max(0, 1 - Math.abs(lit - i - 0.5) / 0.9);
      const lift = 0.05 * easeCubicInOut(near);
      return { min: [-0.82, y + lift, -0.82], max: [0.82, y + 0.18 + lift, 0.82], tone: STAGES[i], lift: 0.32 * easeCubicInOut(near) };
    }),
    balls: [],
    wires: [],
  };
}

const LAYERS: Vec[][] = [
  [[-0.9, 0.62, 0], [-0.9, 0, 0], [-0.9, -0.62, 0]],
  [[0, 0.5, 0.45], [0, 0.5, -0.45], [0, -0.5, 0.45], [0, -0.5, -0.45]],
  [[0.86, 0, 0]],
];

/** A small network: a signal crosses from the inputs to the one answer. */
function learning(t: number): Scene {
  const at = ((t / 3.2) % 1) * 2.6; // 0 to 2 along the layers, then a rest
  const balls = LAYERS.flatMap((layer, i) => layer.map((p) => ({ at: p, r: i === 2 ? 0.36 : 0.21, lift: 0.4 * Math.max(0, 1 - Math.abs(at - i) / 0.4) })));
  const wires = LAYERS.slice(0, 2).flatMap((layer, i) => layer.flatMap((from) => LAYERS[i + 1].map((to) => ({ from, to, pulse: at - i }))));
  return { boxes: [], balls, wires };
}

const SCENES = { analytics, engineering, learning };
const TURN = { analytics: 0.42, engineering: 0.785, learning: 0.35 };
const SWING = { analytics: 0.2, engineering: 0.42, learning: 0.42 }; // the bars hide each other past this

/** The light on the first solid a ray meets, or -1, and its colour. The ray starts at `o` and runs along `d`. */
function hit({ boxes, balls }: Scene, o: Vec, d: Vec): [number, Tone] {
  let best = Infinity, light = -1, colour: Tone = "orange";
  for (const { min, max, lift = 0, tone = "orange" } of boxes) {
    let near = -Infinity, far = Infinity, axis = 0;
    for (let k = 0; k < 3; k++) {
      const a = (min[k] - o[k]) / d[k], b = (max[k] - o[k]) / d[k];
      if (Math.min(a, b) > near) { near = Math.min(a, b); axis = k; }
      far = Math.min(far, Math.max(a, b));
    }
    if (near > far || near >= best) continue;
    best = near;
    // Tops are dim, one side is mid, the other catches the light
    light = [0.78, 0.34, 0.2][axis] + lift;
    colour = tone;
  }
  for (const { at, r, lift } of balls) {
    const m: Vec = [o[0] - at[0], o[1] - at[1], o[2] - at[2]];
    const b = m[0] * d[0] + m[1] * d[1] + m[2] * d[2];
    const disc = b * b - (m[0] ** 2 + m[1] ** 2 + m[2] ** 2 - r * r);
    if (disc < 0) continue;
    const near = -b - Math.sqrt(disc);
    if (near >= best) continue;
    best = near;
    const normal = m.map((v, k) => (v + d[k] * near) / r);
    light = 0.2 + 0.5 * Math.max(0, normal[0] * 0.75 + normal[1] * 0.5 - normal[2] * 0.3) + lift;
    colour = "orange";
  }
  return [light, colour];
}

export function ServiceFigure({ kind, label }: { kind: Service; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let size = 0;
    let clock: Timer | null = null;
    let elapsed = 0; // seconds shown so far, kept while the figure is off screen
    let last = -1;

    const draw = (t: number) => {
      const scene = SCENES[kind](t);
      const theme = document.documentElement.classList.contains("light") ? "light" : "dark";
      const yaw = TURN[kind] + SWING[kind] * Math.sin(t * 0.45);
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(TILT), sx = Math.sin(TILT);
      // The view's right, up and forward directions in the scene
      const right: Vec = [cy, 0, sy], up: Vec = [-sx * sy, cx, sx * cy], ahead: Vec = [-cx * sy, -sx, cx * cy];
      const scale = size / 2.66;
      const flat = (p: Vec) => [
        size / 2 + scale * (p[0] * right[0] + p[2] * right[2]),
        size / 2 - scale * (p[0] * up[0] + p[1] * up[1] + p[2] * up[2]),
      ];
      const wires = scene.wires.map((w) => ({ a: flat(w.from), b: flat(w.to), pulse: w.pulse }));

      ctx.clearRect(0, 0, size, size);
      const rowGap = PITCH * 0.866;
      for (let row = 0; row * rowGap < size; row++) {
        for (let col = 0; col * PITCH < size; col++) {
          const x = col * PITCH + (row % 2 ? PITCH / 2 : 0);
          const y = row * rowGap;
          const u = (x - size / 2) / scale, v = (size / 2 - y) / scale;
          const o = right.map((r, k) => r * u + up[k] * v - ahead[k] * 5) as Vec;
          const [met, tone] = hit(scene, o, ahead);
          let light = met;
          if (light < 0) {
            for (const { a, b, pulse } of wires) {
              const dx = b[0] - a[0], dy = b[1] - a[1];
              const s = ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy);
              if (s < 0 || s > 1 || Math.hypot(x - a[0] - s * dx, y - a[1] - s * dy) > PITCH * 0.5) continue;
              light = Math.max(light, 0.08 + 0.8 * Math.max(0, 1 - Math.abs(pulse - s) / 0.22));
            }
          }
          if (light < 0) continue;
          const grain = Math.abs((Math.sin(row * 78.233 + col * 12.9898) * 43758.5453) % 1);
          light = Math.min(1, light * (0.72 + 0.4 * grain) + 0.06 * Math.sin(t * 2 + grain * 40));
          ctx.fillStyle = RAMPS[tone][theme](Math.max(0, light));
          if (light > 0.62) {
            ctx.globalAlpha = 0.16;
            ctx.beginPath();
            ctx.arc(x, y, PITCH * 0.85, 0, 7);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(x, y, PITCH * (0.24 + 0.16 * Math.max(0, light)), 0, 7);
          ctx.fill();
        }
      }
    };

    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const measure = () => {
      size = canvas.clientWidth;
      const ratio = Math.min(devicePixelRatio, 2);
      canvas.width = canvas.height = size * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw(still ? 4 : elapsed);
    };
    const resize = new ResizeObserver(measure);
    const theme = new MutationObserver(measure);
    const seen = new IntersectionObserver(([entry]) => {
      clock?.stop();
      clock = null;
      if (still || !entry.isIntersecting) return;
      const from = elapsed;
      last = -1;
      clock = timer((ms) => {
        if (ms - last < 32) return; // 30 frames a second is plenty for a slow turn
        last = ms;
        elapsed = from + ms / 1000;
        draw(elapsed);
      });
    });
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

  return <canvas ref={ref} className="d-figure" role="img" aria-label={label} />;
}
