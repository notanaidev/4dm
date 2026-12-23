// Safety: what 4dm protects, a quick checkup, the app lock, your devices and signing out everywhere.
import { html, useState, useEffect } from "../vendor/preact-htm.js";
import { useStore, S, auth } from "../store.js";
import { go } from "../router.js";
import { encryptionReady, previewsOn, setPreviews, removeDevice, myDevices } from "../secure.js";
import { enablePush } from "../push.js";
import { Segmented, Toggle, toast, confirmAction } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { ago } from "../lib/time.js";
import { PageHead } from "./friends.js";
import { lockSettings, setLock, makePasscode, makeBiometric, canBiometric } from "./lock.js";

const plain = (name) => name.replace(" · ", ", ");
const lastUsed = (iso) => { const a = ago(Date.parse(iso)); return a === "now" ? "just now" : /^\d+[mhd]$/.test(a) ? a + " ago" : a; };

export function SafetyPage() {
  const s = useStore();
  const [lock, setLockState] = useState(lockSettings());
  const mine = myDevices().sort((a, b) => (a.id === s.device?.id ? -1 : b.id === s.device?.id ? 1 : b.last_seen_at.localeCompare(a.last_seen_at)));
  const checks = [
    { ok: encryptionReady(), label: encryptionReady() ? "Messages are encrypted on this device" : "Messages aren't encrypted on this device",
      fix: !encryptionReady() && (s.encryptionError || "This browser can't keep encryption keys (private browsing can do this). Use a normal window.") },
    { ok: lock.on, label: lock.on ? "App lock is on" : "App lock is off", fix: !lock.on && html`<a class="link" href="#lock">Turn it on below</a>` },
    { ok: s.push === "on", label: s.push === "on" ? "You get an alert when someone signs in to your account" : "You won't get an alert when someone signs in to your account",
      fix: s.push !== "on" && (s.push === "off" ? html`<button class="link" onClick=${() => enablePush().catch((x) => toast(x.message, "error"))}>Turn on notifications</button>` : "Turn on notifications in Settings.") },
    { ok: s.settings.dm_from === "friends", label: s.settings.dm_from === "friends" ? "Only friends can message you" : "Anyone can message you", fix: s.settings.dm_from !== "friends" && html`<a class="link" href="#/settings">Change in Settings, Privacy</a>` },
    { ok: !previewsOn(), label: previewsOn() ? "Link previews are on" : "Link previews are off", fix: previewsOn() && "4leaf's server opens links you get, to make previews. Turn them off below." },
  ];
  const done = checks.filter((c) => c.ok).length;
  const everywhere = async () => {
    if (!await confirmAction({ title: "Sign out everywhere?", text: "Every device signed in to your 4leaf account is signed out and removed, including this one. You'll sign in again here.", confirm: "Sign out everywhere", danger: true })) return;
    try {
      for (const d of myDevices()) if (d.id !== S.device?.id) await removeDevice(d.id);
      await auth.signOut("global");
    } catch (x) { toast(x.message, "error"); }
  };
  const remove = async (d) => {
    if (!await confirmAction({ title: `Remove ${plain(d.name)}?`, text: "It stops getting notifications and can't read new messages. If it's still signed in, it signs itself out the next time it opens DMs. If you think someone else has it, use Sign out everywhere.", confirm: "Remove device", danger: true })) return;
    removeDevice(d.id).then(() => toast("Device removed"), (x) => toast(x.message, "error"));
  };

  return html`<section class="page">
    <${PageHead} title="Safety"/>
    <div class="page-body narrow">
      <div class="card">
        <h2>Your messages are end-to-end encrypted</h2>
        <p>They're locked on your device and only open on the devices of the people in the chat. 4leaf's server keeps locked copies it can't read.</p>
      </div>

      <div class="card">
        <h2>Checkup <span class="muted small">${done === checks.length ? "all good" : `${checks.length - done} to look at`}</span></h2>
        <ul class="checkup">${checks.map((c) => html`<li class=${c.ok ? "ok" : "todo"}>
          <${Icon} name=${c.ok ? "check" : "alert"} size=${18}/><span><b>${c.label}</b>${!c.ok && c.fix && html`<small>${c.fix}</small>`}</span></li>`)}</ul>
      </div>

      <${LockCard} lock=${lock} setLockState=${setLockState}/>

      <div class="card">
        <h2>Your devices</h2>
        <p class="muted small">You get an alert when a new device signs in. If you see one that isn't yours, remove it or sign out everywhere.</p>
        <ul class="devices">${mine.map((d) => html`<li key=${d.id}>
          <span><b>${plain(d.name)}${d.id === s.device?.id && html` <span class="tag">This device</span>`}</b>
            <small>Last used ${lastUsed(d.last_seen_at)}, added ${new Date(d.created_at).toLocaleDateString()}</small></span>
          ${d.id !== s.device?.id && html`<button class="btn btn-ghost sm" onClick=${() => remove(d)}>Remove</button>`}
        </li>`)}</ul>
        <button class="btn btn-danger" onClick=${everywhere}>Sign out everywhere</button>
      </div>

      <div class="card">
        <h2>Links</h2>
        <${Toggle} id="previews" label="Show link previews" desc="To show a preview, 4leaf's server opens the link, so it learns which links you get. Your messages stay encrypted either way."
          checked=${previewsOn()} onChange=${(v) => setPreviews(v)}/>
      </div>

      <div class="card">
        <h2>What's encrypted and what isn't</h2>
        <dl class="protects">
          <dt>Messages, captions</dt><dd>End-to-end encrypted. Only the people in the chat can read them.</dd>
          <dt>Calls</dt><dd>Encrypted, and sent straight between your devices.</dd>
          <dt>Notifications</dt><dd>Your phone unlocks the text itself. The server passes on a locked copy.</dd>
          <dt>Photos, videos, voice</dt><dd>Not encrypted yet. They're private links that only people in the chat get.</dd>
          <dt>Names</dt><dd>Group and topic names aren't encrypted, and neither are messages from before encryption was added.</dd>
          <dt>Who and when</dt><dd>The server sees who talks to whom and when, because it has to deliver the messages.</dd>
        </dl>
        <p class="muted">The server also keeps the list of devices on each account. That's why a new device sends you an alert, and why the list above is worth a look now and then. Who can message, call or add you is in <a class="link" href="#/settings">Settings</a>.</p>
      </div>
    </div>
  </section>`;
}

