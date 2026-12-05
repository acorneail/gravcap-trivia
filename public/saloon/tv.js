// GravCap Saloon TV: the dealer (the dog's clips), the dealer's cards, one growing table of stools (selfie, name, status — never a
// player's cards), the "X of N locked in" count, the chip leaderboard, the join QR and, on the winner screen only, the Rewards Club panel.
import { cardSVG, badgeSVG, stoolPoints, DealerMedia } from "./ui.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const q = new URLSearchParams(location.search);
const room = /^[a-z0-9-]{1,32}$/.test(q.get("room") || "") ? q.get("room") : "bar";
const spectate = !!q.get("spectate");
const framed = (() => { try { return window.parent !== window; } catch { return true; } })();
const fmt = (n) => Number(n || 0).toLocaleString("en-US");
const fmtClock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const PERSON = "/kart/person.svg";
const face = (p) => (p && p.sv ? `/api/saloon/${encodeURIComponent(room)}/selfie/${p.id}?v=${p.sv}` : PERSON);
const ROOM_NAME = { bar: "Main Bar", "karaoke-20": "Karaoke Room", "party-30": "Party Room" };
const STATUS = { thinking: "Thinking", stand: "Locked in", double: "Doubled", bust: "Bust", blackjack: "Blackjack", next: "Next hand" };
const OUTCOME = { win: "Win", blackjack: "Blackjack", lose: "Lose", bust: "Bust", push: "Push" };
const PHASE_MS = { lobby: 45e3, welcome: 6500, deal: 2500, act: 15e3, dealer: 5000, results: 5000, bet: 3000, final: 25e3 };

let state = { phase: "lobby", seats: [], dealer: { cards: [] } }, off = 0, retry = 500, ws, sig = "";
const now = () => Date.now() + off;

// ---- fit the 1920×1080 stage to any screen ----
function fit() {
  const w = Math.max(innerWidth || 0, document.documentElement.clientWidth || 0), h = Math.max(innerHeight || 0, document.documentElement.clientHeight || 0);
  if (w < 32 || h < 32) return;
  const k = Math.min(w / 1920, h / 1080);
  $("stage").style.transform = `translate(${(w - 1920 * k) / 2}px,${(h - 1080 * k) / 2}px) scale(${k})`;
}
addEventListener("resize", fit); addEventListener("pageshow", fit); fit();

// ---- the dealer: idle loop + shared table lines. The TV itself plays them with sound and ducks the bar music while he talks. ----
let soundOk = !spectate;
function showGate(on) {
  const g = $("sndGate");
  if (!g || spectate) return;
  g.hidden = !on;
}
const media = new DealerMedia($("dealerSlot"), {
  sound: () => soundOk,
  onLine: (loud) => { if (framed && !spectate) { try { window.parent.postMessage({ gravcap: "tv-ad", playing: !!loud }, "*"); } catch {} } },
  onUnlock: (ok) => showGate(!ok && soundOk),
});
if (soundOk) {
  showGate(true);
  const arm = () => media.unlock();
  $("sndGate").addEventListener("click", arm);
  ["pointerdown", "keydown", "touchstart"].forEach((ev) => document.addEventListener(ev, arm, { capture: true }));
}
addEventListener("message", (e) => { if (e.data && e.data.gravcap === "tv-sound" && e.data.unlocked) media.unlock(); });
window.__saloonClips = () => media.log; // QA hook
window.__saloonCue = (n) => media.cue(n);
window.__saloonSound = () => { const v = media.line; return { muted: !!v.muted, volume: v.volume, paused: !!v.paused, t: v.currentTime, rs: v.readyState, src: (v.currentSrc||"").split("/").pop(), unlocked: !!media.unlocked, soundOk, current: media.current && media.current.name, attrMuted: v.hasAttribute("muted"), defaultMuted: !!v.defaultMuted, gate: !($("sndGate") && $("sndGate").hidden) }; };

function placeSlot() {
  const ph = state.phase === "final" ? $("champPh") : $("slotPh");
  if (!ph) return;
  const k = $("stage").getBoundingClientRect().width / 1920 || 1, sr = $("stage").getBoundingClientRect(), r = ph.getBoundingClientRect();
  const s = $("dealerSlot").style;
  s.left = `${(r.left - sr.left) / k}px`; s.top = `${(r.top - sr.top) / k}px`; s.width = `${r.width / k}px`;
}

