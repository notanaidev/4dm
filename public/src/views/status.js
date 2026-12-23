// Statuses: say what you're up to ("Hungry"). Friends and people you share a chat with see it next to your name until it
// runs out. The database wants an emoji too; it only shows for older statuses that are nothing but an emoji.
import { html, useState } from "../vendor/preact-htm.js";
import { useStore, statusOf, setStatus, clearStatus } from "../store.js";
import { Sheet, Segmented, signal, toast } from "../ui/kit.js";

const statusSig = signal(false);
export const openStatus = () => statusSig.set(true);

const FEELINGS = ["Happy", "Excited", "Bored", "Hungry", "Sleepy", "Sad", "Annoyed", "Cold", "Sick", "Studying", "Gaming", "Listening to music"];
const LASTS = [{ value: 1, label: "1 hour" }, { value: 4, label: "4 hours" }, { value: 24, label: "Today" }, { value: 168, label: "This week" }];

/** The status beside a name. */
export function Mood({ id }) {
  const st = statusOf(id);
  return st && html`<span class="mood">${st.label || st.emoji}</span>`;
}

export function StatusHost() {
  const open = statusSig.use();
  return open ? html`<${StatusPicker}/>` : null;
}

function StatusPicker() {
  const s = useStore();
  const now = statusOf(s.user.id);
  const [label, setLabel] = useState(now?.label || now?.emoji || "");
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const close = () => statusSig.set(false);
  const run = async (fn) => { setBusy(true); try { await fn(); close(); } catch (e) { toast(e.message, "error"); } setBusy(false); };
  const save = (e) => { e.preventDefault(); run(() => setStatus("💬", label, hours)); };
  return html`<${Sheet} title="Set a status" onClose=${close}>
    <form class="status-form" onSubmit=${save}>
      <fieldset class="feel-pick"><legend class="sr-only">Pick a feeling</legend>
        ${FEELINGS.map((l) => html`<label class=${label === l ? "on" : ""}>
          <input type="radio" name="feel" checked=${label === l} onChange=${() => setLabel(l)}/>${l}</label>`)}
      </fieldset>
      <input class="input" value=${label} maxlength="40" placeholder="Or write your own" aria-label="Your status" onInput=${(e) => setLabel(e.target.value)}/>
      <p class="status-lasts-l">Clear after</p>
      <${Segmented} value=${hours} options=${LASTS} onChange=${setHours} label="Clear after"/>
      <div class="status-btns">
        ${now && html`<button type="button" class="btn btn-ghost" disabled=${busy} onClick=${() => run(clearStatus)}>Clear status</button>`}
        <button class="btn btn-sun" disabled=${busy || !label.trim()}>Set status</button>
      </div>
    </form>
  <//>`;
}
