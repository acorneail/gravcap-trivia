import { HibRoom } from "./hib.js";
import { renderSVG } from "uqr";
import { Game, FORMATS, ROOM_FORMATS, GENRES, poolCounts } from "./engine.js";
import { roomById, currentBooking } from "./rooms.js";
import bundled from "../data/questions.json";
import { loadBank, clipCount, BANK_TTL_MS } from "./bank.js";
import { loadNights, activeNight, labelFor, canLeaveQuickfire, canLeaveNight, nightWakeAt, NIGHTS_TTL_MS, FINAL_LINGER_MS, isOpen, nextOpen, nextHoursChange, canEndHosted, hostedWakeAt, AFTER_HOURS_IDLE_MS, afterHoursIdleDue } from "./nights.js";
import { BreakPlan, breakConfig } from "./breaks.js";
import { loadFeed } from "./tvfeed.js";

const CODE_LETTERS = "ABCDEFGHJKMNPQRTUVWXYZ"; // no I, L, O, S to avoid mix-ups
const randCode = (n, set = CODE_LETTERS) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return [...b].map((x) => set[x % set.length]).join(""); };
const metaFor = (bank) => ({ formats: ROOM_FORMATS.map((id) => ({ id, ...FORMATS[id] })), genres: GENRES, counts: poolCounts(bank), clips: clipCount(bank) });

// One Durable Object per screen/room. Holds the live game in memory and talks to TVs and phones over WebSockets.
export class GameRoom extends HibRoom {
  constructor(ctx, env) { super(ctx, env); this.conns = new Set(); this.game = null; this.timer = null; this.ctrlPids = new Set();
    this.barGame = null; this.nightGame = null; this.hostGame = null; this.switcherGame = null; this.nightsInfo = { nights: [], hours: null, source: "none", at: 0 }; this.finalSince = null;
    this.hostLastMsg = 0; this.hostGoneAt = null; this.alarmRuns = 0; this.roomStored = false; }

  // ----- hibernation: this room's game lives in memory, so it only sleeps when it can be rebuilt (the bar's closed screen) -----
  connFields() { return ["role", "pid", "ctrl", "host"]; }
  onMessageError(conn, err) { console.error(err); this.send(conn, { t: "error", msg: "Something went wrong." }); }
  async loadState() {
    if (this.game) return;
    const session = await this.ctx.storage.get("session");
    const room = (session && session.room) || await this.ctx.storage.get("room");
    if (room) await this.init(room, session && session.format);
  }
  async settle() { for (const c of this.conns) this.persistConn(c); }
  scheduleSave() {}
  recoverable() { return !!(this.barGame && this.game === this.barGame && this.barGame.phase === "closed"); }
  setKeep(on) { // a room that can't be rebuilt must stay in memory: a cheap interval stops the runtime from evicting it
    if (on && !this.keep) this.keep = setInterval(() => {}, 30000);
    else if (!on && this.keep) { clearInterval(this.keep); this.keep = null; }
  }

  async init(roomId, format = null) {
    const room = roomById(roomId);
    const isSession = !!(format && format !== "bar");
    this.sessionFormat = isSession ? format : null;
    // A switcher session is a lobby-style game in this location, not the Main Bar's always-on Quickfire loop
    // and not the karaoke/party booking's primary game. It has its own party code.
    const kind = isSession ? "room" : room.kind;
    const booking = room.kind === "room" ? await currentBooking(this.env, roomId) : null;
    const loaded = await loadBank(this.env, bundled, null); this.bankInfo = { ...loaded, at: Date.now() };
    this.meta = metaFor(loaded.bank);
    // Host clips play on the bar TV only when BAR_HOST_VIDEOS=1; in a room only when the renter ticks the box in setup.
    this.game = new Game({ kind, bank: loaded.bank, roomId, booking, code: kind === "room" ? randCode(4) : null, reward: this.env.REWARD_LABEL || "", hostVideos: !isSession && room.kind === "bar" && String(this.env.BAR_HOST_VIDEOS || "") === "1" });
    this.joinToken = kind === "room" ? randCode(6, "abcdefghjkmnpqrstuvwxyz23456789") : "bar";
    this.ctrlPids = new Set();
    if (isSession) {
      this.game.configure({ mode: "solo", genres: [], rounds: [{ format, count: FORMATS[format].count }], host: false });
      return;
    }
    if (room.kind === "bar") {
      this.barGame = this.game;
      // Quickfire breaks (bar only). The plan lives on the Quickfire game, so it stays attached when a night or host game is swapped in.
      this.breakPlan = new BreakPlan({ qr: (u) => renderSVG(u, { border: 2, ecc: "M", blackColor: "#13241a", whiteColor: "#ffffff" }) }); this.game.breakPlan = this.breakPlan;
      // When each commercial/ad last played is kept in the Durable Object's storage, so reloads and restarts don't replay them all (src/breaks.js, scheduled mode).
      try { this.breakPlan.setState(await this.ctx.storage.get("commercialState")); } catch (e) { console.error("commercialState read", e && e.message); }
      this.breakPlan.onPlayed = (st) => { this.ctx.storage.put("commercialState", st).catch(() => {}); };
      await this.refreshBreaks();
      await this.syncMode(Date.now());
    }
  }

