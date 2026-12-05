// GravCap Card Night client helpers shared by the TV and the phone: the approved mockup cards (gravel-and-hops backs), gravel chips
// (limestone, sandstone, slate, granite, iron — face values in chips, not dollars) and the Pit Boss button.
const SUITS = {
  S: { glyph: "♠", color: "#1a1a1a" },
  H: { glyph: "♥", color: "#c43a2a" },
  D: { glyph: "♦", color: "#c43a2a" },
  C: { glyph: "♣", color: "#1a1a1a" },
};

const CHIP_TONES = {
  limestone: { fill: "#e8e0d0", ink: "#3a3428", rim: "#c8c0b0", spec: ["#d4cbb8", "#f4efe4", "#b8b09e"] },
  sandstone: { fill: "#c4a06a", ink: "#2a2010", rim: "#8a6a3a", spec: ["#d8b888", "#a88850", "#e8d0a0"] },
  slate:     { fill: "#5a6a78", ink: "#f4f1ea", rim: "#3a4854", spec: ["#6a7a88", "#4a5864", "#8a96a0"] },
  granite:   { fill: "#3a3a38", ink: "#f4f1ea", rim: "#1a1a18", spec: ["#5a5a54", "#2a2a28", "#8a8680"] },
  iron:      { fill: "#8a6a28", ink: "#fff6d8", rim: "#5a4410", spec: ["#c4a04a", "#6a5018", "#e0c878"] },
};

function chipToneFor(value) {
  if (value >= 5000) return "iron";
  if (value >= 1000) return "granite";
  if (value >= 500) return "slate";
  if (value >= 100) return "sandstone";
  return "limestone";
}




function parseCard(code) {
  if (!code || code === "back") return null;
  if (code.length === 3 && code.slice(0, 2) === "10") return { rank: "10", suit: code[2] };
  const r = code[0] === "T" ? "10" : code[0];
  return { rank: r, suit: code[1] };
}

function hopsCone(cx, cy, s, fill) {
  // Simple hop cone: teardrop body + overlapping scale arcs.
  const body = `<ellipse cx="${cx}" cy="${cy + s * 0.15}" rx="${s * 0.42}" ry="${s * 0.72}" fill="${fill}" opacity=".92"/>
    <path d="M ${cx} ${cy - s * 0.7} C ${cx + s * 0.2} ${cy - s * 0.5}, ${cx + s * 0.15} ${cy - s * 0.2}, ${cx} ${cy - s * 0.05}
             C ${cx - s * 0.15} ${cy - s * 0.2}, ${cx - s * 0.2} ${cy - s * 0.5}, ${cx} ${cy - s * 0.7} Z" fill="#6a8a3a"/>`;
  let scales = "";
  for (let i = 0; i < 5; i++) {
    const yy = cy - s * 0.35 + i * s * 0.22;
    const rx = s * (0.28 + i * 0.04);
    scales += `<path d="M ${cx - rx} ${yy} Q ${cx} ${yy + s * 0.2} ${cx + rx} ${yy}" fill="none" stroke="#3a5420" stroke-width="${Math.max(0.6, s * 0.06)}" stroke-linecap="round"/>`;
  }
  return body + scales;
}

