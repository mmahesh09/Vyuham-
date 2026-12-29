"use client";

import { easeCubicInOut } from "d3-ease";
import { interpolateRgb } from "d3-interpolate";
import { timer, type Timer } from "d3-timer";
import { useEffect, useRef, useState } from "react";

import { LOGO_PIECES } from "@/components/layout/logo-shapes";
import { CHANNELS, ORDER_CHANNELS } from "@/components/marketing/sample-orders";
import { whenNear } from "@/components/marketing/when-near";

/** Rows in the sample workspace's orders table, as the app reports them (public/product/check-worked.webp). */
const ROWS = 5475;
const READ_MS = 2600;
const MOVE_MS = 2000; // the whole regrouping, first dot to last
const STAGGER = 0.9; // how far the last dot trails the first, in dot-journeys
const HOLD_MS = [1600, 7500]; // the logo rests, then the channels do
const REACH = 70; // how far from the pointer a dot lights up, in px

/** One dot per row. They light up once in reading order when the field scrolls into view, and the ones under the
 *  Vyuham mark stay lit. The rest answer the pointer. The count beside them keeps pace with the reading. Then the same
 *  dots regroup into a bar per channel, the answer to "revenue by channel", and go back; the buttons do it on request. */
export function RowField() {
  const ref = useRef<HTMLCanvasElement>(null);
  const countRef = useRef<HTMLElement>(null);
  const chartRef = useRef<HTMLUListElement>(null);
  const showRef = useRef<(grouped: boolean) => void>(() => {});
  const [grouped, setGrouped] = useState(false);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d", { willReadFrequently: true });
    const chart = chartRef.current;
    if (!canvas || !ctx || !chart) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 0, height = 0, cols = 1, pitch = 1, gap = 1, frame = 0, started = 0;
    let read = still ? ROWS : 0;
    let ink = "", hot = "";
    let mark: (string | undefined)[] = []; // the colour of each dot that belongs to the logo
    const logo = new Path2D();
    LOGO_PIECES.forEach((piece) => logo.addPath(new Path2D(piece.d)));
    let home: { x: number; y: number; glow: number }[] = [];
    let pixels: ImageData | null = null;
    const colours = new Map<string, number[]>();
    let bars: { x: number; y: number }[] = []; // where each dot stands in its channel's bar
    let barPitch = 1;
    let mix = 0, goal = 0; // 0 is the field, 1 the channels
    let mover: Timer | null = null;
    let pauses: number[] = [];
    let pointer: { x: number; y: number } | null = null;

    // Packed like honeycomb: every other line sits half a step in
    const spot = (i: number) => {
      const line = Math.floor(i / cols);
      return [((i % cols) + (line % 2 ? 0.75 : 0.25)) * pitch, (line + 0.5) * gap];
    };
    /** What never changes between frames: where each dot rests, and how bright. */
    const settle = () => {
      home = Array.from({ length: ROWS }, (_, i) => {
        const [x, y] = spot(i);
        // Uneven light, the same on every draw: slow patches across the field, and a little grain per dot
        const patch = 0.5 + 0.25 * (Math.sin(x / 83 + Math.sin(y / 61) * 1.7) + Math.sin(y / 47 - x / 139));
        const grain = Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1);
        return { x, y, glow: 0.06 + 0.16 * patch * patch + 0.1 * grain * patch };
      });
    };
    /** One soft-edged dot, straight into the pixels. While thousands move, this beats asking the canvas for shapes. */
    const stamp = (cx: number, cy: number, r: number, fill: string, alpha: number) => {
      if (!pixels) return;
      const { width: across, height: down, data } = pixels;
      const ratio = across / width;
      const x = cx * ratio, y = cy * ratio, reach = r * ratio + 0.5;
      let rgb = colours.get(fill);
      if (!rgb) {
        ctx.fillStyle = fill; // the canvas turns any CSS colour into #rrggbb
        const hex = parseInt(String(ctx.fillStyle).slice(1), 16);
        colours.set(fill, (rgb = [hex >> 16, (hex >> 8) & 255, hex & 255]));
      }
      const [red, green, blue] = rgb;
      const solid = Math.max(0, reach - 1) ** 2, edge = reach * reach;
      const top = Math.max(0, Math.floor(y - reach)), bottom = Math.min(down - 1, y + reach);
      const left = Math.max(0, Math.floor(x - reach)), right = Math.min(across - 1, x + reach);
      for (let py = top; py <= bottom; py++) {
        const dy = py + 0.5 - y;
        for (let px = left; px <= right; px++) {
          const dx = px + 0.5 - x;
          const far = dx * dx + dy * dy;
          if (far >= edge) continue;
          const a = (far <= solid ? 1 : reach - Math.sqrt(far)) * alpha * 255;
          const at = (py * across + px) * 4;
          if (a <= data[at + 3]) continue;
          data[at] = red;
          data[at + 1] = green;
          data[at + 2] = blue;
          data[at + 3] = a;
        }
      }
    };
    const draw = () => {
      const moving = mix > 0 && mix < 1;
      if (moving) {
        if (pixels?.width !== canvas.width || pixels.height !== canvas.height) pixels = ctx.createImageData(canvas.width, canvas.height);
        else pixels.data.fill(0);
      }
      // Dots of one shade share a path, so a frame is a few dozen fills instead of thousands
      const shades = new Map<string, Path2D[]>();
      for (let i = 0; i < ROWS; i++) {
        const { x: hx, y: hy, glow } = home[i];
        const go = mix === 0 ? 0 : mix === 1 ? 1 : easeCubicInOut(Math.min(1, Math.max(0, mix * (1 + STAGGER) - (i / ROWS) * STAGGER)));
        const x = hx + (bars[i].x - hx) * go, y = hy + (bars[i].y - hy) * go;
        const front = read < ROWS ? Math.max(0, 1 - (read - i) / 420) : 0;
        const near = pointer ? Math.max(0, 1 - Math.hypot(pointer.x - x, pointer.y - y) / REACH) : 0;
        const lit = i < read ? Math.max(front, near) : 0;
        const bright = i < read ? mark[i] : undefined;
        const leads = ORDER_CHANNELS[i] === 0;
        const alone = bright ? 1 : i >= read ? 0.06 : lit > 0.08 ? 0.3 + 0.5 * lit : glow;
        const fill = go < 0.5 ? (bright ?? (lit > 0.08 ? hot : ink)) : leads ? "#f76b15" : ink;
        const level = Math.round((alone + ((leads ? 1 : 0.42) - alone) * go) * 32);
        const radius = pitch * (bright ? 0.4 : 0.24) * (1 - go) + barPitch * 0.4 * go;
        if (moving) {
          stamp(x, y, radius, fill, level / 32);
          continue;
        }
        let levels = shades.get(fill);
        if (!levels) shades.set(fill, (levels = []));
        const path = (levels[level] ??= new Path2D());
        path.moveTo(x + radius, y);
        path.arc(x, y, radius, 0, 7);
      }
      if (moving && pixels) {
        ctx.putImageData(pixels, 0, 0);
        return;
      }
      ctx.clearRect(0, 0, width, height);
      for (const [fill, levels] of shades) {
        ctx.fillStyle = fill;
        levels.forEach((path, level) => {
          ctx.globalAlpha = level / 32;
          ctx.fill(path);
        });
      }
    };
    const redraw = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); });
    };
    const play = (now: number) => {
      started ||= now;
      const t = Math.min(1, (now - started) / READ_MS);
      read = Math.round(ROWS * t * (2 - t));
      if (countRef.current) countRef.current.textContent = read.toLocaleString("en-US");
      draw();
      frame = t < 1 ? requestAnimationFrame(play) : 0;
      if (t === 1 && !goal) pauses = HOLD_MS.map((ms, i) => window.setTimeout(() => show(i === 0), ms));
    };
    /** Sends the dots to their channels or back to the field, from wherever they are now. */
    const show = (toBars: boolean) => {
      goal = toBars ? 1 : 0;
      setGrouped(toBars);
      mover?.stop();
      if (still) {
        mix = goal;
        draw();
        return;
      }
      const from = mix;
      mover = timer((ms) => {
        mix = from + (goal - from) * Math.min(1, ms / (MOVE_MS * Math.max(0.01, Math.abs(goal - from))));
        draw();
        if (mix === goal) mover?.stop();
      });
    };
    /** Asked for by a button: the tour stops, and the reading is over. */
    showRef.current = (toBars) => {
      pauses.forEach(clearTimeout);
      seen.disconnect();
      cancelAnimationFrame(frame);
      frame = 0;
      read = ROWS;
      if (countRef.current) countRef.current.textContent = ROWS.toLocaleString("en-US");
      show(toBars);
    };
    /** Packs each channel's orders into its bar, oldest on the left. One dot size for all, so lengths compare. */
    const pack = () => {
      const box = canvas.getBoundingClientRect();
      const slots = [...chart.querySelectorAll("i")].map((el) => el.getBoundingClientRect());
      const most = Math.max(...CHANNELS.map((c) => c.orders));
      const { width: long, height: tall } = slots[0];
      const deep = (p: number) => Math.max(1, Math.floor((tall - p) / (p * 0.866)) + 1);
      barPitch = 14;
      while (barPitch > 1.5 && (Math.ceil(most / deep(barPitch)) + 0.5) * barPitch > long) barPitch -= 0.05;
      const lines = deep(barPitch);
      const count = CHANNELS.map(() => 0);
      bars = ORDER_CHANNELS.map((c) => {
        const n = count[c]++;
        const line = n % lines;
        return {
          x: slots[c].left - box.left + (Math.floor(n / lines) + (line % 2 ? 1 : 0.5)) * barPitch,
          y: slots[c].top - box.top + (line * 0.866 + 0.5) * barPitch,
        };
      });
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
      cols = Math.ceil(Math.sqrt((ROWS * width * 0.866) / height));
      while (Math.ceil(ROWS / cols) * (width / cols) * 0.866 > height) cols++;
      pitch = width / cols;
      gap = pitch * 0.866;
      settle();
      const light = document.documentElement.classList.contains("light");
      const shade = light ? interpolateRgb("#f76b15", "#b4400a") : interpolateRgb("#ffc53d", "#ff6a0a");
      const tall = Math.ceil(ROWS / cols) * gap;
      const side = Math.min(tall * 0.84, width * 0.8);
      const top = (tall - side) / 2;
      // On a wide screen the words take the left, so the mark stands to the right of them
      const left = width * (width > 960 ? 0.71 : 0.5) - side / 2;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      mark = Array.from({ length: ROWS }, (_, i) => {
        const { x: px, y: py } = home[i];
        const x = (px - left) * (660 / side), y = (py - top) * (660 / side);
        return ctx.isPointInPath(logo, x, y) ? shade(y / 660) : undefined;
      });
      ctx.restore();
      pack();
      draw();
    };
    const move = (e: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      pointer = { x: e.clientX - box.x, y: e.clientY - box.y };
      redraw();
    };
    const leave = () => { pointer = null; redraw(); };

    const size = new ResizeObserver(measure);
    const theme = new MutationObserver(measure);
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      seen.disconnect();
      if (!still) frame = requestAnimationFrame(play);
    }, { threshold: 0.35 });
    const stopWaiting = whenNear(canvas, () => {
      size.observe(canvas);
      theme.observe(document.documentElement, { attributeFilter: ["class"] });
      seen.observe(canvas);
    });
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerleave", leave);
    return () => {
      size.disconnect();
      stopWaiting();
      theme.disconnect();
      seen.disconnect();
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave);
      cancelAnimationFrame(frame);
      mover?.stop();
      pauses.forEach(clearTimeout);
    };
  }, []);

  return (
    <>
      <div className="d-field" data-grouped={grouped || undefined}>
        <canvas ref={ref} className="d-rows" role="img" aria-label="5,475 dots, one for each row in the sample orders table, with the Vyuham logo picked out in orange. They regroup into a bar for each channel." />
        <ul ref={chartRef} className="d-chart" aria-label="Orders and revenue by channel">
          {CHANNELS.map(({ name, orders, revenue }) => (
            <li key={name}>
              <p>
                <b>{name}</b> {orders.toLocaleString("en-US")} orders <span>
                  {revenue} <small>revenue</small>
                </span>
              </p>
              <i aria-hidden />
            </li>
          ))}
        </ul>
      </div>
      <div className="d-in d-read">
        <p aria-hidden>
          <b ref={countRef}>5,475</b> orders read
        </p>
        <div role="group" aria-label="Arrange the orders" className="d-views">
          <button type="button" aria-pressed={!grouped} onClick={() => showRef.current(false)}>
            Every order
          </button>
          <button type="button" aria-pressed={grouped} onClick={() => showRef.current(true)}>
            By channel
          </button>
        </div>
      </div>
    </>
  );
}
