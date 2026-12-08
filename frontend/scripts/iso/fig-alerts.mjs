// Fig · Alerts: "tell me when 7-day revenue drops below 50,000".
// A dataset drum feeds a dial gauge reading revenue over the last 7 days, with a set pin at the threshold. A
// timer at the front reads it on a schedule (hourly, daily or weekly). When the needle passes the pin, a relay
// strikes the bell and the alert goes out on its channels: in-app, email and a webhook (backend/app/routers/alerts.py).
import { k, drawWith, basePlate, ruler, labelPlate, barX } from "./common.mjs";

export const WIDTH = 660;
export const HEIGHT = 420;

const PLATE = { x: -152, y: -58, w: 292, d: 116, r: 8 };
const PLATE_H = 10;
const DRUM = { x: -122, y: -30, r: 12, h: 32 };
const G = [-46, -8];
const G_R = 32;
const PILLAR_R = 5;
const DIAL_Z = 38;
const DIAL_H = 8;
const FACE = DIAL_Z + DIAL_H;
const PIPE_Z = 14;
const MAX = 100000;
const THRESHOLD = 50000;
const TIMER = { x: -124, y: 18, w: 40, d: 26, r: 3 };
const TIMER_H = 8;
const KNOB = [TIMER.x + 13, TIMER.y + 13];
const RELAY = { x: 18, y: -28, w: 30, d: 72, r: 4 };
const RELAY_H = 20;
const BELL = [84, -36];
const SOL = { x: 73, y: -14, w: 22, d: 10, r: 2 };
const BALL_Y = BELL[1] + 13 + 2.4 + 3;
const OUT_X = 108;
const OUTS = [
  { key: "inapp", y: 0 },
  { key: "email", y: 22 },
  { key: "hook", y: 42 },
];

const P = k.fitProjection([...k.boxCorners(PLATE, -PLATE_H - 5, 0), [G[0], G[1] - G_R, FACE + 2], [BELL[0], BELL[1], 50]], WIDTH, HEIGHT, {
  pad: 24,
  azimuth: 40,
});
const { at, S, L, D, halo, move } = drawWith(P);
const depth = (x, y, z = 0) => k.depthOf([x, y, z], P);
const part = (name, svg, on) => `<g data-part="${name}" style="opacity:${on ? 1 : 0}">${svg}</g>`;
const angleOf = (value) => -Math.PI * 0.75 + (value / MAX) * Math.PI * 1.5;
const polar = (r, angle) => [G[0] + Math.sin(angle) * r, G[1] - Math.cos(angle) * r];

function drum() {
  const { x, y, r, h } = DRUM;
  const out = [halo({ x: x - r, y: y - r, w: 2 * r, d: 2 * r, r }, 0, 0.1, 2)];
  out.push(S(k.cylinder(x, y, r + 2.4, 0, 3, P, 44, 0.5), { tone: "mid" }));
  out.push(S(k.cylinder(x, y, r, 3, h - 3, P, 48), { tone: "hi", crease: "none" }));
  out.push(L([12, 22].map((z) => k.sideArc(x, y, r, z, P, 32)).join(""), { tone: "lo" }));
  out.push(S(k.cylinder(x, y, r + 0.8, h, 2, P, 48, 0.5), { tone: "mid" }));
  out.push(L(k.ring(x, y, r - 3.4, h + 2, P, 40), { tone: "faint" }));
  out.push(S(k.cylinder(x, y, 3, h + 2, 2, P, 18), { tone: "mid" }));
  return out.join("");
}

