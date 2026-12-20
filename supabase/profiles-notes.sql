-- 4dm profile extras (banner, accent colour, links, activity) and private notes about people.
-- 4leaf's own profiles table is untouched: these live in dm_* tables.

-- ---------- Profile extras ----------
-- Links: up to 5 https addresses.
create function public.dm_links_ok(l jsonb) returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(l) = 'array' and jsonb_array_length(l) <= 5
    and coalesce((select bool_and(jsonb_typeof(e) = 'string' and (e #>> '{}') ~ '^https://[^\s<>"]{3,200}$') from jsonb_array_elements(l) e), true);
$$;

create table public.dm_profiles (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  -- A picture uploaded through dm-media, so always under 4dm/<your id>/.
  banner_path text check (banner_path ~ '^4dm/[0-9a-f-]{36}/[0-9a-f-]{36}$'),
  accent text check (accent ~ '^#[0-9a-f]{6}$'),
  links jsonb not null default '[]' check (public.dm_links_ok(links)),
  activity_kind text check (activity_kind in ('playing', 'listening', 'watching')),
  activity_text text check (char_length(btrim(activity_text)) between 1 and 60),
  updated_at timestamptz not null default now(),
  check (banner_path is null or split_part(banner_path, '/', 2) = user_id::text),
  check ((activity_kind is null) = (activity_text is null))
);
alter table public.dm_profiles enable row level security;
-- Anyone on 4dm sees them, like the rest of a profile, except people blocked either way.
create policy "see profile extras" on public.dm_profiles for select to authenticated
  using (user_id = (select auth.uid()) or not public.dm_is_blocked(user_id));
create policy "add own profile extras" on public.dm_profiles for insert to authenticated with check (user_id = (select auth.uid()));
create policy "edit own profile extras" on public.dm_profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.dm_profiles from anon, authenticated;
grant select on public.dm_profiles to authenticated;
grant insert (user_id, banner_path, accent, links, activity_kind, activity_text, updated_at),
  update (user_id, banner_path, accent, links, activity_kind, activity_text, updated_at) on public.dm_profiles to authenticated;

-- A replaced or removed banner goes to the media trash, which dm-media's sweep deletes from Cloudinary.
create function public.dm_profile_banner_trash() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.banner_path is not null and (tg_op = 'DELETE' or new.banner_path is distinct from old.banner_path) then
    insert into public.dm_media_trash (path, kind) values (old.banner_path, 'image') on conflict do nothing;
  end if;
  return null;
end $$;
revoke all on function public.dm_profile_banner_trash() from public, anon, authenticated;
create trigger dm_profile_banner_trash after update or delete on public.dm_profiles for each row execute function public.dm_profile_banner_trash();

alter publication supabase_realtime add table public.dm_profiles;

-- ---------- Private notes ----------
create table public.dm_notes (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  about_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  updated_at timestamptz not null default now(),
  primary key (owner_id, about_id),
  check (owner_id <> about_id)
);
alter table public.dm_notes enable row level security;
create policy "own notes" on public.dm_notes for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.dm_notes from anon, authenticated;
grant select, delete on public.dm_notes to authenticated;
grant insert (owner_id, about_id, body, updated_at), update (owner_id, about_id, body, updated_at) on public.dm_notes to authenticated;

-- ---------- Leaving 4dm also removes these (and your status) ----------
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
end $$;
revoke execute on function public.dm_clear_me() from public, anon;
grant execute on function public.dm_clear_me() to authenticated;
