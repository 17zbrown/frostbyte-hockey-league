-- v5.37 (2026-12-12): the draft player card links a pool player's EASHL stats on ChelHead, for club management and staff.
-- Commissioner, 2026-12-12: "are you able to add a link to each player's draft pool box that managers can click on to see
-- their stats from https://chelhead.com/home ? ... The site uses console gamertags to search players." Asked "Do you rule
-- that every club's management and league staff may see a pool player's console name through a ChelHead link, so I can
-- build it before tonight's draft?", the commissioner answered "Yes, build it".
--
-- ChelHead finds a player by the name EA reports, and EA reports the console name, not the EA ID: of the 35 members whose
-- two names differ and who have box scores, 34 appear in them under the console name (read 2026-12-12). Rule 1.1 keeps the
-- console name from the public, shown only to the player's own club management and to league staff. The ruling widens that
-- for the draft pool alone: the management of every club of the season may see a pool player's console name, through the
-- link, so a club can scout a player's EASHL record before it picks them. A drafted player leaves the pool, and their
-- console name goes back to their own club and staff.
--
-- public.draft_pool_console_names(p_season) is the one door, and the draft room never selects platform_gamertag itself:
--   who: a commissioner (is_commissioner() reads the ban), staff (is_staff() reads the ban and a staff suspension), or the
--        Owner, General Manager or Assistant GM of a club of that season (team_seasons) who is neither banned nor barred
--        from management (v4.60: every new role gate reads the ban; v5.20: a management ban). Anyone else, and anyone signed
--        out, is refused 42501 with the rule's words.
--   what: one row per player still in the season's pool: signed up and not declined, with no roster spot this season
--        (roster_tenures records every spot, so a drafted, filled or waived player is out), draft-eligible
--        (is_draft_eligible: registered by the cutoff, not barred for Discord conduct) and not banned. A suspended player
--        stays in, because a club may still draft them (decided 2026-11-23, see _undrafted_left). The console name is the
--        sign-up's (v5.28: the office's corrections reach the sign-up; v5.29: players cannot change it themselves), and a
--        sign-up without one has no row.
--   p_season is the season NUMBER, as the draft room knows it (drSeasonNo(), start_draft's p_season_number); an unknown
--        number is refused P0002.
-- A read only: STABLE, it writes nothing. EXECUTE goes to authenticated alone.

create or replace function public.draft_pool_console_names(p_season integer)
returns table (profile_id uuid, console_name text)
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_me uuid := auth.uid();
  v_season uuid;
begin
  select s.id into v_season from public.seasons s where s.number = p_season;
  if v_season is null then
    raise exception 'No Season %.', p_season using errcode = 'P0002';
  end if;
  /* v5.37 (commissioner, 2026-12-12: "Yes, build it"): a commissioner, staff, or a seat of a club of this season that is
     neither banned nor barred from management */
  if v_me is null or not (
       public.is_commissioner() or public.is_staff()
       or (exists (select 1 from public.team_seasons ts join public.teams t on t.id = ts.team_id
                    where ts.season_id = v_season
                      and v_me in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id))
           and not public.is_banned(v_me) and not public.is_management_banned(v_me))) then
    raise exception 'Console names are for club management and league staff (Rule 1.1).' using errcode = '42501';
  end if;
  return query
    select sr.profile_id, btrim(sr.platform_gamertag)
      from public.season_registrations sr
     where sr.season_id = v_season and sr.status <> 'declined'
       and btrim(coalesce(sr.platform_gamertag, '')) <> ''
       and not exists (select 1 from public.roster_tenures rt where rt.season_id = v_season and rt.profile_id = sr.profile_id)
       and public.is_draft_eligible(sr.profile_id, v_season)
       and not public.is_banned(sr.profile_id);
end
$fn$;

revoke all on function public.draft_pool_console_names(integer) from public, anon, authenticated;
grant execute on function public.draft_pool_console_names(integer) to authenticated;

-- Rehearsed 2026-12-12 (sql/2026-12-12-draft-chelhead-v537.rehearsal.sql), rolled back: signed out, a member with no seat
-- and an unknown season are refused; a Season 2 seat, staff and the commissioner each read the same 115 rows, exactly the
-- pool (none rostered, declined, ineligible or banned, none missing, nobody twice); the same seat is refused once barred
-- from management, once its club is not in the season and once banned; anon and PUBLIC have no EXECUTE.

-- self-checks
do $chk$
declare f regprocedure := 'public.draft_pool_console_names(integer)'::regprocedure;
begin
  if has_function_privilege('anon', f, 'EXECUTE') then raise exception 'v5.37: anon may execute draft_pool_console_names'; end if;
  if not has_function_privilege('authenticated', f, 'EXECUTE') then raise exception 'v5.37: authenticated lost EXECUTE'; end if;
  if not (select prosecdef from pg_proc where oid = f) then raise exception 'v5.37: not SECURITY DEFINER'; end if;
  if (select provolatile from pg_proc where oid = f) <> 's' then raise exception 'v5.37: not STABLE'; end if;
  if not exists (select 1 from pg_proc where oid = f and proconfig @> array['search_path=""']) then
    raise exception 'v5.37: search_path is not empty';
  end if;
end
$chk$;

-- Applied 2026-12-12 at about 12:15 PM ET as migration v537_draft_chelhead (the function, the revoke and grant, and the
-- self-checks above), before the site's v5.37 shipped: nothing calls the door until the draft room does, and the room's
-- first ask then finds it. Its self-checks passed; the md5 of the stored body equals that of the body here
-- (25869c5db2e2465de375b269c851ed0a); tools/sql/grant-audit.sql, with draft_pool_console_names in check 4b, returned zero rows.
