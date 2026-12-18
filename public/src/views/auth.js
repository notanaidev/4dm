// Welcome, create account, sign in. In demo mode an "account" is a profile kept in this browser:
// there is no password and no server, and the screens say so.
import { html, useState } from "../vendor/preact-htm.js";
import { store } from "../store.js";
import { go } from "../router.js";
import { usernameProblem } from "../lib/rules.js";
import { SAMPLE_USERS } from "../lib/seed.js";
import { EMOJI, HUES } from "../lib/looks.js";
import { Avatar, Field, toast } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";

export const Wordmark = ({ size = "" }) => html`<span class=${"wordmark " + size} role="img" aria-label="4dm"><span aria-hidden="true"><b>4</b>dm</span></span>`;

export function Welcome() {
  const saved = store.accounts().length;
  return html`<main class="auth welcome">
    <div class="welcome-art" aria-hidden="true">
      ${SAMPLE_USERS.slice(0, 6).map((u, i) => html`<span class=${"float f" + i}><${Avatar} user=${u} size=${56 + (i % 3) * 14} ring=${{ left: 1 - i * 0.14, unseen: i % 2 === 0 }}/></span>`)}
    </div>
    <div class="auth-card">
      <${Wordmark} size="xl"/>
      <h1 class="welcome-line">Say it with a picture.</h1>
      <p class="lede">Snap photos and short videos, chat with friends, post stories that vanish after a day.</p>
      <div class="stack">
        <button class="btn primary big" onClick=${() => go("#/signup")}>Create an account</button>
        <button class="btn ghost big" onClick=${() => go("#/signin")}>${saved ? "Sign in" : "I already have one"}</button>
      </div>
      <p class="demo-note"><${Icon} name="lock" size=${16}/> <span><b>Demo mode.</b> Accounts, chats and media stay in this browser. Nothing is sent to anyone until a server is connected.</span></p>
    </div>
  </main>`;
}


export function SignUp() {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [touched, setTouched] = useState(false);
  const [emoji, setEmoji] = useState(EMOJI[Math.floor(Math.random() * EMOJI.length)]);
  const [hue, setHue] = useState(HUES[Math.floor(Math.random() * HUES.length)]);
  const [error, setError] = useState("");
  const taken = [...store.accounts().map((a) => a.username), ...SAMPLE_USERS.map((u) => u.username)];
  const userProblem = usernameProblem(username, taken);

  const next = (e) => {
    e.preventDefault();
    if (step === 0) {
      if (!name.trim()) { setTouched(true); return; }
      if (!username) setUsername(name.trim().toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 20));
      setTouched(false); setStep(1); return;
    }
    if (step === 1) { if (userProblem) { setTouched(true); return; } setStep(2); return; }
    try { store.createAccount({ name, username, emoji, hue }); go("#/welcome"); }
    catch (err) { setError(err.message); }
  };

  const titles = ["What's your name?", "Pick a username", "Choose your look"];
  return html`<main class="auth">
    <form class="auth-card" onSubmit=${next} noValidate>
      <div class="auth-top">
        <button type="button" class="icon-btn" aria-label="Back" onClick=${() => (step ? setStep(step - 1) : go("#/"))}><${Icon} name="back"/></button>
        <div class="dots" role="img" aria-label=${`Step ${step + 1} of 3`}>${[0, 1, 2].map((i) => html`<i class=${i <= step ? "on" : ""}/>`)}</div>
      </div>
      <h1>${titles[step]}</h1>
      ${step === 0 && html`<${Field} label="Your name" id="name" hint="This is how friends see you." error=${touched && !name.trim() ? "Enter a name." : ""}>
        <input id="name" class="input" value=${name} maxLength="40" autocomplete="name" autofocus onInput=${(e) => setName(e.target.value)}
          aria-describedby="name-msg" aria-invalid=${touched && !name.trim() ? "true" : undefined}/>
      <//>`}
      ${step === 1 && html`<${Field} label="Username" id="username" hint="Friends find you with this. Lowercase letters, numbers and _."
          error=${(touched || username) && userProblem ? userProblem : ""}>
        <div class="input-prefix"><span aria-hidden="true">@</span>
          <input id="username" class="input" value=${username} maxLength="20" autocapitalize="none" autocomplete="username" spellcheck="false" autofocus
            onInput=${(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, "_"))} aria-describedby="username-msg" aria-invalid=${userProblem && touched ? "true" : undefined}/>
        </div>
      <//>`}
      ${step === 2 && html`<div class="look">
        <div class="look-preview"><${Avatar} user=${{ emoji, hue }} size=${112}/><div><b>${name}</b><span>@${username}</span></div></div>
        <fieldset><legend>Emoji</legend><div class="emoji-grid">
          ${EMOJI.map((e) => html`<button type="button" class=${"emoji-pick" + (e === emoji ? " on" : "")} aria-pressed=${String(e === emoji)} aria-label=${e} onClick=${() => setEmoji(e)}>${e}</button>`)}
        </div></fieldset>
        <fieldset><legend>Colour</legend><div class="hue-row">
          ${HUES.map((h) => html`<button type="button" class=${"hue" + (h === hue ? " on" : "")} style=${`--h:${h}`} aria-pressed=${String(h === hue)} aria-label=${`Colour ${h}`} onClick=${() => setHue(h)}/>`)}
        </div></fieldset>
      </div>`}
      ${error && html`<p class="form-error" role="alert"><${Icon} name="alert" size=${18}/>${error}</p>`}
      <button class="btn primary big" type="submit">${step < 2 ? "Continue" : "Create demo account"}</button>
      ${step === 2 && html`<p class="fine">Demo accounts have no password and live only in this browser. Anyone using this browser can open them.</p>`}
    </form>
  </main>`;
}

export function SignIn() {
  const accounts = store.accounts();
  return html`<main class="auth">
    <div class="auth-card">
      <div class="auth-top"><button class="icon-btn" aria-label="Back" onClick=${() => go("#/")}><${Icon} name="back"/></button></div>
      <h1>Sign in</h1>
      ${accounts.length ? html`<p class="lede small">Demo accounts saved in this browser:</p>
        <ul class="account-list">${accounts.map((a) => html`<li><button class="account" onClick=${() => { store.signIn(a.id); toast(`Opened ${a.name}'s demo account`); go("#/camera"); }}>
          <${Avatar} user=${a} size=${48}/><span><b>${a.name}</b><small>@${a.username}</small></span><${Icon} name="next"/></button></li>`)}</ul>`
        : html`<p class="lede small">There are no demo accounts in this browser yet.</p>
          <button class="btn primary big" onClick=${() => go("#/signup")}>Create an account</button>`}
      <div class="info-box">
        <${Icon} name="lock" size=${20}/>
        <div><b>Email sign-in isn't connected yet.</b><p>Signing in from another device needs a server with real accounts. Until then 4dm runs as a demo in each browser on its own.</p></div>
      </div>
    </div>
  </main>`;
}
