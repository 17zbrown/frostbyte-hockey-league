-- v5.50 rehearsal: the record's SQL and the reverse's, each byte for byte, between probes, in ONE execute_sql call: one
-- transaction on the live database ended by an uncaught raise (no exception handler anywhere), so everything rolls back.
-- The probe answers are for weeks no schedule holds (w98, w99), by the first active roster spot of the current season;
-- nothing prints an id or a name. club_notices reaches the bot only through realtime, which carries committed rows, and
-- pg_net sends nothing from a rolled-back transaction, so no probe row is posted anywhere.
begin;
select set_config('reh.p', rs.profile_id::text, true), set_config('reh.t', rs.team_id::text, true),
       set_config('reh.s', rs.season_id::text, true)
  from public.roster_spots rs
 where rs.season_id = public.current_season_id() and rs.status = 'active'
 order by rs.profile_id limit 1;

-- T0 the probe player holds an active roster spot and no answer for the probe weeks
-- T1 before v5.50: a first answer and a change write one notice each
do $t1$
declare p uuid := nullif(current_setting('reh.p', true), '')::uuid; t uuid := nullif(current_setting('reh.t', true), '')::uuid;
        s uuid := nullif(current_setting('reh.s', true), '')::uuid; n int;
begin
  if p is null or t is null or s is null then raise exception 'T0 failed: no active roster spot in the current season'; end if;
  if exists (select 1 from public.availability where season_id = s and profile_id = p and week_key in ('w98', 'w99')) then
    raise exception 'T0 failed: the probe weeks already hold an answer';
  end if;
  insert into public.availability (season_id, profile_id, week_key, nights)
    values (s, p, 'w99', '{"n1": {"games": {"probe-game": "yes"}, "st": "yes"}}');
  update public.availability set nights = '{"n1": {"games": {"probe-game": "no"}, "st": "no"}}'
   where season_id = s and profile_id = p and week_key = 'w99';
  select count(*) into n from public.club_notices where actor_profile_id = p and created_at = now();
  if n <> 2
     or (select count(*) from public.club_notices where actor_profile_id = p and created_at = now() and kind = 'availability' and title like 'Availability in: %') <> 1
     or (select count(*) from public.club_notices where actor_profile_id = p and created_at = now() and kind = 'availability' and title like 'Availability updated: %') <> 1 then
    raise exception 'T1 failed: before v5.50 an answer and a change wrote % notices, not one of each', n;
  end if;
end $t1$;

-- 1) the live function must be the copy the reverse keeps; then the writer goes
do $guard$
declare v_md5 text := md5(pg_get_functiondef('public.notify_availability_submitted()'::regprocedure));
begin
  if v_md5 <> '8e170c59365a88090c0adf1763341a4d' then
    raise exception 'v5.50: notify_availability_submitted is not the definition the reverse keeps (md5 %)', v_md5;
  end if;
end $guard$;

drop trigger notify_availability_submitted_trg on public.availability;
drop function public.notify_availability_submitted();

-- 2) the nudge's room line stops promising the notice
do $patch$
declare v_def text := pg_get_functiondef('public.availability_nudge_tick()'::regprocedure); n int;
        a text := $a$          v_label || ' closed with no answer from ' || v_p.names || '. Each has been told on the site and by Discord DM; a late answer reaches you the moment it is filed (Rule 5.1).',$a$;
        b text := $b$          v_label || ' closed with no answer from ' || v_p.names || '. Each has been told on the site and by Discord DM; a late answer shows in Team HQ as soon as it is filed (Rule 5.1).',$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.50: availability_nudge_tick anchor found % times', n; end if;
  execute replace(v_def, a, b);
end $patch$;

-- self-checks
do $chk$
declare d text := pg_get_functiondef('public.availability_nudge_tick()'::regprocedure);
        s text := 'a late answer shows in Team HQ as soon as it is filed (Rule 5.1).';
begin
  if to_regprocedure('public.notify_availability_submitted()') is not null
     or exists (select 1 from pg_trigger where tgname = 'notify_availability_submitted_trg') then
    raise exception 'v5.50 check: the availability notice trigger or its function is still there';
  end if;
  -- an answer still fires the stamp, and nothing that writes a club notice, a bell or a post
  if not exists (select 1 from pg_trigger where tgrelid = 'public.availability'::regclass and tgname = 'stamp_availability_trg' and tgenabled = 'O') then
    raise exception 'v5.50 check: stamp_availability_trg is not enabled';
  end if;
  if exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
              where t.tgrelid = 'public.availability'::regclass and not t.tgisinternal
                and (t.tgname <> 'stamp_availability_trg' or p.prosrc ~* '(club_notices|club_notify|create_notification|discord|http_post|notify_)')) then
    raise exception 'v5.50 check: a trigger on availability other than the stamp, or one that notifies';
  end if;
  -- no function writes the per-answer notice or still promises it
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and (p.prosrc ~ 'Availability (in|updated): ' or p.prosrc ~* 'late answer reaches you')) then
    raise exception 'v5.50 check: a function still writes or promises the per-answer notice';
  end if;
  -- the nudge: the new sentence once, its room line and bell still written, no client grant
  if (length(d) - length(replace(d, s, ''))) / length(s) <> 1 then
    raise exception 'v5.50 check: the nudge''s room line is not the new sentence';
  end if;
  if position('insert into public.club_notices (team_id, kind, title, body, actor_profile_id, link_view, link_param)' in d) = 0
     or position('perform public.club_notify(v_p.team_id, ''availability'',' in d) = 0 then
    raise exception 'v5.50 check: the nudge no longer writes its room line and its bell';
  end if;
  if has_function_privilege('anon', 'public.availability_nudge_tick()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.availability_nudge_tick()', 'EXECUTE') then
    raise exception 'v5.50 check: the nudge is executable by a client role';
  end if;
