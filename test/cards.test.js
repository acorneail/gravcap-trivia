import { register } from "node:module";
register("./hooks.mjs", import.meta.url);
import { test } from "node:test";
import assert from "node:assert/strict";
const { CardRoom, seatPits, balance } = await import("../src/cards.js");
const { evalHand, cmpHand } = await import("../src/cardgames/deck.js");
const holdem = await import("../src/cardgames/holdem.js");
const rummy = await import("../src/cardgames/rummy.js");
const euchre = await import("../src/cardgames/euchre.js");

function night(game, n, env = { CARDS_QA: "1" }) {
  const room = new CardRoom({}, env); room.ensureTimer = () => {};
  const tv = { role: "tv", pid: null, msgs: [], ws: { send(s) { tv.msgs.push(JSON.parse(s)); }, close() {} } }; room.conns.add(tv);
  assert.equal(room.control({ action: "setup", game, prize: "A pint" }, Date.now()).phase, "lobby");
  const phones = [];
  for (let i = 0; i < n; i++) {
    const c = { role: "phone", pid: null, msgs: [], ws: { send(s) { c.msgs.push(JSON.parse(s)); }, close() {} } };
    room.conns.add(c); room.onMessage(c, JSON.stringify({ t: "join", pid: `player${String(i).padStart(2, "0")}x`, name: `P${i}` })); phones.push(c);
  }
  return { room, tv, phones };
}
const you = (c) => [...c.msgs].reverse().find((m) => m.t === "you");

