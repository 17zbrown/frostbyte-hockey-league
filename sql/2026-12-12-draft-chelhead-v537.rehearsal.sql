-- v5.37 rehearsal: run on production 2026-12-12 inside one transaction (the function body first), ended by an UNCAUGHT
-- raise, so nothing was kept (afterwards: the function absent). Probes ran as the role the site uses (authenticated,
-- request.jwt.claims). Result:
--   personas com=true stf=true mgr=true mem=true | signed-out:refused(42501) member:refused(42501: Console names are for
--   club management and league staff (Rule 1.1).) | season99:refused(P0002) | seat rows=115 distinct=115 staff rows=115
--   commissioner rows=115 outside-pool=0 pool-missing=0 rostered=0 suspended-kept=0 | mgmt-banned:refused(42501) |
--   club-not-in-season:refused(42501) | (ban held=true) banned:refused(42501) | anon=false public=false authenticated=true
-- A first run stopped inside probe 6 (then the ban probe): lifting the rehearsal ban hit guard_profile_role, which refuses
-- any change to a banned profile ("Your access to the league has been revoked ..."). That error rolled the run back whole
-- (checked: the function absent, no rehearsal management ban, the eight Season 2 clubs, every Season 2 seat unbanned), and
-- the ban probe now runs last and is never lifted. The passing run was made twice with the same result: first numbered
-- v5.36, then, after another session shipped its own v5.36, as v5.37 (the text below). Checked after each: the function
-- absent, no rehearsal management ban, the eight Season 2 clubs, nothing kept.

create or replace function public.draft_pool_console_names(p_season integer)
returns table (profile_id uuid, console_name text)
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_me uuid := auth.uid();
  v_season uuid;
begin
  select s.id into v_season from public.seasons s where s.number = p_season;
  if v_season is null then
    raise exception 'No Season %.', p_season using errcode = 'P0002';
  end if;
  /* v5.37 (commissioner, 2026-12-12: "Yes, build it"): a commissioner, staff, or a seat of a club of this season that is
     neither banned nor barred from management */
  if v_me is null or not (
       public.is_commissioner() or public.is_staff()
       or (exists (select 1 from public.team_seasons ts join public.teams t on t.id = ts.team_id
                    where ts.season_id = v_season
                      and v_me in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id))
           and not public.is_banned(v_me) and not public.is_management_banned(v_me))) then
    raise exception 'Console names are for club management and league staff (Rule 1.1).' using errcode = '42501';
  end if;
  return query
    select sr.profile_id, btrim(sr.platform_gamertag)
      from public.season_registrations sr
     where sr.season_id = v_season and sr.status <> 'declined'
       and btrim(coalesce(sr.platform_gamertag, '')) <> ''
       and not exists (select 1 from public.roster_tenures rt where rt.season_id = v_season and rt.profile_id = sr.profile_id)
       and public.is_draft_eligible(sr.profile_id, v_season)
       and not public.is_banned(sr.profile_id);
end
$fn$;

revoke all on function public.draft_pool_console_names(integer) from public, anon, authenticated;
grant execute on function public.draft_pool_console_names(integer) to authenticated;

-- self-checks
do $chk$
declare f regprocedure := 'public.draft_pool_console_names(integer)'::regprocedure;
begin
  if has_function_privilege('anon', f, 'EXECUTE') then raise exception 'v5.37: anon may execute draft_pool_console_names'; end if;
  if not has_function_privilege('authenticated', f, 'EXECUTE') then raise exception 'v5.37: authenticated lost EXECUTE'; end if;
  if not (select prosecdef from pg_proc where oid = f) then raise exception 'v5.37: not SECURITY DEFINER'; end if;
  if (select provolatile from pg_proc where oid = f) <> 's' then raise exception 'v5.37: not STABLE'; end if;
  if not exists (select 1 from pg_proc where oid = f and proconfig @> array['search_path=""']) then
    raise exception 'v5.37: search_path is not empty';
  end if;
end
$chk$;

do $reh$
declare
  v_season uuid := (select s.id from public.seasons s where s.number = 2);
  com uuid := (select p.id from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1);
  stf uuid := (select p.id from public.profiles p where p.role = 'staff' and not p.banned and not public.is_staff_suspended(p.id) order by p.id limit 1);
  mgr uuid; mgr_team uuid; mem uuid; bid uuid; ts_row public.team_seasons;
  rows_mgr jsonb; n int; n2 int; n_stf int; n_com int;
  out text := '';
