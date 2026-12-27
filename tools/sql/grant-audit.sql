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
-- 11b) (v5.03, review of v4.93 column-revoke-blast 2; v5.49 reads it the way 11d does) the same grounds through a side
--      door. A row for each of:
--      * a view the API roles can read by any column whose query names ban_reason or banned_by (a `select *` is stored
--        with its columns spelled out, so it names them), or that runs with its owner's rights (not security_invoker; a
--        materialized view always does) and reaches profiles, directly or through other views, since a whole-row
--        reference names no column;
--      * an API-executable SECURITY DEFINER function that names them (in any case: an unquoted identifier reads the
--        column whatever its case), returns a whole profiles row, or turns a row into JSON beside profiles (11d's
--        spellings), other than the door, ban_grounds (the member's own grounds, or league staff), the office's
--        ban_player and unban_player, and the five read on 2026-12-12 that turn a row into JSON behind a league staff or
--        commissioner gate, and league staff may read the grounds (Rule 7.2): abandonment_rule, office_delete_member (its
--        whole profile goes to member_deletions, which no API role reads), office_withdraw_registration, staff_vote_board
--        and sweep_roster_departures. A new one is a row until it is read and joins the list.
--      v5.49 (review of v5.48): the view half read has_table_privilege, which is false for a view granted by column as
--      profiles is, and saw only the views right on top of profiles; the function half matched the names in lowercase
--      only, and no whole row. 11d caught the same shapes for the console name, but it passes the functions it lists,
--      and club management may call two of them, so 11b keeps its own. Nothing was exposed: on 2026-12-12 every view the
--      API roles read was granted table-wide, the two that run with their owner's rights (games_public,
--      suspension_record) do not reach profiles, and the new clauses found only the functions listed here.
-- shortcut: the row shapes 11d's shortcut names (a row inside jsonb_build_object or json_object_agg, array_agg of rows, a
-- record variable returned) are not seen here either, when a definer function starts returning profiles rows in a new
-- shape: read its body before granting it.
select 'ban-grounds-readable', 'view ' || v.relname, '', has_any_column_privilege('anon', v.oid, 'SELECT')
from pg_class v
where v.relnamespace = 'public'::regnamespace and v.relkind in ('v', 'm')
  and (has_any_column_privilege('anon', v.oid, 'SELECT') or has_any_column_privilege('authenticated', v.oid, 'SELECT'))
  and (pg_get_viewdef(v.oid) ~* '(ban_reason|banned_by)'
       or (not coalesce((select o.option_value::boolean from pg_options_to_table(v.reloptions) o where o.option_name = 'security_invoker'), false)
           and v.oid in (with recursive up(oid) as (
                           select rw.ev_class from pg_rewrite rw join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = rw.oid
                            where d.refclassid = 'pg_class'::regclass and d.refobjid = 'public.profiles'::regclass
                           union
                           select rw.ev_class from up join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjid = up.oid
                             join pg_rewrite rw on rw.oid = d.objid)
                         select up.oid from up)))
union all
select 'ban-grounds-readable', 'function ' || p.proname, pg_get_function_identity_arguments(p.oid), has_function_privilege('anon', p.oid, 'EXECUTE')
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef and p.prorettype <> 'trigger'::regtype
  and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
  and (p.prosrc ~* '(ban_reason|banned_by)' or p.prorettype = 'public.profiles'::regtype
       or (p.prosrc ~* '(to_jsonb|row_to_json|to_json|jsonb_agg|json_agg)\s*\(\s*(distinct\s+)?[a-z_][a-z0-9_]*(\.\*)?\s*([),]|order\s+by\M)'
           and p.prosrc ~* '(^|[^a-z0-9_])profiles\M'))
  and p.proname not in ('ban_grounds', 'ban_player', 'unban_player', 'abandonment_rule', 'office_delete_member', 'office_withdraw_registration',
      'staff_vote_board', 'sweep_roster_departures')
