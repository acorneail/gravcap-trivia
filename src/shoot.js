// GravCap Fair Shot: one ShootRoom Durable Object per screen (same room ids as trivia, kart and bowling).
// Everyone shoots at the same rolling midway scenes from their phone. The phone sends aim and fire; this object
// is the referee: it runs the shared hit test (public/shoot/gallery.js), keeps the scores and tells the TV and
// the phones what popped so every screen shows the same hits.
import { HibRoom } from "./hib.js";
import { MAX_PLAYERS, COLORS, ROUNDS, SCENES_PER_ROUND, SCENE_MS, TRANSITION_MS, SHOT_COOLDOWN, SCENES, sceneAt, nextScene, makeTargets, hitTest, targetPos, streakBonus, FIELD } from "../public/shoot/gallery.js";

const LOBBY_MS = 45e3, COUNTDOWN_MS = 5e3, RESULTS_MS = 25e3, TICK_MS = 200, DROP_MS = 25e3;
const LATE_JOIN_MS = 120e3;
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);
const num = (v, lo, hi, d = 0) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : d);

export class ShootRoom extends HibRoom {
  constructor(ctx, env) {
    super(ctx, env);
    this.conns = new Set(); this.players = new Map(); this.phase = "lobby"; this.phaseEnds = 0; this.timer = null;
    this.shooters = []; this.leader = null; this.gameNo = 0; this.gameStart = 0;
    this.round = 0; this.scene = 0; this.sceneAt = 0; this.sceneEnds = 0; this.targets = [];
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
  tvs(msg) { this.broadcast(msg, (c) => c.role === "tv"); }

  onMessage(conn, raw) {
    if (typeof raw !== "string" || raw.length > 90000) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    const now = Date.now();
    if (conn.role === "tv") return;
    if (m.t === "join") {
      const pid = /^[a-z0-9]{6,24}$/.test(m.pid || "") ? m.pid : null; if (!pid) return;
      let p = this.players.get(pid);
      if (!p) {
        if (this.players.size >= MAX_PLAYERS) return this.send(conn, { t: "full", max: MAX_PLAYERS });
        const used = new Set([...this.players.values()].map((x) => x.color));
        const ci = COLORS.findIndex(([c]) => !used.has(c));
        p = this.freshPlayer(pid, COLORS[Math.max(0, ci)]);
        this.players.set(pid, p);
        if (this.phase === "lobby") { if (!this.phaseEnds) this.openLobby(now); else this.addShooter(p, now); }
        else if ((this.phase === "countdown" || (this.phase === "game" && now - this.gameStart < LATE_JOIN_MS)) && !this.shooters.includes(pid)) this.addShooter(p, now);
      }
      conn.pid = pid; p.gone = 0; p.seen = now;
      const name = clean(m.name, 18); if (name) p.name = name;
      if (typeof m.selfie === "string" && m.selfie.startsWith("data:image/") && m.selfie.length < 80000) { p.selfie = m.selfie; p.sv = (p.sv || 0) + 1; }
      this.send(conn, { t: "you", id: pid, color: p.color, accent: p.accent, inGame: this.shooters.includes(pid), score: p.score, hits: p.hits, streak: p.streak });
      this.broadcast(this.rosterMsg());
      this.send(conn, this.stateMsg());
      this.ensureTimer();
      return;
    }
    const p = conn.pid && this.players.get(conn.pid); if (!p) return;
    p.seen = now; p.gone = 0;
    if (m.t === "start" && this.phase === "lobby" && this.shooters.includes(p.id)) return this.beginCountdown(now);
    if (m.t === "aim") {
      if (!this.shooters.includes(p.id) || this.phase !== "game") return;
      p.ax = num(m.x, 0, 1, p.ax); p.ay = num(m.y, 0, 1, p.ay);
      this.tvs({ t: "aim", id: p.id, x: p.ax, y: p.ay });
      return;
    }
    if (m.t === "shot") this.shot(p, m, now);
  }

  freshPlayer(pid, col) {
    return { id: pid, name: "Shooter", color: col[0], accent: col[1], score: 0, hits: 0, streak: 0, bestStreak: 0, ax: 0.5, ay: 0.5, lastShot: 0, hitIds: new Set(), selfie: "", sv: 0, seen: Date.now(), gone: 0, joinedAt: Date.now() };
  }

  addShooter(p, now) {
    if (this.shooters.includes(p.id)) return;
    this.shooters.push(p.id);
    p.score = 0; p.hits = 0; p.streak = 0; p.bestStreak = 0; p.hitIds = new Set(); p.ax = 0.5; p.ay = 0.45;
  }

  openLobby(now) {
    this.phase = "lobby"; this.phaseEnds = now + LOBBY_MS;
    if (!this.shooters.length) for (const p of this.players.values()) if (!p.gone) this.addShooter(p, now);
    this.broadcast(this.stateMsg());
  }

  beginCountdown(now) {
    if (this.phase !== "lobby") return;
    for (const p of this.players.values()) if (!p.gone && !this.shooters.includes(p.id)) this.addShooter(p, now);
    if (!this.shooters.length) return;
    this.phase = "countdown"; this.phaseEnds = now + COUNTDOWN_MS; this.broadcast(this.stateMsg());
  }

  beginGame(now) {
    this.gameNo++; this.gameStart = now; this.phase = "game"; this.round = 1; this.scene = 0;
    for (const id of this.shooters) { const p = this.players.get(id); if (p) { p.score = 0; p.hits = 0; p.streak = 0; p.bestStreak = 0; p.hitIds = new Set(); p.lastShot = 0; } }
    this.openScene(0, now);
    this.leader = null;
    this.broadcast(this.stateMsg());
  }

  openScene(index, now) {
    this.scene = index;
    this.round = Math.floor(index / SCENES_PER_ROUND) + 1;
    this.sceneAt = now;
    this.sceneEnds = now + SCENE_MS;
    this.targets = makeTargets(this.gameNo, index);
    for (const id of this.shooters) { const p = this.players.get(id); if (p) p.hitIds = new Set(); }
  }

  shot(p, m, now) {
    if (this.phase !== "game" || !this.shooters.includes(p.id)) return;
    if (now - p.lastShot < SHOT_COOLDOWN) return;
    p.lastShot = now;
    const ax = num(m.x, 0, 1, p.ax), ay = num(m.y, 0, 1, p.ay);
    p.ax = ax; p.ay = ay;
    const elapsed = Math.max(0, now - this.sceneAt);
    if (elapsed > SCENE_MS) return this.send(this.connOf(p.id), { t: "miss", x: ax, y: ay, why: "late" });
    const t = hitTest(this.targets, elapsed, ax, ay, p.hitIds);
    if (!t) {
      p.streak = 0;
      this.broadcast({ t: "miss", id: p.id, x: ax, y: ay, color: p.color, scene: this.scene });
      this.send(this.connOf(p.id), { t: "you", id: p.id, color: p.color, accent: p.accent, inGame: true, score: p.score, hits: p.hits, streak: p.streak });
      return;
    }
    p.hitIds.add(t.id);
    p.hits++; p.streak++; if (p.streak > p.bestStreak) p.bestStreak = p.streak;
    const bonus = streakBonus(t.pts, p.streak);
    const pts = t.pts + bonus;
    p.score += pts;
    const pos = targetPos(t, elapsed);
    this.broadcast({
      t: "hit", id: p.id, name: p.name, color: p.color, accent: p.accent, target: t.id, kind: t.kind,
      pts, base: t.pts, bonus, streak: p.streak, score: p.score, hits: p.hits,
      x: pos.x / FIELD.w, y: pos.y / FIELD.h, scene: this.scene, sv: p.sv || 0,
    });
    this.send(this.connOf(p.id), { t: "you", id: p.id, color: p.color, accent: p.accent, inGame: true, score: p.score, hits: p.hits, streak: p.streak });
    this.checkLeader(now);
  }

  connOf(pid) { for (const c of this.conns) if (c.pid === pid) return c; return { ws: { send() {} } }; }

  checkLeader(now) {
    const ranked = this.ranked();
    if (!ranked.length) return;
    const top = ranked[0];
    if (this.leader && this.leader !== top.id && top.score > 0) {
      if (!this.lastLeadAt || now - this.lastLeadAt > 4000) {
        this.lastLeadAt = now;
        this.broadcast({ t: "moment", kind: "lead", id: top.id, name: top.name, color: top.color, score: top.score, sv: top.sv || 0 });
      }
    }
    this.leader = top.id;
  }

  ranked() {
    return this.shooters.map((id) => this.players.get(id)).filter(Boolean)
      .filter((p) => !(p.gone && Date.now() - p.gone > DROP_MS))
      .sort((a, b) => b.score - a.score || b.hits - a.hits || (a.joinedAt || 0) - (b.joinedAt || 0));
  }

  rosterMsg() {
    const list = [...this.players.values()].filter((p) => !(p.gone && Date.now() - p.gone > DROP_MS))
      .map((p) => ({ id: p.id, name: p.name, color: p.color, accent: p.accent, sv: p.sv || 0, score: p.score, hits: p.hits, streak: p.streak, inGame: this.shooters.includes(p.id) }));
    return { t: "roster", players: list, max: MAX_PLAYERS };
  }

  stateMsg() {
    const now = Date.now();
    const scene = sceneAt(this.scene), nxt = nextScene(this.scene);
    const aims = this.phase === "game" ? this.shooters.map((id) => this.players.get(id)).filter(Boolean).map((p) => ({ id: p.id, x: p.ax, y: p.ay, color: p.color, name: p.name, sv: p.sv || 0 })) : [];
    return {
      t: "state", now, phase: this.phase, ends: this.phaseEnds || 0, start: this.gameStart || 0,
      round: this.round, rounds: ROUNDS, scene: this.scene, scenes: SCENES_PER_ROUND * ROUNDS,
      sceneId: scene.id, sceneName: scene.name, nextId: nxt.id, nextName: nxt.name,
      sceneAt: this.sceneAt || 0, sceneEnds: this.sceneEnds || 0, transition: TRANSITION_MS,
      lateJoin: this.phase === "game" && now - this.gameStart < LATE_JOIN_MS,
      max: MAX_PLAYERS, count: this.players.size, gameNo: this.gameNo,
      scores: this.ranked().map((p, i) => ({ id: p.id, name: p.name, color: p.color, accent: p.accent, score: p.score, hits: p.hits, streak: p.streak, sv: p.sv || 0, rank: i + 1 })),
      aims, seed: this.gameNo,
    };
  }

  onClose(conn) {
    this.conns.delete(conn);
    if (conn.pid) {
      const p = this.players.get(conn.pid);
      if (p && ![...this.conns].some((c) => c.pid === conn.pid)) p.gone = Date.now();
    }
  }


  tickMs() { return TICK_MS; }
  needsTimer() { if (this.phase !== "lobby" || this.phaseEnds) return true; for (const p of this.players.values()) if (!p.gone) return true; return false; }

  tick() {
    const now = Date.now();
    if (this.phase === "lobby") {
      if (!this.phaseEnds && [...this.players.values()].some((p) => !p.gone)) this.openLobby(now);
      if (this.phaseEnds && now >= this.phaseEnds && this.shooters.some((id) => { const p = this.players.get(id); return p && !p.gone; })) this.beginCountdown(now);
      else if (this.phaseEnds && now >= this.phaseEnds) { this.phaseEnds = 0; } // nobody left, sit in an open lobby
      return;
    }
    if (this.phase === "countdown" && now >= this.phaseEnds) return this.beginGame(now);
    if (this.phase === "game") {
      const active = this.shooters.some((id) => { const p = this.players.get(id); return p && !(p.gone && now - p.gone > DROP_MS); });
      if (!active) return this.endGame(now);
      if (now >= this.sceneEnds) {
        const last = SCENES_PER_ROUND * ROUNDS;
        if (this.scene + 1 >= last) return this.endGame(now);
        this.openScene(this.scene + 1, now);
        this.broadcast(this.stateMsg());
        return;
      }
      // periodic state so clocks and the next-scene card stay in sync
      if (!this.lastSend || now - this.lastSend > 1000) { this.lastSend = now; this.broadcast(this.stateMsg()); }
      return;
    }
    if (this.phase === "results" && now >= this.phaseEnds) {
      this.phase = "lobby"; this.phaseEnds = 0; this.shooters = []; this.targets = []; this.round = 0; this.scene = 0;
      for (const p of this.players.values()) { p.score = 0; p.hits = 0; p.streak = 0; p.hitIds = new Set(); }
      if ([...this.players.values()].some((p) => !p.gone)) this.openLobby(now);
      else this.broadcast(this.stateMsg());
    }
  }

  endGame(now) {
    this.phase = "results"; this.phaseEnds = now + RESULTS_MS;
    this.broadcast(this.rosterMsg()); this.broadcast(this.stateMsg());
  }
}

export { SCENES, FIELD };
