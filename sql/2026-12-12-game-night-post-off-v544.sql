-- v5.44: the club game-night post is paused (app_config.game_night_post_enabled = 'off').
--
-- Commissioner, 2026-12-12: "Can you disable the game night info discord messages that are sent to the team channels that
-- show the games and codes and servers?"
--
-- What it stops: jobs/discord-scheduler.js step (C), gameReminders, the one message each club room got at the night's lock
-- (the picks freeze, first puck drop minus 30 minutes) listing that club's games of the night with the time, the opponent,
-- the settled server and the lobby code, and the same post through the ops door /api/discord-ops?post=game-night. PAUSED,
-- not deleted: set the value to 'on' (or delete the row) to turn it back on, with no deploy. Unset means on, as for every
-- switch the job reads (off, false, 0, no, paused stop it, in any case).
--
-- What it does not stop: the job still reads public.night_board at the lock, because that read also settles every game's
-- server for the night (resolve_due_servers reaches each game only at its own T-30); the lineup and server pick asks in
-- #management-announcements (their own switches, lineup_reminder_enabled and server_pick_reminder_enabled); every
-- club_notify notice (roster moves, trades, a server the office changes after the lock, a lineup changed after the lock);
-- the training camp pool player's lobby code DM (Rule S2.5); the #news night recap; the forfeit posts.
--
-- Where the clubs read the night now: each game's matchup page (#/game/<id>, its Lobby section: the lobby code and the
-- server from the night's lock, to both rosters, both front offices, accepted pool players and the league office) and
-- Team HQ's Game nights tab, the schedule desk (front office: each game's settled server and code). Rule 4.2 paragraph 8
-- says so in the same release.
--
-- Order: this row first. Until the v5.44 build of discord-scheduler is deployed it is an unread key (harmless; the next game
-- night is Season 2's first, Dec 16, after the deploy), so the first tick of the new build is already paused.
-- No schema change, no function, no grant: one app_config row. app_config's only trigger (series_ends_seats_trg) fires on
-- keys like 'series\_%' and not on this one.
--
-- Rehearsal on production, 2026-12-12 ~7:27 PM ET, one DO block ending in an uncaught raise exception, so it rolled back:
--   ERROR: REHEARSAL v5.44 (rolled back): before=<none> after=off rows=1 trigger_rows_touched=0
-- (no row before; one row after, value off; nothing else in app_config changed). Read back after the rollback: no row.
-- Applied as migration v544_game_night_post_off, 2026-12-13 00:28:30 UTC (7:28 PM ET Dec 12); read back: one row, 'off'.
-- tools/sql/grant-audit.sql after it: zero rows.

insert into public.app_config(key, value) values ('game_night_post_enabled', 'off')
  on conflict (key) do update set value = excluded.value, updated_at = now();

do $chk$
begin
  if (select value from public.app_config where key = 'game_night_post_enabled') is distinct from 'off' then
    raise exception 'v5.44: app_config.game_night_post_enabled is not off';
  end if;
  if (select count(*) from public.app_config where key = 'game_night_post_enabled') <> 1 then
    raise exception 'v5.44: app_config.game_night_post_enabled is not exactly one row';
  end if;
end $chk$;
