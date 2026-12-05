// Scheduled commercials: per-item frequency, one per leaderboard, oldest-due first, after the leaderboard only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, mulberry32, BAR_SCORES_EVERY } from "../src/engine.js";
import { bundledBank } from "../src/bank.js";
import { BreakPlan, breakConfig, dueAt, FREQS, cleanFreq } from "../src/breaks.js";
const ROT3 = [VID_(), { type: "rewards", freq: "1h" }, { type: "advertise", freq: "2h" }];
function VID_() { return { id: "ck", type: "video", freq: "30m", title: "Country Kitchen", url: "https://c.example.com/ck.mp4", secs: 34, sound: false }; }

const raw = JSON.parse(readFileSync(new URL("../data/questions.json", import.meta.url), "utf8"));
const T0 = Date.UTC(2026, 10, 27, 19, 0, 0); // Fri Nov 27 2026, 2 PM Eastern
const MIN = 60000;
const REWARDS = { headline: "Join the GravCap Rewards Club", join_url: "https://bo.example.com/rewards", benefits: ["Points"] };
const ADVERT = { headline: "Your business on our TVs", body: "Reach local customers.", cta: "Scan", join_url: "https://bo.example.com/advertise" };
const VID = { id: "ck", type: "video", freq: "10m", title: "Country Kitchen", url: "https://c.example.com/ck.mp4", secs: 34, sound: false };
const feed = (schedule, extra = { mode: "timed" }) => ({ breaks: { enabled: true, secs: 20, schedule, ...extra }, rewards: REWARDS, advertise: ADVERT });

test("frequencies: intervals, per business day and per business week (Eastern)", () => {
  assert.deepEqual(Object.keys(FREQS), ["10m", "30m", "1h", "2h", "6h", "day", "week"]);
  assert.equal(cleanFreq("nope"), "30m");
  assert.equal(dueAt("10m", T0), T0 + 10 * MIN);
  assert.equal(dueAt("6h", T0), T0 + 360 * MIN);
  assert.equal(dueAt("30m", null), 0);
  // Fri 2 PM ET -> next business day starts Sat 4 AM ET (09:00 UTC)
  assert.equal(dueAt("day", T0), Date.UTC(2026, 10, 28, 9, 0, 0));
  // 1 AM Sat ET still belongs to Friday's business day
  assert.equal(dueAt("day", Date.UTC(2026, 10, 28, 6, 0, 0)), Date.UTC(2026, 10, 28, 9, 0, 0));
  // weekly -> next Monday 4 AM ET = Mon Nov 30 09:00 UTC
  assert.equal(dueAt("week", T0), Date.UTC(2026, 10, 30, 9, 0, 0));
  assert.equal(dueAt("week", Date.UTC(2026, 10, 30, 12, 0, 0)), Date.UTC(2026, 11, 7, 9, 0, 0));
});

test("scheduled mode: only items with a video/link; the old every-N-questions break no longer fires", () => {
  const c = breakConfig(feed([VID, { id: "x", type: "video", freq: "1h", url: "http://insecure/x.mp4" }, { type: "rewards", freq: "2h" }, { type: "advertise", freq: "day" }]));
  assert.deepEqual(c.items.map((i) => [i.id, i.freq]), [["ck", "10m"], ["rewards", "2h"], ["advertise", "day"]]);
  const p = new BreakPlan(); p.setConfig(c, T0);
  for (let i = 0; i < 40; i++) { p.onQuestionDone(T0 + i); assert.equal(p.take(T0 + i), null); }
});

test("one item per leaderboard, oldest due first, nothing starves, each waits its interval", () => {
  const p = new BreakPlan({ qr: (u) => `<svg>${u}</svg>` });
  p.setConfig(breakConfig(feed([VID, { type: "rewards", freq: "30m" }, { type: "advertise", freq: "1h" }])), T0);
  const plays = [];
  // a leaderboard every 5 minutes for 2 hours
  for (let t = 0; t <= 120; t += 5) { const b = p.takeScheduled(T0 + t * MIN); if (b) plays.push(`${t}:${b.kind}`); }
  // t=0: all three never played -> video, then rewards (t=5), advertise (t=10); video due again at 10+... (played t0 -> due 10) 
  assert.deepEqual(plays.slice(0, 3), ["0:video", "5:rewards", "10:advertise"]);
  const kinds = plays.map((x) => x.split(":")[1]);
  assert.ok(kinds.filter((k) => k === "advertise").length >= 2, "the hourly ad still gets its turn");
  assert.ok(kinds.filter((k) => k === "rewards").length >= 3);
  assert.equal(new Set(plays.map((x) => x.split(":")[0])).size, plays.length, "never two in one leaderboard");
  const times = plays.filter((x) => x.endsWith("video")).map((x) => +x.split(":")[0]);
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 10, "video waits its 10 minutes");
  assert.ok(p.last.has("ck") && p.last.has("rewards") && p.last.has("advertise"));
});

