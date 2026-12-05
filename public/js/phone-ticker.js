// Phone ticker: a slim bar fixed at the bottom of the player page that flips through the same items as the TV's bottom ticker
// (today's specials, events in the next 14 days from the back office, via /api/tv-feed). Tap an event for a bottom sheet with
// its details. Nothing to show = no bar. Reserves space (body.has-ptk) so no answer button or control sits under it.
import { esc } from "./common.js";

const ICON = { drink: "🍺", food: "🍔", special: "⭐", event: "📅" };
const FLIP_MS = 4500, POLL_MS = 120_000;
let items = [], ix = 0, timer = null, sheetOpen = false, sig = "";
let bar, sheet;

export function initPhoneTicker() {
  bar = document.createElement("div"); bar.className = "ptk hidden"; bar.id = "ptk";
  bar.innerHTML = `<button type="button" class="ptk-btn" aria-label="Specials and upcoming events"><span class="ptk-badge">At GravCap</span><span class="ptk-item"></span><span class="ptk-more" aria-hidden="true">Details ›</span></button><div class="ptk-dots" aria-hidden="true"></div>`;
  document.body.appendChild(bar);
  sheet = document.createElement("div"); sheet.className = "ptk-sheet hidden"; sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-label", "Event details");
  document.body.appendChild(sheet);
  bar.querySelector(".ptk-btn").addEventListener("click", () => { const it = items[ix]; if (it && it.kind === "event") openSheet(it); });
  sheet.addEventListener("click", (e) => { if (e.target === sheet || e.target.closest("[data-ptk-close]")) closeSheet(); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && sheetOpen) closeSheet(); });
  load(); setInterval(load, POLL_MS);
  window.__ptkSet = (list) => setItems(list); // QA hook
}

async function load() {
  try { const r = await fetch("/api/tv-feed", { cache: "no-store" }); if (!r.ok) throw 0; setItems((await r.json()).items || []); } catch { /* keep what's showing */ }
}
function setItems(list) {
  const s = JSON.stringify(list); if (s === sig) return; sig = s;
  const cur = items[ix]?.title; items = list;
  ix = Math.max(0, items.findIndex((i) => i.title === cur && cur));
  const on = items.length > 0;
  bar.classList.toggle("hidden", !on); document.body.classList.toggle("has-ptk", on);
  clearInterval(timer); timer = null;
  if (!on) return;
  show(false);
  if (items.length > 1) timer = setInterval(() => { if (!sheetOpen && !document.hidden) { ix = (ix + 1) % items.length; show(true); } }, FLIP_MS);
}
function show(fade) {
  const it = items[ix], el = bar.querySelector(".ptk-item");
  const html = `<span class="ptk-ic">${ICON[it.kind] || "⭐"}</span><span class="ptk-tx"><b>${esc(it.title)}</b><small>${esc([it.when, it.price].filter(Boolean).join(" · "))}</small></span>`;
  const set = () => { el.innerHTML = html; el.classList.remove("out"); };
  bar.classList.toggle("tap", it.kind === "event");
  bar.querySelector(".ptk-btn").setAttribute("aria-label", it.kind === "event" ? `${it.title}. Tap for details` : it.title);
  bar.querySelector(".ptk-dots").innerHTML = items.length > 1 ? items.map((_, i) => `<i class="${i === ix ? "on" : ""}"></i>`).join("") : "";
  if (fade) { el.classList.add("out"); setTimeout(set, 220); } else set();
}
function openSheet(it) {
  const n = it.info || {};
  const rows = [
    `<div class="ptk-when">📅 ${esc(n.when_long || it.when || "")}</div>`,
    n.doors ? `<div class="ptk-row">Doors open ${esc(n.doors)}</div>` : "",
    n.desc ? `<p class="ptk-desc">${esc(n.desc)}</p>` : `<p class="ptk-desc muted">Ask your server or check with the bar for more about this one.</p>`,
    n.price ? `<div class="ptk-price">${esc(n.price)}</div>` : "",
    n.id != null && n.start ? `<div class="ptk-cal"><span>📅 Add to calendar</span><a class="ptk-calbtn" href="/api/events/${n.id}.ics">Apple Calendar</a>${n.google ? `<a class="ptk-calbtn" href="${esc(n.google)}" target="_blank" rel="noopener">Google Calendar</a>` : ""}</div>` : "",
    n.url ? `<a class="ptk-cta" href="${esc(n.url)}" target="_blank" rel="noopener">Event page &amp; tickets</a>` : "",
  ].join("");
  sheet.innerHTML = `<div class="ptk-card"><div class="ptk-grab" aria-hidden="true"></div><div class="ptk-head"><h2>${esc(it.title)}</h2></div>${rows}<button type="button" class="ptk-close" data-ptk-close>Close</button></div>`;
  sheet.classList.remove("hidden"); sheetOpen = true; document.body.classList.add("ptk-open");
  sheet.querySelector(".ptk-close").focus({ preventScroll: true });
}
function closeSheet() { sheet.classList.add("hidden"); sheetOpen = false; document.body.classList.remove("ptk-open"); bar.querySelector(".ptk-btn")?.focus({ preventScroll: true }); }
