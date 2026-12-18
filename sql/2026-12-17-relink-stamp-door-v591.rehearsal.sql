-- v5.91 rehearsal: the record's SQL (sql/2026-12-17-relink-stamp-door-v591.sql), byte for byte, between probes, in ONE
-- execute_sql call: one transaction on the live database ended by an uncaught raise, so everything rolls back. The
-- session is the cron job's (postgres, no JWT, app.role_grant unset, so trusted_writer() is false). Three probes catch the
-- refusal they expect in their own block (R0, D0, C1); nothing catches the closing raise. What the probes write (a filed
-- and decided EA ID change request with its notices, linked lines, audit rows) is never committed: pg_net is
-- transactional and the bot sends committed rows only, so nothing leaves. No table is altered: the only DDL is the
-- record's create or replace of one function, so no lock a visitor's read waits on is held.
--
-- Subjects, picked from live data (the results name no member):
--   M  a member with two lines L and L2 (final games of the active season, one line each), each carrying M's own EA
--      persona P and on a club M was on at the game; L's name names M alone.
--   S  league staff, not a commissioner, not media-only, not suspended: decides the EA ID change.
--   N  a member signed up for this season with no open request, whose line K carries N's persona Q (club evidence).
-- Fixture, before the record (F): M and N lose their personas through the door (as a commissioner's correction would),
--   then L, L2 and K lose their credit; L2 takes a name no member has, so only P can find it again; K takes the EA ID N
--   will ask for.
-- Probes:
--   R0 before the record, the sweep is refused by guard_profile_role (42501) and rolls back.
--   R1 after the record, the sweep links L and stamps P on M, and the door is shut again after; the stamp's relink trigger
--      (depth 1) links L2 by the persona; one audit row for the stamp ("a league job"), one box_lines_linked row for each
--      pass, no box_relink_failed row.
--   D0 S writing N's sign-up EA ID with the door shut is refused (42501): an approval's sign-up write needs the door open.
--   D1 N files the change and S approves it: K is linked and Q stamped inside the approval (its audit row says "request
--      <id>"), the approval still writes the sign-up (so the stamp put the door back open), and the door is shut after.
--   C1 after everything, an untrusted change of an EA account link at depth 1 is refused again (42501).
--   G  the grants of _relink_member_lines are as they were; the md5 of the new body.
begin;
set local lock_timeout = '2s';

create function pg_temp.rh_as(p_uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $f$;

-- S: the subjects
do $s$
declare
  v_season uuid := (select s.id from public.seasons s where s.status = 'active' order by s.number limit 1);
  m uuid; l uuid; l2 uuid; p text; s uuid; nn uuid; k uuid; q text; v_name text;
begin
  select x.profile_id, x.id, x.ea_player_id into m, l, p
    from public.game_stats x join public.games g on g.id = x.game_id join public.profiles pr on pr.id = x.profile_id
   where g.season_id = v_season and g.status = 'final' and not coalesce(g.voided, false)
     and x.ea_player_id is not null and pr.ea_player_id = x.ea_player_id and pr.deleted_at is null and not pr.banned
     and lower(coalesce(x.skater_name, '')) in (lower(nullif(trim(pr.ea_id), '')), lower(nullif(trim(pr.platform_gamertag), '')), lower(nullif(trim(pr.gamertag), '')))
     and public._line_member(v_season, null, x.skater_name) = pr.id
     and exists (select 1 from public._club_evidence(pr.id, x.team_id, x.game_id))
     and not exists (select 1 from public.stat_credit_withdrawals w where w.game_id = x.game_id and w.ea_player_id = x.ea_player_id)
     and (select count(*) from public.game_stats y where y.game_id = x.game_id and y.profile_id = pr.id) = 1
     and exists (select 1 from public.game_stats z join public.games gz on gz.id = z.game_id
                  where z.profile_id = pr.id and z.ea_player_id = pr.ea_player_id and z.game_id <> x.game_id
                    and gz.season_id = v_season and gz.status = 'final' and not coalesce(gz.voided, false)
                    and exists (select 1 from public._club_evidence(pr.id, z.team_id, z.game_id))
                    and not exists (select 1 from public.stat_credit_withdrawals w where w.game_id = z.game_id and w.ea_player_id = z.ea_player_id)
                    and (select count(*) from public.game_stats y where y.game_id = z.game_id and y.profile_id = pr.id) = 1)
   order by x.id limit 1;
  select z.id into l2
    from public.game_stats z join public.games gz on gz.id = z.game_id
   where z.profile_id = m and z.ea_player_id = p and z.game_id <> (select y.game_id from public.game_stats y where y.id = l)
     and gz.season_id = v_season and gz.status = 'final' and not coalesce(gz.voided, false)
     and exists (select 1 from public._club_evidence(m, z.team_id, z.game_id))
     and not exists (select 1 from public.stat_credit_withdrawals w where w.game_id = z.game_id and w.ea_player_id = z.ea_player_id)
     and (select count(*) from public.game_stats y where y.game_id = z.game_id and y.profile_id = m) = 1
   order by z.id limit 1;
  select pr.id into s from public.profiles pr
   where pr.role = 'staff' and not pr.banned and pr.deleted_at is null and pr.id is distinct from m
     and not public.is_staff_suspended(pr.id) and not public.is_media_only_staff(pr.id)
   order by pr.id limit 1;
  select x.profile_id, x.id, x.ea_player_id into nn, k, q
    from public.game_stats x join public.games g on g.id = x.game_id join public.profiles pr on pr.id = x.profile_id
   where g.season_id = v_season and g.status = 'final' and not coalesce(g.voided, false)
     and x.ea_player_id is not null and pr.ea_player_id = x.ea_player_id
     and pr.role = 'member' and pr.deleted_at is null and not pr.banned and pr.id is distinct from m and pr.id is distinct from s
     and exists (select 1 from public.season_registrations sr where sr.profile_id = pr.id and sr.season_id = public.current_season_id())
     and not exists (select 1 from public.action_requests r where r.profile_id = pr.id and r.status not in ('resolved', 'denied'))
     and exists (select 1 from public._club_evidence(pr.id, x.team_id, x.game_id))
     and not exists (select 1 from public.stat_credit_withdrawals w where w.game_id = x.game_id and w.ea_player_id = x.ea_player_id)
     and (select count(*) from public.game_stats y where y.game_id = x.game_id and y.profile_id = pr.id) = 1
   order by x.id limit 1;
  v_name := 'zzRehearsalV591' || left(md5(coalesce(nn::text, '')), 6);
  if m is null or l is null or l2 is null or s is null or nn is null or k is null
     or exists (select 1 from public.profiles x where lower(x.ea_id) = lower(v_name) or lower(x.gamertag) = lower(v_name) or lower(x.platform_gamertag) = lower(v_name)) then
    raise exception 'REHEARSAL SETUP: a subject was not found (M % L % L2 % S % N % K %) or the new EA ID is taken', m is not null, l is not null, l2 is not null, s is not null, nn is not null, k is not null;
  end if;
  perform set_config('reh.m', m::text, true); perform set_config('reh.l', l::text, true); perform set_config('reh.l2', l2::text, true);
  perform set_config('reh.p', p, true); perform set_config('reh.s', s::text, true); perform set_config('reh.n', nn::text, true);
  perform set_config('reh.k', k::text, true); perform set_config('reh.q', q, true); perform set_config('reh.name', v_name, true);
  perform set_config('reh.acl0', coalesce((select p2.proacl::text from pg_proc p2 where p2.oid = 'public._relink_member_lines(uuid,text)'::regprocedure), 'default'), true);
  perform set_config('reh.md50', md5(pg_get_functiondef('public._relink_member_lines(uuid,text)'::regprocedure)), true);
end $s$;

-- F: the fixture
do $f$
declare m uuid := current_setting('reh.m'); l uuid := current_setting('reh.l'); l2 uuid := current_setting('reh.l2');
        nn uuid := current_setting('reh.n'); k uuid := current_setting('reh.k'); c int;
begin
  perform set_config('app.role_grant', 'on', true);
  update public.profiles set ea_player_id = null where id in (m, nn);
  get diagnostics c = row_count;
  perform set_config('app.role_grant', '', true);
  if c <> 2 then raise exception 'REHEARSAL FIXTURE: % personas cleared, expected 2', c; end if;
  update public.game_stats set profile_id = null where id in (l, l2, k);
  get diagnostics c = row_count;
  if c <> 3 then raise exception 'REHEARSAL FIXTURE: % lines unlinked, expected 3', c; end if;
  update public.game_stats set skater_name = 'zzRehearsalV591NoMember' where id = l2;
  update public.game_stats set skater_name = current_setting('reh.name') where id = k;
  if (select count(*) from public.game_stats x where x.id in (l, l2, k) and x.profile_id is null) <> 3
     or (select count(*) from public.profiles x where x.id in (m, nn) and x.ea_player_id is null) <> 2 then
    raise exception 'REHEARSAL FIXTURE: a relink linked a fixture line back before the probes';
  end if;
end $f$;

-- R0: before the record, the sweep is refused and rolls back
do $r0$
declare e text;
begin
  begin
    perform public._relink_all_unlinked();
    e := 'went in';
  exception when others then
    e := 'refused ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('reh.r0', e || ', L still unlinked ' || ((select x.profile_id from public.game_stats x where x.id = current_setting('reh.l')::uuid) is null), true);
end $r0$;

-- ===== the record, byte for byte =====
-- v5.91 (2026-12-17): the 15-minute relink sweep links a member's EA account through the trusted door, so a line whose
-- persona it stamps can no longer roll the whole sweep back.
--
-- Found in a read-only review on 2026-12-17 (the review of the camp alert, v5.87: applied as migration
-- v587_unrequested_camp_player and shipped as v5.90; its record and its comments in this function keep v5.87). Its record
-- (sql/2026-12-17-unrequested-camp-player-alert-v587.sql) carries the shortcut marker that names this follow-up: "revisit
-- with the follow-up that gives the relink's one stamp a scoped trusted door (saving and restoring app.role_grant:
-- decide_ea_id_change holds that door open around the relink, found in review, 2026-12-17)".
--
-- The bug. public._relink_member_lines (v4.08) credits a box score line filed under an EA name the league did not yet have
-- on record, and when the line carries an EA persona id and the member has none, it stamps that persona on the profile
-- (the EA account link, Rule 1.1): "update public.profiles set ea_player_id = r.ea_player_id where id = p_profile and
-- ea_player_id is null". guard_profile_role (v5.07) refuses a change of ea_player_id at trigger depth 1 by a writer that is
-- neither trusted (public.trusted_writer(): the service role's JWT, or app.role_grant = 'on') nor a commissioner. The
-- relink runs two ways:
--   * a member's identity change (profiles, season_registrations): the relink runs inside the AFTER trigger
--     _relink_on_identity_change, so the stamp's guard runs at depth 2 and passes;
--   * the sweep, cron relink-unlinked-lines (v4.08; job 37, every 15 minutes, as postgres): "select
--     public._relink_all_unlinked()" runs in no trigger and with no JWT, so the stamp's guard runs at depth 1 and refuses
--     it (42501, "The league links your EA account from your games; it is not set by hand (Rule 1.1)."), and the error
--     rolls the whole run back, every line it had linked included. The next run meets the same line again, so one such
--     line would stop the sweep every 15 minutes until someone handled it by hand.
-- Live data (read-only, 2026-12-17 23:47 UTC): it had not fired. cron.job_run_details held 366 runs of the job since
-- 2026-12-14 04:30 UTC, every one succeeded; admin_audit holds no box_lines_linked row from the sweep ("periodic sweep of
-- unlinked lines") and no box_relink_failed row; the active season had no unlinked line. v5.87 credits a relinked line at
-- any position (its item 2), so more lines can reach the stamp now. Read again at 2026-12-18 00:44 UTC, after v5.87's
-- apply (00:18 UTC): still no failed run (the last, 00:30 UTC, succeeded) and no unlinked line in the active season.
--
-- What changes (one function, public._relink_member_lines): the stamp runs inside the trusted door, opened for that one
-- statement and then put back exactly as it was. v_grant keeps app.role_grant as it stood, the door opens, the stamp runs,
-- and app.role_grant gets coalesce(v_grant, '') back.
--   PUT BACK, NEVER RESET TO '': decide_ea_id_change (v5.07, v5.29) opens this same door, updates the profile (whose relink
--   trigger runs this function, stamp included) and then writes this season's sign-up, which guard_registration_columns
--   refuses unless the door is still open. A reset would refuse every approval by league staff whose relink stamps a
--   persona (a commissioner passes that guard either way).
--   No handler: an error inside rolls the door back with everything else (the sweep's transaction, or the savepoint of
--   _relink_on_identity_change's handler), so the door is never left open.
--   Inside the door run the stamp's own triggers: guard_profile_role (trusted, so it returns before the depth test),
--   audit_ea_identity (its row says "a league job" from the sweep, and "request <id>" inside an approval, as before) and
--   profiles_relink_lines. From a member's change or an approval that last one stops at depth 2, as before. From the sweep
--   it runs at depth 1, so it relinks the same member once more, now with the persona just stamped: it links the member's
--   other lines that persona matches (what the next sweep would have linked) and records them as box_lines_linked ("the
--   member's EA identity changed"); its own stamp changes no row, so it goes no deeper. That second pass does what an
--   approval's relink already does inside decide_ea_id_change's door.
-- Patched by two full exact anchors, each asserted to match once; the patched body, each change put back, must equal the
-- old body byte for byte; the guard refuses any live definition but the one this was written against (as v5.87 left it,
-- md5 4bd033d4b4cff939e733f9cb89d4e0b0), so this file also fails on a second run. Grants are kept (create or replace).
-- Undo: create or replace the function with the two changes put back (the patch block proves that gives back md5
-- 4bd033d4b4cff939e733f9cb89d4e0b0).
-- The rulebook is unchanged: Rule 1.1 already says the league links a member's EA account from their box scores, and Rule
-- 6.3 says when a line is credited automatically. The sweep now keeps that promise on every run.

-- 1) the live definition must be the one this patch was written against (_relink_member_lines as v5.87 left it)
do $guard$
declare v_md5 text := md5(pg_get_functiondef('public._relink_member_lines(uuid,text)'::regprocedure));
begin
  if v_md5 <> '4bd033d4b4cff939e733f9cb89d4e0b0' then
    raise exception 'v5.91: _relink_member_lines is not the definition this patch was written against (md5 %)', v_md5;
  end if;
end $guard$;

-- 2) the persona stamp goes through the door: two full exact anchors, each found once; put back, they give the old body
do $patch$
declare
  v_old text := pg_get_functiondef('public._relink_member_lines(uuid,text)'::regprocedure);
  v_new text; v_back text; n int; i int;
  a text[] := array[
$a$declare v_season uuid; v_names text[]; v_eapid text; r record; n int := 0;
begin
$a$,
$a$      if r.ea_player_id is not null then
        update public.profiles set ea_player_id = r.ea_player_id where id = p_profile and ea_player_id is null;
      end if;
$a$];
  b text[] := array[
$b$declare v_season uuid; v_names text[]; v_eapid text; r record; n int := 0;
        v_grant text;   /* v5.91: app.role_grant as it stood before the persona stamp opened the door (below) */
begin
$b$,
$b$      if r.ea_player_id is not null then
        /* v5.91 (the follow-up named by v5.87's shortcut; found in review, 2026-12-17): the stamp goes through the trusted
           door, opened for this one statement and then put back exactly as it was. guard_profile_role (v5.07) refuses an
           EA account link changed at trigger depth 1 by a writer that is not trusted. A member's identity change runs this
           function inside a trigger, so the stamp arrives at depth 2 and passes; the 15-minute sweep (cron
           relink-unlinked-lines, _relink_all_unlinked) calls it at depth 0 with no JWT, so its stamp would arrive at
           depth 1, be refused and roll the whole run back. PUT BACK, NEVER RESET TO '': decide_ea_id_change opens this same
           door, updates the profile (whose relink trigger runs this function) and then writes the sign-up, which
           guard_registration_columns refuses unless the door is still open. No handler: an error rolls the door back
           with the rest (the sweep's transaction, or the savepoint of _relink_on_identity_change). The stamp's own
           triggers run inside the door; from the sweep, profiles_relink_lines (depth 1) relinks this member once more
           with the persona just stamped, and its own stamp changes no row, so it goes no deeper. */
        v_grant := current_setting('app.role_grant', true);
        perform set_config('app.role_grant', 'on', true);
        update public.profiles set ea_player_id = r.ea_player_id where id = p_profile and ea_player_id is null;
        perform set_config('app.role_grant', coalesce(v_grant, ''), true);
      end if;
$b$];
begin
  v_new := v_old;
  for i in 1 .. array_length(a, 1) loop
    n := (length(v_new) - length(replace(v_new, a[i], ''))) / length(a[i]);
    if n <> 1 then raise exception 'v5.91: _relink_member_lines anchor % found % times, expected exactly 1', i, n; end if;
    v_new := replace(v_new, a[i], b[i]);
  end loop;
  execute v_new;
  v_back := pg_get_functiondef('public._relink_member_lines(uuid,text)'::regprocedure);
  for i in reverse array_length(a, 1) .. 1 loop
    n := (length(v_back) - length(replace(v_back, b[i], ''))) / length(b[i]);
    if n <> 1 then raise exception 'v5.91: _relink_member_lines change % is in the new body % times, expected exactly 1', i, n; end if;
    v_back := replace(v_back, b[i], a[i]);
  end loop;
  if v_back <> v_old then
    raise exception 'v5.91: _relink_member_lines differs from its old body by more than this record''s two changes';
  end if;
end $patch$;

-- 3) self-checks
do $chk$
declare
  v_def text := pg_get_functiondef('public._relink_member_lines(uuid,text)'::regprocedure);
  v_door text := $d$        v_grant := current_setting('app.role_grant', true);
        perform set_config('app.role_grant', 'on', true);
        update public.profiles set ea_player_id = r.ea_player_id where id = p_profile and ea_player_id is null;
        perform set_config('app.role_grant', coalesce(v_grant, ''), true);$d$;
  v_was text := current_setting('app.role_grant', true);
begin
  if (length(v_def) - length(replace(v_def, v_door, ''))) / length(v_door) <> 1 then
    raise exception 'v5.91 check: the persona stamp is not inside the door exactly once';
  end if;
  if (length(v_def) - length(replace(v_def, 'update public.profiles', ''))) / length('update public.profiles') <> 1 then
    raise exception 'v5.91 check: _relink_member_lines writes a profile outside the door';
  end if;
  if position($q$set_config('app.role_grant', '', true)$q$ in v_def) > 0 then
    raise exception 'v5.91 check: the door is reset to an empty string instead of put back (an approval would lose its sign-up write)';
  end if;
  if not (select p.prosecdef from pg_proc p where p.oid = 'public._relink_member_lines(uuid,text)'::regprocedure)
     or position($q$ SET search_path TO ''$q$ in v_def) = 0
     or has_function_privilege('public', 'public._relink_member_lines(uuid,text)', 'execute')
     or has_function_privilege('anon', 'public._relink_member_lines(uuid,text)', 'execute')
     or has_function_privilege('authenticated', 'public._relink_member_lines(uuid,text)', 'execute') then
    raise exception 'v5.91 check: _relink_member_lines is not SECURITY DEFINER with an empty search_path, or a client role may execute it';
  end if;
  /* the door this relies on: trusted_writer() opens on app.role_grant = 'on' (and the check puts it back as it was) */
  perform set_config('app.role_grant', 'on', true);
  if not public.trusted_writer() then
    raise exception 'v5.91 check: trusted_writer() no longer opens on app.role_grant, so the stamp would still be refused';
  end if;
  perform set_config('app.role_grant', coalesce(v_was, ''), true);
end $chk$;
-- ===== end of the record =====

-- R1: the sweep after the record
do $r1$
declare m uuid := current_setting('reh.m'); l uuid := current_setting('reh.l'); l2 uuid := current_setting('reh.l2');
        p text := current_setting('reh.p'); v_before text := coalesce(current_setting('app.role_grant', true), ''); v_n int;
begin
  v_n := public._relink_all_unlinked();
  perform set_config('reh.r1', concat_ws(' | ',
    'returned ' || v_n,
    'L to M ' || ((select x.profile_id from public.game_stats x where x.id = l) is not distinct from m),
    'P on M ' || ((select x.ea_player_id from public.profiles x where x.id = m) is not distinct from p),
    'L2 to M ' || ((select x.profile_id from public.game_stats x where x.id = l2) is not distinct from m),
    'door after ' || quote_literal(coalesce(current_setting('app.role_grant', true), '')) || ' (before ' || quote_literal(v_before) || ')',
    'trusted ' || public.trusted_writer(),
    'stamp audit ' || (select count(*) from public.admin_audit a where a.action = 'ea_account_link_changed' and a.target_id = m::text
                         and a.created_at = now() and a.detail->>'to' = p and a.detail->>'how' = 'a league job'),
    'sweep row ' || coalesce((select string_agg(a.detail->>'lines', ',') from public.admin_audit a where a.action = 'box_lines_linked'
                         and a.target_id = m::text and a.created_at = now() and a.detail->>'why' = 'periodic sweep of unlinked lines'), 'none'),
    'second pass row ' || coalesce((select string_agg(a.detail->>'lines', ',') from public.admin_audit a where a.action = 'box_lines_linked'
                         and a.target_id = m::text and a.created_at = now() and a.detail->>'why' = 'the member''s EA identity changed'), 'none'),
    'relink failed ' || (select count(*) from public.admin_audit a where a.action = 'box_relink_failed' and a.created_at = now())), true);
end $r1$;

-- D0: league staff writing a sign-up's EA ID with the door shut is refused
do $d0$
declare nn uuid := current_setting('reh.n'); s uuid := current_setting('reh.s'); e text; v_comm boolean; c int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  v_comm := public.is_commissioner();
  begin
    update public.season_registrations set ea_id = current_setting('reh.name') where profile_id = nn and season_id = public.current_season_id();
    get diagnostics c = row_count;
    e := 'went in (' || c || ' rows)';
  exception when others then
    e := 'refused ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('reh.d0', e || ', S commissioner ' || v_comm || ', door ' || quote_literal(coalesce(current_setting('app.role_grant', true), '')), true);
end $d0$;

-- D1: N files an EA ID change and S approves it
do $d1$
declare nn uuid := current_setting('reh.n'); s uuid := current_setting('reh.s'); k uuid := current_setting('reh.k');
        q text := current_setting('reh.q'); v_name text := current_setting('reh.name'); c uuid; v_staff boolean; v_comm boolean;
begin
  perform pg_temp.rh_as(nn);
  insert into public.action_requests (profile_id, type, subject, details, requested_ea_id)
  values (nn, 'ea_id_change', 'EA ID change', 'rehearsal', v_name) returning id into c;
  execute 'reset role';
  perform pg_temp.rh_as(s);
  v_staff := public.is_staff();
  v_comm := public.is_commissioner();
  perform public.decide_ea_id_change(c, true, null);
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('reh.d1', concat_ws(' | ',
    'decider staff ' || v_staff || ', commissioner ' || v_comm,
    'request ' || (select r.status from public.action_requests r where r.id = c),
    'profile EA ID ' || ((select x.ea_id from public.profiles x where x.id = nn) is not distinct from v_name),
    'sign-up EA ID ' || coalesce(((select sr.ea_id from public.season_registrations sr where sr.profile_id = nn and sr.season_id = public.current_season_id()) = v_name)::text, 'none'),
    'K to N ' || ((select x.profile_id from public.game_stats x where x.id = k) is not distinct from nn),
    'Q on N ' || ((select x.ea_player_id from public.profiles x where x.id = nn) is not distinct from q),
    'stamp audit ' || (select count(*) from public.admin_audit a where a.action = 'ea_account_link_changed' and a.target_id = nn::text
                         and a.created_at = now() and a.detail->>'to' = q and a.detail->>'how' = 'request ' || c::text),
    'door after ' || quote_literal(coalesce(current_setting('app.role_grant', true), '')),
    'trusted ' || public.trusted_writer()), true);
end $d1$;

-- C1: after everything, an untrusted change of an EA account link at depth 1 is refused again
do $c1$
declare e text;
begin
  begin
    update public.profiles set ea_player_id = 'zzRehearsalV591Persona' where id = current_setting('reh.s')::uuid;
    e := 'went in';
  exception when others then
    e := 'refused ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('reh.c1', e || ', door ' || quote_literal(coalesce(current_setting('app.role_grant', true), '')) || ', trusted ' || public.trusted_writer(), true);
end $c1$;

-- G and the verdict: the closing raise rolls everything back
do $t$
declare
  v_acl text := coalesce((select p.proacl::text from pg_proc p where p.oid = 'public._relink_member_lines(uuid,text)'::regprocedure), 'default');
  v_g text := 'grants ' || case when v_acl = current_setting('reh.acl0') then 'as before ' else 'CHANGED from ' || current_setting('reh.acl0') || ' to ' end || v_acl
           || ' | md5 ' || current_setting('reh.md50') || ' -> ' || md5(pg_get_functiondef('public._relink_member_lines(uuid,text)'::regprocedure));
  ok boolean;
begin
  ok := current_setting('reh.r0') = 'refused 42501 The league links your EA account from your games; it is not set by hand (Rule 1.1)., L still unlinked true'
    and current_setting('reh.r1') = 'returned 1 | L to M true | P on M true | L2 to M true | door after '''' (before '''') | trusted false | stamp audit 1 | sweep row 1 | second pass row 1 | relink failed 0'
    and current_setting('reh.d0') like 'refused 42501 A sign-up keeps the EA ID it was made with.%, S commissioner false, door '''''
    and current_setting('reh.d1') = 'decider staff true, commissioner false | request resolved | profile EA ID true | sign-up EA ID true | K to N true | Q on N true | stamp audit 1 | door after '''' | trusted false'
    and current_setting('reh.c1') = 'refused 42501 The league links your EA account from your games; it is not set by hand (Rule 1.1)., door '''', trusted false'
    and v_acl = current_setting('reh.acl0');
  raise exception '% (rolled back): R0 %; R1 %; D0 %; D1 %; C1 %; G %',
    case when ok then 'REHEARSAL OK' else 'REHEARSAL CHECK FAILED' end,
    current_setting('reh.r0'), current_setting('reh.r1'), current_setting('reh.d0'), current_setting('reh.d1'), current_setting('reh.c1'), v_g;
end $t$;