test("last-played times survive a restart (setLast / onPlayed)", () => {
  let saved; const p = new BreakPlan(); p.onPlayed = (st) => { saved = JSON.parse(JSON.stringify(st)); };
  p.setConfig(breakConfig(feed([VID])), T0);
  assert.equal(p.takeScheduled(T0).kind, "video");
  const p2 = new BreakPlan(); p2.setState(saved); p2.setConfig(breakConfig(feed([VID])), T0 + MIN);
  assert.equal(p2.takeScheduled(T0 + 5 * MIN), null, "restored: not due yet");
  assert.equal(p2.takeScheduled(T0 + 10 * MIN).kind, "video");
});

function runBar(g, steps) { let now = g.deadline; const seen = []; for (let i = 0; i < steps; i++) { now = g.deadline; g.tick(now); seen.push(g.phase === "break" ? `break:${g.brk.kind}` : g.phase); } return { seen, now }; }

test("Quickfire: a due commercial plays right after the leaderboard, never between questions; then play resumes", () => {
  const g = new Game({ kind: "bar", bank: bundledBank(raw, false), rnd: mulberry32(7), roomId: "bar" });
  const plan = new BreakPlan({ qr: (u) => `<svg>${u}</svg>` }); g.breakPlan = plan;
  plan.setConfig(breakConfig(feed([VID, { type: "rewards", freq: "10m" }])), T0);
  g.join("p1", "Jo", null, T0); g.ensureBarRunning(T0);
  const seen = []; let now = T0;
  for (let i = 0; i < 80 && seen.filter((s) => s.startsWith("break")).length < 2; i++) { now = g.deadline; g.tick(now); seen.push(g.phase === "break" ? `break:${g.brk.kind}` : g.phase); }
  const ix = seen.findIndex((s) => s.startsWith("break"));
  assert.equal(seen[ix - 1], "scores", "the break comes right after the leaderboard");
  assert.equal(seen[ix], "break:video");
  assert.equal(g.tvView(now).phase === "break" ? g.tvView(now).q : null, null);
  for (let i = 0; i < seen.length; i++) if (seen[i].startsWith("break")) assert.equal(seen[i - 1], "scores");
  // one per leaderboard: the second break (rewards) is a later leaderboard
  assert.equal(seen.filter((s) => s.startsWith("break"))[1], "break:rewards");
  const before = seen.indexOf("break:rewards");
  assert.ok(seen.slice(ix + 1, before).filter((s) => s === "scores").length >= 1);
  assert.equal(g.phase === "break" ? "break" : "x", "break");
  runBar(g, 1); assert.equal(g.phase, "question", "after the break the next question starts");
  assert.ok(BAR_SCORES_EVERY >= 3);
});

test("themed/hosted night games: commercials after a round's leaderboard, not after the final standings", () => {
  const g = new Game({ kind: "room", bank: bundledBank(raw, false), rnd: mulberry32(3), roomId: "bar", code: "HOPS" });
  const plan = new BreakPlan(); g.breakPlan = plan;
  plan.setConfig(breakConfig(feed([VID, { type: "rewards", freq: "10m" }])), T0);
  g.configure({ mode: "solo", rounds: [{ format: "classic", count: 2 }, { format: "classic", count: 2 }], host: false }); g.join("p1", "Al", null, T0); g.start(T0);
  const seen = []; let now = T0; for (let i = 0; i < 40 && g.deadline && g.phase !== "final"; i++) { now = g.deadline; g.tick(now); seen.push(g.phase === "break" ? `break:${g.brk.kind}` : g.phase); }
  assert.equal(seen.filter((s) => s.startsWith("break")).length, 1, "one break: after round 1's leaderboard");
  const ix = seen.findIndex((s) => s.startsWith("break")); assert.equal(seen[ix - 1], "scores"); assert.equal(seen[ix + 1], "intro", "round 2 follows the break");
  assert.equal(g.phase, "final");
  // never mid-question, never directly after the last round's scores
  assert.ok(!seen.slice(0, ix).some((s) => s.startsWith("break")));
});

