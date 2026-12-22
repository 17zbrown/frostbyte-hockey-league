-- v6.09 (2026-12-22) REHEARSAL of sql/2026-12-22-rule-gates-games-v609.sql. For the MAIN session only (CLAUDE.md,
-- database change protocol step 2). Agents never run it. It was written offline, with no Postgres at hand: the anchors
-- were proved by script against the live bodies read on 2026-12-22. It ran once, on production, on 2026-12-22 at
-- 3:25 PM ET, and ended as expected. The record's header holds the result. The record is applied, so a second run
-- stops at the patch ("This record has been applied").
--
-- Run the whole file as ONE statement batch (execute_sql). It holds the record byte for byte, then one block of
-- probes that ends in an uncaught raise, so every change, the record's and the probes', rolls back. There is no begin
-- and no commit. pg_net is transactional, so anything a probe queues for Discord is rolled back with it, and the last
-- line reports how many requests were queued.
-- Expected result: ERROR "REHEARSAL OK (rolled back): T1 ... T10 ...". Any other error names the row, the check or the
-- probe that failed.
--
-- The probes act as a commissioner and as a staff member by setting request.jwt.claims, which is what auth.uid()
-- reads. The session role is not switched: every door probed is SECURITY DEFINER, and its EXECUTE grant is not changed
-- by the record (the self-check compares the grants before and after).
--
-- Handlers. The block has none at its top level, so the closing raise is not caught. A refusal can only be proved by
-- calling the door and catching the one error it must raise, so each refusal probe wraps exactly one call in a
-- handler that names one SQLSTATE (42501, 22023, P0002, P0001 or 23514), the way the rehearsals of v463 and v597 do.
-- One more, for 23514, stands around the probe's own write of a server pick in T9, in case the picks table refuses a
-- second choice with no first. There is no "when others". A call that is not refused, or is refused with other words, raises the probe's own
-- error and everything rolls back.
--
-- What each probe does to real rows before the rollback:
--   T1   declare_forfeit: nothing (three refusals).
--   T2   stats_game_set_result: writes a played final's own result back over itself, and a voided game's.
--   T3   stats_game_row_delete: deletes one real box-score line.
--   T4   withdraw_stat_credit, restore_stat_credit: withdraws one line's credit and restores it.
--   T5   reinstate_roster_spot: nothing (refusals only).
--   T6   guard_roster_cap: text only, not fired.
--   T7   ops_reschedule_game: moves a scheduled game by one minute, then moves a second game to tonight to open a lock.
--   T8   resolve_due_servers and T9 resolve_game_server: move two scheduled games to tonight and settle their servers.
--   T10  guard_season_format: one refused update of the running season.

set local lock_timeout = '2s';

-- 0) what the new code reads must be there, and no season may sit under the new floor
do $pre$
declare n int;
begin
  perform 'public.is_commissioner()'::regprocedure, 'public.market_on(uuid)'::regprocedure,
          'public.night_lock_at(uuid)'::regprocedure, 'public.log_admin_action(text,text,text,jsonb)'::regprocedure;
  select count(*) into n from information_schema.columns c
   where c.table_schema = 'public' and (c.table_name::text, c.column_name::text) in (
     ('games', 'server'), ('games', 'voided'), ('games', 'forfeit_team_id'), ('games', 'went_ot'), ('games', 'status'),
     ('games', 'home_score'), ('games', 'away_score'), ('games', 'scheduled_at'), ('games', 'season_id'),
     ('game_stats', 'game_id'), ('game_stats', 'team_id'),
     ('stat_credit_withdrawals', 'game_id'), ('stat_credit_withdrawals', 'ea_player_id'), ('stat_credit_withdrawals', 'profile_id'),
     ('stat_credit_withdrawals', 'reason'), ('stat_credit_withdrawals', 'created_by'), ('stat_credit_withdrawals', 'created_at'),
     ('seasons', 'roster_max'));
  if n <> 18 then
    raise exception 'v6.09: % of the 18 columns the new code reads exist', n;
  end if;
  /* guard_season_format fires on every update of a season, the crons' included. A season already under the new floor
     would refuse every one of them, so the record stops here and the commissioner decides what that season holds. */
  select count(*) into n from public.seasons s where s.roster_max < 11;
  if n > 0 then
    raise exception 'v6.09: % season(s) hold a roster limit under 11. Nothing was changed.', n;
  end if;
end $pre$;

