// GravCap Grand Prix: the Gravel Pit Circuit. Shared by the TV (2D, SVG px), the phone (3D, metres) and the Durable Object.
// Same waypoints and uniform Catmull-Rom sampling as the approved TV mockup (gravcap-kart-mockup/build-v3.py), so karts sit on the drawn road.
export const WAYPOINTS = [
  [700, 772], [880, 772], [1060, 772], [1190, 768], [1295, 720], [1325, 630], [1285, 555], [1195, 515], [1165, 455], [1215, 395],
  [1300, 345], [1330, 255], [1290, 170], [1180, 125], [1000, 118], [800, 118], [600, 118], [420, 122], [280, 150], [195, 220],
  [185, 300], [250, 350], [355, 385], [430, 430], [415, 500], [330, 545], [210, 585], [155, 655], [175, 735], [280, 775], [460, 772],
];
export const S = 0.11;          // metres per SVG px (asphalt is 88 px wide on the TV = 9.7 m)
export const HALF_PX = 44;      // asphalt half-width in px
export const SHOULDER_PX = 82;  // gravel verge; past this is the wall
export const LAPS = 3;
export const DIRT = [0.725, 0.892]; // the gravel pit hairpin section (lap fraction)
export const MAX_PLAYERS = 24;

function sample(steps = 20) {
  const p = WAYPOINTS, n = p.length, out = [];
  for (let i = 0; i < n; i++) {
    const p0 = p[(i - 1 + n) % n], p1 = p[i], p2 = p[(i + 1) % n], p3 = p[(i + 2) % n];
    for (let k = 0; k < steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return out;
}
export const PTS = sample();
export const CUM = [0];
for (let i = 1; i <= PTS.length; i++) { const a = PTS[i - 1], b = PTS[i % PTS.length]; CUM.push(CUM[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
export const TOTAL_PX = CUM[PTS.length];
export const LAP_M = TOTAL_PX * S;

/** Point at lap fraction f (0..1), with heading (radians, SVG plane) and the left-hand normal. */
export function pointAt(f, off = 0) {
  f = ((f % 1) + 1) % 1; const s = f * TOTAL_PX;
  let lo = 0, hi = PTS.length; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (CUM[m] <= s) lo = m; else hi = m; }
  const a = PTS[lo], b = PTS[(lo + 1) % PTS.length], seg = CUM[lo + 1] - CUM[lo] || 1, u = (s - CUM[lo]) / seg;
  const h = Math.atan2(b[1] - a[1], b[0] - a[0]), nx = Math.sin(h), ny = -Math.cos(h); // left of travel
  return { x: a[0] + (b[0] - a[0]) * u + nx * off, y: a[1] + (b[1] - a[1]) * u + ny * off, h };
}

/** Nearest point on the centre line to (x, y): lap fraction, signed lateral offset in px (+ = left), heading there. */
export function nearest(x, y, hint = -1) {
  const n = PTS.length; let best = 1e18, bi = 0;
  const scan = (i) => { const a = PTS[(i + n) % n], b = PTS[(i + 1 + n) % n]; const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
    const u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L2)); const qx = a[0] + dx * u - x, qy = a[1] + dy * u - y, d2 = qx * qx + qy * qy;
    if (d2 < best) { best = d2; bi = ((i % n) + n) % n + u; } };
  if (hint >= 0) for (let k = -30; k <= 30; k++) scan(Math.floor(hint) + k);
  if (hint < 0 || best > 140 * 140) { best = 1e18; for (let i = 0; i < n; i++) scan(i); }
  const i0 = Math.floor(bi), u = bi - i0, a = PTS[i0], b = PTS[(i0 + 1) % n];
  const h = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const lat = (x - a[0]) * Math.sin(h) - (y - a[1]) * Math.cos(h);
  return { idx: bi, f: (CUM[i0] + (CUM[i0 + 1] - CUM[i0]) * u) / TOTAL_PX, lat, h };
}

/** Grid slot k (0-based) behind the start line: 3 across, rows 4 m apart. Returns lap fraction (negative = behind the line) and lateral px. */
export function gridSlot(k) {
  const row = Math.floor(k / 3), col = k % 3;
  return { f: -(6 + row * 4) / LAP_M, lat: (col - 1) * 30 };
}

export const COLORS = [
  ["#f0a92c", "#3a2a0a"], ["#7cba3d", "#1a2e0c"], ["#ff6b9d", "#4a1028"], ["#e24a2b", "#3a1008"], ["#c4a882", "#5a3a1e"], ["#4db2e0", "#0a2838"],
  ["#9b6bff", "#24104a"], ["#2fc4a8", "#063a30"], ["#ffd23f", "#4a3a06"], ["#ff8a3d", "#4a2206"], ["#5b8cff", "#0c1e4a"], ["#e05ad1", "#40083a"],
  ["#a3e635", "#26400a"], ["#38bdf8", "#06283a"], ["#f87171", "#4a0e0e"], ["#facc15", "#3f3104"], ["#34d399", "#06301f"], ["#c084fc", "#2e0a4a"],
  ["#fb923c", "#43200a"], ["#60a5fa", "#0b2547"], ["#f472b6", "#480a2c"], ["#d9f99d", "#2f3d10"], ["#fde68a", "#4a3a10"], ["#93c5fd", "#14304f"],
];
