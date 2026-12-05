// GravCap Quickfire breaks (video commercial / Rewards Club ad) and the back office TV feed (ticker).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Game, mulberry32, FORMATS } from "../src/engine.js";
import { bundledBank } from "../src/bank.js";
import { BreakPlan, breakConfig } from "../src/breaks.js";
import { loadFeed, cleanFeed, feedUrl, resetFeedCache, EMPTY_FEED, FEED_TTL_MS } from "../src/tvfeed.js";

const raw = JSON.parse(readFileSync(new URL("../data/questions.json", import.meta.url), "utf8"));
const T0 = Date.UTC(2026, 10, 27, 1, 0, 0);
const REWARDS = { headline: "Join the GravCap Rewards Club", join_url: "https://bo.example.com/rewards", benefits: ["Points add up to discounts", "A birthday coupon"] };
const ADVERT = { headline: "Your business on our TVs", body: "Reach local customers at GravCap.", cta: "Scan to learn more", join_url: "https://bo.example.com/advertise" };
const feed = (breaks) => ({ breaks, rewards: REWARDS, advertise: ADVERT });

/** Play the bar loop: let every deadline pass, and record the phases. */
function run(g, plan, from, steps) {
  let now = from; const seen = [];
  for (let i = 0; i < steps; i++) { now = g.deadline; g.tick(now); seen.push(g.phase === "break" ? `break:${g.brk.kind}` : g.phase); }
  return { seen, now };
}

test("breakConfig: off unless enabled; clamps; drops non-https videos", () => {
  assert.equal(breakConfig(null), null);
  assert.equal(breakConfig(feed({ enabled: false, every: 5 })), null);
  const c = breakConfig(feed({ enabled: true, every_mode: "questions", every: 1, secs: 500, videos: [{ url: "http://x.com/a.mp4" }, { url: "https://cdn.example.com/a.mp4", secs: 15, sound: true }] }));
  assert.equal(c.every, 3); assert.equal(c.secs, 120);
  assert.deepEqual(c.videos.map((v) => [v.url, v.secs, v.sound]), [["https://cdn.example.com/a.mp4", 15, true]]);
  assert.equal(c.rewards.join_url, REWARDS.join_url);
  assert.equal(breakConfig({ breaks: { enabled: true }, rewards: { join_url: "javascript:x" } }).rewards.join_url, null);
});

test("breaks alternate video, rewards ad, next video; with no video every break is the rewards ad", () => {
  const p = new BreakPlan({ qr: (u) => `<svg>${u}</svg>` });
  p.setConfig(breakConfig(feed({ enabled: true, every: 3, secs: 30, videos: [{ id: "a", title: "A", url: "https://c.example.com/a.mp4", secs: 12 }, { id: "b", title: "B", url: "https://c.example.com/b.mp4" }] })), T0);
  const kinds = [];
  for (let q = 1; q <= 15; q++) { p.onQuestionDone(T0 + q); const b = p.take(T0 + q); if (b) kinds.push(b.kind === "video" ? `${b.title}:${b.secs}:${b.loop}` : `rewards:${b.secs}`); }
  assert.deepEqual(kinds, ["A:12:false", "rewards:30", "B:30:true", "rewards:30", "A:12:false"]);
  const p2 = new BreakPlan({ qr: (u) => `<svg>${u}</svg>` });
  p2.setConfig(breakConfig(feed({ enabled: true, every: 3, secs: 20 })), T0);
  const all = [];
  for (let q = 1; q <= 9; q++) { p2.onQuestionDone(T0); const b = p2.take(T0); if (b) all.push(b); }
  assert.deepEqual(all.map((b) => b.kind), ["rewards", "rewards", "rewards"]);
  assert.equal(all[0].qr, "<svg>https://bo.example.com/rewards</svg>");
  assert.deepEqual(all[0].benefits, REWARDS.benefits);
});

