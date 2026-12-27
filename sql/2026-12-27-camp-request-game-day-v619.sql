-- v6.19 (2026-12-27): a training camp request is made only on the day of the game (Rule S2.5).
--
-- Commissioner, 2026-12-27: "Some teams are requesting training camp players for games in the future that are not during
-- the current day. Teams can only request training camp players on the same day as a game, so any requests that were sent
-- out for future games, remove them, and remove any accepted requests as well."
--
-- Before: public.market_pool_request took a request for any game not yet locked, however far off. One club had six open
-- requests for a night ten days away, one of them accepted.
--
-- What this record does:
--   1. public.market_pool_request refuses a game on a later Eastern day than today, in words that say when its requests
--      open (hint game_day). The day is the game's own Eastern date, the night every other test in the market uses. The
--      league office is held to it too, as it is to the night's lock.
--   2. public._market_pool_sweep: the reason a moved game gives for closing its request said the club may ask again until
--      the night's lineups lock. It now says on the day of the game. A moved game already closed its request, accepted or
--      not, so a request never follows a game to a later day.
--   3. Every request still open, pending or accepted, for a game on a later day is closed with the reason on it, the way
--      the sweep closes one: an accepted player comes off that game's lineup. Nothing is deleted. The club's three seats
--      get one notice on the site and each player who had accepted gets one. No Discord post and no direct message.
-- Answers, withdrawals and the night's lock are as they were.
--
-- Undo: put back the two bodies (md5 below) and set the closed rows back by their note.
-- Test: tools/camp-game-day-v619.test.cjs.
--
-- REHEARSED 2026-12-27 on production in one transaction that ended with an uncaught raise:
--   T1  the six requests for a later day closed, none left open. Notices on the site: one to the player who had accepted,
--       one to each of the club's two seats that are held. Direct messages 0, club room notices 0, Discord posts 0.
--   T2  a request for a later day was refused: "A camp player is requested only on the day of the game (Rule S2.5).
--       Requests for this game open at midnight ET on Wed, Jan 6."
--   T3  with that game moved to the same day the request was taken, status pending.
--   T4  with that game then moved a day on, the sweep closed the request and said the club may ask again on the day of
--       the game, until that night's lineups lock.
-- APPLIED 2026-12-27 as migration v619_camp_request_game_day (3:04 PM ET). A read at 4:18 PM ET found no request open
-- for a later day.

set local lock_timeout = '2s';

-- 1 and 2) the two swaps, each by exact text that must match once
do $patch$
declare r record; v_def text; n int;
begin
  for r in select * from (values
    ('public.market_pool_request(uuid,uuid,uuid)', '210d09c988ae7457a9880b761e8ac5a6',
     $o$'FMHH12:MI AM') using errcode = 'check_violation', hint = 'locked';
  end if;
$o$,
     $n$'FMHH12:MI AM') using errcode = 'check_violation', hint = 'locked';
  end if;
  /* v6.19 (commissioner, 2026-12-27: "Teams can only request training camp players on the same day as a game"): the
     game's own Eastern date, the night every test here uses. The league office is held to it too, as to the lock above */
  if (v_g.scheduled_at at time zone 'America/New_York')::date > (clock_timestamp() at time zone 'America/New_York')::date then
    raise exception 'A camp player is requested only on the day of the game (Rule S2.5). Requests for this game open at midnight ET on %.',
      to_char(v_g.scheduled_at at time zone 'America/New_York', 'Dy, Mon FMDD') using errcode = 'check_violation', hint = 'game_day';
  end if;
$n$),
    ('public._market_pool_sweep(uuid)', 'f09d54c3ca2c1b83653b9c435163a9d0',
     $o$The club may ask again until that night''s lineups lock.$o$,
     $n$The club may ask again on the day of the game, until that night''s lineups lock.$n$)) v(fn, h, old_text, new_text)
  loop
    if (select md5(p.prosrc) from pg_proc p where p.oid = r.fn::regprocedure) is distinct from r.h then
      raise exception 'v6.19: % is not the definition this record was written against (read 2026-12-27)', r.fn;
    end if;
    v_def := pg_get_functiondef(r.fn::regprocedure);
    n := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);
    if n <> 1 then raise exception 'v6.19: the anchor in % matched % times', r.fn, n; end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end $patch$;

-- 3) the requests already open for a later day
do $close$
declare
  c_why constant text := 'A camp player is requested only on the day of the game (Rule S2.5), so this request closed. The club may ask again that day.';
  r record; v_club text; v_off int;
begin
  create temp table camp_closed (team_id uuid, was text) on commit drop;
  for r in
    select q.id, q.game_id, q.team_id, q.profile_id, q.status as was
      from public.market_pool_requests q join public.games g on g.id = q.game_id
     where q.status in ('pending', 'accepted')
       and (g.scheduled_at at time zone 'America/New_York')::date > (clock_timestamp() at time zone 'America/New_York')::date
     order by q.created_at
     for update of q
  loop
    update public.market_pool_requests set status = 'closed', ended_at = clock_timestamp(), note = c_why where id = r.id;
    insert into pg_temp.camp_closed values (r.team_id, r.was);
    continue when r.was <> 'accepted';
    v_off := public._market_guest_off_sheet(r.game_id, r.team_id, r.profile_id);
    select t.name into v_club from public.teams t where t.id = r.team_id;
    perform public.create_notification(r.profile_id, 'lineups', 'A training camp request closed',
      'You were set to play for the ' || coalesce(v_club, 'club') || ' ' || public._market_pool_game_words(r.game_id, r.team_id)
      || '. ' || c_why || case when v_off > 0 then ' You are off that game''s lineup.' else '' end, 'game', r.game_id::text);
  end loop;
  /* one notice a club, to its three seats and never to its Discord room (p_room false) */
  for r in select x.team_id, count(*) as n, count(*) filter (where x.was = 'accepted') as a from pg_temp.camp_closed x group by 1 loop
    perform public.club_notify(r.team_id, 'lineups', 'Training camp requests closed',
      'Your club''s ' || case when r.n = 1 then 'request for a later game day has closed' else r.n || ' requests for later game days have closed' end
      || case when r.a > 0 then ', ' || r.a || ' of them accepted' else '' end
      || '. A camp player is requested only on the day of the game (Rule S2.5). Ask again that day, before the night''s lineups lock.',
      null, 'camp', null, null, false);
  end loop;
end $close$;

-- self-check: both bodies hold the new words once, kept their grants, and no request is open for a later day
do $check$
begin
  if position('hint = ''game_day''' in (select p.prosrc from pg_proc p where p.oid = 'public.market_pool_request(uuid,uuid,uuid)'::regprocedure)) = 0
     or position('ask again on the day of the game, until' in (select p.prosrc from pg_proc p where p.oid = 'public._market_pool_sweep(uuid)'::regprocedure)) = 0 then
    raise exception 'v6.19: a new sentence is missing';
  end if;
  if not has_function_privilege('authenticated', 'public.market_pool_request(uuid,uuid,uuid)', 'execute')
     or has_function_privilege('anon', 'public.market_pool_request(uuid,uuid,uuid)', 'execute')
     or has_function_privilege('authenticated', 'public._market_pool_sweep(uuid)', 'execute') then
    raise exception 'v6.19: a grant changed';
  end if;
  if exists (select 1 from public.market_pool_requests q join public.games g on g.id = q.game_id
              where q.status in ('pending', 'accepted')
                and (g.scheduled_at at time zone 'America/New_York')::date > (clock_timestamp() at time zone 'America/New_York')::date) then
    raise exception 'v6.19: a request is still open for a later day';
  end if;
end $check$;
