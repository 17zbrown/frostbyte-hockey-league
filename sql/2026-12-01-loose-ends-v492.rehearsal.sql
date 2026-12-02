-- Rehearsal for sql/2026-12-01-loose-ends-v492.sql. The main session runs it on production as ONE execute_sql call: one
-- transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2). Agents
-- never run it. Its probes insert suspensions, warnings, cases, a case message and a history row, seat a club Owner, lift
-- and serve suspensions, switch the suspension-served job off and run the watchdog; they write notices and may queue posts
-- through pg_net, which is transactional, so nothing leaves.
--
-- The record's text from "do $patch$" on is carried below byte for byte between the markers
-- (tools/loose-ends-v492.test.cjs pins it).
--
-- K a commissioner; M a committee manager (staff); S a staff member who manages no committee; A a member with no
-- suspension and no case; G another member, seated as Owner of club T inside the transaction. Each probe runs in its own
-- block that ends in a caught 'probe' raise.
--   R0 before: a plain staffer withdraws a Rule 7.2 paragraph 5 warning (created_by NULL); the Owner sets a staffer as the
--      assignee of its trade request; a staffer reads that request's message history; a season-long lift tells the member
--      to dress for their club's next game; a staffer retypes a league case into a statistics correction on club T, which
--      its seats then read (moving its route is already refused by ar_read on the new row); with suspension-served switched
--      off, the watchdog says nothing.
--   R1 the record runs.
--   R2 after: each of those is refused or reworded, and what must keep working still does.
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: a plain staffer withdrew a paragraph 5 warning lifted; the Owner set an assignee 1; a staffer reads the
-- trade request history 1; a season-long lift says dress for the next game true; a staffer retyped a league case into
-- one club T reads 1; with suspension-served off the watchdog says 0; R1 record ran; R2 E1 a plain staffer refused
-- (true), the committee manager withdrew it lifted, a second press: Nothing was withdrawn: that warning was already
-- withdrawn. Reload the page., own refused (true), a staffer's refused (true); L4 the Owner's assignee refused 42501,
-- subject refused 42501, the club still decides it 1; L3 a staffer reads the trade request history 0 and the league
-- case history 1; P5 retyping a league case onto a club refused 42501, moving it refused 42501, a staffer still
-- assigns it true; the commissioner reads the trade request history 1; L5 lifts: season-long true, dated true, a
-- staffer's Discord conduct true, staff duties true, none says dress true; served: season-long true, staff duties
-- true; L7 with suspension-served off the commissioner is told 1, once in six hours 1". Earlier runs: one stopped on
-- its own probes (a member's session left on while inserting, fixed here); a probe run of R0 alone first showed that
-- moving a case's route to a club is already refused by ar_read on the new row, so the probe retypes the case instead.
-- Afterwards production still had the old lift_suspension, suspension-served active, no rehearsal suspension and no
-- seated Owner: nothing stuck.

begin;

do $setup$
declare k uuid; m uuid; s uuid; a uuid; g uuid; t uuid;
begin
  select p.id into k from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1;
  select p.id into m from public.profiles p where p.role = 'staff' and public.is_any_committee_manager(p.id) order by p.id limit 1;
  select p.id into s from public.profiles p where p.role = 'staff' and not p.banned and p.id is distinct from m
     and not public.is_any_committee_manager(p.id) and not public.is_staff_suspended(p.id) order by p.id limit 1;
  select p.id into a from public.profiles p where p.role = 'member' and not p.banned
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id)
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id) order by p.id limit 1;
  select p.id into g from public.profiles p where p.role = 'member' and not p.banned and p.id <> a
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id and q.status = 'active')
     and not exists (select 1 from public.teams x where p.id in (x.owner_profile_id, x.gm_profile_id, x.agm_profile_id))
   order by p.id desc limit 1;
  select x.id into t from public.teams x order by x.id limit 1;
  if k is null or m is null or s is null or a is null or g is null or t is null then raise exception 'setup: K, M, S, A, G or T not found'; end if;
  if not exists (select 1 from cron.job where jobname = 'suspension-served' and active) then raise exception 'setup: suspension-served is not active now'; end if;
  perform set_config('rh.k', k::text, true); perform set_config('rh.m', m::text, true); perform set_config('rh.s', s::text, true);
  perform set_config('rh.a', a::text, true); perform set_config('rh.g', g::text, true); perform set_config('rh.t', t::text, true);
