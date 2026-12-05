import { $, esc, LET, connect, toast, secondsLeft, fractionLeft, fmtNum, fmtAnswer, year, fmtVisual, estMin, guideCard, initBackgrounds, nextBackground } from "./common.js";
import { breakPhone } from "./break-phone.js"; // "Quick break, back in Xs" (GravCap Quickfire breaks)
import { initPhoneTicker } from "./phone-ticker.js"; // slim flipping specials/events bar at the bottom, tap an event for details
initBackgrounds(document.body);
initPhoneTicker();

const params = new URLSearchParams(location.search);
const room = (params.get("room") || "bar").toLowerCase();
const format = (params.get("format") || "").toLowerCase();
const joinToken = params.get("j") || "";
let wantSetup = params.get("setup") === "1";
const wantHost = params.get("host") === "1";
const pid = localStorage.getItem("gct_pid") || (() => { const id = (crypto.randomUUID?.() || String(Math.random()).slice(2) + Date.now()).replace(/[^a-z0-9-]/gi, "").slice(0, 36); localStorage.setItem("gct_pid", id); return id; })();
let S = null, META = null, lastSig = "", editing = false, orderPick = [], pendingTeam = null, joinOk = true, draft = null, typedName = null, openMore = new Set(), lastKey = null, lastRound = null;
window.__trivia = () => S; // read-only hook for automated QA

const sock = connect(room, {
  format,
  hello: () => ({ role: "player", pid, j: joinToken }),
  onMeta: (m) => { META = m; joinOk = m.joinOk; $("#where").textContent = m.room?.name || "Trivia"; if (!draft) draft = defaultDraft(); lastSig = ""; render(); },
  onState: (s) => { S = s; render(); },
  onMsg: (m) => {
    if (m.t === "error") toast(m.msg);
    if (m.t === "guess") toast(m.result === "claimed" ? `✅ "${m.text}" is on the list. It's yours!` : m.result === "taken" ? `"${m.text}" is on the list, but someone already claimed it.` : m.result === "yours" ? `Your side already has "${m.text}".` : `❌ "${m.text}" isn't on the list.`);
  },
  onConn: (on) => $("#conn").classList.toggle("hidden", on),
});
const send = (o) => sock.send(o);
setInterval(() => { if (!S) return; const t = $(".ph-timer i"); if (t) t.style.width = `${fractionLeft(S) * 100}%`; const c = $("#cd"); if (c) c.textContent = secondsLeft(S) ?? ""; }, 250);

function defaultDraft() {
  return { mode: "team", teams: 2, host: false, hostVideos: false, genres: META.genres.map((g) => g.id), rounds: [{ format: "classic", count: 10 }, { format: "board", count: 10 }, { format: "toplist", count: 4 }] };
}

function header() {
  const y = S?.you; const me = $("#me");
  if (S?.role?.host) me.innerHTML = `Host<b>🎙️</b>`;
  else if (y) me.innerHTML = `${esc(S.mode === "team" && y.team != null ? S.teams[y.team]?.name : y.name)}<b>${fmtNum(y.score || 0)}${y.place ? ` · #${y.place}` : ""}</b>`;
  else me.innerHTML = "";
}

function sig() {
  if (!S) return "none";
  return JSON.stringify([S.phase, S.round?.index, S.q?.number, S.you?.id, S.you?.team, S.mine, S.result, S.ladderMe, S.canPick, S.aliveMe, S.eligibleMe, S.role, editing, wantSetup, [...openMore], draft?.rounds, draft?.mode, draft?.teams,
    ["welcome", "lobby"].includes(S.phase) ? [S.teams.map((t) => t.name + t.members.length), S.players.length, S.config, S.hostRequested, S.hostPresent] : 0,
    S.phase === "scores" || S.phase === "final" ? S.standings.map((r) => r.score) : 0, S.paused, S.manual, S.hostPresent, S.teamAnswers, S.teamGuesses,
    S.role?.host ? [S.live, S.standings.map((r) => r.score)] : 0]);
}

function render(force = false) {
  if (!S || !META) return;
  header();
  const sg = sig(); if (!force && sg === lastSig) return; lastSig = sg;
  const v = $("#view"); const active = document.activeElement; const keepId = active?.id; const keepVal = active?.value;
  const key = [S.phase, S.round?.index, S.q?.number, !!S.you, editing, wantSetup, S.role?.host].join("|");
  v.classList.toggle("enter", key !== lastKey); lastKey = key;
  if (S.round && S.round.index !== lastRound) { if (lastRound != null) nextBackground(document.body); lastRound = S.round.index; }
  v.innerHTML = screen();
  bind(v);
  const el = keepId && document.getElementById(keepId);
  if (el && keepVal && el.value === "") { el.value = keepVal; el.focus(); }
}

