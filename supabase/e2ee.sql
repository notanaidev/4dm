-- End-to-end encrypted messages, device keys and new-device alerts.
--
-- How it works (the crypto is all in the app, public/src/lib/e2ee.js; the database only ever holds locked data):
--  * Every device makes an ECDH P-256 key pair. The private key never leaves the device; the public key is stored
--    here (dm_devices). Each device is one row: a Home Screen app and Safari on the same iPad are two devices.
--  * Every chat has a chat key (AES-256-GCM), with a version number (dm_key_versions). A new version is made when
--    the members change or a member's device is removed, so people who left can't read what comes after.
--  * Each version is "wrapped" (encrypted) once for every device of every member (dm_keys): ECDH between the
--    wrapping device and the receiving device, through HKDF, into an AES-GCM key that encrypts the chat key.
--  * Messages store ct/iv/kv (ciphertext, nonce, key version) instead of body. The server can't read them.
-- What the server still sees: who is in which chat, who sent a message and when, its size, and files
-- (photos, videos and voice messages aren't encrypted yet). The server is also trusted for the device list:
-- that's why a new device on your account sends you an alert.

-- ---------- Devices ----------
create table public.dm_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  public_key text not null check (public_key ~ '^[A-Za-z0-9_-]{87}$'), -- raw P-256 point, base64url (65 bytes)
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index dm_devices_user on public.dm_devices (user_id);
alter table public.dm_devices enable row level security;

-- Do you share a chat with this person? (Their devices are who you lock chat keys for.)
create function public.dm_shares_chat(uid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select uid = auth.uid() or exists (select 1 from public.dm_members a join public.dm_members b on b.conversation_id = a.conversation_id
    where a.user_id = auth.uid() and b.user_id = uid);
$$;
revoke all on function public.dm_shares_chat(uuid) from public, anon;
grant execute on function public.dm_shares_chat(uuid) to authenticated;

create policy "see devices of people you chat with" on public.dm_devices for select to authenticated using (public.dm_shares_chat(user_id));
create policy "add own device" on public.dm_devices for insert to authenticated with check (user_id = (select auth.uid()));
create policy "update own device" on public.dm_devices for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "remove own device" on public.dm_devices for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.dm_devices from anon, authenticated;
grant select, delete on public.dm_devices to authenticated;
grant insert (user_id, public_key, name) on public.dm_devices to authenticated;
grant update (name, last_seen_at) on public.dm_devices to authenticated;

-- 20 devices per account at most.
create function public.dm_devices_limit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.dm_devices where user_id = new.user_id) >= 20 then
    raise exception 'Too many devices on this account. Remove old ones in Safety.';
  end if;
  return new;
end $$;
revoke all on function public.dm_devices_limit() from public, anon, authenticated;
create trigger dm_devices_limit before insert on public.dm_devices for each row execute function public.dm_devices_limit();

-- ---------- Chat keys ----------
create table public.dm_key_versions (
  conversation_id uuid not null references public.dm_conversations(id) on delete cascade,
  version int not null check (version >= 1),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  members uuid[] not null,  -- who was in the chat when this key was made
  devices uuid[] not null,  -- the devices it was first locked for (a removed one means a new key is due)
  created_at timestamptz not null default now(),
  primary key (conversation_id, version)
);
alter table public.dm_key_versions enable row level security;
create policy "members see key versions" on public.dm_key_versions for select to authenticated using (public.dm_is_member(conversation_id));
revoke all on public.dm_key_versions from anon, authenticated;
grant select on public.dm_key_versions to authenticated;

create table public.dm_keys (
  conversation_id uuid not null,
  version int not null,
  device_id uuid not null references public.dm_devices(id) on delete cascade, -- the device this copy is locked for
  by_device uuid,                                                           -- the device that locked it
  by_key text not null check (by_key ~ '^[A-Za-z0-9_-]{87}$'),            -- its public key, kept so the copy still opens if that device is removed
  wrapped text not null check (wrapped ~ '^[A-Za-z0-9_-]{64}$'),           -- 32-byte key + 16-byte tag
  iv text not null check (iv ~ '^[A-Za-z0-9_-]{16}$'),
  salt text not null check (salt ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now(),
  primary key (conversation_id, version, device_id),
  foreign key (conversation_id, version) references public.dm_key_versions(conversation_id, version) on delete cascade
);
create index dm_keys_device on public.dm_keys (device_id);
alter table public.dm_keys enable row level security;
-- You only ever see the copies locked for your own devices. Copies are added only through the functions below.
create policy "see keys for your devices" on public.dm_keys for select to authenticated
  using (exists (select 1 from public.dm_devices d where d.id = device_id and d.user_id = (select auth.uid())));
revoke all on public.dm_keys from anon, authenticated;
grant select on public.dm_keys to authenticated;

-- The devices of the people in a chat right now.
create function public.dm_chat_devices(cid uuid) returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(d.id order by d.id), '{}') from public.dm_members m join public.dm_devices d on d.user_id = m.user_id where m.conversation_id = cid;
$$;
revoke all on function public.dm_chat_devices(uuid) from public, anon, authenticated;

-- Start a new chat key version, locked for every device of every member, all at once.
-- `keys` is [{ "device": uuid, "wrapped": .., "iv": .., "salt": .. }]. Fails if someone else started the same
-- version first (the app then loads theirs), or if any member's device is missing a copy.
create function public.dm_key_publish(cid uuid, ver int, by uuid, keys jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); bykey text; want uuid[]; got uuid[]; mems uuid[];
begin
  if not public.dm_is_member(cid) then raise exception 'You''re not in that chat.'; end if;
  select public_key into bykey from public.dm_devices where id = by and user_id = me;
  if bykey is null then raise exception 'This device isn''t set up for encryption. Reload 4dm.'; end if;
  if ver <> coalesce((select max(version) from public.dm_key_versions where conversation_id = cid), 0) + 1 then
    raise exception 'key_conflict' using errcode = 'P0002';
  end if;
  want := public.dm_chat_devices(cid);
  select coalesce(array_agg(distinct (k->>'device')::uuid order by (k->>'device')::uuid), '{}') into got from jsonb_array_elements(keys) k;
  if got <> want then raise exception 'key_conflict' using errcode = 'P0002'; end if; -- the device list changed meanwhile
  select array_agg(user_id order by user_id) into mems from public.dm_members where conversation_id = cid;
  insert into public.dm_key_versions (conversation_id, version, created_by, members, devices) values (cid, ver, me, mems, want);
  insert into public.dm_keys (conversation_id, version, device_id, by_device, by_key, wrapped, iv, salt)
    select cid, ver, (k->>'device')::uuid, by, bykey, k->>'wrapped', k->>'iv', k->>'salt' from jsonb_array_elements(keys) k;
exception when unique_violation then raise exception 'key_conflict' using errcode = 'P0002';
end $$;
revoke all on function public.dm_key_publish(uuid, int, uuid, jsonb) from public, anon;
grant execute on function public.dm_key_publish(uuid, int, uuid, jsonb) to authenticated;

-- Copies of chat keys that devices of current members are still missing, for versions your device `by` holds:
-- a member's new device, or someone newly added (who then can read the chat's history, as before).
create function public.dm_keys_missing(by uuid) returns table (conversation_id uuid, version int, device_id uuid, public_key text)
language sql stable security definer set search_path = '' as $$
  select k.conversation_id, k.version, d.id, d.public_key
  from public.dm_keys k
  join public.dm_members m on m.conversation_id = k.conversation_id
  join public.dm_devices d on d.user_id = m.user_id
  where k.device_id = by and exists (select 1 from public.dm_devices mine where mine.id = by and mine.user_id = auth.uid())
    and public.dm_is_member(k.conversation_id)
    and not exists (select 1 from public.dm_keys x where x.conversation_id = k.conversation_id and x.version = k.version and x.device_id = d.id)
  limit 500;
