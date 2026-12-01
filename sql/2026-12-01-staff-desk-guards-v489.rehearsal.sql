-- Rehearsal for sql/2026-12-01-staff-desk-guards-v489.sql. The main session runs it on production as ONE execute_sql call:
-- one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2).
-- Agents never run it. Its probes insert cases, suspensions and a warning, seat a club Owner and lift suspensions, which
-- write notices and audit rows and may queue posts through pg_net; pg_net is transactional, so nothing leaves.
--
-- The record's text from "do $patch$" on is carried below byte for byte between the markers
-- (tools/staff-desk-guards-v489.test.mjs pins it).
--
-- K a commissioner; M a committee manager (staff); S a staff member who manages no committee; A a member with no case and
-- no running suspension; G another member, seated as Owner of club T inside the transaction (no club has a seat now).
-- Each probe runs in its own block that ends in a caught 'probe' raise, so probes never see each other's rows.
--   R0 before: a staffer may read a club's trade-request thread; G may turn A's trade request into an appeal; A may file a
--      case already assigned and backdated; M may lift their own suspension; with five open requests A may not appeal.
--   R1 the record runs.
--   R2 after: each of those is refused or corrected, and the doors that must keep working still do (assign_case on an
--      appeal, an office filing keeping its assignee, a lift of a member's suspension, a warning withdrawn by its giver).
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R0
-- before: staffer reads a trade request thread true; the seated Owner turned it into an appeal 1; a member filed it
-- assigned true and backdated true; the committee manager lifted their own suspension lifted; with five open the appeal was
-- refused: You already have 5 open requests with th; R1 record ran; R2 B6 trade request thread: staffer false, commissioner
-- true, filer true, club Owner true; B4 forging an appeal refused 42501, rewriting the filer refused 42501, re-routing the
-- appeal refused 42501, assign_case on it still works true; B5 member filing assigned false, backdated false, staff filing
-- keeps its assignee true; B7 own lift refused: You can't rule on yourself. A commissioner has to.; a staffer's refused:
-- Only a commissioner can lift a suspension of a member of lea; the commissioner lifted it lifted; a member's lifted, told
-- it leaves the public record, a Discord-conduct one names the timeout; the giver withdrew the warning, logged
-- warning_withdrawn true, a second press says: Nothing was withdrawn: that warning is no longer on the record. Reload the
-- page.; B8 a sixth complaint refused (true), the appeal went in linked true, a general appeal refused by the cap (true); A3
-- served notice: It ended with Season 1 and stays on your record as served. You may be scheduled and play again (Rule
-- 7.2).". Earlier runs: two stopped at the record's own checks (the function list had one entry too many; the self-check
-- looked for the message with a single quote where the source doubles it), both fixed here; one passed with this same
-- result under the number v4.88, which a parallel session then took, so the record was renumbered and run again.
-- Afterwards production still had the old lift_suspension, no ab_guard_case trigger, no rehearsal suspension or case, and
-- no seated Owner: nothing stuck.

begin;

do $setup$
declare k uuid; m uuid; s uuid; a uuid; g uuid; t uuid;
begin
  select p.id into k from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1;
  select p.id into m from public.profiles p where p.role = 'staff' and public.is_any_committee_manager(p.id) order by p.id limit 1;
  select p.id into s from public.profiles p where p.role = 'staff' and not p.banned and p.id is distinct from m
     and not public.is_any_committee_manager(p.id) and not public.is_staff_suspended(p.id) order by p.id limit 1;
  select p.id into a from public.profiles p where p.role = 'member' and not p.banned
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id)
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id) order by p.id limit 1;
  select p.id into g from public.profiles p where p.role = 'member' and not p.banned and p.id <> a
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id and q.status = 'active')
     and not exists (select 1 from public.teams x where p.id in (x.owner_profile_id, x.gm_profile_id, x.agm_profile_id))
   order by p.id desc limit 1;
  select x.id into t from public.teams x order by x.id limit 1;
  if k is null or m is null or s is null or a is null or g is null or t is null then raise exception 'setup: K, M, S, A, G or T not found'; end if;
  perform set_config('rh.k', k::text, true); perform set_config('rh.m', m::text, true); perform set_config('rh.s', s::text, true);
  perform set_config('rh.a', a::text, true); perform set_config('rh.g', g::text, true); perform set_config('rh.t', t::text, true);