// ---------- screens ----------
function screen() {
  const role = S.role || {};
  if (wantHost && !role.host) return `<div class="card"><h2>🎙️ Host sign-in</h2><p>Staff only. Enter the host PIN to run this room's game from your phone.</p><label class="lbl" for="pin">Host PIN</label><input class="inp code-inp" id="pin" inputmode="numeric" autocomplete="off" maxlength="8"><div style="height:12px"></div><button class="btn primary block" data-act="hostLogin">Run this game</button></div>`;
  if (role.host) return hostScreen();
  if (S.phase === "closed") return closedScreen();
  if (S.kind === "room" && wantSetup && !role.ctrl) return `<div class="card"><h2>Set up your game</h2><p>Enter the party code shown on the room TV.</p><label class="lbl" for="code">Party code</label><input class="inp code-inp" id="code" maxlength="4" autocomplete="off" autocapitalize="characters"><div style="height:12px"></div><button class="btn primary block" data-act="claim">Continue</button></div><button class="link" data-act="justPlay">I'm just here to play</button>`;
  if (role.ctrl && (editing || S.phase === "welcome")) return setupScreen();
  if (!S.you) return joinScreen();
  return playScreen() + (role.ctrl ? ctrlBar() : "");
}

function closedScreen() {
  const c = S.closed || {};
  const day = (ms) => new Date(ms).toLocaleDateString("en-US", { weekday: "long", timeZone: "America/Detroit" }), t = (ms) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Detroit" });
  const today = (ms) => new Date(ms).toLocaleDateString("en-US", { timeZone: "America/Detroit" }) === new Date().toLocaleDateString("en-US", { timeZone: "America/Detroit" });
  const when = c.opensAt ? `${today(c.opensAt) ? "" : day(c.opensAt) + " "}at ${t(c.opensAt)}` : "";
  const name = typedName ?? localStorage.getItem("gct_name") ?? "";
  return `<div class="hero"><img src="/assets/gravcap-logo.webp" alt="GravCap Brewing"><h1>GravCap <em>Trivia</em></h1><div class="hero-sub">Taking a break</div></div><div class="card"><h2>Start a game</h2><p>The bar TVs will switch to GravCap Quickfire.${when ? ` It starts again on its own ${when}.` : ""}</p>${c.nextNight ? `<p>Next trivia night: <b>${esc(c.nextNight.name)}</b>, ${today(c.nextNight.startsAt) ? "" : day(c.nextNight.startsAt) + " "}${t(c.nextNight.startsAt)}.</p>` : ""}<label class="lbl" for="name">Your name</label><input class="inp" id="name" maxlength="18" autocomplete="nickname" value="${esc(name)}" placeholder="Name or nickname"><div style="height:14px"></div><button class="btn primary block" data-act="join">Start a game</button></div>`;
}
function joinScreen() {
  if (S.kind === "room" && !joinOk && !S.role?.ctrl) return `<div class="card"><h2>Scan to join</h2><p>Scan the QR code on the room TV to join this game.</p></div>`;
  const name = typedName ?? localStorage.getItem("gct_name") ?? "";
  const teams = S.mode === "team" && S.teams.length ? `<label class="lbl">Pick your team</label><div class="teampick">${S.teams.map((t) => `<button data-team="${t.i}" class="${pendingTeam === t.i ? "on" : ""}"><i style="background:${t.color}"></i><span>${esc(t.name)}<small>${t.members.length} player${t.members.length === 1 ? "" : "s"}</small></span></button>`).join("")}</div>` : "";
  const intro = S.night && S.kind === "room" ? `<p>Tonight is ${esc(S.night.formatName)}, all about ${esc(S.night.genreLabel)}. Enter a name to join. The host starts the game.</p>` : S.kind === "bar" ? `<p>Answer on your phone while the questions play on the TV. Lots of questions about Oxford, Oakland County and Michigan. Faster right answers score more.</p>`
    : S.phase === "welcome" ? `<p>${esc(S.booking?.guest_name || "The organizer")} is picking the games. Join now and you'll be ready.</p>`
    : `<p>${S.mode === "team" ? "Pick a team and" : "Enter a name to"} join ${esc(S.booking?.guest_name ? `${S.booking.guest_name}'s` : "the")} game.</p>`;
  const sub = S.night ? `Trivia Night · ${esc(S.night.name)}${S.kind === "bar" ? ` · ${esc(S.night.genreLabel)}` : ` · ${esc(S.night.formatName)}`}` : S.kind === "bar" ? "GravCap Quickfire · local trivia all night" : S.booking?.guest_name ? `${esc(S.booking.guest_name)}${S.booking.occasion ? ` · ${esc(S.booking.occasion)}` : ""}` : esc(S.booking?.room || "Trivia room");
  return `<div class="hero"><img src="/assets/gravcap-logo.webp" alt="GravCap Brewing"><h1>Play GravCap <em>Trivia</em></h1><div class="hero-sub">${sub}</div></div><div class="card">${intro}<label class="lbl" for="name">Your name</label><input class="inp" id="name" maxlength="18" autocomplete="nickname" value="${esc(name)}" placeholder="Name or nickname">${teams}<div style="height:14px"></div><button class="btn primary block" data-act="join">Let's play</button></div>${S.kind === "room" && !S.role?.ctrl ? `<button class="link" data-act="iRented">Booked this room? Enter your party code</button>` : ""}`;
}

