// GravCap 8-Ball phone: join (name + selfie shared with the other GravCap games), the table lobby, then the 3D table where the phone is the
// cue: drag to aim, pull back on the pad to set power, let go to shoot. Drag the cue ball to place it when you have ball in hand.
import { createScene } from "./scene.js";
import { L, W, R, HEAD_X, POCKETS, POCKET_NAMES, MAX_PLAYERS, aimLine, legalCueSpot, nearestFreeSpot, ballsAt, groupOf } from "../public/felt/physics.js";

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const room = /^[a-z0-9-]{1,32}$/.test(q.get("room") || "") ? q.get("room") : "bar";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtClock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const ord = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const PERSON = "/kart/person.svg";
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
// same keys as the Grand Prix, Lanes and Saloon, so a selfie taken in any GravCap game follows the player here
let pid = store.get("gravcap.kart.pid"); if (!/^[a-z0-9]{6,24}$/.test(pid || "")) { pid = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join(""); store.set("gravcap.kart.pid", pid); }
let myName = store.get("gravcap.player.name") || "", mySelfie = store.get("gravcap.player.selfie") || "";

let ws, retry = 500, joined = false, me = null, roster = new Map(), state = { phase: "lobby", tables: [], board: [], ends: 0, shotClock: 30e3 }, off = 0, full = false;
const now = () => Date.now() + off;
const top = `<div class="top"><img src="/assets/gravcap-logo.png" alt="GravCap Brewing"><div><b>GravCap <em>8-Ball</em></b><span>The Felt</span></div></div>`;
let screen = "";
function show(name, html) { screen = name; $("ui").classList.remove("hidden"); $("ui").innerHTML = top + html; }
function goFullscreen() { const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen; if (req) try { const p = req.call(el, { navigationUI: "hide" }); if (p && p.catch) p.catch(() => {}); } catch {} }
const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
const myTable = () => (me && me.table ? state.tables[me.table - 1] : null);
const pl = (id) => roster.get(id) || null;
const faceStyle = (p) => `background-image:url('${p && p.sv ? `/api/felt/${encodeURIComponent(room)}/selfie/${p.id}?v=${p.sv}` : p && p.id === pid && mySelfie ? mySelfie : PERSON}');border-color:${p ? p.color : "#f0a92c"}`;

function joinScreen() {
  show("join", `<div class="card"><h1>Take a seat at <em>The Felt</em></h1><p>Two to a table, one rack of 8-ball. Drag to aim, pull back to set power, let go to shoot. Your phone is the cue.</p>
    <div class="selfie"><div class="face" id="face"></div><div class="btns"><button class="btn ghost small" id="snap">${mySelfie ? "Retake selfie" : "Add a selfie"}</button>${mySelfie ? '<button class="btn ghost small" id="noSnap">Remove</button>' : ""}</div></div>
    <p style="margin-top:2px;font-size:13px">${mySelfie ? "Your selfie from the other GravCap games is ready. It shows at your table on the TV." : "Your selfie shows at your table on the TV. It stays on this phone for other GravCap games."}</p>
    <label class="f" for="nm">Your name</label><input class="t" id="nm" maxlength="16" autocomplete="nickname" placeholder="e.g. Lager Lucy" value="${esc(myName)}">
    <button class="btn go" id="go">Join the game</button>
    <p class="note">Free play only. Up to ${MAX_PLAYERS} players, two to a table. Most points across all tables wins.</p></div>`);
  $("face").style.backgroundImage = `url('${mySelfie || PERSON}')`;
  $("snap").onclick = () => $("file").click();
  if ($("noSnap")) $("noSnap").onclick = () => { mySelfie = ""; store.set("gravcap.player.selfie", ""); joinScreen(); };
  $("go").onclick = () => { myName = ($("nm").value || "").trim().slice(0, 16); if (!myName) { $("nm").focus(); return; } store.set("gravcap.player.name", myName); goFullscreen(); joined = true; sendJoin(); render(); };
}
$("file").onchange = async () => {
  const f = $("file").files[0]; $("file").value = ""; if (!f) return;
  try { mySelfie = await shrink(f); store.set("gravcap.player.selfie", mySelfie); } catch { alert("That photo couldn't be used. Try another."); }
  if (joined) sendJoin(); if (screen === "join") { const nm = $("nm").value; joinScreen(); $("nm").value = nm; } else render(true);
};
function shrink(file) { return new Promise((res, rej) => { const img = new Image(); img.onload = () => { const s = Math.min(img.width, img.height), c = document.createElement("canvas"); c.width = c.height = 192; c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 192, 192); URL.revokeObjectURL(img.src); res(c.toDataURL("image/jpeg", 0.8)); }; img.onerror = rej; img.src = URL.createObjectURL(file); }); }

