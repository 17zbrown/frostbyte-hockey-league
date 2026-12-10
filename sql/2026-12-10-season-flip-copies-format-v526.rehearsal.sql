-- Rehearsal for sql/2026-12-10-season-flip-copies-format-v526.sql. The main session runs it on production as ONE transaction
-- that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2). Agents never run
-- it. Its probe moves Season 2's dates and runs one flip tick, which may write notices and queue posts through pg_net;
-- pg_net is transactional, so nothing leaves.
--
-- The record's text from "do $patch$" on is carried below byte for byte between the markers
-- (tools/season-flip-copies-format-v526.test.cjs pins it).
--
--   R0 before: the flip's insert does not name draft_rounds, playoff_min_gp or playoff_field.
--   R1 the record runs (its patch and its self-checks).
--   R2 one tick: with Season 2's start and playoffs moved into the past (no trade deadline week), the flip turns Season 2
--      active, closes its sign-ups and inserts Season 3 with sign-ups open, carrying Season 2's draft rounds, playoff floor
--      and playoff field, and every club of Season 2 (team_seasons).
--   R3 the site season stays Season 2 (active), and Season 3's dates are still its own (NULL).
--
-- REHEARSAL result: see the record's header.

begin;

do $r0$
declare d text := pg_get_functiondef('public.flip_season_status()'::regprocedure);
begin
  if position('draft_rounds' in d) > 0 then raise exception 'R0: the flip already names draft_rounds'; end if;
  perform set_config('rh.log', 'R0 before: the insert names none of the three', true);
end $r0$;

-- ===== the record, byte for byte =====
do $patch$
declare
  a text := $a$          owner_salary, gm_salary, agm_salary, skip_holidays)
        values (v_next, 'Season ' || v_next, 'upcoming', true, v_s.format,
          v_s.roster_max, v_s.salary_cap, v_s.weeks, v_s.nights_per_week, v_s.night_slots,
          v_s.div_games, v_s.nondiv_games, v_s.trade_deadline_week,
          v_s.owner_salary, v_s.gm_salary, v_s.agm_salary, v_s.skip_holidays);$a$;
  b text := $b$          owner_salary, gm_salary, agm_salary, skip_holidays,
          draft_rounds, playoff_min_gp, playoff_field)
        values (v_next, 'Season ' || v_next, 'upcoming', true, v_s.format,
          v_s.roster_max, v_s.salary_cap, v_s.weeks, v_s.nights_per_week, v_s.night_slots,
          v_s.div_games, v_s.nondiv_games, v_s.trade_deadline_week,
          v_s.owner_salary, v_s.gm_salary, v_s.agm_salary, v_s.skip_holidays,
          /* v5.26 (commissioner, 2026-12-10: "Yes, fix the flip"): the draft rounds, the playoff games-played floor and the
             playoff format carry forward as well. Inserted NULL (no column default), the next season had no rounds and no
             floor, and a NULL playoff_field reads as the two-division format. Each stays editable in Season setup */
          v_s.draft_rounds, v_s.playoff_min_gp, v_s.playoff_field);$b$;
  v_old text := pg_get_functiondef('public.flip_season_status()'::regprocedure); v_new text; n int;
begin
  n := (length(v_old) - length(replace(v_old, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.26: the flip_season_status insert anchor matched % times', n; end if;
  execute replace(v_old, a, b);
  v_new := pg_get_functiondef('public.flip_season_status()'::regprocedure);
  if replace(v_new, b, a) <> v_old then raise exception 'v5.26: flip_season_status changed by more than the insert'; end if;
end
$patch$;

do $check$
declare d text := pg_get_functiondef('public.flip_season_status()'::regprocedure);
begin
  if position('draft_rounds, playoff_min_gp, playoff_field)' in d) = 0 or position('v_s.draft_rounds, v_s.playoff_min_gp, v_s.playoff_field);' in d) = 0 then
    raise exception 'v5.26 check: the flip does not copy the draft rounds, the floor and the playoff format';
  end if;
  if position('perform public._latch_movement_deadlines();' in d) = 0 or position('update public.seasons set status = ''active''' in d) = 0
     or position('update public.seasons set registration_open = false where id = v_s.id;' in d) = 0 then
    raise exception 'v5.26 check: the flip lost its transitions';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.flip_season_status()'::regprocedure) is not true then
    raise exception 'v5.26 check: flip_season_status is no longer SECURITY DEFINER';
  end if;
  if not exists (select 1 from cron.job where jobname = 'season-status-flip' and active) then
    raise exception 'v5.26 check: the season-status-flip job is not scheduled';
  end if;
end
$check$;
-- ===== end of the record =====

do $r2$
declare v_n int; s2 record; s3 record; c2 int; c3 int;
begin
  perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran', true);
  update public.seasons set starts_at = now() - interval '1 minute', trade_deadline_week = null,
         playoffs_start_at = now() - interval '1 minute' where number = 2;
  v_n := public.flip_season_status();
  select * into s2 from public.seasons where number = 2;
  select * into s3 from public.seasons where number = 3;
  if s2.status <> 'active' or s2.registration_open or s3.id is null or s3.status <> 'upcoming' or not s3.registration_open then
    raise exception 'R2: flip returned %, S2 % open %, S3 % open %', v_n, s2.status, s2.registration_open, s3.status, s3.registration_open;
  end if;
  if s3.draft_rounds is null or s3.playoff_min_gp is null or s3.playoff_field is null
     or s3.draft_rounds <> s2.draft_rounds or s3.playoff_min_gp <> s2.playoff_min_gp or s3.playoff_field <> s2.playoff_field then
    raise exception 'R2: Season 3 rounds % floor % field %, Season 2 % % %', s3.draft_rounds, s3.playoff_min_gp, s3.playoff_field,
      s2.draft_rounds, s2.playoff_min_gp, s2.playoff_field;
  end if;
  select count(*) into c2 from public.team_seasons where season_id = s2.id;
  select count(*) into c3 from public.team_seasons where season_id = s3.id;
  if c3 <> c2 then raise exception 'R2: Season 2 has % clubs, Season 3 %', c2, c3; end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R2 one tick: Season 2 active, its sign-ups closed, Season 3 inserted upcoming with sign-ups open, rounds '
    || s3.draft_rounds || ', floor ' || s3.playoff_min_gp || ', field ' || s3.playoff_field || ' (Season 2''s), ' || c3 || ' of ' || c2 || ' clubs', true);
  if public.site_season_number() <> 2 or s3.draft_at is not null or s3.starts_at is not null or s3.registration_deadline is not null or s3.owner_app_deadline is not null then
    raise exception 'R3: site season %, Season 3 dates % % % %', public.site_season_number(), s3.draft_at, s3.starts_at, s3.registration_deadline, s3.owner_app_deadline;
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R3 site season 2, Season 3 dates still NULL', true);
end $r2$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
