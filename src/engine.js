// GravCap Trivia game engine. Pure logic: no timers, no sockets. `now` (ms) is passed in so tests can drive time.
// The Durable Object (src/room.js) owns one Game, calls tick() on a timer, and sends views to TVs and phones.

export const GENRES = [
  { id: "history", label: "History", icon: "🏛️" },
  { id: "science", label: "Science", icon: "🔬" },
  { id: "geography", label: "Geography", icon: "🌎" },
  { id: "sports", label: "Sports", icon: "🏒" },
  { id: "movies", label: "Movies", icon: "🎬" },
  { id: "music", label: "Music", icon: "🎸" },
  { id: "tv", label: "TV", icon: "📺" },
  { id: "food", label: "Food & Drink", icon: "🍔" },
  { id: "beer", label: "Beer", icon: "🍺" },
  { id: "pop", label: "Pop Culture & Games", icon: "🎮" },
  { id: "books", label: "Books & Words", icon: "📚" },
  { id: "nature", label: "Animals & Nature", icon: "🦌" },
  { id: "local", label: "Around Here (Oxford & Michigan)", icon: "📍" },
];

import { GUIDE } from "./guide.js";
// Our own formats. No show names, logos or music.
export const FORMATS = {
  classic: { name: "Tap Room Classic", icon: "🍻", pool: "mc", input: "choice", q: 20, reveal: 7, count: 10, agg: "avg", blurb: "Four choices, 20 seconds, 100 points for every right answer." },
  rapid: { name: "Quick Pour", icon: "⚡", pool: "mc", input: "choice", q: 10, reveal: 6, count: 10, agg: "avg", blurb: "10 seconds a question. The faster you're right, the more you score (up to 1,000)." },
  board: { name: "The Tap Wall", icon: "🔲", pool: "mc", input: "choice", q: 20, reveal: 7, count: 10, agg: "avg", blurb: "Pick a category and a value off the Tap Wall. Bigger values, tougher questions." },
  toplist: { name: "Top of the Tap List", icon: "📋", pool: "toplist", input: "text", q: 50, reveal: 10, count: 4, agg: "claim", blurb: "Type answers that are on the list. First to name one claims it. Top answers are worth the most." },
  ladder: { name: "The Cap Climb", icon: "🪜", pool: "mc", input: "choice", q: 25, reveal: 7, count: 12, agg: "consensus", blurb: "12 rungs, each tougher. One miss drops you to your last safe rung. Lifelines: 50:50, Ask the Room, Safety Net. Bank it any time." },
  tf: { name: "True or Brew", icon: "✅", pool: "tf", input: "tf", q: 12, reveal: 7, count: 10, agg: "avg", blurb: "True or false? 100 points each, plus a streak bonus for answers in a row." },
  closest: { name: "Closest Pour", icon: "🎯", pool: "number", input: "number", q: 25, reveal: 9, count: 6, agg: "consensus", blurb: "Guess the number. Closest gets 300, then 200 and 100. Nail it exactly for a 200 bonus." },
  emoji: { name: "Emoji Decoder", icon: "😎", pool: "emoji", input: "choice", q: 20, reveal: 7, count: 8, agg: "avg", blurb: "Decode the emoji into a movie, song, show or dish. 150 points each." },
  decade: { name: "Decade Draft", icon: "📅", pool: "decade", input: "choice", q: 15, reveal: 6, count: 8, agg: "avg", blurb: "Which decade did it happen? 100 points plus a speed bonus." },
  timeline: { name: "Vintage Order", icon: "🧭", pool: "timeline", input: "order", q: 35, reveal: 9, count: 5, agg: "avg", blurb: "Tap four events in order, oldest first. 50 points per spot, plus 100 for a perfect order." },
  survival: { name: "Last Cap Standing", icon: "🏆", pool: "mc", input: "choice", q: 15, reveal: 7, count: 15, agg: "consensus", blurb: "Miss one and you're out. If everyone left misses, everyone stays. Last one standing wins a 300 bonus." },
  bar: { name: "GravCap Quickfire", icon: "🍺", pool: "bar", input: "choice", q: 20, reveal: 8, count: 0, agg: "avg", blurb: "Four choices. Right answers score 100, plus up to 100 for speed." },
};
for (const [k, g] of Object.entries(GUIDE)) Object.assign(FORMATS[k], g);
export const ROOM_FORMATS = Object.keys(FORMATS).filter((f) => f !== "bar");
export const TEAM_COLORS = [
  { name: "Copper", color: "#c8742f" }, { name: "Hops", color: "#6fa83a" }, { name: "Stout", color: "#5b3a29" },
  { name: "Gold", color: "#f0a92c" }, { name: "Forest", color: "#335c44" }, { name: "Slate", color: "#4f6d8a" },
];
export const LADDER = [25, 50, 75, 100, 150, 200, 300, 400, 500, 650, 800, 1000];
export const LADDER_SAFE = [3, 7]; // after the 4th and 8th right answers your points are locked in
export const TIMES = { intro: 7, pick: 15, scores: 10, barScores: 12, settle: 900 };
export const BAR_SCORES_EVERY = 8;
export const BAR_LOCAL_SHARE = 0.6;
export const THEME_MIN = 8; // fewest questions a themed Quickfire needs before it falls back to all topics

// ---------- small helpers ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function shuffle(arr, rnd = Math.random) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const cleanName = (s) => String(s || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 18);

