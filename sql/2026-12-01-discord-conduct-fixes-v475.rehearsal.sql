-- Rehearsal for sql/2026-12-01-discord-conduct-fixes-v475.sql. The main session runs it on production as ONE execute_sql
-- call: one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol
-- step 2). Agents never run it. Probes that insert a suspension, an application or an extension write notices and queue
-- Discord posts and DMs through pg_net; pg_net is transactional, so all of it rolls back and nothing leaves. A probe that
-- must not keep its write ends in its own raise, caught in its sub-block (a savepoint); the final raise is uncaught.
--
-- The record's text from "-- 1) the filing guard" on is carried below byte for byte between the markers
-- (tools/discord-conduct-fixes-v475.test.mjs pins it).
--
-- M = the member whose running Discord-conduct suspension 1f5424fc-8dc1-425d-8aa2-268d596201b8 is; S = a staffer with a
-- pending sign-up in a completed season and none in Season 2; B = a banned member with no staff application; K = a
-- commissioner; X and Y = members with no running suspension and no roster spot this season (Y with a Discord account).
--   R0 before: with the venue set to ice for a moment, M gets a withdrawn staff application (as the office); then, as M,
--      a PATCH back to pending is ACCEPTED; as S, moving the old sign-up into Season 2 is ACCEPTED; as B, a staff
--      application is ACCEPTED (each probe rolled back to its savepoint).
--   R1 the record runs (anchors and self-checks raise on anything else).
--   R2 after: M's PATCH back to pending is refused 42501 (Rule 7.7), an edit that is not a filing passes, M's upsert onto
--      their own sign-up says "change your sign-up"; S's move is refused (Rule 1.1) and K's passes; B is refused (Rule
--      7.2); a denied nomination put back to pending with M as nominee is refused even under the office's own setting.
--   R3 after: Y's new Discord-conduct date suspension writes a notice (and a DM when linked) naming the timeout; K extends
--      X's ice date suspension with the spam heading: venue discord, headings merged, X on the board, the notice names the
--      timeout; K corrects it back to ice with an audit row holding the undo; S may not correct.
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R0
-- before: M refiled by PATCH, S moved a sign-up into Season 2, B filed a staff application (all accepted, rolled back); R1
-- record ran; R2 refile refused (7.7), edit passed, sign-up edit "change your sign-up", move refused (1.1) and a
-- commissioner's passed, ban refused (7.2), nomination refused under app.app_decide; R3 Y's notice and DM name the timeout,
-- X's ice one does not; K's extension with spam made it discord and on the board and its notice names the timeout; S may
-- not correct; K's correction to ice took it off the board with the undo in admin_audit".

begin;

do $r0$
declare
  m uuid := (select profile_id from public.suspensions where id = '1f5424fc-8dc1-425d-8aa2-268d596201b8');
  s uuid; s_reg uuid; b uuid; app uuid; got text[] := '{}'; e text; st text;
  s2 uuid := (select id from public.seasons where number = 2);
begin
  if to_regprocedure('public.correct_suspension_venue(uuid,text,text[],text)') is not null then raise exception 'R0: already applied'; end if;
  select r.profile_id, r.id into s, s_reg from public.season_registrations r join public.profiles p on p.id = r.profile_id
   join public.seasons se on se.id = r.season_id
   where p.role = 'staff' and not p.banned and r.status = 'pending' and se.status = 'complete'
     and not exists (select 1 from public.season_registrations r2 where r2.profile_id = r.profile_id and r2.season_id = s2)
   order by r.profile_id limit 1;
  select p.id into b from public.profiles p where p.banned and not exists (select 1 from public.staff_applications a where a.profile_id = p.id) order by p.id limit 1;
  if s is null or b is null then raise exception 'R0: S or B not found'; end if;
  update public.suspensions set venue = 'ice' where id = '1f5424fc-8dc1-425d-8aa2-268d596201b8';
  perform set_config('app.app_decide', 'on', true);
  insert into public.staff_applications (profile_id, pitch, departments, status) values (m, 'rehearsal', '{community}', 'withdrawn') returning id into app;
  perform set_config('app.app_decide', '', true);
  update public.suspensions set venue = 'discord' where id = '1f5424fc-8dc1-425d-8aa2-268d596201b8';
  perform set_config('rh.m', m::text, true); perform set_config('rh.s', s::text, true); perform set_config('rh.sreg', s_reg::text, true);
  perform set_config('rh.b', b::text, true); perform set_config('rh.app', app::text, true);
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  begin update public.staff_applications set status = 'pending' where id = app returning status into st; got := got || ('ACCEPTED ' || st); raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || sqlerrm; end if; end;
  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  begin update public.season_registrations set season_id = s2 where id = s_reg returning 'ACCEPTED' into st; got := got || coalesce(st, 'no row'); raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || sqlerrm; end if; end;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  begin insert into public.staff_applications (profile_id, pitch, departments) values (b, 'rehearsal', '{community}'); got := got || 'ACCEPTED'::text; raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || sqlerrm; end if; end;
  execute 'reset role';
  if got <> array['ACCEPTED pending', 'ACCEPTED', 'ACCEPTED'] then raise exception 'R0: the holes were not open as found: %', got; end if;
  perform set_config('rh.log', 'R0 before: M refiled by PATCH, S moved a sign-up into Season 2, B filed a staff application (all accepted, rolled back)', true);