end $setup$;

do $r0$
declare k uuid := current_setting('rh.k'); m uuid := current_setting('rh.m'); s uuid := current_setting('rh.s'); a uuid := current_setting('rh.a');
  g uuid := current_setting('rh.g'); t uuid := current_setting('rh.t'); got text := ''; tr uuid; sid uuid; ok boolean; n int; e text; ag uuid; ca timestamptz; i int;
begin
  begin   -- B6
    insert into public.action_requests (profile_id, type, route, team_id, subject, details)
      values (a, 'trade_request', 'manager', t, 'Trade request', 'rehearsal') returning id into tr;
    perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true); execute 'set local role authenticated'; ok := public.can_see_request(tr); execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    got := got || 'staffer reads a trade request thread ' || ok;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR ' || sqlerrm; end if; end;
  begin   -- B4
    update public.teams set owner_profile_id = g where id = t;
    insert into public.action_requests (profile_id, type, route, team_id, subject, details)
      values (a, 'trade_request', 'manager', t, 'Trade request', 'rehearsal') returning id into tr;
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue)
      values (a, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice') returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    update public.action_requests set type = 'appeal', suspension_id = sid where id = tr;
    get diagnostics n = row_count;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    got := got || '; the seated Owner turned it into an appeal ' || n;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR ' || sqlerrm; end if; end;
  begin   -- B5
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, subject, details, assigned_to, assigned_at, created_at)
      values (a, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal', s, now(), now() - interval '30 days') returning id into tr;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    select assigned_to, created_at into ag, ca from public.action_requests where id = tr;
    got := got || '; a member filed it assigned ' || (ag is not null) || ' and backdated ' || (ca < now() - interval '29 days');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR ' || sqlerrm; end if; end;
  begin   -- B7
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue)
      values (m, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice') returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated'; perform public.lift_suspension(sid); execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    got := got || '; the committee manager lifted their own suspension ' || (select status from public.suspensions where id = sid);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR ' || sqlerrm; end if; end;
  begin   -- B8
    for i in 1 .. 5 loop
      insert into public.action_requests (profile_id, type, route, subject, details, created_at)
        values (a, 'complaint', 'commissioner', 'Rehearsal ' || i, 'rehearsal', now() - interval '1 hour');
    end loop;
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue)
      values (a, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice') returning id into sid;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      insert into public.action_requests (profile_id, type, route, subject, details, suspension_id)
        values (a, 'appeal', 'commissioner', 'Appeal', 'rehearsal appeal', sid);
      execute 'reset role'; perform set_config('request.jwt.claims', '', true);
      got := got || '; with five open the appeal went in';
    exception when others then got := got || '; with five open the appeal was refused: ' || left(sqlerrm, 40); end;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR ' || sqlerrm; end if; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if got <> 'staffer reads a trade request thread true; the seated Owner turned it into an appeal 1; a member filed it assigned true and backdated true; the committee manager lifted their own suspension lifted; with five open the appeal was refused: You already have 5 open requests with th' then
    raise exception 'R0: not as found: %', got;
  end if;
  perform set_config('rh.log', 'R0 before: ' || got, true);
end $r0$;

-- >>> record
do $patch$
declare
  v_fn text[] := array['public.mark_served_suspensions()',
                       'public.lift_suspension(uuid)', 'public.lift_suspension(uuid)', 'public.lift_suspension(uuid)',
                       'public.notify_suspension()', 'public.can_see_request(uuid)', 'public.guard_action_request_flood()'];
  v_old text[] := array[
    $o$      'It ended at 11:59 PM Eastern on its last day and stays on your record as served. You may be scheduled and play again (Rule 7.2).',$o$,
    $o$  update public.suspensions set status='lifted', lifted_at=now() where id=p_id and status='active';$o$,
    $o$  if n <> 1 then raise exception 'Nothing was lifted - that suspension is not active any more. Reload the page.'; end if;$o$,
    $o$         else 'The league office has lifted it. You may be dressed again from your club''s next game. '||
              'The suspension stays on your record as served (Chapter 7).' end, 'rulebook', null);
  perform public.log_admin_action('suspension_lifted','suspension',p_id::text,$o$,
    $o$, and the notice and the DM say so */$o$,
    $o$      or public.is_staff()
$o$,
    $o$  if v_open >= 5 then$o$];
  v_new text[] := array[
    $n$      case when r.mode = 'seasons'   /* v4.89: a season-long suspension ends with its season, not at 11:59 PM on a day */
           then 'It ended with Season '||r.until_season||' and stays on your record as served. You may be scheduled and play again (Rule 7.2).'
           else 'It ended at 11:59 PM Eastern on its last day and stays on your record as served. You may be scheduled and play again (Rule 7.2).' end,$n$,
    $n$  /* v4.89 (review of v4.84, item B7): Rule 7.1, no official rules on a matter that involves them. extend_suspension's
     two checks: nobody but a commissioner lifts their own suspension or one on a member of league staff or a commissioner.
     A staff member withdrawing a warning they gave passed the check above and keeps that power. */
  if not public.is_commissioner() and not (s.mode = 'warning' and s.created_by = auth.uid()) then
    if s.profile_id = auth.uid() then raise exception 'You can''t rule on yourself. A commissioner has to.'; end if;
    if (select p.role::text from public.profiles p where p.id = s.profile_id) in ('staff', 'commissioner') then
      raise exception 'Only a commissioner can lift a suspension of a member of league staff or a commissioner (Rule 7.1).';
    end if;
  end if;
  update public.suspensions set status='lifted', lifted_at=now() where id=p_id and status='active';$n$,
    $n$  if n <> 1 then   /* v4.89: says which it was, and no spaced hyphen */
    raise exception '%', case when s.mode = 'warning' then 'Nothing was withdrawn: that warning is no longer on the record. Reload the page.'
                              else 'Nothing was lifted: that suspension is not active any more. Reload the page.' end;
  end if;$n$,
    $n$         else 'The league office has lifted it.'   /* v4.89: a lifted row is not served and leaves the public record */
              ||case when s.scope = 'staff' then ' Your staff duties and powers are restored.'
                     else ' You may be dressed again from your club''s next game.'
                          ||case when s.scope = 'both' then ' Your staff duties and powers are restored.' else '' end
                          ||case when coalesce(s.venue, 'ice') = 'discord'
                                 then ' Your timeout in the league Discord is cleared within minutes, and you may sign up and apply again.' else '' end end
              ||' It no longer appears on the public record (Rule 7.2).' end, 'rulebook', null);
  /* v4.89: a withdrawn warning is logged as one, as _issue_suspension logs warning_issued */
  perform public.log_admin_action(case when s.mode = 'warning' then 'warning_withdrawn' else 'suspension_lifted' end,'suspension',p_id::text,$n$,
    $n$, and the notice and the DM say so; v4.89: v4.84 removed the DM, so the notice alone says it */$n$,
    $n$      /* v4.89 (review of v4.84, item B6): staff as ar_read lets them in, so a club's trade request (route 'manager',
         Rule 2.3) stays out of the office and media-only staff read no case */
      or (coalesce(r.route, '') <> 'manager' and public.is_staff() and not public.is_media_only_staff((select auth.uid())))
$n$,
    $n$  /* v4.89 (review of v4.84, item B8): an appeal of a suspension not yet appealed passes the open-request cap. A member
     has no way to close their own requests, and link_appeal (which runs after this) allows one appeal per suspension; the
     ten-minute rate check below still applies. A general appeal with no suspension to link stays under the cap. */
  if v_open >= 5 and not (new.type = 'appeal' and exists (
       select 1 from public.suspensions x
        where x.profile_id = new.profile_id and x.status <> 'lifted'
          and (new.suspension_id is null or x.id = new.suspension_id)
          and not exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = x.id))) then$n$];
  v_def text; v_out text; i int; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_old, 1) <> array_length(v_new, 1) then
    raise exception 'v4.89: % functions, % anchors, % replacements', array_length(v_fn, 1), array_length(v_old, 1), array_length(v_new, 1);
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v4.89: anchor % in % matched % times', i, v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v4.89: % changed by more than patch %', v_fn[i], i; end if;
  end loop;
