-- Rehearsal for sql/2026-12-12-private-console-name-v548.sql. The main session runs it on production as ONE execute_sql
-- call: one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol
-- step 2). Agents never run it. Every probe reads but three writes, all rolled back: a member sets their own console name
-- to the value it already holds (sent as a literal, as the site sends it), and to prove the manager's branch reads the ban,
-- G gets a management ban (then lifted) and then a ban, with app.quiet_expulsion on so the expulsion trigger queues no
-- post (it logs the skip, rolled back too) and app.role_grant on so guard_profile_role keeps the change. Nine EA ID change
-- requests are tried and every one is refused by a trigger or the RLS check, so none is written and nothing is notified.
-- Results are booleans and SQLSTATEs only: no console name is printed.
--
-- The record's text from "-- >>> part 1" on (both parts, in order) is carried below byte for byte between the markers
-- (tools/private-console-name-v548.test.cjs pins it).
--
-- M a member (no staff role, no club seat) with a console name; O another member with a console name, rostered this
-- season; G a manager (Owner, GM or AGM) of O's club who is not staff, banned or barred from management; S a staffer (not
-- a commissioner); K a commissioner; X a manager of another club this season (not staff, banned or barred).
--   R0 before: M reads O's console name through the column, and a change request naming O tells M, and a signed-out
--      caller (anon), whether a guess at it is right (22023) or wrong (42501).
--   R1 the record runs.
--   R2 after: M is refused the column and a star read, still reads the other named columns, the league read and their own
--      row's update; console_name answers M their own, refuses M on O, answers G, S and K on O, refuses G under a
--      management ban and G banned, X, and a session with no user; anon is refused the door and still reads the public
--      columns; a change request naming O is refused the same (42501) whether the guess is right or wrong, M's and a
--      signed-out caller's alike, and O's own request asking for what O already has is still refused as a no-change (22023).

-- REHEARSAL (2026-12-13 ~10:45 AM ET, side session, one execute_sql transaction, rolled back; the seventh run, on the
-- v5.48 text after the Season 2 draft (built as v5.38, the change moved to v5.39, v5.40 and v5.48 as other releases
-- took those numbers, labels only); the sixth, 2026-12-12 ~3:40 PM ET, after the move to v5.39; the fifth, ~2:25 PM ET,
-- after the second review reworded the
-- door's refusal and keyed part 2's self-check on the guard's refusal line; the fourth, ~1:33 PM ET, after the review
-- showed a signed-out caller reaches the change-request side door too; the third, ~1:29 PM ET, after the review found
-- that door and asked for another club's manager; the second, ~12:51 PM ET, after the review found the manager's branch
-- read no ban; the first, ~12:10 PM ET; each passed the probes it then had): raised
-- "REHEARSAL OK (rolled back): R0 before: a member reads another member's console name true; a guess at it in a change
-- request: right 22023, wrong 42501; signed out: right 22023, wrong 42501; R1 record ran; R2 member column refused 42501,
-- star read refused 42501, named columns read true, own row updates 1, league read true; console_name: own true, another
-- member refused 42501, the club's management true, another club's management refused 42501, staff true, the commissioner
-- true, management barred refused 42501, banned manager refused 42501, no user refused 42501; anon reads the public
-- columns true, anon refused 42501; a guess at another member's console name in a change request: right 42501, wrong
-- 42501; signed out: right 42501, wrong 42501; their own, unchanged, 22023". Afterwards production still had
-- authenticated's SELECT on platform_gamertag, no console_name, guard_ea_id_change as it was, no rehearsal management ban,
-- no change request and no rehearsal audit row: nothing stuck. tools/sql/grant-audit.sql, with check 11d new here and
-- widened by the second and third reviews, returned three rows on production the same afternoon (~2:55 PM ET), each
-- cleared by a part: 4b console_name (part 1), and 11c authenticated's read and 11d trigger function guard_ea_id_change
-- (part 2).

begin;

