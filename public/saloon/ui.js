// GravCap Saloon client helpers shared by the TV (tv.js) and the phone (play.js): the walnut-and-brass cards and chips from the approved
// mockups, the growing table's stool positions, and the dealer media panel that plays the dog's clips.
let _uid = 0;
function uid(p) { return (p || "id") + (++_uid); }

const SUIT_INK = {
  S: { glyph: "♠", color: "#1a1a1a" },
  H: { glyph: "♥", color: "#c43a2a" },
  D: { glyph: "♦", color: "#c43a2a" },
  C: { glyph: "♣", color: "#1a1a1a" },
};

const CHIP_TONES = {
  copper:  { fill: "#b86a3a", ink: "#fff6e8", rim: "#7a3a18", spec: ["#d4884a", "#8a4a20", "#e8b07a"] },
  brass:   { fill: "#c4a04a", ink: "#2a2010", rim: "#8a6a28", spec: ["#e8c878", "#a88830", "#f0dca0"] },
  pewter:  { fill: "#7a848c", ink: "#f4f1ea", rim: "#4a545c", spec: ["#9aa4ac", "#5a646c", "#c0c8d0"] },
  iron:    { fill: "#3a3a38", ink: "#f4f1ea", rim: "#1a1a18", spec: ["#5a5a54", "#2a2a28", "#8a8680"] },
  gold:    { fill: "#e0b84a", ink: "#2a1a08", rim: "#8a6a18", spec: ["#f4d878", "#c49828", "#fff0b0"] },
};

function chipToneFor(value) {
  if (value >= 5000) return "gold";
  if (value >= 1000) return "iron";
  if (value >= 500) return "pewter";
  if (value >= 100) return "brass";
  return "copper";
}

function parseCard(code) {
  if (!code || code === "back") return null;
  if (code.length === 3 && code.slice(0, 2) === "10") return { rank: "10", suit: code[2] };
  const r = code[0] === "T" ? "10" : code[0];
  return { rank: r, suit: code[1] };
}

function cardBackSVG(w, h, rx) {
  const id = uid("cb");
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">
    <defs>
      <linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#4a2018"/><stop offset="1" stop-color="#1e100c"/>
      </linearGradient>
    </defs>
    <rect width="${w}" height="${h}" rx="${rx}" fill="#d6c28a"/>
    <rect x="1.6" y="1.6" width="${w - 3.2}" height="${h - 3.2}" rx="${rx - 1}" fill="url(#${id})" stroke="#c4a04a" stroke-width="1.5"/>
    <rect x="5" y="5" width="${w - 10}" height="${h - 10}" rx="${Math.max(3, rx - 3)}" fill="none" stroke="rgba(232,200,120,.45)" stroke-width="0.9"/>
    <polygon points="${w/2},${h*0.28} ${w*0.58},${h*0.42} ${w*0.72},${h*0.44} ${w*0.61},${h*0.54} ${w*0.64},${h*0.68} ${w/2},${h*0.6} ${w*0.36},${h*0.68} ${w*0.39},${h*0.54} ${w*0.28},${h*0.44} ${w*0.42},${h*0.42}" fill="#c4a04a" opacity=".9"/>
    <text x="${w/2}" y="${h*0.82}" text-anchor="middle" font-family="Georgia, serif" font-size="${Math.max(8, w*0.16)}" font-weight="700" fill="#e8c878">GC</text>
  </svg>`;
}

function cardSVG(code, opts = {}) {
  const w = opts.w || 70, h = opts.h || 98;
  const rx = Math.min(8, w * 0.12);
  if (!code || code === "back") return cardBackSVG(w, h, rx);
  const p = parseCard(code);
  const suit = SUIT_INK[p.suit] || SUIT_INK.S;
  const fs = p.rank === "10" ? w * 0.20 : w * 0.26;
  const pip = w * 0.36;
  const pad = Math.max(5, w * 0.08);
  const ff = "Georgia, 'Times New Roman', serif";
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">
    <rect width="${w}" height="${h}" rx="${rx}" fill="#1a1a18" opacity=".18"/>
    <rect x="0.6" y="0.4" width="${w - 1.2}" height="${h - 1.2}" rx="${rx}" fill="#f7f6f2" stroke="#c8c4b8" stroke-width="1"/>
    <text x="${pad}" y="${pad + fs * 0.85}" font-family="${ff}" font-size="${fs}" font-weight="700" fill="${suit.color}" text-anchor="start">${p.rank}</text>
    <text x="${pad}" y="${pad + fs * 1.75}" font-family="${ff}" font-size="${fs * 0.78}" fill="${suit.color}" text-anchor="start">${suit.glyph}</text>
    <text x="${w * 0.5}" y="${h * 0.62}" font-family="${ff}" font-size="${pip}" fill="${suit.color}" text-anchor="middle">${suit.glyph}</text>
    <text x="${w - pad}" y="${h - pad - fs * 0.85}" font-family="${ff}" font-size="${fs * 0.78}" fill="${suit.color}" text-anchor="end">${suit.glyph}</text>
    <text x="${w - pad}" y="${h - pad}" font-family="${ff}" font-size="${fs}" font-weight="700" fill="${suit.color}" text-anchor="end">${p.rank}</text>
  </svg>`;
}

