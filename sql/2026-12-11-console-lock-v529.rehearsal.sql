-- v5.29 rehearsal: run on production 2026-12-11 after the body of sql/2026-12-11-console-lock-v529.sql in one transaction,
-- ended by the uncaught raise below (results in the record header).
do $reh$
declare
  com uuid := '5a5f118e-ec87-4a8c-9596-2592452900e7'; stf uuid := '17a137e6-ecfa-4360-97e6-95255e8ef745';
  tgt uuid := '00b2b99c-6802-4e4c-a92b-40b465a0a618'; fresh uuid := '01c61983-832d-42bc-b713-bf5835fe5e3b';
  out text := ''; rid uuid; s text; pf text; spf text; n int; pr0 public.profiles;
begin
  select * into pr0 from public.profiles where id = tgt;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', tgt, 'role', 'authenticated')::text, true);
  begin update public.profiles set platform = case when pr0.platform = 'PS5' then 'XSX' else 'PS5' end where id = tgt; out := out || ' self-console:ALLOWED!';
  exception when others then out := out || ' self-console:refused(' || sqlstate || ')'; end;
  begin update public.profiles set platform_gamertag = 'SelfTag_v529' where id = tgt; out := out || ' self-tag:ALLOWED!';
  exception when others then out := out || ' self-tag:refused(' || sqlstate || ')'; end;
  begin update public.profiles set preferred_server = 'NA West' where id = tgt; out := out || ' self-server:allowed';
  exception when others then out := out || ' self-server:REFUSED(' || sqlstate || ' ' || sqlerrm || ')'; end;
  begin update public.season_registrations set platform_gamertag = 'SelfTag_v529' where profile_id = tgt; out := out || ' self-signup-tag:ALLOWED!';
  exception when others then out := out || ' self-signup-tag:refused(' || sqlstate || ')'; end;
  begin insert into public.action_requests (profile_id, type, route, details) values (tgt, 'ea_id_change', 'commissioner', 'probe nothing'); out := out || ' empty-req:ALLOWED!';
  exception when others then out := out || ' empty-req:refused(' || sqlstate || ')'; end;
  insert into public.action_requests (profile_id, type, route, details, requested_platform, requested_platform_gamertag)
    values (tgt, 'ea_id_change', 'commissioner', 'Switched consoles (probe)', case when pr0.platform = 'PS5' then 'XSX' else 'PS5' end, 'NewTag_v529') returning id, subject into rid, s;
  out := out || ' console-req:filed subject=' || s;
  begin insert into public.action_requests (profile_id, type, route, details, requested_platform_gamertag) values (tgt, 'ea_id_change', 'commissioner', 'again', 'Other_v529'); out := out || ' second-open:ALLOWED!';
  exception when others then out := out || ' second-open:refused(' || sqlstate || ')'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', fresh, 'role', 'authenticated')::text, true);
  begin update public.profiles set platform_gamertag = 'FreshTag_v529' where id = fresh; out := out || ' never-signed-up:allowed';
  exception when others then out := out || ' never-signed-up:REFUSED(' || sqlstate || ')'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', stf, 'role', 'authenticated')::text, true);
  perform public.decide_ea_id_change(rid, true, null);
  execute 'reset role';
  select platform into pf from public.profiles where id = tgt;
  select platform into spf from public.season_registrations where profile_id = tgt and season_id = public.current_season_id();
  select response into s from public.action_requests where id = rid;
  out := out || ' | approved: profile pf=' || coalesce(pf,'-') || ' signup pf=' || coalesce(spf,'-') || ' tag=' || (select platform_gamertag from public.profiles where id = tgt) || ' ea_unchanged=' || ((select ea_id from public.profiles where id = tgt) = pr0.ea_id)::text;
  out := out || ' | response: ' || s;
  select count(*) into n from public.admin_audit where action = 'console_details_changed' and target_id = tgt::text and detail->>'request' = rid::text;
  out := out || ' | audit=' || n;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', com, 'role', 'authenticated')::text, true);
  begin perform public.office_set_member_details(tgt, pr0.ea_id, pr0.platform, pr0.platform_gamertag, null, 'Rehearsal revert'); out := out || ' | commissioner-correction:ok';
  exception when others then out := out || ' | commissioner-correction:REFUSED(' || sqlerrm || ')'; end;
  execute 'reset role';
  raise exception 'REHEARSAL v5.29 (rolled back):%', out;
end
$reh$;
