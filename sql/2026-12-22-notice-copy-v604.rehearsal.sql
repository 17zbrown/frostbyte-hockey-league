-- REHEARSAL for v6.04 (sql/2026-12-22-notice-copy-v604.sql) on the live database. Run this whole file as ONE
-- execute_sql call: one call is one transaction, and the closing uncaught raise rolls all of it back. There is no
-- transaction statement here and no handler anywhere, so nothing before the raise can commit. pg_net is transactional,
-- so the ops posts and bells the probes cause are never sent or written. No table lock is taken: the record replaces
-- function bodies only, and the probes write a few app_config and job_hosts rows that the rollback gives back.
-- Expected result: ERROR "REHEARSAL OK: T1 ... T8 ...". Any other error names the row or the probe that failed.
-- Written offline (no production access): this file has not been run when committed.
-- REHEARSED on production on 2026-12-22 (one execute_sql call, rolled back by its closing uncaught raise). Result:
--   REHEARSAL OK: T1 164 rows patched 74 functions. T2 grants and owner unchanged on all 74 (anon may execute 2,
--   authenticated 32, as before). T3 definer, settings and signatures unchanged (74 definers, 0 with no settings, as
--   before). T4 fifteen new strings read back from the live definitions. T5 _wd_alert queued one post that pings no one
--   (allowed_mentions parse [], flags 4). T6 enforce_unsigned_contracts returned 0 in the market season, heartbeat
--   stamped, no suspension, transaction, voided contract or bell written. T7 automation_watchdog ran to its heartbeat.
--   The EA poller heartbeat is 28 s old. It queued 0 ops posts, all pinging no one. Alerts it raised in this run: none.
--   T8 staff_briefing returned 0 and queued nothing for the backlog the old function had just hashed.
--   Bodies md5 b29f2c7501f4530adfdd9105b3a9db87.
--   That hash is the one computed offline beforehand from this record applied to the bodies read that morning (md5 over
--   the 74 per-function md5(prosrc) values, sorted and joined by commas), so production patched to exactly the bodies
--   that were reviewed. Before the run, all 778 public functions were compared with the morning's copy: no drift.
-- The run's closing raise also lists each function with the first six characters of its body hash (v_each), so a
-- mismatch would have named the function. That list is in the session's notes, not here.

-- BEFORE THE RECORD, for probe T8: the staff briefing as it stands today is run once. The hash it stores is then the one
-- its old sentence gives for the backlog as it is right now, or there is none when there is nothing to report. T8 runs
-- the patched function on the same backlog, and that run must count the stored hash as posted. A post this block
-- queues is rolled back with everything else.
do $pre$
begin
  perform public.staff_briefing();
end $pre$;

-- v6.04 (2026-12-22): notice copy. One pass over the words the database sends, from the full audit of 2026-12-22.
--
-- Commissioner, 2026-12-22: "Make any changes you need without asking unless it is a large scale change, addition, or
-- reduction." and "I am not a fan of automated messages with too many words or AI sounding dialouge. I dont like "-" or
-- ";" in my sentences as it make it feel like AI."
--
-- What this record does: 164 text swaps in 74 functions. Each swap is made by exact text in the live definition
-- (pg_get_functiondef) and must match exactly once, or the record stops and nothing is changed. CREATE OR REPLACE keeps
-- every function's grants, owner, SECURITY DEFINER and search_path, and the closing self-check compares all of them with
-- a copy taken before the first swap. No table is altered and no table lock is taken: replacing a function blocks no
-- caller (the rehearsal-lock trap of 2026-12-17). The two temporary tables are dropped at commit.
--
-- Each row carries one tag in its "why" column:
--   dash (78)       An em dash, an en dash, a spaced hyphen or an arrow used as punctuation becomes a comma, a colon or a
--                   period. Every #games score post now has a colon after its bold label and a plain hyphen in the
--                   score ("**Final**: Boston 3-2 Dallas"), the form forfeit_game and decide_forfeit_appeal already
--                   wrote. A lone dash that stood for "nothing" becomes "none" or "no players".
--   semicolon (42)  A semicolon inside a sentence becomes a period.
--   rule (16)       The text named something Season 2 does not have.
--                   clear_game_lineup: the "Lineup withdrawn" room notice cited a weekly limit and a puck drop deadline,
--                   and the refusal after the lock sent the club to an emergency call-up. The notice now says that a club
--                   without a full lineup of six at the night's lineup deadline, 30 minutes before the night's first
--                   game, forfeits the game (Rule 3.2). The refusal says a locked lineup cannot be withdrawn and a player
--                   in it can still be changed until 10 minutes after puck drop (Rule 5.3).
--                   notify_suspension, pull_suspended_from_lineups, mgmt_request_move, waive_player, guard_roster_waive
--                   and lift_suspension: no call-ups, send-downs, club camps or signings. A club may trade a suspended
--                   player and may not waive them (Rule 7.2). No club may request a suspended member from the training
--                   camp pool, claim them off waivers or bid on them (Rules 7.2 and S2.5).
--                   sweep_roster_departures, office_withdraw_registration and review_game_records: "roster" where a plain
--                   string said "squad" or named a club's training camp.
--   name (5)        staff_channel_test names #staff-notifications. send_discord_test says "the CGHL league office" (the
--                   brand rule). _watch_season_switch names #season. The approval bell of mgmt_request_move says
--                   "Team HQ, Front office".
--   trim (9)        Fewer words where a line read as filler: the on-the-clock bell, the series news, the staff welcome
--                   post, the sign-up withdrawn staff post and the departure notice. No rule number is cut.
--   mentions (10)   The nine ops alert payloads (_wd_alert, _watch_live_pulse, _watch_season_switch and the six posts of
--                   automation_watchdog) carry allowed_mentions with nothing to parse, so an error text can ping no one.
--                   notify_discord_signup takes <, > and @ out of the member's free-text EA ID before the sign-up post.
--   watchdog (2)    automation_watchdog section 1 also watches 'ea-poll-vm' at 10 minutes: the heartbeat the bot server's
--                   EA poller stamps on every cycle. The ea-poll-vm and ea-lookup alerts say that box scores and the
--                   site's EA club search wait until the bot server's EA service runs. The ea-poll alert still says
--                   "Check the Netlify function.": between game windows only the Netlify fallback stamps rl_ea-poll, so
--                   a stale one means that function stopped while the bot server is fine. Only the list entry, the
--                   alert text and the test that picks that text change.
--   contracts (1)   enforce_unsigned_contracts returns 0 in a market season, after its heartbeat. Rule 2.5: "Every
--                   contract expires when its season ends".
--   dedupe (1)      staff_briefing posts only when its sentence differs from the last one posted, which it remembers by
--                   an md5 hash (app_config staff_briefing_hash). Taking the arrow out of that sentence changes the hash,
--                   so the first run after this record would have posted an unchanged backlog a second time, with its
--                   ping when a case is past 48 hours. The function now also counts a stored hash of the old sentence
--                   as posted. No other function patched here decides whether to post by comparing text.
--
-- Not here, on purpose:
--   _post_lock_notices, _post_lineup_notice, set_game_lineup and award_eligible. The position rulings release owns their
--   text, so the swaps the audit wrote for them wait until that release has landed.
--   Anything in the dormant abandonment work (Rule 7.8).
--   grant_cap_exception, the notices that recite a full rule, and the champion story (trg_conclude_series: its title and
--   its two paragraphs, "It's over." and the en dash in its score included). Those are the commissioner's to decide.
--   The champion's award line and its #transactions row are not the story, and they do lose their en dash.
--   Dead Season 1 and full-format branches. They cannot reach a member in a market season.
--   Two refusals of reverse_trade and one of accept_trade that each appear twice in their function, so no single line
--   anchors them.
-- A notice already posted, or already in an inbox, is not edited and nothing is sent again. This record posts nothing.
--
-- Rulebook: no rule changes. The texts changed here now say what Rules 2.5, 3.2, 5.3, 7.2 and S2.5 already say.
-- Undo: run the patch block with old_text and new_text exchanged. The self-check proves every new text is in its
-- function exactly once, so each swap goes back the same way.
--
-- Run it as ONE transaction (apply_migration does): the lock timeout and the two temporary tables last for that
-- transaction only. Run statement by statement, the first insert fails and nothing is changed.
--
-- Status when committed: written offline against the live bodies read on 2026-12-22, by a session with no production
-- access. NOT rehearsed and NOT applied. Every anchor was proved against those bodies by script (found exactly once,
-- rows applied in this order). The main session runs sql/2026-12-22-notice-copy-v604.rehearsal.sql (this record byte
-- for byte, then the probes T1 to T8, ending in an uncaught raise) and records the result and the apply here.
-- Reviewed the same day by a second session, also with no production access. Three things changed in review: the
-- finding number in the comment of row 50, row 137 (the ea-poll alert keeps its Netlify line) and row 164 with its
-- self-check and probe T8 (the staff briefing). The anchors were proved again against the same bodies afterward.
-- Test: tools/notice-copy-v604.test.cjs.

set local lock_timeout = '2s';

