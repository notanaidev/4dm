// Songs in chats: the card a song message shows, "Add a song", the bar that says what's playing, and the player.
import { html, useState, useEffect, useRef } from "../vendor/preact-htm.js";
import { useStore } from "../store.js";
import { playing, attach, playerURL, sharedIn, songAt, playHere, playTogether, listen, stop, toggle, seek, mute, findSongs, playPick, blocked } from "../music.js";
import { youtubeId } from "../lib/song.js";
import { Sheet, signal, toast, Empty } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { displayName, CLOUD } from "../lib/format.js";

const run = (fn) => fn().catch((e) => toast(e.message, "error"));
const mins = (t) => { t = Math.max(0, Math.floor(t || 0)); const h = Math.floor(t / 3600), s = String(t % 60).padStart(2, "0"); return h ? `${h}:${String(Math.floor(t / 60) % 60).padStart(2, "0")}:${s}` : `${Math.floor(t / 60)}:${s}`; };
/** A song's picture, through Cloudinary so YouTube never sees who is reading. */
function Cover({ id }) {
  const [bad, setBad] = useState(false);
  return html`<span class="cover" aria-hidden="true">${bad ? html`<${Icon} name="music" size=${26}/>`
    : html`<img src=${`${CLOUD}/image/fetch/c_fill,ar_1:1,w_160,f_auto,q_auto/${encodeURIComponent(`https://i.ytimg.com/vi/${id}/mqdefault.jpg`)}`} alt="" loading="lazy" onError=${() => setBad(true)}/>`}</span>`;
}
/** "starry", "You and starry", "You, starry and 2 more" */
function who(ids, s) {
  const names = [...ids].sort((a, b) => (b === s.user.id) - (a === s.user.id)).map((id) => (id === s.user.id ? "You" : displayName(s.users[id])));
  return names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] || "Nobody";
}