begin
  select x.pid, x.tid into mgr, mgr_team from (
      select t.owner_profile_id as pid, t.id as tid from public.team_seasons ts join public.teams t on t.id = ts.team_id where ts.season_id = v_season
      union all select t.gm_profile_id, t.id from public.team_seasons ts join public.teams t on t.id = ts.team_id where ts.season_id = v_season
      union all select t.agm_profile_id, t.id from public.team_seasons ts join public.teams t on t.id = ts.team_id where ts.season_id = v_season) x
    join public.profiles p on p.id = x.pid
   where p.role = 'member' and not p.banned and not public.is_management_banned(p.id)
   order by x.pid limit 1;
  select p.id into mem from public.profiles p where p.role = 'member' and not p.banned
     and not exists (select 1 from public.teams t where p.id in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id))
   order by p.id limit 1;
  out := ' personas com=' || (com is not null) || ' stf=' || (stf is not null) || ' mgr=' || (mgr is not null) || ' mem=' || (mem is not null);
  if com is null or stf is null or mgr is null or mem is null then raise exception 'REHEARSAL v5.37: a persona is missing:%', out; end if;

  execute 'set local role authenticated';
  -- 1. signed out: no sub in the claims
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated')::text, true);
  begin perform * from public.draft_pool_console_names(2); out := out || ' | signed-out:ALLOWED!';
  exception when others then out := out || ' | signed-out:refused(' || sqlstate || ')'; end;
  -- 2. a member with no seat and no staff role
  perform set_config('request.jwt.claims', json_build_object('sub', mem, 'role', 'authenticated')::text, true);
  begin perform * from public.draft_pool_console_names(2); out := out || ' member:ALLOWED!';
  exception when others then out := out || ' member:refused(' || sqlstate || ': ' || sqlerrm || ')'; end;
  -- 3. a seat of a Season 2 club, staff, the commissioner
  perform set_config('request.jwt.claims', json_build_object('sub', mgr, 'role', 'authenticated')::text, true);
  select coalesce(jsonb_agg(jsonb_build_object('p', r.profile_id, 'c', r.console_name)), '[]'::jsonb) into rows_mgr from public.draft_pool_console_names(2) r;
  perform set_config('request.jwt.claims', json_build_object('sub', stf, 'role', 'authenticated')::text, true);
  select count(*) into n_stf from public.draft_pool_console_names(2);
  perform set_config('request.jwt.claims', json_build_object('sub', com, 'role', 'authenticated')::text, true);
  select count(*) into n_com from public.draft_pool_console_names(2);
  -- 4. an unknown season number
  begin perform * from public.draft_pool_console_names(99); out := out || ' | season99:ALLOWED!';
  exception when others then out := out || ' | season99:refused(' || sqlstate || ')'; end;
  execute 'reset role';

  -- the seat's rows, judged as the definer: exactly the pool, each with a trimmed console name, nobody twice
  select count(*), count(distinct e->>'p') into n, n2 from jsonb_array_elements(rows_mgr) e;
  out := out || ' | seat rows=' || n || ' distinct=' || n2 || ' staff rows=' || n_stf || ' commissioner rows=' || n_com;
  select count(*) into n from jsonb_array_elements(rows_mgr) e
   where exists (select 1 from public.roster_tenures rt where rt.season_id = v_season and rt.profile_id = (e->>'p')::uuid)
      or not exists (select 1 from public.season_registrations sr where sr.season_id = v_season and sr.profile_id = (e->>'p')::uuid and sr.status <> 'declined')
      or not public.is_draft_eligible((e->>'p')::uuid, v_season) or public.is_banned((e->>'p')::uuid)
      or coalesce(e->>'c', '') = '' or e->>'c' <> btrim(e->>'c');
  out := out || ' outside-pool=' || n;
  select count(*) into n from public.season_registrations sr
   where sr.season_id = v_season and sr.status <> 'declined' and btrim(coalesce(sr.platform_gamertag, '')) <> ''
     and not exists (select 1 from public.roster_tenures rt where rt.season_id = v_season and rt.profile_id = sr.profile_id)
     and public.is_draft_eligible(sr.profile_id, v_season) and not public.is_banned(sr.profile_id)
     and not exists (select 1 from jsonb_array_elements(rows_mgr) e where (e->>'p')::uuid = sr.profile_id);
  out := out || ' pool-missing=' || n;
  select count(*) into n from jsonb_array_elements(rows_mgr) e where exists (select 1 from public.roster_tenures rt where rt.season_id = v_season and rt.profile_id = (e->>'p')::uuid);
  select count(*) into n2 from jsonb_array_elements(rows_mgr) e where public.is_suspended((e->>'p')::uuid);
  out := out || ' rostered=' || n || ' suspended-kept=' || n2;

  -- 5. the same seat barred from management (a management ban): refused
  insert into public.management_bans (profile_id, reason) values (mgr, 'v5.37 rehearsal (rolled back)') returning id into bid;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', mgr, 'role', 'authenticated')::text, true);
  begin perform * from public.draft_pool_console_names(2); out := out || ' | mgmt-banned:ALLOWED!';
  exception when others then out := out || ' | mgmt-banned:refused(' || sqlstate || ')'; end;
  execute 'reset role';
  delete from public.management_bans where id = bid;
  -- 6. the seat's club is not in the season: refused (the row goes back afterwards, for the ban probe)
  select * into ts_row from public.team_seasons where season_id = v_season and team_id = mgr_team;
  delete from public.team_seasons where season_id = v_season and team_id = mgr_team;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', mgr, 'role', 'authenticated')::text, true);
  begin perform * from public.draft_pool_console_names(2); out := out || ' | club-not-in-season:ALLOWED!';
  exception when others then out := out || ' | club-not-in-season:refused(' || sqlstate || ')'; end;
  execute 'reset role';
  insert into public.team_seasons select (ts_row).*;
  -- 7. the same seat banned: refused. Last, because guard_profile_role refuses any change to a banned profile, so the
  --    ban is not lifted here: the final raise rolls it back with everything else
  perform set_config('app.role_grant', 'on', true);
  update public.profiles set banned = true where id = mgr;
  perform set_config('app.role_grant', '', true);
  out := out || ' | (ban held=' || public.is_banned(mgr) || ')';
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', mgr, 'role', 'authenticated')::text, true);
  begin perform * from public.draft_pool_console_names(2); out := out || ' banned:ALLOWED!';
  exception when others then out := out || ' banned:refused(' || sqlstate || ')'; end;
  execute 'reset role';

  -- 8. grants
  out := out || ' | anon=' || has_function_privilege('anon', 'public.draft_pool_console_names(integer)', 'EXECUTE')
             || ' public=' || has_function_privilege('public', 'public.draft_pool_console_names(integer)', 'EXECUTE')
             || ' authenticated=' || has_function_privilege('authenticated', 'public.draft_pool_console_names(integer)', 'EXECUTE');
  raise exception 'REHEARSAL v5.37 (rolled back):%', out;
end
$reh$;
