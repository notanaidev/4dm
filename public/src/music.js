// Songs, and videos to watch: playing one just for you, or together with everyone in a chat who taps Listen or Watch.
// 4leaf's own videos play in a plain <video>; everything else here is about YouTube.
// The sound comes from YouTube's own player in an iframe. This talks to it with messages instead of loading YouTube's
// script, because a script on this page could read your chat keys. Nothing contacts YouTube until you press play.
import { signal, toast } from "./ui/kit.js";
import { S, sb, rpc, send, discard, hooks, notify, messageBody, loadMessages, leafVideo, clipURL } from "./store.js";
import { displayName } from "./lib/format.js";
import { radioNow } from "./lib/radio.js";
import { songOf, songText, placeIn, songLive, otherVersion } from "./lib/song.js";

export const PLAYER = "https://www.youtube-nocookie.com";
/** What this device is playing: { cid, mid, id, title, by, together, pick, state, t, at, length, muted, stuck }.
 *  radio: the station, when it's on; the song then follows the clock, not the chat's row.
 *  watch: a video, shown big. ids, item: it's these 4leaf videos, and the one that's on.
 *  pick: just chosen for the call; it's sent there once it really plays (YouTube blocks some uploads on other sites).
 *  state: "loading" | "playing" | "paused" | "ended". t: seconds in, as of `at`. stuck: the browser wants a tap on the video first. */
export const playing = signal(null);
let frame = null, heard = false, hello = 0, clock = 0; // clock: the server's time minus this device's
let seekAt = 0, seen = "", mine = false, stuckTimer = 0;

const patch = (p) => playing.get() && playing.set({ ...playing.get(), ...p });
const place = (n = playing.get()) => (n.t || 0) + (n.state === "playing" ? (Date.now() - n.at) / 1000 : 0);
export const serverNow = () => Date.now() + clock;
export const sharedIn = (cid) => (songLive(S.music[cid], serverNow()) ? S.music[cid] : null);

// ---------- YouTube's player ----------
const post = (m) => frame?.contentWindow?.postMessage(JSON.stringify({ ...m, id: "music", channel: "widget" }), PLAYER);
const isClip = () => frame?.tagName === "VIDEO"; // a 4leaf video, not YouTube's player
const CLIP = { playVideo: playClip, pauseVideo: () => frame.pause(), seekTo: (t) => { frame.currentTime = t; }, mute: () => { frame.muted = true; }, unMute: () => { frame.muted = false; } };
const cmd = (func, ...args) => (isClip() ? CLIP[func](...args) : post({ event: "command", func, args }));
function playClip() {
  const el = frame;
  el.play().catch((e) => e.name === "NotAllowedError" && frame === el && patch({ stuck: true }));
}
/** The dock hands over its player, an iframe or a <video>. Returns what to do when that one goes away. */
export function attach(el) {
  frame = el; greet();
  const gone = () => { if (frame === el) { frame = null; greet(); } };
  if (!isClip()) return gone;
  const at = () => patch({ t: el.currentTime, at: Date.now() }), on = (name, fn) => el.addEventListener(name, () => frame === el && playing.get()?.ids && fn());
  on("playing", () => { at(); onState(1); });
  on("pause", () => el.ended || onState(2));
  on("ended", () => onState(0));
  on("timeupdate", at);
  on("loadedmetadata", () => gotLength(el.duration));
  on("error", failed);
  load(playing.get());
  return gone;
}
function greet() {
  heard = false; clearInterval(hello);
  if (frame && !isClip()) hello = setInterval(() => (heard ? clearInterval(hello) : post({ event: "listening" })), 300);
}
export const playerURL = (n) => `${PLAYER}/embed/${n.id}?${new URLSearchParams({ enablejsapi: 1, origin: location.origin, autoplay: 1, playsinline: 1, controls: 0, rel: 0, start: Math.floor(n.t || 0) })}`;
function load(n) { // the next song in the same player, which keeps the browser's permission to make sound
  if (!!n?.ids !== isClip()) return; // the dock is about to swap players, and the new one starts by itself
  if (n.ids) return loadClip(n);
  if (heard) { cmd("loadVideoById", n.id, Math.max(0, n.t || 0)); watchStuck(); }
  else if (frame) { frame.src = playerURL(n); greet(); }
}
async function loadClip(n) {
  const el = frame, id = n.ids[n.item], v = await leafVideo(id).catch(() => null), src = v && await clipURL(v).catch(() => null), now = playing.get();
  if (frame !== el || now?.ids?.[now.item] !== id) return; // on to something else by now
  if (!src) return more(now) && now.together ? next().catch(() => {}) : failed(); // deleted since
  patch({ title: v.title || "4leaf video", by: displayName(S.users[v.user_id]) });
  el.src = src;
  if (now.t > 1) el.currentTime = place();
  playClip(); watchStuck();
}
function gotLength(secs) {
  const n = playing.get();
  patch({ length: secs });
  if (n.together && !S.music[n.cid]?.length) quiet("dm_music_length", { mid: n.mid, secs: rowLength(n), it: n.item });
}
const rowLength = (n) => (n.radio ? 86400 : n.length); // shortcut: a radio nobody turned off counts as over after a day, the most the server takes
function watchStuck() {
  clearTimeout(stuckTimer);
  stuckTimer = setTimeout(() => playing.get()?.state === "loading" && patch({ stuck: true }), 5000);
}

