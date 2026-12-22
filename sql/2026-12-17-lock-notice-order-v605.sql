-- v5.84 (2026-12-17, later the same night as v584b_lock_notice_conditions): both notes a lineup change after the lock
-- sends, the one to the opposing club and the one to the club that made it, say nothing is owed only within Rule 5.3's
-- conditions, and the opposing club's note names Rule S2.5's order among them, as Rule 5.3 now does.
-- Numbering: built and rehearsed as v5.84, shipped as v6.05 (other sessions claimed v5.85 to v5.87 as build
-- numbers, and the releases numbered v5.88 to v6.04 shipped first). The comments and errors below keep v5.84;
-- the migration keeps its name, v584e_lock_notice_order.
--
-- Why. The adversarial check of this release's merge onto v5.90 (2026-12-17, evening, Eastern) confirmed that Rule 5.3
-- paragraphs 1 and 2 still called a change after the lock free ("at no cost", "carries no penalty") and unreviewed when
-- it sat an available rostered player for a training camp player, a change Rule S2.5 (edit 18) sends to the league
-- office under Chapter 7 "whether before or after the lineup locks". The commissioner approved edits 19 and 20 the same
-- evening, "Approve 19 and 20": Rule 5.3 paragraph 1 now allows a free late change only if, "where a training camp pool
-- player is in the lineup, every eligible rostered player who has said they are available for that game is dressed in
-- it", and paragraph 2 says a change "within those conditions carries no penalty". public._post_lock_notices still told
-- the opposing club's seats and club room that the change "is allowed until 10 minutes after puck drop, so long as" the
-- player is held "and the lineup stays eligible (Rules 5.2 and 5.3); an eligible rostered player who said Available for
-- the game still plays before any training camp player (Rule S2.5). Nothing is owed; ...". The order stood outside the
-- "so long as", and "Nothing is owed" had no condition. The notice now names the order as its third condition, in the
-- words of the lineup reminders (jobs/discord-scheduler.js, changed by the same edits), and says nothing is owed within
-- those conditions.
-- The adversarial check of those changes (2026-12-17, late evening Eastern, finding LC1) found the second note.
-- public._post_lineup_notice tells the club that made the change (its seats, its club room and Team HQ) that a change
-- after the lock "is allowed and costs nothing", and that a first sheet filed after it "is allowed and costs nothing",
-- with no condition. It goes out on every change after a game's own lock (57 such notes since 2026-09-25, the latest at
-- 03:02 UTC on 2026-12-18, during the night's games). No repo file held its text (the v3.13 record,
-- sql/2026-09-24-lineup-club-notices.sql, is a header without the body), so the repo sweep could not find it. Both of
-- its sentences now say nothing is owed so long as the lineup stays eligible (Rule 5.2) and no eligible rostered player
-- who said Available for the game sits for a training camp player (Rule S2.5), the two conditions the staff line names.
-- The staff line ("Allowed until 10 minutes after puck drop, nothing owed, if the lineup stays eligible (Rule 5.3) and
-- no eligible rostered player who said Available sits for a training camp player (Rule S2.5)") already says so and is
-- unchanged, as are set_game_lineup's bell and announce_lifecycle.
-- clear_game_lineup kept two texts older than these rulings, which this record does not touch: its refusal of a
-- withdrawal after a game's own lock named the retired emergency call-up (Rule 5.3 has none), and its withdrawal notice
-- to the club spoke of a weekly limit (Rule 5.2 has none) and of puck drop as the filing deadline (in Season 2 it is the
-- night's lineup deadline, Rules 3.2 and 5.3). Found by the check of 2026-12-22 and passed to the full audit of that
-- day, whose notice copy (v6.04, migration v604_notice_copy, applied 2026-12-22 at 19:14 UTC) re-worded both before
-- this record was applied: read back at 19:35 UTC, the live function names neither the call-up nor a weekly limit, and
-- its refusal gives the night's lineup deadline, 30 minutes before the night's first game.
-- A third check (2026-12-17, near midnight Eastern, finding V1) found that the club's own note said "the other club has
-- been told" after every change after the lock, while set_game_lineup tells the opposing club only when players change
-- (v_diff > 0): a reshuffle of the same six tells the opposing club nothing (9 of the 47 such notes since 2026-09-25,
-- 3 of them in Season 2). The clause now follows the note's own "The same six" test. Both sentences also start with a
-- period, since the sheet before them ends without one (finding V3).
--
-- Method. v584b's: each live definition is read with pg_get_functiondef and its md5 must be the one this record was
-- written against (_post_lock_notices: 78d7db5e8c80cb4e9ba23e3a6ba39777, the one v584b left, read again on 2026-12-18
-- at about 02:00 UTC; _post_lineup_notice: 8fba0879632e96a0f309b4f558fe5fdc, untouched by this release, read again at
-- about 03:05 UTC; both read again, unchanged, at 04:39 UTC), each anchor quotes the full current text as the source
-- writes it (club''s) and must match exactly once, and each patched text is executed. CREATE OR REPLACE keeps the owner
-- and the ACL; the text pg_get_functiondef returns carries SECURITY DEFINER and the SET search_path clause; all three
-- are recorded before and compared after. The earlier comments stay as they are; each change gets its own v5.84
-- comment.
-- Locks. CREATE OR REPLACE FUNCTION takes no lock that blocks a caller or a reader of any table. The 500 ms lock
-- timeout, the record's first statement, only stops it from queueing behind another session re-creating a function;
-- if it times out, nothing is applied: run it again. It is applied once every game of the night is final, so neither
-- function can be asked for an after-the-lock note: set_game_lineup refuses a game that is not scheduled, the clubs'
-- window closed at 10:20 PM ET, and the league office's stays open only until a game is played (Rule 5.3). A save for
-- a later night still calls _post_lineup_notice (with p_locked false); CREATE OR REPLACE does not block it.

set local lock_timeout = '500ms';

-- 1. Preconditions: each live definition is the one this record was written against; its grants are kept for step 3.
create temp table _v584e_before (fn regprocedure primary key, defmd5 text, acl text, cfg text[], secdef boolean) on commit drop;
do $pre$
declare
  w record;
begin
  for w in select * from (values
      ('public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)'::regprocedure, '78d7db5e8c80cb4e9ba23e3a6ba39777'),
      ('public._post_lineup_notice(uuid,uuid,public.game_lineups,uuid[],integer,uuid,boolean)'::regprocedure, '8fba0879632e96a0f309b4f558fe5fdc')
    ) v(fn, m) loop
    if md5(pg_get_functiondef(w.fn)) <> w.m then
      raise exception 'v5.84e: % is not the definition this record was written against (md5 %, expected %); re-read it and re-anchor',
        w.fn, md5(pg_get_functiondef(w.fn)), w.m;
    end if;
    insert into _v584e_before select w.fn, w.m, p.proacl::text, p.proconfig, p.prosecdef from pg_proc p where p.oid = w.fn;
  end loop;
end $pre$;

-- 2. The patches, applied in order within each function: _post_lock_notices' comment and its club notice, then
--    _post_lineup_notice's comment and its two sentences (a first sheet filed after the lock, a change after it).
create temp table _v584e_patch (fn regprocedure not null, ord int not null, a text not null, b text not null,
  primary key (fn, ord)) on commit drop;
insert into _v584e_patch values
('public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)', 1,
$a$     The notice and the staff line now say all three, in the lineup reminders' words (jobs/discord-scheduler.js). */$a$,
$b$     The notice and the staff line now say all three, in the lineup reminders' words (jobs/discord-scheduler.js).
     v5.84, later that night (edits 19 and 20 to Rule 5.3, approved by the commissioner 2026-12-17: "Approve 19 and
     20"): Rule 5.3 allows a free late change only when no eligible rostered player who said Available sits for a
     training camp player, and a change within its conditions carries no penalty. The notice puts that order inside its
     "so long as" and says nothing is owed only within those conditions, as the reminders and the staff line do. */$b$),
('public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)', 2,
$a$    || 'so long as each player brought in is on that club''s roster or is a training camp player who accepted its request for this game, and the lineup stays eligible (Rules 5.2 and 5.3); '
    || 'an eligible rostered player who said Available for the game still plays before any training camp player (Rule S2.5). '
    || 'Nothing is owed; this is so the lineup you are looking at is the current one.',$a$,
$b$    || 'so long as each player brought in is on that club''s roster or is a training camp player who accepted its request for this game, the lineup stays eligible (Rules 5.2 and 5.3), '
    || 'and no eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5). '
    || 'Within those conditions nothing is owed; this is so the lineup you are looking at is the current one.',$b$),
('public._post_lineup_notice(uuid,uuid,public.game_lineups,uuid[],integer,uuid,boolean)', 3,
$a$   nothing to tell the players. A save that changes neither the six nor their positions says
   nothing, which is what keeps the room quiet when somebody just presses save. */$a$,
$b$   nothing to tell the players. A save that changes neither the six nor their positions says
   nothing, which is what keeps the room quiet when somebody just presses save.

   v5.84 (edits 19 and 20 to Rule 5.3, approved by the commissioner 2026-12-17: "Approve 19 and 20"): a change after
   the lock is free only within Rule 5.3's conditions, and one that sits an eligible rostered player who said
   Available for a training camp player goes to the league office under Chapter 7 (Rule S2.5). This note told the
   club a late change or a late first sheet "is allowed and costs nothing" with no condition, while the opposing
   club's note (_post_lock_notices) named the conditions. Both sentences now say nothing is owed so long as the lineup
   stays eligible and no such player sits, the two conditions the staff line names (adversarial check, 2026-12-17,
   late evening Eastern, finding LC1). The change sentence says the other club has been told only when players
   changed: set_game_lineup tells the opposing club only then (v_diff > 0), so a reshuffle of the same six told
   nobody while this note said otherwise (finding V1, near midnight). Both sentences start with a period, since the
   sheet before them ends without one. */$b$),
('public._post_lineup_notice(uuid,uuid,public.game_lineups,uuid[],integer,uuid,boolean)', 4,
$a$      case when p_locked then ' Filed after the lock, which is allowed and costs nothing (Rule 5.3).' else '' end,$a$,
$b$      case when p_locked then '. Filed after the lock (Rule 5.3). Nothing is owed so long as the lineup stays eligible (Rule 5.2) '
        || 'and no eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5).' else '' end,$b$),
('public._post_lineup_notice(uuid,uuid,public.game_lineups,uuid[],integer,uuid,boolean)', 5,
$a$    case when p_locked then ' Changed after the lock, which is allowed and costs nothing; the other club has been told (Rule 5.3).' else '' end,$a$,
$b$    case when p_locked then '. Changed after the lock'
      || case when v_out is null and v_in is null then ' (Rule 5.3).' else '; the other club has been told (Rule 5.3).' end
      || ' Nothing is owed so long as the lineup stays eligible (Rule 5.2) '
      || 'and no eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5).' else '' end,$b$);

do $patch$
declare
  f regprocedure; p record; d text; n int;
begin
  for f in select distinct fn from _v584e_patch loop
    d := pg_get_functiondef(f);
    for p in select * from _v584e_patch where fn = f order by ord loop
      n := (length(d) - length(replace(d, p.a, ''))) / length(p.a);
      if n <> 1 then raise exception 'v5.84e: patch % matches % times in %, expected exactly once', p.ord, n, f; end if;
      d := replace(d, p.a, p.b);
    end loop;
    execute d;
  end loop;
end $patch$;

-- 3. Self-checks: raise when the result is not what this record means.
do $chk$
declare
  r record; n int := 0; src text; code text;
  s2 constant text := '''and no eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5).''';
begin
  for r in select b.fn, b.defmd5, b.acl, b.cfg, b.secdef, p.proacl::text as acl_now, p.proconfig, p.prosecdef,
                  md5(pg_get_functiondef(b.fn)) as md5_now
             from _v584e_before b join pg_proc p on p.oid = b.fn loop
    n := n + 1;
    if r.md5_now = r.defmd5 then raise exception 'v5.84e: % was not re-created', r.fn; end if;
    if r.acl_now is distinct from r.acl then raise exception 'v5.84e: % ACL changed: % (was %)', r.fn, r.acl_now, r.acl; end if;
    if r.proconfig is distinct from r.cfg then raise exception 'v5.84e: % config changed: % (was %)', r.fn, r.proconfig, r.cfg; end if;
    if r.prosecdef is distinct from r.secdef then raise exception 'v5.84e: % SECURITY DEFINER changed', r.fn; end if;
  end loop;
  if n <> 2 then raise exception 'v5.84e: expected the precondition rows of two functions, found %', n; end if;

  /* _post_lock_notices, the code only: the comments quote the retired words */
  src := (select p.prosrc from pg_proc p where p.oid = 'public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)'::regprocedure);
  code := regexp_replace(regexp_replace(src, '/\*.*?\*/', '', 'g'), '--[^\n]*', '', 'g');
  if strpos(code, 'still plays before any training camp player') > 0 or strpos(code, '''Nothing is owed;') > 0
     or strpos(code, 'and the lineup stays eligible (Rules 5.2 and 5.3); ') > 0 then
    raise exception 'v5.84e: _post_lock_notices still carries the retired club notice';
  end if;
  if strpos(code, '. That is allowed until 10 minutes after puck drop, ') = 0
     or strpos(code, 'who accepted its request for this game, the lineup stays eligible (Rules 5.2 and 5.3), ') = 0
     or strpos(code, 'and no eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5). ') = 0
     or strpos(code, 'Within those conditions nothing is owed; this is so the lineup you are looking at is the current one.') = 0 then
    raise exception 'v5.84e: _post_lock_notices does not carry the new club notice';
  end if;
  if strpos(code, '. Allowed until 10 minutes after puck drop, nothing owed, if the lineup stays eligible (Rule 5.3) ') = 0
     or strpos(code, 'and no eligible rostered player who said Available sits for a training camp player (Rule S2.5).') = 0 then
    raise exception 'v5.84e: _post_lock_notices lost the staff line';
  end if;
  if src !~ 'v5\.84, later that night \(edits 19 and 20 to Rule 5\.3' or src !~ 'v5\.84, the same night \(adversarial review' then
    raise exception 'v5.84e: _post_lock_notices does not carry both v5.84 comments';
  end if;

  /* _post_lineup_notice, the same way */
  src := (select p.prosrc from pg_proc p where p.oid = 'public._post_lineup_notice(uuid,uuid,public.game_lineups,uuid[],integer,uuid,boolean)'::regprocedure);
  code := regexp_replace(regexp_replace(src, '/\*.*?\*/', '', 'g'), '--[^\n]*', '', 'g');
  if strpos(code, 'costs nothing') > 0 then
    raise exception 'v5.84e: _post_lineup_notice still says a change after the lock costs nothing, with no condition';
  end if;
  if strpos(code, 'Changed after the lock; the other club has been told') > 0 then
    raise exception 'v5.84e: _post_lineup_notice still says the other club has been told after a reshuffle of the same six';
  end if;
  if strpos(code, '''. Filed after the lock (Rule 5.3). Nothing is owed so long as the lineup stays eligible (Rule 5.2) ''') = 0
     or strpos(code, '''. Changed after the lock''') = 0
     or strpos(code, 'case when v_out is null and v_in is null then '' (Rule 5.3).'' else ''; the other club has been told (Rule 5.3).'' end') = 0
     or strpos(code, ''' Nothing is owed so long as the lineup stays eligible (Rule 5.2) ''') = 0
     or (length(code) - length(replace(code, s2, ''))) / length(s2) <> 2 then
    raise exception 'v5.84e: _post_lineup_notice does not carry both new sentences';
  end if;
  if src !~ 'v5\.84 \(edits 19 and 20 to Rule 5\.3, approved by the commissioner 2026-12-17' or strpos(src, 'p_diff IS DELIBERATELY IGNORED') = 0 then
    raise exception 'v5.84e: _post_lineup_notice does not carry its v5.84 comment and its v3.13 comment';
  end if;

  if (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
        and p.proname in ('_post_lock_notices', '_post_lineup_notice')) <> 2 then
    raise exception 'v5.84e: expected exactly one definition each of _post_lock_notices and _post_lineup_notice';
  end if;
end $chk$;

-- Rehearsal of the first version of this record (2026-12-18 at 02:02 UTC, 9:02 PM ET on 2026-12-17, during the night's
-- first game: CREATE OR REPLACE FUNCTION blocks no caller), which changed _post_lock_notices alone: one transaction on
-- the live database, rolled back by a closing raise. Its two patches are the ones above, and so is its result for that
-- function: "REHEARSAL OK: T1 (_post_lock_notices re-created; ACL, search_path and SECURITY DEFINER kept; every
-- self-check passed) new md5 35f6b68ded3cefa91c48b755292b5185". Afterwards the live definition still had its
-- precondition md5 and ACL, and no v584e migration existed: nothing stuck.
-- Rehearsal of the second version of this record (2026-12-18 at 03:09 UTC, 10:09 PM ET on 2026-12-17, during the
-- night's last games), before finding V1: one transaction on the live database, rolled back by a closing raise. It ran
-- the preconditions, the five patches and the self-checks of that version, then a probe:
--   T1: both functions were re-created and kept their ACL, search_path and SECURITY DEFINER; every self-check passed;
--       _post_lock_notices came out with the md5 of the first rehearsal.
--   T2: _post_lineup_notice ran on the newest final game with a full lineup, once as a first sheet filed after the
--       lock and once as a change after it. The two notes it wrote (the rollback removed them) ended, after the sheet,
--       "Filed after the lock (Rule 5.3). Nothing is owed so long as the lineup stays eligible (Rule 5.2) and no
--       eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5)." and
--       "Changed after the lock; the other club has been told (Rule 5.3). Nothing is owed so long as ..." with the same
--       two conditions; neither said "costs nothing".
-- Its result: REHEARSAL OK: T1 (both functions re-created; ACL, search_path and SECURITY DEFINER kept; every
--   self-check passed; _post_lock_notices md5 35f6b68ded3cefa91c48b755292b5185 as in the first rehearsal) T2
--   (_post_lineup_notice rendered both notes, each ending in its new sentence) md5 7fe40de9872532bb9ee4895adbae0800
-- Afterwards (03:09:21 UTC) both live definitions still had their precondition md5s and ACLs, no probe note was left,
--   and no v584e migration existed: nothing stuck.
-- Rehearsal of this record (2026-12-18, shortly before 05:48 UTC, after the night's games: all twelve were final at
-- 04:39 UTC): one transaction on the live database, rolled back by a closing raise. It ran the preconditions, the five
-- patches and the self-checks above, then a probe:
--   T1: both functions were re-created and kept their ACL, search_path and SECURITY DEFINER; every self-check passed;
--       _post_lock_notices came out with the md5 of the first rehearsal.
--   T2: _post_lineup_notice ran on the newest final game with a full lineup three times, all after the lock: a first
--       sheet, a change of players (the left wing came in) and a reshuffle of the same six (center and left wing
--       swapped). The three notes it wrote (the rollback removed them) each ended "... after the lock (Rule 5.3).
--       Nothing is owed so long as the lineup stays eligible (Rule 5.2) and no eligible rostered player who said
--       Available for the game sits for a training camp player (Rule S2.5).", the change of players with "...; the
--       other club has been told (Rule 5.3). Nothing is owed ...", and none said "costs nothing".
--   T3: the reshuffle's note did not say the other club has been told.
-- Result: REHEARSAL OK: T1 (both functions re-created; ACL, search_path and SECURITY DEFINER kept; every self-check
--   passed; _post_lock_notices md5 35f6b68ded3cefa91c48b755292b5185 as in the first rehearsal) T2 (three notes
--   rendered, each ending in its new sentence) T3 (only the change of players says the other club has been told) new
--   md5 b0759c83db1b2a95385ca9aa9ba0fd7d
-- Afterwards (05:48:00 UTC) both live definitions still had their precondition md5s and ACLs, no probe note was left,
--   and no v584c, v584d or v584e migration existed: nothing stuck.
-- Rehearsed again on 2026-12-22 at 16:13 UTC, after the rebase onto v6.00 (no game until 2027-01-06): the same
-- statements and probe, in one transaction rolled back by the closing raise, gave the same result: REHEARSAL OK, with
-- _post_lock_notices at md5 35f6b68ded3cefa91c48b755292b5185 and the new _post_lineup_notice at md5
-- b0759c83db1b2a95385ca9aa9ba0fd7d, the three notes ending in their new sentences and only the change of players saying
-- the other club has been told. Afterwards both live definitions still had their precondition md5s, no note was left,
-- and no v584c, v584d or v584e migration existed: nothing stuck.
--
-- Applied as migration v584e_lock_notice_order on 2026-12-22 at 19:34:06 UTC (no game until 2027-01-07); read back at
-- 19:34 UTC: _post_lock_notices at md5 35f6b68ded3cefa91c48b755292b5185 and _post_lineup_notice at md5
-- b0759c83db1b2a95385ca9aa9ba0fd7d, the md5s of the rehearsals.
-- tools/sql/grant-audit.sql returned, before and after, only the two rows v5.85 left, both column-not-granted for
-- market_pool_requests.asked_available and asked_eligible: v5.85's counts, private on purpose.