end $chk$;

-- T2 after: a first answer, a change, and a change to the other week write no notice; the stamp still runs
do $t2$
declare p uuid := current_setting('reh.p')::uuid; t uuid := current_setting('reh.t')::uuid;
        s uuid := current_setting('reh.s')::uuid; n int; r record;
begin
  insert into public.availability (season_id, profile_id, week_key, nights)
    values (s, p, 'w98', '{"n1": {"games": {"probe-game": "yes"}, "st": "yes"}}');
  update public.availability set nights = '{"n1": {"games": {"probe-game": "no"}, "st": "no"}}'
   where season_id = s and profile_id = p and week_key = 'w98';
  update public.availability set nights = '{"n1": {"games": {"probe-game": "yes"}, "st": "yes"}}'
   where season_id = s and profile_id = p and week_key = 'w99';
  select count(*) into n from public.club_notices where actor_profile_id = p and created_at = now();
  if n <> 2 then raise exception 'T2 failed: after v5.50 three answers wrote % notices', n - 2; end if;
  select * into r from public.availability where season_id = s and profile_id = p and week_key = 'w98';
  if r.submitted_at is null or r.first_submitted_at is null or r.late then raise exception 'T2 failed: the stamp did not run'; end if;
end $t2$;

-- T3 as the member, through RLS, the Season 2 site's own write (one game's answer, an upsert of the week): no notice
select set_config('request.jwt.claims', json_build_object('sub', current_setting('reh.p'), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.availability (season_id, profile_id, week_key, nights)
  values (current_setting('reh.s')::uuid, current_setting('reh.p')::uuid, 'w99', '{"n1": {"games": {"probe-game": "no"}, "st": "no"}}')
  on conflict (season_id, profile_id, week_key) do update set nights = excluded.nights;
reset role;
do $t3$
declare p uuid := current_setting('reh.p')::uuid; t uuid := current_setting('reh.t')::uuid;
        s uuid := current_setting('reh.s')::uuid; n int;
begin
  if (select nights #>> '{n1,games,probe-game}' from public.availability where season_id = s and profile_id = p and week_key = 'w99') is distinct from 'no' then
    raise exception 'T3 failed: the member''s upsert did not land';
  end if;
  select count(*) into n from public.club_notices where actor_profile_id = p and created_at = now();
  if n <> 2 then raise exception 'T3 failed: the member''s upsert wrote % notices', n - 2; end if;
end $t3$;

-- T4 the nudge changed by its one sentence and nothing else: put the old sentence back and it is the live text again
do $t4$
declare d text := pg_get_functiondef('public.availability_nudge_tick()'::regprocedure);
begin
  if md5(replace(d, 'a late answer shows in Team HQ as soon as it is filed (Rule 5.1).', 'a late answer reaches you the moment it is filed (Rule 5.1).'))
     <> '9bf5a2aae1d9b840dc36f20f829582a7' then
    raise exception 'T4 failed: the nudge changed beyond its one sentence';
  end if;
end $t4$;

-- T5 a roster move still reaches the club's room: club_notify writes its notice, waiting for the bot
do $t5$
declare p uuid := current_setting('reh.p')::uuid; t uuid := current_setting('reh.t')::uuid;
        s uuid := current_setting('reh.s')::uuid; n int;
begin
  perform public.club_notify(t, 'roster', 'v5.50 rehearsal probe', 'A roster notice still reaches the room.', p, 'roster', null);
  select count(*) into n from public.club_notices
   where team_id = t and actor_profile_id = p and created_at = now() and kind = 'roster' and title = 'v5.50 rehearsal probe' and posted_at is null;
  if n <> 1 then raise exception 'T5 failed: club_notify wrote % room notices', n; end if;
end $t5$;

do $pre$
begin
  if to_regprocedure('public.notify_availability_submitted()') is not null
     or exists (select 1 from pg_trigger where tgname = 'notify_availability_submitted_trg') then
    raise exception 'v5.50 reverse: the availability notice is still there, so there is nothing to reverse';
  end if;
end $pre$;

CREATE OR REPLACE FUNCTION public.notify_availability_submitted()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_team uuid; v_name text; v_total int := 0; v_yes int := 0; v_nights text := ''; v_k text; v_g text; v_ny int; v_nt int;
        v_label text; v_week text; v_first boolean;
begin
  if tg_op = 'UPDATE' and new.nights is not distinct from old.nights then return new; end if;
  select rs.team_id into v_team from public.roster_spots rs
    where rs.season_id = new.season_id and rs.profile_id = new.profile_id and rs.status = 'active' limit 1;
  if v_team is null then return new; end if;
  select coalesce(nullif(gamertag,''),'A player') into v_name from public.profiles where id = new.profile_id;
  for v_k in select key from jsonb_object_keys(coalesce(new.nights,'{}'::jsonb)) as key order by key loop
    v_ny := 0; v_nt := 0;
    for v_g in select value from jsonb_each_text(coalesce(new.nights->v_k->'games','{}'::jsonb)) loop
      v_nt := v_nt + 1; if v_g = 'yes' then v_ny := v_ny + 1; end if;
    end loop;
    if v_nt = 0 then
      v_nt := 1; if coalesce(new.nights->v_k->>'st','') = 'yes' then v_ny := 1; end if;
    end if;
    v_total := v_total + v_nt; v_yes := v_yes + v_ny;
    v_nights := v_nights || case when v_nights = '' then '' else ' · ' end
      || case v_k when 'n1' then 'Wed' when 'n2' then 'Thu' when 'n3' then 'Fri' else v_k end || ' ' || v_ny || '/' || v_nt
      || case when coalesce(new.nights->v_k->>'note','') <> '' then ' (' || left(new.nights->v_k->>'note', 60) || ')' else '' end;
  end loop;
  v_week := case when new.week_key ~ '^w\d+$' then 'Week ' || substr(new.week_key, 2)
                 when new.week_key ~ '^po\d+$' then 'Playoff round ' || substr(new.week_key, 3)
                 else new.week_key end;
  v_first := tg_op = 'INSERT';
  v_label := case when v_first then 'Availability in: ' else 'Availability updated: ' end || v_name;
  insert into public.club_notices(team_id, kind, title, body, actor_profile_id, link_view, link_param)
    values (v_team, 'availability', v_label,
      v_name || ' is available for ' || v_yes || ' of ' || v_total || ' games in ' || v_week
      || case when v_nights <> '' then ' (' || v_nights || ')' else '' end
      || case when coalesce(new.late,false) then '. Submitted after the deadline (Rule 5.1).' else '.' end,
      new.profile_id, 'lineups', null);
  return new;
end $function$
;

revoke all on function public.notify_availability_submitted() from public, anon, authenticated;

create trigger notify_availability_submitted_trg after insert or update on public.availability
  for each row execute function public.notify_availability_submitted();

do $rev$
declare v_def text := pg_get_functiondef('public.availability_nudge_tick()'::regprocedure); n int;
        a text := $b$          v_label || ' closed with no answer from ' || v_p.names || '. Each has been told on the site and by Discord DM; a late answer shows in Team HQ as soon as it is filed (Rule 5.1).',$b$;
        b text := $a$          v_label || ' closed with no answer from ' || v_p.names || '. Each has been told on the site and by Discord DM; a late answer reaches you the moment it is filed (Rule 5.1).',$a$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.50 reverse: availability_nudge_tick anchor found % times', n; end if;
  execute replace(v_def, a, b);
end $rev$;

do $chk$
begin
  if md5(pg_get_functiondef('public.notify_availability_submitted()'::regprocedure)) <> '8e170c59365a88090c0adf1763341a4d' then
    raise exception 'v5.50 reverse check: notify_availability_submitted is not the definition it was';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.availability'::regclass and tgname = 'notify_availability_submitted_trg' and tgenabled = 'O') then
    raise exception 'v5.50 reverse check: the trigger is not back';
  end if;
  if position('a late answer reaches you the moment it is filed (Rule 5.1).' in pg_get_functiondef('public.availability_nudge_tick()'::regprocedure)) = 0 then
    raise exception 'v5.50 reverse check: the nudge''s old sentence is not back';
  end if;
end $chk$;

-- T6 the reverse brings the notice back on the next change, and the nudge exactly as it was
do $t6$
declare p uuid := current_setting('reh.p')::uuid; t uuid := current_setting('reh.t')::uuid;
        s uuid := current_setting('reh.s')::uuid; n int;
begin
  update public.availability set nights = '{"n1": {"games": {"probe-game": "yes"}, "st": "yes"}}'
   where season_id = s and profile_id = p and week_key = 'w98';
  select count(*) into n from public.club_notices
   where actor_profile_id = p and created_at = now() and kind = 'availability' and title like 'Availability updated: %';
  if n <> 2 then raise exception 'T6 failed: after the reverse a change wrote % notices', n - 1; end if;
  if md5(pg_get_functiondef('public.availability_nudge_tick()'::regprocedure)) <> '9bf5a2aae1d9b840dc36f20f829582a7' then
    raise exception 'T6 failed: the reverse did not restore the nudge as it was';
  end if;
end $t6$;

do $v$
begin
  raise exception 'REHEARSAL OK: T0 T1 T2 T3 T4 T5 T6';
end $v$;
