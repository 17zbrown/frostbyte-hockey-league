-- Rehearsal for sql/2026-12-16-office-assign-player-v560.sql. The main session runs it on production as ONE execute_sql
-- call: one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2).
-- Agents never run it. Each pass undoes itself (SQLSTATE ZZ001, caught by that code alone); a refusal a pass expects is
-- caught by its own code (42501 or 23514) and recorded. The roster spot, contract, bells, club notice, transactions row,
-- queued DM (discord_dms), audit row and every pg_net call the assignment makes are written inside the transaction and roll
-- back with it, so nothing leaves.
--
-- The record's text from "do $pre$" on is carried below byte for byte between the markers
-- (tools/desk-camp-v560.test.cjs pins it).
--
-- C a commissioner; M a rostered member who is not one; P and P2 training camp pool players (P with a Discord link); the
-- Bruins (13 of 15 on 2026-12-16), the Blackhawks (15 of 15) and the Mammoth. Before the record: the door does not exist.
-- After it:
--   T1 M calls the door as themselves (the API's role and claims): refused, 42501.
--   T2 anon calls it: refused, 42501 (no EXECUTE).
--   T3 C assigns P to the Bruins; every write is read back. T4, inside T3: C assigns P again, to the Mammoth: refused.
--   T5 C assigns P2 to the Blackhawks, whose roster is full: refused.
--   T6 the season's cap set, inside the pass, to the Bruins' payroll plus $500,000; C assigns P2 to the Bruins: refused.
--   T7 P2 marked out of the league Discord, inside the pass (profiles.in_guild false, guild_members not present); C assigns
--      P2 to the Bruins: refused. The refusal is asserted only when the mark took (t7_marked): guard_profile_role may keep
--      in_guild, and then the pass assigns P2 as it would any member in the Discord.
-- Not rehearsed in this pass: a player up for bidding (a lot needs a bidding night; the check is one exists() on market_lots,
-- the Rule S2.4 draw's own) and the minimums (no club is short today; the test is _market_min_blocked, which bids and claims
-- share). Both were rehearsed after the record was applied, with T7's refusal, in T9 below.
--
-- REHEARSAL: results recorded in the record's header once run.
--
-- T8, run after the record was applied (2026-12-16, main session, one execute_sql call ended by its own raise, so it rolled
-- back): a commissioner's assignment after the movement deadline. Its script, as run:
--   do $t8$
--   declare s uuid := public.current_season_id(); c uuid; p uuid; bos uuid; r jsonb; locked boolean; spot int; before_lock boolean;
--   begin
--     select pr.id into c from public.profiles pr where pr.role = 'commissioner' and not pr.banned order by pr.id limit 1;
--     select t.id into bos from public.teams t where t.code = 'BOS';
--     select mp.profile_id into p from public.market_pool(s) mp join public.profiles pr on pr.id = mp.profile_id
--      where not mp.suspended and pr.discord_id is not null and pr.in_guild is not false order by mp.profile_id limit 1;
--     if c is null or p is null or bos is null then raise exception 'T8 setup: a subject was not found'; end if;
--     before_lock := public.moves_locked(s);
--     update public.seasons set moves_lock_override = 'locked' where id = s;
--     locked := public.moves_locked(s);
--     perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
--     execute 'set local role authenticated';
--     r := public.office_assign_player(p, bos);
--     execute 'reset role';
--     select count(*) into spot from public.roster_spots x where x.season_id = s and x.profile_id = p and x.team_id = bos
--        and x.status = 'active' and x.origin = 'assigned';
--     raise exception 'T8 (rolled back): moves_locked before % after %; result %; spot %', before_lock, locked, r, spot;
--   end $t8$;
-- It raised "T8 (rolled back): moves_locked before f after t; result {"ok": true, "jersey": 6, "salary": 750000, ...}; spot 1".
--
-- T9, run after the record was applied (2026-12-16, main session, one execute_sql call ended by its own raise, so it rolled
-- back): the refusal T7 could not reach (guard_profile_role kept in_guild; the mark is made under app.role_grant here) and
-- the two this pass left out. Its script, as run:
--   do $t9$
--   declare
--     s uuid := public.current_season_id(); c uuid; bos uuid; p uuid; p2 uuid; pd uuid; fs uuid[]; nid uuid;
--     out jsonb := '{}'; h text; marked boolean;
--   begin
--     select pr.id into c from public.profiles pr where pr.role = 'commissioner' and not pr.banned order by pr.id limit 1;
--     select t.id into bos from public.teams t where t.code = 'BOS';
--     select mp.profile_id into p from public.market_pool(s) mp join public.profiles pr on pr.id = mp.profile_id
--      where not mp.suspended and pr.discord_id is not null and pr.in_guild is not false order by mp.profile_id limit 1;
--     select mp.profile_id into p2 from public.market_pool(s) mp where mp.profile_id <> p and not mp.suspended order by mp.profile_id limit 1;
--     select mp.profile_id into pd from public.market_pool(s) mp join public.profiles pr on pr.id = mp.profile_id
--      where mp.pos_group = 'D' and not mp.suspended and mp.profile_id <> p and mp.profile_id <> p2
--        and not (pr.in_guild is false and not exists (select 1 from public.guild_members g where g.profile_id = pr.id and g.present))
--      order by mp.profile_id limit 1;
--     select array_agg(q.id) into fs from (
--       select rs.id from public.roster_spots rs join public.teams t on t.id = rs.team_id
--        where rs.season_id = s and rs.team_id = bos and rs.status = 'active' and coalesce(rs.squad, 'pro') <> 'tc'
--          and coalesce(rs.origin, '') not in ('preseason_random', 'latecomer_random') and public.pos_group(rs.position) = 'F'
--          and rs.profile_id is distinct from t.owner_profile_id and rs.profile_id is distinct from t.gm_profile_id
--          and rs.profile_id is distinct from t.agm_profile_id
--        order by rs.id limit 2) q;
--     if c is null or bos is null or p is null or p2 is null or pd is null or coalesce(cardinality(fs), 0) <> 2 then
--       raise exception 'T9 setup: a subject was not found';
--     end if;
--
--     -- T9a: P2 marked out of the league Discord (under app.role_grant, which guard_profile_role honors), then assigned
--     begin
--       perform set_config('app.role_grant', 'on', true);
--       update public.profiles set in_guild = false where id = p2;
--       update public.guild_members set present = false where profile_id = p2;
--       perform set_config('app.role_grant', '', true);
--       marked := (select x.in_guild is false from public.profiles x where x.id = p2)
--                 and not exists (select 1 from public.guild_members g where g.profile_id = p2 and g.present);
--       perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
--       execute 'set local role authenticated';
--       begin
--         perform public.office_assign_player(p2, bos);
--         out := out || jsonb_build_object('t9a', 'assigned');
--       exception when sqlstate '23514' then
--         get stacked diagnostics h = pg_exception_hint;
--         out := out || jsonb_build_object('t9a', 'refused', 't9a_hint', h,
--           't9a_words', regexp_replace(sqlerrm, '^.* is not in the league Discord\.', '<player> is not in the league Discord.'));
--       end;
--       execute 'reset role';
--       perform set_config('request.jwt.claims', '', true);
--       out := out || jsonb_build_object('t9a_marked', marked);
--       raise exception using errcode = 'ZZ001';
--     exception when sqlstate 'ZZ001' then null;
--     end;
--
--     -- T9b: a bidding night with P's lot open, then P assigned
--     begin
--       insert into public.market_bid_nights (season_id, night, opens_at, new_until)
--       values (s, date '2099-01-03', now(), now() + interval '1 hour') returning id into nid;
--       insert into public.market_lots (night_id, season_id, profile_id, position, ord, gp_at_open)
--       select nid, s, p, mp.position, 1, 0 from public.market_pool(s) mp where mp.profile_id = p;
--       out := out || jsonb_build_object('t9b_lot', (select l.state from public.market_lots l where l.night_id = nid and l.profile_id = p));
--       perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
--       execute 'set local role authenticated';
--       begin
--         perform public.office_assign_player(p, bos);
--         out := out || jsonb_build_object('t9b', 'assigned');
--       exception when sqlstate '23514' then
--         get stacked diagnostics h = pg_exception_hint;
--         out := out || jsonb_build_object('t9b', 'refused', 't9b_hint', h,
--           't9b_words', regexp_replace(sqlerrm, '^.* is up for bidding tonight\.', '<player> is up for bidding tonight.'));
--       end;
--       execute 'reset role';
--       perform set_config('request.jwt.claims', '', true);
--       raise exception using errcode = 'ZZ001';
--     exception when sqlstate 'ZZ001' then null;
--     end;
--
--     -- T9c: two of the Bruins' forwards listed as defensemen (as the commissioner, whom guard_roster_immutable lets set a
--     -- position), so the club is two forwards short with two spots open; then a defenseman from the pool assigned to them
--     begin
--       out := out || jsonb_build_object('t9c_gap_before', public.roster_min_gap(s, bos, 'D', null));
--       perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
--       update public.roster_spots set position = 'D' where id = fs[1];
--       update public.roster_spots set position = 'D' where id = fs[2];
--       out := out || jsonb_build_object('t9c_gap_after', public.roster_min_gap(s, bos, 'D', null),
--         't9c_state', (select jsonb_build_object('free_spots', x->'free_spots', 'free_room_ok', (x->>'free_room')::bigint >= 750000)
--                         from public.market_club_state(bos) x));
--       execute 'set local role authenticated';
--       begin
--         perform public.office_assign_player(pd, bos);
--         out := out || jsonb_build_object('t9c', 'assigned');
--       exception when sqlstate '23514' then
--         get stacked diagnostics h = pg_exception_hint;
--         out := out || jsonb_build_object('t9c', 'refused', 't9c_hint', h,
--           't9c_words', regexp_replace(sqlerrm, '^Assigning .* would leave the ', 'Assigning <player> would leave the '));
--       end;
--       execute 'reset role';
--       perform set_config('request.jwt.claims', '', true);
--       raise exception using errcode = 'ZZ001';
--     exception when sqlstate 'ZZ001' then null;
--     end;
--
--     raise exception 'T9 (rolled back): %', out;
--   end $t9$;
-- It raised "T9 (rolled back): {"t9a": "refused", "t9b": "refused", "t9c": "refused", "t9b_lot": "open", "t9a_hint":
-- "not_in_guild", "t9b_hint": "in_bidding", "t9c_hint": "minimums", "t9a_words": "<player> is not in the league
-- Discord. A member who has left it comes off their roster within a day, so assign them once they rejoin.",
-- "t9b_words": "<player> is up for bidding tonight. Assign them after their bidding closes.", "t9c_state":
-- {"free_spots": 2, "free_room_ok": true}, "t9c_words": "Assigning <player> would leave the Bruins no room to reach the
-- Season 2 roster minimums of 6 forwards, 4 defensemen and 1 goaltender. Assign a player of the group the club is short
-- instead.", "t9a_marked": true, "t9c_gap_after": {"D": 0, "F": 2, "G": 0, "open": 1, "short": 2}, "t9c_gap_before":
-- {"D": 0, "F": 0, "G": 0, "open": 1, "short": 0}}" (Postgres's own text, keys in jsonb's order, wrapped here). A read
-- after it found no bidding night or lot for the season, the Bruins at six forwards and the pool at 22.

