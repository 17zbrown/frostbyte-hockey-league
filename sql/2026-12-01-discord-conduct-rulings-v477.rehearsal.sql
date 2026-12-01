-- Rehearsal for sql/2026-12-01-discord-conduct-rulings-v477.sql. The main session runs it on production as ONE execute_sql
-- call: one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol
-- step 2). Agents never run it. The probes insert suspensions, applications, ballots and messages, which write notices
-- and queue Discord posts and DMs through pg_net; pg_net is transactional, so all of it rolls back and nothing leaves.
-- A refusal is caught in its own sub-block (a savepoint); the final raise is uncaught.
--
-- The record's text from "-- 1) the one test" on is carried below byte for byte between the markers
-- (tools/discord-conduct-rulings-v477.test.mjs pins it).
--
-- X, Z, W: members with no running suspension (X signed up for Season 2 by its cutoff, W with no Season 1 roster spot);
-- S: a staffer; K: a commissioner; E1 and E2: two accounts that share an EA ID; A: a member serving a rest-of-season
-- suspension (not Discord conduct) through Season 2.
--   R0 before: no _filing_bar; guard_registration_suspended still on season_registrations; X is draft-eligible.
--   R1 the record runs.
--   R2 ruling 1: X's pending staff application (with a ballot and a message) and committee application are removed the
--      moment X's Discord-conduct suspension is issued, each archived whole; X's notice says so; Z's pending staff
--      application is removed when Z is banned. Ruling 2: X is no longer draft-eligible, X's sign-up stays.
--   R3 ruling 4: S's staff powers pause (is_staff_suspended, is_staff_voter) with no staff-duty ruling. Ruling 5: a filing
--      for S is refused, and passes for K; filing_warnings names S's suspension for K and is refused to S. Ruling 8: E2 is
--      refused when E1 is suspended, in the EA ID words, and K's warning names the shared EA ID. The folded v3.85 test: A's
--      Season 2 sign-up is refused in its old words.
--   R4 ruling 3: W's Discord-conduct suspension of nine games, issued before Season 1's busiest night, serves that night as
--      many games as the busiest club played; a second call adds nothing.
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R0
-- no _filing_bar, the v3.85 guard in place, X draft-eligible; R1 record ran; R2 X's staff and committee applications
-- (with ballot and message) removed at the suspension and archived whole, X told once with the removal named, X held out
-- of the draft with the sign-up kept; Z's application removed at the ban; R3 S paused by ruling 4 alone; S refused, K
-- passed; K's warning names the suspension and S may not read it; E2 refused in the EA ID words and K's warning names the
-- shared EA ID; A refused in the v3.85 words; R4 W's night 2026-10-14 counted 4 games (the busiest club played 4), a
-- second call added none". Afterwards production still had no _filing_bar, the v3.85 guard, no removal trigger, no
-- filing_removed_for_discipline row, no rehearsal suspension or application, and five banned members: nothing stuck.

begin;

do $r0$
declare
  s2 uuid := (select id from public.seasons where number = 2);
  x uuid;
begin
  if to_regprocedure('public._filing_bar(uuid,uuid,text)') is not null then raise exception 'R0: already applied'; end if;
  if to_regprocedure('public.guard_registration_suspended()') is null then raise exception 'R0: the v3.85 guard is gone already'; end if;
  select r.profile_id into x from public.season_registrations r join public.profiles p on p.id = r.profile_id
   where r.season_id = s2 and r.status <> 'declined' and p.role = 'member' and not p.banned and coalesce(p.discord_id, '') <> ''
     and public.is_draft_eligible(r.profile_id, s2)
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id and q.status = 'active')
     and not exists (select 1 from public.staff_applications a where a.profile_id = p.id)
   order by r.profile_id limit 1;
  if x is null then raise exception 'R0: no X'; end if;
  perform set_config('rh.x', x::text, true);
  perform set_config('rh.log', 'R0 no _filing_bar, the v3.85 guard in place, X draft-eligible', true);
end $r0$;

-- >>> record
-- 1) the one test behind every door (rulings 5 and 8)
create or replace function public._filing_bar(p_profile uuid, p_season uuid default null, p_ea text default null)
  returns jsonb language plpgsql stable security definer set search_path to '' as $f$
/* v4.77: what bars this member from filing, or null. The member first, then every league account with the same EA ID (the
   filing's own, else the profile's): a ban (Rule 7.2), a Discord-conduct suspension from playing (Rule 7.7), and, when a
   season is named (a sign-up), a suspension through that season (the v3.85 test of guard_registration_suspended) */
