// Fig · The medallion architecture, as Vyuham runs it.
// Two sources on the left (a database drum and a tray of uploaded files) feed one manifold into three stacked
// tiers: Bronze (rows as they arrived), Silver (cleaned) and Gold (business-level tables). A quality gate sits on
// the pipe between Silver and Gold, and Gold feeds two outputs on the right: a dashboard panel and a tray of
// exports. The tour lights each tier in turn; the gate shuts while the checks run.
import { k, drawWith, basePlate, ruler, barX, handwheel, labelPlate } from "./common.mjs";

export const WIDTH = 680;
export const HEIGHT = 400;

const PLATE = { x: -214, y: -66, w: 428, d: 132, r: 8 };
const PLATE_H = 10;
const TIERS = [
  { key: "bronze", label: "Bronze", x: -82 },
  { key: "silver", label: "Silver", x: 4 },
  { key: "gold", label: "Gold", x: 104 },
];
const TIER_R = 19;
const DISC_H = 9;
const DISC_GAP = 3;
const DISCS = 3;
const TIER_TOP = DISCS * (DISC_H + DISC_GAP);
const PIPE_Z = 12;
const SRC_X = -176;
const SRC_Y = [-26, 26];
const MANIFOLD_IN = -140;
const OUT_X = 176;
const OUT_Y = [-26, 26];
const MANIFOLD_OUT = 146;
const GATE_X = 56;
const GATE_H = 22;
const GATE_LIFT = 18;

const P = k.fitProjection([...k.boxCorners(PLATE, -PLATE_H - 5, 0), [0, 0, TIER_TOP + 6], [OUT_X, OUT_Y[0], 44]], WIDTH, HEIGHT, {
  pad: 22,
  azimuth: 62,
});
const { at, S, L, D, move } = drawWith(P);
const depth = (x, y, z = 0) => k.depthOf([x, y, z], P);

/** A pipe along y between two y values, with a collar at each end. */
function barY(x, y0, y1, z, size = 4.4, collar = 8) {
  const half = size / 2;
  const out = [S(k.slabOf({ x: x - half, y: y0, w: size, d: y1 - y0, r: 1 }, z - half, size, P, 3, 0.3), { tone: "mid" })];
  for (const y of [y0, y1 - 3]) out.push(S(k.slabOf({ x: x - collar / 2, y, w: collar, d: 3, r: 1 }, z - collar / 2, collar, P, 3, 0.3), { tone: "mid" }));
  return out.join("");
}
const flowX = (x0, x1, y) => L(k.lineOnTop([x0, y], [x1, y], PIPE_Z + 2.4, P), { tone: "lit", flow: true });
const flowY = (x, y0, y1) => L(k.lineOnTop([x, y0], [x, y1], PIPE_Z + 2.4, P), { tone: "lit", flow: true });

/** A tier: three stacked discs on a foot, the classic database drum, with its name engraved on top. */
function tier({ x, label }, lit = false) {
  const out = [];
  if (!lit) {
    out.push(`<path class="iso-halo" d="${k.haloOf({ x: x - TIER_R, y: -TIER_R, w: 2 * TIER_R, d: 2 * TIER_R, r: TIER_R }, 0, 0.1, P)}" style="filter:blur(3px)"/>`);
    out.push(S(k.cylinder(x, 0, TIER_R + 3, 0, 2, P, 56, 0.5), { tone: "mid" }));
  }
  for (let i = 0; i < DISCS; i++) {
    const z = 2 + i * (DISC_H + DISC_GAP);
    if (!lit) out.push(S(k.cylinder(x, 0, TIER_R - 4, z + DISC_H, DISC_GAP, P, 40), { tone: "lo", crease: "none" }));
    if (lit && i < DISCS - 1) continue;
    out.push(S(k.cylinder(x, 0, TIER_R, z, DISC_H, P, 64, 0.6), lit ? { tone: "hi", lit: true } : { tone: "hi", crease: "lo" }));
    out.push(L(k.sideArc(x, 0, TIER_R, z + DISC_H / 2, P, 40), { tone: lit ? "lit" : "faint" }));
  }
  const top = 2 + DISCS * DISC_H + (DISCS - 1) * DISC_GAP;
  out.push(L(k.ring(x, 0, TIER_R - 3, top, P, 56), { tone: lit ? "lit" : "lo" }));
  out.push(k.faceTextSvg(k.topMatrix([x, 2], top, P, "x"), label, { size: 4.6, tone: lit ? "hi" : "mid", anchor: "middle" }));
  if (!lit) {
    out.push(D([at([x - TIER_R + 6, 0, top]), at([x + TIER_R - 6, 0, top])], { size: 0.45 }));
  }
  return out.join("");
}