$$;
revoke all on function public.dm_keys_missing(uuid) from public, anon;
grant execute on function public.dm_keys_missing(uuid) to authenticated;

-- Hand over key copies: `keys` is [{ "cid", "ver", "device", "wrapped", "iv", "salt" }]. Only for devices of
-- current members, only versions that exist, and never replacing a copy a device already has.
create function public.dm_key_share(by uuid, keys jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); bykey text; k jsonb; n int := 0;
begin
  select public_key into bykey from public.dm_devices where id = by and user_id = me;
  if bykey is null then raise exception 'This device isn''t set up for encryption. Reload 4dm.'; end if;
  if jsonb_array_length(keys) > 200 then raise exception 'Too many at once.'; end if;
  for k in select * from jsonb_array_elements(keys) loop
    if not public.dm_is_member((k->>'cid')::uuid)
      or not exists (select 1 from public.dm_keys mine where mine.conversation_id = (k->>'cid')::uuid and mine.version = (k->>'ver')::int and mine.device_id = by)
      or not exists (select 1 from public.dm_devices d join public.dm_members m on m.user_id = d.user_id
        where d.id = (k->>'device')::uuid and m.conversation_id = (k->>'cid')::uuid) then continue; end if;
    insert into public.dm_keys (conversation_id, version, device_id, by_device, by_key, wrapped, iv, salt)
      values ((k->>'cid')::uuid, (k->>'ver')::int, (k->>'device')::uuid, by, bykey, k->>'wrapped', k->>'iv', k->>'salt')
      on conflict do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.dm_key_share(uuid, jsonb) from public, anon;
