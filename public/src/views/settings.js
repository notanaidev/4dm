// Your profile (shared with 4leaf), privacy, and signing out or leaving 4dm.
import { html, useState, useEffect, useRef } from "../vendor/preact-htm.js";
import { useStore, updateProfile, saveSettings, auth, clearMyData, saveExtras, setBanner } from "../store.js";
import { bannerURL, siteName, ACTIVITY } from "../lib/format.js";
import { Avatar, Toggle, Segmented, Field, Sheet, toast, confirmAction } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { PageHead } from "./friends.js";
import { openTour } from "./tour.js";
import { enablePush, disablePush } from "../push.js";
import { soundsOn, setSounds, play, RINGTONES, ringtone, setRingtone, previewRingtone } from "../ui/sound.js";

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
    if (!await confirmAction({ title: "Delete your DMs?", text: "This deletes your messages, friends list and settings, and takes you out of your groups. Your 4leaf account and videos stay.", confirm: "Delete my DMs", danger: true })) return;
    try { await clearMyData(); toast("Your DMs are deleted"); } catch (x) { toast(x.message, "error"); }
  };

  return html`<section class="page">
    <${PageHead} title="Settings" icon="settings"/>
    <div class="page-body narrow">
      <a class="card safety-link" href="#/safety">
        <span class="safety-badge sm" aria-hidden="true"><${Icon} name="seal" size=${26}/></span>
        <span><b>Safety</b><small>Encryption, app lock, your devices and a quick checkup</small></span>
        <${Icon} name="next" size=${18}/>
      </a>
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

      <${ProfileLook}/>

      <div class="card">
        <h2>Privacy</h2>
        <div class="setting"><div class="setting-text"><span class="setting-label">Who can send you a direct message</span>
          <span class="setting-desc">Friends can always message you. With "Friends only", someone who isn't your friend can't keep messaging you in an old chat either.</span></div></div>
        <${Segmented} label="Who can send you a direct message" value=${s.settings.dm_from} onChange=${(v) => setting({ dm_from: v })}
          options=${[{ value: "friends", label: "Friends only" }, { value: "everyone", label: "Everyone" }]}/>
        <div class="setting"><div class="setting-text"><span class="setting-label">Who can call you</span>
          <span class="setting-desc">"Everyone" means anyone you have a chat with. Group calls you don't allow still happen; they just don't ring you.</span></div></div>
        <${Segmented} label="Who can call you" value=${s.settings.call_from} onChange=${(v) => setting({ call_from: v })}
          options=${[{ value: "everyone", label: "Everyone" }, { value: "friends", label: "Friends" }, { value: "nobody", label: "Nobody" }]}/>
        <div class="setting"><div class="setting-text"><span class="setting-label">Who can add you to groups and topics</span>
          <span class="setting-desc">With "Nobody", you join topics only through an invite link you open yourself.</span></div></div>
        <${Segmented} label="Who can add you to groups and topics" value=${s.settings.add_from} onChange=${(v) => setting({ add_from: v })}
          options=${[{ value: "friends", label: "Friends" }, { value: "nobody", label: "Nobody" }]}/>
        <${Toggle} id="disc" label="Show me in search" desc="Others can find you by name in Add Friend. Anyone who knows your exact username can still send a request."
          checked=${s.settings.discoverable} onChange=${(v) => setting({ discoverable: v })}/>
        <${Toggle} id="online" label="Show when I'm online" desc="Others see a green dot on your picture while you have 4leaf DMs open."
          checked=${s.settings.show_online} onChange=${(v) => setting({ show_online: v })}/>
        <p class="muted small"><${Icon} name="block" size=${14}/> People you block in DMs are blocked everywhere on 4leaf, and the other way round. See them in Friends, Blocked.</p>
      </div>

      <${Appearance}/>

      <${Notifications}/>

      <div class="card">
        <h2>Account</h2>
        <button class="btn btn-ghost" onClick=${() => auth.signOut()}><${Icon} name="logout" size=${18}/>Sign out</button>
        <div class="danger-zone">
          <p><b>Delete your DMs</b><br/><span class="muted small">Deletes your messages, groups and DM settings. Your 4leaf account and videos stay.</span></p>
          <button class="btn btn-danger" onClick=${leave}>Delete my DMs</button>
        </div>
      </div>
    </div>
  </section>`;
}