-- 1) the swaps: (order, function, finding, old text, new text). Rows of one function are applied in this order.
create temp table rule_gates_rows (ord int not null, fn text not null, finding text not null, old_text text not null, new_text text not null) on commit drop;
insert into pg_temp.rule_gates_rows (ord, fn, finding, old_text, new_text) values
  (1, 'public.declare_forfeit(uuid,uuid,boolean)', 'mirror-gamenight-2', $o$if g.id is null then raise exception 'Game not found.'; end if;$o$, $n$if g.id is null then raise exception 'Game not found.'; end if;
  /* v6.09 (commissioner, 2026-09-28: "Do not allow a staffer to undo any forfeits, if there is a mistake entered by
     staff, a commissioner must be notified to step in to fix the problem."): a forfeit or a void already on the game is
     a ruling, and this door wrote a new one over it for any staff member. It now holds the line that forfeit_game and
     stats_game_set_result hold (Rule 3.2), with the same sentence. */
  if (g.forfeit_team_id is not null or coalesce(g.voided, false)) and not public.is_commissioner() then
    raise exception 'This game carries a forfeit or void ruling. Only a commissioner can change it: report the mistake to the commissioners from the game.'
      using errcode = '42501';
  end if;$n$),
  (2, 'public.stats_game_set_result(uuid,integer,integer,boolean,boolean)', 'mirror-record-3', $o$update public.games set home_score = p_home, away_score = p_away,
    went_ot = coalesce(p_ot, went_ot),
    status = case when p_final then 'final'::game_status else status end
  where id = p_game;$o$, $n$/* v6.09 (Rule 4.3: "No game is published on a tied score (Rule 4.1)."): the Game desk refused a level score and an
     overtime result decided by more than one goal, and this door took both from a direct call. The database now says
     what the page says, for a game that is or becomes final. A void and a forfeit are left alone: a void is recorded
     0-0, and a forfeit after a third disconnection keeps "the combined score standing at the third disconnection"
     (Rule 4.3), which may be level. A correction also left no trace (a commissioner's data fix had to write its own
     row), so each one writes the result_corrected audit row those fixes use, with the result before and after. */
  declare v_was public.games;
  begin
    select g.* into v_was from public.games g where g.id = p_game for update;
    if v_was.id is null then raise exception 'Game not found.' using errcode = 'P0002'; end if;
    if not coalesce(v_was.voided, false) and v_was.forfeit_team_id is null
       and (coalesce(p_final, false) or v_was.status = 'final'::public.game_status) then
      if p_home = p_away then
        raise exception 'A league game cannot end level (Rule 4.1). Check the score.' using errcode = '22023';
      end if;
      if coalesce(p_ot, v_was.went_ot, false) and abs(p_home - p_away) <> 1 then
        raise exception 'An overtime game is decided by one goal (Rule 4.1). Check the score or the overtime mark.' using errcode = '22023';
      end if;
    end if;
    update public.games set home_score = p_home, away_score = p_away,
      went_ot = coalesce(p_ot, went_ot),
      status = case when p_final then 'final'::public.game_status else status end
    where id = p_game;
    perform public.log_admin_action('result_corrected', 'game', p_game::text, jsonb_build_object(
      'from', jsonb_build_object('home', v_was.home_score, 'away', v_was.away_score, 'ot', v_was.went_ot, 'status', v_was.status::text),
      'to', jsonb_build_object('home', p_home, 'away', p_away, 'ot', coalesce(p_ot, v_was.went_ot),
                               'status', case when p_final then 'final' else v_was.status::text end),
      'door', 'stats_game_set_result'));
  end;$n$),
  (3, 'public.stats_game_row_delete(uuid)', 'mirror-record-3', $o$delete from public.game_stats where id = p_row_id;$o$, $n$/* v6.09: deleting a box-score line left no trace, and a destructive door owes an audit row. The whole line goes
     into the row, so a line deleted by mistake can be put back from it. A line that does not exist is an error, as it
     is in stats_game_row, where here it was a silent nothing. */
  declare v_old public.game_stats;
  begin
    delete from public.game_stats where id = p_row_id returning * into v_old;
    if v_old.id is null then raise exception 'No such box-score line.' using errcode = 'P0002'; end if;
    perform public.log_admin_action('box_score_line_deleted', 'game', v_old.game_id::text,
      jsonb_build_object('row', v_old.id, 'team', v_old.team_id, 'line', to_jsonb(v_old)));
  end;$n$),
  (4, 'public.withdraw_stat_credit(uuid,text)', 'mirror-record-5', $o$return query select v_game, v_ea, v_name, v_prof;$o$, $n$/* v6.09 (Rule 6.3: "A withdrawal is recorded against the game and the EA account it concerns"): the withdrawal row
     is deleted when the credit is restored, so the audit log keeps the lasting record of both steps. */
  perform public.log_admin_action('stat_credit_withdrawn', 'game', v_game::text,
    jsonb_build_object('ea_player_id', v_ea, 'profile_id', v_prof, 'line', v_name, 'lines', v_hit,
      'reason', coalesce(nullif(btrim(p_reason),''),'personal credit withdrawn by the league office')));
  return query select v_game, v_ea, v_name, v_prof;$n$),
  (5, 'public.restore_stat_credit(uuid,text)', 'mirror-record-5', $o$delete from public.stat_credit_withdrawals w
   where w.game_id = p_game and w.ea_player_id = p_ea_player_id;$o$, $n$/* v6.09 (Rule 6.3: a withdrawal "may be reversed by the league office on the same record"): the reversal deletes
     the withdrawal row. What it said (who held the credit, why it was withdrawn, by whom and when) is written to the
     audit log first, so the record outlives the row. */
  perform public.log_admin_action('stat_credit_restored', 'game', p_game::text,
    (select jsonb_build_object('ea_player_id', w.ea_player_id, 'profile_id', w.profile_id, 'withdrawn_reason', w.reason,
                               'withdrawn_by', w.created_by, 'withdrawn_at', w.created_at)
       from public.stat_credit_withdrawals w where w.game_id = p_game and w.ea_player_id = p_ea_player_id));
  delete from public.stat_credit_withdrawals w
   where w.game_id = p_game and w.ea_player_id = p_ea_player_id;$n$),
  (6, 'public.reinstate_roster_spot(uuid)', 'mirror-roster-1', $o$if r.id is null then raise exception 'No such removal'; end if;$o$, $n$if r.id is null then raise exception 'No such removal'; end if;
  /* v6.09 (Rule S2.4: "A commissioner may undo a removal". Rule S2.5: "A commissioner may undo a waiver while it
     remains open"): the two doors on the site, office_undo_removal and office_undo_waiver, are a commissioner's and
     make the rules' checks (the pool, bidding, the league Discord, the minimums) before they reach this function
     through _office_put_back. Called directly it let any staff member undo either with none of them. A row made by
     the league office's removal or by a waiver is now a commissioner's to put back, here as on the site. Those two
     doors run as the commissioner who pressed them, so they pass as before. A row made any other way stays with the
     league office, as Rule 7.2 has it: "the league office reinstates a roster spot or a sign-up at its discretion". */
  if r.reason in ('removed by the league office', 'waived') and not public.is_commissioner() then
    raise exception 'Only a commissioner can undo a removal or a waiver (Rules S2.4 and S2.5).' using errcode = '42501';
  end if;$n$),
  (7, 'public.guard_roster_cap()', 'mirror-roster-14', $o$raise exception 'Over the salary cap: this move would put the club at %, cap is % (training-camp and unsigned-contract salaries both count — Rule 2.5)',$o$, $n$/* v6.09: the refusal named the salaries of a training camp and of unsigned contracts. Season 2 has no club camps
       (Rule S2.5) and every contract ends with its season (Rule 2.5), so it names the cap and the rule and nothing else. */
    raise exception 'Over the salary cap: this move would put the club at %, and the cap is % (Rule 2.5).',$n$),
  (8, 'public.ops_reschedule_game(uuid,timestamp with time zone)', 'mirror-gamenight-v1', $o$if p_at < now() - interval '1 day' then$o$, $n$/* v6.09 (Rule 3.2: "the deadline is the same for every game of the night"): a night locks thirty minutes before
     its first puck drop (public.night_lock_at), and since v5.30 that lock is the lineup deadline. A game moved in front
     of a night's first game, to a time whose own thirty minutes have already gone, would put the night's lock in the
     past while it is still open, and public._market_lineup_forfeits would forfeit or void every game of the night
     without six on file within ten seconds, clubs outside the move included. That move is refused. A night that has
     already locked keeps its lock (v4.59), so a move inside a locked night is not touched. */
  if public.market_on(g.season_id) and p_at - interval '30 minutes' < now()
     and exists (select 1 from public.games x
                  where x.season_id = g.season_id and x.id <> g.id and x.status = 'scheduled'::public.game_status
                    and not coalesce(x.voided, false) and x.scheduled_at is not null
                    and (x.scheduled_at at time zone 'America/New_York')::date = (p_at at time zone 'America/New_York')::date
                    and public.night_lock_at(x.id) > now()) then
    raise exception 'That time would move the lineup deadline for every club playing that night to a moment that has already passed. Pick a later time or another night.'
      using errcode = '22023';
  end if;
  if p_at < now() - interval '1 day' then$n$),
  (9, 'public.ops_reschedule_game(uuid,timestamp with time zone)', 'mirror-gamenight-v5', $o$insert into public.transactions (season_id, type, description)$o$, $n$/* v6.09 (Rule 4.2: "A club may change its picks without limit until that moment and not afterward"): a moved game
     kept the server settled for its old night, while the picks opened again until the new night's lock and were then
     ignored. A server settled before the move is cleared when the new night has not locked, and the game is settled
     again at that lock from the picks then on file (public.resolve_game_server). The lock read here is the moved
     game's new night, because the update above has run. */
  update public.games set server = null
   where id = p_game and server is not null and now() < public.night_lock_at(p_game);
  insert into public.transactions (season_id, type, description)$n$),
  (10, 'public.resolve_due_servers()', 'mirror-gamenight-v2', $o$and now() >= scheduled_at - interval '30 minutes'$o$, $n$/* v6.09 (Rule 4.2: "the server for each game of the night is settled then"): the night's lock, the one
         public.resolve_game_server reads, where this job waited for each game's own thirty minutes. The coalesce keeps
         that moment for a game whose night has no lock to read. */
      and now() >= coalesce(public.night_lock_at(id), scheduled_at - interval '30 minutes')$n$),
  (11, 'public.resolve_game_server(uuid)', 'mirror-gamenight-v3', $o$select pref1, pref2   into v_p1,  v_p2    from public.game_vetoes where game_id = p_game and team_id = v_home;$o$, $n$select pref1, pref2   into v_p1,  v_p2    from public.game_vetoes where game_id = p_game and team_id = v_home;
  /* v6.09 (Rule 4.2: the Away club's preferred server comes first only "where the Home club named nothing"): a Home
     club that filled only the second choice named a server, and it was read as naming nothing. A lone choice is the
     first choice. */
  if v_p1 is null then v_p1 := v_p2; v_p2 := null; end if;$n$),
  (12, 'public.guard_season_format()', 'mirror-roster-v3', $o$if new.roster_max is null or new.roster_max > v_max or new.roster_max < 9 then
    raise exception 'A % season carries an active roster of 9 to % players (Rule 2.1); roster_max % does not fit the format.', new.format, v_max, new.roster_max using errcode = 'check_violation';$o$, $n$/* v6.09 (rulings of 2026-12-11, Rule S2.4: "at least six (6) forwards, four (4) defensemen and one (1) goaltender"):
     the floor above still counted the earlier five, three and one. A roster limit of nine or ten would leave every
     club unable to meet the minimums, so the floor is the eleven they add up to. */
  -- shortcut: the literal 11 is the Season 2 minimums summed (6 F, 4 D, 1 G in public.season_rules), revisit when a season sets other minimums
  if new.roster_max is null or new.roster_max > v_max or new.roster_max < 11 then
    raise exception 'A % season carries an active roster of 11 to % players (Rule 2.1). A roster limit of % does not fit the format.', new.format, v_max, new.roster_max using errcode = 'check_violation';$n$);

