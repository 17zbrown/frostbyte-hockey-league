-- v6.19 (2026-12-27): a General Manager or Assistant GM nominee accepts or declines before the vote (Rule 2.6).
--
-- Commissioner, 2026-12-27: "Add in a extra request when an owner nominates a player to become part of the team's
-- management where a request is sent to the requestee to accept or deny the request before it goes to the staff desk for a
-- final vote. We had some issues where owners nominated players who were not wanting to be a part of management and were
-- approved."
--
-- Before: an Owner's nomination was filed as pending, which is what the Staff Desk, the ballots and the majority tally
-- read, so the vote opened at once. The nominee was told of it and had no answer to give.
--
-- What this record does:
--   1. public.management_applications.status gains asked (waiting for the nominee) and declined (the nominee said no), and
--      the table gains nominee_answered_at. pending keeps its meaning, waiting for the vote, so nothing that reads it
--      changes: the desk, the ballots, resolve_application_if_ready, resolve_all_pending_applications,
--      apply_application_decision, the casework reminder.
--   2. guard_mgmt_nominee (before insert) files every nomination as asked, whatever status the row was sent with. The
--      league office's own appointment stays pending and is applied as it is filed, as since v3.79 (Rule 2.6): it has no
--      vote, so it has no question before the vote.
--   3. notify_mgmt_application (after insert) tells the nominee alone. The staff and the commissioners are told when the
--      nominee accepts.
--   4. public.mgmt_nomination_answer(p_id, p_accept) is new, the nominee's own door. Accept makes the nomination pending
--      and tells the voters and the Owner. Decline makes it declined and tells the Owner. The question has no deadline, so
--      Accept asks again what the filing asked: the Owner who filed it still owns the club, the nominee may still take the
--      seat (_mgmt_nominee_seat_block), and the two guards that read a row becoming pending (a ban from club management, a
--      suspension that bars a filing) run on the update.
--   5. guard_mgmt_app keeps nominee_answered_at out of a direct update, beside the other columns only the league writes.
--   6. A nomination still being asked closes where a pending one did: a ban from club management withdraws it
--      (_ban_from_management), and a suspension or ban removes it (_remove_open_filings).
-- The Owner may withdraw a nomination at any time before the vote decides it, asked or pending (unchanged).
-- office_delete_member is unchanged: it stops at a nomination before the vote, which the staff can decide. One still
-- being asked has nothing for them to decide, and it is erased with the member like their other rows.
-- Notices on the site only. No Discord post and no direct message is added. bot/staff-alerts.mjs announces a nomination
-- to the staff channel when the nominee accepts, in the same release.
--
-- Undo: put back the five bodies (md5 below), drop the function, set asked rows to withdrawn and declined rows to denied,
-- then put back the check. The column can stay.
-- Test: tools/nominee-answers-v619.test.cjs.
--
-- REHEARSED 2026-12-27 on production in one transaction that ended with an uncaught raise (154 ms). A read afterwards found
-- no column, no function and no notice left behind. Two clubs with an open Assistant GM seat were used:
--   T1  the Owner's insert, sent as pending with an answer time of its own: filed as asked, no answer time. One notice, to
--       the nominee.
--   T2  the Owner then wrote pending and an answer time directly: still asked, no answer time.
--   T3  the Owner, another member and a commissioner were each refused (42501), a guest by the grant.
--   T4  resolve_all_pending_applications() left it asked.
--   T5  the nominee read their own row and accepted: pending, stamped. Notices to the eight voters and the Owner.
--   T6  a second answer was refused. Discord posts 0, direct messages 0, club room notices 0.
--   T7  five approvals, each voter as themselves: approved and seated.
--   T8  another nominee declined: declined, the Owner told, a second answer refused.
--   T9  nominated again (asked) and withdrawn by the Owner: Accept refused.
--   T10 a filing bar removed one still asked. Under a club management ban Accept was refused and Decline worked, and the
--       ban itself withdrew one still asked.
--   T11 with the Owner who filed it gone, Accept was refused and Decline worked.
--   T12 a commissioner's appointment was approved as it was filed, with no answer time, and seated.
--   The seat check's other two refusals (a nominee off the club's active roster, a nominee who is now league staff) were
--   read on production with a plain select.
-- APPLIED 2026-12-27 as migration v619_nominee_answers (about 4:29 PM ET). The closing self-checks passed.

set local lock_timeout = '2s';

/* a nomination already before the vote was filed under the old rule, so its nominee was never asked: stop and look */
do $before$
begin
  if exists (select 1 from public.management_applications where status = 'pending') then
    raise exception 'v6.19: a nomination is before the vote already. Decide it, or ask its nominee, then apply this record';
  end if;
end $before$;

-- 1) the two states and the answer's time
alter table public.management_applications
  add column nominee_answered_at timestamptz,
  drop constraint management_applications_status_check,
  add constraint management_applications_status_check
    check (status in ('asked', 'pending', 'approved', 'denied', 'declined', 'withdrawn'));
