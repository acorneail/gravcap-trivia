// Shared base for the game rooms: WebSocket Hibernation API + a state snapshot, so an idle room (no game running) costs no
// Durable Object duration. The server only runs its tick timer while a game needs it; when it doesn't, the room saves its state
// to storage and the runtime can evict it. Sockets stay open at the edge; the next message wakes the room, which reloads the
// snapshot and re-attaches each socket from its attachment (role and player id).
import { DurableObject } from "cloudflare:workers";

const SKIP = new Set(["ctx", "env", "conns", "wsConns", "timer", "keep", "_woke", "_saveT", "_snapped", "rand", "clock"]);
const SNAP_KEY = "snap", PLAYER_PREFIX = "pl:";

export class HibRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    if (env && env.HIB_DEBUG) console.log(`[hib] ${this.constructor.name} constructed`);
    this.conns = new Set(); this.wsConns = new Map(); this.timer = null; this._woke = null; this._saveT = null;
    try { ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); } catch { /* not available in some test hosts */ }
  }

  // ---- subclass hooks ----
  tickMs() { return 250; }
  needsTimer() { return false; }
  /** Fields of a socket's connection record that must survive hibernation. */
  connFields() { return ["role", "pid"]; }
  /** Called once after a wake (snapshot loaded, sockets re-attached). */
  afterWake() {}
  onMessageError(conn, err) { console.error(err); }

  // ---- wake: load the snapshot and re-attach hibernated sockets, once per instance ----
  wake() {
    if (!this._woke) this._woke = (async () => {
      await this.loadState();
      this.attachSockets();
      if (this._snapped && this.players instanceof Map) { // a restored room has players but no sockets of theirs: treat them as having left
        for (const pl of [...this.players.values()]) if (!pl.gone && ![...this.conns].some((c) => c.pid === pl.id)) { try { this.onClose({ pid: pl.id, ws: null }); } catch (e) { console.error(e); } }
      }
      this.afterWake();
    })();
    return this._woke;
  }
  async loadState() {
    const snap = await this.ctx.storage.get(SNAP_KEY);
    if (!snap) return;
    const players = await this.ctx.storage.list({ prefix: PLAYER_PREFIX });
    for (const [k, v] of Object.entries(snap)) if (!SKIP.has(k)) this[k] = v;
    if (snap.__players) { const m = new Map(); for (const [k, v] of players) m.set(k.slice(PLAYER_PREFIX.length), v); this.players = m; }
    this._snapped = true;
  }
  attachSockets() {
    for (const ws of (this.ctx.getWebSockets ? this.ctx.getWebSockets() : [])) {
      if (this.wsConns.has(ws)) continue;
      const a = ws.deserializeAttachment() || {};
      const conn = { ws, role: a.role === undefined ? "phone" : a.role, pid: a.pid || null };
      for (const f of this.connFields()) if (f in a) conn[f] = a[f];
      conn._a = JSON.stringify(a);
      this.conns.add(conn); this.wsConns.set(ws, conn);
      if (a.room && !this.roomId) this.roomId = a.room;
    }
  }

  /** Accept a socket with the hibernation API and register its connection record. */
  acceptConn(role, extra = {}) {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    const conn = { ws: server, role, pid: null, ...extra };
    this.conns.add(conn); this.wsConns.set(server, conn); this.persistConn(conn);
    return { client, conn };
  }
  persistConn(conn) {
    const a = { room: this.roomId || null }; for (const f of this.connFields()) a[f] = conn[f] ?? null;
    const s = JSON.stringify(a);
    if (conn._a !== s) { conn._a = s; try { conn.ws.serializeAttachment(a); } catch { /* closed */ } }
  }

  // ---- hibernation handlers ----
  async webSocketMessage(ws, data) {
    await this.wake();
    const conn = this.wsConns.get(ws); if (!conn) return;
    try { await this.onMessage(conn, data); } catch (err) { this.onMessageError(conn, err); }
    await this.settle();
  }
  async webSocketClose(ws, code, reason) {
    await this.wake();
    const conn = this.wsConns.get(ws);
    if (conn) { this.wsConns.delete(ws); try { this.onClose(conn); } catch (err) { console.error(err); } }
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code, "closed"); } catch { /* already closed */ }
    await this.settle();
  }
  async webSocketError(ws) {
    await this.wake();
    const conn = this.wsConns.get(ws);
    if (conn) { this.wsConns.delete(ws); try { this.onClose(conn); } catch (err) { console.error(err); } }
    await this.settle();
  }

  // ---- timer only while a game needs it; otherwise save and let the room sleep ----
  ensureTimer() {
    if (this.timer || !this.conns.size || !this.needsTimer()) return;
    if (this._saveT) { clearTimeout(this._saveT); this._saveT = null; }
    this.timer = setInterval(() => this.runTick(), this.tickMs());
    this.ctx.waitUntil?.(this.ctx.storage.deleteAll().catch(() => {})); // a running room's memory is the truth; drop the idle snapshot
    this._snapped = false;
  }
  stopTimer() { if (this.timer) { clearInterval(this.timer); this.timer = null; } }
  runTick() {
    try { this.tick(); } catch (e) { console.error(e); }
    for (const c of this.conns) this.persistConn(c);
    if (!this.needsTimer() || !this.conns.size) { this.stopTimer(); this.scheduleSave(); }
  }
  /** Call after anything that may have changed state (message, close, control call). */
  async settle() {
    for (const c of this.conns) this.persistConn(c);
    if (this.conns.size && this.needsTimer()) this.ensureTimer();
    else { this.stopTimer(); this.scheduleSave(); }
  }
  scheduleSave() {
    if (this.timer || this._saveT) return;
    this._saveT = setTimeout(() => { this._saveT = null; if (!this.timer) this.saveSnap().catch((e) => console.error("snapshot", e && e.message)); }, 1500);
  }
  async saveSnap() {
    const core = {}; let hasPlayers = false;
    for (const k of Object.keys(this)) {
      if (SKIP.has(k) || typeof this[k] === "function") continue;
      if (k === "players" && this.players instanceof Map) { hasPlayers = true; continue; }
      core[k] = this[k];
    }
    core.__players = hasPlayers;
    const s = this.ctx.storage;
    await s.deleteAll();
    await s.put(SNAP_KEY, core);
    if (hasPlayers) {
      const entries = {}; let n = 0;
      for (const [id, p] of this.players) { entries[PLAYER_PREFIX + id] = p; if (++n % 100 === 0) { await s.put(entries); for (const k of Object.keys(entries)) delete entries[k]; } }
      if (Object.keys(entries).length) await s.put(entries);
    }
  }
}
