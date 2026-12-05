// GravCap Grand Prix phone: join (name + selfie), lobby, 3D first-person race with tilt steering, results.
import { createScene } from "./scene.js";
import { nearest, pointAt, gridSlot, LAPS, S, HALF_PX, SHOULDER_PX, DIRT, PTS } from "../public/kart/track.js";

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const room = /^[a-z0-9-]{1,32}$/.test(q.get("room") || "") ? q.get("room") : "bar";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtClock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const fmtTime = (ms) => (ms == null ? "" : `${Math.floor(ms / 60000) ? Math.floor(ms / 60000) + ":" : ""}${((ms % 60000) / 1000).toFixed(2).padStart(Math.floor(ms / 60000) ? 5 : 4, "0")}`);
const PERSON = "/kart/person.svg";

// The player's name and selfie stay on this phone (shared by every GravCap game on this site), so they follow the player from game to game.
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
let pid = store.get("gravcap.kart.pid"); if (!/^[a-z0-9]{6,24}$/.test(pid || "")) { pid = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join(""); store.set("gravcap.kart.pid", pid); }
let myName = store.get("gravcap.player.name") || "", mySelfie = store.get("gravcap.player.selfie") || "";

let ws, retry = 500, joined = false, me = null, roster = new Map(), state = { phase: "lobby", cars: [], ends: 0 }, off = 0, full = false;
const now = () => Date.now() + off;

// ---------- screens ----------
const top = `<div class="top"><img src="/assets/gravcap-logo.png" alt="GravCap Brewing"><div><b>GravCap <em>Grand Prix</em></b><span>Gravel Pit Circuit</span></div></div>`;
let screen = "";
function show(name, html) { screen = name; $("ui").classList.remove("hidden"); $("ui").innerHTML = top + html; }

function goFullscreen() {
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen;
  if (req) try { const p = req.call(el, { navigationUI: "hide" }); if (p && p.catch) p.catch(() => {}); } catch {}
  try { const o = (screen.orientation && screen.orientation.lock) ? screen.orientation : null; if (o) o.lock("landscape").catch(() => {}); } catch {}
}
function isFullscreen() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
function joinScreen() {
  show("join", `<div class="card"><h1>Grab a kart and <em>race</em></h1><p>Your phone is the steering wheel. Tilt forward for gas, tilt back to brake, tilt left and right to steer.</p>
    <div class="selfie"><div class="face" id="face"></div><div class="btns"><button class="btn ghost small" id="snap">${mySelfie ? "Retake selfie" : "Add a selfie"}</button>${mySelfie ? '<button class="btn ghost small" id="noSnap">Remove</button>' : ""}</div></div>
    <p style="margin-top:2px;font-size:13px">Your selfie shows above your kart on the TV. It stays on this phone for other GravCap games.</p>
    <label class="f" for="nm">Racer name</label><input class="t" id="nm" maxlength="16" autocomplete="nickname" placeholder="e.g. Lager Lucy" value="${esc(myName)}">
    <button class="btn go" id="go">Join the race</button>
    <p class="note">Up to 24 karts race at once. On iPhone, tap Allow when asked about motion so tilting can steer.</p></div>`);
  $("face").style.backgroundImage = `url('${mySelfie || PERSON}')`;
  $("snap").onclick = () => $("file").click();
  if ($("noSnap")) $("noSnap").onclick = () => { mySelfie = ""; store.set("gravcap.player.selfie", ""); joinScreen(); };
  $("go").onclick = async () => {
    myName = ($("nm").value || "").trim().slice(0, 16); if (!myName) { $("nm").focus(); return; }
    store.set("gravcap.player.name", myName);
    await askMotion(); // iOS needs this from a tap
    goFullscreen(); // same tap: hide the browser chrome where the phone allows it
    joined = true; sendJoin(); render();
  };
}
$("file").onchange = async () => {
  const f = $("file").files[0]; $("file").value = ""; if (!f) return;
  try { mySelfie = await shrink(f); store.set("gravcap.player.selfie", mySelfie); } catch { alert("That photo couldn't be used. Try another."); }
  if (joined) sendJoin(); if (screen === "join") { const nm = $("nm").value; joinScreen(); $("nm").value = nm; } else render(true);
};
function shrink(file) { // square-crop to 192 px JPEG so it sends fast
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => { const s = Math.min(img.width, img.height), c = document.createElement("canvas"); c.width = c.height = 192;
    c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 192, 192); URL.revokeObjectURL(img.src); res(c.toDataURL("image/jpeg", 0.8)); }; img.onerror = rej; img.src = URL.createObjectURL(file); });
}

