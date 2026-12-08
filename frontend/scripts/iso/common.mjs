// Shared helpers for the homepage's isometric figures (built with the anatomy kit).
import * as k from "./kit/iso-kit.mjs";

export { k };

/** Drawing shorthands bound to one projection. */
export function drawWith(P) {
  const at = (point) => k.iso(point, P);
  return {
    at,
    S: (paths, style) => k.solidSvg(paths, style),
    L: (d, style) => k.lineSvg(d, style),
    D: (points, style) => k.dotsSvg(points, style),
    halo: (plan, z, h, blur = 0) =>
      `<path class="iso-halo" d="${k.haloOf(plan, z, h, P)}"${blur ? ` style="filter:blur(${blur}px)"` : ""}/>`,
    depth: (x, y, z = 0) => k.depthOf([x, y, z], P),
    move: (offset) => k.translateAlong(P, offset),
  };
}

/** A base plate on four feet: halo, feet, slab, inset groove, corner screws. */
export function basePlate(P, plan, h, footH = 5) {
  const { S, L, D, at, halo } = drawWith(P);
  const out = [halo(plan, -h - footH, h)];
  const feet = [...k.corners(plan, 20)].sort((a, b) => k.depthOf([...a, 0], P) - k.depthOf([...b, 0], P));
  for (const [x, y] of feet) {
    out.push(S(k.cylinder(x, y, 6.4, -h - footH, 1.4, P, 24), { tone: "lo" }));
    out.push(S(k.cylinder(x, y, 5, -h - footH + 1.4, footH - 1.4, P, 24), { tone: "mid" }));
  }
  out.push(S(k.slabOf(plan, -h, h, P, 8, 1.4), { tone: "mid" }));
  out.push(L(k.planOutline(k.insetPlan(plan, 5), 0, P), { tone: "lo" }));
  const screws = k.corners(plan, 10);
  out.push(L(screws.map(([x, y]) => k.ring(x, y, 2, 0, P, 16)).join(""), { tone: "lo" }));
  out.push(D(screws.map(([x, y]) => at([x, y, 0])), { size: 0.5 }));
  return out.join("");
}

/** A ruler strip with ticks on a top face. */
export function ruler(P, strip, z = 0) {
  const { S, L, D, at } = drawWith(P);
  const out = [S(k.slabOf(strip, z, 0.6, P, 3), { tone: "lo", crease: "none" })];
  const ticks = k.topTicks(strip.x + 4, strip.x + strip.w - 4, 4, 5, strip.y + 0.8, z + 0.6, [2, 3.4], P);
  out.push(L(ticks.minor, { tone: "lo" }), L(ticks.major, { tone: "mid" }));
  out.push(D([at([strip.x + 2, strip.y + strip.d / 2, z + 0.6]), at([strip.x + strip.w - 2, strip.y + strip.d / 2, z + 0.6])], { size: 0.42 }));
  return out.join("");
}

/** A label plate: a thin slab with three engraved rule lines (printed text, so their ends are free). */
export function labelPlate(P, plan, z = 0) {
  const { S, L, D, at } = drawWith(P);
  const out = [S(k.slabOf(plan, z, 0.8, P, 3, 0.3), { tone: "mid", crease: "none" })];
  const top = z + 0.8;
  [0.3, 0.5, 0.7].forEach((share, i) => {
    const y = plan.y + plan.d * share;
    const to = plan.x + plan.w - 4 - (i === 2 ? plan.w * 0.3 : 0);
    out.push(L(k.lineOnTop([plan.x + 4, y], [to, y], top, P), { tone: i === 0 ? "mid" : "lo", free: true }));
  });
  out.push(D([at([plan.x + 1.6, plan.y + plan.d / 2, top]), at([plan.x + plan.w - 1.6, plan.y + plan.d / 2, top])], { size: 0.4 }));
  return out.join("");
}

/** A rectangular bar pipe along x between two x values, with a collar at each end. */
export function barX(P, x0, x1, y, z, size = 4, collar = 7) {
  const { S, D, at } = drawWith(P);
  const half = size / 2;
  const out = [S(k.slabOf({ x: x0, y: y - half, w: x1 - x0, d: size, r: 1 }, z - half, size, P, 3, 0.3), { tone: "mid" })];
  for (const x of [x0, x1 - 3]) {
    out.push(S(k.slabOf({ x, y: y - collar / 2, w: 3, d: collar, r: 1 }, z - collar / 2, collar, P, 3, 0.3), { tone: "mid" }));
    out.push(D([at([x + 1.5, y + collar / 2, z + collar / 2 - 1.4])], { size: 0.4 }));
  }
  return out.join("");
}

export const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

/** A handwheel valve standing on a pipe at (x, y): a bonnet, a stem and a spoked wheel. */
export function handwheel(P, x, y, z, wheelR = 5.4) {
  const { S, L, D, at } = drawWith(P);
  const out = [S(k.cylinder(x, y, 3.2, z, 3, P, 20, 0.4), { tone: "mid" })];
  out.push(S(k.cylinder(x, y, 1, z + 3, 6, P, 12), { tone: "mid", crease: "none" }));
  const top = z + 9;
  out.push(S(k.cylinder(x, y, wheelR, top, 1.4, P, 40, 0.4), { tone: "hi", crease: "lo" }));
  out.push(`<path class="iso-shade" data-shade="0" d="${k.ring(x, y, wheelR - 1.4, top + 1.42, P, 32)}"/>`);
  const spokes = [0, 1, 2, 3].map((i) => {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    return k.lineOnTop([x + Math.cos(a) * 1.2, y + Math.sin(a) * 1.2], [x + Math.cos(a) * (wheelR - 1.4), y + Math.sin(a) * (wheelR - 1.4)], top + 1.42, P);
  });
  out.push(L(k.ring(x, y, wheelR - 1.4, top + 1.42, P, 32), { tone: "lo" }), L(spokes.join(""), { tone: "mid" }));
  out.push(D([at([x, y, top + 1.5])], { size: 0.7, tone: "hi" }));
  return out.join("");
}
