// Euchre (standard 5-card, 24-card deck, game to 10) for one Card Night pit of 4. Partners sit across (seats 0+2 and 1+3).
// Going alone is allowed; stick the dealer (the Pit Boss seat must name trump if everyone passes twice). No farmer's hand or other house rules.
import { deckEuchre, rv } from "./deck.js";

export const TARGET = 10;
const SAME = { S: "C", C: "S", H: "D", D: "H" };
const team = (i) => i % 2;
export const effSuit = (c, T) => (c[0] === "J" && T && c[1] === SAME[T] ? T : c[1]);
function power(c, T, lead) {
  if (c[0] === "J" && c[1] === T) return 200;
  if (c[0] === "J" && c[1] === SAME[T]) return 199;
  if (effSuit(c, T) === T) return 100 + rv(c);
  if (effSuit(c, T) === lead) return rv(c);
  return 0;
}

export function create(pids, opts, rand) {
  return {
    game: "euchre", rand, seats: pids.map((pid) => ({ pid, hand: [], last: "" })), dealer: Math.floor(rand() * 4),
    phase: "", upcard: null, turnedDown: null, trump: null, maker: -1, alone: -1, sitOut: -1, trick: [], leader: -1, tricks: [0, 0],
    score: [0, 0], turn: -1, turnSeq: 0, handNo: 0, done: false, holdUntil: 0, pending: "", events: [], lastResult: null, finishedAt: 0, target: opts.target || TARGET,
  };
}
const setTurn = (t, i) => { t.turn = i; t.turnSeq++; };
const nextActive = (t, i) => { let j = (i + 1) % 4; if (j === t.sitOut) j = (j + 1) % 4; return j; };

function deal(t, now) {
  t.handNo++; t.dealer = (t.dealer + 1) % 4;
  const d = deckEuchre(t.rand);
  for (const s of t.seats) { s.hand = d.splice(0, 5); s.last = ""; }
  t.upcard = d.pop(); t.turnedDown = null; t.trump = null; t.maker = -1; t.alone = -1; t.sitOut = -1; t.trick = []; t.tricks = [0, 0]; t.lastResult = null;
  t.phase = "bid1"; setTurn(t, (t.dealer + 1) % 4);
}
export const begin = (t, now) => deal(t, now);

export function legal(t, i) {
  if (t.done || t.turn !== i || t.holdUntil) return null;
  const s = t.seats[i];
  if (t.phase === "bid1") return { phase: "bid1", upcard: t.upcard, canPass: true, canOrder: true, dealer: i === t.dealer };
  if (t.phase === "bid2") return { phase: "bid2", suits: "SHDC".split("").filter((x) => x !== t.turnedDown), canPass: i !== t.dealer, stuck: i === t.dealer };
  if (t.phase === "discard") return { phase: "discard", cards: s.hand.slice() };
  if (t.phase === "play") {
    const lead = t.trick.length ? effSuit(t.trick[0].card, t.trump) : null;
    const follow = lead ? s.hand.filter((c) => effSuit(c, t.trump) === lead) : [];
    return { phase: "play", cards: follow.length ? follow : s.hand.slice(), trump: t.trump };
  }
  return null;
}

export function act(t, i, m, now) {
  const L = legal(t, i); if (!L) return false;
  const s = t.seats[i];
  if (L.phase === "bid1") {
    if (m.a === "pass") { s.last = "Pass"; if (i === t.dealer) { t.phase = "bid2"; t.turnedDown = t.upcard[1]; setTurn(t, (t.dealer + 1) % 4); } else setTurn(t, (i + 1) % 4); return true; }
    if (m.a !== "order") return false;
    t.trump = t.upcard[1]; t.maker = i; s.last = m.alone ? "Ordered up · alone" : i === t.dealer ? "Picked it up" : "Ordered up";
    if (m.alone) { t.alone = i; t.sitOut = (i + 2) % 4; }
    t.events.push({ k: "trump", seat: i, text: `${s.last}` });
    if (t.sitOut === t.dealer) return startPlay(t); // the dealer's partner went alone: the dealer sits out and doesn't pick up
    t.seats[t.dealer].hand.push(t.upcard); t.phase = "discard"; setTurn(t, t.dealer); return true;
  }
  if (L.phase === "bid2") {
    if (m.a === "pass") { if (!L.canPass) return false; s.last = "Pass"; setTurn(t, (i + 1) % 4); return true; }
    if (m.a !== "call" || !L.suits.includes(m.suit)) return false;
    t.trump = m.suit; t.maker = i; s.last = `Called ${SUITNAME[m.suit]}${m.alone ? " · alone" : ""}`;
    if (m.alone) { t.alone = i; t.sitOut = (i + 2) % 4; }
    t.events.push({ k: "trump", seat: i, text: s.last });
    return startPlay(t);
  }
  if (L.phase === "discard") {
    const k = s.hand.indexOf(m.card); if (m.a !== "discard" || k < 0) return false;
    s.hand.splice(k, 1); return startPlay(t);
  }
  if (L.phase === "play") {
    if (m.a !== "play" || !L.cards.includes(m.card)) return false;
    s.hand.splice(s.hand.indexOf(m.card), 1); t.trick.push({ seat: i, card: m.card });
    const size = t.sitOut >= 0 ? 3 : 4;
    if (t.trick.length < size) { setTurn(t, nextActive(t, i)); return true; }
    const lead = effSuit(t.trick[0].card, t.trump);
    const win = t.trick.reduce((b, x) => (power(x.card, t.trump, lead) > power(b.card, t.trump, lead) ? x : b));
    t.tricks[team(win.seat)]++; t.trickWinner = win.seat; t.leader = win.seat;
    setTurn(t, -1); t.holdUntil = now + 1500; t.pending = t.seats[0].hand.length + t.seats[1].hand.length + t.seats[2].hand.length + t.seats[3].hand.length === 0 ? "hand" : "trick";
    return true;
  }
  return false;
}
const SUITNAME = { S: "spades", H: "hearts", D: "diamonds", C: "clubs" };

