// Calls: 1-on-1 and small groups (up to 4 people), voice or video.
// Everyone connects straight to everyone else (WebRTC "mesh"); the database only tracks who is in the call,
// and offers, answers and network candidates travel over a private Supabase channel "call:<id>".
// There is no relay server, so on some networks two people can't reach each other; the tile says so.
import { S, sb, rpc, notify, hooks, SUPABASE_URL, SUPABASE_KEY } from "./store.js";
import { toast } from "./ui/kit.js";
import { play, startLoop, stopLoop, playBoard, preloadBoard, BOARD } from "./ui/sound.js";

const ICE = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
const RING_FOR = 60_000;

// S.call while you're in one:
// { id, cid, video, status: "joining" | "live", mic, cam, facing, local: MediaStream,
//   peers: { userId: { pc, stream, mic, cam, state, offerer, pending: [] } }, since }
// S.ring: a call ringing you right now (dm_calls row), or null.
S.call = null;
S.ring = null;
const declined = new Set(); // call ids you dismissed
let chan = null, pingTimer = null, aloneTimer = null, wake = null;
let heard = {}; // userId -> last { mic, cam } they announced, even before their connection exists

// ---------- Your camera and microphone ----------
const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
async function getMedia(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't make calls.");
  try {
    return await navigator.mediaDevices.getUserMedia({ audio, video: video ? cameraConstraints("user") : false });
  } catch (e) {
    if (video) { // no camera, or camera refused: join with sound only
      try { const s = await navigator.mediaDevices.getUserMedia({ audio }); toast("Couldn't turn on your camera. You joined with sound only."); return s; } catch {}
    }
    throw new Error(e?.name === "NotAllowedError" ? "4leaf DMs needs your microphone for calls. Allow it in your browser's site settings."
      : e?.name === "NotFoundError" ? "No microphone found." : "Couldn't start your microphone.");
  }
}
const cameraConstraints = (facing) => ({ facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } });

// ---------- Starting, joining, leaving ----------
function busy() {
  if (!S.call) return false;
  toast("Leave your current call first.");
  return true;
}

export async function startCall(cid, video) {
  if (busy()) return;
  const local = await getMedia(video).catch((e) => { toast(e.message, "error"); return null; });
  if (!local) return;
  try {
    const id = await rpc("dm_call_start", { cid, vid: video });
    await enter(id, cid, video, local, true);
  } catch (e) { local.getTracks().forEach((t) => t.stop()); toast(e.message, "error"); }
}

export async function joinCall(k, video = k.video) {
  if (S.call?.id === k.id) return;
  if (busy()) return;
  S.ring = null; notify(); stopRinging();
  const local = await getMedia(video).catch((e) => { toast(e.message, "error"); return null; });
  if (!local) return;
  try {
    await rpc("dm_call_join", { call: k.id });
    await enter(k.id, k.conversation_id, video, local);
  } catch (e) { local.getTracks().forEach((t) => t.stop()); toast(e.message, "error"); }
}

export function declineCall(k) {
  declined.add(k.id);
  if (S.ring?.id === k.id) { S.ring = null; stopRinging(); notify(); }
  rpc("dm_call_decline", { call: k.id }).catch(() => {});
}

