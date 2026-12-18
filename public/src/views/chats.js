// Chat list, a conversation, and the view-once snap viewer.
import { html, useState, useEffect, useRef, useMemo } from "../vendor/preact-htm.js";
import { store, useStore, friendList, storiesByUser, unreadCount, userById } from "../store.js";
import { go, back } from "../router.js";
import { ago, clock, dayLabel } from "../lib/time.js";
import { ringState, statusText, matches } from "../lib/rules.js";
import { putMedia } from "../lib/media.js";
import { Avatar, Empty, Sheet, signal, toast, DemoTag, useFocusTrap, confirmAction } from "../ui/kit.js";
import { MediaView } from "../ui/media.js";
import { Icon } from "../ui/icons.js";
import { openStories } from "./stories.js";
import { TopBar } from "../ui/topbar.js";

const KIND = { photo: "Snap", video: "Video", text: "Chat" };

/** Little coloured mark + words describing the latest message, like "● New Snap · 4m". */
export function lastLine(s, fid) {
  const msgs = s.convos[fid] || [];
  const m = msgs[msgs.length - 1];
  if (!m) return null;
  const mine = m.from === s.me.id, kind = m.kind === "text" ? "text" : m.kind;
  let label, filled;
  if (!mine) {
    const fresh = m.kind === "text" ? !m.viewedAt : !m.openedAt;
    filled = fresh;
    label = fresh ? `New ${KIND[m.kind]}` : m.kind === "text" ? "Received" : "Opened";
  } else {
    filled = m.status === "local" || m.status === "delivered";
    label = m.status === "local" ? "Not sent · demo" : m.status === "delivered" ? "Delivered" : m.status === "opened" ? "Opened" : "Seen";
  }
  return { kind, mine, filled, label, at: m.createdAt, bold: !mine && filled };
}
export const Mark = ({ kind, mine, filled }) =>
  html`<span class=${`mark k-${kind}${filled ? " filled" : ""}${mine ? " sent" : ""}`} aria-hidden="true"/>`;