const ACCENTS = [["#3ccf6e", "Clover"], ["#2fb7e8", "Sky"], ["#7c6cf0", "Violet"], ["#ff6b9d", "Pink"], ["#ff8a3d", "Orange"], ["#f5c542", "Sun"], ["#e5484d", "Red"], ["#8b93a1", "Slate"]];

/** Crop a picture to the banner's 3:1 shape: drag to move it, the slider (or arrow keys and +/-) to zoom. */
export function BannerCrop({ file, onCancel, onDone }) {
  const frame = useRef(), drag = useRef(null);
  const [img, setImg] = useState(null);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 }); // x, y: the picture's top-left corner in the frame, in px
  const [w, setW] = useState(0);
  useEffect(() => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => setImg(im);
    im.onerror = () => { toast("That picture couldn't be opened.", "error"); onCancel(); };
    im.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    if (frame.current) ro.observe(frame.current);
    return () => ro.disconnect();
  }, [!!img]);
  const h = w / 3;
  // The picture always covers the frame: at zoom 1 it just fits, and it can't be moved past an edge.
  const size = (z) => { const k = img ? Math.max(w / img.naturalWidth, h / img.naturalHeight) * z : 0; return [img ? img.naturalWidth * k : 0, img ? img.naturalHeight * k : 0]; };
  const fit = ({ zoom, x, y }) => { const [dw, dh] = size(zoom); return { zoom, x: Math.min(0, Math.max(w - dw, x)), y: Math.min(0, Math.max(h - dh, y)) }; };
  useEffect(() => { if (img && w) { const [dw, dh] = size(1); setView(fit({ zoom: 1, x: (w - dw) / 2, y: (h - dh) / 2 })); } }, [img, w]);
  const zoomTo = (zoom) => setView((v) => { // keep the middle of the frame where it is
    const [dw0, dh0] = size(v.zoom), [dw1, dh1] = size(zoom);
    const cx = (w / 2 - v.x) / dw0, cy = (h / 2 - v.y) / dh0;
    return fit({ zoom, x: w / 2 - cx * dw1, y: h / 2 - cy * dh1 });
  });
  const down = (e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { px: e.clientX, py: e.clientY, x: view.x, y: view.y }; };
  const move = (e) => { const d = drag.current; if (d) setView((v) => fit({ ...v, x: d.x + e.clientX - d.px, y: d.y + e.clientY - d.py })); };
  const key = (e) => {
    const step = e.shiftKey ? 40 : 10, k = e.key;
    if (k === "+" || k === "=") return zoomTo(Math.min(4, view.zoom + 0.1));
    if (k === "-") return zoomTo(Math.max(1, view.zoom - 0.1));
    const dx = k === "ArrowLeft" ? step : k === "ArrowRight" ? -step : 0, dy = k === "ArrowUp" ? step : k === "ArrowDown" ? -step : 0;
    if (dx || dy) { e.preventDefault(); setView((v) => fit({ ...v, x: v.x + dx, y: v.y + dy })); }
  };
  const done = () => {
    const out = document.createElement("canvas"), k = 1500 / w, [dw, dh] = size(view.zoom);
    out.width = 1500; out.height = 500; // what profiles show, at 3:1
    out.getContext("2d").drawImage(img, view.x * k, view.y * k, dw * k, dh * k);
    out.toBlob((b) => (b ? onDone(new File([b], "banner.jpg", { type: "image/jpeg" })) : toast("Couldn't crop that picture.", "error")), "image/jpeg", 0.9);
  };
  const [dw, dh] = size(view.zoom);
  return html`<${Sheet} title="Crop your banner" onClose=${onCancel}
      footer=${html`<div class="row-btns"><button type="button" class="btn btn-ghost" onClick=${onCancel}>Cancel</button>
        <button type="button" class="btn btn-sun" onClick=${done} disabled=${!img || !w}>Use this banner</button></div>`}>
    <p class="sheet-text">Drag the picture to choose what shows. Use the slider to zoom.</p>
    <div class="crop-frame" ref=${frame} tabindex="0" role="application" aria-label="Banner crop. Arrow keys move the picture, plus and minus zoom."
        onPointerDown=${down} onPointerMove=${move} onPointerUp=${() => (drag.current = null)} onPointerCancel=${() => (drag.current = null)} onKeyDown=${key}>
      ${img && w > 0 && html`<img src=${img.src} alt="" draggable="false" style=${`width:${dw}px;height:${dh}px;transform:translate(${view.x}px,${view.y}px)`}/>`}
    </div>
    <label class="crop-zoom"><${Icon} name="image" size=${14}/>
      <input type="range" min="1" max="4" step="0.01" value=${view.zoom} onInput=${(e) => zoomTo(+e.target.value)} aria-label="Zoom"/>
      <${Icon} name="image" size=${22}/></label>
  <//>`;
}

