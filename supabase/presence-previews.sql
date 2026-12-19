-- Online dots and link previews. Applied after calls-push.sql; touches no 4leaf table.

-- Online status: everyone signed in to 4dm joins one presence channel, "4dm-online", unless they turned it off.
alter table public.dm_settings add column show_online boolean not null default true;
grant select (show_online), insert (show_online), update (show_online) on public.dm_settings to authenticated;
create policy "4dm online: see who is online" on realtime.messages for select to authenticated
  using (realtime.topic() = '4dm-online' and realtime.messages.extension = 'presence');
create policy "4dm online: say you are online" on realtime.messages for insert to authenticated
  with check (realtime.topic() = '4dm-online' and realtime.messages.extension = 'presence'
    and coalesce((select show_online from public.dm_settings where user_id = auth.uid()), true));

-- Link previews, fetched by the dm-preview function and kept a week so each link is fetched once.
create table public.dm_link_previews (
  url text primary key check (char_length(url) <= 2048),
  data jsonb, -- null when the page had nothing to preview
  fetched_at timestamptz not null default now()
);
alter table public.dm_link_previews enable row level security; -- no policies: only the server reads and writes it
revoke all on public.dm_link_previews from anon, authenticated;
