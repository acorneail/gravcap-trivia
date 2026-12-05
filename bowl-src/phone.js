// GravCap Lanes phone: join (name + selfie, shared with the other GravCap games), lobby, the first-person 3D lane with hold-and-release
// Speed and Spin buttons and turn-to-aim, the scorecard and this player's rank, then the final results.
import { createScene } from "./scene.js";
import { previewPath, scorecard, position, popcount, ALL_PINS, FRAMES, MAX_PLAYERS, mph } from "../public/bowl/lane.js";

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const room = /^[a-z0-9-]{1,32}$/.test(q.get("room") || "") ? q.get("room") : "bar";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtClock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const ord = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const PERSON = "/kart/person.svg";
const SHOT_MS = 30e3; // shot clock: after 30 s the phone rolls for you, so 24 people can finish a game

// Name, selfie and player id are shared with the Grand Prix (same keys), so a selfie taken there follows the player here.
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
let pid = store.get("gravcap.kart.pid"); if (!/^[a-z0-9]{6,24}$/.test(pid || "")) { pid = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join(""); store.set("gravcap.kart.pid", pid); }
let myName = store.get("gravcap.player.name") || "", mySelfie = store.get("gravcap.player.selfie") || "";

let ws, retry = 500, joined = false, me = null, roster = new Map(), state = { phase: "lobby", lanes: [], ends: 0 }, off = 0, full = false;
const now = () => Date.now() + off;

// ---------- screens ----------
const top = `<div class="top"><img src="/assets/gravcap-logo.png" alt="GravCap Brewing"><div><b>GravCap <em>Lanes</em></b><span>The Alley</span></div></div>`;
let screen = "";
function show(name, html) { screen = name; $("ui").classList.remove("hidden"); $("ui").innerHTML = top + html; }
function goFullscreen() {
  const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen;
  if (req) try { const p = req.call(el, { navigationUI: "hide" }); if (p && p.catch) p.catch(() => {}); } catch {}
  try { const o = window.screen && window.screen.orientation; if (o && o.lock) o.lock("portrait").catch(() => {}); } catch {}
}
const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
function joinScreen() {
  show("join", `<div class="card"><h1>Grab a ball and <em>bowl</em></h1><p>Turn your phone left and right to aim. Hold <b>Spin</b> for a hook, then hold <b>Speed</b> and let go to roll.</p>
    <div class="selfie"><div class="face" id="face"></div><div class="btns"><button class="btn ghost small" id="snap">${mySelfie ? "Retake selfie" : "Add a selfie"}</button>${mySelfie ? '<button class="btn ghost small" id="noSnap">Remove</button>' : ""}</div></div>
    <p style="margin-top:2px;font-size:13px">${mySelfie ? "Your selfie from the other GravCap games is ready. It shows on your lane on the TV." : "Your selfie shows on your lane on the TV. It stays on this phone for other GravCap games."}</p>
    <label class="f" for="nm">Bowler name</label><input class="t" id="nm" maxlength="16" autocomplete="nickname" placeholder="e.g. Lager Lucy" value="${esc(myName)}">
    <button class="btn go" id="go">Join the game</button>
    <p class="note">Up to ${MAX_PLAYERS} bowl at once, everyone on their own lane. On iPhone, tap Allow when asked about motion so turning the phone can aim.</p></div>`);
  $("face").style.backgroundImage = `url('${mySelfie || PERSON}')`;
  $("snap").onclick = () => $("file").click();
  if ($("noSnap")) $("noSnap").onclick = () => { mySelfie = ""; store.set("gravcap.player.selfie", ""); joinScreen(); };
  $("go").onclick = async () => {
    myName = ($("nm").value || "").trim().slice(0, 16); if (!myName) { $("nm").focus(); return; }
    store.set("gravcap.player.name", myName);
    await askMotion(); // iOS needs this from a tap
    goFullscreen();   // same tap: hide the browser bars where the phone allows it
    joined = true; sendJoin(); render();
  };
}
$("file").onchange = async () => {
  const f = $("file").files[0]; $("file").value = ""; if (!f) return;
  try { mySelfie = await shrink(f); store.set("gravcap.player.selfie", mySelfie); } catch { alert("That photo couldn't be used. Try another."); }
  if (joined) sendJoin(); if (screen === "join") { const nm = $("nm").value; joinScreen(); $("nm").value = nm; } else render(true);
};
function shrink(file) { // square-crop to 192 px JPEG so it sends fast (same as the Grand Prix)
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => { const s = Math.min(img.width, img.height), c = document.createElement("canvas"); c.width = c.height = 192;
    c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 192, 192); URL.revokeObjectURL(img.src); res(c.toDataURL("image/jpeg", 0.8)); }; img.onerror = rej; img.src = URL.createObjectURL(file); });
}

