// Renders what a snap or story item shows: a stored photo/video, a sample illustration, or a text card.
import { html, useState, useEffect } from "../vendor/preact-htm.js";
import { mediaURL } from "../lib/media.js";
import { Art } from "./kit.js";
import { Icon } from "./icons.js";

/** Object URL for a stored blob: undefined while loading, null if it's gone. */
export function useMediaURL(id) {
  const [url, setUrl] = useState(undefined);
  useEffect(() => {
    let live = true;
    if (!id) { setUrl(null); return; }
    setUrl(undefined);
    mediaURL(id).then((u) => live && setUrl(u), () => live && setUrl(null));
    return () => { live = false; };
  }, [id]);
  return url;
}

/**
 * item: { kind: "photo"|"video"|"art"|"text", mediaId?, art?, text?, bg?, caption? }
 * videoRef/onEnded/muted are used by the story and snap viewers.
 */
export function MediaView({ item, videoRef, onEnded, muted = true, paused = false, onReady }) {
  const url = useMediaURL(item.mediaId);
  useEffect(() => { if (item.art || item.kind === "text") onReady?.(); }, [item.id]); // drawn, nothing to load
  let body;
  if (item.kind === "text") {
    body = html`<div class="text-card" style=${`--h:${item.bg ?? 280}`}><p>${item.text}</p></div>`;
  } else if (item.art) {
    body = html`<${Art} name=${item.art} class="fill"/>`;
  } else if (url === undefined) {
    body = html`<div class="media-loading" aria-label="Loading"><span class="spinner"/></div>`;
  } else if (url === null) {
    body = html`<div class="media-missing"><${Icon} name="alert"/><p>This ${item.kind === "video" ? "video" : "photo"} isn't on this device anymore.</p></div>`;
  } else if (item.kind === "video") {
    body = html`<video ref=${videoRef} class="fill" src=${url} autoplay=${!paused} playsinline muted=${muted} onEnded=${onEnded}
      onLoadedData=${onReady} aria-label="Video"/>`;
  } else {
    body = html`<img class="fill" src=${url} alt=${item.caption ? `Photo: ${item.caption}` : "Photo"} onLoad=${onReady}/>`;
  }
  return html`<div class="media-view">${body}${item.caption && html`<p class="caption">${item.caption}</p>`}</div>`;
}
