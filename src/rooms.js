// Screens the trivia app knows about. Room names match the back office's Rooms screen
// (Karaoke Room (20), Party Room (30)) so bookings can be linked later.
export const ROOMS = [
  { id: "bar", kind: "bar", name: "Main Bar", note: "Both bar TVs can open this same game so everyone plays together." },
  { id: "karaoke-20", kind: "room", name: "Karaoke Room (20)", capacity: 20 },
  { id: "party-30", kind: "room", name: "Party Room (30)", capacity: 30 },
];
export const roomById = (id) => ROOMS.find((r) => r.id === id) || null;

// SAMPLE bookings, shaped like the back office's room_reservations rows (guest_name, party_size, occasion,
// starts_local, ends_local). In sample mode every room is "booked right now" so the welcome screen always shows.
const SAMPLE = {
  "karaoke-20": { guest_name: "Sarah K.", occasion: "30th Birthday", party_size: 16 },
  "party-30": { guest_name: "The Miller Family", occasion: "Holiday Party", party_size: 24 },
};

function localParts(ms, tz = "America/Detroit") {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
  return f.format(new Date(ms));
}

// Later: when env.BOOKINGS === "backoffice", fetch `${env.BACKOFFICE_URL}/api/rooms/current?room=<name>` with a
// service token and map the confirmed reservation that covers `now` to this same shape.
export async function currentBooking(env, roomId, now = Date.now()) {
  const room = roomById(roomId); if (!room || room.kind !== "room") return null;
  const s = SAMPLE[roomId]; if (!s) return null;
  const start = Math.floor(now / 1800e3) * 1800e3 - 1800e3, end = start + 3 * 3600e3;
  return { ...s, room: room.name, capacity: room.capacity, sample: true, starts: localParts(start), ends: localParts(end) };
}

// A TV-switcher game that isn't the room's primary Quickfire (or default lobby) lives in its own
// Durable Object, named "<room>--<format>". TVs that pick the same room and game share that session
// (same party code). TVs that pick a different game get a separate session, so one change no longer
// overwrites every trivia TV in the room.
export function sessionName(roomId, format) {
  if (!roomId || !format || format === "bar") return roomId;
  return `${roomId}--${format}`;
}
