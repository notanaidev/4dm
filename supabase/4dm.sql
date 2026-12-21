-- 4dm's backend: Discord-style DMs and group chats (no servers).
-- Runs in 4leaf's Supabase project and shares its accounts (auth.users), profiles and block list
-- (public.blocks), but only reads those. Everything 4dm writes lives in dm_* tables and functions,
-- so 4leaf's own tables and code are untouched.

-- ---------- Tables ----------
create table public.dm_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  dm_from text not null default 'friends' check (dm_from in ('friends', 'everyone')),
  discoverable boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.dm_friendships (
  requester uuid not null references auth.users(id) on delete cascade,
  addressee uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  primary key (requester, addressee),
  check (requester <> addressee)
);
create unique index dm_friendships_pair on public.dm_friendships (least(requester, addressee), greatest(requester, addressee));
create index dm_friendships_addressee on public.dm_friendships (addressee);

create table public.dm_conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('dm', 'group')),
  name text check (name is null or (char_length(name) between 1 and 60 and name = btrim(name))),
  owner_id uuid references auth.users(id) on delete set null,
  dm_key text unique, -- "<smaller id>:<larger id>" for DMs, so each pair has one
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  check ((kind = 'dm') = (dm_key is not null))
);

create table public.dm_members (
  conversation_id uuid not null references public.dm_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index dm_members_user on public.dm_members (user_id);

create table public.dm_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.dm_conversations(id) on delete cascade,
  author_id uuid default auth.uid() references auth.users(id) on delete set null,
  kind text not null default 'text' check (kind in ('text', 'system')),
  body text check (body is null or char_length(body) between 1 and 4000),
  -- Cloudinary public id, "4dm/<author>/<uuid>"; media_kind says how to show it.
  media_path text check (media_path is null or media_path ~ ('^4dm/' || author_id::text || '/[0-9a-f-]{36}$')),
  media_kind text check (media_kind in ('image', 'video')),
  media_w int check (media_w between 1 and 20000),
  media_h int check (media_h between 1 and 20000),
  reply_to uuid references public.dm_messages(id) on delete set null,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  check (body is not null or media_path is not null),
  check ((media_path is null) = (media_kind is null))
);
create index dm_messages_convo on public.dm_messages (conversation_id, created_at desc);
create index dm_messages_author on public.dm_messages (author_id, created_at);
create index dm_messages_media on public.dm_messages (media_path) where media_path is not null;
create index dm_messages_reply on public.dm_messages (reply_to) where reply_to is not null;

