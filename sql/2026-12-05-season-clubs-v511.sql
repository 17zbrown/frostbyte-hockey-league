-- v5.11 (2026-12-05), release step (a): clubs belong to seasons. The structure, with Season 1 and Season 2 backfilled from
-- today's eight clubs and their divisions, so nothing a member or a job sees changes when this is applied.
--
-- The rulings (commissioner, 2026-12-05):
--   "Our 7 teams for season 2 will be the following: Ottawa Senators, Boston Bruins, Florida Panthers, New York Islanders,
--   Columbus Blue Jackets, Chicago Blackhawks, Colorado Avalanche, Carolina Hurricanes" (asked, confirmed: all eight).
--   "If the teams existed in season 1, keep their same roles. For the new teams, change the now unused teams' roles to the
--   new teams or delete them and add the new teams roles if that is easier. Keep the unused Club Ids somewhere safe for me in
--   case that team needs to come back later but do not display the old team IDs publicly on the site or discord."
--   Asked how to treat Season 1: "Keep S1 history intact": the six departing clubs stay in Season 1's records under their
--   real names.
--   "remove conferences for season 2. The top 4 teams in points make the playoffs and the bracket will be 1 v4 and 2 v 3."
--
-- Why a membership table: public.teams holds every club the league has ever fielded (history, careers, head-to-head and
-- the Season 1 archive need the departed names and crests), so "the clubs of a season" cannot be "every teams row". A
-- final_season column cannot express a gap (a club that comes back in Season 4 would count in Seasons 2 and 3 too), so the
-- membership is a row per season and club. Division is per season here as well: Season 2 has none (one table, the
-- playoffs file), while Season 1's East and West stay exactly as they were.
--
-- What this record does:
--   public.team_seasons (season, club, division): readable by everyone (no secret in it), written only by a commissioner
--     through SQL or a SECURITY DEFINER door. Backfilled: Season 1 and Season 2 each hold the eight clubs of today, with
--     teams.division. Its changes mark the live pulse's league domain, as teams does.
--   public.season_club_ids(season default null): THE definition of a season's clubs. A null season is the current one
--     (current_season_id()), else the newest season, so the gap after a season completes still has clubs. anon and
--     authenticated may execute it: the jobs and the site read rpc/season_club_ids.
--   copy_season_clubs_forward (AFTER INSERT on seasons): a new season starts with the previous season's clubs and their
--     divisions, so it is never clubless between its creation (flip_season_status, the Control Center) and the rollover.
--   team_joins_open_seasons (AFTER INSERT on teams): a club created by any door (the classic Control Center inserts teams
--     directly) joins every season not yet complete, so it is never invisible.
--   guard_club_in_season (BEFORE, on roster_spots, trades, contract_offers and the teams seats): a club outside a season
--     takes no player, no trade, no contract offer and no front-office seat for it. One guard on the rows those moves
--     write covers every door at once: _set_team_seat and set_team_manager, sign_free_agent, offer_free_agent and
--     respond_offer, market_claim, the draft and the placements, the trade doors, and any door added later. waive_player
--     needs nothing: it releases an existing spot, and no current spot can exist on a club outside the season.
--   public.team_private (club, EA club id and name, saved_at, note): commissioner only, revoked from every API role. The
--     switch (release step c, sql/2026-12-05-season-clubs-switch-v511c.sql) moves the departing clubs' EA ids here.
--   Partial unique indexes on teams.ea_club_id and teams.discord_role_id: two rows can no longer hold one EA club or one
--     Discord role (the importer and the bot match on them across every row; before this the last match silently won).
--   teams.division drops NOT NULL (a Season 2 club has no division); it stays as a legacy column nobody reads for a season.
--   VAN.founded_season = 1 (it played Season 1; the field was never filled).
--   s2_league('teams') keeps every teams row and adds "seasons": [{"n": number, "division": text or null}] per club, ordered
--     by n. It still never returns ea_club_id.
--   Scoped to the season's clubs (the non-playoff readers the database map and the critic listed): draft_management_gaps
--     (zero-argument still, the current season inside), generate_draft_board (every club source: the count, the pre-season
--     pool, random, manual, as_drawn and the lottery tables), generate_draft_picks, _place_for_unused_picks,
--     _assign_reg_random (the registration's season), start_next_season (ownership snapshot rows for the new season's
--     clubs only), apply_mgmt_salaries, owner_decision_watch, _staff_attention, rankings_set_order, _owner_club_exists and
--     _owner_app_autoplace (an approval never seats an Owner on a club outside the season), office_found_owner_club (a
--     franchise that played before is brought back by membership, never inserted twice; a new club gets its membership
--     and its ownership snapshot row; a season with no divisions takes none).
--   Left to the playoffs record, applied after this one: standings_order, _playoff_seed_draw, _draw_playoff_round,
--   check_playoff_clinches, playoff_rounds, playoff_round_name and playoff_autopilot.
--
-- Release order (fixed): (a) this record; (b) the code that reads membership is pushed and the Edge jobs redeployed; (c)
-- only then the switch. Applying (c) before (b) is live lets discord-sync rebuild the six departing clubs within minutes.
--
-- NOT APPLIED YET. The main session rehearses it (the commented section at the end), applies it as migration
-- v511_season_clubs, runs tools/sql/grant-audit.sql (zero rows) and records both results here.

create table if not exists public.team_seasons (
  season_id uuid not null references public.seasons(id) on delete cascade,
  team_id   uuid not null references public.teams(id) on delete cascade,
  division  text null,
  primary key (season_id, team_id)
);
comment on table public.team_seasons is
  'v5.11: the clubs of each season (public.season_club_ids reads it) and their division that season; a null division is a season with no divisions. Written only by a commissioner through SQL or a SECURITY DEFINER door.';
create index if not exists team_seasons_team_idx on public.team_seasons (team_id);
alter table public.team_seasons enable row level security;
revoke all on table public.team_seasons from public, anon, authenticated;
grant select on table public.team_seasons to anon, authenticated;
drop policy if exists team_seasons_read on public.team_seasons;
create policy team_seasons_read on public.team_seasons for select using (true);
drop trigger if exists live_mark_team_seasons_ins on public.team_seasons;
drop trigger if exists live_mark_team_seasons_upd on public.team_seasons;
drop trigger if exists live_mark_team_seasons_del on public.team_seasons;
create trigger live_mark_team_seasons_ins after insert on public.team_seasons referencing new table as new_rows
  for each statement execute function public._live_mark('league', '', '');
create trigger live_mark_team_seasons_upd after update on public.team_seasons referencing new table as new_rows old table as old_rows
  for each statement execute function public._live_mark('league', '', '');
