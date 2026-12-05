// GravCap Lanes: shared lane geometry, the roll simulation and ten-pin scoring. Used by the BowlRoom Durable Object (the referee),
// the TV and the phones. Units are metres. x runs across the lane (+ = right as the bowler faces the pins), z runs down the lane
// from the foul line (0) to the head pin (18.29). The server runs simulate() for every roll and sends the result to everyone,
// so every screen shows the same ball path and the same pins falling.
export const MAX_PLAYERS = 24, FRAMES = 10;
export const LANE_HW = 0.533, BALL_R = 0.108, PIN_R = 0.0605, HEAD_Z = 18.29, PIN_SP = 0.3048, LANE_END = 19.4, GUTTER_W = 0.12;
export const COLORS = [ // ball / ring colour per player (same family as the kart colours)
  ["#f0a92c", "#fae4b6"], ["#7cba3d", "#d6f0b4"], ["#ff6b9d", "#ffd0e0"], ["#e2553f", "#ffc9bd"], ["#c4a882", "#f1e6d2"], ["#4db2e0", "#cdeeff"],
  ["#a07ce0", "#e4d8ff"], ["#2fbfa0", "#c4f3e8"], ["#f07a2c", "#ffd8bd"], ["#e0d040", "#fff6b8"], ["#e04d9a", "#ffd0ea"], ["#5a8cf0", "#d4e2ff"],
  ["#9bd14a", "#e6f6c8"], ["#d4553f", "#f8c8bc"], ["#38c4d8", "#c9f2f8"], ["#c27a3a", "#f3d8bd"], ["#b0b8c0", "#eef1f4"], ["#f2b8c6", "#fff0f4"],
  ["#6fd08c", "#d2f5dc"], ["#ffcd5a", "#fff1c8"], ["#8f6ad8", "#e2d6fb"], ["#3fa7a0", "#cdeeea"], ["#e8905a", "#fde0cc"], ["#7f9cc0", "#dfe8f4"],
];
const R3 = Math.sqrt(3) / 2;
// pin 1..10 (index 0..9): 1 head; 2 left, 3 right; 4 5 6; 7 8 9 10 (left to right)
export const PINS = [[0, 0], [-0.5, 1], [0.5, 1], [-1, 2], [0, 2], [1, 2], [-1.5, 3], [-0.5, 3], [0.5, 3], [1.5, 3]].map(([c, r]) => [c * PIN_SP, HEAD_Z + r * PIN_SP * R3]);
export const ALL_PINS = 0x3ff;
export const popcount = (m) => { let n = 0; for (let i = 0; i < 10; i++) if (m & (1 << i)) n++; return n; };

// Input ranges: aim -1..1 (turning the phone), speed 0..1 (the Speed button), spin -1..1 (- hooks left, + hooks right)
export const AIM_DEG = 1.9;
export const ballSpeed = (s) => 5.4 + 4.6 * Math.max(0, Math.min(1, s)); // m/s (about 12 to 22 mph)
export const mph = (s) => Math.round(ballSpeed(s) * 2.237);

