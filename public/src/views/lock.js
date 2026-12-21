// App lock: Face ID / Touch ID (through the device's passkey system) or a passcode to get into 4dm.
// It locks when 4dm opens, and after it has been away from the screen for the time you pick.
// What it is: a lock on this app on this device, against someone holding your unlocked phone. It covers the app
// (calls keep going underneath) and what the app switcher shows. Settings are per device, in localStorage.
// shortcut: someone with full access to the browser's developer tools could get past a lock that lives in the
// page; that's what the device's own passcode is for. Tying the lock to the encryption key would be the upgrade.
import { html, useState, useEffect, useRef } from "../vendor/preact-htm.js";
import { auth } from "../store.js";
import { signal, toast } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";

const KEY = "4dm:lock";
const b64 = (u) => btoa(String.fromCharCode(...new Uint8Array(u))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export function lockSettings() { try { return JSON.parse(localStorage.getItem(KEY)) || { on: false }; } catch { return { on: false }; } }
function saveLock(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} }

const lockedSig = signal(lockSettings().on); // locked from the start if the lock is on
export const isLocked = () => lockedSig.get();
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  const s = lockSettings();
  if (!s.on) return;
  if (document.visibilityState === "hidden") {
    hiddenAt = Date.now();
    if (!s.after) lockedSig.set(true); // "Immediately": cover it before the app switcher takes its picture
  } else if (hiddenAt && Date.now() - hiddenAt >= (s.after || 0) * 1000) lockedSig.set(true);
});

// ---------- Passcode (PBKDF2-SHA-256, salted; only the hash is kept) ----------
async function hashCode(code, salt, iter) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"]);
  return b64(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64(salt), iterations: iter }, k, 256));
}
export async function makePasscode(code) {
  const salt = b64(crypto.getRandomValues(new Uint8Array(16))), iter = 310000;
  return { salt, iter, hash: await hashCode(code, salt, iter) };
}
const checkCode = async (code, p) => (await hashCode(code, p.salt, p.iter)) === p.hash;

// ---------- Face ID / Touch ID ----------
export const canBiometric = async () => !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.().catch(() => false);
/** Set up Face ID / Touch ID for unlocking: a passkey on this device that only this lock uses. */
export async function makeBiometric() {
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)),
    rp: { name: "4leaf DMs", id: location.hostname },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "4leaf DMs app lock", displayName: "4leaf DMs app lock" },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
    timeout: 60000,
  } });
  return b64(cred.rawId);
}
async function checkBiometric(id) {
  const a = await navigator.credentials.get({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: "public-key", id: unb64(id) }],
    userVerification: "required", timeout: 60000,
  } });
  return !!(new Uint8Array(a.response.authenticatorData)[32] & 0x04); // "user verified": Face ID, fingerprint or device passcode
}

/** Turn the lock on or off, or change its settings. */
export function setLock(s) { saveLock(s); if (!s.on) lockedSig.set(false); }

// ---------- The lock screen ----------
const WAIT = [0, 0, 0, 0, 0, 30, 60, 120, 300]; // seconds to wait after the 5th, 6th... wrong passcode
export function LockScreen() {
  const locked = lockedSig.use();
  const s = lockSettings();
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef();
  useEffect(() => {
    const app = document.getElementById("app-body");
    if (app) app.inert = locked; // nothing behind the lock can be reached
    document.getElementById("appnav").inert = locked;
    if (locked) setTimeout(() => input.current?.focus(), 50);
  }, [locked]);
  if (!locked || !s.on) return null;
  const tries = Number(sessionStorage.getItem("4dm:lockTries") || 0);
  const until = Number(sessionStorage.getItem("4dm:lockUntil") || 0);
  const open = () => { sessionStorage.removeItem("4dm:lockTries"); sessionStorage.removeItem("4dm:lockUntil"); setCode(""); setMsg(""); lockedSig.set(false); };
  const bio = async () => {
    setBusy(true);
    try { if (await checkBiometric(s.cred)) open(); else setMsg("Face ID or Touch ID didn't confirm it was you."); }
    catch { setMsg("Unlock was cancelled. Try again, or use your passcode."); }
    setBusy(false);
  };
  const submit = async (e) => {
    e.preventDefault();
    if (Date.now() < until) return setMsg(`Too many tries. Wait ${Math.ceil((until - Date.now()) / 1000)} seconds.`);
    if (!s.pin || !code) return;
    setBusy(true);
    if (await checkCode(code, s.pin)) open();
    else {
      const n = tries + 1, wait = WAIT[Math.min(n, WAIT.length - 1)];
      sessionStorage.setItem("4dm:lockTries", String(n));
      if (wait) sessionStorage.setItem("4dm:lockUntil", String(Date.now() + wait * 1000));
      setCode(""); setMsg(wait ? `Wrong passcode. Wait ${wait} seconds before trying again.` : "Wrong passcode.");
    }
    setBusy(false);
  };
  const signOut = () => { setLock({ on: false }); auth.signOut().catch((x) => toast(x.message, "error")); };
  return html`<div class="lock" role="dialog" aria-modal="true" aria-labelledby="lock-h">
    <div class="lock-card">
      <span class="lock-seal" aria-hidden="true"><${Icon} name="seal" size=${84}/></span>
      <h1 id="lock-h">Your DMs are locked</h1>
      <p class="muted">Your chats are sealed until you unlock.</p>
      ${s.cred && html`<button class="btn btn-sun btn-block" onClick=${bio} disabled=${busy}><${Icon} name="fingerprint" size=${20}/>Unlock with Face ID or Touch ID</button>`}
      ${s.pin && html`<form onSubmit=${submit} class="lock-form">
        <label for="lock-code" class=${s.cred ? "muted small" : "sr-only"}>${s.cred ? "Or use your passcode" : "Passcode"}</label>
        <input id="lock-code" ref=${input} class="input lock-input" type="password" inputmode="numeric" autocomplete="off" maxlength="12"
          placeholder="Passcode" value=${code} onInput=${(e) => setCode(e.target.value.replace(/\D/g, ""))}/>
        <button class=${s.cred ? "btn btn-ghost btn-block" : "btn btn-sun btn-block"} disabled=${busy || !code}>Unlock</button>
      </form>`}
      ${msg && html`<p class="field-msg error" role="alert">${msg}</p>`}
      <button class="link small" onClick=${signOut}>Forgot your passcode? Sign out</button>
    </div>
  </div>`;
}
