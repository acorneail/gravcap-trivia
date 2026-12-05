// GravCap Saloon phone: join (name + selfie, shared with the other GravCap games), then your own hand against the dealer with Hit,
// Stand and Double. The dealer panel at the top plays the dog's idle loop and your own lines (blackjack, nice win, tough break, push,
// double down), muted and inline when the phone won't allow sound. Free play only: saloon chips have no cash value.
import { cardSVG, chipSVG, DealerMedia } from "./ui.js";
import { BETS, nextBet } from "./rules.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const q = new URLSearchParams(location.search);
const room = /^[a-z0-9-]{1,32}$/.test(q.get("room") || "") ? q.get("room") : "bar";
const fmt = (n) => Number(n || 0).toLocaleString("en-US");
const fmtClock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const ord = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const PERSON = "/kart/person.svg";
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
let pid = store.get("gravcap.kart.pid"); if (!/^[a-z0-9]{6,24}$/.test(pid || "")) { pid = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join(""); store.set("gravcap.kart.pid", pid); }
let myName = store.get("gravcap.player.name") || "", mySelfie = store.get("gravcap.player.selfie") || "";
let soundOn = store.get("gravcap.saloon.sound") !== "off";

let ws, retry = 500, joined = false, me = null, state = { phase: "lobby", seats: [], dealer: { cards: [] } }, off = 0, screen = "", full = false;
const now = () => Date.now() + off;
const OUT = { win: "You win", blackjack: "Blackjack!", lose: "Dealer wins", bust: "Bust", push: "Push" };

// ---- the dealer panel ----
const media = new DealerMedia($("dealerSlot"), { sound: () => soundOn });
window.__saloonClips = () => media.log; // QA hook
const snd = document.createElement("button"); snd.type = "button"; snd.className = "snd"; $("dealerSlot").appendChild(snd);
const paintSnd = () => { snd.textContent = soundOn ? "🔊 Dealer sound on" : "🔇 Dealer muted"; };
snd.onclick = () => { soundOn = !soundOn; store.set("gravcap.saloon.sound", soundOn ? "on" : "off"); if (soundOn) media.unlock(); paintSnd(); };
paintSnd();
// your own lines, once each per hand
let said = new Set(), sayKey = "";
function say(clip, tag = clip) {
  const k = `${me?.gameNo}:${me?.hand}`; if (k !== sayKey) { sayKey = k; said = new Set(); }
  if (said.has(tag)) return; said.add(tag); media.cue(clip, Date.now());
}
function lines(m) {
  if (!m.inHand) return;
  if (m.status === "blackjack") say("blackjack");
  if (m.status === "bust") say("tough", "lost");
  if (state.phase === "results" && m.outcome) {
    if (m.outcome === "win") say("win", "result");
    else if (m.outcome === "push") say("push", "result");
    else if (m.outcome === "lose") say("tough", "lost");
  }
}

