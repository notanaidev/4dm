// 4dm's service worker: starts 4dm instantly from a saved copy, shows phone notifications, and opens the right chat
// when you tap one.

// ---------- Instant start ----------
// The app's files (the page plus everything it lists: modules, styles, fonts, supabase-js) are kept as one
// "generation". 4dm opens from the newest complete generation, and every file of one page load comes from the same
// one, so old and new files never mix. Each time 4dm opens, the files are checked in the background; if any changed,
// a new generation is saved and the page is told ("A new version of 4dm is ready"). Anything else uses the network.
// 4dm can live at / (4dm.pages.dev) or /dm/ (inside 4leaf): every path here is under the worker's own folder.
const BASE = new URL(self.registration.scope).pathname;
const GEN = "4dm-app-", DONE = BASE + "__complete";
// This worker fetches supabase-js itself, so _headers' connect-src must list cdn.jsdelivr.net: without it the fetch is
// refused and the app can't start. (A worker keeps the policy it was installed with until sw.js itself changes.)
const CDN = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js";
const APP = /^($|index\.html$|src\/|styles\/|fonts\/|theme\.js$|icon|apple-touch-icon|manifest\.webmanifest$)/; // relative to BASE
const byClient = new Map(); // page -> the generation it was opened from
const PINS = "4dm-client-pins-" + BASE;
const pinURL = (id) => new URL(BASE + "__client/" + encodeURIComponent(id), location.origin).href;
async function clientPin(id) {
  if (!id) return null;
  if (byClient.has(id)) return byClient.get(id);
  const saved = await (await caches.open(PINS)).match(pinURL(id));
  if (!saved) return null;
  const name = await saved.text();
  byClient.set(id, name);
  return name;
}
async function pinClient(id, name) {
  if (!id || !name) return;
  byClient.set(id, name);
  await (await caches.open(PINS)).put(pinURL(id), new Response(name));
}
const filesIn = (html) => [BASE, ...new Set([...html.matchAll(/(?:href|src)="([^"#?]+)"/g)].map((m) => m[1])
  .map((u) => (u === CDN ? u : /^(https?:|\/)/.test(u) ? null : APP.test(u) ? BASE + u : null)).filter(Boolean))];

async function newest() {
  for (const name of (await caches.keys()).filter((k) => k.startsWith(GEN)).sort().reverse())
    if (await (await caches.open(name)).match(DONE)) return name;
  return null;
}
// Fetch every file fresh; save a new generation only if something differs from `current`.
let checking = null;
function check() {
  return (checking ||= (async () => {
    // Each body is read straight away: an unread response holds one of the browser's few connections to the site.
    const get = async (u, opts) => {
      const r = await fetch(u, opts);
      if (!r.ok) throw new Error(u + " " + r.status);
      return { u, body: await r.arrayBuffer(), headers: [...r.headers].filter(([k]) => /^content-type$/i.test(k)) };
    };
    const page = await get(BASE, { cache: "no-store" });
    const files = filesIn(new TextDecoder().decode(page.body));
    const got = [page, ...await Promise.all(files.slice(1).map((u) => get(u, { cache: "no-cache", mode: u === CDN ? "cors" : "same-origin" })))];
    const current = await newest();
    if (current) {
      const c = await caches.open(current), same = (a, b) => a.byteLength === b.byteLength && new Uint8Array(a).every((x, i) => x === new Uint8Array(b)[i]);
      const unchanged = await Promise.all(got.map(async (f) => { const old = await c.match(f.u); return !!old && same(await old.arrayBuffer(), f.body); }));
      if (unchanged.every(Boolean)) return;
    }
    const name = GEN + Date.now(), c = await caches.open(name);
    for (const f of got) await c.put(f.u, new Response(f.body, { headers: f.headers }));
    await c.put(DONE, new Response("1"));
    // Keep the generations open tabs started on. A tab with no pin (opened before this worker took over) gets the
    // newest files anyway (see the fetch handler), so it doesn't hold old ones back.
    const windows = (await self.clients.matchAll({ type: "window", includeUncontrolled: true }))
      .filter((w) => w.url.startsWith(self.registration.scope));
    const pins = await Promise.all(windows.map((w) => clientPin(w.id)));
    const used = new Set([name, ...pins.filter(Boolean)]);
    for (const k of await caches.keys()) if (k.startsWith(GEN) && !used.has(k)) await caches.delete(k);
    for (const id of byClient.keys()) if (!windows.some((w) => w.id === id)) byClient.delete(id);
    const pinCache = await caches.open(PINS);
    for (const req of await pinCache.keys()) {
      if (!windows.some((w) => pinURL(w.id) === req.url)) await pinCache.delete(req);
    }
    if (current) for (const w of await self.clients.matchAll({ type: "window" })) w.postMessage({ updated: true });
  })().catch(() => {}).finally(() => { checking = null; }));
}

self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(check()); });
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET") return;
  const nav = req.mode === "navigate";
  const rel = url.origin === location.origin && url.pathname.startsWith(BASE) ? url.pathname.slice(BASE.length) : null;
  const mine = url.href === CDN || (rel !== null && !url.search && APP.test(rel));
  if (!mine || (nav && rel !== "" && rel !== "index.html")) return;
  e.respondWith((async () => {
    let name = nav ? null : await clientPin(e.clientId);
    if (!name) name = await newest();
    if (nav) { await pinClient(e.resultingClientId, name); e.waitUntil(check()); }
    // (caches.match with cacheName doesn't recreate a generation that was just replaced, the way caches.open would)
    const hit = name && (await caches.match(nav ? BASE : url.href === CDN ? CDN : url.pathname, { cacheName: name }));
    return hit || fetch(req);
  })());
});

