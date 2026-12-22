-- v5.84 (2026-12-17): the notices a club's seats read no longer tie a player to a position, and a short position group is
-- no longer answered with a camp request.
-- Numbering: built and rehearsed as v5.84, shipped as v6.05 (other sessions claimed v5.85 to v5.87 as build
-- numbers, and the releases numbered v5.88 to v6.04 shipped first). The comments and errors below keep v5.84;
-- the migration keeps its name, v584_lock_notice_wording.
--
-- Why. The commissioner ruled on 2026-12-17:
--   1. "remember, there is no position lock, so any player can play any position at the end of the day, so even if both
--      team goalies do no have availability to play, someone else on the roster can still play goalie. The rule is only
--      that if you do not play the game in your position group, the game will not count as a playoff eligibility game,
--      however the game would still count towards your stats."
--   2. "A team MUST play a roster player over a training camp player regardless of position as long as they are
--      available."
-- and approved the rulebook session's eighteen position edits with option (a) on every open question ("Approve all
-- (a)"). Edit 11 leaves Rule 5.3 with no position condition, edits 2 and 4 drop "including a goaltender" and the
-- emergency goaltender, and edit 17 lets a club request a camp player only for a game in which, when the request is
-- made, fewer than six (6) of its eligible rostered players have said they are available (Rule S2.5). Four database
-- texts still said otherwise:
--
--   a. public._post_lock_notices: LIVE on every game night. When a club changes a published lineup, the opposing
--      club's Owner, GM and AGM get a site bell and the opposing club room gets a club notice (club_notify, p_room
--      default true) saying the change is allowed "so long as the player is on that club's roster or in its camp and
--      plays their own position (Rule 5.3)". Nothing has checked a position since v3.40 turned the lock off
--      (lineup_slot_ok returns before its group test while position_locks_on is false), and Season 2 has no club camps
--      (Rule S2.5). Opening Night (2026-12-17 03:03 UTC) sent it three times. It now names what Rule 5.3 asks: the
--      club's roster, or a camp player who accepted the club's request for that game (Rules 5.3 and S2.5).
--   b. public.check_roster_minimums (the deferred constraint trigger on roster_spots) and public._market_draw_shortfalls
--      (a market_tick step): after the movement deadline, a seat whose club fell below a group minimum was told to
--      "Cover the gap with a nightly training camp request for each game night", and an open draw lapsed with "nightly
--      training camp requests cover the gap". Ruling 1 says anyone on the roster can still play goal, and edit 17
--      makes the count of available rostered players, not a position gap, the ground for a request. Both now tell the
--      seats, in the same words, what Rules 5.2, 8.3 and S2.5 say. Bells to the club's Owner, GM and AGM only (p_room
--      false). Dormant until the Season 2 movement deadline (projected 2027-01-23).
--   c. public.announce_lifecycle: the public announcement posted when the movement deadline passes said clubs "may
--      still use up to three training camp pool players a night" with no condition. It now names edit 17's condition.
--      Fires once, at the Season 2 movement deadline.
--
-- The book's other copies of these sentences changed in the same version: Rules 2.1, 2.4, 5.2, 5.3 and S2.5
-- (src/live/part3_content.js), the lineup reminders (jobs/discord-scheduler.js) and the Season 2 site.
--
-- Method. Text patches on the live definitions: each function is read with pg_get_functiondef, its live md5 is checked
-- first (a function re-created by another session in between fails loud instead of being overwritten), every anchor
-- must match exactly once, and the patched text is executed (CREATE OR REPLACE keeps the owner, the ACL and the SET
-- search_path clause). The anchors quote the current text, written as the source writes it (club''s). CREATE OR REPLACE
-- FUNCTION takes no lock that blocks a reader of any table, so this record holds nothing that public.s2_league waits on
-- (the trap of 2026-12-17). Comments that record a ruling or a decision (the v3.05 ruling in _post_lock_notices, the
-- 2026-11-23 market decision in check_roster_minimums' header) stay as they are; each changed text gets a v5.84 comment.
-- No other v5.83, v5.84 or v5.85 record re-creates these four functions (checked 2026-12-17, about 23:10 UTC).

-- 1. Preconditions: the live definitions are the ones this record was written against.
do $pre$
declare
  r record;
begin
  for r in select * from (values
      ('public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)'::regprocedure, '0aed176ae7875343683d570cf840a36b'),
      ('public.check_roster_minimums()'::regprocedure, '9736eeaf6a4e8df14b3e7601a06e0dc1'),
      ('public._market_draw_shortfalls(uuid)'::regprocedure, '3185180bd23cb6cc731322519ba9dd6d'),
      ('public.announce_lifecycle()'::regprocedure, 'aff30c96060ff16a98e834d87330edee')) v(fn, want)
  loop
    if md5(pg_get_functiondef(r.fn)) <> r.want then
      raise exception 'v5.84: % is not the definition this record was written against (md5 %, expected %); re-read it and re-anchor',
        r.fn, md5(pg_get_functiondef(r.fn)), r.want;
    end if;
  end loop;
end $pre$;

-- 2. The patches, applied in order per function.
create temp table _v584_patch (ord int primary key, fn regprocedure not null, a text not null, b text not null) on commit drop;
insert into _v584_patch values
-- a. _post_lock_notices: the comment, then the clause.
(1, 'public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)',
$a$
  perform public.club_notify(v_opp, 'lineup',$a$,
$b$
  /* v5.84 (commissioner, 2026-12-17: "there is no position lock, so any player can play any position at the end of the
     day"): the notice no longer says the player brought in must play their own position, which nothing has checked
     since v3.40 turned the lock off (lineup_slot_ok returns before its group test while position_locks_on is false),
     nor "in its camp", which Season 2 does not have (Rule S2.5). It names what Rule 5.3 asks: the club's roster or a
     camp player who accepted the club's request for the game. */
  perform public.club_notify(v_opp, 'lineup',$b$),
(2, 'public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)',
$a$    || 'so long as the player is on that club''s roster or in its camp and plays their own position (Rule 5.3). '$a$,
$b$    || 'so long as each player brought in is on that club''s roster or is a training camp player who accepted its request for this game (Rules 5.3 and S2.5). '$b$),
-- b. check_roster_minimums: the comment, then the remedy.
(3, 'public.check_roster_minimums()',
$a$
    perform public.club_notify(v_team, 'roster', 'Below the Season 2 roster minimum',$a$,
$b$
    /* v5.84 (commissioner, 2026-12-17: "even if both team goalies do no have availability to play, someone else on the
       roster can still play goalie", and "A team MUST play a roster player over a training camp player regardless of
       position as long as they are available"): a group below its minimum is no reason for a camp player, so the seats
       are no longer told to cover it with nightly requests (the 2026-11-23 default the header records). They are told
       what Rules 5.2, 8.3 and S2.5 say; _market_draw_shortfalls says the same in the same words. */
    perform public.club_notify(v_team, 'roster', 'Below the Season 2 roster minimum',$b$),
(4, 'public.check_roster_minimums()',
$a$
      || case when v_future then 'Cover the gap with a nightly training camp request for each game night.'
              else 'Training camp players do not play in the playoffs.' end,$a$,
$b$
      || 'The club still ices each game from its own players, any six at any position, goal included (Rule 5.2). '
      || case when v_future then 'A game played outside a player''s signed-up position group counts toward their statistics but not toward the playoff eligibility floor (Rule 8.3). A training camp player may be requested only for a game in which fewer than six of the club''s eligible rostered players said Available (Rule S2.5).'
              else 'Training camp players do not play in the playoffs.' end,$b$),
-- b. _market_draw_shortfalls: the comment, the lapse reason, then the seats' notice.
(5, 'public._market_draw_shortfalls(uuid)',
$a$
    if public.moves_locked(p_season) then
      update public.replacement_signings set used_at = clock_timestamp(),$a$,
$b$
    if public.moves_locked(p_season) then
      /* v5.84 (commissioner, 2026-12-17, the position rulings quoted in check_roster_minimums): no nightly request
         covers a group gap; the lapse and the seats' notice say what check_roster_minimums says after the deadline. */
      update public.replacement_signings set used_at = clock_timestamp(),$b$),
(6, 'public._market_draw_shortfalls(uuid)',
$a$lapsed_why = 'The movement deadline passed before a player was drawn; nightly training camp requests cover the gap.'$a$,
$b$lapsed_why = 'The movement deadline passed before a player was drawn; no draw is made after it (Rule S2.4).'$b$),
(7, 'public._market_draw_shortfalls(uuid)',
$a$ so the league office draws none. Cover the gap with a nightly training camp request for each game night.',$a$,
$b$ so the league office draws none. The club still ices each game from its own players, any six at any position, goal included (Rule 5.2). A game played outside a player''s signed-up position group counts toward their statistics but not toward the playoff eligibility floor (Rule 8.3). A training camp player may be requested only for a game in which fewer than six of the club''s eligible rostered players said Available (Rule S2.5).',$b$),
-- c. announce_lifecycle: the comment and the announcement, one anchor over both lines.
(8, 'public.announce_lifecycle()',
$a$
    if public._announce_once(s.number, 'fa_closed', 'discord_freeagency_webhook', 'Roster movement is closed',
      'The movement deadline has passed. Waivers, claims and Saturday bidding are closed for the season. Clubs may still use up to three training camp pool players a night, with at least half of each game lineup from the club, until the regular season ends; pool players do not play in the playoffs.') then v_sent := v_sent + 1; end if;$a$,
$b$
    /* v5.84 (edit 17 to Rule S2.5, approved by the commissioner 2026-12-17: "Approve all (a)"; the commissioner's ruling
       the same day: "A team MUST play a roster player over a training camp player regardless of position as long as
       they are available"): the announcement names the condition on a request, fewer than six eligible rostered players
       said Available, instead of saying only that clubs may still use camp players. */
    if public._announce_once(s.number, 'fa_closed', 'discord_freeagency_webhook', 'Roster movement is closed',
      'The movement deadline has passed. Waivers, claims and Saturday bidding are closed for the season. Until the regular season ends, a club may still request a training camp pool player for a game in which fewer than six of its eligible rostered players said Available, up to three a night, with at least half of each game lineup from the club; pool players do not play in the playoffs.') then v_sent := v_sent + 1; end if;$b$);

do $patch$
declare
  f regprocedure; p record; d text; n int;
begin
  for f in select distinct fn from _v584_patch loop
    d := pg_get_functiondef(f);
    for p in select * from _v584_patch where fn = f order by ord loop
      n := (length(d) - length(replace(d, p.a, ''))) / length(p.a);
      if n <> 1 then raise exception 'v5.84: patch % matches % times in %, expected exactly once', p.ord, n, f; end if;
      d := replace(d, p.a, p.b);
    end loop;
    execute d;
  end loop;
end $patch$;

-- 3. Self-checks: raise when the result is not what this record means.
do $chk$
declare
  r record; src text; code text;
  /* the stored source keeps a string literal's doubled quote (player''s), so these are dollar-quoted as written there */
  remedy text := $q$The club still ices each game from its own players, any six at any position, goal included (Rule 5.2). $q$;
  floor_and_ask text := $q$A game played outside a player''s signed-up position group counts toward their statistics but not toward the playoff eligibility floor (Rule 8.3). A training camp player may be requested only for a game in which fewer than six of the club''s eligible rostered players said Available (Rule S2.5).$q$;
begin
  for r in select p.oid, p.proname, p.prosrc, p.prosecdef, p.proconfig, p.proacl::text as acl
             from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
            where ns.nspname = 'public' and p.proname in ('_post_lock_notices','check_roster_minimums','_market_draw_shortfalls','announce_lifecycle')
  loop
    /* the code only: a comment that records a ruling or a decision keeps its words (check_roster_minimums' header
       records the 2026-11-23 "nightly requests cover it" default, and the v5.84 comments name what was retired) */
    code := regexp_replace(regexp_replace(r.prosrc, '/\*.*?\*/', '', 'g'), '--[^\n]*', '', 'g');
    if code ~* '(own position|in its camp|cover the gap|nightly training camp request|requests cover|may still use up to three)' then
      raise exception 'v5.84: % still carries a retired sentence', r.proname;
    end if;
    if not r.prosecdef then raise exception 'v5.84: % lost SECURITY DEFINER', r.proname; end if;
    if r.acl is distinct from '{postgres=X/postgres,service_role=X/postgres}' then
      raise exception 'v5.84: % ACL changed: %', r.proname, r.acl;
    end if;
    if r.proconfig is distinct from (case when r.proname in ('_post_lock_notices','announce_lifecycle')
                                          then array['search_path=public'] else array['search_path=""'] end) then
      raise exception 'v5.84: % search_path changed: %', r.proname, r.proconfig;
    end if;
    if r.prosrc !~ 'v5\.84' then raise exception 'v5.84: % carries no v5.84 comment', r.proname; end if;
  end loop;
  if (select count(*) from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
       where ns.nspname = 'public' and p.proname in ('_post_lock_notices','check_roster_minimums','_market_draw_shortfalls','announce_lifecycle')) <> 4 then
    raise exception 'v5.84: expected exactly one definition of each of the four functions';
  end if;
  src := (select prosrc from pg_proc where oid = 'public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)'::regprocedure);
  if strpos(src, 'or is a training camp player who accepted its request for this game (Rules 5.3 and S2.5). ') = 0 then
    raise exception 'v5.84: _post_lock_notices does not carry the new clause';
  end if;
  for r in select x.fn from (values ('public.check_roster_minimums()'::regprocedure), ('public._market_draw_shortfalls(uuid)'::regprocedure)) x(fn) loop
    src := (select prosrc from pg_proc where oid = r.fn);
    if strpos(src, remedy) = 0 or strpos(src, floor_and_ask) = 0 then
      raise exception 'v5.84: % does not carry the remedy in the agreed words', r.fn;
    end if;
  end loop;
  if strpos((select prosrc from pg_proc where oid = 'public._market_draw_shortfalls(uuid)'::regprocedure),
            'no draw is made after it (Rule S2.4).') = 0 then
    raise exception 'v5.84: _market_draw_shortfalls does not carry the new lapse reason';
  end if;
  if strpos((select prosrc from pg_proc where oid = 'public.announce_lifecycle()'::regprocedure),
            'a club may still request a training camp pool player for a game in which fewer than six of its eligible rostered players said Available, up to three a night') = 0 then
    raise exception 'v5.84: announce_lifecycle does not carry the new announcement';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgname = 'check_roster_minimums_trg'
                  and t.tgfoid = 'public.check_roster_minimums()'::regprocedure) then
    raise exception 'v5.84: check_roster_minimums_trg no longer calls public.check_roster_minimums()';
  end if;
end $chk$;

-- Rehearsal (2026-12-17, about 23:12 UTC, before the night's 8:30 PM ET lineup lock): one transaction on the live database,
-- rolled back by a closing raise. It ran the preconditions, the eight patches and the self-checks above, then a probe:
--   T1: all four functions were re-created (each new md5 differs from its precondition) and every self-check passed:
--       no retired sentence left in the code, the new clause, the remedy in the same words in both 5b functions, the new
--       lapse reason and announcement, SECURITY DEFINER, the ACL {postgres, service_role} and each search_path kept,
--       and check_roster_minimums_trg still bound to check_roster_minimums().
-- Result: REHEARSAL OK: T1 (all four re-created, self-checks passed) new md5s
--   _market_draw_shortfalls=d3c82fc5835413469dd8b288830eecc7 _post_lock_notices=146f8c524c9a07a099d0ffabbd2c40db
--   announce_lifecycle=a09aa4079300cb8bf0a9f00fb5374416 check_roster_minimums=360dbbf1fe346c7fc3886bc8b16aee2b
-- Afterwards the four live definitions still had their precondition md5s: nothing stuck.
--
-- Applied as migration v584_lock_notice_wording (2026-12-17 23:13:48 UTC, over two hours before the night's lineup lock); the four
-- live md5s then matched the rehearsal's. tools/sql/grant-audit.sql (origin's copy) returned two rows, both
-- column-not-granted for market_pool_requests.asked_available and market_pool_requests.asked_eligible: the counts v5.85
-- added at 22:19 UTC, private on purpose, which v5.85's own copy of the audit lists (check 12) and guards (its new check
-- 15). With that copy's checks the audit returned zero rows. Nothing in this migration adds a column, a grant or a
-- function an API role can execute.
