// The chat column (the home screen on phones): your topics in a row, then either your DMs and groups
// or the chats of the topic you're in, and you at the bottom.
import { html, useState } from "../vendor/preact-htm.js";
import { enablePush } from "../push.js";
import { useStore, convoList, dmOther, isOnline, statusOf, pingedIn } from "../store.js";
import { go } from "../router.js";
import { Avatar, toast } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { sharedIn } from "../music.js";
import { convoTitle, lastLine, displayName } from "../lib/format.js";
import { openPicker, openSwitcher } from "./people.js";
import { TopicRow, TopicSide, TopicBadge } from "./topics.js";
import { Mood, openStatus } from "./status.js";

/** A DM shows the other person; a group shows its first two members overlapped. */
export function ConvoIcon({ c, size = 36 }) {
  const s = useStore();
  if (c.kind === "dm") return html`<${Avatar} user=${s.users[dmOther(c)]} size=${size} online=${isOnline(dmOther(c))}/>`;
  if (c.kind === "channel") return html`<${TopicBadge} t=${s.topics[c.topic_id]} size=${size}/>`;
  const [a, b] = c.members.filter((id) => id !== s.user.id);
  return html`<span class="group-icon" style=${`--s:${size}px`} aria-hidden="true">
    ${b ? html`<${Avatar} user=${s.users[a]} size=${Math.round(size * 0.7)}/><${Avatar} user=${s.users[b]} size=${Math.round(size * 0.7)}/>`
      : html`<span class="group-solo"><${Icon} name="friends" size=${Math.round(size * 0.55)}/></span>`}
  </span>`;
}

/** `topic`: show that topic's chats instead of your DMs and groups. */
export function Sidebar({ active, topic }) {
  const s = useStore();
  const t = topic && s.topics[topic];
  return html`<div class="side-wrap">
    <section class="sidebar" aria-label="Your chats">
      <div class="side-title"><h1>4leaf DMs</h1>
        <button class="new-chat" onClick=${() => openPicker({ mode: "new" })} aria-label="New message or group" title="New message or group"><${Icon} name="edit" size=${20}/></button></div>
      <${TopicRow} topic=${t ? t.id : null}/>
      ${t ? html`<${TopicSide} t=${t} active=${active}/>` : html`<${HomeSide} active=${active}/>`}
      <${PushTip}/>
      <div class="me-bar">
        <button class="me" onClick=${() => go("#/settings")} title="Your account and settings">
          <${Avatar} user=${s.me} size=${34}/><span><b>${displayName(s.me)}</b><small>${statusOf(s.me.id) ? html`<${Mood} id=${s.me.id} full/>` : "@" + s.me.username}</small></span>
        </button>
        <button class=${"icon-btn mood-btn" + (statusOf(s.me.id) ? " on" : "")} onClick=${openStatus} aria-label="Set your status" title="Set your status">
          ${statusOf(s.me.id) ? html`<span aria-hidden="true">${statusOf(s.me.id).emoji}</span>` : html`<${Icon} name="smile" size=${20}/>`}</button>
        <a href="#/settings" class=${"icon-btn" + (active === "settings" ? " on" : "")} aria-label="Settings" title="Settings"><${Icon} name="settings" size=${20} fill=${active === "settings"}/></a>
      </div>
    </section></div>`;
}

const SHOW = { all: () => true, unread: (c) => c.unread > 0, groups: (c) => c.kind === "group" };

function HomeSide({ active }) {
  const s = useStore();
  const [show, setShow] = useState("all");
  const all = convoList(), list = all.filter((c) => SHOW[show](c) || c.id === active); // the open chat stays listed
  const incoming = Object.values(s.rel).filter((r) => r.state === "incoming").length;
  const chip = (k, label) => html`<button class=${"filter" + (show === k ? " on" : "")} aria-pressed=${String(show === k)} onClick=${() => setShow(k)}>${label}</button>`;
  return html`
    <div class="side-top">
      <button class="find" onClick=${openSwitcher}><${Icon} name="search" size=${18}/>Find or start a chat</button>
      <div class="filters">${chip("all", "All")}${chip("unread", "Unread")}${chip("groups", "Groups")}
        <a href="#/friends" class=${"filter" + (active === "friends" ? " on" : "")} aria-current=${active === "friends" ? "page" : undefined}>Friends${incoming > 0 && html`<span class="badge"><span aria-hidden="true">${incoming}</span><span class="sr-only">, ${incoming} friend requests</span></span>`}</a></div>
    </div>
    <nav class="side-scroll" aria-label="Chats">
      ${list.length ? html`<ul class="convo-list">${list.map((c) => {
        const title = convoTitle(c, s.users, s.user.id), other = dmOther(c), blocked = other && s.blocked[other];
        return html`<li key=${c.id}><a href=${"#/c/" + c.id} class=${"convo" + (active === c.id ? " on" : "") + (c.unread ? " unread" : "")}
            aria-current=${active === c.id ? "page" : undefined}>
          <${ConvoIcon} c=${c} size=${48}/>
          <span class="convo-main"><b>${title}${c.kind === "dm" && !blocked && html` <${Mood} id=${other}/>`}${c.kind === "dm" && isOnline(dmOther(c)) ? html`<span class="sr-only">, online</span>` : ""}</b><small>${blocked ? "Blocked" : lastLine(c, s.users, s.user.id)}</small></span>
          ${s.calls[c.id] && html`<span class="convo-call" title="Call in progress"><${Icon} name="phone" size=${16}/><span class="sr-only">, call in progress</span></span>`}
          ${!s.calls[c.id] && sharedIn(c.id) && html`<span class="convo-call" title="Listening together"><${Icon} name="music" size=${16}/><span class="sr-only">, music playing</span></span>`}
          ${pingedIn(c) && html`<span class="badge" title="You were mentioned"><span aria-hidden="true">@</span><span class="sr-only">, you were mentioned</span></span>`}
          ${c.unread > 0 && html`<span class="badge"><span aria-hidden="true">${c.unread > 99 ? "99+" : c.unread}</span><span class="sr-only">, ${c.unread} unread</span></span>`}
        </a></li>`;
      })}</ul>`
      : all.length ? html`<p class="side-note">${show === "unread" ? "Nothing unread. You're all caught up." : "No groups yet."}</p>`
      : html`<div class="side-empty"><p>No chats yet.</p><button class="btn btn-ghost sm" onClick=${() => go("#/friends/add")}><${Icon} name="userPlus" size=${16}/>Add a friend</button></div>`}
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
    <p>${s.push === "install" ? "To get notifications on iPhone, add 4leaf to your Home Screen (Share, then Add to Home Screen)." : "Get notified about messages and calls on this device."}</p>
    <span class="push-tip-btns">
      ${s.push === "off" && html`<button class="btn btn-sun sm" onClick=${on}>Turn on</button>`}
      <button class="icon-btn sm" onClick=${hide} aria-label="Dismiss" title="Dismiss"><${Icon} name="x" size=${16}/></button>
    </span>
  </div>`;
}
