import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadBank, cleanBank, bundledBank, clipCount } from "../src/bank.js";

const bundled = JSON.parse(readFileSync(new URL("../data/questions.json", import.meta.url), "utf8"));
const count = (b) => Object.values(b).reduce((n, a) => n + a.length, 0);
const ENV = { BACKOFFICE_URL: "https://bo.test/", TRIVIA_SERVICE_TOKEN: "tok", REQUIRE_APPROVAL: "1" };
const remote = { mc: [{ id: "mc1", genre: "history", q: "Q?", answer: "A", wrong: ["b", "c", "d"], video: { url: "https://cdn.test/c.mp4", secs: 9, host: { id: "gi", name: "Staff Sergeant Gold" } } }, { id: "mc2", genre: "local", local: true, q: "Q2?", answer: "A", wrong: ["b", "c", "d"] }] };
const ok = (body) => async (url, init) => { ok.last = { url, init }; return new Response(JSON.stringify(body), { status: 200 }); };

test("approved bank comes from the back office with the service token", async () => {
  const r = await loadBank(ENV, bundled, null, ok({ bank: remote }));
  assert.equal(r.source, "backoffice"); assert.equal(count(r.bank), 2); assert.equal(clipCount(r.bank), 1);
  assert.equal(ok.last.url, "https://bo.test/api/trivia/service/bank");
  assert.equal(ok.last.init.headers.authorization, "Bearer tok");
});

test("unreachable or bad answers fall back: last good copy first, then the bundled bank without unreviewed questions", async () => {
  const good = await loadBank(ENV, bundled, null, ok({ bank: remote }));
  for (const f of [async () => { throw new Error("down"); }, async () => new Response("no", { status: 401 }), ok({ bank: { mc: "nope" } }), ok({})]) {
    const r = await loadBank(ENV, bundled, good, f); assert.equal(r.source, "last-good"); assert.equal(r.bank, good.bank);
  }
  const first = await loadBank(ENV, bundled, null, async () => { throw new Error("down"); });
  assert.equal(first.source, "bundled");
  assert.equal(count(first.bank), 656 - 115, "REQUIRE_APPROVAL=1 leaves out the 115 unreviewed local questions");
  assert.ok(Object.values(first.bank).flat().every((q) => !q.review && !q.local));
});

test("without the back office settings, the bundled bank is used (all of it unless approval is required)", async () => {
  const r = await loadBank({}, bundled, null, async () => { throw new Error("should not be called"); });
  assert.equal(r.source, "bundled"); assert.equal(count(r.bank), 656);
  assert.equal(count(bundledBank(bundled, true)), 541);
});

test("bank validation: sections must be arrays of questions with ids; non-https clips are dropped", () => {
  assert.equal(cleanBank(null), null); assert.equal(cleanBank({}), null, "empty bank is refused");
  assert.equal(cleanBank({ mc: [{ genre: "x" }] }), null);
  const b = cleanBank({ mc: [{ id: "a", genre: "g", q: "q", video: { url: "http://x.test/a.mp4" } }, { id: "b", genre: "g", q: "q", video: { url: "https://x.test/a.mp4" } }] });
  assert.equal(b.mc[0].video, undefined); assert.equal(b.mc[1].video.url, "https://x.test/a.mp4"); assert.deepEqual(b.tf, []);
});

test("bank: uses the BACKOFFICE service binding when present (custom fetchFn still wins)", async () => {
  let bound = 0, plain = 0;
  const env = {
    BACKOFFICE_URL: "https://bo.test/", TRIVIA_SERVICE_TOKEN: "tok", REQUIRE_APPROVAL: "1",
    BACKOFFICE: { fetch: async (req) => { bound++; assert.equal(new URL(req.url).pathname, "/api/trivia/service/bank"); assert.equal(req.headers.get("authorization"), "Bearer tok"); return new Response(JSON.stringify({ bank: remote })); } },
  };
  const r = await loadBank(env, bundled);
  assert.equal(bound, 1); assert.equal(r.source, "backoffice"); assert.equal(r.bank.mc.length, 2);
  const custom = async () => { plain++; return new Response(JSON.stringify({ bank: remote })); };
  const r2 = await loadBank(env, bundled, null, custom);
  assert.equal(plain, 1); assert.equal(bound, 1); assert.equal(r2.source, "backoffice");
});
