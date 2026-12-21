// The navigation shared with 4leaf (its markup is in index.html): your picture, your unread count, and when it shows.
import { S, homeUnread, topicList, topicUnread } from "./store.js";
import { LEAF, leafURL } from "./leaf.js";
import { confirmAction } from "./ui/kit.js";

const el = document.getElementById("appnav");

/** `mode`: "on"; "chat" (phones hide it so the message box has the room); "off" (signed out, or an error). */
export function drawNav(mode) {
  document.body.dataset.nav = mode;
  const n = S.user ? homeUnread() + topicList().reduce((sum, t) => sum + topicUnread(t.id), 0) : 0;
  const badge = document.getElementById("navUnread");
  badge.hidden = !n;
  badge.textContent = n > 99 ? "99+" : String(n);
  const pic = S.me?.avatar_url, me = document.getElementById("navMe");
  if (pic && me.dataset.pic !== pic) {
    me.dataset.pic = pic;
    const img = new Image();
    img.alt = ""; img.className = "av"; img.src = pic;
    img.onload = () => me.replaceChildren(img); // the plain icon stays if the picture can't load
  }
}

document.querySelector(".skip").addEventListener("click", (e) => { e.preventDefault(); document.getElementById("main")?.focus(); });

// Links written as "/#/…" go to 4leaf. Leaving the page ends a call, so ask first.
el.addEventListener("click", async (e) => {
  const a = e.target.closest("a");
  const to = a?.classList.contains("brand") ? leafURL() : a?.getAttribute("href");
  if (!to || to.startsWith("#") || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  if (S.call && !await confirmAction({ title: "Leave your call?", text: "Going to the rest of 4leaf ends it.", confirm: "Leave call", danger: true })) return;
  location.href = to.startsWith("/") ? LEAF + to : to;
});
