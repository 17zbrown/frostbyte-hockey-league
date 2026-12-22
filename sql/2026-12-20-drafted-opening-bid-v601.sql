-- v6.01: a drafted player opens at Saturday bidding at the salary they carried, not at $750,000.
--
-- Commissioner, 2026-12-20 (verbatim): "If a player that was drafted clears waivers, he can be bid on during saturday
-- biddings, but his starting bid must start at his current salary from the draft. They will also need their 3 games
-- minimum to be eligible for the bidding". Asked about the cases the ruling leaves open, the commissioner answered
-- (2026-12-20): the salary the player carried when they cleared waivers opens the bidding, not the draft-round scale;
-- games played for their own club before the waiver count toward the three (3), the one count for every pool player; and
-- a drafted player whom the league office removes from a roster opens at their draft salary too, not at $750,000.
-- Asked again (2026-12-22), the commissioner confirmed both details of a removal: the removed player opens at the salary
-- they carried when removed ("Yes, salary at removal"), and the three-game minimum holds for them too, their games for
-- their old club counting ("Yes, same 3 games").
--
-- Before this record every lot opened at mk.bid_open, $750,000, so a club could waive a $2.50M draft pick and buy them
-- back, or let a rival buy them, at the minimum. A cleared or removed player was already in the training camp pool and
-- already eligible at three (3) games (mk.bid_gp, every regular-season box score of the season at any club).
--
-- What this record does:
-- 1. public._market_open_price(p_season, p_profile) is the one definition of a player's opening price at Saturday bidding:
--    mk.bid_open, or, for a player selected in that season's draft, the salary they carried when they last left a club's
--    roster that season (public.roster_spot_removals, the archive row the waive's or the removal's own delete writes)
--    when that is higher. Both ways a rostered player reaches the pool (Rule S2.5: waivers, a league-office removal) leave
--    that row, and the last one is what they carried when they reached it: a drafted player bought at bidding and waived
--    again opens at the bid price, and one the league office assigned at $750,000 and then removed opens at $750,000.
--    Private: only market_pool calls it.
-- 2. public.market_pool gains open_price (DROP and CREATE: a RETURNS TABLE cannot gain a column by CREATE OR REPLACE, and
--    the drop loses the grants, so they are given back here exactly as they were: anon, authenticated and service_role).
--    The pool page, the bid boards and Team HQ's plan read it.
-- 3. public.market_lots gains open_price (NOT NULL, above zero, readable by name like every public lot column, grant
--    audit check 12): _market_open_night fixes it on each lot when the night opens, from market_pool, for the night.
--    The seven lots of Dec 19 opened at $750,000, which is what they are given.
-- 4. public.market_bid charges the lot's own opening price for the first bid (was mk.bid_open); every raise is still
--    exactly mk.bid_step, and the price the page showed (p_expect) must still match, so a stale page that offers $750,000
--    on a $2.25M lot is told "The price moved to $2.25M".
-- Eligibility is untouched: market_pool's eligible (three (3) games, not suspended) already holds every pool player, a
-- cleared or removed drafted player included, to "their 3 games minimum".
--
-- Locks (memory: rehearsal-lock-blocks-site): the functions first, the self-checks next, and the one ALTER of
-- market_lots, a table the site reads, last, in a do $locks$ block with a 500 ms lock_timeout.
--
-- REHEARSAL: see the end of this file.

set local lock_timeout = '500ms';

create or replace function public._market_open_price(p_season uuid, p_profile uuid)
returns bigint
language plpgsql
stable security definer
set search_path to ''
as $function$
/* v6.01 (commissioner, 2026-12-20): "If a player that was drafted clears waivers, he can be bid on during saturday
   biddings, but his starting bid must start at his current salary from the draft. They will also need their 3 games
   minimum to be eligible for the bidding", and the commissioner's answers the same day: the salary they carried when
   they cleared opens the bidding, and a drafted player the league office removes from a roster opens at it too. A
   player's opening price at Saturday bidding, the one definition (market_pool shows it, _market_open_night fixes it on
   the lot, market_bid charges it): the season's opening bid (mk.bid_open), or, for a player selected in the season's
   draft, the salary they carried when they last left a club's roster that season (roster_spot_removals: the waive's or
   the removal's own archive row) when that is higher. */
