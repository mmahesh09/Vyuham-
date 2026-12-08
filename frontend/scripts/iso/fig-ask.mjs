// Fig · Ask in plain English.
// A question machine on a bench. A question card stands in the reader slot on top; three windows on the
// machine's front show how the question was read (metric, group, period); one query runs on the table drum at
// the back; the bars rise on the display at the right, the answer is printed across its top, and a check lamp
// lights once the bars add up to the total. Shares match the product's own example (Direct 41% of revenue).
import { k, drawWith, basePlate, ruler, labelPlate, barX } from "./common.mjs";

export const WIDTH = 660;
export const HEIGHT = 420;

const PLATE = { x: -152, y: -52, w: 272, d: 104, r: 8 };
const PLATE_H = 10;
const DRUM = { x: -124, y: -26, r: 13, h: 34 };
const MACH = { x: -70, y: -40, w: 108, d: 70, r: 4 };
const MACH_H = 30;
const FRONT = MACH.y + MACH.d; // the front face, y = 30
const PIPE_Z = 14;
const PANEL = { x: 92, y: -32, w: 4, d: 64 };
const PANEL_Z = [16, 66];
const FACE_X = PANEL.x + PANEL.w + 0.2;
const BAR_BASE = 21;
const BAR_MAX = 30;
const SHARES = [
  { name: "Direct", share: 41 },
  { name: "Ads", share: 24 },
  { name: "Email", share: 18 },
  { name: "Search", share: 11 },
  { name: "Other", share: 6 },
];
const BAR_Y = SHARES.map((_, i) => PANEL.y + PANEL.d - 12 - i * 10);
const WINDOWS = [
  { label: "METRIC", text: "REVENUE", x: -64, w: 28 },
  { label: "GROUP BY", text: "CHANNEL", x: -32, w: 28 },
  { label: "PERIOD", text: "LAST MONTH", x: 0, w: 32 },
];
const WIN_Z = [7, 17];
const KNOB_Y = FRONT - 8;
const SLOT = { x: -56, y: -30, w: 6, d: 30, r: 1.5 };
const CARD = { x: -54.2, y: -27, w: 1.4, d: 24 };
const CARD_Z = [MACH_H + 2, MACH_H + 22];
const LAMP = [26, -26];
const COUNTER = { x: 4, y: -34, w: 26, d: 12, r: 1.5 };

const P = k.fitProjection(
  [...k.boxCorners(PLATE, -PLATE_H - 5, 0), [PANEL.x, PANEL.y, PANEL_Z[1] + 4], [CARD.x, CARD.y, CARD_Z[1] + 2]],
  WIDTH,
  HEIGHT,
  { pad: 24, azimuth: 40 },
);
const { at, S, L, D, halo, move } = drawWith(P);
const depth = (x, y, z = 0) => k.depthOf([x, y, z], P);

/** A closed quad on the front face (y = fy) between two x and two z. */
const frontQuad = (x0, x1, z0, z1, fy = FRONT) => k.pathOf(k.pointsAt([[x0, fy, z0], [x1, fy, z0], [x1, fy, z1], [x0, fy, z1]], P), true);
const frontText = (x, z, text, opts) => k.faceTextSvg(k.sideMatrix([x, FRONT + 0.1], z, P, "left"), text, opts);
const part = (name, svg, on) => `<g data-part="${name}" style="opacity:${on ? 1 : 0}">${svg}</g>`;

/** The table the question is asked of: a drum with banded sides and a capped top. */
function drum(lit = false) {
  const { x, y, r, h } = DRUM;
  if (lit) {
    return [S(k.cylinder(x, y, r, 3, h - 3, P, 48), { tone: "hi", lit: true, crease: "none" }), L([13, 23].map((z) => k.sideArc(x, y, r, z, P, 32)).join(""), { tone: "lit" })].join("");
  }
  const out = [halo({ x: x - r, y: y - r, w: 2 * r, d: 2 * r, r }, 0, 0.1, 2)];
  out.push(S(k.cylinder(x, y, r + 2.4, 0, 3, P, 44, 0.5), { tone: "mid" }));
  out.push(S(k.cylinder(x, y, r, 3, h - 3, P, 48), { tone: "hi", crease: "none" }));
  out.push(L([13, 23].map((z) => k.sideArc(x, y, r, z, P, 32)).join(""), { tone: "lo" }));
  out.push(S(k.cylinder(x, y, r + 0.8, h, 2, P, 48, 0.5), { tone: "mid" }));
  out.push(L(k.ring(x, y, r - 3.4, h + 2, P, 40), { tone: "faint" }));
  out.push(S(k.cylinder(x, y, 3, h + 2, 2, P, 18), { tone: "mid" }));
  out.push(D(k.corners({ x: x - 7, y: y - 7, w: 14, d: 14 }).map(([px, py]) => at([px, py, h + 2])), { size: 0.4, tone: "lo" }));
  return out.join("");
}

