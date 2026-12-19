-- Topics: Discord-style spaces. A topic has members and several chats.
-- Each topic chat is an ordinary dm_conversations row (kind 'channel'), and every topic member is a member
-- of every chat in it, so messages, calls, voice, reactions, unread counts and notifications work unchanged.
-- Joining is by invite only: a member adds friends, or shares the topic's invite link.

create table public.dm_topics (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40 and name = btrim(name)),
  icon text check (icon is null or char_length(icon) between 1 and 16), -- an emoji
  owner_id uuid references auth.users(id) on delete set null,
  invite_code text unique check (invite_code ~ '^[0-9a-f]{12}$'),
  created_at timestamptz not null default now()
);

create table public.dm_topic_members (
  id uuid primary key default gen_random_uuid(), -- opaque, so live delete events reveal nothing
  topic_id uuid not null references public.dm_topics(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  unique (topic_id, user_id)
);
create index dm_topic_members_user on public.dm_topic_members (user_id);

alter table public.dm_conversations add column topic_id uuid references public.dm_topics(id) on delete cascade;
create index dm_conversations_topic on public.dm_conversations (topic_id) where topic_id is not null;
alter table public.dm_conversations drop constraint dm_conversations_kind_check;
alter table public.dm_conversations add constraint dm_conversations_kind_check check (kind in ('dm', 'group', 'channel'));
alter table public.dm_conversations add constraint dm_conversations_channel_check
  check ((kind = 'channel') = (topic_id is not null) and (kind <> 'channel' or name is not null));

-- ---------- Helpers ----------
create function public.dm_in_topic(tid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.dm_topic_members where topic_id = tid and user_id = auth.uid());
$$;
create function public.dm_topic_owner(tid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.dm_topics where id = tid and owner_id = auth.uid());
$$;
-- Chat names look like Discord's: "#late-night-talks".
create function public.dm_slug(x text) returns text language sql immutable set search_path = '' as $$
  select nullif(left(btrim(regexp_replace(lower(btrim(ltrim(btrim(coalesce(x, '')), '#'))), '\s+', '-', 'g'), '-'), 40), '');
$$;
-- The topic's first chat, where joins and leaves are announced.
create function public.dm_topic_home(tid uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.dm_conversations where topic_id = tid order by created_at limit 1;
$$;

-- Internal: put someone in a topic and every chat in it.
create function public.dm_topic_enroll(tid uuid, who uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.dm_topic_members (topic_id, user_id) values (tid, who) on conflict do nothing;
  insert into public.dm_members (conversation_id, user_id)
    select c.id, who from public.dm_conversations c where c.topic_id = tid on conflict do nothing;
  if (select count(*) from public.dm_topic_members where topic_id = tid) > 100 then
    raise exception 'Topics hold 100 people at most.';
  end if;
end $$;

-- Internal: take someone out of a topic and all its chats. The last one out deletes the topic.
create function public.dm_topic_drop(tid uuid, who uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.dm_members m using public.dm_conversations c
    where m.conversation_id = c.id and c.topic_id = tid and m.user_id = who;
  delete from public.dm_topic_members where topic_id = tid and user_id = who;
  if not exists (select 1 from public.dm_topic_members where topic_id = tid) then
    delete from public.dm_topics where id = tid;
  else
    update public.dm_topics set owner_id = (select user_id from public.dm_topic_members where topic_id = tid order by joined_at limit 1)
    where id = tid and owner_id = who;
  end if;
end $$;

-- Internal: a new chat in a topic, with every topic member in it.
create function public.dm_channel_new(tid uuid, cname text) returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid; slug text := public.dm_slug(cname);
begin
  if slug is null then raise exception 'Give the chat a name.'; end if;
  if (select count(*) from public.dm_conversations where topic_id = tid) >= 30 then raise exception 'A topic holds 30 chats at most.'; end if;
  insert into public.dm_conversations (kind, name, owner_id, topic_id) values ('channel', slug, auth.uid(), tid) returning id into cid;
  insert into public.dm_members (conversation_id, user_id) select cid, user_id from public.dm_topic_members where topic_id = tid;
  return cid;
end $$;

-- ---------- Row level security ----------
alter table public.dm_topics enable row level security;
alter table public.dm_topic_members enable row level security;
create policy "see own topics" on public.dm_topics for select to authenticated using (public.dm_in_topic(id));
create policy "see fellow topic members" on public.dm_topic_members for select to authenticated using (public.dm_in_topic(topic_id));
revoke all on public.dm_topics, public.dm_topic_members from anon, authenticated;
grant select on public.dm_topics, public.dm_topic_members to authenticated;

-- ---------- Functions the app calls ----------
create function public.dm_create_topic(tname text, ticon text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); tid uuid; cid uuid;
begin
  if me is null or public.is_banned() then raise exception 'You can''t make a topic.'; end if;
  if char_length(btrim(coalesce(tname, ''))) not between 1 and 40 then raise exception 'Topic names are 1 to 40 characters.'; end if;
  if (select count(*) from public.dm_topics where owner_id = me) >= 20 then raise exception 'You can own 20 topics at most.'; end if;
  insert into public.dm_topics (name, icon, owner_id) values (btrim(tname), nullif(btrim(coalesce(ticon, '')), ''), me) returning id into tid;
  insert into public.dm_topic_members (topic_id, user_id) values (tid, me);
  cid := public.dm_channel_new(tid, 'general');
  perform public.dm_system(cid, 'created the topic');
  return tid;
end $$;

create function public.dm_edit_topic(tid uuid, tname text, ticon text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.dm_topic_owner(tid) then raise exception 'Only the topic owner can change it.'; end if;
  if char_length(btrim(coalesce(tname, ''))) not between 1 and 40 then raise exception 'Topic names are 1 to 40 characters.'; end if;
  update public.dm_topics set name = btrim(tname), icon = nullif(btrim(coalesce(ticon, '')), '') where id = tid;
end $$;

-- Add friends to a topic. Anyone in the topic can.
create function public.dm_topic_add(tid uuid, people uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); p uuid; added text[] := '{}';
begin
  if not public.dm_in_topic(tid) or public.is_banned() then raise exception 'You''re not in that topic.'; end if;
  foreach p in array coalesce(people, '{}') loop
    if p = me or exists (select 1 from public.dm_topic_members where topic_id = tid and user_id = p) then continue; end if;
    if not public.dm_is_friend(p) or public.dm_is_blocked(p) then raise exception 'You can only add your friends.'; end if;
    perform public.dm_topic_enroll(tid, p);
    added := added || (select username from public.profiles where id = p);
  end loop;
  if cardinality(added) > 0 then perform public.dm_system(public.dm_topic_home(tid), 'added @' || array_to_string(added, ', @')); end if;
end $$;

-- The topic's invite link code (made on first ask). Anyone in the topic can share it.
create function public.dm_topic_invite(tid uuid) returns text language plpgsql security definer set search_path = '' as $$
declare code text;
begin
  if not public.dm_in_topic(tid) then raise exception 'You''re not in that topic.'; end if;
  select invite_code into code from public.dm_topics where id = tid;
  if code is null then
    code := left(replace(gen_random_uuid()::text, '-', ''), 12);
    update public.dm_topics set invite_code = code where id = tid;
  end if;
  return code;
end $$;

-- A new link; the old one stops working.
create function public.dm_topic_reset_invite(tid uuid) returns text language plpgsql security definer set search_path = '' as $$
declare code text := left(replace(gen_random_uuid()::text, '-', ''), 12);
begin
  if not public.dm_topic_owner(tid) then raise exception 'Only the topic owner can reset the link.'; end if;
  update public.dm_topics set invite_code = code where id = tid;
  return code;
end $$;

-- What an invite link leads to, before joining.
create function public.dm_topic_preview(code text) returns table (id uuid, name text, icon text, members int, joined boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.name, t.icon, (select count(*)::int from public.dm_topic_members m where m.topic_id = t.id), public.dm_in_topic(t.id)
  from public.dm_topics t where t.invite_code = lower(btrim(code)) and code ~* '^\s*[0-9a-f]{12}\s*$';
$$;

create function public.dm_join_topic(code text) returns uuid language plpgsql security definer set search_path = '' as $$
declare tid uuid;
begin
  if auth.uid() is null or public.is_banned() then raise exception 'You can''t join topics.'; end if;
  select id into tid from public.dm_topics where invite_code = lower(btrim(code));
  if tid is null then raise exception 'This invite link doesn''t work any more. Ask for a new one.'; end if;
  if public.dm_in_topic(tid) then return tid; end if;
  perform public.dm_topic_enroll(tid, auth.uid());
  perform public.dm_system(public.dm_topic_home(tid), 'joined the topic');
  return tid;
end $$;

create function public.dm_leave_topic(tid uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.dm_in_topic(tid) then raise exception 'You''re not in that topic.'; end if;
  perform public.dm_system(public.dm_topic_home(tid), 'left the topic');
  perform public.dm_topic_drop(tid, auth.uid());
end $$;

create function public.dm_topic_kick(tid uuid, who uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.dm_topic_owner(tid) or who = auth.uid() then raise exception 'Only the topic owner can remove people.'; end if;
  if not exists (select 1 from public.dm_topic_members where topic_id = tid and user_id = who) then return; end if;
  perform public.dm_system(public.dm_topic_home(tid), 'removed @' || (select username from public.profiles where id = who));
  perform public.dm_topic_drop(tid, who);
end $$;

-- Anyone in a topic can start a chat in it; the owner can rename or delete chats.
create function public.dm_create_channel(tid uuid, cname text) returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  if not public.dm_in_topic(tid) or public.is_banned() then raise exception 'You''re not in that topic.'; end if;
  cid := public.dm_channel_new(tid, cname);
  perform public.dm_system(cid, 'started this chat');
  return cid;
end $$;

create function public.dm_rename_channel(cid uuid, cname text) returns void language plpgsql security definer set search_path = '' as $$
declare slug text := public.dm_slug(cname);
begin
  if not public.dm_topic_owner((select topic_id from public.dm_conversations where id = cid)) then
    raise exception 'Only the topic owner can rename chats.';
  end if;
  if slug is null then raise exception 'Give the chat a name.'; end if;
  update public.dm_conversations set name = slug where id = cid and kind = 'channel';
  perform public.dm_system(cid, 'renamed this chat to #' || slug);
end $$;

create function public.dm_delete_channel(cid uuid) returns void language plpgsql security definer set search_path = '' as $$
declare tid uuid := (select topic_id from public.dm_conversations where id = cid);
begin
  if not public.dm_topic_owner(tid) then raise exception 'Only the topic owner can delete chats.'; end if;
  if (select count(*) from public.dm_conversations where topic_id = tid) <= 1 then
    raise exception 'A topic needs at least one chat.';
  end if;
  delete from public.dm_conversations where id = cid;
end $$;

-- The chat list now says which topic a chat belongs to.
drop function public.dm_inbox();
create function public.dm_inbox() returns table (id uuid, kind text, name text, owner_id uuid, last_message_at timestamptz,
  members uuid[], unread int, last_body text, last_author uuid, last_kind text, last_media text, topic_id uuid)
language sql stable security definer set search_path = '' as $$
  select c.id, c.kind, c.name, c.owner_id, c.last_message_at,
    (select array_agg(m2.user_id order by m2.joined_at) from public.dm_members m2 where m2.conversation_id = c.id),
    (select count(*)::int from public.dm_messages x where x.conversation_id = c.id and x.created_at > me.last_read_at
      and x.author_id is distinct from auth.uid() and x.kind = 'text'),
    l.body, l.author_id, l.kind, l.media_kind, c.topic_id
  from public.dm_members me
  join public.dm_conversations c on c.id = me.conversation_id
  left join lateral (select body, author_id, kind, media_kind from public.dm_messages x
    where x.conversation_id = c.id order by x.created_at desc limit 1) l on true
  where me.user_id = auth.uid()
  order by c.last_message_at desc;
$$;

-- Leaving 4dm also leaves your topics.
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
end $$;

-- Who may call what.
revoke execute on function public.dm_in_topic(uuid), public.dm_topic_owner(uuid), public.dm_slug(text), public.dm_topic_home(uuid),
  public.dm_topic_enroll(uuid, uuid), public.dm_topic_drop(uuid, uuid), public.dm_channel_new(uuid, text),
  public.dm_create_topic(text, text), public.dm_edit_topic(uuid, text, text), public.dm_topic_add(uuid, uuid[]),
  public.dm_topic_invite(uuid), public.dm_topic_reset_invite(uuid), public.dm_topic_preview(text), public.dm_join_topic(text),
  public.dm_leave_topic(uuid), public.dm_topic_kick(uuid, uuid), public.dm_create_channel(uuid, text),
  public.dm_rename_channel(uuid, text), public.dm_delete_channel(uuid), public.dm_inbox()
  from public, anon, authenticated;
-- The policies call dm_in_topic as the signed-in user; the rest are the app's API.
grant execute on function public.dm_in_topic(uuid), public.dm_create_topic(text, text), public.dm_edit_topic(uuid, text, text),
  public.dm_topic_add(uuid, uuid[]), public.dm_topic_invite(uuid), public.dm_topic_reset_invite(uuid), public.dm_topic_preview(text),
  public.dm_join_topic(text), public.dm_leave_topic(uuid), public.dm_topic_kick(uuid, uuid), public.dm_create_channel(uuid, text),
  public.dm_rename_channel(uuid, text), public.dm_delete_channel(uuid), public.dm_inbox()
  to authenticated;

alter publication supabase_realtime add table public.dm_topics, public.dm_topic_members;
