-- v5.51 (2026-12-13): a player's availability answer no longer posts a notice in the club's room.
-- Numbering: written and applied as v5.50 (migration v550_availability_notice_off); a parallel change (Drop-In cards name
-- a player with no EA ID by their site name) shipped as v5.50 first, so this ships as v5.51. The body below is exactly
-- what was applied, so its comments and messages still say v5.50.
--
-- Commissioner, 2026-12-13: "remove the notifications when players set their availability in the team channels. That
-- gets to be very spammish."
--
-- What it removes: the trigger notify_availability_submitted_trg (AFTER INSERT OR UPDATE ON public.availability) and its
-- function public.notify_availability_submitted(), from v2.72 (sql/2026-09-20-availability-notice-and-block.sql, which
-- kept only a header). Every answer that changed a player's nights wrote one club_notices row of kind 'availability'
-- ("Availability in: <gamertag>" for the week's first answer, "Availability updated: <gamertag>" after it), which the
-- gateway bot posted into the club's own Discord room (bot/club-notices.mjs, with the discord-sync sweep as its backstop)
-- and which Season 2's Team HQ lists among the club's newest 20 notices. The Season 2 site saves each game's answer as its
-- own write (src/s2/js/pages/lineups.js, saveAvailability), so a player answering a week posted one notice per game:
-- 1,622 since 2026-09-20, 502 of them in the seven days to 12:34 PM ET today, against 113 for every other kind of club
-- notice in those seven days. The trigger was the only writer: no other function, job, bot lane or site file writes that
-- notice (searched: the live database's functions and triggers, sql/, jobs/, edge/, bot/, shared/, netlify/functions,
-- src/). The notice also carried each player's answers and notes to every player on the club, who all read the room,
-- while public.availability itself is open only to the player, the club's three seats and the league office (RLS), as
-- the privacy page promises.
--
-- Removed, not paused behind a switch (v5.44 paused the game-night post with app_config.game_night_post_enabled):
--   1. The commissioner asked for it to be removed, and the trouble is the notice itself (one post per answer), not a
--      week of the season: switched back on, it would flood the rooms the same way.
--   2. Every switch the jobs read takes a missing row as on, so a switched writer comes back by itself wherever the row
--      goes missing; a dropped trigger posts nothing anywhere.
--   3. Nothing needs it: a front office reads its players' answers in Team HQ (the availability grid and the lineup
--      bench, straight from public.availability), and the two availability posts the clubs keep have writers of their own.
-- Undo: sql/2026-12-13-availability-notice-off-v551.reverse.sql (a draft, not applied) puts the function back byte for
-- byte, with its trigger and the nudge's old sentence. The guard below proves the live function matched that copy
-- before the drop.
--
-- What it does not touch: the reminder in each club's room 24 hours before the availability deadline
-- (jobs/discord-scheduler.js step F, Rule 5.1 paragraph 4); the post-deadline nudge, public.availability_nudge_tick (the
-- DM and site notice to each player whose answer is missing, the bell to the club's three seats, the room line naming
-- who is missing, the second-week referral), apart from the one sentence below; stamp_availability_trg (the answer times
-- and the late flag); every other club notice (roster moves, waivers, trades, a lineup changed after the lock); the bot's
-- 'availability' style (bot/club-notices.mjs KIND_STYLE), which the nudge's room line still posts with; the site's
-- availability pages. Past notices stay in club_notices and in the rooms: deleting them is the commissioner's call.
--
-- The nudge's room line ended "a late answer reaches you the moment it is filed (Rule 5.1)", a promise only this trigger
-- kept. It now ends "a late answer shows in Team HQ as soon as it is filed (Rule 5.1)": one anchored patch on the whole
-- line, asserted to stand exactly once; CREATE OR REPLACE keeps the owner, the grants and the search_path.
-- The rulebook promises no notice per answer (Rule 5.1 paragraph 4 names the reminder and the nudge only), so no rule
-- changes. office_restore_member (v5.36) still keeps a deleted member's availability rows aside rather than putting them
-- back; its comment's reason (an insert trigger that posts) no longer holds, but stamp_availability would re-stamp the
-- answer times and the late flag on a re-insert, so keeping them aside stays right. Unchanged.

-- 1) the live function must be the copy the reverse keeps; then the writer goes
do $guard$
declare v_md5 text := md5(pg_get_functiondef('public.notify_availability_submitted()'::regprocedure));
begin
  if v_md5 <> '8e170c59365a88090c0adf1763341a4d' then
    raise exception 'v5.50: notify_availability_submitted is not the definition the reverse keeps (md5 %)', v_md5;
  end if;
end $guard$;

drop trigger notify_availability_submitted_trg on public.availability;
drop function public.notify_availability_submitted();

