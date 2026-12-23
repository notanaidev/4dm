// 4dm's data layer. Accounts, chats and live updates come from Supabase (4leaf's project, dm_* tables);
// attachments go straight from the browser to Cloudinary through the dm-media function.
// Screens read state with useStore() and change things only through `store.*`.
import { useState, useEffect } from "./vendor/preact-htm.js";
import { signal } from "./ui/kit.js";
import { play } from "./ui/sound.js";
import { mentions, CLOUD } from "./lib/format.js";
import { forgetChatKeys } from "./lib/e2ee.js";
import { setupDevice, useSavedKeys, reveal, revealLast, seal, scheduleFill, onKeyCopy, onKeyVersion, onDevice, refreshChat } from "./secure.js";

export const SUPABASE_URL = "https://vnserqkirzpuxnnqmouc.supabase.co";
// A publishable key is meant to be public; row level security in the database is what protects data.
export const SUPABASE_KEY = "sb_publishable_kkCG90DbyPug8iFlqDapfA_gbv92MMR";
// Inside 4leaf (4leaf.pages.dev/dm/) 4dm shares 4leaf's sign-in: same site, same session. On its own it keeps its own.
export const IN_LEAF = location.hostname === "4leaf.pages.dev";
export const sb = window.supabase?.createClient(SUPABASE_URL, SUPABASE_KEY, IN_LEAF ? {} : { auth: { storageKey: "4dm-auth" } }) || null;
/** 4dm's own address: https://4leaf.pages.dev/dm/ (or wherever it's served from). */
export const HERE = new URL(".", location.href).href;

const PROFILE = "id,username,display_name,avatar_url,bio,banned_at";
const MSG = "id,conversation_id,author_id,kind,body,ct,iv,kv,media_path,media_kind,media_w,media_h,reply_to,created_at,edited_at";
const PAGE = 50;

const blank = () => ({
  user: null, // the signed-in account
  me: null, // their 4leaf profile
  settings: { dm_from: "friends", discoverable: true, show_online: true, call_from: "everyone", add_from: "friends" },
  users: {}, // id -> profile
  rel: {}, // other person's id -> { id: friendship row id, state: "friend" | "incoming" | "outgoing", at }
  blocked: {}, // ids you blocked (4leaf's block list)
  convos: {}, // id -> conversation with members[], unread and last_* fields (topic chats have topic_id)
  topics: {}, // id -> topic (name, icon, owner_id, invite_code) with members[]
  tmembers: {}, // topic member row id -> { topic_id, user_id, role_id }, to read live removals and roles
  troles: {}, // role id -> { topic_id, name, color, manage }
  members: {}, // member row id -> { conversation_id, user_id }, to read live removals
  msgs: {}, // conversation id -> { list, more, loading, error }
  reactions: {}, // "message|user|emoji" -> reaction row
  typing: {}, // conversation id -> { user id: expires at }
  calls: {}, // conversation id -> the call going on there (dm_calls row)
  music: {}, // conversation id -> the song people are listening to together there (dm_music row)
  here: {}, // ids of people with 4leaf DMs open right now (who chose to show it)
  reads: {}, // conversation id -> { user id: when they last read it }
  previews: {}, // link -> { title, description, site, image } | null, or "loading"
  statuses: {}, // user id -> { emoji, label, expires_at }: how they feel right now
  devices: {}, kver: {}, device: null, encryptionError: null, // encryption: see secure.js
  extras: {}, // user id -> 4leaf DMs profile extras { banner_path, accent, links, activity_kind, activity_text }
  pinged: {}, // ids of chats where an unread message mentions you
  notes: {}, // user id -> your private note about them ("" for none), once loaded
});
export const S = { status: "loading", error: null, live: "connecting", online: navigator.onLine, openCid: null, ...blank() };
export const recovery = signal(false); // opened a password reset link

// Other modules (calls, notifications) hook in here instead of store importing them.
export const hooks = { reset: new Set(), ready: new Set(), call: new Set(), music: new Set(), signOut: new Set() };

const listeners = new Set();
let queued = false;
/** Re-render on the next frame; many live updates in a row become one render. */
export function notify() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; listeners.forEach((l) => l()); titleBadge(); });
}
export function useStore() {
  const [, force] = useState(0);
  useEffect(() => { const l = () => force((x) => x + 1); listeners.add(l); return () => listeners.delete(l); }, []);
  return S;
}

/** Plain-language error text for screens. */
export function errText(e) {
  const m = e?.message || String(e || "");
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return "Can't reach 4leaf. Check your connection and try again.";
  if (/row-level security|permission denied/i.test(m)) return "You can't do that here.";
  if (/JWT|not authenticated|Auth session missing/i.test(m)) return "Your sign-in ran out. Sign in again.";
  return m || "Something went wrong. Try again.";
}

// ---------- Starting up and signing in ----------
let loadSeq = 0, channel = null;
let bootFailed = false;
// supabase-js didn't load: often an out-of-date service worker (it keeps the rules it was installed with). Fetch
// the newest worker, give it a moment to take over, then reload. `once`: only the first time this session.
async function reloadWithNewestWorker(once) {
  try { if (once) { if (sessionStorage.getItem("4dm:reloaded")) return false; sessionStorage.setItem("4dm:reloaded", "1"); } } catch { return false; }
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => null);
  if (reg) {
    await reg.update().catch(() => {});
    await new Promise((done) => { navigator.serviceWorker.addEventListener("controllerchange", done, { once: true }); setTimeout(done, 4000); });
  }
  location.reload();
  return true;
}
export async function boot() {
  try { await start(); }
  catch (e) { bootFailed = true; S.status = "error"; S.error = errText(e); notify(); }
}
async function start() {
  if (!sb) {
    if (await reloadWithNewestWorker(true)) return; // once a session, by itself
    S.status = "error"; S.error = "4leaf DMs couldn't load. Check your connection and try again."; return notify();
  }
  addEventListener("online", () => { S.online = true; notify(); });
  addEventListener("offline", () => { S.online = false; notify(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.openCid) markRead(S.openCid, true); });
  sb.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") recovery.set(true);
    // Supabase calls this inside its own lock: start loading afterwards.
    if ((session?.user?.id || null) !== (S.user?.id || null)) setTimeout(() => load(session?.user || null), 0);
  });
  const { data, error } = await sb.auth.getSession();
  if (error) throw error;
  if (loadSeq === 0) await load(data.session?.user || null);
}

