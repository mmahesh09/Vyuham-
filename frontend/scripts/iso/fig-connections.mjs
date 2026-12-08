// Fig 4 · Database connections.
// Four database drums (PostgreSQL, MySQL, SQL Server, Amazon Redshift) stand behind one workspace block. Each
// drum has its own conduit into the block, and a lamp on the block's top lights for the source that is syncing.
// Rows only flow one way, into the workspace: the connections are read-only.
import { k, drawWith, basePlate, ruler, labelPlate, barX } from "./common.mjs";

export const WIDTH = 640;
export const HEIGHT = 400;

const PLATE = { x: -160, y: -66, w: 320, d: 132, r: 8 };
const PLATE_H = 10;
const SOURCES = [
  { name: "PostgreSQL", y: -39, readout: "PostgreSQL: only the rows that changed" },
  { name: "MySQL", y: -13, readout: "MySQL, and MariaDB through it" },
  { name: "SQL Server", y: 13, readout: "SQL Server: from the last checkpoint" },
  { name: "Redshift", y: 39, readout: "Amazon Redshift: read-only, one way in" },
];
const DRUM_X = -112;
const DRUM_R = 10.5;
const DRUM_H = 30;
const HUB = { x: 34, y: -48, w: 86, d: 96, r: 6 };
const HUB_H = 34;
const BAR_Z = 12;

const P = k.fitProjection([...k.boxCorners(PLATE, -PLATE_H - 5, 0), [HUB.x, HUB.y, HUB_H + 8], [DRUM_X, -39, DRUM_H + 4]], WIDTH, HEIGHT, {
  pad: 26,
  azimuth: 40,
});
const { at, S, L, D, move } = drawWith(P);

function drum(y) {
  const x = DRUM_X;
  const out = [`<path class="iso-halo" d="${k.haloOf({ x: x - DRUM_R, y: y - DRUM_R, w: 2 * DRUM_R, d: 2 * DRUM_R, r: DRUM_R }, 0, 0.1, P)}" style="filter:blur(2px)"/>`];
  out.push(S(k.cylinder(x, y, DRUM_R + 2, 0, 3, P, 40, 0.5), { tone: "mid" }));
  out.push(S(k.cylinder(x, y, DRUM_R, 3, DRUM_H - 3, P, 48), { tone: "hi", crease: "none" }));
  out.push(L([11, 19].map((z) => k.sideArc(x, y, DRUM_R, z, P, 32)).join(""), { tone: "lo" }));
  out.push(S(k.cylinder(x, y, DRUM_R + 0.8, DRUM_H, 2, P, 48, 0.5), { tone: "mid" }));
  out.push(L(k.ring(x, y, DRUM_R - 3, DRUM_H + 2, P, 40), { tone: "faint" }));
  out.push(S(k.cylinder(x, y, 2.6, DRUM_H + 2, 2, P, 18), { tone: "mid" }));
  return out.join("");
}

function hub() {
  const out = [`<path class="iso-halo" d="${k.haloOf(HUB, 0, HUB_H, P)}" style="filter:blur(3px)"/>`];
  out.push(S(k.slabOf(HUB, 0, 4, P, 6, 0.6), { tone: "mid" }));
  out.push(S(k.slabOf(k.insetPlan(HUB, 2), 4, HUB_H - 4, P, 6, 1), { tone: "mid" }));
  out.push(L(k.sideSeam(k.insetPlan(HUB, 2), 28, P, 6), { tone: "faint" }));
  out.push(L(k.planOutline(k.insetPlan(HUB, 7), HUB_H, P, 6), { tone: "lo" }));
  out.push(D(k.corners(HUB, 6).map(([x, y]) => at([x, y, HUB_H])), { size: 0.5 }));
  const vents = [];
  for (let x = HUB.x + 46; x <= HUB.x + HUB.w - 12; x += 4) vents.push(k.lineOnTop([x, HUB.y + 14], [x, HUB.y + 40], HUB_H, P));
  out.push(L(vents.join(""), { tone: "lo" }));
  return out.join("");
}

const LAMP_X = HUB.x + 22;
function lamp(y, on) {
  const out = [];
  out.push(S(k.cylinder(LAMP_X, y, 5, HUB_H, 1.4, P, 28, 0.4), { tone: "mid" }));
  out.push(S(k.cylinder(LAMP_X, y, 3.4, HUB_H + 1.4, 2.4, P, 24), on ? { tone: "hi", lit: true, crease: "none" } : { tone: "lo", crease: "none" }));
  return out.join("");
}

const FACE_X = HUB.x + HUB.w + 0.15;
const ROWS = ["+1,204", "+386", "+2,917", "+12,480"];
/** A closed quad on the hub's +x face. */
const faceQuad = (y0, y1, z0, z1, x = FACE_X) => k.pathOf(k.pointsAt([[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]], P), true);
const faceText = (y, z, text, opts) => k.faceTextSvg(k.sideMatrix([FACE_X + 0.05, y], z, P, "right"), text, opts);

