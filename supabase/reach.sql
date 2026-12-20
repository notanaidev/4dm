-- "Who can reach me": who can call you, and who can add you to group chats and topics. (Who can message you,
-- dm_from, already existed for starting DMs; it now also applies to sending in an existing DM.)
-- Everything is enforced here in the database, so a modified app can't get around it.

alter table public.dm_settings
  add column call_from text not null default 'everyone' check (call_from in ('everyone', 'friends', 'nobody')),
  add column add_from text not null default 'friends' check (add_from in ('friends', 'nobody'));
grant select (call_from, add_from), insert (call_from, add_from), update (call_from, add_from) on public.dm_settings to authenticated;

-- May `who` ring `callee`? 'everyone' means anyone they share a chat with.
create function public.dm_may_ring(callee uuid, who uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select case coalesce((select call_from from public.dm_settings where user_id = callee), 'everyone')
    when 'nobody' then false
    when 'friends' then exists (select 1 from public.dm_friendships f where f.accepted_at is not null
      and ((f.requester = callee and f.addressee = who) or (f.addressee = callee and f.requester = who)))
    else true end;
$$;
revoke all on function public.dm_may_ring(uuid, uuid) from public, anon;
grant execute on function public.dm_may_ring(uuid, uuid) to authenticated;

-- Posting in a DM also needs the other person to still take messages from you: "Friends only" now covers
-- an existing DM with someone who isn't your friend.
create or replace function public.dm_can_post(cid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.dm_is_member(cid) and not public.is_banned()
    and not exists (select 1 from public.dm_conversations c join public.dm_members m on m.conversation_id = c.id
      where c.id = cid and c.kind = 'dm' and m.user_id <> auth.uid()
        and (public.dm_is_blocked(m.user_id)
          or (coalesce((select s.dm_from from public.dm_settings s where s.user_id = m.user_id), 'friends') = 'friends'
              and not public.dm_is_friend(m.user_id))));
$$;

create or replace function public.dm_call_start(cid uuid, vid boolean) returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); call uuid; mid uuid; other uuid;
begin
  if not public.dm_can_post(cid) then raise exception 'You can''t call in this chat.'; end if;
  select m.user_id into other from public.dm_conversations c join public.dm_members m on m.conversation_id = c.id
    where c.id = cid and c.kind = 'dm' and m.user_id <> me;
  if other is not null and not public.dm_may_ring(other, me) then raise exception 'They aren''t taking calls from you.'; end if;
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
    select id into call from public.dm_calls where conversation_id = cid and ended_at is null;
    perform public.dm_call_join(call);
    return call;
  end;
  insert into public.dm_call_members (call_id, user_id) values (call, me);
  return call;
end $$;

-- Adding people: friends only, as before, and never someone who said nobody may add them.
create function public.dm_may_add(who uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.dm_is_friend(who) and not public.dm_is_blocked(who)
    and coalesce((select add_from from public.dm_settings where user_id = who), 'friends') <> 'nobody';
$$;
revoke all on function public.dm_may_add(uuid) from public, anon, authenticated;

create or replace function public.dm_add_members(cid uuid, people uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); p uuid; added text[] := '{}';
begin
  if not public.dm_is_member(cid) or (select kind from public.dm_conversations where id = cid) <> 'group' then
    raise exception 'You''re not in that group.';
  end if;
  foreach p in array coalesce(people, '{}') loop
    if p = me or exists (select 1 from public.dm_members where conversation_id = cid and user_id = p) then continue; end if;
    if not public.dm_may_add(p) then
      raise exception '@% can''t be added. You can only add friends who allow it.', (select username from public.profiles where id = p);
    end if;
    insert into public.dm_members (conversation_id, user_id) values (cid, p);
    added := added || (select username from public.profiles where id = p);
  end loop;
  if (select count(*) from public.dm_members where conversation_id = cid) > 10 then
    raise exception 'Group chats hold 10 people at most.';
  end if;
  if cardinality(added) > 0 then perform public.dm_system(cid, 'added @' || array_to_string(added, ', @')); end if;
end $$;

create or replace function public.dm_topic_add(tid uuid, people uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); p uuid; added text[] := '{}';
begin
  if not public.dm_in_topic(tid) or public.is_banned() then raise exception 'You''re not in that topic.'; end if;
  foreach p in array coalesce(people, '{}') loop
    if p = me or exists (select 1 from public.dm_topic_members where topic_id = tid and user_id = p) then continue; end if;
    if not public.dm_may_add(p) then
      raise exception '@% can''t be added. You can only add friends who allow it; they can still join with an invite link.', (select username from public.profiles where id = p);
    end if;
    perform public.dm_topic_enroll(tid, p);
    added := added || (select username from public.profiles where id = p);
  end loop;
  if cardinality(added) > 0 then perform public.dm_system(public.dm_topic_home(tid), 'added @' || array_to_string(added, ', @')); end if;
end $$;