end $r0$;

-- >>> record
-- 1) the filing guard: INSERT and a refile by UPDATE, a Discord-conduct suspension and a ban
create or replace function public.guard_discord_suspended_filing()
  returns trigger language plpgsql security definer set search_path to '' as $f$
/* v4.74 (commissioner, 2026-12-01: "... as well as not able to sign up or apply for any positions"; Rule 7.7): a member
   serving a Discord-conduct suspension files no sign-up and no owner, staff or committee manager application, and is not
   nominated to a club's front office. The applicant is profile_id, the nominee on a management application; to_jsonb
   reads either (and season_id) without naming a column the table lacks.
   v4.75 (review #1, #28): a refile by UPDATE is a filing too, and a ban is refused like the suspension (Rule 7.2). An
   upsert onto the member's own sign-up or own pending application is an edit: refused in words that fit it */
declare
  v jsonb := to_jsonb(new);
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_who uuid := coalesce(v->>'nominee_id', v->>'profile_id')::uuid;
  v_ban boolean;
  v_edit boolean := false;
  v_name text;
begin
  if tg_op = 'UPDATE' and not (v->>'status' = 'pending'
       and ((v_old->>'status') is distinct from 'pending'
            or coalesce(v->>'nominee_id', v->>'profile_id') is distinct from coalesce(v_old->>'nominee_id', v_old->>'profile_id'))) then
    return new;
  end if;
  v_ban := public.is_banned(v_who);
  if not v_ban and not public.is_discord_suspended(v_who) then return new; end if;
  if tg_table_name = 'management_applications' then
    select nullif(gamertag, '') into v_name from public.profiles where id = v_who;
    if v_ban then
      raise exception '% is banned from the league, so they cannot be named to a club''s front office (Rule 7.2).',
        coalesce(v_name, 'That member') using errcode = '42501';
    end if;
    raise exception '% is suspended for conduct in the league Discord, so they cannot be named to a club''s front office while the suspension runs (Rule 7.7).',
      coalesce(v_name, 'That member') using errcode = '42501';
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
  if tg_table_name = 'season_registrations' then
    if v_ban then raise exception 'A member banned from the league cannot register (Rule 7.2).' using errcode = '42501'; end if;
    raise exception 'You are suspended for conduct in the league Discord, so you cannot % while the suspension runs (Rule 7.7).',
      case when v_edit then 'change your sign-up' else 'sign up' end using errcode = '42501';
  end if;
  if v_ban then raise exception 'A member banned from the league cannot apply for any position (Rule 7.2).' using errcode = '42501'; end if;
  raise exception 'You are suspended for conduct in the league Discord, so you cannot % while the suspension runs (Rule 7.7).',
    case when v_edit then 'change your application' else 'apply for any position' end using errcode = '42501';
end $f$;
revoke all on function public.guard_discord_suspended_filing() from public, anon, authenticated;

drop trigger if exists zy_guard_discord_suspension on public.owner_applications;
create trigger zy_guard_discord_suspension before update of status, profile_id on public.owner_applications
  for each row execute function public.guard_discord_suspended_filing();
drop trigger if exists zy_guard_discord_suspension on public.staff_applications;
create trigger zy_guard_discord_suspension before update of status, profile_id on public.staff_applications
  for each row execute function public.guard_discord_suspended_filing();
