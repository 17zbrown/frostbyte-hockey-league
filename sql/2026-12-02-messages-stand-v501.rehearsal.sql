-- Rehearsal for sql/2026-12-02-messages-stand-v501.sql. The main session runs it on production as ONE execute_sql call:
-- one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2).
-- Agents never run it. Its probes file a complaint with messages, decide it, reopen it by a reply and edit and delete
-- messages; they write notices and history rows, all inside the transaction, so nothing leaves.
--
-- The record's text from "alter table" on is carried below byte for byte between the markers
-- (tools/messages-stand-v501.test.cjs pins it).
--
-- K a commissioner; A a member with no case. Each probe runs in its own block that ends in a caught 'probe' raise.
-- Times are set by hand where one transaction's single now() would hide the order: the complaint and its first message
-- come before the decision, the filer's reply after it.
--   R0 before: A edits a message written before the decision once A's reply has reopened the filing.
--   R1 the record runs.
--   R2 after: that edit is refused; A's reply after the decision may still be edited; the commissioner may still delete
--      the old message; every decided filing on file carries decided_at.
--
-- REHEARSAL (2026-12-02, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: the filing reopened true, the filer edited a message from before the decision true; R1 record ran; R2
-- decided_at stamped true, the filing reopened true and kept decided_at true, the filer editing a message from before the
-- decision refused LOCKED, deleting it refused LOCKED, editing the reply after it true, a plain update leaves decided_at
-- set true, the commissioner deleting the old message true; decided filings without decided_at 0". A run of R0 alone
-- came first and found the same, and the whole run was made once before the version number moved (v4.99 to v5.01) with
-- the same result; this is the run of the text below. The doors were called as the member and the commissioner
-- (authenticated), as the site calls them.

begin;

do $setup$
declare k uuid; a uuid;
begin
  select p.id into k from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1;
  select p.id into a from public.profiles p where p.role = 'member' and not p.banned
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id)
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id) order by p.id limit 1;
  if k is null or a is null then raise exception 'setup: K or A not found'; end if;
  perform set_config('rh.k', k::text, true); perform set_config('rh.a', a::text, true);
end $setup$;

do $r0$
declare k uuid := current_setting('rh.k'); a uuid := current_setting('rh.a'); got text := ''; c uuid; m1 uuid; m2 uuid; j jsonb;
begin
  begin
    insert into public.action_requests (profile_id, type, route, subject, details, created_at) values (a, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal', now() - interval '3 hours') returning id into c;
    insert into public.action_messages (request_id, author_id, body, created_at) values (c, a, 'Before the decision.', now() - interval '2 hours') returning id into m1;
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    update public.action_requests set status = 'resolved', response = 'Rehearsal statement.', updated_at = now() where id = c;
    execute 'reset role';
    insert into public.action_messages (request_id, author_id, body, created_at) values (c, a, 'After the decision.', now() + interval '1 minute') returning id into m2;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    j := public.edit_message('action', m1, 'Changed after the decision.');
    execute 'reset role';
    got := got || 'the filing reopened ' || ((select status from public.action_requests where id = c) = 'reviewing') || ', the filer edited a message from before the decision ' || (j ->> 'changed');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || 'ERR ' || sqlerrm; end if; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if got <> 'the filing reopened true, the filer edited a message from before the decision true' then raise exception 'R0: not as found: %', got; end if;
  perform set_config('rh.log', 'R0 before: ' || got, true);
end $r0$;

-- >>> record
alter table public.action_requests add column if not exists decided_at timestamptz;
comment on column public.action_requests.decided_at is
  'v5.01 (R8): when the filing was last decided; a reopen by reply does not clear it, so messages written before it stand as the record (Rule 1.3)';

-- the backfill runs before the trigger exists: the trigger keeps decided_at as it was on any update that decides nothing
update public.action_requests set decided_at = updated_at
 where status in ('resolved', 'denied') and decided_at is null;

create or replace function public.stamp_case_decided()
  returns trigger
  language plpgsql
  security definer
  set search_path to ''
as $$
begin
  /* v5.01 (commissioner, 2026-12-02, ruling R8; review of v4.93, audit-thread-privacy 8): a filing's decision is stamped
     once it is made and kept through a reopen, so the messages written before it stay the record (Rule 1.3 paragraph 5) */
  if tg_op = 'INSERT' then
    new.decided_at := null;
  elsif new.status in ('resolved', 'denied') and old.status is distinct from new.status then
    new.decided_at := now();
  else
    new.decided_at := old.decided_at;
  end if;
  return new;
end $$;
revoke all on function public.stamp_case_decided() from public, anon, authenticated;
drop trigger if exists trg_stamp_case_decided on public.action_requests;
create trigger trg_stamp_case_decided before insert or update on public.action_requests
  for each row execute function public.stamp_case_decided();

do $patch$
declare
  v_fn text[] := array['public.edit_message(text,uuid,text)', 'public.delete_message(text,uuid)'];
  v_old text[] := array[
    $o$           r.status not in ('resolved', 'denied'), public.can_see_request(m.request_id)$o$,
    $o$    select m.author_id, m.body, m.deleted_at, m.created_at, r.status not in ('resolved', 'denied'),$o$];
  v_new text[] := array[
    $n$           /* v5.01 (ruling R8): open, and written after the filing's last decision (a reopen does not unlock it) */
           r.status not in ('resolved', 'denied') and (r.decided_at is null or m.created_at > r.decided_at), public.can_see_request(m.request_id)$n$,
    $n$    select m.author_id, m.body, m.deleted_at, m.created_at,
           r.status not in ('resolved', 'denied') and (r.decided_at is null or m.created_at > r.decided_at),   /* v5.01 (R8) */$n$];
  v_def text; v_out text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_fn, 1) <> array_length(v_new, 1) then
    raise exception 'v5.01: % functions, % anchors, % replacements', array_length(v_fn, 1), array_length(v_old, 1), array_length(v_new, 1);
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v5.01: anchor % in % matched % times', i, v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v5.01: % changed by more than patch %', v_fn[i], i; end if;
  end loop;
