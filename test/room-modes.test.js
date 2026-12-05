import { test, after } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
register("./hooks.mjs", import.meta.url);
const { GameRoom } = await import("../src/room.js");
const { FINAL_LINGER_MS, AFTER_HOURS_IDLE_MS } = await import("../src/nights.js");

const rooms = []; after(() => { for (const r of rooms) { clearTimeout(r.timer); r.timer = null; r.conns.clear(); } }); // no live timers left to hold the process open
const HOUR = 3600e3, MIN = 60e3;
function makeRoom(env = {}) {
  const calls = { alarms: [], store: new Map() };
  const ctx = { storage: { put: async (k, v) => calls.store.set(k, v), get: async (k) => calls.store.get(k), setAlarm: async (t) => calls.alarms.push(t), deleteAlarm: async () => calls.alarms.push(null) } };
  const room = new GameRoom(ctx, { HOST_PIN: "4321", ALARM_HEARTBEAT_SECS: "0", ...env });
  rooms.push(room); return { room, calls };
}
async function barRoom(setup = {}, env) {
  const h = makeRoom(env); await h.room.init("bar");
  h.room.nightsInfo = { nights: [], hours: null, source: "backoffice", at: Date.now() + 1e12, ...setup }; // schedule is injected: no network
  if (setup.hours) { h.room.barGame.phase = "idle"; h.room.barGame.q = null; h.room.barGame.deadline = null; } // as a freshly started room that already knows the hours
  return h;
}
const night = (o = {}) => ({ id: "n1", name: "Movie Night", format: "classic", genre: "movies", questions: 2, startMs: 0, endMs: 0, ...o });
const settle = (g, now) => { g.phase = "reveal"; g.deadline = now - 1; }; // an answer screen that has finished
const conn = (role = "player", pid = "pid-0000001") => ({ ws: { send() {} }, role, pid, ctrl: false, host: false });
const say = async (room, c, m) => room.onMessage(c, JSON.stringify(m));

test("no hours set: the bar loop is always running (the way it was)", async () => {
  const { room } = await barRoom();
  await room.syncMode(Date.now());
  assert.equal(room.game, room.barGame); assert.notEqual(room.barGame.phase, "closed"); assert.notEqual(room.barGame.phase, "idle");
});

test("closing time: the current question finishes first, then the idle screen; opening time: it starts by itself", async () => {
  const T = Date.now();
  const { room } = await barRoom({ hours: [{ startMs: T - 5 * HOUR, endMs: T + 10 * MIN }, { startMs: T + 20 * HOUR, endMs: T + 25 * HOUR }] });
  await room.syncMode(T); assert.equal(room.barGame.phase, "question", "open");
  assert.equal(await room.syncMode(T + 11 * MIN), false, "closing time hits mid-question: it is not cut off");
  assert.equal(room.barGame.phase, "question");
  settle(room.barGame, T + 11 * MIN);
  assert.equal(await room.syncMode(T + 11 * MIN), true);
  assert.equal(room.barGame.phase, "closed"); assert.equal(room.barGame.q, null); assert.equal(room.barGame.deadline, null);
  assert.equal(room.barGame.closedInfo.opensAt, T + 20 * HOUR);
  const view = room.barGame.tvView(T); assert.equal(view.closed.opensAt, T + 20 * HOUR);
  assert.equal(await room.syncMode(T + 19 * HOUR), false, "stays closed with no questions running");
  assert.equal(room.barGame.phase, "closed");
  assert.equal(await room.syncMode(T + 20 * HOUR + 1), true);
  assert.equal(room.barGame.phase, "question", "self-started at opening with nobody connected");
  assert.equal(room.barGame.tvView(T).closed, null);
});

test("closed: the engine itself refuses a join and no question runs (the room opens first, then joins — see after-hours tests)", async () => {
  const T = Date.now();
  const { room } = await barRoom({ hours: [{ startMs: T + 5 * HOUR, endMs: T + 9 * HOUR }] });
  await room.syncMode(T);
  assert.equal(room.barGame.phase, "closed");
  const r = room.barGame.join("pid-0000009", "Zed", undefined, T); assert.match(r.error, /closed/);
  assert.equal(room.barGame.tick(T + 99 * HOUR), false);
});