end $setup$;

do $r0$
declare k uuid := current_setting('rh.k'); m uuid := current_setting('rh.m'); s uuid := current_setting('rh.s'); a uuid := current_setting('rh.a');
  g uuid := current_setting('rh.g'); t uuid := current_setting('rh.t'); got text := ''; sid uuid; tr uuid; mid uuid; n int; v text;
begin
  begin   -- E1
    insert into public.suspensions (profile_id, reason, mode, scope, venue, created_by) values (a, 'rehearsal warning', 'warning', 'play', 'ice', null) returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    perform public.lift_suspension(sid);
    execute 'reset role';
    got := got || 'a plain staffer withdrew a paragraph 5 warning ' || (select status from public.suspensions where id = sid);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || 'E1 ERR ' || sqlerrm; end if; end;
  begin   -- L4 and L3
    update public.teams set owner_profile_id = g where id = t;
    insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (a, 'trade_request', 'manager', t, 'Trade request', 'rehearsal') returning id into tr;
    insert into public.action_messages (request_id, author_id, body) values (tr, a, 'rehearsal message') returning id into mid;
    insert into public.message_history (source, message_id, kind, body, changed_by) values ('action', mid, 'edit', 'rehearsal old text', a);
    perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    update public.action_requests set assigned_to = s, assigned_at = now() - interval '30 days' where id = tr;
    get diagnostics n = row_count;
    perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
    got := got || '; the Owner set an assignee ' || n || '; a staffer reads the trade request history ' || (select count(*) from public.message_history where message_id = mid);
    execute 'reset role';
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; L4 ERR ' || sqlerrm; end if; end;
  begin   -- L5
    insert into public.suspensions (profile_id, reason, mode, until_season, scope, venue) values (a, 'rehearsal', 'seasons', 2, 'play', 'ice') returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    perform public.lift_suspension(sid);
    execute 'reset role';
    select body into v from public.notifications where profile_id = a and title = 'Your suspension has been lifted' limit 1;
    got := got || '; a season-long lift says dress for the next game ' || (position('dressed again from your club' in v) > 0);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; L5 ERR ' || sqlerrm; end if; end;
  begin   -- P5 part
    insert into public.action_requests (profile_id, type, route, subject, details) values (a, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal') returning id into tr;
    perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    update public.action_requests set type = 'stats_correction', team_id = t where id = tr;
    get diagnostics n = row_count;
    execute 'reset role';
    got := got || '; a staffer retyped a league case into one club T reads ' || n;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P5 ERR ' || sqlerrm; end if; end;
  begin   -- L7
    perform cron.alter_job(job_id := (select jobid from cron.job where jobname = 'suspension-served'), active := false);
    perform public.automation_watchdog();
    got := got || '; with suspension-served off the watchdog says ' || (select count(*) from public.notifications where profile_id = k and title like 'Database job missing:%' and created_at = now());
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; L7 ERR ' || sqlerrm; end if; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if got <> 'a plain staffer withdrew a paragraph 5 warning lifted; the Owner set an assignee 1; a staffer reads the trade request history 1; a season-long lift says dress for the next game true; a staffer retyped a league case into one club T reads 1; with suspension-served off the watchdog says 0' then
    raise exception 'R0: not as found: %', got;
  end if;
  perform set_config('rh.log', 'R0 before: ' || got, true);
end $r0$;

-- >>> record
do $patch$
declare
  v_fn text[] := array['public.lift_suspension(uuid)', 'public.lift_suspension(uuid)', 'public.lift_suspension(uuid)', 'public.lift_suspension(uuid)',
                       'public.mark_served_suspensions()', 'public.mark_served_suspensions()',
                       'public.automation_watchdog()', 'public.automation_watchdog()'];
  v_old text[] := array[
    $o$          or (s.mode = 'warning' and s.created_by = auth.uid() and public.is_staff())) then$o$,
    $o$  if not public.is_commissioner() and not (s.mode = 'warning' and s.created_by = auth.uid()) then$o$,
    $o$'Nothing was withdrawn: that warning is no longer on the record. Reload the page.'$o$,
    $o$              ||case when s.scope = 'staff' then ' Your staff duties and powers are restored.'
                     else ' You may be dressed again from your club''s next game.'
                          ||case when s.scope = 'both' then ' Your staff duties and powers are restored.' else '' end
                          ||case when coalesce(s.venue, 'ice') = 'discord'
                                 then ' Your timeout in the league Discord is cleared within minutes, and you may sign up and apply again.' else '' end end
$o$,
    $o$           then 'It ended with Season '||r.until_season||' and stays on your record as served. You may be scheduled and play again (Rule 7.2).'
           else 'It ended at 11:59 PM Eastern on its last day and stays on your record as served. You may be scheduled and play again (Rule 7.2).' end,$o$,
    $o$    if v_team is not null then$o$,
    $o$      ('season-status-flip', interval '1 hour'),
$o$,
    $o$
  -- 5) dead Discord webhooks$o$];
  v_new text[] := array[
    $n$          /* v4.92 (review of v4.89, E1): NULL-safe; a Rule 7.2 paragraph 5 warning carries created_by NULL */
          or (s.mode = 'warning' and coalesce(s.created_by = auth.uid(), false) and public.is_staff())) then$n$,
    $n$  if not public.is_commissioner() and not (s.mode = 'warning' and coalesce(s.created_by = auth.uid(), false)) then   /* v4.92: NULL-safe (E1) */$n$,
    $n$'Nothing was withdrawn: that warning was already withdrawn. Reload the page.'   /* v4.92: a withdrawn warning stays on the record */$n$,
    $n$              /* v4.92 (review of v4.89, L5): what a lift gives back follows the kind of suspension. Only one counted in games,
                 of a member who holds a roster spot, leaves a club to be dressed for; a season-long one took the roster spot,
                 seat, contract and sign-ups, which a lift does not restore (Rule 7.2); one to a date is given to a member with
                 no roster spot. A staffer's Discord-conduct suspension also paused their staff powers (Rule 7.7) */
              ||case when s.scope = 'staff' then ' Your staff duties and powers are restored.'
                     when s.mode = 'seasons' then ' You may sign up for a season again; a roster spot, seat, contract or sign-up you lost is restored only if the league office decides to.'
                     when s.mode = 'games' and exists (select 1 from public.roster_spots rs
                                                        where rs.profile_id = s.profile_id and rs.season_id = public.current_season_id())
                     then ' You may be dressed again from your club''s next game.'
                     else ' You may be signed by a club and scheduled again.' end
              ||case when s.scope = 'both'
                       or (s.scope = 'play' and coalesce(s.venue, 'ice') = 'discord'
                           and (select p.role::text from public.profiles p where p.id = s.profile_id) = 'staff')
                     then ' Your staff duties and powers are restored.' else '' end
              ||case when coalesce(s.venue, 'ice') = 'discord' and s.scope <> 'staff'
                     then ' Your timeout in the league Discord is cleared within minutes, and you may sign up and apply again.' else '' end
