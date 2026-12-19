-- v5.96 rehearsal: production, one implicit transaction ending in an UNCAUGHT raise, so everything rolls back
-- (pg_net is transactional: nothing is sent). The inner BEGIN/EXCEPTION blocks only capture each probe's outcome.
-- Probes: the open Avalanche -> Mammoth offer 2eebcb6c (BORZY for Maniac, both have played for their clubs), accepted by
-- the Mammoth Owner (a club, not the office) before and after the patch; then the Kraken Owner offering Mr. Plow, who
-- has played no game for the Kraken since the Dec 18 trade (Rule S2.5 must still refuse).
create temp table _r (n serial, step text, result text);
do $a$ begin
  perform set_config('request.jwt.claims', '{"sub":"299a137e-db94-49f4-8ebc-f115d153bb52","role":"authenticated"}', true);
  begin perform public.accept_trade('2eebcb6c-0985-4aba-9616-2f269e2cd0b0'); insert into _r(step, result) values ('A before patch: Mammoth Owner accepts', 'ACCEPTED');
  exception when others then insert into _r(step, result) values ('A before patch: Mammoth Owner accepts', 'REFUSED: ' || sqlerrm); end;
end $a$;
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
do $c$ declare v text; begin
  perform set_config('request.jwt.claims', '{"sub":"299a137e-db94-49f4-8ebc-f115d153bb52","role":"authenticated"}', true);
  begin perform public.accept_trade('2eebcb6c-0985-4aba-9616-2f269e2cd0b0');
    select string_agg(p.gamertag || ' -> ' || tm.name, ', ') into v from public.roster_spots rs join public.profiles p on p.id = rs.profile_id
      join public.teams tm on tm.id = rs.team_id where rs.season_id = 'a7c6a1ef-13a1-4096-8a4f-43d7007bea4c'
      and rs.profile_id in ('7d541e35-6c39-4458-9a49-2aea43c62083', '464e163b-7601-4b92-a9c5-268fd7e25335');
    insert into _r(step, result) values ('C after patch: Mammoth Owner accepts', 'ACCEPTED; ' || v || '; status ' ||
      (select status::text from public.trades where id = '2eebcb6c-0985-4aba-9616-2f269e2cd0b0'));
  exception when others then insert into _r(step, result) values ('C after patch: Mammoth Owner accepts', 'REFUSED: ' || sqlerrm); end;
  perform set_config('request.jwt.claims', '{"sub":"1599e227-4bea-441b-a26a-82e92352f08b","role":"authenticated"}', true);
  begin insert into public.trades (season_id, from_team_id, to_team_id, from_profile_id, offered_profile_ids, requested_profile_ids, status)
      values ('a7c6a1ef-13a1-4096-8a4f-43d7007bea4c', 'f3e0b9da-293d-47d4-909c-28483fdbdd7a', 'f4e079cd-62ce-4428-ab31-ba424853212a',
              '1599e227-4bea-441b-a26a-82e92352f08b', array['7f730171-0b6e-486d-8a8e-db80b211dae6'::uuid], array['85537f70-8adc-4b59-bdfd-a37a3adffdc2'::uuid], 'proposed');
    insert into _r(step, result) values ('D Kraken offers Mr. Plow (0 Kraken games)', 'INSERTED (wrong)');
  exception when others then insert into _r(step, result) values ('D Kraken offers Mr. Plow (0 Kraken games)', 'REFUSED: ' || sqlerrm); end;
end $c$;
do $z$ begin raise exception 'REHEARSAL (rolled back): %', (select string_agg(n || '. ' || step || ': ' || result, ' || ' order by n) from _r); end $z$;
