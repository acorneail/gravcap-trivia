// GravCap Fair Shot TV: the rolling midway, every player's reticle and selfie, hits popping off, live scores and the join QR.
import { FIELD, SCENES, sceneAt, nextScene, makeTargets, targetPos, drawScene, drawReticle, drawPop, TRANSITION_MS as T_MS } from "./gallery.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const q = new URLSearchParams(location.search);
const room = /^[a-z0-9-]{1,32}$/.test(q.get("room") || "") ? q.get("room") : "bar";
const spectate = !!q.get("spectate");
const fmtClock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const fmtPts = (n) => Number(n || 0).toLocaleString("en-US");
const PERSON = "/kart/person.svg";
const face = (p) => (p && p.sv ? `/api/shoot/${encodeURIComponent(room)}/selfie/${p.id}?v=${p.sv}` : PERSON);
const ROOM_NAME = { bar: "Main Bar", "karaoke-20": "Karaoke Room", "party-30": "Party Room" };

const field = $("field"), fctx = field.getContext("2d");
const nextCv = $("next"), nctx = nextCv.getContext("2d");
field.width = FIELD.w; field.height = FIELD.h;

let roster = new Map(), state = { phase: "lobby", scores: [], aims: [] }, off = 0, retry = 500, ws;
let pops = [], aims = new Map(), targets = [], lastScene = -1, lastGame = -1, lastMsg = 0;
const now = () => Date.now() + off;
window.__shootBusy = () => pops.length + (state.phase === "game" ? 1 : 0);

function fit() {
  const w = Math.max(window.innerWidth || 0, document.documentElement.clientWidth || 0);
  const h = Math.max(window.innerHeight || 0, document.documentElement.clientHeight || 0);
  if (w < 32 || h < 32) return;
  const k = Math.min(w / 1920, h / 1080);
  $("stage").style.transform = `translate(${(w - 1920 * k) / 2}px,${(h - 1080 * k) / 2}px) scale(${k})`;
  $("stage").style.left = "0px";
  $("stage").style.top = "0px";
}
addEventListener("resize", fit);
addEventListener("pageshow", fit);
if (window.visualViewport) visualViewport.addEventListener("resize", fit);
fit();
requestAnimationFrame(() => { fit(); requestAnimationFrame(fit); });

function setClock(big, small = "") { $("clock").innerHTML = big ? `${big}${small}` : (small || ""); }
function joinUrl() { return `${location.origin}/shoot/play?room=${encodeURIComponent(room)}`; }

function paintQr() {
  const url = joinUrl();
  $("qr").src = `/api/qr?d=${encodeURIComponent(url)}`;
}
paintQr();