// ---------- scoring (pure, tested) ----------
export function speedPoints(base, bonus, elapsedMs, limitMs) { return Math.round(base + bonus * clamp(1 - elapsedMs / limitMs, 0, 1)); }
export function scoreChoice(fmt, { correct, elapsedMs = 0, limitMs = 1, value = 0, streak = 1 }) {
  if (!correct) return 0;
  switch (fmt) {
    case "classic": return 100;
    case "rapid": return speedPoints(500, 500, elapsedMs, limitMs);
    case "board": return value;
    case "emoji": return 150;
    case "decade": return speedPoints(100, 50, elapsedMs, limitMs);
    case "bar": return speedPoints(100, 100, elapsedMs, limitMs);
    case "tf": return 100 + 25 * clamp(streak - 1, 0, 4);
    default: return 100;
  }
}
export function normalize(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9 ]/g, " ").replace(/\b(the|a|an|mount|mt|lake)\b/g, " ").replace(/\s+/g, " ").trim();
}
export function levenshtein(a, b) { // optimal string alignment distance: swapped letters count as one typo
  if (a === b) return 0; const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]); for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    const cost = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[m][n];
}
// Returns the index of the list answer the guess matches, or -1. Allows small typos on longer words.
export function matchTop(guess, answers) {
  const g = normalize(guess); if (!g) return -1;
  for (let i = 0; i < answers.length; i++) {
    for (const opt of [answers[i].text, ...(answers[i].aliases || [])]) {
      const o = normalize(opt); if (!o) continue;
      if (g === o) return i;
      const tol = o.length >= 9 ? 2 : o.length >= 5 ? 1 : 0;
      if (tol && levenshtein(g, o) <= tol) return i;
    }
  }
  return -1;
}
export function topPoints(rank, len, ranked) { return ranked ? (len - rank) * 20 : 50; }
// Closest Call: places by distance; ties share a place. 300/200/100 for places 1-3, +200 for exact.
export function rankClosest(entries, answer) {
  const rows = entries.filter((e) => Number.isFinite(e.guess)).map((e) => ({ ...e, diff: Math.abs(e.guess - answer) })).sort((a, b) => a.diff - b.diff);
  let place = 0, lastDiff = null;
  rows.forEach((r, i) => { if (r.diff !== lastDiff) { place = i + 1; lastDiff = r.diff; } r.place = place; r.points = (place <= 3 ? [300, 200, 100][place - 1] : 0) + (r.diff === 0 ? 200 : 0); });
  return rows;
}
export function scoreTimeline(order, correct) {
  if (!Array.isArray(order) || order.length !== correct.length) return 0;
  let hits = 0; correct.forEach((id, i) => { if (order[i] === id) hits++; });
  return hits * 50 + (hits === correct.length ? 100 : 0);
}
export function ladderValue(rung) { return rung > 0 ? LADDER[rung - 1] : 0; }
export function ladderSafe(rung) { let s = 0; for (const i of LADDER_SAFE) if (rung >= i + 1) s = LADDER[i]; return s; }
export function consensus(values) { // most common value; ties go to whichever was given first
  const counts = new Map(); values.forEach((v) => counts.set(JSON.stringify(v), (counts.get(JSON.stringify(v)) || 0) + 1));
  let best = null, bestN = 0; values.forEach((v) => { const n = counts.get(JSON.stringify(v)); if (n > bestN) { best = v; bestN = n; } });
  return best;
}
export function median(nums) { const a = nums.filter(Number.isFinite).sort((x, y) => x - y); if (!a.length) return NaN; const m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }
export function teamAverage(points, memberCount) { return memberCount ? Math.round(points.reduce((s, p) => s + p, 0) / memberCount) : 0; }
export const decadeLabel = (y) => (y < 1900 ? `${y}s` : `${y}s`);

// ---------- question building ----------
export function poolCounts(bank) {
  const out = {}; for (const g of GENRES) out[g.id] = 0;
  for (const k of ["mc", "tf", "number", "emoji", "decade", "toplist", "timeline"]) for (const q of bank[k] || []) out[q.genre] = (out[q.genre] || 0) + 1;
  return out;
}

export class Game {
  constructor({ kind = "room", bank, rnd = Math.random, roomId = "room", booking = null, code = null, reward = "", hostVideos = false }) {
    // hostVideos: approved host clips play before their question. Off by default; for the bar it is set by BAR_HOST_VIDEOS, for a room by the renter's setup choice.
    this.hostVideos = !!hostVideos; this.clip = null;
    // Trivia night: `theme` is a genre id that narrows GravCap Quickfire to one topic; `night` is the label the TVs show ({ name, formatName, genreLabel }).
    this.theme = null; this.night = null; this.hosted = false; this.closedInfo = null;
    this.reward = String(reward || "").trim().slice(0, 60); this.rewardCodes = {};
    this.kind = kind; this.bank = bank; this.rnd = rnd; this.roomId = roomId; this.booking = booking; this.code = code;
    this.players = new Map(); this.teams = []; this.config = null; this.used = new Set();
    this.phase = kind === "bar" ? "idle" : "welcome";
    this.deadline = null; this.paused = false; this.pausedLeft = 0;
    this.hostRequested = false; this.hostPresent = false; this.manual = false; // manual = host paces intro/reveal/scores
    this.rounds = []; this.roundIx = -1; this.qIx = -1; this.q = null; this.answers = new Map(); this.reveal = null;
    this.events = []; this.barCount = 0; this.decks = {}; this.lastUnit = null; this.log = [];
  }

  // ----- players -----
  join(pid, name, team, now = Date.now()) {
    name = cleanName(name); if (!pid || !name) return { error: "Enter a name to play." };
    if (this.kind === "bar" && this.phase === "closed") return { error: "Trivia is closed right now." };
    let p = this.players.get(pid);
    if (!p) { p = { id: pid, name, team: null, score: 0, streak: 0, connected: true, joinedAt: now, answered: 0, correct: 0 }; this.players.set(pid, p); }
    p.name = name; p.connected = true;
    if (this.isTeam()) { const t = Number(team); if (Number.isInteger(t) && t >= 0 && t < this.teams.length) p.team = t; else if (p.team == null) p.team = this.smallestTeam(); }
    else p.team = null;
    return { ok: true, player: p };
  }
  setConnected(pid, on) { const p = this.players.get(pid); if (p) p.connected = on; }
  isTeam() { return !!this.config && this.config.mode === "team"; }
  smallestTeam() { const c = this.teams.map((_, i) => [...this.players.values()].filter((p) => p.team === i).length); return c.indexOf(Math.min(...c)); }
  activePlayers() { return [...this.players.values()].filter((p) => p.connected && (!this.isTeam() || p.team != null)); }
  // A "unit" scores together: one player in solo games, a whole team in team games.
  unitOf(p) { return this.isTeam() ? `t${p.team}` : `p${p.id}`; }
  unitName(key) { if (!key) return ""; if (key[0] === "t") return this.teams[+key.slice(1)]?.name || "Team"; return this.players.get(key.slice(1))?.name || "Player"; }
  unitMembers(key) { return key[0] === "t" ? [...this.players.values()].filter((p) => p.team === +key.slice(1) && p.connected) : [this.players.get(key.slice(1))].filter(Boolean); }
  units() { const s = new Set(this.activePlayers().map((p) => this.unitOf(p))); return [...s]; }
  addScore(key, pts) {
    if (!pts) return;
    if (key[0] === "t") { const t = this.teams[+key.slice(1)]; if (t) t.score += pts; }
    else { const p = this.players.get(key.slice(1)); if (p) p.score += pts; }
  }

