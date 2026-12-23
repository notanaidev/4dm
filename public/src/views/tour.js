// A short tour on your first visit (and again from Settings): what's where in 4dm.
import { html, useState } from "../vendor/preact-htm.js";
import { useStore } from "../store.js";
import { go } from "../router.js";
import { enablePush } from "../push.js";
import { Sheet, signal, toast } from "../ui/kit.js";
import { openStatus } from "./status.js";

const KEY = "4dm:toured";
const seen = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return true; } };
const tourSig = signal(!seen());
export const openTour = () => tourSig.set(true);

const STEPS = [
  { title: "Add a friend first", friends: true, text: "You need their username. Once they accept, you can message and call each other." },
  { title: "Only the chat can read it", safety: true, text: "Messages are locked on your device before they're sent. 4leaf's server keeps copies it can't read. For more, set a passcode in Safety." },
  { title: "Topics", text: "A topic is a space with several chats in it, like a Discord server. They're in the row above your chats. Tap New to make one, then send people the link." },
  { title: "Calls", text: "Call from the top of any chat. During a call you can share your screen, use filters, play music, watch videos together and set how loud each person is." },
  { title: "Your status and banner", last: true, text: "Your status shows next to your name. Your banner shows on your profile and at the top of your chats." },
];

export function TourHost() {
  const s = useStore();
  const open = tourSig.use();
  const [i, setI] = useState(0);
  if (!open || s.status !== "ready") return null;
  const step = STEPS[i];
  const close = () => { try { localStorage.setItem(KEY, "1"); } catch {} tourSig.set(false); setI(0); };
  const push = () => enablePush().then(() => toast("Notifications on"), (x) => toast(x.message, "error"));
  return html`<${Sheet} title=${`${i + 1} of ${STEPS.length}`} onClose=${close} quiet>
    <div class="tour">
      <h3>${step.title}</h3>
      <p>${step.text}</p>
      ${step.last && html`<div class="tour-extra">
        <button class="btn btn-ghost sm" onClick=${() => { close(); openStatus(); }}>Set a status</button>
        ${s.push === "off" && html`<button class="btn btn-ghost sm" onClick=${push}>Turn on notifications</button>`}
      </div>`}
      ${step.friends && html`<div class="tour-extra"><button class="btn btn-ghost sm" onClick=${() => { close(); go("#/friends/add"); }}>Add a friend now</button></div>`}
      ${step.safety && html`<div class="tour-extra"><button class="btn btn-ghost sm" onClick=${() => { close(); go("#/safety"); }}>Open Safety</button></div>`}
      <div class="tour-btns">
        ${i > 0 ? html`<button class="btn btn-ghost" onClick=${() => setI(i - 1)}>Back</button>` : html`<button class="btn btn-ghost" onClick=${close}>Skip</button>`}
        ${step.last ? html`<button class="btn btn-sun" onClick=${close}>Done</button>` : html`<button class="btn btn-sun" onClick=${() => setI(i + 1)}>Next</button>`}
      </div>
    </div>
  <//>`;
}
