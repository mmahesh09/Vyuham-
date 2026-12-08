// Fig 1 · One copy, two teams.
// One tank (the one copy of the data) on a bench. On the left a hand pump fills it (Kaveri: engineers
// build the table); on the right a dial gauge reads the same tank (Vyuham: analysts ask about it).
// Each pump stroke raises the level in the sight tube, and the dial turns by the same amount.
import { k, drawWith, basePlate, ruler, labelPlate, barX, round } from "./common.mjs";

export const WIDTH = 640;
export const HEIGHT = 420;

const PLATE = { x: -150, y: -56, w: 300, d: 112, r: 8 };
const PLATE_H = 10;
const TANK = { x: 0, y: 0, r: 32, h: 96 };
const PUMP = [-104, 0];
const DIAL = [104, 0];
const DIAL_R = 19;
const DIAL_Z = 58;
const DIAL_H = 8;
const DIAL_TOP = DIAL_Z + DIAL_H;
const LEVEL = { lo: 10, hi: 74 };
const STROKE = 16;
const ROD_TOP = 94;

const P = k.fitProjection(
  [...k.boxCorners(PLATE, -PLATE_H - 5, 0), [0, 0, TANK.h + 12], [PUMP[0], 0, ROD_TOP + 6], [DIAL[0] + DIAL_R, 0, DIAL_TOP]],
  WIDTH,
  HEIGHT,
  { pad: 28, azimuth: 38 },
);
const { at, S, L, D, halo, move } = drawWith(P);

function pump() {
  const [x, y] = PUMP;
  const out = [];
  const block = { x: x - 18, y: y - 16, w: 36, d: 32, r: 3 };
  out.push(S(k.slabOf(block, 0, 9, P, 4, 0.8), { tone: "mid" }));
  out.push(L(k.planOutline(k.insetPlan(block, 3), 9, P, 4), { tone: "faint" }));
  out.push(D(k.corners(block, 4).map(([cx, cy]) => at([cx, cy, 9])), { size: 0.45 }));
  out.push(S(k.cylinder(x, y, 11, 9, 4, P, 40, 0.6), { tone: "mid" }));
  out.push(S(k.cylinder(x, y, 9, 13, 44, P, 40), { tone: "mid", crease: "none" }));
  out.push(L([22, 40].map((z) => k.sideArc(x, y, 9, z, P, 24)).join(""), { tone: "lo" }));
  out.push(S(k.cylinder(x, y, 10.5, 57, 3, P, 40, 0.5), { tone: "mid" }));
  out.push(S(k.cylinder(x, y, 6, 60, 4, P, 28, 0.4), { tone: "mid" }));
  out.push(L(k.knurl(x, y, 6, 60, 64, 28, P), { tone: "lo" }));
  return out.join("");
}

function rod() {
  const [x, y] = PUMP;
  const out = [];
  out.push(S(k.cylinder(x, y, 2, 64 - STROKE - 2, ROD_TOP - (64 - STROKE - 2), P, 16), { tone: "hi", crease: "none", lit: true }));
  const bar = { x: x - 3, y: y - 17, w: 6, d: 34, r: 2 };
  out.push(S(k.slabOf(bar, ROD_TOP, 4, P, 3, 0.5), { tone: "mid" }));
  for (const gy of [y - 15, y + 15]) {
    out.push(S(k.cylinder(x, gy, 3.6, ROD_TOP + 4, 5, P, 20), { tone: "mid" }));
    out.push(L(k.knurl(x, gy, 3.6, ROD_TOP + 4, ROD_TOP + 9, 16, P), { tone: "lo" }));
  }
  out.push(D([at([x, y, ROD_TOP + 4])], { size: 0.55, tone: "hi" }));
  return out.join("");
}

