-- REHEARSAL for v6.06 (sql/2026-12-22-lineup-notice-copy-v606.sql) on the live database. Run this whole file as ONE
-- execute_sql call: one call is one transaction, and the closing uncaught raise rolls all of it back. There is no
-- transaction statement here and no handler in this file, so nothing before the raise can commit. pg_net is
-- transactional, so the notes, bells and posts the probes cause are never written or sent. No table lock is taken: the
-- record replaces function bodies only, and the probes insert a few rows that the rollback removes.
-- Expected result: ERROR "REHEARSAL OK: T1 ... T6 ...". Any other error names the row or the probe that failed.
-- REHEARSED on production on 2026-12-22 at 20:09 UTC (one execute_sql call, rolled back by its closing uncaught raise; no
-- game is scheduled until 2027-01-06). Result:
--   REHEARSAL OK: T1 12 rows patched 3 functions. T2 grants and owner unchanged on all 3 (anon may execute 0,
--   authenticated 1, as before). T3 definer, settings and signatures unchanged. T4 eight new strings read back from the
--   live definitions. T5 the club's own note rendered three times after the lock, each ending in its new sentences. Only
--   the change of players says the other club has been told. T6 the opposing club's note ends "nothing is owed. This is
--   so the lineup you are looking at is the current one." Bodies: _post_lineup_notice 6581125dad67ff7305f77840f4ffa8f8,
--   _post_lock_notices a611eee48bd21527f3e06688e370ad43, set_game_lineup 00d5f63e405275e0153c0acb88f982c9
--   Those three hashes are the ones computed offline beforehand, so production patched to exactly the bodies reviewed.
--   Afterward (20:09:44 UTC) the three live bodies still had their old hashes and no note from the probes was left:
--   nothing stuck.
-- APPLIED the same day as migration v606_lineup_notice_copy (version 20261222201038, this record's statements, one
-- transaction). Read back afterward: the three bodies at the hashes above, SECURITY DEFINER and search_path as before,
-- anon may execute none of them and authenticated only set_game_lineup, as before. tools/sql/grant-audit.sql returned
-- only the two column-not-granted rows already known (market_pool_requests.asked_available and asked_eligible, which
-- wait for the Staff Desk release that grants them).
-- Another session's migration v606_board_ceiling_open (19:54 UTC) carries the same number and is unrelated to this record.

set local lock_timeout = '2s';

-- 1) the swaps: (order, function, why, old text, new text). Rows of one function are applied in this order.
create temp table lineup_copy_rows (ord int not null, fn text not null, why text not null, old_text text not null, new_text text not null) on commit drop;
insert into pg_temp.lineup_copy_rows (ord, fn, why, old_text, new_text) values
  (1, 'public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', 'semicolon', $o$'That game is %; its lineup can no longer be changed.'$o$, $n$'That game is %. Its lineup can no longer be changed.'$n$),
  (2, 'public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', 'semicolon', $o$games this %; the limit is % (%).$o$, $n$games this %. The limit is % (%).$n$),
  (3, 'public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', 'semicolon', $o$games of this series; a player may play % of them (Rule 8.3).$o$, $n$games of this series. A player may play % of them (Rule 8.3).$n$),
  (4, 'public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', 'semicolon', $o$, their registered position group; the playoffs need % (Rule 8.3).$o$, $n$, their registered position group. The playoffs need % (Rule 8.3).$n$),
  (5, 'public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', 'dash', $o$'% has % regular-season games — the playoffs need % (Rule 8.3).'$o$, $n$'% has % regular-season games. The playoffs need % (Rule 8.3).'$n$),
  (6, 'public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', 'semicolon', $o$The sheet on file was the preview your opponent saw; it is not edited after puck drop.$o$, $n$The sheet on file was the preview your opponent saw. It is not edited after puck drop.$n$),
  (7, 'public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', 'short', $o$', 30 minutes before puck drop, so they can see roughly who they face. '$o$, $n$', 30 minutes before puck drop. '$n$),
  (8, 'public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', 'short', $o$'Your club can still switch a player until 10 minutes after puck drop (Rule 5.3), so keep an eye out.'$o$, $n$'Your club can still switch a player until 10 minutes after puck drop (Rule 5.3).'$n$),
  (9, 'public._post_lineup_notice(uuid,uuid,public.game_lineups,uuid[],integer,uuid,boolean)', 'dash', $o$coalesce(nullif(pr.gamertag,''),'—')$o$, $n$coalesce(nullif(pr.gamertag,''),'open')$n$),
  (10, 'public._post_lineup_notice(uuid,uuid,public.game_lineups,uuid[],integer,uuid,boolean)', 'semicolon', $o$'. Changed after the lock'$o$, $n$'. Changed after the lock (Rule 5.3).'   /* v6.06 (commissioner, 2026-12-22: "I dont like "-" or ";" in my sentences"): the rule ends this sentence, the other club gets its own */$n$),
  (11, 'public._post_lineup_notice(uuid,uuid,public.game_lineups,uuid[],integer,uuid,boolean)', 'semicolon', $o$then ' (Rule 5.3).' else '; the other club has been told (Rule 5.3).' end$o$, $n$then '' else ' The other club has been told.' end$n$),
  (12, 'public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)', 'semicolon', $o$'Within those conditions nothing is owed; this is so the lineup you are looking at is the current one.'$o$, $n$'Within those conditions nothing is owed. This is so the lineup you are looking at is the current one.'$n$);

