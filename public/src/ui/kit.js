// Shared building blocks: avatars, switches, sheets, empty states, toasts and confirm dialogs.
import { html, useState, useEffect, useRef } from "../vendor/preact-htm.js";
import { Icon } from "./icons.js";
import { initials } from "../lib/format.js";

/** A tiny observable value for app-wide UI (toasts, dialogs, viewers). */
export function signal(value) {
  const subs = new Set();
  return {
    get: () => value,
    set(v) { value = v; subs.forEach((f) => f(v)); },
    use() {
      const [, force] = useState(0);
      useEffect(() => { const f = () => force((x) => x + 1); subs.add(f); return () => subs.delete(f); }, []);
      return value;
    },
  };
}

// ---- Toasts ----
export const toastSignal = signal(null);
let toastTimer;
export function toast(text, tone = "") {
  clearTimeout(toastTimer);
  toastSignal.set({ text, tone, key: Date.now() });
  toastTimer = setTimeout(() => toastSignal.set(null), tone === "error" ? 6000 : 3500);
}
export function Toasts() {
  const t = toastSignal.use();
  return html`<div class="toast-zone" role="status" aria-live="polite">
    ${t && html`<div key=${t.key} class=${"toast " + t.tone}>${t.tone === "error" && html`<${Icon} name="alert" size=${18}/>`}<span>${t.text}</span></div>`}
  </div>`;
}

// ---- Confirm dialog ----
export const confirmSignal = signal(null);
/** Resolves true/false. `danger` styles the confirm button red. */
export const confirmAction = (opts) => new Promise((resolve) => confirmSignal.set({ ...opts, resolve }));
export function ConfirmHost() {
  const c = confirmSignal.use();
  if (!c) return null;
  const done = (v) => { confirmSignal.set(null); c.resolve(v); };
  return html`<${Sheet} title=${c.title} onClose=${() => done(false)} small>
    ${c.text && html`<p class="sheet-text">${c.text}</p>`}
    <div class="row-btns">
      <button class="btn ghost" onClick=${() => done(false)}>Cancel</button>
      <button class=${"btn " + (c.danger ? "danger" : "primary")} onClick=${() => done(true)}>${c.confirm || "OK"}</button>
    </div>
  <//>`;
}

// ---- Sheet / dialog with focus trapping ----
const FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]),textarea:not([disabled]),select,[tabindex]:not([tabindex="-1"])';
export function useFocusTrap(onClose, active = true) {
  const ref = useRef();
  useEffect(() => {
    if (!active) return;
    const prev = document.activeElement, el = ref.current;
    (el.querySelector("[autofocus]") || el.querySelector(FOCUSABLE) || el).focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose?.(); return; }
      if (e.key !== "Tab") return;
      const items = [...el.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    el.addEventListener("keydown", onKey);
    return () => { el.removeEventListener("keydown", onKey); prev?.focus?.({ preventScroll: true }); };
  }, [active]);
  return ref;
}
// iPhones and iPads lay their keyboard over the page instead of making it shorter, which would hide the bottom of a sheet.
// --kb-top and --kb: how much of the screen is out of sight above and below, for .scrim to stay clear of.
const view = globalThis.visualViewport;
const fitView = () => {
  const zoomed = view.scale > 1.01, top = zoomed ? 0 : view.offsetTop, root = document.documentElement;
  root.style.setProperty("--kb-top", `${Math.round(top)}px`);
  root.style.setProperty("--kb", `${zoomed ? 0 : Math.max(0, Math.round(root.clientHeight - top - view.height))}px`);
};
view?.addEventListener("resize", fitView);
view?.addEventListener("scroll", fitView);

/** A full screen, or with `small` a popup, for a quick question or a single field. `quiet`: a small title, for screens with their own. */
export function Sheet({ title, onClose, children, small, wide, quiet, footer }) {
  const ref = useFocusTrap(onClose);
  return html`<div class=${"scrim" + (small ? "" : " full")} onClick=${(e) => e.target === e.currentTarget && onClose?.()}>
    <div ref=${ref} class=${"sheet" + (small ? " small" : " full") + (wide ? " wide" : "") + (quiet ? " quiet" : "")} role="dialog" aria-modal="true" aria-label=${title} tabindex="-1">
      <header class="sheet-head">
        <h2>${title}</h2>
        ${onClose && html`<button class="icon-btn" onClick=${onClose} aria-label="Close"><${Icon} name="x"/></button>`}
      </header>
      <div class="sheet-body">${children}</div>
      ${footer && html`<footer class="sheet-foot">${footer}</footer>`}
    </div>
  </div>`;
}

