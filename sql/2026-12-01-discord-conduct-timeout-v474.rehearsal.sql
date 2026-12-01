-- Rehearsal for sql/2026-12-01-discord-conduct-timeout-v474.sql (a Discord-conduct suspension times the member out and
-- bars sign-ups and applications while it runs). The main session runs it on production as ONE execute_sql call: one
-- transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2).
-- Agents never run it. The positive control in R5 files a staff application, which writes staff notices and may queue a
-- Discord post through pg_net; pg_net is transactional, so all of it rolls back with the transaction and nothing leaves.
-- The refusals below are caught in their own sub-blocks (each a savepoint); the final raise is uncaught.
--
-- The record's text from "-- 1) the one test" on is carried below byte for byte between the markers
-- (tools/discord-conduct-timeout-v474.test.mjs pins it).
--
-- Cases (M = the member whose running suspension 1f5424fc-8dc1-425d-8aa2-268d596201b8 the ruling names):
--   R0 before: the board does not exist, the suspension reads venue 'ice', M has no pending application.
--   R1 the record runs (its own anchors and self-checks raise on anything else).
--   R2 the one test on M's rows and on copies held in memory (nothing written): the corrected suspension runs; M's served
--      Discord game suspension of 2026-10-18 does not; copies lifted, staff-scope, 'ice', a warning, a date already past
--      do not; a date three days ahead does. The board lists M with no fixed end and nobody it should not.
--   R3 as M (authenticated, through RLS): a staff application, a Season 2 sign-up upsert and a Season 2 owner application
--      are each refused 42501 with the Rule 7.7 words, before any other guard speaks.
--   R4 as the table owner: a committee seat application for M and a GM nomination of M (by a commissioner, as no club has
--      an Owner between seasons) are refused the same way.
--   R5 the guard lets anything else through: with the venue set back to 'ice' inside this transaction, M's sign-up is
--      refused by guard_registration_suspended's own words (rest-of-season), and M's staff application is stored pending.
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R0
-- venue ice, no board, 0 pending applications of M; R1 record ran; R2 one test right on 9 cases, board has 1 row(s), M
-- open-ended; R3 as M: staff application, Season 2 sign-up upsert and owner application each refused 42501 with the Rule
-- 7.7 words; R4 committee application and GM nomination of M refused 42501 with the Rule 7.7 words; R5 venue ice: sign-up
-- refused by guard_registration_suspended's own words, staff application stored pending". A first run stopped at R4 (no
-- club has an Owner between seasons) and the probe now has a commissioner nominate. Afterwards production still read
-- venue 'ice', no board, no a_guard_discord_suspension trigger, no suspension_venue_corrected audit row, no rehearsal
-- application row, and guard_app_insert's old text: nothing stuck.

begin;

do $r0$
declare v_pid uuid; v_venue text; n int;
begin
  select profile_id, venue into v_pid, v_venue from public.suspensions where id = '1f5424fc-8dc1-425d-8aa2-268d596201b8';
  if v_pid is null then raise exception 'R0: the suspension is not there'; end if;
  if v_venue <> 'ice' then raise exception 'R0: the suspension already reads venue %', v_venue; end if;
  if to_regprocedure('public.discord_timeout_board()') is not null then raise exception 'R0: the board already exists'; end if;
  select (select count(*) from public.owner_applications where profile_id = v_pid and status = 'pending')
       + (select count(*) from public.staff_applications where profile_id = v_pid and status = 'pending')
       + (select count(*) from public.committee_applications where profile_id = v_pid and status = 'pending')
       + (select count(*) from public.management_applications where nominee_id = v_pid and status = 'pending') into n;
  perform set_config('rh.m', v_pid::text, true);
  perform set_config('rh.log', format('R0 venue ice, no board, %s pending applications of M', n), true);
end $r0$;

-- >>> record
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
-- <<< record

do $r2$
declare
  m uuid := current_setting('rh.m')::uuid;
  s public.suspensions; c public.suspensions; served public.suspensions;
begin
  select * into s from public.suspensions where id = '1f5424fc-8dc1-425d-8aa2-268d596201b8';
  select * into served from public.suspensions where id = 'a85c8b40-2bd2-4a96-a6a4-32dca1bea53d';
  if not public.discord_conduct_running(s, now()) then raise exception 'R2: the corrected suspension does not run'; end if;
  if served.id is null or served.venue <> 'discord' or served.status <> 'served' then raise exception 'R2: the served row is not what was read'; end if;
  if public.discord_conduct_running(served, now()) then raise exception 'R2: a served suspension runs'; end if;
  c := s; c.status := 'lifted'; if public.discord_conduct_running(c, now()) then raise exception 'R2: a lifted copy runs'; end if;
  c := s; c.scope := 'staff'; if public.discord_conduct_running(c, now()) then raise exception 'R2: a staff-scope copy runs'; end if;
  c := s; c.venue := 'ice'; if public.discord_conduct_running(c, now()) then raise exception 'R2: an ice copy runs'; end if;
  c := s; c.mode := 'warning'; if public.discord_conduct_running(c, now()) then raise exception 'R2: a warning runs'; end if;
  c := s; c.mode := 'date'; c.ends_at := now() - interval '1 minute';
  if public.discord_conduct_running(c, now()) then raise exception 'R2: a date already past runs'; end if;
  c.ends_at := now() + interval '3 days';
  if not public.discord_conduct_running(c, now()) then raise exception 'R2: a date three days ahead does not run'; end if;
  if not public.is_discord_suspended(m) then raise exception 'R2: M is not Discord-suspended'; end if;
  if public.is_discord_suspended(null) then raise exception 'R2: null is Discord-suspended'; end if;
  if (select count(*) from public.discord_timeout_board() b where b.profile_id = m and b.ends_at is null) <> 1 then
    raise exception 'R2: the board does not list M once with no fixed end';
  end if;
  perform set_config('rh.log', current_setting('rh.log') || format('; R1 record ran; R2 one test right on 9 cases, board has %s row(s), M open-ended',
    (select count(*) from public.discord_timeout_board())), true);
