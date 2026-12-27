"use client";

import { easeCubicOut } from "d3-ease";
import { timer, type Timer } from "d3-timer";
import { useEffect, useRef } from "react";

import { RAMPS } from "@/components/marketing/service-figure";

const ACROSS = 34; // dots along one side
const MS = 520;

/** The letter being read, on a board of dots. The dots that change light up or go out from left to right; the board is still otherwise. */
export function DotLetter({ letter }: { letter: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const showRef = useRef<(letter: string) => void>(() => {});

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    const pad = document.createElement("canvas");
    const pen = pad.getContext("2d", { willReadFrequently: true });
    if (!canvas || !ctx || !pen) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const rows = Math.floor(ACROSS / 0.866);
    const dots = Array.from({ length: rows * ACROSS }, (_, i) => {
      const row = Math.floor(i / ACROSS), col = i % ACROSS;
      return { x: (col + (row % 2 ? 0.75 : 0.25)) / ACROSS, y: ((row + 0.5) * 0.866) / ACROSS, grain: Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1), from: 0, now: 0, to: 0 };
    });
    let side = 0;
    let clock: Timer | null = null;

    const draw = () => {
      const styles = getComputedStyle(canvas);
      const ramp = RAMPS.orange[document.documentElement.classList.contains("light") ? "light" : "dark"];
      ctx.clearRect(0, 0, side, side);
      for (const { x, y, grain, now } of dots) {
        ctx.fillStyle = now > 0.02 ? ramp(0.3 + now * (0.22 + 0.3 * grain)) : styles.color;
        ctx.beginPath();
        ctx.arc(x * side, y * side, (side / ACROSS) * (0.12 + 0.27 * now), 0, 7);
        ctx.fill();
      }
    };
    const show = (next: string) => {
      const size = 340;
      pad.width = pad.height = size;
      pen.font = `600 ${size * 0.98}px ${getComputedStyle(canvas).fontFamily}`;
      pen.textAlign = "center";
      const box = pen.measureText(next);
      pen.fillText(next, size / 2, (size + box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2);
      const { data } = pen.getImageData(0, 0, size, size);
      for (const dot of dots) {
        dot.from = dot.now;
        dot.to = data[(Math.min(size - 1, Math.floor(dot.y * size)) * size + Math.floor(dot.x * size)) * 4 + 3] > 127 ? 1 : 0;
      }
      clock?.stop();
      if (still) {
        for (const dot of dots) dot.now = dot.to;
        return draw();
      }
      clock = timer((ms) => {
        const t = Math.min(1, ms / MS);
        for (const dot of dots) dot.now = dot.from + (dot.to - dot.from) * easeCubicOut(Math.min(1, Math.max(0, t * 1.8 - dot.x * 0.8)));
        draw();
        if (t === 1) clock?.stop();
      });
    };
    showRef.current = show;

    const resize = new ResizeObserver(() => {
      side = canvas.clientWidth;
      const ratio = Math.min(devicePixelRatio, 2);
      canvas.width = canvas.height = side * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw();
    });
    const theme = new MutationObserver(draw);
    resize.observe(canvas);
    theme.observe(document.documentElement, { attributeFilter: ["class"] });
    return () => {
      clock?.stop();
      resize.disconnect();
      theme.disconnect();
    };
  }, []);

  useEffect(() => {
    let live = true;
    // The board is cut from the heading face, so wait for it
    document.fonts.ready.then(() => live && showRef.current(letter));
    return () => {
      live = false;
    };
  }, [letter]);

  return <canvas ref={ref} className="g-board" aria-hidden />;
}