do $setup$
declare m uuid; o uuid; g uuid; s uuid; k uuid; xo uuid;
begin
  select rs.profile_id, x.id into o, g
    from public.roster_spots rs join public.profiles p on p.id = rs.profile_id join public.teams t on t.id = rs.team_id
    cross join lateral (values (t.owner_profile_id), (t.gm_profile_id), (t.agm_profile_id)) v(pid) join public.profiles x on x.id = v.pid
   where rs.season_id = public.current_season_id() and coalesce(p.platform_gamertag, '') <> '' and not p.banned
     and x.id <> rs.profile_id and not x.banned and x.role not in ('staff', 'commissioner') and not public.is_management_banned(x.id)
   order by rs.profile_id, x.id limit 1;
  select p.id into m from public.profiles p where p.role = 'member' and not p.banned and p.id <> o and coalesce(p.platform_gamertag, '') <> ''
     and not exists (select 1 from public.teams t where p.id in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id)) order by p.id limit 1;
  select p.id into s from public.profiles p where p.role = 'staff' and not p.banned and not public.is_staff_suspended(p.id) order by p.id limit 1;
  select p.id into k from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1;
  select x.id into xo
    from public.teams t join public.team_seasons ts on ts.team_id = t.id and ts.season_id = public.current_season_id()
    cross join lateral (values (t.owner_profile_id), (t.gm_profile_id), (t.agm_profile_id)) v(pid) join public.profiles x on x.id = v.pid
   where not x.banned and x.role not in ('staff', 'commissioner') and not public.is_management_banned(x.id) and x.id not in (o, g)
     and not exists (select 1 from public.roster_spots rs join public.teams t2 on t2.id = rs.team_id
                      where rs.profile_id = o and rs.season_id = public.current_season_id() and x.id in (t2.owner_profile_id, t2.gm_profile_id, t2.agm_profile_id))
   order by x.id limit 1;
  if m is null or o is null or g is null or s is null or k is null or xo is null then raise exception 'setup: M, O, G, S, K or X not found'; end if;
  perform set_config('rh.m', m::text, true); perform set_config('rh.o', o::text, true); perform set_config('rh.g', g::text, true);
  perform set_config('rh.s', s::text, true); perform set_config('rh.k', k::text, true);
  perform set_config('rh.x', xo::text, true);
  perform set_config('rh.mtag', (select p.platform_gamertag from public.profiles p where p.id = m), true);
  perform set_config('rh.otag', (select p.platform_gamertag from public.profiles p where p.id = o), true);
end $setup$;

do $r0$
declare m uuid := current_setting('rh.m'); o uuid := current_setting('rh.o'); t text; rg text := 'filed'; wg text := 'filed';
  ra text := 'filed'; wa text := 'filed';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
  select platform_gamertag into t from public.profiles where id = o;
  begin insert into public.action_requests (type, profile_id, requested_platform_gamertag) values ('ea_id_change', o, current_setting('rh.otag'));
  exception when others then get stacked diagnostics rg = returned_sqlstate; end;
  begin insert into public.action_requests (type, profile_id, requested_platform_gamertag) values ('ea_id_change', o, 'v5.48 rehearsal, a wrong guess');
  exception when others then get stacked diagnostics wg = returned_sqlstate; end;
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); execute 'set local role anon';
  begin insert into public.action_requests (type, profile_id, requested_platform_gamertag) values ('ea_id_change', o, current_setting('rh.otag'));
  exception when others then get stacked diagnostics ra = returned_sqlstate; end;
  begin insert into public.action_requests (type, profile_id, requested_platform_gamertag) values ('ea_id_change', o, 'v5.48 rehearsal, a wrong guess');
  exception when others then get stacked diagnostics wa = returned_sqlstate; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if coalesce(t, '') = '' then raise exception 'R0: not as found: a member could not read another member''s console name'; end if;
  if rg <> '22023' or wg <> '42501' or ra <> '22023' or wa <> '42501' then
    raise exception 'R0: not as found: a guess at another member''s console name in a change request answered right %, wrong %; signed out right %, wrong %', rg, wg, ra, wa;
  end if;
  perform set_config('rh.log', 'R0 before: a member reads another member''s console name true; a guess at it in a change request: right 22023, wrong 42501; signed out: right 22023, wrong 42501', true);
end $r0$;

-- >>> record
-- >>> part 1: the door (migration v548_console_name_door)
/* v5.48: a console name, to the member, league staff and commissioners, and their club's management (Rule 1.1) */
create or replace function public.console_name(p_profile uuid) returns text
  language plpgsql stable security definer set search_path to '' as $fn$
