-- v5.11c (2026-12-05), release step (c): the Season 2 clubs. Run ONLY after release step (b) is live: the code that reads
-- club membership pushed (site, bot VM) and the Edge jobs redeployed. Before that, discord-sync still walks every teams row
-- and would rebuild a role and a room for each departing club within minutes of this switch. The preconditions refuse
-- unless a discord-sync run on the v5.11 build wrote its result (app_config rl_discord-sync_result, with the seasonClubs
-- field only that build writes) in the last 15 minutes.
--
-- The rulings (commissioner, 2026-12-05):
--   "Our 7 teams for season 2 will be the following: Ottawa Senators, Boston Bruins, Florida Panthers, New York Islanders,
--   Columbus Blue Jackets, Chicago Blackhawks, Colorado Avalanche, Carolina Hurricanes" (asked, confirmed: all eight).
--   "If the teams existed in season 1, keep their same roles. For the new teams, change the now unused teams' roles to the
--   new teams or delete them and add the new teams roles if that is easier. Keep the unused Club Ids somewhere safe for me in
--   case that team needs to come back later but do not display the old team IDs publicly on the site or discord."
--   "Keep S1 history intact": the six departing clubs stay in Season 1's records under their real names.
--   "remove conferences for season 2. The top 4 teams in points make the playoffs and the bracket will be 1 v4 and 2 v 3."
--
-- What it does, in one transaction:
--   1. Adds OTT, FLA, CBJ, CHI, COL and CAR from public.nhl_franchises (code, city, club name, primary color), founded in
--      Season 2, in the league the existing clubs play in, with no division. Their second color, crest and EA club are set
--      afterwards in the Control Center; discord-sync creates each one's role and room, as it does for any club without.
--   2. Season 2's clubs become BOS, NYI and the six new ones, none with a division (one table). The six departing clubs
--      (DAL, DET, PIT, SEA, UTA, VAN) leave Season 2 and keep Season 1, East and West as they were.
--   3. seasons.playoff_field = 4 for Season 2 (the column is the playoffs record's): the top four by points qualify, 1 v 4
--      and 2 v 3, the winners meet in the final. Season 1 stays null, so its records and bracket are unchanged.
--   4. Season 2's ownership snapshot (season_owner_baseline, taken at the season start) is swapped to the eight Season 2
--      clubs: the six departing rows leave and the six new clubs get a row with no Owner (none was seated at the start; an
--      empty seat at the start is a hold under Rule 2.5, never an ownership change).
--   5. The departing clubs' EA club id and name are copied into public.team_private (no API role can read it) and then
--      cleared on public.teams, whose EA columns the public key can read. The importer and the bot match EA ids across every
--      teams row, so an id left there could also credit a new club's game to a club that left.
--   6. Their six Discord roles are queued for deletion (app_config.discord_reap, explicit ids read from the rows here and
--      merged with any reap already pending; the next discord-sync sweep deletes exactly those and clears the key) and
--      their discord_role_id is cleared. Deleted, not renamed: a renamed role would relabel every Season 1 post that
--      mentions it and keep the old crest. Their discord_channel_id is KEPT: each room keeps its history, and once its role
--      is gone it is visible to the league office only.
--
-- No Discord id or EA id is written in this file (the repo is public; tools/s2-privacy.test.cjs). Every id is read from the
-- rows at run time.
--
-- NOT APPLIED YET. The main session rehearses it (the commented section at the end) after v5.11 and the playoffs record
-- are applied, applies it as migration v511c_season_clubs_switch, runs tools/sql/grant-audit.sql (zero rows) and records
-- both results here.

-- preconditions: refuse, and change nothing, unless the database is exactly where the switch expects it
do $pre$
begin
  if to_regclass('public.team_seasons') is null or to_regclass('public.team_private') is null then
    raise exception 'v5.11c: apply sql/2026-12-05-season-clubs-v511.sql first';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'seasons' and column_name = 'playoff_field') then
    raise exception 'v5.11c: apply the playoffs record first (seasons.playoff_field)';
  end if;
  if (select count(*) from public.teams where code in ('BOS','NYI','DAL','DET','PIT','SEA','UTA','VAN')) <> 8 then
    raise exception 'v5.11c: the eight Season 1 clubs are not all on public.teams';
  end if;
  if exists (select 1 from public.teams where code in ('OTT','FLA','CBJ','CHI','COL','CAR')) then
    raise exception 'v5.11c: a Season 2 club code is already on public.teams (has the switch run?); read teams first';
  end if;
  if (select count(*) from public.nhl_franchises where code in ('OTT','FLA','CBJ','CHI','COL','CAR')) <> 6 then
    raise exception 'v5.11c: public.nhl_franchises lacks one of the six new codes';
  end if;
  if (select count(distinct league_id) from public.teams where code in ('BOS','NYI')) <> 1
     or exists (select 1 from public.teams where code in ('BOS','NYI') and league_id is null) then
    raise exception 'v5.11c: BOS and NYI do not share one league';
  end if;
  /* v5.11 (review 2026-12-05): release step (b) is live. The v5.11 discord-sync writes seasonClubs, the number of clubs it
     read for the season in play, into its per-run result; the build before it never wrote that field, and its crash
     record carries none either. Without a fresh record carrying it, the old sweep may still be the one running, and it
     would rebuild a role and a room for each departing club within minutes of this switch. app_config.value is text */
  if not exists (select 1 from public.app_config c
                  where c.key = 'rl_discord-sync_result'
                    and jsonb_typeof(c.value::jsonb -> 'seasonClubs') = 'number'
                    and (c.value::jsonb ->> 'at')::timestamptz > now() - interval '15 minutes') then
    raise exception 'v5.11c: no discord-sync run on the v5.11 build in the last 15 minutes (app_config rl_discord-sync_result has no fresh seasonClubs); redeploy the Edge jobs (release step b) and wait for a sweep';
  end if;
  /* the draft order and the schedule are built from the season's clubs: built before the switch, they hold the wrong ones */
  if exists (select 1 from public.draft_picks where season_number = 2)
     or exists (select 1 from public.games g join public.seasons s on s.id = g.season_id where s.number = 2) then
    raise exception 'v5.11c: Season 2 already has draft picks or games; clear them before the switch';
  end if;
  /* a departing club holds nothing in Season 2 (read 2026-12-05: no spot, contract, offer, open trade or seat) */
  if exists (select 1 from public.teams t where t.code in ('DAL','DET','PIT','SEA','UTA','VAN')
              and (t.owner_profile_id is not null or t.gm_profile_id is not null or t.agm_profile_id is not null))
     or exists (select 1 from public.roster_spots rs join public.seasons s on s.id = rs.season_id and s.number = 2
                  join public.teams t on t.id = rs.team_id where t.code in ('DAL','DET','PIT','SEA','UTA','VAN'))
     or exists (select 1 from public.contracts c join public.teams t on t.id = c.team_id
                 where t.code in ('DAL','DET','PIT','SEA','UTA','VAN') and c.status in ('active','signed'))
     or exists (select 1 from public.contract_offers o join public.teams t on t.id = o.from_team_id
                 where t.code in ('DAL','DET','PIT','SEA','UTA','VAN') and o.status in ('pending','countered'))
     or exists (select 1 from public.trades tr join public.teams t on t.id in (tr.from_team_id, tr.to_team_id)
                 where t.code in ('DAL','DET','PIT','SEA','UTA','VAN') and tr.status = 'proposed') then
    raise exception 'v5.11c: a departing club still holds a seat, a Season 2 spot, a live contract, an open offer or an open trade';
  end if;