end
$patch$;

/* B4: an appeal's type, filer, route and suspension are fixed once it is filed; every case's type and filer are fixed for
   anyone who is not office staff. Commissioners, the service role and database jobs (no API caller) pass. */
create or replace function public.guard_case_fields() returns trigger
  language plpgsql security definer set search_path to '' as $fn$
begin
  if public.is_commissioner() or public.trusted_writer() or (select auth.uid()) is null then return new; end if;
  if (old.type = 'appeal' or new.type = 'appeal')
     and (new.type is distinct from old.type or new.profile_id is distinct from old.profile_id
          or new.route is distinct from old.route or new.suspension_id is distinct from old.suspension_id) then
    raise exception 'An appeal''s filer, suspension and route are fixed once it is filed (Rule 7.6). A commissioner can correct one.'
      using errcode = '42501';
  end if;
  if (new.type is distinct from old.type or new.profile_id is distinct from old.profile_id)
     and not (public.is_staff() and not public.is_media_only_staff((select auth.uid()))) then
    raise exception 'A case''s type and the member who filed it are fixed once it is filed.' using errcode = '42501';
  end if;
  return new;
end $fn$;
revoke all on function public.guard_case_fields() from public, anon, authenticated;
drop trigger if exists ab_guard_case_fields on public.action_requests;
create trigger ab_guard_case_fields before update on public.action_requests
  for each row execute function public.guard_case_fields();

