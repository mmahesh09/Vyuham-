// Fig 3 · Masking and governance.
// A ledger of rows: names on the left, sensitive values (lit) on the right. A shutter rides two rails and
// slides over the values; its top carries the dots a masked value shows. A role slider at the front picks who
// is looking: the owner sees full values, an analyst and a share link see the shutter.
import { k, drawWith, basePlate, ruler, labelPlate } from "./common.mjs";

export const WIDTH = 640;
export const HEIGHT = 400;

const PLATE = { x: -160, y: -64, w: 320, d: 128, r: 8 };
const PLATE_H = 10;
const LEDGER = { x: -132, y: -42, w: 150, d: 66, r: 4 };
const LEDGER_H = 14;
const ROWS = [-32, -20, -8, 4, 16];
const VALUES = [-34, 12];
const SHUTTER = { x: -38, y: -44, w: 54, d: 70, r: 2 };
const SHUTTER_Z = 17;
const PARK = 104;
const RAIL_Y = [-48, 28];
const RAIL_Z = 15.5;
const SLIDER = { x: 40, y: 34, w: 96, d: 16, r: 3 };
const KNOB_Y = SLIDER.y + SLIDER.d / 2;
const DETENTS = [56, 88, 120];

const P = k.fitProjection([...k.boxCorners(PLATE, -PLATE_H - 5, 0), [0, 0, SHUTTER_Z + 6]], WIDTH, HEIGHT, { pad: 26, azimuth: 36 });
const { at, S, L, D, move } = drawWith(P);

function ledger() {
  const out = [`<path class="iso-halo" d="${k.haloOf(LEDGER, 0, LEDGER_H, P)}" style="filter:blur(3px)"/>`];
  out.push(S(k.slabOf(LEDGER, 0, LEDGER_H, P, 6, 1), { tone: "mid" }));
  out.push(L(k.sideSeam(LEDGER, 5, P, 6), { tone: "faint" }));
  const top = LEDGER_H;
  out.push(L(k.planOutline(k.insetPlan(LEDGER, 4), top, P, 6), { tone: "lo" }));
  // A header rule, then a rule between the name column and the value column.
  out.push(L(k.lineOnTop([LEDGER.x + 4, -37], [LEDGER.x + LEDGER.w - 4, -37], top, P), { tone: "lo" }));
  out.push(L(k.lineOnTop([VALUES[0] - 4, LEDGER.y + 4], [VALUES[0] - 4, LEDGER.y + LEDGER.d - 4], top, P), { tone: "lo" }));
  ROWS.forEach((y, i) => {
    const nameTo = LEDGER.x + 40 + ((i * 13) % 22);
    out.push(L(k.lineOnTop([LEDGER.x + 10, y + 5], [nameTo, y + 5], top, P), { tone: "mid", free: true }));
    out.push(D([at([LEDGER.x + 7, y + 5, top])], { size: 0.5 }));
    if (i < ROWS.length - 1) out.push(L(k.lineOnTop([LEDGER.x + 4, y + 11], [LEDGER.x + LEDGER.w - 4, y + 11], top, P), { tone: "faint" }));
  });
  return out.join("");
}

/** The sensitive values: lit rule lines, one per row. They are what the shutter covers. */
function values() {
  const top = LEDGER_H + 0.1;
  return ROWS.map((y, i) => {
    const to = VALUES[1] - ((i * 7) % 14);
    return L(k.lineOnTop([VALUES[0], y + 5], [to, y + 5], top, P), { tone: "lit", free: true });
  }).join("");
}

function rails() {
  const out = [];
  for (const y of RAIL_Y) {
    out.push(S(k.slabOf({ x: -44, y, w: 186, d: 4, r: 1 }, RAIL_Z - 1.5, 3, P, 3, 0.3), { tone: "mid" }));
    for (const x of [-42, 138]) {
      const z0 = x < LEDGER.x + LEDGER.w ? LEDGER_H : 0;
      out.push(S(k.cylinder(x, y + 2, 2.2, z0, RAIL_Z - 1.5 - z0, P, 18), { tone: "mid", crease: "none" }));
    }
    out.push(D([at([-40, y + 2, RAIL_Z + 1.5]), at([140, y + 2, RAIL_Z + 1.5])], { size: 0.45 }));
  }
  out.push(S(k.slabOf({ x: 130, y: RAIL_Y[0] - 2, w: 16, d: RAIL_Y[1] - RAIL_Y[0] + 8, r: 2 }, 0, 4, P, 3, 0.5), { tone: "mid" }));
  return out.join("");
}

