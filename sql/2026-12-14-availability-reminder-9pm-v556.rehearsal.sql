-- v5.56 rehearsal probe: run in ONE execute_sql call right after the body of
-- sql/2026-12-14-availability-reminder-9pm-v556.sql (its own do $chk$ block runs first). It ends in an UNCAUGHT raise, so
-- the call fails with 'REHEARSAL OK: ...' and everything, the two functions included, rolls back. No handler anywhere.
--   T1  Season 2 week 1's reminder is Tuesday 2026-12-15 at 9:00 PM Eastern (02:00 UTC on the 16th)
--   T2  every regular week of the current season, as Eastern wall time (the self-check already asserted 9:00 PM, the day before)
--   T3  week 1: everyone with no answer is listed with every game open; how many are partial
--   T4  an independent count (a game is answered when any night's per-game map holds yes or no for it) names exactly
--       the same players, so the night-key reading agrees with the data the site wrote
do $probe$
declare v_s uuid := public.current_season_id(); v_w1 timestamptz; v_weeks text;
        v_rows int; v_partial int; v_none int; v_missing int; v_alt int; v_diff int;
begin
  v_w1 := public.availability_reminder_at(public.week_availability_deadline(v_s, 'w1'));
  if v_w1 is distinct from '2026-12-16 02:00+00'::timestamptz then raise exception 'T1 FAIL: week 1 reminder at %', v_w1; end if;

  select string_agg('w' || w.week || ' ' || to_char(public.availability_reminder_at(public.week_availability_deadline(v_s, 'w' || w.week))
                    at time zone 'America/New_York', 'Dy Mon DD HH24:MI'), ', ' order by w.week)
    into v_weeks
    from (select distinct g.week from public.games g
           where g.season_id = v_s and coalesce(g.stage, 'regular') = 'regular' and not coalesce(g.voided, false)) w;

  select count(*), count(*) filter (where u.open_games < u.week_games), count(*) filter (where u.open_games = u.week_games)
    into v_rows, v_partial, v_none
    from public.availability_unanswered(v_s, 'w1') u;
  select count(*) into v_missing from public.availability_missing(v_s, 'w1');
  if v_none < v_missing then raise exception 'T3 FAIL: % listed with every game open, % with no answer at all', v_none, v_missing; end if;

  with wg as (select g.id, g.home_team_id, g.away_team_id from public.games g
               where g.season_id = v_s and g.week = 1 and coalesce(g.stage, 'regular') = 'regular' and not coalesce(g.voided, false)),
       act as (select rs.profile_id, rs.team_id from public.roster_spots rs
                where rs.season_id = v_s and rs.status = 'active'
                  and not public.is_suspended(rs.profile_id) and not public.is_banned(rs.profile_id)),
       alt as (select a.profile_id
                 from act a join wg on a.team_id in (wg.home_team_id, wg.away_team_id)
                where not exists (select 1 from public.availability av, jsonb_each(coalesce(av.nights, '{}'::jsonb)) n(k, v)
                                   where av.season_id = v_s and av.week_key = 'w1' and av.profile_id = a.profile_id
                                     and n.v -> 'games' ->> wg.id::text in ('yes', 'no'))
                group by a.profile_id),
       mine as (select u.profile_id from public.availability_unanswered(v_s, 'w1') u)
  select (select count(*) from alt),
         (select count(*) from ((select profile_id from alt except select profile_id from mine)
                                union all (select profile_id from mine except select profile_id from alt)) d)
    into v_alt, v_diff;
  if v_diff <> 0 then raise exception 'T4 FAIL: % player(s) differ from the independent count', v_diff; end if;

  raise exception 'REHEARSAL OK: T1 week 1 reminder % (Tuesday 9:00 PM Eastern); T2 %; T3 week 1 lists % (% with no answer, % partial; availability_missing %); T4 independent count % with % differences',
    v_w1, v_weeks, v_rows, v_none, v_partial, v_missing, v_alt, v_diff;
end $probe$;
