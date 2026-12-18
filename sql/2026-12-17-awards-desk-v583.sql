-- v5.83 (2026-12-17): the Awards desk. A Staff Desk page for the commissioners and the Statistics and imports committee
-- manager that ranks the candidates for every award the league hands out, records the pick, and publishes it.
--
-- The commissioner's request (2026-12-17, verbatim): "Create a page in the staff desk that is only visible to the
-- commissioners and the statistics manager for awarding player of the week awards, season awards, "all team" awards for
-- the season, and other relevant awards that are handed out by a league. to assist, give a few different options for each
-- award to help them pick for the best options."
--
-- Rulings (the commissioner's answers, 2026-12-17; league law from here):
--   1. Players of the Week: "Your pick, else automatic". The desk shows the top five candidates per position once the
--      week's last game ends; a pick made by a commissioner or the Statistics manager before Monday 10 AM ET is the one
--      Monday names, and with no pick Monday names the first place, as before (Rule 9.1).
--   2. The four voted awards: "Members vote on finalists". The desk names three to five finalists per award and members
--      vote only among them (Rule 9.2), from Season 2 on.
--   3. Also on the desk: "Playoff MVP, Player of the Month, GM and Owner of the Year, Most Improved", and the All-CGHL First
--      and Second Teams (LW, C, RW, two D, G). The four statistical titles stay automatic ("If it is statistical, no").
--   4. Publishing: "A but it is posted on the site and in #news": a pick stays on the desk until it is published; Publish
--      writes the award and posts the story on the site and in #news.
--   5. The posts' words: "Just list the awarded players and their stats. No need for chosen by or where the hardware lives
--      or any extra words." Every awards story is its title and one line per player, Players of the Week and the vote's
--      winners included.
--
-- What changes:
--   1. public.award_picks (new): the desk's picks, private until published (RLS: published rows only; who picked is in no
--      column grant). One winner per award, period and slot; three to five finalists; a player holds one All-CGHL slot.
--   2. public.awards: the category check takes the new awards (potm_1 to potm_12, the All-CGHL slots, playoff_mvp,
--      gm_of_year, owner_of_year, most_improved). decided_by 'office' marks an award the desk picked.
--   3. public.awards_desk_may(): the gate (is_commissioner, or is_committee_manager(uid, 'statistics')).
--   4. public.star_points(): the night recap's Three Stars score, written once; post_night_recap calls it (anchored patch).
--   5. public._award_line, public._award_lines: one stat line, one source of lines (every game at every position played,
--      by game_stats, never the registered position: no position lock, 2026-12-17).
--   6. public.potw_board (the weekly candidates; v3.87's rules unchanged) and public.compute_potw (names the pick, else the
--      first place; the post lists the three players and their lines).
--   7. public.awards_board(): every other award's ranked candidates.
--   8. Rule 9.2 finalists: public._awards_finalists_on, guard_award_ballot (a vote goes to a named finalist) and
--      _award_leaders (only finalist votes count), Season 2 on.
--   9. public._awards_news (every awards story, posted whole, one line per player) and _finalize_season_award's story.
--  10. public.awards_desk() (the desk's read), award_pick, award_unpick, award_publish (the writes, each with an audit row).
--  11. public.s2_league: the honors list carries the named finalists (category finalist_<award>), so the ballot reads them.
--  12. public.office_delete_member: award_picks' two member columns are history (grant audit check 14).
--
-- Doors only: the news row is written quietly and the post goes through notify_discord (discord_http_post), mentions off,
-- the night recap's way. A rehearsal sends nothing (pg_net rolls back).
--
-- Numbering: written and first rehearsed as v5.80, rehearsed again as v5.82; v5.80, v5.81 and v5.82 shipped first from
-- parallel sessions (the December 17 lineup rulings, the camp requests' Benched callout and the late Available answer), so
-- this ships as v5.83. The rehearsal (sql/2026-12-17-awards-desk-v583.rehearsal.sql, kept as run, as v5.82) changed
-- nothing here but the probes; the grant audit's check 12 lists award_picks.picked_at and picked_by as private on purpose.
-- Applied as v583_awards_desk while 5.83 was free on GitHub; the waiver turn notice fixes then pushed v5.83 first, and
-- v5.84 to v5.87 were held by other sessions' migrations (v584_lock_notice_wording, v585_tc_request_asked_count,
-- v586_dm_lane, and v587_unrequested_camp_player, about to be applied), so the site ships this as v5.88. The version
-- comments in this record and in the database keep v5.83.
--
-- INCIDENT, 2026-12-17, 20:09:58 to 20:11:09 UTC (rehearsal-lock-blocks-site): the rehearsals ran this record in its first
-- order, which took the locks at the top: the picks table's foreign keys (SHARE ROW EXCLUSIVE on seasons, profiles and
-- teams: their writes wait) and the awards check swap (ACCESS EXCLUSIVE on awards: every read of awards waits, s2_league's
-- included), then ran the probes in the same transaction, locks held. The two runs as v5.82 held them from 20:09:58.7 to
-- 20:10:04.6 and from about 20:10:37 to 20:11:09.2: the public site said "The league did not answer", two anonymous reads
-- hit the 3 s statement timeout, two signed-in reads the 8 s one, and one waited 5.8 s. The runs as v5.80 (19:02 to 19:05)
-- had held awards for about 24 and 26 s as well; only the minute's awards-close job waited them out, as no visitor read the
-- league in that window. The order since (v5.83): the record's first statement limits every lock wait to half a second;
-- nothing before section 14 takes a lock a visitor waits on (the picks table is new, replacing a function blocks no caller,
-- and a SQL function holds only ACCESS SHARE on the tables it reads); section 14, last, adds the foreign keys and swaps the
-- check, so those locks are held only for the milliseconds before the commit. A holder that outlasts the half second makes
-- the whole migration fail and roll back; visitors who arrive meanwhile wait behind it for at most that long.
--
-- Dry runs on production, each the record verbatim in one transaction ended by an uncaught raise (nothing was kept):
--   1. 23:06:33 UTC: sections 1 to 13 and section 14's two ALTERs ran; section 14's foreign key self-check then stopped on
--      text || "char" (confdeltype is a "char"), fixed with ::text. Production was unchanged at 23:07:24.
--   2. 23:54:39 UTC: the whole record ran in 82 ms, section 14 and the end-state reads in 9 ms: the four foreign keys as the
--      columns had them, the category check with the desk's awards, and md5(prosrc) of all 21 functions as in this file.
--   Neither run left a statement timeout, a lock timeout or a lock wait in the Postgres logs.
--
-- Applied as migration v583_awards_desk on 2026-12-18 at 00:03:51 UTC. Its stored text is this record as it stood before
-- this paragraph was added (md5 f75d1e4d3f6a0d39a09c46745addbfb4), and the 21 functions read as in dry run 2. None of the
-- four migrations other sessions applied from 22:19 UTC on names a function this record replaces.
-- The grant audit run after it returned zero rows for this record (its table, columns and functions). Its only two rows
-- were market_pool_requests.asked_available and asked_eligible, added by v585_tc_request_asked_count, another session's
-- migration (applied 22:19 UTC), private on purpose: that session's own release lists them in check 12.

/* v5.83: no lock wait in this migration lasts past half a second (INCIDENT above). apply_migration runs the record as one
   transaction, so this holds to its commit; section 14 sets it again in its own statement, in case it ever runs alone */
set local lock_timeout = '500ms';

-- 1. the picks -----------------------------------------------------------------------------------------------------------
/* v5.83: its four foreign keys (seasons, profiles twice, teams) are added in section 14, last: adding one locks the table it
   references against writes until the commit */
create table public.award_picks (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null,
  award text not null,
  period integer,                         -- Players of the Week: the week; Player of the Month: the month (1 to 12)
  slot text not null default '',          -- All-CGHL: 1LW, 1C, 1RW, 1D1, 1D2, 1G, then 2LW to 2G; '' for every other award
  profile_id uuid not null,
  team_id uuid,
  stat_line text,
  place integer,                          -- the candidate's place on the board when picked or published
  picked_by uuid,
  picked_at timestamptz not null default now(),
  published_at timestamptz,
  constraint award_picks_award_check check (award in ('potw_forward', 'potw_defense', 'potw_goalie', 'potm', 'finalist_mvp',
    'finalist_best_goalie', 'finalist_best_defenseman', 'finalist_rookie_of_year', 'all_cghl', 'playoff_mvp', 'gm_of_year',
    'owner_of_year', 'most_improved')),
  /* coalesce: a CHECK passes on null, and a null period must not pass */
  constraint award_picks_period_check check (coalesce(case when award like 'potw\_%' then period between 1 and 99
                                                           when award = 'potm' then period between 1 and 12
                                                           else period is null end, false)),
  constraint award_picks_slot_check check (coalesce(case when award = 'all_cghl'
                                                         then slot in ('1LW', '1C', '1RW', '1D1', '1D2', '1G', '2LW', '2C', '2RW', '2D1', '2D2', '2G')
                                                         else slot = '' end, false))
);
comment on table public.award_picks is 'v5.83: the Awards desk''s picks (Rules 9.1, 9.2, 9.4). Private until published_at; written only by award_pick, award_unpick, award_publish and compute_potw';
create unique index award_picks_one_winner on public.award_picks (season_id, award, coalesce(period, 0), slot) where award not like 'finalist\_%';
create unique index award_picks_one_finalist on public.award_picks (season_id, award, profile_id) where award like 'finalist\_%';
create unique index award_picks_one_slot_each on public.award_picks (season_id, profile_id) where award = 'all_cghl';
create index award_picks_profile on public.award_picks (profile_id);
create index award_picks_picked_by on public.award_picks (picked_by);

alter table public.award_picks enable row level security;
revoke all on table public.award_picks from public, anon, authenticated;
/* who picked, and when, stay on the desk (the market_waivers pattern: SELECT by column, never the acting member) */
grant select (id, season_id, award, period, slot, profile_id, team_id, stat_line, place, published_at) on public.award_picks to anon, authenticated;
create policy "published award picks are public" on public.award_picks for select to anon, authenticated using (published_at is not null);
/* open pages read the honors list again when a pick is published (the news domain re-reads news and honors); a private
   pick, made or taken back, marks nothing: only a change of published_at counts */
create trigger live_mark_award_picks_upd after update on public.award_picks referencing old table as old_rows new table as new_rows
  for each statement execute function public._live_mark('news', '', 'id,season_id,award,period,slot,profile_id,team_id,stat_line,place,picked_by,picked_at');

-- 2. the awards the desk writes: the category check takes them in section 14, last (it locks awards) ----------------------

-- 3. the gate -----------------------------------------------------------------------------------------------------------
create or replace function public.awards_desk_may()
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $$
  /* v5.83 (commissioner, 2026-12-17: "only visible to the commissioners and the statistics manager"): the Awards desk's
     gate, the can_run_market pattern. A commissioner (is_commissioner reads the ban), or the seated manager of the
     Statistics and imports committee (is_committee_manager: on the staff, not banned, not suspended from staff duties) */
  select coalesce(public.is_commissioner(), false)
      or coalesce(public.is_committee_manager((select auth.uid()), 'statistics'), false)
$$;
revoke all on function public.awards_desk_may() from public, anon, authenticated;
grant execute on function public.awards_desk_may() to authenticated, service_role;

