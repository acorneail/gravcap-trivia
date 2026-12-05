// GravCap 8-Ball (The Felt): shared table geometry, the 2D shot simulation and the points rules. Used by the FeltRoom Durable Object (the
// referee: only it runs simulate()), the TV and the phones (aim preview only). Units are metres. x runs along the table (0..L), y across (0..W).
export const MAX_TABLES = 12, MAX_PLAYERS = 24;
export const L = 2.0, W = 1.0, R = 0.0286, SAMPLE = 0.04;
export const HEAD_X = L / 4, FOOT_X = L * 0.75;
export const POCKETS = [[-0.012, -0.012], [L / 2, -0.03], [L + 0.012, -0.012], [-0.012, W + 0.012], [L / 2, W + 0.03], [L + 0.012, W + 0.012]];
export const POCKET_R = [0.072, 0.066, 0.072, 0.072, 0.066, 0.072];
export const POCKET_NAMES = ["Top left", "Top middle", "Top right", "Bottom left", "Bottom middle", "Bottom right"];
export const COLORS = [
  ["#f0a92c", "#fae4b6"], ["#7cba3d", "#d6f0b4"], ["#ff6b9d", "#ffd0e0"], ["#e2553f", "#ffc9bd"], ["#c4a882", "#f1e6d2"], ["#4db2e0", "#cdeeff"],
  ["#a07ce0", "#e4d8ff"], ["#2fbfa0", "#c4f3e8"], ["#f07a2c", "#ffd8bd"], ["#e0d040", "#fff6b8"], ["#e04d9a", "#ffd0ea"], ["#5a8cf0", "#d4e2ff"],
  ["#9bd14a", "#e6f6c8"], ["#d4553f", "#f8c8bc"], ["#38c4d8", "#c9f2f8"], ["#c27a3a", "#f3d8bd"], ["#b0b8c0", "#eef1f4"], ["#f2b8c6", "#fff0f4"],
  ["#6fd08c", "#d2f5dc"], ["#ffcd5a", "#fff1c8"], ["#8f6ad8", "#e2d6fb"], ["#3fa7a0", "#cdeeea"], ["#e8905a", "#fde0cc"], ["#7f9cc0", "#dfe8f4"],
];
export const BALL_COLORS = { 1: "#f0c22e", 2: "#2a4ea8", 3: "#c43a2a", 4: "#5a2a8a", 5: "#e07a20", 6: "#1f7a3a", 7: "#6a1a22", 8: "#161616" };
export const ballColor = (n) => BALL_COLORS[n > 8 ? n - 8 : n];
export const groupOf = (n) => (n === 0 ? null : n === 8 ? "eight" : n < 8 ? "solids" : "stripes");
export const MAX_SPEED = 6.2, MIN_SPEED = 0.7;
const FRICTION = 0.85, REST_E = 0.96, RAIL_E = 0.72, DT = 1 / 240, STOP_V = 0.015, MAX_SIM = 14;

export function hashSeed(...parts) { let h = 2166136261; for (const c of parts.join("|")) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

/** A fresh rack: cue ball on the head spot, 15 balls in a triangle at the foot, the 8 in the middle. */
export function rack(seed) {
  const rand = rng(seed), ids = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15];
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  // the two back corners hold one solid and one stripe, as in the real rack
  const solids = ids.filter((n) => n < 8), stripes = ids.filter((n) => n > 8);
  const order = []; const pool = ids.slice();
  const take = (pred) => { const i = pool.findIndex(pred); return pool.splice(i < 0 ? 0 : i, 1)[0]; };
  const cornerA = take((n) => n < 8), cornerB = take((n) => n > 8);
  const balls = [{ n: 0, x: HEAD_X, y: W / 2, on: true }];
  const d = 2 * R + 0.0006, dx = d * Math.sqrt(3) / 2; let k = 0;
  for (let r = 0; r < 5; r++) for (let c = 0; c <= r; c++) {
    let n;
    if (r === 2 && c === 1) n = 8;
    else if (r === 4 && c === 0) n = cornerA; else if (r === 4 && c === 4) n = cornerB;
    else n = pool[k++];
    balls.push({ n, x: FOOT_X + r * dx, y: W / 2 + (c - r / 2) * d, on: true });
  }
  return balls;
}

