"use client";

import { useEffect, useRef } from "react";

import { DOTS, SCENES, formation, seeded, type Formation, type Stage } from "@/lib/formations";

import { APPROVE_EVENT } from "./approve-button";

/** Scroll position as a scene number: 2 is scene 2 at rest, 2.5 is halfway to scene 3. `centres` are page offsets. */
function sceneAt(centres: number[], y: number): number {
  const next = centres.findIndex((c) => c > y);
  if (next === 0) return 0;
  if (next === -1) return centres.length - 1;
  const t = (y - centres[next - 1]) / (centres[next] - centres[next - 1]);
  // Hold each formation around the middle of its section, and move between them.
  const m = Math.min(1, Math.max(0, (t - 0.28) / 0.44));
  return next - 1 + m * m * (3 - 2 * m);
}

/** Beside the words on wide screens; the top of the screen on phones, where the words sit on solid ground below. */
function stageFor(w: number, h: number): Stage {
  if (w < 960) return { x: 24, y: 88, w: w - 48, h: h * 0.44 - 100 };
  const side = Math.max(24, (w - 1160) / 2);
  const height = Math.min(560, h - 200);
  return { x: w * 0.5 + 24, y: (h - height) / 2 + 28, w: w * 0.5 - side - 24, h: height };
}

/**
 * The fixed canvas behind the story page. It reads the sections marked data-scene, moves the dots between the shapes in
 * lib/formations.ts as the page scrolls, and stops drawing once they are at rest. Nothing here is React state.
 */
export function DotStage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** x and y of each dot, in turn. */
  const at = useRef(new Float32Array(DOTS * 2));

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const scenes = Array.from(document.querySelectorAll<HTMLElement>("[data-scene]")).sort((a, b) => Number(a.dataset.scene) - Number(b.dataset.scene));
    if (!canvas || !ctx || scenes.length !== SCENES) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pos = at.current;
    const random = seeded(7);
    /** Some dots leave before others, so a move reads as a flow. */
    const lag = Float32Array.from({ length: DOTS }, () => random());
    let shapes: Formation[] = [];
    let centres: number[] = [];
    let colors = ["", ""];
    let font = "";
    let width = 0;
    let height = 0;
    let approved = false;
    let placed = false;
    let frame = 0;
    let last = 0;

    const readStyle = () => {
      const css = getComputedStyle(canvas);
      colors = ["--muted", "--primary"].map((v) => css.getPropertyValue(v).trim());
      font = `500 14px ${css.fontFamily}`;
    };

    const draw = (now: number) => {
      frame = 0;
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      const y = window.scrollY + height / 2;
      const jump = reduced.matches || !placed;
      const scene = reduced.matches ? Math.round(sceneAt(centres, y)) : sceneAt(centres, y);
      const from = Math.floor(scene);
      const t = scene - from;
      const a = shapes[from].dots;
      const b = shapes[Math.min(from + 1, SCENES - 1)].dots;
      const ease = 1 - Math.exp(-dt * 10);
      const paths = [new Path2D(), new Path2D(), new Path2D()];
      const r = width < 960 ? 1.5 : 2;
      let moving = false;

      for (let i = 0; i < DOTS; i++) {
        const m = Math.min(1, Math.max(0, t * 1.5 - lag[i] * 0.5));
        const tx = a[i].x + (b[i].x - a[i].x) * m;
        const ty = a[i].y + (b[i].y - a[i].y) * m;
        const dx = tx - pos[i * 2];
        const dy = ty - pos[i * 2 + 1];
        if (jump || Math.abs(dx) + Math.abs(dy) < 0.2) {
          pos[i * 2] = tx;
          pos[i * 2 + 1] = ty;
        } else {
          pos[i * 2] += dx * ease;
          pos[i * 2 + 1] += dy * ease;
          moving = true;
        }
        const path = paths[(m < 0.5 ? a : b)[i].tone];
        path.moveTo(pos[i * 2] + r, pos[i * 2 + 1]);
        path.arc(pos[i * 2], pos[i * 2 + 1], r, 0, Math.PI * 2);
      }
      placed = true;

      ctx.clearRect(0, 0, width, height);
      paths.forEach((path, tone) => {
        ctx.globalAlpha = tone === 2 ? 0.42 : 1;
        ctx.fillStyle = colors[tone === 1 ? 1 : 0];
        ctx.fill(path);
      });

      // Labels belong to a formation at rest, so they fade as it breaks up.
      const near = Math.round(scene);
      ctx.globalAlpha = Math.max(0, 1 - Math.abs(scene - near) * 5);
      ctx.font = font;
      ctx.textBaseline = "middle";
      for (const label of shapes[near].labels) {
        ctx.fillStyle = colors[label.hot ? 1 : 0];
        ctx.textAlign = label.align ?? "left";
        ctx.fillText(label.text, label.x, label.y);
      }
      ctx.globalAlpha = 1;

      last = moving ? now : 0;
      if (moving) wake();
    };

    const wake = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };

    const measure = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const stage = stageFor(width, height);
      shapes = Array.from({ length: SCENES }, (_, i) => formation(i, stage, approved));
      centres = scenes.map((el) => {
        const box = el.getBoundingClientRect();
        return box.top + window.scrollY + box.height / 2;
      });
      placed = false;
      wake();
    };

    const onApprove = (e: Event) => {
      approved = (e as CustomEvent<boolean>).detail;
      shapes[4] = formation(4, stageFor(width, height), approved);
      wake();
    };

    const restyle = () => {
      readStyle();
      wake();
    };

    readStyle();
    measure(); // before anything below can ask for a frame
    const resize = new ResizeObserver(measure);
    resize.observe(canvas);
    resize.observe(document.body);
    // The theme switch changes the class on <html>.
    const theme = new MutationObserver(restyle);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("scroll", wake, { passive: true });
    window.addEventListener(APPROVE_EVENT, onApprove);
    reduced.addEventListener("change", wake);
    // Labels drawn before the web font arrives use the fallback; draw them again when it's in.
    document.fonts.addEventListener("loadingdone", wake);

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      theme.disconnect();
      window.removeEventListener("scroll", wake);
      window.removeEventListener(APPROVE_EVENT, onApprove);
      reduced.removeEventListener("change", wake);
      document.fonts.removeEventListener("loadingdone", wake);
    };
  }, []);

  return <canvas ref={canvasRef} className="dot-stage" aria-hidden />;
}