begin;

do $setup$
declare s uuid := public.current_season_id(); c uuid; m uuid; p uuid; p2 uuid; bos uuid; chi uuid; uta uuid;
begin
  select pr.id into c from public.profiles pr where pr.role = 'commissioner' and not pr.banned order by pr.id limit 1;
  select rs.profile_id into m from public.roster_spots rs join public.profiles pr on pr.id = rs.profile_id
   where rs.season_id = s and pr.role = 'member' and not pr.banned order by rs.profile_id limit 1;
  select t.id into bos from public.teams t where t.code = 'BOS';
  select t.id into chi from public.teams t where t.code = 'CHI';
  select t.id into uta from public.teams t where t.code = 'UTA';
  select mp.profile_id into p from public.market_pool(s) mp join public.profiles pr on pr.id = mp.profile_id
   where not mp.suspended and pr.discord_id is not null and pr.in_guild is not false order by mp.profile_id limit 1;
  select mp.profile_id into p2 from public.market_pool(s) mp where mp.profile_id <> p and not mp.suspended order by mp.profile_id limit 1;
  if c is null or m is null or p is null or p2 is null or bos is null or chi is null or uta is null then raise exception 'setup: a subject was not found'; end if;
  if (select count(*) from public.roster_spots x where x.season_id = s and x.team_id = bos and x.status = 'active') >= 15
     or (select count(*) from public.roster_spots x where x.season_id = s and x.team_id = chi and x.status = 'active') <> 15 then
    raise exception 'setup: the Bruins have no open spot or the Blackhawks are not full';
  end if;
  if exists (select 1 from pg_proc x join pg_namespace n on n.oid = x.pronamespace where n.nspname = 'public' and x.proname = 'office_assign_player') then
    raise exception 'setup: the door exists before the record';
  end if;
  perform set_config('rh.c', c::text, true); perform set_config('rh.m', m::text, true);
  perform set_config('rh.p', p::text, true); perform set_config('rh.p2', p2::text, true);
  perform set_config('rh.bos', bos::text, true); perform set_config('rh.chi', chi::text, true); perform set_config('rh.uta', uta::text, true);
