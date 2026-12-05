// The back office's TV feed (GET <back office>/api/public/tv-feed): ticker items (today's specials, upcoming events), the
// Quickfire break settings and the Rewards Club and "Advertise here" ads. Cached for a minute per Worker instance. If the back office can't be
// reached the last good copy is kept; with none, the feed is empty, so the ticker hides and Quickfire takes no breaks.
import { httpsUrl } from "./breaks.js";
import { boFetch } from "./bo-fetch.js";

export const FEED_TTL_MS = 60_000;
export const EMPTY_FEED = Object.freeze({ ticker: { items: [] }, breaks: null, rewards: null, advertise: null });
const str = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const KINDS = ["drink", "food", "special", "event"];

/** TV_FEED_URL, or the back office's feed when only BACKOFFICE_URL is set, or "" (no feed). */
const localUrl = (v) => { try { const u = new URL(String(v || "")); return u.protocol === "http:" && ["127.0.0.1", "localhost"].includes(u.hostname) ? u.toString() : null; } catch { return null; } }; // local testing only
export function feedUrl(env) {
  const direct = httpsUrl(env.TV_FEED_URL) || localUrl(env.TV_FEED_URL); if (direct) return direct;
  const base = httpsUrl(env.BACKOFFICE_URL); return base ? base.replace(/\/$/, "") + "/api/public/tv-feed" : "";
}

/** Keep only what the TVs need, with sane lengths, whatever the back office sends. */
export function cleanFeed(j) {
  const items = (Array.isArray(j?.ticker?.items) ? j.ticker.items : []).slice(0, 24)
    .map((i) => {
      const o = { kind: KINDS.includes(i?.kind) ? i.kind : "special", title: str(i?.title, 60), price: str(i?.price, 24), when: str(i?.when, 40), tag: str(i?.tag, 12) };
      const n = i?.info; // an event's details for the phone ticker's sheet (description, long date/time, price and ticket link when ticket sales are on)
      if (o.kind === "event" && n && typeof n === "object") {
        o.info = { id: Number.isInteger(n.id) ? n.id : null, when_long: str(n.when_long, 90), desc: String(n.desc ?? "").replace(/[ \t]+/g, " ").trim().slice(0, 400), doors: str(n.doors, 20), price: str(n.price, 30), url: httpsUrl(n.url) || "" };
        // Add to calendar: exact start/end instants, venue, and a Google Calendar link (only Google's own address is kept).
        const iso = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : ""; };
        o.info.start = iso(n.start); o.info.end = iso(n.end); o.info.place = str(n.place, 120);
        const g = httpsUrl(n.google); o.info.google = g && new URL(g).origin === "https://calendar.google.com" && new URL(g).pathname === "/calendar/render" ? g : "";
      }
      return o;
    })
    .filter((i) => i.title);
  return { ticker: { items }, breaks: j?.breaks && typeof j.breaks === "object" ? j.breaks : null, rewards: j?.rewards && typeof j.rewards === "object" ? j.rewards : null, advertise: j?.advertise && typeof j.advertise === "object" ? j.advertise : null };
}

let cache = null; // { url, at, feed }
export function resetFeedCache() { cache = null; }

export async function loadFeed(env, { now = Date.now(), fetcher = fetch, force = false } = {}) {
  const url = feedUrl(env);
  if (!url) return EMPTY_FEED;
  if (!force && cache && cache.url === url && now - cache.at < FEED_TTL_MS) return cache.feed;
  try {
    // Prefer the BACKOFFICE service binding (src/bo-fetch.js): a Worker fetch() to another *.workers.dev
    // URL on this account does not reach the back office (live that call returned 404 and the ticker stayed empty).
    const res = await boFetch(env, url, { headers: { accept: "application/json" }, fetchFn: fetcher });
    if (!res.ok) throw new Error(`feed ${res.status}`);
    const feed = cleanFeed(await res.json());
    cache = { url, at: now, feed };
    return feed;
  } catch (e) {
    console.error("tv feed unavailable", e && e.message);
    // Keep the last good copy (or nothing) and try again in 15 seconds rather than on every call.
    cache = { url, at: now - FEED_TTL_MS + 15_000, feed: cache && cache.url === url ? cache.feed : EMPTY_FEED };
    return cache.feed;
  }
}
