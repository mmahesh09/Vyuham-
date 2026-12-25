/**
 * Where every dot stands in each scene of the story page (dot-stage.tsx draws them). Vyuham is Sanskrit for "formation".
 * Plain functions with no browser calls: the same stage always gives the same dots.
 */

export const DOTS = 900;
export const SCENES = 8;

export type Stage = { x: number; y: number; w: number; h: number };
/** tone: 0 plain, 1 orange, 2 faint */
export type Dot = { x: number; y: number; tone: 0 | 1 | 2 };
export type Label = { text: string; x: number; y: number; align?: "left" | "center" | "right"; hot?: boolean };
export type Formation = { dots: Dot[]; labels: Label[] };

/** Mulberry32: a small seeded random, so the scatter is the same on every load. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `count` dots in even rows that fill the box from the top. */
function grid(count: number, box: Stage, cols: number, tone: Dot["tone"]): Dot[] {
  const rows = Math.ceil(count / cols);
  return Array.from({ length: count }, (_, i) => ({
    x: box.x + (((i % cols) + 0.5) / cols) * box.w,
    y: box.y + ((Math.floor(i / cols) + 0.5) / rows) * box.h,
    tone,
  }));
}

/** 0: rows from everywhere, in no order. */
function scattered(s: Stage): Formation {
  const random = seeded(108);
  return {
    dots: Array.from({ length: DOTS }, () => ({
      x: s.x + random() * s.w,
      y: s.y + random() * s.h,
      tone: random() < 0.14 ? 1 : random() < 0.5 ? 2 : 0,
    })),
    labels: [],
  };
}

/** 1: three sources, each its own block. */
function sources(s: Stage): Formation {
  const names = ["PostgreSQL", "MySQL", "targets.xlsx"];
  const h = s.h / 3;
  return {
    dots: names.flatMap((_, k) => grid(DOTS / 3, { x: s.x + s.w * 0.14 * k, y: s.y + h * k + 26, w: s.w * 0.72, h: h - 56 }, 30, 0)),
    labels: names.map((text, k) => ({ text, x: s.x + s.w * 0.14 * k + 4, y: s.y + h * k + 12 })),
  };
}

/** 2: eight rows arrive; one duplicate and two failures stop at the gate. */
function gate(s: Stage): Formation {
  const stopped = [2, 4, 7];
  const h = (s.h - 40) / 8;
  const perRow = Math.floor(DOTS / 8);
  const dots = Array.from({ length: 8 }, (_, r) => {
    const out = stopped.includes(r);
    const count = r === 7 ? DOTS - perRow * 7 : perRow;
    return grid(count, { x: s.x + (out ? s.w * 0.3 : 0), y: s.y + 40 + r * h + h * 0.14, w: s.w * 0.7, h: h * 0.62 }, 39, out ? 2 : 1);
  }).flat();
  return {
    dots,
    labels: [
      { text: "5 rows pass", x: s.x + 4, y: s.y + 14, hot: true },
      { text: "3 held back", x: s.x + s.w - 4, y: s.y + 14, align: "right" },
    ],
  };
}

/** 3: Bronze to Silver to Gold, each layer smaller and cleaner than the one above. */
function layers(s: Stage): Formation {
  const rows = [
    { text: "Bronze", count: 450, w: 1, cols: 50, tone: 2 as const },
    { text: "Silver", count: 300, w: 0.76, cols: 38, tone: 0 as const },
    { text: "Gold", count: 150, w: 0.5, cols: 25, tone: 1 as const },
  ];
  const h = s.h / 3;
  const box = (k: number) => ({ x: s.x + (s.w * (1 - rows[k].w)) / 2, y: s.y + h * k + 28, w: s.w * rows[k].w, h: h - 60 });
  return {
    dots: rows.flatMap((r, k) => grid(r.count, box(k), r.cols, r.tone)),
    labels: rows.map((r, k) => ({ text: r.text, x: s.x + s.w / 2, y: s.y + h * k + 12, align: "center", hot: k === 2 })),
  };
}

/** 4: five drafted steps. The rows below wait in a loose pile until a person approves, then form the table. */
function draft(s: Stage, approved: boolean): Formation {
  const random = seeded(5);
  const radius = Math.min(s.w / 12, s.h / 7);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const steps = Array.from({ length: 500 }, (_, i): Dot => {
    const k = Math.floor(i / 100);
    const r = radius * Math.sqrt(((i % 100) + 0.5) / 100);
    return { x: s.x + (s.w * (k + 0.5)) / 5 + r * Math.cos(i * golden), y: s.y + s.h * 0.2 + r * Math.sin(i * golden), tone: approved ? 1 : 0 };
  });
  const table = { x: s.x + s.w * 0.1, y: s.y + s.h * 0.56, w: s.w * 0.8, h: s.h * 0.36 };
  const rows = approved
    ? grid(400, table, 40, 1)
    : Array.from({ length: 400 }, (): Dot => ({ x: table.x + random() * table.w, y: table.y + random() * table.h, tone: 2 }));
  return {
    dots: [...steps, ...rows],
    labels: [
      { text: "Five drafted steps", x: s.x + s.w / 2, y: s.y + 8, align: "center" },
      { text: approved ? "Daily revenue" : "Waiting for your approval", x: s.x + s.w / 2, y: s.y + s.h * 0.49, align: "center", hot: approved },
    ],
  };
}