function setupScreen() {
  const d = draft; const on = (f) => d.rounds.find((r) => r.format === f);
  return `<div class="card"><h2>Set up ${esc(S.booking?.guest_name ? `${S.booking.guest_name}'s` : "your")} game</h2><p>Pick how you'll play, which games and what topics. You can change this until you press Start.</p>
  <label class="lbl">How are you playing?</label><div class="seg"><button data-mode="team" class="${d.mode === "team" ? "on" : ""}">👥 Teams</button><button data-mode="solo" class="${d.mode === "solo" ? "on" : ""}">🙋 Everyone solo</button></div>
  ${d.mode === "team" ? `<label class="lbl">Number of teams</label><div class="stepper"><button data-teams="-1">−</button><span>${d.teams}</span><button data-teams="1">+</button></div>` : ""}
  </div>
  <div class="card"><h2>Pick your games</h2><p>Tap a game to add it (up to 6). They're played in the order you pick them. Tap <b>More</b> on any game to see how it works.</p><div class="setup-formats">${META.formats.map(fmtRow).join("")}</div>
  <div class="card"><h2>Topics</h2><p>Questions about Oxford and Michigan get sprinkled in when "Around Here" is on.</p><div class="chips">${META.genres.map((g) => `<button data-genre="${g.id}" class="${d.genres.includes(g.id) ? "on" : ""}">${g.icon} ${esc(g.label)}</button>`).join("")}</div><div class="row" style="margin-top:10px"><button class="btn sm ghost" data-genres="all">All topics</button><button class="btn sm ghost" data-genres="none">Clear</button></div></div>
  <div class="card"><label class="switch"><span>🙋 Ask for a GravCap host to run the game<br><small style="color:var(--stone-300);font-weight:600">A staff member reads questions, keeps score and moves things along.</small></span><input type="checkbox" id="hostReq" ${d.host ? "checked" : ""}></label></div>
  ${META.clips > 0 ? `<div class="card"><label class="switch"><span>🎬 Play host video clips before questions<br><small style="color:var(--stone-300);font-weight:600">Some questions have a short clip of a GravCap host asking them. Turn on the TV sound to hear them. Off by default.</small></span><input type="checkbox" id="hostVid" ${d.hostVideos ? "checked" : ""}></label></div>` : ""}
  <button class="btn primary block" data-act="saveSetup" ${d.rounds.length ? "" : "disabled"}>Save and open the lobby</button>${editing ? `<button class="link" data-act="cancelEdit">Cancel</button>` : ""}`;
}

function fmtRow(f) {
  const on = (id) => draft.rounds.find((r) => r.format === id);
  const r = on(f.id); const ix = draft.rounds.indexOf(r); const open = openMore.has(f.id); const cnt = r ? r.count : f.count;
  const row = `<div class="fmt ${r ? "on" : ""}" data-fmt="${f.id}">
    <div class="fv-wrap">${fmtVisual(f.id)}${r ? `<span class="ord">${ix + 1}</span>` : ""}</div>
    <div class="fb"><div class="fh"><b>${f.icon} ${esc(f.name)}</b>${f.tag ? `<span class="tag">${esc(f.tag)}</span>` : ""}</div>
      <small class="how">${esc(f.how)}</small>
      <div class="meta"><span>👥 ${esc(f.best)}</span><span>⏱ About ${estMin(f, cnt)} min</span></div>
      <div class="frow"><button class="more" data-more="${f.id}" data-stop="1">${open ? "Less ▴" : "More ▾"}</button>
      ${r ? `<span class="stepper" data-stop="1"><small>Questions</small><button data-cnt="${f.id}" data-d="-1">−</button><span>${r.count}</span><button data-cnt="${f.id}" data-d="1">+</button></span>` : `<span class="addhint">Tap to add</span>`}</div></div></div>`;
  return row + (open ? `<div class="fmt-more">${guideCard(f)}</div>` : "");
}

function ctrlBar() {
  if (["welcome", "lobby"].includes(S.phase)) {
    return `<div class="card"><h2>You're the organizer</h2><p>${S.players.length} player${S.players.length === 1 ? "" : "s"} joined. Party code <b style="color:var(--gold-500)">${esc(S.code)}</b>.</p>${S.mode === "team" ? `<p style="margin-top:-4px">Tap a team to rename it.</p><div class="teampick" style="margin-bottom:10px">${S.teams.map((t) => `<button data-rename="${t.i}"><i style="background:${t.color}"></i><span>${esc(t.name)}<small>${t.members.length} in</small></span></button>`).join("")}</div>` : ""}<button class="btn primary block" data-act="start" ${S.players.length ? "" : "disabled"}>▶ Start the game</button><div class="row" style="margin-top:10px"><button class="btn ghost" data-act="edit">Change setup</button><button class="btn ghost" data-act="toggleHost">${S.hostRequested ? "Cancel host" : "Ask for a host"}</button></div>${S.hostRequested ? `<p style="margin-top:10px">${S.hostPresent ? "✅ Your host is here." : "🙋 Host requested. A staff member will come over."}</p>` : ""}</div>`;
  }
  if (S.hostPresent) return `<div class="card"><p style="margin:0">🎙️ Your GravCap host is running the game.</p></div>`;
  if (S.phase === "final") return `<div class="card"><h2>Play again?</h2><button class="btn primary block" data-host="reset">Same players, new game</button></div>`;
  return `<div class="card"><h2>Organizer controls</h2><div class="ctl-grid"><button class="btn" data-host="pause">${S.paused ? "▶ Resume" : "⏸ Pause"}</button><button class="btn" data-host="next">⏭ Next</button><button class="btn" data-host="skip">Skip question</button><button class="btn" data-host="endRound">End round</button></div><button class="link" data-host="reset" data-confirm="End this game and go back to the lobby?">End game and go back to the lobby</button></div>`;
}

