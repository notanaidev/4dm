-- 4leaf DMs: watch videos together, and roles in topics. Applied after music.sql and reach.sql; touches no 4leaf table.

-- ---------- Watching together ----------
-- Several 4leaf videos can sit in one message; "item" is the one that's on. A late tap about the video before does nothing.
alter table public.dm_music add column item int not null default 0;

create or replace function public.dm_music_play(cid uuid, mid uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not public.dm_can_post(cid) then raise exception 'You can''t play music in this chat.'; end if;
  if not exists (select 1 from public.dm_messages where id = mid and conversation_id = cid and kind = 'text') then
    raise exception 'That song isn''t in this chat any more.';
  end if;
  insert into public.dm_music as m (conversation_id, message_id, started_by, listeners) values (cid, mid, me, array[me])
    on conflict (conversation_id) do update set message_id = mid, item = 0, started_by = me, active = true, playing = true, position = 0, at = now(), length = null,
      listeners = case when m.active then array(select distinct unnest(m.listeners || me)) else array[me] end;
  return public.dm_music_now(cid);
end $$;

drop function public.dm_music_set(uuid, uuid, boolean, double precision);
create function public.dm_music_set(cid uuid, mid uuid, play boolean, pos double precision, it int default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.dm_can_post(cid) then raise exception 'You can''t change the music in this chat.'; end if;
  update public.dm_music set playing = play, position = least(greatest(coalesce(pos, 0), 0), 86400), at = now()
    where conversation_id = cid and message_id = mid and active and auth.uid() = any (listeners) and (it is null or item = it);
  return public.dm_music_now(cid);
end $$;

drop function public.dm_music_length(uuid, uuid, double precision);
create function public.dm_music_length(cid uuid, mid uuid, secs double precision, it int default null) returns void language sql security definer set search_path = '' as $$
  update public.dm_music set length = secs
    where conversation_id = cid and message_id = mid and active and length is null and secs between 1 and 86400 and auth.uid() = any (listeners)
      and (it is null or item = it);
$$;

-- On to another video of the list. Everyone's player asks when a video ends; only the first one counts.
create function public.dm_music_step(cid uuid, mid uuid, was int, nxt int) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.dm_can_post(cid) then raise exception 'You can''t change the video in this chat.'; end if;
  update public.dm_music set item = nxt, playing = true, position = 0, at = now(), length = null
    where conversation_id = cid and message_id = mid and active and item = was and nxt between 0 and 19 and auth.uid() = any (listeners)
      and (was <> nxt or now() - at > interval '2 seconds');
  return public.dm_music_now(cid);
end $$;

revoke execute on function public.dm_music_set(uuid, uuid, boolean, double precision, int), public.dm_music_length(uuid, uuid, double precision, int),
  public.dm_music_step(uuid, uuid, int, int) from public, anon;
grant execute on function public.dm_music_set(uuid, uuid, boolean, double precision, int), public.dm_music_length(uuid, uuid, double precision, int),
  public.dm_music_step(uuid, uuid, int, int) to authenticated;

-- ---------- Roles in topics ----------
-- The owner makes roles and gives each member at most one. A role that can manage may remove members, rename and delete
-- chats, and reset the invite link. The owner alone handles roles and the topic's name.
create table public.dm_topic_roles (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.dm_topics(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 24 and name = btrim(name) and name !~ '[\r\n\t]'),
  color text not null check (color ~ '^#[0-9a-f]{6}$'),
  manage boolean not null default false,
  created_at timestamptz not null default now()
);
create index dm_topic_roles_topic on public.dm_topic_roles (topic_id);
alter table public.dm_topic_members add column role_id uuid references public.dm_topic_roles(id) on delete set null;
create index dm_topic_members_role on public.dm_topic_members (role_id) where role_id is not null;
alter table public.dm_topic_roles enable row level security;
revoke all on public.dm_topic_roles from anon, authenticated;
grant select on public.dm_topic_roles to authenticated;
create policy "see roles in own topics" on public.dm_topic_roles for select to authenticated using (public.dm_in_topic(topic_id));
alter publication supabase_realtime add table public.dm_topic_roles;

-- Internal: can someone manage a topic?
create function public.dm_topic_manages(tid uuid, who uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.dm_topics where id = tid and owner_id = who)
    or exists (select 1 from public.dm_topic_members m join public.dm_topic_roles r on r.id = m.role_id where m.topic_id = tid and m.user_id = who and r.manage);
$$;

create function public.dm_role_save(tid uuid, rid uuid, rname text, rcolor text, rmanage boolean) returns uuid language plpgsql security definer set search_path = '' as $$
declare out uuid;
begin
  if not public.dm_topic_owner(tid) then raise exception 'Only the topic owner can change roles.'; end if;
  if char_length(btrim(coalesce(rname, ''))) not between 1 and 24 then raise exception 'Role names are 1 to 24 characters.'; end if;
  if rid is null then
    if (select count(*) from public.dm_topic_roles where topic_id = tid) >= 20 then raise exception 'A topic holds 20 roles at most.'; end if;
    insert into public.dm_topic_roles (topic_id, name, color, manage) values (tid, btrim(rname), lower(rcolor), coalesce(rmanage, false)) returning id into out;
  else
    update public.dm_topic_roles set name = btrim(rname), color = lower(rcolor), manage = coalesce(rmanage, false) where id = rid and topic_id = tid returning id into out;
    if out is null then raise exception 'That role was deleted.'; end if;
  end if;
  return out;
end $$;

create function public.dm_role_delete(tid uuid, rid uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.dm_topic_owner(tid) then raise exception 'Only the topic owner can change roles.'; end if;
  delete from public.dm_topic_roles where id = rid and topic_id = tid;
end $$;

-- rid null: no role.
create function public.dm_role_give(tid uuid, who uuid, rid uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.dm_topic_owner(tid) then raise exception 'Only the topic owner can give roles.'; end if;
  if rid is not null and not exists (select 1 from public.dm_topic_roles where id = rid and topic_id = tid) then raise exception 'That role was deleted.'; end if;
  update public.dm_topic_members set role_id = rid where topic_id = tid and user_id = who;
end $$;

create or replace function public.dm_topic_reset_invite(tid uuid) returns text language plpgsql security definer set search_path = '' as $$
declare code text := left(replace(gen_random_uuid()::text, '-', ''), 12);
begin
  if not public.dm_topic_manages(tid, auth.uid()) then raise exception 'Only people who manage the topic can reset the link.'; end if;
  update public.dm_topics set invite_code = code where id = tid;
  return code;
end $$;

create or replace function public.dm_topic_kick(tid uuid, who uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.dm_topic_manages(tid, auth.uid()) or who = auth.uid() then raise exception 'Only people who manage the topic can remove members.'; end if;
  if not public.dm_topic_owner(tid) and public.dm_topic_manages(tid, who) then raise exception 'Only the topic owner can remove someone who manages the topic.'; end if;
  if not exists (select 1 from public.dm_topic_members where topic_id = tid and user_id = who) then return; end if;
  perform public.dm_system(public.dm_topic_home(tid), 'removed @' || (select username from public.profiles where id = who));
  perform public.dm_topic_drop(tid, who);
end $$;

create or replace function public.dm_rename_channel(cid uuid, cname text) returns void language plpgsql security definer set search_path = '' as $$
declare slug text := public.dm_slug(cname);
begin
  if not public.dm_topic_manages((select topic_id from public.dm_conversations where id = cid), auth.uid()) then
    raise exception 'Only people who manage the topic can rename chats.';
  end if;
  if slug is null then raise exception 'Give the chat a name.'; end if;
  update public.dm_conversations set name = slug where id = cid and kind = 'channel';
  perform public.dm_system(cid, 'renamed this chat to #' || slug);
end $$;

create or replace function public.dm_delete_channel(cid uuid) returns void language plpgsql security definer set search_path = '' as $$
declare tid uuid := (select topic_id from public.dm_conversations where id = cid);
begin
  if not public.dm_topic_manages(tid, auth.uid()) then raise exception 'Only people who manage the topic can delete chats.'; end if;
  if (select count(*) from public.dm_conversations where topic_id = tid) <= 1 then
    raise exception 'A topic needs at least one chat.';
  end if;
  delete from public.dm_conversations where id = cid;
end $$;

revoke execute on function public.dm_topic_manages(uuid, uuid), public.dm_role_save(uuid, uuid, text, text, boolean), public.dm_role_delete(uuid, uuid),
  public.dm_role_give(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.dm_role_save(uuid, uuid, text, text, boolean), public.dm_role_delete(uuid, uuid), public.dm_role_give(uuid, uuid, uuid) to authenticated;

-- 4leaf profile pictures may be GIFs.
update storage.buckets set allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif'] where id = 'mytube-media';