union all
-- 11c) (v5.48) a member's console name readable by an API role. Rule 1.1 shows it to the member, their club's management
--      and league staff, not publicly; until v5.48 authenticated held SELECT on it, so every signed-in member read all of
--      them. profiles.platform_gamertag is read only through definer doors: public.console_name (the member, their club's
--      management, staff) and the office's own tools (check 11d lists them). The draft pool's door,
--      public.draft_pool_console_names (v5.37), reads the sign-up's copy, season_registrations.platform_gamertag.
--      sql/2026-12-12-private-console-name-v548.sql.
select 'console-name-readable', r.role || ' profiles.platform_gamertag', '', r.role = 'anon'
from unnest(array['anon','authenticated']) r(role)
where has_column_privilege(r.role, 'public.profiles', 'platform_gamertag', 'SELECT')
union all
-- 11d) (v5.48, review; widened by the second and third reviews the same day) the console name through a side door, as
--      11b for the ban grounds. A row for each of:
--      * a view the API roles can read by any column (profiles is granted by column, and has_table_privilege misses a
--        view granted the same way) whose query names a platform_gamertag column, or that runs with its owner's rights
--        (not security_invoker; a materialized view always does) and reaches profiles or season_registrations, directly
--        or through other views, since a whole-row reference names no column. The views between are followed whatever
--        their own setting, though one that is security_invoker reads as the caller, so such a chain may be safe: read
--        it. Views get no list: one found safe is made security_invoker, or gets a list here if it must run as its owner;
--      * an API-executable SECURITY DEFINER function that names a platform_gamertag column (requested_platform_gamertag
--        too: it is a console name a member asks for), returns a whole profiles or season_registrations row, or turns a
--        row into JSON (to_jsonb(r), to_jsonb(r.*), jsonb_agg(r order by ...)) beside either table, schema-qualified or
--        not, other than the ones read and found gated on 2026-12-12: console_name; the draft pool's
--        draft_pool_console_names; the office's decide_ea_id_change and staff_vote_board, and office_withdraw_registration
--        and sweep_roster_departures (both archive a sign-up where only the office reads it); the commissioner's office_*
--        tools and abandonment_rule;
--      * a trigger function that names one, or turns a profiles or sign-up row into JSON, other than the ones read
--        that day. A BEFORE trigger runs ahead of the RLS check, so one that compares what a caller sent with the
--        profile a row NAMES answers for someone else. guard_ea_id_change did until v5.48, and passes here only while
--        the v5.48 refusal of a request for another member is in it (a re-creation from the v5.29 text drops it).
--        guard_profile_role and guard_registration_columns compare only within the caller's own row (the UPDATE
--        policies); require_registration_details copies the named member's console name when the caller sends none and
--        refuses a sign-up without one, which tells any caller only whether one is on file (the v5.48 record's
--        shortcut); _relink_on_identity_change runs after the RLS check, and guard_discord_suspended_filing turns the
--        row into JSON only to read its keys.
--      A new one is a row until it is read and joins its list.
-- shortcut: a row reached another way (jsonb_build_object or json_object_agg with a row, array_agg of rows, a record
-- variable returned, an owner's-rights view passing a whole change request or archived sign-up through) names neither the
-- column nor a JSON call 11d knows, so 11d does not see it, when a definer function or view starts returning profiles,
-- sign-up or change-request rows in a new shape: read its body before granting it.
select 'console-name-readable', 'view ' || v.relname, '', has_any_column_privilege('anon', v.oid, 'SELECT')
from pg_class v
where v.relnamespace = 'public'::regnamespace and v.relkind in ('v', 'm')
  and (has_any_column_privilege('anon', v.oid, 'SELECT') or has_any_column_privilege('authenticated', v.oid, 'SELECT'))
  and (pg_get_viewdef(v.oid) ~* 'platform_gamertag'
       or (not coalesce((select o.option_value::boolean from pg_options_to_table(v.reloptions) o where o.option_name = 'security_invoker'), false)
           and v.oid in (with recursive up(oid) as (
                           select rw.ev_class from pg_rewrite rw join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = rw.oid
                            where d.refclassid = 'pg_class'::regclass and d.refobjid in ('public.profiles'::regclass, 'public.season_registrations'::regclass)
                           union
                           select rw.ev_class from up join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjid = up.oid
                             join pg_rewrite rw on rw.oid = d.objid)
                         select up.oid from up)))
union all
select 'console-name-readable', 'function ' || p.proname, pg_get_function_identity_arguments(p.oid), has_function_privilege('anon', p.oid, 'EXECUTE')
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef and p.prorettype <> 'trigger'::regtype
  and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
  and (p.prosrc ~* 'platform_gamertag' or p.prorettype in ('public.profiles'::regtype, 'public.season_registrations'::regtype)
       or (p.prosrc ~* '(to_jsonb|row_to_json|to_json|jsonb_agg|json_agg)\s*\(\s*(distinct\s+)?[a-z_][a-z0-9_]*(\.\*)?\s*([),]|order\s+by\M)'
           and p.prosrc ~* '(^|[^a-z0-9_])(profiles|season_registrations)\M'))
  and p.proname not in ('console_name', 'draft_pool_console_names', 'decide_ea_id_change', 'staff_vote_board', 'office_withdraw_registration',
      'sweep_roster_departures', 'office_member_search', 'office_set_member_details', 'office_delete_member', 'office_restore_member',
      'abandonment_rule')
union all
select 'console-name-readable', 'trigger function ' || p.proname, '', false
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
  and (p.prosrc ~* 'platform_gamertag'
       or (p.prosrc ~* '(to_jsonb|row_to_json|to_json)\s*\(\s*(new|old)(\.\*)?\s*\)'
           and exists (select 1 from pg_trigger t where t.tgfoid = p.oid and not t.tgisinternal
                        and t.tgrelid in ('public.profiles'::regclass, 'public.season_registrations'::regclass))))
  and p.proname not in ('guard_profile_role', 'guard_registration_columns', 'require_registration_details',
      '_relink_on_identity_change', 'guard_discord_suspended_filing')
  and not (p.proname = 'guard_ea_id_change' and position('if new.profile_id is distinct from auth.uid() and not (public.trusted_writer() or public.is_staff() or public.is_commissioner()) then' in p.prosrc) > 0)
union all
-- 12) (v5.03, review of v4.93 column-revoke-blast 1) a column a signed-in member cannot read on a relation granted by column
--     (games, the market tables, profiles, roster_spots): a new column on one of them is unreadable until it is granted by
--     name, and the site's read of it fails. Every column on this list is private on purpose; any other is a missed grant.
--     Never fix a finding with a table-wide grant: that reopens the private columns (checks 10 and 11).
--     v5.85: the two counts taken at a training camp request joined the list (check 15).
--     v5.88: award_picks.picked_by and picked_at, who picked an award and when, stay on the Awards desk.
select 'column-not-granted', c.relname || '.' || a.attname, '', false
from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
where n.nspname = 'public' and c.relkind in ('r', 'v', 'm') and not has_table_privilege('authenticated', c.oid, 'SELECT')
  and exists (select 1 from pg_attribute a2 where a2.attrelid = c.oid and a2.attnum > 0 and not a2.attisdropped and has_column_privilege('authenticated', c.oid, a2.attnum, 'SELECT'))
  and not has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT')
  and c.relname || '.' || a.attname not in ('award_picks.picked_at', 'award_picks.picked_by', 'games.game_code', 'games.server', 'market_bid_nights.paused_by', 'market_bid_nights.pause_reason',
    'market_bids.placed_by', 'market_lots.void_detail', 'market_lots.voided_by', 'market_pool_requests.requested_by', 'market_pool_requests.ended_by',
    'market_pool_requests.code_dm_at', 'market_pool_requests.asked_available', 'market_pool_requests.asked_eligible',
    'market_waivers.waived_by', 'market_waivers.not_inactive_at', 'market_waivers.claimed_by', 'market_waivers.void_why',
    'profiles.ban_reason', 'profiles.banned_by', 'profiles.platform_gamertag', 'roster_spots.on_block')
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
-- 14) (v5.57, sixth review) a column that points at a member and has no rule in the member-delete door. office_delete_member
--     walks every foreign key to profiles before it changes anything and refuses one it has not sorted (erase, unlink or keep
--     as history), so a new one makes the commissioner's Delete account (Rule 1.1) refuse every deletion until the door lists
--     it. On 2026-12-14 the fourth v5.57 record added action_requests.decided_by and only a review found it: the door runs its
--     test only when a deletion is asked for, and this audit runs after every migration. A missing door reports every column.
--     It sits here, before 4, for the reason 13 gives. sql/2026-12-14-inbox-delete-door-decider-v557.sql.
--     (v5.57, seventh review) it searches only the door's three lists (v_erase, v_unlink and v_history), the ones the door's
--     own test reads. It searched the whole door, so a name quoted anywhere else in it (its delete order, v_plain, already
--     quotes season_registration_removals.profile_id; or a comment) passed here while the door refused that column. A list
--     renamed or reshaped finds nothing, so every column is reported. Run alone on production on 2026-12-14: zero rows (116
--     columns, every one in the three lists). Its code is pinned whole in tools/inbox-read-hide-v557.test.cjs. Each pattern
--     ends at its list's closing bracket (no name holds one) and not at the semicolon after it: the audit stays one
--     statement (tools/private-trade-block-v488.test.cjs).
select 'member-link-unsorted', format('%s.%s', cl.relname, a.attname), '', false
from pg_constraint kc join pg_class cl on cl.oid = kc.conrelid
  join pg_namespace ns on ns.oid = cl.relnamespace and ns.nspname = 'public'
  join pg_attribute a on a.attrelid = kc.conrelid and a.attnum = any (kc.conkey)