/** The gauge: a foot, a pillar, a housing with a knurled bezel, and a face with ticks, numbers and the pin. */
function gauge() {
  const [x, y] = G;
  const out = [halo({ x: x - 20, y: y - 20, w: 40, d: 40, r: 20 }, 0, 0.1, 3)];
  out.push(S(k.cylinder(x, y, 18, 0, 4, P, 48, 0.8), { tone: "mid" }));
  out.push(D(k.corners({ x: x - 10, y: y - 10, w: 20, d: 20 }).map(([px, py]) => at([px, py, 4])), { size: 0.45 }));
  out.push(S(k.cylinder(x, y, PILLAR_R, 4, DIAL_Z - 4, P, 24), { tone: "mid", crease: "none" }));
  out.push(L(k.sideArc(x, y, PILLAR_R, 24, P, 16), { tone: "lo" }));
  out.push(S(k.cylinder(x, y, 9, DIAL_Z - 4, 4, P, 32, 0.5), { tone: "mid" }));
  out.push(S(k.cylinder(x, y, G_R, DIAL_Z, DIAL_H, P, 72, 0.9), { tone: "hi", crease: "lo" }));
  out.push(L(k.knurl(x, y, G_R, FACE - 3, FACE, 96, P, 0.3), { tone: "lo" }));
  out.push(L(k.ring(x, y, G_R - 2.4, FACE, P, 72), { tone: "lo" }));
  const ticks = k.radialTicks(x, y, G_R - 3.6, 50, 5, FACE, [1.4, 3], P, -Math.PI * 0.75, Math.PI * 1.5);
  out.push(L(ticks.minor, { tone: "lo" }), L(ticks.major, { tone: "mid" }));
  // The numbers, set on the face inside the major ticks.
  for (const [value, label] of [[0, "0"], [25000, "25k"], [THRESHOLD, "50k"], [75000, "75k"], [MAX, "100k"]]) {
    const [px, py] = polar(G_R - 10.5, angleOf(value));
    out.push(k.faceTextSvg(k.topMatrix([px, py + 1.1], FACE + 0.05, P, "x"), label, { size: 3, tone: value === THRESHOLD ? "hi" : "mid", anchor: "middle" }));
  }
  out.push(k.faceTextSvg(k.topMatrix([x, y + 13], FACE + 0.05, P, "x"), "7-DAY REVENUE", { size: 2.4, tone: "mid", anchor: "middle" }));
  // The set pin at the threshold, standing on the face just inside the ticks.
  const [pinX, pinY] = polar(G_R - 7.2, angleOf(THRESHOLD));
  out.push(S(k.cylinder(pinX, pinY, 1.4, FACE, 3.4, P, 16), { tone: "hi", crease: "lo" }));
  out.push(L(k.ring(x, y, 2.2, FACE, P, 18), { tone: "mid" }));
  return out.join("");
}
const needleAt = (value) => {
  const a = angleOf(value);
  const [tx, ty] = [G[0] - Math.sin(a) * 5, G[1] + Math.cos(a) * 5];
  const [hx, hy] = polar(G_R - 5, a);
  return k.lineOnTop([tx, ty], [hx, hy], FACE + 0.4, P);
};

/** The schedule timer: a box with a selector knob and three detents (hourly, daily, weekly). */
function timer() {
  const out = [halo(TIMER, 0, TIMER_H)];
  out.push(S(k.slabOf(TIMER, 0, TIMER_H, P, 4, 0.8), { tone: "mid" }));
  out.push(L(k.planOutline(k.insetPlan(TIMER, 3), TIMER_H, P, 4), { tone: "lo" }));
  out.push(D(k.corners(TIMER, 2.2).map(([x, y]) => at([x, y, TIMER_H])), { size: 0.42 }));
  const [x, y] = KNOB;
  const marks = [["H", -Math.PI * 0.5], ["D", 0], ["W", Math.PI * 0.5]];
  for (const [label, a] of marks) {
    const px = x + Math.sin(a) * 9.4;
    const py = y - Math.cos(a) * 9.4;
    out.push(k.faceTextSvg(k.topMatrix([px, py + 1], TIMER_H + 0.05, P, "x"), label, { size: 2.6, tone: label === "D" ? "hi" : "lo", anchor: "middle" }));
  }
  out.push(S(k.cylinder(x, y, 6, TIMER_H, 1.2, P, 32, 0.4), { tone: "mid" }));
  out.push(S(k.cylinder(x, y, 4.6, TIMER_H + 1.2, 4.6, P, 32, 0.5), { tone: "hi", crease: "lo" }));
  out.push(L(k.knurl(x, y, 4.6, TIMER_H + 1.2, TIMER_H + 5.8, 26, P), { tone: "lo" }));
  out.push(L(k.lineOnTop([x, y], [x, y - 3.8], TIMER_H + 5.9, P), { tone: "hi" }));
  // A small engraved readout of the window the check uses.
  out.push(k.faceTextSvg(k.topMatrix([TIMER.x + 24, TIMER.y + 15], TIMER_H + 0.05, P, "x"), "DAILY", { size: 2.6, tone: "mid" }));
  return out.join("");
}

