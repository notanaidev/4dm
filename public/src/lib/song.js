// A song in a chat is an ordinary (encrypted) message that reads "🎵 Title · Artist" with a YouTube link under it, so an
// app that doesn't know about songs still shows something useful. A message that's only a YouTube link counts too.
const LINK = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})(?![\w-])/;
const SONG = /^🎵 (.+)\nhttps:\/\/youtu\.be\/([\w-]{11})$/u;

export const youtubeId = (text) => LINK.exec(text || "")?.[1] || null;
export const songText = ({ id, title, by }) => `🎵 ${title.replace(/\s+/g, " ")}${by ? ` · ${by.replace(/\s+/g, " ")}` : ""}\nhttps://youtu.be/${id}`;
/** The song a message holds: { id, title, by }, or null. played: put on in a call, not a link someone pasted. */
export function songOf(body) {
  const m = SONG.exec(body || "");
  if (m) {
    const cut = m[1].lastIndexOf(" · ");
    return { id: m[2], title: cut > 0 ? m[1].slice(0, cut) : m[1], by: cut > 0 ? m[1].slice(cut + 3) : "", played: true };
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