where kc.contype = 'f' and kc.confrelid = 'public.profiles'::regclass and kc.conrelid <> 'public.profiles'::regclass
  and position('''' || format('%s.%s', cl.relname, a.attname) || '''' in
               coalesce((select substring(p.prosrc from 'v_erase constant text\[\] := array\[(.*?)\]')
                             || substring(p.prosrc from 'v_unlink constant text\[\] := array\[(.*?)\]')
                             || substring(p.prosrc from 'v_history constant text\[\] := array\[(.*?)\]')
                         from pg_proc p where p.oid = to_regprocedure('public.office_delete_member(uuid,text,text)')), '')) = 0
union all
-- 15) (v5.85) the counts taken at a training camp request readable by an API role. They come from the club's availability,
--     which only the club and the league read, and a request's row is readable by everyone once the night's lineups lock
--     (Rule S2.5), so neither column has a grant and league staff read them through public.market_pool_request_counts
--     alone. A grant on either column, or a table-wide grant on market_pool_requests, reopens them. It sits here, before 4,
--     for the reason 13 gives. sql/2026-12-17-tc-request-asked-count-v585.sql.
select 'request-counts-readable', r.role || ' market_pool_requests.' || c.col, '', r.role = 'anon'
from unnest(array['anon','authenticated']) r(role), unnest(array['asked_available','asked_eligible']) c(col)
where has_column_privilege(r.role, 'public.market_pool_requests', c.col, 'SELECT')
union all
-- 16) (v5.85) the trigger that takes the counts at a training camp request missing, not in its ordinary state, not in
--     its shape, or firing another function. market_pool_requests_asked runs public.market_pool_request_asked() for
--     each row, before an insert and before an update of either count. A data fix that switches it off (the house
--     switches one trigger off by name and back on in the same block, as sql/2026-10-30-faketaxi-staff-removed.sql
--     does; a bulk fix may write disable trigger user or all) and never switches it back would stop the count with
--     nothing else to show it: the Staff Desk would read every later request as made before the league began recording.
--     Only tgenabled O passes: D never fires, R fires only under session_replication_role replica, and A fires there
--     too, so a reload of rows run that way would take their counts again. The shape is the one the record's self-check
--     read (seventh review): an AFTER trigger's writes to NEW are lost, an insert-only one lets an update rewrite the
--     counts, and a WHEN clause skips rows. pg_get_triggerdef always names the table with its schema, and the function
--     with its schema only when the search path does not reach it, so either spelling of the function passes (ninth
--     review). The third column is the state and the definition, so a row says what is wrong. anon_x is false: the
--     finding opens nothing to anon. It sits here, after 15 and before 4, for the reason 13 gives.
--     sql/2026-12-17-tc-request-asked-count-v585.sql (sixth and seventh reviews).
select 'request-count-trigger-off', 'market_pool_requests.market_pool_requests_asked', coalesce(t.tgenabled::text || ' ' || pg_get_triggerdef(t.oid), 'missing'), false
from (select 1) one
left join pg_catalog.pg_trigger t
  on t.tgrelid = to_regclass('public.market_pool_requests')::oid and t.tgname = 'market_pool_requests_asked' and not t.tgisinternal
