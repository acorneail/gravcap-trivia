// Rummy (standard multi-player: draw, meld, lay off, discard, go out) for one Card Night pit. Not gin. Sets of 3-4 of a rank, runs of 3+
// in a suit (ace low A-2-3 or high Q-K-A, not around the corner). Going out scores the cards left in everyone else's hand
// (ace 1, 2-10 face value, J/Q/K 10). First to the target (100) wins the match.
import { deck52, RANKS } from "./deck.js";

export const TARGET = 100;
const RUN = "A23456789TJQKA"; // index 0 = ace low, 13 = ace high
export const points = (c) => (c[0] === "A" ? 1 : "TJQK".includes(c[0]) ? 10 : +c[0]);
const handSize = (n) => (n <= 2 ? 10 : n <= 4 ? 7 : 6);

export function meldType(cards) {
  if (cards.length < 3 || new Set(cards).size !== cards.length) return null;
  if (cards.length <= 4 && cards.every((c) => c[0] === cards[0][0]) && new Set(cards.map((c) => c[1])).size === cards.length) return "set";
  if (!cards.every((c) => c[1] === cards[0][1])) return null;
  for (const aceHigh of [false, true]) {
    const idx = cards.map((c) => (c[0] === "A" ? (aceHigh ? 13 : 0) : RUN.indexOf(c[0]))).sort((a, b) => a - b);
    if (idx.every((v, k) => k === 0 || v === idx[k - 1] + 1)) return "run";
  }
  return null;
}
export function sortMeld(cards) {
  if (meldType(cards) !== "run") return cards.slice().sort((a, b) => "SHDC".indexOf(a[1]) - "SHDC".indexOf(b[1]));
  const high = cards.some((c) => c[0] === "K") && cards.some((c) => c[0] === "A");
  const k = (c) => (c[0] === "A" ? (high ? 13 : 0) : RUN.indexOf(c[0]));
  return cards.slice().sort((a, b) => k(a) - k(b));
}

export function create(pids, opts, rand) {
  return {
    game: "rummy", rand, seats: pids.map((pid) => ({ pid, hand: [], score: 0, last: "" })), dealer: Math.floor(rand() * pids.length),
    phase: "", turn: -1, turnSeq: 0, stock: [], discard: [], melds: [], took: null, handNo: 0, target: opts.target || TARGET,
    done: false, holdUntil: 0, pending: "", events: [], lastResult: null, finishedAt: 0, meldSeq: 0,
  };
}
const setTurn = (t, i) => { t.turn = i; t.turnSeq++; };
const handSort = (h) => h.sort((a, b) => "SHDC".indexOf(a[1]) - "SHDC".indexOf(b[1]) || RANKS.indexOf(a[0]) - RANKS.indexOf(b[0]));
function deal(t) {
  t.handNo++; const n = t.seats.length; t.dealer = (t.dealer + 1) % n;
  const d = deck52(t.rand), k = handSize(n);
  for (const s of t.seats) { s.hand = handSort(d.splice(0, k)); s.last = ""; }
  t.discard = [d.pop()]; t.stock = d; t.melds = []; t.took = null; t.lastResult = null; t.turnovers = 0;
  t.phase = "draw"; setTurn(t, (t.dealer + 1) % n);
}
export const begin = (t) => deal(t);

export function legal(t, i) {
  if (t.done || t.turn !== i || t.holdUntil) return null;
  if (t.phase === "draw") return { phase: "draw", stock: t.stock.length > 0 || t.discard.length > 1, discard: t.discard.length > 0, top: t.discard[t.discard.length - 1] || null };
  return { phase: "meld", took: t.took, hand: t.seats[i].hand.length };
}

