-- v5.53 (2026-12-13): the availability notices still in the Season 2 club rooms on Discord leave through the reap's new
-- third list, messages by id (jobs/discord-sync.js reapMessages, shipped and deployed to Edge in v5.53 before this ran).
-- Commissioner, 2026-12-13, asked in the session that turned the notices off (v5.51):
-- "Permanently delete the 1,622 old availability notices from the club rooms?", answered "Yes, delete them".
-- Scope: the Discord messages only. The club_notices rows stay, so Team HQ's notice list is unchanged, until the
-- commissioner says otherwise.
--
-- What is on the list. 1,631 availability notices are on record: the 1,622 counted at 12:34 PM ET (the number put to the
-- commissioner), then nine FLA notices to 17:52 UTC, before v5.51 dropped the trigger at 18:02 UTC. 1,120 of them went
-- into the eight Season 1 club rooms (the last on 2026-11-17), deleted with those rooms on 2026-12-05 (v5.11e), so they are
-- already gone. The other 511 are in the eight Season 2 club rooms. Each room was read on 2026-12-13 at 18:37 UTC through
-- discord-ops read=channel (its newest 100 messages: seven rooms held fewer, and the eighth's oldest message predates its
-- first notice). Every one of the 511 is the bot posting one embed and no text, titled "Availability in: " or
-- "Availability updated: ", matched one to one with its club_notices row (same club, same title and body, at most 1.024
-- seconds apart). No member message and no other kind of notice is on the list: the other 163 messages read from those
-- rooms are not. A record of each (club, room, message id, posted time, notice id, title, text) was saved before anything
-- was queued, outside the repo, in the side-session notes of the session that asked for this.
--
-- How it leaves. The next discord-sync sweep (Edge, every 2 minutes) deletes each room's list in bulk calls of up to 100
-- (all 511 are under a day old; Discord bulk deletes only under 14 days) and clears the key. The guard refuses unless the
-- sweep on Edge reports the v5.53 build: an older sweep knows no "messages", would clear the key and delete nothing.
--
-- THE IDS ARE NOT IN THIS FILE. The repo is public and tools/s2-privacy.test.cjs keeps Discord ids out of every line a
-- checkout adds. The applied migration (v553_availability_notice_room_reap) is this text with :rooms replaced by the eight
-- "<room id>":["<message id>", ...] entries, as strings, and the check below pins the exact list by its md5.
-- An insert, not an upsert: a reap another session left pending fails this loudly instead of being overwritten.

do $guard$
begin
  if not exists (select 1 from public.job_hosts where fn = 'discord-sync')
     or exists (select 1 from public.job_hosts where fn = 'discord-sync' and (host <> 'edge' or edge_build is distinct from '79e037e3aefd')) then
    raise exception 'v5.53 guard: the discord-sync sweep on Edge is not the v5.53 build; deploy it before queueing messages';
  end if;
end $guard$;

insert into public.app_config (key, value, updated_at)
values ('discord_reap', '{"roles":[],"channels":[],"messages":{:rooms}}', now());

