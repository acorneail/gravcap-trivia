import { $, esc, LET, connect, qrUrl, secondsLeft, fractionLeft, fmtNum, fmtAnswer, year, GENRE_LABEL, fmtVisual, estMin, guideCard, initBackgrounds, nextBackground } from "./common.js";
import { initTicker, breakKeep, breakHtml, startBreak, primeBreaks, initMirrorSound, soundWanted } from "./tv-extras.js"; // bottom ticker + Quickfire breaks

const params = new URLSearchParams(location.search);
const room = (params.get("room") || "bar").toLowerCase();
const format = (params.get("format") || "").toLowerCase();
let S = null, META = null;
window.__trivia = () => S; // hook for automated QA
window.__triviaRender = () => render();

// Scale the fixed 1920x1080 stage to whatever TV/browser size we're on.
function fit() { const k = Math.min(innerWidth / 1920, innerHeight / 1080); const st = $("#stage"); st.style.transform = `scale(${k})`; st.style.left = `${(innerWidth - 1920 * k) / 2}px`; st.style.top = `${(innerHeight - 1080 * k) / 2}px`; }
addEventListener("resize", fit); fit();
initBackgrounds($("#stage"));
initTicker($("#stage"), { spectate: !!params.get("spectate") });
initMirrorSound({ spectate: !!params.get("spectate") });

connect(room, {
  format,
  hello: () => ({ role: params.get("spectate") ? "spectator" : "tv" }), // ?spectate=1: read-only mirror (back office "Live TV screens")
  onMeta: (m) => { META = m; $("#where").textContent = m.room?.name || "Trivia"; },
  onState: (s) => { S = s; primeBreaks(S); render(); },
});
setInterval(tickTimer, 250);

const joinLink = (extra = "") => `${location.origin}/play?room=${encodeURIComponent(room)}${format && format !== "bar" ? `&format=${encodeURIComponent(format)}` : ""}&j=${encodeURIComponent(S.joinToken || "")}${extra}`;
const qrImg = (link) => `<img src="${qrUrl(link)}" alt="QR code">`;
const qrCode = (link, cls = "") => `<div class="qf-code ${cls}"><i class="k tl"></i><i class="k tr"></i><i class="k bl"></i><i class="k br"></i>${qrImg(link)}</div>`;
const qrFrame = (link, title, sub) => `<div class="qrframe"><div class="qf-head"><img src="/assets/gravcap-logo.webp" alt=""><span>Play GravCap Trivia</span></div>${qrCode(link)}<b>${title}</b><span>${sub}</span></div>`;
let lastKey = null, lastRound = null, booted = false;
function stinger(kicker, title) {
  const st = $("#stage"); st.querySelector(".stinger")?.remove();
  const el = document.createElement("div"); el.className = "stinger";
  el.innerHTML = `<div class="st-band"></div><div class="st-inner"><img src="/assets/gravcap-logo.webp" alt=""><span>${esc(kicker)}</span><b>${esc(title)}</b></div>`;
  st.appendChild(el); setTimeout(() => el.remove(), 2100);
}
function bootSplash() {
  const st = $("#stage"); const el = document.createElement("div"); el.className = "boot";
  el.innerHTML = `<div class="boot-l"><img src="/assets/gravcap-logo.webp" alt=""><h1>GravCap <em>Quickfire</em></h1><p>Local trivia, all night. Grab your phone and play.</p></div>${qrFrame(joinLink(), "Scan to play", "Play anytime · no app needed")}`;
  st.appendChild(el); setTimeout(() => el.classList.add("out"), 6500); setTimeout(() => el.remove(), 7500);
}
const genreChip = (q) => (q ? `<span class="chip ${q.local ? "local" : ""}">${q.local ? "📍 Around Here" : esc(GENRE_LABEL[q.genre] || q.genre)}</span>` : "");

function tickTimer() {
  if (!S) return; const el = $("#timer"); const secs = secondsLeft(S);
  const show = S.phase === "question" || S.phase === "pick" || S.paused;
  el.classList.toggle("hidden", !show || secs == null);
  if (!show || secs == null) return;
  el.querySelector("b").textContent = secs;
  const frac = S.phase === "pick" ? Math.max(0, Math.min(1, secs / 15)) : fractionLeft(S);
  el.querySelector(".fg").style.strokeDashoffset = String(326.7 * (1 - frac));
  el.classList.toggle("low", secs <= 5);
}

