import { videoLink } from "./video.js";
import { STATIONS } from "./radio.js";
// A song in a chat is an ordinary (encrypted) message that reads "🎵 Title · Artist" with a YouTube link under it, so an
// app that doesn't know about songs still shows something useful. A message that's only a YouTube link counts too.
const LINK = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})(?![\w-])/;
// Something to watch together reads "🎬 Title · By", with a YouTube link or up to 20 4leaf videos under it, one a line.
const SONG = /^🎵 (.+)\nhttps:\/\/youtu\.be\/([\w-]{11})$/u;
const LEAF = /^https:\/\/4leaf\.pages\.dev\/\?short=[0-9a-f-]{36}$/i;

export const youtubeId = (text) => LINK.exec(text || "")?.[1] || null;
export const songText = ({ id, title, by, watch, ids, radio }) => radio ? `📻 ${radio}` : `${watch ? "🎬" : "🎵"} ${title.replace(/\s+/g, " ")}${by ? ` · ${by.replace(/\s+/g, " ")}` : ""}\n${ids ? ids.map(videoLink).join("\n") : `https://youtu.be/${id}`}`;
const named = (t) => { const cut = t.lastIndexOf(" · "); return cut > 0 ? { title: t.slice(0, cut), by: t.slice(cut + 3) } : { title: t, by: "" }; };
/** The song a message holds: { id, title, by }, or null. played: put on in a call, not a link someone pasted.
 *  radio: a station instead of one song; radioNow says what it's playing.
 *  watch: a video to watch together. ids: it's these 4leaf videos, one after another. */
export function songOf(body) {
  const m = SONG.exec(body || "");
  if (m) return { id: m[2], ...named(m[1]), played: true };
  const radio = /^📻 (.+)$/u.exec(body || "")?.[1];
  if (Object.hasOwn(STATIONS, radio)) return { radio, title: radio, by: "", played: true };
  if (body?.startsWith("🎬 ")) {
    const [head, ...links] = body.split("\n"), name = named(head.slice(3)), yt = links.length === 1 && /^https:\/\/youtu\.be\/([\w-]{11})$/.exec(links[0])?.[1];
    if (yt) return { id: yt, ...name, watch: true, played: true };
    if (links.length && links.length <= 20 && links.every((l) => LEAF.test(l))) { const ids = links.map((l) => l.slice(-36)); return { id: ids[0], ids, ...name, watch: true, played: true }; }
    return null;
  }
  const id = /^https?:\/\/\S+$/.test((body || "").trim()) && youtubeId(body);
  return id ? { id, title: "YouTube video", by: "" } : null;
}
/** Where a shared song is now, in seconds. `now` is the server's time in ms. */
export const placeIn = (row, now) => row.position + (row.playing ? Math.max(0, now - Date.parse(row.at)) / 1000 : 0);
/** Still going? A song whose listeners all vanished without leaving stops counting once it would have ended. */
export const songLive = (row, now) => !!row?.active && placeIn(row, now) < (row.length ? row.length + 8 : 3 * 3600);

const words = (t) => ` ${t.toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
const CHANGED = /karaoke|cover|nightcore|sped|slowed|reverb|remix|8d|instrumental|reaction|tutorial|kidz|kids|chipmunk|parody|live|version|hour|loop/i;
/** Another upload of `song` from a search's results, for when its own is blocked: the same artist and song names in the title, about
 *  as long, and not a cover or remix unless `song` is one. Null rather than a guess at a different song. */
export function otherVersion(song, list, blocked) {
  const names = song.title.replace(/\([^)]*\)|\[[^\]]*\]/g, " ").split(/\s[-–—|]\s|["“”]/).slice(0, 2).map(words).filter((w) => w.trim());
  if (!names.length) names.push(words(song.title));
  const fits = list.filter((x) => x.id !== song.id && !blocked.has(x.id) && (CHANGED.test(song.title) || !CHANGED.test(x.title))
    && names.every((w) => words(`${x.title} ${x.by}`).includes(w)) && (!song.secs || !x.secs || Math.abs(song.secs - x.secs) <= 25));
  return fits.find((x) => words(x.title).includes(words(song.by))) || fits[0] || null;
}
