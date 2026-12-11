-- Removes the v5.32 second-tagging network check (Rule 1.1) and everything it stored. Commissioner, 2026-12-10: "will it
-- be easy to turn off/remove if needed?"
--
-- To PAUSE instead (nothing recorded, nothing reported; the one-year deletions and the staff check keep running), use
-- the switch on the Control Center's System tab (network_check_switch, commissioners only), or run this one statement,
-- which does the same: it turns the switch off and clears the window start together:
--   update public.app_config set value = case key when 'network_check_enabled' then 'off' else '' end, updated_at = now() where key in ('network_check_enabled', 'network_check_since');
-- and to resume:
--   update public.app_config set value = 'on', updated_at = now() where key = 'network_check_enabled';
-- Switched on in the Control Center, the window opens at that moment; after this hand resume, the first run opens it.
-- Either way nothing signed in during the pause is ever recorded. Pause with this setting, never with the Cron switch in the Supabase dashboard (the watchdog reports a
-- switched-off network-check every six hours), and never by deleting the row (an unset switch means on). A hand edit of
-- the switch alone, off and on again between two runs, records as if it was never paused: clear the window start too.
--
-- To REMOVE: only on the commissioner's word. Apply this file as a migration (apply_migration, named
-- vNNN_remove_network_check) with a sql/ record of its own, then ship a version that takes the Privacy page paragraph,
-- the Control Center's switch (and its name from grant audit check 4b), grant audit checks 13 and 13b and the v5.32 test
-- back out (the sign-up form's line names no part of the check and may stay). Live data goes at once; the encrypted
-- nightly backups age out within 30 days. Messages already delivered (posts in #staff-notifications, commissioner site
-- notifications) stay where they were sent, and so do the switch's admin_audit rows (the audit log keeps every change),
-- still read by the commissioners alone: the admin_audit read policy and staff_activity() keep the v5.32 rule that hides
-- a row meant for the commissioners from staff (part 2b of the v5.32 record), and this file leaves it in place.
--
-- Every statement is safe to run twice. The block between [drop] and [/drop] is the only part a rehearsal cannot run
-- (execute_sql may not remove a table): the v5.32 rehearsal ran everything else and proved nothing depends on the table.
--
-- The order keeps the busy table for last: the job and its history first (cron.job_run_details is large and has no
-- index on command, so it is scanned before any league table is locked), season_registrations at the end. The trigger
-- drop takes an ACCESS EXCLUSIVE lock on season_registrations, which queues every reader behind it, so each lock waits
-- at most one second: run this at a quiet hour; a run that stops on a lock timeout changes nothing and can be run again.
-- network_marks has no foreign key, so nothing here locks profiles.

select set_config('lock_timeout', '1s', true);

-- 1) the job, and its run history (by command, so it works even if the job was already deleted in the dashboard). The
--    newest run id is kept first: a run pg_cron starts while this removal is open is newer, keeps its history row, and
--    stops the removal at the end (step 6), because that run could write its settings back after the commit
select set_config('network_check.runid', coalesce((select max(runid) from cron.job_run_details), 0)::text, true);
select cron.unschedule(jobid) from cron.job where jobname = 'network-check';
delete from cron.job_run_details
 where command = 'select public.network_check_sweep()' and runid <= current_setting('network_check.runid')::bigint;
do $h$
begin
  if exists (select 1 from cron.job where jobname = 'network-check') then raise exception 'removal: the job is still scheduled'; end if;
  if exists (select 1 from cron.job_run_details
              where command = 'select public.network_check_sweep()' and runid <= current_setting('network_check.runid')::bigint) then
    raise exception 'removal: the job history is still there';
  end if;
end
$h$;

