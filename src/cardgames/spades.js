// Spades (standard bidding including nil, bags, spades break) for one Card Night pit of 4. Partners sit across (seats 0+2 and 1+3).
// Event-length match: a fixed number of hands (4 by default). Team score wins; fewer bags is the last tie-break.
import { deck52, rv } from "./deck.js";

export const HANDS = 4;
const team = (i) => i % 2;

export function create(pids, opts, rand) {
  return {
    game: "spades", rand, seats: pids.map((pid) => ({ pid, hand: [], bid: null, tricks: 0, last: "" })), dealer: Math.floor(rand() * 4),
    phase: "", turn: -1, turnSeq: 0, trick: [], leader: -1, broken: false, score: [0, 0], bags: [0, 0], handNo: 0, hands: opts.hands || HANDS,
    done: false, holdUntil: 0, pending: "", events: [], lastResult: null, finishedAt: 0,
  };
}
const setTurn = (t, i) => { t.turn = i; t.turnSeq++; };
function deal(t) {
  t.handNo++; t.dealer = (t.dealer + 1) % 4;
  const d = deck52(t.rand);
  const order = (c) => "SHCD".indexOf(c[1]) * 20 + rv(c);
  for (const s of t.seats) { s.hand = d.splice(0, 13).sort((a, b) => order(a) - order(b)); s.bid = null; s.tricks = 0; s.last = ""; }
  t.trick = []; t.broken = false; t.lastResult = null; t.phase = "bid"; setTurn(t, (t.dealer + 1) % 4);
}
export const begin = (t) => deal(t);

export function legal(t, i) {
  if (t.done || t.turn !== i || t.holdUntil) return null;
  const h = t.seats[i].hand;
  if (t.phase === "bid") return { phase: "bid", min: 0, max: 13, partnerBid: t.seats[(i + 2) % 4].bid };
  if (t.phase === "play") {
    if (!t.trick.length) { const non = h.filter((c) => c[1] !== "S"); return { phase: "play", cards: t.broken || !non.length ? h.slice() : non }; }
    const lead = t.trick[0].card[1], f = h.filter((c) => c[1] === lead);
    return { phase: "play", cards: f.length ? f : h.slice() };
  }
  return null;
}

export function act(t, i, m, now) {
  const L = legal(t, i); if (!L) return false;
  const s = t.seats[i];
  if (L.phase === "bid") {
    const b = Math.floor(Number(m.bid)); if (m.a !== "bid" || !(b >= 0 && b <= 13)) return false;
    s.bid = b; s.last = b === 0 ? "Nil" : `Bid ${b}`;
    if (t.seats.every((x) => x.bid !== null)) { t.phase = "play"; setTurn(t, (t.dealer + 1) % 4); }
    else setTurn(t, (i + 1) % 4);
    return true;
  }
  if (m.a !== "play" || !L.cards.includes(m.card)) return false;
  s.hand.splice(s.hand.indexOf(m.card), 1); t.trick.push({ seat: i, card: m.card }); if (m.card[1] === "S") t.broken = true;
  if (t.trick.length < 4) { setTurn(t, (i + 1) % 4); return true; }
  const lead = t.trick[0].card[1];
  const val = (c) => (c[1] === "S" ? 100 + rv(c) : c[1] === lead ? rv(c) : 0);
  const win = t.trick.reduce((b, x) => (val(x.card) > val(b.card) ? x : b));
  t.seats[win.seat].tricks++; t.leader = win.seat; t.trickWinner = win.seat;
  setTurn(t, -1); t.holdUntil = now + 1500; t.pending = s.hand.length ? "trick" : "hand";
  return true;
}

function scoreHand(t, now) {
  const res = [];
  for (const tm of [0, 1]) {
    const [a, b] = [t.seats[tm], t.seats[tm + 2]]; let pts = 0, bags = 0; const notes = [];
    for (const p of [a, b]) if (p.bid === 0) {
      if (p.tricks === 0) { pts += 100; notes.push("Nil made"); t.events.push({ k: "nil", pid: p.pid, team: tm, text: "Nil made!" }); }
      else { pts -= 100; bags += p.tricks; notes.push("Nil broken"); t.events.push({ k: "nil", pid: p.pid, team: tm, text: "Nil broken" }); }
    }
    const bid = [a, b].filter((p) => p.bid > 0).reduce((n, p) => n + p.bid, 0), took = [a, b].filter((p) => p.bid > 0).reduce((n, p) => n + p.tricks, 0);
    if (bid > 0) { if (took >= bid) { pts += bid * 10 + (took - bid); bags += took - bid; } else pts -= bid * 10; }
    t.bags[tm] += bags;
    while (t.bags[tm] >= 10) { t.bags[tm] -= 10; pts -= 100; notes.push("Bag penalty −100"); }
    t.score[tm] += pts; res.push({ pts, bid, took: a.tricks + b.tricks, notes });
  }
  t.lastResult = res;
  if (t.handNo >= t.hands) { t.done = true; t.finishedAt = now; t.phase = "over"; setTurn(t, -1); return; }
  t.holdUntil = now + 4000; t.pending = "next";
}

export function step(t, now) {
  if (!t.holdUntil || now < t.holdUntil) return;
  t.holdUntil = 0; const p = t.pending; t.pending = "";
  if (p === "trick") { t.trick = []; setTurn(t, t.leader); }
  else if (p === "hand") { t.trick = []; scoreHand(t, now); }
  else if (p === "next") deal(t);
}

export function auto(t, i) {
  const L = legal(t, i); if (!L) return null;
  if (L.phase === "bid") { const h = t.seats[i].hand; return { a: "bid", bid: Math.max(1, h.filter((c) => c[0] === "A" || (c[1] === "S" && rv(c) >= 12)).length) }; }
  return { a: "play", card: L.cards.slice().sort((a, b) => (a[1] === "S") - (b[1] === "S") || rv(a) - rv(b))[0] };
}

export function standing(t) { return t.seats.map((s, i) => ({ seat: i, pid: s.pid, team: team(i), score: t.score[team(i)], bags: t.bags[team(i)] })); }
export function result(t) {
  const w = t.score[0] !== t.score[1] ? (t.score[0] > t.score[1] ? 0 : 1) : t.bags[0] <= t.bags[1] ? 0 : 1;
  return { team: w, score: t.score[w], bags: t.bags[w], margin: t.score[w] - t.score[1 - w], finishedAt: t.finishedAt };
}
export function publicView(t) {
  return {
    game: "spades", phase: t.phase, dealer: t.dealer, turn: t.turn, trick: t.trick, trickWinner: t.holdUntil && t.pending ? t.trickWinner : -1, broken: t.broken,
    score: t.score, bags: t.bags, handNo: t.handNo, hands: t.hands, lastResult: t.lastResult,
    seats: t.seats.map((s) => ({ pid: s.pid, n: s.hand.length, bid: s.bid, tricks: s.tricks, last: s.last })),
  };
}
export function privateView(t, i) { return { hand: t.seats[i].hand, legal: legal(t, i) }; }