comment on column public.management_applications.nominee_answered_at is
  'v6.19: when the nominee accepted or declined (mgmt_nomination_answer). Null while asked, on an appointment by the league office and on every nomination filed before v6.19.';

-- 2, 5 and 6) four swaps, each by exact text that must match once
do $patch$
declare r record; v_def text; n int;
begin
  for r in select * from (values
    ('public.guard_mgmt_nominee()', '585fd6b2873be0a192d385a484185197',
     $o$
  select id, number, format into v_sid, v_snum, v_fmt from public.seasons where id = public.current_season_id();$o$,
     $n$
  /* v6.19 (commissioner, 2026-12-27; Rule 2.6): an Owner's nomination waits for the nominee's answer (asked) and reaches
     the vote (pending) only through mgmt_nomination_answer. The league office's own appointment is applied as it is filed
     (notify_mgmt_application), so it stays pending. The status and the answer time the row was sent with are never read */
  new.status := case when public.is_commissioner() and new.submitted_by = auth.uid() then 'pending' else 'asked' end;
  new.nominee_answered_at := null;
  select id, number, format into v_sid, v_snum, v_fmt from public.seasons where id = public.current_season_id();$n$),
    ('public.guard_mgmt_app()', '5d9bdac3d3b8312585e2b44381843494',
     $o$
  new.decided_at   := old.decided_at;$o$,
     $n$
  new.decided_at   := old.decided_at;
  new.nominee_answered_at := old.nominee_answered_at;   -- v6.19: mgmt_nomination_answer alone writes it$n$),
    ('public._remove_open_filings(uuid,text)', '070fbd30897380de140ac3b0d6bb47fb',
     $o$where a.nominee_id = p_profile and a.status = 'pending'$o$,
     $n$where a.nominee_id = p_profile and a.status in ('asked', 'pending')$n$),
    ('public._ban_from_management(uuid,text,uuid,uuid)', '917842dad82d7f63f546a5d2c6982365',
     $o$where status = 'pending' and coalesce(nominee_id, submitted_by) = p_profile;$o$,
     $n$where status in ('asked', 'pending') and coalesce(nominee_id, submitted_by) = p_profile;$n$)) v(fn, h, old_text, new_text)
  loop
    if (select md5(p.prosrc) from pg_proc p where p.oid = r.fn::regprocedure) is distinct from r.h then
      raise exception 'v6.19: % is not the definition this record was written against (read 2026-12-27)', r.fn;
    end if;
    v_def := pg_get_functiondef(r.fn::regprocedure);
    n := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);
    if n <> 1 then raise exception 'v6.19: the anchor in % matched % times', r.fn, n; end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.notify_mgmt_application()'::regprocedure)
     is distinct from '039bab850301164c1d27acf152351d4d' then
    raise exception 'v6.19: notify_mgmt_application is not the definition this record was written against (read 2026-12-27)';
  end if;
end $patch$;

-- 3) the filing tells the nominee alone
create or replace function public.notify_mgmt_application() returns trigger
  language plpgsql security definer set search_path to '' as $function$
declare v_owner text; v_club text; v_role text; v_status text; v_block text;
begin
  /* v3.79: a nomination the league office makes takes effect at once (no reviewers' vote, Rule 2.6). If the seat
     cannot be filled the insert is refused with the reason, so nothing waits on a vote that could not apply it. */
  if public.is_commissioner() and new.submitted_by = auth.uid() then
    perform public.apply_application_decision('management', new.id, true);
    select status, seat_block into v_status, v_block from public.management_applications where id = new.id;
    if v_status is distinct from 'approved' then
      raise exception '%', coalesce(v_block, 'The appointment could not be applied.') using errcode = 'check_violation';
    end if;
    return new;
  end if;
  /* v6.19 (commissioner, 2026-12-27: "a request is sent to the requestee to accept or deny the request before it goes to
     the staff desk for a final vote"): the nominee alone is told. Every voter is told when the nominee accepts
     (mgmt_nomination_answer). The link opens the member's Inbox, where the answer is given (js/core.js S2.notifRoute) */
  select coalesce(nullif(p.gamertag, ''), 'An Owner') into v_owner from public.profiles p where p.id = new.submitted_by;
  select t.city || ' ' || t.name into v_club from public.teams t where t.id = new.team_id;
  v_role := case new.role when 'gm' then 'General Manager' else 'Assistant GM' end;
  perform public.create_notification(new.nominee_id, 'app', 'Accept or decline your nomination',
    v_owner || ' nominated you as ' || v_role || ' of the ' || coalesce(v_club, 'club')
      || '. Accept or decline at the top of your Inbox. The league office votes on it only if you accept (Rule 2.6).',
    'hub', 'nomination');
  return new;
end $function$;

-- 4) the nominee's answer
create or replace function public.mgmt_nomination_answer(p_id uuid, p_accept boolean) returns jsonb
  language plpgsql security definer set search_path to '' as $function$