/** The hub's front: one counter window per source, in the same order as the conduits behind. */
function counters() {
  const out = [];
  SOURCES.forEach((source) => {
    const y = source.y * 0.8;
    out.push(`<path class="iso-shade" data-shade="0" d="${faceQuad(y + 8.5, y - 8.5, 10, 18)}"/>`);
    out.push(L(faceQuad(y + 9.5, y - 9.5, 9, 19), { tone: "lo" }));
    out.push(faceText(y + 9, 22.4, source.name.toUpperCase().slice(0, 10), { size: 2.1, tone: "lo" }));
    out.push(faceText(y + 7.5, 12.6, "––––", { size: 3, tone: "faint" }));
  });
  out.push(D([at([FACE_X, HUB.y + 4, 27]), at([FACE_X, HUB.y + HUB.d - 4, 27])], { size: 0.45 }));
  return out.join("");
}
const counterLit = (i) => {
  const y = SOURCES[i].y * 0.8;
  return `<path class="iso-shade" data-shade="0" d="${faceQuad(y + 8.5, y - 8.5, 10, 18, FACE_X + 0.02)}"/>` + faceText(y + 7.5, 12.6, ROWS[i], { size: 3, tone: "lit" });
};

/** A check valve on a conduit: a body around the bar, a bonnet and a cap. Rows pass one way only. */
const VALVE_X = -52;
function valve(y) {
  const out = [S(k.slabOf({ x: VALVE_X - 5, y: y - 5.5, w: 10, d: 11, r: 2 }, BAR_Z - 5.5, 11, P, 3, 0.6), { tone: "mid" })];
  out.push(L(k.sideSeam({ x: VALVE_X - 5, y: y - 5.5, w: 10, d: 11, r: 2 }, BAR_Z, P, 3), { tone: "faint" }));
  out.push(S(k.cylinder(VALVE_X, y, 3.4, BAR_Z + 5.5, 3, P, 20, 0.4), { tone: "mid" }));
  out.push(S(k.cylinder(VALVE_X, y, 2.2, BAR_Z + 8.5, 2.4, P, 16), { tone: "hi", crease: "lo" }));
  out.push(L(k.knurl(VALVE_X, y, 2.2, BAR_Z + 8.5, BAR_Z + 10.9, 14, P), { tone: "lo" }));
  return out.join("");
}

const flow = (y) => L(k.lineOnTop([DRUM_X + DRUM_R + 3, y], [HUB.x - 3, y], BAR_Z + 2.2, P), { tone: "lit", flow: true });

export function build() {
  const body = [basePlate(P, PLATE, PLATE_H), ruler(P, { x: PLATE.x + 22, y: PLATE.y + PLATE.d - 11, w: 150, d: 6, r: 1 }), labelPlate(P, { x: HUB.x + 14, y: HUB.y + HUB.d + 4, w: 50, d: 9, r: 1.5 })];
  // Back to front: each drum, then its conduit and the flow line along it.
  SOURCES.forEach((source, i) => {
    body.push(drum(source.y));
    body.push(barX(P, DRUM_X + DRUM_R - 1, HUB.x + 2, source.y, BAR_Z, 4.4, 8));
    body.push(`<g data-part="flow-${i}" style="opacity:${i === 0 ? 1 : 0}">${flow(source.y)}</g>`);
    body.push(valve(source.y));
  });
  body.push(hub());
  body.push(counters());
  SOURCES.forEach((_, i) => body.push(`<g data-part="count-${i}" style="opacity:${i === 0 ? 1 : 0}">${counterLit(i)}</g>`));
  SOURCES.forEach((source, i) => {
    body.push(`<g>${lamp(source.y * 0.82, false)}</g>`);
    body.push(`<g data-part="lamp-${i}" style="opacity:${i === 0 ? 1 : 0}">${lamp(source.y * 0.82, true)}</g>`);
  });
  const svg = k.figureSvg({
    width: WIDTH,
    height: HEIGHT,
    label:
      "Four database drums, for PostgreSQL, MySQL, SQL Server and Amazon Redshift, stand behind one workspace block. Each has its own conduit into the block, and rows flow one way only, into the workspace. A lamp on the block lights for the source that is syncing.",
    body,
  });
  const steps = SOURCES.map((source, i) => ({
    readout: source.readout,
    parts: Object.fromEntries(SOURCES.flatMap((_, j) => [[`flow-${j}`, { opacity: i === j ? "1" : "0" }], [`lamp-${j}`, { opacity: i === j ? "1" : "0" }], [`count-${j}`, { opacity: i === j ? "1" : "0" }]])),
  }));
  return { svg, steps };
}
