-- Rehearsal for sql/2026-12-02-case-and-ban-guards-v497.sql. The main session runs it on production as ONE execute_sql
-- call: one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol
-- step 2). Agents never run it. Its probes ban a member and a commissioner, file and rewrite cases and edit profiles;
-- they write notices, club notices and audit rows and may queue posts and DMs through pg_net and discord_dms, all inside
-- the transaction, so nothing leaves.
--
-- The record's text from "do $patch$" on is carried below byte for byte between the markers
-- (tools/case-and-ban-guards-v497.test.cjs pins it).
--
-- K and K2 two commissioners; S a staff member; A a member with no case and no suspension; M a member rostered in
-- Season 1 (complete) with a Season 1 stint still open, a Season 2 sign-up, no seat and no suspension; T1 M's Season 1
-- club; B a banned member; C a league complaint A filed. Each probe runs in its own block that ends in a caught 'probe'
-- raise.
--   R0 before: a ban of M takes M's Season 1 spot, closes the stint as banned and writes a club notice; a staffer
--      changes C's filer, kind, position and target; B edits their own EA ID; a banned K2 still passes is_commissioner()
--      and lifts their own ban; M files a trade request naming Season 1 and T1.
--   R1 the record runs.
--   R2 after: each of those is refused or left alone, and what must keep working still does.
--
-- REHEARSAL (2026-12-02, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: a ban took the Season 1 spot true, closed the stint as banned 1, wrote a club notice 1; a staffer changed
-- the filer 1, the position 1, the target 1, the kind to trade request 1; a banned member changed their EA ID 1 true; a
-- banned commissioner passes is_commissioner true and lifted their own ban true; a trade request naming Season 1 went in
-- true under Season 1 true; R1 record ran; R2 ban-grounds 0 the Season 1 spot kept true, the Season 1 stint still open
-- true, club notices 0, the Season 2 sign-up withdrawn true and archived true, banned true; critic 0 a staffer changing
-- the filer 42501, the position 42501, the target 42501, the kind 42501, the words 42501; marks it reviewing 1, takes it
-- true; the commissioner corrects the kind 1; ban-grounds 2 a banned member changing their EA ID 42501, their gamertag
-- 42501; a commissioner edits it 1, a member who is not banned edits their own 1; ban-grounds 3 a banned commissioner
-- passes is_commissioner false, lifting their own ban refused; another commissioner passes true and lifts it true; F2 a
-- trade request naming Season 1 42501; a member's complaint naming Season 1 is filed under the current season true, a
-- staffer's keeps Season 1 true". A run of R0 alone came first and found the same. Not exercised here: a trade request
-- by a member rostered in Season 2 (no one is yet; the own-club test is v4.93's, unchanged). Afterwards production still
-- had the old is_commissioner, ban_player and guard_case_fields, no rehearsal case and no rehearsal EA ID: nothing stuck.
-- No one has been banned since Season 1 completed (the last ban was 2026-10-27), so no Season 1 roster needs repair.

begin;

do $setup$
declare k uuid; k2 uuid; s uuid; a uuid; m uuid; t1 uuid; b uuid; s1 uuid; c uuid;
begin
  select p.id into k from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1;
  select p.id into k2 from public.profiles p where p.role = 'commissioner' and not p.banned and p.id <> k order by p.id limit 1;
  select p.id into s from public.profiles p where p.role = 'staff' and not p.banned and not public.is_staff_suspended(p.id)
     and not public.is_media_only_staff(p.id) order by p.id limit 1;
  select p.id into a from public.profiles p where p.role = 'member' and not p.banned
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id)
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id) order by p.id limit 1;
  select se.id into s1 from public.seasons se where se.status = 'complete' order by se.number desc limit 1;
  select rs.profile_id, rs.team_id into m, t1 from public.roster_spots rs join public.profiles p on p.id = rs.profile_id
   where rs.season_id = s1 and p.role = 'member' and not p.banned and p.id <> a
     and not exists (select 1 from public.teams x where p.id in (x.owner_profile_id, x.gm_profile_id, x.agm_profile_id))
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id)
     and exists (select 1 from public.roster_tenures rt where rt.profile_id = p.id and rt.season_id = s1 and rt.left_at is null)
     and exists (select 1 from public.season_registrations sr where sr.profile_id = p.id and sr.season_id = public.current_season_id())
   order by rs.profile_id limit 1;
  select p.id into b from public.profiles p where p.banned and p.role = 'member' order by p.id limit 1;
  if k is null or k2 is null or s is null or a is null or m is null or t1 is null or b is null or s1 is null then
    raise exception 'setup: K, K2, S, A, M, T1, B or Season 1 not found';
  end if;
  insert into public.action_requests (profile_id, type, route, subject, details) values (a, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal') returning id into c;
  perform set_config('rh.k', k::text, true); perform set_config('rh.k2', k2::text, true); perform set_config('rh.s', s::text, true);
  perform set_config('rh.a', a::text, true); perform set_config('rh.m', m::text, true); perform set_config('rh.t1', t1::text, true);
  perform set_config('rh.b', b::text, true); perform set_config('rh.s1', s1::text, true); perform set_config('rh.c', c::text, true);
end $setup$;

do $r0$
declare k uuid := current_setting('rh.k'); k2 uuid := current_setting('rh.k2'); s uuid := current_setting('rh.s'); a uuid := current_setting('rh.a');
  m uuid := current_setting('rh.m'); t1 uuid := current_setting('rh.t1'); b uuid := current_setting('rh.b'); s1 uuid := current_setting('rh.s1');
  c uuid := current_setting('rh.c'); got text := ''; tr uuid; n1 int; n2 int; n3 int; n4 int; v boolean;
begin
  begin   -- ban-grounds 0
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    perform public.ban_player(m, 'rehearsal grounds');
    execute 'reset role';
    got := got || 'a ban took the Season 1 spot ' || (not exists (select 1 from public.roster_spots where profile_id = m and season_id = s1))
               || ', closed the stint as banned ' || (select count(*) from public.roster_tenures where profile_id = m and season_id = s1 and left_how = 'banned' and left_at >= now())
               || ', wrote a club notice ' || (select count(*) from public.club_notices where team_id = t1 and created_at = now() and title like 'Removed (banned)%');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || 'ban-grounds 0 ERR ' || sqlerrm; end if; end;
  begin   -- critic 0 and live-state 0
    perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    update public.action_requests set profile_id = m where id = c; get diagnostics n1 = row_count;
    update public.action_requests set requested_position = 'G' where id = c; get diagnostics n2 = row_count;
    update public.action_requests set target_profile_id = m where id = c; get diagnostics n3 = row_count;
    update public.action_requests set type = 'trade_request' where id = c; get diagnostics n4 = row_count;
    execute 'reset role';
    got := got || '; a staffer changed the filer ' || n1 || ', the position ' || n2 || ', the target ' || n3 || ', the kind to trade request ' || n4;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; critic 0 ERR ' || sqlerrm; end if; end;
  begin   -- ban-grounds 2
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    update public.profiles set ea_id = 'rehearsal-ea-b' where id = b; get diagnostics n1 = row_count;
    execute 'reset role';
    got := got || '; a banned member changed their EA ID ' || n1 || ' ' || ((select ea_id from public.profiles where id = b) = 'rehearsal-ea-b');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; ban-grounds 2 ERR ' || sqlerrm; end if; end;
  begin   -- ban-grounds 3
    perform set_config('app.role_grant', 'on', true);
    update public.profiles set banned = true, ban_reason = 'rehearsal', banned_at = now() where id = k2;
    perform set_config('app.role_grant', '', true);
    perform set_config('request.jwt.claims', json_build_object('sub', k2, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    v := public.is_commissioner();
    perform public.unban_player(k2);
    execute 'reset role';
    got := got || '; a banned commissioner passes is_commissioner ' || v || ' and lifted their own ban ' || (not (select banned from public.profiles where id = k2));
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; ban-grounds 3 ERR ' || sqlerrm; end if; end;
  begin   -- F2
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, team_id, season_id, subject, details)
      values (m, 'trade_request', 'manager', t1, s1, 'Trade request', 'rehearsal') returning id into tr;
    execute 'reset role';
    got := got || '; a trade request naming Season 1 went in ' || (tr is not null) || ' under Season 1 ' || ((select season_id from public.action_requests where id = tr) = s1);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; F2 ERR ' || sqlerrm; end if; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if got <> 'a ban took the Season 1 spot true, closed the stint as banned 1, wrote a club notice 1; a staffer changed the filer 1, the position 1, the target 1, the kind to trade request 1; a banned member changed their EA ID 1 true; a banned commissioner passes is_commissioner true and lifted their own ban true; a trade request naming Season 1 went in true under Season 1 true' then
    raise exception 'R0: not as found: %', got;
  end if;
  perform set_config('rh.log', 'R0 before: ' || got, true);
end $r0$;

-- >>> record
do $patch$
declare
  v_fn text[] := array['public.ban_player(uuid,text)', 'public.guard_case_fields()', 'public.guard_profile_role()',
                       'public.guard_case_insert()'];
  v_old text[] := array[
    $o$  perform public._remove_for_discipline(p_profile, 'banned');
  update public.teams set owner_profile_id=null where owner_profile_id=p_profile;
  update public.teams set gm_profile_id   =null where gm_profile_id   =p_profile;
  update public.teams set agm_profile_id  =null where agm_profile_id  =p_profile;
  perform set_config('app.roster_reason', 'banned', true);
  delete from public.roster_spots where profile_id=p_profile;
  perform set_config('app.roster_reason', '', true);
  update public.contracts set status='expired', updated_at=now() where profile_id=p_profile and status='active';
  update public.contracts set status='voided', updated_at=now() where profile_id=p_profile and status='signed';
$o$,
    $o$  /* v4.92 (review of v4.89, L4): anyone who is not office staff$o$,
    $o$  if public.trusted_writer() or public.is_commissioner() then return new; end if;
$o$,
    $o$  new.season_id := coalesce(new.season_id, public.current_season_id());
$o$];
  v_new text[] := array[
    $n$  perform public._remove_for_discipline(p_profile, 'banned');
  /* v4.95 (review of v4.93, ban-grounds 0): _remove_for_discipline is the one door. The clean-up that followed here (the
     seats, an unfiltered roster delete, the contracts) found nothing left only while no season was complete; once Season 1
     completed, its delete took a member's Season 1 roster spot out of the archive, closed their Season 1 stint as banned
     and posted "Removed (banned)" to that club's room. A completed season's roster stays as it was played */
$n$,
    $n$  /* v4.95 (review of v4.93, critic 0 and live-state 0): office staff work a case; they do not rewrite it. A staffer who
     was neither its filer nor its target could change its filer, kind, positions and target, so forge a member's position
     change and approve it (decide_position_change rewrites whoever profile_id names), or retype a league case as a trade
     request, which hid it from every Staff Desk. Anyone but a commissioner changes only the decision (status, answer) and,
     below for office staff only, who is working it (assign_case); the rest is a commissioner's to correct */
  if (to_jsonb(new) - 'status' - 'response' - 'updated_at' - 'assigned_to' - 'assigned_at')
     is distinct from (to_jsonb(old) - 'status' - 'response' - 'updated_at' - 'assigned_to' - 'assigned_at') then
    raise exception 'A case''s filer, kind, positions, target and words are fixed once it is filed. A commissioner can correct them.'
      using errcode = '42501';
  end if;
  /* v4.92 (review of v4.89, L4): anyone who is not office staff$n$,
    $n$  if public.trusted_writer() or public.is_commissioner() then return new; end if;
  /* v4.95 (review of v4.93, ban-grounds 2): an expelled member keeps a session (the ban screen) but changes nothing on their
     profile. A new EA ID took the expelled account out of the Rule 1.1 bar on its alternate accounts, and a new gamertag or
     picture changed the Season 1 pages. A commissioner and the league's own jobs (trusted_writer) still edit it */
  if old.banned and old.id = (select auth.uid()) then
    raise exception 'Your access to the league has been revoked, so your profile cannot be changed (Rule 7.2).' using errcode = '42501';
  end if;
$n$,
    $n$  /* v4.95 (review of v4.93, F2): naming Season 1 took a trade request past the own-club test (a Season 1 roster spot) and
     the Season 2 deadline. A trade request is always the current season's, and anyone but office staff files under the
     current season whatever the site sent */
  if new.type = 'trade_request'
     or not (public.is_commissioner() or (public.is_staff() and not public.is_media_only_staff((select auth.uid())))) then
    new.season_id := public.current_season_id();
  else
    new.season_id := coalesce(new.season_id, public.current_season_id());
  end if;
$n$];
  v_def text; v_out text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_fn, 1) <> array_length(v_new, 1) then
    raise exception 'v4.95: % functions, % anchors, % replacements', array_length(v_fn, 1), array_length(v_old, 1), array_length(v_new, 1);
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v4.95: anchor % in % matched % times', i, v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v4.95: % changed by more than patch %', v_fn[i], i; end if;
  end loop;
end $patch$;

-- ban-grounds 3: CREATE OR REPLACE keeps the grants (anon keeps EXECUTE: anon-readable policies call it)
create or replace function public.is_commissioner()
  returns boolean
  language sql
  stable security definer
  set search_path to ''
as $$
  /* v4.95 (review of v4.93, ban-grounds 3): an expelled commissioner holds no commissioner power (Rule 7.2), as v4.60 made
     is_staff() read the ban. ban_player keeps the role so an unban by another commissioner restores it; before this a
     banned commissioner kept every commissioner door, lifting their own ban included */
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'commissioner' and not banned);
$$;

