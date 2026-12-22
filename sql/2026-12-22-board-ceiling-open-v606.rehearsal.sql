-- Rehearsal for sql/2026-12-22-board-ceiling-open-v606.sql. Run on production as ONE execute_sql call: one transaction
-- that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2). The record is
-- carried byte for byte between the markers (tools/drafted-opening-bid-v601.test.cjs pins it). After it, as a
-- commissioner saving one Season 2 club's board (the board rows the probes write roll back with the rest):
--   B1 the drafted pool player with the highest opening price, ceiling $750,000: refused, hint ceiling, the message
--      names their price.
--   B2 the same player at their own opening price: saved.
--   B3 the same player half a step above it: refused (the season's step grid).
--   B4 the same player with no ceiling: saved.
--   B5 a pool player who opens at $750,000, ceiling $750,000: saved, as before.

begin;
set local lock_timeout = '5s';
create temp table v606_r (ord serial, k text, v text) on commit drop;

-- ==== record: sql/2026-12-22-board-ceiling-open-v606.sql, from "do $board$" to its end ====
do $board$
declare v_def text := pg_get_functiondef('public.save_market_board(uuid,jsonb)'::regprocedure); n int;
        a1 text := $a$v_ceil bigint; v_note text; v_name text; i int := 0;$a$;
        b1 text := $b$v_ceil bigint; v_note text; v_name text; i int := 0; v_pop bigint;$b$;
        a2 text := $a$    if v_ceil is not null and (v_ceil < v_open or (v_ceil - v_open) % v_step <> 0 or v_ceil > v_cap) then
      raise exception 'A ceiling is the opening price of % or more, in steps of %, and at most the % cap.',
        public._money(v_open), public._money(v_step), public._money(v_cap) using errcode = 'check_violation', hint = 'ceiling';
    end if;$a$;
        b2 text := $b$    /* v6.06: the floor is the player's own opening price (public._market_open_price, v6.01): a player drafted this
       season who cleared waivers or was removed opens at the salary they carried, and a lower ceiling plans a bid that
       cannot be made. The step grid is still the season's, from mk.bid_open (every salary sits on it). */
    if v_ceil is not null then
      v_pop := public._market_open_price(v_season, v_pid);
      if v_ceil < v_pop or (v_ceil - v_open) % v_step <> 0 or v_ceil > v_cap then
        raise exception 'A ceiling for % starts at their opening price of %, goes up in steps of % and stops at the % cap.',
          coalesce(v_name, 'that player'), public._money(v_pop), public._money(v_step), public._money(v_cap)
          using errcode = 'check_violation', hint = 'ceiling';
      end if;
    end if;$b$;
begin
  n := (length(v_def) - length(replace(v_def, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'v6.06 save_market_board: declare anchor found % times', n; end if;
  n := (length(v_def) - length(replace(v_def, a2, ''))) / length(a2);
  if n <> 1 then raise exception 'v6.06 save_market_board: ceiling anchor found % times', n; end if;
  execute replace(replace(v_def, a1, b1), a2, b2);
end $board$;

do $check$
declare v_def text := pg_get_functiondef('public.save_market_board(uuid,jsonb)'::regprocedure); v_bad int;
begin
  if position('v_pop := public._market_open_price(v_season, v_pid);' in v_def) = 0 or position('v_ceil < v_open' in v_def) > 0 then
    raise exception 'v6.06 check: save_market_board does not measure a ceiling against the player''s opening price';
  end if;
  if not has_function_privilege('authenticated', 'public.save_market_board(uuid,jsonb)', 'EXECUTE') then
    raise exception 'v6.06 check: save_market_board lost its grant to authenticated';
  end if;
  select count(*) into v_bad from public.market_boards b
   where b.season_id = public.current_season_id()
     and b.ceiling is not null and b.ceiling < public._market_open_price(b.season_id, b.profile_id);
  if v_bad > 0 then raise exception 'v6.06 check: % saved board rows sit below their player''s opening price', v_bad; end if;
end $check$;
-- ==== end of record ====

do $probe$
declare s uuid := public.current_season_id(); v_open bigint; v_step bigint; c uuid; k uuid; p_hi uuid; v_hi bigint; p_lo uuid;
        v_h text; q1 text; q2 text; q3 text; q4 text; q5 text;
begin
  v_open := (public.season_rules(s)->'mk'->>'bid_open')::bigint;
  v_step := (public.season_rules(s)->'mk'->>'bid_step')::bigint;
  select mp.profile_id, mp.open_price into p_hi, v_hi from public.market_pool(s) mp where mp.open_price > v_open order by mp.open_price desc, mp.profile_id limit 1;
  select mp.profile_id into p_lo from public.market_pool(s) mp where mp.open_price = v_open order by mp.profile_id limit 1;
  select ci.id into k from public.season_club_ids(s) ci(id) join public.teams t on t.id = ci.id order by t.name limit 1;
  select pr.id into c from public.profiles pr where pr.role = 'commissioner' and pr.banned is not true order by pr.id limit 1;
  if p_hi is null or p_lo is null or k is null or c is null then
    raise exception 'v606 rehearsal: missing a probe subject (drafted % plain % club % commissioner %)', p_hi is not null, p_lo is not null, k is not null, c is not null;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
  begin
    perform public.save_market_board(k, jsonb_build_array(jsonb_build_object('profile_id', p_hi, 'ceiling', v_open)));
    q1 := 'SAVED (wrong)';
  exception when check_violation then
    get stacked diagnostics v_h = pg_exception_hint;
    q1 := 'refused, hint ' || v_h || ': ' || replace(sqlerrm, coalesce((select coalesce(nullif(p.gamertag, ''), p.display_name) from public.profiles p where p.id = p_hi), ''), '<player>');
  end;
  begin
    q2 := 'saved ' || public.save_market_board(k, jsonb_build_array(jsonb_build_object('profile_id', p_hi, 'ceiling', v_hi))) || ' row at ' || v_hi;
  exception when others then q2 := 'refused: ' || sqlerrm;
  end;
  begin
    perform public.save_market_board(k, jsonb_build_array(jsonb_build_object('profile_id', p_hi, 'ceiling', v_hi + v_step / 2)));
    q3 := 'SAVED (wrong)';
  exception when check_violation then
    get stacked diagnostics v_h = pg_exception_hint;
    q3 := 'refused, hint ' || v_h;
  end;
  begin
    q4 := 'saved ' || public.save_market_board(k, jsonb_build_array(jsonb_build_object('profile_id', p_hi))) || ' row with no ceiling';
  exception when others then q4 := 'refused: ' || sqlerrm;
  end;
  begin
    q5 := 'saved ' || public.save_market_board(k, jsonb_build_array(jsonb_build_object('profile_id', p_lo, 'ceiling', v_open))) || ' row at ' || v_open;
  exception when others then q5 := 'refused: ' || sqlerrm;
  end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  insert into v606_r (k, v) values ('drafted player opens at', v_hi::text), ('B1 $750K ceiling', q1), ('B2 at their price', q2),
    ('B3 half a step above', q3), ('B4 no ceiling', q4), ('B5 $750K player at $750K', q5);
end $probe$;

do $end$ begin
  raise exception 'v606 rehearsal (rolled back): %', (select string_agg(k || ': ' || v, ' | ' order by ord) from v606_r);
end $end$;


-- ==== PART 2 REHEARSAL: run on its own as ONE execute_sql call, from "begin;" below to the end of the file ====
-- Inside the rolled-back transaction, the connection role empties one Season 2 club's board and saves on it a row the
-- way an old save left it: the drafted pool player with the highest opening price, at a $750,000 ceiling. Then, as a
-- commissioner:
--   K1 the board saved with that row unchanged and a second player added with no ceiling: saved, 2 rows, the old
--      ceiling kept.
--   K2 the old row's ceiling moved one step up, still below the price: refused, hint ceiling.
--   K3 the old row raised to the price: saved.
--   K4 a second drafted pool player added at $750,000, below their price: refused, hint ceiling.
--   K5 the second player's ceiling (none before) set at $750,000, where they open at $750,000: saved.

begin;
set local lock_timeout = '5s';
create temp table v606k_r (ord serial, k text, v text) on commit drop;

-- ==== record: PART 2 of sql/2026-12-22-board-ceiling-open-v606.sql, from "do $kept$" to its end ====
do $kept$
declare v_def text := pg_get_functiondef('public.save_market_board(uuid,jsonb)'::regprocedure); n int;
        a1 text := $a$v_ceil bigint; v_note text; v_name text; i int := 0; v_pop bigint;$a$;
        b1 text := $b$v_ceil bigint; v_note text; v_name text; i int := 0; v_pop bigint; v_was jsonb;$b$;
        a2 text := $a$  delete from public.market_boards where season_id = v_season and team_id = p_team;
$a$;
        b2 text := $b$  /* v6.06: the ceilings this club saved before, read before the board is replaced */
  select coalesce(jsonb_object_agg(b.profile_id::text, b.ceiling), '{}'::jsonb) into v_was
    from public.market_boards b where b.season_id = v_season and b.team_id = p_team;
  delete from public.market_boards where season_id = v_season and team_id = p_team;
$b$;
        a3 text := $a$      if v_ceil < v_pop or (v_ceil - v_open) % v_step <> 0 or v_ceil > v_cap then$a$;
        b3 text := $b$      /* v6.06: a ceiling saved before the player's price rose is kept as it was (it would refuse every later save
         of the board), and only a ceiling this save sets or changes must reach the price */
      if (v_ceil < v_pop and v_ceil is distinct from (v_was->>v_pid::text)::bigint) or (v_ceil - v_open) % v_step <> 0 or v_ceil > v_cap then$b$;
begin
  n := (length(v_def) - length(replace(v_def, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'v6.06 part 2: declare anchor found % times', n; end if;
  n := (length(v_def) - length(replace(v_def, a2, ''))) / length(a2);
  if n <> 1 then raise exception 'v6.06 part 2: delete anchor found % times', n; end if;
  n := (length(v_def) - length(replace(v_def, a3, ''))) / length(a3);
  if n <> 1 then raise exception 'v6.06 part 2: ceiling anchor found % times', n; end if;
  execute replace(replace(replace(v_def, a1, b1), a2, b2), a3, b3);
end $kept$;

do $check2$
declare v_def text := pg_get_functiondef('public.save_market_board(uuid,jsonb)'::regprocedure);
begin
  if position('v_ceil is distinct from (v_was->>v_pid::text)::bigint' in v_def) = 0
     or position('into v_was' in v_def) = 0 or position('into v_was' in v_def) > position('delete from public.market_boards' in v_def) then
    raise exception 'v6.06 part 2 check: save_market_board does not read the saved ceilings before it replaces the board';
  end if;
  if not has_function_privilege('authenticated', 'public.save_market_board(uuid,jsonb)', 'EXECUTE') then
    raise exception 'v6.06 part 2 check: save_market_board lost its grant to authenticated';
  end if;
end $check2$;
-- ==== end of record ====

do $probe$
declare s uuid := public.current_season_id(); v_open bigint; v_step bigint; c uuid; k uuid; p_hi uuid; v_hi bigint; p_hi2 uuid; p_lo uuid;
        v_h text; q1 text; q2 text; q3 text; q4 text; q5 text; v_kept bigint;
begin
  v_open := (public.season_rules(s)->'mk'->>'bid_open')::bigint;
  v_step := (public.season_rules(s)->'mk'->>'bid_step')::bigint;
  select mp.profile_id, mp.open_price into p_hi, v_hi from public.market_pool(s) mp where mp.open_price > v_open + v_step order by mp.open_price desc, mp.profile_id limit 1;
  select mp.profile_id into p_hi2 from public.market_pool(s) mp where mp.open_price > v_open and mp.profile_id <> p_hi order by mp.open_price desc, mp.profile_id limit 1;
  select mp.profile_id into p_lo from public.market_pool(s) mp where mp.open_price = v_open order by mp.profile_id limit 1;
  select ci.id into k from public.season_club_ids(s) ci(id) join public.teams t on t.id = ci.id order by t.name limit 1;
  select pr.id into c from public.profiles pr where pr.role = 'commissioner' and pr.banned is not true order by pr.id limit 1;
  if p_hi is null or p_hi2 is null or p_lo is null or k is null or c is null then
    raise exception 'v606 part 2 rehearsal: missing a probe subject';
  end if;
  delete from public.market_boards b where b.season_id = s and b.team_id = k;
  insert into public.market_boards (season_id, team_id, profile_id, rank, ceiling, note, updated_by, updated_at)
    values (s, k, p_hi, 1, v_open, 'old plan', c, clock_timestamp());
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
  begin
    q1 := 'saved ' || public.save_market_board(k, jsonb_build_array(jsonb_build_object('profile_id', p_hi, 'ceiling', v_open, 'note', 'old plan'),
                                                                    jsonb_build_object('profile_id', p_lo))) || ' rows';
  exception when others then q1 := 'refused: ' || sqlerrm;
  end;
  begin
    perform public.save_market_board(k, jsonb_build_array(jsonb_build_object('profile_id', p_hi, 'ceiling', v_open + v_step), jsonb_build_object('profile_id', p_lo)));
    q2 := 'SAVED (wrong)';
  exception when check_violation then get stacked diagnostics v_h = pg_exception_hint; q2 := 'refused, hint ' || v_h;
  end;
  begin
    q3 := 'saved ' || public.save_market_board(k, jsonb_build_array(jsonb_build_object('profile_id', p_hi, 'ceiling', v_hi), jsonb_build_object('profile_id', p_lo))) || ' rows';
  exception when others then q3 := 'refused: ' || sqlerrm;
  end;
  begin
    perform public.save_market_board(k, jsonb_build_array(jsonb_build_object('profile_id', p_hi, 'ceiling', v_hi), jsonb_build_object('profile_id', p_lo),
                                                          jsonb_build_object('profile_id', p_hi2, 'ceiling', v_open)));
    q4 := 'SAVED (wrong)';
  exception when check_violation then get stacked diagnostics v_h = pg_exception_hint; q4 := 'refused, hint ' || v_h;
  end;
  begin
    q5 := 'saved ' || public.save_market_board(k, jsonb_build_array(jsonb_build_object('profile_id', p_hi, 'ceiling', v_hi), jsonb_build_object('profile_id', p_lo, 'ceiling', v_open))) || ' rows';
  exception when others then q5 := 'refused: ' || sqlerrm;
  end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  select b.ceiling into v_kept from public.market_boards b where b.season_id = s and b.team_id = k and b.profile_id = p_hi;
  insert into v606k_r (k, v) values ('drafted player opens at', v_hi::text), ('K1 old row unchanged + a player', q1), ('K2 old row one step up', q2),
    ('K3 old row at the price', q3), ('K4 new drafted player at $750K', q4), ('K5 $750K player at $750K', q5), ('board after K5, first row ceiling', v_kept::text);
end $probe$;

do $end$ begin
  raise exception 'v606 part 2 rehearsal (rolled back): %', (select string_agg(k || ': ' || v, ' | ' order by ord) from v606k_r);
end $end$;
