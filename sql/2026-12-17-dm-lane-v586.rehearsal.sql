-- Ships as v5.93 (built and rehearsed as v5.86; see the record's numbering note). The run below is as it ran, so it
-- says v5.86.
-- v5.86 rehearsal: the record's SQL (sql/2026-12-17-dm-lane-v586.sql), byte for byte, between probes, in ONE execute_sql
-- call: one transaction on the live database ended by an uncaught raise (no exception handler around any probe), so
-- everything rolls back. The discord_dms rows it writes are never committed, so the bot (which sends committed rows, and
-- whose realtime feed carries committed rows only) sends nothing; the bells, the watchdog markers and the ops webhook post
-- (pg_net is transactional) roll back with them.
-- Results: see the end of this file.
begin;
set local statement_timeout = '30s';
-- T0 the state before: the two-argument form's grants, the two patched definitions, the clock
select set_config('reh.acl2', (select coalesce(p.proacl::text, '') from pg_proc p where p.oid = 'public._market_dm(uuid,text)'::regprocedure), true),
       set_config('reh.t0', clock_timestamp()::text, true);

-- v5.86 (2026-12-17): the Discord DM lane, database side. A DM can carry the time it stops being true, and the watchdog
-- watches the DM backlog.
--
-- Why. The read-only review of v5.79 (the waiver turn DM, 2026-12-17) found four gaps in the lane that sends
-- public.discord_dms rows, all older than v5.79 (findings 7 to 10). Only the gateway bot on the Oracle VM sends these rows
-- (bot/dms.mjs: realtime, plus a catch-up every 5 minutes of rows over 2 minutes old); nothing in jobs/, edge/, netlify/
-- or shared/ opens a DM channel. Two of the gaps are fixed here, the other two in bot/dms.mjs (same version):
--   7. No staleness guard. The catch-up sends every row that is neither sent nor refused, at any age. A DM queued while
--      the bot is down arrives after it has stopped being true: a waiver turn DM ("may claim ... until 6:40 PM ET") sent
--      at 7 PM invites a claim the database refuses ("It is not your club's turn").
--   8. Nothing watches the DM backlog. automation_watchdog() never reads discord_dms, and its gateway-bot page said "The
--      sweeps are covering in the meantime". The sweeps cover welcomes, roles and club notices; nothing else sends DMs.
--      From Oct 6 to 13 realtime delivered none of 192 DMs (all went out by the catch-up, median about 250 s), and nothing
--      paged.
-- Production when this was written: 1,044 DMs, 0 waiting, 0 unconfirmed, 0 claimed but unsent; the slowest in the last
-- 30 days took 210 s, the slowest ever 419 s.
--
-- What changes:
--   1. public.discord_dms.stale_at timestamptz, nullable: when the DM stops being true. Null means it never does (every
--      writer but the waiver turn DM). bot/dms.mjs stamps send_error 'stale: ...' on a row whose stale_at has passed
--      instead of sending it, and counts it in the heartbeat (dmsStale). The site notification written with the DM stands.
--   2. public._market_dm(uuid, text, timestamptz), new: the market DM insert, with its stale_at. Revoked from public, anon
--      and authenticated (the two-argument form's grants: postgres and service_role).
--   3. public._market_dm(uuid, text) is replaced in place (CREATE OR REPLACE keeps its grants) to call the new form with
--      no expiry, so the insert is written once. No defaulted third argument: two functions named _market_dm with a
--      defaulted argument make a two-argument call ambiguous.
--   4. public._market_waiver_turn_dm passes the turn's end (turn_ends_at) as each DM's stale_at: a turn DM the bot could
--      not send before the turn ended is never sent. Patched by the full exact anchor; the rest of the function, and the
--      approved text, are unchanged byte for byte.
--   5. automation_watchdog() section 9: DMs neither sent nor refused after 15 minutes (the catch-up's normal worst case
--      is 2 + 5 minutes) page the commissioners through public._wd_alert (the bell, plus the ops webhook through
--      discord_http_post, throttled to once in 6 hours by the marker wd_dm_backlog), in its own exception block like
--      sections 6 to 8. Section 1's gateway-bot text now says the DMs wait for the bot. Both by the full exact anchor.
-- Kept: every DM's text, who gets a DM, the site notifications, the club rooms. Nothing is posted or sent by this file.
-- Undo: create or replace _market_dm(uuid, text) with its v4.58 body (the insert without stale_at), take the third
-- argument out of _market_waiver_turn_dm's call, then drop _market_dm(uuid, text, timestamptz) and the column; take
-- section 9 out of automation_watchdog and put the old gateway-bot sentence back.
--
-- Rehearsal: sql/2026-12-17-dm-lane-v586.rehearsal.sql (see the results there).

set local lock_timeout = '500ms';

-- 0) guards: the two-argument _market_dm must be the v4.58 insert this replaces, and the three-argument form must not exist
--    yet (so a second run fails here). _market_waiver_turn_dm and automation_watchdog are checked by their anchors below.
do $guard$
declare v_md5 text := md5(pg_get_functiondef('public._market_dm(uuid,text)'::regprocedure));
begin
  if v_md5 <> '9befc3516c76f988083e9a4a4fd61acd' then
    raise exception 'v5.86: _market_dm(uuid, text) is not the definition this was written against (md5 %)', v_md5;
  end if;
  if to_regprocedure('public._market_dm(uuid,text,timestamptz)') is not null then
    raise exception 'v5.86: _market_dm(uuid, text, timestamptz) already exists';
  end if;
  if to_regprocedure('public._wd_alert(text,text,text)') is null or to_regprocedure('public._market_waiver_turn_dm(uuid)') is null then
    raise exception 'v5.86: _wd_alert or _market_waiver_turn_dm is missing';
  end if;
end $guard$;

-- 1) when a DM stops being true. A nullable column with no default changes the catalog only; the lock it takes on
--    discord_dms (read by the bot and written by the DM writers, never by the site) is held for the milliseconds below.
alter table public.discord_dms add column stale_at timestamptz;
comment on column public.discord_dms.stale_at is
  'v5.86: when this DM stops being true. Past it, the gateway bot (bot/dms.mjs) stamps send_error ''stale: ...'' instead of sending it. Null: no expiry.';

