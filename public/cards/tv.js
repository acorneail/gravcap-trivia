// GravCap Card Night TV: lobby (pits forming, QR), the opening pit grid (2x2 for Hold'em, 3x2 for the 4-player games), the advancement
// interstitial, the Gravel Capital Final Table, and the champion. Never shows a player's hand. The dealer dog is a round crop
// of his clips: a badge in the header during the heat, large on the final table felt, looping idle in between lines.
// Sound is unlocked by the TV click gate or the parent /tv/N page, same as Saloon. One ticker. The phone keeps the still icon.
import { cardSVG, stackChips, SUITS, DealerMedia } from "./ui.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const q = new URLSearchParams(location.search);
const room = /^[a-z0-9-]{1,32}$/.test(q.get("room") || "") ? q.get("room") : "bar";
const spectate = !!q.get("spectate");
const framed = (() => { try { return window.parent !== window; } catch { return true; } })();
const fmt = (n) => Number(n || 0).toLocaleString("en-US");
const fmtClock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const PERSON = "/kart/person.svg";
const ROOM_NAME = { bar: "Main Bar", "karaoke-20": "Karaoke Room", "party-30": "Party Room" };
const SUITNAME = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" };

let state = { phase: "idle", players: [], pits: [], ms: { COUNTDOWN: 1e4, HEAT: 9e5, FINAL_CLOCK: 12e5 } }, off = 0, retry = 500, ws, sig = "";
const now = () => Date.now() + off;
const P = () => new Map(state.players.map((p) => [p.id, p]));
const face = (p) => (p && p.sv ? `/api/cards/${encodeURIComponent(room)}/selfie/${p.id}?v=${p.sv}` : PERSON);
const faceStyle = (p) => `background-image:url('${face(p)}');--c:${p ? p.color : "#f0a92c"}`;

// ---- fit the 1920×1080 stage to any screen (guards a 0-size first paint, same as Saloon / Fair Shot / 8-Ball) ----
function fit() {
  const w = Math.max(innerWidth || 0, document.documentElement.clientWidth || 0), h = Math.max(innerHeight || 0, document.documentElement.clientHeight || 0);
  if (w < 32 || h < 32) { requestAnimationFrame(fit); return; }
  const k = Math.min(w / 1920, h / 1080);
  $("stage").style.transform = `translate(${(w - 1920 * k) / 2}px,${(h - 1080 * k) / 2}px) scale(${k})`;
}
addEventListener("resize", fit); addEventListener("pageshow", fit); addEventListener("load", fit); fit();
if (window.ResizeObserver) new ResizeObserver(fit).observe(document.documentElement);

$("qr").src = `/api/qr?d=${encodeURIComponent(`${location.origin}/cards/play?room=${room}`)}`;

