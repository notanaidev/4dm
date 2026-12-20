// Encrypted messaging, wired into 4dm: this device's key, chat keys, sealing and opening messages, and handing
// keys to members' new devices. The crypto itself is lib/e2ee.js; the database side is supabase/e2ee.sql.
import { S, sb, notify, errText } from "./store.js";
import * as E from "./lib/e2ee.js";
import { toast } from "./ui/kit.js";

let dev = null;            // this device: { id, priv, pub }
let raws = new Map();      // "cid:version" -> chat key bytes (kept in memory only)
let pending = new Map();   // "cid:version" -> Promise of a key being made
let fillTimer = null;

export const encryptionReady = () => !!dev;
// From here on the database refuses unencrypted text, so unencrypted text after this can't have come from 4dm.
export const ENCRYPTED_SINCE = "2026-12-20T19:14:00Z";
export const unencrypted = (m) => m.kind === "text" && m.body && !m.ct && !m.pending && m.created_at > ENCRYPTED_SINCE;
/** Link previews make 4leaf's server open the link, so it learns which links you get. Off unless you turn them on. */
export const previewsOn = () => { try { return localStorage.getItem("4dm:previews") === "1"; } catch { return false; } };
export function setPreviews(on) { try { localStorage.setItem("4dm:previews", on ? "1" : "0"); } catch {} notify(); }
const k = (cid, ver) => `${cid}:${ver}`;

/** Start-up, before the server answers: the chat keys this device already opened and checked (kept for notifications),
 *  so the chat list and open chats can show their text straight away. */
export async function useSavedKeys() {
  raws = new Map(); // a new sign-in starts from this device's own keys
  try { for (const [key, raw] of await E.loadChatKeys()) raws.set(key, raw); } catch {} // no IndexedDB: they come from the server
}
let devReady = null; // setupDevice() while it runs: sending waits for it
/** Sign-in: find or make this browser's device key, then open every chat key locked for it. */
export function setupDevice() {
  if (!devRunning) devRunning = devReady = setup().finally(() => { devRunning = null; }); // one at a time: two would make two devices
  return devRunning;
}
let devRunning = null;
/** Resolves once this device's encryption is set up (or has failed). */
export const deviceReady = () => (devReady || Promise.resolve()).catch(() => {});
async function setup() {
  dev = null; pending = new Map(); versions = new Map();
  S.devices = {}; S.kver = {}; S.device = null;
  let d = null;
  try { d = await E.loadDevice(S.user.id); } catch { return; } // no IndexedDB (rare private modes): no encryption here
  if (d) {
    // All at once: is this device still on the account, everyone's devices, and the key copies for this one.
    const [{ data, error }, , copies] = await Promise.all([
      sb.from("dm_devices").select("id,name,last_seen_at,removed_at").eq("id", d.id).maybeSingle(), loadDevices(), fetchKeys(d.id)]);
    if (error) throw new Error(errText(error)); // offline or signed out: keep the key, try again next time
    if (!data || data.removed_at) return removedHere(); // removed from your account (in Safety on another device)
    if (Date.now() - Date.parse(data.last_seen_at) > 864e5) sb.from("dm_devices").update({ last_seen_at: new Date().toISOString() }).eq("id", d.id).then(() => {});
    dev = d; S.device = { id: d.id };
    await useKeys(copies);
    await revealOpen();
    setTimeout(fill, 1500);
    return;
  }
  if (!d) {
    const key = await E.newDeviceKey();
    const { data, error } = await sb.from("dm_devices").insert({ public_key: key.pub, name: E.deviceName() }).select("id").single();
    if (error) throw new Error(errText(error));
    d = { id: data.id, ...key };
    await E.saveDevice(S.user.id, d);
  }
  dev = d; S.device = { id: d.id };
  await loadDevices(); // first: copies are checked against these
  await loadKeys();
  await revealOpen();
  setTimeout(fill, 1500);
}
// Chats opened from the saved list before the keys arrived: open what's now possible.
const revealOpen = () => Promise.all(Object.keys(S.msgs).map(revealChat));