  // ----- setup (rooms) -----
  configure(cfg) {
    const mode = cfg.mode === "team" ? "team" : "solo";
    const rounds = (Array.isArray(cfg.rounds) ? cfg.rounds : []).filter((r) => ROOM_FORMATS.includes(r.format)).slice(0, 6)
      .map((r) => ({ format: r.format, count: clamp(Math.round(Number(r.count) || FORMATS[r.format].count), 1, r.format === "ladder" ? 12 : 30) }));
    if (!rounds.length) return { error: "Pick at least one game type." };
    let genres = (Array.isArray(cfg.genres) ? cfg.genres : []).filter((g) => GENRES.some((x) => x.id === g));
    if (!genres.length) genres = GENRES.map((g) => g.id);
    const teamCount = clamp(Math.round(Number(cfg.teams) || 2), 2, 6);
    this.config = { mode, rounds, genres, teamCount, hostVideos: !!cfg.hostVideos };
    const prev = this.teams;
    this.teams = mode === "team" ? TEAM_COLORS.slice(0, teamCount).map((t, i) => ({ name: cleanName(cfg.teamNames?.[i]) || prev[i]?.name || `Team ${t.name}`, color: t.color, score: 0 })) : [];
    for (const p of this.players.values()) { if (mode === "team") { if (p.team == null || p.team >= teamCount) p.team = this.smallestTeam(); } else p.team = null; }
    if (typeof cfg.host === "boolean") this.hostRequested = cfg.host;
    this.phase = "lobby"; this.deadline = null;
    return { ok: true };
  }
  renameTeam(i, name) { if (this.teams[i] && cleanName(name)) this.teams[i].name = cleanName(name); }

  /** The bar loop must never sit idle: whoever connects first (TV, phone or the back-office mirror) gets a running Quickfire question. */
  ensureBarRunning(now) { if (this.kind === "bar" && this.phase === "idle") { this.start(now); return true; } return false; }
  /** Outside the bar's hours: no questions run (saves resources); the TV shows the branded idle screen. `info` = { opensAt, nextNight }. */
  closeBar(info = null) { if (this.kind !== "bar") return; this.phase = "closed"; this.deadline = null; this.q = null; this.reveal = null; this.paused = false; this.closedInfo = info; }
  /** Opening time (or a trivia night starting): Quickfire starts by itself. */
  openBar(now) { if (this.kind === "bar" && this.phase === "closed") { this.closedInfo = null; this.start(now); return true; } return false; }

  start(now) {
    if (this.kind === "bar") { this.phase = "idle"; this.nextBarQuestion(now); return { ok: true }; }
    if (!this.config) return { error: "Set up the game first." };
    if (!this.activePlayers().length) return { error: "At least one player needs to join first." };
    for (const p of this.players.values()) { p.score = 0; p.streak = 0; p.answered = 0; p.correct = 0; }
    for (const t of this.teams) t.score = 0;
    this.rounds = this.config.rounds.map((r) => ({ ...r }));
    this.roundIx = -1; this.nextRound(now);
    return { ok: true };
  }
  resetToSetup() { this.clip = null; this.phase = this.config ? "lobby" : "welcome"; this.deadline = null; this.q = null; this.reveal = null; this.paused = false; this.roundIx = -1; }

  // ----- timing -----
  auto(phase) { return !(this.manual && ["intro", "reveal", "scores"].includes(phase)); }
  setDeadline(now, secs) { this.deadline = secs == null ? null : now + secs * 1000; }
  pause(now) { if (this.paused) return; this.paused = true; this.pausedLeft = this.deadline ? Math.max(0, this.deadline - now) : 0; this.deadline = null; }
  resume(now) { if (!this.paused) return; this.paused = false; this.deadline = this.pausedLeft ? now + this.pausedLeft : null; this.pausedLeft = 0; }
  tick(now) { if (!this.paused && this.deadline && now >= this.deadline) { this.advance(now); return true; } return false; }

  // ----- round flow -----
  round() { return this.rounds[this.roundIx]; }
  fmt() { return this.kind === "bar" ? "bar" : this.round()?.format; }
  nextRound(now) {
    this.roundIx++; this.qIx = -1; this.q = null; this.reveal = null;
    if (this.roundIx >= this.rounds.length) { this.phase = "final"; this.deadline = null; this.issueRewards(); return; }
    const r = this.round(); r.done = 0; r.units = this.units();
    if (r.format === "board") this.buildBoard(r);
    if (r.format === "ladder") { r.ladder = {}; for (const u of r.units) r.ladder[u] = { rung: 0, status: "climbing", life: { fifty: true, poll: true, net: true }, fifty: null, net: false, poll: null }; r.qs = this.ladderQuestions(r.count); }
    if (r.format === "survival") { r.alive = new Set(r.units); r.startUnits = r.units.length; }
    this.phase = "intro"; this.setDeadline(now, this.auto("intro") ? TIMES.intro : null);
  }
  advance(now) {
    switch (this.phase) {
      case "intro": return this.round().format === "board" ? this.beginPick(now) : this.beginQuestion(now);
      case "pick": return this.pickCell(null, null, null, now, true);
      case "question": return this.doReveal(now);
      case "reveal": return this.kind === "bar" ? this.afterBarReveal(now) : this.afterReveal(now);
      case "scores": return this.afterScores(now);
      case "clip": return this.startAnswering(now);
      case "break": this.brk = null; return this.kind === "bar" ? this.nextBarQuestion(now) : this.nextRound(now); // break over (it came right after a leaderboard): carry on (src/breaks.js)
      default: return;
    }
  }
  roundOver() {
    const r = this.round();
    if (r.format === "board") return r.done >= r.count || !r.board.cats.some((c) => c.cells.some((x) => !x.used));
    if (r.format === "ladder") return r.done >= r.count || !Object.values(r.ladder).some((u) => u.status === "climbing");
    if (r.format === "survival") return r.done >= r.count || r.alive.size === 0 || (r.startUnits > 1 && r.alive.size <= 1);
    return r.done >= r.count;
  }
  /** The leaderboard is done (the end of a set of questions): a scheduled commercial/ad that is due plays now, then the game carries on. Never after the final standings. */
  afterScores(now) {
    const more = this.kind === "bar" || this.roundIx + 1 < this.rounds.length;
    const brk = more && this.breakPlan ? this.breakPlan.takeScheduled(now) : null;
    if (brk) { this.phase = "break"; this.q = null; this.brk = brk; this.setDeadline(now, brk.secs); return; }
    return this.kind === "bar" ? this.nextBarQuestion(now) : this.nextRound(now);
  }
  afterReveal(now) {
    if (this.roundOver()) return this.finishRound(now);
    return this.round().format === "board" ? this.beginPick(now) : this.beginQuestion(now);
  }
  finishRound(now) {
    const r = this.round();
    if (r.format === "ladder") for (const [u, st] of Object.entries(r.ladder)) if (st.status === "climbing") { st.status = st.rung >= r.count ? "top" : "banked"; st.final = ladderValue(st.rung); this.addScore(u, st.final); }
    if (r.format === "survival" && r.alive.size === 1 && r.startUnits > 1) { const [u] = r.alive; this.addScore(u, 300); r.winner = u; }
    this.phase = "scores"; this.q = null; this.setDeadline(now, this.auto("scores") ? TIMES.scores : null);
  }