  /** Quickfire break settings from the back office's TV feed (cached a minute). Failing quietly keeps the last good settings. */
  async refreshBreaks() {
    if (!this.breakPlan) return;
    try { this.breakPlan.setConfig(breakConfig(await loadFeed(this.env)), Date.now()); } catch (e) { console.error("breaks refresh", e && e.message); }
  }

  // ----- the bar TV's mode: Quickfire (in the bar's hours), closed (idle screen), a trivia night, or a game the host runs -----
  /** Re-read the owners' schedule and bar hours (at most once a minute). Failing quietly keeps the last good copy; with none: Quickfire all the time. */
  async refreshNights(force = false) {
    const ttl = Number(this.env.NIGHTS_TTL_SECS) > 0 ? Number(this.env.NIGHTS_TTL_SECS) * 1000 : NIGHTS_TTL_MS;
    if (this.refreshingNights || (!force && Date.now() - this.nightsInfo.at < ttl)) return;
    this.refreshingNights = true;
    try { const r = await loadNights(this.env, this.nightsInfo); this.nightsInfo = { ...r, at: Date.now() }; } finally { this.refreshingNights = false; }
  }
  hostState() { return { lastMsg: this.hostLastMsg || 0, connected: [...this.conns].some((c) => c.host), goneAt: this.hostGoneAt }; }
  closedInfo(now) {
    const nx = this.nightsInfo.nights.find((n) => n.startMs > now);
    return { opensAt: nextOpen(this.nightsInfo.hours, now), nextNight: nx ? { name: nx.name, startsAt: nx.startMs, formatName: FORMATS[nx.format].name } : null };
  }
  /**
   * Make the bar TV match the plan. A switch only happens at a graceful moment: a Quickfire question finishes and its answer is shown
   * first; a themed or hosted game finishes (and shows its winners) before Quickfire returns. Returns true when the screen changed.
   * Priority: a trivia night's window, then a host's game, then the bar's hours (open: Quickfire runs; closed: branded idle screen).
   */
  async syncMode(now) {
    if (!this.barGame) return false;
    await this.refreshNights().catch(() => {});
    const bar = this.barGame, g = this.game, info = this.nightsInfo;
    const want = activeNight(info.nights, now), open = isOpen(info.hours, now);
    if (g.phase === "final") { if (this.finalSince == null) this.finalSince = now; } else this.finalSince = null;
    const atRest = g.phase === "welcome" || g.phase === "lobby" || (g.phase === "final" && now - this.finalSince >= FINAL_LINGER_MS);
    if (this.switcherGame && g === this.switcherGame) { // a game the back-office TV switcher put on this TV
      if (want && want.format !== "bar" && atRest) { this.enterNight(want, now); return true; } // a scheduled night still takes over once this game is at rest
      return false;
    }
    if (this.hostGame && g === this.hostGame) { // the host is running a game
      if (want && want.format !== "bar" && atRest) { this.enterNight(want, now); return true; } // the night takes over; a signed-in host keeps running it
      if (canEndHosted(g, now, this.hostState(), this.finalSince)) { this.leaveSpecial(now); return true; }
      return false;
    }
    if (this.nightGame && g === this.nightGame) { // a themed game is up
      // The schedule can change while the night is up: use the current copy of this night (or treat a deleted one as ended now).
      const cur = info.nights.find((n) => n.id === g.nightRef.id) || { ...g.nightRef, endMs: Math.min(g.nightRef.endMs, now) };
      g.nightRef = cur; g.night = labelFor(cur);
      if (want && want.id === cur.id) return false;
      if (!canLeaveNight(g, now, cur, this.finalSince)) return false;
      this.leaveSpecial(now);
      if (want && want.format !== "bar") this.enterNight(want, now);
      return true;
    }
    // Quickfire (or its closed screen) is up
    if (want && want.format !== "bar") {
      if (bar.phase !== "closed" && !canLeaveQuickfire(bar, now)) return false;
      this.enterNight(want, now); return true;
    }
    const theme = want && want.genre !== "mixed" ? want.genre : null, label = want ? labelFor(want) : null;
    let changed = bar.theme !== theme || (bar.night?.name || null) !== (label?.name || null);
    if (changed) bar.setTheme(theme, label);
    if (open || want) {
      this.afterHoursWake = false; this.wakeLastActivity = 0;
      if (bar.phase === "closed") { bar.openBar(now); changed = true; } else if (bar.phase === "idle") { bar.start(now); changed = true; } // opening: starts by itself, no screen needed
    } else if (bar.phase !== "closed") {
      // After-hours pickup: a player started Quickfire from the idle screen. Keep it up until it has been idle
      // (no join or answer) for 10 minutes, then return to the branded idle screen. If nobody is still playing,
      // don't wait for the leftover question to finish.
      if (this.afterHoursWake && !afterHoursIdleDue(this.wakeLastActivity, now)) { /* pickup game still in use */ }
      else if (this.afterHoursWake && !bar.activePlayers().length) { bar.closeBar(this.closedInfo(now)); this.afterHoursWake = false; this.wakeLastActivity = 0; changed = true; } // leftover question, nobody playing
      else if (canLeaveQuickfire(bar, now)) { bar.closeBar(this.closedInfo(now)); this.afterHoursWake = false; this.wakeLastActivity = 0; changed = true; }
    } else { const ci = this.closedInfo(now); if (JSON.stringify(ci) !== JSON.stringify(bar.closedInfo)) { bar.closedInfo = ci; changed = true; } }
    return changed;
  }
  enterNight(night, now) {
    this.afterHoursWake = false; this.wakeLastActivity = 0;
    const bar = this.barGame;
    const ng = new Game({ kind: "room", bank: bar.bank, roomId: bar.roomId, booking: null, code: randCode(4), reward: this.env.REWARD_LABEL || "", hostVideos: false });
    ng.configure({ mode: "solo", genres: night.genre === "mixed" ? [] : [night.genre], rounds: [{ format: night.format, count: night.questions || FORMATS[night.format].count }], host: false });
    ng.night = labelFor(night); ng.nightRef = night; ng.breakPlan = this.breakPlan; // commercials play after a round's leaderboard here too
    if ([...this.conns].some((c) => c.host)) { ng.hostPresent = true; ng.manual = true; }
    this.ctrlPids.clear(); for (const c of this.conns) c.ctrl = false;
    bar.setTheme(null, null);
    this.hostGame = null; this.switcherGame = null; this.nightGame = ng; this.game = ng; this.finalSince = null;
  }
  /** A host signed in on the bar: their game takes over the TV (lobby, with a plain classic game ready; they can change the setup). */
  enterHosted(now) {
    this.afterHoursWake = false; this.wakeLastActivity = 0;
    const bar = this.barGame;
    const hg = new Game({ kind: "room", bank: bar.bank, roomId: bar.roomId, booking: null, code: randCode(4), reward: this.env.REWARD_LABEL || "", hostVideos: false });
    hg.configure({ mode: "solo", genres: [], rounds: [{ format: "classic", count: FORMATS.classic.count }], host: false });
    hg.hosted = true; hg.hostPresent = true; hg.manual = true; hg.breakPlan = this.breakPlan;
    this.ctrlPids.clear(); for (const c of this.conns) c.ctrl = false;
    bar.setTheme(null, null);
    this.nightGame = null; this.switcherGame = null; this.hostGame = hg; this.game = hg; this.finalSince = null;
  }
  /** Hand the TV back to the bar loop: Quickfire again if the bar is open (or a Quickfire night is on), otherwise the idle screen. */
  leaveSpecial(now) {
    const bar = this.barGame, info = this.nightsInfo, want = activeNight(info.nights, now);
    this.ctrlPids.clear(); for (const c of this.conns) { c.ctrl = false; c.host = false; }
    this.nightGame = null; this.hostGame = null; this.switcherGame = null; this.game = bar; this.finalSince = null; this.hostGoneAt = null;
    this.afterHoursWake = false; this.wakeLastActivity = 0;
    if (isOpen(info.hours, now) || want) {
      if (want && want.format === "bar") bar.setTheme(want.genre === "mixed" ? null : want.genre, labelFor(want)); else bar.setTheme(null, null);
      bar.phase = "idle"; bar.nextBarQuestion(now); // a fresh Quickfire question; the day's leaderboard carries on
    } else bar.closeBar(this.closedInfo(now));
  }
  /** The back-office TV switcher asked this room to show a format. Bar Quickfire returns to the bar loop; any other format opens that game's lobby so people can join (a game can't start with nobody in yet). */
  applySwitcher(body, now) {
    const format = String(body?.format || "");
    if (format === "bar") {
      if (!this.barGame) return { error: "GravCap Quickfire only runs on the Main Bar." };
      if (this.game !== this.barGame) this.leaveSpecial(now); else this.barGame.ensureBarRunning(now);
      return { ok: true, format: "bar", phase: this.game.phase };
    }
    if (!ROOM_FORMATS.includes(format)) return { error: "Unknown game." };
    // A second TV switching to a game already in progress must join it, not reset it.
    const cur = this.sessionFormat || this.game?.config?.rounds?.[0]?.format;
    if (cur === format && this.game && this.game.phase !== "final" && this.game.phase !== "welcome") {
      return { ok: true, format, phase: this.game.phase };
    }
    this.enterSwitcher(format, now);
    return { ok: true, format, phase: this.game.phase };
  }
  enterSwitcher(format, now) {
    if (this.barGame) {
      this.afterHoursWake = false; this.wakeLastActivity = 0;
      const bar = this.barGame;
      const sg = new Game({ kind: "room", bank: bar.bank, roomId: bar.roomId, booking: null, code: randCode(4), reward: this.env.REWARD_LABEL || "", hostVideos: false });
      sg.configure({ mode: "solo", genres: [], rounds: [{ format, count: FORMATS[format].count }], host: false });
      sg.breakPlan = this.breakPlan;
      this.ctrlPids.clear(); for (const c of this.conns) c.ctrl = false;
      bar.setTheme(null, null);
      this.hostGame = null; this.nightGame = null; this.switcherGame = sg; this.game = sg; this.finalSince = null;
      return;
    }
    // Karaoke / party room: set this format and return to the lobby. People already in stay so the game can start.
    this.game.configure({ mode: "solo", genres: [], rounds: [{ format, count: FORMATS[format].count }], host: false });
    this.game.resetToSetup();
  }