async function load(user) {
  const seq = ++loadSeq;
  if (channel) { sb.removeChannel(channel); channel = null; }
  leaveOnline();
  Object.values(typingChans).forEach((c) => sb.removeChannel(c));
  for (const k of Object.keys(typingChans)) delete typingChans[k];
  hooks.reset.forEach((f) => f());
  Object.assign(S, blank(), { user, error: null, live: "connecting" });
  if (!user) { S.status = "signedOut"; forgetSnapshot(); return notify(); }
  S.status = "loading";
  // Instant start: the chat list as this device last saw it, while the server is asked for the latest.
  await useSavedKeys();
  if (seq !== loadSeq) return; // a newer start-up took over
  const snap = readSnapshot(user.id);
  if (snap) {
    Object.assign(S, snap);
    await Promise.all(Object.values(S.convos).map(revealLast));
    if (seq !== loadSeq) return;
    S.status = "ready";
  }
  notify();
  try {
    // Everything at once; the profile decides what happens next.
    const rest = Promise.all([loadSettings(), loadRel(), loadBlocks(), loadInbox(), loadCalls(), loadMusic(), needExtras([user.id]),
      // A device-key problem shouldn't keep you out of 4dm (Safety is where you'd fix it): sending just says why.
      setupDevice().catch((e) => { S.encryptionError = e.message; })]);
    rest.catch(() => {}); // awaited below, unless there's no profile yet
    const { data: me, error } = await sb.from("profiles").select(PROFILE).eq("id", user.id).maybeSingle();
    if (error) throw error;
    if (seq !== loadSeq) return;
    if (!me) { S.status = "needsProfile"; return notify(); }
    S.me = me; S.users[me.id] = me;
    await rest;
    if (seq !== loadSeq) return;
    await Promise.all(Object.values(S.convos).map(revealLast)); // the chat list's encrypted last messages
    S.status = "ready"; S.error = null;
    subscribe();
    joinOnline();
    sweep();
    hooks.ready.forEach((f) => f());
    saveSnapshot();
  } catch (e) {
    if (seq !== loadSeq) return;
    if (snap && S.status === "ready") { // keep showing the saved chat list, and try again
      S.live = "down";
      setTimeout(() => { if (seq === loadSeq) load(S.user); }, 8000);
    } else { S.status = "error"; S.error = errText(e); }
  }
  notify();
}

// ---------- The saved chat list (instant start) ----------
// Names, pictures, chats and unread counts, so 4dm can show your chats before the server answers. Message previews
// are kept encrypted, the way the server sends them: they're opened with this device's own keys (see useSavedKeys).
const SNAP = "4dm:snapshot";
const SNAPPED = ["me", "settings", "users", "rel", "blocked", "convos", "topics", "tmembers", "troles", "members", "reads", "statuses", "extras"];
function saveSnapshot() {
  if (S.status !== "ready" || !S.user) return;
  const convos = Object.fromEntries(Object.entries(S.convos).map(([id, c]) => {
    const { last_body, last_locked, ...rest } = c;
    return [id, c.last_ct ? rest : { ...rest, last_body }]; // only text that was never encrypted is kept as text
  }));
  try { localStorage.setItem(SNAP, JSON.stringify({ v: 1, uid: S.user.id, ...Object.fromEntries(SNAPPED.map((k) => [k, S[k]])), convos })); } catch {}
  // The newest messages of chats you opened, as the server sends them: encrypted text stays encrypted.
  const msgs = {};
  for (const [cid, box] of Object.entries(S.msgs)) {
    msgs[cid] = box.list.filter((m) => !m.pending).slice(-40).map((m) => {
      const { locked, fresh, localURL, progress, error, pending, _file, _uploaded, ...row } = m;
      return m.ct ? { ...row, body: null } : row;
    });
  }
  try { localStorage.setItem(SNAP + ":msgs", JSON.stringify({ uid: S.user.id, msgs })); } catch {}
}
let savedMsgs = {};
function readSnapshot(uid) {
  try {
    const m = JSON.parse(localStorage.getItem(SNAP + ":msgs") || "null");
    savedMsgs = m?.uid === uid ? m.msgs || {} : {};
  } catch { savedMsgs = {}; }
  try {
    const { v, uid: who, ...snap } = JSON.parse(localStorage.getItem(SNAP) || "null") || {};
    return v === 1 && who === uid ? snap : null;
  } catch { return null; }
}
function forgetSnapshot() { savedMsgs = {}; try { localStorage.removeItem(SNAP); localStorage.removeItem(SNAP + ":msgs"); } catch {} }
addEventListener("pagehide", saveSnapshot);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") saveSnapshot(); });
export const retry = async () => {
  if (!sb) { await reloadWithNewestWorker(false); return; }
  S.status = "loading"; S.error = null; notify();
  try {
    if (bootFailed) {
      bootFailed = false;
      const { data, error } = await sb.auth.getSession();
      if (error) throw error;
      await load(data.session?.user || null);
    } else await load(S.user);
  } catch (e) { bootFailed = true; S.status = "error"; S.error = errText(e); notify(); }
};

export const auth = {
  signIn: (email, password) => sb.auth.signInWithPassword({ email, password }),
  // The confirmation email links back here if 4dm.pages.dev is on the project's redirect list (see README).
  signUp: (email, password) => sb.auth.signUp({ email, password, options: { emailRedirectTo: HERE } }),
  reset: (email) => sb.auth.resetPasswordForEmail(email, { redirectTo: HERE }),
  setPassword: (password) => sb.auth.updateUser({ password }),
  /** scope "global" signs out every device on the account, not just this one. */
  signOut: async (scope = "local") => {
    for (const f of hooks.signOut) await Promise.resolve(f()).catch(() => {});
    await forgetChatKeys().catch(() => {}); // the copies kept for notifications
    return sb.auth.signOut({ scope });
  },
};

// ---------- Profiles and people ----------
const asking = new Set();
async function needUsers(ids, fresh = false) {
  const missing = [...new Set(ids)].filter((id) => id && (fresh || !S.users[id]) && !asking.has(id));
  if (!missing.length) return;
  missing.forEach((id) => asking.add(id));
  try {
    for (let i = 0; i < missing.length; i += 100) {
      const ids = missing.slice(i, i + 100);
      const [{ data }] = await Promise.all([sb.from("profiles").select(PROFILE).in("id", ids), needExtras(ids)]);
      (data || []).forEach((p) => { S.users[p.id] = p; });
    }
  } finally { missing.forEach((id) => asking.delete(id)); notify(); }
}