test("the alarm opens the bar, closes it, and wakes a cold room, with no screen or phone connected", async () => {
  const T = Date.now();
  const { room, calls } = await barRoom({ hours: [{ startMs: T + 30 * MIN, endMs: T + 5 * HOUR }] });
  await room.syncMode(T); assert.equal(room.barGame.phase, "closed");
  room.schedule();
  assert.equal(calls.alarms.at(-1), T + 30 * MIN + 25, "alarm is set for the opening time");
  assert.equal(room.conns.size, 0);
  // opening time arrives: the alarm handler runs with nobody connected
  room.refreshNights = async () => {}; // the schedule is injected, the alarm must not fetch
  const realNow = Date.now; Date.now = () => T + 31 * MIN;
  try { await room.alarm(); } finally { Date.now = realNow; }
  assert.equal(room.barGame.phase, "question"); assert.equal(room.alarmRuns, 1);
  assert.ok(calls.alarms.at(-1) >= T + 5 * HOUR, `next alarm is the closing time ${calls.alarms.at(-1) - T}`);
  // a cold room (memory lost): the alarm reads the room name from storage and sets itself up
  const cold = makeRoom(); cold.calls.store.set("room", "bar");
  await cold.room.alarm(); assert.ok(cold.room.game); assert.equal(cold.room.alarmRuns, 1);
});

test("a trivia night takes over at a graceful moment, and the night ending returns to Quickfire", async () => {
  const T = Date.now(), N = night({ startMs: T, endMs: T + 3 * HOUR });
  const { room } = await barRoom({ nights: [N] });
  room.barGame.phase = "question"; room.barGame.deadline = T + 10000;
  assert.equal(await room.syncMode(T + 1000), false, "mid-question: waits"); assert.equal(room.game, room.barGame);
  settle(room.barGame, T + 12000);
  assert.equal(await room.syncMode(T + 12000), true);
  assert.equal(room.game, room.nightGame); assert.equal(room.game.night.name, "Movie Night"); assert.equal(room.game.phase, "lobby");
  // night is over but the game has started: it finishes first
  room.game.phase = "question";
  assert.equal(await room.syncMode(T + 3 * HOUR + MIN), false); assert.equal(room.game, room.nightGame);
  room.game.phase = "final";
  assert.equal(await room.syncMode(T + 3 * HOUR + 2 * MIN), false, "podium just came up");
  assert.equal(await room.syncMode(T + 3 * HOUR + 2 * MIN + FINAL_LINGER_MS + 1), true);
  assert.equal(room.game, room.barGame); assert.equal(room.barGame.phase, "question");
});

test("a night starting while the bar is closed opens the TV for it, and after it the bar is closed again", async () => {
  const T = Date.now(), N = night({ startMs: T + 2 * HOUR, endMs: T + 5 * HOUR });
  const { room } = await barRoom({ nights: [N], hours: [{ startMs: T + 20 * HOUR, endMs: T + 26 * HOUR }] });
  await room.syncMode(T); assert.equal(room.barGame.phase, "closed");
  assert.equal(room.barGame.closedInfo.nextNight.name, "Movie Night");
  assert.equal(await room.syncMode(T + 2 * HOUR + 1), true); assert.equal(room.game, room.nightGame);
  room.game.phase = "lobby";
  assert.equal(await room.syncMode(T + 5 * HOUR), true);
  assert.equal(room.game, room.barGame); assert.equal(room.barGame.phase, "closed");
});

