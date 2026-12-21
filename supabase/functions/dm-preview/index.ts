// dm-preview: the title, description and picture for a link in a 4dm message.
// Fetches the page on the server (so the reader's IP never reaches the site), only from public web addresses,
// and keeps the result a week in dm_link_previews so each link is fetched once.
import { createClient } from "npm:@supabase/supabase-js@2";

const env = Deno.env.toObject();
const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Private, loopback, link-local and other non-public IPv4 ranges.
function privateV4(ip: string) {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
}
/** Only ordinary public https/http pages on standard ports. Throws otherwise. */
async function checkURL(raw: string) {
  const u = new URL(raw);
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error("bad url");
  if (u.port && u.port !== "80" && u.port !== "443") throw new Error("bad port");
  const host = u.hostname.toLowerCase();
  if (host.includes(":") || host.startsWith("[")) throw new Error("ipv6 literal"); // IPv6 literals: not worth the risk
  if (host === "localhost" || /\.(localhost|local|internal|lan|home|arpa)$/.test(host) || !host.includes(".")) throw new Error("private host");
  if (/^[\d.]+$/.test(host)) { if (privateV4(host)) throw new Error("private ip"); return u; }
  // The name must resolve only to public addresses (stops names that point inside a network).
  let ips: string[] = [];
  try { ips = await Deno.resolveDns(host, "A"); } catch { /* no IPv4 record: fetch decides */ }
  if (ips.some(privateV4)) throw new Error("private address");
  return u;
}

async function fetchPage(start: string) {
  let url = await checkURL(start);
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(6000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; 4dm-preview/1.0; +https://4dm.pages.dev)", Accept: "text/html,application/xhtml+xml" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      await res.body?.cancel();
      url = await checkURL(new URL(res.headers.get("location")!, url).href);
      continue;
    }
    if (!res.ok || !/text\/html|application\/xhtml/.test(res.headers.get("content-type") || "")) { await res.body?.cancel(); return null; }
    // Read at most 512 KB: the tags we want are near the top.
    const reader = res.body!.getReader(), chunks: Uint8Array[] = [];
    let size = 0;
    while (size < 524288) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); size += value.length;
    }
    reader.cancel().catch(() => {});
    const bytes = new Uint8Array(size);
    let o = 0;
    for (const c of chunks) { bytes.set(c.subarray(0, Math.min(c.length, size - o)), o); o += c.length; if (o >= size) break; }
    return { html: new TextDecoder().decode(bytes), url };
  }
  return null;
}

const decode = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
  .replace(/\s+/g, " ").trim();

function parse(html: string, base: URL) {
  const head = html.slice(0, html.search(/<\/head>/i) + 1 || html.length);
  const meta: Record<string, string> = {};
  for (const tag of head.match(/<meta\b[^>]*>/gi) || []) {
    const key = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    const val = /content\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? /content\s*=\s*"([^"]*)"/i.exec(tag)?.[1];
    if (key && val != null && !(key in meta)) meta[key] = decode(val);
  }
  const title = meta["og:title"] || meta["twitter:title"] || decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] || "");
  if (!title) return null;
  let image = meta["og:image:secure_url"] || meta["og:image"] || meta["twitter:image"] || "";
  try { image = image ? new URL(image, base).href : ""; } catch { image = ""; }
  return {
    title: title.slice(0, 200),
    description: (meta["og:description"] || meta["twitter:description"] || meta["description"] || "").slice(0, 300),
    site: (meta["og:site_name"] || base.hostname.replace(/^www\./, "")).slice(0, 80),
    image: image.startsWith("https://") && image.length < 1500 ? image : "",
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  // verify_jwt also lets the public anon key through, so check for a real signed-in person.
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
  const { data: { user } } = await db.auth.getUser(token).catch(() => ({ data: { user: null } }));
  if (!user) return json({ error: "Sign in first." }, 401);
  const { url } = await req.json().catch(() => ({}));
  if (typeof url !== "string" || url.length > 2048 || !/^https?:\/\//i.test(url)) return json({ error: "Bad link" }, 400);

  const { data: hit } = await db.from("dm_link_previews").select("data, fetched_at").eq("url", url).maybeSingle();
  const age = hit ? Date.now() - Date.parse(hit.fetched_at) : Infinity;
  if (hit && age < (hit.data ? 7 : 1) * 86400_000) return json({ preview: hit.data });

  let preview = null;
  try {
    const page = await fetchPage(url);
    preview = page && parse(page.html, page.url);
  } catch { /* unreachable, private or too slow: no preview */ }
  await db.from("dm_link_previews").upsert({ url, data: preview, fetched_at: new Date().toISOString() });
  return json({ preview });
});
