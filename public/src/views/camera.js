// Camera home: tap for a photo, hold (or Video mode) to record up to 15s, or pick from the device.
// Then caption it and send it to friends or your story.
import { html, useState, useEffect, useRef } from "../vendor/preact-htm.js";
import { store, useStore, friendList, requestCount } from "../store.js";
import { go } from "../router.js";
import { putMedia } from "../lib/media.js";
import { matches } from "../lib/rules.js";
import { Avatar, Segmented, Sheet, toast, DemoTag } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";

const MAX_SECONDS = 15, HOLD_MS = 280, MAX_FILE = 50 * 1024 * 1024;

function pickRecorderType() {
  if (typeof MediaRecorder === "undefined") return null;
  return ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
}

export function Camera({ query }) {
  const s = useStore();
  const videoRef = useRef(), streamRef = useRef(), recRef = useRef(), holdRef = useRef(), tickRef = useRef(), fileRef = useRef();
  const [status, setStatus] = useState("starting"); // starting | live | denied | missing | unsupported | error
  const [facing, setFacing] = useState("user");
  const [flash, setFlash] = useState(false);
  const [mode, setMode] = useState("photo");
  const [recording, setRecording] = useState(0); // seconds recorded, 0 when idle
  const [flashing, setFlashing] = useState(false);
  const [shot, setShot] = useState(null); // { kind, blob, url }

  function stop() { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
  async function start(face = facing) {
    stop();
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) { setStatus("unsupported"); return; }
    setStatus("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: face, width: { ideal: 1080 }, height: { ideal: 1920 } }, audio: false });
      streamRef.current = stream;
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play().catch(() => {}); }
      setStatus("live");
    } catch (e) {
      setStatus(e.name === "NotAllowedError" || e.name === "SecurityError" ? "denied" : e.name === "NotFoundError" || e.name === "OverconstrainedError" ? "missing" : "error");
    }
  }
  useEffect(() => { if (!shot) start(); return stop; }, [shot]);
  useEffect(() => () => { clearInterval(tickRef.current); stopRecording(); }, []);

  async function withFlash(fn) {
    if (!flash) return fn();
    const track = streamRef.current?.getVideoTracks()[0];
    if (facing === "environment" && track?.getCapabilities?.().torch) {
      await track.applyConstraints({ advanced: [{ torch: true }] }).catch(() => {});
      await new Promise((r) => setTimeout(r, 250));
      const out = await fn();
      track.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {});
      return out;
    }
    setFlashing(true); // front camera: light the face with a white screen
    await new Promise((r) => setTimeout(r, 220));
    const out = await fn();
    setFlashing(false);
    return out;
  }

  async function takePhoto() {
    const v = videoRef.current;
    if (status !== "live" || !v?.videoWidth) return;
    const blob = await withFlash(() => new Promise((resolve) => {
      const c = document.createElement("canvas");
      c.width = v.videoWidth; c.height = v.videoHeight;
      const g = c.getContext("2d");
      if (facing === "user") { g.translate(c.width, 0); g.scale(-1, 1); } // match the mirrored preview
      g.drawImage(v, 0, 0);
      c.toBlob(resolve, "image/jpeg", 0.9);
    }));
    if (!blob) { toast("Couldn't take that photo. Try again.", "error"); return; }
    setShot({ kind: "photo", blob, url: URL.createObjectURL(blob) });
  }

  async function startRecording() {
    const type = pickRecorderType();
    if (type === null || !streamRef.current) { toast("This browser can't record video. Take a photo or pick a video instead.", "error"); return; }
    let tracks = [...streamRef.current.getVideoTracks()];
    try { tracks.push(...(await navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()); }
    catch { toast("Recording without sound (microphone not allowed)."); }
    const rec = new MediaRecorder(new MediaStream(tracks), type ? { mimeType: type, videoBitsPerSecond: 2_500_000 } : undefined);
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      tracks.filter((t) => t.kind === "audio").forEach((t) => t.stop());
      clearInterval(tickRef.current); setRecording(0);
      const blob = new Blob(chunks, { type: rec.mimeType || type || "video/webm" });
      if (blob.size < 1000) { toast("That was too short. Hold the button a little longer."); return; }
      setShot({ kind: "video", blob, url: URL.createObjectURL(blob), mirrored: facing === "user" });
    };
    rec.start(250);
    recRef.current = rec;
    const t0 = Date.now();
    setRecording(0.01);
    tickRef.current = setInterval(() => {
      const secs = (Date.now() - t0) / 1000;
      setRecording(Math.max(0.01, secs));
      if (secs >= MAX_SECONDS) stopRecording();
    }, 100);
  }
  function stopRecording() { if (recRef.current?.state === "recording") recRef.current.stop(); recRef.current = null; }

  // Touch and mouse: tap = photo, hold = video. Keyboard: Enter/Space acts on the selected mode.
  const onDown = (e) => {
    if (e.button > 0 || status !== "live") return;
    if (mode === "video") return;
    holdRef.current = setTimeout(() => { holdRef.current = "held"; startRecording(); }, HOLD_MS);
  };
  const onUp = () => {
    if (mode === "video" || status !== "live") return;
    if (holdRef.current === "held") stopRecording(); else if (holdRef.current) { clearTimeout(holdRef.current); takePhoto(); }
    holdRef.current = null;
  };
  const onClickShutter = (e) => {
    if (e.detail !== 0 && mode === "photo") return; // pointer handled above; detail 0 = keyboard
    if (mode === "photo") takePhoto(); else if (recording) stopRecording(); else startRecording();
  };

  function onPick(e) {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    if (!/^(image|video)\//.test(f.type)) { toast("That file isn't a photo or video.", "error"); return; }
    if (f.size > MAX_FILE) { toast("That file is over 50 MB. Pick a shorter video.", "error"); return; }
    stop();
    setShot({ kind: f.type.startsWith("video/") ? "video" : "photo", blob: f, url: URL.createObjectURL(f) });
  }

  if (shot) return html`<${Preview} shot=${shot} preselect=${query.to} onDiscard=${() => { URL.revokeObjectURL(shot.url); setShot(null); }}/>`;

  const reqs = requestCount(s);
  const blocked = status === "denied" || status === "missing" || status === "unsupported" || status === "error";
  return html`<section class="camera" aria-label="Camera">
    <video ref=${videoRef} class=${"cam-feed" + (facing === "user" ? " mirror" : "")} playsinline muted autoplay aria-hidden="true"/>
    ${flashing && html`<div class="screen-flash" aria-hidden="true"/>`}
    <header class="cam-top">
      <${Avatar} user=${s.me} size=${40} onClick=${() => go("#/profile")} label="Your profile"/>
      <button class="cam-btn" onClick=${() => go("#/search")} aria-label="Search"><${Icon} name="search"/></button>
      <button class="cam-btn" onClick=${() => go("#/friends")} aria-label=${`Friends${reqs ? `, ${reqs} requests` : ""}`}><${Icon} name="friends"/>${reqs > 0 && html`<span class="badge">${reqs}</span>`}</button>
      <span class="cam-spacer"/>
      <span class="demo-pill" title="Nothing leaves this device">Demo</span>
      <button class="cam-btn" onClick=${() => { const f = facing === "user" ? "environment" : "user"; setFacing(f); start(f); }} aria-label="Switch camera" disabled=${status !== "live" || !!recording}><${Icon} name="flip"/></button>
      <button class=${"cam-btn" + (flash ? " on" : "")} onClick=${() => setFlash(!flash)} aria-pressed=${String(flash)} aria-label="Flash" disabled=${status !== "live"}><${Icon} name="bolt"/></button>
    </header>

    ${status === "starting" && html`<div class="cam-msg" aria-live="polite"><span class="spinner"/><p>Starting camera…</p></div>`}
    ${blocked && html`<div class="cam-msg">
      <div class="cam-msg-icon"><${Icon} name=${status === "denied" ? "lock" : "camera"} size=${30}/></div>
      <h2>${{ denied: "Camera access is off", missing: "No camera found", unsupported: "Camera not available here", error: "The camera didn't start" }[status]}</h2>
      <p>${{
        denied: "Allow camera access for this site in your browser's settings, then try again. You can still send photos and videos from your device.",
        missing: "Plug in or enable a camera, or send a photo or video from your device.",
        unsupported: "This browser or connection can't use the camera (it needs https). You can still send photos and videos from your device.",
        error: "Another app may be using it. Close it and try again, or pick a photo instead.",
      }[status]}</p>
      <div class="row-btns">${status !== "unsupported" && html`<button class="btn ghost" onClick=${() => start()}>Try again</button>`}
        <button class="btn primary" onClick=${() => fileRef.current.click()}>Choose from device</button></div>
    </div>`}

    ${!s.tips.camera && status === "live" && html`<div class="coach" role="note">
      <span>Tap for a photo, hold for a video</span><button class="icon-btn sm" aria-label="Got it" onClick=${() => store.dismissTip("camera")}><${Icon} name="x" size=${18}/></button></div>`}

    <div class="cam-bottom">
      ${status === "live" && !recording && html`<${Segmented} label="Capture mode" value=${mode} onChange=${(m) => { if (!recording) setMode(m); }}
        options=${[{ value: "photo", label: "Photo" }, { value: "video", label: "Video" }]}/>`}
      <div class="cam-controls">
        <button class="cam-btn big" onClick=${() => fileRef.current.click()} aria-label="Choose a photo or video from your device"><${Icon} name="image"/></button>
        <button class=${"shutter" + (recording ? " rec" : "") + (mode === "video" ? " video" : "")} disabled=${status !== "live"}
          style=${`--p:${recording / MAX_SECONDS}`}
          aria-label=${mode === "photo" ? "Take photo (hold to record video)" : recording ? "Stop recording" : "Start recording"}
          onPointerDown=${onDown} onPointerUp=${onUp} onPointerLeave=${() => holdRef.current === "held" && onUp()} onClick=${onClickShutter}
          onContextMenu=${(e) => e.preventDefault()}>
          <span class="shutter-core"/>
          ${recording > 0 && html`<span class="rec-time" aria-live="off">${Math.floor(recording)}s</span>`}
        </button>
        <button class="cam-btn big" onClick=${() => go("#/stories")} aria-label="Stories"><${Icon} name="stories"/></button>
      </div>
    </div>
    <input ref=${fileRef} type="file" accept="image/*,video/*" hidden onChange=${onPick}/>
  </section>`;
}