-- 4. the Three Stars score, once ------------------------------------------------------------------------------------------
create or replace function public.star_points(p_goalie boolean, p_goals integer, p_assists integer, p_shots integer, p_hits integer,
                                              p_saves integer, p_goals_against integer, p_shots_against integer)
 returns numeric
 language sql
 immutable
 set search_path to ''
as $$
  /* v5.83: the night recap's Three Stars score for one line (post_night_recap since v3.90), moved here unchanged so the
     Awards desk ranks by the same numbers: a goaltender earns a quarter point a save and eight for a shutout of eight shots
     or more; a skater three a goal, two an assist and a fifth of a point for each shot and hit */
  select case when p_goalie then p_saves * 0.25 + (case when p_goals_against = 0 and p_shots_against >= 8 then 8 else 0 end)
              else p_goals * 3 + p_assists * 2 + p_shots * 0.2 + p_hits * 0.2 end
$$;
revoke all on function public.star_points(boolean, integer, integer, integer, integer, integer, integer, integer) from public, anon, authenticated;

do $patch$
declare d text; a_old text; a_new text; n int;
begin
  d := pg_get_functiondef('public.post_night_recap(uuid,date)'::regprocedure);
  a_old := E'sum(case when gs.is_goalie then gs.saves * 0.25 + (case when gs.goals_against = 0 and gs.shots_against >= 8 then 8 else 0 end)\n'
        || repeat(' ', 29) || 'else gs.goals * 3 + gs.assists * 2 + gs.shots * 0.2 + gs.hits * 0.2 end) as star,';
  n := (length(d) - length(replace(d, a_old, ''))) / length(a_old);
  if n <> 1 then raise exception 'v5.83 awards desk: the night recap star anchor matched % times, expected exactly 1', n; end if;
  a_new := 'sum(public.star_points(gs.is_goalie, gs.goals, gs.assists, gs.shots, gs.hits, gs.saves, gs.goals_against, gs.shots_against)) as star,'
        || '   /* v5.83: the one star score, shared with the Awards desk */';
  execute replace(d, a_old, a_new);
end $patch$;

-- 5. one stat line, one source of lines -----------------------------------------------------------------------------------
create or replace function public._award_line(p_grp text, p_gp integer, p_goals integer, p_assists integer, p_pm integer,
                                              p_saves integer, p_sa integer, p_games text default 'games')
 returns text
 language sql
 immutable
 set search_path to ''
as $$
  /* v5.83: an award's stat line in the Players of the Week's own words (compute_potw, v3.87): a forward's goals and
     assists, a defenseman's with the plus-minus, a goaltender's save percentage and saves, then the games. One
     definition for every award and every post. A goaltender with no shot against has no save percentage to state */
  select case p_grp
           when 'G' then case when p_sa > 0 then trim(to_char(p_saves::numeric / p_sa, '0.999')) || ' SV% · ' else '' end
                         || p_saves || ' saves in '
           when 'D' then p_goals || 'G ' || p_assists || 'A, ' || case when p_pm >= 0 then '+' else '' end || p_pm || ' across '
           else p_goals || 'G ' || p_assists || 'A across ' end
         || p_gp || ' ' || case when p_gp = 1 then regexp_replace(p_games, 's$', '') else p_games end
$$;
revoke all on function public._award_line(text, integer, integer, integer, integer, integer, integer, text) from public, anon, authenticated;

create or replace function public._award_lines(p_season uuid, p_stage text, p_from timestamptz default null,
                                               p_to timestamptz default null, p_week integer default null)
 returns table (lvl text, profile_id uuid, grp text, pos text, gp integer, goals integer, assists integer, pm integer,
                dplay integer, saves integer, sa integer, ga integer, star numeric, team_id uuid)
 language sql
 stable
 set search_path to ''
as $$
  /* v5.83: the Awards desk's one source. Every line counts (a game at every position played, by game_stats, never the
     registered position: the no-position-lock ruling of 2026-12-17): the season's final, unvoided games of one stage,
     optionally of one week or between two moments, summed three ways (grouping sets), lvl naming which:
       - 'pos': per player and position played (pos C, LW, RW, D or G; a sitting in goal is G whatever the position
         column says; a W line counts at LW),
       - 'grp': per player and position group (grp F, D or G),
       - 'all': per player.
     Read the level by lvl, never by a null pos: a line with no position on file sums to a null pos at the 'pos' level.
     gp counts distinct games, so a player who held lines at two positions in one game counts it once in the group and the
     total. team_id is the club of the player's latest game in the set. dplay is blocked shots plus takeaways */
  with l as (
    select gs.profile_id, gs.game_id, g.scheduled_at, gs.team_id,
           case when gs.is_goalie then 'G' when gs.position::text in ('D', 'LD', 'RD') then 'D'
                when gs.position::text = 'W' then 'LW' else gs.position::text end as pos,
           gs.goals, gs.assists, gs.plus_minus, gs.blocked_shots + gs.takeaways as dplay, gs.saves, gs.shots_against,
           gs.goals_against,
           public.star_points(gs.is_goalie, gs.goals, gs.assists, gs.shots, gs.hits, gs.saves, gs.goals_against, gs.shots_against) as star
      from public.game_stats gs
      join public.games g on g.id = gs.game_id
     where g.season_id = p_season and g.stage = p_stage and g.status = 'final' and not g.voided and gs.profile_id is not null
       and (p_from is null or g.scheduled_at >= p_from) and (p_to is null or g.scheduled_at < p_to)
       and (p_week is null or g.week = p_week)),
  k as (select l.*, case l.pos when 'G' then 'G' when 'D' then 'D' else 'F' end as grp from l)
  select case grouping(k.grp, k.pos) when 0 then 'pos' when 1 then 'grp' else 'all' end,
         k.profile_id, k.grp, k.pos, count(distinct k.game_id)::int, sum(k.goals)::int, sum(k.assists)::int,
         sum(k.plus_minus)::int, sum(k.dplay)::int, sum(k.saves)::int, sum(k.shots_against)::int, sum(k.goals_against)::int,
         sum(k.star), (array_agg(k.team_id order by k.scheduled_at desc))[1]
    from k
   group by grouping sets ((k.profile_id, k.grp, k.pos), (k.profile_id, k.grp), (k.profile_id))
$$;
revoke all on function public._award_lines(uuid, text, timestamptz, timestamptz, integer) from public, anon, authenticated;

-- 6. Players of the Week ----------------------------------------------------------------------------------------------------
create or replace function public.potw_board(p_season uuid, p_week integer)
 returns table (cat text, place integer, profile_id uuid, team_id uuid, gp integer, stat_line text)
 language sql
 stable security definer
 set search_path to ''
as $$
  /* v5.83: one week's Players of the Week candidates, every eligible player ranked (Rule 9.1): the ONE reading of the
     weekly honors. compute_potw names the league office's pick from it, else its first place; the Awards desk shows the
     top five. v3.87's rules, unchanged: at least three games that week, every one in one position group (a sitting in
     goal is G); the forward by points, then goals, then plus-minus; the defenseman by points, then plus-minus, then
     blocked shots and takeaways; the goaltender with a shot against by save percentage, then saves; last, the profile id */
  with l as (select * from public._award_lines(p_season, 'regular', null, null, p_week)),
  grp as (select l.* from l where l.lvl = 'grp'),
  one as (select g.* from grp g where g.gp >= 3 and (select count(*) from grp g2 where g2.profile_id = g.profile_id) = 1)
  select 'potw_forward'::text, (row_number() over (order by o.goals + o.assists desc, o.goals desc, o.pm desc, o.profile_id))::int,
         o.profile_id, o.team_id, o.gp, public._award_line('F', o.gp, o.goals, o.assists, o.pm, o.saves, o.sa)
    from one o where o.grp = 'F'
  union all
  select 'potw_defense', (row_number() over (order by o.goals + o.assists desc, o.pm desc, o.dplay desc, o.profile_id))::int,
         o.profile_id, o.team_id, o.gp, public._award_line('D', o.gp, o.goals, o.assists, o.pm, o.saves, o.sa)
    from one o where o.grp = 'D'
  union all
  select 'potw_goalie', (row_number() over (order by o.saves::numeric / o.sa desc, o.saves desc, o.profile_id))::int,
         o.profile_id, o.team_id, o.gp, public._award_line('G', o.gp, o.goals, o.assists, o.pm, o.saves, o.sa)
    from one o where o.grp = 'G' and o.sa > 0
$$;
revoke all on function public.potw_board(uuid, integer) from public, anon, authenticated;

-- 9 (first, compute_potw posts through it). every awards story ----------------------------------------------------------
create or replace function public._awards_news(p_season uuid, p_title text, p_lines text[])
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_body text; v_quiet text := coalesce(current_setting('app.news_quiet', true), '');
begin
  /* v5.83 (commissioner, 2026-12-17: "Just list the awarded players and their stats. No need for chosen by or where the
     hardware lives or any extra words"): an awards story is its title and one line per player, on the site and in #news.
     Posted whole, one line per player, the night recap's way (post_night_recap, v3.90): the news row is written quietly,
     since notify_discord_news folds the lines into one and cuts the post at 280 characters, and the post goes through
     notify_discord with mentions off, so a gamertag pings no one. A caller that already set the news quiet posts nothing */
  if p_season is null or coalesce(btrim(p_title), '') = '' or coalesce(cardinality(p_lines), 0) = 0
     or array_position(p_lines, null) is not null then
    raise exception '_awards_news: a season, a title and at least one line, none of them empty, are required';
  end if;
  v_body := array_to_string(p_lines, E'\n');
  perform set_config('app.news_quiet', 'on', true);
  insert into public.news (season_id, category, title, body, author, published_at)
    values (p_season, 'Awards', p_title, v_body, 'CGHL Wire', now());
  perform set_config('app.news_quiet', v_quiet, true);
  if v_quiet <> 'on' then
    perform public.notify_discord('discord_news_webhook', format(E'📰 **%s** · %s\n%s', p_title, 'Awards', v_body), false);
  end if;
end $function$;
revoke all on function public._awards_news(uuid, text, text[]) from public, anon, authenticated;