-- 2) the market DM, with its expiry
create function public._market_dm(p_profile uuid, p_text text, p_stale_at timestamptz)
 returns void
 language sql
 security definer
 set search_path to ''
as $function$
  /* v5.86: one DM through the bot's lane (bot/dms.mjs sends committed rows once), with the time it stops being true.
     p_stale_at null: no expiry. Past it the bot stamps send_error 'stale: ...' and does not send; the site notification
     the caller writes still stands. v4.58: a member with no Discord link gets that notification only; nothing is queued
     for them here. */
  insert into public.discord_dms (profile_id, discord_id, kind, content, stale_at)
  select p.id, p.discord_id, 'market', left(p_text, 1900), p_stale_at from public.profiles p
   where p.id = p_profile and p.discord_id is not null
$function$;
revoke all on function public._market_dm(uuid, text, timestamptz) from public, anon, authenticated;

-- 3) the two-argument form keeps its grants and its callers, and sends no expiry
create or replace function public._market_dm(p_profile uuid, p_text text)
 returns void
 language sql
 security definer
 set search_path to ''
as $function$
  /* v4.58: one DM through the bot's lane (bot/dms.mjs sends committed rows once). A member with no Discord link gets the
     site notification the caller writes; nothing is queued for them here. v5.86: the insert is the three-argument
     form's; this one sends a DM that never goes stale. */
  select public._market_dm(p_profile, p_text, null::timestamptz)
$function$;

-- 4) the waiver turn DM expires when the turn ends
do $patch$
declare v_old text := pg_get_functiondef('public._market_waiver_turn_dm(uuid)'::regprocedure); v_new text; n int;
        a text := $a$
  perform public._market_dm(s.id, v_text)
