// Your profile (shared with 4leaf), privacy, and signing out or leaving 4dm.
import { html, useState } from "../vendor/preact-htm.js";
import { useStore, updateProfile, saveSettings, auth, clearMyData } from "../store.js";
import { Avatar, Toggle, Segmented, Field, toast, confirmAction } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { PageHead } from "./friends.js";
import { enablePush, disablePush } from "../push.js";
import { soundsOn, setSounds, play } from "../ui/sound.js";

export function SettingsPage() {
  const s = useStore();
  const [name, setName] = useState(s.me.display_name || "");
  const [bio, setBio] = useState(s.me.bio || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const dirty = name.trim() !== (s.me.display_name || "") || bio.trim() !== (s.me.bio || "");
  const save = async (e) => {
    e.preventDefault();
    setBusy(true); setErr("");
    try { await updateProfile({ display_name: name.trim().replace(/\s+/g, " ") || null, bio: bio.trim() || null }); toast("Profile saved"); }
    catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const setting = (patch) => saveSettings(patch).catch((x) => toast(x.message, "error"));
  const leave = async () => {
    if (!await confirmAction({ title: "Leave 4dm?", text: "This deletes your 4dm messages, DMs, friends list and settings, and takes you out of your groups. Your 4leaf account and videos stay.", confirm: "Delete my 4dm data", danger: true })) return;
    try { await clearMyData(); toast("Your 4dm data is deleted"); } catch (x) { toast(x.message, "error"); }
  };

  return html`<section class="page">
    <${PageHead} title="Settings" icon="settings"/>
    <div class="page-body narrow">
      <form class="card" onSubmit=${save}>
        <h2>Profile</h2>
        <div class="me-card"><${Avatar} user=${s.me} size=${64}/><div><b>@${s.me.username}</b><small>${s.user.email}</small></div></div>
        <p class="muted small">Your profile is shared with 4leaf. Change your username or picture there: <a class="link" href="https://4leaf.pages.dev/" target="_blank" rel="noopener">open 4leaf</a>.</p>
        <${Field} label="Display name" id="dn" hint="Up to 40 characters.">
          <input id="dn" class="input" value=${name} maxLength="40" onInput=${(e) => setName(e.target.value)} placeholder=${s.me.username}/>
        <//>
        <${Field} label="About me" id="bio" error=${err} hint=${`${bio.length}/160`}>
          <textarea id="bio" class="input" rows="3" maxLength="160" value=${bio} onInput=${(e) => setBio(e.target.value)}/>
        <//>
        <button class=${"btn btn-sun" + (busy ? " busy" : "")} disabled=${!dirty || busy}>Save changes</button>
      </form>

      <div class="card">
        <h2>Privacy</h2>
        <div class="setting"><div class="setting-text"><span class="setting-label">Who can send you a direct message</span>
          <span class="setting-desc">Friends can always message you. Group chats only add people's friends.</span></div></div>
        <${Segmented} label="Who can send you a direct message" value=${s.settings.dm_from} onChange=${(v) => setting({ dm_from: v })}
          options=${[{ value: "friends", label: "Friends only" }, { value: "everyone", label: "Everyone" }]}/>
        <${Toggle} id="disc" label="Show me in search" desc="Others can find you by name in Add Friend. Anyone who knows your exact username can still send a request."
          checked=${s.settings.discoverable} onChange=${(v) => setting({ discoverable: v })}/>
        <${Toggle} id="online" label="Show when I'm online" desc="Others see a green dot on your picture while you have 4dm open."
          checked=${s.settings.show_online} onChange=${(v) => setting({ show_online: v })}/>
        <p class="muted small"><${Icon} name="block" size=${14}/> People you block on 4dm are blocked on 4leaf too, and the other way round. See them in Friends, Blocked.</p>
      </div>

      <${Notifications}/>

      <div class="card">
        <h2>Account</h2>
        <button class="btn btn-ghost" onClick=${() => auth.signOut()}><${Icon} name="logout" size=${18}/>Sign out</button>
        <div class="danger-zone">
          <p><b>Leave 4dm</b><br/><span class="muted small">Deletes everything you have on 4dm. Your 4leaf account isn't affected.</span></p>
          <button class="btn btn-danger" onClick=${leave}>Leave 4dm</button>
        </div>
      </div>
    </div>
  </section>`;
}

const PUSH_TEXT = {
  on: "You'll get a notification on this device for new messages, calls and friend requests, unless 4dm is open on screen.",
  off: "Get a notification on this device for new messages, calls and friend requests.",
  denied: "Notifications are blocked for 4dm in this browser. Allow them in the browser's site settings, then come back here.",
  install: "On iPhone and iPad, add 4dm to your Home Screen first: tap Share, then Add to Home Screen, and open 4dm from there.",
  unsupported: "This browser can't show notifications from websites. Try Chrome, Edge, Firefox or Safari.",
  checking: "Checking…",
};

/** Turn phone notifications on or off for this device. */
export function Notifications() {
  const s = useStore();
  const [busy, setBusy] = useState(false);
  const flip = async (on) => {
    setBusy(true);
    try { await (on ? enablePush() : disablePush()); toast(on ? "Notifications on" : "Notifications off"); }
    catch (x) { toast(x.message, "error"); }
    setBusy(false);
  };
  const canToggle = s.push === "on" || s.push === "off";
  const [sounds, setSoundsState] = useState(soundsOn());
  return html`<div class="card">
    <h2>Notifications</h2>
    ${canToggle ? html`<${Toggle} id="push" label="Notifications on this device" desc=${PUSH_TEXT[s.push]} checked=${s.push === "on"} onChange=${(v) => !busy && flip(v)}/>`
      : html`<p class="muted small"><${Icon} name="bell" size=${14}/> ${PUSH_TEXT[s.push] || PUSH_TEXT.checking}</p>`}
    <p class="muted small">Each phone or computer is set up separately. Calls ring with sound only while 4dm is open; with it closed, you get a notification.</p>
    <${Toggle} id="sounds" label="Sounds" desc="Soft sounds for new messages, sending, and people joining or leaving calls. Set on each device."
      checked=${sounds} onChange=${(v) => { setSounds(v); setSoundsState(v); if (v) play("receive"); }}/>
  </div>`;
}
