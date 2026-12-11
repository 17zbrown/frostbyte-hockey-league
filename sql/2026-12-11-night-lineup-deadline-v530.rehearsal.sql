-- Rehearsal for sql/2026-12-11-night-lineup-deadline-v530.sql. The main session runs it on production as ONE transaction
-- that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2). Agents never run
-- it. Its world adds rosters, games and sheets to Season 2 and runs the lineup deadline step, which writes notices and
-- queues #game-scores and staff posts through pg_net; pg_net is transactional, so nothing leaves.
--
-- The record's text from "create or replace function pg_temp.v530_patch" on is carried below byte for byte between the
-- markers (tools/night-lineup-deadline-v530.test.cjs pins it).
--
--   R0 before: the ruling and the lineup save read each game's own lock; the withdraw does not read the night's lock.
--   R1 the record runs (its patches and its self-checks).
--   W  the world: the first three Season 2 clubs (A, B, C), six rostered players each (C, LW, RW, LD, RD, G), and two
--      nights. Tonight: G1 A-B 25 minutes out, G2 A-C 65 minutes out, G3 B-C 105 minutes out, so the night's lock (G1 less
--      30 minutes) passed 5 minutes ago while G2 and G3 are still before their own locks. Tomorrow: G4 A-B at 9:00 PM ET.
--      Sheets on file from an hour ago: G1 A six, B six; G2 A six, C five (no goaltender); G3 none.
--   T1 before the deadline (G4): A's Owner files five and withdraws them.
--   T2 after the night's lock, 35 minutes before G2's own lock: C's Owner cannot complete C's five for G2 (hint
--      lineup_deadline); before v5.30 this was allowed until G2's own lock.
--   T3 A's Owner cannot withdraw A's G2 sheet (hint lineup_deadline).
--   T4 A, set, may still change its G2 sheet (the six in other slots).
--   T5 the ruling: G1 set, G2 forfeited by C 1-0, G3 voided, every row at the night's lock, G4 not ruled, no errors.
--   T6 the night's lock stays G1 less 30 minutes after G3 is voided.
--   (The refill notices of patches 6 and 7 are text only; the record's self-checks pin them.)
--
-- REHEARSAL result: see the record's header.

begin;

do $r0$
declare f text := pg_get_functiondef('public._market_lineup_forfeits(uuid)'::regprocedure);
        s text := pg_get_functiondef('public.set_game_lineup(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean)'::regprocedure);
        c text := pg_get_functiondef('public.clear_game_lineup(uuid,uuid)'::regprocedure);
begin
  if position('clock_timestamp() >= g.scheduled_at - interval ''30 minutes'' + interval ''5 seconds''' in f) = 0 then
    raise exception 'R0: the ruling does not read each game''s own lock';
  end if;
  if position('if v_locked and public.market_on(v_game.season_id) and not public.is_commissioner()' in s) = 0 then
    raise exception 'R0: the lineup save does not read the game''s own lock';
  end if;
  if position('night_lock_at' in c) > 0 then raise exception 'R0: the withdraw already reads the night''s lock'; end if;
  perform set_config('rh.log', 'R0 before: per-game deadline in the ruling and the save', true);
end $r0$;

-- ===== the record, byte for byte =====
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
-- ===== end of the record =====

do $r1$ begin perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran', true); end $r1$;

-- W the world
do $w$
declare v_s2 uuid := (select id from public.seasons where number = 2); v_tz text := 'America/New_York';
        v_t uuid[]; v_own uuid[] := '{}'; v_o uuid; v_pos text[] := array['C','LW','RW','LD','RD','G']; v_p uuid[]; v_pp uuid;
        i int; j int; v_t0 timestamptz := date_trunc('minute', now()); v_today date := (now() at time zone 'America/New_York')::date;
        v_id uuid;
begin
  if v_s2 is null or not public.market_on(v_s2) then raise exception 'world: Season 2 must be a market season'; end if;
  if exists (select 1 from public.games g where g.season_id = v_s2 and (g.scheduled_at at time zone v_tz)::date in (v_today, v_today + 1)) then
    raise exception 'world: Season 2 has a game today or tomorrow; run this rehearsal on another day';
  end if;
  if ((v_t0 + interval '110 minutes') at time zone v_tz)::date <> v_today then
    raise exception 'world: run this rehearsal earlier in the ET day (tonight''s three games must fall on one night)';
  end if;
  if exists (select 1 from public.games g where g.season_id = v_s2 and g.status = 'scheduled' and not coalesce(g.voided, false)
               and g.scheduled_at is not null and public.night_lock_at(g.id) <= now()) then
    raise exception 'world: a real Season 2 game is past its night''s lock, and the ruling would rule it';
  end if;
  if exists (select 1 from public.draft_state where season_number = 2) then
    update public.draft_state set status = 'complete' where season_number = 2;
  else
    insert into public.draft_state (season_number, status) values (2, 'complete');
  end if;
  select array_agg(x.id order by x.code) into v_t
    from (select t.id, t.code from public.teams t join public.team_seasons ts on ts.team_id = t.id and ts.season_id = v_s2
           order by t.code limit 3) x;
  if coalesce(cardinality(v_t), 0) < 3 then raise exception 'world: Season 2 has fewer than three clubs'; end if;
  for i in 1 .. 3 loop
    select t.owner_profile_id into v_o from public.teams t where t.id = v_t[i];
    if v_o is null or public.is_suspended(v_o)
       or exists (select 1 from public.profiles p where p.id = v_o and (coalesce(p.role::text, '') in ('staff', 'commissioner') or coalesce(p.banned, false))) then
      raise exception 'world: club % has no Owner who is a plain, unsuspended member', i;
    end if;
    v_own := v_own || v_o;
  end loop;
  /* six players a club, one at each registered position, from Season 2 sign-ups on no roster and in no seat */
  for i in 1 .. 3 loop
    v_p := '{}';
    for j in 1 .. 6 loop
      select r.profile_id into v_pp
        from public.season_registrations r join public.profiles p on p.id = r.profile_id
       where r.season_id = v_s2 and r.status <> 'declined' and r.position::text = v_pos[j]
         and not coalesce(p.banned, false) and coalesce(p.role::text, '') not in ('staff', 'commissioner') and not public.is_suspended(r.profile_id)
         and not exists (select 1 from public.roster_spots rs where rs.season_id = v_s2 and rs.profile_id = r.profile_id)
         and not exists (select 1 from public.teams t where r.profile_id in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id))
       order by r.created_at, r.profile_id limit 1;
      if v_pp is null then raise exception 'world: no free Season 2 sign-up at %', v_pos[j]; end if;
      insert into public.roster_spots (season_id, team_id, profile_id, jersey_number, position, salary, origin)
        values (v_s2, v_t[i], v_pp, public._market_jersey(v_s2, v_t[i]),
                (select r.position from public.season_registrations r where r.season_id = v_s2 and r.profile_id = v_pp), 750000, 'draft');
      v_p := v_p || v_pp;
    end loop;
    perform set_config('rh.p' || i, v_p::text, true);   -- {C, LW, RW, LD, RD, G}
  end loop;
  perform set_config('rh.s2', v_s2::text, true);
  perform set_config('rh.a', v_t[1]::text, true); perform set_config('rh.b', v_t[2]::text, true); perform set_config('rh.c', v_t[3]::text, true);
  perform set_config('rh.oa', v_own[1]::text, true); perform set_config('rh.ob', v_own[2]::text, true); perform set_config('rh.oc', v_own[3]::text, true);
  insert into public.games (season_id, week, home_team_id, away_team_id, scheduled_at, stage)
    values (v_s2, 1, v_t[1], v_t[2], v_t0 + interval '25 minutes', 'regular') returning id into v_id;
  perform set_config('rh.g1', v_id::text, true);
  insert into public.games (season_id, week, home_team_id, away_team_id, scheduled_at, stage)
    values (v_s2, 1, v_t[1], v_t[3], v_t0 + interval '65 minutes', 'regular') returning id into v_id;
  perform set_config('rh.g2', v_id::text, true);
  insert into public.games (season_id, week, home_team_id, away_team_id, scheduled_at, stage)
    values (v_s2, 1, v_t[2], v_t[3], v_t0 + interval '105 minutes', 'regular') returning id into v_id;
  perform set_config('rh.g3', v_id::text, true);
  insert into public.games (season_id, week, home_team_id, away_team_id, scheduled_at, stage)
    values (v_s2, 1, v_t[1], v_t[2], ((v_today + 1)::text || ' 21:00')::timestamp at time zone v_tz, 'regular') returning id into v_id;
  perform set_config('rh.g4', v_id::text, true);
  perform set_config('rh.lock', (v_t0 - interval '5 minutes')::text, true);
  /* the sheets, on file from an hour ago (before the night's lock) */
  insert into public.game_lineups (game_id, team_id, season_id, center, lw, rw, ld, rd, goalie, updated_by, updated_at, post_lock, post_lock_count, penalties_owed)
  select g, tm, v_s2, p[1], p[2], p[3], p[4], p[5], case when keep_g then p[6] end, o, now() - interval '1 hour', false, 0, 0
    from (values (current_setting('rh.g1')::uuid, v_t[1], current_setting('rh.p1')::uuid[], v_own[1], true),
                 (current_setting('rh.g1')::uuid, v_t[2], current_setting('rh.p2')::uuid[], v_own[2], true),
                 (current_setting('rh.g2')::uuid, v_t[1], current_setting('rh.p1')::uuid[], v_own[1], true),
                 (current_setting('rh.g2')::uuid, v_t[3], current_setting('rh.p3')::uuid[], v_own[3], false)) s(g, tm, p, o, keep_g);
  if public.night_lock_at(current_setting('rh.g3')::uuid) <> v_t0 - interval '5 minutes' then
    raise exception 'world: tonight''s lock is not G1 less 30 minutes';
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; W world built', true);
end $w$;

