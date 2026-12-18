// Photos and videos you make are kept as Blobs in IndexedDB (localStorage is far too small).
// In demo mode this is the only place they ever go: nothing is uploaded.
const DB = "4dm-media", STORE = "blobs";
let dbp;
function open() {
  dbp ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode), r = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(r?.result);
    t.onerror = t.onabort = () => reject(t.error || new Error("Storage failed"));
  });
}
export const putMedia = (id, blob) => tx("readwrite", (s) => s.put(blob, id));
export const getMedia = (id) => tx("readonly", (s) => s.get(id));
export const deleteMedia = (id) => tx("readwrite", (s) => s.delete(id)).catch(() => {});

const urls = new Map(); // id -> object URL, so the same blob isn't decoded twice
export async function mediaURL(id) {
  if (urls.has(id)) return urls.get(id);
  const blob = await getMedia(id);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urls.set(id, url);
  return url;
}
export function forgetURL(id) {
  const u = urls.get(id);
  if (u) { URL.revokeObjectURL(u); urls.delete(id); }
}