/** First visit with an account that has no 4leaf profile yet: pick a username. */
export async function createProfile({ username, display_name }) {
  const { error } = await sb.from("profiles").insert({ id: S.user.id, username, display_name: display_name || null });
  if (error) throw new Error(error.code === "23505" ? `@${username} is taken. Try another.` : errText(error));
  await load(S.user);
}
/** Name and bio are shared with 4leaf, so a change shows up there too. */
export async function updateProfile(patch) {
  const { data, error } = await sb.from("profiles").update(patch).eq("id", S.me.id).select(PROFILE).single();
  if (error) throw new Error(errText(error));
  S.me = S.users[data.id] = data; notify();
}

async function loadSettings() {
  const { data, error } = await sb.from("dm_settings").select("dm_from,discoverable,show_online,call_from,add_from").eq("user_id", S.user.id).maybeSingle();
  if (error) throw error;
  if (data) S.settings = data;
}
export async function saveSettings(patch) {
  const before = S.settings;
  S.settings = { ...before, ...patch }; notify();
  const { error } = await sb.from("dm_settings").upsert({ user_id: S.user.id, ...S.settings });
  if (error) { S.settings = before; notify(); throw new Error(errText(error)); }
  // Realtime checks who may show as online when the channel is joined, so join again.
  if ("show_online" in patch && patch.show_online !== before.show_online) { leaveOnline(); joinOnline(); }
}

/** Can you still send in this DM? (They may take messages from friends only, or one of you blocked the other.) */
export async function canPost(cid) {
  const { data, error } = await sb.rpc("dm_can_post", { cid });
  return error ? true : !!data; // on a network error, let sending try and report its own error
}

// ---------- Friends and blocks ----------
async function loadRel() {
  const { data, error } = await sb.from("dm_friendships").select("id,requester,addressee,created_at,accepted_at");
  if (error) throw error;
  const me = S.user.id, rel = {};
  for (const f of data) {
    const other = f.requester === me ? f.addressee : f.requester;
    rel[other] = { id: f.id, at: f.accepted_at || f.created_at, state: f.accepted_at ? "friend" : f.requester === me ? "outgoing" : "incoming" };
  }
  S.rel = rel;
  await needUsers(Object.keys(rel));
}
async function loadBlocks() {
  const { data, error } = await sb.from("blocks").select("blocked_id").eq("blocker_id", S.user.id);
  if (error) throw error;
  S.blocked = Object.fromEntries(data.map((b) => [b.blocked_id, true]));
  await needUsers(Object.keys(S.blocked));
}
export async function rpc(name, args) {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw new Error(errText(error));
  return data;
}
export const friends = {
  async addByName(username) { const r = await rpc("dm_request_username", { uname: username }); await loadRel(); notify(); return r; },
  async add(id) { const r = await rpc("dm_request", { other: id }); await loadRel(); notify(); return r; },
  async accept(id) { await rpc("dm_accept", { other: id }); await loadRel(); notify(); },
  /** Decline, cancel or unfriend: all remove the friendship row. */
  async remove(id) {
    const row = S.rel[id];
    if (!row) return;
    delete S.rel[id]; notify();
    const { error } = await sb.from("dm_friendships").delete().eq("id", row.id);
    if (error) { S.rel[id] = row; notify(); throw new Error(errText(error)); }
  },
  async block(id) {
    const { error } = await sb.from("blocks").insert({ blocker_id: S.user.id, blocked_id: id });
    if (error && error.code !== "23505") throw new Error(errText(error));
    S.blocked[id] = true;
    if (S.rel[id]) await friends.remove(id).catch(() => {});
    notify();
  },
  async unblock(id) {
    const { error } = await sb.from("blocks").delete().eq("blocker_id", S.user.id).eq("blocked_id", id);
    if (error) throw new Error(errText(error));
    delete S.blocked[id]; notify();
  },
  async search(q) {
    const found = await rpc("dm_search", { q });
    found.forEach((u) => { S.users[u.id] ||= u; });
    return found;
  },
};

// ---------- Conversations ----------
async function loadInbox() {
  // shortcut: loads every member row of every chat you're in; fine for small topics, page it if topics get big.
  const [inbox, mem, topics, tmem, st, roles] = await Promise.all([
    sb.rpc("dm_inbox"),
    sb.from("dm_members").select("id,conversation_id,user_id,joined_at,last_read_at").order("joined_at"),
    sb.from("dm_topics").select("id,name,icon,owner_id,invite_code,created_at"),
    sb.from("dm_topic_members").select("id,topic_id,user_id,joined_at,role_id").order("joined_at"),
    sb.from("dm_status").select("user_id,emoji,label,expires_at").gt("expires_at", new Date().toISOString()),
    sb.from("dm_topic_roles").select("id,topic_id,name,color,manage,created_at").order("created_at"),
  ]);
  for (const r of [inbox, mem, topics, tmem, st, roles]) if (r.error) throw r.error;
  S.statuses = Object.fromEntries(st.data.map((r) => [r.user_id, r]));
  S.topics = Object.fromEntries(topics.data.map((t) => [t.id, { ...t, members: [], joined: null }]));
  S.tmembers = {};
  S.troles = Object.fromEntries(roles.data.map((r) => [r.id, r]));
  for (const m of tmem.data) {
    const t = S.topics[m.topic_id];
    if (!t) continue;
    S.tmembers[m.id] = m; t.members.push(m.user_id);
    if (m.user_id === S.user.id) t.joined = m.joined_at;
  }
  const convos = {};
  for (const c of inbox.data) convos[c.id] = { ...c, members: [] };
  S.members = {}; S.reads = {};
  for (const m of mem.data) {
    S.members[m.id] = m;
    (S.reads[m.conversation_id] ||= {})[m.user_id] = m.last_read_at;
    convos[m.conversation_id]?.members.push(m.user_id);
  }
  await Promise.all(Object.values(convos).map(revealLast));
  S.convos = convos;
  await needUsers(mem.data.map((m) => m.user_id).concat(inbox.data.map((c) => c.last_author), tmem.data.map((m) => m.user_id)), true);
}
/** DMs and group chats, newest first. Topic chats live under their topic. */
export const convoList = () => Object.values(S.convos).filter((c) => !c.topic_id).sort((a, b) => b.last_message_at.localeCompare(a.last_message_at));
/** Your topics in the order you joined them. */
export const topicList = () => Object.values(S.topics).sort((a, b) => (a.joined || "").localeCompare(b.joined || ""));
/** A topic's chats: #general first, then A to Z. */
export const topicChats = (tid) => Object.values(S.convos).filter((c) => c.topic_id === tid)
  .sort((a, b) => (b.name === "general") - (a.name === "general") || a.name.localeCompare(b.name));
