// Regression: on the live bar, "Next question coming up…" with an empty card and no questions (a fresh Durable Object stayed
// "idle" until a TV page said hello, so a phone or the back-office mirror that connected first saw nothing).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, mulberry32 } from "../src/engine.js";
import { bundledBank } from "../src/bank.js";

const raw = JSON.parse(readFileSync(new URL("../data/questions.json", import.meta.url), "utf8"));
const T0 = Date.UTC(2026, 10, 27, 0, 0, 0);

for (const requireApproval of [false, true]) {
  test(`a fresh bar game starts a real question when asked (REQUIRE_APPROVAL ${requireApproval ? "on" : "off"})`, () => {
    const bank = bundledBank(raw, requireApproval);
    const g = new Game({ kind: "bar", bank, rnd: mulberry32(3), roomId: "bar" });
    assert.equal(g.phase, "idle");
    assert.equal(g.ensureBarRunning(T0), true);
    assert.equal(g.phase, "question");
    assert.ok(g.publicQ()?.prompt, "a question with text is up");
    assert.equal(g.ensureBarRunning(T0 + 1), false, "does nothing once running");
  });
}
test("empty-string env vars load the full bundled bank", () => {
  const b = bundledBank(raw, String("") === "1");
  assert.ok(b.mc.length > 50);
});
test("ensureBarRunning never touches a room game", () => {
  const g = new Game({ kind: "room", bank: bundledBank(raw, false), rnd: mulberry32(3), roomId: "karaoke-20", code: "HOPS" });
  assert.equal(g.ensureBarRunning(T0), false);
  assert.equal(g.phase, "welcome");
});
