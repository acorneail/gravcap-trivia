// GravCap Fair Shot phone: join (name + selfie, shared with the other GravCap games), lobby, tilt or drag to aim, tap FIRE.
import { FIELD, makeTargets, drawScene, drawReticle, SHOT_COOLDOWN, sceneAt } from "./gallery.js";

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const room = /^[a-z0-9-]{1,32}$/.test(q.get("room") || "") ? q.get("room") : "bar";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtClock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const fmtPts = (n) => Number(n || 0).toLocaleString("en-US");
const ord = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const PERSON = "/kart/person.svg";

const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
let pid = store.get("gravcap.kart.pid"); if (!/^[a-z0-9]{6,24}$/.test(pid || "")) { pid = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join(""); store.set("gravcap.kart.pid", pid); }
let myName = store.get("gravcap.player.name") || "", mySelfie = store.get("gravcap.player.selfie") || "";

let ws, retry = 500, me = null, roster = new Map(), state = { phase: "lobby" }, off = 0, full = false, inGame = false, joined = false;
let ax = 0.5, ay = 0.45, lastShot = 0, lastAimSent = 0, motionOn = false, motionZero = null, keys = new Set();
let targets = [], lastScene = -1, lastGame = -1, pops = [];
const now = () => Date.now() + off;

const top = `<div class="top"><img src="/assets/gravcap-logo.png" alt="GravCap Brewing"><div><b>GravCap <em>Fair Shot</em></b><span>The Midway</span></div></div>`;
let screen = "";
function show(name, html) { screen = name; $("ui").classList.remove("hidden"); $("hud").classList.add("hidden"); $("ui").innerHTML = top + html; }
function toast(msg, ms = 2400) { const t = $("toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add("hidden"), ms); }

function goFullscreen() {
  const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen;
  if (req) try { const p = req.call(el, { navigationUI: "hide" }); if (p && p.catch) p.catch(() => {}); } catch {}
  // Fair Shot is played by pointing the phone at the TV, so we lock portrait (the approved mockup). Kart locks landscape because it's a steering wheel.
  try { const o = window.screen && window.screen.orientation; if (o && o.lock) o.lock("portrait").catch(() => {}); } catch {}
}

async function askMotion() {
  try {
    if (typeof DeviceOrientationEvent !== "undefined" && DeviceOrientationEvent.requestPermission) {
      const r = await DeviceOrientationEvent.requestPermission();
      motionOn = r === "granted";
    } else motionOn = true;
  } catch { motionOn = false; }
}

function shrink(file) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => { const c = document.createElement("canvas"); c.width = c.height = 192; const s = Math.min(i.width, i.height); c.getContext("2d").drawImage(i, (i.width - s) / 2, (i.height - s) / 2, s, s, 0, 0, 192, 192); res(c.toDataURL("image/jpeg", 0.8)); };
    i.onerror = rej;
    if (file instanceof Blob) { const r = new FileReader(); r.onload = () => { i.src = r.result; }; r.readAsDataURL(file); } else i.src = file;
  });
}

function joinScreen() {
  show("join", `
    <div class="card">
      <h1>Step up to the <em>midway</em></h1>
      <p>Point your phone at the TV to aim, then tap FIRE. A new scene rolls by every 10 seconds.</p>
      <div class="selfie"><div class="face" id="face" style="${mySelfie ? `background-image:url('${mySelfie}')` : ""}"></div>
        <div class="btns"><button class="btn ghost small" id="snap">${mySelfie ? "Retake selfie" : "Add a selfie"}</button>${mySelfie ? '<button class="btn ghost small" id="noSnap">Remove</button>' : ""}</div></div>
      <p style="margin-top:2px;font-size:13px">${mySelfie ? "Your selfie from the other GravCap games is ready. It shows on the TV when you aim." : "Your selfie shows on the TV when you aim. It stays on this phone for other GravCap games."}</p>
      <label class="f" for="nm">Your name</label>
      <input class="t" id="nm" maxlength="18" autocomplete="nickname" value="${esc(myName)}" placeholder="Name or nickname">
      <button class="btn go" id="go">Join the midway</button>
    </div>`);
  $("go").onclick = async () => {
    const n = $("nm").value.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 18);
    if (n.length < 1) { $("nm").focus(); return; }
    myName = n; store.set("gravcap.player.name", myName);
    goFullscreen(); await askMotion();
    sendJoin();
  };
  $("snap").onclick = () => $("cam").click();
  if ($("noSnap")) $("noSnap").onclick = () => { mySelfie = ""; store.set("gravcap.player.selfie", ""); joinScreen(); };
}
$("cam").onchange = async () => {
  const f = $("cam").files && $("cam").files[0]; $("cam").value = ""; if (!f) return;
  try { mySelfie = await shrink(f); store.set("gravcap.player.selfie", mySelfie); } catch { alert("That photo couldn't be used. Try another."); }
  if (screen === "join") joinScreen();
  else if (me) { sendJoin(); lobbyScreen(true); }
};