const timerBar = () => `<div class="ph-timer"><i style="width:${fractionLeft(S) * 100}%"></i></div>`;

function playScreen() {
  const r = S.round; const y = S.you;
  if (S.paused) return `<div class="card wait"><div class="big">⏸</div><h2>Paused</h2><p>Hang tight.</p></div>`;
  switch (S.phase) {
    case "welcome": return `<div class="card wait"><div class="big">🍻</div><h2>You're in, ${esc(y.name)}!</h2><p>Waiting for the organizer to pick the games.</p></div>`;
    case "lobby": return `<div class="card wait"><div class="big">👍</div><h2>You're in, ${esc(y.name)}!</h2><p>${S.mode === "team" ? `You're on <b style="color:var(--gold-500)">${esc(S.teams[y.team]?.name || "")}</b>.` : "Watch the TV. The game starts soon."}</p></div>${S.mode === "team" ? `<div class="card"><label class="lbl" style="margin-top:0">Switch team</label><div class="teampick">${S.teams.map((t) => `<button data-switch="${t.i}" class="${y.team === t.i ? "on" : ""}"><i style="background:${t.color}"></i><span>${esc(t.name)}<small>${t.members.length} in</small></span></button>`).join("")}</div></div>` : ""}`;
    case "intro": { const f = META.formats.find((x) => x.id === r.format) || {}; return `<div class="card wait intro-card"><div class="kicker-s">Round ${r.index} of ${r.total}</div><div class="in-vis">${fmtVisual(r.format)}</div><h2>${esc(r.name)}</h2><p>${esc(f.how || r.blurb)}</p></div><div class="card">${guideCard(f)}</div>`; }
    case "pick": return pickScreen();
    case "break": return breakPhone(S, () => S);
    case "clip": return `<div class="card wait"><div class="big">🎬</div><h2>${esc(S.clip?.host?.name || "Your host")} is asking…</h2><p>Eyes on the TV. The question lands on your phone in a moment.</p></div>`;
    case "question": return questionScreen();
    case "reveal": return revealScreen();
    case "scores": case "final": {
      const st = S.standings; const mine = st.findIndex((x) => x.key === y.unit);
      if (S.kind === "bar") return `<div class="card wait"><div class="big">📊</div><h2>Leaderboard time</h2><p>Check the TV. You have ${fmtNum(y.score || 0)} points so far tonight.</p></div>`;
      const reward = S.phase === "final" && y.reward ? `<div class="card reward"><span>🎁 Your winner reward</span><b>${esc(S.rewardLabel || "")}</b><div class="rcode">${esc(y.reward)}</div><small>Show this code to your server. One use only.</small></div>` : "";
      return `<div class="card result ${S.phase === "final" && mine === 0 ? "winner" : ""}"><div class="big">${S.phase === "final" ? (mine === 0 ? "🏆" : "🍻") : "📊"}</div><h2>${S.phase === "final" ? (mine === 0 ? "You won!" : "Final scores") : "Scoreboard"}</h2><div class="pts">${S.mode === "team" ? esc(st[mine]?.name || "") + " · " : ""}#${mine + 1} of ${st.length} · ${fmtNum(st[mine]?.score || 0)} pts</div></div><div class="card"><ol style="margin:0;padding-left:22px;font-weight:800;line-height:1.9">${st.slice(0, 8).map((x) => `<li>${esc(x.name)} <span style="float:right;color:var(--gold-200)">${fmtNum(x.score)}</span></li>`).join("")}</ol></div>${reward}`;
    }
    default: return `<div class="card wait"><div class="big">📺</div><h2>Watch the TV</h2><p>The next question is on its way.</p></div>`;
  }
}

