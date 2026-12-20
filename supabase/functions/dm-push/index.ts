// dm-push: sends phone notifications (Web Push) for 4dm.
// Called only by the database (dm_push_hook) with a shared secret; it receives just an event and an id
// and looks up everything else itself, so a forged request can't make it say anything.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const env = Deno.env.toObject();
const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
let config: Record<string, string> | null = null;
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

type Enc = { cid: string; id: string; author: string; kv: number; ct: string; iv: string };
type Note = { title: string; body: string; tag: string; url: string; kind: string; ttl: number; urgency: "high" | "normal"; enc?: Enc; skipDevice?: string };
const name = (p?: { display_name?: string; username?: string } | null) => p?.display_name || p?.username || "Someone";
const clip = (s: string, n = 140) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

async function profile(id: string | null) {
  if (!id) return null;
  const { data } = await db.from("profiles").select("display_name, username").eq("id", id).maybeSingle();
  return data;
}
// People who blocked `who` or whom `who` blocked (4leaf's block list).
async function blockedWith(who: string) {
  const { data } = await db.from("blocks").select("blocker_id, blocked_id").or(`blocker_id.eq.${who},blocked_id.eq.${who}`);
  return new Set((data || []).map((b) => (b.blocker_id === who ? b.blocked_id : b.blocker_id)));
}
async function convo(cid: string) {
  const { data: c } = await db.from("dm_conversations").select("id, kind, name, topic_id").eq("id", cid).single();
  const { data: m } = await db.from("dm_members").select("user_id").eq("conversation_id", cid);
  // A topic chat is titled "Topic · #chat".
  const { data: t } = c?.topic_id ? await db.from("dm_topics").select("name").eq("id", c.topic_id).maybeSingle() : { data: null };
  return { ...c, title: c?.kind === "channel" ? `${t?.name || "Topic"} · #${c.name}` : c?.name, members: (m || []).map((x) => x.user_id as string) };
}

async function allowRing(to: string[], caller: string) {
  if (!to.length) return to;
  const [{ data: st }, { data: fr }] = await Promise.all([
    db.from("dm_settings").select("user_id, call_from").in("user_id", to),
    db.from("dm_friendships").select("requester, addressee").not("accepted_at", "is", null).or(`requester.eq.${caller},addressee.eq.${caller}`),
  ]);
  const from = new Map((st || []).map((x) => [x.user_id, x.call_from]));
  const friends = new Set((fr || []).map((f) => (f.requester === caller ? f.addressee : f.requester)));
  return to.filter((u) => { const f = from.get(u) || "everyone"; return f === "everyone" || (f === "friends" && friends.has(u)); });
}

async function build(event: string, id: string): Promise<{ to: string[]; note: Note } | null> {
  if (event === "message") {
    const { data: m } = await db.from("dm_messages").select("conversation_id, author_id, body, media_kind, kind, ct, iv, kv").eq("id", id).maybeSingle();
    if (!m || m.kind !== "text" || !m.author_id) return null;
    const [c, a, blocked] = await Promise.all([convo(m.conversation_id), profile(m.author_id), blockedWith(m.author_id)]);
    // Encrypted text can't be read here: each phone decrypts it itself (see send()); "New message" is the fallback.
    const what = m.ct ? "New message" : m.body ? clip(m.body) : m.media_kind === "video" ? "Sent a video" : m.media_kind === "audio" ? "Sent a voice message" : "Sent a picture";
    return {
      to: c.members.filter((u) => u !== m.author_id && !blocked.has(u)),
      note: {
        title: c.kind === "dm" ? name(a) : c.title || "Group chat",
        body: c.kind === "dm" ? what : `${name(a)}: ${what}`,
        tag: "c:" + c.id, url: "/#/c/" + c.id, kind: "message", ttl: 86400, urgency: "normal",
        enc: m.ct ? { cid: c.id, id, author: m.author_id, kv: m.kv, ct: m.ct, iv: m.iv } : undefined,
      },
    };
  }
  if (event === "call" || event === "missed") {
    const { data: k } = await db.from("dm_calls").select("id, conversation_id, started_by, video").eq("id", id).maybeSingle();
    if (!k || !k.started_by) return null;
    const [c, a, blocked] = await Promise.all([convo(k.conversation_id), profile(k.started_by), blockedWith(k.started_by)]);
    if (c.kind === "channel") return null; // topic calls are drop-in: they don't ring anyone
    let to = c.members.filter((u) => u !== k.started_by && !blocked.has(u));
    to = await allowRing(to, k.started_by); // "Who can call me": no ringing or missed-call notices for people who said no
    if (event === "missed") {
      const { data: joined } = await db.from("dm_call_members").select("user_id").eq("call_id", id);
      const was = new Set((joined || []).map((j) => j.user_id));
      to = to.filter((u) => !was.has(u));
    }
    const where = c.kind === "group" ? ` in ${c.name || "your group"}` : "";
    return {
      to,
      note: event === "call"
        ? { title: name(a), body: `${k.video ? "Video" : "Voice"} call${where}`, tag: "call:" + id,
            url: `/#/c/${c.id}?call=${id}`, kind: "call", ttl: 60, urgency: "high" }
        : { title: name(a), body: `Missed call${where}`, tag: "call:" + id, url: "/#/c/" + c.id, kind: "missed", ttl: 86400, urgency: "normal" },
    };
  }
  if (event === "device") {
    const { data: d } = await db.from("dm_devices").select("id, user_id, name").eq("id", id).maybeSingle();
    if (!d) return null;
    return {
      to: [d.user_id],
      note: { title: "New device signed in to your DMs", body: `${d.name}. If this wasn't you, open Safety in DMs and remove it.`,
        tag: "dev:" + d.id, url: "/#/safety", kind: "device", ttl: 604800, urgency: "high", skipDevice: d.id },
    };
  }
  if (event === "request" || event === "accepted") {
    const { data: f } = await db.from("dm_friendships").select("requester, addressee").eq("id", id).maybeSingle();
    if (!f) return null;
    const from = event === "request" ? f.requester : f.addressee;
    const to = event === "request" ? f.addressee : f.requester;
    const a = await profile(from);
    return {
      to: [to],
      note: event === "request"
        ? { title: "Friend request", body: `${name(a)} wants to be friends`, tag: "fr:" + from, url: "/#/friends/pending", kind: "friend", ttl: 604800, urgency: "normal" }
        : { title: name(a), body: "accepted your friend request", tag: "fr:" + from, url: "/#/friends/all", kind: "friend", ttl: 604800, urgency: "normal" },
    };
  }
  return null;
}

