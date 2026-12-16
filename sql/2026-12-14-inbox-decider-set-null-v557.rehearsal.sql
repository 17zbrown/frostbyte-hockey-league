-- Rehearsal for sql/2026-12-14-inbox-decider-set-null-v557.sql (written as v5.56; see its numbering note). The main session runs each part on production as ONE
-- execute_sql call: "begin;" and the setup, then for part A the record's text from its "do $pre$" on (carried below byte
-- for byte between the markers; tools/inbox-read-hide-v557.test.cjs pins it) and part A's probe, and for part B only its
-- own lines, with the fourth record's definition still live. Each part ends in an uncaught error, so everything rolls back
-- (part B in the foreign key's refusal, or if the delete ever went through, in a raise of its own), and neither has an
-- exception handler. Agents never run it. The setup makes its own accounts inside the transaction (a filer and two
-- deciders, each an auth user whose profile handle_new_user writes), so this file names no member and deletes none.
-- Results are booleans only; they are recorded in the record's REHEARSAL block. Each write is its own statement, and each
-- check after it another.
begin;
-- >>> setup (both parts)
do $setup$
declare
  v_y uuid := gen_random_uuid(); v_x uuid := gen_random_uuid(); v_z uuid := gen_random_uuid(); v_c uuid; v_c2 uuid;
begin
  perform set_config('request.jwt.claims', '', true);
  insert into auth.users (id, raw_user_meta_data) values
    (v_y, '{"name": "v5.56 rehearsal filer"}'::jsonb), (v_x, '{"name": "v5.56 rehearsal decider"}'::jsonb),
    (v_z, '{"name": "v5.56 rehearsal second decider"}'::jsonb);
  insert into public.action_requests (profile_id, type, route, status, subject, details)
    values (v_y, 'complaint', 'commissioner', 'open', 'v5.56 rehearsal', 'v5.56 rehearsal') returning id into v_c;
  insert into public.action_requests (profile_id, type, route, status, subject, details)
    values (v_y, 'complaint', 'commissioner', 'open', 'v5.56 rehearsal', 'v5.56 rehearsal') returning id into v_c2;
  -- each decider decides one, as a signed-in caller does (stamp_case_decided names auth.uid())
  perform set_config('request.jwt.claims', json_build_object('sub', v_x, 'role', 'authenticated')::text, true);
  update public.action_requests set status = 'resolved', response = 'v5.56 rehearsal statement' where id = v_c;
  perform set_config('request.jwt.claims', json_build_object('sub', v_z, 'role', 'authenticated')::text, true);
  update public.action_requests set status = 'denied', response = 'v5.56 rehearsal statement' where id = v_c2;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('rehearsal.y', v_y::text, true);
  perform set_config('rehearsal.x', v_x::text, true);
  perform set_config('rehearsal.z', v_z::text, true);
  perform set_config('rehearsal.c', v_c::text, true);
  perform set_config('rehearsal.c2', v_c2::text, true);
end $setup$;
-- <<< setup
-- >>> record
do $pre$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.stamp_case_decided()'::regprocedure)
     is distinct from 'e807c8a9797d9e126141ce460a55be64' then
    raise exception 'v5.56 decider set null: stamp_case_decided is not the fourth record''s definition (sql/2026-12-13-inbox-own-decisions-v556.sql)';
  end if;
  if not exists (select 1 from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
                 where c.conrelid = 'public.action_requests'::regclass and c.contype = 'f' and a.attname = 'decided_by'
                   and c.confrelid = 'public.profiles'::regclass and c.confdeltype = 'n') then
    raise exception 'v5.56 decider set null: action_requests.decided_by does not name a profile with on delete set null';
  end if;
end $pre$;

create or replace function public.stamp_case_decided()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  /* v5.01 (commissioner, 2026-12-02, ruling R8; review of v4.93, audit-thread-privacy 8): a filing's decision is stamped
     once it is made and kept through a reopen, so the messages written before it stay the record (Rule 1.3 paragraph 5) */
  /* v5.56 (fourth review of v5.56): and who made it (decided_by): the account of the call that moved the status
     (auth.uid(): the member withdrawing their own request, a staffer, a front office), none for a job. Stamped here or kept,
     like decided_at, so no client writes it. The Inbox never shows a member a decision they or the filer made as an
     answer (public._inbox_case_answer_after) */
  if tg_op = 'INSERT' then
    new.decided_at := null;
    new.last_decision := null;
    new.decided_by := null;
  elsif new.status in ('resolved', 'denied') and old.status is distinct from new.status then
    new.decided_at := now();
    new.last_decision := new.status;   /* v5.09 (ruling R4): the decision itself, kept through a reopen */
    new.decided_by := (select auth.uid());
  else
    new.decided_at := old.decided_at;
    new.last_decision := old.last_decision;
    /* v5.56 (fifth review of v5.56): kept, unless the account it names is gone. Deleting a profile sets decided_by to null
       through this trigger (the foreign key's on delete set null), and keeping the old id left the case naming a profile
       that no longer existed, with no error; a null is let through only then. It runs as its owner, so no profile is hidden
       from it */
    new.decided_by := case when new.decided_by is null and not exists (select 1 from public.profiles p where p.id = old.decided_by)
                           then null else old.decided_by end;
  end if;
  return new;
end $function$;

revoke all on function public.stamp_case_decided() from public, anon, authenticated;

-- self-checks: the definition with its trigger, closed to every client, and no case naming a missing profile
do $chk$
declare
  v_st regprocedure := 'public.stamp_case_decided()'::regprocedure;
begin
  if not exists (select 1 from pg_proc p where p.oid = v_st and p.prosecdef and p.proconfig = array['search_path=""']
                 and p.prosrc like '%new.decided_by := null;%new.decided_by := (select auth.uid());%new.decided_by := case when new.decided_by is null and not exists (select 1 from public.profiles p where p.id = old.decided_by)%then null else old.decided_by end;%'
                 and p.prosrc like '%ruling R8%' and p.prosrc like '%v5.09 (ruling R4)%') then
    raise exception 'v5.56 decider set null check: stamp_case_decided is not this record''s definition';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgfoid = v_st and t.tgname = 'trg_stamp_case_decided' and t.tgenabled <> 'D'
                 and t.tgrelid = 'public.action_requests'::regclass) then
    raise exception 'v5.56 decider set null check: the trigger that stamps a decision is missing or disabled';
  end if;
  if has_function_privilege('anon', v_st, 'execute') or has_function_privilege('authenticated', v_st, 'execute') then
    raise exception 'v5.56 decider set null check: stamp_case_decided is open to a client';
  end if;
  if exists (select 1 from public.action_requests r where r.decided_by is not null
             and not exists (select 1 from public.profiles p where p.id = r.decided_by)) then
    raise exception 'v5.56 decider set null check: a case names a decider whose profile is gone';
  end if;