create table public.dm_reactions (
  message_id uuid not null references public.dm_messages(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
create index dm_reactions_user on public.dm_reactions (user_id);

-- Cloudinary files no message uses any more; the dm-media function deletes them.
create table public.dm_media_trash (
  path text primary key,
  kind text not null,
  added_at timestamptz not null default now()
);

-- ---------- Helpers (relative to the signed-in user, so they reveal nothing about others) ----------
create function public.dm_is_blocked(other uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks
    where (blocker_id = auth.uid() and blocked_id = other) or (blocker_id = other and blocked_id = auth.uid()));
$$;
create function public.dm_is_friend(other uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.dm_friendships where accepted_at is not null
    and ((requester = auth.uid() and addressee = other) or (requester = other and addressee = auth.uid())));
$$;
create function public.dm_is_member(cid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.dm_members where conversation_id = cid and user_id = auth.uid());
$$;
-- May the signed-in user post in this conversation? In a DM, not if either of you blocked the other.
create function public.dm_can_post(cid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.dm_is_member(cid) and not public.is_banned()
    and not exists (select 1 from public.dm_conversations c join public.dm_members m on m.conversation_id = c.id
      where c.id = cid and c.kind = 'dm' and m.user_id <> auth.uid() and public.dm_is_blocked(m.user_id));
$$;

-- ---------- Row level security ----------
alter table public.dm_settings enable row level security;
alter table public.dm_friendships enable row level security;
alter table public.dm_conversations enable row level security;
alter table public.dm_members enable row level security;
alter table public.dm_messages enable row level security;
alter table public.dm_reactions enable row level security;
alter table public.dm_media_trash enable row level security;

create policy "own settings" on public.dm_settings for select to authenticated using (user_id = (select auth.uid()));
create policy "create own settings" on public.dm_settings for insert to authenticated with check (user_id = (select auth.uid()));
create policy "edit own settings" on public.dm_settings for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "see own friendships" on public.dm_friendships for select to authenticated
  using ((select auth.uid()) in (requester, addressee));
create policy "remove own friendships" on public.dm_friendships for delete to authenticated
  using ((select auth.uid()) in (requester, addressee));

create policy "see own conversations" on public.dm_conversations for select to authenticated using (public.dm_is_member(id));
create policy "see fellow members" on public.dm_members for select to authenticated using (public.dm_is_member(conversation_id));

create policy "read messages" on public.dm_messages for select to authenticated using (public.dm_is_member(conversation_id));
create policy "send messages" on public.dm_messages for insert to authenticated
  with check (author_id = (select auth.uid()) and kind = 'text' and public.dm_can_post(conversation_id)
    and (reply_to is null or exists (select 1 from public.dm_messages r where r.id = dm_messages.reply_to and r.conversation_id = dm_messages.conversation_id)));
create policy "edit own messages" on public.dm_messages for update to authenticated
  using (author_id = (select auth.uid()) and kind = 'text') with check (author_id = (select auth.uid()));
create policy "delete own messages" on public.dm_messages for delete to authenticated
  using (author_id = (select auth.uid()) and kind = 'text');

create policy "see reactions" on public.dm_reactions for select to authenticated
  using (exists (select 1 from public.dm_messages m where m.id = message_id));
create policy "react" on public.dm_reactions for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.dm_messages m where m.id = message_id and public.dm_can_post(m.conversation_id)));
create policy "unreact" on public.dm_reactions for delete to authenticated using (user_id = (select auth.uid()));
-- dm_media_trash: no policies, only the functions below touch it.

-- Only the columns people may set themselves; everything else goes through the functions below.
revoke all on public.dm_settings, public.dm_friendships, public.dm_conversations, public.dm_members,
  public.dm_messages, public.dm_reactions, public.dm_media_trash from anon, authenticated;
grant select, insert, update on public.dm_settings to authenticated;
grant select, delete on public.dm_friendships to authenticated;
grant select on public.dm_conversations, public.dm_members to authenticated;
grant select, delete on public.dm_messages to authenticated;
grant insert (id, conversation_id, author_id, body, media_path, media_kind, media_w, media_h, reply_to) on public.dm_messages to authenticated;
grant update (body) on public.dm_messages to authenticated;
grant select, delete on public.dm_reactions to authenticated;
grant insert (message_id, user_id, emoji) on public.dm_reactions to authenticated;

-- ---------- Triggers ----------
create function public.dm_messages_before() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.kind = 'text' and (select count(*) from public.dm_messages
        where author_id = new.author_id and created_at > now() - interval '1 minute') >= 30 then
      raise exception 'Slow down: 30 messages a minute at most.' using errcode = 'P0001';
    end if;
  elsif new.body is distinct from old.body then
    if old.body is null then raise exception 'Only text can be edited.'; end if;
    new.edited_at := now();
  end if;
  return new;
end $$;
create trigger dm_messages_before before insert or update on public.dm_messages for each row execute function public.dm_messages_before();

create function public.dm_messages_after() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.dm_conversations set last_message_at = new.created_at where id = new.conversation_id;
    update public.dm_members set last_read_at = new.created_at where conversation_id = new.conversation_id and user_id = new.author_id;
  elsif old.media_path is not null then
    insert into public.dm_media_trash (path, kind) values (old.media_path, old.media_kind) on conflict do nothing;
  end if;
  return null;
end $$;
create trigger dm_messages_after after insert or delete on public.dm_messages for each row execute function public.dm_messages_after();

-- ---------- Functions the app calls ----------
create function public.dm_system(cid uuid, txt text) returns void language sql security definer set search_path = '' as $$
  insert into public.dm_messages (conversation_id, author_id, kind, body) values (cid, auth.uid(), 'system', txt);
$$;

-- Send or accept a friend request. Returns 'requested', 'friends' or 'already'.
create function public.dm_request(other uuid) returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or other is null or other = me then raise exception 'You can''t add yourself.'; end if;
  if public.is_banned() or public.dm_is_blocked(other) then raise exception 'You can''t add this person.'; end if;
  if not exists (select 1 from public.profiles where id = other and banned_at is null) then raise exception 'That account doesn''t exist.'; end if;
  update public.dm_friendships set accepted_at = now() where requester = other and addressee = me and accepted_at is null;
  if found then return 'friends'; end if;
  insert into public.dm_friendships (requester, addressee) values (me, other) on conflict do nothing;
  return case when found then 'requested' else 'already' end;
end $$;

-- Add a friend by exact username (Discord's "Add Friend" box).
create function public.dm_request_username(uname text) returns text language plpgsql security definer set search_path = '' as $$
declare other uuid;
begin
  select id into other from public.profiles where username = lower(ltrim(trim(uname), '@')) and banned_at is null;
  if other is null then raise exception 'No one goes by that username. Check the spelling.'; end if;
  return public.dm_request(other);
end $$;

create function public.dm_accept(other uuid) returns boolean language sql security definer set search_path = '' as $$
  update public.dm_friendships set accepted_at = now()
  where requester = other and addressee = auth.uid() and accepted_at is null and not public.dm_is_blocked(other)
  returning true;
$$;

-- People you could add: username or name matches, skipping anyone hidden from search or blocked.
create function public.dm_search(q text) returns table (id uuid, username text, display_name text, avatar_url text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name, p.avatar_url from public.profiles p
  left join public.dm_settings s on s.user_id = p.id
  where length(trim(q)) >= 2 and p.id <> auth.uid() and p.banned_at is null and coalesce(s.discoverable, true)
    and not public.dm_is_blocked(p.id)
    and (p.username like replace(replace(lower(ltrim(trim(q), '@')), '_', '\_'), '%', '\%') || '%'
      or p.display_name ilike '%' || replace(replace(trim(q), '_', '\_'), '%', '\%') || '%')
  order by p.username like lower(ltrim(trim(q), '@')) || '%' desc, p.username
  limit 20;
$$;

-- Open (or create) your DM with someone. Friends can always DM; others only if they allow it.
create function public.dm_open_dm(other uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); k text; cid uuid;
begin
  if me is null or other is null or other = me then raise exception 'Pick someone else to message.'; end if;
  k := least(me, other)::text || ':' || greatest(me, other)::text;
  select id into cid from public.dm_conversations where dm_key = k;
  if cid is not null then return cid; end if;
  if public.is_banned() or public.dm_is_blocked(other) then raise exception 'You can''t message this person.'; end if;
  if not public.dm_is_friend(other) and not coalesce((select dm_from = 'everyone' from public.dm_settings where user_id = other), false) then
    raise exception 'They only take messages from friends. Send a friend request first.';
  end if;
  insert into public.dm_conversations (kind, dm_key) values ('dm', k) on conflict (dm_key) do nothing returning id into cid;
  if cid is null then select id into cid from public.dm_conversations where dm_key = k; return cid; end if;
  insert into public.dm_members (conversation_id, user_id) values (cid, me), (cid, other);
  return cid;
end $$;

-- Group chats hold up to 10 people, like Discord group DMs. You can only add your friends.
create function public.dm_add_members(cid uuid, people uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); p uuid; added text[] := '{}';
begin
  if not public.dm_is_member(cid) or (select kind from public.dm_conversations where id = cid) <> 'group' then
    raise exception 'You''re not in that group.';
  end if;
  foreach p in array coalesce(people, '{}') loop
    if p = me or exists (select 1 from public.dm_members where conversation_id = cid and user_id = p) then continue; end if;
    if not public.dm_is_friend(p) or public.dm_is_blocked(p) then raise exception 'You can only add your friends.'; end if;
    insert into public.dm_members (conversation_id, user_id) values (cid, p);
    added := added || (select username from public.profiles where id = p);
  end loop;
  if (select count(*) from public.dm_members where conversation_id = cid) > 10 then
    raise exception 'Group chats hold 10 people at most.';
  end if;
  if cardinality(added) > 0 then perform public.dm_system(cid, 'added @' || array_to_string(added, ', @')); end if;
end $$;

create function public.dm_create_group(people uuid[], gname text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); cid uuid;
begin
  if me is null or public.is_banned() then raise exception 'You can''t start a group.'; end if;
  if cardinality(coalesce(people, '{}')) < 1 then raise exception 'Pick at least one friend.'; end if;
  insert into public.dm_conversations (kind, name, owner_id) values ('group', nullif(btrim(gname), ''), me) returning id into cid;
  insert into public.dm_members (conversation_id, user_id) values (cid, me);
  perform public.dm_add_members(cid, people);
  return cid;
end $$;

create function public.dm_rename(cid uuid, gname text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.dm_is_member(cid) then raise exception 'You''re not in that group.'; end if;
  update public.dm_conversations set name = nullif(btrim(gname), '') where id = cid and kind = 'group';
  if not found then raise exception 'Only group chats have names.'; end if;
  perform public.dm_system(cid, case when nullif(btrim(gname), '') is null then 'removed the group name'
    else 'renamed the group to ' || btrim(gname) end);
end $$;

-- Leave a group. If the owner leaves, the longest-standing member takes over; the last one out deletes it.
create function public.dm_leave(cid uuid) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if (select kind from public.dm_conversations where id = cid) is distinct from 'group' or not public.dm_is_member(cid) then
    raise exception 'You''re not in that group.';
  end if;
  perform public.dm_system(cid, 'left the group');
  delete from public.dm_members where conversation_id = cid and user_id = me;
  if not exists (select 1 from public.dm_members where conversation_id = cid) then
    delete from public.dm_conversations where id = cid;
  else
    update public.dm_conversations set owner_id = (select user_id from public.dm_members where conversation_id = cid order by joined_at limit 1)
    where id = cid and owner_id = me;
  end if;
end $$;

create function public.dm_kick(cid uuid, who uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select owner_id from public.dm_conversations where id = cid and kind = 'group') is distinct from auth.uid() or who = auth.uid() then
    raise exception 'Only the group owner can remove people.';
  end if;
  delete from public.dm_members where conversation_id = cid and user_id = who;
  if found then perform public.dm_system(cid, 'removed @' || (select username from public.profiles where id = who)); end if;
end $$;

create function public.dm_mark_read(cid uuid) returns void language sql security definer set search_path = '' as $$
  update public.dm_members set last_read_at = now() where conversation_id = cid and user_id = auth.uid();
$$;

-- Your chat list: every conversation you're in, newest first, with members, last message and unread count.
create function public.dm_inbox() returns table (id uuid, kind text, name text, owner_id uuid, last_message_at timestamptz,
  members uuid[], unread int, last_body text, last_author uuid, last_kind text, last_media text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.kind, c.name, c.owner_id, c.last_message_at,
    (select array_agg(m2.user_id order by m2.joined_at) from public.dm_members m2 where m2.conversation_id = c.id),
    (select count(*)::int from public.dm_messages x where x.conversation_id = c.id and x.created_at > me.last_read_at
      and x.author_id is distinct from auth.uid() and x.kind = 'text'),
    l.body, l.author_id, l.kind, l.media_kind
  from public.dm_members me
  join public.dm_conversations c on c.id = me.conversation_id
  left join lateral (select body, author_id, kind, media_kind from public.dm_messages x
    where x.conversation_id = c.id order by x.created_at desc limit 1) l on true
  where me.user_id = auth.uid()
  order by c.last_message_at desc;
$$;

-- Up to 50 trashed files that no message uses any more, for the dm-media function to delete.
create function public.dm_take_trash() returns table (path text, kind text) language sql security definer set search_path = '' as $$
  with picked as (
    delete from public.dm_media_trash t where t.path in (select path from public.dm_media_trash order by added_at limit 50)
    returning t.path, t.kind
  )
  select p.path, p.kind from picked p where not exists (select 1 from public.dm_messages m where m.media_path = p.path);
$$;

-- Leave 4dm: your messages, groups, friends and settings go. Your 4leaf account stays.
create function public.dm_clear_me() returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); cid uuid;
begin
  if me is null then return; end if;
  for cid in select conversation_id from public.dm_members m join public.dm_conversations c on c.id = m.conversation_id
      where m.user_id = me and c.kind = 'group' loop
    perform public.dm_leave(cid);
  end loop;
  delete from public.dm_conversations c where c.kind = 'dm' and exists (select 1 from public.dm_members m where m.conversation_id = c.id and m.user_id = me);
  delete from public.dm_messages where author_id = me;
  delete from public.dm_reactions where user_id = me;
  delete from public.dm_friendships where me in (requester, addressee);
  delete from public.dm_settings where user_id = me;
end $$;

do $$
declare f text;
begin
  foreach f in array array['dm_is_blocked(uuid)', 'dm_is_friend(uuid)', 'dm_is_member(uuid)', 'dm_can_post(uuid)',
    'dm_messages_before()', 'dm_messages_after()', 'dm_system(uuid, text)', 'dm_request(uuid)', 'dm_request_username(text)',
    'dm_accept(uuid)', 'dm_search(text)', 'dm_open_dm(uuid)', 'dm_add_members(uuid, uuid[])', 'dm_create_group(uuid[], text)',
    'dm_rename(uuid, text)', 'dm_leave(uuid)', 'dm_kick(uuid, uuid)', 'dm_mark_read(uuid)', 'dm_inbox()',
    'dm_take_trash()', 'dm_clear_me()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
  end loop;
  -- Policies call the helpers as the signed-in user, so they need these; the rest are the app's API.
  foreach f in array array['dm_is_blocked(uuid)', 'dm_is_friend(uuid)', 'dm_is_member(uuid)', 'dm_can_post(uuid)',
    'dm_request(uuid)', 'dm_request_username(text)', 'dm_accept(uuid)', 'dm_search(text)', 'dm_open_dm(uuid)',
    'dm_add_members(uuid, uuid[])', 'dm_create_group(uuid[], text)', 'dm_rename(uuid, text)', 'dm_leave(uuid)',
    'dm_kick(uuid, uuid)', 'dm_mark_read(uuid)', 'dm_inbox()', 'dm_take_trash()', 'dm_clear_me()'] loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Supabase grants new functions to signed-in users by default; these three are internal only.
revoke execute on function public.dm_system(uuid, text), public.dm_messages_before(), public.dm_messages_after() from authenticated, anon, public;

-- Live updates (each person only receives rows they're allowed to see).
alter publication supabase_realtime add table public.dm_messages, public.dm_reactions, public.dm_members,
  public.dm_conversations, public.dm_friendships;

-- ---------- Applied after the above ----------
-- Live delete events skip row level security and carry the row's primary key to every listener.
-- Give these tables an opaque id as primary key so a delete reveals nothing about who or what.
alter table public.dm_friendships add column id uuid not null default gen_random_uuid();
alter table public.dm_friendships drop constraint dm_friendships_pkey;
alter table public.dm_friendships add primary key (id);
alter table public.dm_friendships add constraint dm_friendships_unique unique (requester, addressee);

alter table public.dm_members add column id uuid not null default gen_random_uuid();
alter table public.dm_members drop constraint dm_members_pkey;
alter table public.dm_members add primary key (id);
alter table public.dm_members add constraint dm_members_unique unique (conversation_id, user_id);

alter table public.dm_reactions add column id uuid not null default gen_random_uuid();
alter table public.dm_reactions drop constraint dm_reactions_pkey;
alter table public.dm_reactions add primary key (id);
alter table public.dm_reactions add constraint dm_reactions_unique unique (message_id, user_id, emoji);

-- Typing indicators: private broadcast topics "dm:<conversation id>", members only.
-- 4leaf's channels are public ones, which these policies don't touch.
create policy "4dm members hear typing" on realtime.messages for select to authenticated
  using (case when realtime.topic() ~ '^dm:[0-9a-f-]{36}$' then public.dm_is_member(substr(realtime.topic(), 4)::uuid) else false end);
create policy "4dm members send typing" on realtime.messages for insert to authenticated
  with check (case when realtime.topic() ~ '^dm:[0-9a-f-]{36}$' then public.dm_is_member(substr(realtime.topic(), 4)::uuid) else false end);
