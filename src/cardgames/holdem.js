// Texas Hold'em (standard no-limit) for one Card Night pit. The Pit Boss button is the dealer button: blinds, rotation and who acts
// first are the standard rules. One standard all-in side pot structure; no other extras. Chips are free-play gravel chips.
import { deck52, evalHand, cmpHand, HAND_NAMES } from "./deck.js";

export const START_CHIPS = 10000;
export const BLINDS = [[100, 200], [200, 400]];

export function create(pids, opts, rand) {
  const t = {
    game: "holdem", rand, seats: pids.map((pid, i) => ({ pid, chips: (opts.chips && opts.chips[i]) || START_CHIPS, hole: [], bet: 0, total: 0, folded: false, allin: false, last: "" })),
    button: -1, blinds: BLINDS[0], board: [], deck: [], street: "", turn: -1, turnSeq: 0, currentBet: 0, minRaise: 0,
    needAct: [], canRaise: [], handNo: 0, lastHand: false, done: false, holdUntil: 0, events: [], result: null, showdown: null,
  };
  return t;
}

const live = (t) => t.seats.map((s, i) => i).filter((i) => t.seats[i].chips > 0 || t.seats[i].total > 0);
const inHand = (t) => t.seats.map((s, i) => i).filter((i) => t.seats[i].hole.length && !t.seats[i].folded);
const nextFrom = (t, i, pred) => { const n = t.seats.length; for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (pred(j)) return j; } return -1; };
const pot = (t) => t.seats.reduce((a, s) => a + s.total, 0);

export function startHand(t, now) {
  const players = t.seats.map((s, i) => i).filter((i) => t.seats[i].chips > 0);
  if (players.length < 2 || t.lastHand) { t.done = true; t.turn = -1; return; }
  if (t.blindsNext) { t.blinds = t.blindsNext; t.blindsNext = null; }
  t.handNo++; t.board = []; t.showdown = null; t.deck = deck52(t.rand);
  for (const s of t.seats) Object.assign(s, { hole: [], bet: 0, total: 0, folded: false, allin: false, last: "" });
  t.button = nextFrom(t, t.button < 0 ? t.seats.length - 1 : t.button, (j) => t.seats[j].chips > 0);
  const heads = players.length === 2;
  const sb = heads ? t.button : nextFrom(t, t.button, (j) => t.seats[j].chips > 0);
  const bb = nextFrom(t, sb, (j) => t.seats[j].chips > 0);
  for (const i of players) t.seats[i].hole = [t.deck.pop()];
  for (const i of players) t.seats[i].hole.push(t.deck.pop());
  post(t, sb, t.blinds[0]); post(t, bb, t.blinds[1]);
  t.seats[sb].last = "Small blind"; t.seats[bb].last = "Big blind";
  t.sb = sb; t.bb = bb; t.street = "pre"; t.currentBet = t.blinds[1]; t.minRaise = t.blinds[1];
  const canAct = (j) => !t.seats[j].folded && !t.seats[j].allin && t.seats[j].hole.length;
  t.needAct = players.filter(canAct); t.canRaise = t.needAct.slice();
  setTurn(t, nextFrom(t, bb, canAct));
  settleRound(t, now);
}
function post(t, i, amt) { const s = t.seats[i], a = Math.min(amt, s.chips); s.chips -= a; s.bet += a; s.total += a; if (!s.chips) s.allin = true; }
function setTurn(t, i) { t.turn = i; t.turnSeq++; }

export function legal(t, i) {
  const s = t.seats[i];
  if (t.done || t.turn !== i || t.holdUntil) return null;
  const toCall = Math.min(t.currentBet - s.bet, s.chips);
  const maxTo = s.bet + s.chips;
  const minTo = Math.min(maxTo, t.currentBet ? t.currentBet + t.minRaise : t.blinds[1]);
  const raise = t.canRaise.includes(i) && maxTo > t.currentBet;
  return { toCall, check: toCall === 0, raise, minTo, maxTo, currentBet: t.currentBet, bet: s.bet };
}

export function act(t, i, m, now) {
  const L = legal(t, i); if (!L) return false;
  const s = t.seats[i];
  const done = () => { t.needAct = t.needAct.filter((x) => x !== i); t.canRaise = t.canRaise.filter((x) => x !== i); };
  if (m.a === "fold") { if (L.check) return act(t, i, { a: "check" }, now); s.folded = true; s.last = "Fold"; done(); }
  else if (m.a === "check") { if (!L.check) return false; s.last = "Check"; done(); }
  else if (m.a === "call") { if (L.check) return act(t, i, { a: "check" }, now); post(t, i, L.toCall); s.last = s.allin ? "All in" : "Call"; done(); }
  else if (m.a === "raise" || m.a === "allin") {
    if (!L.raise) return m.a === "allin" ? act(t, i, { a: "call" }, now) : false;
    let to = m.a === "allin" ? L.maxTo : Math.floor(Number(m.to) || 0);
    if (to > L.maxTo) to = L.maxTo;
    if (to < L.minTo) { if (to !== L.maxTo) return false; }
    const inc = to - t.currentBet, wasBet = t.currentBet === 0;
    post(t, i, to - s.bet); done();
    if (inc >= t.minRaise) { // a full raise reopens the action for everyone still able to act
      t.minRaise = inc;
      const others = t.seats.map((x, j) => j).filter((j) => j !== i && t.seats[j].hole.length && !t.seats[j].folded && !t.seats[j].allin);
      t.needAct = others; t.canRaise = others.slice();
    } else { // a short all-in: players who still owe chips must respond, but it doesn't reopen raising for those who already acted
      for (let j = 0; j < t.seats.length; j++) if (j !== i && t.seats[j].hole.length && !t.seats[j].folded && !t.seats[j].allin && t.seats[j].bet < to && !t.needAct.includes(j)) t.needAct.push(j);
    }
    t.currentBet = Math.max(t.currentBet, to);
    s.last = s.allin ? "All in" : wasBet ? `Bet ${to.toLocaleString("en-US")}` : `Raise to ${to.toLocaleString("en-US")}`;
  } else return false;
  advance(t, i, now);
  return true;
}