function render(force) {
  if (full) return show("full", `<div class="card"><h1>The tables are <em>full</em></h1><p>${MAX_PLAYERS} players are already seated. Try again after this game.</p><button class="btn go" id="again">Try again</button></div>`), ($("again").onclick = () => { full = false; sendJoin(); });
  if (!joined) { if (screen !== "join") joinScreen(); return; }
  const t = myTable(), ph = state.phase;
  if (ph === "game" && t && t.ph === "play") { if (screen !== "game") startGame(); return; }
  if (screen === "game") stopGame();
  if (ph === "results") return resultsScreen();
  if (ph === "game" && t && t.ph === "done") return doneScreen();
  lobbyScreen(force);
}
function lobbyScreen(force) {
  const t = myTable(), ph = state.phase, n = state.board.length;
  const opp = t ? pl(t.seats[1 - me.seat]) : null, me2 = pl(pid);
  const busy = ph === "game" || ph === "countdown";
  const clock = ph === "countdown" ? `${Math.max(0, Math.ceil((state.ends - now()) / 1000))}` : busy ? "Soon" : state.ends && n >= 2 ? fmtClock(state.ends - now()) : "--";
  const title = !t ? (ph === "game" ? "Game in progress" : "Getting you a seat") : `You're at Table ${t.id}`;
  const html = `<div class="card"><div class="kick">${title}</div>
    <div class="seats"><div class="seat"><div class="face" style="${faceStyle(me2 || { id: pid, color: me ? me.color : "#f0a92c" })}"></div><b>${esc(myName)}</b><em>You</em></div>
      <div class="vs">VS</div>
      <div class="seat"><div class="face" style="${opp ? faceStyle(opp) : "border-color:rgba(205,200,185,.35)"}"></div><b>${opp ? esc(opp.name) : "Waiting…"}</b><em>${opp ? "Opponent" : "for a partner"}</em></div></div>
    <div class="kick" style="margin-top:6px">${ph === "countdown" ? "First break in" : busy ? "You're in the next game" : "Game starts in"}</div><div class="clock" id="clk">${clock}</div>
    <div class="chip" id="chip">${n} player${n === 1 ? "" : "s"} · ${Math.max(0, MAX_PLAYERS - n)} seats open</div>
    ${ph === "lobby" && n >= 2 ? `<button class="btn go" id="start">Everyone's here. Start now</button>` : ""}
    <p class="note"><b>One rack, most points wins.</b> Solids vs stripes, 8-ball last, and call its pocket. Foul and your opponent gets ball in hand. 30 seconds a shot. Points for good shots, bank shots, quick shots and runs.</p>
    <button class="btn ghost small" id="snap" style="margin-top:8px">${mySelfie ? "Change selfie" : "Add a selfie"}</button></div>`;
  if (screen === "lobby" && !force && !!$("start") === (ph === "lobby" && n >= 2) && $("ui").dataset.o === (opp ? opp.id : "")) { $("clk").textContent = clock; $("chip").textContent = `${n} player${n === 1 ? "" : "s"} · ${Math.max(0, MAX_PLAYERS - n)} seats open`; return; }
  show("lobby", html); $("ui").dataset.o = opp ? opp.id : "";
  $("snap").onclick = () => $("file").click(); if ($("start")) $("start").onclick = () => send({ t: "start" });
}
function doneScreen() {
  const t = myTable(), won = t.win === me.seat, b = state.board.find((x) => x[0] === pid), left = state.tables.filter((x) => x.ph === "play").length;
  const html = `<div class="card" style="text-align:center"><div class="kick">${t.win == null ? "Time called" : won ? "You won the rack" : "Rack over"}</div><div class="place">${b ? ord(b[5]) : "--"}</div><p>${b ? `${b[1]} points · ${b[2]} balls potted` : ""}</p><p class="note">${esc(t.why || "")}. ${left} table${left === 1 ? "" : "s"} still playing. Stay on this page, the winner is whoever has the most points when every rack is done.</p></div>`;
  if (screen === "done" && $("ui").dataset.h === html) return; show("done", html); $("ui").dataset.h = html;
}
function resultsScreen() {
  const b = state.board.find((x) => x[0] === pid), list = state.board.slice(0, 10);
  const html = `<div class="card" style="text-align:center"><div class="kick">Game over</div><div class="place">${b ? ord(b[5]) : "--"}</div><p>${b ? `${b[1]} points · of ${state.board.length} player${state.board.length === 1 ? "" : "s"}` : ""}</p>
    <div class="list" style="text-align:left">${list.map((x) => { const p = pl(x[0]) || { name: "Player", color: "#f0a92c" }; return `<div class="r${x[0] === pid ? " me" : ""}"><span class="p" style="background:${p.color}">${x[5]}</span>${esc(p.name)}<span class="t">${x[1]}</span></div>`; }).join("")}</div>
    <p class="note">Next game in ${fmtClock(state.ends - now())}. Stay on this page to play again.</p></div>`;
  if (screen === "results" && $("ui").dataset.h === html) return; show("results", html); $("ui").dataset.h = html;
}

// ---------- network ----------
function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function sendJoin() { send({ t: "join", pid, name: myName, selfie: mySelfie || null }); }
let anim = null, bannerT = null, bigT = null;
function connect() {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/felt/${encodeURIComponent(room)}`);
  ws.onopen = () => { retry = 500; $("conn").classList.add("hidden"); if (joined) sendJoin(); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === "roster") { roster.clear(); for (const p of m.players) roster.set(p.id, p); }
    else if (m.t === "you") { me = m; full = false; }
    else if (m.t === "full") full = true;
    else if (m.t === "state") { state = m; off = m.now - Date.now(); }
    else if (m.t === "shot") { onShot(m); }
    render();
  };
  ws.onclose = (e) => { $("conn").classList.remove("hidden"); $("conn").textContent = e.code === 4000 ? "Opened on another screen" : "Reconnecting…"; if (e.code !== 4000) { setTimeout(connect, retry); retry = Math.min(8000, retry * 2); } };
}