function myCar() { return state.cars.find((c) => c[0] === pid); }
function render(force) {
  if (full) return show("full", `<div class="card"><h1>The grid is <em>full</em></h1><p>24 karts are already racing. Hang tight and try again after this race.</p><button class="btn go" id="again">Try again</button></div>`), ($("again").onclick = () => { full = false; sendJoin(); });
  if (!joined) { if (screen !== "join") joinScreen(); return; }
  const ph = state.phase, inRace = me && me.inRace && (ph === "countdown" || ph === "race");
  if (inRace) { if (screen !== "race") startRace(); return; }
  if (screen === "race") stopRace();
  if (ph === "results" && me && me.inRace) return resultsScreen();
  lobbyScreen(force);
}
function lobbyScreen(force) {
  const n = roster.size, racing = state.phase !== "lobby";
  const html = `<div class="card"><div class="kick">${racing ? "Race in progress" : "You're on the grid"}</div>
    <div class="selfie"><div class="face" style="background-image:url('${mySelfie || PERSON}');border-color:${me ? me.color : "#f0a92c"}"></div><div><h1>${esc(myName)}</h1><button class="btn ghost small" id="snap" style="margin-top:8px">${mySelfie ? "Change selfie" : "Add a selfie"}</button></div></div>
    <div class="kick" style="margin-top:10px">${racing ? "You're in the next race" : "Race starts in"}</div><div class="clock" id="clk">${racing ? "Soon" : state.ends ? fmtClock(state.ends - now()) : "--"}</div>
    <div class="chip">${n} racer${n === 1 ? "" : "s"} on the grid · ${Math.max(0, 24 - n)} spots open</div>
    ${racing ? "" : `<button class="btn go" id="start">Everyone's here. Start now</button>`}
    <p class="note"><b>Get ready:</b> turn your phone sideways and hold it like a steering wheel. Tilt forward for gas, back to brake, left and right to steer.</p>
    ${motionState === "denied" ? `<p class="note" style="color:#f4b4aa">Motion is off, so tilt steering won't work. You can still drive with the on-screen touch zones, or reload the page and tap Allow.</p>` : motionState === "need" ? `<button class="btn ghost" id="motion" style="margin-top:10px">Turn on tilt steering</button>` : ""}</div>`;
  if (screen === "lobby" && !force) { const c = $("clk"); if (c) c.textContent = racing ? "Soon" : state.ends ? fmtClock(state.ends - now()) : "--"; const chip = document.querySelector(".chip"); if (chip) chip.textContent = `${n} racer${n === 1 ? "" : "s"} on the grid · ${Math.max(0, 24 - n)} spots open`; if (!!$("start") === racing) lobbyScreen(true); return; }
  show("lobby", html);
  $("snap").onclick = () => $("file").click();
  if ($("start")) $("start").onclick = () => send({ t: "start" });
  if ($("motion")) $("motion").onclick = async () => { await askMotion(); lobbyScreen(true); };
}
function resultsScreen() {
  const c = myCar(), list = state.cars.slice(0, 10);
  const html = `<div class="card" style="text-align:center"><div class="kick">Checkered flag</div><div class="place">${c ? "P" + c[5] : "--"}</div><p>${c && c[6] != null ? "Your time " + fmtTime(c[6]) : "Did not finish"} · of ${state.cars.length}</p>
    <div class="list" style="text-align:left">${list.map((x) => { const p = roster.get(x[0]) || { name: "Racer", color: "#f0a92c" }; return `<div class="r${x[0] === pid ? " me" : ""}"><span class="p" style="background:${p.color}">${x[5]}</span>${esc(p.name)}<span class="t">${x[6] != null ? fmtTime(x[6]) : "DNF"}</span></div>`; }).join("")}</div>
    <p class="note">Next race lines up automatically. Stay on this page to race again.</p></div>`;
  if (screen === "results" && $("ui").dataset.h === html) return; show("results", html); $("ui").dataset.h = html;
}

// ---------- network ----------
function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function sendJoin() { send({ t: "join", pid, name: myName, selfie: mySelfie || null }); }
function connect() {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/kart/${encodeURIComponent(room)}`);
  ws.onopen = () => { retry = 500; $("conn").classList.add("hidden"); if (joined) sendJoin(); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === "roster") { roster.clear(); for (const p of m.players) roster.set(p.id, p); if (me) me.inRace = !!(roster.get(pid) || {}).inRace; }
    else if (m.t === "you") { me = m; full = false; if (m.inRace && (!car || state.phase !== "race")) placeOnGrid(m.grid); }
    else if (m.t === "full") { full = true; }
    else if (m.t === "state") { const prev = state.phase; state = m; off = m.now - Date.now(); if (prev !== m.phase && m.phase === "race") goTime(); }
    else if (m.t === "moment") { onMoment(m); return; }
    render();
  };
  ws.onclose = (e) => { $("conn").classList.remove("hidden"); $("conn").textContent = e.code === 4000 ? "Opened on another screen" : "Reconnecting…"; if (e.code !== 4000) { setTimeout(connect, retry); retry = Math.min(8000, retry * 2); } };
}