$n$,
    $n$           then 'It ended with Season '||r.until_season||' and stays on your record as served (Rule 7.2).'
           else 'It ended at 11:59 PM Eastern on its last day and stays on your record as served (Rule 7.2).' end
      /* v4.92 (review of v4.89, L5): what the end gives back follows the kind of suspension, as the lift notice does */
      ||case when r.scope = 'staff' then ' Your staff duties and powers are restored.'
             when r.mode = 'seasons' or r.grounds = 'departure' then ' You may sign up for a season again.'
             else ' You may be scheduled and play again.' end
      ||case when r.scope = 'both'
               or (r.scope = 'play' and coalesce(r.venue, 'ice') = 'discord'
                   and (select p.role::text from public.profiles p where p.id = r.profile_id) = 'staff')
             then ' Your staff duties and powers are restored.' else '' end
      ||case when coalesce(r.venue, 'ice') = 'discord' and r.scope <> 'staff'
             then ' Your timeout in the league Discord ends within minutes, and you may sign up and apply again (Rule 7.7).' else '' end,$n$,
    $n$    if v_team is not null and r.scope <> 'staff' then   /* v4.92: a staff-duties suspension never kept the player off the ice */$n$,
    $n$      ('season-status-flip', interval '1 hour'),
      ('suspension-served', interval '1 hour'),   -- v4.92: since v4.87 the only job that serves a suspension and tells the member
