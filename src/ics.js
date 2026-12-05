// "Add to calendar" for the phone ticker's event sheet: a one-event .ics file made from the event's details in the back office's TV feed.
// Times are exact instants (UTC) converted from the owner's Eastern wall time, so every phone shows them in its own clock correctly.
const stamp = (iso) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const text = (v) => String(v || "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
function fold(line) { const out = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = " " + s.slice(74); } out.push(s); return out.join("\r\n"); }
export const DEFAULT_PLACE = "GravCap Brewing, Oxford, MI";

/** The one event in the feed with this back-office id, or null. */
export function findEvent(items, id) { return (items || []).find((i) => i.kind === "event" && i.info && i.info.id === id) || null; }

/** A .ics for a feed event item. The end defaults to two hours after the start. */
export function eventIcs(item, now = new Date()) {
  const n = item.info, start = Date.parse(n.start);
  const end = n.end && Date.parse(n.end) > start ? n.end : new Date(start + 2 * 3600000).toISOString();
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//GravCap Brewing//Trivia//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-TIMEZONE:America/New_York",
    "BEGIN:VEVENT", `UID:event-${n.id}-${stamp(n.start)}@gravcapbrewing.com`, `DTSTAMP:${stamp(now.toISOString())}`,
    `DTSTART:${stamp(n.start)}`, `DTEND:${stamp(end)}`, `SUMMARY:${text(item.title)}`, `LOCATION:${text(n.place || DEFAULT_PLACE)}`,
    n.desc ? `DESCRIPTION:${text(n.desc)}` : null, n.url ? `URL:${n.url}` : null,
    "END:VEVENT", "END:VCALENDAR",
  ].filter(Boolean);
  return lines.map(fold).join("\r\n") + "\r\n";
}