let versions = new Map(); // "cid:version" -> { members } (who was in the chat when that key was made)
async function loadKeys() { await useKeys(await fetchKeys(dev.id)); }
const fetchKeys = (id) => Promise.all([
  sb.from("dm_keys").select("conversation_id,version,by_device,by_key,wrapped,iv,salt").eq("device_id", id),
  sb.from("dm_key_versions").select("conversation_id,version,members,devices,created_at"),
]);
// Copies are checked against the devices, so loadDevices() comes first.
async function useKeys([{ data: copies }, { data: vers }]) {
  for (const v of vers || []) onKeyVersion({ new: v });
  await Promise.all((copies || []).map(addCopy));
}
// A copy is only trusted if the device that locked it is a known device of someone in the chat (now, or when the
// key was made). Otherwise whoever runs the server could hand every device a key of its own choosing.
async function lockedByMember(c) {
  let d = deviceById(c.by_device);
  if (!d && c.by_device) {
    const { data } = await sb.from("dm_devices").select("id,user_id,public_key,name,created_at,last_seen_at,removed_at").eq("id", c.by_device).maybeSingle();
    if (data) { (S.devices[data.user_id] ||= []).push(data); d = data; }
  }
  const members = new Set([...(S.convos[c.conversation_id]?.members || []), ...(versions.get(k(c.conversation_id, c.version))?.members || [])]);
  return !!d && d.public_key === c.by_key && members.has(d.user_id);
}
async function addCopy(c) {
  if (raws.has(k(c.conversation_id, c.version))) return;
  try {
    if (!await lockedByMember(c)) throw new Error("not locked by a member's device");
    const raw = await E.unwrap(c, dev.priv, c.conversation_id, c.version, dev.id);
    raws.set(k(c.conversation_id, c.version), raw);
    E.keepChatKey(c.conversation_id, c.version, raw).catch(() => {}); // so notifications can show the text
    E.trustKey(c.by_key).catch(() => {});
  } catch (e) {
    console.warn("4dm: refused a chat key copy for this device:", e.message, c.conversation_id, c.version);
    // Drop it, so a member's device can hand over a good one (a bad copy would otherwise block it for good).
    sb.from("dm_keys").delete().eq("conversation_id", c.conversation_id).eq("version", c.version).eq("device_id", dev.id).then(() => {});
  }
}
const deviceById = (id) => { for (const list of Object.values(S.devices)) { const d = list.find((x) => x.id === id); if (d) return d; } return null; };
const active = (list) => (list || []).filter((d) => !d.removed_at);
// A member's device removed after this key was made may still hold it (it can have been handed the key later),
// so the database refuses the key and a new one is made. Same rule as dm_messages_before.
const removedSince = (members, at) => members.some((u) => (S.devices[u] || []).some((d) => d.removed_at && at && Date.parse(d.removed_at) > Date.parse(at)));
async function loadDevices(ids) {
  let q = sb.from("dm_devices").select("id,user_id,public_key,name,created_at,last_seen_at,removed_at");
  if (ids) q = q.in("user_id", ids);
  const { data } = await q;
  if (!ids) S.devices = {};
  for (const id of ids || []) S.devices[id] = [];
  for (const d of data || []) (S.devices[d.user_id] ||= []).push(d);
}

// ---------- Opening messages ----------
/** Decrypt a message row in place (row.body). Marks it `locked` when this device doesn't have the key yet. */
export async function reveal(m) {
  if (!m?.ct || m.body != null) return m;
  const raw = raws.get(k(m.conversation_id, m.kv));
  if (!raw) { m.locked = "waiting"; return m; }
  try { m.body = await E.open(raw, m, { cid: m.conversation_id, id: m.id, author: m.author_id }); m.locked = undefined; }
  catch { m.locked = "broken"; }
  return m;
}
/** The chat list's last-message preview. */
export async function revealLast(c) {
  if (!c.last_ct) return;
  const m = await reveal({ id: c.last_id, conversation_id: c.id, author_id: c.last_author, ct: c.last_ct, iv: c.last_iv, kv: c.last_kv, body: null });
  c.last_body = m.body ?? null; c.last_locked = m.locked;
}
async function revealChat(cid) {
  await Promise.all((S.msgs[cid]?.list || []).filter((m) => m.locked).map((m) => { m.locked = undefined; return reveal(m); }));
  const c = S.convos[cid];
  if (c?.last_locked) { c.last_body = null; await revealLast(c); }
  notify();
}

// ---------- Sealing messages ----------
/** Encrypt text for a chat: { ct, iv, kv }. Makes a new chat key first if the chat has none, or if anyone left
 *  or had a device removed since the current one was made. */
export async function seal(cid, id, text) {
  if (!dev && devReady) await devReady.catch(() => {}); // opened from the saved chat list: still setting up
  if (!dev) throw new Error("This browser can't keep encryption keys, so it can't send messages. Try another browser, or leave private browsing.");
  const kv = await currentKey(cid);
  return E.seal(raws.get(k(cid, kv)), text, { cid, id, author: S.user.id, kv });
}
async function currentKey(cid, tries = 0) {
  const members = [...(S.convos[cid]?.members || [])].sort();
  const v = S.kver[cid];
  if (v && raws.has(k(cid, v.version)) && same(v.members, members) && !removedSince(members, v.created_at)) return v.version;
  const ver = (v?.version || 0) + 1, key = k(cid, ver);
  if (!pending.has(key)) pending.set(key, makeKey(cid, ver, members).finally(() => pending.delete(key)));
  try { await pending.get(key); return ver; }
  catch (e) {
    if (!/key_conflict/.test(e.message) || tries > 2) throw e;
    // Someone else started this version first, or the members or their devices changed: load the latest, try again.
    await Promise.all([loadKeys(), loadDevices(S.convos[cid]?.members || members)]);
    return currentKey(cid, tries + 1);
  }
}
async function makeKey(cid, ver, members) {
  await loadDevices(members); // the server checks this list is complete
  const devices = members.flatMap((u) => active(S.devices[u]));
  const raw = E.newChatKey();
  const keys = await Promise.all(devices.map(async (d) => ({ device: d.id, ...(await E.wrap(raw, dev.priv, d.public_key, cid, ver, d.id)) })));
  const { error } = await sb.rpc("dm_key_publish", { cid, ver, by: dev.id, keys });
  if (error) {
    // The member list may have changed meanwhile: refresh it before the retry.
    const { data } = await sb.from("dm_members").select("user_id").eq("conversation_id", cid);
    if (data && S.convos[cid]) S.convos[cid].members = data.map((x) => x.user_id);
    throw new Error(error.message);
  }
  raws.set(k(cid, ver), raw);
  E.keepChatKey(cid, ver, raw).catch(() => {});
  S.kver[cid] = { conversation_id: cid, version: ver, members, devices: devices.map((d) => d.id).sort(), created_at: new Date().toISOString() };
}
const same = (a, b) => a.length === b.length && [...a].sort().every((x, i) => x === b[i]);