declare v_me uuid := auth.uid(); v text;
begin
  if p_profile is null then raise exception 'Name the member whose console name to read.' using errcode = '22004'; end if;
  if v_me is null or not (p_profile = v_me or public.is_staff() or public.is_commissioner()
          or (exists (select 1 from public.roster_spots rs
                       where rs.profile_id = p_profile and rs.season_id = public.current_season_id() and public.is_gm_of(rs.team_id))
              and not public.is_banned(v_me) and not public.is_management_banned(v_me))) then
    raise exception 'A console name is read here only by the member, their club''s management and league staff; while a player is in the draft pool, the draft room shows it to every club''s management (Rule 1.1).' using errcode = '42501';
  end if;
  select p.platform_gamertag into v from public.profiles p where p.id = p_profile;
  return v;
end $fn$;
revoke all on function public.console_name(uuid) from public, anon, authenticated;
grant execute on function public.console_name(uuid) to authenticated;

do $door$
begin
  if has_function_privilege('anon', 'public.console_name(uuid)', 'EXECUTE') or not has_function_privilege('authenticated', 'public.console_name(uuid)', 'EXECUTE') then
    raise exception 'v5.48 check: console_name grants';
  end if;
end
$door$;
-- <<< part 1
-- >>> part 2: the revoke (migration v548_private_console_name)
revoke select (platform_gamertag) on public.profiles from authenticated;

/* v5.48: the change-request side door. One anchored patch, asserted to match exactly once; CREATE OR REPLACE keeps grants */
do $patch$
declare v_def text := pg_get_functiondef('public.guard_ea_id_change()'::regprocedure); n int;
        a text := $a$  if new.type is distinct from 'ea_id_change' then return new; end if;
  select * into pr from public.profiles p where p.id = new.profile_id;$a$;
        b text := $b$  if new.type is distinct from 'ea_id_change' then return new; end if;
  /* v5.48 (Rule 1.1): BEFORE ROW triggers run before the RLS check, so comparing what a request for ANOTHER member asks
     for with their profile told any caller, a signed-out one with the public key included, whether a guess at their
     console name was right (22023, else 42501). A request for anyone but the caller is refused first, the same whatever
     it asks for; staff, commissioners and the trusted writer pass as before */
  if new.profile_id is distinct from auth.uid() and not (public.trusted_writer() or public.is_staff() or public.is_commissioner()) then
    raise exception 'A change request is filed by the member it is for (Rule 1.1).' using errcode = '42501';
  end if;
  select * into pr from public.profiles p where p.id = new.profile_id;$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.48: guard_ea_id_change anchor found % times', n; end if;
  execute replace(v_def, a, b);
end $patch$;

do $check$
begin
  if has_column_privilege('authenticated', 'public.profiles', 'platform_gamertag', 'SELECT') or has_column_privilege('anon', 'public.profiles', 'platform_gamertag', 'SELECT') then
    raise exception 'v5.48 check: an API role can still read profiles.platform_gamertag';
  end if;
  if not has_column_privilege('authenticated', 'public.profiles', 'platform_gamertag', 'UPDATE') then
    raise exception 'v5.48 check: authenticated lost UPDATE on platform_gamertag (members correct their own on You)';
  end if;
  if exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles'
              and c.column_name not in ('ban_reason', 'banned_by', 'platform_gamertag') and not has_column_privilege('authenticated', 'public.profiles', c.column_name, 'SELECT')) then
    raise exception 'v5.48 check: authenticated lost a profiles column it read before';
  end if;
  if has_function_privilege('anon', 'public.console_name(uuid)', 'EXECUTE') or not has_function_privilege('authenticated', 'public.console_name(uuid)', 'EXECUTE') then
    raise exception 'v5.48 check: console_name grants';
  end if;
  if position('if new.profile_id is distinct from auth.uid() and not (public.trusted_writer() or public.is_staff() or public.is_commissioner()) then' in pg_get_functiondef('public.guard_ea_id_change()'::regprocedure)) = 0 then
    raise exception 'v5.48 check: guard_ea_id_change still compares a request for another member';
  end if;
end
$check$;
-- <<< part 2
-- <<< record

