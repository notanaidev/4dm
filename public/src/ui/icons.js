// 4dm's own line icons (24px grid, 2px round strokes).
import { html } from "../vendor/preact-htm.js";

const P = {
  reply: html`<path d="M9.5 7 4.5 12l5 5"/><path d="M4.5 12h9a6 6 0 0 1 6 6v1"/>`,
  edit: html`<path d="M14.5 5.5l4 4L9 19H5v-4l9.5-9.5Z"/><path d="M12.5 7.5l4 4"/>`,
  smile: html`<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14a4.5 4.5 0 0 0 7 0"/><circle cx="9" cy="10" r=".9" fill="currentColor"/><circle cx="15" cy="10" r=".9" fill="currentColor"/>`,
  attach: html`<path d="M19 11.5l-7.2 7.2a4.5 4.5 0 0 1-6.4-6.4l7.6-7.6a3 3 0 0 1 4.3 4.3l-7.5 7.5a1.5 1.5 0 0 1-2.1-2.1l6.8-6.8"/>`,
  crown: html`<path d="M4 17.5 3 8l5 4 4-6 4 6 5-4-1 9.5Z"/><path d="M5 20.5h14"/>`,
  at: html`<circle cx="12" cy="12" r="3.5"/><path d="M15.5 12v1.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.3 6.7"/>`,
  menu: html`<path d="M4 7h16M4 12h16M4 17h16"/>`,
  phone: html`<path d="M5.5 3.5h3l1.5 4.5-2 1.5a11 11 0 0 0 6.5 6.5l1.5-2 4.5 1.5v3a2 2 0 0 1-2 2A16.5 16.5 0 0 1 3.5 5.5a2 2 0 0 1 2-2Z"/>`,
  hangup: html`<path d="M3 13.5a14 14 0 0 1 18 0l-1.2 3.3-4-1.1-.3-2.6a10 10 0 0 0-7 0l-.3 2.6-4 1.1Z"/>`,
  mic: html`<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>`,
  micOff: html`<path d="M15 9.5V6a3 3 0 0 0-5.8-1M9 9v2a3 3 0 0 0 4.6 2.5M5.5 11a6.5 6.5 0 0 0 10.4 5.2M18.5 11a6.5 6.5 0 0 1-.6 2.7M12 17.5V21M4 4l16 16"/>`,
  videoOff: html`<path d="M10 6.5h4a1.5 1.5 0 0 1 1.5 1.5v4l5-3v6.5M15.5 16a1.5 1.5 0 0 1-1.5 1.5H4.5A1.5 1.5 0 0 1 3 16V8a1.5 1.5 0 0 1 1.5-1.5M3 3l18 18"/>`,
  down: html`<path d="M6 9.5l6 6 6-6"/>`,
  bell: html`<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15Z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>`,
  camera: html`<path d="M4 7h3l2-2.5h6L17 7h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.5"/>`,
  chat: html`<path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/>`,
  stories: html`<circle cx="12" cy="12" r="8.5" stroke-dasharray="3.6 2.6"/><circle cx="12" cy="12" r="3"/>`,
  friends: html`<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2c2.8.4 4.6 2.6 5 5.8"/>`,
  search: html`<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>`,
  plus: html`<path d="M12 5v14M5 12h14"/>`,
  x: html`<path d="M6 6l12 12M18 6 6 18"/>`,
  back: html`<path d="M15 5l-7 7 7 7"/>`,
  next: html`<path d="M9 5l7 7-7 7"/>`,
  send: html`<path d="M4.5 12 20 4.5 15 20l-3.2-6.3L4.5 12Z"/><path d="M11.8 13.7 20 4.5"/>`,
  flip: html`<path d="M4.5 10a7.5 7.5 0 0 1 13.8-3.4"/><path d="M19 3.5V7h-3.5"/><path d="M19.5 14a7.5 7.5 0 0 1-13.8 3.4"/><path d="M5 20.5V17h3.5"/>`,
  bolt: html`<path d="M13 3 5.5 13.5H11L10 21l8.5-11H13l0-7Z"/>`,
  image: html`<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.5" cy="10" r="1.5"/><path d="m21 15.5-4.5-4.5L8 19.5"/>`,
  video: html`<rect x="3" y="6.5" width="12.5" height="11" rx="2.5"/><path d="m15.5 10.5 5-3v9l-5-3"/>`,
  user: html`<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c0-4.1 3.4-7.5 7.5-7.5s7.5 3.4 7.5 7.5"/>`,
  userPlus: html`<circle cx="10" cy="8" r="3.6"/><path d="M3.5 20c0-3.6 2.9-6.5 6.5-6.5 1.4 0 2.7.4 3.7 1.2"/><path d="M18.5 13v7M15 16.5h7"/>`,
  userMinus: html`<circle cx="10" cy="8" r="3.6"/><path d="M3.5 20c0-3.6 2.9-6.5 6.5-6.5 1.4 0 2.7.4 3.7 1.2"/><path d="M15 16.5h7"/>`,
  settings: html`<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>`,
  check: html`<path d="m5 12.5 4.5 4.5L19 7.5"/>`,
  checks: html`<path d="m2.5 12.5 4.5 4.5 9.5-9.5"/><path d="m12.5 16.5.5.5 9.5-9.5"/>`,
  clock: html`<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>`,
  lock: html`<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>`,
  eye: html`<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>`,
  trash: html`<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>`,
  more: html`<circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/>`,
  bookmark: html`<path d="M7 4h10v16.5l-5-4-5 4V4Z"/>`,
  copy: html`<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>`,
  text: html`<path d="M5 6.5h14M12 6.5V19"/>`,
  download: html`<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>`,
  shield: html`<path d="M12 3.5 19.5 6v5.5c0 4.6-3.2 7.8-7.5 9-4.3-1.2-7.5-4.4-7.5-9V6L12 3.5Z"/>`,
  logout: html`<path d="M14.5 4.5h4a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/>`,
  alert: html`<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.5"/><circle cx="12" cy="16.2" r=".6" fill="currentColor"/>`,
  pause: html`<path d="M8.5 5.5v13M15.5 5.5v13"/>`,
  play: html`<path d="M7.5 4.8 19 12 7.5 19.2V4.8Z"/>`,
  sound: html`<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4v-5Z"/><path d="M16 9a4.2 4.2 0 0 1 0 6M18.5 6.5a7.8 7.8 0 0 1 0 11"/>`,
  mute: html`<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4v-5Z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>`,
  block: html`<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/>`,
  timer: html`<circle cx="12" cy="13.5" r="7"/><path d="M12 10v3.5M9.5 3.5h5"/>`,
};

/** Decorative by default; pass `label` when the icon is the only content of a control's name. */
export function Icon({ name, size = 24, label, class: cls = "" }) {
  return html`<svg class=${"icon " + cls} width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden=${label ? undefined : "true"}
    role=${label ? "img" : undefined} aria-label=${label}>${P[name]}</svg>`;
}