-- 2) the watchdog lists (sections 4 and 4b), back to their text from before v5.32
do $rm$
declare
  a1 text := $a$select * from (values ('season-status-flip', interval '1 hour'), ('suspension-served', interval '1 hour')) t(jobname, max_age)$a$;
  b1 text := $b$select * from (values ('season-status-flip', interval '1 hour'), ('suspension-served', interval '1 hour'), ('network-check', interval '1 hour')) t(jobname, max_age)$b$;
  a2 text := E'      (''suspension-served'', interval ''1 hour''),   -- v4.92: since v4.87 the only job that serves a suspension and tells the member\n';
  b2 text := a2 || E'      (''network-check'', interval ''1 hour''),   -- v5.32: the second-tagging network check (Rule 1.1)\n';
  v_old text := pg_get_functiondef('public.automation_watchdog()'::regprocedure); v_new text; n1 int; n2 int;
begin
  n1 := (length(v_old) - length(replace(v_old, b1, ''))) / length(b1);
  n2 := (length(v_old) - length(replace(v_old, b2, ''))) / length(b2);
  if n1 > 1 or n2 > 1 then raise exception 'removal: a network-check watchdog entry appears more than once'; end if;
  if n1 + n2 > 0 then execute replace(replace(v_old, b1, a1), b2, a2); end if;
  v_new := pg_get_functiondef('public.automation_watchdog()'::regprocedure);
  if position('network-check' in v_new) > 0 then
    raise exception 'removal: automation_watchdog still names network-check (its text changed after v5.32; edit it by hand)';
  end if;
end
$rm$;

-- 3) the sweep, and the Control Center's switch
drop function if exists public.network_check_sweep();
drop function if exists public.network_check_switch(boolean);

-- 4) the key; the switch, the window start, the results and every alert throttle (the check's own, and the watchdog's
--    wd_cron_, wd_cronstale_, wd_cronmissing_ and wd_fail_ keys named after it); the pair claims, all four kinds
delete from vault.secrets where name = 'network_check_key';
delete from public.app_config
 where key in ('network_check_enabled', 'network_check_since', 'wd_network_check', 'wd_network_check_crowded',
               'rl_network-check_result', 'rl_network-check-signup_result')
    or key like 'wd\_%network-check%' escape '\';
delete from public.discord_post_log where kind in ('second_tag', 'second_tag_strong', 'second_tag_channel', 'second_tag_staffed');

-- 5) the sign-up capture (the trigger before the function it calls) and the network definition: the busy table, last
drop trigger if exists network_check_signup_trg on public.season_registrations;
drop function if exists public.network_check_signup();
drop function if exists public._network_mark(inet, text);

-- [drop]
drop table if exists public.network_marks;
do $t$ begin
  if to_regclass('public.network_marks') is not null then raise exception 'removal: network_marks is still there'; end if;
end $t$;
-- [/drop]

-- 6) nothing left (catalog reads, and the run ids newer than step 1 by their index: the history was proven gone there)
do $chk$
begin
  if exists (select 1 from cron.job_run_details
              where runid > current_setting('network_check.runid')::bigint and command = 'select public.network_check_sweep()') then
    raise exception 'removal: a network check run started during the removal; run this again';
  end if;
  if exists (select 1 from pg_trigger where tgname = 'network_check_signup_trg') then raise exception 'removal: the sign-up capture is still there'; end if;
  if to_regprocedure('public.network_check_sweep()') is not null or to_regprocedure('public.network_check_signup()') is not null
     or to_regprocedure('public._network_mark(inet, text)') is not null or to_regprocedure('public.network_check_switch(boolean)') is not null then
    raise exception 'removal: a network check function is still there';
  end if;
  if exists (select 1 from vault.secrets where name = 'network_check_key') then raise exception 'removal: the key is still in Vault'; end if;
  if exists (select 1 from public.app_config where key like '%network\_check%' escape '\' or key like '%network-check%') then
    raise exception 'removal: a network check setting is still in app_config';
  end if;
  if exists (select 1 from public.discord_post_log where kind in ('second_tag', 'second_tag_strong', 'second_tag_channel', 'second_tag_staffed')) then
    raise exception 'removal: pair claims are still in discord_post_log';
  end if;
  if position('network-check' in pg_get_functiondef('public.automation_watchdog()'::regprocedure)) > 0 then
    raise exception 'removal: automation_watchdog still names network-check';
  end if;
end
$chk$;