/** The relay box: the cabinet between the gauge and the channels, with a coil on top. */
function relay() {
  const out = [halo(RELAY, 0, RELAY_H)];
  out.push(S(k.slabOf(RELAY, 0, 4, P, 6, 0.6), { tone: "mid" }));
  const body = k.insetPlan(RELAY, 2);
  out.push(S(k.slabOf(body, 4, RELAY_H - 4, P, 6, 1), { tone: "mid" }));
  out.push(L(k.sideSeam(body, 12, P, 6), { tone: "faint" }));
  out.push(L(k.planOutline(k.insetPlan(RELAY, 6), RELAY_H, P, 6), { tone: "lo" }));
  out.push(D(k.corners(RELAY, 5).map(([x, y]) => at([x, y, RELAY_H])), { size: 0.5 }));
  // The coil: a bobbin with its winding, lying along y on the top.
  const cx = RELAY.x + RELAY.w / 2;
  for (const y of [-14, 2]) out.push(S(k.slabOf({ x: cx - 6, y, w: 12, d: 2.4, r: 0.6 }, RELAY_H, 12, P, 2, 0.4), { tone: "mid" }));
  out.push(S(k.slabOf({ x: cx - 4.4, y: -11.6, w: 8.8, d: 13.6, r: 3 }, RELAY_H + 0.1, 8.8, P, 6, 0.6), { tone: "hi", crease: "lo" }));
  out.push(L(k.coil(-11, 1.6, [cx, RELAY_H + 4.5], 4.9, 9, "y", P).front, { tone: "lo" }));
  // Terminal posts at the front of the top.
  out.push(D([18, 26, 34].map((y) => at([cx, y, RELAY_H])), { size: 0.6, tone: "hi" }));
  return out.join("");
}

/** The bell: a foot, a post, a dome of stacked rings and a cap nut. */
function bell(lit = false) {
  const [x, y] = BELL;
  const rings = [[26, 13], [28, 12.6], [30, 12], [32.5, 11], [35, 9.6], [37.5, 7.6], [40, 5]];
  if (lit) return rings.map(([z, r]) => S(k.cylinder(x, y, r, z, 2.6, P, 48), { tone: "hi", lit: true, crease: "none" })).join("");
  const out = [halo({ x: x - 10, y: y - 10, w: 20, d: 20, r: 10 }, 0, 0.1, 2)];
  out.push(S(k.cylinder(x, y, 9, 0, 3, P, 36, 0.5), { tone: "mid" }));
  out.push(S(k.cylinder(x, y, 2, 3, 23, P, 16), { tone: "mid", crease: "none" }));
  for (const [z, r] of rings) out.push(S(k.cylinder(x, y, r, z, 2.6, P, 48), { tone: "hi", crease: "none" }));
  out.push(L(k.sideArc(x, y, 13, 27.2, P, 32), { tone: "lo" }));
  out.push(S(k.cylinder(x, y, 2.4, 42.6, 2, P, 16), { tone: "mid" }));
  return out.join("");
}

/** The striker: a solenoid block whose plunger and ball move toward the bell. */
function solenoid() {
  const out = [S(k.slabOf(SOL, 0, 10, P, 3, 0.6), { tone: "mid" })];
  out.push(L(k.sideSeam(SOL, 5, P, 3), { tone: "faint" }));
  out.push(D(k.corners(SOL, 2).map(([x, y]) => at([x, y, 10])), { size: 0.4 }));
  return out.join("");
}
function plunger() {
  const x = BELL[0];
  const out = [S(k.slabOf({ x: x - 1, y: BALL_Y - 1, w: 2, d: SOL.y - BALL_Y + 1, r: 0.6 }, 6, 2, P, 2), { tone: "hi", crease: "lo" })];
  out.push(S(k.cylinder(x, BALL_Y, 1, 8, 19, P, 12), { tone: "hi", crease: "none" }));
  out.push(S(k.cylinder(x, BALL_Y, 2.4, 26.4, 3.4, P, 18, 0.8), { tone: "hi", crease: "lo" }));
  return out.join("");
}