-- 2) the nudge's room line stops promising the notice
do $patch$
declare v_def text := pg_get_functiondef('public.availability_nudge_tick()'::regprocedure); n int;
        a text := $a$          v_label || ' closed with no answer from ' || v_p.names || '. Each has been told on the site and by Discord DM; a late answer reaches you the moment it is filed (Rule 5.1).',$a$;
        b text := $b$          v_label || ' closed with no answer from ' || v_p.names || '. Each has been told on the site and by Discord DM; a late answer shows in Team HQ as soon as it is filed (Rule 5.1).',$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.50: availability_nudge_tick anchor found % times', n; end if;
  execute replace(v_def, a, b);
end $patch$;

-- self-checks
do $chk$
declare d text := pg_get_functiondef('public.availability_nudge_tick()'::regprocedure);
        s text := 'a late answer shows in Team HQ as soon as it is filed (Rule 5.1).';
begin
  if to_regprocedure('public.notify_availability_submitted()') is not null
     or exists (select 1 from pg_trigger where tgname = 'notify_availability_submitted_trg') then
    raise exception 'v5.50 check: the availability notice trigger or its function is still there';
  end if;
  -- an answer still fires the stamp, and nothing that writes a club notice, a bell or a post
  if not exists (select 1 from pg_trigger where tgrelid = 'public.availability'::regclass and tgname = 'stamp_availability_trg' and tgenabled = 'O') then
    raise exception 'v5.50 check: stamp_availability_trg is not enabled';
  end if;
  if exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
              where t.tgrelid = 'public.availability'::regclass and not t.tgisinternal
                and (t.tgname <> 'stamp_availability_trg' or p.prosrc ~* '(club_notices|club_notify|create_notification|discord|http_post|notify_)')) then
    raise exception 'v5.50 check: a trigger on availability other than the stamp, or one that notifies';
  end if;
  -- no function writes the per-answer notice or still promises it
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and (p.prosrc ~ 'Availability (in|updated): ' or p.prosrc ~* 'late answer reaches you')) then
    raise exception 'v5.50 check: a function still writes or promises the per-answer notice';
  end if;
  -- the nudge: the new sentence once, its room line and bell still written, no client grant
  if (length(d) - length(replace(d, s, ''))) / length(s) <> 1 then
    raise exception 'v5.50 check: the nudge''s room line is not the new sentence';
  end if;
  if position('insert into public.club_notices (team_id, kind, title, body, actor_profile_id, link_view, link_param)' in d) = 0
     or position('perform public.club_notify(v_p.team_id, ''availability'',' in d) = 0 then
    raise exception 'v5.50 check: the nudge no longer writes its room line and its bell';
  end if;
  if has_function_privilege('anon', 'public.availability_nudge_tick()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.availability_nudge_tick()', 'EXECUTE') then
    raise exception 'v5.50 check: the nudge is executable by a client role';
  end if;
end $chk$;

/* REHEARSAL (2026-12-13 about 1:00 PM ET, one transaction on the live database, rolled back by a closing raise; no
   exception handler anywhere). The script is sql/2026-12-13-availability-notice-off-v551.rehearsal.sql: this record's SQL
   and the reverse's, each byte for byte, between probes, with the first active roster spot of Season 2 answering two
   weeks no schedule holds (w98, w99). Nothing printed an id or a name.
   T0 the probe player held an active roster spot and no answer for those weeks.
   T1 before v5.50, a first answer and a change wrote two notices: one "Availability in", one "Availability updated".
   T2 after it, a first answer, a change and a change to the other week wrote none; the stamp still set the answer times.
   T3 the member's own upsert, as authenticated through RLS (the Season 2 site's write), landed and wrote none.
   T4 the nudge differs from its old text by the one sentence and nothing else: with the old sentence put back, its md5
      is the live one, 9bf5a2aae1d9b840dc36f20f829582a7.
   T5 a roster move still reaches the room: club_notify wrote its club notice, waiting for the bot.
   T6 the reverse brought the notice back on the next change, and the nudge exactly as it was.
   Every self-check of this record and of the reverse passed on the way.
   Result: REHEARSAL OK: T0 T1 T2 T3 T4 T5 T6.
   Read after the rollback: the trigger, the function (same md5, same grants) and the nudge (same md5) still live; no
   probe answer and no probe notice left. */

/* Applied as migration v550_availability_notice_off, 2026-12-13 18:02 UTC (1:02 PM ET). Read back: no
   notify_availability_submitted function or trigger; stamp_availability_trg the only trigger on availability; the nudge
   carries the new sentence and, with the old one put back, its old md5. tools/sql/grant-audit.sql returned zero rows. */