end $setup$;

create function pg_temp.rh_probe() returns jsonb language plpgsql as $f$
declare
  c uuid := current_setting('rh.c'); m uuid := current_setting('rh.m'); p uuid := current_setting('rh.p'); p2 uuid := current_setting('rh.p2');
  bos uuid := current_setting('rh.bos'); chi uuid := current_setting('rh.chi'); uta uuid := current_setting('rh.uta');
  s uuid := public.current_season_id(); out jsonb := '{}'; r jsonb; v record; k text; who uuid; club uuid; pl uuid;
begin
  -- T1 and T2: a member who is not a commissioner, then anon
  foreach k in array array['t1', 't2'] loop
    begin
      if k = 't1' then
        perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      else
        perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); execute 'set local role anon';
      end if;
      begin
        r := public.office_assign_player(p, bos);
        out := out || jsonb_build_object(k, 'assigned');
      exception when sqlstate '42501' then
        out := out || jsonb_build_object(k, 'refused', k || '_words', sqlerrm);
      end;
      execute 'reset role'; perform set_config('request.jwt.claims', '', true);
      raise exception using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
  end loop;
  -- T3: C assigns P to the Bruins, and T4 inside it: C assigns P again, to the Mammoth
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    r := public.office_assign_player(p, bos);
    begin
      perform public.office_assign_player(p, uta);
      out := out || jsonb_build_object('t4', 'assigned');
    exception when sqlstate '23514' then
      out := out || jsonb_build_object('t4', 'refused', 't4_words', sqlerrm);
    end;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    select rs.origin, rs.salary, rs.squad, rs.status, rs.jersey_number as jersey, rs.position::text as pos,
           (select sr.position::text from public.season_registrations sr where sr.season_id = s and sr.profile_id = p) as reg_pos,
           (select sr.status::text from public.season_registrations sr where sr.season_id = s and sr.profile_id = p) as reg_status
      into v from public.roster_spots rs where rs.season_id = s and rs.profile_id = p and rs.team_id = bos;
    out := out || jsonb_build_object('t3', r, 't3_spot', to_jsonb(v),
      't3_notice', (select x.title || ' | ' || x.body from public.club_notices x where x.team_id = bos order by x.created_at desc, x.id desc limit 1),
      't3_bell', (select x.title || ' | ' || x.body from public.notifications x where x.profile_id = p order by x.created_at desc limit 1),
      't3_txn', (select x.type || ' | ' || x.description from public.transactions x where x.season_id = s order by x.created_at desc limit 1),
      't3_dm', (select x.content from public.discord_dms x where x.profile_id = p order by x.created_at desc limit 1),
      't3_audit', (select x.action || ' ' || x.target_type || ' ' || (x.target_id = r->>'spot_id')::text || ' ' || coalesce((x.actor = c)::text, 'no actor')
                     from public.admin_audit x order by x.created_at desc, x.id desc limit 1),
      't3_contract', (select jsonb_build_object('salary', x.salary, 'start', x.start_season, 'end', x.end_season, 'bos', x.team_id = bos)
                        from public.contracts x where x.profile_id = p and x.status = 'active' limit 1),
      't3_tenure', (select x.joined_how from public.roster_tenures x where x.season_id = s and x.profile_id = p and x.left_at is null limit 1),
      't3_in_pool', exists (select 1 from public.market_pool(s) mp where mp.profile_id = p),
      't3_bos_active', (select count(*) from public.roster_spots x where x.season_id = s and x.team_id = bos and x.status = 'active'),
      't3_guc', current_setting('app.office_assign', true));
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  -- T5 to T7: refusals for P2
  foreach k in array array['t5', 't6', 't7'] loop
    begin
      club := case k when 't5' then chi else bos end;
      if k = 't6' then
        update public.seasons set salary_cap = public.team_cap_used(s, bos) + 500000 where id = s;
      elsif k = 't7' then
        update public.profiles set in_guild = false where id = p2;
        update public.guild_members set present = false where profile_id = p2;
        out := out || jsonb_build_object('t7_marked', (select x.in_guild is false from public.profiles x where x.id = p2));
      end if;
      perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      begin
        perform public.office_assign_player(p2, club);
        out := out || jsonb_build_object(k, 'assigned');
      exception when sqlstate '23514' then
        out := out || jsonb_build_object(k, 'refused', k || '_words', sqlerrm);
      end;
      execute 'reset role'; perform set_config('request.jwt.claims', '', true);
      raise exception using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
  end loop;
  return out;