function lobbyScreen(force) {
  const list = [...roster.values()];
  const started = state.phase === "countdown" || state.phase === "game";
  if (screen === "lobby" && !force) {
    const c = $("clk"); if (c) c.textContent = state.ends ? fmtClock(state.ends - now()) : "--";
    const chip = document.querySelector(".chip"); if (chip) chip.textContent = `${list.length} shooter${list.length === 1 ? "" : "s"} on the midway · ${Math.max(0, 24 - list.length)} spots open`;
    return;
  }
  if (state.phase === "game" && inGame) return gameHud();
  if (state.phase === "results" && inGame) return resultsScreen();
  show("lobby", `
    <div class="card">
      <div class="selfie"><div class="face" style="background-image:url('${mySelfie || PERSON}');border-color:${me ? me.color : "#f0a92c"}"></div>
        <div><h1>${esc(myName)}</h1><button class="btn ghost small" id="snap" style="margin-top:8px">${mySelfie ? "Change selfie" : "Add a selfie"}</button></div></div>
      <div class="kick" style="margin-top:10px">${started && !inGame ? "You're in the next game" : state.phase === "countdown" ? "First shot in" : "Game starts in"}</div>
      <div class="clock" id="clk">${state.ends ? fmtClock(state.ends - now()) : "--"}</div>
      <div class="chip">${list.length} shooter${list.length === 1 ? "" : "s"} on the midway · ${Math.max(0, 24 - list.length)} spots open</div>
      <div class="list">${list.map((p) => `<div class="r${p.id === pid ? " me" : ""}"><span class="p" style="background:${p.color}">${esc((p.name || "?")[0])}</span>${esc(p.name)}${p.id === pid ? " · you" : ""}</div>`).join("")}</div>
      ${state.phase === "lobby" ? `<button class="btn go" id="start">Everyone's here. Start now</button>` : `<p class="note">The game is about to start. Keep this page open.</p>`}
    </div>`);
  if ($("start")) $("start").onclick = () => send({ t: "start" });
  if ($("snap")) $("snap").onclick = () => $("cam").click();
}

function resultsScreen() {
  const scores = state.scores || [];
  const mine = scores.find((p) => p.id === pid);
  const place = mine ? mine.rank : "—";
  show("results", `
    <div class="card" style="text-align:center">
      <div class="kick">That's a wrap</div>
      <div class="place">${typeof place === "number" ? ord(place) : place}</div>
      <h1 style="margin-top:8px">${esc(myName)}</h1>
      <p style="font-size:28px;font-weight:900;color:var(--gold-500);margin-top:4px">${fmtPts(mine?.score || me?.score || 0)}</p>
      <p>${mine?.hits || me?.hits || 0} hits${mine?.streak || me?.streak ? "" : ""}</p>
      <div class="list" style="text-align:left">${scores.slice(0, 8).map((p) => `<div class="r${p.id === pid ? " me" : ""}"><span class="p" style="background:${p.color}">${p.rank}</span>${esc(p.name)}<span class="t">${fmtPts(p.score)}</span></div>`).join("")}</div>
      <p class="note">Next game in <b id="clk">${state.ends ? fmtClock(state.ends - now()) : "--"}</b></p>
    </div>`);
}

function gameHud() {
  screen = "game";
  $("ui").classList.add("hidden");
  $("hud").classList.remove("hidden");
  const color = me?.color || "#ff6b9d";
  document.documentElement.style.setProperty("--me", color);
  $("pName").textContent = myName;
  $("pFace").style.backgroundImage = `url('${mySelfie || PERSON}')`;
  $("pFace").style.borderColor = color;
  updateHud();
}

function updateHud() {
  if (screen !== "game") return;
  $("pScore").textContent = fmtPts(me?.score || 0);
  $("pStreak").textContent = (me?.streak || 0) >= 2 ? `${me.streak}-hit streak` : "";
  const per = 6;
  const inRound = (state.scene || 0) % per;
  $("scLabel").textContent = `Scene ${inRound + 1} of ${per} · ${state.sceneName || ""}`;
  const left = Math.max(0, (state.sceneEnds || 0) - now());
  $("scTime").textContent = `${Math.max(0, Math.ceil(left / 1000))}s`;
  const pips = [];
  for (let i = 0; i < per; i++) pips.push(`<i class="${i < inRound ? "on" : ""}${i === inRound ? " me" : ""}"></i>`);
  $("pips").innerHTML = pips.join("");
}

function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }
function sendJoin() { joined = true; send({ t: "join", pid, name: myName, selfie: mySelfie || null }); }

function connect() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws/shoot/${encodeURIComponent(room)}`);
  ws.onopen = () => { retry = 500; if (joined) sendJoin(); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === "state") {
      if (m.now) off = m.now - Date.now();
      state = m;
      if (m.gameNo !== lastGame || m.scene !== lastScene) {
        targets = (m.phase === "game") ? makeTargets(m.seed || m.gameNo || 1, m.scene || 0) : [];
        lastGame = m.gameNo; lastScene = m.scene;
      }
      if (m.phase === "game" && inGame) { if (screen !== "game") gameHud(); else updateHud(); }
      else if (m.phase === "results" && inGame) resultsScreen();
      else if (m.phase === "lobby" && screen === "results") { inGame = false; lobbyScreen(true); }
      else if (screen === "lobby") lobbyScreen();
    } else if (m.t === "roster") {
      roster = new Map((m.players || []).map((p) => [p.id, p]));
      if (screen === "lobby") lobbyScreen(true);
    } else if (m.t === "you") {
      me = m; inGame = !!m.inGame;
      if (full) return;
      if (screen === "join" || screen === "") lobbyScreen(true);
    } else if (m.t === "full") { full = true; show("full", `<div class="card"><h1>The midway is full</h1><p>This game already has ${m.max} shooters. Wait for the next one.</p></div>`); }
    else if (m.t === "hit" && m.id === pid) {
      me = { ...me, score: m.score, hits: m.hits, streak: m.streak };
      flashHit(m.pts, m.streak);
      updateHud();
    } else if (m.t === "miss" && m.id === pid) {
      if (me) me.streak = 0; updateHud();
    }
  };
  ws.onclose = () => setTimeout(connect, retry = Math.min(8000, retry * 2));
}

