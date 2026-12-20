// Friends, like Discord's: everyone you've added, pending requests, people you blocked, and Add Friend.
import { html, useState, useEffect } from "../vendor/preact-htm.js";
import { useStore, friends, isOnline } from "../store.js";
import { go } from "../router.js";
import { Avatar, Empty, toast, confirmAction } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { displayName } from "../lib/format.js";
import { openProfile, messageUser } from "./people.js";

const TABS = [["all", "All"], ["pending", "Pending"], ["blocked", "Blocked"]];

export function PageHead({ title, icon, children }) {
  return html`<header class="page-head">
    <button class="icon-btn phone-only" onClick=${() => go("#/")} aria-label="Back to chats"><${Icon} name="back"/></button>
    ${icon && html`<${Icon} name=${icon} class="head-icon"/>`}<h1>${title}</h1>${children}
  </header>`;
}

export function FriendsPage({ tab }) {
  const s = useStore();
  const pending = Object.values(s.rel).filter((r) => r.state === "incoming").length;
  return html`<section class="page">
    <${PageHead} title="Friends" icon="friends">
      <nav class="tabs" aria-label="Friends">
        ${TABS.map(([k, label]) => html`<a href=${"#/friends/" + k} class=${"tab" + (tab === k ? " on" : "")} aria-current=${tab === k ? "page" : undefined}>
          ${label}${k === "pending" && pending > 0 && html`<span class="badge">${pending}</span>`}</a>`)}
        <a href="#/friends/add" class=${"tab add" + (tab === "add" ? " on" : "")} aria-current=${tab === "add" ? "page" : undefined}>Add Friend</a>
      </nav>
    <//>
    <div class="page-body">
      ${tab === "add" ? html`<${AddFriend}/>` : tab === "pending" ? html`<${Pending}/>` : tab === "blocked" ? html`<${Blocked}/>` : html`<${All}/>`}
    </div>
  </section>`;
}

const run = async (fn, ok) => { try { await fn(); ok && toast(ok); } catch (e) { toast(e.message, "error"); } };

function Person({ u, sub, children }) {
  return html`<li class="person">
    <button class="person-main" onClick=${() => openProfile(u.id)} title="View profile">
      <${Avatar} user=${u} size=${36} online=${isOnline(u.id)}/><span><b>${displayName(u)}</b><small>${sub || (isOnline(u.id) ? "Online" : "@" + u.username)}</small></span>
    </button>
    <span class="person-actions">${children}</span>
  </li>`;
}
const Round = ({ icon, label, onClick, tone = "" }) => html`<button class=${"round " + tone} onClick=${onClick} aria-label=${label} title=${label}><${Icon} name=${icon} size=${18}/></button>`;