function tank() {
  const { x, y, r, h } = TANK;
  const out = [halo({ x: x - r, y: y - r, w: 2 * r, d: 2 * r, r }, 0, 0.1, 3)];
  out.push(S(k.cylinder(x, y, r + 3, 0, 5, P, 64, 0.8), { tone: "mid" }));
  out.push(S(k.cylinder(x, y, r, 5, h - 5, P, 72), { tone: "hi", crease: "none" }));
  out.push(L([16, 50, 84].map((z) => k.sideArc(x, y, r, z, P, 48)).join(""), { tone: "faint" }));
  out.push(S(k.cylinder(x, y, r + 2, h, 4, P, 72, 0.8), { tone: "mid" }));
  const bolts = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    return at([x + Math.cos(a) * (r - 1), y + Math.sin(a) * (r - 1), h + 4]);
  });
  out.push(L(k.ring(x, y, r - 4, h + 4, P, 64), { tone: "lo" }));
  out.push(D(bolts, { size: 0.45 }));
  out.push(S(k.cylinder(x, y, 7, h + 4, 5, P, 28, 0.4), { tone: "mid" }));
  out.push(S(k.cylinder(x, y, 4, h + 9, 4, P, 24), { tone: "mid" }));
  out.push(L(k.knurl(x, y, 4, h + 9, h + 13, 18, P), { tone: "lo" }));
  return out.join("");
}

// The sight tube on the tank's near side: a housing, a dark track, and the lit column (the level).
const SIGHT = { x: -5, y: TANK.r - 1, w: 10, d: 7, r: 1.2 };
function sightHousing() {
  const out = [];
  out.push(S(k.slabOf({ x: -7, y: TANK.r - 2, w: 14, d: 4, r: 1 }, 6, 4, P, 3), { tone: "mid" }));
  out.push(S(k.slabOf({ x: -7, y: TANK.r - 2, w: 14, d: 4, r: 1 }, 86, 4, P, 3), { tone: "mid" }));
  out.push(S(k.slabOf(SIGHT, 10, 76, P, 3, 0.5), { tone: "mid" }));
  out.push(S(k.slabOf({ x: -2.6, y: SIGHT.y + SIGHT.d, w: 5.2, d: 0.4, r: 0.4 }, LEVEL.lo, LEVEL.hi - LEVEL.lo + 4, P, 2), { tone: "lo", crease: "none" }));
  const ticks = [];
  for (let z = LEVEL.lo; z <= LEVEL.hi; z += 4) {
    const major = (z - LEVEL.lo) % 16 === 0;
    ticks.push(`M${at([SIGHT.x + SIGHT.w, SIGHT.y + SIGHT.d, z]).join(" ")}L${at([SIGHT.x + SIGHT.w, SIGHT.y + SIGHT.d - (major ? 3.4 : 2), z]).join(" ")}`);
  }
  out.push(L(ticks.join(""), { tone: "lo" }));
  out.push(D([at([0, SIGHT.y + SIGHT.d, 13]), at([0, SIGHT.y + SIGHT.d, 83])], { size: 0.42 }));
  return out.join("");
}
const columnAt = (level) =>
  S(k.slabOf({ x: -2.2, y: SIGHT.y + SIGHT.d, w: 4.4, d: 0.8, r: 0.4 }, LEVEL.lo, Math.max(0.6, level - LEVEL.lo), P, 2), { tone: "hi", crease: "none", lit: true });

function dial() {
  const [x, y] = DIAL;
  const out = [halo({ x: x - 10, y: y - 10, w: 20, d: 20, r: 10 }, 0, 0.1, 2)];
  out.push(S(k.cylinder(x, y, 9, 0, 4, P, 32, 0.6), { tone: "mid" }));
  out.push(S(k.cylinder(x, y, 3, 4, DIAL_Z - 4, P, 20), { tone: "mid", crease: "none" }));
  out.push(L(k.sideArc(x, y, 3, 20, P, 12), { tone: "lo" }));
  out.push(S(k.cylinder(x, y, DIAL_R, DIAL_Z, DIAL_H, P, 64, 0.8), { tone: "hi", crease: "lo" }));
  out.push(L(k.knurl(x, y, DIAL_R, DIAL_TOP - 3, DIAL_TOP, 72, P, 0.3), { tone: "lo" }));
  out.push(L(k.ring(x, y, DIAL_R - 2.2, DIAL_TOP, P, 64), { tone: "lo" }));
  const ticks = k.radialTicks(x, y, DIAL_R - 3, 40, 5, DIAL_TOP, [1.3, 2.8], P, -Math.PI * 0.75, Math.PI * 1.5);
  out.push(L(ticks.minor, { tone: "lo" }), L(ticks.major, { tone: "mid" }));
  out.push(L(k.ring(x, y, 1.6, DIAL_TOP, P, 16), { tone: "mid" }));
  return out.join("");
}
const needleAt = (level) => {
  const share = (level - LEVEL.lo) / (LEVEL.hi - LEVEL.lo);
  const angle = -Math.PI * 0.75 + share * Math.PI * 1.5;
  const [x, y] = DIAL;
  return k.lineOnTop([x - Math.sin(angle) * 3.2, y + Math.cos(angle) * 3.2], [x + Math.sin(angle) * (DIAL_R - 4.5), y - Math.cos(angle) * (DIAL_R - 4.5)], DIAL_TOP + 0.2, P);
};