// ---- connection ----
function joinUrl() { return `${location.origin}/saloon/play?room=${encodeURIComponent(room)}`; }
$("qr").src = $("qr2").src = `/api/qr?d=${encodeURIComponent(joinUrl())}`;
function connect() {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/saloon/${encodeURIComponent(room)}?role=tv`);
  ws.onopen = () => { startPing(ws); retry = 500; $("conn").classList.add("hidden"); };
  ws.onmessage = (e) => {
    if (e.data === "pong") { lastPong = Date.now(); return; }
    const m = JSON.parse(e.data);
    if (m.t === "state") { if (m.now) off = m.now - Date.now(); state = m; render(); }
    else if (m.t === "cue") media.cue(m.clip, Date.now());
  };
  ws.onclose = () => { $("conn").classList.remove("hidden"); setTimeout(connect, retry); retry = Math.min(8000, retry * 2); };
}
connect();

// ---- render ----
function render() {
  const s = state, ph = s.phase, n = s.seats.length, t = now();
  const fin = ph === "final";
  $("tablePlay").classList.toggle("hidden", fin); $("winPlay").classList.toggle("hidden", !fin);
  $("where").textContent = `Quickfire Blackjack · ${ROOM_NAME[room] || room} · Oxford`;
  $("pill").className = "live-pill" + (ph === "lobby" ? " lobby" : "");
  $("pill").querySelector("span").textContent = ph === "lobby" ? "Saloon open" : fin ? "Champion" : "Live";
  // header: hand and clock
  const left = Math.max(0, (s.ends || 0) - t);
  const total = ph === "dealer" ? Math.max(left, 1) : PHASE_MS[ph] || 10000;
  const showClock = (ph === "lobby" && s.ends) || ph === "act" || ph === "results" || ph === "bet" || fin || ph === "welcome";
  $("clkTxt").textContent = showClock ? fmtClock(left) : ph === "deal" ? "Deal" : ph === "dealer" ? "Dealer" : "–";
  $("clkLbl").textContent = ph === "act" ? "Act" : ph === "lobby" ? "Start" : ph === "welcome" || ph === "bet" ? "Deal in" : fin || ph === "results" ? "Next" : "";
  $("arc").style.strokeDashoffset = String(showClock ? 251.2 * (1 - Math.min(1, left / total)) : 251.2);
  if (ph === "lobby") { $("rndB").textContent = n ? "Pull up a stool" : "Saloon open"; $("rndS").textContent = n ? `${n} seated · up to 24` : "Up to 24 at one table"; }
  else if (fin) { $("rndB").textContent = `${s.hands} hands done`; $("rndS").textContent = "Chip leader wins"; }
  else if (ph === "welcome") { $("rndB").textContent = "Welcome, partners"; $("rndS").textContent = `${n} seated · bets 50–250`; }
  else if (ph === "bet") { $("rndB").textContent = "Place your bets"; $("rndS").textContent = `${n} seated · 50, 100 or 250`; }
  else { $("rndB").textContent = `Hand ${s.hand} of ${s.hands}`; $("rndS").textContent = `${n} seated · bets 50–250`; }
  $("scanSub").textContent = fin ? "A new table starts in a moment" : ph === "bet" ? "Place your bets on your phone" : ph === "results" ? "Next hand deals in a few seconds" : "Your cards stay on your phone";
  if (fin) renderFinal(); else renderTable();
  requestAnimationFrame(placeSlot);
}

function sizeClass(n) { return n <= 8 ? "size-5" : "size-24"; }
function renderTable() {
  const s = state, ph = s.phase, seats = s.seats, n = seats.length;
  const size = sizeClass(n), table = $("table");
  table.className = `saloon-table ${size}`;
  table.style.width = size === "size-24" ? `${Math.min(1452, 1060 + (n - 8) * 26)}px` : "";
  $("slotPh").className = `dealer-ph ${size === "size-5" ? "size-5-slot" : "size-24-slot"}`;
  // felt middle: the dealer's cards and what they show, then the lock-in count or the results
  const d = s.dealer || { cards: [] }, cw = size === "size-5" ? 104 : 96, ch = Math.round(cw * 1.4);
  let mid = "";
  if (ph === "bet") {
    mid = `<div class="lobby-call">Place your bets<small>Change your bet on your phone · ${fmtClock((s.ends || 0) - now())} · then the next hand deals</small></div>`;
  } else if (ph === "lobby" || ph === "welcome") {
    const call = ph === "welcome" ? "Cards are comin' out" : n ? `Game starts in ${fmtClock((s.ends || 0) - now())}` : "Scan the code to sit";
    mid = `<div class="lobby-call">${esc(call)}<small>${n ? `${n} at the table · ${s.hands} hands · everyone starts with ${fmt(s.start)} free play chips` : "Free play blackjack · one dealer · up to 24 players"}</small></div>`;
  } else {
    const cards = d.cards.map((c) => cardSVG(c, { w: cw, h: ch })).join("");
    const shows = d.blackjack ? `<div class="shows bj">Dealer blackjack<small>Hole card flipped</small></div>`
      : d.bust ? `<div class="shows bust">Dealer busts with ${d.total}<small>Everyone still standing wins</small></div>`
      : ph === "dealer" || ph === "results" ? `<div class="shows">Dealer has ${d.total}${d.soft && d.total < 21 ? " (soft)" : ""}<small>Stands on all 17s · blackjack pays 3:2</small></div>`
      : `<div class="shows">Shows ${d.total === 11 ? "an ace" : d.total}<small>Hole card stays down</small></div>`;
    let bar = "";
    if (ph === "results" && s.counts) {
      const c = s.counts;
      const movers = seats.filter((x) => x.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 4).map((x) => `${esc(x.name)} <b>+${fmt(x.delta)}</b>`).join("<i></i>");
      bar = `<div class="result-bar"><div class="result-counts"><span class="pill win">${c.win + c.blackjack} won</span><span class="pill bj">${c.blackjack} blackjack</span><span class="pill lose">${c.lose} lost</span><span class="pill bust">${c.bust} bust</span><span class="pill push">${c.push} push</span></div>${movers ? `<div class="movers">Top movers <em>·</em> ${movers}</div>` : ""}</div>`;
    } else if (ph === "deal" || ph === "act") {
      const hand = seats.filter((x) => x.inHand);
      bar = `<div class="locked-bar"><div class="count">${s.locked} of ${s.inHand} locked in</div><div class="dots">${hand.map((x) => `<i class="${x.status !== "thinking" ? "on" : ""}"></i>`).join("")}</div></div>`;
    }
    mid = `<div class="cards">${cards}</div>${shows}${bar}`;
  }
  const midSig = mid; if ($("feltMid")._sig !== midSig) { $("feltMid").innerHTML = mid; $("feltMid")._sig = midSig; }
  renderStools(seats, size);
  renderRows($("rows"), s.seats, 10);
  $("stSub").textContent = ph === "results" ? "after this hand" : "free play chips";
  $("nextK").textContent = ph === "lobby" ? "Main bar · drop in" : "Late? Sit right down";
  const open = Math.max(0, (s.max || 24) - n);
  $("nextC").innerHTML = ph === "lobby" ? `The table grows as you join<small>${open} stool${open === 1 ? "" : "s"} still open</small>` : `The table grows as you join<small>Late joiners sit the next hand · ${open} open</small>`;
}

function renderStools(seats, size) {
  const el = $("stools"), table = $("table");
  const W = table.clientWidth || (size === "size-5" ? 980 : 1452), H = table.clientHeight || (size === "size-5" ? 390 : 480);
  const seat = size === "size-5" ? 78 : seats.length > 16 ? 50 : 60;
  const pts = stoolPoints(Math.max(1, seats.length), W, H);
  const ph = state.phase;
  const html = seats.map((p, i) => {
    const pt = pts[i];
    let cls = p.status || "next", label = STATUS[p.status] || "";
    if ((ph === "results" || ph === "final") && p.outcome) { cls = p.outcome; label = OUTCOME[p.outcome]; }
    else if (ph === "lobby" || ph === "welcome" || ph === "bet") { cls = "next"; label = ph === "bet" ? "Betting" : "Seated"; }
    const dl = ph === "results" && p.inHand ? `<div class="dl ${p.delta > 0 ? "up" : p.delta < 0 ? "dn" : ""}">${p.delta > 0 ? "+" : ""}${p.delta ? fmt(p.delta) : "±0"}</div>` : "";
    const bt = p.bet ? `<div class="bt">Bet ${fmt(p.bet)}</div>` : "";
    return `<div class="stool ${esc(cls)}${p.away ? " away" : ""}" style="left:${pt.x.toFixed(1)}px;top:${pt.y.toFixed(1)}px;--seat:${seat}px"><div class="face"><img src="${esc(face(p))}" alt=""></div><div class="nm">${esc(p.name)}</div><div class="st">${esc(label)}</div>${bt}${dl}</div>`;
  }).join("");
  const k = html + W + "x" + H; if (el._sig !== k) { el.innerHTML = html; el._sig = k; }
}

function renderRows(el, seats, max) {
  const list = [...seats].sort((a, b) => a.rank - b.rank).slice(0, max);
  const html = list.length ? list.map((p, i) => `<div class="row${i === 0 && state.phase !== "lobby" ? " lead" : ""}"><span class="pos" style="color:${esc(p.color)}">${p.rank}</span><span class="av" style="color:${esc(p.color)}"><img src="${esc(face(p))}" alt=""></span><span class="nm">${esc(p.name)}</span><span class="pts">${fmt(p.chips)}</span></div>`).join("")
    : `<div class="empty-side">Nobody's seated yet. Scan the code with your phone to pull up a stool. Everyone starts with 1,000 free play chips.</div>`;
  if (el._sig !== html) { el.innerHTML = html; el._sig = html; }
}

