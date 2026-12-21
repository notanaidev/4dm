// Local preview: `npm run dev`, then open http://localhost:8788. No dependencies.
// Camera access needs a secure page: localhost counts, a LAN IP over plain http doesn't.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const root = new URL("../public/", import.meta.url).pathname;
const port = Number(process.env.PORT) || 8788;
// The same headers Cloudflare sends for every file (the "/*" block of public/_headers), so a page or service worker
// that breaks under the real Content-Security-Policy breaks here too.
const site = Object.fromEntries(((await readFile(join(root, "_headers"), "utf8")).match(/^\/\*\n((?:[ \t]+.+\n?)+)/m)?.[1] || "")
  .split("\n").map((l) => l.trim().match(/^([\w-]+):\s*(.+)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".txt": "text/plain",
  ".wasm": "application/wasm", ".mp3": "audio/mpeg",
};

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
  const file = join(root, path.endsWith("/") ? path + "index.html" : path);
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { ...site, "Content-Type": types[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
  }
}).listen(port, () => console.log(`4dm running at http://localhost:${port}`));