where t.oid is null or t.tgenabled <> 'O' or t.tgfoid is distinct from to_regprocedure('public.market_pool_request_asked()')::oid
   or pg_get_triggerdef(t.oid) !~ 'BEFORE INSERT OR UPDATE OF asked_available, asked_eligible ON (public\.)?market_pool_requests FOR EACH ROW EXECUTE FUNCTION (public\.)?market_pool_request_asked\(\)$'
union all
-- 17) (v5.85) a body the counts at a training camp request rest on changed in place, missing, or renamed away (seventh
--     review). CREATE OR REPLACE FUNCTION keeps a function's oid, so check 16 does not see a new body, and no other
--     check reads these three: public.available_for_game reads an answer as the site does,
--     public.market_pool_request_asked takes the count, and public.market_pool_request_counts is the staff door, whose
--     gate alone keeps the counts from every signed-in member (check 15 reads only the columns' grants, and 4b only
--     that the door can be run). A record that replaces one of these bodies moves its md5 here in the same reviewed
--     change that moves the body pins of the desk-asked-count test in tools/, and guards on the md5 it replaces, as the
--     camp alert's record does: that is the review this check asks for, not an edit to make it pass. The third column
--     is the md5 found, or missing. It sits here, after 16 and before 4, for the reason 13 gives.
--     sql/2026-12-17-tc-request-asked-count-v585.sql.
select 'request-count-body-changed', f.sig, coalesce(md5(p.prosrc), 'missing'), false
from (values ('public.available_for_game(uuid,uuid)', '3843e936054ae14081b158c3dc36ed2c'),
             ('public.market_pool_request_asked()', '3a7b3cb0887e9578a17946ff5e4102c8'),
             ('public.market_pool_request_counts(uuid[])', '33755f2258bc8b1648a515c35421bc33')) f(sig, want)
