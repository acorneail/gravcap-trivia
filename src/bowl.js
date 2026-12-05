// GravCap Lanes: one BowlRoom Durable Object per screen (same room ids as trivia and the kart race). Everyone bowls a 10-frame game at
// the same time on their own phone. A phone sends how it threw the ball (aim, speed, spin); this object is the referee: it runs the
// shared roll simulation (public/bowl/lane.js), keeps every scorecard, ranks the field and sends each roll to the TV, the phones and
// the owner's read-only live screen so they all show the same ball and the same pins.
import { HibRoom } from "./hib.js";
import { MAX_PLAYERS, FRAMES, COLORS, ALL_PINS, popcount, simulate, position, scorecard, lastMark, hashSeed } from "../public/bowl/lane.js";

const LOBBY_MS = 45e3, COUNTDOWN_MS = 5e3, RESULTS_MS = 25e3, GAME_MAX_MS = 14 * 60e3, TICK_MS = 250, DROP_MS = 25e3;
const LATE_JOIN_MS = 120e3;   // someone who scans in during the first two minutes still gets a lane in this game
const AFTER_ROLL_MS = 1600;   // the ball's run plus this before the next ball can go (the pins reset)
const SERVER_ROLL_MS = 45e3;  // a phone that went quiet mid-turn gets its ball rolled for it, so the game always finishes
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);
const num = (v, lo, hi, d = 0) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d);

export class BowlRoom extends HibRoom {
  constructor(ctx, env) { super(ctx, env); this.conns = new Set(); this.players = new Map(); this.phase = "lobby"; this.phaseEnds = 0; this.timer = null; this.bowlers = []; this.leader = null; this.gameNo = 0; this.gameStart = 0; }

