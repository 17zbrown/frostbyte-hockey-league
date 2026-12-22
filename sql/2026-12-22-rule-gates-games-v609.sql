-- v6.09 (2026-12-22): rule gates for game night, the record and rosters, from the full audit of 2026-12-22.
--
-- The commissioner asked that the site's league operations mirror the rulebook and the rulebook mirror the site. The
-- two-way check found doors in the database that do less, or more, than the rule and the page beside them say. This
-- record closes the small ones. It changes no rule and reopens no ruling: each fix makes the database enforce what a
-- rule and a page already say, corrects a read, adds a missing audit row or corrects a refusal's text.
--
-- Finding by finding (the ids are the audit's, mirror-fix-db.json):
--
--   mirror-gamenight-2   declare_forfeit. Commissioner, 2026-09-28 (v3.52): "Do not allow a staffer to undo any
--                        forfeits, if there is a mistake entered by staff, a commissioner must be notified to step in to
--                        fix the problem." Rule 3.2: "Once a forfeit has been recorded, only a commissioner may reverse
--                        it or change its score." forfeit_game and stats_game_set_result hold that line. declare_forfeit
--                        did not: any staff member could write a new forfeit or a void over a ruling already on the
--                        game. It now refuses a game that carries a forfeit or a void unless a commissioner calls, with
--                        the sentence stats_game_set_result already uses.
--   mirror-record-3      stats_game_set_result. Rule 4.3: "No game is published on a tied score (Rule 4.1)." The Game
--                        desk refuses a level score and an overtime result decided by more than one goal, and the door
--                        took both from a direct call. It now refuses them too, for a game that is or becomes final and
--                        carries no forfeit and no void (a void is recorded 0-0, and a forfeit after a third
--                        disconnection keeps "the combined score standing at the third disconnection", which may be
--                        level). A game that does not exist is an error where it was a silent nothing. Each correction
--                        writes the result_corrected audit row that a commissioner's data fix had to write by hand, with
--                        the result before and after.
--                        stats_game_row_delete. Deleting a box-score line left no trace. The whole deleted line now goes
--                        into a box_score_line_deleted audit row (beside box_score_line_added and box_score_line_changed
--                        of v463), and a line that does not exist is an error.
--   mirror-record-5      withdraw_stat_credit and restore_stat_credit. Rule 6.3: "A withdrawal is recorded against the
--                        game and the EA account it concerns, survives any later re-import of that game, and may be
--                        reversed by the league office on the same record." The reversal deletes the withdrawal row, so
--                        nothing recorded that either step had happened. Both now write an audit row
--                        (stat_credit_withdrawn, stat_credit_restored), and the restore row keeps what the deleted
--                        withdrawal said.
--   mirror-roster-1      reinstate_roster_spot. Rule S2.4: "A commissioner may undo a removal". Rule S2.5: "A
--                        commissioner may undo a waiver while it remains open". The two doors on the site
--                        (office_undo_removal, office_undo_waiver) are a commissioner's and make the rules' checks
--                        before they reach this function. Called directly it let any staff member undo either with
--                        none of those checks. A row made by the league office's removal or by a waiver is now a
--                        commissioner's to put back. The two site doors run as the commissioner who pressed them, so
--                        they work as before.
--                        Review, 2026-12-22: the gate was first written for a commissioner alone on every row. That
--                        needed Rule 7.2 rewritten, which says in two paragraphs "the league office reinstates a roster
--                        spot or a sign-up at its discretion", and the same sentence waits on the commissioner in
--                        mirror-signup-v3. So rows made any other way (discipline, a departure) stay with the league
--                        office, as Rule 7.2 has it, and no rule sentence is needed. Whether a roster spot lost to
--                        discipline is a commissioner's alone to give back is a question for the commissioner.
--   mirror-roster-14     guard_roster_cap. Its refusal named training-camp and unsigned-contract salaries. Season 2 has
--                        no club camps (Rule S2.5) and every contract ends with its season (Rule 2.5). Text only.
--   mirror-gamenight-v1  ops_reschedule_game. Rule 3.2: "the deadline is the same for every game of the night." A night
--                        locks thirty minutes before its first puck drop (public.night_lock_at), and since v5.30 that
--                        lock is the lineup deadline. A game moved in front of a night's first game, to a time whose own
--                        thirty minutes have already gone, put the whole night's lock in the past while it was still
--                        open: within ten seconds public._market_lineup_forfeits would forfeit or void every game of the
--                        night without six on file, clubs outside the move included. That one move is now refused. A
--                        night that has already locked keeps its lock (v4.59) and is not touched.
--   mirror-gamenight-v5  ops_reschedule_game. Rule 4.2: "A club may change its picks without limit until that moment
--                        and not afterward." A moved game kept the server settled for its old night while the picks
--                        opened again until the new night's lock, and were then ignored. A settled server is now cleared
--                        when the new night has not locked, and the game is settled again at that lock from the picks
--                        then on file. Only the pulse trigger _live_mark_codes reads games.server, so nothing is posted.
--   mirror-gamenight-v2  resolve_due_servers. Rule 4.2: "the server for each game of the night is settled then." The
--                        database's own settle job waited for each game's own thirty minutes. It now reads the night's
--                        lock, the one resolve_game_server reads.
--   mirror-gamenight-v3  resolve_game_server. Rule 4.2 puts the Away club's preferred server first only "where the Home
--                        club named nothing". A Home club that filled only the second choice named a server and was read
--                        as naming nothing. A lone choice is now read as the first choice.
--   mirror-roster-v3     guard_season_format. Rulings of 2026-12-11 (Rule S2.4): "at least six (6) forwards, four (4)
--                        defensemen and one (1) goaltender". The floor of a season's roster limit still counted the
--                        earlier five, three and one, so the settings took nine or ten, which no club could fill to the
--                        minimums. The floor is eleven. The record stops first if any season holds a limit under eleven.
--
-- Not here, on purpose:
--   mirror-roster-5      (no contract enforcement in a market season) is row 163 of sql/2026-12-22-notice-copy-v604.sql.
--   mirror-gamenight-10  (ops_set_limit_week, ops_exempt_game_limits) has no caller on either site and nothing wrong today.
--                        Whether to close those doors is a choice for the day the classic doors retire.
--   mirror-record-v5     (a suspended player whose line is linked after the game) would record an automatic forfeit, a
--                        #games post and written warnings on a result published days earlier, from a cron sweep, from a
--                        member's own profile save and from the Game desk. That is a decision, not a small fix.
--   mirror-roster-v1     (waivers still open at the movement deadline) would end the claim a commissioner may still
--                        make for a club at the carried salary after the deadline. That is a decision too.
--   No function another live session owns is named in a patch row, and nothing in the dormant work of Rule 7.8.
--
-- How it is done: 12 text swaps in 11 functions, the way sql/2026-12-22-notice-copy-v604.sql does it. Each swap is made
-- by exact text in the live definition (pg_get_functiondef). The old text must be there exactly once and the new text
-- not at all, or the record stops and nothing is changed. CREATE OR REPLACE keeps every function's grants, owner,
-- SECURITY DEFINER and search_path, and the closing self-check compares all of them with a copy taken before the first
-- swap. No function is dropped or created, no grant changes, no table is altered and no table lock is taken. The two
-- temporary tables are dropped at commit. This record posts nothing.
--
-- Callers checked (src/s2, src/live, jobs, edge, netlify/functions, bot, shared and the other live functions):
--   declare_forfeit            src/live/part_live.js only. It shows the refusal as written.
--   stats_game_set_result      src/s2/js/pages/gamedesk.js and src/live/part_live.js. Both refuse a level score and an
--                              overtime margin other than one before they call, and both send p_final true.
--   stats_game_row_delete, withdraw_stat_credit, restore_stat_credit      no caller.
--   reinstate_roster_spot      public._office_put_back only (office_undo_removal, office_undo_waiver), as a commissioner.
--   ops_reschedule_game        src/s2/js/pages/control.js, src/live/part9_staffdesks.js, src/live/part_live.js. All
--                              three show the refusal as written.
--   resolve_due_servers        the cron job resolve-servers only.
--   resolve_game_server        the lobby, night_board, office_late_server_pick and resolve_due_servers.
--   guard_roster_cap, guard_season_format      triggers. No page, job or function reads either message.
--
-- Rulebook: Rule 3.3 gains two sentences in the same release (v6.09): the move this record refuses, and the server of
-- a moved game being settled again when the picks of its new night freeze. No other rule is edited: each other fix
-- makes the database hold what a rule already says.
-- Undo: a new record that swaps each new text back for its old text. The self-check proves every new text is in its
-- function exactly once, so each swap goes back the same way. Seven rows keep their old text inside the new one, so
-- that record leaves out the test that stops a second run, and its closing checks are these reversed.
--
-- Run it as ONE transaction (apply_migration does): the lock timeout and the two temporary tables last for that
-- transaction only. sql/2026-12-22-notice-copy-v604.sql (applied 2026-12-22 as v604_notice_copy while this was being
-- written) shares one function with it, declare_forfeit, on other lines. The anchors were proved offline against the
-- bodies as they stood before v604 and as they stand after it.
--
-- How it was made: written offline against the live bodies read on 2026-12-22, by a session with no production
-- access, and reviewed the same day by a second one. Every anchor was proved against those bodies by script (old text
-- found exactly once, new text absent, rows applied in this order). It was written under a placeholder name and took
-- its number, v6.09, when the main session shipped it. The main session added the closing pin (md5 of each patched
-- body) before the rehearsal, because the record reaches the database inline.
--
-- REHEARSED on production, 2026-12-22 3:25 PM ET (sql/2026-12-22-rule-gates-games-v609.rehearsal.sql: this record
-- byte for byte, then the probes T1 to T10, ending in an uncaught raise, so everything rolled back). The first run
-- was the first time Postgres parsed it, and it passed:
--   REHEARSAL OK (rolled back): T1 staff refused on a ruled game and not on an unruled one, a commissioner passes the
--   guard. T2 a level final and a wide overtime margin refused, an unknown game refused, a result written back with
--   its audit row (a void was not probed: no voided game holds a level score). T3 a deleted line is gone and whole in
--   its audit row, an unknown line refused. T4 a withdrawal and its reversal each leave an audit row, and the credit
--   is back. T5 staff refused on a removal or a waiver and not at the league office gate, a commissioner passes the
--   guard. T6 text only, not fired. T7 a moved game loses its settled server, and a move that would lock an open night
--   in the past is refused. T8 the settle job settles a game at its night's lock, before its own thirty minutes. T9 a
--   Home club's lone second choice is honored. T10 a roster limit of 10 is refused. Requests queued for Discord inside
--   the rehearsal, rolled back with it: 1.
--   The one request is the league moves notice of the game T7 moved (the transactions trigger
--   on_transaction_notify_discord, as before this record). admin_audit has no trigger, so the new audit rows post nothing.
-- APPLIED 2026-12-22 3:32 PM ET with apply_migration as v609_rule_gates_games (migration 20261222203223). The closing
-- pin passed, so each of the 11 bodies is the one proved offline. Read back: 11 functions carry "v6.09", EXECUTE is
-- as before (anon on none, authenticated on all but resolve_due_servers), no audit row was left by the rehearsal, and
-- the settle job (cron resolve-servers) ran five times without a failure in the minutes after.
-- tools/sql/grant-audit.sql after the apply: the two rows it returned before it (column-not-granted on
-- market_pool_requests.asked_available and asked_eligible, which the Staff Desk release clears) and no other.
-- Test: tools/rule-gates-games-v609.test.cjs.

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