create or replace function public.compute_potw()
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  s record; w record; r record; v_minted int := 0; v_lines text[]; v_name text; v_team text; v_fell text[];
begin
  insert into public.app_config (key, value)
    values ('rl_weekly-potw', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value;

  select * into s from public.seasons where id = public.current_season_id();
  if s.id is null then
    select * into s from public.seasons order by number desc limit 1;
    if s.id is null then return 0; end if;
  end if;

  for w in
    select g.week
      from public.games g
     where g.season_id = s.id and g.stage = 'regular'
     group by g.week
    having count(*) filter (where g.status = 'final' and not g.voided) > 0
       and max(g.scheduled_at) < now() - interval '12 hours'
       and not exists (select 1 from public.awards a where a.season_id = s.id and a.week = g.week and a.category like 'potw\_%')
     order by g.week
  loop
    v_lines := '{}';
    /* the week's award locks, so a pick pressed as Monday names the week is either read here or refused once it is named */
    perform pg_advisory_xact_lock(hashtext('award_pick ' || s.id::text || ' ' || c || ' ' || w.week))
       from unnest(array['potw_forward', 'potw_defense', 'potw_goalie']) c;
    /* v5.83 (commissioner, 2026-12-17: "Your pick, else automatic"): the league office's pick when it is still among the
       week's eligible candidates (potw_board), else the first place, as since v3.87 */
    for r in
      select c.ord, c.cat, b.profile_id, b.team_id, b.stat_line, b.place, b.picked
        from (values (1, 'potw_forward'), (2, 'potw_defense'), (3, 'potw_goalie')) c(ord, cat)
        cross join lateral (
          select x.profile_id, x.team_id, x.stat_line, x.place, (p.id is not null) as picked
            from public.potw_board(s.id, w.week) x
            left join public.award_picks p on p.season_id = s.id and p.award = c.cat and p.period = w.week and p.profile_id = x.profile_id
           where x.cat = c.cat
           order by (p.id is not null) desc, x.place
           limit 1) b
       order by c.ord
    loop
      insert into public.awards (season_id, week, category, profile_id, team_id, stat_line, decided_by)
        values (s.id, w.week, r.cat, r.profile_id, r.team_id, r.stat_line, case when r.picked then 'office' else 'auto' end)
        on conflict do nothing;
      if r.picked then
        update public.award_picks set published_at = now(), stat_line = r.stat_line, team_id = r.team_id, place = r.place
         where season_id = s.id and award = r.cat and period = w.week;
      end if;
      select coalesce(nullif(gamertag, ''), 'a player') into v_name from public.profiles where id = r.profile_id;
      select name into v_team from public.teams where id = r.team_id;
      v_lines := v_lines || (case r.cat when 'potw_forward' then 'Forward of the Week: ' when 'potw_defense' then 'Defenseman of the Week: '
                                        else 'Goaltender of the Week: ' end || v_name || ' (' || coalesce(v_team, 'a club') || '), ' || r.stat_line || '.');
    end loop;
    /* a pick that fell off the board (a correction left the player short of three games, or in a second position group)
       is not named: the first place is, and the audit says so, so the desk can show why */
    select coalesce(array_agg(p.award order by p.award), '{}') into v_fell from public.award_picks p
     where p.season_id = s.id and p.period = w.week and p.award like 'potw\_%' and p.published_at is null;
    if cardinality(v_fell) > 0 then
      perform public.log_admin_action('potw_pick_not_eligible', 'award', array_to_string(v_fell, ','),
        jsonb_build_object('season', s.id, 'week', w.week,
          'why', 'The pick was no longer among the week''s eligible candidates, so the first place was named (Rule 9.1).'));
    end if;
    if cardinality(v_lines) = 0 then continue; end if;   -- nobody played three games at one position: nothing to name
    perform public._awards_news(s.id, 'Players of the Week: Week ' || w.week, v_lines);
    v_minted := v_minted + 1;
  end loop;
  return v_minted;
end $function$;

-- 7. every other award's candidates -----------------------------------------------------------------------------------------
create or replace function public._awards_regular_done(p_season uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $$
  /* v5.83: the regular season is over: it has games, and every one is final or voided (the moment the titles file) */
  select exists (select 1 from public.games g where g.season_id = p_season and g.stage = 'regular')
     and not exists (select 1 from public.games g where g.season_id = p_season and g.stage = 'regular'
                        and g.status <> 'final' and not g.voided)
$$;
revoke all on function public._awards_regular_done(uuid) from public, anon, authenticated;

create or replace function public._awards_week_done(p_season uuid, p_week integer)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $$
  /* v5.83: a week's last game has ended: every regular-season game of the week is final or voided, or twelve hours have
     passed since its last puck drop, when compute_potw names the week whether or not a game is still open. The Awards
     desk shows the week's candidates, and takes a pick, from then until Monday names it */
  select coalesce(bool_and(g.status = 'final' or g.voided) or max(g.scheduled_at) < now() - interval '12 hours', false)
    from public.games g
   where g.season_id = p_season and g.stage = 'regular' and g.week = p_week
$$;
revoke all on function public._awards_week_done(uuid, integer) from public, anon, authenticated;

create or replace function public._awards_month(p_season uuid, p_month integer)
 returns table (month_from timestamptz, month_to timestamptz, done boolean)
 language sql
 stable security definer
 set search_path to ''
as $$
  /* v5.83: a regular-season month of the league's clock (Eastern): when it starts and ends, and whether its last game has
     ended (every game in it final or voided). No row when the season plays no regular-season game that month. A season is
     shorter than a year, so a month number names one month */
  with m as (select min(date_trunc('month', g.scheduled_at at time zone 'America/New_York')) as m0
               from public.games g
              where g.season_id = p_season and g.stage = 'regular'
                and extract(month from g.scheduled_at at time zone 'America/New_York') = p_month)
  select m.m0 at time zone 'America/New_York', (m.m0 + interval '1 month') at time zone 'America/New_York',
         not exists (select 1 from public.games g where g.season_id = p_season and g.stage = 'regular'
                        and g.scheduled_at >= m.m0 at time zone 'America/New_York'
                        and g.scheduled_at < (m.m0 + interval '1 month') at time zone 'America/New_York'
                        and g.status <> 'final' and not g.voided)
    from m where m.m0 is not null
$$;
revoke all on function public._awards_month(uuid, integer) from public, anon, authenticated;

create or replace function public.awards_board(p_season uuid, p_award text, p_period integer default null)
 returns table (place integer, profile_id uuid, team_id uuid, slot text, stat_line text, gp integer)
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare v_num int; v_prev uuid; v_from timestamptz; v_to timestamptz;
begin
  /* v5.83: an award's candidates, every eligible one ranked (Rules 9.1, 9.2, 9.4). The Awards desk shows the first few;
     award_pick and award_publish accept only a player on it. The numbers are the box scores' (_award_lines), at every
     position played. Rule 9.3 (playoff-eligible, no season-length suspension: award_eligible) holds for every season award;
     a finalist must also hold a roster spot this season (the ballot takes no vote for anyone else, guard_award_ballot) */
  select s.number into v_num from public.seasons s where s.id = p_season;
  if v_num is null then raise exception 'awards_board: no season %', coalesce(p_season::text, 'null') using errcode = '22023'; end if;

  if p_award in ('potw_forward', 'potw_defense', 'potw_goalie') then
    if p_period is null then raise exception 'awards_board: % needs a week', p_award using errcode = '22023'; end if;
    return query select b.place, b.profile_id, b.team_id, ''::text, b.stat_line, b.gp
      from public.potw_board(p_season, p_period) b where b.cat = p_award order by b.place;

  elsif p_award = 'potm' then
    /* the month's games, at least three of them; by the Three Stars score over the month, then per game. The line is the
       player's main position group's (the one they played most that month) */
    if p_period is null or p_period not between 1 and 12 then
      raise exception 'awards_board: potm needs a month, 1 to 12' using errcode = '22023';
    end if;
    select m.month_from, m.month_to into v_from, v_to from public._awards_month(p_season, p_period) m;
    if v_from is null then return; end if;
    return query
      with l as (select * from public._award_lines(p_season, 'regular', v_from, v_to)),
      tot as (select l.* from l where l.lvl = 'all' and l.gp >= 3),
      main as (select distinct on (l.profile_id) l.* from l where l.lvl = 'grp'
                order by l.profile_id, l.gp desc, l.grp)
      select (row_number() over (order by t.star desc, t.star / t.gp desc, t.profile_id))::int, t.profile_id, t.team_id, ''::text,
             public._award_line(m.grp, m.gp, m.goals, m.assists, m.pm, m.saves, m.sa), t.gp
        from tot t join main m on m.profile_id = t.profile_id
       order by 1;

  elsif p_award in ('finalist_mvp', 'finalist_rookie_of_year', 'playoff_mvp') then
    /* the Most Valuable Player and Rookie of the Year by the Three Stars score per game over the regular season (a rookie:
       no roster spot in an earlier season, as the ballot reads it); the Playoff MVP by the score over the playoffs, then per
       game. The line is the main position group's */
    return query
      with l as (select * from public._award_lines(p_season, case when p_award = 'playoff_mvp' then 'playoff' else 'regular' end)),
      tot as (select l.* from l where l.lvl = 'all' and l.gp > 0),
      main as (select distinct on (l.profile_id) l.* from l where l.lvl = 'grp'
                order by l.profile_id, l.gp desc, l.grp),
      el as (select t.* from tot t
              where public.award_eligible(p_season, t.profile_id)
                and (p_award = 'playoff_mvp' or exists (select 1 from public.roster_spots rs where rs.season_id = p_season
                                                          and rs.profile_id = t.profile_id and rs.status = 'active'))
                and (p_award <> 'finalist_rookie_of_year' or not exists (
                       select 1 from public.roster_spots rs join public.seasons s2 on s2.id = rs.season_id
                        where rs.profile_id = t.profile_id and s2.number < v_num)))
      select (row_number() over (order by case when p_award = 'playoff_mvp' then e.star else e.star / e.gp end desc,
                                          case when p_award = 'playoff_mvp' then e.star / e.gp else e.star end desc, e.profile_id))::int,
             e.profile_id, e.team_id, ''::text,
             public._award_line(m.grp, m.gp, m.goals, m.assists, m.pm, m.saves, m.sa,
                                case when p_award = 'playoff_mvp' then 'playoff games' else 'games' end), e.gp
        from el e join main m on m.profile_id = e.profile_id
       order by 1;

  elsif p_award = 'finalist_best_goalie' then
    /* games in goal at least the player's playoff floor (the Goaltending Title's test); by save percentage, then goals
       against per game, then saves */
    return query
      with g as (select l.* from public._award_lines(p_season, 'regular') l where l.lvl = 'grp' and l.grp = 'G' and l.sa > 0)
      select (row_number() over (order by g.saves::numeric / g.sa desc, g.ga::numeric / g.gp, g.saves desc, g.profile_id))::int,
             g.profile_id, g.team_id, ''::text, public._award_line('G', g.gp, g.goals, g.assists, g.pm, g.saves, g.sa), g.gp
        from g
       where g.gp >= public.player_playoff_floor(p_season, g.profile_id) and public.award_eligible(p_season, g.profile_id)
         and exists (select 1 from public.roster_spots rs where rs.season_id = p_season and rs.profile_id = g.profile_id and rs.status = 'active')
       order by 1;

  elsif p_award = 'finalist_best_defenseman' then
    /* games on defense at least the player's playoff floor; by points per game, then plus-minus, then blocked shots and
       takeaways per game (the Defenseman of the Week's order) */
    return query
      with d as (select l.* from public._award_lines(p_season, 'regular') l where l.lvl = 'grp' and l.grp = 'D')
      select (row_number() over (order by (d.goals + d.assists)::numeric / d.gp desc, d.pm desc, d.dplay::numeric / d.gp desc, d.profile_id))::int,
             d.profile_id, d.team_id, ''::text, public._award_line('D', d.gp, d.goals, d.assists, d.pm, d.saves, d.sa), d.gp
        from d
       where d.gp >= public.player_playoff_floor(p_season, d.profile_id) and public.award_eligible(p_season, d.profile_id)
         and exists (select 1 from public.roster_spots rs where rs.season_id = p_season and rs.profile_id = d.profile_id and rs.status = 'active')
       order by 1;

  elsif p_award = 'all_cghl' then
    /* each player once, at the position they played most: their main position group, and a forward's most played forward
       position (a tie goes in rink order, LW, C, RW, CG.POS_RANK's). Games in that group at least the player's playoff
       floor. Forwards by points per game, then goals, then plus-minus; defensemen and goaltenders as their finalists.
       slot is LW, C, RW, D or G: the desk puts two D on each team */
    return query
      with l as (select * from public._award_lines(p_season, 'regular')),
      main as (select distinct on (x.profile_id) x.* from l x where x.lvl = 'grp'
                order by x.profile_id, x.gp desc, x.grp),
      fpos as (select distinct on (x.profile_id) x.profile_id, x.pos from l x where x.lvl = 'pos' and x.grp = 'F' and x.pos is not null
                order by x.profile_id, x.gp desc, case x.pos when 'LW' then 1 when 'C' then 2 when 'RW' then 3 else 4 end),
      -- shortcut: a forward with no position on file in any line is listed at center (no such line on 2026-12-17), when box
      -- scores start arriving without positions
      c as (select m.*, case when m.grp = 'F' then coalesce(f.pos, 'C') else m.grp end as slot_pos
              from main m left join fpos f on f.profile_id = m.profile_id
             where (m.grp <> 'G' or m.sa > 0)
               and m.gp >= public.player_playoff_floor(p_season, m.profile_id) and public.award_eligible(p_season, m.profile_id))
      select (row_number() over (partition by c.slot_pos order by
                case when c.grp = 'G' then c.saves::numeric / c.sa else (c.goals + c.assists)::numeric / c.gp end desc,
                case when c.grp = 'G' then -(c.ga::numeric / c.gp) when c.grp = 'D' then c.pm::numeric else c.goals::numeric end desc,
                case when c.grp = 'G' then c.saves::numeric when c.grp = 'D' then c.dplay::numeric / c.gp else c.pm::numeric end desc,
                c.profile_id))::int,
             c.profile_id, c.team_id, c.slot_pos, public._award_line(c.grp, c.gp, c.goals, c.assists, c.pm, c.saves, c.sa), c.gp
        from c
       order by c.slot_pos, 1;

  elsif p_award in ('gm_of_year', 'owner_of_year') then
    /* the clubs in standings order (public.standings_order, Rule 8.2), each with its General Manager or Owner, skipping a
       club with no one in the seat and a banned member. The line is the club's record (wins, losses, overtime losses and
       points percentage), its goal difference and its completed trades: "candidates from each club's record: standings,
       goal difference and moves", the option the commissioner chose on 2026-12-17. A result reads as standings_order
       reads it (v4.40): regular-season finals not voided with a score on file; a forfeit decides the game whatever the
       goals say and is a regulation result, so an overtime loss is a loss in overtime with no forfeit.
       shortcut: the seat holder is today's (teams), right for the season being played; a past season's would need the
       club tenures, when the desk is opened on a past season */
    return query
      with g as (
        select x.home_team_id, x.away_team_id, x.home_score, x.away_score, x.forfeit_team_id, x.went_ot as ot
          from public.games x
         where x.season_id = p_season and coalesce(x.stage, 'regular') = 'regular' and x.status = 'final'
           and not x.voided and x.home_score is not null and x.away_score is not null),
      side as (
        select g.home_team_id as tid, g.home_score as mine, g.away_score as theirs, g.forfeit_team_id as ff, g.ot from g
        union all
        select g.away_team_id, g.away_score, g.home_score, g.forfeit_team_id, g.ot from g),
      res as (select s1.tid, s1.ff, s1.ot, case when s1.ff is not null then s1.ff <> s1.tid else s1.mine > s1.theirs end as won
                from side s1),
      rec as (select r.tid, count(*)::int as games, count(*) filter (where r.won)::int as w,
                     count(*) filter (where not r.won and r.ff is null and r.ot)::int as otl
                from res r group by r.tid),
      tr as (select y.tid, count(*)::int as n
               from public.trades t2 cross join lateral (values (t2.from_team_id), (t2.to_team_id)) y(tid)
              where t2.season_id = p_season and t2.status = 'accepted'
              group by y.tid)
      select (row_number() over (order by so.pos))::int, x.pid, so.team_id, ''::text,
             coalesce(rc.w, 0) || '-' || (coalesce(rc.games, 0) - coalesce(rc.w, 0) - coalesce(rc.otl, 0)) || '-' || coalesce(rc.otl, 0)
             || coalesce(' (' || ltrim(to_char(so.pts::numeric / nullif(2 * rc.games, 0), '0.000'), '0 ') || ')', '')
             || ', ' || case when so.diff >= 0 then '+' else '' end || so.diff || ' goal difference, '
             || coalesce(tr.n, 0) || case when coalesce(tr.n, 0) = 1 then ' trade' else ' trades' end,
             coalesce(rc.games, 0)
        from public.standings_order(p_season, null) so
        join public.teams t on t.id = so.team_id
        cross join lateral (select case when p_award = 'gm_of_year' then t.gm_profile_id else t.owner_profile_id end as pid) x
        join public.profiles p on p.id = x.pid
        left join rec rc on rc.tid = so.team_id
        left join tr on tr.tid = so.team_id
       where not coalesce(p.banned, false)
       order by 1;

  elsif p_award = 'most_improved' then
    /* the biggest gain over the player's own previous season at the same position group, by the Three Stars score per game;
       at least six games in that group last season, and this season's playoff floor in it. The line states the group's
       number both seasons: points a game for a skater, save percentage for a goaltender */
    select s.id into v_prev from public.seasons s where s.number = v_num - 1;
    if v_prev is null then return; end if;   -- a first season has no one to improve on
    return query
      with nw as (select l.* from public._award_lines(p_season, 'regular') l where l.lvl = 'grp'),
      main as (select distinct on (n.profile_id) n.* from nw n order by n.profile_id, n.gp desc, n.grp),
      was as (select l.* from public._award_lines(v_prev, 'regular') l where l.lvl = 'grp'),
      j as (select m.*, w.gp as wgp, w.goals as wg, w.assists as wa, w.saves as wsv, w.sa as wsa, w.star as wstar
              from main m join was w on w.profile_id = m.profile_id and w.grp = m.grp
             where w.gp >= 6 and (m.grp <> 'G' or (m.sa > 0 and w.sa > 0))
               and m.star / m.gp > w.star / w.gp
               and m.gp >= public.player_playoff_floor(p_season, m.profile_id) and public.award_eligible(p_season, m.profile_id))
      select (row_number() over (order by j.star / j.gp - j.wstar / j.wgp desc, j.star / j.gp desc, j.profile_id))::int,
             j.profile_id, j.team_id, ''::text,
             case when j.grp = 'G'
                  then trim(to_char(j.saves::numeric / j.sa, '0.999')) || ' SV%, '
                       || case when j.saves::numeric / j.sa >= j.wsv::numeric / j.wsa then 'up' else 'down' end
                       || ' from ' || trim(to_char(j.wsv::numeric / j.wsa, '0.999')) || ' in Season ' || (v_num - 1)
                  else to_char((j.goals + j.assists)::numeric / j.gp, 'FM990.00') || ' points a game, '
                       || case when (j.goals + j.assists)::numeric / j.gp >= (j.wg + j.wa)::numeric / j.wgp then 'up' else 'down' end
                       || ' from ' || to_char((j.wg + j.wa)::numeric / j.wgp, 'FM990.00') || ' in Season ' || (v_num - 1) end,
             j.gp
        from j
       order by 1;

  else
    raise exception 'awards_board: no award %', coalesce(p_award, 'null') using errcode = '22023';
  end if;
end $function$;
revoke all on function public.awards_board(uuid, text, integer) from public, anon, authenticated;

-- 8. Rule 9.2: members vote on finalists ---------------------------------------------------------------------------------------
create or replace function public._awards_finalists_on(p_season uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $$
  /* v5.83 (commissioner, 2026-12-17: "Members vote on finalists"): from Season 2 on, members vote on each voted award only
     among the three to five finalists the league office names (Rule 9.2). Season 1's vote was decided under its own rule */
  select coalesce((select s.number >= 2 from public.seasons s where s.id = p_season), false)
$$;
revoke all on function public._awards_finalists_on(uuid) from public, anon, authenticated;

create or replace function public.guard_award_ballot()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_pos text; v_team uuid; v_mine uuid[]; v_name text; v_close timestamptz; v_num int; v_label text;
begin
  if new.category not in ('mvp','best_goalie','best_defenseman','rookie_of_year') then
    raise exception 'That award is not decided by a vote (Rule 9.2).' using errcode = '22023'; end if;
  /* v465 (commissioner, 2026-11-25: "set the award announcement date to be the same date as the owner application
     deadline"): the vote closes at the next season's owner application deadline (awards_close_at), when the awards are
     decided and announced; after it no vote is cast or changed, decided or not */
  v_close := public.awards_close_at(new.season_id);
  if v_close is not null and now() >= v_close then
    select s.number into v_num from public.seasons s where s.id = new.season_id;
    /* "(Rule 9.2)", not "the awards are decided": a tie, or an award with no eligible vote, still waits for a commissioner */
    raise exception 'The Season % vote closed at % (Rule 9.2).', v_num, public._awards_close_words(v_close)
      using errcode = '22023';
  end if;
  if exists (select 1 from public.awards a where a.season_id = new.season_id and a.week is null and a.category = new.category) then
    raise exception 'That award has been decided; the vote is closed.' using errcode = '22023'; end if;
  if new.profile_id = new.voter_id then
    raise exception 'A vote for yourself is not counted (Rule 9.2).' using errcode = '22023'; end if;
  /* v5.83 (Rule 9.2, commissioner 2026-12-17: "Members vote on finalists"): from Season 2 on the vote on an award opens
     when the league office names its finalists, and a vote goes only to one of them */
  if public._awards_finalists_on(new.season_id) then
    v_label := public._award_label(new.category);
    if not exists (select 1 from public.award_picks f where f.season_id = new.season_id and f.award = 'finalist_' || new.category
                      and f.published_at is not null) then
      raise exception 'The finalists for % have not been named yet; the vote opens when they are (Rule 9.2).', v_label
        using errcode = '22023';
    end if;
  end if;
  select rs.position::text, rs.team_id into v_pos, v_team from public.roster_spots rs
   where rs.season_id = new.season_id and rs.profile_id = new.profile_id and rs.status = 'active' limit 1;
  if v_team is null then raise exception 'Only a player on a club this season can be voted for.' using errcode = '22023'; end if;
  select coalesce(gamertag, 'That player') into v_name from public.profiles where id = new.profile_id;
  /* Rule 9.2.1: no vote for a member of your own club, whether you play for it or run it */
  select array_agg(distinct x) into v_mine from (
    select rs.team_id x from public.roster_spots rs where rs.season_id = new.season_id and rs.profile_id = new.voter_id and rs.status = 'active'
    union select t.id from public.teams t where new.voter_id in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id)) s;
  if v_team = any(coalesce(v_mine, '{}')) then
    raise exception '% plays for your own club; a vote goes to a player on another club (Rule 9.2).', v_name using errcode = '22023'; end if;
  if public._awards_finalists_on(new.season_id) then
    /* the finalist list settles the position and the first season: the league office named them from the games played
       (no position lock, 2026-12-17), so the roster's position is not read again */
    if not exists (select 1 from public.award_picks f where f.season_id = new.season_id and f.award = 'finalist_' || new.category
                      and f.profile_id = new.profile_id and f.published_at is not null) then
      raise exception '% is not a finalist for %; a vote goes to one of its finalists (Rule 9.2).', v_name, v_label
        using errcode = '22023';
    end if;
  else
    if new.category = 'best_goalie' and v_pos <> 'G' then
      raise exception '% is not rostered as a goaltender.', v_name using errcode = '22023'; end if;
    if new.category = 'best_defenseman' and v_pos not in ('LD','RD') then
      raise exception '% is not rostered as a defenseman.', v_name using errcode = '22023'; end if;
    if new.category = 'rookie_of_year' and exists (select 1 from public.roster_spots rs join public.seasons s on s.id = rs.season_id
         where rs.profile_id = new.profile_id and s.number < (select number from public.seasons where id = new.season_id)) then
      raise exception '% is not in their first CGHL season (Rule 9.1).', v_name using errcode = '22023'; end if;
  end if;
  new.updated_at := now();
  return new;
end $function$;

create or replace function public._award_leaders(p_season uuid, p_category text)
 returns table(profile_id uuid, votes integer)
 language sql
 stable security definer
 set search_path to ''
as $function$
  /* v465: the playoff-eligible players (award_eligible, Rule 9.3; v3.60 Q37: votes for anyone else are not counted) with
     the most votes for one award: more than one when tied at the top, none when no vote names an eligible player. The
     ONE reading: _finalize_season_award decides from it and close_season_awards leaves a tie or an empty vote to a
     commissioner by it.
     v5.83 (Rule 9.2, commissioner 2026-12-17: "Members vote on finalists"): from Season 2 on a vote counts only for a
     finalist the league office named */
  with t as (
    select b.profile_id, count(*)::int n
      from public.award_ballots b
     where b.season_id = p_season and b.category = p_category and public.award_eligible(p_season, b.profile_id)
       and (not public._awards_finalists_on(p_season)
            or exists (select 1 from public.award_picks f where f.season_id = p_season and f.award = 'finalist_' || p_category
                          and f.profile_id = b.profile_id and f.published_at is not null))
     group by b.profile_id)
  select t.profile_id, t.n from t where t.n = (select max(t2.n) from t t2)
$function$;

create or replace function public._finalize_season_award(p_season uuid, p_category text, p_winner uuid, p_by text)
 returns text
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_winner uuid; v_ties int; v_name text; v_team uuid; v_label text; v_close timestamptz; v_num int; v_club text; v_line text;
begin
  /* v465: moved out of finalize_season_award with its rules and its words unchanged, so the commissioner's Finalize
     (p_by 'commissioner') and the vote's close (p_by 'close', close_season_awards) write the same winner, awards row, news
     story and audit row. Returns the winner's name; null when the close finds the award already decided; a commissioner
     is refused a decided award. */
  if p_by is null or p_by not in ('commissioner', 'close') then
    raise exception '_finalize_season_award: p_by is commissioner or close, not %', coalesce(p_by, 'null');
  end if;
  if p_category not in ('mvp','best_goalie','best_defenseman','rookie_of_year') then
    raise exception 'Unknown award category: %', p_category;
  end if;
  /* v465 (Rule 9.2): no award is decided before its vote closes, by the close or by a commissioner. A season with no next
     owner deadline yet has no close, so nothing decides it yet; the refusal says when the vote closes */
  select s.number into v_num from public.seasons s where s.id = p_season;
  if v_num is null then raise exception 'No such season.' using errcode = '22023'; end if;
  v_close := public.awards_close_at(p_season);
  if v_close is null then
    raise exception 'The Season % vote closes when Season % owner applications close, and that deadline is not set yet; no award is decided before then (Rule 9.2).',
      v_num, v_num + 1 using errcode = '22023';
  end if;
  if now() < v_close then
    raise exception 'The Season % vote closes at %; no award is decided before then (Rule 9.2).', v_num, public._awards_close_words(v_close)
      using errcode = '22023';
  end if;
  /* one decision of one award at a time, and once: a commissioner's Finalize and a close run at the same moment queue
     here. Whoever comes second finds the award decided: the close leaves it (null), a commissioner is refused, so a
     Finalize pressed on a page painted before the close's run never posts a second news story */
  perform pg_advisory_xact_lock(hashtext('award ' || p_season::text || ' ' || p_category));
  if exists (select 1 from public.awards a where a.season_id = p_season and a.week is null and a.category = p_category) then
    if p_by = 'close' then return null; end if;
    raise exception 'That award has been decided.' using errcode = '22023';
  end if;
  /* v3.60 (Q37): only a playoff-eligible player can win (award_eligible); votes for anyone else are
     not counted. The commissioner picks only to break a tie among the leaders. */
  select count(*) into v_ties from public._award_leaders(p_season, p_category);
  if v_ties = 0 then raise exception 'No votes for an eligible player in % yet.', p_category; end if;
  if v_ties > 1 then
    if p_winner is null or p_winner not in (select l.profile_id from public._award_leaders(p_season, p_category) l) then
      raise exception 'The % vote is tied at the top; pick one of the tied players to break it.', p_category;
    end if;
    v_winner := p_winner;
  else
    select l.profile_id into v_winner from public._award_leaders(p_season, p_category) l;
    if p_winner is not null and p_winner <> v_winner then
      raise exception 'The winner is the eligible player with the most votes; a commissioner picks only to break a tie.';
    end if;
  end if;
  select coalesce(nullif(p.gamertag,''),'a player') into v_name from public.profiles p where p.id = v_winner;
  select rs.team_id into v_team from public.roster_spots rs
    where rs.season_id = p_season and rs.profile_id = v_winner limit 1;
  select t.name into v_club from public.teams t where t.id = v_team;
  /* v5.83: the winner's regular-season line, at the award's position group (a goaltender's for Best Goaltender, a
     defenseman's for Best Defenseman), else the group they played most */
  select public._award_line(x.grp, x.gp, x.goals, x.assists, x.pm, x.saves, x.sa) into v_line
    from public._award_lines(p_season, 'regular') x
   where x.profile_id = v_winner and x.lvl = 'grp'
   order by (x.grp = case p_category when 'best_goalie' then 'G' when 'best_defenseman' then 'D' else x.grp end) desc, x.gp desc, x.grp
   limit 1;
  insert into public.awards (season_id, week, category, profile_id, team_id, stat_line, decided_by)
    values (p_season, null, p_category, v_winner, v_team, v_line, 'ballot')
    on conflict (season_id, week, category) do update
      set profile_id = excluded.profile_id, team_id = excluded.team_id, stat_line = excluded.stat_line, decided_by = 'ballot';
  v_label := public._award_label(p_category);
  /* v5.83 (commissioner, 2026-12-17: "Just list the awarded players and their stats"): the story is the winner and their
     line (it said who decided and where the hardware lives) */
  perform public._awards_news(p_season, v_name || ' named ' || v_label,
    array[v_name || coalesce(' (' || v_club || ')', '') || coalesce(', ' || v_line, '') || '.']);
  perform public.log_admin_action('award_finalized','award',p_category,
    jsonb_build_object('winner',v_name,'season',p_season,'by',p_by));
  return v_name;
end $function$;

-- 10. the desk's read ------------------------------------------------------------------------------------------------------
create or replace function public._awards_cands(p_season uuid, p_award text, p_period integer, p_top integer)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $$
  /* v5.83: an award's first p_top candidates (per slot for the All-CGHL teams, twice as many on defense, where each team
     has two), as the desk shows them. club is the club's name as a story names it (award_publish: "<player> (<club>)"), so
     the desk's Publish sheet shows the story word for word */
  select coalesce(jsonb_agg(jsonb_build_object('place', b.place, 'profile_id', b.profile_id,
           'tag', coalesce(nullif(p.gamertag, ''), 'a player'), 'team', t.code, 'club', t.name, 'slot', nullif(b.slot, ''),
           'stat_line', b.stat_line, 'gp', b.gp) order by b.slot, b.place), '[]'::jsonb)
    from public.awards_board(p_season, p_award, p_period) b
    left join public.profiles p on p.id = b.profile_id
    left join public.teams t on t.id = b.team_id
   where p_top is null or b.place <= p_top * case when b.slot = 'D' then 2 else 1 end
$$;
revoke all on function public._awards_cands(uuid, text, integer, integer) from public, anon, authenticated;

create or replace function public._awards_picks(p_season uuid, p_award text, p_period integer)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $$
  /* v5.83: an award's picks as the desk shows them: who, the line, the place on the board, who picked and when */
  select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'profile_id', k.profile_id, 'tag', coalesce(nullif(p.gamertag, ''), 'a player'),
           'team', t.code, 'club', t.name, 'slot', nullif(k.slot, ''), 'stat_line', k.stat_line, 'place', k.place, 'picked_at', k.picked_at,
           'by', coalesce(nullif(b.gamertag, ''), 'a member of the league office'), 'published_at', k.published_at)
           order by k.slot, k.place nulls last, k.picked_at), '[]'::jsonb)
    from public.award_picks k
    left join public.profiles p on p.id = k.profile_id
    left join public.profiles b on b.id = k.picked_by
    left join public.teams t on t.id = k.team_id
   where k.season_id = p_season and k.award = p_award and k.period is not distinct from p_period
