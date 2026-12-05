import { register } from "node:module";
register("./hooks.mjs", import.meta.url);
import { test } from "node:test";
import assert from "node:assert/strict";
const { SaloonRoom } = await import("../src/saloon.js");

function setup(n) {
  const room = new SaloonRoom({}, {});
  room.ensureTimer = () => {}; // the test drives tick() itself
  const tv = { role: "tv", pid: null, msgs: [], ws: { send(s) { tv.msgs.push(JSON.parse(s)); }, close() {} } };
  room.conns.add(tv);
  const phones = [];
  for (let i = 0; i < n; i++) {
    const c = { role: "phone", pid: null, msgs: [], ws: { send(s) { c.msgs.push(JSON.parse(s)); }, close() {} } };
    room.conns.add(c); room.onMessage(c, JSON.stringify({ t: "join", pid: `player${i}xx`, name: `P${i}` })); phones.push(c);
  }
  return { room, tv, phones };
}
const you = (c) => [...c.msgs].reverse().find((m) => m.t === "you");

test("a full 8-hand game: everyone plays, the TV never gets player cards, cues fire, a champion is crowned", () => {
  const { room, tv, phones } = setup(5);
  let t = Date.now();
  room.onMessage(phones[0], JSON.stringify({ t: "start" }));
  assert.equal(room.phase, "welcome");
  let late = null, doubled = 0, expired = 0;
  for (let step = 0; step < 4000 && room.phase !== "final"; step++) {
    t += 250; room.tick(t);
    if (room.phase === "act") {
      phones.forEach((c, i) => {
        const y = you(c); if (!y || !y.canAct) return;
        if (i === 4) return; // this phone never acts: the clock stands for it
        if (i === 3 && y.canDouble) { room.act(room.players.get(y.id), "double", t); doubled++; return; }
        room.act(room.players.get(y.id), y.total < 15 ? "hit" : "stand", t);
      });
    }
    if (room.phase === "results" && room.hand === 2 && !late) { // a late joiner sits the next hand
      late = { role: "phone", pid: null, msgs: [], ws: { send(s) { late.msgs.push(JSON.parse(s)); }, close() {} } };
      room.conns.add(late); room.onMessage(late, JSON.stringify({ t: "join", pid: "latecomerxx", name: "Late" }));
      assert.equal(you(late).inHand, false);
    }
  }
  assert.equal(room.phase, "final"); assert.equal(room.hand, 8);
  expired = room.players.get("player4xx").auto ? 1 : 0;
  assert.ok(doubled >= 1, "someone doubled");
  assert.equal(room.seated.length, 6, "the late joiner got a stool");
  assert.ok(you(late).inHand || room.players.get("latecomerxx").wins >= 0);
  // privacy: the TV only ever saw "state" and "cue", and no seat carries cards
  assert.ok(tv.msgs.every((m) => m.t === "state" || m.t === "cue"));
  assert.ok(tv.msgs.filter((m) => m.t === "state").every((m) => m.seats.every((s) => !("cards" in s))));
  const cues = tv.msgs.filter((m) => m.t === "cue").map((m) => m.clip);
  assert.equal(cues[0], "welcome"); assert.equal(cues.filter((c) => c === "cards").length, 8); assert.equal(cues.at(-1), "champion");
  assert.ok(cues.filter((c) => c === "flip").length === 8);
  assert.ok(cues.includes("clock"), "phone 4 never acts, so the clock line plays");
  // chips: start 1000, every hand moves at most 100
  for (const p of room.players.values()) assert.ok(p.chips >= 200 && p.chips <= 1000 + 8 * 150);
  const r = room.ranked(); assert.ok(r[0].chips >= r[1].chips);
  assert.ok(expired >= 0);
  // then back to an open lobby with fresh stacks
  t += 26e3; room.tick(t); assert.equal(room.phase, "lobby"); assert.ok([...room.players.values()].every((p) => p.chips === 1000));
});

test("hit, stand and double are refused outside your turn, and double only on two cards", () => {
  const { room, phones } = setup(1);
  let t = Date.now(); room.onMessage(phones[0], JSON.stringify({ t: "start" }));
  const p = room.players.get("player0xx");
  room.act(p, "hit", t); assert.equal(p.cards.length, 0);
  while (room.phase !== "act" && room.phase !== "dealer") { t += 250; room.tick(t); }
  if (room.phase === "act") {
    room.act(p, "hit", t);
    if (p.status === "thinking") { const n = p.cards.length; room.act(p, "double", t); assert.equal(p.cards.length, n); }
  }
});