test("a host who signs in takes over from Quickfire; ending the session (or timing out) hands back", async () => {
  const T = Date.now();
  const { room } = await barRoom({ hours: [{ startMs: T - HOUR, endMs: T + 8 * HOUR }] });
  const tv = conn("tv", "tv-00000001"), ph = conn("player", "pid-0000002"); room.conns.add(tv); room.conns.add(ph);
  await say(room, tv, { t: "hello", role: "tv" }); await say(room, ph, { t: "hello", role: "player", pid: "pid-0000002" });
  assert.equal(room.game, room.barGame);
  await say(room, ph, { t: "hostLogin", pin: "nope" }); assert.equal(room.game, room.barGame, "wrong PIN does nothing");
  await say(room, ph, { t: "hostLogin", pin: "4321" });
  assert.equal(room.game, room.hostGame); assert.equal(room.game.hosted, true); assert.equal(room.game.phase, "lobby"); assert.equal(room.game.tvView(T).hosted, true);
  assert.equal(ph.host, true);
  // a quiet host in the lobby: still theirs for a while, handed back after 30 quiet minutes
  assert.equal(await room.syncMode(T + 29 * MIN), false);
  assert.equal(await room.syncMode(T + 31 * MIN), true); assert.equal(room.game, room.barGame); assert.equal(ph.host, false);
  assert.equal(room.barGame.phase, "question");
  // log in again, then press the button
  await say(room, ph, { t: "hostLogin", pin: "4321" }); assert.equal(room.game, room.hostGame);
  const stranger = conn("player", "pid-0000003"); room.conns.add(stranger); await say(room, stranger, { t: "hello", role: "player", pid: "pid-0000003" });
  await say(room, stranger, { t: "endHosted" }); assert.equal(room.game, room.hostGame, "only the host can end it");
  await say(room, ph, { t: "endHosted" }); assert.equal(room.game, room.barGame);
});

test("host session: a running game is never cut off; a vanished host is handed back after the game or the grace time", async () => {
  const T = Date.now();
  const { room } = await barRoom({});
  const ph = conn("player", "pid-0000004"); room.conns.add(ph);
  await say(room, ph, { t: "hello", role: "player", pid: "pid-0000004" }); await say(room, ph, { t: "hostLogin", pin: "4321" });
  room.game.phase = "question"; room.game.deadline = null;
  room.onClose(ph); // the host's phone drops
  assert.equal(room.hostGoneAt != null, true);
  assert.equal(await room.syncMode(T + 5 * MIN), false, "mid-game: kept");
  assert.equal(await room.syncMode(T + 16 * MIN), true, "abandoned for 15 minutes: handed back"); assert.equal(room.game, room.barGame);
  // game finished and the host is gone: back after the podium
  const ph2 = conn("player", "pid-0000005"); room.conns.add(ph2);
  await say(room, ph2, { t: "hello", role: "player", pid: "pid-0000005" }); await say(room, ph2, { t: "hostLogin", pin: "4321" });
  room.game.phase = "final"; room.onClose(ph2);
  const t1 = Date.now() + 4 * MIN; await room.syncMode(t1);
  assert.equal(room.game, room.hostGame, "podium first"); 
  assert.equal(await room.syncMode(t1 + FINAL_LINGER_MS + 1), true); assert.equal(room.game, room.barGame);
});

test("a night starting while a host is in a lobby takes over; the host keeps running it", async () => {
  const T = Date.now(), N = night({ startMs: T + 10 * MIN, endMs: T + 3 * HOUR });
  const { room } = await barRoom({ nights: [N] });
  const ph = conn("player", "pid-0000006"); room.conns.add(ph);
  await say(room, ph, { t: "hello", role: "player", pid: "pid-0000006" }); await say(room, ph, { t: "hostLogin", pin: "4321" });
  assert.equal(room.game, room.hostGame);
  assert.equal(await room.syncMode(T + 11 * MIN), true);
  assert.equal(room.game, room.nightGame); assert.equal(ph.host, true); assert.equal(room.game.hostPresent, true);
});

