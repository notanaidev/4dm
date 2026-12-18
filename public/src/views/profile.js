// Your profile (with editing), other people's profiles, and settings.
import { html, useState } from "../vendor/preact-htm.js";
import { store, useStore, friendList, storiesByUser } from "../store.js";
import { go } from "../router.js";
import { left } from "../lib/time.js";
import { ringState, usernameProblem } from "../lib/rules.js";
import { SAMPLE_USERS } from "../lib/seed.js";
import { EMOJI, HUES } from "../lib/looks.js";
import { Avatar, Empty, Field, Sheet, Toggle, Segmented, toast, confirmAction, DemoTag } from "../ui/kit.js";
import { MediaView } from "../ui/media.js";
import { Icon } from "../ui/icons.js";
import { TopBar } from "../ui/topbar.js";
import { openStories } from "./stories.js";
import { RelButton } from "./friends.js";


export function MyProfile() {
  const s = useStore();
  const [editing, setEditing] = useState(false);
  const mine = storiesByUser(s).get(s.me.id) || [];
  const ring = mine.length ? ringState(mine, Object.fromEntries(mine.map((i) => [i.id, 1]))) : null;
  const share = () => navigator.clipboard?.writeText(`@${s.me.username}`).then(() => toast("Username copied"), () => toast("Couldn't copy", "error"));

  return html`<section class="screen" aria-labelledby="me-title">
    <${TopBar} title="Profile" id="me-title" noAvatar>
      <button class="icon-btn" onClick=${() => go("#/settings")} aria-label="Settings"><${Icon} name="settings"/></button>
    <//>
    <div class="screen-body">
      <div class="profile-head" style=${`--h:${s.me.hue}`}>
        <${Avatar} user=${s.me} size=${112} ring=${ring} onClick=${mine.length ? () => openStories([s.me.id]) : undefined} label="View your story"/>
        <h1>${s.me.name}</h1>
        <p class="handle">@${s.me.username} <${DemoTag}>Demo account<//></p>
        ${s.me.bio && html`<p class="bio">${s.me.bio}</p>`}
        <div class="stat-row">
          <button class="stat" onClick=${() => go("#/friends")}><b>${friendList(s).length}</b><span>Friends</span></button>
          <div class="stat"><b>${mine.length}</b><span>Story posts</span></div>
          <div class="stat"><b>${new Date(s.me.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</b><span>Joined</span></div>
        </div>
        <div class="row-btns">
          <button class="btn primary" onClick=${() => setEditing(true)}><${Icon} name="settings" size=${18}/>Edit profile</button>
          <button class="btn ghost" onClick=${share}><${Icon} name="copy" size=${18}/>Copy @username</button>
        </div>
      </div>
      <h2 class="section-title">My story</h2>
      ${mine.length ? html`<ul class="thumb-grid">${mine.map((it, i) => html`<li><button class="thumb" onClick=${() => openStories([s.me.id], 0)} aria-label=${`Story post ${i + 1}, ${left(it.createdAt + 864e5)}`}>
          <${MediaView} item=${{ ...it, caption: "" }} paused/><span class="thumb-meta">${left(it.createdAt + 864e5)}</span></button></li>`)}</ul>
          <p class="fine">Your story is kept on this device only. Nobody else can see it in demo mode.</p>`
        : html`<${Empty} icon="stories" title="Your story is empty" text="Posts vanish 24 hours after you share them."><button class="btn primary" onClick=${() => go("#/camera")}>Add to story</button><//>`}
    </div>
    ${editing && html`<${EditProfile} onClose=${() => setEditing(false)}/>`}
  </section>`;
}

function EditProfile({ onClose }) {
  const s = useStore();
  const [f, setF] = useState({ name: s.me.name, username: s.me.username, bio: s.me.bio, emoji: s.me.emoji, hue: s.me.hue });
  const set = (k) => (e) => setF({ ...f, [k]: e.target ? e.target.value : e });
  const taken = [...store.accounts().filter((a) => a.id !== s.me.id).map((a) => a.username), ...SAMPLE_USERS.map((u) => u.username)];
  const userErr = usernameProblem(f.username, taken);
  const nameErr = f.name.trim() ? "" : "Enter a name.";
  const save = (e) => {
    e.preventDefault();
    if (userErr || nameErr) return;
    store.updateProfile({ ...f, name: f.name.trim(), bio: f.bio.trim() });
    toast("Profile saved on this device");
    onClose();
  };
  return html`<${Sheet} title="Edit profile" onClose=${onClose}>
    <form class="form" onSubmit=${save} noValidate>
      <div class="look-preview"><${Avatar} user=${f} size=${80}/><div><b>${f.name || "Your name"}</b><span>@${f.username}</span></div></div>
      <${Field} label="Name" id="e-name" error=${nameErr}><input id="e-name" class="input" value=${f.name} maxLength="40" onInput=${set("name")}/><//>
      <${Field} label="Username" id="e-user" error=${userErr}><div class="input-prefix"><span aria-hidden="true">@</span>
        <input id="e-user" class="input" value=${f.username} maxLength="20" autocapitalize="none" spellcheck="false" onInput=${(e) => setF({ ...f, username: e.target.value.toLowerCase().replace(/\s/g, "_") })}/></div><//>
      <${Field} label="Bio" id="e-bio" hint=${`${f.bio.length}/80`}><textarea id="e-bio" class="input" rows="2" maxLength="80" value=${f.bio} onInput=${set("bio")}/><//>
      <fieldset><legend>Emoji</legend><div class="emoji-grid">${EMOJI.map((x) => html`<button type="button" class=${"emoji-pick" + (x === f.emoji ? " on" : "")} aria-pressed=${String(x === f.emoji)} aria-label=${x} onClick=${() => setF({ ...f, emoji: x })}>${x}</button>`)}</div></fieldset>
      <fieldset><legend>Colour</legend><div class="hue-row">${HUES.map((h) => html`<button type="button" class=${"hue" + (h === f.hue ? " on" : "")} style=${`--h:${h}`} aria-pressed=${String(h === f.hue)} aria-label=${`Colour ${h}`} onClick=${() => setF({ ...f, hue: h })}/>`)}</div></fieldset>
      <div class="row-btns"><button type="button" class="btn ghost" onClick=${onClose}>Cancel</button><button class="btn primary">Save</button></div>
    </form>
  <//>`;
}

