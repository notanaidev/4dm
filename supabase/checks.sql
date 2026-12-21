-- Database checks. Paste into the Supabase SQL editor after changing the message rules: it changes nothing
-- (everything is rolled back) and shows one row per check. Every "result" should start with "ok".
begin;
create temp table check_out (name text, result text) on commit drop;
grant all on check_out to authenticated;

-- As the author of the newest encrypted message in a one-on-one chat:
select set_config('request.jwt.claims', json_build_object('sub', m.author_id, 'role', 'authenticated')::text, true),
       set_config('chk.cid', m.conversation_id::text, true), set_config('chk.mid', m.id::text, true),
       set_config('chk.uid', m.author_id::text, true), set_config('chk.kv', m.kv::text, true)
from public.dm_messages m join public.dm_conversations c on c.id = m.conversation_id
where c.kind = 'dm' and m.kind = 'text' and m.ct is not null order by m.created_at desc limit 1;
set local role authenticated;

do $$
declare cid uuid := current_setting('chk.cid')::uuid; uid uuid := current_setting('chk.uid')::uuid; kv int := current_setting('chk.kv')::int;
begin
  begin
    insert into public.dm_messages (conversation_id, author_id, ct, iv, kv) values (cid, uid, 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAA', kv);
    insert into check_out values ('send a message', 'ok');
  exception when others then insert into check_out values ('send a message', 'FAILED: ' || sqlerrm); end;
  begin
    insert into public.dm_messages (conversation_id, author_id, ct, iv, kv, reply_to)
      values (cid, uid, 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAA', kv, current_setting('chk.mid')::uuid);
    insert into check_out values ('reply to a message', 'ok');
  exception when others then insert into check_out values ('reply to a message', 'FAILED: ' || sqlerrm); end;
  begin
    insert into public.dm_messages (conversation_id, author_id, ct, iv, kv, reply_to)
      values (cid, uid, 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAA', kv, gen_random_uuid());
    insert into check_out values ('reply to a message that does not exist', 'FAILED: it was accepted');
  exception when others then insert into check_out values ('reply to a message that does not exist', 'ok (refused)'); end;
  begin
    insert into public.dm_messages (conversation_id, author_id, ct, iv, kv) values (cid, gen_random_uuid(), 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAA', kv);
    insert into check_out values ('send as someone else', 'FAILED: it was accepted');
  exception when others then insert into check_out values ('send as someone else', 'ok (refused)'); end;
end $$;

select * from check_out;
rollback;