end $f$;

-- >>> record
do $pre$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.notify_roster_add()'::regprocedure) is distinct from 'c07c90f53ed5953b4b59cd89020d4aef'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.market_pool(uuid)'::regprocedure) is distinct from '652fb26cdb3247148a28eeb29d6581e4'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.market_club_state(uuid)'::regprocedure) is distinct from '5653dcbbc2ae9160b789b3ce58832042' then
    raise exception 'v5.60 office assign: notify_roster_add, market_pool or market_club_state is not the definition this record was written against (re-read them)';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'office_assign_player') then
    raise exception 'v5.60 office assign: public.office_assign_player already exists';
  end if;
end $pre$;

create function public.office_assign_player(p_profile uuid, p_team uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
/* v5.60 (commissioner, 2026-12-16: "an assign button where only commissioners can assign the player to a specific team"):
   a commissioner places a training camp pool player (public.market_pool, the one definition) on a club at the league
   minimum (season_rules mk.bid_open), at the position they signed up for, on a contract to the end of the season (Rule
   S2.4). Binding, counting the bids the club leads tonight: a roster spot, room under the cap, the 6/4/1 minimums (Rule 2.6
   keeps the roster limits on the office). Refused: a player up for bidding tonight, a member out of the league Discord.
   Not binding (commissioner, 2026-10-21: "Commissioners may move remove or edit any player at any time"): the movement
   deadline and a running suspension. Races: the club lock first, so every spot and cap read here is after any claim, bid,
   draw or trade holding it has committed; two moves placing the same player meet roster_spots' (season_id, profile_id) key,
   and the second is told the player was just placed. guard_roster_cap and place_new_roster_spot stay the final authority. */
declare v_season uuid; v_rules jsonb; v_price bigint; v_mp record; v_st jsonb; v_led int; v_name text; v_clean text;
        v_club text; v_spot uuid; v_sal bigint; v_jersey int; v_n int; v_con text;
begin
  if not public.is_commissioner() then
    raise exception 'Only a commissioner can assign a player from the training camp pool.' using errcode = '42501';
  end if;
  if p_profile is null or p_team is null then raise exception 'Choose the player and the club.' using errcode = '22023'; end if;
  v_season := public._market_ctx(p_team, 'freeagents');
  /* the post-draft fill for skipped picks draws from this pool first, as claims wait for it (market_claim) */
  if not exists (select 1 from public.app_config c where c.key = 'postdraft_done_' || v_season::text) then
    raise exception 'The post-draft fill for skipped picks runs first. Assignments open as soon as it has run.'
      using errcode = 'check_violation', hint = 'fill_pending';
  end if;
  select t.name into v_club from public.teams t where t.id = p_team;
  if v_club is null then raise exception 'That club does not exist.' using errcode = 'P0002'; end if;
  perform public._market_club_lock(p_team);
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'This player') into v_name from public.profiles p where p.id = p_profile;
  v_name := coalesce(v_name, 'This player');

  select mp.profile_id, mp.position, mp.pos_group into v_mp from public.market_pool(v_season) mp where mp.profile_id = p_profile;
  if v_mp.profile_id is null then
    select t.name into v_clean from public.roster_spots rs join public.teams t on t.id = rs.team_id
     where rs.season_id = v_season and rs.profile_id = p_profile;
    if v_clean is not null then
      raise exception '% is already on the % roster.', v_name, v_clean using errcode = 'check_violation', hint = 'rostered';
    end if;
    if exists (select 1 from public.market_waivers w where w.season_id = v_season and w.profile_id = p_profile and w.status = 'open') then
      raise exception '% is on waivers, so they join the training camp pool only if no club claims them. A commissioner can claim them for a club from the waiver list instead.',
        v_name using errcode = 'check_violation', hint = 'on_waivers';
    end if;
    raise exception '% is not in the training camp pool: they have no sign-up for this season, or are banned.', v_name
      using errcode = 'check_violation', hint = 'not_in_pool';
  end if;
  /* the Rule S2.4 draw's own rule: never a player the clubs are bidding on tonight */
  if exists (select 1 from public.market_lots ml where ml.season_id = v_season and ml.profile_id = p_profile and ml.state in ('open', 'running')) then
    raise exception '% is up for bidding tonight. Assign them after their bidding closes.', v_name
      using errcode = 'check_violation', hint = 'in_bidding';
  end if;
  /* read the way the draw and sweep_roster_departures read it: a member out of the Discord comes off the roster within a
     day, and that removal would owe the club a draw */
  if exists (select 1 from public.profiles p where p.id = p_profile and p.in_guild is false
              and not exists (select 1 from public.guild_members g where g.profile_id = p.id and g.present)) then
    raise exception '% is not in the league Discord. A member who has left it comes off their roster within a day, so assign them once they rejoin.',
      v_name using errcode = 'check_violation', hint = 'not_in_guild';
  end if;

  v_rules := public.season_rules(v_season);
  v_price := (v_rules->'mk'->>'bid_open')::bigint;
  if v_price is null then raise exception 'The Season 2 rules carry no opening price (season_rules mk.bid_open).'; end if;
  /* the room the Assign sheet shows: free_spots and free_room count the bids the club leads tonight (commissioners read them) */
  v_st := public.market_club_state(p_team);
  if v_st->'free_spots' is null or v_st->'free_room' is null then
    raise exception 'The club''s room could not be read (market_club_state gave no free_spots or free_room).';
  end if;
  v_led := jsonb_array_length(coalesce(v_st->'leading', '[]'::jsonb));
  if (v_st->>'free_spots')::int < 1 then
    raise exception '%', 'The ' || v_club || ' roster is full (' || ((v_st->>'active')::int + v_led) || ' of ' || (v_st->>'limit')
      || case when v_led > 0 then ', counting the ' || v_led || ' bid' || case when v_led = 1 then '' else 's' end || ' the club leads tonight' else '' end
      || '). The club must waive a player first.'
      using errcode = 'check_violation', hint = 'no_spot';
  end if;
  if (v_st->>'free_room')::bigint < v_price then
    raise exception '%', 'Assigning ' || v_name || ' at ' || public._money(v_price) || ' would put the ' || v_club || ' over the '
      || public._money((v_st->>'cap')::bigint) || ' cap: the club has ' || public._money(greatest((v_st->>'free_room')::bigint, 0)) || ' of room'
      || case when (v_st->>'committed')::bigint > 0 then ', counting the ' || public._money((v_st->>'committed')::bigint) || ' in bids it leads tonight' else '' end || '.'
      using errcode = 'check_violation', hint = 'over_cap';
  end if;
  if public._market_min_blocked(v_season, p_team, v_mp.pos_group) then
    raise exception '%', 'Assigning ' || v_name || ' would leave the ' || v_club || ' no room to reach the Season 2 roster minimums of '
      || public._market_group_word('F', (v_rules->'quota_min'->>'F')::int) || ', '
      || public._market_group_word('D', (v_rules->'quota_min'->>'D')::int) || ' and '
      || public._market_group_word('G', (v_rules->'quota_min'->>'G')::int) || '. Assign a player of the group the club is short instead.'
      using errcode = 'check_violation', hint = 'minimums';
  end if;

  v_jersey := public._market_jersey(v_season, p_team);
  /* notify_roster_add reads this for the club's notice; it names this one insert's player and is cleared after it */
  perform set_config('app.office_assign', p_profile::text, true);
  begin
    insert into public.roster_spots (season_id, team_id, profile_id, jersey_number, position, salary, origin, squad)
      values (v_season, p_team, p_profile, v_jersey, v_mp.position, v_price, 'assigned', 'pro')
      returning id, salary, jersey_number into v_spot, v_sal, v_jersey;
  exception when unique_violation then
    get stacked diagnostics v_con = constraint_name;
    if v_con = 'roster_spots_season_id_profile_id_key' then
      raise exception '% was just placed on a roster by another move. Nothing was assigned.', v_name
        using errcode = 'check_violation', hint = 'taken';
    end if;
    raise;
  end;
  perform set_config('app.office_assign', '', true);
  perform set_config('app.role_grant', 'on', true);
  update public.season_registrations set status = 'assigned' where season_id = v_season and profile_id = p_profile;
  get diagnostics v_n = row_count;
  perform set_config('app.role_grant', '', true);
  if v_n <> 1 then raise exception '% has no sign-up for the season to mark assigned. Nothing was assigned.', v_name; end if;

  v_clean := replace(replace(v_name, '<', ''), '>', '');
  insert into public.transactions (season_id, type, description)
    values (v_season, 'placed', v_club || ' received <b>' || v_clean || '</b> from the training camp pool, assigned by the league office at '
            || public._money(v_sal) || ' to the end of the season.');
  perform public._market_dm(p_profile, 'The league office assigned you from the training camp pool to the ' || v_club || ' at '
    || public._money(v_sal) || ', on a contract to the end of the season.');
  perform public.log_admin_action('office_assign_player', 'roster_spot', v_spot::text,
    jsonb_build_object('season_id', v_season, 'team_id', p_team, 'profile_id', p_profile, 'position', v_mp.position,
                       'salary', v_sal, 'jersey', v_jersey));
  return jsonb_build_object('ok', true, 'spot_id', v_spot, 'team_id', p_team, 'profile_id', p_profile, 'salary', v_sal, 'jersey', v_jersey);