addEventListener("message", (e) => {
  if (e.origin !== PLAYER || !frame || isClip() || e.source !== frame.contentWindow) return;
  let m; try { m = JSON.parse(e.data); } catch { return; }
  if (!heard) { heard = true; cmd("addEventListener", "onError"); cmd("addEventListener", "onStateChange"); cmd("addEventListener", "onAutoplayBlocked"); }
  if (m.event === "onError") return failed();
  if (m.event === "onAutoplayBlocked") return patch({ stuck: true }); // iPhones often want a tap on the video itself
  if (m.event === "onStateChange") return onState(m.info);
  const i = m.info;
  if (!i || typeof i !== "object" || !playing.get()) return;
  if (i.videoData?.video_id && i.videoData.video_id !== playing.get().id) return; // still about the song before
  const p = {};
  if (typeof i.currentTime === "number") { p.t = i.currentTime; p.at = Date.now(); }
  if (typeof i.muted === "boolean") p.muted = i.muted;
  if (Object.keys(p).length) patch(p);
  if (i.duration > 0 && i.duration !== playing.get().length) gotLength(i.duration);
  if (typeof i.playerState === "number") onState(i.playerState);
});
function onState(s) {
  const n = playing.get();
  if (!n) return;
  const row = n.together && S.music[n.cid];
  if (s === 1 && n.state !== "playing") {
    clearTimeout(stuckTimer);
    patch({ state: "playing", stuck: false, at: Date.now() });
    if (n.pick) return announce();
    if (!row) return;
    if (n.radio) retune();
    else if (mine) { mine = false; share(true, n.t || 0); } // it took a moment to load here: that's where the song starts for everyone
    else if (!row.playing) cmd("pauseVideo");
    else align(true);
  } else if (s === 2 && n.state === "playing") patch({ state: "paused", t: place(n), at: Date.now() }); // only here; the others keep listening
  else if (s === 0 && n.state !== "ended") {
    patch({ state: "ended" });
    if (n.radio) { const { left } = radio(n); setTimeout(retune, left < 6 ? left * 1000 + 50 : 0, true); return; } // wait for the next song's turn
    if (!n.together) return;
    if (more(n)) return next().catch(() => {});
    setTimeout(() => {
      if (playing.get()?.mid !== n.mid || playing.get().state !== "ended") return; // someone put on another song
      quiet("dm_music_end", { mid: n.mid }); playing.set(null);
    }, 2500);
  }
}
export const blocked = new Set(); // ids of videos that turned out not to play here
function failed() {
  const n = playing.get();
  if (!n) return;
  if (!n.ids) blocked.add(n.id);
  if (n.radio && radio(n).id !== n.id) { heard = false; return retune(true); } // another of the station's songs stands in
  const next = n.pick && otherVersion(n.pick.song, n.pick.list, blocked);
  if (next) {
    playing.set({ ...n, ...next, state: "loading", t: 0, at: Date.now(), length: null, stuck: false });
    heard = false; load(playing.get()); // a player that hit an error starts over
    return watchStuck();
  }
  toast(n.ids ? "That video won't play here." : n.pick ? `YouTube doesn't let that ${n.watch ? "video" : "song"} play here. Pick another one.` : "YouTube doesn't let this one play here. Search for another version of it.", "error");
  stop();
  n.pick?.again();
}