const pocketAt = (x, y) => { for (let i = 0; i < 6; i++) if (Math.hypot(x - POCKETS[i][0], y - POCKETS[i][1]) < POCKET_R[i]) return i; return -1; };

/** Simulate one shot. balls = [{n,x,y,on}]; shot = { angle (rad, 0 = +x), power 0..1, sx -1..1 (side), sy -1..1 (follow +, draw -) }.
 *  Returns the sampled paths (ints in mm, flat [x,y,...] from t=0, trailing rests trimmed), what happened, and the resting balls. */
export function simulate(balls, shot) {
  const bs = balls.map((b) => ({ n: b.n, x: b.x, y: b.y, vx: 0, vy: 0, on: !!b.on, pocket: -1, rails: 0, sinkT: 0, moved: false, path: [] }));
  const cue = bs.find((b) => b.n === 0);
  const pw = Math.max(0, Math.min(1, +shot.power || 0)), ang = +shot.angle || 0;
  const sx = Math.max(-1, Math.min(1, +shot.sx || 0)), sy = Math.max(-1, Math.min(1, +shot.sy || 0));
  const v0 = MIN_SPEED + (MAX_SPEED - MIN_SPEED) * pw;
  const ux = Math.cos(ang), uy = Math.sin(ang);
  cue.vx = ux * v0; cue.vy = uy * v0; cue.moved = true;
  const res = { firstHit: null, firstT: 0, rail: 0, railAfter: 0, railBalls: new Set(), pots: [], events: [], cueScratch: false };
  let t = 0, nextSample = 0, cueTravel = 0, first = null;
  const sample = () => { for (const b of bs) b.path.push(Math.round(b.x * 1000), Math.round(b.y * 1000)); };
  sample(); nextSample = SAMPLE;
  for (let step = 0; step < MAX_SIM / DT; step++) {
    t += DT;
    let anyMoving = false;
    for (const b of bs) {
      if (!b.on) continue;
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > 0) {
        if (sp < STOP_V) { b.vx = b.vy = 0; continue; }
        const ns = Math.max(0, sp - FRICTION * DT), k = ns / sp; b.vx *= k; b.vy *= k; anyMoving = true; b.moved = true;
        b.x += b.vx * DT; b.y += b.vy * DT;
        if (b === cue && !first) cueTravel += sp * DT;
      }
    }
    // pockets, then rails
    for (const b of bs) {
      if (!b.on || (b.vx === 0 && b.vy === 0)) continue;
      const p = pocketAt(b.x, b.y);
      if (p >= 0) {
        b.on = false; b.pocket = p; b.sinkT = t; b.vx = b.vy = 0; b.x = POCKETS[p][0]; b.y = POCKETS[p][1];
        res.pots.push({ n: b.n, pocket: p, t, k: Math.round(t / SAMPLE), rails: b.rails, cut: b.cut, travel: b.travel, from: b.from });
        if (b.n === 0) res.cueScratch = true;
        continue;
      }
      let hit = false, vn = 0;
      if (b.x < R) { b.x = R + (R - b.x); vn = Math.abs(b.vx); b.vx = Math.abs(b.vx) * RAIL_E; b.vy *= 0.985; hit = true; if (b === cue) b.vy += sx * 0.32 * vn; }
      else if (b.x > L - R) { b.x = (L - R) - (b.x - (L - R)); vn = Math.abs(b.vx); b.vx = -Math.abs(b.vx) * RAIL_E; b.vy *= 0.985; hit = true; if (b === cue) b.vy -= sx * 0.32 * vn; }
      if (b.y < R) { b.y = R + (R - b.y); vn = Math.abs(b.vy); b.vy = Math.abs(b.vy) * RAIL_E; b.vx *= 0.985; hit = true; if (b === cue) b.vx -= sx * 0.32 * vn; }
      else if (b.y > W - R) { b.y = (W - R) - (b.y - (W - R)); vn = Math.abs(b.vy); b.vy = -Math.abs(b.vy) * RAIL_E; b.vx *= 0.985; hit = true; if (b === cue) b.vx += sx * 0.32 * vn; }
      if (hit) { b.rails++; res.rail++; res.railBalls.add(b.n); if (first) res.railAfter++; if (vn > 0.35) res.events.push({ k: Math.round(t / SAMPLE), type: "rail", n: b.n }); }
    }
    // ball against ball
    for (let i = 0; i < bs.length; i++) {
      const a = bs[i]; if (!a.on) continue;
      for (let j = i + 1; j < bs.length; j++) {
        const c = bs[j]; if (!c.on) continue;
        const dx = c.x - a.x, dy = c.y - a.y, d2 = dx * dx + dy * dy, min = 2 * R;
        if (d2 >= min * min || d2 === 0) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, rvn = (a.vx - c.vx) * nx + (a.vy - c.vy) * ny;
        const ov = (min - d) / 2; a.x -= nx * ov; a.y -= ny * ov; c.x += nx * ov; c.y += ny * ov;
        if (rvn <= 0) continue;
        const involvesCue = a === cue || c === cue, preSp = Math.hypot(cue.vx, cue.vy), pux = preSp ? cue.vx / preSp : 0, puy = preSp ? cue.vy / preSp : 0;
        const jn = ((1 + REST_E) / 2) * rvn;
        a.vx -= jn * nx; a.vy -= jn * ny; c.vx += jn * nx; c.vy += jn * ny; a.moved = c.moved = true;
        if (involvesCue && !first) {
          const obj = a === cue ? c : a, dirx = a === cue ? nx : -nx, diry = a === cue ? ny : -ny; // unit vector cue -> object
          first = obj; res.firstHit = obj.n; res.firstT = t;
          obj.cut = (Math.acos(Math.max(-1, Math.min(1, pux * dirx + puy * diry))) * 180) / Math.PI; // cut angle: 0 = straight on
          obj.travel = cueTravel; obj.from = [obj.x, obj.y];
          const k = sy * 0.4 * preSp; cue.vx += pux * k; cue.vy += puy * k; // follow keeps rolling, draw comes back
          res.events.push({ k: Math.round(t / SAMPLE), type: "hit", n: obj.n });
        }
      }
    }
    if (t >= nextSample) { sample(); nextSample += SAMPLE; }
    if (!anyMoving) { sample(); break; }
  }
  // trim: balls that never moved send nothing; others drop trailing rest samples
  const paths = {}, out = [];
  for (const b of bs) {
    out.push({ n: b.n, x: b.x, y: b.y, on: b.on });
    if (!b.moved) continue;
    let p = b.path; const n = p.length / 2;
    let last = n - 1; while (last > 0 && p[last * 2] === p[(last - 1) * 2] && p[last * 2 + 1] === p[(last - 1) * 2 + 1]) last--;
    paths[b.n] = p.slice(0, (last + 1) * 2);
  }
  const dur = Math.min(MAX_SIM, Math.max(...Object.values(paths).map((p) => (p.length / 2 - 1) * SAMPLE), 0.2));
  return { paths, dur, balls: out, firstHit: res.firstHit, rail: res.rail, railAfter: res.railAfter, railBalls: res.railBalls.size, pots: res.pots, cueScratch: res.cueScratch, events: res.events.slice(0, 40) };
}