/** A topic's roles, in the order they were made. */
export const topicRoles = (tid) => Object.values(S.troles).filter((r) => r.topic_id === tid).sort((a, b) => a.created_at.localeCompare(b.created_at));
/** The role someone has in a topic, or null. */
export const roleOf = (tid, uid) => S.troles[Object.values(S.tmembers).find((m) => m.topic_id === tid && m.user_id === uid)?.role_id] || null;
/** Can someone manage a topic: its owner, or a role that says so. The server decides; this only shows the right buttons. */
export const manages = (t, uid = S.user.id) => t.owner_id === uid || !!roleOf(t.id, uid)?.manage;
export const topicUnread = (tid) => topicChats(tid).reduce((n, c) => n + (c.unread || 0), 0);
export const homeUnread = () => convoList().reduce((n, c) => n + (c.unread || 0), 0);
export const unreadTotal = () => Object.values(S.convos).reduce((n, c) => n + (c.unread || 0), 0);
/** Is there an unread message in this chat that mentions you? (Ones that came while DMs was closed: only the last message is known.) */
export const pingedIn = (c) => c.unread > 0 && (!!S.pinged[c.id] || (c.last_author !== S.user.id && !S.blocked[c.last_author] && mentions(c.last_body, c, S.users, S.user.id)));
/** The other person in a DM. */
export const dmOther = (c) => c?.kind === "dm" ? c.members.find((id) => id !== S.user.id) : null;

async function ensureConvo(cid) {
  if (!S.convos[cid]) await loadInbox();
  notify();
  return cid;
}
export const chats = {
  async openDM(userId) { return ensureConvo(await rpc("dm_open_dm", { other: userId })); },
  async createGroup(ids, name) { return ensureConvo(await rpc("dm_create_group", { people: ids, gname: name || null })); },
  async addMembers(cid, ids) { await rpc("dm_add_members", { cid, people: ids }); await loadInbox(); notify(); },
  async rename(cid, name) { await rpc("dm_rename", { cid, gname: name }); S.convos[cid].name = name.trim() || null; notify(); },
  async kick(cid, uid) { await rpc("dm_kick", { cid, who: uid }); await loadInbox(); notify(); },
  async leave(cid) { await rpc("dm_leave", { cid }); dropConvo(cid); },
};

const reload = async () => { await loadInbox(); notify(); };
export const topics = {
  async create(name, icon) { const tid = await rpc("dm_create_topic", { tname: name.trim(), ticon: icon || null }); await reload(); return tid; },
  async edit(tid, name, icon) { await rpc("dm_edit_topic", { tid, tname: name.trim(), ticon: icon || null }); Object.assign(S.topics[tid], { name: name.trim(), icon: icon || null }); notify(); },
  async add(tid, ids) { await rpc("dm_topic_add", { tid, people: ids }); await reload(); },
  async invite(tid) { const code = await rpc("dm_topic_invite", { tid }); S.topics[tid].invite_code = code; notify(); return code; },
  async resetInvite(tid) { const code = await rpc("dm_topic_reset_invite", { tid }); S.topics[tid].invite_code = code; notify(); return code; },
  async preview(code) { return (await rpc("dm_topic_preview", { code }))?.[0] || null; },
  async join(code) { const tid = await rpc("dm_join_topic", { code }); await reload(); return tid; },
  async leave(tid) { await rpc("dm_leave_topic", { tid }); dropTopic(tid); },
  async kick(tid, uid) { await rpc("dm_topic_kick", { tid, who: uid }); await reload(); },
  async saveRole(tid, r) { await rpc("dm_role_save", { tid, rid: r.id || null, rname: r.name.trim(), rcolor: r.color, rmanage: !!r.manage }); await reload(); },
  async deleteRole(tid, rid) { await rpc("dm_role_delete", { tid, rid }); await reload(); },
  async giveRole(tid, who, rid) { await rpc("dm_role_give", { tid, who, rid }); await reload(); },
  async createChat(tid, name) { const cid = await rpc("dm_create_channel", { tid, cname: name }); await reload(); return cid; },
  async renameChat(cid, name) { await rpc("dm_rename_channel", { cid, cname: name }); await reload(); },
  async deleteChat(cid) { await rpc("dm_delete_channel", { cid }); dropConvo(cid); },
};
export const inviteLink = (code) => `${HERE}#/join/${code}`;
function dropTopic(tid) {
  for (const c of topicChats(tid)) dropConvo(c.id);
  delete S.topics[tid];
  for (const [id, m] of Object.entries(S.tmembers)) if (m.topic_id === tid) delete S.tmembers[id];
  notify();
}
function dropConvo(cid) {
  delete S.convos[cid]; delete S.msgs[cid]; leaveTyping(cid);
  for (const [id, m] of Object.entries(S.members)) if (m.conversation_id === cid) delete S.members[id];
  notify();
}

let readTimers = {};
/** `fresh`: a message just arrived in the open chat, so the server's read mark must move too. */
export function markRead(cid, fresh = false) {
  const c = S.convos[cid];
  if (!c || document.visibilityState !== "visible") return;
  const had = c.unread;
  c.unread = 0; delete S.pinged[cid]; notify();
  if (!had && !fresh) return;
  clearTimeout(readTimers[cid]);
  readTimers[cid] = setTimeout(() => { delete readTimers[cid]; sb.rpc("dm_mark_read", { cid }); }, 400);
}

// ---------- Messages ----------
const byTime = (a, b) => (a.pending ? 1 : 0) - (b.pending ? 1 : 0) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
function put(cid, rows) {
  const box = S.msgs[cid];
  if (!box) return;
  const map = new Map(box.list.map((m) => [m.id, m]));
  for (const r of rows) { const old = map.get(r.id); map.set(r.id, old?.localURL ? { ...r, localURL: old.localURL } : r); }
  box.list = [...map.values()].sort(byTime);
}

export function openChat(cid) {
  S.openCid = cid;
  if (!S.msgs[cid] && savedMsgs[cid]?.length) { // show what this device last saw (kept encrypted), then refresh
    S.msgs[cid] = { list: savedMsgs[cid].map((m) => ({ ...m })), more: true, loading: false, error: null };
    Promise.all(S.msgs[cid].list.map(reveal)).then(notify);
  }
  loadMessages(cid);
  joinTyping(cid);
  markRead(cid);
}
export function closeChat(cid) {
  if (S.openCid === cid) S.openCid = null;
  leaveTyping(cid);
}