/** The source database: a smaller drum. */
function sourceDb(y) {
  const out = [S(k.cylinder(SRC_X, y, 13, 0, 2, P, 40, 0.4), { tone: "mid" })];
  for (let i = 0; i < 3; i++) {
    const z = 2 + i * 8;
    out.push(S(k.cylinder(SRC_X, y, 11, z, 6, P, 48, 0.4), { tone: "mid", crease: "lo" }));
    if (i < 2) out.push(S(k.cylinder(SRC_X, y, 8, z + 6, 2, P, 32), { tone: "lo", crease: "none" }));
  }
  out.push(L(k.ring(SRC_X, y, 8, 24, P, 40), { tone: "faint" }));
  return out.join("");
}

/** The uploaded files: a tray holding a fanned stack of sheets. */
function sourceFiles(y) {
  const tray = { x: SRC_X - 14, y: y - 12, w: 28, d: 24, r: 2 };
  const out = [S(k.slabOf(tray, 0, 4, P, 3, 0.5), { tone: "mid" })];
  [[0, 0], [1.5, -1], [3, 1], [1, 0.5]].forEach(([dx, dy], i) => {
    const sheet = { x: tray.x + 4 + dx, y: tray.y + 3 + dy, w: 18, d: 16, r: 0.6 };
    const z = 4 + i * 1.6;
    out.push(S(k.slabOf(sheet, z, 1, P, 2), { tone: "hi", crease: "lo" }));
    if (i === 3) [0.3, 0.5, 0.7].forEach((s) => out.push(L(k.lineOnTop([sheet.x + 3, sheet.y + sheet.d * s], [sheet.x + sheet.w - 4, sheet.y + sheet.d * s], z + 1, P), { tone: "lo", free: true })));
  });
  return out.join("");
}

/** The dashboard: a panel on a stand facing the viewer, with bars on its face. */
function dashboard(y, lit = false) {
  const panel = { x: OUT_X - 2, y: y - 16, w: 4, d: 32, r: 1 };
  const face = panel.x + panel.w + 0.2;
  const bars = [10, 16, 12, 22, 18].map((h, i) => k.segment([face, y - 11 + i * 5.5, 14], [face, y - 11 + i * 5.5, 14 + h], P)).join("");
  if (lit) return L(bars, { tone: "lit" });
  const out = [S(k.cylinder(OUT_X, y, 7, 0, 2, P, 28, 0.4), { tone: "mid" }), S(k.cylinder(OUT_X, y, 1.6, 2, 8, P, 16), { tone: "mid", crease: "none" })];
  out.push(S(k.slabOf(panel, 10, 32, P, 2, 0.4), { tone: "mid" }));
  out.push(L(bars, { tone: "lo" }));
  out.push(L(k.segment([face, y - 14, 12], [face, y + 14, 12], P), { tone: "faint" }));
  return out.join("");
}

/** The exports: a tray of reports. */
function exportsTray(y) {
  const tray = { x: OUT_X - 14, y: y - 12, w: 28, d: 24, r: 2 };
  const out = [S(k.slabOf(tray, 0, 4, P, 3, 0.5), { tone: "mid" })];
  for (let i = 0; i < 3; i++) out.push(S(k.slabOf({ x: tray.x + 5, y: tray.y + 4, w: 18, d: 16, r: 0.6 }, 4 + i * 1.6, 1, P, 2), { tone: "hi", crease: "lo" }));
  return out.join("");
}

