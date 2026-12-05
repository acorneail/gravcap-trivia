import { test } from "node:test";
import assert from "node:assert/strict";
import { handValue, isBlackjack, settle, dealerDraws, makeShoe, dealerPeeks, ANTE, nextBet } from "../public/saloon/rules.js";

test("hand totals count aces as 11 until that would bust", () => {
  assert.deepEqual(handValue(["AS", "6H"]), { total: 17, soft: true });
  assert.deepEqual(handValue(["AS", "6H", "TD"]), { total: 17, soft: false });
  assert.equal(handValue(["AS", "AH", "9D"]).total, 21);
  assert.equal(handValue(["KS", "QH", "2D"]).total, 22);
  assert.ok(isBlackjack(["AS", "KD"])); assert.ok(!isBlackjack(["7S", "7D", "7H"]));
});

test("the dealer stands on all 17s, soft 17 included", () => {
  const soft17 = ["AS", "6H"]; assert.deepEqual(dealerDraws(soft17, () => "5C"), []);
  const d = ["TS", "6H"], deck = ["AC", "5D"]; const drawn = dealerDraws(d, () => deck.shift());
  assert.deepEqual(drawn, ["AC"]); assert.equal(handValue(d).total, 17);
});

test("payouts: blackjack 3:2, win even money, push zero, bust and double down", () => {
  assert.deepEqual(settle(["AS", "KD"], ["TS", "9H"], ANTE), { outcome: "blackjack", delta: 75 });
  assert.deepEqual(settle(["AS", "KD"], ["AH", "QH"], ANTE), { outcome: "push", delta: 0 });
  assert.deepEqual(settle(["TS", "9D"], ["AH", "QH"], ANTE), { outcome: "lose", delta: -50 });
  assert.deepEqual(settle(["TS", "9D"], ["TH", "8H"], ANTE), { outcome: "win", delta: 50 });
  assert.deepEqual(settle(["TS", "8D"], ["TH", "8H"], ANTE), { outcome: "push", delta: 0 });
  assert.deepEqual(settle(["TS", "5D", "9C"], ["TH", "6H", "KC"], ANTE), { outcome: "bust", delta: -50 }); // player busts first, loses even if the dealer busts
  assert.deepEqual(settle(["5S", "6D", "TC"], ["TH", "6H", "KC"], ANTE * 2), { outcome: "win", delta: 100 }); // doubled bet
});

test("a shoe is six full decks and the dealer peeks only under an ace or a ten", () => {
  const shoe = makeShoe(); assert.equal(shoe.length, 312); assert.equal(new Set(shoe).size, 52);
  assert.ok(dealerPeeks("AS") && dealerPeeks("QH") && !dealerPeeks("9C"));
});

test("next bet: default 50, keep the last choice, never more than the stack, all-in under 50", () => {
  assert.equal(nextBet(1000, 0), 50);
  assert.equal(nextBet(1000, 250), 250);
  assert.equal(nextBet(80, 250), 80);
  assert.equal(nextBet(40, 50), 40);
  assert.equal(nextBet(0, 50), 0);
  assert.deepEqual(settle(["AS", "KD"], ["TS", "9H"], 250), { outcome: "blackjack", delta: 375 });
  assert.deepEqual(settle(["TS", "9D"], ["TH", "8H"], 100), { outcome: "win", delta: 100 });
});
