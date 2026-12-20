// Topics: Discord-style spaces with several chats. The icon rail, the topic's chat list, and its dialogs
// (make a topic, invite people, edit, new chat) and the page an invite link opens.
import { html, useState, useEffect } from "../vendor/preact-htm.js";
import { useStore, topics, topicList, topicChats, topicUnread, homeUnread, inviteLink } from "../store.js";
import { go } from "../router.js";
import { Sheet, Avatar, Empty, signal, toast, confirmAction } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { leafURL } from "../leaf.js";
import { displayName } from "../lib/format.js";

const dialog = signal(null); // { mode: "create" | "menu" | "invite" | "edit" | "chat" | "rename", tid?, cid? }
export const openTopic = (opts) => dialog.set(opts);
const close = () => dialog.set(null);
const run = async (fn) => { try { return await fn(); } catch (e) { toast(e.message, "error"); } };

const ICONS = ["💘", "🎮", "📚", "🎵", "⚽", "🍕", "🎨", "💬", "🔥", "🌙", "🎬", "✈️", "💼", "🐶", "🌿", "😂"];
const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase();

/** A topic's picture: its emoji, or the first letters of its name. */
export function TopicBadge({ t, size = 44 }) {
  return html`<span class="topic-badge" style=${`--s:${size}px`} aria-hidden="true">${t?.icon || initials(t?.name || "?")}</span>`;
}

// Remembers the chat you last had open in each topic, so going back to a topic returns there.
let last = {};
try { last = JSON.parse(localStorage.getItem("4dm:lastChat") || "{}"); } catch {}
export function rememberChat(tid, cid) {
  last[tid] = cid;
  try { localStorage.setItem("4dm:lastChat", JSON.stringify(last)); } catch {}
}
export const topicStart = (tid) => {
  const chats = topicChats(tid);
  return chats.find((c) => c.id === last[tid])?.id || chats[0]?.id;
};

// ---------- The icon rail ----------
export function Rail({ topic }) {
  const s = useStore();
  const home = homeUnread() + Object.values(s.rel).filter((r) => r.state === "incoming").length;
  return html`<nav class="rail" aria-label="Topics">
    <a href=${leafURL()} class="rail-item leaf" aria-label="Back to 4leaf" title="Back to 4leaf">
      <span class="topic-badge leaf" aria-hidden="true"><${Icon} name="clover" size=${26}/></span><span class="rail-label" aria-hidden="true">4leaf</span>
    </a>
    <a href="#/" class=${"rail-item" + (!topic ? " on" : "")} aria-current=${!topic ? "page" : undefined}
      aria-label=${`Direct messages${home ? `, ${home} unread` : ""}`} title="Direct messages">
      <span class="topic-badge home" aria-hidden="true"><${Icon} name="chat" size=${24} fill=${!topic}/></span>
      ${home > 0 && html`<span class="badge rail-badge" aria-hidden="true">${home > 99 ? "99+" : home}</span>`}
    </a>
    <hr/>
    ${topicList().map((t) => {
      const n = topicUnread(t.id), on = topic === t.id;
      return html`<a key=${t.id} href=${"#/t/" + t.id} class=${"rail-item" + (on ? " on" : "") + (n ? " unread" : "")}
        aria-current=${on ? "page" : undefined} aria-label=${`${t.name}${n ? `, ${n} unread` : ""}`} title=${t.name}>
        <${TopicBadge} t=${t}/>${n > 0 && html`<span class="badge rail-badge" aria-hidden="true">${n > 99 ? "99+" : n}</span>`}
      </a>`;
    })}
    <button class="rail-item add" onClick=${() => openTopic({ mode: "create" })} aria-label="Make or join a topic" title="Make or join a topic">
      <span class="topic-badge" aria-hidden="true"><${Icon} name="plus" size=${22}/></span>
    </button>
  </nav>`;
}