function flashHit(pts, streak) {
  const el = $("hitfx");
  el.classList.remove("hidden");
  el.innerHTML = `<em>${streak >= 3 ? "Nice streak" : "Nice hit"}</em><b>+${fmtPts(pts)}</b>`;
  clearTimeout(flashHit._t); flashHit._t = setTimeout(() => el.classList.add("hidden"), 700);
}

function fire() {
  if (state.phase !== "game" || !inGame) return;
  const t = now();
  if (t - lastShot < SHOT_COOLDOWN) return;
  lastShot = t;
  $("fire").classList.add("down"); setTimeout(() => $("fire").classList.remove("down"), 120);
  send({ t: "shot", x: ax, y: ay });
}

function sendAim(force) {
  const t = now();
  if (!force && t - lastAimSent < 80) return;
  lastAimSent = t;
  if (state.phase === "game" && inGame) send({ t: "aim", x: ax, y: ay });
}

addEventListener("deviceorientation", (e) => {
  if (!motionOn || e.gamma == null || e.beta == null) return;
  // Portrait, pointing at a TV: left/right (gamma) is X, up/down (beta, around 45–70 when aimed at a TV) is Y.
  if (!motionZero) motionZero = { b: e.beta, g: e.gamma };
  const dx = (e.gamma - motionZero.g) / 28;
  const dy = (e.beta - motionZero.b) / 32;
  ax = Math.max(0.04, Math.min(0.96, 0.5 + dx));
  ay = Math.max(0.06, Math.min(0.94, 0.45 + dy));
  sendAim();
});

