// Short sounds made on the fly with Web Audio, so there are no files to download.
// On by default; the switch in Settings is kept per device.
const KEY = "4dm:sounds";
let ctx = null, lastReceive = 0;

export const soundsOn = () => { try { return localStorage.getItem(KEY) !== "off"; } catch { return true; } };
export function setSounds(on) { try { localStorage.setItem(KEY, on ? "on" : "off"); } catch {} }

// [frequency Hz, start s, length s] per note.
const NOTES = {
  receive: [[784, 0, 0.09], [1047, 0.07, 0.14]],
  send: [[587, 0, 0.07]],
  join: [[523, 0, 0.1], [784, 0.09, 0.16]],
  leave: [[784, 0, 0.1], [523, 0.09, 0.16]],
};

export function play(kind) {
  if (!soundsOn()) return;
  // Browsers block sound until the page has been tapped or clicked once.
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  if (kind === "receive") { if (Date.now() - lastReceive < 1500) return; lastReceive = Date.now(); } // a burst of messages: one sound
  try {
    ctx ||= new AudioContext();
    if (ctx.state === "suspended") ctx.resume();
    const t0 = ctx.currentTime + 0.01;
    for (const [f, at, len] of NOTES[kind]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(0.09, t0 + at + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      o.connect(g).connect(ctx.destination);
      o.start(t0 + at); o.stop(t0 + at + len + 0.02);
    }
  } catch {}
}

// ---------- Ringtone and ringback ----------
// Looping call sounds. They play even with Sounds off in Settings: that switch is for message blips, not calls.
// [frequency Hz, start s, length s] per note, then how often the pattern repeats.
const LOOPS = {
  // Incoming call: a bright marimba-like phrase, like a phone's ringtone.
  ringtone: { every: 2.4, gain: 0.22, wave: "triangle", notes: [[1319, 0, 0.16], [1568, 0.16, 0.16], [1976, 0.32, 0.16], [1568, 0.48, 0.16], [1319, 0.64, 0.16], [1568, 0.8, 0.32],
    [1319, 1.2, 0.16], [1568, 1.36, 0.16], [1976, 1.52, 0.4]] },
  // Calling someone: the North American ringback, 440 + 480 Hz for 2 s, then 4 s of quiet.
  ringback: { every: 6, gain: 0.05, wave: "sine", notes: [[440, 0, 2], [480, 0, 2]] },
};
let loopCtx = null, loopTimer = null, loopKind = null, wanted = null;
// Browsers allow sound only after the first tap or key press, so a blocked loop starts then if it's still wanted.
const retry = () => { if (wanted) startLoop(wanted); };
/** Start a looping call sound (replacing any other). Returns false when the browser won't allow sound yet. */
export function startLoop(kind) {
  if (loopKind === kind) return true;
  stopLoop();
  wanted = kind;
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) {
    addEventListener("pointerdown", retry, { once: true, capture: true }); addEventListener("keydown", retry, { once: true, capture: true });
    return false;
  }
  try {
    const L = LOOPS[kind];
    loopCtx = new AudioContext(); loopKind = kind;
    const once = () => {
      const t0 = loopCtx.currentTime + 0.02;
      for (const [f, at, len] of L.notes) {
        const o = loopCtx.createOscillator(), g = loopCtx.createGain();
        o.type = L.wave; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0 + at);
        g.gain.exponentialRampToValueAtTime(L.gain, t0 + at + 0.01);
        g.gain.setValueAtTime(L.gain, t0 + at + Math.max(0.01, len - 0.08));
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
        o.connect(g).connect(loopCtx.destination); o.start(t0 + at); o.stop(t0 + at + len + 0.02);
      }
      if (kind === "ringtone") navigator.vibrate?.([600, 300, 600]);
    };
    once(); loopTimer = setInterval(once, L.every * 1000);
    return true;
  } catch { return false; }
}
export function stopLoop(kind) {
  if (kind && (loopKind || wanted) !== kind) return;
  wanted = null;
  clearInterval(loopTimer); loopTimer = null; loopKind = null;
  loopCtx?.close().catch(() => {}); loopCtx = null;
}