// ---------- tilt input ----------
// World "up" in screen coordinates from deviceorientation (beta/gamma) and the screen angle. Steering = rotation of the phone in
// the screen plane (like a wheel); gas/brake = pitch forward/back from where the phone was held when the race started.
let motionState = "unknown", tilt = null, basePitch = null, lastOri = 0;
async function askMotion() {
  try {
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
      const r = await DeviceOrientationEvent.requestPermission(); motionState = r === "granted" ? "granted" : "denied";
    } else motionState = "granted";
  } catch { motionState = "need"; }
}
if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") motionState = "need";
addEventListener("deviceorientation", (e) => {
  if (e.beta == null || e.gamma == null) return;
  const b = (e.beta * Math.PI) / 180, g = (e.gamma * Math.PI) / 180;
  const ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b), uz = Math.cos(b) * Math.cos(g);
  const so = window.screen && window.screen.orientation, ang = ((so && typeof so.angle === "number" ? so.angle : typeof window.orientation === "number" ? window.orientation : 0) * Math.PI) / 180;
  const sx = ux * Math.cos(ang) - uy * Math.sin(ang), sy = ux * Math.sin(ang) + uy * Math.cos(ang);
  tilt = { steer: -sx, pitch: Math.atan2(uz, Math.hypot(sx, sy)) }; // steer: sideways tilt; pitch: how far the screen faces the sky
  lastOri = performance.now(); motionState = motionState === "need" ? "granted" : motionState;
});
const keys = {}; addEventListener("keydown", (e) => { keys[e.key] = true; }); addEventListener("keyup", (e) => { keys[e.key] = false; });
const touch = { gas: false, brake: false, steer: 0 };
function onTouch(e) { // fallback when there's no motion sensor: left/right edges steer (and drive), middle-bottom brakes
  touch.gas = false; touch.brake = false; touch.steer = 0;
  for (const t of e.touches) { const fx = t.clientX / innerWidth, fy = t.clientY / innerHeight; if (fx < 0.33) { touch.steer = -1; touch.gas = true; } else if (fx > 0.67) { touch.steer = 1; touch.gas = true; } else if (fy > 0.55) touch.brake = true; else touch.gas = true; }
}
for (const ev of ["touchstart", "touchmove", "touchend", "touchcancel"]) addEventListener(ev, (e) => { if (screen === "race") onTouch(e); }, { passive: true });

function readInput() {
  let gas = 0, brake = 0, steer = 0;
  const hasTilt = tilt && performance.now() - lastOri < 1000;
  if (hasTilt) {
    if (basePitch == null) basePitch = tilt.pitch;
    const d = tilt.pitch - basePitch; // + = tilted forward (screen toward the sky)
    gas = Math.max(0, Math.min(1, (d - 0.05) / 0.3)); brake = Math.max(0, Math.min(1, (-d - 0.08) / 0.3));
    steer = Math.max(-1, Math.min(1, tilt.steer / 0.4)); if (Math.abs(steer) < 0.06) steer = 0;
  }
  if (keys.ArrowUp || keys.w) gas = 1; if (keys.ArrowDown || keys.s) brake = 1; if (keys.ArrowLeft || keys.a) steer = -1; if (keys.ArrowRight || keys.d) steer = 1;
  if (touch.gas) gas = 1; if (touch.brake) brake = 1; if (touch.steer) steer = touch.steer;
  return { gas, brake, steer };
}

