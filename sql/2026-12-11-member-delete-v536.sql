-- v5.36 (2026-12-11): a commissioner deletes a member's account from the Staff Desk, including members who left the server.
-- Numbering: written and applied as v5.33 (migrations v533_member_delete, v533b_member_delete_fk_scope,
-- v533c_member_delete_rule_cite and v533d_member_delete_review); parallel changes shipped as v5.34 (the Season 2
-- rules) and v5.35 (the draft room pool) first, so this ships as v5.36 and 5.33 is not used. The bodies below are
-- exactly what was applied, so their comments and messages still say v5.33.
-- Commissioner, 2026-12-11: "Add the ability to search delete players from the site database and history even if they are
-- no longer in the server but only show commissioners that button." Rulings the same day, on the question cards:
--   History, "Keep record, erase name": box scores, past rosters, draft picks, trades and awards stay intact so every game
--     and season still adds up; the player shows as "Former member" with no link. Their name, Discord, EA ID, console and
--     private data are erased.
--   Banned members, "Yes, keep the ban": everything else is erased, but their Discord ID and EA ID stay on a hidden ban
--     record, so the Discord ban and the sign-up bar keep working and they cannot sign back in.
--   Placement, "Staff Desk record": from the Staff Desk People tab, commissioners search everyone on file, including members
--     who left the server, open the member's record and delete from there.
--
-- THE MODEL: a tombstone, never a hard delete. profiles.id is referenced by about 130 foreign keys (box score lines, rosters,
-- tenures, draft picks, trades, contracts, awards, ballots, ratings, discipline, cases), and many of them cascade: a real
-- DELETE would take whole seasons of history with it and break "every line counts". So the profile row stays, under the
-- name "Former member", with every identifying column cleared and deleted_at set; the history rows keep pointing at it.
--
-- WHAT office_delete_member ERASES (in one transaction; it posts nothing, notifies nobody, and writes one audit row):
--   the profile: name, display name, picture, Discord ID and @handle, Twitch, EA ID, EA account link, console, console
--     name, jersey number, time zone, suggested server;
--   the sign-in account: email, phone, provider metadata, sessions, refresh tokens, factors and one-time tokens. A member
--     who was not banned loses the Discord login link too, so the same Discord account signing in later is a brand-new
--     member (handle_new_user makes a fresh profile) with none of the old history;
--   private rows: sign-ups (all seasons) and their removal archive, availability and nudges, their own owner, staff and
--     committee applications and the management nominations of them (with those applications' messages; a reply they
--     wrote in another member's application stays with that record), site notices, the Discord DM queue, the direct
--     messages they sent (and those messages' edit history), the clubs' draft and market boards naming them, survey
--     answers, forum threads and posts, the server departure log, and the server member row and the welcome ledger once
--     they are gone from the server (a member still in it keeps both, the member row unlinked, so the welcome sweep does not
--     greet them again);
--   identifying details inside kept records: the EA ID and console an EA ID change case asked for (the case stays), and
--     their Discord account number and name in Drop-In lobby records;
--   their name in box scores: the EA persona name on every line credited to them becomes "Former member" and the line loses
--     its EA persona number (ingest-stats links a new game to the member whose old line carries the same persona number, so
--     a returning member's games would otherwise be credited to the deleted record); the raw match files
--     (ea_ingest_log) get the same name, so a re-filed game cannot bring the name back;
--   their name in league-written text: transactions (the bold name), news (title, body, author), club notices and site
--     notices (the name as a whole word; another member's longer name that contains it is left alone).
-- WHAT STAYS (the record, under "Former member"): box score lines and Drop-In lines with their stats, rosters and tenures
--   of completed seasons, draft picks, trades, contracts, awards and ballots, ratings, discipline (suspensions, bans,
--   management bans, buy-outs), cases and their messages, staff votes, lineups. The office's internal logs (the audit log,
--   EA club searches, message edit history of cases, the Discord post ledger) are kept and stay office-only.
-- BANNED MEMBERS: the Discord ID moves to the private sign-in metadata (auth.users, which no client reads) and the EA ID to
--   member_deletions.kept_ea_id (no client grants). discord_links still carries a deleted banned member, so discord-sync
--   keeps the Discord ban; _filing_bar reads kept_ea_id, so the Rule 1.1 sign-up bar holds; the Discord login stays tied to
--   the banned account and the sign-in account is blocked, so they cannot sign back in.
-- REFUSED until the member is out of it: the league office, a club seat, a committee seat, an unsettled buy-out, a roster or a sign-up
--   (not a declined one) in a season that is not complete, an open market lot, waiver, pool request or contract offer, a
--   pending application, an undecided case (open, reviewing or acknowledged) or suspension request, a Drop-In lobby that has
--   not finished, and (unless banned) a running suspension (suspension_running_at: a warning is not one) or management ban: deleting then returning with the same Discord would shed the sanction. A commissioner cannot delete their own account. The member's exact current name is typed to confirm.
-- UNDO: office_restore_member, for 30 days (the nightly backups keep 30 days too, Privacy). It puts back the name, Discord
--   link, EA details, console, sign-in, the names on box score lines, match files and lobby records, the case details, the
--   text it changed (where nothing changed it since), and the private rows whose insert does nothing else: site notices,
--   sent direct messages and their history, boards, survey answers, forum posts, the server logs and the welcome ledger.
--   Sign-ups and their archive, availability, applications and the Discord DM queue are NOT put back automatically, because
--   inserting them posts to Discord, notifies, re-sends a DM or strips roles; they stay in the deletion record for the 30
--   days and are put back by hand on request. After 30 days the snapshot is cleared (member_deletions_purge, pg_cron) and
--   only the audit facts remain.
-- THE GUARDS: guard_profile_role refuses any change to a deleted record but the two doors (app.member_delete), except the
--   columns the jobs keep (in_guild, overall, live). During a delete the EA identity audit, the line relink and the weekly
--   and series limit rechecks stand aside: the doors change no stat and no credit, only names and persona numbers, and a
--   recheck would re-judge Season 1 games under today's rules.
-- shortcut: a live member may still take the name "Former member" from Discord (the name is unique among live members
--   only); refuse it in handle_new_user and discord-sync if it ever happens.
-- shortcut: a name of one or two characters is only erased where it is bold (transactions), not in prose, to avoid
--   rewriting ordinary words; revisit if such a member is deleted.
-- shortcut: a tab the member already has open keeps its access token until it expires, about an hour (sessions and refresh
--   tokens go at once). A direct message from it is refused (part d), but a case it files meanwhile stays with the deleted
--   record; revisit with a deleted_at check in the other member write doors if that ever happens.
-- shortcut: the automatic honors (compute_potw, file_statistical_titles, _finalize_season_award) do not read deleted_at, so
--   a record deleted between a week's games and the Monday run could still be named "Former member" in a new honor; it
--   needs the member to top the week after their roster spot and sign-up are gone. Revisit when the commissioner rules on
--   whether a deleted account may still win one.
-- shortcut: the classic fallback site (chelgamingleague-classic) still links "Former member" to a bare record page; drop
--   it when the classic site retires.
-- shortcut: a game filed again from its stored match file reads the name "Former member" there. With exactly one deleted
--   record the importer links that line to it by name (it can be no one else's: only a deletion writes that name into a
--   match file, and a restore takes it back out); with two or more it files the line unlinked (two candidates, nobody).
--   Its persona backfill (learnPersonas) is refused by the guard and logged, never thrown. Revisit if games of deleted
--   members ever need filing again.

-- NETWORK VALUES: the one-account check (v5.32, Rule 1.1) keeps coded network values per member in network_marks, and its
--   sweep deletes only those of an account whose profiles row is gone. A deleted record keeps its row, so the delete door
--   erases them itself (after the sessions), and a restore does not bring them back. This closes the v5.32 record's
--   shortcut about a deletion that keeps the row; the Privacy page's "Deletion removes ... coded network values" holds.
-- REHEARSED twice on production, each in one transaction rolled back by a closing raise: results in
--   sql/2026-12-11-member-delete-v533.rehearsal.sql. Built as v5.31, renumbered v5.33 when the Season page fix (v5.31) and
--   the one-account check (v5.32) shipped first; a renumber changes only version labels.

set local lock_timeout = '5s';   -- profiles is altered below: never queue the site's reads behind a long wait for the lock

/* 1. The deleted mark. Column SELECT for the site's reads (s2_league is INVOKER). anon and authenticated hold table-level
      UPDATE on profiles, so the column is writable through the API; guard_profile_role (part 12) refuses every writer but the
      two doors */
alter table public.profiles add column if not exists deleted_at timestamptz;
grant select (deleted_at) on public.profiles to anon, authenticated;

/* 2. One live member per name. Every deleted record is named "Former member", so the name is unique among live members only.
      handle_new_user still catches unique_violation from the partial index */
create unique index if not exists profiles_gamertag_live_key on public.profiles (gamertag) where deleted_at is null;
alter table public.profiles drop constraint if exists profiles_gamertag_key;

/* 3. The deletion record. No client grants: the snapshot holds everything that was erased, for the 30-day restore, and
      kept_ea_id is the hidden half of a banned member's ban */
create table if not exists public.member_deletions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id),
  deleted_at timestamptz not null default now(),
  deleted_by uuid references public.profiles(id),
  reason text not null,
  was_banned boolean not null,
  kept_discord_id text,
  kept_ea_id text,
  snapshot jsonb,
  restore_until timestamptz not null,
  restored_at timestamptz,
  restored_by uuid references public.profiles(id),
  restore_reason text,
  purged_at timestamptz
);
create unique index if not exists member_deletions_open_key on public.member_deletions (profile_id) where restored_at is null;
alter table public.member_deletions enable row level security;
revoke all on public.member_deletions from public, anon, authenticated;

/* 4. A name as a whole word becomes "Former member". Another member's longer name that contains it (p_keep) is masked first,
      so deleting "Placeholder" leaves "The Placeholder Two" alone */
create or replace function public._former_member_text(p_text text, p_names text[], p_keep text[])
returns text
language plpgsql
immutable
set search_path to ''
as $fn$
declare v text := p_text; i int; n text;
begin
  if v is null or coalesce(cardinality(p_names), 0) = 0 then return v; end if;
  for i in 1 .. coalesce(cardinality(p_keep), 0) loop
    v := replace(v, p_keep[i], chr(1) || i::text || chr(2));
  end loop;
  foreach n in array p_names loop
    v := regexp_replace(v, '(^|[^[:alnum:]_])' || regexp_replace(n, '([.^$*+?()[\]{}|\\-])', '\\\1', 'g') || '(?=[^[:alnum:]_]|$)',
                        '\1Former member', 'g');
  end loop;
  for i in 1 .. coalesce(cardinality(p_keep), 0) loop
    v := replace(v, chr(1) || i::text || chr(2), p_keep[i]);
  end loop;
  return v;
end
$fn$;
revoke all on function public._former_member_text(text, text[], text[]) from public, anon, authenticated;

/* 5. The delete door */
create or replace function public.office_delete_member(p_profile uuid, p_reason text, p_confirm text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  pr public.profiles;
  au record;
  r record;
  c record;
  k text;
  n int;
  v_why text := btrim(coalesce(p_reason, ''));
  v_name text;
  v_banned boolean;
  v_discord text;
  v_personas text[];
  v_names text[];
  v_prose text[];
  v_bold text[];
  v_keep text[];
  v_shared text[];
  v_new text;
  v_new2 text;
  v_new3 text;
  v_pl jsonb;
  v_msg text;
  v_rows jsonb := '{}'::jsonb;
  v_rm jsonb := '{}'::jsonb;
  v_text jsonb := '[]'::jsonb;
  v_tx jsonb := '{}'::jsonb;
  v_ea jsonb := '[]'::jsonb;
  v_lines jsonb;
  v_drop jsonb;
  v_discord_pre text;
  v_cases jsonb := '[]'::jsonb;
  v_lobbies jsonb := '[]'::jsonb;
  v_files int;
  v_pick jsonb;
  v_ids uuid[];
  v_until timestamptz := now() + interval '30 days';
  /* every column that points at a member, by what a deletion does with it. A new one makes this door refuse until it is
     sorted here (fail loud: a new table of private data must not be kept by accident) */
  v_erase constant text[] := array['availability.profile_id', 'availability_nudges.profile_id',
    'committee_applications.profile_id', 'direct_messages.sender_id', 'discord_dms.profile_id', 'draft_boards.profile_id',
    'forum_posts.author_id', 'forum_threads.author_id', 'guild_departures.profile_id', 'management_applications.nominee_id',
    'market_boards.profile_id', 'notifications.profile_id', 'owner_applications.profile_id', 'role_conflict_exemptions.profile_id',
    'season_registrations.profile_id', 'season_survey_responses.profile_id', 'staff_applications.profile_id'];
  v_unlink constant text[] := array['guild_members.profile_id'];
  /* the private rows deleted by profile, in delete order */
  v_plain constant text[] := array['owner_applications.profile_id', 'staff_applications.profile_id', 'committee_applications.profile_id',
    'management_applications.nominee_id', 'season_registrations.profile_id', 'season_registration_removals.profile_id',
    'availability.profile_id', 'availability_nudges.profile_id', 'notifications.profile_id', 'discord_dms.profile_id',
    'draft_boards.profile_id', 'market_boards.profile_id', 'season_survey_responses.profile_id', 'forum_posts.author_id',
    'forum_threads.author_id', 'role_conflict_exemptions.profile_id'];
  v_history constant text[] := array['abandonment_watch.profile_id', 'abandonment_watch.reported_by', 'abandonment_watch.ruled_by',
    'action_messages.author_id', 'action_messages.deleted_by', 'action_requests.assigned_to', 'action_requests.profile_id',
    'action_requests.target_profile_id', 'application_ballots.voter_id', 'application_messages.deleted_by',
    'application_messages.sender_id',
    'award_ballots.profile_id', 'award_ballots.voter_id', 'awards.profile_id', 'ban_events.profile_id',
    'committee_applications.decided_by', 'committees.manager_profile_id', 'contract_offers.from_profile_id',
    'contract_offers.player_id', 'contracts.profile_id', 'direct_messages.deleted_by', 'direct_messages.recipient_id',
    'draft_picks.player_id', 'ea_lookups.requested_by', 'forum_posts.deleted_by', 'forum_threads.deleted_by',
    'game_club_substitutions.created_by', 'game_lineups.center', 'game_lineups.goalie', 'game_lineups.ld', 'game_lineups.lw',
    'game_lineups.rd', 'game_lineups.rw', 'game_stats.profile_id', 'game_vetoes.updated_by', 'gp_credits.granted_by',
    'gp_credits.profile_id', 'lineups.center', 'lineups.goalie', 'lineups.ld', 'lineups.lw', 'lineups.rd', 'lineups.rw',
    'lineups.updated_by', 'management_applications.submitted_by', 'management_bans.created_by', 'management_bans.lifted_by',
    'management_bans.profile_id', 'market_lots.profile_id', 'market_pool_requests.profile_id', 'market_waivers.profile_id',
    'member_deletions.deleted_by', 'member_deletions.profile_id', 'member_deletions.restored_by', 'message_history.changed_by',
    'owner_applications.awarded_by', 'owner_applications.decided_by', 'pickup_stats.profile_id',
    'player_position_overalls.profile_id', 'random_assignments.profile_id',
    'roster_departure_notices.profile_id', 'roster_spot_removals.profile_id', 'roster_spot_removals.removed_by',
    'roster_spots.profile_id', 'signup_departure_notices.profile_id', 'staff_applications.decided_by', 'staff_tasks.assignee',
    'staff_vote_ballots.voter_id', 'staff_votes.created_by', 'stat_credit_withdrawals.created_by',
    'stat_credit_withdrawals.profile_id', 'suspension_buyouts.profile_id', 'suspension_requests.decided_by',
    'suspension_requests.filed_by', 'suspension_requests.profile_id', 'suspensions.created_by', 'suspensions.profile_id',
    'team_game_line_plan.updated_by', 'team_line_plan.updated_by', 'team_lines.center', 'team_lines.goalie', 'team_lines.ld',
    'team_lines.lw', 'team_lines.rd', 'team_lines.rw', 'team_lines.updated_by', 'team_mgmt_moves.decided_by',
    'team_mgmt_moves.requested_by', 'team_mgmt_policy.updated_by', 'teams.agm_profile_id', 'teams.gm_profile_id',
    'teams.owner_profile_id', 'trades.from_profile_id', 'weekly_cap_exceptions.granted_by', 'weekly_cap_exceptions.profile_id'];
begin
  /* v5.33: a commissioner only (is_commissioner() reads the ban, v4.97) */
  if not public.is_commissioner() then
    raise exception 'Only a commissioner deletes a member''s account (Rule 1.1).' using errcode = '42501';
  end if;
  if v_why !~ '\S' or length(v_why) < 5 then
    raise exception 'Write why the account is deleted. It is kept on the league''s audit record.' using errcode = '22023';
  end if;
  if length(v_why) > 500 then raise exception 'Keep the reason under 500 characters.' using errcode = '22023'; end if;
  select * into pr from public.profiles where id = p_profile for update;
  if pr.id is null then raise exception 'No member with that id.' using errcode = 'P0002'; end if;
  if pr.deleted_at is not null then raise exception 'This member''s account was already deleted.' using errcode = '55000'; end if;
  if pr.id = (select auth.uid()) then
    raise exception 'A commissioner cannot delete their own account.' using errcode = '42501';
  end if;
  if btrim(coalesce(p_confirm, '')) = '' or btrim(coalesce(p_confirm, '')) is distinct from btrim(coalesce(pr.gamertag, '')) then
    raise exception 'Type the member''s name exactly as shown to confirm.' using errcode = '22023';
  end if;
  v_name := pr.gamertag;
  v_banned := coalesce(pr.banned, false);
  v_discord_pre := coalesce(nullif(btrim(coalesce(pr.discord_id, '')), ''),
                            (select nullif(btrim(coalesce(u.raw_user_meta_data ->> 'provider_id', '')), '') from auth.users u where u.id = pr.id));

  /* what a deletion must not cut short: the member leaves it through its own door first, which tells whoever it should */
  if pr.role in ('commissioner', 'staff') or coalesce(pr.is_admin, false) or coalesce(cardinality(pr.departments), 0) > 0 then
    raise exception '% is in the league office. Remove them from the office before deleting the account (Rule 1.1).', v_name using errcode = '55000';
  end if;
  select string_agg(t.name, ', ' order by t.name) into v_msg from public.teams t
   where pr.id = any (array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]);
  if v_msg is not null then
    raise exception '% holds a front-office seat (%). End the seat first (Rule 1.1).', v_name, v_msg using errcode = '55000';
  end if;
  if exists (select 1 from public.committees cm where cm.manager_profile_id = pr.id) then
    raise exception '% manages a league committee. Name another manager first (Rule 1.1).', v_name using errcode = '55000';
  end if;
  select string_agg(distinct coalesce(t.name, 'a club') || ', Season ' || s.number, '; ') into v_msg
    from public.roster_spots rs join public.seasons s on s.id = rs.season_id left join public.teams t on t.id = rs.team_id
   where rs.profile_id = pr.id and s.status <> 'complete';
  if v_msg is not null then
    raise exception '% is on a roster (%). Remove them from the roster first (Rule 1.1).', v_name, v_msg using errcode = '55000';
  end if;
  select string_agg(distinct 'Season ' || s.number, ', ') into v_msg
    from public.season_registrations sr join public.seasons s on s.id = sr.season_id
   where sr.profile_id = pr.id and s.status <> 'complete' and sr.status <> 'declined';   /* a declined sign-up is no sign-up (review 2026-12-11) */
  if v_msg is not null then
    raise exception '% is signed up for %. Withdraw the sign-up first (Rule 1.1).', v_name, v_msg using errcode = '55000';
  end if;
  if exists (select 1 from public.market_lots m where m.profile_id = pr.id and m.state in ('open', 'running'))
     or exists (select 1 from public.market_waivers m join public.seasons s on s.id = m.season_id where m.profile_id = pr.id and s.status <> 'complete')
     or exists (select 1 from public.market_pool_requests m join public.seasons s on s.id = m.season_id where m.profile_id = pr.id and s.status <> 'complete')
     or exists (select 1 from public.contract_offers o where o.player_id = pr.id and o.status in ('pending', 'countered')) then
    raise exception '% is in this season''s market (a lot, a waiver, a pool request or a contract offer). Settle it first (Rule 1.1).', v_name using errcode = '55000';
  end if;
  if exists (select 1 from public.owner_applications a where a.profile_id = pr.id and a.status = 'pending')
     or exists (select 1 from public.staff_applications a where a.profile_id = pr.id and a.status = 'pending')
     or exists (select 1 from public.committee_applications a where a.profile_id = pr.id and a.status = 'pending')
     or exists (select 1 from public.management_applications a where a.nominee_id = pr.id and a.status = 'pending') then
    raise exception '% has an application waiting for a decision. Decide it or have it withdrawn first (Rule 1.1).', v_name using errcode = '55000';
  end if;
  if exists (select 1 from public.action_requests a where a.status in ('open', 'reviewing', 'acknowledged') and pr.id in (a.profile_id, a.target_profile_id)) then
    raise exception '% has an open case in the Action Center. Decide it first (Rule 1.1).', v_name using errcode = '55000';
  end if;
  /* a suspension request about the member waits for a decision too: "another unsettled league matter" (review 2026-12-11) */
  if exists (select 1 from public.suspension_requests q where q.profile_id = pr.id and q.status = 'pending') then
    raise exception '% has a suspension request waiting for a decision. Decide it or have it withdrawn first (Rule 1.1).', v_name using errcode = '55000';
  end if;
  /* a running suspension, by the one definition (suspension_running_at): a warning is not one, nor a suspension that has run
     out but is not yet marked served; an unserved games suspension still is (review 2026-12-11) */
  if not v_banned and (exists (select 1 from public.suspensions x where x.profile_id = pr.id and public.suspension_running_at(x, now()))
                       or exists (select 1 from public.management_bans b where b.profile_id = pr.id and b.lifted_at is null)) then
    raise exception '% is serving a suspension or a management ban. Delete the account after it ends, or expel the member first so the ban is kept (Rule 1.1).', v_name using errcode = '55000';
  end if;
  if exists (select 1 from public.suspension_buyouts b where b.profile_id = pr.id and b.redeemed_at is null) then
    raise exception '% has a buy-out that has not been settled (Rule 7.2). Settle it before deleting the account.', v_name using errcode = '55000';
  end if;
  if v_discord_pre is not null and exists (select 1 from public.lfg_lobbies l where l.status not in ('closed', 'cancelled', 'expired')
                                              and strpos(l.state::text, '"' || v_discord_pre || '"') > 0) then
    raise exception '% is in a Drop-In lobby that has not finished. Delete the account once the lobby closes (Rule 1.1).', v_name using errcode = '55000';
  end if;
  for r in
    select format('%s.%s', cl.relname, a.attname) as fk
      from pg_constraint kc join pg_class cl on cl.oid = kc.conrelid
      join pg_namespace ns on ns.oid = cl.relnamespace and ns.nspname = 'public'
      join pg_attribute a on a.attrelid = kc.conrelid and a.attnum = any (kc.conkey)
     where kc.contype = 'f' and kc.confrelid = 'public.profiles'::regclass
       /* v5.33: the profile's own columns are the tombstone update's below, not another table's link to the member, and
          a link from one profile to another (who banned whom) stays as history on the other record. Leaving profiles
          out also keeps the ban grounds' column names out of this door's text: the grant audit reads them as a sign that
          a function hands the grounds out, and this one never does */
       and kc.conrelid <> 'public.profiles'::regclass
  loop
    if not (r.fk = any (v_erase || v_unlink || v_history)) then
      raise exception 'office_delete_member: % points at a member and has no rule in this door yet. Nothing was deleted.', r.fk;
    end if;
  end loop;

  /* what identifies them, read before anything changes */
  select u.email, u.phone, u.raw_user_meta_data, u.raw_app_meta_data, u.banned_until into au from auth.users u where u.id = pr.id;
  v_discord := coalesce(nullif(btrim(coalesce(pr.discord_id, '')), ''), nullif(btrim(coalesce(au.raw_user_meta_data ->> 'provider_id', '')), ''));
  select coalesce(array_agg(distinct x), '{}') into v_personas from (
    select nullif(btrim(coalesce(pr.ea_player_id, '')), '') as x
    union all select nullif(btrim(coalesce(gs.ea_player_id, '')), '') from public.game_stats gs where gs.profile_id = pr.id
    union all select nullif(btrim(coalesce(ps.ea_player_id, '')), '') from public.pickup_stats ps where ps.profile_id = pr.id) s
   where x is not null;
  v_names := array(select d.x from (
      select distinct btrim(y) as x from unnest(array[pr.gamertag, pr.display_name, pr.ea_id]
        || array(select gs.skater_name from public.game_stats gs where gs.profile_id = pr.id)
        || array(select ps.skater_name from public.pickup_stats ps where ps.profile_id = pr.id)) y
       where nullif(btrim(coalesce(y, '')), '') is not null and btrim(y) <> 'Former member') d
    order by length(d.x) desc, d.x);
  /* a name another live member also goes by (their name or display name) cannot be told apart in league text, so it is left
     alone there and counted; the member's own name is unique among live members, so it is never one of these */
  v_shared := array(select x from unnest(v_names) x where exists (select 1 from public.profiles o where o.id <> pr.id and o.deleted_at is null
                                                                     and (o.gamertag = x or o.display_name = x)));
  v_names := array(select x from unnest(v_names) x where not (x = any (v_shared)) order by length(x) desc, x);
  v_prose := array(select x from unnest(v_names) x where length(x) >= 3);
  v_bold := array(select '<b>' || x || '</b>' from unnest(v_names) x
                  union select '<b>' || replace(replace(replace(x, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</b>' from unnest(v_names) x);
  v_keep := array(select d.g from (
      select distinct o.gamertag as g from public.profiles o
       where o.id <> pr.id and o.deleted_at is null and o.gamertag is not null
         and exists (select 1 from unnest(v_prose) x where o.gamertag <> x and strpos(o.gamertag, x) > 0)) d
    order by length(d.g) desc, d.g) || array['Former member'];

  perform set_config('app.member_delete', 'on', true);

  /* private rows: each table's rows go into the snapshot, then go (office_restore_member puts the quiet ones back) */
  select coalesce(array_agg(id), '{}') into v_ids from public.direct_messages where sender_id = pr.id;
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_pick from public.message_history x where x.source = 'direct' and x.message_id = any (v_ids);
  v_rows := v_rows || jsonb_build_object('message_history', v_pick);
  delete from public.message_history where source = 'direct' and message_id = any (v_ids);
  get diagnostics n = row_count; v_rm := v_rm || jsonb_build_object('message_history', n);
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_pick from public.direct_messages x where x.sender_id = pr.id;
  v_rows := v_rows || jsonb_build_object('direct_messages', v_pick);
  delete from public.direct_messages where sender_id = pr.id;
  get diagnostics n = row_count; v_rm := v_rm || jsonb_build_object('direct_messages', n);

  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_pick from public.application_messages x
   where (x.app_type = 'owner' and x.application_id in (select a.id from public.owner_applications a where a.profile_id = pr.id))
      or (x.app_type = 'staff' and x.application_id in (select a.id from public.staff_applications a where a.profile_id = pr.id))
      or (x.app_type = 'management' and x.application_id in (select a.id from public.management_applications a where a.nominee_id = pr.id));
  v_rows := v_rows || jsonb_build_object('application_messages', v_pick);
  delete from public.application_messages x
   where (x.app_type = 'owner' and x.application_id in (select a.id from public.owner_applications a where a.profile_id = pr.id))
      or (x.app_type = 'staff' and x.application_id in (select a.id from public.staff_applications a where a.profile_id = pr.id))
      or (x.app_type = 'management' and x.application_id in (select a.id from public.management_applications a where a.nominee_id = pr.id));
  get diagnostics n = row_count; v_rm := v_rm || jsonb_build_object('application_messages', n);

  /* the rest, one table at a time, in this order (owner applications before sign-ups: owner_app_follows_signup_trg then finds
     nothing to follow) */
  foreach k in array v_plain loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from public.%I x where x.%I = $1', split_part(k, '.', 1), split_part(k, '.', 2))
      into v_pick using pr.id;
    v_rows := v_rows || jsonb_build_object(split_part(k, '.', 1), v_pick);
    execute format('delete from public.%I where %I = $1', split_part(k, '.', 1), split_part(k, '.', 2)) using pr.id;
    get diagnostics n = row_count; v_rm := v_rm || jsonb_build_object(split_part(k, '.', 1), n);
  end loop;
  /* the server's own records of them: the departure log goes; the member row goes once they are gone from the server, and
     loses its link while they are still in it (discord-sync then treats them as any unlinked member, Not Signed In) */
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_pick from public.guild_departures x
   where x.profile_id = pr.id or (v_discord is not null and x.discord_id = v_discord);
  v_rows := v_rows || jsonb_build_object('guild_departures', v_pick);
  delete from public.guild_departures where profile_id = pr.id or (v_discord is not null and discord_id = v_discord);
  get diagnostics n = row_count; v_rm := v_rm || jsonb_build_object('guild_departures', n);
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_pick from public.guild_members x
   where x.profile_id = pr.id or (v_discord is not null and x.discord_id = v_discord);
  v_rows := v_rows || jsonb_build_object('guild_members', v_pick);
  delete from public.guild_members where not present and (profile_id = pr.id or (v_discord is not null and discord_id = v_discord));
  get diagnostics n = row_count; v_rm := v_rm || jsonb_build_object('guild_members', n);
  update public.guild_members set profile_id = null where profile_id = pr.id;
  /* the welcome ledger: a returning person is a new member and is welcomed as one. Only once they are gone from the server,
     as with the member row: discord-welcome's sweep greets every member the ledger lacks, so taking the row of a member
     still in the server would welcome them again, with a ping (review 2026-12-11) */
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_pick from public.welcomed_members x where v_discord is not null and x.discord_id = v_discord
     and not exists (select 1 from public.guild_members g where g.discord_id = v_discord and g.present);
  v_rows := v_rows || jsonb_build_object('welcomed_members', v_pick);
  delete from public.welcomed_members where v_discord is not null and discord_id = v_discord
     and not exists (select 1 from public.guild_members g where g.discord_id = v_discord and g.present);
  get diagnostics n = row_count; v_rm := v_rm || jsonb_build_object('welcomed_members', n);
  /* their cases stay with the office (Rule 7.5), without the EA ID and console details an EA ID change request carried */
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'ea', a.requested_ea_id, 'pg', a.requested_platform_gamertag, 'pf', a.requested_platform)), '[]')
    into v_cases from public.action_requests a
   where a.profile_id = pr.id and (a.requested_ea_id is not null or a.requested_platform_gamertag is not null or a.requested_platform is not null);
  update public.action_requests set requested_ea_id = null, requested_platform_gamertag = null, requested_platform = null
   where profile_id = pr.id and (requested_ea_id is not null or requested_platform_gamertag is not null or requested_platform is not null);
  get diagnostics n = row_count; v_rm := v_rm || jsonb_build_object('case_ea_details', n);
  /* Drop-In lobby records: their Discord account number becomes former-member and their signed-up name Former member */
  if v_discord is not null then
    for r in select l.id, l.state from public.lfg_lobbies l where strpos(l.state::text, '"' || v_discord || '"') > 0 loop
      v_pl := replace(r.state::text, '"' || v_discord || '"', '"former-member"')::jsonb;
      if jsonb_typeof(v_pl -> 'signups') = 'array' then
        v_pl := jsonb_set(v_pl, '{signups}', (select coalesce(jsonb_agg(case when e ->> 'id' = 'former-member' then e || '{"name": "Former member"}'::jsonb else e end order by o), '[]'::jsonb)
                                               from jsonb_array_elements(v_pl -> 'signups') with ordinality x(e, o)));
      end if;
      v_lobbies := v_lobbies || jsonb_build_object('id', r.id, 'old', r.state, 'new', v_pl);
      update public.lfg_lobbies set state = v_pl where id = r.id;
    end loop;
  end if;
  v_rm := v_rm || jsonb_build_object('drop_in_lobbies', jsonb_array_length(v_lobbies));
  /* shortcut: a file attached to a direct message they sent stays in Storage (Storage refuses deletes from SQL,
     protect_objects_delete); the message row that pointed at it is gone, so nothing serves it. None exist (2026-12-11:
     dm-media holds 0 objects); if attachments start being used, remove these through the Storage API */
  select count(*) into v_files from storage.objects o where o.bucket_id = 'dm-media' and (o.owner = pr.id or o.owner_id = pr.id::text);
  v_rm := v_rm || jsonb_build_object('files_left_in_storage', v_files);

  /* league-written text: the bold name in transactions, the whole-word name in news, club notices and site notices */
  for r in select t.id, t.description from public.transactions t where exists (select 1 from unnest(v_bold) b where strpos(t.description, b) > 0) loop
    v_new := r.description;
    foreach k in array v_bold loop v_new := replace(v_new, k, '<b>Former member</b>'); end loop;
    if v_new is distinct from r.description then
      update public.transactions set description = v_new where id = r.id;
      v_text := v_text || jsonb_build_object('t', 'transactions', 'id', r.id, 'c', 'description', 'old', r.description, 'new', v_new);
    end if;
  end loop;
  for r in select x.id, x.title, x.body, x.author from public.news x
            where x.author = any (v_names)
               or exists (select 1 from unnest(v_prose) y where strpos(x.title, y) > 0 or strpos(coalesce(x.body, ''), y) > 0) loop
    v_new := public._former_member_text(r.title, v_prose, v_keep);
    v_new2 := public._former_member_text(r.body, v_prose, v_keep);
    v_new3 := case when r.author = any (v_names) then 'Former member' else r.author end;
    if v_new is distinct from r.title then
      v_text := v_text || jsonb_build_object('t', 'news', 'id', r.id, 'c', 'title', 'old', r.title, 'new', v_new);
    end if;
    if v_new2 is distinct from r.body then
      v_text := v_text || jsonb_build_object('t', 'news', 'id', r.id, 'c', 'body', 'old', r.body, 'new', v_new2);
    end if;
    if v_new3 is distinct from r.author then
      v_text := v_text || jsonb_build_object('t', 'news', 'id', r.id, 'c', 'author', 'old', r.author, 'new', v_new3);
    end if;
    if v_new is distinct from r.title or v_new2 is distinct from r.body or v_new3 is distinct from r.author then
      update public.news set title = v_new, body = v_new2, author = v_new3 where id = r.id;
    end if;
  end loop;
  for r in select x.id, x.title, x.body from public.club_notices x
            where exists (select 1 from unnest(v_prose) y where strpos(x.title, y) > 0 or strpos(coalesce(x.body, ''), y) > 0) loop
    v_new := public._former_member_text(r.title, v_prose, v_keep);
    v_new2 := public._former_member_text(r.body, v_prose, v_keep);
    if v_new is distinct from r.title then
      v_text := v_text || jsonb_build_object('t', 'club_notices', 'id', r.id, 'c', 'title', 'old', r.title, 'new', v_new);
    end if;
    if v_new2 is distinct from r.body then
      v_text := v_text || jsonb_build_object('t', 'club_notices', 'id', r.id, 'c', 'body', 'old', r.body, 'new', v_new2);
    end if;
    if v_new is distinct from r.title or v_new2 is distinct from r.body then
      update public.club_notices set title = v_new, body = v_new2 where id = r.id;
    end if;
  end loop;
  for r in select x.id, x.title, x.body from public.notifications x
            where exists (select 1 from unnest(v_prose) y where strpos(coalesce(x.title, ''), y) > 0 or strpos(coalesce(x.body, ''), y) > 0) loop
    v_new := public._former_member_text(r.title, v_prose, v_keep);
    v_new2 := public._former_member_text(r.body, v_prose, v_keep);
    if v_new is distinct from r.title then
      v_text := v_text || jsonb_build_object('t', 'notifications', 'id', r.id, 'c', 'title', 'old', r.title, 'new', v_new);
    end if;
    if v_new2 is distinct from r.body then
      v_text := v_text || jsonb_build_object('t', 'notifications', 'id', r.id, 'c', 'body', 'old', r.body, 'new', v_new2);
    end if;
    if v_new is distinct from r.title or v_new2 is distinct from r.body then
      update public.notifications set title = v_new, body = v_new2 where id = r.id;
    end if;
  end loop;
  select coalesce(jsonb_object_agg(t, cnt), '{}') into v_tx from (
    select e ->> 't' as t, count(distinct e ->> 'id') as cnt from jsonb_array_elements(v_text) e group by 1) z;

  /* box score lines: the name on every line credited to them, and the persona number on those lines; a line of theirs the
     office withdrew (Rule 6.3, no credit) keeps its persona number, which is what keeps it withdrawn */
  select coalesce(jsonb_agg(jsonb_build_object('id', gs.id, 'n', gs.skater_name, 'e', gs.ea_player_id)), '[]') into v_lines
    from public.game_stats gs where gs.profile_id = pr.id or (gs.profile_id is null and gs.ea_player_id = any (v_personas));
  update public.game_stats set skater_name = 'Former member', ea_player_id = null where profile_id = pr.id;
  get diagnostics n = row_count; v_rm := v_rm || jsonb_build_object('box_score_lines', n);
  update public.game_stats set skater_name = 'Former member' where profile_id is null and ea_player_id = any (v_personas);
  get diagnostics n = row_count; v_rm := v_rm || jsonb_build_object('withdrawn_lines', n);
  select coalesce(jsonb_agg(jsonb_build_object('id', ps.id, 'n', ps.skater_name, 'e', ps.ea_player_id)), '[]') into v_drop
    from public.pickup_stats ps where ps.profile_id = pr.id or (ps.profile_id is null and ps.ea_player_id = any (v_personas));
  update public.pickup_stats set skater_name = 'Former member', ea_player_id = null where profile_id = pr.id;
  get diagnostics n = row_count; v_rm := v_rm || jsonb_build_object('drop_in_lines', n);
  update public.pickup_stats set skater_name = 'Former member' where profile_id is null and ea_player_id = any (v_personas);
  /* the raw match files: players -> club id -> persona number -> playername */
  if cardinality(v_personas) > 0 then
    for r in select l.ea_match_id, l.payload from public.ea_ingest_log l
              where jsonb_typeof(l.payload -> 'players') = 'object'
                and exists (select 1 from jsonb_each(l.payload -> 'players') e where jsonb_typeof(e.value) = 'object' and e.value ?| v_personas) loop
      v_pl := r.payload;
      for c in select e.key from jsonb_each(r.payload -> 'players') e where jsonb_typeof(e.value) = 'object' loop
        foreach k in array v_personas loop
          if jsonb_typeof(r.payload -> 'players' -> c.key -> k) = 'object' and (r.payload -> 'players' -> c.key -> k) ? 'playername' then
            v_ea := v_ea || jsonb_build_object('m', r.ea_match_id, 'club', c.key, 'p', k, 'old', r.payload -> 'players' -> c.key -> k -> 'playername');
            v_pl := jsonb_set(v_pl, array['players', c.key, k, 'playername'], to_jsonb('Former member'::text));
          end if;
        end loop;
      end loop;
      if v_pl is distinct from r.payload then update public.ea_ingest_log set payload = v_pl where ea_match_id = r.ea_match_id; end if;
    end loop;
  end if;
  v_rm := v_rm || jsonb_build_object('match_files', (select count(distinct e ->> 'm') from jsonb_array_elements(v_ea) e));

  /* the profile becomes the anonymous record. role, the ban fields and the rating stay: they are the record's, not the person's */
  update public.profiles
     set gamertag = 'Former member', display_name = null, avatar_url = null, discord_id = null, discord_username = null,
         twitch = null, live = false, ea_id = null, ea_player_id = null, platform = null, platform_gamertag = null,
         jersey_number = null, timezone = null, preferred_server = null, in_guild = false, deleted_at = now()
   where id = pr.id;

  /* the sign-in account. Banned: the Discord ID stays in the private metadata (discord_links reads it, so the Discord ban
     holds) and the login stays tied to this blocked account. Not banned: the login link goes, so the same Discord account
     signing in again is a new member. GoTrue cannot read 'infinity', so the block runs to the year 2999 */
  update auth.users
     set email = null, phone = null,
         raw_user_meta_data = case when v_banned and v_discord is not null then jsonb_build_object('provider_id', v_discord, 'sub', v_discord) else '{}'::jsonb end,
         raw_app_meta_data = case when v_banned then jsonb_strip_nulls(jsonb_build_object('provider', au.raw_app_meta_data -> 'provider', 'providers', au.raw_app_meta_data -> 'providers')) else '{}'::jsonb end,
         banned_until = '2999-12-31 00:00:00+00'
   where id = pr.id;
  delete from auth.refresh_tokens where user_id = pr.id::text;
  delete from auth.sessions where user_id = pr.id;
  /* v5.33: the coded network values of the one-account check (v5.32, Rule 1.1) go with the sessions they were read from.
     The Privacy page promises "Deletion removes ... coded network values", and the check's sweep deletes only the values
     of an account whose profiles row is gone, which a deleted record keeps. Not kept for a restore: a restored member's
     values are recorded again at their next visit */
  delete from public.network_marks where profile_id = pr.id;
  get diagnostics n = row_count; v_rm := v_rm || jsonb_build_object('network_marks', n);
  delete from auth.mfa_factors where user_id = pr.id;
  delete from auth.mfa_recovery_code_sets where user_id = pr.id;
  delete from auth.one_time_tokens where user_id = pr.id;
  delete from auth.flow_state where user_id = pr.id;     -- holds the Discord sign-in tokens of an unfinished login
  delete from auth.webauthn_credentials where user_id = pr.id;
  delete from auth.webauthn_challenges where user_id = pr.id;
  delete from auth.oauth_consents where user_id = pr.id;
  delete from auth.oauth_authorizations where user_id = pr.id;
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'provider_id', i.provider_id, 'provider', i.provider, 'identity_data', i.identity_data,
           'last_sign_in_at', i.last_sign_in_at, 'created_at', i.created_at, 'updated_at', i.updated_at)), '[]')
    into v_pick from auth.identities i where i.user_id = pr.id;
  if v_banned then
    update auth.identities set identity_data = jsonb_build_object('sub', provider_id, 'provider_id', provider_id) where user_id = pr.id;
  else
    delete from auth.identities where user_id = pr.id;
  end if;

  /* deleted_at from the clock, not the transaction's start: restores go newest first, so two deletions need an order even
     inside one transaction (review 2026-12-11) */
  insert into public.member_deletions (profile_id, deleted_at, deleted_by, reason, was_banned, kept_discord_id, kept_ea_id, snapshot, restore_until)
  values (pr.id, clock_timestamp(), (select auth.uid()), v_why, v_banned,
          case when v_banned then v_discord end, case when v_banned then nullif(btrim(coalesce(pr.ea_id, '')), '') end,
          jsonb_build_object('profile', to_jsonb(pr), 'discord_id', v_discord,
            'auth', jsonb_build_object('email', au.email, 'phone', au.phone, 'meta', au.raw_user_meta_data, 'app', au.raw_app_meta_data,
                                       'banned_until', au.banned_until),
            'identities', v_pick, 'lines', v_lines, 'pickup', v_drop, 'ea', v_ea, 'text', v_text, 'rows', v_rows,
            'cases', v_cases, 'lobbies', v_lobbies),
          v_until);

  insert into public.admin_audit (actor, action, target_type, target_id, detail)
  values ((select auth.uid()), 'member_deleted', 'profile', pr.id::text,
          jsonb_build_object('reason', v_why, 'banned', v_banned, 'removed', v_rm, 'text_changed', v_tx,
                             'names_shared_with_others', coalesce(cardinality(v_shared), 0),
                             'ea_identity', case when v_banned then 'kept privately for the ban' else 'erased' end,
                             'restore_until', v_until));
  perform set_config('app.member_delete', '', true);
  return jsonb_build_object('id', pr.id, 'name', v_name, 'banned', v_banned, 'removed', v_rm, 'text_changed', v_tx,
                            'names_shared_with_others', coalesce(cardinality(v_shared), 0), 'restore_until', v_until);