// ---------- A topic's chat list (the middle column) ----------
export function TopicSide({ t, active }) {
  const s = useStore();
  const chats = topicChats(t.id);
  return html`
    <div class="side-top">
      <h1><button class="topic-head" onClick=${() => openTopic({ mode: "menu", tid: t.id })} aria-label=${`${t.name}, topic options`}>
        <span>${t.icon ? t.icon + " " : ""}${t.name}</span><${Icon} name="down" size=${18}/>
      </button></h1>
    </div>
    <div class="side-scroll">
      <button class="side-link" onClick=${() => openTopic({ mode: "invite", tid: t.id })}><${Icon} name="userPlus"/><span>Invite people</span></button>
      <div class="side-head"><h2>Chats</h2>
        <button class="icon-btn sm" onClick=${() => openTopic({ mode: "chat", tid: t.id })} aria-label="New chat" title="New chat"><${Icon} name="plus" size=${18}/></button>
      </div>
      <ul class="convo-list">${chats.map((c) => html`<li key=${c.id}>
        <a href=${"#/c/" + c.id} class=${"convo chan" + (active === c.id ? " on" : "") + (c.unread ? " unread" : "")} aria-current=${active === c.id ? "page" : undefined}>
          <${Icon} name="hash" size=${20} fill=${active === c.id}/><span class="convo-main"><b>${c.name}</b></span>
          ${s.calls[c.id] && html`<span class="convo-call" title="Call in progress"><${Icon} name="phone" size=${16}/><span class="sr-only">, call in progress</span></span>`}
          ${c.unread > 0 && html`<span class="badge"><span aria-hidden="true">${c.unread > 99 ? "99+" : c.unread}</span><span class="sr-only">, ${c.unread} unread</span></span>`}
        </a></li>`)}</ul>
      <p class="side-note">${t.members.length} ${t.members.length === 1 ? "member" : "members"}</p>
    </div>`;
}

// ---------- Dialogs ----------
export function TopicHost() {
  const d = dialog.use();
  const s = useStore();
  if (!d) return null;
  const t = d.tid && s.topics[d.tid];
  if (d.mode !== "create" && !t) return null; // the topic went away while the dialog was open
  if (d.mode === "create") return html`<${CreateTopic}/>`;
  if (d.mode === "menu") return html`<${TopicMenu} t=${t}/>`;
  if (d.mode === "invite") return html`<${Invite} t=${t}/>`;
  if (d.mode === "edit") return html`<${EditTopic} t=${t}/>`;
  if (d.mode === "chat") return html`<${ChatName} t=${t}/>`;
  if (d.mode === "rename") return html`<${ChatName} t=${t} c=${s.convos[d.cid]}/>`;
  return null;
}

function IconPicker({ value, onPick }) {
  return html`<fieldset class="icon-pick"><legend>Icon</legend>
    <label class=${!value ? "on" : ""}><input type="radio" name="ticon" checked=${!value} onChange=${() => onPick("")}/><span aria-hidden="true">Aa</span><span class="sr-only">Letters of the name</span></label>
    ${ICONS.map((e) => html`<label class=${value === e ? "on" : ""}><input type="radio" name="ticon" checked=${value === e} onChange=${() => onPick(e)}/><span>${e}</span></label>`)}
  </fieldset>`;
}

function CreateTopic() {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("💬");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const create = async (e) => {
    e.preventDefault(); setBusy(true);
    const tid = await run(() => topics.create(name, icon));
    setBusy(false);
    if (tid) { close(); go("#/t/" + tid); }
  };
  const join = (e) => {
    e.preventDefault();
    const code = link.trim().match(/([0-9a-f]{12})\s*$/i)?.[1];
    if (!code) return toast("That doesn't look like a 4dm invite link.", "error");
    close(); go("#/join/" + code.toLowerCase());
  };
  return html`<${Sheet} title="Make a topic" onClose=${close}>
    <p class="sheet-text">A topic is a space for one subject, with as many chats as you like inside. Only people you invite can see it.</p>
    <form class="form" onSubmit=${create}>
      <div class="field"><label for="tname">Topic name</label>
        <input id="tname" class="input" value=${name} maxLength="40" placeholder="Crushes" onInput=${(e) => setName(e.target.value)} autofocus required/></div>
      <${IconPicker} value=${icon} onPick=${setIcon}/>
      <button class=${"btn btn-sun btn-block" + (busy ? " busy" : "")} disabled=${busy || !name.trim()}>Make topic</button>
    </form>
    <form class="form join-form" onSubmit=${join}>
      <div class="field"><label for="tlink">Got an invite link?</label>
        <span class="row-input"><input id="tlink" class="input" value=${link} placeholder="https://4dm.pages.dev/#/join/…" onInput=${(e) => setLink(e.target.value)}/>
        <button class="btn btn-ghost" disabled=${!link.trim()}>Join</button></span></div>
    </form>
  <//>`;
}

