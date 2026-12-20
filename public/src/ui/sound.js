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
// Recorded sound effects (public/sounds/board, CC0 from SFX Kit; see CREDITS.md there). Everyone in the call plays
// them on their own device.
export const BOARD = [
  { id: "applause", emoji: "👏", label: "Applause" },
  { id: "tada", emoji: "🥳", label: "Ta-da" },
  { id: "popper", emoji: "🎉", label: "Party popper" },
  { id: "fireworks", emoji: "🎆", label: "Fireworks" },
  { id: "fail", emoji: "😬", label: "Fail" },
  { id: "boing", emoji: "🦘", label: "Boing" },
  { id: "chaching", emoji: "💰", label: "Cha-ching" },
  { id: "dramatic", emoji: "😱", label: "Dramatic" },
  { id: "dingdong", emoji: "🔔", label: "Ding dong" },
  { id: "thunder", emoji: "⛈️", label: "Thunder" },
];
let boardCtx = null;
const buffers = {}; // id -> Promise<AudioBuffer>
const board = () => (boardCtx ||= new AudioContext());
function load(id) {
  buffers[id] ||= fetch(`/sounds/board/${id}.mp3`).then((r) => {
    if (!r.ok) throw new Error(r.status);
    return r.arrayBuffer();
  }).then((b) => board().decodeAudioData(b)).catch((e) => { delete buffers[id]; throw e; });
  return buffers[id];
}
/** Fetch every sound ahead of time (when the soundboard opens), so the first press plays at once. */
export function preloadBoard() { BOARD.forEach((b) => load(b.id).catch(() => {})); }
/** Play a soundboard sound at `volume` (0–1, the volume you set for whoever played it). */
export async function playBoard(id, volume = 1) {
  if (!BOARD.some((b) => b.id === id) || volume <= 0) return;
  try {
    const buf = await load(id), c = board();
    if (c.state === "suspended") await c.resume();
    const src = c.createBufferSource(), g = c.createGain();
    src.buffer = buf; g.gain.value = volume;
    src.connect(g).connect(c.destination); src.start();
  } catch {}
}