end $pre$;

-- 1. the six new clubs (team_joins_open_seasons also adds each to Season 2; step 2 sets it explicitly)
insert into public.teams (code, name, city, division, color, founded_season, league_id)
select f.code, f.club_name, f.city, null, f.color, 2, (select distinct t.league_id from public.teams t where t.code in ('BOS','NYI'))
  from public.nhl_franchises f
 where f.code in ('OTT','FLA','CBJ','CHI','COL','CAR');

-- 2. Season 2's clubs: BOS, NYI and the six new ones, with no division
delete from public.team_seasons ts using public.seasons s, public.teams t
 where s.id = ts.season_id and s.number = 2 and t.id = ts.team_id and t.code in ('DAL','DET','PIT','SEA','UTA','VAN');
insert into public.team_seasons (season_id, team_id, division)
select s.id, t.id, null from public.seasons s, public.teams t
 where s.number = 2 and t.code in ('BOS','NYI','OTT','FLA','CBJ','CHI','COL','CAR')
on conflict (season_id, team_id) do update set division = null;

-- 3. one table, the top four
update public.seasons set playoff_field = 4 where number = 2;

-- 4. Season 2's ownership snapshot follows its clubs
delete from public.season_owner_baseline b using public.seasons s, public.teams t
 where s.id = b.season_id and s.number = 2 and t.id = b.team_id and t.code in ('DAL','DET','PIT','SEA','UTA','VAN');