end $function$;

revoke all on function public.office_assign_player(uuid, uuid) from public, anon, authenticated;
grant execute on function public.office_assign_player(uuid, uuid) to authenticated, service_role;

-- notify_roster_add: the club's notice for the door's insert
do $patch$
declare
  v_old text := $o$  if new.origin in ('waiver_claim', 'market_bid', 'market_placed') then$o$;
  v_new text := $n$  if coalesce(current_setting('app.office_assign', true), '') = new.profile_id::text then
    /* v5.60: a commissioner's assignment from the training camp pool (public.office_assign_player sets app.office_assign to
       the player's id for its one insert): a contract to the end of the season at the salary the door set */
    v_title := 'Assigned by the league office: ' || v_name || ' (' || v_pos || ')';
    v_body := v_name || ' was assigned to the club from the training camp pool by the league office, and joins the roster at '
      || public._money(new.salary) || ' to the end of the season (#' || new.jersey_number || ').';
  elsif new.origin in ('waiver_claim', 'market_bid', 'market_placed') then$n$;
  d text := pg_get_functiondef('public.notify_roster_add()'::regprocedure); n int;
begin
  n := (length(d) - length(replace(d, v_old, ''))) / length(v_old);
  if n <> 1 then raise exception 'v5.60 office assign: the notify_roster_add anchor matched % times', n; end if;
  d := replace(d, v_old, v_new);
  if position(v_new in d) = 0 then raise exception 'v5.60 office assign: the notify_roster_add patch did not take'; end if;
  execute d;