const myLane = () => state.lanes.find((l) => l[0] === pid);
function render(force) {
  if (full) return show("full", `<div class="card"><h1>The lanes are <em>full</em></h1><p>${MAX_PLAYERS} bowlers are already playing. Hang tight and try again after this game.</p><button class="btn go" id="again">Try again</button></div>`), ($("again").onclick = () => { full = false; sendJoin(); });
  if (!joined) { if (screen !== "join") joinScreen(); return; }
  const ph = state.phase, inGame = me && me.inGame && (ph === "countdown" || ph === "game");
  if (inGame) { if (screen !== "game") startGame(); return; }
  if (screen === "game") stopGame();
  if (ph === "results" && myLane()) return resultsScreen();
  lobbyScreen(force);
}
function lobbyScreen(force) {
  const n = roster.size, busy = state.phase !== "lobby";
  const clock = busy ? (state.phase === "results" ? fmtClock(state.ends - now()) : "Soon") : state.ends ? fmtClock(state.ends - now()) : "--";
  const html = `<div class="card"><div class="kick">${busy ? "Game in progress" : "You're on the lanes"}</div>
    <div class="selfie"><div class="face" style="background-image:url('${mySelfie || PERSON}');border-color:${me ? me.color : "#f0a92c"}"></div><div><h1>${esc(myName)}</h1><button class="btn ghost small" id="snap" style="margin-top:8px">${mySelfie ? "Change selfie" : "Add a selfie"}</button></div></div>
    <div class="kick" style="margin-top:10px">${busy ? "You're in the next game" : "Game starts in"}</div><div class="clock" id="clk">${clock}</div>
    <div class="chip" id="chip">${n} bowler${n === 1 ? "" : "s"} · ${Math.max(0, MAX_PLAYERS - n)} lanes open</div>
    ${busy ? "" : `<button class="btn go" id="start">Everyone's here. Start now</button>`}
    <p class="note"><b>How to bowl:</b> hold the phone upright and turn it left or right to aim. Hold <b>Spin</b> for a hook (tap <b>L ⇄ R</b> to switch sides). Hold <b>Speed</b>, watch the ring and let go in the green to roll.</p>
    ${motionState === "denied" ? `<p class="note" style="color:#f4b4aa">Motion is off, so aim by sliding your finger left and right on the lane instead, or reload the page and tap Allow.</p>` : motionState === "need" ? `<button class="btn ghost" id="motion" style="margin-top:10px">Turn on turn-to-aim</button>` : ""}</div>`;
  if (screen === "lobby" && !force && !!$("start") === !busy) { $("clk").textContent = clock; $("chip").textContent = `${n} bowler${n === 1 ? "" : "s"} · ${Math.max(0, MAX_PLAYERS - n)} lanes open`; return; }
  show("lobby", html);
  $("snap").onclick = () => $("file").click();
  if ($("start")) $("start").onclick = () => send({ t: "start" });
  if ($("motion")) $("motion").onclick = async () => { await askMotion(); lobbyScreen(true); };
}
function sc10(rolls) {
  const sc = scorecard(rolls);
  return `<div class="sc10">${sc.frames.map((f, i) => `<div class="${i === 9 ? "tenth" : ""}"><em>${i + 1}</em>${f.marks.join(" ") || "&nbsp;"}<i>${f.total ?? "&nbsp;"}</i></div>`).join("")}</div>`;
}
function resultsScreen() {
  const L = myLane(), list = state.lanes.slice(0, 10);
  const html = `<div class="card" style="text-align:center"><div class="kick">Game over</div><div class="place">${L ? ord(L[2]) : "--"}</div><p>${L ? `${L[1]} pins · of ${state.lanes.length} bowler${state.lanes.length === 1 ? "" : "s"}` : ""}</p>
    ${L ? sc10(L[9]) : ""}
    <div class="list" style="text-align:left">${list.map((x) => { const p = roster.get(x[0]) || { name: "Bowler", color: "#f0a92c" }; return `<div class="r${x[0] === pid ? " me" : ""}"><span class="p" style="background:${p.color}">${x[2]}</span>${esc(p.name)}<span class="t">${x[1]}</span></div>`; }).join("")}</div>
    <p class="note">Next game in ${fmtClock(state.ends - now())}. Stay on this page to bowl again.</p></div>`;
  if (screen === "results" && $("ui").dataset.h === html) return; show("results", html); $("ui").dataset.h = html;
}

// ---------- network ----------
function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function sendJoin() { send({ t: "join", pid, name: myName, selfie: mySelfie || null }); }
function connect() {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/bowl/${encodeURIComponent(room)}`);
  ws.onopen = () => { retry = 500; $("conn").classList.add("hidden"); if (joined) sendJoin(); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === "roster") { roster.clear(); for (const p of m.players) roster.set(p.id, p); if (me) me.inGame = !!(roster.get(pid) || {}).inGame; }
    else if (m.t === "you") { const first = !me; me = m; full = false; if (scene3d && !rolling) scene3d.setPins(m.standing); if (first || !rolling) shotFrom = Math.max(now(), m.readyAt || 0); }
    else if (m.t === "full") full = true;
    else if (m.t === "state") { state = m; off = m.now - Date.now(); }
    else if (m.t === "roll") { onRoll(m); return; }
    else if (m.t === "moment") { onMoment(m); return; }
    render();
  };
  ws.onclose = (e) => { $("conn").classList.remove("hidden"); $("conn").textContent = e.code === 4000 ? "Opened on another screen" : "Reconnecting…"; if (e.code !== 4000) { setTimeout(connect, retry); retry = Math.min(8000, retry * 2); } };
}

