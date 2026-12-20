-- Encryption hardening, from an independent review of e2ee.sql before launch.

-- ---------- Removed devices are kept (marked), so copies they locked can still be checked ----------
-- Clients only accept a chat key copy locked by a device of someone in the chat. A removed device's public key has
-- to stay known for that, so removing a device now marks it instead of deleting it.
alter table public.dm_devices add column removed_at timestamptz;
revoke delete on public.dm_devices from authenticated;
drop policy "remove own device" on public.dm_devices;

-- You can also see the devices that locked key copies for your devices (they may belong to someone who has left).
-- (A helper, so this rule and dm_keys' rule don't call each other forever.)
create function public.dm_locked_for_me(dev uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.dm_keys k join public.dm_devices mine on mine.id = k.device_id
    where k.by_device = dev and mine.user_id = auth.uid());
$$;
revoke all on function public.dm_locked_for_me(uuid) from public, anon;
grant execute on function public.dm_locked_for_me(uuid) to authenticated;
drop policy "see devices of people you chat with" on public.dm_devices;
create policy "see devices of people you chat with" on public.dm_devices for select to authenticated using (
  public.dm_shares_chat(user_id) or public.dm_locked_for_me(id));

-- Remove one of your devices: it stops getting notifications and key copies, and its own copies are dropped.
create function public.dm_remove_device(dev uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.dm_devices set removed_at = now() where id = dev and user_id = auth.uid() and removed_at is null;
  if not found then return; end if;
  delete from public.dm_keys where device_id = dev;
  -- subscriptions saved before devices existed can't be told apart, so they go too (they re-save when their app opens)
  delete from public.dm_push_subs where user_id = auth.uid() and (device_id = dev or device_id is null);
end $$;
revoke all on function public.dm_remove_device(uuid) from public, anon;
grant execute on function public.dm_remove_device(uuid) to authenticated;

-- Removed devices don't count toward the limit, and your own devices unseen for 30 days are removed first.
create or replace function public.dm_devices_limit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.dm_devices set removed_at = now()
    where user_id = new.user_id and removed_at is null and last_seen_at < now() - interval '30 days';
  delete from public.dm_keys k using public.dm_devices d where k.device_id = d.id and d.user_id = new.user_id and d.removed_at > now() - interval '1 minute';
  if (select count(*) from public.dm_devices where user_id = new.user_id and removed_at is null) >= 20 then
    raise exception 'Too many devices on this account. Remove old ones in Safety.';
  end if;
  return new;
end $$;

-- Only devices still in use: a chat's devices, missing copies, sharing.
create or replace function public.dm_chat_devices(cid uuid) returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(d.id order by d.id), '{}') from public.dm_members m join public.dm_devices d on d.user_id = m.user_id
  where m.conversation_id = cid and d.removed_at is null;
$$;

create or replace function public.dm_key_publish(cid uuid, ver int, by uuid, keys jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); bykey text; want uuid[]; got uuid[]; mems uuid[];
begin
  if not public.dm_is_member(cid) then raise exception 'You''re not in that chat.'; end if;
  select public_key into bykey from public.dm_devices where id = by and user_id = me and removed_at is null;
  if bykey is null then raise exception 'This device isn''t set up for encryption. Reload 4dm.'; end if;
  if ver <> coalesce((select max(version) from public.dm_key_versions where conversation_id = cid), 0) + 1 then
    raise exception 'key_conflict' using errcode = 'P0002';
  end if;
  want := public.dm_chat_devices(cid);
  select coalesce(array_agg(distinct (k->>'device')::uuid order by (k->>'device')::uuid), '{}') into got from jsonb_array_elements(keys) k;
  if got <> want then raise exception 'key_conflict' using errcode = 'P0002'; end if;
  select array_agg(user_id order by user_id) into mems from public.dm_members where conversation_id = cid;
  insert into public.dm_key_versions (conversation_id, version, created_by, members, devices) values (cid, ver, me, mems, want);
  insert into public.dm_keys (conversation_id, version, device_id, by_device, by_key, wrapped, iv, salt)
    select cid, ver, (k->>'device')::uuid, by, bykey, k->>'wrapped', k->>'iv', k->>'salt' from jsonb_array_elements(keys) k;