// ---------- race ----------
let scene3d = null, raf = 0, car = null, lastSend = 0, finishedLocal = false, others = new Map(), go = false, lastT = 0, bannerT = null, steerS = 0;
function placeOnGrid(k) {
  const g = gridSlot(k || 0), pt = pointAt(g.f, g.lat);
  car = { x: pt.x, y: pt.y, h: pt.h, v: 0, lap: -1, f: 1 + g.f, idx: -1, p: g.f }; finishedLocal = false; go = false; basePitch = null;
}
function goTime() { go = true; if (basePitch == null && tilt) basePitch = tilt.pitch; setTimeout(() => $("tilt").classList.add("fade"), 6000); }
function startRace() {
  screen = "race"; $("ui").classList.add("hidden"); $("c3d").classList.remove("hidden"); $("hud").classList.remove("hidden"); $("tilt").classList.remove("fade");
  if (!car) placeOnGrid(me.grid);
  if (!scene3d) scene3d = createScene($("c3d"), me.color); else scene3d.resize();
  const av = mySelfie || PERSON; $("hudAv").src = av; $("drvAv").src = av; $("hudName").textContent = myName; $("drvName").textContent = myName;
  $("hudAv").style.borderColor = $("drvAv").style.borderColor = me.color;
  go = state.phase === "race"; lastT = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
}
function stopRace() { cancelAnimationFrame(raf); raf = 0; $("c3d").classList.add("hidden"); $("hud").classList.add("hidden"); car = null; others.clear(); }

const MAXV = 24, MAXV_DIRT = 19, MAXV_OFF = 9, ACC = 9, BRK = 20, COAST = 2.2;
function physics(dt, inp) {
  const n = nearest(car.x, car.y, car.idx); car.idx = n.idx;
  const inDirt = n.f > DIRT[0] && n.f < DIRT[1], off = Math.abs(n.lat) > HALF_PX + 4;
  const cap = finishedLocal ? 8 : off ? MAXV_OFF : inDirt ? MAXV_DIRT : MAXV;
  let a = inp.gas * ACC - inp.brake * BRK - COAST * Math.sign(car.v) * (inp.gas ? 0 : 1);
  if (finishedLocal) a = -COAST;
  car.v += a * dt; if (!inp.gas && Math.abs(car.v) < 0.3 && !inp.brake) car.v = 0;
  if (car.v > cap) car.v = Math.max(cap, car.v - 14 * dt); if (car.v < -4) car.v = -4;
  steerS += (inp.steer - steerS) * Math.min(1, dt * 8);
  const turn = 1.9 * steerS * Math.min(1, Math.abs(car.v) / 7 + 0.15) * Math.sign(car.v || 1) * (inDirt ? 0.9 : 1);
  car.h += turn * dt;
  car.x += (Math.cos(car.h) * car.v * dt) / S; car.y += (Math.sin(car.h) * car.v * dt) / S;
  const n2 = nearest(car.x, car.y, car.idx); car.idx = n2.idx;
  if (Math.abs(n2.lat) > SHOULDER_PX) { // quarry wall: slide back onto the verge
    const push = Math.abs(n2.lat) - SHOULDER_PX, nx = Math.sin(n2.h), ny = -Math.cos(n2.h), s = Math.sign(n2.lat);
    car.x -= nx * s * push; car.y -= ny * s * push; car.v *= 0.6;
  }
  if (car.f > 0.8 && n2.f < 0.2) car.lap++; else if (car.f < 0.2 && n2.f > 0.8) car.lap--;
  car.f = n2.f; car.p = car.lap + car.f;
  if (!finishedLocal && car.p >= LAPS) { finishedLocal = true; banner("Finished! Checkered flag", 4000); }
  let dh = car.h - n2.h; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
  return { wrong: Math.abs(dh) > 2.1 && car.v > 2 };
}
function banner(t, ms) { const b = $("banner"); b.textContent = t; b.classList.remove("hidden"); clearTimeout(bannerT); bannerT = setTimeout(() => b.classList.add("hidden"), ms); }
function onMoment(m) { if (screen !== "race") return; const p = roster.get(m.id); if (!p) return;
  if (m.kind === "lead") banner(m.id === pid ? "You took the lead!" : `${p.name} takes the lead`, 2500);
  else if (m.kind === "finish" && m.place === 1 && m.id !== pid) banner(`${p.name} wins! Bring it home`, 3000); }

