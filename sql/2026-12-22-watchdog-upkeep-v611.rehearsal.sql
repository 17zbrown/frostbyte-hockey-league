-- REHEARSAL for v6.11 (sql/2026-12-22-watchdog-upkeep-v611.sql) on the live database. Run this whole file as ONE
-- execute_sql call: one call is one transaction, and the closing uncaught raise rolls all of it back. There is no
-- transaction statement here and no handler in the record's own blocks or in the probe block, so nothing before the
-- raise can commit. (The only handlers in this file are inside the function text the rows carry.) pg_net is
-- transactional, so the ops posts, the bells and the #transactions post the probes cause are never sent or written.
-- No table lock is taken: the record replaces function bodies only. The probes write a few app_config rows, one
-- transactions row, one cron.job row and one cron.job switch, and the rollback gives all of them back.
-- Expected result: ERROR "REHEARSAL OK: T1 ... T8 ...". Any other error names the row or the probe that failed.
-- Written offline (no production access). RUN by the main session on 2026-12-22, about 4:03 PM ET: the first run
-- stopped at the notify_discord_transaction rows (they were in the wrong order, see the record's header) and changed
-- nothing. With the two rows swapped the second run ended in "REHEARSAL OK", every probe T1 to T8 held, and the
-- bodies hash was a22ebda83804ce70ef6b2201bffa27b8. The record's header carries the full result.
-- v6.11 (2026-12-22): watchdog upkeep. The automation watchdog learns the eight jobs it never watched and says so when
-- its list and the schedule stop agreeing, a failed run is no longer lost behind the next clean one, every database
-- heartbeat shows its true age on the System tab, and #transactions stops turning pieces of words into mentions.
-- From the full audit of 2026-12-22, areas automations and discordsql.
--
-- Commissioner, 2026-12-22: "This needs to be a full audit to ensure everything is as close to perfect as possible. Make
-- any changes you need without asking unless it is a large scale change, addition, or reduction." and "I am not a fan
-- of automated messages with too many words or AI sounding dialouge. I dont like "-" or ";" in my sentences as it make
-- it feel like AI."
--
-- What this record does: 25 text swaps in 16 functions. Each swap is made by exact text in the live definition
-- (pg_get_functiondef) and must match exactly once, or the record stops and nothing is changed. CREATE OR REPLACE keeps
-- every function's grants, owner, SECURITY DEFINER and search_path, and the closing self-check compares all of them with
-- a copy taken before the first swap. No table is altered and no table lock is taken: replacing a function blocks no
-- caller (the rehearsal-lock trap of 2026-12-17). The two temporary tables are dropped at commit.
--
-- Each row carries one tag in its "why" column:
--   list (4)        automations-3, in automation_watchdog. Section 4 (jobs that stopped firing) is a list kept by hand,
--                   and eight scheduled jobs were never put on it: flush-mgmt-moves, club-season-close,
--                   availability-nudge, night-recap, owner-app-resolve, owner-decision-watch, cron-history-purge and
--                   member-deletions-purge. Each joins it with the limit the list already gives a job on the same
--                   schedule: one hour for a job that runs every 15 minutes or more often, 26 hours for a daily job.
--                   The one hourly job gets three hours. No cron string is parsed.
--                   A new section 4c keeps the list honest. It raises one alert, once a day at most (marker
--                   wd_cronlist_alerted), when an active job in cron.job is on neither the list nor a short ignore
--                   list written beside the check, or when a listed job that the check has seen running is missing or
--                   switched off. The ignore list holds one name, automation-watchdog: the watchdog cannot report
--                   its own silence. The check reads the list from section 4's own loop, so there is still one list.
--                   The names it has seen running are kept in app_config wd_cronlist_seen. That is what "missing"
--                   is measured against, so a name on the list that was never scheduled raises nothing (marked as a
--                   shortcut in the function). Section 4c runs in its own block, like sections 6 to 9: if it fails,
--                   the commissioners get "Watchdog: the job list check failed" and the rest of the watchdog runs.
--   failure (1)     automations-4, in automation_watchdog section 2. The jobs rewrite rl_<job>_result every 2 to 5
--                   minutes and the watchdog reads it every 15, so a run that failed and was followed by a clean one
--                   was never reported. The jobs now carry their last failure forward in the result as
--                   lastFailure { at: <ISO time>, errCount: <number>, lastError: <string> } (the job half ships with
--                   the Edge jobs). Section 2 alerts on it when the newest run is clean and lastFailure.at is newer
--                   than the last failure it alerted on for that job (app_config wd_lastfail_<result key>). The six
--                   hour hold of wd_fail_<result key> is shared with the old "Automation failing" alert, so a job that
--                   fails on and off posts at most once in six hours, and a failure inside the hold is reported
--                   when the hold ends. When the old alert fires for a result that carries the field, it stamps the
--                   same marker, so one failure is never reported twice. A result without the field behaves exactly
--                   as before. The new alert goes out through _wd_alert: a site bell for each commissioner and one
--                   ops post that may ping no one.
--   heartbeat (18)  automations-8. The System tab reads a heartbeat's age from app_config.updated_at
--                   (public.ops_job_health, which by its own record never reads a value). Nothing maintains that
--                   column: the table has no trigger for it, so a writer that sets only the value leaves the age
--                   frozen at the day the row was made. Every writer below now sets updated_at = now() with its
--                   value, the way market_tick does.
--                   Fixed here, 15 functions and 18 writes:
--                     _deadline_sweep              rl_deadline_sweep
--                     _place_for_unused_picks      rl_unused-pick-cap
--                     announce_lifecycle           rl_lifecycle-announcements
--                     auto_assign_latecomers       rl_latecomer-assign
--                     availability_nudge_tick      rl_availability-nudge, rl_availability-nudge_result
--                     close_season_awards          rl_awards-close
--                     compute_potw                 rl_weekly-potw
--                     distribute_unproven_rookies  rl_rookie-distribution, rl_postdraft-unseated
--                     enforce_unsigned_contracts   rl_contract-enforcement
--                     night_recap_sweep            rl_night-recap
--                     owner_decision_watch         rl_owner-decision-watch
--                     playoff_autopilot            rl_playoff-autopilot, rl_playoff-autopilot_result
--                     staff_briefing               rl_staff-briefing
--                     weekly_staff_report          rl_weekly-staff-report
--                     automation_watchdog          rl_watchdog
--                   Already right, read and left alone: market_tick (rl_market-tick), _market_tick_result
--                   (rl_market-tick_result), network_check_sweep (rl_network-check_result) and network_check_signup
--                   (rl_network-check-signup_result). The self-check reads those four again and stops if one has
--                   lost the clause. The jobs outside the database (the Edge jobs, the bot server, the Netlify EA
--                   function) already send updated_at with every heartbeat.
--                   public.ops_job_health is not changed: it keeps reading updated_at and never a value.
--   mention (2)     discordsql-16, in notify_discord_transaction. Two loops turned every gamertag and every club name
--                   in a #transactions text into a mention by plain substring match, so a short tag was replaced
--                   inside any longer word that held it. public.notify_discord already runs public._pillify on every
--                   text it posts, and _pillify makes the same mentions on word boundaries, for clubs (by name and by
--                   city and name) and for gamertags, in any letter case, and never for a one character or all digit
--                   name. So the pillify covers both and the two loops are deleted, with the two loop variables.
--                   Nothing is missing afterward: every mention the loops made that was right, _pillify makes too.
--
-- Not here, on purpose:
--   Table DDL. One trigger on app_config would have stamped updated_at for every writer at once, but a rehearsal that
--   holds DDL on a table the site reads stalls the site (2026-12-17). So the writers are fixed one by one, and
--   tools/watchdog-upkeep-v611.test.cjs refuses a later record that redefines one of them without the clause.
--   A parser for cron strings. The limits stay a hand list. Section 4c is what stops the list from drifting.
--   Sections 4 and 4b as they stand: no limit and no name already on the list is changed or removed.
--   The handler of section 2 (exception when others then null). It still swallows a result that is not JSON. Turning
--   it into a bell needs a read of every rl_%_result value in production first, or it could ring every 15 minutes.
--   Clearing a wd_ marker when its check recovers (the verifier's addition V1). That is a change to every section.
--   Deleting config rows, the expiry of pool DMs and any search_path change. Those belong to other records.
-- This record posts nothing and sends nothing. The first run of the patched watchdog sends an alert only for
-- something that is really wrong at that moment.
--
-- Rulebook: no rule changes. Nothing here changes what a member or a staffer may or must do.
-- Undo: run the patch block with old_text and new_text exchanged. The self-check proves every new text is in its
-- function exactly once, so each swap goes back the same way. The app_config rows wd_cronlist_seen,
-- wd_cronlist_alerted and wd_lastfail_* would then be read by nothing and can stay.
--
-- Run it as ONE transaction (apply_migration does): the lock timeout and the two temporary tables last for that
-- transaction only. Run statement by statement, the first insert fails and nothing is changed.
--
-- How it was written: offline against the live definitions as they stood after migration v604_notice_copy (read on
-- 2026-12-22), by a session with no production access. Every anchor was proved against those definitions by script
-- (found exactly once, rows applied in this order), and the self-check's own counts were run on the patched text the
-- same way. The main session then checked that none of the 16 functions had moved (md5 of prosrc, 3:53 PM ET), added
-- the closing pin, and ran sql/2026-12-22-watchdog-upkeep-v611.rehearsal.sql (this record byte for byte, then the
-- probes T1 to T8, ending in an uncaught raise).
--
-- REHEARSED on production on 2026-12-22, about 4:03 PM ET, rolled back. The first run stopped at the two rows of
-- notify_discord_transaction and changed nothing: the row that drops "m record; t record;" ran before the row that
-- drops the two loops using them, and plpgsql compiles the body on every CREATE OR REPLACE ("loop variable of loop
-- over rows must be a record variable"). The two rows were swapped (rows 24 and 25, the final body is the same) and
-- the second run ended in "REHEARSAL OK":
--   T1 25 rows patched 16 functions. T2 grants and owner unchanged on all 16 (anon may execute 0, authenticated 4, as
--   before). T3 definer, settings and signatures unchanged (16 definers, 0 with no settings). T4 fourteen new strings
--   read back. T5 ten writers run once each: all 11 heartbeat rows they stamp carry the run's time in updated_at.
--   Before the run, 12 of the 12 rows checked had an updated_at more than a day old. T6 automation_watchdog ran three
--   times to its heartbeat. A failure that a clean run followed rang one bell and queued one ops post that pings no
--   one. The failing job rang the old alert once and its carried failure was not reported again. A result with no
--   lastFailure rang nothing. A newer failure inside the six hour hold waited and was reported once the hold ended.
--   T7 with nothing changed the job list raised no alert and saw all 32 listed jobs running. With one unlisted job
--   scheduled and one listed job switched off it rang one bell naming both, and not a second time on the next run.
--   Alerts for real conditions in run A: none. T8 a transaction text with a gamertag inside a longer word and standing
--   alone queued 1 post: the word was left as it is and the tag standing alone became a mention.
--   Bodies md5 a22ebda83804ce70ef6b2201bffa27b8, the hash the offline proof expected.
-- APPLIED on 2026-12-22, about 4:05 PM ET, as v611_watchdog_upkeep (migration 20261222210511). The closing pin passed.
-- tools/sql/grant-audit.sql after it: only the two known column-not-granted rows of market_pool_requests
-- (asked_available, asked_eligible), which wait on the Staff Desk release. Read back: 16 functions carry the v6.11 tag.
-- The schedule itself is recorded, never applied, in sql/2026-12-22-cron-schedule-record-v611.sql.
-- Test: tools/watchdog-upkeep-v611.test.cjs.

set local lock_timeout = '2s';

-- 1) the swaps: (order, function, why, old text, new text). Rows of one function are applied in this order.
create temp table watchdog_upkeep_rows (ord int not null, fn text not null, why text not null, old_text text not null, new_text text not null) on commit drop;
insert into pg_temp.watchdog_upkeep_rows (ord, fn, why, old_text, new_text) values
  (1, 'public._deadline_sweep()', 'heartbeat', $o$('rl_deadline_sweep', now()::text)
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_deadline_sweep', now()::text)
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (2, 'public._place_for_unused_picks(uuid,integer)', 'heartbeat', $o$('rl_unused-pick-cap', array_to_string(v_capped, ','))
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_unused-pick-cap', array_to_string(v_capped, ','))
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (3, 'public.announce_lifecycle()', 'heartbeat', $o$('rl_lifecycle-announcements', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_lifecycle-announcements', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (4, 'public.auto_assign_latecomers(boolean)', 'heartbeat', $o$('rl_latecomer-assign', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_latecomer-assign', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (5, 'public.availability_nudge_tick()', 'heartbeat', $o$('rl_availability-nudge', to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_availability-nudge', to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (6, 'public.availability_nudge_tick()', 'heartbeat', $o$('rl_availability-nudge_result', jsonb_build_object('at', to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'ok', true, 'nudged', v_n)::text)
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_availability-nudge_result', jsonb_build_object('at', to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'ok', true, 'nudged', v_n)::text)
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (7, 'public.close_season_awards()', 'heartbeat', $o$('rl_awards-close', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_awards-close', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (8, 'public.compute_potw()', 'heartbeat', $o$('rl_weekly-potw', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_weekly-potw', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (9, 'public.distribute_unproven_rookies(boolean)', 'heartbeat', $o$('rl_rookie-distribution', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_rookie-distribution', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (10, 'public.distribute_unproven_rookies(boolean)', 'heartbeat', $o$('rl_postdraft-unseated', v_skip::text)
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_postdraft-unseated', v_skip::text)
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (11, 'public.enforce_unsigned_contracts()', 'heartbeat', $o$('rl_contract-enforcement', to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_contract-enforcement', to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (12, 'public.night_recap_sweep()', 'heartbeat', $o$('rl_night-recap', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_night-recap', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (13, 'public.owner_decision_watch()', 'heartbeat', $o$('rl_owner-decision-watch', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_owner-decision-watch', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (14, 'public.playoff_autopilot()', 'heartbeat', $o$('rl_playoff-autopilot', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_playoff-autopilot', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (15, 'public.playoff_autopilot()', 'heartbeat', $o$('rl_playoff-autopilot_result', jsonb_build_object('ok', v_ok, 'at', now(), 'lastError', v_err, 'warning', v_warn, 'seasons', v_out)::text)
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_playoff-autopilot_result', jsonb_build_object('ok', v_ok, 'at', now(), 'lastError', v_err, 'warning', v_warn, 'seasons', v_out)::text)
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (16, 'public.staff_briefing()', 'heartbeat', $o$('rl_staff-briefing', to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value=excluded.value;$o$, $n$('rl_staff-briefing', to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value=excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (17, 'public.weekly_staff_report()', 'heartbeat', $o$('rl_weekly-staff-report', to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value=excluded.value;$o$, $n$('rl_weekly-staff-report', to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value=excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (18, 'public.automation_watchdog()', 'list', $o$  v_hook text; v_n int; v_fix text;
$o$, $n$  v_hook text; v_n int; v_fix text;
  /* v6.11 (audit of 2026-12-22, automations-3): the job names of section 4 as its loop reads them, the listed jobs that
     section 4c has seen running, and what section 4c found */
  v_listed text[] := '{}'; v_seen text[]; v_keep text[]; v_new text; v_gone text;
$n$),
  (19, 'public.automation_watchdog()', 'failure', $o$          insert into public.app_config(key,value) values (v_marker, now()::text)
            on conflict (key) do update set value = excluded.value;
        end if;
      end if;
$o$, $n$          insert into public.app_config(key,value) values (v_marker, now()::text)
            on conflict (key) do update set value = excluded.value;
          /* v6.11 (audit of 2026-12-22, automations-4): this alert also covers the failure the result carries forward as
             lastFailure, so the branch below does not report the same failure a second time */
          if (v_res.value::jsonb->'lastFailure'->>'at') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' then
            insert into public.app_config(key,value) values ('wd_lastfail_'||v_res.key, v_res.value::jsonb->'lastFailure'->>'at')
              on conflict (key) do update set value = excluded.value, updated_at = now();
          end if;
        end if;
      /* v6.11 (audit of 2026-12-22, automations-4): a run that failed and was followed by a clean run left nothing to
         read here. The jobs rewrite their result every 2 to 5 minutes and this check reads it every 15. A job now
         carries its last failure forward as lastFailure {at, errCount, lastError}, and this branch reports it once:
         wd_lastfail_<key> holds the time of the last failure alerted on. The six hour hold of wd_fail_<key> is shared
         with the alert above, so a job that fails on and off posts at most once in six hours, and a failure that
         falls inside the hold is reported when the hold ends. A result without the field behaves as before. */
      elsif (v_res.value::jsonb->'lastFailure'->>'at') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' then
        v_last := (v_res.value::jsonb->'lastFailure'->>'at')::timestamptz;
        select nullif(value,'')::timestamptz into v_prev from public.app_config where key = 'wd_lastfail_'||v_res.key;
        if v_prev is null or v_last > v_prev then
          select nullif(value,'')::timestamptz into v_prev from public.app_config where key = 'wd_fail_'||v_res.key;
          if v_prev is null or now() - v_prev > interval '6 hours' then
            perform public._wd_alert('wd_fail_'||v_res.key, 'Automation failed a run',
              replace(replace(v_res.key,'rl_',''),'_result','')||' failed at '||to_char(v_last at time zone 'America/New_York','Mon DD HH12:MI AM')||' ET, then ran clean. '
              ||case when (v_res.value::jsonb->'lastFailure'->>'errCount') = '1' then '1 error. '
                     when (v_res.value::jsonb->'lastFailure'->>'errCount') ~ '^[0-9]+$' then (v_res.value::jsonb->'lastFailure'->>'errCount')||' errors. '
                     else '' end
              ||coalesce('Last error: '||left(nullif(v_res.value::jsonb->'lastFailure'->>'lastError',''), 500), 'It gave no detail.'));
            insert into public.app_config(key,value) values ('wd_lastfail_'||v_res.key, v_res.value::jsonb->'lastFailure'->>'at')
              on conflict (key) do update set value = excluded.value, updated_at = now();
          end if;
        end if;
      end if;
$n$),
  (20, 'public.automation_watchdog()', 'list', $o$      ('weekly-staff-report', interval '8 days'),
$o$, $n$      ('weekly-staff-report', interval '8 days'),
      /* v6.11 (audit of 2026-12-22, automations-3): eight scheduled jobs were never put on this list, so nobody was told
         if one of them stopped firing. Each takes the limit the list already gives a job on the same schedule: one
         hour for a job that runs every 15 minutes or more often, 26 hours for a daily job. The hourly job gets three
         hours. */
      ('flush-mgmt-moves', interval '1 hour'),
      ('club-season-close', interval '1 hour'),
      ('availability-nudge', interval '1 hour'),
      ('night-recap', interval '1 hour'),
      ('owner-app-resolve', interval '1 hour'),   -- the 15 minute backstop for staff and committee votes. The job's name is older than its work
      ('owner-decision-watch', interval '3 hours'),
      ('cron-history-purge', interval '26 hours'),
      ('member-deletions-purge', interval '26 hours'),
$n$),
  (21, 'public.automation_watchdog()', 'list', $o$  loop
    select max(d.end_time) into v_last
$o$, $n$  loop
    v_listed := array_append(v_listed, v_stale.jobname::text);   -- v6.11: section 4c reads the names from here, so there is one list
    select max(d.end_time) into v_last
$n$),
  (22, 'public.automation_watchdog()', 'list', $o$  -- 5) dead Discord webhooks (pg_net responses in the recent window)
$o$, $n$  -- 4c) v6.11 (audit of 2026-12-22, automations-3): the list of section 4 is kept by hand, and eight scheduled jobs were
  --     never added to it. This check tells the commissioners when the list and cron.job stop agreeing: an active job
  --     that is on neither the list nor the ignore list below, or a listed job this check has seen running that is now
  --     missing or switched off. One alert names them all, once a day at most (marker wd_cronlist_alerted).
  begin
    select string_agg(coalesce(j.jobname::text, 'job ' || j.jobid), ', ' order by j.jobname::text) into v_new
      from cron.job j
     where j.active and coalesce(j.jobname::text, '') <> all (v_listed)
       and coalesce(j.jobname::text, '') <> all (array[   -- the ignore list: active jobs left off the list on purpose
         'automation-watchdog'                            -- this function's own job. It cannot report its own silence
       ]);
    /* A listed job counts as gone once this check has seen it active. The names seen are kept in app_config
       wd_cronlist_seen, and a name leaves them when it leaves the list.
       shortcut: a job put on the list before it is ever scheduled is not reported, revisit if a record lists a job it does not schedule */
    select nullif(value, '')::text[] into v_seen from public.app_config where key = 'wd_cronlist_seen';
    v_seen := coalesce(v_seen, '{}');
    select string_agg(s.x, ', ' order by s.x) into v_gone from unnest(v_seen) as s(x)
     where s.x = any (v_listed) and not exists (select 1 from cron.job j where j.jobname::text = s.x and j.active);
    v_keep := array(select u.x from (select s.x from unnest(v_seen) as s(x) union select j.jobname::text from cron.job j where j.active) u
                     where u.x = any (v_listed) order by u.x);
    if v_keep is distinct from v_seen then
      insert into public.app_config (key, value) values ('wd_cronlist_seen', v_keep::text)
        on conflict (key) do update set value = excluded.value, updated_at = now();
    end if;
    if v_new is not null or v_gone is not null then
      select nullif(value, '')::timestamptz into v_prev from public.app_config where key = 'wd_cronlist_alerted';
      if v_prev is null or now() - v_prev > interval '24 hours' then
        perform public._wd_alert('wd_cronlist_alerted', 'Database job list out of date',
          coalesce(v_new || case when position(',' in v_new) > 0 then ' are' else ' is' end || ' scheduled but not on the watchdog''s list. ', '')
          || coalesce(v_gone || case when position(',' in v_gone) > 0 then ' are' else ' is' end || ' on the list but no longer scheduled, or switched off. ', '')
          || 'The list in automation_watchdog needs an update.');
      end if;
    end if;
  exception when others then
    perform public.notify_commissioners(null, 'flag', 'Watchdog: the job list check failed', left(sqlerrm, 300), 'automations', null);
  end;

  -- 5) dead Discord webhooks (pg_net responses in the recent window)
$n$),
  (23, 'public.automation_watchdog()', 'heartbeat', $o$('rl_watchdog', to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value;$o$, $n$('rl_watchdog', to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    on conflict (key) do update set value = excluded.value, updated_at = now();   /* v6.11 (audit of 2026-12-22, automations-8): updated_at too. The System tab reads a heartbeat's age from it, and nothing else moves it */$n$),
  (24, 'public.notify_discord_transaction()', 'mention', $o$  v_plain := v_msg;
  for m in select gamertag, discord_id from public.profiles
           where discord_id is not null and coalesce(gamertag,'') <> '' and position(gamertag in v_msg) > 0
           order by length(gamertag) desc loop
    v_msg := replace(v_msg, m.gamertag, '<@'||m.discord_id||'>');
  end loop;
  for t in select name, discord_role_id from public.teams
           where discord_role_id is not null and coalesce(name,'') <> '' and position(name in v_msg) > 0
           order by length(name) desc loop
    v_msg := replace(v_msg, t.name, '<@&'||t.discord_role_id||'>');
  end loop;
$o$, $n$  v_plain := v_msg;
  /* v6.11 (audit of 2026-12-22, discordsql-16): two loops stood here that turned every gamertag and every club name in
     the text into a mention by plain substring, so a short tag was replaced inside any longer word that held it.
     notify_discord already runs public._pillify on what it posts: the same mentions on word boundaries, in any letter
     case, and never for a one character or all digit name. The loops added nothing that was right. */
$n$),
  (25, 'public.notify_discord_transaction()', 'mention', $o$declare v_icon text; v_msg text; v_plain text; m record; t record; s record;
$o$, $n$declare v_icon text; v_msg text; v_plain text; s record;
$n$);

-- 2) every patched function as it stands before the first swap, for the self-check
create temp table watchdog_upkeep_before on commit drop as
select p.oid as fn_oid, p.prosecdef, p.proconfig, p.proacl::text as acl, p.proowner, p.provolatile,
       pg_get_function_arguments(p.oid) as args, pg_get_function_result(p.oid) as result, md5(p.prosrc) as src_md5
  from pg_proc p
 where p.oid in (select distinct (r.fn::regprocedure)::oid from pg_temp.watchdog_upkeep_rows r);

-- 3) the patch: each old text must be in its function's live definition exactly once
do $patch$
declare r record; v_def text; n int; v_rows int; v_fns int;
begin
  select count(*), count(distinct fn) into v_rows, v_fns from pg_temp.watchdog_upkeep_rows;
  if v_rows <> 25 or v_fns <> 16 or (select count(distinct ord) from pg_temp.watchdog_upkeep_rows) <> 25 then
    raise exception 'v6.11: % rows in % functions, expected 25 rows in 16', v_rows, v_fns;
  end if;
  if exists (select 1 from pg_temp.watchdog_upkeep_rows where old_text = '' or new_text = '' or old_text = new_text) then
    raise exception 'v6.11: a row has an empty text, or changes nothing';
  end if;
  if (select count(*) from pg_temp.watchdog_upkeep_before) <> 16 then
    raise exception 'v6.11: % functions were read before the patch, expected 16', (select count(*) from pg_temp.watchdog_upkeep_before);
  end if;
  for r in select * from pg_temp.watchdog_upkeep_rows order by ord loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    n := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);
    if n <> 1 then
      raise exception 'v6.11: row % (%): the old text is in the live definition % times, not once: %', r.ord, r.fn, n, left(r.old_text, 90);
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end $patch$;

-- 4) self-checks
do $chk$
declare r record; v_def text; v_list text; v_bad text; n int; a int; b int;
  /* The 32 scheduled jobs section 4 lists once this record is in: the 24 it already watched and the eight added here. With the one
     name on the ignore list of section 4c (automation-watchdog) they are the 33 jobs cron.job held on 2026-12-22, the
     same 33 that sql/2026-12-22-cron-schedule-record-v611.sql records. */
  v_jobs text[] := array[
    'draft-watchdog', 'resolve-servers', 'rookie-distribution', 'latecomer-assign', 'lifecycle-announcements', 'season-status-flip',
    'suspension-served', 'network-check', 'deadline-sweep', 'live-flush', 'market-tick', 'live-site-build',
    'relink-unlinked-lines', 'edge-discord-sync', 'edge-twitch-live-sync', 'edge-lfg-timers', 'edge-discord-scheduler', 'edge-discord-welcome',
    'contract-enforcement', 'playoff-autopilot', 'awards-close', 'staff-briefing', 'weekly-potw', 'weekly-staff-report',
    'flush-mgmt-moves', 'club-season-close', 'availability-nudge', 'night-recap', 'owner-app-resolve', 'owner-decision-watch',
    'cron-history-purge', 'member-deletions-purge'
  ];
begin
  -- every row landed: its new text is in the function exactly once, and its old text is gone (the rows that only add
  -- to a text keep the old text inside the new one on purpose)
  for r in select * from pg_temp.watchdog_upkeep_rows order by ord loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    n := (length(v_def) - length(replace(v_def, r.new_text, ''))) / length(r.new_text);
    if n <> 1 then
      raise exception 'v6.11 check: row % (%): the new text is in the function % times, not once', r.ord, r.fn, n;
    end if;
    if position(r.old_text in r.new_text) = 0 and position(r.old_text in v_def) > 0 then
      raise exception 'v6.11 check: row % (%): the old text is still in the function', r.ord, r.fn;
    end if;
  end loop;
  -- no new text carries a dash or an arrow
  select t.ord, t.fn into r from pg_temp.watchdog_upkeep_rows t
   where position('—' in t.new_text) > 0 or position('–' in t.new_text) > 0 or position('→' in t.new_text) > 0
   order by t.ord limit 1;
  if found then raise exception 'v6.11 check: row % (%) writes a dash or an arrow', r.ord, r.fn; end if;

  -- heartbeats (automations-8): in every writer, each upsert of an rl_ key sets updated_at with its value and none is
  -- left that stops at the value. The first 15 functions are fixed by this record. The last four were already right
  -- and are read here so that the header's claim about them is proved on the live database too.
  for r in select * from (values
      ('public._deadline_sweep()', 1),
      ('public._place_for_unused_picks(uuid,integer)', 1),
      ('public.announce_lifecycle()', 1),
      ('public.auto_assign_latecomers(boolean)', 1),
      ('public.availability_nudge_tick()', 2),
      ('public.close_season_awards()', 1),
      ('public.compute_potw()', 1),
      ('public.distribute_unproven_rookies(boolean)', 2),
      ('public.enforce_unsigned_contracts()', 1),
      ('public.night_recap_sweep()', 1),
      ('public.owner_decision_watch()', 1),
      ('public.playoff_autopilot()', 2),
      ('public.staff_briefing()', 1),
      ('public.weekly_staff_report()', 1),
      ('public.automation_watchdog()', 1),
      ('public.market_tick()', 1),
      ('public._market_tick_result(text[])', 2),
      ('public.network_check_sweep()', 2),
      ('public.network_check_signup()', 1)
    ) t(fn, want) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    select count(*) into a from regexp_matches(v_def, $re$\('rl_[^']*',[^;]*on conflict \(key\) do update set value ?= ?excluded\.value;$re$, 'g');
    select count(*) into b from regexp_matches(v_def, $re$\('rl_[^']*',[^;]*on conflict \(key\) do update set value ?= ?excluded\.value, updated_at = now\(\);$re$, 'g');
    if a <> 0 or b <> r.want then
      raise exception 'v6.11 check: % has % heartbeat upserts with updated_at (expected %) and % without', r.fn, b, r.want, a;
    end if;
  end loop;

  -- the watchdog's list (automations-3): section 4 names each of the 32 jobs exactly once
  v_def := pg_get_functiondef('public.automation_watchdog()'::regprocedure);
  a := position('-- 4) pg_cron jobs that STOPPED FIRING' in v_def);
  b := position('-- 4b) (v4.92)' in v_def);
  if a = 0 or b <= a or cardinality(v_jobs) <> 32 then
    raise exception 'v6.11 check: section 4 of automation_watchdog was not found, or the job list here is not 32 names';
  end if;
  v_list := substring(v_def from a for b - a);
  for r in select x.job from unnest(v_jobs) as x(job) loop
    n := (length(v_list) - length(replace(v_list, '(''' || r.job || ''', interval ''', ''))) / length('(''' || r.job || ''', interval ''');
    if n <> 1 then
      raise exception 'v6.11 check: section 4 of automation_watchdog lists % % times, not once', r.job, n;
    end if;
  end loop;
  -- ...and the list agrees with cron.job today, so the first run of section 4c has nothing to report. If this stops
  -- the record, a job was scheduled, unscheduled or switched off since 2026-12-22: add it to the list or to the
  -- ignore list (or take it off) in the rows above, and in the schedule record.
  select string_agg(coalesce(j.jobname::text, 'job ' || j.jobid), ', ') into v_bad from cron.job j
   where j.active and coalesce(j.jobname::text, '') <> all (v_jobs || 'automation-watchdog'::text);
  if v_bad is not null then
    raise exception 'v6.11 check: cron.job runs a job that is on neither the watchdog''s list nor its ignore list: %', v_bad;
  end if;
  select string_agg(x.job, ', ') into v_bad from unnest(v_jobs) as x(job)
   where not exists (select 1 from cron.job j where j.jobname::text = x.job and j.active);
  if v_bad is not null then
    raise exception 'v6.11 check: the watchdog''s list names a job that is not scheduled, or is switched off: %', v_bad;
  end if;
  -- section 4c sits between 4b and 5 in its own block, alerts once a day at most, and ignores only the watchdog's job
  a := position('-- 4c) ' in v_def);
  if a = 0 or a < position('-- 4b) (v4.92)' in v_def) or a > position('-- 5) dead Discord webhooks' in v_def)
     or position('''Watchdog: the job list check failed''' in v_def) < a
     or position('''Watchdog: the job list check failed''' in v_def) > position('-- 5) dead Discord webhooks' in v_def)
     or position('if v_prev is null or now() - v_prev > interval ''24 hours'' then' in v_def) < a
     or position('perform public._wd_alert(''wd_cronlist_alerted'', ''Database job list out of date'',' in v_def) < a
     or position('v_listed := array_append(v_listed, v_stale.jobname::text);' in v_def) = 0
     or position('v_listed := array_append(v_listed, v_stale.jobname::text);' in v_def) > position('-- 4b) (v4.92)' in v_def) then
    raise exception 'v6.11 check: section 4c of automation_watchdog is not where it belongs, or lost its daily hold';
  end if;
  -- a failed run (automations-4): the new branch sits inside section 2's own block, after the old alert
  a := position('elsif (v_res.value::jsonb->''lastFailure''->>''at'') ~ ' in v_def);
  if a = 0 or a < position('-- 2) latest per-run results that failed' in v_def)
     or a < position('if (v_res.value::jsonb->>''ok'') = ''false'' then' in v_def)
     or a > position('-- 3) pg_cron jobs that ERRORED in the last hour' in v_def)
     or position('perform public._wd_alert(''wd_fail_''||v_res.key, ''Automation failed a run'',' in v_def) < a
     or (length(v_def) - length(replace(v_def, '''wd_lastfail_''||v_res.key', ''))) / length('''wd_lastfail_''||v_res.key') <> 3 then
    raise exception 'v6.11 check: the lastFailure branch of automation_watchdog section 2 is not where it belongs';
  end if;
  -- the watchdog still writes its own heartbeat last
  if position('values (''rl_watchdog''' in v_def) < position('''Watchdog: the Discord DM check failed''' in v_def) then
    raise exception 'v6.11 check: automation_watchdog no longer writes its own heartbeat last';
  end if;
  -- every ops post still names what it may ping: nothing. This record adds no post of its own to the watchdog: its two
  -- new alerts go out through _wd_alert, which carries allowed_mentions since v6.04
  for r in select * from (values ('public.automation_watchdog()', 6), ('public._wd_alert(text,text,text)', 1)) t(fn, want) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, 'public.discord_http_post(', ''))) / length('public.discord_http_post(') <> r.want
       or (length(v_def) - length(replace(v_def, $am$'allowed_mentions', jsonb_build_object('parse', jsonb_build_array())$am$, ''))) / length($am$'allowed_mentions', jsonb_build_object('parse', jsonb_build_array())$am$) <> r.want then
      raise exception 'v6.11 check: % does not carry allowed_mentions on each of its % ops posts', r.fn, r.want;
    end if;
  end loop;
  v_def := pg_get_functiondef('public.automation_watchdog()'::regprocedure);
  if (length(v_def) - length(replace(v_def, 'perform public._wd_alert(', ''))) / length('perform public._wd_alert(') <> 3 then
    raise exception 'v6.11 check: automation_watchdog does not call _wd_alert three times (Discord DMs waiting, a failed run, the job list)';
  end if;

  -- #transactions (discordsql-16): the two substring loops are gone and the post still goes through notify_discord
  v_def := pg_get_functiondef('public.notify_discord_transaction()'::regprocedure);
  if position('position(gamertag in v_msg)' in v_def) > 0 or position('position(name in v_msg)' in v_def) > 0
     or position('replace(v_msg' in v_def) > 0 or position('end loop' in v_def) > 0
     or position('m record' in v_def) > 0 or position('t record' in v_def) > 0
     or (length(v_def) - length(replace(v_def, $q$perform public.notify_discord('discord_transactions_webhook', v_icon || ' ' || v_msg);$q$, '')))
        / length($q$perform public.notify_discord('discord_transactions_webhook', v_icon || ' ' || v_msg);$q$) <> 1 then
    raise exception 'v6.11 check: notify_discord_transaction still makes its own mentions, or no longer posts through notify_discord';
  end if;
  -- ...and what lets them go is still true: notify_discord pillifies what it posts, and _pillify matches on word
  -- boundaries, once for clubs and once for gamertags
  v_def := pg_get_functiondef('public._pillify(text)'::regprocedure);
  if position('left(public._pillify(p_content), 1900)' in pg_get_functiondef('public.notify_discord(text,text,boolean)'::regprocedure)) = 0
     or (length(v_def) - length(replace(v_def, $q$pat := '(^|[^[:alnum:]_])' || $q$, ''))) / length($q$pat := '(^|[^[:alnum:]_])' || $q$) <> 2 then
    raise exception 'v6.11 check: notify_discord no longer mentions on word boundaries, so the two loops may not be deleted';
  end if;

  -- nothing but the bodies changed: definer, search_path, grants, owner, volatility, arguments and result are as before,
  -- and every one of the 16 bodies did change
  select count(*) into n from pg_temp.watchdog_upkeep_before b0 join pg_proc p on p.oid = b0.fn_oid
   where p.prosecdef = b0.prosecdef and p.proconfig is not distinct from b0.proconfig and p.proacl::text is not distinct from b0.acl
     and p.proowner = b0.proowner and p.provolatile = b0.provolatile
     and pg_get_function_arguments(p.oid) = b0.args and pg_get_function_result(p.oid) = b0.result
     and md5(p.prosrc) <> b0.src_md5;
  if n <> 16 then
    raise exception 'v6.11 check: % of 16 functions changed their body and nothing else', n;
  end if;
  /* the pin (main session, 2026-12-22): each patched body is the one proved offline (md5 of prosrc, from the live bodies
     read on 2026-12-22 with these rows applied). The record is sent to the database inline, so a row that arrived
     changed in any way stops it here. */
  for r in select * from (values
    ('public._deadline_sweep()', 'e8014d315077dde6628e8625f99588f0'),
    ('public._place_for_unused_picks(uuid,integer)', '97edc7e6da2124dd4ddc75946bfc832a'),
    ('public.announce_lifecycle()', '92dbbc38bdded52f25e12d866186b800'),
    ('public.auto_assign_latecomers(boolean)', '0a18a22e0ff7219c545b97205747a035'),
    ('public.availability_nudge_tick()', '99481668d8a3d651c58710860f874b24'),
    ('public.close_season_awards()', '5ec1a8a56f037bbeffac89e9502b0bad'),
    ('public.compute_potw()', '8970542d7036f2a954f65fd613dc4863'),
    ('public.distribute_unproven_rookies(boolean)', 'faeff20f1ad941b4a72a0046d1998677'),
    ('public.enforce_unsigned_contracts()', '58cf53303216dbf6727c310f89aa3ecd'),
    ('public.night_recap_sweep()', '33a96b5c0ec4ffd76ec3691a7330a5c6'),
    ('public.owner_decision_watch()', '01047b94e049f93c6d2dd980d0760bc7'),
    ('public.playoff_autopilot()', '758f7cb5f0297220db260201960fe99e'),
    ('public.staff_briefing()', 'f503291dfaf99be806f62dcca8c88877'),
    ('public.weekly_staff_report()', '695aba09779d2a3d0b14e6bcd2edb952'),
    ('public.automation_watchdog()', 'd50076d208cf54d9d93cabaeead95740'),
    ('public.notify_discord_transaction()', '83696bb884276badfe79373b71666565')
    ) t(fn, body_sum) loop
    if (select md5(p.prosrc) from pg_proc p where p.oid = r.fn::regprocedure) is distinct from r.body_sum then
      raise exception 'v6.11 check: the body of % is not the one proved offline', r.fn;
    end if;
  end loop;
end $chk$;

-- PROBES. Everything above, after the header comment, is the record byte for byte. The block below reads the result,
-- runs eleven of the patched functions and ends in an uncaught raise, so the whole call rolls back: no function is
-- changed, and the bells, the ops posts, the #transactions post, the rehearsal job and the switched-off job made here
-- are never written or sent (pg_net is transactional). No handler catches anything in this block.
-- It names no member and prints no webhook address, gamertag or Discord id.
do $probe$
declare v_out text := ''; n int; n2 int; n3 int; v_q0 bigint; v_k uuid; v_def text; v_each text; v_old int; v_body text; v_want text;
        v_t1 text; v_t2 text; v_t3 text; v_tag text; v_did text; v_has_hook boolean; v_titles text;
begin
  perform set_config('request.jwt.claims', '', true);   -- as pg_cron runs these functions: with no request at all

  -- T1 the count of rows, and of functions whose body changed
  select count(*), count(distinct fn) into n, n2 from pg_temp.watchdog_upkeep_rows;
  if n <> 25 or n2 <> 16 then raise exception 'T1: % rows in % functions, expected 25 in 16', n, n2; end if;
  select count(*) into n from pg_temp.watchdog_upkeep_before b join pg_proc p on p.oid = b.fn_oid where md5(p.prosrc) <> b.src_md5;
  if n <> 16 then raise exception 'T1: % function bodies changed, expected 16', n; end if;
  v_out := v_out || 'T1 25 rows patched 16 functions. ';

  -- T2 grants and owner: proacl before and after, for every patched function
  select count(*) into n from pg_temp.watchdog_upkeep_before b join pg_proc p on p.oid = b.fn_oid
   where p.proacl::text is distinct from b.acl or p.proowner <> b.proowner;
  if n <> 0 then raise exception 'T2: the grants or the owner of % patched functions changed', n; end if;
  select count(*) filter (where has_function_privilege('anon', b.fn_oid, 'execute')),
         count(*) filter (where has_function_privilege('authenticated', b.fn_oid, 'execute')) into n, n2
    from pg_temp.watchdog_upkeep_before b;
  v_out := v_out || 'T2 grants and owner unchanged on all 16 (anon may execute ' || n || ', authenticated ' || n2 || ', as before). ';

  -- T3 SECURITY DEFINER, the function settings (search_path), volatility, arguments and result
  select count(*) into n from pg_temp.watchdog_upkeep_before b join pg_proc p on p.oid = b.fn_oid
   where p.prosecdef <> b.prosecdef or p.proconfig is distinct from b.proconfig or p.provolatile <> b.provolatile
      or pg_get_function_arguments(p.oid) <> b.args or pg_get_function_result(p.oid) <> b.result;
  if n <> 0 then raise exception 'T3: SECURITY DEFINER, the settings or the signature of % patched functions changed', n; end if;
  select count(*) filter (where b.prosecdef), count(*) filter (where b.proconfig is null) into n, n2 from pg_temp.watchdog_upkeep_before b;
  v_out := v_out || 'T3 definer, settings and signatures unchanged (' || n || ' definers, ' || n2 || ' with no settings, as before). ';

  -- T4 the new text is in the live definitions
  for v_def in select t.fn || ' lacks: ' || t.txt from (values
      ('public.automation_watchdog()', '(''flush-mgmt-moves'', interval ''1 hour''),'),
      ('public.automation_watchdog()', '(''owner-decision-watch'', interval ''3 hours''),'),
      ('public.automation_watchdog()', '(''member-deletions-purge'', interval ''26 hours''),'),
      ('public.automation_watchdog()', 'perform public._wd_alert(''wd_cronlist_alerted'', ''Database job list out of date'','),
      ('public.automation_watchdog()', ' scheduled but not on the watchdog''''s list. '),
      ('public.automation_watchdog()', ' on the list but no longer scheduled, or switched off. '),
      ('public.automation_watchdog()', 'perform public._wd_alert(''wd_fail_''||v_res.key, ''Automation failed a run'','),
      ('public.automation_watchdog()', ' ET, then ran clean. '),
      ('public.automation_watchdog()', 'values (''rl_watchdog'', to_char(now() at time zone ''UTC'',''YYYY-MM-DD"T"HH24:MI:SS"Z"''))'),
      ('public.compute_potw()', 'on conflict (key) do update set value = excluded.value, updated_at = now();'),
      ('public.staff_briefing()', 'on conflict (key) do update set value=excluded.value, updated_at = now();'),
      ('public.weekly_staff_report()', 'on conflict (key) do update set value=excluded.value, updated_at = now();'),
      ('public._place_for_unused_picks(uuid,integer)', 'on conflict (key) do update set value = excluded.value, updated_at = now();'),
      ('public.notify_discord_transaction()', 'declare v_icon text; v_msg text; v_plain text; s record;')
    ) t(fn, txt) where position(t.txt in pg_get_functiondef(t.fn::regprocedure)) = 0 loop
    raise exception 'T4: %', v_def;
  end loop;
  v_out := v_out || 'T4 fourteen new strings read back from the live definitions. ';

  -- T5 heartbeats: ten of the fixed writers are run once each, the way pg_cron runs them at least once an hour, and
  --    every row they stamp must carry this transaction's time in updated_at. What each one does to the league in
  --    this run is rolled back with everything else. The four writers not run here (compute_potw, staff_briefing,
  --    weekly_staff_report and _place_for_unused_picks) are proved by their text, in T4 and in the record's self-check.
  select count(*) filter (where c.updated_at < now() - interval '1 day') into v_old from public.app_config c
   where c.key in ('rl_deadline_sweep', 'rl_lifecycle-announcements', 'rl_latecomer-assign', 'rl_availability-nudge', 'rl_awards-close',
                   'rl_rookie-distribution', 'rl_contract-enforcement', 'rl_night-recap', 'rl_owner-decision-watch',
                   'rl_playoff-autopilot', 'rl_playoff-autopilot_result', 'rl_watchdog');
  perform public._deadline_sweep();
  perform public.announce_lifecycle();
  perform public.auto_assign_latecomers();
  perform public.availability_nudge_tick();
  perform public.close_season_awards();
  perform public.distribute_unproven_rookies();
  perform public.enforce_unsigned_contracts();
  perform public.night_recap_sweep();
  perform public.owner_decision_watch();
  perform public.playoff_autopilot();
  select count(*), string_agg(k.key, ', ') into n, v_def
    from (values ('rl_deadline_sweep'), ('rl_lifecycle-announcements'), ('rl_latecomer-assign'), ('rl_availability-nudge'), ('rl_awards-close'),
                 ('rl_rookie-distribution'), ('rl_contract-enforcement'), ('rl_night-recap'), ('rl_owner-decision-watch'),
                 ('rl_playoff-autopilot'), ('rl_playoff-autopilot_result')) k(key)
   where not exists (select 1 from public.app_config c where c.key = k.key and c.updated_at = now());
  if n <> 0 then raise exception 'T5: % heartbeat rows do not carry this run''s time in updated_at: %', n, v_def; end if;
  v_out := v_out || 'T5 ten writers run once each: all 11 heartbeat rows they stamp carry this run''s time in updated_at. '
        || 'Before the run, ' || v_old || ' of the 12 rows checked here and in T6 had an updated_at more than a day old. ';

  -- T6 the patched watchdog: a failed run that a clean run followed (automations-4). Three result rows of jobs that do
  --    not exist are written first: a (clean now, a failure 20 minutes ago), b (failing now, and carrying that failure
  --    forward) and c (clean, with no lastFailure field, as every result is today). Run A must report a through the
  --    new alert, b through the old one, and say nothing about c.
  select p.id into v_k from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1;
  if v_k is null then raise exception 'T6: no commissioner to read the bells of'; end if;
  select coalesce((select value from public.app_config where key = 'discord_ops_webhook'),
                  (select value from public.app_config where key = 'discord_updates_webhook')) is not null into v_has_hook;
  v_t1 := to_char((now() - interval '20 minutes') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  v_t2 := to_char((now() - interval '5 minutes') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  v_t3 := to_char((now() - interval '2 minutes') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  insert into public.app_config (key, value) values
    ('rl_wd-rehearsal-a_result', jsonb_build_object('ok', true, 'at', v_t3, 'errCount', 0,
        'lastFailure', jsonb_build_object('at', v_t1, 'errCount', 2, 'lastError', 'rehearsal @everyone <@&1>'))::text),
    ('rl_wd-rehearsal-b_result', jsonb_build_object('ok', false, 'at', v_t2, 'errCount', 1, 'lastError', 'rehearsal b',
        'lastFailure', jsonb_build_object('at', v_t2, 'errCount', 1, 'lastError', 'rehearsal b'))::text),
    ('rl_wd-rehearsal-c_result', jsonb_build_object('ok', true, 'at', v_t3)::text);
  select coalesce(max(q.id), 0) into v_q0 from net.http_request_queue q;
  perform public.automation_watchdog();   -- run A
  select left(max(x.title || ': ' || x.body), 300) into v_def from public.notifications x
   where x.created_at = now() and x.link_view = 'automations' and x.title like 'Watchdog: the % check failed';
  if v_def is not null then raise exception 'T6: a check inside the watchdog raised and was caught: %', v_def; end if;
  select count(*) into n from public.app_config c
   where c.key = 'rl_watchdog' and c.updated_at = now() and c.value = to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  if n <> 1 then raise exception 'T6: the watchdog did not reach its own heartbeat, or left its updated_at alone'; end if;
  v_want := 'wd-rehearsal-a failed at ' || to_char(v_t1::timestamptz at time zone 'America/New_York', 'Mon DD HH12:MI AM')
         || ' ET, then ran clean. 2 errors. Last error: rehearsal @everyone <@&1>';
  select count(*), count(*) filter (where x.body = v_want) into n, n2 from public.notifications x
   where x.profile_id = v_k and x.created_at = now() and x.title = 'Automation failed a run' and x.body like 'wd-rehearsal-%';
  if n <> 1 or n2 <> 1 then raise exception 'T6: run A rang % bells for a failed run and % read as expected (want 1 and 1): %', n, n2, v_want; end if;
  select count(*) into n from public.notifications x
   where x.profile_id = v_k and x.created_at = now() and x.title = 'Automation failing' and x.body = 'wd-rehearsal-b: rehearsal b';
  select count(*) into n2 from public.notifications x
   where x.profile_id = v_k and x.created_at = now() and (x.body like '%wd-rehearsal-c%' or x.title like '%wd-rehearsal-c%');
  if n <> 1 or n2 <> 0 then raise exception 'T6: run A rang % bells for the failing job b (want 1) and % for the clean job c (want 0)', n, n2; end if;
  if (select c.value from public.app_config c where c.key = 'wd_lastfail_rl_wd-rehearsal-a_result') is distinct from v_t1
     or (select c.value from public.app_config c where c.key = 'wd_lastfail_rl_wd-rehearsal-b_result') is distinct from v_t2
     or exists (select 1 from public.app_config c where c.key = 'wd_lastfail_rl_wd-rehearsal-c_result') then
    raise exception 'T6: run A did not remember the failures it alerted on (a and b), or remembered one for c';
  end if;
  select count(*), count(*) filter (where r.j->'allowed_mentions'->'parse' = '[]'::jsonb and r.j->>'flags' = '4') into n, n2
    from (select convert_from(q.body, 'UTF8')::jsonb as j from net.http_request_queue q
           where q.id > v_q0 and position(convert_to('wd-rehearsal-a failed at', 'UTF8') in q.body) > 0) r;
  if v_has_hook and (n <> 1 or n2 <> 1) then
    raise exception 'T6: % ops posts were queued for the failed run and % of them ping no one with no link preview, expected 1 and 1', n, n2;
  end if;
  if not v_has_hook and n <> 0 then raise exception 'T6: a post was queued with no ops webhook set'; end if;
  select count(*), count(*) filter (where r.j->'allowed_mentions'->'parse' = '[]'::jsonb) into n, n2
    from (select convert_from(q.body, 'UTF8')::jsonb as j from net.http_request_queue q
           where q.id > v_q0 and position(convert_to(chr(9888), 'UTF8') in q.body) > 0) r;   -- chr(9888) is the warning sign every ops post opens with
  if n <> n2 then raise exception 'T6: % of the % ops posts the watchdog queued carry no allowed_mentions', n - n2, n; end if;

  -- T7 the job list (automations-3). After run A, with nothing changed, the list and cron.job must agree: no alert,
  --    and the check has seen all 32 listed jobs running.
  select max(x.body) into v_body from public.notifications x
   where x.profile_id = v_k and x.created_at = now() and x.title = 'Database job list out of date';
  if v_body is not null then raise exception 'T7: the list and cron.job disagree before any drift is made: %', v_body; end if;
  select cardinality(nullif(c.value, '')::text[]) into n from public.app_config c where c.key = 'wd_cronlist_seen';
  if n is distinct from 32 then raise exception 'T7: run A has seen % listed jobs running, expected 32', n; end if;
  select string_agg(distinct x.title, ' | ') into v_titles from public.notifications x
   where x.profile_id = v_k and x.created_at = now() and x.link_view = 'automations'
     and not (x.title in ('Automation failed a run', 'Automation failing') and x.body like 'wd-rehearsal-%');
  --    Then drift is made, in this transaction only: a job nobody listed is scheduled, and a listed job is switched
  --    off. For T6, job a fails again (inside the six hour hold of the alert just sent) and job b runs clean, still
  --    carrying the failure run A already reported, with its hold taken away.
  perform cron.schedule('wd-upkeep-rehearsal', '0 0 1 1 *', 'select 1');
  perform cron.alter_job(job_id := (select j.jobid from cron.job j where j.jobname = 'cron-history-purge'), active := false);
  update public.app_config set value = jsonb_build_object('ok', true, 'at', v_t3, 'errCount', 0,
      'lastFailure', jsonb_build_object('at', v_t3, 'errCount', 1, 'lastError', 'rehearsal again'))::text
   where key = 'rl_wd-rehearsal-a_result';
  update public.app_config set value = jsonb_build_object('ok', true, 'at', v_t3, 'errCount', 0,
      'lastFailure', jsonb_build_object('at', v_t2, 'errCount', 1, 'lastError', 'rehearsal b'))::text
   where key = 'rl_wd-rehearsal-b_result';
  update public.app_config set value = '' where key = 'wd_fail_rl_wd-rehearsal-b_result';
  perform public.automation_watchdog();   -- run B
  v_want := 'wd-upkeep-rehearsal is scheduled but not on the watchdog''s list. '
         || 'cron-history-purge is on the list but no longer scheduled, or switched off. The list in automation_watchdog needs an update.';
  select count(*), count(*) filter (where x.body = v_want) into n, n2 from public.notifications x
   where x.profile_id = v_k and x.created_at = now() and x.title = 'Database job list out of date';
  if n <> 1 or n2 <> 1 then raise exception 'T7: run B rang % bells for the job list and % read as expected (want 1 and 1): %', n, n2, v_want; end if;
  select count(*) into n from public.notifications x
   where x.profile_id = v_k and x.created_at = now() and x.title = 'Automation failed a run' and x.body like 'wd-rehearsal-%';
  if n <> 1 then raise exception 'T6: after run B there are % bells for a failed run, want 1 (a is inside its hold, and b was already reported)', n; end if;
  --    Last, the hold on job a is moved seven hours back and the watchdog runs a third time: the newer failure of a is
  --    now reported, and the job list, still wrong, is not reported a second time on the same day.
  update public.app_config set value = (now() - interval '7 hours')::text where key = 'wd_fail_rl_wd-rehearsal-a_result';
  perform public.automation_watchdog();   -- run C
  select count(*), count(*) filter (where x.body like 'wd-rehearsal-a failed at % ET, then ran clean. 1 error. Last error: rehearsal again') into n, n2
    from public.notifications x
   where x.profile_id = v_k and x.created_at = now() and x.title = 'Automation failed a run' and x.body like 'wd-rehearsal-%';
  if n <> 2 or n2 <> 1 or (select c.value from public.app_config c where c.key = 'wd_lastfail_rl_wd-rehearsal-a_result') is distinct from v_t3 then
    raise exception 'T6: after run C there are % bells for a failed run and % for the newer failure of a (want 2 and 1)', n, n2;
  end if;
  select count(*) into n from public.notifications x
   where x.profile_id = v_k and x.created_at = now() and x.title = 'Database job list out of date';
  if n <> 1 then raise exception 'T7: after run C the job list alert rang % times, want 1 (once a day at most)', n; end if;
  select left(max(x.title || ': ' || x.body), 300) into v_def from public.notifications x
   where x.created_at = now() and x.link_view = 'automations' and x.title like 'Watchdog: the % check failed';
  if v_def is not null then raise exception 'T7: a check inside the watchdog raised and was caught: %', v_def; end if;
  v_out := v_out || 'T6 automation_watchdog ran three times to its heartbeat, which now moves updated_at. A failure that a clean run followed '
        || 'rang one bell and ' || case when v_has_hook then 'queued one ops post that pings no one' else 'queued no post (no ops webhook is set)' end
        || '. The failing job rang the old alert once and its carried failure was not reported again. A result with no lastFailure rang nothing. '
        || 'A newer failure inside the six hour hold waited, and was reported once the hold ended. '
        || 'T7 with nothing changed the job list raised no alert and saw all 32 listed jobs running. With one unlisted job scheduled and one '
        || 'listed job switched off it rang one bell naming both, and not a second time on the next run. '
        || 'Alerts for real conditions in run A: ' || coalesce(v_titles, 'none') || '. ';

  -- T8 #transactions (discordsql-16). One member's gamertag is put into a transaction text twice: inside a longer
  --    word, and standing alone. The post must leave the first as it is and mention the second. The member is picked
  --    by what _pillify does with their tag, so a tag that is also a club name or part of another tag is passed over.
  select t.gamertag, t.discord_id::text into v_tag, v_did
    from (select p.gamertag, p.discord_id from public.profiles p
           where p.discord_id is not null and p.gamertag ~ '^[A-Za-z0-9]{4,}$' and p.gamertag !~ '^[0-9]+$'
           order by p.gamertag limit 25) t
   where public._pillify('zq1 ' || t.gamertag || ' zq2') = 'zq1 <@' || t.discord_id::text || '> zq2'
     and public._pillify('zq' || t.gamertag || 'qz') = 'zq' || t.gamertag || 'qz'
   order by t.gamertag limit 1;
  if v_tag is null then raise exception 'T8: no member with a plain gamertag and a Discord id to test with'; end if;
  select exists (select 1 from public.app_config c
                  where c.key in ('discord_transactions_webhook', 'discord_default_webhook') and coalesce(c.value, '') <> '') into v_has_hook;
  select coalesce(max(q.id), 0) into v_q0 from net.http_request_queue q;
  perform set_config('app.mgmt_quiet', '', true);   -- a writer run in T5 may have left the quiet switch on for this transaction
  insert into public.transactions (season_id, type, description)
    values (public.current_season_id(), 'other', 'Rehearsal zq' || v_tag || 'qz and zq1 ' || v_tag || ' zq2.');
  select count(*),
         count(*) filter (where position('zq' || v_tag || 'qz' in r.j->>'content') > 0),
         count(*) filter (where position('zq1 <@' || v_did || '> zq2' in r.j->>'content') > 0) into n, n2, n3
    from (select convert_from(q.body, 'UTF8')::jsonb as j from net.http_request_queue q
           where q.id > v_q0 and position(convert_to('Rehearsal zq', 'UTF8') in q.body) > 0) r;
  if v_has_hook and (n < 1 or n2 <> n or n3 < 1) then
    raise exception 'T8: % posts were queued for the transaction, % kept the tag inside the longer word and % mentioned the tag standing alone (want at least 1, all of them, at least 1)', n, n2, n3;
  end if;
  if not v_has_hook and n <> 0 then raise exception 'T8: a post was queued with no transactions webhook set'; end if;
  v_out := v_out || 'T8 ' || case when v_has_hook then 'a transaction text with a gamertag inside a longer word and standing alone queued ' || n
                                    || ' post: the word was left as it is and the tag standing alone became a mention'
                                  else 'NOT PROVED HERE: no transactions webhook is set, so no post was built' end || '. ';

  select md5(string_agg(md5(p.prosrc), ',' order by md5(p.prosrc))) into v_def   -- ordered by the hash itself, so the offline check needs no collation
    from pg_temp.watchdog_upkeep_before b join pg_proc p on p.oid = b.fn_oid;
  select string_agg(p.proname || ':' || left(md5(p.prosrc), 6), ' ' order by p.proname) into v_each
    from pg_temp.watchdog_upkeep_before b join pg_proc p on p.oid = b.fn_oid;
  raise exception 'REHEARSAL OK: % Bodies md5 %. Each: %', v_out, v_def, v_each;
end $probe$;