export function Chats() {
  const s = useStore();
  const [picking, setPicking] = useState(false);
  const stories = storiesByUser(s);
  const rows = Object.keys(s.convos)
    .filter((id) => s.users[id] && !s.blocked[id] && s.convos[id].length)
    .map((id) => ({ u: s.users[id], line: lastLine(s, id), unread: unreadCount(s, id) }))
    .sort((a, b) => b.line.at - a.line.at);
  const idle = friendList(s).filter((u) => !rows.some((r) => r.u.id === u.id));

  return html`<section class="screen" aria-labelledby="chats-title">
    <${TopBar} title="Chats" id="chats-title">
      <button class="icon-btn" onClick=${() => setPicking(true)} aria-label="New chat"><${Icon} name="plus"/></button>
    <//>
    <div class="screen-body">
      ${rows.length === 0 && idle.length === 0 && html`<${Empty} icon="chat" title="No chats yet" text="Add friends, then snap or message them.">
        <button class="btn primary" onClick=${() => go("#/friends/add")}>Find friends</button><//>`}
      ${rows.length > 0 && html`<ul class="list chat-list">${rows.map(({ u, line, unread }) => {
        const ring = stories.has(u.id) ? ringState(stories.get(u.id), s.seen) : null;
        return html`<li class="row">
          <${Avatar} user=${u} size=${52} ring=${ring} onClick=${ring ? () => openStories([u.id]) : () => go(`#/u/${u.id}`)} label=${ring ? `View ${u.name}'s story` : `${u.name}'s profile`}/>
          <button class="row-main row-link" onClick=${() => go(`#/chat/${u.id}`)}>
            <b class=${line.bold ? "" : "regular"}>${u.name}</b>
            <small class=${line.bold ? `strong k-${line.kind}` : ""}><${Mark} ...${line}/>${line.label} · ${ago(line.at)}</small>
          </button>
          ${unread > 0 && html`<span class="badge" aria-label=${`${unread} unread`}>${unread}</span>`}
          <button class="icon-btn" aria-label=${`Snap ${u.name}`} onClick=${() => go(`#/camera?to=${u.id}`)}><${Icon} name="camera" size=${22}/></button>
        </li>`;
      })}</ul>`}
      ${idle.length > 0 && html`<h2 class="section-title">Start a chat</h2>
        <div class="chip-row">${idle.map((u) => html`<button class="person-chip" onClick=${() => go(`#/chat/${u.id}`)}><${Avatar} user=${u} size=${36}/><span>${u.name.split(" ")[0]}</span></button>`)}</div>`}
    </div>
    ${picking && html`<${Sheet} title="New chat" onClose=${() => setPicking(false)}><${FriendPicker} onPick=${(id) => { setPicking(false); go(`#/chat/${id}`); }}/><//>`}
  </section>`;
}

export function FriendPicker({ onPick }) {
  const s = useStore();
  const [q, setQ] = useState("");
  const list = friendList(s).filter((u) => matches(u, q));
  return html`<label class="search-field"><${Icon} name="search" size=${18}/><input autofocus placeholder="Search friends" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Search friends"/></label>
    <ul class="pick-list">${list.map((u) => html`<li><button class="pick" onClick=${() => onPick(u.id)}><${Avatar} user=${u} size=${44}/><span class="row-main"><b>${u.name}</b><small>@${u.username}</small></span></button></li>`)}
    ${!list.length && html`<li class="pick-empty">${friendList(s).length ? "No friends match that." : "You don't have friends here yet."}</li>`}</ul>`;
}

// ---- A conversation ----
export function Chat({ id }) {
  const s = useStore();
  const u = s.users[id];
  const logRef = useRef(), fileRef = useRef(), inputRef = useRef();
  const [text, setText] = useState("");
  const [menu, setMenu] = useState(null); // message id with its actions open
  const msgs = s.convos[id] || [];

  useEffect(() => { if (u) store.viewChat(id); return () => store.leaveChat(id); }, [id]);
  useEffect(() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; }, [msgs.length, id]);

  if (!u) return html`<section class="screen"><${TopBar} title="Chat" back/><div class="screen-body"><${Empty} icon="alert" title="Chat not found" text="This person isn't in your friends anymore.">
    <button class="btn primary" onClick=${() => go("#/chats")}>Back to chats</button><//></div></section>`;

  const canChat = !!s.friends[id] && !s.blocked[id];
  const ring = storiesByUser(s).has(id) ? ringState(storiesByUser(s).get(id), s.seen) : null;
  const lastMine = [...msgs].reverse().find((m) => m.from === s.me.id);

  const send = (e) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t || !canChat) return;
    store.sendText(id, t.slice(0, 2000));
    setText("");
    inputRef.current?.focus();
  };
  async function pickFile(e) {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    if (!/^(image|video)\//.test(f.type)) { toast("That file isn't a photo or video.", "error"); return; }
    if (f.size > 50 * 1024 * 1024) { toast("That file is over 50 MB.", "error"); return; }
    try {
      const mediaId = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
      await putMedia(mediaId, f);
      store.sendMedia({ to: [id], kind: f.type.startsWith("video/") ? "video" : "photo", mediaId, seconds: s.settings.snapSeconds });
      toast("Saved on this device. Demo mode: it wasn't sent.");
    } catch { toast("Couldn't save that file. Your browser's storage may be full.", "error"); }
  }

  // Group into days, and runs of messages from the same person within 5 minutes.
  const groups = useMemo(() => {
    const out = [];
    let day = null, run = null;
    for (const m of msgs) {
      const d = dayLabel(m.createdAt);
      if (d !== day) { out.push({ day: d }); day = d; run = null; }
      if (!run || run.from !== m.from || m.createdAt - run.last > 5 * 60e3) { run = { from: m.from, items: [], last: 0 }; out.push(run); }
      run.items.push(m); run.last = m.createdAt;
    }
    return out;
  }, [msgs]);

  return html`<section class="screen chat" aria-label=${`Chat with ${u.name}`}>
    <header class="topbar chat-top">
      <button class="icon-btn" onClick=${() => back("#/chats")} aria-label="Back"><${Icon} name="back"/></button>
      <${Avatar} user=${u} size=${38} ring=${ring} onClick=${() => (ring ? openStories([id]) : go(`#/u/${id}`))} label=${ring ? `View ${u.name}'s story` : `${u.name}'s profile`}/>
      <h1 class="sr-only">Chat with ${u.name}</h1>
      <button class="chat-who" onClick=${() => go(`#/u/${id}`)}><b>${u.name}</b><small>${u.sample ? "Sample account · won't reply" : "@" + u.username}</small></button>
      ${canChat && html`<button class="icon-btn" onClick=${() => go(`#/camera?to=${id}`)} aria-label=${`Snap ${u.name}`}><${Icon} name="camera"/></button>`}
    </header>
    <div class="chat-log" ref=${logRef} role="log" aria-label="Messages" aria-live="polite">
      ${msgs.some((m) => m.sample) && html`<p class="log-note"><${DemoTag}>Sample<//> Sample conversation. The delivered and seen labels in it are made up for the demo.</p>`}
      ${!msgs.length && html`<${Empty} icon="chat" title=${`Say hi to ${u.name.split(" ")[0]}`} text="Send a chat, or tap the camera to send a snap."/>`}
      ${groups.map((g) => g.day ? html`<p class="day-sep"><span>${g.day}</span></p>` : html`
        <div class=${"run " + (g.from === s.me.id ? "mine" : "theirs")}>
          ${g.items.map((m) => html`<${Message} m=${m} fid=${id} mine=${g.from === s.me.id} open=${menu === m.id} setOpen=${(v) => setMenu(v ? m.id : null)}/>`)}
          <span class="run-time">${clock(g.last)}</span>
          ${lastMine && g.items.includes(lastMine) && html`<span class=${"receipt" + (lastMine.status === "local" ? " local" : "")}>
            ${lastMine.status === "local" ? html`<${Icon} name="lock" size=${14}/>` : html`<${Icon} name=${lastMine.status === "delivered" ? "check" : "checks"} size=${14}/>`}
            ${statusText(lastMine)}${lastMine.sample ? " · sample" : ""}</span>`}
        </div>`)}
    </div>
    ${canChat ? html`<form class="composer" onSubmit=${send}>
      <button type="button" class="icon-btn" onClick=${() => go(`#/camera?to=${id}`)} aria-label="Camera"><${Icon} name="camera"/></button>
      <textarea ref=${inputRef} class="composer-input" rows="1" placeholder="Send a chat" aria-label=${`Message ${u.name}`} value=${text} maxLength="2000"
        onInput=${(e) => { setText(e.target.value); e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 140) + "px"; }}
        onKeyDown=${(e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) send(e); }}/>
      <button type="button" class="icon-btn" onClick=${() => fileRef.current.click()} aria-label="Send a photo or video from your device"><${Icon} name="image"/></button>
      <button type="submit" class="send-btn" disabled=${!text.trim()} aria-label="Send"><${Icon} name="send" size=${20}/></button>
      <input ref=${fileRef} type="file" accept="image/*,video/*" hidden onChange=${pickFile}/>
    </form>` : html`<div class="composer locked">
      <${Icon} name="lock" size=${18}/><span>${s.blocked[id] ? `You blocked ${u.name}.` : `You can chat once you and ${u.name.split(" ")[0]} are friends.`}</span>
      <button class="btn sm ghost" onClick=${() => go(`#/u/${id}`)}>View profile</button></div>`}
  </section>`;
}