function LockCard({ lock, setLockState }) {
  const [code, setCode] = useState("");
  const [bio, setBio] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { canBiometric().then(setBio); }, []);
  const save = (s) => { setLock(s); setLockState(s); };
  const turnOn = async (e) => {
    e.preventDefault();
    if (!/^\d{4,12}$/.test(code)) return toast("Use 4 to 12 digits for your passcode.", "error");
    setBusy(true);
    try {
      const next = { on: true, after: 60, pin: await makePasscode(code), cred: null };
      if (bio) { try { next.cred = await makeBiometric(); } catch { toast("Face ID or Touch ID wasn't set up. You can still unlock with your passcode."); } }
      save(next); setCode(""); toast("App lock is on");
    } catch (x) { toast(x.message, "error"); }
    setBusy(false);
  };
  return html`<div class="card" id="lock">
    <h2>App lock</h2>
    <p class="muted small">Asks for ${bio ? "Face ID, Touch ID or " : ""}a passcode to open 4leaf DMs on this device, so someone holding your unlocked phone can't read your chats.</p>
    ${lock.on ? html`
      <div class="setting"><div class="setting-text"><span class="setting-label">Lock after leaving 4leaf DMs for</span></div></div>
      <${Segmented} label="Lock after leaving 4leaf DMs for" value=${lock.after ?? 60} onChange=${(v) => save({ ...lock, after: v })}
        options=${[{ value: 0, label: "Right away" }, { value: 60, label: "1 min" }, { value: 300, label: "5 min" }, { value: 900, label: "15 min" }]}/>
      <p class="muted small">${lock.cred ? "Unlocks with Face ID or Touch ID, or your passcode." : "Unlocks with your passcode."}</p>
      <button class="btn btn-ghost" onClick=${() => { save({ on: false }); toast("App lock is off"); }}>Turn off app lock</button>`
    : html`<form class="lock-setup" onSubmit=${turnOn}>
        <label for="newcode" class="setting-label">Choose a passcode</label>
        <input id="newcode" class="input" type="password" inputmode="numeric" autocomplete="new-password" maxlength="12" placeholder="4 to 12 digits"
          value=${code} onInput=${(e) => setCode(e.target.value.replace(/\D/g, ""))}/>
        <p class="muted small">${bio ? "You'll also be asked to set up Face ID or Touch ID. The passcode is the backup." : "This device doesn't offer Face ID or Touch ID to websites, so you'll use the passcode."} If you forget it, sign out and sign in again.</p>
        <button class=${"btn btn-sun" + (busy ? " busy" : "")} disabled=${busy}>Turn on app lock</button>
      </form>`}
  </div>`;
}