const etTime = (ms) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Detroit" });
const etDay = (ms) => new Date(ms).toLocaleDateString("en-US", { weekday: "long", timeZone: "America/Detroit" });
const whenEt = (ms) => (new Date(ms).toLocaleDateString("en-US", { timeZone: "America/Detroit" }) === new Date().toLocaleDateString("en-US", { timeZone: "America/Detroit" }) ? "" : `${etDay(ms)} `) + etTime(ms);
function closedCard() {
  const c = S.closed || {};
  const opens = c.opensAt ? `GravCap Quickfire starts again ${c.opensAt - Date.now() < 18 * 3600e3 ? "" : "on "}<b>${esc(whenEt(c.opensAt))}</b>` : "GravCap Quickfire is resting right now";
  const nx = c.nextNight ? `<div class="closed-next">🎯 Next trivia night: <b>${esc(c.nextNight.name)}</b> · ${esc(c.nextNight.formatName)} · ${esc(whenEt(c.nextNight.startsAt))}</div>` : "";
  return `<div class="closed-screen"><div class="closed-card panel"><div class="closed-copy"><img class="closed-logo" src="/assets/gravcap-logo.webp" alt="GravCap Brewing"><div class="kicker">GravCap Trivia</div><h1>Trivia is taking a break</h1><p>${opens}</p><p class="closed-scan">Scan to start a game</p>${nx}</div>${qrFrame(joinLink(), "Scan to start a game", "It'll play on this TV · no app needed")}</div></div>`;
}
function roundInfoHtml() {
  if (S.phase === "closed") return `<b>🍺 GravCap Trivia</b><span>Scan to start a game</span>`;
  if (S.hosted && (!S.round || ["welcome", "lobby"].includes(S.phase))) return `<b>🎙️ Hosted game</b><span>GravCap host</span>`;
  if (S.kind === "bar") return `<b>🍺 GravCap Quickfire</b><span>${S.night ? `Trivia night · ${esc(S.night.genreLabel)} · until ${etTime(S.night.endsAt)}` : "Scan the code to play · no app needed"}</span>`;
  if (S.night && (!S.round || ["welcome", "lobby"].includes(S.phase))) return `<b>🎯 Trivia Night</b><span>${esc(S.night.name)}</span>`;
  const r = S.round; if (!r || ["welcome", "lobby"].includes(S.phase)) return S.booking ? `<b>${esc(S.booking.room)}</b><span>${esc(S.booking.starts)} – ${esc(S.booking.ends)}</span>` : "";
  if (S.phase === "final") return `<b>🏁 Game over</b><span>${r.total} round${r.total === 1 ? "" : "s"} played</span>`;
  const qn = S.q ? ` · Question ${S.q.number}${r.format === "ladder" ? "" : ` of ${r.count}`}` : "";
  return `<b>${r.icon} ${esc(r.name)}</b><span>Round ${r.index} of ${r.total}${qn}</span>`;
}

function leaderboard(rows, title, max = 7, teams = false, cls = "") {
  const items = rows.slice(0, max).map((r) => `<li>${teams ? `<span class="sw" style="background:${r.color}"></span>` : ""}<span class="nm">${esc(r.name)}</span><em>${fmtNum(r.score ?? r.pts)}</em></li>`).join("");
  return `<div class="panel lb ${cls}"><h3>${esc(title)}</h3>${items ? `<ol>${items}</ol>` : `<div class="empty">No scores yet. Be first!</div>`}</div>`;
}

function answeredHtml() {
  if (S.phase !== "question") return "";
  const n = S.answered, of = S.eligible;
  const label = S.q?.kind === "text" ? `${n} guess${n === 1 ? "" : "es"} in` : `${n} of ${of} answered`;
  const dots = S.q?.kind === "text" ? "" : `<span class="dots">${Array.from({ length: Math.min(of, 40) }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}</span>`;
  return `<div class="answered">${label} ${dots}</div>`;
}