/** The quality gate: a frame on the Silver to Gold pipe, with a plate that drops to shut it. */
function gateFrame() {
  const out = [];
  for (const y of [-9, 9]) out.push(S(k.slabOf({ x: GATE_X - 3, y: y - 2, w: 6, d: 4, r: 1 }, 0, GATE_H + GATE_LIFT + 4, P, 2, 0.4), { tone: "mid" }));
  out.push(S(k.slabOf({ x: GATE_X - 4, y: -12, w: 8, d: 24, r: 1.5 }, GATE_H + GATE_LIFT + 4, 4, P, 2, 0.5), { tone: "mid" }));
  out.push(D([at([GATE_X, -9, GATE_H + GATE_LIFT + 8]), at([GATE_X, 9, GATE_H + GATE_LIFT + 8])], { size: 0.45 }));
  return out.join("");
}
function gateLamp(on) {
  const z = GATE_H + GATE_LIFT + 8;
  if (on) return S(k.cylinder(GATE_X, 0, 2.4, z + 1, 2.4, P, 20), { tone: "hi", lit: true, crease: "none" });
  return S(k.cylinder(GATE_X, 0, 3.6, z, 1, P, 24, 0.3), { tone: "mid" }) + S(k.cylinder(GATE_X, 0, 2.4, z + 1, 2.4, P, 20), { tone: "lo", crease: "none" });
}
function gatePlate() {
  const plan = { x: GATE_X - 1.5, y: -7, w: 3, d: 14, r: 0.6 };
  return [S(k.slabOf(plan, 2, GATE_H, P, 2, 0.3), { tone: "mid" }), D([at([GATE_X + 1.5, 0, GATE_H - 3])], { size: 0.45 })].join("");
}

const part = (name, svg, on) => `<g data-part="${name}" style="opacity:${on ? 1 : 0}">${svg}</g>`;

const STOPS = [
  { tier: "bronze", flows: ["in"], gate: "open", out: false, readout: "Bronze: rows land as they arrived" },
  { tier: "silver", flows: ["b-s"], gate: "open", out: false, readout: "Silver: filtered, cleaned, typed" },
  { tier: "silver", flows: ["s-g"], gate: "shut", out: false, readout: "Gate: checks run before Gold" },
  { tier: "gold", flows: ["s-g", "g-out"], gate: "open", out: true, readout: "Gold: dashboards and exports read it" },
];

