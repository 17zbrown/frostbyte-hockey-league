-- Rehearsal for sql/2026-12-20-drafted-opening-bid-v601.sql. The main session runs it on production as ONE execute_sql
-- call: one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol
-- step 2). Agents never run it. Every lot, night, bid, DM row, bell and pg_net call the probes make is written inside the
-- transaction and rolls back with it, so nothing leaves.
--
-- Before the record: Season 2's mk.bid_gp is lowered from 3 to 0 inside this transaction only (an anchored replacement of
-- season_rules, asserted once), so every pool player not suspended is eligible and the bid night below opens a lot for
-- each, the drafted ones included (none of them has played three games yet). The pool is read once (its old columns) and
-- timed. The record's text is carried below byte for byte between the markers (tools/drafted-opening-bid-v601.test.cjs
-- pins it). After it, kept fast because the record's last block holds market_lots (memory: rehearsal-lock-blocks-site):
--   P1 market_pool's old columns are row for row what they were before the record.
--   P2 every drafted pool player opens at the salary of their latest roster_spot_removals row when it is above
--      mk.bid_open, every undrafted one at mk.bid_open; the count of each.
--   P4 the Dec 19 lots read $750,000.
--   P5 _market_open_night for Sat Jan 9, 9:05 PM ET opens the night, each lot's open_price is its player's
--      market_pool.open_price, and the lots above mk.bid_open are listed.
--   P6 as a commissioner bidding for a club with a spot, cap room and the minimums: $750,000 on the highest lot is refused
--      (price_moved, "The price moved to ..."); its opening price is accepted (amount, next); a second club's raise is
--      the opening price plus exactly one step.
--   P7 the pool read's time after the record.

begin;
set local lock_timeout = '5s';
create temp table v601_r (ord serial, k text, v text) on commit drop;
create temp table v601_before on commit drop as
  select profile_id, position, pos_group, gp, needs, eligible, suspended, source, last_team_id from public.market_pool(public.current_season_id()) where false;

do $pre$
declare v_def text := pg_get_functiondef('public.season_rules(uuid)'::regprocedure); n int; t0 timestamptz;
        a text := $a$'bid_gp', 3, 'opens'$a$; b text := $b$'bid_gp', 0, 'opens'$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'rehearsal: bid_gp anchor found % times', n; end if;
  execute replace(v_def, a, b);
  t0 := clock_timestamp();
  insert into v601_before select profile_id, position, pos_group, gp, needs, eligible, suspended, source, last_team_id
    from public.market_pool(public.current_season_id());
  insert into v601_r (k, v) values ('pool before', (select count(*) from v601_before) || ' rows, ' || round(extract(epoch from clock_timestamp() - t0) * 1000) || ' ms');
end $pre$;

-- ==== record: sql/2026-12-20-drafted-opening-bid-v601.sql, from "set local lock_timeout" to its end ====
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
-- ==== end of record ====

do $probe$
declare s uuid := public.current_season_id(); v_open bigint; c uuid; r record; v_night int; v_lot uuid; v_hi_price bigint;
        v_hi_pos text; k1 uuid; k2 uuid; v_res jsonb; t0 timestamptz; v_x text; v_n int; v_m int; q1 text; q2 text; q3 text;