insert into public.season_owner_baseline (season_id, team_id, owner_profile_id)
select s.id, t.id, null from public.seasons s, public.teams t
 where s.number = 2 and t.code in ('OTT','FLA','CBJ','CHI','COL','CAR')
on conflict (season_id, team_id) do nothing;

-- 5 and 6. the EA clubs go private, the roles go to the reap, the rooms stay
do $move$
declare
  v_codes constant text[] := array['DAL','DET','PIT','SEA','UTA','VAN'];
  v_n int; v_roles jsonb; v_old jsonb;
begin
  if exists (select 1 from public.teams t where t.code = any (v_codes) and nullif(btrim(t.ea_club_id), '') is null) then
    raise exception 'v5.11c: a departing club has no EA club on its row, so there is nothing to keep for it; read teams first';
  end if;
  /* a plain insert: a row already there fails loudly rather than being overwritten */
  insert into public.team_private (team_id, ea_club_id, ea_club_name, note)
  select t.id, t.ea_club_id, t.ea_club_name,
         'Season 1 club; its EA club, saved at the Season 2 switch (v5.11c, 2026-12-05) for its return'
    from public.teams t where t.code = any (v_codes);
  get diagnostics v_n = row_count;
  if v_n <> 6 then raise exception 'v5.11c: % EA clubs saved, six expected', v_n; end if;
  if exists (select 1 from public.team_private p join public.teams t on t.id = p.team_id
              where t.code = any (v_codes) and (p.ea_club_id is distinct from t.ea_club_id or p.ea_club_name is distinct from t.ea_club_name)) then
    raise exception 'v5.11c: a saved EA club differs from its row';
  end if;
  update public.teams set ea_club_id = null, ea_club_name = null where code = any (v_codes);

  /* text values, so the list holds JSON strings: a JSON number loses digits in the sweep's JSON.parse and Discord answers
     the wrong id with 404, which the reap counts as done (the v4.78b trap) */
  select coalesce(jsonb_agg(t.discord_role_id order by t.code), '[]'::jsonb) into v_roles
    from public.teams t where t.code = any (v_codes) and nullif(btrim(t.discord_role_id), '') is not null;
  if jsonb_array_length(v_roles) <> 6 then
    raise exception 'v5.11c: % departing club roles found on their rows, six expected; read teams first', jsonb_array_length(v_roles);
  end if;
  select value::jsonb into v_old from public.app_config where key = 'discord_reap';
  insert into public.app_config (key, value, updated_at)
  values ('discord_reap', jsonb_build_object(
            'roles', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from jsonb_array_elements(coalesce(v_old->'roles', '[]'::jsonb) || v_roles) x),
            'channels', coalesce(v_old->'channels', '[]'::jsonb))::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
  update public.teams set discord_role_id = null where code = any (v_codes);