$n$,
    $n$
  -- 4b) (v4.92) jobs the database depends on that are MISSING or INACTIVE. Section 4 skips a job that is not in cron.job
  --     or not active, so unscheduling one raised no alert. season-status-flip starts seasons and opens sign-ups;
  --     suspension-served is the only thing that ends a suspension (v4.87).
  for v_stale in
    select * from (values ('season-status-flip', interval '1 hour'), ('suspension-served', interval '1 hour')) t(jobname, max_age)
  loop
    if not exists (select 1 from cron.job where jobname = v_stale.jobname and active) then
      v_marker := 'wd_cronmissing_'||v_stale.jobname;
      select nullif(value,'')::timestamptz into v_prev from public.app_config where key = v_marker;
      if v_prev is null or now() - v_prev > interval '6 hours' then
        v_msg := '⚠️ Database job missing: **'||v_stale.jobname||'** is not scheduled, or is switched off. Nothing else does its work.';
        perform public.notify_commissioners(null, 'flag', 'Database job missing: '||v_stale.jobname,
          'It is not scheduled, or is switched off, and nothing else does its work.', 'automations', null);
        if v_hook is not null then perform public.discord_http_post(url:=v_hook, headers:='{"Content-Type":"application/json"}'::jsonb,
          body:=jsonb_build_object('content', left(v_msg,1800))); end if;
        insert into public.app_config(key,value) values (v_marker, now()::text)
          on conflict (key) do update set value = excluded.value;
      end if;
    end if;
  end loop;

  -- 5) dead Discord webhooks$n$];
  v_def text; v_out text; i int; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_old, 1) <> array_length(v_new, 1) then
    raise exception 'v4.92: % functions, % anchors, % replacements', array_length(v_fn, 1), array_length(v_old, 1), array_length(v_new, 1);
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v4.92: anchor % in % matched % times', i, v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v4.92: % changed by more than patch %', v_fn[i], i; end if;
  end loop;
end
$patch$;

/* L4 and P5 (part): guard_case_fields, written whole (v4.89 made it; the appeal lock is kept word for word) */
create or replace function public.guard_case_fields() returns trigger
  language plpgsql security definer set search_path to '' as $fn$
begin
  if public.is_commissioner() or public.trusted_writer() or (select auth.uid()) is null then return new; end if;
  if (old.type = 'appeal' or new.type = 'appeal')
     and (new.type is distinct from old.type or new.profile_id is distinct from old.profile_id
          or new.route is distinct from old.route or new.suspension_id is distinct from old.suspension_id) then
    raise exception 'An appeal''s filer, suspension and route are fixed once it is filed (Rule 7.6). A commissioner can correct one.'
      using errcode = '42501';
  end if;
  /* v4.92 (review of v4.89, P5 and live-state 2): where a case goes is fixed once it is filed. Its route and club, and a
     retype into a kind a club's seats read (stats_correction, forfeit_appeal), are a commissioner's to correct: a staffer
     could retype a league case into a statistics correction on any club, which that club's seats then read */
  if new.route is distinct from old.route or new.team_id is distinct from old.team_id
     or (new.type is distinct from old.type and new.type in ('stats_correction', 'forfeit_appeal')) then
    raise exception 'Where a case goes, and its club, are fixed once it is filed. A commissioner can correct them.' using errcode = '42501';
  end if;
  /* v4.92 (review of v4.89, L4): anyone who is not office staff (a club's seats under ar_update's club clause, a member
     whose reply reopens their case) changes only a case's decision: its status, its answer and when it changed. A seat
     could set assigned_to and a backdated assigned_at on its club's trade request, which put it in the staff casework
     nudge and pinged whoever the seat chose; the type and filer lock of v4.89 is part of this */
  if not (public.is_staff() and not public.is_media_only_staff((select auth.uid())))
     and (to_jsonb(new) - 'status' - 'response' - 'updated_at') is distinct from (to_jsonb(old) - 'status' - 'response' - 'updated_at') then
    raise exception 'Only a case''s status and answer may be changed here; the rest is fixed once it is filed.' using errcode = '42501';
  end if;
  return new;
