// GravCap Saloon (Quickfire blackjack): one SaloonRoom Durable Object per screen (same room ids as trivia, kart, bowling and Fair Shot).
// One table, one dealer, up to 24 players, 8 hands. Every seated player gets their own hand on their phone and plays it against the same
// dealer at the same time. This object is the referee and the only place that sees every card: each phone is sent only its own hand,
// the TV gets the dealer's cards, each stool's status and the chip leaderboard (never a player's cards).
// Free play only: saloon chips have no cash value; there are no real-money bets or buy-ins.
import { HibRoom } from "./hib.js";
import { MAX_PLAYERS, HANDS, ANTE, BETS, START_CHIPS, COLORS, makeShoe, handValue, isBlackjack, dealerDraws, settle, dealerPeeks, nextBet } from "../public/saloon/rules.js";

export const T = {
  LOBBY: 45e3, WELCOME: 6500, DEAL: 2500, ACT: 15e3, CLOCK_AT: 6000, ALL_IN_GRACE: 700,
  FLIP: 1600, DRAW: 900, RESULTS: 5000, BET: 3000, FINAL: 25e3, TICK: 250, DROP: 25e3,
};
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);
const cryptoRand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

export class SaloonRoom extends HibRoom {
  constructor(ctx, env) {
    super(ctx, env);
    this.conns = new Set(); this.players = new Map(); this.seated = [];
    this.phase = "lobby"; this.phaseEnds = 0; this.timer = null; this.gameNo = 0; this.hand = 0;
    this.dealer = []; this.holeShown = false; this.shoe = []; this.clockCued = false; this.drawAt = 0; this.rand = cryptoRand;
    this.timing = T;
  }