end $patch$;

-- self-checks: each must hold, or the migration fails and nothing is applied
do $chk$
declare
  f regprocedure := 'public.office_assign_player(uuid,uuid)'::regprocedure;
  s text := (select p.prosrc from pg_proc p where p.oid = 'public.office_assign_player(uuid,uuid)'::regprocedure);
  m text := (select p.prosrc from pg_proc p where p.oid = 'public.notify_roster_add()'::regprocedure);
  at_office int; at_market int;
begin
  if exists (select 1 from pg_proc p where p.oid = f and (not p.prosecdef or p.proconfig is distinct from array['search_path=""'])) then
    raise exception 'v5.60 check: office_assign_player is not a DEFINER with an empty search_path';
  end if;
  if not has_function_privilege('authenticated', f, 'execute') or not has_function_privilege('service_role', f, 'execute')
     or has_function_privilege('anon', f, 'execute')
     or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = f and a.grantee = 0) then
    raise exception 'v5.60 check: office_assign_player''s grants (authenticated and service_role only)';
  end if;
  if position('if not public.is_commissioner() then' in s) = 0
     or position('if not public.is_commissioner() then' in s) > position('public._market_ctx(p_team, ''freeagents'')' in s) then
    raise exception 'v5.60 check: office_assign_player does not check the commissioner first';
  end if;
  if position('public.market_pool(v_season)' in s) = 0 or position('public.market_club_state(p_team)' in s) = 0
     or position('public._market_min_blocked(v_season, p_team, v_mp.pos_group)' in s) = 0
     or position('perform public._market_club_lock(p_team);' in s) > position('public.market_pool(v_season)' in s) then
    raise exception 'v5.60 check: office_assign_player does not read the pool, the room and the minimums after the club lock';
  end if;
  at_office := position('if coalesce(current_setting(''app.office_assign'', true), '''') = new.profile_id::text then' in m);
  at_market := position('elsif new.origin in (''waiver_claim'', ''market_bid'', ''market_placed'') then' in m);
  if at_office = 0 or at_market = 0 or at_office > at_market
     or (length(m) - length(replace(m, 'current_setting(''app.office_assign'', true)', ''))) / length('current_setting(''app.office_assign'', true)') <> 1 then
    raise exception 'v5.60 check: notify_roster_add does not read app.office_assign once, before the market branch';
  end if;
  if position('Assigned by the league office: ' in m) = 0 then raise exception 'v5.60 check: the notice''s title'; end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.roster_spots'::regclass and t.tgname = 'on_roster_add_notify'
                    and t.tgfoid = 'public.notify_roster_add()'::regprocedure and t.tgenabled = 'O') then
    raise exception 'v5.60 check: notify_roster_add''s trigger is missing or disabled';
  end if;
  if exists (select 1 from pg_proc p where p.oid = 'public.notify_roster_add()'::regprocedure
              and (not p.prosecdef or p.proconfig is distinct from array['search_path=public'])) then
    raise exception 'v5.60 check: notify_roster_add''s security or search_path changed';
  end if;
end $chk$;
-- <<< record

do $ra$ begin perform set_config('rh.a', pg_temp.rh_probe()::text, true); end $ra$;

do $end$
declare a jsonb := current_setting('rh.a')::jsonb; bad text[] := '{}';
begin
  if a->>'t1' is distinct from 'refused' or position('Only a commissioner can assign a player from the training camp pool.' in coalesce(a->>'t1_words', '')) = 0 then bad := bad || 'T1: a member was not refused'::text; end if;
  if a->>'t2' is distinct from 'refused' then bad := bad || 'T2: anon was not refused'::text; end if;
  if (a->'t3'->>'ok')::boolean is not true then bad := bad || 'T3: the door did not answer ok'::text; end if;
  if a->'t3_spot'->>'origin' is distinct from 'assigned' or (a->'t3_spot'->>'salary')::bigint is distinct from 750000
     or a->'t3_spot'->>'squad' is distinct from 'pro' or a->'t3_spot'->>'status' is distinct from 'active'
     or a->'t3_spot'->>'pos' is distinct from a->'t3_spot'->>'reg_pos' or a->'t3_spot'->>'reg_status' is distinct from 'assigned' then
    bad := bad || 'T3: the roster spot or the sign-up'::text;
  end if;
  if position('Assigned by the league office: ' in coalesce(a->>'t3_notice', '')) <> 1
     or position('from the training camp pool by the league office, and joins the roster at $0.75M to the end of the season' in coalesce(a->>'t3_notice', '')) = 0 then
    bad := bad || 'T3: the club notice'::text;
  end if;
  if position('Added to a roster' in coalesce(a->>'t3_bell', '')) <> 1 then bad := bad || 'T3: the bell'::text; end if;
  if position('placed | Bruins received <b>' in coalesce(a->>'t3_txn', '')) <> 1
     or position('</b> from the training camp pool, assigned by the league office at $0.75M to the end of the season.' in coalesce(a->>'t3_txn', '')) = 0 then
    bad := bad || 'T3: the transactions row'::text;
  end if;
  if coalesce(a->>'t3_dm', '') is distinct from 'The league office assigned you from the training camp pool to the Bruins at $0.75M, on a contract to the end of the season.' then
    bad := bad || 'T3: the DM'::text;
  end if;
  if position('office_assign_player roster_spot true' in coalesce(a->>'t3_audit', '')) <> 1 then bad := bad || 'T3: the audit row'::text; end if;
  if (a->'t3_contract'->>'salary')::bigint is distinct from 750000 or (a->'t3_contract'->>'bos')::boolean is not true
     or a->'t3_contract'->>'start' is distinct from a->'t3_contract'->>'end' then bad := bad || 'T3: the contract'::text; end if;
  if a->>'t3_tenure' is distinct from 'assigned' then bad := bad || 'T3: the stint'::text; end if;
  if (a->>'t3_in_pool')::boolean is not false then bad := bad || 'T3: still in the pool'::text; end if;
  if (a->>'t3_bos_active')::int is distinct from 14 then bad := bad || 'T3: the Bruins'' count'::text; end if;
  if coalesce(a->>'t3_guc', '') <> '' then bad := bad || 'T3: app.office_assign was left set'::text; end if;
  if a->>'t4' is distinct from 'refused' or position('is already on the Bruins roster.' in coalesce(a->>'t4_words', '')) = 0 then bad := bad || 'T4'::text; end if;
  if a->>'t5' is distinct from 'refused' or position('The Blackhawks roster is full (15 of 15). The club must waive a player first.' in coalesce(a->>'t5_words', '')) = 0 then bad := bad || 'T5'::text; end if;
  if a->>'t6' is distinct from 'refused' or position('would put the Bruins over the ' in coalesce(a->>'t6_words', '')) = 0 then bad := bad || 'T6'::text; end if;
  if (a->>'t7_marked')::boolean is true and (a->>'t7' is distinct from 'refused' or position('is not in the league Discord.' in coalesce(a->>'t7_words', '')) = 0) then bad := bad || 'T7'::text; end if;
  if cardinality(bad) > 0 then raise exception 'REHEARSAL FAILED (rolled back): %; A %', array_to_string(bad, '; '), a; end if;
  raise exception 'REHEARSAL OK (rolled back): A %', a;
end $end$;
