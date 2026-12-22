-- v5.84 (2026-12-17): there is no position lock, in any season. seasons.position_locks, the season setting v3.40 made of
-- the lock, is held false by a check constraint, so no season can turn a lock back on: not a save in the Control Center,
-- not a direct write to the row, not a later migration that forgets the ruling.
-- Numbering: built and rehearsed as v5.84, shipped as v6.05 (other sessions claimed v5.85 to v5.87 as build
-- numbers, and the releases numbered v5.88 to v6.04 shipped first). The comments and errors below keep v5.84;
-- the migration keeps its name, v584d_position_lock_retired.
--
-- The commissioner, 2026-12-17 (relayed by the main session): "remember, there is no position lock, so any player can
-- play any position at the end of the day, so even if both team goalies do no have availability to play, someone else on
-- the roster can still play goalie. The rule is only that if you do not play the game in your position group, the game
-- will not count as a playoff eligibility game, however the game would still count towards your stats." Approving the
-- position-ruling list the same day: "Approve all (a)". Q1 (a): the lock is deleted from the rulebook, and a lock in a
-- later season would come back as a new rule, not as this setting.
--
-- What was there. v3.40 (sql/2026-09-26-opening-week-rule-changes.sql), on the announcement of 2026-09-26 ("Position
-- locks are being removed entirely(for now)"), kept the lock as a season setting because of "(for now)":
-- seasons.position_locks, boolean, not null, default false, read through public.position_locks_on(season). It is false
-- for Season 1 and Season 2. What reads it:
--   public.lineup_slot_ok: the refusal "Rule 2.1: ... cannot be dressed at ...", reached through set_game_lineup,
--     set_team_line and guard_lineup_positions_trg on public.lineups;
--   public.review_game_records: the "Out of position" finding (logged once, 2026-09-26 01:33 UTC);
--   public.s2_league: the season's 'position_locks' key, which no Season 2 page reads;
--   (public._post_lock_notices names it only in a v5.84 comment, and the camp alert release reads it nowhere: built as
--   v5.83, applied as v587_unrequested_camp_player on 2026-12-18 00:18 UTC, its self-check refuses a position_locks_on
--   clause in _relink_member_lines; adversarial review, 2026-12-17, finding F4);
--   the classic site's CG.posLocksOn (src/live/part_live.js), its lineup builder and its line creator, in a page the root
--     no longer serves (tools/site-build.cjs, ROOT = "s2").
-- Nothing writes it: flip_season_status inserts the next season without it, and start_next_season and both season
-- editors never name it. But the policy "commissioner writes seasons" lets a signed-in commissioner write any column of
-- the row through the API (anon and authenticated hold table-wide INSERT and UPDATE), and SQL or the dashboard's table
-- editor can write it too, so one stray write would have brought Season 1's lock back, with its refusals and its
-- findings. The Season 2 survey's "Bring back position locks" was a poll, never a switch: it closed with the Season 2
-- sign-ups (2026-12-11, 11:59 PM ET) and stored words only.
--
-- What changes:
--   1. seasons_no_position_lock_chk, check (position_locks = false): a write that sets the lock is refused (23514),
--      whoever makes it, and a new season takes the default.
--   2. The column's comment says so, under its v3.40 text.
-- Not changed, on purpose:
--   public.position_locks_on and the column stay: lineup_slot_ok and review_game_records call the function, and every
--   reader above keeps working and answers "no lock" for every season. This record re-creates neither reader.
-- shortcut: the dead lock readers stay (lineup_slot_ok's Rule 2.1 branch, review_game_records' "Out of position" block,
--   s2_league's 'position_locks' key, CG.posLocksOn and the classic builder's branches), until the next release that
--   re-creates review_game_records or lineup_slot_ok: delete them there, then this constraint, position_locks_on and
--   the column with them.
-- Locks: the alter takes ACCESS EXCLUSIVE on public.seasons, which every visitor's s2_league reads, and anon gives up at
--   3 s (TRAP, 2026-12-17). So every lock this record takes is in its final locks block, and only catalog reads follow
--   the alter. A lock timeout caps the WAIT, not the hold, and while the alter waits for its lock every new read of
--   public.seasons queues behind it: so the timeout is 500 ms, set as the record's first statement and again in the
--   block, under the 1 s deadlock_timeout so that in a deadlock this record is the side that fails (the pattern of the
--   Awards desk record, migration v583_awards_desk, built as v5.83 and shipped as v5.88; three reviewers judged 2 s too
--   long on 2026-12-17; adversarial check, 2026-12-17 evening (Eastern), finding F1: this line named the camp alert
--   release, which sets no timeout). If it times out, nothing is applied: run it again later.
-- REHEARSED on production in one transaction rolled back by a closing raise (the .rehearsal.sql beside this record):
--   Result: REHEARSAL (rolled back): seasons_no_position_lock_chk in force; 2 of 2 seasons answer no lock; a write
--   setting the lock was refused (23514). Run on 2026-12-22 at 16:01 UTC, after the rebase onto v6.00; afterwards there
--   was no constraint, no v5.84 column comment and no season with the lock: nothing stuck.

-- a lock wait past half a second fails the record (Locks, above)
set local lock_timeout = '500ms';

do $pre$
begin
  /* lineup_slot_ok and review_game_records call this function, and it must answer true or false */
  if to_regprocedure('public.position_locks_on(uuid)') is null
     or (select p.prorettype from pg_proc p where p.oid = 'public.position_locks_on(uuid)'::regprocedure) <> 'boolean'::regtype then
    raise exception 'v5.84 position lock: public.position_locks_on(uuid) is missing or does not answer true or false';
  end if;
  if exists (select 1 from pg_constraint c where c.conrelid = 'public.seasons'::regclass and c.conname = 'seasons_no_position_lock_chk') then
    raise exception 'v5.84 position lock: seasons_no_position_lock_chk already exists';
  end if;
  /* the ruling says no season has the lock: a season that does is a question for the commissioner, not for this record */
  if exists (select 1 from public.seasons s where s.position_locks) then
    raise exception 'v5.84 position lock: % has the lock on; ask the commissioner before this applies',
      (select string_agg(s.name, ', ' order by s.number) from public.seasons s where s.position_locks);
  end if;
end $pre$;

-- every lock this record takes, last: held for milliseconds; a wait past half a second fails the record instead
do $locks$
begin
  perform set_config('lock_timeout', '500ms', true);
  comment on column public.seasons.position_locks is 'v3.40: when true, a rostered player may be dressed only in their own position group (Rules 2.1, 5.2). Removed for Season 1 on 2026-09-26 by commissioner announcement; kept as a season setting because the announcement said "for now". v5.84 (commissioner, 2026-12-17: "there is no position lock, so any player can play any position at the end of the day"; Q1 (a), "Approve all (a)"): retired, held false in every season by seasons_no_position_lock_chk. A lock in a later season would be a new rule, not this setting. The column stays only while its readers do (position_locks_on and the functions that call it, and s2_league).';
  alter table public.seasons add constraint seasons_no_position_lock_chk check (position_locks = false);
  if (select pg_get_constraintdef(c.oid) from pg_constraint c
       where c.conrelid = 'public.seasons'::regclass and c.conname = 'seasons_no_position_lock_chk' and c.contype = 'c' and c.convalidated)
     is distinct from 'CHECK ((position_locks = false))' then
    raise exception 'v5.84 check: seasons_no_position_lock_chk is missing, not validated, or not "position_locks = false"';
  end if;
  if exists (select 1 from public.seasons s where public.position_locks_on(s.id)) then
    raise exception 'v5.84 check: position_locks_on answers true for a season';
  end if;
end $locks$;
--
-- Applied as migration v584d_position_lock_retired on 2026-12-22 at 19:32:54 UTC, within its 500 ms lock timeout; read
-- back at 19:34 UTC: seasons_no_position_lock_chk is in force and validated, and no season answers a lock.
-- tools/sql/grant-audit.sql returned, before and after, only the two rows v5.85 left, both column-not-granted for
-- market_pool_requests.asked_available and asked_eligible: v5.85's counts, private on purpose.