// ---------- Listening together ----------
async function ask(name, args) {
  const sent = Date.now(), r = await rpc(name, args);
  if (r?.now) clock = Date.parse(r.now) - (sent + Date.now()) / 2;
  if (r?.row) { S.music[r.row.conversation_id] = r.row; notify(); }
  return r?.row || null;
}
const quiet = (name, args) => rpc(name, { cid: playing.get().cid, ...args }).catch(() => {});
/** Jump to where everyone else is, if this player has drifted. */
function align(now) {
  const n = playing.get(), row = n?.together && !n.radio && S.music[n.cid];
  if (!row?.playing || n.state !== "playing" || (!now && Date.now() - seekAt < 8000)) return;
  const to = placeIn(row, serverNow());
  if (Math.abs(place(n) - to) > 1.5) { seekAt = Date.now(); patch({ t: to, at: Date.now() }); cmd("seekTo", to, true); }
}
setInterval(() => align(), 3000);
const radio = (n) => radioNow(n.radio, serverNow(), blocked);
/** Put the player on what the station is playing now. again: even if that's the song that just ended here. */
function retune(again) {
  const n = playing.get();
  if (!n?.radio || (n.state === "paused" && !again)) return;
  const { left, ...song } = radio(n);
  if (song.id !== n.id || (again && n.state === "ended")) {
    playing.set({ ...n, ...song, state: "loading", length: null, stuck: false, at: Date.now() });
    load(playing.get()); return watchStuck();
  }
  if (n.state === "playing" && Math.abs(place(n) - song.t) > 1.5 && Date.now() - seekAt > 8000) { seekAt = Date.now(); patch({ t: song.t, at: Date.now() }); cmd("seekTo", song.t, true); }
}
setInterval(() => retune(), 1000);
function share(play, pos) {
  const { cid, mid, item: it } = playing.get(), before = S.music[cid];
  // Take it as done right away, or this player would obey the old state in the moment before the server answers.
  if (before) S.music[cid] = { ...before, playing: play, position: pos, at: new Date(serverNow()).toISOString() };
  notify();
  return ask("dm_music_set", { cid, mid, play, pos, it }).then((row) => row && (seen = row.at), (e) => { S.music[cid] = before; toast(e.message, "error"); });
}

/** The shared song in a chat changed (live update, or after reconnecting). */
async function follow(cid) {
  const n = playing.get(), row = S.music[cid];
  if (!n?.together || n.cid !== cid) return;
  if (!row?.active || !row.listeners.includes(S.user.id)) { if (n.state !== "ended") playing.set(null); return; }
  const same = row.message_id === n.mid && row.item === n.item;
  if (row.at === seen && same) return;
  seen = row.at;
  if (!same) {
    const song = await songAt(cid, row.message_id);
    if (S.music[cid] !== row || playing.get()?.cid !== cid) return;
    if (!song) return stop();
    mine = false;
    playing.set(tuned({ ...n, ...PLAIN, ...song, mid: row.message_id, item: row.item, state: "loading", length: null, stuck: false, t: placeIn(row, serverNow()), at: Date.now() }));
    return load(playing.get());
  }
  if (n.radio) return;
  const to = placeIn(row, serverNow());
  if (Math.abs(place(n) - to) > 1.5) { patch({ t: to, at: Date.now() }); cmd("seekTo", to, true); }
  if (row.playing && n.state !== "playing") cmd("playVideo");
  if (!row.playing && n.state === "playing") cmd("pauseVideo");
}
hooks.music.add(follow);
hooks.signOut.add(() => playing.set(null));

/** A song put on in a call shows in the chat only while it plays; after that it would just be clutter. */
export const songOver = (m) => !m.media_kind && !m.locked && !m.pending && !!songOf(m.body)?.played && sharedIn(m.conversation_id)?.message_id !== m.id && playing.get()?.mid !== m.id;

const songs = {}; // message id -> song, for shared songs further back than the loaded messages
export async function songAt(cid, mid) {
  const here = S.msgs[cid]?.list.find((m) => m.id === mid);
  if (here) return songOf(here.body);
  return (songs[mid] ||= await messageBody(mid).then(songOf, () => null));
}