grant execute on function public.dm_key_share(uuid, jsonb) to authenticated;

-- ---------- Encrypted messages ----------
alter table public.dm_messages
  add column ct text check (ct is null or (char_length(ct) <= 24000 and ct ~ '^[A-Za-z0-9_-]+$')),
  add column iv text check (iv is null or iv ~ '^[A-Za-z0-9_-]{16}$'),
  add column kv int,
  add constraint dm_messages_enc_parts check ((ct is null) = (iv is null) and (ct is null) = (kv is null)),
  add constraint dm_messages_enc_or_plain check (ct is null or body is null),
  add constraint dm_messages_enc_key foreign key (conversation_id, kv) references public.dm_key_versions(conversation_id, version);
alter table public.dm_messages drop constraint dm_messages_check1;
alter table public.dm_messages add constraint dm_messages_has_content check (body is not null or ct is not null or media_path is not null);
grant insert (ct, iv, kv) on public.dm_messages to authenticated;
grant update (ct, iv, kv) on public.dm_messages to authenticated;

create or replace function public.dm_messages_before() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.kind = 'text' and (select count(*) from public.dm_messages
        where author_id = new.author_id and created_at > now() - interval '1 minute') >= 30 then
      raise exception 'Slow down: 30 messages a minute at most.' using errcode = 'P0001';
    end if;
  elsif new.body is distinct from old.body or new.ct is distinct from old.ct then
    if old.body is null and old.ct is null then raise exception 'Only text can be edited.'; end if;
    new.edited_at := now();
  end if;
  return new;
end $$;

-- The chat list's last-message preview now carries the encrypted fields too, for the app to decrypt.
drop function public.dm_inbox();
create function public.dm_inbox() returns table (id uuid, kind text, name text, owner_id uuid, last_message_at timestamptz,
  members uuid[], unread integer, last_body text, last_author uuid, last_kind text, last_media text, topic_id uuid,
  last_id uuid, last_ct text, last_iv text, last_kv int)
language sql stable security definer set search_path = '' as $$
  select c.id, c.kind, c.name, c.owner_id, c.last_message_at,
    (select array_agg(m2.user_id order by m2.joined_at) from public.dm_members m2 where m2.conversation_id = c.id),
    (select count(*)::int from public.dm_messages x where x.conversation_id = c.id and x.created_at > me.last_read_at
      and x.author_id is distinct from auth.uid() and x.kind = 'text'),
    l.body, l.author_id, l.kind, l.media_kind, c.topic_id, l.id, l.ct, l.iv, l.kv
  from public.dm_members me
  join public.dm_conversations c on c.id = me.conversation_id
  left join lateral (select x.id, x.body, x.author_id, x.kind, x.media_kind, x.ct, x.iv, x.kv from public.dm_messages x
    where x.conversation_id = c.id order by x.created_at desc limit 1) l on true
  where me.user_id = auth.uid()
  order by c.last_message_at desc;
$$;
revoke all on function public.dm_inbox() from public, anon;
grant execute on function public.dm_inbox() to authenticated;

