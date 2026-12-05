// Shared helpers for the TV and phone screens.
export const $ = (s, el = document) => el.querySelector(s);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const LET = ["A", "B", "C", "D"];
export const fmtNum = (n) => (Number.isFinite(n) ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "–");
// Years (number questions with no unit) read better without a comma: 1516, not 1,516.
export const fmtAnswer = (n, unit) => (!unit && Number.isFinite(n) && Math.abs(n) >= 1000 && Math.abs(n) < 2200 ? String(Math.round(n * 10) / 10) : fmtNum(n));
export const year = (y) => (y < 0 ? `${-y} BC` : String(y));
export const GENRE_LABEL = { history: "History", science: "Science", geography: "Geography", sports: "Sports", movies: "Movies", music: "Music", tv: "TV", food: "Food & Drink", beer: "Beer", pop: "Pop Culture", books: "Books & Words", nature: "Animals & Nature", local: "Around Here" };

// Server time offset so countdowns match the TV on every phone.
let offset = 0;
export const serverNow = () => Date.now() + offset;
export function secondsLeft(s) {
  if (s.paused) return Math.ceil((s.pausedLeft || 0) / 1000);
  if (!s.deadline) return null;
  return Math.max(0, Math.ceil((s.deadline - serverNow()) / 1000));
}
export function fractionLeft(s) {
  if (s.paused) return (s.pausedLeft || 0) / ((s.qTime || 1) * 1000);
  if (!s.deadline || !s.qTime || s.phase !== "question") return 0;
  return Math.max(0, Math.min(1, (s.deadline - serverNow()) / (s.qTime * 1000)));
}

export function connect(room, { onState, onMeta, onMsg, hello, onConn, format }) {
  let ws, tries = 0, closedByUs = false;
  const open = () => {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const path = format && format !== "bar" ? `/ws/${encodeURIComponent(room)}/${encodeURIComponent(format)}` : `/ws/${encodeURIComponent(room)}`;
    ws = new WebSocket(`${proto}://${location.host}${path}`);
    ws.onopen = () => { startPing(ws); tries = 0; onConn?.(true); ws.send(JSON.stringify({ t: "hello", ...hello() })); };
    ws.onmessage = (e) => {
      if (e.data === "pong") { lastPong = Date.now(); return; }
      const m = JSON.parse(e.data);
      if (m.t === "state") { if (m.s.now) offset = m.s.now - Date.now(); onState(m.s); }
      else if (m.t === "meta") onMeta?.(m);
      else onMsg?.(m);
    };
    ws.onclose = () => { onConn?.(false); if (!closedByUs) setTimeout(open, Math.min(8000, 500 * 2 ** tries++)); };
  };
  open();
  return { send: (o) => ws?.readyState === 1 && ws.send(JSON.stringify(o)), close: () => { closedByUs = true; ws?.close(); } };
}

export const qrUrl = (link) => `/api/qr?d=${encodeURIComponent(link)}`;

export function toast(msg, ms = 2600) {
  let t = document.querySelector(".toast"); if (!t) { t = document.createElement("div"); t.className = "toast"; document.body.appendChild(t); }
  t.textContent = msg; t.classList.remove("hidden"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add("hidden"), ms);
}

// ---------- format guide helpers (setup screen, "More" card, TV round intro) ----------
export function estMin(f, count) {
  const per = f.q * 0.55 + f.reveal + 3 + (f.input === "choice" && f.id === "board" ? 8 : 0);
  return Math.max(1, Math.round((count * per) / 60));
}
export const FV = {
  classic: `<div class="fv fv-abcd"><i>A</i><i>B</i><i>C</i><i>D</i></div>`,
  rapid: `<div class="fv fv-rapid"><b>⚡</b><u><i></i></u></div>`,
  board: `<div class="fv fv-board">${["100", "200", "300", "400", "200", "300", "500", "100"].map((n) => `<i>${n}</i>`).join("")}</div>`,
  toplist: `<div class="fv fv-list"><p><em>1</em><i style="width:38px"></i></p><p><em>2</em><i style="width:26px"></i></p><p><em>3</em><i style="width:16px"></i></p></div>`,
  ladder: `<div class="fv fv-ladder"><i></i><i></i><i></i><i></i><i></i></div>`,
  tf: `<div class="fv fv-tf"><i>T</i><i>F</i></div>`,
  closest: `<div class="fv fv-closest"><b>?</b><span>≈</span></div>`,
  emoji: `<div class="fv fv-emoji">🦁👑</div>`,
  decade: `<div class="fv fv-decade"><b>’80s</b></div>`,
  timeline: `<div class="fv fv-time"><i>1</i><s></s><i>2</i><s></s><i>3</i></div>`,
  survival: `<div class="fv fv-surv"><i></i><i></i><i></i><i class="x"></i><i class="x"></i></div>`,
  bar: `<div class="fv fv-abcd"><i>A</i><i>B</i><i>C</i><i>D</i></div>`,
};
export const fmtVisual = (id) => FV[id] || "";
// Short "how to play" card used by both the phone ("More") and the TV round intro.
export function guideCard(f) {
  const ex = f.example;
  return `<div class="gcard"><h4>How to play</h4><ol>${(f.steps || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ol>${ex ? `<div class="gex"><span>Example</span><b>${esc(ex.q)}</b><em>${esc(ex.pick)}</em><small>${esc(ex.note)}</small></div>` : ""}</div>`;
}

// ---------- faded brand backgrounds ----------
// Photos live in /img/backgrounds/ and are listed in manifest.json. With none listed, the screens use the GravCap
// bottle-cap texture only. Call nextBackground() when a round changes; photos also drift slowly on their own.
let bgImgs = [], bgIx = -1, bgFront = 0;
export async function initBackgrounds(root = document.body, drift = 120000) {
  try {
    const m = await fetch("/img/backgrounds/manifest.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : { images: [] }));
    bgImgs = (m.images || []).filter((x) => typeof x === "string" && /^[\w.\- ]+\.(jpe?g|png|webp)$/i.test(x));
  } catch { bgImgs = []; }
  if (!bgImgs.length) return;
  bgIx = Math.floor(Math.random() * bgImgs.length);
  root.classList.add("has-photos"); showBackground(root);
  if (drift) setInterval(() => nextBackground(root), drift);
}
function showBackground(root) {
  const layers = root.querySelectorAll(".bg-photo"); if (layers.length < 2) return;
  const url = `/img/backgrounds/${encodeURIComponent(bgImgs[bgIx])}`; const img = new Image();
  img.onload = () => { const back = layers[1 - bgFront]; back.style.backgroundImage = `url("${url}")`; back.classList.add("show"); layers[bgFront].classList.remove("show"); bgFront = 1 - bgFront; };
  img.src = url;
}
export function nextBackground(root = document.body) { if (bgImgs.length > 1) { bgIx = (bgIx + 1) % bgImgs.length; showBackground(root); } }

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
