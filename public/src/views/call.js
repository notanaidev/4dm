// Call screens: the call/video buttons, the "call in progress" bar, the call itself, the
// small call panel when you look at another chat, and the incoming-call screen.
import { html, useEffect, useRef, useState } from "../vendor/preact-htm.js";
import { useStore, dmOther, S } from "../store.js";
import { go } from "../router.js";
import { startCall, joinCall, declineCall, hangUp, toggleMic, toggleCam, flipCam, toggleShare, canShare, turnShare, volumeOf, setVolume, sendBoard, floatCall, canFloat, toggleBlur, setFilter } from "../call.js";
import { Avatar, signal, useFocusTrap } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { openSongs } from "./music.js";
import { BOARD, preloadBoard } from "../ui/sound.js";
import { convoTitle, displayName } from "../lib/format.js";

export const callExpanded = signal(true); // phones: full-screen call, or folded down to a bar

const blockedDM = (c) => { const o = dmOther(c); return o && S.blocked[o]; };

/** Voice and video buttons for a chat's header. With a call already going there, they join it. */
export function CallButtons({ c }) {
  const s = useStore();
  if (blockedDM(c)) return null;
  const k = s.calls[c.id];
  if (s.call?.cid === c.id) return null; // you're in it: the call screen has the controls
  const go2 = (video) => (k ? joinCall(k, video) : startCall(c.id, video));
  return html`<button class="icon-btn" onClick=${() => go2(false)} aria-label=${k ? "Join call with voice" : "Start a voice call"} title=${k ? "Join call" : "Start a voice call"}><${Icon} name="phone" size=${20}/></button>
    <button class="icon-btn" onClick=${() => go2(true)} aria-label=${k ? "Join call with video" : "Start a video call"} title=${k ? "Join call with video" : "Start a video call"}><${Icon} name="video" size=${20}/></button>`;
}

/** "Call in progress" bar above the messages, for a call you're not in. */
export function CallBanner({ c }) {
  const s = useStore();
  const k = s.calls[c.id];
  if (!k || s.call?.id === k.id || blockedDM(c)) return null;
  const n = k.participants || 1;
  return html`<div class="call-banner" role="status">
    <span class="call-pulse" aria-hidden="true"/><${Icon} name="phone" size=${18}/>
    <span class="grow">${displayName(s.users[k.started_by])} started a call. ${n} ${n === 1 ? "person" : "people"} in it</span>
    <button class="btn btn-sun sm" onClick=${() => joinCall(k, false)}>Join</button>
    <button class="btn btn-ghost sm" onClick=${() => joinCall(k, true)}><${Icon} name="video" size=${16}/>With video</button>
  </div>`;
}

function useTick(on) {
  const [, set] = useState(0);
  useEffect(() => { if (!on) return; const t = setInterval(() => set((x) => x + 1), 1000); return () => clearInterval(t); }, [on]);
}
const duration = (since) => {
  const t = Math.max(0, Math.floor((Date.now() - since) / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

function Media({ stream, video, muted, mirror, volume = 1 }) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    if (!video) el.volume = volume;
    el.play?.().catch(() => {});
  });
  return video
    ? html`<video ref=${ref} class=${mirror ? "mirror" : ""} autoplay playsinline muted/>`
    : html`<audio ref=${ref} autoplay muted=${muted}/>`;
}

function Tile({ user, stream, cam, mic, me, state, mirror, screen, info, speaking, board, away, weak, quality }) {
  const showVideo = (cam || screen) && stream?.getVideoTracks().some((t) => t.readyState === "live" && (me || !t.muted));
  const note = state === "connecting" ? "Connecting…" : state === "reconnecting" ? "Reconnecting…" : state === "failed" ? "Couldn't connect" : away ? "away" : weak ? "weak connection" : screen ? "sharing screen" : "";
  return html`<figure class=${"tile" + (showVideo ? " has-video" : "") + (screen && showVideo ? " screen" : "") + (speaking ? " speaking" : "")}>
    ${showVideo ? html`<${Media} stream=${stream} video mirror=${mirror && !screen}/>` : html`<${Avatar} user=${user} size=${72}/>`}
    <figcaption>${!mic && html`<${Icon} name="micOff" size=${14} fill/>`}${me ? "You" : displayName(user)}${note && html`<span class="tile-note">· ${note}</span>`}${info && html`<span class="tile-note"> (${info})</span>`}${speaking && html`<span class="sr-only">, talking</span>`}</figcaption>
    ${!me && user && html`<${Volume} user=${user} quality=${quality}/>`}
    ${board && html`<span class="tile-board" aria-hidden="true">${board}</span>`}
  </figure>`;
}

