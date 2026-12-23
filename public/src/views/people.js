// People: someone's profile page, picking friends (new DM, new group, add to group),
// and the quick switcher ("Find or start a chat").
import { html, useState, useEffect, useRef } from "../vendor/preact-htm.js";
import { S, sb, useStore, friends, chats, convoList, isOnline, statusOf, loadNote, saveNote, dmOther, send, loadMessages } from "../store.js";
import { go, back } from "../router.js";
import { Sheet, Avatar, Tint, signal, toast, confirmAction, Empty } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { CLOUD, displayName, convoTitle, bannerURL, mediaURL, siteName, ACTIVITY } from "../lib/format.js";
import { ConvoIcon } from "./sidebar.js";
import { Mood, openStatus } from "./status.js";
import { CallButtons } from "./call.js";

const pickerSig = signal(null), switcherSig = signal(false);
export const openProfile = (id) => id && go("#/profile/" + id);
/** mode "new": pick 1 friend for a DM or several for a group. mode "add": add friends to group `cid`. */
export const openPicker = (opts) => pickerSig.set(opts);
export const openSwitcher = () => switcherSig.set(true);

const matches = (u, q) => { q = q.trim().toLowerCase().replace(/^@/, ""); return !q || u.username.includes(q) || displayName(u).toLowerCase().includes(q); };
const run = async (fn, done) => { try { const r = await fn(); done?.(r); return r; } catch (e) { toast(e.message, "error"); } };

export async function messageUser(id) {
  const cid = await run(() => chats.openDM(id));
  if (cid) go("#/c/" + cid);
}

