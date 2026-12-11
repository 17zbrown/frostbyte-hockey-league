-- v5.30 (2026-12-11): the Season 2 lineup deadline for every game of a night is the night's lock, 30 minutes before the
-- night's first puck drop.
--
-- Commissioner, 2026-12-11, after reading how the deadline works (each game's own lock, 30 minutes before its own puck drop,
-- v4.59): "Can you make the deadline for all 3 games each night to be 30 minutes before the first game?"
--
-- Why: until now a club had until 9:05 PM ET to set the 9:35 game and until 9:40 PM ET for the 10:10 game. The office already
-- asked every club to file the whole night by the night's first lock (Rule 5.1, a courtesy since 2026-09-22), and the
-- training camp requests, the server picks and the lobby codes all close or release at that same moment
-- (public.night_lock_at, the one definition). The deadline now joins them.
-- What changes (market seasons only, public.market_on; Season 1 is complete and keeps its rules):
--   1. public._market_lineup_forfeits rules every game of a night ONCE, 5 seconds after the night's lock, instead of 5
--      seconds after the game's own lock. A club without a full six on file for a game at the night's lock forfeits that
--      game 1-0; neither club with six voids it (Rule 3.2, unchanged). Its staff note names the night's deadline.
--   2. public.set_game_lineup: from the night's lock until the game is ruled, a club whose sheet for the game does not name
--      six cannot complete it (it was from the game's own lock), so the ruling reads what was on file at the deadline. A club
--      that was set may still change players.
--   3. public.clear_game_lineup: a sheet can be withdrawn only before the night's lock (it was the game's own lock).
--      Withdrawn after the deadline, a game would stand ruled set with no sheet behind it.
--   4. public.mgmt_request_move: the approval notice tells the Owner the night's deadline for a queued sheet.
--   5. public.night_lock_at and the market_lineup_deadlines table say that the night's lock is now the deadline too.
--   6. The notices that tell a club to refill a sheet name the night's deadline: public._series_limit_sweep (a player at the
--      playoff series limit; v4.80 ruled the refill is due "before the lineup deadline") and public.market_pool_answer (a
--      pool player who backs out). The comments of public._market_guest_off_sheet and public.market_pool_withdraw follow.
-- NOT changed: each game's own lock, 30 minutes before its own puck drop, which publishes its sheet to the opponent and from
-- which a change is reported to the opponent (Rule 5.3, the game_lineups read policy, _post_lock_notices); the players'
-- "You are dressed" notice, which names that publication time; the forfeit itself (1-0, one #game-scores line, ruled once,
-- a reversal stands); the office, which may file or change a sheet at any time before the game is played (v3.79).
-- The site, the Discord reminders (jobs/discord-scheduler.js) and the rulebook (Rules 3.2, 5.1, 5.3, 8.3, S2.5, S2.7) change in the
-- same version. Nothing here posts to Discord.
--
-- Applied 2026-12-11 as migration v530_night_lineup_deadline (main session, apply_migration): success, every self-check
-- passed; the nine live functions then carried this record's text byte for byte (8 of 8 patches, the ruling in full), and
-- tools/sql/grant-audit.sql returned zero rows.
-- Rehearsal: sql/2026-12-11-night-lineup-deadline-v530.rehearsal.sql.
-- REHEARSAL (2026-12-11, main session, one transaction through `supabase db query -f`, rolled back), run again after patches 6
-- to 9 joined the record: raised "REHEARSAL OK (rolled back): R0 before: per-game deadline in the ruling and the save; R1
-- record ran; W world built; T1 before the deadline A filed five for G4 and withdrew them; T2 C refused completing G2 after
-- the night's lock: The lineup deadline for this game passed at 5:00 PM ET, 30 minutes before the night's first game. A club
-- without a full lineup of six for a game by then forfeits that game.; T3 A refused withdrawing G2; T4 A changed its set G2
-- sheet; T5 G1 set, G2 forfeited by C 1-0, G3 voided, all at the night's lock, G4 not ruled; T6 the night's lock held". The
-- first run (patches 1 to 5) raised the same. Afterwards production still had the v4.59 ruling (md5 unchanged), no Season 2
-- games, 14 Season 2 roster spots, the draft in setup and no rulings.