end $fn$;
revoke all on function public.guard_case_fields() from public, anon, authenticated;

/* L3: a case message's history follows the thread: staff read it only where can_see_request admits them (Rule 2.3) */
drop policy message_history_office_read on public.message_history;
create policy message_history_office_read on public.message_history for select to authenticated using (
  source <> 'direct'
  and (public.is_commissioner()
       or (public.is_staff()
           and (source <> 'action'
                or exists (select 1 from public.action_messages m where m.id = message_id and public.can_see_request(m.request_id))))));

do $check$
declare d text;
begin
  d := pg_get_functiondef('public.lift_suspension(uuid)'::regprocedure);
  if position('s.created_by = auth.uid() and' in d) > 0 or position('(s.mode = ''warning'' and s.created_by = auth.uid())' in d) > 0
     or (length(d) - length(replace(d, 'coalesce(s.created_by = auth.uid(), false)', ''))) / length('coalesce(s.created_by = auth.uid(), false)') <> 2 then
    raise exception 'v4.92 check: lift_suspension still has a NULL-unsafe created_by test';
  end if;
  if position('You may sign up for a season again; a roster spot, seat, contract or sign-up you lost' in d) = 0
     or position('that warning was already withdrawn' in d) = 0 then
    raise exception 'v4.92 check: lift_suspension wording';
  end if;
  d := pg_get_functiondef('public.mark_served_suspensions()'::regprocedure);
  if position('You may be scheduled and play again (Rule 7.2)' in d) > 0 or position('if v_team is not null and r.scope <> ''staff'' then' in d) = 0 then
    raise exception 'v4.92 check: mark_served_suspensions';
  end if;
  d := pg_get_functiondef('public.guard_case_fields()'::regprocedure);
  if position('- ''status'' - ''response'' - ''updated_at''' in d) = 0 or position('new.team_id is distinct from old.team_id' in d) = 0 then
    raise exception 'v4.92 check: guard_case_fields';
  end if;
  if position('can_see_request(m.request_id)' in (select pg_get_expr(polqual, polrelid) from pg_policy
       where polrelid = 'public.message_history'::regclass and polname = 'message_history_office_read')) = 0 then
    raise exception 'v4.92 check: message_history_office_read';
  end if;
  d := pg_get_functiondef('public.automation_watchdog()'::regprocedure);
  if position('(''suspension-served'', interval ''1 hour''),   -- v4.92' in d) = 0 or position('wd_cronmissing_' in d) = 0 then
    raise exception 'v4.92 check: automation_watchdog';
  end if;
end
$check$;
-- <<< record

do $r2$
declare k uuid := current_setting('rh.k'); m uuid := current_setting('rh.m'); s uuid := current_setting('rh.s'); a uuid := current_setting('rh.a');
  g uuid := current_setting('rh.g'); t uuid := current_setting('rh.t'); got text := ''; sid uuid; tr uuid; mid uuid; cid uuid; cmid uuid; n int; v text; e text;
