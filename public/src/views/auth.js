// Sign in, create an account, first-time username, and setting a new password from a reset link.
// Accounts are 4leaf accounts: one email and password works in both apps.
import { html, useState } from "../vendor/preact-htm.js";
import { auth, createProfile, recovery, S, errText, takeHandoffResult } from "../store.js";
import { leafURL } from "../leaf.js";
import { Sheet, Field, toast } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { usernameProblem } from "../lib/format.js";

// 4leaf's own wordmark (clover, green 4) with "DMs" beside it.
export const Logo = ({ big }) => html`<span class=${"logo" + (big ? " big" : "")} role="img" aria-label="4leaf DMs"><span class="logo-in" aria-hidden="true"><${Icon} name="clover" size=${big ? 40 : 24}/><span class="logo-word"><span>4</span>leaf</span><span class="logo-dms">DMs</span></span></span>`;

// Bound the time a form stays busy if the connection stops responding.
async function withFormTimeout(request) {
  let timer;
  try {
    return await Promise.race([request, new Promise((resolve) => {
      timer = setTimeout(() => resolve({ error: { message: "The request took too long. Check your connection and try again." } }), 20000);
    })]);
  } finally { clearTimeout(timer); }
}

export function AuthScreen() {
  const [mode, setMode] = useState("signin"); // signin | signup
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(() => (takeHandoffResult() === "failed"
    ? { text: "4leaf couldn't sign you in here automatically. Sign in with your 4leaf email and password instead.", tone: "error" } : null)); // { text, tone }
  const signUp = mode === "signup";

  const submit = async (e) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setMsg({ text: "Enter a valid email address.", tone: "error" });
    if (password.length < 6) return setMsg({ text: "Passwords are at least 6 characters.", tone: "error" });
    setBusy(true); setMsg(null);
    // Never spin forever: give up after 20 s with an error the person can act on.
    const slow = new Promise((ok) => setTimeout(() => ok({ error: { message: "4leaf DMs couldn't reach the server. Check your connection and try again." } }), 20000));
    const { data, error } = await Promise.race([(signUp ? auth.signUp(email.trim(), password) : auth.signIn(email.trim(), password)).catch((err) => ({ error: err })), slow]);
    setBusy(false);
    if (error) return setMsg({ text: errText(error), tone: "error" });
    if (signUp && !data.session) setMsg({ text: "Check your inbox and confirm your email, then sign in here.", tone: "success" });
  };
  const forgot = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setMsg({ text: "Enter your email above first.", tone: "error" });
    setBusy(true);
    const { error } = await withFormTimeout(auth.reset(email.trim()).catch((err) => ({ error: err })));
    setBusy(false);
    setMsg(error ? { text: errText(error), tone: "error" } : { text: "Check your inbox for a link to set a new password.", tone: "success" });
  };
  const flip = () => { setMode(signUp ? "signin" : "signup"); setMsg(null); };

  return html`<main class="auth">
    <section class="auth-hero" aria-label="About 4leaf DMs">
      <a class="back-leaf" href=${leafURL()}><${Icon} name="clover" size=${18}/>Back to 4leaf</a>
      <span class="hero-seal" aria-hidden="true"><${Icon} name="seal" size=${132}/></span>
      <p class="hero-line">Say anything.<br/>It's sealed.</p>
      <ul class="hero-points">
        <li><${Icon} name="seal" size=${18}/><span><b>Sealed messages.</b> Locked on your phone before they're sent. Only the people in the chat hold the key.</span></li>
        <li><${Icon} name="fingerprint" size=${18}/><span><b>App lock.</b> A passcode or Face ID, so a borrowed phone can't open your chats.</span></li>
        <li><${Icon} name="shield" size=${18}/><span><b>You choose who reaches you.</b> Messages, calls and group invites, enforced by the server.</span></li>
      </ul>
    </section>
    <form class="auth-card" onSubmit=${submit} noValidate>
      <${Logo} big/>
      <h1 class="auth-title">${signUp ? "Join 4leaf" : "Welcome back"}</h1>
      <p class="auth-sub">${signUp ? "Private chats and calls with your friends." : "Sign in to your private chats."}</p>
      <p class="auth-note"><${Icon} name="clover" size=${16}/><span>DMs use your <b>4leaf</b> account. Sign in with the same email and password you use on 4leaf.</span></p>
      <${Field} label="Email" id="email">
        <input id="email" class="input" type="email" autocomplete="email" value=${email} onInput=${(e) => setEmail(e.target.value)} placeholder="you@example.com" required/>
      <//>
      <${Field} label="Password" id="password" hint=${signUp ? "At least 6 characters." : ""}>
        <input id="password" class="input" type="password" autocomplete=${signUp ? "new-password" : "current-password"}
          value=${password} onInput=${(e) => setPassword(e.target.value)} placeholder=${signUp ? "Make a password" : "Your password"} required/>
      <//>
      ${msg && html`<p class=${"message " + msg.tone} role=${msg.tone === "error" ? "alert" : "status"}>${msg.text}</p>`}
      <button class=${"btn btn-sun btn-block" + (busy ? " busy" : "")} type="submit" disabled=${busy}>${signUp ? "Create account" : "Sign in"}</button>
      ${!signUp && html`<button type="button" class="link-btn" onClick=${forgot} disabled=${busy}>Forgot your password?</button>`}
      ${signUp && html`<p class="fine">You confirm you're 13 or older.</p>`}
      <p class="auth-switch">${signUp ? "Already have an account?" : "New here?"} <button type="button" class="link" onClick=${flip}>${signUp ? "Sign in" : "Create an account"}</button></p>
    </form>
  </main>`;
}

/** An account with no 4leaf profile yet picks a username. It's the same profile 4leaf uses. */
export function SetupScreen() {
  const [username, setUsername] = useState(() => (S.user?.email || "").split("@")[0].toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20));
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const problem = usernameProblem(username);
  const submit = async (e) => {
    e.preventDefault();
    if (problem) return setError(problem);
    setBusy(true); setError("");
    try { await createProfile({ username, display_name: name.trim().replace(/\s+/g, " ").slice(0, 40) }); toast("Welcome to 4leaf DMs"); }
    catch (err) { setError(err.message); setBusy(false); }
  };
  return html`<main class="auth">
    <form class="auth-card" onSubmit=${submit} noValidate>
      <${Logo} big/>
      <h1 class="auth-title">Pick a username</h1>
      <p class="auth-sub">Friends add you with it. It's also your username on 4leaf.</p>
      <${Field} label="Username" id="username" error=${error} hint="3 to 20 lowercase letters, numbers or _.">
        <div class="input-prefix"><span aria-hidden="true">@</span>
          <input id="username" class="input" value=${username} maxLength="20" autocapitalize="none" spellcheck="false" autocomplete="username" autofocus
            onInput=${(e) => { setUsername(e.target.value.toLowerCase().replace(/\s/g, "_")); setError(""); }}
            aria-invalid=${error ? "true" : undefined} aria-describedby="username-msg"/></div>
      <//>
      <${Field} label="Display name (optional)" id="dname" hint="What friends see. You can change it later.">
        <input id="dname" class="input" value=${name} maxLength="40" autocomplete="name" onInput=${(e) => setName(e.target.value)}/>
      <//>
      <button class=${"btn btn-sun btn-block" + (busy ? " busy" : "")} type="submit" disabled=${busy || !!problem}>Continue</button>
      <button type="button" class="link-btn" onClick=${() => auth.signOut()}>Use a different account</button>
    </form>
  </main>`;
}

export function ResetPassword() {
  const open = recovery.use();
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!open) return null;
  const save = async (e) => {
    e.preventDefault();
    if (pw.length < 6) return setError("At least 6 characters.");
    setBusy(true);
    const { error: err } = await withFormTimeout(auth.setPassword(pw).catch((x) => ({ error: x })));
    setBusy(false);
    if (err) return setError(errText(err));
    recovery.set(false); setPw(""); toast("Password updated");
  };
  return html`<${Sheet} title="Set a new password" onClose=${() => recovery.set(false)} small>
    <form onSubmit=${save} class="form">
      <${Field} label="New password" id="newpw" error=${error} hint="At least 6 characters. It changes your 4leaf password too.">
        <input id="newpw" class="input" type="password" autocomplete="new-password" value=${pw} onInput=${(e) => { setPw(e.target.value); setError(""); }} autofocus/>
      <//>
      <button class=${"btn btn-sun btn-block" + (busy ? " busy" : "")} disabled=${busy}>Save password</button>
    </form>
  <//>`;
}
