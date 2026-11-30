-- v4.70 (2026-11-30): an owner application is decided by a commissioner, never by the staff tally.
--
-- Commissioner, 2026-11-30: "do not auto decide any owner applications. Commissioners will manually decide those".
--
-- Why: resolve_application_if_ready decided an owner application from the staff ballots (v3.68: approved once more than
-- half of every reviewer approve, denied once that can no longer happen) as soon as its season's applications closed
-- (v3.95). Two paths run it: cron owner-app-resolve every 15 minutes (v3.96) and the application_ballots_resolve trigger
-- on every ballot. At the Season 2 close (2026-11-29 04:59 UTC) the cron's first run, 05:00 UTC, denied three owner
-- applications that each held five reviewer deny ballots of ten, and each applicant got the "did not approve" notice.
-- Nine were still pending when this was written, and any ballot could have decided one.
--
-- What changes: resolve_application_if_ready returns at once for an owner application, before or after the close, so
-- neither the cron nor a ballot decides one. The ballots stay on the Staff Desk as the staff's advice. A commissioner
-- decides each through override_application_decision (commissioner only, pending only, unchanged), whose approval still
-- seats the owner (_owner_app_autoplace), holds a franchise the league does not field for the go-ahead, and tells the
-- applicant.
-- What does not change: staff, management (GM and AGM) and committee applications keep their tallies, so the cron stays
-- (resolve_all_pending_applications loops over all four types and now skips owner ones inside the resolver);
-- owner-decision-watch keeps reminding the commissioners which owner applications are still pending before
-- owner_decision_by_<n>; the three applications already denied stay as they are until a commissioner says otherwise
-- (putting one back to pending re-stamps filed_at, which restarts its vote: stamp_app_filed_at, v4.22).
-- _owner_app_decidable is no longer called by the resolver and is left in place (nothing else is changed here).
--
-- REHEARSAL (2026-11-30, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R1 the
-- old resolver denied a pending owner application; R2 the record ran; R3 deny and approve ballots from all reviewers and the
-- cron function left 8 owner applications pending, grants unchanged". Afterwards the resolver md5 was still
-- 7f219fcb87219670ecc0e4f4ef612468, Season 2 held denied 3, withdrawn 3, pending 9, and no owner ballot was newer than ten
-- minutes: nothing stuck.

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