left join pg_catalog.pg_proc p on p.oid = to_regprocedure(f.sig)
where md5(p.prosrc) is distinct from f.want
union all
-- 18) (v5.85) the reader of an availability answer runnable by an API role (ninth review). public.available_for_game
--     reads any member's answer for any game, which the availability table's row security keeps to the member, their
--     club and the league (check 3 holds availability to no open read), so only the database's own functions call it:
--     the trigger that takes the counts at a training camp request, and the camp alert's roster-first check (v5.90).
--     Its EXECUTE was revoked from public, anon and authenticated when v3.65 made it
--     (sql/2026-09-28-roster-first-v365.sql); CREATE OR REPLACE keeps grants, and v5.85's self-check proved both false
--     at the apply. A grant made by hand, while chasing a desk error say, would open every answer, and check 17 reads
--     only the body. Every function of the name is read, as check 4 reads its list (tenth review): a copy made with
--     another argument list is a second function, born runnable by every API role, that check 17 does not read. The
--     second column names the one found. A function gone gives no row here: check 17 reports it missing. anon_x is
--     true for anon. It sits here, after 17 and before 4, for the reason 13 gives.
--     sql/2026-12-17-tc-request-asked-count-v585.sql.
select 'availability-reader-callable', p.oid::regprocedure::text, r.role, r.role = 'anon'
from pg_catalog.pg_proc p, unnest(array['anon','authenticated']) r(role)
where p.pronamespace = 'public'::regnamespace and p.proname = 'available_for_game'
  and has_function_privilege(r.role, p.oid, 'EXECUTE')
