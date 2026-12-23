import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FILTERS, faceOf } from "../public/src/filters.js";

test("every filter has a name, a picture and something to do", () => {
  assert.equal(new Set(FILTERS.map((f) => f.id)).size, FILTERS.length);
  for (const f of FILTERS) {
    assert.ok(f.name && f.group, f.id);
    assert.ok(f.draw || f.warp || f.scene || f.look > 0, `${f.id} does nothing`);
  }
  // filters.webp: 112px squares, ten to a row (scripts/filter-pictures.py)
  assert.equal(readFileSync(new URL("../public/filters.webp", import.meta.url)).readUInt16LE(28) / 112, Math.ceil(FILTERS.length / 10));
});

test("faceOf measures a face, however wide the picture is", () => {
  const marks = Array.from({ length: 468 }, () => ({ x: .5, y: .5, z: 0 }));
  Object.assign(marks[234], { x: .4 }); Object.assign(marks[454], { x: .6 });
  Object.assign(marks[10], { y: .3 }); Object.assign(marks[152], { y: .8 });
  assert.equal(Math.round(faceOf(marks, 640, 480).size), 128);
  assert.equal(faceOf(marks, 640, 480).open, 0);
  Object.assign(marks[14], { y: .6 });
  assert.ok(faceOf(marks, 640, 480).open > .5);
  for (const f of FILTERS) for (const w of f.warp?.(faceOf(marks, 640, 480), 1) || []) assert.ok(w.length === 5 && w.every(Number.isFinite), f.id);
});