end $move$;

-- self-checks: each must hold, or the switch fails and nothing is applied
do $check$
declare v_s1 uuid; v_s2 uuid; v_reap jsonb;
begin
  select id into v_s1 from public.seasons where number = 1;
  select id into v_s2 from public.seasons where number = 2;
  /* Season 1 untouched: the eight clubs that played it, East and West as they were */
  if (select string_agg(t.code || ':' || coalesce(ts.division, '-'), ',' order by t.code)
        from public.team_seasons ts join public.teams t on t.id = ts.team_id where ts.season_id = v_s1)
     is distinct from 'BOS:East,DAL:West,DET:East,NYI:East,PIT:East,SEA:West,UTA:West,VAN:West' then
    raise exception 'v5.11c check: Season 1''s clubs or divisions changed';
  end if;
  /* Season 2: exactly the eight ruled clubs, no division */
  if (select string_agg(t.code || ':' || coalesce(ts.division, '-'), ',' order by t.code)
        from public.team_seasons ts join public.teams t on t.id = ts.team_id where ts.season_id = v_s2)
     is distinct from 'BOS:-,CAR:-,CBJ:-,CHI:-,COL:-,FLA:-,NYI:-,OTT:-' then
    raise exception 'v5.11c check: Season 2 is not the eight ruled clubs without divisions';
  end if;
  if (select count(*) from public.season_club_ids()) <> 8
     or exists (select 1 from public.season_club_ids() c(id) join public.teams t on t.id = c.id
                 where t.code in ('DAL','DET','PIT','SEA','UTA','VAN')) then
    raise exception 'v5.11c check: the current season reads the wrong clubs';
  end if;
  if (select playoff_field from public.seasons where id = v_s2) is distinct from 4
     or (select playoff_field from public.seasons where id = v_s1) is not null then
    raise exception 'v5.11c check: playoff_field (Season 2 four, Season 1 untouched)';
  end if;
  if (select string_agg(t.code, ',' order by t.code) from public.season_owner_baseline b join public.teams t on t.id = b.team_id where b.season_id = v_s2)
     is distinct from 'BOS,CAR,CBJ,CHI,COL,FLA,NYI,OTT' then
    raise exception 'v5.11c check: Season 2''s ownership snapshot is not its eight clubs';
  end if;
  if exists (select 1 from public.teams t join public.nhl_franchises f on f.code = t.code
              where t.code in ('OTT','FLA','CBJ','CHI','COL','CAR')
                and (t.founded_season is distinct from 2 or t.division is not null or t.name is distinct from f.club_name
                     or t.city is distinct from f.city or t.color is distinct from f.color
                     or t.league_id is distinct from (select b.league_id from public.teams b where b.code = 'BOS')
                     or t.owner_profile_id is not null or t.gm_profile_id is not null or t.agm_profile_id is not null))
     or (select count(*) from public.teams where code in ('OTT','FLA','CBJ','CHI','COL','CAR')) <> 6 then
    raise exception 'v5.11c check: a new club is not as nhl_franchises gives it';
  end if;
  /* no EA club and no Discord role held by two rows (the unique indexes hold it; asserted anyway) */
  if exists (select 1 from public.teams where nullif(ea_club_id, '') is not null group by ea_club_id having count(*) > 1)
     or exists (select 1 from public.teams where nullif(discord_role_id, '') is not null group by discord_role_id having count(*) > 1) then
    raise exception 'v5.11c check: an EA club or a Discord role is held by two clubs';
  end if;
  if exists (select 1 from public.teams where code in ('DAL','DET','PIT','SEA','UTA','VAN')
              and (ea_club_id is not null or ea_club_name is not null or discord_role_id is not null or discord_channel_id is null)) then
    raise exception 'v5.11c check: a departing club still holds an EA club or a role, or lost its room';
  end if;
  if (select count(*) from public.team_private p join public.teams t on t.id = p.team_id
       where t.code in ('DAL','DET','PIT','SEA','UTA','VAN') and nullif(btrim(p.ea_club_id), '') is not null) <> 6 then
    raise exception 'v5.11c check: the six EA clubs are not all kept';
  end if;
  select value::jsonb into v_reap from public.app_config where key = 'discord_reap';
  if v_reap is null or jsonb_typeof(v_reap->'roles') <> 'array' or jsonb_typeof(v_reap->'channels') <> 'array'
     or jsonb_array_length(v_reap->'roles') < 6
     or exists (select 1 from jsonb_array_elements(v_reap->'roles') e where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[0-9]{17,19}$')
     or exists (select 1 from jsonb_array_elements_text(v_reap->'roles') r(id) join public.teams t on t.discord_role_id = r.id) then
    raise exception 'v5.11c check: the reap list must hold the six roles as snowflake strings and no role a club still uses';
  end if;
  if exists (select 1 from jsonb_array_elements(public.draft_management_gaps()) g
              where (g->>'code') not in ('BOS','NYI','OTT','FLA','CBJ','CHI','COL','CAR')) then
    raise exception 'v5.11c check: the draft''s front-office check names a club outside Season 2';
  end if;
end $check$;

-- REHEARSAL RESULT (2026-12-05, main session, one transaction on the live database through the Supabase CLI, after v511 and
-- v511b were applied and a discord-sync sweep on the v5.11 build had reported seasonClubs 8; rolled back by the closing
-- raise): REHEARSAL OK (rolled back): T1 teams 14, DAL [{n 1, West}], OTT [{n 2, null}], BOS [{n 1, East}, {n 2, null}],
-- ea key false; T2 gaps BOS,CAR,CBJ,CHI,COL,FLA,NYI,OTT; T3 board BOS,CAR,CBJ,CHI,COL,FLA,NYI,OTT, picks 72 (the probe
-- passes 9 rounds; the real board is drawn with the season's 10); T4 Dallas Stars a club false, Ottawa Senators true;
-- T5 a DAL spot refused by the guard; T6 reap roles 6, kept rooms 6, new clubs without a role 6; T7 anon refused 42501.
-- Applied as migration v511c_season_clubs_switch (2026-12-05 about 01:25 UTC, schema_migrations record in the same
-- transaction). Read back: Season 1 BOS:East,DAL:West,DET:East,NYI:East,PIT:East,SEA:West,UTA:West,VAN:West; Season 2
-- BOS,CAR,CBJ,CHI,COL,FLA,NYI,OTT with no division; playoff_field 4; team_private 6 rows; teams.ea_club_id kept on BOS and
-- NYI only. The next sweep reaped the six roles (reapedRoles 6, errCount 0) and created roles and rooms for the six new
-- clubs; the six old rooms remain, visible to the league office only. tools/sql/grant-audit.sql returned zero rows.

-- REHEARSAL (for the main session; not run by the agent that wrote this). One execute_sql call on production, after v5.11
-- and the playoffs record are applied and release step (b) is live (the precondition reads a discord-sync result under 15
-- minutes old carrying seasonClubs; rehearsed earlier, it refuses there, which is the guard working): BEGIN; this record's text from the $pre$ block through the $check$ block; the probe
-- block below. The probe ends in an uncaught raise, so everything rolls back; a sweep cannot read an uncommitted reap, so
-- no role is deleted. Record the result here and in the header before applying.
--
-- ---- REHEARSAL BEGIN ----
-- begin;
-- -- (the record's text here)
-- do $r$
-- declare
--   k uuid := (select id from public.profiles where role = 'commissioner' and not banned order by created_at limit 1);
--   s2 uuid := (select id from public.seasons where number = 2);
--   pl uuid := (select r.profile_id from public.season_registrations r where r.season_id = s2 and r.status <> 'declined'
--                 and not exists (select 1 from public.roster_spots rs where rs.season_id = s2 and rs.profile_id = r.profile_id)
--                 and not public.is_banned(r.profile_id) and not public.is_suspended(r.profile_id) limit 1);
--   m jsonb; out text := ''; e text;
-- begin
--   perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
--   m := public.s2_league(2, array['teams'], null);
--   out := out || ' T1 teams ' || jsonb_array_length(m->'teams')
--          || ', DAL ' || (select e2->'seasons' from jsonb_array_elements(m->'teams') e2 where e2->>'code' = 'DAL')
--          || ', OTT ' || (select e2->'seasons' from jsonb_array_elements(m->'teams') e2 where e2->>'code' = 'OTT')
--          || ', BOS ' || (select e2->'seasons' from jsonb_array_elements(m->'teams') e2 where e2->>'code' = 'BOS')
--          || ', ea key ' || (position('ea_club_id' in m::text) > 0) || ';';
--   out := out || ' T2 gaps ' || (select string_agg(g->>'code', ',' order by g->>'code') from jsonb_array_elements(public.draft_management_gaps()) g) || ';';
--   m := public.generate_draft_board(2, 9, 'random', null);
--   out := out || ' T3 board ' || (select string_agg(c, ',' order by c) from jsonb_array_elements_text(m->'codes') c)
--          || ', picks ' || (select count(*) from public.draft_picks where season_number = 2) || ';';
--   delete from public.draft_picks where season_number = 2;
--   out := out || ' T4 Dallas Stars a club ' || public._owner_club_exists('Dallas Stars') || ', Ottawa Senators ' || public._owner_club_exists('Ottawa Senators') || ';';
--   begin insert into public.roster_spots (season_id, team_id, profile_id, jersey_number, position, salary, origin)
--           values (s2, (select id from public.teams where code = 'DAL'), pl, 98, 'C', 750000, 'office'); out := out || ' T5 a DAL spot went in;';
--   exception when others then get stacked diagnostics e = message_text; out := out || ' T5 a DAL spot refused by the guard ' || (e like 'The Stars do not play in Season 2%') || ';'; end;
--   out := out || ' T6 reap roles ' || jsonb_array_length((select value::jsonb from public.app_config where key = 'discord_reap')->'roles')
--          || ', kept rooms ' || (select count(*) from public.teams where code in ('DAL','DET','PIT','SEA','UTA','VAN') and discord_channel_id is not null)
--          || ', new clubs without a role ' || (select count(*) from public.teams where code in ('OTT','FLA','CBJ','CHI','COL','CAR') and discord_role_id is null) || ';';
--   begin
--     set local role anon;
--     perform 1 from public.team_private limit 1;
--     out := out || ' T7 anon read team_private;';
--   exception when insufficient_privilege then out := out || ' T7 anon refused 42501;'; end;
--   reset role;
--   raise exception 'REHEARSAL OK (rolled back):%', out;
-- end $r$;
-- ---- REHEARSAL END ----
-- Expected: T1 teams 14, DAL [{"n": 1, "division": "West"}], OTT [{"n": 2, "division": null}], BOS [{"n": 1, "division":
-- "East"}, {"n": 2, "division": null}], ea key false; T2 BOS,CAR,CBJ,CHI,COL,FLA,NYI,OTT (any seated since drop out); T3
-- board BOS,CAR,CBJ,CHI,COL,FLA,NYI,OTT, picks 72; T4 false, true; T5 refused by the guard true; T6 6 (more if a reap was
-- pending), 6, 6; T7 anon refused 42501. Note: "set local role" inside a DO block is not allowed in a SECURITY DEFINER
-- context but is in a plain DO; if the platform refuses it, run T7 as its own statement after the block, inside the same
-- transaction, before the rollback.
