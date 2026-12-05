// One-time builder: turns the compact seed files in scripts/seed/ into data/questions.json.
// data/questions.json is the real, editable question bank. Re-running this OVERWRITES it,
// so it refuses unless you pass --force.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const out = new URL("../data/questions.json", import.meta.url);
if (existsSync(out) && !process.argv.includes("--force")) {
  console.error("data/questions.json already exists. Edit it directly, or pass --force to rebuild from seeds (overwrites edits).");
  process.exit(1);
}
const seed = (f) => readFileSync(new URL(`./seed/${f}`, import.meta.url), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => l.split("|"));
const REVIEW = "needs Aaron review";
const loc = (g, o) => (g === "loc" ? { genre: "local", local: true, review: REVIEW, ...o } : { genre: g, ...o });
const G = { his: "history", sci: "science", geo: "geography", spo: "sports", mov: "movies", mus: "music", tv: "tv", food: "food", beer: "beer", pop: "pop", lit: "books", nat: "nature", loc: "local" };
const gen = (g) => G[g] || (() => { throw new Error("bad genre " + g); })();
let n = 0; const id = (p) => `${p}${String(++n).padStart(4, "0")}`;
const fix = (o) => { o.genre = gen(o.genre === "local" ? "loc" : o.genre); return o; };

const mc = seed("mc.txt").map(([g, d, q, a, ...w]) => { if (w.length !== 3) throw new Error("mc needs 3 wrong: " + q); return fix(loc(g, { id: id("mc"), difficulty: +d, q, answer: a, wrong: w })); });
const tf = seed("tf.txt").map(([g, v, q, why]) => fix(loc(g, { id: id("tf"), q, answer: v === "T", why })));
const number = seed("number.txt").map(([g, a, unit, q]) => fix(loc(g, { id: id("nm"), q, answer: Number(a), unit: unit || "" })));
const emoji = seed("emoji.txt").map(([g, clue, a, ...w]) => fix(loc(g, { id: id("em"), clue, answer: a, wrong: w })));
const decade = seed("decade.txt").map(([g, y, q]) => fix(loc(g, { id: id("dc"), q, answer: Number(y) })));
const toplist = seed("top.txt").map(([g, r, q, list]) => fix(loc(g, { id: id("tl"), q, ranked: r === "R", answers: list.split(";").map((s) => { const [text, al] = s.split("="); return { text: text.trim(), aliases: al ? al.split(",").map((x) => x.trim()) : [] }; }) })));
const timeline = seed("timeline.txt").map(([g, q, list]) => fix(loc(g, { id: id("tm"), q, items: list.split(";").map((s) => { const [text, y] = s.split("@"); return { text: text.trim(), year: Number(y) }; }) })));
for (const t of timeline) { const ys = t.items.map((i) => i.year); if (new Set(ys).size !== ys.length) throw new Error("timeline tie " + t.q); }

const bank = {
  _readme: [
    "GravCap Trivia question bank. Edit this file directly; the app reads it at deploy time.",
    "Every question has a genre (history, science, geography, sports, movies, music, tv, food, beer, pop, books, nature, local).",
    "Questions with \"local\": true are about Oxford, Oakland County and Michigan. They are marked \"review\": \"needs Aaron review\"; once Aaron checks one, delete its review field.",
    "mc: answer + 3 wrong (shuffled in game). difficulty 1-3 sets The Tap Wall values and The Cap Climb order.",
    "tf: answer true/false, why = shown on reveal. number: closest guess wins. emoji: clue + answer + 3 wrong.",
    "decade: answer is the decade's first year (1980 = the 1980s). toplist: ranked lists score the top answer highest; aliases are other accepted spellings.",
    "timeline: 4 items with years; players put them oldest first. No questions make claims about GravCap itself."
  ],
  mc, tf, number, emoji, decade, toplist, timeline,
};
writeFileSync(out, JSON.stringify(bank, null, 1) + "\n");
const all = [mc, tf, number, emoji, decade, toplist, timeline].flat();
console.log("total", all.length, "local", all.filter((q) => q.local).length, Object.fromEntries(Object.entries(bank).filter(([k]) => k[0] !== "_").map(([k, v]) => [k, v.length])));
