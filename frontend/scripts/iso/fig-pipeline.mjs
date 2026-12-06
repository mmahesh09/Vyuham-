// Fig 2 · Pipeline, Bronze to Gold.
// A tray of rows rides a rail through four stations. Bronze and Silver are presses that come down on it, a
// quality gate stays shut until the checks pass, and the Gold press writes the finished table. The stack on
// the tray goes from ragged (as the rows arrived) to square (cleaned) to lit (Gold).
import { k, drawWith, basePlate, ruler, labelPlate } from "./common.mjs";

export const WIDTH = 640;
export const HEIGHT = 400;

const PLATE = { x: -180, y: -62, w: 360, d: 124, r: 8 };
const PLATE_H = 10;
const RAILS = [-14, 10];
const RAIL_X = [-168, 168];
const TRAY = { x: -22, y: -20, w: 44, d: 40, r: 3 };
const TRAY_Z = 3;
const TRAY_TOP = 8;
const STATIONS = { bronze: -118, silver: -44, gate: 30, gold: 116 };
const POST_Y = [-34, 34];
const BEAM_Z = 74;
const HEAD_Z = 50;
const PRESS = 15;
const GATE_H = 30;
const GATE_LIFT = 36;

const P = k.fitProjection(
  [...k.boxCorners(PLATE, -PLATE_H - 5, 0), [STATIONS.bronze, 0, BEAM_Z + 8], [STATIONS.gold, 0, BEAM_Z + 8]],
  WIDTH,
  HEIGHT,
  { pad: 22, azimuth: 62 },
);
const { at, S, L, D, halo, move } = drawWith(P);

function rails() {
  const out = [];
  for (const y of RAILS) {
    out.push(S(k.slabOf({ x: RAIL_X[0], y, w: RAIL_X[1] - RAIL_X[0], d: 4, r: 1 }, 0, 3, P, 3, 0.4), { tone: "mid" }));
    out.push(D([RAIL_X[0] + 5, 0, RAIL_X[1] - 5].map((x) => at([x, y + 2, 3])), { size: 0.4 }));
  }
  for (const x of [RAIL_X[0] - 5, RAIL_X[1]]) {
    out.push(S(k.slabOf({ x, y: -18, w: 5, d: 36, r: 1.2 }, 0, 7, P, 3, 0.5), { tone: "mid" }));
    out.push(D([at([x + 2.5, -14, 7]), at([x + 2.5, 14, 7])], { size: 0.45 }));
  }
  return out.join("");
}

/** Plates of rows. Bronze is ragged, Silver square, Gold square with a lit top. */
function stack(kind) {
  const out = [];
  const plates =
    kind === "bronze"
      ? [[-16, -14, 30, 26], [-12, -16, 34, 24], [-18, -11, 28, 27], [-13, -15, 31, 22], [-15, -12, 27, 26]]
      : [[-16, -15, 32, 30], [-16, -15, 32, 30], [-16, -15, 32, 30], [-16, -15, 32, 30]];
  plates.forEach(([x, y, w, d], i) => {
    const z = TRAY_TOP + i * 2.8;
    const top = kind === "gold" && i === plates.length - 1;
    out.push(S(k.slabOf({ x, y, w, d, r: 1 }, z, 2.2, P, 2, 0.3), { tone: "hi", crease: "lo", lit: top }));
  });
  if (kind !== "bronze") {
    const z = TRAY_TOP + plates.length * 2.8 - 0.6;
    out.push(L(k.planOutline(k.insetPlan({ x: -16, y: -15, w: 32, d: 30, r: 1 }, 3), z, P, 2), { tone: kind === "gold" ? "lit" : "faint" }));
  }
  return out.join("");
}

