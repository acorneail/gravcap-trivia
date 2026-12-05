// GravCap Lanes TV: every bowler's lane (perspective, canvas), the ball rolling, pins flying, strike/spare effects, selfies and the
// live scores. 1-8 bowlers get big lanes like the approved mockup; 9-24 switch to a grid of smaller lanes and the TV briefly zooms
// in on big moments (strikes, spares). Also the owner's read-only live screen (?spectate=1): it only watches.
import { PINS, HEAD_Z, LANE_HW, ALL_PINS, FRAMES } from "/bowl/lane.js";
const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const room = /^[a-z0-9-]{1,32}$/.test(q.get("room") || "") ? q.get("room") : "bar";
const ROOM_NAMES = { bar: "Main Bar", "karaoke-20": "Karaoke Room", "party-30": "Party Room" };
$("where").textContent = `The Alley · ${ROOM_NAMES[room] || "GravCap"} · Oxford, Michigan`;
const joinUrl = `${location.origin}/bowl/play?room=${encodeURIComponent(room)}`;
$("qr").src = `/api/qr?d=${encodeURIComponent(joinUrl)}`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtClock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
const W = 1460, H = 860, SAMPLE_MS = 50;

// fit the fixed 1920x1080 stage to the window; the lane canvas renders at the real pixel size so it stays sharp on a 4K TV
let stageK = 1;
const cv = $("lanes"), g = cv.getContext("2d");
const fit = () => {
  stageK = Math.min(innerWidth / 1920, innerHeight / 1080);
  $("stage").style.transform = `translate(${(innerWidth - 1920 * stageK) / 2}px,${(innerHeight - 1080 * stageK) / 2}px) scale(${stageK})`;
  const px = Math.min(2, Math.max(1, stageK * (window.devicePixelRatio || 1)));
  cv.width = Math.round(W * px); cv.height = Math.round(H * px); g.setTransform(px, 0, 0, px, 0, 0);
};
addEventListener("resize", fit); fit();

const roster = new Map(); let state = { phase: "lobby", lanes: [], ends: 0 }, off = 0;
const now = () => Date.now() + off;
const face = (p) => (p && p.sv ? `/api/bowl/${encodeURIComponent(room)}/selfie/${p.id}?v=${p.sv}` : "/kart/person.svg");
const imgs = new Map();
function img(src) { let i = imgs.get(src); if (!i) { i = new Image(); i.src = src; imgs.set(src, i); } return i.complete && i.naturalWidth ? i : null; }
const anims = new Map(); // player id -> { m: roll message, t0 }

// ---------- lane geometry (ported from the mockup's scene_tv.py) ----------
// A lane: near centre x, near/far y, near half-width; s = -1..1 across (wood is -0.78..0.78), t = 0 foul line .. 1 back of the deck
function laneGeo(cx, nearY, farY, half, conv, midX) {
  const sc = (t) => 1 - 0.28 * Math.max(0, Math.min(1, t));
  const pt = (s, t) => { const x0 = cx + (cx + (midX - cx) * conv - cx) * t; return [x0 + s * half * sc(t), nearY + (farY - nearY) * t]; };
  return { cx, nearY, farY, half, sc, pt, k: half / 92 };
}
const S_OF = (x) => (x / LANE_HW) * 0.78;
const T_OF = (z) => (z <= HEAD_Z ? (0.92 * z) / HEAD_Z : 0.92 + ((z - HEAD_Z) / (3 * 0.3048 * 0.866)) * 0.075);

function layout(n) {
  // returns { big, geos: [geo per lane slot], bubbleR }
  n = Math.max(1, n);
  if (n <= 8) {
    const pitch = n <= 6 ? 236 : 1420 / n, half = n <= 6 ? 92 : pitch * 0.39, left = (W - pitch * n) / 2;
    return { big: true, r: n <= 6 ? 46 : 40, geos: Array.from({ length: n }, (_, i) => laneGeo(left + i * pitch + pitch / 2, 780, 150, half, 0.18, W / 2)) };
  }
  const rows = n <= 16 ? 2 : 3, cols = Math.ceil(n / rows), cellH = (H - 16) / rows, pitch = Math.min(200, (W - 16) / cols), half = pitch * 0.36, left = (W - pitch * cols) / 2;
  const geos = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols), c = i % cols, top = 10 + r * cellH;
    geos.push(laneGeo(left + c * pitch + pitch / 2, top + cellH - (rows === 3 ? 50 : 62), top + 22, half, 0.06, left + c * pitch + pitch / 2));
  }
  return { big: false, r: Math.round(Math.min(pitch * 0.2, cellH * (rows === 3 ? 0.125 : 0.11))), geos };
}