function EditTopic({ t }) {
  const [name, setName] = useState(t.name);
  const [icon, setIcon] = useState(t.icon || "");
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    if (await run(async () => { await topics.edit(t.id, name, icon); return true; })) close();
    setBusy(false);
  };
  return html`<${Sheet} title="Edit topic" onClose=${close}>
    <form class="form" onSubmit=${save}>
      <div class="field"><label for="ename">Topic name</label>
        <input id="ename" class="input" value=${name} maxLength="40" onInput=${(e) => setName(e.target.value)} autofocus required/></div>
      <${IconPicker} value=${icon} onPick=${setIcon}/>
      <button class=${"btn btn-sun btn-block" + (busy ? " busy" : "")} disabled=${busy || !name.trim()}>Save</button>
    </form>
  <//>`;
}

/** New chat in a topic, or (with `c`) rename one. */
function ChatName({ t, c }) {
  const [name, setName] = useState(c?.name || "");
  const [busy, setBusy] = useState(false);
  const slug = name.trim().replace(/^#/, "").trim().toLowerCase().replace(/\s+/g, "-").slice(0, 40);
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    if (c) { if (await run(async () => { await topics.renameChat(c.id, name); return true; })) close(); }
    else { const cid = await run(() => topics.createChat(t.id, name)); if (cid) { close(); go("#/c/" + cid); } }
    setBusy(false);
  };
  return html`<${Sheet} title=${c ? "Rename chat" : `New chat in ${t.name}`} onClose=${close} small>
    <form class="form" onSubmit=${save}>
      <div class="field"><label for="cname">Chat name</label>
        <span class="hash-input"><${Icon} name="hash" size=${18}/><input id="cname" class="input" value=${name} maxLength="40" placeholder="advice"
          onInput=${(e) => setName(e.target.value)} autofocus required aria-describedby="cname-msg"/></span>
        <p class="field-msg" id="cname-msg">${slug ? html`It'll be called <b>#${slug}</b>.` : "Lowercase, with dashes instead of spaces."}</p></div>
      <button class=${"btn btn-sun btn-block" + (busy ? " busy" : "")} disabled=${busy || !slug}>${c ? "Save" : "Make chat"}</button>
    </form>
  <//>`;
}

function TopicMenu({ t }) {
  const s = useStore();
  const owner = t.owner_id === s.user.id;
  const leave = async () => {
    const lastOne = t.members.length <= 1;
    if (!(await confirmAction({ title: `Leave ${t.name}?`, confirm: "Leave topic", danger: true,
      text: lastOne ? "You're the last one here, so the topic and all its chats will be deleted." : "You won't see its chats unless someone invites you back." }))) return;
    if (await run(async () => { await topics.leave(t.id); return true; })) { close(); go("#/"); }
  };
  return html`<${Sheet} title=${t.name} onClose=${close} small>
    <div class="topic-card"><${TopicBadge} t=${t} size=${64}/><p>${t.members.length} ${t.members.length === 1 ? "member" : "members"}</p></div>
    <div class="stack">
      <button class="btn btn-sun btn-block" onClick=${() => openTopic({ mode: "invite", tid: t.id })}><${Icon} name="userPlus" size=${18}/>Invite people</button>
      <button class="btn btn-ghost btn-block" onClick=${() => openTopic({ mode: "chat", tid: t.id })}><${Icon} name="hash" size=${18}/>New chat</button>
      ${owner && html`<button class="btn btn-ghost btn-block" onClick=${() => openTopic({ mode: "edit", tid: t.id })}><${Icon} name="edit" size=${18}/>Edit name and icon</button>`}
      <button class="btn btn-danger btn-block" onClick=${leave}><${Icon} name="logout" size=${18}/>Leave topic</button>
    </div>
  <//>`;
}

