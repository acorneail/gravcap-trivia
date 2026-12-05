// GravCap Card Night: one CardRoom Durable Object per room. House events and bookings: staff start it from the TV switcher or the back office
// (POST /api/cards/<room>/control with the shared service token). Texas Hold'em, Euchre, Spades and Rummy share this shell: QR join,
// selfies, seats filling Pit 1 then Pit 2, a timed or match-length opening heat, an advancement interstitial, the Gravel Capital Final
// Table, and a champion. Standard rules; the Oxford / GravCap theme is visual only.
// This object deals and is the only place that sees every card: each phone gets only its own hand; the TV never gets a hand.
// Free play only: chips and points have no cash value. No real-money bets or buy-ins.
import { HibRoom } from "./hib.js";
import * as holdem from "./cardgames/holdem.js";
import * as euchre from "./cardgames/euchre.js";
import * as spades from "./cardgames/spades.js";
import * as rummy from "./cardgames/rummy.js";
import { shuffle } from "./cardgames/deck.js";

export const GAMES = { holdem, euchre, spades, rummy };
export const META = {
  holdem: { name: "Texas Hold'em", short: "Hold'em", size: 6, teams: false, short_pit: true },
  euchre: { name: "Euchre", short: "Euchre", size: 4, teams: true, short_pit: false },
  spades: { name: "Spades", short: "Spades", size: 4, teams: true, short_pit: false },
  rummy: { name: "Rummy", short: "Rummy", size: 4, teams: false, short_pit: true },
};
export const MAX_PLAYERS = 24, FINAL_SIZE = 6;
export const T = { ACT: 20e3, COUNTDOWN: 10e3, HEAT: 15 * 60e3, FINAL_CLOCK: 20 * 60e3, ADVANCE: 15e3, TICK: 250 };
export const T_QA = { ...T, COUNTDOWN: 4e3, HEAT: 75e3, FINAL_CLOCK: 120e3, ADVANCE: 6e3 };
const COLORS = ["#f0a92c", "#7cba3d", "#ff6b9d", "#e2553f", "#4db2e0", "#a07ce0", "#2fbfa0", "#f07a2c", "#e04d9a", "#5a8cf0", "#9bd14a", "#d4553f",
  "#38c4d8", "#c27a3a", "#f2b8c6", "#6fd08c", "#ffcd5a", "#8f6ad8", "#3fa7a0", "#e8905a", "#b0b8c0", "#ff8fb1", "#7f9cc0", "#e0d040"];
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);
const cryptoRand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

/** Split n players into k pits as evenly as possible, keeping join order (Pit 1 fills first). */
export function balance(ids, k) { const out = Array.from({ length: k }, () => []); const base = Math.floor(ids.length / k), extra = ids.length % k; let p = 0; for (let i = 0; i < k; i++) { const n = base + (i < extra ? 1 : 0); out[i] = ids.slice(p, p + n); p += n; } return out; }

/** Seat the opening pits. Team games: full pits of 4 (leftovers wait), partners shuffled and sat across. */
export function seatPits(game, ids, rand) {
  const m = META[game];
  if (m.teams) {
    const k = Math.floor(ids.length / 4);
    const pits = []; for (let i = 0; i < k; i++) pits.push(shuffle(ids.slice(i * 4, i * 4 + 4), rand));
    return { pits, waiting: ids.slice(k * 4) };
  }
  if (ids.length < 2) return { pits: [], waiting: ids.slice() };
  return { pits: balance(ids, Math.ceil(ids.length / m.size)), waiting: [] };
}