function Message({ m, fid, mine, open, setOpen }) {
  const s = store.get();
  const label = `${mine ? "You" : s.users[fid]?.name}, ${clock(m.createdAt)}`;
  const actions = html`<div class="msg-actions" role="menu">
    ${m.kind === "text" && html`<button role="menuitem" onClick=${() => { navigator.clipboard?.writeText(m.text).then(() => toast("Copied"), () => toast("Couldn't copy", "error")); setOpen(false); }}><${Icon} name="copy" size=${18}/>Copy</button>`}
    ${(m.kind === "text" || mine) && html`<button role="menuitem" onClick=${() => { store.toggleSave(fid, m.id); setOpen(false); }}><${Icon} name="bookmark" size=${18}/>${m.saved ? "Unsave" : "Save in chat"}</button>`}
    <button role="menuitem" class="danger" onClick=${async () => { setOpen(false); if (await confirmAction({ title: "Delete for you?", text: "It's removed from this device.", confirm: "Delete", danger: true })) store.deleteMessage(fid, m.id); }}><${Icon} name="trash" size=${18}/>Delete</button>
  </div>`;
  const menuBtn = html`<button class="msg-more" aria-label="Message options" aria-expanded=${String(open)} onClick=${() => setOpen(!open)}><${Icon} name="more" size=${18}/></button>`;

  if (m.kind === "text") {
    return html`<div class=${"msg" + (m.saved ? " saved" : "")} onContextMenu=${(e) => { e.preventDefault(); setOpen(true); }}>
      <p class="bubble" aria-label=${`${label}: ${m.text}`}>${m.text}${m.saved && html`<${Icon} name="bookmark" size=${14} class="saved-icon"/>`}</p>
      ${menuBtn}${open && actions}
    </div>`;
  }
  // Photo/video snap
  const unopened = !mine && !m.openedAt;
  const viewable = unopened || (mine && (m.mediaId || m.art));
  const kindWord = m.kind === "video" ? "video" : "photo";
  const text = !mine ? (unopened ? `Tap to view ${kindWord}` : `Opened ${kindWord}`) : m.status === "local" ? `Your ${kindWord} · not sent` : `${m.status === "opened" ? "Opened" : "Sent"} ${kindWord}`;
  return html`<div class=${"msg" + (m.saved ? " saved" : "")}>
    <button class=${`snap-tile k-${m.kind}${unopened ? " fresh" : ""}`} disabled=${!viewable} onClick=${() => viewable && snapSignal.set({ fid, mid: m.id })}
      aria-label=${`${label}: ${text}`}>
      <${Mark} kind=${m.kind} mine=${mine} filled=${unopened || (mine && m.status !== "opened")}/>
      <span>${text}</span>${m.kind === "video" ? html`<${Icon} name="video" size=${18}/>` : html`<${Icon} name="image" size=${18}/>`}
    </button>
    ${menuBtn}${open && actions}
  </div>`;
}

