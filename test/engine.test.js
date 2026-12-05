import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, FORMATS, ROOM_FORMATS, mulberry32, scoreChoice, speedPoints, matchTop, topPoints, rankClosest, scoreTimeline, ladderValue, ladderSafe, consensus, median, teamAverage, normalize, businessDayStart, LADDER } from "../src/engine.js";

const bank = JSON.parse(readFileSync(new URL("../data/questions.json", import.meta.url), "utf8"));
const T0 = Date.UTC(2026, 10, 27, 0, 0, 0);
function room(cfg, players = ["a", "b", "c"], teams = null) {
  const g = new Game({ kind: "room", bank, rnd: mulberry32(7), roomId: "karaoke-20", code: "HOPS" });
  g.configure({ mode: "solo", genres: [], ...cfg });
  players.forEach((id, i) => g.join(id, `Player ${id.toUpperCase()}`, teams ? teams[i] : undefined, T0));
  assert.deepEqual(g.start(T0), { ok: true });
  return g;
}
const toQuestion = (g, now) => { while (g.phase !== "question") { g.advance(now); if (g.phase === "pick") { const r = g.round(); const pid = [...g.players.values()].find((p) => g.unitOf(p) === r.picker).id; g.pickCell(pid, 0, 0, now); } } };

test("scoring helpers", () => {
  assert.equal(scoreChoice("classic", { correct: true }), 100);
  assert.equal(scoreChoice("classic", { correct: false }), 0);
  assert.equal(scoreChoice("rapid", { correct: true, elapsedMs: 0, limitMs: 10000 }), 1000);
  assert.equal(scoreChoice("rapid", { correct: true, elapsedMs: 10000, limitMs: 10000 }), 500);
  assert.equal(scoreChoice("rapid", { correct: true, elapsedMs: 5000, limitMs: 10000 }), 750);
  assert.equal(scoreChoice("board", { correct: true, value: 400 }), 400);
  assert.equal(scoreChoice("tf", { correct: true, streak: 1 }), 100);
  assert.equal(scoreChoice("tf", { correct: true, streak: 3 }), 150);
  assert.equal(scoreChoice("tf", { correct: true, streak: 99 }), 200, "streak bonus caps at +100");
  assert.equal(scoreChoice("bar", { correct: true, elapsedMs: 20000, limitMs: 20000 }), 100);
  assert.equal(speedPoints(100, 50, -5, 1000), 150, "clamped");
  assert.equal(teamAverage([100, 0, 50], 3), 50);
  assert.equal(teamAverage([100], 4), 25, "non-answering teammates count against the average");
  assert.equal(median([5, 1, 3]), 3); assert.equal(median([1, 2, 3, 10]), 2.5);
  assert.equal(consensus([2, 1, 2, 1]), 2, "tie goes to the first answer given"); assert.equal(consensus([0, 3, 3]), 3);
});

test("top list matching tolerates case, articles and small typos", () => {
  const list = [{ text: "Superior", aliases: [] }, { text: "Huron", aliases: [] }, { text: "Detroit Red Wings", aliases: ["red wings", "detroit"] }];
  assert.equal(matchTop("lake superior", list), 0);
  assert.equal(matchTop("Superiro", list), 0);
  assert.equal(matchTop("huron", list), 1);
  assert.equal(matchTop("Hurin", list), 1, "5-letter words allow 1 typo");
  assert.equal(matchTop("Red Wings!", list), 2);
  assert.equal(matchTop("Erie", list), -1);
  assert.equal(matchTop("", list), -1);
  assert.equal(normalize("The Tin Man"), "tin man");
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => topPoints(i, 5, true)), [100, 80, 60, 40, 20]);
  assert.equal(topPoints(3, 4, false), 50);
});

test("closest call ranks with shared places and exact bonus", () => {
  const r = rankClosest([{ id: "a", guess: 1950 }, { id: "b", guess: 1957 }, { id: "c", guess: 1960 }, { id: "d", guess: 1954 }, { id: "e", guess: NaN }], 1957);
  assert.deepEqual(r.map((x) => [x.id, x.place, x.points]), [["b", 1, 500], ["c", 2, 200], ["d", 2, 200], ["a", 4, 0]]);
});

