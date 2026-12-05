// GravCap Saloon: Quickfire blackjack rules, shared by the SaloonRoom Durable Object (src/saloon.js) and the tests.
// Free play only: saloon chips have no cash value. Standard blackjack against one dealer: blackjack pays 3:2, the dealer stands on
// all 17s, the dealer peeks for blackjack, a player may hit, stand or double on the first two cards (no splits, no insurance).
export const MAX_PLAYERS = 24, HANDS = 8, ANTE = 50, BETS = [50, 100, 250], START_CHIPS = 1000, DECKS = 6;

/** The bet that will go on the line at the next deal: last chosen amount, default 50, never more than the stack. Below 50 chips, bet what they have. */
export function nextBet(chips, wager) {
  const n = Number(chips) || 0;
  if (n < 1) return 0;
  if (n < ANTE) return n;
  const want = BETS.includes(wager) ? wager : ANTE;
  return Math.min(want, n);
}
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K"];
export const SUITS = ["S", "H", "D", "C"];
export const COLORS = [
  ["#f0a92c", "#fae4b6"], ["#7cba3d", "#d6f0b4"], ["#ff6b9d", "#ffd0e0"], ["#e2553f", "#ffc9bd"], ["#4db2e0", "#cdeeff"], ["#a07ce0", "#e4d8ff"],
  ["#2fbfa0", "#c4f3e8"], ["#f07a2c", "#ffd8bd"], ["#e04d9a", "#ffd0ea"], ["#5a8cf0", "#d4e2ff"], ["#9bd14a", "#e6f6c8"], ["#d4553f", "#f8c8bc"],
  ["#38c4d8", "#c9f2f8"], ["#c27a3a", "#f3d8bd"], ["#f2b8c6", "#fff0f4"], ["#6fd08c", "#d2f5dc"], ["#ffcd5a", "#fff1c8"], ["#8f6ad8", "#e2d6fb"],
  ["#3fa7a0", "#cdeeea"], ["#e8905a", "#fde0cc"], ["#b0b8c0", "#eef1f4"], ["#c86b8d", "#f6d6e2"], ["#7f9cc0", "#dfe8f4"], ["#e0d040", "#fff6b8"],
];

/** A freshly shuffled shoe of `decks` decks. `rand` returns [0,1) (crypto-backed in the room, seeded in tests). */
export function makeShoe(rand = Math.random, decks = DECKS) {
  const shoe = [];
  for (let d = 0; d < decks; d++) for (const s of SUITS) for (const r of RANKS) shoe.push(r + s);
  for (let i = shoe.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [shoe[i], shoe[j]] = [shoe[j], shoe[i]]; }
  return shoe;
}
const rankVal = (c) => { const r = c[0]; return r === "A" ? 11 : "TJQK".includes(r) ? 10 : +r; };
/** Best total of a hand, and whether an ace is still counted as 11 (a "soft" hand). */
export function handValue(cards) {
  let total = 0, aces = 0;
  for (const c of cards) { total += rankVal(c); if (c[0] === "A") aces++; }
  while (total > 21 && aces) { total -= 10; aces--; }
  return { total, soft: aces > 0 };
}
export const isBlackjack = (cards) => cards.length === 2 && handValue(cards).total === 21;
/** The dealer draws to 17 and stands on every 17, soft 17 included. Returns the cards drawn. */
export function dealerDraws(dealer, draw) {
  const drawn = [];
  while (handValue(dealer).total < 17) { const c = draw(); dealer.push(c); drawn.push(c); }
  return drawn;
}
/** Settle one player hand. bet = what is on the line (the chosen bet, doubled after a double down). Returns { outcome, delta }. */
export function settle(player, dealer, bet) {
  const p = handValue(player).total, d = handValue(dealer).total;
  const pbj = isBlackjack(player), dbj = isBlackjack(dealer);
  if (p > 21) return { outcome: "bust", delta: -bet };
  if (pbj && dbj) return { outcome: "push", delta: 0 };
  if (pbj) return { outcome: "blackjack", delta: Math.floor(bet * 1.5) };
  if (dbj) return { outcome: "lose", delta: -bet };
  if (d > 21 || p > d) return { outcome: "win", delta: bet };
  if (p === d) return { outcome: "push", delta: 0 };
  return { outcome: "lose", delta: -bet };
}
/** Does the dealer check the hole card for blackjack before anyone plays? (upcard an ace or a ten-value card) */
export const dealerPeeks = (up) => up[0] === "A" || "TJQK".includes(up[0]);
