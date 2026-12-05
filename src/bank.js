import { boFetch } from "./bo-fetch.js";
// Where the games get their questions.
//  - When BACKOFFICE_URL and TRIVIA_SERVICE_TOKEN are set, the approved bank comes from the back office's Trivia Questions page
//    (GET /api/trivia/service/bank). Only questions the owner approved are in it, and a clip is in it only when that is approved too.
//  - If the back office can't be reached, the last good copy is used, and before any good copy exists the bundled bank
//    (data/questions.json) is used. With REQUIRE_APPROVAL=1 the bundled bank drops every question still marked "review".
export const KINDS = ["mc", "tf", "number", "emoji", "decade", "toplist", "timeline"];
export const BANK_TTL_MS = 15 * 60 * 1000;

const isQuestion = (q) => q && typeof q === "object" && typeof q.id === "string" && typeof q.genre === "string";
/** A well-formed bank (every section an array of questions with ids), or null. */
export function cleanBank(raw) {
  if (!raw || typeof raw !== "object") return null;
  const out = {}; let n = 0;
  for (const k of KINDS) {
    const list = raw[k] === undefined ? [] : raw[k];
    if (!Array.isArray(list) || !list.every(isQuestion)) return null;
    out[k] = list.map((q) => { if (q.video && !(typeof q.video.url === "string" && q.video.url.startsWith("https://"))) { const { video, ...rest } = q; return rest; } return q; });
    n += list.length;
  }
  return n ? out : null;
}
/** The bundled bank, without unreviewed questions when approval is required. */
export function bundledBank(bundled, requireApproval) {
  const out = {};
  for (const k of KINDS) out[k] = (bundled[k] || []).filter((q) => !(requireApproval && q.review)).map(({ review, ...q }) => q);
  return out;
}
export const clipCount = (bank) => KINDS.reduce((n, k) => n + (bank[k] || []).filter((q) => q.video?.url).length, 0);

/**
 * Fetch the approved bank. Returns { bank, source: "backoffice" | "last-good" | "bundled" }.
 * `last` is the previous result (kept when the back office is unreachable).
 */
export async function loadBank(env, bundled, last = null, fetchFn = fetch) {
  const requireApproval = String(env.REQUIRE_APPROVAL || "") === "1";
  const base = String(env.BACKOFFICE_URL || "").replace(/\/+$/, "");
  if (base && env.TRIVIA_SERVICE_TOKEN) {
    try {
      const res = await boFetch(env, `${base}/api/trivia/service/bank`, { headers: { authorization: `Bearer ${env.TRIVIA_SERVICE_TOKEN}`, accept: "application/json" }, fetchFn });
      if (res.ok) { const bank = cleanBank((await res.json())?.bank); if (bank) return { bank, source: "backoffice" }; }
    } catch { /* fall through to the last good copy */ }
    if (last?.bank) return { bank: last.bank, source: "last-good" };
  }
  return { bank: bundledBank(bundled, requireApproval), source: "bundled" };
}