const mini = $("mini").getContext("2d");
function drawMini() {
  const W = 296, H = 164, k = Math.min(W / 1300, H / 760), ox = (W - 1300 * k) / 2 - 110 * k, oy = (H - 760 * k) / 2 - 80 * k;
  mini.clearRect(0, 0, W, H); mini.fillStyle = "#0e1a14"; mini.fillRect(0, 0, W, H);
  mini.lineJoin = "round"; mini.lineWidth = 14; mini.strokeStyle = "#3a3a3e"; mini.beginPath(); PTS.forEach(([x, y], i) => (i ? mini.lineTo(ox + x * k, oy + y * k) : mini.moveTo(ox + x * k, oy + y * k))); mini.closePath(); mini.stroke();
  for (const c of state.cars) { if (c[0] === pid) continue; const p = roster.get(c[0]); mini.fillStyle = p ? p.color : "#ccc"; mini.beginPath(); mini.arc(ox + c[1] * k, oy + c[2] * k, 4, 0, 7); mini.fill(); }
  if (car) { mini.fillStyle = me.color; mini.strokeStyle = "#f0a92c"; mini.lineWidth = 2.5; mini.beginPath(); mini.arc(ox + car.x * k, oy + car.y * k, 6.5, 0, 7); mini.fill(); mini.stroke(); }
}
let miniAt = 0;
function loop(t) {
  raf = requestAnimationFrame(loop);
  const dtAll = Math.min(0.25, (t - lastT) / 1000), dt = Math.min(0.05, dtAll); lastT = t;
  const inp = readInput();
  const racing = go && state.phase === "race";
  let r = { wrong: false }; if (racing) for (let left = dtAll; left > 1e-4; left -= 0.05) r = physics(Math.min(0.05, left), inp); // fixed steps, so slow phones drive at the same speed
  if (!racing && basePitch == null && tilt) basePitch = tilt.pitch;
  if (!racing && tilt && state.phase === "countdown") basePitch = basePitch * 0.9 + tilt.pitch * 0.1; // settle on how the phone is held at the lights
  // HUD
  const c = myCar(), rank = c ? c[5] : (me.grid || 0) + 1, lap = Math.min(LAPS, Math.max(1, Math.floor(car.p) + 1));
  $("hudPill").textContent = finishedLocal ? `P${rank} · Finished` : `P${rank} of ${state.cars.length || 1} · Lap ${lap}/${LAPS}`;
  $("spd").textContent = Math.round(Math.abs(car.v) * 3.6);
  $("tGas").classList.toggle("on", inp.gas > 0.1); $("tBrk").classList.toggle("on", inp.brake > 0.1); $("tL").classList.toggle("on", inp.steer < -0.1); $("tR").classList.toggle("on", inp.steer > 0.1);
  $("turn").classList.toggle("hidden", !(innerHeight > innerWidth));
  if (state.phase === "countdown") { const s = Math.ceil((state.ends - now()) / 1000); $("big").innerHTML = `${s > 0 ? s : "GO!"}<small>Hold the phone like a wheel. Tilt forward to go</small>`; }
  else if (racing && now() - state.start < 1200) $("big").innerHTML = "GO!";
  else $("big").innerHTML = r.wrong ? `<small style="font-size:30px;color:#f4b4aa">Wrong way. Turn around</small>` : "";
  // other karts: ease toward the latest position from the server
  const k = 1 - Math.exp(-dt * 10), list = [];
  for (const x of state.cars) { if (x[0] === pid) continue; const p = roster.get(x[0]); if (!p) continue;
    let o = others.get(x[0]); if (!o) { o = { x: x[1], y: x[2], h: x[3] }; others.set(x[0], o); }
    o.x += (x[1] - o.x) * k; o.y += (x[2] - o.y) * k; let dh = x[3] - o.h; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI; o.h += dh * k;
    list.push({ id: x[0], x: o.x, y: o.y, h: o.h, color: p.color, accent: p.accent, label: `P${x[5]} ${p.name}` }); }
  scene3d.render({ x: car.x, y: car.y, h: car.h, steer: steerS, v: car.v }, list);
  if (t - miniAt > 100) { miniAt = t; drawMini(); }
  if (t - lastSend > 100) { lastSend = t; send({ t: "pos", x: +car.x.toFixed(1), y: +car.y.toFixed(1), h: +car.h.toFixed(3), v: +car.v.toFixed(1), p: +car.p.toFixed(4) }); }
}

addEventListener("pointerup", () => { if (screen === "race" && !isFullscreen()) goFullscreen(); }, { passive: true });
setInterval(() => { if (screen === "lobby") lobbyScreen(); }, 1000);
connect(); render();
