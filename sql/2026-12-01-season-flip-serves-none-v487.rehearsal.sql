-- Rehearsal for sql/2026-12-01-season-flip-serves-none-v487.sql. The main session runs it on production as ONE execute_sql
-- call: one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol
-- step 2). Agents never run it. Its probes move Season 2's dates, flip it, insert a suspension and serve it, which write
-- notices and may queue posts through pg_net; pg_net is transactional, so nothing leaves.
--
-- The record's text from "do $patch$" on is carried below byte for byte between the markers
-- (tools/season-flip-serves-none-v487.test.cjs pins it).
--
--   R0 before: flip_season_status ends with "perform public.mark_served_suspensions()".
--   R1 the record runs.
--   R2 a due season-long suspension (mode seasons, until Season 1, which is complete) of member Y: flip_season_status leaves
--      it active and changes no suspension; mark_served_suspensions serves it and tells Y once ("Your suspension is
--      over"); a second run adds nothing.
--   R3 the flip still makes its transitions: with Season 2's start and playoffs moved into the past (no trade deadline
--      week), one tick turns Season 2 active, closes its sign-ups and opens Season 3's, and changes no suspension.
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R0
-- before: the flip serves through mark_served_suspensions; R1 record ran; R2 the flip left the due suspension active and
-- changed no suspension; mark_served_suspensions served it with 1 notice, a second run added 0; R3 one tick: Season 2
-- active, its sign-ups closed, Season 3 inserted upcoming with sign-ups open, no suspension changed". Afterwards production
-- still had the call in flip_season_status, two seasons (Season 2 upcoming) and no rehearsal suspension: nothing stuck.

begin;

do $r0$
begin
  if position('perform public.mark_served_suspensions();' in pg_get_functiondef('public.flip_season_status()'::regprocedure)) = 0 then
    raise exception 'R0: flip_season_status does not call mark_served_suspensions now';
  end if;
  perform set_config('rh.log', 'R0 before: the flip serves through mark_served_suspensions', true);
end $r0$;

-- >>> record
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
-- <<< record

do $r2$
declare
  y uuid; sid uuid; snap0 text; snap1 text; n int; n2 int; st text; at0 timestamptz; at1 timestamptz; v_n int; s2 record; s3 record;
begin
  select p.id into y from public.profiles p where p.role = 'member' and not p.banned
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id and q.status = 'active')
   order by p.id limit 1;
  if y is null then raise exception 'R2: no member to suspend'; end if;
  insert into public.suspensions (profile_id, reason, mode, until_season, scope, venue)
    values (y, 'rehearsal', 'seasons', 1, 'play', 'ice') returning id into sid;
  if public.suspension_running_at((select s from public.suspensions s where s.id = sid), now()) then
    raise exception 'R2: the probe suspension is running, so it is not due';
  end if;
  select string_agg(id::text || status, ',' order by id) into snap0 from public.suspensions;
  perform public.flip_season_status();
  select string_agg(id::text || status, ',' order by id) into snap1 from public.suspensions;
  if snap1 is distinct from snap0 then raise exception 'R2: the flip changed a suspension'; end if;
  perform public.mark_served_suspensions();
  select status, served_at into st, at0 from public.suspensions where id = sid;
  select count(*) into n from public.notifications where profile_id = y and title = 'Your suspension is over';
  perform public.mark_served_suspensions();
  select served_at into at1 from public.suspensions where id = sid;
  select count(*) into n2 from public.notifications where profile_id = y and title = 'Your suspension is over';
  if st <> 'served' or n <> 1 or n2 <> 1 or at1 is distinct from at0 then
    raise exception 'R2: served % notices % then % served_at % then %', st, n, n2, at0, at1;
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 the flip left the due suspension active and changed no suspension; mark_served_suspensions served it with ' || n || ' notice, a second run added ' || (n2 - n), true);

  update public.seasons set starts_at = now() - interval '1 minute', trade_deadline_week = null,
         playoffs_start_at = now() - interval '1 minute' where number = 2;
  select string_agg(id::text || status, ',' order by id) into snap0 from public.suspensions;
  v_n := public.flip_season_status();
  select string_agg(id::text || status, ',' order by id) into snap1 from public.suspensions;
  select * into s2 from public.seasons where number = 2;
  select * into s3 from public.seasons where number = 3;
  if v_n <> 1 or s2.status <> 'active' or s2.registration_open or s3.id is null or s3.status <> 'upcoming' or not s3.registration_open
     or snap1 is distinct from snap0 then
    raise exception 'R3: flip returned %, S2 % open %, S3 % open %, suspensions changed %', v_n, s2.status, s2.registration_open,
      s3.status, s3.registration_open, snap1 is distinct from snap0;
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R3 one tick: Season 2 active, its sign-ups closed, Season 3 inserted upcoming with sign-ups open, no suspension changed', true);
end $r2$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