function boardGrid(B) {
  return `<div class="ph-board" style="--cols:${B.cats.length}">${B.cats.map((c) => `<div class="cat">${esc(c.label)}</div>`).join("")}${[0, 1, 2, 3, 4].map((ri) => B.cats.map((c, ci) => `<button data-pick="${ci},${ri}" ${c.cells[ri].used ? "disabled" : ""}>${c.cells[ri].value}</button>`).join("")).join("")}</div>`;
}
function pickScreen() {
  const B = S.round.board;
  if (!S.canPick) return `<div class="card wait"><div class="big">🔲</div><h2>${esc(B.pickerName)} is picking</h2><p>Get ready to answer.</p></div>`;
  return `<div class="card"><h2>Your pick!</h2><p>Choose a category and value. <b id="cd" style="color:var(--gold-500)"></b>s left</p>${boardGrid(B)}</div>`;
}

function questionScreen() {
  const q = S.q; const r = S.round; if (!q) return "";
  if (!S.eligibleMe) {
    const L = S.ladderMe;
    if (L && L.status !== "climbing") return `<div class="card wait"><div class="big">${L.status === "out" ? "🪂" : L.status === "top" ? "🏔️" : "🏦"}</div><h2>${L.status === "out" ? "You fell off the ladder" : L.status === "top" ? "You reached the top!" : "Points banked"}</h2><p>You kept ${fmtNum(L.final || 0)} points. Watch the others climb.</p></div>`;
    if (r?.format === "survival") return `<div class="card wait"><div class="big">👀</div><h2>You're out this round</h2><p>Watch who's left standing.</p></div>`;
    return `<div class="card wait"><div class="big">📺</div><h2>Watch the TV</h2></div>`;
  }
  const answered = S.mine && q.kind !== "text";
  const head = `${timerBar()}${q.clue ? `<div class="ph-clue">${esc(q.clue)}</div>` : ""}<div class="ph-q">${esc(q.prompt)}</div>`;
  let ladder = "";
  if (S.ladderMe) { const L = S.ladderMe; ladder = `<div class="ladder-me"><span>Rung ${L.rung + 1} for <b>${fmtNum(L.next)}</b></span><span>Safe: ${fmtNum(L.safe)}</span></div>`; }
  const mates = (i) => (S.teamAnswers || []).filter((a) => a.v === i).map((a) => esc(a.name)).join(", ");
  let body = "";
  if (q.kind === "choice") {
    const gone = S.ladderMe?.fifty || [];
    body = `<div class="ans">${q.choices.map((c, i) => `<button data-ans="${i}" class="${S.mine?.v === i ? "sel" : ""} ${gone.includes(i) ? "gone" : ""}" ${answered ? "disabled" : ""}><span class="let">${LET[i]}</span><span>${esc(c)}</span>${mates(i) ? `<span class="mate">${mates(i)}</span>` : ""}</button>`).join("")}</div>`;
    if (S.ladderMe) {
      const L = S.ladderMe;
      body += `<div class="lifelines"><button class="btn" data-life="fifty" ${!L.life.fifty || answered ? "disabled" : ""}>50:50<small>remove 2</small></button><button class="btn" data-life="poll" ${!L.life.poll ? "disabled" : ""}>Ask the Room<small>see others</small></button><button class="btn" data-life="net" ${!L.life.net || answered || L.net ? "disabled" : ""}>${L.net ? "Net on ✓" : "Safety Net"}<small>miss = stay</small></button></div>`;
      if (L.poll) body += `<div class="poll">${q.choices.map((_, i) => `<div><b>${LET[i]}</b><i style="width:${L.poll.n ? (L.poll.counts[i] / L.poll.n) * 100 : 0}%"></i><span>${L.poll.n ? Math.round((L.poll.counts[i] / L.poll.n) * 100) : 0}%</span></div>`).join("")}<small style="color:var(--stone-300)">${L.poll.n} other answer${L.poll.n === 1 ? "" : "s"} so far</small></div>`;
      if (!answered && L.rung > 0) body += `<button class="btn ghost block" style="margin-top:10px" data-act="bank">🏦 Bank ${fmtNum(L.value)} points and stop</button>`;
    }
  } else if (q.kind === "tf") {
    body = `<div class="tfp"><button class="t ${S.mine?.v === true ? "sel" : ""}" data-tf="1" ${answered ? "disabled" : ""}>TRUE</button><button class="f ${S.mine?.v === false ? "sel" : ""}" data-tf="0" ${answered ? "disabled" : ""}>FALSE</button></div>`;
  } else if (q.kind === "number") {
    body = answered ? `<div class="card" style="background:rgba(0,0,0,.25);text-align:center;margin:0"><p style="margin:0">Your guess</p><div style="font-size:40px;font-weight:900;color:var(--gold-500)">${fmtAnswer(S.mine.v, q.unit)} ${esc(q.unit || "")}</div></div>` : `<input class="inp" id="num" inputmode="decimal" placeholder="Your guess${q.unit ? ` (${esc(q.unit)})` : ""}" autocomplete="off"><div style="height:10px"></div><button class="btn primary block" data-act="num">Lock it in</button>`;
    if (S.teamAnswers?.length) body += `<p style="margin-top:10px">Teammates: ${S.teamAnswers.map((a) => `${esc(a.name)} ${fmtNum(a.v)}`).join(" · ")}. Your team uses the middle guess.</p>`;
  } else if (q.kind === "order") {
    if (answered) body = `<div class="order-list">${S.mine.v.map((id, i) => `<button class="on" disabled><span class="n">${i + 1}</span>${esc(q.items.find((x) => x.id === id)?.text)}</button>`).join("")}</div>`;
    else body = `<p>Tap them oldest first.</p><div class="order-list">${q.items.map((it) => { const ix = orderPick.indexOf(it.id); return `<button data-ord="${it.id}" class="${ix >= 0 ? "on" : ""}"><span class="n">${ix >= 0 ? ix + 1 : ""}</span>${esc(it.text)}</button>`; }).join("")}</div><div class="row" style="margin-top:10px"><button class="btn ghost" data-act="ordReset">Start over</button><button class="btn primary" data-act="ordGo" ${orderPick.length === q.items.length ? "" : "disabled"}>Lock it in</button></div>`;
  } else if (q.kind === "text") {
    const mine = S.mine?.guesses || []; const left = 3 - mine.length;
    const lab = { claimed: "✅ Yours", taken: "Already claimed", yours: "Team has it", miss: "❌ Not on list" };
    body = `${left > 0 ? `<input class="inp" id="guess" maxlength="40" placeholder="Type an answer" autocomplete="off" autocapitalize="words"><div style="height:10px"></div><button class="btn primary block" data-act="guess">Submit (${left} left)</button>` : `<p>You've used all 3 guesses. Watch the board!</p>`}<ul class="guesses">${mine.map((g) => `<li class="${g.result}"><span>${esc(g.text)}</span><span>${lab[g.result]}</span></li>`).join("")}${(S.teamGuesses || []).map((g) => `<li class="${g.result}"><span>${esc(g.by)}: ${esc(g.text)}</span><span>${g.result === "claimed" ? "✅" : g.result === "miss" ? "❌" : "•"}</span></li>`).join("")}</ul>`;
  }
  const note = answered ? `<p style="text-align:center;margin:12px 0 0">Locked in. Watch the TV!</p>` : "";
  return `<div class="card">${ladder}${head}${body}${note}</div>`;
}