test("a host logging in while the bar is closed still works, and afterwards the bar is closed again", async () => {
  const T = Date.now();
  const { room } = await barRoom({ hours: [{ startMs: T + 5 * HOUR, endMs: T + 9 * HOUR }] });
  await room.syncMode(T); assert.equal(room.barGame.phase, "closed");
  const ph = conn("player", "pid-0000007"); room.conns.add(ph);
  await say(room, ph, { t: "hello", role: "player", pid: "pid-0000007" }); await say(room, ph, { t: "hostLogin", pin: "4321" });
  assert.equal(room.game, room.hostGame);
  await say(room, ph, { t: "endHosted" });
  assert.equal(room.game, room.barGame); assert.equal(room.barGame.phase, "closed");
});

test("first connection after a quiet spell gets a fresh question, not a stale one", async () => {
  const T = Date.now();
  const { room } = await barRoom({});
  await room.syncMode(T); const before = room.barGame.q;
  room.barGame.deadline = T - 5 * MIN; // nobody was connected, the question's time ran out long ago
  const c = conn("tv", "tv-00000002"); room.conns.add(c); await say(room, c, { t: "hello", role: "tv" });
  assert.ok(room.barGame.deadline > T, "a new question is on its way"); assert.notEqual(room.barGame.q, before);
});

test("the alarm has a 10 minute heartbeat so changes to the hours are noticed with nobody connected", async () => {
  const T = Date.now();
  const { room, calls } = await barRoom({ hours: [{ startMs: T + 5 * HOUR, endMs: T + 9 * HOUR }] }, { ALARM_HEARTBEAT_SECS: undefined });
  await room.syncMode(T); room.schedule();
  const a = calls.alarms.at(-1); assert.ok(a > T + 9 * MIN && a < T + 11 * MIN, `heartbeat ${(a - T) / MIN} min`);
});

test("after hours: a player joining wakes Quickfire; a TV connecting does not", async () => {
  const T = Date.now();
  const { room } = await barRoom({ hours: [{ startMs: T + 5 * HOUR, endMs: T + 9 * HOUR }] });
  await room.syncMode(T); assert.equal(room.barGame.phase, "closed");
  const tv = conn("tv", "tv-00000003"); room.conns.add(tv);
  await say(room, tv, { t: "hello", role: "tv" });
  assert.equal(room.barGame.phase, "closed", "a TV or spectator does not start a game");
  const ph = conn("player", "pid-0000009"); room.conns.add(ph);
  await say(room, ph, { t: "hello", role: "player", pid: "pid-0000009" });
  assert.equal(room.barGame.phase, "closed", "opening the join screen does not start a game");
  await say(room, ph, { t: "join", name: "Zed", j: "bar" });
  assert.equal(room.barGame.phase, "question");
  assert.equal(room.afterHoursWake, true);
  assert.ok(room.barGame.players.has("pid-0000009"));
  assert.equal(room.barGame.tvView(T + 1000).closed, null);
});

test("after hours: 10 minutes with no join or answer returns to the idle screen", async () => {
  const T = Date.now();
  const { room, calls } = await barRoom({ hours: [{ startMs: T + 5 * HOUR, endMs: T + 9 * HOUR }] });
  await room.syncMode(T);
  const ph = conn("player", "pid-0000010"); room.conns.add(ph);
  await say(room, ph, { t: "hello", role: "player", pid: "pid-0000010" });
  const realNow = Date.now; Date.now = () => T;
  try { await say(room, ph, { t: "join", name: "Ada", j: "bar" }); } finally { Date.now = realNow; }
  assert.equal(room.barGame.phase, "question");
  const alarm = calls.alarms.at(-1);
  assert.ok(alarm >= T + AFTER_HOURS_IDLE_MS && alarm <= T + AFTER_HOURS_IDLE_MS + 100, `idle alarm ${alarm - T}`);
  assert.equal(await room.syncMode(T + AFTER_HOURS_IDLE_MS - 1000), false, "still running just before 10 minutes");
  assert.equal(room.barGame.phase, "question");
  // A player is still connected mid-question: don't cut the question off.
  assert.equal(await room.syncMode(T + AFTER_HOURS_IDLE_MS + 1000), false);
  assert.equal(room.barGame.phase, "question");
  settle(room.barGame, T + AFTER_HOURS_IDLE_MS + 1000);
  assert.equal(await room.syncMode(T + AFTER_HOURS_IDLE_MS + 1000), true);
  assert.equal(room.barGame.phase, "closed");
  assert.equal(room.afterHoursWake, false);
});