// ---------- Handing keys to new devices and new members ----------
/** Lock the chat keys this device holds for members' devices that don't have them yet. */
export async function fill() {
  if (!dev) return;
  const { data, error } = await sb.rpc("dm_keys_missing", { by: dev.id });
  if (error || !data?.length) return;
  const out = [];
  for (const r of data) {
    const raw = raws.get(k(r.conversation_id, r.version));
    if (raw) out.push({ cid: r.conversation_id, ver: r.version, device: r.device_id, ...(await E.wrap(raw, dev.priv, r.public_key, r.conversation_id, r.version, r.device_id)) });
  }
  let shared = 0;
  for (let i = 0; i < out.length; i += 200) shared += (await sb.rpc("dm_key_share", { by: dev.id, keys: out.slice(i, i + 200) })).data || 0;
  if (data.length === 500 && shared > 0) setTimeout(fill, 1000); // there may be more
}
export function scheduleFill() { clearTimeout(fillTimer); fillTimer = setTimeout(fill, 1500); }

// ---------- Live changes ----------
export async function onKeyCopy({ new: n }) {
  if (!dev || n?.device_id !== dev.id) return;
  await addCopy(n);
  await revealChat(n.conversation_id);
}
export function onKeyVersion({ new: n }) {
  if (!n?.conversation_id) return;
  versions.set(k(n.conversation_id, n.version), n);
  if (!S.kver[n.conversation_id] || n.version >= S.kver[n.conversation_id].version) S.kver[n.conversation_id] = n; // the server's copy wins
}
export function onDevice({ eventType, new: n, old: o }) {
  if (eventType === "DELETE") {
    for (const list of Object.values(S.devices)) { const i = list.findIndex((d) => d.id === o.id); if (i >= 0) list.splice(i, 1); }
    if (o.id === dev?.id) return removedHere(); // this device was just removed from another one
    return notify();
  }
  if (!n?.user_id) return;
  const list = (S.devices[n.user_id] ||= []), i = list.findIndex((d) => d.id === n.id);
  if (i >= 0) list[i] = n; else list.push(n);
  if (n.id === dev?.id && n.removed_at) return removedHere(); // this device was just removed from another one
  if (eventType === "INSERT") {
    scheduleFill(); // someone in your chats has a new device: give it the keys this device holds
    if (n.user_id === S.user.id && n.id !== dev?.id) toast(`New sign-in to your account: ${n.name}. Not you? Check Safety in Settings.`, "error");
  }
  notify();
}

/** This device was removed from the account: forget its key and sign out here, so it can't quietly come back.
 *  (A thief with the session would skip this; "Sign out everywhere" also ends every session on the server.) */
async function removedHere() {
  try { await E.forgetDevice(S.user.id); await E.forgetChatKeys(); } catch {}
  dev = null;
  await sb.auth.signOut({ scope: "local" });
  toast("This device was removed from your 4leaf account. Sign in again to use 4leaf DMs here.", "error");
  throw new Error("This device was removed from your account.");
}

/** Remove one of your devices: its notifications stop and it can't open new chat keys. */
export async function removeDevice(id) {
  const { error } = await sb.rpc("dm_remove_device", { dev: id });
  if (error) throw new Error(errText(error));
  const d = deviceById(id);
  if (d) d.removed_at = new Date().toISOString();
  notify();
}
/** Your devices still in use. */
export const myDevices = () => active(S.devices[S.user?.id]);
/** The server said this chat's key is out of date (someone left, or a device was removed): reload what's needed. */
export async function refreshChat(cid) {
  const { data } = await sb.from("dm_members").select("user_id").eq("conversation_id", cid);
  if (data && S.convos[cid]) S.convos[cid].members = data.map((x) => x.user_id);
  await Promise.all([loadKeys(), loadDevices(S.convos[cid]?.members || [])]);
}
