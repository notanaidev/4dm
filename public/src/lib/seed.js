// Sample people and conversations for demo mode. Every sample record has `sample: true`, and the
// UI labels them, so nobody mistakes them for real accounts or real sent messages.
import { MIN, HOUR } from "./time.js";

export const SAMPLE_USERS = [
  { id: "s-maya", name: "Maya Okafor", username: "mayaokafor", emoji: "🌻", hue: 32, bio: "film photos + too much coffee" },
  { id: "s-theo", name: "Theo Lindqvist", username: "theo_l", emoji: "🛹", hue: 200, bio: "skate park after 4" },
  { id: "s-priya", name: "Priya Raman", username: "priya_r", emoji: "🎧", hue: 280, bio: "making beats at 2am" },
  { id: "s-jonah", name: "Jonah Brooks", username: "jonahb", emoji: "🏀", hue: 12, bio: "" },
  { id: "s-sofia", name: "Sofia Marín", username: "sofiamarin", emoji: "🌊", hue: 186, bio: "surf > school" },
  { id: "s-kenji", name: "Kenji Arai", username: "kenji_a", emoji: "🍜", hue: 350, bio: "ramen reviewer (self-appointed)" },
  { id: "s-ava", name: "Ava Chen", username: "avachen", emoji: "🎨", hue: 312, bio: "paint on everything" },
  { id: "s-leo", name: "Leo Duarte", username: "leoduarte", emoji: "⚽", hue: 140, bio: "" },
  { id: "s-nia", name: "Nia Walker", username: "niawalker", emoji: "📚", hue: 50, bio: "library goblin" },
].map((u) => ({ ...u, sample: true }));

let n = 0;
const id = (p) => `${p}-seed-${++n}`;

/** A fresh demo world for a new account, with times relative to `now`. */
export function seedWorld(me, now = Date.now()) {
  n = 0;
  const t = (mins) => now - mins * MIN;
  const msg = (from, kind, mins, extra = {}) => ({ id: id("m"), from, kind, createdAt: t(mins), sample: true, ...extra });

  const convos = {
    "s-maya": [
      msg("s-maya", "text", 190, { text: "did you finish the photo assignment??", viewedAt: t(185) }),
      msg(me, "text", 184, { text: "barely 😅 the light was gone by 5", status: "seen" }),
      msg("s-maya", "text", 182, { text: "golden hour waits for no one", viewedAt: t(180) }),
      msg("s-maya", "photo", 6, { art: "dusk", caption: "caught it today", seconds: 5 }),
    ],
    "s-theo": [
      msg(me, "video", 95, { art: "city", status: "opened" }),
      msg("s-theo", "text", 40, { text: "no way you landed that" }),
      msg("s-theo", "text", 39, { text: "park tomorrow?" }),
    ],
    "s-priya": [
      msg("s-priya", "text", 60 * 26, { text: "sent you the new track, tell me honestly", viewedAt: t(60 * 25) }),
      msg(me, "text", 60 * 25, { text: "the drop at 1:10 is unreal", status: "seen" }),
      msg("s-priya", "text", 60 * 3, { text: "ok I fixed the bass, one more listen?", viewedAt: t(60 * 2) }),
      msg(me, "text", 60 * 2, { text: "on it after dinner", status: "delivered" }),
    ],
  };

  const story = (userId, mins, item) => ({ id: id("st"), userId, createdAt: t(mins), sample: true, ...item });
  const stories = [
    story("s-maya", 55, { kind: "art", art: "dusk", caption: "rooftop again" }),
    story("s-maya", 20, { kind: "text", text: "who's up for the 8pm show?", bg: 32 }),
    story("s-theo", 60 * 22 + 40, { kind: "art", art: "city", caption: "night session" }),
    story("s-priya", 60 * 7, { kind: "text", text: "new track drops friday 🎧", bg: 280 }),
    story("s-priya", 60 * 5, { kind: "art", art: "lanterns" }),
    story("s-sofia", 60 * 3, { kind: "art", art: "tide", caption: "glass this morning" }),
    story("s-jonah", 60 * 25, { kind: "text", text: "this one already expired", bg: 12 }), // shows expiry clean-up
  ];

  return {
    users: Object.fromEntries(SAMPLE_USERS.map((u) => [u.id, u])),
    friends: { "s-maya": t(60 * 24 * 40), "s-theo": t(60 * 24 * 12), "s-priya": t(60 * 24 * 90), "s-jonah": t(60 * 24 * 3) },
    requests: { incoming: { "s-sofia": t(30), "s-kenji": t(60 * 5) }, outgoing: {} },
    blocked: {},
    convos,
    stories,
    seen: { [stories[3].id]: t(60 * 4) },
  };
}