// ---- View-once snap viewer ----
export const snapSignal = signal(null);
export function SnapViewer() {
  const open = snapSignal.use();
  if (!open) return null;
  return html`<${SnapView} key=${open.mid} ...${open}/>`;
}
function SnapView({ fid, mid }) {
  const s = useStore();
  const m = s.convos[fid]?.find((x) => x.id === mid);
  const mine = m?.from === s.me.id;
  const [ready, setReady] = useState(false);
  const [muted, setMuted] = useState(true);
  const close = () => { snapSignal.set(null); if (m && !mine && !m.openedAt) store.openSnap(fid, mid); };
  const ref = useFocusTrap(close);
  const secs = m?.kind === "photo" ? m.seconds ?? 5 : 0;
  useEffect(() => { if (!ready || !secs) return; const t = setTimeout(close, secs * 1000); return () => clearTimeout(t); }, [ready]);
  if (!m) { snapSignal.set(null); return null; }
  const from = userById(s, m.from);
  return html`<div class="viewer" ref=${ref} role="dialog" aria-modal="true" aria-label=${`${m.kind === "video" ? "Video" : "Photo"} from ${from.name}`} tabindex="-1"
      onClick=${(e) => !e.target.closest("button") && close()} onKeyDown=${(e) => e.key === " " && (e.preventDefault(), close())}>
    <div class="viewer-frame">
      <${MediaView} item=${m} muted=${muted} onEnded=${close} onReady=${() => setReady(true)}/>
      ${secs > 0 && ready && html`<div class="snap-timer" style=${`--d:${secs}s`} aria-hidden="true"><i/></div>`}
      <header class="viewer-top">
        <${Avatar} user=${from} size=${36}/><span><b>${mine ? "You" : from.name}</b><small>${ago(m.createdAt)}${m.sample ? " · sample" : ""}${mine && m.status === "local" ? " · not sent (demo)" : ""}</small></span>
        <span class="cam-spacer"/>
        ${m.kind === "video" && html`<button class="cam-btn" onClick=${() => setMuted(!muted)} aria-label=${muted ? "Turn sound on" : "Mute"}><${Icon} name=${muted ? "mute" : "sound"}/></button>`}
        <button class="cam-btn" onClick=${close} aria-label="Close"><${Icon} name="x"/></button>
      </header>
      ${!mine && html`<p class="viewer-hint">View once · tap to close</p>`}
    </div>
  </div>`;
}