drop trigger if exists zy_guard_discord_suspension on public.committee_applications;
create trigger zy_guard_discord_suspension before update of status, profile_id on public.committee_applications
  for each row execute function public.guard_discord_suspended_filing();
drop trigger if exists zy_guard_discord_suspension on public.management_applications;
create trigger zy_guard_discord_suspension before update of status, nominee_id on public.management_applications
  for each row execute function public.guard_discord_suspended_filing();

-- 2) extend_suspension takes headings (DROP + CREATE: a new defaulted argument; grants re-applied below)
drop function public.extend_suspension(uuid, integer, integer, text);
create function public.extend_suspension(p_id uuid, p_games integer default null, p_days integer default null,
                                         p_reason text default null, p_codes text[] default null)
 returns void language plpgsql security definer set search_path to 'public' as $function$
/* v4.75 (review #7): an extension may record the headings of Rule 7.7. Misconduct in a league space by a member already
   serving a suspension is ruled on by extending it (Rule 7.2), and before this an extension took no headings, so that
   member was never timed out or barred. Headings make the suspension one for conduct in a league space (venue 'discord',
   headings merged), and the extension's notice says what that brings (Rule 7.7). Everything else is v463's. */
declare s public.suspensions; v_commish boolean; v_off boolean; v_com boolean; v_role text; v_gt text; v_new timestamptz; v_what text;
        v_codes text[] := nullif(p_codes, '{}'); v_bad text; v_line text; v_discord boolean;
begin
  v_commish := public.is_commissioner(); v_off := public.has_department('officiating'); v_com := public.has_department('community');
  if not (v_commish or v_off or v_com) then
    raise exception 'Only the league staff can extend a suspension.';
  end if;
  /* v463 (commissioner, 2026-11-23): only a committee manager or a commissioner suspends, so only they extend */
  if not v_commish and not public.is_any_committee_manager(auth.uid()) then
    raise exception 'Only a committee manager or a commissioner can extend a suspension. File a suspension request against the member instead: a request against a member who is serving a suspension asks to extend it.';
  end if;
  if v_codes is not null then
    select string_agg(c, ', ') into v_bad from unnest(v_codes) c where c not in (select code from public.conduct_reasons());
    if v_bad is not null then raise exception 'Not a conduct heading: %', v_bad; end if;
  end if;
  select * into s from public.suspensions where id = p_id for update;
  if s.id is null then raise exception 'That suspension no longer exists.'; end if;
  if s.status <> 'active' or not public.suspension_running_at(s, now()) then
    raise exception 'That suspension is not running any more. Issue a new one instead.';
  end if;
  select role::text, coalesce(gamertag, display_name, 'A player') into v_role, v_gt from public.profiles where id = s.profile_id;
  if not v_commish then
    if s.profile_id = auth.uid() then raise exception 'You can''t rule on yourself.'; end if;
    if v_role in ('staff','commissioner') then
      raise exception 'Only a commissioner can discipline a member of league staff or a commissioner, and a longer sanction or a ban goes to the vote of Rule 7.2 (Rule 7.1).';
    end if;
    if v_com and not v_off and coalesce(s.venue,'ice') <> 'discord' and v_codes is null then
      raise exception 'This suspension is for conduct on the ice, so a committee manager or a commissioner extends it.';
    end if;
  end if;
  if coalesce(btrim(p_reason),'') = '' then raise exception 'Say why it is being extended.'; end if;
  v_line := case when v_codes is not null then public.conduct_reason_text(v_codes, p_reason) else btrim(p_reason) end;
  if s.mode = 'games' then
    if coalesce(p_games,0) < 1 then raise exception 'Enter how many games to add.'; end if;
    if not v_commish and (p_games % 3 <> 0 or s.games_total + p_games > 18) then
      raise exception 'A committee manager extends in steps of three games, to a total of 18 at most. Anything longer is applied for: file a suspension request to extend it, and it goes to a vote of league staff and the commissioners (Rule 7.2).';
    end if;
    update public.suspensions set games_total = games_total + p_games,
           reason = reason||E'\nExtended by '||p_games||' games: '||v_line where id = p_id;
    v_what := p_games||' more game'||case when p_games=1 then '' else 's' end;
  elsif s.mode = 'date' then
    if coalesce(p_days,0) < 1 then raise exception 'Enter how many days to add.'; end if;
    v_new := ((((s.ends_at at time zone 'America/New_York')::date + p_days) + time '23:59:59') at time zone 'America/New_York');
    if not v_commish and v_new > public.manager_date_ceiling(s.created_at) then   -- v463: 14 days from the day it was issued, not from today (main session, 2026-11-24), so repeated extensions cannot roll past it
      raise exception 'A committee manager can extend a dated suspension to at most 14 days from the day it was issued. Anything longer is applied for: file a suspension request to extend it, and it goes to a vote of league staff and the commissioners (Rule 7.2).';
    end if;
    update public.suspensions set ends_at = v_new,
           reason = reason||E'\nExtended by '||p_days||' days: '||v_line where id = p_id;
    v_what := p_days||' more day'||case when p_days=1 then '' else 's' end||', through '||
              to_char(v_new at time zone 'America/New_York','Mon DD')||' at 11:59 PM ET';
  else
    raise exception 'A member suspended for the rest of a season has no suspension left to extend. Further misconduct is ruled on under paragraph 1 of Rule 7.2, by the vote of league staff and the commissioners for anything past 14 days or 18 games.';
  end if;
  if v_codes is not null then
    update public.suspensions set venue = 'discord',
           reason_codes = (select array_agg(distinct c order by c) from unnest(coalesce(reason_codes, '{}') || v_codes) c)
     where id = p_id;
  end if;
  v_discord := (v_codes is not null or s.venue = 'discord') and s.scope in ('play', 'both');
  perform public.create_notification(s.profile_id, 'flag', 'Your suspension has been extended',
    'It now runs '||v_what||'. Reason: '||v_line||'.'||
    case when v_discord then ' While it runs you are also in a timeout in the league Discord, renewed until it is served or lifted, and you may not sign up for a season or apply for any position (Rule 7.7).' else '' end||
    ' You may appeal within 48 hours (Rule 7.6).', 'rulebook', null);
  perform public.notify_staff_ch('casework', '**Suspension extended**: '||v_gt||', '||v_what||'. Reason: '||v_line||'.', false);
  perform public.log_admin_action('suspension_extended','suspension',p_id::text,
    jsonb_build_object('profile',s.profile_id,'games',p_games,'days',p_days,'reason',p_reason,'codes',v_codes));