test("'every N minutes' counts from the end of the last break; turning breaks off stops them", () => {
  const p = new BreakPlan();
  p.setConfig(breakConfig(feed({ enabled: true, every_mode: "minutes", every: 10, secs: 30 })), T0);
  p.onQuestionDone(T0 + 9 * 60000); assert.equal(p.take(T0 + 9 * 60000), null);
  p.onQuestionDone(T0 + 10 * 60000); const b = p.take(T0 + 10 * 60000); assert.equal(b.kind, "rewards");
  assert.equal(p.take(T0 + 20 * 60000), null, "10 minutes after the break *ended*, not started");
  assert.ok(p.take(T0 + 20 * 60000 + 31000));
  p.setConfig(null, T0); p.onQuestionDone(T0 + 99 * 60000); assert.equal(p.take(T0 + 99 * 60000), null);
});

test("the bar game pauses for a break between questions, then resumes with the next question; scores and players carry on", () => {
  const g = new Game({ kind: "bar", bank: bundledBank(raw, false), rnd: mulberry32(7), roomId: "bar" });
  const plan = new BreakPlan(); g.breakPlan = plan;
  plan.setConfig(breakConfig(feed({ enabled: true, every: 3, secs: 25, videos: [{ id: "v", title: "Holiday", url: "https://c.example.com/h.mp4", secs: 15, sound: true }] })), T0);
  g.join("p1", "Jo", null, T0); g.ensureBarRunning(T0);
  // Jo answers the first question right
  const q = g.q; g.answer("p1", q.correct, T0 + 1000);
  const { seen, now } = run(g, plan, T0, 6);
  assert.deepEqual(seen, ["reveal", "question", "reveal", "question", "reveal", "break:video"]);
  assert.equal(g.q, null);
  const tv = g.tvView(now);
  assert.equal(tv.phase, "break"); assert.equal(tv.brk.kind, "video"); assert.equal(tv.brk.sound, true); assert.equal(tv.q, null);
  assert.equal(g.deadline - now, 15000, "a video break lasts the video's own length");
  const pv = g.playerView("p1", now); assert.equal(pv.phase, "break"); assert.ok(pv.you.score > 0, "points are safe during the break");
  assert.equal(g.answer("p1", 0, now + 10).error, "Not taking answers right now.");
  const after = run(g, plan, now, 1);
  assert.equal(g.phase, "question"); assert.ok(g.q?.prompt); assert.equal(g.tvView(after.now).brk, null);
  // next break is the rewards ad, at the break length
  const r2 = run(g, plan, after.now, 6);
  assert.equal(r2.seen.at(-1), "break:rewards"); assert.equal(g.deadline - r2.now, 25000);
  assert.ok(g.barBoard(r2.now).today.some((x) => x.name === "Jo"), "the day's leaderboard survives the break");
});

test("room games never take breaks", () => {
  const g = new Game({ kind: "room", bank: bundledBank(raw, false), rnd: mulberry32(2), roomId: "party-30", code: "HOPS" });
  assert.equal(g.breakPlan, undefined);
  g.configure({ mode: "solo", rounds: [{ format: "classic", count: 3 }] }); g.join("p1", "Al", null, T0); g.start(T0);
  const seen = []; let now = T0; for (let i = 0; i < 12 && g.deadline; i++) { now = g.deadline; g.tick(now); seen.push(g.phase); }
  assert.ok(!seen.includes("break"));
  assert.ok(FORMATS.bar);
});