export async function loadMessages(cid, older = false) {
  const box = (S.msgs[cid] ||= { list: [], more: true, loading: false, error: null });
  if (box.loading || (older && !box.more)) return;
  box.loading = true; box.error = null; notify();
  try {
    let q = sb.from("dm_messages").select(MSG).eq("conversation_id", cid)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(PAGE);
    const oldest = box.list.find((m) => !m.pending);
    if (older && oldest) q = q.or(`created_at.lt.${oldest.created_at},and(created_at.eq.${oldest.created_at},id.lt.${oldest.id})`);
    const { data, error } = await q;
    if (error) throw error;
    const rows = data || [];
    await Promise.all(rows.map(reveal));
    put(cid, rows);
    box.more = rows.length === PAGE;
    await Promise.allSettled([loadReactions(rows.map((m) => m.id)), needUsers(rows.map((m) => m.author_id))]);
  } catch (e) { box.error = errText(e); }
  finally { box.loading = false; notify(); }
}
async function loadReactions(ids) {
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await sb.from("dm_reactions").select("id,message_id,user_id,emoji").in("message_id", ids.slice(i, i + 100));
    (data || []).forEach(addReaction);
  }
}
const rkey = (r) => `${r.message_id}|${r.user_id}|${r.emoji}`;
function addReaction(r) { S.reactions[rkey(r)] = r; }
/** [{ emoji, count, mine, users }] for a message, in first-reacted order. */
export function reactionsFor(mid) {
  const out = new Map();
  for (const r of Object.values(S.reactions)) {
    if (r.message_id !== mid) continue;
    const e = out.get(r.emoji) || { emoji: r.emoji, count: 0, mine: false, users: [] };
    e.count++; e.users.push(r.user_id); e.mine ||= r.user_id === S.user.id;
    out.set(r.emoji, e);
  }
  return [...out.values()];
}
export async function toggleReaction(mid, emoji) {
  const key = `${mid}|${S.user.id}|${emoji}`, had = S.reactions[key];
  if (had) {
    delete S.reactions[key]; notify();
    const { error } = await sb.from("dm_reactions").delete().eq("message_id", mid).eq("user_id", S.user.id).eq("emoji", emoji);
    if (error) { S.reactions[key] = had; notify(); throw new Error(errText(error)); }
  } else {
    S.reactions[key] = { id: null, message_id: mid, user_id: S.user.id, emoji }; notify();
    const { data, error } = await sb.from("dm_reactions").insert({ message_id: mid, emoji }).select("id,message_id,user_id,emoji").single();
    if (error && error.code !== "23505") { delete S.reactions[key]; notify(); throw new Error(errText(error)); }
    if (data) addReaction(data);
  }
}

const uuid = () => crypto.randomUUID();
const kindOf = (f) => (f.type.startsWith("video/") ? "video" : f.type.startsWith("audio/") ? "audio" : "image");
/** Sends text and/or files. Each file becomes its own message; the text rides on the first.
 *  Resolves to the messages once they're sent (or have failed: then they still have `pending`). */
export function send(cid, { text = "", files = [], replyTo = null }) {
  const body = text.trim() || null;
  const now = Date.now();
  const items = files.length ? files.map((f, i) => ({ file: f, body: i === 0 ? body : null })) : body ? [{ file: null, body }] : [];
  const sent = items.map((it, i) => {
    const local = {
      id: uuid(), conversation_id: cid, author_id: S.user.id, kind: "text", body: it.body,
      reply_to: i === 0 ? replyTo : null, created_at: new Date(now + i).toISOString(), pending: "sending",
      media_kind: it.file ? kindOf(it.file) : null,
      localURL: it.file ? URL.createObjectURL(it.file) : null, progress: 0, _file: it.file, fresh: true,
    };
    S.msgs[cid].list.push(local);
    if (i === 0) play("send");
    return deliver(cid, local).then(() => local);
  });
  notify();
  return Promise.all(sent);
}
export function retrySend(cid, id) {
  const m = S.msgs[cid]?.list.find((x) => x.id === id);
  if (m?.pending !== "failed") return;
  m.pending = "sending"; m.error = null; notify();
  deliver(cid, m);
}
export function discard(cid, id) {
  const box = S.msgs[cid], m = box?.list.find((x) => x.id === id);
  if (!m) return;
  if (m.localURL) URL.revokeObjectURL(m.localURL);
  // Its file may have uploaded before sending failed: remove it, or it stays stored with nothing using it.
  if (m._uploaded) media({ action: "cancel", path: m._uploaded.path, kind: m._uploaded.kind }).catch(() => {});
  box.list = box.list.filter((x) => x !== m); notify();
}
async function deliver(cid, m) {
  let uploaded = null;
  try {
    if (m._file) {
      uploaded = m._uploaded || await uploadFile(m._file, (p) => { m.progress = p; notify(); });
      m._uploaded = uploaded;
    }
    const row = { id: m.id, conversation_id: cid, author_id: S.user.id, reply_to: m.reply_to };
    if (uploaded) Object.assign(row, { media_path: uploaded.path, media_kind: uploaded.kind, media_w: uploaded.w, media_h: uploaded.h });
    const data = await withFreshKey(cid, async () => {
      if (m.body) Object.assign(row, await seal(cid, m.id, m.body)); // only the encrypted text leaves this device
      const res = await sb.from("dm_messages").insert(row).select(MSG).single();
      // Already saved by an earlier try whose answer got lost (same id): that's a sent message, not a failure.
      if (res.error?.code === "23505") return sb.from("dm_messages").select(MSG).eq("id", m.id).eq("author_id", S.user.id).single();
      return res;
    });
    Object.assign(m, data, { body: m.body, pending: undefined, _file: undefined, _uploaded: undefined, progress: undefined });
    put(cid, [m]);
    const c = S.convos[cid];
    if (c && data.created_at >= c.last_message_at) Object.assign(c, lastFields(m), { last_message_at: data.created_at });
    scheduleFill(); // any device in this chat still missing the key gets it from this one
  } catch (e) {
    m.pending = "failed"; m.error = errText(e);
  }
  notify();
}

