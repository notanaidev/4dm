// Pure helpers for showing people, chats and messages. No browser APIs, so they're unit tested.
import { DAY } from "./time.js";
import { songOf } from "./song.js";

export const CLOUD = "https://res.cloudinary.com/vfengiep";

export const displayName = (u) => u?.display_name || u?.username || "Someone";

/** Up to two letters for an avatar without a picture, like 4leaf's. */
export function initials(u) {
  const words = displayName(u).trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] || "?") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}

/** A group's name, or its people: "Maya, Theo and 2 others". DMs are named after the other person. */
export function convoTitle(c, users, me) {
  if (!c) return "";
  if (c.kind === "channel") return "#" + c.name;
  if (c.kind === "group" && c.name) return c.name;
  const others = (c.members || []).filter((id) => id !== me).map((id) => displayName(users[id]));
  if (!others.length) return c.kind === "group" ? "Just you" : "Deleted account";
  if (others.length <= 3) return others.length === 1 ? others[0] : others.slice(0, -1).join(", ") + " and " + others.at(-1);
  return `${others.slice(0, 2).join(", ")} and ${others.length - 2} others`;
}

/** The chat list's second line. */
export function lastLine(c, users, me) {
  if (!c.last_kind) return c.kind === "group" ? `${(c.members || []).length} members` : "Say hi";
  const who = c.last_author === me ? "You" : displayName(users[c.last_author]);
  if (c.last_kind === "system") return `${who} ${c.last_body}`;
  const song = songOf(c.last_body);
  const what = (song ? `🎵 ${song.title}` : c.last_body) || (c.last_ct ? "Encrypted message" : `sent a ${mediaName(c.last_media).toLowerCase()}`);
  return c.kind === "group" || c.last_author === me ? `${who}: ${what}` : what;
}

/**
 * Discord-style runs: a message starts a new block (name and avatar shown) when the author changes,
 * more than 7 minutes pass, it's a reply or system line, or a new day starts (with a divider).
 */
export function groupMessages(list) {
  let prev = null;
  return list.map((m) => {
    const t = Date.parse(m.created_at);
    const pt = prev && Date.parse(prev.created_at);
    const day = !prev || new Date(t).toDateString() !== new Date(pt).toDateString();
    const head = day || m.kind === "system" || prev.kind === "system" || !!m.reply_to
      || m.author_id !== prev.author_id || t - pt > 7 * 60e3;
    prev = m;
    return { m, head, day };
  });
}

/** Splits text into plain parts and http(s) links, so links can be clickable without HTML injection. */
export function linkify(text) {
  const out = [], re = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]}]/gi;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: m[0], href: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export const mediaName = (kind) => ({ video: "Video", audio: "Voice message" })[kind] || "Picture";

/** Cloudinary address for an attachment. Videos are served as H.264 MP4 and voice as MP3, so every browser plays them. */
export function mediaURL(path, kind, variant = "full") {
  if (kind === "audio") return `${CLOUD}/video/upload/${path}.mp3`;
  if (kind === "video") {
    return variant === "poster" ? `${CLOUD}/video/upload/so_0,c_limit,w_640,h_640/${path}.jpg`
      : `${CLOUD}/video/upload/c_limit,w_1280,h_1280,q_auto,vc_h264/${path}.mp4`;
  }
  return `${CLOUD}/image/upload/${variant === "thumb" ? "c_limit,w_640,h_640" : "c_limit,w_1600,h_1600"},f_auto,q_auto/${path}`;
}

/** Size an attachment fits in (max 400x320 like Discord), keeping its shape. */
export function fitBox(w, h, maxW = 400, maxH = 320) {
  if (!(w > 0 && h > 0)) return { w: maxW, h: Math.round(maxW * 0.6) };
  const s = Math.min(1, maxW / w, maxH / h);
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** "Maya is typing…", "Maya and Theo are typing…", "Several people are typing…" */
export function typingText(names) {
  if (!names.length) return "";
  if (names.length === 1) return `${names[0]} is typing…`;
  if (names.length <= 3) return `${names.slice(0, -1).join(", ")} and ${names.at(-1)} are typing…`;
  return "Several people are typing…";
}

/** Timestamp for a message header: "Today at 9:41 PM", "Yesterday at …", or a date. */
export function stamp(iso, now = Date.now(), clock = (t) => new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })) {
  const t = Date.parse(iso), start = (x) => new Date(x).setHours(0, 0, 0, 0);
  const days = Math.round((start(now) - start(t)) / DAY);
  if (days === 0) return `Today at ${clock(t)}`;
  if (days === 1) return `Yesterday at ${clock(t)}`;
  return new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) + ` ${clock(t)}`;
}

/** Username rules, matching 4leaf's database check. null when fine. */
export function usernameProblem(name) {
  if (!name) return "Pick a username.";
  if (name.length < 3) return "At least 3 characters.";
  if (name.length > 20) return "20 characters at most.";
  if (!/^[a-z0-9_]+$/.test(name)) return "Use lowercase letters, numbers and _ only.";
  return null;
}

/** A profile banner, cropped to 3:1 around what matters in the picture. */
export const bannerURL = (path) => `${CLOUD}/image/upload/c_fill,w_1200,h_400,g_auto,f_auto,q_auto/${path}`;
const SITES = { "instagram.com": "Instagram", "tiktok.com": "TikTok", "youtube.com": "YouTube", "youtu.be": "YouTube", "x.com": "X", "twitter.com": "X",
  "github.com": "GitHub", "spotify.com": "Spotify", "twitch.tv": "Twitch", "soundcloud.com": "SoundCloud", "pinterest.com": "Pinterest", "4leaf.pages.dev": "4leaf" };
/** "Instagram" for an Instagram link; otherwise the site's address. */
export function siteName(url) {
  try { const h = new URL(url).hostname.replace(/^(www|m|open)\./, ""); return SITES[h] || h; } catch { return url; }
}
export const ACTIVITY = { playing: "Playing", listening: "Listening to", watching: "Watching" };