function startPlay(t) {
  t.phase = "play"; t.trick = [];
  for (const s of t.seats) if (!/alone|Called|Ordered|Picked/.test(s.last)) s.last = "";
  setTurn(t, nextActive(t, t.dealer)); return true;
}

function scoreHand(t, now) {
  const mk = team(t.maker), took = t.tricks[mk];
  let pts, who, text;
  if (took >= 3) { who = mk; pts = took === 5 ? (t.alone >= 0 ? 4 : 2) : 1; text = took === 5 ? (t.alone >= 0 ? "Loner sweep" : "March") : "Made it"; }
  else { who = 1 - mk; pts = 2; text = "Euchred!"; }
  t.score[who] += pts;
  t.lastResult = { team: who, pts, text, makers: mk, took };
  if (text === "Euchred!" || text === "Loner sweep") t.events.push({ k: text === "Euchred!" ? "euchre" : "loner", seat: t.maker, team: who, text });
  if (t.score[who] >= t.target) { t.done = true; t.finishedAt = now; t.phase = "over"; setTurn(t, -1); return; }
  t.holdUntil = now + 3500; t.pending = "next";
}

export function step(t, now) {
  if (!t.holdUntil || now < t.holdUntil) return;
  t.holdUntil = 0; const p = t.pending; t.pending = "";
  if (p === "trick") { t.trick = []; setTurn(t, t.leader); }
  else if (p === "hand") { t.trick = []; scoreHand(t, now); }
  else if (p === "next") deal(t, now);
}

export function auto(t, i) {
  const L = legal(t, i); if (!L) return null;
  if (L.phase === "bid1") return { a: "pass" };
  if (L.phase === "bid2") {
    if (L.canPass) return { a: "pass" };
    const hand = t.seats[i].hand; const best = L.suits.sort((a, b) => hand.filter((c) => c[1] === b).length - hand.filter((c) => c[1] === a).length)[0];
    return { a: "call", suit: best };
  }
  if (L.phase === "discard") return { a: "discard", card: lowest(L.cards, t.trump) };
  return { a: "play", card: lowest(L.cards, t.trump) };
}
function lowest(cards, T) { const k = (c) => power(c, T, effSuit(c, T)); return cards.slice().sort((a, b) => k(a) - k(b))[0]; }

export function standing(t) { return t.seats.map((s, i) => ({ seat: i, pid: s.pid, team: team(i), score: t.score[team(i)] })); }
export function result(t) { const w = t.score[0] >= t.score[1] ? 0 : 1; return { team: w, margin: t.score[w] - t.score[1 - w], finishedAt: t.finishedAt }; }

export function publicView(t) {
  return {
    game: "euchre", phase: t.phase, dealer: t.dealer, turn: t.turn, upcard: t.phase === "bid1" ? t.upcard : null, trump: t.trump, maker: t.maker, alone: t.alone, sitOut: t.sitOut,
    trick: t.trick, trickWinner: t.holdUntil && t.pending ? t.trickWinner : -1, tricks: t.tricks, score: t.score, target: t.target, handNo: t.handNo, lastResult: t.lastResult,
    seats: t.seats.map((s) => ({ pid: s.pid, n: s.hand.length, last: s.last })),
  };
}
export function privateView(t, i) { return { hand: t.seats[i].hand, legal: legal(t, i) }; }
