// GravCap Grand Prix TV (2D top-down). Also the owner's read-only live screen (?spectate=1): it only watches.
import { pointAt, gridSlot, LAPS } from "/kart/track.js";
const $ = (id) => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const q = new URLSearchParams(location.search);
const room = /^[a-z0-9-]{1,32}$/.test(q.get("room") || "") ? q.get("room") : "bar";
const ROOM_NAMES = { bar: "Main Bar", "karaoke-20": "Karaoke Room", "party-30": "Party Room" };
$("where").textContent = `Gravel Pit Circuit · ${ROOM_NAMES[room] || "GravCap"} · Oxford, Michigan`;
const joinUrl = `${location.origin}/kart/play?room=${encodeURIComponent(room)}`;
$("qr").src = `/api/qr?d=${encodeURIComponent(joinUrl)}`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtClock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const fmtTime = (ms) => (ms == null ? "" : `${Math.floor(ms / 60000) ? Math.floor(ms / 60000) + ":" : ""}${((ms % 60000) / 1000).toFixed(2).padStart(Math.floor(ms / 60000) ? 5 : 4, "0")}`);

// fit the fixed 1920x1080 stage to the window
const fit = () => { const k = Math.min(innerWidth / 1920, innerHeight / 1080); $("stage").style.transform = `translate(${(innerWidth - 1920 * k) / 2}px,${(innerHeight - 1080 * k) / 2}px) scale(${k})`; };
addEventListener("resize", fit); fit();

let svg, kartLayer, bubbleLayer;
const roster = new Map(); let state = { phase: "lobby", cars: [], ends: 0 }, off = 0;
const disp = new Map(); // id -> {x,y,h, tx,ty,th, el, bub}
const face = (p) => (p && p.sv ? `/api/kart/${encodeURIComponent(room)}/selfie/${p.id}?v=${p.sv}` : "/kart/person.svg");

fetch("/kart/world.svg").then((r) => r.text()).then((t) => {
  $("track").innerHTML = t; svg = $("track").querySelector("svg"); kartLayer = svg.querySelector("#karts"); bubbleLayer = svg.querySelector("#bubbles");
  requestAnimationFrame(frame);
});

function kartSvg(color, accent) {
  return `<g class="kshadow"><ellipse cx="0" cy="6" rx="16" ry="10" fill="#000" opacity=".4"/></g><g class="kbody">
  <rect x="-11" y="-13" width="6" height="10" rx="2" fill="#1a1a1a"/><rect x="5" y="-13" width="6" height="10" rx="2" fill="#1a1a1a"/>
  <rect x="-11" y="5" width="6" height="10" rx="2" fill="#1a1a1a"/><rect x="5" y="5" width="6" height="10" rx="2" fill="#1a1a1a"/>
  <rect x="-10" y="-16" width="20" height="32" rx="6" fill="${color}" stroke="${accent}" stroke-width="1.2"/>
  <rect x="-7" y="-8" width="14" height="12" rx="3" fill="${accent}" opacity=".35"/><rect x="-6" y="-14" width="12" height="7" rx="3" fill="#fff" opacity=".28"/>
  <rect x="-12" y="13" width="24" height="3.5" rx="1.2" fill="${accent}"/><rect x="-3" y="10" width="6" height="5" fill="${accent}"/>
  <ellipse cx="0" cy="1" rx="5.5" ry="5" fill="#1a1a1a"/><circle cx="0" cy="0.2" r="4.1" fill="#2c2c2c"/><circle cx="0" cy="0.2" r="4.1" fill="none" stroke="${color}" stroke-width="1.1"/>
  <path d="M -3.2,-0.6 C -2,-3.2 2,-3.2 3.2,-0.6" fill="#9ad4ff" opacity=".85"/></g>`;
}
function ensureCar(id) {
  let d = disp.get(id); const p = roster.get(id); if (!p) return null;
  if (!d) {
    const el = document.createElementNS(NS, "g"); el.setAttribute("class", "kart-g"); el.innerHTML = kartSvg(p.color, p.accent); kartLayer.appendChild(el);
    const bub = document.createElementNS(NS, "g"); bub.setAttribute("class", "callout"); bubbleLayer.appendChild(bub);
    d = { el, bub, x: null, y: null, h: 0, tx: 0, ty: 0, th: 0, key: "" }; disp.set(id, d);
  }
  return d;
}
function dropCar(id) { const d = disp.get(id); if (d) { d.el.remove(); d.bub.remove(); disp.delete(id); } }

