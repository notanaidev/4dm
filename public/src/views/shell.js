// App frame: picks the screen for the account's state, then lays out the chat list beside the page.
import { html, useEffect, useState } from "../vendor/preact-htm.js";
import { useStore, boot, retry, auth, removedFrom, removedFromTopic, S, chats, send, loadMessages } from "../store.js";
import { useRoute, go, parse } from "../router.js";
import { Toasts, ConfirmHost, toast, Empty } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { AuthScreen, SetupScreen, ResetPassword, Logo } from "./auth.js";
import { Sidebar } from "./sidebar.js";
import { FriendsPage } from "./friends.js";
import { ChatPage } from "./chat.js";
import { SettingsPage } from "./settings.js";
import { SafetyPage } from "./safety.js";
import { ProfilePage, PickerHost, ForwardHost, SwitcherHost } from "./people.js";
import { StatusHost } from "./status.js";
import { BellHost } from "./mebar.js";
import { TourHost } from "./tour.js";
import { LockScreen } from "./lock.js";
import { TopicHost, JoinPage, topicStart, rememberChat } from "./topics.js";
import { convoTitle } from "../lib/format.js";
import { IncomingCall, CallDock } from "./call.js";
import { ringFor } from "../call.js";
import { clearNotes, updateReady } from "../push.js";
import { OLD_ADDRESS, HOME, takeShare } from "../leaf.js";
import { videoLink } from "../lib/video.js";
import { deviceReady, fill } from "../secure.js";
import { drawNav } from "../nav.js";
import { MusicDock, SongHost } from "./music.js";

export function App() {
  const s = useStore();
  const route = useRoute();
  useEffect(() => { boot(); }, []);
  const removed = removedFrom.use();
  useEffect(() => {
    if (removed === undefined) return;
    toast(removed ? `You were removed from ${convoTitle(removed, S.users, S.user?.id)}.` : "You were removed from a group.");
    removedFrom.set(undefined);
    if (route.name === "c") go("#/");
  }, [removed]);
  const leftTopic = removedFromTopic.use();
  useEffect(() => {
    if (leftTopic === undefined) return;
    toast(`You were removed from ${leftTopic}.`);
    removedFromTopic.set(undefined);
    if (route.name === "c" || route.name === "t") go("#/");
  }, [leftTopic]);

  useEffect(() => drawNav(OLD_ADDRESS || ["signedOut", "needsProfile", "error"].includes(s.status) ? "off" : ["c", "join", "profile"].includes(route.name) ? "chat" : "on"));

  let screen;
  if (s.status === "loading") screen = html`<${Starting}/>`;
  else if (s.status === "error") screen = html`<main class="splash">
      <${Logo} big/><p class="splash-msg" role="alert">${s.error}</p>
      <div class="row-btns"><button class="btn btn-sun" onClick=${retry}>Try again</button>
      ${s.user && html`<button class="btn btn-ghost" onClick=${() => auth.signOut()}>Sign out</button>`}</div></main>`;
  else if (OLD_ADDRESS) screen = html`<${Moved}/>`;
  else if (s.status === "signedOut") screen = html`<${AuthScreen}/>`;
  else if (s.status === "needsProfile") screen = html`<${SetupScreen}/>`;
  // The app lock covers the app instead of replacing it, so a call keeps going underneath.
  else screen = html`<div id="app-body" class="app-body"><${Layout} route=${route}/><${MusicDock}/></div><${LockScreen}/>`;

  return html`${screen}<${ResetPassword}/><${ConfirmHost}/><${Toasts}/>`;
}

/** 4dm.pages.dev, the old address: hand this device's chat keys to your other devices (including 4dm inside 4leaf),
 *  then go to 4dm's new home. */
function Moved() {
  const s = useStore();
  const [done, setDone] = useState(false);
  // "#/handover?back=#/c/…": sent here by 4dm inside 4leaf to pick up keys; go back to where it was.
  const back = parse().name === "handover" && /^#\/[\w\-/]*$/.test(parse().query.back || "") ? parse().query.back : "";
  const target = HOME + back, quick = !!back;
  useEffect(() => {
    if (s.status === "signedOut" || s.status === "needsProfile" || s.status === "error") return location.replace(target); // no keys here
    const t = setTimeout(() => location.replace(target), quick ? 8000 : 15000); // the keys can't load here: go anyway
    return () => clearTimeout(t);
  }, [s.status]);
  useEffect(() => { // this device's keys are loaded: hand them to your other devices, then go
    if (!s.device) return;
    (async () => { await deviceReady(); await fill().catch(() => {}); setDone(true); setTimeout(() => location.replace(target), quick ? 0 : 1500); })();
  }, [s.device?.id]);
  return html`<main class="splash moved">
    <span class="lock-seal" aria-hidden="true"><${Icon} name="seal" size=${72}/></span>
    <h1>${quick ? "Unlocking your messages" : "DMs live inside 4leaf now"}</h1>
    <p class="splash-msg" role="status">${quick ? "Getting their keys from this device. Back in a moment."
      : done ? "Your messages' keys are handed over. Taking you there…" : "Handing your messages' keys over to 4leaf DMs. One moment…"}</p>
    ${!quick && html`<a class="btn btn-sun" href=${target}>Open DMs in 4leaf</a>`}
  </main>`;
}