function questionCard() {
  const q = S.q; const rev = S.phase === "reveal"; const fmt = S.round?.format;
  if (!q) return `<div class="panel qcard"><div class="qtext">${rev && S.reveal?.skipped ? "Question skipped." : "Next question coming up…"}</div></div>`;
  let body = "";
  const long = (q.prompt || "").length > 95 ? "long" : "";
  if (q.kind === "choice") {
    const tot = (S.reveal?.counts || []).reduce((a, b) => a + b, 0) || 1;
    body = `${q.clue ? `<div class="clue">${esc(q.clue)}</div>` : ""}<div class="choices">${q.choices.map((c, i) => {
      const cls = rev ? (i === q.correct ? "right" : "wrong") : ""; const cnt = rev && S.reveal?.counts ? S.reveal.counts[i] : null;
      return `<div class="choice ${cls}"><span class="let">${LET[i]}</span><span>${esc(c)}</span>${cnt != null ? `<span class="cnt">${cnt}</span><span class="bar" style="width:${(cnt / tot) * 100}%"></span>` : ""}</div>`;
    }).join("")}</div>`;
  } else if (q.kind === "tf") {
    const c = S.reveal?.counts;
    body = `<div class="tfrow"><div class="tfbtn t ${rev ? (q.correct ? "right" : "wrong") : ""}">TRUE${rev && c ? ` · ${c[0]}` : ""}</div><div class="tfbtn f ${rev ? (!q.correct ? "right" : "wrong") : ""}">FALSE${rev && c ? ` · ${c[1]}` : ""}</div></div>${rev && q.why ? `<div class="why">${esc(q.why)}</div>` : ""}`;
  } else if (q.kind === "number") {
    if (!rev) body = `<div class="big-answer" style="margin-top:auto">?${q.unit ? ` <span style="font-size:48px;color:var(--stone-200)">${esc(q.unit)}</span>` : ""}</div><div style="font-size:30px;color:var(--stone-300);font-weight:700">Type your best guess on your phone. Closest wins.</div>`;
    else body = `<div style="font-size:28px;font-weight:800;color:var(--stone-300)">The answer</div><div class="big-answer">${fmtAnswer(q.answer, q.unit)} <span style="font-size:44px;color:var(--stone-200)">${esc(q.unit || "")}</span></div><div class="ranked">${(S.reveal?.extra?.ranked || []).slice(0, 5).map((r) => `<div><span>#${r.place}</span><span>${esc(r.name)}</span><span>${fmtAnswer(r.guess, q.unit)}</span><span class="pts">+${r.points}</span></div>`).join("") || `<div><span></span><span>No guesses</span><span></span><span></span></div>`}</div>`;
  } else if (q.kind === "text") {
    body = `<div class="slots">${q.claimed.map((c, i) => `<div class="slot ${c && c.by ? "found" : c ? "missed" : ""}"><span class="n">${i + 1}</span><span>${c ? `${esc(c.text)}${c.by ? `<span class="by">${esc(c.by)}</span>` : ""}` : `<span class="blank"></span>`}</span><span class="p">${q.ranked ? (q.slots - i) * 20 : 50}</span></div>`).join("")}</div>`;
  } else if (q.kind === "order") {
    const items = rev ? q.order : q.items;
    body = `<div class="tl-items">${items.map((it, i) => `<div class="tl-item"><span class="n">${rev ? i + 1 : LET[i]}</span><span>${esc(it.text)}</span>${rev ? `<span class="yr">${year(it.year)}</span>` : ""}</div>`).join("")}</div>${!rev ? `<div style="font-size:26px;color:var(--stone-300);font-weight:700;margin-top:14px">Tap them on your phone, oldest first.</div>` : ""}`;
  }
  const survival = S.round?.survival ? `<div class="alive" style="margin-top:18px"><b>STILL STANDING</b>${S.round.survival.alive.map((n) => `<span>${esc(n)}</span>`).join("")}</div>` : "";
  const showUnits = rev && S.kind === "room" && S.reveal?.units?.length && !["closest", "toplist"].includes(fmt);
  const units = showUnits ? `<div class="unit-results">${S.reveal.units.slice(0, 12).map((u) => {
    const tag = u.status === "out" || u.out ? " · out" : u.saved ? " · saved by the net" : u.status === "top" ? " · top!" : "";
    return `<span class="${u.pts > 0 || u.correct ? "ok" : "no"}">${esc(u.name)}${tag}${u.pts ? ` +${fmtNum(u.pts)}` : ""}</span>`;
  }).join("")}</div>` : "";
  const extraAll = rev && S.reveal?.extra?.allMissed ? `<div class="why">Everyone missed, so everyone stays in!</div>` : "";
  const val = fmt === "board" && S.round.board?.cell ? `<span class="chip local">${esc(S.round.board.cell.label)} · ${S.round.board.cell.value}</span>` : "";
  return `<div class="panel qcard"><div class="qmeta">${val || genreChip(q)}${fmt === "ladder" ? `<span class="chip">Rung ${q.number} · ${fmtNum(S.round.ladder.rungs[q.number - 1])} pts</span>` : ""}</div><div class="qtext ${long}">${esc(q.prompt)}</div>${body}${survival}${units}${extraAll}${answeredHtml()}</div>`;
}

