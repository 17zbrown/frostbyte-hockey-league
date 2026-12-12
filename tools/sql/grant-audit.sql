-- Grant audit — run after any function or policy change (2026-09-17, docs/audits/2026-09-17-stress-test.md).
-- Every row returned is a finding. An empty result is the pass.
--
-- 1) SECURITY DEFINER functions the API roles can execute that write and carry no auth check.
select 'public-writer-without-guard' as finding, p.proname, pg_get_function_identity_arguments(p.oid) as args,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_x
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef and p.prorettype <> 'trigger'::regtype   -- trigger functions cannot be called through the API
  and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
  and lower(p.prosrc) ~ '(^|[^a-z_])(insert into|update |delete from)'
  and not (lower(p.prosrc) ~ '(auth\.uid|auth\.jwt|request\.jwt|_is_stats|is_stats_staff|is_commissioner|is_staff\(|is_gm_of|is_team_manager|has_department|assert_|mgmt_gate|trusted_writer|raise exception ''only)')
union all
-- 2) private columns readable by the API roles
select 'private-column-readable', 'games.' || c, '', true
from unnest(array['game_code','server']) c
where has_column_privilege('anon', 'public.games', c, 'SELECT') or has_column_privilege('authenticated', 'public.games', c, 'SELECT')
union all
-- 3) tables with RLS on but a SELECT policy of `true` that should not be public
select 'open-read-policy', tablename || '.' || policyname, '', true
from pg_policies where schemaname = 'public' and cmd = 'SELECT' and qual = 'true'
  and tablename in ('game_lineups','lineups','trades','contract_offers','availability','registration_notes')
union all
-- 11) (v4.91) a ban's written grounds readable by an API role. It sits here because tools/roster-delete-door-v426.test.cjs
--     and tools/private-trade-block-v488.test.cjs pin checks 9 and 10 as the last two. Rule 7.2 keeps a sanction's written
--     grounds to the member and league staff; profiles is readable by everyone, so a table-wide `grant select on profiles`
--     to authenticated let every signed-in member read every ban's grounds. ban_reason and banned_by are read only through public.ban_grounds
--     (the member's own, or league staff). sql/2026-12-01-private-ban-grounds-v491.sql.
select 'ban-grounds-readable', r.role || ' profiles.' || c.col, '', r.role = 'anon'
from unnest(array['anon','authenticated']) r(role), unnest(array['ban_reason','banned_by']) c(col)
where has_column_privilege(r.role, 'public.profiles', c.col, 'SELECT')
union all
-- 11b) (v5.03, review of v4.93 column-revoke-blast 2) the same grounds through a side door: a view the API roles can read
--      that depends on profiles.ban_reason or banned_by (pg_depend through pg_rewrite catches a `select *` too), or an
--      API-executable SECURITY DEFINER function other than ban_grounds, ban_player and unban_player whose source names them.
select 'ban-grounds-readable', 'view ' || v.relname, '', has_table_privilege('anon', v.oid, 'SELECT')
from pg_depend d join pg_rewrite rw on rw.oid = d.objid join pg_class v on v.oid = rw.ev_class
join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
where d.classid = 'pg_rewrite'::regclass and d.refobjid = 'public.profiles'::regclass and a.attname in ('ban_reason', 'banned_by')
  and v.oid <> 'public.profiles'::regclass and (has_table_privilege('anon', v.oid, 'SELECT') or has_table_privilege('authenticated', v.oid, 'SELECT'))
union all
select 'ban-grounds-readable', 'function ' || p.proname, pg_get_function_identity_arguments(p.oid), has_function_privilege('anon', p.oid, 'EXECUTE')
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef and p.prorettype <> 'trigger'::regtype
  and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
  and p.prosrc ~ '(ban_reason|banned_by)' and p.proname not in ('ban_grounds', 'ban_player', 'unban_player')
