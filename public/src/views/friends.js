// Friends, friend requests, finding people, and search.
import { html, useState } from "../vendor/preact-htm.js";
import { store, useStore, friendList, requestCount, storiesByUser } from "../store.js";
import { go } from "../router.js";
import { ago } from "../lib/time.js";
import { matches, ringState } from "../lib/rules.js";
import { Avatar, Empty, toast, DemoTag } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { TopBar } from "../ui/topbar.js";
import { lastLine } from "./chats.js";

/** Add / Requested / Accept / Friends, for anyone who isn't you. */
export function RelButton({ id, compact }) {
  const s = useStore();
  const u = s.users[id];
  if (s.blocked[id]) return html`<button class="btn sm ghost" onClick=${() => { store.unblock(id); toast(`Unblocked ${u.name}`); }}>Unblock</button>`;
  if (s.friends[id]) return html`<span class="rel-pill"><${Icon} name="check" size=${16}/>${compact ? "" : "Friends"}</span>`;
  if (s.requests.incoming[id]) return html`<button class="btn sm primary" onClick=${() => { store.acceptRequest(id); toast(`You and ${u.name} are friends now`); }}>Accept</button>`;
  if (s.requests.outgoing[id]) return html`<button class="btn sm ghost" onClick=${() => store.cancelRequest(id)} aria-label=${`Cancel request to ${u.name}`}>Requested</button>`;
  return html`<button class="btn sm primary" onClick=${() => { store.sendRequest(id); toast(`Request saved. ${u.name} is a sample account and won't answer.`); }}><${Icon} name="userPlus" size=${16}/>Add</button>`;
}

const PersonRow = ({ u, sub, onOpen, children }) => html`<li class="row">
  <${Avatar} user=${u} size=${48}/>
  <button class="row-main row-link" onClick=${onOpen}><b>${u.name}</b><small>${sub ?? "@" + u.username}</small></button>
  ${children}
</li>`;

