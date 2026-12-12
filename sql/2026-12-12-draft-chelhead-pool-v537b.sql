-- v5.37b (2026-12-12): the ChelHead link's pool is the pick door's pool. Checking v5.37 on the live site (12:45 PM ET), the
-- draft room listed 116 pool players while public.draft_pool_console_names answered for 115. The one left out had held a
-- Season 2 roster spot that ended "suspended for the season" (v3.85: a season-long suspension takes a player off their
-- roster) and is not suspended now; the room lists them and the pick door takes them. A club may draft even a suspended
-- player (decided 2026-11-23): draft_make_pick refuses a player only when they hold a roster spot this season, are not
-- signed up (or declined), or are not draft-eligible. v5.37 had borrowed
-- _undrafted_left's "has held no roster spot this season" (roster_tenures), which is the test for the players the league
-- places with unused picks, where suspended and banned sign-ups stay out on purpose. That test would also have kept the
-- link off a player whose pick is reversed: draft_reverse_pick deletes the spot and sets the sign-up back to pending, and
-- the ended tenure stays.
--
-- The link's pool is now the pick door's: signed up and not declined, no roster spot this season (roster_spots), and
-- draft-eligible. As before, a banned member is left out (their console name is not shown), and so is a sign-up without a
-- console name. Who may read is unchanged. Only that one clause changes; CREATE OR REPLACE keeps the grants (EXECUTE to
-- authenticated alone), and the self-checks below check them again.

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
  /* v5.37b: the pick door's pool (draft_make_pick): no roster spot this season, so a player taken off a roster for a
     suspension, or whose pick is reversed, is back in it */
  return query
    select sr.profile_id, btrim(sr.platform_gamertag)
      from public.season_registrations sr
     where sr.season_id = v_season and sr.status <> 'declined'
       and btrim(coalesce(sr.platform_gamertag, '')) <> ''
       and not exists (select 1 from public.roster_spots rs where rs.season_id = v_season and rs.profile_id = sr.profile_id)
       and public.is_draft_eligible(sr.profile_id, v_season)
       and not public.is_banned(sr.profile_id);
end
$fn$;

-- Rehearsed 2026-12-12 (sql/2026-12-12-draft-chelhead-pool-v537b.rehearsal.sql), rolled back: signed out, a member with no
-- seat and an unknown season are refused; a Season 2 seat, staff and the commissioner each read the same 116 rows, exactly
-- the pick door's pool (none outside it, none missing, nobody twice), the room's 116 with them, the player with the ended
-- tenure among them; a pool player given a spot on the seat's club leaves the rows and is back once the spot is deleted,
-- though the tenure stays (a reversed pick); the seat is refused once barred from management, once its club is not in the
-- season and once banned; anon and PUBLIC have no EXECUTE. Afterwards the live body was still v5.37's, nothing kept.

-- self-checks
do $chk$
declare f regprocedure := 'public.draft_pool_console_names(integer)'::regprocedure; v_src text;
begin
  select prosrc into v_src from pg_proc where oid = f;
  if has_function_privilege('anon', f, 'EXECUTE') then raise exception 'v5.37b: anon may execute draft_pool_console_names'; end if;
  if has_function_privilege('public', f, 'EXECUTE') then raise exception 'v5.37b: PUBLIC may execute draft_pool_console_names'; end if;
  if not has_function_privilege('authenticated', f, 'EXECUTE') then raise exception 'v5.37b: authenticated lost EXECUTE'; end if;
  if not (select prosecdef from pg_proc where oid = f) then raise exception 'v5.37b: not SECURITY DEFINER'; end if;
  if (select provolatile from pg_proc where oid = f) <> 's' then raise exception 'v5.37b: not STABLE'; end if;
  if not exists (select 1 from pg_proc where oid = f and proconfig @> array['search_path=""']) then
    raise exception 'v5.37b: search_path is not empty';
  end if;
  if position('public.roster_tenures' in v_src) > 0 or position('from public.roster_spots rs where rs.season_id = v_season and rs.profile_id = sr.profile_id' in v_src) = 0 then
    raise exception 'v5.37b: the pool does not read this season''s roster spots';
  end if;
end
$chk$;

-- Applied 2026-12-12 at about 1:10 PM ET as migration v537b_draft_chelhead_pool (the function and the self-checks above).
-- Its self-checks passed; the md5 of the stored body equals that of the body here (affa4cfef20823021636dfbec13d8d06);
-- anon and PUBLIC have no EXECUTE and authenticated keeps it; tools/sql/grant-audit.sql returned zero rows. The site needs
-- no change: the draft room already asks this door and keeps the link to the players its own pool lists.
