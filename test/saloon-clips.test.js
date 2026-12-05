import { test } from "node:test";
import assert from "node:assert/strict";
import { clipUrl, CLIPS } from "../public/saloon/ui.js";

test("idle stays a single loop", () => {
  for (let i = 0; i < 8; i++) assert.equal(clipUrl("idle"), "/saloon/clips/13-idle.mp4");
});

test("each spoken moment picks a, b or c and never repeats the same take back to back", () => {
  for (const name of Object.keys(CLIPS).filter((k) => k !== "idle")) {
    const base = CLIPS[name];
    const allowed = new Set([base, `${base}-b`, `${base}-c`].map((f) => `/saloon/clips/${f}.mp4`));
    const seen = new Set();
    let prev = "";
    for (let i = 0; i < 40; i++) {
      const url = clipUrl(name);
      assert.ok(allowed.has(url), url);
      assert.notEqual(url, prev);
      prev = url;
      seen.add(url);
    }
    assert.equal(seen.size, 3, `${name} never used all three takes`);
  }
});
