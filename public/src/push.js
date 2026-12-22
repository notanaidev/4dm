// Phone notifications for messages, calls and friend requests (Web Push).
// The service worker (/sw.js) shows them; the dm-push function on Supabase sends them.
import { S, rpc, notify, hooks } from "./store.js";
import { signal } from "./ui/kit.js";

/** True once the service worker has saved a newer version of 4dm: the app offers to reload. */
export const updateReady = signal(false);
import { go } from "./router.js";

const VAPID_PUBLIC = "BJnvYwDTDgb633onP9Z7y4RO9laoUdpSNK5K-QKILbGwMXSMwKKJ2dD88hgpZdDSJ5aJ1BjN8j1xHFLyGzOO9Ek";
const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

let reg = null;
// Registered everywhere it can be (it's also what makes 4dm start instantly), not just where notifications work.
const ready = "serviceWorker" in navigator ? navigator.serviceWorker.register("sw.js").then((r) => (reg = r)).catch(() => null) : Promise.resolve(null);
S.push = "checking";

/** "on" | "off" | "denied" | "install" (iPhone: add to Home Screen first) | "unsupported" | "checking" */
async function refresh() {
  if (!supported) S.push = iOS && !installed ? "install" : "unsupported";
  else if (Notification.permission === "denied") S.push = "denied";
  else {
    const sub = await (await ready)?.pushManager.getSubscription().catch(() => null);
    S.push = sub && Notification.permission === "granted" ? "on" : "off";
  }
  notify();
}

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function save(sub) {
  // Tied to this device, so removing the device stops its notifications, and encrypted messages can be decrypted here.
  await rpc("dm_push_save", { ep: sub.endpoint, key: b64(sub.getKey("p256dh")), secret: b64(sub.getKey("auth")), dev: S.device?.id || null });
}

/** Must run from a tap: browsers only ask for permission then. */
export async function enablePush() {
  if ((await Notification.requestPermission()) !== "granted") { await refresh(); throw new Error("Notifications are blocked. Allow them in your browser's site settings."); }
  const r = await ready;
  if (!r) throw new Error("Notifications aren't available in this browser.");
  const key = Uint8Array.from(atob(VAPID_PUBLIC.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));
  const sub = (await r.pushManager.getSubscription()) || (await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
  await save(sub);
  await refresh();
}

export async function disablePush() {
  const sub = await (await ready)?.pushManager.getSubscription();
  if (sub) {
    await rpc("dm_push_remove", { ep: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  await refresh();
}

// Signed in: make sure this device's notifications go to this account (the subscription can also change by itself).
hooks.ready.add(async () => {
  await refresh();
  const sub = S.push === "on" && (await reg?.pushManager.getSubscription());
  if (sub) save(sub).catch(() => {});
});
// Your username, where the service worker can read it: it decrypts messages itself, so it can say "mentioned you".
const WHO = "4dm-me";
hooks.ready.add(() => globalThis.caches?.open(WHO).then((c) => c.put("me", new Response(S.me.username))).catch(() => {}));
hooks.signOut.add(() => globalThis.caches?.delete(WHO));
// Signing out: stop this device getting the account's notifications.
hooks.signOut.add(() => (S.push === "on" ? disablePush() : null));

/** Clear notifications for a chat once you've opened it. */
export function clearNotes(cid) {
  reg?.getNotifications().then((ns) => ns.forEach((n) => { if (n.tag === "c:" + cid || n.data?.cid === cid) n.close(); })).catch(() => {});
}

// Tapping a notification while 4dm is already open: the service worker asks this page to go there.
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", (e) => {
  if (e.data?.updated) updateReady.set(true);
  if (typeof e.data?.open === "string" && e.data.open.startsWith("/#/")) go(e.data.open.slice(1));
});