test("timeline scoring", () => {
  assert.equal(scoreTimeline(["a", "b", "c", "d"], ["a", "b", "c", "d"]), 300);
  assert.equal(scoreTimeline(["a", "c", "b", "d"], ["a", "b", "c", "d"]), 100);
  assert.equal(scoreTimeline(["a"], ["a", "b"]), 0);
});

test("ladder values and safe rungs", () => {
  assert.equal(ladderValue(0), 0); assert.equal(ladderValue(1), LADDER[0]); assert.equal(ladderValue(12), 1000);
  assert.equal(ladderSafe(3), 0); assert.equal(ladderSafe(4), 100); assert.equal(ladderSafe(7), 100); assert.equal(ladderSafe(8), 400); assert.equal(ladderSafe(12), 400);
});

test("question bank is well formed and big enough for every format", () => {
  const all = ["mc", "tf", "number", "emoji", "decade", "toplist", "timeline"].flatMap((k) => bank[k]);
  assert.ok(all.length >= 400, `total ${all.length}`);
  assert.equal(new Set(all.map((q) => q.id)).size, all.length, "ids unique");
  for (const q of bank.mc) { assert.equal(q.wrong.length, 3); assert.ok(!q.wrong.includes(q.answer), q.q); assert.equal(new Set(q.wrong).size, 3, q.q); }
  for (const q of all.filter((x) => x.local)) assert.equal(q.review, "needs Aaron review");
  for (const f of ROOM_FORMATS) assert.ok((FORMATS[f].pool === "mc" ? bank.mc : bank[FORMATS[f].pool]).length >= 20, f);
  assert.ok(bank.mc.filter((q) => q.local).length >= 40, "enough local questions for the bar loop");
});

test("classic solo game: scores, early reveal, round end, final", () => {
  const g = room({ rounds: [{ format: "classic", count: 2 }] });
  assert.equal(g.phase, "intro");
  g.advance(T0); assert.equal(g.phase, "question");
  const c = g.q.correct; const wrong = (c + 1) % 4;
  assert.ok(g.answer("a", c, T0 + 1000).ok);
  assert.equal(g.answer("a", c, T0 + 1200).error, "Already answered.");
  g.answer("b", wrong, T0 + 2000);
  assert.ok(g.deadline > T0 + 10000, "still waiting for c");
  g.answer("c", c, T0 + 3000);
  assert.ok(g.deadline <= T0 + 3000 + 900, "everyone answered → reveal soon");
  g.tick(T0 + 4000); assert.equal(g.phase, "reveal");
  assert.equal(g.players.get("a").score, 100); assert.equal(g.players.get("b").score, 0);
  g.tick(T0 + 60000); assert.equal(g.phase, "question");
  g.tick(T0 + 200000); assert.equal(g.phase, "reveal", "time runs out");
  g.tick(T0 + 300000); assert.equal(g.phase, "scores");
  g.tick(T0 + 400000); assert.equal(g.phase, "final");
});

test("team mode averages member points", () => {
  const g = room({ mode: "team", teams: 2, rounds: [{ format: "classic", count: 1 }] }, ["a", "b", "c"], [0, 0, 1]);
  g.advance(T0); const c = g.q.correct;
  g.answer("a", c, T0 + 10); g.answer("b", (c + 1) % 4, T0 + 10); g.answer("c", c, T0 + 10);
  g.tick(T0 + 5000);
  assert.equal(g.teams[0].score, 50); assert.equal(g.teams[1].score, 100);
  const v = g.playerView("a", T0 + 5000); assert.equal(v.you.score, 50); assert.equal(v.you.place, 2);
});

test("rapid fire rewards speed", () => {
  const g = room({ rounds: [{ format: "rapid", count: 1 }] }, ["a", "b"]);
  g.advance(T0); const c = g.q.correct;
  g.answer("a", c, T0 + 1000); g.answer("b", c, T0 + 9000); g.tick(T0 + 20000);
  assert.equal(g.players.get("a").score, 950); assert.equal(g.players.get("b").score, 550);
});

