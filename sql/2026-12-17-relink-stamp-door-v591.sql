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

-- ===== Rehearsal and apply (notes; the SQL above ran as written) =====
-- Rehearsal: sql/2026-12-17-relink-stamp-door-v591.rehearsal.sql, one execute_sql call on production at about 00:48 UTC
-- on 2026-12-18 (7:48 PM ET, 2026-12-17), between two sweep runs, in the cron job's kind of session (postgres, no JWT,
-- trusted_writer() false). Its first statement checked the md5 of the call between two marker lines against this
-- rehearsal file's (138266ccc6ab9d483b1a321901623352), so a call that arrived changed would have run nothing. It ended in
-- the closing uncaught raise, so everything rolled back. Result: REHEARSAL OK (rolled back):
--   R0 refused 42501 The league links your EA account from your games; it is not set by hand (Rule 1.1)., L still
--      unlinked true
--   R1 returned 1 | L to M true | P on M true | L2 to M true | door after '' (before '') | trusted false | stamp audit 1 |
--      sweep row 1 | second pass row 1 | relink failed 0
--   D0 refused 42501 A sign-up keeps the EA ID it was made with. To change your EA ID, file an EA ID change request in the
--      Action Center (Rule 1.1)., S commissioner false, door ''
--   D1 decider staff true, commissioner false | request resolved | profile EA ID true | sign-up EA ID true | K to N true |
--      Q on N true | stamp audit 1 | door after '' | trusted false
--   C1 refused 42501 The league links your EA account from your games; it is not set by hand (Rule 1.1)., door '',
--      trusted false
--   G  grants as before {postgres=X/postgres,service_role=X/postgres} | md5 4bd033d4b4cff939e733f9cb89d4e0b0 ->
--      5e23e2b25df5788b6a8e4e1d6947a64d
-- So: before this record the sweep's stamp was refused and rolled the run back (R0, the bug itself); after it the sweep
-- links the line and stamps the persona, and its second pass links the member's other line by that persona, with the door
-- shut again after (R1); an approval by league staff who are not a commissioner still writes the sign-up after the
-- relink's stamp (D1; D0 shows that write needs the door open, so the stamp put the door back open); and an untrusted
-- change of the link is refused as before (C1).
-- Applied as migration v591_relink_stamp_door (schema_migrations 20261218005035, 2026-12-18 00:50:35 UTC, 7:50 PM ET on
-- 2026-12-17; the SQL above, its self-checks passing inside it). Read back right after, in one read-only call: the stored
-- statement is the 11143 bytes above (md5 55d672157fc17c53c14d01c00380d957), the live body's md5 is
-- 5e23e2b25df5788b6a8e4e1d6947a64d (the rehearsal's G), still SECURITY DEFINER, grants
-- {postgres=X/postgres,service_role=X/postgres} as before.
-- Grant audit (tools/sql/grant-audit.sql as on origin/main at 4cd0c51, run whole on production right after the apply,
-- behind the same md5 guard as the rehearsal): zero rows for this version's objects (it adds no table, column, grant or
-- function a client role can call). It returned two rows in all, both column-not-granted for v5.85's columns
-- market_pool_requests.asked_available and asked_eligible, applied at 22:19 UTC by another session whose unpushed
-- commit adds them to check 12's list; the records of v5.86 and v5.87 found the same two.