test("feed: URL from TV_FEED_URL or BACKOFFICE_URL; cached a minute; last good copy kept when the back office is down; empty with none", async () => {
  assert.equal(feedUrl({}), "");
  assert.equal(feedUrl({ BACKOFFICE_URL: "https://bo.example.com/" }), "https://bo.example.com/api/public/tv-feed");
  assert.equal(feedUrl({ TV_FEED_URL: "https://x.example.com/f", BACKOFFICE_URL: "https://bo.example.com" }), "https://x.example.com/f");
  assert.equal(feedUrl({ TV_FEED_URL: "http://insecure.example.com/f" }), "");
  resetFeedCache();
  assert.equal(await loadFeed({}), EMPTY_FEED);
  let calls = 0, fail = false;
  const body = { ticker: { items: [{ kind: "food", title: "Taco Tuesday", price: "$3", when: "Today" }, { kind: "event", title: "Open Mic", when: "Tonight 8 PM", tag: "Free" }, { kind: "bogus", title: "" }] }, breaks: { enabled: true }, rewards: REWARDS };
  const fetcher = async () => { calls++; if (fail) throw new Error("down"); return new Response(JSON.stringify(body)); };
  const env = { TV_FEED_URL: "https://bo.example.com/api/public/tv-feed" };
  const f1 = await loadFeed(env, { now: T0, fetcher });
  assert.deepEqual(f1.ticker.items.map((i) => i.title), ["Taco Tuesday", "Open Mic"]);
  await loadFeed(env, { now: T0 + 1000, fetcher }); assert.equal(calls, 1, "cached");
  fail = true;
  const f2 = await loadFeed(env, { now: T0 + FEED_TTL_MS + 1, fetcher }); assert.equal(calls, 2); assert.equal(f2, f1, "last good copy");
  await loadFeed(env, { now: T0 + FEED_TTL_MS + 2000, fetcher }); assert.equal(calls, 2, "doesn't hammer a down back office");
  resetFeedCache();
  const f3 = await loadFeed(env, { now: T0, fetcher }); assert.deepEqual(f3.ticker.items, []); assert.equal(f3.breaks, null);
  assert.deepEqual(cleanFeed({ ticker: { items: [{ title: "x".repeat(200), kind: "event" }] } }).ticker.items[0].title.length, 60);
});

test("feed: uses the BACKOFFICE service binding when present (custom fetcher still wins)", async () => {
  resetFeedCache();
  let bound = 0, plain = 0;
  const body = { ticker: { items: [{ kind: "drink", title: "IPA Pints", price: "$4", when: "Today" }] } };
  const env = {
    TV_FEED_URL: "https://gravcap-backoffice.gravcapbrewing.workers.dev/api/public/tv-feed",
    BACKOFFICE: { fetch: async (req) => { bound++; assert.equal(new URL(req.url).pathname, "/api/public/tv-feed"); return new Response(JSON.stringify(body)); } },
  };
  const feed = await loadFeed(env, { now: T0 });
  assert.equal(bound, 1);
  assert.equal(plain, 0);
  assert.deepEqual(feed.ticker.items.map((i) => i.title), ["IPA Pints"]);
  resetFeedCache();
  bound = 0;
  const custom = async () => { plain++; return new Response(JSON.stringify({ ticker: { items: [{ title: "Via fetcher" }] } })); };
  const f2 = await loadFeed(env, { now: T0, fetcher: custom });
  assert.equal(plain, 1);
  assert.equal(bound, 0);
  assert.equal(f2.ticker.items[0].title, "Via fetcher");
});

const kindsOf = (p, n) => { const out = []; for (let q = 1; q <= n; q++) { p.onQuestionDone(T0 + q); const b = p.take(T0 + q); if (b) out.push(b.kind === "video" ? b.title : b.kind); } return out; };
const VIDS = [{ id: "a", title: "A", url: "https://c.example.com/a.mp4" }, { id: "b", title: "B", url: "https://c.example.com/b.mp4" }];

test("rotation: video, rewards and the 'Advertise here' ad take turns in the owner's order; videos rotate within their turn", () => {
  const mk = (b) => { const p = new BreakPlan({ qr: (u) => `<svg>${u}</svg>` }); p.setConfig(breakConfig(feed({ enabled: true, every: 3, secs: 30, ...b })), T0); return p; };
  assert.deepEqual(kindsOf(mk({ videos: VIDS, rotation: ["video", "rewards", "advertise"] }), 18), ["A", "rewards", "advertise", "B", "rewards", "advertise"]);
  assert.deepEqual(kindsOf(mk({ videos: VIDS, rotation: ["advertise", "video", "rewards"] }), 12), ["advertise", "A", "rewards", "advertise"]);
  const p = mk({ videos: VIDS, rotation: ["video", "rewards", "advertise"] });
  const brks = []; for (let q = 1; q <= 9; q++) { p.onQuestionDone(T0 + q); const b = p.take(T0 + q); if (b) brks.push(b); }
  const ad = brks[2];
  assert.equal(ad.kind, "advertise"); assert.equal(ad.headline, ADVERT.headline); assert.equal(ad.body, ADVERT.body); assert.equal(ad.cta, "Scan to learn more");
  assert.equal(ad.join_url, ADVERT.join_url); assert.equal(ad.qr, "<svg>https://bo.example.com/advertise</svg>"); assert.equal(ad.secs, 30);
});

