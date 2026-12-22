// The bar in the bottom-left corner: you (a menu with your profile, status and settings) and a bell with what's waiting for you.
import { html, useState } from "../vendor/preact-htm.js";
import { S, useStore, convoList, topicList, topicChats, dmOther, statusOf, pingedIn, friends } from "../store.js";
import { go } from "../router.js";
import { Avatar, Empty, Menu, Sheet, signal, toast } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { convoTitle, displayName, lastLine } from "../lib/format.js";
import { ConvoIcon } from "./sidebar.js";
import { openProfile } from "./people.js";
import { openStatus } from "./status.js";

const requests = () => Object.entries(S.rel).filter(([id, r]) => r.state === "incoming" && S.users[id]).map(([id]) => S.users[id]);
/** Chats with something new, the ones that mention you first. */
const unread = () => [...convoList(), ...topicList().flatMap((t) => topicChats(t.id))].filter((c) => c.unread > 0 && !S.blocked[dmOther(c)])
  .sort((a, b) => pingedIn(b) - pingedIn(a) || (b.last_message_at || "").localeCompare(a.last_message_at || ""));

const bell = signal(false);
export function MeBar() {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const mood = statusOf(s.me.id), shown = s.settings.show_online, n = requests().length + unread().length;
  const pick = (fn) => () => { setOpen(false); fn(); };
  return html`<div class="me-bar">
    <${Menu} open=${open} setOpen=${setOpen} label="Your profile, status and settings" cls="me" face=${html`
      <${Avatar} user=${s.me} size=${60} online=${shown}/>
      <span class="me-text"><b><span>${displayName(s.me)}</span>${mood && html`<i class="me-mood" aria-hidden="true">${mood.emoji}</i>`}<${Icon} name="down" size=${14}/></b>
        <small>${mood?.label || (shown ? "Online" : "Appearing offline")}</small></span>`}>
      <button role="menuitem" onClick=${pick(() => openProfile(s.me.id))}><${Icon} name="user" size=${18}/>View your profile</button>
      <button role="menuitem" onClick=${pick(openStatus)}><${Icon} name="smile" size=${18}/>${mood ? "Change your status" : "Set your status"}</button>
      <button role="menuitem" onClick=${pick(() => go("#/settings"))}><${Icon} name="settings" size=${18}/>Settings</button>
    <//>
    <button class="me-bell" onClick=${() => bell.set(true)} aria-label=${n ? `What's new, ${n} waiting` : "What's new"} title="What's new">
      <${Icon} name="bell" size=${20} fill/>${n > 0 && html`<span class="badge" aria-hidden="true">${n > 99 ? "99+" : n}</span>`}</button>
  </div>`;
}

export function BellHost() {
  const s = useStore();
  if (!bell.use()) return null;
  const asks = requests(), chats = unread(), close = () => bell.set(false);
  const run = (fn, done) => fn().then(() => done && toast(done), (e) => toast(e.message, "error"));
  return html`<${Sheet} title="What's new" onClose=${close}>
    ${!asks.length && !chats.length && html`<${Empty} icon="bell" title="You're all caught up" text="New messages, mentions and friend requests show up here."/>`}
    ${asks.length > 0 && html`<h3 class="list-head">Friend requests <span class="count">${asks.length}</span></h3>
      <ul class="people">${asks.map((u) => html`<li class="person" key=${u.id}>
        <button class="person-main" onClick=${() => { close(); openProfile(u.id); }}><${Avatar} user=${u} size=${44}/><span><b>${displayName(u)}</b><small>@${u.username}</small></span></button>
        <span class="person-actions"><button class="round ok" onClick=${() => run(() => friends.accept(u.id), `You and ${displayName(u)} are friends`)} aria-label=${`Accept ${displayName(u)}`} title="Accept"><${Icon} name="check" size=${18}/></button>
          <button class="round danger" onClick=${() => run(() => friends.remove(u.id))} aria-label=${`Decline ${displayName(u)}`} title="Decline"><${Icon} name="x" size=${18}/></button></span></li>`)}</ul>`}
    ${chats.length > 0 && html`<h3 class="list-head">Unread <span class="count">${chats.length}</span></h3>
      <ul class="pick-list">${chats.map((c) => html`<li key=${c.id}><button class="pick" onClick=${() => { close(); go("#/c/" + c.id); }}><${ConvoIcon} c=${c} size=${44}/>
        <span class="pick-main"><b>${c.topic_id ? `${s.topics[c.topic_id]?.name || "Topic"} · ` : ""}${convoTitle(c, s.users, s.user.id)}</b><small>${pingedIn(c) ? "Mentioned you · " : ""}${lastLine(c, s.users, s.user.id)}</small></span>
        <span class="badge">${c.unread > 99 ? "99+" : c.unread}<span class="sr-only"> unread</span></span></button></li>`)}</ul>`}
  <//>`;
}