end $r2$;

do $r3$
declare
  m uuid := current_setting('rh.m')::uuid;
  s2 uuid := (select id from public.seasons where number = 2);
  got text[] := '{}'; e text; st text;
begin
  if s2 is null then raise exception 'R3: no Season 2'; end if;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  begin
    insert into public.staff_applications (profile_id, pitch, departments) values (m, 'rehearsal', '{community}');
    got := got || 'staff ACCEPTED';
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  begin
    insert into public.season_registrations (season_id, profile_id, position) values (s2, m, 'C')
      on conflict (season_id, profile_id) do update set position = excluded.position;
    got := got || 'signup ACCEPTED';
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  begin
    insert into public.owner_applications (season_id, profile_id, ea_id, preferred_club, pitch, status)
      values (s2, m, 'rehearsal', 'Boston Bruins', 'rehearsal', 'pending');
    got := got || 'owner ACCEPTED';
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  execute 'reset role';
  if got[1] <> '42501 You are suspended for conduct in the league Discord, so you cannot apply for any position while the suspension runs (Rule 7.7).' then
    raise exception 'R3 staff: %', got[1]; end if;
  if got[2] <> '42501 You are suspended for conduct in the league Discord, so you cannot sign up while the suspension runs (Rule 7.7).' then
    raise exception 'R3 sign-up: %', got[2]; end if;
  if got[3] <> got[1] then raise exception 'R3 owner: %', got[3]; end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R3 as M: staff application, Season 2 sign-up upsert and owner application each refused 42501 with the Rule 7.7 words', true);
end $r3$;

do $r4$
declare
  m uuid := current_setting('rh.m')::uuid;
  v_team uuid; v_owner uuid; e text; st text; got text[] := '{}';
begin
  /* between seasons no club has an Owner, so a commissioner nominates, as one may for any club (Rule 2.6) */
  select t.id into v_team from public.teams t order by t.id limit 1;
  select id into v_owner from public.profiles where role = 'commissioner' order by id limit 1;
  if v_team is null or v_owner is null then raise exception 'R4: no club or no commissioner'; end if;
  begin
    insert into public.committee_applications (committee_key, profile_id, pitch) values ('community', m, 'rehearsal');
    got := got || 'committee ACCEPTED';
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  begin
    insert into public.management_applications (team_id, role, submitted_by, nominee_id, pitch) values (v_team, 'gm', v_owner, m, 'rehearsal');
    got := got || 'mgmt ACCEPTED';
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  if got[1] <> '42501 You are suspended for conduct in the league Discord, so you cannot apply for any position while the suspension runs (Rule 7.7).' then
    raise exception 'R4 committee: %', got[1]; end if;
  if got[2] not like '42501 % is suspended for conduct in the league Discord, so they cannot be named to a club''s front office while the suspension runs (Rule 7.7).' then
    raise exception 'R4 nomination: %', got[2]; end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R4 committee application and GM nomination of M refused 42501 with the Rule 7.7 words', true);
end $r4$;

do $r5$
declare
  m uuid := current_setting('rh.m')::uuid;
  s2 uuid := (select id from public.seasons where number = 2);
  got text[] := '{}'; e text; st text; v_status text;
begin
  update public.suspensions set venue = 'ice' where id = '1f5424fc-8dc1-425d-8aa2-268d596201b8';
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  begin
    insert into public.season_registrations (season_id, profile_id, position) values (s2, m, 'C')
      on conflict (season_id, profile_id) do update set position = excluded.position;
    got := got || 'signup ACCEPTED';
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  begin
    insert into public.staff_applications (profile_id, pitch, departments) values (m, 'rehearsal', '{community}')
      returning status into v_status;
    got := got || ('staff stored ' || v_status);
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  execute 'reset role';
  if got[1] not like '42501 You are suspended through Season %, so you cannot register for Season 2 (Rule 7.2).' then
    raise exception 'R5 sign-up: %', got[1]; end if;
  if got[2] <> 'staff stored pending' then raise exception 'R5 staff: %', got[2]; end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R5 venue ice: sign-up refused by guard_registration_suspended''s own words, staff application stored pending', true);
end $r5$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