// ---- the dealer: muted idle loop + event lines, with sound after the TV click gate (or the parent /tv/N page) ----
let soundOk = !spectate;
function showGate(on) { const g = $("sndGate"); if (!g || spectate) return; g.hidden = !on; }
const media = new DealerMedia($("dogHold"), {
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
window.__cardsClips = () => media.log;
window.__cardsCue = (n) => media.cue(n);
window.__cardsSound = () => { const v = media.line; return { muted: !!v.muted, volume: v.volume, paused: !!v.paused, t: v.currentTime, rs: v.readyState, src: (v.currentSrc || "").split("/").pop(), unlocked: !!media.unlocked, soundOk, current: media.current && media.current.name, attrMuted: v.hasAttribute("muted"), defaultMuted: !!v.defaultMuted, gate: !($("sndGate") && $("sndGate").hidden) }; };

function placeDog(ph) {
  const which = ph === "final" ? "final" : ph === "idle" ? "idle" : "top";
  const frame = document.querySelector(`[data-dog-frame="${which}"]`);
  if (!frame) return;
  if (media.idle.parentNode !== frame) frame.append(media.idle, media.line);
  $("dogFinal").classList.toggle("hidden", which !== "final");
  $("dogIdle").classList.toggle("hidden", which !== "idle");
  $("dogTop").style.visibility = which === "top" ? "visible" : "hidden";
}

// Infer clips from phase changes, moments, and public table state. "Your turn" and tricks only play at the
// Final Table so a four-pit heat doesn't talk over itself; big pots, all-ins, rummy, and the night beats still play anywhere.
let seen = { phase: "", hands: {}, allin: new Set(), chips: {}, trick: "", turnAt: 0, turnKey: "", potAt: 0 };
function cueFromState(s) {
  const ph = s.phase;
  if (ph === "lobby" && seen.phase !== "lobby") media.cue("welcome");
  if (ph === "countdown" && seen.phase !== "countdown") media.cue("shuffle");
  if (ph === "final" && seen.phase !== "final") media.cue("final");
  const pits = [...(s.pits || []), s.final].filter((p) => p && p.view);
  for (const p of pits) {
    const hn = p.view.handNo || 0;
    if (seen.hands[p.no] && hn > seen.hands[p.no]) media.cue("shuffle");
    seen.hands[p.no] = hn;
    for (const seat of p.view.seats || []) {
      const id = seat.pid;
      if (seat.allin) {
        const k = `${id}:${p.no}:${hn}`;
        if (!seen.allin.has(k)) { seen.allin.add(k); media.cue("allin"); }
      }
      if (s.game === "holdem" && id) {
        const prev = seen.chips[id];
        if (prev > 0 && seat.chips === 0 && !seat.allin && !seat.inHand) media.cue("beat");
        seen.chips[id] = seat.chips;
      }
    }
    if (ph === "final" && p.view.trickWinner >= 0 && p.view.trick && p.view.trick.length) {
      const tk = `${p.no}:${hn}:${(p.view.tricks || []).join("-")}:${p.view.trick.map((t) => t.card).join("")}`;
      if (tk !== seen.trick) { seen.trick = tk; media.cue("trick"); }
    }
    if (ph === "final" && p.view.turn >= 0) {
      const tk = `${p.no}:${hn}:${p.view.turn}:${p.view.phase || ""}`;
      const tnow = Date.now();
      if (tk !== seen.turnKey && tnow - seen.turnAt > 18000 && !media.current) { seen.turnKey = tk; seen.turnAt = tnow; media.cue("turn"); }
    }
  }
  seen.phase = ph;
}
function cueMoment(m) {
  if (m.k === "start") media.cue("shuffle");
  else if (m.k === "showdown") { const t = Date.now(); if (t - seen.potAt > 20000) { seen.potAt = t; media.cue("pot"); } }
  else if (m.k === "goout") media.cue("rummy");
  else if (m.k === "advance") media.cue("advance");
  else if (m.k === "champion") media.cue("champion");
  else if (m.k === "euchre" || (m.k === "nil" && /broken/i.test(m.text || ""))) media.cue("beat");
}

function connect() {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/cards/${encodeURIComponent(room)}?role=tv`);
  ws.onopen = () => { startPing(ws); retry = 500; $("conn").classList.add("hidden"); };
  ws.onmessage = (e) => {
    if (e.data === "pong") { lastPong = Date.now(); return; } const m = JSON.parse(e.data); if (m.t === "state") { if (m.now) off = m.now - Date.now(); state = m; queueMoments(m.moments || []); render(); } };
  ws.onclose = () => { $("conn").classList.remove("hidden"); setTimeout(connect, retry); retry = Math.min(8000, retry * 2); };
}
connect();

// ---- big moments: queued, one at a time, without pausing the pits ----
let lastMoment = null, mq = [], showing = false;
function queueMoments(list) {
  if (lastMoment === null) { lastMoment = list.length ? list[list.length - 1].id : 0; return; } // don't replay old ones on load
  for (const m of list) if (m.id > lastMoment) { lastMoment = m.id; mq.push(m); cueMoment(m); }
  if (!showing) nextMoment();
}
function nextMoment() {
  const m = mq.shift(); const el = $("moment");
  if (!m) { showing = false; el.classList.add("hidden"); return; }
  showing = true; el.innerHTML = `${m.pit ? `<small>Pit ${m.pit}</small>` : ""}${esc(m.text)}`; el.classList.remove("hidden");
  setTimeout(() => { el.classList.add("hidden"); setTimeout(nextMoment, 400); }, 3500);
}

// ---- seats around an oval: seat 0 at the bottom, then clockwise (the direction of play) ----
function seatPos(i, n) {
  const a = (Math.PI / 2) + (i * 2 * Math.PI) / n;
  return { left: 50 + 39 * Math.cos(a), top: 50 + 41 * Math.sin(a) };
}
const suitBadge = (s, big) => s ? `<span class="trump${"HD".includes(s) ? " red" : ""}">Trump <b>${SUITS[s].glyph}</b> ${SUITNAME[s]}</span>` : "";

function seatsHTML(pit, view, big) {
  const map = P(), n = pit.pids.length, g = state.game;
  return pit.pids.map((pid, i) => {
    const p = map.get(pid), s = view.seats[i], pos = seatPos(i, n);
    let stk = "", act = s.last || "", cls = "";
    if (g === "holdem") { stk = `${fmt(s.chips)}`; if (!s.inHand && view.street !== "done") cls += s.chips > 0 || s.folded ? " folded" : " out"; if (s.chips === 0 && !s.bet && !s.inHand) { cls += " out"; act = "Out"; } if (s.bet) act = act || `Bet ${fmt(s.bet)}`; }
    if (g === "euchre") { cls += i % 2 ? " team-b" : " team-a"; stk = i === view.sitOut ? "Sitting out" : `${s.n} card${s.n === 1 ? "" : "s"}`; }
    if (g === "spades") { cls += i % 2 ? " team-b" : " team-a"; stk = s.bid === null ? "Bidding…" : `${s.bid === 0 ? "Nil" : `Bid ${s.bid}`} · took ${s.tricks}`; act = ""; }
    if (g === "rummy") { stk = `${s.score} pts · ${s.n} card${s.n === 1 ? "" : "s"}`; }
    const dealer = g === "holdem" ? view.button === i : view.dealer === i;
    const turn = view.turn === i && !pit.done;
    if (turn) act = pit.turnEnds ? `Their turn · ${fmtClock(pit.turnEnds - now())}` : "Their turn";
    return `<div class="seat${turn ? " turn" : ""}${cls}" style="left:${pos.left}%;top:${pos.top}%">
      <div class="face" style="${faceStyle(p)}"></div>
      <div class="who">${esc(p ? p.name : "Player")}${dealer ? ' <span class="pb-tag">PB</span>' : ""}</div>
      <div class="stk">${esc(stk)}</div>${act ? `<div class="act">${esc(act)}</div>` : ""}</div>`;
  }).join("");
}

function trickHTML(pit, view, big) {
  const n = pit.pids.length, cw = big ? 72 : 34, ch = big ? 100 : 48;
  return (view.trick || []).map((x) => {
    const pos = seatPos(x.seat, n); const dx = (pos.left - 50) * (big ? 0.42 : 0.5), dy = (pos.top - 50) * (big ? 0.42 : 0.45);
    return `<div class="trick-card${view.trickWinner === x.seat ? " win" : ""}" style="left:${50 + dx}%;top:${50 + dy}%">${cardSVG(x.card, { w: cw, h: ch })}</div>`;
  }).join("");
}

function midHTML(pit, view, big) {
  const g = state.game, map = P(), cw = big ? 72 : 34, ch = big ? 100 : 48;
  const name = (seat) => esc(map.get(pit.pids[seat])?.name || "Player");
  if (g === "holdem") {
    const board = view.board.length ? view.board.map((c) => cardSVG(c, { w: cw, h: ch })).join("") : ["back", "back", "back"].map((c) => cardSVG(c, { w: cw, h: ch })).join("");
    let line = `Pot ${fmt(view.pot)}`, sub = `Hand ${view.handNo} · blinds ${fmt(view.blinds[0])} / ${fmt(view.blinds[1])}`;
    if (view.showdown) { line = `${view.showdown.winners.map(name).join(" & ")} ${view.showdown.winners.length > 1 ? "split" : "takes"} ${fmt(view.showdown.pot)}`; sub = view.showdown.name || "Everyone else folded"; }
    return `<div class="cards-row">${board}</div><div class="potl">${line}<small>${esc(sub)}</small></div>`;
  }
  if (g === "euchre") {
    const up = view.upcard ? `<div class="cards-row">${cardSVG(view.upcard, { w: cw, h: ch })}</div><div class="potl"><small>Turned up · order it?</small></div>` : "";
    const res = view.lastResult ? `<div class="potl">${esc(view.lastResult.text)}<small>${view.lastResult.team ? "Team B" : "Team A"} +${view.lastResult.pts}</small></div>` : "";
    return `${up}${view.trump && !view.trick.length && !res ? suitBadge(view.trump, big) : ""}${res}<div class="potl" style="margin-top:${view.trick.length ? (big ? 150 : 70) : 0}px${view.trick.length ? ";visibility:hidden" : ""}"><span class="tm a">${view.score[0]}</span> – <span class="tm b">${view.score[1]}</span><small>to ${view.target} · tricks ${view.tricks[0]}–${view.tricks[1]}${view.trump ? ` · ${SUITS[view.trump].glyph} trump` : ""}</small></div>`;
  }
  if (g === "spades") {
    const res = view.lastResult ? `<div class="potl"><small>Hand ${view.handNo} scored</small><span class="tm a">${view.lastResult[0].pts >= 0 ? "+" : ""}${view.lastResult[0].pts}</span> · <span class="tm b">${view.lastResult[1].pts >= 0 ? "+" : ""}${view.lastResult[1].pts}</span></div>` : "";
    return `${res}<div class="potl" style="margin-top:${view.trick.length ? (big ? 150 : 70) : 0}px${view.trick.length ? ";visibility:hidden" : ""}"><span class="tm a">${view.score[0]}</span> – <span class="tm b">${view.score[1]}</span><small>hand ${view.handNo} of ${view.hands}${view.broken ? " · spades broken" : ""}</small></div>`;
  }
  if (g === "rummy") {
    const mw = big ? 46 : 22, mh = big ? 64 : 31;
    const melds = view.melds.length ? `<div class="melds">${view.melds.slice(-(big ? 10 : 6)).map((m) => `<div class="cards-row">${m.cards.map((c) => cardSVG(c, { w: mw, h: mh })).join("")}</div>`).join("")}</div>` : "";
    const res = view.lastResult ? `<div class="potl">${view.lastResult.seat >= 0 ? `${name(view.lastResult.seat)} goes out · +${view.lastResult.gained}` : esc(view.lastResult.text)}</div>` : "";
    return `${melds}<div class="cards-row">${cardSVG("back", { w: cw, h: ch })}${view.top ? cardSVG(view.top, { w: cw, h: ch }) : ""}</div><div class="potl"><small>Stock ${view.stock} · discard · first to ${view.target}</small></div>${res}`;
  }
  return "";
}

function statusLine(pit) {
  const v = pit.view, map = P();
  if (pit.done) return "Pit finished";
  if (v.turn >= 0) { const p = map.get(pit.pids[v.turn]); return `${p ? p.name : "Player"} to act`; }
  if (state.game === "holdem" && v.showdown) return "Showdown";
  if (v.trick && v.trick.length) { const w = map.get(pit.pids[v.trickWinner]); return w ? `${w.name} takes the trick` : "Trick done"; }
  return "Dealing…";
}

function tableHTML(pit, big) {
  const v = pit.view;
  return `<div class="oval-wrap"><div class="rail"><div class="felt">
      <img class="felt-logo" src="/assets/gravcap-logo.png" alt="">
      ${big ? `<div class="felt-title">Gravel Capital Final Table</div>` : ""}
      ${["euchre", "spades"].includes(state.game) ? trickHTML(pit, v, big) : ""}
      <div class="mid">${midHTML(pit, v, big)}</div>
    </div></div>${seatsHTML(pit, v, big)}${pit.done && !big ? `<div class="pit-done">${esc(pitResult(pit))}</div>` : ""}</div>`;
}
function pitResult(pit) {
  const v = pit.view, map = P(), name = (i) => map.get(pit.pids[i])?.name || "Player";
  if (state.game === "holdem") { const best = v.seats.map((s, i) => [s.chips, i]).sort((a, b) => b[0] - a[0])[0]; return `${name(best[1])} leads · ${fmt(best[0])}`; }
  if (state.game === "rummy") { const best = v.seats.map((s, i) => [s.score, i]).sort((a, b) => b[0] - a[0])[0]; return `${name(best[1])} wins · ${best[0]} pts`; }
  const w = v.score[0] >= v.score[1] ? 0 : 1; return `${name(w)} & ${name(w + 2)} win · ${v.score[w]}–${v.score[1 - w]}`;
}

// ---- side panel ----
function standings() {
  const map = P(), g = state.game; let rows = [];
  const pits = state.phase === "heat" ? state.pits : state.final ? [state.final] : [];
  const pitLabel = (pit) => (pit.no ? `Pit ${pit.no}` : "Final table");
  if (g === "holdem") {
    pits.forEach((pit) => { const lead = Math.max(...pit.view.seats.map((s) => s.chips)); pit.pids.forEach((pid, i) => rows.push({ pid, score: pit.view.seats[i].chips, sub: pitLabel(pit) + (pit.view.seats[i].chips === lead ? " · pit lead" : ""), lead: pit.view.seats[i].chips === lead })); });
    rows.sort((a, b) => b.score - a.score);
    return { title: state.phase === "final" ? "Final table" : "Chip leaders", sub: "gravel chips", html: rows.slice(0, 10).map((r, k) => row(k + 1, [map.get(r.pid)], map.get(r.pid)?.name, r.sub, fmt(r.score), r.lead)).join("") };
  }
  if (g === "euchre" || g === "spades") {
    pits.forEach((pit) => [0, 1].forEach((tm) => rows.push({ pids: [pit.pids[tm], pit.pids[tm + 2]], score: pit.view.score[tm], sub: pitLabel(pit) + (g === "spades" ? ` · bags ${pit.view.bags[tm]}` : ""), lead: pit.view.score[tm] > pit.view.score[1 - tm] })));
    rows.sort((a, b) => b.score - a.score);
    return { title: "Teams", sub: g === "euchre" ? "game to 10" : "4-hand match", html: rows.slice(0, 12).map((r, k) => row(k + 1, r.pids.map((x) => map.get(x)), r.pids.map((x) => map.get(x)?.name || "Player").join(" & "), r.sub, String(r.score), r.lead)).join("") };
  }
  pits.forEach((pit) => pit.pids.forEach((pid, i) => rows.push({ pid, score: pit.view.seats[i].score, sub: pitLabel(pit) })));
  rows.sort((a, b) => b.score - a.score);
  return { title: "Scores", sub: `first to ${pits[0]?.view.target || 100}`, html: rows.slice(0, 10).map((r, k) => row(k + 1, [map.get(r.pid)], map.get(r.pid)?.name, r.sub, String(r.score), k === 0)).join("") };
}
function row(pos, ps, name, sub, pts, lead) {
  return `<div class="row${lead ? " lead" : ""}"><span class="pos">${pos}</span><span class="av"><div class="face" style="${faceStyle(ps[0])}"></div></span>
    <span class="nm">${esc(name || "Player")}<span class="grp" style="display:block">${esc(sub)}</span></span><span class="pts">${esc(pts)}</span></div>`;
}

// ---- render ----
function setPlay(html) { const key = html; if (key !== sig) { sig = key; $("play").innerHTML = html; } }
function render() {
  const s = state, ph = s.phase, map = P();
  $("gname").textContent = s.game ? (s.game === "holdem" ? "Hold'em" : s.gameName) : "Card Night";
  $("where").textContent = `${s.event ? s.event + " · " : ""}Oxford · The Gravel Capital · ${ROOM_NAME[s.room] || "Event night"}`;
  $("paused").classList.toggle("hidden", !s.paused);
  placeDog(ph);
  cueFromState(s);
  // header clock
  let clk = "–", lbl = "", frac = 0, rb = "Card Night", rs = "House or booked";
  if (ph === "lobby") { rb = "Lobby open"; rs = `${s.players.length} joined · staff deal when ready`; clk = String(s.players.length); lbl = "Joined"; frac = s.players.length / 24; }
  if (ph === "countdown") { rb = "Shuffle up"; rs = "Cards in a moment"; clk = fmtClock(s.ends - now()); lbl = "Deal"; frac = 1 - Math.max(0, s.ends - now()) / s.ms.COUNTDOWN; }
  if (ph === "heat") { rb = "Opening heat"; rs = s.game === "holdem" ? "Chip leaders advance" : s.game === "rummy" ? "Pit winners advance" : "Top 2 teams advance"; if (s.heatEnds) { clk = fmtClock(s.heatEnds - now()); lbl = "Heat"; frac = Math.max(0, s.heatEnds - now()) / s.ms.HEAT; } else { clk = String(s.pits.filter((p) => !p.done).length); lbl = "Pits live"; frac = s.pits.filter((p) => !p.done).length / Math.max(1, s.pits.length); } }
  if (ph === "advance") { rb = "Advancing"; rs = "To the Final Table"; clk = fmtClock(s.ends - now()); lbl = "Next"; }
  if (ph === "final") { rb = "Gravel Capital"; rs = "Final Table"; if (s.finalEnds) { clk = fmtClock(s.finalEnds - now()); lbl = "Final"; frac = Math.max(0, s.finalEnds - now()) / s.ms.FINAL_CLOCK; } else { clk = String(s.final?.pids.length || 0); lbl = "Seated"; frac = 1; } }
  if (ph === "champion") { rb = "Champion"; rs = "Gravel Capital Final Table"; clk = "★"; lbl = "Winner"; frac = 1; }
  $("rndB").textContent = rb; $("rndS").textContent = rs; $("clkTxt").textContent = clk; $("clkLbl").textContent = lbl;
  $("arc").style.strokeDashoffset = String(251.2 * (1 - Math.min(1, Math.max(0, frac))));
  const joinable = ph === "lobby";
  $("scanB").textContent = joinable ? "Scan the code to play · no app needed" : ph === "idle" ? "Card Night · start from the switcher" : "Seated players: scan to rejoin";
  $("scanS").textContent = joinable ? "Your cards stay on your phone" : ph === "idle" ? "Staff start it from the back office" : "Hands stay on the players' phones";
  $("qrP").innerHTML = joinable ? "Scan to play<em>No app needed</em>" : "Scan to rejoin<em>Seated players only</em>";
  $("nextK").textContent = s.gameName || "Card Night";
  const nxt = { idle: ["Not running", "Start it from the TV switcher as a house event, or from the Card Night page for a booked night"], lobby: [`${s.players.length} of 24`, s.teams ? "Pits of 4, partners sit across · leftovers wait for a seat" : s.game === "holdem" ? "Pits of 6 · 10,000 gravel chips · blinds 100/200" : "Pits of 4 · first to 100"],
    countdown: ["Shuffle up", "Seats are set"], heat: [`${s.pits.length} pits · ${s.pits.reduce((a, p) => a + p.pids.length, 0)} seated`, s.game === "holdem" ? "Pit leaders + wild cards go to the Gravel Capital Final Table" : s.teams ? "Top 2 teams go to the Gravel Capital Final Table" : "Pit winners go to the Gravel Capital Final Table"],
    advance: ["Final Table next", "Partners stay together"], final: ["One winner", s.game === "holdem" ? "Chip leader takes the night if the clock runs out" : "Last table of the night"], champion: ["That's the night", s.prize ? `Prize: ${s.prize}` : "Thanks for playing"] }[ph] || ["", ""];
  $("nextC").firstChild.textContent = nxt[0]; $("nextS").textContent = nxt[1];
  $("spots").textContent = s.game === "holdem" ? "Gravel chips · no cash value" : "Free play only";

  // standings panel
  if (ph === "heat" || ph === "final" || ph === "champion") { const st = standings(); $("stTitle").textContent = st.title; $("stSub").textContent = st.sub; $("rows").innerHTML = st.html; }
  else if (ph === "advance") { $("stTitle").textContent = "Advancing"; $("stSub").textContent = "to the final"; $("rows").innerHTML = (s.advance?.lines || []).map((l, k) => row(k + 1, [map.get(l.pid)], l.name, l.why, l.pit >= 0 ? `Pit ${l.pit + 1}` : "", true)).join(""); }
  else { $("stTitle").textContent = "Players"; $("stSub").textContent = `${s.players.length} joined`; $("rows").innerHTML = s.players.slice(0, 12).map((p, k) => row(k + 1, [p], p.name, s.lobbyPits ? `Pit ${Math.floor(k / (s.game === "holdem" ? 6 : 4)) + 1}` : "", "", false)).join(""); }

  // play area
  if (ph === "idle") return setPlay(`<div class="idle"><div class="idle-space"></div>
    <h2>GravCap <em>Card Night</em></h2><p>Texas Hold'em, Euchre, Spades and Rummy. Staff start it from the TV switcher as a house event, or from the Card Night page for a booked night. Free play only.</p></div>`);
  if (ph === "lobby" || ph === "countdown") {
    const size = s.game === "holdem" ? 6 : 4, pits = s.lobbyPits && s.lobbyPits.length ? s.lobbyPits : [[]];
    const html = `<div class="lobby"><h2>${esc(s.gameName)} · <em>Card Night</em></h2><div class="sub">${s.teams ? "Partners are drawn at random and sit across · " : ""}Seats fill Pit 1, then Pit 2 · late join only while the lobby is open</div>
      <div class="lobby-pits">${pits.slice(0, 6).map((ids, k) => `<div class="lobby-pit"><h4>Pit ${k + 1} <small>${ids.length} of ${size}</small></h4><div class="ppl">${Array.from({ length: size }, (_, i) => { const p = map.get(ids[i]); return p ? `<div class="pp"><div class="face" style="${faceStyle(p)}"></div><b>${esc(p.name)}</b></div>` : `<div class="pp"><div class="open"></div><b style="color:#8a948c">Open</b></div>`; }).join("")}</div></div>`).join("")}</div></div>
      ${ph === "countdown" ? `<div class="count-big">${Math.max(0, Math.ceil((s.ends - now()) / 1000))}<small>Shuffle up and deal</small></div>` : ""}`;
    return setPlay(html);
  }
  if (ph === "heat") {
    const six = s.pits.length > 4;
    return setPlay(`<div class="pit-grid${six ? " six" : ""}${s.pits.length <= 2 ? " two" : ""}">${s.pits.map((pit) => `<div class="pit-cell${pit.view.turn >= 0 ? " hot" : ""}${pit.done ? " done" : ""}"><div class="hd"><span class="tno">Pit ${pit.no}</span><span class="st">${esc(statusLine(pit))}</span></div><div class="pit-stage">${tableHTML(pit, false)}</div></div>`).join("")}</div>`);
  }
  if (ph === "advance") {
    const a = s.advance || { lines: [] };
    return setPlay(`<div class="adv"><h2>Headed to the <em>Gravel Capital Final Table</em></h2><div class="sub">${s.teams ? "Partners stay together" : "Fresh hands, same rules"} · free play</div>
      <div class="adv-list">${a.lines.map((l) => { const p = map.get(l.pid); return `<div class="adv-card"><div class="face" style="${faceStyle(p)}"></div><div><b>${esc(l.name)}</b><span>${esc(l.why)}</span></div></div>`; }).join("")}</div></div>`);
  }
  if (ph === "final") return setPlay(`<div class="final-wrap big">${tableHTML(s.final, true)}</div>`);
  if (ph === "champion") {
    const c = s.champion || { pids: [], names: [] };
    return setPlay(`<div class="champ"><div class="kick">Gravel Capital Final Table · Champion${c.pids.length > 1 ? "s" : ""}</div>
      <div class="faces">${c.pids.map((id) => `<div class="face" style="${faceStyle(map.get(id))}"></div>`).join("")}</div>
      <h2>${esc(c.names.join(" & "))}</h2><div class="det">${esc(s.gameName)} · ${esc(c.detail)}</div>
      ${c.prize ? `<div class="prize">🏆 ${esc(c.prize)}</div>` : ""}<div class="free">Free play only · chips and points have no cash value</div></div>`);
  }
}
setInterval(render, 500);

// ---- one ticker: the back office's specials and events, with the free play line first (same as the other games) ----
fetch("/api/tv-feed").then((r) => r.json()).then((j) => {
  const items = (j.items || []).map((i) => `<em>${esc(i.title)}</em>${i.price ? "&nbsp;· " + esc(i.price) : ""}${i.when ? "&nbsp;· " + esc(i.when) : ""}`);
  if (!items.length) return;
  const once = `<span class="tk-run">Free play only — no real-money bets or buy-ins<i></i>${items.join("<i></i>")}<i></i></span>`;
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
