// dm-push: sends phone notifications (Web Push) for 4dm.
// Called only by the database (dm_push_hook) with a shared secret; it receives just an event and an id
// and looks up everything else itself, so a forged request can't make it say anything.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const env = Deno.env.toObject();
const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
let config: Record<string, string> | null = null;
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

type Note = { title: string; body: string; tag: string; url: string; kind: string; ttl: number; urgency: "high" | "normal" };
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

async function build(event: string, id: string): Promise<{ to: string[]; note: Note } | null> {
  if (event === "message") {
    const { data: m } = await db.from("dm_messages").select("conversation_id, author_id, body, media_kind, kind").eq("id", id).maybeSingle();
    if (!m || m.kind !== "text" || !m.author_id) return null;
    const [c, a, blocked] = await Promise.all([convo(m.conversation_id), profile(m.author_id), blockedWith(m.author_id)]);
    const what = m.body ? clip(m.body) : m.media_kind === "video" ? "Sent a video" : m.media_kind === "audio" ? "Sent a voice message" : "Sent a picture";
    return {
      to: c.members.filter((u) => u !== m.author_id && !blocked.has(u)),
      note: {
        title: c.kind === "dm" ? name(a) : c.title || "Group chat",
        body: c.kind === "dm" ? what : `${name(a)}: ${what}`,
        tag: "c:" + c.id, url: "/#/c/" + c.id, kind: "message", ttl: 86400, urgency: "normal",
      },
    };
  }
  if (event === "call" || event === "missed") {
    const { data: k } = await db.from("dm_calls").select("id, conversation_id, started_by, video").eq("id", id).maybeSingle();
    if (!k || !k.started_by) return null;
    const [c, a, blocked] = await Promise.all([convo(k.conversation_id), profile(k.started_by), blockedWith(k.started_by)]);
    if (c.kind === "channel") return null; // topic calls are drop-in: they don't ring anyone
    let to = c.members.filter((u) => u !== k.started_by && !blocked.has(u));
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
  const { data: subs } = await db.from("dm_push_subs").select("id, endpoint, p256dh, auth").in("user_id", out.to);
  const payload = JSON.stringify(out.note);
  const vapidDetails = { subject: "https://4dm.pages.dev", publicKey: config!.dm_vapid_public, privateKey: config!.dm_vapid_private };
  const gone: string[] = [];
  const results = await Promise.allSettled((subs || []).map(async (s) => {
    // web-push builds the encrypted request; fetch sends it (Deno's node https shim isn't needed).
    const d = webpush.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload,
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
