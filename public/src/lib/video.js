// A 4leaf video in a chat is an ordinary (encrypted) message holding only its link, the same link "Copy link" gives.
const VIDEO = /^https:\/\/4leaf\.pages\.dev\/\?short=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
export const videoLink = (id) => `https://4leaf.pages.dev/?short=${id}`;
/** The id of the 4leaf video a message is, or null. */
export const videoOf = (body) => VIDEO.exec((body || "").trim())?.[1] || null;
