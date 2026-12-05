// GravCap Quickfire breaks (bar TVs only). The owner sets them in the back office ("TV ticker & breaks"): a break every N
// questions or every N minutes, and how long it lasts. Breaks take turns in the owner's order (the feed's `rotation`): a video
// commercial, the Rewards Club ad, the "Advertise here" ad for local businesses, then round again (the next video, ...).
// A type the owner switched off, or with nothing to show (no video), is skipped. A break only starts after a question's
// answer has been shown (never mid-question); the game pauses its question loop, then carries on with the next question.
// Party-room games never take breaks. Pure logic: `now` is passed in so tests can drive time.

const str = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const clamp = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
export const httpsUrl = (v) => { try { const u = new URL(String(v || "")); return u.protocol === "https:" && !u.username && !u.password ? u.toString() : null; } catch { return null; } };

import { businessDayStart } from "./engine.js";

// ---- Scheduled commercials (the unified scheduler) ----
// Every video, the Rewards Club ad and the "Advertise here" ad has its own frequency. They play right after a leaderboard (the end of a set of
// questions), never mid-question and never when no game is on. At each leaderboard at most ONE item plays: the one that has been due the longest
// (oldest due time first; ties in the owner's order). An item that played waits its whole interval again, so a late item can never be starved by one
// that just played. (Default mode "rotate", set by the owner for now: the items take turns, one after every Nth leaderboard, N = 2 means every other
// set; see takeScheduled. Mode "timed" uses the per-item frequencies.) "Once a day" / "once a week" are per business day (4 AM to 4 AM Eastern) and per business week (Monday 4 AM, Eastern).
export const FREQS = { "10m": 10 * 60000, "30m": 30 * 60000, "1h": 3600e3, "2h": 2 * 3600e3, "6h": 6 * 3600e3, day: "day", week: "week" };
export const DEFAULT_FREQ = "30m";
const DAY = 24 * 3600e3;
export const cleanFreq = (f) => (Object.prototype.hasOwnProperty.call(FREQS, f) ? f : DEFAULT_FREQ);
function weekStart(now) {
  let d = businessDayStart(now);
  const wd = new Intl.DateTimeFormat("en-US", { timeZone: "America/Detroit", weekday: "short" }).format(new Date(d + 12 * 3600e3)); // weekday of that business day
  const back = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(wd);
  for (let i = 0; i < back; i++) d = businessDayStart(d - 12 * 3600e3);
  return d;
}
/** When an item with frequency `freq` that last played at `last` (ms, or null = never) is next due. Never played = due since the beginning (0). */
export function dueAt(freq, last) {
  if (last == null) return 0;
  const f = FREQS[cleanFreq(freq)];
  if (f === "day") return businessDayStart(businessDayStart(last) + 36 * 3600e3);
  if (f === "week") return businessDayStart(weekStart(last) + 7 * DAY + 12 * 3600e3);
  return last + f;
}

export const SLIDE_TYPES = ["video", "rewards", "advertise"];
const OLD_ROTATION = ["video", "rewards"]; // a back office that doesn't send `rotation` yet: the original video / rewards alternation

/** The feed's break settings and ads, checked and clamped. Returns null when breaks are off. */
export function breakConfig(feed) {
  const b = feed?.breaks;
  if (!b || !b.enabled) return null;
  const mode = b.every_mode === "minutes" ? "minutes" : "questions";
  const r = feed.rewards || {}, a = feed.advertise || {};
  const rotation = Array.isArray(b.rotation) ? [...new Set(b.rotation.filter((t) => SLIDE_TYPES.includes(t)))] : OLD_ROTATION;
  const sched = Array.isArray(b.schedule) ? b.schedule : null;
  const items = sched ? sched.map((it, i) => {
    const type = SLIDE_TYPES.includes(it?.type) ? it.type : null; if (!type) return null;
    const id = str(it?.id, 40) || `${type}${i}`, freq = cleanFreq(it?.freq);
    if (type === "video") { const url = httpsUrl(it?.url); return url ? { id, type, freq, title: str(it?.title, 60), url, secs: Number(it?.secs) ? clamp(it.secs, 5, 180, 30) : 0, sound: !!it?.sound } : null; }
    if (type === "advertise") return a.join_url && httpsUrl(a.join_url) ? { id: "advertise", type, freq } : null;
    return { id: "rewards", type, freq };
  }).filter(Boolean).slice(0, 30) : null;
  const rotateEvery = clamp(b.rotate_every, 1, 6, 1);
  return {
    enabled: true, mode, items, sched: b.mode === "timed" ? "timed" : "rotate", rotateEvery,
    every: mode === "minutes" ? clamp(b.every, 3, 60, 15) : clamp(b.every, 3, 50, 10),
    secs: clamp(b.secs, 10, 120, 30),
    videos: (Array.isArray(b.videos) ? b.videos : []).map((v) => ({ id: str(v?.id, 24), title: str(v?.title, 60), url: httpsUrl(v?.url), secs: Number(v?.secs) ? clamp(v.secs, 5, 180, 30) : 0, sound: !!v?.sound })).filter((v) => v.url).slice(0, 12),
    rotation,
    advertise: { headline: str(a.headline, 60), body: str(a.body, 200), cta: str(a.cta, 40), join_url: httpsUrl(a.join_url) },
    rewards: { headline: str(r.headline, 60) || "Join the GravCap Rewards Club", join_url: httpsUrl(r.join_url), benefits: (Array.isArray(r.benefits) ? r.benefits : []).map((x) => str(x, 90)).filter(Boolean).slice(0, 6) },
  };
}