declare v_ea text; v_num int; r record; s public.suspensions; v_until int;
begin
  if p_profile is null then return null; end if;
  select nullif(lower(btrim(coalesce(nullif(btrim(p_ea), ''), p.ea_id))), '') into v_ea from public.profiles p where p.id = p_profile;
  if p_season is not null then select se.number into v_num from public.seasons se where se.id = p_season; end if;
  for r in select p.id, p.id <> p_profile as sibling, coalesce(nullif(p.gamertag, ''), 'A member') as name, coalesce(p.banned, false) as banned
             from public.profiles p
            where p.id = p_profile or (v_ea is not null and lower(btrim(p.ea_id)) = v_ea)
            order by (p.id <> p_profile), p.id
  loop
    if r.banned then return jsonb_build_object('kind', 'ban', 'sibling', r.sibling, 'profile', r.id, 'name', r.name); end if;
    select * into s from public.suspensions x
     where x.profile_id = r.id and x.status = 'active' and public.discord_conduct_running(x, now())
     order by x.created_at desc limit 1;
    if s.id is not null then
      return jsonb_build_object('kind', 'discord', 'sibling', r.sibling, 'profile', r.id, 'name', r.name, 'mode', s.mode,
        'ends_at', s.ends_at, 'until_season', s.until_season, 'games_total', s.games_total,
        'games_served', (select count(*) from public.suspension_games g where g.suspension_id = s.id));
    end if;
    if v_num is not null then
      select max(x.until_season) into v_until from public.suspensions x
       where x.profile_id = r.id and x.status = 'active' and x.mode = 'seasons' and x.until_season >= v_num;
      if v_until is not null then
        return jsonb_build_object('kind', 'seasons', 'sibling', r.sibling, 'profile', r.id, 'name', r.name, 'until_season', v_until, 'season', v_num);
      end if;
    end if;
  end loop;
  return null;
end $f$;
revoke all on function public._filing_bar(uuid, uuid, text) from public, anon, authenticated;

-- the bar in words: " is banned from the league (Rule 7.2)", " is serving a suspension for ... through December 20 (Rule 7.7)"
create or replace function public._filing_bar_words(b jsonb)
  returns text language sql stable set search_path to '' as $f$
  select case b->>'kind'
    when 'ban' then ' is banned from the league (Rule 7.2)'
    when 'seasons' then ' is suspended through Season ' || (b->>'until_season') || ' (Rule 7.2)'
    else ' is serving a suspension for conduct in the league Discord' ||
      case b->>'mode'
        when 'date' then ' through ' || to_char((b->>'ends_at')::timestamptz at time zone 'America/New_York', 'FMMonth FMDD')
        when 'games' then ', with ' || greatest((b->>'games_total')::int - (b->>'games_served')::int, 0) || ' of ' || (b->>'games_total') || ' games left'
        when 'seasons' then ' through Season ' || (b->>'until_season')
        else '' end || ' (Rule 7.7)' end;
$f$;
revoke all on function public._filing_bar_words(jsonb) from public, anon, authenticated;

-- the commissioner's warning before any door (ruling 5): the same test, in words, for the members a door is about to seat
create or replace function public.filing_warnings(p_profiles uuid[])
  returns table (profile_id uuid, warning text) language plpgsql stable security definer set search_path to '' as $f$
/* v4.77 (ruling 5): every office door (the Control Center seat picker and staff role, committee appointment, a Team HQ
   appointment) reads this before it writes and shows the warning; the commissioner may go ahead. Commissioners only: it
   names other accounts that share an EA ID */
begin
  if not public.is_commissioner() then
    raise exception 'Only a commissioner reads the warnings before an office door (Rule 7.7).' using errcode = '42501';
  end if;
  return query
    select x.id, coalesce(nullif(p.gamertag, ''), 'This member') ||
           case when (b.b->>'sibling')::boolean then ' shares an EA ID with ' || (b.b->>'name') || ', who' else '' end ||
           public._filing_bar_words(b.b) || '. As a commissioner you may still go ahead.'
      from unnest(coalesce(p_profiles, '{}')) as x(id)
      left join public.profiles p on p.id = x.id
      cross join lateral (select public._filing_bar(x.id) as b) b
     where b.b is not null;
end $f$;
revoke all on function public.filing_warnings(uuid[]) from public, anon;
grant execute on function public.filing_warnings(uuid[]) to authenticated;

-- 2) the filing guard: the shared test, a commissioner passes (rulings 5 and 8)
create or replace function public.guard_discord_suspended_filing()
  returns trigger language plpgsql security definer set search_path to '' as $f$