  async fetch(req) {
    const url = new URL(req.url); this.roomId = url.searchParams.get("room") || "bar"; await this.wake();
    const sm = url.pathname.match(/\/selfie\/([a-z0-9]{6,24})$/);
    if (sm) {
      const p = this.players.get(sm[1]); const m = p && p.selfie && p.selfie.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
      if (!m) return new Response("No selfie", { status: 404 });
      return new Response(Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)), { headers: { "content-type": m[1], "cache-control": "public, max-age=300" } });
    }
    if (req.headers.get("Upgrade") !== "websocket") return Response.json({ room: this.roomId, phase: this.phase, players: this.seated.length });
    const { client, conn } = this.acceptConn(url.searchParams.get("role") === "tv" ? "tv" : "phone");
    this.send(conn, this.stateMsg());
    await this.settle();
    return new Response(null, { status: 101, webSocket: client });
  }

  send(conn, msg) { try { conn.ws.send(typeof msg === "string" ? msg : JSON.stringify(msg)); } catch { /* closed */ } }
  broadcast(msg, pred) { const s = JSON.stringify(msg); for (const c of this.conns) if (!pred || pred(c)) this.send(c, s); }
  cue(clip) { this.broadcast({ t: "cue", clip, hand: this.hand, at: Date.now() }, (c) => c.role === "tv"); }
  sendYou(p) { const s = JSON.stringify(this.youMsg(p)); for (const c of this.conns) if (c.pid === p.id) this.send(c, s); }
  update(...ps) { this.broadcast(this.stateMsg()); for (const p of ps.length ? ps : this.players.values()) this.sendYou(p); }

  onMessage(conn, raw) {
    if (typeof raw !== "string" || raw.length > 90000) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (conn.role === "tv") return; // the TV and the owner's live screen only watch
    const now = Date.now();
    if (m.t === "join") return this.join(conn, m, now);
    const p = conn.pid && this.players.get(conn.pid); if (!p) return;
    p.seen = now; p.gone = 0;
    if (m.t === "start" && this.phase === "lobby" && this.seated.includes(p.id)) return this.beginGame(now);
    if (m.t === "bet") return this.setBet(p, m.n);
    if (m.t === "hit" || m.t === "stand" || m.t === "double") this.act(p, m.t, now);
  }

  join(conn, m, now) {
    const pid = /^[a-z0-9]{6,24}$/.test(m.pid || "") ? m.pid : null; if (!pid) return;
    let p = this.players.get(pid);
    if (!p) {
      if (this.seated.length >= MAX_PLAYERS) return this.send(conn, { t: "full", max: MAX_PLAYERS });
      const used = new Set(this.seated.map((id) => this.players.get(id)?.color));
      const col = COLORS.find(([c]) => !used.has(c)) || COLORS[this.seated.length % COLORS.length];
      p = { id: pid, name: "Player", color: col[0], accent: col[1], selfie: "", sv: 0, chips: START_CHIPS, wager: ANTE, joinedAt: now, seen: now, gone: 0, wins: 0, bjs: 0 };
      this.resetHand(p); this.players.set(pid, p); this.seated.push(pid);
    }
    for (const c of this.conns) if (c !== conn && c.pid === pid) { c.pid = null; try { c.ws.close(4000, "Opened on another screen"); } catch {} }
    conn.pid = pid; p.gone = 0; p.seen = now;
    const name = clean(m.name, 16); if (name) p.name = name;
    const sf = typeof m.selfie === "string" && m.selfie.length < 80000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(m.selfie) ? m.selfie : "";
    if (sf !== p.selfie) { p.selfie = sf; p.sv++; }
    if (this.phase === "lobby" && !this.phaseEnds) this.phaseEnds = now + this.timing.LOBBY;
    this.update(p); this.ensureTimer();
  }

  resetHand(p) { Object.assign(p, { inHand: false, cards: [], bet: 0, status: "", outcome: "", delta: 0, auto: false }); }

  beginGame(now) {
    this.dropGone(now, true);
    if (!this.seated.length) { this.phaseEnds = 0; return; }
    this.gameNo++; this.hand = 0;
    for (const id of this.seated) { const p = this.players.get(id); Object.assign(p, { chips: START_CHIPS, wins: 0, bjs: 0 }); this.resetHand(p); }
    this.phase = "welcome"; this.phaseEnds = now + this.timing.WELCOME; this.dealer = []; this.holeShown = false;
    this.cue("welcome"); this.update();
  }

  dropGone(now, all) {
    const keep = [];
    for (const id of this.seated) {
      const p = this.players.get(id);
      if (p && p.gone && (all || now - p.gone > this.timing.DROP)) this.players.delete(id); else if (p) keep.push(id);
    }
    this.seated = keep;
  }

  draw() { if (this.shoe.length < 20) this.shoe = makeShoe(this.rand); return this.shoe.pop(); }

  deal(now) {
    this.dropGone(now, false);
    const players = this.seated.map((id) => this.players.get(id));
    if (!players.some((p) => !p.gone)) return this.toLobby(now);
    this.hand++; this.shoe = makeShoe(this.rand); this.holeShown = false; this.clockCued = false;
    this.dealer = [this.draw()];
    for (const p of players) {
      this.resetHand(p);
      const bet = nextBet(p.chips, p.wager);
      if (!bet) { p.status = "next"; continue; } // 0 chips: sit this hand out
      p.inHand = true; p.bet = bet; p.wager = p.wager || ANTE; p.cards = [this.draw()];
    }
    for (const p of players) if (p.inHand) p.cards.push(this.draw());
    this.dealer.push(this.draw());
    let bjs = 0;
    for (const p of players) { if (isBlackjack(p.cards)) { p.status = "blackjack"; bjs++; } else p.status = "thinking"; }
    this.peekedBJ = dealerPeeks(this.dealer[0]) && isBlackjack(this.dealer);
    this.phase = "deal"; this.phaseEnds = now + this.timing.DEAL;
    this.cue("cards"); if (bjs >= 2) this.cue("woof");
    this.update();
  }

  act(p, what, now) {
    if (this.phase !== "act" || !p.inHand || p.status !== "thinking") return;
    if (what === "hit") {
      p.cards.push(this.draw()); const v = handValue(p.cards).total;
      if (v > 21) p.status = "bust"; else if (v === 21) p.status = "stand";
    } else if (what === "stand") p.status = "stand";
    else if (what === "double") {
      if (p.cards.length !== 2 || p.chips < p.bet * 2) return this.sendYou(p);
      p.bet = p.bet * 2; p.cards.push(this.draw());
      p.status = handValue(p.cards).total > 21 ? "bust" : "double";
    }
    if (this.inHand().every((x) => x.status !== "thinking") && this.phaseEnds - now > this.timing.ALL_IN_GRACE) this.phaseEnds = now + this.timing.ALL_IN_GRACE;
    this.update(p);
  }

  setBet(p, n) {
    if (!BETS.includes(Number(n))) return;
    p.wager = Number(n); // the deal clamps to what they can afford; the game never waits on this
    this.update(p);
  }

  inHand() { return this.seated.map((id) => this.players.get(id)).filter((p) => p && p.inHand); }

  reveal(now) {
    for (const p of this.inHand()) if (p.status === "thinking") { p.status = "stand"; p.auto = true; }
    this.phase = "dealer"; this.holeShown = true; this.cue("flip");
    // Nobody left to beat (everyone busted): the dealer doesn't draw. Otherwise the dealer draws to 17, one card every DRAW ms.
    const live = this.inHand().some((p) => p.status !== "bust" && !(p.status === "blackjack"));
    this.pending = live && !this.peekedBJ ? dealerDraws([...this.dealer], () => this.draw()) : [];
    this.drawAt = now + this.timing.FLIP; this.phaseEnds = this.drawAt + this.pending.length * this.timing.DRAW;
    this.update();
  }

  results(now) {
    const counts = { win: 0, blackjack: 0, lose: 0, bust: 0, push: 0 };
    for (const p of this.inHand()) {
      const r = settle(p.cards, this.dealer, p.bet);
      p.outcome = r.outcome; p.delta = r.delta; p.chips += r.delta; counts[r.outcome]++;
      if (r.delta > 0) p.wins++; if (r.outcome === "blackjack") p.bjs++;
    }
    this.counts = counts;
    this.phase = "results"; this.phaseEnds = now + this.timing.RESULTS;
    this.update();
  }

  // A short, dedicated window after every hand (except the last) to change the next bet. The deal starts when it ends; nobody is waited on.
  toBets(now) {
    this.phase = "bet"; this.phaseEnds = now + this.timing.BET;
    this.update();
  }

  final(now) {
    this.phase = "final"; this.phaseEnds = now + this.timing.FINAL; this.cue("champion"); this.update();
  }

  toLobby(now) {
    this.phase = "lobby"; this.hand = 0; this.dealer = []; this.holeShown = false; this.counts = null;
    this.dropGone(now, true);
    for (const id of this.seated) { const p = this.players.get(id); p.chips = START_CHIPS; p.wager = ANTE; p.wins = 0; p.bjs = 0; this.resetHand(p); }
    this.phaseEnds = this.seated.length ? now + this.timing.LOBBY : 0;
    this.update();
  }

  ranked() {
    return this.seated.map((id) => this.players.get(id)).filter(Boolean)
      .sort((a, b) => b.chips - a.chips || b.wins - a.wins || a.joinedAt - b.joinedAt);
  }

  dealerView() {
    const cards = this.holeShown ? this.dealer : this.dealer.slice(0, 1).concat(this.dealer.length > 1 ? ["back"] : []);
    const shown = this.holeShown ? this.dealer : this.dealer.slice(0, 1);
    const v = handValue(shown);
    return { cards, total: shown.length ? v.total : 0, soft: v.soft, blackjack: this.holeShown && isBlackjack(this.dealer), bust: v.total > 21 };
  }

  stateMsg() {
    const now = Date.now(), rank = new Map(this.ranked().map((p, i) => [p.id, i + 1]));
    const seats = this.seated.map((id) => this.players.get(id)).filter(Boolean).map((p) => ({
      id: p.id, name: p.name, color: p.color, sv: p.selfie ? p.sv : 0, chips: p.chips, rank: rank.get(p.id),
      inHand: p.inHand, status: p.inHand ? p.status : "next", outcome: this.phase === "results" || this.phase === "final" || this.phase === "bet" ? p.outcome : "",
      bet: p.inHand && (this.phase === "deal" || this.phase === "act" || this.phase === "dealer" || this.phase === "results") ? (p.bet || 0) : nextBet(p.chips, p.wager),
      delta: this.phase === "results" ? p.delta : 0, away: p.gone ? 1 : 0, auto: p.auto ? 1 : 0, wins: p.wins, bjs: p.bjs,
    }));
    const hand = this.inHand();
    return {
      t: "state", now, phase: this.phase, ends: this.phaseEnds || 0, hand: this.hand, hands: HANDS, ante: ANTE, start: START_CHIPS,
      max: MAX_PLAYERS, count: seats.length, gameNo: this.gameNo, dealer: this.dealerView(), seats,
      inHand: hand.length, locked: hand.filter((p) => p.status !== "thinking").length,
      counts: this.phase === "results" ? this.counts : null,
    };
  }

  youMsg(p) {
    const v = handValue(p.cards || []);
    return {
      t: "you", id: p.id, name: p.name, color: p.color, chips: p.chips, inHand: !!p.inHand, cards: p.cards || [], total: v.total, soft: v.soft && v.total <= 21,
      bet: p.inHand && p.bet && (this.phase === "deal" || this.phase === "act" || this.phase === "dealer" || this.phase === "results") ? p.bet : nextBet(p.chips, p.wager), wager: p.wager || ANTE,
      status: p.inHand ? p.status : "next", outcome: this.phase === "results" || this.phase === "final" || this.phase === "bet" ? p.outcome : "",
      delta: this.phase === "results" || this.phase === "bet" ? p.delta : 0, auto: !!p.auto,
      canDouble: this.phase === "act" && p.status === "thinking" && p.cards.length === 2 && p.chips >= p.bet * 2,
      canAct: this.phase === "act" && p.inHand && p.status === "thinking", hand: this.hand, gameNo: this.gameNo,
    };
  }

  onClose(conn) {
    this.conns.delete(conn);
    const p = conn.pid && this.players.get(conn.pid);
    if (p && ![...this.conns].some((c) => c.pid === p.id)) {
      p.gone = Date.now();
      if (this.phase === "lobby") { this.players.delete(p.id); this.seated = this.seated.filter((id) => id !== p.id); if (!this.seated.length) this.phaseEnds = 0; this.update(); }
    }
    if (!this.conns.size) this.stopTimer();
  }


  tickMs() { return this.timing.TICK; }
  needsTimer() { if (this.phase !== "lobby" || this.phaseEnds) return true; for (const p of this.players.values()) if (!p.gone) return true; return false; }

  tick(now = Date.now()) {
    const ph = this.phase;
    if (ph === "lobby") {
      if (this.phaseEnds && now >= this.phaseEnds) this.beginGame(now);
      else if (now - (this.lastSend || 0) >= 1000) { this.lastSend = now; this.broadcast(this.stateMsg()); }
      return;
    }
    if (ph !== "final" && !this.seated.some((id) => { const p = this.players.get(id); return p && !(p.gone && now - p.gone > this.timing.DROP); })) return this.toLobby(now);
    if (ph === "welcome" && now >= this.phaseEnds) return this.deal(now);
    if (ph === "deal" && now >= this.phaseEnds) {
      if (this.peekedBJ || this.inHand().every((p) => p.status !== "thinking")) return this.reveal(now);
      this.phase = "act"; this.phaseEnds = now + this.timing.ACT; return this.update();
    }
    if (ph === "act") {
      if (!this.clockCued && this.phaseEnds - now <= this.timing.CLOCK_AT && this.inHand().some((p) => p.status === "thinking")) { this.clockCued = true; this.cue("clock"); }
      if (now >= this.phaseEnds) return this.reveal(now);
    }
    if (ph === "dealer") {
      if (this.pending.length && now >= this.drawAt) {
        this.dealer.push(this.pending.shift()); this.drawAt = now + this.timing.DRAW;
        if (!this.pending.length && handValue(this.dealer).total > 21) this.cue("busts");
        return this.update();
      }
      if (!this.pending.length && now >= this.phaseEnds) return this.results(now);
    }
    if (ph === "results" && now >= this.phaseEnds) return this.hand >= HANDS ? this.final(now) : this.toBets(now);
    if (ph === "bet" && now >= this.phaseEnds) return this.deal(now);
    if (ph === "final" && now >= this.phaseEnds) return this.toLobby(now);
    if (now - (this.lastSend || 0) >= 1000) { this.lastSend = now; this.broadcast(this.stateMsg()); }
  }
}