// ---------- turn-to-aim (deviceorientation, same maths as the Grand Prix steering) ----------
let motionState = "unknown", tilt = null, lastOri = 0;
async function askMotion() {
  try {
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") { const r = await DeviceOrientationEvent.requestPermission(); motionState = r === "granted" ? "granted" : "denied"; }
    else motionState = "granted";
  } catch { motionState = "need"; }
}
if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") motionState = "need";
addEventListener("deviceorientation", (e) => {
  if (e.beta == null || e.gamma == null) return;
  const b = (e.beta * Math.PI) / 180, gm = (e.gamma * Math.PI) / 180;
  const ux = -Math.cos(b) * Math.sin(gm), uy = Math.sin(b);
  const so = window.screen && window.screen.orientation, ang = ((so && typeof so.angle === "number" ? so.angle : typeof window.orientation === "number" ? window.orientation : 0) * Math.PI) / 180;
  const sx = ux * Math.cos(ang) - uy * Math.sin(ang);
  tilt = { turn: -sx }; lastOri = performance.now(); if (motionState === "need") motionState = "granted";
});
const keys = {}; addEventListener("keydown", (e) => { if (e.repeat) return; keys[e.key] = true; if (screen === "game") { if (e.key === " ") holdStart("speed"); if (e.key === "s") holdStart("spin"); } });
addEventListener("keyup", (e) => { keys[e.key] = false; if (screen === "game") { if (e.key === " ") holdEnd("speed"); if (e.key === "s") holdEnd("spin"); } });
let dragAim = 0, dragX = null, aim = 0;
addEventListener("touchstart", (e) => { if (screen === "game" && !e.target.closest(".controls")) dragX = e.touches[0].clientX; }, { passive: true });
addEventListener("touchmove", (e) => { if (dragX == null) return; const x = e.touches[0].clientX; dragAim = Math.max(-1, Math.min(1, dragAim + (x - dragX) / 140)); dragX = x; lastDrag = performance.now(); }, { passive: true });
addEventListener("touchend", () => { dragX = null; }, { passive: true });
let lastDrag = 0;
function readAim(dt) {
  const hasTilt = tilt && performance.now() - lastOri < 1000 && performance.now() - lastDrag > 4000;
  let target = hasTilt ? Math.max(-1, Math.min(1, tilt.turn / 0.42)) : dragAim;
  if (hasTilt && Math.abs(target) < 0.03) target = 0;
  if (keys.ArrowLeft) dragAim = Math.max(-1, dragAim - dt * 0.6); if (keys.ArrowRight) dragAim = Math.min(1, dragAim + dt * 0.6);
  if (!hasTilt) target = dragAim;
  aim += (target - aim) * Math.min(1, dt * 9);
  return hasTilt;
}

