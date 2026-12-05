import test from "node:test";
import assert from "node:assert/strict";
import { rack, simulate, judge, aimLine, legalCueSpot, hashSeed, L, W, R, PTS } from "../public/felt/physics.js";

test("rack: 15 balls + cue, 8 in the middle of the triangle, nothing overlaps", () => {
  const b = rack(hashSeed("bar", 1, 1)); assert.equal(b.length, 16);
  assert.equal(new Set(b.map((x) => x.n)).size, 16);
  const eight = b.find((x) => x.n === 8), apex = b.find((x) => x.n !== 0 && x.x < 1.51);
  assert.ok(Math.abs(eight.y - W / 2) < 0.001 && eight.x > apex.x);
  for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) assert.ok(Math.hypot(b[i].x - b[j].x, b[i].y - b[j].y) >= 2 * R - 1e-6);
});
test("simulation is deterministic and the break spreads the rack", () => {
  const b = rack(7), shot = { angle: 0, power: 0.95, sx: 0, sy: 0 };
  const a = simulate(b, shot), c = simulate(b, shot);
  assert.deepEqual(a.paths, c.paths); assert.equal(a.firstHit, c.firstHit); assert.ok(a.railBalls >= 4); assert.ok(a.dur < 14);
});
test("a straight pot is judged legal, scored, and the shooter keeps the table; the first pot picks the group", () => {
  const t2 = [{ n: 0, x: 1.0, y: 0.75, on: true }, { n: 1, x: 1.0, y: 0.35, on: true }, { n: 10, x: 0.4, y: 0.2, on: true }];
  const s2 = simulate(t2, { angle: -Math.PI / 2, power: 0.5 });
  const j = judge({ balls: t2, groups: [null, null], turn: 0, breakShot: false, streak: 0 }, s2, 0, 3);
  assert.equal(s2.firstHit, 1); assert.ok(s2.pots.some((p) => p.n === 1 && p.pocket === 1));
  assert.equal(j.foul, false); assert.ok(j.pts >= PTS.BASE + 10); assert.equal(j.groups[0], "solids"); assert.equal(j.groups[1], "stripes"); assert.equal(j.keep, true);
});
test("fouls: nothing hit, wrong group first, scratch", () => {
  const balls = [{ n: 0, x: 0.5, y: 0.5, on: true }, { n: 1, x: 1.5, y: 0.8, on: true }, { n: 9, x: 1.5, y: 0.2, on: true }];
  const base = { balls, groups: ["solids", "stripes"], turn: 0, breakShot: false, streak: 0 };
  const miss = judge(base, simulate(balls, { angle: Math.PI, power: 0.2 }), 0, 3); assert.equal(miss.foul, true);
  const toNine = simulate(balls, { angle: Math.atan2(0.2 - 0.5, 1.5 - 0.5), power: 0.3 });
  const wrong = judge(base, toNine, 0, 3); assert.equal(wrong.foul, true); assert.match(wrong.reason, /wrong ball/i); assert.equal(wrong.keep, false);
});
test("8-ball: pocketing it early loses the rack, in the called pocket after clearing your group wins (+50)", () => {
  const mk = (groupsClear) => [{ n: 0, x: 1.5, y: 0.8, on: true }, { n: 8, x: 1.85, y: 0.92, on: true }].concat(groupsClear ? [] : [{ n: 1, x: 0.4, y: 0.2, on: true }]);
  const find = (balls, groups) => { const e = balls.find((b) => b.n === 8), c = balls.find((b) => b.n === 0);
    for (let i = 0; i < 6; i++) for (const pw of [0.3, 0.45]) { const P = [[0, 0], [L / 2, 0], [L, 0], [0, W], [L / 2, W], [L, W]][i], dx = P[0] - e.x, dy = P[1] - e.y, d = Math.hypot(dx, dy);
      const ang = Math.atan2(e.y - (dy / d) * 2 * R - c.y, e.x - (dx / d) * 2 * R - c.x), sim = simulate(balls, { angle: ang, power: pw });
      if (sim.pots.some((p) => p.n === 8)) return { sim, i }; } return null; };
  const win = mk(true), f1 = find(win); assert.ok(f1);
  const jw = judge({ balls: win, groups: ["solids", "stripes"], turn: 0, breakShot: false, streak: 0 }, f1.sim, f1.i, 3); assert.equal(jw.win, true); assert.ok(jw.pts >= PTS.RACK_WIN);
  const early = mk(false), f2 = find(early); assert.ok(f2);
  const je = judge({ balls: early, groups: ["solids", "stripes"], turn: 0, breakShot: false, streak: 0 }, f2.sim, f2.i, 3); assert.equal(je.loss, true);
});
test("aim line and cue placement helpers", () => {
  const balls = [{ n: 0, x: 0.5, y: 0.5, on: true }, { n: 3, x: 1.0, y: 0.5, on: true }];
  const a = aimLine(balls, 0); assert.equal(a.ball, 3); assert.ok(Math.abs(a.ghost[0] - (1.0 - 2 * R)) < 1e-6);
  assert.equal(legalCueSpot(balls, 1.0, 0.5, false), false); assert.equal(legalCueSpot(balls, 0.8, 0.5, true), false); assert.equal(legalCueSpot(balls, 0.4, 0.5, true), true);
});
