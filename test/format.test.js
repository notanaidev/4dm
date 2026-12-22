import { test } from "node:test";
import assert from "node:assert/strict";
import {
  convoTitle, lastLine, groupMessages, linkify, mediaURL, fitBox, typingText, initials, usernameProblem, stamp, richText, namesIn, mentions, atWord, suggest,
} from "../public/src/lib/format.js";
import { ago, dayLabel, MIN, HOUR, DAY } from "../public/src/lib/time.js";

const users = {
  me: { id: "me", username: "me" },
  maya: { id: "maya", username: "maya_o", display_name: "Maya" },
  theo: { id: "theo", username: "theo_l" },
  priya: { id: "priya", username: "priya", display_name: "Priya" },
  sam: { id: "sam", username: "sam" },
};

test("chat titles: DMs use the other person, groups their name or members", () => {
  assert.equal(convoTitle({ kind: "dm", members: ["me", "maya"] }, users, "me"), "Maya");
  assert.equal(convoTitle({ kind: "group", name: "Trio", members: ["me", "maya"] }, users, "me"), "Trio");
  assert.equal(convoTitle({ kind: "group", members: ["me", "maya", "theo"] }, users, "me"), "Maya and theo_l");
  assert.equal(convoTitle({ kind: "group", members: ["me", "maya", "theo", "priya", "sam"] }, users, "me"), "Maya, theo_l and 2 others");
  assert.equal(convoTitle({ kind: "group", members: ["me"] }, users, "me"), "Just you");
});

test("chat list line names the sender in groups and for your own messages", () => {
  const dm = { kind: "dm", members: ["me", "maya"] };
  assert.equal(lastLine({ ...dm, last_kind: "text", last_body: "hi", last_author: "maya" }, users, "me"), "hi");
  assert.equal(lastLine({ ...dm, last_kind: "text", last_body: "yo", last_author: "me" }, users, "me"), "You: yo");
  assert.equal(lastLine({ kind: "group", members: [], last_kind: "text", last_media: "video", last_author: "maya" }, users, "me"), "Maya: sent a video");
  assert.equal(lastLine({ kind: "group", members: ["a", "b"], last_kind: "system", last_body: "left the group", last_author: "theo" }, users, "me"), "theo_l left the group");
  assert.equal(lastLine(dm, users, "me"), "Say hi");
});

test("messages group by author within 7 minutes, split on day, reply and system lines", () => {
  const at = (min) => new Date(Date.UTC(2026, 11, 18, 12, 0) + min * MIN).toISOString();
  const list = [
    { id: 1, author_id: "a", created_at: at(0) },
    { id: 2, author_id: "a", created_at: at(3) },
    { id: 3, author_id: "a", created_at: at(11) }, // gap > 7 min
    { id: 4, author_id: "b", created_at: at(12) },
    { id: 5, author_id: "b", created_at: at(13), reply_to: 4 },
    { id: 6, author_id: "b", created_at: at(14), kind: "system" },
    { id: 7, author_id: "b", created_at: at(15) },
  ];
  assert.deepEqual(groupMessages(list).map((r) => r.head), [true, false, true, true, true, true, true]);
  assert.equal(groupMessages(list)[0].day, true);
  assert.equal(groupMessages(list)[1].day, false);
});

test("links become clickable parts; trailing punctuation stays text", () => {
  assert.deepEqual(linkify("see https://4leaf.pages.dev/x, ok"), [
    { text: "see " }, { text: "https://4leaf.pages.dev/x", href: "https://4leaf.pages.dev/x" }, { text: ", ok" }]);
  assert.deepEqual(linkify("javascript:alert(1)"), [{ text: "javascript:alert(1)" }]);
  assert.deepEqual(linkify("no links"), [{ text: "no links" }]);
});

