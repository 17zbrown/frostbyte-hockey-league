-- v4.92 (2026-12-01): the loose ends a read-only review of v4.87 and v4.89 found in those releases.
--
-- Commissioner, 2026-12-01, asked whether to send the fixes that review confirmed: "Yes, send fixes". v4.91 shipped its two
-- privacy leaks; this is the rest of what concerns v4.87 and v4.89 (L items). Rule 7.1 paragraph 2 and the self-ruling
-- checks are HELD for the commissioner (whether to reword the rule or remove the checks), so every check stays as it is.
--
-- What changes, in the review's numbering:
--   L5  The notices say what an end or a lift gives back, by kind of suspension. mark_served_suspensions told every member
--       "You may be scheduled and play again", though a season-long suspension took the roster spot and sign-ups (Rule
--       7.2), a staff-duties one never barred play, and a Discord-conduct one also ends a timeout and the sign-up bar; its
--       club bell went out for a staff-duties suspension too. lift_suspension told a member whose season-long or dated
--       suspension was lifted that they "may be dressed again from your club's next game", true only for a suspension in
--       games of a rostered member; a staffer's Discord-conduct lift did not say their staff powers return (Rule 7.7); and
--       the second press on a withdrawn warning said it was "no longer on the record", though it stays there as withdrawn.
--   L6  (E1) Both created_by tests in lift_suspension were NULL-unsafe. The Rule 7.2 paragraph 5 warnings
--       check_suspended_appearances writes carry created_by NULL, so for them the v463 gate never refused any staffer and
--       v4.89's self and staff checks were skipped. Both tests now read coalesce(..., false). Swept every live function for
--       the pattern: guard_appeal_decider and discipline_from_case use it only to REFUSE the official who imposed a
--       suspension, where NULL rightly means nobody did, so they are unchanged. Latent: 0 such warnings today.
--   L4  ar_update's club clause let a club's seats write every column of their club's trade request: assigned_to and a
--       backdated assigned_at put it in the staff casework nudge and pinged whoever they chose. guard_case_fields now lets
--       anyone who is not office staff change only a case's status, answer and updated_at. (The nudge also skips any case
--       routed to a club: jobs/discord-scheduler.js, Edge redeploy.)
--   P5 (part) A case's route and club, and a retype into a kind a club reads (stats_correction, forfeit_appeal), are fixed
--       once filed for anyone but a commissioner: a staffer could retype a league case into a statistics correction on any
--       club, which that club's seats then read (moving its route to a club was already refused by ar_read on the new row).
--       Done here because it is the same guard; the rest of P5 ships in the next release.
--   L3  message_history_office_read gave every staffer the edit and delete history of a club's trade request thread; it now
--       admits staff to a case message's history only where can_see_request admits them to the thread (Rule 2.3).
--       Commissioners keep every row. Rule 1.3 paragraph 5 says so in the same change.
--   L7  automation_watchdog section 4 (jobs that stop firing) did not list suspension-served, the only server of
--       suspensions since v4.87, and it skips a job that is missing or inactive. Both are covered now: suspension-served is
--       listed, and a new section 4b alerts when a job the database depends on (season-status-flip, suspension-served) is
--       missing from cron.job or inactive.
-- Nothing here posts or DMs anyone at apply time; the watchdog's alerts go through its existing doors.
--
-- Applied as migration v492_loose_ends (2026-12-01); its self-checks passed and tools/sql/grant-audit.sql returned zero
-- rows.
-- Rehearsal: sql/2026-12-01-loose-ends-v492.rehearsal.sql.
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