end
$fn$;
revoke all on function public.office_delete_member(uuid, text, text) from public, anon, authenticated;
grant execute on function public.office_delete_member(uuid, text, text) to authenticated;

/* 6. The undo, for 30 days. It puts back who the member is (the name, the Discord link, the EA details, the console and the
      sign-in) and their name on box score lines, match files and the text the delete changed. It refuses when the person has
      signed in again since, because a second account now holds their login, Discord ID or EA details: those two accounts
      are merged, not doubled */
create or replace function public.office_restore_member(p_profile uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  d public.member_deletions;
  s jsonb;
  sp jsonb;
  r record;
  n int;
  v_why text := btrim(coalesce(p_reason, ''));
  v_tag text;
  v_text int := 0;
  v_text_since int := 0;
  v_first text;
  t text;
  v_back jsonb := '{}'::jsonb;
  v_kept jsonb := '{}'::jsonb;
  /* the private rows put back as they were. None has an insert trigger that posts, notifies or changes roles; forum_posts'
     only touches its thread's last-activity time, and direct_messages' clears the edit marks, which are put back below */
  v_quiet constant text[] := array['notifications', 'draft_boards', 'market_boards', 'season_survey_responses', 'forum_threads',
    'forum_posts', 'guild_departures', 'availability_nudges', 'role_conflict_exemptions', 'welcomed_members', 'direct_messages',
    'message_history'];
  /* kept in the deletion record until the purge and put back by hand on request: each has an insert trigger that posts to
     Discord, notifies, sends a DM again or strips Discord roles */
  v_loud constant text[] := array['season_registrations', 'season_registration_removals', 'availability', 'owner_applications',
    'staff_applications', 'committee_applications', 'management_applications', 'application_messages', 'discord_dms'];
begin
  if not public.is_commissioner() then
    raise exception 'Only a commissioner restores a deleted account (Rule 1.1).' using errcode = '42501';
  end if;
  if v_why !~ '\S' or length(v_why) < 5 then
    raise exception 'Write why the account is restored. It is kept on the league''s audit record.' using errcode = '22023';
  end if;
  if length(v_why) > 500 then raise exception 'Keep the reason under 500 characters.' using errcode = '22023'; end if;
  select * into d from public.member_deletions where profile_id = p_profile and restored_at is null for update;
  if d.id is null then raise exception 'That account has no deletion to undo.' using errcode = 'P0002'; end if;
  if d.snapshot is null or d.restore_until < now() then
    raise exception 'The 30 days to restore this account have passed (Rule 1.1).' using errcode = '55000';
  end if;
  perform 1 from public.profiles where id = p_profile for update;
  s := d.snapshot; sp := s -> 'profile';
  if exists (select 1 from public.profiles x where x.id <> p_profile and x.deleted_at is null
              and ((nullif(s ->> 'discord_id', '') is not null and x.discord_id = s ->> 'discord_id')
                or (nullif(sp ->> 'ea_player_id', '') is not null and x.ea_player_id = sp ->> 'ea_player_id')
                or (nullif(btrim(coalesce(sp ->> 'ea_id', '')), '') is not null and lower(btrim(coalesce(x.ea_id, ''))) = lower(btrim(sp ->> 'ea_id')))))
     or exists (select 1 from auth.identities i join jsonb_array_elements(coalesce(s -> 'identities', '[]'::jsonb)) e
                  on i.provider = e ->> 'provider' and i.provider_id = e ->> 'provider_id'
                 where i.user_id <> p_profile) then
    raise exception 'Another account now holds this member''s Discord login, Discord ID or EA details (they signed in again after the deletion), so restoring would make two accounts for one person. The accounts must be merged instead.' using errcode = '55000';
  end if;

  /* newest first where two deletions changed the same text: this deletion's copy of that text holds the later member's name
     as it was, and the later deletion's copy holds this member as Former member, so restoring this one first would leave this
     member's name out of that text for good once the later record is purged (review 2026-12-11) */
  select o.snapshot -> 'profile' ->> 'gamertag' into v_first
    from public.member_deletions o
   where o.id <> d.id and o.restored_at is null and o.snapshot is not null and o.deleted_at > d.deleted_at
     and (exists (select 1 from jsonb_array_elements(coalesce(o.snapshot -> 'text', '[]'::jsonb)) a
                    join jsonb_array_elements(coalesce(s -> 'text', '[]'::jsonb)) b
                      on a ->> 't' = b ->> 't' and a ->> 'c' = b ->> 'c' and a ->> 'id' = b ->> 'id')
       or exists (select 1 from jsonb_array_elements(coalesce(o.snapshot -> 'lobbies', '[]'::jsonb)) a
                    join jsonb_array_elements(coalesce(s -> 'lobbies', '[]'::jsonb)) b on a ->> 'id' = b ->> 'id'))
   order by o.deleted_at desc limit 1;
  if found then
    raise exception 'Restore % first. That account was deleted after this one and both deletions changed the same league text, so restoring this one first would leave this member''s name out of it (Rule 1.1).', coalesce(v_first, 'the later deleted account') using errcode = '55000';
  end if;

  perform set_config('app.member_delete', 'on', true);
  v_tag := sp ->> 'gamertag';
  if exists (select 1 from public.profiles x where x.id <> p_profile and x.deleted_at is null and x.gamertag = v_tag) then
    v_tag := v_tag || '-' || substr(p_profile::text, 1, 4);
  end if;
  update public.profiles
     set gamertag = v_tag, display_name = sp ->> 'display_name', avatar_url = sp ->> 'avatar_url', discord_id = sp ->> 'discord_id',
         discord_username = sp ->> 'discord_username', twitch = sp ->> 'twitch', live = false, ea_id = sp ->> 'ea_id',
         ea_player_id = sp ->> 'ea_player_id', platform = sp ->> 'platform', platform_gamertag = sp ->> 'platform_gamertag',
         jersey_number = (sp ->> 'jersey_number')::smallint, timezone = sp ->> 'timezone',
         preferred_server = sp ->> 'preferred_server', in_guild = coalesce((sp ->> 'in_guild')::boolean, false), deleted_at = null
   where id = p_profile;

  update auth.users
     set email = s -> 'auth' ->> 'email', phone = s -> 'auth' ->> 'phone',
         raw_user_meta_data = coalesce(s -> 'auth' -> 'meta', '{}'::jsonb), raw_app_meta_data = coalesce(s -> 'auth' -> 'app', '{}'::jsonb),
         banned_until = (s -> 'auth' ->> 'banned_until')::timestamptz
   where id = p_profile;
  delete from auth.identities where user_id = p_profile;
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
  select (e ->> 'id')::uuid, p_profile, e ->> 'provider_id', e ->> 'provider', e -> 'identity_data',
         (e ->> 'last_sign_in_at')::timestamptz, (e ->> 'created_at')::timestamptz, (e ->> 'updated_at')::timestamptz
    from jsonb_array_elements(coalesce(s -> 'identities', '[]'::jsonb)) e;

  update public.game_stats gs set skater_name = e ->> 'n', ea_player_id = e ->> 'e'
    from jsonb_array_elements(coalesce(s -> 'lines', '[]'::jsonb)) e
   where gs.id = (e ->> 'id')::uuid and gs.skater_name = 'Former member';
  update public.pickup_stats ps set skater_name = e ->> 'n', ea_player_id = e ->> 'e'
    from jsonb_array_elements(coalesce(s -> 'pickup', '[]'::jsonb)) e
   where ps.id = (e ->> 'id')::uuid and ps.skater_name = 'Former member';
  for r in select e from jsonb_array_elements(coalesce(s -> 'ea', '[]'::jsonb)) e where e -> 'old' is not null loop
    update public.ea_ingest_log
       set payload = jsonb_set(payload, array['players', r.e ->> 'club', r.e ->> 'p', 'playername'], r.e -> 'old')
     where ea_match_id = r.e ->> 'm' and payload #>> array['players', r.e ->> 'club', r.e ->> 'p', 'playername'] = 'Former member';
  end loop;
  /* text: put back only what still reads as the delete left it */
  for r in select e from jsonb_array_elements(coalesce(s -> 'text', '[]'::jsonb)) e loop
    if not ((r.e ->> 't') = any (array['transactions', 'news', 'club_notices', 'notifications'])
            and (r.e ->> 'c') = any (array['description', 'title', 'body', 'author'])) then
      raise exception 'office_restore_member: the deletion record names an unexpected text column %.%', r.e ->> 't', r.e ->> 'c';
    end if;
    execute format('update public.%I set %I = $1 where id = $2 and %I is not distinct from $3', r.e ->> 't', r.e ->> 'c', r.e ->> 'c')
      using r.e ->> 'old', (r.e ->> 'id')::uuid, r.e ->> 'new';
    get diagnostics n = row_count;
    if n = 1 then v_text := v_text + 1; else v_text_since := v_text_since + 1; end if;
  end loop;

  /* their cases' EA details, and the Drop-In lobby records, where nothing changed them since */
  update public.action_requests a set requested_ea_id = e ->> 'ea', requested_platform_gamertag = e ->> 'pg', requested_platform = e ->> 'pf'
    from jsonb_array_elements(coalesce(s -> 'cases', '[]'::jsonb)) e
   where a.id = (e ->> 'id')::uuid and a.requested_ea_id is null and a.requested_platform_gamertag is null and a.requested_platform is null;
  update public.lfg_lobbies l set state = e -> 'old'
    from jsonb_array_elements(coalesce(s -> 'lobbies', '[]'::jsonb)) e
   where l.id = (e ->> 'id')::uuid and l.state = e -> 'new';
  /* the private rows */
  foreach t in array v_quiet loop
    if jsonb_typeof(s -> 'rows' -> t) = 'array' and jsonb_array_length(s -> 'rows' -> t) > 0 then
      execute format('insert into public.%I overriding system value select * from jsonb_populate_recordset(null::public.%I, $1) on conflict do nothing', t, t)
        using s -> 'rows' -> t;
      get diagnostics n = row_count;
      v_back := v_back || jsonb_build_object(t, n);
    end if;
  end loop;
  update public.direct_messages m set edited_at = (e ->> 'edited_at')::timestamptz, deleted_at = (e ->> 'deleted_at')::timestamptz,
         deleted_by = (e ->> 'deleted_by')::uuid
    from jsonb_array_elements(coalesce(s -> 'rows' -> 'direct_messages', '[]'::jsonb)) e
   where m.id = (e ->> 'id')::uuid and (e ->> 'edited_at' is not null or e ->> 'deleted_at' is not null);
  if jsonb_typeof(s -> 'rows' -> 'guild_members') = 'array' and jsonb_array_length(s -> 'rows' -> 'guild_members') > 0 then
    insert into public.guild_members select * from jsonb_populate_recordset(null::public.guild_members, s -> 'rows' -> 'guild_members')
    on conflict (discord_id) do update set profile_id = excluded.profile_id where public.guild_members.profile_id is null;
    get diagnostics n = row_count;
    v_back := v_back || jsonb_build_object('guild_members', n);
  end if;
  foreach t in array v_loud loop
    if jsonb_array_length(coalesce(s -> 'rows' -> t, '[]'::jsonb)) > 0 then
      v_kept := v_kept || jsonb_build_object(t, jsonb_array_length(s -> 'rows' -> t));
    end if;
  end loop;

  update public.member_deletions set restored_at = now(), restored_by = (select auth.uid()), restore_reason = v_why where id = d.id;
  insert into public.admin_audit (actor, action, target_type, target_id, detail)
  values ((select auth.uid()), 'member_restored', 'profile', p_profile::text,
          jsonb_build_object('reason', v_why, 'deleted_at', d.deleted_at, 'text_restored', v_text, 'text_changed_since', v_text_since,
                             'rows_restored', v_back, 'rows_not_restored', v_kept, 'rows_kept_until', d.restore_until));
  perform set_config('app.member_delete', '', true);
  return jsonb_build_object('id', p_profile, 'name', v_tag, 'text_restored', v_text, 'text_changed_since', v_text_since,
                            'rows_restored', v_back, 'rows_not_restored', v_kept, 'rows_kept_until', d.restore_until);
end
$fn$;
revoke all on function public.office_restore_member(uuid, text) from public, anon, authenticated;
grant execute on function public.office_restore_member(uuid, text) to authenticated;

/* 7. The commissioner's search of everyone on file (left the server, banned, never played included), and the deletions that
      can still be undone. Name, display name, Discord @handle, Discord ID, EA ID or console name */
create or replace function public.office_member_search(p_q text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare v_q text := btrim(coalesce(p_q, '')); v_like text;
begin
  if not public.is_commissioner() then
    raise exception 'Only a commissioner searches every member on file (Rule 1.1).' using errcode = '42501';
  end if;
  if length(v_q) > 64 then raise exception 'Search for 64 characters at most.' using errcode = '22023'; end if;
  v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return jsonb_build_object(
    'members', case when length(v_q) < 2 then '[]'::jsonb else (
      select coalesce(jsonb_agg(x.m order by x.k), '[]'::jsonb) from (
        select lower(p.gamertag) as k, jsonb_build_object('id', p.id, 'name', p.gamertag, 'display_name', p.display_name,
                 'discord', p.discord_username, 'ea_id', p.ea_id, 'platform', p.platform, 'in_guild', coalesce(p.in_guild, false),
                 'banned', coalesce(p.banned, false), 'role', p.role, 'joined', p.created_at,
                 'seat', (select t.code from public.teams t where p.id = any (array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) limit 1),
                 'games', (select count(distinct gs.game_id) from public.game_stats gs where gs.profile_id = p.id),
                 'seasons', (select coalesce(jsonb_agg(distinct se.number), '[]'::jsonb) from public.season_registrations sr
                               join public.seasons se on se.id = sr.season_id where sr.profile_id = p.id)) as m
          from public.profiles p
         where p.deleted_at is null
           and (p.gamertag ilike v_like or p.display_name ilike v_like or p.discord_username ilike v_like or p.ea_id ilike v_like
                or p.platform_gamertag ilike v_like or p.discord_id = v_q)
         order by lower(p.gamertag) limit 25) x) end,
    'deleted', (
      select coalesce(jsonb_agg(jsonb_build_object('id', d.profile_id, 'name', d.snapshot -> 'profile' ->> 'gamertag',
               'deleted_at', d.deleted_at, 'reason', d.reason, 'banned', d.was_banned, 'restore_until', d.restore_until,
               'by', (select b.gamertag from public.profiles b where b.id = d.deleted_by)) order by d.deleted_at desc), '[]'::jsonb)
        from public.member_deletions d
       where d.restored_at is null and d.snapshot is not null and d.restore_until > now()));
end
$fn$;
revoke all on function public.office_member_search(text) from public, anon, authenticated;
grant execute on function public.office_member_search(text) to authenticated;

/* 8. After 30 days the snapshot goes; the deletion record keeps the facts (who, when, why) and a banned member's kept EA ID */
create or replace function public.member_deletions_purge()
returns integer
language plpgsql
security definer
set search_path to ''
as $fn$
declare n int;
begin
  update public.member_deletions set snapshot = null, purged_at = now() where snapshot is not null and restore_until < now();
  get diagnostics n = row_count;
  return n;
end
$fn$;
revoke all on function public.member_deletions_purge() from public, anon, authenticated;
select cron.schedule('member-deletions-purge', '41 8 * * *', 'select public.member_deletions_purge()');

/* 9. discord_links leaves a deleted member out, so discord-sync treats them as any unlinked member (Not Signed In), unless
      they were banned: then the row stays, its Discord ID read from the private sign-in metadata, and the Discord ban holds */
do $v$
declare v_def text := rtrim(pg_get_viewdef('public.discord_links'::regclass, true));
begin
  if v_def ~ 'deleted_at' then return; end if;
  if v_def not like '%JOIN auth.users u ON u.id = p.id;' then
    raise exception 'v5.33: discord_links does not end as expected: %', right(v_def, 80);
  end if;
  execute 'create or replace view public.discord_links as ' || left(v_def, length(v_def) - 1)
       || E'\n  WHERE p.deleted_at IS NULL OR COALESCE(p.banned, false)';
end
$v$;

/* 10. The site's one read says which records are deleted, so it shows "Former member" with no link and keeps them out of the
       member lists */
do $s$
declare
  a text := $a$'platform', p.platform, 'banned', p.banned)$a$;
  b text := $b$'platform', p.platform, 'banned', p.banned, 'deleted', p.deleted_at is not null)$b$;
  v_old text := pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure); v_new text; n int;
