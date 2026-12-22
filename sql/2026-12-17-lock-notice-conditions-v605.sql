-- v5.84 (2026-12-17, the same night as v584_lock_notice_wording): the lineup-change notice states every condition of
-- Rules 5.3 and S2.5 and the real window, and the training camp announcements name the condition on a request.
-- Numbering: built and rehearsed as v5.84, shipped as v6.05 (other sessions claimed v5.85 to v5.87 as build
-- numbers, and the releases numbered v5.88 to v6.04 shipped first). The comments and errors below keep v5.84;
-- the migration keeps its name, v584b_lock_notice_conditions.
--
-- Why. The adversarial review of the v5.84 release (2026-12-17, about 00:15 UTC on 2026-12-18) confirmed three defects
-- in database texts, one of them in the sentence sql/2026-12-17-lock-notice-wording-v605.sql had just rewritten:
--   N1 (important, LIVE on every game night). public._post_lock_notices tells the opposing club's Owner, GM and AGM
--      (bells) and its whole club room (club_notify, p_room default true) that a lineup change after the lock "is allowed
--      ... so long as each player brought in is on that club's roster or is a training camp player who accepted its
--      request for this game (Rules 5.3 and S2.5)". That is an incomplete condition stated as a sufficient one. Rule 5.3
--      also requires that "the lineup remains eligible under Rule 5.2", and Rule S2.5 (edit 18, approved 2026-12-17:
--      "Approve all (a)") carries the commissioner's ruling of the same day, "A team MUST play a roster player over a
--      training camp player regardless of position as long as they are available", whether before or after the lineup
--      locks. A club that swaps an available rostered player out for a camp player after game 2's own lock would have
--      been told "That is allowed". The lineup reminders in jobs/discord-scheduler.js (this release) state both
--      conditions and the precedence; the notice now says what they say.
--   N2 (minor, older than v5.84, in the same sentence). The notice said "allowed right up to puck drop", its staff line
--      in the management moves channel "Allowed up to puck drop", and set_game_lineup's bell to a dressed player "Your
--      club can still switch a player right up to puck drop (Rule 5.3)". Rule 5.3 says "The system accepts a change
--      until ten (10) minutes after the scheduled puck drop", and set_game_lineup refuses a club only from
--      scheduled_at + 10 minutes. admin_audit holds 32 post_lock_change rows, 7 of them made between puck drop and ten
--      minutes after it. All three texts now give the real window, as the reminders do.
--   N3 (minor, fires next in Season 3). public.announce_lifecycle's fa_open post ("A club may also use up to three pool
--      players on a game night") and season_tonight post ("a club may use up to three pool players a night") still
--      stated the camp permission with no condition; v584_lock_notice_wording fixed only fa_closed, and its self-check
--      regex ('may still use up to three') missed both. Both fired for Season 2 (ann_2_fa_open 2026-12-13,
--      ann_2_season_tonight 2026-12-16), so nothing is posted this season; they now name edit 17's condition, the same
--      words as fa_closed, for the next season that runs the market.
--
-- The staff line keeps its "nothing owed" (Rule 5.3: "A change made after the lock carries no penalty") and now names
-- the two conditions, so the league office sees when a change may be a matter for Chapter 7 (Q2 (a): a breach of the
-- ruling is not an ineligible lineup, so nothing refuses it).
--
-- Method. The v584_lock_notice_wording method: each function is read with pg_get_functiondef, its live md5 is checked
-- first (a definition re-created by another session in between fails loud instead of being overwritten), every anchor
-- quotes the full current line or sentence as the source writes it (club''s) and must match exactly once, and the patched
-- text is executed (CREATE OR REPLACE keeps the owner, the ACL and the SET search_path clause; each function's ACL,
-- search_path and SECURITY DEFINER are recorded before and compared after). Comments that record a ruling stay as they
-- are (the v3.05 ruling in _post_lock_notices and in set_game_lineup); each changed text gets a v5.84 comment.
-- Locks. CREATE OR REPLACE FUNCTION takes no lock that blocks a caller or a reader of any table, so nothing
-- public.s2_league reads waits on this record (the trap of 2026-12-17). The 500 ms lock timeout, the record's first
-- statement, only stops it from queueing behind another session re-creating one of these functions; if it times out,
-- nothing is applied: run it again.
-- No v5.83, v5.85 or v5.87 draft re-creates these three functions or checks their md5s (checked 2026-12-18 00:25 UTC:
-- the camp alert and Staff Desk drafts name set_game_lineup and _post_lock_notices only in comments and the audit).

