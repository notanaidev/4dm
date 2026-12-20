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
// The old phone's bell: two quick-alternating tones, twice.
const trill = (from) => Array.from({ length: 24 }, (_, i) => [i % 2 ? 1250 : 950, from + i * 0.042, 0.04]);
const LOOPS = {
  // Incoming call ringtones, picked in Settings.
  bright: { every: 2.4, gain: 0.22, wave: "triangle", notes: [[1319, 0, 0.16], [1568, 0.16, 0.16], [1976, 0.32, 0.16], [1568, 0.48, 0.16], [1319, 0.64, 0.16], [1568, 0.8, 0.32],
    [1319, 1.2, 0.16], [1568, 1.36, 0.16], [1976, 1.52, 0.4]] },
  classic: { every: 3.6, gain: 0.12, wave: "triangle", notes: [...trill(0), ...trill(1.3)] },
  chime: { every: 3, gain: 0.18, wave: "sine", notes: [[784, 0, 0.9], [988, 0.25, 0.9], [1175, 0.5, 0.9], [1568, 0.75, 1.3]] },
  digital: { every: 2, gain: 0.05, wave: "square", notes: [0, 0.14, 0.28, 0.42].flatMap((t) => [[1400, t, 0.08]]).concat([0.7, 0.84, 0.98, 1.12].map((t) => [1400, t, 0.08])) },
  // Calling someone: the North American ringback, 440 + 480 Hz for 2 s, then 4 s of quiet.
  ringback: { every: 6, gain: 0.05, wave: "sine", notes: [[440, 0, 2], [480, 0, 2]] },
};
export const RINGTONES = [{ id: "bright", label: "Bright" }, { id: "classic", label: "Old phone" }, { id: "chime", label: "Chime" }, { id: "digital", label: "Digital" }];
export const ringtone = () => { try { const r = localStorage.getItem("4dm:ringtone"); return LOOPS[r] && r !== "ringback" ? r : "bright"; } catch { return "bright"; } };
export function setRingtone(id) { try { localStorage.setItem("4dm:ringtone", id); } catch {} }
let previewCtx = null;
/** Play one round of a ringtone, for picking one in Settings. */
export function previewRingtone(id) {
  try { previewCtx?.close(); previewCtx = new AudioContext(); pattern(previewCtx, LOOPS[id]); } catch {}
}
function pattern(c, L) {
  const t0 = c.currentTime + 0.02;
  for (const [f, at, len] of L.notes) {
    const o = c.createOscillator(), g = c.createGain();
    o.type = L.wave; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0 + at);
    g.gain.exponentialRampToValueAtTime(L.gain, t0 + at + 0.01);
    g.gain.setValueAtTime(L.gain, t0 + at + Math.max(0.01, len - 0.08));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
    o.connect(g).connect(c.destination); o.start(t0 + at); o.stop(t0 + at + len + 0.02);
  }
}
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
    const L = LOOPS[kind === "ringtone" ? ringtone() : kind];
    loopCtx = new AudioContext(); loopKind = kind;
    const once = () => {
      pattern(loopCtx, L);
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

// ---------- Soundboard ----------
// Short call sounds, made on the fly. Everyone in the call plays them on their own device.
export const BOARD = [
  { id: "airhorn", emoji: "📯", label: "Air horn" },
  { id: "rimshot", emoji: "🥁", label: "Ba dum tss" },
  { id: "applause", emoji: "👏", label: "Applause" },
  { id: "trombone", emoji: "🎺", label: "Sad trombone" },
  { id: "boing", emoji: "🦘", label: "Boing" },
  { id: "tada", emoji: "🎉", label: "Ta-da" },
];
let boardCtx = null, noiseBuf = null;
function noise(c) {
  if (noiseBuf) return noiseBuf;
  noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}
// One note: oscillator (or noise when wave is "noise") through an optional filter, with a quick attack and a decay.
function note(c, out, { wave = "sine", f = 440, f2, at = 0, len = 0.3, gain = 0.2, filter, q = 1, vib = 0 }) {
  const t = c.currentTime + 0.02 + at, g = c.createGain();
  let src;
  if (wave === "noise") { src = c.createBufferSource(); src.buffer = noise(c); }
  else {
    src = c.createOscillator(); src.type = wave; src.frequency.setValueAtTime(f, t);
    if (f2) src.frequency.exponentialRampToValueAtTime(f2, t + len);
    if (vib) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 6; lg.gain.value = vib; l.connect(lg).connect(src.frequency); l.start(t); l.stop(t + len + 0.05); }
  }
  let node = src;
  if (filter) { const fl = c.createBiquadFilter(); fl.type = filter[0]; fl.frequency.value = filter[1]; fl.Q.value = q; node = node.connect(fl); }
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  node.connect(g).connect(out); src.start(t); src.stop(t + len + 0.05);
}
const SOUNDS = {
  airhorn: (c, o) => { for (const f of [466, 587, 698]) note(c, o, { wave: "sawtooth", f, f2: f * 1.03, len: 1, gain: 0.09, filter: ["lowpass", 2600] }); },
  rimshot: (c, o) => {
    note(c, o, { f: 190, f2: 70, len: 0.16, gain: 0.5 }); note(c, o, { f: 190, f2: 70, at: 0.2, len: 0.16, gain: 0.5 });
    note(c, o, { wave: "noise", at: 0.46, len: 0.9, gain: 0.22, filter: ["highpass", 6500] }); note(c, o, { f: 160, f2: 60, at: 0.46, len: 0.2, gain: 0.45 });
  },
  applause: (c, o) => { for (let i = 0; i < 70; i++) note(c, o, { wave: "noise", at: Math.random() * 2.4 * Math.sqrt(Math.random()), len: 0.06, gain: 0.05 + Math.random() * 0.12, filter: ["bandpass", 900 + Math.random() * 1600], q: 1.2 }); },
  trombone: (c, o) => {
    [392, 370, 349].forEach((f, i) => note(c, o, { wave: "sawtooth", f, at: i * 0.42, len: 0.4, gain: 0.12, filter: ["lowpass", 1100] }));
    note(c, o, { wave: "sawtooth", f: 330, f2: 311, at: 1.26, len: 1.3, gain: 0.12, filter: ["lowpass", 1100], vib: 9 });
  },
  boing: (c, o) => note(c, o, { f: 110, f2: 520, len: 0.55, gain: 0.3, vib: 40 }),
  tada: (c, o) => {
    note(c, o, { wave: "triangle", f: 523, len: 0.12, gain: 0.2 }); note(c, o, { wave: "triangle", f: 659, at: 0.1, len: 0.12, gain: 0.2 });
    for (const f of [523, 659, 784, 1047]) note(c, o, { wave: "triangle", f, at: 0.22, len: 1.1, gain: 0.12 });
  },
};
/** Play a soundboard sound at `volume` (0–1, the volume you set for whoever played it). */
export function playBoard(id, volume = 1) {
  if (!SOUNDS[id] || volume <= 0) return;
  try {
    boardCtx ||= new AudioContext();
    if (boardCtx.state === "suspended") boardCtx.resume();
    const out = boardCtx.createGain(); out.gain.value = volume; out.connect(boardCtx.destination);
    SOUNDS[id](boardCtx, out);
  } catch {}
}
