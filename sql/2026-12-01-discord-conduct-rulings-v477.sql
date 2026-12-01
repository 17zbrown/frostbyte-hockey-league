-- v4.77 (2026-12-01): the commissioner's rulings on the questions the v4.74 review left open (Discord-conduct suspensions).
--
-- Commissioner, 2026-12-01: "1. Remove the application entirely if a player is suspended or banned. everything else can go
-- with your recommendations." "Suspended" is read as a Discord-conduct suspension from playing (the topic of the rule),
-- plus any ban; the commissioner was told so. The numbers below are the list put to the commissioner.
--   1  When a Discord-conduct suspension from playing starts (issued, or made one later by an extension's headings or a
--      commissioner's correction), or a member is banned, every OPEN filing of theirs is removed: a pending owner, staff or
--      committee manager application, and a pending GM or AGM nomination of them. Each whole row, its ballots and its
--      messages are archived in admin_audit (filing_removed_for_discipline) first, then deleted, application row first so
--      the ballot table's resolve trigger finds nothing to tally. Decided history stays. Nobody is told by the removal; the
--      suspension notice says it (notify_suspension, extend_suspension). Nothing is removed by this record itself: on
--      2026-12-01 no running Discord-conduct suspension or ban had an open filing (checked read-only).
--   2  A sign-up already on file stays, but the member is held out of the draft (is_draft_eligible, read by the pick, the
--      end-of-draft count and the post-draft fill; draft_make_pick says why). Late placement already skipped a suspended
--      player (market_pool's suspended flag, market_claim, market_bid, the shortfall draw). The draft room shows it.
--   3  A Discord-conduct suspension counted in games, of a member with no roster spot in the season, is served on league
--      game nights: each night counts as many games as the club that played the most games that night played
--      (_discord_suspension_night, called by count_suspension_games for every season, as v4.59's pool nights are), so it
--      always ends on its own. Those suspensions leave v4.59's one-a-night pool count.
--   4  is_staff_suspended (the one test behind is_staff, has_department, is_staff_voter, staff_voter_count and the committee
--      seat powers) also reads a running Discord-conduct suspension from playing: a staffer's staff and committee powers
--      pause for its length, as if the official had chosen both. The old test (scope staff or both) is _staff_scope_suspended.
--      Club seats stay the issuing official's call (nothing here).
--   5  A commissioner goes through every door (sign-up, applications, nominations, the Control Center seat picker,
--      committee appointment, the staff role) after a warning naming the suspension (the commissioner-powers ruling;
--      v4.74's "nobody exempt" is replaced). The filing guard passes a commissioner; appoint_committee_manager refuses only a
--      suspension from staff duties by ruling (_staff_scope_suspended), so a commissioner may seat a staffer whose powers
--      ruling 4 paused (the seat holds no power until it ends). The site reads the warning from filing_warnings, the same
--      test's words, so every door gives the same answer.
--   6  A catch-up notice to the member already suspended: text drafted for the commissioner's approval; nothing here.
--   8  The EA ID is the person: _filing_bar checks the member and every league account with the same EA ID (the row's, else
--      the profile's) for a ban, a Discord-conduct suspension from playing and, for a sign-up, a suspension through that
--      season (guard_registration_suspended's v3.85 test, folded in; its trigger and function are dropped).
--   10 the member's heading waits for the issuing commissioner; 11 shipped in v4.75; 7 and 9 change nothing here.
-- Nothing here posts to Discord.
-- Applied as migration v477_discord_conduct_rulings (2026-12-01); its self-checks passed, tools/sql/grant-audit.sql (with
-- filing_warnings in check 4b) returned zero rows, and no filing was removed (none open), the timeout board still lists one
-- member, no staffer is paused, and the 12 pending Season 2 owner applications stand.
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R0
-- no _filing_bar, the v3.85 guard in place, X draft-eligible; R1 record ran; R2 X's staff and committee applications
-- (with ballot and message) removed at the suspension and archived whole, X told once with the removal named, X held out
-- of the draft with the sign-up kept; Z's application removed at the ban; R3 S paused by ruling 4 alone; S refused, K
-- passed; K's warning names the suspension and S may not read it; E2 refused in the EA ID words and K's warning names the
-- shared EA ID; A refused in the v3.85 words; R4 W's night 2026-10-14 counted 4 games (the busiest club played 4), a
-- second call added none". Afterwards production still had no _filing_bar, the v3.85 guard, no removal trigger, no
-- filing_removed_for_discipline row, no rehearsal suspension or application, and five banned members: nothing stuck.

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