/** Short sounds everyone in the call hears. */
function Soundboard() {
  const [wait, setWait] = useState(false);
  const fire = (id) => { if (!sendBoard(id)) { setWait(true); setTimeout(() => setWait(false), 1200); } };
  return html`<details class="board" onToggle=${(e) => e.currentTarget.open && preloadBoard()}>
    <summary class="round" aria-label="Soundboard" title="Soundboard"><${Icon} name="soundboard" size=${22}/></summary>
    <div class="board-pop" role="group" aria-label="Play a sound for everyone">
      ${BOARD.map((b) => html`<button key=${b.id} onClick=${() => fire(b.id)}>${b.label}</button>`)}
      <p class="board-note" role="status">${wait ? "Wait a moment between sounds" : "Everyone in the call hears these"}</p>
    </div>
  </details>`;
}

/** How loud someone is for you: a slider behind a speaker button on their tile. */
const pct = (x) => `${Math.round(x * 100)}%`;
function Volume({ user, quality: q }) {
  const v = volumeOf(user.id), name = displayName(user);
  return html`<details class="tile-vol">
    <summary aria-label=${`Volume for ${name}`} title="Volume"><${Icon} name=${v === 0 ? "speakerOff" : "speaker"} size=${16}/></summary>
    <label class="tile-vol-pop"><span class="sr-only">Volume for ${name}</span>
      <input type="range" min="0" max="100" step="5" value=${Math.round(v * 100)} onInput=${(e) => setVolume(user.id, e.target.value / 100)}/>
      <output aria-hidden="true">${Math.round(v * 100)}%</output></label>
    ${q && html`<p class="tile-conn">Connection: ${pct(q.loss)} lost, ${pct(q.gaps)} gaps${q.rtt != null ? `, ${Math.round(q.rtt * 1000)} ms` : ""}${q.route ? ` (${q.route === "host" ? "same network" : q.route === "relay" ? "relayed" : "direct"})` : ""}</p>`}
  </details>`;
}

/** The call itself, shown at the top of its chat. */
export function CallStage({ c }) {
  const s = useStore();
  const call = s.call;
  const expanded = callExpanded.use();
  const peers = call ? Object.entries(call.peers) : [];
  const connected = peers.some(([, p]) => p.state === "live");
  useTick(!!call);
  if (!call || call.cid !== c.id) return null;
  const title = convoTitle(c, s.users, s.user.id);
  const status = connected ? duration(call.since) : call.status === "joining" ? "Joining…"
    : c.kind === "dm" && !peers.length ? `Calling ${title}…` : peers.length ? "Connecting…" : "Waiting for others to join…";
  return html`<section class=${"call-stage" + (expanded ? "" : " folded")} aria-label="Call">
    <div class="call-top">
      <button class="icon-btn" onClick=${() => callExpanded.set(!expanded)} aria-label=${expanded ? "Show the chat" : "Show the call"} aria-expanded=${String(expanded)}>
        <${Icon} name="down" size=${20}/></button>
      <span class="call-status" role="status">${status}</span>
    </div>
    ${expanded && html`<div class="tiles" data-n=${peers.length + 1} data-screen=${call.screen || peers.some(([, p]) => p.screen) ? "" : undefined}>
      ${peers.map(([uid, p]) => html`<${Tile} key=${uid} user=${s.users[uid]} stream=${p.stream} cam=${p.cam} mic=${p.mic} screen=${p.screen} state=${p.state} speaking=${p.speaking} board=${p.board} away=${p.away} weak=${p.weak} quality=${p.quality}/>`)}
      <${Tile} user=${s.me} stream=${call.screenStream || call.fx?.stream || call.blur?.stream || call.local} cam=${call.cam} mic=${call.mic} screen=${!!call.screen} info=${call.screen && call.upright && call.info} speaking=${call.speaking} board=${call.board} me mirror=${call.facing === "user"}/>
    </div>`}
    ${call.shareLost && html`<div class="share-lost" role="status"><span>Your screen sharing stopped when you left DMs.</span>
      <button class="btn btn-sun sm" onClick=${toggleShare}><${Icon} name="screen" size=${16}/>Share again</button></div>`}
    ${peers.map(([uid, p]) => html`<${Media} key=${"a" + uid} stream=${p.stream} volume=${volumeOf(uid)}/>`)}
    ${expanded && call.cam && !call.screen && html`<${FilterTray} call=${call}/>`}
    <${Controls} call=${call}/>
  </section>`;
}