// ---- Menu ----
/** A small popup menu with Escape and outside-click to close. `face` and `cls`: what its button shows, instead of an icon. */
export function Menu({ open, setOpen, label, children, icon = "more", face, cls = "icon-btn" }) {
  const ref = useRef();
  useEffect(() => {
    if (!open) return;
    const away = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", key);
    ref.current?.querySelector("[role=menuitem]")?.focus();
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);
  return html`<span class="menu-wrap" ref=${ref}>
    <button class=${cls} aria-haspopup="menu" aria-expanded=${String(open)} aria-label=${face ? undefined : label} title=${label} onClick=${() => setOpen(!open)}>${face || html`<${Icon} name=${icon} size=${20}/>`}</button>
    ${open && html`<div class="menu" role="menu" aria-label=${label}>${children}</div>`}
  </span>`;
}

// ---- Avatars ----
/** The person's 4leaf picture, or their initials on black like 4leaf. */
/** `decorative`: a mouse shortcut beside a name button that does the same thing, so screen readers skip it. */
/** `online`: adds the green dot. Screens also say "Online" in text, since the picture is hidden from screen readers. */
// People without a picture get one of these, always the same one for the same person.
const TONES = ["#2b6e63", "#2b6470", "#715c25", "#7a3550", "#34548a", "#5b4185", "#7a4a2c", "#4a6326"];
const tone = (id = "") => { // FNV-1a, so similar ids still spread over all the colours
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return TONES[((h ^ (h >>> 15)) >>> 0) % TONES.length];
};

export function Avatar({ user, size = 40, onClick, label, decorative, online }) {
  const [broken, setBroken] = useState(false);
  const pic = user?.avatar_url && !broken;
  let inner = html`<span class=${"avatar" + (pic ? " pic" : "")} style=${`--s:${size}px;--av:${tone(user?.id)}`} aria-hidden="true">
    ${pic ? html`<img src=${user.avatar_url} alt="" loading="lazy" onError=${() => setBroken(true)}/>` : html`<span>${size < 30 ? initials(user)[0] : initials(user)}</span>`}
  </span>`;
  if (online) inner = html`<span class="av-wrap" style=${`--s:${size}px`}>${inner}<i class="online-dot" aria-hidden="true" title="Online"/></span>`;
  if (!onClick) return inner;
  if (decorative) return html`<button class="avatar-btn" onClick=${onClick} tabindex="-1" aria-hidden="true">${inner}</button>`;
  return html`<button class="avatar-btn" onClick=${onClick} aria-label=${label}>${inner}</button>`;
}

/** Colour from the person, fading into the top of the panel: their picture, or their own colour (also for a moving picture, which is slow to blur). */
export const Tint = ({ user }) => html`<div class="tint" aria-hidden="true"><i style=${`background-color:${tone(user?.id)}` + (user?.avatar_url && !user.avatar_url.includes("/avatar-anim-") ? `;background-image:url("${user.avatar_url.replace(/["\\]/g, encodeURIComponent)}")` : "")}/></div>`;

// ---- Form controls ----
export function Toggle({ checked, onChange, label, desc, id }) {
  return html`<div class="setting">
    <div class="setting-text"><span class="setting-label" id=${id + "-l"}>${label}</span>${desc && html`<span class="setting-desc" id=${id + "-d"}>${desc}</span>`}</div>
    <button class=${"switch" + (checked ? " on" : "")} role="switch" aria-checked=${String(!!checked)}
      aria-labelledby=${id + "-l"} aria-describedby=${desc ? id + "-d" : undefined} type="button" onClick=${() => onChange(!checked)}><span/></button>
  </div>`;
}
export function Segmented({ value, options, onChange, label }) {
  const pick = (i) => onChange(options[(i + options.length) % options.length].value);
  return html`<div class="segmented" role="radiogroup" aria-label=${label}>
    ${options.map((o, i) => html`<button type="button" role="radio" aria-checked=${String(o.value === value)} tabindex=${o.value === value ? 0 : -1}
      onClick=${() => onChange(o.value)}
      onKeyDown=${(e) => { if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); pick(i + 1); } if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); pick(i - 1); } }}>${o.label}</button>`)}
  </div>`;
}
export function Field({ label, hint, error, id, children }) {
  return html`<div class=${"field" + (error ? " has-error" : "")}>
    <label for=${id}>${label}</label>
    ${children}
    ${error ? html`<p class="field-msg error" id=${id + "-msg"} role="alert">${error}</p>` : hint && html`<p class="field-msg" id=${id + "-msg"}>${hint}</p>`}
  </div>`;
}

// ---- States ----
export function Empty({ title, text, children }) {
  return html`<div class="empty"><h2>${title}</h2>${text && html`<p>${text}</p>`}${children}</div>`;
}
export const SkeletonRows = ({ n = 4 }) => html`<div class="skeleton-list" aria-busy="true" aria-label="Loading">${Array.from({ length: n }, () => html`<div class="skeleton-row"><span class="sk-circle"/><span class="sk-lines"><i/><i/></span></div>`)}</div>`;
