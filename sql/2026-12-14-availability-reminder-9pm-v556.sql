-- v5.56 (2026-12-14): the weekly availability reminder goes out at 9:00 PM Eastern on the day before a game week's
-- first game day (Tuesday in every normal week), and it tags every player who still has a game unanswered that week.
--
-- Commissioner, 2026-12-14: "Can you send out reminders to submit availability by tagging the players who have not
-- submitted their availability by Tuesday 9PM ET for each game week?"
--
-- What was there: the reminder has run since v2.79 (2026-09-22, sql/2026-09-22-availability-reminder.sql;
-- jobs/discord-scheduler.js step F). Each club's room gets one post that mentions the players whose availability is not
-- in, and #management-announcements gets one post for the front offices. It opened 24 hours before the week's
-- availability deadline (7:30 PM Eastern on the week's first game day, public.week_availability_deadline), so it went out
-- on Tuesdays at 7:30 PM Eastern: Season 1 weeks 1 to 6 were all sent that way (discord_post_log kind
-- 'availability_reminder', the last on 2026-10-27 at 23:30 UTC). Season 2 has not had one yet; its week 1 closes on
-- Wednesday 2026-12-16 at 7:30 PM Eastern, so the old rule would have sent it on Tuesday at 7:30 PM.
--
-- Two new functions, one per change. The scheduler reads both; nothing else does.
--   1. public.availability_reminder_at(deadline): 9:00 PM Eastern on the calendar day before the availability deadline.
--      The deadline falls on the week's first game day (Rule 5.1), so this is the evening before that day: Tuesday for
--      every Season 2 week (all six start on a Wednesday, read 2026-12-14). It is derived from the deadline, not pinned
--      to a weekday, so a holiday-shifted week moves with its first game day, as the deadline does; and the Eastern wall
--      time is converted here, in Postgres, so a daylight saving change never moves it off 9:00 PM (the checks below
--      cover both changes). It replaces the scheduler's "deadline minus 24 hours".
--   2. public.availability_unanswered(season, week key): the players the reminder tags. A player is listed when they
--      hold an active roster spot, are neither suspended nor banned, and at least one of their club's games that week
--      has no answer, with how many are open (open_games) of the club's games that week (week_games). That is the set
--      Season 2's Team HQ counts as "still to answer" (src/s2/js/pages/hq.js, hqMeta: a player is missing when any of
--      the week's games has no answer), and each game's answer is read the way the site reads it
--      (src/s2/js/pages/lineups.js, avGame: the night key n1, n2, n3 by the game's Eastern day among the week's game
--      days, voided games included as the site's game list keeps them; that night's per-game answer; and only when the
--      night holds no per-game answers, the night's own st). public.availability_missing was the reminder's list until
--      now: it names only a player with no row at all for the week, and so it missed a player who answered some games
--      and not others, which Season 2 makes common because it saves each game's answer as its own write. On 2026-12-14
--      before 4:35 PM Eastern, Season 2 week 1 had 38 players with no answer and 4 more with 2 or 3 of their 9 games open.
--
-- What stays: public.availability_missing and public.availability_nudge_tick. The notice when the deadline passes, the
-- club's room line naming who is missing, and the referral to the league office after a second week in a row still act
-- only on a week with no answer at all (Rule 5.1): widening them would change who is referred, which no ruling asked
-- for. Every player the nudge names has been tagged by the reminder first, since a player with no row has every game of
-- the week open (the self-check proves it on the live week). The comment inside availability_missing's body still says
-- the reminder reads it; since v5.56 the reminder reads availability_unanswered, which holds every player it names, so
-- its point (the two never disagree about a player with no answer) still stands. The body was left alone rather than
-- replaced for a comment.
--
-- Grants: both are revoked from public, anon and authenticated and granted to service_role, the scheduler's role.
-- availability_unanswered is SECURITY DEFINER because it reads public.availability, which RLS keeps to the player, the
-- club's three seats and the league office; availability_reminder_at reads nothing and runs as its caller.
--
-- shortcut: the reminder covers the regular season only, as it always has (the scheduler reads regular weeks; both
-- functions take any week key); revisit when the commissioner asks for playoff availability reminders.
--
-- Rehearsal, 2026-12-14, just before the apply: one transaction on the live database, rolled back by a closing raise. The
-- body below, then sql/2026-12-14-availability-reminder-9pm-v556.rehearsal.sql (no exception handler anywhere). The
-- self-check at the bottom of this file passed inside it, then the probe:
--   T1 Season 2 week 1's reminder: 2026-12-16 02:00 UTC, Tuesday 2026-12-15 at 9:00 PM Eastern.
--   T2 all six weeks: Tue Dec 15, Tue Jan 05, Tue Jan 12, Tue Jan 19, Tue Jan 26 and Tue Feb 02, each at 21:00 Eastern.
--   T3 week 1 lists 42 players: 38 with every game open (availability_missing names the same 38) and 4 partial.
--   T4 an independent count (a game is answered when any night's per-game map holds yes or no for it) names the same
--      42 players, 0 differences.
-- Result: REHEARSAL OK: T1 week 1 reminder 2026-12-16 02:00:00+00 (Tuesday 9:00 PM Eastern); T2 w1 Tue Dec 15 21:00,
-- w2 Tue Jan 05 21:00, w3 Tue Jan 12 21:00, w4 Tue Jan 19 21:00, w5 Tue Jan 26 21:00, w6 Tue Feb 02 21:00; T3 week 1
-- lists 42 (38 with no answer, 4 partial; availability_missing 38); T4 independent count 42 with 0 differences
-- Nothing stuck: neither function existed afterward (pg_proc, 0 rows).
-- Applied as migration v556_availability_reminder_9pm (2026-12-14 at 4:35 PM Eastern, 21:35 UTC; the self-check passed);
-- tools/sql/grant-audit.sql returned zero rows.

create or replace function public.availability_reminder_at(p_deadline timestamptz)
returns timestamptz
language sql
stable
set search_path to ''
as $$
  /* v5.56 (Rule 5.1): the weekly availability reminder goes out at 9:00 PM Eastern on the calendar day before the
     availability deadline, which falls on the week's first game day, so Tuesday in a normal week. Commissioner,
     2026-12-14: "tagging the players who have not submitted their availability by Tuesday 9PM ET for each game week".
     The Eastern wall time is converted here so daylight saving time never moves it. Null in, null out. */
  select ((p_deadline at time zone 'America/New_York')::date - 1 + time '21:00') at time zone 'America/New_York'
$$;
revoke all on function public.availability_reminder_at(timestamptz) from public, anon, authenticated;
grant execute on function public.availability_reminder_at(timestamptz) to service_role;

create or replace function public.availability_unanswered(p_season uuid, p_week_key text)
returns table(profile_id uuid, team_id uuid, gamertag text, discord_id text, open_games integer, week_games integer)
language sql
stable
security definer
set search_path to ''
as $$
  /* v5.56 (Rule 5.1): who the weekly availability reminder tags. An active roster spot, not suspended and not banned,
     with at least one of the club's games that week unanswered: the set Season 2's Team HQ counts as "still to answer".
     A game's answer is read as the site reads it (src/s2/js/pages/lineups.js avGame): the night key by the game's
     Eastern day among the week's game days, voided games included; that night's per-game answer; and only when the
     night holds no per-game answers, the night's own st. public.availability_missing (no row at all) stays the
     definition the post-deadline nudge and the second-week referral act on. */
  with k as (
    select case when p_week_key like 'pre%' then 'preseason' when p_week_key like 'po%' then 'playoff' else 'regular' end as stage,
           nullif(regexp_replace(p_week_key, '\D', '', 'g'), '')::int as week),
  wk as (
    select g.id, g.home_team_id, g.away_team_id, coalesce(g.voided, false) as voided,
           'n' || dense_rank() over (order by (g.scheduled_at at time zone 'America/New_York')::date) as nk
      from public.games g, k
     where g.season_id = p_season and coalesce(g.stage, 'regular') = k.stage and g.week = k.week),
  roster as (
    select rs.profile_id, rs.team_id
      from public.roster_spots rs
     where rs.season_id = p_season and rs.status = 'active'
       and not public.is_suspended(rs.profile_id) and not public.is_banned(rs.profile_id)),
  per as (
    select r.profile_id, r.team_id, count(*)::int as week_games,
           (count(*) filter (where not coalesce(
              case when nullif(nullif(av.nights -> wk.nk -> 'games', '{}'::jsonb), 'null'::jsonb) is not null
                   then (av.nights -> wk.nk -> 'games' ->> wk.id::text) in ('yes', 'no')
                   else (av.nights -> wk.nk ->> 'st') in ('yes', 'no') end, false)))::int as open_games
      from roster r
      join wk on not wk.voided and r.team_id in (wk.home_team_id, wk.away_team_id)
      left join public.availability av
        on av.season_id = p_season and av.profile_id = r.profile_id and av.week_key = p_week_key
     group by r.profile_id, r.team_id)
  select per.profile_id, per.team_id, coalesce(nullif(p.gamertag, ''), 'a player') as gamertag, dl.discord_id,
         per.open_games, per.week_games
    from per
    join public.profiles p on p.id = per.profile_id
    left join public.discord_links dl on dl.profile_id = per.profile_id
   where per.open_games > 0
   order by lower(coalesce(nullif(p.gamertag, ''), 'a player'))
$$;
revoke all on function public.availability_unanswered(uuid, text) from public, anon, authenticated;
grant execute on function public.availability_unanswered(uuid, text) to service_role;

do $chk$
declare v_bad int; v_s uuid := public.current_season_id();
begin
  /* the two definitions: who runs them, and where they look for names */
  perform 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'availability_reminder_at' and not p.prosecdef
     and p.proconfig = array['search_path=""'];
  if not found then raise exception 'v5.56 check: availability_reminder_at is missing, or not SECURITY INVOKER with search_path ""'; end if;
  perform 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'availability_unanswered' and p.prosecdef
     and p.proconfig = array['search_path=""'];
  if not found then raise exception 'v5.56 check: availability_unanswered is missing, or not SECURITY DEFINER with search_path ""'; end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in ('availability_reminder_at', 'availability_unanswered')) <> 2 then
    raise exception 'v5.56 check: an overload of availability_reminder_at or availability_unanswered exists';
  end if;
  /* the grants: the scheduler's role only */
  if has_function_privilege('anon', 'public.availability_reminder_at(timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'public.availability_reminder_at(timestamptz)', 'execute')
     or has_function_privilege('anon', 'public.availability_unanswered(uuid,text)', 'execute')
     or has_function_privilege('authenticated', 'public.availability_unanswered(uuid,text)', 'execute') then
    raise exception 'v5.56 check: an API role can execute a reminder function';
  end if;
  if not has_function_privilege('service_role', 'public.availability_reminder_at(timestamptz)', 'execute')
     or not has_function_privilege('service_role', 'public.availability_unanswered(uuid,text)', 'execute') then
    raise exception 'v5.56 check: service_role cannot execute a reminder function';
  end if;
  /* 9:00 PM Eastern the day before, across both daylight saving changes of 2026 (March 8 and November 1) */
  if public.availability_reminder_at('2026-03-11 19:30 America/New_York') <> '2026-03-11 01:00+00'::timestamptz
     or public.availability_reminder_at('2026-11-04 19:30 America/New_York') <> '2026-11-04 02:00+00'::timestamptz
     or public.availability_reminder_at('2026-03-09 19:30 America/New_York') <> '2026-03-09 01:00+00'::timestamptz
     or public.availability_reminder_at('2026-11-02 19:30 America/New_York') <> '2026-11-02 02:00+00'::timestamptz
     or public.availability_reminder_at('2026-12-16 19:30 America/New_York') <> '2026-12-16 02:00+00'::timestamptz
     or public.availability_reminder_at(null) is not null then
    raise exception 'v5.56 check: availability_reminder_at is not 9:00 PM Eastern on the day before the deadline';
  end if;
  /* every regular week of the current season: the reminder comes before the deadline, at 9:00 PM Eastern, the day before */
  select count(*) into v_bad
    from (select distinct g.week from public.games g
           where g.season_id = v_s and coalesce(g.stage, 'regular') = 'regular' and not coalesce(g.voided, false)) w
   cross join lateral (select public.week_availability_deadline(v_s, 'w' || w.week) as d) x
   cross join lateral (select public.availability_reminder_at(x.d) as r) y
   where y.r is null or y.r >= x.d
      or to_char(y.r at time zone 'America/New_York', 'HH24:MI') <> '21:00'
      or (y.r at time zone 'America/New_York')::date <> (x.d at time zone 'America/New_York')::date - 1;
  if v_bad > 0 then raise exception 'v5.56 check: % week(s) of the current season get no 9:00 PM reminder before the deadline', v_bad; end if;
  /* everyone the nudge would name for week 1 is tagged by the reminder first, with every game open */
  select count(*) into v_bad
    from public.availability_missing(v_s, 'w1') m
   where exists (select 1 from public.games g
                  where g.season_id = v_s and g.week = 1 and coalesce(g.stage, 'regular') = 'regular'
                    and not coalesce(g.voided, false) and m.team_id in (g.home_team_id, g.away_team_id))
     and not exists (select 1 from public.availability_unanswered(v_s, 'w1') u
                      where u.profile_id = m.profile_id and u.open_games = u.week_games);
  if v_bad > 0 then raise exception 'v5.56 check: % player(s) with no week 1 answer are not tagged by the reminder', v_bad; end if;
end $chk$;