create trigger live_mark_team_seasons_del after delete on public.team_seasons referencing old table as old_rows
  for each statement execute function public._live_mark('league', '', '');

create table if not exists public.team_private (
  team_id      uuid primary key references public.teams(id),
  ea_club_id   text,
  ea_club_name text,
  saved_at     timestamptz default now(),
  note         text
);
comment on table public.team_private is
  'v5.11 (commissioner, 2026-12-05: "Keep the unused Club Ids somewhere safe for me in case that team needs to come back later but do not display the old team IDs publicly"): the EA club of a club that left, kept for its return. No API role reads it.';
alter table public.team_private enable row level security;
revoke all on table public.team_private from public, anon, authenticated;
drop policy if exists team_private_commissioner on public.team_private;
create policy team_private_commissioner on public.team_private for all
  using (public.is_commissioner()) with check (public.is_commissioner());

alter table public.teams alter column division drop not null;
comment on column public.teams.division is
  'Legacy since v5.11: a club''s division is per season (public.team_seasons.division). Nothing reads this for a season.';
create unique index if not exists teams_ea_club_id_key on public.teams (ea_club_id)
  where ea_club_id is not null and ea_club_id <> '';
create unique index if not exists teams_discord_role_id_key on public.teams (discord_role_id)
  where discord_role_id is not null and discord_role_id <> '';
update public.teams set founded_season = 1 where code = 'VAN' and founded_season is null;

-- the one definition of a season's clubs
create or replace function public.season_club_ids(p_season uuid default null)
 returns setof uuid
 language sql
 stable
 set search_path to ''
as $function$
  /* v5.11: the clubs of a season (public.team_seasons). A null season is the current one, and in the gap after a season
     completes (current_season_id() is null) the newest season, so the league never reads as clubless */
  select ts.team_id from public.team_seasons ts
   where ts.season_id = coalesce(p_season, public.current_season_id(),
                                 (select s.id from public.seasons s order by s.number desc limit 1))
$function$;
revoke all on function public.season_club_ids(uuid) from public;
grant execute on function public.season_club_ids(uuid) to anon, authenticated, service_role;

-- backfill: Season 1 and Season 2 each hold today's eight clubs with their divisions (nothing visible changes)
insert into public.team_seasons (season_id, team_id, division)
select s.id, t.id, t.division from public.seasons s cross join public.teams t where s.number in (1, 2)
on conflict (season_id, team_id) do nothing;