// The database refuses encrypted text under an out-of-date chat key ("key_conflict": someone left or a device was
// removed since this device last looked). Refresh, which makes a new key, and try once more.
async function withFreshKey(cid, attempt) {
  let { data, error } = await attempt();
  if (error && /key_conflict/.test(error.message)) {
    await refreshChat(cid);
    ({ data, error } = await attempt());
  }
  if (error) throw error;
  return data;
}

async function media(body) {
  const { data, error } = await sb.functions.invoke("dm-media", { body });
  if (error) {
    const detail = await error.context?.json?.().catch(() => null);
    throw new Error(detail?.error || errText(error));
  }
  return data;
}
async function uploadFile(file, onProgress) {
  const kind = kindOf(file);
  const signed = await media({ action: "sign", kind, type: file.type, size: file.size });
  const res = await new Promise((resolve, reject) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(signed.fields)) fd.append(k, v);
    fd.append("file", file);
    const x = new XMLHttpRequest();
    x.open("POST", signed.url);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => {
      let j = null; try { j = JSON.parse(x.responseText); } catch {}
      if (x.status < 300 && j?.public_id) resolve(j);
      else reject(new Error(j?.error?.message ? `Upload failed: ${j.error.message}` : `Upload failed (${x.status}).`));
    };
    x.onerror = () => reject(new Error("Upload failed. Check your connection."));
    x.send(fd);
  });
  return { path: signed.path, kind, w: res.width || null, h: res.height || null };
}
/** Cleans up files from deleted messages (run now and then; it's cheap). */
function sweep() { media({ action: "sweep" }).catch(() => {}); }

export async function editMessage(cid, id, body) {
  const m = S.msgs[cid]?.list.find((x) => x.id === id);
  if (!m || !body.trim() || body.trim() === m.body) return;
  const before = { body: m.body, edited_at: m.edited_at };
  Object.assign(m, { body: body.trim(), edited_at: new Date().toISOString() }); notify();
  let data, error;
  try {
    data = await withFreshKey(cid, async () => sb.from("dm_messages").update({ body: null, ...(await seal(cid, id, body.trim())) }).eq("id", id).select(MSG).single());
  } catch (e) { error = e; }
  if (error) { Object.assign(m, before); notify(); throw new Error(errText(error)); }
  put(cid, [{ ...data, body: body.trim() }]); notify();
}
export async function deleteMessage(cid, id) {
  const box = S.msgs[cid], m = box?.list.find((x) => x.id === id);
  if (!m) return;
  box.list = box.list.filter((x) => x !== m); notify();
  const { error } = await sb.from("dm_messages").delete().eq("id", id);
  if (error) { put(cid, [m]); notify(); throw new Error(errText(error)); }
  if (m.media_path) sweep();
}

// ---------- Typing ----------
const typingChans = {};
let lastTyping = 0;
async function joinTyping(cid) {
  if (typingChans[cid]) return;
  await sb.realtime.setAuth();
  typingChans[cid] = sb.channel(`dm:${cid}`, { config: { private: true, broadcast: { self: false } } })
    .on("broadcast", { event: "typing" }, ({ payload }) => {
      if (!payload?.uid || payload.uid === S.user?.id) return;
      (S.typing[cid] ||= {})[payload.uid] = Date.now() + 6000;
      needUsers([payload.uid]); notify();
      setTimeout(notify, 6100);
    })
    .subscribe();
}
function leaveTyping(cid) {
  if (typingChans[cid]) { sb.removeChannel(typingChans[cid]); delete typingChans[cid]; }
  delete S.typing[cid];
}
export function sendTyping(cid) {
  if (Date.now() - lastTyping < 3000) return;
  lastTyping = Date.now();
  typingChans[cid]?.send({ type: "broadcast", event: "typing", payload: { uid: S.user.id } });
}
export const typingIn = (cid) => Object.entries(S.typing[cid] || {}).filter(([, t]) => t > Date.now()).map(([id]) => id);

/** A 4leaf video for its card in a chat: { user_id, title, storage_path }, or null once it's gone. */
const videos = {};
export const leafVideo = (id) => (videos[id] ||= sb.from("videos").select("user_id,title,storage_path,sound_id").eq("id", id).is("deleted_at", null).is("hidden_at", null).maybeSingle().then(async ({ data, error }) => {
  if (error) { delete videos[id]; throw error; }
  if (data) await needUsers([data.user_id]);
  return data;
}));
/** 4leaf's videos to pick from, newest first, without the people you blocked. */
export async function leafVideos() {
  const { data, error } = await sb.from("videos").select("id,user_id,title,storage_path").is("deleted_at", null).is("hidden_at", null).order("created_at", { ascending: false }).limit(200);
  if (error) throw error;
  await needUsers(data.map((v) => v.user_id));
  return data.filter((v) => !S.blocked[v.user_id]);
}
const CLIP = `${CLOUD}/video/upload/c_limit,w_1280,h_1280,q_auto,vc_h264/`; // the same copy 4leaf plays
/** Where a 4leaf video plays from. One with a borrowed sound gets that sound laid over it, as on 4leaf (videoURL there). */
export async function clipURL(v) {
  const path = v.storage_path.replace(/\.[^.]+$/, ".mp4");
  const { data } = v.sound_id ? await sb.from("videos").select("storage_path").eq("id", v.sound_id).maybeSingle() : {};
  return CLIP + (data ? `ac_none/l_audio:${data.storage_path.replace(/\.[^.]+$/, "").replace("/", ":")}/fl_layer_apply/` : "") + path;
}

