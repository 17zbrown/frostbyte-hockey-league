-- v4.87 (2026-12-01): the season flip serves no suspension.
--
-- Commissioner, 2026-12-01, asked whether to send the fixes a read-only review of v4.84 confirmed: "Yes, send all fixes".
-- This is that review's priority item, shipped on its own before Season 2's registration closes (Dec 11).
--
-- (v4.86 was taken by a parallel session's appeal migration, v486_appeal_any_time.)
--
-- Why: v4.84 replaced flip_season_status's silent UPDATE of season-long suspensions with "perform
-- public.mark_served_suspensions()" at its end, with no exception boundary. An error while serving ANY suspension would roll
-- back that tick's whole run: the movement-deadline latch, the upcoming-to-active flip, the registration close and open, and
-- the next season's insert (cron season-status-flip, every 10 minutes). The call also adds nothing: the suspension-served job
-- (every 5 minutes) runs the same function, and serves a season-long suspension, with the member's notice, within minutes of
-- its season completing.
-- What changes: the call is removed. The old silent UPDATE is NOT restored (it raced the job, and a suspension it served
-- first reached the member with no notice, against Rule 7.2). mark_served_suspensions stays the one door that serves.
-- Nothing here posts to Discord.
--
-- Applied as migration v487_season_flip_serves_none (2026-12-01); its self-checks passed and tools/sql/grant-audit.sql
-- returned zero rows (the "Applied as" line added in v4.92).
-- Rehearsal: sql/2026-12-01-season-flip-serves-none-v487.rehearsal.sql.
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R0
-- before: the flip serves through mark_served_suspensions; R1 record ran; R2 the flip left the due suspension active and
-- changed no suspension; mark_served_suspensions served it with 1 notice, a second run added 0; R3 one tick: Season 2
-- active, its sign-ups closed, Season 3 inserted upcoming with sign-ups open, no suspension changed". Afterwards production
-- still had the call in flip_season_status, two seasons (Season 2 upcoming) and no rehearsal suspension: nothing stuck.

do $patch$
declare
  a text := $a$  /* v4.84: a season-long suspension is served by mark_served_suspensions, the one door that also tells the member and
     the club (Rule 7.2); this flip marked them served silently and raced it */
  perform public.mark_served_suspensions();
$a$;
  b text := $b$  /* v4.87: the flip serves no suspension. Season-long ones are served by the suspension-served job (mark_served_suspensions,
     every 5 minutes), which tells the member (Rule 7.2). v4.84 called it here with no exception boundary, so an error serving
     any suspension rolled back this tick's latch, flip, registration change and next-season insert; before v4.84 the flip
     marked them served silently, racing that job */
$b$;
  v_old text := pg_get_functiondef('public.flip_season_status()'::regprocedure); v_new text; n int;
begin
  n := (length(v_old) - length(replace(v_old, a, ''))) / length(a);
  if n <> 1 then raise exception 'v4.87: the flip_season_status anchor matched % times', n; end if;
  execute replace(v_old, a, b);
  v_new := pg_get_functiondef('public.flip_season_status()'::regprocedure);
  if replace(v_new, b, a) <> v_old then raise exception 'v4.87: flip_season_status changed by more than the call'; end if;
end
$patch$;

do $check$
declare d text := pg_get_functiondef('public.flip_season_status()'::regprocedure);
begin
  if position('perform public.mark_served_suspensions()' in d) > 0 then raise exception 'v4.87 check: the flip still serves suspensions'; end if;
  if position('update public.suspensions' in d) > 0 then raise exception 'v4.87 check: the silent UPDATE is back'; end if;
  if position('perform public._latch_movement_deadlines();' in d) = 0 or position('update public.seasons set status = ''active''' in d) = 0 then
    raise exception 'v4.87 check: the flip lost its transitions';
  end if;
  if not exists (select 1 from cron.job where jobname = 'suspension-served' and active) then
    raise exception 'v4.87 check: the suspension-served job is not scheduled, so nothing would serve a season-long suspension';
  end if;
end
$check$;