function bubbleMarkup(p, rank, big, cid) {
  const color = p.color, r = big ? 46 : 22, ring = big ? 7 : 4, outer = r + ring;
  const tw = big ? Math.max(150, 84 + p.name.length * 10) : 44, th = big ? 30 : 22;
  const tag = big
    ? `<g class="tag" transform="translate(0,${outer + 8 + th / 2})"><rect x="${-tw / 2}" y="${-th / 2}" width="${tw}" height="${th}" rx="${th / 2}" fill="rgba(8,14,10,.94)" stroke="${color}" stroke-width="2.4"/>
       <circle cx="${-tw / 2 + 15}" cy="0" r="7" fill="${color}"/><text x="${-tw / 2 + 28}" y="5.4" font-size="14" font-weight="900" fill="#f0a92c">${rank ? "P" + rank : ""}</text>
       <text x="${rank ? 16 : 6}" y="6" text-anchor="middle" font-size="16" font-weight="800" fill="#f7f6f2">${esc(p.name)}</text></g>`
    : `<g class="tag" transform="translate(0,${outer + 2 + th / 2})"><rect x="${-tw / 2}" y="${-th / 2}" width="${tw}" height="${th}" rx="${th / 2}" fill="rgba(8,14,10,.94)" stroke="${color}" stroke-width="2"/>
       <text x="0" y="5" text-anchor="middle" font-size="14" font-weight="900" fill="#f0a92c">${rank ? "P" + rank : ""}</text></g>`;
  return `<path class="stem" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round"/><g class="bb">
    <defs><clipPath id="${cid}"><circle r="${r}"/></clipPath></defs>
    <ellipse cx="3" cy="${big ? 8 : 4}" rx="${outer + 3}" ry="${outer + 1}" fill="#000" opacity=".42"/><circle r="${outer}" fill="${color}"/><circle r="${outer}" fill="none" stroke="#0b160f" stroke-width="2"/>
    <g clip-path="url(#${cid})"><image href="${face(p)}" x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}" preserveAspectRatio="xMidYMid slice"/></g>
    <circle r="${r}" fill="none" stroke="#fff" stroke-width="2" opacity=".28"/>${tag}</g>`;
}

// karts to show: in the lobby every joined racer sits on the grid; in a race the field from the server
function field() {
  if (state.phase === "lobby") return [...roster.values()].map((p, k) => { const g = gridSlot(k), pt = pointAt(g.f, g.lat); return { id: p.id, x: pt.x, y: pt.y, h: pt.h, rank: 0 }; });
  return state.cars.map((c) => ({ id: c[0], x: c[1], y: c[2], h: c[3], rank: c[5], dnf: c[8] }));
}

let last = performance.now();
function frame(t) {
  const dt = Math.min(0.1, (t - last) / 1000); last = t;
  const f = field(), seen = new Set(), big = f.length <= 8, k = 1 - Math.exp(-dt * 10);
  for (const c of f) {
    const d = ensureCar(c.id); if (!d) continue; seen.add(c.id);
    if (d.x == null) { d.x = c.x; d.y = c.y; d.h = c.h; }
    d.x += (c.x - d.x) * k; d.y += (c.y - d.y) * k;
    let dh = c.h - d.h; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI; d.h += dh * k;
    const sc = big ? 1.25 : 1;
    d.el.setAttribute("transform", `translate(${d.x.toFixed(1)},${d.y.toFixed(1)}) rotate(${((d.h * 180) / Math.PI + 90).toFixed(1)}) scale(${sc})`);
    d.el.style.opacity = c.dnf ? 0.35 : 1;
    const p = roster.get(c.id), key = `${big}|${c.rank}|${p.sv}|${p.name}`;
    if (d.key !== key) { d.key = key; d.bub.innerHTML = bubbleMarkup(p, c.rank, big, "cl" + c.id); }
    // bubble position: above the kart (below it near the top edge), kept inside the track area
    const lift = big ? 96 : 40; let bx = d.x, by = d.y - lift;
    if (by < (big ? 60 : 30)) by = d.y + lift * 0.9;
    bx = Math.max(big ? 80 : 30, Math.min(1450 - (big ? 80 : 30), bx));
    d.bub.querySelector(".bb").setAttribute("transform", `translate(${bx.toFixed(1)},${by.toFixed(1)})`);
    const stem = d.bub.querySelector(".stem");
    if (big) { const vx = d.x - bx, vy = d.y - by, L = Math.hypot(vx, vy) || 1, ux = vx / L, uy = vy / L, o = 54 + (uy > 0 ? 38 : 0);
      stem.setAttribute("d", `M ${(bx + ux * Math.min(o, L - 20)).toFixed(1)},${(by + uy * Math.min(o, L - 20)).toFixed(1)} L ${(d.x - ux * 20).toFixed(1)},${(d.y - uy * 20).toFixed(1)}`); }
    else stem.setAttribute("d", "");
  }
  for (const id of [...disp.keys()]) if (!seen.has(id)) dropCar(id);
  // On results the podium and standings carry the selfies; hide track callouts so they don't sit under the podium.
  if (bubbleLayer) bubbleLayer.style.display = state.phase === "results" ? "none" : "";
  paintClock();
  requestAnimationFrame(frame);
}

