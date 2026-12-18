// App frame: the route switch, the tab bar on phones and the side panel on wide screens.
import { html, useEffect, useState } from "../vendor/preact-htm.js";
import { store, useStore, unreadCount, requestCount, storiesByUser } from "../store.js";
import { useRoute, go } from "../router.js";
import { Avatar, Toasts, ConfirmHost } from "../ui/kit.js";
import { TopBar } from "../ui/topbar.js";
import { Icon } from "../ui/icons.js";
import { Welcome, SignUp, SignIn, Wordmark } from "./auth.js";
import { Onboarding } from "./onboarding.js";
import { Camera } from "./camera.js";
import { Chats, Chat, SnapViewer } from "./chats.js";
import { Stories, StoryViewer } from "./stories.js";
import { Friends, Search } from "./friends.js";
import { MyProfile, UserProfile, Settings } from "./profile.js";

const NAV = [
  { name: "chats", label: "Chats", icon: "chat" },
  { name: "camera", label: "Camera", icon: "camera" },
  { name: "stories", label: "Stories", icon: "stories" },
];

export function App() {
  const route = useRoute();
  const s = useStore();
  const wide = useMedia("(min-width: 1100px)");

  useEffect(() => { const t = setInterval(() => store.tidy(), 60e3); return () => clearInterval(t); }, []);

  if (!s) {
    const screen = route.name === "signup" ? html`<${SignUp}/>` : route.name === "signin" ? html`<${SignIn}/>` : html`<${Welcome}/>`;
    return html`${screen}<${Toasts}/>`;
  }
  if (!s.onboarded) return html`<${Onboarding}/><${Toasts}/>`;

  const name = ["", "welcome", "signup", "signin"].includes(route.name) ? "camera" : route.name; // signed in: the camera is home
  const screens = {
    camera: () => html`<${Camera} key=${"cam" + (route.query.to || "")} query=${route.query}/>`,
    chats: () => html`<${Chats}/>`,
    chat: () => html`<${Chat} key=${route.param} id=${route.param}/>`,
    stories: () => html`<${Stories}/>`,
    friends: () => html`<${Friends} tab=${route.param || ""}/>`,
    search: () => html`<${Search}/>`,
    profile: () => html`<${MyProfile}/>`,
    u: () => html`<${UserProfile} key=${route.param} id=${route.param}/>`,
    settings: () => html`<${Settings}/>`,
  };
  let screen = (screens[name] || (() => html`<${NotFound}/>`))();
  // Wide screens: the chat list stays beside the open conversation.
  if (wide && (name === "chats" || name === "chat")) {
    screen = html`<div class="split"><div class="split-list"><${Chats}/></div><div class="split-main">${name === "chat" ? screen : html`<${PickChat}/>`}</div></div>`;
  }
  const unread = Object.keys(s.convos).filter((id) => !s.blocked[id]).reduce((n, id) => n + unreadCount(s, id), 0);
  const freshStories = [...storiesByUser(s)].filter(([id, items]) => id !== s.me.id && items.some((i) => !s.seen[i.id])).length;
  const badge = { chats: unread, stories: freshStories };
  const active = name === "chat" ? "chats" : name;

  return html`<div class=${`app on-${name}`}>
    <a class="skip" href="#main" onClick=${(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to content</a>
    <aside class="side" aria-label="4dm">
      <div class="side-head"><${Wordmark}/><span class="demo-pill" title="Nothing leaves this device">Demo</span></div>
      <nav class="side-nav" aria-label="Main">
        ${[...NAV, { name: "friends", label: "Friends", icon: "friends" }, { name: "profile", label: "Profile", icon: "user" }, { name: "settings", label: "Settings", icon: "settings" }].map((n) => html`
          <a href=${"#/" + n.name} class=${"side-link" + (active === n.name ? " on" : "")} aria-current=${active === n.name ? "page" : undefined}>
            <${Icon} name=${n.icon}/><span>${n.label}</span>
            ${(n.name === "friends" ? requestCount(s) : badge[n.name]) > 0 && html`<span class="badge">${n.name === "friends" ? requestCount(s) : badge[n.name]}</span>`}
          </a>`)}
      </nav>
      <button class="side-me" onClick=${() => go("#/profile")}><${Avatar} user=${s.me} size=${40}/><span><b>${s.me.name}</b><small>@${s.me.username}</small></span></button>
    </aside>
    <main id="main" class="main" tabindex="-1">${screen}</main>
    <nav class="tabbar" aria-label="Main">
      ${NAV.map((n) => html`<a href=${"#/" + n.name} class=${"tab" + (active === n.name ? " on" : "") + (n.name === "camera" ? " tab-cam" : "")} aria-current=${active === n.name ? "page" : undefined}>
        <${Icon} name=${n.icon}/><span>${n.label}</span>${badge[n.name] > 0 && html`<span class="badge">${badge[n.name]}</span>`}</a>`)}
    </nav>
    <${SnapViewer}/><${StoryViewer}/><${ConfirmHost}/><${Toasts}/>
  </div>`;
}

function useMedia(q) {
  const [on, setOn] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q), f = () => setOn(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, [q]);
  return on;
}

function PickChat() {
  return html`<div class="empty pick-chat"><div class="empty-icon"><${Icon} name="chat" size=${28}/></div><h2>Pick a chat</h2><p>Or open the camera to send a snap.</p>
    <button class="btn primary" onClick=${() => go("#/camera")}><${Icon} name="camera" size=${18}/>Open camera</button></div>`;
}

function NotFound() {
  return html`<section class="screen"><${TopBar} title="Not found" back/><div class="screen-body">
    <div class="empty"><div class="empty-icon"><${Icon} name="alert" size=${28}/></div><h2>That page doesn't exist</h2>
    <button class="btn primary" onClick=${() => go("#/camera")}>Go to the camera</button></div></div></section>`;
}
