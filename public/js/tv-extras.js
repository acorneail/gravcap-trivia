// TV add-ons that sit around the game: the bottom ticker (today's specials and upcoming events from the back office) and the
// GravCap Quickfire break screens (owner video commercial, or the Rewards Club ad with a QR code). Kept apart from tv.js so
// it merges cleanly with other TV work; tv.js only calls the four exports below.
import { esc, secondsLeft } from "./common.js";

const ICON = { drink: "🍺", food: "🍔", special: "⭐", event: "📅" };
const POLL_MS = 120_000, SPEED = 110; // ticker scroll speed, stage pixels per second
let tickerSig = "";

/** Start the ticker: fetch /api/tv-feed now and every 2 minutes. Nothing to show = no strip at all. */
export function initTicker(stage, { spectate = false } = {}) {
  if (!spectate || !framed) initSoundUnlock(stage);
  const el = document.createElement("div"); el.className = "tk hidden"; el.setAttribute("aria-label", "Specials and upcoming events");
  el.innerHTML = `<div class="tk-badge"><img src="/assets/gravcap-logo.webp" alt=""><span>At GravCap</span></div><div class="tk-view"><div class="tk-track"></div></div>`;
  stage.appendChild(el);
  const load = async () => {
    try { const r = await fetch("/api/tv-feed", { cache: "no-store" }); if (!r.ok) throw 0; showTicker(stage, el, (await r.json()).items || []); }
    catch { /* keep what's showing; try again next time */ }
  };
  load(); setInterval(load, POLL_MS);
  window.__tickerSet = (items) => showTicker(stage, el, items); // QA hook
}
function showTicker(stage, el, items) {
  const sig = JSON.stringify(items); if (sig === tickerSig) return; tickerSig = sig;
  const on = items.length > 0;
  el.classList.toggle("hidden", !on); stage.classList.toggle("has-ticker", on);
  if (!on) return;
  const specials = items.filter((i) => i.kind !== "event"), events = items.filter((i) => i.kind === "event");
  const item = (i) => `<span class="tk-it"><b>${ICON[i.kind] || "⭐"} ${esc(i.title)}</b>${i.price ? `<em>${esc(i.price)}</em>` : ""}${i.when ? `<small>${esc(i.when)}</small>` : ""}${i.tag ? `<i>${esc(i.tag)}</i>` : ""}</span>`;
  const group = (label, list) => (list.length ? `<span class="tk-lbl">${label}</span>${list.map(item).join('<span class="tk-dot"></span>')}` : "");
  const once = `<span class="tk-run">${group("Today's specials", specials)}${group("Coming up", events)}</span>`;
  const track = el.querySelector(".tk-track"); track.innerHTML = once + once; // two copies so the loop is seamless
  requestAnimationFrame(() => { const w = track.firstElementChild.offsetWidth; track.style.setProperty("--tk-w", `${w}px`); track.style.animationDuration = `${Math.max(20, w / SPEED)}s`; });
}

// ---------------- Quickfire breaks ----------------
// Commercials used to start loading only when the break began, while the server deadline was already
// ticking. Slow TVs (or several TVs fetching the same file at once) missed the first seconds and the
// last part was cut off when the game resumed. TVs now preload the owner's videos in the background
// and start the on-screen countdown only once playback has actually begun. If a TV starts late it
// keeps the commercial up until it has played its length, then catches up. A stuck video cannot hang
// the game: after LOAD_CAP_MS with no playback (or secs + LOAD_CAP_MS from the break start) the TV
// follows the server. The server deadline itself is unchanged, so reserved rooms stay on time.
const LOAD_CAP_MS = 8000;
const brkKey = (b) => `${b.n}|${b.kind}|${b.url || ""}`;
const pool = new Map(); // url -> <video> primed ahead of the break
let hold = null; // { url, startedAt, playingAt, secs, loop, failed, ended, el }

function reportAd(playing) {
  try { if (window.parent !== window) window.parent.postMessage({ gravcap: "tv-ad", playing: !!playing }, "*"); } catch {}
}

