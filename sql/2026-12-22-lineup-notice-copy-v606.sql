-- v6.06 (2026-12-22): lineup notice copy. The wording pass of v6.04, finished in the three lineup functions it held back.
--
-- Commissioner, 2026-12-22: "I am not a fan of automated messages with too many words or AI sounding dialouge. I dont
-- like "-" or ";" in my sentences as it make it feel like AI."
--
-- Why now: v6.04 left public.set_game_lineup, public._post_lineup_notice and public._post_lock_notices alone because the
-- position rulings release (v6.05) was about to replace two of them. v6.05 is live (migrations v584c_award_eligible_deadline,
-- v584d_position_lock_retired and v584e_lock_notice_order, 2026-12-22 19:32 to 19:34 UTC), so the same pass can finish.
-- public.award_eligible, the fourth function held back, sends no words to anyone and is not touched.
--
-- What this record does: 12 text swaps in 3 functions, by the method of v6.04. It first checks that each function's body
-- is the one this record was written against (md5 of prosrc), then makes each swap by exact text in the live definition
-- (pg_get_functiondef), where the old text must be found exactly once, and ends by checking that each body is the one
-- reviewed offline. Any miss stops the record and nothing is changed. CREATE OR REPLACE keeps every function's grants,
-- owner, SECURITY DEFINER and search_path, and the closing self-check compares all of them with a copy taken before the
-- first swap. No table is altered and no table lock is taken: replacing a function blocks no caller (the rehearsal-lock
-- trap of 2026-12-17). The two temporary tables are dropped at commit.
--
-- The swaps:
--   set_game_lineup (8). Six refusals a manager reads lose a semicolon or a dash and become two sentences. The bell
--     "You are dressed" loses two trailing clauses ("so they can see roughly who they face" and "so keep an eye out").
--     Its facts stay: when the lineup is published to the opponent, and that the club can still switch a player until 10
--     minutes after puck drop (Rule 5.3).
--   _post_lineup_notice (3). An empty spot in the club's own note reads "open", not a lone dash. "Changed after the
--     lock; the other club has been told (Rule 5.3)." becomes "Changed after the lock (Rule 5.3). The other club has been
--     told." The second sentence is still said only when players changed (v6.05, finding V1).
--   _post_lock_notices (1). "nothing is owed; this is so the lineup you are looking at is the current one" becomes two
--     sentences.
-- No rule, condition, deadline or recipient changes. What v6.05 made these notes say about Rules 5.2, 5.3 and S2.5 is
-- kept word for word.
-- Left alone on purpose: the length of the opposing club's note, which recites Rule 5.3's conditions in full (shortening
-- it is the commissioner's choice, audit finding discordsql-11), and dashes inside comments that record history.
-- A notice already posted, or already in an inbox, is not edited and nothing is sent again. This record posts nothing.
--
-- Rulebook: no rule changes.
-- Undo: run the patch block with old_text and new_text exchanged, and the two md5 lists exchanged.
-- Run it as ONE transaction (apply_migration does): the lock timeout and the two temporary tables last for that
-- transaction only.
--
-- Status when committed: written against the live bodies read on 2026-12-22 about 3:00 PM ET, after v6.05. Every anchor
-- was proved against those bodies by script (found exactly once, rows applied in this order), and the md5 values in the
-- self-check are the ones that script computed.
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
-- Test: tools/lineup-notice-copy-v606.test.cjs.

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