// ---------- Decrypting an encrypted message's text, here on the phone ----------
// The same steps as src/lib/e2ee.js (open the chat key copy locked for this device, then the message), kept short
// because a service worker can't import the app's modules. The server never sees the text.
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));
const te = new TextEncoder();
async function decryptNote(e, priv, raw) {
  const s = crypto.subtle, EC = { name: "ECDH", namedCurve: "P-256" };
  if (!raw) {
    const peer = await s.importKey("raw", unb64(e.key.by), EC, false, []);
    const hk = await s.importKey("raw", await s.deriveBits({ name: "ECDH", public: peer }, priv, 256), "HKDF", false, ["deriveKey"]);
    const wk = await s.deriveKey({ name: "HKDF", hash: "SHA-256", salt: unb64(e.key.salt), info: te.encode(`4dm-wrap-v1|${e.cid}|${e.kv}|${e.device}`) },
      hk, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    raw = await s.decrypt({ name: "AES-GCM", iv: unb64(e.key.iv) }, wk, unb64(e.key.wrapped));
  }
  const ck = await s.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const pt = await s.decrypt({ name: "AES-GCM", iv: unb64(e.iv), additionalData: te.encode(`4dm-msg-v1|${e.cid}|${e.id}|${e.author}|${e.kv}`) }, ck, unb64(e.ct));
  return new TextDecoder().decode(pt);
}
self.decryptNote = decryptNote;
// This device's private key, from the app's IndexedDB (kept per account; the push names the device), and whether
// the key copy was locked by a device the app has already checked belongs to someone in your chats. The push comes
// from the server, so a copy from any other device isn't trusted: the notification just says "New message".
// First choice: the chat key the app already opened and checked, kept as plain bytes (see e2ee.js; Safari can't read
// a CryptoKey from a service worker). Otherwise the device key, which works in other browsers.
function keysFor(e) {
  return new Promise((ok) => {
    const r = indexedDB.open("4dm-e2ee", 3);
    r.onupgradeneeded = () => { for (const n of ["device", "trusted", "chat"]) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); };
    r.onerror = () => ok({});
    r.onsuccess = () => {
      const t = r.result.transaction(["chat"]), chat = t.objectStore("chat").get(`${e.cid}:${e.kv}`);
      t.oncomplete = () => {
        if (chat.result || !e.key?.by) { r.result.close(); return ok({ raw: chat.result }); }
        try {
          const t2 = r.result.transaction(["device", "trusted"]), all = t2.objectStore("device").getAll(), trusted = t2.objectStore("trusted").get(e.key.by);
          t2.oncomplete = () => { r.result.close(); ok({ priv: trusted.result ? all.result.find((d) => d.id === e.device)?.priv : null }); };
          t2.onerror = () => { r.result.close(); ok({}); };
        } catch { r.result.close(); ok({}); }
      };
      t.onerror = () => { r.result.close(); ok({}); };
    };
  });
}
/** The text of an encrypted message in a push, or null if this device can't open it. */
async function noteText(e) {
  const { raw, priv } = await keysFor(e);
  return raw || priv ? decryptNote(e, priv, raw) : null;
}
self.noteText = noteText;
/** @you or @everyone, found the way src/lib/format.js does. The app saves your username when it opens (push.js). */
async function mentionsMe(text) {
  const me = await (await caches.match(BASE + "me", { cacheName: "4dm-me" }))?.text();
  return new RegExp(`(^|[^A-Za-z0-9_])@(${me ? me + "|" : ""}everyone)(?![A-Za-z0-9_])`, "i").test(text);
}
self.mentionsMe = mentionsMe;

