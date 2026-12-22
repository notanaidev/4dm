-- 4leaf DMs: listen to a song together. Applied after calls-push.sql; touches no 4leaf table.
-- The song itself is in an ordinary (encrypted) message. This only says which message is playing in a chat, where in the
-- song it is, and who's listening, so the server never learns what anyone plays together.

create table public.dm_music (
  conversation_id uuid primary key references public.dm_conversations(id) on delete cascade,
  message_id uuid not null references public.dm_messages(id) on delete cascade,
  started_by uuid references auth.users(id) on delete set null,
  active boolean not null default true,
  playing boolean not null default true,
  position double precision not null default 0, -- seconds into the song at "at"
  at timestamptz not null default now(),
  length double precision,                      -- seconds; the first player to load the song fills it in
  listeners uuid[] not null default '{}'
);
create index dm_music_message on public.dm_music (message_id);
create index dm_music_starter on public.dm_music (started_by);
alter table public.dm_music enable row level security;
revoke all on public.dm_music from anon, authenticated;
grant select on public.dm_music to authenticated;
create policy "see what's playing in your chats" on public.dm_music for select to authenticated using (public.dm_is_member(conversation_id));
alter publication supabase_realtime add table public.dm_music;

-- What a player needs: the row, and the server's clock to line up with.
create function public.dm_music_now(cid uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('row', to_jsonb(m), 'now', clock_timestamp()) from public.dm_music m
    where m.conversation_id = cid and m.active and public.dm_is_member(cid);
$$;

-- Play a song message for everyone. Whoever is already listening in this chat moves on to the new song.
create function public.dm_music_play(cid uuid, mid uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not public.dm_can_post(cid) then raise exception 'You can''t play music in this chat.'; end if;
  if not exists (select 1 from public.dm_messages where id = mid and conversation_id = cid and kind = 'text') then
    raise exception 'That song isn''t in this chat any more.';
  end if;
  insert into public.dm_music as m (conversation_id, message_id, started_by, listeners) values (cid, mid, me, array[me])
    on conflict (conversation_id) do update set message_id = mid, started_by = me, active = true, playing = true, position = 0, at = now(), length = null,
      listeners = case when m.active then array(select distinct unnest(m.listeners || me)) else array[me] end;
  return public.dm_music_now(cid);
end $$;

-- Pause, resume or move, for everyone listening. "mid" is the song you mean, so a late tap can't touch the next one.
create function public.dm_music_set(cid uuid, mid uuid, play boolean, pos double precision) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.dm_can_post(cid) then raise exception 'You can''t change the music in this chat.'; end if;
  update public.dm_music set playing = play, position = least(greatest(coalesce(pos, 0), 0), 86400), at = now()
    where conversation_id = cid and message_id = mid and active and auth.uid() = any (listeners);
  return public.dm_music_now(cid);
end $$;

create function public.dm_music_join(cid uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.dm_can_post(cid) then raise exception 'You can''t listen in this chat.'; end if;
  update public.dm_music set listeners = array_append(listeners, auth.uid())
    where conversation_id = cid and active and not auth.uid() = any (listeners);
  return public.dm_music_now(cid);
end $$;

-- Stop listening. The music ends when nobody's left.
create function public.dm_music_leave(cid uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.dm_music set listeners = array_remove(listeners, auth.uid()), active = cardinality(array_remove(listeners, auth.uid())) > 0
    where conversation_id = cid and active and auth.uid() = any (listeners);
end $$;

-- A listener's player says how long the song is, once.
create function public.dm_music_length(cid uuid, mid uuid, secs double precision) returns void language sql security definer set search_path = '' as $$
  update public.dm_music set length = secs
    where conversation_id = cid and message_id = mid and active and length is null and secs between 1 and 86400 and auth.uid() = any (listeners);
$$;

-- The song finished for a listener. Only believed near the end, so nobody cuts it short for the others.
create function public.dm_music_end(cid uuid, mid uuid) returns void language sql security definer set search_path = '' as $$
  update public.dm_music set active = false, listeners = '{}'
    where conversation_id = cid and message_id = mid and active and auth.uid() = any (listeners)
      and (length is null or position + case when playing then extract(epoch from now() - at) else 0 end >= length - 10);
$$;

revoke execute on function public.dm_music_now(uuid), public.dm_music_play(uuid, uuid), public.dm_music_set(uuid, uuid, boolean, double precision),
  public.dm_music_join(uuid), public.dm_music_leave(uuid), public.dm_music_length(uuid, uuid, double precision), public.dm_music_end(uuid, uuid) from public, anon;
grant execute on function public.dm_music_now(uuid), public.dm_music_play(uuid, uuid), public.dm_music_set(uuid, uuid, boolean, double precision),
  public.dm_music_join(uuid), public.dm_music_leave(uuid), public.dm_music_length(uuid, uuid, double precision), public.dm_music_end(uuid, uuid) to authenticated;

-- Song searches, kept a week: YouTube allows 100 new ones a day for the whole app. Only the dm-music function reads this.
create table public.dm_music_searches (
  q text primary key,
  results jsonb not null,
  searched_by uuid references auth.users(id) on delete set null,
  fetched_at timestamptz not null default now()
);
create index dm_music_searches_who on public.dm_music_searches (searched_by, fetched_at);
alter table public.dm_music_searches enable row level security;
revoke all on public.dm_music_searches from anon, authenticated;
