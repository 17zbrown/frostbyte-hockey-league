-- v5.70: Twitch streams on the Season 2 site (2026-12-17).
--
-- Numbering. Written, rehearsed and applied as v5.67 (migration v567_twitch_streams; the messages below say v5.67, as
-- they ran). v5.67, v5.68 and v5.69 shipped from parallel sessions first, so this ships as
-- v5.70; the body is kept as applied.
--
-- Why. The commissioner, the day after Opening Night (2026-12-16): "I could not find any streams linked to the games last
-- night. Can you make sure that feature works and is shown at the top of the matchup's page and an icon showing that there
-- is an active twitch stream in the matchup's box on the landing page?"
-- The stream detector worked: twitch-live-sync ran on edge every 2 minutes all night (17 channels checked, one or two members
-- live from 8:10 PM to 10:42 PM ET), and profiles.live flipped as they went on and off air. The Season 2 site (src/s2, live
-- since the v4.63 swap) never read it: s2_league's people section did not return profiles.twitch or profiles.live, the model
-- dropped them, and no page drew a stream. The classic site's CG.liveStreamers and Twitch chips were never ported, and no
-- Season 2 page let a member set a channel. Nothing paged anyone because nothing failed: the feature was missing. Detector
-- failures already page (twitch-live-sync writes rl_twitch-live-sync_result ok:false, automation_watchdog section 2).
--
-- What.
--   1. profiles.twitch holds a bare Twitch login or nothing (CHECK profiles_twitch_login). The detector asks Twitch about
--      up to 100 logins in one request, and one malformed value (a space, a dot, a URL with a path) makes Twitch refuse the
--      whole batch, which stops every member's stream. Members write their own profile row through the API, so the
--      database is the boundary. The You page normalizes what a member types (S2.twitchLogin) before it gets here.
--   2. s2_league's people section returns 'twitch' and 'live' for each member (anchor patch, the v5.36 pattern). anon and
--      authenticated could already read both columns (the classic site read them), so the INVOKER read keeps working for
--      both roles.
--   The pulse already carries live flips: live_mark_profiles_upd marks the people domain for any profiles change outside
--   its ignore list (discord_id, discord_username, ban_reason, banned_at, banned_by, is_admin, platform_gamertag,
--   avatar_url), and twitch and live are not on it, so open pages re-read people within the pulse. No new polling.
--
-- Rehearsal (2026-12-17, sql/2026-12-17-twitch-streams-v570.rehearsal.sql, one statement ended by an uncaught raise): 17
-- channels on file, none malformed; the check validated; the people anchor matched once and nothing else changed; anon and
-- authenticated both read all 386 members with twitch and live; a live flip marked the people domain once; a member's
-- malformed channel was refused (23514), a good one saved, clearing saved.
-- Applied 2026-12-17 as v567_twitch_streams (self-checks passed); tools/sql/grant-audit.sql returned zero rows after it.

/* 1. One stored form: a bare Twitch login (letters, digits, underscore; at most 25), or nothing */
alter table public.profiles drop constraint if exists profiles_twitch_login;
alter table public.profiles add constraint profiles_twitch_login
  check (twitch is null or twitch ~ '^[A-Za-z0-9_]{1,25}$');

/* 2. The league read carries each member's Twitch channel and whether it is live */
do $s$
declare
  a text := $a$'platform', p.platform, 'banned', p.banned, 'deleted', p.deleted_at is not null)$a$;
  b text := $b$'platform', p.platform, 'banned', p.banned, 'deleted', p.deleted_at is not null, 'twitch', p.twitch, 'live', p.live)$b$;
  v_old text := pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure); v_new text; n int;
begin
  n := (length(v_old) - length(replace(v_old, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.67: the s2_league people anchor matched % times', n; end if;
  execute replace(v_old, a, b);
  v_new := pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure);
  if replace(v_new, b, a) <> v_old then raise exception 'v5.67: s2_league changed by more than the people anchor'; end if;
end
$s$;

/* 3. Self-checks */
do $c$
declare b jsonb; n_all int; n_keys int; n_tw int; n_live int;
begin
  if not (has_column_privilege('anon', 'public.profiles', 'twitch', 'SELECT') and has_column_privilege('anon', 'public.profiles', 'live', 'SELECT')
          and has_column_privilege('authenticated', 'public.profiles', 'twitch', 'SELECT')
          and has_column_privilege('authenticated', 'public.profiles', 'live', 'SELECT')) then
    raise exception 'v5.67: anon or authenticated cannot read profiles.twitch or profiles.live (the league read would fail)';
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_twitch_login'
                  and conrelid = 'public.profiles'::regclass and convalidated) then
    raise exception 'v5.67: the Twitch login check is missing';
  end if;
  b := public.s2_league(null, array['people']);
  select count(*), count(*) filter (where e ? 'twitch' and e ? 'live'), count(*) filter (where e ->> 'twitch' is not null),
         count(*) filter (where (e ->> 'live')::boolean)
    into n_all, n_keys, n_tw, n_live
    from jsonb_array_elements(b -> 'people') e;
  if n_keys <> n_all or n_all <> (select count(*) from public.profiles) then
    raise exception 'v5.67: not every member carries twitch and live (% of %)', n_keys, n_all;
  end if;
  if n_tw <> (select count(*) from public.profiles where twitch is not null) then raise exception 'v5.67: twitch count differs'; end if;
  if n_live <> (select count(*) from public.profiles where live) then raise exception 'v5.67: live count differs'; end if;
end
$c$;
