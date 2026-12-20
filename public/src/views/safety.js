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

export function SafetyPage() {
  const s = useStore();
  const [lock, setLockState] = useState(lockSettings());
  const mine = myDevices().sort((a, b) => (a.id === s.device?.id ? -1 : b.id === s.device?.id ? 1 : b.last_seen_at.localeCompare(a.last_seen_at)));
  const checks = [
    { ok: encryptionReady(), label: "Messages are encrypted on this device",
      fix: !encryptionReady() && (s.encryptionError || "This browser can't keep encryption keys (private browsing can do this). Use a normal window.") },
    { ok: lock.on, label: "App lock is on", fix: !lock.on && html`<a class="link" href="#lock">Turn it on below</a>` },
    { ok: s.push === "on", label: "You'll be told about new sign-ins",
      fix: s.push !== "on" && (s.push === "off" ? html`<button class="link" onClick=${() => enablePush().catch((x) => toast(x.message, "error"))}>Turn on notifications</button>` : "Turn on notifications in Settings.") },
    { ok: s.settings.dm_from === "friends", label: "Only friends can message you", fix: s.settings.dm_from !== "friends" && html`<a class="link" href="#/settings">Change in Settings, Privacy</a>` },
    { ok: !previewsOn(), label: "Link previews are off", fix: previewsOn() && "4leaf's server opens links you get, to make previews. Turn them off below." },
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
    if (!await confirmAction({ title: `Remove ${d.name}?`, text: "It stops getting notifications and can't read new messages. If it's still signed in, it signs itself out the next time it opens 4dm. If you think someone else has it, use Sign out everywhere.", confirm: "Remove device", danger: true })) return;
    removeDevice(d.id).then(() => toast("Device removed"), (x) => toast(x.message, "error"));
  };

  return html`<section class="page">
    <${PageHead} title="Safety" icon="shield"/>
    <div class="page-body narrow">
      <div class="card safety-hero">
        <div class="safety-badge" aria-hidden="true"><${Icon} name="seal" size=${40}/></div>
        <div><h2>Your messages are end-to-end encrypted</h2>
          <p class="muted">They're locked on your device and only open on the devices of the people in the chat. 4leaf's server only ever stores locked copies it can't read.</p></div>
      </div>

      <div class="card">
        <h2>Safety checkup <span class="muted small">${done} of ${checks.length} done</span></h2>
        <ul class="checkup">${checks.map((c) => html`<li class=${c.ok ? "ok" : "todo"}>
          <${Icon} name=${c.ok ? "check" : "alert"} size=${18}/><span><b>${c.label}</b>${!c.ok && c.fix && html`<small>${c.fix}</small>`}</span></li>`)}</ul>
      </div>

      <${LockCard} lock=${lock} setLockState=${setLockState}/>

      <div class="card">
        <h2>Your devices</h2>
        <p class="muted small">Every device you use 4leaf DMs on has its own key. A new one sends you an alert. Don't recognise one? Remove it, or sign out everywhere.</p>
        <ul class="devices">${mine.map((d) => html`<li key=${d.id}>
          <${Icon} name="devices" size=${20}/>
          <span><b>${d.name}${d.id === s.device?.id && html` <span class="tag">This device</span>`}</b>
            <small>Added ${new Date(d.created_at).toLocaleDateString()} · active ${ago(Date.parse(d.last_seen_at))}</small></span>
          ${d.id !== s.device?.id && html`<button class="btn btn-ghost sm" onClick=${() => remove(d)}>Remove</button>`}
        </li>`)}</ul>
        <button class="btn btn-danger" onClick=${everywhere}><${Icon} name="logout" size=${16}/>Sign out everywhere</button>
      </div>

      <div class="card">
        <h2>Links</h2>
        <${Toggle} id="previews" label="Show link previews" desc="To show a preview, 4leaf's server opens the link, so it learns which links you get. Your messages stay encrypted either way."
          checked=${previewsOn()} onChange=${(v) => setPreviews(v)}/>
      </div>

      <div class="card">
        <h2>What 4leaf DMs protects</h2>
        <ul class="protects">
          <li><${Icon} name="lock" size=${16}/><span><b>Messages and captions:</b> end-to-end encrypted. Only the people in the chat can read them.</span></li>
          <li><${Icon} name="phone" size=${16}/><span><b>Calls:</b> encrypted and sent straight between your devices.</span></li>
          <li><${Icon} name="bell" size=${16}/><span><b>Notifications:</b> your phone decrypts the text itself. The server only passes on a locked copy.</span></li>
          <li><${Icon} name="block" size=${16}/><span><b>Who can reach you:</b> you choose who can message, call and add you. Set it in <a class="link" href="#/settings">Settings, Privacy</a>.</span></li>
        </ul>
        <p class="muted small"><b>Keep an eye on your devices:</b> the server is what says which devices belong to an account. That's why a new device on your account sends you an alert, and why it's worth checking the list above now and then.</p>
        <p class="muted small"><b>Not encrypted yet:</b> photos, videos and voice messages (they're private links only chat members get), group and topic names, and older messages sent before encryption was added. The server also sees who talks to whom and when, which it needs to deliver messages.</p>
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
        <button class=${"btn btn-sun" + (busy ? " busy" : "")} disabled=${busy}><${Icon} name="lock" size=${16}/>Turn on app lock</button>
      </form>`}
  </div>`;
}