/* B5: a case is filed unclaimed and dated now, unless office staff file it (assign_case is the door that claims one) */
create or replace function public.guard_case_insert() returns trigger
  language plpgsql security definer set search_path to '' as $fn$
begin
  if public.is_commissioner() or public.trusted_writer() or (select auth.uid()) is null
     or (public.is_staff() and not public.is_media_only_staff((select auth.uid()))) then
    return new;
  end if;
  new.assigned_to := null;
  new.assigned_at := null;
  new.created_at := now();
  return new;
end $fn$;
revoke all on function public.guard_case_insert() from public, anon, authenticated;
drop trigger if exists ab_guard_case_insert on public.action_requests;
create trigger ab_guard_case_insert before insert on public.action_requests
  for each row execute function public.guard_case_insert();

do $check$
declare d text;
begin
  d := pg_get_functiondef('public.mark_served_suspensions()'::regprocedure);
  if position('It ended with Season ' in d) = 0 then raise exception 'v4.89 check: mark_served_suspensions'; end if;
  d := pg_get_functiondef('public.lift_suspension(uuid)'::regprocedure);
  /* the function's source holds the message as a literal, so its quote is doubled there */
  if position('You can''''t rule on yourself. A commissioner has to.' in d) = 0 or position('stays on your record as served' in d) > 0
     or position('Nothing was lifted - ' in d) > 0 or position('''warning_withdrawn''' in d) = 0 then
    raise exception 'v4.89 check: lift_suspension';
  end if;
  if position('v4.89: v4.84 removed the DM' in pg_get_functiondef('public.notify_suspension()'::regprocedure)) = 0 then
    raise exception 'v4.89 check: notify_suspension comment';
  end if;
  d := pg_get_functiondef('public.can_see_request(uuid)'::regprocedure);
  if position('or public.is_staff()' in d) > 0 or position('is_media_only_staff' in d) = 0 then raise exception 'v4.89 check: can_see_request'; end if;
  if position('new.type = ''appeal'' and exists' in pg_get_functiondef('public.guard_action_request_flood()'::regprocedure)) = 0 then
    raise exception 'v4.89 check: guard_action_request_flood';
  end if;
  if (select count(*) from pg_trigger where tgrelid = 'public.action_requests'::regclass
       and tgname in ('ab_guard_case_fields', 'ab_guard_case_insert') and tgenabled = 'O') <> 2 then
    raise exception 'v4.89 check: the two case guards are not both on';
  end if;
  if has_function_privilege('authenticated', 'public.guard_case_fields()', 'EXECUTE') or has_function_privilege('anon', 'public.guard_case_insert()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.guard_case_insert()', 'EXECUTE') or has_function_privilege('anon', 'public.guard_case_fields()', 'EXECUTE') then
    raise exception 'v4.89 check: a case guard is executable by an API role';
  end if;
end
$check$;
-- <<< record

do $r2$
declare k uuid := current_setting('rh.k'); m uuid := current_setting('rh.m'); s uuid := current_setting('rh.s'); a uuid := current_setting('rh.a');
  g uuid := current_setting('rh.g'); t uuid := current_setting('rh.t');
  got text := ''; tr uuid; ap uuid; sid uuid; ok boolean; ok2 boolean; ok3 boolean; ok4 boolean; n int; e text; ag uuid; ca timestamptz; i int;
  v_title text; v_body text; v_act text;
begin
  begin   -- B6: the thread gate matches ar_read
    update public.teams set owner_profile_id = g where id = t;
    insert into public.action_requests (profile_id, type, route, team_id, subject, details)
      values (a, 'trade_request', 'manager', t, 'Trade request', 'rehearsal') returning id into tr;
    perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    ok := public.can_see_request(tr);
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true); ok2 := public.can_see_request(tr);
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); ok3 := public.can_see_request(tr);
    perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true); ok4 := public.can_see_request(tr);
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    got := got || 'B6 trade request thread: staffer ' || ok || ', commissioner ' || ok2 || ', filer ' || ok3 || ', club Owner ' || ok4;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR ' || sqlerrm; end if; end;

  begin   -- B4: a filed appeal and a filed case keep their fields
    update public.teams set owner_profile_id = g where id = t;
    insert into public.action_requests (profile_id, type, route, team_id, subject, details)
      values (a, 'trade_request', 'manager', t, 'Trade request', 'rehearsal') returning id into tr;
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue)
      values (a, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice') returning id into sid;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      update public.action_requests set type = 'appeal', suspension_id = sid where id = tr;
      got := got || '; B4 the Owner forged an appeal';
    exception when others then get stacked diagnostics e = returned_sqlstate; got := got || '; B4 forging an appeal refused ' || e; end;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      update public.action_requests set profile_id = g where id = tr;
      got := got || ', the Owner rewrote the filer';
    exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', rewriting the filer refused ' || e; end;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, subject, details, suspension_id)
      values (a, 'appeal', 'commissioner', 'Appeal', 'rehearsal appeal', sid) returning id into ap;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      update public.action_requests set route = 'manager', team_id = t where id = ap;
      got := got || ', a staffer re-routed the appeal';
    exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', re-routing the appeal refused ' || e; end;
    perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    perform public.assign_case(ap, s);
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    got := got || ', assign_case on it still works ' || ((select assigned_to from public.action_requests where id = ap) = s);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR ' || sqlerrm; end if; end;

  begin   -- B5: a member's filing is unclaimed and dated now; an office filing keeps its assignee
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, subject, details, assigned_to, assigned_at, created_at)
      values (a, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal', s, now(), now() - interval '30 days') returning id into tr;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    select assigned_to, created_at into ag, ca from public.action_requests where id = tr;
    got := got || '; B5 member filing assigned ' || (ag is not null) || ', backdated ' || (ca < now() - interval '1 minute');
    perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, subject, details, assigned_to, assigned_at)
      values (s, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal', s, now()) returning id into tr;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    got := got || ', staff filing keeps its assignee ' || ((select assigned_to from public.action_requests where id = tr) = s);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR ' || sqlerrm; end if; end;

  begin   -- B7 and A3: lift_suspension
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue)
      values (m, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice') returning id into sid;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      perform public.lift_suspension(sid);
      got := got || '; B7 the committee manager lifted their own';
    exception when others then got := got || '; B7 own lift refused: ' || sqlerrm; end;
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue)
      values (s, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice') returning id into sid;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      perform public.lift_suspension(sid);
      got := got || '; the committee manager lifted a staffer''s';
    exception when others then got := got || '; a staffer''s refused: ' || left(sqlerrm, 60); end;
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    perform public.lift_suspension(sid);
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    got := got || '; the commissioner lifted it ' || (select status from public.suspensions where id = sid);
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue)
      values (a, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice') returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    perform public.lift_suspension(sid);
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    select count(*) into n from public.notifications where profile_id = a and title = 'Your suspension has been lifted'
       and body = 'The league office has lifted it. You may be dressed again from your club''s next game. It no longer appears on the public record (Rule 7.2).';
    if n <> 1 or not exists (select 1 from public.admin_audit where target_id = sid::text and action = 'suspension_lifted')
       or exists (select 1 from public.notifications where profile_id = a and title = 'Your suspension has been lifted' and body like '%as served%') then
      raise exception 'B7 member lift: notices % or the audit row is wrong', n;
    end if;
    got := got || '; a member''s lifted, told it leaves the public record';
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue)
      values (a, 'rehearsal', 'date', now() + interval '3 days', 'play', 'discord') returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    perform public.lift_suspension(sid);
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    if not exists (select 1 from public.notifications where profile_id = a and title = 'Your suspension has been lifted'
                    and body = 'The league office has lifted it. You may be dressed again from your club''s next game. Your timeout in the league Discord is cleared within minutes, and you may sign up and apply again. It no longer appears on the public record (Rule 7.2).') then
      raise exception 'B7 Discord lift: no notice naming the timeout';
    end if;
    got := got || ', a Discord-conduct one names the timeout';
    insert into public.suspensions (profile_id, reason, mode, scope, venue, created_by)
      values (a, 'rehearsal warning', 'warning', 'play', 'ice', s) returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    perform public.lift_suspension(sid);
    begin
      perform public.lift_suspension(sid);
      e := 'went through';
    exception when others then e := sqlerrm; end;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    got := got || '; the giver withdrew the warning, logged warning_withdrawn ' || exists (select 1 from public.admin_audit where target_id = sid::text and action = 'warning_withdrawn')
               || ', a second press says: ' || coalesce(e, '(nothing)');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR ' || sqlerrm; end if; end;

  begin   -- B8: the open-request cap and an appeal
    for i in 1 .. 5 loop
      insert into public.action_requests (profile_id, type, route, subject, details, created_at)
        values (a, 'complaint', 'commissioner', 'Rehearsal ' || i, 'rehearsal', now() - interval '1 hour');
    end loop;
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue)
      values (a, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice') returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin
      insert into public.action_requests (profile_id, type, route, subject, details) values (a, 'complaint', 'commissioner', 'Sixth', 'rehearsal');
      got := got || '; B8 a sixth complaint went in';
    exception when others then got := got || '; B8 a sixth complaint refused (' || (sqlerrm like 'You already have 5 open requests%') || ')'; end;
    insert into public.action_requests (profile_id, type, route, subject, details, suspension_id)
      values (a, 'appeal', 'commissioner', 'Appeal', 'rehearsal appeal', sid) returning id into ap;
    got := got || ', the appeal went in linked ' || ((select suspension_id from public.action_requests where id = ap) = sid);
    begin
      insert into public.action_requests (profile_id, type, route, subject, details) values (a, 'appeal', 'commissioner', 'Appeal', 'rehearsal general appeal');
      got := got || ', a general appeal went in';
    exception when others then got := got || ', a general appeal refused by the cap (' || (sqlerrm like 'You already have 5 open requests%') || ')'; end;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR ' || sqlerrm; end if; end;

  begin   -- A3: a season-long suspension is served with its season's words
    insert into public.suspensions (profile_id, reason, mode, until_season, scope, venue)
      values (a, 'rehearsal', 'seasons', 1, 'play', 'ice') returning id into sid;
    perform public.mark_served_suspensions();
    select body into v_body from public.notifications where profile_id = a and title = 'Your suspension is over' order by created_at desc, id desc limit 1;
    got := got || '; A3 served notice: ' || coalesce(v_body, '(none)');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR ' || sqlerrm; end if; end;

  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if got <> 'B6 trade request thread: staffer false, commissioner true, filer true, club Owner true'
      || '; B4 forging an appeal refused 42501, rewriting the filer refused 42501, re-routing the appeal refused 42501, assign_case on it still works true'
      || '; B5 member filing assigned false, backdated false, staff filing keeps its assignee true'
      || '; B7 own lift refused: You can''t rule on yourself. A commissioner has to.'
      || '; a staffer''s refused: Only a commissioner can lift a suspension of a member of lea'
      || '; the commissioner lifted it lifted; a member''s lifted, told it leaves the public record, a Discord-conduct one names the timeout'
      || '; the giver withdrew the warning, logged warning_withdrawn true, a second press says: Nothing was withdrawn: that warning is no longer on the record. Reload the page.'
      || '; B8 a sixth complaint refused (true), the appeal went in linked true, a general appeal refused by the cap (true)'
      || '; A3 served notice: It ended with Season 1 and stays on your record as served. You may be scheduled and play again (Rule 7.2).' then
    raise exception 'R2: not as expected: %', got;
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 ' || got, true);
end $r2$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
