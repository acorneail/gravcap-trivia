// Phones during a GravCap Quickfire break: "Quick break, back in 20s" with a live countdown.
import { esc, secondsLeft } from "./common.js";
let getS = () => null;
export function breakPhone(S, get) {
  getS = get || getS;
  const b = S.brk || {};
  const what = b.kind === "rewards" ? "Scan the code on the TV to join the GravCap Rewards Club."
    : b.kind === "advertise" ? "Run a local business? Scan the code on the TV to advertise here."
    : "A quick message on the TV, then the next question.";
  return `<div class="card wait"><div class="big">⏸</div><h2>Quick break, back in <span data-brk-left>${secondsLeft(S) ?? b.secs ?? ""}</span>s</h2><p>${esc(what)} Your points are safe.</p></div>`;
}
setInterval(() => { const S = getS(); if (!S || S.phase !== "break") return; const n = secondsLeft(S); document.querySelectorAll("[data-brk-left]").forEach((e) => { e.textContent = n ?? ""; }); }, 250);
