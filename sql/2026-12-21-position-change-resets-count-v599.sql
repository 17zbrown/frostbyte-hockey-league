-- v5.99 (2026-12-21): a change of position group starts the playoff eligibility count over.
--
-- Commissioner, 2026-12-21: "If a player changes position, their playoff eligibility game counter should reset for their
-- new position."
--
-- Before: the count toward the playoff floor (public.playoff_eligibility_gp, v4.61) was every regular-season final the
-- player has a line in at the position group they are registered at now, whenever it was played. An approved position change
-- rewrites the registered position, so games already played at the new group while the player was registered at another one
-- counted the moment the change was approved (Rule 2.9 said so, v4.90: "whether played before or after the change"). A
-- player could fill in at another group for weeks and take those games along with the change.
--
-- What changes, from Season 2 on (Season 1 keeps public.regular_gp, every game at every position):
--   1. public.position_group_changes (new, private: RLS on, no policy, no client grant): one row each time a player's
--      registered position group (public._registered_group) changes from one of F, D, G to another, with the moment their
--      games at the new group count from. Written by the trigger in 2 and by the backfill below.
--   2. public._note_position_group_change (new, trigger, on season_registrations and roster_spots, after an update of the
--      position): records the change whoever makes it: a decided position change request, the commissioner's edit
--      (set_player_position) or a commissioner's change to a sign-up. A change inside a group (center to left wing) is not a
--      change of group and writes nothing: the count is the group's, and it goes on. The roster spot's position is the
--      registered one only for a player with no sign-up that season (public._registered_group), so the spot's trigger writes
--      only for them.
--      A change reversed before the player plays another regular-season game counts as never made: the group the player
--      returns to counts from where it did before, so an approval made by mistake and put right costs nobody their games.
--      (Without this, putting it right would itself start the count over at zero.)
--   3. public._playoff_counts_from(season, profile) (new, internal): the ONE definition of the moment the player's games
--      count from, by their latest change into the group they are registered at now; null (the season's start) for a player
--      who never changed group. public.playoff_eligibility_gp and public.playoff_eligibility_board (its set-based twin)
--      count only games whose puck drop is at or after it, and only the office's games-played adjustments (gp_credits)
--      recorded since it: the count starts at zero. Everything that reads the count follows: the playoff lineup gate
--      (set_game_lineup), Rule 9.3 award eligibility, the violation flag and the statistical titles.
--   4. public.playoff_count_starts(season) (new, anon and authenticated may call it): the players whose count started over
--      and the moment it counts from, for the site's own count. s2_league's sign-up rows carry it as counts_from: the
--      registered group is the sign-up's, a training camp pool player has a sign-up and no roster spot, and a change to a
--      sign-up already makes open pages read that section again. s2_league runs with the visitor's rights, so the table
--      itself stays private and this returns only those two columns.
--   5. decide_position_change's message to the member and set_player_position's reply to the commissioner say what happened
--      to the count (public._position_change_note, new, internal): it starts over at zero, or it goes on because the change
--      was reversed in time.
--   6. office_delete_member's v_history list names position_group_changes.profile_id, a new foreign key to profiles: the door
--      refuses to delete anyone while a foreign key has no rule there (v5.57's sixth record). The row stays, naming the
--      account's tombstone, like the games it counts.
-- Not changed: the floor itself and its proration (player_playoff_floor), the statistics (every game still counts), Rule
-- 9.2's titles count games at the title's own position as before, and a withdrawn sign-up filed again at another position
-- (a first sign-up declares the position freely, v4.99) writes no row.
-- shortcut: a member who withdraws a sign-up mid-season and signs up again at another group is not caught, revisit if a
-- withdrawal becomes a way around the position change request (Rule 2.9)
-- shortcut: the site learns of a restart from the sign-up row, so a rostered player with no sign-up (none on 2026-12-21)
-- would show their old count on the site while the lineup gate holds them to the new one, revisit if a club may roster one
--
-- Backfill: the changes of group approved since Season 2's first regular-season puck drop (admin_audit), so the count is
-- right for them from now on. Two on 2026-12-19 and 2026-12-20 (UTC): one player's count at their new group goes from three
-- games to zero, the other had none at theirs either way.
--
-- REHEARSAL (2026-12-21 about 12:35 PM ET, on production, in one transaction that ended in an uncaught raise; the probe player had
-- three finals at forward and three in goal while registered at center): this whole record, then
--   P1  of 287 season rows (Seasons 1 and 2), one changed: the backfilled player, 3 to 0. Two players have a restart.
--   P2  a request from center to goaltender approved: the count went from 3 to 0, one row was written, and the member's
--       message ended "The playoff eligibility count starts over at zero at the new position group (Rule 2.9)."
--   P3  put back before another game: 3 again, no restart left, and the reply said the count goes on as it was.
--   P4  changed once more: 0, "starts over at zero". P5 after three games in goal since that change, changed back: 0.
--   P6  center to left wing: no row. (Its reply repeated P5's sentence: every probe shares one transaction here, and
--       public._position_change_note reads the changes made in its own. Rechecked alone once this was live, below.)
--   P7  the office's adjustments, 4 recorded before the restart and 2 after: 2, in the one count and in the board.
--   P8  a player with no sign-up whose roster spot went from left wing to right defense: one row, 0 in both.
--   P9  players the board counts differently from the one count: 0.
--   P10 a signed-out visitor: the whole league read in 151 ms, 143 sign-ups, each with the counts_from key, two with a date;
--       Season 1's 149 with none; the table and the internal function refused.
--   P11 foreign keys to a member with no rule in the delete door: none. The board takes 29 ms.
--
-- Applied 2026-12-21 as migration v599_position_change_resets_count (17:47 UTC), this file's text from "set local
-- lock_timeout" on. Read back after: the six functions created whole are this file's bodies (md5 of prosrc); two rows
-- written; every other player's count, floor and eligibility unchanged in Seasons 1 and 2 (md5 of the board before and after);
-- a signed-out visitor's league read carries counts_from on all 144 sign-ups, two with a date.
-- P6 alone, rolled back: a player with 6 games at forward, center to left wing by the commissioner and then to right wing by a
-- request: 6 throughout, no row, and neither the reply nor the decision message mentions the count.
-- tools/sql/grant-audit.sql returned zero rows for this version's objects. It returned two in all, both column-not-granted for
-- v5.85's market_pool_requests.asked_available and asked_eligible, as the records of v5.87, v5.91 and v5.97 found.

set local lock_timeout = '500ms';   -- a migration waits on nobody the site is reading behind (the final block takes the locks)

do $pre$
declare r record;
begin
  for r in select * from (values
      ('public.playoff_eligibility_gp(uuid,uuid)', '1022415031a139ab70279be77d43bb87'),
      ('public.playoff_eligibility_board(uuid)', 'fd4f24b163f08a20ba1f08a10e47a51a'),
      ('public.decide_position_change(uuid,boolean,text)', '0883c2ea1629657223f2b8080885761b'),
      ('public.set_player_position(uuid,hockey_position)', '02b1798ea31177f671ed7b7711d130a9'),
      ('public.office_delete_member(uuid,text,text)', '71f885e888aeb336b2886f85b2b7ac67'),
      ('public.s2_league(integer,text[],uuid[])', 'c6fb793125e9aa24270356d1a58b068a')) v(fn, h)
  loop
    if (select md5(p.prosrc) from pg_proc p where p.oid = r.fn::regprocedure) is distinct from r.h then
      raise exception 'v5.99: % is not the definition this record was written against (read 2026-12-21)', r.fn;
    end if;
  end loop;
end $pre$;

-- 1. the record of changes of position group ----------------------------------------------------------------------------
create table public.position_group_changes (
  id               bigint generated always as identity primary key,
  season_id        uuid not null,
  profile_id       uuid not null,
  from_group       text not null check (from_group in ('F', 'D', 'G')),
  to_group         text not null check (to_group in ('F', 'D', 'G')),
  changed_at       timestamptz not null default clock_timestamp(),
  counts_from      timestamptz,   -- games at to_group count toward the floor from here; null: from the season's start
  prev_counts_from timestamptz,   -- the same for from_group before this change, put back when the change is reversed unplayed
  constraint position_group_changes_moves check (from_group <> to_group)
);
comment on table public.position_group_changes is
  'v5.99 (Rule 2.9): each change of a player''s registered position group and the moment their games at the new group count toward the playoff floor from. Private: written by triggers, read through playoff_count_starts and the count functions.';
create index position_group_changes_player on public.position_group_changes (season_id, profile_id, id desc);
alter table public.position_group_changes enable row level security;
revoke all on public.position_group_changes from public, anon, authenticated;
revoke all on sequence public.position_group_changes_id_seq from public, anon, authenticated;

-- 2. the moment the count starts from ------------------------------------------------------------------------------------
create or replace function public._playoff_counts_from(p_season uuid, p_profile uuid)
 returns timestamptz
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  /* v5.99 (commissioner, 2026-12-21): "If a player changes position, their playoff eligibility game counter should reset for
     their new position." The one definition: the player's latest change into the group they are registered at now. Null
     when they never changed group, or the change was reversed before they played again: the count is the season's.
     public.playoff_eligibility_board's reset CTE is its set-based twin. */
  select c.counts_from
    from public.position_group_changes c
   where c.season_id = p_season and c.profile_id = p_profile
     and c.to_group = public._registered_group(p_season, p_profile)
   order by c.id desc
   limit 1
$function$;
revoke all on function public._playoff_counts_from(uuid, uuid) from public, anon, authenticated;

-- 3. writing the changes down --------------------------------------------------------------------------------------------
create or replace function public._note_position_group_change()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.99 (commissioner, 2026-12-21: "If a player changes position, their playoff eligibility game counter should reset for
   their new position."; Rule 2.9): a player's registered position group changed, so their games toward the playoff floor
   count from now. The registered group is public._registered_group's: the sign-up's position, so a change to a sign-up is
   recorded whoever makes it (decide_position_change, set_player_position, a commissioner's edit); the roster spot's
   position only for a player with no sign-up that season.
   A change reversed before the player plays another regular-season game is as if it had never been made: the group they
   return to counts from where it did before. An approval made by mistake and put right costs nobody their games; without
   this, putting it right would start the count over too. "Plays" is a box-score line, whatever the position. Only a change
   that started the count over can be put back (counts_from = changed_at): approved, put back and approved again, the third
   change starts the count over like the first. */
declare
  v_from text; v_to text; v_now timestamptz := clock_timestamp(); v_last public.position_group_changes; v_counts timestamptz;
begin
  if tg_table_name = 'roster_spots' and exists (select 1 from public.season_registrations r
       where r.season_id = new.season_id and r.profile_id = new.profile_id) then
    return null;   /* the sign-up's position is the registered one; its own trigger records the change */
  end if;
  if old.position is null or new.position is null then return null; end if;   /* a group on one side only is not a change */
  v_from := public.pos_group(old.position); v_to := public.pos_group(new.position);
  if v_from = v_to then return null; end if;   /* center to left wing: the count is the group's, and it goes on */
  select * into v_last from public.position_group_changes c
   where c.season_id = new.season_id and c.profile_id = new.profile_id order by c.id desc limit 1;
  if v_last.id is not null and v_last.to_group = v_from and v_last.from_group = v_to and v_last.counts_from = v_last.changed_at
     and not exists (select 1 from public.game_stats gs join public.games g on g.id = gs.game_id
                      where gs.profile_id = new.profile_id and g.season_id = new.season_id
                        and coalesce(g.stage, 'regular') = 'regular' and not coalesce(g.voided, false)
                        and g.scheduled_at >= v_last.changed_at) then
    v_counts := v_last.prev_counts_from;
  else
    v_counts := v_now;
  end if;
  insert into public.position_group_changes (season_id, profile_id, from_group, to_group, changed_at, counts_from, prev_counts_from)
  values (new.season_id, new.profile_id, v_from, v_to, v_now, v_counts,
          case when v_last.to_group = v_from then v_last.counts_from end);
  return null;
end $function$;
revoke all on function public._note_position_group_change() from public, anon, authenticated;

-- the changes of group approved since this season's first regular-season puck drop. Before it there is no game to count, and
-- the audit row carries the position the request named ("C -> RD") and the moment it was decided
insert into public.position_group_changes (season_id, profile_id, from_group, to_group, changed_at, counts_from)
select x.season_id, x.profile_id, x.f, x.t, x.at, x.at
  from (select s.id season_id, (a.detail->>'profile')::uuid profile_id, a.created_at at,
               public.pos_group(split_part(a.detail->>'change', ' -> ', 1)::public.hockey_position) f,
               public.pos_group(split_part(a.detail->>'change', ' -> ', 2)::public.hockey_position) t
          from public.admin_audit a
          join public.seasons s on s.id = public.current_season_id()
         where a.action = 'decide_position_change' and (a.detail->>'approve')::boolean
           and a.detail->>'change' ~ '^(C|LW|RW|LD|RD|D|G) -> (C|LW|RW|LD|RD|D|G)$'
           and a.created_at >= (select min(g.scheduled_at) from public.games g
                                 where g.season_id = s.id and coalesce(g.stage, 'regular') = 'regular' and not coalesce(g.voided, false))) x
 where x.f <> x.t
 order by x.at;

-- 4. the count ----------------------------------------------------------------------------------------------------------
create or replace function public.playoff_eligibility_gp(p_season uuid, p_profile uuid)
 returns integer
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  /* v4.61: the games a player has toward the playoff floor (Rule 8.3). The ONE count the playoff lineup gate
     (set_game_lineup), Rule 9.3 award eligibility (award_eligible) and the season board (playoff_eligibility_board, its
     set-based twin) read. Every game still counts for statistics: games played is public.regular_gp, and the season
     lines and titles read the box scores; this is only what counts toward eligibility.
     A season without the Season 2 market (Season 1): public.regular_gp, unchanged, every position counted.
     Season 2 on (public.market_on), commissioner, 2026-11-24: "to be playoff eligible, a player must play at least 6
     games at their signed up position group, so forward, defense, or goalie." The regular-season finals in which the
     player has a line at their registered group (public._registered_group): in goal by game_stats.is_goalie, a skater's
     line by the position the box score records (C, LW and RW forward; D, LD and RD defense). A restarted game with a line
     in each role counts once in each group (v4.11). The office's private adjustments (gp_credits) are added as
     regular_gp adds them; they are never shown, so this function has no client grant. */
  /* v5.99 (commissioner, 2026-12-21): "If a player changes position, their playoff eligibility game counter should reset
     for their new position." Only games whose puck drop is at or after public._playoff_counts_from (their latest change
     into the group they are registered at now; null for a player who never changed group) count, and only adjustments
     recorded since it: the count starts over at zero. */
  select case when not public.market_on(p_season) then public.regular_gp(p_season, p_profile)
              else (with me as materialized (   -- read once, not per line
                      select public._registered_group(p_season, p_profile) g,
                             public._playoff_counts_from(p_season, p_profile) since)
                    select (select count(distinct g.id)::int
                              from public.game_stats gs join public.games g on g.id = gs.game_id
                             where gs.profile_id = p_profile and g.season_id = p_season and coalesce(g.stage, 'regular') = 'regular'
                               and g.status = 'final' and not coalesce(g.voided, false)
                               and (me.since is null or g.scheduled_at >= me.since)
                               and (case when coalesce(gs.is_goalie, false) then 'G' when public.pos_group(gs.position) = 'D' then 'D' else 'F' end)
                                   = me.g)
                           + coalesce((select sum(c.games)::int from public.gp_credits c
                                        where c.season_id = p_season and c.profile_id = p_profile
                                          and (me.since is null or c.created_at >= me.since)), 0)
                      from me)
         end
$function$;

create or replace function public.playoff_eligibility_board(p_season uuid)
 returns table(profile_id uuid, gp integer, floor_gp integer, eligible boolean)
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  /* v4.57: the set-based twin of public.regular_gp (gp), public.player_playoff_floor (floor_gp) and public.award_eligible
     (eligible), for every player with a regular-season line in the season (sql/2026-11-24-title-board-setbased-v457.sql).
     Change it together with those three. */
  /* v4.61: gp is now the twin of public.playoff_eligibility_gp, the games toward the floor: regular_gp's count in a season
     without the Season 2 market, and from Season 2 on the games at the player's registered position group, the office's
     adjustments added either way (sql/2026-11-24-s2-playoff-rules-v461.sql). The rows are unchanged: every player with a
     regular-season line, whatever group it was at. */
  /* v5.99 (commissioner, 2026-12-21): "If a player changes position, their playoff eligibility game counter should reset
     for their new position." From Season 2 on the count starts over at a change of position group: the reset CTE is the
     twin of public._playoff_counts_from (sql/2026-12-21-position-change-resets-count-v599.sql). */
  -- MATERIALIZED: computed once; inlined, the planner repeats playoff_min_gp (season_rules) for every player (276 ms)
  with se as materialized (
    select public.playoff_min_gp(p_season) fl0,
           (select s.number from public.seasons s where s.id = p_season) num,
           (select min(g.scheduled_at) from public.games g
             where g.season_id = p_season and coalesce(g.stage, 'regular') = 'regular' and not coalesce(g.voided, false)) opened,
           public.market_on(p_season) mk),
  -- v5.99: the moment each player's games at a group count from, by their latest change into it; no row, or null: the
  -- season's start
  reset as (
    select distinct on (c.profile_id, c.to_group) c.profile_id, c.to_group, c.counts_from
      from public.position_group_changes c
     where c.season_id = p_season
     order by c.profile_id, c.to_group, c.id desc),
  -- regular_gp's count: distinct regular-season finals with a line; v4.61: and the same count per group of the line, by
  -- playoff_eligibility_gp's rule (in goal by is_goalie, else defense when public.pos_group of the recorded position is
  -- D, else forward). se.mk comes first so a season without the market never calls pos_group (it is not inlined).
  lines as (
    select gs.profile_id, count(distinct g.id)::int n,
           (count(distinct g.id) filter (where se.mk and coalesce(gs.is_goalie, false)
                                          and (rg.counts_from is null or g.scheduled_at >= rg.counts_from)))::int n_g,
           (count(distinct g.id) filter (where se.mk and not coalesce(gs.is_goalie, false) and public.pos_group(gs.position) = 'D'
                                          and (rd.counts_from is null or g.scheduled_at >= rd.counts_from)))::int n_d,
           (count(distinct g.id) filter (where se.mk and not coalesce(gs.is_goalie, false) and public.pos_group(gs.position) <> 'D'
                                          and (rf.counts_from is null or g.scheduled_at >= rf.counts_from)))::int n_f
      from public.game_stats gs join public.games g on g.id = gs.game_id
      cross join se
      left join reset rg on rg.profile_id = gs.profile_id and rg.to_group = 'G'
      left join reset rd on rd.profile_id = gs.profile_id and rd.to_group = 'D'
      left join reset rf on rf.profile_id = gs.profile_id and rf.to_group = 'F'
     where gs.profile_id is not null and g.season_id = p_season and coalesce(g.stage, 'regular') = 'regular'
       and g.status = 'final' and not coalesce(g.voided, false)
     group by gs.profile_id),
  -- v4.61: the count toward the floor; the group is read once per player (public._registered_group)
  played as (
    select l.profile_id, k.grp,
           case when not se.mk then l.n
                else coalesce((case k.grp when 'G' then l.n_g when 'D' then l.n_d when 'F' then l.n_f end), 0)
           end n
      from lines l cross join se
      cross join lateral (select case when se.mk then public._registered_group(p_season, l.profile_id) end grp) k),
  -- player_playoff_floor: the FIRST roster spot this season, current or archived
  joined as (
    select x.profile_id, min(x.t) t from (
      select rs.profile_id, rs.created_at t from public.roster_spots rs where rs.season_id = p_season
      union all
      select r.profile_id, r.spot_created_at from public.roster_spot_removals r where r.season_id = p_season) x
     group by x.profile_id),
  -- player_playoff_floor: the player's club is the one they are on now, else the last one they were removed from
  club as (
    select distinct on (x.profile_id) x.profile_id, x.team_id from (
      select rs.profile_id, rs.team_id, 0 k, extract(epoch from rs.created_at) o
        from public.roster_spots rs where rs.season_id = p_season
      union all
      select r.profile_id, r.team_id, 1, -extract(epoch from r.removed_at)
        from public.roster_spot_removals r where r.season_id = p_season) x
     order by x.profile_id, x.k, x.o)
  select p.profile_id, p.n + coalesce(cr.g, 0), f.fl,
         p.n + coalesce(cr.g, 0) >= f.fl
         and not exists (select 1 from public.suspensions s where s.profile_id = p.profile_id and s.status = 'active'
                           and s.mode = 'seasons' and s.until_season >= se.num)
    from played p
    cross join se
    left join joined j on j.profile_id = p.profile_id
    left join club c on c.profile_id = p.profile_id
    left join lateral (select count(*) total, count(*) filter (where g.scheduled_at >= j.t) left_n
                         from public.games g
                        where g.season_id = p_season and coalesce(g.stage, 'regular') = 'regular'
                          and not coalesce(g.voided, false) and c.team_id in (g.home_team_id, g.away_team_id)) cg on true
    left join lateral (select sum(cc.games)::int g from public.gp_credits cc
                        where cc.season_id = p_season and cc.profile_id = p.profile_id
                          -- v5.99: only an adjustment recorded since the count started over (grp is null in Season 1)
                          and (p.grp is null or cc.created_at >= coalesce((select r.counts_from from reset r
                                 where r.profile_id = p.profile_id and r.to_group = p.grp), '-infinity'))) cr on true
    cross join lateral (select se.fl0::numeric * cg.left_n / nullif(cg.total, 0) x) sh
    /* v4.00 (commissioner, 2026-10-13): "Round down at .4". The share rounds to the nearest game, a fraction of .4
       or less down and anything above it up: 16 x 45 / 54 = 13.33 is 13; 16 x 50 / 54 = 14.81 is 15. */
    cross join lateral (select case
                                 when coalesce(se.fl0, 0) <= 0 then 0
                                 when se.opened is null or j.t is null or j.t <= se.opened then se.fl0
                                 when c.team_id is null or coalesce(cg.total, 0) = 0 then se.fl0
                                 else least(se.fl0, (case when sh.x - floor(sh.x) > 0.4 then ceil(sh.x) else floor(sh.x) end)::int)
                               end fl) f
$function$;

-- 5. for the site -------------------------------------------------------------------------------------------------------
create or replace function public.playoff_count_starts(p_season uuid)
 returns table(profile_id uuid, counts_from timestamptz)
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  /* v5.99 (Rule 2.9): the players whose playoff eligibility count started over at a change of position group this season,
     and the moment it counts from. The site counts the games itself from the box scores (M.floorGames), so it needs the
     moment and nothing else; public.position_group_changes stays private. */
  select x.profile_id, x.counts_from
    from (select distinct on (c.profile_id) c.profile_id, c.counts_from
            from public.position_group_changes c
           where c.season_id = p_season and c.to_group = public._registered_group(p_season, c.profile_id)
           order by c.profile_id, c.id desc) x
   where x.counts_from is not null
$function$;
revoke all on function public.playoff_count_starts(uuid) from public;
grant execute on function public.playoff_count_starts(uuid) to anon, authenticated;

create or replace function public._position_change_note(p_season uuid, p_profile uuid)
 returns text
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  /* v5.99 (Rule 2.9): what a change of position made in this transaction did to the player's playoff eligibility count, in
     words, for the decision message and the commissioner's reply. Empty when the position group did not change, and in a
     season without the Season 2 market, whose count takes every position */
  select coalesce((select case when c.counts_from = c.changed_at
                               then ' The playoff eligibility count starts over at zero at the new position group (Rule 2.9).'
                               else ' The change back came before another regular-season game, so the playoff eligibility count goes on as it was (Rule 2.9).' end
                     from public.position_group_changes c
                    where c.season_id = p_season and c.profile_id = p_profile and c.changed_at >= transaction_timestamp()
                      and public.market_on(p_season)
                    order by c.id desc limit 1), '')
$function$;
revoke all on function public._position_change_note(uuid, uuid) from public, anon, authenticated;

do $patch$
declare
  r record; d text; n int;
begin
  for r in select * from (values
      /* the member is told what the approval did to their count */
      ('public.decide_position_change(uuid,boolean,text)',
       $a$'. The Discord position role follows within a few minutes.'$a$,
       $b$'. The Discord position role follows within a few minutes.' || public._position_change_note(v_season, req.profile_id)$b$),
      /* and the commissioner, on their own edit */
      ('public.set_player_position(uuid,hockey_position)',
       $a$their sign-up position is now ' || public._pos_word(p_position) || '.' end;$a$,
       $b$their sign-up position is now ' || public._pos_word(p_position) || '.' end || public._position_change_note(v_sid, p_profile);   -- v5.99$b$),
      ('public.office_delete_member(uuid,text,text)',
       $a$'player_position_overalls.profile_id', 'random_assignments.profile_id',$a$,
       $b$'player_position_overalls.profile_id', 'position_group_changes.profile_id', 'random_assignments.profile_id',$b$),
      ('public.s2_league(integer,text[],uuid[])',
       $a$'created_at', rp.created_at, 'waived_at', rp.waived_at)$a$,
       $b$'created_at', rp.created_at, 'waived_at', rp.waived_at,
                  /* v5.99 (Rule 2.9): the moment their playoff count started over at a change of position group; null for a
                     player who never changed group */
                  'counts_from', ps.counts_from)$b$),
      ('public.s2_league(integer,text[],uuid[])',
       $a$from public.registration_pool() rp where rp.season_id = v_sid))$a$,
       $b$from public.registration_pool() rp left join public.playoff_count_starts(v_sid) ps on ps.profile_id = rp.profile_id
          where rp.season_id = v_sid))$b$)) v(fn, a, b)
  loop
    d := pg_get_functiondef(r.fn::regprocedure);
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception 'v5.99: an anchor in % was found % times', r.fn, n; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $patch$;