function Invite({ t }) {
  const s = useStore();
  const [busy, setBusy] = useState(null);
  const [q, setQ] = useState("");
  useEffect(() => { if (!t.invite_code) run(() => topics.invite(t.id)); }, [t.id]);
  const link = t.invite_code ? inviteLink(t.invite_code) : "";
  const inTopic = new Set(t.members);
  const pool = Object.entries(s.rel).filter(([id, r]) => r.state === "friend" && !s.blocked[id] && s.users[id] && !inTopic.has(id))
    .map(([id]) => s.users[id]).filter((u) => !q.trim() || (u.username + " " + displayName(u)).toLowerCase().includes(q.trim().toLowerCase().replace(/^@/, "")))
    .sort((a, b) => displayName(a).localeCompare(displayName(b)));
  const copy = () => navigator.clipboard.writeText(link).then(() => toast("Invite link copied"), () => toast("Couldn't copy. Select the link and copy it.", "error"));
  const share = () => navigator.share({ title: `Join ${t.name} on 4dm`, url: link }).catch(() => {});
  const reset = async () => {
    if (await confirmAction({ title: "Reset the invite link?", text: "The old link stops working. People already in the topic stay.", confirm: "Reset link" })) {
      if (await run(() => topics.resetInvite(t.id))) toast("New invite link made");
    }
  };
  const add = async (u) => { setBusy(u.id); if ((await run(async () => { await topics.add(t.id, [u.id]); return true; }))) toast(`Added ${displayName(u)}`); setBusy(null); };
  return html`<${Sheet} title=${`Invite people to ${t.name}`} onClose=${close}>
    <div class="field"><label for="ilink">Invite link</label>
      <span class="row-input"><input id="ilink" class="input" readOnly value=${link || "Making a link…"} onFocus=${(e) => e.target.select()}/>
      <button class="btn btn-sun" onClick=${copy} disabled=${!link}><${Icon} name="copy" size=${16}/>Copy</button></span>
      <p class="field-msg">Anyone with this link can join.${t.owner_id === s.user.id ? html` <button class="link" onClick=${reset}>Reset link</button>` : ""}</p>
      ${navigator.share && link && html`<button class="btn btn-ghost btn-block" onClick=${share}><${Icon} name="share" size=${16}/>Share link</button>`}
    </div>
    <h3 class="list-head">Add friends</h3>
    <input class="input" type="search" placeholder="Search your friends" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Search your friends"/>
    ${pool.length ? html`<ul class="pick-list">${pool.map((u) => html`<li key=${u.id} class="pick">
      <${Avatar} user=${u} size=${36}/><span class="pick-main"><b>${displayName(u)}</b><small>@${u.username}</small></span>
      <button class="btn btn-ghost sm" disabled=${busy === u.id} onClick=${() => add(u)} aria-label=${`Add ${displayName(u)}`}>Add</button></li>`)}</ul>`
      : html`<p class="muted center">${q.trim() ? `No friends match “${q}”.` : "All your friends are already here. Share the link to invite others."}</p>`}
  <//>`;
}

// ---------- Opened from an invite link ----------
export function JoinPage({ code }) {
  const [p, setP] = useState(undefined); // undefined: loading, null: link doesn't work
  const [busy, setBusy] = useState(false);
  useEffect(() => { topics.preview(code).then(setP, () => setP(null)); }, [code]);
  useEffect(() => { if (p?.joined) go("#/t/" + p.id); }, [p]);
  const join = async () => {
    setBusy(true);
    const tid = await run(() => topics.join(code));
    setBusy(false);
    if (tid) { toast(`You joined ${p.name}`); go("#/t/" + tid); }
  };
  if (p === undefined) return html`<section class="page center-page" aria-busy="true"><span class="spinner" aria-label="Loading invite"/></section>`;
  if (!p) return html`<section class="page"><${Empty} icon="link" title="This invite doesn't work" text="It may have been reset or the topic deleted. Ask for a new link.">
    <button class="btn btn-sun" onClick=${() => go("#/")}>Back to chats</button><//></section>`;
  return html`<section class="page center-page">
    <div class="invite-card">
      <${TopicBadge} t=${p} size=${80}/>
      <p class="muted">You've been invited to</p>
      <h1>${p.name}</h1>
      <p class="muted">${p.members} ${p.members === 1 ? "member" : "members"}</p>
      <button class=${"btn btn-sun btn-block" + (busy ? " busy" : "")} disabled=${busy} onClick=${join} autofocus>Join topic</button>
      <button class="btn btn-ghost btn-block" onClick=${() => go("#/")}>No thanks</button>
    </div>
  </section>`;
}
