import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, mulberry32 } from "../src/engine.js";
import { cleanNights, activeNight, canLeaveQuickfire, canLeaveNight, nightWakeAt, loadNights, labelFor, FINAL_LINGER_MS, NIGHT_GRACE_MS, AFTER_HOURS_IDLE_MS, afterHoursIdleDue } from "../src/nights.js";

const bank = JSON.parse(readFileSync(new URL("../data/questions.json", import.meta.url), "utf8"));
const T0 = Date.UTC(2026, 11, 3, 23, 0, 0);
const raw = (o = {}) => ({ id: "7", name: "Movie Night", format: "classic", genre: "pop", questions: null, start_ms: T0, end_ms: T0 + 3 * 3600e3, ...o });

test("cleanNights keeps good nights, sorts them and drops bad ones", () => {
  const out = cleanNights([raw({ id: "2", start_ms: T0 + 1e9, end_ms: T0 + 1e9 + 1e6 }), raw(), { id: "x" }, raw({ id: "9", format: "nope" }), raw({ id: "8", end_ms: T0 }), null]);
  assert.deepEqual(out.map((n) => n.id), ["7", "2"]);
  assert.equal(cleanNights("junk").length, 0);
  assert.equal(cleanNights([raw({ genre: "made-up" })])[0].genre, "mixed");
  assert.equal(cleanNights([raw({ questions: 12 })])[0].questions, 12);
  assert.equal(cleanNights([raw({ questions: 999 })])[0].questions, null);
});

test("activeNight is only true inside the window (start inclusive, end exclusive)", () => {
  const nights = cleanNights([raw()]);
  assert.equal(activeNight(nights, T0 - 1), null);
  assert.equal(activeNight(nights, T0).id, "7");
  assert.equal(activeNight(nights, T0 + 3 * 3600e3 - 1).id, "7");
  assert.equal(activeNight(nights, T0 + 3 * 3600e3), null);
  assert.equal(activeNight([], T0), null);
});

test("a Quickfire question is never cut off: the switch waits for its answer screen to end", () => {
  const g = new Game({ kind: "bar", bank, rnd: mulberry32(3), roomId: "bar" });
  g.start(T0);
  assert.equal(g.phase, "question");
  assert.equal(canLeaveQuickfire(g, T0 + 1000), false);
  g.advance(T0 + 30000); // question time is up: answer is shown
  assert.equal(g.phase, "reveal");
  assert.equal(canLeaveQuickfire(g, g.deadline - 3000), false);
  assert.equal(canLeaveQuickfire(g, g.deadline + 25), true);
  g.pause(T0 + 31000); assert.equal(canLeaveQuickfire(g, T0 + 99e6), false);
  assert.equal(canLeaveQuickfire({ phase: "idle" }, T0), true);
});

test("a Quickfire break (commercial / Rewards Club ad) plays out before a night takes over", () => {
  const brk = { kind: "video", secs: 30 };
  const g = { phase: "break", brk, deadline: T0 + 30000, paused: false };
  assert.equal(canLeaveQuickfire(g, T0 + 5000), false);
  assert.equal(canLeaveQuickfire(g, g.deadline + 25), true);
  assert.equal(canLeaveQuickfire({ ...g, paused: true }, T0 + 99e6), false);
});

test("a themed game finishes before Quickfire returns", () => {
  const night = cleanNights([raw()])[0], end = night.endMs;
  const ph = (phase) => ({ phase });
  assert.equal(canLeaveNight(ph("lobby"), end - 1, night, null), false, "still the night");
  assert.equal(canLeaveNight(ph("lobby"), end, night, null), true, "never started: just go back");
  assert.equal(canLeaveNight(ph("question"), end + 60e3, night, null), false, "mid-game keeps going");
  assert.equal(canLeaveNight(ph("reveal"), end + NIGHT_GRACE_MS - 1, night, null), false);
  assert.equal(canLeaveNight(ph("final"), end + 10, night, end + 10), false, "podium just came up");
  assert.equal(canLeaveNight(ph("final"), end + 10 + FINAL_LINGER_MS, night, end + 10), true);
  assert.equal(canLeaveNight(ph("question"), end + NIGHT_GRACE_MS, night, null), true, "abandoned game is closed eventually");
});