// ---------- the 3D table ----------
let scene3d = null, raf = 0, angle = 0, pull = 0, sx = 0, sy = 0, call = -1, lastShots = -1, sentFor = -1, cuePlace = null, pulling = null, aimDrag = null, placeDrag = false, shooting = 0;
const keys = {};
function startGame() {
  screen = "game"; $("ui").classList.add("hidden"); $("c3d").classList.remove("hidden"); $("hud").classList.remove("hidden");
  if (!scene3d) { scene3d = createScene($("c3d")); addEventListener("resize", () => scene3d.resize()); }
  scene3d.resize(); lastShots = -1; cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); window.__feltPhone = api;
}
function stopGame() { $("c3d").classList.add("hidden"); $("hud").classList.add("hidden"); cancelAnimationFrame(raf); screen = ""; }
const restBalls = (t) => t.balls.map(([n, x, y]) => ({ n, x: x / 1000, y: y / 1000, on: true }));
const cueOf = (t) => { const c = t.balls.find((b) => b[0] === 0); return c ? [c[1] / 1000, c[2] / 1000] : [HEAD_X, W / 2]; };
function onShot(m) {
  const t = myTable(); if (!t || m.table !== t.id) return;
  anim = m; pull = 0; sx = sy = 0; cuePlace = null; shooting = performance.now();
  clearTimeout(bannerT); const b = $("banner"); b.textContent = m.text; b.className = "banner" + (m.foul ? " foul" : ""); bannerT = setTimeout(() => b.classList.add("hidden"), 3800);
  if (m.gained > 0 || (m.big && m.big.kind)) { const big = $("big"); const lbl = m.big ? { bank: "BANK SHOT!", "8-ball": "THE 8-BALL!", streak: "ON A RUN!", pot: "NICE SHOT!" }[m.big.kind] : "NICE!"; big.innerHTML = `${lbl}<small>${m.id === pid ? `+${m.gained} points` : `${esc((pl(m.id) || {}).name || "")} +${m.gained}`}${m.speed ? ` · quick shot +${m.speed}` : ""}</small>`; big.className = "big"; clearTimeout(bigT); bigT = setTimeout(() => big.classList.add("hidden"), 2600); }
}
const myTurn = (t) => t && t.ph === "play" && t.turn === me.seat && now() >= t.ready - 100 && !(anim && now() < anim.at + anim.dur * 1000 + 100);
function nearestEightPocket(t) { const e = t.balls.find((b) => b[0] === 8); if (!e) return 0; let bi = 0, bd = 9; POCKETS.forEach((p, i) => { const d = Math.hypot(p[0] - e[1] / 1000, p[1] - e[2] / 1000); if (d < bd) { bd = d; bi = i; } }); return bi; }
function tick(ts) {
  raf = requestAnimationFrame(tick);
  const t = myTable(); if (!t || !scene3d) return;
  const mine = t.ph === "play" && t.turn === me.seat, ready = myTurn(t), opp = pl(t.seats[1 - me.seat]), turnP = pl(t.seats[t.turn]);
  const animating = anim && now() < anim.at + anim.dur * 1000 + 150;
  if (t.shots !== lastShots) { lastShots = t.shots; if (!animating) pickAim(t); }
  if (!animating && anim) { anim = null; pickAim(t); }
  const dt = 1 / 60;
  if (ready) { if (keys.ArrowLeft) angle -= dt * 0.7; if (keys.ArrowRight) angle += dt * 0.7; if (keys.ArrowDown && pulling == null) pull = Math.max(0, pull - dt); }
  // balls: playing shot, or resting
  const cue = cuePlace || cueOf(t);
  if (animating) scene3d.setBalls(ballsAt(anim.from, anim.paths, anim.pots, Math.max(0, (now() - anim.at) / 1000)));
  else scene3d.setBalls(restBalls(t), cuePlace);
  const bih = ready && !!t.bih, balls = restBalls(t).map((b) => (b.n === 0 && cuePlace ? { ...b, x: cuePlace[0], y: cuePlace[1] } : b));
  const line = ready ? aimLine(balls, angle) : null;
  const eightOn = ready && t.groups[me.seat] && t.left[me.seat] === 0;
  if (eightOn && call < 0) call = nearestEightPocket(t); if (!eightOn) call = -1;
  scene3d.setCall(eightOn ? call : -1);
  scene3d.setAim(ready, angle, line, pull, cue, bih);
  if (ready && t.bih) scene3d.setView("over", 0, cue); else if (ready) scene3d.setView("shoot", angle, cue); else scene3d.setView("over", 0, cue);
  scene3d.render();
  // HUD
  const bd = state.board.find((x) => x[0] === pid), p0 = pl(pid);
  $("hFace").style.cssText = faceStyle(p0 || { id: pid, color: me.color }); $("hName").textContent = myName || "You";
  $("hScore").textContent = bd ? bd[1] : 0; $("hFr").textContent = `Table ${t.id} · vs ${opp ? opp.name : "…"}`;
  const g = t.groups[me.seat]; $("hChip").textContent = g ? `${g === "solids" ? "Solids" : "Stripes"} · ${t.left[me.seat] === 0 ? "on the 8" : t.left[me.seat] + " left"}` : "Open table";
  $("rank").textContent = bd ? `${ord(bd[5])} of ${state.board.length} on points · best run ${bd[3]}` : "Your selfie follows you to every GravCap game";
  const left = (t.clock || 0) - now();
  $("clk").textContent = mine && ready ? fmtClock(left) : ""; $("clk").classList.toggle("low", mine && ready && left < 8e3);
  $("hint").textContent = animating ? "Balls rolling…" : !mine ? `${turnP ? turnP.name : "Opponent"} is shooting` : !ready ? "Get ready…" : t.bih === "break" ? "Break: drag the cue ball to place it, then pull back to break" : t.bih ? "Ball in hand: drag the cue ball to place it anywhere" : "Drag to aim · pull back on the pad to shoot";
  $("controls").classList.toggle("off", !ready); $("pocks").classList.toggle("hidden", !eightOn);
  if (eightOn) for (const b of $("pocks").querySelectorAll("button")) b.classList.toggle("on", +b.dataset.i === call);
  $("pbar").style.height = `${Math.round(pull * 100)}%`; $("ptxt").textContent = pull > 0.02 ? `${Math.round(pull * 100)}%` : "Pull back";
  $("edot").style.left = `${50 + sx * 38}%`; $("edot").style.top = `${50 - sy * 38}%`;
  window.__pullState = { angle, pull, sx, sy, ready, call, bih: t.bih };
}
function pickAim(t) { // start each turn aimed at the nearest ball that is yours to hit
  const c = cueOf(t), g = t.groups[me ? me.seat : 0], on8 = g && t.left[me.seat] === 0;
  let best = null, bd = 9;
  for (const [n, x, y] of t.balls) { if (n === 0) continue; const gr = groupOf(n); if (g && (on8 ? n !== 8 : gr !== g)) continue; if (!g && n === 8) continue; const d = Math.hypot(x / 1000 - c[0], y / 1000 - c[1]); if (d < bd) { bd = d; best = [x / 1000, y / 1000]; } }
  if (best) angle = Math.atan2(best[1] - c[1], best[0] - c[0]); cuePlace = null; pull = 0; sentFor = -1; call = -1;
}
function shoot() {
  const t = myTable(); if (!myTurn(t) || sentFor === t.shots) return;
  const pw = pull; if (pw < 0.08) { pull = 0; return; }
  sentFor = t.shots; send({ t: "shot", n: t.shots, angle, power: Math.min(1, pw), sx, sy, call: call >= 0 ? call : undefined });
  scene3d.setAim(true, angle, null, 0, cuePlace || cueOf(t), false);
}
const api = { cueScreen() { const t = myTable(); const c = cuePlace || cueOf(t); return scene3d.project(c[0], c[1]); }, get angle() { return angle; }, set angle(v) { angle = v; }, set call(v) { call = v; }, get state() { return state; }, get me() { return me; }, get pull() { return pull; } };