function toast(msg, ms = 2400) { const t = $("toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add("hidden"), ms); }
function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function sendJoin() { send({ t: "join", pid, name: myName, selfie: mySelfie || null }); }
function connect() {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/saloon/${encodeURIComponent(room)}`);
  ws.onopen = () => { retry = 500; if (joined) sendJoin(); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === "state") { if (m.now) off = m.now - Date.now(); state = m; render(); }
    else if (m.t === "you") { me = m; lines(m); render(); }
    else if (m.t === "full") { full = true; joined = false; render(); }
  };
  ws.onclose = (e) => { if (e.code === 4000) { toast("You opened the Saloon on another screen."); return; } setTimeout(connect, retry); retry = Math.min(8000, retry * 2); };
}
connect();

function shrink(file) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => { const c = document.createElement("canvas"); c.width = c.height = 192; const s = Math.min(i.width, i.height); c.getContext("2d").drawImage(i, (i.width - s) / 2, (i.height - s) / 2, s, s, 0, 0, 192, 192); res(c.toDataURL("image/jpeg", 0.8)); };
    i.onerror = rej; const r = new FileReader(); r.onload = () => { i.src = r.result; }; r.readAsDataURL(file);
  });
}
$("cam").onchange = async () => {
  const f = $("cam").files && $("cam").files[0]; $("cam").value = ""; if (!f) return;
  try { mySelfie = await shrink(f); store.set("gravcap.player.selfie", mySelfie); } catch { toast("That photo couldn't be used. Try another."); }
  if (joined) sendJoin(); screen = ""; render();
};

function setView(name, html) { if (screen === name && $("view")._html === html) return; screen = name; $("view")._html = html; $("view").innerHTML = html; }

function betPicker(chips, wager, lab = "Your bet") {
  const cur = nextBet(chips, wager);
  if (chips < 50) return `<div class="bets"><div class="lab">${lab}</div><div class="bet-all">Betting ${fmt(Math.max(0, chips))} — all you have</div></div>`;
  const chosen = BETS.includes(wager) ? wager : 50;
  const on = chips >= chosen ? chosen : cur;
  return `<div class="bets"><div class="lab">${lab}</div><div class="bet-row">${BETS.map((n) => `<button type="button" class="btn bet${on === n ? " on" : ""}" data-bet="${n}"${chips < n ? " disabled" : ""}>${n}</button>`).join("")}</div></div>`;
}
function bindBets() {
  for (const b of document.querySelectorAll("[data-bet]")) b.onclick = () => { if (!b.disabled) send({ t: "bet", n: +b.dataset.bet }); };
}

// ---- screens ----
function render() {
  const s = state, ph = s.phase;
  const timer = $("timer"), showT = joined && me && (ph === "act" || ph === "bet");
  timer.classList.toggle("hidden", !showT);
  if (showT) { const left = Math.max(0, s.ends - now()); const total = ph === "bet" ? 3000 : 15000; $("tTxt").textContent = fmtClock(left); $("tLbl").textContent = ph === "bet" ? "Bet" : "Act"; $("tArc").style.strokeDashoffset = String(150.8 * (1 - Math.min(1, left / total))); }
  if (!joined) { $("sub").textContent = "Quickfire Blackjack"; return joinScreen(); }
  if (!me) return;
  if (ph === "final") return finalScreen();
  if (ph === "bet") return betScreen();
  if (ph === "lobby" || ph === "welcome" || !me.inHand) return waitScreen();
  return handScreen();
}

function joinScreen() {
  if (screen === "join") return;
  setView("join", `<div class="card">
    <div class="want">Wanted</div><h1>Pull up a stool</h1>
    <p>One table, one dealer. Everyone plays their own hand against the same dealer at once. Your cards stay on this phone.</p>
    <div class="you-row"><div class="face" style="${mySelfie ? `background-image:url('${mySelfie}')` : `background-image:url('${PERSON}')`}"></div>
      <div><button class="btn ghost" id="snap" type="button">${mySelfie ? "Retake selfie" : "Add a selfie"}</button><p style="margin-top:4px;font-size:12px">Your selfie sits on your stool on the TV.</p></div></div>
    <label for="nm">Your name</label><input id="nm" maxlength="16" autocomplete="nickname" value="${esc(myName)}" placeholder="Name or nickname">
    ${full ? `<p style="color:#6a2018">The table is full (24 seated). Try again after this game.</p>` : ""}
    <button class="btn go" id="go" type="button">Take a seat</button>
    <div class="rules"><b>Free play:</b> saloon chips have no cash value. No real-money bets or buy-ins. Everyone starts with 1,000 chips; the chip leader after 8 hands is Saloon Champion.</div>
  </div>`);
  $("snap").onclick = () => $("cam").click();
  $("go").onclick = () => {
    const n = $("nm").value.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 16);
    if (!n) { $("nm").focus(); return; }
    myName = n; store.set("gravcap.player.name", n); joined = true; full = false;
    if (soundOn) media.unlock(); // this tap lets the dealer's lines play with sound later
    sendJoin(); screen = ""; render();
  };
}

function waitScreen() {
  const s = state, ph = s.phase, n = s.seats.length, seat = s.seats.find((x) => x.id === pid);
  const lobby = ph === "lobby";
  $("sub").textContent = lobby ? "Quickfire Blackjack" : ph === "welcome" ? "Cards are comin' out" : `Hand ${s.hand} of ${s.hands}`;
  const clock = lobby ? (s.ends ? `<div class="clock"><em>Game starts in</em><b>${fmtClock(s.ends - now())}</b><span>${n} seated · ${Math.max(0, 24 - n)} stools open</span></div>` : "")
    : ph === "welcome" ? `<div class="clock"><em>First hand in</em><b>${fmtClock(s.ends - now())}</b><span>Watch the dealer on the TV</span></div>`
    : `<div class="clock"><em>You're in on</em><b>Hand ${Math.min(s.hands, s.hand + 1)}</b><span>Hand ${s.hand} is being played on the TV</span></div>`;
  setView("wait", `<div class="card">
    <div class="want">Wanted</div><h1>You're in</h1>
    <div class="you-row"><div class="face" style="background-image:url('${mySelfie || PERSON}')"></div>
      <div><div class="you">${esc(myName)}</div><div class="role">Your stool · ${fmt(seat?.chips ?? me?.chips ?? 1000)} chips</div></div></div>
    <div class="pill">${lobby ? "Seated · waiting on the deal" : ph === "welcome" ? "Seated · first hand coming" : "Seated · next hand is yours"}</div>
    ${clock}
    ${betPicker(seat?.chips ?? me?.chips ?? 1000, me?.wager, ph === "lobby" || ph === "welcome" ? "Your bet · first hand" : "Your bet · next hand")}
    ${lobby && n ? `<button class="btn go" id="start" type="button">Everyone's here. Deal now</button>` : ""}
    <div class="rules"><b>Free play:</b> saloon chips have no cash value. No real-money bets or buy-ins. Bet 50, 100, or 250 before the deal — the game never waits. 15 seconds to hit, stand, or double. Blackjack pays 3:2, the dealer stands on all 17s.</div>
  </div><div class="foot">Your cards stay on this phone. Scan the TV code — no app needed.</div>`);
  if ($("start")) $("start").onclick = () => send({ t: "start" });
  bindBets();
}

function handScreen() {
  const s = state, ph = s.phase, d = s.dealer || { cards: [] };
  $("sub").textContent = `Hand ${s.hand} of ${s.hands} · ${me.canAct ? "Your play" : ph === "results" ? "Results" : ph === "dealer" ? "Dealer's turn" : "Dealing"}`;
  const up = d.cards.map((c) => cardSVG(c, { w: 42, h: 60 })).join("");
  const dl = d.blackjack ? "Dealer blackjack" : d.bust ? `Dealer busts with ${d.total}` : ph === "dealer" || ph === "results" ? `Dealer has ${d.total}` : `Shows ${d.total === 11 ? "an ace" : d.total}`;
  const dsub = ph === "dealer" || ph === "results" ? "Stands on all 17s" : "Same dealer as the TV · hole card down";
  const n = me.cards.length, cw = n <= 2 ? 96 : n === 3 ? 88 : 78, chh = Math.round(cw * 1.4);
  const cards = me.cards.map((c) => `<div class="c">${cardSVG(c, { w: cw, h: chh })}</div>`).join("");
  let stamp = "";
  if (ph === "results" && me.outcome) stamp = `<div class="stamp ${me.outcome}">${OUT[me.outcome]} · ${me.delta > 0 ? "+" : ""}${me.delta ? fmt(me.delta) : "±0"}</div>`;
  else if (me.status === "bust") stamp = `<div class="stamp bust">Bust</div>`;
  else if (me.status === "blackjack") stamp = `<div class="stamp blackjack">Blackjack!</div>`;
  else if (me.status === "double") stamp = `<div class="stamp double">Doubled · bet ${me.bet}</div>`;
  else if (me.status === "stand") stamp = `<div class="stamp stand">${me.auto ? "Time's up · stood" : "Standing"}</div>`;
  const total = `${me.soft && me.total < 21 ? `${me.total - 10} / ` : ""}${me.total}`;
  const chips = [1000, 100, 50].filter((v, i) => me.chips >= [1000, 100, 1][i]).map((v) => chipSVG(v, 22)).join("");
  const dis = me.canAct ? "" : "disabled";
  setView("hand", `<div class="dealer-strip"><div class="up">${up}</div><div class="lab">The Dealer<b>${esc(dl)}</b><span>${esc(dsub)}</span></div></div>
    <div class="hole${n <= 2 ? " two" : ""}">${cards}</div>
    <div class="total"><em>Your hand</em><b>${total}</b>${stamp}</div>
    <div class="meta"><div><div class="lab">Your chips</div><b>${fmt(me.chips)}</b><div class="chips">${chips}</div></div><div style="text-align:right"><div class="lab">On the line</div><b>${me.bet}</b></div></div>
    <div class="acts"><button class="btn hit" id="hit" type="button" ${dis}>Hit</button><button class="btn stand" id="stand" type="button" ${dis}>Stand</button>
      <button class="btn double" id="dbl" type="button" ${me.canDouble ? "" : "disabled"}>Double</button></div>
    <div class="foot">Saloon chips have no cash value. Hit, stand, or double — 15 seconds.</div>`);
  const act = (t) => { if (!me.canAct) return; if (t === "double") say("double"); me.canAct = false; send({ t }); screen = ""; render(); };
  $("hit").onclick = () => act("hit"); $("stand").onclick = () => act("stand"); $("dbl").onclick = () => act("double");
  bindBets();
}

function betScreen() {
  const s = state, secs = Math.max(0, Math.ceil((s.ends - now()) / 1000));
  const recap = me.outcome ? `${OUT[me.outcome] || me.outcome}${me.delta ? ` · ${me.delta > 0 ? "+" : ""}${fmt(me.delta)}` : ""}` : "You're in on the next hand";
  $("sub").textContent = `Hand ${s.hand} of ${s.hands} · Change your bet`;
  setView("bet", `<div class="card">
    <div class="want">Next hand</div>
    <h1>Change your bet: ${secs}</h1>
    <div class="clock bet-clock"><em>Change your bet</em><b>${secs}</b><span>${esc(recap)} · then the next hand deals</span></div>
    ${betPicker(me.chips, me.wager, "Your bet · next hand")}
    <div class="rules"><b>Free play:</b> saloon chips have no cash value. Anyone who doesn't tap keeps their last bet. The deal does not wait.</div>
  </div>`);
  bindBets();
}

function finalScreen() {
  const s = state, list = [...s.seats].sort((a, b) => a.rank - b.rank), mine = list.find((x) => x.id === pid), champ = list[0];
  $("sub").textContent = "Saloon Champion";
  setView("final", `<div class="card">
    <div class="want">${mine && mine.rank === 1 ? "You're the" : "That's a wrap"}</div>
    ${mine && mine.rank === 1 ? `<h1>Saloon Champion</h1>` : `<div class="place">${mine ? ord(mine.rank) : "—"}</div>`}
    <p style="font-size:22px;font-weight:900;color:#5a4410">${fmt(mine?.chips ?? me.chips)} chips</p>
    ${champ && mine && mine.rank !== 1 ? `<p>${esc(champ.name)} is Saloon Champion with ${fmt(champ.chips)} chips.</p>` : ""}
    <div class="list">${list.slice(0, 8).map((p) => `<div class="r${p.id === pid ? " me" : ""}"><span>${p.rank}. ${esc(p.name)}</span><span>${fmt(p.chips)}</span></div>`).join("")}</div>
    <div class="clock"><em>Next game in</em><b>${fmtClock(s.ends - now())}</b><span>Keep this page open to stay seated</span></div>
    <div class="rules"><b>Free play:</b> saloon chips have no cash value.</div>
  </div>`);
}

setInterval(render, 500);