// Play by sending each phone's first legal move (like a quick player). Ticks advance the clocks.
function play(game, n, maxSteps = 200000) {
  const { room, tv, phones } = night(game, n);
  let t = Date.now(); room.clock = () => t;
  assert.ok(room.control({ action: "start" }, t).ok);
  const seen = new Set();
  for (let step = 0; step < maxSteps && room.phase !== "champion"; step++) {
    t += 250; room.tick(t); seen.add(room.phase);
    for (const c of phones) {
      const m = you(c); if (!m || !m.myTurn || !m.legal) continue;
      const L = m.legal; let a = null;
      if (game === "holdem") a = step % 7 === 0 && L.raise ? { a: "raise", to: L.minTo } : L.check ? { a: "check" } : { a: "call" };
      else if (game === "euchre") a = L.phase === "bid1" ? (step % 3 ? { a: "pass" } : { a: "order" }) : L.phase === "bid2" ? (L.canPass ? { a: "pass" } : { a: "call", suit: L.suits[0] }) : L.phase === "discard" ? { a: "discard", card: L.cards[0] } : { a: "play", card: L.cards[0] };
      else if (game === "spades") a = L.phase === "bid" ? { a: "bid", bid: step % 11 === 0 ? 0 : 3 } : { a: "play", card: L.cards[0] };
      else if (game === "rummy") {
        if (L.phase === "draw") a = L.stock ? { a: "stock" } : { a: "take" };
        else {
          const h = m.hand, set = findMeld(h), pit = room.livePits().find((p) => p.pids.includes(m.id));
          const lo = h.find((c) => pit.table.melds.some((x) => rummy.meldType([...x.cards, c])));
          a = set ? { a: "meld", cards: set } : lo ? { a: "layoff", card: lo } : { a: "discard", card: worst(h, L.took) };
        }
      }
      c.msgs.length = 0; // keep memory flat
      room.onMessage(c, JSON.stringify({ t: "act", ...a }));
    }
  }
  return { room, tv, phones, seen, t };
}
const RUNI = "A23456789TJQK";
function worst(h, took) { // discard the card least likely to make a meld, highest points first
  const near = (c) => h.filter((d) => d !== c && (d[0] === c[0] || (d[1] === c[1] && Math.abs(RUNI.indexOf(d[0]) - RUNI.indexOf(c[0])) <= 2))).length;
  return h.filter((c) => c !== took || h.length === 1).sort((a, b) => near(a) - near(b) || rummy.points(b) - rummy.points(a))[0];
}
function findMeld(h) {
  const by = {}; for (const c of h) (by[c[0]] ||= []).push(c);
  for (const r in by) if (by[r].length >= 3) return by[r].slice(0, 3);
  for (let i = 0; i < h.length; i++) for (let j = 0; j < h.length; j++) for (let k = 0; k < h.length; k++) { const s = [h[i], h[j], h[k]]; if (i < j && j < k && rummy.meldType(s)) return s; }
  return null;
}
const GAMES_STAND = (p) => p.table.seats.map((s) => s.score ?? s.chips);
function noLeak(tv) {
  for (const m of tv.msgs) { const s = JSON.stringify(m); assert.ok(!/"hole":\["/.test(s) && !/"hand":\["/.test(s), "TV got a private hand"); }
}

test("poker hand ranking basics", () => {
  assert.ok(cmpHand(evalHand(["AS", "KS", "QS", "JS", "TS", "2D", "3C"]), evalHand(["AH", "AD", "AC", "AS", "KD", "2D", "3C"])) > 0);
  assert.equal(evalHand(["AS", "2D", "3C", "4H", "5S", "9D", "JC"])[0], 4); // wheel straight
  assert.equal(evalHand(["KS", "KD", "KC", "4H", "4S", "9D", "JC"])[0], 6);
  assert.ok(cmpHand(evalHand(["AS", "AD", "KC", "QH", "2S", "7D", "8C"]), evalHand(["AH", "AC", "KD", "JH", "2D", "7S", "8D"])) > 0);
});

test("seating: Hold'em balances pits of 6, team games seat full pits of 4 and bench the rest", () => {
  const ids = Array.from({ length: 13 }, (_, i) => `p${i}`);
  assert.deepEqual(seatPits("holdem", ids, Math.random).pits.map((p) => p.length), [5, 4, 4]);
  const e = seatPits("euchre", ids, Math.random); assert.equal(e.pits.length, 3); assert.equal(e.waiting.length, 1);
  assert.deepEqual(balance(Array.from({ length: 24 }, (_, i) => i), 4).map((p) => p.length), [6, 6, 6, 6]);
});

test("hold'em side pot: short all-in only wins what they matched", () => {
  const t = holdem.create(["a", "b", "c"], { chips: [1000, 5000, 5000] }, Math.random);
  t.button = 2; holdem.startHand(t, 0); // button moves to seat 0
  // force cards: a has the best hand
  t.seats[0].hole = ["AS", "AD"]; t.seats[1].hole = ["KS", "KD"]; t.seats[2].hole = ["2C", "7H"]; t.deck = ["3D", "8S", "9C", "4H", "JD", "QC", "5S", "6D"].concat(t.deck.filter(() => false));
  const order = () => t.turn;
  holdem.act(t, order(), { a: "allin" }, 0); // seat 0 (button) acts first with 3 players preflop? (utg = button when 3-handed)
  while (t.turn >= 0) holdem.act(t, t.turn, t.legal ? {} : (holdem.legal(t, t.turn).toCall ? { a: "call" } : { a: "check" }), 0);
  const total = t.seats.reduce((a, s) => a + s.chips, 0); assert.equal(total, 11000);
  assert.ok(t.seats[0].chips <= 3000, "the short stack can win at most 3x their stack");
});

test("rummy melds: sets and runs, ace low or high, not around the corner", () => {
  assert.equal(rummy.meldType(["7S", "7H", "7D"]), "set");
  assert.equal(rummy.meldType(["AS", "2S", "3S"]), "run");
  assert.equal(rummy.meldType(["QS", "KS", "AS"]), "run");
  assert.equal(rummy.meldType(["KS", "AS", "2S"]), null);
  assert.equal(rummy.meldType(["7S", "7S", "7D"]), null);
});

test("euchre: the left bower follows trump", () => {
  assert.equal(euchre.effSuit("JC", "S"), "S"); assert.equal(euchre.effSuit("JH", "S"), "H");
});

for (const [game, n] of [["holdem", 24], ["euchre", 12], ["spades", 8], ["rummy", 8], ["holdem", 5]]) {
  test(`a whole ${game} night with ${n} players reaches a champion, through the final table, without leaking hands`, () => {
    const { room, tv, seen } = play(game, n, game === "rummy" ? 40000 : 200000);
    assert.equal(room.phase, "champion", `ended in ${room.phase} ` + JSON.stringify(room.livePits().map((p) => ({ done: p.table.done, phase: p.table.phase, turn: p.table.turn, hold: p.table.holdUntil, hand: p.table.handNo, sc: GAMES_STAND(p) }))));
    if (n > (game === "holdem" ? 6 : 4)) { assert.ok(seen.has("heat")); assert.ok(seen.has("advance")); }
    assert.ok(seen.has("final"));
    assert.ok(room.champion.names.length >= 1);
    if (game === "euchre" || game === "spades") assert.equal(room.champion.pids.length, 2);
    noLeak(tv);
  });
}

test("late joiners are turned away once the lobby closes; staff end returns to idle", () => {
  const { room } = night("holdem", 4); let t = Date.now();
  room.control({ action: "start" }, t);
  const c = { role: "phone", pid: null, msgs: [], ws: { send(s) { c.msgs.push(JSON.parse(s)); }, close() {} } }; room.conns.add(c);
  room.onMessage(c, JSON.stringify({ t: "join", pid: "latecomer1", name: "Late" }));
  assert.equal(c.msgs.at(-1).t, "closed");
  room.control({ action: "end" }, t); assert.equal(room.phase, "idle");
});
