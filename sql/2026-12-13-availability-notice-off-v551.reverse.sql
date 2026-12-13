-- v5.51 REVERSE (DRAFT, not applied, 2026-12-13): undoes sql/2026-12-13-availability-notice-off-v551.sql if the
-- commissioner wants the notice back. It puts public.notify_availability_submitted() back as it stood live before
-- v5.50, byte for byte (the forward record's guard proved its md5, 8e170c59365a88090c0adf1763341a4d, before the drop),
-- with no client grant (a trigger function needs none), then its trigger, then the nudge's old sentence, by exact
-- anchor. Apply as migration v550_availability_notice_off_reverse, beside the forward's applied name. Rehearsed inside
-- sql/2026-12-13-availability-notice-off-v551.rehearsal.sql: the next answer wrote a notice again. Built as v5.50, ships as
-- v5.51: the body below is exactly what was rehearsed, so its messages say v5.50.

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
