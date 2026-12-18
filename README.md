# 4dm

Discord-style direct messages and group chats, without servers. 4dm is a
separate app from 4leaf, but it uses the same accounts: you sign in with your
4leaf email and password.

Live: https://4dm.pages.dev

## What it does

- **Friends:** add by username, accept or cancel requests, remove, block.
  Blocks are shared with 4leaf.
- **Chats:** 1-on-1 DMs, and named group chats of up to 10 people. Owners can
  rename, add and remove people. Anyone can leave; ownership passes on.
- **Messages:** replies, edits, deletes, emoji reactions, image and video
  attachments, typing indicators, unread counts, live delivery.
- **Privacy:** choose whether anyone or only friends can DM you, and whether
  people can find you in search.

Not included: voice or video calls, online status, servers or channels.

## How it is built

- `public/`: the whole site. Preact + htm, no build step. supabase-js loads
  from jsDelivr with a pinned integrity hash.
- `supabase/4dm.sql`: the backend, already applied to the shared 4leaf
  Supabase project. It only adds `dm_*` tables and functions and reads 4leaf's
  `profiles` and `blocks`; it does not change any 4leaf table. Every table has
  row-level security; you only see chats you are in.
- `supabase/functions/dm-media/`: signs Cloudinary uploads into the `4dm/`
  folder, cancels unused uploads, and deletes files whose message was deleted.
  Uses the Cloudinary secrets already stored in Supabase. No secret is in the
  client.

## Run locally

```sh
npm run dev     # http://localhost:8788
npm test        # unit tests for the formatting and grouping helpers
```

Local runs talk to the live Supabase project, so you need a real 4leaf account.

## Deploy

Cloudflare Pages project `4dm`, uploaded straight from `public/` (no build).
With Wrangler: `npx wrangler pages deploy public --project-name 4dm`.

## Setup still needed in Supabase

- Auth → URL Configuration → Redirect URLs: add `https://4dm.pages.dev/**`.
  Without it, sign-up confirmation and password-reset emails send people to
  4leaf instead of 4dm.

## Known limits

- Uploads count toward the same 50-per-day limit as 4leaf uploads.
- Typing indicators use Supabase broadcast; they are best-effort.
- Messages are limited to 4,000 characters and 30 per minute per person.
