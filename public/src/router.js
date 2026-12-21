// Hash routes: #/chat/<id>?x=y -> { name: "chat", param: "<id>", query: {x:"y"} }
import { useState, useEffect } from "./vendor/preact-htm.js";

export function parse(hash = location.hash) {
  const [path, qs = ""] = hash.replace(/^#\/?/, "").split("?");
  const decode = (part) => { try { return decodeURIComponent(part); } catch { return part; } };
  const [name = "", param] = path.split("/").map(decode);
  return { name, param, query: Object.fromEntries(new URLSearchParams(qs)) };
}
export const go = (path) => { location.hash = path; };
export const back = (fallback = "#/chats") => (history.length > 1 ? history.back() : go(fallback));

export function useRoute() {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return route;
}
