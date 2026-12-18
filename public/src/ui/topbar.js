import { html } from "../vendor/preact-htm.js";
import { useStore } from "../store.js";
import { go, back } from "../router.js";
import { Avatar } from "./kit.js";
import { Icon } from "./icons.js";

/** Screen header. Phones show your avatar on the left (to your profile); `back` swaps in a back button. */
export function TopBar({ title, id, back: hasBack, noAvatar, children }) {
  const s = useStore();
  return html`<header class="topbar">
    ${hasBack ? html`<button class="icon-btn" onClick=${() => back()} aria-label="Back"><${Icon} name="back"/></button>`
      : !noAvatar && html`<span class="phone-only"><${Avatar} user=${s.me} size=${36} onClick=${() => go("#/profile")} label="Your profile"/></span>`}
    ${title ? html`<h1 id=${id} class="screen-title">${title}</h1>` : html`<span class="screen-title"/>`}
    <span class="topbar-end">
      ${!hasBack && html`<button class="icon-btn phone-only" onClick=${() => go("#/search")} aria-label="Search"><${Icon} name="search"/></button>`}
      ${children}
    </span>
  </header>`;
}
