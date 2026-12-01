-- v4.78, part 2 (2026-12-01): the rooms the new Discord layout drops, removed through the one door that deletes
-- (app_config.discord_reap: the next discord-sync sweep deletes exactly these ids once, then clears the key).
-- The commissioner read the list with each room's id, its category and last activity, and the warning that a deleted
-- room's messages are gone for good, and answered: "Delete all of them" (2026-12-01).
-- Before this: the schedule and standings webhooks were moved into #games and the seat-change webhook into
-- #management-announcements (v4.78 ensureLayout), and Discord's Community settings were pointed at #rules, #bot-logs and
-- #welcome, so no room below holds a webhook a feed still uses or a Community setting Discord would refuse to lose.
--   General:       #lfg 1536203037129834546, #scouting-links 1536189339590205460
--   League:        Home 1530339098177568924, Away 1530339099331006506 (voice)
--   Information:   #schedule 1524883622245564426, #standings 1524883624724267099
--   Front Office:  #management-moves 1529189885460873296, Owners Voice 1543783929834766467,
--                  #player-abandonment-cases 1555430572975849522 (a forum; the managers' report threads go with it)
--   Commissioners: #design-suggestions 1524884954322829342, #advertisement 1525343340600758272
--   Staff:         #staff-welcome 1528497092367089795 and the eight Season 1 department rooms: #review-board
--                  1529991302756700190, #officials 1529991303633567877, #operations 1529991304790937661, the STAFF
--                  #draft-room 1529991305458094246 (not the public #draft-room in League, 1530339088966746202),
--                  #transactions-desk 1529991307139747850, #community 1529991308117020705, #statistics
--                  1529991308893098116, #media 1529991309652394125
--   Category:      Player Transactions 1524883643300843630 (empty since v4.78 moved its three rooms out)
-- Also, so no configuration keeps naming a room that is gone (a read-only check of code, database and the next sweep,
-- three independent lenses, found no blocker and pointed these out):
-- - #staff-welcome leaves the pinned staff room list (discord_staff_channel_ids), so the sweep does not count a missing
--   room every run;
-- - discord_staff_welcome_webhook is removed: its webhook lives in #staff-welcome and goes with it; nothing posts through
--   it (notify_staff_ch sends every staff notice to the casework webhook since v4.63), and the classic site's staff
--   channel chip would otherwise keep showing it as set up;
-- - discord_mgmt_room_management_moves_id is removed: v4.78 stopped keeping #management-moves and nothing reads the key;
-- - discord_dept_channel_ids becomes {}: the sweep writes it only when it finds a department room, so after this it would
--   keep all eight dead ids; nothing reads it while staff_model is 'committees' (the department rooms come back only if
--   that model is ever switched back, and the sweep then rebuilds the rooms and the map).

insert into public.app_config (key, value, updated_at)
values ('discord_reap', '{"roles":[],"channels":["1536203037129834546","1536189339590205460","1530339098177568924","1530339099331006506","1524883622245564426","1524883624724267099","1529189885460873296","1543783929834766467","1555430572975849522","1524884954322829342","1525343340600758272","1528497092367089795","1529991302756700190","1529991303633567877","1529991304790937661","1529991305458094246","1529991307139747850","1529991308117020705","1529991308893098116","1529991309652394125","1524883643300843630"]}', now())
on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;

update public.app_config set value = '1528187485308584037,1528497342133702746', updated_at = now()
 where key = 'discord_staff_channel_ids' and value = '1528187485308584037,1528497092367089795,1528497342133702746';

delete from public.app_config where key in ('discord_staff_welcome_webhook', 'discord_mgmt_room_management_moves_id');
update public.app_config set value = '{}', updated_at = now() where key = 'discord_dept_channel_ids';

do $chk$
declare v jsonb; n int;
begin
  select value::jsonb into v from public.app_config where key = 'discord_reap';
  n := jsonb_array_length(v->'channels');
  if n <> 21 or jsonb_array_length(v->'roles') <> 0 then raise exception 'v4.78b check: % channel ids, % role ids', n, jsonb_array_length(v->'roles'); end if;
  if not (v->'channels') ? '1529991305458094246' then raise exception 'v4.78b check: the staff #draft-room is missing'; end if;
  /* the rooms the layout keeps must never be in it: the public #draft-room, #games, #league-moves, #welcome, #rules,
     #bot-logs, #drop-ins, #management-announcements, #mgnt-faq */
  if (v->'channels') ?| array['1530339088966746202','1524883654986301722','1524883650691334315','1524883615186554941','1524883617552269423',
                              '1524883691137011712','1530339087188361257','1534736280926294096','1550142808936026162'] then
    raise exception 'v4.78b check: a room the layout keeps is on the reap list';
  end if;
  if (select value from public.app_config where key = 'discord_staff_channel_ids') <> '1528187485308584037,1528497342133702746' then
    raise exception 'v4.78b check: the pinned staff rooms are not what was expected';
  end if;
  if exists (select 1 from public.app_config where key in ('discord_staff_welcome_webhook', 'discord_mgmt_room_management_moves_id')) then
    raise exception 'v4.78b check: a key naming a removed room is still set';
  end if;
  if (select value from public.app_config where key = 'discord_dept_channel_ids') <> '{}' then
    raise exception 'v4.78b check: the department room map still names rooms';
  end if;
  if (select value from public.app_config where key = 'staff_model') <> 'committees' then
    raise exception 'v4.78b check: staff_model is not committees, so the sweep would rebuild the department rooms';
  end if;
end $chk$;

/* REHEARSAL (2026-12-01, one transaction on the live database, rolled back by a closing raise; a sweep cannot read an
   uncommitted reap, so nothing was deleted): the writes and the $chk$ block ran, then a probe asserted T1 twenty-one
   distinct ids, T2 every id a snowflake string (a JSON number would lose digits in the sweep's JSON.parse, and Discord
   answers a wrong id with 404, which the reap counts as done), T3 no club room on the list.
   Result: REHEARSAL OK: T1 21 distinct ids T2 all snowflake strings T3 no club room.
   Afterward discord_reap was unset, the welcome webhook key still set and the pinned list unchanged, so nothing stuck. */
/* Applied as migration v478b_discord_reap; tools/sql/grant-audit.sql returned zero rows. The next discord-sync sweep
   (2026-12-01 18:46:15 UTC) reported reapedChannels 21 and no error and cleared the key; a diag=guild read afterward listed
   the eight categories in order and none of the 21 rooms. That cleared the second #draft-room, so setup=community then
   turned onboarding on (14 defaults, 6 open for posting, read back) and the welcome screen was set. */
