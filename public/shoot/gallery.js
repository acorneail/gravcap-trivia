// GravCap Fair Shot: shared scene list, target motion, hit testing and canvas drawing.
// The ShootRoom Durable Object, the TV and the phones all use this so a shot is judged the same everywhere.
export const MAX_PLAYERS = 24;
export const ROUNDS = 3, SCENES_PER_ROUND = 6, SCENE_MS = 10e3, TRANSITION_MS = 1200, SHOT_COOLDOWN = 420;
export const FIELD = { w: 1180, h: 820 };
export const COLORS = [
  ["#ff6b9d", "#ffd0e0"], ["#7cba3d", "#d6f0b4"], ["#4db2e0", "#cdeeff"], ["#e2553f", "#ffc9bd"], ["#a07ce0", "#e4d8ff"], ["#2fbfa0", "#c4f3e8"],
  ["#f07a2c", "#ffd8bd"], ["#f0a92c", "#fae4b6"], ["#e04d9a", "#ffd0ea"], ["#5a8cf0", "#d4e2ff"],
  ["#9bd14a", "#e6f6c8"], ["#d4553f", "#f8c8bc"], ["#38c4d8", "#c9f2f8"], ["#c27a3a", "#f3d8bd"], ["#b0b8c0", "#eef1f4"], ["#f2b8c6", "#fff0f4"],
  ["#6fd08c", "#d2f5dc"], ["#ffcd5a", "#fff1c8"], ["#8f6ad8", "#e2d6fb"], ["#3fa7a0", "#cdeeea"], ["#e8905a", "#fde0cc"], ["#7f9cc0", "#dfe8f4"],
  ["#c4a882", "#f1e6d2"], ["#e0d040", "#fff6b8"],
];

export const SCENES = [
  { id: "tap-wall", name: "Tap Wall" },
  { id: "hop-yard", name: "Hop Yard" },
  { id: "pretzel", name: "Pretzel Stand" },
  { id: "cellar", name: "The Cellar" },
  { id: "can-alley", name: "Can Alley" },
  { id: "garden", name: "Beer Garden" },
];

export const sceneAt = (i) => SCENES[((i % SCENES.length) + SCENES.length) % SCENES.length];
export const nextScene = (i) => sceneAt(i + 1);

