-- v4.89 (2026-12-01): the rest of the fixes a read-only review of v4.84 confirmed (v4.87 shipped its priority item, the
-- season flip). Commissioner, 2026-12-01: "Yes, send all fixes". (v4.88 was taken by a parallel session's private trade
-- block change, which touches none of the functions below.)
--
-- Database half, in the review's numbering:
--   A3  mark_served_suspensions told a member whose season-long suspension ended "It ended at 11:59 PM Eastern on its last
--       day", which is the wording for a suspension to a date; a season-long one ends with its season.
--   A3  lift_suspension: (a) the notice for an ordinary lift said "The suspension stays on your record as served", but the
--       row becomes status 'lifted' (served_at stays empty) and suspension_record hides lifted rows from everyone but the
--       member and the office; it now says it no longer appears on the public record, as the departure branch already did,
--       and it names what a lift restores (staff duties for a staff-duties suspension, the Discord timeout and sign-ups
--       for a Discord-conduct one). (b) The refusal on a second press said "Nothing was lifted - ..." for a warning too,
--       with a spaced hyphen; it now says which, without one. (c) A withdrawn warning is logged as warning_withdrawn,
--       mirroring _issue_suspension's warning_issued; the desk's Recent activity read every lift as "Suspension lifted".
--   A3  notify_suspension's v4.75 comment still said "the notice and the DM say so"; v4.84 removed the DM. The comment is
--       kept and a v4.89 note added (v4.86, which patched this function for the appeal ruling, has landed).
--   B7  lift_suspension was the one discipline door with no self check (not from v4.84; it came with v463's committee
--       manager clause): a committee manager serving an on-ice suspension keeps their seat's power and could lift their
--       own suspension, or one a commissioner imposed on a staff member. It now makes extend_suspension's two checks for
--       anyone but a commissioner (Rule 7.1). A staff member still withdraws a warning they gave.
--   B4  Nothing locked an appeal after filing (link_appeal is BEFORE INSERT only): a club seat holder could turn their
--       club's manager-routed case into an appeal of any member's suspension (blocking the real one, since each
--       suspension is appealed once), and a staffer could re-route an appeal to a club. A new BEFORE UPDATE trigger,
--       guard_case_fields, fixes an appeal's type, filer, route and suspension once filed, and fixes every case's type
--       and filer for anyone who is not office staff (the club clause of ar_update), as guard_forfeit_appeal does for its
--       own type. Commissioners, the service role and database jobs (no API caller) pass. Status, response and
--       assignment changes are untouched.
--   B5  ar_insert checks only profile_id, so a member could file a case already marked claimed by any staffer (skipping
--       assign_case's staff-only rule) and backdated; the daily casework nudge then posted its member-written subject with
--       role mentions parsed. A new BEFORE INSERT trigger, guard_case_insert, clears assigned_to and assigned_at and sets
--       created_at to now() unless the filer is office staff. (The nudge's ping is fixed in jobs/discord-scheduler.js.)
--   B6  can_see_request (the gate on a case's conversation, action_messages) let any staffer in, media-only staff
--       included, while ar_read keeps a club's trade request (route 'manager', Rule 2.3) from staff. It now matches ar_read.
--   B8  The flood guard fires before link_appeal and refused any filing from a member with five open requests, appeals
--       included, though a member has no way to close their own requests. An appeal of a suspension that has not been
--       appealed now passes the open-request cap (link_appeal allows one per suspension); the ten-minute rate check still
--       applies to it. A general appeal with no suspension to link stays under the cap, so the type alone opens nothing.
--       The rulebook states no cap, so no rule changes for this.
-- Nothing here posts to Discord or DMs anyone. Rule 7.2 paragraph 6 is narrowed in the rulebook (an expulsion is shown at
-- sign-in), in the same change.
--
-- Applied as migration v489_staff_desk_guards (2026-12-01); its self-checks passed and tools/sql/grant-audit.sql returned
-- zero rows. Rehearsal: sql/2026-12-01-staff-desk-guards-v489.rehearsal.sql.
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R0
-- before: staffer reads a trade request thread true; the seated Owner turned it into an appeal 1; a member filed it
-- assigned true and backdated true; the committee manager lifted their own suspension lifted; with five open the appeal was
-- refused: You already have 5 open requests with th; R1 record ran; R2 B6 trade request thread: staffer false, commissioner
-- true, filer true, club Owner true; B4 forging an appeal refused 42501, rewriting the filer refused 42501, re-routing the
-- appeal refused 42501, assign_case on it still works true; B5 member filing assigned false, backdated false, staff filing
-- keeps its assignee true; B7 own lift refused: You can't rule on yourself. A commissioner has to.; a staffer's refused:
-- Only a commissioner can lift a suspension of a member of lea; the commissioner lifted it lifted; a member's lifted, told
-- it leaves the public record, a Discord-conduct one names the timeout; the giver withdrew the warning, logged
-- warning_withdrawn true, a second press says: Nothing was withdrawn: that warning is no longer on the record. Reload the
-- page.; B8 a sixth complaint refused (true), the appeal went in linked true, a general appeal refused by the cap (true); A3
-- served notice: It ended with Season 1 and stays on your record as served. You may be scheduled and play again (Rule
-- 7.2).". Earlier runs: two stopped at the record's own checks (the function list had one entry too many; the self-check
-- looked for the message with a single quote where the source doubles it), both fixed here; one passed with this same
-- result under the number v4.88, which a parallel session then took, so the record was renumbered and run again.
-- Afterwards production still had the old lift_suspension, no ab_guard_case trigger, no rehearsal suspension or case, and
-- no seated Owner: nothing stuck.

do $patch$
declare
  v_fn text[] := array['public.mark_served_suspensions()',
                       'public.lift_suspension(uuid)', 'public.lift_suspension(uuid)', 'public.lift_suspension(uuid)',
                       'public.notify_suspension()', 'public.can_see_request(uuid)', 'public.guard_action_request_flood()'];
  v_old text[] := array[
    $o$      'It ended at 11:59 PM Eastern on its last day and stays on your record as served. You may be scheduled and play again (Rule 7.2).',$o$,
    $o$  update public.suspensions set status='lifted', lifted_at=now() where id=p_id and status='active';$o$,
    $o$  if n <> 1 then raise exception 'Nothing was lifted - that suspension is not active any more. Reload the page.'; end if;$o$,
    $o$         else 'The league office has lifted it. You may be dressed again from your club''s next game. '||
              'The suspension stays on your record as served (Chapter 7).' end, 'rulebook', null);
  perform public.log_admin_action('suspension_lifted','suspension',p_id::text,$o$,
    $o$, and the notice and the DM say so */$o$,
    $o$      or public.is_staff()
$o$,
    $o$  if v_open >= 5 then$o$];
  v_new text[] := array[
    $n$      case when r.mode = 'seasons'   /* v4.89: a season-long suspension ends with its season, not at 11:59 PM on a day */
           then 'It ended with Season '||r.until_season||' and stays on your record as served. You may be scheduled and play again (Rule 7.2).'
           else 'It ended at 11:59 PM Eastern on its last day and stays on your record as served. You may be scheduled and play again (Rule 7.2).' end,$n$,
    $n$  /* v4.89 (review of v4.84, item B7): Rule 7.1, no official rules on a matter that involves them. extend_suspension's
     two checks: nobody but a commissioner lifts their own suspension or one on a member of league staff or a commissioner.
     A staff member withdrawing a warning they gave passed the check above and keeps that power. */
  if not public.is_commissioner() and not (s.mode = 'warning' and s.created_by = auth.uid()) then
    if s.profile_id = auth.uid() then raise exception 'You can''t rule on yourself. A commissioner has to.'; end if;
    if (select p.role::text from public.profiles p where p.id = s.profile_id) in ('staff', 'commissioner') then
      raise exception 'Only a commissioner can lift a suspension of a member of league staff or a commissioner (Rule 7.1).';
    end if;
  end if;
  update public.suspensions set status='lifted', lifted_at=now() where id=p_id and status='active';$n$,
    $n$  if n <> 1 then   /* v4.89: says which it was, and no spaced hyphen */
    raise exception '%', case when s.mode = 'warning' then 'Nothing was withdrawn: that warning is no longer on the record. Reload the page.'
                              else 'Nothing was lifted: that suspension is not active any more. Reload the page.' end;
  end if;$n$,
    $n$         else 'The league office has lifted it.'   /* v4.89: a lifted row is not served and leaves the public record */
              ||case when s.scope = 'staff' then ' Your staff duties and powers are restored.'
                     else ' You may be dressed again from your club''s next game.'
                          ||case when s.scope = 'both' then ' Your staff duties and powers are restored.' else '' end
                          ||case when coalesce(s.venue, 'ice') = 'discord'
                                 then ' Your timeout in the league Discord is cleared within minutes, and you may sign up and apply again.' else '' end end
              ||' It no longer appears on the public record (Rule 7.2).' end, 'rulebook', null);
  /* v4.89: a withdrawn warning is logged as one, as _issue_suspension logs warning_issued */
  perform public.log_admin_action(case when s.mode = 'warning' then 'warning_withdrawn' else 'suspension_lifted' end,'suspension',p_id::text,$n$,
    $n$, and the notice and the DM say so; v4.89: v4.84 removed the DM, so the notice alone says it */$n$,
    $n$      /* v4.89 (review of v4.84, item B6): staff as ar_read lets them in, so a club's trade request (route 'manager',
         Rule 2.3) stays out of the office and media-only staff read no case */
      or (coalesce(r.route, '') <> 'manager' and public.is_staff() and not public.is_media_only_staff((select auth.uid())))
$n$,
    $n$  /* v4.89 (review of v4.84, item B8): an appeal of a suspension not yet appealed passes the open-request cap. A member
     has no way to close their own requests, and link_appeal (which runs after this) allows one appeal per suspension; the
     ten-minute rate check below still applies. A general appeal with no suspension to link stays under the cap. */
  if v_open >= 5 and not (new.type = 'appeal' and exists (
       select 1 from public.suspensions x
        where x.profile_id = new.profile_id and x.status <> 'lifted'
          and (new.suspension_id is null or x.id = new.suspension_id)
          and not exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = x.id))) then$n$];
  v_def text; v_out text; i int; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_old, 1) <> array_length(v_new, 1) then
    raise exception 'v4.89: % functions, % anchors, % replacements', array_length(v_fn, 1), array_length(v_old, 1), array_length(v_new, 1);
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v4.89: anchor % in % matched % times', i, v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v4.89: % changed by more than patch %', v_fn[i], i; end if;
  end loop;
