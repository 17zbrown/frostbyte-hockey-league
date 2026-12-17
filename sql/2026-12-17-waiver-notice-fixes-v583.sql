-- v5.83 (2026-12-17): the Season 2 waiver notices, fixed where a read-only review of v5.79 found them wrong.
--
-- Commissioner, 2026-12-17: "Ship all three". These are the three fixes the review found that need no ruling.
--   1. A turn is announced only while it is still running. Until now its bell (since v5.34) and its DM (since v5.79)
--      went out even for a turn already over. After a market_tick stall longer than one turn's running clock (205.7
--      minutes on Themay7's waiver), the first tick back opens the next turn from the old scheduled end (p_from), so that
--      turn can be over before it is announced. Claim and pass refuse it, and the next tick moves on within 10 seconds,
--      while its bell and DM invite a claim "until" a past time. This has never happened: market-tick (pg_cron job 56)
--      has about 32,000 runs since Dec 14, none failed and no gap was over a minute. The v5.79 one-off block already used
--      the same test.
--   2. The player's name in the turn DM is cut to 64 characters and escaped for Discord through a new helper,
--      public._discord_escape. Members may edit their own gamertag (authenticated holds UPDATE on profiles.gamertag, and
--      guard_profile_role locks only platform_gamertag), and the DM stripped only < and >. A waived player could
--      therefore have bolded or hidden text, or planted a masked link [text](https://...), in a league DM to every later
--      club's front office. It could not ping anyone: the DM lane sends allowed_mentions with nothing to parse. No
--      current name shows differently: eight gamertags hold a markdown character (a lone underscore, an at sign, an angle
--      bracket that v5.79 already dropped), none of them a pair that formats, and the longest gamertag is 25 characters.
--   3. (The site, not this record.) The bell opens the Training camp page instead of You: src/s2/js/core.js.
-- What changes:
--   a. public._discord_escape(text), new. It is the one definition for putting member-written text into a Discord
--      message built in SQL:
--      - control characters become spaces, so no new line can start a heading, a quote or a list;
--      - < and > are removed, so there is no mention, channel, timestamp or <link> syntax;
--      - Discord's markdown characters \ * _ ~ | ` [ ] ( ) : @ are backslash-escaped, and so is a # or - that starts the
--        text. Discord hides the backslashes, so the text shows as written.
--      It is immutable and strict (null in, null out), and no client role may execute it.
--   b. public._market_waiver_turn_dm: its name statement, by the full exact anchor, asserted to match once. The approved
--      words are unchanged, and a plain name such as Themay7 is unchanged too.
--   c. public._market_waiver_advance: the turn's club_notify and the _market_waiver_turn_dm call now sit inside
--      "if v_end > clock_timestamp() then ... end if;", by the full exact anchor, asserted to match once. The turn itself
--      (turn_idx, turn_ends_at, turn_log, the lapse at the next tick) is unchanged.
-- The guard refuses any live definitions but the two this was written against (v5.79's read-back md5s), so the file also
-- fails on a second run. The self-checks carry an undo proof for each function: putting the old text back gives the old
-- md5, byte for byte.
-- Kept: the site notice word for word, the DM's approved words, its recipients and its lane (public._market_dm), the
-- #free-agency post, and the turn mechanics. No table is altered and no table lock is taken (the rehearsal-lock
-- trap of 2026-12-17): replacing a function blocks no caller.
-- Not here: the commissioner's three open questions from the same review (a turn that runs past the movement deadline, the
-- DM to an Owner-approves seat, Rule S2.5 and a member who refuses DMs). The cleared-waivers post to the public
-- #free-agency channel, which this function also writes with the raw name: the review of this record proposed escaping it
-- too, but notify_discord runs every post through public._pillify, which turns a linked member's gamertag into a mention
-- chip (pinging no one), so a linked player's name never reaches Discord as text there (385 of 386 profiles are linked,
-- Themay7 included). Escaping first would break that chip for any name with an escaped character, and the backslashes
-- make new word edges where _pillify could put a club's role chip inside a name. The unlinked case belongs with the other
-- SQL writers that put a member's name into Discord text, which should move to public._discord_escape, in a way that works
-- with _pillify, in a version of their own. The bot's DM lane is a separate session.
-- Rulebook: no rule changes.
-- Undo: in _market_waiver_advance and _market_waiver_turn_dm, put each anchor back in place of its replacement (the
-- self-checks prove that gives md5 2a7eb52549078ae586bb8e3122a2f875 and 7aeffe97df1b78787751fccded812330), then drop
-- public._discord_escape(text).

