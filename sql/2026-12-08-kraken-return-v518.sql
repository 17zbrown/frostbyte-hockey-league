-- v5.18 (2026-12-08): the Seattle Kraken return for Season 2, under new ownership.
-- Commissioner, 2026-12-08: "Bring back the Kraken team, logo, discord channel and role for season 2. New ownership goes to
-- Zurion, supported by Saqoy at the General Manager Position." Asked, they chose the usual notices (the seat notices, the
-- transactions feed and a #software-updates post for Rule S2.9) and to relink the Kraken's Season 1 EA club.
--
-- The Kraken's teams row was never deleted (v5.11c kept Season 1 history intact), so its logo, colors and code are still
-- there; it only left the season list. Two parts, applied in order:
--   Part 1 (v518_kraken_return): the Kraken join Season 2 in team_seasons (no division: Season 2 has none), and their
--     Season 1 EA club comes back from team_private onto the teams row (v5.11c saved it there "for its return"); the
--     team_private row is then deleted so the id lives in one place. No notices: nothing posts on a season-list change.
--     discord-sync's ensureClubRooms then builds a fresh club role and room for the new current club (both ids are null
--     since the Season 1 reap) and writes the ids back, and the role wears the club logo on the next icon pass.
--   Part 2 (v518b_kraken_seats), run only once the role and room exist, so the seat notices land in a room that is there:
--     the new Owner and General Manager are seated through _set_team_seat(..., 'office'), the same door as the office's
--     seat picker, without app.mgmt_quiet: each gets the "You are now the ..." notice, the transactions feed gets its two
--     "named" lines and the management triggers post as usual. Both are signed up for Season 2 and hold no other seat.

-- Part 1 ------------------------------------------------------------------------------------------------------------
do $p1$
declare
  sea uuid; s2 uuid := public.current_season_id(); n int; v_ea text;
begin
  select id into sea from public.teams where code = 'SEA' and name = 'Kraken' and city = 'Seattle';
  if sea is null then raise exception 'v5.18: the Kraken row is not there'; end if;
  if (select status from public.seasons where id = s2) <> 'upcoming' then
    raise exception 'v5.18: the season in play is not the upcoming Season 2';
  end if;
  if exists (select 1 from public.team_seasons where season_id = s2 and team_id = sea) then
    raise exception 'v5.18: the Kraken are already in the season';
  end if;
  if (select count(*) from public.team_seasons where season_id = s2) <> 6 then
    raise exception 'v5.18: Season 2 does not hold the six clubs this was written against';
  end if;
  if exists (select 1 from public.teams where id = sea and (owner_profile_id is not null or gm_profile_id is not null
             or agm_profile_id is not null or nullif(btrim(ea_club_id), '') is not null or logo_url is null)) then
    raise exception 'v5.18: the Kraken row is not as expected (seats, EA club or logo)';
  end if;

  insert into public.team_seasons (season_id, team_id, division) values (s2, sea, null);

  select ea_club_id into v_ea from public.team_private where team_id = sea;
  if nullif(btrim(v_ea), '') is null then raise exception 'v5.18: no saved EA club for the Kraken'; end if;
  if exists (select 1 from public.teams where ea_club_id = v_ea) then
    raise exception 'v5.18: another club holds the Kraken''s EA club';
  end if;
  update public.teams t set ea_club_id = p.ea_club_id, ea_club_name = p.ea_club_name
    from public.team_private p where p.team_id = t.id and t.id = sea;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'v5.18: the EA club was not relinked'; end if;
  delete from public.team_private where team_id = sea;

  if (select count(*) from public.season_club_ids(s2)) <> 7 or not exists (select 1 from public.season_club_ids(s2) c where c = sea) then
    raise exception 'v5.18: Season 2 does not list seven clubs with the Kraken';
  end if;
  if (select ea_club_id from public.teams where id = sea) is distinct from v_ea then
    raise exception 'v5.18: the Kraken do not hold their EA club';
  end if;
end $p1$;

-- Part 2 (after discord-sync has written the Kraken's discord_role_id and discord_channel_id) ----------------------------
do $p2$
declare
  sea uuid; s2 uuid := public.current_season_id();
  v_owner constant uuid := '1599e227-4bea-441b-a26a-82e92352f08b';
  v_gm    constant uuid := '07170f81-b769-470e-a3ad-d3e41a4ca328';
begin
  select id into sea from public.teams where code = 'SEA' and name = 'Kraken';
  if sea is null or not exists (select 1 from public.season_club_ids(s2) c where c = sea) then
    raise exception 'v5.18b: the Kraken are not in the season (run part 1 first)';
  end if;
  if exists (select 1 from public.teams where id = sea and (discord_role_id is null or discord_channel_id is null)) then
    raise exception 'v5.18b: the Kraken role and room are not built yet; wait for the discord-sync sweep';
  end if;
  if exists (select 1 from public.teams where id = sea and (owner_profile_id is not null or gm_profile_id is not null)) then
    raise exception 'v5.18b: a Kraken seat is no longer empty';
  end if;
  if exists (select 1 from public.teams where v_owner in (owner_profile_id, gm_profile_id, agm_profile_id)
                                           or v_gm in (owner_profile_id, gm_profile_id, agm_profile_id)) then
    raise exception 'v5.18b: the new Owner or GM already holds a seat';
  end if;
  if (select count(*) from public.season_registrations where season_id = s2 and profile_id in (v_owner, v_gm)) <> 2 then
    raise exception 'v5.18b: both must be signed up for Season 2';
  end if;
  if exists (select 1 from public.profiles where id in (v_owner, v_gm) and (banned or role <> 'member')) then
    raise exception 'v5.18b: the new Owner or GM is banned or holds a league office role';
  end if;

  perform public._set_team_seat(sea, 'owner', v_owner, 'office');
  perform public._set_team_seat(sea, 'gm', v_gm, 'office');

  if (select owner_profile_id is distinct from v_owner or gm_profile_id is distinct from v_gm from public.teams where id = sea) then
    raise exception 'v5.18b: the Kraken seats are wrong';
  end if;
  if (select count(*) from public.roster_spots where team_id = sea and season_id = s2 and profile_id in (v_owner, v_gm)) <> 2 then
    raise exception 'v5.18b: the two are not rostered on the Kraken';
  end if;
end $p2$;

-- Rehearsal (2026-12-08): both parts in one transaction on the live database, with stand-in Discord ids written between
-- them, rolled back by a closing raise. Rows the transaction wrote: team_seasons 1, roster_spots 2, contracts 2,
-- role_sync_queue 4, transactions 2 (the two "named" lines), notifications 4 (two "You are now the ..." and two "Added to
-- a roster"), club_notices 0, discord_dms 0, and 4 pg_net posts: two to the management-moves webhook and two to the
-- transactions webhook, the same posts any office seating sends. Result: REHEARSAL OK, clubs BOS,CHI,COL,FLA,NYI,OTT,SEA.
-- Applied: part 1 as v518_kraken_return (2026-12-09 02:58 UTC); the discord-sync sweep that followed built the Kraken
-- role and room, counted seven season clubs and set the role icon; part 2 as v518b_kraken_seats once both ids were
-- written: both seated and rostered, two feed lines, the four webhook posts answered 204. tools/sql/grant-audit.sql
-- returned zero rows after each part.