-- 2) every patched function as it stands before the first swap, for the self-check
create temp table rule_gates_before on commit drop as
select p.oid as fn_oid, p.prosecdef, p.proconfig, p.proacl::text as acl, p.proowner, p.provolatile,
       pg_get_function_arguments(p.oid) as args, pg_get_function_result(p.oid) as result, md5(p.prosrc) as src_md5
  from pg_proc p
 where p.oid in (select distinct (r.fn::regprocedure)::oid from pg_temp.rule_gates_rows r);

-- 3) the patch: each old text must be in its function's live definition exactly once, and the new text not yet
do $patch$
declare r record; v_def text; n int; v_rows int; v_fns int;
begin
  select count(*), count(distinct fn) into v_rows, v_fns from pg_temp.rule_gates_rows;
  if v_rows <> 12 or v_fns <> 11 or (select count(distinct ord) from pg_temp.rule_gates_rows) <> 12 then
    raise exception 'v6.09: % rows in % functions, expected 12 rows in 11', v_rows, v_fns;
  end if;
  if exists (select 1 from pg_temp.rule_gates_rows where old_text = '' or new_text = '' or old_text = new_text) then
    raise exception 'v6.09: a row has an empty text, or changes nothing';
  end if;
  if (select count(*) from pg_temp.rule_gates_before) <> 11 then
    raise exception 'v6.09: % functions were read before the patch, expected 11', (select count(*) from pg_temp.rule_gates_before);
  end if;
  for r in select * from pg_temp.rule_gates_rows order by ord loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    n := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);
    if n <> 1 then
      raise exception 'v6.09: row % (%): the old text is in the live definition % times, not once: %', r.ord, r.fn, n, left(r.old_text, 90);
    end if;
    /* seven rows keep their old text inside the new one, so a second run would find its anchor again. The new text
       already being there means this record has run, and it stops. */
    if position(r.new_text in v_def) > 0 then
      raise exception 'v6.09: row % (%): the new text is already in the live definition. This record has been applied.', r.ord, r.fn;
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end $patch$;