$a$;
        b text := $b$
  /* v5.86: the DM stops being true when the turn ends, so it carries turn_ends_at as its stale_at: a DM the bot could not
     send before then is stamped stale and never sent late (bot/dms.mjs) */
  perform public._market_dm(s.id, v_text, v_w.turn_ends_at)
$b$;
begin
  n := (length(v_old) - length(replace(v_old, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.86: the _market_waiver_turn_dm anchor matched % times', n; end if;
  execute replace(v_old, a, b);
  v_new := pg_get_functiondef('public._market_waiver_turn_dm(uuid)'::regprocedure);
  if replace(v_new, b, a) <> v_old then raise exception 'v5.86: _market_waiver_turn_dm changed by more than its anchor'; end if;
end $patch$;

-- 5) the watchdog: the gateway-bot page tells the truth about DMs, and a new section 9 watches the DM backlog
do $patch$
declare v_old text := pg_get_functiondef('public.automation_watchdog()'::regprocedure); v_new text; n int;
        a1 text := $a$'Check the Oracle VM: ssh in and run systemctl status chel-bot. The sweeps are covering in the meantime.'$a$;
        b1 text := $b$'Check the Oracle VM: ssh in and run systemctl status chel-bot. The sweeps cover welcomes, roles and club notices meanwhile, but Discord DMs wait for the bot: nothing else sends them.'$b$;
        a2 text := $a$
  -- own heartbeat
$a$;
        b2 text := $b$
  -- 9) v5.86: Discord DMs waiting. Only the gateway bot sends public.discord_dms rows (bot/dms.mjs: realtime, plus a
  --    catch-up every 5 minutes of rows over 2 minutes old), so a row neither sent nor refused after 15 minutes means the
  --    bot is down or a DM is stuck. Nothing watched the lane before (review of v5.79, 2026-12-17).
  begin
    select count(*), min(created_at) into v_n, v_last from public.discord_dms
     where sent_at is null and send_error is null and created_at < now() - interval '15 minutes';
    if v_n > 0 then
      perform public._wd_alert('wd_dm_backlog', 'Discord DMs waiting',
        v_n || ' Discord DM' || case when v_n = 1 then ' has' else 's have' end || ' waited more than 15 minutes, the oldest since '
        || to_char(v_last at time zone 'America/New_York', 'Mon DD HH12:MI AM') || ' ET. Only the gateway bot sends them: '
        || 'check the Oracle VM (ssh in and run systemctl status chel-bot).');
    end if;
  exception when others then
    perform public.notify_commissioners(null, 'flag', 'Watchdog: the Discord DM check failed', left(sqlerrm, 300), 'automations', null);
  end;

  -- own heartbeat
$b$;
begin
  n := (length(v_old) - length(replace(v_old, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'v5.86: the watchdog gateway-bot anchor matched % times', n; end if;
  n := (length(v_old) - length(replace(v_old, a2, ''))) / length(a2);
  if n <> 1 then raise exception 'v5.86: the watchdog heartbeat anchor matched % times', n; end if;
  execute replace(replace(v_old, a1, b1), a2, b2);
  v_new := pg_get_functiondef('public.automation_watchdog()'::regprocedure);
  if replace(replace(v_new, b2, a2), b1, a1) <> v_old then raise exception 'v5.86: automation_watchdog changed by more than its anchors'; end if;
end $patch$;

-- 6) self-checks (structural only: a check that wrote a discord_dms row would commit a DM the bot then sends)
do $chk$
declare v_def text;
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'discord_dms'
                  and column_name = 'stale_at' and data_type = 'timestamp with time zone' and is_nullable = 'YES' and column_default is null) then
    raise exception 'v5.86: discord_dms.stale_at is missing or not a nullable timestamptz';
  end if;
  if has_function_privilege('anon', 'public._market_dm(uuid,text,timestamptz)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._market_dm(uuid,text,timestamptz)', 'EXECUTE')
     or exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                 where p.oid = 'public._market_dm(uuid,text,timestamptz)'::regprocedure and x.grantee = 0)
     or not has_function_privilege('service_role', 'public._market_dm(uuid,text,timestamptz)', 'EXECUTE') then
    raise exception 'v5.86: _market_dm(uuid, text, timestamptz) grants are wrong';
  end if;
  if has_function_privilege('anon', 'public._market_dm(uuid,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._market_dm(uuid,text)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public._market_dm(uuid,text)', 'EXECUTE') then
    raise exception 'v5.86: _market_dm(uuid, text) grants changed';
  end if;
  if not exists (select 1 from pg_proc where oid = 'public._market_dm(uuid,text,timestamptz)'::regprocedure
                  and prosecdef and proconfig = array['search_path=""']) then
    raise exception 'v5.86: _market_dm(uuid, text, timestamptz) is not SECURITY DEFINER with an empty search_path';
  end if;
  if strpos(pg_get_functiondef('public._market_dm(uuid,text)'::regprocedure), 'select public._market_dm(p_profile, p_text, null::timestamptz)') = 0 then
    raise exception 'v5.86: _market_dm(uuid, text) does not call the three-argument form';
  end if;
  if strpos(pg_get_functiondef('public._market_waiver_turn_dm(uuid)'::regprocedure), 'perform public._market_dm(s.id, v_text, v_w.turn_ends_at)') = 0 then
    raise exception 'v5.86: _market_waiver_turn_dm does not pass turn_ends_at';
  end if;
  v_def := pg_get_functiondef('public.automation_watchdog()'::regprocedure);
  if strpos(v_def, 'wd_dm_backlog') = 0 or strpos(v_def, 'Discord DMs wait for the bot') = 0
     or strpos(v_def, 'The sweeps are covering in the meantime') > 0 then
    raise exception 'v5.86: automation_watchdog is missing the DM backlog section or still has the old gateway-bot text';
  end if;
end $chk$;

-- T1 how long the record held the discord_dms lock before the probes (it holds it to the end of the transaction)
select set_config('reh.t1', clock_timestamp()::text, true);

-- T2 grants: the two-argument form's are unchanged; the three-argument form's are postgres and service_role only
do $t2$
declare v_acl3 text;
begin
  if (select coalesce(p.proacl::text, '') from pg_proc p where p.oid = 'public._market_dm(uuid,text)'::regprocedure) <> current_setting('reh.acl2') then
    raise exception 'T2: the two-argument _market_dm grants changed';
  end if;
  select string_agg(x.grantee::regrole::text || ':' || x.privilege_type, ',' order by 1) into v_acl3
    from pg_proc p, aclexplode(p.proacl) x where p.oid = 'public._market_dm(uuid,text,timestamptz)'::regprocedure;
  if v_acl3 is distinct from 'postgres:EXECUTE,service_role:EXECUTE' then raise exception 'T2: three-argument grants are %', v_acl3; end if;
  perform set_config('reh.acl3', v_acl3, true);
end $t2$;

-- T3 both forms write one row for a linked member (stale_at null, and the given time), none for an unlinked one
do $t3$
declare v_p uuid; v_u uuid; v_n int;
begin
  select id into v_p from public.profiles where discord_id is not null and not banned order by id limit 1;
  select id into v_u from public.profiles where discord_id is null order by id limit 1;
  if v_p is null or v_u is null then raise exception 'T3: no linked or no unlinked profile to probe'; end if;
  perform public._market_dm(v_p, 'v5.86 rehearsal, two arguments');
  perform public._market_dm(v_p, 'v5.86 rehearsal, three arguments', now() + interval '1 hour');
  perform public._market_dm(v_u, 'v5.86 rehearsal, unlinked');
  perform public._market_dm(v_u, 'v5.86 rehearsal, unlinked', now() + interval '1 hour');
  select count(*) into v_n from public.discord_dms where created_at = now() and profile_id = v_p and kind = 'market'
     and ((content = 'v5.86 rehearsal, two arguments' and stale_at is null)
       or (content = 'v5.86 rehearsal, three arguments' and stale_at = now() + interval '1 hour'));
  if v_n <> 2 then raise exception 'T3: % of 2 linked rows are right', v_n; end if;
  if exists (select 1 from public.discord_dms where created_at = now() and profile_id = v_u) then raise exception 'T3: an unlinked member got a row'; end if;
end $t3$;

-- T4 the open waiver turn's DMs: one per distinct linked seat, each expiring when the turn ends
do $t4$
declare v_w public.market_waivers; v_seats int; v_n int; v_bad int;
begin
  select w.* into v_w from public.market_waivers w
   where w.status = 'open' and w.turn_idx between 1 and coalesce(cardinality(w.turn_order), 0) and w.turn_ends_at is not null
   order by w.waived_at limit 1;
  if v_w.id is null then raise exception 'T4: no open waiver turn to probe'; end if;
  select count(distinct x.id) into v_seats from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) x(id)
    join public.profiles p on p.id = x.id and p.discord_id is not null where t.id = v_w.turn_order[v_w.turn_idx];
  perform public._market_waiver_turn_dm(v_w.id);
  select count(*), count(*) filter (where stale_at is distinct from v_w.turn_ends_at or content not like 'Your club''s turn on waivers: %')
    into v_n, v_bad from public.discord_dms where created_at = now() and kind = 'market' and content like 'Your club''s turn on waivers: %';
  if v_n <> v_seats or v_bad <> 0 or v_n = 0 then raise exception 'T4: % rows for % seats, % wrong', v_n, v_seats, v_bad; end if;
  perform set_config('reh.t4', v_n || ' turn DMs, stale_at ' || v_w.turn_ends_at::text, true);
