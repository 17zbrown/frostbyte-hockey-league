-- v5.21 (2026-12-10): the St. Louis Blues join the league for Season 2, its eighth club.
-- Commissioner, 2026-12-10: "add the St Louis Blues to the league."
--
-- The Blues never played in the league, so this is a new teams row, not a return like the Kraken's (v5.18). It mirrors the
-- league's own door for a new club, office_found_owner_club (v4.19, v5.11): the row from public.nhl_franchises (code, club
-- name, city, primary color), founded in Season 2, in the first league; its Season 2 membership with no division (Season 2
-- has none); and Season 2's ownership snapshot row with no Owner, so an empty seat is a hold under Rule 2.5 and never an
-- ownership change (enforce_unsigned_contracts). The door's last step, seating an Owner from an application, is left out:
-- no Owner was named and no Season 2 owner application is pending, so the commissioner seats the front office separately.
-- The secondary color is the Blues' gold, so the Discord role carries their two colors; a commissioner can change either
-- in Clubs, where the logo is uploaded too (the other Season 2 crests went up that way).
--
-- Nothing posts: the row is inserted with every seat empty, so notify_mgmt_move returns before it renders anything, and a
-- season-list change has no notice. discord-sync's ensureClubRooms then builds the Blues' club role and room (every
-- season club missing them gets both) and writes the ids back; the role takes the crest once a logo is set.
-- Draft: Season 2 has no draft picks yet (the board is built for public.season_club_ids when the order is set), so the
-- Blues get their picks like every other club. start_draft refuses while any club lacks an Owner or a General Manager.

do $stl$
declare
  s2 uuid := public.current_season_id();
  v_f public.nhl_franchises%rowtype;
  v_league uuid; v_team uuid; n int;
begin
  if (select status from public.seasons where id = s2) <> 'upcoming' or (select number from public.seasons where id = s2) <> 2 then
    raise exception 'v5.21: the season in play is not the upcoming Season 2';
  end if;
  select * into v_f from public.nhl_franchises where code = 'STL';
  if v_f.code is null or v_f.club_name <> 'Blues' or v_f.city <> 'St. Louis' then
    raise exception 'v5.21: the St. Louis franchise row is not as expected';
  end if;
  if exists (select 1 from public.teams where upper(code) = 'STL' or name = v_f.club_name) then
    raise exception 'v5.21: a club with the code STL or the name Blues already exists';
  end if;
  if (select count(*) from public.season_club_ids(s2)) <> 7 then
    raise exception 'v5.21: Season 2 does not hold the seven clubs this was written against';
  end if;
  if exists (select 1 from public.draft_picks where season_number = 2) then
    raise exception 'v5.21: Season 2 already has draft picks, so the board would need the Blues added to it';
  end if;

  select id into v_league from public.leagues order by tier, sort_order limit 1;
  if v_league is null or v_league is distinct from (select distinct t.league_id from public.teams t where t.code in ('BOS','NYI','SEA')) then
    raise exception 'v5.21: the league for the new club is not the Season 2 clubs'' league';
  end if;
  insert into public.teams (code, name, city, division, color, color2, founded_season, league_id)
    values (v_f.code, v_f.club_name, v_f.city, null, v_f.color, '#fcb514', 2, v_league)
    returning id into v_team;

  /* team_joins_open_seasons has already added the club to Season 2 (the only season not complete); stated here as the door does */
  insert into public.team_seasons (season_id, team_id, division) values (s2, v_team, null)
    on conflict (season_id, team_id) do update set division = null;
  insert into public.season_owner_baseline (season_id, team_id, owner_profile_id) values (s2, v_team, null)
    on conflict (season_id, team_id) do nothing;
  perform public.log_admin_action('club_added', 'team', v_team::text,
    jsonb_build_object('club', v_f.franchise, 'code', v_f.code, 'season', 2, 'version', '5.21'));

  -- self-checks
  if (select count(*) from public.season_club_ids(s2)) <> 8 or not exists (select 1 from public.season_club_ids(s2) c where c = v_team) then
    raise exception 'v5.21: Season 2 does not list eight clubs with the Blues';
  end if;
  select count(*) into n from public.team_seasons where team_id = v_team;
  if n <> 1 or (select division from public.team_seasons where team_id = v_team) is not null then
    raise exception 'v5.21: the Blues belong to % seasons, or to Season 2 with a division', n;
  end if;
  if exists (select 1 from public.teams where id = v_team and (owner_profile_id is not null or gm_profile_id is not null or agm_profile_id is not null)) then
    raise exception 'v5.21: a Blues seat is filled';
  end if;
  if not exists (select 1 from public.season_owner_baseline where season_id = s2 and team_id = v_team and owner_profile_id is null) then
    raise exception 'v5.21: Season 2''s ownership snapshot has no Blues row';
  end if;
  if exists (select 1 from public.mgmt_move_pending where team_id = v_team) then
    raise exception 'v5.21: a management move was queued for the new club';
  end if;
end $stl$;

-- Rehearsal (2026-12-10): one transaction on the live database, rolled back by a closing raise, with row counts taken
-- before the block. T1: the row as written (franchise code, name, city and color, Blues gold second, founded in Season 2,
-- no division). T2: Season 2's clubs after it. T3: what the transaction wrote: one teams row, one team_seasons row, one
-- admin_audit row, and nothing queued to pg_net, no notification, transactions line, club notice, DM or role sync. T4: the
-- audit row. T5: s2_league (the Season 2 site's read) lists the club. A read afterward found no STL row.
-- Result: REHEARSAL OK: T1 row STL/Blues/St. Louis/#002f87/#fcb514/founded 2/div null; T2 S2 clubs BOS,CHI,COL,FLA,NYI,OTT,SEA,STL;
-- T3 deltas: queue 0, notifications 0, transactions 0, club_notices 0, dms 0, role_sync 0, admin_audit 1, team_seasons 1,
-- teams 1; T4 audit club_added team; T5 s2_league lists it true;

-- Applied as migration v521_st_louis_blues (2026-12-10); tools/sql/grant-audit.sql returned zero rows.