end
$patch$;

/* B4: an appeal's type, filer, route and suspension are fixed once it is filed; every case's type and filer are fixed for
   anyone who is not office staff. Commissioners, the service role and database jobs (no API caller) pass. */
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
  if (new.type is distinct from old.type or new.profile_id is distinct from old.profile_id)
     and not (public.is_staff() and not public.is_media_only_staff((select auth.uid()))) then
    raise exception 'A case''s type and the member who filed it are fixed once it is filed.' using errcode = '42501';
  end if;
  return new;
end $fn$;
revoke all on function public.guard_case_fields() from public, anon, authenticated;
drop trigger if exists ab_guard_case_fields on public.action_requests;
create trigger ab_guard_case_fields before update on public.action_requests
  for each row execute function public.guard_case_fields();

/* B5: a case is filed unclaimed and dated now, unless office staff file it (assign_case is the door that claims one) */
create or replace function public.guard_case_insert() returns trigger
  language plpgsql security definer set search_path to '' as $fn$
begin
  if public.is_commissioner() or public.trusted_writer() or (select auth.uid()) is null
     or (public.is_staff() and not public.is_media_only_staff((select auth.uid()))) then
    return new;
  end if;
  new.assigned_to := null;
  new.assigned_at := null;
  new.created_at := now();
  return new;
