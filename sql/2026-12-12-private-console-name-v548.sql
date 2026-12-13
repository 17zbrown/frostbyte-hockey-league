-- v5.48 (2026-12-12): a member's console name (profiles.platform_gamertag) is read through the API roles only by the
-- member, their club's management and league staff, as Rule 1.1 says. The other ways a console name still reaches
-- people stay open on purpose, each with a shortcut marker below.
--
-- Rule 1.1: the console name "is shown to the management of the player's club and to league staff rather than publicly".
-- Production did not enforce it. public.profiles is readable by everyone (policy "profiles readable by all", USING true)
-- and authenticated held column SELECT on platform_gamertag, so any signed-in member could read all 195 console names on
-- file through the API (checked 2026-12-12: has_column_privilege('authenticated', 'public.profiles', 'platform_gamertag',
-- 'SELECT') true, anon's false). v4.91 scoped its column revoke to ban_reason and banned_by and never discussed console
-- names, so this was not a decision. The 2026-09-27 rulebook audit found it first (F-1-2 in
-- docs/audits/2026-09-27-rulebook-audit.md, confirmed by a second check), and it stayed open. Found again while checking
-- the privacy side of the commissioner's 2026-12-12 question about linking draft pool players to their ChelHead page.
-- That was ruled the same day (asked whether every club's management and league staff may see a pool player's console
-- name through a ChelHead link: "Yes, build it") and shipped as v5.37 through its own definer read,
-- public.draft_pool_console_names(season) (sql/2026-12-12-draft-chelhead-v537.sql). It reads the sign-up's copy
-- (season_registrations.platform_gamertag), not profiles, so this revoke does not touch it; Rule 1.1 names that draft pool
-- exception.
--
-- Same shape as v4.91 P1 (sql/2026-12-01-private-ban-grounds-v491.sql): authenticated loses SELECT on the one column, and
-- the readers go through one door, public.console_name(profile):
--   * the member's own (the You page and the sign-up and League profile forms show it back to them);
--   * any member's to league staff and commissioners (the Staff Desk's Console details, Rule 1.1); is_staff() and
--     is_commissioner() read the ban (v4.60, v4.95);
--   * a rostered player's to the management (Owner, GM, AGM: is_gm_of) of the club that holds their roster spot in the
--     current season (Rule 1.1 "the management of the player's club"), when that manager is neither banned nor barred
--     from management. is_gm_of reads neither, so the door reads both (is_banned, is_management_banned), as v5.37's draft
--     pool door does: every new role gate reads the ban (v4.60). No page reads this branch yet; it is the rule's.
-- shortcut: no page reads the management branch yet (Rule 1.1 "shown to the management of the player's club"), when Team
-- HQ shows a rostered player's console name to their club's management (2026-09-27 audit, F-1-2). Read it through this
-- door: F-1-2 named public.player_contact, which checks no caller (below).
--   Anyone else is refused 42501, as a column read now is, and so is a call with no signed-in user: with auth.uid() null
--   every comparison above is NULL, and `if not NULL` would fall through to the read.
-- Writes are unchanged: UPDATE on the column stays granted (the member's own row, the console lock of v5.29 decides), and
-- PostgREST returns only the selected columns, so `profiles.update ... select("id")` still works.
-- Also readable by managers, and NOT changed here: season_registrations.platform_gamertag (policy "managers read
-- registrations": every club manager reads every sign-up of every season, rostered players of other clubs included,
-- wider than the draft pool exception). Reported to the commissioner as an open question.
-- shortcut: every club manager reads every sign-up's console name, when the commissioner rules on who may read a
-- sign-up's console name.
-- Service-role readers (ingest-stats, pickup-import, discord-interactions, lfg-timers) skip grants: unaffected. Two of them,
-- the Drop-In queue card (discord-interactions) and its timer (lfg-timers), show a member who has no EA ID by their console
-- name in a public channel: NOT changed here, reported to the commissioner.
-- Closed in v5.50 (2026-12-13): both now show such a member by their site name, marked "(site name)", and never read
-- the console name (shared/drop-in-names.cjs; tools/dropin-card-name-v550.test.cjs). No database change was needed.
-- Also NOT closed here: EA files a player's box-score line under their console name, and game_stats.skater_name and
-- pickup_stats.skater_name, readable by anyone beside profile_id, carry it for most members who have played. What a public
-- box score shows is the commissioner's to decide; reported as an open question.
-- shortcut: public box scores carry EA's in-game name, the console name of most members who have played, when the
-- commissioner rules on what a public box score shows.
-- Also closed here (review, 2026-12-12), the one side door that confirmed a guess at the name itself: guard_ea_id_change,
-- the BEFORE INSERT guard of an EA ID change request, runs before the RLS check (ar_insert: profile_id = auth.uid()) and
-- compared what a request asks for with the NAMED profile, so a caller naming another member's profile got 22023 when a
-- guess at that console name was right and 42501 when it was wrong. Any caller: a signed-out visitor with the public key
-- too, since anon holds INSERT on the table (RLS decides, after the guard). Part 2 patches it to refuse a request for
-- anyone but the caller first, the same whatever it asks for. Staff, commissioners and the trusted writer (the service
-- role, app.role_grant) pass as before. No path files one for someone else: the case form files the member's own, and no
-- definer function, job or bot inserts one (checked 2026-12-12). Grant audit check 11d passes the guard only while that
-- refusal is in it: a re-creation from the v5.29 text, the newest full one in sql/, would drop it.
-- Left open, and minor (second review, 2026-12-12): require_registration_details, the BEFORE INSERT guard of a sign-up,
-- copies the NAMED member's console name when the caller sends none and refuses a sign-up without one, before the RLS
-- check (anon holds INSERT on season_registrations too). So any caller learns whether a member has a console name on
-- file, never what it is. Reported to the commissioner.
-- shortcut: a sign-up naming another member tells any caller whether that member has a console name on file, when a
-- change next touches require_registration_details or the commissioner asks for it closed.
-- Also left: public.player_contact(uuid) (2026-07-12, no sql/ record) returns any member's console details and checks no
-- caller. Only service_role may run it and nothing calls it (checked 2026-12-12, as the 2026-09-27 audit found). Never
-- grant it to an API role (check 11d lists it if anyone does); dropping it is open for the commissioner.
-- Nothing here posts to Discord or DMs anyone.
--
-- Rehearsal: sql/2026-12-12-private-console-name-v548.rehearsal.sql.
-- REHEARSAL (2026-12-13 ~10:45 AM ET, side session, one execute_sql transaction, rolled back; the seventh run, on the
-- v5.48 text after the Season 2 draft (built as v5.38, the change moved to v5.39, v5.40 and v5.48 as other releases
-- took those numbers, labels only); the sixth, 2026-12-12 ~3:40 PM ET, after the move to v5.39; the fifth, ~2:25 PM ET,
-- after the second review reworded the
-- door's refusal and keyed part 2's self-check on the guard's refusal line; the fourth, ~1:33 PM ET, after the review
-- showed a signed-out caller reaches the change-request side door too; the third, ~1:29 PM ET, after the review found
-- that door and asked for another club's manager; the second, ~12:51 PM ET, after the review found the manager's branch
-- read no ban; the first, ~12:10 PM ET; each passed the probes it then had): raised
-- "REHEARSAL OK (rolled back): R0 before: a member reads another member's console name true; a guess at it in a change
-- request: right 22023, wrong 42501; signed out: right 22023, wrong 42501; R1 record ran; R2 member column refused 42501,
-- star read refused 42501, named columns read true, own row updates 1, league read true; console_name: own true, another
-- member refused 42501, the club's management true, another club's management refused 42501, staff true, the commissioner
-- true, management barred refused 42501, banned manager refused 42501, no user refused 42501; anon reads the public
-- columns true, anon refused 42501; a guess at another member's console name in a change request: right 42501, wrong
-- 42501; signed out: right 42501, wrong 42501; their own, unchanged, 22023". Afterwards production still had
-- authenticated's SELECT on platform_gamertag, no console_name, guard_ea_id_change as it was, no rehearsal management ban,
-- no change request and no rehearsal audit row: nothing stuck. tools/sql/grant-audit.sql, with check 11d new here and
-- widened by the second and third reviews, returned three rows on production the same afternoon (~2:55 PM ET), each
-- cleared by a part: 4b console_name (part 1), and 11c authenticated's read and 11d trigger function guard_ea_id_change
-- (part 2).
--
-- Applied in two parts, so no page breaks at any moment: the live v5.37 pages read the column directly, and the v5.48
-- pages read it only through console_name. Part 1, the door, goes on before the v5.48 pages ship; between the parts
-- nothing changes for anyone, since the column is still readable. Part 2, the revoke and the self-checks, goes on after
-- the v5.48 pages are live and open tabs have taken the new build (the version check). The rehearsal runs both, in order.
-- Undo (a rollback of the site to a deploy from before v5.48, whose pages read the column directly): give the grant back
-- first, `grant select (platform_gamertag) on public.profiles to authenticated;`, then restore the deploy. console_name and
-- the guard_ea_id_change patch can stay: neither breaks an older page.

-- >>> part 1: the door (migration v548_console_name_door)
/* v5.48: a console name, to the member, league staff and commissioners, and their club's management (Rule 1.1) */
create or replace function public.console_name(p_profile uuid) returns text
  language plpgsql stable security definer set search_path to '' as $fn$
declare v_me uuid := auth.uid(); v text;
begin
  if p_profile is null then raise exception 'Name the member whose console name to read.' using errcode = '22004'; end if;
  if v_me is null or not (p_profile = v_me or public.is_staff() or public.is_commissioner()
          or (exists (select 1 from public.roster_spots rs
                       where rs.profile_id = p_profile and rs.season_id = public.current_season_id() and public.is_gm_of(rs.team_id))
              and not public.is_banned(v_me) and not public.is_management_banned(v_me))) then
    raise exception 'A console name is read here only by the member, their club''s management and league staff; while a player is in the draft pool, the draft room shows it to every club''s management (Rule 1.1).' using errcode = '42501';
  end if;
  select p.platform_gamertag into v from public.profiles p where p.id = p_profile;
  return v;
end $fn$;
revoke all on function public.console_name(uuid) from public, anon, authenticated;
grant execute on function public.console_name(uuid) to authenticated;

do $door$
begin
  if has_function_privilege('anon', 'public.console_name(uuid)', 'EXECUTE') or not has_function_privilege('authenticated', 'public.console_name(uuid)', 'EXECUTE') then
    raise exception 'v5.48 check: console_name grants';
  end if;
end
$door$;
-- <<< part 1
-- >>> part 2: the revoke (migration v548_private_console_name)
revoke select (platform_gamertag) on public.profiles from authenticated;

/* v5.48: the change-request side door. One anchored patch, asserted to match exactly once; CREATE OR REPLACE keeps grants */
do $patch$
declare v_def text := pg_get_functiondef('public.guard_ea_id_change()'::regprocedure); n int;
        a text := $a$  if new.type is distinct from 'ea_id_change' then return new; end if;
  select * into pr from public.profiles p where p.id = new.profile_id;$a$;
        b text := $b$  if new.type is distinct from 'ea_id_change' then return new; end if;
  /* v5.48 (Rule 1.1): BEFORE ROW triggers run before the RLS check, so comparing what a request for ANOTHER member asks
     for with their profile told any caller, a signed-out one with the public key included, whether a guess at their
     console name was right (22023, else 42501). A request for anyone but the caller is refused first, the same whatever
     it asks for; staff, commissioners and the trusted writer pass as before */
  if new.profile_id is distinct from auth.uid() and not (public.trusted_writer() or public.is_staff() or public.is_commissioner()) then
    raise exception 'A change request is filed by the member it is for (Rule 1.1).' using errcode = '42501';
  end if;
  select * into pr from public.profiles p where p.id = new.profile_id;$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.48: guard_ea_id_change anchor found % times', n; end if;
  execute replace(v_def, a, b);
end $patch$;

do $check$
begin
  if has_column_privilege('authenticated', 'public.profiles', 'platform_gamertag', 'SELECT') or has_column_privilege('anon', 'public.profiles', 'platform_gamertag', 'SELECT') then
    raise exception 'v5.48 check: an API role can still read profiles.platform_gamertag';
  end if;
  if not has_column_privilege('authenticated', 'public.profiles', 'platform_gamertag', 'UPDATE') then
    raise exception 'v5.48 check: authenticated lost UPDATE on platform_gamertag (members correct their own on You)';
  end if;
  if exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles'
              and c.column_name not in ('ban_reason', 'banned_by', 'platform_gamertag') and not has_column_privilege('authenticated', 'public.profiles', c.column_name, 'SELECT')) then
    raise exception 'v5.48 check: authenticated lost a profiles column it read before';
  end if;
  if has_function_privilege('anon', 'public.console_name(uuid)', 'EXECUTE') or not has_function_privilege('authenticated', 'public.console_name(uuid)', 'EXECUTE') then
    raise exception 'v5.48 check: console_name grants';
  end if;
  if position('if new.profile_id is distinct from auth.uid() and not (public.trusted_writer() or public.is_staff() or public.is_commissioner()) then' in pg_get_functiondef('public.guard_ea_id_change()'::regprocedure)) = 0 then
    raise exception 'v5.48 check: guard_ea_id_change still compares a request for another member';
  end if;
end
$check$;
-- <<< part 2