test("no schedule items due while nothing is configured; breaks off = nothing", () => {
  const p = new BreakPlan(); p.setConfig(breakConfig({ breaks: { enabled: false, schedule: [VID] } }), T0);
  assert.equal(p.takeScheduled(T0), null);
});

test("default 'rotate' mode: the three ads take turns, one after EVERY leaderboard, in order, repeating", () => {
  const p = new BreakPlan({ qr: (u) => `<svg>${u}</svg>` });
  p.setConfig(breakConfig(feed(ROT3, {})), T0); // no mode / no rotate_every sent = rotate, after every leaderboard
  const every = []; for (let lb = 1; lb <= 7; lb++) { const b = p.takeScheduled(T0 + lb); every.push(b ? b.kind : "-"); }
  assert.deepEqual(every, ["video", "rewards", "advertise", "video", "rewards", "advertise", "video"]);
});

test("'every other leaderboard' (rotate_every 2): one ad after every other leaderboard, in order, repeating", () => {
  const p = new BreakPlan({ qr: (u) => `<svg>${u}</svg>` });
  p.setConfig(breakConfig(feed(ROT3, { rotate_every: 2 })), T0);
  const out = []; for (let lb = 1; lb <= 12; lb++) { const b = p.takeScheduled(T0 + lb); out.push(b ? b.kind : "-"); }
  assert.deepEqual(out, ["video", "-", "rewards", "-", "advertise", "-", "video", "-", "rewards", "-", "advertise", "-"]);
});

test("rotate mode: every set / every 3rd set are options; position and counter survive a restart; items missing are skipped", () => {
  const p = new BreakPlan(); let saved;
  p.onPlayed = (st) => { saved = JSON.parse(JSON.stringify(st)); };
  p.setConfig(breakConfig(feed(ROT3, { mode: "rotate", rotate_every: 3 })), T0);
  const first = [1, 2, 3, 4].map((i) => p.takeScheduled(T0 + i)?.kind || "-");
  assert.deepEqual(first, ["video", "-", "-", "rewards"]);
  const p2 = new BreakPlan(); p2.setState(saved); p2.setConfig(breakConfig(feed(ROT3, { mode: "rotate", rotate_every: 3 })), T0);
  assert.deepEqual([5, 6, 7].map((i) => p2.takeScheduled(T0 + i)?.kind || "-"), ["-", "-", "advertise"]);
  const p3 = new BreakPlan(); p3.setConfig(breakConfig(feed(ROT3, { mode: "rotate", rotate_every: 1 })), T0);
  assert.deepEqual([1, 2, 3, 4].map((i) => p3.takeScheduled(T0 + i).kind), ["video", "rewards", "advertise", "video"]);
  const p4 = new BreakPlan(); p4.setConfig(breakConfig(feed([], {})), T0); assert.equal(p4.takeScheduled(T0), null);
});

test("Quickfire in rotate mode (every other): break after the 1st leaderboard, none after the 2nd, next ad after the 3rd", () => {
  const g = new Game({ kind: "bar", bank: bundledBank(raw, false), rnd: mulberry32(11), roomId: "bar" });
  const plan = new BreakPlan({ qr: (u) => `<svg>${u}</svg>` }); g.breakPlan = plan;
  plan.setConfig(breakConfig(feed(ROT3, { rotate_every: 2 })), T0);
  g.join("p1", "Jo", null, T0); g.ensureBarRunning(T0);
  const seen = []; for (let i = 0; i < 200 && seen.filter((s) => s.startsWith("break")).length < 3; i++) { g.tick(g.deadline); seen.push(g.phase === "break" ? `break:${g.brk.kind}` : g.phase); }
  const lbs = []; let prev = null; for (const s of seen) { if (s === "scores" && prev !== "scores") lbs.push("L"); if (s.startsWith("break")) lbs.push(s); prev = s; }
  assert.deepEqual(lbs, ["L", "break:video", "L", "L", "break:rewards", "L", "L", "break:advertise"]);
});