function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
export function hashSeed(...parts) { let h = 2166136261; for (const c of parts.join("|")) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

const HOOK = 0.85;           // m/s^2 of sideways pull at full spin once the ball leaves the oil
const OIL_START = 9.5, OIL_END = 14.5;
const SAMPLE = 1 / 20;
export const T = { downR: 0.085, scatter: 0.3 }; // tuning       // seconds between animation samples

/** Simulate one roll. standing = bitmask of pins up. Returns { ball:[[x,z],...], pins:[{i,k,pts:[[x,z],...]}], knocked, gutter, dur, hit }
 *  ball/pins are sampled every 1/20 s from release; pin k = sample index where that pin starts moving. */
export function simulate({ aim = 0, speed = 0.5, spin = 0, standing = ALL_PINS, seed = 1 }) {
  const rand = rng(seed), noise = (a) => (rand() + rand() + rand() - 1.5) * a; // ~gaussian
  aim = Math.max(-1, Math.min(1, +aim || 0)); spin = Math.max(-1, Math.min(1, +spin || 0)); speed = Math.max(0, Math.min(1, +speed || 0));
  const ang = ((aim * AIM_DEG + noise(0.22)) * Math.PI) / 180, v0 = ballSpeed(speed) * (1 + noise(0.012));
  const b = { x: 0.0 + noise(0.008), z: 0.15, vx: v0 * Math.sin(ang), vz: v0 * Math.cos(ang), m: 5.4 + 2.6 * Math.abs(spin), // revs help the ball drive through the deck instead of deflecting
    r: BALL_R, gutter: false };
  const spinK = spin * HOOK * (1 + noise(0.04)) * (7.5 / Math.max(5, v0)); // slower balls read the lane more
  const pins = []; for (let i = 0; i < 10; i++) if (standing & (1 << i)) pins.push({ i, x: PINS[i][0], z: PINS[i][1], vx: 0, vz: 0, m: 1.6, r: PIN_R, down: false, k: -1, pts: [], gone: false });
  const out = { ball: [], pins: [], knocked: 0, gutter: false, dur: 0, hit: false };
  const dt = 1 / 400; let t = 0, nextS = 0, s = 0, still = 0;
  const WALL = LANE_HW + GUTTER_W + 0.16; // side kickbacks: pins bounce back across the deck
  while (t < 9) {
    // ball
    if (!b.gutter) {
      const w = b.z < OIL_START ? 0.12 : b.z > OIL_END ? 1 : 0.12 + 0.88 * ((b.z - OIL_START) / (OIL_END - OIL_START)) ** 2;
      if (b.z < HEAD_Z - 0.3) b.vx += spinK * w * dt; // the hook happens before the pins; past them the ball just plows through
      if (Math.abs(b.x) > LANE_HW && b.z < HEAD_Z - 0.5) { b.gutter = true; out.gutter = true; b.x = Math.sign(b.x) * (LANE_HW + GUTTER_W * 0.55); b.vx = 0; b.vz = Math.hypot(b.vx, b.vz) || b.vz; }
    }
    b.vz -= 0.08 * dt; // a little lane friction
    b.x += b.vx * dt; b.z += b.vz * dt;
    // pins
    for (const p of pins) {
      if (p.gone) continue;
      const sp = Math.hypot(p.vx, p.vz);
      if (sp > 0) { const f = Math.max(0, sp - (p.down ? 2.6 : 4) * dt) / sp; p.vx *= f; p.vz *= f; }
      p.x += p.vx * dt; p.z += p.vz * dt;
      if (Math.abs(p.x) > WALL) { p.x = Math.sign(p.x) * WALL; p.vx = -p.vx * 0.55; }
      if (p.z > LANE_END + 0.35) { p.gone = true; } // into the pit
      if (p.z < HEAD_Z - 0.9) { p.z = HEAD_Z - 0.9; p.vz = Math.abs(p.vz) * 0.3; }
      if (!p.down && (sp > 0.45 || Math.hypot(p.x - PINS[p.i][0], p.z - PINS[p.i][1]) > 0.06)) { p.down = true; p.r = T.downR; out.knocked |= 1 << p.i; }
    }
    // collisions: ball-pin (not from the gutter) and pin-pin
    const bodies = b.gutter ? pins : [b, ...pins];
    for (let a = 0; a < bodies.length; a++) for (let c = a + 1; c < bodies.length; c++) {
      const A = bodies[a], C = bodies[c]; if (A.gone || C.gone) continue;
      const dx = C.x - A.x, dz = C.z - A.z, d = Math.hypot(dx, dz), min = A.r + C.r;
      if (d >= min || d < 1e-6) continue;
      const nx = dx / d, nz = dz / d, rel = (C.vx - A.vx) * nx + (C.vz - A.vz) * nz;
      const pushA = (min - d) * (C.m / (A.m + C.m)), pushC = (min - d) * (A.m / (A.m + C.m));
      A.x -= nx * pushA; A.z -= nz * pushA; C.x += nx * pushC; C.z += nz * pushC;
      if (rel >= 0) continue;
      const e = A === b ? 0.72 : 0.8, j = (-(1 + e) * rel) / (1 / A.m + 1 / C.m);
      // a little random scatter, the way real pins spin off
      const tx = -nz, tz = nx, jt = noise(T.scatter) * Math.abs(j);
      A.vx -= ((j * nx + jt * tx) / A.m); A.vz -= ((j * nz + jt * tz) / A.m); C.vx += ((j * nx + jt * tx) / C.m); C.vz += ((j * nz + jt * tz) / C.m);
      if (A === b) out.hit = true;
      if (C.k < 0) C.k = s + 1; if (A !== b && A.k < 0) A.k = s + 1;
    }
    t += dt;
    if (t >= nextS) {
      nextS += SAMPLE; s++;
      out.ball.push([+b.x.toFixed(3), +Math.min(b.z, LANE_END + 0.6).toFixed(3)]);
      for (const p of pins) if (p.k >= 0 && p.k <= s) p.pts.push([+p.x.toFixed(3), +p.z.toFixed(3), p.gone ? 1 : 0]);
    }
    const moving = pins.some((p) => !p.gone && Math.hypot(p.vx, p.vz) > 0.06);
    if (b.z > LANE_END + 0.6) { still = moving ? 0 : still + dt; if (still > 0.25 || t > 7) break; }
  }
  out.dur = Math.round(t * 1000);
  out.pins = pins.filter((p) => p.k >= 0).map((p) => ({ i: p.i, k: p.k, pts: p.pts, down: p.down ? 1 : 0 }));
  out.knocked &= standing;
  return out;
}

// ---------- scoring ----------
/** Where a player is: frame 0..9, ball 0..2 in that frame, whether the rack is fresh, done. */
export function position(rolls) {
  let i = 0;
  for (let f = 0; f < 9; f++) {
    if (i >= rolls.length) return { frame: f, ball: 0, fresh: true, done: false };
    if (rolls[i] === 10) { i++; continue; }
    if (i + 1 >= rolls.length) return { frame: f, ball: 1, fresh: false, done: false };
    i += 2;
  }
  const r = rolls.slice(i), n = r.length;
  if (n === 0) return { frame: 9, ball: 0, fresh: true, done: false };
  if (n === 1) return { frame: 9, ball: 1, fresh: r[0] === 10, done: false };
  if (n === 2) { if (r[0] === 10) return { frame: 9, ball: 2, fresh: r[1] === 10, done: false }; if (r[0] + r[1] === 10) return { frame: 9, ball: 2, fresh: true, done: false }; return { frame: 9, ball: 2, fresh: false, done: true }; }
  return { frame: 9, ball: 3, fresh: false, done: true };
}
/** Frame marks and running totals: [{ marks:["X"] | ["7","/"] | ..., total: number|null }] x10, plus total so far. */
export function scorecard(rolls) {
  const frames = []; let i = 0, run = 0, total = 0;
  const mk = (n, prev) => (n === 10 && prev == null ? "X" : prev != null && prev + n === 10 ? "/" : n === 0 ? "-" : String(n));
  for (let f = 0; f < 10; f++) {
    const fr = { marks: [], total: null };
    if (i >= rolls.length) { frames.push(fr); continue; }
    if (f < 9) {
      if (rolls[i] === 10) { fr.marks = ["X"]; if (rolls.length > i + 2) { run += 10 + rolls[i + 1] + rolls[i + 2]; fr.total = run; } i += 1; }
      else {
        fr.marks = [mk(rolls[i])]; if (rolls.length > i + 1) fr.marks.push(mk(rolls[i + 1], rolls[i]));
        if (rolls.length > i + 1) { const sum = rolls[i] + rolls[i + 1]; if (sum === 10) { if (rolls.length > i + 2) { run += 10 + rolls[i + 2]; fr.total = run; } } else { run += sum; fr.total = run; } }
        i += 2;
      }
    } else {
      const r = rolls.slice(i, i + 3);
      r.forEach((n, k) => { const prev = k === 0 ? null : (k === 1 ? (r[0] === 10 ? null : r[0]) : (r[0] === 10 && r[1] === 10) || (r[0] !== 10 && r[0] + r[1] === 10) ? null : r[1]); fr.marks.push(mk(n, prev)); });
      if (position(rolls).done) { run += r.reduce((a, n) => a + n, 0); fr.total = run; }
      i += 3;
    }
    frames.push(fr);
  }
  // running total including pins already down in unfinished frames (what the TV shows as the live score)
  let j = 0; for (let f = 0; f < 10 && j < rolls.length; f++) {
    if (f < 9) { if (rolls[j] === 10) { total += 10 + (rolls[j + 1] || 0) + (rolls[j + 2] || 0); j++; } else { const a = rolls[j], c = rolls[j + 1] || 0; total += a + c + (a + c === 10 ? rolls[j + 2] || 0 : 0); j += 2; } }
    else { total += rolls.slice(j, j + 3).reduce((a, n) => a + n, 0); j += 3; }
  }
  return { frames, total, final: run };
}
/** Mark for the roll just thrown, for the TV's live scores column. */
export function lastMark(rolls) {
  if (!rolls.length) return "·";
  const sc = scorecard(rolls), withMarks = sc.frames.filter((f) => f.marks.length);
  const m = withMarks.length ? withMarks[withMarks.length - 1].marks : [];
  return m.length ? m[m.length - 1] : "·";
}

/** Where the ball would go with no pins and no wobble (the phone's aim line). Points every ~0.4 m down to the pins. */
export function previewPath({ aim = 0, speed = 0.5, spin = 0 }) {
  const ang = (Math.max(-1, Math.min(1, aim)) * AIM_DEG * Math.PI) / 180, v0 = ballSpeed(speed);
  const spinK = Math.max(-1, Math.min(1, spin)) * HOOK * (7.5 / Math.max(5, v0));
  let x = 0, z = 0.15, vx = v0 * Math.sin(ang), vz = v0 * Math.cos(ang); const pts = [[x, z]], dt = 1 / 200; let next = 0.55, gutter = false;
  while (z < HEAD_Z) {
    const w = z < OIL_START ? 0.12 : z > OIL_END ? 1 : 0.12 + 0.88 * ((z - OIL_START) / (OIL_END - OIL_START)) ** 2;
    if (z < HEAD_Z - 0.3) vx += spinK * w * dt;
    x += vx * dt; z += vz * dt;
    if (Math.abs(x) > LANE_HW) { gutter = true; pts.push([Math.sign(x) * LANE_HW, z]); break; }
    if (z >= next) { pts.push([x, z]); next += 0.4; }
  }
  return { pts, gutter };
}