  // ----- question selection -----
  pool(name) {
    if (name !== "bar") return this.bank[name] || [];
    const all = [...this.bank.mc, ...this.bank.decade];
    if (!this.theme) return all;
    const themed = all.filter((q) => q.genre === this.theme);
    return themed.length >= THEME_MIN ? themed : all; // too few questions on that topic: never stall, use everything
  }
  /** Narrow GravCap Quickfire to one topic (or null for everything). The next question uses it. */
  setTheme(genre, night = null) { const g = genre || null; if (g !== this.theme) { this.theme = g; this.decks = {}; } this.night = g || night ? night : null; }
  pickFrom(list, n = 1) {
    // Prefer questions not used yet this game; mix in local ones as a sprinkle (about 1 in 6) unless the room picked local only.
    const genres = this.config?.genres || GENRES.map((g) => g.id);
    let cand = list.filter((q) => genres.includes(q.genre) && !this.used.has(q.id));
    if (!cand.length) cand = list.filter((q) => genres.includes(q.genre));
    if (!cand.length) cand = list.slice();
    const local = cand.filter((q) => q.local), other = cand.filter((q) => !q.local);
    const out = [];
    for (let i = 0; i < n; i++) {
      const useLocal = local.length && (!other.length || this.rnd() < 0.17);
      const src = useLocal ? local : other.length ? other : local; if (!src.length) break;
      const [q] = src.splice(Math.floor(this.rnd() * src.length), 1); out.push(q); this.used.add(q.id);
    }
    return out;
  }
  ladderQuestions(n) {
    const out = []; const base = this.pool("mc");
    for (let i = 0; i < n; i++) {
      const want = i < 4 ? 1 : i < 8 ? 2 : 3;
      let [q] = this.pickFrom(base.filter((x) => x.difficulty === want && !this.used.has(x.id)));
      if (!q) [q] = this.pickFrom(base);
      out.push(q);
    }
    return out;
  }
  buildBoard(r) {
    const genres = shuffle(this.config.genres.filter((g) => this.bank.mc.some((q) => q.genre === g)), this.rnd);
    const extra = shuffle(GENRES.map((g) => g.id).filter((g) => !genres.includes(g) && g !== "local"), this.rnd);
    const chosen = [...genres, ...extra].slice(0, 5);
    const values = [100, 200, 300, 400, 500], prefer = [1, 1, 2, 3, 3];
    r.board = { cats: chosen.map((g) => {
      const list = this.bank.mc.filter((q) => q.genre === g);
      return { genre: g, label: GENRES.find((x) => x.id === g).label, cells: values.map((v, i) => {
        let q = list.find((x) => x.difficulty === prefer[i] && !this.used.has(x.id)) || list.find((x) => !this.used.has(x.id)) || list[i % list.length];
        this.used.add(q.id); return { value: v, qid: q.id, used: false };
      }) };
    }) };
    r.count = Math.min(r.count, 25); r.picker = null;
  }
  prepare(fmt, raw) {
    const base = { id: raw.id, genre: raw.genre, local: !!raw.local };
    const pool = FORMATS[fmt].pool;
    if (pool === "mc" || (pool === "bar" && raw.wrong) || pool === "emoji") {
      const choices = shuffle([raw.answer, ...raw.wrong], this.rnd);
      return { ...base, kind: "choice", prompt: pool === "emoji" ? "Decode the emoji" : raw.q, clue: raw.clue || null, choices, correct: choices.indexOf(raw.answer), difficulty: raw.difficulty || 2 };
    }
    if (pool === "decade" || pool === "bar") {
      const off = Math.floor(this.rnd() * 4); const start = raw.answer - off * 10;
      const choices = [0, 1, 2, 3].map((i) => `${start + i * 10}s`);
      return { ...base, kind: "choice", prompt: pool === "bar" ? `Which decade? ${raw.q}` : raw.q, choices, correct: off };
    }
    if (pool === "tf") return { ...base, kind: "tf", prompt: raw.q, correct: raw.answer, why: raw.why || "" };
    if (pool === "number") return { ...base, kind: "number", prompt: raw.q, answer: raw.answer, unit: raw.unit || "" };
    if (pool === "toplist") return { ...base, kind: "text", prompt: raw.q, answers: raw.answers, ranked: raw.ranked, claimed: raw.answers.map(() => null) };
    if (pool === "timeline") {
      const items = raw.items.map((it, i) => ({ id: `i${i}`, text: it.text, year: it.year }));
      const order = items.slice().sort((a, b) => a.year - b.year).map((i) => i.id);
      let shown = shuffle(items, this.rnd); if (shown.map((i) => i.id).join() === order.join()) shown = shown.reverse();
      return { ...base, kind: "order", prompt: raw.q, items: shown, order };
    }
    throw new Error("unknown pool " + pool);
  }

