// GravCap Card Night shared deck helpers. Cards are two-character codes: rank (2-9, T, J, Q, K, A) + suit (S, H, D, C).
export const RANKS = "23456789TJQKA";
export const SUITS = "SHDC";
export const rankOf = (c) => c[0];
export const suitOf = (c) => c[1];
export const rv = (c) => RANKS.indexOf(c[0]) + 2; // 2..14 (ace high)

export function shuffle(arr, rand) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function deck52(rand) { const d = []; for (const s of SUITS) for (const r of RANKS) d.push(r + s); return shuffle(d, rand); }
export function deckEuchre(rand) { const d = []; for (const s of SUITS) for (const r of "9TJQKA") d.push(r + s); return shuffle(d, rand); }
export const nextSeat = (i, n) => (i + 1) % n;

// ---- poker hand evaluation: best 5 of up to 7 cards; returns a comparable array [category, ...kickers] ----
export const HAND_NAMES = ["High card", "Pair", "Two pair", "Three of a kind", "Straight", "Flush", "Full house", "Four of a kind", "Straight flush"];
function straightHigh(vals) { // vals: unique ranks descending
  const s = new Set(vals); if (s.has(14)) s.add(1);
  for (let hi = 14; hi >= 5; hi--) { let ok = true; for (let k = 0; k < 5; k++) if (!s.has(hi - k)) { ok = false; break; } if (ok) return hi; }
  return 0;
}
export function evalHand(cards) {
  const vals = cards.map(rv), bySuit = {};
  for (const c of cards) (bySuit[suitOf(c)] ||= []).push(rv(c));
  for (const s in bySuit) if (bySuit[s].length >= 5) {
    const sv = [...new Set(bySuit[s])].sort((a, b) => b - a), sh = straightHigh(sv);
    if (sh) return [8, sh];
  }
  const cnt = {}; for (const v of vals) cnt[v] = (cnt[v] || 0) + 1;
  const groups = Object.entries(cnt).map(([v, n]) => [n, +v]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const uniq = [...new Set(vals)].sort((a, b) => b - a);
  const kick = (excl, n) => uniq.filter((v) => !excl.includes(v)).slice(0, n);
  if (groups[0][0] === 4) return [7, groups[0][1], ...kick([groups[0][1]], 1)];
  const trips = groups.filter((g) => g[0] === 3).map((g) => g[1]), pairs = groups.filter((g) => g[0] === 2).map((g) => g[1]);
  if (trips.length && (trips.length > 1 || pairs.length)) return [6, trips[0], trips.length > 1 ? trips[1] : pairs[0]];
  for (const s in bySuit) if (bySuit[s].length >= 5) return [5, ...bySuit[s].sort((a, b) => b - a).slice(0, 5)];
  const sh = straightHigh(uniq); if (sh) return [4, sh];
  if (trips.length) return [3, trips[0], ...kick([trips[0]], 2)];
  if (pairs.length >= 2) return [2, pairs[0], pairs[1], ...kick([pairs[0], pairs[1]], 1)];
  if (pairs.length) return [1, pairs[0], ...kick([pairs[0]], 3)];
  return [0, ...uniq.slice(0, 5)];
}
export function cmpHand(a, b) { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; }