end $t4$;

-- T5 the watchdog: a DM unsent for 20 minutes pages once (bell to each commissioner, the ops webhook queued, the marker
--    set); a second run inside 6 hours adds nothing. A gateway-bot heartbeat 30 minutes old pages with the new text.
do $t5$
declare v_p uuid; v_q int; v_c int; v_n int; v_body text; v_gw text; t timestamptz;
begin
  select count(*) into v_c from public.profiles where role = 'commissioner' and not banned;
  select id into v_p from public.profiles where discord_id is not null and not banned order by id limit 1;
  insert into public.discord_dms (profile_id, discord_id, kind, content, created_at)
    select id, discord_id, 'test', 'v5.86 rehearsal, a DM waiting 20 minutes', now() - interval '20 minutes' from public.profiles where id = v_p;
  if (select count(*) from public.discord_dms where sent_at is null and send_error is null and created_at < now() - interval '15 minutes') <> 1 then
    raise exception 'T5: the backlog is not exactly the probe row (real rows are waiting)';
  end if;
  delete from public.app_config where key = 'wd_dm_backlog';
  update public.app_config set value = to_char((now() - interval '30 minutes') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') where key = 'rl_gateway-bot';
  delete from public.app_config where key = 'wd_stale_gateway-bot';
  t := clock_timestamp();
  perform public.automation_watchdog();
  perform set_config('reh.wdms', round(extract(epoch from clock_timestamp() - t) * 1000)::text, true);
  select count(*), min(body) into v_n, v_body from public.notifications where created_at >= now() and title = 'Discord DMs waiting';
  if v_n <> v_c or v_c = 0 then raise exception 'T5: % backlog bells for % commissioners', v_n, v_c; end if;
  if v_body not like '1 Discord DM has waited more than 15 minutes, the oldest since % ET. Only the gateway bot sends them: check the Oracle VM (ssh in and run systemctl status chel-bot).' then
    raise exception 'T5: backlog text is %', v_body;
  end if;
  select min(body) into v_gw from public.notifications where created_at >= now() and title = 'Automation down: gateway-bot';
  if v_gw is null or v_gw not like '% The sweeps cover welcomes, roles and club notices meanwhile, but Discord DMs wait for the bot: nothing else sends them.' then
    raise exception 'T5: gateway-bot text is %', v_gw;
  end if;
  select count(*) into v_q from net.http_request_queue
   where convert_from(body, 'UTF8') like '%Discord DMs waiting: 1 Discord DM has waited more than 15 minutes%'
      or convert_from(body, 'UTF8') like '%Automation down: **gateway-bot**%Discord DMs wait for the bot: nothing else sends them.%';
  if v_q <> 2 then raise exception 'T5: % of 2 webhook posts queued (backlog and gateway-bot)', v_q; end if;
  if nullif((select value from public.app_config where key = 'wd_dm_backlog'), '') is null then raise exception 'T5: the marker was not set'; end if;
  perform public.automation_watchdog();
  if (select count(*) from public.notifications where created_at >= now() and title = 'Discord DMs waiting') <> v_n then
    raise exception 'T5: the second run paged again inside 6 hours';
  end if;
  perform set_config('reh.t5', v_n || ' bells, ' || v_q || ' posts queued; text: ' || v_body, true);
end $t5$;

-- T6 a second run of the record fails at its guard
do $t6$
begin
  if md5(pg_get_functiondef('public._market_dm(uuid,text)'::regprocedure)) = '9befc3516c76f988083e9a4a4fd61acd' then
    raise exception 'T6: the guard would pass a second time';
  end if;
end $t6$;

do $end$
begin
  raise exception 'v5.86 rehearsal passed (rolled back): record applied in % ms; probes to here % ms; 3-arg acl %; T4 %; T5 %; one watchdog run % ms',
    round(extract(epoch from current_setting('reh.t1')::timestamptz - current_setting('reh.t0')::timestamptz) * 1000),
    round(extract(epoch from clock_timestamp() - current_setting('reh.t1')::timestamptz) * 1000),
    current_setting('reh.acl3'), current_setting('reh.t4'), current_setting('reh.t5'), current_setting('reh.wdms');
end $end$;

-- Results, 2026-12-17 6:55 PM ET (23:55 UTC): one execute_sql call on the live database, rolled back by the closing raise.
-- It ran after v583_waiver_notice_fixes (applied 23:50 UTC) had changed _market_waiver_turn_dm: the anchor still matched
-- exactly once and the patch composed with that body.
--   T1  the record's DDL and patches took 20 ms; the probes held the discord_dms lock about 1 s more (rehearsal only).
--   T2  _market_dm(uuid, text) kept its grants; the three-argument form has postgres:EXECUTE,service_role:EXECUTE only.
--   T3  both forms wrote the right row for a linked member (stale_at null, and the given time), none for an unlinked one.
--   T4  the open waiver turn (it ends 8:05 AM ET Dec 18): 3 turn DMs, one per linked seat, each with stale_at = turn_ends_at.
--   T5  a DM waiting 20 minutes paged once: 3 bells (one per commissioner) with the exact text, 2 ops webhook posts queued
--       (the backlog page, and the gateway-bot page ending in its new sentence), the marker set; a second run added
--       nothing. One full watchdog run took 486 ms.
--   T6  a second run of the record fails at its guard.
-- Result: ERROR P0001: v5.86 rehearsal passed (rolled back): record applied in 20 ms; probes to here 958 ms; 3-arg acl
--   postgres:EXECUTE,service_role:EXECUTE; T4 3 turn DMs, stale_at 2026-12-18 13:05:56.450601+00; T5 3 bells, 2 posts
--   queued; text: 1 Discord DM has waited more than 15 minutes, the oldest since Dec 17 06:34 PM ET. Only the gateway bot
--   sends them: check the Oracle VM (ssh in and run systemctl status chel-bot).; one watchdog run 486 ms
-- Afterwards (read-only, 23:57 UTC): no three-argument _market_dm, no stale_at column, the three definitions untouched, no
--   backlog bell, no wd_dm_backlog marker, no rehearsal row, wd_stale_gateway-bot still 2026-08-14, 0 DMs waiting.