-- 1) the live definitions must be the ones this was written against (v5.79's read-back), and the helper must be new
do $guard$
declare v_adv text := md5(pg_get_functiondef('public._market_waiver_advance(uuid,timestamptz)'::regprocedure));
        v_dm text := md5(pg_get_functiondef('public._market_waiver_turn_dm(uuid)'::regprocedure));
begin
  if v_adv <> '2a7eb52549078ae586bb8e3122a2f875' then
    raise exception 'v5.83: _market_waiver_advance is not the definition this patch was written against (md5 %)', v_adv;
  end if;
  if v_dm <> '7aeffe97df1b78787751fccded812330' then
    raise exception 'v5.83: _market_waiver_turn_dm is not the definition this patch was written against (md5 %)', v_dm;
  end if;
  if to_regprocedure('public._discord_escape(text)') is not null then
    raise exception 'v5.83: public._discord_escape(text) already exists';
  end if;
end $guard$;

-- 2) member-written text made safe for a Discord message, written once
create function public._discord_escape(p text)
 returns text
 language sql
 immutable strict
 set search_path to ''
as $function$
/* v5.83 (review of v5.79, 2026-12-17; commissioner: "Ship all three"). This is the one definition for putting
   member-written text, such as a gamertag or a display name, into a Discord message built in SQL:
   - control characters become spaces, so no new line can start a heading, a quote or a list;
   - < and > are removed, so there is no mention, channel, timestamp or <link> syntax;
   - Discord's markdown characters \ * _ ~ | ` [ ] ( ) : @ are backslash-escaped, and so is a # or - that starts the text.
   Discord hides the backslashes, so the text shows as written: it cannot bold, hide or strike anything, start a code
   block, mention, or carry a masked or bare link. Escaping the colon is what stops a bare https:// link. Strict: null
   in, null out. The caller bounds the length before escaping, so a cut never splits an escape. */
  select regexp_replace(
           regexp_replace(btrim(replace(replace(regexp_replace(p, '[[:cntrl:]]', ' ', 'g'), '<', ''), '>', '')),
                          '([\\*_~|`\[\]():@])', '\\\1', 'g'),
           '^([#-])', '\\\1')
$function$;
revoke all on function public._discord_escape(text) from public, anon, authenticated;

-- 3) the turn DM: the player's name, cut and escaped, by the full exact anchor
do $patch_dm$
declare v_def text := pg_get_functiondef('public._market_waiver_turn_dm(uuid)'::regprocedure);
        a text := $a$
  select replace(replace(coalesce(nullif(p.gamertag, ''), p.display_name, 'a player'), '<', ''), '>', '') into v_name
    from public.profiles p where p.id = v_w.profile_id;$a$;
        b text := $b$
  /* v5.83 (review of v5.79, 2026-12-17; commissioner: "Ship all three"): the name is cut to 64 characters and escaped
     for Discord by public._discord_escape, which also drops < and >. Members may edit their own gamertag, so the name
     must not bold, hide or link anything in a league DM: a masked link [text](url) would have rendered. */
  select public._discord_escape(left(coalesce(nullif(p.gamertag, ''), p.display_name, 'a player'), 64)) into v_name
    from public.profiles p where p.id = v_w.profile_id;$b$;
        n int;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.83: _market_waiver_turn_dm anchor found % times', n; end if;
  execute replace(v_def, a, b);
end $patch_dm$;