test("attachment URLs and sizes", () => {
  assert.match(mediaURL("4dm/u/f", "video"), /\/video\/upload\/.*vc_h264\/4dm\/u\/f\.mp4$/);
  assert.match(mediaURL("4dm/u/f", "image", "thumb"), /\/image\/upload\/c_limit,w_640,h_640,f_auto,q_auto\/4dm\/u\/f$/);
  assert.deepEqual(fitBox(1600, 800), { w: 400, h: 200 });
  assert.deepEqual(fitBox(300, 1200), { w: 80, h: 320 });
  assert.deepEqual(fitBox(100, 50), { w: 100, h: 50 });
  assert.deepEqual(fitBox(null, null), { w: 400, h: 240 });
});

test("typing text, initials, usernames", () => {
  assert.equal(typingText([]), "");
  assert.equal(typingText(["Maya"]), "Maya is typing…");
  assert.equal(typingText(["Maya", "Theo"]), "Maya and Theo are typing…");
  assert.equal(typingText(["a", "b", "c", "d"]), "Several people are typing…");
  assert.equal(initials({ display_name: "Maya Okafor" }), "MO");
  assert.equal(initials({ username: "theo_l" }), "T");
  assert.equal(usernameProblem("ab"), "At least 3 characters.");
  assert.equal(usernameProblem("Abc"), "Use lowercase letters, numbers and _ only.");
  assert.equal(usernameProblem("maya_o"), null);
});

test("time labels", () => {
  const now = Date.UTC(2026, 11, 18, 15, 0);
  assert.equal(ago(now - 30e3, now), "now");
  assert.equal(ago(now - 5 * MIN, now), "5m");
  assert.equal(ago(now - 3 * HOUR, now), "3h");
  assert.equal(ago(now - 2 * DAY, now), "2d");
  assert.equal(dayLabel(now, now), "Today");
  assert.equal(dayLabel(now - DAY, now), "Yesterday");
  const clock = () => "9:41";
  assert.equal(stamp(new Date(now).toISOString(), now, clock), "Today at 9:41");
  assert.equal(stamp(new Date(now - DAY).toISOString(), now, clock), "Yesterday at 9:41");
});

test("@names: only people in the chat, whole names, never inside links or songs", () => {
  const c = { kind: "group", members: ["me", "maya", "theo"] }, names = namesIn(c, users);
  assert.deepEqual(richText("hey @Maya_O, @theo_l! @priya", names), [
    { text: "hey " }, { text: "@Maya_O", at: "maya" }, { text: ", " }, { text: "@theo_l", at: "theo" }, { text: "! @priya" }]);
  assert.deepEqual(richText("@maya_ox a@maya_o @constructor", names), [{ text: "@maya_ox a@maya_o @constructor" }]);
  assert.deepEqual(richText("https://x.com/@maya_o", names), [{ text: "https://x.com/@maya_o", href: "https://x.com/@maya_o" }]);
  const u = { ...users, kiro: { id: "kiro", username: "kiro" } }, g = { kind: "group", members: ["kiro", "maya"] }, dm = { ...g, kind: "dm" };
  assert.equal(mentions("yo @kiro", g, u, "kiro"), true);
  assert.equal(mentions("yo @maya_o", g, u, "kiro"), false);
  assert.equal(mentions("@everyone pizza", g, u, "kiro"), true);
  assert.equal(mentions("@everyone pizza", dm, u, "kiro"), false);
  assert.equal(mentions("🎵 Live @kiro\nhttps://youtu.be/F0B7HDiY-10", g, u, "kiro"), false);
  assert.equal(mentions(null, g, u, "kiro"), false);
});

test("typing @ suggests people by username or name", () => {
  assert.deepEqual(atWord("hi @ma", 6), { from: 3, q: "ma" });
  assert.deepEqual(atWord("@", 1), { from: 0, q: "" });
  assert.equal(atWord("me@ma", 5), null);
  assert.equal(atWord("@maya ", 6), null);
  const c = { kind: "group", members: ["me", "maya", "theo", "priya"] };
  assert.deepEqual(suggest("", c, users, "me").map((x) => x.name), ["maya_o", "priya", "theo_l", "everyone"]);
  assert.deepEqual(suggest("pri", c, users, "me").map((x) => x.id), ["priya"]);
  assert.deepEqual(suggest("ev", { ...c, kind: "dm" }, users, "me"), []);
});
