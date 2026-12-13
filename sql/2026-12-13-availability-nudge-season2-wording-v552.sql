-- v5.52 (2026-12-13): the message a player gets when the availability deadline passes with no answer from them (the
-- site bell and the Discord DM) names the Season 2 page, You, Your week, in place of the classic site's
-- "My Hub, Availability", and says what Rule 5.1 says about a late answer.
--
-- Commissioner, 2026-12-13, asked after v5.51 "Fix the deadline nudge's DM here? It still sends members to the classic
-- site's My Hub page.", answered "Yes, fix it here".
--
-- What changes: one line of public.availability_nudge_tick(), the middle of v_msg, which is both the bell's text
-- (create_notification) and the DM's (discord_dms):
--   was: Your club filed its lineups without knowing whether you could play. Submit it now on the site (My Hub,
--        Availability): it is recorded as late and your GM decides whether to use it.
--   now: Your club sets its lineups without knowing whether you can play. Submit it now on the site (You, Your week):
--        it is recorded as late, and your club's management decides whether to use it.
-- Why each part:
--   1. My Hub was the classic site's page. Since the v5.00 swap the site serves only Season 2, where a member answers
--      under You, Your week (src/s2/js/pages/you.js; the site menu names the tab You).
--   2. Season 2 sets lineups night by night, each night's due at its lock (Rules 5.1 and 5.3), so when the nudge goes
--      out after the 7:30 PM ET deadline on the week's first night, the club has not filed the week's lineups.
--   3. Rule 5.1 accepts a late answer "at club management's discretion", and Season 2's lineup tools are open to the
--      club's Owner, GM and AGM, not to the GM alone.
-- Kept: the DM's link, https://chelgamingleague.com/#/hub/availability. The Season 2 site maps that classic address to
-- #/you?tab=week (S2.ALIASES in src/s2/js/core.js, "the twelve database functions' links"), and the bell's view,
-- 'availability', reaches the same page through S2.notifRoute. The gateway bot sends the DM with no link preview
-- (bot/dms.mjs, noLinkPreviews). Everything else in the nudge is as it was: when it runs, who it tells, the club's bell
-- and room line (v5.51), the staff referral after a second week, its grants.
-- No rule changes: Rule 5.1 already promises the notice "on the site and by Discord message".
-- Undo: swap the two lines back with the same anchor; the rehearsal's T2 proves that gives back the definition as it
-- was, byte for byte (md5 b1620293da1ef1296b0fe99e92272c82).

-- 1) the live definition must be the one this patch was written against (the nudge as v5.51 left it)
do $guard$
declare v_md5 text := md5(pg_get_functiondef('public.availability_nudge_tick()'::regprocedure));
begin
  if v_md5 <> 'b1620293da1ef1296b0fe99e92272c82' then
    raise exception 'v5.52: availability_nudge_tick is not the definition this patch was written against (md5 %)', v_md5;
  end if;
end $guard$;

-- 2) the one line, by its full exact text, found exactly once
do $patch$
declare v_def text := pg_get_functiondef('public.availability_nudge_tick()'::regprocedure); n int;
        a text := $a$            || 'Your club filed its lineups without knowing whether you could play. Submit it now on the site (My Hub, Availability): it is recorded as late and your GM decides whether to use it. '$a$;
        b text := $b$            || 'Your club sets its lineups without knowing whether you can play. Submit it now on the site (You, Your week): it is recorded as late, and your club''s management decides whether to use it. '$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.52: availability_nudge_tick anchor found % times', n; end if;
  execute replace(v_def, a, b);
end $patch$;

-- 3) self-checks
do $chk$
declare v_def text := pg_get_functiondef('public.availability_nudge_tick()'::regprocedure);
        b text := $b$Submit it now on the site (You, Your week): it is recorded as late, and your club''s management decides whether to use it. '$b$;
begin
  if (length(v_def) - length(replace(v_def, b, ''))) / length(b) <> 1 then
    raise exception 'v5.52 check: the new sentence is not in the nudge exactly once';
  end if;
  if position('My Hub' in v_def) > 0 or position('your GM decides' in v_def) > 0 or position('filed its lineups' in v_def) > 0 then
    raise exception 'v5.52 check: the nudge still carries the classic wording';
  end if;
  if position($l$|| ' https://chelgamingleague.com/#/hub/availability';$l$ in v_def) = 0 then
    raise exception 'v5.52 check: the DM lost its link';
  end if;
  if position('insert into public.discord_dms (profile_id, discord_id, kind, content)' in v_def) = 0
     or position('perform public.create_notification(v_p.profile_id, ''availability'', ' in v_def) = 0 then
    raise exception 'v5.52 check: the nudge no longer writes the bell and the DM';
  end if;
  if not (select p.prosecdef from pg_proc p where p.oid = 'public.availability_nudge_tick()'::regprocedure)
     or has_function_privilege('anon', 'public.availability_nudge_tick()', 'execute')
     or has_function_privilege('authenticated', 'public.availability_nudge_tick()', 'execute') then
    raise exception 'v5.52 check: the nudge is not SECURITY DEFINER, or a client role may execute it';
  end if;
end $chk$;

/* REHEARSAL, 2026-12-13 (sql/2026-12-13-availability-nudge-season2-wording-v552.rehearsal.sql): this record's SQL, byte
   for byte, between probes; one transaction on the live database, rolled back by a closing raise. Nothing called the
   nudge, so no bell, DM or club notice was written even inside the transaction.
   T0 the nudge's grants before the patch were read into the transaction.
   T1 the new line was in exactly once, and neither the old line nor "My Hub" was left in the nudge.
   T2 with the old line put back, the definition's md5 was b1620293da1ef1296b0fe99e92272c82 again: nothing else changed.
   T3 the rest of the message and the DM's link were as they were.
   T4 the grants after the patch were the grants before it.
   Result: REHEARSAL OK: T0 T1 T2 T3 T4.
   Read back after the rollback: md5 still b1620293da1ef1296b0fe99e92272c82, the old wording still live, grants
   {postgres=X/postgres,service_role=X/postgres}. */

/* Applied as migration v552_availability_nudge_season2_wording, 2026-12-13 18:26 UTC (1:26 PM ET). Read back: the
   nudge's md5 is 2530eac7d48cda31da08f0e9bd1a87e5; with the old line put back it is b1620293da1ef1296b0fe99e92272c82;
   "My Hub" is gone; grants {postgres=X/postgres,service_role=X/postgres}. tools/sql/grant-audit.sql returned zero rows. */