end $patch$;

do $check$
begin
  if (select count(*) from pg_proc p where p.proname in ('edit_message', 'delete_message')
        and position('(r.decided_at is null or m.created_at > r.decided_at)' in pg_get_functiondef(p.oid)) > 0) <> 2 then
    raise exception 'v5.01 check: edit_message and delete_message';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_stamp_case_decided' and tgrelid = 'public.action_requests'::regclass)
     or 'trg_stamp_case_decided' < 'ab_guard_case_fields' then
    raise exception 'v5.01 check: the stamp trigger';
  end if;
  if has_function_privilege('authenticated', 'public.stamp_case_decided()', 'execute') then raise exception 'v5.01 check: the stamp is executable'; end if;
  if exists (select 1 from public.action_requests where status in ('resolved', 'denied') and decided_at is null) then
    raise exception 'v5.01 check: a decided filing has no decided_at';
  end if;
end $check$;
-- <<< record

do $r2$
declare k uuid := current_setting('rh.k'); a uuid := current_setting('rh.a'); got text := ''; c uuid; m1 uuid; m2 uuid; j jsonb; e text;
begin
  begin
    insert into public.action_requests (profile_id, type, route, subject, details, created_at) values (a, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal', now() - interval '3 hours') returning id into c;
    insert into public.action_messages (request_id, author_id, body, created_at) values (c, a, 'Before the decision.', now() - interval '2 hours') returning id into m1;
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    update public.action_requests set status = 'resolved', response = 'Rehearsal statement.', updated_at = now() where id = c;
    execute 'reset role';
    got := got || 'decided_at stamped ' || ((select decided_at from public.action_requests where id = c) is not null);
    insert into public.action_messages (request_id, author_id, body, created_at) values (c, a, 'After the decision.', now() + interval '1 minute') returning id into m2;
    got := got || ', the filing reopened ' || ((select status from public.action_requests where id = c) = 'reviewing')
               || ' and kept decided_at ' || ((select decided_at from public.action_requests where id = c) is not null);
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin j := public.edit_message('action', m1, 'Changed after the decision.'); e := 'went in'; exception when others then e := 'refused ' || split_part(sqlerrm, ':', 1); end;
    got := got || ', the filer editing a message from before the decision ' || e;
    begin j := public.delete_message('action', m1); e := 'went in'; exception when others then e := 'refused ' || split_part(sqlerrm, ':', 1); end;
    got := got || ', deleting it ' || e;
    j := public.edit_message('action', m2, 'Changed reply.');
    got := got || ', editing the reply after it ' || (j ->> 'changed');
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
    update public.action_requests set decided_at = null where id = c;
    got := got || ', a plain update leaves decided_at set ' || ((select decided_at from public.action_requests where id = c) is not null);
    j := public.delete_message('action', m1);
    execute 'reset role';
    got := got || ', the commissioner deleting the old message ' || (j ->> 'changed');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR ' || sqlerrm; end if; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  got := got || '; decided filings without decided_at ' || (select count(*) from public.action_requests where status in ('resolved', 'denied') and decided_at is null);
  if got <> 'decided_at stamped true, the filing reopened true and kept decided_at true, the filer editing a message from before the decision refused LOCKED, deleting it refused LOCKED, editing the reply after it true, a plain update leaves decided_at set true, the commissioner deleting the old message true; decided filings without decided_at 0' then
    raise exception 'R2: not as expected: %', got;
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 ' || got, true);
end $r2$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
