// Songs in calls, and videos to watch together: the card in the chat, the picker, the bar that says what's on, and the player.
import { html, useState, useEffect, useRef } from "../vendor/preact-htm.js";
import { useStore, leafVideo, leafVideos } from "../store.js";
import { playing, attach, playerURL, serverNow, sharedIn, songAt, playHere, playTogether, listen, stop, toggle, seek, mute, findSongs, playPick, blocked, more, next } from "../music.js";
import { youtubeId } from "../lib/song.js";
import { STATIONS, radioNow } from "../lib/radio.js";
import { Sheet, Segmented, signal, toast, Empty } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { displayName, CLOUD } from "../lib/format.js";

const run = (fn) => fn().catch((e) => toast(e.message, "error"));
const mins = (t) => { t = Math.max(0, Math.floor(t || 0)); const h = Math.floor(t / 3600), s = String(t % 60).padStart(2, "0"); return h ? `${h}:${String(Math.floor(t / 60) % 60).padStart(2, "0")}:${s}` : `${Math.floor(t / 60)}:${s}`; };
/** A song's picture, through Cloudinary so YouTube never sees who is reading. */
function Cover({ id, clip }) {
  const [bad, setBad] = useState(false), [v, setV] = useState(null);
  useEffect(() => { if (clip) leafVideo(id).then(setV, () => {}); }, [id]);
  if (clip) return html`<span class="cover" aria-hidden="true">${v && html`<img src=${clipPic(v, 160)} alt="" loading="lazy"/>`}</span>`;
  return html`<span class="cover" aria-hidden="true">${bad || !id ? html`<${Icon} name="music" size=${26}/>`
    : html`<img src=${`${CLOUD}/image/fetch/c_fill,ar_1:1,w_160,f_auto,q_auto/${encodeURIComponent(`https://i.ytimg.com/vi/${id}/mqdefault.jpg`)}`} alt="" loading="lazy" onError=${() => setBad(true)}/>`}</span>`;
}
const clipPic = (v, w) => `${CLOUD}/video/upload/so_0,w_${w},c_limit,q_auto,f_auto/${v.storage_path.replace(/\.[^.]+$/, ".jpg")}`;
/** "starry", "You and starry", "You, starry and 2 more" */
function who(ids, s) {
  const names = [...ids].sort((a, b) => (b === s.user.id) - (a === s.user.id)).map((id) => (id === s.user.id ? "You" : displayName(s.users[id])));
  return names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] || "Nobody";
}

/** "Just you so far", "You and starry watching" */
const crowd = (row, s, doing) => (row.listeners.length === 1 && row.listeners[0] === s.user.id ? "Just you so far" : `${who(row.listeners, s)} ${doing}`);

/** A song message. */
export function SongCard({ m, song }) {
  const s = useStore(), now = playing.use(), cid = m.conversation_id;
  const [busy, setBusy] = useState(false);
  const shared = sharedIn(cid)?.message_id === m.id && sharedIn(cid), mineNow = now?.mid === m.id;
  const act = (fn) => async () => { setBusy(true); await run(fn); setBusy(false); };
  return html`<div class=${"song" + (mineNow ? " on" : "")}>
    <${Cover} id=${song.id} clip=${!!song.ids}/>
    <span class="song-text"><b>${song.title}</b><small>${shared ? crowd(shared, s, song.watch ? "watching" : "listening") : song.by || "YouTube"}</small></span>
    ${!m.pending && html`<span class="song-btns">
      ${mineNow ? html`<button class="btn btn-sun sm" onClick=${toggle}><${Icon} name=${now.state === "playing" ? "pause" : "play"} size=${15}/>${now.state === "playing" ? "Pause" : "Play"}</button>`
        : shared ? html`<button class="btn btn-sun sm" disabled=${busy} onClick=${act(() => listen(cid))}><${Icon} name="play" size=${15}/>${song.watch ? "Watch" : "Listen"} too</button>`
        : html`<button class="btn btn-sun sm" onClick=${() => playHere(cid, m.id, song)}><${Icon} name="play" size=${15}/>Play</button>`}
      ${!shared && s.call?.cid === cid && html`<button class="btn btn-ghost sm" disabled=${busy} onClick=${act(() => playTogether(cid, m.id, song))}><${Icon} name="friends" size=${16}/>Play together</button>`}
    </span>`}
  </div>`;
}