/* v4.74 (commissioner, 2026-12-01: "... as well as not able to sign up or apply for any positions"; Rule 7.7). v4.75: a
   refile by UPDATE is a filing too; a ban is refused; an upsert onto the member's own sign-up or pending application is an
   edit, refused in words that fit it.
   v4.77 (rulings 5 and 8): the test is _filing_bar (the member and every account with the same EA ID; for a sign-up also a
   suspension through that season, the v3.85 guard folded in). A commissioner goes through, as at every office door; the
   site has warned them first with filing_warnings, the same test's words */
declare
  v jsonb := to_jsonb(new);
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_who uuid := coalesce(v->>'nominee_id', v->>'profile_id')::uuid;
  v_reg boolean := tg_table_name = 'season_registrations';
  b jsonb;
  v_edit boolean := false;
  v_name text;
  v_state text;
begin
  if tg_op = 'UPDATE' and not (v->>'status' = 'pending'
       and ((v_old->>'status') is distinct from 'pending'
            or coalesce(v->>'nominee_id', v->>'profile_id') is distinct from coalesce(v_old->>'nominee_id', v_old->>'profile_id'))) then
    return new;
  end if;
  b := public._filing_bar(v_who, case when v_reg then (v->>'season_id')::uuid end, v->>'ea_id');
  if b is null or public.is_commissioner() then return new; end if;
  v_state := case b->>'kind' when 'ban' then 'banned from the league'
                             when 'seasons' then 'suspended through Season ' || (b->>'until_season')
                             else 'suspended for conduct in the league Discord' end;
  if tg_table_name = 'management_applications' then
    select nullif(gamertag, '') into v_name from public.profiles where id = v_who;
    v_name := coalesce(v_name, 'That member');
    if (b->>'sibling')::boolean then
      raise exception '% shares an EA ID with a league account that is %, so they cannot be named to a club''s front office (Rule 1.1).',
        v_name, v_state using errcode = '42501';
    end if;
    if b->>'kind' = 'ban' then
      raise exception '% is banned from the league, so they cannot be named to a club''s front office (Rule 7.2).', v_name using errcode = '42501';
    end if;
    raise exception '% is suspended for conduct in the league Discord, so they cannot be named to a club''s front office while the suspension runs (Rule 7.7).',
      v_name using errcode = '42501';
  end if;
  if (b->>'sibling')::boolean then
    raise exception 'Another league account with your EA ID is %, so you cannot % (Rule 1.1).',
      v_state, case when v_reg then 'sign up' else 'apply for any position' end using errcode = '42501';
  end if;
  if b->>'kind' = 'ban' then
    raise exception '%', case when v_reg then 'A member banned from the league cannot register (Rule 7.2).'
                              else 'A member banned from the league cannot apply for any position (Rule 7.2).' end using errcode = '42501';
  end if;
  if b->>'kind' = 'seasons' then
    raise exception 'You are suspended through Season %, so you cannot register for Season % (Rule 7.2).', b->>'until_season', b->>'season'
      using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    v_edit := case tg_table_name
      when 'season_registrations' then exists (select 1 from public.season_registrations r
                                                 where r.season_id = (v->>'season_id')::uuid and r.profile_id = v_who)
      when 'owner_applications' then exists (select 1 from public.owner_applications a
                                               where a.season_id = (v->>'season_id')::uuid and a.profile_id = v_who and a.status = 'pending')
      when 'staff_applications' then exists (select 1 from public.staff_applications a where a.profile_id = v_who and a.status = 'pending')
      else false end;
  end if;
  if v_reg then
    raise exception 'You are suspended for conduct in the league Discord, so you cannot % while the suspension runs (Rule 7.7).',
      case when v_edit then 'change your sign-up' else 'sign up' end using errcode = '42501';
  end if;
  raise exception 'You are suspended for conduct in the league Discord, so you cannot % while the suspension runs (Rule 7.7).',
    case when v_edit then 'change your application' else 'apply for any position' end using errcode = '42501';
end $f$;
revoke all on function public.guard_discord_suspended_filing() from public, anon, authenticated;

-- the v3.85 sign-up guard is folded into the shared test above (its text lives in sql/2026-10-02-discipline-removes-v385.sql)
drop trigger if exists guard_registration_suspended_trg on public.season_registrations;
drop function if exists public.guard_registration_suspended();

-- 3) open filings are removed when a Discord-conduct suspension starts or a member is banned (ruling 1)
create or replace function public._remove_open_filings(p_profile uuid, p_why text)
  returns integer language plpgsql security definer set search_path to '' as $f$
/* v4.77 (commissioner, 2026-12-01: "Remove the application entirely if a player is suspended or banned"): every pending
   owner, staff and committee manager application of the member and every pending GM or AGM nomination of them is archived
   whole (row, ballots, messages) in admin_audit and then deleted, the application row first, so the ballot table's resolve
   trigger (it fires on DELETE too) finds nothing to tally. Decided rows stay. Nobody is told here */
