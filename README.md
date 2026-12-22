# 4dm

People see it as **4leaf DMs**: everything on screen is 4leaf-branded (name, wordmark, icons). "4dm" is only the
code name (this repo, storage keys, the encryption labels, which must never change).

Discord-style direct messages and group chats, without servers. 4dm is a
separate app from 4leaf, but it uses the same accounts: you sign in with your
4leaf email and password.

Live: https://4dm.pages.dev

## Starting instantly

- `index.html` lists every module as `<link rel="modulepreload">`, so the browser fetches them all at once. After
  adding or removing a module, run `node scripts/preload.js` (`--check` says whether the list is current).
- The service worker keeps the app's files (everything `index.html` lists, plus supabase-js) as one saved copy and
  starts 4dm from it. Each open checks the files in the background; if anything changed, a new copy is saved and
  4dm offers to reload. So after a deploy, the first open still shows the old version for that one visit.
- 4dm remembers the chat list (names, pictures, chats, unread counts) on the device and shows it straight away while
  the server is asked for the latest. Message previews are stored encrypted, as the server sends them, and opened
  with the chat keys this device already holds. Signing out deletes it.

## Notifications

Phones show the message text: 4dm keeps the chat keys it has opened and checked in IndexedDB as plain bytes (Safari
can't read the device's own key inside a service worker), and the service worker decrypts the push with them. The
server still only ever sends ciphertext. Signing out deletes the kept keys.

## 4leaf and 4dm: one website

4dm lives inside 4leaf at **https://4leaf.pages.dev/dm/**. 4leaf's `functions/dm/[[path]].js` (a Cloudflare Pages
Function) serves everything under `/dm/` from this project's deployment, 4dm.pages.dev, so pushing here still
deploys 4dm. Inside 4leaf, 4dm uses 4leaf's own sign-in (same site, same session), its service worker is scoped to
`/dm/`, and the clover in the navigation goes back to the 4leaf page you came from.

The two apps share one design: the same navigation (`.appnav`), colours, fonts and light/dark choice
(`myfyp_theme`). Change one of these in 4leaf's `index.html` and it has to change here too, in
`public/index.html` and the top of `public/styles/app.css`.

Being one site means 4dm's encryption keys share storage with 4leaf: a script injected into any 4leaf page could
use them. Keep that in mind when changing how 4leaf shows user content.

The old address, 4dm.pages.dev, now hands that device's chat keys to your other devices (including 4dm inside
4leaf) and then sends you there. Older messages show as locked on a new device until some device that has their
keys opens 4dm, so open the old 4dm app once after trying the new one.

## Privacy and security

4dm is built to be private first.

- **Encrypted messages:** text is encrypted on your device before it's sent
  (AES-256-GCM, with a key per chat that's locked separately for every device
  in it using ECDH P-256). The server stores and relays only the encrypted
  text, and the database refuses unencrypted text. When someone leaves a chat
  or a device is removed, the next message gets a new key.
  Code: `public/src/lib/e2ee.js`, `public/src/secure.js`, `supabase/e2ee.sql`,
  `supabase/e2ee-hardening.sql`.
- **App lock:** a passcode, plus Face ID or a fingerprint where the device has
  one. Only a salted hash of the passcode is stored, on the device.
- **Who can reach me:** choose who can message you, call you, and add you to
  groups and topics. The server enforces these, not just the app.
- **New-device alerts and the Safety page** (`#/safety`): a checkup, your
  devices (with Remove and "Sign out everywhere"), and a plain summary of what
  is and isn't protected.

Not encrypted yet: photos, videos and voice messages (private links only chat
members get), group and topic names, messages sent before encryption was added,
and who talks to whom and when. The server also says which devices belong to
whom, and there's no way yet to compare devices with each other (like Signal's
safety numbers), so a dishonest server could slip in a device of its own. Notifications show the text only for
keys from devices this device has already checked.

## What it does

- **Friends:** add by username, accept or cancel requests, remove, block.
  Blocks are shared with 4leaf.
- **Chats:** 1-on-1 DMs, and named group chats of up to 10 people. Owners can
  rename, add and remove people. Anyone can leave; ownership passes on.
- **Messages:** replies, edits, deletes, emoji reactions, image and video
  attachments, voice messages, link previews, typing indicators, unread counts
  with a "New" line, "Seen" in DMs, live delivery.
- **Calls:** voice and video calls in DMs and group chats, up to 4 people in a
  call. Mute, camera on/off, switch camera, screen sharing (computers and iPad; iPad's sideways capture is turned upright, with a
  Turn button if it's still wrong), ringing
  screen, "call in progress" bar to join, and a small call panel while you look
  at other chats.
- **Ringing:** an incoming call plays a looping ringtone while 4dm is open (it starts at your first tap
  if the browser blocked sound), and you hear a ringback tone while calling. With 4dm closed, the call
  notification comes again every 6 s for about 30 s, until someone answers or the call ends.
- **Camera filters:** the mask button in a video call: face filters, funny warps and colour looks, plus background blur. They're
  drawn on your device (WebGL and MediaPipe face mesh, about 10 MB the first time), and what's sent is the finished picture.
  To add one, add a line to `FILTERS` in `public/src/filters.js`.
- **Songs:** the music button in a call's controls plays a song in the call and leaves it in the chat as a card (an
  ordinary encrypted message with a YouTube link in it). Anyone can replay a card for themselves. In a call, whoever taps Listen hears it at the same place, anyone listening can pause or skip for
  everyone, and mute is only for you. The sound comes from YouTube's own player in an iframe, driven by messages, so no
  YouTube script runs on this page; YouTube is only contacted when you press play. The server knows which message is
  playing in a chat, not which song. Schema: `supabase/music.sql`. Searching by name needs a `YOUTUBE_API_KEY` secret
  (YouTube Data API v3, 100 searches a day); pasting a link works without it (`supabase/functions/dm-music/`).
  YouTube blocks some official uploads on other sites (player error 150) and its search can't tell: a song is only sent to
  the chat once it really plays, and a blocked one is swapped for another upload of the same song from the results.
