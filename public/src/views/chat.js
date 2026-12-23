// A conversation, Discord-style: messages grouped by author, replies, edits, reactions, attachments,
// typing indicator, and a members panel for group chats.
import { html, useState, useEffect, useLayoutEffect, useRef } from "../vendor/preact-htm.js";
import {
  S, useStore, topics, openChat, closeChat, loadMessages, send, retrySend, discard, editMessage, deleteMessage,
  toggleReaction, reactionsFor, sendTyping, typingIn, dmOther, chats, friends, isOnline, seenLast, previewFor, canPost, statusOf, leafVideo, manages, roleOf } from "../store.js";
import { go } from "../router.js";
import { Avatar, Tint, Empty, Menu, Sheet, toast, confirmAction, useFocusTrap } from "../ui/kit.js";
import { Icon } from "../ui/icons.js";
import { ConvoIcon } from "./sidebar.js";
import { openProfile, openPicker, openForward } from "./people.js";
import { Mood } from "./status.js";
import { previewsOn, unencrypted, encryptionReady } from "../secure.js";
import { CallButtons, CallBanner, CallStage, callExpanded } from "./call.js";
import { openTopic, RoleTag, roleStyle } from "./topics.js";
import { SongCard, MusicBanner, WatchButton } from "./music.js";
import { songOver, playing } from "../music.js";
import { songOf } from "../lib/song.js";
import { videoOf } from "../lib/video.js";
import { LEAF } from "../leaf.js";
import { convoTitle, displayName, groupMessages, linkify, richText, namesIn, mentions, atWord, suggest, mediaURL, mediaName, bannerURL, fitBox, typingText, stamp, CLOUD } from "../lib/format.js";
import { clock, dayLabel } from "../lib/time.js";

const QUICK = ["👍", "❤️", "😂", "😮", "😢", "🔥"];
const MORE = ["🎉", "👀", "💯", "🙏", "👏", "😍", "🤔", "😭", "💀", "✨", "🥳", "😎", "🤝", "💚", "🍀", "✅"];
const MAX_FILES = 10, MAX_IMAGE = 10 * 1024 ** 2, MAX_VIDEO = 100 * 1024 ** 2;
const run = async (fn) => { try { await fn(); } catch (e) { toast(e.message, "error"); } };

