-- Fixes from the December 2026 audit. Safe to run more than once.

-- Replies: `r.id = reply_to` inside the subquery meant r.reply_to (the found message's own), so every reply was refused.
drop policy if exists "send messages" on public.dm_messages;
create policy "send messages" on public.dm_messages for insert to authenticated with check (
  author_id = (select auth.uid()) and kind = 'text' and public.dm_can_post(conversation_id)
  and (reply_to is null or exists (select 1 from public.dm_messages r
    where r.id = dm_messages.reply_to and r.conversation_id = dm_messages.conversation_id)));

-- "Delete my DMs" removes your side only: your messages go, the other person keeps theirs and the chat.
-- A one-on-one chat is deleted only once nobody's messages are left in it.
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
  delete from public.dm_messages where author_id = me;
  delete from public.dm_conversations c where c.kind = 'dm'
    and exists (select 1 from public.dm_members m where m.conversation_id = c.id and m.user_id = me)
    and not exists (select 1 from public.dm_messages x where x.conversation_id = c.id and x.kind = 'text');
  delete from public.dm_reactions where user_id = me;
  delete from public.dm_friendships where me in (requester, addressee);
  delete from public.dm_settings where user_id = me;
  delete from public.dm_push_subs where user_id = me;
  delete from public.dm_status where user_id = me;
  delete from public.dm_profiles where user_id = me;
  delete from public.dm_notes where owner_id = me;
  delete from public.dm_devices where user_id = me;
end $$;
revoke execute on function public.dm_clear_me() from public, anon;
grant execute on function public.dm_clear_me() to authenticated;

-- 4leaf and DMs are one website now: the one-time sign-in codes (dm-handoff) aren't used any more.
drop table if exists public.dm_handoffs;