/** 4dm's own profile extras: banner, colour, activity and links. Everyone on 4dm sees them on your profile. */
function ProfileLook() {
  const s = useStore();
  const x = s.extras[s.user.id] || {};
  const [kind, setKind] = useState(x.activity_kind || "");
  const [act, setAct] = useState(x.activity_text || "");
  const [links, setLinks] = useState(x.links?.length ? x.links : [""]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async (fn, done) => { setBusy(true); try { await fn(); if (done) toast(done); } catch (e) { toast(e.message, "error"); } setBusy(false); };
  const [crop, setCrop] = useState(null); // the picked picture, while you crop it
  // Animated GIFs go up as they are (cropping draws one frame); everything else gets cropped first.
  const pick = (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) (f.type === "image/gif" ? run(() => setBanner(f), "Banner updated") : setCrop(f)); };
  const save = (e) => {
    e.preventDefault(); setErr("");
    const clean = links.map((l) => l.trim()).filter(Boolean).map((l) => (/^https?:\/\//i.test(l) ? l : "https://" + l).replace(/^http:/i, "https:"));
    const bad = clean.find((l) => { try { new URL(l); return !/^https:\/\/[^\s<>"]{3,200}$/.test(l); } catch { return true; } });
    if (bad) return setErr(`"${bad}" isn't a web address.`);
    if (kind && !act.trim()) return setErr(`Say what you're ${ACTIVITY[kind].toLowerCase().replace(" to", "")}.`);
    run(() => saveExtras({ links: clean, activity_kind: kind || null, activity_text: kind ? act.trim() : null }), "Profile saved");
  };
  return html`<form class="card look" onSubmit=${save}>
    <h2>Your DM profile</h2>
    <p class="muted small">Shows on your profile for everyone in 4leaf DMs (except people you block).</p>
    <div class="look-banner" style=${x.accent ? `--pc:${x.accent}` : ""}>
      ${x.banner_path ? html`<img src=${bannerURL(x.banner_path)} alt="Your banner"/>` : html`<span class="small">No banner yet</span>`}
    </div>
    ${crop && html`<${BannerCrop} file=${crop} onCancel=${() => setCrop(null)} onDone=${(f) => { setCrop(null); run(() => setBanner(f), "Banner updated"); }}/>`}
    <div class="look-row">
      <label class=${"btn btn-ghost sm" + (busy ? " busy" : "")}><${Icon} name="image" size=${16}/>${x.banner_path ? "Change banner" : "Add banner"}
        <input type="file" accept="image/gif,image/png,image/jpeg,image/webp" class="sr-only" onChange=${pick} disabled=${busy}/></label>
      ${x.banner_path && html`<button type="button" class="btn btn-ghost sm" disabled=${busy} onClick=${() => run(() => saveExtras({ banner_path: null }), "Banner removed")}>Remove banner</button>`}
    </div>
    <fieldset class="swatches"><legend>Profile colour</legend>
      ${ACCENTS.map(([c, n]) => html`<label key=${c} class=${x.accent === c ? "on" : ""} style=${`--c:${c}`} title=${n}>
        <input type="radio" name="accent" checked=${x.accent === c} onChange=${() => run(() => saveExtras({ accent: c }))}/><span class="sr-only">${n}</span></label>`)}
    </fieldset>
    <div class="setting"><div class="setting-text"><span class="setting-label" id="act-l">What you're doing</span>
      <span class="setting-desc">Like "Playing Minecraft". Stays until you change it.</span></div></div>
    <${Segmented} label="What you're doing" value=${kind} onChange=${setKind}
      options=${[{ value: "", label: "Nothing" }, { value: "playing", label: "Playing" }, { value: "listening", label: "Listening" }, { value: "watching", label: "Watching" }]}/>
    ${kind && html`<input class="input" aria-labelledby="act-l" maxLength="60" value=${act} onInput=${(e) => setAct(e.target.value)}
      placeholder=${{ playing: "Minecraft", listening: "Taylor Swift", watching: "Stranger Things" }[kind]}/>`}
    <div class="setting"><div class="setting-text"><span class="setting-label">Links</span><span class="setting-desc">Up to 5, like your Instagram or TikTok.</span></div></div>
    ${links.map((l, i) => html`<div class="look-link" key=${i}>
      <input class="input" value=${l} placeholder="instagram.com/yourname" aria-label=${`Link ${i + 1}`} inputmode="url" autocapitalize="off"
        onInput=${(e) => setLinks(links.map((v, j) => (j === i ? e.target.value : v)))}/>
      ${l.trim() && html`<span class="muted small">${siteName(/^https?:/i.test(l) ? l : "https://" + l)}</span>`}
      <button type="button" class="icon-btn sm" aria-label=${`Remove link ${i + 1}`} onClick=${() => setLinks(links.length > 1 ? links.filter((_, j) => j !== i) : [""])}><${Icon} name="x" size=${16}/></button>
    </div>`)}
    ${links.length < 5 && html`<button type="button" class="btn btn-ghost sm" onClick=${() => setLinks([...links, ""])}><${Icon} name="plus" size=${16}/>Add a link</button>`}
    ${err && html`<p class="field-msg error" role="alert">${err}</p>`}
    <button class=${"btn btn-sun" + (busy ? " busy" : "")} disabled=${busy}>Save</button>
  </form>`;
}

/** Dark, light, or whatever the device uses. Kept per device; theme.js applies it before the page draws. */
function Appearance() {
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem("myfyp_theme") || "dark"; } catch { return "dark"; } });
  const pick = (v) => { try { localStorage.setItem("myfyp_theme", v); } catch {} setTheme(v); window.applyTheme?.(); };
  return html`<div class="card">
    <h2>Appearance</h2>
    <div class="setting"><div class="setting-text"><span class="setting-label">Theme</span>
      <span class="setting-desc">"Match device" follows your phone or computer's dark mode. This changes the rest of 4leaf too.</span></div></div>
    <${Segmented} label="Theme" value=${theme} onChange=${pick} options=${[{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }, { value: "system", label: "Match device" }]}/>
    <button class="btn btn-ghost sm" onClick=${openTour}><${Icon} name="chat" size=${16}/>Take the tour again</button>
  </div>`;
}

const PUSH_TEXT = {
  on: "You'll get a notification on this device for new messages, calls and friend requests, unless 4leaf DMs is open on screen.",
  off: "Get a notification on this device for new messages, calls and friend requests.",
  denied: "Notifications are blocked for 4leaf DMs in this browser. Allow them in the browser's site settings, then come back here.",
  install: "On iPhone and iPad, add 4leaf to your Home Screen first: tap Share, then Add to Home Screen, and open 4leaf from there.",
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
  const [ring, setRing] = useState(ringtone());
  return html`<div class="card">
    <h2>Notifications</h2>
    ${canToggle ? html`<${Toggle} id="push" label="Notifications on this device" desc=${PUSH_TEXT[s.push]} checked=${s.push === "on"} onChange=${(v) => !busy && flip(v)}/>`
      : html`<p class="muted small"><${Icon} name="bell" size=${14}/> ${PUSH_TEXT[s.push] || PUSH_TEXT.checking}</p>`}
    <p class="muted small">Each phone or computer is set up separately. Calls ring with sound only while 4leaf DMs is open; with it closed, you get a notification.</p>
    <${Toggle} id="sounds" label="Sounds" desc="Soft sounds for new messages, sending, and people joining or leaving calls. Set on each device."
      checked=${sounds} onChange=${(v) => { setSounds(v); setSoundsState(v); if (v) play("receive"); }}/>
    <div class="setting"><div class="setting-text"><span class="setting-label">Ringtone</span>
      <span class="setting-desc">Plays for incoming calls while 4leaf DMs is open. Pick one to hear it.</span></div></div>
    <${Segmented} label="Ringtone" value=${ring} options=${RINGTONES.map((r) => ({ value: r.id, label: r.label }))}
      onChange=${(v) => { setRingtone(v); setRing(v); previewRingtone(v); }}/>
  </div>`;
}