export function ChatPage({ cid }) {
  const s = useStore();
  const c = s.convos[cid];
  const [reply, setReply] = useState(null); // message being replied to
  const [editing, setEditing] = useState(null); // id of your message being edited
  const [members, setMembers] = useState(() => { try { return localStorage.getItem("4dm:members") !== "0"; } catch { return true; } });
  const [membersSheet, setMembersSheet] = useState(false);
  const expanded = callExpanded.use();
  useEffect(() => { if (c) openChat(cid); return () => closeChat(cid); }, [cid, !!c]);
  useEffect(() => { setReply(null); setEditing(null); }, [cid]);

  const other = c ? dmOther(c) : null;
  const blocked = other && s.blocked[other];
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    let active = true;
    setClosed(false);
    if (other && !blocked) canPost(cid).then((ok) => { if (active) setClosed(!ok); }, () => {});
    return () => { active = false; };
  }, [cid, other, blocked, s.rel[other]?.state]);
  if (!c) return html`<section class="page"><${Empty} title="Chat not found" text="It may have been deleted, or you're no longer in it.">
    <button class="btn btn-sun" onClick=${() => go("#/")}>Back to chats</button><//></section>`;

  // Groups and topic chats both show members; a topic chat's people and settings belong to its topic.
  const title = convoTitle(c, s.users, s.user.id), group = c.kind !== "dm", topic = c.topic_id && s.topics[c.topic_id];
  const invite = () => (topic ? openTopic({ mode: "invite", tid: topic.id }) : openPicker({ mode: "add", cid }));

  const toggleMembers = () => {
    if (matchMedia("(max-width: 1279px)").matches) return setMembersSheet(true);
    setMembers(!members);
    try { localStorage.setItem("4dm:members", members ? "0" : "1"); } catch {}
  };
  const inCall = s.call?.cid === cid && expanded;
  const banner = other && !blocked && s.extras[other]?.banner_path;
  return html`<section class=${"chat" + (group && members ? " with-members" : "") + (inCall ? " call-open" : "")} aria-label=${title}>
    ${banner ? html`<div class="chat-banner" aria-hidden="true"><img src=${bannerURL(banner)} alt=""/></div>` : html`<${Tint} user=${other ? s.users[other] : { id: cid }}/>`}
    <header class="page-head chat-head">
      <button class="icon-btn phone-only" onClick=${() => go(topic ? "#/t/" + topic.id : "#/")} aria-label=${topic ? `Back to ${topic.name}` : "Back to chats"}><${Icon} name="back"/></button>
      <button class="chat-title" onClick=${() => (group ? toggleMembers() : openProfile(other))} title=${group ? "Show members" : "View profile"}>
        <${ConvoIcon} c=${c} size=${36}/><span class="chat-title-text"><h1>${title}</h1>
          <small>${other ? (blocked ? "Blocked" : statusOf(other) ? html`<${Mood} id=${other}/>` : "@" + (s.users[other]?.username || "")) : `${c.members.length} ${c.members.length === 1 ? "person" : "people"}`}</small></span>
      </button>
      <span class="head-end">
        <a class=${"seal-chip" + (encryptionReady() ? "" : " off")} href="#/safety" title=${encryptionReady() ? "End-to-end encrypted. See how it works" : "Encryption isn't set up on this device"}>
          <${Icon} name="lock" size=${15}/><span>${encryptionReady() ? "Encrypted" : "Not encrypted here"}</span></a>
        <${CallButtons} c=${c}/>
        ${group && html`<button class="icon-btn desktop-only" onClick=${invite} aria-label=${topic ? `Invite people to ${topic.name}` : "Add friends to this group"} title=${topic ? "Invite people" : "Add friends"}><${Icon} name="userPlus" size=${20}/></button>
          <button class=${"icon-btn desktop-only" + (members ? " on" : "")} onClick=${toggleMembers} aria-label="Members" aria-pressed=${String(members)} title="Members"><${Icon} name="friends" size=${20}/></button>`}
        ${topic ? html`<${ChatMenu} c=${c} t=${topic}/>` : group ? html`<${GroupMenu} c=${c}/>` : html`<button class="icon-btn desktop-only" onClick=${() => openProfile(other)} aria-label="Profile" title="Profile"><${Icon} name="user" size=${20}/></button>`}
      </span>
    </header>
    <${MusicBanner} c=${c}/>
    <${CallStage} c=${c}/>
    <div class="chat-body">
      <div class="chat-col">
        <${CallBanner} c=${c}/>
        <${MessageList} c=${c} title=${title} onReply=${setReply} editing=${editing} setEditing=${setEditing}/>
        ${blocked ? html`<div class="composer-blocked">You blocked ${displayName(s.users[other])}. <button class="link" onClick=${() => run(() => friends.unblock(other))}>Unblock</button> to message them.</div>`
          : closed ? html`<div class="composer-blocked">You can't message ${displayName(s.users[other])} right now.${s.rel[other]?.state !== "friend" ? " They only take messages from friends." : ""}</div>`
          : html`<${Composer} c=${c} title=${title} reply=${reply} setReply=${setReply} setEditing=${setEditing}/>`}
      </div>
      ${group && members && html`<aside class="members-panel desktop-only" aria-label="Members"><${Members} c=${c}/></aside>`}
    </div>
    ${membersSheet && html`<${Sheet} title="Members" onClose=${() => setMembersSheet(false)}><${Members} c=${c}/><//>`}
  </section>`;
}

function GroupMenu({ c }) {
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const rename = () => { setOpen(false); setRenaming(true); };
  const leave = async () => {
    setOpen(false);
    if (await confirmAction({ title: "Leave this group?", text: "You won't get its messages unless someone adds you back.", confirm: "Leave group", danger: true })) {
      run(async () => { await chats.leave(c.id); go("#/"); });
    }
  };
  return html`<${Menu} open=${open} setOpen=${setOpen} label="Group options">
    <button role="menuitem" onClick=${rename}><${Icon} name="edit" size=${18}/>Rename group</button>
    <button role="menuitem" class="danger" onClick=${leave}><${Icon} name="logout" size=${18}/>Leave group</button>
  <//>
  ${renaming && html`<${RenameSheet} c=${c} onClose=${() => setRenaming(false)}/>`}`;
}

function ChatMenu({ c, t }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const pick = (fn) => () => { setOpen(false); fn(); };
  const del = async () => {
    if (await confirmAction({ title: `Delete ${convoTitle(c)}?`, text: "Every message in it is deleted for everyone. This can't be undone.", confirm: "Delete chat", danger: true })) {
      run(async () => { await topics.deleteChat(c.id); go("#/t/" + t.id); });
    }
  };
  return html`<${Menu} open=${open} setOpen=${setOpen} label="Chat options">
    <button role="menuitem" onClick=${pick(() => openTopic({ mode: "invite", tid: t.id }))}><${Icon} name="userPlus" size=${18}/>Invite people</button>
    ${manages(t) && html`<button role="menuitem" onClick=${pick(() => openTopic({ mode: "rename", tid: t.id, cid: c.id }))}><${Icon} name="edit" size=${18}/>Rename chat</button>
      <button role="menuitem" class="danger" onClick=${pick(del)}><${Icon} name="trash" size=${18}/>Delete chat</button>`}
    <button role="menuitem" onClick=${pick(() => openTopic({ mode: "menu", tid: t.id }))}><${Icon} name="settings" size=${18}/>Topic options</button>
  <//>`;
}

function RenameSheet({ c, onClose }) {
  const [name, setName] = useState(c.name || "");
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await chats.rename(c.id, name.trim()); onClose(); } catch (err) { toast(err.message, "error"); setBusy(false); }
  };
  return html`<${Sheet} title="Rename group" onClose=${onClose} small>
    <form class="form" onSubmit=${save}>
      <div class="field"><label for="gname">Group name</label>
        <input id="gname" class="input" value=${name} maxLength="60" onInput=${(e) => setName(e.target.value)} autofocus aria-describedby="gname-msg"/>
        <p class="field-msg" id="gname-msg">Leave it empty to name the group after its members.</p></div>
      <button class=${"btn btn-sun btn-block" + (busy ? " busy" : "")} disabled=${busy}>Save</button>
    </form>
  <//>`;
}