/** The machine body: a plinth, a bevelled case with a seam, vents, corner screws, and the three windows. */
function machine() {
  const out = [halo(MACH, 0, MACH_H)];
  out.push(S(k.slabOf(MACH, 0, 4, P, 6, 0.6), { tone: "mid" }));
  const body = k.insetPlan(MACH, 2);
  out.push(S(k.slabOf(body, 4, MACH_H - 4, P, 6, 1.2), { tone: "mid" }));
  out.push(L(k.sideSeam(body, 22, P, 6), { tone: "faint" }));
  out.push(L(k.planOutline(k.insetPlan(MACH, 6), MACH_H, P, 6), { tone: "lo" }));
  out.push(D(k.corners(MACH, 5).map(([x, y]) => at([x, y, MACH_H])), { size: 0.5 }));
  // Vents on the top, back right: closed slots.
  const vents = [];
  for (let x = MACH.x + 46; x <= MACH.x + 70; x += 4) vents.push(k.pathOf(k.pointsAt([[x, MACH.y + 6, MACH_H], [x + 1.6, MACH.y + 6, MACH_H], [x + 1.6, MACH.y + 20, MACH_H], [x, MACH.y + 20, MACH_H]], P), true));
  out.push(L(vents.join(""), { tone: "lo" }));
  // The front windows: a dark recess, its frame, a small engraved label above.
  for (const w of WINDOWS) {
    out.push(`<path class="iso-shade" data-shade="0" d="${frontQuad(w.x, w.x + w.w, WIN_Z[0], WIN_Z[1], FRONT + 0.05)}"/>`);
    out.push(L(frontQuad(w.x - 1, w.x + w.w + 1, WIN_Z[0] - 1, WIN_Z[1] + 1, FRONT + 0.1), { tone: "lo" }));
    out.push(frontText(w.x, WIN_Z[1] + 3.2, w.label, { size: 2.3, tone: "lo" }));
    out.push(frontText(w.x + 2, WIN_Z[0] + 3.4, "–".repeat(4), { size: 3.4, tone: "faint" }));
  }
  return out.join("");
}

/** What each window shows once the question is read. */
const windowTexts = () => WINDOWS.map((w) => frontText(w.x + 2, WIN_Z[0] + 3.4, w.text, { size: 3.4, tone: "lit" })).join("");

/** A knurled knob under each window on the top, front edge; its pointer turns when the window fills. */
function knob(x) {
  return [
    S(k.cylinder(x, KNOB_Y, 5.6, MACH_H, 1.4, P, 32, 0.4), { tone: "mid" }),
    S(k.cylinder(x, KNOB_Y, 4.4, MACH_H + 1.4, 5, P, 32, 0.5), { tone: "hi", crease: "lo" }),
    L(k.knurl(x, KNOB_Y, 4.4, MACH_H + 1.4, MACH_H + 6.4, 26, P), { tone: "lo" }),
  ].join("");
}
const pointerAt = (x, angle) =>
  k.lineOnTop([x, KNOB_Y], [x + Math.sin(angle) * 3.6, KNOB_Y - Math.cos(angle) * 3.6], MACH_H + 6.5, P);
const KNOB_X = WINDOWS.map((w) => w.x + w.w / 2);
const KNOB_REST = Math.PI * 0.75;
const KNOB_SET = [-Math.PI * 0.2, Math.PI * 0.15, Math.PI * 0.45];

/** The card reader: a raised housing with a slot, and the question card standing in it. */
function reader() {
  const out = [S(k.slabOf(SLOT, MACH_H, 2, P, 3, 0.4), { tone: "mid" })];
  out.push(S(k.slabOf({ x: SLOT.x + 2, y: SLOT.y + 2, w: SLOT.w - 4, d: SLOT.d - 4, r: 0.6 }, MACH_H + 2, 0.2, P, 2), { tone: "lo", crease: "none" }));
  out.push(D([at([SLOT.x + SLOT.w / 2, SLOT.y + 1, MACH_H + 2]), at([SLOT.x + SLOT.w / 2, SLOT.y + SLOT.d - 1, MACH_H + 2])], { size: 0.4 }));
  return out.join("");
}
function card(lit = false) {
  const out = [S(k.slabOf({ ...CARD, r: 0.4 }, CARD_Z[0], CARD_Z[1] - CARD_Z[0], P, 2), lit ? { tone: "hi", lit: true, crease: "none" } : { tone: "hi", crease: "lo" })];
  // The printed question: three rule lines on the card's +x face.
  const fx = CARD.x + CARD.w + 0.1;
  [0.72, 0.56, 0.4].forEach((share, i) => {
    const z = CARD_Z[0] + (CARD_Z[1] - CARD_Z[0]) * share;
    const to = CARD.y + CARD.d - 3 - (i === 2 ? 8 : i * 3);
    out.push(L(k.segment([fx, CARD.y + 3, z], [fx, to, z], P), { tone: lit ? "lit" : "lo", free: true }));
  });
  return out.join("");
}

