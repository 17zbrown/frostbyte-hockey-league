-- v5.11 (2026-12-05), release step (a), second record: the playoffs read a season's own clubs, and a season can play one
-- table instead of two divisions. Applied right after sql/2026-12-05-season-clubs-v511.sql (public.team_seasons and
-- public.season_club_ids), in the same release step, so nothing a member or a job sees changes when it is applied:
-- Season 1 keeps its divisions and its bracket, and Season 2 keeps the two-division format until the switch
-- (sql/2026-12-05-season-clubs-switch-v511c.sql) sets its playoff field.
--
-- The rulings (commissioner, 2026-12-05):
--   "Our 7 teams for season 2 will be the following: Ottawa Senators, Boston Bruins, Florida Panthers, New York Islanders,
--   Columbus Blue Jackets, Chicago Blackhawks, Colorado Avalanche, Carolina Hurricanes" (asked, confirmed: all eight).
--   Asked how to treat Season 1: "Keep S1 history intact".
--   "remove conferences for season 2. The top 4 teams in points make the playoffs and the bracket will be 1 v4 and 2 v 3."
--   (then the two winners meet in the final).
--
-- Why: every playoff reader took its clubs from public.teams, every row, and their division from teams.division. With the
-- six departing clubs kept for history and six new ones added, Season 2's table would list fourteen clubs (six at zero
-- points), Season 1's would list the six new ones, and the bracket would count clubs that do not play the season. The
-- bracket also knew only one shape: the top playoff_per_div of each of two divisions, the division champions meeting in
-- the final. Season 2 has no divisions.
--
-- What this record does:
--   seasons.playoff_field (int, null or at least two): null is the two-division format, exactly as before (format_rules
--     playoff_per_div of each division). A number is one table: the top N by points and the Rule 8.2 tiebreakers qualify
--     and the bracket seeds 1 v N, 2 v N-1 and so on (four: 1 v 4 and 2 v 3, the winners meeting in the final). The switch
--     sets Season 2's to four; Season 1 stays null.
--   season_playoff_field_trg: a new season takes the playoff field of the season before it, as copy_season_clubs_forward
--     takes its clubs and divisions, so a season is never born with no divisions and a two-division bracket. Once a
--     playoff round of a season is drawn its field holds (Rule 8.1: seeding does not change between rounds).
--   public._season_divisions(season): the divisions a season plays in, in the site's order (divisions.sort_order); empty for
--     a season with none. The one reader of "does this season have divisions".
--   public._bracket_order(field): the slots of a one-table bracket, top to bottom ([1, 4, 2, 3] for four).
--   standings_order(season, division): the season's clubs (season_club_ids) with THAT season's division (team_seasons). A
--     season with no divisions returns its one table whatever division is asked for.
--   _playoff_seed_draw: one table: the top playoff_field of the league table, with the same Rule 8.2 tie check. Two
--     divisions: unchanged, but each division counts only the season's clubs, and a season club with no division stops the
--     draw with the reason instead of being filed under East.
--   _draw_playoff_round: one table: round 1 pairs bracket neighbors (1 v 4, 2 v 3), the higher seed at home as before;
--     each later round pairs the clubs left in neighboring parts of the bracket (the 1 v 4 winner meets the 2 v 3 winner),
--     never a reseed; the final's home ice goes to the higher of the two seeds frozen with round 1 (Rules 8.1 and 8.3,
--     S2.9: seeding is fixed), never the live table, and a fixed seed is never level, so no tie is flagged. Two divisions:
--     unchanged (home ice to the club higher in the league-wide table, flagged when the two are level on every
--     tiebreaker), the division count read from the season.
--   playoff_rounds and playoff_round_name: one table plays ceil(log2 N) rounds; four clubs play a semi-final and the
--     final. Two divisions: unchanged ("division semi-final", "division final", "final").
--   check_playoff_clinches: the season's clubs, their division that season; one table clinches a berth in the league's top
--     playoff_field. Its search path is now empty (it was public) and its old em dashes are gone.
--   s2_league('seasons') carries playoff_field, so the site draws the format the database draws.
--   office_found_owner_club asks public._season_divisions whether the season has divisions, in place of the inline test
--     sql/2026-12-05-season-clubs-v511.sql wrote (it applies first, before the helper exists), so one definition decides.
--     The anchor is that record's exact text: applied without it, the anchor matches zero times and this record raises.
-- site_config playoff_seeds_<n> keeps its shape, a flat array of codes: division-major for two divisions (as before), the
-- field in seed order for one table. trg_seeds_end_seats, _playoff_seed_watch and clear_playoff_round read it unchanged.
-- Read and left alone, because they neither read divisions nor list clubs: playoff_autopilot (it loops rounds up to
-- playoff_rounds), _playoff_round_series, playoff_game_week, playoff_eligibility_board, trg_conclude_series (it names
-- rounds through playoff_round_name and crowns the champion at playoff_rounds), trg_seeds_end_seats (clubs that played the
-- season's games), _playoff_flag, draw_playoff_round, clear_playoff_round.
-- shortcut: a season with divisions still needs exactly two of them (the final between two division champions, Rule
-- 8.1); revisit if a third division is ever added.
--
-- NOT APPLIED YET. The main session rehearses it (the commented section at the end), applies it as migration
-- v511b_season_clubs_playoffs, runs tools/sql/grant-audit.sql (zero rows) and records both results here.
-- Pinned by tools/season-clubs-playoffs-v511.test.cjs.

-- Part 1: the playoff field

alter table public.seasons add column if not exists playoff_field int
  constraint seasons_playoff_field_check check (playoff_field is null or playoff_field >= 2);
comment on column public.seasons.playoff_field is
  'v5.11: null is the two-division playoff (format_rules playoff_per_div of each division); a number N is one table, the top N in points, seeded 1 v N, 2 v N-1 (commissioner, 2026-12-05, Season 2: "The top 4 teams in points make the playoffs and the bracket will be 1 v4 and 2 v 3").';

create or replace function public.trg_season_playoff_field()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  /* v5.11: a season's playoff shape goes with its divisions. copy_season_clubs_forward gives a new season the clubs and
     divisions of the season before it, so it takes that season's playoff field too: after Season 2 (no divisions, the top
     four) a Season 3 is born with no divisions and the top four, never with no divisions and a two-division bracket that
     cannot seed. A field given on the insert stands. To go back to divisions, the league office gives every club of the
     season a division (team_seasons) and sets playoff_field to null. */
  if tg_op = 'INSERT' then
    if new.playoff_field is null then
      new.playoff_field := (select s.playoff_field from public.seasons s where s.number < new.number order by s.number desc limit 1);
    end if;
    return new;
  end if;
  /* the bracket is drawn from the field and its seeds freeze with round 1 (Rule 8.1), so the field holds once a round is
     drawn; clearing the drawn rounds (clear_playoff_round) frees it */
  if new.playoff_field is distinct from old.playoff_field
     and exists (select 1 from public.games g where g.season_id = new.id and g.stage = 'playoff') then
    raise exception 'Season % has a playoff round drawn, so its playoff field stays as it is (%). Clear the drawn rounds first.',
      new.number, coalesce('the top ' || old.playoff_field, 'two divisions') using errcode = 'check_violation';
  end if;
  return new;
end $function$;
revoke all on function public.trg_season_playoff_field() from public, anon, authenticated;
drop trigger if exists season_playoff_field_trg on public.seasons;
create trigger season_playoff_field_trg before insert or update of playoff_field on public.seasons
  for each row execute function public.trg_season_playoff_field();

-- Part 2: the season's divisions and the one-table bracket

create or replace function public._season_divisions(p_season uuid)
 returns text[]
 language sql
 stable
 set search_path to ''
as $function$
  /* v5.11: the divisions a season plays in (public.team_seasons, that season's division of each club), in the site's order
     (divisions.sort_order, then name). Empty when the season has no divisions (Season 2: "remove conferences for season
     2"). */
  select coalesce(array_agg(x.division order by x.so nulls last, x.division), '{}'::text[])
    from (select distinct nullif(ts.division, '') as division, d.sort_order as so
            from public.team_seasons ts
            left join public.divisions d on d.name = ts.division
           where ts.season_id = p_season and nullif(ts.division, '') is not null) x
$function$;
revoke all on function public._season_divisions(uuid) from public, anon, authenticated;
/* standings_order runs with its caller's rights, and the Friday standings post (jobs/discord-scheduler.js) calls it as the
   service role, so the service role needs this too */
grant execute on function public._season_divisions(uuid) to service_role;

create or replace function public._bracket_order(p_field int)
 returns int[]
 language plpgsql
 immutable
 set search_path to ''
as $function$
declare v int[] := array[1]; v_nb int[]; v_m int; x int;
begin
  /* v5.11: the slots of a one-table bracket, top to bottom, as seeds: the standard order for the smallest power of two that
     holds the field ([1, 2] for two, [1, 4, 2, 3] for three or four, [1, 8, 4, 5, 2, 7, 3, 6] for five to eight). Slots
     1-2, 3-4 ... meet in round 1, so the first seed meets the last; the winners of neighboring pairs meet in round 2, and
     so on, so the first two seeds can meet only in the final (commissioner, 2026-12-05: "the bracket will be 1 v4 and 2 v
     3"). A slot numbered above the field is empty: the seed beside it (always a top seed) rests through round 1. */
  if p_field is null or p_field < 2 then raise exception 'a playoff bracket needs at least two clubs, not %', p_field; end if;
  while array_length(v, 1) < p_field loop
    v_m := array_length(v, 1) * 2; v_nb := '{}'::int[];
    foreach x in array v loop v_nb := v_nb || x || (v_m + 1 - x); end loop;
    v := v_nb;
  end loop;
  return v;
end $function$;
revoke all on function public._bracket_order(int) from public, anon, authenticated;

-- Part 3: the standings, season by season

create or replace function public.standings_order(p_season uuid, p_division text default null)
 returns table(pos integer, team_id uuid, code text, division text, pts integer, h2h integer, rw integer, diff integer, gf integer, unbroken boolean)
 language sql
 stable
 set search_path to ''
as $function$
  /* v4.40: CG.standings (src/live/part2_engine.js) for one division, or the whole league when p_division is null, from the
     regular-season finals that count (not voided, a score on file) exactly as CG.aggregate scores them:
       - a win is two points and an overtime loss one; a forfeit decides the game whatever the goals say, is a regulation
         result and never earns the overtime point (Rules 8.1 and 8.2);
       - goals for and against are the goals on file, a forfeit's played goals included (Rule 8.2).
     Ties on points go to head-to-head points among EVERY club level on those points in the scope (CG.h2hPoints: a win two,
     an overtime loss by one goal one), then regulation wins, goal differential and goals scored. unbroken marks a club
     still level with another after all of them (Rule 8.2: a one-game play-in); its place then falls to division and
     code, the order the site's team list keeps.
     v5.11: the clubs are the season's (public.season_club_ids), each with its division THAT season (public.team_seasons),
     never every teams row and its legacy teams.division: Season 1 lists its eight and keeps East and West, and Season 2
     lists its own eight. A season with no divisions (public._season_divisions empty) has one table, which is what any
     division asks for returns. A club with no division in a season that has them is listed only in the league-wide
     table; _playoff_seed_draw refuses to seed such a season. */
  with g as (
    select x.home_team_id, x.away_team_id, x.home_score, x.away_score, x.forfeit_team_id, x.went_ot as ot
      from public.games x
     where x.season_id = p_season and coalesce(x.stage, 'regular') = 'regular' and x.status = 'final'
       and not x.voided and x.home_score is not null and x.away_score is not null),
  side as (
    select g.home_team_id as tid, g.away_team_id as oid, g.home_score as mine, g.away_score as theirs, g.forfeit_team_id as ff, g.ot from g
    union all
    select g.away_team_id, g.home_team_id, g.away_score, g.home_score, g.forfeit_team_id, g.ot from g),
  res as (
    select s.*, case when s.ff is not null then s.ff <> s.tid else s.mine > s.theirs end as won from side s),
  club as (
    select t.id, t.code, nullif(ts.division, '') as division
      from public.season_club_ids(p_season) c(id)
      join public.teams t on t.id = c.id
      left join public.team_seasons ts on ts.season_id = p_season and ts.team_id = t.id
     where p_division is null or nullif(ts.division, '') = p_division
        or cardinality(public._season_divisions(p_season)) = 0),
  tot as (
    select c.id, c.code, c.division,
           coalesce(sum(case when r.won then 2 when r.ff is null and r.ot then 1 else 0 end), 0)::int as pts,
           coalesce(sum(case when r.won and (r.ff is not null or not r.ot) then 1 else 0 end), 0)::int as rw,
           coalesce(sum(r.mine - r.theirs), 0)::int as diff,
           coalesce(sum(r.mine), 0)::int as gf
      from club c left join res r on r.tid = c.id
     group by c.id, c.code, c.division),
  hh as (
    select a.id,
           coalesce(sum(case when r.won then 2 when r.ff is null and r.ot and r.mine = r.theirs - 1 then 1 else 0 end), 0)::int as h2h
      from tot a
      left join res r on r.tid = a.id and r.oid in (select b.id from tot b where b.pts = a.pts and b.id <> a.id)
     group by a.id),
  ranked as (
    select t.id, t.code, t.division, t.pts, h.h2h, t.rw, t.diff, t.gf,
           row_number() over (order by t.pts desc, h.h2h desc, t.rw desc, t.diff desc, t.gf desc,
                                       t.division collate "C", t.code collate "C")::int as pos,
           count(*) over (partition by t.pts, h.h2h, t.rw, t.diff, t.gf) > 1 as unbroken
      from tot t join hh h on h.id = t.id)
  select r.pos, r.id, r.code, r.division, r.pts, r.h2h, r.rw, r.diff, r.gf, r.unbroken from ranked r order by r.pos
$function$;
revoke all on function public.standings_order(uuid, text) from public, anon, authenticated;

-- Part 4: rounds and their names

create or replace function public.playoff_rounds(p_season uuid)
 returns integer
 language sql
 stable
 set search_path to ''
as $function$
  /* enough rounds to crown a division champion, plus the final between the two.
     v5.11: one table (seasons.playoff_field) halves the field each round down to the final, ceil(log2 N) rounds: four
     clubs play a semi-final and the final */
  select case when f.field is not null then ceil(ln(f.field) / ln(2) - 1e-9)::int
              else 1 + ceil(ln(public.playoff_per_div(p_season)) / ln(2) - 1e-9)::int end
    from (select (select s.playoff_field from public.seasons s where s.id = p_season) as field) f
$function$;

create or replace function public.playoff_round_name(p_season uuid, p_round integer)
 returns text
 language sql
 stable
 set search_path to ''
as $function$
  /* v5.11: a one-table season's rounds belong to no division: the final, the semi-final before it, the quarter-final
     before that. Two divisions keep their names. */
  select case when p_round >= x.k then 'final'
              when x.field is not null then case x.k - p_round when 1 then 'semi-final' when 2 then 'quarter-final'
                                                                else 'round ' || p_round end
              when x.k - p_round = 1 then 'division final'
              when x.k - p_round = 2 then 'division semi-final'
              when x.k - p_round = 3 then 'division quarter-final'
              else 'division round ' || p_round end
    from (select public.playoff_rounds(p_season) as k,
                 (select s.playoff_field from public.seasons s where s.id = p_season) as field) x
$function$;

-- Part 5: the seeds

create or replace function public._playoff_seed_draw(p_season uuid)
 returns jsonb
 language plpgsql
 stable
 set search_path to ''
as $function$
declare v_per int; v_div text; v_n int; v_tie text; v_out text[] := '{}'::text[]; v_divs text[]; v_field int; v_num int; v_loose text;
begin
  /* v4.40: the seeds the final table gives right now, division-major as site_config playoff_seeds_<n> stores them
     ({"seeds": [...]}), or {"error": "..."} when the table cannot seed a bracket. Divisions in the site's order
     (divisions.sort_order).
     v5.11: one table (seasons.playoff_field) seeds the top playoff_field of the league table, in order; two divisions
     count only the season's clubs (standings_order reads public.season_club_ids). */
  select s.playoff_field, s.number into v_field, v_num from public.seasons s where s.id = p_season;
  if v_num is null then return jsonb_build_object('error', 'no such season'); end if;
  if v_field is not null then
    select count(*) into v_n from public.season_club_ids(p_season);
    if v_n < v_field then
      return jsonb_build_object('error', format('Season %s has %s clubs and its bracket takes the top %s', v_num, v_n, v_field));
    end if;
    /* a tie every tiebreaker leaves level matters when it touches a berth or a seed */
    select string_agg(x.code, ', ' order by x.pos) into v_tie
      from public.standings_order(p_season, null) x
     where x.unbroken and (x.pts, x.h2h, x.rw, x.diff, x.gf) in
           (select y.pts, y.h2h, y.rw, y.diff, y.gf from public.standings_order(p_season, null) y
             where y.pos <= v_field and y.unbroken);
    if v_tie is not null then
      return jsonb_build_object('error', format('%s finish level on points and on every Rule 8.2 tiebreaker '
        '(head-to-head, regulation wins, goal differential, goals scored), so the order between them needs the one-game play-in '
        'the league office schedules (Rule 8.2). The draw waits until the tie is settled.', v_tie));
    end if;
    return jsonb_build_object('seeds', to_jsonb(array(select x.code from public.standings_order(p_season, null) x
                                                      where x.pos <= v_field order by x.pos)));
  end if;
  v_per := public.playoff_per_div(p_season);
  if v_per is null or v_per < 2 then return jsonb_build_object('error', 'the season''s format names no playoff field'); end if;
  v_divs := public._season_divisions(p_season);
  if cardinality(v_divs) <> 2 then
    return jsonb_build_object('error', format('the bracket needs exactly two divisions for its final, and Season %s has %s '
      '(a season with no divisions sets a one-table playoff field)', v_num, cardinality(v_divs)));
  end if;
  select string_agg(t.code, ', ' order by t.code) into v_loose
    from public.season_club_ids(p_season) c(id)
    join public.teams t on t.id = c.id
    left join public.team_seasons ts on ts.season_id = p_season and ts.team_id = c.id
   where nullif(ts.division, '') is null;
  if v_loose is not null then
    return jsonb_build_object('error', format('%s %s no division in Season %s, so the bracket cannot seed; the league office '
      'assigns every club to a division (Rule 0.8)', v_loose, case when position(',' in v_loose) > 0 then 'have' else 'has' end, v_num));
  end if;
  foreach v_div in array v_divs loop
    select count(*) into v_n from public.standings_order(p_season, v_div);
    if v_n < v_per then
      return jsonb_build_object('error', format('the %s division has %s clubs and the bracket takes %s from each', v_div, v_n, v_per));
    end if;
    /* a tie every tiebreaker leaves level matters when it touches a berth or a seed */
    select string_agg(x.code, ', ' order by x.pos) into v_tie
      from public.standings_order(p_season, v_div) x
     where x.unbroken and (x.pts, x.h2h, x.rw, x.diff, x.gf) in
           (select y.pts, y.h2h, y.rw, y.diff, y.gf from public.standings_order(p_season, v_div) y
             where y.pos <= v_per and y.unbroken);
    if v_tie is not null then
      return jsonb_build_object('error', format('%s finish level in the %s division on points and on every Rule 8.2 tiebreaker '
        '(head-to-head, regulation wins, goal differential, goals scored), so the order between them needs the one-game play-in '
        'the league office schedules (Rule 8.2). The draw waits until the tie is settled.', v_tie, v_div));
    end if;
    v_out := v_out || array(select x.code from public.standings_order(p_season, v_div) x where x.pos <= v_per order by x.pos);
  end loop;
  return jsonb_build_object('seeds', to_jsonb(v_out));
end $function$;
revoke all on function public._playoff_seed_draw(uuid) from public, anon, authenticated;

-- Part 6: the draw

create or replace function public._draw_playoff_round(p_season uuid, p_round integer, p_by text, p_dry boolean)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  s public.seasons; v_per int; v_best int; v_k int; v_divs int; v_name text;
  v_seeds text[]; v_seedj jsonb; v_hi text[] := '{}'::text[]; v_lo text[] := '{}'::text[];
  v_pow int; v_games1 int; v_byes int; v_s2 int; v_blk int; v_i int; v_block text[]; v_adv text[]; v_exp int; v_have int;
  v_champs text[]; v_left int; v_today date; v_last date; v_anchor date; v_nights date[]; v_slots text[];
  v_per_night int[]; v_gi int; v_ni int; v_kk int; v_day date; v_slot time; v_host text; v_away text; v_at timestamptz;
  v_plan jsonb := '[]'::jsonb; v_series jsonb := '[]'::jsonb; v_n int := 0; v_names text; v_stuck text; v_final_tie boolean := false;
  v_field int; v_br int[]; v_g int; v_alive int[] := '{}'::int[]; v_seed int; v_cnt int;
begin
  /* v4.40: draw one playoff round of one season (Rules 8.1 to 8.3), or say why it cannot be drawn yet. Returns
       {"ok": true, ...the plan}                      drawn (or, with p_dry, what would be drawn)
       {"ok": false, "wait": "..."}                   not ready yet; the autopilot tries again in five minutes
       {"ok": false, "error": "..."}                  needs a commissioner (an unbreakable tie, a broken bracket)
     Internal: the autopilot (playoff_autopilot) and the Control Center (draw_playoff_round) are its only callers.
     v5.11: a season with a playoff field (seasons.playoff_field) is one table, one bracket (public._bracket_order): round 1
     pairs bracket neighbors, the higher seed at home (four: 1 v 4 and 2 v 3); later rounds pair the clubs left in
     neighboring parts of the bracket, never a reseed (commissioner, 2026-12-05: "the bracket will be 1 v4 and 2 v 3", the
     winners meeting in the final); the final's home ice goes to the higher frozen seed. A season without one keeps the
     two-division bracket (its final drawn as before),
     with its divisions read from the season (public._season_divisions), not the divisions table. */
  select * into s from public.seasons where id = p_season;
  if s.id is null then return jsonb_build_object('ok', false, 'error', 'no such season'); end if;
  if s.status = 'complete' then return jsonb_build_object('ok', false, 'wait', 'the season is complete'); end if;
  v_field := s.playoff_field;
  v_per := public.playoff_per_div(p_season); v_best := public.playoff_best_of(p_season); v_k := public.playoff_rounds(p_season);
  if (v_field is null and (v_per is null or v_per < 2)) or v_best is null or v_best < 1 or v_k is null then
    return jsonb_build_object('ok', false, 'error', 'the season''s format names no playoff bracket');
  end if;
  if p_round is null or p_round < 1 or p_round > v_k then
    return jsonb_build_object('ok', false, 'error', format('the bracket has rounds 1 to %s', v_k));
  end if;
  v_name := case when p_round >= v_k then 'final' else public.playoff_round_name(p_season, p_round) || 's' end;
  /* one draw at a time per season: the five-minute job and a commissioner's Draw now cannot both write a round */
  if not p_dry then perform pg_advisory_xact_lock(hashtextextended('playoff_draw:' || p_season::text, 0)); end if;
  if exists (select 1 from public.games g where g.season_id = p_season and g.stage = 'playoff' and g.week = p_round) then
    return jsonb_build_object('ok', false, 'wait', format('the %s are already drawn', v_name));
  end if;
  if exists (select 1 from public.games g where g.season_id = p_season and g.stage = 'playoff' and g.week > p_round) then
    return jsonb_build_object('ok', false, 'error', format('a later round is already drawn, so round %s cannot be drawn under it; clear the later round first', p_round));
  end if;
  if p_round > 1 and not exists (select 1 from public.games g where g.season_id = p_season and g.stage = 'playoff' and g.week = p_round - 1) then
    return jsonb_build_object('ok', false, 'wait', 'the round before it is not drawn yet');
  end if;

  if v_field is not null then
    /* v5.11: one table is one bracket of v_field seeds */
    v_br := public._bracket_order(v_field);
  else
    v_divs := cardinality(public._season_divisions(p_season));
    /* the shape of round 1 inside one division (CG.playoffRound1): the largest power of two that fits, a play-in among the
       lowest seeds when the field is not one, and the top seeds resting through it */
    v_pow := 1; while v_pow * 2 <= v_per loop v_pow := v_pow * 2; end loop;
    v_games1 := case when v_per = v_pow then v_per / 2 else v_per - v_pow end;
    v_byes := v_per - 2 * v_games1;
    v_s2 := v_games1 + v_byes;   -- the clubs left in a division for round 2; a later round halves it
  end if;

  if p_round = 1 then
    if not exists (select 1 from public.games g where g.season_id = p_season and coalesce(g.stage, 'regular') = 'regular') then
      return jsonb_build_object('ok', false, 'wait', 'the season has no regular-season games yet');
    end if;
    select count(*) into v_left from public.games g
     where g.season_id = p_season and coalesce(g.stage, 'regular') = 'regular' and g.status <> 'final' and not g.voided;
    if v_left > 0 then
      return jsonb_build_object('ok', false, 'wait', format('%s regular-season game%s still to play', v_left, case when v_left = 1 then '' else 's' end));
    end if;
    v_seedj := public._playoff_seed_draw(p_season);
    if v_seedj ? 'error' then return jsonb_build_object('ok', false, 'error', v_seedj->>'error'); end if;
    v_seeds := array(select jsonb_array_elements_text(v_seedj->'seeds'));
    if v_field is not null then
      /* v5.11: bracket neighbors meet, the higher seed (the lower number, always first of the pair) at home; a slot past the
         field is empty and its neighbor rests through the round */
      for v_i in 0 .. array_length(v_br, 1) / 2 - 1 loop
        if v_br[2 * v_i + 2] <= v_field then
          v_hi := v_hi || v_seeds[v_br[2 * v_i + 1]];
          v_lo := v_lo || v_seeds[v_br[2 * v_i + 2]];
        end if;
      end loop;
    else
      for v_blk in 0 .. v_divs - 1 loop
        v_block := v_seeds[v_blk * v_per + 1 : v_blk * v_per + v_per];
        for v_i in 0 .. v_games1 - 1 loop
          v_hi := v_hi || v_block[v_byes + v_i + 1];
          v_lo := v_lo || v_block[v_per - v_i];
        end loop;
      end loop;
    end if;
  else
    /* later rounds read the seeds frozen with round 1, never the live table (Rule 8.1) */
    select array(select jsonb_array_elements_text(c.value)) into v_seeds
      from public.site_config c where c.key = 'playoff_seeds_' || s.number and jsonb_typeof(c.value) = 'array';
    if coalesce(array_length(v_seeds, 1), 0) <> coalesce(v_field, v_per * v_divs) then
      return jsonb_build_object('ok', false, 'error', format('the seeds frozen with round 1 (site_config playoff_seeds_%s) are missing or the wrong size', s.number));
    end if;
    /* v4.40c: a series level with no game left to play (a game voided, say) never decides itself: the commissioners are
       told instead of the bracket waiting in silence */
    select string_agg(ta.name || ' v ' || tb.name, '; ') into v_stuck
      from public._playoff_round_series(p_season, p_round - 1) x
      join public.teams ta on ta.id = x.a join public.teams tb on tb.id = x.b
     where x.winner is null
       and not exists (select 1 from public.games g
                        where g.season_id = p_season and g.stage = 'playoff' and g.week = p_round - 1
                          and g.status = 'scheduled' and not g.voided
                          and ((g.home_team_id = x.a and g.away_team_id = x.b) or (g.home_team_id = x.b and g.away_team_id = x.a)));
    if v_stuck is not null then
      return jsonb_build_object('ok', false, 'error', format('%s: no series winner and no game left to play, so the series needs a game '
        'scheduled by the league office before round %s can be drawn (Rule 8.3)', v_stuck, p_round));
    end if;
    /* every series of the round before must be decided, and that round must hold the series it should */
    if exists (select 1 from public._playoff_round_series(p_season, p_round - 1) x where x.winner is null) then
      return jsonb_build_object('ok', false, 'wait', 'a series of the round before is still being played');
    end if;
    select count(*) into v_have from public._playoff_round_series(p_season, p_round - 1);
    /* v5.11: one table's round 1 holds a series for every full pair of slots; each later round half the round before */
    v_exp := case when v_field is not null
                  then case when p_round - 1 = 1 then v_field - array_length(v_br, 1) / 2
                            else array_length(v_br, 1) / (2 ^ (p_round - 1))::int end
                  when p_round - 1 = 1 then v_divs * v_games1 else v_divs * (v_s2 / (2 ^ (p_round - 2))::int) end;
    if v_have <> v_exp then
      return jsonb_build_object('ok', false, 'error', format('round %s holds %s series where the bracket expects %s', p_round - 1, v_have, v_exp));
    end if;
    select array(select t.code from public._playoff_round_series(p_season, p_round - 1) x join public.teams t on t.id = x.winner)
      into v_adv;
    if p_round = 2 then
      if v_field is not null then
        /* v5.11: the seeds an empty slot rested through round 1, the top ones, as many as the bracket has empty slots */
        v_adv := v_adv || v_seeds[1 : array_length(v_br, 1) - v_field];
      else
        for v_blk in 0 .. v_divs - 1 loop
          v_adv := v_adv || v_seeds[v_blk * v_per + 1 : v_blk * v_per + v_byes];
        end loop;
      end if;
    end if;
    if p_round = v_k then
      /* the final: one champion from each division, the higher seed the one higher in the league-wide table (Rule 8.3).
         v5.11: one table's final is the two clubs left, ordered by the seeds frozen with round 1 (v_seeds, read above from
         playoff_seeds_<n>), never the live table: the rulebook fixes the seeding (Rule 8.1) and gives the higher seed home
         ice in every series, the final included (Rule 8.3, S2.9), so a ruling that moves the table after round 1 cannot
         move home ice (review 2026-12-05) */
      if v_field is not null then
        v_champs := array(select x.c from unnest(v_seeds) with ordinality x(c, o) where x.c = any(v_adv) order by x.o);
      else
        v_champs := array(select x.code from public.standings_order(p_season, null) x where x.code = any(v_adv) order by x.pos);
      end if;
      if coalesce(array_length(v_champs, 1), 0) <> 2 then
        return jsonb_build_object('ok', false, 'error', format(case when v_field is null then 'the final needs two division champions and the bracket has %s'
                                                                     else 'the final needs two clubs and the bracket has %s' end,
                                                               coalesce(array_length(v_champs, 1), 0)));
      end if;
      v_hi := array[v_champs[1]]; v_lo := array[v_champs[2]];
      /* v4.40c: level on every Rule 8.2 tiebreaker, the order above falls to division and code; the final is still drawn
         (a stalled championship helps nobody) but the commissioners are told that home ice needs their ruling.
         v5.11: two divisions only; two fixed seeds are never level, so one table raises no tie */
      if v_field is null then
        v_final_tie := (select count(distinct (x.pts, x.h2h, x.rw, x.diff, x.gf)) from public.standings_order(p_season, null) x
                         where x.code = any(v_champs)) = 1;
      end if;
    elsif v_field is not null then
      /* v5.11: a later round of one table: each part of 2^(round-1) neighboring slots has one club left, and neighboring
         parts meet (the 1 v 4 winner meets the 2 v 3 winner), the higher seed at home */
      v_g := (2 ^ (p_round - 1))::int;
      for v_blk in 0 .. array_length(v_br, 1) / v_g - 1 loop
        v_cnt := 0;
        for v_i in v_blk * v_g + 1 .. (v_blk + 1) * v_g loop
          if v_br[v_i] <= v_field and v_seeds[v_br[v_i]] = any(v_adv) then v_seed := v_br[v_i]; v_cnt := v_cnt + 1; end if;
        end loop;
        if v_cnt <> 1 then
          return jsonb_build_object('ok', false, 'error', format('a part of the bracket has %s clubs left for round %s where it should have one', v_cnt, p_round));
        end if;
        v_alive := v_alive || v_seed;
      end loop;
      for v_i in 0 .. array_length(v_alive, 1) / 2 - 1 loop
        v_hi := v_hi || v_seeds[least(v_alive[2 * v_i + 1], v_alive[2 * v_i + 2])];
        v_lo := v_lo || v_seeds[greatest(v_alive[2 * v_i + 1], v_alive[2 * v_i + 2])];
      end loop;
    else
      /* a divisional round: the clubs still alive in each division (its block of the frozen seeds), best against worst */
      for v_blk in 0 .. v_divs - 1 loop
        v_block := array(select x.c from unnest(v_seeds[v_blk * v_per + 1 : v_blk * v_per + v_per]) with ordinality x(c, o)
                          where x.c = any(v_adv) order by x.o);
        if coalesce(array_length(v_block, 1), 0) <> v_s2 / (2 ^ (p_round - 2))::int then
          return jsonb_build_object('ok', false, 'error', format('a division has %s clubs left for round %s where the bracket expects %s',
            coalesce(array_length(v_block, 1), 0), p_round, v_s2 / (2 ^ (p_round - 2))::int));
        end if;
        for v_i in 0 .. array_length(v_block, 1) / 2 - 1 loop
          v_hi := v_hi || v_block[v_i + 1];
          v_lo := v_lo || v_block[array_length(v_block, 1) - v_i];
        end loop;
      end loop;
    end if;
  end if;
  if coalesce(array_length(v_hi, 1), 0) = 0 then
    return jsonb_build_object('ok', false, 'error', 'the round has no series to draw');
  end if;

  /* the week: the first game-week on or after the season's playoff start, two days after the last playoff game, and
     tomorrow, whichever comes last, stepping over the season's holiday weeks (Rule 0.8) */
  v_today := (now() at time zone 'America/New_York')::date;
  select max((g.scheduled_at at time zone 'America/New_York')::date) into v_last
    from public.games g where g.season_id = p_season and g.stage = 'playoff';
  v_anchor := greatest(coalesce((s.playoffs_start_at at time zone 'America/New_York')::date, v_today + 2),
                       coalesce(v_last + 2, v_today + 1), v_today + 1);
  v_nights := public.playoff_game_week(p_season, v_anchor);
  v_slots := array(select btrim(x) from unnest(string_to_array(coalesce(s.night_slots, ''), ',')) x where btrim(x) ~ '^\d{1,2}:\d{2}$');
  if coalesce(array_length(v_slots, 1), 0) = 0 then v_slots := array['21:00', '21:35', '22:10']; end if;
  /* 2-2-3: two games the first night, two the second, the rest the third (Rule 8.3) */
  v_per_night := array[least(2, v_best), least(2, greatest(0, v_best - 2)), greatest(0, v_best - 4)];

  for v_i in 1 .. array_length(v_hi, 1) loop
    v_series := v_series || jsonb_build_object('home', v_hi[v_i], 'away', v_lo[v_i]);
    v_gi := 0;
    for v_ni in 0 .. 2 loop
      v_kk := 0;
      while v_kk < v_per_night[v_ni + 1] and v_gi < v_best loop
        /* 2-2-1-1-1 by game: the higher seed hosts games 1, 2, 5 and 7 (CG.playoffHostHigher, Rule 8.3) */
        if v_gi < 2 or (v_gi >= 4 and (v_gi - 4) % 2 = 0) then v_host := v_hi[v_i]; v_away := v_lo[v_i];
        else v_host := v_lo[v_i]; v_away := v_hi[v_i]; end if;
        v_day := v_nights[v_ni + 1];   -- v4.40c: always the week's Wednesday, Thursday and Friday (Rule 8.3)
        /* the season's own puck-drop slots; past the last one, 35 minutes apart (CG.playoffSlot) */
        v_slot := case when v_kk < array_length(v_slots, 1) then v_slots[v_kk + 1]::time
                       else v_slots[array_length(v_slots, 1)]::time + make_interval(mins => 35 * (v_kk - array_length(v_slots, 1) + 1)) end;
        v_at := (v_day + v_slot) at time zone 'America/New_York';
        v_plan := v_plan || jsonb_build_object('game', v_gi + 1, 'home', v_host, 'away', v_away, 'at', v_at);
        if not p_dry then
          insert into public.games (season_id, week, stage, home_team_id, away_team_id, scheduled_at, status)
          values (p_season, p_round, 'playoff',
                  (select t.id from public.teams t where t.code = v_host), (select t.id from public.teams t where t.code = v_away),
                  v_at, 'scheduled');
        end if;
        v_n := v_n + 1; v_gi := v_gi + 1; v_kk := v_kk + 1;
      end loop;
    end loop;
  end loop;

  if not p_dry then
    /* v4.40c: the round had no games, so any series result kept for it belongs to a cleared draw; left in place it would
       stop trg_conclude_series from trimming, reporting and ending seats for the redrawn series. No game of the round
       can be final yet, so dropping them here, in the same transaction as the inserts, is safe. */
    delete from public.app_config c where c.key like 'series!_' || s.number || '!_' || p_round || '!_%' escape '!';
    if p_round = 1 then
      /* the seeds freeze with round 1 (Rule 8.1); trg_seeds_end_seats ends the seats of the clubs out of it (Rule 2.6) */
      insert into public.site_config (key, value) values ('playoff_seeds_' || s.number, to_jsonb(v_seeds))
        on conflict (key) do update set value = excluded.value, updated_at = now();
    end if;
    perform public.log_admin_action('playoff_round_drawn', 'season', p_season::text,
      jsonb_build_object('round', p_round, 'by', p_by, 'series', v_series, 'games', v_n, 'first_night', v_nights[1]));
    select string_agg(h.name || ' vs. ' || l.name, '; ' order by x.o) into v_names
      from unnest(v_hi, v_lo) with ordinality x(hi, lo, o)
      join public.teams h on h.code = x.hi join public.teams l on l.code = x.lo;
    perform public.notify_commissioners(null, 'check',
      format('Season %s %s drawn', s.number, v_name),
      format('%s. Best of %s, %s to %s. %s (Rule 8.3). The Control Center can pause the draw or clear a round.',
        v_names, v_best, to_char(v_nights[1], 'FMDay, FMMonth FMDD'), to_char(v_nights[array_length(v_nights, 1)], 'FMDay, FMMonth FMDD'),
        case when p_by = 'autopilot' then 'Drawn automatically' else 'Drawn from the Control Center' end),
      'admin', 'schedule');
    if v_final_tie then
      perform public.notify_commissioners(null, 'flag', format('Season %s final: home ice needs a ruling', s.number),
        format('%s and %s finish level on points and on every Rule 8.2 tiebreaker, so the final was drawn with %s at home by '
          'division order. Rule 8.2 calls for a one-game play-in scheduled by the league office; rule on home ice before game 1.',
          v_champs[1], v_champs[2], v_champs[1]), 'admin', 'schedule');
    end if;
  end if;
  return jsonb_build_object('ok', true, 'dry', p_dry, 'round', p_round, 'name', v_name, 'best_of', v_best,
    'series', v_series, 'games', v_n, 'nights', to_jsonb(v_nights), 'plan', v_plan,
    'seeds', case when p_round = 1 then to_jsonb(v_seeds) end);
end $function$;
revoke all on function public._draw_playoff_round(uuid, integer, text, boolean) from public, anon, authenticated;

-- Part 7: clinches

create or replace function public.check_playoff_clinches(p_season uuid)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_num int; v_new int := 0; t record; rivals_alive int;
  v_rec text; v_left int; v_codes jsonb; v_per int; v_basic boolean; v_field int; v_berths int; v_words text;
begin
  /* v5.11: the season's clubs (public.season_club_ids) and their division that season (public.team_seasons), never every
     teams row. One table (seasons.playoff_field) clinches a berth in the league's top playoff_field; two divisions a
     berth in the division's top playoff_per_div, as before. The temporary table is created in pg_temp whatever the
     search path, and every reference names it there. */
  select s.number, s.playoff_field into v_num, v_field from public.seasons s where s.id = p_season;
  if v_num is null then return 0; end if;
  v_per := public.playoff_per_div(p_season); v_basic := public.season_is_basic(p_season);
  v_berths := coalesce(v_field, v_per);
  v_words := case v_berths when 2 then 'two' when 3 then 'three' when 4 then 'four' when 5 then 'five' when 6 then 'six'
                           when 7 then 'seven' when 8 then 'eight' else v_berths::text end;

  create temp table if not exists _clinch_calc (
    team_id uuid, code text, name text, division text,
    pts int, w int, l int, otl int, remaining int, maxpts int
  ) on commit drop;
  /* v3.01: `where true` is NOT noise. Supabase preloads pg_safeupdate on the API roles' sessions,
     so an unqualified DELETE raises SQLSTATE 21000 "DELETE requires a WHERE clause" there while
     working fine from psql and the SQL editor. This runs inside a trigger on games, so the whole
     "mark the game final" write failed for anything coming through PostgREST: the box score landed
     and the game then stayed 'scheduled'. Invisible in every rehearsal, because a rehearsal is a
     direct SQL connection and does not preload the extension. */
  delete from pg_temp._clinch_calc where true;

  insert into pg_temp._clinch_calc
  select tm.id, tm.code, tm.name, coalesce(nullif(ts.division, ''), ''),
    /* v3.52: decided by game_winner, as the standings are: a forfeit decides a game whatever the
       goals say and never earns the overtime point; a void counts for nobody. */
    coalesce(sum(case
      when g.status='final' and not coalesce(g.voided,false) and public.game_winner(g.home_team_id,g.away_team_id,g.home_score,g.away_score,g.forfeit_team_id,g.voided) = tm.id then 2
      when g.status='final' and not coalesce(g.voided,false) and g.forfeit_team_id is null and g.went_ot then 1
      else 0 end),0)::int,
    coalesce(sum(case when g.status='final' and not coalesce(g.voided,false) and public.game_winner(g.home_team_id,g.away_team_id,g.home_score,g.away_score,g.forfeit_team_id,g.voided) = tm.id then 1 else 0 end),0)::int,
    coalesce(sum(case when g.status='final' and not coalesce(g.voided,false) and public.game_winner(g.home_team_id,g.away_team_id,g.home_score,g.away_score,g.forfeit_team_id,g.voided) is distinct from tm.id and (g.forfeit_team_id is not null or not g.went_ot) then 1 else 0 end),0)::int,
    coalesce(sum(case when g.status='final' and not coalesce(g.voided,false) and public.game_winner(g.home_team_id,g.away_team_id,g.home_score,g.away_score,g.forfeit_team_id,g.voided) is distinct from tm.id and g.forfeit_team_id is null and g.went_ot then 1 else 0 end),0)::int,
    coalesce(sum(case when g.status='scheduled' then 1 else 0 end),0)::int,
    0
  from public.season_club_ids(p_season) c(id)
  join public.teams tm on tm.id = c.id
  left join public.team_seasons ts on ts.season_id = p_season and ts.team_id = tm.id
  left join public.games g on g.season_id = p_season and g.stage='regular'
    and (g.home_team_id=tm.id or g.away_team_id=tm.id)
  group by tm.id, tm.code, tm.name, ts.division;

  update pg_temp._clinch_calc set maxpts = pts + 2*remaining where true;   -- pg_safeupdate, same as above

  for t in select * from pg_temp._clinch_calc loop
    if exists (select 1 from public.app_config a where a.key = 'clinch_'||v_num||'_'||t.code) then continue; end if;
    /* v5.11: one table races the whole league for its berths; two divisions race inside the division */
    select count(*) into rivals_alive from pg_temp._clinch_calc r
      where (v_field is not null or r.division = t.division) and r.team_id <> t.team_id and r.maxpts >= t.pts;
    if rivals_alive <= v_berths - 1 and t.pts > 0 then
      insert into public.app_config(key, value) values ('clinch_'||v_num||'_'||t.code, now()::text);
      /* public mirror for the bracket's lock icon (site_config.value is jsonb) */
      select c.value into v_codes from public.site_config c where c.key = 'clinched_'||v_num;
      v_codes := coalesce(v_codes,'[]'::jsonb) || to_jsonb(t.code);
      insert into public.site_config(key, value) values ('clinched_'||v_num, v_codes)
        on conflict (key) do update set value = excluded.value;

      v_rec := t.w||'-'||t.l||'-'||t.otl; v_left := t.remaining;
      insert into public.news (season_id, category, title, author, published_at, body)
        values (p_season, 'League News',
          t.name || ' clinch a playoff berth', 'CGHL Wire', now(),
          'The ' || t.name || ' are officially in. At ' || v_rec || ' with ' || v_left ||
          ' game' || case when v_left=1 then '' else 's' end || ' still to play, no combination of results can push them out of the ' ||
          case when v_field is not null then 'league''s top ' else t.division || ' Division''s top ' end || v_words || ' (Rule 8.1).' || E'\n\n' ||
          case when v_field is not null
               then 'Their seed is still in play: the closing schedule decides who they open against.'
               when v_basic
               then 'Their seed is still in play: the division''s top seed rests through the opening round while the second and third seeds play, so the closing schedule decides whether they start the postseason resting or working.'
               else 'Their seed is still in play: the closing schedule decides who they open against inside the division.' end ||
          ' The projected bracket on the standings page now shows them locked in.');
      v_new := v_new + 1;
    end if;
  end loop;
  return v_new;
end $function$;
revoke all on function public.check_playoff_clinches(uuid) from public, anon, authenticated;

-- Part 8: the site reads the field (s2_league's seasons rows), patched on one exact anchor

do $patch$
declare
  d text; n int;
  v_old constant text := '''playoff_floor_ruled'', s.playoff_floor_ruled,';
  v_new constant text := '''playoff_floor_ruled'', s.playoff_floor_ruled, /* v5.11: one table''s playoff field, null for two divisions */ ''playoff_field'', s.playoff_field,';
begin
  d := pg_get_functiondef('public.s2_league(integer, text[], uuid[])'::regprocedure);
  if position('''playoff_field''' in d) > 0 then
    raise notice 'v5.11: s2_league already carries playoff_field';
    return;
  end if;
  n := (length(d) - length(replace(d, v_old, ''))) / length(v_old);
  if n <> 1 then raise exception 'v5.11: the s2_league seasons anchor matched % times', n; end if;
  d := replace(d, v_old, v_new);
  if position(v_new in d) = 0 then raise exception 'v5.11: the s2_league patch did not take'; end if;
  execute d;
end $patch$;

-- Part 8b: office_found_owner_club reads "this season has divisions" from public._season_divisions, the one definition
-- (review 2026-12-05). The anchor is the exact line sql/2026-12-05-season-clubs-v511.sql writes; plpgsql bodies are stored
-- verbatim, so it is that text whenever v511 is applied, and without v511 it matches zero times and this raises.

do $patch$
declare
  d text; n int;
  v_old constant text := $o$  if exists (select 1 from public.team_seasons ts where ts.season_id = v_app.season_id and nullif(ts.division, '') is not null) then$o$;
  v_new constant text := $n$  /* v5.11: one definition of "this season has divisions" (public._season_divisions, review 2026-12-05) */
  if cardinality(public._season_divisions(v_app.season_id)) > 0 then$n$;
begin
  d := pg_get_functiondef('public.office_found_owner_club(uuid, text)'::regprocedure);
  n := (length(d) - length(replace(d, v_old, ''))) / length(v_old);
  if n <> 1 then
    raise exception 'v5.11: the office_found_owner_club divisions anchor matched % times (apply sql/2026-12-05-season-clubs-v511.sql first)', n;
  end if;
  d := replace(d, v_old, v_new);
  if position(v_new in d) = 0 then raise exception 'v5.11: the office_found_owner_club patch did not take'; end if;
  execute d;
end $patch$;

-- Part 9: self-checks; each must hold, or the migration fails and nothing is applied

do $check$
declare s1 uuid; got text; f text;
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.seasons'::regclass and conname = 'seasons_playoff_field_check') then
    raise exception 'v5.11 check: seasons.playoff_field has no check';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'season_playoff_field_trg' and tgrelid = 'public.seasons'::regclass) then
    raise exception 'v5.11 check: season_playoff_field_trg is missing';
  end if;
  if exists (select 1 from public.seasons where number = 1 and playoff_field is not null) then
    raise exception 'v5.11 check: Season 1 must keep its two divisions';
  end if;
  /* Season 1 reads exactly as it did on 2026-12-05 before this record (read from the live definitions that day) */
  select id into s1 from public.seasons where number = 1;
  select string_agg(concat_ws(':', x.pos, x.code, x.division, x.pts, x.h2h, x.rw, x.diff, x.gf, x.unbroken::text), ' ' order by x.pos)
    into got from public.standings_order(s1, 'East') x;
  if got is distinct from '1:BOS:East:58:0:22:9:210:false 2:NYI:East:57:0:22:-58:221:false 3:DET:East:56:0:22:-43:170:false 4:PIT:East:45:0:18:-12:177:false' then
    raise exception 'v5.11 check: Season 1 East reads %', got;
  end if;
  select string_agg(concat_ws(':', x.pos, x.code, x.division, x.pts, x.h2h, x.rw, x.diff, x.gf, x.unbroken::text), ' ' order by x.pos)
    into got from public.standings_order(s1, 'West') x;
  if got is distinct from '1:VAN:West:88:0:42:106:268:false 2:SEA:West:84:0:38:94:244:false 3:UTA:West:38:0:13:-58:166:false 4:DAL:West:33:0:12:-38:155:false' then
    raise exception 'v5.11 check: Season 1 West reads %', got;
  end if;
  select string_agg(concat_ws(':', x.pos, x.code, x.division, x.pts, x.h2h, x.rw, x.diff, x.gf, x.unbroken::text), ' ' order by x.pos)
    into got from public.standings_order(s1, null) x;
  if got is distinct from '1:VAN:West:88:0:42:106:268:false 2:SEA:West:84:0:38:94:244:false 3:BOS:East:58:0:22:9:210:false 4:NYI:East:57:0:22:-58:221:false 5:DET:East:56:0:22:-43:170:false 6:PIT:East:45:0:18:-12:177:false 7:UTA:West:38:0:13:-58:166:false 8:DAL:West:33:0:12:-38:155:false' then
    raise exception 'v5.11 check: Season 1 league table reads %', got;
  end if;
  if public._playoff_seed_draw(s1) is distinct from '{"seeds": ["BOS", "NYI", "DET", "VAN", "SEA", "UTA"]}'::jsonb
     or (select c.value from public.site_config c where c.key = 'playoff_seeds_1') is distinct from public._playoff_seed_draw(s1)->'seeds' then
    raise exception 'v5.11 check: Season 1 seeds %', public._playoff_seed_draw(s1);
  end if;
  if public._season_divisions(s1) is distinct from array['East', 'West'] or public.playoff_rounds(s1) <> 3
     or array(select public.playoff_round_name(s1, r) from generate_series(1, 3) r) <> array['division semi-final', 'division final', 'final'] then
    raise exception 'v5.11 check: Season 1 rounds';
  end if;
  if public._bracket_order(4) <> array[1, 4, 2, 3] or public._bracket_order(8) <> array[1, 8, 4, 5, 2, 7, 3, 6]
     or public._bracket_order(2) <> array[1, 2] or public._bracket_order(3) <> array[1, 4, 2, 3] then
    raise exception 'v5.11 check: _bracket_order';
  end if;
  foreach f in array array['public._draw_playoff_round(uuid, integer, text, boolean)', 'public.check_playoff_clinches(uuid)',
      'public.trg_season_playoff_field()'] loop
    if not (select p.prosecdef from pg_proc p where p.oid = f::regprocedure)
       or position('search_path TO ''''' in pg_get_functiondef(f::regprocedure)) = 0 then
      raise exception 'v5.11 check: % runs with its owner''s rights and an empty search path', f;
    end if;
  end loop;
  foreach f in array array['public.standings_order(uuid, text)', 'public._playoff_seed_draw(uuid)', 'public.check_playoff_clinches(uuid)',
      'public._draw_playoff_round(uuid, integer, text, boolean)'] loop
    if position('season_club_ids' in pg_get_functiondef(f::regprocedure)) = 0 and position('_season_divisions' in pg_get_functiondef(f::regprocedure)) = 0 then
      raise exception 'v5.11 check: % does not read the season', f;
    end if;
  end loop;
  foreach f in array array['public.standings_order(uuid, text)', 'public._playoff_seed_draw(uuid)', 'public._draw_playoff_round(uuid, integer, text, boolean)',
      'public.check_playoff_clinches(uuid)', 'public._season_divisions(uuid)', 'public._bracket_order(integer)', 'public.trg_season_playoff_field()'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      raise exception 'v5.11 check: an API role can execute %', f;
    end if;
    if position(chr(8212) in pg_get_functiondef(f::regprocedure)) > 0 or position(chr(8211) in pg_get_functiondef(f::regprocedure)) > 0 then
      raise exception 'v5.11 check: % carries a dash', f;
    end if;
  end loop;
  if not has_function_privilege('service_role', 'public.standings_order(uuid, text)', 'execute')
     or not has_function_privilege('service_role', 'public._season_divisions(uuid)', 'execute') then
    raise exception 'v5.11 check: the service role (the Friday standings post) cannot read the standings';
  end if;
  if not has_function_privilege('anon', 'public.playoff_rounds(uuid)', 'execute')
     or not has_function_privilege('anon', 'public.playoff_round_name(uuid, integer)', 'execute') then
    raise exception 'v5.11 check: playoff_rounds and playoff_round_name lost their grants';
  end if;
  if not ((public.s2_league(1, array['seasons'], null::uuid[])->'seasons'->0) ? 'playoff_field') then
    raise exception 'v5.11 check: s2_league seasons rows carry no playoff_field';
  end if;
  if position('cardinality(public._season_divisions(v_app.season_id)) > 0' in pg_get_functiondef('public.office_found_owner_club(uuid, text)'::regprocedure)) = 0
     or position('nullif(ts.division, '''') is not null) then' in pg_get_functiondef('public.office_found_owner_club(uuid, text)'::regprocedure)) > 0 then
    raise exception 'v5.11 check: office_found_owner_club does not ask public._season_divisions';
  end if;
end $check$;

-- REHEARSAL RESULT (2026-12-05, main session, one transaction on the live database through the Supabase CLI: v511's text,
-- this record's text, then the probe below; rolled back by the closing raise; afterwards seasons.playoff_field and
-- public.team_seasons did not exist: nothing stuck): REHEARSAL OK (rolled back): R0 R1 R2 R3 R4 R5 R6.
-- Applied as migration v511b_season_clubs_playoffs (2026-12-05, right after v511_season_clubs, schema_migrations record
-- written in the same transaction); tools/sql/grant-audit.sql returned zero rows.

-- REHEARSAL (for the main session; not run by the agent that wrote this). One execute_sql call on production, after
-- sql/2026-12-05-season-clubs-v511.sql is applied (or with its text first in the same transaction): BEGIN; this record's
-- text from "alter table public.seasons add column if not exists playoff_field" through the $check$ block; then the probe
-- between the markers, uncommented. The probe ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database
-- change protocol step 2). pg_net is transactional, so no notice, bell, news post or Discord post leaves. The only caught
-- errors are the two expected refusals in R5, each in its own block, caught by its sqlstate and constraint.
-- Subjects: Season 1 as it is; a probe Season 3 inserted inside the transaction, which copy_season_clubs_forward fills with
-- Season 2's eight clubs (c1 to c8, by code, so the probe holds before and after the switch). Strength, best first: c1,
-- c2, c3, c5, c6, c4, c7, c8; a round robin where the stronger club wins 3-1 gives a table of 14, 12, 10 ... 0 points, no
-- ties. Two divisions (East c1 to c4, West c5 to c8) seed c1 c2 c3 / c5 c6 c7; one table of four seeds c1 c2 c3 c5.
--
-- ---- REHEARSAL BEGIN ----
-- do $rh$
-- declare
--   s1 uuid := (select id from public.seasons where number = 1);
--   s2 uuid := (select id from public.seasons where number = 2);
--   s3 uuid; c text[]; st text[]; got text; j jsonb; n int; i int; k int; w uuid; l uuid; con text; out text := '';
-- begin
--   -- R0 Season 1 unchanged: the league table and both divisions exactly as read from the live definitions on 2026-12-05
--   -- before this record (the record's self-checks hold the same rows), its seeds equal to the frozen playoff_seeds_1, its
--   -- rounds and names, and its draw still says complete
--   select string_agg(concat_ws(':', x.pos, x.code, x.division, x.pts, x.h2h, x.rw, x.diff, x.gf, x.unbroken::text), ' ' order by x.pos)
--     into got from public.standings_order(s1, 'East') x;
--   if got is distinct from '1:BOS:East:58:0:22:9:210:false 2:NYI:East:57:0:22:-58:221:false 3:DET:East:56:0:22:-43:170:false 4:PIT:East:45:0:18:-12:177:false' then
--     raise exception 'R0 Season 1 East: %', got;
--   end if;
--   select string_agg(concat_ws(':', x.pos, x.code, x.division, x.pts, x.h2h, x.rw, x.diff, x.gf, x.unbroken::text), ' ' order by x.pos)
--     into got from public.standings_order(s1, 'West') x;
--   if got is distinct from '1:VAN:West:88:0:42:106:268:false 2:SEA:West:84:0:38:94:244:false 3:UTA:West:38:0:13:-58:166:false 4:DAL:West:33:0:12:-38:155:false' then
--     raise exception 'R0 Season 1 West: %', got;
--   end if;
--   select string_agg(concat_ws(':', x.pos, x.code, x.division, x.pts, x.h2h, x.rw, x.diff, x.gf, x.unbroken::text), ' ' order by x.pos)
--     into got from public.standings_order(s1, null) x;
--   if got is distinct from '1:VAN:West:88:0:42:106:268:false 2:SEA:West:84:0:38:94:244:false 3:BOS:East:58:0:22:9:210:false 4:NYI:East:57:0:22:-58:221:false 5:DET:East:56:0:22:-43:170:false 6:PIT:East:45:0:18:-12:177:false 7:UTA:West:38:0:13:-58:166:false 8:DAL:West:33:0:12:-38:155:false' then
--     raise exception 'R0 Season 1 league table: %', got;
--   end if;
--   if public._playoff_seed_draw(s1) is distinct from '{"seeds": ["BOS", "NYI", "DET", "VAN", "SEA", "UTA"]}'::jsonb
--      or (select value from public.site_config where key = 'playoff_seeds_1') is distinct from public._playoff_seed_draw(s1)->'seeds'
--      or array(select public.playoff_round_name(s1, r) from generate_series(1, 3) r) <> array['division semi-final', 'division final', 'final'] then
--     raise exception 'R0 Season 1 seeds or round names';
--   end if;
--   if public._draw_playoff_round(s1, 1, 'rehearsal', true)->>'wait' is distinct from 'the season is complete'
--      or public.playoff_rounds(s1) <> 3 or public._season_divisions(s1) <> array['East', 'West'] then
--     raise exception 'R0 Season 1 bracket';
--   end if;
--   out := out || ' R0';
--   -- setup: the probe season copies Season 2's clubs and playoff field
--   insert into public.seasons (number, name, status, registration_open, format, roster_max, salary_cap)
--     values (3, 'Season 3 (rehearsal)', 'upcoming', false, 'basic', 12, 30000000) returning id into s3;
--   if (select playoff_field from public.seasons where id = s3) is distinct from (select playoff_field from public.seasons where id = s2) then
--     raise exception 'R1 the new season did not take the playoff field of the season before it';
--   end if;
--   c := array(select t.code from public.season_club_ids(s3) x(id) join public.teams t on t.id = x.id order by t.code);
--   if cardinality(c) <> 8 then raise exception 'R1 setup: Season 3 has % clubs, not 8', cardinality(c); end if;
--   st := array[c[1], c[2], c[3], c[5], c[6], c[4], c[7], c[8]];
--   for i in 1 .. 7 loop for k in i + 1 .. 8 loop
--     insert into public.games (season_id, week, stage, home_team_id, away_team_id, scheduled_at, status, home_score, away_score)
--     values (s3, 1, 'regular', (select id from public.teams where code = st[i]), (select id from public.teams where code = st[k]),
--             now() - interval '30 days' + make_interval(mins => i * 10 + k), 'final', 3, 1);
--   end loop; end loop;
--   out := out || ' R1';
--   -- R2 two divisions on the probe season: per-division tables, the old round-1 shape, six berths
--   update public.team_seasons set division = case when team_id in (select id from public.teams where code = any(c[1:4])) then 'East' else 'West' end
--    where season_id = s3;
--   update public.seasons set playoff_field = null where id = s3;
--   if (select count(*) from public.standings_order(s3, 'East')) <> 4 or public.playoff_rounds(s3) <> 3 then raise exception 'R2 tables'; end if;
--   j := public._draw_playoff_round(s3, 1, 'rehearsal', true);
--   if not coalesce((j->>'ok')::boolean, false) or j->'seeds' is distinct from to_jsonb(array[c[1], c[2], c[3], c[5], c[6], c[7]])
--      or j->'series' is distinct from jsonb_build_array(jsonb_build_object('home', c[2], 'away', c[3]), jsonb_build_object('home', c[6], 'away', c[7]))
--      or j->>'name' is distinct from 'division semi-finals' or (j->>'games')::int is distinct from 14 then
--     raise exception 'R2 two-division draw: %', j;
--   end if;
--   n := public.check_playoff_clinches(s3);
--   if n <> 6 or not exists (select 1 from public.news where season_id = s3 and body like '%out of the East Division''s top three (Rule 8.1)%') then
--     raise exception 'R2 two-division clinches: %', n;
--   end if;
--   out := out || ' R2';
--   -- R3 one table of four: the whole league in every table, two rounds, seeds 1 to 4, 1 v 4 and 2 v 3, four berths
--   delete from public.app_config where key like 'clinch!_3!_%' escape '!';
--   delete from public.site_config where key = 'clinched_3';
--   update public.team_seasons set division = null where season_id = s3;
--   update public.seasons set playoff_field = 9 where id = s3;
--   if coalesce(public._playoff_seed_draw(s3)->>'error', '') not like '%has 8 clubs and its bracket takes the top 9%' then
--     raise exception 'R3 a field larger than the league: %', public._playoff_seed_draw(s3);
--   end if;
--   update public.seasons set playoff_field = 4 where id = s3;
--   if public._season_divisions(s3) <> '{}'::text[] or (select count(*) from public.standings_order(s3, 'East')) <> 8
--      or public.playoff_rounds(s3) <> 2 or public.playoff_round_name(s3, 1) <> 'semi-final' or public.playoff_round_name(s3, 2) <> 'final' then
--     raise exception 'R3 one table, its rounds and names';
--   end if;
--   if public._playoff_seed_draw(s3) is distinct from jsonb_build_object('seeds', to_jsonb(array[c[1], c[2], c[3], c[5]])) then
--     raise exception 'R3 seeds %', public._playoff_seed_draw(s3);
--   end if;
--   j := public._draw_playoff_round(s3, 1, 'rehearsal', true);
--   if j->'series' is distinct from jsonb_build_array(jsonb_build_object('home', c[1], 'away', c[5]), jsonb_build_object('home', c[2], 'away', c[3]))
--      or j->>'name' is distinct from 'semi-finals' or (j->>'games')::int is distinct from 14 then
--     raise exception 'R3 one-table draw: %', j;
--   end if;
--   n := public.check_playoff_clinches(s3);
--   if n <> 4 or (select array_agg(x order by x) from jsonb_array_elements_text((select value from public.site_config where key = 'clinched_3')) x)
--                 is distinct from (select array_agg(x order by x) from unnest(array[c[1], c[2], c[3], c[5]]) x)
--      or not exists (select 1 from public.news where season_id = s3 and body like '%out of the league''s top four (Rule 8.1)%') then
--     raise exception 'R3 one-table clinches: %', n;
--   end if;
--   out := out || ' R3';
--   -- R4 play it: round 1 drawn and frozen; c5 upsets c1 and c2 beats c3, both 4-0; the final is c2 at home against c5
--   -- (the 1 v 4 winner meets the 2 v 3 winner); c2 sweeps it and the season is complete with c2 champion
--   j := public._draw_playoff_round(s3, 1, 'rehearsal', false);
--   if not coalesce((j->>'ok')::boolean, false) or (select value from public.site_config where key = 'playoff_seeds_3') is distinct from to_jsonb(array[c[1], c[2], c[3], c[5]]) then
--     raise exception 'R4 round 1: %', j;
--   end if;
--   select string_agg(th.code, ',' order by g.scheduled_at) into got from public.games g join public.teams th on th.id = g.home_team_id
--    where g.season_id = s3 and g.stage = 'playoff' and g.week = 1 and (select id from public.teams where code = c[5]) in (g.home_team_id, g.away_team_id);
--   if got is distinct from concat_ws(',', c[1], c[1], c[5], c[5], c[1], c[5], c[1]) then raise exception 'R4 home ice 2-2-1-1-1: %', got; end if;
--   for i in 1 .. 2 loop
--     w := (select id from public.teams where code = (array[c[5], c[2]])[i]); l := (select id from public.teams where code = (array[c[1], c[3]])[i]);
--     update public.games g set status = 'final', home_score = case when g.home_team_id = w then 3 else 1 end, away_score = case when g.away_team_id = w then 3 else 1 end
--      where g.id in (select x.id from public.games x where x.season_id = s3 and x.stage = 'playoff' and x.week = 1
--                       and w in (x.home_team_id, x.away_team_id) and l in (x.home_team_id, x.away_team_id) order by x.scheduled_at limit 4);
--   end loop;
--   if (select count(*) from public.games where season_id = s3 and stage = 'playoff' and week = 1) <> 8
--      or not exists (select 1 from public.news where season_id = s3 and title like '% advance: semi-final series ends 4%') then
--     raise exception 'R4 round 1 did not conclude';
--   end if;
--   -- the live table moves after seeding (four more regular-season wins for c5 over c8: c5 16 points, c2 12); the final
--   -- still goes to c2 at home, the higher frozen seed (Rules 8.1 and 8.3, S2.9), and no tie flag is raised
--   for i in 1 .. 4 loop
--     insert into public.games (season_id, week, stage, home_team_id, away_team_id, scheduled_at, status, home_score, away_score)
--     values (s3, 1, 'regular', (select id from public.teams where code = c[5]), (select id from public.teams where code = c[8]),
--             now() - interval '29 days' + make_interval(mins => i), 'final', 3, 1);
--   end loop;
--   if (select x.pos from public.standings_order(s3, null) x where x.code = c[5]) >= (select x.pos from public.standings_order(s3, null) x where x.code = c[2]) then
--     raise exception 'R4 setup: the live table did not put c5 above c2';
--   end if;
--   j := public._draw_playoff_round(s3, 2, 'rehearsal', true);
--   if j->>'name' is distinct from 'final' or j->'series' is distinct from jsonb_build_array(jsonb_build_object('home', c[2], 'away', c[5])) then
--     raise exception 'R4 the final: %', j;
--   end if;
--   j := public._draw_playoff_round(s3, 2, 'rehearsal', false);
--   if exists (select 1 from public.notifications where title = 'Season 3 final: home ice needs a ruling') then
--     raise exception 'R4 a one-table final raised a home-ice tie';
--   end if;
--   w := (select id from public.teams where code = c[2]);
--   update public.games g set status = 'final', home_score = case when g.home_team_id = w then 3 else 1 end, away_score = case when g.away_team_id = w then 3 else 1 end
--    where g.id in (select x.id from public.games x where x.season_id = s3 and x.stage = 'playoff' and x.week = 2 order by x.scheduled_at limit 4);
--   if (select status::text from public.seasons where id = s3) is distinct from 'complete'
--      or (select t.code from public.awards a join public.teams t on t.id = a.team_id where a.season_id = s3 and a.category = 'champion') is distinct from c[2] then
--     raise exception 'R4 the champion';
--   end if;
--   out := out || ' R4';
--   -- R5 refusals: the field holds once a round is drawn; a field of one breaks the check
--   begin
--     update public.seasons set playoff_field = 6 where id = s3;
--     raise exception 'R5 the field changed with rounds drawn';
--   exception when check_violation then get stacked diagnostics con = constraint_name;
--     if coalesce(con, '') <> '' then raise exception 'R5 refused by % instead of the trigger', con; end if;
--   end;
--   begin
--     update public.seasons set playoff_field = 1 where id = s2;
--     raise exception 'R5 a field of one went in';
--   exception when check_violation then get stacked diagnostics con = constraint_name;
--     if con is distinct from 'seasons_playoff_field_check' then raise exception 'R5 refused by % instead of the check', con; end if;
--   end;
--   out := out || ' R5';
--   -- R6 the site's read: every seasons row carries playoff_field
--   if not (select bool_and(x ? 'playoff_field') from jsonb_array_elements(public.s2_league(2, array['seasons'], null::uuid[])->'seasons') x) then
--     raise exception 'R6 s2_league';
--   end if;
--   out := out || ' R6';
--   raise exception 'REHEARSAL OK (rolled back):%', out;
-- end $rh$;
-- ---- REHEARSAL END ----
-- Expected: REHEARSAL OK (rolled back): R0 R1 R2 R3 R4 R5 R6. Before the switch Season 2's playoff_field is null, so the
-- probe season starts null (R1); after it, four. Either way R2 and R3 set the field they test.
