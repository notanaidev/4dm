// The left column (the home screen on phones): find a chat, Friends, your DMs and groups, and you.
import { html, useState } from "../vendor/preact-htm.js";
import { enablePush } from "../push.js";
import { useStore, convoList, dmOther, isOnline } from "../store.js";
import { go } from "../router.js";
import { Avatar, toast } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { Logo } from "./auth.js";
import { convoTitle, lastLine, displayName } from "../lib/format.js";
import { openPicker, openSwitcher } from "./people.js";

/** A DM shows the other person; a group shows its first two members overlapped. */
export function ConvoIcon({ c, size = 36 }) {
  const s = useStore();
  if (c.kind === "dm") return html`<${Avatar} user=${s.users[dmOther(c)]} size=${size} online=${isOnline(dmOther(c))}/>`;
  const [a, b] = c.members.filter((id) => id !== s.user.id);
  return html`<span class="group-icon" style=${`--s:${size}px`} aria-hidden="true">
    ${b ? html`<${Avatar} user=${s.users[a]} size=${Math.round(size * 0.7)}/><${Avatar} user=${s.users[b]} size=${Math.round(size * 0.7)}/>`
      : html`<span class="group-solo"><${Icon} name="friends" size=${Math.round(size * 0.55)}/></span>`}
  </span>`;
}

export function Sidebar({ active }) {
  const s = useStore();
  const list = convoList();
  const incoming = Object.values(s.rel).filter((r) => r.state === "incoming").length;
  return html`<nav class="sidebar" aria-label="Chats">
    <div class="side-top">
      <h1 class="side-title"><${Logo}/><span class="sr-only"> chats</span></h1>
      <button class="find" onClick=${openSwitcher}><${Icon} name="search" size=${16}/>Find or start a chat</button>
    </div>
    <div class="side-scroll">
      <a href="#/friends" class=${"side-link" + (active === "friends" || active === "home" ? " on" : "")} aria-current=${active === "friends" ? "page" : undefined}>
        <${Icon} name="friends"/><span>Friends</span>${incoming > 0 && html`<span class="badge"><span aria-hidden="true">${incoming}</span><span class="sr-only">, ${incoming} friend requests</span></span>`}
      </a>
      <div class="side-head"><h2>Messages</h2>
        <button class="icon-btn sm" onClick=${() => openPicker({ mode: "new" })} aria-label="New message or group" title="New message or group"><${Icon} name="plus" size=${18}/></button>
      </div>
      ${list.length ? html`<ul class="convo-list">${list.map((c) => {
        const title = convoTitle(c, s.users, s.user.id), other = dmOther(c), blocked = other && s.blocked[other];
        return html`<li key=${c.id}><a href=${"#/c/" + c.id} class=${"convo" + (active === c.id ? " on" : "") + (c.unread ? " unread" : "")}
            aria-current=${active === c.id ? "page" : undefined}>
          <${ConvoIcon} c=${c}/>
          <span class="convo-main"><b>${title}${c.kind === "dm" && isOnline(dmOther(c)) ? html`<span class="sr-only">, online</span>` : ""}</b><small>${blocked ? "Blocked" : lastLine(c, s.users, s.user.id)}</small></span>
          ${s.calls[c.id] && html`<span class="convo-call" title="Call in progress"><${Icon} name="phone" size=${16}/><span class="sr-only">, call in progress</span></span>`}
          ${c.unread > 0 && html`<span class="badge"><span aria-hidden="true">${c.unread > 99 ? "99+" : c.unread}</span><span class="sr-only">, ${c.unread} unread</span></span>`}
        </a></li>`;
      })}</ul>`
      : html`<div class="side-empty"><p>No chats yet.</p><button class="btn btn-ghost sm" onClick=${() => go("#/friends/add")}><${Icon} name="userPlus" size=${16}/>Add a friend</button></div>`}
    </div>
    <${PushTip}/>
    <div class="me-bar">
      <button class="me" onClick=${() => go("#/settings")} title="Your account and settings">
        <${Avatar} user=${s.me} size=${34}/><span><b>${displayName(s.me)}</b><small>@${s.me.username}</small></span>
      </button>
      <a href="#/settings" class=${"icon-btn" + (active === "settings" ? " on" : "")} aria-label="Settings" title="Settings"><${Icon} name="settings" size=${20}/></a>
    </div>
  </nav>`;
}

/** A one-time nudge to turn on notifications on this device. */
function PushTip() {
  const s = useStore();
  const [gone, setGone] = useState(() => { try { return localStorage.getItem("4dm:pushTip") === "0"; } catch { return false; } });
  if (gone || (s.push !== "off" && s.push !== "install")) return null;
  const hide = () => { setGone(true); try { localStorage.setItem("4dm:pushTip", "0"); } catch {} };
  const on = () => enablePush().then(() => toast("Notifications on"), (x) => toast(x.message, "error"));
  return html`<div class="push-tip" role="region" aria-label="Notifications">
    <${Icon} name="bell" size=${18}/>
    <p>${s.push === "install" ? "To get notifications on iPhone, add 4dm to your Home Screen (Share, then Add to Home Screen)." : "Get notified about messages and calls on this device."}</p>
    <span class="push-tip-btns">
      ${s.push === "off" && html`<button class="btn btn-sun sm" onClick=${on}>Turn on</button>`}
      <button class="icon-btn sm" onClick=${hide} aria-label="Dismiss" title="Dismiss"><${Icon} name="x" size=${16}/></button>
    </span>
  </div>`;
}
