// The demo backend. Everything lives in this browser: account data in localStorage, media in
// IndexedDB (lib/media.js). To go live, these actions are the seam: each one becomes a call to
// the real service (see README, "Going live"). Screens only use `store.*` and `useStore`.
import { useState, useEffect } from "./vendor/preact-htm.js";
import { seedWorld } from "./lib/seed.js";
import { liveItems, pruneMessages, STORY_TTL } from "./lib/rules.js";
import { deleteMedia, forgetURL } from "./lib/media.js";

const KEY = "4dm:v1";
const ACCOUNTS = `${KEY}:accounts`, SESSION = `${KEY}:session`, acctKey = (id) => `${KEY}:acct:${id}`;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

const read = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
let state = null; // the signed-in demo account's data, or null
let saveError = null;
const listeners = new Set();

function save() {
  if (!state) return;
  try { localStorage.setItem(acctKey(state.me.id), JSON.stringify(state)); saveError = null; }
  catch (e) { saveError = e; } // usually storage full; screens show it through store.saveError()
}
// Copy-on-write: listeners compare by reference, so every change makes a new top-level object.
function update(fn) {
  const next = structuredClone(state);
  fn(next);
  state = next;
  save();
  listeners.forEach((l) => l(state));
}

/** Re-render when the store changes. `pick` narrows what the component reads. */
export function useStore(pick = (s) => s) {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((x) => x + 1);
    listeners.add(l);
    return () => listeners.delete(l);
  }, []);
  return pick(state);
}

const DEFAULT_SETTINGS = {
  readReceipts: true,
  messageMe: "friends", // friends | everyone
  storyAudience: "friends", // friends | me
  discoverable: true,
  deleteChats: "24h", // 24h | view | never
  snapSeconds: 5,
};

const mediaIn = (s) => [
  ...Object.values(s.convos).flat().map((m) => m.mediaId),
  ...s.stories.map((i) => i.mediaId),
].filter(Boolean);

function dropMedia(ids) { ids.forEach((id) => { forgetURL(id); deleteMedia(id); }); }