-- 1) the swaps: (order, function, why, old text, new text). Rows of one function are applied in this order.
create temp table notice_copy_rows (ord int not null, fn text not null, why text not null, old_text text not null, new_text text not null) on commit drop;
insert into pg_temp.notice_copy_rows (ord, fn, why, old_text, new_text) values
  (1, 'public.clear_game_lineup(uuid,uuid)', 'rule', $o$'Those games go back to every player on it for the weekly limit (Rule 5.2), and a game left '$o$, $n$'A club without a full lineup of six at the night''s lineup deadline, 30 minutes before the night''s first game, '$n$),
  (2, 'public.clear_game_lineup(uuid,uuid)', 'rule', $o$'unfiled at puck drop exposes the club under Rule 3.2.'$o$, $n$'forfeits the game (Rule 3.2).'$n$),
  (3, 'public.clear_game_lineup(uuid,uuid)', 'rule', $o$A locked sheet is the lineup of record and cannot be withdrawn; swap a player with an emergency call-up instead (Rule 5.3).$o$, $n$A locked lineup cannot be withdrawn. A player in it can still be changed until 10 minutes after puck drop (Rule 5.3).$n$),
  (4, 'public.clear_game_lineup(uuid,uuid)', 'semicolon', $o$'That game is %; its lineup can no longer be changed.'$o$, $n$'That game is %. Its lineup can no longer be changed.'$n$),
  (5, 'public.notify_suspension()', 'rule', $o$ Your club may still move you between its roster and training camp or trade you, but may not waive you while it runs.$o$, $n$ Your club may still trade you. It may not waive you while the suspension runs (Rule 7.2).$n$),
  (6, 'public.notify_suspension()', 'semicolon', $o$or apply for any position; any application or nomination of yours that was still open has been removed (Rule 7.7).$o$, $n$or apply for any position. Any application or nomination of yours that was still open has been removed (Rule 7.7).$n$),
  (7, 'public.notify_suspension()', 'rule', $o$or appear in a league lobby, and no club may sign you (Rule 7.2).$o$, $n$or appear in a league lobby. No club may request you from the training camp pool, claim you off waivers or bid on you while it runs (Rules 7.2 and S2.5).$n$),
  (8, 'public.extend_suspension(uuid,integer,integer,text,text[])', 'semicolon', $o$or apply for any position; any application or nomination of yours that was still open has been removed (Rule 7.7).$o$, $n$or apply for any position. Any application or nomination of yours that was still open has been removed (Rule 7.7).$n$),
  (9, 'public.pull_suspended_from_lineups()', 'rule', $o$until their suspension is served. They may still be called up, sent down '||$o$, $n$until their suspension is served. They may still be traded. '||$n$),
  (10, 'public.pull_suspended_from_lineups()', 'rule', $o$'or traded, but your club may not waive them until it is served (Rule 7.2).'$o$, $n$'Your club may not waive them while the suspension runs (Rule 7.2).'$n$),
  (11, 'public.mgmt_request_move(text,text,jsonb,text)', 'rule', $o$The club may still move them between the active roster and training camp, or trade them.$o$, $n$The club may still trade them.$n$),
  (12, 'public.mgmt_request_move(text,text,jsonb,text)', 'dash', $o$'This move does not need the Owner''s approval — make it directly.'$o$, $n$'This move does not need the Owner''s approval. Make it directly.'$n$),
  (13, 'public.mgmt_request_move(text,text,jsonb,text)', 'dash', $o$'This club has no Owner to approve moves — the league office has been asked to seat one.'$o$, $n$'This club has no Owner to approve moves. The league office has been asked to seat one.'$n$),
  (14, 'public.mgmt_request_move(text,text,jsonb,text)', 'dash', $o$'Approval needed — '$o$, $n$'Approval needed: '$n$),
  (15, 'public.mgmt_request_move(text,text,jsonb,text)', 'name', $o$Approve or deny it from Team HQ → Management.$o$, $n$Approve or deny it in Team HQ, Front office.$n$),
  (16, 'public.mgmt_decide_move(uuid,boolean,text)', 'dash', $o$'Not approved — '$o$, $n$'Not approved: '$n$),
  (17, 'public.mgmt_decide_move(uuid,boolean,text)', 'dash', $o$'Approved — '$o$, $n$'Approved: '$n$),
  (18, 'public.mgmt_decide_move(uuid,boolean,text)', 'dash', $o$'Approved, but it could not be made — '$o$, $n$'Approved, but it could not be made: '$n$),
  (19, 'public.set_team_mgmt_policy(text,jsonb)', 'dash', $o$' updated what your seat can do — '$o$, $n$' updated what your seat can do. '$n$),
  (20, 'public.set_team_mgmt_policy(text,jsonb)', 'semicolon', $o$else 'hidden' end, '; ' order by ord)$o$, $n$else 'hidden' end, '. ' order by ord)$n$),
  (21, 'public.set_team_mgmt_policy(text,jsonb)', 'dash', $o$'Unknown access mode "%" for % — use full, approve or hidden.'$o$, $n$'Unknown access mode "%" for %. Use full, approve or hidden.'$n$),
  (22, 'public.review_game_records(uuid)', 'rule', $o$'**On no squad.** '$o$, $n$'**On no roster.** '$n$),
  (23, 'public.review_game_records(uuid)', 'rule', $o$' and was on neither its active roster nor its training camp when the game was played. '$o$, $n$' and was not on its roster when the game was played. '$n$),
  (24, 'public.review_game_records(uuid)', 'semicolon', $o$which Statistics can link from its desk; if it is not, '$o$, $n$which Statistics can link from its desk. If it is not, '$n$),
  (25, 'public.sweep_roster_departures(integer)', 'rule', $o$they come off your squad (Rule 1.1).'||$o$, $n$they come off your roster (Rule 1.1).'||$n$),
  (26, 'public.sweep_roster_departures(integer)', 'trim', $o$' The league cannot message them once they have left the server, so if you can reach them '||$o$, $n$' The league cannot message them once they have left the server. If you can reach them '||$n$),
  (27, 'public.sweep_roster_departures(integer)', 'trim', $o$'any other way, now is the time.'||$o$, $n$'another way, ask them to rejoin.'||$n$),
  (28, 'public.sweep_roster_departures(integer)', 'rule', $o$' has been removed from your squad'$o$, $n$' has been removed from your roster'$n$),
  (29, 'public.office_withdraw_registration(uuid,text)', 'rule', $o$and comes off your squad.'$o$, $n$and comes off your roster.'$n$),
  (30, 'public.staff_channel_test()', 'name', $o$'✅ **Test** — #league-staff notifications are connected. New staff, applications, cases, discipline, forfeits, and the daily backlog briefing will post here.'$o$, $n$'✅ **Test**: #staff-notifications is connected. New staff, applications, cases, discipline, forfeits and the daily briefing post here.'$n$),
  (31, 'public.send_discord_test(text)', 'name', $o$'✅ Test message from the Chel Gaming League Office — this channel is connected.'$o$, $n$'✅ Test message from the CGHL league office. This channel is connected.'$n$),
  (32, 'public.notify_discord_game_final()', 'dash', $o$'🏒 **Voided** — %s vs %s did not play$o$, $n$'🏒 **Voided**: %s vs %s did not play$n$),
  (33, 'public.notify_discord_game_final()', 'dash', $o$'🏒 **Final (forfeit)** — %s %s–%s %s _(%s forfeited)_'$o$, $n$'🏒 **Final (forfeit)**: %s %s-%s %s _(%s forfeited)_'$n$),
  (34, 'public.notify_discord_game_final()', 'dash', $o$'🏒 **Final** — %s %s–%s %s%s'$o$, $n$'🏒 **Final**: %s %s-%s %s%s'$n$),
  (35, 'public.notify_discord_game_final()', 'dash', $o$'🏒 **Corrected** — %s %s–%s %s%s _(was %s–%s)_'$o$, $n$'🏒 **Corrected**: %s %s-%s %s%s _(was %s-%s)_'$n$),
  (36, 'public.undo_forfeit(uuid)', 'dash', $o$'🏒 **Reversed** — the %s on %s vs %s no longer stands.$o$, $n$'🏒 **Reversed**: the %s on %s vs %s no longer stands.$n$),
  (37, 'public.undo_forfeit(uuid)', 'dash', $o$'**Forfeit reversed** - a game was returned to the schedule. -> https://chelgamingleague.com/#/schedule'$o$, $n$'**Forfeit reversed**: a game was returned to the schedule. https://chelgamingleague.com/#/schedule'$n$),
  (38, 'public.unforfeit_game(uuid)', 'dash', $o$'🏒 **Reversed** — the forfeit on %s vs %s no longer stands.$o$, $n$'🏒 **Reversed**: the forfeit on %s vs %s no longer stands.$n$),
  (39, 'public.check_suspended_appearances(uuid)', 'dash', $o$%s %s–%s %s. %s dressed a suspended player$o$, $n$%s %s-%s %s. %s dressed a suspended player$n$),
  (40, 'public.check_suspended_appearances(uuid)', 'semicolon', $o$(Rule 7.2); any other staff member files a suspension request.'$o$, $n$(Rule 7.2). Any other staff member files a suspension request.'$n$),
  (41, 'public.check_suspended_appearances(uuid)', 'semicolon', $o$'management warned; a committee manager or a commissioner decides$o$, $n$'management warned. A committee manager or a commissioner decides$n$),
  (42, 'public.forfeit_abandoned_game(uuid,uuid,text,integer,integer)', 'dash', $o$%s %s–%s %s stands. %s abandoned the game and is charged with the forfeit; every statistic earned in it counts.$o$, $n$%s %s-%s %s stands. %s abandoned the game and is charged with the forfeit. Every statistic earned in it counts.$n$),
  (43, 'public.forfeit_abandoned_game(uuid,uuid,text,integer,integer)', 'semicolon', $o$'A held game is ruled on the score its sittings add up to; pass it.'$o$, $n$'A held game is ruled on the score its sittings add up to. Pass it.'$n$),
  (44, 'public.forfeit_abandoned_game(uuid,uuid,text,integer,integer)', 'semicolon', $o$'The club ahead keeps the win under Rule 4.3; the forfeit is charged to the club behind.'$o$, $n$'The club ahead keeps the win under Rule 4.3. The forfeit is charged to the club behind.'$n$),
  (45, 'public.notify_discord_draft_pick()', 'dash', $o$**Pick %s of %s — Round %s**$o$, $n$**Pick %s of %s, Round %s**$n$),
  (46, 'public._draft_notify_on_clock(integer)', 'dash', $o$' — Round '||$o$, $n$', Round '||$n$),
  (47, 'public._draft_notify_on_clock(integer)', 'trim', $o$' seconds to make it count.'$o$, $n$' seconds to pick.'$n$),
  (48, 'public.notify_discord_signup()', 'dash', $o$**New signup — %s**$o$, $n$**New signup: %s**$n$),
  (49, 'public.notify_discord_signup()', 'dash', $o$coalesce(jersey_number::text,'—')$o$, $n$coalesce(jersey_number::text,'none')$n$),
  (50, 'public.notify_discord_signup()', 'mentions', $o$select coalesce(nullif(ea_id,''),'not provided'),$o$, $n$/* v6.04 (audit of 2026-12-22, discordsql-14): the EA ID is free text the member types, and notify_discord parses
     member and role mentions when its ping argument is on. <, > and @ are taken out before it is posted, so an
     EA ID typed as a mention pings no one. */
  select coalesce(nullif(translate(ea_id, '<>@', ''),''),'not provided'),$n$),
  (51, 'public.trg_conclude_series()', 'dash', $o$'Won the final ' || v_wwins || '–' || v_lwins$o$, $n$'Won the final ' || v_wwins || '-' || v_lwins$n$),
  (52, 'public.trg_conclude_series()', 'dash', $o$' win the championship, ' || v_wwins || '–' || v_lwins || ' in the final'$o$, $n$' win the championship, ' || v_wwins || '-' || v_lwins || ' in the final'$n$),
  (53, 'public.trg_conclude_series()', 'dash', $o$' series ends ' || v_wwins || '–' || v_lwins, 'CGHL Wire'$o$, $n$' series ends ' || v_wwins || '-' || v_lwins, 'CGHL Wire'$n$),
  (54, 'public.trg_conclude_series()', 'dash', $o$v_wwins || '–' || v_lwins || case when v_trimmed > 0$o$, $n$v_wwins || '-' || v_lwins || case when v_trimmed > 0$n$),
  (55, 'public.trg_conclude_series()', 'trim', $o$' came off the schedule automatically'$o$, $n$' came off the schedule'$n$),
  (56, 'public.trg_conclude_series()', 'trim', $o$'. The bracket on the standings page is updated, and the next round is drawn automatically once every series in this round is decided (Rule 8.3).'$o$, $n$'. The next round is drawn once every series in this round is decided (Rule 8.3).'$n$),
  (57, 'public.reverse_trade(uuid,text)', 'dash', $o$v_to||'</b> — '||replace($o$, $n$v_to||'</b>: '||replace($n$),
  (58, 'public.reverse_trade(uuid,text)', 'dash', $o$'Give a reason for the reversal — both clubs are told what it says.'$o$, $n$'Give a reason for the reversal. Both clubs are told what it says.'$n$),
  (59, 'public.start_next_season(uuid)', 'dash', $o$'Season rollover — '$o$, $n$'Season rollover: '$n$),
  (60, 'public.start_next_season(uuid)', 'dash', $o$'Season not found — create it in Seasons first.'$o$, $n$'Season not found. Create it in Seasons first.'$n$),
  (61, 'public.start_next_season(uuid)', 'dash', $o$'An earlier season is still open — complete it before starting Season %.'$o$, $n$'An earlier season is still open. Complete it before starting Season %.'$n$),
  (62, 'public.accept_trade(uuid)', 'dash', $o$coalesce(v_off,'—')$o$, $n$coalesce(v_off,'no players')$n$),
  (63, 'public.accept_trade(uuid)', 'dash', $o$coalesce(v_req,'—')$o$, $n$coalesce(v_req,'no players')$n$),
  (64, 'public.accept_trade(uuid)', 'dash', $o$'Roster moves are locked — the trade deadline has passed.'$o$, $n$'Roster moves are locked. The trade deadline has passed.'$n$),
  (65, 'public.accept_trade(uuid)', 'dash', $o$'Rule 2.3 — draft picks are not traded in the basic season format.$o$, $n$'Rule 2.3: draft picks are not traded in the basic season format.$n$),
  (66, 'public.accept_trade(uuid)', 'dash', $o$'This offer is stale — a draft pick in it has been used$o$, $n$'This offer is stale: a draft pick in it has been used$n$),
  (67, 'public.accept_trade(uuid)', 'dash', $o$'Trade rejected — it would put a club over the $% salary cap.'$o$, $n$'Trade rejected: it would put a club over the $% salary cap.'$n$),
  (68, 'public.accept_trade(uuid)', 'dash', $o$'Trade rejected — it would put a club over the $% cap for Season %$o$, $n$'Trade rejected: it would put a club over the $% cap for Season %$n$),
  (69, 'public.notify_trade_proposed()', 'dash', $o$v_off := coalesce(v_off, '—')$o$, $n$v_off := coalesce(v_off, 'no players')$n$),
  (70, 'public.notify_trade_proposed()', 'dash', $o$v_req := coalesce(v_req, '—')$o$, $n$v_req := coalesce(v_req, 'no players')$n$),
  (71, 'public.notify_trade_status()', 'dash', $o$v_off := coalesce(v_off, '—')$o$, $n$v_off := coalesce(v_off, 'no players')$n$),
  (72, 'public.notify_trade_status()', 'dash', $o$v_req := coalesce(v_req, '—')$o$, $n$v_req := coalesce(v_req, 'no players')$n$),
  (73, 'public.declare_forfeit(uuid,uuid,boolean)', 'dash', $o$'Game voided - %s vs %s did not play$o$, $n$'Game voided: %s vs %s did not play$n$),
  (74, 'public.declare_forfeit(uuid,uuid,boolean)', 'dash', $o$'Forfeit - %s def. %s 1-0 ($o$, $n$'Forfeit: %s def. %s 1-0 ($n$),
  (75, 'public.declare_forfeit(uuid,uuid,boolean)', 'dash', $o$'**Forfeit ruling** - '||v_desc||' -> https://chelgamingleague.com/#/schedule'$o$, $n$'**Forfeit ruling.** '||v_desc||' https://chelgamingleague.com/#/schedule'$n$),
  (76, 'public.forfeit_game(uuid,uuid,text,boolean)', 'dash', $o$'That game is voided — a voided game has no result to rule.'$o$, $n$'That game is voided. A voided game has no result to rule.'$n$),
  (77, 'public.forfeit_game(uuid,uuid,text,boolean)', 'dash', $o$'Import and merge the played sessions first — this forfeit keeps the played result$o$, $n$'Import and merge the played sessions first. This forfeit keeps the played result$n$),
  (78, 'public.handle_new_user()', 'dash', $o$Tap here to open the invite and join the server — it only takes a few seconds.$o$, $n$Tap here to open the invite and join the server. It only takes a few seconds.$n$),
  (79, 'public.notify_role_change()', 'dash', $o$'You were added to the league staff — the Staff Desk is now in your hub.'$o$, $n$'You were added to the league staff. The Staff Desk is now in your hub.'$n$),
  (80, 'public.notify_role_change()', 'trim', $o$'They have just been appointed to the CGHL staff'$o$, $n$'They have joined the CGHL staff'$n$),
  (81, 'public.notify_role_change()', 'dash', $o$' — working on **'$o$, $n$', working on **'$n$),
  (82, 'public.notify_role_change()', 'trim', $o$'Their Staff Desk is live now: case queue, discipline tools, the task board, and the staff directory → https://chelgamingleague.com/#/hub/staffdesk'$o$, $n$'Their Staff Desk is open: https://chelgamingleague.com/#/hub/staffdesk'$n$),
  (83, 'public.notify_role_change()', 'trim', $o$'Say hello and get them oriented. 👋'$o$, $n$'Say hello. 👋'$n$),
  (84, 'public.notify_owner_app_status()', 'dash', $o$'Your owner application was approved — a commissioner will be in touch.'$o$, $n$'Your owner application was approved. A commissioner will be in touch.'$n$),
  (85, 'public.decide_owner_application(uuid,boolean,text)', 'dash', $o$'Your application to own a club was approved - you now own the '$o$, $n$'Your application to own a club was approved. You now own the '$n$),
  (86, 'public.apply_application_decision(text,uuid,boolean)', 'dash', $o$'Staff application — one thing to sort'$o$, $n$'Staff application: one thing to sort'$n$),
  (87, 'public.apply_application_decision(text,uuid,boolean)', 'dash', $o$the nomination is still open — vacate the seat, then approve it again from the application.$o$, $n$the nomination is still open. Vacate the seat, then approve it again from the application.$n$),
  (88, 'public.staff_vote_create(text,text,text[],text[],timestamp with time zone)', 'dash', $o$'" — '||v_scope$o$, $n$'": '||v_scope$n$),
  (89, 'public.staff_vote_create(text,text,text[],text[],timestamp with time zone)', 'dash', $o$'**New staff vote** — "'$o$, $n$'**New staff vote**: "'$n$),
  (90, 'public.staff_vote_create(text,text,text[],text[],timestamp with time zone)', 'dash', $o$'. Cast your ballot → https://chelgamingleague.com/#/hub/staffdesk'$o$, $n$'. Vote here: https://chelgamingleague.com/#/hub/staffdesk'$n$),
  (91, 'public.weekly_staff_report()', 'dash', $o$'**Week in review** - '$o$, $n$'**Week in review**: '$n$),
  (92, 'public.weekly_staff_report()', 'dash', $o$' decided. -> https://chelgamingleague.com/#/hub/staffdesk'$o$, $n$' decided. https://chelgamingleague.com/#/hub/staffdesk'$n$),
  (93, 'public.staff_briefing()', 'dash', $o$'. → https://chelgamingleague.com/#/hub/staffdesk'$o$, $n$'. https://chelgamingleague.com/#/hub/staffdesk'$n$),
  (94, 'public.notify_roster_remove()', 'semicolon', $o$(it stops from 10 PM to 8 AM ET); if none does, you join the training camp pool.$o$, $n$(it stops from 10 PM to 8 AM ET). If none does, you join the training camp pool.$n$),
  (95, 'public.notify_roster_add()', 'dash', $o$after the draft — a one-season contract at the league minimum (Rule 2.8).$o$, $n$after the draft, on a one-season contract at the league minimum (Rule 2.8).$n$),
  (96, 'public.notify_roster_add()', 'dash', $o$then ' — ' || public._money(v_ct.salary) ||$o$, $n$then ' at ' || public._money(v_ct.salary) ||$n$),
  (97, 'public._market_waiver_advance(uuid,timestamp with time zone)', 'semicolon', $o$cap room for the salary and the Season 2 minimums; your club may also pass. '$o$, $n$cap room for the salary and the Season 2 minimums. Your club may also pass. '$n$),
  (98, 'public._market_pool_sweep(uuid)', 'semicolon', $o$'. The code is for this game only; keep it to yourself.'$o$, $n$'. The code is for this game only. Keep it to yourself.'$n$),
  (99, 'public._market_pool_sweep(uuid)', 'semicolon', $o$page. The code is for this game only; keep it to yourself.$o$, $n$page. The code is for this game only. Keep it to yourself.$n$),
  (100, 'public.market_pool_answer(uuid,boolean)', 'semicolon', $o$'. Add them to that game''s lineup; the request covers that game only.'$o$, $n$'. Add them to that game''s lineup. The request covers that game only.'$n$),
  (101, 'public.notify_action_request()', 'semicolon', $o$'The commissioners can also read it; league staff never see it (Rule 2.3). Read it and reply here: '||$o$, $n$'The commissioners can also read it. League staff never see it (Rule 2.3). Read it and reply here: '||$n$),
  (102, 'public.notify_action_request()', 'semicolon', $o$'''s front office; the commissioners can also read it, and league staff never see it (Rule 2.3). '$o$, $n$'''s front office. The commissioners can also read it, and league staff never see it (Rule 2.3). '$n$),
  (103, 'public.availability_nudge_tick()', 'semicolon', $o$Each has been told on the site and by Discord DM; a late answer shows in Team HQ as soon as it is filed (Rule 5.1).$o$, $n$Each has been told on the site and by Discord DM. A late answer shows in Team HQ as soon as it is filed (Rule 5.1).$n$),
  (104, 'public.announce_lifecycle()', 'semicolon', $o$until the movement deadline; bids open at $750K.$o$, $n$until the movement deadline. Bids open at $750K.$n$),
  (105, 'public.announce_lifecycle()', 'semicolon', $o$with at least half of each game lineup from the club; pool players do not play in the playoffs.$o$, $n$with at least half of each game lineup from the club. Pool players do not play in the playoffs.$n$),
  (106, 'public.announce_lifecycle()', 'dash', $o$The public announcement was held back — consider extending the timeline in Seasons.$o$, $n$The public announcement was held back. Consider extending the timeline in Seasons.$n$),
  (107, 'public._set_team_seat(uuid,text,uuid,text)', 'semicolon', $o$They keep their roster spot and their position; their cap hit is now $'||$o$, $n$They keep their roster spot and their position. Their cap hit is now $'||$n$),
  (108, 'public._set_team_seat(uuid,text,uuid,text)', 'semicolon', $o$' You keep your roster spot with the club; only the seat has ended.'$o$, $n$' You keep your roster spot with the club. Only the seat has ended.'$n$),
  (109, 'public.remove_departed_signups(integer)', 'semicolon', $o$Rejoin the server and sign up again any time; a new sign-up follows the normal '||$o$, $n$Rejoin the server and sign up again any time. A new sign-up follows the normal '||$n$),
  (110, 'public.withdraw_registration(uuid)', 'trim', $o$|| '). The pool count just went down by one.', false);$o$, $n$|| ').', false);$n$),
  (111, 'public.withdraw_registration(uuid)', 'dash', $o$'Registration for % has ended — withdrawals now go through the league office.'$o$, $n$'Registration for % has ended. Withdrawals now go through the league office.'$n$),
  (112, 'public.withdraw_registration(uuid)', 'dash', $o$'You have already been placed — leaving now is a roster move, and roster moves go through the league office.'$o$, $n$'You have already been placed. Leaving now is a roster move, and roster moves go through the league office.'$n$),
  (113, 'public.withdraw_registration(uuid)', 'dash', $o$'You are on a club roster — leaving now is a roster move, and roster moves go through the league office.'$o$, $n$'You are on a club roster. Leaving now is a roster move, and roster moves go through the league office.'$n$),
  (114, 'public.lift_suspension(uuid)', 'semicolon', $o$You may sign up for a season again; a roster spot or sign-up you lost$o$, $n$You may sign up for a season again. A roster spot or sign-up you lost$n$),
  (115, 'public.lift_suspension(uuid)', 'semicolon', $o$You may sign up for a season again; a roster spot, seat, contract or sign-up you lost$o$, $n$You may sign up for a season again. A roster spot, seat, contract or sign-up you lost$n$),
  (116, 'public.lift_suspension(uuid)', 'semicolon', $o$Grant the appeal first; a commissioner may lift it at any time.$o$, $n$Grant the appeal first. A commissioner may lift it at any time.$n$),
  (117, 'public.lift_suspension(uuid)', 'rule', $o$' You may be signed by a club and scheduled again.'$o$, $n$' A club may request you, claim you off waivers or bid on you again.'$n$),
  (118, 'public.check_playoff_violations()', 'dash', $o$' games in this playoff series — the cap is '$o$, $n$' games in this playoff series. The cap is '$n$),
  (119, 'public.check_playoff_violations()', 'semicolon', $o$' games of this playoff series; a player may play '$o$, $n$' games of this playoff series. A player may play '$n$),
  (120, 'public.check_playoff_violations()', 'semicolon', $o$', their registered position group; the playoffs need '$o$, $n$', their registered position group. The playoffs need '$n$),
  (121, 'public._market_draw_shortfalls(uuid)', 'semicolon', $o$'. It retries every 10 seconds; place a player by hand if it cannot be made.'$o$, $n$'. It retries every 10 seconds. Place a player by hand if it cannot be made.'$n$),
  (122, 'public._market_draw_shortfalls(uuid)', 'semicolon', $o$'The movement deadline passed before a player was drawn; no draw is made after it (Rule S2.4).'$o$, $n$'The movement deadline passed before a player was drawn. No draw is made after it (Rule S2.4).'$n$),
  (123, 'public._owner_app_autoplace(uuid)', 'semicolon', $o$'Open their application and choose one; it is handed over straight away.'$o$, $n$'Open their application and choose one. It is handed over straight away.'$n$),
  (124, 'public._watch_edge_jobs()', 'semicolon', $o$' so far); the worker was most likely '$o$, $n$' so far). The worker was most likely '$n$),
  (125, 'public.automation_watchdog()', 'dash', $o$'** — '||coalesce(v_res.value::jsonb->>'lastError','(no detail)')$o$, $n$'**: '||coalesce(v_res.value::jsonb->>'lastError','(no detail)')$n$),
  (126, 'public.automation_watchdog()', 'dash', $o$'** — '||coalesce(v_fail.msg,'(no message)')$o$, $n$'**: '||coalesce(v_fail.msg,'(no message)')$n$),
  (127, 'public.automation_watchdog()', 'dash', $o$'** — last run '$o$, $n$'**: last run '$n$),
  (128, 'public.automation_watchdog()', 'dash', $o$'One or more DB->Discord posts came back '||coalesce(v_msg,'?')||' — a webhook was likely deleted or rotated.$o$, $n$'One or more database posts to Discord came back '||coalesce(v_msg,'?')||'. A webhook was likely deleted or rotated.$n$),
  (129, 'public.automation_watchdog()', 'dash', $o$'⚠️ A DB→Discord webhook is failing (HTTP '$o$, $n$'⚠️ A database webhook to Discord is failing (HTTP '$n$),
  (130, 'public.automation_watchdog()', 'mentions', $o$body:=jsonb_build_object('content', v_msg)); end if;$o$, $n$/* v6.04 (audit of 2026-12-22, discordsql-15): the six ops posts of this function may ping no one. Each carries a job
             name, an error text or a job's last error, and without allowed_mentions Discord parses every mention in it. */
          body:=jsonb_build_object('content', v_msg, 'allowed_mentions', jsonb_build_object('parse', jsonb_build_array()))); end if;$n$),
  (131, 'public.automation_watchdog()', 'mentions', $o$
            body:=jsonb_build_object('content', left(v_msg, 1800))); end if;$o$, $n$
            body:=jsonb_build_object('content', left(v_msg, 1800), 'allowed_mentions', jsonb_build_object('parse', jsonb_build_array()))); end if;$n$),
  (132, 'public.automation_watchdog()', 'mentions', $o$
        body:=jsonb_build_object('content', left(v_msg, 1800))); end if;$o$, $n$
        body:=jsonb_build_object('content', left(v_msg, 1800), 'allowed_mentions', jsonb_build_object('parse', jsonb_build_array()))); end if;$n$),
  (133, 'public.automation_watchdog()', 'mentions', $o$'never run'), 'automations', null);
        if v_hook is not null then perform public.discord_http_post(url:=v_hook, headers:='{"Content-Type":"application/json"}'::jsonb,
          body:=jsonb_build_object('content', left(v_msg,1800))); end if;$o$, $n$'never run'), 'automations', null);
        if v_hook is not null then perform public.discord_http_post(url:=v_hook, headers:='{"Content-Type":"application/json"}'::jsonb,
          body:=jsonb_build_object('content', left(v_msg,1800), 'allowed_mentions', jsonb_build_object('parse', jsonb_build_array()))); end if;$n$),
  (134, 'public.automation_watchdog()', 'mentions', $o$nothing else does its work.', 'automations', null);
        if v_hook is not null then perform public.discord_http_post(url:=v_hook, headers:='{"Content-Type":"application/json"}'::jsonb,
          body:=jsonb_build_object('content', left(v_msg,1800))); end if;$o$, $n$nothing else does its work.', 'automations', null);
        if v_hook is not null then perform public.discord_http_post(url:=v_hook, headers:='{"Content-Type":"application/json"}'::jsonb,
          body:=jsonb_build_object('content', left(v_msg,1800), 'allowed_mentions', jsonb_build_object('parse', jsonb_build_array()))); end if;$n$),
  (135, 'public.automation_watchdog()', 'mentions', $o$). Re-create the webhook and update app_config.')); end if;$o$, $n$). Re-create the webhook and update app_config.', 'allowed_mentions', jsonb_build_object('parse', jsonb_build_array()))); end if;$n$),
  (136, 'public.automation_watchdog()', 'watchdog', $o$('ea-poll', interval '30 minutes'),$o$, $n$('ea-poll', interval '30 minutes'),
      /* v6.04 (audit of 2026-12-22, automations-1): the bot server's EA poller stamps rl_ea-poll-vm on every 60-second
         cycle. rl_ea-poll could not show a stopped poller: the Netlify function stamps it every 5 minutes, before it
         checks whether the poller is alive. */
      ('ea-poll-vm', interval '10 minutes'),$n$),
  (137, 'public.automation_watchdog()', 'watchdog', $o$when v_hb.fn = 'ea-lookup'
                      then 'Check the Oracle VM: ssh in and run systemctl status chel-ea-poll. The site''s EA club search is down until it runs.'$o$, $n$when v_hb.fn in ('ea-poll-vm', 'ea-lookup')   /* v6.04: the bot server's EA service (chel-ea-poll) stamps both. Not ea-poll: between game windows only the Netlify fallback stamps rl_ea-poll, so its alert keeps the Netlify line */
                      then 'Check the Oracle VM: ssh in and run systemctl status chel-ea-poll. Box scores and the site''s EA club search wait until the bot server''s EA service runs.'$n$),
  (138, 'public.distribute_unproven_rookies(boolean)', 'dash', $o$' registered player(s) could not be placed — every club with room$o$, $n$' registered player(s) could not be placed: every club with room$n$),
  (139, 'public.forum_post_create(uuid,text)', 'dash', $o$'This thread is locked — no new replies.'$o$, $n$'This thread is locked. No new replies.'$n$),
  (140, 'public.forum_post_create(uuid,text)', 'dash', $o$'That reply is too long — 8000 characters max.'$o$, $n$'That reply is too long: 8000 characters max.'$n$),
  (141, 'public.admin_remove_from_roster(uuid,uuid)', 'dash', $o$'That season is complete — its rosters are locked.'$o$, $n$'That season is complete. Its rosters are locked.'$n$),
  (142, 'public.admin_remove_from_roster(uuid,uuid)', 'semicolon', $o$then '; they are now in the training camp pool (Rule S2.5)'$o$, $n$then '. They are now in the training camp pool (Rule S2.5)'$n$),
  (143, 'public.offer_extension(uuid,bigint,integer,text)', 'dash', $o$'Extensions are not part of the basic season format — every contract runs one season$o$, $n$'Extensions are not part of the basic season format. Every contract runs one season$n$),
  (144, 'public.respond_offer(uuid,text,bigint,integer)', 'dash', $o$'Extensions are not part of the basic season format — every contract runs one season$o$, $n$'Extensions are not part of the basic season format. Every contract runs one season$n$),
  (145, 'public.request_extension(bigint,integer,text)', 'dash', $o$'Re-signing is not part of the basic season format — every contract runs one season$o$, $n$'Re-signing is not part of the basic season format. Every contract runs one season$n$),
  (146, 'public.assign_case(uuid,uuid)', 'semicolon', $o$front office (Rule 2.3); the league office does not take it up.$o$, $n$front office (Rule 2.3). The league office does not take it up.$n$),
  (147, 'public.decide_forfeit_appeal(uuid,boolean,text)', 'semicolon', $o$'Give the reason for the decision; the club sees it.'$o$, $n$'Give the reason for the decision. The club sees it.'$n$),
  (148, 'public.edit_suspension(uuid,integer,timestamp with time zone,integer,text)', 'semicolon', $o$'Only a suspension in force can be changed; a lifted or served one, or a formal warning, cannot.'$o$, $n$'Only a suspension in force can be changed. A lifted or served one, or a formal warning, cannot.'$n$),
  (149, 'public.strip_roles_on_departure()', 'semicolon', $o$is never removed automatically; decide it under Users & roles.$o$, $n$is never removed automatically. Decide it under Users & roles.$n$),
  (150, 'public.trg_autoassign_new_reg()', 'semicolon', $o$The late-comer sweep will draw again; place them from Draft & placement if it cannot.$o$, $n$The late-comer sweep will draw again. Place them from Draft & placement if it cannot.$n$),
  (151, 'public._draw_playoff_round(uuid,integer,text,boolean)', 'semicolon', $o$so round %s cannot be drawn under it; clear the later round first$o$, $n$so round %s cannot be drawn under it. Clear the later round first$n$),
  (152, 'public._draw_playoff_round(uuid,integer,text,boolean)', 'semicolon', $o$a one-game play-in scheduled by the league office; rule on home ice before game 1.$o$, $n$a one-game play-in scheduled by the league office. Rule on home ice before game 1.$n$),
  (153, 'public.request_suspension(uuid,text,integer,timestamp with time zone,integer,text,text[],text,uuid)', 'semicolon', $o$three games (3, 6, 9 and so on; Rule 7.2).$o$, $n$three games: 3, 6, 9 and so on (Rule 7.2).$n$),
  (154, 'public.flag_club_forfeits()', 'semicolon', $o$Ten forfeits flag a club for review (Rule 3.2); at sixteen its management may be removed.$o$, $n$Ten forfeits flag a club for review (Rule 3.2). At sixteen its management may be removed.$n$),
  (155, 'public.waive_player(uuid,boolean)', 'rule', $o$The club may still move them between the active roster and training camp, or trade them.$o$, $n$The club may still trade them.$n$),
  (156, 'public.guard_roster_waive()', 'rule', $o$The club may still move them between the active roster and training camp, or trade them.$o$, $n$The club may still trade them.$n$),
  (157, 'public._watch_season_switch()', 'name', $o$sign-ups post has not gone out to #signups'$o$, $n$sign-ups post has not gone out to #season'$n$),
  (158, 'public._watch_season_switch()', 'name', $o$'. Check the Seasons page and #signups.'$o$, $n$'. Check the Seasons page and #season.'$n$),
  (159, 'public._watch_season_switch()', 'mentions', $o$body := jsonb_build_object('content', left('⚠️ Movement deadline: ' || v_why || '.', 1800)));$o$, $n$/* v6.04 (audit of 2026-12-22, discordsql-15): an ops alert may ping no one */
          body := jsonb_build_object('content', left('⚠️ Movement deadline: ' || v_why || '.', 1800), 'allowed_mentions', jsonb_build_object('parse', jsonb_build_array())));$n$),
  (160, 'public.reset_mgmt_on_owner_change()', 'semicolon', $o$' withdrawn; make '$o$, $n$' withdrawn. Make '$n$),
  (161, 'public._wd_alert(text,text,text)', 'mentions', $o$body := jsonb_build_object('content', left('⚠️ ' || p_title || ': ' || p_text, 1800)));$o$, $n$/* v6.04 (audit of 2026-12-22, discordsql-15): an ops alert carries a job name, an error text or a job's last error.
         Without allowed_mentions Discord parses every mention in that text, so the post says it may ping no one. */
      body := jsonb_build_object('content', left('⚠️ ' || p_title || ': ' || p_text, 1800), 'allowed_mentions', jsonb_build_object('parse', jsonb_build_array())));$n$),
  (162, 'public._watch_live_pulse()', 'mentions', $o$body := jsonb_build_object('content', left('⚠️ Live updates: ' || v_why || '.', 1800)));$o$, $n$/* v6.04 (audit of 2026-12-22, discordsql-15): an ops alert may ping no one */
      body := jsonb_build_object('content', left('⚠️ Live updates: ' || v_why || '.', 1800), 'allowed_mentions', jsonb_build_object('parse', jsonb_build_array())));$n$),
  (163, 'public.enforce_unsigned_contracts()', 'contracts', $o$if s.id is null then return 0; end if;$o$, $n$if s.id is null then return 0; end if;
  /* v6.04 (audit of 2026-12-22, automations-18): a market season has nothing to enforce. Rule 2.5: "Every contract
     expires when its season ends", and of a player who does not register, "nothing is owed to them and nothing is
     charged against any club's cap." The steps below are the Season 1 mechanic: a hold counted against the club's cap,
     or a voided contract with a suspension. The heartbeat above is still stamped. */
  if public.market_on(s.id) then return 0; end if;$n$),
  (164, 'public.staff_briefing()', 'dedupe', $o$if v_last = v_hash then return 0; end if;$o$, $n$/* v6.04 (audit of 2026-12-22, review): the briefing posts only when its sentence differs from the last one posted,
     and it remembers that one by its hash. The hash stored before this version was taken over the old sentence, which
     had an arrow before the link. A stored hash of the old sentence also counts as posted, so the same backlog is not
     posted a second time because its punctuation changed. chr(8594) is that arrow. */
  if v_last = v_hash or v_last = md5(replace(msg, '. https://', '. ' || chr(8594) || ' https://')) then return 0; end if;$n$);

