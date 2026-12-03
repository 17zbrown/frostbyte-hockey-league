-- v5.08 record (2026-12-03): the old copies of two guides leave the FAQ forums, now that their corrected versions are
-- posted. Ruling R11 (commissioner, 2026-12-03, "Yes, send all"): the commissioners can read every trade request, so the
-- Sign up for Season 2 guide (#player-faq) and the Your front office guide (#front-office-faq) were reworded and their Team
-- HQ capture retaken (v5.08, tools/guides/s2). Asked in the side session "Post the two rebuilt guides and delete their old
-- threads?", the commissioner answered "Yes, post them".
--
-- Before this was written, the two guides were posted from the bot server (tools/discord/post-faq-guides.mjs /tmp/faq-s2
-- --only signup --forum player --post, and --only office --forum management --post) and read back from Discord: each new
-- thread in its forum, one tag, nine 3840x2160 slides and the PDF, link previews off (flags 4), no mentions. Each old copy
-- held only the bot's opening post (no member reply), read the same day.
--
-- They leave through the one removal door, app_config.discord_reap: the next discord-sync sweep deletes exactly the ids
-- listed (a thread is a channel to Discord) and clears the key. An insert, not an upsert: a reap another session left
-- pending fails this loudly instead of being overwritten (none was pending, read 2026-12-03).
--
-- THE TWO IDS ARE NOT IN THIS FILE. The repo is public and tools/s2-privacy.test.cjs keeps Discord ids out of every line a
-- checkout adds. The applied migration (v508_guides_old_copies_reap) is this text with :ids replaced by the two thread ids
-- as JSON strings, and the check below pins the exact list by its md5, so this record still says exactly what was written.
-- REHEARSAL (2026-12-03, one transaction on the live database, rolled back by a closing raise; a sweep cannot read an
-- uncommitted reap, so nothing was deleted): the insert with the two ids and the $chk$ block ran, then a probe asserted T1 the
-- list is exactly the two old copies, as strings, T2 neither new thread is on it, T3 no forum is on it, T4 one reap row.
-- Result: REHEARSAL OK: T1 true; T2 true; T3 true; T4 true. Afterward discord_reap was absent, so nothing stuck. (A first
-- run stopped on the probe's own operator precedence, before anything was asserted.)
-- Applied as migration v508_guides_old_copies_reap (2026-12-03).

insert into public.app_config (key, value, updated_at)
values ('discord_reap', '{"roles":[],"channels":[:ids]}', now());

do $chk$
declare v jsonb; ids text[];
begin
  select value::jsonb into v from public.app_config where key = 'discord_reap';
  if v is null then raise exception 'v5.08 record check: discord_reap was not written'; end if;
  if jsonb_array_length(coalesce(v->'roles', '[]'::jsonb)) <> 0 then raise exception 'v5.08 record check: a role is on the reap list'; end if;
  /* strings, never JSON numbers: a number loses digits in the sweep's JSON.parse, and Discord answers the wrong id with
     404, which the reap counts as done (the v4.78b trap) */
  if exists (select 1 from jsonb_array_elements(v->'channels') e where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[0-9]{17,19}$') then
    raise exception 'v5.08 record check: every id on the list must be a snowflake string';
  end if;
  select array_agg(x order by x) into ids from jsonb_array_elements_text(v->'channels') x;
  if coalesce(array_length(ids, 1), 0) <> 2 or (select count(distinct x) from unnest(ids) x) <> 2 then
    raise exception 'v5.08 record check: % ids, not two distinct ones', coalesce(array_length(ids, 1), 0);
  end if;
  if md5(array_to_string(ids, ',')) <> '9a6269c4d8e0287aa371dd5ae498e0d9' then
    raise exception 'v5.08 record check: the list is not the two old copies the commissioner approved';
  end if;
  /* never a forum: the two FAQ forums and the help forum, by their stored ids */
  if (v->'channels') ?| array(select value from public.app_config
                              where key in ('discord_management_faq_channel_id', 'discord_player_faq_channel_id', 'discord_mgmt_room_management_help_id')) then
    raise exception 'v5.08 record check: a forum is on the reap list';
  end if;
end $chk$;