  /** Times to wake at even when nobody is connected (opening, closing, a night starting or ending, a host timeout). */
  nextBoundary(now) {
    const info = this.nightsInfo, t = [], g = this.game;
    const hc = nextHoursChange(info.hours, now); if (hc) t.push(hc);
    for (const n of info.nights) { if (n.startMs > now) t.push(n.startMs); if (n.endMs > now) t.push(n.endMs); }
    if (this.nightGame && g === this.nightGame) { const w = nightWakeAt(g, now, g.nightRef, this.finalSince); if (w) t.push(w); }
    if (this.hostGame && g === this.hostGame) { const w = hostedWakeAt(g, now, this.hostState(), this.finalSince); if (w) t.push(w); }
    if (this.afterHoursWake && g === this.barGame) {
      const idleAt = (this.wakeLastActivity || now) + AFTER_HOURS_IDLE_MS;
      t.push(idleAt > now ? idleAt : now + 1000);
    }
    // A heartbeat so a change the owner makes to the hours or schedule is noticed even when nobody is connected (every 10 minutes; ALARM_HEARTBEAT_SECS=0 turns it off).
    const hb = this.env.ALARM_HEARTBEAT_SECS === undefined ? 600 : Number(this.env.ALARM_HEARTBEAT_SECS);
    if (hb > 0) t.push(now + hb * 1000);
    return t.filter((x) => x > now).sort((a, b) => a - b)[0] ?? null;
  }
  /** Durable Object alarm: opens the bar, starts or ends a night and times out a host session with no screen or phone connected. */
  async alarm() {
    await this.wake();
    if (!this.game) {
      const session = await this.ctx.storage.get("session");
      const room = (session && session.room) || await this.ctx.storage.get("room");
      if (!room) return;
      await this.init(room, session && session.format);
    }
    this.alarmRuns = (this.alarmRuns || 0) + 1;
    const now = Date.now();
    await this.refreshNights(true).catch(() => {});
    await this.syncMode(now).catch(() => {});
    if (this.conns.size) this.game.tick(now);
    this.broadcast(); this.schedule();
  }