end $function$;
revoke all on function public.extend_suspension(uuid, integer, integer, text, text[]) from public, anon;
grant execute on function public.extend_suspension(uuid, integer, integer, text, text[]) to authenticated, service_role;

-- 3) a commissioner corrects where a sanction's conduct took place
create or replace function public.correct_suspension_venue(p_id uuid, p_venue text, p_codes text[] default null, p_reason text default null)
  returns jsonb language plpgsql security definer set search_path to '' as $f$
/* v4.75 (review #7): the record of where the conduct took place could be set only at issue, by an optional heading, and
   only a migration could correct it (1f5424fc in v4.74). A commissioner corrects it here: 'discord' with at least one
   heading of Rule 7.7, or 'ice' with none. admin_audit keeps the old values and the call that puts them back. The member
   is not told by this door (a catch-up notice is the commissioner's call); a running suspension made 'discord' times the
   member out on discord-sync's next tick and bars their filings, and one made 'ice' ends both */
declare s public.suspensions; v_codes text[]; v_bad text; n int;
begin
  if not public.is_commissioner() then
    raise exception 'Only a commissioner corrects where a sanction''s conduct took place (Rule 7.7).' using errcode = '42501';
  end if;
  if p_venue is null or p_venue not in ('discord', 'ice') then
    raise exception 'Choose where the conduct took place: the league Discord or another league space, or the ice.';
  end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Say why the record is being corrected.'; end if;
  select * into s from public.suspensions where id = p_id for update;
  if s.id is null then raise exception 'That sanction no longer exists.'; end if;
  if s.grounds = 'departure' then
    raise exception 'A suspension for leaving the league Discord (Rule 1.1) is not a ruling on conduct, so it has no place to correct.';
  end if;
  if p_venue = 'discord' then
    select array_agg(distinct c order by c) into v_codes from unnest(coalesce(p_codes, '{}')) c;
    if coalesce(array_length(v_codes, 1), 0) = 0 then raise exception 'Pick at least one heading of Rule 7.7.'; end if;
    select string_agg(c, ', ') into v_bad from unnest(v_codes) c where c not in (select code from public.conduct_reasons());
    if v_bad is not null then raise exception 'Not a conduct heading: %', v_bad; end if;
  end if;
  if s.venue is not distinct from p_venue and s.reason_codes is not distinct from v_codes then
    raise exception 'The record already says that.';
  end if;
  update public.suspensions set venue = p_venue, reason_codes = v_codes where id = p_id;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'The correction did not land (% rows).', n; end if;
  perform public.log_admin_action('suspension_venue_corrected', 'suspension', p_id::text, jsonb_build_object(
    'profile', s.profile_id, 'from', s.venue, 'to', p_venue, 'codes_from', s.reason_codes, 'codes_to', v_codes,
    'reason', btrim(p_reason), 'version', '4.75',
    'undo', jsonb_build_object('rpc', 'correct_suspension_venue', 'p_id', p_id, 'p_venue', coalesce(s.venue, 'ice'), 'p_codes', s.reason_codes)));
  return jsonb_build_object('id', p_id, 'venue', p_venue, 'codes', to_jsonb(v_codes));