function tray() {
  const out = [`<path class="iso-halo" d="${k.haloOf(k.insetPlan(TRAY, 3), TRAY_Z, 0.1, P)}" style="filter:blur(4px)"/>`];
  out.push(S(k.slabOf(TRAY, TRAY_Z, TRAY_TOP - TRAY_Z, P, 5, 0.6), { tone: "mid" }));
  out.push(D([-16, -6, 6, 16].map((x) => at([x, TRAY.y + TRAY.d - 2.4, TRAY_TOP])), { size: 0.4, tone: "lo" }));
  for (const kind of ["bronze", "silver", "gold"]) {
    out.push(`<g data-part="stack-${kind}" style="opacity:${kind === "bronze" ? 1 : 0}">${stack(kind)}</g>`);
  }
  const handle = [TRAY.x + TRAY.w + 3, 0];
  out.push(S(k.slabOf({ x: TRAY.x + TRAY.w - 1, y: -2, w: 4, d: 4, r: 1 }, TRAY_Z + 1, 3, P, 2), { tone: "mid", crease: "none" }));
  out.push(S(k.cylinder(handle[0] + 1, handle[1], 2.6, TRAY_Z, 5, P, 20), { tone: "mid" }));
  out.push(L(k.knurl(handle[0] + 1, handle[1], 2.6, TRAY_Z, TRAY_Z + 5, 16, P), { tone: "lo" }));
  return out.join("");
}

function post(x, y, top) {
  const out = [];
  out.push(S(k.cylinder(x, y, 5.5, 0, 3, P, 28, 0.5), { tone: "mid" }));
  out.push(S(k.cylinder(x, y, 3, 3, top - 3, P, 24), { tone: "mid", crease: "none" }));
  out.push(L([24, 48].map((z) => k.sideArc(x, y, 3, z, P, 14)).join(""), { tone: "faint" }));
  return out.join("");
}

function beam(x) {
  const out = [];
  const plan = { x: x - 6, y: POST_Y[0] - 5, w: 12, d: POST_Y[1] - POST_Y[0] + 10, r: 2 };
  out.push(S(k.slabOf(plan, BEAM_Z, 6, P, 3, 0.6), { tone: "mid" }));
  out.push(L(k.planOutline(k.insetPlan(plan, 2.5), BEAM_Z + 6, P, 3), { tone: "faint" }));
  out.push(D(POST_Y.map((y) => at([x, y, BEAM_Z + 6])), { size: 0.5 }));
  out.push(S(k.cylinder(x, 0, 4.5, BEAM_Z + 6, 3, P, 24, 0.4), { tone: "mid" }));
  out.push(L(k.knurl(x, 0, 4.5, BEAM_Z + 6, BEAM_Z + 9, 20, P), { tone: "lo" }));
  return out.join("");
}

function head(x) {
  const out = [];
  out.push(S(k.cylinder(x, 0, 2, HEAD_Z + 5, BEAM_Z - HEAD_Z - 5 + PRESS, P, 16), { tone: "hi", crease: "none" }));
  const plan = { x: x - 13, y: -14, w: 26, d: 28, r: 2 };
  out.push(S(k.slabOf(plan, HEAD_Z, 5, P, 3, 0.6), { tone: "mid" }));
  out.push(L(k.planOutline(k.insetPlan(plan, 2.5), HEAD_Z + 5, P, 3), { tone: "faint" }));
  out.push(D(k.corners(plan, 3).map(([cx, cy]) => at([cx, cy, HEAD_Z + 5])), { size: 0.42 }));
  return out.join("");
}

function gatePlate(x) {
  const out = [];
  const plan = { x: x - 2, y: -24, w: 4, d: 48, r: 1 };
  out.push(S(k.slabOf(plan, 3, GATE_H, P, 2, 0.4), { tone: "mid" }));
  for (const y of [-12, 0, 12]) out.push(L(k.segment([x + 2, y, 6], [x + 2, y, GATE_H], P), { tone: "faint" }));
  out.push(D([-18, 18].map((y) => at([x + 2, y, GATE_H - 3])), { size: 0.45 }));
  return out.join("");
}