begin
  n := (length(v_old) - length(replace(v_old, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.33: the s2_league people anchor matched % times', n; end if;
  execute replace(v_old, a, b);
  v_new := pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure);
  if replace(v_new, b, a) <> v_old then raise exception 'v5.33: s2_league changed by more than the people anchor'; end if;
end
$s$;

/* 11. The Rule 1.1 bar reads a deleted banned member's kept EA ID */
do $f$
declare
  f oid; src text; n int;
  a text := $a$where p.id = p_profile or (v_ea is not null and lower(btrim(p.ea_id)) = v_ea)$a$;
  b text := $b$where p.id = p_profile or (v_ea is not null and (lower(btrim(p.ea_id)) = v_ea
                  /* v5.33 (commissioner, 2026-12-11, "Yes, keep the ban"; Rule 1.1): a deleted banned member's EA ID is kept out
                     of sight on the deletion record, and still bars a sign-up or a front-office nomination under it */
                  or p.id in (select d.profile_id from public.member_deletions d
                               where d.restored_at is null and lower(btrim(coalesce(d.kept_ea_id, ''))) = v_ea)))$b$;
begin
  select p.oid into strict f from pg_proc p where p.proname = '_filing_bar' and p.pronamespace = 'public'::regnamespace;
  src := pg_get_functiondef(f);
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.33: _filing_bar anchor found % times', n; end if;
  execute replace(src, a, b);
end
$f$;

/* 12. The guards. A deleted record changes only through the two doors; during a delete or a restore the EA identity audit,
       the line relink and the weekly and series limit rechecks stand aside (the doors write their own audit row and change
       no stat, no credit and no profile_id) */
do $g$
declare
  src text; n int;
  v_on constant text := $q$coalesce(current_setting('app.member_delete', true), '') = 'on'$q$;
  ga text := '  /* v3.67 (Q59): an overall is written by the ratings engine and by nothing else */';
  gi text := E'  /* v5.33 (commissioner, 2026-12-11: "Keep record, erase name"; Rule 1.1): a deleted member\'s record is the league\'s\n'
          || E'     anonymous "Former member". Only the delete and restore doors (office_delete_member, office_restore_member, which set\n'
          || E'     app.member_delete) change it or set the mark; the jobs may still keep in_guild, the ratings engine overall, and the\n'
          || E'     live flag. Every other writer is refused, a member\'s own save and a commissioner\'s edit included */\n'
          || E'  if (old.deleted_at is not null or new.deleted_at is distinct from old.deleted_at)\n'
          || E'     and coalesce(current_setting(\'app.member_delete\', true), \'\') <> \'on\'\n'
          || E'     and (to_jsonb(new) - array[\'in_guild\', \'overall\', \'live\']) is distinct from (to_jsonb(old) - array[\'in_guild\', \'overall\', \'live\']) then\n'
          || E'    raise exception \'This member\'\'s account was deleted, so the record cannot be changed. A commissioner may restore it within 30 days (Rule 1.1).\' using errcode = \'42501\';\n'
          || E'  end if;\n';
  aa text := '  /* v5.07 (commissioner, 2026-12-03, ruling R10: "every change writes an audit row"): an EA ID or an EA account link that';
  ra text := '  if pg_trigger_depth() > 1 then return null; end if;';
  la text := $a$    for v_id in select g.id from public.games g where g.status = 'final' and coalesce(g.stage, 'regular') = 'regular'$a$;
  sa text := E'begin\n  for r in\n';
begin
  src := pg_get_functiondef('public.guard_profile_role()'::regprocedure);
  n := (length(src) - length(replace(src, ga, ''))) / length(ga);
  if n <> 1 then raise exception 'v5.33: guard_profile_role anchor found % times', n; end if;
  execute replace(src, ga, gi || ga);

  src := pg_get_functiondef('public.audit_ea_identity()'::regprocedure);
  n := (length(src) - length(replace(src, aa, ''))) / length(aa);
  if n <> 1 then raise exception 'v5.33: audit_ea_identity anchor found % times', n; end if;
  execute replace(src, aa, E'  /* v5.33: a deletion or a restore (Rule 1.1) writes its own audit row (member_deleted, member_restored), which says the\n'
                        || E'     EA identity was erased or kept for a ban without repeating it */\n  if ' || v_on || E' then return null; end if;\n' || aa);

  src := pg_get_functiondef('public._relink_on_identity_change()'::regprocedure);
  n := (length(src) - length(replace(src, ra, ''))) / length(ra);
  if n <> 1 then raise exception 'v5.33: _relink_on_identity_change anchor found % times', n; end if;
  execute replace(src, ra, E'  /* v5.33: a deleted record\'s name is "Former member" and it links no lines (Rule 1.1) */\n  if ' || v_on || E' then return null; end if;\n' || ra);

  src := pg_get_functiondef('public.trg_limit_forfeit_stats_upd()'::regprocedure);
  n := (length(src) - length(replace(src, la, ''))) / length(la);
  if n <> 1 then raise exception 'v5.33: trg_limit_forfeit_stats_upd anchor found % times', n; end if;
  execute replace(src, la, E'    /* v5.33: a deletion or a restore changes names only, never a credit, so no game is re-judged (Rule 1.1) */\n    if ' || v_on || E' then return null; end if;\n' || la);

  src := pg_get_functiondef('public.trg_series_limit_stats()'::regprocedure);
  n := (length(src) - length(replace(src, sa, ''))) / length(sa);
  if n <> 1 then raise exception 'v5.33: trg_series_limit_stats anchor found % times', n; end if;
  execute replace(src, sa, E'begin\n  /* v5.33: a deletion or a restore changes names only, never a credit, so no series limit is re-judged (Rule 1.1) */\n  if ' || v_on || E' then return null; end if;\n  for r in\n');
end
$g$;

-- self-checks
do $chk$
declare f text;
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'deleted_at') then
    raise exception 'v5.33: profiles.deleted_at missing';
  end if;
  if not has_column_privilege('anon', 'public.profiles', 'deleted_at', 'SELECT') then raise exception 'v5.33: anon cannot read deleted_at (the league read would fail)'; end if;
  if exists (select 1 from pg_constraint where conrelid = 'public.profiles'::regclass and conname = 'profiles_gamertag_key') then
    raise exception 'v5.33: the whole-table name constraint is still there';
  end if;
  if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'profiles_gamertag_live_key' and indexdef ~ 'WHERE \(deleted_at IS NULL\)') then
    raise exception 'v5.33: the live-member name index is missing';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.member_deletions'::regclass) then raise exception 'v5.33: member_deletions has no RLS'; end if;
  if has_table_privilege('anon', 'public.member_deletions', 'SELECT') or has_table_privilege('authenticated', 'public.member_deletions', 'SELECT')
     or has_table_privilege('authenticated', 'public.member_deletions', 'INSERT') or has_table_privilege('authenticated', 'public.member_deletions', 'UPDATE') then
    raise exception 'v5.33: a client role can reach member_deletions';
  end if;
  foreach f in array array['public.office_delete_member(uuid,text,text)', 'public.office_restore_member(uuid,text)', 'public.office_member_search(text)'] loop
    if has_function_privilege('anon', f, 'EXECUTE') then raise exception 'v5.33: anon may execute %', f; end if;
    if not has_function_privilege('authenticated', f, 'EXECUTE') then raise exception 'v5.33: authenticated lost EXECUTE on %', f; end if;
    if not (select prosecdef from pg_proc where oid = f::regprocedure) then raise exception 'v5.33: % is not SECURITY DEFINER', f; end if;
  end loop;
  foreach f in array array['public._former_member_text(text,text[],text[])', 'public.member_deletions_purge()'] loop
    if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
      raise exception 'v5.33: a client role may execute %', f;
    end if;
  end loop;
  if pg_get_functiondef('public.guard_profile_role()'::regprocedure) not like '%app.member_delete%' then raise exception 'v5.33: guard patch missing'; end if;
  if pg_get_functiondef('public.audit_ea_identity()'::regprocedure) not like '%app.member_delete%' then raise exception 'v5.33: audit patch missing'; end if;
  /* v5.33: the deletion erases the one-account check's coded network values (v5.32 Privacy page promise) */
  if pg_get_functiondef('public.office_delete_member(uuid,text,text)'::regprocedure) not like '%delete from public.network_marks where profile_id = pr.id;%' then
    raise exception 'v5.33: office_delete_member does not delete the network marks';
  end if;
  if pg_get_functiondef('public._relink_on_identity_change()'::regprocedure) not like '%app.member_delete%' then raise exception 'v5.33: relink patch missing'; end if;
  if pg_get_functiondef('public.trg_limit_forfeit_stats_upd()'::regprocedure) not like '%app.member_delete%' then raise exception 'v5.33: limit patch missing'; end if;
  if pg_get_functiondef('public.trg_series_limit_stats()'::regprocedure) not like '%app.member_delete%' then raise exception 'v5.33: series patch missing'; end if;
  if (select pg_get_functiondef(p.oid) from pg_proc p where p.proname = '_filing_bar' and p.pronamespace = 'public'::regnamespace) not like '%kept_ea_id%' then
    raise exception 'v5.33: the Rule 1.1 bar does not read the kept EA ID';
  end if;
  if pg_get_viewdef('public.discord_links'::regclass, true) !~ 'deleted_at IS NULL OR COALESCE\(p.banned, false\)' then raise exception 'v5.33: discord_links filter missing'; end if;
  if pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure) not like $l$%'deleted', p.deleted_at is not null%$l$ then
    raise exception 'v5.33: the league read does not mark deleted records';
  end if;
  if not exists (select 1 from cron.job where jobname = 'member-deletions-purge' and command = 'select public.member_deletions_purge()') then
    raise exception 'v5.33: the 30-day purge is not scheduled';
  end if;
  /* the name rule, on the hard cases: a longer name that contains it, punctuation in the name, a word that only starts with it.
     The examples are placeholders: this check first ran with two members' names as its examples, and the public record keeps
     no member's name; the placeholders were run against the live helper the same night and give the same answers */
  if public._former_member_text('Placeholder and The Placeholder Two', array['Placeholder'], array['The Placeholder Two']) <> 'Former member and The Placeholder Two' then
    raise exception 'v5.33: a longer member name was rewritten';
  end if;
  if public._former_member_text('x(1) scored; x(1)!', array['x(1)'], '{}') <> 'Former member scored; Former member!' then
    raise exception 'v5.33: a name with punctuation was not matched literally';
  end if;
  if public._former_member_text('maxwell met max, max.', array['max'], '{}') <> 'maxwell met Former member, Former member.' then
    raise exception 'v5.33: the whole-word rule is wrong';
  end if;
  if public._former_member_text('.-Placeholder is in; see .-Placeholder', array['.-Placeholder'], '{}') <> 'Former member is in; see Former member' then
    raise exception 'v5.33: a name that starts with punctuation was missed';
  end if;