function revealScreen() {
  const q = S.q; const res = S.result || {}; const u = S.unitResult || {}; const fmt = S.round?.format;
  if (!q) return `<div class="card wait"><div class="big">⏭</div><h2>Skipped</h2></div>`;
  let ok = false, title = "", sub = "", icon = "";
  if (q.kind === "choice" || q.kind === "tf") {
    const answered = res.answered !== false;
    ok = !!res.correct; icon = ok ? "✅" : !answered ? "⌛" : "❌"; title = ok ? "Correct!" : !answered ? "Time's up" : "Not quite";
    const ans = q.kind === "tf" ? (q.correct ? "True" : "False") : q.choices[q.correct];
    sub = `Answer: <b>${esc(ans)}</b>${q.why ? `<br><span style="font-weight:600">${esc(q.why)}</span>` : ""}`;
    if (fmt === "ladder") { title = u.status === "out" ? "You fell!" : u.saved ? "Saved by the net!" : u.status === "top" ? "Top of the ladder!" : u.correct ? "Climbing!" : title; ok = u.status !== "out" && (u.correct || u.saved); icon = u.status === "out" ? "🪂" : u.saved ? "🥅" : u.status === "top" ? "🏔️" : icon; }
    if (fmt === "survival") { title = u.out ? "You're out!" : S.reveal?.extra?.allMissed ? "Everyone missed. You stay in!" : "Still standing!"; ok = !u.out; icon = u.out ? "💥" : "💪"; }
  } else if (q.kind === "number") {
    ok = (u.pts || 0) > 0; icon = ok ? "🎯" : "📏"; title = u.place === 1 ? "Closest!" : u.place ? `#${u.place} closest` : "No guess";
    sub = `Answer: <b>${fmtAnswer(q.answer, q.unit)} ${esc(q.unit || "")}</b>${Number.isFinite(u.guess) ? `<br>${S.mode === "team" ? "Your team's guess" : "Your guess"}: ${fmtAnswer(u.guess, q.unit)}` : ""}`;
  } else if (q.kind === "order") {
    const pts = res.pts || 0; ok = pts > 0; icon = res.correct ? "🧭" : pts ? "👍" : "❌"; title = res.correct ? "Perfect order!" : pts ? "Partly right" : "Not this time";
    sub = q.order.map((it, i) => `${i + 1}. ${esc(it.text)} (${year(it.year)})`).join("<br>");
  } else if (q.kind === "text") {
    const myName = S.mode === "team" ? S.teams[S.you.team]?.name : S.you.name; const n = q.claimed.filter((c) => c && c.by === myName).length;
    ok = n > 0; icon = ok ? "📋" : "🤷"; title = ok ? `You claimed ${n}!` : "None claimed";
    sub = q.claimed.map((c, i) => `${i + 1}. ${esc(c.text)}${c.by ? ` · ${esc(c.by)}` : ""}`).join("<br>");
  }
  const pts = fmt === "ladder" ? (u.status === "out" ? `Keeps ${fmtNum(u.final || 0)} pts` : u.status === "top" ? `+${fmtNum(u.final || 0)} pts` : `Rung ${u.rung || 0} of ${S.round.count}`)
    : `+${fmtNum(S.mode === "team" || q.kind === "number" || q.kind === "text" || fmt === "survival" ? u.pts || 0 : res.pts ?? 0)} pts${S.mode === "team" ? " for your team" : ""}`;
  return `<div class="card result ${ok ? "ok" : "no"}"><div class="big">${icon}</div><h2>${title}</h2><div class="pts">${pts}</div><p style="margin-top:12px">${sub}</p></div>`;
}