do $r2$
declare m uuid := current_setting('rh.m'); o uuid := current_setting('rh.o'); g uuid := current_setting('rh.g');
  s uuid := current_setting('rh.s'); k uuid := current_setting('rh.k'); x uuid := current_setting('rh.x'); got text := ''; e text; n int; t text; j jsonb; mb uuid;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
  begin select platform_gamertag into t from public.profiles where id = o; got := got || 'member read the column';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || 'member column refused ' || e; end;
  begin perform * from public.profiles limit 1; got := got || ', star read';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', star read refused ' || e; end;
  select count(*) into n from (select id, gamertag, ea_id, platform, preferred_server, jersey_number, discord_id, discord_username from public.profiles) x;
  got := got || ', named columns read ' || (n > 0);
  update public.profiles set platform_gamertag = current_setting('rh.mtag') where id = m;   -- a literal, as the client sends: reading the column in SET needs SELECT
  get diagnostics n = row_count;
  got := got || ', own row updates ' || n;
  j := public.s2_league(null, array['people'], null);
  got := got || ', league read ' || (jsonb_array_length(j -> 'people') > 0);
  got := got || '; console_name: own ' || (coalesce(public.console_name(m), '') <> '');
  begin t := public.console_name(o); got := got || ', another member answered';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', another member refused ' || e; end;
  perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true);
  got := got || ', the club''s management ' || (coalesce(public.console_name(o), '') <> '');
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  begin t := public.console_name(o); got := got || ', another club''s management answered';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', another club''s management refused ' || e; end;
  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  got := got || ', staff ' || (coalesce(public.console_name(o), '') <> '');
  perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
  got := got || ', the commissioner ' || (coalesce(public.console_name(o), '') <> '');
  execute 'reset role';
  insert into public.management_bans (profile_id, reason) values (g, 'v5.48 rehearsal, rolled back') returning id into mb;
  perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
  begin t := public.console_name(o); got := got || ', management barred answered';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', management barred refused ' || e; end;
  execute 'reset role';
  update public.management_bans set lifted_at = now() where id = mb;
  perform set_config('app.quiet_expulsion', 'on', true); perform set_config('app.role_grant', 'on', true);
  update public.profiles set banned = true where id = g;
  if not public.is_banned(g) then raise exception 'R2: the rehearsal ban on G did not hold'; end if;
  perform set_config('app.role_grant', '', true);   -- off again (it makes trusted_writer() true), so the probes below run as a member's would
  perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
  begin t := public.console_name(o); got := got || ', banned manager answered';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', banned manager refused ' || e; end;
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated')::text, true);
  begin t := public.console_name(o); got := got || ', no user answered';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', no user refused ' || e; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  execute 'set local role anon';
  select count(*) into n from (select id, gamertag, display_name, avatar_url, role, banned, ea_id, platform from public.profiles) x;
  got := got || '; anon reads the public columns ' || (n > 0);
  begin t := public.console_name(o); got := got || ', anon answered';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', anon refused ' || e; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
  begin insert into public.action_requests (type, profile_id, requested_platform_gamertag) values ('ea_id_change', o, current_setting('rh.otag'));
    got := got || '; a guess at another member''s console name in a change request: right filed';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || '; a guess at another member''s console name in a change request: right ' || e; end;
  begin insert into public.action_requests (type, profile_id, requested_platform_gamertag) values ('ea_id_change', o, 'v5.48 rehearsal, a wrong guess');
    got := got || ', wrong filed';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', wrong ' || e; end;
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); execute 'set local role anon';
  begin insert into public.action_requests (type, profile_id, requested_platform_gamertag) values ('ea_id_change', o, current_setting('rh.otag'));
    got := got || '; signed out: right filed';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || '; signed out: right ' || e; end;
  begin insert into public.action_requests (type, profile_id, requested_platform_gamertag) values ('ea_id_change', o, 'v5.48 rehearsal, a wrong guess');
    got := got || ', wrong filed';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', wrong ' || e; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
  begin insert into public.action_requests (type, profile_id, requested_platform_gamertag) values ('ea_id_change', o, current_setting('rh.otag'));
    got := got || '; their own, unchanged, filed';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || '; their own, unchanged, ' || e; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if got <> 'member column refused 42501, star read refused 42501, named columns read true, own row updates 1, league read true'
      || '; console_name: own true, another member refused 42501, the club''s management true, another club''s management refused 42501, staff true, the commissioner true'
      || ', management barred refused 42501, banned manager refused 42501, no user refused 42501'
      || '; anon reads the public columns true, anon refused 42501'
      || '; a guess at another member''s console name in a change request: right 42501, wrong 42501; signed out: right 42501, wrong 42501; their own, unchanged, 22023' then
    raise exception 'R2: not as expected: %', got;
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 ' || got, true);
end $r2$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