/** Where a cue shot would first touch something, for the phone's aim line: { end:[x,y], ball:n|null, ghost:[x,y], after:[ux,uy] } */
export function aimLine(balls, angle) {
  const cue = balls.find((b) => b.n === 0 && b.on); if (!cue) return null;
  const ux = Math.cos(angle), uy = Math.sin(angle);
  let best = Infinity, ball = null;
  for (const b of balls) {
    if (!b.on || b.n === 0) continue;
    const dx = b.x - cue.x, dy = b.y - cue.y, proj = dx * ux + dy * uy; if (proj <= 0) continue;
    const perp2 = dx * dx + dy * dy - proj * proj, r2 = (2 * R) ** 2; if (perp2 >= r2) continue;
    const tt = proj - Math.sqrt(r2 - perp2); if (tt < best) { best = tt; ball = b; }
  }
  let rail = Infinity;
  if (ux > 1e-6) rail = Math.min(rail, (L - R - cue.x) / ux); if (ux < -1e-6) rail = Math.min(rail, (R - cue.x) / ux);
  if (uy > 1e-6) rail = Math.min(rail, (W - R - cue.y) / uy); if (uy < -1e-6) rail = Math.min(rail, (R - cue.y) / uy);
  if (best < rail) {
    const gx = cue.x + ux * best, gy = cue.y + uy * best, dx = ball.x - gx, dy = ball.y - gy, d = Math.hypot(dx, dy) || 1;
    return { end: [gx, gy], ball: ball.n, ghost: [gx, gy], after: [dx / d, dy / d], objFrom: [ball.x, ball.y] };
  }
  return { end: [cue.x + ux * rail, cue.y + uy * rail], ball: null, ghost: null, after: null };
}