declare r record; v_row jsonb; v_ballots jsonb; v_msgs jsonb; n int := 0;
begin
  if p_profile is null then return 0; end if;
  for r in select 'owner' as t, a.id from public.owner_applications a where a.profile_id = p_profile and a.status = 'pending'
           union all select 'staff', a.id from public.staff_applications a where a.profile_id = p_profile and a.status = 'pending'
           union all select 'committee', a.id from public.committee_applications a where a.profile_id = p_profile and a.status = 'pending'
           union all select 'management', a.id from public.management_applications a where a.nominee_id = p_profile and a.status = 'pending'
  loop
    v_row := case r.t
      when 'owner' then (select to_jsonb(a) from public.owner_applications a where a.id = r.id)
      when 'staff' then (select to_jsonb(a) from public.staff_applications a where a.id = r.id)
      when 'committee' then (select to_jsonb(a) from public.committee_applications a where a.id = r.id)
      else (select to_jsonb(a) from public.management_applications a where a.id = r.id) end;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_ballots from public.application_ballots x where x.app_type = r.t and x.application_id = r.id;
    select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_msgs from public.application_messages x where x.app_type = r.t and x.application_id = r.id;
    perform public.log_admin_action('filing_removed_for_discipline', r.t || '_application', r.id::text, jsonb_build_object(
      'profile', p_profile, 'why', p_why, 'version', '4.77', 'row', v_row, 'ballots', v_ballots, 'messages', v_msgs,
      'undo', 'insert the row, then its ballots and messages, from this entry'));
    if r.t = 'owner' then delete from public.owner_applications where id = r.id;
    elsif r.t = 'staff' then delete from public.staff_applications where id = r.id;
    elsif r.t = 'committee' then delete from public.committee_applications where id = r.id;
    else delete from public.management_applications where id = r.id; end if;
    delete from public.application_ballots x where x.app_type = r.t and x.application_id = r.id;
    delete from public.application_messages x where x.app_type = r.t and x.application_id = r.id;
    n := n + 1;
  end loop;
  return n;
end $f$;
revoke all on function public._remove_open_filings(uuid, text) from public, anon, authenticated;

create or replace function public.remove_open_filings_trg()
  returns trigger language plpgsql security definer set search_path to '' as $f$
/* v4.77 (ruling 1): a suspension that becomes a running Discord-conduct one from playing (issued, or made one by an
   extension's headings or a commissioner's correction), or a ban (profiles.banned turning on, whichever door set it) */
begin
  if tg_table_name = 'suspensions' then
    if public.discord_conduct_running(new, now()) and (tg_op = 'INSERT' or not public.discord_conduct_running(old, now())) then
      perform public._remove_open_filings(new.profile_id, 'suspension ' || new.id);
    end if;
  elsif new.banned and not coalesce(old.banned, false) then
    perform public._remove_open_filings(new.id, 'ban');
  end if;
  return null;
end $f$;
revoke all on function public.remove_open_filings_trg() from public, anon, authenticated;
drop trigger if exists remove_open_filings_trg on public.suspensions;
create trigger remove_open_filings_trg after insert or update of venue, status, scope on public.suspensions
  for each row execute function public.remove_open_filings_trg();
drop trigger if exists remove_open_filings_trg on public.profiles;
create trigger remove_open_filings_trg after update of banned on public.profiles
  for each row execute function public.remove_open_filings_trg();

-- 4) staff and committee powers pause for a Discord-conduct suspension (ruling 4)
create or replace function public._staff_scope_suspended(p_profile uuid)
  returns boolean language sql stable security definer set search_path to 'public' as $f$
  /* v3.51's is_staff_suspended, unchanged: a ruling that suspends staff duties (scope staff or both) */
  select p_profile is not null and exists (
    select 1 from public.suspensions s
     where s.profile_id = p_profile and s.status = 'active' and s.mode <> 'warning'
       and s.scope in ('staff','both') and public.suspension_running_at(s, now()));
$f$;
revoke all on function public._staff_scope_suspended(uuid) from public, anon, authenticated;

create or replace function public.is_staff_suspended(p_profile uuid)
  returns boolean language sql stable security definer set search_path to 'public' as $f$
  /* v3.51: a staff official suspended from their duties (scope staff or both) is not staff while it runs.
     v4.77 (ruling 4): nor is one serving a Discord-conduct suspension from playing (Rule 7.7), as if the official had chosen
     both; every staff and committee power reads this. A commissioner is never switched off this way */
  select p_profile is not null and (public._staff_scope_suspended(p_profile) or public.is_discord_suspended(p_profile));
$f$;

-- 5) game nights (ruling 3)
create or replace function public._discord_suspension_night(p_season uuid, p_night date)
  returns void language plpgsql security definer set search_path to '' as $f$