function connect() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws/shoot/${encodeURIComponent(room)}?role=tv`);
  ws.onopen = () => { startPing(ws); retry = 500; $("conn").classList.add("hidden"); };
  ws.onmessage = (e) => {
    if (e.data === "pong") { lastPong = Date.now(); return; }
    const m = JSON.parse(e.data);
    if (m.t === "state") {
      if (m.now) off = m.now - Date.now();
      state = m;
      if (m.gameNo !== lastGame || m.scene !== lastScene) {
        targets = (m.phase === "game" || m.phase === "results") ? makeTargets(m.seed || m.gameNo || 1, m.scene || 0) : [];
        lastGame = m.gameNo; lastScene = m.scene;
      }
      if (m.aims) for (const a of m.aims) aims.set(a.id, a);
      renderChrome();
    } else if (m.t === "roster") {
      roster = new Map((m.players || []).map((p) => [p.id, p]));
      renderChrome();
    } else if (m.t === "aim") {
      aims.set(m.id, { ...aims.get(m.id), ...m });
    } else if (m.t === "hit") {
      pops.push({ x: m.x * FIELD.w, y: m.y * FIELD.h, pts: m.pts, color: m.color, life: 1, at: now(), name: m.name });
      const p = roster.get(m.id); if (p) { p.score = m.score; p.hits = m.hits; p.streak = m.streak; }
      lastMsg = now();
    } else if (m.t === "miss") {
      pops.push({ x: m.x * FIELD.w, y: m.y * FIELD.h, pts: 0, color: m.color, life: 0.6, at: now(), miss: true });
    } else if (m.t === "moment") showMoment(m);
  };
  ws.onclose = () => { $("conn").classList.remove("hidden"); setTimeout(connect, retry); retry = Math.min(8000, retry * 2); };
}
connect();

function showMoment(m) {
  const el = $("moment");
  const who = roster.get(m.id) || m;
  el.classList.remove("hidden");
  el.innerHTML = `<img src="${esc(face(who))}" alt=""><div><b>${esc(m.name || who.name)}</b><span>takes the lead · ${fmtPts(m.score)}</span></div>`;
  clearTimeout(showMoment._t); showMoment._t = setTimeout(() => el.classList.add("hidden"), 3500);
}

function renderChrome() {
  const t = now(), ph = state.phase || "lobby";
  const names = { lobby: "Midway open", countdown: "Get ready", game: "Live game", results: "Final scores" };
  $("pill").className = "live-pill" + (ph === "game" ? "" : " lobby");
  $("pill").innerHTML = `<i></i> <span>${names[ph] || ph}</span>`;
  $("where").textContent = `The Midway · ${ROOM_NAME[room] || room} · Oxford, Michigan`;
  const n = (state.scores || roster.size || 0);
  const count = Array.isArray(state.scores) ? state.scores.length : roster.size;
  $("spots").textContent = `${Math.max(0, (state.max || 24) - (state.count || roster.size))} spots open`;

  if (ph === "lobby") {
    $("rndB").textContent = roster.size ? "Grab a shooter" : "Scan to play";
    $("rndS").textContent = "Up to 24 players at once";
    $("nextK").textContent = roster.size ? "Game starts in" : "Your selfie";
    setClock(roster.size && state.ends ? fmtClock(state.ends - t) : "", roster.size ? "" : `Follows you<small>to every GravCap game</small>`);
    $("scTxt").textContent = "–"; $("scArc").style.strokeDashoffset = 251.2;
    $("stTitle").textContent = "On the midway"; $("stSub").textContent = `${roster.size} shooter${roster.size === 1 ? "" : "s"}`;
    $("podium").classList.add("hidden");
  } else if (ph === "countdown") {
    $("rndB").textContent = "Get ready"; $("rndS").textContent = "Point your phone at the TV";
    $("nextK").textContent = "First shot in"; setClock(fmtClock(state.ends - t));
    $("scTxt").textContent = "1"; $("stTitle").textContent = "On the midway";
    $("podium").classList.add("hidden");
  } else if (ph === "game") {
    const per = 6;
    const sc = ((state.scene || 0) % per) + 1;
    $("rndB").textContent = `Scene ${sc} of ${per}`;
    $("rndS").textContent = `${state.sceneName || ""} → ${state.nextName || ""}`;
    const left = Math.max(0, (state.sceneEnds || 0) - t);
    $("scTxt").textContent = `${Math.max(0, Math.ceil(left / 1000))}s`;
    const frac = 1 - left / 10000;
    $("scArc").style.strokeDashoffset = String(251.2 * (1 - Math.max(0, Math.min(1, left / 10000))));
    $("nextName").textContent = state.nextName || nextScene(state.scene).name;
    $("nextIn").textContent = `${Math.max(0, Math.ceil(left / 1000))}s`;
    if (state.lateJoin) { $("nextK").textContent = "Still time to join"; setClock(fmtClock((state.start || 0) + 120e3 - t)); }
    else { $("nextK").textContent = "Next scene in"; setClock(fmtClock(left), `<small>${esc(state.nextName || "")} rolling in</small>`); }
    $("stTitle").textContent = "Live scores"; $("stSub").textContent = `Round ${state.round || 1} of ${state.rounds || 3}`;
    $("podium").classList.add("hidden");
  } else if (ph === "results") {
    $("rndB").textContent = "Final scores"; $("rndS").textContent = "Scan to play the next round";
    $("nextK").textContent = "Next game in"; setClock(fmtClock((state.ends || 0) - t));
    $("stTitle").textContent = "Final scores"; $("stSub").textContent = "";
    renderPodium();
  }
  renderRows();
}

function renderRows() {
  const list = (state.phase === "lobby" || state.phase === "countdown")
    ? [...roster.values()].map((p, i) => ({ ...p, rank: i + 1, score: p.score || 0, hits: p.hits || 0 }))
    : (state.scores || []);
  const top = list.slice(0, 8), rest = list.slice(8);
  $("rows").innerHTML = top.map((p) => rowHtml(p, false)).join("") || `<div class="empty">No shooters yet. Scan the code with your phone to play.</div>`;
  $("rest").classList.toggle("hidden", !rest.length);
  $("restLbl").textContent = rest.length ? `Also shooting · ${rest.length}` : "";
  $("restRows").innerHTML = rest.map((p) => rowHtml(p, true)).join("");
}
function rowHtml(p, compact) {
  return `<div class="row" data-id="${esc(p.id)}"><span class="rk">${p.rank || ""}</span><span class="av" style="border-color:${esc(p.color)}"><img src="${esc(face(p))}" alt=""></span><span class="nm">${esc(p.name)}</span><span class="hits">${p.hits || 0} hits</span><span class="sc">${fmtPts(p.score || 0)}</span></div>`;
}

function renderPodium() {
  const list = state.scores || [];
  if (!list.length) { $("podium").classList.add("hidden"); return; }
  $("podium").classList.remove("hidden");
  const order = [list[1], list[0], list[2]].filter(Boolean);
  const blk = { 0: 1, 1: 2, 2: 3 };
  // visual order 2nd, 1st, 3rd
  const pods = [list[1], list[0], list[2]].map((p, i) => {
    if (!p) return "";
    const place = p === list[0] ? 1 : p === list[1] ? 2 : 3;
    return `<div class="pod p${place}"><div class="face" style="background-image:url('${esc(face(p))}');border-color:${esc(p.color)}"></div><b>${esc(p.name)}</b><em>${fmtPts(p.score)}</em><div class="blk">${place}</div></div>`;
  }).join("");
  $("podium").innerHTML = `<h1>Fair Shot <em>champions</em></h1><div class="pods">${pods}</div><p style="color:var(--stone-300);font-weight:700">Scan the code to play again</p>`;
}

function paintNext(sceneIndex, t) {
  const sc = nextScene(sceneIndex);
  const tg = makeTargets((state.seed || state.gameNo || 1), (sceneIndex + 1));
  nctx.setTransform(1, 0, 0, 1, 0, 0); nctx.clearRect(0, 0, nextCv.width, nextCv.height);
  const sx = nextCv.width / FIELD.w, sy = nextCv.height / FIELD.h;
  nctx.setTransform(sx, 0, 0, sy, 0, 0);
  drawScene(nctx, sc.id, tg, (t * 0.25) % 10000, { hidePts: true });
}

function frame() {
  const t = now();
  fctx.setTransform(1, 0, 0, 1, 0, 0); fctx.clearRect(0, 0, field.width, field.height);
  const ph = state.phase || "lobby";
  if (ph === "game" || ph === "countdown" || (ph === "results" && targets.length)) {
    const elapsed = Math.max(0, t - (state.sceneAt || t));
    const hitIds = new Set(); // TV shows every target; pops overlay hits
    // fade recently-popped targets for the shooter? We show them until gone for each player independently,
    // so the shared world keeps the target (everyone can hit it). Always draw targets.
    const livePops = [];
    pops = pops.filter((p) => {
      const life = 1 - (t - p.at) / 900;
      if (life <= 0) return false;
      livePops.push({ ...p, life });
      return true;
    });
    drawScene(fctx, state.sceneId || sceneAt(state.scene || 0).id, targets, elapsed, { pops: livePops.filter((p) => !p.miss) });
    for (const a of aims.values()) {
      if (!a || a.x == null) continue;
      drawReticle(fctx, a.x * FIELD.w, a.y * FIELD.h, a.color || "#f0a92c", 1);
      // selfie bubble
      const p = roster.get(a.id) || state.scores?.find((s) => s.id === a.id);
      if (p) {
        const bx = a.x * FIELD.w, by = a.y * FIELD.h - 52;
        fctx.save();
        fctx.beginPath(); fctx.arc(bx, by, 22, 0, Math.PI * 2); fctx.fillStyle = a.color || "#f0a92c"; fctx.fill();
        fctx.beginPath(); fctx.arc(bx, by, 18, 0, Math.PI * 2); fctx.clip();
        const img = faceImg(face(p));
        if (img && img.complete && img.naturalWidth) fctx.drawImage(img, bx - 18, by - 18, 36, 36);
        else { fctx.fillStyle = "#2a382f"; fctx.fillRect(bx - 18, by - 18, 36, 36); }
        fctx.restore();
      }
    }
    paintNext(state.scene || 0, t);
  } else {
    // lobby attract: idle Tap Wall
    const idle = makeTargets(1, 0);
    drawScene(fctx, "tap-wall", idle, (t / 1) % 10000, {});
    paintNext(0, t);
  }
  requestAnimationFrame(frame);
}

const imgs = new Map();
function faceImg(src) {
  if (!src) return null;
  let im = imgs.get(src);
  if (!im) { im = new Image(); im.src = src; imgs.set(src, im); }
  return im;
}

requestAnimationFrame(frame);
setInterval(renderChrome, 250);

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