export function act(t, i, m, now) {
  const L = legal(t, i); if (!L) return false;
  const s = t.seats[i], n = t.seats.length;
  if (L.phase === "draw") {
    if (m.a === "stock") {
      if (!t.stock.length) {
        if (t.discard.length <= 1) return false;
        if (++t.turnovers > 2) return blocked(t, i, now); // the stock ran out three times: the hand ends, nobody scores
        const top = t.discard.pop(); t.stock = t.discard.reverse(); t.discard = [top];
      }
      s.hand.push(t.stock.pop()); t.took = null; s.last = "Drew from the stock";
    } else if (m.a === "take") {
      if (!t.discard.length) return false; const c = t.discard.pop(); s.hand.push(c); t.took = c; s.last = "Took the discard";
    } else return false;
    handSort(s.hand); t.phase = "meld"; t.turnSeq++; return true;
  }
  if (m.a === "meld") {
    const cards = Array.isArray(m.cards) ? m.cards.filter((c) => s.hand.includes(c)) : [];
    if (cards.length !== (m.cards || []).length || !meldType(cards)) return false;
    for (const c of cards) s.hand.splice(s.hand.indexOf(c), 1);
    t.melds.push({ id: ++t.meldSeq, owner: i, cards: sortMeld(cards) }); s.last = "Laid a meld";
    return afterLay(t, i, now);
  }
  if (m.a === "layoff") {
    const c = m.card; if (!s.hand.includes(c)) return false;
    const target = m.meld ? t.melds.find((x) => x.id === Number(m.meld)) : t.melds.find((x) => meldType([...x.cards, c]));
    if (!target || !meldType([...target.cards, c])) return false;
    s.hand.splice(s.hand.indexOf(c), 1); target.cards = sortMeld([...target.cards, c]); s.last = "Laid off a card";
    return afterLay(t, i, now);
  }
  if (m.a === "discard") {
    const c = m.card; if (!s.hand.includes(c)) return false;
    if (c === t.took && s.hand.length > 1) return false; // standard rule: not the card you just took from the discard pile
    s.hand.splice(s.hand.indexOf(c), 1); t.discard.push(c); s.last = "Discarded"; t.took = null;
    if (!s.hand.length) return goOut(t, i, now);
    t.phase = "draw"; setTurn(t, (i + 1) % n); return true;
  }
  return false;
}
function blocked(t, i, now) {
  t.lastResult = { seat: -1, gained: 0, left: t.seats.map((s) => s.hand.length), text: "The stock ran out · no score this hand" };
  setTurn(t, -1); t.phase = "scored"; t.holdUntil = now + 4500; t.pending = "next"; return true;
}
function afterLay(t, i, now) { t.turnSeq++; if (!t.seats[i].hand.length) return goOut(t, i, now); return true; }

function goOut(t, i, now) {
  const gained = t.seats.reduce((a, s, j) => a + (j === i ? 0 : s.hand.reduce((x, c) => x + points(c), 0)), 0);
  t.seats[i].score += gained; t.seats[i].last = "Went out!";
  t.lastResult = { seat: i, gained, left: t.seats.map((s) => s.hand.length) };
  t.events.push({ k: "goout", seat: i, text: `Rummy! +${gained}` });
  setTurn(t, -1);
  if (t.seats.some((s) => s.score >= t.target)) { t.done = true; t.finishedAt = now; t.phase = "over"; return true; }
  t.phase = "scored"; t.holdUntil = now + 4500; t.pending = "next"; return true;
}

export function step(t, now) {
  if (!t.holdUntil || now < t.holdUntil) return;
  t.holdUntil = 0; const p = t.pending; t.pending = "";
  if (p === "next") deal(t);
}

export function auto(t, i) {
  const L = legal(t, i); if (!L) return null;
  if (L.phase === "draw") return L.stock ? { a: "stock" } : { a: "take" };
  const h = t.seats[i].hand, pick = h.filter((c) => c !== t.took || h.length === 1).sort((a, b) => points(b) - points(a))[0];
  return { a: "discard", card: pick };
}

export function standing(t) { return t.seats.map((s, i) => ({ seat: i, pid: s.pid, score: s.score })); }
export function result(t) { const best = t.seats.reduce((b, s, i) => (s.score > t.seats[b].score ? i : b), 0); return { seat: best, score: t.seats[best].score, finishedAt: t.finishedAt }; }
export function publicView(t) {
  return {
    game: "rummy", phase: t.phase, dealer: t.dealer, turn: t.turn, top: t.discard[t.discard.length - 1] || null, stock: t.stock.length, melds: t.melds,
    handNo: t.handNo, target: t.target, lastResult: t.lastResult,
    seats: t.seats.map((s) => ({ pid: s.pid, n: s.hand.length, score: s.score, last: s.last })),
  };
}
export function privateView(t, i) { return { hand: t.seats[i].hand, legal: legal(t, i) }; }