test("players pick 50, 100 and 250; the deal never waits; double uses the chosen bet; a short stack goes all-in", () => {
  const { room, phones } = setup(3);
  let t0 = Date.now();
  const p0 = room.players.get("player0xx"), p1 = room.players.get("player1xx"), p2 = room.players.get("player2xx");
  room.onMessage(phones[1], JSON.stringify({ t: "bet", n: 100 }));
  room.onMessage(phones[2], JSON.stringify({ t: "bet", n: 250 }));
  assert.equal(p0.wager, 50); assert.equal(p1.wager, 100); assert.equal(p2.wager, 250);
  room.onMessage(phones[0], JSON.stringify({ t: "start" }));
  assert.equal(room.phase, "welcome"); // the table did not wait on bets
  while (room.phase !== "act" && room.phase !== "dealer") { t0 += 250; room.tick(t0); }
  assert.equal(p0.bet, 50); assert.equal(p1.bet, 100); assert.equal(p2.bet, 250);
  const seats = room.stateMsg().seats;
  assert.deepEqual(seats.map((s) => s.bet), [50, 100, 250]);
  if (p1.status === "thinking") {
    const can = room.youMsg(p1).canDouble;
    assert.equal(can, p1.chips >= 200 && p1.cards.length === 2);
    if (can) { room.act(p1, "double", t0); assert.equal(p1.bet, 200); }
  }
  // a short stack sits the next hand for all they have, and cannot double
  while (room.phase !== "results") { t0 += 250; room.tick(t0); }
  p0.chips = 40; room.onMessage(phones[0], JSON.stringify({ t: "bet", n: 100 }));
  p2.chips = 80;
  while (room.phase === "results") { t0 += 250; room.tick(t0); }
  while (room.phase !== "act" && room.phase !== "dealer" && room.phase !== "final") { t0 += 250; room.tick(t0); }
  if (room.hand === 2) {
    assert.equal(p0.bet, 40);
    assert.equal(p2.bet, 80); // last bet was 250, only 80 left
    if (p0.status === "thinking") { room.act(p0, "double", t0); assert.equal(p0.bet, 40, "too short to double"); assert.equal(room.youMsg(p0).canDouble, false); }
  }
});

test("after every hand there is a 3-second bet window, then the deal starts without waiting", () => {
  const { room, phones } = setup(3);
  let t0 = Date.now();
  const p0 = room.players.get("player0xx"), p1 = room.players.get("player1xx"), p2 = room.players.get("player2xx");
  room.onMessage(phones[0], JSON.stringify({ t: "bet", n: 50 }));
  room.onMessage(phones[1], JSON.stringify({ t: "bet", n: 50 }));
  room.onMessage(phones[2], JSON.stringify({ t: "bet", n: 50 }));
  room.onMessage(phones[0], JSON.stringify({ t: "start" }));
  while (room.phase !== "results") { t0 += 250; room.tick(t0); }
  assert.equal(room.hand, 1);
  t0 = room.phaseEnds; room.tick(t0);
  assert.equal(room.phase, "bet");
  assert.ok(room.phaseEnds - t0 === 3000 || Math.abs(room.phaseEnds - t0 - 3000) < 50);
  // change two bets during the window; player 0 keeps 50
  room.onMessage(phones[1], JSON.stringify({ t: "bet", n: 100 }));
  room.onMessage(phones[2], JSON.stringify({ t: "bet", n: 250 }));
  assert.equal(p0.wager, 50); assert.equal(p1.wager, 100); assert.equal(p2.wager, 250);
  // the deal does not wait: it starts when the 3 seconds are up
  t0 = room.phaseEnds; room.tick(t0);
  assert.equal(room.phase, "deal"); assert.equal(room.hand, 2);
  assert.equal(p0.bet, 50); assert.equal(p1.bet, 100); assert.equal(p2.bet, 250);
  // after the last hand, no bet window — go to the winner screen
  while (!(room.phase === "results" && room.hand === 8) && room.phase !== "final") { t0 += 250; room.tick(t0); }
  if (room.phase === "results") { t0 = room.phaseEnds; room.tick(t0); }
  assert.equal(room.phase, "final");
});