/** The three channels the alert goes out on. */
function inapp(lit = false) {
  const y = OUTS[0].y;
  const face = OUT_X + 2.2;
  if (lit) return L(k.segment([face, y - 6, 22], [face, y + 4, 22], P), { tone: "lit" }) + L(k.segment([face, y - 6, 18.5], [face, y + 1, 18.5], P), { tone: "lit" });
  const out = [S(k.cylinder(OUT_X, y, 6, 0, 2, P, 28, 0.4), { tone: "mid" }), S(k.cylinder(OUT_X, y, 1.4, 2, 8, P, 14), { tone: "mid", crease: "none" })];
  out.push(S(k.slabOf({ x: OUT_X - 2, y: y - 9, w: 4, d: 18, r: 1 }, 10, 18, P, 2, 0.4), { tone: "mid" }));
  out.push(L(k.pathOf(k.pointsAt([[face, y - 7, 12], [face, y + 7, 12], [face, y + 7, 26], [face, y - 7, 26]], P), true), { tone: "lo" }));
  out.push(L(k.segment([face, y - 6, 22], [face, y + 4, 22], P) + k.segment([face, y - 6, 18.5], [face, y + 1, 18.5], P), { tone: "faint" }));
  return out.join("");
}
function email(lit = false) {
  const y = OUTS[1].y;
  const tray = { x: OUT_X - 12, y: y - 9, w: 24, d: 18, r: 2 };
  const env = (i) => ({ x: tray.x + 3 + i, y: tray.y + 3 - i * 0.6, w: 17, d: 11, r: 0.5 });
  const flap = (e, z) => k.onTop([[e.x, e.y], [e.x + e.w / 2, e.y + e.d * 0.55], [e.x + e.w, e.y]], z, P);
  if (lit) {
    const e = env(2);
    return S(k.slabOf(e, 4 + 2 * 1.4, 1, P, 2), { tone: "hi", lit: true, crease: "none" }) + L(flap(e, 4 + 2 * 1.4 + 1), { tone: "lit" });
  }
  const out = [S(k.slabOf(tray, 0, 4, P, 3, 0.5), { tone: "mid" })];
  for (let i = 0; i < 3; i++) {
    const e = env(i);
    const z = 4 + i * 1.4;
    out.push(S(k.slabOf(e, z, 1, P, 2), { tone: "hi", crease: "lo" }));
    out.push(L(flap(e, z + 1), { tone: "lo" }));
  }
  return out.join("");
}
function hook(lit = false) {
  const y = OUTS[2].y;
  const block = { x: OUT_X - 9, y: y - 7, w: 18, d: 14, r: 2 };
  const plug = { x: OUT_X - 3, y: y - 3.6, w: 6, d: 7.2, r: 1.4 };
  if (lit) return S(k.slabOf(plug, 8, 5, P, 3, 0.4), { tone: "hi", lit: true, crease: "none" });
  const out = [S(k.slabOf(block, 0, 8, P, 3, 0.6), { tone: "mid" })];
  out.push(D(k.corners(block, 2).map(([x, yy]) => at([x, yy, 8])), { size: 0.42 }));
  out.push(S(k.slabOf(plug, 8, 5, P, 3, 0.4), { tone: "hi", crease: "lo" }));
  out.push(S(k.cylinder(OUT_X, y, 1.6, 13, 6, P, 14), { tone: "mid", crease: "none" }));
  return out.join("");
}

const flowX = (x0, x1, y, z = PIPE_Z) => L(k.lineOnTop([x0, y], [x1, y], z + 2.4, P), { tone: "lit", flow: true });

const STOPS = [
  { value: 64200, fire: false, sent: false, readout: "Daily check: 7-day revenue 64,200" },
  { value: 55800, fire: false, sent: false, readout: "Next day: 55,800, still above 50,000" },
  { value: 48900, fire: true, sent: false, readout: "48,900: below 50,000, the alert fires" },
  { value: 48900, fire: true, sent: true, readout: "Sent in-app, by email and to a webhook" },
];
const STRIKE = 3;