/** The check lamp and the total counter on the top, back right. */
function lamp(on) {
  const [x, y] = LAMP;
  if (on) return S(k.cylinder(x, y, 3.2, MACH_H + 1.4, 3, P, 24), { tone: "hi", lit: true, crease: "none" });
  return [S(k.cylinder(x, y, 5, MACH_H, 1.4, P, 28, 0.4), { tone: "mid" }), S(k.cylinder(x, y, 3.2, MACH_H + 1.4, 3, P, 24), { tone: "lo", crease: "none" })].join("");
}
function counter() {
  const out = [S(k.slabOf(COUNTER, MACH_H, 3, P, 3, 0.5), { tone: "mid" })];
  const win = k.insetPlan(COUNTER, 2);
  out.push(`<path class="iso-shade" data-shade="0" d="${k.planOutline(win, MACH_H + 3.05, P, 3)}"/>`);
  out.push(L(k.planOutline(win, MACH_H + 3.1, P, 3), { tone: "lo" }));
  return out.join("");
}
const counterText = (text, tone) => k.faceTextSvg(k.topMatrix([COUNTER.x + 3.4, COUNTER.y + COUNTER.d / 2 + 1.6], MACH_H + 3.1, P, "x"), text, { size: 3.6, tone });

/** The display: a disc foot, a post, and a panel facing +x with five bars. */
function display() {
  const cx = PANEL.x + 2;
  const out = [halo({ x: cx - 12, y: -12, w: 24, d: 24, r: 12 }, 0, 0.1, 2)];
  out.push(S(k.cylinder(cx, 0, 11, 0, 3, P, 40, 0.6), { tone: "mid" }));
  out.push(S(k.cylinder(cx, 0, 2.6, 3, PANEL_Z[0] - 3, P, 18), { tone: "mid", crease: "none" }));
  out.push(S(k.slabOf({ ...PANEL, r: 1 }, PANEL_Z[0], PANEL_Z[1] - PANEL_Z[0], P, 2, 0.5), { tone: "mid" }));
  // The face: a bezel line, the baseline, and the bar tracks.
  out.push(L(k.pathOf(k.pointsAt([[FACE_X, PANEL.y + 3, PANEL_Z[0] + 2.5], [FACE_X, PANEL.y + PANEL.d - 3, PANEL_Z[0] + 2.5], [FACE_X, PANEL.y + PANEL.d - 3, PANEL_Z[1] - 2.5], [FACE_X, PANEL.y + 3, PANEL_Z[1] - 2.5]], P), true), { tone: "lo" }));
  out.push(L(k.segment([FACE_X, PANEL.y + 6, BAR_BASE - 1], [FACE_X, PANEL.y + PANEL.d - 6, BAR_BASE - 1], P), { tone: "mid" }));
  out.push(L(BAR_Y.map((y) => k.segment([FACE_X, y, BAR_BASE], [FACE_X, y, BAR_BASE + BAR_MAX], P)).join(""), { tone: "faint" }));
  out.push(D([at([FACE_X, PANEL.y + 3, PANEL_Z[1] - 2.5]), at([FACE_X, PANEL.y + PANEL.d - 3, PANEL_Z[1] - 2.5])], { size: 0.4 }));
  return out.join("");
}
const barD = (i, grown) => k.segment([FACE_X, BAR_Y[i], BAR_BASE], [FACE_X, BAR_Y[i], BAR_BASE + (grown ? (SHARES[i].share / SHARES[0].share) * BAR_MAX : 0.4)], P);
const headline = () => k.faceTextSvg(k.sideMatrix([FACE_X, PANEL.y + PANEL.d - 5], PANEL_Z[1] - 6.5, P, "right"), "DIRECT LEADS · 41%", { size: 3.2, tone: "lit" });

const flowX = (x0, x1, y) => L(k.lineOnTop([x0, y], [x1, y], PIPE_Z + 2.4, P), { tone: "lit", flow: true });