function preloadHost() {
  let el = document.getElementById("brk-preload");
  if (!el) {
    el = document.createElement("div"); el.id = "brk-preload"; el.setAttribute("aria-hidden", "true");
    (document.getElementById("stage") || document.body).appendChild(el);
  }
  return el;
}
function primeOne(url) {
  if (pool.has(url) || !url) return;
  const v = document.createElement("video");
  v.preload = "auto"; v.muted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.setAttribute("src", url);
  preloadHost().appendChild(v);
  pool.set(url, v);
  // Muted play-then-pause gets the browser to actually buffer and decode, which preload="auto" alone often does not.
  const park = () => { if (hold?.el === v) return; v.pause(); try { v.currentTime = 0; } catch {} };
  v.play().then(park).catch(() => { try { v.load(); } catch {} });
}
/** Keep a hidden, primed copy of each commercial so the next break can start immediately. */
export function primeBreaks(S) {
  const urls = [...(S?.brkVideos || [])];
  if (S?.brk?.kind === "video" && S.brk.url) urls.push(S.brk.url);
  const want = new Set(urls);
  for (const [url, v] of pool) {
    if (want.has(url) || hold?.el === v) continue;
    v.remove(); pool.delete(url);
  }
  want.forEach(primeOne);
}
function holdLeft(h) {
  if (!h) return null;
  if (h.playingAt) return Math.max(0, Math.ceil((h.secs * 1000 - (Date.now() - h.playingAt)) / 1000));
  return h.secs; // not playing yet: don't count down (the server clock already is)
}
function holdDone(h) {
  if (!h) return true;
  const now = Date.now();
  if (h.failed) return true;
  if (now - h.startedAt >= h.secs * 1000 + LOAD_CAP_MS) return true;
  if (h.playingAt) {
    if (!h.loop && h.ended) return true;
    if (now - h.playingAt >= h.secs * 1000) return true;
    return false;
  }
  return now - h.startedAt >= LOAD_CAP_MS;
}
function shelve(v) {
  if (!v) return;
  try { v.pause(); v.currentTime = 0; } catch {}
  v.muted = true; v.removeAttribute("id"); v.loop = false;
  preloadHost().appendChild(v);
  const parkPlay = () => { if (hold?.el === v) return; v.pause(); try { v.currentTime = 0; } catch {} };
  v.play().then(parkPlay).catch(() => {});
}
function releaseHold() {
  if (!hold) return;
  const v = hold.el;
  hold = null;
  reportAd(false);
  if (v && pool.get(v.getAttribute("src") || "") === v) shelve(v);
}
/** True while this TV should leave the commercial on screen: same break still in progress, or a late start still playing out (capped). */
export function breakKeep(S) {
  if (S.phase === "break" && S.brk && S.brk.kind === "video") {
    return !!document.querySelector(`[data-brk="${CSS.escape(brkKey(S.brk))}"]`);
  }
  // Server already moved on: keep this TV on the commercial until it has actually played, then catch up.
  if (hold && !holdDone(hold)) return true;
  if (hold) releaseHold();
  return false;
}
export function breakHtml(S) {
  const b = S.brk;
  const left = `<span class="brk-left" data-brk-left>${holdLeft(hold) ?? secondsLeft(S) ?? b.secs}</span>`;
  if (b.kind === "video") {
    // The <video> is attached in startBreak, from the preload pool when we have one, so a new element does not discard the buffer.
    return `<div class="brk brk-video" data-brk="${esc(brkKey(b))}"><div class="brk-fallback"><img src="/assets/gravcap-logo.webp" alt=""><b>Quick break</b></div><div class="brk-tag"><span>Quick break</span>Trivia's back in ${left}s</div></div>`;
  }
  if (b.kind === "advertise") {
    const host = String(b.join_url || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
    const code = b.qr ? `<div class="brk-qr"><div class="qf-code"><i class="k tl"></i><i class="k tr"></i><i class="k bl"></i><i class="k br"></i>${b.qr}</div><b>${esc(b.cta)}</b><span class="brk-url">${esc(host)}</span></div>` : `<div class="brk-qr noqr"><b>Ask us about advertising</b><span>Talk to a GravCap team member</span></div>`;
    return `<div class="brk brk-rw brk-ad" data-brk="${esc(brkKey(b))}"><div class="panel brk-card"><div class="brk-l"><div class="kicker">Quick break · trivia's back in ${left}s</div><div class="brk-chip">Local business ad space</div><h1>${esc(b.headline)}</h1>${b.body ? `<p class="brk-body">${esc(b.body)}</p>` : ""}</div>${code}</div></div>`;
  }
  const qr = b.qr ? `<div class="brk-qr"><div class="qf-code"><i class="k tl"></i><i class="k tr"></i><i class="k bl"></i><i class="k br"></i>${b.qr}</div><b>Scan to join</b><span>Free · takes 30 seconds</span></div>` : `<div class="brk-qr noqr"><b>Ask your server</b><span>Join with just your phone number</span></div>`;
  return `<div class="brk brk-rw" data-brk="${esc(brkKey(b))}"><div class="panel brk-card"><div class="brk-l"><div class="kicker">Quick break · trivia's back in ${left}s</div><h1>${esc(b.headline)}</h1><ul class="brk-ben">${(b.benefits || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>${qr}</div></div>`;
}
/** After tv.js put a break on screen: use the primed video when we have one, and start the local countdown only once it is actually playing. */
export function startBreak(S, { spectate = false } = {}) {
  if (S.phase !== "break" || !S.brk || S.brk.kind !== "video") return;
  const card = document.querySelector(`[data-brk="${CSS.escape(brkKey(S.brk))}"]`); if (!card) return;
  if (card.querySelector("video")) return; // already running (breakKeep should have skipped this render)
  primeBreaks(S);
  const url = S.brk.url;
  let v = pool.get(url);
  if (v) {
    try { v.pause(); v.currentTime = 0; } catch {}
    v.id = "brkv";
    v.loop = !!S.brk.loop;
    card.insertBefore(v, card.firstChild);
  } else {
    v = document.createElement("video");
    v.id = "brkv"; v.preload = "auto"; v.playsInline = true; v.setAttribute("playsinline", "");
    v.setAttribute("src", url); if (S.brk.loop) v.loop = true;
    card.insertBefore(v, card.firstChild);
    pool.set(url, v);
  }
  hold = { url, startedAt: Date.now(), playingAt: 0, secs: S.brk.secs, loop: !!S.brk.loop, failed: false, ended: false, el: v };
  const onErr = () => { card.classList.add("failed"); if (hold?.el === v) hold.failed = true; reportAd(false); };
  const onPlaying = () => { card.classList.add("playing"); if (hold?.el === v && !hold.playingAt) hold.playingAt = Date.now(); reportAd(true); };
  const onEnded = () => { if (hold?.el === v) { hold.ended = true; if (!hold.loop) reportAd(false); } };
  v.addEventListener("error", onErr);
  v.addEventListener("playing", onPlaying);
  v.addEventListener("ended", onEnded);
  // With sound: try unmuted first; only if the browser blocks that, play muted and switch the sound on at the next tap/key on the TV page.
  if (S.brk.sound && soundWanted(spectate)) {
    v.muted = false; v.volume = 1;
    v.play().catch(() => { v.muted = true; v.play().catch(() => { card.classList.add("failed"); if (hold?.el === v) hold.failed = true; }); armUnmute(v); reportSound("blocked"); });
  } else { v.muted = true; v.play().catch(() => { card.classList.add("failed"); if (hold?.el === v) hold.failed = true; }); }
}
function armUnmute(v) {
  const on = () => { if (v.isConnected) { v.muted = false; v.volume = 1; } off(); };
  const off = () => ["pointerdown", "keydown", "touchstart", "click"].forEach((t) => document.removeEventListener(t, on, true));
  ["pointerdown", "keydown", "touchstart", "click"].forEach((t) => document.addEventListener(t, on, true));
}

// ---------------- back-office mirror sound ----------------
// The owner's "Live TV screens" page shows this TV page in a frame (?spectate=1). There it starts silent (so opening the owner page
// never blasts a commercial) and the page's speaker button turns sound on or off by sending us a message. A spectate page opened in
// its own tab/window (not framed) behaves like the TV: sound when the video asks for it, after one tap if the browser needs it.
const framed = (() => { try { return window.parent !== window; } catch { return true; } })();
let mirrorOn = false;
const mirrorOrigin = (o) => { try { const u = new URL(o); return (u.protocol === "https:" && /^gravcap-backoffice[.-]/.test(u.hostname)) || u.hostname === "localhost" || u.hostname === "127.0.0.1"; } catch { return false; } };
/** Should videos play with sound on this page? TV: yes. Framed mirror: only after the owner pressed the speaker. Own-tab mirror: yes. */
export function soundWanted(spectate) { return !spectate || !framed || mirrorOn; }
function reportSound(state) { if (framed) { try { window.parent.postMessage({ gravcap: "tv-sound-state", state }, "*"); } catch {} } }
function applySound(on) {
  mirrorOn = !!on;
  const live = (v) => !v.closest("#brk-preload");
  document.querySelectorAll("video").forEach((v) => {
    if (!live(v)) { v.muted = true; return; }
    if (on) { v.muted = false; v.volume = 1; if (v.paused && v.isConnected) v.play().catch(() => { v.muted = true; v.play().catch(() => {}); reportSound("blocked"); }); }
    else v.muted = true;
  });
  if (on) {
    try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume?.(); chime(); } catch {}
    const vids = [...document.querySelectorAll("video")].filter(live);
    setTimeout(() => reportSound(vids.some((v) => !v.paused && v.muted) ? "blocked" : "on"), 400);
  } else reportSound("off");
}
function chime() { // a soft two-note confirmation so the owner hears that sound works even when no video is on
  if (!audioCtx) return; const t = audioCtx.currentTime;
  [[660, 0], [880, 0.14]].forEach(([f, d]) => { const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.type = "sine"; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.12, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.22); o.connect(g).connect(audioCtx.destination); o.start(t + d); o.stop(t + d + 0.25); });
}
export function initMirrorSound({ spectate = false } = {}) {
  if (!spectate || !framed) return;
  window.addEventListener("message", (e) => {
    if (e.source !== window.parent || !mirrorOrigin(e.origin) || !e.data || e.data.gravcap !== "tv-sound") return;
    if (e.data.query) { reportSound(mirrorOn ? "on" : "off"); return; }
    applySound(!!e.data.on);
  });
  reportSound("off"); // tell the owner page we're ready (it answers with its current choice)
  window.__mirrorSound = () => mirrorOn; // QA hook
}