/** A song message. */
export function SongCard({ m, song }) {
  const s = useStore(), now = playing.use(), cid = m.conversation_id;
  const [busy, setBusy] = useState(false);
  const shared = sharedIn(cid)?.message_id === m.id && sharedIn(cid), mineNow = now?.mid === m.id;
  const act = (fn) => async () => { setBusy(true); await run(fn); setBusy(false); };
  return html`<div class=${"song" + (mineNow ? " on" : "")}>
    <${Cover} id=${song.id}/>
    <span class="song-text"><b>${song.title}</b><small>${shared ? `${who(shared.listeners, s)} listening` : song.by || "YouTube"}</small></span>
    ${!m.pending && html`<span class="song-btns">
      ${mineNow ? html`<button class="btn btn-sun sm" onClick=${toggle}><${Icon} name=${now.state === "playing" ? "pause" : "play"} size=${15}/>${now.state === "playing" ? "Pause" : "Play"}</button>`
        : shared ? html`<button class="btn btn-sun sm" disabled=${busy} onClick=${act(() => listen(cid))}><${Icon} name="play" size=${15}/>Listen too</button>`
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
    <${Icon} name="music" size=${18}/>
    <span class="grow"><b>${song.title}</b> <span class="muted">${others.length ? `${who(others, s)} listening` : "Playing on another of your devices"}</span></span>
    <button class="btn btn-sun sm" disabled=${busy} onClick=${async () => { setBusy(true); await run(() => listen(c.id)); setBusy(false); }}>Listen</button>
    <button class="icon-btn sm" onClick=${() => hidden.set(row.message_id)} aria-label="Hide" title="Hide"><${Icon} name="x" size=${16}/></button>
  </div>`;
}

/** The player. YouTube's rules: at least 200 by 200, always in view while it plays, with nothing on top of it. */
export function MusicDock() {
  const n = playing.use();
  useEffect(() => { if (n) document.body.dataset.music = "on"; else delete document.body.dataset.music; }, [!!n]);
  return n ? html`<${Player} n=${n}/>` : null;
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
  return html`<section class="music" aria-label="Music">
    <div class="music-video"><iframe ref=${attach} src=${src.current} title=${`YouTube player: ${n.title}`} allow="autoplay; encrypted-media" referrerpolicy="strict-origin-when-cross-origin"/></div>
    <div class="music-side">
      <div class="music-text"><b>${n.title}</b>
        <small role="status" class=${n.stuck ? "tap" : ""}>${n.stuck ? "Tap the video to start it" : n.pick ? "Starting…" : row && !row.playing ? "Paused for everyone" : row ? `${who(row.listeners, s)} listening` : n.by || "Just you"}</small></div>
      <input type="range" min="0" max=${n.length || 1} step="1" value=${n.length ? t : 0} disabled=${!n.length} style=${`--at:${n.length ? (t / n.length) * 100 : 0}%`}
        aria-label=${n.together ? "Place in the song, for everyone" : "Place in the song"} aria-valuetext=${`${mins(t)} of ${mins(n.length)}`}
        onInput=${(e) => setDrag(+e.target.value)} onChange=${(e) => { setDrag(null); seek(+e.target.value); }}/>
      <div class="music-time" aria-hidden="true"><span>${mins(t)}</span><span>${n.length ? mins(n.length) : ""}</span></div>
      <div class="music-btns">
        <button class="icon-btn" onClick=${mute} aria-pressed=${String(!!n.muted)} aria-label=${n.muted ? "Unmute for me" : "Mute for me"} title=${n.muted ? "Unmute for me" : "Mute for me"}><${Icon} name=${n.muted ? "speakerOff" : "speaker"} size=${20}/></button>
        <button class="music-play" onClick=${toggle} aria-label=${on ? "Pause" : "Play"} title=${(on ? "Pause" : "Play") + (n.together ? " for everyone" : "")}><${Icon} name=${on ? "pause" : "play"} size=${22}/></button>
        <button class="icon-btn" onClick=${stop} aria-label=${n.together ? "Stop listening" : "Close the player"} title=${n.together ? "Stop listening" : "Close"}><${Icon} name="x" size=${20}/></button>
      </div>
    </div>
  </section>`;
}

/** Find a song and play it in the call you're in (the music button in the call's controls). */
const songsOpen = signal(false);
export const openSongs = () => songsOpen.set(true);
export function SongHost() {
  const s = useStore(), open = songsOpen.use();
  useEffect(() => { if (!s.call) songsOpen.set(false); }, [!!s.call]);
  return open && s.call ? html`<${SongSheet} cid=${s.call.cid} onClose=${() => songsOpen.set(false)}/>` : null;
}
let before = { q: "", found: null }; // the last search, so it's still there when you come back for another song
function SongSheet({ cid, onClose }) {
  const [q, setQ] = useState(before.q);
  const [found, setFound] = useState(before.found); // null: nothing searched yet
  const [note, setNote] = useState(""), [searching, setSearching] = useState(false);
  const last = useRef(before.q), input = useRef();
  const search = async (text = q) => {
    text = text.trim();
    input.current?.closest(".sheet").focus({ preventScroll: true }); // puts the phone's keyboard away, so the songs get the screen
    if (!text || text === last.current) return;
    last.current = text; setSearching(true); setNote("");
    try {
      const r = await findSongs(text);
      if (last.current !== text) return;
      setFound(r.results); before = { q: text, found: r.results };
      if (r.off) setNote("Searching by name isn't turned on yet. Paste a YouTube link instead.");
    } catch (e) { if (last.current === text) { last.current = ""; setFound([]); setNote(e.message); } }
    setSearching(false);
  };
  const typed = (v) => { setQ(v); if (youtubeId(v)) search(v); }; // a pasted link doesn't need Enter
  const start = (x) => { onClose(); playPick(cid, x, found, openSongs); };
  return html`<${Sheet} title="Play music" onClose=${onClose}>
    <form class="row-input song-find" onSubmit=${(e) => { e.preventDefault(); search(); }}>
      <input ref=${input} class="input" type="search" enterkeyhint="search" maxLength="200" value=${q} placeholder="Song or YouTube link" aria-label="Song name or YouTube link" autofocus onInput=${(e) => typed(e.target.value)}/>
      <button class=${"btn btn-ghost" + (searching ? " busy" : "")} disabled=${!q.trim() || searching} aria-label="Search" title="Search"><${Icon} name="search" size=${20}/></button>
    </form>
    <p class="sr-only" role="status">${searching ? "Searching" : found ? `${found.length} songs found` : ""}</p>
    ${note && html`<p class="song-note" role="alert">${note}</p>`}
    ${found?.length > 0 ? html`<p class="fine song-hint">Tap a song to play it in the call.</p>
      <ul class="pick-list songs" aria-label="Songs">${found.map((x) => html`<li key=${x.id}>
        <button class="pick" disabled=${blocked.has(x.id)} onClick=${() => start(x)}><${Cover} id=${x.id}/>
          <span class="pick-main"><b>${x.title}</b><small>${blocked.has(x.id) ? "Blocked by YouTube" : `${x.by}${x.secs ? ` · ${mins(x.secs)}` : ""}`}</small></span>
          <span class="song-go" aria-hidden="true"><${Icon} name="play" size=${16}/></span></button></li>`)}</ul>`
      : found && !note ? html`<${Empty} icon="music" title="No songs found" text="Try the artist's name too, or paste a YouTube link."/>`
      : !found && html`<p class="sheet-text song-how">Everyone in the call can tap Listen to hear it at the same time as you, and mute it just for themselves.</p>`}
  <//>`;
}