function hostScreen() {
  const phase = S.phase;
  if (editing || phase === "welcome") return `<div class="card"><h2>🎙️ Hosting ${esc(S.booking?.guest_name || "")}</h2><p>Party code <b style="color:var(--gold-500)">${esc(S.code)}</b>. Set up the game for the group, or let them do it from their phone.</p></div>${setupScreen()}`;
  const key = S.answerKey; let keyHtml = "";
  if (key) {
    const a = key.kind === "choice" ? `${LET[key.correct]}. ${key.choices[key.correct]}` : key.kind === "tf" ? (key.correct ? "True" : "False") : key.kind === "number" ? `${fmtAnswer(key.answer, key.unit)} ${key.unit || ""}` : key.kind === "order" ? key.order.map((o) => `${o.text} (${year(o.year)})`).join(" → ") : key.claimed.map((c) => c.text).join(", ");
    const shown = (l) => (l.guesses ? l.guesses.map((g) => g.text).join(", ") : key.kind === "choice" ? LET[l.v] : key.kind === "tf" ? (l.v ? "True" : "False") : Array.isArray(l.v) ? "ordered" : fmtNum(l.v));
    keyHtml = `<div class="card"><h2 style="font-size:17px">${esc(key.prompt)}</h2><div class="key">Answer: ${esc(a)}</div><ul class="live">${(S.live || []).map((l) => `<li>${esc(l.name)}${S.mode === "team" ? ` (${esc(l.unit)})` : ""}: ${esc(shown(l))}</li>`).join("") || "<li>No answers yet</li>"}</ul></div>`;
  }
  const pickHtml = phase === "pick" ? `<div class="card"><h2>Pick for ${esc(S.round.board.pickerName)}</h2>${boardGrid(S.round.board)}</div>` : "";
  const lobby = phase === "lobby" ? `<div class="card"><h2>🎙️ Lobby</h2><p>${S.players.length} player${S.players.length === 1 ? "" : "s"} in. ${S.mode === "team" ? S.teams.map((t) => `${esc(t.name)}: ${t.members.length}`).join(" · ") : ""}</p><button class="btn primary block" data-act="start" ${S.players.length ? "" : "disabled"}>▶ Start the game</button><button class="link" data-act="edit">Change setup</button></div>` : "";
  const ctl = phase !== "lobby" ? `<div class="card"><h2>${S.round ? `${S.round.icon} ${esc(S.round.name)}` : "Game"} <small style="color:var(--stone-300);font-weight:700">${esc(phase)}${S.q ? ` · Q${S.q.number}` : ""}</small></h2><div class="ctl-grid"><button class="btn primary" data-host="${phase === "question" ? "reveal" : "next"}">${phase === "question" ? "👁 Reveal" : "⏭ Next"}</button><button class="btn" data-host="pause">${S.paused ? "▶ Resume" : "⏸ Pause"}</button><button class="btn" data-host="skip">Skip question</button><button class="btn" data-host="endRound">End round</button></div><label class="switch"><span>Auto-advance after reveals</span><input type="checkbox" id="autoPace" ${S.manual ? "" : "checked"}></label><div class="row"><button class="btn sm ghost" data-host="reset" data-confirm="End the game and go back to the lobby?">Back to lobby</button><button class="btn sm ghost" data-act="newBooking" data-confirm="Clear everything for the next party (new code, players removed)?">Next party</button></div></div>` : "";
  const adj = S.standings.length ? `<div class="card"><h2>Adjust scores</h2><div class="adj">${S.standings.map((r) => `<div><span>${esc(r.name)}</span><em>${fmtNum(r.score)}</em><button class="btn sm" data-adj="${esc(r.key)}" data-d="-100">−100</button><button class="btn sm" data-adj="${esc(r.key)}" data-d="100">+100</button></div>`).join("")}</div></div>` : "";
  const endCard = S.hosted ? `<div class="card"><h2>Done hosting?</h2><p>Hand the bar TV back to GravCap Quickfire. It also goes back by itself if the game sits unused or you disconnect for a while.</p><button class="btn block" data-act="endHosted">⏹ End and go back to Quickfire</button></div>` : "";
  return `${ctl}${lobby}${pickHtml}${keyHtml}${adj}${endCard}`;
}