function rowHtml(p, c, i) {
  const rank = c ? c[5] : i + 1, lead = rank === 1 && state.phase !== "lobby";
  const pos = `<span class="pos" style="background:${p.color};color:#13241a">${rank}</span>`;
  let lap = "", gap = "";
  if (c && state.phase !== "lobby") {
    lap = c[6] != null ? "FINISH" : `LAP ${Math.min(LAPS, Math.max(1, Math.floor(c[4]) + 1))}/${LAPS}`;
    gap = c[6] != null && rank === 1 ? fmtTime(c[6]) : rank === 1 ? "Leader" : c[8] ? "Out" : `+${Number(c[7]).toFixed(2)}`;
  } else gap = "Ready";
  return `<div class="row${lead ? " lead" : ""}">${pos}<span class="av"><img src="${face(p)}" alt=""></span><span class="nm">${esc(p.name)}</span><span class="lap">${lap}</span><span class="gap">${gap}</span></div>`;
}
let restIdx = 0, restTimer = null;
function paintStandings() {
  const lobby = state.phase === "lobby";
  const list = lobby ? [...roster.values()].map((p) => [p, null]) : state.cars.map((c) => [roster.get(c[0]), c]).filter(([p]) => p);
  $("stTitle").textContent = lobby ? "On the grid" : state.phase === "results" ? "Final results" : "Live standings";
  const leadP = state.cars[0] ? state.cars[0][4] : 0;
  $("stSub").textContent = lobby ? `${list.length} racer${list.length === 1 ? "" : "s"}` : state.phase === "results" ? `${LAPS} laps` : `Lap ${Math.min(LAPS, Math.max(1, Math.floor(leadP) + 1))} of ${LAPS}`;
  $("rows").innerHTML = list.length ? list.slice(0, 10).map(([p, c], i) => rowHtml(p, c, i)).join("") : `<div class="empty-note">No racers yet. Scan the code with your phone camera to grab a kart. Up to 24 race at once.</div>`;
  const rest = list.slice(10);
  $("rest").classList.toggle("hidden", !rest.length);
  if (rest.length) { $("restLbl").textContent = `Also racing · ${rest.length} more`; $("restRows").innerHTML = rest.map(([p, c], i) => rowHtml(p, c, i + 10)).join(""); scrollRest(rest.length); }
}
function scrollRest(n) {
  if (restTimer) return;
  restTimer = setInterval(() => { const rows = $("restRows").children.length; if (rows <= 3) { restIdx = 0; } else { restIdx = (restIdx + 3) % rows; }
    $("restRows").style.transform = `translateY(${-restIdx * 31}px)`; if (!rows) { clearInterval(restTimer); restTimer = null; } }, 3000);
}

