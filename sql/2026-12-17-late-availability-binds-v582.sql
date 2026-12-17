-- v5.82 (2026-12-17): a late Available answer binds the roster-first rule, and the message a player gets when the
-- availability deadline passes with no answer from them (the site bell and the Discord DM) says so.
--
-- Commissioner, 2026-12-17, asked whether a late Available answer binds roster-first: "Yes, late binds". The ruling it
-- applies, the same day: "A team MUST play a roster player over a training camp player regardless of position as long
-- as they are available" (Rules 5.1, 5.3 and S2.5 since v5.80).
--
-- The rule (src/live/part3_content.js, this version): Rule 5.1 paragraph 1 keeps "Availability submitted after the
-- deadline is accepted at club management's discretion for lineup purposes but is recorded as late by the league
-- office." and adds after it: "That discretion does not extend to the training camp rules (Rule S2.5), under which an
-- answer of Available counts whether or not it is late." A club still chooses freely among its own rostered players
-- (Rule 5.1 paragraph 3); it may not set a late Available answer aside to dress a training camp pool player, and the
-- answer counts toward the six (6) of Rule S2.5's request limit from the moment it is given.
--
-- What changes here: one line of public.availability_nudge_tick(), the middle of v_msg, which is both the bell's text
-- (create_notification) and the DM's (discord_dms):
--   was (v5.52): Your club sets its lineups without knowing whether you can play. Submit it now on the site (You, Your
--        week): it is recorded as late, and your club's management decides whether to use it.
--   now: Your club sets its lineups without knowing whether you can play. Submit it now on the site (You, Your week): it
--        is recorded as late but still counts, and no training camp player may play in a game you are available for
--        while you sit out.
-- Why: v5.52 wrote that line to say what Rule 5.1 said about a late answer. Read after the ruling, it tells a player a
-- late answer is management's alone to use, when it now binds the club against a camp player. The line goes only to a
-- rostered player who has not answered, so it is the one place a member hears the rule at the moment it matters.
-- Kept: everything else in the nudge (when it runs, who it tells, the club's room line of v5.51, the staff referral
-- after a second week, the DM's link and its grants: postgres and service_role only, SECURITY DEFINER, its search_path).
-- The site and the Staff Desk already count every Available answer, late or not (they never read availability.late),
-- so no site code changes.
-- Undo: swap the two lines back with the same anchor; the rehearsal's T2 proves that gives back the definition as it
-- was, byte for byte (md5 2530eac7d48cda31da08f0e9bd1a87e5).

-- 1) the live definition must be the one this patch was written against (the nudge as v5.52 left it)
do $guard$
declare v_md5 text := md5(pg_get_functiondef('public.availability_nudge_tick()'::regprocedure));
begin
  if v_md5 <> '2530eac7d48cda31da08f0e9bd1a87e5' then
    raise exception 'v5.82: availability_nudge_tick is not the definition this patch was written against (md5 %)', v_md5;
  end if;
end $guard$;

-- 2) the one line, by its full exact text, found exactly once
do $patch$
declare v_def text := pg_get_functiondef('public.availability_nudge_tick()'::regprocedure); n int;
        a text := $a$            || 'Your club sets its lineups without knowing whether you can play. Submit it now on the site (You, Your week): it is recorded as late, and your club''s management decides whether to use it. '$a$;
        b text := $b$            || 'Your club sets its lineups without knowing whether you can play. Submit it now on the site (You, Your week): it is recorded as late but still counts, and no training camp player may play in a game you are available for while you sit out. '$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.82: availability_nudge_tick anchor found % times', n; end if;
  execute replace(v_def, a, b);
end $patch$;

-- 3) self-checks
do $chk$
declare v_def text := pg_get_functiondef('public.availability_nudge_tick()'::regprocedure);
        b text := $b$Submit it now on the site (You, Your week): it is recorded as late but still counts, and no training camp player may play in a game you are available for while you sit out. '$b$;
        v_p record;
begin
  if (length(v_def) - length(replace(v_def, b, ''))) / length(b) <> 1 then
    raise exception 'v5.82 check: the new sentence is not in the nudge exactly once';
  end if;
  if position('decides whether to use it' in v_def) > 0 then
    raise exception 'v5.82 check: the nudge still leaves a late answer to management alone';
  end if;
  if position('A second week in a row without availability is referred to the league office as well as your club (Rule 5.1).' in v_def) = 0
     or position('https://chelgamingleague.com/#/hub/availability' in v_def) = 0 then
    raise exception 'v5.82 check: the rest of the message changed';
  end if;
  select p.prosecdef, p.proconfig, p.oid into v_p from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'availability_nudge_tick';
  if not v_p.prosecdef or v_p.proconfig is distinct from array['search_path=public']
     or has_function_privilege('anon', v_p.oid, 'execute') or has_function_privilege('authenticated', v_p.oid, 'execute') then
    raise exception 'v5.82 check: the nudge lost its SECURITY DEFINER, its search_path or its grants';
  end if;
end $chk$;

-- Rehearsal, 2026-12-17 at 15:04 ET: one transaction on the live database holding parts 1 to 3 and a probe, rolled
-- back by its closing raise (the nudge itself was never called, so nothing was posted or sent):
--   T1 the patched nudge carries the new line exactly once and the old line nowhere;
--   T3 the club's room line of v5.51 ("a late answer shows in Team HQ as soon as it is filed (Rule 5.1)") is untouched;
--   T2 the undo (swap the two lines back) gives back the v5.52 definition byte for byte (md5 2530eac7d48cda31da08f0e9bd1a87e5).
-- Parts 1 to 3 passed inside it, so the guard, the anchor count and the self-checks (one new line, the old wording gone,
-- the rest of the message and the DM's link kept, SECURITY DEFINER, search_path and grants kept) all held.
-- Result: REHEARSAL OK: T1 new line once, old line gone; T3 room line kept; T2 undo restores md5
-- 2530eac7d48cda31da08f0e9bd1a87e5; patched md5 e374f605458f5390b578e2e12e484793
-- Afterward the live definition still read md5 2530eac7d48cda31da08f0e9bd1a87e5: nothing stuck.
-- Applied as migration v582_late_availability_binds; tools/sql/grant-audit.sql returned zero rows. Read back at once:
-- md5 e374f605458f5390b578e2e12e484793 (the rehearsal's patched md5), the new line present, the old wording gone, the
-- availability-nudge cron still active. The next mass send is the next week's availability deadline.
