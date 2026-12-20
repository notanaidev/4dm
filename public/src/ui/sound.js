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