  // ----- board picking -----
  beginPick(now) {
    const r = this.round();
    if (!r.picker || !this.units().includes(r.picker)) { const us = this.units(); r.picker = us.length ? us[Math.floor(this.rnd() * us.length)] : null; }
    this.phase = "pick"; this.q = null; this.reveal = null; this.setDeadline(now, TIMES.pick);
  }
  canPick(pid, isHost) { const r = this.round(); if (this.phase !== "pick") return false; if (isHost) return true; const p = this.players.get(pid); return !!p && this.unitOf(p) === r.picker; }
  pickCell(pid, cat, row, now, timeout = false, isHost = false) {
    const r = this.round(); if (this.phase !== "pick") return { error: "Not picking right now." };
    if (!timeout && !this.canPick(pid, isHost)) return { error: "It's not your pick." };
    let cell = !timeout ? r.board.cats[cat]?.cells[row] : null;
    if (!timeout && (!cell || cell.used)) return { error: "That one's taken." };
    if (timeout) { const open = []; r.board.cats.forEach((c, ci) => c.cells.forEach((x, ri) => !x.used && open.push([ci, ri]))); if (!open.length) return this.finishRound(now); [cat, row] = open[Math.floor(this.rnd() * open.length)]; cell = r.board.cats[cat].cells[row]; }
    cell.used = true; r.cell = { cat, row, value: cell.value, label: r.board.cats[cat].label };
    const raw = this.bank.mc.find((q) => q.id === cell.qid);
    this.beginQuestion(now, raw);
    return { ok: true };
  }

  // ----- questions -----
  eligibleUnits() {
    const r = this.round(); const us = this.units();
    if (r?.format === "ladder") return us.filter((u) => r.ladder[u]?.status === "climbing");
    if (r?.format === "survival") return us.filter((u) => r.alive.has(u));
    return us;
  }
  eligiblePlayers() { const eu = new Set(this.eligibleUnits()); return this.activePlayers().filter((p) => eu.has(this.unitOf(p))); }
  beginQuestion(now, raw = null) {
    const fmt = this.fmt(); const r = this.round();
    if (!raw) {
      if (fmt === "ladder") raw = r.qs[r.done];
      else if (fmt === "bar") raw = this.barDraw();
      else [raw] = this.pickFrom(this.pool(FORMATS[fmt].pool));
    }
    if (!raw) return this.finishRound(now);
    this.qIx++; this.q = this.prepare(fmt, raw); this.answers = new Map(); this.reveal = null; this.qStart = now;
    if (fmt === "ladder") for (const st of Object.values(r.ladder)) { st.fifty = null; st.net = false; st.poll = null; }
    // A host clip plays first, only when host videos are on for this game and the question has an approved clip.
    const clip = this.clipOn() && raw.video && /^https:\/\//.test(String(raw.video.url || "")) ? raw.video : null;
    if (clip) {
      const secs = clamp(Math.round(Number(clip.secs) || 12), 3, 40);
      this.clip = { url: String(clip.url), secs, host: clip.host?.name ? { id: clip.host.id || null, name: String(clip.host.name) } : null, n: this.qIx + 1 };
      this.phase = "clip"; this.setDeadline(now, secs + 2); return;
    }
    this.startAnswering(now);
  }
  clipOn() { return this.kind === "bar" ? this.hostVideos : !!this.config?.hostVideos; }
  startAnswering(now) {
    this.clip = null; this.qStart = now; this.phase = "question"; this.setDeadline(now, FORMATS[this.fmt()].q);
  }
  answer(pid, v, now) {
    if (this.phase !== "question" || !this.q) return { error: "Not taking answers right now." };
    const p = this.players.get(pid); if (!p) return { error: "Join first." };
    const unit = this.unitOf(p);
    if (this.kind !== "bar" && !this.eligibleUnits().includes(unit)) return { error: "You're sitting this one out." };
    const q = this.q; const at = now - this.qStart;
    if (q.kind === "text") return this.guessTop(p, unit, v, at);
    if (this.answers.has(pid)) return { error: "Already answered." };
    let val;
    if (q.kind === "choice") { val = Number(v); if (!Number.isInteger(val) || val < 0 || val >= q.choices.length) return { error: "Bad answer." }; const st = this.round()?.ladder?.[unit]; if (st?.fifty?.includes(val)) return { error: "That choice was removed." }; }
    else if (q.kind === "tf") { if (typeof v !== "boolean") return { error: "Bad answer." }; val = v; }
    else if (q.kind === "number") { val = Number(String(v).replace(/[, ]/g, "")); if (!Number.isFinite(val)) return { error: "Type a number." }; }
    else if (q.kind === "order") { const ids = q.items.map((i) => i.id); if (!Array.isArray(v) || v.length !== ids.length || new Set(v).size !== ids.length || v.some((x) => !ids.includes(x))) return { error: "Put all four in order." }; val = v.slice(); }
    this.answers.set(pid, { v: val, at, unit });
    this.maybeEarly(now);
    return { ok: true };
  }
  guessTop(p, unit, text, at) {
    const q = this.q; const a = this.answers.get(p.id) || { guesses: [], unit, at }; if (a.guesses.length >= 3) return { error: "You've used your 3 guesses." };
    const t = cleanName(text).slice(0, 40); if (!t) return { error: "Type an answer." };
    const ix = matchTop(t, q.answers); let result = "miss";
    if (ix >= 0) { if (q.claimed[ix]) result = q.claimed[ix].unit === unit ? "yours" : "taken"; else { q.claimed[ix] = { unit, by: p.name, at }; result = "claimed"; } }
    a.guesses.push({ text: t, ix, result }); this.answers.set(p.id, a);
    if (q.claimed.every(Boolean) || this.eligiblePlayers().every((pl) => (this.answers.get(pl.id)?.guesses.length || 0) >= 3)) this.deadline = Math.min(this.deadline || Infinity, this.qStart + at + TIMES.settle);
    return { ok: true, result, ix, text: ix >= 0 ? q.answers[ix].text : t };
  }
  maybeEarly(now) {
    if (this.kind === "bar") return; // bar loop keeps a steady pace
    const elig = this.eligiblePlayers(); if (elig.length && elig.every((p) => this.answers.has(p.id))) this.deadline = Math.min(this.deadline || Infinity, now + TIMES.settle);
  }
  lifeline(pid, kind) {
    const r = this.round(); if (this.phase !== "question" || r?.format !== "ladder") return { error: "No lifelines right now." };
    const p = this.players.get(pid); const unit = p && this.unitOf(p); const st = r.ladder[unit];
    if (!st || st.status !== "climbing") return { error: "You're not climbing." };
    if (!st.life[kind]) return { error: "Already used." };
    if (this.unitMembers(unit).some((m) => this.answers.has(m.id)) && kind !== "poll") return { error: "Use it before answering." };
    st.life[kind] = false;
    if (kind === "fifty") { const wrong = shuffle(this.q.choices.map((_, i) => i).filter((i) => i !== this.q.correct), this.rnd); st.fifty = wrong.slice(0, 2); }
    if (kind === "net") st.net = true;
    if (kind === "poll") { const counts = this.q.choices.map(() => 0); let n = 0; for (const a of this.answers.values()) if (a.unit !== unit) { counts[a.v]++; n++; } st.poll = { counts, n }; }
    return { ok: true };
  }
  bankIt(pid) {
    const r = this.round(); if (r?.format !== "ladder" || !["question", "reveal"].includes(this.phase)) return { error: "Can't bank now." };
    const p = this.players.get(pid); const unit = p && this.unitOf(p); const st = r.ladder[unit];
    if (!st || st.status !== "climbing") return { error: "Not climbing." };
    if (this.phase === "question" && this.unitMembers(unit).some((m) => this.answers.has(m.id))) return { error: "You already answered this one." };
    st.status = "banked"; st.final = ladderValue(st.rung); this.addScore(unit, st.final); for (const m of this.unitMembers(unit)) this.answers.delete(m.id);
    return { ok: true, points: st.final };
  }