self.addEventListener("push", (e) => {
  let n;
  try { n = e.data.json(); } catch { return; }
  e.waitUntil((async () => {
    if (n.enc) {
      try {
        const text = await noteText(n.enc);
        // The server wrote "New message" in its place; swap in the real text (a function, so "$&" in it stays as typed).
        const said = text?.replace(/^🎵 (.+)\nhttps:\/\/youtu\.be\/\S+$/u, (_, song) => "Song: " + song.replace(/ · (?=[^·]*$)/, " by ")) // without the link
          .replace(/^📻 (.+)$/u, "Listening to $1")
          .replace(/^🎬 (.+)\nhttps:[\s\S]*$/u, (_, video) => "Watching " + video.replace(/ · (?=[^·]*$)/, " by "))
          .replace(/^https:\/\/4leaf\.pages\.dev\/\?short=[\w-]{36}$/, "Shared a video");
        const short = said?.length > 140 ? said.slice(0, 139) + "…" : said;
        if (said) n.body = said === text && await mentionsMe(text).catch(() => false) ? n.body.replace(/: New message$|^New message$/, (x) => (x[0] === ":" ? " mentioned you: " : "Mentioned you: ") + short)
          : n.body.replace(/New message$/, () => short);
      } catch {} // couldn't decrypt here: "New message" stays
    }
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = wins.some((w) => w.visibilityState === "visible" && w.url.startsWith(self.registration.scope)); // 4leaf DMs on screen, not 4leaf
    const call = n.kind === "call";
    await self.registration.showNotification(n.title || "4leaf", {
      body: n.body || "",
      tag: n.tag,
      renotify: true,
      icon: BASE + "icon-192.png",
      badge: BASE + "badge-96.png",
      timestamp: Date.now(),
      data: { url: n.url || "/", cid: (n.url || "").match(/#\/c\/([0-9a-f-]{36})/)?.[1] },
      requireInteraction: call,
      vibrate: call ? [800, 400, 800, 400, 800, 400, 800] : [120], // a call buzzes like a ringing phone
      actions: call ? [{ action: "answer", title: "Answer" }, { action: "decline", title: "Decline" }] : [],
    });
    // 4dm is open on screen and shows this itself. Browsers require every push to show something,
    // so it's shown and closed straight away instead of being skipped.
    if (open) (await self.registration.getNotifications({ tag: n.tag })).forEach((x) => x.close());
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  if (e.action === "decline") return; // the call keeps ringing elsewhere and stops on its own
  const url = e.notification.data?.url || "/";
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    // Only 4dm's own windows: inside 4leaf the rest of the site is 4leaf.
    const win = wins.find((w) => w.url.startsWith(self.registration.scope));
    if (win) { await win.focus(); win.postMessage({ open: url }); }
    else await self.clients.openWindow(new URL(url.replace(/^\//, ""), self.registration.scope).href); // "/#/c/…" -> ".../dm/#/c/…"
  })());
});
