// node --test   (no dependencies)
import test from "node:test";
import assert from "node:assert/strict";
import { liveItems, ringState, pruneMessages, usernameProblem, statusText, STORY_TTL } from "../public/src/lib/rules.js";
import { ago, left, HOUR, DAY, MIN } from "../public/src/lib/time.js";
import { seedWorld, SAMPLE_USERS } from "../public/src/lib/seed.js";

const now = Date.UTC(2026, 11, 17, 12);

test("stories expire after 24 hours", () => {
  const items = [{ id: "a", createdAt: now - 25 * HOUR }, { id: "b", createdAt: now - 2 * HOUR }, { id: "c", createdAt: now - 23 * HOUR }];
  assert.deepEqual(liveItems(items, now).map((i) => i.id), ["c", "b"]);
});

test("story ring shows time left on the newest item and whether anything is unseen", () => {
  const items = [{ id: "a", createdAt: now - 18 * HOUR }, { id: "b", createdAt: now - 6 * HOUR }];
  const r = ringState(items, { a: 1 }, now);
  assert.equal(r.left, 0.75);
  assert.equal(r.unseen, true);
  assert.equal(ringState(items, { a: 1, b: 1 }, now).unseen, false);
  assert.equal(ringState([{ id: "x", createdAt: now - STORY_TTL }], {}, now), null);
});

test("chat clean-up keeps saved messages and unopened snaps", () => {
  const me = "me";
  const msgs = [
    { id: 1, from: "f", kind: "text", createdAt: now - 2 * DAY, viewedAt: now - DAY },
    { id: 2, from: "f", kind: "text", createdAt: now - 2 * DAY, saved: true },
    { id: 3, from: "f", kind: "photo", createdAt: now - 2 * DAY }, // never opened
    { id: 4, from: me, kind: "text", createdAt: now - 5 * MIN, status: "local" },
    { id: 5, from: "f", kind: "text", createdAt: now - 5 * MIN, viewedAt: now - MIN },
    { id: 6, from: me, kind: "text", createdAt: now - 5 * MIN, status: "seen" },
  ];
  assert.deepEqual(pruneMessages(msgs, "24h", me, now).map((m) => m.id), [2, 3, 4, 5, 6]);
  assert.deepEqual(pruneMessages(msgs, "view", me, now).map((m) => m.id), [2, 3, 4]);
  assert.equal(pruneMessages(msgs, "never", me, now).length, 6);
});

test("usernames", () => {
  assert.equal(usernameProblem("ab"), "At least 3 characters.");
  assert.equal(usernameProblem("Bad Name"), "Use lowercase letters, numbers and _ only.");
  assert.equal(usernameProblem("taken_one", ["taken_one"]), "That username is taken.");
  assert.equal(usernameProblem("good_name1"), null);
});

test("demo messages never claim to be delivered", () => {
  assert.equal(statusText({ status: "local" }), "Not sent · demo");
});

test("time labels", () => {
  assert.equal(ago(now - 30e3, now), "now");
  assert.equal(ago(now - 5 * MIN, now), "5m");
  assert.equal(ago(now - 3 * HOUR, now), "3h");
  assert.equal(left(now + 90 * MIN, now), "1h left");
  assert.equal(left(now + 10e3, now), "Expiring");
});

test("seed data is all marked as sample and has one already-expired story", () => {
  const w = seedWorld("me", now);
  assert.ok(SAMPLE_USERS.every((u) => u.sample));
  assert.ok(Object.values(w.convos).flat().every((m) => m.sample));
  assert.equal(w.stories.length - liveItems(w.stories, now).length, 1);
  assert.ok(Object.values(w.convos).flat().every((m) => m.status !== "local"));
});