/** 5: revenue by channel in the sample workspace, the same figures as the homepage's Ask card. */
function bars(s: Stage): Formation {
  const channels = [
    { text: "Direct", count: 372 },
    { text: "Email", count: 214 },
    { text: "Ads", count: 190 },
    { text: "Referral", count: 124 },
  ];
  const cols = 12;
  const slot = s.w / 4;
  const base = s.y + s.h - 32;
  const step = (base - s.y - 28) / Math.ceil(channels[0].count / cols);
  return {
    dots: channels.flatMap(({ count }, k) =>
      Array.from({ length: count }, (_, i): Dot => ({
        x: s.x + slot * (k + 0.14) + (((i % cols) + 0.5) / cols) * slot * 0.72,
        y: base - (Math.floor(i / cols) + 0.5) * step,
        tone: k === 0 ? 1 : 0,
      })),
    ),
    labels: [
      ...channels.map((c, k): Label => ({ text: c.text, x: s.x + slot * (k + 0.5), y: s.y + s.h - 12, align: "center" })),
      { text: "41%", x: s.x + slot * 0.5, y: s.y + 10, align: "center", hot: true },
    ],
  };
}

/** 6: a table with one masked column: its values lose their shape, the others stay readable. */
function masked(s: Stage): Formation {
  const random = seeded(42);
  const columns = ["order", "region", "email", "amount", "date"];
  const w = s.w / columns.length;
  const top = s.y + 32;
  const rowH = (s.h - 32) / 10;
  return {
    dots: columns.flatMap((name, k) =>
      Array.from({ length: DOTS / 5 }, (_, i): Dot => {
        const x = s.x + w * k + w * 0.1;
        if (name === "email") return { x: x + random() * w * 0.8, y: top + random() * (s.h - 32), tone: 2 };
        const row = Math.floor(i / 18);
        return {
          x: x + (((i % 9) + 0.5) / 9) * w * 0.8,
          y: top + row * rowH + (Math.floor((i % 18) / 9) + 0.8) * rowH * 0.3,
          tone: name === "amount" ? 1 : 0,
        };
      }),
    ),
    labels: columns.map((name, k) => ({ text: name === "email" ? "masked" : name, x: s.x + w * (k + 0.5), y: s.y + 12, align: "center", hot: name === "email" })),
  };
}

/** The logo's three pieces (components/layout/logo-shapes.ts) as corner points on its 660 x 660 grid. */
const MARK: [number, number][][] = [
  [[259, 37], [259, 171], [124, 284], [40, 211]],
  [[401, 37], [620, 211], [536, 284], [401, 171]],
  [[14, 245], [199, 406], [199, 516], [461, 516], [461, 406], [646, 245], [646, 403], [409, 623], [251, 623], [14, 403]],
];

function inside([px, py]: [number, number], shape: [number, number][]): boolean {
  let hit = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [ax, ay] = shape[i];
    const [bx, by] = shape[j];
    if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

/** Halton sequence: spreads points evenly, where plain random would clump. */
function halton(i: number, base: number): number {
  let f = 1;
  let r = 0;
  for (; i > 0; i = Math.floor(i / base)) {
    f /= base;
    r += f * (i % base);
  }
  return r;
}

/** 7: the Vyuham mark. */
function mark(s: Stage): Formation {
  const size = Math.min(s.w, s.h) * 0.92;
  const x = s.x + (s.w - size) / 2;
  const y = s.y + (s.h - size) / 2;
  const dots: Dot[] = [];
  for (let i = 1; dots.length < DOTS; i++) {
    const p: [number, number] = [halton(i, 2) * 660, halton(i, 3) * 660];
    if (MARK.some((shape) => inside(p, shape))) dots.push({ x: x + (p[0] / 660) * size, y: y + (p[1] / 660) * size, tone: 1 });
  }
  return { dots, labels: [] };
}

export function formation(scene: number, stage: Stage, approved = false): Formation {
  switch (scene) {
    case 1: return sources(stage);
    case 2: return gate(stage);
    case 3: return layers(stage);
    case 4: return draft(stage, approved);
    case 5: return bars(stage);
    case 6: return masked(stage);
    case 7: return mark(stage);
    default: return scattered(stage);
  }
}