end
$chk$;

-- ===================================================================== part b: applied as migration v533b_member_delete_fk_scope
-- The first apply (v533_member_delete) passed every self-check above, but tools/sql/grant-audit.sql then returned one row:
-- ban-grounds-readable for office_delete_member. The audit presumes that a client-callable function whose text names a
-- ban-grounds column hands the grounds out; the door named one only in its list of member links (the profile's own
-- who-banned column) and never returns it. The audit is not edited to pass: the door now leaves the profile's own columns
-- out of its link scan (they are the tombstone update's), so it names no ban-grounds column at all. The body in part 1
-- above is already the patched text; this block patches a database that ran the first apply, and does nothing on one that
-- ran this file from the top.
do $b$
declare
  src text; n int;
  o1 text := $o1$'player_position_overalls.profile_id', 'profiles.banned_by', 'random_assignments.profile_id',$o1$;
  n1 text := $n1$'player_position_overalls.profile_id', 'random_assignments.profile_id',$n1$;
  o2 text := $o2$     where kc.contype = 'f' and kc.confrelid = 'public.profiles'::regclass
  loop$o2$;
  n2 text := $n2$     where kc.contype = 'f' and kc.confrelid = 'public.profiles'::regclass
       /* v5.33: the profile's own columns are the tombstone update's below, not another table's link to the member, and
          a link from one profile to another (who banned whom) stays as history on the other record. Leaving profiles
          out also keeps the ban grounds' column names out of this door's text: the grant audit reads them as a sign that
          a function hands the grounds out, and this one never does */
       and kc.conrelid <> 'public.profiles'::regclass
  loop$n2$;
begin
  src := pg_get_functiondef('public.office_delete_member(uuid,text,text)'::regprocedure);
  if strpos(src, o1) = 0 and strpos(src, n1) > 0 and strpos(src, n2) > 0 then return; end if;
  n := (length(src) - length(replace(src, o1, ''))) / length(o1);
  if n <> 1 then raise exception 'v5.33b: the link list anchor matched % times', n; end if;
  n := (length(src) - length(replace(src, o2, ''))) / length(o2);
  if n <> 1 then raise exception 'v5.33b: the link scan anchor matched % times', n; end if;
  execute replace(replace(src, o1, n1), o2, n2);
end
$b$;

do $chkb$
begin
  if pg_get_functiondef('public.office_delete_member(uuid,text,text)'::regprocedure) ~ '(ban_reason|banned_by)' then
    raise exception 'v5.33b: office_delete_member still names a ban-grounds column';
  end if;
  if pg_get_functiondef('public.office_delete_member(uuid,text,text)'::regprocedure) not like '%and kc.conrelid <> ''public.profiles''::regclass%' then
    raise exception 'v5.33b: the link scan does not leave the profile''s own columns out';
  end if;
  if not has_function_privilege('authenticated', 'public.office_delete_member(uuid,text,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.office_delete_member(uuid,text,text)', 'EXECUTE') then
    raise exception 'v5.33b: the door''s grants changed';
  end if;
end
$chkb$;

-- ===================================================================== part c: applied as migration v533c_member_delete_rule_cite
-- The doors and the notes v5.33 wrote into five other functions cited Rule 2.6, which is the rule on a club's management
-- structure. Account deletion is written into Rule 1.1 (Eligibility and registration, the rule on membership and the one
-- identity each member holds), as its last paragraph, so every message and note v5.33 wrote now cites Rule 1.1. Part 1
-- above already says Rule 1.1; this block patches a database that ran parts 1 and b, and does nothing on one that ran this
-- file from the top. Every function it touches held no citation of Rule 2.6 before v5.33 (counted on production first).
do $c$
declare r record; src text; n int;
begin
  for r in select * from (values
      ('public.office_delete_member(uuid,text,text)'::regprocedure, 11), ('public.office_restore_member(uuid,text)'::regprocedure, 2),
      ('public.office_member_search(text)'::regprocedure, 1), ('public.guard_profile_role()'::regprocedure, 2),
      ('public.audit_ea_identity()'::regprocedure, 1), ('public._relink_on_identity_change()'::regprocedure, 1),
      ('public.trg_limit_forfeit_stats_upd()'::regprocedure, 1), ('public.trg_series_limit_stats()'::regprocedure, 1)) v(f, want)
  loop
    src := pg_get_functiondef(r.f);
    n := (length(src) - length(replace(src, 'Rule 2.6', ''))) / length('Rule 2.6');
    if n = 0 then continue; end if;
    if n <> r.want then raise exception 'v5.33c: % cites Rule 2.6 % times, % expected', r.f, n, r.want; end if;
    execute replace(src, 'Rule 2.6', 'Rule 1.1');
  end loop;
end
$c$;

do $chkc$
declare r record; src text;
begin
  for r in select * from (values
      ('public.office_delete_member(uuid,text,text)'::regprocedure, 11), ('public.office_restore_member(uuid,text)'::regprocedure, 2),
      ('public.office_member_search(text)'::regprocedure, 1), ('public.guard_profile_role()'::regprocedure, 2),
      ('public.audit_ea_identity()'::regprocedure, 1), ('public._relink_on_identity_change()'::regprocedure, 1),
      ('public.trg_limit_forfeit_stats_upd()'::regprocedure, 1), ('public.trg_series_limit_stats()'::regprocedure, 1)) v(f, want)
  loop
    src := pg_get_functiondef(r.f);
    if strpos(src, 'Rule 2.6') > 0 then raise exception 'v5.33c: % still cites Rule 2.6', r.f; end if;
    if (length(src) - length(replace(src, 'Rule 1.1', ''))) / length('Rule 1.1') < r.want then raise exception 'v5.33c: % cites Rule 1.1 too few times', r.f; end if;
  end loop;
  if pg_get_functiondef('public.office_delete_member(uuid,text,text)'::regprocedure) not like '%Only a commissioner deletes a member''''s account (Rule 1.1).%' then
    raise exception 'v5.33c: the delete door''s first refusal does not cite Rule 1.1';
  end if;
  if not has_function_privilege('authenticated', 'public.office_delete_member(uuid,text,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.office_restore_member(uuid,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.office_member_search(text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.office_delete_member(uuid,text,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.office_restore_member(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.office_member_search(text)', 'EXECUTE') then
    raise exception 'v5.33c: a door''s grants changed';
  end if;
end
$chkc$;

-- ===================================================================== part d: applied as migration v533d_member_delete_review
-- A review on 2026-12-11, before the site shipped and with no account yet deleted, found four faults in office_delete_member
-- and three around it. The fixes to the two doors are written into part 1 above as well, so this block patches a database
-- that ran parts 1, b and c, and leaves them alone on one that ran this file from the top (d6 and d7 change objects older
-- than this file and run either way; both are safe to run twice).
--   d1. The welcome ledger: a member still in the server keeps their row, as they keep their server member row. The delete
--       took it, and discord-welcome's sweep greets every member the ledger lacks, so the member would have been welcomed
--       again, with a ping, within five minutes (207 linked members in the server could have hit it).
--   d2. A warning is not a suspension: the refusal reads suspension_running_at, the one definition, so a warning on record
--       or a suspension that has run out but is not yet marked served no longer blocks; an unserved games suspension still
--       does (Rule 1.1: "is serving a suspension").
--   d3. A declined sign-up is no sign-up: it no longer blocks, and the delete removes it with the member's other sign-ups.
--   d4. A suspension request waiting for a decision blocks, as an open case does (Rule 1.1: "another unsettled league
--       matter"); before, the request stayed in the queue naming Former member.
--   d5. Restores go newest first where two deletions changed the same text (a notice naming both members, a Drop-In lobby
--       record). Restoring the older one first skipped that text as "changed since", and once the newer record was purged
--       the older member's name was gone from it for good. The restore now refuses and names the account to restore first.
--       The door stamps each deletion with the clock, so two deletions in one transaction still have an order.
--   d6. dm_insert refuses a direct message to or from a deleted account: a reply in an old thread said "Message sent" to
--       no one and left new private data on the deleted record.
--   d7. _issue_suspension, the one door every discipline path takes, refuses a deleted account: a sanction there would
--       only post "Former member" to the league.
do $d$
declare r record; src text; n int;
begin
  src := pg_get_functiondef('public.office_delete_member(uuid,text,text)'::regprocedure);
  for r in select * from (values
      ('d1', $o1$  /* the welcome ledger: a returning person is a new member and is welcomed as one */
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_pick from public.welcomed_members x where v_discord is not null and x.discord_id = v_discord;
  v_rows := v_rows || jsonb_build_object('welcomed_members', v_pick);
  delete from public.welcomed_members where v_discord is not null and discord_id = v_discord;
$o1$, $n1$  /* the welcome ledger: a returning person is a new member and is welcomed as one. Only once they are gone from the server,
     as with the member row: discord-welcome's sweep greets every member the ledger lacks, so taking the row of a member
     still in the server would welcome them again, with a ping (review 2026-12-11) */
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_pick from public.welcomed_members x where v_discord is not null and x.discord_id = v_discord
     and not exists (select 1 from public.guild_members g where g.discord_id = v_discord and g.present);
  v_rows := v_rows || jsonb_build_object('welcomed_members', v_pick);
  delete from public.welcomed_members where v_discord is not null and discord_id = v_discord
     and not exists (select 1 from public.guild_members g where g.discord_id = v_discord and g.present);
$n1$),
      ('d2', $o2$  if not v_banned and (exists (select 1 from public.suspensions x where x.profile_id = pr.id and x.status = 'active')
$o2$, $n2$  /* a running suspension, by the one definition (suspension_running_at): a warning is not one, nor a suspension that has run
     out but is not yet marked served; an unserved games suspension still is (review 2026-12-11) */
  if not v_banned and (exists (select 1 from public.suspensions x where x.profile_id = pr.id and public.suspension_running_at(x, now()))
$n2$),
      ('d3', $o3$   where sr.profile_id = pr.id and s.status <> 'complete';
  if v_msg is not null then
    raise exception '% is signed up for %. Withdraw the sign-up first (Rule 1.1).', v_name, v_msg using errcode = '55000';
$o3$, $n3$   where sr.profile_id = pr.id and s.status <> 'complete' and sr.status <> 'declined';   /* a declined sign-up is no sign-up (review 2026-12-11) */
  if v_msg is not null then
    raise exception '% is signed up for %. Withdraw the sign-up first (Rule 1.1).', v_name, v_msg using errcode = '55000';
$n3$),
      ('d4', $o4$    raise exception '% has an open case in the Action Center. Decide it first (Rule 1.1).', v_name using errcode = '55000';
  end if;
$o4$, $n4$    raise exception '% has an open case in the Action Center. Decide it first (Rule 1.1).', v_name using errcode = '55000';
  end if;
  /* a suspension request about the member waits for a decision too: "another unsettled league matter" (review 2026-12-11) */
  if exists (select 1 from public.suspension_requests q where q.profile_id = pr.id and q.status = 'pending') then
    raise exception '% has a suspension request waiting for a decision. Decide it or have it withdrawn first (Rule 1.1).', v_name using errcode = '55000';
  end if;
$n4$),
      ('d5', $o5$  insert into public.member_deletions (profile_id, deleted_by, reason, was_banned, kept_discord_id, kept_ea_id, snapshot, restore_until)
  values (pr.id, (select auth.uid()), v_why, v_banned,
$o5$, $n5$  /* deleted_at from the clock, not the transaction's start: restores go newest first, so two deletions need an order even
     inside one transaction (review 2026-12-11) */
  insert into public.member_deletions (profile_id, deleted_at, deleted_by, reason, was_banned, kept_discord_id, kept_ea_id, snapshot, restore_until)
  values (pr.id, clock_timestamp(), (select auth.uid()), v_why, v_banned,
$n5$)) v(k, o, nw)
  loop
    if strpos(src, r.nw) > 0 then continue; end if;   /* already in (this file run from the top) */
    n := (length(src) - length(replace(src, r.o, ''))) / length(r.o);
    if n <> 1 then raise exception 'v5.33d %: the text to replace appears % times, 1 expected', r.k, n; end if;
    src := replace(src, r.o, r.nw);
  end loop;
  execute src;
end
$d$;

/* d5: the restore order check of part 1 (section 6), for a database that ran the older restore */
do $d5$
declare src text; r record; n int;
begin
  src := pg_get_functiondef('public.office_restore_member(uuid,text)'::regprocedure);
  if strpos(src, 'Restore % first.') > 0 then return; end if;   /* already in (this file run from the top) */
  for r in select * from (values
      ($o1$  v_text_since int := 0;
  t text;
$o1$, $n1$  v_text_since int := 0;
  v_first text;
  t text;
$n1$),
      ($o2$
  perform set_config('app.member_delete', 'on', true);
  v_tag := sp ->> 'gamertag';
$o2$, $n2$
  /* newest first where two deletions changed the same text: this deletion's copy of that text holds the later member's name
     as it was, and the later deletion's copy holds this member as Former member, so restoring this one first would leave this
     member's name out of that text for good once the later record is purged (review 2026-12-11) */
  select o.snapshot -> 'profile' ->> 'gamertag' into v_first
    from public.member_deletions o
   where o.id <> d.id and o.restored_at is null and o.snapshot is not null and o.deleted_at > d.deleted_at
     and (exists (select 1 from jsonb_array_elements(coalesce(o.snapshot -> 'text', '[]'::jsonb)) a
                    join jsonb_array_elements(coalesce(s -> 'text', '[]'::jsonb)) b
                      on a ->> 't' = b ->> 't' and a ->> 'c' = b ->> 'c' and a ->> 'id' = b ->> 'id')
       or exists (select 1 from jsonb_array_elements(coalesce(o.snapshot -> 'lobbies', '[]'::jsonb)) a
                    join jsonb_array_elements(coalesce(s -> 'lobbies', '[]'::jsonb)) b on a ->> 'id' = b ->> 'id'))
   order by o.deleted_at desc limit 1;
  if found then
    raise exception 'Restore % first. That account was deleted after this one and both deletions changed the same league text, so restoring this one first would leave this member''s name out of it (Rule 1.1).', coalesce(v_first, 'the later deleted account') using errcode = '55000';
  end if;

  perform set_config('app.member_delete', 'on', true);
  v_tag := sp ->> 'gamertag';
$n2$)) v(o, nw)
  loop
    n := (length(src) - length(replace(src, r.o, ''))) / length(r.o);
    if n <> 1 then raise exception 'v5.33d5: the text to replace appears % times, 1 expected', n; end if;
    src := replace(src, r.o, r.nw);
  end loop;
  execute src;
end
$d5$;

/* d6: no direct message to or from a deleted account. Replying in an old thread to a Former member reached no one and
   still said "Message sent", and the row was new private data on the deleted record that no restore or purge knows of;
   a deleted member's open tab could also still send one until its sign-in token ran out (review 2026-12-11) */
alter policy dm_insert on public.direct_messages
  with check ((sender_id = (select auth.uid())) and (sender_id <> recipient_id)
    and not exists (select 1 from public.profiles where profiles.id = (select auth.uid()) and (profiles.banned or profiles.deleted_at is not null))
    and exists (select 1 from public.profiles where profiles.id = direct_messages.recipient_id and not coalesce(profiles.banned, false)
                  and profiles.deleted_at is null)
    and ((media_path is null) or (media_path like ((select auth.uid())::text || '/%'))));

/* d7: no discipline for a deleted account. There is no one behind a Former member (a returning person is a new member), so
   a sanction would only post "Former member" to the league; every discipline door goes through _issue_suspension
   (review 2026-12-11) */
do $d7$
declare src text; o text := $o$  if v_role is null then raise exception 'That member no longer exists.'; end if;
$o$; nw text := $n$  if v_role is null then raise exception 'That member no longer exists.'; end if;
  /* v5.33: a deleted account is no one (review 2026-12-11) */
  if exists (select 1 from public.profiles where id = p_profile and deleted_at is not null) then
    raise exception 'That account was deleted (Rule 1.1), so it cannot be disciplined.' using errcode = '55000';
  end if;
$n$; n int;
begin
  src := pg_get_functiondef('public._issue_suspension(uuid,text,integer,timestamptz,integer,text,text[],text,boolean,uuid)'::regprocedure);
  if strpos(src, nw) > 0 then return; end if;   /* already in */
  n := (length(src) - length(replace(src, o, ''))) / length(o);
  if n <> 1 then raise exception 'v5.33d7: the text to replace appears % times, 1 expected', n; end if;
  execute replace(src, o, nw);
end
$d7$;

do $chkd$
declare src text := pg_get_functiondef('public.office_delete_member(uuid,text,text)'::regprocedure);
begin
  if strpos(src, 'and not exists (select 1 from public.guild_members g where g.discord_id = v_discord and g.present)') = 0
     or strpos(src, 'public.suspension_running_at(x, now())') = 0 or strpos(src, 'x.status = ''active''') > 0
     or strpos(src, 'and sr.status <> ''declined''') = 0
     or strpos(src, 'has a suspension request waiting for a decision') = 0
     or strpos(src, 'values (pr.id, clock_timestamp(), (select auth.uid()), v_why, v_banned,') = 0 then
    raise exception 'v5.33d: the delete door does not carry the five fixes';
  end if;
  if (select md5(prosrc) from pg_proc where oid = 'public.office_delete_member(uuid,text,text)'::regprocedure) <> 'b1751be7109269f5c61dcdce85429efa' then
    raise exception 'v5.33d: the delete door''s stored body is not part 1''s';
  end if;
  if not has_function_privilege('authenticated', 'public.office_delete_member(uuid,text,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.office_delete_member(uuid,text,text)', 'EXECUTE') then
    raise exception 'v5.33d: the delete door''s grants changed';
  end if;
  if strpos(pg_get_functiondef('public.office_restore_member(uuid,text)'::regprocedure), 'Restore % first.') = 0
     or not has_function_privilege('authenticated', 'public.office_restore_member(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.office_restore_member(uuid,text)', 'EXECUTE') then
    raise exception 'v5.33d: the restore lacks the order check, or its grants changed';
  end if;
  if (select md5(prosrc) from pg_proc where oid = 'public.office_restore_member(uuid,text)'::regprocedure) <> 'a8f7e0f1a016e1ad507e7eefe1b488dd' then
    raise exception 'v5.33d: the restore''s stored body is not part 1''s';
  end if;
  if (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = 'direct_messages' and p.policyname = 'dm_insert'
        and strpos(p.with_check, 'deleted_at IS NULL') > 0 and strpos(p.with_check, 'deleted_at IS NOT NULL') > 0
        and strpos(p.with_check, 'media_path') > 0 and p.roles = '{public}') <> 1 then
    raise exception 'v5.33d: dm_insert does not refuse a deleted sender and recipient';
  end if;
  if strpos(pg_get_functiondef('public._issue_suspension(uuid,text,integer,timestamptz,integer,text,text[],text,boolean,uuid)'::regprocedure),
            'so it cannot be disciplined') = 0 then
    raise exception 'v5.33d: _issue_suspension does not refuse a deleted account';
  end if;