set local lock_timeout = '500ms';

-- 1. Preconditions: the live definitions are the ones this record was written against; their grants are kept for step 3.
create temp table _v584b_before (fn regprocedure primary key, defmd5 text, acl text, cfg text[], secdef boolean) on commit drop;
do $pre$
declare
  r record;
begin
  for r in select * from (values
      ('public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)'::regprocedure, '146f8c524c9a07a099d0ffabbd2c40db'),
      ('public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)'::regprocedure, '89273dc716d0c2f72b532bb50037da6a'),
      ('public.announce_lifecycle()'::regprocedure, 'a09aa4079300cb8bf0a9f00fb5374416')) v(fn, want)
  loop
    if md5(pg_get_functiondef(r.fn)) <> r.want then
      raise exception 'v5.84b: % is not the definition this record was written against (md5 %, expected %); re-read it and re-anchor',
        r.fn, md5(pg_get_functiondef(r.fn)), r.want;
    end if;
    insert into _v584b_before
      select r.fn, r.want, p.proacl::text, p.proconfig, p.prosecdef from pg_proc p where p.oid = r.fn;
  end loop;
end $pre$;

-- 2. The patches, applied in order per function.
create temp table _v584b_patch (ord int primary key, fn regprocedure not null, a text not null, b text not null) on commit drop;
insert into _v584b_patch values
-- N1 and N2: _post_lock_notices, the comment, the club notice, then the staff line.
(1, 'public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)',
$a$     camp player who accepted the club's request for the game. */$a$,
$b$     camp player who accepted the club's request for the game.
     v5.84, the same night (adversarial review, 2026-12-17): that wording left out Rule 5.3's second condition, a
     lineup that stays eligible (Rule 5.2), and the commissioner's ruling of the same day, "A team MUST play a roster
     player over a training camp player regardless of position as long as they are available" (Rule S2.5, edit 18),
     and it said "right up to puck drop" where Rule 5.3 and set_game_lineup accept a change until ten minutes after it.
     The notice and the staff line now say all three, in the lineup reminders' words (jobs/discord-scheduler.js). */$b$),
(2, 'public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)',
$a$    || coalesce(v_out,'nobody') || ', in ' || coalesce(v_in,'nobody') || '. That is allowed right up to puck drop, '
    || 'so long as each player brought in is on that club''s roster or is a training camp player who accepted its request for this game (Rules 5.3 and S2.5). '$a$,
$b$    || coalesce(v_out,'nobody') || ', in ' || coalesce(v_in,'nobody') || '. That is allowed until 10 minutes after puck drop, '
    || 'so long as each player brought in is on that club''s roster or is a training camp player who accepted its request for this game, and the lineup stays eligible (Rules 5.2 and 5.3); '
    || 'an eligible rostered player who said Available for the game still plays before any training camp player (Rule S2.5). '$b$),
(3, 'public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)',
$a$      || ', in ' || coalesce(v_in,'nobody') || '. Allowed up to puck drop, nothing owed (Rule 5.3).', false);$a$,
$b$      || ', in ' || coalesce(v_in,'nobody') || '. Allowed until 10 minutes after puck drop, nothing owed, if the lineup stays eligible (Rule 5.3) '
      || 'and no eligible rostered player who said Available sits for a training camp player (Rule S2.5).', false);$b$),