  // ----- reveal & scoring -----
  doReveal(now) {
    const fmt = this.fmt(), q = this.q, r = this.round(); const per = {}; const perUnit = {};
    const players = this.kind === "bar" ? [...this.players.values()].filter((p) => this.answers.has(p.id)) : this.eligiblePlayers();
    const limit = FORMATS[fmt].q * 1000; const agg = FORMATS[fmt].agg;
    const unitsHere = [...new Set(players.map((p) => this.unitOf(p)))];
    const byUnit = (u) => players.filter((p) => this.unitOf(p) === u);

    if (agg === "avg") {
      for (const p of players) {
        const a = this.answers.get(p.id); let pts = 0, correct = false;
        if (a) {
          if (q.kind === "choice") correct = a.v === q.correct;
          if (q.kind === "tf") correct = a.v === q.correct;
          if (q.kind === "order") { pts = scoreTimeline(a.v, q.order); correct = pts === q.order.length * 50 + 100; }
          else { p.streak = correct ? p.streak + 1 : 0; pts = scoreChoice(fmt, { correct, elapsedMs: a.at, limitMs: limit, value: r?.cell?.value, streak: p.streak }); }
        } else p.streak = 0;
        if (a) { p.answered++; if (correct) p.correct++; }
        per[p.id] = { pts, correct, answered: !!a, v: a?.v };
      }
      for (const u of unitsHere) {
        const ms = byUnit(u); const pts = this.isTeam() ? teamAverage(ms.map((m) => per[m.id].pts), ms.length) : per[ms[0].id].pts;
        perUnit[u] = { pts, correct: ms.some((m) => per[m.id].correct) }; this.addScore(u, pts);
        if (this.kind === "bar" && pts) this.events.push({ pid: ms[0].id, pts, at: now });
      }
      if (fmt === "board") { // fastest correct unit picks next
        let best = null; for (const p of players) { const a = this.answers.get(p.id); if (a && per[p.id].correct && (!best || a.at < best.at)) best = { at: a.at, u: this.unitOf(p) }; }
        if (best) r.picker = best.u;
      }
    } else if (agg === "claim") {
      for (const u of unitsHere) { let pts = 0; q.claimed.forEach((c, i) => { if (c && c.unit === u) pts += topPoints(i, q.answers.length, q.ranked); }); perUnit[u] = { pts, correct: pts > 0 }; this.addScore(u, pts); }
      for (const p of players) { const a = this.answers.get(p.id); per[p.id] = { pts: 0, guesses: a?.guesses || [] }; }
    } else { // consensus: the unit's answer is its members' majority (median for numbers)
      const unitAns = {};
      for (const u of unitsHere) {
        const vals = byUnit(u).map((m) => this.answers.get(m.id)).filter(Boolean).map((a) => a.v);
        unitAns[u] = vals.length ? (q.kind === "number" ? median(vals) : consensus(vals)) : undefined;
      }
      if (fmt === "closest") {
        const ranked = rankClosest(unitsHere.map((u) => ({ id: u, guess: unitAns[u] })), q.answer);
        for (const u of unitsHere) { const row = ranked.find((x) => x.id === u); perUnit[u] = { pts: row?.points || 0, guess: unitAns[u], place: row?.place || null, diff: row?.diff ?? null }; this.addScore(u, perUnit[u].pts); }
        this.revealExtra = { ranked: ranked.map((x) => ({ name: this.unitName(x.id), guess: x.guess, diff: x.diff, place: x.place, points: x.points })) };
      } else if (fmt === "ladder") {
        for (const u of unitsHere) {
          const st = r.ladder[u]; if (st.status !== "climbing") continue;
          const right = unitAns[u] === q.correct; const before = st.rung;
          if (right) { st.rung++; if (st.rung >= r.count) { st.status = "top"; st.final = ladderValue(st.rung); this.addScore(u, st.final); } }
          else if (st.net) { /* Safety Net: stay put */ }
          else { st.status = "out"; st.final = ladderSafe(st.rung); this.addScore(u, st.final); }
          perUnit[u] = { correct: right, rungBefore: before, rung: st.rung, status: st.status, saved: !right && st.net, final: st.final ?? null, pts: st.final && st.status !== "climbing" ? st.final : 0 };
        }
      } else if (fmt === "survival") {
        const alive = unitsHere.filter((u) => r.alive.has(u)); const wrong = alive.filter((u) => unitAns[u] !== q.correct);
        const allMissed = wrong.length === alive.length && alive.length > 0;
        for (const u of alive) {
          const out = !allMissed && wrong.includes(u); if (out) r.alive.delete(u); else this.addScore(u, 100);
          perUnit[u] = { correct: unitAns[u] === q.correct, out, pts: out ? 0 : 100 };
        }
        // units who disconnected while alive are out too
        for (const u of [...r.alive]) if (!unitsHere.includes(u)) r.alive.delete(u);
        this.revealExtra = { allMissed, alive: r.alive.size };
      }
      for (const p of players) { const a = this.answers.get(p.id); const u = this.unitOf(p); per[p.id] = { ...(perUnit[u] || {}), mine: a?.v, answered: !!a, correct: q.kind === "choice" ? a?.v === q.correct : perUnit[u]?.correct }; if (a) { p.answered++; if (per[p.id].correct) p.correct++; } }
    }
    const counts = q.kind === "choice" ? q.choices.map((_, i) => [...this.answers.values()].filter((a) => a.v === i).length) : q.kind === "tf" ? [true, false].map((b) => [...this.answers.values()].filter((a) => a.v === b).length) : null;
    this.reveal = { per, perUnit, counts, extra: this.revealExtra || null, answered: this.answers.size };
    this.revealExtra = null;
    if (r) r.done++;
    this.phase = "reveal"; this.setDeadline(now, this.auto("reveal") ? FORMATS[fmt].reveal : null);
  }