async function enter(id, cid, video, local, started = false) {
  S.call = {
    id, cid, video, status: "joining", local, peers: {}, since: Date.now(), facing: "user",
    mic: true, cam: local.getVideoTracks().length > 0, sess: crypto.randomUUID(),
  };
  // Live updates may not have brought this call yet; don't mistake that for the call having ended.
  if (S.calls[cid]?.id !== id) S.calls[cid] = { id, conversation_id: cid, started_by: S.user.id, video, participants: 1,
    answered: !started, created_at: new Date().toISOString(), ended_at: null };
  notify();
  startMeter(); mediaSession(true); preloadBoard(); // about 270 KB, so a sound someone plays starts right away
  if (blurPref() && S.call.cam) toggleBlur();
  if (started && S.convos[cid]?.kind !== "channel") startLoop("ringback"); // topic calls don't ring anyone, so no ringback
  await sb.realtime.setAuth();
  chan = sb.channel(`call:${id}`, { config: { private: true, broadcast: { self: false }, presence: { key: S.user.id } } })
    .on("presence", { event: "sync" }, reconcile)
    .on("presence", { event: "leave" }, ({ key }) => {
      const p = S.call?.peers[key];
      if (!p || key in chan.presenceState()) return;
      p.pc.close(); delete S.call.peers[key];
      if (p.state === "live") play("leave");
      // A 1-on-1 call is over when the other person leaves.
      if (p.state === "live" && S.convos[S.call.cid]?.kind === "dm" && !Object.keys(S.call.peers).length) return hangUp("The call ended.");
      notify();
    })
    .on("broadcast", { event: "sig" }, ({ payload }) => onSignal(payload))
    .on("broadcast", { event: "board" }, ({ payload }) => heardBoard(payload?.from, payload?.id))
    .on("broadcast", { event: "state" }, ({ payload }) => {
      if (!payload?.from) return;
      heard[payload.from] = { mic: !!payload.mic, cam: !!payload.cam, screen: !!payload.screen, away: !!payload.away };
      const p = S.call?.peers[payload.from];
      if (p) { Object.assign(p, heard[payload.from]); notify(); }
    })
    .subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        S.call && (S.call.status = "live");
        await chan.track({ at: Date.now() });
        notify();
      } else if (status === "CHANNEL_ERROR") toast("Lost the call connection. Trying again…");
    });
  pingTimer = setInterval(async () => {
    try { if ((await rpc("dm_call_ping", { call: id })) === 0) hangUp("The call ended."); } catch {}
  }, 15_000);
  // Nobody came: give up when the ringing would have stopped anyway.
  if (started) aloneTimer = setTimeout(() => {
    if (S.call?.id === id && !Object.values(S.call.peers).some((p) => p.state === "live")) hangUp("No one answered.");
  }, RING_FOR + 5000);
  try { wake = await navigator.wakeLock?.request("screen"); } catch {}
}

/** Leave the call. With `why`, tell the person why it ended. */
export function hangUp(why) {
  const c = S.call;
  if (!c) return;
  S.call = null; heard = {};
  clearInterval(pingTimer); clearTimeout(aloneTimer);
  Object.values(c.peers).forEach((p) => p.pc.close());
  c.local.getTracks().forEach((t) => t.stop());
  c.screen?.stop(); c.upright?.stop(); c.blur?.stop(); c.fx?.stop();
  if (chan) { sb.removeChannel(chan); chan = null; }
  wake?.release?.().catch(() => {}); wake = null;
  rpc("dm_call_leave", { call: c.id }).catch(() => {});
  stopMeter(); mediaSession(false); stopLoop("ringback"); play("leave");
  if (why) toast(why);
  notify();
}

// Closing the tab: tell the server right away, without waiting for the page.
addEventListener("pagehide", () => {
  if (!S.call) return;
  const token = JSON.parse(localStorage.getItem("4dm-auth") || "null")?.access_token;
  if (token) fetch(`${SUPABASE_URL}/rest/v1/rpc/dm_call_leave`, {
    method: "POST", keepalive: true, body: JSON.stringify({ call: S.call.id }),
    headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
  }).catch(() => {});
});

// ---------- Controls ----------
function sendState() {
  if (S.call) sessionState(S.call);
  chan?.send({ type: "broadcast", event: "state", payload: { from: S.user.id, mic: S.call.mic, cam: S.call.cam, screen: !!S.call.screen, away: document.visibilityState === "hidden" } });
}
export function toggleMic() {
  const c = S.call; if (!c) return;
  c.mic = !c.mic;
  c.local.getAudioTracks().forEach((t) => { t.enabled = c.mic; });
  sendState(); notify();
}
export async function toggleCam() {
  const c = S.call; if (!c) return;
  if (c.cam) {
    c.local.getVideoTracks().forEach((t) => { t.stop(); c.local.removeTrack(t); });
    c.cam = false;
    await setVideo(outVideo(c));
  } else {
    let track;
    try { track = (await navigator.mediaDevices.getUserMedia({ video: cameraConstraints(c.facing) })).getVideoTracks()[0]; }
    catch { return toast("Couldn't turn on your camera. Check your browser's camera permission.", "error"); }
    if (S.call !== c) return track.stop();
    c.local.addTrack(track); c.cam = true;
    await setVideo(outVideo(c));
  }
  sendState(); notify();
}
export async function flipCam() {
  const c = S.call; if (!c?.cam) return;
  const facing = c.facing === "user" ? "environment" : "user";
  let track;
  try { track = (await navigator.mediaDevices.getUserMedia({ video: cameraConstraints(facing) })).getVideoTracks()[0]; }
  catch { return toast("Couldn't switch cameras."); }
  c.local.getVideoTracks().forEach((t) => { t.stop(); c.local.removeTrack(t); });
  c.local.addTrack(track); c.facing = facing;
  await setVideo(outVideo(c)); notify();
}

