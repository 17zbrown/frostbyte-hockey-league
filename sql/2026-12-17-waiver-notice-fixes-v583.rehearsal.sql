-- REHEARSAL for v5.83 (sql/2026-12-17-waiver-notice-fixes-v583.sql) on the live database: one transaction, rolled back by
-- the closing uncaught raise. There is no exception handler anywhere, so nothing before the raise can commit; pg_net is
-- transactional and the bot sends only committed discord_dms rows, so nothing reaches Discord. No table lock is taken.
begin;

-- T0 the state before: the advance's grants and the club_notices count
select set_config('reh.acl', (select coalesce(p.proacl::text, '') from pg_proc p where p.oid = 'public._market_waiver_advance(uuid,timestamptz)'::regprocedure), true),
       set_config('reh.cn0', (select count(*)::text from public.club_notices), true);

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

-- R) probes, after the record's own guard, patches and self-checks. Themay7's waiver is the live one; every write below
--    is rolled back by the closing raise.
do $t$
declare w constant uuid := 'af2688f3-14a5-4989-986d-2b211b1e4bc2';
        v public.market_waivers; idx0 int; n_b int; n_d int; e_b int; e_d int; v_until text; v_club text; v_code text;
        v_pid0 uuid; v_pid uuid; v_tag text; v_q0 bigint; v_out text := '';