const tray = signal(false);
/** Pick a camera filter: a row to swipe through, in groups. */
function FilterTray({ call }) {
  const open = tray.use();
  const [all, setAll] = useState(null), [group, setGroup] = useState("Faces"), row = useRef();
  useEffect(() => { if (open && !all) import("../filters.js").then((m) => setAll(m.FILTERS), () => tray.set(false)); }, [open]);
  useEffect(() => { row.current?.scrollTo({ left: 0 }); }, [group]);
  if (!open || !all) return null;
  const on = all.find((f) => f.id === call.filter);
  const hint = call.filtering ? "Getting it ready…" : call.noFace ? "Show your face to the camera" : on?.mouth ? "Open your mouth!" : on ? `${on.name} is on` : "Everyone in the call sees your filter";
  return html`<div class="fx-tray" role="group" aria-label="Filters">
    <div class="fx-top">
      ${[...new Set(all.map((f) => f.group))].map((k) => html`<button key=${k} class=${"fx-tab" + (k === group ? " on" : "")} aria-pressed=${String(k === group)} onClick=${() => setGroup(k)}>${k}</button>`)}
      <button class=${"fx-tab fx-blur" + (call.blur ? " on" : "") + (call.blurring ? " busy" : "")} aria-pressed=${String(!!call.blur)} onClick=${toggleBlur} aria-label="Blur your background" title="Blur your background"><${Icon} name="blur" size=${16}/>Blur</button>
    </div>
    <div class="fx-row" ref=${row}>
      <button class=${"fx" + (!on ? " on" : "")} aria-pressed=${String(!on)} onClick=${() => setFilter(null)}><span class="fx-pic"><${Icon} name="block" size=${26}/></span>None</button>
      ${all.filter((f) => f.group === group).map((f) => html`<button key=${f.id} class=${"fx" + (f === on ? " on" : "")} aria-pressed=${String(f === on)} onClick=${() => setFilter(f === on ? null : f)}>
        <span class=${"fx-pic" + (call.filtering === f.id ? " busy" : "")} style=${`--x:${all.indexOf(f) % 10};--y:${Math.floor(all.indexOf(f) / 10)}`} aria-hidden="true"></span>${f.name}</button>`)}
    </div>
    <p class="fx-hint" role="status">${hint}</p>
  </div>`;
}