/** Share your screen instead of your camera (computers only; phone browsers can't). Again to stop. */
export async function toggleShare() {
  const c = S.call; if (!c) return;
  c.shareLost = false;
  if (c.screen) return stopShare(c);
  let stream;
  try { stream = await getScreen(); }
  catch (e) {
    // Cancel in the picker is a NotAllowedError too; "denied by system" means the computer itself blocks it.
    if (e.name === "NotAllowedError" && !/system/i.test(e.message)) return;
    return toast(e.name === "NotAllowedError"
      ? "Your computer is blocking screen sharing. On a Mac: System Settings → Privacy & Security → Screen Recording, turn on your browser, then reopen it."
      : `Couldn't share your screen: ${e.message || e.name}`, "error");
  }
  const t = stream.getVideoTracks()[0];
  if (S.call !== c || !t) return stream.getTracks().forEach((x) => x.stop());
  t.contentHint = "detail"; // keep text sharp rather than motion smooth
  t.onended = () => { if (S.call === c && c.screen === t) stopShare(c); }; // the browser's own "Stop sharing" button
  c.screen = t;
  c.upright = isIPad() ? upright(t, c) : null;
  c.screenStream = new MediaStream([c.upright?.out || t]);
  await setVideo(outVideo(c));
  sendState(); notify();
}
// Phone browsers either lack screen sharing or fail at it, so the button is for computers only.
export const canShare = () => !!navigator.mediaDevices?.getDisplayMedia && !navigator.userAgentData?.mobile && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
async function getScreen() {
  try { return await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } }, audio: false }); }
  catch (e) { // some browsers (Safari) reject settings they don't support: try again with none
    if (e.name === "TypeError" || e.name === "OverconstrainedError") return navigator.mediaDevices.getDisplayMedia({ video: true });
    throw e;
  }
}
async function stopShare(c) {
  const t = c.screen;
  c.shareLost = document.visibilityState === "hidden"; // phones end screen sharing when you leave the app
  c.upright?.stop();
  c.screen = null; c.screenStream = null; c.upright = null;
  t?.stop();
  await setVideo(outVideo(c));
  sendState(); notify();
}

// What goes out in the video slot: your screen while sharing, otherwise your camera if it's on.
const outVideo = (c) => c.upright?.out || c.screen || (c.cam && (c.fx?.out || c.blur?.out || c.local.getVideoTracks()[0])) || null;

