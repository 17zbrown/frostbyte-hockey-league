-- v4.78 (2026-12-01; built as v4.76, ships as v4.78, since a parallel session shipped v4.76 first): the channel topics the Discord sweep keeps follow the server's new layout.
-- Commissioner, 2026-12-01: "push this new layout to the real discord server including the onboarding layout."
-- The sweep (jobs/discord-sync.js) keeps each room's topic from app_config.discord_channel_topics, keyed by the room's
-- NAME. The layout renames rooms in place (shared/discord-layout.cjs), so the map moves to the new names: #staff-general
-- is #staff-chat and #staff-casework is #staff-notifications; #games (was #game-scores) now carries the slate and the
-- standings too, #league-moves (was #transactions) every roster move, #training-camp (was #free-agency) the pool's talk,
-- and #management-announcements the seat changes it took in from #management-moves. Entries for rooms the layout
-- removes (#advertisement, #design-suggestions, #staff-welcome) and the long-gone #team-management are dropped. The
-- topics carried em dashes; these do not.
-- Data only: no function, grant or table changes.

update public.app_config
   set value = $json${"staff-chat": "Staff room: applications, the daily briefing, and the weekly report.", "staff-notifications": "Every automated staff notice: cases filed, discipline and warnings issued, forfeit rulings and applications (Rule S2.8).", "games": "🔒 Read-only · The week's slate, every final and forfeit, and the standings, posted automatically from the site.", "league-moves": "🔒 Read-only · Trades, signings, waivers and placements, posted automatically from the site.", "training-camp": "Clubs and the training camp pool talk game-night fill-ins (Rule S2.5). Waiver clears post here.", "management-announcements": "Lineup and server reminders from the league office, and seat changes: new Owners, GMs and AGMs, and departures. Read-only."}$json$,
       updated_at = now()
 where key = 'discord_channel_topics';

do $chk$
declare v jsonb;
begin
  select value::jsonb into v from public.app_config where key = 'discord_channel_topics';
  if v is null then raise exception 'v4.78 check: discord_channel_topics is missing'; end if;
  if (select count(*) from jsonb_object_keys(v)) <> 6
     or not (v ? 'staff-chat' and v ? 'staff-notifications' and v ? 'games' and v ? 'league-moves' and v ? 'training-camp' and v ? 'management-announcements')
     or v ? 'staff-general' or v ? 'staff-casework' or v ? 'advertisement' or v ? 'design-suggestions' or v ? 'staff-welcome' or v ? 'team-management' then
    raise exception 'v4.78 check: the topic map is not the layout''s: %', v;
  end if;
  if v::text ~ '[—–]' then raise exception 'v4.78 check: a topic carries a dash'; end if;
end $chk$;

/* REHEARSAL (2026-12-01, one transaction on the live database, rolled back by a closing raise): the update and the $chk$
   block ran, then a probe asserted T1 exactly one discord_channel_topics row and T2 the #games topic names the standings.
   Result: REHEARSAL OK: T1 one row T2 the games topic names the standings.
   Afterward the map still held staff-general and no games key, so nothing stuck.
   Applied as migration v476_discord_channel_topics; tools/sql/grant-audit.sql returned zero rows. */
