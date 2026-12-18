-- v5.86 (2026-12-17): the Discord DM lane, database side. A DM can carry the time it stops being true, and the watchdog
-- watches the DM backlog.
-- Numbering: built, rehearsed and applied as v5.86 (migration v586_dm_lane). It ships as v5.93 because v5.92 was
-- already the changelog head when it was pushed. The body below is exactly what was applied, so it says v5.86.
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
-- Rehearsal: 2026-12-17 6:55 PM ET, sql/2026-12-17-dm-lane-v586.rehearsal.sql: one transaction on the live database,
-- rolled back by a closing raise (what T1 to T6 proved is recorded there). It ran after v583_waiver_notice_fixes had
-- changed _market_waiver_turn_dm, and the anchor below still matched once.
--   Result: v5.86 rehearsal passed (rolled back): record applied in 20 ms; the three-argument form granted to postgres and
--   service_role only; 3 turn DMs with stale_at = turn_ends_at; 3 bells and 2 webhook posts queued, once in 6 hours.
-- Applied as migration v586_dm_lane (2026-12-17 6:59 PM ET); the watchdog run at 7:00 PM succeeded and rang no DM bell.
-- tools/sql/grant-audit.sql then returned two rows, neither from this file: market_pool_requests.asked_available and
-- asked_eligible, the v5.85 columns, private on purpose and added to check 12's list by v5.85's own commit (not yet on
-- origin at the time). No row names a v5.86 object.
-- md5, read back at 7:25 PM ET: _market_waiver_turn_dm went from 0ef17f151a291ff0fcda2dcfb480b0b5 (v5.83's body: undoing
-- this file's one replacement gives that hash back) to c53f1fec9240a4eb19e5f45a1fc2f42e, and it keeps v5.83's
-- _discord_escape. _market_waiver_advance (04be6e7941ca7beef852638fa15450f1) and _discord_escape
-- (9af4ad2703dc3c9ea3e8096aa3a6af35) are untouched. A later patch of the turn DM guards on c53f1fec...; a full CREATE OR
-- REPLACE from the v5.83 text would drop the turn_ends_at argument.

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
