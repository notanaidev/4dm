import { test } from "node:test";
import assert from "node:assert/strict";
import { STATIONS, radioNow } from "../public/src/lib/radio.js";
import { songOf, songText } from "../public/src/lib/song.js";

const name = "Christmas radio", all = STATIONS[name], round = all.reduce((n, s) => n + s[1], 0) * 1000;

test("a round plays every song once, back to back", () => {
  const start = Math.ceil(1.8e12 / round) * round, heard = [];
  for (let now = start + 1; now < start + round;) { const x = radioNow(name, now); assert.ok(x.t < 0.1 && x.left > 60); heard.push(x.id); now += x.left * 1000 + 1; }
  assert.equal(heard.length, all.length);
  assert.equal(new Set(heard).size, all.length);
  assert.notDeepEqual(heard.slice(0, 5), all.slice(0, 5).map((s) => s[0])); // shuffled
});
test("the same moment is the same song; a blocked one gets a stand-in", () => {
  const now = 1.8e12, a = radioNow(name, now), b = radioNow(name, now, new Set([a.id]));
  assert.deepEqual(radioNow(name, now), a);
  assert.notEqual(b.id, a.id); assert.equal(b.left, a.left);
});
test("the message that puts a station on", () => {
  assert.equal(songOf(songText({ radio: name })).radio, name);
  for (const t of ["📻 toString", "📻 My radio", "Christmas radio"]) assert.equal(songOf(t), null);
});