-- 2) every patched function as it stands before the first swap, for the self-check
create temp table lineup_copy_before on commit drop as
select p.oid as fn_oid, p.prosecdef, p.proconfig, p.proacl::text as acl, p.proowner, p.provolatile,
       pg_get_function_arguments(p.oid) as args, pg_get_function_result(p.oid) as result, md5(p.prosrc) as src_md5
  from pg_proc p
 where p.oid in (select distinct (r.fn::regprocedure)::oid from pg_temp.lineup_copy_rows r);

-- 3) the patch: each body must be the one this record was written against, and each old text must be in its function's
--    live definition exactly once
do $patch$
declare r record; v_def text; n int; v_rows int; v_fns int;
begin
  select count(*), count(distinct fn) into v_rows, v_fns from pg_temp.lineup_copy_rows;
  if v_rows <> 12 or v_fns <> 3 or (select count(distinct ord) from pg_temp.lineup_copy_rows) <> 12 then
    raise exception 'v6.06: % rows in % functions, expected 12 rows in 3', v_rows, v_fns;
  end if;
  if exists (select 1 from pg_temp.lineup_copy_rows where old_text = '' or new_text = '' or old_text = new_text) then
    raise exception 'v6.06: a row has an empty text, or changes nothing';
  end if;
  for r in select t.fn, t.want, md5(p.prosrc) as got from (values
    ('public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', '466ec25cbb72129d71b670f435360b54'),
    ('public._post_lineup_notice(uuid,uuid,public.game_lineups,uuid[],integer,uuid,boolean)', 'b71a30e3f5203feddd15bff072919406'),
    ('public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)', '6fd6bdb6566dbe6635061c8f068a0328')
    ) t(fn, want) join pg_proc p on p.oid = (t.fn::regprocedure)::oid loop
    if r.got <> r.want then
      raise exception 'v6.06: % is not the body this record was written against (md5 %, expected %). Read it again and prove the rows again.', r.fn, r.got, r.want;
    end if;
  end loop;
  for r in select * from pg_temp.lineup_copy_rows order by ord loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    n := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);
    if n <> 1 then
      raise exception 'v6.06: row % (%): the old text is in the live definition % times, not once: %', r.ord, r.fn, n, left(r.old_text, 90);
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end $patch$;