// ---------- events ----------
function bind(v) {
  v.onclick = (e) => {
    const b = e.target.closest("button, .fmt"); if (!b || b.disabled) return;
    if (b.dataset.confirm && !confirm(b.dataset.confirm)) return;
    const d = b.dataset;
    if (d.more) { openMore.has(d.more) ? openMore.delete(d.more) : openMore.add(d.more); render(true); return; }
    if (d.act) return act(d.act);
    if (d.team != null) { pendingTeam = +d.team; render(true); return; }
    if (d.switch != null) return send({ t: "join", name: S.you.name, team: +d.switch, j: joinToken });
    if (d.rename != null) { const n = prompt("Team name", S.teams[+d.rename].name); if (n) send({ t: "renameTeam", i: +d.rename, name: n }); return; }
    if (d.ans != null) return send({ t: "answer", v: +d.ans });
    if (d.tf != null) return send({ t: "answer", v: d.tf === "1" });
    if (d.life) return send({ t: "lifeline", kind: d.life });
    if (d.ord) { if (!orderPick.includes(d.ord)) orderPick.push(d.ord); render(true); return; }
    if (d.pick) { const [cat, row] = d.pick.split(",").map(Number); return send({ t: "pick", cat, row }); }
    if (d.host) return send({ t: "host", action: d.host });
    if (d.adj) return send({ t: "host", action: "adjust", arg: { unit: d.adj, delta: +d.d } });
    if (d.mode) { draft.mode = d.mode; render(true); return; }
    if (d.teams) { draft.teams = Math.max(2, Math.min(6, draft.teams + +d.teams)); render(true); return; }
    if (d.cnt) { const r = draft.rounds.find((x) => x.format === d.cnt); const max = d.cnt === "ladder" ? 12 : 30; r.count = Math.max(1, Math.min(max, r.count + +d.d)); render(true); return; }
    if (d.genre) { const g = d.genre; draft.genres = draft.genres.includes(g) ? draft.genres.filter((x) => x !== g) : [...draft.genres, g]; render(true); return; }
    if (d.genres) { draft.genres = d.genres === "all" ? META.genres.map((g) => g.id) : []; render(true); return; }
    if (d.fmt && !e.target.closest("[data-stop]")) { const ix = draft.rounds.findIndex((r) => r.format === d.fmt); if (ix >= 0) draft.rounds.splice(ix, 1); else if (draft.rounds.length < 6) draft.rounds.push({ format: d.fmt, count: META.formats.find((f) => f.id === d.fmt).count }); else toast("Up to 6 games."); render(true); }
  };
  v.onchange = (e) => {
    if (e.target.id === "hostReq") draft.host = e.target.checked;
    if (e.target.id === "hostVid") draft.hostVideos = e.target.checked;
    if (e.target.id === "autoPace") send({ t: "host", action: "auto", arg: e.target.checked });
  };
  v.oninput = (e) => { if (e.target.id === "name") typedName = e.target.value; };
  v.onkeydown = (e) => { if (e.key !== "Enter") return; const map = { name: "join", code: "claim", pin: "hostLogin", num: "num", guess: "guess" }; if (map[e.target.id]) { e.preventDefault(); act(map[e.target.id]); } };
  if (S.phase !== "question") orderPick = [];
}

function act(a) {
  switch (a) {
    case "join": { const name = $("#name").value.trim(); if (!name) return toast("Enter your name first."); localStorage.setItem("gct_name", name); send({ t: "join", name, team: pendingTeam, j: joinToken }); break; }
    case "claim": send({ t: "claim", code: $("#code").value }); break;
    case "justPlay": wantSetup = false; render(true); break;
    case "iRented": wantSetup = true; render(true); break;
    case "hostLogin": send({ t: "hostLogin", pin: $("#pin").value }); break;
    case "saveSetup": send({ t: "setup", config: { mode: draft.mode, teams: draft.teams, rounds: draft.rounds, genres: draft.genres, host: draft.host, hostVideos: draft.hostVideos } }); editing = false; wantSetup = false; break;
    case "edit": editing = true; if (S.config) draft = { mode: S.config.mode, teams: S.config.teamCount, host: S.hostRequested, hostVideos: !!S.config.hostVideos, genres: S.config.genres.slice(), rounds: S.config.rounds.map((r) => ({ ...r })) }; render(true); break;
    case "cancelEdit": editing = false; render(true); break;
    case "start": send({ t: "start" }); break;
    case "endHosted": send({ t: "endHosted" }); break;
    case "toggleHost": send({ t: "requestHost", on: !S.hostRequested }); break;
    case "num": { const v = $("#num").value; if (!v.trim()) return toast("Type a number."); send({ t: "answer", v }); break; }
    case "guess": { const el = $("#guess"); const v = el.value.trim(); if (!v) return; send({ t: "answer", v }); el.value = ""; break; }
    case "ordReset": orderPick = []; render(true); break;
    case "ordGo": send({ t: "answer", v: orderPick }); break;
    case "bank": if (confirm(`Bank ${S.ladderMe.value} points and stop climbing?`)) send({ t: "bank" }); break;
    case "newBooking": send({ t: "newBooking" }); break;
  }
}