union all
-- 12) (v5.03, review of v4.93 column-revoke-blast 1) a column a signed-in member cannot read on a relation granted by column
--     (games, the market tables, profiles, roster_spots): a new column on one of them is unreadable until it is granted by
--     name, and the site's read of it fails. Every column on this list is private on purpose; any other is a missed grant.
--     Never fix a finding with a table-wide grant: that reopens the private columns (checks 10 and 11).
select 'column-not-granted', c.relname || '.' || a.attname, '', false
from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
where n.nspname = 'public' and c.relkind in ('r', 'v', 'm') and not has_table_privilege('authenticated', c.oid, 'SELECT')
  and exists (select 1 from pg_attribute a2 where a2.attrelid = c.oid and a2.attnum > 0 and not a2.attisdropped and has_column_privilege('authenticated', c.oid, a2.attnum, 'SELECT'))
  and not has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT')
  and c.relname || '.' || a.attname not in ('games.game_code', 'games.server', 'market_bid_nights.paused_by', 'market_bid_nights.pause_reason',
    'market_bids.placed_by', 'market_lots.void_detail', 'market_lots.voided_by', 'market_pool_requests.requested_by', 'market_pool_requests.ended_by',
    'market_pool_requests.code_dm_at', 'market_waivers.waived_by', 'market_waivers.not_inactive_at', 'market_waivers.claimed_by', 'market_waivers.void_why',
    'profiles.ban_reason', 'profiles.banned_by', 'roster_spots.on_block')
union all
-- 13) (v5.32) the second-tagging network check's marks (Rule 1.1) reachable by an API role. It sits here, after 12, because
--     tools/roster-delete-door-v426.test.cjs and tools/private-trade-block-v488.test.cjs pin checks 9 and 10 as the last
--     two. The marks are keyed hashes of the networks members use the site from while signed in; only the database's own
--     functions read them, and the Privacy page promises no address is shown to anyone. service_role too: it skips RLS,
--     and Supabase grants it every new public table by default, so a later re-create would reopen the marks without it
--     (design review, 2026-12-10). SELECT, INSERT and UPDATE are read by column too: a grant on one column passes
--     has_table_privilege but not has_any_column_privilege (review, 2026-12-11). sql/2026-12-11-second-tag-network-check-v532.sql.
select 'network-marks-reachable', r.role || ' ' || pv.priv, '', r.role = 'anon'
from pg_class c join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public',
     unnest(array['anon','authenticated','service_role']) r(role), unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) pv(priv)
where c.relname = 'network_marks' and case when pv.priv in ('SELECT','INSERT','UPDATE') then has_any_column_privilege(r.role, c.oid, pv.priv)
                                            else has_table_privilege(r.role, c.oid, pv.priv) end