-- N2: set_game_lineup, the bell to a player the club dresses.
(4, 'public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)',
$a$          || 'Your club can still switch a player right up to puck drop (Rule 5.3), so keep an eye out.',$a$,
$b$          /* v5.84 (adversarial review, 2026-12-17): Rule 5.3 and the refusal above accept a change until ten minutes
             after puck drop, not "right up to" it; the bell gives the real window, as the lineup reminders do. */
          || 'Your club can still switch a player until 10 minutes after puck drop (Rule 5.3), so keep an eye out.',$b$),
-- N3: announce_lifecycle, fa_open (comment, then sentence) and season_tonight (comment, then sentence).
(5, 'public.announce_lifecycle()',
$a$    if public._announce_once(s.number, 'fa_open', 'discord_freeagency_webhook', 'The training camp pool is open',$a$,
$b$    /* v5.84 (adversarial review, 2026-12-17; edit 17 to Rule S2.5, approved by the commissioner 2026-12-17: "Approve
       all (a)"): like fa_closed below, the post names the condition on a request, fewer than six eligible rostered
       players said Available, instead of stating the camp permission with no condition. */
    if public._announce_once(s.number, 'fa_open', 'discord_freeagency_webhook', 'The training camp pool is open',$b$),
(6, 'public.announce_lifecycle()',
$a$A club may also use up to three pool players on a game night, as long as at least half of each game lineup is the club''s own players.'$a$,
$b$A club may also request a pool player for a game in which fewer than six of its eligible rostered players said Available, up to three a night, as long as at least half of each game lineup is the club''s own players.'$b$),
(7, 'public.announce_lifecycle()',
$a$    if public._announce_once(s.number, 'season_tonight', 'discord_default_webhook', 'Puck drops tonight',$a$,
$b$    /* v5.84 (adversarial review, 2026-12-17): the same condition as fa_open and fa_closed (Rule S2.5, edit 17). */
    if public._announce_once(s.number, 'season_tonight', 'discord_default_webhook', 'Puck drops tonight',$b$),
(8, 'public.announce_lifecycle()',
$a$and so do training camp pool requests: a club may use up to three pool players a night, and at least half of every game lineup must be the club''s own players.'$a$,
$b$and so do training camp pool requests: a club may request a pool player for a game in which fewer than six of its eligible rostered players said Available, up to three a night, and at least half of every game lineup must be the club''s own players.'$b$);

do $patch$
declare
  f regprocedure; p record; d text; n int;
begin
  for f in select distinct fn from _v584b_patch loop
    d := pg_get_functiondef(f);
    for p in select * from _v584b_patch where fn = f order by ord loop
      n := (length(d) - length(replace(d, p.a, ''))) / length(p.a);
      if n <> 1 then raise exception 'v5.84b: patch % matches % times in %, expected exactly once', p.ord, n, f; end if;
      d := replace(d, p.a, p.b);
    end loop;
    execute d;
  end loop;
end $patch$;

-- 3. Self-checks: raise when the result is not what this record means.
do $chk$
declare
  r record; code text; src text;
begin
  for r in select b.fn, b.defmd5, b.acl, b.cfg, b.secdef, p.prosrc, p.proacl::text as acl_now, p.proconfig, p.prosecdef,
                  md5(pg_get_functiondef(b.fn)) as md5_now
             from _v584b_before b join pg_proc p on p.oid = b.fn
  loop
    if r.md5_now = r.defmd5 then raise exception 'v5.84b: % was not re-created', r.fn; end if;
    if r.acl_now is distinct from r.acl then raise exception 'v5.84b: % ACL changed: % (was %)', r.fn, r.acl_now, r.acl; end if;
    if r.proconfig is distinct from r.cfg then raise exception 'v5.84b: % config changed: % (was %)', r.fn, r.proconfig, r.cfg; end if;
    if r.prosecdef is distinct from r.secdef then raise exception 'v5.84b: % SECURITY DEFINER changed', r.fn; end if;
    /* the code only: the v5.84 comments quote the retired words */
    code := regexp_replace(regexp_replace(r.prosrc, '/\*.*?\*/', '', 'g'), '--[^\n]*', '', 'g');
    if code ~* '(up to puck drop|may (also |still )?use up to three)' then
      raise exception 'v5.84b: % still carries a retired sentence', r.fn;
    end if;
    if r.prosrc !~ 'v5\.84 \(adversarial review, 2026-12-17' and r.prosrc !~ 'v5\.84, the same night \(adversarial review' then
      raise exception 'v5.84b: % carries no comment for this record', r.fn;
    end if;
  end loop;
  if (select count(*) from _v584b_before) <> 3
     or (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
           and p.proname in ('_post_lock_notices','set_game_lineup','announce_lifecycle')) <> 3 then
    raise exception 'v5.84b: expected exactly one definition of each of the three functions';
  end if;
  src := (select prosrc from pg_proc where oid = 'public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)'::regprocedure);
  if strpos(src, '. That is allowed until 10 minutes after puck drop, ') = 0
     or strpos(src, 'who accepted its request for this game, and the lineup stays eligible (Rules 5.2 and 5.3); ') = 0
     or strpos(src, 'an eligible rostered player who said Available for the game still plays before any training camp player (Rule S2.5). ') = 0
     or strpos(src, 'Nothing is owed; this is so the lineup you are looking at is the current one.') = 0
     or strpos(src, '. Allowed until 10 minutes after puck drop, nothing owed, if the lineup stays eligible (Rule 5.3) ') = 0
     or strpos(src, 'and no eligible rostered player who said Available sits for a training camp player (Rule S2.5).') = 0 then
    raise exception 'v5.84b: _post_lock_notices does not carry the new notice and staff line';
  end if;
  if strpos((select prosrc from pg_proc where oid = 'public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)'::regprocedure),
            'Your club can still switch a player until 10 minutes after puck drop (Rule 5.3), so keep an eye out.') = 0 then
    raise exception 'v5.84b: set_game_lineup does not carry the new bell';
  end if;
  src := (select prosrc from pg_proc where oid = 'public.announce_lifecycle()'::regprocedure);
  if strpos(src, 'A club may also request a pool player for a game in which fewer than six of its eligible rostered players said Available, up to three a night, as long as') = 0
     or strpos(src, 'a club may request a pool player for a game in which fewer than six of its eligible rostered players said Available, up to three a night, and at least half') = 0
     or strpos(src, 'a club may still request a training camp pool player for a game in which fewer than six of its eligible rostered players said Available') = 0 then
    raise exception 'v5.84b: announce_lifecycle does not carry the condition in all three market posts';
  end if;
end $chk$;

-- Rehearsal (2026-12-18, about 00:25 UTC, 8:25 PM ET on 2026-12-17, over an hour before the night's 8:30 PM ET lineup
-- lock): one transaction on the live database, rolled back by a closing raise. It ran the preconditions, the eight
-- patches and the self-checks above, then a probe:
--   T1: all three functions were re-created (each new md5 differs from its precondition), each kept its ACL,
--       search_path and SECURITY DEFINER, no retired sentence was left in the code, and the new notice, staff line,
--       bell and both announcements were in place, with fa_closed's v584_lock_notice_wording text untouched.
-- Result: REHEARSAL OK: T1 (three functions re-created; ACL, search_path and SECURITY DEFINER kept; every self-check
--   passed) new md5s _post_lock_notices=78d7db5e8c80cb4e9ba23e3a6ba39777 announce_lifecycle=59cb7ae9ddd746b9ce7caab4b1255bc5
--   set_game_lineup=0232b4798697b8c247e950950f9366ab
-- Afterwards (00:25:45 UTC) the three live definitions still had their precondition md5s: nothing stuck.
--
-- Applied as migration v584b_lock_notice_conditions (2026-12-18 00:26:40 UTC, about an hour before the night's lineup
-- lock); the three live md5s then matched the rehearsal's.
-- tools/sql/grant-audit.sql (origin's copy at 273d06f) returned the same two rows as after v584_lock_notice_wording, both
-- column-not-granted for market_pool_requests.asked_available and asked_eligible: v5.85's counts, private on purpose,
-- which v5.85's own copy of the audit lists. Nothing in this migration adds a column, a grant or a function an API role
-- can execute.