end $fn$;
revoke all on function public.guard_case_insert() from public, anon, authenticated;
drop trigger if exists ab_guard_case_insert on public.action_requests;
create trigger ab_guard_case_insert before insert on public.action_requests
  for each row execute function public.guard_case_insert();

do $check$
declare d text;
begin
  d := pg_get_functiondef('public.mark_served_suspensions()'::regprocedure);
  if position('It ended with Season ' in d) = 0 then raise exception 'v4.89 check: mark_served_suspensions'; end if;
  d := pg_get_functiondef('public.lift_suspension(uuid)'::regprocedure);
  /* the function's source holds the message as a literal, so its quote is doubled there */
  if position('You can''''t rule on yourself. A commissioner has to.' in d) = 0 or position('stays on your record as served' in d) > 0
     or position('Nothing was lifted - ' in d) > 0 or position('''warning_withdrawn''' in d) = 0 then
    raise exception 'v4.89 check: lift_suspension';
  end if;
  if position('v4.89: v4.84 removed the DM' in pg_get_functiondef('public.notify_suspension()'::regprocedure)) = 0 then
    raise exception 'v4.89 check: notify_suspension comment';
  end if;
  d := pg_get_functiondef('public.can_see_request(uuid)'::regprocedure);
  if position('or public.is_staff()' in d) > 0 or position('is_media_only_staff' in d) = 0 then raise exception 'v4.89 check: can_see_request'; end if;
  if position('new.type = ''appeal'' and exists' in pg_get_functiondef('public.guard_action_request_flood()'::regprocedure)) = 0 then
    raise exception 'v4.89 check: guard_action_request_flood';
  end if;
  if (select count(*) from pg_trigger where tgrelid = 'public.action_requests'::regclass
       and tgname in ('ab_guard_case_fields', 'ab_guard_case_insert') and tgenabled = 'O') <> 2 then
    raise exception 'v4.89 check: the two case guards are not both on';
  end if;
  if has_function_privilege('authenticated', 'public.guard_case_fields()', 'EXECUTE') or has_function_privilege('anon', 'public.guard_case_insert()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.guard_case_insert()', 'EXECUTE') or has_function_privilege('anon', 'public.guard_case_fields()', 'EXECUTE') then
    raise exception 'v4.89 check: a case guard is executable by an API role';
  end if;
end
$check$;