export function build() {
  const first = STOPS[0];
  const [bronze, silver, gold] = TIERS;
  const items = [
    // Sources and the inbound manifold.
    { key: depth(SRC_X, SRC_Y[0]), svg: sourceDb(SRC_Y[0]) },
    { key: depth(SRC_X, SRC_Y[1]), svg: sourceFiles(SRC_Y[1]) },
    ...SRC_Y.map((y) => ({ key: depth((SRC_X + MANIFOLD_IN) / 2, y) + 0.1, svg: barX(P, SRC_X + 10, MANIFOLD_IN + 2, y, PIPE_Z) })),
    { key: depth(MANIFOLD_IN, 0) - 0.2, svg: barY(MANIFOLD_IN, SRC_Y[0] - 3, SRC_Y[1] + 3, PIPE_Z) },
    { key: depth((MANIFOLD_IN + bronze.x) / 2, 0), svg: barX(P, MANIFOLD_IN + 2, bronze.x - TIER_R + 1, 0, PIPE_Z) },
    {
      key: depth(MANIFOLD_IN, 30) + 0.2,
      svg: part("flow-in", SRC_Y.map((y) => flowX(SRC_X + 12, MANIFOLD_IN, y)).join("") + flowY(MANIFOLD_IN, SRC_Y[0], SRC_Y[1]) + flowX(MANIFOLD_IN, bronze.x - TIER_R - 2, 0), first.flows.includes("in")),
    },
    // Tiers, the pipes between them and the gate.
    ...TIERS.map((t) => ({ key: depth(t.x, 0), svg: tier(t) + part(`lit-${t.key}`, tier(t, true), t.key === first.tier) })),
    { key: depth((bronze.x + silver.x) / 2, 0), svg: barX(P, bronze.x + TIER_R - 1, silver.x - TIER_R + 1, 0, PIPE_Z) + part("flow-b-s", flowX(bronze.x + TIER_R + 2, silver.x - TIER_R - 2, 0), first.flows.includes("b-s")) },
    { key: depth((silver.x + GATE_X) / 2, 0), svg: barX(P, silver.x + TIER_R - 1, GATE_X - 3, 0, PIPE_Z) + barX(P, GATE_X + 3, gold.x - TIER_R + 1, 0, PIPE_Z) },
    { key: depth(GATE_X, 0) + 0.1, svg: part("flow-s-g", flowX(silver.x + TIER_R + 2, gold.x - TIER_R - 2, 0), first.flows.includes("s-g")) },
    { key: depth(GATE_X, -9), svg: gateFrame() + gateLamp(false) + part("gate-lamp", gateLamp(true), first.gate === "shut") },
    { key: depth((bronze.x + silver.x) / 2, 0) + 0.3, svg: handwheel(P, (bronze.x + silver.x) / 2, 0, PIPE_Z + 2.2) },
    { key: depth((gold.x + MANIFOLD_OUT) / 2, 0) + 0.3, svg: handwheel(P, gold.x + TIER_R + 12, 0, PIPE_Z + 2.2) },
    { key: depth(MANIFOLD_IN, -26) + 0.3, svg: handwheel(P, MANIFOLD_IN + 14, SRC_Y[0], PIPE_Z + 2.2, 4.6) },
    { key: depth(GATE_X, 0) + 0.2, svg: `<g data-part="gate" style="transition-duration:.45s" transform="${move([0, 0, first.gate === "open" ? GATE_LIFT : 0])}">${gatePlate()}</g>` },
    // Outputs and the outbound manifold.
    { key: depth((gold.x + MANIFOLD_OUT) / 2, 0), svg: barX(P, gold.x + TIER_R - 1, MANIFOLD_OUT + 2, 0, PIPE_Z) },
    { key: depth(MANIFOLD_OUT, 0) - 0.2, svg: barY(MANIFOLD_OUT, OUT_Y[0] - 3, OUT_Y[1] + 3, PIPE_Z) },
    ...OUT_Y.map((y) => ({ key: depth((MANIFOLD_OUT + OUT_X) / 2, y) + 0.1, svg: barX(P, MANIFOLD_OUT - 2, OUT_X - 12, y, PIPE_Z) })),
    {
      key: depth(MANIFOLD_OUT, 30) + 0.2,
      svg: part("flow-g-out", flowX(gold.x + TIER_R + 2, MANIFOLD_OUT, 0) + flowY(MANIFOLD_OUT, OUT_Y[0], OUT_Y[1]) + OUT_Y.map((y) => flowX(MANIFOLD_OUT, OUT_X - 14, y)).join(""), first.flows.includes("g-out")),
    },
    { key: depth(OUT_X, OUT_Y[0]), svg: dashboard(OUT_Y[0]) + part("lit-dash", dashboard(OUT_Y[0], true), first.out) },
    { key: depth(OUT_X, OUT_Y[1]), svg: exportsTray(OUT_Y[1]) },
  ].sort((a, b) => a.key - b.key);

  const plates = TIERS.map((t) => labelPlate(P, { x: t.x - 14, y: TIER_R + 9, w: 28, d: 9, r: 1.2 }));
  const body = [basePlate(P, PLATE, PLATE_H), ruler(P, { x: PLATE.x + 24, y: PLATE.y + PLATE.d - 12, w: PLATE.w - 48, d: 6, r: 1 }), ...plates, ...items.map((i) => i.svg)];
  const svg = k.figureSvg({
    width: WIDTH,
    height: HEIGHT,
    label:
      "The medallion architecture as a bench. On the left, a source database and a tray of uploaded files feed one pipe into three stacked tiers: Bronze holds the rows as they arrived, Silver the same rows filtered and cleaned, and Gold the business-level tables. A quality gate on the pipe between Silver and Gold shuts while the checks run. On the right, Gold feeds a dashboard and a tray of exports.",
    body,
  });
  const flowNames = ["in", "b-s", "s-g", "g-out"];
  const steps = STOPS.map((stop) => ({
    readout: stop.readout,
    parts: {
      ...Object.fromEntries(TIERS.map((t) => [`lit-${t.key}`, { opacity: t.key === stop.tier ? "1" : "0" }])),
      ...Object.fromEntries(flowNames.map((f) => [`flow-${f}`, { opacity: stop.flows.includes(f) ? "1" : "0" }])),
      gate: { transform: move([0, 0, stop.gate === "open" ? GATE_LIFT : 0]) },
      "lit-dash": { opacity: stop.out ? "1" : "0" },
      "gate-lamp": { opacity: stop.gate === "shut" ? "1" : "0" },
    },
  }));
  return { svg, steps };
}