/* v4.77 (ruling 3): a Discord-conduct suspension counted in games, of a member with no roster spot in the season, is served
   on league game nights, so it always ends on its own (the member may not sign up while it runs, so no club game would ever
   count). A night counts what a rostered member would serve: as many games as the club that played the most final,
   unvoided games that night (from the suspension on) played. Called when a game goes final, and again when one is reopened
   or voided, as v4.59's pool nights are; it only adds up to that count, so calling it again changes nothing */
declare s record; v_k int; v_have int; v_total int; v_add int;
begin
  if p_season is null or p_night is null then return; end if;
  for s in select x.id, x.created_at, x.games_total from public.suspensions x
            where x.status = 'active' and x.mode = 'games' and x.venue = 'discord' and x.scope in ('play', 'both')
              and not exists (select 1 from public.roster_spots rs where rs.season_id = p_season and rs.profile_id = x.profile_id)
  loop
    select coalesce(max(c.n), 0) into v_k from (
      select t.team_id, count(*) as n from public.games g
       cross join lateral (values (g.home_team_id), (g.away_team_id)) as t(team_id)
       where g.season_id = p_season and g.status = 'final' and not coalesce(g.voided, false)
         and (g.scheduled_at at time zone 'America/New_York')::date = p_night and g.scheduled_at >= s.created_at
       group by t.team_id) c;
    select count(*) filter (where (sg.game_at at time zone 'America/New_York')::date = p_night), count(*)
      into v_have, v_total from public.suspension_games sg where sg.suspension_id = s.id;
    v_add := least(v_k - v_have, coalesce(s.games_total, 0) - v_total);
    if v_add > 0 then
      insert into public.suspension_games (suspension_id, game_id, team_id, game_at)
      select s.id, g.id, null, g.scheduled_at from public.games g
       where g.season_id = p_season and g.status = 'final' and not coalesce(g.voided, false)
         and (g.scheduled_at at time zone 'America/New_York')::date = p_night and g.scheduled_at >= s.created_at
         and not exists (select 1 from public.suspension_games x where x.suspension_id = s.id and x.game_id = g.id)
       order by g.scheduled_at, g.id
       limit v_add
      on conflict do nothing;
    end if;
  end loop;
end $f$;
revoke all on function public._discord_suspension_night(uuid, date) from public, anon, authenticated;

create or replace function public.count_suspension_games()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  if coalesce(old.status::text,'') = 'final' and (new.status::text <> 'final' or coalesce(new.voided,false)) then
    delete from public.suspension_games where game_id = new.id;
    /* v4.59: a pool player's night rode on this game; another final game of that night carries it now */
    if public.market_on(new.season_id) then
      perform public._market_pool_suspension_night(new.season_id, (new.scheduled_at at time zone 'America/New_York')::date);
    end if;
    /* v4.77 (ruling 3): so does a Discord-conduct suspension's night, in every season */
    perform public._discord_suspension_night(new.season_id, (new.scheduled_at at time zone 'America/New_York')::date);
    return null;
  end if;
  if new.status::text = 'final' and not coalesce(new.voided,false)
     and (coalesce(old.status::text,'') <> 'final' or coalesce(old.voided,false)) then
    insert into public.suspension_games(suspension_id, game_id, team_id, game_at)
    select s.id, new.id, rs.team_id, coalesce(new.scheduled_at, now())
      from public.suspensions s
      join public.roster_spots rs on rs.profile_id = s.profile_id and rs.season_id = new.season_id
                                  and rs.team_id in (new.home_team_id, new.away_team_id)
     where s.status = 'active' and s.mode = 'games'
       and s.created_at <= coalesce(new.scheduled_at, now())
       and (select count(*) from public.suspension_games x where x.suspension_id = s.id) < coalesce(s.games_total,0)
    on conflict do nothing;
    /* v4.59: a training camp pool player serves per league game night (public._market_pool_suspension_night) */
    if public.market_on(new.season_id) then
      perform public._market_pool_suspension_night(new.season_id, (new.scheduled_at at time zone 'America/New_York')::date);
    end if;
    /* v4.77 (ruling 3): a Discord-conduct suspension of a member with no roster spot serves on game nights */
    perform public._discord_suspension_night(new.season_id, (new.scheduled_at at time zone 'America/New_York')::date);
  end if;
  return null;
end $function$;