begin
  select x.* into v from public.market_waivers x where x.id = w for update;
  if not found or v.status <> 'open' or v.turn_idx < 1 then
    raise exception 'REHEARSAL STOP: Themay7''s waiver is not open on a turn (status %, turn %)', v.status, v.turn_idx;
  end if;
  idx0 := v.turn_idx; v_pid0 := v.profile_id;
  if idx0 + 2 > cardinality(v.turn_order) then raise exception 'REHEARSAL STOP: fewer than two clubs left after turn %', idx0; end if;

  -- R1 a stall: the next turn, opened from a day ago, is over before it opens (a whole turn is 205.7 running minutes
  --    plus at most the ten quiet hours, so it always ends within the day), and nobody is told
  perform public._market_waiver_advance(w, clock_timestamp() - interval '1 day');
  select x.* into v from public.market_waivers x where x.id = w;
  select t.code into v_code from public.teams t where t.id = v.turn_order[v.turn_idx];
  if v.status <> 'open' or v.turn_idx <> idx0 + 1 or v.turn_ends_at >= clock_timestamp() then
    raise exception 'R1: the turn was not opened in the past (status %, turn %, ends %)', v.status, v.turn_idx, v.turn_ends_at;
  end if;
  select count(*) into n_d from public.discord_dms d where d.created_at = now();
  select count(*) into n_b from public.notifications x where x.created_at = now();
  if n_d <> 0 or n_b <> 0 then raise exception 'R1: a turn already over was announced (% DMs, % bells)', n_d, n_b; end if;
  v_out := v_out || 'R1 ' || v_code || ' (turn ' || v.turn_idx || ') opened from a day ago, over at '
        || to_char(v.turn_ends_at at time zone 'America/New_York', 'Dy FMHH12:MI AM') || ' ET: 0 bells, 0 DMs. ';

  -- R2 the turn after it, opened now, is told as before: a bell per seat, a DM per linked seat, the approved words
  perform public._market_waiver_advance(w, clock_timestamp());
  select x.* into v from public.market_waivers x where x.id = w;
  select t.code, t.name into v_code, v_club from public.teams t where t.id = v.turn_order[v.turn_idx];
  if v.status <> 'open' or v.turn_idx <> idx0 + 2 or v.turn_ends_at <= clock_timestamp() then
    raise exception 'R2: the turn did not open now (status %, turn %, ends %)', v.status, v.turn_idx, v.turn_ends_at;
  end if;
  select count(distinct s.id), count(distinct s.id) filter (where p.discord_id is not null) into e_b, e_d
    from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) s(id) join public.profiles p on p.id = s.id
   where t.id = v.turn_order[v.turn_idx];
  select count(*) into n_b from public.notifications x where x.created_at = now() and x.title = 'Your turn on waivers: Themay7' and x.link_view = 'camp';
  select count(*) into n_d from public.discord_dms d where d.created_at = now();
  if n_b <> e_b or n_d <> e_d or e_d = 0 then raise exception 'R2: % bells and % DMs, expected % and %', n_b, n_d, e_b, e_d; end if;
  v_until := to_char(v.turn_ends_at at time zone 'America/New_York', 'Dy, Mon FMDD, FMHH12:MI AM') || ' ET';
  if exists (select 1 from public.discord_dms d where d.created_at = now() and d.content <>
      'Your club''s turn on waivers: the ' || v_club || ' may claim Themay7 (C, $0.75M), waived by the Blues, until ' || v_until
      || '. A claim wins at once and needs an open roster spot, cap room for the salary and the Season 2 minimums. Your club may also pass. '
      || case when v.turn_idx < cardinality(v.turn_order) then 'After your turn the offer moves to the next club in the waiver order.'
              else 'Your club is the last in the waiver order: if it does not claim them, they join the training camp pool.' end
      || ' Claim or pass on the Training camp page: <https://chelgamingleague.com/#/camp>') then
    raise exception 'R2: a DM is not the approved text';
  end if;
  v_out := v_out || 'R2 ' || v_code || ' (turn ' || v.turn_idx || ') opened now, until ' || v_until || ': ' || n_b || ' bells, '
        || n_d || ' DMs, the approved words. ';

  -- R3 the escape at run time: the same turn offered for a player whose gamertag has an underscore (the name is not
  --    printed: a member's name stays out of the record) puts the escaped name in every DM and never the raw one
  select p.id, p.gamertag into v_pid, v_tag from public.profiles p
   where strpos(p.gamertag, '_') > 0 and p.id <> v.profile_id order by p.id limit 1;
  if v_pid is null then raise exception 'R3: no profile with an underscore in its gamertag'; end if;
  update public.market_waivers set profile_id = v_pid where id = w;
  perform public._market_waiver_turn_dm(w);
  select count(*) into n_d from public.discord_dms d
   where d.created_at = now() and position('may claim ' || public._discord_escape(left(v_tag, 64)) || ' (' in d.content) > 0;
  if n_d <> e_d then raise exception 'R3: % DMs carry the escaped name, expected %', n_d, e_d; end if;
  if exists (select 1 from public.discord_dms d where d.created_at = now() and position('may claim ' || v_tag || ' (' in d.content) > 0) then
    raise exception 'R3: a DM carries the name unescaped';
  end if;
  update public.market_waivers set profile_id = v_pid0 where id = w;
  v_out := v_out || 'R3 a gamertag with an underscore reached ' || n_d || ' DMs escaped, none raw. ';

  -- R4 the rooms heard nothing, every DM is a market DM, the advance kept its grants
  if (select count(*) from public.club_notices) <> current_setting('reh.cn0')::bigint then raise exception 'R4: a club_notices row was written'; end if;
  if exists (select 1 from public.discord_dms d where d.created_at = now() and d.kind <> 'market') then raise exception 'R4: a DM is not a market DM'; end if;
  if (select coalesce(p.proacl::text, '') from pg_proc p where p.oid = 'public._market_waiver_advance(uuid,timestamptz)'::regprocedure) <> current_setting('reh.acl') then
    raise exception 'R4: _market_waiver_advance''s grants changed';
  end if;
  v_out := v_out || 'R4 no club_notices row, every DM a market DM, the advance''s grants as before; the DM helper '
        || (select coalesce(p.proacl::text, '') from pg_proc p where p.oid = 'public._market_waiver_turn_dm(uuid)'::regprocedure)
        || ', _discord_escape ' || (select coalesce(p.proacl::text, '') from pg_proc p where p.oid = 'public._discord_escape(text)'::regprocedure) || '. ';

  -- R5 the clear still runs, and this record leaves it as it was: with Themay7 back on the waiver, the clubs left get
  --    their turns and the last one ends, and the clear queues one post to the public #free-agency channel through
  --    notify_discord and discord_http_post (pg_net, which is transactional, so it is never sent) that pings no one and
  --    carries no link preview. notify_discord runs it through public._pillify, so the name's form (a mention chip for a
  --    linked player) is reported here, not asserted. The clear had never run on the live database before these rehearsals.
  select coalesce(max(q.id), 0) into v_q0 from net.http_request_queue q;
  for i in 1..cardinality(v.turn_order) loop
    exit when (select x.status from public.market_waivers x where x.id = w) <> 'open';
    perform public._market_waiver_advance(w, clock_timestamp());
  end loop;
  select x.* into v from public.market_waivers x where x.id = w;
  if v.status <> 'cleared' then raise exception 'R5: the waiver did not clear (status %, turn %)', v.status, v.turn_idx; end if;
  select count(*), count(*) filter (where s.c ~ '^\*\*<@[0-9]+>\*\* ') into n_d, n_b
    from (select case when position(convert_to('cleared waivers and joined the training camp pool.', 'UTF8') in q.body) > 0
                      then convert_from(q.body, 'UTF8')::jsonb end as j
            from net.http_request_queue q where q.id > v_q0) r,
         lateral (select r.j->>'content' as c) s
   where r.j is not null and s.c ~ '^\*\*.+\*\* \(C\) cleared waivers and joined the training camp pool\.$'
     and r.j->'allowed_mentions'->'parse' = '[]'::jsonb and r.j->>'flags' = '4';
  if n_d <> 1 then raise exception 'R5: % cleared-waivers posts that ping no one and carry no preview, expected 1', n_d; end if;
  v_out := v_out || 'R5 the clear ran and queued one #free-agency post, pinging no one (allowed_mentions parse [], flags 4), '
        || case when n_b = 1 then 'the name shown as the player''s mention chip by _pillify' else 'the name as text' end
        || '. md5 advance ' || md5(pg_get_functiondef('public._market_waiver_advance(uuid,timestamptz)'::regprocedure))
        || ', DM ' || md5(pg_get_functiondef('public._market_waiver_turn_dm(uuid)'::regprocedure))
        || ', escape ' || md5(pg_get_functiondef('public._discord_escape(text)'::regprocedure)) || '.';
  raise exception 'REHEARSAL OK: %', v_out;
end $t$;