// ---------- Live updates ----------
function subscribe() {
  let wasDown = false;
  channel = sb.channel(`4dm:${S.user.id}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "dm_messages" }, onMessage)
    .on("postgres_changes", { event: "*", schema: "public", table: "dm_reactions" }, onReaction)
    .on("postgres_changes", { event: "*", schema: "public", table: "dm_members" }, onMember)
    .on("postgres_changes", { event: "*", schema: "public", table: "dm_conversations" }, onConvo)
    .on("postgres_changes", { event: "*", schema: "public", table: "dm_friendships" }, () => loadRel().then(notify, () => {}))
    .on("postgres_changes", { event: "*", schema: "public", table: "dm_calls" }, onCall)
    .on("postgres_changes", { event: "*", schema: "public", table: "dm_music" }, ({ new: n }) => { if (n?.conversation_id) { S.music[n.conversation_id] = n; hooks.music.forEach((f) => f(n.conversation_id)); notify(); } })
    .on("postgres_changes", { event: "*", schema: "public", table: "dm_topics" }, onTopic)
    .on("postgres_changes", { event: "*", schema: "public", table: "dm_topic_members" }, onTopicMember)
    .on("postgres_changes", { event: "*", schema: "public", table: "dm_topic_roles" }, ({ eventType, new: n, old: o }) => { if (eventType === "DELETE") delete S.troles[o.id]; else S.troles[n.id] = n; notify(); })
    .on("postgres_changes", { event: "*", schema: "public", table: "dm_profiles" }, ({ new: n }) => { if (n?.user_id && S.users[n.user_id]) { S.extras[n.user_id] = n; notify(); } })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "dm_keys" }, onKeyCopy)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "dm_key_versions" }, onKeyVersion)
    .on("postgres_changes", { event: "*", schema: "public", table: "dm_devices" }, onDevice)
    .on("postgres_changes", { event: "*", schema: "public", table: "dm_status" }, ({ new: n }) => { if (n?.user_id) { S.statuses[n.user_id] = n; notify(); } })
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        S.live = "live";
        if (wasDown) resync();
        wasDown = false;
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        S.live = "down"; wasDown = true;
      }
      notify();
    });
}
/** Back after a dropped connection: anything could have changed, so reload what's on screen. */
async function resync() {
  try {
    await Promise.all([loadInbox(), loadRel(), loadCalls(), loadMusic()]);
    Object.keys(S.music).forEach((cid) => hooks.music.forEach((f) => f(cid)));
    for (const cid of Object.keys(S.msgs)) {
      const pending = S.msgs[cid].list.filter((m) => m.pending);
      delete S.msgs[cid];
      if (cid === S.openCid) { await loadMessages(cid); S.msgs[cid].list.push(...pending); }
    }
  } catch {}
  notify();
}

async function onMessage({ eventType, new: n, old: o }) {
  if (n?.ct) await reveal(n);
  if (eventType === "DELETE") {
    for (const [cid, box] of Object.entries(S.msgs)) {
      const len = box.list.length;
      box.list = box.list.filter((m) => m.id !== o.id);
      if (box.list.length !== len) {
        const c = S.convos[cid], last = box.list.filter((m) => !m.pending).at(-1);
        if (c && last) Object.assign(c, lastFields(last));
      }
    }
    return notify();
  }
  const c = S.convos[n.conversation_id];
  if (!c) { loadInbox().then(notify, () => {}); return; }
  if (eventType === "INSERT") {
    if (n.created_at >= (c.last_message_at || "")) Object.assign(c, lastFields(n), { last_message_at: n.created_at });
    if (n.author_id !== S.user.id && n.kind === "text") {
      if (n.conversation_id === S.openCid && document.visibilityState === "visible") markRead(n.conversation_id, true);
      else {
        if (!c.unread) delete S.pinged[c.id]; // read on another device since
        c.unread = (c.unread || 0) + 1; play("receive");
        if (!S.blocked[n.author_id] && mentions(n.body, c, S.users, S.user.id)) S.pinged[c.id] = true;
      }
      if (S.typing[c.id]) delete S.typing[c.id][n.author_id];
    }
    // A system line ("added @maya") means the member list changed.
    if (n.kind === "system") loadInbox().then(notify, () => {});
    needUsers([n.author_id]);
    n.fresh = true; // arrived live: animates in
  }
  put(n.conversation_id, [n]);
  notify();
}
// ---------- Songs people are listening to together (the playing itself is in music.js) ----------
async function loadMusic() {
  try { // whatever goes wrong here, chats still open
    const { data, error } = await sb.from("dm_music").select("*").eq("active", true);
    if (!error) S.music = Object.fromEntries(data.map((m) => [m.conversation_id, m]));
  } catch {}
}
/** One message's text, for a message that isn't loaded. */
export async function messageBody(id) {
  const { data } = await sb.from("dm_messages").select(MSG).eq("id", id).maybeSingle();
  return data && (await reveal(data)).body;
}
// ---------- Calls going on in your chats (the calling itself is in call.js) ----------
async function loadCalls() {
  const { data, error } = await sb.rpc("dm_active_calls");
  if (error) throw error;
  S.calls = {};
  (data || []).forEach((k) => { S.calls[k.conversation_id] = k; });
}
function onCall({ new: n }) {
  if (!n?.id) return;
  if (n.ended_at) { if (S.calls[n.conversation_id]?.id === n.id) delete S.calls[n.conversation_id]; }
  else S.calls[n.conversation_id] = n;
  needUsers([n.started_by]);
  hooks.call.forEach((f) => f(n));
  notify();
}

const lastFields = (m) => ({ last_body: m.body, last_author: m.author_id, last_kind: m.kind, last_media: m.media_kind,
  last_id: m.id, last_ct: m.ct || null, last_iv: m.iv || null, last_kv: m.kv || null, last_locked: m.locked });

function onReaction({ eventType, new: n, old: o }) {
  if (eventType === "DELETE") {
    for (const [k, r] of Object.entries(S.reactions)) if (r.id === o.id) delete S.reactions[k];
  } else addReaction(n);
  notify();
}
function onMember({ eventType, new: n, old: o }) {
  if (eventType === "DELETE") {
    const m = S.members[o.id];
    if (!m) return;
    delete S.members[o.id];
    if (m.user_id === S.user.id) {
      const c = S.convos[m.conversation_id];
      if (!c?.topic_id) removedFrom.set(c || null); // leaving a topic says so once, in onTopicMember
      dropConvo(m.conversation_id); return;
    }
    const c = S.convos[m.conversation_id];
    if (c) c.members = c.members.filter((id) => id !== m.user_id);
  } else if (eventType === "UPDATE") {
    // Someone read the chat: moves "Seen".
    (S.reads[n.conversation_id] ||= {})[n.user_id] = n.last_read_at;
  } else if (eventType === "INSERT") {
    if (n.user_id === S.user.id || !S.convos[n.conversation_id]) { loadInbox().then(notify, () => {}); return; }
    S.members[n.id] = n;
    const c = S.convos[n.conversation_id];
    if (!c.members.includes(n.user_id)) c.members.push(n.user_id);
    needUsers([n.user_id]);
    scheduleFill(); // give the new member's devices the chat's keys
  }
  notify();
}
function onConvo({ eventType, new: n, old: o }) {
  if (eventType === "DELETE") { if (S.convos[o.id]) dropConvo(o.id); return; }
  const c = S.convos[n.id];
  if (c) Object.assign(c, { name: n.name, owner_id: n.owner_id });
  notify();
}
function onTopic({ eventType, new: n, old: o }) {
  if (eventType === "DELETE") { if (S.topics[o.id]) dropTopic(o.id); return; }
  const t = S.topics[n.id];
  if (t) Object.assign(t, { name: n.name, icon: n.icon, owner_id: n.owner_id, invite_code: n.invite_code });
  notify();
}
function onTopicMember({ eventType, new: n, old: o }) {
  if (eventType === "DELETE") {
    const m = S.tmembers[o.id];
    if (!m) return; // delete events reach everyone; only rows we know about matter
    delete S.tmembers[o.id];
    const t = S.topics[m.topic_id];
    if (m.user_id === S.user.id) { if (t) { removedFromTopic.set(t.name); dropTopic(t.id); } return; }
    if (t) t.members = t.members.filter((id) => id !== m.user_id);
  } else if (eventType === "INSERT") {
    if (n.user_id === S.user.id || !S.topics[n.topic_id]) { loadInbox().then(notify, () => {}); return; }
    S.tmembers[n.id] = n;
    const t = S.topics[n.topic_id];
    if (!t.members.includes(n.user_id)) t.members.push(n.user_id);
    needUsers([n.user_id]);
  } else if (S.tmembers[n.id]) S.tmembers[n.id] = n; // given another role
  notify();
}
export const removedFromTopic = signal(undefined); // name of a topic you left or were removed from

/** In a DM: has the other person read up to your latest message? */
export function seenLast(c) {
  const other = dmOther(c), list = S.msgs[c.id]?.list || [];
  const last = list.findLast((m) => !m.pending && m.kind === "text");
  if (!other || !last || last.author_id !== S.user.id) return null;
  const at = S.reads[c.id]?.[other];
  return at && at >= last.created_at ? last.id : null;
}

export const removedFrom = signal(undefined); // a group you were removed from, for a notice

/** Leave 4dm: deletes your chats, groups, friends and settings here. Your 4leaf account stays. */
export async function clearMyData() {
  await rpc("dm_clear_me");
  sweep();
  await load(S.user);
}

// ---------- Who's online ----------
// shortcut: one presence channel for everyone in 4leaf DMs; fine for a few hundred people online, split per friend group past that.
let onlineChan = null;
async function joinOnline() {
  if (!S.user) return;
  await sb.realtime.setAuth();
  const me = S.user.id, ch = (onlineChan = sb.channel("4dm-online", { config: { private: true, presence: { key: me } } }));
  ch.on("presence", { event: "sync" }, () => {
    if (ch !== onlineChan) return;
    S.here = Object.fromEntries(Object.keys(ch.presenceState()).map((id) => [id, true]));
    notify();
  }).subscribe((st) => { if (st === "SUBSCRIBED" && S.settings.show_online) ch.track({}); });
}
function leaveOnline() {
  if (onlineChan) sb.removeChannel(onlineChan);
  onlineChan = null; S.here = {};
}
export const isOnline = (id) => !!id && id !== S.user?.id && !!S.here[id] && !S.blocked[id];

// ---------- Statuses ----------
/** How someone feels right now, or null once it has run out. */
export function statusOf(id) {
  const st = id && S.statuses[id];
  return st && Date.parse(st.expires_at) > Date.now() && !S.blocked[id] ? st : null;
}
export async function setStatus(emoji, label, hours) {
  const row = { user_id: S.user.id, emoji, label: label.trim(), expires_at: new Date(Date.now() + hours * 3600e3).toISOString(), updated_at: new Date().toISOString() };
  const { data, error } = await sb.from("dm_status").upsert(row).select("user_id,emoji,label,expires_at").single();
  if (error) throw error;
  S.statuses[S.user.id] = data; notify();
}
export async function clearStatus() {
  if (!S.statuses[S.user.id]) return;
  const { error } = await sb.from("dm_status").update({ expires_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("user_id", S.user.id);
  if (error) throw error;
  delete S.statuses[S.user.id]; notify();
}

// ---------- Profile extras and private notes ----------
const EXTRAS = "user_id,banner_path,accent,links,activity_kind,activity_text";
async function needExtras(ids) {
  const { data } = await sb.from("dm_profiles").select(EXTRAS).in("user_id", ids);
  (data || []).forEach((x) => { S.extras[x.user_id] = x; });
}
/** Save some of your profile extras (banner, accent, links, activity). */
export async function saveExtras(patch) {
  const now = S.extras[S.user.id] || {};
  const row = { user_id: S.user.id, banner_path: null, accent: null, links: [], activity_kind: null, activity_text: null, ...now, ...patch, updated_at: new Date().toISOString() };
  const { data, error } = await sb.from("dm_profiles").upsert(row).select(EXTRAS).single();
  if (error) throw new Error(errText(error));
  S.extras[S.user.id] = data; notify();
}
/** Upload a picture and make it your banner. */
export async function setBanner(file) {
  if (!/^image\/(gif|png|jpeg|webp)$/.test(file.type)) throw new Error("Banners must be GIF, PNG, JPG or WebP pictures.");
  const up = await uploadFile(file, () => {});
  try { await saveExtras({ banner_path: up.path }); }
  catch (e) { media({ action: "cancel", path: up.path, kind: "image" }).catch(() => {}); throw e; }
}
export async function loadNote(id) {
  if (id in S.notes) return;
  S.notes[id] = "";
  const { data } = await sb.from("dm_notes").select("body").eq("about_id", id).maybeSingle();
  S.notes[id] = data?.body || ""; notify();
}
/** Your private note about someone; an empty note is deleted. */
export async function saveNote(id, body) {
  body = body.trim().slice(0, 500);
  const { error } = body
    ? await sb.from("dm_notes").upsert({ owner_id: S.user.id, about_id: id, body, updated_at: new Date().toISOString() })
    : await sb.from("dm_notes").delete().eq("about_id", id);
  if (error) throw new Error(errText(error));
  S.notes[id] = body; notify();
}

// ---------- Link previews ----------
/** The preview for a link, fetched once through the dm-preview function (which keeps it a week). */
export function previewFor(url) {
  if (url in S.previews) return S.previews[url] === "loading" ? null : S.previews[url];
  S.previews[url] = "loading";
  sb.functions.invoke("dm-preview", { body: { url } })
    .then(({ data, error }) => { S.previews[url] = error ? null : data?.preview || null; notify(); });
  return null;
}

function titleBadge() {
  const n = S.status === "ready" ? unreadTotal() : 0;
  document.title = (n ? `(${n}) ` : "") + "4leaf DMs";
}