// ---------- drawing ----------
function poly(pts, fill, alpha = 1) { g.globalAlpha = alpha; g.fillStyle = fill; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.globalAlpha = 1; }
function quad(G, s0, s1, t0, t1, fill, a) { poly([G.pt(s0, t0), G.pt(s1, t0), G.pt(s1, t1), G.pt(s0, t1)], fill, a); }
function laneBody(G) {
  quad(G, -1, -0.78, -0.06, 1, "#2a2622"); quad(G, 0.78, 1, -0.06, 1, "#2a2622");
  quad(G, -0.82, -0.78, -0.06, 1, "#3a3228"); quad(G, 0.78, 0.82, -0.06, 1, "#3a3228");
  quad(G, -0.78, 0.78, -0.06, 1, "#d8b07a");
  [-0.62, -0.44, -0.26, -0.08, 0.08, 0.26, 0.44, 0.62].forEach((s, k) => quad(G, s - 0.05, s + 0.05, -0.06, 1, k % 2 ? "#e4c490" : "#c09058", 0.7));
  quad(G, -0.16, 0.16, -0.06, 1, "#fae4b6", 0.28);
  quad(G, -0.78, -0.75, -0.06, 1, "#5a3a1e"); quad(G, 0.75, 0.78, -0.06, 1, "#5a3a1e");
  quad(G, -0.78, 0.78, -0.012, 0.012, "#f7f6f2");
  for (const s of [-0.54, -0.36, -0.18, 0, 0.18, 0.36, 0.54]) poly([G.pt(s, 0.3), G.pt(s - 0.06, 0.255), G.pt(s + 0.06, 0.255)], "#6a4a28", 0.75);
  for (const [t, ss] of [[0.12, [-0.36, 0, 0.36]], [0.55, [-0.18, 0, 0.18]], [0.78, [0]]]) for (const s of ss) { const [x, y] = G.pt(s, t); g.globalAlpha = 0.7; g.fillStyle = "#5a3a1e"; g.beginPath(); g.arc(x, y, 3.2 * G.sc(t) * G.k, 0, 7); g.fill(); g.globalAlpha = 1; }
  // pit behind the pins
  quad(G, -1.05, 1.05, 1.0, 1.06, "#0b0a09", 0.9);
}
function drawPin(x, y, sc, tip) {
  const h = 46 * sc, w = 14 * sc;
  g.save(); g.translate(x, y); g.rotate((tip * Math.PI) / 180);
  g.globalAlpha = 0.3; g.fillStyle = "#000"; g.beginPath(); g.ellipse(1.5 * sc, 2 * sc, w * 0.55, 4 * sc, 0, 0, 7); g.fill(); g.globalAlpha = 1;
  g.beginPath(); g.moveTo(0, -h);
  g.bezierCurveTo(w * 0.35, -h, w * 0.42, -h * 0.82, w * 0.38, -h * 0.72); g.bezierCurveTo(w * 0.28, -h * 0.55, w * 0.22, -h * 0.48, w * 0.32, -h * 0.32);
  g.bezierCurveTo(w * 0.55, -h * 0.12, w * 0.52, h * 0.02, w * 0.38, h * 0.08); g.lineTo(0, h * 0.1); g.lineTo(-w * 0.38, h * 0.08);
  g.bezierCurveTo(-w * 0.52, h * 0.02, -w * 0.55, -h * 0.12, -w * 0.32, -h * 0.32); g.bezierCurveTo(-w * 0.22, -h * 0.48, -w * 0.28, -h * 0.55, -w * 0.38, -h * 0.72);
  g.bezierCurveTo(-w * 0.42, -h * 0.82, -w * 0.35, -h, 0, -h); g.closePath();
  g.fillStyle = "#f7f6f2"; g.fill(); g.strokeStyle = "#d8d0c4"; g.lineWidth = 0.8; g.stroke();
  g.strokeStyle = "#c43a2a"; g.lineWidth = Math.max(0.8, 1.8 * sc); g.beginPath(); g.moveTo(-w * 0.28, -h * 0.58); g.quadraticCurveTo(0, -h * 0.55, w * 0.28, -h * 0.58); g.stroke();
  g.restore();
}
function drawBall(G, x, z, color, alpha = 1) {
  const t = T_OF(z), [px, py] = G.pt(S_OF(x), t), sc = 19 * G.sc(t) * G.k;
  g.globalAlpha = alpha * 0.35; g.fillStyle = "#000"; g.beginPath(); g.ellipse(px + sc * 0.2, py + sc * 0.55, sc * 1.05, sc * 0.45, 0, 0, 7); g.fill();
  g.globalAlpha = alpha; g.fillStyle = "#1a1a1c"; g.beginPath(); g.arc(px, py, sc, 0, 7); g.fill();
  g.strokeStyle = color; g.lineWidth = Math.max(1.4, sc * 0.16); g.stroke();
  g.globalAlpha = alpha * 0.22; g.fillStyle = "#fff"; g.beginPath(); g.arc(px - sc * 0.28, py - sc * 0.28, sc * 0.32, 0, 7); g.fill();
  g.globalAlpha = alpha; g.fillStyle = "#0a0a0a"; for (const [a, b] of [[-0.15, 0.15], [0.12, 0.08], [0.02, -0.18]]) { g.beginPath(); g.arc(px + sc * a, py + sc * b, sc * 0.12, 0, 7); g.fill(); }
  g.globalAlpha = 1;
}
function star(x, y, r1, r2, n, fill) { g.fillStyle = fill; g.beginPath(); for (let i = 0; i < n * 2; i++) { const r = i % 2 ? r2 : r1, a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.closePath(); g.fill(); }
function fx(G, kind, e, noLabel) { // e = 0..1 progress of the effect
  const [x, y] = G.pt(kind === "spare" ? 0.08 : 0, 0.86), k = G.k * (0.7 + 0.3 * Math.min(1, e * 4)), a = e > 0.8 ? (1 - e) / 0.2 : 1;
  g.save(); g.globalAlpha = a;
  if (kind === "strike") { g.save(); g.translate(x, y); g.rotate(e * 0.6); star(0, 0, 76 * k, 22 * k, 8, "#f0a92c"); star(0, 0, 48 * k, 14 * k, 8, "#fae4b6"); g.restore(); }
  else { g.fillStyle = "rgba(124,186,61,.28)"; g.beginPath(); g.arc(x, y, 48 * k, 0, 7); g.fill(); g.fillStyle = "rgba(250,228,182,.4)"; g.beginPath(); g.arc(x, y, 28 * k, 0, 7); g.fill(); }
  if (noLabel) { g.restore(); return; }
  const label = kind === "strike" ? "STRIKE!" : "SPARE!", fs = Math.round(28 * G.k), ly = y - (kind === "strike" ? 78 : 58) * G.k;
  g.font = `900 ${fs}px ${FONT}`; g.textAlign = "center"; g.fillStyle = "#13241a"; g.fillText(label, x + 2, ly + 2);
  g.fillStyle = kind === "strike" ? "#f0a92c" : "#9be3ad"; g.fillText(label, x, ly);
  g.restore();
}
function pill(x, y, w, h, fill, stroke, lw) { g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, h / 2); g.fillStyle = fill; g.fill(); if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); } }
function bubble(G, p, r, lane, rank, label, big) {
  const [bx] = G.pt(0, 0), by = G.nearY - (big ? 125 : r + 34);
  const ring = r * 0.15, outer = r + ring;
  g.globalAlpha = 0.42; g.fillStyle = "#000"; g.beginPath(); g.ellipse(bx + 3, by + 6, outer + 3, outer + 2, 0, 0, 7); g.fill(); g.globalAlpha = 1;
  g.fillStyle = p.color; g.beginPath(); g.arc(bx, by, outer, 0, 7); g.fill();
  const im = img(face(p)) || img("/kart/person.svg");
  g.save(); g.beginPath(); g.arc(bx, by, r, 0, 7); g.clip(); g.fillStyle = "#2a382f"; g.fillRect(bx - r, by - r, 2 * r, 2 * r);
  if (im) { const s = Math.min(im.naturalWidth, im.naturalHeight); g.drawImage(im, (im.naturalWidth - s) / 2, (im.naturalHeight - s) / 2, s, s, bx - r, by - r, 2 * r, 2 * r); }
  g.restore();
  g.strokeStyle = "rgba(255,255,255,.28)"; g.lineWidth = 2; g.beginPath(); g.arc(bx, by, r, 0, 7); g.stroke();
  // name pill + score pill
  const fs = big ? 11 * Math.max(1, r / 46) : Math.max(10, r * 0.4), nameW = big ? Math.max(128, r * 2.8) : Math.max(r * 3.3, 70);
  const ny = by + outer + (big ? 15 : 9), nh = big ? 26 : fs + 8;
  pill(bx, ny, nameW, nh, "rgba(8,14,10,.94)", p.color, 2.2);
  g.font = `900 ${fs}px ${FONT}`; g.textAlign = "left"; g.fillStyle = "#f0a92c";
  const tag = `P${lane}`; g.fillText(tag, bx - nameW / 2 + nh * 0.45, ny + fs * 0.36);
  g.font = `800 ${fs}px ${FONT}`; g.textAlign = "center"; g.fillStyle = "#f7f6f2";
  let nm = p.name; const maxW = nameW - nh * 0.45 - g.measureText(tag).width - 10; while (nm.length > 3 && g.measureText(nm).width > maxW) nm = nm.slice(0, -1);
  g.fillText(nm === p.name ? nm : nm.slice(0, -1) + "…", bx + (g.measureText(tag).width + 6) / 2, ny + fs * 0.36);
  const sy = ny + nh / 2 + (big ? 11 : fs * 0.8), sw = big ? 56 : Math.max(40, fs * 3.6);
  pill(bx, sy, sw, big ? 18 : fs + 5, p.color);
  g.font = `900 ${big ? 12 : fs}px ${FONT}`; g.fillStyle = "#13241a"; g.fillText(label, bx, sy + (big ? 4 : fs * 0.36));
}