function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!config) {
    const { data, error } = await db.rpc("dm_push_config");
    if (error || !data?.dm_push_hook) return new Response("Not configured", { status: 500 });
    config = data;
  }
  if (!same(req.headers.get("x-dm-hook") || "", config!.dm_push_hook)) return new Response("Forbidden", { status: 403 });

  const { event, id } = await req.json().catch(() => ({}));
  if (typeof event !== "string" || typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id)) return new Response("Bad request", { status: 400 });
  const out = await build(event, id);
  if (!out || !out.to.length) return Response.json({ sent: 0 });
  // A call keeps ringing: the notification comes again every few seconds until it's answered or over.
  if (event === "call") EdgeRuntime.waitUntil(ringAgain(id, out).catch((e) => console.error("ring again", e)));
  return Response.json(await send(out));
});

const RINGS = 5, RING_EVERY = 6000; // 5 more rings, 6 s apart: about 30 s of ringing, like a phone
async function ringAgain(id: string, out: { to: string[]; note: Note }) {
  for (let i = 0; i < RINGS; i++) {
    await new Promise((r) => setTimeout(r, RING_EVERY));
    const { data: k } = await db.from("dm_calls").select("ended_at, created_at").eq("id", id).maybeSingle();
    if (!k || k.ended_at || Date.now() - Date.parse(k.created_at) > 45_000) return;
    // Whoever already picked up stops being rung.
    const { data: joined } = await db.from("dm_call_members").select("user_id").eq("call_id", id);
    const was = new Set((joined || []).map((j) => j.user_id));
    const to = out.to.filter((u) => !was.has(u));
    if (!to.length) return;
    await send({ to, note: { ...out.note, ttl: 8 } }); // a ring that can't arrive within seconds is pointless
  }
}

async function send(out: { to: string[]; note: Note }) {
  let { data: subs } = await db.from("dm_push_subs").select("id, user_id, endpoint, p256dh, auth, device_id").in("user_id", out.to);
  if (out.note.skipDevice) subs = (subs || []).filter((s) => s.device_id !== out.note.skipDevice); // the new device itself
  // A subscription from before devices existed can only say "New message". Once the person has one that can show
  // the text, skip those for messages, so they don't get the same message twice (they re-save when 4dm opens there).
  if (out.note.enc) {
    const withDevice = new Set((subs || []).filter((s) => s.device_id).map((s) => s.user_id));
    subs = (subs || []).filter((s) => s.device_id || !withDevice.has(s.user_id));
  }
  // For encrypted text, each device gets the chat key copy locked for it, so it can decrypt the text on the phone.
  const e = out.note.enc, copies = new Map<string, unknown>();
  if (e) {
    const ids = (subs || []).map((s) => s.device_id).filter(Boolean);
    const { data: keys } = ids.length
      ? await db.from("dm_keys").select("device_id, wrapped, iv, salt, by_key").eq("conversation_id", e.cid).eq("version", e.kv).in("device_id", ids)
      : { data: [] };
    (keys || []).forEach((k) => copies.set(k.device_id, { wrapped: k.wrapped, iv: k.iv, salt: k.salt, by: k.by_key }));
  }
  const { enc: _enc, skipDevice: _skip, ...plain } = out.note;
  const payloadFor = (s: { device_id: string | null }) => {
    if (!e || !s.device_id) return JSON.stringify(plain);
    // The phone first tries the chat key 4dm already opened there; the copy is for browsers that can open it themselves.
    const full = JSON.stringify({ ...plain, enc: { ...e, device: s.device_id, key: copies.get(s.device_id) } });
    return full.length <= 3200 ? full : JSON.stringify(plain); // push messages are limited to about 4 KB
  };
  const vapidDetails = { subject: "https://4dm.pages.dev", publicKey: config!.dm_vapid_public, privateKey: config!.dm_vapid_private };
  const gone: string[] = [];
  const results = await Promise.allSettled((subs || []).map(async (s) => {
    // web-push builds the encrypted request; fetch sends it (Deno's node https shim isn't needed).
    const d = webpush.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payloadFor(s),
      { TTL: out.note.ttl, urgency: out.note.urgency, topic: out.note.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32), vapidDetails });
    const r = await fetch(d.endpoint, { method: d.method, headers: d.headers, body: d.body });
    if (r.status === 404 || r.status === 410) gone.push(s.id);
    else if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
  }));
  if (gone.length) await db.from("dm_push_subs").delete().in("id", gone);
  const failed = results.filter((r) => r.status === "rejected").map((r) => String((r as PromiseRejectedResult).reason));
  if (failed.length) console.error("push failures", failed);
  return { sent: results.length - failed.length - gone.length, gone: gone.length, failed: failed.length };
}