union all
-- 13b) (v5.32) the post ledger readable by an API role. Since v5.32 its second-tagging claims ('second_tag%', ref
--     'member:member') name both members of every reported pair, including the pairs sent to the commissioners alone
--     because one of the two is on league staff: only this missing grant keeps that staffer from reading their own report
--     (design review, 2026-12-11). On 2026-12-11 neither role had any grant; RLS is on as well.
select 'post-log-readable', r.role || ' SELECT', '', r.role = 'anon'
from unnest(array['anon','authenticated']) r(role)
where has_any_column_privilege(r.role, 'public.discord_post_log', 'SELECT')
union all
-- 4) client RPCs that lost their grant (the hand list; 4b below holds every other RPC either site calls)
select 'client-rpc-not-executable', c.name, '', false
from unnest(array['edit_message','delete_message','ea_lookup_state','ea_lookup_health','draw_playoff_round','clear_playoff_round','set_game_club_substitution','clear_game_club_substitution','respond_offer','withdraw_trade_request','decide_ea_id_change','sign_free_agent','offer_free_agent','set_game_lineup','draft_make_pick','waive_player','accept_trade','set_roster_squad','swap_roster_squad','resolve_game_server','registration_pool','career_games_played','playoff_floors','can_see_match','set_my_jersey_number','submit_season_survey','season_survey_done','season_survey_results','withdraw_staff_application','withdraw_owner_application','statistical_title_board']) c(name)
where not coalesce((select bool_or(has_function_privilege('authenticated', p.oid, 'EXECUTE')) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = c.name), false)
union all
-- 4b) (v5.00 swap) the same check for every other RPC src/live or src/s2 calls. Generated: node tools/sql/client-rpcs.cjs --write
-- adds what the two sites call and 4 does not list (it never drops a name); tools/s2-site-modes.test.cjs pins it
select 'client-rpc-not-executable', c.name, '', false
from unnest(array['admin_remove_from_roster','apply_committee_seat','apply_mgmt_salaries','appoint_committee_manager','assign_case','auto_assign_latecomers','ban_from_management','ban_grounds','ban_player','can_vote_committee_app','clear_game_lineup','conduct_reasons','correct_suspension_venue','create_league','current_season_id','decide_forfeit_appeal','decide_position_change','decide_suspension_request','declare_forfeit','discipline_from_case','distribute_unproven_rookies','draft_auto_advance','draft_conclude','draft_management_gaps','draft_pause','draft_pool_console_names','draft_reset_clock','draft_resume','draft_reverse_pick','draft_skip_pick','ea_dismiss_import','ea_import_issues','edit_suspension','extend_suspension','filing_warnings','finalize_season_award','forfeit_game','forum_board_list','forum_moderate','forum_post_create','forum_post_edit','forum_thread_create','forum_thread_edit','forum_thread_get','forum_thread_list','generate_draft_board','grant_cap_exception','has_department','is_any_committee_manager','is_app_reviewer','is_commissioner','is_staff','is_stats_staff','lift_management_ban','lift_suspension','management_ban_record','mark_dm_read','market_claim','member_pop_stats','mgmt_decide_move','mgmt_request_move','mgmt_withdraw_move','my_discord_accounts','network_check_switch','offer_extension','office_delete_member','office_found_owner_club','office_member_search','office_restore_member','office_set_member_details','office_withdraw_registration','ops_job_health','ops_reschedule_game','override_application_decision','owner_remove_manager','player_rap_sheet','player_rating','preseason_random_assign','preseason_release_now','rankings_clear','rankings_set_order','reopen_game_final','report_ruling_mistake','request_extension','request_suspension','resend_trade','reverse_trade','revoke_cap_exception','s2_control','s2_desk','s2_league','save_draft_board','season_club_ids','season_rules','set_jersey_number','set_league_emblem','set_member_role','set_owner_app_club','set_player_position','set_staff_channels','set_staff_profile','set_team_game_line','set_team_line','set_team_line_night','set_team_manager','set_team_mgmt_policy','staff_activity','staff_channel_status','staff_channel_test','staff_directory','staff_needs_attention','staff_vote_board','staff_vote_cast','staff_vote_close','staff_vote_create','staff_vote_delete','staff_voter_count','start_draft','start_next_season','stats_game_row','stats_game_set_result','stats_pickup_delete','stats_pickup_row','stats_pickup_row_delete','stats_pickup_update_game','suspend_player','switch_discord_account','team_cap_outlook','unban_player','undo_forfeit','unforfeit_game','withdraw_committee_application','withdraw_registration','withdraw_suspension_request']) c(name)
where not coalesce((select bool_or(has_function_privilege('authenticated', p.oid, 'EXECUTE')) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = c.name), false)
union all
-- 5) internal notice writers (v3.50). These post into club rooms, ring bells and page staff, and check
--    no caller by design: only other SECURITY DEFINER functions may reach them. Checked BY NAME,
--    because check 1 cannot see them: club_notify mentions auth.uid() only as the DEFAULT for its
--    actor column (which check 1 mistakes for a guard), and the lineup helpers write THROUGH
--    club_notify rather than with a direct insert.
select 'internal-writer-callable', p.proname, pg_get_function_identity_arguments(p.oid),
       has_function_privilege('anon', p.oid, 'EXECUTE')
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('club_notify','_post_lineup_notice','_notify_lineup_pulled','_notify_lineup_moves',
                    '_post_lock_notices','_club_batch_notices','_announce_once','_mgmt_move_send',
                    'create_notification','notify_department','notify_discord','notify_staff',
                    'notify_staff_ch','notify_staff_bell','notify_commissioners','_league_moves_post',   -- v5.13: the #league-moves door
                    '_place_trade_arrivals','discord_http_post')
  and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