function renderFinal() {
  const s = state, champ = [...s.seats].sort((a, b) => a.rank - b.rank)[0];
  const key = `${s.gameNo}:${champ && champ.id}:${champ && champ.chips}`;
  if ($("champ")._sig !== key) {
    $("champ")._sig = key;
    $("champ").innerHTML = champ ? `${badgeSVG()}<div class="want">Wanted</div><div class="title">Saloon Champion</div><div class="champ-slot" id="champPh"></div>
      <div class="face"><img src="${esc(face(champ))}" alt=""></div><div class="nm">${esc(champ.name)}</div>
      <div class="reward">${fmt(champ.chips)} chips<small>Chip leader after ${s.hands} hands · free play</small></div>`
      : `<div class="want">Wanted</div><div class="title">Saloon Champion</div><div class="champ-slot" id="champPh"></div>`;
  }
  renderRows($("finRows"), s.seats, 10);
  $("finNext").innerHTML = `A new Saloon starts in ${fmtClock((s.ends || 0) - now())}<small>The table starts small again · fresh 1,000-chip stacks</small>`;
  loadPromo();
}

let promoAt = 0;
function loadPromo() {
  if (Date.now() - promoAt < 60e3) return; promoAt = Date.now();
  fetch("/api/saloon/promo").then((r) => r.json()).then((p) => {
    const ben = (p.benefits && p.benefits.length ? p.benefits : ["Earn points on every visit that add up to discounts on your tab", "A birthday coupon to celebrate with us", "Free to join with just your phone number"]);
    const head = esc(p.headline || "Join the GravCap Rewards Club").replace(/Rewards Club$/, "<em>Rewards Club</em>");
    $("promo").innerHTML = `<div class="promo-kicker">Now at GravCap</div><img class="promo-logo" src="/assets/gravcap-logo.png" alt="GravCap Brewing"><h2>${head}</h2>
      <ul>${ben.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>
      <div class="promo-qr">${p.qr ? `<div class="qr-pad">${p.qr}</div><b>Scan to join</b><span>Free · takes 30 seconds</span>` : `<b>Ask your server</b><span>Join with just your phone number</span>`}</div>`;
  }).catch(() => { promoAt = 0; });
}

setInterval(render, 500);

// ---- one ticker: the back office's specials and events, with the free play line first ----
fetch("/api/tv-feed").then((r) => r.json()).then((j) => {
  const items = (j.items || []).map((i) => `<em>${esc(i.title)}</em>${i.price ? "&nbsp;· " + esc(i.price) : ""}${i.when ? "&nbsp;· " + esc(i.when) : ""}`);
  if (!items.length) return;
  const once = `<span class="tk-run">Free play only — saloon chips have no cash value<i></i>${items.join("<i></i>")}<i></i></span>`;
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