-- 6) anchored patches, each matching exactly once
do $patch$
declare
  v_fn text[] := array['public._market_pool_suspension_night(uuid,date)', 'public.is_draft_eligible(uuid,uuid)',
                       'public.draft_make_pick(uuid,uuid)', 'public.appoint_committee_manager(text,uuid)',
                       'public.notify_suspension()', 'public.extend_suspension(uuid,integer,integer,text,text[])'];
  v_old text[] := array[
    $o$     where s.status = 'active' and s.mode = 'games' and s.created_at <= r.scheduled_at$o$,
    $o$  select
    exists (select 1 from public.season_registrations sr, cur$o$,
    $o$  if not public.is_draft_eligible(p_player, v_season) then$o$,
    $o$  if public.is_staff_suspended(p_profile) then$o$,
    $o$and you may not sign up for a season or apply for any position (Rule 7.7).$o$,
    $o$and you may not sign up for a season or apply for any position (Rule 7.7).$o$];
  v_new text[] := array[
    $n$     where s.status = 'active' and s.mode = 'games' and s.created_at <= r.scheduled_at
       /* v4.77 (ruling 3): a Discord-conduct suspension serves its nights in _discord_suspension_night instead */
       and not (s.venue = 'discord' and s.scope in ('play', 'both'))$n$,
    $n$  select
    /* v4.77 (ruling 2): a member serving a Discord-conduct suspension is held out of the draft until it ends (Rule 7.7) */
    not public.is_discord_suspended(p_profile) and
    exists (select 1 from public.season_registrations sr, cur$n$,
    $n$  /* v4.77 (ruling 2): held out of the draft, said in the rule's words before the eligibility test (which reads it too) */
  if public.is_discord_suspended(p_player) then
    raise exception 'That player is serving a suspension for conduct in the league Discord, so they are held out of the draft until it ends (Rule 7.7).';
  end if;
  if not public.is_draft_eligible(p_player, v_season) then$n$,
    $n$  /* v4.77 (ruling 5): a ruling that suspends staff duties still bars the seat; a Discord-conduct suspension, which pauses
     staff powers (ruling 4), does not: the commissioner has been warned (filing_warnings) and the seat holds no power until
     it ends (is_committee_manager reads is_staff_suspended) */
  if public._staff_scope_suspended(p_profile) then$n$,
    $n$and you may not sign up for a season or apply for any position; any application or nomination of yours that was still open has been removed (Rule 7.7).$n$,
    $n$and you may not sign up for a season or apply for any position; any application or nomination of yours that was still open has been removed (Rule 7.7).$n$];
  v_def text; v_out text; i int; n int;
begin
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v4.77: the % anchor matched % times', v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v4.77: % changed by more than its patch', v_fn[i]; end if;
  end loop;
end
$patch$;

do $check$
declare f text;
begin
  if to_regprocedure('public.guard_registration_suspended()') is not null
     or exists (select 1 from pg_trigger where tgname = 'guard_registration_suspended_trg') then
    raise exception 'v4.77 check: the v3.85 guard is still there';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'remove_open_filings_trg' and tgrelid = 'public.suspensions'::regclass)
     or not exists (select 1 from pg_trigger where tgname = 'remove_open_filings_trg' and tgrelid = 'public.profiles'::regclass) then
    raise exception 'v4.77 check: a removal trigger is missing';
  end if;
  foreach f in array array['public._filing_bar(uuid,uuid,text)', 'public._filing_bar_words(jsonb)', 'public._remove_open_filings(uuid,text)',
                           'public.remove_open_filings_trg()', 'public._staff_scope_suspended(uuid)', 'public._discord_suspension_night(uuid,date)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      raise exception 'v4.77 check: the API roles can run %', f;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.filing_warnings(uuid[])', 'execute') or not has_function_privilege('authenticated', 'public.filing_warnings(uuid[])', 'execute') then
    raise exception 'v4.77 check: filing_warnings grants are wrong';
  end if;
  if not has_function_privilege('anon', 'public.is_staff_suspended(uuid)', 'execute') then
    raise exception 'v4.77 check: is_staff_suspended lost the grant the anon-readable policies need';
  end if;
  if position('_discord_suspension_night' in pg_get_functiondef('public.count_suspension_games()'::regprocedure)) = 0
     or position('has been removed' in pg_get_functiondef('public.notify_suspension()'::regprocedure)) = 0
     or position('not public.is_discord_suspended(p_profile)' in pg_get_functiondef('public.is_draft_eligible(uuid,uuid)'::regprocedure)) = 0 then
    raise exception 'v4.77 check: a patch is missing';
  end if;
end
$check$;
-- <<< record

do $r2$
declare
  s2 uuid := (select id from public.seasons where number = 2);
  x uuid := current_setting('rh.x')::uuid;
  s uuid := (select id from public.profiles where role = 'staff' and not banned and not exists (select 1 from public.suspensions q where q.profile_id = profiles.id and q.status = 'active') order by id limit 1);
  z uuid; app uuid; capp uuid; zapp uuid; n_before int; v_body text; n int;
begin
  select p.id into z from public.profiles p where p.role = 'member' and not p.banned and p.id <> x
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id and q.status = 'active')
     and not exists (select 1 from public.staff_applications a where a.profile_id = p.id)
   order by p.id limit 1;
  perform set_config('app.app_decide', 'on', true);
  insert into public.staff_applications (profile_id, pitch, departments) values (x, 'rehearsal', '{community}') returning id into app;
  insert into public.staff_applications (profile_id, pitch, departments) values (z, 'rehearsal', '{community}') returning id into zapp;
  perform set_config('app.app_decide', '', true);
  insert into public.committee_applications (committee_key, profile_id, pitch) values ('community', x, 'rehearsal') returning id into capp;
  insert into public.application_ballots (app_type, application_id, voter_id, vote) values ('staff', app, s, 'approve');
  insert into public.application_messages (app_type, application_id, sender_id, body) values ('staff', app, s, 'rehearsal');
  select count(*) into n_before from public.notifications where profile_id = x;
  insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue, reason_codes)
    values (x, 'Slurs: rehearsal', 'date', now() + interval '3 days', 'play', 'discord', '{slurs}');
  if exists (select 1 from public.staff_applications where id = app) or exists (select 1 from public.committee_applications where id = capp)
     or exists (select 1 from public.application_ballots where application_id = app) or exists (select 1 from public.application_messages where application_id = app) then
    raise exception 'R2: X''s open filings were not removed';
  end if;
  select count(*) into n from public.admin_audit a where a.action = 'filing_removed_for_discipline' and a.target_id in (app::text, capp::text)
     and jsonb_typeof(a.detail->'row') = 'object';
  if n <> 2 or not exists (select 1 from public.admin_audit a where a.target_id = app::text and jsonb_array_length(a.detail->'ballots') = 1 and jsonb_array_length(a.detail->'messages') = 1) then
    raise exception 'R2: the archive is wrong (% rows)', n;
  end if;
  select body into v_body from public.notifications where profile_id = x and title = 'You have been suspended' order by created_at desc limit 1;
  if (select count(*) from public.notifications where profile_id = x) <> n_before + 1 or position('has been removed' in coalesce(v_body, '')) = 0 then
    raise exception 'R2: X was told something other than the one notice: %', v_body;
  end if;
  if public.is_draft_eligible(x, s2) or not exists (select 1 from public.season_registrations where profile_id = x and season_id = s2) then
    raise exception 'R2: X is still draft-eligible, or lost the sign-up';
  end if;
  perform set_config('app.role_grant', 'on', true);
  update public.profiles set banned = true where id = z;
  perform set_config('app.role_grant', '', true);
  if exists (select 1 from public.staff_applications where id = zapp)
     or not exists (select 1 from public.admin_audit a where a.action = 'filing_removed_for_discipline' and a.target_id = zapp::text and a.detail->>'why' = 'ban') then
    raise exception 'R2: Z''s open filing was not removed by the ban';
  end if;
  perform set_config('rh.s', s::text, true);
  perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 X''s staff and committee applications (with ballot and message) removed at the suspension and archived whole, X told once with the removal named, X held out of the draft with the sign-up kept; Z''s application removed at the ban', true);