/** "starry is listening to …", for a shared song you haven't joined. */
const hidden = signal(null); // the one you closed
export function MusicBanner({ c }) {
  const s = useStore(), now = playing.use(), gone = hidden.use();
  const row = sharedIn(c.id);
  const [song, setSong] = useState(null), [busy, setBusy] = useState(false);
  useEffect(() => { let on = true; setSong(null); if (row) songAt(c.id, row.message_id).then((x) => on && setSong(x)); return () => { on = false; }; }, [row?.message_id]);
  if (!row || !song || gone === row.message_id || (now?.together && now.cid === c.id)) return null;
  const others = row.listeners.filter((id) => id !== s.user.id);
  return html`<div class="call-banner music-banner" role="status">
    <${Icon} name=${song.watch ? "play" : "music"} size=${18}/>
    <span class="grow"><b>${song.title}</b> <span class="muted">${others.length ? `${who(others, s)} ${song.watch ? "watching" : "listening"}` : "Playing on another of your devices"}</span></span>
    <button class="btn btn-sun sm" disabled=${busy} onClick=${async () => { setBusy(true); await run(() => listen(c.id)); setBusy(false); }}>${song.watch ? "Watch" : "Listen"}</button>
    <button class="icon-btn sm" onClick=${() => hidden.set(row.message_id)} aria-label="Hide" title="Hide"><${Icon} name="x" size=${16}/></button>
  </div>`;
}

/** The player. YouTube's rules: at least 200 by 200, always in view while it plays, with nothing on top of it. */
export function MusicDock() {
  const n = playing.use();
  const kind = n?.watch ? (n.ids ? "clip" : "wide") : ""; // a tall 4leaf video, or a wide one from YouTube
  useEffect(() => {
    const d = document.body.dataset;
    delete d.music; delete d.watch;
    if (n) d[n.watch ? "watch" : "music"] = kind || "on";
  }, [!!n, kind]);
  return n ? html`<${Player} key=${n.ids ? "clip" : "yt"} n=${n}/>` : null;
}
function Player({ n }) {
  const s = useStore();
  const src = useRef(playerURL(n)); // only for the first song; later ones load into the same player
  const [drag, setDrag] = useState(null);
  const row = n.together && s.music[n.cid];
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(t); }, []);
  const t = drag ?? Math.min((n.t || 0) + (n.state === "playing" ? (Date.now() - n.at) / 1000 : 0), n.length || Infinity);
  const on = n.state === "playing" || (n.state === "loading" && !n.stuck);
  const box = useRef(), el = useRef();
  useEffect(() => attach(el.current), []);
  const it = n.watch ? "video" : "song", doing = n.watch ? "watching" : "listening";
  const full = () => { const v = box.current; if (v.requestFullscreen) v.requestFullscreen().catch(() => {}); else v.querySelector("video")?.webkitEnterFullscreen?.(); };
  const canFull = n.watch && (document.fullscreenEnabled || (n.ids && "webkitEnterFullscreen" in HTMLVideoElement.prototype)); // iPhones only do it for a <video>
  return html`<section class=${"music" + (n.watch ? " watch" : "")} aria-label=${n.watch ? "Watching together" : "Music"}>
    <div class="music-video" ref=${box}>${n.ids ? html`<video ref=${el} playsinline aria-label=${n.title} onClick=${toggle}/>` : html`<iframe ref=${el} src=${src.current} title=${`YouTube player: ${n.title}`} allow="autoplay; encrypted-media" referrerpolicy="strict-origin-when-cross-origin"/>`}</div>
    <div class="music-side">
      <div class="music-text"><b>${n.title}${n.radio ? `, ${n.by}` : ""}</b>
        <small role="status" class=${n.stuck ? "tap" : n.radio ? "wrap" : ""}>${n.stuck ? "Tap the video to start it" : n.pick ? "Starting…" : n.radio ? `${n.radio}. ${row ? crowd(row, s, doing) : "Just you"}` : row && !row.playing ? "Paused for everyone" : row ? crowd(row, s, doing) : n.by || "Just you"}</small></div>
      <input type="range" min="0" max=${n.length || 1} step="1" value=${n.length ? t : 0} disabled=${!n.length || !!n.radio} style=${`--at:${n.length ? (t / n.length) * 100 : 0}%`}
        aria-label=${`Place in the ${it}${n.together ? ", for everyone" : ""}`} aria-valuetext=${`${mins(t)} of ${mins(n.length)}`}
        onInput=${(e) => setDrag(+e.target.value)} onChange=${(e) => { setDrag(null); seek(+e.target.value); }}/>
      <div class="music-time" aria-hidden="true"><span>${mins(t)}</span><span>${n.length ? mins(n.length) : ""}</span></div>
      <div class="music-btns">
        <button class="icon-btn" onClick=${mute} aria-pressed=${String(!!n.muted)} aria-label=${n.muted ? "Unmute for me" : "Mute for me"} title=${n.muted ? "Unmute for me" : "Mute for me"}><${Icon} name=${n.muted ? "speakerOff" : "speaker"} size=${20}/></button>
        <button class="music-play" onClick=${toggle} aria-label=${on ? "Pause" : "Play"} title=${(on ? "Pause" : "Play") + (n.together && !n.radio ? " for everyone" : n.radio ? " for me" : "")}><${Icon} name=${on ? "pause" : "play"} size=${22}/></button>
        ${n.together && more(n) && html`<button class="icon-btn" onClick=${() => run(next)} aria-label="Next video" title="Next video for everyone"><${Icon} name="next" size=${20}/></button>`}
        ${canFull && html`<button class="icon-btn" onClick=${full} aria-label="Full screen" title="Full screen"><${Icon} name="full" size=${20}/></button>`}
        <button class="icon-btn" onClick=${stop} aria-label=${n.together ? `Stop ${doing}` : "Close the player"} title=${n.together ? `Stop ${doing}` : "Close"}><${Icon} name="x" size=${20}/></button>
      </div>
    </div>
  </section>`;
}

