import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, mulberry32 } from "../src/engine.js";

const bank0 = JSON.parse(readFileSync(new URL("../data/questions.json", import.meta.url), "utf8"));
const T0 = Date.UTC(2026, 10, 27, 0, 0, 0);
const VIDEO = { url: "https://cdn.example.com/c.mp4", secs: 10, host: { id: "grandpa-dog", name: "Grandpa Hops" } };
// every question has an approved clip, so the only thing deciding whether it plays is the game's host-video setting
const withClips = () => { const b = structuredClone(bank0); for (const k of ["mc", "tf", "number", "emoji", "decade", "toplist", "timeline"]) b[k] = b[k].map((q) => ({ ...q, video: VIDEO })); return b; };
const room = (hostVideos, bank = withClips()) => {
  const g = new Game({ kind: "room", bank, rnd: mulberry32(7), roomId: "karaoke-20", code: "HOPS" });
  g.configure({ mode: "solo", genres: [], rounds: [{ format: "classic", count: 3 }], hostVideos });
  g.join("a", "Ann", undefined, T0); g.join("b", "Bob", undefined, T0);
  assert.deepEqual(g.start(T0), { ok: true });
  return g;
};

test("host videos off (the default): approved clips never play, the question starts straight away", () => {
  const g = room(false); g.advance(T0); // intro -> question
  assert.equal(g.phase, "question"); assert.equal(g.clip, null); assert.equal(g.tvView(T0).clip, null);
  assert.equal(room(undefined).config.hostVideos, false);
});

test("host videos on: the clip plays first, the question and answers stay hidden, then the question starts", () => {
  const g = room(true); g.advance(T0);
  assert.equal(g.phase, "clip");
  const tv = g.tvView(T0), ph = g.playerView("a", T0);
  for (const v of [tv, ph]) { assert.equal(v.q, null, "no question text until the clip is over"); assert.deepEqual(v.clip, { url: VIDEO.url, secs: 10, host: { id: "grandpa-dog", name: "Grandpa Hops" }, n: 1 }); }
  assert.deepEqual(g.answer("a", 0, T0 + 1000), { error: "Not taking answers right now." });
  assert.equal(g.deadline, T0 + 12000, "clip length plus 2 seconds");
  g.tick(T0 + 12000);
  assert.equal(g.phase, "question"); assert.ok(g.tvView(T0 + 12000).q); assert.equal(g.tvView(T0 + 12000).clip, null);
  assert.equal(g.qStart, T0 + 12000, "answer timing starts after the clip");
  assert.deepEqual(g.answer("a", 0, T0 + 13000), { ok: true });
});

test("a host can skip a clip; only https clips are used; a question without a clip is unaffected", () => {
  const g = room(true); g.advance(T0);
  assert.deepEqual(g.hostAction("skip", null, T0 + 500), { ok: true }); assert.equal(g.phase, "question");
  const b = withClips(); b.mc.forEach((q) => { q.video = { ...VIDEO, url: "http://insecure.example.com/c.mp4" }; delete q.video.host; });
  const g2 = room(true, b); g2.advance(T0); assert.equal(g2.phase, "question", "http clip ignored");
  const b3 = structuredClone(bank0); const g3 = room(true, b3); g3.advance(T0); assert.equal(g3.phase, "question", "no clip, no clip phase");
  const g4 = room(true); g4.advance(T0); assert.deepEqual(g4.hostAction("next", null, T0), { ok: true }); assert.equal(g4.phase, "question");
});

test("a paused clip holds its time", () => {
  const g = room(true); g.advance(T0); g.pause(T0 + 3000);
  assert.equal(g.tick(T0 + 60000), false); assert.equal(g.phase, "clip");
  g.resume(T0 + 60000); assert.equal(g.deadline, T0 + 69000);
});

test("bar: clips play only when the bar's host-video setting is on (never by default)", () => {
  const mk = (hv) => { const g = new Game({ kind: "bar", bank: withClips(), rnd: mulberry32(3), roomId: "bar", hostVideos: hv }); g.start(T0); return g; };
  assert.equal(mk(false).phase, "question"); assert.equal(mk(undefined).phase, "question");
  const on = mk(true); assert.equal(on.phase, "clip"); assert.equal(on.tvView(T0).q, null);
  on.tick(on.deadline); assert.equal(on.phase, "question");
});

test("bar with no approved local questions falls back to the general deck instead of stalling", () => {
  const b = structuredClone(bank0); for (const k of ["mc", "decade"]) b[k] = b[k].filter((q) => !q.local && q.genre !== "local");
  const g = new Game({ kind: "bar", bank: b, rnd: mulberry32(11), roomId: "bar" }); g.start(T0);
  for (let i = 0; i < 12; i++) { if (g.phase === "scores") g.advance(T0); assert.equal(g.phase, "question"); assert.ok(g.q && !g.q.local); g.advance(T0); g.advance(T0); }
});
