-- v4.75 (2026-12-01): the nine defects a read-only review of v4.74 confirmed (docs: the review's findings #1, #5, #6, #7,
-- #9, #11, #14, #20, #28). Commissioner, 2026-12-01, asked whether to send the fixes: "Yes, send fixes".
--
-- Database here (the job's #5, #6, #9 and #20 are in jobs/discord-sync.js):
--   #1  guard_discord_suspended_filing also fires BEFORE UPDATE (trigger zy_guard_discord_suspension) on owner_, staff_
--       and committee_applications (OF status, profile_id) and management_applications (OF status, nominee_id). A row that
--       returns to pending, or whose applicant or nominee changes, is a filing (guard_app_role_conflict's test). v4.74
--       fired on INSERT only, so a member could PATCH their own withdrawn or denied staff application back to pending
--       (RLS staff_app_update_own; authenticated holds UPDATE on status) and the staff vote could then seat them. The
--       name sorts after guard_*_decision, which may put an applicant's status back, so it judges the settled row. A
--       withdrawal, a decision and an edit of a row already pending pass. An upsert onto the member's own sign-up, or own
--       pending application, is still refused (the commissioner has not ruled on filings already on file), now in words
--       that fit an edit ("cannot change your sign-up") instead of "cannot sign up".
--   #28 the same guard refuses a banned member (Rule 7.2), on all five tables: a banned member could file a staff
--       application around the site while a suspended one could not.
--   #14 guard_registration_columns: only a commissioner (or a trusted door) may move a sign-up to another season or another
--       member, and it is refused out loud. A staffer passed its early return and could move an old pending sign-up into
--       Season 2 by UPDATE, past both sign-up guards (BEFORE INSERT). No function sets season_id or profile_id on a sign-up
--       (catalog scan, 2026-12-01: every match is a WHERE clause), and a member's change was already reverted.
--   #7  extend_suspension(..., p_codes) takes the headings of Rule 7.7: an extension that records one makes the suspension
--       one for conduct in a league space (venue 'discord', headings merged), and a community-only manager may then extend
--       an ice suspension. decide_suspension_request passes an extension request's headings, which request_suspension
--       already stored and the approval dropped. correct_suspension_venue: a commissioner corrects where a sanction's
--       conduct took place, with an admin_audit row carrying the undo; the member is not told by it (a catch-up notice is
--       the commissioner's call). The Staff Desk form now asks every time (src/s2/js/pages/desk.js). Held for the
--       commissioner: whether a Discord-conduct suspension may run beside one the member is already serving.
--   #11 notify_suspension (site notice and DM) and an extension's notice say, for a Discord-conduct suspension from
--       playing, that the member is timed out and may not sign up or apply (Rule 7.7). From now on only: nothing is sent to
--       a member already suspended.
-- Nothing here posts to Discord.
-- Applied as migration v475_discord_conduct_fixes (2026-12-01); its self-checks passed, and tools/sql/grant-audit.sql (with
-- correct_suspension_venue in check 4b, node tools/sql/client-rpcs.cjs --write) then returned zero rows.
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R0
-- before: M refiled by PATCH, S moved a sign-up into Season 2, B filed a staff application (all accepted, rolled back); R1
-- record ran; R2 refile refused (7.7), edit passed, sign-up edit "change your sign-up", move refused (1.1) and a
-- commissioner's passed, ban refused (7.2), nomination refused under app.app_decide; R3 Y's notice and DM name the timeout,
-- X's ice one does not; K's extension with spam made it discord and on the board and its notice names the timeout; S may
-- not correct; K's correction to ice took it off the board with the undo in admin_audit".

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