// ---------- hold-and-release buttons ----------
// Speed: the ring sweeps up and down while held (green band = the sweet spot); let go to roll at that speed.
// Spin: the ring fills while held (more hook the longer you hold); a quick tap goes back to straight. L ⇄ R picks the hook side.
let speedHold = null, spinHold = null, spinAmt = 0, spinDir = -1, speedVal = 0;
const SPEED_SWEEP = 1500, SPIN_FILL = 1100;
const sweep = (ms) => { const ph = (ms % (SPEED_SWEEP * 2)) / SPEED_SWEEP; return ph <= 1 ? ph : 2 - ph; };
function holdStart(which) {
  if (which === "speed") { if (!canRoll()) return; speedHold = performance.now(); $("bSpeed").classList.add("down"); }
  else { if (rolling) return; spinHold = performance.now(); $("bSpin").classList.add("down"); }
}
function holdEnd(which) {
  if (which === "speed") { if (speedHold == null) return; speedVal = sweep(performance.now() - speedHold); speedHold = null; $("bSpeed").classList.remove("down"); throwBall(speedVal); }
  else { if (spinHold == null) return; const held = performance.now() - spinHold; spinHold = null; $("bSpin").classList.remove("down"); spinAmt = held < 180 ? 0 : Math.min(1, held / SPIN_FILL); }
}
for (const [id, which] of [["bSpeed", "speed"], ["bSpin", "spin"]]) {
  const el = $(id);
  el.addEventListener("pointerdown", (e) => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch {} holdStart(which); });
  el.addEventListener("pointerup", (e) => { e.preventDefault(); holdEnd(which); });
  el.addEventListener("pointercancel", () => holdEnd(which));
  el.addEventListener("contextmenu", (e) => e.preventDefault());
}
$("dir").addEventListener("pointerdown", (e) => e.stopPropagation());
$("dir").onclick = (e) => { e.stopPropagation(); spinDir = -spinDir; };
const spinValue = () => spinDir * spinAmt;
const spinLabel = (a) => (a < 0.05 ? "Straight" : `Hook ${spinDir < 0 ? "L" : "R"} · ${Math.round(a * 100)}`);

// ---------- game ----------
let scene3d = null, raf = 0, lastT = 0, rolling = null, shotFrom = 0, bannerT = null, bigT = null, aimAt = 0;
function canRoll() { return screen === "game" && state.phase === "game" && me && me.inGame && !position(me.rolls || []).done && !rolling && now() >= (me.readyAt || 0) - 100; }
function startGame() {
  screen = "game"; $("ui").classList.add("hidden"); $("c3d").classList.remove("hidden"); $("hud").classList.remove("hidden");
  document.documentElement.style.setProperty("--me", me.color);
  if (!scene3d) scene3d = createScene($("c3d"), me.color); else scene3d.resize();
  scene3d.setPins(me.standing ?? ALL_PINS);
  $("hFace").style.backgroundImage = `url('${mySelfie || PERSON}')`; $("hName").textContent = myName;
  shotFrom = Math.max(now(), me.readyAt || 0); lastT = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
}
function stopGame() { cancelAnimationFrame(raf); raf = 0; $("c3d").classList.add("hidden"); $("hud").classList.add("hidden"); rolling = null; if (scene3d) scene3d.endRoll(); }
addEventListener("resize", () => { if (scene3d) scene3d.resize(); });

