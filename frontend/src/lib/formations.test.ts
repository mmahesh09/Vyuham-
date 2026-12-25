import assert from "node:assert/strict";
import { test } from "node:test";

import { DOTS, SCENES, formation } from "./formations.ts";

const STAGES = [
  { x: 740, y: 160, w: 560, h: 560 }, // desktop
  { x: 24, y: 88, w: 312, h: 260 }, // phone
];

test("every scene places every dot and label inside its stage", () => {
  for (const s of STAGES) {
    for (let scene = 0; scene < SCENES; scene++) {
      for (const approved of [false, true]) {
        const { dots, labels } = formation(scene, s, approved);
        assert.equal(dots.length, DOTS, `scene ${scene}`);
        for (const p of [...dots, ...labels]) {
          assert.ok(p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y <= s.y + s.h, `scene ${scene}: ${JSON.stringify(p)}`);
        }
      }
    }
  }
});

test("the same stage gives the same dots", () => {
  for (let scene = 0; scene < SCENES; scene++) assert.deepEqual(formation(scene, STAGES[0]), formation(scene, STAGES[0]));
});

test("approving the draft moves only the waiting rows", () => {
  const before = formation(4, STAGES[0]).dots;
  const after = formation(4, STAGES[0], true).dots;
  const moved = before.filter((d, i) => d.x !== after[i].x || d.y !== after[i].y);
  assert.equal(moved.length, 400);
});