/** Is this a legal spot for the cue ball (inside the cloth, not touching a ball, and behind the head string on the break)? */
export function legalCueSpot(balls, x, y, breakShot) {
  if (!(x >= R && x <= L - R && y >= R && y <= W - R)) return false;
  if (breakShot && x > HEAD_X) return false;
  for (const b of balls) if (b.on && b.n !== 0 && Math.hypot(b.x - x, b.y - y) < 2 * R + 0.001) return false;
  return true;
}
export function nearestFreeSpot(balls, x, y, breakShot) {
  if (legalCueSpot(balls, x, y, breakShot)) return [x, y];
  for (let r = 0.01; r < 0.8; r += 0.01) for (let a = 0; a < 24; a++) {
    const px = x + Math.cos((a / 24) * Math.PI * 2) * r, py = y + Math.sin((a / 24) * Math.PI * 2) * r;
    if (legalCueSpot(balls, px, py, breakShot)) return [px, py];
  }
  return [HEAD_X, W / 2];
}

// ---------- the rules and the points ----------
export const PTS = { BASE: 10, BANK: 15, RACK_WIN: 50, STREAK: 5, SPEED: [[5, 10], [10, 6], [20, 3]] };
export const SHOT_CLOCK_MS = 30e3;
export const left = (balls, group) => balls.filter((b) => b.on && groupOf(b.n) === group).length;
const speedBonus = (sec) => { for (const [s, p] of PTS.SPEED) if (sec <= s) return p; return 0; };

/** Judge a simulated shot. tbl = { balls, groups:[ga,gb], turn, breakShot, streak }; call = pocket index the shooter named for the 8.
 *  Returns what changes: foul, reason, scoring pots with their points, whether the shooter keeps the table, win/loss and the re-spotted 8. */
