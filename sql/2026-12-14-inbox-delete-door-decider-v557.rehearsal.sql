-- Rehearsal for sql/2026-12-14-inbox-delete-door-decider-v557.sql (written as v5.56; see its numbering note). The main session runs each part on production as ONE
-- execute_sql call: "begin;" and the setup, then for part A the record's text from its "do $pre$" on (carried below byte
-- for byte between the markers; tools/inbox-read-hide-v557.test.cjs pins it) and part A's probe, and for part B only its
-- own lines, with the door as it stands live. Each part ends in an uncaught error, so everything rolls back (part B in the
-- door's own refusal, or if the deletion ever went through, in a raise of its own), and neither has an exception handler.
-- Agents never run it. The setup makes its own accounts inside the transaction (a filer, a member who decided the filer's
-- case, and a commissioner, each an auth user whose profile handle_new_user writes; the commissioner's role is written
-- under app.role_grant, as the league's own doors write one), so this file names no member and deletes none. Part A's
-- results are booleans only, part B's the door's refusal; they are recorded in the record's REHEARSAL block. Each write is
-- its own statement, and each check after it another.
begin;
-- >>> setup (both parts)
do $setup$
declare
  v_y uuid := gen_random_uuid(); v_x uuid := gen_random_uuid(); v_k uuid := gen_random_uuid(); v_c uuid;
begin
  perform set_config('request.jwt.claims', '', true);
  insert into auth.users (id, raw_user_meta_data) values
    (v_y, '{"name": "v5.56 rehearsal filer"}'::jsonb), (v_x, '{"name": "v5.56 rehearsal decider"}'::jsonb),
    (v_k, '{"name": "v5.56 rehearsal commissioner"}'::jsonb);
  -- the commissioner's role, written as the league's own doors write one (trusted_writer reads app.role_grant)
  perform set_config('app.role_grant', 'on', true);
  update public.profiles set role = 'commissioner' where id = v_k;
  perform set_config('app.role_grant', '', true);
  insert into public.action_requests (profile_id, type, route, status, subject, details)
    values (v_y, 'complaint', 'commissioner', 'open', 'v5.56 rehearsal', 'v5.56 rehearsal') returning id into v_c;
  -- the decider decides it, as a signed-in caller does (stamp_case_decided names auth.uid())
  perform set_config('request.jwt.claims', json_build_object('sub', v_x, 'role', 'authenticated')::text, true);
  update public.action_requests set status = 'resolved', response = 'v5.56 rehearsal statement' where id = v_c;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('rehearsal.y', v_y::text, true);
  perform set_config('rehearsal.x', v_x::text, true);
  perform set_config('rehearsal.k', v_k::text, true);
  perform set_config('rehearsal.c', v_c::text, true);
end $setup$;
-- <<< setup
-- >>> record
do $pre$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.office_delete_member(uuid,text,text)'::regprocedure)
     is distinct from '7f835df3aa7f4eb01a562979b9fdb1a3' then
    raise exception 'v5.56 delete door: office_delete_member is not the definition this record was written against (read 2026-12-14)';
  end if;
end $pre$;

do $patch$
declare
  d text; n int;
  a1 text := $a$    'action_messages.author_id', 'action_messages.deleted_by', 'action_requests.assigned_to', 'action_requests.profile_id',
$a$;
  b1 text := $b$    'action_messages.author_id', 'action_messages.deleted_by', 'action_requests.assigned_to', 'action_requests.decided_by',
    'action_requests.profile_id',
$b$;
begin
  d := pg_get_functiondef('public.office_delete_member(uuid,text,text)'::regprocedure);
  n := (length(d) - length(replace(d, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'v5.56 delete door: the v_history anchor was found % times', n; end if;
  execute replace(d, a1, b1);
end $patch$;

do $chk$
declare
  d text; f text;
begin
  select p.prosrc into d from pg_proc p where p.oid = 'public.office_delete_member(uuid,text,text)'::regprocedure;
  if position($q$'action_requests.assigned_to', 'action_requests.decided_by',$q$ in d) = 0 then
    raise exception 'v5.56 delete door check: action_requests.decided_by is not in v_history';
  end if;
  /* the door's own test, for every foreign key to profiles from another public table: each is named in one of its lists */
  select string_agg(x.fk, ', ' order by x.fk) into f
    from (select format('%s.%s', cl.relname, a.attname) as fk
            from pg_constraint kc join pg_class cl on cl.oid = kc.conrelid
            join pg_namespace ns on ns.oid = cl.relnamespace and ns.nspname = 'public'
            join pg_attribute a on a.attrelid = kc.conrelid and a.attnum = any (kc.conkey)
           where kc.contype = 'f' and kc.confrelid = 'public.profiles'::regclass and kc.conrelid <> 'public.profiles'::regclass) x
   where position('''' || x.fk || '''' in d) = 0;
  if f is not null then raise exception 'v5.56 delete door check: % point at a member and have no rule in office_delete_member', f; end if;
  if (select p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p
       where p.oid = 'public.office_delete_member(uuid,text,text)'::regprocedure) is not true then
    raise exception 'v5.56 delete door check: office_delete_member is not a DEFINER with an empty search_path';
  end if;
  if has_function_privilege('anon', 'public.office_delete_member(uuid,text,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.office_delete_member(uuid,text,text)', 'execute')
     or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.office_delete_member(uuid,text,text)'::regprocedure and a.grantee = 0) then
    raise exception 'v5.56 delete door check: office_delete_member grants changed';
  end if;
end $chk$;
-- <<< record

-- part A (run alone after the setup and the record)
do $probe$
declare
  v_out jsonb := '{}'::jsonb;
  v_y uuid := current_setting('rehearsal.y')::uuid;
  v_x uuid := current_setting('rehearsal.x')::uuid;
  v_k uuid := current_setting('rehearsal.k')::uuid;
  v_c uuid := current_setting('rehearsal.c')::uuid;
  v_r jsonb;
begin
  if not exists (select 1 from public.profiles p where p.id = v_x) or not exists (select 1 from public.profiles p where p.id = v_k)
     or not exists (select 1 from public.action_requests q where q.id = v_c) then
    raise exception 'v5.56 delete door REHEARSAL A: the setup''s rows are not there';
  end if;

  -- 1. the setup: the case names its decider, and the rehearsal commissioner is one
  perform set_config('request.jwt.claims', json_build_object('sub', v_k, 'role', 'authenticated')::text, true);
  v_out := v_out || jsonb_build_object(
    'case_names_decider', (select q.decided_by = v_x and q.status = 'resolved' from public.action_requests q where q.id = v_c),
    'caller_is_commissioner', public.is_commissioner());

  -- 2. the commissioner deletes the decider's account through the door, as the Staff Desk does
  v_r := public.office_delete_member(v_x, 'v5.56 rehearsal: the door sorts decided_by', (select p.gamertag from public.profiles p where p.id = v_x));
  perform set_config('request.jwt.claims', '', true);

  -- 3. the account is the door's tombstone, the decision stays on the case naming it, and the deletion is on the record
  v_out := v_out || jsonb_build_object(
    'door_answered', v_r is not null,
    'account_deleted', (select p.deleted_at is not null from public.profiles p where p.id = v_x),
    'decision_names_tombstone', (select q.decided_by = v_x and q.status = 'resolved' and q.response = 'v5.56 rehearsal statement'
                                   from public.action_requests q where q.id = v_c),
    'deletion_recorded', exists (select 1 from public.member_deletions m where m.profile_id = v_x and m.deleted_by = v_k),
    'filer_untouched', (select p.deleted_at is null from public.profiles p where p.id = v_y));
  raise exception 'v5.56 delete door REHEARSAL A (rolled back): %', v_out;
end $probe$;

-- part B (run alone after the setup, in place of the record and part A, with the door as it stands live): the rehearsal
-- commissioner deletes the decider's account; the door refuses, uncaught
select set_config('request.jwt.claims', json_build_object('sub', current_setting('rehearsal.k'), 'role', 'authenticated')::text, true);
select public.office_delete_member(current_setting('rehearsal.x')::uuid, 'v5.56 rehearsal: the door before this record',
  (select p.gamertag from public.profiles p where p.id = current_setting('rehearsal.x')::uuid));
do $b$ begin raise exception 'v5.56 delete door REHEARSAL B: the deletion went through'; end $b$;