end $chk$;
-- <<< record

-- part A (run alone after the setup and the record)
do $probe$
declare
  v_out jsonb := '{}'::jsonb;
  v_y uuid := current_setting('rehearsal.y')::uuid;
  v_x uuid := current_setting('rehearsal.x')::uuid;
  v_z uuid := current_setting('rehearsal.z')::uuid;
  v_c uuid := current_setting('rehearsal.c')::uuid;
  v_c2 uuid := current_setting('rehearsal.c2')::uuid;
  v_dec timestamptz;
begin
  if not exists (select 1 from public.profiles p where p.id = v_x) or not exists (select 1 from public.profiles p where p.id = v_z)
     or not exists (select 1 from public.action_requests q where q.id = v_c) or not exists (select 1 from public.action_requests q where q.id = v_c2) then
    raise exception 'v5.56 decider set null REHEARSAL A: the setup''s rows are not there';
  end if;

  -- 1. the setup's decisions name their deciders, as the fourth record stamped them
  v_out := v_out || jsonb_build_object(
    'decision_names_decider', (select q.decided_by = v_x and q.status = 'resolved' and q.decided_at = now() from public.action_requests q where q.id = v_c),
    'second_names_decider', (select q.decided_by = v_z and q.status = 'denied' from public.action_requests q where q.id = v_c2));

  -- 2. while the decider's account stands, a write that clears decided_by or names another account is undone (written as
  --    the table's owner, whom no guard stops), and a later change keeps it
  perform set_config('request.jwt.claims', '', true);
  update public.action_requests set decided_by = null where id = v_c;
  v_out := v_out || jsonb_build_object('clear_undone_while_decider_stands', (select q.decided_by = v_x from public.action_requests q where q.id = v_c));
  update public.action_requests set decided_by = v_y where id = v_c;
  v_out := v_out || jsonb_build_object('other_undone', (select q.decided_by = v_x from public.action_requests q where q.id = v_c));
  update public.action_requests set subject = 'v5.56 rehearsal subject' where id = v_c;
  v_out := v_out || jsonb_build_object('later_change_keeps_decider', (select q.decided_by = v_x from public.action_requests q where q.id = v_c));

  -- 3. the decider's profile is deleted: the foreign key's on delete set null goes through, the decision is otherwise
  --    kept, and the other decider's case is untouched
  v_dec := (select q.decided_at from public.action_requests q where q.id = v_c);
  delete from public.profiles where id = v_x;
  v_out := v_out || jsonb_build_object(
    'profile_deleted', not exists (select 1 from public.profiles p where p.id = v_x),
    'set_null_on_delete', (select q.decided_by is null from public.action_requests q where q.id = v_c),
    'decision_kept', (select q.status = 'resolved' and q.decided_at = v_dec and q.last_decision = 'resolved' and q.response = 'v5.56 rehearsal statement'
                        from public.action_requests q where q.id = v_c),
    'other_case_untouched', (select q.decided_by = v_z from public.action_requests q where q.id = v_c2));

  -- 4. with its account gone the column stays null through a later change, and a new decision after a reopen names its
  --    caller again
  update public.action_requests set subject = 'v5.56 rehearsal subject 2' where id = v_c;
  v_out := v_out || jsonb_build_object('null_stays_null', (select q.decided_by is null and q.decided_at = v_dec from public.action_requests q where q.id = v_c));
  update public.action_requests set status = 'open' where id = v_c;
  perform set_config('request.jwt.claims', json_build_object('sub', v_z, 'role', 'authenticated')::text, true);
  update public.action_requests set status = 'denied', response = 'v5.56 rehearsal statement 3' where id = v_c;
  perform set_config('request.jwt.claims', '', true);
  v_out := v_out || jsonb_build_object('new_decision_names_caller', (select q.decided_by = v_z and q.status = 'denied' from public.action_requests q where q.id = v_c));

  -- 5. the dashboard's own path: the second decider's auth user is deleted, which takes their profile with it, and both
  --    cases they decided keep their decisions and name no one
  delete from auth.users where id = v_z;
  v_out := v_out || jsonb_build_object('auth_delete_clears',
    not exists (select 1 from public.profiles p where p.id = v_z)
    and (select count(*) from public.action_requests q where q.id in (v_c, v_c2) and q.decided_by is null and q.status = 'denied') = 2);

  v_out := v_out || jsonb_build_object('stamp_closed', not (has_function_privilege('anon', 'public.stamp_case_decided()'::regprocedure, 'execute')
    or has_function_privilege('authenticated', 'public.stamp_case_decided()'::regprocedure, 'execute')));
  raise exception 'v5.56 decider set null REHEARSAL A (rolled back): %', v_out;
end $probe$;

-- part B (run alone after the setup, in place of the record and part A, with the fourth record's definition live): the
-- decider's profile is deleted; the foreign key refuses, uncaught
select set_config('request.jwt.claims', '', true);
delete from public.profiles where id = current_setting('rehearsal.x')::uuid;
do $b$ begin raise exception 'v5.56 decider set null REHEARSAL B: the delete went through'; end $b$;