export function judge(tbl, sim, call, takeSec, bigPts = 32) {
  const turn = tbl.turn, mine = tbl.groups[turn], onEightBefore = !!mine && left(tbl.balls, mine) === 0;
  const potted = sim.pots.filter((p) => p.n !== 0), eightPot = potted.find((p) => p.n === 8);
  let foul = false, reason = "";
  const bad = (r) => { if (!foul) { foul = true; reason = r; } };
  if (sim.cueScratch) bad("Scratch");
  if (sim.firstHit == null) bad("Missed every ball");
  else if (!tbl.breakShot) {
    if (mine) { if (onEightBefore ? sim.firstHit !== 8 : groupOf(sim.firstHit) !== mine) bad("Hit the wrong ball first"); }
    else if (sim.firstHit === 8) bad("Hit the 8 first");
  }
  if (!foul && !tbl.breakShot && potted.length === 0 && sim.railAfter === 0) bad("No ball reached a rail");
  if (!foul && tbl.breakShot && potted.length === 0 && sim.railBalls < 4) bad("Break didn't spread the rack");
  const out = { foul, reason, win: false, loss: false, respot8: false, groups: tbl.groups.slice(), scoring: [], pts: 0, keep: false, bonus: {}, potted, big: null };
  if (eightPot) {
    if (tbl.breakShot) out.respot8 = true;
    else if (!foul && onEightBefore && eightPot.pocket === call) out.win = true;
    else { out.loss = true; out.reason = foul ? reason : onEightBefore ? "8-ball in the wrong pocket" : "8-ball went in too early"; }
  }
  const objPots = potted.filter((p) => p.n !== 8 || out.win);
  if (!foul && !out.loss) {
    // open table: the first ball down (not on the break) picks your group
    if (!mine && !tbl.breakShot) { const f = objPots.find((p) => p.n !== 8); if (f) { out.groups[turn] = groupOf(f.n); out.groups[1 - turn] = groupOf(f.n) === "solids" ? "stripes" : "solids"; } }
    const own = out.groups[turn];
    for (const p of objPots) {
      if (p.n !== 8 && own && groupOf(p.n) !== own) continue; // a ball of the other group going down scores nothing
      out.scoring.push(p);
    }
    let streak = tbl.streak || 0, pts = 0; const lines = [];
    for (const p of out.scoring) {
      streak++; let s = PTS.BASE, d = 0, bank = 0, st = 0;
      if (p.n === sim.firstHit && p.cut != null) {
        const dist = (p.travel || 0) + (p.from ? Math.hypot(p.from[0] - POCKETS[p.pocket][0], p.from[1] - POCKETS[p.pocket][1]) : 0);
        d = Math.min(10, Math.round(p.cut / 9)) + Math.min(10, Math.floor(dist * 3));
      }
      if (p.rails > 0) bank = PTS.BANK;
      if (streak >= 2) st = PTS.STREAK * (streak - 1);
      lines.push({ n: p.n, base: s, difficulty: d, bank, streak: st }); pts += s + d + bank + st;
    }
    let sp = 0; if (out.scoring.length) { sp = speedBonus(takeSec); pts += sp; }
    if (out.win) pts += PTS.RACK_WIN;
    out.pts = pts; out.bonus = { speed: sp, win: out.win ? PTS.RACK_WIN : 0, lines }; out.streak = streak;
    out.keep = out.scoring.length > 0 && !out.win;
    const bank = lines.find((l) => l.bank); const cutBig = lines.find((l) => l.difficulty >= 12);
    if (out.win) out.big = { kind: "8-ball", text: "sinks the 8-ball!" };
    else if (bank) out.big = { kind: "bank", text: `banks the ${bank.n}` };
    else if (streak >= 3) out.big = { kind: "streak", text: `is on a ${streak}-ball run` };
    else if (cutBig || pts >= bigPts) out.big = { kind: "pot", text: `pots the ${(cutBig || lines[0]).n}` };
  } else out.streak = 0;
  if (foul || out.loss) out.streak = 0;
  return out;
}

/** Where every ball is t seconds after a shot was struck (from = [[n,x,y]] mm, paths = flat mm samples, pots = [{n,pocket,k}]). Shared by the TV and the phones. */
export function ballsAt(from, paths, pots, t) {
  const out = [], f = t / SAMPLE;
  for (const [n, x, y] of from) {
    let bx = x / 1000, by = y / 1000, vis = 1, ring = 0, pocket = -1;
    const p = paths[n];
    if (p) { const k = Math.max(0, Math.min(p.length / 2 - 1, f)), a = Math.floor(k), b = Math.min(p.length / 2 - 1, a + 1), r = k - a; bx = (p[a * 2] + (p[b * 2] - p[a * 2]) * r) / 1000; by = (p[a * 2 + 1] + (p[b * 2 + 1] - p[a * 2 + 1]) * r) / 1000; }
    const pot = pots.find((q) => q.n === n);
    if (pot) { const dt = t - pot.k * SAMPLE; if (dt >= 0) { vis = Math.max(0, 1 - dt / 0.18); ring = dt < 0.6 ? dt / 0.6 : 0; pocket = pot.pocket; if (vis <= 0 && !ring) continue; bx = POCKETS[pot.pocket][0]; by = POCKETS[pot.pocket][1]; } }
    out.push({ n, x: bx, y: by, vis, ring, pocket });
  }
  return out;
}