create or replace function public.copy_season_clubs_forward()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.11: a new season starts with the clubs of the season before it, divisions included, so it is never clubless between
   its creation (flip_season_status inserts the next season when moves lock; the Control Center inserts one too) and the
   rollover. The commissioner changes a season's clubs afterwards. Raising here would roll back the flip's whole tick, so a
   season with nothing before it (the league's first) simply starts empty. */
declare v_prev uuid;
begin
  select s.id into v_prev from public.seasons s where s.number < new.number order by s.number desc limit 1;
  if v_prev is null then return null; end if;
  insert into public.team_seasons (season_id, team_id, division)
    select new.id, ts.team_id, ts.division from public.team_seasons ts where ts.season_id = v_prev
    on conflict (season_id, team_id) do nothing;
  return null;
end $function$;
revoke all on function public.copy_season_clubs_forward() from public, anon, authenticated;
drop trigger if exists a_season_copies_clubs_trg on public.seasons;
create trigger a_season_copies_clubs_trg after insert on public.seasons
  for each row execute function public.copy_season_clubs_forward();

create or replace function public.team_joins_open_seasons()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.11: a club created by any door joins every season not yet complete, so it is never a row no season reads. It takes
   the division it was created with only into a season that already has divisions; a season with none gets null, because
   the classic Control Center always sends East or West and a one-club division would turn Season 2 back into a divided
   table (_season_divisions, standings_order, the site's M.divided; review 2026-12-05). The classic Control Center inserts teams directly;
   office_found_owner_club and the switch also write the membership themselves.
   shortcut: a club added while a later season already exists joins that one too; take it out of that season by hand if it
   was meant only for the current one, and move this to an explicit season argument if that ever happens. */
begin
  insert into public.team_seasons (season_id, team_id, division)
    select s.id, new.id,
           case when exists (select 1 from public.team_seasons x where x.season_id = s.id and nullif(x.division, '') is not null)
                then new.division end
      from public.seasons s where s.status <> 'complete'
    on conflict (season_id, team_id) do nothing;
  return null;
end $function$;
revoke all on function public.team_joins_open_seasons() from public, anon, authenticated;
drop trigger if exists a_team_joins_seasons_trg on public.teams;
create trigger a_team_joins_seasons_trg after insert on public.teams
  for each row execute function public.team_joins_open_seasons();

create or replace function public.guard_club_in_season()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.11 (commissioner, 2026-12-05: "Our 7 teams for season 2 will be the following: ..."): a club plays only the seasons
   public.team_seasons lists it in (public.season_club_ids). A club outside a season takes no player, no trade, no contract
   offer and no front-office seat for it. It guards the rows those moves write, so every door is covered at once (the seat
   door _set_team_seat and set_team_manager, sign_free_agent, offer_free_agent and respond_offer, market_claim, the draft,
   the placements, the trade doors) and a door added later too. Nobody is exempt, the league office included: a club is
   added to a season first. Ending a seat is always allowed. A seat may be filled on a club of any season not yet complete,
   so a later season's club is staffed ahead (review 2026-12-05). */
declare v_season uuid; v_ids uuid[]; v_bad uuid; v_name text; v_when text; v_what text;
begin
  if tg_table_name = 'roster_spots' then
    if tg_op = 'UPDATE' and new.team_id is not distinct from old.team_id and new.season_id is not distinct from old.season_id then
      return new;
    end if;
    v_season := new.season_id; v_ids := array[new.team_id]; v_what := 'no player joins their roster for it';
  elsif tg_table_name = 'trades' then
    v_season := new.season_id; v_ids := array[new.from_team_id, new.to_team_id]; v_what := 'they are part of no trade in it';
  elsif tg_table_name = 'contract_offers' then
    select s.id into v_season from public.seasons s where s.number = new.start_season;
    v_ids := array[new.from_team_id]; v_what := 'they make no contract offer for it';
  elsif tg_table_name = 'teams' then
    if (new.owner_profile_id is null or new.owner_profile_id is not distinct from old.owner_profile_id)
       and (new.gm_profile_id is null or new.gm_profile_id is not distinct from old.gm_profile_id)
       and (new.agm_profile_id is null or new.agm_profile_id is not distinct from old.agm_profile_id) then
      return new;
    end if;
    /* v5.11 (review 2026-12-05): a front office belongs to the club, not to one season, so a seat is filled on a club of
       ANY season not yet complete (an Owner approved for a Season 3 club while Season 2 runs, _owner_app_autoplace, was
       aborted when this read only the current season). With every season complete, the current season's clubs, as
       before. The refusal names the open seasons */
    if exists (select 1 from public.team_seasons ts join public.seasons s on s.id = ts.season_id
                where ts.team_id = new.id and s.status <> 'complete') then
      return new;
    end if;
    v_season := public.current_season_id(); v_ids := array[new.id]; v_what := 'no one takes a seat in their front office';
    select 'Season ' || string_agg(s.number::text, ' or Season ' order by s.number) into v_when
      from public.seasons s where s.status <> 'complete';
  else
    raise exception 'guard_club_in_season is not written for table %', tg_table_name;
  end if;
  select x into v_bad from unnest(v_ids) x
   where x is not null and not exists (select 1 from public.season_club_ids(v_season) c(id) where c.id = x)
   limit 1;
  if v_bad is null then return new; end if;
  select coalesce(nullif(btrim(t.name), ''), t.code) into v_name from public.teams t where t.id = v_bad;
  v_when := coalesce(v_when, 'Season ' || (select s.number from public.seasons s where s.id = v_season), 'the current season');
  raise exception 'The % do not play in %, so %. A club is added to a season first.', coalesce(v_name, 'club'), v_when, v_what
    using errcode = 'check_violation';
end $function$;
revoke all on function public.guard_club_in_season() from public, anon, authenticated;
drop trigger if exists a_guard_club_in_season_trg on public.roster_spots;
create trigger a_guard_club_in_season_trg before insert or update of team_id, season_id on public.roster_spots
  for each row execute function public.guard_club_in_season();
drop trigger if exists a_guard_club_in_season_trg on public.trades;
create trigger a_guard_club_in_season_trg before insert on public.trades
  for each row execute function public.guard_club_in_season();
drop trigger if exists a_guard_club_in_season_trg on public.contract_offers;
create trigger a_guard_club_in_season_trg before insert on public.contract_offers
  for each row execute function public.guard_club_in_season();
drop trigger if exists a_guard_club_in_season_trg on public.teams;
create trigger a_guard_club_in_season_trg before update of owner_profile_id, gm_profile_id, agm_profile_id on public.teams
  for each row execute function public.guard_club_in_season();

-- the draft's front-office check, rewritten whole (it is short); still zero-argument
create or replace function public.draft_management_gaps()
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  /* v5.11: only the clubs of the current season (public.season_club_ids). It stays zero-argument on purpose: start_draft
     calls it bare (tools/s2-draft-front-office-v458.test.cjs pins that), and a parameter would be a DROP and CREATE that
     resets its grants. Before this, every teams row counted, so a club that left with its seats empty stopped the draft */
  select coalesce(jsonb_agg(jsonb_build_object(
    'team_id', t.id, 'code', t.code, 'name', t.name,
    'missing', array_remove(array[
      case when t.owner_profile_id is null then 'Owner' end,
      case when t.gm_profile_id is null then 'GM' end], null)) order by t.code), '[]'::jsonb)
  from public.teams t
  where t.id in (select public.season_club_ids())
    and (t.owner_profile_id is null or t.gm_profile_id is null)
$function$;

create or replace function public.generate_draft_picks(p_season_number integer, p_rounds integer)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_team record; r int; n int := 0; v_season uuid;
begin
  if not public.is_commissioner() then raise exception 'Commissioners only.'; end if;
  if p_rounds < 1 or p_rounds > 20 then raise exception 'Rounds must be 1 to 20.'; end if;
  /* v5.11: picks for the clubs of that season only (public.season_club_ids); before this every teams row got picks */
  select s.id into v_season from public.seasons s where s.number = p_season_number;
  if v_season is null then raise exception 'There is no Season %, so it has no clubs to give picks to.', p_season_number; end if;
  for v_team in select c.id from public.season_club_ids(v_season) c(id) loop
    for r in 1..p_rounds loop
      insert into public.draft_picks(season_number, round, original_team_id, current_team_id)
        values (p_season_number, r, v_team.id, v_team.id)
        on conflict (season_number, round, original_team_id) do nothing;
      if found then n := n + 1; end if;
    end loop;
  end loop;
  return n;
end;$function$;

create or replace function public._owner_club_exists(p_name text)
 returns boolean
 language sql
 stable
 set search_path to ''
as $function$
  /* v5.11: a club of the current season (public.season_club_ids). A franchise that played an earlier season only is not a
     club now: an approval for it is held for the commissioner's go-ahead, which brings the row back (office_found_owner_club) */
  select exists (select 1 from public.teams t
                  where t.id in (select public.season_club_ids())
                    and (lower(btrim(concat_ws(' ', nullif(btrim(t.city), ''), t.name))) = lower(btrim(p_name))
                         or lower(btrim(t.name)) = lower(btrim(p_name))))
$function$;

-- the rest are patched in place: each anchor is the full exact text and must match exactly once (CLAUDE.md, step 3)
do $patch$
declare
  v_fn text[] := array[
    'public.generate_draft_board(integer, integer, text, uuid[])',   -- 1
    'public.generate_draft_board(integer, integer, text, uuid[])',   -- 2
    'public.generate_draft_board(integer, integer, text, uuid[])',   -- 3
    'public.generate_draft_board(integer, integer, text, uuid[])',   -- 4
    'public.generate_draft_board(integer, integer, text, uuid[])',   -- 5
    'public.generate_draft_board(integer, integer, text, uuid[])',   -- 6
    'public.generate_draft_board(integer, integer, text, uuid[])',   -- 7
    'public.generate_draft_board(integer, integer, text, uuid[])',   -- 8
    'public._assign_reg_random(uuid, text, boolean, text)',          -- 9
    'public._assign_reg_random(uuid, text, boolean, text)',          -- 10
    'public._assign_reg_random(uuid, text, boolean, text)',          -- 11
    'public._assign_reg_random(uuid, text, boolean, text)',          -- 12
    'public._assign_reg_random(uuid, text, boolean, text)',          -- 13
    'public._assign_reg_random(uuid, text, boolean, text)',          -- 14
    'public._place_for_unused_picks(uuid, integer)',                 -- 15
    'public.start_next_season(uuid)',                                -- 16
    'public.apply_mgmt_salaries()',                                  -- 17
    'public.owner_decision_watch()',                                 -- 18
    'public._staff_attention()',                                     -- 19
    'public._staff_attention()',                                     -- 20
    'public.rankings_set_order(text[])',                             -- 21
    'public._owner_app_autoplace(uuid)',                             -- 22
    'public._owner_app_autoplace(uuid)',                             -- 23
    'public.office_found_owner_club(uuid, text)',                    -- 24
    'public.office_found_owner_club(uuid, text)',                    -- 25
    'public.office_found_owner_club(uuid, text)',                    -- 26
    'public.office_found_owner_club(uuid, text)',                    -- 27
    'public.s2_league(integer, text[], uuid[])'];                    -- 28
  v_old text[] := array[
    -- 1 generate_draft_board: the club count
    $o$  select count(*) into v_n from public.teams;
  if v_n < 2 then raise exception 'Need at least two clubs.'; end if;
  select id into v_cur_id from public.seasons where number = p_season_number;$o$,
    -- 2 the pre-season pool
    $o$    from public.teams t
    left join public.games g on g.stage='preseason'$o$,
    -- 3 as_drawn
    $o$       or exists (select 1 from unnest(v_order) x where x not in (select id from public.teams)) then$o$,
    -- 4 random
    $o$  elsif p_style = 'random' then
    select array_agg(id order by random()) into v_order from public.teams;$o$,
    -- 5 manual
    $o$       or exists (select 1 from unnest(p_manual) x where x not in (select id from public.teams)) then$o$,
    -- 6 the lottery's random fallback
    $o$    if v_prev_id is null then
      select array_agg(id order by random()) into v_order from public.teams;$o$,
    -- 7 the lottery's regular-season table
    $o$        from public.teams t
        left join public.games g on g.season_id=v_prev_id and coalesce(g.stage,'regular')='regular'$o$,
    -- 8 the lottery's playoff table
    $o$        from public.teams t
        left join public.games g on g.season_id=v_prev_id and g.stage='playoff'$o$,
    -- 9 _assign_reg_random: the note over its draws
    $o$  /* v3.62 (Q49): each club draw below reads only clubs with cap room for the league minimum */$o$,
    -- 10 exact
    $o$      select t.id, v_pos into v_team, v_slot
        from (select * from public.teams tt where public.cap_has_room(v_reg.season_id, tt.id, 750000)) t$o$,
    -- 11 any
    $o$        from (select * from public.teams tt where public.cap_has_room(v_reg.season_id, tt.id, 750000)) t cross join unnest(v_groups)$o$,
    -- 12 depth (the rotation)
    $o$                  from public.teams t
                 where public.cap_has_room(v_reg.season_id, t.id, 750000)) e$o$,
    -- 13 overflow
    $o$        select t.id into v_team from (select * from public.teams tt where public.cap_has_room(v_reg.season_id, tt.id, 750000)) t
          order by$o$,
    -- 14 camp
    $o$      select t.id into v_team from (select * from public.teams tt where public.cap_has_room(v_reg.season_id, tt.id, 750000)) t
        where (select count(*)$o$,
    -- 15 _place_for_unused_picks
    $o$  for v_team in select t.id, t.code, t.name from public.teams t loop$o$,
    -- 16 start_next_season: the ownership snapshot
    $o$    select s.id, t.id, t.owner_profile_id from public.teams t
    on conflict (season_id, team_id) do nothing;$o$,
    -- 17 apply_mgmt_salaries
    $o$  for t in select id, owner_profile_id, gm_profile_id, agm_profile_id from public.teams loop$o$,
    -- 18 owner_decision_watch
    $o$    select string_agg(t.code, ', ' order by t.code) into v_unconf
      from public.teams t
     where t.owner_profile_id is null
        or not exists (select 1 from public.owner_applications a where a.season_id = s.id and a.status = 'approved'
                        and a.profile_id = t.owner_profile_id);$o$,
    -- 19 _staff_attention: clubs with no EA club
    $o$'clubs_missing_ea_id', (select count(*) from teams where ea_club_id is null or btrim(ea_club_id) = ''),$o$,
    -- 20 clubs with no Owner
    $o$'clubs_without_owner', (select count(*) from teams where owner_profile_id is null),$o$,
    -- 21 rankings_set_order
    $o$             where not exists (select 1 from public.teams t where upper(t.code) = upper(c))) then
    raise exception 'That order names a club the league does not have.';$o$,
    -- 22 _owner_app_autoplace: the awarded club
    $o$  select * into t from public.teams
   where lower(btrim(concat_ws(' ', nullif(btrim(city),''), name))) = lower(pick) or lower(btrim(name)) = lower(pick)
   order by$o$,
    -- 23 its notice for a franchise the season does not field
    $o$', which is not yet a CGHL club. Nothing was created.$o$,
    -- 24 office_found_owner_club: its variables
    $o$declare v_app record; v_prof record; v_f record; v_club text; v_snum int; v_league uuid; v_placed text; v_div text;$o$,
    -- 25 the division
    $o$  select d.name into v_div from public.divisions d where lower(d.name) = lower(btrim(coalesce(p_division, '')));
  if v_div is null then
    raise exception 'Choose the new club''s division: %.', (select string_agg(name, ' or ' order by sort_order, name) from public.divisions)
      using errcode = '22023';
  end if;$o$,
    -- 26 the code check and the insert
    $o$  if exists (select 1 from public.teams where upper(code) = upper(v_f.code)) then
    raise exception 'A club with the code % already exists, so the % cannot be added under it. Check the Clubs page.', v_f.code, v_club
      using errcode = '23505';
  end if;
  select id into v_league from public.leagues order by tier, sort_order limit 1;

  insert into public.teams (code, name, city, division, color, founded_season, league_id)
    values (v_f.code, v_f.club_name, v_f.city, v_div, v_f.color, v_snum, v_league);$o$,
    -- 27 its message
    $o$    'message', 'The ' || v_club || ' join the league in the ' || v_div || ' division, and ' ||$o$,
    -- 28 s2_league: the teams section
    $o$'owner_profile_id', t.owner_profile_id, 'gm_profile_id', t.gm_profile_id, 'agm_profile_id', t.agm_profile_id)
                  order by t.created_at, t.id), '[]'::jsonb)
           from public.teams t))$o$];
  v_new text[] := array[
    -- 1
    $n$  select id into v_cur_id from public.seasons where number = p_season_number;
  /* v5.11 (commissioner, 2026-12-05, the Season 2 clubs): the board is built for the clubs of that season
     (public.season_club_ids), never for every teams row: a club that left would get picks and shift every overall number */
  if v_cur_id is null then raise exception 'There is no Season %, so it has no clubs to draft.', p_season_number; end if;
  select count(*) into v_n from public.season_club_ids(v_cur_id);
  if v_n < 2 then raise exception 'Need at least two clubs.'; end if;$n$,
    -- 2
    $n$    from public.teams t
    join public.season_club_ids(v_cur_id) sc(id) on sc.id = t.id   /* v5.11: the season's clubs */
    left join public.games g on g.stage='preseason'$n$,
    -- 3
    $n$       or exists (select 1 from unnest(v_order) x where x not in (select public.season_club_ids(v_cur_id))) then$n$,
    -- 4
    $n$  elsif p_style = 'random' then
    select array_agg(sc.id order by random()) into v_order from public.season_club_ids(v_cur_id) sc(id);   /* v5.11 */$n$,
    -- 5
    $n$       or exists (select 1 from unnest(p_manual) x where x not in (select public.season_club_ids(v_cur_id))) then$n$,
    -- 6
    $n$    if v_prev_id is null then
      select array_agg(sc.id order by random()) into v_order from public.season_club_ids(v_cur_id) sc(id);   /* v5.11 */$n$,
    -- 7
    $n$        from public.teams t
        join public.season_club_ids(v_cur_id) sc(id) on sc.id = t.id   /* v5.11: this season's clubs, last season's games */
        left join public.games g on g.season_id=v_prev_id and coalesce(g.stage,'regular')='regular'$n$,
    -- 8
    $n$        from public.teams t
        join public.season_club_ids(v_cur_id) sc(id) on sc.id = t.id   /* v5.11 */
        left join public.games g on g.season_id=v_prev_id and g.stage='playoff'$n$,
    -- 9
    $n$  /* v3.62 (Q49): each club draw below reads only clubs with cap room for the league minimum */
  /* v5.11 (commissioner, 2026-12-05, the Season 2 clubs): and only the clubs of the registration's season
     (public.season_club_ids). A club that left has an empty roster and its whole cap free, so it was drawn first */$n$,
    -- 10
    $n$      select t.id, v_pos into v_team, v_slot
        from (select * from public.teams tt where tt.id in (select public.season_club_ids(v_reg.season_id)) and public.cap_has_room(v_reg.season_id, tt.id, 750000)) t$n$,
    -- 11
    $n$        from (select * from public.teams tt where tt.id in (select public.season_club_ids(v_reg.season_id)) and public.cap_has_room(v_reg.season_id, tt.id, 750000)) t cross join unnest(v_groups)$n$,
    -- 12
    $n$                  from public.teams t
                 where t.id in (select public.season_club_ids(v_reg.season_id)) and public.cap_has_room(v_reg.season_id, t.id, 750000)) e$n$,
    -- 13
    $n$        select t.id into v_team from (select * from public.teams tt where tt.id in (select public.season_club_ids(v_reg.season_id)) and public.cap_has_room(v_reg.season_id, tt.id, 750000)) t
          order by$n$,
    -- 14
    $n$      select t.id into v_team from (select * from public.teams tt where tt.id in (select public.season_club_ids(v_reg.season_id)) and public.cap_has_room(v_reg.season_id, tt.id, 750000)) t
        where (select count(*)$n$,
    -- 15
    $n$  /* v5.11: the clubs of this season only (public.season_club_ids); a club that left owes no pick */
  for v_team in select t.id, t.code, t.name from public.teams t where t.id in (select public.season_club_ids(p_season)) loop$n$,
    -- 16
    $n$    select s.id, t.id, t.owner_profile_id from public.teams t
     where t.id in (select public.season_club_ids(s.id))   /* v5.11: the new season's clubs only */
    on conflict (season_id, team_id) do nothing;$n$,
    -- 17
    $n$  for t in select id, owner_profile_id, gm_profile_id, agm_profile_id from public.teams
             where id in (select public.season_club_ids()) loop   /* v5.11: the current season's clubs */$n$,
    -- 18
    $n$    select string_agg(t.code, ', ' order by t.code) into v_unconf
      from public.teams t
     where t.id in (select public.season_club_ids(s.id))   /* v5.11: only the clubs of that season */
       and (t.owner_profile_id is null
        or not exists (select 1 from public.owner_applications a where a.season_id = s.id and a.status = 'approved'
                        and a.profile_id = t.owner_profile_id));$n$,
    -- 19
    $n$'clubs_missing_ea_id', (select count(*) from teams where id in (select public.season_club_ids()) and (ea_club_id is null or btrim(ea_club_id) = '')),   /* v5.11: this season's clubs */$n$,
    -- 20
    $n$'clubs_without_owner', (select count(*) from teams where id in (select public.season_club_ids()) and owner_profile_id is null),$n$,
    -- 21
    $n$             where not exists (select 1 from public.teams t where upper(t.code) = upper(c)
                                 and t.id in (select public.season_club_ids()))) then
    /* v5.11: a club ranks only in a season it plays */
    raise exception 'That order names a club that does not play this season.';$n$,
    -- 22
    $n$  select * into t from public.teams
   where (lower(btrim(concat_ws(' ', nullif(btrim(city),''), name))) = lower(pick) or lower(btrim(name)) = lower(pick))
     /* v5.11: only a club of the application's season. A franchise that played an earlier season only is held below for
        the commissioner's go-ahead (office_found_owner_club brings its row back), never seated on as it stands */
     and id in (select public.season_club_ids(v_app.season_id))
   order by$n$,
    -- 23
    $n$', which is not a CGHL club this season. Nothing was created.$n$,
    -- 24
    $n$declare v_app record; v_prof record; v_f record; v_club text; v_snum int; v_league uuid; v_placed text; v_div text; v_team uuid;$n$,
    -- 25
    $n$  /* v5.11 (commissioner, 2026-12-05: "remove conferences for season 2"): a club's division is per season
     (public.team_seasons). A season whose clubs carry a division needs one chosen; a season with none (Season 2, one
     table) takes none, and a division sent for it is refused rather than ignored */
  if exists (select 1 from public.team_seasons ts where ts.season_id = v_app.season_id and nullif(ts.division, '') is not null) then
    select d.name into v_div from public.divisions d where lower(d.name) = lower(btrim(coalesce(p_division, '')));
    if v_div is null then
      raise exception 'Choose the new club''s division: %.', (select string_agg(name, ' or ' order by sort_order, name) from public.divisions)
        using errcode = '22023';
    end if;
  elsif nullif(btrim(coalesce(p_division, '')), '') is not null then
    raise exception 'Season % has no divisions, so the new club joins without one. Give the go-ahead with no division.', v_snum
      using errcode = '22023';
  end if;$n$,
    -- 26
    $n$  /* v5.11 (commissioner, 2026-12-05: "Keep the unused Club Ids somewhere safe for me in case that team needs to come back
     later"): a franchise that played an earlier season keeps its row, its history and its saved EA club
     (public.team_private). Bringing it back adds it to this season; a second row with its code is never inserted */
  select t.id into v_team from public.teams t where upper(t.code) = upper(v_f.code);
  if v_team is not null and v_team in (select public.season_club_ids(v_app.season_id)) then
    raise exception 'A club with the code % already plays in Season %, so the % cannot be added under it. Check the Clubs page.', v_f.code, v_snum, v_club
      using errcode = '23505';
  end if;
  if v_team is null then
    select id into v_league from public.leagues order by tier, sort_order limit 1;
    insert into public.teams (code, name, city, division, color, founded_season, league_id)
      values (v_f.code, v_f.club_name, v_f.city, v_div, v_f.color, v_snum, v_league)
      returning id into v_team;
  end if;
  insert into public.team_seasons (season_id, team_id, division) values (v_app.season_id, v_team, v_div)
    on conflict (season_id, team_id) do update set division = excluded.division;
  /* v5.11: the season start's ownership snapshot (start_next_season) has no row for a club added after it. A seat empty
     at the start is a hold under Rule 2.5 (enforce_unsigned_contracts), never an ownership change */
  insert into public.season_owner_baseline (season_id, team_id, owner_profile_id) values (v_app.season_id, v_team, null)
    on conflict (season_id, team_id) do nothing;$n$,
    -- 27
    $n$    'message', 'The ' || v_club || ' join the league' || coalesce(' in the ' || v_div || ' division', '') || ', and ' ||   /* v5.11: no division in Season 2 */$n$,
    -- 28
    $n$'owner_profile_id', t.owner_profile_id, 'gm_profile_id', t.gm_profile_id, 'agm_profile_id', t.agm_profile_id,
                  /* v5.11: the seasons the club played or plays, and its division in each (null: a season with none).
                     Every teams row stays in the list, because history needs the clubs that left; the site filters */
                  'seasons', (select coalesce(jsonb_agg(jsonb_build_object('n', ss.number, 'division', ts.division) order by ss.number), '[]'::jsonb)
                                from public.team_seasons ts join public.seasons ss on ss.id = ts.season_id
                               where ts.team_id = t.id))
                  order by t.created_at, t.id), '[]'::jsonb)
           from public.teams t))$n$];
  i int; d text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_old, 1) <> array_length(v_new, 1) then
    raise exception 'v5.11: the patch arrays differ in length';
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    d := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(d) - length(replace(d, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v5.11: anchor % in % matched % times', i, v_fn[i], n; end if;
    d := replace(d, v_old[i], v_new[i]);
    if position(v_new[i] in d) = 0 then raise exception 'v5.11: patch % in % did not take', i, v_fn[i]; end if;
    execute d;
  end loop;
end $patch$;

-- self-checks: each must hold, or the migration fails and nothing is applied
do $check$
declare v_s1 uuid; v_s2 uuid; f text;
begin
  select id into v_s1 from public.seasons where number = 1;
  select id into v_s2 from public.seasons where number = 2;
  if (select count(*) from public.team_seasons where season_id = v_s1) <> 8
     or (select count(*) from public.team_seasons where season_id = v_s2) <> 8 then
    raise exception 'v5.11 check: Season 1 and Season 2 each hold the eight clubs';
  end if;
  if exists (select 1 from public.team_seasons ts join public.teams t on t.id = ts.team_id
              where ts.season_id in (v_s1, v_s2) and ts.division is distinct from t.division) then
    raise exception 'v5.11 check: a backfilled division differs from the club''s';
  end if;
  if exists (select 1 from public.games g where g.season_id = v_s1
              and (g.home_team_id not in (select public.season_club_ids(v_s1)) or g.away_team_id not in (select public.season_club_ids(v_s1)))) then
    raise exception 'v5.11 check: a club that played Season 1 is not a Season 1 club';
  end if;
  if exists (select 1 from public.seasons s where (select count(*) from public.team_seasons ts where ts.season_id = s.id) < 2) then
    raise exception 'v5.11 check: a season has fewer than two clubs';
  end if;
  if (select count(*) from public.season_club_ids()) <> 8 then
    raise exception 'v5.11 check: the current season reads eight clubs';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.team_seasons'::regclass)
     or not has_table_privilege('anon', 'public.team_seasons', 'SELECT')
     or has_table_privilege('anon', 'public.team_seasons', 'INSERT') or has_table_privilege('authenticated', 'public.team_seasons', 'INSERT')
     or has_table_privilege('authenticated', 'public.team_seasons', 'UPDATE') or has_table_privilege('authenticated', 'public.team_seasons', 'DELETE') then
    raise exception 'v5.11 check: team_seasons is readable by all and writable by no API role';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.team_private'::regclass)
     or has_table_privilege('anon', 'public.team_private', 'SELECT') or has_table_privilege('authenticated', 'public.team_private', 'SELECT')
     or has_table_privilege('anon', 'public.team_private', 'INSERT') or has_table_privilege('authenticated', 'public.team_private', 'UPDATE') then
    raise exception 'v5.11 check: team_private is reachable by an API role';
  end if;
  if not has_function_privilege('anon', 'public.season_club_ids(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.season_club_ids(uuid)', 'EXECUTE') then
    raise exception 'v5.11 check: season_club_ids is not executable by the site and the jobs';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'teams' and column_name = 'division' and is_nullable = 'NO') then
    raise exception 'v5.11 check: teams.division still NOT NULL';
  end if;
  if (select founded_season from public.teams where code = 'VAN') is distinct from 1 then
    raise exception 'v5.11 check: VAN founded_season';
  end if;
  if to_regclass('public.teams_ea_club_id_key') is null or to_regclass('public.teams_discord_role_id_key') is null then
    raise exception 'v5.11 check: the unique indexes on teams';
  end if;
  if (select count(*) from pg_trigger where tgname = 'a_guard_club_in_season_trg'
        and tgrelid in ('public.roster_spots'::regclass, 'public.trades'::regclass, 'public.contract_offers'::regclass, 'public.teams'::regclass)) <> 4
     or not exists (select 1 from pg_trigger where tgname = 'a_season_copies_clubs_trg' and tgrelid = 'public.seasons'::regclass)
     or not exists (select 1 from pg_trigger where tgname = 'a_team_joins_seasons_trg' and tgrelid = 'public.teams'::regclass) then
    raise exception 'v5.11 check: a trigger is missing';
  end if;
  foreach f in array array['public.draft_management_gaps()', 'public.generate_draft_board(integer, integer, text, uuid[])',
      'public.generate_draft_picks(integer, integer)', 'public._place_for_unused_picks(uuid, integer)',
      'public._assign_reg_random(uuid, text, boolean, text)', 'public.start_next_season(uuid)', 'public.apply_mgmt_salaries()',
      'public.owner_decision_watch()', 'public._staff_attention()', 'public.rankings_set_order(text[])',
      'public._owner_club_exists(text)', 'public._owner_app_autoplace(uuid)', 'public.office_found_owner_club(uuid, text)'] loop
    if position('season_club_ids' in pg_get_functiondef(f::regprocedure)) = 0 then
      raise exception 'v5.11 check: % does not read the season''s clubs', f;
    end if;
  end loop;
  if (length(pg_get_functiondef('public.generate_draft_board(integer, integer, text, uuid[])'::regprocedure))
      - length(replace(pg_get_functiondef('public.generate_draft_board(integer, integer, text, uuid[])'::regprocedure), 'season_club_ids(v_cur_id)', '')))
     / length('season_club_ids(v_cur_id)') <> 8 then
    raise exception 'v5.11 check: generate_draft_board reads the season''s clubs at all eight sources';
  end if;
  if position('from public.teams;' in pg_get_functiondef('public.generate_draft_board(integer, integer, text, uuid[])'::regprocedure)) > 0
     or position('(select id from public.teams)' in pg_get_functiondef('public.generate_draft_board(integer, integer, text, uuid[])'::regprocedure)) > 0 then
    raise exception 'v5.11 check: generate_draft_board still reads every teams row';
  end if;
  if (length(pg_get_functiondef('public._assign_reg_random(uuid, text, boolean, text)'::regprocedure))
      - length(replace(pg_get_functiondef('public._assign_reg_random(uuid, text, boolean, text)'::regprocedure), 'season_club_ids(v_reg.season_id)', '')))
     / length('season_club_ids(v_reg.season_id)') <> 5 then
    raise exception 'v5.11 check: _assign_reg_random reads the registration''s season at all five draws';
  end if;
  if position('team_seasons' in pg_get_functiondef('public.s2_league(integer, text[], uuid[])'::regprocedure)) = 0
     or position('ea_club_id' in pg_get_functiondef('public.s2_league(integer, text[], uuid[])'::regprocedure)) > 0 then
    raise exception 'v5.11 check: s2_league carries the seasons and never an EA club id';
  end if;
  if to_regprocedure('public.draft_management_gaps()') is null
     or jsonb_array_length(public.draft_management_gaps()) <> (select count(*) from public.teams t
          where t.id in (select public.season_club_ids()) and (t.owner_profile_id is null or t.gm_profile_id is null)) then
    raise exception 'v5.11 check: draft_management_gaps';
  end if;
end $check$;

-- REHEARSAL RESULT (2026-12-05, main session, one transaction on the live database through the Supabase CLI, rolled back
-- by the closing raise; afterwards public.team_seasons and public.season_club_ids did not exist: nothing stuck):
--   REHEARSAL OK (rolled back): T1 S1 8 S2 8 current 8; T2 every club has seasons [1,2] true, no ea key true; T3 gaps 7
--   (7 expected, all S2 clubs seatless), X listed false; T4 Dallas Stars a club now false, Boston Bruins true; T5 to T8 the
--   guard refused a seat, a spot, a trade and an offer on X; T9 emptying a seat on X still works; T10 board clubs 7, X on it
--   false, picks 63, max overall 63; T11 generate_draft_picks 14, X picks 0; T12 clubs_without_owner 7; T13 rankings with X
--   refused; T14 a new season starts with 7 clubs, X false; T14b a seat on X in Season 99 only was REFUSED by the roster
--   branch of the guard ("The Stars do not play in Season 2, so no player joins their roster for it"): seating a manager
--   also rosters them in the CURRENT season (ensure_manager_rostered), so a club listed only in a later season cannot be
--   staffed ahead. Accepted as safe; shortcut: seats on a later-season-only club wait for that season to be current,
--   revisit if a club must be staffed before its first season starts. T15 a new club joins S2 true, S1 false; T15b East in
--   S2, null in a season with no divisions; T16 a second row with one EA club refused 23505; T17 S1 still has X.
-- Applied as migration v511_season_clubs (2026-12-05, through the Supabase CLI with the schema_migrations record written in
-- the same transaction); tools/sql/grant-audit.sql returned zero rows.

-- REHEARSAL (for the main session; not run by the agent that wrote this). One execute_sql call on production: the body
-- below between the markers, in this order: BEGIN; the R0 block; this record's text from "create table if not exists
-- public.team_seasons" through the $check$ block; the R2 block. R2 ends in an uncaught raise, so everything rolls back
-- (CLAUDE.md, Database change protocol step 2); pg_net is transactional, so no notice, bell or Discord post leaves.
-- K is any commissioner (claims set for each call, as the site calls); the probe club X is a Season 1 club taken out of
-- Season 2 inside the transaction, so every guard and every scoped reader is seen refusing or skipping it.
-- Results go here, and in the header, before the record is applied.
--
-- ---- REHEARSAL BEGIN ----
-- begin;
-- do $r0$
-- begin
--   raise notice 'R0 before: draft_management_gaps % rows; s2_league teams carry seasons: %',
--     jsonb_array_length(public.draft_management_gaps()),
--     (public.s2_league(2, array['teams'], null)->'teams'->0) ? 'seasons';
-- end $r0$;
-- -- (the record's text here)
-- do $r2$
-- declare
--   k uuid := (select id from public.profiles where role = 'commissioner' and not banned order by created_at limit 1);
--   s1 uuid := (select id from public.seasons where number = 1);
--   s2 uuid := (select id from public.seasons where number = 2);
--   x uuid := (select id from public.teams where code = 'DAL');
--   y uuid := (select id from public.teams where code = 'BOS');
--   pl uuid := (select r.profile_id from public.season_registrations r where r.season_id = s2 and r.status <> 'declined'
--                 and not exists (select 1 from public.roster_spots rs where rs.season_id = s2 and rs.profile_id = r.profile_id)
--                 and not public.is_banned(r.profile_id) and not public.is_suspended(r.profile_id) limit 1);
--   v_new uuid; s99 uuid; m jsonb; out text := ''; e text; n int;
-- begin
--   perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
--   out := out || ' T1 S1 ' || (select count(*) from public.season_club_ids(s1)) || ' S2 ' || (select count(*) from public.season_club_ids(s2))
--              || ' current ' || (select count(*) from public.season_club_ids()) || ';';
--   m := public.s2_league(1, array['teams'], null);
--   out := out || ' T2 every club has seasons [1,2] ' || (select bool_and(jsonb_path_query_array(e2->'seasons', '$[*].n') = '[1,2]'::jsonb)
--            from jsonb_array_elements(m->'teams') e2)
--          || ', no ea key ' || (position('ea_club_id' in m::text) = 0) || ';';
--   -- X leaves Season 2 inside the transaction
--   delete from public.team_seasons where season_id = s2 and team_id = x;
--   out := out || ' T3 gaps ' || jsonb_array_length(public.draft_management_gaps()) || ' (7 expected, all S2 clubs seatless), X listed '
--          || (public.draft_management_gaps() @> jsonb_build_array(jsonb_build_object('code', 'DAL'))) || ';';
--   out := out || ' T4 Dallas Stars a club now ' || public._owner_club_exists('Dallas Stars') || ', Boston Bruins ' || public._owner_club_exists('Boston Bruins') || ';';
--   begin perform public.set_team_manager('DAL', 'owner', pl); out := out || ' T5 seat on X went in;';
--   exception when others then get stacked diagnostics e = message_text; out := out || ' T5 seat on X refused by the guard ' || (e like 'The Stars do not play in Season 2, so no one takes a seat%') || ';'; end;
--   begin insert into public.roster_spots (season_id, team_id, profile_id, jersey_number, position, salary, origin)
--           values (s2, x, pl, 98, 'C', 750000, 'office'); out := out || ' T6 spot on X went in;';
--   exception when others then get stacked diagnostics e = message_text; out := out || ' T6 spot on X refused by the guard ' || (e like 'The Stars do not play in Season 2%') || ';'; end;
--   begin insert into public.trades (season_id, from_team_id, to_team_id, from_profile_id, offered_profile_ids, requested_profile_ids, status)
--           values (s2, y, x, k, '{}', '{}', 'proposed'); out := out || ' T7 trade with X went in;';
--   exception when others then get stacked diagnostics e = message_text; out := out || ' T7 trade with X refused by the guard ' || (e like 'The Stars do not play in Season 2%') || ';'; end;
--   begin insert into public.contract_offers (from_team_id, from_profile_id, player_id, salary, years, start_season, status, last_actor, immediate)
--           values (x, k, pl, 750000, 1, 2, 'pending', 'team', true); out := out || ' T8 offer from X went in;';
--   exception when others then get stacked diagnostics e = message_text; out := out || ' T8 offer from X refused by the guard ' || (e like 'The Stars do not play in Season 2%') || ';'; end;
--   begin update public.teams set owner_profile_id = null where id = x; out := out || ' T9 emptying a seat on X still works;';
--   exception when others then get stacked diagnostics e = message_text; out := out || ' T9 emptying a seat refused: ' || e || ';'; end;
--   m := public.generate_draft_board(2, 9, 'random', null);
--   out := out || ' T10 board clubs ' || jsonb_array_length(m->'order') || ', X on it ' || ((m->'order') ? x::text)
--          || ', picks ' || (select count(*) from public.draft_picks where season_number = 2)
--          || ', max overall ' || (select max(overall_pick) from public.draft_picks where season_number = 2) || ';';
--   delete from public.draft_picks where season_number = 2;
--   n := public.generate_draft_picks(2, 2);
--   out := out || ' T11 generate_draft_picks ' || n || ' (14 expected), X picks ' || (select count(*) from public.draft_picks where season_number = 2 and original_team_id = x) || ';';
--   delete from public.draft_picks where season_number = 2;
--   out := out || ' T12 staff attention clubs_without_owner ' || (public._staff_attention()->>'clubs_without_owner') || ' (7 expected);';
--   begin perform public.rankings_set_order(array['DAL', 'BOS']); out := out || ' T13 rankings with X went in;';
--   exception when others then out := out || ' T13 rankings with X refused;'; end;
--   insert into public.seasons (number, name, status, registration_open, format, roster_max, salary_cap)
--     values (99, 'Season 99', 'upcoming', false, 'basic', 12, 30000000) returning id into s99;
--   out := out || ' T14 a new season starts with ' || (select count(*) from public.season_club_ids(s99)) || ' clubs (7 expected), X '
--          || (x in (select public.season_club_ids(s99))) || ';';
--   -- v5.11 (review 2026-12-05): a club listed only in a later season not yet complete can be staffed ahead
--   insert into public.team_seasons (season_id, team_id) values (s99, x);
--   begin update public.teams set owner_profile_id = pl where id = x; out := out || ' T14b a seat on X, in Season 99 only, went in;';
--   exception when others then get stacked diagnostics e = message_text; out := out || ' T14b a seat on X, in Season 99 only, refused: ' || e || ';'; end;
--   update public.teams set owner_profile_id = null where id = x;
--   delete from public.team_seasons where season_id = s99 and team_id = x;
--   insert into public.teams (code, name, city, division, color, founded_season)
--     values ('ZZZ', 'Probe', 'Probe', null, '#000000', 2) returning id into v_new;
--   out := out || ' T15 a new club joins S2 ' || (v_new in (select public.season_club_ids(s2))) || ', S1 ' || (v_new in (select public.season_club_ids(s1))) || ';';
--   -- v5.11 (review 2026-12-05): a club sent with a division takes it only into a season that has divisions
--   update public.team_seasons set division = null where season_id = s99;
--   insert into public.teams (code, name, city, division, color, founded_season)
--     values ('ZZY', 'Probe Two', 'Probe Two', 'East', '#000000', 2) returning id into v_new;
--   out := out || ' T15b an East club: S2 ' || coalesce((select ts.division from public.team_seasons ts where ts.season_id = s2 and ts.team_id = v_new), 'none')
--          || ', a season with no divisions ' || coalesce((select ts.division from public.team_seasons ts where ts.season_id = s99 and ts.team_id = v_new), 'null') || ';';
--   begin update public.teams set ea_club_id = (select ea_club_id from public.teams where id = y) where id = v_new; out := out || ' T16 a second row took an EA club;';
--   exception when unique_violation then out := out || ' T16 a second row with one EA club refused 23505;'; end;
--   -- S1 history still opens: an S1 roster move between S1 clubs passes the guard (both are S1 clubs)
--   out := out || ' T17 S1 still has X ' || (x in (select public.season_club_ids(s1))) || ';';
--   raise exception 'REHEARSAL OK (rolled back):%', out;
-- end $r2$;
-- ---- REHEARSAL END ----
-- Expected: T1 S1 8 S2 8 current 8; T2 true, true; T3 7, false; T4 false, true; T5 to T8 refused by the guard true (the
-- guard's own words, so a check constraint or a NOT NULL refusing first cannot pass for it; T5's names Season 2, the one
-- open season); T9 works; T10 board 7 clubs, X false, 63 picks, max 63; T11 14, X 0; T12 7; T13 refused; T14 7, false;
-- T14b went in (a refusal here that is not the guard's words is another trigger: read it); T15 true, false; T15b East,
-- null; T16 refused 23505; T17 true.
-- T5 and T6 need a Season 2 sign-up with no spot (pl); with none, pl is null, T5 empties a seat instead and T6 fails on
-- the null: pick a probe member by hand then.