/** The first moments, before anything is saved on this device: 4dm's own frame, quietly, instead of a spinner. */
function Starting() {
  return html`<div class="layout boot" aria-busy="true" aria-label="Opening 4leaf DMs">
    <div class="side-wrap">
      <div class="sidebar"><div class="side-top"><div class="side-title"><h1>4leaf DMs</h1></div><div class="find"><${Icon} name="search" size=${16}/>Find or start a chat</div></div>
        <div class="side-scroll">${[0, 1, 2, 3].map((i) => html`<div class="boot-row" key=${i}><i/><span><b/><b/></span></div>`)}</div></div>
    </div>
    <main class="main desktop-only"/>
  </div>`;
}

function useMedia(q) {
  const [on, setOn] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q), f = () => setOn(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, [q]);
  return on;
}

function Layout({ route }) {
  const s = useStore();
  const phone = useMedia("(max-width: 899px)");
  const name = route.name || "home";
  const chat = name === "c" ? route.param : null;
  // The topic on screen: the one a topic link names, or the one the open chat belongs to.
  const topic = name === "t" ? route.param : chat ? s.convos[chat]?.topic_id || null : null;
  useEffect(() => { if (topic && chat) rememberChat(topic, chat); }, [topic, chat]);
  // On computers a topic opens straight into its last chat; phones show the topic's chat list first.
  useEffect(() => {
    if (name !== "t" || phone || !s.topics[route.param]) return;
    const cid = topicStart(route.param);
    if (cid) location.replace("#/c/" + cid);
  }, [name, route.param, phone, !!s.topics[route.param]]);
  useEffect(() => { if (chat) clearNotes(chat); }, [chat]);
  // "#/u/<id>": the DM with that person (4leaf's DM buttons open this).
  useEffect(() => {
    if (name !== "u" || !route.param) return;
    const share = takeShare(route.param); // or a video sent from 4leaf's Share
    chats.openDM(route.param).then(async (cid) => {
      if (!cid) throw new Error("Couldn't open that chat.");
      location.replace("#/c/" + cid);
      if (!share) return;
      await loadMessages(cid);
      await send(cid, { text: videoLink(share.video) });
      if (share.note) await send(cid, { text: share.note });
    })
      .catch((e) => { location.replace("#/"); toast(e.message, "error"); });
  }, [name, route.param]);
  // Opened from a call notification: "#/c/<chat>?call=<call>"
  useEffect(() => { if (route.query.call) ringFor(route.query.call); }, [route.query.call, !!s.calls[chat]]);
  const calls = html`<${IncomingCall}/><${CallDock} here=${!!s.call && chat === s.call.cid}/>`;
  const hosts = html`<${PickerHost}/><${ForwardHost}/><${SwitcherHost}/><${TopicHost}/><${StatusHost}/><${BellHost}/><${TourHost}/><${SongHost}/>`;
  // Phones show one thing at a time; on the home screen that's the chat list.
  if (phone && (name === "home" || (name === "t" && s.topics[route.param]))) return html`<div class=${"layout view-home" + (s.call ? " has-dock" : "")}>
    <main id="main" class="main" tabindex="-1"><${NetBar}/><${Sidebar} active="home" topic=${topic}/></main>
    ${hosts}${calls}
  </div>`;
  const page = name === "c" && route.param ? html`<${ChatPage} key=${route.param} cid=${route.param}/>`
    : name === "join" && route.param ? html`<${JoinPage} key=${route.param} code=${route.param}/>`
    : name === "t" ? (s.topics[route.param] ? html`<section class="page"/>`
      : html`<section class="page"><${Empty} title="Topic not found" text="It may have been deleted, or you're no longer in it."><button class="btn btn-sun" onClick=${() => go("#/")}>Back to chats</button><//></section>`)
    : name === "u" ? html`<section class="page"/>`
    : name === "profile" && route.param ? html`<${ProfilePage} key=${route.param} id=${route.param}/>`
    : name === "settings" ? html`<${SettingsPage}/>`
    : name === "safety" ? html`<${SafetyPage}/>`
    : html`<${FriendsPage} tab=${name === "friends" ? route.param || "all" : "all"}/>`;
  return html`<div class=${"layout view-" + name + (s.call && chat !== s.call.cid ? " has-dock" : "")}>
    ${!phone && html`<${Sidebar} active=${name === "c" ? route.param : name} topic=${topic}/>`}
    <main id="main" class="main" tabindex="-1"><${NetBar}/>${page}</main>
    ${hosts}${calls}
  </div>`;
}

function NetBar() {
  const s = useStore();
  const update = updateReady.use();
  if (update && !s.call) return html`<div class="netbar update" role="status"><${Icon} name="seal" size=${16}/>A new version of 4leaf DMs is ready.
    <button class="btn btn-sun sm" onClick=${() => location.reload()}>Reload</button></div>`;
  if (!s.online) return html`<div class="netbar" role="status"><${Icon} name="alert" size=${16}/>You're offline. Messages you send now won't go through until you reconnect.</div>`;
  if (s.live === "down") return html`<div class="netbar" role="status"><${Icon} name="alert" size=${16}/>Reconnecting…</div>`;
  return null;
}