/** Who advances to the Gravel Capital Final Table. pits: [{ pids, table }]. Returns { finalists, lines }. */
export function advancers(game, pits) {
  const G = GAMES[game];
  if (game === "holdem") {
    const all = pits.map((p, k) => G.standing(p.table).map((s) => ({ ...s, pit: k }))).flat();
    const per = pits.length <= 3 ? Math.floor(FINAL_SIZE / pits.length) : 1;
    const picked = [];
    pits.forEach((p, k) => all.filter((s) => s.pit === k && s.score > 0).sort((a, b) => b.score - a.score).slice(0, per).forEach((s) => picked.push({ ...s, why: per === 1 ? "Pit chip leader" : "Top of the pit" })));
    const rest = all.filter((s) => s.score > 0 && !picked.some((x) => x.pid === s.pid)).sort((a, b) => b.score - a.score);
    while (picked.length < FINAL_SIZE && rest.length) picked.push({ ...rest.shift(), why: "Wild card · next-highest stack" });
    return { finalists: picked.map((s) => s.pid), chips: picked.map((s) => s.score), lines: picked };
  }
  if (META[game].teams) {
    const teams = pits.map((p, k) => { const r = G.result(p.table); return { pit: k, team: r.team, margin: r.margin, score: r.score ?? p.table.score[r.team], bags: r.bags ?? 0, finishedAt: r.finishedAt, pids: [p.pids[r.team], p.pids[r.team + 2]] }; });
    teams.sort(game === "spades" ? (a, b) => b.score - a.score || a.bags - b.bags || a.finishedAt - b.finishedAt : (a, b) => b.margin - a.margin || a.finishedAt - b.finishedAt);
    const top = teams.slice(0, 2);
    const lines = top.flatMap((t, rank) => t.pids.map((pid) => ({ pid, pit: t.pit, score: t.score, why: game === "spades" ? `Pit winners · ${t.score} points` : `Pit winners · won by ${t.margin}` })));
    // final seats: team A at 0 and 2, team B at 1 and 3 — partners stay together and sit across
    const finalists = top.length === 2 ? [top[0].pids[0], top[1].pids[0], top[0].pids[1], top[1].pids[1]] : top.flatMap((t) => t.pids);
    return { finalists, lines, teams: top };
  }
  const lines = pits.map((p, k) => { const r = G.result(p.table); return { pid: p.pids[r.seat], pit: k, score: r.score, why: `Won Pit ${k + 1} · ${r.score} points` }; });
  return { finalists: lines.map((l) => l.pid), lines };
}

