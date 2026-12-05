import { test } from "node:test";
import assert from "node:assert/strict";
import { makeTargets, hitTest, targetPos, streakBonus, FIELD, SCENES, sceneAt, hashSeed } from "../public/shoot/gallery.js";

test("six named midway scenes stay in a stable order", () => {
  assert.equal(SCENES.length, 6);
  assert.equal(sceneAt(0).name, "Tap Wall");
  assert.equal(sceneAt(1).name, "Hop Yard");
  assert.equal(sceneAt(6).id, "tap-wall");
});

test("the same game number always builds the same targets", () => {
  const a = makeTargets(7, 0), b = makeTargets(7, 0), c = makeTargets(7, 1);
  assert.equal(a.length, b.length);
  assert.deepEqual(a.map((t) => t.id + t.x.toFixed(4) + t.phase), b.map((t) => t.id + t.x.toFixed(4) + t.phase));
  assert.notEqual(a[0].id.split("-")[0], c[0].id.split("-")[0]); // different scenes, different ids
});

test("a shot in the middle of a still barrel is a hit, a far shot is a miss", () => {
  const targets = makeTargets(1, 0);
  const barrel = targets.find((t) => t.kind === "barrel");
  assert.ok(barrel);
  const p = targetPos(barrel, 0);
  const hit = hitTest(targets, 0, p.x / FIELD.w, p.y / FIELD.h, new Set());
  assert.equal(hit && hit.id, barrel.id);
  const miss = hitTest(targets, 0, 0.01, 0.01, new Set());
  assert.equal(miss, null);
});

test("a player cannot hit the same target twice in one scene", () => {
  const targets = makeTargets(1, 0);
  const t = targets[0];
  const p = targetPos(t, 400);
  const first = hitTest(targets, 400, p.x / FIELD.w, p.y / FIELD.h, new Set());
  assert.ok(first);
  const second = hitTest(targets, 400, p.x / FIELD.w, p.y / FIELD.h, new Set([first.id]));
  assert.notEqual(second && second.id, first.id);
});

test("streak bonus starts on the second hit and caps", () => {
  assert.equal(streakBonus(100, 1), 0);
  assert.equal(streakBonus(100, 2), 50);
  assert.equal(streakBonus(750, 4), 150);
  assert.equal(streakBonus(750, 20), 300);
});

test("hashSeed is stable", () => {
  assert.equal(hashSeed(1, "tap-wall", 0, 77), hashSeed(1, "tap-wall", 0, 77));
});
