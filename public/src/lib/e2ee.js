// End-to-end encryption for 4dm messages, using only the browser's own crypto (WebCrypto).
// The database design and what the server can and can't see are explained in supabase/e2ee.sql.
//
//  * Device key: ECDH P-256. The private key is made non-extractable and kept in this browser's IndexedDB,
//    so even 4dm's own code can use it but never read it out.
//  * Chat key: 32 random bytes, used with AES-256-GCM. Each version is locked for every member device.
//  * Locking a chat key for a device: ECDH(my device, their device) -> HKDF-SHA-256 (random salt, and an
//    info string naming the chat, version and receiving device) -> AES-256-GCM key that encrypts the chat key.
//  * A message: AES-256-GCM under the chat key, with a random 96-bit nonce, and the chat, message id, author and
//    key version as associated data, so the server can't move it to another chat or pin it on someone else.
// The service worker (sw.js) has its own short copy of the decrypt steps, for notifications.

const subtle = crypto.subtle;
const enc = new TextEncoder(), dec = new TextDecoder();
export const b64 = (buf) => {
  const u = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
export const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));
const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
const EC = { name: "ECDH", namedCurve: "P-256" };

/** A new device key pair. The private key can be used but never exported. */
export async function newDeviceKey() {
  const pair = await subtle.generateKey(EC, false, ["deriveBits"]);
  return { priv: pair.privateKey, pub: b64(await subtle.exportKey("raw", pair.publicKey)) };
}

const wrapInfo = (cid, ver, device) => enc.encode(`4dm-wrap-v1|${cid}|${ver}|${device}`);
async function wrapKeyFor(myPriv, theirPub, salt, info) {
  const peer = await subtle.importKey("raw", unb64(theirPub), EC, false, []);
  const shared = await subtle.deriveBits({ name: "ECDH", public: peer }, myPriv, 256);
  const hk = await subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info }, hk, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
/** Lock chat key bytes `raw` for device `device` (public key `pub`). */
export async function wrap(raw, myPriv, pub, cid, ver, device) {
  const salt = rand(16), iv = rand(12);
  const k = await wrapKeyFor(myPriv, pub, salt, wrapInfo(cid, ver, device));
  return { wrapped: b64(await subtle.encrypt({ name: "AES-GCM", iv }, k, raw)), iv: b64(iv), salt: b64(salt) };
}
/** Open a chat key copy locked for my device. Returns the key bytes. Throws if it was tampered with. */
export async function unwrap(copy, myPriv, cid, ver, myDevice) {
  const k = await wrapKeyFor(myPriv, copy.by_key, unb64(copy.salt), wrapInfo(cid, ver, myDevice));
  return new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: unb64(copy.iv) }, k, unb64(copy.wrapped)));
}

export const newChatKey = () => rand(32);
const chatKey = (raw) => subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
const aad = (cid, id, author, kv) => enc.encode(`4dm-msg-v1|${cid}|${id}|${author}|${kv}`);
/** Encrypt message text. `raw` is the chat key bytes for version `kv`. */
export async function seal(raw, text, { cid, id, author, kv }) {
  const iv = rand(12);
  const ct = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(cid, id, author, kv) }, await chatKey(raw), enc.encode(text));
  return { ct: b64(ct), iv: b64(iv), kv };
}
/** Decrypt message text; throws if it isn't exactly what the author sent in this chat. */
export async function open(raw, { ct, iv, kv }, { cid, id, author }) {
  const pt = await subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: aad(cid, id, author, kv) }, await chatKey(raw), unb64(ct));
  return dec.decode(pt);
}

// ---------- This device's key, kept in IndexedDB ----------
const DB = "4dm-e2ee", STORE = "device", TRUSTED = "trusted", CHAT = "chat";
// Version 2 adds "trusted": public keys of members' devices this device has checked (sw.js reads it too).
// Version 3 adds "chat": chat keys this device has opened, as plain bytes, so notifications can show the text.
// (Safari can't read the device's CryptoKey from a service worker, so sw.js can't open key copies itself there.)
function idb() {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 3);
    r.onupgradeneeded = () => { for (const n of [STORE, TRUSTED, CHAT]) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}
async function tx(mode, fn, store = STORE) {
  const db = await idb();
  return new Promise((ok, fail) => {
    const t = db.transaction(store, mode), req = fn(t.objectStore(store));
    t.oncomplete = () => { db.close(); ok(req?.result); };
    t.onerror = () => { db.close(); fail(t.error); };
  });
}
/** This browser's device for `uid`: { id, priv, pub } or null. One per account, so switching accounts is safe. */
export const loadDevice = (uid) => tx("readonly", (s) => s.get(uid)).then((d) => d || null);
export const saveDevice = (uid, d) => tx("readwrite", (s) => s.put(d, uid));
export const forgetDevice = (uid) => tx("readwrite", (s) => s.delete(uid));
/** Remember a member device's public key as checked, for notifications. */
export const trustKey = (pub) => tx("readwrite", (s) => s.put(true, pub), TRUSTED);
/** Keep an opened, checked chat key for the service worker. */
export const keepChatKey = (cid, ver, raw) => tx("readwrite", (s) => s.put(raw, `${cid}:${ver}`), CHAT);
export const forgetChatKeys = () => tx("readwrite", (s) => s.clear(), CHAT);
/** Every kept chat key: [["cid:ver", raw], ...]. */
export async function loadChatKeys() {
  const [keys, vals] = await Promise.all([tx("readonly", (s) => s.getAllKeys(), CHAT), tx("readonly", (s) => s.getAll(), CHAT)]); // both in key order
  return keys.map((k, i) => [k, vals[i]]);
}

/** A short name for this device, like "iPad · Home Screen app" or "Windows · Chrome". */
export function deviceName() {
  const ua = navigator.userAgent;
  const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const os = ipad ? "iPad" : /iPhone/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "Linux" : "Device";
  const app = matchMedia("(display-mode: standalone)").matches || navigator.standalone ? "Home Screen app"
    : /Edg\//.test(ua) ? "Edge" : /Firefox\/|FxiOS/.test(ua) ? "Firefox" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${os} · ${app}`;
}
