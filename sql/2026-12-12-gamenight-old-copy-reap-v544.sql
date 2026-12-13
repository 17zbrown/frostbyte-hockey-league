-- v5.44 follow-up record (2026-12-12): the old copy of the Game night guide leaves #front-office-faq, now that the copy
-- without the club room line is posted. Ruling (commissioner, 2026-12-12: "Can you disable the game night info discord
-- messages that are sent to the team channels that show the games and codes and servers?"): the game-night post in each
-- club's Discord room is switched off (v5.44, app_config.game_night_post_enabled), so the Game night: lineups and servers
-- guide, whose fifth slide said the server and code "show here and in your club room", now says they "show here", and the
-- deck was rebuilt (tools/guides/s2/gamenight/deck.html, v5.44).
-- Asked "Repost the game night FAQ guide without the club room line?", the commissioner answered "Yes, repost it"; then,
-- asked "Delete the old game night guide thread?", answered "Yes, delete it".
--
-- Before this was written, the guide was posted from the bot server (tools/discord/post-faq-guides.mjs /tmp/faq-s2 --only
-- gamenight --forum management --post, 2026-12-12 7:43 PM ET) and read back from Discord: the new thread in #front-office-faq,
-- tag Game night, nine 3840x2160 slides and the PDF, link previews off (flags 4), no mentions. The old copy (posted
-- 2026-12-11 5:23 PM ET, the v5.30 follow-up) held only the bot's opening post (one message, no member reply), read from the
-- bot server 2026-12-12 7:55 PM ET; the new thread read the same then.
--
-- It leaves through the one removal door, app_config.discord_reap: the next discord-sync sweep (Edge, every 2 minutes)
-- deletes exactly the ids listed (a thread is a channel to Discord) and clears the key. An insert, not an upsert: a reap
-- another session left pending fails this loudly instead of being overwritten (none was pending, read 2026-12-12 7:56 PM ET).
--
-- THE ID IS NOT IN THIS FILE. The repo is public and tools/s2-privacy.test.cjs keeps Discord ids out of every line a checkout
-- adds. The applied migration (v544_gamenight_old_copy_reap) is this text with :ids replaced by the old thread's id as a JSON
-- string, and the check below pins the exact list by its md5, so this record still says exactly what was written.
-- REHEARSAL (2026-12-12 7:56 PM ET, one transaction on the live database, rolled back by a closing raise; a sweep cannot read
-- an uncommitted reap, so nothing was deleted): the insert with the id and the $chk$ block ran, then a probe asserted T1 the
-- list is exactly the old copy, as a string, T2 the new thread is not on it, T3 no forum is on it, T4 one reap row. Result:
-- REHEARSAL v5.44 reap (rolled back): T1 t; T2 t; T3 t; T4 1. Afterward discord_reap was absent, so nothing stuck.
-- Applied as migration v544_gamenight_old_copy_reap (2026-12-13 00:57 UTC, 7:57 PM ET on 2026-12-12); tools/sql/grant-audit.sql
-- returned zero rows.
-- Result: the 00:58 UTC discord-sync sweep (Edge, ok, reapedChannels 1, reapedRoles 0, no errors; job_hosts last_ok true)
-- cleared discord_reap; Discord then answered 404 Unknown Channel for the old copy and 200 for the new thread, read from the
-- bot server. Nothing was posted, and no changelog post was made (the 2026-12-11 reap made none either).

insert into public.app_config (key, value, updated_at)
values ('discord_reap', '{"roles":[],"channels":[:ids]}', now());

do $chk$
declare v jsonb; ids text[];
begin
  select value::jsonb into v from public.app_config where key = 'discord_reap';
  if v is null then raise exception 'v5.44 record check: discord_reap was not written'; end if;
  if jsonb_array_length(coalesce(v->'roles', '[]'::jsonb)) <> 0 then raise exception 'v5.44 record check: a role is on the reap list'; end if;
  /* strings, never JSON numbers: a number loses digits in the sweep's JSON.parse, and Discord answers the wrong id with
     404, which the reap counts as done (the v4.78b trap) */
  if exists (select 1 from jsonb_array_elements(v->'channels') e where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[0-9]{17,19}$') then
    raise exception 'v5.44 record check: every id on the list must be a snowflake string';
  end if;
  select array_agg(x order by x) into ids from jsonb_array_elements_text(v->'channels') x;
  if coalesce(array_length(ids, 1), 0) <> 1 then
    raise exception 'v5.44 record check: % ids, not one', coalesce(array_length(ids, 1), 0);
  end if;
  if md5(array_to_string(ids, ',')) <> '12bf8a95540830ec60b8c536ba77f031' then
    raise exception 'v5.44 record check: the list is not the old game night copy the commissioner approved';
  end if;
  /* never a forum: the two FAQ forums and the help forum, by their stored ids */
  if (v->'channels') ?| array(select value from public.app_config
                              where key in ('discord_management_faq_channel_id', 'discord_player_faq_channel_id', 'discord_mgmt_room_management_help_id')) then
    raise exception 'v5.44 record check: a forum is on the reap list';
  end if;
end $chk$;
