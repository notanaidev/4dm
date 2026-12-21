import { test } from "node:test";
import assert from "node:assert/strict";
import { newDeviceKey, wrap, unwrap, newChatKey, seal, open } from "../public/src/lib/e2ee.js";

const where = { cid: "c1", id: "m1", author: "u1", kv: 1 };

test("a message opens with its chat key and the same chat, id and author", async () => {
  const key = newChatKey();
  const box = await seal(key, "pizza at 7? 🍕", where);
  assert.equal(await open(key, box, where), "pizza at 7? 🍕");
});

test("a moved, re-attributed or altered message is refused", async () => {
  const key = newChatKey();
  const box = await seal(key, "hi", where);
  await assert.rejects(open(key, box, { ...where, author: "u2" }));
  await assert.rejects(open(key, box, { ...where, cid: "c2" }));
  const ct = box.ct.slice(0, -2) + (box.ct.endsWith("AA") ? "BA" : "AA");
  await assert.rejects(open(key, { ...box, ct }, where));
  await assert.rejects(open(newChatKey(), box, where));
});

test("a chat key locked for one device opens only on that device", async () => {
  const me = await newDeviceKey(), them = await newDeviceKey(), other = await newDeviceKey();
  const key = newChatKey();
  const copy = { ...(await wrap(key, me.priv, them.pub, "c1", 1, "dev-them")), by_key: me.pub };
  assert.deepEqual(await unwrap(copy, them.priv, "c1", 1, "dev-them"), key);
  await assert.rejects(unwrap(copy, other.priv, "c1", 1, "dev-them"));
  await assert.rejects(unwrap(copy, them.priv, "c1", 2, "dev-them")); // another key version
  await assert.rejects(unwrap(copy, them.priv, "c1", 1, "dev-other")); // another device's copy
});