export function mulberry32(a) {
  let t = a >>> 0;
  return () => { t |= 0; t = (t + 0x6d2b79f5) | 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}
export const hashSeed = (...xs) => xs.reduce((h, x) => ((h << 5) - h + (typeof x === "string" ? [...x].reduce((a, c) => a + c.charCodeAt(0), 0) : (x | 0))) | 0, 2166136261) >>> 0;

// Target catalogues per scene. Motion: bob (vertical), swing (pendulum), drift (horizontal wrap), float (lissajous), leap (bounce).
// x,y are 0-1 in the playfield; r is radius in field pixels; pts is the score for a hit.
const KINDS = {
  barrel:  { pts: 100,  r: 54 },
  pint:    { pts: 150,  r: 28 },
  can:     { pts: 250,  r: 22 },
  pretzel: { pts: 300,  r: 32 },
  stein:   { pts: 500,  r: 34 },
  hop:     { pts: 750,  r: 28 },
  cap:     { pts: 1000, r: 18 },
  goldhop: { pts: 1500, r: 30 },
  drop:    { pts: 2500, r: 16 },
};

function pack(kind, x, y, motion, amp = 1, spd = 1, extra = {}) {
  const k = KINDS[kind];
  return { kind, pts: extra.pts || k.pts, r: (extra.r || k.r) * (extra.scale || 1), x, y, motion, amp, spd, rot: extra.rot || 0, ...extra };
}

const LAYOUTS = {
  "tap-wall": (rnd) => [
    pack("barrel",  0.14, 0.78, "still", 0, 0, { scale: 1.05 }),
    pack("pint",    0.32, 0.72, "bob", 0.04, 1.1),
    pack("can",     0.44, 0.58, "bob", 0.06, 1.4, { rot: -10 }),
    pack("pretzel", 0.18, 0.28, "swing", 0.08, 0.9, { rot: 24 }),
    pack("stein",   0.62, 0.62, "bob", 0.05, 1.0, { rot: -8 }),
    pack("hop",     0.72, 0.36, "swing", 0.07, 1.15),
    pack("cap",     0.52, 0.22, "float", 0.10, 1.3, { rot: -20 }),
    pack("drop",    0.28, 0.16, "float", 0.12, 1.6),
    pack("pint",    0.86, 0.70, "bob", 0.05, 0.9),
    pack("can",     0.80, 0.30, "drift", 0.0, 0.7, { rot: 8 }),
  ],
  "hop-yard": (rnd) => [
    pack("hop",     0.22, 0.55, "swing", 0.10, 0.85),
    pack("hop",     0.40, 0.38, "swing", 0.12, 1.05),
    pack("goldhop", 0.58, 0.28, "swing", 0.10, 0.95),
    pack("hop",     0.74, 0.48, "swing", 0.11, 1.2),
    pack("cap",     0.34, 0.78, "float", 0.08, 1.4, { rot: 16 }),
    pack("stein",   0.16, 0.72, "bob", 0.04, 0.8, { rot: 8 }),
    pack("drop",    0.86, 0.22, "float", 0.14, 1.7),
    pack("hop",     0.88, 0.66, "bob", 0.06, 1.0),
    pack("can",     0.08, 0.36, "drift", 0, 0.65),
  ],
  "pretzel": (rnd) => [
    pack("pretzel", 0.20, 0.40, "swing", 0.10, 1.0, { rot: 20 }),
    pack("pretzel", 0.48, 0.28, "swing", 0.12, 1.2, { rot: -16 }),
    pack("pretzel", 0.34, 0.62, "bob", 0.05, 0.9, { rot: 8 }),
    pack("stein",   0.70, 0.58, "bob", 0.06, 1.1, { rot: -12 }),
    pack("pint",    0.86, 0.72, "bob", 0.04, 1.0),
    pack("cap",     0.62, 0.22, "float", 0.11, 1.5, { rot: 25 }),
    pack("barrel",  0.16, 0.82, "still", 0, 0, { scale: 0.85 }),
    pack("drop",    0.80, 0.24, "float", 0.13, 1.6),
    pack("can",     0.54, 0.78, "drift", 0, 0.8, { rot: -6 }),
  ],
  "cellar": (rnd) => [
    pack("barrel",  0.20, 0.70, "drift", 0, 0.45, { scale: 1 }),
    pack("barrel",  0.55, 0.78, "still", 0, 0, { scale: 0.8 }),
    pack("barrel",  0.82, 0.66, "bob", 0.03, 0.7, { scale: 0.7 }),
    pack("cap",     0.38, 0.36, "float", 0.12, 1.3, { rot: -30 }),
    pack("cap",     0.68, 0.28, "float", 0.10, 1.5, { rot: 18 }),
    pack("stein",   0.48, 0.50, "bob", 0.07, 1.1),
    pack("drop",    0.16, 0.22, "float", 0.14, 1.8),
    pack("pint",    0.88, 0.38, "swing", 0.08, 1.0),
    pack("can",     0.30, 0.48, "leap", 0.16, 1.2, { rot: 10 }),
  ],
  "can-alley": (rnd) => [
    pack("can", 0.14, 0.30, "leap", 0.18, 1.3, { rot: -8 }),
    pack("can", 0.30, 0.58, "drift", 0, 0.9, { rot: 12 }),
    pack("can", 0.48, 0.36, "bob", 0.10, 1.5, { rot: -4 }),
    pack("can", 0.64, 0.70, "leap", 0.14, 1.1, { rot: 16 }),
    pack("can", 0.80, 0.28, "drift", 0, 1.1, { rot: -14 }),
    pack("can", 0.22, 0.80, "bob", 0.06, 0.9, { rot: 6 }),
    pack("cap", 0.56, 0.18, "float", 0.12, 1.6, { rot: 22 }),
    pack("drop", 0.88, 0.54, "float", 0.11, 1.7),
    pack("stein", 0.40, 0.82, "still", 0, 0, { rot: -6 }),
    pack("hop", 0.72, 0.48, "swing", 0.09, 1.0),
  ],
  "garden": (rnd) => [
    pack("stein",   0.18, 0.68, "bob", 0.05, 0.9, { rot: 8 }),
    pack("stein",   0.42, 0.58, "bob", 0.06, 1.1, { rot: -10 }),
    pack("hop",     0.30, 0.30, "swing", 0.10, 1.0),
    pack("goldhop", 0.62, 0.32, "swing", 0.11, 1.15),
    pack("pint",    0.78, 0.70, "bob", 0.04, 1.0),
    pack("pretzel", 0.88, 0.40, "swing", 0.09, 0.95, { rot: 18 }),
    pack("cap",     0.50, 0.18, "float", 0.12, 1.4, { rot: -15 }),
    pack("drop",    0.14, 0.22, "float", 0.13, 1.65),
    pack("barrel",  0.70, 0.84, "still", 0, 0, { scale: 0.7 }),
    pack("can",     0.28, 0.84, "drift", 0, 0.7, { rot: 8 }),
  ],
};

/** Build the target list for one scene of one game. Positions are deterministic from the game number. */
export function makeTargets(gameNo, sceneIndex) {
  const scene = sceneAt(sceneIndex);
  const rnd = mulberry32(hashSeed(gameNo, scene.id, sceneIndex, 77));
  const base = LAYOUTS[scene.id](rnd);
  return base.map((t, i) => {
    const jitter = 0.03;
    return {
      ...t,
      id: `${scene.id}-${i}`,
      x: Math.max(0.06, Math.min(0.94, t.x + (t.motion === "still" ? 0 : (rnd() - 0.5) * jitter))),
      y: Math.max(0.10, Math.min(0.90, t.y + (t.motion === "still" ? 0 : (rnd() - 0.5) * jitter))),
      phase: rnd() * Math.PI * 2,
    };
  });
}

/** Field-pixel position of a target `elapsed` ms into the 10-second scene. */
export function targetPos(t, elapsed) {
  const s = elapsed / 1000, w = FIELD.w, h = FIELD.h;
  let x = t.x * w, y = t.y * h;
  const a = t.amp || 0, sp = t.spd || 1, ph = t.phase || 0;
  if (t.motion === "bob") y += Math.sin(s * 2.2 * sp + ph) * a * h;
  else if (t.motion === "swing") { x += Math.sin(s * 1.6 * sp + ph) * a * w; y += Math.abs(Math.sin(s * 1.6 * sp + ph)) * a * 0.25 * h; }
  else if (t.motion === "drift") { x = ((t.x + s * 0.08 * sp) % 1.2 - 0.1) * w; y += Math.sin(s * 1.4 * sp + ph) * 0.03 * h; }
  else if (t.motion === "float") { x += Math.sin(s * 1.5 * sp + ph) * a * w; y += Math.cos(s * 1.9 * sp + ph * 0.7) * a * h; }
  else if (t.motion === "leap") { const u = (s * sp + ph) % 1.6; const k = u < 0.8 ? u / 0.8 : 0; y -= Math.sin(k * Math.PI) * a * h; x += Math.sin(s * 0.8 * sp + ph) * 0.04 * w; }
  return { x, y, r: t.r, rot: (t.rot || 0) + (t.motion === "float" || t.kind === "cap" ? Math.sin(s * 2 + ph) * 12 : 0) };
}

export function streakBonus(base, streak) {
  if (streak < 2) return 0;
  return 50 * Math.min(streak - 1, 6);
}

/** Aim (ax, ay) is in 0-1 field coordinates. Returns the closest unhit target under the reticle, or null. */
export function hitTest(targets, elapsed, ax, ay, hitIds) {
  const px = ax * FIELD.w, py = ay * FIELD.h;
  let best = null, bestD = Infinity;
  for (const t of targets) {
    if (hitIds && hitIds.has(t.id)) continue;
    const p = targetPos(t, elapsed);
    const d = Math.hypot(px - p.x, py - p.y);
    const grace = p.r * 1.22;
    if (d <= grace && d < bestD) { best = t; bestD = d; }
  }
  return best;
}

// ---------------- canvas drawing ----------------
function el(ctx, cx, cy, rx, ry, fill, a = 1) { ctx.save(); ctx.globalAlpha = a; ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); ctx.restore(); }
function rndPath() {} // placeholder kept out of bundle noise