test("rotation: switched-off types and empty ones (no video, no advertise link) are skipped; nothing left means no breaks; an older back office keeps video/rewards", () => {
  const mk = (b, extra = {}) => { const p = new BreakPlan(); p.setConfig(breakConfig({ ...feed({ enabled: true, every: 3, secs: 20, ...b }), ...extra }), T0); return p; };
  assert.deepEqual(kindsOf(mk({ rotation: ["video", "rewards", "advertise"] }), 9), ["rewards", "advertise", "rewards"], "no video: its turn is skipped");
  assert.deepEqual(kindsOf(mk({ videos: VIDS, rotation: ["video", "advertise"] }), 9), ["A", "advertise", "B"], "rewards switched off");
  assert.deepEqual(kindsOf(mk({ rotation: ["advertise"] }), 9), ["advertise", "advertise", "advertise"]);
  assert.deepEqual(kindsOf(mk({ rotation: ["advertise"] }, { advertise: { headline: "x" } }), 9), [], "no advertise link: nothing to show");
  assert.deepEqual(kindsOf(mk({ videos: VIDS, rotation: [] }), 9), [], "everything switched off");
  assert.deepEqual(kindsOf(mk({ videos: VIDS }), 12), ["A", "rewards", "B", "rewards"], "no rotation in the feed = the original video / rewards alternation");
  assert.deepEqual(breakConfig(feed({ enabled: true, rotation: ["advertise", "x", "advertise", "video"] })).rotation, ["advertise", "video"]);
  assert.equal(breakConfig({ breaks: { enabled: true }, advertise: { join_url: "javascript:x" } }).advertise.join_url, null);
});

test("the advertise break reaches the TV and phones like any other break, and the page code escapes owner text", async () => {
  const g = new Game({ kind: "bar", bank: bundledBank(raw, false), rnd: mulberry32(9), roomId: "bar" });
  const plan = new BreakPlan({ qr: () => "<svg>qr</svg>" }); g.breakPlan = plan;
  plan.setConfig(breakConfig(feed({ enabled: true, every: 3, secs: 22, rotation: ["advertise"] })), T0);
  g.join("p1", "Jo", null, T0); g.ensureBarRunning(T0);
  const { now } = run(g, plan, T0, 6);
  const tv = g.tvView(now);
  assert.equal(tv.phase, "break"); assert.equal(tv.brk.kind, "advertise"); assert.equal(g.deadline - now, 22000);
  assert.equal(g.playerView("p1", now).phase, "break");
  const src = readFileSync(new URL("../public/js/tv-extras.js", import.meta.url), "utf8");
  assert.match(src, /b\.kind === "advertise"/); assert.match(src, /esc\(b\.headline\)/); assert.match(src, /esc\(b\.body\)/); assert.match(src, /esc\(b\.cta\)/);
  assert.match(readFileSync(new URL("../public/js/break-phone.js", import.meta.url), "utf8"), /advertise/);
  assert.deepEqual(cleanFeed({ advertise: { headline: "H" } }).advertise, { headline: "H" });
  assert.equal(cleanFeed({}).advertise, null);
});

test("feed: an event's details (for the phone ticker sheet) are cleaned and kept; other items get none; non-https ticket links dropped", () => {
  const f = cleanFeed({ ticker: { items: [
    { kind: "event", title: "Dueling Pianos", when: "Tomorrow 5 PM", info: { id: 7, when_long: "Friday, Nov 27 · 5 PM", desc: "Two   pianos.\n" + "x".repeat(500), doors: "4 PM", price: "From $15", url: "https://bo.example.com/tickets/event?e=dp" } },
    { kind: "event", title: "Bar Trivia", when: "Thu", info: { id: "nope", url: "javascript:alert(1)" } },
    { kind: "drink", title: "IPA Pints", price: "$4", info: { desc: "ignored" } },
  ] } }).ticker.items;
  assert.equal(f[0].info.id, 7); assert.equal(f[0].info.desc.length, 400); assert.ok(f[0].info.desc.startsWith("Two pianos.")); assert.equal(f[0].info.url, "https://bo.example.com/tickets/event?e=dp"); assert.equal(f[0].info.price, "From $15");
  assert.equal(f[1].info.id, null); assert.equal(f[1].info.url, "");
  assert.equal(f[2].info, undefined);
});

