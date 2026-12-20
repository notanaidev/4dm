// 4dm and 4leaf. 4dm lives inside 4leaf at 4leaf.pages.dev/dm/ (4leaf's dm function serves it from 4dm.pages.dev),
// sharing 4leaf's sign-in. 4leaf puts the page you came from in sessionStorage ("4dm:back") for the way back.
// The old address, 4dm.pages.dev, hands this device's chat keys over to your devices there, then sends you on.
//
// Older 4leaf versions linked to 4dm.pages.dev with a one-time sign-in code:
// 4leaf asks the dm-handoff function for a one-time code (it proves who you are with your 4leaf session), then opens
// 4dm at #/handoff/<code>?u=<your id>&to=<4dm route>&r=<4leaf route>. 4dm swaps the code for a sign-in once: the code
// works one time, for one minute, and never reaches a server in the address (it's after the #).
import { S, sb, SUPABASE_URL, SUPABASE_KEY } from "./store.js";

export const LEAF = "https://4leaf.pages.dev";
export const HOME = LEAF + "/dm/"; // where 4dm lives now
export const OLD_ADDRESS = location.hostname === "4dm.pages.dev";
const BACK = "4dm:back";

/** Inside 4leaf, with messages waiting for a key: 4dm's old address (4dm.pages.dev) may hold them on this same
 *  device. Visit it once a session; it hands its keys to this device (see Moved in shell.js) and comes straight back. */
export function fetchOldKeys() {
  if (location.hostname !== "4leaf.pages.dev" || !S.device) return; // the keys need this device registered first
  try { if (sessionStorage.getItem("4dm:handover")) return; sessionStorage.setItem("4dm:handover", "1"); } catch { return; }
  location.replace(`https://4dm.pages.dev/#/handover?back=${encodeURIComponent(location.hash || "#/")}`);
}

/** Where "Back to 4leaf" goes: the 4leaf page you came from, or 4leaf's home. */
export function leafURL() {
  try {
    const r = safeRoute(sessionStorage.getItem(BACK));
    if (r) return LEAF + "/" + r;
  } catch {}
  return LEAF + "/";
}

// Only plain 4leaf hash routes like "#/u/<id>" or "#/inbox" are kept for the way back.
const safeRoute = (r) => (typeof r === "string" && /^#\/[\w\-/]*$/.test(r) && r.length < 200 ? r : null);
const safeTo = (r) => (typeof r === "string" && /^#\/(u\/[0-9a-f-]{36}|c\/[0-9a-f-]{36})?$/.test(r) ? r : "#/");

/**
 * Called once at start-up, before 4dm looks at your session. Returns what happened, so the app can say so:
 * null (not opened from 4leaf), "same" (already signed in as you), "signedIn", "otherAccount" or "failed".
 */
export async function takeHandoff() {
  const m = location.hash.match(/^#\/handoff\/([A-Za-z0-9_-]{20,100})(?:\?(.*))?$/);
  if (!m) return null;
  const q = new URLSearchParams(m[2] || "");
  const back = safeRoute(q.get("r"));
  try { if (back) sessionStorage.setItem(BACK, back); } catch {}
  // Take the code out of the address (and so out of history) straight away; the page it asked for comes once
  // we know whose 4dm this is.
  const goTo = (hash) => { history.replaceState(null, "", location.pathname + location.search + hash); dispatchEvent(new HashChangeEvent("hashchange")); };
  goTo("#/");
  const to = safeTo(q.get("to"));

  const { data } = await sb.auth.getSession();
  const now = data.session?.user?.id;
  if (now && now === q.get("u")) { goTo(to); return "same"; }
  // Already signed in to 4dm as someone else: don't switch accounts because a link said so.
  if (now) return "otherAccount";
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/dm-handoff`, {
      method: "POST", headers: { "content-type": "application/json", apikey: SUPABASE_KEY },
      body: JSON.stringify({ code: m[1] }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.token_hash) return "failed";
    const { error } = await sb.auth.verifyOtp({ token_hash: body.token_hash, type: "magiclink" });
    if (error) return "failed";
    goTo(to);
    return "signedIn";
  } catch {
    return "failed";
  }
}
