-- v5.04 (2026-12-02): the six old copies of the front office guides leave #front-office-help, now that the same guides
-- are posted in #front-office-faq. Commissioner: "put the management faq posts into its own front office faq forum in
-- the front office category"; then, shown the six posts to add and the six old copies to remove, by thread id: "Yes,
-- move them".
--
-- Before this was written, the six guides were posted from the bot server (tools/discord/post-faq-guides.mjs --only
-- loadout,office,draft,gamenight,moves,bidding --forum management --post) and read back from Discord: each thread in
-- #front-office-faq, one tag, nine 3840x2160 slides and the PDF, link previews off (flags 4), no mentions, the same
-- opening text as its old copy.
--
-- The old copies are v5.02's six threads in #front-office-help: Banned X-Factors, builds, loadouts and cosmetics; Your
-- front office; Draft night; Game night: lineups and servers; Waivers and trades; Pool requests and Saturday bidding.
-- Read 2026-12-02: each held only the bot's opening post, no member reply. The #player-faq copy of the banned guide
-- stays. They leave through the one removal door, app_config.discord_reap: the next discord-sync sweep deletes exactly
-- the ids listed (a thread is a channel to Discord) and clears the key. An insert, not an upsert: a reap another session
-- left pending fails this loudly instead of being overwritten.
--
-- THE SIX IDS ARE NOT IN THIS FILE. The repo is public and tools/s2-privacy.test.cjs keeps Discord ids out of every
-- line a checkout adds. The applied migration (supabase_migrations.schema_migrations, v504_faq_old_copies_reap) is this
-- text with :ids replaced by the six thread ids as JSON strings, and the check below pins the exact list by its md5, so
-- this record still says exactly what was written.

insert into public.app_config (key, value, updated_at)
values ('discord_reap', '{"roles":[],"channels":[:ids]}', now());

do $chk$
declare v jsonb; ids text[];
begin
  select value::jsonb into v from public.app_config where key = 'discord_reap';
  if v is null then raise exception 'v5.04 check: discord_reap was not written'; end if;
  if jsonb_array_length(coalesce(v->'roles', '[]'::jsonb)) <> 0 then raise exception 'v5.04 check: a role is on the reap list'; end if;
  /* strings, never JSON numbers: a number loses digits in the sweep's JSON.parse, and Discord answers the wrong id with
     404, which the reap counts as done (the v4.78b trap) */
  if exists (select 1 from jsonb_array_elements(v->'channels') e where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[0-9]{17,19}$') then
    raise exception 'v5.04 check: every id on the list must be a snowflake string';
  end if;
  select array_agg(x order by x) into ids from jsonb_array_elements_text(v->'channels') x;
  if coalesce(array_length(ids, 1), 0) <> 6 or (select count(distinct x) from unnest(ids) x) <> 6 then
    raise exception 'v5.04 check: % ids, not six distinct ones', coalesce(array_length(ids, 1), 0);
  end if;
  if md5(array_to_string(ids, ',')) <> '4add0fb563e1fcfbbe6b308e2eba613d' then
    raise exception 'v5.04 check: the list is not the six threads the commissioner approved';
  end if;
  /* never a forum: the two FAQ forums and the help forum, by their stored ids */
  if (v->'channels') ?| array(select value from public.app_config
                              where key in ('discord_management_faq_channel_id', 'discord_player_faq_channel_id', 'discord_mgmt_room_management_help_id')) then
    raise exception 'v5.04 check: a forum is on the reap list';
  end if;
end $chk$;

/* REHEARSAL (2026-12-03 01:05 UTC, 2026-12-02 ET; one transaction on the live database, rolled back by a closing raise;
   a sweep cannot read an uncommitted reap, so nothing was deleted): the insert with the six ids and the $chk$ block ran,
   then a probe asserted T1 the list is exactly the six old copies, as strings, T2 none of the six new #front-office-faq
   threads is on it, T3 no forum (#front-office-faq, #player-faq, #front-office-help) and no #player-faq guide thread is
   on it, T4 one reap row.
   Result: REHEARSAL OK: T1 the six old copies, as strings; T2 none of the six new threads; T3 no forum and no
   #player-faq thread; T4 one reap row.
   Afterward discord_reap was absent, so nothing stuck. */
-- Applied as migration v504_faq_old_copies_reap; tools/sql/grant-audit.sql returned zero rows. The 01:06 UTC discord-sync sweep (build
-- 01c444ec3861) reported reapedChannels 6, errCount 0, and cleared the key; Discord then answered 404 for all six old
-- copies and 200 for the six new threads in #front-office-faq.
