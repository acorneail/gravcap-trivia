// GravCap 8-Ball (The Felt): one FeltRoom Durable Object per screen (same room ids as trivia, Grand Prix, Lanes, Fair Shot and Saloon).
// Players scan the TV's code and are seated two to a table, up to 12 tables. Each table plays ONE rack of simplified bar 8-ball. A phone
// sends how it hit the cue ball (aim, power, english); this object is the referee: it runs the shared 2D shot simulation
// (public/felt/physics.js), applies the rules, scores the shot and sends the path to the TV and to that table's two phones.
// There is no bracket: everyone plays one game, and the player with the most points across all tables wins. Free play only.
import { HibRoom } from "./hib.js";
import { MAX_TABLES, MAX_PLAYERS, COLORS, FOOT_X, HEAD_X, W, R, POCKETS, SHOT_CLOCK_MS, PTS, rack, simulate, judge, left, hashSeed, legalCueSpot, nearestFreeSpot } from "../public/felt/physics.js";

export const T = { LOBBY: 45e3, COUNTDOWN: 5e3, GAME_MAX: 20 * 60e3, TABLE_MAX: 9 * 60e3, RESULTS: 25e3, TICK: 250, DROP: 25e3, LATE_JOIN: 3 * 60e3, AFTER: 700, SHOT_CLOCK: SHOT_CLOCK_MS, BIG_PTS: 32 };
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);
const num = (v, lo, hi, d = 0) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d);
const mm = (v) => Math.round(v * 1000);

export class FeltRoom extends HibRoom {
  constructor(ctx, env) {
    super(ctx, env);
    this.conns = new Set(); this.players = new Map(); this.tables = []; this.phase = "lobby"; this.phaseEnds = 0; this.timer = null;
    this.gameNo = 0; this.gameStart = 0; this.T = { ...T }; this.lastSend = 0;
  }

