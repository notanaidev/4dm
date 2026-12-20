-- Statuses: how you feel right now ("😴 Sleepy"), shown to your friends and the people you share a chat with.
-- One row per person. Clearing a status ends it (expires_at = now()) instead of deleting the row, so realtime
-- never sends a delete event that RLS can't filter.
create table public.dm_status (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  label text not null check (char_length(btrim(label)) between 1 and 40),
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);
alter table public.dm_status enable row level security;

-- Do you and this person share a friendship or a chat? (Blocks either way hide it.)
create function public.dm_knows(uid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select uid = auth.uid() or (not public.dm_is_blocked(uid) and (
    public.dm_is_friend(uid)
    or exists (select 1 from public.dm_members a join public.dm_members b on b.conversation_id = a.conversation_id
      where a.user_id = auth.uid() and b.user_id = uid)));
$$;
revoke all on function public.dm_knows(uuid) from public, anon;
grant execute on function public.dm_knows(uuid) to authenticated;

create policy "see statuses of people you know" on public.dm_status for select to authenticated using (public.dm_knows(user_id));
create policy "set own status" on public.dm_status for insert to authenticated
  with check (user_id = (select auth.uid()) and expires_at <= now() + interval '8 days');
create policy "change own status" on public.dm_status for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and expires_at <= now() + interval '8 days');

revoke all on public.dm_status from anon, authenticated;
grant select on public.dm_status to authenticated;
grant insert (user_id, emoji, label, expires_at, updated_at), update (emoji, label, expires_at, updated_at) on public.dm_status to authenticated;

alter publication supabase_realtime add table public.dm_status;

-- Saving a status is an upsert, whose update part also sets user_id; the "change own status" policy keeps it yours.
grant update (user_id) on public.dm_status to authenticated;

-- A status can be just an emoji (any emoji): the words are optional.
alter table public.dm_status drop constraint dm_status_label_check;
alter table public.dm_status add constraint dm_status_label_check check (char_length(btrim(label)) <= 40);
