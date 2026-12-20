// A short tour on your first visit (and again from Settings): what's where in 4dm.
import { html, useState } from "../vendor/preact-htm.js";
import { useStore } from "../store.js";
import { go } from "../router.js";
import { enablePush } from "../push.js";
import { Sheet, signal, toast } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { openStatus } from "./status.js";

const KEY = "4dm:toured";
const seen = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return true; } };
const tourSig = signal(!seen());
export const openTour = () => tourSig.set(true);

const STEPS = [
  { icon: "chat", title: "Welcome to 4leaf DMs", text: "Private chats with your friends, one-on-one or in groups, using your 4leaf account. Here's a quick look around." },
  { icon: "seal", title: "Private by design", text: "Your messages are locked on your device before they're sent, so only the people in the chat can read them; 4leaf's server only stores locked copies. Turn on App lock and check your devices in Safety.", safety: true },
  { icon: "friends", title: "Add your friends", friends: true, text: "Open Friends, then Add Friend, and type their username. Once they accept, start a chat with the + next to Messages." },
  { icon: "hash", title: "Topics", text: "The icons down the left are topics: spaces with several chats each, like a server. Make one with the + and invite people with a link." },
  { icon: "phone", title: "Calls", text: "Start a voice or video call from the top of any chat. In a call you can share your screen, play soundboard sounds and set each person's volume." },
  { icon: "smile", title: "Make it yours", text: "Set a status to say how you feel, add a banner and links to your profile in Settings, and pick dark or light. Turn on notifications so you don't miss calls or new sign-ins.", last: true },
];

export function TourHost() {
  const s = useStore();
  const open = tourSig.use();
  const [i, setI] = useState(0);
  if (!open || s.status !== "ready") return null;
  const step = STEPS[i];
  const close = () => { try { localStorage.setItem(KEY, "1"); } catch {} tourSig.set(false); setI(0); };
  const push = () => enablePush().then(() => toast("Notifications on"), (x) => toast(x.message, "error"));
  return html`<${Sheet} title=${`Tour, step ${i + 1} of ${STEPS.length}`} onClose=${close} small>
    <div class="tour">
      <div class="tour-icon" aria-hidden="true"><${Icon} name=${step.icon} size=${34} fill/></div>
      <h3>${step.title}</h3>
      <p>${step.text}</p>
      ${step.last && html`<div class="tour-extra">
        <button class="btn btn-ghost sm" onClick=${() => { close(); openStatus(); }}><${Icon} name="smile" size=${16}/>Set a status</button>
        ${s.push === "off" && html`<button class="btn btn-ghost sm" onClick=${push}><${Icon} name="bell" size=${16}/>Turn on notifications</button>`}
      </div>`}
      ${step.friends && html`<div class="tour-extra"><button class="btn btn-ghost sm" onClick=${() => { close(); go("#/friends/add"); }}><${Icon} name="userPlus" size=${16}/>Add a friend now</button></div>`}
      ${step.safety && html`<div class="tour-extra"><button class="btn btn-ghost sm" onClick=${() => { close(); go("#/safety"); }}><${Icon} name="shield" size=${16}/>Open Safety</button></div>`}
      <div class="tour-dots" aria-hidden="true">${STEPS.map((_, j) => html`<i class=${j === i ? "on" : ""}/>`)}</div>
      <div class="tour-btns">
        ${i > 0 ? html`<button class="btn btn-ghost" onClick=${() => setI(i - 1)}>Back</button>` : html`<button class="btn btn-ghost" onClick=${close}>Skip</button>`}
        ${step.last ? html`<button class="btn btn-sun" onClick=${close}>Done</button>` : html`<button class="btn btn-sun" onClick=${() => setI(i + 1)}>Next</button>`}
      </div>
    </div>
  <//>`;
}