export const store = {
  get: () => state,
  saveError: () => saveError,
  accounts: () => read(ACCOUNTS, []),

  /** Restore the last demo account used in this browser. */
  restore() {
    const id = read(SESSION, null);
    const data = id && read(acctKey(id), null);
    state = data ? { ...data, settings: { ...DEFAULT_SETTINGS, ...data.settings } } : null;
    if (state) store.tidy();
    return state;
  },

  createAccount({ name, username, emoji, hue }) {
    const me = { id: uid(), name: name.trim(), username, emoji, hue, bio: "", createdAt: Date.now() };
    state = { me, settings: { ...DEFAULT_SETTINGS }, onboarded: false, tips: {}, ...seedWorld(me.id) };
    save();
    if (saveError) { state = null; throw new Error("This browser won't let 4dm save data (private mode or storage full)."); }
    localStorage.setItem(ACCOUNTS, JSON.stringify([...store.accounts(), { id: me.id, name: me.name, username, emoji, hue }]));
    localStorage.setItem(SESSION, JSON.stringify(me.id));
    store.tidy();
    listeners.forEach((l) => l(state));
  },
  signIn(id) {
    localStorage.setItem(SESSION, JSON.stringify(id));
    store.restore();
    listeners.forEach((l) => l(state));
  },
  signOut() {
    localStorage.removeItem(SESSION);
    state = null;
    listeners.forEach((l) => l(state));
  },
  deleteAccount() {
    const id = state.me.id;
    dropMedia(mediaIn(state));
    localStorage.removeItem(acctKey(id));
    localStorage.setItem(ACCOUNTS, JSON.stringify(store.accounts().filter((a) => a.id !== id)));
    store.signOut();
  },

  updateProfile(patch) {
    update((s) => { Object.assign(s.me, patch); });
    localStorage.setItem(ACCOUNTS, JSON.stringify(store.accounts().map((a) => a.id === state.me.id
      ? { id: a.id, name: state.me.name, username: state.me.username, emoji: state.me.emoji, hue: state.me.hue } : a)));
  },
  updateSettings: (patch) => update((s) => { Object.assign(s.settings, patch); }),
  setFlag: (key, value = true) => update((s) => { s[key] = value; }),
  dismissTip: (key) => update((s) => { s.tips[key] = true; }),

  /** Expired stories and old chats go. Runs on load and every minute. */
  tidy(now = Date.now()) {
    if (!state) return;
    const before = mediaIn(state);
    update((s) => {
      s.stories = s.stories.filter((i) => i.createdAt + STORY_TTL > now);
      for (const f of Object.keys(s.convos)) s.convos[f] = pruneMessages(s.convos[f], s.settings.deleteChats === "view" ? "never" : s.settings.deleteChats, s.me.id, now);
    });
    const after = new Set(mediaIn(state));
    dropMedia(before.filter((id) => !after.has(id)));
  },

  // ---- Chats ----
  /** Opening a chat marks their text messages viewed. */
  viewChat: (fid) => update((s) => { (s.convos[fid] || []).forEach((m) => { if (m.from !== s.me.id && m.kind === "text" && !m.viewedAt) m.viewedAt = Date.now(); }); }),
  /** With "delete after viewing", viewed messages go when you leave the chat. */
  leaveChat(fid) {
    if (state?.settings.deleteChats !== "view" || !state.convos[fid]) return;
    const before = mediaIn(state);
    update((s) => { s.convos[fid] = pruneMessages(s.convos[fid], "view", s.me.id); });
    const after = new Set(mediaIn(state));
    dropMedia(before.filter((id) => !after.has(id)));
  },
  sendText(fid, text) {
    update((s) => { (s.convos[fid] ||= []).push({ id: uid(), from: s.me.id, kind: "text", text, createdAt: Date.now(), status: "local" }); });
  },
  /** Photo/video to friends and/or your story. Kept on this device only (status "local"). */
  sendMedia({ to = [], story = false, kind, mediaId, caption = "", seconds }) {
    update((s) => {
      const now = Date.now();
      for (const fid of to) (s.convos[fid] ||= []).push({ id: uid(), from: s.me.id, kind, mediaId, caption, seconds, createdAt: now, status: "local" });
      if (story) s.stories.push({ id: uid(), userId: s.me.id, kind, mediaId, caption, createdAt: now });
    });
  },
  /** View-once: a received snap is opened, then its media is gone. */
  openSnap(fid, mid) {
    const m = state.convos[fid]?.find((x) => x.id === mid);
    update((s) => { const x = s.convos[fid].find((y) => y.id === mid); x.openedAt = x.viewedAt = Date.now(); delete x.mediaId; delete x.art; });
    if (m?.mediaId) dropMedia([m.mediaId]);
  },
  toggleSave: (fid, mid) => update((s) => { const m = s.convos[fid].find((x) => x.id === mid); m.saved = !m.saved; }),
  deleteMessage(fid, mid) {
    const m = state.convos[fid]?.find((x) => x.id === mid);
    update((s) => { s.convos[fid] = s.convos[fid].filter((x) => x.id !== mid); });
    if (m?.mediaId && !state.stories.some((i) => i.mediaId === m.mediaId)) dropMedia([m.mediaId]);
  },

  // ---- Stories ----
  markSeen: (itemId) => update((s) => { s.seen[itemId] ||= Date.now(); }),
  deleteStoryItem(itemId) {
    const it = state.stories.find((i) => i.id === itemId);
    update((s) => { s.stories = s.stories.filter((i) => i.id !== itemId); });
    if (it?.mediaId && !Object.values(state.convos).flat().some((m) => m.mediaId === it.mediaId)) dropMedia([it.mediaId]);
  },

  // ---- Friends ----
  sendRequest: (id) => update((s) => { s.requests.outgoing[id] = Date.now(); }),
  cancelRequest: (id) => update((s) => { delete s.requests.outgoing[id]; }),
  acceptRequest: (id) => update((s) => { delete s.requests.incoming[id]; s.friends[id] = Date.now(); }),
  declineRequest: (id) => update((s) => { delete s.requests.incoming[id]; }),
  removeFriend: (id) => update((s) => { delete s.friends[id]; }),
  block: (id) => update((s) => {
    s.blocked[id] = Date.now();
    delete s.friends[id]; delete s.requests.incoming[id]; delete s.requests.outgoing[id];
  }),
  unblock: (id) => update((s) => { delete s.blocked[id]; }),
};

// ---- Read helpers used across screens ----
export const userById = (s, id) => (id === s.me.id ? s.me : s.users[id]);
export const isFriend = (s, id) => !!s.friends[id];
export const friendList = (s) => Object.keys(s.friends).filter((id) => s.users[id] && !s.blocked[id]).map((id) => s.users[id]);
/** Stories you can see: yours, plus your friends'. */
export function storiesByUser(s, now = Date.now()) {
  const map = new Map();
  for (const it of liveItems(s.stories, now)) {
    if (it.userId !== s.me.id && (!s.friends[it.userId] || s.blocked[it.userId])) continue;
    if (!map.has(it.userId)) map.set(it.userId, []);
    map.get(it.userId).push(it);
  }
  return map;
}
export const unreadCount = (s, fid) => (s.convos[fid] || []).filter((m) => m.from !== s.me.id && (m.kind === "text" ? !m.viewedAt : !m.openedAt)).length;
export const requestCount = (s) => Object.keys(s.requests.incoming).filter((id) => !s.blocked[id]).length;