-- 4) self-checks
do $chk$
declare r record; v_def text; n int;
begin
  -- every row landed: its new text is in the function exactly once, and its old text is gone unless the new one keeps it
  for r in select * from pg_temp.rule_gates_rows order by ord loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    n := (length(v_def) - length(replace(v_def, r.new_text, ''))) / length(r.new_text);
    if n <> 1 then
      raise exception 'v6.09 check: row % (%): the new text is in the function % times, not once', r.ord, r.fn, n;
    end if;
    if position(r.old_text in r.new_text) = 0 and position(r.old_text in v_def) > 0 then
      raise exception 'v6.09 check: row % (%): the old text is still in the function', r.ord, r.fn;
    end if;
  end loop;
  -- no new text carries a dash or an arrow
  select t.ord, t.fn into r from pg_temp.rule_gates_rows t
   where position('—' in t.new_text) > 0 or position('–' in t.new_text) > 0 or position('→' in t.new_text) > 0
   order by t.ord limit 1;
  if found then raise exception 'v6.09 check: row % (%) writes a dash or an arrow', r.ord, r.fn; end if;
  -- each function holds what its fix adds
  for r in select * from (values
    ('public.declare_forfeit(uuid,uuid,boolean)', 'if (g.forfeit_team_id is not null or coalesce(g.voided, false)) and not public.is_commissioner() then'),
    ('public.stats_game_set_result(uuid,integer,integer,boolean,boolean)', 'A league game cannot end level (Rule 4.1). Check the score.'),
    ('public.stats_game_set_result(uuid,integer,integer,boolean,boolean)', 'An overtime game is decided by one goal (Rule 4.1). Check the score or the overtime mark.'),
    ('public.stats_game_set_result(uuid,integer,integer,boolean,boolean)', 'public.log_admin_action(''result_corrected'', ''game'', p_game::text,'),
    ('public.stats_game_row_delete(uuid)', 'returning * into v_old;'),
    ('public.stats_game_row_delete(uuid)', 'public.log_admin_action(''box_score_line_deleted'', ''game'', v_old.game_id::text,'),
    ('public.withdraw_stat_credit(uuid,text)', 'public.log_admin_action(''stat_credit_withdrawn'', ''game'', v_game::text,'),
    ('public.restore_stat_credit(uuid,text)', 'public.log_admin_action(''stat_credit_restored'', ''game'', p_game::text,'),
    ('public.reinstate_roster_spot(uuid)', 'if r.reason in (''removed by the league office'', ''waived'') and not public.is_commissioner() then'),
    ('public.reinstate_roster_spot(uuid)', 'Only a commissioner can undo a removal or a waiver (Rules S2.4 and S2.5).'),
    ('public.reinstate_roster_spot(uuid)', 'if not (is_commissioner() or is_staff()) then'),
    ('public.guard_roster_cap()', 'and the cap is % (Rule 2.5).'),
    ('public.ops_reschedule_game(uuid,timestamp with time zone)', 'and public.night_lock_at(x.id) > now()) then'),
    ('public.ops_reschedule_game(uuid,timestamp with time zone)', 'where id = p_game and server is not null and now() < public.night_lock_at(p_game);'),
    ('public.resolve_due_servers()', 'and now() >= coalesce(public.night_lock_at(id), scheduled_at - interval ''30 minutes'')'),
    ('public.resolve_game_server(uuid)', 'if v_p1 is null then v_p1 := v_p2; v_p2 := null; end if;'),
    ('public.guard_season_format()', 'new.roster_max < 11 then'),
    ('public.guard_season_format()', 'an active roster of 11 to % players (Rule 2.1). A roster limit of % does not fit the format.')
    ) t(fn, frag) loop
    if position(r.frag in pg_get_functiondef(r.fn::regprocedure)) = 0 then
      raise exception 'v6.09 check: % does not hold "%"', r.fn, r.frag;
    end if;
  end loop;
  -- and no longer holds what its fix takes out
  for r in select * from (values
    ('public.guard_roster_cap()', 'training-camp'),
    ('public.guard_roster_cap()', 'unsigned-contract'),
    ('public.guard_season_format()', 'new.roster_max < 9'),
    ('public.guard_season_format()', 'roster of 9 to')
    ) t(fn, frag) loop
    if position(r.frag in pg_get_functiondef(r.fn::regprocedure)) > 0 then
      raise exception 'v6.09 check: % still holds "%"', r.fn, r.frag;
    end if;
  end loop;
  -- each guard stands before the write it guards, and each audit row before the statement that would lose its facts
  for r in select * from (values
    ('public.declare_forfeit(uuid,uuid,boolean)', 'and not public.is_commissioner() then', 'update public.games set'),
    ('public.stats_game_set_result(uuid,integer,integer,boolean,boolean)', 'cannot end level', 'update public.games set home_score = p_home'),
    ('public.stats_game_set_result(uuid,integer,integer,boolean,boolean)', 'decided by one goal', 'update public.games set home_score = p_home'),
    ('public.stats_game_set_result(uuid,integer,integer,boolean,boolean)', 'update public.games set home_score = p_home', '''result_corrected'''),
    ('public.restore_stat_credit(uuid,text)', '''stat_credit_restored''', 'delete from public.stat_credit_withdrawals w'),
    ('public.withdraw_stat_credit(uuid,text)', '''stat_credit_withdrawn''', 'return query select v_game, v_ea, v_name, v_prof;'),
    ('public.reinstate_roster_spot(uuid)', 'select * into r from public.roster_spot_removals where id = p_removal;', 'if r.reason in ('),
    ('public.reinstate_roster_spot(uuid)', 'Only a commissioner can undo a removal or a waiver', 'if r.reinstated_at is not null then'),
    ('public.reinstate_roster_spot(uuid)', 'Only a commissioner can undo a removal or a waiver', 'insert into public.roster_spots'),
    ('public.ops_reschedule_game(uuid,timestamp with time zone)', 'and public.night_lock_at(x.id) > now()) then', 'set scheduled_at = p_at'),
    ('public.ops_reschedule_game(uuid,timestamp with time zone)', 'set scheduled_at = p_at', 'update public.games set server = null'),
    ('public.resolve_game_server(uuid)', 'if v_p1 is null then v_p1 := v_p2; v_p2 := null; end if;', 'if v_p1 is not null then')
    ) t(fn, first_frag, then_frag) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if position(r.first_frag in v_def) = 0 or position(r.then_frag in v_def) = 0
       or position(r.first_frag in v_def) > position(r.then_frag in v_def) then
      raise exception 'v6.09 check: in %, "%" does not come before "%"', r.fn, r.first_frag, r.then_frag;
    end if;
  end loop;
  /* the deleted line is written to the audit row with to_jsonb(row). The grant audit (checks 11b and 11d) flags a
     definer door that turns a row into JSON beside the member or sign-up tables, so that function must name neither. */
  select p.prosrc into v_def from pg_proc p where p.oid = 'public.stats_game_row_delete(uuid)'::regprocedure;
  if v_def ~* '(^|[^a-z0-9_])(profiles|season_registrations)\M' then
    raise exception 'v6.09 check: stats_game_row_delete names a table the grant audit guards beside to_jsonb(row)';
  end if;
  -- nothing but the bodies changed: definer, search_path, grants, owner, volatility, arguments and result are as before,
  -- and every one of the 11 bodies did change
  select count(*) into n from pg_temp.rule_gates_before b join pg_proc p on p.oid = b.fn_oid
   where p.prosecdef = b.prosecdef and p.proconfig is not distinct from b.proconfig and p.proacl::text is not distinct from b.acl
     and p.proowner = b.proowner and p.provolatile = b.provolatile
     and pg_get_function_arguments(p.oid) = b.args and pg_get_function_result(p.oid) = b.result
     and md5(p.prosrc) <> b.src_md5;
  if n <> 11 then
    raise exception 'v6.09 check: % of 11 functions changed their body and nothing else', n;
  end if;
  -- the new floor holds for every season on file
  if exists (select 1 from public.seasons s where s.roster_max < 11) then
    raise exception 'v6.09 check: a season holds a roster limit under 11';
  end if;
  /* v6.09 pin: each patched body is the one proved offline (md5 of prosrc, from the live bodies read 2026-12-22 with
     these rows applied). The record is sent to the database inline, so a row that arrived changed in any way stops it here. */
  for r in select * from (values
    ('public.declare_forfeit(uuid,uuid,boolean)', '7bbe0435673b7d59e28b0b738e23c403'),
    ('public.stats_game_set_result(uuid,integer,integer,boolean,boolean)', '22815b4bb65fbe5e1f375f8fff5dd3c0'),
    ('public.stats_game_row_delete(uuid)', 'e0d65d440d2d55d75085cef3e078e593'),
    ('public.withdraw_stat_credit(uuid,text)', 'e5049cd4eb98dba4c7a15dc51027c849'),
    ('public.restore_stat_credit(uuid,text)', '0ab117c09af5e76edd7db7366d765cd0'),
    ('public.reinstate_roster_spot(uuid)', '866dd4c61151e8ddabe191f53545f123'),
    ('public.guard_roster_cap()', 'f4c38c999a3917712234d1a0ec0bfd76'),
    ('public.ops_reschedule_game(uuid,timestamp with time zone)', 'fa798462a2bbf66ce91e3fd837b6da1d'),
    ('public.resolve_due_servers()', 'c7fa3ee3fe6040919c450d449d8679e7'),
    ('public.resolve_game_server(uuid)', '3f0bb56b434d3fc4421b1eaa6aa2cabc'),
    ('public.guard_season_format()', '62224b19222a7189fa7b6540c7069be2')
    ) t(fn, body_sum) loop
    if (select md5(p.prosrc) from pg_proc p where p.oid = r.fn::regprocedure) is distinct from r.body_sum then
      raise exception 'v6.09 check: the body of % is not the one proved offline', r.fn;
    end if;
  end loop; -- v6.09 pin