end $f$;
revoke all on function public.correct_suspension_venue(uuid, text, text[], text) from public, anon;
grant execute on function public.correct_suspension_venue(uuid, text, text[], text) to authenticated;

-- 4) anchored patches, each matching exactly once
do $patch$
declare
  v_fn text[] := array['public.decide_suspension_request(uuid,boolean,text)', 'public.notify_suspension()', 'public.guard_registration_columns()'];
  v_old text[] := array[
    $o$      perform public.extend_suspension(v_req.extends_id, v_req.games, v_req.days, v_req.reason);$o$,
    $o$  v_body := 'You are suspended '||v_len||'. Reason: '$o$,
    $o$  if public.trusted_writer() or public.is_commissioner() or public.is_staff() then return new; end if;$o$];
  v_new text[] := array[
    $n$      /* v4.75 (review #7): the request's headings ride with the approval, as they do for a new suspension */
      perform public.extend_suspension(v_req.extends_id, v_req.games, v_req.days, v_req.reason, v_req.reason_codes);$n$,
    $n$  /* v4.75 (review #11): a Discord-conduct suspension from playing also times the member out and bars sign-ups and
     applications (Rule 7.7), and the notice and the DM say so */
  if new.venue = 'discord' and new.scope in ('play', 'both') then
    v_takes := v_takes||' While it runs you are also in a timeout in the league Discord, renewed until it is served or lifted, and you may not sign up for a season or apply for any position (Rule 7.7).';
  end if;
  v_body := 'You are suspended '||v_len||'. Reason: '$n$,
    $n$  /* v4.75 (review #14): only a commissioner or a trusted door moves a sign-up to another season or another member,
     said out loud; a staffer passed the early return below and could move an old sign-up into a new season by UPDATE,
     past both sign-up guards (BEFORE INSERT) */
  if tg_op = 'UPDATE' and (new.season_id is distinct from old.season_id or new.profile_id is distinct from old.profile_id)
     and not (public.trusted_writer() or public.is_commissioner()) then
    raise exception 'Only a commissioner may move a sign-up to another season or another member (Rule 1.1).' using errcode = '42501';
  end if;
  if public.trusted_writer() or public.is_commissioner() or public.is_staff() then return new; end if;$n$];
  v_def text; v_out text; i int; n int;
begin
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v4.75: the % anchor matched % times', v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v4.75: % changed by more than its patch', v_fn[i]; end if;
  end loop;
end
$patch$;