function ladderPanel() {
  const L = S.round.ladder;
  const chip = (u) => `<span class="${u.status}">${esc(u.name)}</span>`;
  const ground = L.units.filter((u) => u.rung === 0);
  const rows = L.rungs.map((v, i) => `<div class="rung ${L.safe.includes(i) ? "safe" : ""} ${i === L.rungs.length - 1 ? "top" : ""}"><span class="v">${fmtNum(v)}</span><span class="who">${L.units.filter((u) => u.rung === i + 1).map(chip).join("")}</span></div>`).join("");
  return `<div class="panel ladder"><div class="rung"><span class="v">Start</span><span class="who">${ground.map(chip).join("")}</span></div>${rows}<div class="ladder-title">🪜 The Cap Climb · safe rungs in gold</div></div>`;
}

function sideDefault(showQr = true) {
  const std = S.kind === "bar" ? S.bar.hour.map((r) => ({ name: r.name, score: r.pts })) : S.standings;
  return `<div class="side">${showQr ? `<div class="panel qrbox small">${qrFrame(joinLink(), "Scan to play", S.kind === "bar" ? "Play anytime · no app" : "Join on your phone")}</div>` : ""}${leaderboard(std, S.kind === "bar" ? "🔥 Last hour" : S.mode === "team" ? "Teams" : "Leaders", showQr ? 6 : 10, S.mode === "team")}</div>`;
}

function scoreboard(title) {
  const rows = S.standings; const max = Math.max(1, ...rows.map((r) => r.score));
  return `<div class="panel scoreboard"><div class="sb-head"><img src="/assets/gravcap-logo.webp" alt=""><h1>${esc(title)}</h1></div><div class="sb-rows">${rows.slice(0, 8).map((r, i) => `<div class="sb-row" style="--tc:${r.color || "var(--gold-500)"}"><span class="pl">${i + 1}</span><span>${esc(r.name)}${r.members ? `<span class="mem">${r.members.map((m) => esc(m.name)).join(", ") || "No players"}</span>` : ""}<div class="sb-bar" style="width:${(Math.max(0, r.score) / max) * 100}%"></div></span><span class="sc">${fmtNum(r.score)}</span></div>`).join("")}</div></div>`;
}