test("tap board: picker, values, fastest correct picks next", () => {
  const g = room({ rounds: [{ format: "board", count: 2 }] }, ["a", "b"]);
  g.advance(T0); assert.equal(g.phase, "pick");
  const picker = g.round().picker; const other = picker === "pa" ? "b" : "a"; const me = picker.slice(1);
  assert.equal(g.pickCell(other, 0, 3, T0).error, "It's not your pick.");
  assert.ok(g.pickCell(me, 0, 3, T0).ok); assert.equal(g.phase, "question");
  const c = g.q.correct; g.answer(other, c, T0 + 500); g.answer(me, c, T0 + 900); g.tick(T0 + 5000);
  assert.equal(g.players.get(other).score, 400); assert.equal(g.round().picker, `p${other}`);
  g.tick(T0 + 60000); assert.equal(g.phase, "pick");
  assert.equal(g.pickCell(other, 0, 3, T0).error, "That one's taken.");
  g.tick(T0 + 120000); assert.equal(g.phase, "question", "pick timer picks a random open cell");
});

test("top of the list: first to name an answer claims it", () => {
  const g = room({ rounds: [{ format: "toplist", count: 1 }] }, ["a", "b"]);
  g.advance(T0); assert.equal(g.q.kind, "text");
  const first = g.q.answers[0].text, second = g.q.answers[1].text;
  assert.equal(g.answer("a", first, T0 + 100).result, "claimed");
  assert.equal(g.answer("b", first, T0 + 200).result, "taken");
  assert.equal(g.answer("b", second, T0 + 300).result, "claimed");
  assert.equal(g.answer("b", "zzzz nope", T0 + 400).result, "miss");
  assert.equal(g.answer("b", "again", T0 + 500).error, "You've used your 3 guesses.");
  g.tick(T0 + 999999);
  const len = g.q.answers.length;
  assert.equal(g.players.get("a").score, topPoints(0, len, g.q.ranked)); assert.equal(g.players.get("b").score, topPoints(1, len, g.q.ranked));
});

test("the climb: miss drops to safe rung, safety net saves, banking keeps points", () => {
  const g = room({ rounds: [{ format: "ladder", count: 12 }] }, ["a", "b", "c"]);
  g.advance(T0); let now = T0;
  for (let i = 0; i < 5; i++) { // a and b climb 5 rungs, c banks after 2
    const c = g.q.correct;
    g.answer("a", c, now + 10); g.answer("b", c, now + 10);
    if (i < 2) g.answer("c", c, now + 10); else if (i === 2) assert.ok(g.bankIt("c").ok);
    now += 30000; g.tick(now); assert.equal(g.phase, "reveal"); now += 30000; g.tick(now);
  }
  assert.equal(g.players.get("c").score, 50, "banked after 2 rungs");
  assert.equal(g.round().ladder.pa.rung, 5);
  assert.ok(g.lifeline("b", "net").ok); assert.equal(g.lifeline("b", "net").error, "Already used.");
  assert.ok(g.lifeline("a", "fifty").ok); assert.equal(g.round().ladder.pa.fifty.length, 2); assert.ok(!g.round().ladder.pa.fifty.includes(g.q.correct));
  const w = [0, 1, 2, 3].find((i) => i !== g.q.correct && !g.round().ladder.pa.fifty.includes(i));
  g.answer("a", w, now + 10); g.answer("b", w, now + 10); now += 1000; g.tick(now);
  assert.equal(g.round().ladder.pa.status, "out"); assert.equal(g.players.get("a").score, 100, "falls back to the 4th-rung safe value");
  assert.equal(g.round().ladder.pb.status, "climbing"); assert.equal(g.round().ladder.pb.rung, 5, "safety net held");
});

test("survival: misses are out, all-miss saves everyone, last standing bonus", () => {
  const g = room({ rounds: [{ format: "survival", count: 10 }] }, ["a", "b", "c"]);
  g.advance(T0); let now = T0;
  const step = (fn) => { fn(g.q.correct); now += 1000; g.tick(now); assert.equal(g.phase, "reveal"); now += 60000; g.tick(now); };
  step((c) => { g.answer("a", c, now); g.answer("b", (c + 1) % 4, now); g.answer("c", (c + 1) % 4, now); });
  assert.equal(g.round()?.format ? g.round().alive.size : 0, 1);
  assert.equal(g.phase, "scores", "only one left → round over");
  assert.equal(g.players.get("a").score, 400, "100 for surviving + 300 last standing");
  const g2 = room({ rounds: [{ format: "survival", count: 10 }] }, ["a", "b"]);
  g2.advance(T0); const c = g2.q.correct; g2.answer("a", (c + 1) % 4, T0); g2.answer("b", (c + 2) % 4, T0); g2.tick(T0 + 2000);
  assert.equal(g2.reveal.extra.allMissed, true); assert.equal(g2.round().alive.size, 2);
});