declare v_open bigint; v_sal bigint;
begin
  if p_season is null or p_profile is null then raise exception 'Choose the season and the player.' using errcode = '22023'; end if;
  v_open := (public.season_rules(p_season)->'mk'->>'bid_open')::bigint;
  if v_open is null then raise exception 'The Season 2 rules carry no opening bid (season_rules mk.bid_open).'; end if;
  if exists (select 1 from public.draft_picks d join public.seasons s on s.number = d.season_number
              where s.id = p_season and d.player_id = p_profile) then
    select a.salary into v_sal from public.roster_spot_removals a
     where a.season_id = p_season and a.profile_id = p_profile
     order by a.removed_at desc limit 1;
  end if;
  return greatest(v_open, coalesce(v_sal, v_open));
end $function$;
revoke all on function public._market_open_price(uuid, uuid) from public, anon, authenticated;

drop function public.market_pool(uuid);
create function public.market_pool(p_season uuid)
 returns table(profile_id uuid, "position" hockey_position, pos_group text, gp integer, needs integer, eligible boolean, suspended boolean, source text, last_team_id uuid, available_next boolean, open_price bigint)
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
/* v4.58: the season's training camp pool once its draft is complete: sign-ups not declined, on no roster, not on open
   waivers, not banned. gp counts BOX SCORES only (game_stats on final, unvoided regular-season games, any club), never
   regular_gp: its gp_credits are private and must not become public games or bid eligibility (critic 1.2 #7). Bid
   eligibility: commissioner, 2026-11-02: "Only training camp players with at least 6 games played can be bid on" (the
   number is season_rules mk.bid_gp). source: 'waivers' (cleared a Season 2 waiver), 'late' (signed up after the draft
   began), else 'undrafted'.
   v6.01 (commissioner, 2026-12-20: a drafted player who clears waivers, or whom the league office removes, opens "at his
   current salary from the draft"): open_price, the player's opening price at Saturday bidding
   (public._market_open_price, the one definition). Eligibility is unchanged: "They will also need their 3 games minimum"
   is this gp, for every pool player. */
#variable_conflict use_column
declare v_bid_gp int;
begin
  if p_season is null then raise exception 'Choose the season.' using errcode = '22023'; end if;
  if not public.market_on(p_season) or not public._market_draft_done(p_season) then return; end if;
  v_bid_gp := (public.season_rules(p_season)->'mk'->>'bid_gp')::int;
  if v_bid_gp is null then raise exception 'The Season 2 rules carry no bid eligibility (season_rules mk.bid_gp).'; end if;
  return query
  with pool as (
    select r.profile_id as pid, r.position as pos, r.created_at as reg_at
      from public.season_registrations r join public.profiles p on p.id = r.profile_id
     where r.season_id = p_season and r.status <> 'declined' and not coalesce(p.banned, false)
       and not exists (select 1 from public.roster_spots rs where rs.season_id = p_season and rs.profile_id = r.profile_id)
       and not exists (select 1 from public.market_waivers w where w.season_id = p_season and w.profile_id = r.profile_id and w.status = 'open')
  ), box as (
    select gs.profile_id as pid, count(distinct g.id)::int as n
      from public.game_stats gs join public.games g on g.id = gs.game_id
     where g.season_id = p_season and coalesce(g.stage, 'regular') = 'regular' and g.status = 'final'
       and not coalesce(g.voided, false) and gs.profile_id in (select pool.pid from pool)
     group by gs.profile_id
  )
  select pool.pid, pool.pos, public.pos_group(pool.pos), coalesce(box.n, 0),
         greatest(v_bid_gp - coalesce(box.n, 0), 0),
         coalesce(box.n, 0) >= v_bid_gp and not public.is_suspended(pool.pid),
         public.is_suspended(pool.pid),
         case when exists (select 1 from public.market_waivers w where w.season_id = p_season and w.profile_id = pool.pid and w.status = 'cleared') then 'waivers'
              when s.draft_at is not null and pool.reg_at >= s.draft_at then 'late'
              else 'undrafted' end,
         (select rt.team_id from public.roster_tenures rt where rt.season_id = p_season and rt.profile_id = pool.pid
           order by rt.joined_at desc limit 1),
         /* shortcut: null until the pool-requests build reads availability for the caller's club's next game night, and
            only for a front office or the office (availability is private today) */
         null::boolean,
         public._market_open_price(p_season, pool.pid)
    from pool left join box on box.pid = pool.pid cross join public.seasons s
   where s.id = p_season
   order by public.pos_group(pool.pos), coalesce(box.n, 0) desc, pool.pid;
