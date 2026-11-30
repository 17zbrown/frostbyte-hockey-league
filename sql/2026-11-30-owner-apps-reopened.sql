-- 2026-11-30: the three Season 2 owner applications the staff tally denied at the close go back to pending, for a
-- commissioner to decide. Commissioner, 2026-11-30 (asked whether the three auto-denied owner applications should go back
-- to pending): "Reopen all three".
--
-- What happened: at the Season 2 owner application close (2026-11-29 04:59 UTC) cron owner-app-resolve ran the v3.68 staff
-- tally and denied three owner applications at 05:00:00 UTC (each held five deny ballots of ten reviewers), and each
-- applicant got the "did not approve" site notice. The commissioner's ruling of the same day (v4.70,
-- sql/2026-11-30-owner-apps-commissioner-only-v470.sql) is that no owner application is decided automatically, so these
-- three go back before the commissioners. They are named by id and by the cron's stamp (status denied, decided_at
-- 2026-11-29 05:00:00.690105 UTC, decided_by null); their first picks are the Edmonton Oilers, Boston Bruins and Chicago
-- Blackhawks.
-- What changes: status 'pending', decided_at null. stamp_app_filed_at re-stamps filed_at (v4.22, "Fresh vote"): the old
-- ballots stay on the record, and the Staff Desk counts the ballots cast from now on (advice since v4.70). The commissioner
-- was told before answering that reopening restarts their vote.
-- on_owner_app_refiled is switched off for this one statement and back on in the same transaction (checked below): its
-- staff notice says the applicant "filed their owner application again", which none of them did.
-- Not changed: the three "did not approve" notices stay (history). Nothing new goes to the applicants, the staff or Discord.
-- Undo: each row is copied whole into admin_audit first (action 'owner_app_reopened', target 'owner_applications' and the
-- id, detail->'row'), so any of them can be put back as it was.
--
-- REHEARSAL on production, 2026-11-30, in one transaction ending in an uncaught raise (everything rolled back): "REHEARSAL
-- OK (rolled back): three reopened, owner applications pending now 12, pg_net queue +0, notifications +0, audit rows +3".
-- Run through the main session the same day (a data correction, no schema change; the trigger switch is undone in the
-- same transaction).

do $d$
declare r record; v_n int; v_all int := 0;
begin
  perform set_config('app.app_decide', 'on', true);   -- guard_app_decision and guard_owner_app_deadline: an office write
  alter table public.owner_applications disable trigger on_owner_app_refiled;
  for r in select a.id from public.owner_applications a
            where a.id in ('546ca4d0-3271-427f-9792-517d6a9370f3', 'b75a7447-f6a4-493e-a113-7496e8ba7046', '8b69604d-6c59-4d5d-ac94-517fb14ada39')
              and a.status = 'denied' and a.decided_at = '2026-11-29 05:00:00.690105+00' and a.decided_by is null
            order by a.id
  loop
    perform public.log_admin_action('owner_app_reopened', 'owner_applications', r.id::text,
      jsonb_build_object(
        'reason', 'Denied by the staff tally at the Season 2 close (2026-11-29 05:00 UTC) before the v4.70 ruling; reopened for a commissioner to decide, at the commissioner''s word (2026-11-30)',
        'row', (select to_jsonb(x) from public.owner_applications x where x.id = r.id)));
    update public.owner_applications set status = 'pending', decided_at = null, updated_at = now()
     where id = r.id and status = 'denied';
    get diagnostics v_n = row_count;
    if v_n <> 1 then raise exception 'expected to reopen owner application %, changed % rows', r.id, v_n; end if;
    v_all := v_all + 1;
  end loop;
  alter table public.owner_applications enable trigger on_owner_app_refiled;
  perform set_config('app.app_decide', 'off', true);
  if v_all <> 3 then raise exception 'expected exactly three auto-denied owner applications, found %', v_all; end if;
end $d$;

do $chk$
declare n int;
begin
  select count(*) into n from public.owner_applications
   where id in ('546ca4d0-3271-427f-9792-517d6a9370f3', 'b75a7447-f6a4-493e-a113-7496e8ba7046', '8b69604d-6c59-4d5d-ac94-517fb14ada39')
     and status = 'pending' and decided_at is null and filed_at > '2026-11-30';
  if n <> 3 then raise exception 'check: % of the three are pending with a fresh filed_at', n; end if;
  if (select tgenabled from pg_trigger where tgrelid = 'public.owner_applications'::regclass and tgname = 'on_owner_app_refiled') <> 'O' then
    raise exception 'check: on_owner_app_refiled is not back on';
  end if;
  select count(*) into n from public.admin_audit where action = 'owner_app_reopened'
     and target_id in ('546ca4d0-3271-427f-9792-517d6a9370f3', 'b75a7447-f6a4-493e-a113-7496e8ba7046', '8b69604d-6c59-4d5d-ac94-517fb14ada39')
     and detail->'row'->>'status' = 'denied';
  if n <> 3 then raise exception 'check: % backup rows in admin_audit, expected 3', n; end if;
end $chk$;

-- Applied 2026-11-30 14:53:49 UTC: the three are pending (Season 2 has twelve pending), filed_at re-stamped, decided_at
-- null, on_owner_app_refiled back on ('O'), three owner_app_reopened rows in admin_audit.
--
-- Then, at the commissioner's request the same day ("send each player a DM informing them that their application being
-- automatically denied was a bug and their application is still under review and that the owner group will be announced
-- by a commissioner on the announcement day"), one Discord DM each through the bot's discord_dms door (kind
-- owner_app_reopened). All three are linked and in the guild; the bot sent all three within three seconds, no send_error.
insert into public.discord_dms (profile_id, discord_id, kind, content)
select p.id, p.discord_id, 'owner_app_reopened',
  $m$Hi, this is the CGHL league office. Your Season 2 owner application was automatically marked as denied on November 29. That was a bug, not a decision: your application is still under review. The owner group will be announced by a commissioner on announcement day. Sorry for the confusion.$m$
from public.owner_applications a join public.profiles p on p.id = a.profile_id
where a.id in ('546ca4d0-3271-427f-9792-517d6a9370f3','b75a7447-f6a4-493e-a113-7496e8ba7046','8b69604d-6c59-4d5d-ac94-517fb14ada39')
  and a.status = 'pending' and p.discord_id is not null;
