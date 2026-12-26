"use client";

import { interpolateRgb } from "d3-interpolate";
import { useEffect, useRef } from "react";

import { LOGO_PIECES } from "@/components/layout/logo-shapes";

/** Rows in the sample workspace's orders table, as the app reports them (public/product/check-worked.webp). */
const ROWS = 5475;
const READ_MS = 2600;
const REACH = 70; // how far from the pointer a dot lights up, in px

/** One dot per row. They light up once in reading order when the field scrolls into view, and the ones under the
 *  Vyuham mark stay lit. The rest answer the pointer. */
export function RowField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 0, height = 0, cols = 1, pitch = 1, frame = 0, started = 0;
    let read = still ? ROWS : 0;
    let ink = "", hot = "";
    let mark: (string | undefined)[] = []; // the colour of each dot that belongs to the logo
    const logo = new Path2D();
    LOGO_PIECES.forEach((piece) => logo.addPath(new Path2D(piece.d)));
    let pointer: { x: number; y: number } | null = null;

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < ROWS; i++) {
        const x = (i % cols) * pitch + pitch / 2;
        const y = Math.floor(i / cols) * pitch + pitch / 2;
        // Uneven light, the same on every draw: slow patches across the field, and a little grain per dot
        const patch = 0.5 + 0.25 * (Math.sin(x / 83 + Math.sin(y / 61) * 1.7) + Math.sin(y / 47 - x / 139));
        const grain = Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1);
        const front = read < ROWS ? Math.max(0, 1 - (read - i) / 420) : 0;
        const near = pointer ? Math.max(0, 1 - Math.hypot(pointer.x - x, pointer.y - y) / REACH) : 0;
        const lit = i < read ? Math.max(front, near) : 0;
        const bright = i < read ? mark[i] : undefined;
        const size = pitch * (bright ? 0.66 : 0.4);
        ctx.fillStyle = bright ?? (lit > 0.08 ? hot : ink);
        ctx.globalAlpha = bright ? 1 : i >= read ? 0.06 : lit > 0.08 ? 0.3 + 0.5 * lit : 0.06 + 0.16 * patch * patch + 0.1 * grain * patch;
        ctx.fillRect(x - size / 2, y - size / 2, size, size);
      }
    };
    const redraw = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); });
    };
    const play = (now: number) => {
      started ||= now;
      const t = Math.min(1, (now - started) / READ_MS);
      read = Math.round(ROWS * t * (2 - t));
      draw();
      frame = t < 1 ? requestAnimationFrame(play) : 0;
    };
    const measure = () => {
      const style = getComputedStyle(canvas);
      ink = style.color;
      hot = style.getPropertyValue("--d-hot");
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      const ratio = Math.min(devicePixelRatio, 2);
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      cols = Math.ceil(Math.sqrt((ROWS * width) / height));
      while (Math.ceil(ROWS / cols) * (width / cols) > height) cols++;
      pitch = width / cols;
      const light = document.documentElement.classList.contains("light");
      const shade = light ? interpolateRgb("#f76b15", "#b4400a") : interpolateRgb("#ffc53d", "#ff6a0a");
      const side = Math.ceil(ROWS / cols) * pitch * 0.86;
      const top = (Math.ceil(ROWS / cols) * pitch - side) / 2;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      mark = Array.from({ length: ROWS }, (_, i) => {
        const x = (((i % cols) + 0.5) * pitch - (width - side) / 2) * (660 / side);
        const y = ((Math.floor(i / cols) + 0.5) * pitch - top) * (660 / side);
        return ctx.isPointInPath(logo, x, y) ? shade(y / 660) : undefined;
      });
      ctx.restore();
      draw();
    };
    const move = (e: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      pointer = { x: e.clientX - box.x, y: e.clientY - box.y };
      redraw();
    };
    const leave = () => { pointer = null; redraw(); };

    const size = new ResizeObserver(measure);
    size.observe(canvas);
    const theme = new MutationObserver(measure);
    theme.observe(document.documentElement, { attributeFilter: ["class"] });
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      seen.disconnect();
      if (!still) frame = requestAnimationFrame(play);
    }, { threshold: 0.35 });
    seen.observe(canvas);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerleave", leave);
    return () => {
      size.disconnect();
      theme.disconnect();
      seen.disconnect();
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave);
      cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={ref} className="d-rows" role="img" aria-label="5,475 dots, one for each row in the sample orders table, with the Vyuham logo picked out in orange." />;
}
