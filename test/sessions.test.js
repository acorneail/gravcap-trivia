import { test } from "node:test";
import assert from "node:assert/strict";
import { sessionName, roomById } from "../src/rooms.js";
import { ROOM_FORMATS } from "../src/engine.js";

test("Quickfire and a missing format keep the room's primary Durable Object name", () => {
  assert.equal(sessionName("bar", "bar"), "bar");
  assert.equal(sessionName("bar", null), "bar");
  assert.equal(sessionName("karaoke-20", "bar"), "karaoke-20");
  assert.equal(sessionName("party-30", ""), "party-30");
});

test("a non-Quickfire format gets its own session name so two games can run in one room", () => {
  assert.equal(sessionName("bar", "toplist"), "bar--toplist");
  assert.equal(sessionName("bar", "classic"), "bar--classic");
  assert.equal(sessionName("karaoke-20", "rapid"), "karaoke-20--rapid");
  assert.equal(sessionName("party-30", "timeline"), "party-30--timeline");
  for (const f of ROOM_FORMATS) {
    const id = sessionName("party-30", f);
    assert.ok(id.length <= 32, `${id} is too long for the worker path`);
    assert.match(id, /^[a-z0-9-]+$/);
    assert.ok(roomById("party-30"));
  }
});