// ---------------- sound unlock ----------------
// Browsers only allow a page to play sound after somebody has tapped, clicked or pressed a key on it once (or when the TV browser is launched
// with --autoplay-policy=no-user-gesture-required, which needs no tap at all). When sound is still locked, a small chip tells staff what to do.
let audioCtx = null;
export function audioAllowed() {
  try { if (navigator.userActivation?.hasBeenActive) return true; audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); return audioCtx.state === "running"; } catch { return true; }
}
function initSoundUnlock(stage) {
  const chip = document.createElement("div"); chip.className = "snd-chip hidden"; chip.setAttribute("role", "status");
  chip.innerHTML = `<b>🔊 Tap or press any key on this screen once to turn on sound</b><span>Needed once each time this page is opened</span>`;
  stage.appendChild(chip);
  const check = () => chip.classList.toggle("hidden", audioAllowed());
  const unlock = () => { try { audioCtx?.resume?.(); } catch {} setTimeout(check, 50); };
  ["pointerdown", "keydown", "touchstart", "click"].forEach((t) => document.addEventListener(t, unlock, true));
  check(); setInterval(check, 4000);
  window.__soundChip = () => !chip.classList.contains("hidden"); // QA hook
}
setInterval(() => {
  const S = window.__trivia?.();
  if (hold) {
    const n = holdLeft(hold);
    document.querySelectorAll("[data-brk-left]").forEach((e) => { e.textContent = n ?? ""; });
    // After the server has moved on, drop the commercial once it has actually played (or the load cap ran out).
    if ((!S || S.phase !== "break") && holdDone(hold)) window.__triviaRender?.();
    return;
  }
  if (!S || S.phase !== "break") return;
  const n = secondsLeft(S); document.querySelectorAll("[data-brk-left]").forEach((e) => { e.textContent = n ?? ""; });
}, 250);
