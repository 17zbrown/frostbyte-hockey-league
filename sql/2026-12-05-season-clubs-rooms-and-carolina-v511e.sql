-- v5.11 data fixes (2026-12-06 UTC, commissioner, 2026-12-05): two direct changes after the Season 2 club switch (v511c).
-- No schema change; run by the main session through execute_sql as single DO blocks with their own checks (atomic: any
-- failed check rolled the block back). No Discord or EA id is written here (the repo is public); every id was read from the
-- rows at run time. The ids are kept privately in ~/Developer/cghl-private/retired-clubs/season1-club-ids.md.
--
-- 1. "you can delete the season 1 team discord channels. Even the teams that are staying for season 2 can use a fresh
--    discord channel." The eight Season 1 club rooms (the discord_channel_id of BOS NYI DAL DET PIT SEA UTA VAN, each
--    matched by id to its channel in the Clubs category first: bruins, islanders, red-wings, canucks, penguins, mammoth,
--    kraken, stars) were queued in app_config.discord_reap and the eight discord_channel_id values nulled in the same
--    block. The next discord-sync sweep deleted the eight rooms (reapedChannels 8, errCount 0) and, Boston and the
--    Islanders being Season 2 clubs with no room, built fresh #bruins and #islanders rooms. Their Season 1 messages are
--    gone with the old rooms, as the commissioner chose.
do $rooms$
declare ids text[]; cur jsonb; n int;
begin
  select array_agg(discord_channel_id order by code) into ids from public.teams
   where code in ('BOS','NYI','DAL','DET','PIT','SEA','UTA','VAN') and discord_channel_id is not null;
  if coalesce(array_length(ids, 1), 0) <> 8 then raise exception 'expected 8 Season 1 club rooms, found %', coalesce(array_length(ids, 1), 0); end if;
  cur := coalesce((select value::jsonb from public.app_config where key = 'discord_reap'), '{"roles":[],"channels":[]}'::jsonb);
  cur := jsonb_set(cur, '{channels}', (select to_jsonb(array(select distinct x from (select jsonb_array_elements_text(coalesce(cur->'channels', '[]'::jsonb)) x union select unnest(ids)) y))));
  if not (cur ? 'roles') then cur := cur || '{"roles":[]}'::jsonb; end if;
  insert into public.app_config (key, value) values ('discord_reap', cur::text) on conflict (key) do update set value = excluded.value;
  update public.teams set discord_channel_id = null where code in ('BOS','NYI','DAL','DET','PIT','SEA','UTA','VAN') and discord_channel_id = any (ids);
  get diagnostics n = row_count;
  if n <> 8 then raise exception 'cleared % rooms, expected 8', n; end if;
end $rooms$;

-- 2. "remove the hurricanes." Carolina (CAR, added by v511c, never played, no seat, no spot, no pick, no game) was
--    removed from the league: every row referencing it was counted first across all 45 foreign keys to public.teams (only
--    its Season 2 team_seasons row and its empty season_owner_baseline row), its role and room were queued in
--    discord_reap, the baseline row deleted and the teams row deleted (team_seasons cascades). Season 2 is now BOS CBJ CHI
--    COL FLA NYI OTT; the next sweep deleted the Hurricanes role and room (seasonClubs 7, errCount 0). Season 1 untouched.
--    Asked how a seven-club Season 2 schedules (one club rests each slot, about 46 games each): "we will find an 8th before
--    the season starts so do not mess with anything". So the schedule shape and the rule text are left as they are; Rule
--    S2.9 still names eight clubs including Carolina until the eighth club is known.
do $car$
declare t public.teams; cur jsonb; n int; s2 text;
begin
  select * into t from public.teams where code = 'CAR';
  if t.id is null then raise exception 'CAR not found'; end if;
  if t.owner_profile_id is not null or t.gm_profile_id is not null or t.agm_profile_id is not null then raise exception 'CAR has a seat'; end if;
  if t.discord_role_id is null or t.discord_channel_id is null then raise exception 'CAR role or room id missing'; end if;
  cur := coalesce((select value::jsonb from public.app_config where key = 'discord_reap'), '{"roles":[],"channels":[]}'::jsonb);
  cur := jsonb_build_object(
    'roles', to_jsonb(array(select distinct x from (select jsonb_array_elements_text(coalesce(cur->'roles','[]'::jsonb)) x union select t.discord_role_id) y)),
    'channels', to_jsonb(array(select distinct x from (select jsonb_array_elements_text(coalesce(cur->'channels','[]'::jsonb)) x union select t.discord_channel_id) y)));
  insert into public.app_config (key, value) values ('discord_reap', cur::text) on conflict (key) do update set value = excluded.value;
  delete from public.season_owner_baseline where team_id = t.id;
  delete from public.teams where id = t.id;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'deleted % teams rows', n; end if;
  select string_agg(tm.code, ',' order by tm.code) into s2 from public.team_seasons ts join public.teams tm on tm.id = ts.team_id
   join public.seasons s on s.id = ts.season_id where s.number = 2;
  if s2 is distinct from 'BOS,CBJ,CHI,COL,FLA,NYI,OTT' then raise exception 'Season 2 is %', s2; end if;
  if (select count(*) from public.team_seasons ts join public.seasons s on s.id = ts.season_id where s.number = 1) <> 8 then raise exception 'Season 1 changed'; end if;
end $car$;
-- Read back on the live server afterwards: club roles Bruins, Islanders, Senators, Panthers, Blue Jackets, Avalanche,
-- Blackhawks; club rooms blackhawks, avalanche, blue-jackets, panthers, senators, islanders, bruins.