  async fetch(req) {
    const url = new URL(req.url); this.roomId = url.searchParams.get("room") || "bar"; await this.wake();
    const sm = url.pathname.match(/\/selfie\/([a-z0-9]{6,24})$/);
    if (sm) { // selfie images for the TV (kept in memory only while the player is in this room)
      const p = this.players.get(sm[1]); const m = p && p.selfie && p.selfie.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
      if (!m) return new Response("No selfie", { status: 404 });
      return new Response(Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)), { headers: { "content-type": m[1], "cache-control": "public, max-age=300" } });
    }
    if (req.headers.get("Upgrade") !== "websocket") return Response.json({ room: this.roomId, phase: this.phase, players: this.players.size });
    const { client, conn } = this.acceptConn(url.searchParams.get("role") === "tv" ? "tv" : "phone");
    this.send(conn, this.rosterMsg()); this.send(conn, this.stateMsg());
    if (conn.role === "tv") for (const p of this.players.values()) if (p.lastRoll && Date.now() - p.lastRoll.at < p.lastRoll.dur + 500) this.send(conn, p.lastRoll); // a TV opened mid-roll still sees it
    await this.settle();
    return new Response(null, { status: 101, webSocket: client });
  }

  send(conn, msg) { try { conn.ws.send(typeof msg === "string" ? msg : JSON.stringify(msg)); } catch { /* closed */ } }
  broadcast(msg) { const s = JSON.stringify(msg); for (const c of this.conns) this.send(c, s); }

  onMessage(conn, raw) {
    if (typeof raw !== "string" || raw.length > 90000) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    const now = Date.now();
    if (conn.role === "tv") return; // the TV and the owner's live screen only watch
    if (m.t === "join") {
      const pid = /^[a-z0-9]{6,24}$/.test(m.pid || "") ? m.pid : null; if (!pid) return;
      let p = this.players.get(pid);
      if (!p) {
        if (this.players.size >= MAX_PLAYERS) return this.send(conn, { t: "full", max: MAX_PLAYERS });
        const used = new Set([...this.players.values()].map((q) => q.color));
        const ci = Math.max(0, COLORS.findIndex(([c]) => !used.has(c)));
        p = { id: pid, color: COLORS[ci][0], accent: COLORS[ci][1], rolls: [], standing: ALL_PINS, inGame: false, sv: 0, seen: now };
        this.players.set(pid, p);
        if (this.phase === "countdown") this.addBowler(p, this.phaseEnds);
        else if (this.phase === "game" && now - this.gameStart < LATE_JOIN_MS) this.addBowler(p, now);
      }
      p.name = clean(m.name, 16) || "Bowler"; p.seen = now; p.gone = null;
      const sf = typeof m.selfie === "string" && m.selfie.length < 80000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(m.selfie) ? m.selfie : null;
      if (sf !== (p.selfie || null)) { p.selfie = sf; p.sv++; }
      for (const c of this.conns) if (c !== conn && c.pid === pid) { c.pid = null; try { c.ws.close(4000, "Opened on another screen"); } catch {} }
      conn.pid = pid;
      this.send(conn, this.youMsg(p));
      if (this.phase === "lobby" && !this.phaseEnds) this.phaseEnds = now + LOBBY_MS;
      this.broadcast(this.rosterMsg()); this.broadcast(this.stateMsg());
      return;
    }
    const p = conn.pid && this.players.get(conn.pid); if (!p) return;
    p.seen = now;
    if (m.t === "start" && this.phase === "lobby") { this.startCountdown(now); return; }
    if (m.t === "roll") this.roll(p, { aim: num(m.aim, -1, 1), speed: num(m.speed, 0, 1, 0.5), spin: num(m.spin, -1, 1) }, now, conn, typeof m.n === "number" ? m.n : null);
  }

  youMsg(p) { return { t: "you", id: p.id, color: p.color, accent: p.accent, inGame: p.inGame && this.phase !== "lobby", rolls: p.rolls, standing: p.standing, readyAt: p.readyAt || 0 }; }

  roll(p, inp, now, conn, n) {
    if (this.phase !== "game" || !p.inGame || p.done) return;
    if (n != null && n !== p.rolls.length) return conn && this.send(conn, this.youMsg(p)); // stale or repeated tap
    if (now < (p.readyAt || 0) - 150) return conn && this.send(conn, this.youMsg(p));   // pins still resetting
    const seed = hashSeed(this.roomId, this.gameNo, p.id, p.rolls.length);
    const standingBefore = p.standing, r = simulate({ ...inp, standing: p.standing, seed });
    const before = scorecard(p.rolls).total, pos = position(p.rolls);
    const count = popcount(r.knocked);
    const strike = pos.fresh && count === 10, spare = !pos.fresh && count === popcount(p.standing) && count > 0;
    p.rolls.push(count);
    const np = position(p.rolls);
    p.standing = np.done || np.fresh ? ALL_PINS : p.standing & ~r.knocked;
    p.done = np.done; if (p.done) p.doneAt = now;
    p.readyAt = now + r.dur + AFTER_ROLL_MS; p.turnAt = p.readyAt;
    // scores go up on the TV and the leaderboard when the ball reaches the pins, not when it leaves the hand
    p.revealAt = now + (r.pins.length ? Math.min(...r.pins.map((x) => x.k)) * 50 : Math.max(0, r.dur - 400)) + 300;
    p.streak = strike ? (p.streak || 0) + 1 : 0;
    const msg = { t: "roll", id: p.id, n: p.rolls.length - 1, at: now, frame: pos.frame, ball: pos.ball, aim: inp.aim, speed: inp.speed, spin: inp.spin,
      standingBefore, knocked: r.knocked, count, strike, spare, streak: p.streak,
      gutter: r.gutter, dur: r.dur, path: r.ball, pins: r.pins, total: scorecard(p.rolls).total, gained: scorecard(p.rolls).total - before };
    p.lastRoll = msg;
    this.broadcast(msg);
    if (conn) this.send(conn, this.youMsg(p)); else for (const c of this.conns) if (c.pid === p.id) this.send(c, this.youMsg(p));
    this.broadcast(this.stateMsg());
  }
  shown(p, now = Date.now()) { return now < (p.revealAt || 0) ? p.rolls.slice(0, -1) : p.rolls; }

  checkLeader(now) {
    const r = this.ranked(); if (!r[0]) return;
    const top = r[0]; const total = scorecard(this.shown(top, now)).total;
    if (top.id !== this.leader && total > 0) {
      if (now - (this.lastLeadAt || 0) < 4000) return; // a quick back-and-forth only calls out the latest leader
      if (this.leader && r.length > 1 && now - this.gameStart > 8000) this.broadcast({ t: "moment", kind: "lead", id: top.id, total });
      this.leader = top.id; this.lastLeadAt = now;
    }
  }

  onClose(conn) {
    this.conns.delete(conn);
    const p = conn.pid && this.players.get(conn.pid);
    if (p && ![...this.conns].some((c) => c.pid === p.id)) {
      p.gone = Date.now();
      if (this.phase === "lobby") { this.players.delete(p.id); this.broadcast(this.rosterMsg()); this.broadcast(this.stateMsg()); }
    }
    if (!this.conns.size) this.stopTimer();
  }

  rosterMsg() { return { t: "roster", players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color, accent: p.accent, sv: p.selfie ? p.sv : 0, inGame: p.inGame })) }; }

  ranked() {
    const now = Date.now();
    return this.bowlers.map((id) => this.players.get(id)).filter(Boolean)
      .map((p) => ({ p, s: scorecard(this.shown(p, now)).total }))
      .sort((a, b) => b.s - a.s || a.p.rolls.length - b.p.rolls.length || (a.p.joinedAt || 0) - (b.p.joinedAt || 0)).map((x) => x.p);
  }

  stateMsg() {
    const now = Date.now(), r = this.ranked();
    let place = 0, prev = null;
    const lanes = r.map((p, i) => {
      const rolls = this.shown(p, now), sc = scorecard(rolls), pos = position(rolls);
      if (sc.total !== prev) { place = i + 1; prev = sc.total; }
      // [id, total, rank, frame (0-9), ball, standing pins, last mark, done, out, rolls (as shown), readyAt, lane number]
      return [p.id, sc.total, place, pos.frame, pos.ball, p.standing, lastMark(rolls), pos.done ? 1 : 0, p.gone && now - p.gone > DROP_MS ? 1 : 0, rolls, p.readyAt || 0, p.lane];
    });
    return { t: "state", now, phase: this.phase, ends: this.phaseEnds || 0, start: this.gameStart || 0, frames: FRAMES, max: MAX_PLAYERS, count: this.players.size, gameNo: this.gameNo, lateJoin: this.phase === "game" && now - this.gameStart < LATE_JOIN_MS, lanes };
  }

  addBowler(p, now) {
    Object.assign(p, { inGame: true, rolls: [], standing: ALL_PINS, done: false, doneAt: 0, readyAt: now, turnAt: now, streak: 0, lastRoll: null, joinedAt: now, lane: this.bowlers.length + 1 });
    this.bowlers.push(p.id);
  }

  startCountdown(now) {
    for (const [id, p] of this.players) if (p.gone) this.players.delete(id);
    if (!this.players.size) { this.phaseEnds = 0; return; }
    this.bowlers = []; this.gameNo++; this.leader = null; this.lastLeadAt = 0;
    for (const p of this.players.values()) this.addBowler(p, now + COUNTDOWN_MS);
    this.phase = "countdown"; this.phaseEnds = now + COUNTDOWN_MS;
    for (const c of this.conns) { const p = c.pid && this.players.get(c.pid); if (p) this.send(c, this.youMsg(p)); }
    this.broadcast(this.rosterMsg()); this.broadcast(this.stateMsg()); this.ensureTimer();
  }

  endGame(now) {
    this.phase = "results"; this.phaseEnds = now + RESULTS_MS;
    for (const p of this.players.values()) p.revealAt = 0;
    const r = this.ranked(); if (r[0]) this.broadcast({ t: "moment", kind: "winner", id: r[0].id, total: scorecard(r[0].rolls).total });
    this.broadcast(this.stateMsg());
  }


  tickMs() { return TICK_MS; }
  needsTimer() { if (this.phase !== "lobby" || this.phaseEnds) return true; for (const p of this.players.values()) if (!p.gone) return true; return false; }

  tick() {
    const now = Date.now();
    if (this.phase === "lobby") {
      if (this.players.size && !this.phaseEnds) this.phaseEnds = now + LOBBY_MS;
      if (!this.players.size) this.phaseEnds = 0;
      if (this.phaseEnds && now >= this.phaseEnds) this.startCountdown(now);
      if (now - (this.lastSend || 0) >= 1000) { this.lastSend = now; this.broadcast(this.stateMsg()); }
      return;
    }
    if (this.phase === "countdown") {
      if (now >= this.phaseEnds) { this.phase = "game"; this.gameStart = now; this.phaseEnds = now + GAME_MAX_MS; this.broadcast(this.stateMsg()); }
      else if (now - (this.lastSend || 0) >= 1000) { this.lastSend = now; this.broadcast(this.stateMsg()); }
      return;
    }
    if (this.phase === "game") {
      const active = this.bowlers.map((id) => this.players.get(id)).filter((p) => p && !p.done && !(p.gone && now - p.gone > DROP_MS));
      // a bowler whose phone went quiet (locked screen, walked away) gets their ball rolled for them so everyone else can finish
      for (const p of active) if (now - (p.turnAt || now) > SERVER_ROLL_MS) this.roll(p, { aim: 0, speed: 0.55, spin: 0 }, now, null, null);
      const settling = this.bowlers.some((id) => { const p = this.players.get(id); return p && !(p.gone && now - p.gone > DROP_MS) && now < (p.readyAt || 0) - AFTER_ROLL_MS + 900; });
      if ((!active.length && !settling) || now >= this.phaseEnds) return this.endGame(now); // the last ball finishes rolling first
      const due = this.bowlers.some((id) => { const p = this.players.get(id); return p && p.revealAt > (this.revealedTo || 0) && p.revealAt <= now; });
      this.revealedTo = now;
      if (due) { this.lastSend = now; this.broadcast(this.stateMsg()); this.checkLeader(now); return; }
      if (now - (this.lastSend || 0) >= 2000) { this.lastSend = now; this.broadcast(this.stateMsg()); }
      return;
    }
    if (this.phase === "results") {
      if (now >= this.phaseEnds) {
        this.phase = "lobby"; this.phaseEnds = 0; this.bowlers = [];
        for (const [id, p] of this.players) { if (p.gone) this.players.delete(id); else Object.assign(p, { inGame: false, rolls: [], standing: ALL_PINS, done: false, lastRoll: null, readyAt: 0, lane: 0 }); }
        for (const c of this.conns) { const p = c.pid && this.players.get(c.pid); if (p) this.send(c, this.youMsg(p)); }
        this.broadcast(this.rosterMsg()); this.broadcast(this.stateMsg()); return;
      }
      if (now - (this.lastSend || 0) >= 1000) { this.lastSend = now; this.broadcast(this.stateMsg()); }
    }
  }
}
