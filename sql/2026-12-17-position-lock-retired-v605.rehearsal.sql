-- v5.84 rehearsal for sql/2026-12-17-position-lock-retired-v605.sql. One transaction on production, rolled back by the
-- closing raise. The record's preconditions run first; its locks block runs last, then one one-row probe and the raise,
-- so public.seasons is locked for milliseconds (TRAP, 2026-12-17: a lock a rehearsal holds stalls every visitor's
-- s2_league, and anon gives up at 3 s). Run it outside a game night's lineup and puck-drop hours.

-- 1. the record's first statement and its do $pre$ block, verbatim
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
-- 2. the record's do $locks$ block, verbatim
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

-- 3. a write that turns the lock on is refused; then the closing raise
do $r$
declare v_ok boolean := false; v_id uuid; v_off int; v_all int;
begin
  select s.id into v_id from public.seasons s order by s.number desc limit 1;
  /* the expected refusal (23514) is caught in this inner block alone; the raise that closes the rehearsal is not */
  begin
    update public.seasons set position_locks = true where id = v_id;
  exception when check_violation then v_ok := true;
  end;
  if not v_ok then raise exception 'REHEARSAL FAILED: a season took the lock'; end if;
  select count(*) filter (where not public.position_locks_on(s.id)), count(*) into v_off, v_all from public.seasons s;
  raise exception 'REHEARSAL (rolled back): seasons_no_position_lock_chk in force; % of % seasons answer no lock; a write setting the lock was refused (23514)',
    v_off, v_all;
end $r$;
-- Expected: REHEARSAL (rolled back): seasons_no_position_lock_chk in force; 2 of 2 seasons answer no lock; a write
-- setting the lock was refused (23514). If the locks block's own check raises instead, the server deparses the constraint
-- differently: correct the expected text in the record to what it shows, never drop the check.