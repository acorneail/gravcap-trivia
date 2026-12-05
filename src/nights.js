// Trivia nights: special nights the owners schedule in the back office (Trivia night). Inside a night's window the bar TVs run its
// game format and topic; at any other time they run the normal GravCap Quickfire. Times arrive as absolute milliseconds (the back
// office does the Eastern-time maths), so nothing here depends on a time zone.
import { FORMATS, GENRES } from "./engine.js";
import { boFetch } from "./bo-fetch.js";

export const NIGHTS_TTL_MS = 60 * 1000;
export const FINAL_LINGER_MS = 45 * 1000;        // how long a finished night game's podium stays up after the night has ended
export const NIGHT_GRACE_MS = 90 * 60 * 1000;    // a themed game still running this long after the end time is closed so Quickfire can return
export const AFTER_HOURS_IDLE_MS = 10 * 60 * 1000; // after-hours pickup game: back to the idle screen this long after the last join or answer

/** True once an after-hours pickup game has had no join or answer for AFTER_HOURS_IDLE_MS. */
export function afterHoursIdleDue(lastActivity, now) {
  return lastActivity != null && now - lastActivity >= AFTER_HOURS_IDLE_MS;
}

/** A well-formed list of nights, bad entries dropped. */
export function cleanNights(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const n of raw) {
    if (!n || typeof n !== "object") continue;
    const startMs = Number(n.start_ms), endMs = Number(n.end_ms);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || !FORMATS[n.format]) continue;
    const genre = n.genre === "mixed" || !n.genre ? "mixed" : GENRES.some((g) => g.id === n.genre) ? n.genre : "mixed";
    const questions = Number.isInteger(n.questions) && n.questions > 0 && n.questions <= 40 ? n.questions : null;
    out.push({ id: String(n.id), name: String(n.name || "Trivia Night").slice(0, 40), format: n.format, genre, questions, startMs, endMs });
  }
  return out.sort((a, b) => a.startMs - b.startMs);
}

/** The night whose window contains `now`, or null (then it is normal GravCap Quickfire). */
export const activeNight = (nights, now) => (nights || []).find((n) => now >= n.startMs && now < n.endMs) || null;

export function labelFor(night) {
  const genre = night.genre === "mixed" ? "All topics" : GENRES.find((g) => g.id === night.genre)?.label || "All topics";
  return { name: night.name, formatName: FORMATS[night.format].name, genreLabel: genre, endsAt: night.endMs };
}

// ----- bar hours -----
export const HOST_GONE_SHORT_MS = 3 * 60 * 1000;   // host's phone dropped: a game that hasn't started (or has finished) hands back to Quickfire after this
export const HOST_GONE_MAX_MS = 15 * 60 * 1000;    // host gone this long: hand back even mid-game (abandoned)
export const HOST_IDLE_MS = 30 * 60 * 1000;        // host connected but did nothing in a lobby / after a game: hand back
export const HOST_IDLE_MAX_MS = 60 * 60 * 1000;    // host connected but did nothing at all, mid-game: hand back

/** Bar open windows from the back office: [{ startMs, endMs }] sorted, or null when the owner hasn't set hours (then Quickfire runs all the time). */
export function cleanHours(raw) {
  if (!raw || !Array.isArray(raw.windows)) return null;
  const w = raw.windows.map((x) => ({ startMs: Number(x?.start_ms), endMs: Number(x?.end_ms) })).filter((x) => Number.isFinite(x.startMs) && Number.isFinite(x.endMs) && x.endMs > x.startMs);
  return w.sort((a, b) => a.startMs - b.startMs);
}
/** Is the bar open at `now`? No hours set = always open. */
export const isOpen = (hours, now) => hours == null || hours.some((w) => now >= w.startMs && now < w.endMs);
/** When does the bar next open (ms), or null when it never does in the known window / hours aren't set. */
export const nextOpen = (hours, now) => (hours || []).find((w) => w.startMs > now)?.startMs ?? null;
/** The next moment the hours change (an opening or a closing) after `now`, or null. */
export function nextHoursChange(hours, now) {
  if (hours == null) return null;
  const t = []; for (const w of hours) { t.push(w.startMs, w.endMs); }
  return t.filter((x) => x > now).sort((a, b) => a - b)[0] ?? null;
}