// Drag on the viewfinder to aim (also used by QA / desktop).
let drag = false;
function pointerToAim(ev) {
  const box = $("view").getBoundingClientRect();
  const x = (("touches" in ev && ev.touches[0]) ? ev.touches[0].clientX : ev.clientX) - box.left;
  const y = (("touches" in ev && ev.touches[0]) ? ev.touches[0].clientY : ev.clientY) - box.top;
  // The reticle is centered in the viewfinder; dragging pans the world under it.
  // Map a drag from center to field coordinates, keeping the current aim if they swipe.
  ax = Math.max(0.04, Math.min(0.96, x / box.width));
  ay = Math.max(0.06, Math.min(0.94, y / box.height));
  sendAim();
}
$("view").addEventListener("pointerdown", (e) => { drag = true; $("view").setPointerCapture?.(e.pointerId); pointerToAim(e); });
$("view").addEventListener("pointermove", (e) => { if (drag) pointerToAim(e); });
addEventListener("pointerup", () => { drag = false; });
$("fire").addEventListener("click", fire);

addEventListener("keydown", (e) => {
  keys.add(e.key);
  if (e.key === " " || e.key === "Enter") { e.preventDefault(); fire(); }
});
addEventListener("keyup", (e) => keys.delete(e.key));

function applyKeys(dt) {
  const sp = 0.7 * dt;
  if (keys.has("ArrowLeft") || keys.has("a")) ax = Math.max(0.04, ax - sp);
  if (keys.has("ArrowRight") || keys.has("d")) ax = Math.min(0.96, ax + sp);
  if (keys.has("ArrowUp") || keys.has("w")) ay = Math.max(0.06, ay - sp);
  if (keys.has("ArrowDown") || keys.has("s")) ay = Math.min(0.94, ay + sp);
  if (keys.has("ArrowLeft") || keys.has("ArrowRight") || keys.has("ArrowUp") || keys.has("ArrowDown") || keys.has("a") || keys.has("d") || keys.has("w") || keys.has("s")) sendAim();
}

const sight = $("sight"); const sctx = sight.getContext("2d");
let lastT = performance.now();
function frame(ts) {
  const dt = Math.min(0.05, (ts - lastT) / 1000); lastT = ts;
  applyKeys(dt);
  if (screen === "game" && state.phase === "game") {
    const elapsed = Math.max(0, now() - (state.sceneAt || now()));
    // Center the reticle: translate the world so (ax,ay) sits in the middle of the viewfinder.
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = sight.clientWidth, h = sight.clientHeight;
    if (sight.width !== Math.floor(w * dpr) || sight.height !== Math.floor(h * dpr)) { sight.width = Math.floor(w * dpr); sight.height = Math.floor(h * dpr); }
    sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.clearRect(0, 0, sight.width, sight.height);
    const zoom = 1.15;
    const scale = Math.max(sight.width / (FIELD.w / zoom), sight.height / (FIELD.h / zoom));
    const cx = ax * FIELD.w, cy = ay * FIELD.h;
    sctx.setTransform(scale, 0, 0, scale, sight.width / 2 - cx * scale, sight.height / 2 - cy * scale);
    const tg = targets.length ? targets : makeTargets(state.seed || 1, state.scene || 0);
    drawScene(sctx, state.sceneId || sceneAt(state.scene || 0).id, tg, elapsed, {});
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    drawReticle(sctx, sight.width / 2, sight.height / 2, me?.color || "#ff6b9d", 1.4 * (sight.width / 400));
  } else if (screen === "lobby") {
    const c = $("clk"); if (c && state.ends) c.textContent = fmtClock(state.ends - now());
  } else if (screen === "results") {
    const c = $("clk"); if (c && state.ends) c.textContent = fmtClock(state.ends - now());
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
setInterval(() => { if (screen === "lobby") lobbyScreen(); if (screen === "game") updateHud(); }, 250);

connect();
joinScreen();
