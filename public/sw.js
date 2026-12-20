// 4dm's service worker: shows phone notifications and opens the right chat when you tap one.
// It caches nothing, so the app is always the latest version.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// ---------- Decrypting an encrypted message's text, here on the phone ----------
// The same steps as src/lib/e2ee.js (open the chat key copy locked for this device, then the message), kept short
// because a service worker can't import the app's modules. The server never sees the text.
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));
const te = new TextEncoder();
async function decryptNote(e, priv) {
  const s = crypto.subtle, EC = { name: "ECDH", namedCurve: "P-256" };
  const peer = await s.importKey("raw", unb64(e.key.by), EC, false, []);
  const hk = await s.importKey("raw", await s.deriveBits({ name: "ECDH", public: peer }, priv, 256), "HKDF", false, ["deriveKey"]);
  const wk = await s.deriveKey({ name: "HKDF", hash: "SHA-256", salt: unb64(e.key.salt), info: te.encode(`4dm-wrap-v1|${e.cid}|${e.kv}|${e.device}`) },
    hk, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const raw = await s.decrypt({ name: "AES-GCM", iv: unb64(e.key.iv) }, wk, unb64(e.key.wrapped));
  const ck = await s.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const pt = await s.decrypt({ name: "AES-GCM", iv: unb64(e.iv), additionalData: te.encode(`4dm-msg-v1|${e.cid}|${e.id}|${e.author}|${e.kv}`) }, ck, unb64(e.ct));
  return new TextDecoder().decode(pt);
}
self.decryptNote = decryptNote;
// This device's private key, from the app's IndexedDB (kept per account; the push names the device), and whether
// the key copy was locked by a device the app has already checked belongs to someone in your chats. The push comes
// from the server, so a copy from any other device isn't trusted: the notification just says "New message".
function deviceFor(id, by) {
  return new Promise((ok) => {
    const r = indexedDB.open("4dm-e2ee", 2);
    r.onupgradeneeded = () => { for (const n of ["device", "trusted"]) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); };
    r.onerror = () => ok(null);
    r.onsuccess = () => {
      const t = r.result.transaction(["device", "trusted"]), all = t.objectStore("device").getAll(), trusted = t.objectStore("trusted").get(by);
      t.oncomplete = () => { r.result.close(); ok(trusted.result ? all.result.find((d) => d.id === id)?.priv || null : null); };
      t.onerror = () => { r.result.close(); ok(null); };
    };
  });
}

self.addEventListener("push", (e) => {
  let n;
  try { n = e.data.json(); } catch { return; }
  e.waitUntil((async () => {
    if (n.enc) {
      try {
        const priv = await deviceFor(n.enc.device, n.enc.key?.by);
        const text = priv && (await decryptNote(n.enc, priv));
        // The server wrote "New message" in its place; swap in the real text (a function, so "$&" in it stays as typed).
        if (text) n.body = n.body.replace(/New message$/, () => (text.length > 140 ? text.slice(0, 139) + "…" : text));
      } catch {} // couldn't decrypt here: "New message" stays
    }
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = wins.some((w) => w.visibilityState === "visible");
    const call = n.kind === "call";
    await self.registration.showNotification(n.title || "4dm", {
      body: n.body || "",
      tag: n.tag,
      renotify: true,
      icon: "/icon-192.png",
      badge: "/badge-96.png",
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
    const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
    if (win) { await win.focus(); win.postMessage({ open: url }); }
    else await self.clients.openWindow(url);
  })());
});