function All() {
  const s = useStore();
  const [q, setQ] = useState("");
  const list = Object.entries(s.rel).filter(([id, r]) => r.state === "friend" && !s.blocked[id] && s.users[id]).map(([id]) => s.users[id])
    .sort((a, b) => isOnline(b.id) - isOnline(a.id) || displayName(a).localeCompare(displayName(b)));
  const ql = q.trim().toLowerCase().replace(/^@/, "");
  const shown = list.filter((u) => !ql || u.username.includes(ql) || displayName(u).toLowerCase().includes(ql));
  if (!list.length) return html`<${Empty} icon="friends" title="No friends yet" text="Add friends by their username, then message them or start a group chat.">
    <button class="btn btn-sun" onClick=${() => go("#/friends/add")}><${Icon} name="userPlus" size=${18}/>Add Friend</button><//>`;
  return html`<input class="input" type="search" placeholder="Search" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Search friends"/>
    <h2 class="list-head">All friends <span class="count">${list.length}</span></h2>
    <ul class="people">${shown.map((u) => html`<${Person} key=${u.id} u=${u}>
      <${Round} icon="chat" label=${`Message ${displayName(u)}`} onClick=${() => messageUser(u.id)}/>
      <${Round} icon="userMinus" label=${`Remove ${displayName(u)}`} tone="danger" onClick=${async () => {
        if (await confirmAction({ title: `Remove ${displayName(u)}?`, text: "You'll stay in any chats you share.", confirm: "Remove friend", danger: true })) run(() => friends.remove(u.id));
      }}/>
    <//>`)}</ul>
    ${!shown.length && html`<p class="muted center">No friends match “${q}”.</p>`}`;
}

function Pending() {
  const s = useStore();
  const rows = (state) => Object.entries(s.rel).filter(([id, r]) => r.state === state && s.users[id]).sort((a, b) => b[1].at.localeCompare(a[1].at)).map(([id]) => s.users[id]);
  const incoming = rows("incoming"), outgoing = rows("outgoing");
  if (!incoming.length && !outgoing.length) return html`<${Empty} icon="clock" title="No pending requests" text="Requests you send or get show up here."/>`;
  return html`
    ${incoming.length > 0 && html`<h2 class="list-head">Incoming <span class="count">${incoming.length}</span></h2>
      <ul class="people">${incoming.map((u) => html`<${Person} key=${u.id} u=${u} sub=${`@${u.username} · wants to be friends`}>
        <${Round} icon="check" label=${`Accept ${displayName(u)}`} tone="ok" onClick=${() => run(() => friends.accept(u.id), `You and ${displayName(u)} are friends`)}/>
        <${Round} icon="x" label=${`Decline ${displayName(u)}`} tone="danger" onClick=${() => run(() => friends.remove(u.id))}/>
      <//>`)}</ul>`}
    ${outgoing.length > 0 && html`<h2 class="list-head">Sent <span class="count">${outgoing.length}</span></h2>
      <ul class="people">${outgoing.map((u) => html`<${Person} key=${u.id} u=${u} sub=${`@${u.username} · request sent`}>
        <${Round} icon="x" label=${`Cancel request to ${displayName(u)}`} onClick=${() => run(() => friends.remove(u.id))}/>
      <//>`)}</ul>`}`;
}

function Blocked() {
  const s = useStore();
  const list = Object.keys(s.blocked).map((id) => s.users[id]).filter(Boolean);
  if (!list.length) return html`<${Empty} icon="block" title="You haven't blocked anyone" text="People you block can't message you or add you. Your 4leaf blocks apply here too."/>`;
  return html`<h2 class="list-head">Blocked <span class="count">${list.length}</span></h2>
    <ul class="people">${list.map((u) => html`<${Person} key=${u.id} u=${u}>
      <button class="btn btn-ghost sm" onClick=${() => run(() => friends.unblock(u.id), "Unblocked")}>Unblock</button>
    <//>`)}</ul>`;
}

function AddFriend() {
  const s = useStore();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [results, setResults] = useState(null);
  useEffect(() => {
    const q = name.trim();
    if (q.length < 2) { setResults(null); return; }
    const t = setTimeout(() => friends.search(q).then(setResults, () => setResults([])), 300);
    return () => clearTimeout(t);
  }, [name]);
  const say = (r, who) => r === "friends" ? `You and ${who} are now friends.` : r === "already" ? `You've already sent ${who} a request.` : `Friend request sent to ${who}.`;
  const submit = async (e) => {
    e.preventDefault();
    const u = name.trim().replace(/^@/, "").toLowerCase();
    if (!u) return;
    if (u === s.me.username) return setMsg({ tone: "error", text: "That's you." });
    setBusy(true);
    try { setMsg({ tone: "success", text: say(await friends.addByName(u), "@" + u) }); setName(""); }
    catch (err) { setMsg({ tone: "error", text: err.message }); }
    setBusy(false);
  };
  const add = (u) => run(async () => setMsg({ tone: "success", text: say(await friends.add(u.id), displayName(u)) }));
  return html`<form class="add-friend" onSubmit=${submit}>
      <h2>Add Friend</h2>
      <p class="muted">Add friends by their username. It's the same username they use on 4leaf.</p>
      <div class=${"add-row" + (msg ? " " + msg.tone : "")}>
        <input class="input" value=${name} onInput=${(e) => { setName(e.target.value); setMsg(null); }} placeholder="Type a username"
          autocapitalize="none" spellcheck="false" aria-label="Username" aria-describedby="add-msg" maxLength="21"/>
        <button class=${"btn btn-sun" + (busy ? " busy" : "")} disabled=${!name.trim() || busy}>Send Friend Request</button>
      </div>
      <p id="add-msg" class=${"message " + (msg?.tone || "")} role=${msg?.tone === "error" ? "alert" : "status"}>${msg?.text || ""}</p>
    </form>
    ${results && html`<h2 class="list-head">People</h2>
      ${results.length ? html`<ul class="people">${results.map((u) => {
        const r = s.rel[u.id];
        return html`<${Person} key=${u.id} u=${{ ...s.users[u.id], ...u }}>
          ${!r ? html`<${Round} icon="userPlus" label=${`Add ${displayName(u)}`} tone="ok" onClick=${() => add(u)}/>`
            : html`<span class="muted small">${r.state === "friend" ? "Friends" : r.state === "outgoing" ? "Request sent" : "Wants to be friends"}</span>`}
        <//>`;
      })}</ul>` : html`<p class="muted">No one found. Check the spelling, or they may have turned off being found by search.</p>`}`}`;
}