function chipSVG(value, size, toneName) {
  const s = size || 36;
  const tone = CHIP_TONES[toneName || chipToneFor(value)];
  const seed = (i) => ((i * 1103515245 + (value || 25) * 97 + 12345) >>> 0);
  let spec = "";
  for (let i = 0; i < 18; i++) {
    const ang = (seed(i) % 360) * Math.PI / 180;
    const rad = (0.15 + (seed(i + 3) % 100) / 100 * 0.7) * (s / 2 - 3);
    const x = s / 2 + Math.cos(ang) * rad;
    const y = s / 2 + Math.sin(ang) * rad;
    const r = 0.6 + (seed(i + 7) % 100) / 100 * 1.6;
    spec += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="${tone.spec[i % tone.spec.length]}" opacity=".55"/>`;
  }
  const label = value >= 1000 ? (value / 1000).toString().replace(/\.0$/, "") + "k" : String(value);
  const fs = label.length > 2 ? s * 0.28 : s * 0.34;
  return `<svg class="chip" viewBox="0 0 ${s} ${s}" width="${s}" height="${s}" aria-hidden="true">
    <circle cx="${s/2}" cy="${s/2 + 1.2}" r="${s/2 - 0.6}" fill="rgba(0,0,0,.28)"/>
    <circle cx="${s/2}" cy="${s/2}" r="${s/2 - 0.8}" fill="${tone.fill}" stroke="${tone.rim}" stroke-width="2"/>
    <circle cx="${s/2}" cy="${s/2}" r="${s/2 - 5}" fill="none" stroke="${tone.rim}" stroke-width="1.2" stroke-dasharray="3 2.5" opacity=".85"/>
    ${spec}
    <circle cx="${s/2}" cy="${s/2}" r="${s * 0.28}" fill="${tone.fill}" stroke="${tone.rim}" stroke-width="1" opacity=".92"/>
    <text x="${s/2}" y="${s/2 + fs * 0.35}" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif" font-size="${fs}" font-weight="900" fill="${tone.ink}">${label}</text>
  </svg>`;
}

function badgeSVG() {
  const g = uid("bd");
  return `<svg class="badge" viewBox="0 0 86 86" aria-hidden="true">
    <defs>
      <linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#f0d078"/><stop offset="1" stop-color="#b8862a"/>
      </linearGradient>
    </defs>
    <polygon points="43,3 53,20 73,16 68,36 86,46 68,56 73,76 53,72 43,89 33,72 13,76 18,56 0,46 18,36 13,16 33,20" fill="url(#${g})" stroke="#5a4410" stroke-width="2"/>
    <circle cx="43" cy="46" r="18" fill="none" stroke="#5a4410" stroke-width="1.6"/>
    <text x="43" y="42" text-anchor="middle" font-family="Georgia, serif" font-size="9" font-weight="700" fill="#2a1a08">GRAVCAP</text>
    <text x="43" y="56" text-anchor="middle" font-family="Georgia, serif" font-size="11" font-weight="700" fill="#2a1a08">CHAMP</text>
  </svg>`;
}

function arcPoints(n, cx, cy, rx, ry, spreadDeg) {
  const a0 = (90 + spreadDeg / 2) * Math.PI / 180;
  const a1 = (90 - spreadDeg / 2) * Math.PI / 180;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    const a = a0 + (a1 - a0) * t;
    pts.push({ x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) });
  }
  return pts;
}

// Seats are spaced evenly across the width (not by angle), so the end stools never bunch up.
function ellipseRow(n, cx, cy, rx, ry, halfW) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const dx = n === 1 ? 0 : -halfW + (2 * halfW * i) / (n - 1);
    const u = Math.min(1, Math.abs(dx) / rx);
    pts.push({ x: cx + dx, y: cy + ry * Math.sqrt(1 - u * u) });
  }
  return pts;
}

function flatRow(n, cx, y0, halfW, lift) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0 : -1 + (2 * i) / (n - 1);
    pts.push({ x: cx + halfW * u, y: y0 - lift * u * u });
  }
  return pts;
}

function stoolPoints(n, W, H) {
  const cx = W / 2;
  if (n <= 8) {
    const spread = 100 + Math.min(28, n * 4);
    const rx = W * 0.36;
    return ellipseRow(n, cx, H * 0.50, rx, H * 0.40, rx * Math.sin((spread / 2) * Math.PI / 180));
  }
  if (n <= 14) {
    const rx = W * 0.40;
    return ellipseRow(n, cx, H * 0.48, rx, H * 0.40, rx * 0.93);
  }
  // Two shallow rows just under the felt, so lock-in / result copy stays clear.
  const innerN = Math.ceil(n * 0.4);
  const outerN = n - innerN;
  return [
    ...flatRow(innerN, cx, H * 0.645, W * 0.31, H * 0.05),
    ...flatRow(outerN, cx, H * 0.875, W * 0.45, H * 0.06),
  ];
}

export { cardSVG, chipSVG, badgeSVG, stoolPoints };

// ---------------- the dealer's media panel ----------------
// The dog's 6-second clips (made in Grok Imagine). Shared table moments play on the TV; each player's own lines play on that phone.
export const CLIPS = {
  tough: "01-tough-break", win: "02-nice-win", woof: "03-woof", double: "04-double-down", cards: "05-cards-coming-out",
  flip: "06-flip-hole-card", busts: "07-dealer-busts", blackjack: "08-blackjack", push: "09-push", clock: "10-clock-tickin",
  welcome: "11-welcome", champion: "12-champion", idle: "13-idle",
};
// Moments 01–12 each have a, b and c takes. Idle stays a single loop. Each cue picks at random, never the same take twice in a row.
const VARIANTS = Object.fromEntries(Object.entries(CLIPS).map(([k, base]) => [k, k === "idle" ? [base] : [base, `${base}-b`, `${base}-c`]]));
const lastVariant = {};
export function clipUrl(name) {
  const list = VARIANTS[name];
  let file;
  if (list && list.length > 1) {
    const opts = lastVariant[name] ? list.filter((f) => f !== lastVariant[name]) : list.slice();
    file = opts[Math.floor(Math.random() * opts.length)];
    lastVariant[name] = file;
  } else file = (list && list[0]) || CLIPS[name] || name;
  return `/saloon/clips/${file}.mp4`;
}
const STALE_MS = 8000; // a line still waiting this long after its moment (the table moved on) is dropped
const KEEP = new Set(["welcome", "champion"]);

/** The idle loop runs muted underneath; a line fades in on top, plays once, then fades back to idle. One line at a time, queued.
 *  sound(): whether a line should try to play with sound (falls back to muted when the browser won't allow it).
 *  onLine(playingWithSound): lets the TV duck the bar music while the dealer talks. */
export class DealerMedia {
  constructor(slot, { sound = () => false, onLine = () => {}, onUnlock = () => {} } = {}) {
    this.slot = slot; this.sound = sound; this.onLine = onLine; this.onUnlock = onUnlock; this.queue = []; this.current = null; this.log = []; this.unlocked = false;
    slot.innerHTML = "";
    const mk = (cls) => { const v = document.createElement("video"); v.className = cls; v.muted = true; v.defaultMuted = true; v.playsInline = true;
      v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", ""); v.setAttribute("muted", ""); v.preload = "auto"; v.poster = "/saloon/clips/poster.jpg"; v.disablePictureInPicture = true; slot.appendChild(v); return v; };
    this.idle = mk("idle"); this.idle.loop = true; this.idle.autoplay = true; this.idle.src = clipUrl("idle");
    this.line = mk("line");
    const kick = () => { if (this.idle.paused) this.idle.play().catch(() => {}); };
    this.idle.addEventListener("canplay", kick); kick();
    this.line.addEventListener("ended", () => this.finish());
    this.line.addEventListener("error", () => this.finish());
    document.addEventListener("visibilitychange", () => { if (!document.hidden) kick(); });
  }
  /** Turn sound on or off on the line element. The idle loop stays muted so bar music can play between lines. */
  arm(v, on) {
    v.defaultMuted = !on; v.muted = !on; v.volume = on ? 1 : v.volume;
    if (on) v.removeAttribute("muted"); else v.setAttribute("muted", "");
  }
  /** Call from a tap (phone Join, TV overlay) or from the parent TV page after "Click to start the music".
   *  Must unmute a line that is already playing — returning early here was why a TV tap left the dealer silent. */
  unlock() {
    const v = this.line;
    this.arm(v, true);
    const ok = () => { this.unlocked = !v.muted; this.onUnlock(this.unlocked); if (this.current && !v.muted) this.onLine(true); };
    const fail = () => { this.unlocked = false; this.onUnlock(false); };
    try {
      if (this.current) {
        const p = v.play();
        if (p && p.then) p.then(ok, fail); else ok();
      } else {
        if (!v.src) v.src = clipUrl("idle");
        const p = v.play();
        if (p && p.then) p.then(() => { if (!this.current) { try { v.pause(); v.currentTime = 0; } catch {} } ok(); }, fail);
        else ok();
      }
    } catch { fail(); }
    if (this.idle.paused) this.idle.play().catch(() => {});
  }
  cue(name, at = Date.now()) {
    if (!CLIPS[name] || name === "idle") return;
    this.queue.push({ name, at });
    if (!this.current) this.next();
  }
  clear() { this.queue = []; }
  next() {
    while (this.queue.length) {
      const c = this.queue.shift();
      if (!KEEP.has(c.name) && Date.now() - c.at > STALE_MS) { this.log.push({ clip: c.name, at: Date.now(), dropped: true }); continue; }
      return this.start(c);
    }
    this.current = null;
  }
  start(c) {
    const v = this.line; this.current = c;
    const withSound = !!this.sound();
    v.src = clipUrl(c.name);
    this.arm(v, withSound);
    try { v.currentTime = 0; } catch {}
    const shown = () => { v.classList.add("on"); this.onLine(!v.muted); };
    v.addEventListener("playing", shown, { once: true });
    const entry = { clip: c.name, at: Date.now(), sound: withSound, file: (v.src || "").split("/").pop() };
    this.log.push(entry);
    const p = v.play();
    if (p && p.catch) p.catch(() => {
      this.arm(v, false); entry.sound = false;
      if (this.unlocked) { this.unlocked = false; this.onUnlock(false); }
      v.play().catch(() => { entry.failed = true; this.finish(); });
    });
    clearTimeout(this.guard); this.guard = setTimeout(() => this.current === c && this.finish(), 9000); // never let a stuck clip block the queue
  }
  finish() {
    if (!this.current) return;
    clearTimeout(this.guard);
    this.line.classList.remove("on"); this.onLine(false);
    const last = this.log[this.log.length - 1]; if (last && !last.ended) last.ended = Date.now();
    this.current = null; setTimeout(() => this.next(), 150);
  }
}