end $chk$;

-- ===== END RECORD =====

-- 5) the probes: each fix exercised against real rows, then everything rolled back by the closing raise
do $probe$
declare
  v_comm uuid; v_staff uuid; v_s2 uuid := public.current_season_id();
  v_g public.games; v_g2 public.games; v_now public.games;
  v_line public.game_stats; v_now_line public.game_stats;
  v_got text; v_n int; v_id uuid; v_q0 bigint; v_q1 bigint;
  v_veto text; v_apref text; v_srv text; v_at timestamptz; v_ok boolean;
  v_out text := '';
  c_ruling constant text := 'This game carries a forfeit or void ruling. Only a commissioner can change it: report the mistake to the commissioners from the game.';
  c_boxed constant text := 'This game already has imported box scores.%';
  c_lock constant text := 'That time would move the lineup deadline for every club playing that night to a moment that has already passed. Pick a later time or another night.';
begin
  select count(*) into v_q0 from net.http_request_queue;
  select p.id into v_comm from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1;
  select p.id into v_staff from public.profiles p
   where p.role = 'staff' and not p.banned and not public.is_staff_suspended(p.id) order by p.id limit 1;
  if v_comm is null or v_staff is null or v_s2 is null then
    raise exception 'rehearsal: no commissioner, no staff member or no running season to probe with';
  end if;

  -- T1 declare_forfeit (mirror-gamenight-2): a ruling already on the game is a commissioner's to change
  select x.* into v_g from public.games x
   where x.forfeit_team_id is not null or coalesce(x.voided, false)
   order by exists (select 1 from public.game_stats s where s.game_id = x.id) desc, x.scheduled_at desc nulls last limit 1;
  select x.* into v_g2 from public.games x
   where x.forfeit_team_id is null and not coalesce(x.voided, false) and x.status = 'final'
     and exists (select 1 from public.game_stats s where s.game_id = x.id)
   order by x.scheduled_at desc nulls last limit 1;
  if v_g.id is null or v_g2.id is null then
    v_out := v_out || 'T1 skipped (no game carries a ruling, or no played final). ';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
    begin perform public.declare_forfeit(v_g.id, null, true); v_got := 'not refused';
    exception when sqlstate '42501' then v_got := sqlerrm; end;
    if v_got is distinct from c_ruling then raise exception 'T1a: a staff member on a ruled game got: %', v_got; end if;
    /* a played final with no ruling: the new guard lets the staff member through, and the old box-score refusal answers */
    begin perform public.declare_forfeit(v_g2.id, null, true); v_got := 'not refused';
    exception when sqlstate 'P0001' then v_got := sqlerrm; end;
    if v_got not like c_boxed then raise exception 'T1b: a staff member on a played game with no ruling got: %', v_got; end if;
    if exists (select 1 from public.game_stats s where s.game_id = v_g.id) then
      perform set_config('request.jwt.claims', json_build_object('sub', v_comm, 'role', 'authenticated')::text, true);
      begin perform public.declare_forfeit(v_g.id, null, true); v_got := 'not refused';
      exception when sqlstate 'P0001' then v_got := sqlerrm; end;
      if v_got not like c_boxed then raise exception 'T1c: a commissioner on a ruled game got: %', v_got; end if;
      v_out := v_out || 'T1 staff refused on a ruled game and not on an unruled one, a commissioner passes the guard. ';
    else
      v_out := v_out || 'T1 staff refused on a ruled game and not on an unruled one (a commissioner on a ruled game was not probed: no ruled game has box scores, so the call would have written). ';
    end if;
  end if;

  -- T2 stats_game_set_result (mirror-record-3): no level final, no overtime margin but one, an audit row for each correction
  perform set_config('request.jwt.claims', json_build_object('sub', v_comm, 'role', 'authenticated')::text, true);
  select x.* into v_g from public.games x
   where x.status = 'final' and x.forfeit_team_id is null and not coalesce(x.voided, false)
     and x.home_score is not null and x.away_score is not null and x.home_score <> x.away_score
     and (not coalesce(x.went_ot, false) or abs(x.home_score - x.away_score) = 1)
   order by (x.season_id = v_s2) desc, x.scheduled_at desc nulls last limit 1;
  if v_g.id is null then raise exception 'T2: no played final to probe'; end if;
  begin perform public.stats_game_set_result(v_g.id, 3, 3, true, false); v_got := 'not refused';
  exception when sqlstate '22023' then v_got := sqlerrm; end;
  if v_got is distinct from 'A league game cannot end level (Rule 4.1). Check the score.' then raise exception 'T2a: a level final got: %', v_got; end if;
  begin perform public.stats_game_set_result(v_g.id, 5, 2, true, true); v_got := 'not refused';
  exception when sqlstate '22023' then v_got := sqlerrm; end;
  if v_got is distinct from 'An overtime game is decided by one goal (Rule 4.1). Check the score or the overtime mark.' then
    raise exception 'T2b: an overtime result decided by three goals got: %', v_got;
  end if;
  begin perform public.stats_game_set_result(gen_random_uuid(), 3, 2, true, false); v_got := 'not refused';
  exception when sqlstate 'P0002' then v_got := sqlerrm; end;
  if v_got is distinct from 'Game not found.' then raise exception 'T2c: a game that does not exist got: %', v_got; end if;
  /* the game's own result written back over itself: nothing changes, and the audit row must be there */
  perform public.stats_game_set_result(v_g.id, v_g.home_score, v_g.away_score, true, coalesce(v_g.went_ot, false));
  select x.* into v_now from public.games x where x.id = v_g.id;
  select count(*) into v_n from public.admin_audit a
   where a.action = 'result_corrected' and a.target_id = v_g.id::text and a.detail->>'door' = 'stats_game_set_result'
     and (a.detail->'from'->>'home')::int = v_g.home_score and (a.detail->'from'->>'away')::int = v_g.away_score
     and (a.detail->'to'->>'home')::int = v_g.home_score and (a.detail->'to'->>'away')::int = v_g.away_score
     and a.detail->'from'->>'status' = 'final' and a.detail->'to'->>'status' = 'final';
  if v_now.home_score <> v_g.home_score or v_now.away_score <> v_g.away_score or v_now.status <> 'final' or v_n <> 1 then
    raise exception 'T2d: the result written back over itself reads %-% (%), with % audit rows', v_now.home_score, v_now.away_score, v_now.status, v_n;
  end if;
  select x.* into v_g2 from public.games x
   where coalesce(x.voided, false) and x.status = 'final' and x.home_score is not null and x.home_score = x.away_score
   order by x.scheduled_at desc nulls last limit 1;
  if v_g2.id is null then
    v_out := v_out || 'T2 a level final and a wide overtime margin refused, an unknown game refused, a result written back with its audit row (a void was not probed: no voided game holds a level score). ';
  else
    perform public.stats_game_set_result(v_g2.id, v_g2.home_score, v_g2.away_score, true, coalesce(v_g2.went_ot, false));
    v_out := v_out || 'T2 a level final and a wide overtime margin refused, an unknown game refused, a result written back with its audit row, a void keeps its level score. ';
  end if;

  -- T3 stats_game_row_delete (mirror-record-3): the deleted line is whole in its audit row
  select s.* into v_line from public.game_stats s join public.games x on x.id = s.game_id
   where x.status = 'final'
   order by (x.season_id = v_s2) desc, x.scheduled_at desc nulls last, s.id limit 1;
  if v_line.id is null then raise exception 'T3: no box-score line to probe'; end if;
  begin perform public.stats_game_row_delete(gen_random_uuid()); v_got := 'not refused';
  exception when sqlstate 'P0002' then v_got := sqlerrm; end;
  if v_got is distinct from 'No such box-score line.' then raise exception 'T3a: a line that does not exist got: %', v_got; end if;
  perform public.stats_game_row_delete(v_line.id);
  select count(*) into v_n from public.admin_audit a
   where a.action = 'box_score_line_deleted' and a.target_id = v_line.game_id::text and (a.detail->>'row')::uuid = v_line.id
     and a.detail->'line' = to_jsonb(v_line);
  if exists (select 1 from public.game_stats s where s.id = v_line.id) or v_n <> 1 then
    raise exception 'T3b: the line was not deleted, or % audit rows hold it whole', v_n;
  end if;
  v_out := v_out || 'T3 a deleted line is gone and whole in its audit row, an unknown line refused. ';

  -- T4 withdraw_stat_credit and restore_stat_credit (mirror-record-5): both steps leave an audit row
  select s.* into v_line from public.game_stats s join public.games x on x.id = s.game_id
   where x.status = 'final' and s.profile_id is not null and s.ea_player_id is not null
     and not exists (select 1 from public.stat_credit_withdrawals w where w.game_id = s.game_id and w.ea_player_id = s.ea_player_id)
   order by (x.season_id = v_s2) desc, x.scheduled_at desc nulls last, s.id limit 1;
  if v_line.id is null then
    v_out := v_out || 'T4 skipped (no credited line with an EA account). ';
  else
    select count(*) into v_n from public.withdraw_stat_credit(v_line.id, 'v6.09 rehearsal');
    select s.* into v_now_line from public.game_stats s where s.id = v_line.id;
    select count(*) into v_n from public.admin_audit a
     where a.action = 'stat_credit_withdrawn' and a.target_id = v_line.game_id::text
       and a.detail->>'ea_player_id' = v_line.ea_player_id::text and (a.detail->>'profile_id')::uuid = v_line.profile_id
       and a.detail->>'reason' = 'v6.09 rehearsal' and (a.detail->>'lines')::int >= 1;
    if v_now_line.profile_id is not null or v_n <> 1 then
      raise exception 'T4a: after the withdrawal the line is credited to %, with % audit rows', v_now_line.profile_id, v_n;
    end if;
    select t.restored_to, t.lines into v_id, v_n from public.restore_stat_credit(v_line.game_id, v_line.ea_player_id::text) t;
    select s.* into v_now_line from public.game_stats s where s.id = v_line.id;
    if v_id is distinct from v_line.profile_id or coalesce(v_n, 0) < 1 or v_now_line.profile_id is distinct from v_line.profile_id
       or exists (select 1 from public.stat_credit_withdrawals w where w.game_id = v_line.game_id and w.ea_player_id = v_line.ea_player_id) then
      raise exception 'T4b: the restore answered % for % lines, and the line is credited to %', v_id, v_n, v_now_line.profile_id;
    end if;
    select count(*) into v_n from public.admin_audit a
     where a.action = 'stat_credit_restored' and a.target_id = v_line.game_id::text
       and a.detail->>'ea_player_id' = v_line.ea_player_id::text and (a.detail->>'profile_id')::uuid = v_line.profile_id
       and a.detail->>'withdrawn_reason' = 'v6.09 rehearsal' and (a.detail->>'withdrawn_by')::uuid = v_comm
       and a.detail->>'withdrawn_at' is not null;
    if v_n <> 1 then raise exception 'T4c: % audit rows keep what the deleted withdrawal said', v_n; end if;
    v_out := v_out || 'T4 a withdrawal and its reversal each leave an audit row, and the credit is back. ';
  end if;

  -- T5 reinstate_roster_spot (mirror-roster-1): a removal by the league office or a waiver is a commissioner's to put
  -- back. Every call here is refused before the function writes, so nothing is put back.
  perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  /* a staff member still passes the league office gate (Rule 7.2): a removal that does not exist is the next refusal */
  begin perform public.reinstate_roster_spot(gen_random_uuid()); v_got := 'not refused';
  exception when sqlstate 'P0001' then v_got := sqlerrm; end;
  if v_got is distinct from 'No such removal' then raise exception 'T5a: a staff member with a removal that does not exist got: %', v_got; end if;
  /* a row the new guard covers, one already put back first, so a commissioner's call stops at the next refusal */
  select x.id, x.reinstated_at is not null into v_id, v_ok from public.roster_spot_removals x
   where x.reason in ('removed by the league office', 'waived')
   order by (x.reinstated_at is not null) desc, x.removed_at desc limit 1;
  if v_id is null then
    v_out := v_out || 'T5 staff pass the league office gate (the new guard was not probed: no removal by the league office and no waiver is on record). ';
  else
    begin perform public.reinstate_roster_spot(v_id); v_got := 'not refused';
    exception when sqlstate '42501' then v_got := sqlerrm; end;
    if v_got is distinct from 'Only a commissioner can undo a removal or a waiver (Rules S2.4 and S2.5).' then
      raise exception 'T5b: a staff member on a removal or a waiver got: %', v_got;
    end if;
    if v_ok then
      perform set_config('request.jwt.claims', json_build_object('sub', v_comm, 'role', 'authenticated')::text, true);
      begin perform public.reinstate_roster_spot(v_id); v_got := 'not refused';
      exception when sqlstate 'P0001' then v_got := sqlerrm; end;
      if v_got is distinct from 'That removal has already been reinstated' then raise exception 'T5c: a commissioner on a removal already put back got: %', v_got; end if;
      v_out := v_out || 'T5 staff refused on a removal or a waiver and not at the league office gate, a commissioner passes the guard. ';
    else
      v_out := v_out || 'T5 staff refused on a removal or a waiver and not at the league office gate (a commissioner was not probed: no such row has been put back, so the call would have written). ';
    end if;
  end if;

  -- T6 guard_roster_cap (mirror-roster-14): the refusal's text only. Firing it needs a club pushed over the cap, so it is
  -- proved by the self-check, and CREATE OR REPLACE has compiled the new RAISE with its two values.
  v_out := v_out || 'T6 text only, not fired. ';

  -- T7 ops_reschedule_game (mirror-gamenight-v5, then mirror-gamenight-v1), T8 resolve_due_servers (mirror-gamenight-v2)
  -- and T9 resolve_game_server (mirror-gamenight-v3), on two scheduled games at least two days out
  select x.* into v_g from public.games x
   where x.season_id = v_s2 and x.status = 'scheduled' and not coalesce(x.voided, false) and x.scheduled_at > now() + interval '2 days'
   order by x.scheduled_at, x.id limit 1;
  select x.* into v_g2 from public.games x
   where x.season_id = v_s2 and x.status = 'scheduled' and not coalesce(x.voided, false) and x.scheduled_at > now() + interval '2 days'
     and x.id <> v_g.id
   order by x.scheduled_at desc, x.id limit 1;
  if v_g.id is null or v_g2.id is null or not public.market_on(v_s2) then
    v_out := v_out || 'T7 to T9 skipped (the running season has no two scheduled games two days out, or is not a market season). ';
  else
    /* T7a: a server settled for the old night is cleared by a move to a night that has not locked */
    perform set_config('request.jwt.claims', '', true);
    update public.games set server = public.default_server() where id = v_g.id;
    perform set_config('request.jwt.claims', json_build_object('sub', v_comm, 'role', 'authenticated')::text, true);
    perform public.ops_reschedule_game(v_g.id, v_g.scheduled_at + interval '1 minute');
    select x.* into v_now from public.games x where x.id = v_g.id;
    if v_now.server is not null or v_now.scheduled_at is distinct from v_g.scheduled_at + interval '1 minute' then
      raise exception 'T7a: the moved game reads server % at %', v_now.server, v_now.scheduled_at;
    end if;
    /* T7b: the second game is put on tonight 45 minutes out, so tonight has an open lock (unless it has locked
       already). Moving the first game to 10 minutes from now would put that lock 20 minutes in the past. */
    v_at := now() + interval '10 minutes';
    if ((now() + interval '45 minutes') at time zone 'America/New_York')::date <> (v_at at time zone 'America/New_York')::date then
      v_out := v_out || 'T7 a moved game loses its settled server (the refusal was not probed: midnight Eastern falls inside the next 45 minutes). ';
    else
      perform set_config('request.jwt.claims', '', true);
      update public.games set scheduled_at = now() + interval '45 minutes' where id = v_g2.id;
      if public.night_lock_at(v_g2.id) > now() then
        perform set_config('request.jwt.claims', json_build_object('sub', v_comm, 'role', 'authenticated')::text, true);
        begin perform public.ops_reschedule_game(v_g.id, v_at); v_got := 'not refused';
        exception when sqlstate '22023' then v_got := sqlerrm; end;
        if v_got is distinct from c_lock then raise exception 'T7b: a move that locks an open night in the past got: %', v_got; end if;
        v_out := v_out || 'T7 a moved game loses its settled server, and a move that would lock an open night in the past is refused. ';
      else
        v_out := v_out || 'T7 a moved game loses its settled server (the refusal was not probed: tonight has already locked). ';
      end if;
    end if;

    /* T8 and T9: the first game's Home club files a second choice only, while the game is still days out. Then both
       games go on tonight, 20 and 50 minutes out: the night locked 10 minutes ago, and the later game's own thirty
       minutes have not come. The settle job must settle it now (T8), on the Home club's lone choice (T9). */
    if ((now() + interval '50 minutes') at time zone 'America/New_York')::date <> ((now() + interval '20 minutes') at time zone 'America/New_York')::date then
      v_out := v_out || 'T8 and T9 skipped (midnight Eastern falls inside the next 50 minutes). ';
    else
      perform set_config('request.jwt.claims', '', true);
      select gv.veto, gv.preferred into v_veto, v_apref from public.game_vetoes gv
       where gv.game_id = v_g.id and gv.team_id = v_g.away_team_id;
      select u.s into v_srv from unnest(public.server_options()) with ordinality as u(s, ord)
       where u.s is distinct from v_veto and u.s is distinct from v_apref and u.s <> public.default_server()
       order by u.ord desc limit 1;
      v_ok := v_srv is not null;
      if v_ok then
        perform set_config('app.mgmt_approved', v_g.home_team_id::text, true);
        begin
          update public.game_vetoes set pref1 = null, pref2 = v_srv where game_id = v_g.id and team_id = v_g.home_team_id;
          if not found then
            insert into public.game_vetoes (game_id, team_id, pref1, pref2) values (v_g.id, v_g.home_team_id, null, v_srv);
          end if;
        exception when sqlstate '23514' then v_ok := false; end;
        perform set_config('app.mgmt_approved', '', true);
      end if;
      update public.games set scheduled_at = now() + interval '20 minutes', server = null where id = v_g2.id;
      update public.games set scheduled_at = now() + interval '50 minutes', server = null where id = v_g.id;
      v_n := public.resolve_due_servers();
      select x.* into v_now from public.games x where x.id = v_g.id;
      if v_now.server is null then
        raise exception 'T8: a game 50 minutes out, on a night that locked 10 minutes ago, was not settled (the job settled % games)', v_n;
      end if;
      v_out := v_out || 'T8 the settle job settles a game at its night''s lock, before its own thirty minutes. ';
      if not v_ok then
        v_out := v_out || 'T9 skipped (the picks table refused a second choice with no first, so the case cannot arise). ';
      elsif v_now.server is distinct from v_srv then
        raise exception 'T9: the Home club named only a second choice, %, and the game was settled on %', v_srv, v_now.server;
      else
        v_out := v_out || 'T9 a Home club''s lone second choice is honored. ';
      end if;
    end if;
  end if;

  -- T10 guard_season_format (mirror-roster-v3): a roster limit under the minimums is refused
  perform set_config('request.jwt.claims', '', true);
  begin update public.seasons set roster_max = 10 where id = v_s2; v_got := 'not refused';
  exception when sqlstate '23514' then v_got := sqlerrm; end;
  if v_got not like 'A % season carries an active roster of 11 to % players (Rule 2.1). A roster limit of 10 does not fit the format.' then
    raise exception 'T10: a roster limit of 10 got: %', v_got;
  end if;
  v_out := v_out || 'T10 a roster limit of 10 is refused. ';

  select count(*) into v_q1 from net.http_request_queue;
  raise exception 'REHEARSAL OK (rolled back): %Requests queued for Discord inside the rehearsal, rolled back with it: %.', v_out, v_q1 - v_q0;
end $probe$;