export function UserProfile({ id }) {
  const s = useStore();
  const u = s.users[id];
  if (id === s.me.id) { go("#/profile"); return null; }
  if (!u) return html`<section class="screen"><${TopBar} title="Profile" back/><div class="screen-body"><${Empty} icon="user" title="Profile not found" text="This account doesn't exist in the demo."/></div></section>`;
  const stories = storiesByUser(s);
  const ring = stories.has(id) ? ringState(stories.get(id), s.seen) : null;
  const friend = !!s.friends[id];

  const remove = async () => {
    if (await confirmAction({ title: `Remove ${u.name}?`, text: "You'll stop seeing each other's stories and won't be able to chat.", confirm: "Remove", danger: true })) { store.removeFriend(id); toast(`Removed ${u.name}`); }
  };
  const block = async () => {
    if (await confirmAction({ title: `Block ${u.name}?`, text: "They'll be removed from your friends, and you won't see their stories or chats.", confirm: "Block", danger: true })) { store.block(id); toast(`Blocked ${u.name}`); }
  };

  return html`<section class="screen" aria-label=${`${u.name}'s profile`}>
    <${TopBar} title="" back noAvatar/>
    <div class="screen-body">
      <div class="profile-head" style=${`--h:${u.hue}`}>
        <${Avatar} user=${u} size=${112} ring=${ring} onClick=${ring ? () => openStories([id]) : undefined} label=${`View ${u.name}'s story`}/>
        <h1>${u.name}</h1>
        <p class="handle">@${u.username} ${u.sample && html`<${DemoTag}>Sample account<//>`}</p>
        ${u.bio && html`<p class="bio">${u.bio}</p>`}
        ${friend && html`<p class="fine">Friends since ${new Date(s.friends[id]).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}</p>`}
        ${ring && html`<p class="fine">Story · ${left(ring.expiresAt)}</p>`}
        <div class="row-btns">
          ${friend && !s.blocked[id] && html`<button class="btn primary" onClick=${() => go(`#/chat/${id}`)}><${Icon} name="chat" size=${18}/>Chat</button>
            <button class="btn ghost" onClick=${() => go(`#/camera?to=${id}`)}><${Icon} name="camera" size=${18}/>Snap</button>`}
          ${!friend && html`<${RelButton} id=${id}/>`}
        </div>
      </div>
      <div class="danger-zone">
        ${friend && html`<button class="list-btn" onClick=${remove}><${Icon} name="userMinus"/>Remove friend</button>`}
        ${s.blocked[id] ? html`<button class="list-btn" onClick=${() => { store.unblock(id); toast(`Unblocked ${u.name}`); }}><${Icon} name="block"/>Unblock</button>`
          : html`<button class="list-btn danger" onClick=${block}><${Icon} name="block"/>Block ${u.name.split(" ")[0]}</button>`}
      </div>
    </div>
  </section>`;
}

export function Settings() {
  const s = useStore();
  const set = (k) => (v) => { store.updateSettings({ [k]: v }); toast("Saved"); };
  const blocked = Object.keys(s.blocked).map((id) => s.users[id]).filter(Boolean);
  const del = async () => {
    if (await confirmAction({ title: "Delete this demo account?", text: "Its chats, stories, photos and videos are erased from this browser. This can't be undone.", confirm: "Delete account", danger: true })) {
      store.deleteAccount(); go("#/"); toast("Demo account deleted");
    }
  };
  return html`<section class="screen" aria-labelledby="settings-title">
    <${TopBar} title="Settings" id="settings-title" back noAvatar/>
    <div class="screen-body settings">
      <h2 class="section-title"><${Icon} name="shield" size=${18}/>Privacy</h2>
      <div class="setting">
        <div class="setting-text"><span class="setting-label" id="mm-l">Who can message me</span><span class="setting-desc">Applies once 4dm is connected to a server.</span></div>
        <${Segmented} label="Who can message me" value=${s.settings.messageMe} onChange=${set("messageMe")} options=${[{ value: "friends", label: "Friends" }, { value: "everyone", label: "Everyone" }]}/>
      </div>
      <div class="setting">
        <div class="setting-text"><span class="setting-label">Who can see my story</span><span class="setting-desc">Shown on your story. In demo mode only you can see it either way.</span></div>
        <${Segmented} label="Who can see my story" value=${s.settings.storyAudience} onChange=${set("storyAudience")} options=${[{ value: "friends", label: "Friends" }, { value: "me", label: "Only me" }]}/>
      </div>
      <${Toggle} id="rr" label="Read receipts" desc="Let friends see when you've read their chats. Applies once connected." checked=${s.settings.readReceipts} onChange=${set("readReceipts")}/>
      <${Toggle} id="disc" label="Show me in Quick Add" desc="Suggest your profile to people you might know. Applies once connected." checked=${s.settings.discoverable} onChange=${set("discoverable")}/>

      <h2 class="section-title"><${Icon} name="clock" size=${18}/>Chats</h2>
      <div class="setting">
        <div class="setting-text"><span class="setting-label">Delete chats</span><span class="setting-desc">Saved messages and unopened snaps are always kept. Works on this device now.</span></div>
        <${Segmented} label="Delete chats" value=${s.settings.deleteChats} onChange=${set("deleteChats")} options=${[{ value: "view", label: "After viewing" }, { value: "24h", label: "After 24h" }, { value: "never", label: "Never" }]}/>
      </div>
      <div class="setting">
        <div class="setting-text"><span class="setting-label">Photo snap timer</span><span class="setting-desc">How long friends can view a photo snap you send.</span></div>
        <${Segmented} label="Photo snap timer" value=${s.settings.snapSeconds} onChange=${set("snapSeconds")} options=${[{ value: 3, label: "3s" }, { value: 5, label: "5s" }, { value: 10, label: "10s" }, { value: 0, label: "No limit" }]}/>
      </div>

      <h2 class="section-title"><${Icon} name="block" size=${18}/>Blocked</h2>
      ${blocked.length ? html`<ul class="list">${blocked.map((u) => html`<li class="row"><${Avatar} user=${u} size=${40}/><span class="row-main"><b>${u.name}</b><small>@${u.username}</small></span>
          <button class="btn sm ghost" onClick=${() => { store.unblock(u.id); toast(`Unblocked ${u.name}`); }}>Unblock</button></li>`)}</ul>`
        : html`<p class="fine">You haven't blocked anyone.</p>`}

      <h2 class="section-title" id="about"><${Icon} name="lock" size=${18}/>About this demo</h2>
      <div class="info-box"><div>
        <p><b>Everything stays in this browser.</b> Your account, chats, stories, photos and videos are stored on this device and are never uploaded. Messages say “Not sent · demo” because nobody receives them.</p>
        <p>The friends, conversations and stories you start with are samples. They won't reply, and the “Delivered” and “Seen” labels in them are made up.</p>
        <p>Real accounts, sending, notifications and media storage need a server. The project's README lists what to connect.</p>
      </div></div>

      <h2 class="section-title"><${Icon} name="user" size=${18}/>Account</h2>
      <button class="list-btn" onClick=${() => { store.signOut(); go("#/"); }}><${Icon} name="logout"/>Sign out</button>
      <button class="list-btn danger" onClick=${del}><${Icon} name="trash"/>Delete demo account</button>
    </div>
  </section>`;
}