test("nightWakeAt returns the next moment to check", () => {
  const night = cleanNights([raw()])[0];
  assert.equal(nightWakeAt({ phase: "question" }, T0, night, null), night.endMs);
  assert.equal(nightWakeAt({ phase: "final" }, night.endMs + 5, night, night.endMs), night.endMs + FINAL_LINGER_MS);
  assert.equal(nightWakeAt({ phase: "question" }, night.endMs + 1, night, null), night.endMs + NIGHT_GRACE_MS);
  assert.equal(nightWakeAt({ phase: "question" }, night.endMs + NIGHT_GRACE_MS, night, null), null);
});

test("loadNights: reads the back office, keeps the last good copy, and with nothing falls back to no nights", async () => {
  const env = { BACKOFFICE_URL: "https://bo.test/", TRIVIA_SERVICE_TOKEN: "t" };
  let seen;
  const ok = async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ nights: [raw()] }) }; };
  const a = await loadNights(env, null, ok);
  assert.equal(a.source, "backoffice"); assert.equal(a.nights.length, 1);
  assert.equal(seen.url, "https://bo.test/api/trivia/service/nights"); assert.equal(seen.init.headers.authorization, "Bearer t");
  const down = async () => { throw new Error("offline"); };
  const b = await loadNights(env, a, down); assert.equal(b.source, "last-good"); assert.equal(b.nights.length, 1);
  const c = await loadNights(env, null, down); assert.equal(c.source, "none"); assert.deepEqual(c.nights, []);
  const bad = async () => ({ ok: true, json: async () => ({ nope: 1 }) });
  assert.deepEqual((await loadNights(env, null, bad)).nights, []);
  assert.deepEqual((await loadNights({}, null, ok)).nights, [], "not configured: always Quickfire");
});

test("Quickfire can be themed to one topic, and falls back to every topic when that topic is thin", () => {
  const g = new Game({ kind: "bar", bank, rnd: mulberry32(5), roomId: "bar" });
  g.setTheme("pop", { name: "Pop night" });
  assert.equal(g.night.name, "Pop night");
  const seen = new Set(); g.start(T0);
  for (let i = 0; i < 12; i++) { seen.add(g.q.genre); g.nextBarQuestion(T0 + i * 1000); }
  assert.deepEqual([...seen], ["pop"]);
  assert.equal(g.tvView(T0).night.name, "Pop night");
  const thin = structuredClone(bank); thin.mc = thin.mc.filter((q) => q.genre !== "pop").concat(thin.mc.filter((q) => q.genre === "pop").slice(0, 2)); thin.decade = thin.decade.filter((q) => q.genre !== "pop");
  const h = new Game({ kind: "bar", bank: thin, rnd: mulberry32(5), roomId: "bar" }); h.setTheme("pop"); h.start(T0);
  assert.ok(h.q, "still asks a question"); 
  g.setTheme(null); assert.equal(g.theme, null); assert.equal(g.night, null);
});

test("a themed room game only asks the chosen topic", () => {
  const g = new Game({ kind: "room", bank, rnd: mulberry32(9), roomId: "bar", code: "ABCD" });
  assert.deepEqual(g.configure({ mode: "solo", genres: ["nature"], rounds: [{ format: "classic", count: 8 }] }), { ok: true });
  g.join("a", "Ann", undefined, T0); g.start(T0); g.advance(T0);
  const genres = new Set();
  for (let i = 0; i < 8 && g.phase === "question"; i++) { genres.add(g.q.genre); g.advance(T0 + 1e6); g.advance(T0 + 2e6 + i); }
  assert.deepEqual([...genres], ["nature"]);
  assert.equal(labelFor({ name: "X", format: "classic", genre: "nature", endMs: 5 }).genreLabel, "Animals & Nature");
});