/* v6.19 (commissioner, 2026-12-27: "a request is sent to the requestee to accept or deny the request before it goes to the
   staff desk for a final vote"; Rule 2.6). The nominee's own door, and the only way a nomination reaches the vote. Accept
   makes it pending, which is what the desk, the ballots and the tally read, and tells the voters and the Owner. Decline
   closes it and tells the Owner. */
declare
  a public.management_applications;
  v_uid uuid := auth.uid();
  v_state text := case when p_accept then 'pending' else 'declined' end;
  v_why text; v_owner text; v_nom text; v_club text; v_role text; s uuid;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if p_accept is null then raise exception 'Accept the nomination or decline it.' using errcode = '22023'; end if;
  select * into a from public.management_applications where id = p_id for update;
  if a.id is null or a.nominee_id is distinct from v_uid then
    raise exception 'Only the nominated member accepts or declines a nomination (Rule 2.6).' using errcode = '42501';
  end if;
  if a.status <> 'asked' then
    raise exception '%', case a.status
      when 'pending' then 'You already accepted this nomination. The league office is voting on it.'
      when 'declined' then 'You already declined this nomination.'
      when 'withdrawn' then 'This nomination was withdrawn, so there is nothing to answer.'
      else 'The league office already decided this nomination.' end using errcode = 'check_violation';
  end if;
  if p_accept then
    /* the question has no deadline, so what was true at the filing is asked again before the staff are */
    if not exists (select 1 from public.teams t where t.id = a.team_id and t.owner_profile_id = a.submitted_by) then
      raise exception 'The Owner who nominated you no longer owns the club, so this nomination can only be declined (Rule 2.6).'
        using errcode = 'check_violation';
    end if;
    v_why := public._mgmt_nominee_seat_block(a.team_id, a.role, v_uid)->>'why';
    if v_why is not null then raise exception '%', v_why using errcode = 'check_violation'; end if;
  end if;

  perform set_config('app.app_decide', 'on', true);   -- guard_mgmt_app lets the status move only under this flag
  update public.management_applications
     set status = v_state, nominee_answered_at = now(), updated_at = now()
   where id = a.id;
  perform set_config('app.app_decide', 'off', true);

  select coalesce(nullif(p.gamertag, ''), 'An Owner') into v_owner from public.profiles p where p.id = a.submitted_by;
  select coalesce(nullif(p.gamertag, ''), 'The nominee') into v_nom from public.profiles p where p.id = v_uid;
  select t.city || ' ' || t.name into v_club from public.teams t where t.id = a.team_id;
  v_role := case a.role when 'gm' then 'General Manager' else 'Assistant GM' end;
  if p_accept then
    /* the notice the filing sent until v6.19, to the same people: every voter (is_staff_voter, v4.59) but these two */
    for s in select p.id from public.profiles p
              where p.role in ('staff', 'commissioner') and public.is_staff_voter(p.id) and p.id not in (a.submitted_by, v_uid)
    loop
      perform public.create_notification(s, 'app', 'New ' || v_role || ' nomination',
        v_owner || ' nominated ' || v_nom || ' as ' || v_role || ' of the ' || coalesce(v_club, 'club')
          || ', and ' || v_nom || ' accepted. It is ready for your vote.',
        'application', 'id=' || a.id::text || '&type=management');
    end loop;
    perform public.create_notification(a.submitted_by, 'app', v_nom || ' accepted your nomination',
      v_nom || ' accepted the nomination as ' || v_role || '. The league office now votes on it (Rule 2.6).', 'manager', 'management');
  else
    perform public.create_notification(a.submitted_by, 'app', v_nom || ' declined your nomination',
      v_nom || ' declined the nomination as ' || v_role || ', so it is closed. You may nominate someone else (Rule 2.6).', 'manager', 'management');
  end if;
  return jsonb_build_object('id', a.id, 'status', v_state);
end $function$;
revoke all on function public.mgmt_nomination_answer(uuid, boolean) from public, anon, authenticated;
grant execute on function public.mgmt_nomination_answer(uuid, boolean) to authenticated;

-- the record checks itself
do $after$
declare v text;
begin
  if has_function_privilege('anon', 'public.mgmt_nomination_answer(uuid,boolean)', 'execute')
     or not has_function_privilege('authenticated', 'public.mgmt_nomination_answer(uuid,boolean)', 'execute') then
    raise exception 'v6.19: mgmt_nomination_answer is not open to signed-in members alone';
  end if;
  v := pg_get_constraintdef((select oid from pg_constraint where conrelid = 'public.management_applications'::regclass
                              and conname = 'management_applications_status_check'));
  if v !~ 'asked' or v !~ 'declined' then raise exception 'v6.19: the status check does not hold the two new states: %', v; end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in ('_remove_open_filings', '_ban_from_management')
         and p.prosrc like '%in (''asked'', ''pending'')%') <> 2 then
    raise exception 'v6.19: a ban or a suspension does not close a nomination still being asked';
  end if;
  if (select p.prosrc from pg_proc p where p.oid = 'public.guard_mgmt_nominee()'::regprocedure) !~ 'else ''asked'' end;' then
    raise exception 'v6.19: a nomination is not filed as asked';
  end if;
end $after$;
