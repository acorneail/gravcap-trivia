import { renderSVG } from "uqr";
import { ROOMS, roomById, currentBooking, sessionName } from "./rooms.js";
import { ROOM_FORMATS } from "./engine.js";
export { GameRoom } from "./room.js";
export { KartRoom } from "./kart.js";
export { BowlRoom } from "./bowl.js";
export { ShootRoom } from "./shoot.js";
export { SaloonRoom } from "./saloon.js";
export { FeltRoom } from "./felt.js";
export { CardRoom } from "./cards.js";
import { loadFeed } from "./tvfeed.js";
import { findEvent, eventIcs } from "./ics.js";

const json = (data, init = {}) => Response.json(data, { headers: { "cache-control": "no-store" }, ...init });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    // GravCap Grand Prix (kart race): /ws/kart/<room> and the TV's selfie images /api/kart/<room>/selfie/<player>
    const kart = url.pathname.match(/^\/(?:ws\/kart\/([a-z0-9-]{1,32})|api\/kart\/([a-z0-9-]{1,32})\/selfie\/[a-z0-9]{6,24})$/);
    if (kart) {
      const id = kart[1] || kart[2]; if (!roomById(id)) return new Response("Unknown room", { status: 404 });
      const fwd = new URL(req.url); fwd.searchParams.set("room", id);
      return env.KARTS.get(env.KARTS.idFromName(id)).fetch(new Request(fwd, req));
    }
    // GravCap Lanes (bowling): /ws/bowl/<room> and the TV's selfie images /api/bowl/<room>/selfie/<player>
    const bowl = url.pathname.match(/^\/(?:ws\/bowl\/([a-z0-9-]{1,32})|api\/bowl\/([a-z0-9-]{1,32})\/selfie\/[a-z0-9]{6,24})$/);
    if (bowl) {
      const id = bowl[1] || bowl[2]; if (!roomById(id)) return new Response("Unknown room", { status: 404 });
      const fwd = new URL(req.url); fwd.searchParams.set("room", id);
      return env.BOWLS.get(env.BOWLS.idFromName(id)).fetch(new Request(fwd, req));
    }
    // GravCap Fair Shot (shooting gallery): /ws/shoot/<room> and selfie images /api/shoot/<room>/selfie/<player>
    const shoot = url.pathname.match(/^\/(?:ws\/shoot\/([a-z0-9-]{1,32})|api\/shoot\/([a-z0-9-]{1,32})\/selfie\/[a-z0-9]{6,24})$/);
    if (shoot) {
      const id = shoot[1] || shoot[2]; if (!roomById(id)) return new Response("Unknown room", { status: 404 });
      const fwd = new URL(req.url); fwd.searchParams.set("room", id);
      return env.SHOOTS.get(env.SHOOTS.idFromName(id)).fetch(new Request(fwd, req));
    }
    // GravCap Saloon (Quickfire blackjack): /ws/saloon/<room> and selfie images /api/saloon/<room>/selfie/<player>
    const saloon = url.pathname.match(/^\/(?:ws\/saloon\/([a-z0-9-]{1,32})|api\/saloon\/([a-z0-9-]{1,32})\/selfie\/[a-z0-9]{6,24})$/);
    if (saloon) {
      const id = saloon[1] || saloon[2]; if (!roomById(id)) return new Response("Unknown room", { status: 404 });
      const fwd = new URL(req.url); fwd.searchParams.set("room", id);
      return env.SALOONS.get(env.SALOONS.idFromName(id)).fetch(new Request(fwd, req));
    }
    // GravCap 8-Ball (The Felt): /ws/felt/<room> and the TV's selfie images /api/felt/<room>/selfie/<player>
    const felt = url.pathname.match(/^\/(?:ws\/felt\/([a-z0-9-]{1,32})|api\/felt\/([a-z0-9-]{1,32})\/selfie\/[a-z0-9]{6,24})$/);
    if (felt) {
      const id = felt[1] || felt[2]; if (!roomById(id)) return new Response("Unknown room", { status: 404 });
      const fwd = new URL(req.url); fwd.searchParams.set("room", id);
      return env.FELTS.get(env.FELTS.idFromName(id)).fetch(new Request(fwd, req));
    }
    // GravCap Card Night (event / reservation only): /ws/cards/<room>, selfies /api/cards/<room>/selfie/<player>,
    // and staff controls from the back office /api/cards/<room>/control (shared service token, same as the TV switcher).
    const cards = url.pathname.match(/^\/(?:ws\/cards\/([a-z0-9-]{1,32})|api\/cards\/([a-z0-9-]{1,32})\/(selfie\/[a-z0-9]{6,24}|control))$/);
    if (cards) {
      const id = cards[1] || cards[2]; if (!roomById(id)) return new Response("Unknown room", { status: 404 });
      if (cards[3] === "control") {
        if (req.method !== "POST") return json({ error: "Method not allowed" }, { status: 405 });
        const want = env.TRIVIA_SERVICE_TOKEN;
        if (!want) return json({ error: "The trivia link isn't set up yet." }, { status: 503 });
        const got = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
        let diff = got.length !== want.length ? 1 : 0; for (let i = 0; i < want.length; i++) diff |= (got.charCodeAt(i) || 0) ^ want.charCodeAt(i);
        if (diff) return json({ error: "Not allowed" }, { status: 401 });
      }
      const fwd = new URL(req.url); fwd.searchParams.set("room", id);
      return env.CARDS.get(env.CARDS.idFromName(id)).fetch(new Request(fwd, req));
    }
    if (url.pathname === "/api/saloon/promo") { // the Saloon winner screen's Rewards Club panel: the same copy and join link as the Quickfire Rewards break
      const r = (await loadFeed(env)).rewards || {};
      const str = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
      let join = ""; try { const u = new URL(String(r.join_url || "")); if (u.protocol === "https:") join = u.toString(); } catch {}
      const benefits = (Array.isArray(r.benefits) ? r.benefits : []).map((x) => str(x, 90)).filter(Boolean).slice(0, 6);
      const qr = join ? renderSVG(join, { border: 2, ecc: "M", blackColor: "#13241a", whiteColor: "#ffffff" }) : "";
      return Response.json({ headline: str(r.headline, 60) || "Join the GravCap Rewards Club", benefits, join_url: join, qr }, { headers: { "cache-control": "public, max-age=60" } });
    }
    // /ws/<room> is the room's primary game (Main Bar Quickfire, a karaoke/party booking).
    // /ws/<room>/<format> is a separate session for that game so two TVs in the same room can show different trivia.
    const ws = url.pathname.match(/^\/ws\/([a-z0-9-]{1,32})(?:\/([a-z0-9]{1,16}))?$/);
    if (ws) {
      const roomId = ws[1], format = ws[2] && ws[2] !== "bar" ? ws[2] : null;
      if (!roomById(roomId)) return new Response("Unknown room", { status: 404 });
      if (format && !ROOM_FORMATS.includes(format)) return new Response("Unknown game", { status: 404 });
      const id = sessionName(roomId, format);
      const stub = env.ROOMS.get(env.ROOMS.idFromName(id));
      const fwd = new URL(req.url); fwd.searchParams.set("room", roomId); if (format) fwd.searchParams.set("format", format);
      return stub.fetch(new Request(fwd, req));
    }
    if (url.pathname === "/api/rooms") {
      return json({ rooms: await Promise.all(ROOMS.map(async (r) => ({ ...r, booking: await currentBooking(env, r.id) }))) });
    }
    if (url.pathname === "/api/tv-feed") { // the TVs' bottom ticker (specials and upcoming events from the back office)
      const feed = await loadFeed(env);
      return Response.json({ items: feed.ticker.items }, { headers: { "cache-control": "public, max-age=60" } });
    }
    const ics = url.pathname.match(/^\/api\/events\/(\d{1,9})\.ics$/); // "Add to calendar" on the phone ticker's event sheet (Apple Calendar and anything that opens .ics)
    if (ics) {
      const item = findEvent((await loadFeed(env)).ticker.items, Number(ics[1]));
      if (!item || !item.info.start) return new Response("That event isn't on the calendar any more.", { status: 404, headers: { "cache-control": "no-store" } });
      const name = `${item.title}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "event";
      return new Response(eventIcs(item), { headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": `inline; filename="gravcap-${name}.ics"`, "cache-control": "public, max-age=300" } });
    }
    // Back office TV switcher: set or start a trivia format (shared secret, same as the question bank).
    // /api/control/<room> acts on the primary room (Quickfire on the Main Bar).
    // /api/control/<room>/<format> starts or pokes that room's separate session for that game.
    const ctrl = url.pathname.match(/^\/api\/control\/([a-z0-9-]{1,32})(?:\/([a-z0-9]{1,16}))?$/);
    if (ctrl) {
      if (req.method !== "POST") return json({ error: "Method not allowed" }, { status: 405 });
      const roomId = ctrl[1], format = ctrl[2] && ctrl[2] !== "bar" ? ctrl[2] : null;
      if (!roomById(roomId)) return json({ error: "Unknown room" }, { status: 404 });
      if (format && !ROOM_FORMATS.includes(format)) return json({ error: "Unknown game." }, { status: 400 });
      const want = env.TRIVIA_SERVICE_TOKEN;
      if (!want) return json({ error: "The trivia link isn't set up yet." }, { status: 503 });
      const got = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      let diff = got.length !== want.length ? 1 : 0; for (let i = 0; i < want.length; i++) diff |= (got.charCodeAt(i) || 0) ^ want.charCodeAt(i);
      if (diff) return json({ error: "Not allowed" }, { status: 401 });
      const id = sessionName(roomId, format);
      const fwd = new URL(req.url); fwd.searchParams.set("room", roomId); if (format) fwd.searchParams.set("format", format);
      return env.ROOMS.get(env.ROOMS.idFromName(id)).fetch(new Request(fwd, req));
    }
    if (url.pathname === "/api/qr") {
      const d = url.searchParams.get("d") || "";
      // Only make codes for links back to this app, so the endpoint can't be used as a general QR service.
      let ok = false; try { ok = new URL(d).host === url.host && d.length < 300; } catch {}
      if (!ok) return new Response("Bad link", { status: 400 });
      const svg = renderSVG(d, { border: 2, ecc: "M", blackColor: "#13241a", whiteColor: "#ffffff" });
      return new Response(svg, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=3600" } });
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "Not found" }, { status: 404 });
    if ((url.pathname.startsWith("/saloon/clips/") || url.pathname.startsWith("/cards/clips/")) && url.pathname.endsWith(".mp4")) return serveClip(req, env);
    return env.ASSETS.fetch(req);
  },
};

// iPhone Safari only plays video from servers that answer byte ranges with 206, so the dealer clips are sliced here.
async function serveClip(req, env) {
  const res = await env.ASSETS.fetch(new Request(req.url, { method: "GET" }));
  if (!res.ok) return res;
  const buf = await res.arrayBuffer(), size = buf.byteLength;
  const base = { "content-type": "video/mp4", "accept-ranges": "bytes", "cache-control": "public, max-age=86400" };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "");
  if (!m || (m[1] === "" && m[2] === "")) {
    return new Response(req.method === "HEAD" ? null : buf, { headers: { ...base, "content-length": String(size) } });
  }
  let start, end;
  if (m[1] === "") { start = Math.max(0, size - Number(m[2])); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { ...base, "content-range": `bytes */${size}` } });
  return new Response(req.method === "HEAD" ? null : buf.slice(start, end + 1), {
    status: 206, headers: { ...base, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) },
  });
}