const headsAt = (pressed) => Object.fromEntries(["bronze", "silver", "gold"].map((s) => [`head-${s}`, { transform: move([0, 0, s === pressed ? -PRESS : 0]) }]));
const stacksAt = (kind) => Object.fromEntries(["bronze", "silver", "gold"].map((s) => [`stack-${s}`, { opacity: s === kind ? "1" : "0" }]));

const STOPS = [
  { x: STATIONS.bronze, press: "bronze", stack: "bronze", gate: "open", readout: "Bronze: the rows as they arrived" },
  { x: STATIONS.silver, press: "silver", stack: "silver", gate: "open", readout: "Silver: duplicates out, types fixed" },
  { x: STATIONS.gate - 34, press: null, stack: "silver", gate: "shut", readout: "Gate: checks run before anything lands" },
  { x: STATIONS.gold, press: "gold", stack: "gold", gate: "open", readout: "Gold: checked, written on a schedule" },
];

export function build() {
  const first = STOPS[0];
  const byDepth = (items) => items.sort((a, b) => a.key - b.key).map((i) => i.svg);
  const stations = ["bronze", "silver", "gold"];
  // Back posts, then the tray, then everything at the stations from the back to the front.
  const back = byDepth([
    ...stations.map((s) => ({ key: k.depthOf([STATIONS[s], POST_Y[0], 0], P), svg: post(STATIONS[s], POST_Y[0], BEAM_Z) })),
    { key: k.depthOf([STATIONS.gate, POST_Y[0], 0], P), svg: post(STATIONS.gate, -30, GATE_H + GATE_LIFT + 6) },
  ]);
  const front = byDepth([
    ...stations.map((s) => ({
      key: k.depthOf([STATIONS[s], 0, 0], P),
      svg: `<g data-part="head-${s}" transform="${move([0, 0, s === first.press ? -PRESS : 0])}">${head(STATIONS[s])}</g>${beam(STATIONS[s])}`,
    })),
    ...stations.map((s) => ({ key: k.depthOf([STATIONS[s], POST_Y[1], 0], P), svg: post(STATIONS[s], POST_Y[1], BEAM_Z) })),
    {
      key: k.depthOf([STATIONS.gate, 0, 0], P),
      svg: `<g data-part="gate" style="transition-duration:.45s" transform="${move([0, 0, GATE_LIFT])}">${gatePlate(STATIONS.gate)}</g>`,
    },
    { key: k.depthOf([STATIONS.gate, 30, 0], P), svg: post(STATIONS.gate, 30, GATE_H + GATE_LIFT + 6) },
  ]);
  const gateCap = S(k.slabOf({ x: STATIONS.gate - 5, y: -35, w: 10, d: 70, r: 2 }, GATE_H + GATE_LIFT + 6, 5, P, 3, 0.5), { tone: "mid" });
  const body = [
    basePlate(P, PLATE, PLATE_H),
    ruler(P, { x: PLATE.x + 24, y: PLATE.y + PLATE.d - 12, w: PLATE.w - 48, d: 6, r: 1 }),
    labelPlate(P, { x: PLATE.x + 14, y: PLATE.y + 9, w: 46, d: 15, r: 1.5 }),
    rails(),
    ...back,
    `<g data-part="tray" style="transition-duration:1.1s" transform="${move([first.x, 0, 0])}">${tray()}</g>`,
    ...front,
    gateCap,
  ];
  const svg = k.figureSvg({
    width: WIDTH,
    height: HEIGHT,
    label:
      "A pipeline drawn as a bench with four stations on one rail. A tray of rows starts at Bronze, where the rows are ragged, as they arrived. The Silver press squares them up. A quality gate stays shut while the checks run, and opens only when they pass. At Gold the finished table is written and its top plate lights up.",
    body,
  });
  const steps = STOPS.map((stop) => ({
    readout: stop.readout,
    parts: {
      tray: { transform: move([stop.x, 0, 0]) },
      gate: { transform: move([0, 0, stop.gate === "open" ? GATE_LIFT : 0]) },
      ...headsAt(stop.press),
      ...stacksAt(stop.stack),
    },
  }));
  return { svg, steps };
}