test("closest call in team mode uses the team's median guess", () => {
  const g = room({ mode: "team", teams: 2, rounds: [{ format: "closest", count: 1 }] }, ["a", "b", "c"], [0, 0, 1]);
  g.advance(T0); const ans = g.q.answer;
  g.answer("a", ans - 10, T0); g.answer("b", ans + 10, T0); g.answer("c", ans + 100, T0); g.tick(T0 + 2000);
  assert.equal(g.teams[0].score, 500, "median is exact → 300 + 200"); assert.equal(g.teams[1].score, 200);
});

test("true or brew streaks and timeline order", () => {
  const g = room({ rounds: [{ format: "tf", count: 3 }, { format: "timeline", count: 1 }] }, ["a"]);
  let now = T0; g.advance(now);
  for (let i = 0; i < 3; i++) { g.answer("a", g.q.correct, now); now += 2000; g.tick(now); now += 60000; g.tick(now); }
  assert.equal(g.players.get("a").score, 100 + 125 + 150);
  toQuestion(g, now); assert.equal(g.q.kind, "order");
  g.answer("a", g.q.order, now); now += 2000; g.tick(now);
  assert.equal(g.players.get("a").score, 375 + 300);
});

test("host actions: pause freezes timer, manual pacing holds reveal, adjust and skip", () => {
  const g = room({ rounds: [{ format: "classic", count: 3 }] }, ["a"]);
  g.manual = true; g.advance(T0); assert.equal(g.phase, "question");
  const left = g.deadline - T0; g.hostAction("pause", null, T0 + 5000); assert.equal(g.deadline, null);
  assert.equal(g.tick(T0 + 999999), false);
  g.hostAction("pause", null, T0 + 10000); assert.equal(g.deadline, T0 + 10000 + left - 5000);
  g.hostAction("reveal", null, T0 + 11000); assert.equal(g.phase, "reveal"); assert.equal(g.deadline, null, "host paces reveals");
  g.hostAction("next", null, T0 + 12000); assert.equal(g.phase, "question");
  g.hostAction("skip", null, T0 + 13000); assert.equal(g.phase, "question"); assert.equal(g.round().done, 2);
  g.hostAction("adjust", { unit: "pa", delta: 250 }, T0); assert.equal(g.players.get("a").score, 250);
  assert.ok(g.hostAction("adjust", { unit: "zz", delta: 5 }, T0).error);
});

test("bar loop: mostly local, rolling leaderboard, scoreboard every 8", () => {
  const g = new Game({ kind: "bar", bank, rnd: mulberry32(3), roomId: "bar" });
  g.join("a", "Ann", null, T0); g.join("b", "Bo", null, T0);
  g.start(T0); let now = T0; let local = 0;
  for (let i = 0; i < 40; i++) {
    if (g.phase === "scores") { now += 13000; g.tick(now); }
    assert.equal(g.phase, "question"); if (g.q.local) local++;
    g.answer("a", g.q.correct, now + 2000);
    now += 21000; g.tick(now); assert.equal(g.phase, "reveal"); now += 9000; g.tick(now);
  }
  assert.ok(local >= 16 && local <= 34, `local share ${local}/40`);
  const lb = g.barBoard(now); assert.equal(lb.hour[0].name, "Ann"); assert.ok(lb.today[0].pts > 0);
  assert.equal(lb.hour.find((r) => r.name === "Bo"), undefined, "no points, not listed");
  const later = g.barBoard(now + 2 * 3600e3); assert.equal(later.hour.length, 0, "last-hour board rolls off");
});

test("business day starts at 4 AM Detroit time", () => {
  const t = Date.UTC(2026, 10, 27, 6, 30); // 1:30 AM EST Nov 27 → day started Nov 26 4 AM EST = 09:00Z
  assert.equal(businessDayStart(t), Date.UTC(2026, 10, 26, 9, 0));
  assert.equal(businessDayStart(Date.UTC(2026, 6, 4, 20, 0)), Date.UTC(2026, 6, 4, 8, 0), "summer uses EDT");
});

