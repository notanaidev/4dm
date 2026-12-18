# 4dm

Quick, visual messaging: snap photos and short videos, chat with friends, and post stories that disappear after 24 hours. 4dm is a sister project of 4leaf and lives in its own repository and deployment. It shares no code, data, or configuration with 4leaf.

**Right now 4dm runs in demo mode.** There is no server yet, so:

- Accounts, chats, stories, photos, and videos stay in the browser that made them (localStorage and IndexedDB). Nothing is uploaded or sent anywhere.
- Messages you write say **"Not sent · demo"**, and your story says **"Only on this device"**. The app never claims something was delivered.
- Each new account starts with **sample** friends, conversations, and stories so you can try every feature. They're labelled "Sample", they never reply, and the "Delivered"/"Seen" labels in them are made up.

## What's in it

| Area | What works in demo mode |
| --- | --- |
| Sign up / sign in | Three-step sign-up (name, @username, emoji and colour), then a two-step intro. "Sign in" lists the demo accounts saved in this browser. Email sign-in is shown as not connected. |
| Camera (home) | Live camera (front/back, flash or screen flash). Tap for a photo, hold for up to 15 s of video, or use Photo/Video mode for keyboard and mouse. Pick from the device as a fallback. Clear messages when the camera is blocked, missing, or unsupported. |
| Preview and send | Caption, view timer for photos (3/5/10 s or no limit), save to device, and send to any mix of friends plus My Story. |
| Chats | List with coloured status marks (photo, video, and chat each have their own colour; filled until opened). Conversations have day separators, times, delivery/read line, save in chat, copy, delete, and photo/video from the device. |
| Snaps | Received snaps are view-once with a countdown. After opening they show "Opened" and the media is deleted. |
| Stories | The ring around each avatar is a countdown: the arc is how much of the newest post's 24 hours is left. New and seen sections, plus a full-screen viewer (tap, hold to pause, arrow keys, Space, swipe down, reply). Expired posts are deleted automatically. |
| Friends | My friends, incoming and outgoing requests, Quick Add, and search by name or @username. |
| Profiles | Your profile (edit name, username, bio, emoji, colour) and other people's profiles (chat, snap, remove, block). |
| Settings | Privacy (who can message me, story audience, read receipts, Quick Add), chat deletion (after viewing, after 24 h, never), photo timer, blocked list, sign out, and delete account. Settings that need a server say so. |

Layouts are mobile first. From 960 px wide there's a side panel, and from 1100 px the chat list stays beside the open conversation. Controls are keyboard reachable with visible focus, dialogs trap focus and close on Esc, and motion is reduced when the system asks. An axe-core check of every screen reports no violations.

## Run it locally

Needs Node 20 or newer. There are no dependencies to install.

```sh
npm run dev      # http://localhost:8788
npm test         # unit tests for the rules (story expiry, chat clean-up, usernames, demo labels)
```

The camera only works on a secure page. `localhost` counts; a LAN IP over plain http doesn't.

## Project layout

```
public/                 everything that's deployed (static, no build step)
  index.html
  _headers              security headers for Cloudflare Pages (CSP, camera/mic permissions)
  src/
    main.js             starts the app
    store.js            demo data layer: every action the screens use (the place to plug in a server)
    router.js           #/hash routes
    lib/                pure logic, unit tested: rules.js, time.js, seed.js (sample data), media.js (IndexedDB)
    ui/                 icons, shared components (avatar + story ring, sheet, toast, switch…), media viewer
    views/              one file per area: auth, onboarding, camera, chats, stories, friends, profile, shell
    vendor/             Preact + htm (single file, see vendor/LICENSES.md)
  styles/               base (tokens, type, controls), components, screens
  fonts/                Unbounded (titles) and Atkinson Hyperlegible (text), self-hosted, Latin subsets, OFL
test/                   node --test
scripts/serve.js        local static server
```

The code uses Preact with htm (JSX-like templates without a build step), so Cloudflare Pages serves `public/` as is.

## Deploy to Cloudflare Pages

The site is plain static files in `public/`.

**Option A: deploy from your machine (Direct Upload).**

```sh
npx wrangler pages deploy public --project-name 4dm
```

**Option B: Git integration (deploys on every push).** In Cloudflare: Workers & Pages → Create → Pages → Connect to Git → pick the `4dm` repository. Use framework preset: none, build command: *(empty)*, build output directory: `public`.

A project created by Direct Upload can't be switched to Git integration later. To move from A to B, create a new Git-connected project, or deploy from GitHub Actions with `wrangler pages deploy` and a `CLOUDFLARE_API_TOKEN` secret.

## Going live: what needs connecting

Everything the screens do goes through `store.*` in `public/src/store.js`. Going live means swapping those actions for calls to a backend, and removing `lib/seed.js` and the demo labels. **Don't reuse 4leaf's backend:** create separate projects and keys for 4dm.

1. **Accounts.** An auth service, for example a new Supabase project (email + Google) or Clerk. Replace `createAccount`, `signIn`, `signOut`, and `deleteAccount`, and make usernames unique on the server.
2. **Database.** Tables for:
   - `profiles` (name, username, emoji, hue, bio)
   - `friend_requests` and `friendships`
   - `blocks`
   - `messages` (kind, text, media key, created_at, delivered_at, viewed_at/opened_at, saved, seconds)
   - `stories` (media key, caption, created_at, expires_at = created_at + 24h)
   - `story_views`
   - `settings`

   Access rules should allow messages only between friends who haven't blocked each other, honour the "who can message me" setting, and limit story visibility to `storyAudience`.
3. **Real-time delivery.** Realtime subscriptions (Supabase Realtime, or a Cloudflare Durable Object per conversation). These drive the delivered and seen states and live chat. Respect the read-receipt setting on the server.
4. **Media storage.** A private Cloudflare R2 bucket. Uploads go straight from the browser using short-lived signed URLs from a Pages Function (`functions/api/upload.js`), with the R2 credentials stored as Pages environment secrets. View-once snaps are deleted after opening, and a scheduled job deletes expired stories and old chats according to each person's settings.
5. **Notifications (optional).** Web Push with a VAPID key pair (private key as a server secret) plus a service worker.
6. **Secrets.** Only public keys (for example a Supabase anon key) may appear in `public/`. Everything else goes in Cloudflare Pages environment variables or the backend's secret store.
7. **Before launch.** Remove sample data and "Demo" labels, add terms and a privacy policy, add age checks, and set up reporting and moderation for messages and stories.

## Licences

The app code is the author's own. The vendored Preact (MIT) and htm (Apache-2.0) are listed in `public/src/vendor/LICENSES.md`. The fonts are under the SIL Open Font License (see `public/fonts/`).