-- 2) every patched function as it stands before the first swap, for the self-check
create temp table notice_copy_before on commit drop as
select p.oid as fn_oid, p.prosecdef, p.proconfig, p.proacl::text as acl, p.proowner, p.provolatile,
       pg_get_function_arguments(p.oid) as args, pg_get_function_result(p.oid) as result, md5(p.prosrc) as src_md5
  from pg_proc p
 where p.oid in (select distinct (r.fn::regprocedure)::oid from pg_temp.notice_copy_rows r);

-- 3) the patch: each old text must be in its function's live definition exactly once
do $patch$
declare r record; v_def text; n int; v_rows int; v_fns int;
begin
  select count(*), count(distinct fn) into v_rows, v_fns from pg_temp.notice_copy_rows;
  if v_rows <> 164 or v_fns <> 74 or (select count(distinct ord) from pg_temp.notice_copy_rows) <> 164 then
    raise exception 'v6.04: % rows in % functions, expected 164 rows in 74', v_rows, v_fns;
  end if;
  if exists (select 1 from pg_temp.notice_copy_rows where old_text = '' or new_text = '' or old_text = new_text) then
    raise exception 'v6.04: a row has an empty text, or changes nothing';
  end if;
  if (select count(*) from pg_temp.notice_copy_before) <> 74 then
    raise exception 'v6.04: % functions were read before the patch, expected 74', (select count(*) from pg_temp.notice_copy_before);
  end if;
  for r in select * from pg_temp.notice_copy_rows order by ord loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    n := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);
    if n <> 1 then
      raise exception 'v6.04: row % (%): the old text is in the live definition % times, not once: %', r.ord, r.fn, n, left(r.old_text, 90);
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end $patch$;

