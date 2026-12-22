import { test } from "node:test";
import assert from "node:assert/strict";
import { songOf, songText, youtubeId, placeIn, songLive } from "../public/src/lib/song.js";

test("a song survives the trip through a message", () => {
  for (const s of [{ id: "dQw4w9WgXcQ", title: "After LIKE", by: "IVE" }, { id: "a-b_c1D2e3F", title: "A · B", by: "C" }, { id: "dQw4w9WgXcQ", title: "No artist", by: "" }])
    assert.deepEqual(songOf(songText(s)), s);
  assert.equal(songOf(songText({ id: "dQw4w9WgXcQ", title: "two\nlines", by: "x" })).title, "two lines");
});
test("only YouTube links are songs", () => {
  for (const u of ["https://youtu.be/dQw4w9WgXcQ?si=x", "https://www.youtube.com/watch?app=desktop&v=dQw4w9WgXcQ&t=3", "https://m.youtube.com/watch?v=dQw4w9WgXcQ", "https://music.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtube.com/shorts/dQw4w9WgXcQ"])
    assert.equal(youtubeId(u), "dQw4w9WgXcQ", u);
  assert.equal(songOf("https://youtu.be/dQw4w9WgXcQ").id, "dQw4w9WgXcQ");
  for (const t of [null, "", "hi", "look https://youtu.be/dQw4w9WgXcQ", "https://example.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/tooshort", "🎵 x\nhttps://evil.example/dQw4w9WgXcQ"]) assert.equal(songOf(t), null, String(t));
});
test("a shared song's place moves only while it plays", () => {
  const at = "2026-01-01T00:00:00.000Z", now = Date.parse(at) + 5000;
  assert.equal(placeIn({ position: 10, playing: true, at }, now), 15);
  assert.equal(placeIn({ position: 10, playing: false, at }, now), 10);
  assert.equal(placeIn({ position: 10, playing: true, at }, now - 9000), 10);
  assert.equal(songLive({ active: true, position: 0, playing: true, at, length: 100 }, now), true);
  assert.equal(songLive({ active: true, position: 0, playing: true, at, length: 100 }, now + 200000), false);
  assert.equal(songLive({ active: false, position: 0, playing: true, at }, now), false);
});
