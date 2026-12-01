-- v4.74 (2026-12-01): a member suspended for conduct in the league Discord is timed out there for as long as the
-- suspension runs, and may not sign up for a season or apply for any position while it runs.
--
-- Commissioner, 2026-12-01: "If a player is suspended due to discord violations like [a member] is, the should be set in
-- timeout on the discord server until their suspension is complete as well as not able to sign up or apply for any
-- positions."
--
-- How a Discord-conduct suspension is told apart: suspensions.venue (v3.51). _issue_suspension writes 'discord' when the
-- official records one of the conduct headings of Rule 7.7 (vulgar language, slurs, inappropriate content, spamming,
-- other) or the issuer holds the community role alone, and 'ice' otherwise. link_appeal and check_suspended_appearances
-- already read it (which committee hears the appeal), and discord-sync read it for the v3.51 timeout. Nothing here reads
-- the free-text reason.
--
-- Why: discord-sync timed out only a DATE suspension with venue 'discord' (v3.51, Rule 7.7: a member with no roster spot),
-- judged "running" by its own REST filter instead of suspension_running_at, and app_config.discord_timeouts_applied was
-- still empty on 2026-12-01: no timeout had ever been set. A game-count or rest-of-season suspension for Discord conduct
-- timed nobody out, and nothing stopped a member under one from signing up or applying: guard_registration_suspended
-- refuses only a ban or a rest-of-season suspension (any venue), and no application table read a suspension at all.
--
-- What changes:
--   1. discord_conduct_running(s, ts), the ONE test: venue 'discord', scope play or both, and suspension_running_at(s, ts),
--      the one definition of running (served, lifted, a warning and a used-up game count all read false there). A
--      suspension from staff duties alone bars no playing (Rule 7.2), so it times nobody out and bars no sign-up.
--   2. is_discord_suspended(profile): any such suspension running now.
--   3. discord_timeout_board(): one row per member under one, with the moment it ends for a date suspension and null for
--      one with no fixed end (a game count or a season). service_role only; discord-sync reads it every two minutes and
--      sets, renews (Discord caps a timeout at 28 days) and clears the timeout (jobs/discord-sync.js, v4.74).
--   4. guard_discord_suspended_filing(), trigger a_guard_discord_suspension, BEFORE INSERT on season_registrations,
--      owner_applications, staff_applications and committee_applications (the applicant, profile_id) and on
--      management_applications (the nominee, nominee_id: a General Manager or Assistant GM nomination is the application
--      for that seat). An upsert fires a BEFORE INSERT trigger whether or not it then updates, so editing or refiling is
--      refused too; withdrawing (an UPDATE) is not. Nobody is exempt, a commissioner included: lifting the suspension
--      (Rules 7.2 and 7.6) is the remedy, as for guard_registration_suspended. The name sorts before every other BEFORE
--      INSERT trigger on those tables (aa_stamp_owner_app_season, ab_guard_owner_app_signed_up, guard_registration_*), so
--      the member is told this reason first. Only apply_committee_seat inserts into any of the five from the database, as
--      the member's own door, so no automation can be stopped by it.
--   5. The running rest-of-season suspension 1f5424fc-8dc1-425d-8aa2-268d596201b8 is the one the commissioner's words name
--      as a Discord-violation suspension. Its complaint (4c672ab6-8544-4953-9c6d-4f3fa1e6620a) is titled "Discord
--      behavior", and it was issued on 2026-11-26 from the Season 2 Staff Desk, whose discipline form sent no headings
--      until v4.69 (2026-11-29), so _issue_suspension recorded it 'ice'. Its venue is corrected to 'discord' on the
--      commissioner's statement, with an admin_audit row carrying the undo. Its headings are left empty: they are the
--      issuing official's to record. An UPDATE of venue fires only the statement-level live mark (no notice, no Discord
--      post). No other suspension is changed.
--   6. guard_app_insert's refusal text said "Only the staff vote or a commissioner decides it", stale since v4.70 (a
--      commissioner decides every owner application). Anchored text replacement, exactly once.
-- What does not change: suspension_running_at, _issue_suspension, guard_registration_suspended, an application already
-- pending when a suspension begins (it stays pending; the deciders see the suspension on the record), Rule 7.2's other
-- restrictions. Nothing here posts to Discord; the job sets the timeout on its next tick after the Edge redeploy.
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R0
-- venue ice, no board, 0 pending applications of M; R1 record ran; R2 one test right on 9 cases, board has 1 row(s), M
-- open-ended; R3 as M: staff application, Season 2 sign-up upsert and owner application each refused 42501 with the Rule
-- 7.7 words; R4 committee application and GM nomination of M refused 42501 with the Rule 7.7 words; R5 venue ice: sign-up
-- refused by guard_registration_suspended's own words, staff application stored pending". A first run stopped at R4 (no
-- club has an Owner between seasons) and the probe now has a commissioner nominate. Afterwards production still read
-- venue 'ice', no board, no a_guard_discord_suspension trigger, no suspension_venue_corrected audit row, no rehearsal
-- application row, and guard_app_insert's old text: nothing stuck.
-- Applied as migration v474_discord_conduct_timeout (2026-12-01); its self-checks passed, and tools/sql/grant-audit.sql then
-- returned zero rows.