do $check$
declare f text; t text;
begin
  foreach t in array array['owner_applications', 'staff_applications', 'committee_applications', 'management_applications'] loop
    if not exists (select 1 from pg_trigger g where g.tgrelid = ('public.' || t)::regclass and g.tgname = 'zy_guard_discord_suspension'
                     and not g.tgisinternal and g.tgenabled = 'O' and (g.tgtype & 2) = 2 and (g.tgtype & 16) = 16) then
      raise exception 'v4.75 check: % has no BEFORE UPDATE guard', t;
    end if;
    if not exists (select 1 from pg_trigger g where g.tgrelid = ('public.' || t)::regclass and g.tgname = 'a_guard_discord_suspension') then
      raise exception 'v4.75 check: % lost its BEFORE INSERT guard', t;
    end if;
  end loop;
  if position('public.is_banned(v_who)' in pg_get_functiondef('public.guard_discord_suspended_filing()'::regprocedure)) = 0 then
    raise exception 'v4.75 check: the filing guard does not read the ban';
  end if;
  if to_regprocedure('public.extend_suspension(uuid,integer,integer,text)') is not null then
    raise exception 'v4.75 check: the four-argument extend_suspension is still there';
  end if;
  foreach f in array array['public.extend_suspension(uuid,integer,integer,text,text[])', 'public.correct_suspension_venue(uuid,text,text[],text)'] loop
    if has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute') then
      raise exception 'v4.75 check: the grants on % are wrong', f;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.guard_discord_suspended_filing()', 'execute')
     or has_function_privilege('authenticated', 'public.guard_discord_suspended_filing()', 'execute') then
    raise exception 'v4.75 check: the API roles can run the filing guard';
  end if;
  if position('v_req.reason, v_req.reason_codes)' in pg_get_functiondef('public.decide_suspension_request(uuid,boolean,text)'::regprocedure)) = 0
     or position('timeout in the league Discord' in pg_get_functiondef('public.notify_suspension()'::regprocedure)) = 0
     or position('Only a commissioner may move a sign-up' in pg_get_functiondef('public.guard_registration_columns()'::regprocedure)) = 0 then
    raise exception 'v4.75 check: a patch is missing';
  end if;
end
$check$;
-- <<< record

do $r2$
declare
  m uuid := current_setting('rh.m')::uuid; s uuid := current_setting('rh.s')::uuid; b uuid := current_setting('rh.b')::uuid;
  app uuid := current_setting('rh.app')::uuid; s_reg uuid := current_setting('rh.sreg')::uuid;
  k uuid := (select id from public.profiles where role = 'commissioner' order by id limit 1);
  s2 uuid := (select id from public.seasons where number = 2);
  m_season uuid := (select season_id from public.season_registrations where profile_id = current_setting('rh.m')::uuid order by created_at desc limit 1);
  got text[] := '{}'; e text; st text;
begin
  if m_season is null then raise exception 'R2: M has no sign-up row'; end if;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  begin update public.staff_applications set status = 'pending' where id = app; got := got || 'ACCEPTED'::text;
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  begin update public.staff_applications set pitch = 'rehearsal edit' where id = app returning 'edit ok' into st; got := got || coalesce(st, 'no row');
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  begin insert into public.season_registrations (season_id, profile_id, position) values (m_season, m, 'C')
    on conflict (season_id, profile_id) do update set position = excluded.position; got := got || 'ACCEPTED'::text;
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  begin update public.season_registrations set season_id = s2 where id = s_reg; got := got || 'ACCEPTED'::text;
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  begin insert into public.staff_applications (profile_id, pitch, departments) values (b, 'rehearsal', '{community}'); got := got || 'ACCEPTED'::text;
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  execute 'reset role';   -- K's move as the table owner with K's claims: the guard's test, not an RLS policy
  perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
  begin update public.season_registrations set season_id = s2 where id = s_reg returning 'K moved it' into st; got := got || coalesce(st, 'no row'); raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || sqlerrm; end if; end;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('app.app_decide', 'on', true);
  begin update public.management_applications set status = 'pending', nominee_id = m where id = 'bd43bc89-4809-44e8-b58d-5859ffe89cad'; got := got || 'ACCEPTED'::text;
  exception when others then get stacked diagnostics e = message_text, st = returned_sqlstate; got := got || (st || ' ' || e); end;
  perform set_config('app.app_decide', '', true);
  if got[1] <> '42501 You are suspended for conduct in the league Discord, so you cannot apply for any position while the suspension runs (Rule 7.7).' then raise exception 'R2 refile: %', got[1]; end if;
  if got[2] <> 'edit ok' then raise exception 'R2 edit: %', got[2]; end if;
  if got[3] <> '42501 You are suspended for conduct in the league Discord, so you cannot change your sign-up while the suspension runs (Rule 7.7).' then raise exception 'R2 sign-up edit: %', got[3]; end if;
  if got[4] <> '42501 Only a commissioner may move a sign-up to another season or another member (Rule 1.1).' then raise exception 'R2 move: %', got[4]; end if;
  if got[5] <> '42501 A member banned from the league cannot apply for any position (Rule 7.2).' then raise exception 'R2 ban: %', got[5]; end if;
  if got[6] <> 'K moved it' then raise exception 'R2 commissioner move: %', got[6]; end if;
  if got[7] not like '42501 % is suspended for conduct in the league Discord, so they cannot be named to a club''s front office while the suspension runs (Rule 7.7).' then raise exception 'R2 nomination: %', got[7]; end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 refile refused (7.7), edit passed, sign-up edit "change your sign-up", move refused (1.1) and a commissioner''s passed, ban refused (7.2), nomination refused under app.app_decide', true);