-- T1 to T4 as the clubs' Owners
set local role authenticated;

do $t1$
declare p uuid[] := current_setting('rh.p1')::uuid[];
begin
  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('rh.oa'), 'role', 'authenticated')::text, true);
  perform public.set_game_lineup(current_setting('rh.g4')::uuid, current_setting('rh.a')::uuid, p[1], p[2], p[3], p[4], p[5], null);
  if not public.clear_game_lineup(current_setting('rh.g4')::uuid, current_setting('rh.a')::uuid) then
    raise exception 'T1 failed: A''s G4 sheet of five was not withdrawn before the deadline';
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; T1 before the deadline A filed five for G4 and withdrew them', true);
end $t1$;

do $t2$
declare p uuid[] := current_setting('rh.p3')::uuid[]; v_hint text; v_msg text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('rh.oc'), 'role', 'authenticated')::text, true);
  begin
    perform public.set_game_lineup(current_setting('rh.g2')::uuid, current_setting('rh.c')::uuid, p[1], p[2], p[3], p[4], p[5], p[6]);
  exception when others then get stacked diagnostics v_hint = pg_exception_hint, v_msg = message_text;
  end;
  if v_hint is distinct from 'lineup_deadline' then
    raise exception 'T2 failed: C completed its G2 sheet after the night''s lock (hint %, %)', v_hint, v_msg;
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; T2 C refused completing G2 after the night''s lock: ' || v_msg, true);
end $t2$;

