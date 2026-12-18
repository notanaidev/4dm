-- 4dm calls and phone notifications. Applied after 4dm.sql; touches no 4leaf table.

-- ---------- Calls ----------
-- One active call per chat. Peers connect to each other directly (WebRTC); this only tracks who is in it.
create table public.dm_calls (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.dm_conversations(id) on delete cascade,
  started_by uuid references auth.users(id) on delete set null,
  video boolean not null default false,
  message_id uuid references public.dm_messages(id) on delete set null, -- the "started a call" line in the chat
  participants int not null default 0,
  answered boolean not null default false,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create unique index dm_calls_active on public.dm_calls (conversation_id) where ended_at is null;
create index dm_calls_starter on public.dm_calls (started_by, created_at);

create table public.dm_call_members (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references public.dm_calls(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  left_at timestamptz,
  unique (call_id, user_id)
);
create index dm_call_members_user on public.dm_call_members (user_id);

alter table public.dm_calls enable row level security;
alter table public.dm_call_members enable row level security;
revoke all on public.dm_calls, public.dm_call_members from anon, authenticated;
grant select on public.dm_calls, public.dm_call_members to authenticated;
create policy "see calls in your chats" on public.dm_calls for select to authenticated using (public.dm_is_member(conversation_id));
create policy "see who is in calls in your chats" on public.dm_call_members for select to authenticated
  using (exists (select 1 from public.dm_calls c where c.id = call_id and public.dm_is_member(c.conversation_id)));

-- Is the signed-in user in this call right now?
create function public.dm_in_call(call uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.dm_call_members where call_id = call and user_id = auth.uid() and left_at is null);
$$;

-- Drop people whose app stopped checking in, recount, and end the call when it is empty
-- or nobody answered within a minute. Internal: called by the functions below.
create function public.dm_call_settle(call uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.dm_calls; n int; mins int; t0 timestamptz;
begin
  select * into c from public.dm_calls where id = call and ended_at is null for update;
  if not found then return; end if;
  update public.dm_call_members set left_at = last_seen
    where call_id = call and left_at is null and last_seen < now() - interval '40 seconds';
  if not c.answered and c.created_at < now() - interval '60 seconds' then
    update public.dm_call_members set left_at = now() where call_id = call and left_at is null;
  end if;
  select count(*) into n from public.dm_call_members where call_id = call and left_at is null;
  if n > 0 then
    update public.dm_calls set participants = n where id = call;
    return;
  end if;
  update public.dm_calls set participants = 0, ended_at = now() where id = call;
  select min(joined_at) into t0 from public.dm_call_members where call_id = call and user_id is distinct from c.started_by;
  mins := greatest(1, round(extract(epoch from now() - coalesce(t0, c.created_at)) / 60)::int);
  update public.dm_messages set body = case
      when not c.answered then 'called, but no one picked up'
      when mins < 60 then 'started a call that lasted ' || mins || case when mins = 1 then ' minute' else ' minutes' end
      else 'started a call that lasted ' || round(mins / 60.0, 1) || ' hours' end
    where id = c.message_id;
end $$;

create function public.dm_call_join(call uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.dm_calls; me uuid := auth.uid();
begin
  perform public.dm_call_settle(call);
  select * into c from public.dm_calls where id = call and ended_at is null for update;
  if not found or not public.dm_can_post(c.conversation_id) then raise exception 'That call has ended.'; end if;
  if not public.dm_in_call(call) and c.participants >= 4 then raise exception 'This call is full: 4 people at most.'; end if;
  insert into public.dm_call_members (call_id, user_id) values (call, me)
    on conflict (call_id, user_id) do update set left_at = null, last_seen = now(), joined_at = now();
  update public.dm_calls set participants = (select count(*) from public.dm_call_members where call_id = call and left_at is null),
    answered = answered or me is distinct from started_by
    where id = call;
end $$;

-- Start a call in a chat, or join the one already going there. Returns the call's id.
create function public.dm_call_start(cid uuid, vid boolean) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); call uuid; mid uuid;
begin
  if not public.dm_can_post(cid) then raise exception 'You can''t call in this chat.'; end if;
  select id into call from public.dm_calls where conversation_id = cid and ended_at is null;
  if call is not null then
    perform public.dm_call_settle(call);
    if exists (select 1 from public.dm_calls where id = call and ended_at is null) then
      perform public.dm_call_join(call);
      return call;
    end if;
  end if;
  if (select count(*) from public.dm_calls where started_by = me and created_at > now() - interval '10 minutes') >= 15 then
    raise exception 'Slow down: too many calls in a short time.';
  end if;
  begin
    insert into public.dm_messages (conversation_id, author_id, kind, body) values (cid, me, 'system', 'started a call') returning id into mid;
    insert into public.dm_calls (conversation_id, started_by, video, message_id, participants) values (cid, me, vid, mid, 1) returning id into call;
  exception when unique_violation then
    -- Someone else started one at the same moment: join theirs.
    select id into call from public.dm_calls where conversation_id = cid and ended_at is null;
    perform public.dm_call_join(call);
    return call;
  end;
  insert into public.dm_call_members (call_id, user_id) values (call, me);
  return call;
end $$;

-- Called every 15 seconds while you're in a call. Returns how many people are in it, or 0 if you're no longer in it.
create function public.dm_call_ping(call uuid) returns int language plpgsql security definer set search_path = '' as $$
begin
  update public.dm_call_members set last_seen = now() where call_id = call and user_id = auth.uid() and left_at is null;
  perform public.dm_call_settle(call);
  if not public.dm_in_call(call) then return 0; end if;
  return (select participants from public.dm_calls where id = call and ended_at is null);
end $$;

create function public.dm_call_leave(call uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.dm_call_members set left_at = now() where call_id = call and user_id = auth.uid() and left_at is null;
  perform public.dm_call_settle(call);
end $$;

-- Declining a 1-on-1 call ends it for the caller too. In a group, declining only stops your own ringing.
create function public.dm_call_decline(call uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.dm_calls;
begin
  select k.* into c from public.dm_calls k join public.dm_conversations v on v.id = k.conversation_id
    where k.id = call and k.ended_at is null and not k.answered and v.kind = 'dm' and public.dm_is_member(v.id)
      and k.started_by is distinct from auth.uid();
  if not found then return; end if;
  update public.dm_call_members set left_at = now() where call_id = call and left_at is null;
  perform public.dm_call_settle(call);
end $$;

-- Calls going on in your chats right now (cleaning up abandoned ones first).
create function public.dm_active_calls() returns setof public.dm_calls language plpgsql security definer set search_path = '' as $$
declare k uuid;
begin
  for k in select c.id from public.dm_calls c join public.dm_members m on m.conversation_id = c.conversation_id
      where m.user_id = auth.uid() and c.ended_at is null loop
    perform public.dm_call_settle(k);
  end loop;
  return query select c.* from public.dm_calls c join public.dm_members m on m.conversation_id = c.conversation_id
    where m.user_id = auth.uid() and c.ended_at is null;
end $$;

-- Call signaling: private broadcast topics "call:<call id>", only for people in that call.
create policy "4dm callers hear call" on realtime.messages for select to authenticated
  using (case when realtime.topic() ~ '^call:[0-9a-f-]{36}$' then public.dm_in_call(substr(realtime.topic(), 6)::uuid) else false end);
create policy "4dm callers send call" on realtime.messages for insert to authenticated
  with check (case when realtime.topic() ~ '^call:[0-9a-f-]{36}$' then public.dm_in_call(substr(realtime.topic(), 6)::uuid) else false end);

alter publication supabase_realtime add table public.dm_calls;

-- ---------- Phone notifications (Web Push) ----------
-- One row per device that turned notifications on. Only the push services' own hosts are accepted,
-- so the sender can never be pointed at another address.
create table public.dm_push_subs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) < 1000 and endpoint ~
    '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/'),
  p256dh text not null check (char_length(p256dh) between 20 and 200),
  auth text not null check (char_length(auth) between 8 and 100),
  created_at timestamptz not null default now()
);
create index dm_push_subs_user on public.dm_push_subs (user_id);
alter table public.dm_push_subs enable row level security; -- no policies: only the functions below touch it
revoke all on public.dm_push_subs from anon, authenticated;

create function public.dm_push_save(ep text, key text, secret text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first.'; end if;
  -- Same browser, different account: the device now belongs to whoever signed in last.
  insert into public.dm_push_subs (user_id, endpoint, p256dh, auth) values (me, ep, key, secret)
    on conflict (endpoint) do update set user_id = me, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  delete from public.dm_push_subs where id in (select id from public.dm_push_subs where user_id = me order by created_at desc offset 10);
end $$;

create function public.dm_push_remove(ep text) returns void language sql security definer set search_path = '' as $$
  delete from public.dm_push_subs where endpoint = ep and user_id = auth.uid();
$$;

-- Tell the dm-push function something happened. Only ids are sent; it looks everything else up itself.
create function public.dm_push_hook() returns trigger language plpgsql security definer set search_path = '' as $$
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
  else -- dm_friendships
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
create trigger dm_push_message after insert on public.dm_messages for each row execute function public.dm_push_hook();
create trigger dm_push_call after insert or update of ended_at on public.dm_calls for each row execute function public.dm_push_hook();
create trigger dm_push_friend after insert or update of accepted_at on public.dm_friendships for each row execute function public.dm_push_hook();

-- The dm-push function's keys, from the vault. Server only.
create function public.dm_push_config() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_object_agg(name, decrypted_secret) from vault.decrypted_secrets
  where name in ('dm_push_hook', 'dm_vapid_public', 'dm_vapid_private');
$$;

-- Leaving 4dm also forgets your devices.
create or replace function public.dm_clear_me() returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); cid uuid;
begin
  if me is null then return; end if;
  update public.dm_call_members set left_at = now() where user_id = me and left_at is null;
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
end $$;

-- Who may run what: the app's API for signed-in users, everything else server-only.
revoke execute on function public.dm_in_call(uuid), public.dm_call_settle(uuid), public.dm_call_join(uuid),
  public.dm_call_start(uuid, boolean), public.dm_call_ping(uuid), public.dm_call_leave(uuid), public.dm_call_decline(uuid),
  public.dm_active_calls(), public.dm_push_save(text, text, text), public.dm_push_remove(text), public.dm_push_hook(),
  public.dm_push_config() from public, anon, authenticated;
grant execute on function public.dm_in_call(uuid), public.dm_call_join(uuid), public.dm_call_start(uuid, boolean),
  public.dm_call_ping(uuid), public.dm_call_leave(uuid), public.dm_call_decline(uuid), public.dm_active_calls(),
  public.dm_push_save(text, text, text), public.dm_push_remove(text) to authenticated;
grant execute on function public.dm_push_config() to service_role;
-- dm_clear_me was replaced, so its grants are re-stated.
revoke execute on function public.dm_clear_me() from public, anon;
grant execute on function public.dm_clear_me() to authenticated;