end $r2$;

do $r3$
declare
  k uuid := (select id from public.profiles where role = 'commissioner' order by id limit 1);
  s uuid := current_setting('rh.s')::uuid;
  x uuid; y uuid; sx uuid; sy uuid; n int; v_body text; v_dm text; r public.suspensions; got text; e text;
begin
  select p.id into x from public.profiles p where p.role = 'member' and not p.banned
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id and q.status = 'active')
     and not exists (select 1 from public.roster_spots rs where rs.profile_id = p.id and rs.season_id = public.current_season_id())
   order by p.id limit 1;
  select p.id into y from public.profiles p where p.role = 'member' and not p.banned and coalesce(p.discord_id, '') <> '' and p.id <> x
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id and q.status = 'active')
     and not exists (select 1 from public.roster_spots rs where rs.profile_id = p.id and rs.season_id = public.current_season_id())
   order by p.id limit 1;
  insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue, reason_codes)
    values (y, 'Slurs: rehearsal', 'date', now() + interval '3 days', 'play', 'discord', '{slurs}') returning id into sy;
  select body into v_body from public.notifications where profile_id = y and title = 'You have been suspended' order by created_at desc limit 1;
  select content into v_dm from public.discord_dms where profile_id = y and kind = 'suspension' order by created_at desc limit 1;
  if v_body is null or position('timeout in the league Discord' in v_body) = 0 or v_dm is null or position('timeout in the league Discord' in v_dm) = 0 then
    raise exception 'R3 notice: %', coalesce(v_body, 'no notice') || ' / ' || coalesce(v_dm, 'no DM');
  end if;
  insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue)
    values (x, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice') returning id into sx;
  if position('timeout' in coalesce((select body from public.notifications where profile_id = x and title = 'You have been suspended' order by created_at desc limit 1), '')) > 0 then
    raise exception 'R3: an ice suspension''s notice names the timeout';
  end if;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
  perform public.extend_suspension(sx, null, 2, 'rehearsal', array['spam']);
  execute 'reset role';
  select * into r from public.suspensions where id = sx;
  if r.venue <> 'discord' or r.reason_codes <> array['spam'] or not exists (select 1 from public.discord_timeout_board() t where t.profile_id = x) then
    raise exception 'R3 extend: venue %, codes %', r.venue, r.reason_codes;
  end if;
  if position('timeout in the league Discord' in coalesce((select body from public.notifications where profile_id = x and title = 'Your suspension has been extended' order by created_at desc limit 1), '')) = 0 then
    raise exception 'R3: the extension notice does not name the timeout';
  end if;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  begin perform public.correct_suspension_venue(sx, 'ice', null, 'rehearsal'); got := 'ACCEPTED';
  exception when others then get stacked diagnostics e = message_text; got := e; end;
  perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
  perform public.correct_suspension_venue(sx, 'ice', null, 'rehearsal');
  execute 'reset role';
  if got <> 'Only a commissioner corrects where a sanction''s conduct took place (Rule 7.7).' then raise exception 'R3 staff correction: %', got; end if;
  select * into r from public.suspensions where id = sx;
  if r.venue <> 'ice' or r.reason_codes is not null or exists (select 1 from public.discord_timeout_board() t where t.profile_id = x)
     or not exists (select 1 from public.admin_audit a where a.action = 'suspension_venue_corrected' and a.target_id = sx::text
                     and a.detail->'undo'->>'p_venue' = 'discord' and a.detail->'undo'->'p_codes' = '["spam"]'::jsonb) then
    raise exception 'R3 correction: venue %, codes %', r.venue, r.reason_codes;
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R3 Y''s notice and DM name the timeout, X''s ice one does not; K''s extension with spam made it discord and on the board and its notice names the timeout; S may not correct; K''s correction to ice took it off the board with the undo in admin_audit', true);
end $r3$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