end $function$;
revoke all on function public.market_pool(uuid) from public, anon, authenticated;
grant execute on function public.market_pool(uuid) to anon, authenticated, service_role;

/* _market_open_night: each lot carries its own opening price, fixed for the night. Two anchored replacements, each
   asserted to match exactly once; CREATE OR REPLACE keeps the grants. */
do $open$
declare v_def text := pg_get_functiondef('public._market_open_night(uuid,timestamptz)'::regprocedure); n int;
        a1 text := $a$insert into public.market_lots (night_id, season_id, profile_id, position, ord, gp_at_open, state)$a$;
        b1 text := $b$/* v6.01 (commissioner, 2026-12-20): each lot carries its own opening price, fixed for the night: a drafted
     player opens at the salary they carried when they last left a roster, every other player at mk.bid_open
     (market_pool.open_price, public._market_open_price, the one definition); market_bid charges it */
  insert into public.market_lots (night_id, season_id, profile_id, position, ord, gp_at_open, state, open_price)$b$;
        a2 text := $a$mp.gp, 'open'$a$;
        b2 text := $b$mp.gp, 'open', mp.open_price$b$;
begin
  n := (length(v_def) - length(replace(v_def, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'v6.01 _market_open_night: insert anchor found % times', n; end if;
  n := (length(v_def) - length(replace(v_def, a2, ''))) / length(a2);
  if n <> 1 then raise exception 'v6.01 _market_open_night: select anchor found % times', n; end if;
  execute replace(replace(v_def, a1, b1), a2, b2);
end $open$;

/* market_bid: the first bid is the lot's own opening price (was mk.bid_open). One anchored replacement. */
do $bid$
declare v_def text := pg_get_functiondef('public.market_bid(uuid,uuid,bigint)'::regprocedure); n int;
        a text := $a$v_next := case when v_l.price is null then v_open else v_l.price + v_step end;$a$;
        b text := $b$/* v6.01 (commissioner, 2026-12-20: a drafted player who reaches the pool starts "at his current salary from
     the draft"): the first bid is the lot's own opening price, fixed when the night opened (market_lots.open_price,
     public._market_open_price); every raise is still exactly one step */
  v_next := case when v_l.price is null then v_l.open_price else v_l.price + v_step end;$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v6.01 market_bid: anchor found % times', n; end if;
  execute replace(v_def, a, b);
end $bid$;

/* self-checks before the lock */
do $check$
declare s uuid := public.current_season_id(); v_open bigint; v_bad int; v_n int;
begin
  v_open := (public.season_rules(s)->'mk'->>'bid_open')::bigint;
  if v_open is null then raise exception 'v6.01 check: the running season has no mk.bid_open'; end if;
  if position('v_l.open_price else v_l.price + v_step' in pg_get_functiondef('public.market_bid(uuid,uuid,bigint)'::regprocedure)) = 0
     or position('v_open else v_l.price' in pg_get_functiondef('public.market_bid(uuid,uuid,bigint)'::regprocedure)) > 0 then
    raise exception 'v6.01 check: market_bid does not charge the lot''s opening price';
  end if;
  if position('gp_at_open, state, open_price)' in pg_get_functiondef('public._market_open_night(uuid,timestamptz)'::regprocedure)) = 0
     or position('mp.gp, ''open'', mp.open_price' in pg_get_functiondef('public._market_open_night(uuid,timestamptz)'::regprocedure)) = 0 then
    raise exception 'v6.01 check: _market_open_night does not fix the opening price on the lot';
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'market_pool') <> 1 then
    raise exception 'v6.01 check: market_pool is not one definition';
  end if;
  if not has_function_privilege('anon', 'public.market_pool(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.market_pool(uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.market_pool(uuid)', 'EXECUTE') then
    raise exception 'v6.01 check: market_pool lost a grant (anon, authenticated and service_role must execute it)';
  end if;
  if has_function_privilege('anon', 'public._market_open_price(uuid,uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._market_open_price(uuid,uuid)', 'EXECUTE') then
    raise exception 'v6.01 check: _market_open_price is executable by a client';
  end if;
  /* every pool player has an opening price of at least the minimum, and only a player drafted this season opens above it */
  select count(*) filter (where mp.open_price is null or mp.open_price < v_open
           or (mp.open_price <> v_open and not exists (select 1 from public.draft_picks d join public.seasons ss on ss.number = d.season_number
                                                        where ss.id = s and d.player_id = mp.profile_id))),
         count(*)
    into v_bad, v_n from public.market_pool(s) mp;
  if v_n < 1 then raise exception 'v6.01 check: the training camp pool read empty'; end if;
  if v_bad > 0 then raise exception 'v6.01 check: % pool players have a wrong opening price', v_bad; end if;
end $check$;

/* the one lock on a table the site reads, last (memory: rehearsal-lock-blocks-site) */
do $locks$
declare v_bad int; v_try int := 0;
begin
  perform set_config('lock_timeout', '500ms', true);
  /* the lock is asked for at most ten (10) times, 500 ms each with a 200 ms pause between, so the site's reads and
     market-tick (every 10 s, up to 255 ms) are never held more than 500 ms at a time; the first rehearsal (2026-12-22) met
     a reader on its one try. Ten misses raise: nothing is applied. */
  loop
    v_try := v_try + 1;
    begin
      alter table public.market_lots add column open_price bigint check (open_price > 0);
      exit;
    exception when lock_not_available then
      if v_try >= 10 then raise exception 'v6.01: market_lots stayed locked through % tries of 500 ms; nothing applied', v_try; end if;
      perform pg_sleep(0.2);
    end;
  end loop;
  update public.market_lots l set open_price = (public.season_rules(l.season_id)->'mk'->>'bid_open')::bigint where l.open_price is null;
  alter table public.market_lots alter column open_price set not null;
  grant select (open_price) on public.market_lots to anon, authenticated;
  if not has_column_privilege('anon', 'public.market_lots', 'open_price', 'SELECT')
     or not has_column_privilege('authenticated', 'public.market_lots', 'open_price', 'SELECT') then
    raise exception 'v6.01 check: market_lots.open_price is not readable by the site';
  end if;
  select count(*) into v_bad from public.market_lots where open_price is null;
  if v_bad > 0 then raise exception 'v6.01 check: % lots have no opening price', v_bad; end if;
end $locks$;

-- REHEARSAL (2026-12-22, production, one transaction ending in an uncaught raise, so nothing was kept; Season 2's
-- mk.bid_gp lowered to 0 inside it so every pool player not suspended got a lot):
--   pool before: 26 rows, 15 ms. P1: market_pool's old columns differ in 0 rows.
--   P2: all seven (7) drafted pool players OK, each opening at the salary on their latest roster_spot_removals row:
--       six waived (round 8 at $2,000,000; two of round 11 at $1,250,000; round 12 at $1,000,000; two of round 13 at
--       $750,000) and one removed by the league office (round 7 at $2,250,000, 0 GP, market_pool source 'undrafted').
--       Pool: 21 at $750,000, 5 above.
--   P4: the Dec 19 lots read $750,000, 7 of 7.
--   P5: _market_open_night for Sat Jan 9, 9:05 PM ET opened 1 night in 35 ms: 25 lots (the 26th pool player is
--       suspended), 25 of 25 at their market_pool.open_price, 5 above $750,000 ($2.25M, $2.00M, $1.25M, $1.25M, $1.00M).
--   P6 (as the commissioner for a club with a spot, cap room and its minimums): $750,000 on the $2.25M lot refused,
--       hint price_moved, "The price moved to $2.25M. Check it and bid again."; the first bid at $2,250,000 accepted
--       (next $2,500,000); a second club's raise accepted at $2,500,000 (seq 2).
--   P7: the pool read after the record: 12 ms.
--   An earlier run the same day stopped at the market_lots ALTER on its one 500 ms try (a reader held the table) and
--   rolled back whole; the $locks$ block now asks up to ten (10) times, and this run took the lock.
-- APPLIED 2026-12-22 16:06 UTC as migration v601_drafted_opening_bid (the statements above, from `set local lock_timeout`
-- to `end $locks$;`, as rehearsed); its self-checks passed. tools/sql/grant-audit.sql then returned two rows, neither from
-- this file: column-not-granted on market_pool_requests.asked_available and asked_eligible, v5.85's private columns, which
-- the records of v5.87, v5.91, v5.97 and v5.99 found the same way (another session's commit adds them to check 12's list).
-- market_lots.open_price passes check 12: it is granted to anon and authenticated by name.