function Members({ c }) {
  const s = useStore();
  const topic = c.topic_id && s.topics[c.topic_id];
  const ownerId = topic ? topic.owner_id : c.owner_id, owner = ownerId === s.user.id;
  const canKick = (u) => u.id !== s.user.id && (owner || (topic && manages(topic) && !manages(topic, u.id)));
  const kick = async (u) => {
    if (await confirmAction({ title: `Remove ${displayName(u)}?`, confirm: "Remove", danger: true,
      text: topic ? `They'll leave ${topic.name} and all its chats.` : "They'll leave this group chat." })) {
      run(() => (topic ? topics.kick(topic.id, u.id) : chats.kick(c.id, u.id)));
    }
  };
  const list = c.members.map((id) => s.users[id] || { id, username: "…" });
  return html`<h2 class="list-head">Members <span class="count">${list.length}</span></h2>
    <ul class="people members">${list.map((u) => html`<li class="person" key=${u.id}>
      <button class="person-main" onClick=${() => openProfile(u.id)} title="View profile">
        <${Avatar} user=${u} size=${32} online=${isOnline(u.id)}/><span><b>${displayName(u)}${u.id === s.user.id ? " (you)" : ""} <${Mood} id=${u.id}/></b><small>${isOnline(u.id) ? "Online" : "@" + u.username}</small></span>
        ${topic && html`<${RoleTag} role=${roleOf(topic.id, u.id)}/>`}
        ${u.id === ownerId && html`<span class="crown" title=${topic ? "Topic owner" : "Group owner"}><${Icon} name="crown" size=${16} label=${topic ? "Topic owner" : "Group owner"}/></span>`}
      </button>
      ${canKick(u) && html`<button class="round danger" aria-label=${`Remove ${displayName(u)} from the ${topic ? "topic" : "group"}`} title=${topic ? "Remove from topic" : "Remove from group"}
        onClick=${() => kick(u)}><${Icon} name="userMinus" size=${16}/></button>`}
    </li>`)}</ul>
    <button class="btn btn-ghost btn-block" onClick=${() => (topic ? openTopic({ mode: "invite", tid: topic.id }) : openPicker({ mode: "add", cid: c.id }))}><${Icon} name="userPlus" size=${18}/>${topic ? "Invite people" : "Add friends"}</button>`;
}