do $t3$
declare v_hint text; v_msg text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('rh.oa'), 'role', 'authenticated')::text, true);
  begin
    perform public.clear_game_lineup(current_setting('rh.g2')::uuid, current_setting('rh.a')::uuid);
  exception when others then get stacked diagnostics v_hint = pg_exception_hint, v_msg = message_text;
  end;
  if v_hint is distinct from 'lineup_deadline' then
    raise exception 'T3 failed: A withdrew its G2 sheet after the night''s lock (hint %, %)', v_hint, v_msg;
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; T3 A refused withdrawing G2', true);
end $t3$;

do $t4$
declare p uuid[] := current_setting('rh.p1')::uuid[];
begin
  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('rh.oa'), 'role', 'authenticated')::text, true);
  perform public.set_game_lineup(current_setting('rh.g2')::uuid, current_setting('rh.a')::uuid, p[2], p[1], p[3], p[5], p[4], p[6]);
  perform set_config('rh.log', current_setting('rh.log') || '; T4 A changed its set G2 sheet', true);
  perform set_config('request.jwt.claims', '', true);
end $t4$;

reset role;

-- T5 the ruling, then T6 the night's lock
do $t5$
declare v_err text[]; v_lock timestamptz := current_setting('rh.lock')::timestamptz; r record;
begin
  v_err := public._market_lineup_forfeits(current_setting('rh.s2')::uuid);
  if cardinality(v_err) > 0 then raise exception 'T5 failed: the ruling returned errors %', v_err; end if;
  if (select outcome from public.market_lineup_deadlines where game_id = current_setting('rh.g1')::uuid) is distinct from 'set' then
    raise exception 'T5 failed: G1 was not ruled set'; end if;
  select g.status, g.home_score, g.away_score, g.forfeit_team_id, coalesce(g.voided, false) as voided, d.outcome into r
    from public.games g join public.market_lineup_deadlines d on d.game_id = g.id where g.id = current_setting('rh.g2')::uuid;
  if r.outcome is distinct from 'forfeit' or r.status <> 'final' or r.home_score <> 1 or r.away_score <> 0
     or r.forfeit_team_id is distinct from current_setting('rh.c')::uuid or r.voided then
    raise exception 'T5 failed: G2 was not forfeited 1-0 by C (%)', row_to_json(r);
  end if;
  select g.status, coalesce(g.voided, false) as voided, d.outcome into r
    from public.games g join public.market_lineup_deadlines d on d.game_id = g.id where g.id = current_setting('rh.g3')::uuid;
  if r.outcome is distinct from 'void' or not r.voided or r.status <> 'final' then raise exception 'T5 failed: G3 was not voided (%)', row_to_json(r); end if;
  if exists (select 1 from public.market_lineup_deadlines where game_id = current_setting('rh.g4')::uuid) then
    raise exception 'T5 failed: tomorrow''s G4 was ruled'; end if;
  if (select count(*) from public.market_lineup_deadlines
       where game_id in (current_setting('rh.g1')::uuid, current_setting('rh.g2')::uuid, current_setting('rh.g3')::uuid) and lock_at = v_lock) <> 3 then
    raise exception 'T5 failed: not every ruling of the night is at the night''s lock';
  end if;
  if public.night_lock_at(current_setting('rh.g2')::uuid) <> v_lock then raise exception 'T6 failed: the night''s lock moved'; end if;
  perform set_config('rh.log', current_setting('rh.log') || '; T5 G1 set, G2 forfeited by C 1-0, G3 voided, all at the night''s lock, G4 not ruled; T6 the night''s lock held', true);
end $t5$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
