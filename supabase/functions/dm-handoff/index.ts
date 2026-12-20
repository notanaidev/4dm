// Opening 4dm from 4leaf already signed in.
//
// 1. 4leaf posts { action: "create" } with your 4leaf session. You get back a random one-time code.
// 2. 4leaf opens 4dm with the code after the # (so it never reaches a server in the address).
// 3. 4dm posts { code }: the code is deleted as it's used, and 4dm gets a one-time sign-in token (a Supabase
//    magic-link token, made here and never emailed), which it turns into its own session.
// A code works once, for 60 seconds. Only its SHA-256 is stored. Uses the service role key Supabase provides to
// functions; it never leaves this function.
import { createClient } from "npm:@supabase/supabase-js@2";

const env = Deno.env.toObject();
const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const ORIGINS = ["https://4leaf.pages.dev", "https://4dm.pages.dev"];

const headers = (req: Request) => {
  const origin = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Cache-Control": "no-store",
  };
};
const sha256 = async (s: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");
const newCode = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

Deno.serve(async (req) => {
  const h = headers(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...h, "content-type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  const body = await req.json().catch(() => ({}));

  if (body.action === "create") {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ error: "Sign in to 4leaf first." }, 401);
    // A magic-link sign-in also confirms the email address, so only accounts that already confirmed theirs.
    if (!user.email || !user.email_confirmed_at) return json({ error: "Confirm your email to open 4dm from 4leaf." }, 403);
    await admin.from("dm_handoffs").delete().lt("expires_at", new Date().toISOString());
    const { count } = await admin.from("dm_handoffs").select("code_hash", { count: "exact", head: true }).eq("user_id", user.id);
    if ((count || 0) >= 5) return json({ error: "Too many at once. Try again in a minute." }, 429);
    const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: user.email });
    const tokenHash = data?.properties?.hashed_token;
    if (error || !tokenHash) return json({ error: "Couldn't open 4dm. Try again." }, 500);
    const code = newCode();
    const { error: e2 } = await admin.from("dm_handoffs").insert({ code_hash: await sha256(code), user_id: user.id, token_hash: tokenHash });
    if (e2) return json({ error: "Couldn't open 4dm. Try again." }, 500);
    return json({ code, uid: user.id });
  }

  const code = String(body.code || "");
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(code)) return json({ error: "That link isn't valid." }, 400);
  // Deleting it is what uses it up: two tries at once can't both get it.
  const { data: rows } = await admin.from("dm_handoffs").delete().eq("code_hash", await sha256(code)).select("token_hash, expires_at");
  const row = rows?.[0];
  if (!row || Date.parse(row.expires_at) < Date.now()) return json({ error: "That link has expired. Open 4dm from 4leaf again." }, 410);
  return json({ token_hash: row.token_hash });
});