-- 1) the one test
create or replace function public.discord_conduct_running(s public.suspensions, ts timestamptz)
  returns boolean language sql stable security definer set search_path to '' as $f$
  /* v4.74 (Rule 7.7): a playing suspension for conduct in the league Discord, running at ts. venue is the issuer's
     (headings recorded, or a community-only issuer: _issue_suspension); running is suspension_running_at's */
  select coalesce(s.venue = 'discord' and s.scope in ('play', 'both') and public.suspension_running_at(s, ts), false);
$f$;
revoke all on function public.discord_conduct_running(public.suspensions, timestamptz) from public, anon, authenticated;

-- 2) one member, now
create or replace function public.is_discord_suspended(p_profile uuid)
  returns boolean language sql stable security definer set search_path to '' as $f$
  /* v4.74: what guard_discord_suspended_filing refuses on */
  select p_profile is not null and exists (
    select 1 from public.suspensions s
     where s.profile_id = p_profile and s.status = 'active' and public.discord_conduct_running(s, now()));
$f$;
revoke all on function public.is_discord_suspended(uuid) from public, anon, authenticated;

-- 3) the board discord-sync reads
create or replace function public.discord_timeout_board()
  returns table (profile_id uuid, ends_at timestamptz) language sql stable security definer set search_path to '' as $f$
  /* v4.74: one row per member serving a Discord-conduct suspension now. ends_at is the moment a date suspension ends
     (11:59 PM ET on its last day); null when one of the member's running suspensions has no fixed end (a game count, or
     a season), which discord-sync renews within Discord's 28-day ceiling until the member is off this board */
  select s.profile_id,
         case when bool_and(s.mode = 'date' and s.ends_at is not null) then max(s.ends_at) end
    from public.suspensions s
   where s.status = 'active' and public.discord_conduct_running(s, now())
   group by s.profile_id;
$f$;
revoke all on function public.discord_timeout_board() from public, anon, authenticated;
grant execute on function public.discord_timeout_board() to service_role;

-- 4) no sign-up and no application while one runs
create or replace function public.guard_discord_suspended_filing()
  returns trigger language plpgsql security definer set search_path to '' as $f$
/* v4.74 (commissioner, 2026-12-01: "... as well as not able to sign up or apply for any positions"; Rule 7.7): a member
   serving a Discord-conduct suspension files no sign-up and no owner, staff or committee manager application, and is not
   nominated to a club's front office. The applicant is profile_id, the nominee on a management application; to_jsonb
   reads either without naming a column the table lacks */
declare
  v jsonb := to_jsonb(new);
  v_who uuid := coalesce(v->>'nominee_id', v->>'profile_id')::uuid;
  v_name text;
begin
  if not public.is_discord_suspended(v_who) then return new; end if;
  if tg_table_name = 'season_registrations' then
    raise exception 'You are suspended for conduct in the league Discord, so you cannot sign up while the suspension runs (Rule 7.7).'
      using errcode = '42501';
  elsif tg_table_name = 'management_applications' then
    select nullif(gamertag, '') into v_name from public.profiles where id = v_who;
    raise exception '% is suspended for conduct in the league Discord, so they cannot be named to a club''s front office while the suspension runs (Rule 7.7).',
      coalesce(v_name, 'That member') using errcode = '42501';
  end if;
  raise exception 'You are suspended for conduct in the league Discord, so you cannot apply for any position while the suspension runs (Rule 7.7).'
    using errcode = '42501';
end $f$;
revoke all on function public.guard_discord_suspended_filing() from public, anon, authenticated;

drop trigger if exists a_guard_discord_suspension on public.season_registrations;
create trigger a_guard_discord_suspension before insert on public.season_registrations
  for each row execute function public.guard_discord_suspended_filing();
drop trigger if exists a_guard_discord_suspension on public.owner_applications;
create trigger a_guard_discord_suspension before insert on public.owner_applications
  for each row execute function public.guard_discord_suspended_filing();
