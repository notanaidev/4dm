// 4dm attachments: signs direct browser uploads to Cloudinary (in the 4dm/ folder, apart from 4leaf's
// files) and deletes files no message uses any more. Uses the project's existing Cloudinary secrets:
// CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET.
import { createClient } from "npm:@supabase/supabase-js@2";
import { createHash } from "node:crypto";

const env = Deno.env.toObject();
const KEY = (env.CLOUDINARY_API_KEY || "").trim(), SECRET = (env.CLOUDINARY_API_SECRET || "").trim();
const BASE = "https://api.cloudinary.com/v1_1/vfengiep"; // cloud name is public (it is in every file URL)
const MAX = { image: 10 * 1024 ** 2, video: 100 * 1024 ** 2, audio: 10 * 1024 ** 2 }; // Cloudinary free plan limits
const TYPES = { image: /^image\/(gif|png|jpeg|webp)$/, video: /^video\/(mp4|webm|quicktime)$/, audio: /^audio\/(webm|ogg|mp4|mpeg|aac|x-m4a)$/ };
// Cloudinary keeps audio under its "video" resource type.
const resource = (kind: unknown) => (kind === "video" || kind === "audio" ? "video" : "image");
const TOO_BIG = { image: "Pictures must be under 10 MB.", video: "Videos must be under 100 MB.", audio: "Voice messages must be under 10 MB." };
const BAD_TYPE = { image: "Pictures must be GIF, PNG, JPG or WebP.", video: "Videos must be MP4, WebM or MOV.", audio: "That recording format isn't supported." };

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

export function sign(params: Record<string, string>, secret: string) {
  const s = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join("&");
  return createHash("sha1").update(s + secret).digest("hex");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const body = await req.json().catch(() => ({}));
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
  const db = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) return json({ error: "Sign in to send files." }, 401);
  const timestamp = String(Math.floor(Date.now() / 1000));

  if (body.action === "sign") {
    const kind: "image" | "video" | "audio" = body.kind === "video" || body.kind === "audio" ? body.kind : "image", size = Number(body.size);
    if (!TYPES[kind].test(String(body.type || ""))) return json({ error: BAD_TYPE[kind] }, 400);
    if (!(size > 0 && size <= MAX[kind])) return json({ error: TOO_BIG[kind] }, 400);
    // Shared with 4leaf: one account gets at most 50 uploads a day, so the free plan isn't used up.
    const { data: ok } = await db.rpc("take_upload_slot");
    if (!ok) return json({ error: "You've hit today's upload limit (50 files). Try again tomorrow." }, 429);
    const public_id = `4dm/${user.id}/${crypto.randomUUID()}`;
    const params: Record<string, string> = kind === "image"
      ? { allowed_formats: "gif,png,jpg,jpeg,webp", public_id, timestamp }
      : kind === "audio"
      ? { allowed_formats: "webm,weba,ogg,opus,mp4,m4a,mp3,aac", public_id, timestamp }
      : { allowed_formats: "mp4,webm,mov", eager: "c_limit,w_1280,h_1280,q_auto,vc_h264/mp4", eager_async: "true", public_id, timestamp };
    return json({ url: `${BASE}/${resource(kind)}/upload`, path: public_id, fields: { ...params, api_key: KEY, signature: sign(params, SECRET) } });
  }

  if (body.action === "cancel") {
    // An upload that never made it into a message (the send failed): the uploader removes it.
    const path = String(body.path || "");
    if (!new RegExp(`^4dm/${user.id}/[0-9a-f-]{36}$`).test(path)) return json({ error: "Not your file." }, 403);
    // Count every message, not just the ones this person can still see (after leaving a group they see none of its).
    const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { count, error } = await admin.from("dm_messages").select("id", { count: "exact", head: true }).eq("media_path", path);
    if (error) return json({ error: "Couldn't check that file." }, 500);
    if (count) return json({ error: "That file is in a message." }, 409);
    await destroy(path, resource(body.kind), timestamp);
    return json({ ok: true });
  }

  if (body.action === "sweep") {
    // Files from deleted messages and chats. Anyone signed in can run this; it only removes files nothing uses.
    const { data, error } = await db.rpc("dm_take_trash");
    if (error) return json({ error: "Couldn't clean up." }, 500);
    for (const f of data || []) await destroy(f.path, resource(f.kind), timestamp);
    return json({ removed: (data || []).length });
  }

  return json({ error: "Unknown action." }, 400);
});

async function destroy(public_id: string, kind: string, timestamp: string) {
  const params = { public_id, timestamp, invalidate: "true" };
  const form = new URLSearchParams({ ...params, api_key: KEY, signature: sign(params, SECRET) });
  await fetch(`${BASE}/${kind}/destroy`, { method: "POST", body: form }).catch(() => {});
}