const TIMES = [{ value: 3, label: "3s" }, { value: 5, label: "5s" }, { value: 10, label: "10s" }, { value: 0, label: "No limit" }];

function Preview({ shot, preselect, onDiscard }) {
  const s = useStore();
  const [caption, setCaption] = useState("");
  const [editing, setEditing] = useState(false);
  const [seconds, setSeconds] = useState(s.settings.snapSeconds);
  const [sending, setSending] = useState(false);
  useEffect(() => { const k = (e) => e.key === "Escape" && !sending && onDiscard(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);

  const save = () => {
    const a = document.createElement("a");
    a.href = shot.url; a.download = `4dm-${Date.now()}.${shot.kind === "photo" ? "jpg" : shot.blob.type.includes("mp4") ? "mp4" : "webm"}`;
    a.click();
  };

  return html`<section class="preview" aria-label="Preview">
    ${shot.kind === "photo"
      ? html`<img class="preview-media" src=${shot.url} alt="Your photo"/>`
      : html`<video class=${"preview-media" + (shot.mirrored ? " mirror" : "")} src=${shot.url} autoplay loop playsinline controls=${false} aria-label="Your video"/>`}
    <header class="cam-top">
      <button class="cam-btn" onClick=${onDiscard} aria-label="Discard"><${Icon} name="x"/></button>
      <span class="cam-spacer"/>
      <button class=${"cam-btn" + (editing || caption ? " on" : "")} onClick=${() => setEditing(true)} aria-label="Add caption"><${Icon} name="text"/></button>
      <button class="cam-btn" onClick=${save} aria-label="Save to device"><${Icon} name="download"/></button>
    </header>
    ${(editing || caption) && html`<div class="caption-edit">
      <input class="caption-input" value=${caption} maxLength="80" placeholder="Add a caption" aria-label="Caption" autofocus=${editing}
        onInput=${(e) => setCaption(e.target.value)} onBlur=${() => setEditing(false)} onKeyDown=${(e) => e.key === "Enter" && e.target.blur()}/>
    </div>`}
    <div class="preview-bottom">
      ${shot.kind === "photo" && html`<div class="timer-pick"><${Icon} name="timer" size=${18}/><${Segmented} label="How long friends can view it" value=${seconds} onChange=${setSeconds} options=${TIMES}/></div>`}
      <button class="btn primary big send-to" onClick=${() => setSending(true)}>Send to <${Icon} name="send" size=${20}/></button>
    </div>
    ${sending && html`<${SendSheet} shot=${shot} caption=${caption} seconds=${seconds} preselect=${preselect} onClose=${() => setSending(false)} onDone=${onDiscard}/>`}
  </section>`;
}

function SendSheet({ shot, caption, seconds, preselect, onClose, onDone }) {
  const s = useStore();
  const friends = friendList(s);
  const [q, setQ] = useState("");
  const [story, setStory] = useState(false);
  const [to, setTo] = useState(() => new Set(preselect && s.friends[preselect] ? [preselect] : []));
  const [busy, setBusy] = useState(false);
  const toggle = (id) => { const n = new Set(to); n.has(id) ? n.delete(id) : n.add(id); setTo(n); };
  const shown = friends.filter((u) => matches(u, q));
  const count = to.size + (story ? 1 : 0);

  async function send() {
    setBusy(true);
    try {
      const mediaId = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
      await putMedia(mediaId, shot.blob);
      store.sendMedia({ to: [...to], story, kind: shot.kind, mediaId, caption, seconds: shot.kind === "photo" ? seconds : undefined });
      if (store.saveError()) throw store.saveError();
      toast(`Saved on this device. Demo mode: nothing was sent${story ? " or posted" : ""}.`);
      onDone();
      go(to.size === 1 && !story ? `#/chat/${[...to][0]}` : story && !to.size ? "#/stories" : "#/chats");
    } catch (e) {
      setBusy(false);
      toast(/quota|full/i.test(String(e?.message || e)) ? "This browser's storage is full. Delete some chats or stories and try again." : "Couldn't save that. Try again.", "error");
    }
  }

  return html`<${Sheet} title="Send to" onClose=${onClose}>
    <label class="search-field"><${Icon} name="search" size=${18}/><input placeholder="Search friends" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Search friends"/></label>
    <ul class="pick-list">
      <li><button class=${"pick" + (story ? " on" : "")} aria-pressed=${String(story)} onClick=${() => setStory(!story)}>
        <${Avatar} user=${s.me} size=${44} ring=${{ left: 1, unseen: true }}/><span class="row-main"><b>My story</b><small>${s.settings.storyAudience === "me" ? "Only you" : "Friends"} · 24 hours</small></span><span class="check"><${Icon} name="check" size=${18}/></span></button></li>
      ${shown.map((u) => html`<li><button class=${"pick" + (to.has(u.id) ? " on" : "")} aria-pressed=${String(to.has(u.id))} onClick=${() => toggle(u.id)}>
        <${Avatar} user=${u} size=${44}/><span class="row-main"><b>${u.name}</b><small>@${u.username}</small></span><span class="check"><${Icon} name="check" size=${18}/></span></button></li>`)}
      ${!shown.length && html`<li class="pick-empty">${friends.length ? "No friends match that." : "Add friends to send them snaps."}</li>`}
    </ul>
    <div class="sheet-foot">
      <p class="fine"><${DemoTag}/> It stays on this device. Nobody receives it until 4dm is connected to a server.</p>
      <button class="btn primary big" disabled=${!count || busy} onClick=${send}>${busy ? "Saving…" : count ? `Send${count > 1 ? ` (${count})` : ""}` : "Pick someone"}</button>
    </div>
  <//>`;
}
