-- Rehearsal for sql/2026-11-30-owner-apps-commissioner-only-v470.sql (owner applications are decided by a commissioner).
-- The main session runs it on production as ONE execute_sql call: one transaction that ends in an uncaught raise, so
-- everything rolls back (CLAUDE.md, Database change protocol step 2). Agents never run it. The ballots and decisions below
-- write notices and may queue Discord posts through pg_net; all of it rolls back with the transaction, so nothing leaves.
--
-- The record's text from do $patch$ on is carried below byte for byte between the markers
-- (tools/owner-apps-commissioner-only-v470.test.cjs pins it).
--
-- Cases:
--   R1 before: the live resolver is the one read on 2026-11-30 (md5 7f219fcb87219670ecc0e4f4ef612468), and it DECIDES:
--      every reviewer denies the first pending owner application and the ballot trigger denies it.
--   R2 the record runs (its own anchor and self-checks raise on anything else).
--   R3 after: every reviewer denies, then approves, the second pending owner application and it stays pending; the cron's
--      function runs and every other owner application still pending stays pending; the grants are what they were.
-- REHEARSAL (2026-11-30, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R1 the
-- old resolver denied a pending owner application; R2 the record ran; R3 deny and approve ballots from all reviewers and the
-- cron function left 8 owner applications pending, grants unchanged". Afterwards the resolver md5 was still
-- 7f219fcb87219670ecc0e4f4ef612468, Season 2 held denied 3, withdrawn 3, pending 9, and no owner ballot was newer than ten
-- minutes: nothing stuck.

begin;

create temp table _oad_before on commit drop as
select md5(pg_get_functiondef('public.resolve_application_if_ready(text,uuid)'::regprocedure)) as md5,
       array[has_function_privilege('anon', 'public.resolve_application_if_ready(text,uuid)', 'execute'),
             has_function_privilege('authenticated', 'public.resolve_application_if_ready(text,uuid)', 'execute'),
             has_function_privilege('service_role', 'public.resolve_application_if_ready(text,uuid)', 'execute')] as grants,
       (select array_agg(id order by id) from public.owner_applications where status = 'pending') as pending;

do $r1$
declare b record; v_app uuid;
begin
  select * into b from _oad_before;
  if b.md5 <> '7f219fcb87219670ecc0e4f4ef612468' then raise exception 'R1: the live resolver changed since 2026-11-30 (md5 %)', b.md5; end if;
  if coalesce(array_length(b.pending, 1), 0) < 2 then raise exception 'R1: fewer than two pending owner applications to probe'; end if;
  v_app := b.pending[1];
  insert into public.application_ballots (app_type, application_id, voter_id, vote, updated_at)
  select 'owner', v_app, p.id, 'deny', now() from public.profiles p where public.is_app_reviewer(p.id)
  on conflict (app_type, application_id, voter_id) do update set vote = 'deny', updated_at = now();
  if (select status from public.owner_applications where id = v_app) <> 'denied' then
    raise exception 'R1: the old resolver did not decide (status %)', (select status from public.owner_applications where id = v_app);
  end if;
end
$r1$;

-- >>> record text
do $patch$
declare
  v_old text; v_new text; a text; b text; n int;
begin
  v_old := pg_get_functiondef('public.resolve_application_if_ready(text,uuid)'::regprocedure);
  a := $a$  /* v3.95: an owner application is decided only after its season's applications close */
  if p_type = 'owner' and not public._owner_app_decidable(p_id) then return; end if;
$a$;
  b := $b$  /* v3.95: an owner application is decided only after its season's applications close.
     v4.70 (commissioner, 2026-11-30: "do not auto decide any owner applications. Commissioners will manually decide
     those"): the tally never decides one, before or after the close. The ballots are the staff's advice, and a
     commissioner decides each application through override_application_decision. */
  if p_type = 'owner' then return; end if;
$b$;
  n := (length(v_old) - length(replace(v_old, a, ''))) / length(a);
  if n <> 1 then raise exception 'v4.70 owner decisions: the resolve_application_if_ready anchor matched % times', n; end if;
  execute replace(v_old, a, b);
  v_new := pg_get_functiondef('public.resolve_application_if_ready(text,uuid)'::regprocedure);
  if replace(v_new, b, a) <> v_old then
    raise exception 'v4.70 owner decisions: resolve_application_if_ready changed by more than the owner line';
  end if;
end
$patch$;

do $check$
declare
  d text := pg_get_functiondef('public.resolve_application_if_ready(text,uuid)'::regprocedure);
  v_app uuid;
begin
  if position('if p_type = ''owner'' then return; end if;' in d) = 0 then
    raise exception 'v4.70 owner decisions: the owner guard is missing';
  end if;
  if position('_owner_app_decidable(p_id) then return' in d) > 0 then
    raise exception 'v4.70 owner decisions: the old close-only test is still there';
  end if;
  if position('set search_path to ''public''' in lower(d)) = 0 then
    raise exception 'v4.70 owner decisions: the search_path setting changed';
  end if;
  if has_function_privilege('anon', 'public.resolve_application_if_ready(text,uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.resolve_application_if_ready(text,uuid)', 'execute') then
    raise exception 'v4.70 owner decisions: the API roles can run the resolver';
  end if;
  /* the resolver is a no-op for an owner application now, so asking it about a pending one is safe here */
  select id into v_app from public.owner_applications where status = 'pending' order by id limit 1;
  if v_app is not null then
    perform public.resolve_application_if_ready('owner', v_app);
    if (select status from public.owner_applications where id = v_app) <> 'pending' then
      raise exception 'v4.70 owner decisions: the resolver still decided owner application %', v_app;
    end if;
  end if;
end
$check$;
-- <<< record text

do $r3$
declare b record; v_app uuid; n int;
begin
  select * into b from _oad_before;
  v_app := b.pending[2];
  insert into public.application_ballots (app_type, application_id, voter_id, vote, updated_at)
  select 'owner', v_app, p.id, 'deny', now() from public.profiles p where public.is_app_reviewer(p.id)
  on conflict (app_type, application_id, voter_id) do update set vote = 'deny', updated_at = now();
  if (select status from public.owner_applications where id = v_app) <> 'pending' then raise exception 'R3: every reviewer denying still decided it'; end if;
  update public.application_ballots set vote = 'approve', updated_at = now() where app_type = 'owner' and application_id = v_app;
  if (select status from public.owner_applications where id = v_app) <> 'pending' then raise exception 'R3: every reviewer approving still decided it'; end if;
  perform public.resolve_all_pending_applications();
  select count(*) into n from public.owner_applications where id = any (b.pending[2:]) and status = 'pending';
  if n <> array_length(b.pending, 1) - 1 then raise exception 'R3: the cron function decided an owner application (% of % still pending)', n, array_length(b.pending, 1) - 1; end if;
  if array[has_function_privilege('anon', 'public.resolve_application_if_ready(text,uuid)', 'execute'),
           has_function_privilege('authenticated', 'public.resolve_application_if_ready(text,uuid)', 'execute'),
           has_function_privilege('service_role', 'public.resolve_application_if_ready(text,uuid)', 'execute')] is distinct from b.grants then
    raise exception 'R3: the grants changed (before %)', b.grants;
  end if;
  raise exception 'REHEARSAL OK (rolled back): R1 the old resolver denied a pending owner application; R2 the record ran; R3 deny and approve ballots from all reviewers and the cron function left % owner applications pending, grants unchanged', n;
end
$r3$;
