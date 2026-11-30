-- v4.69 (2026-11-29): a commissioner may seat a member of league staff on a vacant committee manager seat directly,
-- without an application.
--
-- The ruling: commissioner, 2026-11-29: "Make [a staff member] the Community committee manager." Rule S2.8 filled a seat only
-- through an application (the staff vote, or a commissioner's "Decide now"), nobody had applied, and the site had no way to
-- appoint. Asked how to seat them, the commissioner chose "Appoint now + rule": seat that staff member today as appointed by
-- the commissioner, and add to Rule S2.8 that a commissioner may seat a staffer on a vacant seat directly. This amends the
-- 2026-11-23 ruling ("current staff APPLY for an unfilled seat and all other staff vote"; v4.59) by adding a second road
-- to a seat; the application and its vote stay exactly as they are.
--
-- What this record builds:
--  1. public._committee_seat_fill(key, profile, by, how, app): the ONE definition of a seat being filled, for every road
--     to a seat: the seat row, the audit row (committee_seat_filled, how = vote | commissioner | appointed), the Discord
--     role sync request, every other pending application for the seat lapsing with its applicant told, and the bells to
--     the new manager, the staff and the commissioners. Its callers hold the locks (the profile FOR SHARE, then the
--     committee FOR UPDATE, the order every committee door keeps) and have checked who may be seated. Internal: no
--     client grant.
--  2. public._committee_app_decide: the approval's tail now calls the helper. The vote and "Decide now" behave byte for
--     byte as before (same rows, same audit detail, same sentences, same order of effects but one: the application is
--     marked approved just before the seat row is written, inside the same transaction). The precheck below refuses to
--     replace it unless the live definition is exactly the v4.59 text this record was written against.
--  3. public.appoint_committee_manager(committee, profile): the commissioner's door. A commissioner only; an existing
--     committee whose seat is vacant; a member whose role is staff, not banned and not suspended from staff duties; and,
--     when that member already has a pending application for the seat, refused with the advice to decide it instead (so
--     their own application never lapses as "filled by" themselves). Then the helper, how = 'appointed'.
--  4. The committees table comment names the new door among its writers.
--
-- Not done on purpose: the appointment takes no reason (the commissioner asked for none; the audit row records who
-- appointed whom and when), and vacate_committee_seat is untouched (its own comment records the v4.59 rule as it stood).
-- Nothing posts to Discord: bells only; the role sync request gives the committee manager role through the bot as the
-- vote's seat already does.

do $pre$
declare v_h text;
begin
  select md5(pg_get_functiondef('public._committee_app_decide(uuid,boolean,uuid)'::regprocedure)) into v_h;
  if v_h is distinct from 'cde5d471c4d10b172c07b1ec80c155a4' then
    raise exception 'v4.69: _committee_app_decide is not the v4.59 text this record replaces (md5 %); read the live definition first', v_h;
  end if;
  if to_regprocedure('public._committee_seat_fill(text,uuid,uuid,text,uuid)') is not null
     or to_regprocedure('public.appoint_committee_manager(text,uuid)') is not null then
    raise exception 'v4.69: _committee_seat_fill or appoint_committee_manager already exists';
  end if;
end $pre$;

-- 1. the one definition of a filled seat
create or replace function public._committee_seat_fill(p_key text, p_profile uuid, p_by uuid, p_how text, p_app uuid)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
/* v4.69 (commissioner, 2026-11-29: "Make [a staff member] the Community committee manager"): every road to a committee
   manager seat ends here, so a seat is filled one way. p_how: 'vote' (the staff vote, p_by null), 'commissioner' (a
   commissioner's "Decide now" on an application) or 'appointed' (appoint_committee_manager, no application, p_app null).
   The caller holds the profile FOR SHARE and the committee FOR UPDATE and has checked who may be seated; this writes the
   seat only while it is vacant and raises otherwise. The sentences are v4.59's, unchanged for the vote and Decide now. */
declare
  v_c public.committees;
  v_name text;
  v_n int;
  r record;
begin
  if p_how is null or p_how not in ('vote', 'commissioner', 'appointed') then
    raise exception 'v4.69: unknown way to fill a committee seat: %', coalesce(p_how, 'null');
  end if;
  if (p_how = 'appointed') <> (p_app is null) then
    raise exception 'v4.69: an appointment carries no application, and a decided application always does';
  end if;
  if (p_how = 'vote') <> (p_by is null) then
    raise exception 'v4.69: the staff vote has no deciding member, and every other road names one';
  end if;
  select * into v_c from public.committees c where c.key = p_key;
  if v_c.key is null then raise exception 'COMMITTEE: That committee was not found.'; end if;
  select coalesce(nullif(p.gamertag, ''), p.display_name, case when p_app is null then 'A staff member' else 'The applicant' end)
    into v_name from public.profiles p where p.id = p_profile;
  if v_name is null then raise exception 'COMMITTEE: That member was not found.'; end if;

  update public.committees set manager_profile_id = p_profile, manager_since = now()
   where key = p_key and manager_profile_id is null;
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'The committee seat could not be filled. Refresh and try again.'; end if;
  perform public.log_admin_action('committee_seat_filled', 'committee', p_key,
    jsonb_build_object('profile', p_profile, 'application', p_app, 'by', p_by, 'how', p_how));
  perform public._rsq(p_profile, 'committees:seat');

  /* the seat is filled, so every other pending application for it closes */
  for r in update public.committee_applications a
              set status = 'lapsed', response = 'The seat was filled by ' || v_name || '.', decided_at = now(), updated_at = now()
            where a.committee_key = p_key and a.status = 'pending' and a.id is distinct from p_app
          returning a.id, a.profile_id loop
    perform public.log_admin_action('committee_app_lapsed', 'committee_application', r.id::text,
      jsonb_build_object('committee', p_key, 'profile', r.profile_id, 'why', 'seat filled'));
    perform public.create_notification(r.profile_id, 'app', 'Committee manager application closed',
      'The ' || v_c.name || ' committee seat was filled by ' || v_name || ', so your application for it is closed.',
      'application', 'id=' || r.id::text || '&type=committee');
  end loop;

  perform public.create_notification(p_profile, 'role', 'Committee manager seat',
    'You are now the manager of the ' || v_c.name || ' committee'
    || case p_how when 'vote' then ', by the staff vote.' when 'commissioner' then ', by a commissioner''s decision.'
                  else ', appointed by a commissioner.' end,
    'staffdesk', null);
  perform public.notify_staff_bell(array[p_profile], 'role', 'Committee manager seated',
    v_name || ' is now the manager of the ' || v_c.name || ' committee.', 'staffdesk', null);
  perform public.notify_commissioners(case when p_by is null then null else array[p_by] end, 'role', 'Committee manager seated',
    v_name || ' is now the manager of the ' || v_c.name || ' committee.', 'staffdesk', null);
end $function$;
revoke all on function public._committee_seat_fill(text, uuid, uuid, text, uuid) from public, anon, authenticated;

-- 2. the application's decision, its approval tail through the helper (everything above the tail is the v4.59 text)
create or replace function public._committee_app_decide(p_id uuid, p_approve boolean, p_by uuid)
returns text
language plpgsql
volatile
security definer
set search_path to ''
as $function$
/* v4.59: the ONE decision of a committee manager seat application, by the staff vote (_committee_app_resolve, p_by null)
   or by a commissioner alone (override_application_decision, p_by is that commissioner; ruled 2026-11-23: commissioners
   keep deciding an application alone while also voting). Every door locks the committee row before the application row,
   so a ballot, a decision and a role change never deadlock; the vote and the decision first take the applicant's profile
   row (FOR SHARE), so a role change or a ban that lands at the same moment either finishes first (and the applicant is
   not seated) or waits for the seat and then opens it (committee_seat_role_change). Returns the status it left.
   -- shortcut: two role changes committed in the same instant can deadlock through resolve_all_pending_applications
   (Postgres aborts one, loudly, and the commissioner repeats it); revisit if role changes are ever made in bulk.
   v4.69 (2026-11-29): an approval fills the seat through _committee_seat_fill, the one definition the commissioner's
   appointment (appoint_committee_manager) uses too. */
declare
  v_key text;
  v_pid uuid;
  v_c public.committees;
  v_app public.committee_applications;
  v_name text;
  v_why text;
  v_n int;
  v_link text := 'id=' || p_id::text || '&type=committee';
begin
  if p_approve is null then raise exception 'Choose approve or deny.'; end if;
  select a.committee_key, a.profile_id into v_key, v_pid from public.committee_applications a where a.id = p_id;
  if v_key is null then raise exception 'Application not found.'; end if;
  perform 1 from public.profiles p where p.id = v_pid for share;
  select * into v_c from public.committees c where c.key = v_key for update;
  select * into v_app from public.committee_applications a where a.id = p_id for update;
  if v_app.status <> 'pending' then
    raise exception 'This application is %, so it cannot be decided here.', v_app.status;
  end if;
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'The applicant') into v_name
    from public.profiles p where p.id = v_app.profile_id;

  if not p_approve then
    update public.committee_applications set status = 'denied', decided_by = p_by, decided_at = now(), updated_at = now()
     where id = p_id and status = 'pending';
    get diagnostics v_n = row_count;
    if v_n <> 1 then raise exception 'The committee application could not be decided. Refresh and try again.'; end if;
    perform public.log_admin_action('committee_app_denied', 'committee_application', p_id::text,
      jsonb_build_object('committee', v_key, 'profile', v_app.profile_id, 'by', p_by));
    perform public.create_notification(v_app.profile_id, 'app', 'Committee manager application decision',
      case when p_by is null then 'The staff vote did not seat you' else 'A commissioner decided not to seat you' end
      || ' as manager of the ' || v_c.name || ' committee this time. You may apply again while the seat is open.',
      'application', v_link);
    return 'denied';
  end if;

  /* approval seats only a staff member, and only on an open seat; anything else closes the application with the reason */
  if v_c.manager_profile_id is not null then
    v_why := 'the seat was already filled';
  elsif not exists (select 1 from public.profiles p where p.id = v_app.profile_id and p.role = 'staff') then
    v_why := 'the applicant is no longer on the league staff';
  elsif exists (select 1 from public.profiles p where p.id = v_app.profile_id and p.banned) then
    v_why := 'the applicant is banned';
  end if;
  if v_why is not null then
    update public.committee_applications
       set status = 'lapsed', response = 'Approved but not seated: ' || v_why || '.', decided_by = p_by,
           decided_at = now(), updated_at = now()
     where id = p_id and status = 'pending';
    get diagnostics v_n = row_count;
    if v_n <> 1 then raise exception 'The committee application could not be closed. Refresh and try again.'; end if;
    perform public.log_admin_action('committee_app_lapsed', 'committee_application', p_id::text,
      jsonb_build_object('committee', v_key, 'profile', v_app.profile_id, 'by', p_by, 'why', v_why));
    perform public.create_notification(v_app.profile_id, 'app', 'Committee manager application closed',
      'Your application to manage the ' || v_c.name || ' committee was approved but could not be applied: ' || v_why || '.',
      'application', v_link);
    perform public.notify_commissioners(null, 'flag', 'Committee seat not filled',
      v_name || '''s application to manage the ' || v_c.name || ' committee was approved but not applied: ' || v_why || '.',
      'application', v_link);
    return 'lapsed';
  end if;

  update public.committee_applications set status = 'approved', decided_by = p_by, decided_at = now(), updated_at = now()
   where id = p_id and status = 'pending';
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'The committee application could not be decided. Refresh and try again.'; end if;
  perform public._committee_seat_fill(v_key, v_app.profile_id, p_by,
    case when p_by is null then 'vote' else 'commissioner' end, p_id);
  return 'approved';
end $function$;

-- 3. the commissioner's door
create or replace function public.appoint_committee_manager(p_committee text, p_profile uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
/* v4.69 (commissioner, 2026-11-29: "Make [a staff member] the Community committee manager", then "Appoint now + rule"):
   a commissioner seats a member of league staff on a vacant seat directly, without an application (Rule S2.8). The
   same tests the vote's approval applies (staff role, not banned), plus not suspended from staff duties (apply's is_staff
   gate); the locks in the order every committee door keeps (profile FOR SHARE, committee FOR UPDATE). A member with a
   pending application for this seat is refused: decide that application instead, so it is approved, not lapsed. */
declare
  v_uid uuid := auth.uid();
  v_c public.committees;
  v_name text;
begin
  if v_uid is null then raise exception 'COMMITTEE: Sign in first.' using errcode = '42501'; end if;
  if not public.is_commissioner() then
    raise exception 'COMMITTEE: Only a commissioner may appoint a committee manager.' using errcode = '42501';
  end if;
  if p_profile is null then raise exception 'COMMITTEE: Choose the staff member to appoint.'; end if;
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'That member') into v_name
    from public.profiles p where p.id = p_profile for share;
  if v_name is null then raise exception 'COMMITTEE: That member was not found.'; end if;
  select * into v_c from public.committees c where c.key = p_committee for update;
  if v_c.key is null then raise exception 'COMMITTEE: That committee was not found.'; end if;
  if v_c.manager_profile_id = p_profile then
    raise exception 'COMMITTEE: % already manages the % committee.', v_name, v_c.name;
  end if;
  if v_c.manager_profile_id is not null then
    raise exception 'COMMITTEE: The % committee already has a manager. A manager is appointed only to an open seat.', v_c.name;
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_profile and p.role = 'staff') then
    raise exception 'COMMITTEE: Only a member of the league staff may manage a committee, and % is not on the staff.', v_name;
  end if;
  if public.is_banned(p_profile) then
    raise exception 'COMMITTEE: A banned member may not manage a committee.';
  end if;
  if public.is_staff_suspended(p_profile) then
    raise exception 'COMMITTEE: % is suspended from staff duties and may not be appointed while the suspension runs.', v_name;
  end if;
  if exists (select 1 from public.committee_applications a
              where a.committee_key = v_c.key and a.profile_id = p_profile and a.status = 'pending') then
    raise exception 'COMMITTEE: % has applied for this seat. Decide that application on the Staff Desk instead.', v_name;
  end if;
  perform public._committee_seat_fill(v_c.key, p_profile, v_uid, 'appointed', null);
  return jsonb_build_object('ok', true, 'committee', v_c.key, 'manager', p_profile, 'status', 'appointed');
end $function$;
revoke all on function public.appoint_committee_manager(text, uuid) from public, anon;
grant execute on function public.appoint_committee_manager(text, uuid) to authenticated;

-- 4. the table's writers
comment on table public.committees is
  'v4.59: the Season 2 staff committees (commissioner, 2026-11-23), one manager seat each. Written only through '
  'apply_committee_seat, the vote, override_application_decision, appoint_committee_manager (v4.69) and vacate_committee_seat.';

do $chk$
declare v_src text;
begin
  select pg_get_functiondef('public._committee_app_decide(uuid,boolean,uuid)'::regprocedure) into v_src;
  if position('perform public._committee_seat_fill(v_key, v_app.profile_id, p_by,' in v_src) = 0
     or position('update public.committees set manager_profile_id' in v_src) > 0 then
    raise exception 'v4.69 check: _committee_app_decide does not fill the seat through the helper alone';
  end if;
  if has_function_privilege('authenticated', 'public._committee_seat_fill(text,uuid,uuid,text,uuid)', 'execute')
     or has_function_privilege('anon', 'public._committee_seat_fill(text,uuid,uuid,text,uuid)', 'execute') then
    raise exception 'v4.69 check: _committee_seat_fill is callable by a client role';
  end if;
  if not has_function_privilege('authenticated', 'public.appoint_committee_manager(text,uuid)', 'execute')
     or has_function_privilege('anon', 'public.appoint_committee_manager(text,uuid)', 'execute') then
    raise exception 'v4.69 check: appoint_committee_manager grants are not authenticated-only';
  end if;
  if not has_function_privilege('authenticated', 'public.override_application_decision(text,uuid,boolean)', 'execute') then
    raise exception 'v4.69 check: override_application_decision lost its client grant';
  end if;
  if has_function_privilege('authenticated', 'public._committee_app_decide(uuid,boolean,uuid)', 'execute') then
    raise exception 'v4.69 check: _committee_app_decide became client-callable';
  end if;
end $chk$;

-- Rehearsal, 2026-11-29: one transaction on the live database (this record, then
-- sql/2026-11-29-committee-appoint-v469.rehearsal.sql), rolled back by a closing raise. The probe acted as members through
-- request.jwt.claims. T1: no sign-in and a staffer are refused (42501). T2: the commissioner appoints the named staff member to
-- Community: the reply, the seat and manager_since, committee_of and is_committee_manager, one audit row (how appointed,
-- by the commissioner, no application), one role sync request, the appointee's bell ("appointed by a commissioner"), a
-- bell to every other unbanned staffer and the two other commissioners, none to the appointee or the appointer. T3-T6: a
-- second appointment, a held seat, a member, a commissioner, an unknown committee and no member are each refused in
-- their own words. T7: Decide now seats an applicant exactly as v4.59 did (approved row, the other applicant lapsed and
-- told, audit how commissioner, "by a commissioner's decision"). T8: an appointment lapses another staffer's pending
-- application for the seat. T9: a member who applied for the seat is refused and their application left pending. T10:
-- the staff vote's road (no deciding member) reads "by the staff vote" and bells all three commissioners. T11: the helper
-- refuses a mismatched road. T12: no pg_net request was queued.
-- Result: REHEARSAL OK: T1 T2 T3-T6 T7 T8 T9 T10 T11 T12
-- Afterwards: neither function exists, _committee_app_decide still has the v4.59 md5, no seat is held, no application.
-- Rehearsed again 2026-11-30 after the member's name left the probe (the privacy rule: no member names in committed
-- files; the probe reads the name from profiles). A first re-run sent a shortened probe; the review caught that its
-- result could not have come from the committed probe, so it ran once more with this record and
-- sql/2026-11-29-committee-appoint-v469.rehearsal.sql exactly as written (top-level comment lines aside), in one
-- rolled-back transaction:
-- Result: REHEARSAL OK: T1 T2 T3-T6 T7 T8 T9 T10 T11 T12 | no discipline probe