function throwBall(speed) {
  if (!canRoll()) return;
  rolling = { n: (me.rolls || []).length, sent: performance.now(), msg: null };
  send({ t: "roll", n: rolling.n, aim: +aim.toFixed(3), speed: +speed.toFixed(3), spin: +spinValue().toFixed(3) });
  $("tSpeed").textContent = `${mph(speed)} mph`;
}
function onRoll(m) {
  if (m.id !== pid) return;
  if (!rolling) rolling = { n: m.n, sent: performance.now(), msg: null }; // the server rolled for a phone that went quiet
  rolling.msg = m; rolling.t0 = performance.now();
  scene3d && scene3d.startRoll(m, 0);
  const hitAt = m.pins.length ? Math.min(...m.pins.map((x) => x.k)) * 50 : m.dur - 400;
  clearTimeout(bigT); bigT = setTimeout(() => showResult(m), Math.max(400, hitAt + 350));
}
function showResult(m) {
  const b = $("big"); let txt, cls = "";
  if (m.strike) txt = m.streak >= 3 ? (m.streak === 3 ? "TURKEY!" : `${m.streak} STRIKES!`) : m.streak === 2 ? "DOUBLE!" : "STRIKE!";
  else if (m.spare) { txt = "SPARE!"; cls = "spare"; }
  else if (m.gutter && !m.count) { txt = "Gutter ball"; cls = "meh"; }
  else { txt = `${m.count} pin${m.count === 1 ? "" : "s"}`; cls = "meh"; }
  const sub = m.gained ? `+${m.gained} · ${m.total} total` : `${m.total} total`;
  b.className = `big ${cls}`; b.innerHTML = `${txt}<small>${sub}</small>`; b.classList.remove("hidden");
  setTimeout(() => b.classList.add("hidden"), 1900);
}
function banner(t, ms) { const b = $("banner"); b.textContent = t; b.classList.remove("hidden"); clearTimeout(bannerT); bannerT = setTimeout(() => b.classList.add("hidden"), ms); }
function onMoment(m) {
  if (screen !== "game") return; const p = roster.get(m.id); if (!p) return;
  if (m.kind === "lead") banner(m.id === pid ? "You took the lead!" : `${p.name} takes the lead with ${m.total}`, 2600);
}