create or replace function pg_temp.v530_patch(p_fn text, p_a text, p_b text) returns void language plpgsql as $h$
declare v_old text := pg_get_functiondef(p_fn::regprocedure); v_new text; n int;
begin
  n := (length(v_old) - length(replace(v_old, p_a, ''))) / length(p_a);
  if n <> 1 then raise exception 'v5.30: the % anchor matched % times', p_fn, n; end if;
  execute replace(v_old, p_a, p_b);
  v_new := pg_get_functiondef(p_fn::regprocedure);
  if replace(v_new, p_b, p_a) <> v_old then raise exception 'v5.30: % changed by more than its patch', p_fn; end if;
end $h$;

-- 1. the ruling, in full: the live text it replaces is the one this record was written from (v4.59's, unchanged since)
do $guard$
begin
  if md5(pg_get_functiondef('public._market_lineup_forfeits(uuid)'::regprocedure)) <> 'abb523dce17bf15510d3d5ddcb77777f' then
    raise exception 'v5.30: _market_lineup_forfeits changed since this record was written; rewrite the record from the live text';
  end if;
end
$guard$;

create or replace function public._market_lineup_forfeits(p_season uuid)
returns text[] language plpgsql volatile security definer set search_path to '' as $f$
/* v4.59 (commissioner, 2026-11-24: "If a team does not set their initial lineup for that game before the deadline to set the
   lineups, that team forfeits the game."): a market_tick step. Decisions (2026-11-24): the deadline is each game's own
   lineup lock, 30 minutes before its puck drop (the lock set_game_lineup applies, Rule 5.3); a lineup is set only when it
   names a full six; the forfeit applies in every stage, playoffs included; and each game is ruled ONCE, at that lock.
   v5.30 (commissioner, 2026-12-11: "Can you make the deadline for all 3 games each night to be 30 minutes before the first
   game?"): the deadline for every game of a night is now the NIGHT's lock, public.night_lock_at (30 minutes before the
   night's first puck drop, the one definition, when the camp requests close and the server picks freeze), not each game's
   own lock. "The lock" below means that deadline. Each game still publishes its sheet at its own lock, 30 minutes before
   its own puck drop (Rule 5.3); only the deadline moved.
   The ruling is a row in public.market_lineup_deadlines (game and night), written in the same block as its result, and a
   game with a row for its night is never ruled again: a reversal or a reopen by the office stands (review, 2026-11-24:
   without the row the next tick forfeited a reversed game again), and a sheet the league changes after the ruling (a series limit pull,
   a roster removal, a suspension, a closed guest request) never forfeits a club that was set at the lock. A game
   postponed to another night is ruled again at its new night's lock; one moved within its night keeps its ruling.
   A club without a full six forfeits 1-0, the result declare_forfeit writes (Rule 3.2); where neither club had one, the
   game is voided (Rule 3.2: "The league does not record double forfeits."). The games row is the machinery: its
   triggers post the one #game-scores line ("Final (forfeit)" or "Voided", notify_discord_game_final), count suspensions,
   flag club forfeits and settle the standings. A game with a box score already in gets its row and no result: the
   officials rule it. Each game runs in its own block, and a failure is returned to the tick, which records it for the
   watchdog (the game is retried on the next tick: its row rolled back with it).
   A side is set when its sheet names six, or when the sheet changed after the lock (updated_at): from the lock until the
   ruling set_game_lineup lets a club change its sheet only if it named six (v5.30: from the night's lock, the same moment
   as here), so a change after the lock is a club that had six at the lock, the league office filing (v3.79), or a league
   pull (every puller stamps updated_at), and none of those may cost the club a forfeit.
   The ruling waits 5 seconds past the lock: set_game_lineup judges the lock at its transaction's start, so a sheet saved
   just before the lock has committed before the ruling reads it.
   shortcut: a sheet short of six at the lock that a league pull touches in the seconds before the ruling counts as set
   (updated_at cannot tell the two apart), revisit if a lineup history is ever kept
   shortcut: a game is ruled only between the night's lock and its own puck drop, so a tick down for that whole stretch
   rules nothing (no forfeit), revisit if the watchdog ever reports a market-tick outage on a game night
   shortcut: a game the office moves onto a night whose lock has passed (v4.59: or to start within 30 minutes) is ruled at
   once, so the office files its sheets first (v3.79) or moves it to a night still open, revisit if same-night
   reschedules become routine */
declare r record; v_lock timestamptz; v_night date; v_home boolean; v_away boolean; v_box boolean; v_win uuid; v_lose uuid;
        v_hn text; v_an text; v_desc text; v_when text; v_due text; v_err text[] := '{}';
begin
  for r in
    select g.id, g.home_team_id, g.away_team_id, g.scheduled_at, g.week, g.stage, g.ea_match_id from public.games g
     where g.season_id = p_season and g.status = 'scheduled' and not coalesce(g.voided, false) and g.scheduled_at is not null
       and clock_timestamp() < g.scheduled_at
       and clock_timestamp() >= public.night_lock_at(g.season_id, (g.scheduled_at at time zone 'America/New_York')::date) + interval '5 seconds'
       and not exists (select 1 from public.market_lineup_deadlines d
                        where d.game_id = g.id and d.night = (g.scheduled_at at time zone 'America/New_York')::date)
     order by g.scheduled_at, g.id
     for update of g skip locked
  loop
    begin
      v_night := (r.scheduled_at at time zone 'America/New_York')::date;
      v_lock := public.night_lock_at(p_season, v_night);   -- v5.30: the night's lock, the deadline for each of its games
      v_due := to_char(v_lock at time zone 'America/New_York', 'FMHH12:MI AM') || ' ET';
      v_home := exists (select 1 from public.game_lineups gl where gl.game_id = r.id and gl.team_id = r.home_team_id
                          and (num_nonnulls(gl.center, gl.lw, gl.rw, gl.ld, gl.rd, gl.goalie) = 6 or gl.updated_at > v_lock));
      v_away := exists (select 1 from public.game_lineups gl where gl.game_id = r.id and gl.team_id = r.away_team_id
                          and (num_nonnulls(gl.center, gl.lw, gl.rw, gl.ld, gl.rd, gl.goalie) = 6 or gl.updated_at > v_lock));
      v_box := r.ea_match_id is not null or exists (select 1 from public.game_stats s where s.game_id = r.id);
      insert into public.market_lineup_deadlines (game_id, night, season_id, lock_at, home_set, away_set, outcome)
        values (r.id, v_night, p_season, v_lock, v_home, v_away,
                case when v_box then 'officials' when v_home and v_away then 'set' when v_home or v_away then 'forfeit' else 'void' end);
      continue when v_box or (v_home and v_away);
      select t.name into v_hn from public.teams t where t.id = r.home_team_id;
      select t.name into v_an from public.teams t where t.id = r.away_team_id;
      v_when := to_char(r.scheduled_at at time zone 'America/New_York', 'Dy, Mon FMDD, FMHH12:MI AM') || ' ET';
      if not v_home and not v_away then
        update public.games set home_score = 0, away_score = 0, went_ot = false, forfeit_team_id = null, voided = true,
               ea_match_id = null, status = 'final'
         where id = r.id;
        v_desc := 'Voided: neither the ' || coalesce(v_hn, 'home club') || ' nor the ' || coalesce(v_an, 'away club')
          || ' had a full lineup of six set by the night''s lineup deadline (' || v_due || ') for the ' || v_when
          || ' game, so it has no result (the league does not record double forfeits).'
          /* review, 2026-11-24: nothing reschedules a playoff game, so the staff note says the series needs one */
          || case when r.stage = 'playoff' then ' This is a playoff game, so the series needs the league office to reschedule it.' else '' end;
      else
        v_win := case when v_home then r.home_team_id else r.away_team_id end;
        v_lose := case when v_home then r.away_team_id else r.home_team_id end;
        update public.games set home_score = case when home_team_id = v_win then 1 else 0 end,
               away_score = case when away_team_id = v_win then 1 else 0 end,
               went_ot = false, forfeit_team_id = v_lose, voided = false, ea_match_id = null, status = 'final'
         where id = r.id;
        v_desc := 'Forfeit: the ' || coalesce(case when v_home then v_hn else v_an end, 'club') || ' win 1-0 over the '
          || coalesce(case when v_home then v_an else v_hn end, 'club') || ', who had no full lineup of six set by the night''s lineup deadline ('
          || v_due || ') for the ' || v_when || ' game.';
      end if;
      perform public.log_admin_action('lineup_deadline_forfeit', 'game', r.id::text,
        jsonb_build_object('ruling', v_desc, 'voided', not v_home and not v_away, 'week', r.week, 'stage', r.stage,
                           'forfeited_by', case when v_home = v_away then null
                                                else (select t.code from public.teams t where t.id = v_lose) end));
      perform public.notify_staff_ch('casework', '**Lineup deadline** (automatic, at the night''s lineup deadline): ' || v_desc, false);
    exception when others then
      v_err := v_err || ('lineup deadline, game ' || r.id::text || ': ' || sqlerrm);
    end;
  end loop;
  return v_err;
end $f$;

-- 2. the lineup save: a club short of six cannot complete its sheet from the night's lock until the ruling
select pg_temp.v530_patch('public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)',
$a$  if v_locked and public.market_on(v_game.season_id) and not public.is_commissioner()
     and num_nonnulls(v_old.center, v_old.lw, v_old.rw, v_old.ld, v_old.rd, v_old.goalie) < 6
     and not exists (select 1 from public.market_lineup_deadlines d where d.game_id = p_game
                       and d.night = (v_game.scheduled_at at time zone 'America/New_York')::date) then
    raise exception 'The lineup deadline for this game passed at % ET. A club without a full lineup of six by then forfeits the game.',
      to_char(v_lock at time zone 'America/New_York', 'FMHH12:MI AM') using errcode = '42501', hint = 'lineup_deadline';
  end if;
$a$,
$b$  /* v5.30 (commissioner, 2026-12-11: "Can you make the deadline for all 3 games each night to be 30 minutes before the first
     game?"): the deadline is now the night's lock (public.night_lock_at, 30 minutes before the night's first puck drop) for
     every game of the night, not the game's own lock. v_lock and v_locked stay the game's own lock, which publishes the
     sheet and starts the post-lock notices (Rule 5.3). */
  if public.market_on(v_game.season_id) and not public.is_commissioner()
     and now() >= public.night_lock_at(p_game)
     and num_nonnulls(v_old.center, v_old.lw, v_old.rw, v_old.ld, v_old.rd, v_old.goalie) < 6
     and not exists (select 1 from public.market_lineup_deadlines d where d.game_id = p_game
                       and d.night = (v_game.scheduled_at at time zone 'America/New_York')::date) then
    raise exception 'The lineup deadline for this game passed at % ET, 30 minutes before the night''s first game. A club without a full lineup of six for a game by then forfeits that game.',
      to_char(public.night_lock_at(p_game) at time zone 'America/New_York', 'FMHH12:MI AM') using errcode = '42501', hint = 'lineup_deadline';
  end if;
$b$);

-- 3. the withdraw: before the night's lock only, in a market season
select pg_temp.v530_patch('public.clear_game_lineup(uuid,uuid)',
$a$  if now() >= v_lock and not is_commissioner() then
    raise exception 'This lineup locked at % ET. A locked sheet is the lineup of record and cannot be withdrawn; swap a player with an emergency call-up instead (Rule 5.3).',
      to_char(v_lock at time zone 'America/New_York', 'FMHH12:MI AM') using errcode = '42501';
  end if;
$a$,
$b$  if now() >= v_lock and not is_commissioner() then
    raise exception 'This lineup locked at % ET. A locked sheet is the lineup of record and cannot be withdrawn; swap a player with an emergency call-up instead (Rule 5.3).',
      to_char(v_lock at time zone 'America/New_York', 'FMHH12:MI AM') using errcode = '42501';
  end if;
  /* v5.30 (commissioner, 2026-12-11: "Can you make the deadline for all 3 games each night to be 30 minutes before the first
     game?"): in a market season the night's lock (public.night_lock_at) is the lineup deadline for every game of the night
     (Rule 5.3), so a sheet can be withdrawn only before it. Withdrawn after it, the game would stand ruled set
     (public._market_lineup_forfeits) with no sheet behind it; a club that was set may still swap players (set_game_lineup). */
  if public.market_on(v_game.season_id) and not public.is_commissioner() and now() >= public.night_lock_at(p_game) then
    raise exception 'The lineup deadline for this game passed at % ET, 30 minutes before the night''s first game, so its lineup can no longer be withdrawn. You can still swap players in it (Rule 5.3).',
      to_char(public.night_lock_at(p_game) at time zone 'America/New_York', 'FMHH12:MI AM') using errcode = '42501', hint = 'lineup_deadline';
  end if;
$b$);

-- 4. the approval notice names the night's deadline
select pg_temp.v530_patch('public.mgmt_request_move(text,text,jsonb,text)',
$a$    || coalesce((select ' The lineup deadline for that game is '
                        || to_char((g.scheduled_at - interval '30 minutes') at time zone 'America/New_York', 'Dy, Mon FMDD, FMHH12:MI AM')
                        || ' ET: approve before then, because a club without a full lineup of six at the deadline forfeits the game.'
$a$,
$b$    /* v5.30 (commissioner, 2026-12-11): the deadline is the night's lock (public.night_lock_at), 30 minutes before the
       night's first game, for every game of the night */
    || coalesce((select ' The lineup deadline for that game is '
                        || to_char(public.night_lock_at(g.id) at time zone 'America/New_York', 'Dy, Mon FMDD, FMHH12:MI AM')
                        || ' ET, 30 minutes before the night''s first game: approve before then, because a club without a full lineup of six at the deadline forfeits the game.'
$b$);

-- 5. the night's lock says it is the deadline too
select pg_temp.v530_patch('public.night_lock_at(uuid,date)',
$a$     Season 1 has no rulings, so its locks are unchanged. */
$a$,
$b$     Season 1 has no rulings, so its locks are unchanged. */
  /* v5.30 (commissioner, 2026-12-11: "Can you make the deadline for all 3 games each night to be 30 minutes before the first
     game?"): in a market season this is also the lineup deadline for every game of the night (Rule 5.3), so each game of a
     night is ruled at this lock (public._market_lineup_forfeits) and every ruling of the night keeps it. */
$b$);

-- 6. the series-limit pull tells the club to refill by the night's deadline (v4.80: before the lineup deadline)
select pg_temp.v530_patch('public._series_limit_sweep(uuid,integer)',
$a$    if public.market_on(p_season) and now() < s.scheduled_at - interval '30 minutes' then
      v_tail := ' Fill the open spot before the lineup lock at '
        || to_char((s.scheduled_at - interval '30 minutes') at time zone 'America/New_York', 'FMHH12:MI AM') || ' ET (Rule 5.3).';
    end if;
$a$,
$b$    /* v5.30 (commissioner, 2026-12-11): the lineup deadline is the night's lock (public.night_lock_at), 30 minutes before the
       night's first game, for every game of the night; the refill is due by it (v4.80: "before the lineup deadline") */
    if public.market_on(p_season) and now() < public.night_lock_at(s.game_id) then
      v_tail := ' Fill the open spot before the night''s lineup deadline at '
        || to_char(public.night_lock_at(s.game_id) at time zone 'America/New_York', 'FMHH12:MI AM') || ' ET, 30 minutes before the night''s first game (Rules 3.2 and 8.3).';
    end if;
$b$);

-- 7. a pool player who backs out: the club refiles by the night's deadline
select pg_temp.v530_patch('public.market_pool_answer(uuid,boolean)',
$a$        || case when v_off > 0 then ' They came off that game''s lineup: refile it with a full six before its lineup lock, or the club forfeits the game.'
$a$,
$b$        /* v5.30 (commissioner, 2026-12-11): the deadline is the night's lock for every game of the night */
        || case when v_off > 0 then ' They came off that game''s lineup: refile it with a full six before the night''s lineup deadline, 30 minutes before the night''s first game, or the club forfeits the game.'
$b$);

-- 8. and 9. the guest-off-sheet helper and the withdraw door say the deadline in their comments
select pg_temp.v530_patch('public._market_guest_off_sheet(uuid,uuid,uuid)',
$a$   to refile (a sheet short of six at the game's lineup lock forfeits the game). The one place this is written: the
$a$,
$b$   to refile (a sheet short of six at the lineup deadline forfeits the game; v5.30: the night's lock, public.night_lock_at).
   The one place this is written: the
$b$);
select pg_temp.v530_patch('public.market_pool_withdraw(uuid)',
$a$   (public._market_guest_off_sheet; the club refiles, since a sheet short of six at the game's lock forfeits it), the
$a$,
$b$   (public._market_guest_off_sheet; the club refiles, since a sheet short of six at the lineup deadline forfeits it; v5.30:
   the night's lock, public.night_lock_at), the
$b$);

comment on table public.market_lineup_deadlines is 'v4.59: the lineup deadline, ruled ONCE per game and night by market_tick (public._market_lineup_forfeits): whether each club had a full six, and what followed (set: both had one; forfeit; void: neither; officials: a box score was already in, so no result). v5.30: the deadline, and lock_at, is the night''s lock (public.night_lock_at, 30 minutes before the night''s first puck drop) for every game of the night; until v5.30 it was each game''s own lineup lock. The tick never rules a game again on that night, so a reversal or a reopen by the office stands and a sheet the league changes after the lock never forfeits a club. night_lock_at keeps each ruled lock, so voiding or moving a game after its lock never moves the night''s lock. Office only: RLS on, no policy, no API grant.';

do $check$
declare f text := pg_get_functiondef('public._market_lineup_forfeits(uuid)'::regprocedure);
        s text := pg_get_functiondef('public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)'::regprocedure);
        c text := pg_get_functiondef('public.clear_game_lineup(uuid,uuid)'::regprocedure);
        m text := pg_get_functiondef('public.mgmt_request_move(text,text,jsonb,text)'::regprocedure);
        t text := pg_get_functiondef('public.market_tick()'::regprocedure);
        w text := pg_get_functiondef('public._series_limit_sweep(uuid,integer)'::regprocedure);
        q text := pg_get_functiondef('public.market_pool_answer(uuid,boolean)'::regprocedure);
begin
  if position('clock_timestamp() >= public.night_lock_at(g.season_id, (g.scheduled_at at time zone ''America/New_York'')::date) + interval ''5 seconds''' in f) = 0
     or position('v_lock := public.night_lock_at(p_season, v_night);' in f) = 0
     or position('g.scheduled_at - interval ''30 minutes''' in f) > 0 then
    raise exception 'v5.30 check: the ruling does not read the night''s lock';
  end if;
  if position('and now() >= public.night_lock_at(p_game)' in s) = 0 or position('if v_locked and public.market_on(' in s) > 0
     or position('v_lock := v_game.scheduled_at - interval ''30 minutes'';' in s) = 0 then
    raise exception 'v5.30 check: set_game_lineup''s deadline is not the night''s lock, or its own lock is gone';
  end if;
  if position('public.market_on(v_game.season_id) and not public.is_commissioner() and now() >= public.night_lock_at(p_game)' in c) = 0 then
    raise exception 'v5.30 check: clear_game_lineup does not close at the night''s lock';
  end if;
  if position('to_char(public.night_lock_at(g.id) at time zone' in m) = 0 then
    raise exception 'v5.30 check: the approval notice does not name the night''s lock';
  end if;
  if position('now() < public.night_lock_at(s.game_id) then' in w) = 0 or position('before the night''''s lineup deadline at ' in w) = 0
     or position('refile it with a full six before the night''''s lineup deadline' in q) = 0 or position('before its lineup lock' in q) > 0 then
    raise exception 'v5.30 check: a refill notice does not name the night''s deadline';
  end if;
  if position('public._market_lineup_forfeits(v_season)' in t) = 0 then
    raise exception 'v5.30 check: market_tick no longer runs the lineup deadline';
  end if;
  if (select bool_and(prosecdef) from pg_proc where oid in ('public._market_lineup_forfeits(uuid)'::regprocedure,
        'public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)'::regprocedure, 'public.clear_game_lineup(uuid,uuid)'::regprocedure,
        'public.mgmt_request_move(text,text,jsonb,text)'::regprocedure, 'public.night_lock_at(uuid,date)'::regprocedure,
        'public._series_limit_sweep(uuid,integer)'::regprocedure, 'public.market_pool_answer(uuid,boolean)'::regprocedure,
        'public._market_guest_off_sheet(uuid,uuid,uuid)'::regprocedure, 'public.market_pool_withdraw(uuid)'::regprocedure)) is not true then
    raise exception 'v5.30 check: a patched function is no longer SECURITY DEFINER';
  end if;
  if has_function_privilege('anon', 'public._market_lineup_forfeits(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public._market_lineup_forfeits(uuid)', 'execute') then
    raise exception 'v5.30 check: the ruling is callable through the API';
  end if;
  if not exists (select 1 from cron.job where jobname = 'market-tick' and active) then
    raise exception 'v5.30 check: the market-tick job is not scheduled';
  end if;
end
$check$;