const PLAIN = { watch: false, ids: null, item: 0, radio: null };
const tuned = (n) => (n.radio ? { ...n, ...radio(n) } : n); // with the song the station is on
function start(n) {
  const old = playing.get();
  if (old?.together && (old.cid !== n.cid || !n.together)) quiet("dm_music_leave", {});
  playing.set(tuned({ state: "loading", t: 0, at: Date.now(), length: null, muted: false, stuck: false, ...PLAIN, ...n }));
  if (old) load(playing.get()); // the dock is already there; otherwise it opens with this song
  watchStuck();
}
/** Just for you. */
export const playHere = (cid, mid, song) => start({ ...song, cid, mid, together: false });
/** For everyone in the chat who's listening. */
export async function playTogether(cid, mid, song) {
  const row = await ask("dm_music_play", { cid, mid });
  if (!row) return;
  seen = row.at; mine = true;
  start({ ...song, cid, mid, together: true });
}
export async function listen(cid) {
  const row = await ask("dm_music_join", { cid });
  const song = row && await songAt(cid, row.message_id);
  if (!song) throw new Error(row ? "This device can't open that song's message yet." : "That has finished.");
  seen = row.at; mine = false;
  start({ ...song, item: row.item, cid, mid: row.message_id, together: true, t: placeIn(row, serverNow()) });
}
/** Is there another 4leaf video after this one? */
export const more = (n) => !!n.ids && n.item + 1 < n.ids.length;
/** On to it, for everyone. All the players ask when a video ends; the server only counts the first. */
export async function next() {
  const { cid, mid, item } = playing.get();
  await ask("dm_music_step", { cid, mid, was: item, nxt: item + 1 });
  return follow(cid);
}
export function stop() {
  if (playing.get()?.together) quiet("dm_music_leave", {});
  clearTimeout(stuckTimer);
  playing.set(null);
}
/** Play or pause: for everyone when listening together, except that a player paused only here just catches up. */
export function toggle() {
  const n = playing.get(), row = n?.together && S.music[n.cid];
  if (!n) return;
  if (n.radio) return n.state === "playing" ? cmd("pauseVideo") : (retune(true), playing.get().id === n.id && cmd("playVideo")); // only here, and back to live
  if (!row) return n.state === "playing" ? cmd("pauseVideo") : (n.state === "ended" && cmd("seekTo", 0, true), cmd("playVideo"));
  if (row.playing && n.state !== "playing") { cmd("playVideo"); return align(true); }
  const t = place(n);
  share(!row.playing, row.playing ? t : row.position);
  cmd(row.playing ? "pauseVideo" : "playVideo");
}
export function seek(to) {
  const n = playing.get(), row = n?.together && S.music[n.cid];
  patch({ t: to, at: Date.now() }); cmd("seekTo", to, true);
  if (row) share(row.playing, to);
}
/** Only on this device. */
export function mute() { const m = !playing.get().muted; cmd(m ? "mute" : "unMute"); patch({ muted: m }); }

// ---------- Finding and sending ----------
/** kind "video": anything on YouTube, not just music. */
export async function findSongs(q, kind) {
  const { data, error } = await sb.functions.invoke("dm-music", { body: { q, kind } });
  if (error) throw new Error((await error.context?.json?.().catch(() => null))?.error || "Couldn't search. Check your connection and try again.");
  return data;
}
/** Put on a song for a chat. If its upload is blocked, another one from `list` stands in; again(): none of them played. */
export const playPick = (cid, song, list, again) =>
  start({ ...(blocked.has(song.id) && otherVersion(song, list, blocked)) || song, cid, mid: null, together: false, pick: { song, list, again } });
/** The song you picked plays: send it to the chat, and from here on everyone there can listen in step. */
async function announce() {
  const { cid, pick, ...song } = playing.get(), here = () => playing.get()?.pick === pick; // false once you close it or put on another
  if (pick.sending) return;
  pick.sending = true;
  try {
    if (!S.msgs[cid]) await loadMessages(cid); // in the call, but looking at something else
    const [m] = await send(cid, { text: songText(song) });
    if (m.pending) { discard(cid, m.id); throw new Error("Couldn't put that on. Check your connection and try again."); }
    if (!here()) return;
    const row = await ask("dm_music_play", { cid, mid: m.id });
    if (!here()) return playing.get() || rpc("dm_music_leave", { cid });
    if (!row) throw new Error("Couldn't play that for the call. Try again.");
    const n = playing.get();
    seen = row.at; mine = false;
    patch({ mid: m.id, together: true, pick: null });
    if (n.length) quiet("dm_music_length", { mid: m.id, secs: rowLength(n), it: n.item });
    share(n.state === "playing", place());
  } catch (e) { toast(e.message, "error"); if (here()) stop(); }
}