/** Find something to play or watch in the call you're in (the music button in the call's controls). */
const songsOpen = signal(false);
export const openSongs = () => songsOpen.set(true);
export function SongHost() {
  const s = useStore(), open = songsOpen.use();
  useEffect(() => { if (!s.call) songsOpen.set(false); }, [!!s.call]);
  return open && s.call ? html`<${SongSheet} cid=${s.call.cid} onClose=${() => songsOpen.set(false)}/>` : null;
}
let kind = "song"; // the tab you last used
function SongSheet({ cid, onClose }) {
  const [tab, setTab] = useState(kind);
  const pick = (song, list) => { onClose(); playPick(cid, song, list, openSongs); };
  return html`<${Sheet} title="Play or watch" onClose=${onClose}>
    <${Segmented} label="What to put on" value=${tab} onChange=${(v) => { kind = v; setTab(v); }} options=${[{ value: "song", label: "Songs" }, { value: "radio", label: "Radio" }, { value: "video", label: "YouTube" }, { value: "clip", label: "4leaf" }]}/>
    ${tab === "clip" ? html`<${ClipPicker} pick=${pick}/>` : tab === "radio" ? html`<${Radio} pick=${pick}/>` : html`<${Search} key=${tab} kind=${tab} pick=${pick}/>`}
  <//>`;
}
/** The radio stations, and what's on them right now. */
function Radio({ pick }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  return html`<p class="sheet-text song-how">Always on. Everyone who tunes in hears the same song at the same moment.</p>
    <ul class="pick-list songs" aria-label="Radio stations">${Object.keys(STATIONS).map((name) => {
      const on = radioNow(name, serverNow(), blocked);
      return html`<li key=${name}><button class="pick" onClick=${() => pick({ radio: name, title: name, by: "" }, [])}><${Cover} key=${on.id} id=${on.id}/>
        <span class="pick-main"><b>${name}</b><small>On now: ${on.title}, ${on.by}</small></span>
        <span class="song-go" aria-hidden="true"><${Icon} name="play" size=${16}/></span></button></li>`; })}</ul>`;
}
const before = { song: { q: "", found: null }, video: { q: "", found: null } }; // the last searches, so they're still there when you come back
function Search({ kind, pick }) {
  const video = kind === "video", it = video ? "video" : "song";
  const [q, setQ] = useState(before[kind].q);
  const [found, setFound] = useState(before[kind].found); // null: nothing searched yet
  const [note, setNote] = useState(""), [searching, setSearching] = useState(false);
  const last = useRef(before[kind].q), input = useRef();
  const search = async (text = q) => {
    text = text.trim();
    input.current?.closest(".sheet").focus({ preventScroll: true }); // puts the phone's keyboard away, so the results get the screen
    if (!text || text === last.current) return;
    last.current = text; setSearching(true); setNote("");
    try {
      const r = await findSongs(text, kind);
      if (last.current !== text) return;
      setFound(r.results); before[kind] = { q: text, found: r.results };
      if (r.off) setNote("Searching by name isn't turned on yet. Paste a YouTube link instead.");
    } catch (e) { if (last.current === text) { last.current = ""; setFound([]); setNote(e.message); } }
    setSearching(false);
  };
  const typed = (v) => { setQ(v); if (youtubeId(v)) search(v); }; // a pasted link doesn't need Enter
  const label = video ? "Video or YouTube link" : "Song or YouTube link";
  return html`<form class="row-input song-find" onSubmit=${(e) => { e.preventDefault(); search(); }}>
      <input ref=${input} class="input" type="search" enterkeyhint="search" maxLength="200" value=${q} placeholder=${label} aria-label=${label} autofocus onInput=${(e) => typed(e.target.value)}/>
      <button class=${"btn btn-ghost" + (searching ? " busy" : "")} disabled=${!q.trim() || searching} aria-label="Search" title="Search"><${Icon} name="search" size=${20}/></button>
    </form>
    <p class="sr-only" role="status">${searching ? "Searching" : found ? `${found.length} ${it}s found` : ""}</p>
    ${note && html`<p class="song-note" role="alert">${note}</p>`}
    ${found?.length > 0 ? html`<p class="fine song-hint">Tap a ${it} to put it on in the call.</p>
      <ul class="pick-list songs" aria-label=${video ? "Videos" : "Songs"}>${found.map((x) => html`<li key=${x.id}>
        <button class="pick" disabled=${blocked.has(x.id)} onClick=${() => (video ? pick({ ...x, watch: true }, []) : pick(x, found))}><${Cover} id=${x.id}/>
          <span class="pick-main"><b>${x.title}</b><small>${blocked.has(x.id) ? "Blocked by YouTube" : `${x.by}${x.secs ? `, ${mins(x.secs)}` : ""}`}</small></span>
          <span class="song-go" aria-hidden="true"><${Icon} name="play" size=${16}/></span></button></li>`)}</ul>`
      : found && !note ? html`<${Empty} title=${`No ${it}s found`} text=${video ? "Try other words, or paste a YouTube link." : "Try the artist's name too, or paste a YouTube link."}/>`
      : !found && html`<p class="sheet-text song-how">Everyone in the call can tap ${video ? "Watch to see it at the same time as you" : "Listen to hear it at the same time as you"}, and mute it just for themselves.</p>`}`;
}
/** Pick a 4leaf video. The ones after it in the list play next. */
function ClipPicker({ pick }) {
  const s = useStore();
  const [all, setAll] = useState(null), [error, setError] = useState(false), [q, setQ] = useState("");
  const get = () => { setError(false); leafVideos().then(setAll, () => setError(true)); };
  useEffect(get, []);
  const want = q.trim().toLowerCase().replace(/^@/, "");
  const list = (all || []).filter((v) => `${v.title || ""} ${displayName(s.users[v.user_id])} ${s.users[v.user_id]?.username || ""}`.toLowerCase().includes(want));
  return html`<div class="song-find"><input class="input" type="search" value=${q} placeholder="Search 4leaf videos" aria-label="Search 4leaf videos" onInput=${(e) => setQ(e.target.value)}/></div>
    ${error ? html`<${Empty} title="Couldn't load 4leaf's videos"><button class="btn btn-ghost" onClick=${get}>Try again</button><//>`
      : !all ? html`<p class="sheet-text song-how" role="status">Loading videos…</p>`
      : !list.length ? html`<${Empty} title="No videos found" text="Try other words or a username."/>`
      : html`<p class="fine song-hint">Pick where to start. The videos after it play next.</p>
        <ul class="clips" aria-label="4leaf videos">${list.map((v, i) => html`<li key=${v.id}><button class="vid" onClick=${() => pick(watchClips(list.slice(i, i + 20), s), [])}>
          <img src=${clipPic(v, 360)} alt="" loading="lazy"/><span class="vid-text"><b>${displayName(s.users[v.user_id])}</b>${v.title && html`<span>${v.title}</span>`}</span></button></li>`)}</ul>`}`;
}
/** 4leaf videos as something to put on. */
const watchClips = (list, s) => ({ id: list[0].id, ids: list.map((v) => v.id), title: list[0].title || "4leaf video", by: displayName(s.users[list[0].user_id]), watch: true });
/** Under a 4leaf video in the chat, while you're in a call there. */
export function WatchButton({ id, v, cid }) {
  const s = useStore();
  return s.call?.cid === cid && v ? html`<button class="btn btn-ghost sm" onClick=${() => playPick(cid, watchClips([{ ...v, id }], s), [], () => {})}><${Icon} name="play" size=${15}/>Watch together</button>` : null;
}