// gestures: drag the table to aim (or drag the cue ball when you have ball in hand), pull back on the pad to shoot, tap the cue ball for english
function placeAt(t, cx, cy) {
  const p = scene3d.unproject(cx, cy); if (!p) return false;
  cuePlace = nearestFreeSpot(restBalls(t).map((b) => ({ ...b, on: true })), p[0], p[1], t.bih === "break");
  return true;
}
addEventListener("pointerdown", (e) => {
  if (screen !== "game" || e.target.closest("#controls, #pocks, #hud button")) return;
  const t = myTable(); if (!myTurn(t)) return;
  // ball in hand: grab the cue ball (or very close to it) to place it; drag anywhere else to aim. The ball snaps to the nearest legal spot so it can't get stuck against others.
  if (t.bih) {
    const c = cuePlace || cueOf(t), s = scene3d.project(c[0], c[1]);
    if (Math.hypot(e.clientX - s[0], e.clientY - s[1]) < 110 && placeAt(t, e.clientX, e.clientY)) { placeDrag = true; return; }
  }
  aimDrag = { x: e.clientX };
});
addEventListener("pointermove", (e) => {
  if (placeDrag) { const t = myTable(); if (t) placeAt(t, e.clientX, e.clientY); }
  else if (aimDrag) { angle += (e.clientX - aimDrag.x) * 0.0042; aimDrag.x = e.clientX; }
  if (pulling) { pull = Math.max(0, Math.min(1, (e.clientY - pulling.y) / 150)); }
  if (eng) { const r = $("eball").getBoundingClientRect(), dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2), dy = -(e.clientY - (r.top + r.height / 2)) / (r.height / 2), m = Math.hypot(dx, dy) || 1, k = Math.min(1, 1 / m); sx = dx * k; sy = dy * k; }
});
addEventListener("pointerup", () => {
  if (placeDrag) { placeDrag = false; if (cuePlace) send({ t: "place", x: Math.round(cuePlace[0] * 1000), y: Math.round(cuePlace[1] * 1000) }); }
  aimDrag = null; eng = false;
  if (pulling) { pulling = null; shoot(); }
  if (screen === "game" && !isFullscreen()) goFullscreen();
});
let eng = false;
$("pad").addEventListener("pointerdown", (e) => { e.preventDefault(); try { $("pad").setPointerCapture(e.pointerId); } catch {} if (!myTurn(myTable())) return; pulling = { y: e.clientY }; pull = 0; });
$("pad").addEventListener("pointercancel", () => { pulling = null; pull = 0; });
$("eball").addEventListener("pointerdown", (e) => { e.preventDefault(); eng = true; const r = $("eball").getBoundingClientRect(); const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2), dy = -(e.clientY - (r.top + r.height / 2)) / (r.height / 2), m = Math.hypot(dx, dy) || 1, k = Math.min(1, 1 / m); sx = dx * k; sy = dy * k; });
$("eball").addEventListener("dblclick", () => { sx = sy = 0; });
for (let i = 0; i < 6; i++) { const b = document.createElement("button"); b.dataset.i = i; b.textContent = POCKET_NAMES[i].replace("Top ", "T ").replace("Bottom ", "B ").replace("left", "L").replace("right", "R").replace("middle", "mid"); b.onclick = () => { call = i; }; $("pocks").appendChild(b); }
addEventListener("keydown", (e) => { if (e.repeat) return; keys[e.key] = true; if (screen === "game" && e.key === " ") { const t = myTable(); if (myTurn(t)) { pull = Math.max(pull, 0.6); shoot(); } } });
addEventListener("keyup", (e) => { keys[e.key] = false; });
setInterval(() => { if (screen === "lobby") lobbyScreen(); else if (screen === "results") resultsScreen(); }, 1000);
connect(); render();