  async fetch(req) {
    const url = new URL(req.url); const roomId = url.searchParams.get("room"); const format = url.searchParams.get("format") || null;
    await this.wake();
    if (!this.game) await this.init(roomId, format);
    if (!this.roomStored) {
      this.roomStored = true;
      await this.ctx.storage.put("room", roomId); // so an alarm can wake this room with no one connected
      if (this.sessionFormat) await this.ctx.storage.put("session", { room: roomId, format: this.sessionFormat });
    }
    if (req.method === "POST" && url.pathname.startsWith("/api/control/")) {
      let body = {}; try { body = await req.json(); } catch { return Response.json({ error: "Bad JSON" }, { status: 400 }); }
      const out = this.applySwitcher(body, Date.now());
      if (out.error) return Response.json(out, { status: 400 });
      this.broadcast(); this.schedule();
      return Response.json(out);
    }
    if (req.headers.get("Upgrade") !== "websocket") return Response.json({ room: roomId, phase: this.game.phase, players: this.game.players.size, mode: this.game === this.hostGame ? "host" : this.game === this.nightGame ? "night" : this.game === this.switcherGame ? "switcher" : "bar", alarmRuns: this.alarmRuns });
    const { client } = this.acceptConn(null, { ctrl: false, host: false });
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Re-read the approved bank (at most every 15 minutes, or right away when forced). The next question uses it. */
  async refreshBank(force = false) {
    if (!this.game || this.refreshing || (!force && Date.now() - this.bankInfo.at < BANK_TTL_MS)) return;
    this.refreshing = true;
    try {
      const r = await loadBank(this.env, bundled, this.bankInfo); this.bankInfo = { ...r, at: Date.now() };
      const bar = this.barGame || this.game;
      if (r.bank !== bar.bank) { bar.bank = r.bank; bar.decks = {}; this.meta = metaFor(r.bank); }
    } finally { this.refreshing = false; }
  }

  send(conn, msg) { try { conn.ws.send(JSON.stringify(msg)); } catch { /* closed */ } }

  async onMessage(conn, raw) {
    if (typeof raw !== "string" || raw.length > 4000) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    const now = Date.now(); let res = null;
    if (m.t === "hello" && this.barGame) {
      // Nobody was watching and a Quickfire question ran out long ago: it is stale. Treat it as settled so a night or the idle screen can take over at once, else a fresh question starts below.
      const bg = this.barGame;
      if (this.game === bg && bg.deadline && !bg.paused && now - bg.deadline > 30000 && ["question", "reveal", "scores", "break"].includes(bg.phase)) { bg.phase = "idle"; bg.deadline = null; bg.q = null; bg.brk = null; }
      await this.syncMode(now).catch(() => {});
    }
    const g = this.game;
    const canRun = conn.host || conn.ctrl;
    if (conn.host && m.t !== "ping") this.hostLastMsg = now;
    if (conn.role === "spectator" && m.t !== "hello") return;
    switch (m.t) {
      case "hello": {
        // "spectator" = a read-only mirror of the TV (the back office's Live TV screens view). It gets the same picture as the TV,
        // never starts the bar game, and everything it sends after hello is ignored, so it can't change anything.
        conn.role = m.role === "tv" ? "tv" : m.role === "spectator" ? "spectator" : "player";
        if (conn.role === "player" && typeof m.pid === "string" && /^[a-z0-9-]{8,40}$/i.test(m.pid)) {
          conn.pid = m.pid;
          if (this.ctrlPids.has(m.pid)) conn.ctrl = true;
          if (g.players.has(m.pid)) g.setConnected(m.pid, true);
        }
        this.send(conn, { t: "meta", ...this.meta, room: roomById(g.roomId), joinOk: g.kind === "bar" || m.j === this.joinToken || conn.ctrl });
        g.ensureBarRunning(now); // any role: a bar that has not started yet must not leave a phone or mirror staring at an empty card
        break;
      }
      case "join": {
        if (!conn.pid) return this.send(conn, { t: "error", msg: "Reload the page and try again." });
        if (g.kind === "room" && m.j !== this.joinToken && !conn.ctrl && !g.players.has(conn.pid)) return this.send(conn, { t: "error", msg: "Scan the QR code on the room TV to join." });
        // After hours: a player starting a game wakes Quickfire from the idle screen (the TV switches, the ticker stays).
        if (this.barGame && this.game === this.barGame && this.game.phase === "closed") {
          this.game.openBar(now); this.afterHoursWake = true;
        }
        if (this.afterHoursWake) this.wakeLastActivity = now;
        res = g.join(conn.pid, m.name, m.team, now); break;
      }
      case "claim": {
        if (g.kind !== "room") return;
        if (String(m.code || "").trim().toUpperCase() !== g.code) return this.send(conn, { t: "error", msg: "That code doesn't match the one on the TV." });
        conn.ctrl = true; if (conn.pid) this.ctrlPids.add(conn.pid); res = { ok: true }; break;
      }
      case "hostLogin": {
        if (g.kind !== "room" && !this.barGame) return;
        if (!this.env.HOST_PIN || String(m.pin || "") !== String(this.env.HOST_PIN)) return this.send(conn, { t: "error", msg: "Wrong host PIN." });
        conn.host = true; this.hostLastMsg = now; this.hostGoneAt = null;
        if (this.barGame && this.game === this.barGame) this.enterHosted(now); // the host takes the bar TV over from Quickfire
        const tg = this.game; tg.hostPresent = true; tg.manual = true; res = { ok: true }; break;
      }
      case "endHosted": { // the host hands the TV back to Quickfire
        if (!conn.host || this.game !== this.hostGame) return;
        this.leaveSpecial(now); res = { ok: true }; break;
      }
      case "setup": if (!canRun) return; res = g.configure(m.config || {}); break;
      case "start": if (!canRun) return; if (g.kind === "room") await this.refreshBank(true); res = g.start(now); break;
      case "requestHost": if (!conn.ctrl) return; g.hostRequested = !!m.on; break;
      case "renameTeam": if (!canRun) return; g.renameTeam(m.i, m.name); break;
      case "answer": if (!conn.pid) return; res = g.answer(conn.pid, m.v, now); if (res && !res.error && this.afterHoursWake) this.wakeLastActivity = now; if (res.result) this.send(conn, { t: "guess", ...res }); break;
      case "pick": res = g.pickCell(conn.pid, m.cat, m.row, now, false, conn.host); break;
      case "lifeline": res = g.lifeline(conn.pid, m.kind); break;
      case "bank": res = g.bankIt(conn.pid); break;
      case "host": {
        // Renters can run their own game (pause, next, skip, reset). Score changes are host-only.
        const renterOk = ["pause", "next", "skip", "reset", "endRound"].includes(m.action) && !g.hostPresent;
        if (!(conn.host || (conn.ctrl && renterOk))) return this.send(conn, { t: "error", msg: "Only the host can do that." });
        res = g.hostAction(m.action, m.arg, now); break;
      }
      case "newBooking": { // host: fresh code + join link for the next party
        if (!conn.host) return; const b = await currentBooking(this.env, g.roomId); g.booking = b; g.code = randCode(4); this.joinToken = randCode(6, "abcdefghjkmnpqrstuvwxyz23456789");
        this.ctrlPids.clear(); for (const c of this.conns) c.ctrl = false; g.players.clear(); g.config = null; g.teams = []; g.hostRequested = false; g.resetToSetup(); break;
      }
      case "ping": return this.send(conn, { t: "pong", now });
      default: return;
    }
    if (res?.error) this.send(conn, { t: "error", msg: res.error });
    if (this.barGame) await this.syncMode(Date.now()).catch(() => {});
    this.broadcast(); this.schedule();
  }

  onClose(conn) {
    if (!this.conns.delete(conn)) return;
    const g = this.game;
    if (conn.pid && ![...this.conns].some((c) => c.pid === conn.pid)) g.setConnected(conn.pid, false);
    if (conn.host && ![...this.conns].some((c) => c.host)) { this.hostGoneAt = Date.now(); g.hostPresent = false; if (g.manual) g.hostAction("auto", true, Date.now()); }
    if (!this.conns.size) { clearTimeout(this.timer); this.timer = null; this.setKeep(false); if (this.barGame) this.schedule(); return; }
    this.broadcast(); this.schedule();
  }

  viewFor(conn, now, tv) {
    const g = this.game;
    if (conn.role === "tv" || conn.role === "spectator") return tv;
    const v = conn.host ? { ...g.hostView(now), ...(conn.pid ? { you: g.playerView(conn.pid, now).you } : {}) } : g.playerView(conn.pid, now);
    v.role = { ctrl: conn.ctrl, host: conn.host };
    if (conn.ctrl || conn.host) v.code = g.code;
    return v;
  }
  broadcast() {
    const now = Date.now(); const g = this.game;
    const tv = { ...g.tvView(now), joinToken: this.joinToken };
    for (const c of this.conns) if (c.role) this.send(c, { t: "state", s: this.viewFor(c, now, tv) });
  }
  schedule() {
    clearTimeout(this.timer); this.timer = null;
    const now = Date.now();
    const boundary = this.barGame ? this.nextBoundary(now) : null;
    const asleep = this.recoverable(); // the bar's closed screen: nothing to tick, so no timers; alarms keep the schedule fresh
    if (this.barGame) { // the alarm covers the times nobody is connected
      let at = boundary ? boundary + 25 : null;
      if (asleep && this.conns.size) { const ttl = Number(this.env.NIGHTS_TTL_SECS) > 0 ? Number(this.env.NIGHTS_TTL_SECS) * 1000 : NIGHTS_TTL_MS; const poll = Math.max(now + 1000, this.nightsInfo.at + ttl) + 25; if (at == null || poll < at) at = poll; }
      if (at) this.ctx.storage.setAlarm(at).catch(() => {}); else this.ctx.storage.deleteAlarm().catch(() => {});
    }
    if (!this.conns.size) { this.setKeep(false); return; }
    if (asleep) { this.setKeep(false); return; }
    let d = this.game.deadline;
    if (boundary && (!d || boundary < d)) d = boundary;
    if (this.barGame && (this.game !== this.barGame || this.barGame.phase === "closed")) { // keep looking at the schedule while a special game or the idle screen is up
      const ttl = Number(this.env.NIGHTS_TTL_SECS) > 0 ? Number(this.env.NIGHTS_TTL_SECS) * 1000 : NIGHTS_TTL_MS;
      const poll = Math.max(now + 1000, this.nightsInfo.at + ttl); if (!d || poll < d) d = poll;
    }
    if (!d) { this.setKeep(true); return; }
    this.setKeep(false);
    this.timer = setTimeout(async () => {
      this.timer = null;
      let changed = false;
      if (this.barGame) changed = await this.syncMode(Date.now()).catch(() => false); // a graceful switch happens here, before the next question starts
      if (!changed && this.game.tick(Date.now())) changed = true;
      if (changed) this.broadcast();
      if (this.game.kind === "bar") { this.refreshBank().catch(() => {}); this.refreshBreaks(); }
      this.schedule();
    }, Math.max(0, d - now) + 25);
  }
}