end $r2$;

do $r3$
declare
  s uuid := current_setting('rh.s')::uuid;
  k uuid := (select id from public.profiles where role = 'commissioner' order by id limit 1);
  s2 uuid := (select id from public.seasons where number = 2);
  e1 uuid; e2 uuid; a uuid; got text[] := '{}'; e text; st text; w text; w2 text;
begin
  if public.is_staff_suspended(s) or not public.is_staff_voter(s) then raise exception 'R3: S was paused before the suspension'; end if;
  insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue, reason_codes)
    values (s, 'Vulgar language: rehearsal', 'date', now() + interval '3 days', 'play', 'discord', '{vulgar}');
  if not public.is_staff_suspended(s) or public._staff_scope_suspended(s) or public.is_staff_voter(s) then
    raise exception 'R3: S''s staff powers did not pause by ruling 4 alone';
  end if;
  begin insert into public.committee_applications (committee_key, profile_id, pitch) values ('community', s, 'rehearsal'); got := got || 'ACCEPTED'::text;
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
  begin insert into public.committee_applications (committee_key, profile_id, pitch) values ('officiating', s, 'rehearsal') returning 'K passed' into st; got := got || st;
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  select f.warning into w from public.filing_warnings(array[s]) f;
  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  begin perform public.filing_warnings(array[s]); got := got || 'ACCEPTED'::text;
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  perform set_config('request.jwt.claims', '', true);
  if got[1] <> '42501 You are suspended for conduct in the league Discord, so you cannot apply for any position while the suspension runs (Rule 7.7).' then raise exception 'R3 refused: %', got[1]; end if;
  if got[2] <> 'K passed' then raise exception 'R3 commissioner: %', got[2]; end if;
  if w is null or position('is serving a suspension for conduct in the league Discord through' in w) = 0 or position('As a commissioner you may still go ahead.' in w) = 0 then raise exception 'R3 warning: %', w; end if;
  if got[3] not like '42501 Only a commissioner reads the warnings%' then raise exception 'R3 warning to staff: %', got[3]; end if;
  select a1.id, a2.id into e1, e2 from public.profiles a1 join public.profiles a2 on lower(btrim(a1.ea_id)) = lower(btrim(a2.ea_id)) and a1.id < a2.id
   where coalesce(btrim(a1.ea_id), '') <> '' and not a1.banned and not a2.banned
     and not exists (select 1 from public.suspensions q where q.profile_id in (a1.id, a2.id) and q.status = 'active')
   order by a1.id limit 1;
  if e1 is null then raise exception 'R3: no pair of accounts shares an EA ID'; end if;
  insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue, reason_codes)
    values (e1, 'Spamming: rehearsal', 'date', now() + interval '3 days', 'play', 'discord', '{spam}');
  begin insert into public.committee_applications (committee_key, profile_id, pitch) values ('community', e2, 'rehearsal'); got := got || 'ACCEPTED'::text;
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  if got[4] <> '42501 Another league account with your EA ID is suspended for conduct in the league Discord, so you cannot apply for any position (Rule 1.1).' then raise exception 'R3 EA ID: %', got[4]; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
  select f.warning into w2 from public.filing_warnings(array[e2]) f;
  perform set_config('request.jwt.claims', '', true);
  if position(' shares an EA ID with ' in coalesce(w2, '')) = 0 then raise exception 'R3 EA ID warning: %', w2; end if;
  select q.profile_id into a from public.suspensions q join public.profiles p on p.id = q.profile_id
   where q.status = 'active' and q.mode = 'seasons' and q.until_season >= 2 and coalesce(q.venue, 'ice') <> 'discord' and not p.banned
     and not exists (select 1 from public.season_registrations r where r.profile_id = q.profile_id and r.season_id = s2)
   order by q.profile_id limit 1;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin insert into public.season_registrations (season_id, profile_id, position) values (s2, a, 'C'); got := got || 'ACCEPTED'::text;
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  if got[5] not like '42501 You are suspended through Season %, so you cannot register for Season 2 (Rule 7.2).' then raise exception 'R3 folded guard: %', got[5]; end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R3 S paused by ruling 4 alone; S refused, K passed; K''s warning names the suspension and S may not read it; E2 refused in the EA ID words and K''s warning names the shared EA ID; A refused in the v3.85 words', true);
end $r3$;