export class CardRoom extends HibRoom {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env || {};
    this.timing = this.env.CARDS_QA === "1" ? T_QA : T;
    this.rand = cryptoRand; this.clock = () => Date.now();
    this.conns = new Set(); this.timer = null;
    this.reset();
  }

  reset() {
    this.phase = "idle"; this.night = null; this.players = new Map(); this.order = []; this.pits = []; this.waiting = []; this.final = null;
    this.paused = false; this.pausedLeft = null; this.ends = 0; this.heatEnds = 0; this.finalEnds = 0; this.blindsUp = false;
    this.advance = null; this.champion = null; this.moments = []; this.momentSeq = 0;
  }

  async fetch(req) {
    const url = new URL(req.url); this.roomId = url.searchParams.get("room") || "bar"; await this.wake();
    const sm = url.pathname.match(/\/selfie\/([a-z0-9]{6,24})$/);
    if (sm) {
      const p = this.players.get(sm[1]); const m = p && p.selfie && p.selfie.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
      if (!m) return new Response("No selfie", { status: 404 });
      return new Response(Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)), { headers: { "content-type": m[1], "cache-control": "public, max-age=300" } });
    }
    if (url.pathname.endsWith("/control")) {
      let body = {}; try { body = await req.json(); } catch {}
      const out = this.control(body, this.clock());
      await this.settle();
      return Response.json(out, { status: out.error ? 400 : 200, headers: { "cache-control": "no-store" } });
    }
    if (req.headers.get("Upgrade") !== "websocket") return Response.json({ room: this.roomId, phase: this.phase, players: this.order.length });
    const { client, conn } = this.acceptConn(url.searchParams.get("role") === "tv" ? "tv" : "phone");
    this.send(conn, this.stateMsg());
    await this.settle();
    return new Response(null, { status: 101, webSocket: client });
  }

  send(conn, msg) { try { conn.ws.send(typeof msg === "string" ? msg : JSON.stringify(msg)); } catch { /* closed */ } }
  broadcast(msg, pred) { const s = JSON.stringify(msg); for (const c of this.conns) if (!pred || pred(c)) this.send(c, s); }
  sendYou(p) { const s = JSON.stringify(this.youMsg(p)); for (const c of this.conns) if (c.pid === p.id) this.send(c, s); }
  update() { this.broadcast(this.stateMsg()); for (const p of this.players.values()) this.sendYou(p); }

  // ---------------- staff (back office) ----------------
  control(b, now) {
    const a = String(b.action || "");
    if (a === "status") return this.status();
    if (a === "setup") {
      if (!GAMES[b.game]) return { error: "Pick Texas Hold'em, Euchre, Spades or Rummy." };
      if (this.phase !== "idle" && this.phase !== "champion") return { error: "A Card Night is already running here. End it first." };
      this.reset();
      this.night = { game: b.game, prize: clean(b.prize, 120), event: clean(b.event, 80), heatMin: Math.min(30, Math.max(5, Number(b.heatMin) || 15)) };
      if (this.env.CARDS_QA !== "1") this.timing = { ...T, HEAT: this.night.heatMin * 60e3 };
      this.phase = "lobby"; this.update(); this.ensureTimer();
      return this.status();
    }
    if (!this.night) return { error: "No Card Night is set up in this room." };
    if (a === "start") {
      if (this.phase !== "lobby") return { error: "The lobby is already closed." };
      const ids = this.order.filter((id) => !this.players.get(id).gone);
      const { pits } = seatPits(this.night.game, ids, this.rand);
      if (!pits.length) return { error: META[this.night.game].teams ? "Euchre and Spades need at least 4 players." : "At least 2 players need to join first." };
      this.phase = "countdown"; this.ends = now + this.timing.COUNTDOWN; this.update();
      return this.status();
    }
    if (a === "pause") { if (!this.paused && ["countdown", "heat", "advance", "final"].includes(this.phase)) this.pause(now); return this.status(); }
    if (a === "resume") { if (this.paused) this.resume(now); return this.status(); }
    if (a === "end") { this.reset(); this.update(); return this.status(); }
    if (a === "skip") { // a dropped phone: play the auto action for whoever the pit is waiting on
      const pit = this.livePits().find((p) => p.no === Number(b.pit));
      if (!pit || pit.table.turn < 0) return { error: "That pit isn't waiting on anyone." };
      this.autoAct(pit, now); return this.status();
    }
    return { error: "Unknown action." };
  }
  status() {
    const name = (id) => this.players.get(id)?.name || "Player";
    return {
      ok: true, phase: this.phase, paused: this.paused, night: this.night, players: this.order.map((id) => ({ id, name: name(id), gone: !!this.players.get(id)?.gone })),
      pits: this.livePits().map((p) => ({ no: p.no, done: !!p.table.done, waitingOn: p.table.turn >= 0 ? name(p.pids[p.table.turn]) : "", players: p.pids.map(name) })),
      waiting: this.waiting.map(name), champion: this.champion,
    };
  }
  pause(now) { this.paused = true; this.pausedAt = now; }
  resume(now) {
    const d = now - this.pausedAt; this.paused = false;
    for (const k of ["ends", "heatEnds", "finalEnds"]) if (this[k]) this[k] += d;
    for (const p of this.livePits()) { if (p.turnEnds) p.turnEnds += d; if (p.table.holdUntil) p.table.holdUntil += d; }
    this.update();
  }

  // ---------------- phones ----------------
  onMessage(conn, raw) {
    if (typeof raw !== "string" || raw.length > 90000) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (conn.role === "tv") return;
    const now = this.clock();
    if (m.t === "join") return this.join(conn, m, now);
    const p = conn.pid && this.players.get(conn.pid); if (!p) return;
    p.gone = 0;
    if (m.t === "act" && !this.paused) {
      const pit = this.livePits().find((x) => x.pids.includes(p.id)); if (!pit) return;
      const seat = pit.pids.indexOf(p.id);
      if (GAMES[pit.table.game].act(pit.table, seat, m, now)) this.afterAct(pit, now);
      else this.sendYou(p);
    }
  }

  join(conn, m, now) {
    const pid = /^[a-z0-9]{6,24}$/.test(m.pid || "") ? m.pid : null; if (!pid) return;
    let p = this.players.get(pid);
    if (!p) {
      if (this.phase !== "lobby") return this.send(conn, { t: "closed", phase: this.phase });
      if (this.order.length >= MAX_PLAYERS) return this.send(conn, { t: "full", max: MAX_PLAYERS });
      p = { id: pid, name: "Player", color: COLORS[this.order.length % COLORS.length], selfie: "", sv: 0, gone: 0 };
      this.players.set(pid, p); this.order.push(pid);
    }
    for (const c of this.conns) if (c !== conn && c.pid === pid) { c.pid = null; try { c.ws.close(4000, "Opened on another screen"); } catch {} }
    conn.pid = pid; p.gone = 0;
    const name = clean(m.name, 16); if (name) p.name = name;
    const sf = typeof m.selfie === "string" && m.selfie.length < 80000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(m.selfie) ? m.selfie : "";
    if (sf && sf !== p.selfie) { p.selfie = sf; p.sv++; }
    this.update(); this.ensureTimer();
  }

  onClose(conn) {
    this.conns.delete(conn);
    const p = conn.pid && this.players.get(conn.pid);
    if (p && ![...this.conns].some((c) => c.pid === p.id)) {
      p.gone = Date.now();
      if (this.phase === "lobby") { this.players.delete(p.id); this.order = this.order.filter((id) => id !== p.id); this.update(); }
    }
    if (!this.conns.size) this.stopTimer();
  }

  // ---------------- the night ----------------
  livePits() { return this.phase === "final" || (this.phase === "champion" && this.final) ? (this.final ? [this.final] : []) : this.pits; }

  makePit(no, pids, opts, now) {
    const G = GAMES[this.night.game];
    const table = G.create(pids, opts, this.rand); G.begin(table, now);
    return { no, pids, table, seq: -1, turnEnds: 0 };
  }

  beginHeat(now) {
    const ids = this.order.filter((id) => !this.players.get(id).gone);
    const { pits, waiting } = seatPits(this.night.game, ids, this.rand);
    if (!pits.length) { this.phase = "lobby"; this.update(); return; }
    this.waiting = waiting;
    if (pits.length === 1) return this.beginFinal(pits[0], null, now); // one pit: it is the Gravel Capital Final Table
    this.pits = pits.map((pids, k) => this.makePit(k + 1, pids, {}, now));
    this.phase = "heat"; this.blindsUp = false;
    this.heatEnds = this.night.game === "holdem" ? now + this.timing.HEAT : 0;
    this.moment({ k: "start", text: "Cards are in the air · good luck" });
    this.syncTurns(now); this.update();
  }

  beginFinal(pids, chips, now) {
    this.final = this.makePit(0, pids, chips ? { chips } : {}, now);
    this.phase = "final"; this.blindsUp = false;
    this.finalEnds = this.night.game === "holdem" ? now + this.timing.FINAL_CLOCK : 0;
    if (this.night.game === "holdem" && chips) this.final.table.blinds = holdem.BLINDS[1];
    this.syncTurns(now); this.update();
  }

  finishHeat(now) {
    const adv = advancers(this.night.game, this.pits.map((p) => ({ pids: p.pids, table: p.table })));
    if (adv.finalists.length < 2) return this.crown(adv.finalists, now);
    this.advance = { ...adv, lines: adv.lines.map((l) => ({ ...l, name: this.players.get(l.pid)?.name || "Player" })) };
    this.phase = "advance"; this.ends = now + this.timing.ADVANCE;
    this.moment({ k: "advance", text: `${adv.finalists.length} to the Gravel Capital Final Table` });
    this.update();
  }

  crown(pidsOrNull, now) {
    const g = this.night.game, t = this.final ? this.final.table : null;
    let pids = pidsOrNull, detail = "";
    if (t) {
      if (g === "holdem") { const best = holdem.standing(t).sort((a, b) => b.score - a.score)[0]; pids = [best.pid]; detail = `${best.score.toLocaleString("en-US")} chips`; }
      else if (META[g].teams) { const r = GAMES[g].result(t); pids = [this.final.pids[r.team], this.final.pids[r.team + 2]]; detail = `${t.score[r.team]} to ${t.score[1 - r.team]}`; }
      else { const r = rummy.result(t); pids = [this.final.pids[r.seat]]; detail = `${r.score} points`; }
    }
    this.champion = { pids, names: pids.map((id) => this.players.get(id)?.name || "Player"), detail, prize: this.night.prize };
    this.phase = "champion"; this.ends = 0;
    this.moment({ k: "champion", text: `${this.champion.names.join(" & ")} take${pids.length > 1 ? "" : "s"} the night` });
    this.update();
  }

  moment(m) { this.momentSeq++; const x = { ...m, id: this.momentSeq }; this.moments.push(x); if (this.moments.length > 8) this.moments.shift(); }

  afterAct(pit, now) {
    const t = pit.table;
    while (t.events.length) {
      const e = t.events.shift();
      if (!["showdown", "euchre", "loner", "nil", "goout"].includes(e.k)) continue;
      const pid = e.pid || (e.seat >= 0 ? pit.pids[e.seat] : null);
      const who = pid ? this.players.get(pid)?.name : "";
      const label = { showdown: "Showdown", euchre: "Euchre!", loner: "Loner sweep", nil: e.text, goout: "Rummy!" }[e.k];
      if (e.k === "showdown" && (t.showdown?.pot || 0) < 2000) continue; // only the big pots flash
      this.moment({ k: e.k, pit: pit.no, name: who, text: e.k === "showdown" ? `${who} takes ${t.showdown.pot.toLocaleString("en-US")} with ${e.text.toLowerCase()}` : `${label}${who ? ` · ${who}` : ""}` });
    }
    this.syncTurns(now);
    this.checkDone(now);
    this.update();
  }

  syncTurns(now) {
    for (const p of this.livePits()) {
      if (p.table.turn >= 0 && p.table.turnSeq !== p.seq) { p.seq = p.table.turnSeq; p.turnEnds = now + this.timing.ACT; }
      if (p.table.turn < 0) p.turnEnds = 0;
    }
  }

  autoAct(pit, now) {
    const G = GAMES[pit.table.game], seat = pit.table.turn; if (seat < 0) return;
    const a = G.auto(pit.table, seat);
    if (a && G.act(pit.table, seat, a, now)) { pit.table.autoNote = { pid: pit.pids[seat], at: now }; this.afterAct(pit, now); }
  }

  checkDone(now) {
    if (this.phase === "heat" && this.pits.every((p) => p.table.done)) return this.finishHeat(now);
    if (this.phase === "final" && this.final.table.done) return this.crown(null, now);
  }


  tickMs() { return this.timing.TICK; }
  needsTimer() { return !this.paused && ["countdown", "heat", "advance", "final"].includes(this.phase); }

  tick(now = this.clock()) {
    if (this.paused) { if (now - (this.lastSend || 0) >= 2000) { this.lastSend = now; this.broadcast(this.stateMsg()); } return; }
    const ph = this.phase;
    if (ph === "countdown" && now >= this.ends) return this.beginHeat(now);
    if (ph === "advance" && now >= this.ends) { const a = this.advance; this.pits = []; return this.beginFinal(a.finalists, this.night.game === "holdem" ? a.chips : null, now); }
    if (ph === "heat" || ph === "final") {
      const clock = ph === "heat" ? this.heatEnds : this.finalEnds;
      if (this.night.game === "holdem" && clock) {
        const len = ph === "heat" ? this.timing.HEAT : this.timing.FINAL_CLOCK;
        if (!this.blindsUp && ph === "heat" && now >= clock - len / 2) { this.blindsUp = true; for (const p of this.pits) p.table.blindsNext = holdem.BLINDS[1]; this.moment({ k: "blinds", text: "Blinds go up · 200 / 400" }); }
        if (now >= clock) for (const p of this.livePits()) p.table.lastHand = true; // finish the hand in play, then the heat (or final) ends
      }
      let changed = false;
      for (const p of this.livePits()) {
        const G = GAMES[p.table.game];
        if (p.table.holdUntil && now >= p.table.holdUntil) { G.step(p.table, now); changed = true; }
        if (p.table.turn >= 0 && p.turnEnds && now >= p.turnEnds) this.autoAct(p, now);
      }
      if (changed) { this.syncTurns(now); this.checkDone(now); this.update(); return; }
    }
    if (now - (this.lastSend || 0) >= 1000) { this.lastSend = now; this.broadcast(this.stateMsg()); }
  }

  // ---------------- messages ----------------
  stateMsg() {
    const g = this.night?.game || null;
    const pitView = (p) => ({ no: p.no, done: !!p.table.done, turnEnds: p.turnEnds, pids: p.pids, view: GAMES[g].publicView(p.table), auto: p.table.autoNote || null });
    // lobby: tentative pits by join order so guests see where they'll sit
    let lobbyPits = null;
    if (this.phase === "lobby" && g) { const ids = this.order; const size = META[g].size; lobbyPits = []; for (let i = 0; i < ids.length; i += size) lobbyPits.push(ids.slice(i, i + size)); }
    return {
      t: "state", now: Date.now(), room: this.roomId, phase: this.phase, paused: this.paused, game: g, gameName: g ? META[g].name : "", teams: g ? META[g].teams : false,
      event: this.night?.event || "", prize: this.night?.prize || "", ends: this.ends, ms: { COUNTDOWN: this.timing.COUNTDOWN, HEAT: this.timing.HEAT, FINAL_CLOCK: this.timing.FINAL_CLOCK, ACT: this.timing.ACT }, heatEnds: this.heatEnds, finalEnds: this.finalEnds,
      blinds: g === "holdem" ? (this.blindsUp ? holdem.BLINDS[1] : holdem.BLINDS[0]) : null,
      players: this.order.map((id) => { const p = this.players.get(id); return { id, name: p.name, color: p.color, sv: p.sv, gone: !!p.gone }; }),
      lobbyPits, waiting: this.waiting,
      pits: this.phase === "heat" ? this.pits.map(pitView) : [],
      final: this.final && (this.phase === "final" || this.phase === "champion") ? pitView(this.final) : null,
      advance: this.phase === "advance" ? this.advance : null, champion: this.champion, moments: this.moments.slice(-4),
    };
  }

  youMsg(p) {
    const g = this.night?.game;
    const pit = this.livePits().find((x) => x.pids.includes(p.id));
    const base = { t: "you", id: p.id, name: p.name, color: p.color, sv: p.sv, phase: this.phase };
    if (!pit) {
      const out = this.phase === "advance" && this.advance && !this.advance.finalists.includes(p.id);
      const lobbyPit = this.phase === "lobby" ? Math.floor(this.order.indexOf(p.id) / (g ? META[g].size : 6)) + 1 : 0;
      return { ...base, status: this.phase === "lobby" || this.phase === "countdown" ? "waiting" : this.waiting.includes(p.id) ? "bench" : this.phase === "advance" ? (out ? "out" : "advancing") : "out", lobbyPit };
    }
    const seat = pit.pids.indexOf(p.id), G = GAMES[g], priv = G.privateView(pit.table, seat);
    const partner = META[g].teams ? pit.pids[(seat + 2) % 4] : null;
    return { ...base, status: this.phase === "final" ? "final" : "playing", pit: pit.no, seat, partner, turnEnds: pit.table.turn === seat ? pit.turnEnds : 0, myTurn: pit.table.turn === seat, ...priv, done: !!pit.table.done };
  }
}