const STOPS = [
  { card: true, read: false, query: false, bars: false, check: false, readout: "Question: revenue by channel, last month" },
  { card: false, read: true, query: false, bars: false, check: false, readout: "Read as a metric, a group and a period" },
  { card: false, read: true, query: true, bars: false, check: false, readout: "One query runs on your orders table" },
  { card: false, read: true, query: true, bars: true, check: false, readout: "Answer: Direct leads with 41%" },
  { card: false, read: true, query: false, bars: true, check: true, readout: "Checked: the bars add up to the total" },
];

export function build() {
  const first = STOPS[0];
  const items = [
    { key: depth(DRUM.x, DRUM.y), svg: drum() + part("lit-drum", drum(true), first.query) },
    { key: depth(-90, DRUM.y) + 0.1, svg: barX(P, DRUM.x + DRUM.r - 1, MACH.x + 2, DRUM.y, PIPE_Z, 4.4, 8) + part("flow-in", flowX(DRUM.x + DRUM.r + 2, MACH.x - 1, DRUM.y), first.query) },
    { key: depth(MACH.x + MACH.w / 2, MACH.y + MACH.d / 2), svg: machine() + part("windows", windowTexts(), first.read) },
    { key: depth(65, 0) + 40, svg: barX(P, MACH.x + MACH.w - 2, PANEL.x + 1, 0, PIPE_Z, 4.4, 8) + part("flow-out", flowX(MACH.x + MACH.w + 1, PANEL.x - 2, 0), first.bars) },
    { key: depth(PANEL.x, 0) + 41, svg: display() + SHARES.map((_, i) => `<path data-part="bar-${i}" class="iso-line" data-tone="${i === 0 ? "lit" : "hi"}" d="${barD(i, first.bars)}" style="stroke-width:3.2;stroke-linecap:butt"/>`).join("") + part("headline", headline(), first.bars) },
  ].sort((a, b) => a.key - b.key);

  // Things on the machine's top, back to front.
  const top = [
    { key: depth(SLOT.x, SLOT.y), svg: reader() + card() + part("lit-card", card(true), first.card) },
    { key: depth(COUNTER.x, COUNTER.y), svg: counter() + part("count-idle", counterText("–– %", "faint"), !first.check) + part("count-done", counterText("100%", "lit"), first.check) },
    { key: depth(...LAMP), svg: lamp(false) + part("lamp", lamp(true), first.check) },
    ...KNOB_X.map((x, i) => ({
      key: depth(x, KNOB_Y),
      svg: knob(x) + `<path data-part="ptr-${i}" class="iso-line" data-tone="lit" d="${pointerAt(x, first.read ? KNOB_SET[i] : KNOB_REST)}" style="stroke-width:1"/>` + D([at([x, KNOB_Y, MACH_H + 6.5])], { size: 0.6, tone: "hi" }),
    })),
  ].sort((a, b) => a.key - b.key);

  const machineAt = items.findIndex((i) => i.svg.includes('data-part="windows"'));
  items.splice(machineAt + 1, 0, ...top);

  const body = [
    basePlate(P, PLATE, PLATE_H),
    ruler(P, { x: PLATE.x + 20, y: PLATE.y + PLATE.d - 10, w: 120, d: 6, r: 1 }),
    labelPlate(P, { x: PLATE.x + 12, y: 6, w: 40, d: 15, r: 1.5 }),
    ...items.map((i) => i.svg),
  ];
  const svg = k.figureSvg({
    width: WIDTH,
    height: HEIGHT,
    label:
      "A question machine on a bench. A card with the question, revenue by channel last month, stands in the reader on top. Three windows on the front show how it was read: the metric is revenue, the group is channel, the period is last month. One query runs on the orders table at the back, and a display at the right raises five bars, Direct the tallest at 41 percent, with the answer printed across its top. A lamp lights when the bars add up to the total.",
    body,
  });
  const steps = STOPS.map((stop) => ({
    readout: stop.readout,
    parts: {
      "lit-card": { opacity: stop.card ? "1" : "0" },
      windows: { opacity: stop.read ? "1" : "0" },
      ...Object.fromEntries(KNOB_X.map((x, i) => [`ptr-${i}`, { d: pointerAt(x, stop.read ? KNOB_SET[i] : KNOB_REST) }])),
      "lit-drum": { opacity: stop.query ? "1" : "0" },
      "flow-in": { opacity: stop.query ? "1" : "0" },
      "flow-out": { opacity: stop.bars ? "1" : "0" },
      ...Object.fromEntries(SHARES.map((_, i) => [`bar-${i}`, { d: barD(i, stop.bars) }])),
      headline: { opacity: stop.bars ? "1" : "0" },
      lamp: { opacity: stop.check ? "1" : "0" },
      "count-idle": { opacity: stop.check ? "0" : "1" },
      "count-done": { opacity: stop.check ? "1" : "0" },
    },
  }));
  return { svg, steps };
}