/**
 * Should a hosted game (the host signed in on the bar's phone page) hand back to Quickfire? `h` = { lastMsg, connected, goneAt }.
 * Never in the middle of a game the host is still running.
 */
export function canEndHosted(g, now, h, finalSince) {
  const rest = g.phase === "welcome" || g.phase === "lobby" || (g.phase === "final" && finalSince != null && now - finalSince >= FINAL_LINGER_MS);
  if (!h.connected) {
    const gone = now - (h.goneAt ?? now);
    return gone >= HOST_GONE_MAX_MS || (gone >= HOST_GONE_SHORT_MS && rest);
  }
  const idle = now - h.lastMsg;
  return idle >= HOST_IDLE_MAX_MS || (idle >= HOST_IDLE_MS && rest);
}
/** The next moment to re-check a hosted game's timeouts (or null). */
export function hostedWakeAt(g, now, h, finalSince) {
  const t = [];
  if (g.phase === "final" && finalSince != null) t.push(finalSince + FINAL_LINGER_MS);
  if (!h.connected) { const a = h.goneAt ?? now; t.push(a + HOST_GONE_SHORT_MS, a + HOST_GONE_MAX_MS); } else t.push(h.lastMsg + HOST_IDLE_MS, h.lastMsg + HOST_IDLE_MAX_MS);
  return t.filter((x) => x > now).sort((a, b) => a - b)[0] ?? null;
}

/** Fetch the schedule. Keeps the last good copy when the back office can't be reached; before any good copy there are no nights. */
export async function loadNights(env, last = null, fetchFn = fetch) {
  const base = String(env.BACKOFFICE_URL || "").replace(/\/+$/, "");
  if (base && env.TRIVIA_SERVICE_TOKEN) {
    try {
      const res = await boFetch(env, `${base}/api/trivia/service/nights`, { headers: { authorization: `Bearer ${env.TRIVIA_SERVICE_TOKEN}`, accept: "application/json" }, fetchFn });
      if (res.ok) { const j = await res.json(); if (Array.isArray(j?.nights)) return { nights: cleanNights(j.nights), hours: cleanHours(j.hours), source: "backoffice" }; }
    } catch { /* keep the last good schedule */ }
    if (last?.nights) return { nights: last.nights, hours: last.hours ?? null, source: "last-good" };
  }
  return { nights: [], hours: null, source: "none" };
}

/**
 * May the Quickfire game be swapped for a themed game right now? Not in the middle of a question: it finishes, the answer is
 * shown, and the swap happens when that answer screen ends (or the leaderboard, or when nothing is running).
 */
export function canLeaveQuickfire(g, now) {
  if (g.paused) return false;
  if (g.phase === "idle") return true;
  // A Quickfire break (owner video commercial / Rewards Club ad) sits between questions: let it play out, then swap.
  if (g.phase === "reveal" || g.phase === "scores" || g.phase === "break") return !g.deadline || now >= g.deadline - 50;
  return false;
}

/**
 * May the themed game be swapped back to Quickfire? Only once the night is over and the game is at a natural end: never started,
 * or finished and the podium has been up a while. A game that is still running always finishes first.
 */
export function canLeaveNight(g, now, night, finalSince) {
  if (now < night.endMs) return false;
  if (g.phase === "welcome" || g.phase === "lobby") return true;
  if (g.phase === "final") return finalSince != null && now - finalSince >= FINAL_LINGER_MS;
  return now >= night.endMs + NIGHT_GRACE_MS; // the host walked away mid-game
}

/** The next moment the room should wake to re-check the schedule while a themed game is up (or null). */
export function nightWakeAt(g, now, night, finalSince) {
  const t = [];
  if (now < night.endMs) t.push(night.endMs);
  if (g.phase === "final" && finalSince != null) t.push(finalSince + FINAL_LINGER_MS);
  t.push(night.endMs + NIGHT_GRACE_MS);
  const next = t.filter((x) => x > now).sort((a, b) => a - b)[0];
  return next ?? null;
}
