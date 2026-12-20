// Dialogs about people: someone's profile, picking friends (new DM, new group, add to group),
// and the quick switcher ("Find or start a chat").
import { html, useState, useEffect, useRef } from "../vendor/preact-htm.js";
import { useStore, friends, chats, convoList, isOnline, statusOf, loadNote, saveNote } from "../store.js";
import { go } from "../router.js";
import { Sheet, Avatar, signal, toast, confirmAction, Empty } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { displayName, convoTitle, bannerURL, siteName, ACTIVITY } from "../lib/format.js";
import { ConvoIcon } from "./sidebar.js";
import { Mood, openStatus } from "./status.js";

const profileSig = signal(null), pickerSig = signal(null), switcherSig = signal(false);
export const openProfile = (id) => id && profileSig.set(id);
/** mode "new": pick 1 friend for a DM or several for a group. mode "add": add friends to group `cid`. */
export const openPicker = (opts) => pickerSig.set(opts);
export const openSwitcher = () => switcherSig.set(true);

const matches = (u, q) => { q = q.trim().toLowerCase().replace(/^@/, ""); return !q || u.username.includes(q) || displayName(u).toLowerCase().includes(q); };
const run = async (fn, done) => { try { const r = await fn(); done?.(r); return r; } catch (e) { toast(e.message, "error"); } };

export async function messageUser(id) {
  const cid = await run(() => chats.openDM(id));
  if (cid) { profileSig.set(null); go("#/c/" + cid); }
}

// ---------- Profile ----------
export function ProfileHost() {
  const id = profileSig.use();
  const s = useStore();
  const [busy, setBusy] = useState(false);
  if (!id) return null;
  const u = s.users[id], me = id === s.user.id, rel = s.rel[id], blocked = s.blocked[id];
  const x = (!blocked && s.extras[id]) || {};
  const close = () => profileSig.set(null);
  const act = (fn) => async () => { setBusy(true); await run(fn); setBusy(false); };
  return html`<${Sheet} title=${displayName(u)} onClose=${close} small>
    <div class="profile" style=${x.accent ? `--pc:${x.accent}` : ""}>
      <div class="profile-banner" aria-hidden="true">${x.banner_path && html`<img src=${bannerURL(x.banner_path)} alt=""/>`}</div>
      <${Avatar} user=${u} size=${88} online=${isOnline(id)}/>
      <h3>${displayName(u)}</h3><p class="handle">@${u?.username}${isOnline(id) ? " · Online" : ""}</p>
      ${!blocked && html`<p class="profile-mood"><${Mood} id=${id} full/></p>`}
      ${me && html`<button class="btn btn-ghost sm" onClick=${() => { close(); openStatus(); }}>${statusOf(id) ? "Change status" : "Set a status"}</button>`}
      ${x.activity_kind && html`<p class="activity"><${Icon} name=${x.activity_kind === "listening" ? "music" : "game"} size=${16}/>${ACTIVITY[x.activity_kind]} <b>${x.activity_text}</b></p>`}
      ${u?.bio && html`<p class="bio">${u.bio}</p>`}
      ${x.links?.length > 0 && html`<ul class="profile-links">${x.links.map((l) => html`<li key=${l}><a href=${l} target="_blank" rel="noopener noreferrer nofollow"><${Icon} name="link" size=${14}/>${siteName(l)}</a></li>`)}</ul>`}
      ${rel?.state === "friend" && html`<p class="since"><${Icon} name="check" size=${14}/>Friends</p>`}
    </div>
    ${!me && !blocked && html`<${Note} id=${id}/>`}
    ${me ? html`<button class="btn btn-ghost btn-block" onClick=${() => { close(); go("#/settings"); }}>Edit profile</button>`
    : html`<div class="stack">
      ${!blocked && html`<button class="btn btn-sun btn-block" disabled=${busy} onClick=${() => messageUser(id)}><${Icon} name="chat" size=${18}/>Message</button>`}
      ${!blocked && !rel && html`<button class="btn btn-ghost btn-block" disabled=${busy} onClick=${act(async () => { const r = await friends.add(id); toast(r === "friends" ? "You're now friends" : "Friend request sent"); })}><${Icon} name="userPlus" size=${18}/>Add friend</button>`}
      ${rel?.state === "incoming" && html`<button class="btn btn-ghost btn-block" disabled=${busy} onClick=${act(() => friends.accept(id))}><${Icon} name="check" size=${18}/>Accept friend request</button>`}
      ${rel?.state === "outgoing" && html`<button class="btn btn-ghost btn-block" disabled=${busy} onClick=${act(() => friends.remove(id))}>Cancel friend request</button>`}
      ${rel?.state === "friend" && html`<button class="btn btn-ghost btn-block" disabled=${busy} onClick=${act(async () => {
        if (await confirmAction({ title: `Remove ${displayName(u)}?`, text: "You'll stay in any chats you share.", confirm: "Remove friend", danger: true })) await friends.remove(id);
      })}><${Icon} name="userMinus" size=${18}/>Remove friend</button>`}
      ${blocked ? html`<button class="btn btn-ghost btn-block" disabled=${busy} onClick=${act(() => friends.unblock(id))}>Unblock</button>`
        : html`<button class="btn btn-danger btn-block" disabled=${busy} onClick=${act(async () => {
          if (await confirmAction({ title: `Block ${displayName(u)}?`, text: "They can't message you or add you, and you won't see their messages. This also blocks them on 4leaf.", confirm: "Block", danger: true })) { await friends.block(id); toast("Blocked"); }
        })}><${Icon} name="block" size=${18}/>Block</button>`}
    </div>`}
  <//>`;
}