// Host clip: shown full-panel on the TV before its question. The video is started by script (never the autoplay attribute):
// it tries with sound (the game turned host videos on), and falls back to muted if the browser blocks that.
// A back-office mirror (?spectate=1) in a frame is muted until the owner presses its speaker button.
function clipCard() {
  const c = S.clip;
  return `<div class="panel clipcard" data-clip="${esc(c.n + "|" + c.url)}"><video id="clipv" src="${esc(c.url)}" playsinline preload="auto"></video><div class="clip-cap"><span>🎬 ${esc(c.host?.name || "Your host")}</span><b>Question ${c.n} is coming up…</b></div></div>`;
}
function playClip() {
  const v = $("#clipv"); if (!v) return;
  if (!soundWanted(!!params.get("spectate"))) v.muted = true;
  const go = () => v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
  v.addEventListener("error", () => { const cap = document.querySelector(".clip-cap b"); if (cap) cap.textContent = "Clip unavailable. The question is next."; });
  go();
}
function render() {
  if (!S) return;
  if (breakKeep(S)) return; // a break video is playing: leave it alone
  if (S.phase === "clip" && S.clip && document.querySelector(`[data-clip="${CSS.escape(S.clip.n + "|" + S.clip.url)}"]`)) { const v = $("#clipv"); if (v) { if (S.paused) v.pause(); else v.play().catch(() => {}); } return; } // keep the playing video untouched
  $("#roundInfo").innerHTML = roundInfoHtml();
  const main = $("#main"); let html = "";
  const key = [S.phase, S.round?.index, S.q?.number, S.kind].join("|"); const changed = key !== lastKey; lastKey = key;
  if (S.kind === "room" && S.round && S.round.index !== lastRound) { if (lastRound != null) nextBackground($("#stage")); lastRound = S.round.index; }
  if (S.kind === "bar" && S.phase === "scores" && changed) nextBackground($("#stage"));
  if (changed && S.kind === "room" && S.phase === "intro") stinger(`Round ${S.round.index} of ${S.round.total}`, S.round.name);
  if (changed && S.kind === "room" && S.phase === "final") stinger("That's a wrap", "Final scores");
  // After hours the idle screen already has a QR ("Scan to start a game"); skip the usual boot splash so it is not covered for 7 seconds.
  if (!booted && S.kind === "bar" && !params.get("spectate") && S.phase !== "closed") { booted = true; bootSplash(); } else booted = true;
  main.classList.toggle("enter", changed);
  if (S.phase === "break" && S.brk) {
    html = breakHtml(S);
  } else if (S.phase === "clip" && S.clip) {
    html = clipCard();
  } else if (S.phase === "closed") {
    html = closedCard();
  } else if (S.kind === "bar") {
    if (S.phase === "scores") {
      const col = (rows, t) => leaderboard(rows.map((r) => ({ name: r.name, score: r.pts })), t, 8, false, "big");
      html = `<div style="display:grid;grid-template-columns:1fr 1fr 420px;gap:36px;height:100%">${col(S.bar.hour, "🔥 Last hour")}${col(S.bar.today, "🏆 Today")}<div class="side"><div class="panel brandcard"><img src="/assets/gravcap-logo.webp" alt=""><b>GravCap <em>Quickfire</em></b><span>Local trivia · all night long</span></div><div class="panel qrbox">${qrFrame(joinLink(), "Scan to play", "Next question in a few seconds")}</div></div></div>`;
    } else html = `<div class="tv-grid">${questionCard()}${sideDefault(true)}</div>`;
  } else {
    switch (S.phase) {
      case "welcome": {
        const b = S.booking || {};
        html = `<div class="welcome"><div class="panel wel-left"><div class="kicker">Welcome to GravCap Trivia</div><h1>Welcome, ${esc(b.guest_name || "friends")}!</h1>${b.occasion ? `<h2>${esc(b.occasion)} · ${esc(b.room || "")}</h2>` : ""}<ol class="steps"><li><b>1</b>Whoever booked the room scans this code</li><li><b>2</b>Enter the party code, then pick games and topics</li><li><b>3</b>Everyone else scans to join, solo or on teams</li></ol></div><div class="panel wel-right"><div class="code-label">Party code</div><div class="code">${esc(S.code || "")}</div>${qrCode(joinLink("&setup=1"), "mid")}<p>Want a GravCap host to run it? Ask for one during setup.</p></div></div>`;
        break;
      }
      case "lobby": {
        const plan = (S.night ? `<span class="chip">🎯 ${esc(S.night.genreLabel)}</span>` : "") + (S.config?.rounds || []).map((r) => { const f = META?.formats.find((x) => x.id === r.format); return `<span class="chip">${f?.icon || ""} ${esc(f?.name || r.format)} · ${r.count}</span>`; }).join("");
        const people = S.mode === "team" ? `<div class="teams">${S.teams.map((t) => `<div class="team" style="--tc:${t.color}"><h3>${esc(t.name)}</h3>${t.members.length ? `<ul>${t.members.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : `<div class="none">Waiting for players…</div>`}</div>`).join("")}</div>`
          : `<div class="players-cloud">${S.players.map((p) => `<span>${esc(p.name)}</span>`).join("") || `<span style="opacity:.6">Waiting for players…</span>`}</div>`;
        html = `<div class="lobby"><div class="panel lobby-main"><div class="kicker">${esc(S.hosted ? "Hosted game" : S.night ? `Trivia Night · ${S.night.name}` : S.booking?.guest_name ? `${S.booking.guest_name}'s game` : "Your game")} · ${S.mode === "team" ? "Team play" : "Every player for themselves"}</div><h1>Grab your phones and join!</h1><div class="plan">${plan}</div>${people}</div><div class="side"><div class="panel qrbox">${qrFrame(joinLink(), "Scan to join", `${S.players.length} player${S.players.length === 1 ? "" : "s"} in`)}</div>${S.hosted ? `<div class="panel lb"><h3>Hosted by GravCap</h3><div class="empty">The host picks the game and starts it from their phone. Quickfire returns when the host is done.</div></div>` : S.night ? `<div class="panel lb"><h3>Tonight</h3><div class="night-card"><b>${esc(S.night.formatName)}</b><span>Topic: ${esc(S.night.genreLabel)}</span><span>Open until ${etTime(S.night.endsAt)}</span></div><div class="empty">The host starts the game. Quickfire returns after the night.</div></div>` : `<div class="panel lb"><h3>Party code</h3><div style="font-size:72px;font-weight:900;letter-spacing:.14em;color:var(--gold-500)">${esc(S.code || "")}</div><div class="empty">The organizer starts the game from their phone.</div></div>`}</div></div>`;
        break;
      }
      case "intro": {
        const r = S.round; const f = META?.formats.find((x) => x.id === r.format) || {};
        const pips = Array.from({ length: r.total }, (_, k) => `<i class="${k + 1 < r.index ? "done" : k + 1 === r.index ? "now" : ""}"></i>`).join("");
        html = `<div class="intro-grid"><div class="panel in-left"><div class="kicker">Round ${r.index} of ${r.total}</div><div class="pips">${pips}</div><div class="in-vis">${fmtVisual(r.format)}</div><h1>${esc(r.name)}</h1><p class="in-how">${esc(f.how || r.blurb)}</p><div class="in-meta"><span>👥 ${esc(f.best || "")}</span><span>⏱ About ${estMin({ ...f, id: r.format }, r.count)} min · ${r.format === "ladder" ? "up to " : ""}${r.count} question${r.count === 1 ? "" : "s"}</span></div></div><div class="panel in-right">${guideCard(f)}</div></div>`; break;
      }
      case "pick": {
        const B = S.round.board;
        html = `<div class="tv-grid"><div class="panel qcard"><div class="pick-note"><b>${esc(B.pickerName)}</b>, pick a category and value on your phone.</div><div class="board" style="--cols:${B.cats.length}">${B.cats.map((c) => `<div class="cat">${esc(c.label)}</div>`).join("")}${[0, 1, 2, 3, 4].map((ri) => B.cats.map((c) => `<div class="cell ${c.cells[ri].used ? "used" : ""}">${c.cells[ri].value}</div>`).join("")).join("")}</div></div>${sideDefault(false)}</div>`;
        break;
      }
      case "question": case "reveal":
        html = `<div class="tv-grid">${questionCard()}${S.round?.format === "ladder" ? `<div class="side">${ladderPanel()}</div>` : sideDefault(true)}</div>`; break;
      case "scores": html = scoreboard(`After round ${S.round?.index}: ${S.round?.name || ""}`); break;
      case "final": {
        const rows = S.standings; const order = [1, 0, 2].filter((i) => rows[i]); const hts = { 0: 210, 1: 155, 2: 110 };
        const confetti = Array.from({ length: 30 }, (_, k) => `<i style="--x:${(k * 37 + 11) % 100}%;--d:${(k % 8) * 0.4}s;--c:${k % 4}"></i>`).join("");
        html = `<div class="panel center-card final"><div class="confetti">${confetti}</div><img class="fin-logo" src="/assets/gravcap-logo.webp" alt=""><div class="kicker">Final scores</div><h1 style="margin:6px 0 0">${rows[0] ? `${esc(rows[0].name)} wins!` : "Thanks for playing!"}</h1><div class="podium">${order.map((i) => `<div class="pod p${i}">${i === 0 ? `<div class="crown">👑</div>` : ""}<b>${esc(rows[i].name)}</b><em>${fmtNum(rows[i].score)}</em><div class="blk" style="height:${hts[i]}px">${i + 1}</div></div>`).join("")}</div>${S.rewardOn ? `<div class="reward-strip">🎁 Winners: your ${esc(S.rewardLabel)} code is on your phone. Show it to your server.</div>` : ""}<p style="margin-top:14px;font-size:28px">Thanks for playing at GravCap Brewing!</p></div>`;
        break;
      }
      default: html = `<div class="panel center-card"><h1>GravCap Trivia</h1></div>`;
    }
  }
  if (S.paused) html += `<div class="paused-veil">PAUSED</div>`;
  if (S.kind === "room" && S.hostRequested && !S.hostPresent && ["welcome", "lobby"].includes(S.phase)) html += `<div class="banner">🙋 A GravCap host has been requested and will be right with you</div>`;
  main.innerHTML = html; tickTimer(); if (S.phase === "clip" && S.clip) playClip(); startBreak(S, { spectate: !!params.get("spectate") });
}