test("add to calendar: cleanFeed keeps start/end/place and only a real Google Calendar link; the .ics has Eastern-correct instants, venue and a 2h default end", async () => {
  const { eventIcs, findEvent } = await import("../src/ics.js");
  const f = cleanFeed({ ticker: { items: [
    { kind: "event", title: "Dueling Pianos, Live", when: "Fri", info: { id: 7, desc: "Two pianos; one night.", start: "2026-12-04T00:00:00.000Z", end: null, place: "GravCap Brewing, 14 N. Washington Street, Oxford, MI 48371", google: "https://calendar.google.com/calendar/render?action=TEMPLATE&text=x" } },
    { kind: "event", title: "Bad", when: "Sat", info: { id: 8, start: "nonsense", google: "https://evil.example.com/calendar/render?x=1" } },
  ] } }).ticker.items;
  assert.equal(f[0].info.start, "2026-12-04T00:00:00.000Z"); assert.equal(f[0].info.end, ""); assert.ok(f[0].info.google.startsWith("https://calendar.google.com/calendar/render?"));
  assert.equal(f[1].info.start, ""); assert.equal(f[1].info.google, "");
  assert.equal(findEvent(f, 7).title, "Dueling Pianos, Live"); assert.equal(findEvent(f, 99), null);
  const ics = eventIcs(f[0], new Date("2026-11-27T05:00:00Z"));
  assert.ok(ics.includes("DTSTART:20261204T000000Z") && ics.includes("DTEND:20261204T020000Z"), "7 PM EST start, 2 hours later when no end");
  assert.ok(ics.includes("SUMMARY:Dueling Pianos\\, Live") && ics.includes("LOCATION:GravCap Brewing\\, 14 N. Washington Street\\, Oxford\\, MI 48371") && ics.includes("DESCRIPTION:Two pianos\\; one night."));
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.endsWith("END:VCALENDAR\r\n"));
});

test("tvView lists commercial URLs so TVs can preload them before a break; player view does not", () => {
  const g = new Game({ kind: "bar", bank: bundledBank(raw, false), rnd: mulberry32(7), roomId: "bar" });
  const plan = new BreakPlan(); g.breakPlan = plan;
  plan.setConfig(breakConfig(feed({
    enabled: true, every: 3, secs: 30,
    videos: [
      { id: "a", title: "A", url: "https://c.example.com/a.mp4", secs: 12 },
      { id: "b", title: "B", url: "https://c.example.com/b.mp4" },
      { id: "a2", title: "A again", url: "https://c.example.com/a.mp4" },
    ],
  })), T0);
  assert.deepEqual(plan.videoUrls(), ["https://c.example.com/a.mp4", "https://c.example.com/b.mp4"]);
  const sched = breakConfig({ breaks: { enabled: true, mode: "timed", schedule: [
    { type: "video", id: "v1", url: "https://c.example.com/sched.mp4", freq: "30m", secs: 20 },
    { type: "rewards", freq: "1h" },
  ] }, rewards: REWARDS });
  const p2 = new BreakPlan(); p2.setConfig(sched, T0);
  assert.deepEqual(p2.videoUrls(), ["https://c.example.com/sched.mp4"]);
  g.join("p1", "Jo", null, T0); g.ensureBarRunning(T0);
  const tv = g.tvView(T0);
  assert.deepEqual(tv.brkVideos, ["https://c.example.com/a.mp4", "https://c.example.com/b.mp4"]);
  assert.equal(g.playerView("p1", T0).brkVideos, undefined);
  plan.setConfig(null, T0);
  assert.equal(g.tvView(T0).brkVideos, undefined);
});
