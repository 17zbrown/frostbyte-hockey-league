-- v4.69 rehearsal probe (run by the main session in ONE execute_sql call: sql/2026-11-29-committee-appoint-v469.sql, then
-- this block). It ends in an UNCAUGHT raise, so the migration and every probe write roll back together. Expected refusals
-- are caught in their own inner blocks (savepoints); any other failure raises and aborts the rehearsal loudly.
-- The probe acts as members through request.jwt.claims (auth.uid() reads it), local to the transaction.
do $probe$
declare
  v_com uuid := 'fa5f47dc-5380-4965-9258-82ed954b6fa7';   -- the commissioner who asked
  v_named uuid := 'b062b259-89e2-465f-be83-120da7db886e';   -- the staff member the commissioner named
  v_s1 uuid; v_s2 uuid; v_mem uuid; v_s1n text;
  v_r jsonb; v_n int; v_q0 bigint; v_q1 bigint; v_a1 uuid; v_a2 uuid; v_a3 uuid; v_a4 uuid; v_a5 uuid;
  v_staff int; v_log text := ''; v_namedn text;
begin
  select count(*) into v_q0 from net.http_request_queue;
  select coalesce(nullif(p.gamertag, ''), p.display_name) into v_namedn from public.profiles p where p.id = v_named;
  select count(*) into v_staff from public.profiles where role = 'staff' and not banned;
  select p.id, coalesce(nullif(p.gamertag, ''), p.display_name) into v_s1, v_s1n from public.profiles p
   where p.role = 'staff' and not p.banned and not public.is_staff_suspended(p.id) and p.id <> v_named order by p.created_at limit 1;
  select p.id into v_s2 from public.profiles p
   where p.role = 'staff' and not p.banned and not public.is_staff_suspended(p.id) and p.id not in (v_named, v_s1) order by p.created_at limit 1;
  select p.id into v_mem from public.profiles p where p.role = 'member' and not p.banned order by p.created_at limit 1;
  if v_s1 is null or v_s2 is null or v_mem is null then raise exception 'probe setup: need two other staff and a member'; end if;
  if exists (select 1 from public.committees where manager_profile_id is not null) or exists (select 1 from public.committee_applications) then
    raise exception 'probe setup: expected six empty seats and no applications';
  end if;

  -- T1: nobody signed in, and a staffer, may not appoint
  perform set_config('request.jwt.claims', '', true);
  begin perform public.appoint_committee_manager('community', v_named); raise exception 'T1 FAIL: appointed with no sign-in';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub', v_s1, 'role', 'authenticated')::text, true);
  begin perform public.appoint_committee_manager('community', v_named); raise exception 'T1 FAIL: a staffer appointed';
  exception when insufficient_privilege then if sqlerrm not like '%Only a commissioner may appoint%' then raise; end if; end;
  v_log := v_log || 'T1 ';

  -- T2: the commissioner appoints the named staff member to Community
  perform set_config('request.jwt.claims', json_build_object('sub', v_com, 'role', 'authenticated')::text, true);
  v_r := public.appoint_committee_manager('community', v_named);
  if v_r is distinct from jsonb_build_object('ok', true, 'committee', 'community', 'manager', v_named, 'status', 'appointed') then raise exception 'T2 FAIL reply %', v_r; end if;
  if (select manager_profile_id from public.committees where key = 'community') is distinct from v_named
     or (select manager_since from public.committees where key = 'community') is null then raise exception 'T2 FAIL seat'; end if;
  if public.committee_of(v_named) <> array['community'] or not public.is_committee_manager(v_named, 'community') then raise exception 'T2 FAIL power tests'; end if;
  select count(*) into v_n from public.admin_audit a where a.action = 'committee_seat_filled' and a.target_id = 'community'
    and a.detail = jsonb_build_object('profile', v_named, 'application', null, 'by', v_com, 'how', 'appointed') and a.actor = v_com;
  if v_n <> 1 then raise exception 'T2 FAIL audit (%)', v_n; end if;
  if (select count(*) from public.role_sync_queue q where q.profile_id = v_named and q.reason = 'committees:seat' and q.created_at >= now()) <> 1 then raise exception 'T2 FAIL role sync'; end if;
  if (select count(*) from public.notifications n where n.profile_id = v_named and n.created_at >= now() and n.title = 'Committee manager seat'
        and n.body = 'You are now the manager of the Community committee, appointed by a commissioner.') <> 1 then raise exception 'T2 FAIL appointee bell'; end if;
  if (select count(*) from public.notifications n where n.created_at >= now() and n.title = 'Committee manager seated'
        and n.body = v_namedn || ' is now the manager of the Community committee.' and n.profile_id in (select id from public.profiles where role = 'staff')) <> v_staff - 1
    then raise exception 'T2 FAIL staff bells'; end if;
  if exists (select 1 from public.notifications n where n.created_at >= now() and n.title = 'Committee manager seated' and n.profile_id in (v_named, v_com)) then raise exception 'T2 FAIL bell to appointee or appointer'; end if;
  if (select count(*) from public.notifications n where n.created_at >= now() and n.title = 'Committee manager seated'
        and n.profile_id in (select id from public.profiles where role = 'commissioner')) <> 2 then raise exception 'T2 FAIL commissioner bells'; end if;
  v_log := v_log || 'T2 ';

  -- T3 to T6: the refusals
  begin perform public.appoint_committee_manager('community', v_named); raise exception 'T3 FAIL';
  exception when raise_exception then if sqlerrm not like '%' || v_namedn || ' already manages the Community committee.%' then raise; end if; end;
  begin perform public.appoint_committee_manager('community', v_s1); raise exception 'T4 FAIL';
  exception when raise_exception then if sqlerrm not like '%The Community committee already has a manager. A manager is appointed only to an open seat.%' then raise; end if; end;
  begin perform public.appoint_committee_manager('statistics', v_mem); raise exception 'T5 FAIL';
  exception when raise_exception then if sqlerrm not like '%is not on the staff.%' then raise; end if; end;
  begin perform public.appoint_committee_manager('statistics', v_com); raise exception 'T6 FAIL';
  exception when raise_exception then if sqlerrm not like '%is not on the staff.%' then raise; end if; end;
  begin perform public.appoint_committee_manager('nope', v_s1); raise exception 'T6b FAIL';
  exception when raise_exception then if sqlerrm not like '%That committee was not found.%' then raise; end if; end;
  begin perform public.appoint_committee_manager('statistics', null); raise exception 'T6c FAIL';
  exception when raise_exception then if sqlerrm not like '%Choose the staff member to appoint.%' then raise; end if; end;
  v_log := v_log || 'T3-T6 ';

  -- T7: Decide now still seats an applicant exactly as before, and lapses the other applicant
  perform set_config('request.jwt.claims', json_build_object('sub', v_s1, 'role', 'authenticated')::text, true);
  v_a1 := (public.apply_committee_seat('statistics', 'probe pitch one')->>'id')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', v_s2, 'role', 'authenticated')::text, true);
  v_a2 := (public.apply_committee_seat('statistics', 'probe pitch two')->>'id')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', v_com, 'role', 'authenticated')::text, true);
  perform public.override_application_decision('committee', v_a1, true);
  if (select manager_profile_id from public.committees where key = 'statistics') is distinct from v_s1 then raise exception 'T7 FAIL seat'; end if;
  if (select status || '|' || decided_by::text from public.committee_applications where id = v_a1) <> 'approved|' || v_com::text then raise exception 'T7 FAIL approved row'; end if;
  if (select status || '|' || response from public.committee_applications where id = v_a2) <> 'lapsed|The seat was filled by ' || v_s1n || '.' then raise exception 'T7 FAIL lapse'; end if;
  if (select count(*) from public.admin_audit a where a.action = 'committee_seat_filled' and a.target_id = 'statistics'
        and a.detail = jsonb_build_object('profile', v_s1, 'application', v_a1, 'by', v_com, 'how', 'commissioner')) <> 1 then raise exception 'T7 FAIL audit'; end if;
  if (select count(*) from public.notifications n where n.profile_id = v_s1 and n.created_at >= now()
        and n.body = 'You are now the manager of the Statistics and imports committee, by a commissioner''s decision.') <> 1 then raise exception 'T7 FAIL applicant bell'; end if;
  if (select count(*) from public.notifications n where n.profile_id = v_s2 and n.created_at >= now() and n.title = 'Committee manager application closed'
        and n.body = 'The Statistics and imports committee seat was filled by ' || v_s1n || ', so your application for it is closed.') <> 1 then raise exception 'T7 FAIL lapse bell'; end if;
  v_log := v_log || 'T7 ';

  -- T8: an appointment lapses another staffer's pending application for the seat
  perform set_config('request.jwt.claims', json_build_object('sub', v_s2, 'role', 'authenticated')::text, true);
  v_a3 := (public.apply_committee_seat('transactions', 'probe pitch three')->>'id')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', v_com, 'role', 'authenticated')::text, true);
  perform public.appoint_committee_manager('transactions', v_s1);
  if (select manager_profile_id from public.committees where key = 'transactions') is distinct from v_s1 then raise exception 'T8 FAIL seat'; end if;
  if (select status || '|' || response from public.committee_applications where id = v_a3) <> 'lapsed|The seat was filled by ' || v_s1n || '.' then raise exception 'T8 FAIL lapse'; end if;
  v_log := v_log || 'T8 ';

  -- T9: a member who applied for the seat is not appointed over their own application
  perform set_config('request.jwt.claims', json_build_object('sub', v_s2, 'role', 'authenticated')::text, true);
  v_a4 := (public.apply_committee_seat('applications', 'probe pitch four')->>'id')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', v_com, 'role', 'authenticated')::text, true);
  begin perform public.appoint_committee_manager('applications', v_s2); raise exception 'T9 FAIL';
  exception when raise_exception then if sqlerrm not like '%has applied for this seat. Decide that application on the Staff Desk instead.%' then raise; end if; end;
  if (select status from public.committee_applications where id = v_a4) <> 'pending' then raise exception 'T9 FAIL application touched'; end if;
  v_log := v_log || 'T9 ';

  -- T10: the staff vote's road (p_by null) still reads "by the staff vote" and bells every commissioner
  perform set_config('request.jwt.claims', json_build_object('sub', v_s2, 'role', 'authenticated')::text, true);
  v_a5 := (public.apply_committee_seat('draft', 'probe pitch five')->>'id')::uuid;
  perform set_config('request.jwt.claims', '', true);
  if public._committee_app_decide(v_a5, true, null) <> 'approved' then raise exception 'T10 FAIL status'; end if;
  if (select count(*) from public.admin_audit a where a.action = 'committee_seat_filled' and a.target_id = 'draft'
        and a.detail = jsonb_build_object('profile', v_s2, 'application', v_a5, 'by', null, 'how', 'vote')) <> 1 then raise exception 'T10 FAIL audit'; end if;
  if (select count(*) from public.notifications n where n.profile_id = v_s2 and n.created_at >= now()
        and n.body like 'You are now the manager of the Draft and Bidding committee, by the staff vote.') <> 1 then raise exception 'T10 FAIL bell'; end if;
  if (select count(*) from public.notifications n where n.created_at >= now() and n.title = 'Committee manager seated' and n.body like '% Draft and Bidding committee.'
        and n.profile_id in (select id from public.profiles where role = 'commissioner')) <> 3 then raise exception 'T10 FAIL commissioner bells'; end if;
  v_log := v_log || 'T10 ';

  -- T11: the helper refuses a mismatched road
  begin perform public._committee_seat_fill('officiating', v_s1, null, 'appointed', null); raise exception 'T11 FAIL';
  exception when raise_exception then if sqlerrm not like 'v4.69: the staff vote has no deciding member%' then raise; end if; end;
  begin perform public._committee_seat_fill('officiating', v_s1, v_com, 'appointed', v_a1); raise exception 'T11b FAIL';
  exception when raise_exception then if sqlerrm not like 'v4.69: an appointment carries no application%' then raise; end if; end;
  v_log := v_log || 'T11 ';

  -- T12: nothing left for Discord or the web
  select count(*) into v_q1 from net.http_request_queue;
  if v_q1 <> v_q0 then raise exception 'T12 FAIL: % pg_net requests queued', v_q1 - v_q0; end if;
  v_log := v_log || 'T12';

  raise exception 'REHEARSAL OK: % | %', v_log, coalesce(current_setting('v469.dlog', true), 'no discipline probe');
end $probe$;