// ---------- Messages ----------
function MessageList({ c, title, onReply, editing, setEditing }) {
  const s = useStore();
  const box = s.msgs[c.id];
  playing.use();
  const list = (box?.list || []).filter((m) => !songOver(m));
  const scroller = useRef(), top = useRef(), anchor = useRef(null), stick = useRef(true);
  const [unseenBelow, setUnseenBelow] = useState(false);
  const rows = groupMessages(list);
  const lastId = list.at(-1)?.id;
  const seenId = seenLast(c);
  // Where you'd stopped reading when you opened the chat: a "New" line goes above the first message after that.
  const [readTo, setReadTo] = useState(() => (c.unread > 0 ? S.reads[c.id]?.[s.user.id] || null : null));
  const newId = readTo && list.find((m) => m.created_at > readTo && m.author_id !== s.user.id && m.kind === "text" && !m.pending)?.id;

  // It goes away once you've had the newest message on screen for a few seconds.
  useEffect(() => {
    if (!newId) return;
    let seen = 0;
    const t = setInterval(() => { if (stick.current && !document.hidden && ++seen >= 4) setReadTo(null); }, 1000);
    return () => clearInterval(t);
  }, [newId]);

  // Keep the view pinned to the newest message unless you've scrolled up; keep your place when older ones load above.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (anchor.current) { el.scrollTop = el.scrollHeight - anchor.current; anchor.current = null; return; }
    const mine = list.at(-1)?.author_id === s.user.id && list.at(-1)?.pending;
    if (stick.current || mine) { el.scrollTop = el.scrollHeight; setUnseenBelow(false); }
    else if (lastId) setUnseenBelow(true);
  }, [list.length, lastId, typingIn(c.id).length, seenId]);

  // The newest message can also grow (a song's buttons appear once it's sent) or the space shrink (a call opens): stay at the bottom.
  useEffect(() => {
    const el = scroller.current, ro = new ResizeObserver(() => { if (stick.current) el.scrollTop = el.scrollHeight; });
    ro.observe(el);
    if (lastId) ro.observe(document.getElementById("m-" + lastId) || el);
    return () => ro.disconnect();
  }, [lastId]);

  useEffect(() => {
    if (!top.current) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && box?.more && !box.loading && list.length) {
        anchor.current = scroller.current.scrollHeight - scroller.current.scrollTop;
        loadMessages(c.id, true);
      }
    }, { root: scroller.current, rootMargin: "200px 0px 0px" });
    io.observe(top.current);
    return () => io.disconnect();
  }, [c.id, box?.more, box?.loading, list.length]);

  const onScroll = () => {
    const el = scroller.current;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (stick.current) setUnseenBelow(false);
  };
  const jump = (id) => {
    const el = document.getElementById("m-" + id);
    if (!el) return toast("That message is further back. Scroll up to load it.");
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1600);
  };
  const typers = typingIn(c.id).map((id) => displayName(s.users[id]));

  return html`<div class="messages-wrap">
    <div class="messages" ref=${scroller} onScroll=${onScroll} role="log" aria-label=${`Messages in ${title}`} aria-live="polite" aria-relevant="additions" tabindex="0">
      <div ref=${top} class="sentinel"/>
      ${box?.loading && (list.length ? html`<div class="loading-more">Loading earlier messages</div>`
        : html`<div class="skeleton" aria-busy="true" aria-label="Loading messages">${[70, 45, 85, 30, 60].map((w, i) => html`<div class="sk-row" key=${i}><i class="sk-av"/><span><i style=${`width:${Math.round(w * 0.4)}%`}/><i style=${`width:${w}%`}/></span></div>`)}</div>`)}
      ${box?.error && html`<div class="load-error" role="alert"><${Icon} name="alert" size=${18}/>${box.error}
        <button class="btn btn-ghost sm" onClick=${() => loadMessages(c.id, list.length > 0)}>Try again</button></div>`}
      ${box && !box.more && !box.loading && html`<${ChatStart} c=${c} title=${title}/>`}
      ${rows.map(({ m, head, day }, i) => html`
        ${day && html`<div class="day" role="separator"><span>${dayLabel(Date.parse(m.created_at))}</span></div>`}
        ${m.id === newId && html`<div class="new-line" role="separator" aria-label="New messages"><span>New</span></div>`}
        <${Message} key=${m.id} m=${m} head=${head} tail=${!rows[i + 1] || rows[i + 1].head || rows[i + 1].day || rows[i + 1].m.id === newId}
          c=${c} onReply=${onReply} editing=${editing === m.id} setEditing=${setEditing} jump=${jump} seen=${m.id === seenId}/>`)}
    </div>
    ${list.some((m) => m.locked === "waiting") && html`<p class="locked-note" role="note"><${Icon} name="lock" size=${14}/>
      Some messages are waiting for their key. They unlock by themselves as soon as a device that has it (yours or someone's in this chat) opens DMs.</p>`}
    ${unseenBelow && html`<button class="new-below" onClick=${() => { scroller.current.scrollTop = scroller.current.scrollHeight; setUnseenBelow(false); }}>New messages <${Icon} name="next" size=${14}/></button>`}
    <div class="typing" aria-live="polite">${typers.length > 0 && html`<span class="dots" aria-hidden="true"><i/><i/><i/></span>${typingText(typers)}`}</div>
  </div>`;
}

function ChatStart({ c, title }) {
  const s = useStore();
  const other = dmOther(c);
  return html`<div class="chat-start">
    <span class="start-icon"><${ConvoIcon} c=${c} size=${64}/></span>
    <h2>${title}</h2>
    <p>${c.kind === "channel" ? `This chat's messages in ${s.topics[c.topic_id]?.name || "the topic"} start here.`
      : c.kind === "group" ? "This group's messages start here."
      : `Your messages with ${displayName(s.users[other])} start here.`} They're end-to-end encrypted. <a class="link" href="#/safety">How that works</a></p>
  </div>`;
}

function Message({ m, head, tail, c, onReply, editing, setEditing, jump, seen }) {
  const s = useStore();
  const author = s.users[m.author_id] || { username: "deleted", display_name: "Deleted account" };
  const mine = m.author_id === s.user.id;
  const [palette, setPalette] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [sel, setSel] = useState(false); // touch screens: tap a message to show its actions
  const time = stamp(m.created_at);
  // The moment your message is sealed and delivered, the seal stamps onto it once.
  const [sealed, setSealed] = useState(false);
  const wasSending = useRef(false);
  useEffect(() => {
    if (m.pending === "sending") wasSending.current = true;
    else if (!m.pending && wasSending.current && m.ct) { wasSending.current = false; setSealed(true); const t = setTimeout(() => setSealed(false), 1400); return () => clearTimeout(t); }
  }, [m.pending]);

  if (m.kind === "system") {
    return html`<div class="msg system" id=${"m-" + m.id}>
      <span class="sys-icon"><${Icon} name=${/call|picked up/.test(m.body) ? "phone" : /left|removed/.test(m.body) ? "logout" : /renamed|name/.test(m.body) ? "edit" : "userPlus"} size=${16}/></span>
      <p><button class="name" onClick=${() => openProfile(m.author_id)}>${displayName(author)}</button> ${m.body} <time datetime=${m.created_at} title=${time}>${clock(Date.parse(m.created_at))}</time></p>
    </div>`;
  }
  if (s.blocked[m.author_id] && !reveal) {
    return html`<div class="msg blocked-msg" id=${"m-" + m.id}><${Icon} name="block" size=${16}/>Message from someone you blocked.
      <button class="link" onClick=${() => setReveal(true)}>Show</button></div>`;
  }
  const parent = m.reply_to && s.msgs[c.id]?.list.find((x) => x.id === m.reply_to);
  const reacts = m.pending ? [] : reactionsFor(m.id);
  const react = (emoji) => { setPalette(false); run(() => toggleReaction(m.id, emoji)); };
  const remove = async () => {
    if (await confirmAction({ title: "Delete message?", text: "It's removed for everyone in this chat.", confirm: "Delete", danger: true })) run(() => deleteMessage(c.id, m.id));
  };

  const group = c.kind !== "dm", role = c.topic_id && roleOf(c.topic_id, m.author_id);
  const text = m.body && !editing && !m.locked, song = !m.media_kind && !m.locked && songOf(m.body), video = !m.media_kind && !m.locked && videoOf(m.body);
  const ping = !mine && text && mentions(m.body, c, s.users, s.user.id);
  return html`<article class=${"msg " + (mine ? "mine" : "theirs") + (ping ? " ping" : "") + (head ? " head" : "") + (tail ? " tail" : "") + (m.fresh ? " fresh" : "") + (m.pending ? " pending " + m.pending : "")
      + (editing ? " editing" : "") + (sel ? " sel" : "") + (sealed ? " sealed" : "") + (group ? " in-group" : "")} id=${"m-" + m.id}
      aria-label=${`${displayName(author)}, ${time}`} onClick=${(e) => { if (!e.target.closest("button,a,video,audio,textarea,input")) setSel(!sel); }}>
    ${head && html`<p class="msg-meta">${!mine && group && html`<button class="name" style=${roleStyle(role)} title=${role?.name} onClick=${() => openProfile(m.author_id)}>${displayName(author)}</button>`}
      <time datetime=${m.created_at} title=${new Date(m.created_at).toLocaleString()}>${clock(Date.parse(m.created_at))}</time></p>`}
    ${m.reply_to && html`<button class="reply-ref" onClick=${() => parent ? jump(parent.id) : toast("That message is further back or was deleted.")}>
      <${Icon} name="reply" size=${14}/>${parent ? html`<b>${displayName(s.users[parent.author_id])}</b><span>${songOf(parent.body)?.title || (videoOf(parent.body) && "Shared a video") || parent.body || mediaName(parent.media_kind)}</span>`
        : html`<span class="muted">Original message isn't loaded</span>`}</button>`}
    <div class="msg-row">
      ${!mine && group && html`<div class="gutter">${tail && html`<${Avatar} user=${author} size=${28} onClick=${() => openProfile(m.author_id)} decorative/>`}</div>`}
      <div class="msg-main">
        ${m.media_kind && html`<${Attachment} m=${m}/>`}
        ${editing ? html`<${EditBox} m=${m} c=${c} done=${() => setEditing(null)}/>`
          : m.locked ? html`<p class="bubble body locked" title=${m.locked === "broken" ? "It may have been changed on the way." : "Its key arrives when a device that has it opens DMs."}>
            <${Icon} name="lock" size=${14}/>${m.locked === "broken" ? "Couldn't be decrypted" : "Waiting for its key"}</p>`
          : song ? html`<${SongCard} m=${m} song=${song}/>`
          : video ? html`<${VideoCard} id=${video} cid=${m.conversation_id}/>`
          : text && html`<p class="bubble body" title=${time}>${richText(m.body, namesIn(c, s.users)).map((p) => p.href ? html`<a href=${p.href} target="_blank" rel="noopener noreferrer nofollow">${p.text}</a>`
            : p.at === "everyone" ? html`<span class="at">${p.text}</span>`
            : p.at ? html`<a class=${"at" + (p.at === s.user.id ? " you" : "")} href=${"#/profile/" + p.at} title=${displayName(s.users[p.at])}>${p.text}</a>` : p.text)}${m.edited_at && html`<span class="edited" title=${stamp(m.edited_at)}> (edited)</span>`}${sealed && html`<span class="stamp" aria-hidden="true"><${Icon} name="seal" size=${22}/></span>`}</p>`}
        ${unencrypted(m) && html`<p class="not-enc" role="note"><${Icon} name="alert" size=${14}/>Not encrypted. 4leaf DMs doesn't send messages like this, so it may not be from ${displayName(author)}.</p>`}
        ${!m.media_kind && !m.pending && text && !song && !video && html`<${LinkPreview} body=${m.body}/>`}
        ${m.pending === "sending" && m.media_kind && html`<div class="upload-bar" role="progressbar" aria-label="Uploading" aria-valuenow=${Math.round((m.progress || 0) * 100)}><i style=${`width:${Math.round((m.progress || 0) * 100)}%`}/></div>`}
        ${m.pending === "failed" && html`<p class="send-failed" role="alert"><${Icon} name="alert" size=${16}/>Couldn't send${m.error ? `: ${m.error}` : "."}
          <button class="link" onClick=${() => retrySend(c.id, m.id)}>Retry</button> or <button class="link" onClick=${() => discard(c.id, m.id)}>delete</button></p>`}
        ${reacts.length > 0 && html`<div class="reactions">${reacts.map((r) => html`<button class=${"reaction" + (r.mine ? " mine" : "")} aria-pressed=${String(r.mine)}
            title=${r.users.map((id) => displayName(s.users[id])).join(", ")} aria-label=${`${r.emoji} ${r.count}, ${r.mine ? "remove your reaction" : "react"}`}
            onClick=${() => react(r.emoji)}><span>${r.emoji}</span>${r.count}</button>`)}
          <button class="reaction add" onClick=${() => setPalette(!palette)} aria-label="Add reaction"><${Icon} name="smile" size=${16}/></button></div>`}
        ${palette && html`<${Palette} onPick=${react} onClose=${() => setPalette(false)}/>`}
        ${seen && html`<p class="seen"><${Icon} name="check" size=${14}/>Seen</p>`}
        ${m.pending === "sending" && !m.media_kind && html`<p class="sealing"><${Icon} name="seal" size=${13}/>Sealing</p>`}
      </div>
      ${!m.pending && !editing && html`<div class="tools" role="toolbar" aria-label="Message actions">
        ${QUICK.slice(0, 3).map((e) => html`<button onClick=${() => react(e)} aria-label=${`React with ${e}`} title=${`React ${e}`}>${e}</button>`)}
        <button onClick=${() => setPalette(!palette)} aria-label="Add reaction" title="Add reaction"><${Icon} name="smile" size=${18}/></button>
        <button onClick=${() => { onReply(m); document.getElementById("composer")?.focus(); }} aria-label="Reply" title="Reply"><${Icon} name="reply" size=${18}/></button>
        ${!m.locked && !song?.played && html`<button onClick=${() => openForward(m)} aria-label="Forward" title="Forward"><${Icon} name="send" size=${18}/></button>`}
        ${mine && m.body && !song && !video && html`<button onClick=${() => setEditing(m.id)} aria-label="Edit" title="Edit"><${Icon} name="edit" size=${18}/></button>`}
        ${m.body && html`<button onClick=${() => navigator.clipboard?.writeText(m.body).then(() => toast("Copied"))} aria-label="Copy text" title="Copy text"><${Icon} name="copy" size=${18}/></button>`}
        ${mine && html`<button class="danger" onClick=${remove} aria-label="Delete" title="Delete"><${Icon} name="trash" size=${18}/></button>`}
      </div>`}
    </div>
  </article>`;
}

/** A video shared from 4leaf: its picture, whose it is and its caption. Tapping plays it on 4leaf. */
function VideoCard({ id, cid }) {
  const s = useStore();
  const [v, setV] = useState();
  useEffect(() => { let here = true; leafVideo(id).then((x) => here && setV(x), () => here && setV(null)); return () => { here = false; }; }, [id]);
  if (v === null) return html`<p class="bubble body locked">This video isn't available</p>`;
  // In a call it opens beside DMs, because leaving the page would hang up.
  return html`<div class="vid-box"><a class="vid" href=${LEAF + "/#/watch/" + id} target=${s.call ? "_blank" : undefined} aria-label=${v ? `Play ${displayName(s.users[v.user_id])}'s video${v.title ? ": " + v.title : ""}` : "Play the video"}>
    ${v && html`<img src=${`${CLOUD}/video/upload/so_0,w_480,c_limit,q_auto,f_auto/${v.storage_path.replace(/\.[^.]+$/, ".jpg")}`} alt="" loading="lazy"/>`}
    <span class="vid-play"><${Icon} name="play" size=${22} fill/></span>
    ${v && html`<span class="vid-text"><b>${displayName(s.users[v.user_id])}</b>${v.title && html`<span>${v.title}</span>`}</span>`}
  </a><${WatchButton} id=${id} v=${v} cid=${cid}/></div>`;
}

/** A card for the first link in a message: title, site, description and picture. */
function LinkPreview({ body }) {
  useStore();
  const [badPic, setBadPic] = useState(false);
  const href = previewsOn() && linkify(body).find((p) => p.href)?.href; // off unless you turn it on in Safety
  const p = href && previewFor(href);
  if (!p) return null;
  // The picture comes through Cloudinary so the site never sees who is reading.
  const pic = p.image && !badPic && `${CLOUD}/image/fetch/c_limit,w_480,h_480,f_auto,q_auto/${encodeURIComponent(p.image)}`;
  return html`<a class="preview" href=${href} target="_blank" rel="noopener noreferrer nofollow">
    <span class="preview-text"><small>${p.site}</small><b>${p.title}</b>${p.description && html`<span>${p.description}</span>`}</span>
    ${pic && html`<img src=${pic} alt="" loading="lazy" onError=${() => setBadPic(true)}/>`}
  </a>`;
}

function Palette({ onPick, onClose }) {
  const ref = useFocusTrap(onClose);
  useEffect(() => {
    const away = (e) => { if (!ref.current?.contains(e.target)) onClose(); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, []);
  return html`<div class="palette" ref=${ref} role="dialog" aria-label="Pick a reaction" tabindex="-1">
    ${[...QUICK, ...MORE].map((e) => html`<button onClick=${() => onPick(e)} aria-label=${e}>${e}</button>`)}
  </div>`;
}

function Attachment({ m }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  if (m.media_kind === "audio") {
    if (failed) return html`<div class="voice missing"><${Icon} name="alert" size=${16}/>This voice message isn't available any more.</div>`;
    return html`<audio class="voice" src=${m.localURL || mediaURL(m.media_path, "audio")} controls preload="metadata"
      aria-label=${`Voice message from ${displayName(S.users[m.author_id])}`} onError=${() => !m.localURL && setFailed(true)}/>`;
  }
  const box = fitBox(m.media_w, m.media_h);
  const style = `width:${box.w}px;aspect-ratio:${box.w}/${box.h}`;
  if (failed) return html`<div class="attach missing" style=${style}><${Icon} name="alert"/><span>This file isn't available any more.</span></div>`;
  if (m.media_kind === "video") {
    const src = m.localURL || mediaURL(m.media_path, "video");
    return html`<video class="attach" style=${style} src=${src} controls playsinline preload="metadata"
      poster=${m.localURL ? undefined : mediaURL(m.media_path, "video", "poster")} onError=${() => !m.localURL && setFailed(true)} aria-label="Video attachment"/>`;
  }
  const src = m.localURL || mediaURL(m.media_path, "image", "thumb");
  return html`<button class="attach" style=${style} onClick=${() => !m.pending && setOpen(true)} aria-label="Open picture">
      <img src=${src} alt=${m.body ? `Picture: ${m.body.slice(0, 80)}` : "Picture"} loading="lazy" onError=${() => !m.localURL && setFailed(true)}/>
    </button>
    ${open && html`<${Sheet} title="Picture" onClose=${() => setOpen(false)} wide quiet>
      <img class="lightbox" src=${mediaURL(m.media_path, "image")} alt=${m.body ? `Picture: ${m.body.slice(0, 80)}` : "Picture"}/>
      <p class="center"><a class="link" href=${mediaURL(m.media_path, "image")} target="_blank" rel="noopener noreferrer">Open original</a></p>
    <//>`}`;
}