union all
-- 4) client RPCs that lost their grant (the hand list; 4b below holds every other RPC either site calls)
select 'client-rpc-not-executable', c.name, '', false
from unnest(array['edit_message','delete_message','ea_lookup_state','ea_lookup_health','draw_playoff_round','clear_playoff_round','set_game_club_substitution','clear_game_club_substitution','respond_offer','withdraw_trade_request','decide_ea_id_change','sign_free_agent','offer_free_agent','set_game_lineup','draft_make_pick','waive_player','accept_trade','set_roster_squad','swap_roster_squad','resolve_game_server','registration_pool','career_games_played','playoff_floors','can_see_match','set_my_jersey_number','submit_season_survey','season_survey_done','season_survey_results','withdraw_staff_application','withdraw_owner_application','statistical_title_board']) c(name)
where not coalesce((select bool_or(has_function_privilege('authenticated', p.oid, 'EXECUTE')) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = c.name), false)
union all
-- 4b) (v5.00 swap) the same check for every other RPC src/live or src/s2 calls. Generated: node tools/sql/client-rpcs.cjs --write
-- adds what the two sites call and 4 does not list (it never drops a name); tools/s2-site-modes.test.cjs pins it
select 'client-rpc-not-executable', c.name, '', false
from unnest(array['admin_remove_from_roster','apply_committee_seat','apply_mgmt_salaries','appoint_committee_manager','assign_case','auto_assign_latecomers','award_pick','award_publish','award_unpick','awards_desk','awards_desk_may','ban_from_management','ban_grounds','ban_player','can_vote_committee_app','clear_game_lineup','conduct_reasons','console_name','correct_suspension_venue','create_league','current_season_id','decide_forfeit_appeal','decide_position_change','decide_suspension_request','declare_forfeit','discipline_from_case','distribute_unproven_rookies','draft_auto_advance','draft_conclude','draft_management_gaps','draft_pause','draft_pool_console_names','draft_reset_clock','draft_resume','draft_reverse_pick','draft_skip_pick','ea_dismiss_import','ea_import_issues','edit_suspension','extend_suspension','filing_warnings','finalize_season_award','forfeit_game','forum_board_list','forum_moderate','forum_post_create','forum_post_edit','forum_thread_create','forum_thread_edit','forum_thread_get','forum_thread_list','generate_draft_board','grant_cap_exception','has_department','inbox_hide','inbox_read','inbox_read_all','is_any_committee_manager','is_app_reviewer','is_commissioner','is_staff','is_stats_staff','lift_management_ban','lift_suspension','management_ban_record','mark_dm_read','market_bid','market_calendar','market_claim','market_club_state','market_pause','market_pool','market_pool_answer','market_pool_request','market_pool_request_counts','market_pool_withdraw','market_resume','market_void_lot','market_waiver_pass','member_pop_stats','mgmt_decide_move','mgmt_nomination_answer','mgmt_request_move','mgmt_withdraw_move','my_discord_accounts','network_check_switch','offer_extension','office_assign_player','office_delete_member','office_found_owner_club','office_member_search','office_remove_player','office_restore_member','office_set_member_details','office_undo_removal','office_undo_waiver','office_withdraw_registration','ops_job_health','ops_reschedule_game','override_application_decision','owner_remove_manager','player_rap_sheet','player_rating','preseason_random_assign','preseason_release_now','rankings_clear','rankings_set_order','reopen_game_final','report_ruling_mistake','request_extension','request_suspension','resend_trade','reverse_trade','revoke_cap_exception','s2_control','s2_desk','s2_league','save_draft_board','save_market_board','season_club_ids','season_rules','set_jersey_number','set_league_emblem','set_member_role','set_owner_app_club','set_player_position','set_staff_channels','set_staff_profile','set_team_game_line','set_team_line','set_team_line_night','set_team_manager','set_team_mgmt_policy','staff_activity','staff_channel_status','staff_channel_test','staff_directory','staff_needs_attention','staff_vote_board','staff_vote_cast','staff_vote_close','staff_vote_create','staff_vote_delete','staff_voter_count','start_draft','start_next_season','stats_game_row','stats_game_set_result','stats_pickup_delete','stats_pickup_row','stats_pickup_row_delete','stats_pickup_update_game','suspend_player','switch_discord_account','team_cap_outlook','unban_player','undo_forfeit','unforfeit_game','waiver_priority','withdraw_committee_application','withdraw_registration','withdraw_suspension_request']) c(name)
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
--    v5.49 (review of v5.48): INSERT and UPDATE are read by column too, as in check 13: a grant on one column passes
--    has_any_column_privilege but not has_table_privilege (DELETE has no column form, and a view cannot be truncated).
--    One row per role and privilege, so the anon flag covers all three (it read UPDATE alone), and security_invoker is
--    read the way 11b and 11d read it, in any spelling of true. Nothing was exposed: on 2026-12-12 no API role held any
--    of the three on discord_links, games_public or suspension_record, by table or by column.
select 'definer-view-writable', c.relname, r.role || ' ' || pv.priv, r.role = 'anon'
from pg_class c join pg_namespace n on n.oid = c.relnamespace,
     unnest(array['anon','authenticated']) r(role), unnest(array['INSERT','UPDATE','DELETE']) pv(priv)
where n.nspname = 'public' and c.relkind = 'v'
  and not coalesce((select o.option_value::boolean from pg_options_to_table(c.reloptions) o where o.option_name = 'security_invoker'), false)
  and case when pv.priv in ('INSERT','UPDATE') then has_any_column_privilege(r.role, c.oid, pv.priv)
           else has_table_privilege(r.role, c.oid, pv.priv) end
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