// one lane: pins (standing, or animating from the last roll), the ball, the effect, the bowler's bubble
function drawLane(G, L, p, opts) {
  laneBody(G);
  const a = anims.get(p.id), tNow = performance.now();
  const pinSc = 1.15 * G.sc(0.95) * G.k;
  let standing = L ? L[5] : ALL_PINS, track = null, e = 0, m = null;
  if (a) { m = a.m; e = tNow - a.t0; if (e > m.dur + 1500) { anims.delete(p.id); } else { standing = m.standingBefore; track = new Map(m.pins.map((x) => [x.i, x])); } }
  const fs = e / SAMPLE_MS;
  // pins back row first so the front ones overlap them
  const order = [9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
  for (const i of order) {
    if (!(standing & (1 << i))) continue;
    let x = PINS[i][0], z = PINS[i][1], tip = 0;
    const tr = track && track.get(i);
    if (tr && fs >= tr.k && tr.pts.length) {
      const j = Math.min(tr.pts.length - 1, fs - tr.k), j0 = Math.floor(j), j1 = Math.min(tr.pts.length - 1, j0 + 1), f = j - j0;
      const A = tr.pts[j0], B = tr.pts[j1]; if (A[2] || (B[2] && f > 0.5)) continue; // went into the pit
      x = A[0] + (B[0] - A[0]) * f; z = A[1] + (B[1] - A[1]) * f;
      if (tr.down) { const moved = Math.hypot(x - PINS[i][0], z - PINS[i][1]); tip = Math.min(1, moved / 0.12 + (fs - tr.k) / 8) * (x >= PINS[i][0] ? 82 : -82); }
      if (z > HEAD_Z + 1.25) continue;
    } else if (m && e > m.dur + 300 && (m.knocked & (1 << i))) continue; // swept away
    const [px, py] = G.pt(S_OF(x), T_OF(z));
    drawPin(px, py, pinSc, tip);
  }
  // ball
  if (m) {
    const path = m.path, j = Math.min(path.length - 1, fs), j0 = Math.floor(j), j1 = Math.min(path.length - 1, j0 + 1), f = j - j0;
    if (fs < path.length) { const x = path[j0][0] + (path[j1][0] - path[j0][0]) * f, z = path[j0][1] + (path[j1][1] - path[j0][1]) * f; if (z < HEAD_Z + 1.1) drawBall(G, x, z, p.color); }
    const hitAt = m.pins.length ? Math.min(...m.pins.map((x) => x.k)) * SAMPLE_MS : m.dur;
    if ((m.strike || m.spare) && e > hitAt + 250) { const fe = (e - hitAt - 250) / 1700; if (fe < 1) fx(G, m.strike ? "strike" : "spare", fe, opts.noLabel); }
  }
  if (L && L[8]) { poly([G.pt(-1, -0.06), G.pt(1, -0.06), G.pt(1, 1), G.pt(-1, 1)], "#0b160f", 0.55); }
  const label = !L ? "Ready" : L[8] ? "Out" : L[7] ? `${L[1]} ✓` : String(L[1]);
  bubble(G, p, opts.r, L ? L[11] : opts.slot + 1, L ? L[2] : 0, label, opts.big);
}

// ---------- big moments in the grid: zoom one lane ----------
let zoom = null; const zoomQ = [];
function queueZoom(m) {
  const pri = m.streak >= 3 ? 3 : m.strike ? 2 : 1;
  zoomQ.push({ m, pri, at: performance.now() }); zoomQ.sort((a, b) => b.pri - a.pri);
}
function pickZoom() {
  const t = performance.now();
  if (zoom && t - zoom.t0 < zoom.len) return;
  zoom = null;
  while (zoomQ.length) { const z = zoomQ.shift(); if (t - z.at < 1500) { zoom = { id: z.m.id, m: z.m, t0: t, len: Math.min(5200, z.m.dur + 1900) }; break; } }
}
function drawZoom() {
  if (!zoom) return;
  const p = roster.get(zoom.id), L = state.lanes.find((l) => l[0] === zoom.id); if (!p) return;
  const e = performance.now() - zoom.t0, a = Math.min(1, e / 250, (zoom.len - e) / 300);
  g.save(); g.globalAlpha = Math.max(0, a) * 0.72; g.fillStyle = "#07100b"; g.fillRect(0, 0, W, H); g.globalAlpha = Math.max(0, a);
  const pw = 760, ph = 830, px = (W - pw) / 2, py = 14;
  g.fillStyle = "#3a3228"; g.strokeStyle = "#f0a92c"; g.lineWidth = 3; g.beginPath(); g.roundRect(px, py, pw, ph, 22); g.fill(); g.stroke();
  g.save(); g.beginPath(); g.roundRect(px, py, pw, ph, 22); g.clip();
  const G = laneGeo(W / 2, py + ph - 40, py + 120, 210, 0, W / 2);
  drawLane(G, L, p, { r: 70, big: true, slot: 0, noLabel: true });
  const label = zoom.m.streak >= 3 ? (zoom.m.streak === 3 ? "TURKEY!" : `${zoom.m.streak} IN A ROW!`) : zoom.m.strike ? "STRIKE!" : "SPARE!";
  const band = g.createLinearGradient(0, py, 0, py + 86); band.addColorStop(0, "rgba(11,22,15,.97)"); band.addColorStop(1, "rgba(11,22,15,.85)"); g.fillStyle = band; g.fillRect(px, py, pw, 86);
  g.fillStyle = "#f0a92c"; g.fillRect(px, py + 84, pw, 2);
  g.font = `900 44px ${FONT}`; g.textAlign = "center"; g.fillStyle = zoom.m.strike ? "#f0a92c" : "#9be3ad"; g.fillText(label, W / 2, py + 50);
  g.font = `800 20px ${FONT}`; g.fillStyle = "#f7f6f2"; g.fillText(`${p.name} · Lane ${L ? L[11] : ""}`, W / 2, py + 76);
  g.restore(); g.restore();
}

// ---------- empty-lobby showcase: one lit lane behind the "Grab a ball" card ----------
function drawLobbyShowcase() {
  const floor = g.createLinearGradient(0, 80, 0, H);
  floor.addColorStop(0, "#1a2418");
  floor.addColorStop(0.22, "#2c281f");
  floor.addColorStop(1, "#1a1610");
  g.fillStyle = floor;
  g.fillRect(0, 0, W, H);

  const wall = g.createLinearGradient(0, 0, 0, 280);
  wall.addColorStop(0, "#0c1811");
  wall.addColorStop(0.55, "#163022");
  wall.addColorStop(1, "#0e1812");
  g.fillStyle = wall;
  g.fillRect(0, 0, W, 280);

  const G = laneGeo(W / 2, 838, 252, 286, 0, W / 2);
  const deck = G.pt(0, 0.92);

  // warm light from the pinsetter onto the deck
  const glow = g.createRadialGradient(deck[0], deck[1] - 20, 12, deck[0], deck[1], 380);
  glow.addColorStop(0, "rgba(240,169,44,0.5)");
  glow.addColorStop(0.28, "rgba(240,169,44,0.16)");
  glow.addColorStop(1, "rgba(240,169,44,0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, W, 520);

  // receding house walls / side channels
  poly([G.pt(-2.05, -0.24), G.pt(-1.02, -0.24), G.pt(-1.08, 1.04), G.pt(-2.2, 1.04)], "#141c16");
  poly([G.pt(2.05, -0.24), G.pt(1.02, -0.24), G.pt(1.08, 1.04), G.pt(2.2, 1.04)], "#141c16");
  poly([G.pt(-1.02, -0.24), G.pt(-0.86, -0.24), G.pt(-0.9, 1.02), G.pt(-1.08, 1.02)], "#2a2622", 0.85);
  poly([G.pt(1.02, -0.24), G.pt(0.86, -0.24), G.pt(0.9, 1.02), G.pt(1.08, 1.02)], "#2a2622", 0.85);

  // approach boards in front of the foul line
  quad(G, -1.12, 1.12, -0.24, -0.06, "#6a4a28");
  [-0.9, -0.54, -0.18, 0.18, 0.54, 0.9].forEach((s, k) => quad(G, s - 0.16, s + 0.16, -0.24, -0.06, k % 2 ? "#7a5834" : "#5a3a1e", 0.5));

  laneBody(G);
  // extra oil sheen down the heart of the lane
  quad(G, -0.11, 0.11, 0.02, 0.9, "#fae4b6", 0.22);
  for (const t of [0.16, 0.38, 0.6, 0.8]) {
    const [x, y] = G.pt(0, t), sc = G.sc(t) * G.k;
    g.globalAlpha = 0.16;
    g.fillStyle = "#fae4b6";
    g.beginPath();
    g.ellipse(x, y, 52 * sc, 10 * sc, 0, 0, 7);
    g.fill();
    g.globalAlpha = 1;
  }

  // pinsetter hood behind the pin deck so the pins stand on the wood
  const [flX, flY] = G.pt(-1.22, 1.02);
  const [frX] = G.pt(1.22, 1.02);
  const [blX, blY] = G.pt(-1.18, 1.08);
  const [brX] = G.pt(1.18, 1.08);
  const hoodTop = 78;
  poly([[blX - 10, blY], [brX + 10, blY], [brX + 30, hoodTop], [blX - 30, hoodTop]], "#13241a");
  g.strokeStyle = "#f0a92c";
  g.globalAlpha = 0.8;
  g.lineWidth = 2.6;
  g.beginPath();
  g.moveTo(flX, flY);
  g.lineTo(frX, flY);
  g.stroke();
  g.globalAlpha = 1;
  for (const s of [-0.72, -0.36, 0, 0.36, 0.72]) {
    const [lx, ly] = G.pt(s, 1.015), r = 4.2 * G.sc(1.015) * G.k;
    g.fillStyle = "#f0a92c";
    g.beginPath();
    g.arc(lx, ly - 2, r, 0, 7);
    g.fill();
    g.globalAlpha = 0.28;
    g.beginPath();
    g.arc(lx, ly + 6, r * 2.8, 0, 7);
    g.fill();
    g.globalAlpha = 1;
  }

  const pinSc = 0.98 * G.sc(0.95) * G.k;
  for (const i of [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]) {
    const [px, py] = G.pt(S_OF(PINS[i][0]), T_OF(PINS[i][1]));
    drawPin(px, py, pinSc, 0);
  }
  drawBall(G, 0.12, 0.26, "#f0a92c", 1);

  pill(730, 48, 440, 40, "#13241a", "#f0a92c", 2.2);
  g.font = `900 18px ${FONT}`;
  g.textAlign = "center";
  g.fillStyle = "#f0a92c";
  g.fillText("G R A V C A P    L A N E S", 730, 54);

  const vig = g.createRadialGradient(W / 2, H * 0.58, 260, W / 2, H * 0.52, 840);
  vig.addColorStop(0, "rgba(11,22,15,0)");
  vig.addColorStop(1, "rgba(11,22,15,0.38)");
  g.fillStyle = vig;
  g.fillRect(0, 0, W, H);
}

// ---------- frame loop ----------
function lanesToShow() {
  if (state.phase === "lobby") return [...roster.values()].map((p, i) => ({ p, L: null, slot: i }));
  return state.lanes.slice().sort((a, b) => a[11] - b[11]).map((L, i) => ({ p: roster.get(L[0]), L, slot: i })).filter((x) => x.p);
}
function frame() {
  g.clearRect(0, 0, W, H);
  const list = lanesToShow();
  if (state.phase === "lobby" && !list.length) {
    drawLobbyShowcase();
  } else {
    // alley backdrop
    g.fillStyle = "#3a3228"; g.fillRect(0, 0, W, H);
    const wall = g.createLinearGradient(0, 0, 0, 130); wall.addColorStop(0, "#1a2c20"); wall.addColorStop(1, "#0e1812"); g.fillStyle = wall; g.fillRect(0, 0, W, 130);
    const lay = layout(list.length);
    if (lay.big) {
      pill(730, 44, 440, 40, "#13241a", "#f0a92c", 2.2); g.font = `900 18px ${FONT}`; g.textAlign = "center"; g.fillStyle = "#f0a92c"; g.fillText("G R A V C A P    L A N E S", 730, 50);
      g.globalAlpha = 0.85; g.fillStyle = "#0b0a09"; g.fillRect(40, 96, 1380, 28); g.globalAlpha = 1;
    }
    list.forEach((x, i) => drawLane(lay.geos[i], x.L, x.p, { r: lay.r, big: lay.big, slot: i }));
    if (!lay.big) { pickZoom(); drawZoom(); }
  }
  paintClock();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__bowlBusy = () => anims.size; // for the QA script

// ---------- side panel, header, centre cards ----------
const markCls = (mk) => (mk === "X" ? "x" : mk === "/" ? "sp" : "");
function rowHtml(p, L, i) {
  const rank = L ? L[2] : i + 1, game = state.phase !== "lobby";
  const medal = ["#f0a92c", "#c8c4b8", "#c47a3a"][rank - 1];
  const pos = game && medal ? `<span class="pos" style="background:${medal};color:#13241a">${rank}</span>` : `<span class="pos" style="background:transparent;color:#fff;border:2px solid ${p.color}">${rank}</span>`;
  const mk = L ? L[6] : "·", pts = L ? L[1] : "–";
  return `<div class="row${game && rank === 1 && L && L[1] > 0 ? " lead" : ""}${L && L[7] ? " done" : ""}${L && L[8] ? " out" : ""}">${pos}<span class="av"><img src="${face(p)}" alt=""></span><span class="nm">${esc(p.name)}</span><span class="mk ${markCls(mk)}">${esc(mk)}</span><span class="pts">${pts}</span></div>`;
}
let restIdx = 0, restTimer = null;
function paintStandings() {
  const lobby = state.phase === "lobby";
  const list = lobby ? [...roster.values()].map((p) => [p, null]) : state.lanes.map((L) => [roster.get(L[0]), L]).filter(([p]) => p);
  $("stTitle").textContent = lobby ? "On the lanes" : state.phase === "results" ? "Final scores" : "Live scores";
  $("stSub").textContent = lobby ? `${list.length} bowler${list.length === 1 ? "" : "s"}` : state.phase === "results" ? `${FRAMES} frames` : `Frame ${fieldFrame()} of ${FRAMES}`;
  $("rows").innerHTML = list.length ? list.slice(0, 10).map(([p, L], i) => rowHtml(p, L, i)).join("") : `<div class="empty-note">No bowlers yet. Scan the code with your phone camera to grab a lane. Up to 24 bowl at once.</div>`;
  const rest = list.slice(10);
  $("rest").classList.toggle("hidden", !rest.length);
  if (rest.length) { $("restLbl").textContent = `Also bowling · ${rest.length} more`; $("restRows").innerHTML = rest.map(([p, L], i) => rowHtml(p, L, i + 10)).join(""); scrollRest(); }
}
function scrollRest() {
  if (restTimer) return;
  restTimer = setInterval(() => { const rows = $("restRows").children.length; restIdx = rows <= 3 ? 0 : (restIdx + 3) % rows;
    $("restRows").style.transform = `translateY(${-restIdx * 30}px)`; if (!rows) { clearInterval(restTimer); restTimer = null; } }, 3000);
}
function fieldFrame() { // the frame the slowest active bowler is on (the game ends when everyone has bowled 10)
  const act = state.lanes.filter((L) => !L[7] && !L[8]);
  return act.length ? Math.min(...act.map((L) => L[3])) + 1 : FRAMES;
}
function paintTop() {
  const ph = state.phase, pill = $("pill");
  pill.classList.toggle("lobby", ph !== "game");
  pill.querySelector("span").textContent = ph === "game" ? "Live game" : ph === "countdown" ? "Get ready" : ph === "results" ? "Final scores" : "Lanes open";
  const fr = ph === "game" ? fieldFrame() : ph === "results" ? FRAMES : 0;
  $("frTxt").textContent = fr ? String(fr) : "–"; $("frArc").style.strokeDashoffset = String(251.2 * (1 - fr / FRAMES));
  const lead = state.lanes[0] && roster.get(state.lanes[0][0]);
  if (ph === "game") { $("rndB").textContent = `Frame ${fr} of ${FRAMES}`; $("rndS").textContent = lead && state.lanes[0][1] > 0 ? `Leader · ${lead.name} · ${state.lanes[0][1]}` : "Everyone bowls at once"; }
  else if (ph === "results") { $("rndB").textContent = "Game over"; $("rndS").textContent = lead ? `${lead.name} wins with ${state.lanes[0][1]}` : ""; }
  else if (ph === "countdown") { $("rndB").textContent = "Get ready"; $("rndS").textContent = `${state.lanes.length} bowler${state.lanes.length === 1 ? "" : "s"} on the lanes`; }
  else { $("rndB").textContent = roster.size ? "Lanes filling up" : "Grab a ball"; $("rndS").textContent = "Up to 24 bowlers at once"; }
  $("spots").textContent = `${Math.max(0, state.max - state.count)} spots open`;
}
function paintCenter() {
  const ph = state.phase, el = $("center"), n = roster.size;
  if (ph === "lobby") el.innerHTML = n ? "" : `<div class="card"><h2>Grab a ball, <em>scan to bowl</em></h2><p>Turn your phone to aim, hold Speed and let go to roll. Up to 24 bowlers at once.</p></div>`;
  else if (ph === "results") {
    const top = state.lanes.slice(0, 3).map((L) => [roster.get(L[0]), L]).filter(([p]) => p);
    const order = [top[1], top[0], top[2]].filter(Boolean);
    el.innerHTML = top.length ? `<div class="card"><h2>Game over! <em>${esc(top[0][0].name)}</em> wins</h2><div class="podium">${order.map(([p, L]) => `<div class="pl"><div class="face" style="background-image:url('${face(p)}')"></div><b>#${L[2]} ${esc(p.name)}</b><span class="sc">${L[1]}</span></div>`).join("")}</div></div>` : "";
  } else if (ph === "game") el.innerHTML = "";
}
function paintClock() {
  const t = now(), ph = state.phase;
  if (ph === "lobby") { $("nextK").textContent = roster.size ? "Game starts in" : "Your selfie"; setClock(roster.size && state.ends ? fmtClock(state.ends - t) : "", roster.size ? "" : `Follows you<small>to every GravCap game</small>`); }
  else if (ph === "countdown") { $("nextK").textContent = "First ball in"; setClock(fmtClock(state.ends - t));
    const s = Math.ceil((state.ends - t) / 1000); const html = `<div class="count">${s > 0 ? s : "BOWL!"}</div>`; if ($("center").dataset.c !== html) { $("center").dataset.c = html; $("center").innerHTML = html; } return; }
  else if (ph === "game") { if (state.lateJoin) { $("nextK").textContent = "Still time to join"; setClock(fmtClock(state.start + 120e3 - t)); } else { $("nextK").textContent = "Your selfie"; setClock("", `Follows you<small>to every GravCap game</small>`); } }
  else if (ph === "results") { $("nextK").textContent = "Next game in"; setClock(fmtClock(state.ends - t)); }
  if ($("center").dataset.c) { $("center").dataset.c = ""; paintCenter(); }
}
function setClock(big, html) { const el = $("clock"), v = big ? `B${big}` : `H${html}`; if (el.dataset.v === v) return; el.dataset.v = v; el.className = big ? "clock big" : "clock"; el.innerHTML = big ? esc(big) : html; }

let momentTimer = null;
function moment(m) {
  const p = roster.get(m.id); if (!p) return;
  const show = () => {
    const el = $("moment");
    el.querySelector(".face").style.backgroundImage = `url('${face(p)}')`;
    el.querySelector(".k").textContent = m.kind === "lead" ? "New leader" : "Winner!";
    el.querySelector(".n").innerHTML = `${esc(p.name)}<small>${m.total}</small>`;
    el.classList.toggle("low", state.lanes.length > 8); el.classList.add("show"); clearTimeout(momentTimer); momentTimer = setTimeout(() => el.classList.remove("show"), 2800);
  };
  show(); // the server sends lead changes when the ball that caused it reaches the pins
}

let ws, retry = 500;
function connect() {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/bowl/${encodeURIComponent(room)}?role=tv`);
  ws.onopen = () => { startPing(ws); retry = 500; $("conn").classList.add("hidden"); };
  ws.onmessage = (e) => {
    if (e.data === "pong") { lastPong = Date.now(); return; }
    const m = JSON.parse(e.data);
    if (m.t === "roster") { roster.clear(); for (const p of m.players) roster.set(p.id, p); paintStandings(); paintCenter(); }
    else if (m.t === "state") { const prev = state.phase; state = m; off = m.now - Date.now(); if (prev !== m.phase && m.phase !== "game") anims.clear(); paintStandings(); paintTop(); if (prev !== m.phase || m.phase !== "game") paintCenter(); }
    else if (m.t === "roll") { const late = Math.max(0, now() - m.at); if (late < m.dur + 1500) { anims.set(m.id, { m, t0: performance.now() - late }); if ((m.strike || m.spare) && state.lanes.length > 8) queueZoom(m); } }
    else if (m.t === "moment") moment(m);
  };
  ws.onclose = () => { $("conn").classList.remove("hidden"); setTimeout(connect, retry); retry = Math.min(8000, retry * 2); };
}
paintStandings();
paintTop();
paintCenter();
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
