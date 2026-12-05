// GravCap Grand Prix: one KartRoom Durable Object per screen (same room ids as trivia). Phones drive their own kart (3D, tilt
// steering) and report position ~10x a second; this object keeps the roster, runs lobby -> countdown -> race -> results, ranks
// everyone and sends the whole field to the TV, the phones and the owner's read-only live screen.
import { HibRoom } from "./hib.js";
import { LAPS, LAP_M, MAX_PLAYERS, COLORS, gridSlot } from "../public/kart/track.js";

const LOBBY_MS = 45e3, COUNTDOWN_MS = 5e3, RESULTS_MS = 20e3, AFTER_FIRST_MS = 30e3, RACE_MAX_MS = 240e3, TICK_MS = 100, DROP_MS = 20e3;
const MAX_SPEED_MS = 40; // m/s, generous: anything faster than this is clamped
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);

export class KartRoom extends HibRoom {
  constructor(ctx, env) { super(ctx, env); this.conns = new Set(); this.players = new Map(); this.phase = "lobby"; this.phaseEnds = 0; this.timer = null; this.racers = []; this.leader = null; this.raceNo = 0; }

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
        const ci = COLORS.findIndex(([c]) => !used.has(c));
        p = { id: pid, color: COLORS[Math.max(0, ci)][0], accent: COLORS[Math.max(0, ci)][1], p: 0, x: 0, y: 0, h: 0, v: 0, fin: null, seen: now, sv: 0, inRace: false };
        this.players.set(pid, p);
      }
      p.name = clean(m.name, 16) || "Racer"; p.seen = now; p.gone = null;
      const sf = typeof m.selfie === "string" && m.selfie.length < 80000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(m.selfie) ? m.selfie : null;
      if (sf !== (p.selfie || null)) { p.selfie = sf; p.sv++; }
      for (const c of this.conns) if (c !== conn && c.pid === pid) { c.pid = null; try { c.ws.close(4000, "Opened on another screen"); } catch {} }
      conn.pid = pid;
      this.send(conn, { t: "you", id: pid, color: p.color, accent: p.accent, inRace: p.inRace && this.phase !== "lobby", grid: p.grid ?? 0 });
      if (this.phase === "lobby" && !this.phaseEnds) this.phaseEnds = now + LOBBY_MS;
      this.broadcast(this.rosterMsg()); this.broadcast(this.stateMsg());
      return;
    }
    const p = conn.pid && this.players.get(conn.pid); if (!p) return;
    p.seen = now;
    if (m.t === "start" && this.phase === "lobby") { this.startCountdown(now); return; }
    if (m.t === "pos" && p.inRace && (this.phase === "race" || this.phase === "countdown")) {
      const num = (v, lo, hi) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : null);
      const x = num(m.x, -200, 1700), y = num(m.y, -200, 1100), h = num(m.h, -10, 10), v = num(m.v, -10, 60), pr = num(m.p, -1, LAPS + 0.2);
      if (x == null || y == null || h == null || pr == null) return;
      p.x = x; p.y = y; p.h = h; p.v = v || 0;
      if (this.phase === "race" && p.fin == null) {
        const dt = Math.max(0.05, (now - (p.at || now)) / 1000), maxDp = (MAX_SPEED_MS * dt) / LAP_M + 0.004;
        p.p = Math.max(p.p - 0.05, Math.min(pr, p.p + maxDp)); p.at = now;
        if (p.p >= LAPS) { p.p = LAPS; p.fin = now - this.raceStart; this.onFinish(p, now); }
      }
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

  rosterMsg() { return { t: "roster", players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color, accent: p.accent, sv: p.selfie ? p.sv : 0, inRace: p.inRace })) }; }

  ranked() {
    return this.racers.map((id) => this.players.get(id)).filter(Boolean)
      .sort((a, b) => (a.fin != null && b.fin != null ? a.fin - b.fin : a.fin != null ? -1 : b.fin != null ? 1 : b.p - a.p));
  }

  stateMsg() {
    const now = Date.now(), r = this.ranked(), lead = r[0];
    const cars = r.map((p, i) => {
      const gap = i === 0 ? 0 : p.fin != null && lead.fin != null ? (p.fin - lead.fin) / 1000 : ((lead.p - p.p) * LAP_M) / 18; // estimate at ~18 m/s
      return [p.id, Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10, Math.round(p.h * 1000) / 1000, Math.round(p.p * 10000) / 10000, i + 1, p.fin, Math.round(gap * 100) / 100, p.gone && now - p.gone > DROP_MS ? 1 : 0];
    });
    return { t: "state", now, phase: this.phase, ends: this.phaseEnds || 0, start: this.raceStart || 0, laps: LAPS, max: MAX_PLAYERS, count: this.players.size, raceNo: this.raceNo, cars };
  }

  startCountdown(now) {
    // drop anyone who left during the last race, put everyone on the grid
    for (const [id, p] of this.players) if (p.gone) this.players.delete(id);
    if (!this.players.size) { this.phaseEnds = 0; return; }
    this.racers = [...this.players.keys()]; this.raceNo++; this.leader = null; this.lastLeadAt = 0; this.lastCrashAt = 0; this.firstFin = null;
    this.racers.forEach((id, k) => { const p = this.players.get(id), g = gridSlot(k); Object.assign(p, { inRace: true, grid: k, p: g.f, fin: null, v: 0, at: 0 }); });
    this.phase = "countdown"; this.phaseEnds = now + COUNTDOWN_MS;
    for (const c of this.conns) { const p = c.pid && this.players.get(c.pid); if (p) this.send(c, { t: "you", id: p.id, color: p.color, accent: p.accent, inRace: true, grid: p.grid }); }
    this.broadcast(this.rosterMsg()); this.broadcast(this.stateMsg()); this.ensureTimer();
  }

  onFinish(p, now) {
    if (this.firstFin == null) this.firstFin = now;
    const place = this.ranked().findIndex((q) => q.id === p.id) + 1;
    this.broadcast({ t: "moment", kind: "finish", id: p.id, place, time: p.fin });
  }


  tickMs() { return TICK_MS; }
  needsTimer() { if (this.phase !== "lobby" || this.phaseEnds) return true; for (const p of this.players.values()) if (!p.gone) return true; return false; }

  tick() {
    const now = Date.now();
    if (this.phase === "lobby") {
      if (this.players.size && !this.phaseEnds) this.phaseEnds = now + LOBBY_MS;
      if (!this.players.size) this.phaseEnds = 0;
      if (this.phaseEnds && now >= this.phaseEnds) this.startCountdown(now);
      if (now - (this.lastLobbySend || 0) >= 1000) { this.lastLobbySend = now; this.broadcast(this.stateMsg()); }
      return;
    }
    if (this.phase === "countdown" && now >= this.phaseEnds) { this.phase = "race"; this.raceStart = now; this.phaseEnds = now + RACE_MAX_MS; for (const id of this.racers) { const p = this.players.get(id); if (p) p.at = now; } }
    if (this.phase === "race") {
      const r = this.ranked(), active = r.filter((p) => p.fin == null && !(p.gone && now - p.gone > DROP_MS));
      if (r[0] && r[0].id !== this.leader && now - this.raceStart > 3000 && now - (this.lastLeadAt || 0) > 20000) {
        if (this.leader) this.broadcast({ t: "moment", kind: "lead", id: r[0].id });
        this.leader = r[0].id; this.lastLeadAt = now;
      } else if (!this.leader && r[0]) this.leader = r[0].id;
      // kart-kart bump: tell the TV to play the crash clip. At most one every 8s so the 6s clip can finish.
      if (now - (this.lastCrashAt || 0) > 8000) {
        const live = r.filter((p) => p.fin == null && !(p.gone && now - p.gone > DROP_MS));
        let hit = false;
        for (let i = 0; i < live.length && !hit; i++) {
          for (let j = i + 1; j < live.length; j++) {
            const a = live[i], b = live[j];
            if (Math.hypot(a.x - b.x, a.y - b.y) < 26 && Math.max(a.v || 0, b.v || 0) > 6) {
              this.lastCrashAt = now;
              this.broadcast({ t: "moment", kind: "crash", id: (a.v || 0) <= (b.v || 0) ? a.id : b.id });
              hit = true; break;
            }
          }
        }
      }
      if (!active.length || now >= this.phaseEnds || (this.firstFin && now - this.firstFin >= AFTER_FIRST_MS)) { this.phase = "results"; this.phaseEnds = now + RESULTS_MS; this.broadcast(this.stateMsg()); return; }
    }
    if (this.phase === "results") {
      if (now >= this.phaseEnds) {
        this.phase = "lobby"; this.phaseEnds = 0; this.racers = [];
        for (const [id, p] of this.players) { if (p.gone) this.players.delete(id); else Object.assign(p, { inRace: false, fin: null, p: 0 }); }
        this.broadcast(this.rosterMsg()); this.broadcast(this.stateMsg()); return;
      }
      if (now - (this.lastLobbySend || 0) >= 1000) { this.lastLobbySend = now; this.broadcast(this.stateMsg()); }
      return;
    }
    this.broadcast(this.stateMsg());
  }
}
