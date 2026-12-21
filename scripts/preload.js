// Lists every module the app loads at start (following static imports from src/main.js) as <link rel="modulepreload">
// in public/index.html, so the browser fetches them all at once instead of one level of imports at a time.
// Run after adding or removing a module: node scripts/preload.js   (node scripts/preload.js --check fails if it's stale)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pub = path.join(__dirname, "..", "public"), seen = new Set();
(function walk(file) {
  if (seen.has(file)) return;
  seen.add(file);
  const src = fs.readFileSync(path.join(pub, file), "utf8");
  for (const [, spec] of src.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s*["'](\.{1,2}\/[^"']+)["']/gm))
    walk(path.posix.normalize(path.posix.join(path.posix.dirname(file), spec)));
})("src/main.js");
const links = [...seen].sort().map((f) => `  <link rel="modulepreload" href="${f}">`).join("\n");
const index = path.join(pub, "index.html"), html = fs.readFileSync(index, "utf8");
const block = `  <!-- preload:start (written by scripts/preload.js) -->\n${links}\n  <!-- preload:end -->`
  .replaceAll("\n", html.includes("\r\n") ? "\r\n" : "\n");
const next = html.replace(/  <!-- preload:start[\s\S]*?preload:end -->/, block);
if (process.argv.includes("--check")) {
  if (next !== html) { console.error("index.html's module list is out of date: run node scripts/preload.js"); process.exit(1); }
  console.log(`modulepreload list is up to date (${seen.size} modules)`);
} else {
  fs.writeFileSync(index, next);
  console.log(`wrote ${seen.size} modulepreload links`);
}
