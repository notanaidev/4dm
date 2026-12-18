// First run after creating an account: meet the sample friends, then learn the camera.
import { html, useState } from "../vendor/preact-htm.js";
import { store, useStore, friendList } from "../store.js";
import { go } from "../router.js";
import { Avatar, DemoTag } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";

export function Onboarding() {
  const s = useStore();
  const [step, setStep] = useState(0);
  const finish = () => { store.setFlag("onboarded"); go("#/camera"); };
  const incoming = Object.keys(s.requests.incoming).map((id) => s.users[id]);

  return html`<main class="auth">
    <div class="auth-card">
      <div class="auth-top">
        <div class="dots" role="img" aria-label=${`Step ${step + 1} of 2`}>${[0, 1].map((i) => html`<i class=${i <= step ? "on" : ""}/>`)}</div>
        <button class="link" onClick=${finish}>Skip</button>
      </div>
      ${step === 0 ? html`
        <h1>Hi ${s.me.name.split(" ")[0]} 👋</h1>
        <p class="lede">To show how 4dm works, your demo account comes with a few sample friends. They're made up and won't reply.</p>
        <div class="ob-friends">${friendList(s).map((u) => html`<div class="ob-friend"><${Avatar} user=${u} size=${52}/><span>${u.name.split(" ")[0]}</span></div>`)}</div>
        ${incoming.length > 0 && html`<h2 class="section-title">Friend requests <${DemoTag}>Sample<//></h2>
          <ul class="list">${incoming.map((u) => html`<li class="row">
            <${Avatar} user=${u} size=${44}/><span class="row-main"><b>${u.name}</b><small>@${u.username} wants to be friends</small></span>
            <button class="btn primary sm" onClick=${() => store.acceptRequest(u.id)}>Accept</button>
            <button class="icon-btn" aria-label=${`Decline ${u.name}`} onClick=${() => store.declineRequest(u.id)}><${Icon} name="x" size=${20}/></button>
          </li>`)}</ul>`}
        <button class="btn primary big" onClick=${() => setStep(1)}>Continue</button>`
      : html`
        <div class="ob-camera" aria-hidden="true"><span class="ob-shutter"/></div>
        <h1>4dm opens on the camera</h1>
        <ul class="tips">
          <li><${Icon} name="camera"/><span><b>Tap</b> the big button for a photo, <b>hold</b> it for a video (up to 15 seconds).</span></li>
          <li><${Icon} name="send"/><span>Send it to friends or add it to your story. Stories disappear after 24 hours.</span></li>
          <li><${Icon} name="lock"/><span>Your browser will ask to use the camera. In demo mode, photos stay on this device.</span></li>
        </ul>
        <button class="btn primary big" onClick=${finish}>Open the camera</button>`}
    </div>
  </main>`;
}