let _g = 0;
function cardBackSVG(w, h, rx) {
  const gid = "cbG" + (++_g);
  const seed = (i) => ((i * 1103515245 + 12345) >>> 0);
  let gravel = "";
  for (let i = 0; i < 48; i++) {
    const x = 6 + (seed(i * 3) % 1000) / 1000 * (w - 12);
    const y = 6 + (seed(i * 3 + 1) % 1000) / 1000 * (h - 12);
    const r = 0.6 + (seed(i * 3 + 2) % 100) / 100 * 1.6;
    const op = 0.18 + (seed(i + 9) % 100) / 100 * 0.28;
    const col = seed(i) % 2 ? "#c4b8a0" : "#8a7a62";
    gravel += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="${col}" opacity="${op.toFixed(2)}"/>`;
  }
  const cx = w / 2, cy = h / 2;
  const hop = hopsCone(cx, cy + h * 0.02, Math.min(w, h) * 0.28, "#7a9a44");
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">
    <defs>
      <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#2a4a34"/><stop offset="1" stop-color="#13241a"/>
      </linearGradient>
    </defs>
    <rect width="${w}" height="${h}" rx="${rx}" fill="#d6c28a"/>
    <rect x="1.6" y="1.6" width="${w - 3.2}" height="${h - 3.2}" rx="${rx - 1}" fill="url(#${gid})" stroke="#f0a92c" stroke-width="1.4"/>
    <rect x="5" y="5" width="${w - 10}" height="${h - 10}" rx="${Math.max(3, rx - 3)}" fill="none" stroke="rgba(240,169,44,.35)" stroke-width="0.9"/>
    ${gravel}
    ${hop}
  </svg>`;
}

function cardSVG(code, opts = {}) {
  const w = opts.w || 70, h = opts.h || 98;
  const rx = Math.min(8, w * 0.12);
  if (!code || code === "back") return cardBackSVG(w, h, rx);
  const p = parseCard(code);
  const suit = SUITS[p.suit] || SUITS.S;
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
  for (let i = 0; i < 22; i++) {
    const ang = (seed(i) % 360) * Math.PI / 180;
    const rad = (0.15 + (seed(i + 3) % 100) / 100 * 0.7) * (s / 2 - 3);
    const x = s / 2 + Math.cos(ang) * rad;
    const y = s / 2 + Math.sin(ang) * rad;
    const r = 0.6 + (seed(i + 7) % 100) / 100 * 1.8;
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

function pitBossSVG(size) {
  const s = size || 22;
  return `<svg class="pb" viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true">
    <circle cx="12" cy="13" r="10" fill="rgba(0,0,0,.25)"/>
    <circle cx="12" cy="12" r="10" fill="#f0a92c" stroke="#5a4410" stroke-width="1.4"/>
    <circle cx="12" cy="12" r="7.6" fill="none" stroke="#5a4410" stroke-width="0.8"/>
    <text x="12" y="15.4" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif" font-size="7.2" font-weight="900" fill="#13241a">PB</text>
  </svg>`;
}

function stackChips(total, size) {
  // A short stack of representative gravel chips for a chip count.
  const parts = [];
  let left = total;
  const denoms = [5000, 1000, 500, 100, 25];
  for (const d of denoms) {
    const n = Math.min(2, Math.floor(left / d));
    for (let i = 0; i < n; i++) parts.push(d);
    left -= n * d;
    if (parts.length >= 4) break;
  }
  if (!parts.length) parts.push(25);
  const s = size || 22;
  return `<span class="chip-row">${parts.map((v) => chipSVG(v, s)).join("")}</span>`;
}

// The dealer's 6-second clips (made in Grok Imagine from the casino-dealer reference). The TV plays the idle loop muted
// and fades a line in on top, then back to idle. The phone keeps the still round icon and does not play these.
export const CLIPS = {
  welcome: "01-welcome", shuffle: "02-shuffle", turn: "03-turn", pot: "04-pot", allin: "05-allin",
  beat: "06-beat", trick: "07-trick", rummy: "08-rummy", advance: "09-advance", final: "10-final",
  champion: "11-champion", idle: "12-idle",
};
export function clipUrl(name) { return `/cards/clips/${CLIPS[name] || name}.mp4`; }
const STALE_MS = 8000;
const KEEP = new Set(["welcome", "final", "champion", "advance"]);

/** Idle loop muted underneath; a line fades in, plays once, then fades back. sound() is whether the line should try
 *  to play with sound (falls back to muted). onLine(playingWithSound) lets a parent TV page duck bar music. */
export class DealerMedia {
  constructor(slot, { sound = () => false, onLine = () => {}, onUnlock = () => {} } = {}) {
    this.slot = slot; this.sound = sound; this.onLine = onLine; this.onUnlock = onUnlock; this.queue = []; this.current = null; this.log = []; this.unlocked = false;
    slot.innerHTML = "";
    const mk = (cls) => { const v = document.createElement("video"); v.className = cls; v.muted = true; v.defaultMuted = true; v.playsInline = true;
      v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", ""); v.setAttribute("muted", ""); v.preload = "auto"; v.poster = "/cards/clips/poster.jpg"; v.disablePictureInPicture = true; slot.appendChild(v); return v; };
    this.idle = mk("idle"); this.idle.loop = true; this.idle.autoplay = true; this.idle.src = clipUrl("idle");
    this.line = mk("line");
    const kick = () => { if (this.idle.paused) this.idle.play().catch(() => {}); };
    this.idle.addEventListener("canplay", kick); kick();
    this.line.addEventListener("ended", () => this.finish());
    this.line.addEventListener("error", () => this.finish());
    document.addEventListener("visibilitychange", () => { if (!document.hidden) kick(); });
  }
  arm(v, on) {
    v.defaultMuted = !on; v.muted = !on; v.volume = on ? 1 : v.volume;
    if (on) v.removeAttribute("muted"); else v.setAttribute("muted", "");
  }
  /** Call from a TV overlay tap or from the parent TV page after "Click to start the music". */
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
    if (this.current) return;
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
    const shown = () => {
      v.classList.add("on");
      if (!v.muted) { this.unlocked = true; this.onUnlock(true); }
      this.onLine(!v.muted);
    };
    v.addEventListener("playing", shown, { once: true });
    const entry = { clip: c.name, at: Date.now(), sound: withSound, file: (v.src || "").split("/").pop() };
    this.log.push(entry);
    const p = v.play();
    if (p && p.catch) p.catch(() => {
      this.arm(v, false); entry.sound = false;
      if (this.unlocked) { this.unlocked = false; this.onUnlock(false); }
      v.play().catch(() => { entry.failed = true; this.finish(); });
    });
    clearTimeout(this.guard); this.guard = setTimeout(() => this.current === c && this.finish(), 9000);
  }
  finish() {
    if (!this.current) return;
    clearTimeout(this.guard);
    this.line.classList.remove("on"); this.onLine(false);
    const last = this.log[this.log.length - 1]; if (last && !last.ended) last.ended = Date.now();
    this.current = null; setTimeout(() => { if (!this.current) this.next(); }, 150);
  }
}

export { cardSVG, chipSVG, pitBossSVG, stackChips, SUITS };