-- 6. self-checks --------------------------------------------------------------------------------------------------------
do $chk$
declare v_s uuid := public.current_season_id(); f text; j jsonb;
begin
  /* the site's one league read still runs, and its sign-up rows carry the restarts: plpgsql finds a bad column only when the
     function runs, and every page starts with this read */
  j := public.s2_league(null, array['signups'], null) -> 'signups';
  if jsonb_array_length(j) is distinct from (select count(*)::int from public.registration_pool() rp where rp.season_id = v_s)
     or (select count(*) from jsonb_array_elements(j) x where x->>'counts_from' is not null)
          is distinct from (select count(*) from public.playoff_count_starts(v_s) c join public.registration_pool() rp on rp.profile_id = c.profile_id and rp.season_id = v_s) then
    raise exception 'v5.99 check: the league read''s sign-ups do not carry the restarts';
  end if;
  /* every backfilled player's latest change led to the group they are registered at now */
  select string_agg(x.profile_id::text, ', ') into f
    from (select distinct on (c.profile_id) c.profile_id, c.to_group from public.position_group_changes c
           where c.season_id = v_s order by c.profile_id, c.id desc) x
   where x.to_group is distinct from public._registered_group(v_s, x.profile_id);
  if f is not null then raise exception 'v5.99 check: the last recorded change does not match the registered group of %', f; end if;
  /* the twin counts every player as the one count does, this season and the last */
  select string_agg(format('%s %s (%s against %s)', s.number, e.profile_id, e.gp, public.playoff_eligibility_gp(s.id, e.profile_id)), ', ') into f
    from public.seasons s cross join lateral public.playoff_eligibility_board(s.id) e
   where s.number in (1, 2) and e.gp is distinct from public.playoff_eligibility_gp(s.id, e.profile_id);
  if f is not null then raise exception 'v5.99 check: the season board disagrees with playoff_eligibility_gp: %', f; end if;
  if (select p.prosrc from pg_proc p where p.oid = 'public.office_delete_member(uuid,text,text)'::regprocedure)
       not like '%''position_group_changes.profile_id''%' then
    raise exception 'v5.99 check: the member-delete door has no rule for position_group_changes.profile_id';
  end if;
  if has_table_privilege('anon', 'public.position_group_changes', 'select') or has_table_privilege('authenticated', 'public.position_group_changes', 'select')
     or has_table_privilege('authenticated', 'public.position_group_changes', 'insert,update,delete')
     or has_any_column_privilege('anon', 'public.position_group_changes', 'select') then
    raise exception 'v5.99 check: the API roles reach position_group_changes';
  end if;
  if exists (select 1 from unnest(array['public._playoff_counts_from(uuid,uuid)', 'public._note_position_group_change()',
                                        'public._position_change_note(uuid,uuid)', 'public.playoff_eligibility_gp(uuid,uuid)',
                                        'public.playoff_eligibility_board(uuid)']) x(fn)
              where has_function_privilege('anon', x.fn, 'execute') or has_function_privilege('authenticated', x.fn, 'execute')) then
    raise exception 'v5.99 check: an internal function is callable through the API';
  end if;
  if not (has_function_privilege('anon', 'public.playoff_count_starts(uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.playoff_count_starts(uuid)', 'execute')
          and has_function_privilege('anon', 'public.s2_league(integer,text[],uuid[])', 'execute')
          and has_function_privilege('authenticated', 'public.decide_position_change(uuid,boolean,text)', 'execute')) then
    raise exception 'v5.99 check: a function lost its client grant';
  end if;
end $chk$;

-- 7. the locks: last, and briefly ----------------------------------------------------------------------------------------
-- a foreign key and a trigger each block writes to the table they name until this record commits, so nothing slow comes after
do $locks$
begin
  perform set_config('lock_timeout', '500ms', true);
  alter table public.position_group_changes
    add constraint position_group_changes_season_fk foreign key (season_id) references public.seasons(id),
    add constraint position_group_changes_profile_fk foreign key (profile_id) references public.profiles(id);
  create trigger note_position_group_change_trg after update of position on public.season_registrations
    for each row when (old.position is distinct from new.position) execute function public._note_position_group_change();
  create trigger note_position_group_change_trg after update of position on public.roster_spots
    for each row when (old.position is distinct from new.position) execute function public._note_position_group_change();
end $locks$;