// ---------- Profile ----------
/** Someone's profile, as a page of its own: "#/profile/<id>" */
export function ProfilePage({ id }) {
  const s = useStore();
  const [busy, setBusy] = useState(false), [roles, setRoles] = useState([]);
  // 4leaf's role badges, given in its moderator panel
  useEffect(() => {
    let here = true; setRoles([]);
    sb.from("user_roles").select("roles(*)").eq("user_id", id).then(({ data }) => here && setRoles((data || []).map((x) => x.roles).sort((a, b) => a.created_at.localeCompare(b.created_at))), () => {});
    return () => { here = false; };
  }, [id]);
  const u = s.users[id], me = id === s.user.id, rel = s.rel[id], blocked = s.blocked[id];
  const leave = html`<button class="icon-btn hero-back" onClick=${() => back("#/")} aria-label="Back" title="Back"><${Icon} name="back"/></button>`;
  if (!u) return html`<section class="page">${leave}<${Empty} title="Profile not found" text="They may have deleted their account, or you don't share a chat with them."/></section>`;
  const x = (!blocked && s.extras[id]) || {};
  const act = (fn) => async () => { setBusy(true); await run(fn); setBusy(false); };
  const dm = convoList().find((c) => c.kind === "dm" && c.members.includes(id));
  const shared = me ? [] : convoList().filter((c) => c.kind === "group" && c.members.includes(id));
  const listening = x.activity_kind === "listening";
  // "Listening to" is already written for them, so drop a "to" they typed as well.
  const doing = x.activity_kind && (listening ? x.activity_text.replace(/^to\s+/i, "") : x.activity_text);
  const about = (!blocked && statusOf(id)) || doing || u.bio || x.links?.length > 0;
  return html`<section class="page profile-page" aria-label=${displayName(u)}>
    <header class=${"hero" + (x.accent && !x.banner_path ? " flat" : "")} style=${x.accent ? `--pc:${x.accent}` : ""}>
      <div class=${"hero-bg" + (x.banner_path ? "" : " plain")} aria-hidden="true">${x.banner_path ? html`<img src=${bannerURL(x.banner_path)} alt=""/>` : !x.accent && html`<${Tint} user=${u}/>`}</div>
      ${leave}
      <span class=${roles.length ? "role-ring look-" + roles[0].look : ""}><${Avatar} user=${u} size=${136} online=${isOnline(id)}/></span>
      <div class="hero-text"><h1>${displayName(u)}</h1><p><span>@${u.username}</span>${isOnline(id) && html`<span>Online</span>`}${rel?.state === "friend" && html`<span>Friends</span>`}</p>
        ${roles.length > 0 && html`<div class="role-list">${roles.map((r, i) => html`<span key=${r.id} class=${`role look-${r.look}` + (i ? "" : " top")}>${r.name}</span>`)}</div>`}</div>
    </header>
    <div class="hero-actions">
      ${me ? html`<button class="btn btn-sun" onClick=${() => go("#/settings")}>Edit profile</button>
        <button class="btn btn-ghost" onClick=${openStatus}>${statusOf(id) ? "Change status" : "Set a status"}</button>`
      : blocked ? html`<button class="btn btn-ghost" disabled=${busy} onClick=${act(() => friends.unblock(id))}>Unblock</button>`
      : html`<button class="btn btn-sun" disabled=${busy} onClick=${() => messageUser(id)}>Message</button>
        ${dm && html`<${CallButtons} c=${dm}/>`}
        ${!rel && html`<button class="btn btn-ghost" disabled=${busy} onClick=${act(async () => { const r = await friends.add(id); toast(r === "friends" ? "You're now friends" : "Friend request sent"); })}><${Icon} name="userPlus" size=${18}/>Add friend</button>`}
        ${rel?.state === "incoming" && html`<button class="btn btn-ghost" disabled=${busy} onClick=${act(() => friends.accept(id))}><${Icon} name="check" size=${18}/>Accept friend request</button>`}
        ${rel?.state === "outgoing" && html`<button class="btn btn-ghost" disabled=${busy} onClick=${act(() => friends.remove(id))}>Cancel friend request</button>`}`}
    </div>
    <div class="profile-grid">
      ${about && html`<div class="card about"><h2>About</h2>
        ${!blocked && statusOf(id) && html`<p class="profile-mood"><${Mood} id=${id}/></p>`}
        ${doing && html`<p class="activity"><${Icon} name=${listening ? "music" : "game"} size=${18}/><span>${ACTIVITY[x.activity_kind]} <b>${doing}</b></span></p>`}
        ${u.bio && html`<p class="bio">${u.bio}</p>`}
        ${x.links?.length > 0 && html`<ul class="profile-links">${x.links.map((l) => html`<li key=${l}><a href=${l} target="_blank" rel="noopener noreferrer nofollow"><${Icon} name="link" size=${14}/>${siteName(l)}</a></li>`)}</ul>`}
      </div>`}
      ${!me && !blocked && html`<div class="card"><${Note} id=${id}/></div>`}
      ${shared.length > 0 && html`<div class="card"><h2>Groups together</h2><ul class="pick-list">${shared.map((c) => html`<li key=${c.id}><a class="pick" href=${"#/c/" + c.id}>
        <${ConvoIcon} c=${c} size=${40}/><span class="pick-main"><b>${convoTitle(c, s.users, s.user.id)}</b><small>${c.members.length} people</small></span></a></li>`)}</ul></div>`}
    </div>
    ${!me && !blocked && html`<div class="profile-end">
      ${rel?.state === "friend" && html`<button class="btn btn-ghost sm" disabled=${busy} onClick=${act(async () => {
        if (await confirmAction({ title: `Remove ${displayName(u)}?`, text: "You'll stay in any chats you share.", confirm: "Remove friend", danger: true })) await friends.remove(id);
      })}><${Icon} name="userMinus" size=${16}/>Remove friend</button>`}
      <button class="btn btn-danger sm" disabled=${busy} onClick=${act(async () => {
        if (await confirmAction({ title: `Block ${displayName(u)}?`, text: "They can't message you or add you, and you won't see their messages. This also blocks them on 4leaf.", confirm: "Block", danger: true })) { await friends.block(id); toast("Blocked"); }
      })}><${Icon} name="block" size=${16}/>Block</button></div>`}
  </section>`;
}

/** Your private note about someone: only you ever see it. Saved when you leave the box. */
function Note({ id }) {
  const s = useStore();
  useEffect(() => { loadNote(id); }, [id]);
  const saved = s.notes[id] ?? "";
  const [text, setText] = useState(null);
  const value = text ?? saved;
  const save = () => { if (text !== null && text.trim() !== saved) run(() => saveNote(id, text)); setText(null); };
  // Leaving the profile removes the box without a blur: save what was typed then too.
  const latest = useRef(); latest.current = { text, saved };
  useEffect(() => () => { const l = latest.current; if (l.text !== null && l.text.trim() !== l.saved) saveNote(id, l.text).catch(() => {}); }, [id]);
  return html`<label class="note"><span class="note-label">Note, only you can see it</span>
    <textarea class="input" rows="2" maxLength="500" value=${value} placeholder="Add a note" onInput=${(e) => setText(e.target.value)} onBlur=${save}/></label>`;
}

