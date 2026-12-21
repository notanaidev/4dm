// 4dm and 4leaf. 4dm lives inside 4leaf at 4leaf.pages.dev/dm/ (4leaf's dm function serves it from 4dm.pages.dev),
// sharing 4leaf's sign-in. 4leaf puts the page you came from in sessionStorage ("4dm:back") for the way back.
// The old address, 4dm.pages.dev, hands this device's chat keys over to your devices there, then sends you on.

export const LEAF = "https://4leaf.pages.dev";
export const HOME = LEAF + "/dm/"; // where 4leaf DMs lives now
export const OLD_ADDRESS = location.hostname === "4dm.pages.dev";
const BACK = "4dm:back";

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