do $r4$
declare
  s1 uuid := (select id from public.seasons where number = 1);
  d date; k int; w uuid; sid uuid; n1 int; n2 int;
begin
  select (g.scheduled_at at time zone 'America/New_York')::date into d from public.games g
   where g.season_id = s1 and g.status = 'final' and not coalesce(g.voided, false)
   group by 1 order by count(*) desc, 1 limit 1;
  select coalesce(max(c.n), 0) into k from (select t.team_id, count(*) n from public.games g cross join lateral (values (g.home_team_id), (g.away_team_id)) t(team_id)
     where g.season_id = s1 and g.status = 'final' and not coalesce(g.voided, false) and (g.scheduled_at at time zone 'America/New_York')::date = d group by 1) c;
  select p.id into w from public.profiles p where p.role = 'member' and not p.banned
     and not exists (select 1 from public.roster_spots rs where rs.profile_id = p.id and rs.season_id = s1)
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id and q.status = 'active')
   order by p.id limit 1;
  insert into public.suspensions (profile_id, reason, mode, games_total, scope, venue, reason_codes, created_at)
    values (w, 'Vulgar language: rehearsal', 'games', 9, 'play', 'discord', '{vulgar}', ((d - 1)::timestamp at time zone 'America/New_York'))
    returning id into sid;
  perform public._discord_suspension_night(s1, d);
  select count(*) into n1 from public.suspension_games where suspension_id = sid;
  perform public._discord_suspension_night(s1, d);
  select count(*) into n2 from public.suspension_games where suspension_id = sid;
  if k < 1 or n1 <> least(k, 9) or n2 <> n1 then raise exception 'R4: night % counted % then % (club games %)', d, n1, n2, k; end if;
  perform set_config('rh.log', current_setting('rh.log') || format('; R4 W''s night %s counted %s games (the busiest club played %s), a second call added none', d, n1, k), true);
end $r4$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