function paintTop() {
  const ph = state.phase, pill = $("pill");
  pill.classList.toggle("lobby", ph === "lobby");
  pill.querySelector("span").textContent = ph === "race" ? "Live race" : ph === "countdown" ? "Get ready" : ph === "results" ? "Checkered flag" : "On the grid";
  const leadP = state.cars[0] ? state.cars[0][4] : 0;
  const lap = ph === "lobby" || ph === "countdown" ? 0 : ph === "results" ? LAPS : Math.min(LAPS, Math.max(1, Math.floor(leadP) + 1));
  $("lapTxt").textContent = `${lap}/${LAPS}`; $("lapArc").style.strokeDashoffset = String(251.2 * (1 - lap / LAPS));
  $("spots").textContent = `${Math.max(0, state.max - state.count)} spots open`;
}
function paintCenter() {
  const ph = state.phase, el = $("center"), n = roster.size;
  // The scan-to-race card used to sit in the middle of the infield; the dog lives there now,
  // so the invite moves under the dog (see #dogCta) and the QR stays in the side panel.
  if (ph === "lobby") { el.innerHTML = ""; $("dogCta").classList.toggle("hidden", n > 0); }
  else if (ph === "results") {
    $("dogCta").classList.add("hidden");
    const top = state.cars.slice(0, 3).map((c) => [roster.get(c[0]), c]).filter(([p]) => p);
    const order = [top[1], top[0], top[2]].filter(Boolean);
    el.innerHTML = `<div class="card results"><h2>Checkered flag! <em>${esc(top[0] ? top[0][0].name : "")}</em> wins</h2><div class="podium">${order.map(([p, c]) => `<div class="pl"><div class="face" style="background-image:url('${face(p)}')"></div><b>P${c[5]} ${esc(p.name)}</b><span>${c[6] != null ? fmtTime(c[6]) : "Did not finish"}</span></div>`).join("")}</div></div>`;
  } else { el.innerHTML = ""; $("dogCta").classList.add("hidden"); }
}
function paintClock() {
  const now = Date.now() + off, ph = state.phase, lights = $("lights");
  if (ph === "lobby") { $("nextK").textContent = roster.size ? "Race starts in" : "Next race"; $("clock").textContent = roster.size && state.ends ? fmtClock(state.ends - now) : "Scan in"; }
  else if (ph === "countdown") { $("nextK").textContent = "Lights out in"; $("clock").textContent = fmtClock(state.ends - now);
    const s = Math.ceil((state.ends - now) / 1000); const html = `<div class="count">${s > 0 ? s : "GO!"}</div>`;
    lights.classList.remove("hidden");
    if (lights.dataset.c !== html) { lights.dataset.c = html; lights.innerHTML = html; }
    return; }
  else if (ph === "race") { $("nextK").textContent = "Race time"; $("clock").textContent = fmtClock(now - state.start); }
  else if (ph === "results") { $("nextK").textContent = "Back to the grid in"; $("clock").textContent = fmtClock(state.ends - now); }
  lights.classList.add("hidden"); lights.dataset.c = "";
}