- **Phone notifications:** new messages, incoming and missed calls, friend
  requests. Turned on per device in Settings. On iPhone and iPad they only work
  after adding 4dm to the Home Screen (iOS 16.4 or later).
- **Topics:** Discord-style spaces with several chats each (see below).
- **In calls:** a green ring on whoever's talking, a volume slider on each person's tile, a soundboard
  (10 recorded CC0 sound effects from SFX Kit in `public/sounds/board`, which everyone hears; one per person every 2 s), background blur (Google's MediaPipe selfie model,
  bundled in `public/src/vendor/mediapipe` and fetched only when first turned on), and a pop-out video window.
  Leaving the app on iPhone/iPad pauses your mic, camera and screen sharing (Apple does this to every website):
  others see "away", and coming back restarts what it can and offers "Share again".
- **Profiles:** a banner, profile colour, up to 5 links, and "Playing / Listening to / Watching", set in
  Settings (stored in 4dm's own `dm_profiles`, not 4leaf's profiles). Private notes about people, seen only
  by you. Schema: `supabase/profiles-notes.sql`.
- **You, in the corner:** a floating bar with your picture, name and status (tap it for your profile, status and settings) and a
  bell that opens What's new: friend requests and unread chats, mentions first (`public/src/views/mebar.js`).
- **@mentions:** type `@` for a list of the people in the chat, or `@everyone` in groups and topics. A message that mentions
  you is highlighted, its chat gets an `@` badge, and the notification says "mentioned you". They're plain text inside the
  encrypted message, so your device finds them itself and the server never knows who was mentioned.
- **Appearance:** dark, light or match the device; a pick of 4 ringtones; a first-visit tour (replay in Settings).
- **Statuses:** say how you feel ("🍔 Hungry", "😴 Sleepy", or your own words) for an
  hour, 4 hours, today or this week. Only friends and people you share a chat with see it.
  Schema and rules: `supabase/status.sql`.
- **Online dots and sounds:** see who has 4dm open; soft sounds for messages and
  calls, switched off per device in Settings.
- **Privacy:** choose whether anyone or only friends can DM you, whether people
  can find you in search, and whether you show as online.

Icons are Phosphor (bold, with solid versions for active states).

## How it is built

- `public/`: the whole site. Preact + htm, no build step. supabase-js loads
  from jsDelivr with a pinned integrity hash.
- `supabase/4dm.sql`: the backend, already applied to the shared 4leaf
  Supabase project. It only adds `dm_*` tables and functions and reads 4leaf's
  `profiles` and `blocks`; it does not change any 4leaf table. Every table has
  row-level security; you only see chats you are in.
- `supabase/calls-push.sql`: calls (who is in which call) and notification
  subscriptions, applied after `4dm.sql`. The push keys live in Supabase Vault.
- `supabase/functions/dm-push/`: sends the phone notifications. Only the
  database calls it, with a secret from the vault.
- `public/sw.js`: shows notifications and opens the right chat when tapped.
  It caches nothing.
- `supabase/functions/dm-media/`: signs Cloudinary uploads into the `4dm/`
  folder, cancels unused uploads, and deletes files whose message was deleted.
  Uses the Cloudinary secrets already stored in Supabase. No secret is in the
  client.

## Run locally

```sh
npm run dev     # http://localhost:8788
npm test        # unit tests: formatting, routes, and the encryption (lock, open, refuse tampering)
```

After changing the message rules in the database, run `supabase/checks.sql` in the Supabase SQL editor: it
rolls everything back and shows one row per check (send, reply, refused fake replies and impersonation).

Local runs talk to the live Supabase project, so you need a real 4leaf account.

## Topics

Topics are Discord-style spaces: a topic has members and several chats (`#general`, `#advice`…).
Each topic chat is an ordinary conversation (`kind = 'channel'`) with every topic member in it, so
messages, calls, voice, reactions and notifications work the same as in group chats. Joining is by
invite: members add friends or share the topic's invite link (`/#/join/<code>`); the owner can reset it.
Calls in topic chats don't ring anyone; people drop in. Schema and rules: `supabase/topics.sql`.

## Deploy

Every push to `main` deploys automatically: the Cloudflare Pages project `4dm`
is connected to this repo and publishes the `public/` folder as is (no build
step). Pushes to other branches get their own preview address.

The Supabase functions in `supabase/functions/` are not deployed by a push;
deploy them separately with `npx supabase functions deploy <name>`.

## Known limits

- Calls connect phones directly to each other with no relay server. On some
  networks (often mobile data, school or work Wi-Fi) two people can't reach
  each other; the call then says "Couldn't connect". Adding a TURN relay (for
  example Cloudflare's) would fix that.
- Group calls send your video to every other person, so 4 people is the limit.
- The ring sound only plays while 4dm is open and you've tapped the page once.
  With 4dm closed you get a notification instead.

- Uploads count toward the same 50-per-day limit as 4leaf uploads.
- Typing indicators use Supabase broadcast; they are best-effort.
- Messages are limited to 4,000 characters and 30 per minute per person.
