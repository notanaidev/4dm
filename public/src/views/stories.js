// Stories: posts that disappear 24 hours after they're shared. The ring around each avatar is a
// countdown: the arc is how much of the newest post's day is left.
import { html, useState, useEffect, useRef } from "../vendor/preact-htm.js";
import { store, useStore, storiesByUser, userById } from "../store.js";
import { go } from "../router.js";
import { ago, left } from "../lib/time.js";
import { ringState, liveItems, STORY_TTL } from "../lib/rules.js";
import { Avatar, Empty, signal, toast, useFocusTrap, confirmAction, DemoTag } from "../ui/kit.js";
import { MediaView } from "../ui/media.js";
import { Icon } from "../ui/icons.js";
import { TopBar } from "../ui/topbar.js";

export const storySignal = signal(null);
/** Open the viewer on these people's stories, in order. */
export const openStories = (userIds, index = 0) => storySignal.set({ userIds, index });

export function Stories() {
  const s = useStore();
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30e3); return () => clearInterval(t); }, []); // rings keep counting down
  const map = storiesByUser(s);
  const mine = map.get(s.me.id) || [];
  const others = [...map.keys()].filter((id) => id !== s.me.id).map((id) => ({ u: s.users[id], items: map.get(id), ring: ringState(map.get(id), s.seen) }));
  const fresh = others.filter((o) => o.ring.unseen).sort((a, b) => b.items.at(-1).createdAt - a.items.at(-1).createdAt);
  const seen = others.filter((o) => !o.ring.unseen).sort((a, b) => b.items.at(-1).createdAt - a.items.at(-1).createdAt);
  const order = [...fresh, ...seen].map((o) => o.u.id);
  const myRing = mine.length ? ringState(mine, Object.fromEntries(mine.map((i) => [i.id, 1]))) : null;

  const Card = ({ o }) => html`<li><button class=${"story-card" + (o.ring.unseen ? " unseen" : "")} onClick=${() => openStories(order, order.indexOf(o.u.id))}>
      <${Avatar} user=${o.u} size=${64} ring=${o.ring}/>
      <span class="story-name">${o.u.name.split(" ")[0]}<span class="sr-only">, ${o.ring.unseen ? "new story" : "story, seen"}, ${o.items.length} ${o.items.length === 1 ? "post" : "posts"},</span></span>
      <span class="story-meta">${ago(o.items.at(-1).createdAt)} · ${left(o.ring.expiresAt)}</span>
    </button></li>`;

  return html`<section class="screen" aria-labelledby="stories-title">
    <${TopBar} title="Stories" id="stories-title"/>
    <div class="screen-body">
      <div class="my-story">
        <${Avatar} user=${s.me} size=${64} ring=${myRing} onClick=${mine.length ? () => openStories([s.me.id]) : () => go("#/camera")} label=${mine.length ? "View your story" : "Add to your story"}/>
        <div class="row-main"><b>My story</b><small>${mine.length ? `${mine.length} ${mine.length === 1 ? "post" : "posts"} · ${left(myRing.expiresAt)} · only on this device (demo)` : "Share a moment. It disappears after 24 hours."}</small></div>
        <button class="btn primary sm" onClick=${() => go("#/camera")}><${Icon} name="camera" size=${18}/>Add</button>
      </div>
      ${!others.length && html`<${Empty} icon="stories" title="No stories right now" text="When friends post, their stories show up here for 24 hours.">
        <button class="btn ghost" onClick=${() => go("#/friends/add")}>Add friends</button><//>`}
      ${fresh.length > 0 && html`<h2 class="section-title">New</h2><ul class="story-grid">${fresh.map((o) => html`<${Card} o=${o}/>`)}</ul>`}
      ${seen.length > 0 && html`<h2 class="section-title">Seen</h2><ul class="story-grid">${seen.map((o) => html`<${Card} o=${o}/>`)}</ul>`}
      <p class="fine center">Rings show how long a story has left. They empty as the 24 hours run out.</p>
    </div>
  </section>`;
}

const PHOTO_MS = 5000;

export function StoryViewer() {
  const open = storySignal.use();
  return open ? html`<${Viewer} ...${open}/>` : null;
}

function Viewer({ userIds, index: startIndex }) {
  const s = useStore();
  const map = storiesByUser(s);
  const ids = userIds.filter((id) => map.has(id));
  const [ui, setUi] = useState(() => ({ user: Math.max(0, Math.min(startIndex, ids.length - 1)), item: -1 }));
  const [paused, setPaused] = useState(false);
  const [ready, setReady] = useState(false);
  const [muted, setMuted] = useState(true);
  const [reply, setReply] = useState("");
  const videoRef = useRef(), holdRef = useRef(), touchRef = useRef();
  const close = () => storySignal.set(null);
  const trap = useFocusTrap(close);

  const uid = ids[ui.user];
  const items = uid ? map.get(uid) : [];
  // Start each person's story at their first unseen post.
  const itemIndex = ui.item >= 0 ? ui.item : Math.max(0, items.findIndex((i) => !s.seen[i.id]));
  const item = items[itemIndex];
  const owner = uid && userById(s, uid);

  useEffect(() => { if (item) { setReady(false); if (!s.seen[item.id]) store.markSeen(item.id); } }, [item?.id]);
  useEffect(() => {
    const v = videoRef.current;
    if (v) { paused ? v.pause() : v.play().catch(() => {}); }
  }, [paused, ready]);
  if (!item) { setTimeout(close); return null; }

  const nextItem = () => {
    if (itemIndex < items.length - 1) setUi({ user: ui.user, item: itemIndex + 1 });
    else if (ui.user < ids.length - 1) setUi({ user: ui.user + 1, item: -1 });
    else close();
  };
  const prevItem = () => {
    if (itemIndex > 0) setUi({ user: ui.user, item: itemIndex - 1 });
    else if (ui.user > 0) setUi({ user: ui.user - 1, item: map.get(ids[ui.user - 1]).length - 1 });
  };

  // Photos and text run 5s; videos run their own length.
  const isVideo = item.kind === "video" && !item.art;

  const onKey = (e) => {
    if (e.target.tagName === "INPUT") return;
    if (e.key === "ArrowRight") { e.preventDefault(); nextItem(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); prevItem(); }
    else if (e.key === " ") { e.preventDefault(); setPaused((p) => !p); }
  };
  const onDown = () => { holdRef.current = setTimeout(() => { holdRef.current = "held"; setPaused(true); }, 220); };
  const onUp = (e, dir) => {
    if (holdRef.current === "held") { setPaused(false); holdRef.current = null; return; }
    clearTimeout(holdRef.current); holdRef.current = null;
    dir > 0 ? nextItem() : prevItem();
  };

  const isMine = uid === s.me.id;
  const sendReply = (e) => {
    e.preventDefault();
    const t = reply.trim();
    if (!t) return;
    store.sendText(uid, `Replied to your story: ${t}`);
    setReply("");
    toast("Saved in your chat. Demo mode: it wasn't sent.");
  };

  return html`<div class="viewer story-viewer" ref=${trap} role="dialog" aria-modal="true" aria-label=${`${owner.name}'s story`} tabindex="-1" onKeyDown=${onKey}
      onTouchStart=${(e) => { touchRef.current = e.touches[0].clientY; }}
      onTouchEnd=${(e) => { if (e.changedTouches[0].clientY - touchRef.current > 90) close(); }}>
    <div class="viewer-frame">
      <${MediaView} key=${item.id} item=${item} videoRef=${videoRef} muted=${muted} paused=${paused} onReady=${() => setReady(true)} onEnded=${nextItem}/>
      <div class="bars" aria-hidden="true">${items.map((it, i) => html`<span class="bar"><i class=${i < itemIndex ? "done" : i === itemIndex && ready ? "run" : ""}
        style=${i === itemIndex ? `animation-duration:${isVideo ? (videoRef.current?.duration || 10) * 1000 : PHOTO_MS}ms;animation-play-state:${paused ? "paused" : "running"}` : ""}
        onAnimationEnd=${i === itemIndex && !isVideo ? nextItem : undefined}/></span>`)}</div>
      <header class="viewer-top">
        <${Avatar} user=${owner} size=${36}/>
        <span><b>${isMine ? "My story" : owner.name}</b><small>${ago(item.createdAt)} · ${left(item.createdAt + STORY_TTL)}${item.sample ? " · sample" : ""}</small></span>
        <span class="cam-spacer"/>
        <button class="cam-btn" onClick=${() => setPaused(!paused)} aria-label=${paused ? "Play" : "Pause"}><${Icon} name=${paused ? "play" : "pause"}/></button>
        ${isVideo && html`<button class="cam-btn" onClick=${() => setMuted(!muted)} aria-label=${muted ? "Turn sound on" : "Mute"}><${Icon} name=${muted ? "mute" : "sound"}/></button>`}
        ${isMine && html`<button class="cam-btn" aria-label="Delete this post" onClick=${async () => {
          setPaused(true);
          if (await confirmAction({ title: "Delete this post?", text: "It's removed from your story.", confirm: "Delete", danger: true })) { store.deleteStoryItem(item.id); setUi({ user: ui.user, item: Math.max(0, itemIndex - 1) }); }
          setPaused(false);
        }}><${Icon} name="trash"/></button>`}
        <button class="cam-btn" onClick=${close} aria-label="Close"><${Icon} name="x"/></button>
      </header>
      <button class="tap-zone prev" aria-label="Previous" onPointerDown=${onDown} onPointerUp=${(e) => onUp(e, -1)} onContextMenu=${(e) => e.preventDefault()}/>
      <button class="tap-zone next" aria-label="Next" onPointerDown=${onDown} onPointerUp=${(e) => onUp(e, 1)} onContextMenu=${(e) => e.preventDefault()}/>
      ${isMine ? html`<p class="viewer-hint"><${DemoTag}/> Only on this device. Nobody else can see it yet.</p>`
        : s.friends[uid] && html`<form class="story-reply" onSubmit=${sendReply}>
          <input value=${reply} placeholder=${`Reply to ${owner.name.split(" ")[0]}…`} aria-label=${`Reply to ${owner.name}`}
            onFocus=${() => setPaused(true)} onBlur=${() => setPaused(false)} onInput=${(e) => setReply(e.target.value)} maxLength="500"/>
          <button class="send-btn" disabled=${!reply.trim()} aria-label="Send reply"><${Icon} name="send" size=${20}/></button>
        </form>`}
    </div>
  </div>`;
}