  // ----- host actions -----
  hostAction(action, arg, now) {
    switch (action) {
      case "next": if (["intro", "reveal", "scores", "pick", "clip"].includes(this.phase)) { this.advance(now); return { ok: true }; } if (this.phase === "question") { this.doReveal(now); return { ok: true }; } return { error: "Nothing to advance." };
      case "reveal": if (this.phase === "question") { this.doReveal(now); return { ok: true }; } return { error: "Not on a question." };
      case "skip": if (this.phase === "clip") { this.startAnswering(now); return { ok: true }; } if (this.phase === "question") { const r = this.round(); if (r?.format === "ladder") { const want = this.q.difficulty || 2; const [nq] = this.pickFrom(this.bank.mc.filter((x) => x.difficulty === want && !this.used.has(x.id))); if (nq) r.qs[r.done] = nq; this.beginQuestion(now); return { ok: true }; } this.q = null; if (r) r.done++; this.phase = "reveal"; this.reveal = { skipped: true, per: {}, perUnit: {} }; this.advance(now); return { ok: true }; } if (this.phase === "intro" || this.phase === "scores") { this.advance(now); return { ok: true }; } return { error: "Nothing to skip." };
      case "endRound": if (this.round()) { this.finishRound(now); return { ok: true }; } return { error: "No round running." };
      case "pause": this.paused ? this.resume(now) : this.pause(now); return { ok: true };
      case "auto": this.manual = !arg; if (!this.manual && !this.deadline && !this.paused && ["intro", "reveal", "scores"].includes(this.phase)) this.setDeadline(now, 3); return { ok: true };
      case "adjust": { const key = String(arg?.unit || ""); const d = clamp(Math.round(Number(arg?.delta) || 0), -1000, 1000); if (!/^[tp]/.test(key) || !d) return { error: "Bad adjust." }; this.addScore(key, d); return { ok: true }; }
      case "reset": this.resetToSetup(); return { ok: true };
      default: return { error: "Unknown action." };
    }
  }

  // ----- bar loop -----
  barDraw() {
    // Mostly local, but if no local question is approved (or all are used up and none exist) fall back to the general deck, and the other way round.
    const deck = (loc) => { const k = loc ? "local" : "general"; if (!this.decks[k] || !this.decks[k].length) this.decks[k] = shuffle(this.pool("bar").filter((q) => !!q.local === loc), this.rnd); return this.decks[k]; };
    const wantLocal = this.rnd() < BAR_LOCAL_SHARE; let d = deck(wantLocal); if (!d.length) d = deck(!wantLocal);
    return d.pop();
  }
  nextBarQuestion(now) { this.rounds = [{ format: "bar", count: Infinity, done: 0 }]; this.roundIx = 0; this.beginQuestion(now); }
  afterBarReveal(now) {
    this.barCount++;
    // Owner-set Quickfire break (video commercial or Rewards Club ad), only between questions. this.breakPlan: src/breaks.js, set by room.js.
    if (this.breakPlan) { this.breakPlan.onQuestionDone(now); const brk = this.breakPlan.take(now); if (brk) { this.phase = "break"; this.q = null; this.brk = brk; this.setDeadline(now, brk.secs); return; } }
    if (this.barCount % BAR_SCORES_EVERY === 0) { this.phase = "scores"; this.q = null; this.setDeadline(now, TIMES.barScores); }
    else this.beginQuestion(now);
  }
  barBoard(now, tz = "America/Detroit") {
    this.events = this.events.filter((e) => now - e.at < 36 * 3600e3);
    const dayStart = businessDayStart(now, tz);
    const sum = (since) => { const m = new Map(); for (const e of this.events) if (e.at >= since) m.set(e.pid, (m.get(e.pid) || 0) + e.pts); return [...m].map(([pid, pts]) => ({ name: this.players.get(pid)?.name || "Player", pts, pid })).sort((a, b) => b.pts - a.pts); };
    return { hour: sum(now - 3600e3).slice(0, 10), today: sum(dayStart).slice(0, 10) };
  }