do $chk$
declare v jsonb; n_rooms int; n_ids int; h text;
begin
  select value::jsonb into v from public.app_config where key = 'discord_reap';
  if v is null then raise exception 'v5.53 record check: discord_reap was not written'; end if;
  if jsonb_array_length(coalesce(v->'roles', '[]'::jsonb)) <> 0 or jsonb_array_length(coalesce(v->'channels', '[]'::jsonb)) <> 0 then
    raise exception 'v5.53 record check: a role or room is on the reap list';
  end if;
  if jsonb_typeof(v->'messages') <> 'object' then raise exception 'v5.53 record check: messages is not an object'; end if;
  select count(*) into n_rooms from jsonb_object_keys(v->'messages');
  if n_rooms <> 8 then raise exception 'v5.53 record check: % rooms, not 8', n_rooms; end if;
  /* every room on the list is a current club room */
  if exists (select 1 from jsonb_object_keys(v->'messages') k
              where not exists (select 1 from public.teams t where t.discord_channel_id = k)) then
    raise exception 'v5.53 record check: a room on the list is not a club room';
  end if;
  /* strings, never JSON numbers: a number loses digits in the sweep's JSON.parse, and Discord answers the wrong id with 404,
     which the reap counts as done (the v4.78b trap) */
  if exists (select 1 from jsonb_each(v->'messages') r where jsonb_typeof(r.value) <> 'array')
     or exists (select 1 from jsonb_each(v->'messages') r, jsonb_array_elements(r.value) e
                 where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[0-9]{17,20}$') then
    raise exception 'v5.53 record check: every message id must be a snowflake string';
  end if;
  select count(*), md5(string_agg(r.key || ':' || (e #>> '{}'), ',' order by r.key collate "C", (e #>> '{}') collate "C"))
    into n_ids, h
    from jsonb_each(v->'messages') r, jsonb_array_elements(r.value) e;
  if n_ids <> 511 then raise exception 'v5.53 record check: % ids, not 511', n_ids; end if;
  if h <> '4a7f348ade9bb2142a31bcb1e78aa0db' then
    raise exception 'v5.53 record check: the list is not the 511 availability notices read on 2026-12-13';
  end if;
end $chk$;

-- REHEARSAL (2026-12-13 18:58 UTC, 1:58 PM ET; sql/2026-12-13-availability-notice-room-reap-v553.rehearsal.sql with the
-- ids filled in): one transaction on the live database, rolled back by a closing raise; a sweep cannot read an uncommitted
-- reap, so nothing was deleted. T0 the guard refused the sweep then running on Edge (build 0e89fc6a37bc, v5.52), so this
-- record cannot be applied before the v5.53 sweep is deployed; then the insert and $chk$ ran as recorded. T1 all 511 ids
-- are messages the 18:37 UTC reads returned from their own room; T2 each is the bot's single embed with no text, titled
-- "Availability in: " or "Availability updated: "; T3 each pairs with its own club_notices availability row, 511 messages
-- to 511 rows, one to one; T4 674 messages were read and the 163 not on the list are left alone, none an availability
-- notice; T5 one reap row. Result: REHEARSAL OK: T0 T1 T2 T3 T4 T5. Afterward discord_reap was absent, so nothing stuck.
-- (A first run timed out in T3, two minutes re-parsing the reads for each row; it rolled back whole, and the probes now
-- materialize their inputs: 0.38 seconds. A run passed at 18:54 UTC with the guard naming build 69d2743c1ba7; the sweep's key
-- write was then written out as two sbOpts calls for tools/discord-sync-hardening.test.mjs, the build became
-- 79e037e3aefd, and this run, with the guard naming it, is the one of record.)
--
-- Applied as migration v553_availability_notice_room_reap on 2026-12-14 at 02:30 UTC (9:30 PM ET on 2026-12-13), after the
-- commissioner's own answer in the session that applied it: asked "Permanently delete the 511 old availability notices
-- from the eight club rooms on Discord?", answered "Yes, delete them". The stored statement is this file with :rooms filled
-- in, byte for byte (its md5 matched the filled file). tools/sql/grant-audit.sql returned zero rows.
-- Result: the 02:30 UTC sweep (Edge build 79e037e3aefd) took the key and cleared it with no errors (errCount 0), one bulk
-- call a room. Each room was read through discord-ops read=channel just before (02:29 UTC) and after (02:31 UTC). Before:
-- all 511 present, each the bot's single availability embed, beside 165 other messages and no other availability notice.
-- After: none of the 511 and no availability notice left, all 165 others still there (two member messages from 2026-12-09
-- also came into the Islanders read, once deleting the notices made room in its newest 100). Nothing was posted, and the
-- club_notices rows are unchanged. The run report (rl_discord-sync_result) names each field it keeps and did not yet name
-- the reap's message counts, so it showed only the cleared key and errCount 0; v5.55 adds them.