function shutter() {
  const out = [];
  out.push(S(k.slabOf(SHUTTER, SHUTTER_Z, 2.4, P, 3, 0.5), { tone: "hi", crease: "lo" }));
  const top = SHUTTER_Z + 2.4;
  for (let x = SHUTTER.x + 6; x < SHUTTER.x + SHUTTER.w - 3; x += 6) {
    out.push(L(k.lineOnTop([x, SHUTTER.y + 3], [x, SHUTTER.y + SHUTTER.d - 3], top, P), { tone: "faint" }));
  }
  // Each masked value reads as a row of dots on the shutter.
  const dots = ROWS.flatMap((y) => [0, 1, 2, 3, 4, 5].map((j) => at([VALUES[0] + 4 + j * 6.5, y + 5, top])));
  out.push(D(dots, { size: 0.8, tone: "hi" }));
  out.push(S(k.slabOf({ x: SHUTTER.x + SHUTTER.w - 1, y: -12, w: 5, d: 8, r: 1.4 }, SHUTTER_Z, 4, P, 2), { tone: "mid" }));
  out.push(D([at([SHUTTER.x + SHUTTER.w + 1.5, -8, SHUTTER_Z + 4])], { size: 0.5 }));
  return out.join("");
}

function slider() {
  const out = [S(k.slabOf(SLIDER, 0, 3, P, 4, 0.6), { tone: "mid" })];
  const groove = { x: SLIDER.x + 8, y: KNOB_Y - 1.6, w: SLIDER.w - 16, d: 3.2, r: 1.6 };
  out.push(S(k.slabOf(groove, 3, 0.4, P, 3), { tone: "lo", crease: "none" }));
  out.push(D(DETENTS.map((x) => at([x, SLIDER.y + 2.6, 3])), { size: 0.6, tone: "mid" }));
  out.push(D(k.corners(SLIDER, 3.2).map(([x, y]) => at([x, y, 3])), { size: 0.42 }));
  return out.join("");
}

function knob() {
  const out = [];
  out.push(S(k.cylinder(DETENTS[0], KNOB_Y, 6.4, 3, 2, P, 32, 0.5), { tone: "mid" }));
  out.push(S(k.cylinder(DETENTS[0], KNOB_Y, 5, 5, 6, P, 32, 0.5), { tone: "hi", crease: "lo" }));
  out.push(L(k.knurl(DETENTS[0], KNOB_Y, 5, 5, 11, 28, P), { tone: "lo" }));
  out.push(L(k.lineOnTop([DETENTS[0], KNOB_Y + 1], [DETENTS[0], KNOB_Y - 4.4], 11, P), { tone: "lit" }));
  return out.join("");
}

const STOPS = [
  { role: 0, masked: false, readout: "Owner: full values" },
  { role: 1, masked: true, readout: "Analyst: email and phone masked" },
  { role: 2, masked: true, readout: "Share link: still masked" },
];

export function build() {
  const first = STOPS[0];
  const body = [
    basePlate(P, PLATE, PLATE_H),
    ruler(P, { x: PLATE.x + 20, y: PLATE.y + PLATE.d - 11, w: 120, d: 6, r: 1 }),
    labelPlate(P, { x: 40, y: PLATE.y + 10, w: 46, d: 15, r: 1.5 }),
    ledger(),
    values(),
    rails(),
    `<g data-part="shutter" transform="${move([first.masked ? 0 : PARK, 0, 0])}">${shutter()}</g>`,
    slider(),
    `<g data-part="knob" transform="${move([DETENTS[first.role] - DETENTS[0], 0, 0])}">${knob()}</g>`,
  ];
  const svg = k.figureSvg({
    width: WIDTH,
    height: HEIGHT,
    label:
      "A ledger of rows: names on the left, sensitive values lit on the right. A shutter on two rails can slide over the values, and shows dots where they were. A role slider at the front picks who is looking. With the owner the shutter is parked and every value shows; for an analyst or a share link it covers the values.",
    body,
  });
  const steps = STOPS.map((stop) => ({
    readout: stop.readout,
    parts: {
      shutter: { transform: move([stop.masked ? 0 : PARK, 0, 0]) },
      knob: { transform: move([DETENTS[stop.role] - DETENTS[0], 0, 0]) },
    },
  }));
  return { svg, steps };
}