do $check$
declare d text;
begin
  d := pg_get_functiondef('public.ban_player(uuid,text)'::regprocedure);
  if position('delete from public.roster_spots' in d) > 0 or position('update public.teams' in d) > 0 or position('update public.contracts' in d) > 0
     or position('perform public._remove_for_discipline(p_profile, ''banned'');' in d) = 0 then
    raise exception 'v4.95 check: ban_player still has its own clean-up';
  end if;
  d := pg_get_functiondef('public.guard_case_fields()'::regprocedure);
  if position('- ''assigned_to'' - ''assigned_at'')' in d) = 0 or position('A case''''s filer, kind, positions, target and words are fixed' in d) = 0 then
    raise exception 'v4.95 check: guard_case_fields';
  end if;
  d := pg_get_functiondef('public.guard_profile_role()'::regprocedure);
  if position('if old.banned and old.id = (select auth.uid()) then' in d) = 0 then raise exception 'v4.95 check: guard_profile_role'; end if;
  d := pg_get_functiondef('public.guard_case_insert()'::regprocedure);
  if position('if new.type = ''trade_request''' || chr(10) || '     or not (public.is_commissioner()' in d) = 0 then raise exception 'v4.95 check: guard_case_insert'; end if;
  d := pg_get_functiondef('public.is_commissioner()'::regprocedure);
  if position('role = ''commissioner'' and not banned' in d) = 0 then raise exception 'v4.95 check: is_commissioner'; end if;
  if not has_function_privilege('anon', 'public.is_commissioner()', 'execute') or not has_function_privilege('authenticated', 'public.is_commissioner()', 'execute') then
    raise exception 'v4.95 check: is_commissioner lost a grant the policies need';
  end if;