drop trigger if exists a_guard_discord_suspension on public.staff_applications;
create trigger a_guard_discord_suspension before insert on public.staff_applications
  for each row execute function public.guard_discord_suspended_filing();
drop trigger if exists a_guard_discord_suspension on public.committee_applications;
create trigger a_guard_discord_suspension before insert on public.committee_applications
  for each row execute function public.guard_discord_suspended_filing();
drop trigger if exists a_guard_discord_suspension on public.management_applications;
create trigger a_guard_discord_suspension before insert on public.management_applications
  for each row execute function public.guard_discord_suspended_filing();

-- 5) the record the ruling names, and 6) guard_app_insert's text
do $patch$
declare
  v_sid constant uuid := '1f5424fc-8dc1-425d-8aa2-268d596201b8';
  v_old text; v_new text; a text; b text; n int;
begin
  update public.suspensions set venue = 'discord'
   where id = v_sid and venue = 'ice' and status = 'active' and mode = 'seasons';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'v4.74: the venue correction matched % rows (expected 1)', n; end if;
  insert into public.admin_audit (actor, action, target_type, target_id, detail)
  values (null, 'suspension_venue_corrected', 'suspension', v_sid::text, jsonb_build_object(
    'from', 'ice', 'to', 'discord', 'version', '4.74',
    'why', 'Commissioner, 2026-12-01, names this suspension as one for Discord violations. Issued 2026-11-26 from the Season 2 Staff Desk, whose discipline form sent no conduct headings before v4.69, so it was recorded as conduct on the ice.',
    'undo', 'update public.suspensions set venue = ''ice'' where id = ''' || v_sid || ''';'));

  v_old := pg_get_functiondef('public.guard_app_insert()'::regprocedure);
  a := $a$    raise exception 'APPLICATION: A new application is filed as pending. Only the staff vote or a commissioner decides it.'$a$;
  b := $b$    /* v4.74: since v4.70 a commissioner decides every owner application by hand, and the staff vote is advice */
    raise exception 'APPLICATION: A new application is filed as pending. A commissioner decides an owner application, and the staff vote or a commissioner decides a staff application.'$b$;
  n := (length(v_old) - length(replace(v_old, a, ''))) / length(a);
  if n <> 1 then raise exception 'v4.74: the guard_app_insert anchor matched % times', n; end if;
  execute replace(v_old, a, b);
  v_new := pg_get_functiondef('public.guard_app_insert()'::regprocedure);
  if replace(v_new, b, a) <> v_old then raise exception 'v4.74: guard_app_insert changed by more than its refusal text'; end if;
end
$patch$;

do $check$
declare
  v_pid uuid := (select profile_id from public.suspensions where id = '1f5424fc-8dc1-425d-8aa2-268d596201b8');
  f text; t text;
begin
  if not public.is_discord_suspended(v_pid) then raise exception 'v4.74 check: the corrected suspension does not read as running'; end if;
  if not exists (select 1 from public.discord_timeout_board() b where b.profile_id = v_pid and b.ends_at is null) then
    raise exception 'v4.74 check: the board does not list the corrected suspension with no fixed end';
  end if;
  if exists (select 1 from public.discord_timeout_board() b
              where not exists (select 1 from public.suspensions s where s.profile_id = b.profile_id and s.status = 'active'
                                   and s.venue = 'discord' and public.suspension_running_at(s, now()))) then
    raise exception 'v4.74 check: the board lists a member with no running Discord suspension';
  end if;
  foreach f in array array['public.discord_conduct_running(public.suspensions,timestamptz)', 'public.is_discord_suspended(uuid)',
                           'public.discord_timeout_board()', 'public.guard_discord_suspended_filing()'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      raise exception 'v4.74 check: the API roles can run %', f;
    end if;
  end loop;
  if not has_function_privilege('service_role', 'public.discord_timeout_board()', 'execute') then
    raise exception 'v4.74 check: discord-sync (service_role) cannot read the board';
  end if;
  foreach t in array array['season_registrations', 'owner_applications', 'staff_applications', 'committee_applications', 'management_applications'] loop
    if not exists (select 1 from pg_trigger g where g.tgrelid = ('public.' || t)::regclass and g.tgname = 'a_guard_discord_suspension'
                     and not g.tgisinternal and g.tgenabled = 'O' and (g.tgtype & 2) = 2 and (g.tgtype & 4) = 4) then
      raise exception 'v4.74 check: % has no BEFORE INSERT guard', t;
    end if;
  end loop;
  if position('Only the staff vote or a commissioner decides it' in pg_get_functiondef('public.guard_app_insert()'::regprocedure)) > 0 then
    raise exception 'v4.74 check: guard_app_insert still says the staff vote decides an owner application';
  end if;
end
$check$;