  // ----- views -----
  standings() {
    if (this.isTeam()) return this.teams.map((t, i) => ({ key: `t${i}`, name: t.name, color: t.color, score: t.score, members: [...this.players.values()].filter((p) => p.team === i).map((p) => ({ name: p.name, connected: p.connected })) })).sort((a, b) => b.score - a.score);
    return [...this.players.values()].map((p) => ({ key: `p${p.id}`, name: p.name, score: p.score, connected: p.connected })).sort((a, b) => b.score - a.score);
  }
  publicQ(reveal = false) {
    const q = this.q; if (!q) return null;
    const o = { kind: q.kind, prompt: q.prompt, clue: q.clue, genre: q.genre, local: q.local, number: this.qIx + 1 };
    if (q.kind === "choice") o.choices = q.choices;
    if (q.kind === "number") o.unit = q.unit;
    if (q.kind === "order") o.items = q.items.map(({ id, text }) => ({ id, text }));
    if (q.kind === "text") { o.slots = q.answers.length; o.ranked = q.ranked; o.claimed = q.claimed.map((c, i) => (c || reveal ? { text: q.answers[i].text, by: c ? this.unitName(c.unit) : null, pts: topPoints(i, q.answers.length, q.ranked) } : null)); }
    if (reveal) { if ("correct" in q) o.correct = q.correct; if (q.kind === "number") o.answer = q.answer; if (q.why) o.why = q.why; if (q.kind === "order") o.order = q.order.map((id) => { const it = q.items.find((i) => i.id === id); return { id, text: it.text, year: it.year }; }); }
    return o;
  }
  roundInfo() {
    const r = this.round(); if (!r) return null; const f = FORMATS[r.format];
    const o = { index: this.roundIx + 1, total: this.rounds.length, format: r.format, name: f.name, icon: f.icon, blurb: f.blurb, count: r.count, done: r.done || 0 };
    if (r.format === "board") o.board = { cats: r.board.cats.map((c) => ({ label: c.label, genre: c.genre, cells: c.cells.map((x) => ({ value: x.value, used: x.used })) })), picker: r.picker, pickerName: this.unitName(r.picker), cell: r.cell || null };
    if (r.format === "ladder") o.ladder = { rungs: LADDER.slice(0, r.count), safe: LADDER_SAFE.filter((i) => i < r.count), units: Object.entries(r.ladder).map(([k, st]) => ({ key: k, name: this.unitName(k), rung: st.rung, status: st.status, final: st.final ?? null })) };
    if (r.format === "survival") o.survival = { alive: [...r.alive].map((k) => this.unitName(k)), winner: r.winner ? this.unitName(r.winner) : null, startUnits: r.startUnits };
    return o;
  }
  baseView(now) {
    const showAns = this.phase === "reveal";
    const v = {
      rewardOn: this.phase === "final" && Object.keys(this.rewardCodes).length > 0, rewardLabel: this.phase === "final" && Object.keys(this.rewardCodes).length ? this.reward : null,
      kind: this.kind, room: this.roomId, phase: this.phase, now, deadline: this.deadline, paused: this.paused, pausedLeft: this.pausedLeft,
      qTime: this.q ? FORMATS[this.fmt()].q : null, round: this.roundInfo(), q: this.phase === "clip" ? null : this.publicQ(showAns),
      clip: this.phase === "clip" && this.clip ? this.clip : null, brk: this.phase === "break" && this.brk ? this.brk : null, night: this.night, hosted: this.hosted, closed: this.phase === "closed" ? this.closedInfo || {} : null,
      answered: this.phase === "question" ? (this.q?.kind === "text" ? [...this.answers.values()].reduce((s, a) => s + a.guesses.length, 0) : this.answers.size) : this.reveal?.answered ?? 0,
      eligible: this.kind === "bar" ? this.activePlayers().length : this.eligiblePlayers().length,
      mode: this.config?.mode || "solo", teams: this.teams.map((t, i) => ({ i, name: t.name, color: t.color, score: t.score, members: [...this.players.values()].filter((p) => p.team === i && p.connected).map((p) => p.name) })),
      players: [...this.players.values()].filter((p) => p.connected).map((p) => ({ name: p.name, team: p.team })),
      standings: this.standings(), config: this.config, booking: this.booking, hostRequested: this.hostRequested, hostPresent: this.hostPresent, manual: this.manual,
    };
    if (showAns && this.reveal) v.reveal = { counts: this.reveal.counts, extra: this.reveal.extra, skipped: !!this.reveal.skipped, units: Object.entries(this.reveal.perUnit || {}).map(([k, x]) => ({ key: k, name: this.unitName(k), ...x })) };
    if (this.kind === "bar") { v.bar = this.barBoard(now); v.barCount = this.barCount; v.scoresEvery = BAR_SCORES_EVERY; }
    return v;
  }
  // Winner reward: stays completely hidden until a discount is configured (REWARD_LABEL). Codes are one per winning player.
  // Redeeming a code once (and checking it at the POS) is a later back-office step; this only issues and displays them.
  issueRewards() {
    this.rewardCodes = {}; if (!this.reward || this.kind !== "room") return;
    const st = this.standings(); if (!st.length || st[0].score <= 0) return;
    const win = new Set(st.filter((r) => r.score === st[0].score).map((r) => r.key)); const SET = "ABCDEFGHJKMNPQRTUVWXYZ23456789";
    for (const p of this.players.values()) if (win.has(this.unitOf(p))) this.rewardCodes[p.id] = "GC-" + Array.from({ length: 5 }, () => SET[Math.floor(this.rnd() * SET.length)]).join("");
  }
  tvView(now) {
    const v = { ...this.baseView(now), code: this.kind === "room" ? this.code : null };
    const urls = this.breakPlan?.videoUrls?.() || [];
    if (urls.length) v.brkVideos = urls;
    return v;
  }
  playerView(pid, now) {
    const v = this.baseView(now); const p = this.players.get(pid);
    if (!p) return { ...v, you: null };
    const unit = this.unitOf(p); const st = v.standings; const place = st.findIndex((s) => s.key === unit) + 1;
    const a = this.answers.get(pid);
    v.you = { id: p.id, name: p.name, team: p.team, unit, score: this.isTeam() ? this.teams[p.team]?.score : p.score, place, of: st.length, streak: p.streak };
    if (this.phase === "final" && this.rewardCodes[pid]) v.you.reward = this.rewardCodes[pid];
    v.mine = a ? (this.q?.kind === "text" ? { guesses: a.guesses } : { v: a.v }) : null;
    if (this.q?.kind === "text" && this.isTeam()) v.teamGuesses = this.unitMembers(unit).filter((m) => m.id !== pid).flatMap((m) => (this.answers.get(m.id)?.guesses || []).map((g) => ({ ...g, by: m.name })));
    if (this.isTeam() && this.phase === "question") v.teamAnswers = this.unitMembers(unit).filter((m) => m.id !== pid && this.answers.has(m.id)).map((m) => ({ name: m.name, v: this.answers.get(m.id).v }));
    if (this.reveal && this.phase === "reveal") v.result = this.reveal.per?.[pid] || this.reveal.perUnit?.[unit] || null;
    if (this.phase === "reveal" && this.reveal?.perUnit?.[unit]) v.unitResult = this.reveal.perUnit[unit];
    const r = this.round();
    if (r?.format === "ladder") { const s = r.ladder[unit]; if (s) v.ladderMe = { rung: s.rung, status: s.status, life: s.life, fifty: s.fifty, net: s.net, poll: s.poll, final: s.final ?? null, value: ladderValue(s.rung), safe: ladderSafe(s.rung), next: LADDER[s.rung] ?? null }; }
    if (r?.format === "survival") v.aliveMe = r.alive.has(unit);
    v.canPick = this.canPick(pid, false);
    v.eligibleMe = this.phase === "question" && (this.kind === "bar" || this.eligibleUnits().includes(unit));
    return v;
  }
  hostView(now) {
    const v = this.tvView(now);
    if (this.q) { v.answerKey = this.publicQ(true); v.live = [...this.answers.entries()].map(([pid, a]) => ({ name: this.players.get(pid)?.name, unit: this.unitName(a.unit), v: a.v, guesses: a.guesses, at: a.at })); }
    return v;
  }
}

// Start of the bar's business day (4 AM local) so "Today" doesn't reset at midnight mid-shift.
export function businessDayStart(now, tz = "America/Detroit") {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(now)).map((p) => [p.type, p.value]));
  const localAsUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offset = localAsUtc - (now - (now % 1000));
  let start = Date.UTC(+parts.year, +parts.month - 1, +parts.day, 4, 0, 0) - offset;
  if (+parts.hour < 4) start -= 24 * 3600e3;
  return start;
}