end $check$;
-- <<< record

do $r2$
declare k uuid := current_setting('rh.k'); k2 uuid := current_setting('rh.k2'); s uuid := current_setting('rh.s'); a uuid := current_setting('rh.a');
  m uuid := current_setting('rh.m'); t1 uuid := current_setting('rh.t1'); b uuid := current_setting('rh.b'); s1 uuid := current_setting('rh.s1');
  c uuid := current_setting('rh.c'); got text := ''; tr uuid; n1 int; v boolean; e1 text; e2 text; e3 text; e4 text; e5 text;
begin
  begin   -- ban-grounds 0: the completed season's roster stays; the season not yet completed is still cleared
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    perform public.ban_player(m, 'rehearsal grounds');
    execute 'reset role';
    got := got || 'ban-grounds 0 the Season 1 spot kept ' || exists (select 1 from public.roster_spots where profile_id = m and season_id = s1)
               || ', the Season 1 stint still open ' || exists (select 1 from public.roster_tenures where profile_id = m and season_id = s1 and left_at is null)
               || ', club notices ' || (select count(*) from public.club_notices where team_id = t1 and created_at = now())
               || ', the Season 2 sign-up withdrawn ' || (not exists (select 1 from public.season_registrations where profile_id = m and season_id = public.current_season_id()))
               || ' and archived ' || exists (select 1 from public.season_registration_removals where profile_id = m and reason = 'banned' and removed_at = now())
               || ', banned ' || (select banned from public.profiles where id = m);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || 'ban-grounds 0 ERR ' || sqlerrm; end if; end;

  begin   -- critic 0 and live-state 0: a staffer works the case and rewrites none of it; a commissioner still corrects it
    perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin update public.action_requests set profile_id = m where id = c; e1 := 'went in'; exception when others then get stacked diagnostics e1 = returned_sqlstate; end;
    begin update public.action_requests set requested_position = 'G' where id = c; e2 := 'went in'; exception when others then get stacked diagnostics e2 = returned_sqlstate; end;
    begin update public.action_requests set target_profile_id = m where id = c; e3 := 'went in'; exception when others then get stacked diagnostics e3 = returned_sqlstate; end;
    begin update public.action_requests set type = 'trade_request' where id = c; e4 := 'went in'; exception when others then get stacked diagnostics e4 = returned_sqlstate; end;
    begin update public.action_requests set subject = 'Rewritten' where id = c; e5 := 'went in'; exception when others then get stacked diagnostics e5 = returned_sqlstate; end;
    update public.action_requests set status = 'reviewing', updated_at = now() where id = c; get diagnostics n1 = row_count;
    perform public.assign_case(c, s);
    execute 'reset role';
    got := got || '; critic 0 a staffer changing the filer ' || e1 || ', the position ' || e2 || ', the target ' || e3 || ', the kind ' || e4 || ', the words ' || e5
               || '; marks it reviewing ' || n1 || ', takes it ' || ((select assigned_to from public.action_requests where id = c) = s);
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    update public.action_requests set type = 'position_change' where id = c; get diagnostics n1 = row_count;
    execute 'reset role';
    got := got || '; the commissioner corrects the kind ' || n1;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; critic 0 ERR ' || sqlerrm; end if; end;

  begin   -- ban-grounds 2: a banned member edits nothing of their own; a commissioner and an unbanned member still do
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin update public.profiles set ea_id = 'rehearsal-ea-b' where id = b; e1 := 'went in'; exception when others then get stacked diagnostics e1 = returned_sqlstate; end;
    begin update public.profiles set gamertag = 'rehearsal-tag-b' where id = b; e2 := 'went in'; exception when others then get stacked diagnostics e2 = returned_sqlstate; end;
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
    update public.profiles set ea_id = 'rehearsal-ea-k' where id = b; get diagnostics n1 = row_count;
    got := got || '; ban-grounds 2 a banned member changing their EA ID ' || e1 || ', their gamertag ' || e2 || '; a commissioner edits it ' || n1;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    update public.profiles set ea_id = 'rehearsal-ea-a' where id = a; get diagnostics n1 = row_count;
    execute 'reset role';
    got := got || ', a member who is not banned edits their own ' || n1;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; ban-grounds 2 ERR ' || sqlerrm; end if; end;

  begin   -- ban-grounds 3: a banned commissioner holds no commissioner power; another commissioner lifts the ban
    perform set_config('app.role_grant', 'on', true);
    update public.profiles set banned = true, ban_reason = 'rehearsal', banned_at = now() where id = k2;
    perform set_config('app.role_grant', '', true);
    perform set_config('request.jwt.claims', json_build_object('sub', k2, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    v := public.is_commissioner();
    begin perform public.unban_player(k2); e1 := 'went in'; exception when others then e1 := 'refused'; end;
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
    got := got || '; ban-grounds 3 a banned commissioner passes is_commissioner ' || v || ', lifting their own ban ' || e1
               || '; another commissioner passes ' || public.is_commissioner();
    perform public.unban_player(k2);
    execute 'reset role';
    got := got || ' and lifts it ' || (not (select banned from public.profiles where id = k2));
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; ban-grounds 3 ERR ' || sqlerrm; end if; end;

  begin   -- F2: a trade request is the current season's; a member's case is filed under the current season; office staff keep theirs
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin insert into public.action_requests (profile_id, type, route, team_id, season_id, subject, details)
            values (m, 'trade_request', 'manager', t1, s1, 'Trade request', 'rehearsal'); e1 := 'went in';
    exception when others then get stacked diagnostics e1 = returned_sqlstate; end;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    insert into public.action_requests (profile_id, type, route, season_id, subject, details) values (a, 'complaint', 'commissioner', s1, 'Rehearsal', 'rehearsal') returning id into tr;
    got := got || '; F2 a trade request naming Season 1 ' || e1 || '; a member''s complaint naming Season 1 is filed under the current season '
               || ((select season_id from public.action_requests where id = tr) = public.current_season_id());
    perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
    insert into public.action_requests (profile_id, type, route, season_id, subject, details) values (s, 'complaint', 'commissioner', s1, 'Rehearsal', 'rehearsal') returning id into tr;
    execute 'reset role';
    got := got || ', a staffer''s keeps Season 1 ' || ((select season_id from public.action_requests where id = tr) = s1);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; F2 ERR ' || sqlerrm; end if; end;

  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if got <> 'ban-grounds 0 the Season 1 spot kept true, the Season 1 stint still open true, club notices 0, the Season 2 sign-up withdrawn true and archived true, banned true'
      || '; critic 0 a staffer changing the filer 42501, the position 42501, the target 42501, the kind 42501, the words 42501; marks it reviewing 1, takes it true; the commissioner corrects the kind 1'
      || '; ban-grounds 2 a banned member changing their EA ID 42501, their gamertag 42501; a commissioner edits it 1, a member who is not banned edits their own 1'
      || '; ban-grounds 3 a banned commissioner passes is_commissioner false, lifting their own ban refused; another commissioner passes true and lifts it true'
      || '; F2 a trade request naming Season 1 42501; a member''s complaint naming Season 1 is filed under the current season true, a staffer''s keeps Season 1 true' then
    raise exception 'R2: not as expected: %', got;
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 ' || got, true);
end $r2$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