-- 4) _market_waiver_advance: announce a turn only while it is still running, by the full exact anchor
do $patch_adv$
declare v_def text := pg_get_functiondef('public._market_waiver_advance(uuid,timestamptz)'::regprocedure);
        a text := $a$
      /* front office only (p_room false): the waiver order is public, a club's turn is its own business */
      perform public.club_notify(v_team, 'waive', 'Your turn on waivers: ' || v_clean,
        v_clean || ' (' || public._pos_word(v_w.position) || ', ' || public._money(v_w.salary) || ') is on waivers from the '
        || coalesce(v_from, 'club') || '. It is your club''s turn to claim them until ' || v_when
        || '. A claim wins at once and needs an open roster spot, cap room for the salary and the Season 2 minimums; your club may also pass. '
        || case when v_left > 0 then 'After your turn the offer moves to the next club in the waiver order.'
                else 'Your club is the last in the waiver order: if it does not claim them, they join the training camp pool.' end,
        null, 'camp', null, null, false);
      /* v5.79 (commissioner, 2026-12-17): and by Discord DM to each of those seats, as the turn opens, at night too */
      perform public._market_waiver_turn_dm(v_w.id);
      return;$a$;
        b text := $b$
      /* v5.83 (review of v5.79, 2026-12-17; commissioner: "Ship all three"): announce a turn only while it is still
         running. After a market_tick stall longer than one turn's running clock, the first tick back opens the next turn
         from the old scheduled end (p_from), so that turn can be over before it is announced. Claim and pass refuse it,
         and the next tick moves on within 10 seconds, while its bell and DM would invite a claim "until" a past time.
         v5.79's one-off block used the same test. The turn itself (turn_idx, turn_ends_at, turn_log) is unchanged. */
      -- shortcut: a club whose whole turn falls inside an outage is not told and gets no fresh turn, revisit when an outage longer than one turn happens or the commissioner rules on fresh turns
      if v_end > clock_timestamp() then
        /* front office only (p_room false): the waiver order is public, a club's turn is its own business */
        perform public.club_notify(v_team, 'waive', 'Your turn on waivers: ' || v_clean,
          v_clean || ' (' || public._pos_word(v_w.position) || ', ' || public._money(v_w.salary) || ') is on waivers from the '
          || coalesce(v_from, 'club') || '. It is your club''s turn to claim them until ' || v_when
          || '. A claim wins at once and needs an open roster spot, cap room for the salary and the Season 2 minimums; your club may also pass. '
          || case when v_left > 0 then 'After your turn the offer moves to the next club in the waiver order.'
                  else 'Your club is the last in the waiver order: if it does not claim them, they join the training camp pool.' end,
          null, 'camp', null, null, false);
        /* v5.79 (commissioner, 2026-12-17): and by Discord DM to each of those seats, as the turn opens, at night too */
        perform public._market_waiver_turn_dm(v_w.id);
      end if;
      return;$b$;
        n int;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.83: _market_waiver_advance anchor found % times', n; end if;
  execute replace(v_def, a, b);
end $patch_adv$;

-- 5) self-checks
do $chk$
declare v_adv text := pg_get_functiondef('public._market_waiver_advance(uuid,timestamptz)'::regprocedure);
        v_dm text := pg_get_functiondef('public._market_waiver_turn_dm(uuid)'::regprocedure);
        g text := $g$      if v_end > clock_timestamp() then
        /* front office only (p_room false)$g$;
        c text := $c$        perform public._market_waiver_turn_dm(v_w.id);
      end if;
      return;$c$;
        old_adv text := $o$
      /* front office only (p_room false): the waiver order is public, a club's turn is its own business */
      perform public.club_notify(v_team, 'waive', 'Your turn on waivers: ' || v_clean,
        v_clean || ' (' || public._pos_word(v_w.position) || ', ' || public._money(v_w.salary) || ') is on waivers from the '
        || coalesce(v_from, 'club') || '. It is your club''s turn to claim them until ' || v_when
        || '. A claim wins at once and needs an open roster spot, cap room for the salary and the Season 2 minimums; your club may also pass. '
        || case when v_left > 0 then 'After your turn the offer moves to the next club in the waiver order.'
                else 'Your club is the last in the waiver order: if it does not claim them, they join the training camp pool.' end,
        null, 'camp', null, null, false);
      /* v5.79 (commissioner, 2026-12-17): and by Discord DM to each of those seats, as the turn opens, at night too */
      perform public._market_waiver_turn_dm(v_w.id);
      return;$o$;
        new_adv text;
        old_dm text := $o$
  select replace(replace(coalesce(nullif(p.gamertag, ''), p.display_name, 'a player'), '<', ''), '>', '') into v_name
    from public.profiles p where p.id = v_w.profile_id;$o$;
        new_dm text;
        r record;
