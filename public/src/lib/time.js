// Time helpers. Pure: every function takes `now` so it can be tested.
export const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;

/** "now", "4m", "3h", "2d", or a date for anything older than a week. */
export function ago(ts, now = Date.now()) {
  const d = Math.max(0, now - ts);
  if (d < MIN) return "now";
  if (d < HOUR) return `${Math.floor(d / MIN)}m`;
  if (d < DAY) return `${Math.floor(d / HOUR)}h`;
  if (d < 7 * DAY) return `${Math.floor(d / DAY)}d`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Clock time like "9:41 PM" in the viewer's locale. */
export const clock = (ts) => new Date(ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** "Today", "Yesterday", or "Mon, Dec 14". */
export function dayLabel(ts, now = Date.now()) {
  const start = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const diff = Math.round((start(now) - start(ts)) / DAY);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return new Date(ts).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

/** Time left until `expiresAt`: "23h left", "12m left", "Expiring". */
export function left(expiresAt, now = Date.now()) {
  const d = expiresAt - now;
  if (d < MIN) return "Expiring";
  if (d < HOUR) return `${Math.floor(d / MIN)}m left`;
  return `${Math.floor(d / HOUR)}h left`;
}