// The lit column is built once at full height and slides up out of a fixed clip at the bottom of the track.
const FULL = columnAt(LEVEL.hi);
const bottomLeft = at([-2.2, SIGHT.y + SIGHT.d + 0.8, LEVEL.lo]);
const bottomRight = at([2.2, SIGHT.y + SIGHT.d + 0.8, LEVEL.lo]);
const slope = (bottomRight[1] - bottomLeft[1]) / (bottomRight[0] - bottomLeft[0]);
const clipY = (x) => round(bottomLeft[1] + slope * (x - bottomLeft[0]) - 0.6);
const gland = at([PUMP[0], PUMP[1], 64]);
const rodClip = `<clipPath id="oc-rod"><path d="M0 0H${WIDTH}V${round(gland[1] + 1.2)}H0Z"/></clipPath>`;
const clip = `<clipPath id="oc-level"><path d="M0 0H${WIDTH}V${clipY(WIDTH)}L0 ${clipY(0)}Z"/></clipPath>`;

const flow = (x0, x1, z) => L(k.lineOnTop([x0, 0], [x1, 0], z, P), { tone: "lit", flow: true });

/** Fill shares the tour visits, and what each one means. */
const STOPS = [
  { share: 0.08, readout: "Tank at 8%. The dial reads 8%" },
  { share: 0.4, readout: "Kaveri adds rows. The dial reads 40%" },
  { share: 0.72, readout: "Still one tank. The dial reads 72%" },
  { share: 1, readout: "Full. Both teams read 100%" },
];
const levelOf = (share) => LEVEL.lo + (LEVEL.hi - LEVEL.lo) * share;

export function build() {
  const first = STOPS[0];
  const body = [
    `<defs>${clip}${rodClip}</defs>`,
    basePlate(P, PLATE, PLATE_H),
    ruler(P, { x: PLATE.x + 20, y: PLATE.y + PLATE.d - 13, w: PLATE.w - 40, d: 7, r: 1 }),
    labelPlate(P, { x: PLATE.x + 14, y: PLATE.y + 10, w: 44, d: 16, r: 1.5 }),
    pump(),
    `<g clip-path="url(#oc-rod)"><g data-part="rod">${rod()}</g></g>`,
    barX(P, PUMP[0] + 8, -TANK.r + 1, 0, 30),
    flow(PUMP[0] + 12, -TANK.r - 2, 32.2),
    tank(),
    sightHousing(),
    `<g clip-path="url(#oc-level)"><g data-part="column" transform="${move([0, 0, levelOf(first.share) - LEVEL.hi])}">${FULL}</g></g>`,
    barX(P, TANK.r - 1, DIAL[0] - 3, 0, 24),
    flow(TANK.r + 2, DIAL[0] - 6, 26.2),
    dial(),
    `<path data-part="needle" class="iso-line" data-tone="lit" data-free="start" d="${needleAt(levelOf(first.share))}" style="stroke-width:1.2"/>`,
    D([at([DIAL[0], DIAL[1], DIAL_TOP + 0.3])], { size: 0.9, tone: "hi" }),
  ];
  const svg = k.figureSvg({
    width: WIDTH,
    height: HEIGHT,
    label:
      "One tank on a bench stands for one copy of your data. On the left a hand pump fills it, the way engineers build a table in Kaveri. On the right a dial gauge reads the same tank, the way analysts ask about it in Vyuham. As the level in the sight tube rises, the dial turns by the same amount.",
    body,
  });
  const steps = STOPS.map((stop, i) => ({
    readout: stop.readout,
    parts: {
      column: { transform: move([0, 0, levelOf(stop.share) - LEVEL.hi]) },
      needle: { d: needleAt(levelOf(stop.share)) },
      rod: { transform: move([0, 0, i % 2 ? -STROKE : 0]) },
    },
  }));
  return { svg, steps };
}
