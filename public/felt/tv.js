// GravCap 8-Ball TV: a grid of up to 12 top-down tables (live ball positions, a selfie at each seat), the points leaderboard, a short zoomed
// replay for big shots (only the latest queued replay plays; older ones are dropped), the winner screen and the join QR. It only watches.
import { L, W, R, POCKETS, SAMPLE, ballColor, ballsAt } from "/felt/physics.js";
const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const room = /^[a-z0-9-]{1,32}$/.test(q.get("room") || "") ? q.get("room") : "bar";
const ROOM_NAMES = { bar: "Main Bar", "karaoke-20": "Karaoke Room", "party-30": "Party Room" };
$("where").textContent = `The Felt · ${ROOM_NAMES[room] || "GravCap"} · Oxford, Michigan`;
$("qr").src = `/api/qr?d=${encodeURIComponent(`${location.origin}/felt/play?room=${encodeURIComponent(room)}`)}`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtClock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
const PW = 1460, PH = 860, RAIL = 0.095, PERSON = "/kart/person.svg";

let stageK = 1; const cv = $("felt"), g = cv.getContext("2d");
// Same fit as Fair Shot / Saloon: never scale the 1920×1080 stage to 0. In the switcher's preview iframe
// (and sometimes in Safari when /tv/N first opens), innerWidth can be 0 on the first paint; applying
// scale(0) leaves a solid black tile, and a later layout may not fire a window resize.
let fitted = false;
const fit = () => {
  const w = Math.max(window.innerWidth || 0, document.documentElement.clientWidth || 0);
  const h = Math.max(window.innerHeight || 0, document.documentElement.clientHeight || 0);
  if (w < 32 || h < 32) return;
  fitted = true;
  stageK = Math.min(w / 1920, h / 1080);
  $("stage").style.transform = `translate(${(w - 1920 * stageK) / 2}px,${(h - 1080 * stageK) / 2}px) scale(${stageK})`;
  const px = Math.min(2, Math.max(1, stageK * (window.devicePixelRatio || 1))); cv.width = Math.round(PW * px); cv.height = Math.round(PH * px); g.setTransform(px, 0, 0, px, 0, 0);
};
addEventListener("resize", fit); addEventListener("pageshow", fit);
if (window.visualViewport) visualViewport.addEventListener("resize", fit);
if (window.ResizeObserver) try { new ResizeObserver(fit).observe(document.documentElement); } catch { /* ignore */ }
fit();
requestAnimationFrame(() => { fit(); requestAnimationFrame(fit); });
let fitTries = 0;
(function retryFit() { if (fitted) return; fit(); if (++fitTries < 40) setTimeout(retryFit, 50); })();

const roster = new Map(); let state = { phase: "lobby", tables: [], board: [], ends: 0, shotClock: 30e3 }, off = 0;
const now = () => Date.now() + off;
const face = (p) => (p && p.sv ? `/api/felt/${encodeURIComponent(room)}/selfie/${p.id}?v=${p.sv}` : PERSON);
const imgs = new Map();
function img(src) { let i = imgs.get(src); if (!i) { i = new Image(); i.src = src; imgs.set(src, i); } return i.complete ? i : null; }
const pl = (id) => roster.get(id) || null;

// ---------- shots: live animation per table, and the one-at-a-time zoomed replay ----------
const anims = new Map(); // table id -> shot message (with .at in server time)
let pending = null, zoom = null; const log = { zooms: [], dropped: [], shots: 0 };
window.__felt = log; log.active = () => !!zoom; log.img = (s) => { const i = img(s); return i ? [i.complete, i.naturalWidth, i.src] : null; }; // QA hook
function onShot(m) {
  log.shots++; anims.set(m.table, m);
  if (m.big) {
    if (pending) log.dropped.push({ table: pending.table, n: pending.n, kind: pending.big.kind }); // an older replay that never got its turn
    pending = m;
  }
}
const ballsAtMsg = (m, t) => ballsAt(m.from, m.paths, m.pots, t);
function tableBalls(t, tm) { // what to draw for this table right now
  const m = anims.get(t.id);
  if (m && m.dur > 0 && now() < m.at + m.dur * 1000 + 200) return ballsAtMsg(m, Math.max(0, (now() - m.at) / 1000));
  return t.balls.map(([n, x, y]) => ({ n, x: x / 1000, y: y / 1000, vis: 1, ring: 0 }));
}

