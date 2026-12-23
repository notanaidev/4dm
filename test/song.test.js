import { test } from "node:test";
import assert from "node:assert/strict";
import { songOf, songText, youtubeId, placeIn, songLive, otherVersion } from "../public/src/lib/song.js";

test("a song survives the trip through a message", () => {
  for (const s of [{ id: "dQw4w9WgXcQ", title: "After LIKE", by: "IVE" }, { id: "a-b_c1D2e3F", title: "A · B", by: "C" }, { id: "dQw4w9WgXcQ", title: "No artist", by: "" }])
    assert.deepEqual(songOf(songText(s)), { ...s, played: true });
  const w = { id: "dQw4w9WgXcQ", title: "A film", by: "X", watch: true }, ids = ["01234567-89ab-4def-8123-456789abcdef", "11234567-89ab-4def-8123-456789abcdef"];
  assert.deepEqual(songOf(songText(w)), { ...w, played: true });
  assert.deepEqual(songOf(songText({ title: "Clips", by: "", watch: true, ids })), { id: ids[0], ids, title: "Clips", by: "", watch: true, played: true });
  for (const t of ["🎬 x", "🎬 x\nhttps://evil.example/1", "🎬 x\nhttps://youtu.be/dQw4w9WgXcQ\nhttps://evil.example"]) assert.equal(songOf(t), null);
  assert.equal(songOf(songText({ id: "dQw4w9WgXcQ", title: "two\nlines", by: "x" })).title, "two lines");
});
test("only YouTube links are songs", () => {
  for (const u of ["https://youtu.be/dQw4w9WgXcQ?si=x", "https://www.youtube.com/watch?app=desktop&v=dQw4w9WgXcQ&t=3", "https://m.youtube.com/watch?v=dQw4w9WgXcQ", "https://music.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtube.com/shorts/dQw4w9WgXcQ"])
    assert.equal(youtubeId(u), "dQw4w9WgXcQ", u);
  assert.equal(songOf("https://youtu.be/dQw4w9WgXcQ").id, "dQw4w9WgXcQ");
  assert.equal(songOf("https://youtu.be/dQw4w9WgXcQ").played, undefined); // a pasted link stays in the chat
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
test("a blocked song is replaced by another upload of the same song, never a different one", () => {
  const list = [
    { id: "topic", title: "Call Me Maybe", by: "Carly Rae Jepsen", secs: 194 },
    { id: "vevo", title: "Carly Rae Jepsen - Call Me Maybe", by: "CarlyRaeJepsenVEVO", secs: 200 },
    { id: "kidz", title: "KIDZ BOP Kids - Call Me Maybe (Official Music Video)", by: "KIDZBOPMusicVEVO", secs: 195 },
    { id: "short", title: "Carly Rae Jepsen - Call Me Maybe (Lyrics)", by: "The Lyrical Nook", secs: 25 },
    { id: "other", title: "Carly Rae Jepsen - Run Away With Me", by: "Musixa", secs: 194 },
    { id: "lyrics", title: "Carly Rae Jepsen - Call Me Maybe (Lyrics)", by: "Unique Vibes", secs: 210 },
    { id: "quote", title: "Carly Rae Jepsen \"Call Me Maybe\" (Official Audio)", by: "604Records", secs: 195 },
  ], pick = (id, ...blocked) => otherVersion(list.find((x) => x.id === id), list, new Set([id, ...blocked]))?.id;
  assert.equal(pick("topic"), "vevo");
  assert.equal(pick("topic", "vevo"), "lyrics");
  assert.equal(pick("vevo"), "topic");
  assert.equal(pick("quote", "vevo", "topic"), "lyrics");
  assert.equal(pick("other"), undefined);
  assert.equal(pick("topic", "vevo", "lyrics", "quote"), undefined);
  const ko = [{ id: "a", title: "IVE 아이브 'After LIKE' MV", by: "STARSHIP", secs: 181 }, { id: "b", title: "IVE LOVE DIVE", by: "IVE", secs: 181 }];
  assert.equal(otherVersion(ko[0], ko, new Set(["a"])), null);
});