// iPad Safari reports itself as a Mac; touch gives it away.
const isIPad = () => navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent);
let turnExtra = 0;
try { turnExtra = Number(localStorage.getItem("4dm:screenTurn")) || 0; } catch {}
/** The sharer's fix when the picture is still the wrong way up: a quarter turn each press, remembered. */
export function turnShare() {
  turnExtra = (turnExtra + 90) % 360;
  try { localStorage.setItem("4dm:screenTurn", String(turnExtra)); } catch {}
}
// iPad screen capture arrives in the iPad's own portrait layout even when it's held sideways, so the picture
// comes out turned 90°. Redraw it onto a canvas the way up the screen is, and share that instead.
// shortcut: guesses the turn from screen.orientation.angle; turnShare() covers iPads where the guess is wrong.
function upright(t, c) {
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.srcObject = new MediaStream([t]); v.play().catch(() => {});
  const cv = document.createElement("canvas"), g = cv.getContext("2d");
  const out = cv.captureStream(15).getVideoTracks()[0];
  out.contentHint = "detail";
  const draw = () => {
    const w = v.videoWidth, h = v.videoHeight;
    if (!w || !h) return;
    const turned = (innerWidth > innerHeight) !== (w > h); // picture and screen disagree on which side is long
    const angle = ((screen.orientation?.angle ?? window.orientation ?? 0) + 360) % 360;
    // Undo the iPad's turn. Some iPads report 0° while held sideways; your screenshot needed a quarter turn back then.
    const rot = ((turned ? (angle === 270 ? 90 : 270) : 0) + turnExtra) % 360;
    const info = `${w}×${h} · ${innerWidth}×${innerHeight} · ${angle}° · turn ${rot}°`;
    if (info !== c.info) { c.info = info; notify(); }
    const side = rot % 180 !== 0, W = side ? h : w, H = side ? w : h;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    g.setTransform(1, 0, 0, 1, W / 2, H / 2); g.rotate(rot * Math.PI / 180); g.drawImage(v, -w / 2, -h / 2);
  };
  const timer = setInterval(draw, 66);
  return { out, stop() { clearInterval(timer); out.stop(); v.srcObject = null; } };
}
// Every connection keeps a video slot from the start, so turning the camera on or off never renegotiates.
async function setVideo(track) {
  await setTrack("video", track);
  // A shared screen needs more bits for text to stay readable.
  for (const p of Object.values(S.call?.peers || {})) { const s = sender(p.pc, "video"); if (s) capBitrate(s, track && S.call.screen && track === outVideo(S.call) ? 1_500_000 : 500_000); }
}
async function setTrack(kind, track) {
  await Promise.all(Object.values(S.call.peers).map((p) => sender(p.pc, kind)?.replaceTrack(track).catch(() => {})));
}
const sender = (pc, kind) => pc.getTransceivers().find((t) => t.receiver.track?.kind === kind)?.sender;

// ---------- Background blur ----------
// Google's MediaPipe selfie model (bundled in vendor/mediapipe, about 6 MB, fetched the first time blur is turned on)
// marks which pixels are you; you're drawn sharp over a softened copy of the picture, and that's what gets sent.
const SEG = new URL("vendor/mediapipe/", import.meta.url).href; // DMs also runs under /dm/
let segLoad = null;
function loadSeg() {
  segLoad ||= new Promise((ok, fail) => {
    const el = document.createElement("script");
    el.src = SEG + "selfie_segmentation.js"; el.onload = ok;
    el.onerror = () => { segLoad = null; fail(new Error("Couldn't load background blur. Check your connection.")); };
    document.head.append(el);
  });
  return segLoad;
}
const blurPref = () => { try { return localStorage.getItem("4dm:blur") === "1"; } catch { return false; } };
const setBlurPref = (on) => { try { localStorage.setItem("4dm:blur", on ? "1" : "0"); } catch {} };
async function startBlur(c) {
  await loadSeg();
  const seg = new window.SelfieSegmentation({ locateFile: (f) => SEG + f });
  seg.setOptions({ modelSelection: 1, selfieMode: false });
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true;
  const cv = document.createElement("canvas"), g = cv.getContext("2d");
  const small = document.createElement("canvas"), sg = small.getContext("2d");
  seg.onResults((r) => {
    const w = r.image.width, h = r.image.height;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; small.width = Math.max(1, w >> 4); small.height = Math.max(1, h >> 4); }
    // Shrinking to 1/16 and stretching back up blurs in every browser (Safari has no canvas blur filter).
    sg.drawImage(r.image, 0, 0, small.width, small.height);
    g.save();
    g.globalCompositeOperation = "copy"; g.drawImage(r.segmentationMask, 0, 0, w, h);
    g.globalCompositeOperation = "source-in"; g.drawImage(r.image, 0, 0, w, h);
    g.globalCompositeOperation = "destination-over"; g.imageSmoothingQuality = "high"; g.drawImage(small, 0, 0, w, h);
    g.restore();
  });
  await seg.initialize(); // fails where WebAssembly or WebGL isn't available
  let cur = null, busy = false, live = true;
  const timer = setInterval(async () => {
    const t = c.local.getVideoTracks()[0];
    if (t && t !== cur) { cur = t; v.srcObject = new MediaStream([t]); v.play().catch(() => {}); } // the camera was switched or restarted
    if (busy || !live || !t || v.readyState < 2 || !v.videoWidth) return;
    busy = true;
    try { await seg.send({ image: v }); } catch {}
    busy = false;
  }, 50);
  const out = cv.captureStream(20).getVideoTracks()[0];
  return { out, stream: new MediaStream([out]), stop() { live = false; clearInterval(timer); out.stop(); v.srcObject = null; seg.close?.().catch?.(() => {}); } };
}
/** Blur what's behind you on camera, or stop. Remembered for your next calls on this device. */
export async function toggleBlur() {
  const c = S.call;
  if (!c || c.blurring) return;
  if (c.blur) { c.blur.stop(); c.blur = null; setBlurPref(false); await setVideo(outVideo(c)); return notify(); }
  c.blurring = true; notify();
  try {
    const b = await startBlur(c);
    if (S.call !== c) b.stop();
    else { c.blur = b; setBlurPref(true); await setVideo(outVideo(c)); }
  } catch (e) { toast(/blur/.test(e.message) ? e.message : "Background blur doesn't work on this device.", "error"); }
  c.blurring = false; notify();
}