// ---------- drawing ----------
function rr(x, y, w, h, r, fill, stroke, lw) { g.beginPath(); g.roundRect(x, y, w, h, r); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw || 1; g.stroke(); } }
function drawBall(n, x, y, r, a = 1) {
  g.save(); g.globalAlpha = a;
  g.fillStyle = "rgba(0,0,0,.35)"; g.beginPath(); g.ellipse(x + r * 0.25, y + r * 0.35, r, r * 0.8, 0, 0, 7); g.fill();
  const col = n === 0 ? "#f7f6f2" : ballColor(n);
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = n > 8 ? "#f7f6f2" : col; g.fill();
  if (n > 8) { g.save(); g.clip(); g.fillStyle = col; g.fillRect(x - r, y - r * 0.5, r * 2, r); g.restore(); }
  g.strokeStyle = "rgba(0,0,0,.5)"; g.lineWidth = Math.max(0.6, r * 0.09); g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
  if (n > 0) { g.fillStyle = "#f7f6f2"; g.beginPath(); g.arc(x, y, r * 0.46, 0, 7); g.fill(); g.fillStyle = "#13241a"; g.font = `900 ${Math.max(5, r * (n > 9 ? 0.62 : 0.74))}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(n), x, y + r * 0.04); }
  g.fillStyle = "rgba(255,255,255,.3)"; g.beginPath(); g.arc(x - r * 0.3, y - r * 0.32, r * 0.24, 0, 7); g.fill();
  g.restore();
}
// draws the table at (x,y) with width w; returns the metres-to-pixels mapper
function drawTable(x, y, w, balls, o = {}) {
  const s = w / (L + 2 * RAIL), h = (W + 2 * RAIL) * s, ox = x + RAIL * s, oy = y + RAIL * s, mx = (m) => ox + m * s, my = (m) => oy + m * s;
  rr(x, y, w, h, RAIL * s * 0.8, "#4a3422"); rr(x, y, w, h, RAIL * s * 0.8, null, "#c4a06a", Math.max(1, s * 0.012));
  const fg = g.createRadialGradient(x + w / 2, y + h * 0.4, 20, x + w / 2, y + h / 2, w * 0.6); fg.addColorStop(0, "#146044"); fg.addColorStop(1, "#0a3826");
  rr(ox, oy, L * s, W * s, 3, fg, "#0a2418", 1);
  g.fillStyle = "rgba(240,169,44,.85)"; for (const f of [0.25, 0.5, 0.75]) for (const yy of [oy - RAIL * s * 0.5, oy + W * s + RAIL * s * 0.5]) { g.beginPath(); g.arc(ox + L * s * f, yy, Math.max(1.2, s * 0.012), 0, 7); g.fill(); }
  for (const yy of [0.25, 0.5, 0.75]) for (const xx of [ox - RAIL * s * 0.5, ox + L * s + RAIL * s * 0.5]) { g.beginPath(); g.arc(xx, oy + W * s * yy, Math.max(1.2, s * 0.012), 0, 7); g.fill(); }
  g.strokeStyle = "rgba(255,255,255,.1)"; g.lineWidth = 1; g.beginPath(); g.moveTo(mx(L / 4), oy); g.lineTo(mx(L / 4), oy + W * s); g.stroke();
  POCKETS.forEach(([px, py], i) => { g.fillStyle = "#070707"; g.beginPath(); g.arc(mx(Math.max(0, Math.min(L, px))), my(Math.max(0, Math.min(W, py))), (i % 3 === 1 ? 0.06 : 0.066) * s, 0, 7); g.fill(); });
  if (o.call != null && o.call >= 0) { const [px, py] = POCKETS[o.call]; g.strokeStyle = "#f0a92c"; g.lineWidth = Math.max(2, s * 0.02); g.beginPath(); g.arc(mx(Math.max(0, Math.min(L, px))), my(Math.max(0, Math.min(W, py))), 0.085 * s, 0, 7); g.stroke(); }
  const k = o.ballScale || 1, r = R * s * k;
  for (const b of balls) { if (b.vis > 0) drawBall(b.n, mx(b.x), my(b.y), r * (0.4 + 0.6 * b.vis), b.vis); }
  for (const b of balls) if (b.ring) { const [px, py] = POCKETS[b.pocket]; g.strokeStyle = `rgba(240,169,44,${1 - b.ring})`; g.lineWidth = 3; g.beginPath(); g.arc(mx(Math.max(0, Math.min(L, px))), my(Math.max(0, Math.min(W, py))), r * (1.5 + b.ring * 4), 0, 7); g.stroke(); }
  return { s, h, mx, my };
}
function bubble(p, cx, cy, r, ring, label) {
  g.fillStyle = "rgba(0,0,0,.4)"; g.beginPath(); g.ellipse(cx + 2, cy + 4, r + 4, r + 3, 0, 0, 7); g.fill();
  g.fillStyle = ring || (p ? p.color : "#555"); g.beginPath(); g.arc(cx, cy, r + Math.max(2.5, r * 0.14), 0, 7); g.fill();
  const im = img(face(p)) || img(PERSON);
  g.save(); g.beginPath(); g.arc(cx, cy, r, 0, 7); g.clip(); g.fillStyle = "#2a382f"; g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
  if (im) g.drawImage(im, cx - r, cy - r, 2 * r, 2 * r); // selfies are sent already square-cropped
  g.restore();
}
const grpTxt = (t, i) => (t.groups[i] ? `${t.groups[i] === "solids" ? "Solids" : "Stripes"} · ${t.left[i] === 0 ? "on the 8" : t.left[i] + " left"}` : t.ph === "play" ? "Open table" : "");
function playerStrip(t, x, y, w, big) {
  const r = big ? 38 : 17, fs = big ? 26 : 14;
  for (let i = 0; i < 2; i++) {
    const p = pl(t.seats[i]), right = i === 1, cx = right ? x + w - r - 4 : x + r + 4, turn = t.ph === "play" && t.turn === i;
    if (!t.seats[i]) { g.fillStyle = "rgba(205,200,185,.4)"; g.font = `800 ${fs - 1}px ${FONT}`; g.textAlign = right ? "right" : "left"; g.fillText("Open seat", right ? x + w : x, y + r + fs * 0.4); continue; }
    bubble(p, cx, y + r, r, turn ? "#f0a92c" : p && p.color);
    if (turn) { g.strokeStyle = "#fae4b6"; g.lineWidth = 2; g.beginPath(); g.arc(cx, y + r, r + (big ? 10 : 6), 0, 7); g.stroke(); }
    g.textAlign = right ? "right" : "left"; const tx = right ? cx - r - (big ? 26 : 12) : cx + r + (big ? 26 : 12);
    g.fillStyle = "#fff"; g.font = `900 ${fs}px ${FONT}`; g.fillText((p ? p.name : "?").slice(0, big ? 16 : 10), tx, y + r - fs * 0.15);
    g.fillStyle = "#cdc8b9"; g.font = `800 ${Math.round(fs * 0.72)}px ${FONT}`; g.fillText(grpTxt(t, i), tx, y + r + fs * 0.75);
  }
}
function wrapText(txt, x, y, w, lh, maxLines) {
  const words = String(txt).split(" "); let line = "", ln = 0;
  for (const word of words) { const test = line ? line + " " + word : word; if (g.measureText(test).width > w && line) { g.fillText(line, x, y + ln * lh); ln++; line = word; if (ln >= maxLines) return; } else line = test; }
  if (line && ln < maxLines) g.fillText(line, x, y + ln * lh);
}
function drawCell(t, x, y, w, h, hot) {
  rr(x, y, w, h, 14, "rgba(11,22,15,.5)", hot ? "rgba(240,169,44,.75)" : t.ph === "done" ? "rgba(155,227,173,.45)" : "rgba(240,169,44,.22)", hot ? 2.5 : 1.5);
  g.textBaseline = "alphabetic"; g.textAlign = "left"; g.fillStyle = "#f0a92c"; g.font = `900 ${Math.round(Math.min(h > 500 ? 24 : 15, h * 0.05))}px ${FONT}`; g.fillText(`TABLE ${t.id}`, x + 12, y + 20);
  const m = anims.get(t.id), shooting = m && now() < m.at + m.dur * 1000 + 200;
  const txt = shooting && m.kind !== "info" ? m.text : t.last ? t.last.text : "";
  g.font = `800 ${Math.round(Math.min(h > 500 ? 22 : 13, h * 0.046))}px ${FONT}`; g.fillStyle = t.last && ["foul", "clock", "loss"].includes(t.last.kind) ? "#f4b4aa" : "#fae4b6";
  g.textAlign = "right"; if (g.measureText(txt).width > w - 110) { let s = txt; while (s.length > 6 && g.measureText(s + "…").width > w - 110) s = s.slice(0, -1); g.fillText(s + "…", x + w - 12, y + 20); } else g.fillText(txt, x + w - 12, y + 20);
  const stripH = Math.min(h > 500 ? 78 : 44, h * 0.16), availH = h - 30 - stripH - 12, tw0 = w - 24, ratio = (W + 2 * RAIL) / (L + 2 * RAIL);
  const tw = Math.min(tw0, availH / ratio), tx = x + (w - tw) / 2, ty = y + 30;
  if (!t.balls.length) { drawTable(tx, ty, tw, [], { ballScale: 1.5 }); g.fillStyle = "rgba(11,22,15,.7)"; g.fillRect(tx, ty, tw, tw * ratio); g.fillStyle = "#fae4b6"; g.textAlign = "center"; g.font = `900 ${Math.round(h * 0.07)}px ${FONT}`; g.fillText(!(t.seats[0] && t.seats[1]) ? "Waiting for a partner" : state.phase === "game" ? "Racking up…" : "Ready to rack", tx + tw / 2, ty + tw * ratio / 2); }
  else {
    const eight = t.balls.find((b) => b[0] === 8);
    const call = t.ph === "play" && t.groups[t.turn] && t.left[t.turn] === 0 ? undefined : undefined; void call; void eight;
    const m2 = drawTable(tx, ty, tw, tableBalls(t), { ballScale: w > 500 ? 1.15 : 1.5 });
    if (t.ph === "play" && t.clock) { // shot clock bar under the table
      const frac = Math.max(0, Math.min(1, (t.clock - now()) / state.shotClock)), by = ty + m2.h + 3;
      rr(tx, by, tw, 4, 2, "rgba(255,255,255,.1)"); if (now() >= t.ready) rr(tx, by, tw * frac, 4, 2, frac < 0.25 ? "#d4553f" : "#f0a92c");
    }
    if (t.bih && t.ph === "play" && now() >= t.ready) { g.fillStyle = "#13241a"; g.strokeStyle = "#f0a92c"; const lbl = t.bih === "break" ? "BREAK" : "BALL IN HAND"; g.font = `900 ${Math.round(h * 0.05)}px ${FONT}`; const lw = g.measureText(lbl).width + 18; rr(tx + 6, ty + 6, lw, h * 0.075, 8, "#13241a", "#f0a92c", 1.5); g.fillStyle = "#f0a92c"; g.textAlign = "left"; g.fillText(lbl, tx + 15, ty + 6 + h * 0.052); }
  }
  playerStrip(t, x + 12, y + h - stripH - 8, w - 24, h > 500);
  if (t.ph === "done") { rr(x + 8, y + h * 0.3, w - 16, h * 0.22, 12, "rgba(11,22,15,.88)", "#9be3ad", 2); g.fillStyle = "#9be3ad"; g.textAlign = "center"; g.font = `900 ${Math.round(h * 0.085)}px ${FONT}`; const wp = t.win != null ? pl(t.seats[t.win]) : null; g.fillText(wp ? `${wp.name} wins` : "Time called", x + w / 2, y + h * 0.41); g.font = `800 ${Math.round(h * 0.052)}px ${FONT}`; g.fillStyle = "#cdc8b9"; g.fillText(t.why || "", x + w / 2, y + h * 0.48); }
}
function gridDims(n) { n = Math.max(1, n); if (n === 1) return [1, 1]; if (n === 2) return [2, 1]; if (n <= 4) return [2, 2]; if (n <= 6) return [3, 2]; if (n <= 9) return [3, 3]; return [4, 3]; }
function drawGrid() {
  const ts = state.tables; if (!ts.length) return false;
  const [cols, rows] = gridDims(ts.length), gap = 10, cw = (PW - gap * (cols + 1)) / cols, ch = (PH - gap * (rows + 1)) / rows;
  const lead = state.board[0] && state.board[0][4];
  ts.forEach((t, i) => { const c = i % cols, r = Math.floor(i / cols); drawCell(t, gap + c * (cw + gap), gap + r * (ch + gap), cw, ch, t.id === lead && state.phase === "game"); });
  return true;
}
function drawShowcase() { // empty lobby: one lit table behind the "Scan to play" card
  g.fillStyle = "rgba(11,22,15,.35)"; g.fillRect(0, 0, PW, PH);
  const w = 1200; drawTable((PW - w) / 2, 150, w, rackBalls(), { ballScale: 1 });
}
let showBalls = null;
function rackBalls() { if (!showBalls) { showBalls = [{ n: 0, x: L / 4, y: W / 2, vis: 1 }]; const d = 2 * R + 0.0006, dx = d * Math.sqrt(3) / 2, ord = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15]; let k = 0; for (let r = 0; r < 5; r++) for (let c = 0; c <= r; c++) showBalls.push({ n: ord[k++], x: L * 0.75 + r * dx, y: W / 2 + (c - r / 2) * d, vis: 1 }); } return showBalls; }

// ---------- zoomed replay ----------
function startZoomIfDue() {
  if (zoom) return;
  if (pending && now() >= pending.at + pending.dur * 1000) {
    const m = pending; pending = null; const speed = Math.max(1, m.dur / 2.0);
    zoom = { m, t0: performance.now(), speed, play: m.dur / speed, hold: 1.1 };
    log.zooms.push({ table: m.table, n: m.n, kind: m.big.kind, start: Date.now(), speed });
  }
}
function drawZoom() {
  const z = zoom; if (!z) return;
  const e = (performance.now() - z.t0) / 1000;
  if (e > z.play + z.hold) { zoom = null; return; }
  const t = state.tables.find((x) => x.id === z.m.table); if (!t) { zoom = null; return; }
  g.fillStyle = "rgb(8,14,10)"; g.fillRect(0, 0, PW, PH); rr(8, 8, PW - 16, PH - 16, 16, null, "rgba(240,169,44,.45)", 2);
  const w = 1060, tx = (PW - w) / 2, ty = 172, tt = Math.min(z.play, e) * z.speed;
  drawTable(tx, ty, w, ballsAtMsg(z.m, tt), { ballScale: 1.05 });
  g.textAlign = "left"; rr(26, 24, 250, 40, 20, "rgba(212,85,63,.2)", "rgba(212,85,63,.6)", 1.5); g.fillStyle = "#f4b4aa"; g.font = `900 16px ${FONT}`; g.fillText(`▶  REPLAY · TABLE ${t.id}`, 44, 50);
  const big = z.m.big, K = { bank: "BANK SHOT!", "8-ball": "8-BALL!", streak: "ON A RUN!", pot: "GREAT SHOT!" }[big.kind] || "BIG SHOT!";
  g.textAlign = "center"; g.fillStyle = "#f0a92c"; g.font = `900 74px ${FONT}`; g.fillText(K, PW / 2, 100);
  g.fillStyle = "#fff"; g.font = `800 32px ${FONT}`; g.fillText(`${big.name} ${big.text}${z.m.gained ? ` · +${z.m.gained}` : ""}`, PW / 2, 148);
  playerStrip(t, 70, PH - 118, PW - 140, true);
}

// ---------- frame loop ----------
function frame() {
  g.clearRect(0, 0, PW, PH);
  if (state.phase === "lobby" && !state.tables.length) drawShowcase(); else drawGrid();
  startZoomIfDue(); drawZoom();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- side panel, header, centre cards ----------
function rowHtml(b, i) {
  const p = pl(b[0]); if (!p) return "";
  const rank = state.phase === "lobby" ? state.board.indexOf(b) + 1 : b[5], medal = ["#f0a92c", "#c8c4b8", "#c47a3a"][rank - 1], game = state.phase !== "lobby";
  const pos = game && medal ? `<span class="pos" style="background:${medal};color:#13241a">${rank}</span>` : `<span class="pos" style="background:transparent;color:#fff;border:2px solid ${p.color}">${rank}</span>`;
  return `<div class="row${game && rank === 1 && b[1] > 0 ? " lead" : ""}${b[7] ? " out" : ""}">${pos}<span class="av"><img src="${face(p)}" alt=""></span><span class="nm">${esc(p.name)}</span><span class="mk t">T${b[4]}</span><span class="pts">${b[1]}</span></div>`;
}
let restIdx = 0, restTimer = null;
function paintStandings() {
  const lobby = state.phase === "lobby", list = state.board;
  $("stTitle").textContent = lobby ? "At the tables" : state.phase === "results" ? "Final points" : "Points leaders";
  $("stSub").textContent = `${list.length} player${list.length === 1 ? "" : "s"}`;
  $("rows").innerHTML = list.length ? list.slice(0, 10).map(rowHtml).join("") : `<div class="empty-note">No players yet. Scan the code with your phone camera to take a seat. Two to a table, up to 12 tables.</div>`;
  const rest = list.slice(10); $("rest").classList.toggle("hidden", !rest.length);
  if (rest.length) { $("restLbl").textContent = `Also playing · ${rest.length} more`; $("restRows").innerHTML = rest.map(rowHtml).join(""); if (!restTimer) restTimer = setInterval(() => { const n = $("restRows").children.length; restIdx = n <= 3 ? 0 : (restIdx + 3) % n; $("restRows").style.transform = `translateY(${-restIdx * 30}px)`; if (!n) { clearInterval(restTimer); restTimer = null; } }, 3000); }
}
function racksDone() { return state.tables.filter((t) => t.ph === "done").length; }
function paintTop() {
  const ph = state.phase, pill = $("pill"), nT = state.tables.length, done = racksDone(), lead = state.board[0], lp = lead && pl(lead[0]);
  pill.classList.toggle("lobby", ph !== "game"); pill.querySelector("span").textContent = ph === "game" ? "Live game" : ph === "countdown" ? "Get ready" : ph === "results" ? "Final points" : "Tables open";
  $("arcTxt").textContent = nT && ph !== "lobby" ? `${done}/${nT}` : "–"; $("arc").style.strokeDashoffset = String(251.2 * (1 - (nT && ph !== "lobby" ? done / nT : 0)));
  if (ph === "game") { $("rndB").textContent = `${nT} table${nT === 1 ? "" : "s"} · ${done} racks done`; $("rndS").textContent = lp && lead[1] > 0 ? `Leader · ${lp.name} · ${lead[1]} pts` : "Points for every good shot"; }
  else if (ph === "results") { $("rndB").textContent = "Game over"; $("rndS").textContent = lp ? `${lp.name} wins with ${lead[1]} points` : ""; }
  else if (ph === "countdown") { $("rndB").textContent = "Get ready"; $("rndS").textContent = `${state.board.length} players · ${nT} tables`; }
  else { $("rndB").textContent = state.board.length ? "Tables filling up" : "Rack 'em up"; $("rndS").textContent = "Two to a table · up to 12 tables"; }
  const open = state.max - state.count; $("spots").textContent = `${Math.max(0, open)} seat${open === 1 ? "" : "s"} open`;
  if (ph === "lobby") { $("nextK").textContent = "Game starts in"; $("clock").innerHTML = state.board.length >= 2 && state.ends ? `${fmtClock(state.ends - now())}<small>Need two to a table · most points wins</small>` : `Need two players<small>Scan the code to take a seat</small>`; $("clock").classList.toggle("big", state.board.length >= 2 && !!state.ends); }
  else if (ph === "game") { $("nextK").textContent = state.lateJoin ? "Late seats open" : "Game on"; $("clock").innerHTML = `Most points wins<small>${state.lateJoin ? "Scan to grab an open seat" : "Pots, banks, speed and runs score"}</small>`; $("clock").classList.remove("big"); }
  else if (ph === "results") { $("nextK").textContent = "Next game"; $("clock").innerHTML = `${fmtClock(state.ends - now())}<small>Scan to play again</small>`; $("clock").classList.add("big"); }
  else { $("nextK").textContent = "Starting"; $("clock").innerHTML = "Get ready<small>Racks go up now</small>"; $("clock").classList.remove("big"); }
}
function paintCenter() {
  const ph = state.phase, el = $("center"), promo = $("promo");
  let html = "", cls = "center";
  if (ph === "lobby" && !state.tables.length) html = `<div class="card"><h2>Rack 'em up at <em>The Felt</em></h2><p>Scan the code to take a seat. Your phone is the cue.</p></div>`;
  else if (ph === "countdown") html = `<div class="count">${Math.max(0, Math.ceil((state.ends - now()) / 1000))}</div>`;
  else if (ph === "results" && state.board[0]) {
    cls = "center res"; const b = state.board[0], p = pl(b[0]);
    html = `<div class="card win"><div class="kicker" style="color:#f0a92c;font-weight:900;letter-spacing:.2em">8-BALL CHAMPION</div><div class="big-face" style="background-image:url('${face(p)}');border-color:${p ? p.color : "#f0a92c"}"></div><h2>${esc(p ? p.name : "")}</h2><p>${b[1]} points · Table ${b[4]}</p>
      <div class="stats"><div><b>${b[2]}</b>Balls potted</div><div><b>${b[3]}</b>Best run</div><div><b>${b[6]}</b>Racks won</div></div></div>`;
  }
  el.className = cls; if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
  const showPromo = ph === "results" && !!state.board[0]; promo.classList.toggle("hidden", !showPromo); if (showPromo) loadPromo();
  cv.style.opacity = ph === "results" ? 0.18 : 1;
}
let promoAt = 0;
function loadPromo() {
  if (Date.now() - promoAt < 60e3) return; promoAt = Date.now();
  fetch("/api/saloon/promo").then((r) => r.json()).then((p) => {
    const ben = (p.benefits && p.benefits.length ? p.benefits : ["Earn points on every visit", "A birthday coupon", "Free to join with just your phone number"]);
    const head = esc(p.headline || "Join the GravCap Rewards Club").replace(/Rewards Club$/, "<em>Rewards Club</em>");
    $("promo").innerHTML = `<div class="promo-kicker">Now at GravCap</div><img class="promo-logo" src="/assets/gravcap-logo.png" alt="GravCap Brewing"><h2>${head}</h2><ul>${ben.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>
      <div class="promo-qr">${p.qr ? `<div class="qr-pad">${p.qr}</div><b>Scan to join</b><span>Free · takes 30 seconds</span>` : `<b>Ask your server</b><span>Join with just your phone number</span>`}</div>`;
  }).catch(() => { promoAt = 0; });
}
const paintAll = () => { paintTop(); paintStandings(); paintCenter(); };
setInterval(() => { paintTop(); paintCenter(); }, 500);

// ---------- network ----------
let ws, retry = 500;
function connect() {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/felt/${encodeURIComponent(room)}?role=tv`);
  ws.onopen = () => { startPing(ws); retry = 500; $("conn").classList.add("hidden"); };
  ws.onmessage = (e) => {
    if (e.data === "pong") { lastPong = Date.now(); return; }
    const m = JSON.parse(e.data);
    if (m.t === "roster") { roster.clear(); for (const p of m.players) roster.set(p.id, p); paintStandings(); }
    else if (m.t === "state") { state = m; off = m.now - Date.now(); paintAll(); }
    else if (m.t === "shot") onShot(m);
  };
  ws.onclose = () => { $("conn").classList.remove("hidden"); setTimeout(connect, retry); retry = Math.min(8000, retry * 2); };
}
connect(); paintAll();
// ---- one ticker: the back office's specials and events, with the free play line first (same as Saloon) ----
fetch("/api/tv-feed").then((r) => r.json()).then((j) => {
  const items = (j.items || []).map((i) => `<em>${esc(i.title)}</em>${i.price ? "&nbsp;· " + esc(i.price) : ""}${i.when ? "&nbsp;· " + esc(i.when) : ""}`);
  if (!items.length) return;
  const once = `<span class="tk-run">Free play only — most points across all tables wins<i></i>${items.join("<i></i>")}<i></i></span>`;
  const el = $("ticker"); el.innerHTML = `<div class="tk-track">${once}${once}</div>`;
  const track = el.querySelector(".tk-track");
  requestAnimationFrame(() => { const w = track.firstElementChild.offsetWidth; track.style.setProperty("--tk-w", `${w}px`); track.style.setProperty("--tk-dur", `${Math.max(20, w / 110)}s`); });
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