begin
  begin   -- E1: a paragraph 5 warning (created_by NULL)
    insert into public.suspensions (profile_id, reason, mode, scope, venue, created_by) values (a, 'rehearsal warning', 'warning', 'play', 'ice', null) returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin perform public.lift_suspension(sid); got := got || 'E1 a plain staffer withdrew it';
    exception when others then got := got || 'E1 a plain staffer refused (' || (sqlerrm like 'Only a committee manager or a commissioner can lift%') || ')'; end;
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
    perform public.lift_suspension(sid);
    begin perform public.lift_suspension(sid); e := 'went through'; exception when others then e := sqlerrm; end;
    execute 'reset role';
    got := got || ', the committee manager withdrew it ' || (select status from public.suspensions where id = sid) || ', a second press: ' || e;
    insert into public.suspensions (profile_id, reason, mode, scope, venue, created_by) values (m, 'rehearsal warning', 'warning', 'play', 'ice', null) returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin perform public.lift_suspension(sid); got := got || ', own withdrawn'; exception when others then got := got || ', own refused (' || (sqlerrm like 'You can''t rule on yourself%') || ')'; end;
    execute 'reset role';
    insert into public.suspensions (profile_id, reason, mode, scope, venue, created_by) values (s, 'rehearsal warning', 'warning', 'play', 'ice', null) returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin perform public.lift_suspension(sid); got := got || ', a staffer''s withdrawn'; exception when others then got := got || ', a staffer''s refused (' || (sqlerrm like 'Only a commissioner can lift%') || ')'; end;
    execute 'reset role';
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' E1 ERR ' || sqlerrm; end if; end;

  begin   -- L4, P5 part and L3
    update public.teams set owner_profile_id = g where id = t;
    insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (a, 'trade_request', 'manager', t, 'Trade request', 'rehearsal') returning id into tr;
    insert into public.action_messages (request_id, author_id, body) values (tr, a, 'rehearsal message') returning id into mid;
    insert into public.message_history (source, message_id, kind, body, changed_by) values ('action', mid, 'edit', 'rehearsal old text', a);
    insert into public.action_requests (profile_id, type, route, subject, details) values (a, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal') returning id into cid;
    insert into public.action_messages (request_id, author_id, body) values (cid, a, 'rehearsal message') returning id into cmid;
    insert into public.message_history (source, message_id, kind, body, changed_by) values ('action', cmid, 'edit', 'rehearsal old text', a);
    perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin update public.action_requests set assigned_to = s, assigned_at = now() - interval '30 days' where id = tr; got := got || '; L4 the Owner set an assignee';
    exception when others then get stacked diagnostics e = returned_sqlstate; got := got || '; L4 the Owner''s assignee refused ' || e; end;
    begin update public.action_requests set subject = 'changed' where id = tr; got := got || ', rewrote the subject';
    exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', subject refused ' || e; end;
    update public.action_requests set status = 'resolved', response = 'The club has decided this request.', updated_at = now() where id = tr;
    get diagnostics n = row_count;
    got := got || ', the club still decides it ' || n;
    perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
    got := got || '; L3 a staffer reads the trade request history ' || (select count(*) from public.message_history where message_id = mid)
               || ' and the league case history ' || (select count(*) from public.message_history where message_id = cmid);
    begin update public.action_requests set type = 'stats_correction', team_id = t where id = cid; got := got || '; P5 a staffer retyped the case onto a club';
    exception when others then get stacked diagnostics e = returned_sqlstate; got := got || '; P5 retyping a league case onto a club refused ' || e; end;
    begin update public.action_requests set route = 'manager', team_id = t where id = cid; got := got || ', moved it';
    exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', moving it refused ' || e; end;
    perform public.assign_case(cid, s);
    got := got || ', a staffer still assigns it ' || ((select assigned_to from public.action_requests where id = cid) = s);
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
    got := got || '; the commissioner reads the trade request history ' || (select count(*) from public.message_history where message_id = mid);
    execute 'reset role';
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' L4 ERR ' || sqlerrm; end if; end;

  begin   -- L5: lift and served wording
    insert into public.suspensions (profile_id, reason, mode, until_season, scope, venue) values (a, 'rehearsal', 'seasons', 2, 'play', 'ice') returning id into sid;
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue) values (a, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice') returning id into tr;
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue) values (s, 'rehearsal', 'date', now() + interval '3 days', 'play', 'discord') returning id into cid;
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue) values (s, 'rehearsal', 'date', now() + interval '3 days', 'staff', 'ice') returning id into mid;
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    perform public.lift_suspension(sid);   -- issued today, so decided by vote (v4.69): a commissioner lifts it
    perform public.lift_suspension(cid);   -- a staffer's: only a commissioner
    perform public.lift_suspension(mid);
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
    perform public.lift_suspension(tr);
    execute 'reset role';
    got := got || '; L5 lifts: season-long ' || exists (select 1 from public.notifications where profile_id = a and title = 'Your suspension has been lifted'
               and body = 'The league office has lifted it. You may sign up for a season again; a roster spot, seat, contract or sign-up you lost is restored only if the league office decides to. It no longer appears on the public record (Rule 7.2).')
      || ', dated ' || exists (select 1 from public.notifications where profile_id = a and title = 'Your suspension has been lifted'
               and body = 'The league office has lifted it. You may be signed by a club and scheduled again. It no longer appears on the public record (Rule 7.2).')
      || ', a staffer''s Discord conduct ' || exists (select 1 from public.notifications where profile_id = s and title = 'Your suspension has been lifted'
               and body = 'The league office has lifted it. You may be signed by a club and scheduled again. Your staff duties and powers are restored. Your timeout in the league Discord is cleared within minutes, and you may sign up and apply again. It no longer appears on the public record (Rule 7.2).')
      || ', staff duties ' || exists (select 1 from public.notifications where profile_id = s and title = 'Your suspension has been lifted'
               and body = 'The league office has lifted it. Your staff duties and powers are restored. It no longer appears on the public record (Rule 7.2).')
      || ', none says dress ' || not exists (select 1 from public.notifications where profile_id in (a, s) and title = 'Your suspension has been lifted' and body like '%dressed again%');
    insert into public.suspensions (profile_id, reason, mode, until_season, scope, venue) values (a, 'rehearsal', 'seasons', 1, 'play', 'ice') returning id into sid;
    insert into public.suspensions (profile_id, reason, mode, until_season, scope, venue) values (s, 'rehearsal', 'seasons', 1, 'staff', 'ice') returning id into sid;
    perform public.mark_served_suspensions();
    got := got || '; served: season-long ' || exists (select 1 from public.notifications where profile_id = a and title = 'Your suspension is over'
               and body = 'It ended with Season 1 and stays on your record as served (Rule 7.2). You may sign up for a season again.')
      || ', staff duties ' || exists (select 1 from public.notifications where profile_id = s and title = 'Your suspension is over'
               and body = 'It ended with Season 1 and stays on your record as served (Rule 7.2). Your staff duties and powers are restored.');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' L5 ERR ' || sqlerrm; end if; end;

  begin   -- L7
    perform cron.alter_job(job_id := (select jobid from cron.job where jobname = 'suspension-served'), active := false);
    perform public.automation_watchdog();
    got := got || '; L7 with suspension-served off the commissioner is told ' || (select count(*) from public.notifications where profile_id = k and title = 'Database job missing: suspension-served');
    perform public.automation_watchdog();
    got := got || ', once in six hours ' || (select count(*) from public.notifications where profile_id = k and title = 'Database job missing: suspension-served');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' L7 ERR ' || sqlerrm; end if; end;

  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if got <> 'E1 a plain staffer refused (true), the committee manager withdrew it lifted, a second press: Nothing was withdrawn: that warning was already withdrawn. Reload the page., own refused (true), a staffer''s refused (true)'
      || '; L4 the Owner''s assignee refused 42501, subject refused 42501, the club still decides it 1; L3 a staffer reads the trade request history 0 and the league case history 1; P5 retyping a league case onto a club refused 42501, moving it refused 42501, a staffer still assigns it true; the commissioner reads the trade request history 1'
      || '; L5 lifts: season-long true, dated true, a staffer''s Discord conduct true, staff duties true, none says dress true; served: season-long true, staff duties true'
      || '; L7 with suspension-served off the commissioner is told 1, once in six hours 1' then
    raise exception 'R2: not as expected: %', got;
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 ' || got, true);
end $r2$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
