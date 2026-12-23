import { test } from "node:test";
import assert from "node:assert/strict";
import { videoOf, videoLink } from "../public/src/lib/video.js";

test("only a 4leaf video link on its own is a shared video", () => {
  const id = "0a1b2c3d-1111-4222-8333-0123456789ab";
  assert.equal(videoOf(videoLink(id)), id);
  for (const t of [null, "", "look " + videoLink(id), videoLink("../x"), videoLink(id) + "&x=1", `https://4leaf.pages.dev.evil.example/?short=${id}`]) assert.equal(videoOf(t), null, String(t));
});