exception when unique_violation then raise exception 'key_conflict' using errcode = 'P0002';
end $$;

create or replace function public.dm_keys_missing(by uuid) returns table (conversation_id uuid, version int, device_id uuid, public_key text)
language sql stable security definer set search_path = '' as $$
  select k.conversation_id, k.version, d.id, d.public_key
  from public.dm_keys k
  join public.dm_members m on m.conversation_id = k.conversation_id
  join public.dm_devices d on d.user_id = m.user_id and d.removed_at is null
  where k.device_id = by and exists (select 1 from public.dm_devices mine where mine.id = by and mine.user_id = auth.uid() and mine.removed_at is null)
    and public.dm_is_member(k.conversation_id)
    and not exists (select 1 from public.dm_keys x where x.conversation_id = k.conversation_id and x.version = k.version and x.device_id = d.id)
  order by k.conversation_id, k.version, d.id
  limit 500;
$$;

create or replace function public.dm_key_share(by uuid, keys jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); bykey text; k jsonb; n int := 0;
begin
  select public_key into bykey from public.dm_devices where id = by and user_id = me and removed_at is null;
  if bykey is null then raise exception 'This device isn''t set up for encryption. Reload 4dm.'; end if;
  if jsonb_array_length(keys) > 200 then raise exception 'Too many at once.'; end if;
  for k in select * from jsonb_array_elements(keys) loop
    if not public.dm_is_member((k->>'cid')::uuid)
      or not exists (select 1 from public.dm_keys mine where mine.conversation_id = (k->>'cid')::uuid and mine.version = (k->>'ver')::int and mine.device_id = by)
      or not exists (select 1 from public.dm_devices d join public.dm_members m on m.user_id = d.user_id
        where d.id = (k->>'device')::uuid and d.removed_at is null and m.conversation_id = (k->>'cid')::uuid) then continue; end if;
    insert into public.dm_keys (conversation_id, version, device_id, by_device, by_key, wrapped, iv, salt)
      values ((k->>'cid')::uuid, (k->>'ver')::int, (k->>'device')::uuid, by, bykey, k->>'wrapped', k->>'iv', k->>'salt')
      on conflict do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- ---------- A device can drop a copy addressed to it that won't open, so a good one can be handed over ----------
create policy "drop broken keys for your devices" on public.dm_keys for delete to authenticated
  using (exists (select 1 from public.dm_devices d where d.id = device_id and d.user_id = (select auth.uid())));
grant delete on public.dm_keys to authenticated;

-- ---------- The database enforces encryption and key changes ----------
-- New or edited text from people must be encrypted (system lines like "started a call" are written by the
-- database itself), and must use the chat's newest key, made for exactly today's members and devices. So a
-- sender whose app missed someone leaving, or a device being removed, gets 'key_conflict' and makes a new key.
create or replace function public.dm_messages_before() returns trigger language plpgsql security definer set search_path = '' as $$
declare v record;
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
  if new.kind = 'text' and (tg_op = 'INSERT' or new.body is distinct from old.body or new.ct is distinct from old.ct) then
    if new.body is not null then
      raise exception 'Messages must be encrypted. Reload 4dm to get the latest version.' using errcode = 'P0001';
    end if;
    if new.ct is not null then
      select * into v from public.dm_key_versions where conversation_id = new.conversation_id order by version desc limit 1;
      if v.version is distinct from new.kv
        or v.members is distinct from (select array_agg(user_id order by user_id) from public.dm_members where conversation_id = new.conversation_id)
        or exists (select 1 from unnest(v.devices) x(id) left join public.dm_devices d on d.id = x.id where d.id is null or d.removed_at is not null)
        -- a device removed since may have been handed this key later (it isn't in v.devices then)
        or exists (select 1 from public.dm_devices d join public.dm_members m on m.user_id = d.user_id
          where m.conversation_id = new.conversation_id and d.removed_at > v.created_at) then
        raise exception 'key_conflict' using errcode = 'P0002';
      end if;
    end if;
  end if;
  return new;
end $$;

-- ---------- Leaving 4dm removes your devices outright ----------
-- (dm_clear_me already deletes them; its delete runs as the function owner, so it isn't affected by the revoke.)
