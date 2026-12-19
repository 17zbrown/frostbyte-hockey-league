-- v5.96: Rule S2.5 (one game for the club before a waive or a trade) is tested on a trade BEFORE anyone moves.
--
-- Commissioner, 2026-12-18: "there seems to be an issue with teams getting errors for players they are attempting to
-- trade that show incorrect rulings. The players in this trade both had over the 1 game played minimum but still got
-- that error ... The one game played can be at any position."
--
-- Root cause (read-only diagnosis on production, 2026-12-18): accept_trade moves every player (move_player opens a new
-- roster_tenures row at the receiving club) and only then sets trades.status = 'accepted'. That UPDATE fires
-- guard_trade_insert, whose v3.68/v5.34 loop calls can_move_player for every player, now on their NEW club with a stay
-- that began a moment ago: zero games, so Rule S2.5 refused every Season 2 trade a club accepted. The league office was
-- exempt (v3.79), which is why the only two accepted Season 2 trades went through. Positions were never involved:
-- can_move_player counts any game_stats line for the club (skater or goalie). Real case: trade a5156f43, Taaaylorswift
-- (3 final Kraken games: Dec 16 9:00, 9:35, 10:10 PM ET) for Mr. Plow (2 final Panthers games: Dec 17 9:35, 10:10 PM
-- ET); the Panthers' acceptance was refused with "Taaaylorswift has not yet played a game for the Panthers", the club
-- the player was going TO.
--
-- Fix, one definition:
-- 1. public._trade_move_why(season, players, from_profile): the Rule S2.5 / Rule 2.4 test of a trade, the v3.79 office
--    exemption included (the acting commissioner, or a trade the league office proposed). It returns the first refusal
--    (can_move_player's own text) or null. can_move_player itself is unchanged: games for the club holding the player,
--    from the start of the current stay, any position, final regular-season games.
-- 2. guard_trade_insert calls it for a new offer and for any change to a proposed offer, as before, and no longer on the
--    proposed -> accepted step, which only accept_trade can take (guard_trade_status, app.trade_op = 'accept').
-- 3. accept_trade calls it after the staleness checks (each player is still on the club offering them) and before the
--    first move_player, so the test reads the clubs that hold the players.
-- Patched by exact-anchor replacement on the live definitions, each anchor asserted to match once (CLAUDE.md DB step 3).

create or replace function public._trade_move_why(p_season uuid, p_players uuid[], p_from_profile uuid)
 returns text
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare v_p uuid; v_why text;
begin
  /* v5.96: the one test of Rule S2.5 (and a season's Rule 2.4 minimum) for a trade, read BEFORE anyone moves.
     v3.79: never for a trade the league office proposed (read from the row) or accepts. */
  if public.is_commissioner() or public._is_commissioner_profile(p_from_profile) then return null; end if;
  foreach v_p in array coalesce(p_players, '{}'::uuid[]) loop
    v_why := public.can_move_player(p_season, v_p);
    if v_why is not null then return v_why; end if;
  end loop;
  return null;
end $function$;
revoke all on function public._trade_move_why(uuid, uuid[], uuid) from public, anon, authenticated;

create temp table _v596_patch (ord int primary key, fn text not null, a text not null, b text not null) on commit drop;
insert into _v596_patch (ord, fn, a, b) values
(1, 'public.guard_trade_insert()',
 $a$  if new.status in ('proposed', 'accepted')
     and not (public.is_commissioner() or public._is_commissioner_profile(new.from_profile_id)) then
    declare v_p uuid; v_why text;
    begin
      foreach v_p in array coalesce(new.offered_profile_ids, '{}'::uuid[]) || coalesce(new.requested_profile_ids, '{}'::uuid[]) loop
        v_why := public.can_move_player(new.season_id, v_p);
        if v_why is not null then raise exception '%', v_why using errcode = 'check_violation'; end if;
      end loop;
    end;
  end if;$a$,
 $b$  /* v5.96 (commissioner, 2026-12-18: "The players in this trade both had over the 1 game played minimum but still got
     that error"): accept_trade moves every player and only then sets the status, so testing the accepted row here read
     each player on their NEW club with a stay that had just begun, and refused every trade a club accepted. The
     proposed -> accepted step (only accept_trade takes it: guard_trade_status) is tested inside accept_trade before the
     moves, through the same public._trade_move_why. */
  if new.status in ('proposed', 'accepted')
     and not (tg_op = 'UPDATE' and old.status = 'proposed' and new.status = 'accepted'
              and coalesce(current_setting('app.trade_op', true), '') = 'accept') then
    declare v_why text;
    begin
      v_why := public._trade_move_why(new.season_id,
                 coalesce(new.offered_profile_ids, '{}'::uuid[]) || coalesce(new.requested_profile_ids, '{}'::uuid[]),
                 new.from_profile_id);
      if v_why is not null then raise exception '%', v_why using errcode = 'check_violation'; end if;
    end;
  end if;$b$),
(2, 'public.accept_trade(uuid)',
 $a$  /* v3.72 (Rule 2.1): each arrival takes the place of a departing player, so record which departing$a$,
 $b$  /* v5.96: Rule S2.5 (one game for the club that holds the player) is read here, with every player still on the club
     offering them (checked just above) and before the first move_player opens their stay at the other club. It was
     read after the moves (guard_trade_insert on the status change) and refused every trade a club accepted. */
  declare v_why text;
  begin
    v_why := public._trade_move_why(t.season_id,
               coalesce(t.offered_profile_ids, '{}'::uuid[]) || coalesce(t.requested_profile_ids, '{}'::uuid[]),
               t.from_profile_id);
    if v_why is not null then raise exception '%', v_why using errcode = 'check_violation'; end if;
  end;

  /* v3.72 (Rule 2.1): each arrival takes the place of a departing player, so record which departing$b$);

do $patch$
declare f text; r record; v_def text; n int;
begin
  for f in select fn from _v596_patch group by fn order by min(ord) loop
    v_def := pg_get_functiondef(f::regprocedure);
    for r in select * from _v596_patch where fn = f order by ord loop
      n := (length(v_def) - length(replace(v_def, r.a, ''))) / length(r.a);
      if n <> 1 then raise exception 'v5.96: % anchor % found % times', f, r.ord, n; end if;
      v_def := replace(v_def, r.a, r.b);
    end loop;
    execute v_def;
  end loop;
end $patch$;

-- Self-checks
do $check$
declare g text := pg_get_functiondef('public.guard_trade_insert()'::regprocedure);
        a text := pg_get_functiondef('public.accept_trade(uuid)'::regprocedure);
begin
  if position('public._trade_move_why(new.season_id' in g) = 0 or position('public.can_move_player' in g) > 0 then
    raise exception 'v5.96: guard_trade_insert does not test through _trade_move_why only';
  end if;
  if position('public._trade_move_why(t.season_id' in a) = 0
     or position('public._trade_move_why(t.season_id' in a) > position('perform public.move_player' in a) then
    raise exception 'v5.96: accept_trade does not test Rule S2.5 before the first move';
  end if;
  if has_function_privilege('anon', 'public._trade_move_why(uuid,uuid[],uuid)', 'execute')
     or has_function_privilege('authenticated', 'public._trade_move_why(uuid,uuid[],uuid)', 'execute') then
    raise exception 'v5.96: _trade_move_why is callable by a client role';
  end if;
end $check$;

-- Rehearsal (2026-12-18, production, one transaction ending in an uncaught raise; script in
-- sql/2026-12-18-trade-accept-s25-v596.rehearsal.sql). Results, verbatim:
--   1. A before patch: Mammoth Owner accepts: REFUSED: Rule S2.5: BORZY has not yet played a game for the Mammoth. ...
--      (BORZY plays for the Avalanche: the message named the club he was going TO, the reported bug, reproduced)
--   2. C after patch: Mammoth Owner accepts: ACCEPTED; Maniac -> Avalanche, BORZY -> Mammoth; status accepted
--   3. D Kraken offers Mr. Plow (0 Kraken games): REFUSED: Rule S2.5: Mr. Plow has not yet played a game for the Kraken. ...
--      (the rule itself still holds for a player who has not played for the club holding them)
--   Afterwards: offer 2eebcb6c still 'proposed', _trade_move_why absent, can_move_player unchanged: all rolled back.