export class BreakPlan {
  /** qr(url) -> SVG text for the Rewards Club join link (room.js passes uqr's renderSVG); cached per link. */
  constructor({ qr = null } = {}) { this.qr = qr; this.qrCache = new Map(); this.cfg = null; this.n = 0; this.videoIx = 0; this.sinceQ = 0; this.lastAt = null; this.last = new Map(); this.rot = { ix: 0, since: Infinity }; this.onPlayed = null; }
  /** New settings from the back office. Turning breaks on starts the count fresh (no instant break). */
  setConfig(cfg, now) {
    const was = !!this.cfg;
    this.cfg = cfg || null;
    if (this.cfg && !was) { this.sinceQ = 0; this.lastAt = now; }
  }
  /** Last-played times (id -> ms), restored from the Durable Object's storage so a reload or restart doesn't replay everything. */
  setLast(obj) { this.last = new Map(Object.entries(obj || {}).filter(([, v]) => Number.isFinite(v))); }
  lastObj() { return Object.fromEntries(this.last); }
  /** Everything worth keeping across a restart: last-played times and the round-robin position. */
  state() { return { last: this.lastObj(), rot: { ...this.rot } }; }
  setState(st) { this.setLast(st?.last); const r = st?.rot; this.rot = { ix: Number.isInteger(r?.ix) && r.ix >= 0 ? r.ix : 0, since: Number.isFinite(r?.since) ? r.since : Infinity }; }
  /** Unique commercial video URLs, so TVs can preload them before a break starts. */
  videoUrls() {
    const c = this.cfg; if (!c) return [];
    const urls = [];
    for (const v of c.videos || []) if (v.url) urls.push(v.url);
    for (const it of c.items || []) if (it.type === "video" && it.url) urls.push(it.url);
    return [...new Set(urls)];
  }
    /** A leaderboard just finished (the end of a set of questions): the item that has been due longest, or null. One per leaderboard. */
  takeScheduled(now) {
    const c = this.cfg; if (!c || !c.items) return null;
    let best = null, bestDue = Infinity;
    if (c.sched === "rotate") {
      // Round robin: after every Nth leaderboard (N = 2: every other set) the next item in the owner's order plays; the other leaderboards show nothing.
      if (!c.items.length) return null;
      if (this.rot.since < c.rotateEvery - 1) { this.rot.since++; if (this.onPlayed) { try { this.onPlayed(this.state()); } catch {} } return null; }
      best = c.items[this.rot.ix % c.items.length]; this.rot.ix = (this.rot.ix + 1) % c.items.length; this.rot.since = 0;
    } else {
      c.items.forEach((it) => { const d = dueAt(it.freq, this.last.get(it.id) ?? null); if (d <= now && d < bestDue) { best = it; bestDue = d; } });
      if (!best) return null;
    }
    this.last.set(best.id, now); this.n++;
    if (this.onPlayed) { try { this.onPlayed(this.state()); } catch {} }
    const a = c.advertise;
    if (best.type === "video") return { kind: "video", n: this.n, title: best.title, url: best.url, sound: best.sound, secs: best.secs || c.secs, loop: !best.secs };
    if (best.type === "advertise") return { kind: "advertise", n: this.n, secs: c.secs, headline: a.headline || "Your business on our TVs", body: a.body, cta: a.cta || "Scan to learn more", join_url: a.join_url, qr: this.qrFor(a.join_url) };
    return { kind: "rewards", n: this.n, secs: c.secs, headline: c.rewards.headline, join_url: c.rewards.join_url, benefits: c.rewards.benefits, qr: this.qrFor(c.rewards.join_url) };
  }
  /** A Quickfire question finished (its answer was shown). */
  onQuestionDone(now) { this.sinceQ++; if (this.lastAt == null) this.lastAt = now; }
  due(now) {
    const c = this.cfg; if (!c || c.items) return false; // scheduled mode: see takeScheduled
    return c.mode === "minutes" ? now - (this.lastAt ?? now) >= c.every * 60000 : this.sinceQ >= c.every;
  }
  qrFor(url) {
    if (!url || !this.qr) return null;
    if (!this.qrCache.has(url)) { try { this.qrCache.set(url, this.qr(url)); } catch { this.qrCache.set(url, null); } }
    return this.qrCache.get(url);
  }
  /** The break types in play right now, in the owner's order: switched off or empty ones (no video, no advertise link) are left out. */
  sequence() {
    const c = this.cfg; if (!c || c.items) return [];
    return c.rotation.filter((t) => (t === "video" ? c.videos.length > 0 : t === "advertise" ? !!c.advertise.join_url : true));
  }
  /** The next break if one is due now (and counts it), else null. With nothing in the rotation there are no breaks. */
  take(now) {
    if (!this.due(now)) return null;
    const c = this.cfg, seq = this.sequence();
    if (!seq.length) return null;
    const kind = seq[this.n % seq.length]; this.n++;
    let b;
    if (kind === "video") {
      const v = c.videos[this.videoIx % c.videos.length]; this.videoIx++;
      b = { kind: "video", n: this.n, title: v.title, url: v.url, sound: v.sound, secs: v.secs || c.secs, loop: !v.secs };
    } else if (kind === "advertise") {
      const a = c.advertise;
      b = { kind: "advertise", n: this.n, secs: c.secs, headline: a.headline || "Your business on our TVs", body: a.body, cta: a.cta || "Scan to learn more", join_url: a.join_url, qr: this.qrFor(a.join_url) };
    } else {
      b = { kind: "rewards", n: this.n, secs: c.secs, headline: c.rewards.headline, join_url: c.rewards.join_url, benefits: c.rewards.benefits, qr: this.qrFor(c.rewards.join_url) };
    }
    this.sinceQ = 0; this.lastAt = now + b.secs * 1000; // "every N minutes" counts from the end of this break
    return b;
  }
}