export function build() {
  const first = STOPS[0];
  const OUT_Z = 8;
  const items = [
    { key: depth(DRUM.x, DRUM.y), svg: drum() },
    { key: depth(-90, DRUM.y) + 0.1, svg: barX(P, DRUM.x + DRUM.r - 1, G[0] - PILLAR_R + 1, DRUM.y, PIPE_Z, 4.4, 8) },
    { key: depth(...G), svg: gauge() + `<path data-part="needle" class="iso-line" data-tone="lit" d="${needleAt(first.value)}" style="stroke-width:1.3"/>` + D([at([G[0], G[1], FACE + 0.5])], { size: 1, tone: "hi" }) },
    { key: depth(G[0] + 30, G[1]) + 0.1, svg: barX(P, G[0] + PILLAR_R - 1, RELAY.x + 2, G[1], PIPE_Z, 4.4, 8) + part("flow-fire", flowX(G[0] + PILLAR_R + 2, RELAY.x - 1, G[1]), first.fire) },
    { key: depth(TIMER.x + TIMER.w / 2, TIMER.y + TIMER.d / 2), svg: timer() },
    { key: depth(RELAY.x + RELAY.w / 2, RELAY.y + RELAY.d / 2), svg: relay() },
    { key: depth(...BELL), svg: bell() + part("lit-bell", bell(true), first.fire) },
    { key: depth(SOL.x + SOL.w / 2, SOL.y + SOL.d / 2), svg: solenoid() + `<g data-part="plunger" style="transition-duration:.25s" transform="${move([0, first.fire ? -STRIKE : 0, 0])}">${plunger()}</g>` },
    { key: depth(60, -9) + 0.1, svg: barX(P, RELAY.x + RELAY.w - 2, SOL.x + 1, -9, OUT_Z, 4, 7) + part("flow-bell", flowX(RELAY.x + RELAY.w + 1, SOL.x - 1, -9, OUT_Z), first.fire) },
    ...OUTS.map((o) => ({
      key: depth(78, o.y) + 0.1,
      svg: barX(P, RELAY.x + RELAY.w - 2, OUT_X - (o.key === "inapp" ? 7 : o.key === "email" ? 11 : 8), o.y, OUT_Z, 4, 7) + part(`flow-${o.key}`, flowX(RELAY.x + RELAY.w + 1, OUT_X - 13, o.y, OUT_Z), first.sent),
    })),
    { key: depth(OUT_X, OUTS[0].y), svg: inapp() + part("lit-inapp", inapp(true), first.sent) },
    { key: depth(OUT_X, OUTS[1].y), svg: email() + part("lit-email", email(true), first.sent) },
    { key: depth(OUT_X, OUTS[2].y), svg: hook() + part("lit-hook", hook(true), first.sent) },
  ].sort((a, b) => a.key - b.key);

  const body = [
    basePlate(P, PLATE, PLATE_H),
    ruler(P, { x: PLATE.x + 56, y: PLATE.y + PLATE.d - 10, w: 120, d: 6, r: 1 }),
    labelPlate(P, { x: -20, y: 26, w: 30, d: 14, r: 1.5 }),
    ...items.map((i) => i.svg),
  ];
  const svg = k.figureSvg({
    width: WIDTH,
    height: HEIGHT,
    label:
      "An alert as a bench instrument. A dataset drum feeds a dial gauge that reads revenue over the last 7 days, from 0 to 100k, with a set pin at 50k. A timer at the front reads it daily. While the needle stays above the pin nothing happens; when it drops below, a relay strikes a bell and the alert goes out on three channels at the right: in-app, email and a webhook.",
    body,
  });
  const steps = STOPS.map((stop) => ({
    readout: stop.readout,
    parts: {
      needle: { d: needleAt(stop.value) },
      "flow-fire": { opacity: stop.fire ? "1" : "0" },
      "flow-bell": { opacity: stop.fire && !stop.sent ? "1" : "0" },
      "lit-bell": { opacity: stop.fire ? "1" : "0" },
      plunger: { transform: move([0, stop.fire && !stop.sent ? -STRIKE : 0, 0]) },
      ...Object.fromEntries(OUTS.flatMap((o) => [[`flow-${o.key}`, { opacity: stop.sent ? "1" : "0" }], [`lit-${o.key}`, { opacity: stop.sent ? "1" : "0" }]])),
    },
  }));
  return { svg, steps };
}