test("configure validates and players get balanced into teams", () => {
  const g = new Game({ kind: "room", bank, rnd: mulberry32(1) });
  assert.ok(g.configure({ rounds: [] }).error);
  assert.ok(g.configure({ mode: "team", teams: 3, rounds: [{ format: "emoji", count: 99 }, { format: "nope" }] }).ok);
  assert.equal(g.config.rounds.length, 1); assert.equal(g.config.rounds[0].count, 30);
  ["a", "b", "c", "d", "e", "f"].forEach((id) => g.join(id, id, undefined, T0));
  assert.deepEqual(g.teams.map((_, i) => [...g.players.values()].filter((p) => p.team === i).length), [2, 2, 2]);
  assert.equal(g.join("x", "   ", 0).error, "Enter a name to play.");
  assert.equal(g.join("y", "<script>Bobby</script>").player.name, "scriptBobby/script");
});

test("every room format plays start to finish with random answers", () => {
  for (const f of ROOM_FORMATS) {
    for (const mode of ["solo", "team"]) {
      const g = room({ mode, teams: 2, rounds: [{ format: f, count: 3 }] }, ["a", "b", "c", "d"], [0, 1, 0, 1]);
      const rnd = mulberry32(11); let now = T0;
      for (let guard = 0; guard < 200 && g.phase !== "final"; guard++) {
        if (g.phase === "pick") { const r = g.round(); const p = [...g.players.values()].find((x) => g.unitOf(x) === r.picker); g.pickCell(p.id, Math.floor(rnd() * 5), Math.floor(rnd() * 5), now); }
        if (g.phase === "question") for (const p of g.players.values()) {
          const q = g.q; let v;
          if (q.kind === "choice") v = Math.floor(rnd() * 4); else if (q.kind === "tf") v = rnd() < 0.5; else if (q.kind === "number") v = Math.round(rnd() * 2000);
          else if (q.kind === "order") v = q.items.map((i) => i.id); else v = q.answers[Math.floor(rnd() * q.answers.length)].text;
          g.answer(p.id, v, now);
          g.playerView(p.id, now); g.tvView(now); g.hostView(now);
        }
        now += 60000; g.tick(now);
      }
      assert.equal(g.phase, "final", `${f}/${mode} finished`);
      JSON.stringify(g.tvView(now));
    }
  }
});

test("every format has a plain-language guide (one-liner, who it suits, steps, example)", () => {
  for (const id of Object.keys(FORMATS)) {
    const f = FORMATS[id];
    assert.ok(f.how && f.how.length > 20, `${id} how`); assert.ok(f.best, `${id} best`);
    assert.ok(Array.isArray(f.steps) && f.steps.length >= 3, `${id} steps`); assert.ok(f.example?.q && f.example?.pick && f.example?.note, `${id} example`);
  }
});

test("GravCap format names", () => {
  assert.equal(FORMATS.bar.name, "GravCap Quickfire");
  assert.equal(FORMATS.toplist.name, "Top of the Tap List");
  for (const f of Object.values(FORMATS)) assert.ok(!/bar quickfire/i.test(f.name));
});

test("winner reward code stays hidden until a reward is configured, then goes only to winners", () => {
  const run = (reward) => {
    const g = new Game({ kind: "room", bank, rnd: mulberry32(11), roomId: "karaoke-20", code: "HOPS", reward });
    g.configure({ mode: "solo", genres: [], rounds: [{ format: "tf", count: 1 }] });
    ["a", "b"].forEach((id) => g.join(id, `P${id}`, undefined, T0)); g.start(T0);
    g.players.get("a").score = 500; g.players.get("b").score = 100; g.phase = "final"; g.issueRewards();
    return g;
  };
  const off = run(""); assert.equal(off.phase, "final"); assert.equal(off.tvView(T0).rewardOn, false); assert.equal(off.playerView("a", T0).you.reward, undefined);
  const on = run("10% off your tab"); assert.equal(on.phase, "final");
  assert.equal(on.tvView(T0).rewardOn, true); assert.match(on.playerView("a", T0).you.reward, /^GC-[A-Z2-9]{5}$/); assert.equal(on.playerView("b", T0).you.reward, undefined);
});

test("format text never names a real show", () => {
  const banned = /jeopardy|family feud|feud|millionaire|wheel of fortune|price is right|trivial pursuit|survivor/i;
  for (const [id, f] of Object.entries(FORMATS)) {
    const text = JSON.stringify([f.name, f.blurb, f.how, f.best, f.steps, f.example]);
    assert.ok(!banned.test(text), `${id} mentions a show`);
  }
});