let momentTimer = null;
function moment(m) {
  if (m.kind === "crash") playDog("crash", { pop: true, cap: "ANNOUNCER" });
  else if (m.kind === "lead") playDog("lead", { pop: true, cap: "NEW LEADER" });
  const p = roster.get(m.id); if (!p) return;
  const el = $("moment");
  el.querySelector(".face").style.backgroundImage = `url('${face(p)}')`;
  el.querySelector(".k").textContent = m.kind === "crash" ? "That's gonna leave a mark" : m.kind === "lead" ? "New leader" : m.place === 1 ? "Winner!" : `Finished P${m.place}`;
  el.querySelector(".n").textContent = p.name + (m.kind === "finish" && m.time != null ? ` · ${fmtTime(m.time)}` : "");
  if (m.kind === "finish" && m.place > 3) return;
  el.classList.add("show"); clearTimeout(momentTimer); momentTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

let ws, retry = 500;
function connect() {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/kart/${encodeURIComponent(room)}?role=tv`);
  ws.onopen = () => { startPing(ws); retry = 500; $("conn").classList.add("hidden"); };
  ws.onmessage = (e) => {
    if (e.data === "pong") { lastPong = Date.now(); return; }
    const m = JSON.parse(e.data);
    if (m.t === "roster") { roster.clear(); for (const p of m.players) roster.set(p.id, p); for (const [id, d] of disp) d.key = ""; paintStandings(); paintCenter(); }
    else if (m.t === "state") { const prev = state.phase; state = m; off = m.now - Date.now(); $("stage").dataset.phase = m.phase; paintStandings(); paintTop(); if (prev !== m.phase || m.phase !== "race") paintCenter(); if (prev !== m.phase) onPhase(prev, m.phase); }
    else if (m.t === "moment") moment(m);
  };
  ws.onclose = () => { $("conn").classList.remove("hidden"); setTimeout(connect, retry); retry = Math.min(8000, retry * 2); };
}
connect();

// bottom ticker: today's specials and upcoming events from the back office (same feed as the trivia TVs)
fetch("/api/tv-feed").then((r) => r.json()).then((j) => {
  const items = (j.items || []).map((i) => `<em>${esc(i.title)}</em>${i.price ? "&nbsp;· " + esc(i.price) : ""}${i.when ? "&nbsp;· " + esc(i.when) : ""}`);
  if (!items.length) return;
  const once = `<span class="tk-run">${items.join("<i></i>")}<i></i></span>`;
  const el = $("ticker");
  el.innerHTML = `<div class="tk-track">${once}${once}</div>`;
  const track = el.querySelector(".tk-track");
  requestAnimationFrame(() => {
    const w = track.firstElementChild.offsetWidth;
    track.style.setProperty("--tk-w", `${w}px`);
    track.style.animationDuration = `${Math.max(20, w / 110)}s`;
  });
}).catch(() => {});

// Announcer dog: start then idle on the pre-race screen, crash/lead pop-ups mid-race, winner on results.
const DOG_CLIPS = {
  start: "/kart/clips/start.mp4",
  crash: "/kart/clips/crash.mp4",
  lead: "/kart/clips/lead.mp4",
  winner: "/kart/clips/winner.mp4",
  idle: "/kart/clips/idle.mp4",
};
let dogKind = "", dogUnlocked = false;
const dogVid = $("dogVid");
dogVid.addEventListener("ended", () => {
  if (state.phase === "lobby" || state.phase === "countdown") playDog("idle", { loop: true, cap: "ANNOUNCER" });
  else if (state.phase === "results") { /* hold the last frame of the winner clip */ }
  else hideDog();
});
function hideDog() {
  $("dog").classList.add("hidden");
  dogKind = "";
  try { dogVid.pause(); } catch {}
}
function playDog(kind, { pop = false, loop = false, cap = "ANNOUNCER" } = {}) {
  const el = $("dog");
  el.classList.remove("hidden");
  el.classList.toggle("pop", !!pop);
  $("dogCap").textContent = cap;
  if (kind === dogKind && (loop || (!dogVid.ended && !dogVid.paused))) return;
  dogKind = kind;
  dogVid.loop = !!loop;
  dogVid.src = DOG_CLIPS[kind];
  const silent = kind === "idle";
  dogVid.muted = silent || !dogUnlocked;
  dogVid.volume = silent ? 0 : 1;
  dogVid.play().catch(() => {});
}
function onPhase(prev, ph) {
  if (ph === "lobby") playDog("start", { cap: "START YOUR ENGINES" });
  else if (ph === "countdown") playDog("start", { cap: "START YOUR ENGINES" });
  else if (ph === "results") playDog("winner", { cap: "CHECKERED FLAG" });
  else if (ph === "race" && dogKind === "idle") hideDog();
}
function unlockDog() {
  dogUnlocked = true;
  $("dog").classList.add("unlocked");
  if (dogKind === "idle") {
    dogVid.muted = true;
    dogVid.volume = 0;
  } else {
    dogVid.muted = false;
    dogVid.volume = 1;
  }
  dogVid.play().catch(() => {});
}
$("stage").addEventListener("pointerdown", unlockDog);
playDog("start", { cap: "START YOUR ENGINES" });

// keep-alive: the edge answers "ping" with "pong" without waking the room; a socket that goes silent is closed so it reconnects
let pingT = 0, lastPong = 0;
function startPing(sock) {
  clearInterval(pingT); lastPong = Date.now();
  pingT = setInterval(() => {
    if (sock.readyState !== 1) return;
    if (Date.now() - lastPong > 75000) { try { sock.close(); } catch {} return; }
    try { sock.send("ping"); } catch {}
  }, 25000);
}