export function Friends({ tab = "" }) {
  const s = useStore();
  const [q, setQ] = useState("");
  const reqs = requestCount(s);
  const tabs = [["", "My friends"], ["requests", `Requests${reqs ? ` (${reqs})` : ""}`], ["add", "Add friends"]];
  const friends = friendList(s).filter((u) => matches(u, q)).sort((a, b) => a.name.localeCompare(b.name));
  const incoming = Object.entries(s.requests.incoming).filter(([id]) => !s.blocked[id]).map(([id, at]) => ({ u: s.users[id], at }));
  const outgoing = Object.entries(s.requests.outgoing).map(([id, at]) => ({ u: s.users[id], at }));
  const people = Object.values(s.users).filter((u) => !s.friends[u.id] && !s.blocked[u.id] && matches(u, q));

  return html`<section class="screen" aria-labelledby="friends-title">
    <${TopBar} title="Friends" id="friends-title"/>
    <div class="tabs" role="tablist" aria-label="Friends">
      ${tabs.map(([t, label]) => html`<button role="tab" aria-selected=${String(tab === t)} onClick=${() => go("#/friends" + (t ? "/" + t : ""))}>${label}</button>`)}
    </div>
    <div class="screen-body">
      ${tab !== "requests" && html`<label class="search-field"><${Icon} name="search" size=${18}/>
        <input placeholder=${tab === "add" ? "Search by name or @username" : "Search your friends"} value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Search"/></label>`}

      ${tab === "" && (friends.length ? html`<ul class="list">${friends.map((u) => html`<${PersonRow} u=${u} sub=${`Friends since ${new Date(s.friends[u.id]).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`} onOpen=${() => go(`#/u/${u.id}`)}>
          <button class="icon-btn" aria-label=${`Chat with ${u.name}`} onClick=${() => go(`#/chat/${u.id}`)}><${Icon} name="chat" size=${22}/></button><//>`)}</ul>`
        : q ? html`<${Empty} icon="search" title="No friends match that" text="Try another name, or look in Add friends."/>`
        : html`<${Empty} icon="friends" title="No friends yet" text="Find people and send them a request."><button class="btn primary" onClick=${() => go("#/friends/add")}>Add friends</button><//>`)}

      ${tab === "requests" && html`
        ${incoming.length ? html`<h2 class="section-title">Wants to be friends</h2><ul class="list">${incoming.map(({ u, at }) => html`<${PersonRow} u=${u} sub=${`@${u.username} · ${ago(at)}`} onOpen=${() => go(`#/u/${u.id}`)}>
            <button class="btn sm primary" onClick=${() => { store.acceptRequest(u.id); toast(`You and ${u.name} are friends now`); }}>Accept</button>
            <button class="icon-btn" aria-label=${`Decline ${u.name}`} onClick=${() => store.declineRequest(u.id)}><${Icon} name="x" size=${20}/></button><//>`)}</ul>`
          : html`<${Empty} icon="userPlus" title="No new requests" text="When someone adds you, they'll show up here."/>`}
        ${outgoing.length > 0 && html`<h2 class="section-title">Sent <${DemoTag}>Waiting<//></h2>
          <p class="fine">Sample accounts don't answer, so these stay pending.</p>
          <ul class="list">${outgoing.map(({ u, at }) => html`<${PersonRow} u=${u} sub=${`Sent ${ago(at)} ago`} onOpen=${() => go(`#/u/${u.id}`)}>
            <button class="btn sm ghost" onClick=${() => store.cancelRequest(u.id)}>Cancel</button><//>`)}</ul>`}`}

      ${tab === "add" && (people.length ? html`<h2 class="section-title">${q ? "Results" : "Quick add"} <${DemoTag}>Sample people<//></h2>
          <ul class="list">${people.map((u) => html`<${PersonRow} u=${u} sub=${s.requests.incoming[u.id] ? "Wants to be friends" : u.bio || "@" + u.username} onOpen=${() => go(`#/u/${u.id}`)}><${RelButton} id=${u.id}/><//>`)}</ul>`
        : html`<${Empty} icon="search" title=${q ? `No one called "${q}"` : "You've added everyone"} text=${q ? "Check the spelling, or search by @username." : "In demo mode there are only a few sample people to find."}/>`)}
    </div>
  </section>`;
}

/** Search friends, chats and people at once. */
export function Search() {
  const s = useStore();
  const [q, setQ] = useState("");
  const stories = storiesByUser(s);
  const friends = q ? friendList(s).filter((u) => matches(u, q)) : [];
  const people = q ? Object.values(s.users).filter((u) => !s.friends[u.id] && !s.blocked[u.id] && matches(u, q)) : [];
  return html`<section class="screen" aria-label="Search">
    <header class="topbar">
      <h1 class="sr-only">Search</h1>
      <button class="icon-btn" onClick=${() => history.back()} aria-label="Back"><${Icon} name="back"/></button>
      <label class="search-field grow"><${Icon} name="search" size=${18}/><input autofocus placeholder="Search friends and people" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Search"/></label>
    </header>
    <div class="screen-body">
      ${!q && html`<${Empty} icon="search" title="Find friends and chats" text="Search by name or @username."/>`}
      ${friends.length > 0 && html`<h2 class="section-title">Friends</h2><ul class="list">${friends.map((u) => {
        const line = lastLine(s, u.id);
        return html`<li class="row"><${Avatar} user=${u} size=${48} ring=${stories.has(u.id) ? ringState(stories.get(u.id), s.seen) : null}/>
          <button class="row-main row-link" onClick=${() => go(`#/chat/${u.id}`)}><b>${u.name}</b><small>${line ? `${line.label} · ${ago(line.at)}` : "@" + u.username}</small></button>
          <button class="icon-btn" aria-label=${`Snap ${u.name}`} onClick=${() => go(`#/camera?to=${u.id}`)}><${Icon} name="camera" size=${22}/></button></li>`;
      })}</ul>`}
      ${people.length > 0 && html`<h2 class="section-title">People <${DemoTag}>Sample<//></h2><ul class="list">${people.map((u) => html`<${PersonRow} u=${u} onOpen=${() => go(`#/u/${u.id}`)}><${RelButton} id=${u.id}/><//>`)}</ul>`}
      ${q && !friends.length && !people.length && html`<${Empty} icon="search" title="No results" text=${`Nothing matches "${q}".`}/>`}
    </div>
  </section>`;
}