// ---------- Pick friends ----------
export function PickerHost() {
  const opts = pickerSig.use();
  if (!opts) return null;
  return html`<${Picker} key=${opts.mode + (opts.cid || "")} ...${opts}/>`;
}
function Picker({ mode, cid }) {
  const s = useStore();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const inGroup = new Set(cid ? s.convos[cid]?.members : []);
  const room = 10 - (cid ? inGroup.size : 1); // groups hold 10 people, you included
  const pool = Object.entries(s.rel).filter(([id, r]) => r.state === "friend" && !s.blocked[id] && s.users[id] && !inGroup.has(id)).map(([id]) => s.users[id])
    .sort((a, b) => displayName(a).localeCompare(displayName(b)));
  const shown = pool.filter((u) => matches(u, q));
  const toggle = (id) => setPicked((p) => p.includes(id) ? p.filter((x) => x !== id) : p.length >= room ? (toast(`Groups hold 10 people at most.`), p) : [...p, id]);
  const close = () => pickerSig.set(null);
  const submit = async () => {
    setBusy(true);
    if (mode === "add") await run(() => chats.addMembers(cid, picked), () => { close(); toast("Added to the group"); });
    else if (picked.length === 1) { await messageUser(picked[0]); close(); }
    else await run(() => chats.createGroup(picked, name), (id) => { close(); go("#/c/" + id); });
    setBusy(false);
  };
  const label = mode === "add" ? "Add to group" : picked.length > 1 ? "Create group" : "Message";
  return html`<${Sheet} title=${mode === "add" ? "Add friends" : "New message"} onClose=${close}
    footer=${html`<button class="btn btn-sun btn-block" disabled=${!picked.length || busy} onClick=${submit}>${label}${picked.length > 1 ? ` (${picked.length})` : ""}</button>`}>
    <p class="sheet-text">${mode === "add" ? `You can add ${room} more.` : "Pick one friend for a direct message, or up to 9 for a group chat."}</p>
    <input class="input" type="search" placeholder="Search your friends" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Search your friends" autofocus/>
    ${mode === "new" && picked.length > 1 && html`<input class="input mt" placeholder="Group name (optional)" maxLength="60" value=${name} onInput=${(e) => setName(e.target.value)} aria-label="Group name"/>`}
    ${pool.length ? html`<ul class="pick-list" aria-label="Friends">${shown.map((u) => html`<li key=${u.id}>
      <label class="pick"><${Avatar} user=${u} size=${36}/><span class="pick-main"><b>${displayName(u)}</b><small>@${u.username}</small></span>
        <input type="checkbox" checked=${picked.includes(u.id)} onChange=${() => toggle(u.id)}/></label></li>`)}</ul>
      ${!shown.length && html`<p class="muted center">No friends match “${q}”.</p>`}`
    : html`<${Empty} title=${mode === "add" ? "Everyone's already here" : "No friends yet"} text=${mode === "add" ? "All your friends are in this group." : "Add friends first, then you can message them or start a group."}>
        ${mode === "new" && html`<button class="btn btn-sun" onClick=${() => { close(); go("#/friends/add"); }}>Add a friend</button>`}<//>`}
  <//>`;
}

// ---------- Forward a message ----------
const forwardSig = signal(null); // the message
export const openForward = (m) => forwardSig.set(m);
export function ForwardHost() {
  const m = forwardSig.use();
  return m ? html`<${Forward} key=${m.id} m=${m} onClose=${() => forwardSig.set(null)}/>` : null;
}
/** The file itself, to attach again: every message needs its own copy, or deleting one would break the other. */
async function fileOf(m) {
  const url = m.media_kind === "image" ? `${CLOUD}/image/upload/${m.media_path}` : mediaURL(m.media_path, m.media_kind);
  const blob = await fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject()), () => Promise.reject()).catch(() => { throw new Error("Couldn't get that file. It may have been deleted."); });
  return new File([blob], "forwarded", { type: blob.type });
}
function Forward({ m, onClose }) {
  const s = useStore();
  const [q, setQ] = useState(""), [picked, setPicked] = useState([]), [busy, setBusy] = useState(false);
  const all = Object.values(s.convos).filter((c) => !s.blocked[dmOther(c)]).sort((a, b) => b.last_message_at.localeCompare(a.last_message_at));
  const dmWith = new Set(all.map(dmOther));
  const rows = [
    ...all.map((c) => ({ id: c.id, title: convoTitle(c, s.users, s.user.id), sub: c.kind === "channel" ? s.topics[c.topic_id]?.name || "Topic" : c.kind === "group" ? `${c.members.length} people` : "@" + (s.users[dmOther(c)]?.username || ""), pic: html`<${ConvoIcon} c=${c} size=${36}/>` })),
    ...Object.entries(s.rel).filter(([id, r]) => r.state === "friend" && !dmWith.has(id) && !s.blocked[id] && s.users[id])
      .map(([id]) => ({ id, friend: true, title: displayName(s.users[id]), sub: "@" + s.users[id].username, pic: html`<${Avatar} user=${s.users[id]} size=${36}/>` })),
  ];
  const ql = q.trim().toLowerCase().replace(/^@/, "");
  const shown = rows.filter((r) => !ql || (r.title + " " + r.sub).toLowerCase().includes(ql));
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 5 ? (toast("Pick up to 5 chats at a time."), p) : [...p, id]));
  const submit = async () => {
    setBusy(true);
    try {
      const files = m.media_path ? [await fileOf(m)] : [];
      const missed = [];
      for (const r of rows.filter((x) => picked.includes(x.id))) {
        try {
          const cid = r.friend ? await chats.openDM(r.id) : r.id;
          if (!S.msgs[cid]) await loadMessages(cid);
          if ((await send(cid, { text: m.body || "", files })).some((x) => x.pending)) throw new Error();
        } catch { missed.push(r.title); }
      }
      if (missed.length) toast(`Couldn't send to ${missed.join(", ")}`, "error"); else toast("Forwarded");
      onClose();
    } catch (e) { toast(e.message, "error"); setBusy(false); }
  };
  return html`<${Sheet} title="Forward to" onClose=${onClose}
    footer=${html`<button class=${"btn btn-sun btn-block" + (busy ? " busy" : "")} disabled=${!picked.length || busy} onClick=${submit}>${picked.length > 1 ? `Send to ${picked.length} chats` : "Send"}</button>`}>
    <input class="input" type="search" placeholder="Search chats and friends" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Search chats and friends"/>
    <ul class="pick-list" aria-label="Chats">${shown.map((r) => html`<li key=${r.id}><label class="pick">${r.pic}<span class="pick-main"><b>${r.title}</b><small>${r.sub}</small></span>
      <input type="checkbox" checked=${picked.includes(r.id)} onChange=${() => toggle(r.id)}/></label></li>`)}</ul>
    ${!shown.length && html`<p class="muted center">${ql ? `Nothing matches “${q}”.` : "No chats yet."}</p>`}
  <//>`;
}