$$;
revoke all on function public._awards_picks(uuid, text, integer) from public, anon, authenticated;

create or replace function public.awards_desk(p_season uuid default null)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
  v_sid uuid; s record; w record; m record; a record; v_ready timestamp; v_dead timestamp; v_minted boolean;
  v_weeks jsonb := '[]'::jsonb; v_months jsonb := '[]'::jsonb; v_awards jsonb := '[]'::jsonb; v_groups jsonb;
  v_reg boolean; v_champ boolean; v_close timestamptz; v_ready_ok boolean; v_why text; v_pub timestamptz;
begin
  /* v5.83: the Awards desk's one read, for the commissioners and the Statistics and imports committee manager only
     (awards_desk_may). Players of the Week by week, Player of the Month by month, then each season award: its first
     candidates, its picks, whether it is published and, when it cannot be published yet, why */
  if not public.awards_desk_may() then
    raise exception 'Only a commissioner or the Statistics and imports committee manager may open the Awards desk.' using errcode = '42501';
  end if;
  v_sid := coalesce(p_season, public.current_season_id());
  select * into s from public.seasons where id = v_sid;
  if s.id is null then raise exception 'No such season.' using errcode = '22023'; end if;
  v_reg := public._awards_regular_done(v_sid);
  v_champ := exists (select 1 from public.awards x where x.season_id = v_sid and x.category = 'champion');
  v_close := public.awards_close_at(v_sid);

  /* the weeks that have begun; candidates once the week's last game has ended. Monday names the week at the first
     weekly-potw run (Mondays 15:00 UTC, 10 AM ET in the season's months) at least twelve hours after its last puck drop.
     shortcut: the run is at 15:00 UTC, 11 AM ET once daylight time starts (the second Sunday of March), when a regular
     season first runs past that Sunday (Season 2's last regular game is February 5, 2027) */
  for w in
    select g.week, max(g.scheduled_at) as last_at, public._awards_week_done(v_sid, g.week) as done
      from public.games g
     where g.season_id = v_sid and g.stage = 'regular' and g.week is not null
     group by g.week
    having min(g.scheduled_at) <= now()
     order by g.week
  loop
    v_minted := exists (select 1 from public.awards x where x.season_id = v_sid and x.week = w.week and x.category like 'potw\_%');
    v_ready := (w.last_at + interval '12 hours') at time zone 'UTC';
    v_dead := date_trunc('week', v_ready) + interval '15 hours';
    if v_dead <= v_ready then v_dead := v_dead + interval '7 days'; end if;
    select coalesce(jsonb_agg(jsonb_build_object('award', c.cat,
             'candidates', case when w.done then public._awards_cands(v_sid, c.cat, w.week, 5) else '[]'::jsonb end,
             'picks', public._awards_picks(v_sid, c.cat, w.week),
             'winner', (select jsonb_build_object('profile_id', x.profile_id, 'tag', coalesce(nullif(p.gamertag, ''), 'a player'),
                                 'team', t.code, 'club', t.name, 'stat_line', x.stat_line, 'decided_by', x.decided_by)
                          from public.awards x left join public.profiles p on p.id = x.profile_id left join public.teams t on t.id = x.team_id
                         where x.season_id = v_sid and x.week = w.week and x.category = c.cat))
             order by c.ord), '[]'::jsonb)
      into v_groups
      from (values (1, 'potw_forward'), (2, 'potw_defense'), (3, 'potw_goalie')) c(ord, cat);
    v_weeks := v_weeks || jsonb_build_array(jsonb_build_object('week', w.week, 'done', w.done, 'named', v_minted,
                 'names_at', v_dead at time zone 'UTC', 'groups', v_groups));
  end loop;

  /* the months that have begun (Eastern); candidates once the month's last game has ended */
  for m in
    select extract(month from g.scheduled_at at time zone 'America/New_York')::int as mo,
           min(g.scheduled_at) as first_at
      from public.games g
     where g.season_id = v_sid and g.stage = 'regular'
     group by 1
    having min(g.scheduled_at) <= now()
     order by min(g.scheduled_at)
  loop
    select x.done into v_ready_ok from public._awards_month(v_sid, m.mo) x;
    v_months := v_months || jsonb_build_array(jsonb_build_object('month', m.mo,
                  'label', trim(to_char(make_date(2000, m.mo, 1), 'FMMonth')), 'done', coalesce(v_ready_ok, false),
                  'candidates', case when coalesce(v_ready_ok, false) then public._awards_cands(v_sid, 'potm', m.mo, 5) else '[]'::jsonb end,
                  'picks', public._awards_picks(v_sid, 'potm', m.mo),
                  'winner', (select jsonb_build_object('profile_id', x.profile_id, 'tag', coalesce(nullif(p.gamertag, ''), 'a player'),
                                      'team', t.code, 'club', t.name, 'stat_line', x.stat_line, 'decided_by', x.decided_by)
                               from public.awards x left join public.profiles p on p.id = x.profile_id left join public.teams t on t.id = x.team_id
                              where x.season_id = v_sid and x.week is null and x.category = 'potm_' || m.mo)));
  end loop;

  /* the season awards, in the order the desk lists them */
  for a in
    select * from (values (1, 'finalist_mvp', 'finalists', 'Most Valuable Player'),
                          (2, 'finalist_best_goalie', 'finalists', 'Best Goaltender'),
                          (3, 'finalist_best_defenseman', 'finalists', 'Best Defenseman'),
                          (4, 'finalist_rookie_of_year', 'finalists', 'Rookie of the Year'),
                          (5, 'all_cghl', 'teams', 'All-CGHL Teams'),
                          (6, 'playoff_mvp', 'single', 'Playoff MVP'),
                          (7, 'gm_of_year', 'single', 'GM of the Year'),
                          (8, 'owner_of_year', 'single', 'Owner of the Year'),
                          (9, 'most_improved', 'single', 'Most Improved Player')) x(ord, award, kind, label)
     order by x.ord
  loop
    v_why := null;
    if a.award = 'playoff_mvp' then
      v_ready_ok := v_champ;
      if not v_ready_ok then v_why := 'The Playoff MVP can be published once the final is decided.'; end if;
    else
      v_ready_ok := v_reg;
      if not v_ready_ok then
        v_why := case a.kind when 'finalists' then 'Finalists can be named once the regular season''s last game is final.'
                             else 'This award can be published once the regular season''s last game is final.' end;
      end if;
    end if;
    if a.kind = 'finalists' then
      if exists (select 1 from public.awards x where x.season_id = v_sid and x.week is null and x.category = substr(a.award, 10)) then
        v_ready_ok := false; v_why := 'The award has been decided.';
      elsif v_close is not null and now() >= v_close then
        v_ready_ok := false; v_why := 'The vote has closed (Rule 9.2).';
      end if;
    end if;
    select max(k.published_at) into v_pub from public.award_picks k where k.season_id = v_sid and k.award = a.award;
    v_awards := v_awards || jsonb_build_array(jsonb_build_object('award', a.award, 'kind', a.kind, 'label', a.label,
                  'candidates', public._awards_cands(v_sid, a.award, null, case a.kind when 'finalists' then 10 when 'teams' then 6 else 5 end),
                  'winner', (select jsonb_build_object('profile_id', x.profile_id, 'tag', coalesce(nullif(p.gamertag, ''), 'a player'),
                                      'team', t.code, 'club', t.name, 'stat_line', x.stat_line, 'decided_by', x.decided_by)
                               from public.awards x left join public.profiles p on p.id = x.profile_id left join public.teams t on t.id = x.team_id
                              where x.season_id = v_sid and x.week is null
                                and x.category = case when a.kind = 'finalists' then substr(a.award, 10) else a.award end),
                  'picks', public._awards_picks(v_sid, a.award, null),
                  'published_at', v_pub, 'ready', v_ready_ok and v_pub is null, 'why_not', v_why,
                  'finalists_on', a.kind <> 'finalists' or public._awards_finalists_on(v_sid)));
  end loop;

  return jsonb_build_object('season', jsonb_build_object('id', s.id, 'number', s.number, 'name', s.name),
           'regular_done', v_reg, 'champion', v_champ, 'vote_closes_at', v_close,
           'weeks', v_weeks, 'months', v_months, 'awards', v_awards);
