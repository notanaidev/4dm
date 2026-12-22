// A song in a chat is an ordinary (encrypted) message that reads "🎵 Title · Artist" with a YouTube link under it, so an
// app that doesn't know about songs still shows something useful. A message that's only a YouTube link counts too.
const LINK = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})(?![\w-])/;
const SONG = /^🎵 (.+)\nhttps:\/\/youtu\.be\/([\w-]{11})$/u;

export const youtubeId = (text) => LINK.exec(text || "")?.[1] || null;
export const songText = ({ id, title, by }) => `🎵 ${title.replace(/\s+/g, " ")}${by ? ` · ${by.replace(/\s+/g, " ")}` : ""}\nhttps://youtu.be/${id}`;
/** The song a message holds: { id, title, by }, or null. */
export function songOf(body) {
  const m = SONG.exec(body || "");
  if (m) {
    const cut = m[1].lastIndexOf(" · ");
    return { id: m[2], title: cut > 0 ? m[1].slice(0, cut) : m[1], by: cut > 0 ? m[1].slice(cut + 3) : "" };
  }
  const id = /^https?:\/\/\S+$/.test((body || "").trim()) && youtubeId(body);
  return id ? { id, title: "YouTube video", by: "" } : null;
}
/** Where a shared song is now, in seconds. `now` is the server's time in ms. */
export const placeIn = (row, now) => row.position + (row.playing ? Math.max(0, now - Date.parse(row.at)) / 1000 : 0);
/** Still going? A song whose listeners all vanished without leaving stops counting once it would have ended. */
export const songLive = (row, now) => !!row?.active && placeIn(row, now) < (row.length ? row.length + 8 : 3 * 3600);
