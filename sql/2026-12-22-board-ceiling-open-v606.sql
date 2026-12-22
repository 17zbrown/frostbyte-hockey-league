-- v6.07: a bid board ceiling starts at the player's own opening price, not at $750,000.
-- Built and applied as v6.06. Another change shipped under v6.06 first, so this one shipped as v6.07. The file name,
-- both migration names (v606_board_ceiling_open, v606_board_ceiling_kept) and the "v6.06:" comments inside the live
-- save_market_board keep the number they were applied with.
--
-- v6.01 (sql/2026-12-20-drafted-opening-bid-v601.sql) opened a player selected in the Season 2 draft who cleared waivers
-- or was removed by the league office at the salary they carried when they left their club (public._market_open_price,
-- the one definition). save_market_board still measured a ceiling against the season's flat opening bid (mk.bid_open,
-- $750,000), so a board could plan a $750,000 ceiling on a player who opens at $2,250,000: a bid that cannot be made.
-- The profile page's Add to bid board wrote exactly that (src/s2/js/pages/profile.js seeded the ceiling at
-- S2.market.MIN), found in the review of v6.05 on 2026-12-22. A board is a plan only and never bids (commissioner,
-- 2026-11-23: no automatic bidding), so no club paid for it, and on 2026-12-22 no saved board row was below its player's
-- opening price (23 rows, 21 with a ceiling, 0 below).
--
-- What this record does: one anchored replacement in public.save_market_board (asserted to match once; CREATE OR
-- REPLACE keeps its grants). A ceiling is still null, or on the season's step grid from mk.bid_open and at most the cap,
-- and now also at least public._market_open_price for that player, and the refusal names the player and their price.
-- No table changes, so no lock on anything the site reads.
--
-- REHEARSAL: after each part (sql/2026-12-22-board-ceiling-open-v606.rehearsal.sql holds both).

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

-- REHEARSAL (2026-12-22, production, one transaction ending in an uncaught raise, so nothing was kept), as a commissioner
-- saving one Season 2 club's board. The drafted pool player with the highest opening price opens at $2,500,000.
--   B1 a $750,000 ceiling on them: refused, hint ceiling, "A ceiling for <player> starts at their opening price of
--      $2.5M, goes up in steps of $0.25M and stops at the $32M cap." (the player's name redacted here)
--   B2 a ceiling at $2,500,000: saved, 1 row.
--   B3 half a step above it: refused, hint ceiling.
--   B4 no ceiling: saved, 1 row.
--   B5 a pool player who opens at $750,000, ceiling $750,000: saved, 1 row, as before.
-- APPLIED 2026-12-22 as migration v606_board_ceiling_open, self-checks passing. Grant audit (tools/sql/grant-audit.sql):
-- the same 2 rows as before this record, both column-not-granted on market_pool_requests.asked_available and
-- asked_eligible (v5.85 columns, known, outside this change). Nothing from v6.06.

-- ==== PART 2: migration v606_board_ceiling_kept ====
-- A trap found after part 1 was applied: the board is saved whole, so a ceiling the club saved BEFORE its player's
-- price rose would refuse every later save of that board until someone edited that one row. It happens when a club
-- loses a drafted target to another club, which waives the player later at the higher salary it paid (the new
-- roster_spot_removals row raises their opening price), and the player is back on waivers before the first club saves
-- its board again. Part 2: the old ceilings are read before the board is replaced, and a ceiling the save carries
-- unchanged is kept as it was. Only a ceiling this save sets or changes must reach the player's price. Team HQ plans
-- such a row at the price and its + button takes it straight to the price (src/s2/js/pages/hq.js), and the bid room
-- already calls a lot whose price is past the ceiling past it (bidding.js pastCeiling).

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

-- PART 2 REHEARSAL (2026-12-22, production, one transaction ending in an uncaught raise, so nothing was kept). One
-- Season 2 club's board held a row the way an old save left it: the drafted pool player with the highest opening price
-- ($2,500,000) at a $750,000 ceiling. As a commissioner:
--   K1 the board saved with that row unchanged and a second player added with no ceiling: saved, 2 rows, the old
--      ceiling kept.
--   K2 the old row's ceiling moved one step up ($1,000,000), still below the price: refused, hint ceiling.
--   K3 the old row raised to $2,500,000: saved, 2 rows.
--   K4 a second drafted pool player added at $750,000, below their price: refused, hint ceiling.
--   K5 the second player's ceiling (none before) set at $750,000, where they open at $750,000: saved, 2 rows. The first
--      row read back at $2,500,000 after it.
-- PART 2 APPLIED 2026-12-22 as migration v606_board_ceiling_kept, self-checks passing. Grant audit run again after it:
-- the same 2 known rows (market_pool_requests.asked_available, asked_eligible), nothing from v6.06.