function frameBoxes(rolls) {
  const sc = scorecard(rolls), pos = position(rolls);
  return sc.frames.map((f, i) => `<div class="box${i === 9 ? " tenth" : ""}${i === pos.frame && !pos.done ? " on" : ""}"><em>${i + 1}</em><b>${f.marks.join("") || "&nbsp;"}</b><i>${f.total ?? ""}</i></div>`).join("");
}
let framesKey = "", lastPreview = "";
function loop(t) {
  raf = requestAnimationFrame(loop);
  const dt = Math.min(0.1, (t - lastT) / 1000); lastT = t;
  const hasTilt = readAim(dt), L = myLane(), rolls = L ? L[9] : me.rolls || [], pos = position(rolls);
  // the roll finished: reset the pins to what's left (or a fresh rack) and get ready for the next ball
  if (rolling) {
    if (rolling.msg && t - rolling.t0 > rolling.msg.dur + 1300) { rolling = null; scene3d.endRoll(); scene3d.setPins(me.standing); shotFrom = Math.max(now(), me.readyAt || 0); speedVal = 0; }
    else if (!rolling.msg && t - rolling.sent > 3500) { rolling = null; banner("That roll didn't go through. Roll again", 2500); send({ t: "join", pid, name: myName, selfie: mySelfie || null }); }
  }
  // HUD
  const total = L ? L[1] : 0, done = position(me.rolls || []).done;
  $("hScore").textContent = total;
  $("hFr").textContent = done ? "Game complete" : state.phase === "countdown" ? "Frame 1 · get ready" : `Frame ${pos.frame + 1} · ${["1st", "2nd", "3rd"][pos.ball] || "3rd"} ball`;
  const fk = JSON.stringify(rolls); if (fk !== framesKey) { framesKey = fk; $("frames").innerHTML = frameBoxes(rolls); }
  const n = state.lanes.length, lead = state.lanes[0], leadP = lead && roster.get(lead[0]);
  let rk = "Your selfie follows you to every GravCap game";
  if (L && state.phase === "game" && n > 1) rk = L[2] === 1 && total > 0 ? `<b>You're in the lead!</b>&nbsp;· ${ord(L[2])} of ${n}` : `You're <b>${ord(L[2])}</b> of ${n}${leadP && lead[0] !== pid ? ` · Leader <b>${esc(leadP.name)}</b> ${lead[1]}` : ""}`;
  else if (L && state.phase === "game") rk = `You're bowling solo · <b>${total}</b> pins`;
  if ($("rank").dataset.v !== rk) { $("rank").dataset.v = rk; $("rank").innerHTML = rk; }
  // controls
  const ready = canRoll();
  $("bSpeed").classList.toggle("off", !ready && speedHold == null); $("bSpin").classList.toggle("off", !!rolling || !!done);
  const sv = speedHold != null ? sweep(t - speedHold) : speedVal;
  $("mSpeed").style.strokeDashoffset = String(427.3 * (1 - sv));
  if (speedHold != null) $("tSpeed").textContent = String(Math.round(sv * 100)); else if (!rolling) $("tSpeed").textContent = done ? "Done" : state.phase === "countdown" ? "Wait" : ready ? "Hold" : "Wait";
  const sp = spinHold != null ? Math.min(1, (t - spinHold) / SPIN_FILL) : spinAmt;
  $("mSpin").style.strokeDashoffset = String(427.3 * (1 - sp)); $("tSpin").textContent = spinLabel(sp);
  $("dir").textContent = spinDir < 0 ? "Hook L ⇄" : "⇄ Hook R";
  // aim hint + shot clock
  const left = SHOT_MS - (now() - shotFrom);
  $("aimTxt").innerHTML = done ? "Nice game! Waiting for the others" : state.phase === "countdown" ? `First ball in <b>${Math.max(0, Math.ceil((state.ends - now()) / 1000))}</b>` : hasTilt ? "Turn the phone <b>left or right</b> to aim" : "Slide your finger <b>left or right</b> to aim";
  $("aimDot").style.left = `${50 + aim * 50}%`;
  $("shot").textContent = ready && left < 10e3 ? `Auto-roll ${Math.max(0, Math.ceil(left / 1000))}` : "";
  if (ready && left <= 0 && speedHold == null) throwBall(0.55);
  // 3D
  if (!rolling) {
    const sp2 = spinHold != null ? spinDir * Math.min(1, (t - spinHold) / SPIN_FILL) : spinValue();
    const key = `${aim.toFixed(3)}|${sp2.toFixed(2)}|${(speedHold != null ? sv : 0.6).toFixed(2)}`;
    if (key !== lastPreview && t - aimAt > 40) { lastPreview = key; aimAt = t; scene3d.setAim(previewPath({ aim, speed: speedHold != null ? sv : 0.6, spin: sp2 }).pts, !done && state.phase === "game"); }
    scene3d.setIdle(0);
  } else scene3d.setAim([], false);
  scene3d.render();
}

addEventListener("pointerup", () => { if (screen === "game" && !isFullscreen()) goFullscreen(); }, { passive: true });
setInterval(() => { if (screen === "lobby") lobbyScreen(); else if (screen === "results") resultsScreen(); }, 1000);
connect(); render();