begin
  v_open := (public.season_rules(s)->'mk'->>'bid_open')::bigint;
  -- P1
  select count(*) into v_n from (
    (select profile_id, position, pos_group, gp, needs, eligible, suspended, source, last_team_id from public.market_pool(s)
     except all select * from v601_before)
    union all
    (select * from v601_before except all
     select profile_id, position, pos_group, gp, needs, eligible, suspended, source, last_team_id from public.market_pool(s))) d;
  insert into v601_r (k, v) values ('P1 old columns differing', v_n::text);
  -- P2
  for r in
    select mp.profile_id, mp.open_price, mp.gp, mp.source,
           (select a.salary from public.roster_spot_removals a where a.season_id = s and a.profile_id = mp.profile_id order by a.removed_at desc limit 1) xsal,
           (select a.reason from public.roster_spot_removals a where a.season_id = s and a.profile_id = mp.profile_id order by a.removed_at desc limit 1) xwhy,
           (select d.round from public.draft_picks d join public.seasons ss on ss.number = d.season_number where ss.id = s and d.player_id = mp.profile_id) rnd
      from public.market_pool(s) mp
     where exists (select 1 from public.draft_picks d join public.seasons ss on ss.number = d.season_number where ss.id = s and d.player_id = mp.profile_id)
  loop
    insert into v601_r (k, v) values ('P2 drafted ' || left(r.profile_id::text, 8),
      'round ' || r.rnd || ', left (' || coalesce(r.xwhy, 'never') || ') at ' || coalesce(r.xsal::text, 'none') || ', open_price ' || r.open_price || ', gp ' || r.gp || ', source ' || r.source
      || case when r.open_price = greatest(v_open, coalesce(r.xsal, 0)) then ' OK' else ' WRONG' end);
  end loop;
  select count(*) filter (where mp.open_price = v_open), count(*) filter (where mp.open_price <> v_open) into v_n, v_m from public.market_pool(s) mp;
  insert into v601_r (k, v) values ('P2 pool at bid_open / above', v_n || ' / ' || v_m);
  -- P4
  select count(*) filter (where l.open_price = v_open), count(*) into v_n, v_m from public.market_lots l join public.market_bid_nights n on n.id = l.night_id where n.night = '2026-12-19';
  insert into v601_r (k, v) values ('P4 Dec 19 lots at bid_open', v_n || ' of ' || v_m);
  -- P5
  t0 := clock_timestamp();
  v_night := public._market_open_night(s, '2027-01-09 21:05:00 America/New_York'::timestamptz);
  insert into v601_r (k, v) values ('P5 night opened', v_night || ' in ' || round(extract(epoch from clock_timestamp() - t0) * 1000) || ' ms');
  select count(*), count(*) filter (where l.open_price = mp.open_price), count(*) filter (where l.open_price > v_open)
    into v_n, v_m, v_x
    from public.market_lots l join public.market_bid_nights n on n.id = l.night_id and n.night = '2027-01-09'
    join public.market_pool(s) mp on mp.profile_id = l.profile_id;
  insert into v601_r (k, v) values ('P5 lots / matching pool open_price / above bid_open', v_n || ' / ' || v_m || ' / ' || v_x);
  for r in select l.profile_id, l.open_price, l.position from public.market_lots l join public.market_bid_nights n on n.id = l.night_id and n.night = '2027-01-09'
            where l.open_price > v_open order by l.open_price desc loop
    insert into v601_r (k, v) values ('P5 lot ' || left(r.profile_id::text, 8), 'open_price ' || r.open_price);
  end loop;
  -- P6
  select l.id, l.open_price, public.pos_group(l.position) into v_lot, v_hi_price, v_hi_pos
    from public.market_lots l join public.market_bid_nights n on n.id = l.night_id and n.night = '2027-01-09'
   where l.open_price > v_open order by l.open_price desc limit 1;
  select pr.id into c from public.profiles pr where pr.role = 'commissioner' and pr.banned is not true order by pr.id limit 1;
  if v_lot is null then
    insert into v601_r (k, v) values ('P6 skipped', 'no lot above bid_open');
  else
    select t.id into k1 from public.season_club_ids(s) ci(id) join public.teams t on t.id = ci.id
     where (select count(*) from public.roster_spots rs where rs.season_id = s and rs.team_id = t.id and rs.status = 'active') < (public.season_rules(s)->>'roster_max')::int
       and public.team_cap_used(s, t.id) + v_hi_price + 1000000 <= (select ss.salary_cap from public.seasons ss where ss.id = s)
       and not public._market_min_blocked(s, t.id, v_hi_pos)
     order by t.name limit 1;
    select t.id into k2 from public.season_club_ids(s) ci(id) join public.teams t on t.id = ci.id
     where t.id <> k1 and (select count(*) from public.roster_spots rs where rs.season_id = s and rs.team_id = t.id and rs.status = 'active') < (public.season_rules(s)->>'roster_max')::int
       and public.team_cap_used(s, t.id) + v_hi_price + (public.season_rules(s)->'mk'->>'bid_step')::bigint <= (select ss.salary_cap from public.seasons ss where ss.id = s)
       and not public._market_min_blocked(s, t.id, v_hi_pos)
     order by t.name limit 1;
    /* as the commissioner (the API's role and claims); the results are kept in variables and written after the role is reset,
       since the temp table is not the authenticated role's */
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin
      perform public.market_bid(v_lot, coalesce(k1, k2), v_open);
      q1 := 'ACCEPTED (wrong)';
    exception when check_violation then
      get stacked diagnostics v_x = pg_exception_hint;
      q1 := 'refused, hint ' || v_x || ': ' || sqlerrm;
    end;
    if k1 is null then
      q2 := 'no club with room: the price check above ran first; no bid placed';
    else
      begin
        v_res := public.market_bid(v_lot, k1, v_hi_price);
        q2 := 'amount ' || (v_res->>'amount') || ', next ' || (v_res->>'next');
      exception when others then q2 := 'refused: ' || sqlerrm;
      end;
      if k2 is not null then
        begin
          v_res := public.market_bid(v_lot, k2, v_hi_price + (public.season_rules(s)->'mk'->>'bid_step')::bigint);
          q3 := 'amount ' || (v_res->>'amount') || ', seq ' || (v_res->>'seq');
        exception when others then q3 := 'refused: ' || sqlerrm;
        end;
      end if;
    end if;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    insert into v601_r (k, v) values ('P6 $750K on the higher lot', q1), ('P6 first bid at the opening price', q2), ('P6 raise by a second club', coalesce(q3, 'no second club with room'));
  end if;
  -- P7
  t0 := clock_timestamp();
  perform count(*) from public.market_pool(s);
  insert into v601_r (k, v) values ('P7 pool after', round(extract(epoch from clock_timestamp() - t0) * 1000) || ' ms');
end $probe$;

do $end$ begin
  raise exception 'v601 rehearsal (rolled back): %', (select string_agg(k || ': ' || v, ' | ' order by ord) from v601_r);
end $end$;
