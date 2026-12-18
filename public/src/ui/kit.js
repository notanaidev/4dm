// Shared building blocks: avatars and story rings, buttons, switches, sheets, empty states,
// toasts and confirm dialogs.
import { html, useState, useEffect, useRef } from "../vendor/preact-htm.js";
import { Icon } from "./icons.js";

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
export function Sheet({ title, onClose, children, small, wide }) {
  const ref = useFocusTrap(onClose);
  return html`<div class="scrim" onClick=${(e) => e.target === e.currentTarget && onClose?.()}>
    <div ref=${ref} class=${"sheet" + (small ? " small" : "") + (wide ? " wide" : "")} role="dialog" aria-modal="true" aria-label=${title} tabindex="-1">
      <header class="sheet-head">
        <h2>${title}</h2>
        ${onClose && html`<button class="icon-btn" onClick=${onClose} aria-label="Close"><${Icon} name="x"/></button>`}
      </header>
      <div class="sheet-body">${children}</div>
    </div>
  </div>`;
}

// ---- Avatars and story rings ----
/** Emoji on the person's colour. `ring` comes from ringState(): the arc is the time their story has left. */
export function Avatar({ user, size = 44, ring, onClick, label }) {
  const inner = html`<span class="avatar" style=${`--h:${user?.hue ?? 260};--s:${size}px`} aria-hidden="true">
    <span class="avatar-face">${user?.emoji || "🙂"}</span>
    ${ring && html`<svg class=${"ring" + (ring.unseen ? " unseen" : "")} viewBox="0 0 100 100" aria-hidden="true">
      <circle class="ring-track" cx="50" cy="50" r="47" pathLength="100"/>
      <circle class="ring-arc" cx="50" cy="50" r="47" pathLength="100" stroke-dasharray=${`${Math.max(2, ring.left * 100)} 100`}/>
    </svg>`}
  </span>`;
  if (!onClick) return inner;
  return html`<button class="avatar-btn" onClick=${onClick} aria-label=${label}>${inner}</button>`;
}

// ---- Form controls ----
export function Toggle({ checked, onChange, label, desc, id }) {
  return html`<div class="setting">
    <div class="setting-text"><span class="setting-label" id=${id + "-l"}>${label}</span>${desc && html`<span class="setting-desc" id=${id + "-d"}>${desc}</span>`}</div>
    <button class=${"switch" + (checked ? " on" : "")} role="switch" aria-checked=${String(!!checked)}
      aria-labelledby=${id + "-l"} aria-describedby=${desc ? id + "-d" : undefined} onClick=${() => onChange(!checked)}><span/></button>
  </div>`;
}
export function Segmented({ value, options, onChange, label }) {
  const pick = (i) => onChange(options[(i + options.length) % options.length].value);
  return html`<div class="segmented" role="radiogroup" aria-label=${label}>
    ${options.map((o, i) => html`<button role="radio" aria-checked=${String(o.value === value)} tabindex=${o.value === value ? 0 : -1}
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
export function Empty({ icon, title, text, children }) {
  return html`<div class="empty"><div class="empty-icon"><${Icon} name=${icon} size=${28}/></div><h2>${title}</h2>${text && html`<p>${text}</p>`}${children}</div>`;
}
export const SkeletonRows = ({ n = 4 }) => html`<div class="skeleton-list" aria-busy="true" aria-label="Loading">${Array.from({ length: n }, () => html`<div class="skeleton-row"><span class="sk-circle"/><span class="sk-lines"><i/><i/></span></div>`)}</div>`;
export const DemoTag = ({ children = "Demo" }) => html`<span class="demo-tag">${children}</span>`;

// ---- Sample artwork (demo photos are drawn, not real photos) ----
const ART = {
  dusk: html`<defs><linearGradient id="g-dusk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b1a5e"/><stop offset=".55" stop-color="#ff5c8a"/><stop offset="1" stop-color="#ffc14d"/></linearGradient></defs>
    <rect width="90" height="160" fill="url(#g-dusk)"/><circle cx="45" cy="98" r="22" fill="#ffe7a3" opacity=".9"/>
    <path d="M0 112 18 104l14 6 16-10 18 9 24-7v58H0Z" fill="#2a1240"/><path d="M0 126l22-6 20 7 22-8 26 6v35H0Z" fill="#170a26"/>`,
  city: html`<defs><linearGradient id="g-city" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d1530"/><stop offset="1" stop-color="#3b2470"/></linearGradient></defs>
    <rect width="90" height="160" fill="url(#g-city)"/><circle cx="68" cy="30" r="8" fill="#f4eeff" opacity=".85"/>
    <path d="M0 160V98h12V80h14v22h10V70h16v30h8V88h14v18h16v54Z" fill="#140f26"/>
    ${[[16, 86], [20, 92], [42, 76], [46, 84], [42, 92], [64, 96], [74, 110], [28, 108], [54, 104]].map(([x, y]) => html`<rect x=${x} y=${y} width="3" height="3" fill="#5fd4ff"/>`)}`,
  tide: html`<defs><linearGradient id="g-tide" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a6f0ff"/><stop offset=".5" stop-color="#5fd4ff"/><stop offset="1" stop-color="#1b4c8a"/></linearGradient></defs>
    <rect width="90" height="160" fill="url(#g-tide)"/>
    <path d="M0 88c15-8 30 8 45 0s30 8 45 0v72H0Z" fill="#2f7fd0"/><path d="M0 108c15-8 30 8 45 0s30 8 45 0v52H0Z" fill="#1d5aa8"/>
    <path d="M0 130c15-8 30 8 45 0s30 8 45 0v30H0Z" fill="#123b7a"/>`,
  lanterns: html`<rect width="90" height="160" fill="#1e1238"/>
    ${[[18, 40, 330], [52, 28, 40], [70, 62, 10], [30, 78, 280], [60, 100, 350], [20, 120, 30]].map(([x, y, h]) => html`
      <line x1=${x} y1="0" x2=${x} y2=${y} stroke="#f4eeff" stroke-opacity=".25"/>
      <rect x=${x - 7} y=${y} width="14" height="18" rx="6" fill=${`hsl(${h} 90% 62%)`}/>
      <circle cx=${x} cy=${y + 9} r="16" fill=${`hsl(${h} 90% 62%)`} opacity=".15"/>`)}`,
};
export function Art({ name, class: cls = "" }) {
  return html`<svg class=${"art " + cls} viewBox="0 0 90 160" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Sample picture (illustration)">${ART[name] || ART.dusk}</svg>`;
}