function Controls({ call, small }) {
  const sz = small ? 18 : 22, open = tray.use();
  return html`<div class=${"call-controls" + (small ? " small" : "")}>
    ${!small && html`<button class="round" onClick=${openSongs} aria-label="Play music or watch videos" title="Play music or watch videos together"><${Icon} name="music" size=${sz}/></button>`}
    <button class=${"round" + (call.mic ? "" : " off")} onClick=${toggleMic} aria-pressed=${String(!call.mic)} aria-label=${call.mic ? "Mute" : "Unmute"} title=${call.mic ? "Mute" : "Unmute"}>
      <${Icon} name=${call.mic ? "mic" : "micOff"} size=${sz} fill=${!call.mic}/></button>
    ${!small && html`<button class=${"round" + (call.cam ? "" : " off")} onClick=${toggleCam} aria-pressed=${String(call.cam)} aria-label=${call.cam ? "Turn camera off" : "Turn camera on"} title=${call.cam ? "Turn camera off" : "Turn camera on"}>
      <${Icon} name=${call.cam ? "video" : "videoOff"} size=${sz} fill=${!call.cam}/></button>
    ${!small && call.cam && !call.screen && html`<button class=${"round" + (call.filter || call.blur ? " on" : "")} onClick=${() => tray.set(!open)} aria-expanded=${String(open)}
      aria-label=${open ? "Close filters" : "Filters"} title="Filters and background blur"><${Icon} name="mask" size=${sz} fill=${!!(call.filter || call.blur)}/></button>`}
    ${call.cam && !call.screen && html`<button class="round" onClick=${flipCam} aria-label="Switch camera" title="Switch camera"><${Icon} name="flip" size=${sz}/></button>`}
    ${call.upright && html`<button class="round" onClick=${turnShare} aria-label="Turn your shared screen a quarter turn" title="Turn shared screen"><${Icon} name="refresh" size=${sz}/></button>`}
    ${canShare() && html`<button class=${"round" + (call.screen ? " on" : "")} onClick=${toggleShare} aria-pressed=${String(!!call.screen)}
      aria-label=${call.screen ? "Stop sharing your screen" : "Share your screen"} title=${call.screen ? "Stop sharing" : "Share screen"}><${Icon} name="screen" size=${sz} fill=${!!call.screen}/></button>`}`}
    ${!small && html`<${Soundboard}/>`}
    ${!small && canFloat() && Object.values(call.peers).some((p) => p.cam || p.screen) && html`<button class="round" onClick=${floatCall} aria-label="Pop out the video" title="Pop out video, to keep watching in other apps"><${Icon} name="popout" size=${sz}/></button>`}
    <button class="round hang" onClick=${() => hangUp()} aria-label="Leave call" title="Leave call"><${Icon} name="hangup" size=${sz}/></button>
  </div>`;
}

/** While you're in a call but looking at something else: a small panel to get back, mute or leave. */
export function CallDock({ here }) {
  const s = useStore();
  useTick(!!s.call);
  const call = s.call;
  if (!call || here) return null;
  const c = s.convos[call.cid];
  const live = Object.values(call.peers).some((p) => p.state === "live");
  return html`<div class="call-dock" role="region" aria-label="Your call">
    <button class="dock-main" onClick=${() => { callExpanded.set(true); go("#/c/" + call.cid); }}>
      <span class="dock-state">${live ? "In a call, " + duration(call.since) : "Calling…"}</span>
      <span class="dock-title">${c ? convoTitle(c, s.users, s.user.id) : "Call"}</span>
    </button>
    <${Controls} call=${call} small/>
    ${Object.entries(call.peers).map(([uid, p]) => html`<${Media} key=${"a" + uid} stream=${p.stream}/>`)}
  </div>`;
}

/** Someone is calling you. */
export function IncomingCall() {
  const s = useStore();
  const k = s.ring;
  const ref = useFocusTrap(() => k && declineCall(k), !!k);
  if (!k) return null;
  const c = s.convos[k.conversation_id], who = s.users[k.started_by];
  const group = c?.kind === "group";
  return html`<div class="scrim ring-scrim">
    <div ref=${ref} class="ring" role="alertdialog" aria-modal="true" aria-labelledby="ring-t" aria-describedby="ring-d" tabindex="-1">
      <span class="ring-avatar"><${Avatar} user=${who} size=${96}/></span>
      <h2 id="ring-t">${displayName(who)}</h2>
      <p id="ring-d">${k.video ? "Video call" : "Voice call"}${group ? " in " + convoTitle(c, s.users, s.user.id) : ""}</p>
      <div class="ring-btns">
        <button class="round hang big" onClick=${() => declineCall(k)} aria-label="Decline"><${Icon} name="hangup" size=${28}/></button>
        <button class="round accept big" autofocus onClick=${() => { callExpanded.set(true); go("#/c/" + k.conversation_id); joinCall(k, false); }} aria-label="Answer with voice">
          <${Icon} name="phone" size=${28}/></button>
        ${k.video && html`<button class="round accept big" onClick=${() => { callExpanded.set(true); go("#/c/" + k.conversation_id); joinCall(k, true); }} aria-label="Answer with video">
          <${Icon} name="video" size=${28}/></button>`}
      </div>
    </div>
  </div>`;
}
