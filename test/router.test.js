import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../public/src/router.js";

test("routes decode parameters and query values", () => {
  assert.deepEqual(parse("#/chat/a%20b?call=123"), {
    name: "chat", param: "a b", query: { call: "123" },
  });
});

test("malformed percent encoding does not throw", () => {
  assert.deepEqual(parse("#/chat/%E0%A4"), {
    name: "chat", param: "%E0%A4", query: {},
  });
});

test("the home route has no chat parameter", () => {
  assert.equal(parse("#/").name, "");
  assert.equal(parse("#/").param, undefined);
});