function EditBox({ m, c, done }) {
  const [text, setText] = useState(m.body);
  const ref = useRef();
  useEffect(() => { const t = ref.current; t.focus(); t.setSelectionRange(t.value.length, t.value.length); grow(t); }, []);
  const save = () => {
    if (!text.trim()) return remove();
    run(() => editMessage(c.id, m.id, text)); done();
  };
  const remove = async () => {
    if (await confirmAction({ title: "Delete message?", text: "An empty message is deleted for everyone.", confirm: "Delete", danger: true })) run(() => deleteMessage(c.id, m.id));
    done();
  };
  return html`<div class="edit-box">
    <textarea ref=${ref} class="input" rows="1" value=${text} maxLength="4000" aria-label="Edit message"
      onInput=${(e) => { setText(e.target.value); grow(e.target); }}
      onKeyDown=${(e) => { if (e.key === "Escape") { e.stopPropagation(); done(); } if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); } }}/>
    <p class="fine">Escape to <button class="link" onClick=${done}>cancel</button>, Enter to <button class="link" onClick=${save}>save</button></p>
  </div>`;
}
const grow = (t) => { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 240) + "px"; };

// ---------- Composer ----------
function Composer({ c, title, reply, setReply, setEditing }) {
  const s = useStore();
  const [text, setText] = useState(() => drafts[c.id] || "");
  const [files, setFiles] = useState([]); // { file, url }
  const [drag, setDrag] = useState(false);
  const ta = useRef(), picker = useRef();
  const voice = useRecorder((file) => { send(c.id, { files: [file], replyTo: reply?.id || null }); setReply(null); });
  const sendVoice = useRef();
  useEffect(() => { if (voice.on) sendVoice.current?.focus(); }, [voice.on]);
  useEffect(() => { drafts[c.id] = text; }, [text]);
  useEffect(() => () => files.forEach((f) => URL.revokeObjectURL(f.url)), []);
  useEffect(() => { if (reply) ta.current?.focus(); }, [reply]);

  const addFiles = (list) => {
    const next = [...files];
    for (const f of list) {
      const video = f.type.startsWith("video/"), image = /^image\/(gif|png|jpeg|webp)$/.test(f.type);
      if (!video && !image) { toast(`${f.name}: only pictures (GIF, PNG, JPG, WebP) and videos can be sent.`, "error"); continue; }
      if (f.size > (video ? MAX_VIDEO : MAX_IMAGE)) { toast(`${f.name} is too big. Pictures up to 10 MB, videos up to 100 MB.`, "error"); continue; }
      if (next.length >= MAX_FILES) { toast(`Up to ${MAX_FILES} files at once.`, "error"); break; }
      next.push({ file: f, url: URL.createObjectURL(f) });
    }
    setFiles(next);
  };
  const submit = () => {
    if (!text.trim() && !files.length) return;
    if (text.length > 4000) return toast("Messages can be up to 4,000 characters.", "error");
    send(c.id, { text, files: files.map((f) => f.file), replyTo: reply?.id || null });
    files.forEach((f) => URL.revokeObjectURL(f.url));
    setText(""); setFiles([]); setReply(null); setAt(null);
    requestAnimationFrame(() => ta.current && grow(ta.current));
  };
  // Typing @ lists the people here.
  const [at, setAt] = useState(null); // { from, q, i }: the @name being typed and the highlighted suggestion
  const people = at ? suggest(at.q, c, s.users, s.user.id) : [];
  const look = () => { const t = ta.current, w = t.selectionStart === t.selectionEnd && atWord(t.value, t.selectionStart); setAt(w ? { ...w, i: at?.q === w.q ? at.i : 0 } : null); };
  const pick = (x) => {
    const t = ta.current;
    t.setRangeText(`@${x.name} `, at.from, t.selectionStart, "end");
    setText(t.value); setAt(null); grow(t); t.focus();
  };
  useEffect(() => { document.getElementById("at-" + at?.i)?.scrollIntoView({ block: "nearest" }); }, [at?.i]);
  const onKey = (e) => {
    if (people.length && !e.isComposing) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], x = people[at.i];
      if (step) { e.preventDefault(); return setAt({ ...at, i: (at.i + step + people.length) % people.length }); }
      if (e.key === "Escape") { e.stopPropagation(); return setAt(null); }
      if ((e.key === "Tab" && !e.shiftKey) || (e.key === "Enter" && !e.shiftKey && x.name !== at.q)) { e.preventDefault(); return pick(x); }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
    else if (e.key === "Escape" && reply) setReply(null);
    else if (e.key === "ArrowUp" && !text) {
      const last = [...(s.msgs[c.id]?.list || [])].reverse().find((m) => m.author_id === s.user.id && m.body && !m.pending && !songOf(m.body) && !videoOf(m.body));
      if (last) { e.preventDefault(); setEditing(last.id); }
    }
  };
  const replyTo = reply && s.users[reply.author_id];
  const empty = !text.trim() && !files.length;
  return html`<div class=${"composer" + (drag ? " drag" : "")}
      onDragOver=${(e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); setDrag(true); } }}
      onDragLeave=${() => setDrag(false)}
      onDrop=${(e) => { e.preventDefault(); setDrag(false); addFiles([...e.dataTransfer.files]); }}>
    ${people.length > 0 && html`<ul class="at-list" id="at-list" role="listbox" aria-label="People to mention" onMouseDown=${(e) => e.preventDefault()}>
      ${people.map((x, i) => html`<li key=${x.id} id=${"at-" + i} role="option" aria-selected=${String(i === at.i)} class=${i === at.i ? "on" : ""} onClick=${() => pick(x)}>
        ${x.id === "everyone" ? html`<span class="at-all" aria-hidden="true"><${Icon} name="friends" size=${18}/></span><b>everyone</b><small>All ${c.members.length} people here</small>`
          : html`<${Avatar} user=${s.users[x.id]} size=${32}/><b>${displayName(s.users[x.id])}</b><small>@${x.name}</small>`}</li>`)}</ul>`}
    <span class="sr-only" role="status">${people.length > 0 ? `${people.length} to mention. Arrow keys to choose, Enter to pick.` : ""}</span>
    ${reply && html`<div class="composer-bar">Replying to <b>${displayName(replyTo)}</b>
      <button class="icon-btn sm" onClick=${() => setReply(null)} aria-label="Cancel reply"><${Icon} name="x" size=${16}/></button></div>`}
    ${files.length > 0 && html`<ul class="staged" aria-label="Files to send">${files.map((f, i) => html`<li key=${f.url}>
      ${f.file.type.startsWith("video/") ? html`<video src=${f.url} muted/>` : html`<img src=${f.url} alt=""/>`}
      <span class="staged-name">${f.file.name}</span>
      <button class="staged-x" onClick=${() => { URL.revokeObjectURL(f.url); setFiles(files.filter((_, j) => j !== i)); }} aria-label=${`Remove ${f.file.name}`}><${Icon} name="x" size=${14}/></button>
    </li>`)}</ul>`}
    ${voice.on ? html`<div class="composer-row recording" onKeyDown=${(e) => e.key === "Escape" && voice.stop(false)}>
      <button class="icon-btn" onClick=${() => voice.stop(false)} aria-label="Cancel recording" title="Cancel"><${Icon} name="trash" size=${20}/></button>
      <span class="rec-dot" aria-hidden="true"/>
      <span class="rec-time" role="timer" aria-live="off">${clockOf(voice.secs)}<small> / ${clockOf(VOICE_MAX)}</small></span>
      <button class="send" onClick=${() => voice.stop(true)} aria-label="Send voice message" ref=${sendVoice}><${Icon} name="send" size=${20}/></button>
    </div>` : html`<div class="composer-row">
      <button class="icon-btn" onClick=${() => picker.current.click()} aria-label="Attach pictures or videos" title="Attach pictures or videos"><${Icon} name="attach" size=${20}/></button>
      <input ref=${picker} type="file" accept="image/gif,image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime" multiple hidden
        onChange=${(e) => { addFiles([...e.target.files]); e.target.value = ""; }}/>
      <textarea id="composer" ref=${ta} rows="1" value=${text} placeholder=${`Message ${c.kind === "dm" ? "@" + (s.users[dmOther(c)]?.username || title) : title}`}
        aria-label=${`Message ${title}`} maxLength="4000"
        aria-autocomplete="list" aria-controls=${people.length ? "at-list" : undefined} aria-activedescendant=${people.length ? "at-" + at.i : undefined}
        onInput=${(e) => { setText(e.target.value); grow(e.target); look(); if (e.target.value) sendTyping(c.id); }}
        onClick=${look} onBlur=${() => setAt(null)}
        onKeyUp=${(e) => ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key) && look()}
        onKeyDown=${onKey}
        onPaste=${(e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs); } }}/>
      ${empty ? html`<button class="icon-btn" onClick=${voice.start} aria-label="Record a voice message" title="Record a voice message"><${Icon} name="mic" size=${20}/></button>`
        : html`<button class="send" onClick=${submit} aria-label="Send"><${Icon} name="send" size=${20}/></button>`}
    </div>`}
    ${drag && html`<div class="drop-hint" aria-hidden="true">Drop to attach</div>`}
  </div>`;
}
const drafts = {};

