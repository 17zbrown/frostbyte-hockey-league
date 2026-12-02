-- v4.90 (2026-12-01): a position change may be requested and approved until the trade deadline.
--
-- Commissioner, 2026-12-01: "Allow position change requests at any point up until the trade deadline. A player must
-- complete 6 games at their assigned position group to be eligible for playoffs."
--
-- Before: in a basic season, position changes closed at the sign-up cutoff (11:59 PM ET the day before the draft). The
-- second sentence already stands in the database: the playoff floor counts games at the group _registered_group returns,
-- which reads the season's sign-up position first, and an approved change rewrites that position (decide_position_change),
-- so after a change only games at the new group count. Nothing changes there.
--
-- What changes:
--   1. position_change_deadline(season): for a basic season it is the movement deadline (movement_deadline_at, Rule 2.4).
--      The full format keeps its Tuesday before the first pre-season game.
--   2. guard_position_change_deadline (BEFORE INSERT on action_requests): a basic season refuses a request once
--      moves_locked(season) is true, the one definition of "the deadline has passed" (it honors the commissioner's
--      override and the fixed deadline of v3.98). A commissioner is still let through, as before.
--   3. decide_position_change: the same test before an approval by anyone but a commissioner, with wording that fits the
--      format (it said "the Tuesday before the first pre-season game" in every format).
-- No grant changes (CREATE OR REPLACE keeps grants; both guards stay as they were granted).
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction on the live database, rolled back by a closing raise).
-- Inside it the current season's sign-up cutoff was moved two days into the past, so that an accepted request proves the
-- new rule and not the calendar; M is a signed-up member, K a member of league staff who is not a commissioner:
--   T1 after the sign-up cutoff and before the trade deadline, M's request is accepted, K approves it, the sign-up position
--      changes and _registered_group (what the playoff floor reads) returns the new group; T2 with moves locked, K cannot
--      approve a request that was still open ("Position changes closed at the trade deadline (Rule 2.9). This request can
--      still be denied..."); T3 with moves locked, M's new request is refused.
--   Result: REHEARSAL OK (rolled back): T1 after the sign-up cutoff a request is accepted, staff approve it and the playoff
--   floor reads the new group; T2 staff cannot approve after the trade deadline; T3 a request after the trade deadline is refused
--   Afterwards production held no rehearsal case, the override was "auto" and the sign-up cutoff was still ahead: nothing stuck.
-- Applied as migration v490_position_change_trade_deadline (2026-12-01); its self-checks passed and tools/sql/grant-audit.sql returned zero rows.

create or replace function public.position_change_deadline(p_season uuid)
 returns timestamp with time zone
 language sql
 stable
 set search_path to 'public'
as $function$
  /* Rule 2.9: basic format (v4.90, commissioner 2026-12-01: "up until the trade deadline"): the movement deadline of
     Rule 2.4; full format: 11:59 PM ET on the Tuesday before the first pre-season game, or the sign-up cutoff when no
     pre-season date is known */
  with s as (select * from public.seasons where id = p_season),
  gd as (
    select coalesce(
      (select min(g.scheduled_at at time zone 'America/New_York')::date
         from public.games g where g.season_id = p_season and g.stage = 'preseason'),
      (select (preseason_starts_at at time zone 'America/New_York')::date from s)
    ) as d
  )
  select case
    when (select format from s) = 'basic' then public.movement_deadline_at(p_season)
    when (select d from gd) is null then
      (select coalesce(signup_deadline_at, registration_deadline) from s)
    else
    (((select d from gd)
       - (case when ((extract(isodow from (select d from gd))::int - 2 + 7) % 7) = 0
               then 7
               else ((extract(isodow from (select d from gd))::int - 2 + 7) % 7) end) * interval '1 day'
     )::date + time '23:59') at time zone 'America/New_York'
  end;
$function$;

create or replace function public.guard_position_change_deadline()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_season uuid; v_deadline timestamptz;
begin
  if new.type <> 'position_change' then return new; end if;
  if public.is_commissioner() then return new; end if;
  v_season := coalesce(new.season_id,
    (select id from public.seasons where id = public.current_season_id()));
  /* v4.90 (commissioner, 2026-12-01): "Allow position change requests at any point up until the trade deadline." */
  if public.season_is_basic(v_season) then
    if public.moves_locked(v_season) then
      raise exception 'Position changes closed at the trade deadline (Rule 2.9). Your position is set for this season.';
    end if;
    return new;
  end if;
  v_deadline := public.position_change_deadline(v_season);
  if v_deadline is not null and now() > v_deadline then
    raise exception 'Position changes closed at 11:59 PM ET on the Tuesday before the first pre-season game (%). Your position is set for this season.',
      to_char(v_deadline at time zone 'America/New_York', 'Dy Mon FMDD HH12:MI AM');
  end if;
  return new;
end $function$;

do $patch$
declare
  v_old text[] := array[
    $o$if p_approve and not public.is_commissioner() and public.position_change_deadline(v_season) is not null and now() > public.position_change_deadline(v_season) then$o$,
    $o$raise exception 'Position changes closed at 11:59 PM ET on the Tuesday before the first pre-season game. This request can still be denied, but it can no longer be approved.';$o$];
  v_new text[] := array[
    $n$/* v4.90 (commissioner, 2026-12-01): a basic season closes position changes at the trade deadline (moves_locked) */
  if p_approve and not public.is_commissioner() and (case when public.season_is_basic(v_season) then public.moves_locked(v_season)
       else public.position_change_deadline(v_season) is not null and now() > public.position_change_deadline(v_season) end) then$n$,
    $n$raise exception 'Position changes closed %. This request can still be denied, but it can no longer be approved.',
      case when public.season_is_basic(v_season) then 'at the trade deadline (Rule 2.9)' else 'at 11:59 PM ET on the Tuesday before the first pre-season game' end;$n$];
  v_def text; i int;
begin
  for i in 1 .. 2 loop
    v_def := pg_get_functiondef('public.decide_position_change(uuid,boolean,text)'::regprocedure);
    if (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]) <> 1 then
      raise exception 'v4.90 patch %: the anchor in decide_position_change does not match exactly once', i;
    end if;
    execute replace(v_def, v_old[i], v_new[i]);
  end loop;
end $patch$;

do $chk$
declare d text;
begin
  d := pg_get_functiondef('public.decide_position_change(uuid,boolean,text)'::regprocedure);
  if d not like '%then public.moves_locked(v_season)%' or d not like '%at the trade deadline (Rule 2.9)%' then raise exception 'v4.90 check: decide_position_change'; end if;
  if pg_get_functiondef('public.guard_position_change_deadline()'::regprocedure) not like '%if public.moves_locked(v_season) then%' then raise exception 'v4.90 check: guard_position_change_deadline'; end if;
  if pg_get_functiondef('public.position_change_deadline(uuid)'::regprocedure) not like '%= ''basic'' then public.movement_deadline_at(p_season)%' then raise exception 'v4.90 check: position_change_deadline'; end if;
  if (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('position_change_deadline', 'guard_position_change_deadline', 'decide_position_change')) <> 3 then
    raise exception 'v4.90 check: an overload appeared';
  end if;
end $chk$;