-- 4) self-checks
do $chk$
declare r record; v_def text; n int;
begin
  -- every row landed: its new text is in the function exactly once, and its old text is gone (two rows keep their old
  -- text inside the new one on purpose: the watchdog's list entry and the early return of contract enforcement)
  for r in select * from pg_temp.notice_copy_rows order by ord loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    n := (length(v_def) - length(replace(v_def, r.new_text, ''))) / length(r.new_text);
    if n <> 1 then
      raise exception 'v6.04 check: row % (%): the new text is in the function % times, not once', r.ord, r.fn, n;
    end if;
    if position(r.old_text in r.new_text) = 0 and position(r.old_text in v_def) > 0 then
      raise exception 'v6.04 check: row % (%): the old text is still in the function', r.ord, r.fn;
    end if;
  end loop;
  -- no new text carries a dash or an arrow, and none names what this record removes
  select t.ord, t.fn into r from pg_temp.notice_copy_rows t
   where position('—' in t.new_text) > 0 or position('–' in t.new_text) > 0 or position('→' in t.new_text) > 0
      or position('-> ' in t.new_text) > 0 or position(' - ' in t.new_text) > 0
      or position('weekly limit' in t.new_text) > 0 or position('emergency call-up' in t.new_text) > 0
      or position('Chel Gaming League' in t.new_text) > 0 or position('#league-staff' in t.new_text) > 0
      or position('#signups' in t.new_text) > 0 or position('squad' in t.new_text) > 0
      or position('called up' in t.new_text) > 0 or position('sent down' in t.new_text) > 0
   order by t.ord limit 1;
  if found then raise exception 'v6.04 check: row % (%) writes a banned fragment', r.ord, r.fn; end if;
  -- and these are gone from the whole function, comments included
  for r in select * from (values
    ('public.clear_game_lineup(uuid,uuid)', 'weekly limit'),
    ('public.clear_game_lineup(uuid,uuid)', 'emergency call-up'),
    ('public.clear_game_lineup(uuid,uuid)', 'unfiled at puck drop'),
    ('public.clear_game_lineup(uuid,uuid)', 'A locked sheet'),
    ('public.notify_suspension()', 'between its roster and training camp'),
    ('public.notify_suspension()', 'no club may sign you'),
    ('public.pull_suspended_from_lineups()', 'called up'),
    ('public.pull_suspended_from_lineups()', 'sent down'),
    ('public.mgmt_request_move(text,text,jsonb,text)', 'Team HQ → Management'),
    ('public.mgmt_request_move(text,text,jsonb,text)', 'active roster and training camp'),
    ('public.waive_player(uuid,boolean)', 'active roster and training camp'),
    ('public.guard_roster_waive()', 'active roster and training camp'),
    ('public.lift_suspension(uuid)', 'You may be signed by a club'),
    ('public.send_discord_test(text)', 'Chel Gaming League'),
    ('public.staff_channel_test()', '#league-staff'),
    ('public._watch_season_switch()', '#signups'),
    ('public.reset_mgmt_on_owner_change()', 'withdrawn; make'),
    ('public.review_game_records(uuid)', '**On no squad.**'),
    ('public.review_game_records(uuid)', 'neither its active roster nor its training camp'),
    ('public.sweep_roster_departures(integer)', 'your squad'),
    ('public.sweep_roster_departures(integer)', 'now is the time'),
    ('public.office_withdraw_registration(uuid,text)', 'your squad'),
    ('public.notify_discord_game_final()', '** — '),
    ('public.notify_discord_game_final()', '%s–%s'),
    ('public.forfeit_abandoned_game(uuid,uuid,text,integer,integer)', '%s–%s'),
    ('public.automation_watchdog()', 'DB→Discord'),
    ('public.automation_watchdog()', 'DB->Discord')
    ) t(fn, frag) loop
    if position(r.frag in pg_get_functiondef(r.fn::regprocedure)) > 0 then
      raise exception 'v6.04 check: % still holds "%"', r.fn, r.frag;
    end if;
  end loop;
  -- these 59 functions are left with no dash and no arrow anywhere, comments included. The others keep one only in a
  -- comment that records history, in a duplicated refusal or in a dead Season 1 branch (the header says which are left).
  for r in select t.fn, d.ch from (values
    ('public.clear_game_lineup(uuid,uuid)'),
    ('public.notify_suspension()'),
    ('public.extend_suspension(uuid,integer,integer,text,text[])'),
    ('public.pull_suspended_from_lineups()'),
    ('public.mgmt_request_move(text,text,jsonb,text)'),
    ('public.mgmt_decide_move(uuid,boolean,text)'),
    ('public.set_team_mgmt_policy(text,jsonb)'),
    ('public.review_game_records(uuid)'),
    ('public.sweep_roster_departures(integer)'),
    ('public.office_withdraw_registration(uuid,text)'),
    ('public.staff_channel_test()'),
    ('public.send_discord_test(text)'),
    ('public.undo_forfeit(uuid)'),
    ('public.unforfeit_game(uuid)'),
    ('public.check_suspended_appearances(uuid)'),
    ('public.forfeit_abandoned_game(uuid,uuid,text,integer,integer)'),
    ('public.notify_discord_draft_pick()'),
    ('public._draft_notify_on_clock(integer)'),
    ('public.notify_discord_signup()'),
    ('public.notify_trade_proposed()'),
    ('public.notify_trade_status()'),
    ('public.declare_forfeit(uuid,uuid,boolean)'),
    ('public.forfeit_game(uuid,uuid,text,boolean)'),
    ('public.handle_new_user()'),
    ('public.notify_role_change()'),
    ('public.notify_owner_app_status()'),
    ('public.decide_owner_application(uuid,boolean,text)'),
    ('public.apply_application_decision(text,uuid,boolean)'),
    ('public.weekly_staff_report()'),
    ('public.staff_briefing()'),
    ('public.notify_roster_remove()'),
    ('public._market_waiver_advance(uuid,timestamp with time zone)'),
    ('public._market_pool_sweep(uuid)'),
    ('public.market_pool_answer(uuid,boolean)'),
    ('public.notify_action_request()'),
    ('public.availability_nudge_tick()'),
    ('public._set_team_seat(uuid,text,uuid,text)'),
    ('public.remove_departed_signups(integer)'),
    ('public.withdraw_registration(uuid)'),
    ('public.lift_suspension(uuid)'),
    ('public._market_draw_shortfalls(uuid)'),
    ('public._owner_app_autoplace(uuid)'),
    ('public._watch_edge_jobs()'),
    ('public.automation_watchdog()'),
    ('public.forum_post_create(uuid,text)'),
    ('public.admin_remove_from_roster(uuid,uuid)'),
    ('public.assign_case(uuid,uuid)'),
    ('public.decide_forfeit_appeal(uuid,boolean,text)'),
    ('public.edit_suspension(uuid,integer,timestamp with time zone,integer,text)'),
    ('public.strip_roles_on_departure()'),
    ('public.trg_autoassign_new_reg()'),
    ('public._draw_playoff_round(uuid,integer,text,boolean)'),
    ('public.request_suspension(uuid,text,integer,timestamp with time zone,integer,text,text[],text,uuid)'),
    ('public.flag_club_forfeits()'),
    ('public.waive_player(uuid,boolean)'),
    ('public._watch_season_switch()'),
    ('public.reset_mgmt_on_owner_change()'),
    ('public._wd_alert(text,text,text)'),
    ('public._watch_live_pulse()')
    ) t(fn) cross join (values ('—'), ('–'), ('→')) d(ch) loop
    if position(r.ch in pg_get_functiondef(r.fn::regprocedure)) > 0 then
      raise exception 'v6.04 check: % still holds a "%"', r.fn, r.ch;
    end if;
  end loop;
  -- every ops post names what it may ping: nothing
  for r in select * from (values ('public._wd_alert(text,text,text)', 1), ('public._watch_live_pulse()', 1),
                                 ('public._watch_season_switch()', 1), ('public.automation_watchdog()', 6)) t(fn, want) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, 'public.discord_http_post(', ''))) / length('public.discord_http_post(') <> r.want
       or (length(v_def) - length(replace(v_def, $am$'allowed_mentions', jsonb_build_object('parse', jsonb_build_array())$am$, ''))) / length($am$'allowed_mentions', jsonb_build_object('parse', jsonb_build_array())$am$) <> r.want then
      raise exception 'v6.04 check: % does not carry allowed_mentions on each of its % ops posts', r.fn, r.want;
    end if;
  end loop;
  -- the sign-up post strips the EA ID
  v_def := pg_get_functiondef('public.notify_discord_signup()'::regprocedure);
  if position('nullif(translate(ea_id, ''<>@'', ''''),'''')' in v_def) = 0 or position('nullif(ea_id,'''')' in v_def) > 0 then
    raise exception 'v6.04 check: notify_discord_signup does not strip the EA ID';
  end if;
  -- the watchdog watches the poller's own heartbeat and sends its reader to the bot server
  v_def := pg_get_functiondef('public.automation_watchdog()'::regprocedure);
  if position('(''ea-poll-vm'', interval ''10 minutes''),' in v_def) = 0
     or position('when v_hb.fn in (''ea-poll-vm'', ''ea-lookup'')' in v_def) = 0
     or position('Box scores and the site''''s EA club search wait until the bot server''''s EA service runs.' in v_def) = 0
     or position('EA club search is down until it runs' in v_def) > 0 then
    raise exception 'v6.04 check: automation_watchdog does not watch ea-poll-vm with the new alert text';
  end if;
  -- the staff briefing counts a stored hash of its old sentence as posted. The sentence the patched function rebuilds
  -- for that hash must be the old one to the byte, for any backlog, or an unchanged briefing would post again
  select btrim(t.old_text, '''') as was, btrim(t.new_text, '''') as now_is into r from pg_temp.notice_copy_rows t
   where t.fn = 'public.staff_briefing()' and t.why = 'dash';
  if not found or r.was = r.now_is
     or replace('**Staff briefing**: 2 open cases (oldest 5h)' || r.now_is, '. https://', '. ' || chr(8594) || ' https://')
        <> '**Staff briefing**: 2 open cases (oldest 5h)' || r.was
     or position('v_last = md5(replace(msg, ''. https://'', ''. '' || chr(8594) || '' https://''))'
                 in pg_get_functiondef('public.staff_briefing()'::regprocedure)) = 0 then
    raise exception 'v6.04 check: staff_briefing would post an unchanged backlog again';
  end if;
  -- contract enforcement stops before its loop in a market season, after its heartbeat
  v_def := pg_get_functiondef('public.enforce_unsigned_contracts()'::regprocedure);
  if position('if public.market_on(s.id) then return 0; end if;' in v_def) = 0
     or position('if public.market_on(s.id) then return 0; end if;' in v_def) > position('for c in' in v_def)
     or position('if public.market_on(s.id) then return 0; end if;' in v_def) < position('rl_contract-enforcement' in v_def) then
    raise exception 'v6.04 check: enforce_unsigned_contracts does not return before its loop in a market season';
  end if;
  -- nothing but the bodies changed: definer, search_path, grants, owner, volatility, arguments and result are as before,
  -- and every one of the 74 bodies did change
  select count(*) into n from pg_temp.notice_copy_before b join pg_proc p on p.oid = b.fn_oid
   where p.prosecdef = b.prosecdef and p.proconfig is not distinct from b.proconfig and p.proacl::text is not distinct from b.acl
     and p.proowner = b.proowner and p.provolatile = b.provolatile
     and pg_get_function_arguments(p.oid) = b.args and pg_get_function_result(p.oid) = b.result
     and md5(p.prosrc) <> b.src_md5;
  if n <> 74 then
    raise exception 'v6.04 check: % of 74 functions changed their body and nothing else', n;
  end if;
end $chk$;

-- PROBES. Everything above, after the first block, is the record byte for byte. The block below reads the result, runs
-- four patched functions once each, and ends in an uncaught raise, so the whole call rolls back: no function is
-- changed, and the site bells and the pg_net posts made here are never written or sent (pg_net is transactional). No
-- handler catches anything.
do $probe$
declare v_out text := ''; n int; n2 int; v_q0 bigint; v_has_hook boolean; v_ret int; v_s0 bigint; v_t0 bigint; v_c0 bigint; v_n0 bigint;
        v_age interval; v_titles text; v_beat text; v_def text; v_each text;
begin
  -- T1 the count of rows, and of functions whose body changed
  select count(*), count(distinct fn) into n, n2 from pg_temp.notice_copy_rows;
  if n <> 164 or n2 <> 74 then raise exception 'T1: % rows in % functions, expected 164 in 74', n, n2; end if;
  select count(*) into n from pg_temp.notice_copy_before b join pg_proc p on p.oid = b.fn_oid where md5(p.prosrc) <> b.src_md5;
  if n <> 74 then raise exception 'T1: % function bodies changed, expected 74', n; end if;
  v_out := v_out || 'T1 164 rows patched 74 functions. ';

  -- T2 grants and owner: proacl before and after, for every patched function
  select count(*) into n from pg_temp.notice_copy_before b join pg_proc p on p.oid = b.fn_oid
   where p.proacl::text is distinct from b.acl or p.proowner <> b.proowner;
  if n <> 0 then raise exception 'T2: the grants or the owner of % patched functions changed', n; end if;
  select count(*) filter (where has_function_privilege('anon', b.fn_oid, 'execute')),
         count(*) filter (where has_function_privilege('authenticated', b.fn_oid, 'execute')) into n, n2
    from pg_temp.notice_copy_before b;
  v_out := v_out || 'T2 grants and owner unchanged on all 74 (anon may execute ' || n || ', authenticated ' || n2 || ', as before). ';

  -- T3 SECURITY DEFINER, the function settings (search_path), volatility, arguments and result
  select count(*) into n from pg_temp.notice_copy_before b join pg_proc p on p.oid = b.fn_oid
   where p.prosecdef <> b.prosecdef or p.proconfig is distinct from b.proconfig or p.provolatile <> b.provolatile
      or pg_get_function_arguments(p.oid) <> b.args or pg_get_function_result(p.oid) <> b.result;
  if n <> 0 then raise exception 'T3: SECURITY DEFINER, the settings or the signature of % patched functions changed', n; end if;
  select count(*) filter (where b.prosecdef), count(*) filter (where b.proconfig is null) into n, n2 from pg_temp.notice_copy_before b;
  v_out := v_out || 'T3 definer, settings and signatures unchanged (' || n || ' definers, ' || n2 || ' with no settings, as before). ';

  -- T4 the new words are in the live definitions
  for v_def in select t.fn || ' lacks: ' || t.txt from (values
      ('public.clear_game_lineup(uuid,uuid)', 'forfeits the game (Rule 3.2).'),
      ('public.clear_game_lineup(uuid,uuid)', 'A locked lineup cannot be withdrawn. A player in it can still be changed until 10 minutes after puck drop (Rule 5.3).'),
      ('public.notify_suspension()', 'Your club may still trade you. It may not waive you while the suspension runs (Rule 7.2).'),
      ('public.notify_suspension()', 'No club may request you from the training camp pool, claim you off waivers or bid on you while it runs (Rules 7.2 and S2.5).'),
      ('public.pull_suspended_from_lineups()', 'Your club may not waive them while the suspension runs (Rule 7.2).'),
      ('public.waive_player(uuid,boolean)', 'The club may still trade them.'),
      ('public.guard_roster_waive()', 'The club may still trade them.'),
      ('public.mgmt_request_move(text,text,jsonb,text)', 'Approve or deny it in Team HQ, Front office.'),
      ('public.lift_suspension(uuid)', 'A club may request you, claim you off waivers or bid on you again.'),
      ('public.notify_discord_game_final()', '**Final**: %s %s-%s %s%s'),
      ('public.notify_discord_game_final()', '**Corrected**: %s %s-%s %s%s _(was %s-%s)_'),
      ('public.staff_channel_test()', '#staff-notifications is connected.'),
      ('public.send_discord_test(text)', 'Test message from the CGHL league office. This channel is connected.'),
      ('public._watch_season_switch()', 'Check the Seasons page and #season.'),
      ('public.reset_mgmt_on_owner_change()', ' withdrawn. Make ')
    ) t(fn, txt) where position(t.txt in pg_get_functiondef(t.fn::regprocedure)) = 0 loop
    raise exception 'T4: %', v_def;
  end loop;
  v_out := v_out || 'T4 fifteen new strings read back from the live definitions. ';

  -- T5 an ops alert at run time pings no one. _wd_alert is run once on a marker of its own. Its bell and its post are
  --    rolled back with everything else. The webhook address is never read into this output.
  select coalesce((select value from public.app_config where key = 'discord_ops_webhook'),
                  (select value from public.app_config where key = 'discord_updates_webhook')) is not null into v_has_hook;
  select coalesce(max(q.id), 0) into v_q0 from net.http_request_queue q;
  perform public._wd_alert('wd_rehearsal_notice_copy', 'Rehearsal', 'an alert that names @everyone and <@&1>');
  select count(*), count(*) filter (where r.j->'allowed_mentions'->'parse' = '[]'::jsonb and r.j->>'flags' = '4') into n, n2
    from (select convert_from(q.body, 'UTF8')::jsonb as j from net.http_request_queue q
           where q.id > v_q0 and position(convert_to('Rehearsal: an alert that names @everyone', 'UTF8') in q.body) > 0) r;
  if v_has_hook and (n <> 1 or n2 <> 1) then
    raise exception 'T5: % ops posts were queued and % of them ping no one with no link preview, expected 1 and 1', n, n2;
  end if;
  if not v_has_hook and n <> 0 then raise exception 'T5: a post was queued with no ops webhook set'; end if;
  v_out := v_out || 'T5 ' || case when v_has_hook then '_wd_alert queued one post that pings no one (allowed_mentions parse [], flags 4)'
                                  else 'no ops webhook is set, so _wd_alert built no post' end || '. ';

  -- T6 contract enforcement in a market season: it returns 0, stamps its heartbeat and writes nothing else
  if public.market_on(public.current_season_id()) then
    select count(*) into v_s0 from public.suspensions;
    select count(*) into v_t0 from public.transactions;
    select count(*) into v_c0 from public.contracts where status = 'voided';
    select count(*) into v_n0 from public.notifications where created_at = now();
    v_ret := public.enforce_unsigned_contracts();
    select value into v_beat from public.app_config where key = 'rl_contract-enforcement';
    if v_ret <> 0 or (select count(*) from public.suspensions) <> v_s0 or (select count(*) from public.transactions) <> v_t0
       or (select count(*) from public.contracts where status = 'voided') <> v_c0
       or (select count(*) from public.notifications where created_at = now()) <> v_n0
       or v_beat is distinct from to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') then
      raise exception 'T6: enforce_unsigned_contracts returned % in a market season, or wrote something, or did not stamp its heartbeat (%)', v_ret, v_beat;
    end if;
    v_out := v_out || 'T6 enforce_unsigned_contracts returned 0 in the market season, heartbeat stamped, no suspension, transaction, voided contract or bell written. ';
  else
    v_out := v_out || 'T6 NOT RUN: the current season is not a market season. ';
  end if;

  -- T7 the patched watchdog runs to its own heartbeat, and every ops post it queued pings no one. This also proves
  --    that the stored rl_ea-poll-vm value reads as a time. What it raised is reported by title, so the main session
  --    knows which alert, if any, the first real run after the apply will send.
  --    The count reads every warning post queued since the line below, so an alert another session commits in the same
  --    second would be counted too. That would fail this probe loudly and harmlessly: run the rehearsal again.
  select now() - nullif(value, '')::timestamptz into v_age from public.app_config where key = 'rl_ea-poll-vm';
  select coalesce(max(q.id), 0) into v_q0 from net.http_request_queue q;
  perform public.automation_watchdog();
  select value into v_beat from public.app_config where key = 'rl_watchdog';
  if v_beat is distinct from to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') then
    raise exception 'T7: the watchdog did not reach its own heartbeat (%)', v_beat;
  end if;
  select count(*), count(*) filter (where r.j->'allowed_mentions'->'parse' = '[]'::jsonb) into n, n2
    from (select convert_from(q.body, 'UTF8')::jsonb as j from net.http_request_queue q
           where q.id > v_q0 and position(convert_to(chr(9888), 'UTF8') in q.body) > 0) r;   -- chr(9888) is the warning sign every ops post opens with
  if n <> n2 then raise exception 'T7: % of the % ops posts the watchdog queued carry no allowed_mentions', n - n2, n; end if;
  select left(max(x.title || ': ' || x.body), 300) into v_def from public.notifications x
   where x.created_at = now() and x.link_view = 'automations' and x.title like 'Watchdog: the % check failed';
  if v_def is not null then raise exception 'T7: a check inside the watchdog raised and was caught: %', v_def; end if;
  select string_agg(distinct x.title, ' | ') into v_titles from public.notifications x
   where x.created_at = now() and x.link_view = 'automations' and x.title <> 'Rehearsal';
  v_out := v_out || 'T7 automation_watchdog ran to its heartbeat. The EA poller heartbeat is '
        || coalesce(round(extract(epoch from v_age))::text || ' s old', 'not set') || '. It queued ' || n || ' ops posts, all pinging no one. '
        || 'Alerts it raised in this run: ' || coalesce(v_titles, 'none') || '. ';

  -- T8 the staff briefing does not post a backlog a second time. The block at the top of this file ran the old function
  --    once, so the stored hash is the old sentence's for the backlog as it stands. The patched function must return 0
  --    and queue nothing. With no staff webhook, or with nothing to report, both runs return 0 and prove nothing here:
  --    the output says so, and the record's self-check proves the sentence either way.
  select coalesce(max(q.id), 0) into v_q0 from net.http_request_queue q;
  v_ret := public.staff_briefing();
  select count(*) into n from net.http_request_queue q
   where q.id > v_q0 and position(convert_to('Staff briefing', 'UTF8') in q.body) > 0;
  if v_ret <> 0 or n <> 0 then
    raise exception 'T8: the patched staff_briefing posted a backlog the old function had just hashed (returned %, % posts queued)', v_ret, n;
  end if;
  select exists (select 1 from public.app_config where key = 'staff_briefing_hash')
     and exists (select 1 from public.app_config where key = 'discord_staff_webhook' and value <> '') into v_has_hook;
  v_out := v_out || 'T8 staff_briefing returned 0 and queued nothing '
        || case when v_has_hook then 'for the backlog the old function had just hashed'
                else '(NOT PROVED HERE: no staff webhook is set, or there is nothing to report)' end || '. ';

  select md5(string_agg(md5(p.prosrc), ',' order by md5(p.prosrc))) into v_def   -- ordered by the hash itself, so the offline check needs no collation
    from pg_temp.notice_copy_before b join pg_proc p on p.oid = b.fn_oid;
  select string_agg(p.proname || ':' || left(md5(p.prosrc), 6), ' ' order by p.proname) into v_each
    from pg_temp.notice_copy_before b join pg_proc p on p.oid = b.fn_oid;
  raise exception 'REHEARSAL OK: % Bodies md5 %. Each: %', v_out, v_def, v_each;
end $probe$;