union all
-- 6) (v3.50) a SECURITY DEFINER function the API roles can execute that calls a notice writer and whose
--    only "guard" is a mention of auth.uid(). An auth.uid() default is not a gate.
select 'notice-writer-caller-without-gate', p.proname, pg_get_function_identity_arguments(p.oid),
       has_function_privilege('anon', p.oid, 'EXECUTE')
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef and p.prorettype <> 'trigger'::regtype
  and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
  and p.prosrc ~ '(club_notify|create_notification|notify_department|notify_discord|notify_staff|notify_commissioners|discord_dms)'
  and not (lower(p.prosrc) ~ '(is_commissioner|trusted_writer|is_gm_of|is_team_manager|has_department|is_staff\(|_is_stats|is_stats_staff|mgmt_gate|assert_|raise exception ''only|raise exception ''not_authorized|if v_uid is null|auth\.uid\(\) is null)')
union all
-- 7) (v3.77) a function that posts to Discord straight through net.http_post. Every database post to Discord
--    goes through public.discord_http_post, which suppresses link previews (commissioner, 2026-10-01: "always
--    remove the embed when you use a link in any text on the server"). sql/2026-10-01-no-link-previews-v377.sql.
select 'discord-post-without-no-previews', p.proname, pg_get_function_identity_arguments(p.oid), false
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname <> 'discord_http_post'
  and p.prosrc ~ 'net\.http_post\s*\(' and p.prosrc ~* '(discord|webhook)'
union all
-- 8) (2026-10-02) an updatable view that runs with its owner's privileges (security_invoker = false) and that an API
--    role can write: every write through it skips RLS and every RPC check. suspension_record was one; games_public is
--    the model (SELECT only). sql/2026-10-02-suspension-record-read-only.sql.
select 'definer-view-writable', c.relname, '', has_table_privilege('anon', c.oid, 'UPDATE')
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'v'
  and not coalesce('security_invoker=true' = any(c.reloptions) or 'security_invoker=on' = any(c.reloptions), false)
  and (has_table_privilege('anon', c.oid, 'INSERT') or has_table_privilege('anon', c.oid, 'UPDATE') or has_table_privilege('anon', c.oid, 'DELETE')
    or has_table_privilege('authenticated', c.oid, 'INSERT') or has_table_privilege('authenticated', c.oid, 'UPDATE') or has_table_privilege('authenticated', c.oid, 'DELETE'))
union all
-- 9) (v4.26) a club release that skips the waiver. Audit F-2-18: the policy "gm deletes own team roster" let a seat holder
--    delete a roster row through the API, so the release reached neither the transaction log nor the waived_at stamp
--    (Rule 2.2). A roster row leaves only through a SECURITY DEFINER door (waive_player, the office's removal doors):
--    no DELETE policy on roster_spots, and no DELETE or TRUNCATE (which RLS never sees) for the API roles.
--    sql/2026-10-21-roster-delete-door-v426.sql.
select 'roster-delete-door-open', 'policy ' || policyname, cmd, false
from pg_policies where schemaname = 'public' and tablename = 'roster_spots' and cmd = 'DELETE'
union all
select 'roster-delete-door-open', r.role || ' ' || pv.priv, '', r.role = 'anon'
from unnest(array['anon','authenticated']) r(role), unnest(array['DELETE','TRUNCATE']) pv(priv)
where has_table_privilege(r.role, 'public.roster_spots', pv.priv)
union all
-- 10) (v4.88) the trade block listing readable by an API role. Commissioner, 2026-12-01: "Players listed on the trade block
--     shall remain private." roster_spots.on_block is read only through public.trade_block_spots (front offices, league
--     staff, commissioners). A table-wide `grant select on roster_spots` reopens it. sql/2026-12-01-private-trade-block-v488.sql.
select 'trade-block-readable', r.role || ' roster_spots.on_block', '', r.role = 'anon'
from unnest(array['anon','authenticated']) r(role)
where has_column_privilege(r.role, 'public.roster_spots', 'on_block', 'SELECT');
