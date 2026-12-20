// Statuses: say how you feel right now ("🍔 Hungry"). Friends and people you share a chat with see it
// next to your name until it runs out.
import { html, useState } from "../vendor/preact-htm.js";
import { useStore, statusOf, setStatus, clearStatus } from "../store.js";
import { Sheet, Segmented, signal, toast } from "../ui/kit.js";

const statusSig = signal(false);
export const openStatus = () => statusSig.set(true);

const FEELINGS = [["😊", "Happy"], ["🤩", "Excited"], ["😐", "Bored"], ["🍔", "Hungry"], ["😴", "Sleepy"], ["😢", "Sad"],
  ["😤", "Annoyed"], ["🥶", "Cold"], ["🤒", "Sick"], ["📚", "Studying"], ["🎮", "Gaming"], ["🎧", "Listening to music"]];
// Any emoji, including flags and family/skin-tone sequences: the first emoji grapheme of what was typed.
export function firstEmoji(text) {
  const parts = typeof Intl.Segmenter === "function" ? [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].map((x) => x.segment) : [...text];
  return parts.find((g) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(g)) || null;
}
const LASTS = [{ value: 1, label: "1 hour" }, { value: 4, label: "4 hours" }, { value: 24, label: "Today" }, { value: 168, label: "This week" }];

/** The status beside a name. `full`: emoji and words; otherwise just the emoji, with the words as its tooltip. */
export function Mood({ id, full }) {
  const st = statusOf(id);
  if (!st) return null;
  if (!st.label) return html`<span class="mood-emoji"><span role="img" aria-label=${"status " + st.emoji}>${st.emoji}</span></span>`;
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
  const save = (e) => { e.preventDefault(); run(() => setStatus(emoji, label, hours)); };
  const typed = (e) => {
    const g = firstEmoji(e.target.value);
    e.target.value = "";
    if (g) setEmoji(g); else toast("Pick an emoji from your emoji keyboard.");
  };
  return html`<${Sheet} title="How are you feeling?" onClose=${close} small>
    <form class="status-form" onSubmit=${save}>
      <fieldset class="feel-pick"><legend class="sr-only">Pick a feeling</legend>
        ${FEELINGS.map(([e, l]) => html`<label class=${emoji === e && label === l ? "on" : ""}>
          <input type="radio" name="feel" checked=${emoji === e && label === l} onChange=${() => { setEmoji(e); setLabel(l); }}/>
          <span aria-hidden="true">${e}</span>${l}</label>`)}
      </fieldset>
      <div class="status-own">
        <label class="emoji-field" title="Tap, then pick any emoji">
          <span aria-hidden="true">${emoji}</span>
          <input onInput=${typed} autocomplete="off" aria-label=${`Status emoji, now ${emoji}. Type or paste any emoji to change it`}/>
        </label>
        <input class="input" value=${label} maxlength="40" placeholder="Words (optional)" aria-label="Your status"
          onInput=${(e) => setLabel(e.target.value)}/>
      </div>
      <p class="fine status-hint">Tap the emoji to pick any emoji from your keyboard.</p>
      <p class="status-lasts-l">Clear after</p>
      <${Segmented} value=${hours} options=${LASTS} onChange=${setHours} label="Clear after"/>
      <div class="status-btns">
        ${now && html`<button type="button" class="btn btn-ghost" disabled=${busy} onClick=${() => run(clearStatus)}>Clear status</button>`}
        <button class="btn btn-sun" disabled=${busy}>Set status</button>
      </div>
    </form>
  <//>`;
}
