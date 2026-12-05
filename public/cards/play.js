// GravCap Card Night phone (the player terminal): join with the saved GravCap profile (name + selfie, shared with the other games),
// then your private hand and your legal actions. The dealer dog is a small round icon in the top bar; his short lines pop over the page.
// Free play only: gravel chips and points have no cash value.
import { cardSVG, stackChips, SUITS } from "./ui.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const q = new URLSearchParams(location.search);
const room = /^[a-z0-9-]{1,32}$/.test(q.get("room") || "") ? q.get("room") : "bar";
const fmt = (n) => Number(n || 0).toLocaleString("en-US");
const fmtClock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const PERSON = "/kart/person.svg";
const SUITNAME = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" };
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
let pid = store.get("gravcap.kart.pid"); if (!/^[a-z0-9]{6,24}$/.test(pid || "")) { pid = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join(""); store.set("gravcap.kart.pid", pid); }
let myName = store.get("gravcap.player.name") || "", mySelfie = store.get("gravcap.player.selfie") || "";

let ws, retry = 500, joined = store.get("gravcap.cards.joined") === room, me = null, state = { phase: "idle", players: [] }, off = 0, closed = false, full = false;
let sel = new Set(), alone = false, raiseTo = 0, screenKey = "", dragging = false;
const now = () => Date.now() + off;
const P = () => new Map(state.players.map((p) => [p.id, p]));
const face = (p) => (p && p.sv ? `/api/cards/${encodeURIComponent(room)}/selfie/${p.id}?v=${p.sv}` : PERSON);
window.__cards = () => ({ me, state }); // QA hook

// ---- the dealer dog's lines ----
const LINES = { turn: ["Your turn, partner.", "You're up, partner.", "Cards to you, partner."], deal: ["Cards are coming.", "Shuffle up and deal."],
  advance: ["You're headed to the Gravel Capital Final Table!"], out: ["Tough break, partner. Thanks for playing."], champ: ["Champion of the night!"], win: ["Nice pot, partner!"], goout: ["Rummy! Nicely done."] };
let bubbleT = 0, bubbleKind = "";
function say(kind) {
  const list = LINES[kind]; if (!list) return;
  const b = $("bubble"); b.textContent = list[Math.floor(Math.random() * list.length)]; b.classList.remove("hidden"); bubbleKind = kind;
  $("dog").classList.remove("talk"); void $("dog").offsetWidth; $("dog").classList.add("talk");
  clearTimeout(bubbleT); bubbleT = setTimeout(() => b.classList.add("hidden"), 2600);
}
let prev = {};
function lines(m) {
  if (m.myTurn && !prev.myTurn) say("turn");
  if (!m.myTurn && prev.myTurn && bubbleKind === "turn") { clearTimeout(bubbleT); $("bubble").classList.add("hidden"); } // the turn passed: drop the stale line
  if (m.status === "advancing" && prev.status !== "advancing") say("advance");
  if (m.status === "out" && prev.status && prev.status !== "out" && state.phase !== "lobby") say("out");
  if (state.phase === "champion" && state.champion?.pids?.includes(pid) && prev.phase !== "champion") say("champ");
  prev = { myTurn: m.myTurn, status: m.status, phase: state.phase };
}

