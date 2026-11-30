-- v4.69b rehearsal probe (run by the main session in ONE execute_sql call: sql/2026-11-29-discipline-vote-v469.sql as
-- written, then this block, whose UNCAUGHT closing raise rolls everything back; pg_net is transactional, so the notices the
-- probe's suspensions queue are never sent). Expected refusals are caught in their own inner blocks and re-raised unless
-- their words match. The probe acts as members through request.jwt.claims, local to the transaction.
do $dprobe$
declare
  v_com uuid := 'fa5f47dc-5380-4965-9258-82ed954b6fa7';   -- the commissioner who asked
  v_log text := ''; v_ceil timestamptz := public.manager_date_ceiling(now()); v_t text;
  v_m uuid; v_staff uuid; v_snum int; v_first uuid; v_second uuid; v_season uuid; v_legacy uuid;
begin
  -- D1: the headings, in the rule's order, and the composed sentence
  if (select string_agg(code || '=' || label, ';') from public.conduct_reasons())
     <> 'vulgar=Vulgar language;slurs=Slurs;inappropriate=Posting inappropriate content;spam=Spamming;other=Other' then
    raise exception 'D1 FAIL headings';
  end if;
  v_t := public.conduct_reason_text(array['spam'], null);
  if v_t is distinct from 'Spamming' then raise exception 'D1 FAIL text: %', v_t; end if;
  v_log := v_log || 'D1 ';

  -- D2: the one test of a sanction decided by vote, on every shape, and on a sanction entered before the vote existed
  if not public.suspension_decided_by_vote(jsonb_populate_record(null::public.suspensions, jsonb_build_object('id', gen_random_uuid(), 'mode', 'seasons', 'created_at', now()))) then raise exception 'D2 FAIL seasons'; end if;
  if public.suspension_decided_by_vote(jsonb_populate_record(null::public.suspensions, jsonb_build_object('id', gen_random_uuid(), 'mode', 'seasons', 'created_at', now(), 'grounds', 'departure'))) then raise exception 'D2 FAIL departure'; end if;
  if public.suspension_decided_by_vote(jsonb_populate_record(null::public.suspensions, jsonb_build_object('id', gen_random_uuid(), 'mode', 'seasons', 'created_at', '2026-10-13T12:00:00Z'))) then raise exception 'D2 FAIL legacy'; end if;
  if public.suspension_decided_by_vote(jsonb_populate_record(null::public.suspensions, jsonb_build_object('id', gen_random_uuid(), 'mode', 'games', 'games_total', 18, 'created_at', now()))) then raise exception 'D2 FAIL 18'; end if;
  if not public.suspension_decided_by_vote(jsonb_populate_record(null::public.suspensions, jsonb_build_object('id', gen_random_uuid(), 'mode', 'games', 'games_total', 21, 'created_at', now()))) then raise exception 'D2 FAIL 21'; end if;
  if public.suspension_decided_by_vote(jsonb_populate_record(null::public.suspensions, jsonb_build_object('id', gen_random_uuid(), 'mode', 'date', 'created_at', now(), 'ends_at', v_ceil - interval '1 hour'))) then raise exception 'D2 FAIL date inside'; end if;
  if not public.suspension_decided_by_vote(jsonb_populate_record(null::public.suspensions, jsonb_build_object('id', gen_random_uuid(), 'mode', 'date', 'created_at', now(), 'ends_at', v_ceil + interval '1 hour'))) then raise exception 'D2 FAIL date past'; end if;
  if public.suspension_decided_by_vote(jsonb_populate_record(null::public.suspensions, jsonb_build_object('id', gen_random_uuid(), 'mode', 'warning', 'created_at', now()))) then raise exception 'D2 FAIL warning'; end if;
  if public.suspension_decided_by_vote(null::public.suspensions) then raise exception 'D2 FAIL null'; end if;
  if exists (select 1 from public.suspensions x where public.suspension_decided_by_vote(x)) then raise exception 'D2 FAIL a sanction on file reads as voted'; end if;
  v_log := v_log || 'D2 ';

  -- D3: every patched door carries its new sentence, and the silent rest of the season is gone
  if position('if v_mode <> ''seasons'' then' in pg_get_functiondef('public._issue_suspension(uuid,text,integer,timestamptz,integer,text,text[],text,boolean,uuid)'::regprocedure)) = 0
     or position('v_auto := true' in pg_get_functiondef('public._issue_suspension(uuid,text,integer,timestamptz,integer,text,text[],text,boolean,uuid)'::regprocedure)) > 0
     or position('has no suspension left to extend' in pg_get_functiondef('public.extend_suspension(uuid,integer,integer,text)'::regprocedure)) = 0
     or position('and a commissioner enters the result' in pg_get_functiondef('public.decide_suspension_request(uuid,boolean,text)'::regprocedure)) = 0
     or position('Further misconduct is ruled on under paragraph 1 of Rule 7.2.' in pg_get_functiondef('public.request_suspension(uuid,text,integer,timestamptz,integer,text,text[],text,uuid)'::regprocedure)) = 0
     or position('and the vote decides a longer one (Rule 7.2).' in pg_get_functiondef('public.check_suspended_appearances(uuid)'::regprocedure)) = 0 then
    raise exception 'D3 FAIL a patched door';
  end if;
  v_log := v_log || 'D3 ';

  -- D4: the grants did not move (CREATE OR REPLACE keeps them)
  if not has_function_privilege('authenticated', 'public.extend_suspension(uuid,integer,integer,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.lift_suspension(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.decide_suspension_request(uuid,boolean,text)', 'execute')
     or not has_function_privilege('anon', 'public.conduct_reasons()', 'execute')
     or has_function_privilege('authenticated', 'public.suspension_decided_by_vote(public.suspensions)', 'execute')
     or has_function_privilege('authenticated', 'public._issue_suspension(uuid,text,integer,timestamptz,integer,text,text[],text,boolean,uuid)', 'execute') then
    raise exception 'D4 FAIL grants';
  end if;
  v_log := v_log || 'D4 ';

  -- D5: a commissioner's second suspension in a season is never turned into the rest of the season by itself
  v_season := public.current_season_id();
  select number into v_snum from public.seasons where id = v_season;
  select p.id into v_m from public.profiles p
   where p.role = 'member' and not p.banned
     and not exists (select 1 from public.suspensions s where s.profile_id = p.id and (s.season_id = v_season or s.status = 'active'))
     and not exists (select 1 from public.roster_spots rs where rs.profile_id = p.id and rs.season_id = v_season and rs.status = 'active')
   order by p.created_at limit 1;
  if v_m is null or v_snum is null then raise exception 'D5 setup: no member without a roster spot or a suspension this season'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_com, 'role', 'authenticated')::text, true);
  perform public.suspend_player(p_profile => v_m, p_mode => 'date', p_ends_at => now() + interval '5 days', p_games => null, p_reason => 'Rehearsal: a first suspension.',
                                p_codes => array['spam'], p_scope => 'play', p_keep_length => false);
  select s.id into v_first from public.suspensions s where s.profile_id = v_m and s.status = 'active';
  if v_first is null or (select reason_codes from public.suspensions where id = v_first) is distinct from array['spam'] then raise exception 'D5 FAIL first suspension or its heading'; end if;
  update public.suspensions set status = 'served' where id = v_first;   -- rolled back with the rest
  begin
    perform public.suspend_player(p_profile => v_m, p_mode => 'date', p_ends_at => now() + interval '5 days', p_games => null, p_reason => 'Rehearsal: a second suspension.',
                                  p_codes => null, p_scope => 'play', p_keep_length => false);
    raise exception 'D5 FAIL: a commissioner''s second suspension went through without keeping its length';
  exception when raise_exception then
    if sqlerrm not like '%presumptively runs for the rest of the season, and that takes effect only by a vote of league staff and the commissioners (Rule 7.2). Keep the length you set, or once the vote has passed, enter a suspension through the season.' then raise; end if;
  end;
  perform public.suspend_player(p_profile => v_m, p_mode => 'date', p_ends_at => now() + interval '5 days', p_games => null, p_reason => 'Rehearsal: the length kept.',
                                p_codes => null, p_scope => 'play', p_keep_length => true);
  select s.id into v_second from public.suspensions s where s.profile_id = v_m and s.status = 'active';
  if v_second is null or (select mode from public.suspensions where id = v_second) <> 'date' then raise exception 'D5 FAIL the kept length'; end if;
  perform public.lift_suspension(v_second);
  perform public.suspend_player(p_profile => v_m, p_mode => 'seasons', p_ends_at => null, p_games => null, p_until_season => v_snum, p_reason => 'Rehearsal: the vote has passed.',
                                p_codes => null, p_scope => 'play', p_keep_length => false);
  select s.id into v_second from public.suspensions s where s.profile_id = v_m and s.status = 'active';
  if v_second is null or (select mode from public.suspensions where id = v_second) <> 'seasons' then raise exception 'D5 FAIL the voted season entered'; end if;
  v_log := v_log || 'D5 ';

  -- D6: a voted sanction is lifted only by a commissioner entering the new vote's result; a sanction entered before the
  -- vote existed keeps its old path (a staffer meets the old words, never the vote's)
  select p.id into v_staff from public.profiles p where p.role = 'staff' and not p.banned and not public.is_staff_suspended(p.id) order by p.created_at limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  begin perform public.lift_suspension(v_second); raise exception 'D6 FAIL: a staffer lifted a voted sanction';
  exception when raise_exception then if sqlerrm not like 'This suspension was decided by a vote of league staff and the commissioners (Rule 7.2).%' then raise; end if; end;
  select s.id into v_legacy from public.suspensions s where s.mode = 'seasons' and s.status = 'active' and coalesce(s.grounds, '') <> 'departure'
     and s.created_at < timestamptz '2026-11-30 00:00:00 America/New_York' order by s.created_at limit 1;
  if v_legacy is not null then
    begin perform public.lift_suspension(v_legacy); raise exception 'D6 FAIL: a staffer lifted a commissioner''s ruling';
    exception when raise_exception then if sqlerrm not like 'Only a committee manager or a commissioner can lift a suspension.%' then raise; end if; end;
  end if;
  v_log := v_log || 'D6';

  raise exception 'REHEARSAL OK: %', v_log;
end $dprobe$;
