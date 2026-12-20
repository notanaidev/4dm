// Statuses: say how you feel right now ("🍔 Hungry"). Friends and people you share a chat with see it
// next to your name until it runs out.
import { html, useState } from "../vendor/preact-htm.js";
import { useStore, statusOf, setStatus, clearStatus } from "../store.js";
import { Sheet, Segmented, signal, toast } from "../ui/kit.js";

const statusSig = signal(false);
export const openStatus = () => statusSig.set(true);

const FEELINGS = [["😊", "Happy"], ["🤩", "Excited"], ["😐", "Bored"], ["🍔", "Hungry"], ["😴", "Sleepy"], ["😢", "Sad"],
  ["😤", "Annoyed"], ["🥶", "Cold"], ["🤒", "Sick"], ["📚", "Studying"], ["🎮", "Gaming"], ["🎧", "Listening to music"]];
const LASTS = [{ value: 1, label: "1 hour" }, { value: 4, label: "4 hours" }, { value: 24, label: "Today" }, { value: 168, label: "This week" }];

/** The status beside a name. `full`: emoji and words; otherwise just the emoji, with the words as its tooltip. */
export function Mood({ id, full }) {
  const st = statusOf(id);
  if (!st) return null;
  return full
    ? html`<span class="mood"><span aria-hidden="true">${st.emoji}</span> ${st.label}</span>`
    : html`<span class="mood-emoji" title=${st.label}><span aria-hidden="true">${st.emoji}</span><span class="sr-only">, feeling ${st.label}</span></span>`;
}

export function StatusHost() {
  const open = statusSig.use();
  return open ? html`<${StatusPicker}/>` : null;
}

function StatusPicker() {
  const s = useStore();
  const now = statusOf(s.user.id);
  const [emoji, setEmoji] = useState(now?.emoji || "😊");
  const [label, setLabel] = useState(now?.label || "");
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const close = () => statusSig.set(false);
  const run = async (fn) => { setBusy(true); try { await fn(); close(); } catch (e) { toast(e.message, "error"); } setBusy(false); };
  const save = (e) => { e.preventDefault(); if (label.trim()) run(() => setStatus(emoji, label, hours)); };
  return html`<${Sheet} title="How are you feeling?" onClose=${close} small>
    <form class="status-form" onSubmit=${save}>
      <fieldset class="feel-pick"><legend class="sr-only">Pick a feeling</legend>
        ${FEELINGS.map(([e, l]) => html`<label class=${emoji === e && label === l ? "on" : ""}>
          <input type="radio" name="feel" checked=${emoji === e && label === l} onChange=${() => { setEmoji(e); setLabel(l); }}/>
          <span aria-hidden="true">${e}</span>${l}</label>`)}
      </fieldset>
      <label class="status-own"><span aria-hidden="true">${emoji}</span>
        <input class="input" value=${label} maxlength="40" placeholder="Or write your own" aria-label="Your status"
          onInput=${(e) => setLabel(e.target.value)}/></label>
      <p class="status-lasts-l">Clear after</p>
      <${Segmented} value=${hours} options=${LASTS} onChange=${setHours} label="Clear after"/>
      <div class="status-btns">
        ${now && html`<button type="button" class="btn btn-ghost" disabled=${busy} onClick=${() => run(clearStatus)}>Clear status</button>`}
        <button class="btn btn-sun" disabled=${busy || !label.trim()}>Set status</button>
      </div>
    </form>
  <//>`;
}