// ---------- Filters ----------
/** Put a filter from filters.js on your camera, over the blur if that's on; null takes it off. Everyone in the call sees it. */
export async function setFilter(f) {
  const c = S.call;
  if (!c || c.filtering) return;
  if (!f) { c.fx?.stop(); c.fx = null; c.filter = null; c.noFace = false; await setVideo(outVideo(c)); return notify(); }
  c.filtering = f.id; notify();
  try {
    const { startFilters } = await import("./filters.js");
    const fx = c.fx || startFilters(() => c.blur?.out || c.local.getVideoTracks()[0], (found) => { c.noFace = !found; notify(); });
    try { await fx.use(f); } catch (e) { if (!c.fx) fx.stop(); throw e; }
    if (S.call !== c) return fx.stop();
    c.filter = f.id;
    if (!c.fx) { c.fx = fx; await setVideo(outVideo(c)); }
  } catch (e) { console.warn("filter", e); toast(/filters/.test(e?.message) ? e.message : "Filters don't work on this device.", "error"); }
  c.filtering = null; notify();
}

// ---------- Floating call window ----------
/** The first video of someone else in the call, floated over other apps and tabs (Picture-in-Picture). */
export async function floatCall() {
  const c = S.call;
  const v = [...document.querySelectorAll(".tile video")].find((el) => el.srcObject && el.srcObject !== c?.local && el.srcObject !== c?.screenStream && el.readyState >= 2);
  if (!v) return false;
  try { await v.requestPictureInPicture(); return true; } catch { return false; }
}
export const canFloat = () => !!document.pictureInPictureEnabled;
// Chrome on computers floats the call by itself when you switch tabs, and shows mute, camera and leave
// buttons on the floating window.
function mediaSession(on) {
  const ms = navigator.mediaSession;
  if (!ms) return;
  const set = (action, fn) => { try { ms.setActionHandler(action, on ? fn : null); } catch {} };
  set("enterpictureinpicture", floatCall);
  set("togglemicrophone", toggleMic);
  set("togglecamera", toggleCam);
  set("hangup", () => hangUp());
  if (!on && document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
}
function sessionState(c) {
  try { navigator.mediaSession?.setMicrophoneActive?.(c.mic); navigator.mediaSession?.setCameraActive?.(c.cam); } catch {}
}

// ---------- Soundboard ----------
const BOARD_GAP = 2000; // one sound per person every 2 s, so nobody can drown the call
/** Play a soundboard sound for everyone in the call. Returns false while you're waiting for the gap. */
export function sendBoard(id) {
  const c = S.call;
  if (!c || !chan || !BOARD.some((b) => b.id === id) || Date.now() - (c.boardAt || 0) < BOARD_GAP) return false;
  chan.send({ type: "broadcast", event: "board", payload: { from: S.user.id, id } });
  showBoard(c, id); playBoard(id);
  return true;
}
function heardBoard(from, id) {
  const p = S.call?.peers[from], b = BOARD.find((x) => x.id === id);
  if (!p || !b || Date.now() - (p.boardAt || 0) < BOARD_GAP - 200) return; // also ignores anyone sending faster than the app allows
  showBoard(p, id); playBoard(id, volumeOf(from));
}
// The sound's emoji floats on the tile of whoever played it for a couple of seconds.
function showBoard(who, id) {
  who.boardAt = Date.now(); who.board = BOARD.find((b) => b.id === id).emoji;
  notify();
  setTimeout(() => { if (Date.now() - who.boardAt >= 2400) { who.board = null; notify(); } }, 2500);
}

// ---------- Volume per person ----------
// Remembered on this device. (iPhone and iPad browsers ignore volume set by a page: there it's the phone's volume.)
let vols = {};
try { vols = JSON.parse(localStorage.getItem("4dm:volumes") || "{}"); } catch {}
export const volumeOf = (uid) => vols[uid] ?? 1;
export function setVolume(uid, v) {
  vols[uid] = Math.min(1, Math.max(0, v));
  try { localStorage.setItem("4dm:volumes", JSON.stringify(vols)); } catch {}
  notify();
}

// ---------- Who's talking, and how the connection is doing ----------
// Talking comes from the levels WebRTC already reports for each call (nothing taps the incoming audio itself:
// on iPhone and iPad, feeding call audio into a second audio system caused dropouts). `speaking` stays on for a
// moment after someone goes quiet, so the glow doesn't flicker between words.
let meter = null;
const LOUD = 0.03, HOLD = 450;
function startMeter() {
  if (!meter) meter = { timer: setInterval(listen, 150), quality: setInterval(checkQuality, 2000) };
}
function stopMeter() {
  if (!meter) return;
  clearInterval(meter.timer); clearInterval(meter.quality); meter = null;
}
async function listen() {
  const c = S.call;
  if (!c || !meter) return;
  const now = Date.now();
  let changed = false;
  const hear = (who, level) => {
    if (level > LOUD) who.loudAt = now;
    const speaking = now - (who.loudAt || 0) < HOLD;
    if (speaking !== !!who.speaking) { who.speaking = speaking; changed = true; }
  };
  const peers = Object.values(c.peers);
  for (const p of peers) {
    const r = p.pc.getReceivers().find((x) => x.track?.kind === "audio");
    hear(p, p.mic !== false && p.state === "live" ? r?.getSynchronizationSources?.()[0]?.audioLevel || 0 : 0);
  }
  // Your own level, as measured before sending (any one connection has it).
  let mine = 0;
  if (c.mic && peers[0]) try { (await peers[0].pc.getStats()).forEach((x) => { if (x.type === "media-source" && x.kind === "audio") mine = x.audioLevel || 0; }); } catch {}
  if (S.call !== c) return;
  hear(c, mine);
  if (changed) notify();
}
// Every 2 s: how much of each person's audio went missing on the way (lost packets, and gaps the browser had to
// paper over), and the round trip. Above a few percent you hear dropouts, so their tile says "weak connection".
async function checkQuality() {
  const c = S.call;
  if (!c) return;
  let changed = false;
  for (const p of Object.values(c.peers)) {
    if (p.state !== "live") continue;
    let a = null, rtt = null, route = null;
    try {
      const st = await p.pc.getStats();
      st.forEach((x) => {
        if (x.type === "inbound-rtp" && x.kind === "audio") a = x;
        if (x.type === "candidate-pair" && x.nominated && x.state === "succeeded") { rtt = x.currentRoundTripTime; route = st.get(x.remoteCandidateId)?.candidateType; }
      });
    } catch { continue; }
    if (!a) continue;
    const prev = p.prevAudio || a;
    const got = (a.packetsReceived - prev.packetsReceived) + (a.packetsLost - prev.packetsLost);
    const loss = got > 0 ? (a.packetsLost - prev.packetsLost) / got : 0;
    const samples = (a.totalSamplesReceived || 0) - (prev.totalSamplesReceived || 0);
    const filled = (x) => (x.concealedSamples || 0) - (x.silentConcealedSamples || 0); // gaps while they were talking
    const gaps = samples > 0 ? (filled(a) - filled(prev)) / samples : 0;
    p.prevAudio = a;
    const q = { loss: Math.max(0, loss), gaps: Math.max(0, gaps), rtt, route, jitter: a.jitter };
    const weak = p.mic !== false && (q.loss > 0.05 || q.gaps > 0.08 || (rtt || 0) > 0.6);
    if (weak !== !!p.weak) changed = true;
    p.weak = weak; p.quality = q;
  }
  if (changed || Object.values(c.peers).some((p) => p.quality)) notify();
}

// ---------- Coming back to the tab ----------
// Phones pause or stop the camera and microphone while 4dm is in the background, and some browsers pause
// video playback in hidden tabs. Coming back: restart whatever stopped, and re-render so every video plays again.
// iPhone and iPad pause a website's microphone, camera and screen sharing whenever you switch away, and no site can
// stop that. So others are told you're away, and coming back brings everything back that can come back by itself.
document.addEventListener("visibilitychange", async () => {
  const c = S.call;
  if (!c) return;
  sendState(); // "away" while hidden
  if (document.visibilityState !== "visible") return;
  notify();
  if (!wake || wake.released) try { wake = await navigator.wakeLock?.request("screen"); } catch {}
  // A track can come back "muted" (no sound or picture arriving) instead of ended; give it a moment, then restart it.
  await new Promise((r) => setTimeout(r, 800));
  if (S.call !== c) return;
  const dead = (t) => !t || t.readyState === "ended" || t.muted;
  const [a] = c.local.getAudioTracks(), [v] = c.local.getVideoTracks();
  const want = { audio: dead(a) && audio, video: c.cam && dead(v) && cameraConstraints(c.facing) };
  if (!want.audio && !want.video) return;
  let fresh;
  try { fresh = await navigator.mediaDevices.getUserMedia(want); }
  catch { return toast("Your camera or microphone stopped. Turn it off and on again.", "error"); }
  if (S.call !== c) return fresh.getTracks().forEach((t) => t.stop());
  for (const t of fresh.getTracks()) {
    c.local.getTracks().filter((o) => o.kind === t.kind).forEach((o) => { o.stop(); c.local.removeTrack(o); });
    if (t.kind === "audio") t.enabled = c.mic;
    c.local.addTrack(t);
    if (t.kind === "audio") await setTrack("audio", t); else await setVideo(outVideo(c));
  }
  notify();
});

// ---------- Connections ----------
// The person with the smaller id makes the offer, so two people never offer to each other at once.
function reconcile() {
  const c = S.call; if (!c || !chan) return;
  for (const uid of Object.keys(chan.presenceState())) {
    if (uid !== S.user.id && !c.peers[uid] && S.user.id < uid) offer(uid);
  }
  notify();
}

function makePeer(uid, offerer) {
  const c = S.call;
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const p = { pc, stream: new MediaStream(), mic: true, cam: false, ...heard[uid], state: "connecting", offerer, pending: [] };
  c.peers[uid] = p;
  pc.onicecandidate = (e) => e.candidate && signal(uid, { candidate: e.candidate.toJSON() });
  pc.ontrack = (e) => {
    p.stream.addTrack(e.track);
    // A muted track means no picture is arriving (their app is in the background): show their avatar, not a frozen frame.
    e.track.onmute = e.track.onunmute = notify;
    notify();
  };
  pc.onconnectionstatechange = () => {
    const st = pc.connectionState;
    if (st === "connected" && p.state === "connecting") { stopLoop("ringback"); play("join"); } // first connect only, not reconnects
    p.state = st === "connected" ? "live" : st === "failed" ? "failed" : st === "disconnected" ? "reconnecting" : p.state;
    if (st === "connected") clearTimeout(aloneTimer);
    if (st === "failed" && offerer) pc.restartIce();
    notify();
  };
  if (offerer) pc.onnegotiationneeded = async () => {
    try { await pc.setLocalDescription(); signal(uid, { description: pc.localDescription.toJSON() }); } catch {}
  };
  return p;
}

function attachLocal(pc, transceivers) {
  const c = S.call;
  const [a] = c.local.getAudioTracks(), v = outVideo(c);
  for (const t of transceivers) {
    t.direction = "sendrecv";
    const kind = t.receiver.track?.kind;
    t.sender.replaceTrack(kind === "audio" ? a || null : v).catch(() => {});
    if (kind === "video") capBitrate(t.sender, c.screen ? 1_500_000 : 500_000);
  }
}
// Keep video light: with 4 people each phone sends three copies.
function capBitrate(sender, max = 500_000) {
  const params = sender.getParameters();
  if (!params.encodings?.length) params.encodings = [{}];
  params.encodings[0].maxBitrate = max;
  sender.setParameters(params).catch(() => {});
}

function offer(uid) {
  const p = makePeer(uid, true);
  const ts = [p.pc.addTransceiver("audio", { direction: "sendrecv" }), p.pc.addTransceiver("video", { direction: "sendrecv" })];
  attachLocal(p.pc, ts); // adding transceivers fires onnegotiationneeded, which sends the offer
  sendState();
}

const signal = (to, data) => chan?.send({ type: "broadcast", event: "sig", payload: { from: S.user.id, sess: S.call?.sess, to, ...data } });

async function onSignal(m) {
  const c = S.call;
  if (!c || !m || m.to !== S.user.id || !m.from || m.from === S.user.id) return;
  let p = c.peers[m.from];
  try {
    if (m.description) {
      if (m.description.type === "offer") {
        // A new offer from a new session (they reloaded): start that connection over.
        if (p && p.sess !== m.sess) { p.pc.close(); p = null; }
        if (!p) { p = makePeer(m.from, false); p.sess = m.sess; }
        await p.pc.setRemoteDescription(m.description);
        attachLocal(p.pc, p.pc.getTransceivers());
        await p.pc.setLocalDescription();
        signal(m.from, { description: p.pc.localDescription.toJSON() });
        sendState();
      } else if (p) {
        p.sess = m.sess;
        await p.pc.setRemoteDescription(m.description);
        sendState();
      } else return;
      for (const cand of p.pending.splice(0)) await p.pc.addIceCandidate(cand).catch(() => {});
      notify();
    } else if (m.candidate) {
      if (!p || (p.sess && p.sess !== m.sess)) return;
      if (p.pc.remoteDescription) await p.pc.addIceCandidate(m.candidate).catch(() => {});
      else p.pending.push(m.candidate);
    }
  } catch (e) { console.warn("call signal", e); }
}

// ---------- Ringing ----------
// Your "Who can call me" setting. The database refuses DM calls you don't allow; group calls just don't ring.
function mayRing(who) {
  const from = S.settings.call_from;
  return from === "everyone" || (from === "friends" && S.rel[who]?.state === "friend");
}
function ringing(k) {
  return k && !k.ended_at && k.started_by !== S.user?.id && !declined.has(k.id) && S.call?.id !== k.id
    && !(k.answered && S.convos[k.conversation_id]?.kind === "dm")
    && S.convos[k.conversation_id]?.kind !== "channel" // topic calls are drop-in, like voice channels: they don't ring
    && mayRing(k.started_by)
    && Date.now() - Date.parse(k.created_at) < RING_FOR;
}
function check() {
  if (S.ring && !ringing(S.calls[S.ring.conversation_id])) { S.ring = null; stopRinging(); }
  if (!S.ring && !S.call) {
    const k = Object.values(S.calls).find(ringing);
    if (k) { S.ring = k; startRinging(); setTimeout(() => { check(); notify(); }, RING_FOR - (Date.now() - Date.parse(k.created_at)) + 100); }
  }
  // The call you're in ended elsewhere (e.g. the other person hung up before you connected).
  if (S.call && S.call.status === "live" && !Object.values(S.calls).some((k) => k.id === S.call.id) && S.status === "ready") hangUp("The call ended.");
}
/** Opened from a call notification: ring for that call even if it would otherwise be quiet. */
export function ringFor(callId) {
  const k = Object.values(S.calls).find((x) => x.id === callId);
  if (k && S.call?.id !== k.id) { declined.delete(k.id); S.ring = k; startRinging(); notify(); }
}
// Phones may keep it silent until you've tapped the page once; the notification rings then instead.
const startRinging = () => startLoop("ringtone");
const stopRinging = () => stopLoop("ringtone");

hooks.call.add(() => check());
hooks.ready.add(() => { check(); notify(); });
hooks.reset.add(() => { hangUp(); S.ring = null; stopRinging(); });
hooks.signOut.add(() => hangUp());
