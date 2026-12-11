-- v5.28 rehearsal: run on production 2026-12-11 inside one transaction (with the function body first), ended by an
-- UNCAUGHT raise, so nothing was kept (afterwards: the function absent, the member's EA ID unchanged, no audit row or notice).
-- Probes ran as the role the site uses (authenticated, request.jwt.claims). Result:
--   staff:refused(42501) self-ea:refused(42501) member-rpc:refused(42501) blank:refused(22023) dup:refused(23505)
--   console:refused(22023) same:refused(22023) | profile and this season's sign-up both carry the new EA ID, console and
--   console name; server stayed empty | audit member_details_changed=1 (actor = the commissioner, with the reason),
--   ea_id_changed=1 and signup_ea_id_changed=1 with how 'commissioner: <reason>' | one site notice, link 'you',
--   'Changed: EA ID ..., console PlayStation, console name .... Reason: ...' | discord_dms=0 | anon EXECUTE false.

create or replace function public.office_set_member_details(
  p_profile uuid, p_ea_id text, p_platform text, p_platform_gamertag text, p_preferred_server text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  pr public.profiles;
  v_ea text := nullif(btrim(coalesce(p_ea_id, '')), '');
  v_pf text := nullif(btrim(coalesce(p_platform, '')), '');
  v_tag text := nullif(btrim(coalesce(p_platform_gamertag, '')), '');
  v_srv text := nullif(btrim(coalesce(p_preferred_server, '')), '');
  v_why text := btrim(coalesce(p_reason, ''));
  v_changed jsonb := '{}'::jsonb;
  v_said text[] := '{}';
begin
  /* v5.28: a commissioner only (is_commissioner() reads the ban, v4.97); staff decide EA ID change requests instead */
  if not public.is_commissioner() then
    raise exception 'Only a commissioner edits a member''s details (Rule 1.1).' using errcode = '42501';
  end if;
  if v_why !~ '\S' or length(v_why) < 5 then
    raise exception 'Write why the details change. The member reads it with the notice (Rule 1.4).' using errcode = '22023';
  end if;
  if length(v_why) > 500 then raise exception 'Keep the reason under 500 characters.' using errcode = '22023'; end if;
  select * into pr from public.profiles where id = p_profile for update;
  if pr.id is null then raise exception 'No member with that id.' using errcode = 'P0002'; end if;
  if v_pf is not null and v_pf not in ('XSX', 'PS5') then
    raise exception 'The console is Xbox (XSX) or PlayStation (PS5).' using errcode = '22023';
  end if;
  if length(coalesce(v_ea, '')) > 64 or length(coalesce(v_tag, '')) > 64 or length(coalesce(v_srv, '')) > 64 then
    raise exception 'A detail is too long (64 characters at most).' using errcode = '22023';
  end if;
  if v_ea is not null and lower(v_ea) is distinct from lower(btrim(coalesce(pr.ea_id, '')))
     and exists (select 1 from public.profiles x where x.id <> pr.id and lower(btrim(coalesce(x.ea_id, ''))) = lower(v_ea)) then
    raise exception 'That EA ID is on another member''s profile. Clear it there first (Rule 1.1).' using errcode = '23505';
  end if;

  if v_ea is distinct from nullif(btrim(coalesce(pr.ea_id, '')), '') then
    v_changed := v_changed || jsonb_build_object('ea_id', jsonb_build_object('from', pr.ea_id, 'to', v_ea));
    v_said := v_said || ('EA ID ' || coalesce(v_ea, 'cleared'));
  end if;
  if v_pf is distinct from pr.platform then
    v_changed := v_changed || jsonb_build_object('platform', jsonb_build_object('from', pr.platform, 'to', v_pf));
    v_said := v_said || ('console ' || coalesce(case v_pf when 'XSX' then 'Xbox' when 'PS5' then 'PlayStation' end, 'cleared'));
  end if;
  if v_tag is distinct from nullif(btrim(coalesce(pr.platform_gamertag, '')), '') then
    v_changed := v_changed || jsonb_build_object('platform_gamertag', jsonb_build_object('from', pr.platform_gamertag, 'to', v_tag));
    v_said := v_said || ('console name ' || coalesce(v_tag, 'cleared'));
  end if;
  if v_srv is distinct from nullif(btrim(coalesce(pr.preferred_server, '')), '') then
    v_changed := v_changed || jsonb_build_object('preferred_server', jsonb_build_object('from', pr.preferred_server, 'to', v_srv));
    v_said := v_said || ('suggested server ' || coalesce(v_srv, 'no preference'));
  end if;
  if v_changed = '{}'::jsonb then
    raise exception 'Nothing changed: these are already the member''s details.' using errcode = '22023';
  end if;

  perform set_config('app.ea_change', 'commissioner: ' || left(v_why, 200), true);
  update public.profiles
     set ea_id = v_ea, platform = v_pf, platform_gamertag = v_tag, preferred_server = v_srv
   where id = pr.id;
  update public.season_registrations
     set ea_id = v_ea, platform = v_pf, platform_gamertag = v_tag
   where profile_id = pr.id and season_id = public.current_season_id();
  perform set_config('app.ea_change', '', true);

  insert into public.admin_audit (actor, action, target_type, target_id, detail)
  values ((select auth.uid()), 'member_details_changed', 'profile', pr.id::text,
          jsonb_build_object('changed', v_changed, 'reason', v_why));

  /* one site notice, never a DM; silent when a commissioner edits their own record (create_notification) */
  perform public.create_notification(pr.id, 'profile', 'The league office updated your details',
    'Changed: ' || array_to_string(v_said, ', ') || '. Reason: ' || v_why, 'you', null);

  return jsonb_build_object('id', pr.id, 'ea_id', v_ea, 'platform', v_pf, 'platform_gamertag', v_tag,
                            'preferred_server', v_srv, 'changed', v_changed);
end
$fn$;

revoke all on function public.office_set_member_details(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.office_set_member_details(uuid, text, text, text, text, text) to authenticated;

-- self-checks
do $chk$
declare f regprocedure := 'public.office_set_member_details(uuid, text, text, text, text, text)'::regprocedure;
begin
  if has_function_privilege('anon', f, 'EXECUTE') then raise exception 'v5.28: anon may execute office_set_member_details'; end if;
  if not has_function_privilege('authenticated', f, 'EXECUTE') then raise exception 'v5.28: authenticated lost EXECUTE'; end if;
  if not (select prosecdef from pg_proc where oid = f) then raise exception 'v5.28: not SECURITY DEFINER'; end if;
end
$chk$;

do $reh$
declare
  com uuid := '5a5f118e-ec87-4a8c-9596-2592452900e7'; stf uuid := '17a137e6-ecfa-4360-97e6-95255e8ef745';
  tgt uuid := '00b2b99c-6802-4e4c-a92b-40b465a0a618'; other text := (select p.ea_id from public.profiles p where coalesce(p.ea_id,'') <> '' and p.id <> '00b2b99c-6802-4e4c-a92b-40b465a0a618' order by p.id desc limit 1);
  pr0 public.profiles; pr1 public.profiles; r0 public.season_registrations; r1 public.season_registrations;
  out text := ''; ok boolean; m text; res jsonb; n int;
  procedure_as text;
begin
  select * into pr0 from public.profiles where id = tgt;
  select * into r0 from public.season_registrations where profile_id = tgt and season_id = public.current_season_id();
  -- 1. staff refused
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', stf, 'role', 'authenticated')::text, true);
  begin perform public.office_set_member_details(tgt, 'NewEa_v528', 'PS5', 'tag', null, 'Rehearsal reason'); out := out || ' staff:ALLOWED!';
  exception when others then out := out || ' staff:refused(' || sqlstate || ')'; end;
  -- 2. member editing own EA ID directly still refused
  perform set_config('request.jwt.claims', json_build_object('sub', tgt, 'role', 'authenticated')::text, true);
  begin update public.profiles set ea_id = 'SelfEdit_v528' where id = tgt; out := out || ' self-ea:ALLOWED!';
  exception when others then out := out || ' self-ea:refused(' || sqlstate || ')'; end;
  begin perform public.office_set_member_details(tgt, 'NewEa_v528', 'PS5', 'tag', null, 'Rehearsal reason'); out := out || ' member-rpc:ALLOWED!';
  exception when others then out := out || ' member-rpc:refused(' || sqlstate || ')'; end;
  -- 3. commissioner: blank reason, duplicate EA, bad console, nothing changed
  perform set_config('request.jwt.claims', json_build_object('sub', com, 'role', 'authenticated')::text, true);
  begin perform public.office_set_member_details(tgt, 'NewEa_v528', 'PS5', 'tag', null, '   '); out := out || ' blank:ALLOWED!';
  exception when others then out := out || ' blank:refused(' || sqlstate || ')'; end;
  begin perform public.office_set_member_details(tgt, upper(other), pr0.platform, pr0.platform_gamertag, pr0.preferred_server, 'Rehearsal reason'); out := out || ' dup:ALLOWED!';
  exception when others then out := out || ' dup:refused(' || sqlstate || ')'; end;
  begin perform public.office_set_member_details(tgt, pr0.ea_id, 'SWITCH', pr0.platform_gamertag, pr0.preferred_server, 'Rehearsal reason'); out := out || ' console:ALLOWED!';
  exception when others then out := out || ' console:refused(' || sqlstate || ')'; end;
  begin perform public.office_set_member_details(tgt, pr0.ea_id, pr0.platform, pr0.platform_gamertag, pr0.preferred_server, 'Rehearsal reason'); out := out || ' same:ALLOWED!';
  exception when others then out := out || ' same:refused(' || sqlstate || ')'; end;
  -- 4. commissioner real change
  res := public.office_set_member_details(tgt, ' NewEa_v528 ', case when pr0.platform = 'PS5' then 'XSX' else 'PS5' end, 'NewTag_v528', null, 'Rehearsal reason');
  execute 'reset role';
  select * into pr1 from public.profiles where id = tgt;
  select * into r1 from public.season_registrations where profile_id = tgt and season_id = public.current_season_id();
  out := out || ' | profile ea=' || pr1.ea_id || ' pf=' || coalesce(pr1.platform,'-') || ' tag=' || coalesce(pr1.platform_gamertag,'-') || ' srv=' || coalesce(pr1.preferred_server,'(null)');
  out := out || ' | signup ea=' || coalesce(r1.ea_id,'-') || ' pf=' || coalesce(r1.platform,'-') || ' tag=' || coalesce(r1.platform_gamertag,'-');
  select count(*) into n from public.admin_audit where target_id = tgt::text and action = 'member_details_changed' and detail->>'reason' = 'Rehearsal reason' and actor = com;
  out := out || ' | audit details=' || n;
  select count(*) into n from public.admin_audit where target_id = tgt::text and action = 'ea_id_changed' and detail->>'how' = 'commissioner: Rehearsal reason';
  out := out || ' ea_audit=' || n;
  select count(*) into n from public.admin_audit where target_id = tgt::text and action = 'signup_ea_id_changed' and detail->>'how' = 'commissioner: Rehearsal reason';
  out := out || ' signup_audit=' || n;
  select string_agg(title || ' / ' || body || ' / ' || coalesce(link_view,'-') || ' silent=' || silent, ' ; ') into m from public.notifications where profile_id = tgt and type = 'profile' and body like '%Rehearsal reason%';
  out := out || ' | notice: ' || coalesce(m, 'NONE');
  select count(*) into n from public.discord_dms where created_at >= now() - interval '1 minute';
  out := out || ' | dms=' || n || ' changed=' || (res->'changed')::text;
  -- 5. anon has no EXECUTE
  out := out || ' | anon_exec=' || has_function_privilege('anon', 'public.office_set_member_details(uuid,text,text,text,text,text)', 'EXECUTE');
  raise exception 'REHEARSAL v5.28 (rolled back):%', out;
end
$reh$;