function toast(msg, ms = 2400) { const t = $("toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add("hidden"), ms); }
function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function sendJoin() { send({ t: "join", pid, name: myName, selfie: mySelfie || null }); }
function act(m) { send({ t: "act", ...m }); sel = new Set(); }
function connect() {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/cards/${encodeURIComponent(room)}`);
  ws.onopen = () => { retry = 500; if (joined) sendJoin(); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === "state") { if (m.now) off = m.now - Date.now(); const was = state.phase; state = m; if (m.phase === "idle" && was !== "idle") { joined = false; me = null; closed = false; store.set("gravcap.cards.joined", ""); } render(); }
    else if (m.t === "you") { me = m; lines(m); render(); }
    else if (m.t === "closed") { closed = true; joined = false; store.set("gravcap.cards.joined", ""); render(); }
    else if (m.t === "full") { full = true; joined = false; render(); }
  };
  ws.onclose = (e) => { if (e.code === 4000) { toast("You opened Card Night on another screen."); return; } setTimeout(connect, retry); retry = Math.min(8000, retry * 2); };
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
  if (joined) sendJoin(); screenKey = ""; render();
};

function setView(html) { if ($("view")._html === html) return; $("view")._html = html; $("view").innerHTML = html; }

// ---- render ----
function render() {
  if (dragging) return;
  const s = state, ph = s.phase;
  $("gname").textContent = s.game ? (s.game === "holdem" ? "Hold'em" : s.gameName) : "Card Night";
  const timer = $("timer"), showT = !!(me && me.myTurn && me.turnEnds && !s.paused);
  timer.classList.toggle("hidden", !showT);
  if (showT) { const left = Math.max(0, me.turnEnds - now()); $("tTxt").textContent = fmtClock(left); $("tArc").style.strokeDashoffset = String(150.8 * (1 - Math.min(1, left / (s.ms?.ACT || 20000)))); }
  if (ph === "idle") { $("sub").textContent = "Not running"; return setView(`<div class="card"><div class="want">GravCap Card Night</div><h1>Not running right now</h1><p>When staff open the lobby from the TV switcher or the Card Night page, scan the code on the TV again.</p><div class="rules"><b>Free play:</b> chips and points have no cash value.</div></div>`); }
  if (!joined) return joinScreen();
  if (!me) return setView(`<div class="card"><p>Connecting…</p></div>`);
  if (s.paused) $("sub").textContent = "Paused by staff";
  if (ph === "champion") return champScreen();
  if (ph === "lobby" || ph === "countdown") return waitScreen();
  if (me.status === "bench") return msg("Waiting for a seat", `${s.gameName} needs full pits of 4. You're next in line — staff can hold a seat for you.`);
  if (me.status === "advancing") return msg("You're through!", "You're headed to the Gravel Capital Final Table. Keep this page open.", "Final Table");
  if (me.status === "out") return outScreen();
  $("sub").textContent = `${me.status === "final" ? "Gravel Capital Final Table" : `Pit ${me.pit} · Opening heat`}${s.paused ? " · paused" : ""}`;
  if (me.done) return msg("Your pit is finished", "Hang tight while the other pits finish. The TV shows who advances.", `Pit ${me.pit}`);
  if (s.game === "holdem") return holdem();
  if (s.game === "euchre") return trick("euchre");
  if (s.game === "spades") return trick("spades");
  if (s.game === "rummy") return rummy();
}

function msg(title, body, kick = "Card Night") {
  setView(`<div class="card"><div class="want">${esc(kick)}</div><h1>${esc(title)}</h1><p>${esc(body)}</p><div class="rules"><b>Free play:</b> chips and points have no cash value.</div></div>`);
}

function joinScreen() {
  $("sub").textContent = state.gameName ? `${state.gameName} · free play` : "Free play";
  if (closed || (state.phase !== "lobby" && !me)) return msg("The lobby is closed", "Card Night is under way. Late join is only while the lobby is open — catch the next one!");
  if (full) return msg("The tables are full", "Card Night seats up to 24.");
  const key = `join:${mySelfie.length}`; if (screenKey === key && $("nm")) return; screenKey = key;
  setView(`<div class="card"><div class="want">${esc(state.gameName)} · Card Night</div><h1>Take a seat</h1>
    <p>Your cards stay on this phone. The TV shows the tables. Standard ${esc(state.gameName)} rules.</p>
    <div class="you-row"><div class="face" style="background-image:url('${mySelfie || PERSON}')"></div>
      <div><button class="btn ghost" id="snap" type="button">${mySelfie ? "Retake selfie" : "Add a selfie"}</button><p style="margin-top:4px;font-size:12px">Your selfie is your seat on the TV.</p></div></div>
    <input type="text" id="nm" maxlength="16" placeholder="First name" value="${esc(myName)}" autocomplete="given-name">
    <button class="btn go" id="join" type="button">Join Card Night</button>
    <div class="rules"><b>Free play only:</b> no real-money bets or buy-ins. Chips and points have no cash value.</div></div>`);
  $("snap").onclick = () => $("cam").click();
  $("join").onclick = () => {
    const n = $("nm").value.trim(); if (!n) { toast("Add your first name."); return; }
    myName = n.slice(0, 16); store.set("gravcap.player.name", myName); joined = true; store.set("gravcap.cards.joined", room); screenKey = ""; sendJoin(); render();
  };
}

function waitScreen() {
  const s = state;
  $("sub").textContent = s.phase === "countdown" ? "Shuffle up" : "Lobby open";
  const n = s.players.length;
  setView(`<div class="card"><div class="want">${esc(s.gameName)} · Card Night</div><h1>${s.phase === "countdown" ? "Cards in a moment" : "You're in"}</h1>
    <div class="you-row"><div class="face" style="background-image:url('${mySelfie || PERSON}')"></div><div><b style="font-size:20px;color:#fff">${esc(myName)}</b><p style="margin-top:2px">${me.lobbyPit ? `Seated in Pit ${me.lobbyPit}` : "Seated"}${s.teams ? " · partners are drawn when staff deal" : ""}</p></div></div>
    ${s.phase === "countdown" ? `<div class="clock"><em>Deal in</em><b>${fmtClock(s.ends - now())}</b><span>Keep this page open</span></div>` : `<div class="clock"><em>Players</em><b>${n}</b><span>Staff deal when everyone's in</span></div>`}
    <div class="rules"><b>${esc(s.gameName)}:</b> ${esc(blurb(s.game))}</div>
    <div class="rules"><b>Free play:</b> chips and points have no cash value.</div></div>`);
}
function blurb(g) {
  return { holdem: "standard no-limit Hold'em. 10,000 gravel chips, blinds 100/200 (they go up once). The Pit Boss button is the dealer button. Chip leaders advance.",
    euchre: "standard euchre, game to 10. Partners sit across. Going alone is allowed; stick the dealer. Top 2 teams advance.",
    spades: "standard spades with nil and bags, a 4-hand match. Partners sit across. Top 2 teams advance.",
    rummy: "draw, meld, lay off, discard, go out. First to 100. Pit winners advance." }[g] || "";
}
function outScreen() {
  $("sub").textContent = "Thanks for playing";
  msg("That's your night", state.phase === "final" ? "The Gravel Capital Final Table is on the TV now." : "Watch the TV for who advances.", "Card Night");
}
function champScreen() {
  const c = state.champion || { pids: [], names: [] }, mine = c.pids.includes(pid);
  $("sub").textContent = "Champion";
  setView(`<div class="card"><div class="want">Gravel Capital Final Table</div><h1>${mine ? "You're the champion!" : `${esc(c.names.join(" & "))} take${c.pids.length > 1 ? "" : "s"} the night`}</h1>
    <p>${esc(state.gameName)} · ${esc(c.detail || "")}</p>${c.prize && mine ? `<div class="coach">🏆 ${esc(c.prize)} — see the staff.</div>` : ""}
    <div class="rules"><b>Free play:</b> chips and points have no cash value.</div></div>`);
}

function seatStrip(fmtSub) {
  const map = P(), pit = state.final && state.phase === "final" ? state.final : (state.pits || []).find((p) => p.no === me.pit);
  if (!pit) return "";
  const v = pit.view, n = pit.pids.length;
  return `<div class="seats">${pit.pids.map((id, i) => { const p = map.get(id), sv = v.seats[i]; const team = state.teams ? (i % 2 ? " b" : " a") : "";
    return `<div class="seat${v.turn === i ? " turn" : ""}${team}${fmtSub.dim && fmtSub.dim(sv, i) ? " dim" : ""}"><div class="face" style="background-image:url('${face(p)}')"></div><div class="nm">${id === pid ? "You" : esc(p?.name || "Player")}${(state.game === "holdem" ? v.button : v.dealer) === i ? " · PB" : ""}</div><div class="stk">${esc(fmtSub.sub(sv, i))}</div></div>`; }).join("")}</div>`;
}
const myPit = () => (state.phase === "final" ? state.final : (state.pits || []).find((p) => p.no === me.pit));

function holdem() {
  const pit = myPit(); if (!pit) return; const v = pit.view, L = me.legal, map = P(), mySeat = v.seats[me.seat];
  const board = v.board.length ? v.board.map((c) => cardSVG(c, { w: 50, h: 70 })).join("") : `<span style="color:#cdc8b9;font-weight:800;font-size:13px">${v.street === "pre" ? "Pre-flop" : ""}</span>`;
  let line = `Pot ${fmt(v.pot)}`, sub = v.turn >= 0 ? (v.turn === me.seat ? "Your action" : `${esc(map.get(pit.pids[v.turn])?.name || "Player")} to act`) : "";
  if (v.showdown) { const names = v.showdown.winners.map((i) => (pit.pids[i] === pid ? "You" : map.get(pit.pids[i])?.name || "Player")); line = `${names.join(" & ")} ${names.length > 1 ? "split" : names[0] === "You" ? "win" : "wins"} ${fmt(v.showdown.pot)}`; sub = v.showdown.name || "Everyone else folded"; if (v.showdown.winners.includes(me.seat) && prev.sd !== v.handNo) { prev.sd = v.handNo; say("win"); } }
  const hole = (me.hole || []).map((c, k) => `<span class="c${k + 1}">${cardSVG(c, { w: 92, h: 128 })}</span>`).join("");
  if (L && L.raise) { if (raiseTo < L.minTo || raiseTo > L.maxTo || prev.rk !== `${v.handNo}:${v.street}:${L.currentBet}`) { raiseTo = L.minTo; prev.rk = `${v.handNo}:${v.street}:${L.currentBet}`; } }
  const dis = L ? "" : "disabled";
  const html = `${seatStrip({ sub: (s) => (s.inHand || s.chips ? fmt(s.chips) : "Out") + (s.bet ? ` · ${fmt(s.bet)}` : ""), dim: (s) => !s.inHand && v.street !== "done" })}
    <div class="felt-card"><div class="kicker">Community cards</div><div class="row-cards">${board}</div><div class="potb"><b>${line}</b><span>${sub}</span></div></div>
    <div class="hole">${hole || `<p>Sitting this hand out</p>`}</div>
    <div class="meta"><div><div class="lab">Your stack</div><b>${fmt(mySeat.chips)}</b><div class="chips">${stackChips(mySeat.chips, 20)}</div></div><div style="text-align:right"><div class="lab">To call</div><b>${L ? fmt(L.toCall) : "–"}</b></div></div>
    <div class="acts"><button class="btn fold" id="fold" ${dis}>Fold</button><button class="btn call" id="call" ${dis}>${L ? (L.check ? "Check" : `Call ${fmt(L.toCall)}`) : "Check"}</button><button class="btn raise" id="raise" ${L && L.raise ? "" : "disabled"}>${L && L.currentBet ? "Raise" : "Bet"}</button></div>
    ${L && L.raise ? `<div class="slider"><div class="r"><span>${L.currentBet ? "Raise to" : "Bet"}</span><b id="rv">${fmt(raiseTo)}</b><button class="btn ghost" id="allin" type="button" style="padding:6px 10px">All in</button></div><input type="range" id="rs" min="${L.minTo}" max="${L.maxTo}" step="${v.blinds[0]}" value="${raiseTo}"></div>` : ""}
    <div class="foot">Gravel chips have no cash value. Your cards stay on this phone.${me.myTurn ? " 20 seconds to act — then a free check, or a fold." : ""}</div>`;
  setView(html);
  if (L) {
    $("fold").onclick = () => act({ a: "fold" }); $("call").onclick = () => act({ a: L.check ? "check" : "call" });
    if (L.raise) { $("raise").onclick = () => act({ a: "raise", to: raiseTo }); $("allin").onclick = () => act({ a: "allin" });
      const rs = $("rs");
      rs.addEventListener("pointerdown", () => { dragging = true; }); rs.addEventListener("touchstart", () => { dragging = true; }, { passive: true });
      const done = () => { dragging = false; };
      rs.addEventListener("pointerup", done); rs.addEventListener("touchend", done); rs.addEventListener("change", done); rs.addEventListener("blur", done);
      rs.oninput = (e) => { raiseTo = Math.min(L.maxTo, Math.max(L.minTo, Number(e.target.value))); if (L.maxTo - raiseTo < v.blinds[0]) raiseTo = L.maxTo; $("rv").textContent = fmt(raiseTo); }; }
  }
}

function handButtons(cards, okList, opts = {}) {
  const w = opts.w || 56, h = opts.h || 78;
  return `<div class="hand">${cards.map((c) => `<button type="button" data-card="${c}" class="${opts.select ? (sel.has(c) ? "sel" : "") : okList ? (okList.includes(c) ? "ok" : "no") : ""}">${cardSVG(c, { w, h })}</button>`).join("")}</div>`;
}

function trick(g) {
  const pit = myPit(); if (!pit) return; const v = pit.view, L = me.legal, map = P(), n = pit.pids.length, us = me.seat % 2;
  const nm = (i) => (pit.pids[i] === pid ? "You" : map.get(pit.pids[i])?.name || "Player");
  const partner = map.get(me.partner);
  // trick: cards placed toward each player, my seat at the bottom
  const rel = (i) => (i - me.seat + 4) % 4, spot = [[50, 80], [14, 50], [50, 24], [86, 50]];
  const tr = (v.trick || []).map((x) => { const [l, t] = spot[rel(x.seat)]; return `<div class="tc" style="left:${l}%;top:${t}%">${cardSVG(x.card, { w: 44, h: 62 })}<small>${esc(nm(x.seat))}</small></div>`; }).join("");
  const score = `<div class="score"><div class="us"><div class="lab">You & ${esc(partner?.name || "partner")}</div><b>${v.score[us]}</b>${g === "spades" ? ` <span class="lab">bags ${v.bags[us]}</span>` : ""}</div><div><div class="lab">Them</div><b>${v.score[1 - us]}</b>${g === "spades" ? ` <span class="lab">bags ${v.bags[1 - us]}</span>` : ""}</div></div>`;
  let info = "";
  if (g === "euchre") info = `${v.trump ? `Trump ${SUITS[v.trump].glyph} ${SUITNAME[v.trump]} · ` : ""}tricks ${v.tricks[us]}–${v.tricks[1 - us]} · game to ${v.target}`;
  else info = `Hand ${v.handNo} of ${v.hands}${v.broken ? " · spades broken" : ""}`;
  let controls = "", coach = "", okList = null;
  if (L && L.phase === "bid1") {
    controls = `<div class="felt-card"><div class="kicker">Turned up</div><div class="row-cards">${cardSVG(L.upcard, { w: 60, h: 84 })}</div></div>
      <div class="acts two"><button class="btn call" id="order">${L.dealer ? "Pick it up" : "Order it up"}</button><button class="btn" id="pass">Pass</button></div>
      <label class="toggle"><input type="checkbox" id="alone" ${alone ? "checked" : ""}> Go alone</label>`;
    if (v.handNo === 1) coach = `<div class="coach">Order it up to make ${SUITNAME[L.upcard[1]]} trump — your team then needs 3 of 5 tricks. Pass if you're not sure.</div>`;
  } else if (L && L.phase === "bid2") {
    controls = `<div class="suits">${L.suits.map((s) => `<button class="btn${"HD".includes(s) ? " red" : ""}" data-suit="${s}">${SUITS[s].glyph}</button>`).join("")}</div>
      ${L.canPass ? `<div class="acts two" style="grid-template-columns:1fr"><button class="btn" id="pass">Pass</button></div>` : `<div class="coach">Stick the dealer: you're the Pit Boss, so you must name trump.</div>`}
      <label class="toggle"><input type="checkbox" id="alone" ${alone ? "checked" : ""}> Go alone</label>`;
  } else if (L && L.phase === "discard") { controls = `<div class="coach">You picked up the card. Tap one card to discard.</div>`; okList = L.cards; }
  else if (L && L.phase === "bid") {
    controls = `<div class="lab" style="margin-top:10px;text-align:center;font-weight:900;color:#fae4b6">Your bid · tricks you and your partner will take${L.partnerBid !== null ? ` · partner bid ${L.partnerBid === 0 ? "Nil" : L.partnerBid}` : ""}</div>
      <div class="bids"><button class="btn nil" data-bid="0">Nil</button>${Array.from({ length: 13 }, (_, k) => `<button class="btn" data-bid="${k + 1}">${k + 1}</button>`).join("")}</div>`;
    if (v.handNo === 1) coach = `<div class="coach">Count your sure tricks: aces, kings, and high spades. Nil means you take no tricks (100 points if you make it).</div>`;
  } else if (L && L.phase === "play") { okList = L.cards; if (v.handNo === 1 && !v.trick.length && (me.hand || []).length >= (g === "euchre" ? 5 : 13)) coach = `<div class="coach">Your playable cards are lifted. Follow the suit that was led if you can.</div>`; }
  const status = v.turn >= 0 ? (v.turn === me.seat ? "Your turn" : `${esc(nm(v.turn))}'s turn`) : (v.lastResult ? "Hand scored" : "");
  const html = `${seatStrip({ sub: (s, i) => (g === "spades" ? (s.bid === null ? "…" : `${s.bid === 0 ? "Nil" : s.bid} · ${s.tricks}`) : i === v.sitOut ? "Sitting out" : s.last || `${s.n} cards`) })}
    ${score}<div class="felt-card"><div class="kicker">${esc(info)}</div><div class="trick">${tr}</div><div class="potb"><span>${status}</span></div></div>
    ${controls}${coach}${handButtons(me.hand || [], okList)}<div class="foot">Free play. Your hand stays on this phone.${me.myTurn ? " 20 seconds — then a legal card is played for you." : ""}</div>`;
  setView(html);
  for (const b of document.querySelectorAll("[data-card]")) b.onclick = () => { if (!L) return; const c = b.dataset.card; if (L.phase === "discard") act({ a: "discard", card: c }); else if (L.phase === "play" && L.cards.includes(c)) act({ a: "play", card: c }); };
  for (const b of document.querySelectorAll("[data-suit]")) b.onclick = () => { act({ a: "call", suit: b.dataset.suit, alone }); alone = false; };
  for (const b of document.querySelectorAll("[data-bid]")) b.onclick = () => act({ a: "bid", bid: +b.dataset.bid });
  if ($("order")) $("order").onclick = () => { act({ a: "order", alone }); alone = false; };
  if ($("pass")) $("pass").onclick = () => act({ a: "pass" });
  if ($("alone")) $("alone").onchange = (e) => { alone = e.target.checked; };
}

// ---- rummy ----
const RUN = "A23456789TJQKA";
function meldType(cards) {
  if (cards.length < 3) return null;
  if (cards.length <= 4 && cards.every((c) => c[0] === cards[0][0]) && new Set(cards.map((c) => c[1])).size === cards.length) return "set";
  if (!cards.every((c) => c[1] === cards[0][1])) return null;
  for (const hi of [false, true]) { const idx = cards.map((c) => (c[0] === "A" ? (hi ? 13 : 0) : RUN.indexOf(c[0]))).sort((a, b) => a - b); if (idx.every((x, k) => k === 0 || x === idx[k - 1] + 1)) return "run"; }
  return null;
}
function rummy() {
  const pit = myPit(); if (!pit) return; const v = pit.view, L = me.legal, map = P();
  const hand = me.hand || []; for (const c of [...sel]) if (!hand.includes(c)) sel.delete(c);
  const picked = [...sel];
  const canMeld = L && L.phase === "meld" && meldType(picked);
  const fits = L && L.phase === "meld" && picked.length === 1 && v.melds.some((m) => meldType([...m.cards, picked[0]]));
  const canDiscard = L && L.phase === "meld" && picked.length === 1 && (picked[0] !== L.took || hand.length === 1);
  const melds = v.melds.length ? `<div class="melds">${v.melds.map((m) => `<div class="m">${m.cards.map((c) => cardSVG(c, { w: 30, h: 42 })).join("")}</div>`).join("")}</div>` : `<div class="potb"><span>No melds yet</span></div>`;
  let controls = "";
  if (L && L.phase === "draw") controls = `<div class="acts two"><button class="btn call" id="stock" ${L.stock ? "" : "disabled"}>Draw from stock</button><button class="btn" id="take" ${L.top ? "" : "disabled"}>Take ${L.top ? esc(L.top[0] === "T" ? "10" : L.top[0]) + SUITS[L.top[1]].glyph : "discard"}</button></div>`;
  else if (L && L.phase === "meld") controls = `<div class="acts"><button class="btn call" id="meld" ${canMeld ? "" : "disabled"}>Lay meld</button><button class="btn" id="layoff" ${fits ? "" : "disabled"}>Lay off</button><button class="btn raise" id="discard" ${canDiscard ? "" : "disabled"}>Discard</button></div>
    <div class="coach">${picked.length ? `${picked.length} selected${canMeld ? " · that's a meld" : ""}${fits ? " · fits a meld on the table" : ""}` : "Tap cards to select. Lay a set or run, lay off on a meld, then discard one card."}${L.took ? " You can't discard the card you just took." : ""}</div>`;
  const status = v.turn >= 0 ? (v.turn === me.seat ? "Your turn" : `${esc(map.get(pit.pids[v.turn])?.name || "Player")}'s turn`) : v.lastResult ? (v.lastResult.seat >= 0 ? `${pit.pids[v.lastResult.seat] === pid ? "You go" : esc(map.get(pit.pids[v.lastResult.seat])?.name || "Player") + " goes"} out · +${v.lastResult.gained}` : esc(v.lastResult.text)) : "";
  if (v.lastResult && v.lastResult.seat === me.seat && prev.go !== v.handNo) { prev.go = v.handNo; say("goout"); }
  const html = `${seatStrip({ sub: (s) => `${s.score} · ${s.n} cards` })}
    <div class="felt-card"><div class="kicker">Hand ${v.handNo} · first to ${v.target}</div>${melds}
      <div class="row-cards">${cardSVG("back", { w: 44, h: 62 })}${v.top ? cardSVG(v.top, { w: 44, h: 62 }) : ""}</div><div class="potb"><span>Stock ${v.stock} · ${status}</span></div></div>
    ${controls}${handButtons(hand, null, { select: L && L.phase === "meld", w: hand.length > 9 ? 44 : 50, h: hand.length > 9 ? 62 : 70 })}
    <div class="foot">Free play. Ace 1, face cards 10. Going out scores what's left in everyone else's hand.</div>`;
  setView(html);
  for (const b of document.querySelectorAll("[data-card]")) b.onclick = () => { if (!L || L.phase !== "meld") return; const c = b.dataset.card; sel.has(c) ? sel.delete(c) : sel.add(c); $("view")._html = ""; render(); };
  if ($("stock")) $("stock").onclick = () => act({ a: "stock" });
  if ($("take")) $("take").onclick = () => act({ a: "take" });
  if ($("meld")) $("meld").onclick = () => act({ a: "meld", cards: picked });
  if ($("layoff")) $("layoff").onclick = () => act({ a: "layoff", card: picked[0] });
  if ($("discard")) $("discard").onclick = () => act({ a: "discard", card: picked[0] });
}

setInterval(render, 500);