end $function$;
revoke all on function public.awards_desk(uuid) from public, anon, authenticated;
grant execute on function public.awards_desk(uuid) to authenticated, service_role;

-- 10. the desk's writes -----------------------------------------------------------------------------------------------------
create or replace function public.award_pick(p_season uuid, p_award text, p_period integer default null, p_slot text default '',
                                             p_profile uuid default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_num int; v_pos text; v_slot text := coalesce(p_slot, ''); b record; v_old public.award_picks; v_new uuid; v_cnt int;
  v_done boolean; v_tag text; v_other text;
begin
  /* v5.83: record a pick on the Awards desk (Rules 9.1, 9.2, 9.4). A pick is private until it is published (award_publish)
     or, for Players of the Week, until Monday names the week (compute_potw). It replaces the award's earlier pick (or adds a
     finalist, up to five) and returns the pick and what it replaced, so the desk can offer Undo */
  if not public.awards_desk_may() then
    raise exception 'Only a commissioner or the Statistics and imports committee manager picks awards.' using errcode = '42501';
  end if;
  if p_season is null or p_award is null or p_profile is null then
    raise exception 'A season, an award and a player are required.' using errcode = '22023';
  end if;
  select s.number into v_num from public.seasons s where s.id = p_season;
  if v_num is null then raise exception 'No such season.' using errcode = '22023'; end if;
  if p_award = 'all_cghl' then
    v_pos := case when v_slot ~ '^[12](LW|C|RW|G)$' then substr(v_slot, 2) when v_slot ~ '^[12]D[12]$' then 'D' end;
    if v_pos is null then raise exception 'Pick a place on the First or Second Team.' using errcode = '22023'; end if;
  elsif v_slot <> '' then
    raise exception 'Only the All-CGHL Teams have places.' using errcode = '22023';
  end if;
  if p_award like 'potw\_%' or p_award = 'potm' then
    if p_period is null then raise exception 'Name the week or the month.' using errcode = '22023'; end if;
  elsif p_period is not null then
    raise exception 'Only Players of the Week and the Player of the Month have a week or a month.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('award_pick ' || p_season::text || ' ' || p_award || ' ' || coalesce(p_period, 0)));

  /* closed: a named week, a published award, a named finalist list */
  if p_award like 'potw\_%' then
    if exists (select 1 from public.awards x where x.season_id = p_season and x.week = p_period and x.category like 'potw\_%') then
      raise exception 'Week %''s Players of the Week have been named; they are on the record now.', p_period using errcode = '22023';
    end if;
    if not public._awards_week_done(p_season, p_period) then
      raise exception 'Week % is still being played; its candidates appear once its last game ends.', p_period using errcode = '22023';
    end if;
  elsif p_award = 'potm' then
    select x.done into v_done from public._awards_month(p_season, p_period) x;
    if not coalesce(v_done, false) then
      raise exception 'That month is still being played; its candidates appear once its last game ends.' using errcode = '22023';
    end if;
  end if;
  if exists (select 1 from public.award_picks k where k.season_id = p_season and k.award = p_award
                and k.period is not distinct from p_period and k.published_at is not null
                and (p_award like 'finalist\_%' or k.slot = v_slot)) then
    raise exception '%', case when p_award like 'finalist\_%' then 'These finalists have been named; the list is closed.'
                             else 'That award has been published; it is on the record now.' end using errcode = '22023';
  end if;

  /* the player must be on the award's board (eligible, enough games, the position played) */
  select x.* into b from public.awards_board(p_season, p_award, p_period) x
   where x.profile_id = p_profile and (v_pos is null or x.slot = v_pos) limit 1;
  select coalesce(nullif(p.gamertag, ''), 'That player') into v_tag from public.profiles p where p.id = p_profile;
  if b.profile_id is null then
    raise exception '% is not among the eligible candidates for this award.', coalesce(v_tag, 'That player') using errcode = '22023';
  end if;
  /* Rule 9.1 (commissioner, 2026-12-17: "The top 5 per position show once the week's last game ends"): a Player of the Week
     is chosen from the position's five highest-ranked players, the five the desk shows */
  if p_award like 'potw\_%' and b.place > 5 then
    raise exception '% is not among the five highest-ranked players at that position this week (Rule 9.1).', coalesce(v_tag, 'That player')
      using errcode = '22023';
  end if;

  if p_award like 'finalist\_%' then
    if exists (select 1 from public.award_picks k where k.season_id = p_season and k.award = p_award and k.profile_id = p_profile) then
      raise exception '% is already a finalist.', v_tag using errcode = '22023';
    end if;
    select count(*) into v_cnt from public.award_picks k where k.season_id = p_season and k.award = p_award;
    if v_cnt >= 5 then raise exception 'An award has at most five finalists; take one off first (Rule 9.2).' using errcode = '22023'; end if;
  elsif p_award = 'all_cghl' then
    select k.slot into v_other from public.award_picks k
     where k.season_id = p_season and k.award = 'all_cghl' and k.profile_id = p_profile and k.slot <> v_slot;
    if v_other is not null then
      raise exception '% is already on the % Team; take them off there first.', v_tag,
        case when left(v_other, 1) = '1' then 'First' else 'Second' end using errcode = '22023';
    end if;
    select * into v_old from public.award_picks k where k.season_id = p_season and k.award = 'all_cghl' and k.slot = v_slot for update;
  else
    select * into v_old from public.award_picks k
     where k.season_id = p_season and k.award = p_award and k.period is not distinct from p_period and k.slot = '' for update;
  end if;
  if v_old.id is not null and v_old.profile_id = p_profile then
    return jsonb_build_object('id', v_old.id, 'replaced', null, 'unchanged', true);
  end if;
  if v_old.id is not null then delete from public.award_picks where id = v_old.id; end if;
  insert into public.award_picks (season_id, award, period, slot, profile_id, team_id, stat_line, place, picked_by)
    values (p_season, p_award, p_period, v_slot, p_profile, b.team_id, b.stat_line, b.place, (select auth.uid()))
    returning id into v_new;
  perform public.log_admin_action('award_pick', 'award', p_award,
    jsonb_build_object('season', p_season, 'period', p_period, 'slot', nullif(v_slot, ''), 'profile', p_profile, 'player', v_tag,
                       'place', b.place, 'replaced', v_old.profile_id));
  return jsonb_build_object('id', v_new, 'unchanged', false,
           'replaced', case when v_old.id is null then null
                            else jsonb_build_object('profile_id', v_old.profile_id, 'slot', nullif(v_old.slot, '')) end);
end $function$;
revoke all on function public.award_pick(uuid, text, integer, text, uuid) from public, anon, authenticated;
grant execute on function public.award_pick(uuid, text, integer, text, uuid) to authenticated, service_role;

create or replace function public.award_unpick(p_pick uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v public.award_picks;
begin
  /* v5.83: take a pick off the Awards desk before it is published (the desk's Undo, and taking a finalist off). A
     published award, and a pick of a week Monday has named, are on the record and stay */
  if not public.awards_desk_may() then
    raise exception 'Only a commissioner or the Statistics and imports committee manager takes back an award pick.' using errcode = '42501';
  end if;
  select * into v from public.award_picks k where k.id = p_pick;
  if v.id is null then raise exception 'That pick is no longer on the desk.' using errcode = 'P0002'; end if;
  /* the award's one lock (award_pick, award_publish, compute_potw), then the pick as it stands after any of them */
  perform pg_advisory_xact_lock(hashtext('award_pick ' || v.season_id::text || ' ' || v.award || ' ' || coalesce(v.period, 0)));
  select * into v from public.award_picks k where k.id = p_pick for update;
  if v.id is null then raise exception 'That pick is no longer on the desk.' using errcode = 'P0002'; end if;
  if v.published_at is not null then
    raise exception 'A published award is on the record and cannot be taken back here.' using errcode = '22023';
  end if;
  if v.award like 'potw\_%' and exists (select 1 from public.awards x where x.season_id = v.season_id and x.week = v.period
                                           and x.category like 'potw\_%') then
    raise exception 'Week %''s Players of the Week have been named; they are on the record now.', v.period using errcode = '22023';
  end if;
  delete from public.award_picks where id = v.id;
  perform public.log_admin_action('award_unpick', 'award', v.award,
    jsonb_build_object('season', v.season_id, 'period', v.period, 'slot', nullif(v.slot, ''), 'profile', v.profile_id, 'place', v.place));
  return jsonb_build_object('season_id', v.season_id, 'award', v.award, 'period', v.period, 'slot', v.slot, 'profile_id', v.profile_id);
end $function$;
revoke all on function public.award_unpick(uuid) from public, anon, authenticated;
grant execute on function public.award_unpick(uuid) to authenticated, service_role;

create or replace function public.award_publish(p_season uuid, p_award text, p_period integer default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_num int; v_label text; v_close timestamptz; k record; v_n int; v_lines text[] := '{}'; v_lines2 text[] := '{}';
  v_cat text; v_tag text; v_title text; v_titles jsonb := '[]'::jsonb; v_done boolean; v_line text;
begin
  /* v5.83 (commissioner, 2026-12-17: "A but it is posted on the site and in #news"): publish an award the desk has picked.
     Each pick is read against the award's board once more (a suspension or a correction may have moved it), the awards
     are written (decided_by 'office'; named finalists write none, the vote decides those) and the story goes on the site
     and in #news: its title and one line per player (_awards_news). Published is final; the desk shows the exact story
     before this runs */
  if not public.awards_desk_may() then
    raise exception 'Only a commissioner or the Statistics and imports committee manager publishes awards.' using errcode = '42501';
  end if;
  select s.number into v_num from public.seasons s where s.id = p_season;
  if v_num is null then raise exception 'No such season.' using errcode = '22023'; end if;
  if p_award like 'potw\_%' then
    raise exception 'Players of the Week are named every Monday at 10 AM ET, from the desk''s picks; there is nothing to publish.' using errcode = '22023';
  end if;
  if p_award is null or p_award not in ('potm', 'finalist_mvp', 'finalist_best_goalie', 'finalist_best_defenseman',
                     'finalist_rookie_of_year', 'all_cghl', 'playoff_mvp', 'gm_of_year', 'owner_of_year', 'most_improved') then
    raise exception 'No award %.', coalesce(p_award, 'null') using errcode = '22023';
  end if;
  if (p_award = 'potm') <> (p_period is not null) then
    raise exception 'Only the Player of the Month has a month, and it needs one.' using errcode = '22023';
  end if;
  /* the award's one lock: award_pick, award_unpick and this queue on it, so no pick changes while it publishes */
  perform pg_advisory_xact_lock(hashtext('award_pick ' || p_season::text || ' ' || p_award || ' ' || coalesce(p_period, 0)));

  /* when */
  if p_award = 'potm' then
    select x.done into v_done from public._awards_month(p_season, p_period) x;
    if not coalesce(v_done, false) then raise exception 'That month is still being played.' using errcode = '22023'; end if;
  elsif p_award = 'playoff_mvp' then
    if not exists (select 1 from public.awards x where x.season_id = p_season and x.category = 'champion') then
      raise exception 'The Playoff MVP can be published once the final is decided.' using errcode = '22023';
    end if;
  elsif not public._awards_regular_done(p_season) then
    raise exception 'This can be published once the regular season''s last game is final.' using errcode = '22023';
  end if;
  if p_award like 'finalist\_%' then
    if not public._awards_finalists_on(p_season) then
      raise exception 'Season % voted without finalists (Rule 9.2).', v_num using errcode = '22023';
    end if;
    if exists (select 1 from public.awards x where x.season_id = p_season and x.week is null and x.category = substr(p_award, 10)) then
      raise exception 'That award has been decided.' using errcode = '22023';
    end if;
    v_close := public.awards_close_at(p_season);
    if v_close is not null and now() >= v_close then
      raise exception 'The Season % vote has closed (Rule 9.2).', v_num using errcode = '22023';
    end if;
  end if;

  /* what */
  if exists (select 1 from public.award_picks k2 where k2.season_id = p_season and k2.award = p_award
                and k2.period is not distinct from p_period and k2.published_at is not null) then
    raise exception 'That award has been published.' using errcode = '22023';
  end if;
  select count(*) into v_n from public.award_picks k2
   where k2.season_id = p_season and k2.award = p_award and k2.period is not distinct from p_period;
  if p_award like 'finalist\_%' then
    if v_n < 3 or v_n > 5 then raise exception 'Name three to five finalists first (Rule 9.2); % picked.', v_n using errcode = '22023'; end if;
  elsif p_award = 'all_cghl' then
    if v_n <> 12 then raise exception 'Fill all twelve places on the two teams first; % filled.', v_n using errcode = '22023'; end if;
  elsif v_n <> 1 then
    raise exception 'Pick the winner first.' using errcode = '22023';
  end if;

  v_label := case p_award when 'potm' then 'Player of the Month for ' || trim(to_char(make_date(2000, p_period, 1), 'FMMonth'))
                          when 'playoff_mvp' then 'Playoff MVP' when 'gm_of_year' then 'GM of the Year'
                          when 'owner_of_year' then 'Owner of the Year' when 'most_improved' then 'Most Improved Player'
                          when 'all_cghl' then 'the All-CGHL Teams'
                          else public._award_label(substr(p_award, 10)) end;

  /* each pick against the board, read once: the line, the club and the place are refreshed; a pick no longer on the
     board (a correction, a suspension) stops the publish so the desk can pick again */
  for k in
    with bd as materialized (select * from public.awards_board(p_season, p_award, p_period)),
    pk as (select kk.id, kk.profile_id,
                  case when kk.award = 'all_cghl' then regexp_replace(substr(kk.slot, 2), '[12]$', '') end as spos
             from public.award_picks kk
            where kk.season_id = p_season and kk.award = p_award and kk.period is not distinct from p_period)
    select pk.id, pk.profile_id, bd.place, bd.team_id, bd.stat_line, coalesce(nullif(pr.gamertag, ''), 'A player') as tag
      from pk
      left join bd on bd.profile_id = pk.profile_id and (pk.spos is null or bd.slot = pk.spos)
      left join public.profiles pr on pr.id = pk.profile_id
  loop
    if k.place is null then
      raise exception '% is no longer an eligible candidate for %; pick again.', k.tag, v_label using errcode = '22023';
    end if;
    update public.award_picks set stat_line = k.stat_line, team_id = k.team_id, place = k.place where id = k.id;
  end loop;

  /* the awards and the story's lines: the teams in rink order (LW, C, RW, D, D, G: CG.POS_RANK's), finalists by name, so
     the list ranks no one ahead of a vote */
  for k in
    select kk.profile_id, kk.slot, kk.team_id, kk.stat_line, coalesce(nullif(p.gamertag, ''), 'a player') as tag, t.name as club
      from public.award_picks kk
      left join public.profiles p on p.id = kk.profile_id
      left join public.teams t on t.id = kk.team_id
     where kk.season_id = p_season and kk.award = p_award and kk.period is not distinct from p_period
     order by array_position(array['1LW', '1C', '1RW', '1D1', '1D2', '1G', '2LW', '2C', '2RW', '2D1', '2D2', '2G'], kk.slot) nulls first,
              lower(coalesce(p.gamertag, '')), kk.place
  loop
    v_line := k.tag || coalesce(' (' || k.club || ')', '') || ', ' || k.stat_line || '.';
    if p_award = 'all_cghl' then
      v_line := regexp_replace(substr(k.slot, 2), '[12]$', '') || ' ' || v_line;
      if left(k.slot, 1) = '1' then v_lines := v_lines || v_line; else v_lines2 := v_lines2 || v_line; end if;
    else
      v_lines := v_lines || v_line;
    end if;
    if p_award not like 'finalist\_%' then
      v_cat := case when p_award = 'potm' then 'potm_' || p_period
                    when p_award = 'all_cghl' then 'all_cghl_' || left(k.slot, 1) || '_' || lower(substr(k.slot, 2))
                    else p_award end;
      if exists (select 1 from public.awards x where x.season_id = p_season and x.week is null and x.category = v_cat) then
        raise exception 'That award is already on the record.' using errcode = '22023';
      end if;
      insert into public.awards (season_id, week, category, profile_id, team_id, stat_line, decided_by)
        values (p_season, null, v_cat, k.profile_id, k.team_id, k.stat_line, 'office');
    end if;
    v_tag := k.tag;
  end loop;
  update public.award_picks set published_at = now()
   where season_id = p_season and award = p_award and period is not distinct from p_period;

  /* the story (commissioner, 2026-12-17: "Just list the awarded players and their stats") */
  if p_award like 'finalist\_%' then
    v_title := 'Season ' || v_num || ' ' || v_label || ' finalists';
    perform public._awards_news(p_season, v_title, v_lines);
    v_titles := v_titles || jsonb_build_array(v_title);
  elsif p_award = 'all_cghl' then
    v_title := 'All-CGHL First Team: Season ' || v_num;
    perform public._awards_news(p_season, v_title, v_lines);
    v_titles := v_titles || jsonb_build_array(v_title);
    v_title := 'All-CGHL Second Team: Season ' || v_num;
    perform public._awards_news(p_season, v_title, v_lines2);
    v_titles := v_titles || jsonb_build_array(v_title);
  else
    v_title := v_tag || ' named ' || v_label;
    perform public._awards_news(p_season, v_title, v_lines);
    v_titles := v_titles || jsonb_build_array(v_title);
  end if;
  perform public.log_admin_action('award_publish', 'award', p_award,
    jsonb_build_object('season', p_season, 'period', p_period, 'picks', v_n, 'stories', v_titles));
  return jsonb_build_object('published', v_n, 'stories', v_titles);
end $function$;
revoke all on function public.award_publish(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.award_publish(uuid, text, integer) to authenticated, service_role;

-- 11. the honors list carries the named finalists ------------------------------------------------------------------------------
do $patch$
declare d text; a_old text; a_new text; n int;
begin
  d := pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure);
  a_old := E'           from public.awards w\n'
        || E'           left join public.seasons ws on ws.id = w.season_id\n'
        || E'           left join public.teams wt on wt.id = w.team_id))\n';
  n := (length(d) - length(replace(d, a_old, ''))) / length(a_old);
  if n <> 1 then raise exception 'v5.83 awards desk: the s2_league honors anchor matched % times, expected exactly 1', n; end if;
  a_new := E'           from public.awards w\n'
        || E'           left join public.seasons ws on ws.id = w.season_id\n'
        || E'           left join public.teams wt on wt.id = w.team_id)\n'
        || E'         /* v5.83 (Rule 9.2, commissioner 2026-12-17: "Members vote on finalists"): the finalists the league office has\n'
        || E'            named, one row each, category finalist_<award>, in the board''s order (place); every reader of this list\n'
        || E'            takes the categories it knows, and the ballot offers only these from Season 2 on. Published picks only */\n'
        || E'         || (select coalesce(jsonb_agg(jsonb_build_object(''id'', f.id, ''season'', fs.number, ''week'', null,\n'
        || E'                  ''category'', f.award, ''profile_id'', f.profile_id, ''team'', ft.code, ''team_id'', f.team_id,\n'
        || E'                  ''stat_line'', f.stat_line, ''created_at'', f.published_at, ''place'', f.place)\n'
        || E'                  order by fs.number, f.award, f.place nulls last, f.id), ''[]''::jsonb)\n'
        || E'           from public.award_picks f\n'
        || E'           join public.seasons fs on fs.id = f.season_id\n'
        || E'           left join public.teams ft on ft.id = f.team_id\n'
        || E'          where f.award like ''finalist\\_%'' and f.published_at is not null))\n';
  execute replace(d, a_old, a_new);
end $patch$;

-- 12. member deletion: the picks are history -------------------------------------------------------------------------------
do $patch$
declare d text; a_old text; a_new text; n int;
begin
  d := pg_get_functiondef('public.office_delete_member(uuid,text,text)'::regprocedure);
  a_old := $a$'award_ballots.profile_id', 'award_ballots.voter_id', 'awards.profile_id', 'ban_events.profile_id',$a$;
  n := (length(d) - length(replace(d, a_old, ''))) / length(a_old);
  if n <> 1 then raise exception 'v5.83 awards desk: the office_delete_member history anchor matched % times, expected exactly 1', n; end if;
  a_new := $a$'award_ballots.profile_id', 'award_ballots.voter_id', 'award_picks.picked_by', 'award_picks.profile_id', 'awards.profile_id', 'ban_events.profile_id',$a$;
  execute replace(d, a_old, a_new);
end $patch$;

-- 13. self-checks ---------------------------------------------------------------------------------------------------------------
do $check$
declare d text;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.award_picks'::regclass) then
    raise exception 'v5.83 check: award_picks has no row level security';
  end if;
  if has_column_privilege('anon', 'public.award_picks', 'picked_by', 'SELECT') or has_column_privilege('authenticated', 'public.award_picks', 'picked_by', 'SELECT')
     or has_table_privilege('authenticated', 'public.award_picks', 'INSERT') or has_table_privilege('authenticated', 'public.award_picks', 'UPDATE')
     or has_table_privilege('authenticated', 'public.award_picks', 'DELETE') or has_table_privilege('anon', 'public.award_picks', 'INSERT') then
    raise exception 'v5.83 check: award_picks grants more than the published columns';
  end if;
  d := pg_get_functiondef('public.post_night_recap(uuid,date)'::regprocedure);
  if position('public.star_points(' in d) = 0 or position('gs.saves * 0.25' in d) > 0 then
    raise exception 'v5.83 check: post_night_recap does not read public.star_points';
  end if;
  d := pg_get_functiondef('public.compute_potw()'::regprocedure);
  if position('public.potw_board(' in d) = 0 or position('public._awards_news(' in d) = 0 or position('Weekly honors are computed' in d) > 0 then
    raise exception 'v5.83 check: compute_potw is not the picks version';
  end if;
  if position('finalist_' in pg_get_functiondef('public.guard_award_ballot()'::regprocedure)) = 0
     or position('_awards_finalists_on' in pg_get_functiondef('public._award_leaders(uuid,text)'::regprocedure)) = 0 then
    raise exception 'v5.83 check: the ballot does not read the finalists';
  end if;
  if position('Season hardware' in pg_get_functiondef('public._finalize_season_award(uuid,text,uuid,text)'::regprocedure)) > 0 then
    raise exception 'v5.83 check: the vote''s story still says where the hardware lives';
  end if;
  if position('from public.award_picks f' in pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure)) = 0 then
    raise exception 'v5.83 check: s2_league does not carry the finalists';
  end if;
  if position('''award_picks.picked_by''' in pg_get_functiondef('public.office_delete_member(uuid,text,text)'::regprocedure)) = 0 then
    raise exception 'v5.83 check: office_delete_member does not list award_picks';
  end if;
  if has_function_privilege('anon', 'public.awards_desk(uuid)', 'EXECUTE') or has_function_privilege('anon', 'public.award_pick(uuid,text,integer,text,uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.award_publish(uuid,text,integer)', 'EXECUTE') or has_function_privilege('anon', 'public.award_unpick(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.awards_desk(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.awards_board(uuid,text,integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._awards_news(uuid,text,text[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.potw_board(uuid,integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._award_lines(uuid,text,timestamptz,timestamptz,integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._awards_week_done(uuid,integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.star_points(boolean,integer,integer,integer,integer,integer,integer,integer)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.award_pick(uuid,text,integer,text,uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.award_unpick(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.award_publish(uuid,text,integer)', 'EXECUTE') then
    raise exception 'v5.83 check: the desk''s functions are granted wrongly';
  end if;
  /* the star score moved, never changed: every line on record scores the same both ways */
  if exists (select 1 from public.game_stats gs
              where public.star_points(gs.is_goalie, gs.goals, gs.assists, gs.shots, gs.hits, gs.saves, gs.goals_against, gs.shots_against)
                    is distinct from (case when gs.is_goalie then gs.saves * 0.25 + (case when gs.goals_against = 0 and gs.shots_against >= 8 then 8 else 0 end)
                                           else gs.goals * 3 + gs.assists * 2 + gs.shots * 0.2 + gs.hits * 0.2 end)) then
    raise exception 'v5.83 check: star_points scores a line differently from the night recap';
  end if;
end $check$;

-- 14. last: the locks on tables the site uses (v5.83, INCIDENT in the header) ---------------------------------------------
do $locks$
begin
  /* v5.83: the lock_timeout is set again in this statement, so it holds however the record's statements are run. Each lock
     waits at most half a second (under the 1 s deadlock_timeout, so in a deadlock this migration is the side that fails):
     a visitor's read of awards queues behind the swap for at most that long, and a longer holder fails the migration whole.
     The foreign keys come first and awards last, so no wait for the others happens while reads of awards are blocked */
  perform set_config('lock_timeout', '500ms', true);
  alter table public.award_picks
    add constraint award_picks_season_id_fkey foreign key (season_id) references public.seasons(id) on delete cascade,
    add constraint award_picks_profile_id_fkey foreign key (profile_id) references public.profiles(id),
    add constraint award_picks_team_id_fkey foreign key (team_id) references public.teams(id) on delete set null,
    add constraint award_picks_picked_by_fkey foreign key (picked_by) references public.profiles(id);
  alter table public.awards drop constraint awards_category_check,
    add constraint awards_category_check check (category = any (array['potw_skater', 'potw_forward',
    'potw_defense', 'potw_goalie', 'champion', 'mvp', 'best_goalie', 'best_defenseman', 'rookie_of_year', 'points_title',
    'goals_title', 'assists_title', 'goaltending_title',
    /* v5.83: the Awards desk (Rule 9.4). Player of the Month by month number, the All-CGHL slots in rink order */
    'potm_1', 'potm_2', 'potm_3', 'potm_4', 'potm_5', 'potm_6', 'potm_7', 'potm_8', 'potm_9', 'potm_10', 'potm_11', 'potm_12',
    'playoff_mvp', 'gm_of_year', 'owner_of_year', 'most_improved',
    'all_cghl_1_lw', 'all_cghl_1_c', 'all_cghl_1_rw', 'all_cghl_1_d1', 'all_cghl_1_d2', 'all_cghl_1_g',
    'all_cghl_2_lw', 'all_cghl_2_c', 'all_cghl_2_rw', 'all_cghl_2_d1', 'all_cghl_2_d2', 'all_cghl_2_g']));
  if coalesce(position('all_cghl_2_g' in pg_get_constraintdef((select c.oid from pg_constraint c
       where c.conrelid = 'public.awards'::regclass and c.conname = 'awards_category_check'))), 0) = 0 then
    raise exception 'v5.83 check: the awards category check does not take the desk''s awards';
  end if;
  /* v5.83: confdeltype is a "char", which || joins to text only when cast (the first dry run, 2026-12-17, stopped here) */
  if coalesce((select string_agg(c.conname || ':' || a.attname || ':' || t.relname || ':' || c.confdeltype::text, ',' order by c.conname)
                 from pg_constraint c
                 join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
                 join pg_class t on t.oid = c.confrelid
                where c.conrelid = 'public.award_picks'::regclass and c.contype = 'f'), '')
     <> 'award_picks_picked_by_fkey:picked_by:profiles:a,award_picks_profile_id_fkey:profile_id:profiles:a,'
        || 'award_picks_season_id_fkey:season_id:seasons:c,award_picks_team_id_fkey:team_id:teams:n' then
    raise exception 'v5.83 check: award_picks does not have its four foreign keys as the columns had them';
  end if;
end $locks$;