// ---------- Voice messages ----------
const VOICE_MAX = 5 * 60; // seconds
const clockOf = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
/** Records from the microphone. stop(true) hands the recording to onDone; stop(false) throws it away. */
function useRecorder(onDone) {
  const [state, setState] = useState({ on: false, secs: 0 });
  const r = useRef(null);
  const stop = (keep) => {
    const cur = r.current;
    if (!cur) return;
    r.current = null; cur.keep = keep;
    clearInterval(cur.timer);
    if (cur.mr.state !== "inactive") cur.mr.stop();
    setState({ on: false, secs: 0 });
  };
  useEffect(() => () => stop(false), []); // leaving the chat throws the recording away
  const start = async () => {
    if (r.current) return;
    if (!window.MediaRecorder) return toast("This browser can't record voice messages.", "error");
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch { return toast("4leaf DMs needs your microphone to record. Allow it in your browser's site settings.", "error"); }
    // Chrome, Firefox and Android record WebM/Opus; iPhones record MP4/AAC.
    const type = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
    const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : {});
    const cur = { mr, chunks: [], began: Date.now(), keep: false };
    mr.ondataavailable = (e) => e.data.size && cur.chunks.push(e.data);
    mr.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const secs = (Date.now() - cur.began) / 1000;
      if (!cur.keep) return;
      if (secs < 1) return toast("Hold on a little longer: that was too short to send.", "error");
      const mime = (mr.mimeType || type || "audio/webm").split(";")[0];
      onDone(new File(cur.chunks, `voice.${mime === "audio/mp4" ? "m4a" : mime.split("/")[1]}`, { type: mime }));
    };
    mr.start(1000);
    cur.timer = setInterval(() => {
      const secs = (Date.now() - cur.began) / 1000;
      if (secs >= VOICE_MAX) stop(true); else setState({ on: true, secs });
    }, 250);
    r.current = cur;
    setState({ on: true, secs: 0 });
  };
  return { ...state, start, stop };
}
