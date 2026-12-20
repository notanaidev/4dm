-- One-time codes for opening 4dm from 4leaf already signed in (see functions/dm-handoff).
-- Only the dm-handoff function (service role) reads or writes this table; nobody else can see it.
create table public.dm_handoffs (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),  -- SHA-256 of the code; the code itself isn't kept
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null,                                          -- the one-time sign-in token 4dm gets for the code
  expires_at timestamptz not null default now() + interval '60 seconds'
);
create index dm_handoffs_user on public.dm_handoffs (user_id);
alter table public.dm_handoffs enable row level security;
revoke all on public.dm_handoffs from anon, authenticated;