  async fetch(req) {
    const url = new URL(req.url); this.roomId = url.searchParams.get("room") || "bar"; await this.wake();
    const sm = url.pathname.match(/\/selfie\/([a-z0-9]{6,24})$/);
    if (sm) {
      const p = this.players.get(sm[1]); const m = p && p.selfie && p.selfie.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
      if (!m) return new Response("No selfie", { status: 404 });
      return new Response(Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)), { headers: { "content-type": m[1], "cache-control": "public, max-age=300" } });
    }
    if (req.headers.get("Upgrade") !== "websocket") return Response.json({ room: this.roomId, phase: this.phase, players: this.players.size });
    const { client, conn } = this.acceptConn(url.searchParams.get("role") === "tv" ? "tv" : "phone");
    this.send(conn, this.rosterMsg()); this.send(conn, this.stateMsg());
    await this.settle();
    return new Response(null, { status: 101, webSocket: client });
  }

  send(conn, msg) { try { conn.ws.send(typeof msg === "string" ? msg : JSON.stringify(msg)); } catch { /* closed */ } }
  broadcast(msg, pred) { const s = JSON.stringify(msg); for (const c of this.conns) if (!pred || pred(c)) this.send(c, s); }
  sendYou(p) { const s = JSON.stringify(this.youMsg(p)); for (const c of this.conns) if (c.pid === p.id) this.send(c, s); }
  updateAll() { this.lastSend = Date.now(); this.broadcast(this.stateMsg()); for (const p of this.players.values()) this.sendYou(p); }

  onMessage(conn, raw) {
    if (typeof raw !== "string" || raw.length > 90000) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (conn.role === "tv") return; // the TV and the owner's live screen only watch
    const now = Date.now();
    if (m.t === "join") return this.join(conn, m, now);
    const p = conn.pid && this.players.get(conn.pid); if (!p) return;
    p.seen = now; p.gone = 0;
    if (m.t === "start" && this.phase === "lobby" && this.players.size >= 2) return this.startCountdown(now);
    if (m.t === "shot") return this.shoot(p, m, now);
    if (m.t === "place") return this.place(p, m);
    if (this.env.FELT_QA === "1" && m.t === "qa") return this.qa(m, now); // local test hooks only (never set on the live worker)
  }

  join(conn, m, now) {
    const pid = /^[a-z0-9]{6,24}$/.test(m.pid || "") ? m.pid : null; if (!pid) return;
    let p = this.players.get(pid);
    if (!p) {
      if (this.players.size >= MAX_PLAYERS) return this.send(conn, { t: "full", max: MAX_PLAYERS });
      const used = new Set([...this.players.values()].map((q) => q.color));
      const ci = Math.max(0, COLORS.findIndex(([c]) => !used.has(c)));
      p = { id: pid, color: COLORS[ci][0], accent: COLORS[ci][1], sv: 0, seen: now, table: null, seat: -1, pts: 0, pots: 0, best: 0, wins: 0, joinedAt: now };
      this.players.set(pid, p);
      this.assign(p, now);
    }
    p.name = clean(m.name, 16) || "Player"; p.seen = now; p.gone = 0;
    const sf = typeof m.selfie === "string" && m.selfie.length < 80000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(m.selfie) ? m.selfie : null;
    if (sf !== (p.selfie || null)) { p.selfie = sf; p.sv++; }
    for (const c of this.conns) if (c !== conn && c.pid === pid) { c.pid = null; try { c.ws.close(4000, "Opened on another screen"); } catch {} }
    conn.pid = pid;
    if (this.phase === "lobby" && !this.phaseEnds) this.phaseEnds = now + this.T.LOBBY;
    this.broadcast(this.rosterMsg()); this.updateAll(); this.ensureTimer();
  }

  // two to a table: fill an empty seat first, otherwise open the next table. Not once the late-join window has closed.
  assign(p, now) {
    if (this.phase === "results") return;
    if (this.phase === "game" && now - this.gameStart > this.T.LATE_JOIN) return;
    let t = this.tables.find((x) => x.phase !== "done" && (x.seats[0] == null || x.seats[1] == null));
    if (!t) { if (this.tables.length >= MAX_TABLES) return; t = { id: this.tables.length + 1, seats: [null, null], phase: "wait", balls: [], groups: [null, null], turn: 0, breakShot: true, bih: null, streak: 0, shots: 0, readyAt: 0, turnStart: 0, clockEnds: 0, startedAt: 0, winner: null, why: "", last: null }; this.tables.push(t); }
    const seat = t.seats[0] == null ? 0 : 1; t.seats[seat] = p.id; p.table = t.id; p.seat = seat;
    if (this.phase === "game" && t.seats[0] && t.seats[1] && t.phase === "wait") this.startRack(t, now);
  }

  startRack(t, now) {
    t.phase = "play"; t.balls = rack(hashSeed(this.roomId, this.gameNo, t.id)); t.groups = [null, null]; t.turn = 0; t.breakShot = true; t.bih = "break"; t.streak = 0; t.shots = 0;
    t.startedAt = now; t.readyAt = now; t.turnStart = now; t.clockEnds = now + this.T.SHOT_CLOCK; t.winner = null; t.why = "";
    t.last = { text: `${this.nameOf(t.seats[0])} to break`, kind: "info", at: now };
  }
  nameOf(pid) { const p = this.players.get(pid); return p ? p.name : "Player"; }
  tableOf(p) { return p && p.table ? this.tables[p.table - 1] : null; }
  cue(t) { return t.balls.find((b) => b.n === 0); }

  place(p, m) {
    const t = this.tableOf(p); if (this.phase !== "game" || !t || t.phase !== "play" || t.turn !== p.seat || !t.bih) return;
    const x = num(m.x, 0, 2400) / 1000, y = num(m.y, 0, 1200) / 1000, cue = this.cue(t);
    if (legalCueSpot(t.balls, x, y, t.bih === "break")) { cue.x = x; cue.y = y; cue.on = true; }
    this.updateAll();
  }

  shoot(p, m, now) {
    const t = this.tableOf(p);
    if (this.phase !== "game" || !t || t.phase !== "play" || t.turn !== p.seat) return;
    if (typeof m.n === "number" && m.n !== t.shots) return this.sendYou(p);   // stale or repeated release
    if (now < t.readyAt - 150) return this.sendYou(p);                         // balls still rolling
    const shot = { angle: num(m.angle, -10, 10), power: num(m.power, 0, 1, 0.5), sx: num(m.sx, -1, 1), sy: num(m.sy, -1, 1) };
    const eight = t.balls.find((b) => b.n === 8 && b.on);
    let call = Number.isInteger(m.call) && m.call >= 0 && m.call < 6 ? m.call : -1;
    if (call < 0 && eight) { let bd = 9; POCKETS.forEach((q, i) => { const d = Math.hypot(q[0] - eight.x, q[1] - eight.y); if (d < bd) { bd = d; call = i; } }); }
    const from = t.balls.filter((b) => b.on).map((b) => [b.n, mm(b.x), mm(b.y)]);
    const sim = simulate(t.balls, shot);
    const takeSec = Math.max(0, (now - t.turnStart) / 1000);
    const j = judge(t, sim, call, takeSec, this.T.BIG_PTS);
    // apply the result to the table
    for (const b of sim.balls) { const tb = t.balls.find((x) => x.n === b.n); tb.x = b.x; tb.y = b.y; tb.on = b.on; }
    const cue = this.cue(t), wasBreak = t.breakShot, other = this.players.get(t.seats[1 - p.seat]);
    if (j.respot8) { const e = t.balls.find((b) => b.n === 8); let x = FOOT_X; for (let k = 0; k < 40; k++, x += 2 * R + 0.002) if (!t.balls.some((b) => b.on && b.n !== 8 && Math.hypot(b.x - x, b.y - W / 2) < 2 * R + 0.001)) break; e.x = x; e.y = W / 2; e.on = true; }
    t.groups = j.groups; t.breakShot = false; t.shots++;
    p.pts += j.pts; p.pots += j.scoring.length; p.best = Math.max(p.best, j.streak || 0);
    let text = "", kind = "info";
    if (j.win) { t.phase = "done"; t.winner = p.seat; t.why = "Sank the 8-ball"; p.wins++; text = `${p.name} sinks the 8 and wins the rack!`; kind = "win"; }
    else if (j.loss) { t.phase = "done"; t.winner = 1 - p.seat; t.why = j.reason; if (other) { other.pts += PTS.RACK_WIN; other.wins++; } text = `${p.name} loses the rack: ${j.reason}`; kind = "loss"; }
    else if (j.foul) { text = `${p.name}: ${j.reason}. ${other ? other.name : "Opponent"} has ball in hand`; kind = "foul"; }
    else if (j.scoring.length) { text = `${p.name} pots ${j.scoring.map((s) => s.n).join(", ")} for ${j.pts}`; kind = "pot"; }
    else text = `${p.name} shoots, nothing down`;
    if (t.phase === "play") {
      if (j.keep) { t.streak = j.streak; t.bih = null; }
      else { t.turn = 1 - t.turn; t.streak = 0; t.bih = j.foul ? "any" : null; }
      if (j.foul && sim.cueScratch) { const [cx, cy] = nearestFreeSpot(t.balls, HEAD_X, W / 2, false); cue.x = cx; cue.y = cy; cue.on = true; }
      else if (!cue.on) { const [cx, cy] = nearestFreeSpot(t.balls, HEAD_X, W / 2, false); cue.x = cx; cue.y = cy; cue.on = true; }
      t.readyAt = now + Math.round(sim.dur * 1000) + this.T.AFTER; t.turnStart = t.readyAt; t.clockEnds = t.readyAt + this.T.SHOT_CLOCK;
    } else { t.readyAt = now + Math.round(sim.dur * 1000) + this.T.AFTER; }
    t.last = { text, kind, at: now, pid: p.id };
    void wasBreak;
    const msg = { t: "shot", table: t.id, id: p.id, n: t.shots - 1, at: now, dur: sim.dur, from, paths: sim.paths,
      pots: sim.pots.map((x) => ({ n: x.n, pocket: x.pocket, k: x.k })), events: sim.events, foul: j.foul, reason: j.reason, gained: j.pts,
      big: j.big ? { ...j.big, name: p.name } : null, text, kind, lines: j.bonus && j.bonus.lines ? j.bonus.lines : [], speed: j.bonus ? j.bonus.speed : 0, streak: j.streak || 0 };
    this.broadcast(msg, (c) => c.role === "tv" || (c.pid && t.seats.includes(c.pid)));
    this.updateAll();
  }

  rosterMsg() { return { t: "roster", players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color, accent: p.accent, sv: p.selfie ? p.sv : 0, table: p.table, seat: p.seat })) }; }
  youMsg(p) { return { t: "you", id: p.id, color: p.color, accent: p.accent, table: p.table, seat: p.seat, pts: p.pts, pots: p.pots, best: p.best, wins: p.wins }; }

  ranked() {
    return [...this.players.values()].filter((p) => p.table && !(p.gone && Date.now() - p.gone > this.T.DROP * 4))
      .sort((a, b) => b.pts - a.pts || b.pots - a.pots || a.joinedAt - b.joinedAt);
  }

  stateMsg() {
    const now = Date.now(); let place = 0, prev = null;
    const board = this.ranked().map((p, i) => { if (p.pts !== prev) { place = i + 1; prev = p.pts; } return [p.id, p.pts, p.pots, p.best, p.table, place, p.wins, p.gone && now - p.gone > this.T.DROP ? 1 : 0]; });
    const tables = this.tables.map((t) => ({
      id: t.id, seats: t.seats, ph: t.phase, turn: t.turn, groups: t.groups, left: [t.groups[0] ? left(t.balls, t.groups[0]) : null, t.groups[1] ? left(t.balls, t.groups[1]) : null],
      balls: t.balls.filter((b) => b.on).map((b) => [b.n, mm(b.x), mm(b.y)]), bih: t.bih, br: t.breakShot ? 1 : 0, shots: t.shots, ready: t.readyAt, clock: t.phase === "play" ? t.clockEnds : 0,
      win: t.winner, why: t.why, last: t.last,
    }));
    return { t: "state", now, phase: this.phase, ends: this.phaseEnds || 0, start: this.gameStart || 0, max: MAX_PLAYERS, maxTables: MAX_TABLES, count: this.players.size, gameNo: this.gameNo,
      lateJoin: this.phase === "game" && now - this.gameStart < this.T.LATE_JOIN, shotClock: this.T.SHOT_CLOCK, tables, board };
  }

  onClose(conn) {
    this.conns.delete(conn);
    const p = conn.pid && this.players.get(conn.pid);
    if (p && ![...this.conns].some((c) => c.pid === p.id)) {
      p.gone = Date.now();
      if (this.phase === "lobby") this.removePlayer(p);
    }
    if (!this.conns.size) this.stopTimer();
  }
  removePlayer(p) {
    this.players.delete(p.id);
    const t = this.tableOf(p); if (t && t.seats[p.seat] === p.id) t.seats[p.seat] = null;
    this.compactTables(); this.broadcast(this.rosterMsg()); this.updateAll();
  }
  compactTables() { // in the lobby, rebuild the seating from whoever is still here so there are no holes
    if (this.phase !== "lobby") return;
    const ps = [...this.players.values()].sort((a, b) => a.joinedAt - b.joinedAt); this.tables = [];
    for (const p of ps) { p.table = null; p.seat = -1; this.assign(p, Date.now()); }
  }

  startCountdown(now) {
    for (const [, p] of this.players) if (p.gone) this.players.delete(p.id);
    this.compactTables();
    if (this.players.size < 2) { this.phaseEnds = 0; return; }
    this.gameNo++; for (const p of this.players.values()) Object.assign(p, { pts: 0, pots: 0, best: 0, wins: 0 });
    this.phase = "countdown"; this.phaseEnds = now + this.T.COUNTDOWN;
    this.broadcast(this.rosterMsg()); this.updateAll(); this.ensureTimer();
  }
  beginGame(now) {
    this.phase = "game"; this.gameStart = now; this.phaseEnds = now + this.T.GAME_MAX;
    for (const t of this.tables) if (t.seats[0] && t.seats[1]) this.startRack(t, now);
    this.updateAll();
  }
  endGame(now) {
    this.phase = "results"; this.phaseEnds = now + this.T.RESULTS;
    for (const t of this.tables) if (t.phase === "play") { t.phase = "done"; t.why = "Time"; }
    const r = this.ranked(); if (r[0]) this.broadcast({ t: "moment", kind: "winner", id: r[0].id, pts: r[0].pts });
    this.updateAll();
  }


  tickMs() { return this.T.TICK; }
  needsTimer() { if (this.phase !== "lobby" || this.phaseEnds) return true; for (const p of this.players.values()) if (!p.gone) return true; return false; }

  tick() {
    const now = Date.now();
    if (this.phase === "lobby") {
      if (this.players.size >= 2 && !this.phaseEnds) this.phaseEnds = now + this.T.LOBBY;
      if (this.players.size < 2) this.phaseEnds = 0;
      if (this.phaseEnds && now >= this.phaseEnds) this.startCountdown(now);
      if (now - this.lastSend >= 1000) this.updateAll();
      return;
    }
    if (this.phase === "countdown") { if (now >= this.phaseEnds) this.beginGame(now); else if (now - this.lastSend >= 1000) this.updateAll(); return; }
    if (this.phase === "game") {
      let changed = false;
      for (const t of this.tables) {
        if (t.phase !== "play") continue;
        if (now - t.startedAt > this.T.TABLE_MAX) { t.phase = "done"; t.winner = null; t.why = "Time"; t.last = { text: `Table ${t.id}: time called`, kind: "info", at: now }; changed = true; continue; }
        if (now >= t.readyAt && now >= t.clockEnds) { // shot clock: it's a foul, the other player gets ball in hand (never a random shot)
          const p = this.players.get(t.seats[t.turn]), o = this.players.get(t.seats[1 - t.turn]);
          t.turn = 1 - t.turn; t.bih = "any"; t.streak = 0; t.breakShot = false; t.shots++; t.turnStart = now; t.clockEnds = now + this.T.SHOT_CLOCK; t.readyAt = now;
          t.last = { text: `${p ? p.name : "Player"} ran out the shot clock. ${o ? o.name : "Opponent"} has ball in hand`, kind: "clock", at: now, pid: p && p.id };
          this.broadcast({ t: "shot", table: t.id, id: p && p.id, n: t.shots - 1, at: now, dur: 0, from: [], paths: {}, pots: [], events: [], foul: true, reason: "Shot clock", gained: 0, big: null, text: t.last.text, kind: "clock", lines: [], speed: 0, streak: 0 }, (c) => c.role === "tv" || (c.pid && t.seats.includes(c.pid)));
          changed = true;
        }
      }
      const inPlay = this.tables.some((t) => t.phase === "play"), waiting = this.tables.some((t) => t.phase === "wait");
      if (now >= this.phaseEnds || (!inPlay && (!waiting || now - this.gameStart > this.T.LATE_JOIN))) return this.endGame(now);
      if (changed || now - this.lastSend >= 1000) this.updateAll();
      return;
    }
    if (this.phase === "results") {
      if (now >= this.phaseEnds) {
        for (const [, p] of this.players) if (p.gone) this.players.delete(p.id);
        this.phase = "lobby"; this.phaseEnds = 0; this.tables = [];
        for (const p of [...this.players.values()].sort((a, b) => a.joinedAt - b.joinedAt)) { Object.assign(p, { table: null, seat: -1, pts: 0, pots: 0, best: 0, wins: 0 }); this.assign(p, now); }
        this.broadcast(this.rosterMsg()); this.updateAll(); return;
      }
      if (now - this.lastSend >= 1000) this.updateAll();
    }
  }

  // local tests only: tune the clocks and set up a table (balls, whose turn, groups) so a foul, a clock timeout or an 8-ball finish can be played on demand
  qa(m, now) {
    if (m.cfg) Object.assign(this.T, m.cfg);
    if (m.endNow && this.phase === "game") return this.endGame(now);
    if (m.table) {
      const t = this.tables[m.table - 1]; if (!t) return;
      if (m.balls) t.balls = m.balls.map(([n, x, y]) => ({ n, x: x / 1000, y: y / 1000, on: true }));
      if (m.groups) t.groups = m.groups; if (m.turn != null) t.turn = m.turn; if (m.breakShot != null) t.breakShot = !!m.breakShot; if (m.bih !== undefined) t.bih = m.bih;
      t.readyAt = now; t.turnStart = now; t.clockEnds = now + this.T.SHOT_CLOCK; t.streak = 0;
    }
    this.updateAll();
  }
}