/** Your private note about someone: only you ever see it. Saved when you leave the box. */
function Note({ id }) {
  const s = useStore();
  useEffect(() => { loadNote(id); }, [id]);
  const saved = s.notes[id] ?? "";
  const [text, setText] = useState(null);
  const value = text ?? saved;
  const save = () => { if (text !== null && text.trim() !== saved) run(() => saveNote(id, text)); setText(null); };
  // Closing the profile (Escape, the X) removes the box without a blur: save what was typed then too.
  const latest = useRef(); latest.current = { text, saved };
  useEffect(() => () => { const l = latest.current; if (l.text !== null && l.text.trim() !== l.saved) saveNote(id, l.text).catch(() => {}); }, [id]);
  return html`<label class="note"><span class="note-label"><${Icon} name="note" size=${14}/>Note <span class="muted">· only you can see this</span></span>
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
    ${pool.length ? html`<ul class="pick-list" role="group" aria-label="Friends">${shown.map((u) => html`<li key=${u.id}>
      <label class="pick"><${Avatar} user=${u} size=${36}/><span class="pick-main"><b>${displayName(u)}</b><small>@${u.username}</small></span>
        <input type="checkbox" checked=${picked.includes(u.id)} onChange=${() => toggle(u.id)}/></label></li>`)}</ul>
      ${!shown.length && html`<p class="muted center">No friends match “${q}”.</p>`}`
    : html`<${Empty} icon="friends" title=${mode === "add" ? "Everyone's already here" : "No friends yet"} text=${mode === "add" ? "All your friends are in this group." : "Add friends first, then you can message them or start a group."}>
        ${mode === "new" && html`<button class="btn btn-sun" onClick=${() => { close(); go("#/friends/add"); }}>Add a friend</button>`}<//>`}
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
        <${Avatar} user=${u} size=${32}/><span class="pick-main"><b>${displayName(u)}</b><small>Start a chat · @${u.username}</small></span></button></li>`)}
    </ul>
    ${!convos.length && !people.length && html`<p class="muted center">${ql ? `Nothing matches “${q}”.` : "No chats yet."}</p>`}
    <p class="fine center">Tip: press Ctrl+K (⌘K on Mac) to open this anywhere.</p>
  <//>`;
}