end
$chkd$;

-- Applied 2026-12-11 at 8:44 PM ET as migration v533_member_delete: part 1 of this file with the comments outside its
-- statements taken out (every function body and DO block exactly as written, except that the name rule's self-check then
-- used two members' names where this record now shows placeholders). Its self-checks passed, and the md5 of each new
-- function's stored body equaled that of its body here. tools/sql/grant-audit.sql then returned one row
-- (ban-grounds-readable, office_delete_member), so part b was written, rehearsed (run 3 in the rehearsal file) and applied
-- minutes later as migration v533b_member_delete_fk_scope. The door's stored body then equaled part 1's patched body
-- (md5 87e968db4d22ed4d371e4f1b3074633e), and tools/sql/grant-audit.sql returned zero rows.
-- Part c was written next, when Rule 1.1 (not Rule 2.6) was chosen as the rule that holds account deletion. Rehearsed (run 4
-- in the rehearsal file) and applied about 9:40 PM ET as migration v533c_member_delete_rule_cite. Its self-checks passed; the
-- stored bodies then equaled part 1's as this file read then (office_delete_member 880ea9665b85367593909c303c396cf5,
-- office_restore_member 0a921dd20a6bc457c7ae7fa159237d57, office_member_search feadbc46b488cdc76df1dba565fe4092, the two
-- helpers unchanged), and tools/sql/grant-audit.sql returned zero rows.
-- Part d was written after a read-only review the same evening, rehearsed (run 5 in the rehearsal file) and applied about
-- 11:02 PM ET as migration v533d_member_delete_review: part d of this file with its heading comments taken out. Its self-checks
-- passed; the stored bodies then equaled part 1's as this file now reads (office_delete_member
-- b1751be7109269f5c61dcdce85429efa, office_restore_member a8f7e0f1a016e1ad507e7eefe1b488dd, office_member_search and the
-- two helpers unchanged), dm_insert refuses a deleted sender and recipient, _issue_suspension refuses a deleted account,
-- and tools/sql/grant-audit.sql returned zero rows.
