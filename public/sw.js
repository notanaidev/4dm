// 4dm's service worker: shows phone notifications and opens the right chat when you tap one.
// It caches nothing, so the app is always the latest version.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let n;
  try { n = e.data.json(); } catch { return; }
  e.waitUntil((async () => {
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