begin
  -- the gate wraps the bell and the DM, once
  if (length(v_adv) - length(replace(v_adv, g, ''))) / length(g) <> 1 or (length(v_adv) - length(replace(v_adv, c, ''))) / length(c) <> 1
     or (length(v_adv) - length(replace(v_adv, 'perform public._market_waiver_turn_dm(v_w.id);', ''))) / length('perform public._market_waiver_turn_dm(v_w.id);') <> 1
     or (length(v_adv) - length(replace(v_adv, 'perform public.club_notify(', ''))) / length('perform public.club_notify(') <> 1 then
    raise exception 'v5.83 check: the gate does not wrap the turn''s bell and DM exactly once';
  end if;
  -- the undo of the gate gives back v5.79's definition byte for byte (so nothing else in the function changed)
  new_adv := substr(v_adv, position('      /* v5.83 (review of v5.79, 2026-12-17; commissioner: "Ship all three"): announce' in v_adv) - 1);
  new_adv := substr(new_adv, 1, position('      end if;' || chr(10) || '      return;' in new_adv) + length('      end if;' || chr(10) || '      return;') - 1);
  if md5(replace(v_adv, new_adv, old_adv)) <> '2a7eb52549078ae586bb8e3122a2f875' then
    raise exception 'v5.83 check: _market_waiver_advance changed beyond the gate (undo md5 %)', md5(replace(v_adv, new_adv, old_adv));
  end if;
  -- the DM: only the name statement changed (undo proof), and it uses the helper with the 64-character bound
  if position('select public._discord_escape(left(coalesce(nullif(p.gamertag, ''''), p.display_name, ''a player''), 64)) into v_name' in v_dm) = 0
     or position('select replace(replace(coalesce(nullif(p.gamertag' in v_dm) > 0 then
    raise exception 'v5.83 check: the DM does not escape the name through public._discord_escape';
  end if;
  new_dm := substr(v_dm, position('  /* v5.83 (review of v5.79, 2026-12-17; commissioner: "Ship all three"): the name' in v_dm) - 1);
  new_dm := substr(new_dm, 1, position('where p.id = v_w.profile_id;' in new_dm) + length('where p.id = v_w.profile_id;') - 1);
  if md5(replace(v_dm, new_dm, old_dm)) <> '7aeffe97df1b78787751fccded812330' then
    raise exception 'v5.83 check: _market_waiver_turn_dm changed beyond the name (undo md5 %)', md5(replace(v_dm, new_dm, old_dm));
  end if;
  -- the escape, on the cases the review named
  for r in select * from (values
      ('_Ace_', '\_Ace\_'), ('Themay7', 'Themay7'), ('[x](https://e.com)', '\[x\]\(https\://e.com\)'),
      ('a*b~c|d`e', 'a\*b\~c\|d\`e'), ('back\slash', 'back\\slash'), (E'line1\nline2\ttab', 'line1 line2 tab'),
      ('<@123>', '\@123'), ('@everyone', '\@everyone'), ('-dash', '\-dash'), ('#tag', '\#tag'), ('  spaced  ', 'spaced'),
      ('x_y', 'x\_y'), ('Jean-Luc', 'Jean-Luc'), ('100%', '100%')) v(s, want) loop
    if public._discord_escape(r.s) is distinct from r.want then
      raise exception 'v5.83 check: _discord_escape(%) gave %, not %', r.s, public._discord_escape(r.s), r.want;
    end if;
  end loop;
  if public._discord_escape(null) is not null then raise exception 'v5.83 check: _discord_escape(null) is not null'; end if;
  -- grants and kinds
  if not (select p.prosecdef from pg_proc p where p.oid = 'public._market_waiver_turn_dm(uuid)'::regprocedure)
     or not (select p.prosecdef from pg_proc p where p.oid = 'public._market_waiver_advance(uuid,timestamptz)'::regprocedure)
     or (select p.prosecdef or p.provolatile <> 'i' or not p.proisstrict from pg_proc p where p.oid = 'public._discord_escape(text)'::regprocedure)
     or has_function_privilege('anon', 'public._discord_escape(text)', 'execute')
     or has_function_privilege('authenticated', 'public._discord_escape(text)', 'execute')
     or has_function_privilege('anon', 'public._market_waiver_turn_dm(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public._market_waiver_turn_dm(uuid)', 'execute')
     or has_function_privilege('anon', 'public._market_waiver_advance(uuid,timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'public._market_waiver_advance(uuid,timestamptz)', 'execute') then
    raise exception 'v5.83 check: a helper lost SECURITY DEFINER, _discord_escape is not a plain immutable strict function, or a client role may execute one';
  end if;
end $chk$;

-- REHEARSAL, 2026-12-17, on production, in one transaction ending in an uncaught raise
-- (sql/2026-12-17-waiver-notice-fixes-v583.rehearsal.sql: this record byte for byte, then the probes R1 to R5).
-- First run, 6:23 PM ET: R1 to R4 passed. The read-only review of this record then proposed escaping the name in the
-- cleared-waivers post to #free-agency too. A second run with that fourth patch and a new R5 failed R5: notify_discord
-- runs the post through public._pillify, which showed Themay7's name as a mention chip, so the escaped plain name was
-- never in it. The fourth patch was dropped ("Not here" above), and R5 now checks that the clear runs and that its post
-- pings no one.
-- Final run, 6:49 PM ET:
--   R1 NYI (turn 6) opened from a day ago, over at Thu 8:14 AM ET: 0 bells, 0 DMs.
--   R2 CHI (turn 7) opened now, until Fri, Dec 18, 8:14 AM ET: 2 bells, 2 DMs, the approved words.
--   R3 a gamertag with an underscore reached 2 DMs escaped, none raw.
--   R4 no club_notices row, every DM a market DM, the advance's grants as before; the DM helper and _discord_escape
--      {postgres=X/postgres,service_role=X/postgres}.
--   R5 the clear ran and queued one #free-agency post, pinging no one (allowed_mentions parse [], flags 4), the name
--      shown as the player's mention chip by _pillify.
--   md5 advance 04be6e7941ca7beef852638fa15450f1, DM 0ef17f151a291ff0fcda2dcfb480b0b5, escape
--   9af4ad2703dc3c9ea3e8096aa3a6af35, the same as the first run's.
-- Result: REHEARSAL OK: R1 R2 R3 R4 R5.
-- Rolled back, checked at 6:49 PM ET: no _discord_escape, both functions at their v5.79 md5s, Themay7's waiver still on
-- SEA's turn 5, and the last 20 minutes held 3 DMs (all sent) and 3 camp bells: SEA's real turn, opened at 6:40 PM.
--
-- Applied as migration v583_waiver_notice_fixes (version 20261217235036, 6:50 PM ET), this file's statements through
-- "end $chk$;". Read back: md5 advance 04be6e7941ca7beef852638fa15450f1, DM 0ef17f151a291ff0fcda2dcfb480b0b5, escape
-- 9af4ad2703dc3c9ea3e8096aa3a6af35, as rehearsed; the gate block, the DM's name block and the helper's body match this
-- file byte for byte (md5 285c08b6bed8a2654828e30135e1066e, b8bc745059933e39754240b82e731112 and
-- c3bc8c59bd8c09c6b71dd534a305b396); all three functions {postgres=X/postgres,service_role=X/postgres}.
-- tools/sql/grant-audit.sql, as on origin/main at 6:55 PM ET, returned two rows, neither from this record:
-- column-not-granted on market_pool_requests.asked_available and market_pool_requests.asked_eligible, the two counts
-- that migration v585_tc_request_asked_count added at 5:19 PM ET. That version keeps both private on purpose and lists
-- them in its own change to the audit (committed, not yet pushed), and with that change the audit returns zero rows:
-- both rows are on its list, its new check 15 finds no grant on either column, and its new market_pool_request_counts
-- entry is executable. No row names this record's functions.