// ---------- Quick switcher ----------
export function SwitcherHost() {
  const open = switcherSig.use();
  useEffect(() => {
    const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); switcherSig.set(true); } };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  return open ? html`<${Switcher}/>` : null;
}
function Switcher() {
  const s = useStore();
  const [q, setQ] = useState("");
  const close = () => switcherSig.set(false);
  const ql = q.trim().toLowerCase();
  const all = Object.values(s.convos).sort((a, b) => b.last_message_at.localeCompare(a.last_message_at));
  const convos = all.filter((c) => !ql || (convoTitle(c, s.users, s.user.id) + " " + (s.topics[c.topic_id]?.name || "")).toLowerCase().includes(ql)).slice(0, 8);
  const dmWith = new Set(convoList().filter((c) => c.kind === "dm").map((c) => c.members.find((id) => id !== s.user.id)));
  const people = ql ? Object.entries(s.rel).filter(([id, r]) => r.state === "friend" && !dmWith.has(id) && s.users[id] && matches(s.users[id], q)).map(([id]) => s.users[id]).slice(0, 5) : [];
  const first = useRef();
  const open = (fn) => { close(); fn(); };
  return html`<${Sheet} title="Find or start a chat" onClose=${close}>
    <input class="input" type="search" placeholder="Search chats and friends" value=${q} autofocus aria-label="Search chats and friends"
      onInput=${(e) => setQ(e.target.value)} onKeyDown=${(e) => { if (e.key === "Enter") first.current?.click(); }}/>
    <ul class="pick-list">
      ${convos.map((c, i) => html`<li key=${c.id}><button class="pick" ref=${i === 0 ? first : undefined} onClick=${() => open(() => go("#/c/" + c.id))}>
        <${ConvoIcon} c=${c} size=${32}/><span class="pick-main"><b>${convoTitle(c, s.users, s.user.id)}</b><small>${c.kind === "channel" ? `Chat in ${s.topics[c.topic_id]?.name || "a topic"}` : c.kind === "group" ? `Group · ${c.members.length} members` : "Direct message"}</small></span></button></li>`)}
      ${people.map((u, i) => html`<li key=${u.id}><button class="pick" ref=${!convos.length && i === 0 ? first : undefined} onClick=${() => open(() => messageUser(u.id))}>
        <${Avatar} user=${u} size=${32}/><span class="pick-main"><b>${displayName(u)}</b><small>@${u.username}</small></span></button></li>`)}
    </ul>
    ${!convos.length && !people.length && html`<p class="muted center">${ql ? `Nothing matches “${q}”.` : "No chats yet."}</p>`}
    <p class="fine center mt key-tip">Tip: press Ctrl+K (⌘K on Mac) to open this anywhere.</p>
  <//>`;
}
