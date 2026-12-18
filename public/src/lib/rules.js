// App rules that don't depend on the browser, so they're unit tested (see test/rules.test.js).
import { DAY } from "./time.js";

export const STORY_TTL = DAY; // stories disappear 24 hours after they're posted
export const SNAP_SECONDS = [3, 5, 10, 0]; // 0 = no limit (closes when you tap)

/** Story items still visible at `now`, oldest first. */
export const liveItems = (items, now = Date.now()) =>
  items.filter((i) => i.createdAt + STORY_TTL > now).sort((a, b) => a.createdAt - b.createdAt);

/**
 * Story ring: how much of the newest item's 24 hours is left (1 = just posted, 0 = gone),
 * and whether everything in it has been seen.
 */
export function ringState(items, seen, now = Date.now()) {
  const live = liveItems(items, now);
  if (!live.length) return null;
  const newest = live[live.length - 1];
  return {
    left: Math.max(0, Math.min(1, (newest.createdAt + STORY_TTL - now) / STORY_TTL)),
    unseen: live.some((i) => !seen[i.id]),
    expiresAt: newest.createdAt + STORY_TTL,
  };
}

/**
 * Chat clean-up. "24h": messages older than a day go. "view": messages already viewed go once
 * you leave the chat. Saved messages always stay, and so does anything not yet opened.
 */
export function pruneMessages(messages, mode, me, now = Date.now()) {
  return messages.filter((m) => {
    if (m.saved) return true;
    if (m.kind !== "text" && m.from !== me && !m.openedAt) return true; // unopened snap waits for you
    if (mode === "24h") return now - m.createdAt < DAY;
    if (mode === "view") {
      // Yours go once the other person has seen them; theirs once you have.
      const viewed = m.from === me ? m.status === "seen" || m.status === "opened" : !!m.viewedAt;
      return !viewed;
    }
    return true;
  });
}

const USERNAME = /^[a-z0-9_]{3,20}$/;
/** null when fine, otherwise the problem in plain words. */
export function usernameProblem(name, taken = []) {
  if (!name) return "Pick a username.";
  if (name.length < 3) return "At least 3 characters.";
  if (name.length > 20) return "20 characters at most.";
  if (!USERNAME.test(name)) return "Use lowercase letters, numbers and _ only.";
  if (taken.includes(name)) return "That username is taken.";
  return null;
}

/**
 * What a message's state line says. Nothing in demo mode is sent anywhere, so the user's own
 * new messages say exactly that; only the sample conversations carry delivered/seen states.
 */
export function statusText(m) {
  switch (m.status) {
    case "local": return "Not sent · demo";
    case "delivered": return "Delivered";
    case "seen": return "Seen";
    case "opened": return "Opened";
    default: return "";
  }
}

/** Case-insensitive match on name or username. */
export const matches = (u, q) => {
  q = q.trim().toLowerCase().replace(/^@/, "");
  return !q || u.name.toLowerCase().includes(q) || u.username.includes(q);
};
