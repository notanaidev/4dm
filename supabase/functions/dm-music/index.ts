// dm-music: finds songs on YouTube, or any video with kind "video", for the music button in calls.
// A pasted YouTube link needs no key. Searching needs YOUTUBE_API_KEY (YouTube Data API v3) in this project's secrets;
// YouTube allows 100 searches a day, so results are kept a week in dm_music_searches and each person gets 25 new ones a day.
import { createClient } from "npm:@supabase/supabase-js@2";

const env = Deno.env.toObject();
const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const LINK = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})(?![\w-])/;
const text = (s = "") => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
// "PT1H2M3S" -> seconds
const secs = (d = "") => { const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d); return m ? (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0)) : null; };
const get = async (url: string) => { const r = await fetch(url, { signal: AbortSignal.timeout(8000) }); return { status: r.status, data: await r.json().catch(() => null) }; };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
  const { data: { user } } = await db.auth.getUser(token).catch(() => ({ data: { user: null } }));
  if (!user) return json({ error: "Sign in first." }, 401);
  const body = await req.json().catch(() => ({}));
  const q = typeof body.q === "string" ? body.q.trim().replace(/\s+/g, " ") : "";
  const video = body.kind === "video", what = video ? "Video" : "Song";
  if (!q || q.length > 200) return json({ error: `Type ${video ? "a video's name" : "a song"} or paste a YouTube link.` }, 400);

  try {
    const id = LINK.exec(q)?.[1];
    if (id) {
      const { data } = await get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent("https://www.youtube.com/watch?v=" + id)}`);
      if (!data?.title) return json({ error: "That video can't be played here. It may be private or deleted." }, 404);
      return json({ results: [{ id, title: text(data.title).slice(0, 120), by: text(data.author_name).replace(/ - Topic$/, "").slice(0, 80), secs: null }] });
    }

    const key = (video ? "v:" : "") + q.toLowerCase();
    const { data: hit } = await db.from("dm_music_searches").select("results, fetched_at").eq("q", key).maybeSingle();
    if (hit && Date.now() - Date.parse(hit.fetched_at) < 7 * 86400_000) return json({ results: hit.results });
    if (!env.YOUTUBE_API_KEY) return json({ off: true, results: [] });
    const { count } = await db.from("dm_music_searches").select("q", { count: "exact", head: true })
      .eq("searched_by", user.id).gte("fetched_at", new Date(Date.now() - 86400_000).toISOString());
    if ((count || 0) >= 25) return json({ error: "That's a lot of searches for one day. Paste a YouTube link instead, or try tomorrow." }, 429);

    const api = "https://www.googleapis.com/youtube/v3/";
    const found = await get(`${api}search?part=snippet&type=video${video ? "" : "&videoCategoryId=10"}&videoEmbeddable=true&videoSyndicated=true&safeSearch=moderate&maxResults=12&q=${encodeURIComponent(q)}&key=${env.YOUTUBE_API_KEY}`);
    if (found.status === 403 || found.status === 429) {
      console.error("youtube search refused", found.status, found.data?.error?.errors?.[0]?.reason);
      return json({ error: `${what} search has run out for today. Paste a YouTube link instead.` }, 429);
    }
    if (found.status !== 200) { console.error("youtube search failed", found.status, found.data?.error?.message); return json({ error: `${what} search isn't working right now. Paste a YouTube link instead.` }, 502); }
    const items = (found.data.items || []).filter((x: any) => x.id?.videoId);
    const more = items.length ? await get(`${api}videos?part=contentDetails&id=${items.map((x: any) => x.id.videoId).join(",")}&key=${env.YOUTUBE_API_KEY}`) : null;
    const length = Object.fromEntries((more?.data?.items || []).map((x: any) => [x.id, secs(x.contentDetails?.duration)]));
    const results = items.map((x: any) => ({ id: x.id.videoId, title: text(x.snippet.title).slice(0, 120), by: text(x.snippet.channelTitle).replace(/ - Topic$/, "").slice(0, 80), secs: length[x.id.videoId] ?? null }));
    await db.from("dm_music_searches").upsert({ q: key, results, searched_by: user.id, fetched_at: new Date().toISOString() });
    return json({ results });
  } catch (e) {
    console.error("dm-music", e instanceof Error ? e.message : e);
    return json({ error: "Couldn't reach YouTube. Try again." }, 502);
  }
});