-- ---------- Notifications per device ----------
-- A subscription belongs to a device, so removing a device stops its notifications, and an encrypted message's
-- notification can carry that device's locked key copy (the phone decrypts the text itself).
alter table public.dm_push_subs add column device_id uuid references public.dm_devices(id) on delete cascade;
drop function public.dm_push_save(text, text, text);
create function public.dm_push_save(ep text, key text, secret text, dev uuid default null) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if dev is not null and not exists (select 1 from public.dm_devices where id = dev and user_id = me) then dev := null; end if;
  insert into public.dm_push_subs (user_id, endpoint, p256dh, auth, device_id) values (me, ep, key, secret, dev)
    on conflict (endpoint) do update set user_id = me, p256dh = excluded.p256dh, auth = excluded.auth, device_id = excluded.device_id, created_at = now();
  delete from public.dm_push_subs where id in (select id from public.dm_push_subs where user_id = me order by created_at desc offset 10);
end $$;
revoke all on function public.dm_push_save(text, text, text, uuid) from public, anon;
grant execute on function public.dm_push_save(text, text, text, uuid) to authenticated;

-- ---------- New-device alerts ----------
create or replace function public.dm_push_hook() returns trigger language plpgsql security definer set search_path = '' as $$
declare ev text; rid uuid;
begin
  if tg_table_name = 'dm_messages' then
    if new.kind <> 'text' or not exists (select 1 from public.dm_members m join public.dm_push_subs s on s.user_id = m.user_id
        where m.conversation_id = new.conversation_id and m.user_id is distinct from new.author_id) then return null; end if;
    ev := 'message'; rid := new.id;
  elsif tg_table_name = 'dm_calls' then
    if tg_op = 'INSERT' then ev := 'call';
    elsif old.ended_at is null and new.ended_at is not null and not new.answered then ev := 'missed';
    else return null; end if;
    rid := new.id;
  elsif tg_table_name = 'dm_devices' then
    -- only accounts that already had a device: the very first one is just you setting up
    if not exists (select 1 from public.dm_devices where user_id = new.user_id and id <> new.id) then return null; end if;
    ev := 'device'; rid := new.id;
  else
    if tg_op = 'INSERT' then ev := 'request';
    elsif old.accepted_at is null and new.accepted_at is not null then ev := 'accepted';
    else return null; end if;
    rid := new.id;
  end if;
  perform net.http_post(
    url := 'https://vnserqkirzpuxnnqmouc.supabase.co/functions/v1/dm-push',
    body := jsonb_build_object('event', ev, 'id', rid),
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-dm-hook', (select decrypted_secret from vault.decrypted_secrets where name = 'dm_push_hook')),
    timeout_milliseconds := 5000);
  return null;
end $$;
create trigger dm_push_device after insert on public.dm_devices for each row execute function public.dm_push_hook();

-- ---------- Realtime, and leaving 4dm ----------
alter publication supabase_realtime add table public.dm_devices, public.dm_keys, public.dm_key_versions;

create or replace function public.dm_clear_me() returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); cid uuid; tid uuid;
begin
  if me is null then return; end if;
  update public.dm_call_members set left_at = now() where user_id = me and left_at is null;
  for tid in select topic_id from public.dm_topic_members where user_id = me loop
    perform public.dm_leave_topic(tid);
  end loop;
  for cid in select conversation_id from public.dm_members m join public.dm_conversations c on c.id = m.conversation_id
      where m.user_id = me and c.kind = 'group' loop
    perform public.dm_leave(cid);
  end loop;
  delete from public.dm_conversations c where c.kind = 'dm' and exists (select 1 from public.dm_members m where m.conversation_id = c.id and m.user_id = me);
  delete from public.dm_messages where author_id = me;
  delete from public.dm_reactions where user_id = me;
  delete from public.dm_friendships where me in (requester, addressee);
  delete from public.dm_settings where user_id = me;
  delete from public.dm_push_subs where user_id = me;
  delete from public.dm_status where user_id = me;
  delete from public.dm_profiles where user_id = me;
  delete from public.dm_notes where owner_id = me;
  delete from public.dm_devices where user_id = me; -- and with them every key copy locked for them
end $$;
revoke execute on function public.dm_clear_me() from public, anon;
grant execute on function public.dm_clear_me() to authenticated;