-- 4) self-checks
do $chk$
declare r record; v_def text; n int;
begin
  -- every row landed: its new text is in the function exactly once, and its old text is gone
  for r in select * from pg_temp.lineup_copy_rows order by ord loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    n := (length(v_def) - length(replace(v_def, r.new_text, ''))) / length(r.new_text);
    if n <> 1 then
      raise exception 'v6.06 check: row % (%): the new text is in the function % times, not once', r.ord, r.fn, n;
    end if;
    if position(r.old_text in r.new_text) = 0 and position(r.old_text in v_def) > 0 then
      raise exception 'v6.06 check: row % (%): the old text is still in the function', r.ord, r.fn;
    end if;
  end loop;
  -- no new text carries a dash or an arrow
  select t.ord, t.fn into r from pg_temp.lineup_copy_rows t
   where position('—' in t.new_text) > 0 or position('–' in t.new_text) > 0 or position('→' in t.new_text) > 0
      or position('-> ' in t.new_text) > 0 or position(' - ' in t.new_text) > 0
   order by t.ord limit 1;
  if found then raise exception 'v6.06 check: row % (%) writes a dash or an arrow', r.ord, r.fn; end if;
  -- the club's own note still says the other club has been told only when players changed (v6.05, finding V1)
  v_def := pg_get_functiondef('public._post_lineup_notice(uuid,uuid,public.game_lineups,uuid[],integer,uuid,boolean)'::regprocedure);
  if position('case when v_out is null and v_in is null then '''' else '' The other club has been told.'' end' in v_def) = 0
     or position('; the other club has been told' in v_def) > 0 then
    raise exception 'v6.06 check: _post_lineup_notice does not keep the other club''s sentence to a change of players';
  end if;
  -- each body is the one reviewed offline
  for r in select t.fn, t.want, md5(p.prosrc) as got from (values
    ('public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', '00d5f63e405275e0153c0acb88f982c9'),
    ('public._post_lineup_notice(uuid,uuid,public.game_lineups,uuid[],integer,uuid,boolean)', '6581125dad67ff7305f77840f4ffa8f8'),
    ('public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)', 'a611eee48bd21527f3e06688e370ad43')
    ) t(fn, want) join pg_proc p on p.oid = (t.fn::regprocedure)::oid loop
    if r.got <> r.want then
      raise exception 'v6.06 check: % did not come out as the body that was reviewed (md5 %, expected %)', r.fn, r.got, r.want;
    end if;
  end loop;
  -- nothing but the bodies changed: definer, search_path, grants, owner, volatility, arguments and result are as before,
  -- and every one of the 3 bodies did change
  select count(*) into n from pg_temp.lineup_copy_before b join pg_proc p on p.oid = b.fn_oid
   where p.prosecdef = b.prosecdef and p.proconfig is not distinct from b.proconfig and p.proacl::text is not distinct from b.acl
     and p.proowner = b.proowner and p.provolatile = b.provolatile
     and pg_get_function_arguments(p.oid) = b.args and pg_get_function_result(p.oid) = b.result
     and md5(p.prosrc) <> b.src_md5;
  if n <> 3 then
    raise exception 'v6.06 check: % of 3 functions changed their body and nothing else', n;
  end if;
end $chk$;

-- PROBES. Everything above, after the header, is the record byte for byte. The block below reads the result, renders the
-- two notes on a finished game and ends in an uncaught raise, so the whole call rolls back: no function is changed, and
-- the notes, bells and pg_net posts made here are never written or sent. No handler here catches anything.
do $probe$
declare v_out text := ''; n int; n2 int; v_game uuid; v_team uuid; v_opp uuid; v_now public.game_lineups; v_old public.game_lineups;
        v_six uuid[]; v_other uuid; v_ids0 text[]; v_def text; v_each text;
        c_tail constant text := 'Nothing is owed so long as the lineup stays eligible (Rule 5.2) and no eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5).';
begin
  -- T1 the count of rows, and of functions whose body changed
  select count(*), count(distinct fn) into n, n2 from pg_temp.lineup_copy_rows;
  if n <> 12 or n2 <> 3 then raise exception 'T1: % rows in % functions, expected 12 in 3', n, n2; end if;
  select count(*) into n from pg_temp.lineup_copy_before b join pg_proc p on p.oid = b.fn_oid where md5(p.prosrc) <> b.src_md5;
  if n <> 3 then raise exception 'T1: % function bodies changed, expected 3', n; end if;
  v_out := v_out || 'T1 12 rows patched 3 functions. ';

  -- T2 grants and owner: proacl before and after
  select count(*) into n from pg_temp.lineup_copy_before b join pg_proc p on p.oid = b.fn_oid
   where p.proacl::text is distinct from b.acl or p.proowner <> b.proowner;
  if n <> 0 then raise exception 'T2: the grants or the owner of % patched functions changed', n; end if;
  select count(*) filter (where has_function_privilege('anon', b.fn_oid, 'execute')),
         count(*) filter (where has_function_privilege('authenticated', b.fn_oid, 'execute')) into n, n2
    from pg_temp.lineup_copy_before b;
  v_out := v_out || 'T2 grants and owner unchanged on all 3 (anon may execute ' || n || ', authenticated ' || n2 || ', as before). ';

  -- T3 SECURITY DEFINER, the function settings (search_path), volatility, arguments and result
  select count(*) into n from pg_temp.lineup_copy_before b join pg_proc p on p.oid = b.fn_oid
   where p.prosecdef <> b.prosecdef or p.proconfig is distinct from b.proconfig or p.provolatile <> b.provolatile
      or pg_get_function_arguments(p.oid) <> b.args or pg_get_function_result(p.oid) <> b.result;
  if n <> 0 then raise exception 'T3: SECURITY DEFINER, the settings or the signature of % patched functions changed', n; end if;
  v_out := v_out || 'T3 definer, settings and signatures unchanged. ';

  -- T4 the new words are in the live definitions
  for v_def in select t.fn || ' lacks: ' || t.txt from (values
      ('public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', 'That game is %. Its lineup can no longer be changed.'),
      ('public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', '% has already played % games this %. The limit is % (%). Playing them again would forfeit the game (Rule %).'),
      ('public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', '% has already played % of the first % games of this series. A player may play % of them (Rule 8.3).'),
      ('public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', '% has % regular-season games %, their registered position group. The playoffs need % (Rule 8.3).'),
      ('public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', 'The sheet on file was the preview your opponent saw. It is not edited after puck drop. Who actually played is read from the box score (Rule 5.3).'),
      ('public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)', '|| ''opponent at '' || v_lockt || '', 30 minutes before puck drop. '''),
      ('public._post_lineup_notice(uuid,uuid,public.game_lineups,uuid[],integer,uuid,boolean)', 'coalesce(nullif(pr.gamertag,''''),''open'')'),
      ('public._post_lock_notices(uuid,uuid,public.game_lineups,uuid[],integer,uuid)', 'Within those conditions nothing is owed. This is so the lineup you are looking at is the current one.')
    ) t(fn, txt) where position(t.txt in pg_get_functiondef(t.fn::regprocedure)) = 0 loop
    raise exception 'T4: %', v_def;
  end loop;
  v_out := v_out || 'T4 eight new strings read back from the live definitions. ';

  -- T5 the club's own note, rendered three times after the lock on the newest final game with a full lineup: a first
  --    lineup, a change of players (another player stood at left wing) and the same six moved (center and left wing
  --    swapped). The rollback removes the three notes and their bells.
  select l.game_id, l.team_id into v_game, v_team from public.game_lineups l join public.games g on g.id = l.game_id
   where g.status = 'final' and num_nonnulls(l.center, l.lw, l.rw, l.ld, l.rd, l.goalie) = 6
   order by g.scheduled_at desc, l.team_id limit 1;
  if v_game is null then raise exception 'T5: no final game with a full lineup to render the notes on'; end if;
  select * into v_now from public.game_lineups where game_id = v_game and team_id = v_team;
  v_six := array[v_now.center, v_now.lw, v_now.rw, v_now.ld, v_now.rd, v_now.goalie];
  select case when g.home_team_id = v_team then g.away_team_id else g.home_team_id end into v_opp from public.games g where g.id = v_game;
  select p.id into v_other from public.profiles p where p.id <> all(v_six) and coalesce(p.gamertag, '') <> '' order by p.id limit 1;
  if v_other is null then raise exception 'T5: no player outside the six to stand in the old lineup'; end if;
  select coalesce(array_agg(c.id::text), '{}') into v_ids0 from public.club_notices c where c.team_id in (v_team, v_opp) and c.link_param = v_game::text;
  perform public._post_lineup_notice(v_game, v_team, null::public.game_lineups, v_six, 0, null, true);
  v_old := v_now; v_old.lw := v_other;
  perform public._post_lineup_notice(v_game, v_team, v_old, v_six, 0, null, true);
  v_old := v_now; v_old.center := v_now.lw; v_old.lw := v_now.center;
  perform public._post_lineup_notice(v_game, v_team, v_old, v_six, 0, null, true);
  select count(*) filter (where c.title like 'Lineup set %' and right(c.body, length('. Filed after the lock (Rule 5.3). ' || c_tail)) = '. Filed after the lock (Rule 5.3). ' || c_tail),
         count(*) filter (where c.title like 'Lineup changed %' and position('. Out ' in c.body) > 0
                            and right(c.body, length('. Changed after the lock (Rule 5.3). The other club has been told. ' || c_tail)) = '. Changed after the lock (Rule 5.3). The other club has been told. ' || c_tail)
    into n, n2 from public.club_notices c
   where c.team_id = v_team and c.link_param = v_game::text and not (c.id::text = any(v_ids0));
  if n <> 1 or n2 <> 1 then raise exception 'T5: % first-lineup notes and % change-of-players notes ended in their new sentences, expected 1 and 1', n, n2; end if;
  select count(*) filter (where position('The same six, moved between positions. ' in c.body) > 0 and position('The other club has been told' in c.body) = 0
                            and right(c.body, length('. Changed after the lock (Rule 5.3). ' || c_tail)) = '. Changed after the lock (Rule 5.3). ' || c_tail),
         count(*) filter (where position(';' in substr(c.body, position('after the lock' in c.body))) > 0 or position('—' in c.body) > 0 or position('costs nothing' in c.body) > 0),
         count(*)
    into n, n2, v_each from public.club_notices c
   where c.team_id = v_team and c.link_param = v_game::text and not (c.id::text = any(v_ids0));
  if n <> 1 or n2 <> 0 or v_each <> '3' then
    raise exception 'T5: of % new notes, % were the same six moved without the other club''s sentence (expected 1 of 3) and % held a semicolon, a dash or "costs nothing" (expected 0)', v_each, n, n2;
  end if;
  v_out := v_out || 'T5 the club''s own note rendered three times after the lock, each ending in its new sentences. Only the change of players says the other club has been told. ';

  -- T6 the opposing club's note for that change of players. Its staff line is queued through pg_net and its audit row
  --    is written, and the rollback removes both.
  v_old := v_now; v_old.lw := v_other;
  perform public._post_lock_notices(v_game, v_team, v_old, v_six, 1, null);
  select count(*), count(*) filter (where right(c.body, length('Within those conditions nothing is owed. This is so the lineup you are looking at is the current one.'))
                                           = 'Within those conditions nothing is owed. This is so the lineup you are looking at is the current one.'
                                      and position(';' in c.body) = 0)
    into n, n2 from public.club_notices c
   where c.team_id = v_opp and c.link_param = v_game::text and not (c.id::text = any(v_ids0));
  if n <> 1 or n2 <> 1 then raise exception 'T6: % notes reached the opposing club and % ended in the two new sentences with no semicolon, expected 1 and 1', n, n2; end if;
  v_out := v_out || 'T6 the opposing club''s note ends "nothing is owed. This is so the lineup you are looking at is the current one." ';

  select string_agg(p.proname || ' ' || md5(p.prosrc), ', ' order by p.proname) into v_each
    from pg_temp.lineup_copy_before b join pg_proc p on p.oid = b.fn_oid;
  raise exception 'REHEARSAL OK: %Bodies: %', v_out, v_each;
end $probe$;
