import { test } from "node:test";
import assert from "node:assert/strict";
import { scorecard, position, simulate, previewPath, popcount, lastMark, ALL_PINS, hashSeed } from "../public/bowl/lane.js";

test("perfect game is 300, all spares with 9s is 190, gutter game is 0", () => {
  assert.equal(scorecard(Array(12).fill(10)).final, 300);
  assert.equal(scorecard([...Array(10).fill([9, 1]).flat(), 9]).final, 190);
  assert.equal(scorecard(Array(20).fill(0)).final, 0);
});
test("running totals and marks", () => {
  const sc = scorecard([7, 3, 10, 8, 1]);
  assert.deepEqual(sc.frames.slice(0, 3).map((f) => f.total), [20, 39, 48]);
  assert.deepEqual(sc.frames[0].marks, ["7", "/"]); assert.deepEqual(sc.frames[1].marks, ["X"]);
  assert.equal(scorecard([10, 10]).total, 30); // live total counts pins down so far
  assert.equal(lastMark([7, 3]), "/"); assert.equal(lastMark([10]), "X"); assert.equal(lastMark([]), "·");
});
test("tenth frame: strike or spare earns the bonus balls", () => {
  const nine = Array(18).fill(0);
  assert.deepEqual(position([...nine, 3, 4]), { frame: 9, ball: 2, fresh: false, done: true });
  assert.equal(position([...nine, 3, 7]).done, false); assert.equal(position([...nine, 3, 7]).fresh, true);
  assert.equal(position([...nine, 10, 10]).fresh, true); assert.equal(position([...nine, 10, 4]).fresh, false);
  assert.equal(position([...nine, 10, 4, 5]).done, true);
  assert.deepEqual(scorecard([...nine, 10, 10, 10]).frames[9].marks, ["X", "X", "X"]);
  assert.deepEqual(scorecard([...nine, 10, 4, 6]).frames[9].marks, ["X", "4", "/"]);
});
test("simulate is deterministic for a seed and only knocks standing pins", () => {
  const a = simulate({ aim: 0.3, speed: 0.6, spin: -0.5, seed: 42 }), b = simulate({ aim: 0.3, speed: 0.6, spin: -0.5, seed: 42 });
  assert.deepEqual(a, b);
  const c = simulate({ aim: 0, speed: 0.6, spin: 0, standing: 0b1000000000, seed: 3 });
  assert.equal(c.knocked & ~0b1000000000, 0);
  const g = simulate({ aim: -1, speed: 0.6, spin: -1, seed: 1 }); assert.equal(g.gutter, true); assert.equal(g.knocked, 0);
});
test("good balls strike sometimes, bad ones don't, and a roll message stays small", () => {
  let st = 0, pins = 0; for (let k = 0; k < 40; k++) { const r = simulate({ aim: 0.1, speed: 0.6, spin: 0, seed: hashSeed("t", k) }); const n = popcount(r.knocked); pins += n; if (n === 10) st++; }
  assert.ok(st >= 8 && st <= 38, `strikes ${st}/40`); assert.ok(pins / 40 > 8, `avg ${pins / 40}`);
  const r = simulate({ aim: 0.1, speed: 0.6, spin: 0, seed: 9 }); assert.ok(JSON.stringify(r).length < 12000);
  assert.ok(previewPath({ aim: 0, speed: 0.5, spin: 0 }).pts.length > 20);
  assert.equal(ALL_PINS, 1023);
});