export function ptsBadge(ctx, x, y, pts, scale = 1) {
  const label = String(pts), w = (36 + label.length * 10) * scale, h = 22 * scale;
  ctx.save(); ctx.translate(x, y);
  ctx.beginPath(); roundRect(ctx, -w / 2, -h / 2, w, h, h / 2);
  ctx.fillStyle = "#13241a"; ctx.fill(); ctx.strokeStyle = "#f0a92c"; ctx.lineWidth = 1.6 * scale; ctx.stroke();
  ctx.fillStyle = "#f0a92c"; ctx.font = `900 ${13 * scale}px "Nunito", "Trebuchet MS", sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(label, 0, 0.5); ctx.restore();
}
function roundRect(ctx, x, y, w, h, r) { const rr = Math.min(r, w / 2, h / 2); ctx.moveTo(x + rr, y); ctx.arcTo(x + w, y, x + w, y + h, rr); ctx.arcTo(x + w, y + h, x, y + h, rr); ctx.arcTo(x, y + h, x, y, rr); ctx.arcTo(x, y, x + w, y, rr); ctx.closePath(); }

function drawBarrel(ctx, s) {
  ctx.scale(s, s);
  el(ctx, 6, 92, 78, 16, "rgba(0,0,0,.35)");
  ctx.beginPath(); ctx.moveTo(-68, -10); ctx.bezierCurveTo(-72, -70, -60, -100, 0, -102); ctx.bezierCurveTo(60, -100, 72, -70, 68, -10); ctx.bezierCurveTo(66, 70, 50, 96, 0, 98); ctx.bezierCurveTo(-50, 96, -66, 70, -68, -10); ctx.fillStyle = "#6b4428"; ctx.fill();
  ctx.beginPath(); ctx.moveTo(-54, -8); ctx.bezierCurveTo(-58, -64, -46, -90, 0, -92); ctx.bezierCurveTo(20, -91, 36, -80, 46, -50); ctx.fillStyle = "rgba(138,90,50,.55)"; ctx.fill();
  ctx.strokeStyle = "rgba(74,46,24,.55)"; ctx.lineWidth = 2;
  for (const [a, b, c] of [[-40, -96, 96], [-14, -102, 98], [14, -102, 98], [40, -96, 96]]) { ctx.beginPath(); ctx.moveTo(a, b); ctx.bezierCurveTo(a - 4 * Math.sign(a || 1), -20, a - 4 * Math.sign(a || 1), 40, a * 0.95, c); ctx.stroke(); }
  ctx.strokeStyle = "#c4a468"; ctx.lineWidth = 7; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(-70, -8); ctx.bezierCurveTo(-30, -18, 30, -18, 70, -8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-68, 42); ctx.bezierCurveTo(-28, 54, 28, 54, 68, 42); ctx.stroke();
  // bullseye
  el(ctx, 0, 8, 36, 36, "#f7f6f2"); el(ctx, 0, 8, 26, 26, "#d4553f"); el(ctx, 0, 8, 16, 16, "#f7f6f2"); el(ctx, 0, 8, 7, 7, "#d4553f");
}
function drawPint(ctx, s) {
  ctx.scale(s, s);
  el(ctx, 2, 64, 28, 10, "rgba(0,0,0,.3)");
  // glass silhouette
  ctx.beginPath(); ctx.moveTo(-20, -44); ctx.lineTo(-24, 46); ctx.quadraticCurveTo(0, 60, 24, 46); ctx.lineTo(20, -44); ctx.closePath();
  ctx.fillStyle = "rgba(210, 230, 225, 0.28)"; ctx.fill();
  // beer
  ctx.beginPath(); ctx.moveTo(-19, -16); ctx.lineTo(-23, 44); ctx.quadraticCurveTo(0, 56, 23, 44); ctx.lineTo(19, -16); ctx.closePath();
  const beer = ctx.createLinearGradient(-20, -16, 24, 50); beer.addColorStop(0, "#f0c45a"); beer.addColorStop(1, "#c47a18"); ctx.fillStyle = beer; ctx.fill();
  // foam head
  ctx.beginPath(); ctx.moveTo(-19.5, -16); ctx.quadraticCurveTo(0, -6, 19.5, -16); ctx.lineTo(19, -34); ctx.quadraticCurveTo(0, -42, -19, -34); ctx.closePath(); ctx.fillStyle = "#f7f4ea"; ctx.fill();
  el(ctx, -10, -36, 6, 5, "#fff"); el(ctx, 8, -34, 5, 4, "#fff"); el(ctx, 0, -40, 7, 5, "#fff");
  // glass rim and highlight
  ctx.beginPath(); ctx.moveTo(-20, -44); ctx.lineTo(-24, 46); ctx.quadraticCurveTo(0, 60, 24, 46); ctx.lineTo(20, -44);
  ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-12, -28); ctx.lineTo(-15, 28); ctx.strokeStyle = "rgba(255,255,255,.7)"; ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.stroke();
  el(ctx, 0, 14, 11, 11, "#d4553f"); el(ctx, 0, 14, 5, 5, "#f7f6f2");
}
function drawCan(ctx, s, exploding) {
  ctx.scale(s, s);
  el(ctx, 2, 52, 22, 8, "rgba(0,0,0,.3)");
  ctx.beginPath(); roundRect(ctx, -18, -36, 36, 72, 8); ctx.fillStyle = "#2f6b46"; ctx.fill();
  ctx.fillStyle = "#f0a92c"; ctx.fillRect(-18, -8, 36, 18);
  ctx.fillStyle = "#13241a"; ctx.font = "900 9px Nunito,sans-serif"; ctx.textAlign = "center"; ctx.fillText("HOUSE", 0, 5);
  ctx.beginPath(); ctx.ellipse(0, -36, 16, 6, 0, 0, Math.PI * 2); ctx.fillStyle = "#c4a468"; ctx.fill();
  if (exploding) { ctx.strokeStyle = "#f0a92c"; ctx.lineWidth = 2; for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 20, Math.sin(a) * 20); ctx.lineTo(Math.cos(a) * 34, Math.sin(a) * 34); ctx.stroke(); } }
}
function drawPretzel(ctx, s) {
  ctx.scale(s, s);
  el(ctx, 4, 40, 36, 12, "rgba(0,0,0,.28)");
  ctx.strokeStyle = "#c47a38"; ctx.lineWidth = 16; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath(); ctx.moveTo(-28, 8); ctx.bezierCurveTo(-48, -36, 48, -36, 28, 8); ctx.bezierCurveTo(48, 36, 0, 44, 0, 16); ctx.bezierCurveTo(0, 44, -48, 36, -28, 8); ctx.stroke();
  ctx.strokeStyle = "#8a4e22"; ctx.lineWidth = 3.2;
  ctx.beginPath(); ctx.moveTo(-22, 8); ctx.bezierCurveTo(-38, 28, -12, 42, 0, 28); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(22, 8); ctx.bezierCurveTo(38, 28, 16, 42, 0, 28); ctx.stroke();
  ctx.fillStyle = "#f7f6f2"; for (const [x, y] of [[-16, -10], [16, -10], [0, 6], [-8, 16], [8, 16]]) { ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill(); }
}
function drawStein(ctx, s) {
  ctx.scale(s, s);
  el(ctx, 2, 62, 34, 11, "rgba(0,0,0,.3)");
  ctx.beginPath(); ctx.moveTo(-24, -16); ctx.lineTo(-20, 48); ctx.quadraticCurveTo(0, 58, 20, 48); ctx.lineTo(24, -16); ctx.closePath(); ctx.fillStyle = "#8a5a32"; ctx.fill();
  ctx.strokeStyle = "#c4a468"; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-24, 8); ctx.lineTo(24, 8); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-23, 28); ctx.lineTo(23, 28); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(22, -6); ctx.bezierCurveTo(50, -6, 50, 36, 20, 38); ctx.strokeStyle = "#c4a468"; ctx.lineWidth = 7; ctx.stroke();
  ctx.fillStyle = "rgba(232,212,138,.95)"; ctx.fillRect(-20, -16, 40, 22);
  ctx.beginPath(); ctx.moveTo(-18, -18); ctx.quadraticCurveTo(0, -32, 16, -18); ctx.fillStyle = "#fff"; ctx.fill();
  el(ctx, 0, 18, 9, 9, "#d4553f");
}
function drawHop(ctx, s, gold) {
  ctx.scale(s, s);
  const body = gold ? "#c7a436" : "#5a8c3a", leaf = gold ? "#f0a92c" : "#7cba3d", dark = gold ? "#8a7020" : "#3a5c26";
  el(ctx, 2, 48, 28, 10, "rgba(0,0,0,.28)");
  ctx.beginPath(); ctx.moveTo(0, -40); ctx.bezierCurveTo(28, -20, 30, 16, 0, 44); ctx.bezierCurveTo(-30, 16, -28, -20, 0, -40); ctx.fillStyle = body; ctx.fill();
  ctx.strokeStyle = dark; ctx.lineWidth = 1.4;
  for (const y of [-18, -4, 10, 24]) { ctx.beginPath(); ctx.moveTo(-16, y); ctx.quadraticCurveTo(0, y + 8, 16, y); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(0, -40); ctx.lineTo(0, -52); ctx.strokeStyle = dark; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(-10, -46, 10, 5, -0.6, 0, Math.PI * 2); ctx.ellipse(10, -48, 10, 5, 0.6, 0, Math.PI * 2); ctx.fillStyle = leaf; ctx.fill();
  if (gold) { ctx.fillStyle = "#fff6b8"; ctx.font = "900 11px Nunito,sans-serif"; ctx.textAlign = "center"; ctx.fillText("★", 0, 8); }
}
function drawCap(ctx, s) {
  ctx.scale(s, s);
  el(ctx, 2, 22, 20, 7, "rgba(0,0,0,.3)");
  ctx.beginPath(); ctx.ellipse(0, 4, 18, 18, 0, 0, Math.PI * 2); ctx.fillStyle = "#f0a92c"; ctx.fill(); ctx.strokeStyle = "#d69018"; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(0, 2, 11, 11, 0, 0, Math.PI * 2); ctx.fillStyle = "#13241a"; ctx.fill();
  ctx.fillStyle = "#f0a92c"; ctx.font = "900 9px Nunito,sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("GC", 0, 2.5);
}
function drawDrop(ctx, s) {
  ctx.scale(s, s);
  el(ctx, 2, 18, 14, 6, "rgba(0,0,0,.3)");
  ctx.beginPath(); ctx.moveTo(0, -18); ctx.bezierCurveTo(16, -4, 14, 16, 0, 18); ctx.bezierCurveTo(-14, 16, -16, -4, 0, -18); ctx.fillStyle = "#f0a92c"; ctx.fill(); ctx.strokeStyle = "#fff6b8"; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = "rgba(255,246,184,.85)"; ctx.beginPath(); ctx.ellipse(-4, -4, 4, 6, -0.4, 0, Math.PI * 2); ctx.fill();
}

const DRAW = { barrel: drawBarrel, pint: drawPint, can: (c, s) => drawCan(c, s, false), pretzel: drawPretzel, stein: drawStein, hop: (c, s) => drawHop(c, s, false), goldhop: (c, s) => drawHop(c, s, true), cap: drawCap, drop: drawDrop };

export function drawTarget(ctx, t, p, hidePts = false) {
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate((p.rot || 0) * Math.PI / 180);
  const fn = DRAW[t.kind] || drawCap;
  const scale = (t.r / (KINDS[t.kind]?.r || 24));
  fn(ctx, scale);
  ctx.restore();
  if (!hidePts) ptsBadge(ctx, p.x, p.y + p.r + 16, t.pts, 1);
}

export function drawPop(ctx, x, y, pts, color, life) {
  const k = Math.max(0, Math.min(1, life));
  ctx.save(); ctx.translate(x, y - (1 - k) * 40); ctx.globalAlpha = k;
  ctx.fillStyle = color || "#ff6b9d"; ctx.font = "900 42px Nunito,sans-serif"; ctx.textAlign = "center";
  ctx.strokeStyle = "#13241a"; ctx.lineWidth = 6; ctx.strokeText(`+${pts}`, 0, 0); ctx.fillText(`+${pts}`, 0, 0);
  ctx.restore();
}

export function drawReticle(ctx, x, y, color, scale = 1) {
  ctx.save(); ctx.translate(x, y); ctx.strokeStyle = color; ctx.lineWidth = 3.2 * scale; ctx.lineCap = "round";
  const r = 28 * scale;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 5 * scale, 0, Math.PI * 2); ctx.stroke();
  for (const a of [0, 90, 180, 270]) { const rad = a * Math.PI / 180; ctx.beginPath(); ctx.moveTo(Math.cos(rad) * 10 * scale, Math.sin(rad) * 10 * scale); ctx.lineTo(Math.cos(rad) * 22 * scale, Math.sin(rad) * 22 * scale); ctx.stroke(); }
  ctx.restore();
}

function plankFloor(ctx, x0, x1, y0, y1) {
  ctx.fillStyle = "#3a2818"; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  for (let i = 0, y = y0; y < y1; i++, y += 22) { ctx.fillStyle = i % 2 ? "#4a3420" : "#3f2d1c"; ctx.fillRect(x0, y, x1 - x0, 22); ctx.strokeStyle = "rgba(0,0,0,.18)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x0, y + 22); ctx.lineTo(x1, y + 22); ctx.stroke(); }
}
function stringLights(ctx, y, x0, x1, n = 16, sag = 36) {
  ctx.save(); ctx.strokeStyle = "#c4a468"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0, y);
  const mid = (x0 + x1) / 2; ctx.quadraticCurveTo(mid, y + sag, x1, y); ctx.stroke();
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), x = x0 + (x1 - x0) * t, yy = y + sag * 4 * t * (1 - t);
    ctx.beginPath(); ctx.ellipse(x, yy + 8, 5, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = ["#f0a92c", "#ff6b9d", "#7cba3d", "#4db2e0"][i % 4]; ctx.fill();
  }
  ctx.restore();
}
function woodSign(ctx, x, y, text, rot = -8) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot * Math.PI / 180);
  const w = Math.max(120, text.length * 14 + 36), h = 36;
  ctx.fillStyle = "#5a3a1e"; ctx.beginPath(); roundRect(ctx, -w / 2, -h / 2, w, h, 6); ctx.fill(); ctx.strokeStyle = "#c4a468"; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = "#fae4b6"; ctx.font = "900 16px Nunito,sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text.toUpperCase(), 0, 1);
  ctx.restore();
}
function bunting(ctx, w) {
  const colors = ["#d4553f", "#f0a92c", "#7cba3d", "#4db2e0", "#c4a468"];
  for (let i = 0, x = 20; x < w; i++, x += 48) {
    ctx.beginPath(); ctx.moveTo(x, 8); ctx.lineTo(x + 40, 8); ctx.lineTo(x + 20, 36); ctx.closePath(); ctx.fillStyle = colors[i % colors.length]; ctx.fill();
  }
  ctx.strokeStyle = "#c4a468"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(w, 8); ctx.stroke();
}

function tapWallBg(ctx, w, h) {
  // sunset window + wooden interior
  ctx.fillStyle = "#24301c"; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#3a2a1a"; ctx.fillRect(0, 0, w, 90);
  bunting(ctx, w); stringLights(ctx, 70, 30, w - 30, 18, 28);
  // window with a sunset and a little barn, like the approved Fair Shot mockup
  ctx.save(); ctx.translate(90, 160);
  ctx.fillStyle = "#2a1c10"; ctx.fillRect(-74, -74, 168, 148);
  const sky = ctx.createLinearGradient(0, -62, 0, 62);
  sky.addColorStop(0, "#f8c27a"); sky.addColorStop(0.45, "#e07a4a"); sky.addColorStop(1, "#6a3a4a");
  ctx.fillStyle = sky; ctx.fillRect(-62, -62, 144, 124);
  ctx.beginPath(); ctx.arc(18, 16, 22, 0, Math.PI * 2); ctx.fillStyle = "#f0a92c"; ctx.fill();
  ctx.fillStyle = "#3a2a18"; ctx.beginPath(); ctx.moveTo(-62, 62); ctx.quadraticCurveTo(8, 18, 82, 62); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#2a1c10";
  ctx.beginPath(); ctx.moveTo(26, 62); ctx.lineTo(26, 28); ctx.lineTo(40, 12); ctx.lineTo(54, 28); ctx.lineTo(54, 62); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#3a2a14"; ctx.fillRect(-6, -62, 10, 124); ctx.fillRect(-62, -6, 144, 10);
  ctx.restore();
  // tap board
  ctx.fillStyle = "#4a3020"; ctx.beginPath(); roundRect(ctx, 430, 150, 260, 90, 8); ctx.fill(); ctx.strokeStyle = "#c4a468"; ctx.lineWidth = 3; ctx.stroke();
  const tapColors = ["#f0a92c", "#7cba3d", "#c4a882", "#e2553f", "#4db2e0"];
  for (let i = 0; i < 5; i++) {
    const x = 470 + i * 44, y = 200;
    ctx.fillStyle = "#c4a468"; ctx.fillRect(x - 3, y - 36, 6, 28);
    ctx.beginPath(); ctx.ellipse(x, y - 36, 8, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = tapColors[i]; ctx.beginPath(); ctx.ellipse(x, y, 10, 10, 0, 0, Math.PI * 2); ctx.fill();
  }
  woodSign(ctx, 220, 240, "The Midway", -8);
  plankFloor(ctx, 0, w, 620, h);
}
function hopYardBg(ctx, w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "#87a7c8"); g.addColorStop(0.45, "#c5d6a8"); g.addColorStop(1, "#3a5c26");
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#6f8f3a"; ctx.fillRect(0, h * 0.42, w, h);
  // trellis poles and vines
  for (const x of [160, 340, 520, 700, 880, 1060]) {
    ctx.fillStyle = "#5a3a1e"; ctx.fillRect(x - 7, 80, 14, h - 80);
    ctx.strokeStyle = "#3a5c26"; ctx.lineWidth = 3;
    for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.moveTo(x, 120 + i * 80); ctx.quadraticCurveTo(x + (i % 2 ? 40 : -40), 160 + i * 80, x, 200 + i * 80); ctx.stroke(); }
  }
  woodSign(ctx, w / 2, 70, "Hop Yard", 0);
  // grass tufts
  ctx.fillStyle = "#2f4a1c";
  for (let x = 20; x < w; x += 40) { ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x + 8, h - 18 - (x % 14)); ctx.lineTo(x + 16, h); ctx.fill(); }
}
function pretzelBg(ctx, w, h) {
  ctx.fillStyle = "#2a1c14"; ctx.fillRect(0, 0, w, h);
  bunting(ctx, w); stringLights(ctx, 80, 20, w - 20, 16, 30);
  ctx.fillStyle = "#4a3020"; ctx.fillRect(0, 120, w, 16);
  woodSign(ctx, 200, 200, "Pretzel Stand", -6);
  // cart
  ctx.fillStyle = "#6b4428"; ctx.beginPath(); roundRect(ctx, 700, 400, 320, 200, 8); ctx.fill();
  ctx.strokeStyle = "#c4a468"; ctx.lineWidth = 4; ctx.stroke();
  el(ctx, 760, 620, 40, 40, "#1a120c"); el(ctx, 980, 620, 40, 40, "#1a120c");
  el(ctx, 760, 620, 22, 22, "#c4a468"); el(ctx, 980, 620, 22, 22, "#c4a468");
  plankFloor(ctx, 0, w, 640, h);
}
function cellarBg(ctx, w, h) {
  ctx.fillStyle = "#1a120c"; ctx.fillRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "#2a1c14"); g.addColorStop(1, "#0e0a08"); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // stone arches
  ctx.strokeStyle = "#3a2a20"; ctx.lineWidth = 18;
  for (const x of [200, 590, 980]) { ctx.beginPath(); ctx.moveTo(x - 170, 520); ctx.quadraticCurveTo(x, 80, x + 170, 520); ctx.stroke(); }
  woodSign(ctx, w / 2, 70, "The Cellar", 0);
  plankFloor(ctx, 0, w, 600, h);
  ctx.fillStyle = "rgba(240,169,44,.06)"; ctx.fillRect(0, 0, w, h);
}
function canAlleyBg(ctx, w, h) {
  ctx.fillStyle = "#1c2a22"; ctx.fillRect(0, 0, w, h);
  bunting(ctx, w);
  // striped awning
  for (let i = 0; i < 20; i++) { ctx.fillStyle = i % 2 ? "#d4553f" : "#f7f6f2"; ctx.fillRect(i * (w / 20), 48, w / 20 + 1, 40); }
  woodSign(ctx, 220, 160, "Can Alley", -6);
  plankFloor(ctx, 0, w, 660, h);
  // shelves
  ctx.fillStyle = "#4a3020"; ctx.fillRect(40, 300, w - 80, 14); ctx.fillRect(80, 480, w - 160, 14);
}
function gardenBg(ctx, w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "#1a2a3a"); g.addColorStop(0.4, "#24301c"); g.addColorStop(1, "#1a2414");
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  stringLights(ctx, 50, 10, w - 10, 20, 40);
  // tables
  ctx.fillStyle = "#4a3020";
  ctx.beginPath(); ctx.ellipse(200, 700, 90, 28, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(900, 720, 80, 24, 0, 0, Math.PI * 2); ctx.fill();
  woodSign(ctx, w / 2, 80, "Beer Garden", 0);
  ctx.fillStyle = "#2a3a1c"; ctx.fillRect(0, 760, w, h - 760);
}

const BACKGROUNDS = { "tap-wall": tapWallBg, "hop-yard": hopYardBg, pretzel: pretzelBg, cellar: cellarBg, "can-alley": canAlleyBg, garden: gardenBg };

/** Draw a full scene (background + living targets). `hitIds` is a Set of target ids this viewer has popped; `pops` is [{x,y,pts,color,life}]. */
export function drawScene(ctx, sceneId, targets, elapsed, opts = {}) {
  const { w, h } = FIELD;
  ctx.save();
  if (opts.clip) { ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip(); }
  const bg = BACKGROUNDS[sceneId] || tapWallBg;
  bg(ctx, w, h);
  const hits = opts.hitIds || new Set();
  const order = targets.map((t) => ({ t, p: targetPos(t, elapsed) })).sort((a, b) => a.p.y - b.p.y);
  for (const { t, p } of order) {
    if (hits.has(t.id)) continue;
    drawTarget(ctx, t, p, opts.hidePts);
  }
  if (opts.pops) for (const pop of opts.pops) drawPop(ctx, pop.x, pop.y, pop.pts, pop.color, pop.life);
  ctx.restore();
}

export function fieldToNorm(x, y) { return { x: x / FIELD.w, y: y / FIELD.h }; }