test("after hours: an answer postpones the return to the idle screen", async () => {
  const T = Date.now();
  const { room } = await barRoom({ hours: [{ startMs: T + 5 * HOUR, endMs: T + 9 * HOUR }] });
  await room.syncMode(T);
  const ph = conn("player", "pid-0000011"); room.conns.add(ph);
  await say(room, ph, { t: "hello", role: "player", pid: "pid-0000011" });
  const realNow = Date.now;
  Date.now = () => T;
  try { await say(room, ph, { t: "join", name: "Bo", j: "bar" }); } finally { Date.now = realNow; }
  room.wakeLastActivity = T + 8 * MIN;
  settle(room.barGame, T + 11 * MIN);
  assert.equal(await room.syncMode(T + 11 * MIN), false, "8 minutes since the last answer is not enough");
  assert.equal(room.barGame.phase, "reveal");
  assert.equal(await room.syncMode(T + 8 * MIN + AFTER_HOURS_IDLE_MS), true);
  assert.equal(room.barGame.phase, "closed");
});

test("after hours: with nobody still playing, the leftover question is not kept up once the idle time is up", async () => {
  const T = Date.now();
  const { room } = await barRoom({ hours: [{ startMs: T + 5 * HOUR, endMs: T + 9 * HOUR }] });
  await room.syncMode(T);
  const ph = conn("player", "pid-0000012"); room.conns.add(ph);
  await say(room, ph, { t: "hello", role: "player", pid: "pid-0000012" });
  const realNow = Date.now; Date.now = () => T;
  try { await say(room, ph, { t: "join", name: "Cy", j: "bar" }); } finally { Date.now = realNow; }
  room.onClose(ph);
  assert.equal(room.barGame.activePlayers().length, 0);
  assert.equal(room.barGame.phase, "question");
  assert.equal(await room.syncMode(T + AFTER_HOURS_IDLE_MS + 1), true);
  assert.equal(room.barGame.phase, "closed");
});

test("after hours: a scheduled night still takes over a pickup game, and opening time keeps Quickfire running", async () => {
  const T = Date.now(), N = night({ startMs: T + 20 * MIN, endMs: T + 3 * HOUR });
  const { room } = await barRoom({ hours: [{ startMs: T + 2 * HOUR, endMs: T + 9 * HOUR }], nights: [N] });
  await room.syncMode(T);
  const ph = conn("player", "pid-0000013"); room.conns.add(ph);
  await say(room, ph, { t: "hello", role: "player", pid: "pid-0000013" });
  const realNow = Date.now; Date.now = () => T;
  try { await say(room, ph, { t: "join", name: "Di", j: "bar" }); } finally { Date.now = realNow; }
  settle(room.barGame, T + 20 * MIN);
  assert.equal(await room.syncMode(T + 20 * MIN), true);
  assert.equal(room.game, room.nightGame);
  assert.equal(room.afterHoursWake, false);
});

test("inside bar hours a join does not start an after-hours wake, and idle time does not close the bar", async () => {
  const T = Date.now();
  const { room } = await barRoom({ hours: [{ startMs: T - HOUR, endMs: T + 5 * HOUR }] });
  await room.syncMode(T); assert.equal(room.barGame.phase, "question");
  const ph = conn("player", "pid-0000014"); room.conns.add(ph);
  await say(room, ph, { t: "hello", role: "player", pid: "pid-0000014" });
  const realNow = Date.now; Date.now = () => T;
  try { await say(room, ph, { t: "join", name: "Ed", j: "bar" }); } finally { Date.now = realNow; }
  assert.equal(room.afterHoursWake, false);
  settle(room.barGame, T + AFTER_HOURS_IDLE_MS + 1000);
  assert.equal(await room.syncMode(T + AFTER_HOURS_IDLE_MS + 1000), false);
  assert.notEqual(room.barGame.phase, "closed");
});
