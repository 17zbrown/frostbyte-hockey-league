-- v5.09 (2026-12-03): THE REST of the independent review of v4.97 to v5.03, its database part: decided cases, assignment,
-- internal notes on trade requests, two Rule 7.1 gaps, the R4 lift after a reply, and the last em dashes in refusals.
--
-- Commissioner, 2026-12-03: "Yes, send all". Held, and not touched here: the rest of db/s2-deadline and the dormant Rule
-- 7.8 abandonment work.
--
--   guard_case_fields (fix-first-v497 2; Rule 1.4): a decided case's status and statement change only by a commissioner,
--     apart from the reopen a reply from its filer causes (notify_action_message sets app.case_reopen for that one update).
--     A staffer could replace a ruled case's statement, or move it back to open, by a table update.
--   guard_case_fields (fix-first-v497 5): an assignment names league staff or a commissioner who is not expelled, and is
--     dated now; a table update skipped assign_case's check and could backdate it.
--   am_insert (v503-trade-appeals 6): an internal note on a club's trade request (route manager) only from a commissioner, as
--     am_read lets only a commissioner read one there; a staff filer could post one on their own request.
--   decide_suspension_request (v503-rule71-desk-notices 0; Rule 7.1): an official who had a part in the suspension an
--     extension request would extend does not decide the request, approving or denying (a denial went through).
--   assign_case (v503-rule71-desk-notices 9; Rule 7.1): a non-commissioner assignee who filed the case or is named in it is
--     refused, as an expelled one is.
--   action_requests.last_decision (rulings-v500 3; ruling R4): the last decision on a filing, stamped with decided_at and
--     kept through a reopen; lift_suspension's R4 test reads it, so a member's reply after the grant no longer takes the
--     Lift away. Existing decided rows are filled from their status.
--   decide_position_change (v503-rule71-desk-notices 10, live-state 4): its last refusal loses its em dash.
--
-- Applied as migration v509_cases_and_desk (2026-12-03), the text below from the alter table on; its self-checks passed.
-- Rehearsal: sql/2026-12-03-cases-and-desk-v509.rehearsal.sql.
-- REHEARSAL (2026-12-03, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: CF1 a staffer rewrites a decided statement went in, reopens it by hand went in, the filer's reply reopens it
-- true; AS1 a table update assigns a case to an expelled staffer went in; AM1 a staff filer posts an internal note on their
-- own trade request went in; DSR the manager whose case it came from denies the extension request went in; ASG a complaint
-- assigned to the official it names went in; R4 after the grant and a reply, the manager lifts refused 42501; DASH
-- decide_position_change has an em dash true; R1 record ran; R2 CF1 a staffer rewrites a decided statement refused 42501,
-- reopens it by hand refused 42501, the filer's reply reopens it true; AS1 a table update assigns a case to an expelled
-- staffer refused 42501; AM1 a staff filer posts an internal note on their own trade request refused 42501; DSR the manager
-- whose case it came from denies the extension request refused 42501; ASG a complaint assigned to the official it names
-- refused 42501; R4 after the grant and a reply, the manager lifts went in; DASH decide_position_change has an em dash
-- false; still working: a staffer takes a case, dated now true, decides it true, last decision denied, a commissioner
-- corrects the statement went in". Two earlier runs fixed the probes, not the record: complaints filed as the database need
-- a route (guard_case_insert sets it only for a signed-in filer), and the probe's own setup update ran with the staffer's
-- claims still set, so the new guard refused it as it should.

alter table public.action_requests add column if not exists last_decision text;
alter table public.action_requests drop constraint if exists action_requests_last_decision_check;
alter table public.action_requests add constraint action_requests_last_decision_check check (last_decision is null or last_decision in ('resolved', 'denied'));
comment on column public.action_requests.last_decision is
  'v5.09 (ruling R4; review of v5.03, rulings-v500 3): the last decision on a filing, stamped with decided_at by stamp_case_decided and kept through a reopen.';
update public.action_requests set last_decision = status where status in ('resolved', 'denied') and last_decision is null;

alter policy am_insert on public.action_messages with check (
  (author_id = (select auth.uid())) and public.can_see_request(request_id)
  /* v5.09 (review of v5.03, v503-trade-appeals 6): an internal note on a club's trade request only from a commissioner, as
     am_read lets only a commissioner read one there */
  and ((coalesce(internal, false) = false) or public.is_commissioner()
       or (public.is_staff() and not exists (select 1 from public.action_requests r where r.id = request_id and r.route = 'manager'))));

do $patch$
declare
  v_fn text[] := array['public.guard_case_fields()', 'public.notify_action_message()', 'public.decide_suspension_request(uuid, boolean, text)',
    'public.assign_case(uuid, uuid)', 'public.stamp_case_decided()', 'public.stamp_case_decided()', 'public.stamp_case_decided()',
    'public.lift_suspension(uuid)', 'public.decide_position_change(uuid, boolean, text)'];
  v_old text[] := array[
    $o$raise exception 'Only a case''s status and answer may be changed here; the rest is fixed once it is filed.' using errcode = '42501';
  end if;$o$,
    $o$      update public.action_requests set status = 'reviewing', updated_at = now() where id = new.request_id;$o$,
    $o$  if not public.is_commissioner() then
    if v_req.profile_id = v_uid then$o$,
    $o$  if p_assignee is not null and not exists (select 1 from public.profiles where id=p_assignee and role in ('staff','commissioner')) then
    raise exception 'Cases can only be assigned to staff or commissioners.';
  end if;$o$,
    $o$    new.decided_at := null;$o$,
    $o$    new.decided_at := now();$o$,
    $o$    new.decided_at := old.decided_at;$o$,
    $o$and a.status = 'resolved') then$o$,
    $o$'The member has no registration for the current season $o$ || chr(8212) || $o$ nothing to change.'$o$];
  v_new text[] := array[
    $n$raise exception 'Only a case''s status and answer may be changed here; the rest is fixed once it is filed.' using errcode = '42501';
  end if;
  /* v5.09 (review of v5.03, fix-first-v497 2; Rule 1.4): a decided case's decision and its statement change only by a
     commissioner (returned above). The one other change is the reopen a reply from the member who filed it causes
     (notify_action_message sets app.case_reopen for that update). A staffer could replace a ruled case's statement, or
     move it back to open, by a table update */
  if old.status in ('resolved', 'denied') and (new.status is distinct from old.status or new.response is distinct from old.response)
     and coalesce(current_setting('app.case_reopen', true), '') <> 'on' then
    raise exception 'This case is decided. Only a commissioner changes a decision or its statement (Rule 1.4); a reply from the member who filed it reopens it.' using errcode = '42501';
  end if;
  /* v5.09 (review of v5.03, fix-first-v497 5): an assignment names league staff or a commissioner who is not expelled and is
     dated now; a table update skipped assign_case's check and could backdate it */
  if new.assigned_to is distinct from old.assigned_to then
    if new.assigned_to is not null and not exists (select 1 from public.profiles p where p.id = new.assigned_to and p.role::text in ('staff', 'commissioner') and not p.banned) then
      raise exception 'A case is assigned only to league staff or a commissioner who is not expelled.' using errcode = '42501';
    end if;
    new.assigned_at := case when new.assigned_to is null then null else now() end;
  elsif new.assigned_at is distinct from old.assigned_at then
    new.assigned_at := old.assigned_at;
  end if;$n$,
    $n$      perform set_config('app.case_reopen', 'on', true);   -- v5.09: guard_case_fields lets this one reopen through (Rule 1.4)
      update public.action_requests set status = 'reviewing', updated_at = now() where id = new.request_id;
      perform set_config('app.case_reopen', '', true);$n$,
    $n$  if not public.is_commissioner() then
    /* v5.09 (review of v5.03, v503-rule71-desk-notices 0; Rule 7.1): nor on a request to extend a suspension they had a part
       in, approving or denying (a denial went through; an approval was refused only inside extend_suspension) */
    if v_req.extends_id is not null and public._official_involved_in_suspension(v_req.extends_id, v_uid) then
      raise exception 'SUSPENSION REQUEST: You had a part in the suspension this request would extend, so another committee manager or a commissioner decides it (Rule 7.1).' using errcode = '42501';
    end if;
    if v_req.profile_id = v_uid then$n$,
    $n$  /* v5.09 (review of v5.03, v503-rule71-desk-notices 9; Rule 7.1): an assignee who is not expelled, and, unless a
     commissioner, not the case's filer or the member it names (they could not act on it) */
  if p_assignee is not null and not exists (select 1 from public.profiles where id=p_assignee and role in ('staff','commissioner') and not banned) then
    raise exception 'Cases can only be assigned to league staff or a commissioner who is not expelled.';
  end if;
  if p_assignee is not null and p_assignee in (v_target, v_filer) and not public._is_commissioner_profile(p_assignee) then
    raise exception 'This case involves that official, so it goes to another official or a commissioner (Rule 7.1).' using errcode = '42501';
  end if;$n$,
    $n$    new.decided_at := null;
    new.last_decision := null;$n$,
    $n$    new.decided_at := now();
    new.last_decision := new.status;   /* v5.09 (ruling R4): the decision itself, kept through a reopen */$n$,
    $n$    new.decided_at := old.decided_at;
    new.last_decision := old.last_decision;$n$,
    $n$and (a.status = 'resolved' or a.last_decision = 'resolved')) then   /* v5.09 (rulings-v500 3): the grant, not the status a reply reopens */$n$,
    $n$'The member has no registration for the current season, so there is nothing to change.'$n$];
  i int; d text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_old, 1) <> array_length(v_new, 1) then
    raise exception 'v5.09: the patch arrays differ in length';
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    d := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(d) - length(replace(d, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v5.09: anchor % in % matched % times', i, v_fn[i], n; end if;
    d := replace(d, v_old[i], v_new[i]);
    if position(v_new[i] in d) = 0 then raise exception 'v5.09: patch % in % did not take', i, v_fn[i]; end if;
    execute d;
  end loop;
end $patch$;

-- self-checks: each must hold, or the migration fails and nothing is applied
do $check$
begin
  if position('app.case_reopen' in pg_get_functiondef('public.guard_case_fields()'::regprocedure)) = 0
     or position('app.case_reopen' in pg_get_functiondef('public.notify_action_message()'::regprocedure)) = 0 then
    raise exception 'v5.09 check: the decided-case guard or its reopen flag';
  end if;
  if position('last_decision' in pg_get_functiondef('public.lift_suspension(uuid)'::regprocedure)) = 0 then
    raise exception 'v5.09 check: lift_suspension';
  end if;
  if position(chr(8212) in pg_get_functiondef('public.decide_position_change(uuid, boolean, text)'::regprocedure)) > 0 then
    raise exception 'v5.09 check: decide_position_change still has an em dash';
  end if;
  if exists (select 1 from public.action_requests where status in ('resolved', 'denied') and last_decision is null) then
    raise exception 'v5.09 check: a decided filing has no last decision';
  end if;
  if not exists (select 1 from pg_policies where tablename = 'action_messages' and policyname = 'am_insert' and with_check ~ 'manager') then
    raise exception 'v5.09 check: am_insert';
  end if;
end $check$;