import { cleanHours, isOpen, nextOpen, nextHoursChange, canEndHosted, hostedWakeAt, HOST_GONE_SHORT_MS, HOST_GONE_MAX_MS, HOST_IDLE_MS, HOST_IDLE_MAX_MS } from "../src/nights.js";
test("bar hours: windows, always open when unset, next opening and next change", () => {
  const h = cleanHours({ windows: [{ start_ms: 2000, end_ms: 3000 }, { start_ms: 100, end_ms: 200 }, { start_ms: 5, end_ms: 5 }, { start_ms: "x" }] });
  assert.deepEqual(h, [{ startMs: 100, endMs: 200 }, { startMs: 2000, endMs: 3000 }]);
  assert.equal(cleanHours(null), null); assert.equal(cleanHours({}), null);
  assert.equal(isOpen(null, 1), true, "unset: Quickfire runs all the time");
  assert.equal(isOpen(h, 99), false); assert.equal(isOpen(h, 100), true); assert.equal(isOpen(h, 200), false); assert.equal(isOpen([], 5), false);
  assert.equal(nextOpen(h, 150), 2000); assert.equal(nextOpen(h, 2500), null); assert.equal(nextOpen(null, 1), null);
  assert.equal(nextHoursChange(h, 150), 200); assert.equal(nextHoursChange(h, 50), 100); assert.equal(nextHoursChange(h, 3000), null);
});
test("host session timeouts", () => {
  const now = 10e9, here = { lastMsg: now - 1000, connected: true, goneAt: null };
  const ph = (phase) => ({ phase });
  assert.equal(canEndHosted(ph("lobby"), now, here, null), false);
  assert.equal(canEndHosted(ph("lobby"), now, { ...here, lastMsg: now - HOST_IDLE_MS }, null), true, "quiet in the lobby");
  assert.equal(canEndHosted(ph("question"), now, { ...here, lastMsg: now - HOST_IDLE_MS }, null), false, "quiet mid-game: kept");
  assert.equal(canEndHosted(ph("question"), now, { ...here, lastMsg: now - HOST_IDLE_MAX_MS }, null), true);
  const gone = (ms) => ({ lastMsg: 0, connected: false, goneAt: now - ms });
  assert.equal(canEndHosted(ph("lobby"), now, gone(HOST_GONE_SHORT_MS - 1), null), false);
  assert.equal(canEndHosted(ph("lobby"), now, gone(HOST_GONE_SHORT_MS), null), true);
  assert.equal(canEndHosted(ph("question"), now, gone(HOST_GONE_SHORT_MS), null), false);
  assert.equal(canEndHosted(ph("question"), now, gone(HOST_GONE_MAX_MS), null), true);
  assert.equal(canEndHosted(ph("final"), now, gone(HOST_GONE_SHORT_MS), now - 1000), false, "podium still up");
  assert.equal(canEndHosted(ph("final"), now, gone(HOST_GONE_SHORT_MS), now - FINAL_LINGER_MS), true);
  assert.equal(hostedWakeAt(ph("lobby"), now, here, null), here.lastMsg + HOST_IDLE_MS);
  assert.equal(hostedWakeAt(ph("lobby"), now, gone(1000), null), now - 1000 + HOST_GONE_SHORT_MS);
});

test("loadNights: uses the BACKOFFICE service binding when present (custom fetchFn still wins)", async () => {
  let bound = 0, plain = 0;
  const env = {
    BACKOFFICE_URL: "https://bo.test/", TRIVIA_SERVICE_TOKEN: "t",
    BACKOFFICE: { fetch: async (req) => { bound++; assert.equal(new URL(req.url).pathname, "/api/trivia/service/nights"); assert.equal(req.headers.get("authorization"), "Bearer t"); return new Response(JSON.stringify({ nights: [raw()], hours: null })); } },
  };
  const a = await loadNights(env);
  assert.equal(bound, 1); assert.equal(a.source, "backoffice"); assert.equal(a.nights.length, 1);
  const custom = async () => { plain++; return new Response(JSON.stringify({ nights: [raw()] })); };
  const b = await loadNights(env, null, custom);
  assert.equal(plain, 1); assert.equal(bound, 1); assert.equal(b.source, "backoffice");
});

test("an after-hours pickup game is idle 10 minutes after the last join or answer", () => {
  assert.equal(AFTER_HOURS_IDLE_MS, 10 * 60 * 1000);
  assert.equal(afterHoursIdleDue(null, T0), false);
  assert.equal(afterHoursIdleDue(T0, T0 + AFTER_HOURS_IDLE_MS - 1), false);
  assert.equal(afterHoursIdleDue(T0, T0 + AFTER_HOURS_IDLE_MS), true);
});