export function auto(t, i) { const L = legal(t, i); return L && L.check ? { a: "check" } : { a: "fold" }; }

function advance(t, from, now) {
  const alive = inHand(t);
  if (alive.length === 1) return finishHand(t, now, alive[0]);
  const canAct = (j) => t.seats[j].hole.length && !t.seats[j].folded && !t.seats[j].allin;
  t.needAct = t.needAct.filter(canAct);
  if (t.needAct.length) { setTurn(t, nextFrom(t, from, (j) => t.needAct.includes(j))); return; }
  settleRound(t, now);
}

// Round over (or nobody can act): next street, or run the board out and show down.
function settleRound(t, now) {
  const canAct = (j) => t.seats[j].hole.length && !t.seats[j].folded && !t.seats[j].allin;
  if (t.needAct.length) return;
  const alive = inHand(t);
  if (alive.length === 1) return finishHand(t, now, alive[0]);
  for (const s of t.seats) s.bet = 0;
  t.currentBet = 0; t.minRaise = t.blinds[1];
  const actors = alive.filter(canAct);
  const deal = (n) => { t.deck.pop(); for (let k = 0; k < n; k++) t.board.push(t.deck.pop()); };
  if (t.street === "river") return showdown(t, now);
  if (t.street === "pre") { deal(3); t.street = "flop"; }
  else if (t.street === "flop") { deal(1); t.street = "turn"; }
  else if (t.street === "turn") { deal(1); t.street = "river"; }
  for (const s of t.seats) if (!s.folded && !s.allin && s.hole.length) s.last = "";
  if (actors.length < 2) return settleRound(t, now); // everyone (or all but one) is all in: deal the rest
  t.needAct = actors.slice(); t.canRaise = actors.slice();
  setTurn(t, nextFrom(t, t.button, (j) => t.needAct.includes(j)));
}

function showdown(t, now) {
  const alive = inHand(t);
  const score = new Map(alive.map((i) => [i, evalHand([...t.seats[i].hole, ...t.board])]));
  // side pots from each seat's total contribution
  const levels = [...new Set(t.seats.filter((s) => s.total > 0).map((s) => s.total))].sort((a, b) => a - b);
  let prev = 0; const won = new Map();
  for (const lvl of levels) {
    const contributors = t.seats.map((s, i) => i).filter((i) => t.seats[i].total >= lvl);
    const amount = t.seats.reduce((a, s) => a + Math.max(0, Math.min(s.total, lvl) - prev), 0);
    prev = lvl;
    const elig = contributors.filter((i) => score.has(i));
    if (!elig.length || !amount) continue;
    let best = []; for (const i of elig) { if (!best.length || cmpHand(score.get(i), score.get(best[0])) > 0) best = [i]; else if (cmpHand(score.get(i), score.get(best[0])) === 0) best.push(i); }
    const share = Math.floor(amount / best.length); let odd = amount - share * best.length;
    const order = []; let j = t.button; for (let k = 0; k < t.seats.length; k++) { j = (j + 1) % t.seats.length; if (best.includes(j)) order.push(j); }
    for (const w of order) { const add = share + (odd > 0 ? 1 : 0); if (odd > 0) odd--; won.set(w, (won.get(w) || 0) + add); }
  }
  for (const [i, amt] of won) t.seats[i].chips += amt;
  const winners = [...won.keys()];
  const top = winners.sort((a, b) => (won.get(b) - won.get(a)))[0];
  t.showdown = { winners, name: HAND_NAMES[score.get(top)[0]], amounts: Object.fromEntries(won), pot: pot(t) };
  t.events.push({ k: "showdown", seat: top, text: `${HAND_NAMES[score.get(top)[0]]}` });
  endHand(t, now, 5000);
}

function finishHand(t, now, winner) {
  const amount = pot(t);
  t.seats[winner].chips += amount;
  t.showdown = { winners: [winner], name: "", amounts: { [winner]: amount }, pot: amount };
  endHand(t, now, 2500);
}
function endHand(t, now, ms) {
  for (const s of t.seats) { s.total = 0; s.bet = 0; }
  t.turn = -1; t.turnSeq++; t.street = "done"; t.holdUntil = now + ms;
}

// After a hand's pause: the next hand, unless the heat clock ran out (lastHand) or one player has every chip.
export function step(t, now) {
  if (t.holdUntil && now >= t.holdUntil) { t.holdUntil = 0; startHand(t, now); }
}
export const begin = (t, now) => startHand(t, now);

export function standing(t) { return t.seats.map((s, i) => ({ seat: i, pid: s.pid, score: s.chips })); }

export function publicView(t) {
  return {
    game: "holdem", board: t.board, pot: pot(t) + (t.showdown ? 0 : 0), street: t.street, button: t.button, turn: t.turn, blinds: t.blinds, handNo: t.handNo,
    seats: t.seats.map((s) => ({ pid: s.pid, chips: s.chips, bet: s.bet, folded: s.folded, allin: s.allin, last: s.last, inHand: !!s.hole.length && !s.folded })),
    showdown: t.showdown ? { winners: t.showdown.winners, name: t.showdown.name, amounts: t.showdown.amounts, pot: t.showdown.pot } : null,
  };
}
export function privateView(t, i) { return { hole: t.seats[i].hole, legal: legal(t, i) }; }
