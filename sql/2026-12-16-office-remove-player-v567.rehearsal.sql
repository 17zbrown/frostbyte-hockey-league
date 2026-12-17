-- Rehearsal for sql/2026-12-16-office-remove-player-v567.sql. The main session runs it on production as ONE execute_sql
-- call: one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2).
-- Agents never run it. Each pass undoes itself (SQLSTATE ZZ001, caught by that code alone); a refusal a pass expects is
-- caught by its own code (42501 or 23514) and recorded. The roster spots, archive rows, contracts, sign-ups, stints, bells,
-- club notices, transactions rows, audit rows, owed draws, staff channel posts and every pg_net call the passes make are
-- written inside the transaction and roll back with it, so nothing leaves.
--
-- The record's text from "do $pre$" on is carried below byte for byte between the markers
-- (tools/office-remove-player-v567.test.cjs pins it).
--
-- C a commissioner; M a rostered member who is not one; P a Colorado forward on the active roster who holds no seat (the
-- Avalanche full at 15 with nine forwards on 2026-12-16); PB a Boston forward who holds no seat (the Bruins at 13 with
-- exactly the six forwards Rule S2.4 requires); PB2 a second Boston forward and PD a Boston defenseman, neither holding a
-- seat (the Bruins with five defensemen, one over the minimum); P2 and PP training camp pool players; SH a seat holder on
-- their club's roster; OLD an unreinstated office removal from an earlier season; OTHER an unreinstated removal this season for another
-- reason (a departure from the league Discord, a ban or a season suspension).
-- Before the record (the baseline, B): C removes PB with admin_remove_from_roster, every other pool forward is put up for
-- bidding inside the pass (market_lots, which the draw leaves out), the deferred minimums check fires, and the draw runs.
-- Expected: two bells for PB (the generic "Roster move" and the pool bell), one owed draw, and the draw hands PB straight
-- back to the Bruins.
-- After it:
--   T1 M calls both doors as themselves (the API's role and claims): refused, 42501.
--   T2 anon calls both: refused, 42501 (no EXECUTE).
--   T3 C removes P from the Avalanche; every write is read back (the spot, the archive, the sign-up, the pool, the
--      contract, one bell, the club notices, the transactions row, the audit row, the stint, no owed draw). T3b C undoes
--      it; every write is read back (the same spot, the same contract active, the sign-up, the archive, the same stint
--      reopened, the bells, "Back on the roster" and no "Drafted:" or "Signed:", both transactions rows, both audit rows,
--      the one-game rule unchanged). T3c C undoes it again: refused.
--   T4 C removes P from the Bruins: refused (moved). T5 C removes SH: refused (seat_holder). T6 C removes PP: refused
--      (not_rostered).
--   T7 B again, through the door: the draw finds no forward (PB left out), the owed draw stays open and alerted; C undoes
--      the removal and the next draw lapses the owed draw ("The club is back at the minimum.").
--   T8 C removes P, assigns P2 to the Avalanche (full again), and undoes the removal: refused (no_spot).
--   T9 C removes P; the archive's removed_at moved two hours back and an Avalanche game an hour back, inside the pass; C
--      undoes it: a new stint, starting at the undo (after the removal and the game), the old one left closed.
--   T10 C undoes OTHER: refused (not_office). T13 C undoes OLD: refused (season).
--   T11 C removes P, assigns P to the Bruins and undoes the removal: refused (rostered); C removes P from the Bruins and
--      undoes the first removal: refused (stale).
--   T12 C removes P; the season's cap set inside the pass to the Avalanche's payroll plus P's salary less one dollar; C
--      undoes it: refused (over_cap).
--   Added after the review of 2026-12-17:
--   T14 C removes PB and PB2 from the Bruins (two forward draws owed), every other pool forward up for bidding: the draws
--      find no forward (each leaves out the other removed player as well as its own), both stay open, and neither is back.
--   T15 C removes P, and P is banned inside the pass: the undo refused (not_in_pool). T16 the same with P's sign-up
--      deleted (not_in_pool). T17 the same with P out of the league Discord (not_in_guild).
--   T18 C removes PD, then PB (the Bruins a forward short), and the season's roster limit is set inside the pass to leave
--      the Bruins one open spot: the undo of PD refused (minimums); the undo of PB done.
-- Not rehearsed: a player up for bidding (the check is the one exists() on market_lots the assign door shares, rehearsed
-- there in v5.60's T9b), and the free agent's test in a season the market does not run (no such season is current; its
-- query, the pool's own test of the sign-up and the ban, was read on production on 2026-12-17).
--
-- REHEARSAL: results recorded in the record's header once run.

begin;

do $setup$
declare s uuid := public.current_season_id(); c uuid; m uuid; p uuid; pb uuid; p2 uuid; pp uuid; sh uuid; sht uuid;
        col uuid; bos uuid; g_col uuid; old_rm uuid; other_rm uuid; pb2 uuid; pd uuid;
begin
  select pr.id into c from public.profiles pr where pr.role = 'commissioner' and not pr.banned order by pr.id limit 1;
  select rs.profile_id into m from public.roster_spots rs join public.profiles pr on pr.id = rs.profile_id
   where rs.season_id = s and pr.role = 'member' and not pr.banned order by rs.profile_id limit 1;
  select t.id into col from public.teams t where t.code = 'COL';
  select t.id into bos from public.teams t where t.code = 'BOS';
  select rs.profile_id into p from public.roster_spots rs join public.teams t on t.id = rs.team_id join public.profiles pr on pr.id = rs.profile_id
   where rs.season_id = s and rs.team_id = col and rs.status = 'active' and coalesce(rs.squad, 'pro') = 'pro' and public.pos_group(rs.position) = 'F'
     and rs.profile_id is distinct from t.owner_profile_id and rs.profile_id is distinct from t.gm_profile_id and rs.profile_id is distinct from t.agm_profile_id
     and pr.role = 'member' and not pr.banned and pr.in_guild is not false
     and exists (select 1 from public.guild_members g where g.profile_id = pr.id and g.present)
     and exists (select 1 from public.roster_tenures x where x.season_id = s and x.profile_id = rs.profile_id and x.team_id = col and x.left_at is null)
   order by rs.profile_id limit 1;
  select rs.profile_id into pb from public.roster_spots rs join public.teams t on t.id = rs.team_id join public.profiles pr on pr.id = rs.profile_id
   where rs.season_id = s and rs.team_id = bos and rs.status = 'active' and coalesce(rs.squad, 'pro') = 'pro' and public.pos_group(rs.position) = 'F'
     and rs.profile_id is distinct from t.owner_profile_id and rs.profile_id is distinct from t.gm_profile_id and rs.profile_id is distinct from t.agm_profile_id
     and pr.role = 'member' and not pr.banned and pr.in_guild is not false
     and exists (select 1 from public.guild_members g where g.profile_id = pr.id and g.present)
   order by rs.profile_id limit 1;
  select rs.profile_id into pb2 from public.roster_spots rs join public.teams t on t.id = rs.team_id join public.profiles pr on pr.id = rs.profile_id
   where rs.season_id = s and rs.team_id = bos and rs.status = 'active' and coalesce(rs.squad, 'pro') = 'pro' and public.pos_group(rs.position) = 'F'
     and rs.profile_id is distinct from t.owner_profile_id and rs.profile_id is distinct from t.gm_profile_id and rs.profile_id is distinct from t.agm_profile_id
     and pr.role = 'member' and not pr.banned and pr.in_guild is not false
     and exists (select 1 from public.guild_members g where g.profile_id = pr.id and g.present) and rs.profile_id <> pb
   order by rs.profile_id limit 1;
  select rs.profile_id into pd from public.roster_spots rs join public.teams t on t.id = rs.team_id join public.profiles pr on pr.id = rs.profile_id
   where rs.season_id = s and rs.team_id = bos and rs.status = 'active' and coalesce(rs.squad, 'pro') = 'pro' and public.pos_group(rs.position) = 'D'
     and rs.profile_id is distinct from t.owner_profile_id and rs.profile_id is distinct from t.gm_profile_id and rs.profile_id is distinct from t.agm_profile_id
     and pr.role = 'member' and not pr.banned and pr.in_guild is not false
     and exists (select 1 from public.guild_members g where g.profile_id = pr.id and g.present)
   order by rs.profile_id limit 1;
  select mp.profile_id into pp from public.market_pool(s) mp order by mp.profile_id limit 1;
  select mp.profile_id into p2 from public.market_pool(s) mp join public.profiles pr on pr.id = mp.profile_id
   where not mp.suspended and pr.in_guild is not false and exists (select 1 from public.guild_members g where g.profile_id = pr.id and g.present)
   order by mp.profile_id limit 1;
  select rs.profile_id, rs.team_id into sh, sht from public.roster_spots rs join public.teams t on t.id = rs.team_id
   where rs.season_id = s and rs.profile_id in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id) order by rs.profile_id limit 1;
  select g.id into g_col from public.games g where g.season_id = s and g.status = 'scheduled' and col in (g.home_team_id, g.away_team_id)
   order by g.scheduled_at limit 1;
  select r.id into old_rm from public.roster_spot_removals r where r.reason = 'removed by the league office' and r.reinstated_at is null and r.season_id <> s
   order by r.removed_at desc limit 1;
  select r.id into other_rm from public.roster_spot_removals r where r.season_id = s and r.reason is distinct from 'removed by the league office' and r.reinstated_at is null
   order by r.removed_at desc limit 1;
  if c is null or m is null or p is null or pb is null or p2 is null or pp is null or sh is null or col is null or bos is null
     or g_col is null or old_rm is null or other_rm is null or pb2 is null or pd is null then
    raise exception 'setup: a subject was not found';
  end if;
  if (select count(*) from public.roster_spots x where x.season_id = s and x.team_id = col and x.status = 'active') <> 15 then
    raise exception 'setup: the Avalanche are not full';
  end if;
  if (select count(*) from public.roster_spots x where x.season_id = s and x.team_id = bos and x.status = 'active' and public.pos_group(x.position) = 'F')
       is distinct from (public.season_rules(s)->'quota_min'->>'F')::bigint
     or (select count(*) from public.roster_spots x where x.season_id = s and x.team_id = bos and x.status = 'active') >= 15 then
    raise exception 'setup: the Bruins are not at the forward minimum with an open spot';
  end if;
  if (select count(*) from public.roster_spots x where x.season_id = s and x.team_id = bos and x.status = 'active' and public.pos_group(x.position) = 'D')
       <= (public.season_rules(s)->'quota_min'->>'D')::bigint then
    raise exception 'setup: the Bruins have no defenseman over the minimum';
  end if;
  if exists (select 1 from public.replacement_signings x where x.season_id = s and x.used_at is null) then
    raise exception 'setup: an owed draw is open before the rehearsal';
  end if;
  if exists (select 1 from pg_proc x join pg_namespace n on n.oid = x.pronamespace where n.nspname = 'public' and x.proname in ('office_remove_player', 'office_undo_removal')) then
    raise exception 'setup: a door exists before the record';
  end if;
  perform set_config('rh.c', c::text, true); perform set_config('rh.m', m::text, true); perform set_config('rh.p', p::text, true);
  perform set_config('rh.pb', pb::text, true); perform set_config('rh.p2', p2::text, true); perform set_config('rh.pp', pp::text, true);
  perform set_config('rh.sh', sh::text, true); perform set_config('rh.sht', sht::text, true);
  perform set_config('rh.col', col::text, true); perform set_config('rh.bos', bos::text, true); perform set_config('rh.g_col', g_col::text, true);
  perform set_config('rh.old_rm', old_rm::text, true); perform set_config('rh.other_rm', other_rm::text, true);
  perform set_config('rh.pb2', pb2::text, true); perform set_config('rh.pd', pd::text, true);
end $setup$;

-- B: the baseline, on the definitions before the record
do $base$
declare
  c uuid := current_setting('rh.c'); pb uuid := current_setting('rh.pb'); bos uuid := current_setting('rh.bos');
  s uuid := public.current_season_id(); out jsonb := '{}'; nid uuid; n int;
begin
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    perform public.admin_remove_from_roster(pb, s);
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    out := out || jsonb_build_object(
      'b_bells', (select coalesce(jsonb_agg(x.title order by x.title), '[]'::jsonb) from public.notifications x where x.profile_id = pb and x.created_at >= now() and x.type = 'waive'),
      'b_in_pool', exists (select 1 from public.market_pool(s) mp where mp.profile_id = pb and not mp.suspended));
    insert into public.market_bid_nights (season_id, night, opens_at, new_until)
      values (s, date '2099-01-03', now(), now() + interval '1 hour') returning id into nid;
    insert into public.market_lots (night_id, season_id, profile_id, position, ord, gp_at_open)
      select nid, s, mp.profile_id, mp.position, row_number() over (order by mp.profile_id), 0
        from public.market_pool(s) mp where mp.pos_group = 'F' and mp.profile_id <> pb;
    execute 'set constraints all immediate';
    out := out || jsonb_build_object('b_owed', (select count(*) from public.replacement_signings x
                                                  where x.season_id = s and x.team_id = bos and x.used_at is null and x.departed_profile_id = pb));
    n := public._market_draw_shortfalls(s);
    out := out || jsonb_build_object('b_drawn', n,
      'b_back', (select rs.origin from public.roster_spots rs where rs.season_id = s and rs.profile_id = pb and rs.team_id = bos));
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  perform set_config('rh.b', out::text, true);
end $base$;

create function pg_temp.rh_probe() returns jsonb language plpgsql as $f$
declare
  c uuid := current_setting('rh.c'); m uuid := current_setting('rh.m'); p uuid := current_setting('rh.p'); pb uuid := current_setting('rh.pb');
  p2 uuid := current_setting('rh.p2'); pp uuid := current_setting('rh.pp'); sh uuid := current_setting('rh.sh'); sht uuid := current_setting('rh.sht');
  col uuid := current_setting('rh.col'); bos uuid := current_setting('rh.bos'); g_col uuid := current_setting('rh.g_col');
  old_rm uuid := current_setting('rh.old_rm'); other_rm uuid := current_setting('rh.other_rm');
  pb2 uuid := current_setting('rh.pb2'); pd uuid := current_setting('rh.pd');
  s uuid := public.current_season_id(); out jsonb := '{}'; r jsonb; u jsonb; k text; h text; nid uuid; n int;
  v_con uuid; v_stint uuid; v_stints int; v_move text; v_sal bigint; v_jersey int; v_pos text; v_origin text; assigned boolean;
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
        perform public.office_remove_player(p, col);
        out := out || jsonb_build_object(k || '_remove', 'removed');
      exception when sqlstate '42501' then
        out := out || jsonb_build_object(k || '_remove', 'refused', k || '_remove_words', sqlerrm);
      end;
      begin
        perform public.office_undo_removal(other_rm);
        out := out || jsonb_build_object(k || '_undo', 'undone');
      exception when sqlstate '42501' then
        out := out || jsonb_build_object(k || '_undo', 'refused', k || '_undo_words', sqlerrm);
      end;
      execute 'reset role'; perform set_config('request.jwt.claims', '', true);
      raise exception using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
  end loop;

  -- T3: C removes P from the Avalanche; T3b: C undoes it; T3c: C undoes it again
  begin
    select x.id into v_con from public.contracts x where x.profile_id = p and x.status = 'active';
    select x.id into v_stint from public.roster_tenures x where x.season_id = s and x.profile_id = p and x.left_at is null;
    select count(*) into v_stints from public.roster_tenures x where x.season_id = s and x.profile_id = p;
    select rs.salary, rs.jersey_number, rs.position::text, rs.origin into v_sal, v_jersey, v_pos, v_origin
      from public.roster_spots rs where rs.season_id = s and rs.profile_id = p;
    v_move := public.can_move_player(s, p);
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    r := public.office_remove_player(p, col);
    execute 'reset role';
    execute 'set constraints all immediate';
    out := out || jsonb_build_object('t3', r,
      't3_spot_gone', not exists (select 1 from public.roster_spots x where x.season_id = s and x.profile_id = p),
      't3_archive', (select jsonb_build_object('reason', x.reason, 'by_c', x.removed_by = c, 'reinstated', x.reinstated_at is not null)
                       from public.roster_spot_removals x where x.id = (r->>'removal_id')::uuid),
      't3_signup', (select jsonb_build_object('status', x.status, 'waived', x.waived_at is not null) from public.season_registrations x where x.season_id = s and x.profile_id = p),
      't3_in_pool', exists (select 1 from public.market_pool(s) mp where mp.profile_id = p),
      't3_contract', (select x.status from public.contracts x where x.id = v_con),
      't3_bells', (select coalesce(jsonb_agg(x.title order by x.title), '[]'::jsonb) from public.notifications x where x.profile_id = p and x.created_at >= now() and x.type = 'waive'),
      't3_notices', (select coalesce(jsonb_agg(x.title order by x.created_at, x.id), '[]'::jsonb) from public.club_notices x where x.team_id = col and x.created_at >= now()),
      't3_txn', (select coalesce(jsonb_agg(x.type || ' | ' || x.description), '[]'::jsonb) from public.transactions x where x.season_id = s and x.created_at >= now()),
      't3_audit', (select coalesce(jsonb_agg(x.action || ' ' || x.target_type || ' ' || (x.target_id = r->>'spot_id')::text || ' ' || coalesce((x.actor = c)::text, 'no actor')), '[]'::jsonb)
                     from public.admin_audit x where x.created_at >= now()),
      't3_stint', (select jsonb_build_object('closed', x.left_at is not null, 'how', x.left_how) from public.roster_tenures x where x.id = v_stint),
      't3_owed', (select count(*) from public.replacement_signings x where x.season_id = s and x.team_id = col and x.used_at is null),
      't3_reason_guc', coalesce(current_setting('app.roster_reason', true), ''));
    execute 'set local role authenticated';
    u := public.office_undo_removal((r->>'removal_id')::uuid);
    begin
      perform public.office_undo_removal((r->>'removal_id')::uuid);
      out := out || jsonb_build_object('t3c', 'undone');
    exception when sqlstate '23514' then
      get stacked diagnostics h = pg_exception_hint;
      out := out || jsonb_build_object('t3c', 'refused', 't3c_hint', h);
    end;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    out := out || jsonb_build_object('t3b', u,
      't3b_spot', (select jsonb_build_object('salary', x.salary = v_sal, 'jersey_was', v_jersey, 'jersey', x.jersey_number, 'pos', x.position::text = v_pos,
                                             'origin', x.origin = v_origin, 'status', x.status, 'squad', x.squad, 'id', x.id::text = u->>'spot_id')
                     from public.roster_spots x where x.season_id = s and x.profile_id = p and x.team_id = col),
      't3b_contract', (select jsonb_build_object('status', x.status, 'col', x.team_id = col, 'salary', x.salary = v_sal) from public.contracts x where x.id = v_con),
      't3b_active_contracts', (select count(*) from public.contracts x where x.profile_id = p and x.status = 'active'),
      't3b_signup', (select jsonb_build_object('status', x.status, 'waived', x.waived_at is not null) from public.season_registrations x where x.season_id = s and x.profile_id = p),
      't3b_archive_reinstated', (select x.reinstated_at is not null from public.roster_spot_removals x where x.id = (r->>'removal_id')::uuid),
      't3b_stint', (select jsonb_build_object('same', x.id = v_stint, 'spot', x.spot_id::text = u->>'spot_id')
                      from public.roster_tenures x where x.season_id = s and x.profile_id = p and x.left_at is null),
      't3b_stints', (select count(*) from public.roster_tenures x where x.season_id = s and x.profile_id = p) - v_stints,
      't3b_bells', (select coalesce(jsonb_agg(x.title order by x.title), '[]'::jsonb) from public.notifications x
                     where x.profile_id = p and x.created_at >= now() and x.type in ('waive', 'sign')),
      't3b_notices', (select coalesce(jsonb_agg(x.title order by x.created_at, x.id), '[]'::jsonb) from public.club_notices x where x.team_id = col and x.created_at >= now()),
      't3b_notice_body', (select x.body from public.club_notices x where x.team_id = col and x.created_at >= now() and x.title like 'Back on the roster: %' limit 1),
      't3b_txn', (select coalesce(jsonb_agg(x.type || ' | ' || x.description order by x.type), '[]'::jsonb) from public.transactions x where x.season_id = s and x.created_at >= now()),
      't3b_audit', (select coalesce(jsonb_agg(x.action || ' ' || coalesce((x.actor = c)::text, 'no actor') order by x.action), '[]'::jsonb)
                      from public.admin_audit x where x.created_at >= now()),
      't3b_move_same', public.can_move_player(s, p) is not distinct from v_move,
      't3b_in_pool', exists (select 1 from public.market_pool(s) mp where mp.profile_id = p),
      't3b_notice_guc', coalesce(current_setting('app.roster_notice', true), ''));
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;

  -- T4 to T6: refusals before anything is removed
  foreach k in array array['t4', 't5', 't6'] loop
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      begin
        if k = 't4' then perform public.office_remove_player(p, bos);
        elsif k = 't5' then perform public.office_remove_player(sh, sht);
        else perform public.office_remove_player(pp, col); end if;
        out := out || jsonb_build_object(k, 'removed');
      exception when sqlstate '23514' then
        get stacked diagnostics h = pg_exception_hint;
        out := out || jsonb_build_object(k, 'refused', k || '_hint', h);
      end;
      execute 'reset role'; perform set_config('request.jwt.claims', '', true);
      raise exception using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
  end loop;

  -- T7: the draw after the record, then the undo and the next draw
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    r := public.office_remove_player(pb, bos);
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    out := out || jsonb_build_object('t7', r, 't7_in_pool', exists (select 1 from public.market_pool(s) mp where mp.profile_id = pb and not mp.suspended));
    insert into public.market_bid_nights (season_id, night, opens_at, new_until)
      values (s, date '2099-01-03', now(), now() + interval '1 hour') returning id into nid;
    insert into public.market_lots (night_id, season_id, profile_id, position, ord, gp_at_open)
      select nid, s, mp.profile_id, mp.position, row_number() over (order by mp.profile_id), 0
        from public.market_pool(s) mp where mp.pos_group = 'F' and mp.profile_id <> pb;
    execute 'set constraints all immediate';
    out := out || jsonb_build_object('t7_owed', (select count(*) from public.replacement_signings x
                                                   where x.season_id = s and x.team_id = bos and x.used_at is null and x.departed_profile_id = pb));
    n := public._market_draw_shortfalls(s);
    out := out || jsonb_build_object('t7_drawn', n,
      't7_back', exists (select 1 from public.roster_spots x where x.season_id = s and x.profile_id = pb),
      't7_open', (select jsonb_build_object('used', x.used_at is not null, 'alerted', x.alerted_at is not null) from public.replacement_signings x
                    where x.season_id = s and x.team_id = bos and x.departed_profile_id = pb order by x.created_at desc limit 1));
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    u := public.office_undo_removal((r->>'removal_id')::uuid);
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    n := public._market_draw_shortfalls(s);
    out := out || jsonb_build_object('t7_undo', u, 't7_redraw', n,
      't7_lapsed', (select x.lapsed_why from public.replacement_signings x where x.season_id = s and x.team_id = bos and x.departed_profile_id = pb
                      order by x.created_at desc limit 1),
      't7_bos_f', (select count(*) from public.roster_spots x where x.season_id = s and x.team_id = bos and x.status = 'active' and public.pos_group(x.position) = 'F'));
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;

  -- T8: the club full again before the undo
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    r := public.office_remove_player(p, col);
    begin
      perform public.office_assign_player(p2, col);
      out := out || jsonb_build_object('t8_assign', 'assigned');
    exception when sqlstate '23514' then
      get stacked diagnostics h = pg_exception_hint;
      out := out || jsonb_build_object('t8_assign', 'refused', 't8_assign_hint', h);
    end;
    begin
      perform public.office_undo_removal((r->>'removal_id')::uuid);
      out := out || jsonb_build_object('t8', 'undone');
    exception when sqlstate '23514' then
      get stacked diagnostics h = pg_exception_hint;
      out := out || jsonb_build_object('t8', 'refused', 't8_hint', h,
        't8_words', regexp_replace(sqlerrm, '\), so .* cannot go back on it\.', '), so <player> cannot go back on it.'));
    end;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;

  -- T9: a game between the removal and the undo
  begin
    select count(*) into v_stints from public.roster_tenures x where x.season_id = s and x.profile_id = p and x.team_id = col;
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    r := public.office_remove_player(p, col);
    execute 'reset role';
    update public.roster_spot_removals set removed_at = now() - interval '2 hours' where id = (r->>'removal_id')::uuid;
    update public.games set scheduled_at = now() - interval '1 hour' where id = g_col;
    execute 'set local role authenticated';
    u := public.office_undo_removal((r->>'removal_id')::uuid);
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    out := out || jsonb_build_object('t9', u,
      't9_stints', (select count(*) from public.roster_tenures x where x.season_id = s and x.profile_id = p and x.team_id = col) - v_stints,
      't9_open', (select jsonb_build_object('how', x.joined_how, 'spot', x.spot_id::text = u->>'spot_id',
                                            'after_removal', x.joined_at >= now() - interval '2 hours', 'after_game', x.joined_at > now() - interval '1 hour')
                    from public.roster_tenures x where x.season_id = s and x.profile_id = p and x.left_at is null));
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;

  -- T10 and T13: removals this door does not undo
  foreach k in array array['t10', 't13'] loop
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      begin
        perform public.office_undo_removal(case k when 't10' then other_rm else old_rm end);
        out := out || jsonb_build_object(k, 'undone');
      exception when sqlstate '23514' then
        get stacked diagnostics h = pg_exception_hint;
        out := out || jsonb_build_object(k, 'refused', k || '_hint', h);
      end;
      execute 'reset role'; perform set_config('request.jwt.claims', '', true);
      raise exception using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
  end loop;

  -- T11: the player on another roster, then off it again
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    r := public.office_remove_player(p, col);
    assigned := false;
    begin
      perform public.office_assign_player(p, bos);
      assigned := true;
    exception when sqlstate '23514' then
      get stacked diagnostics h = pg_exception_hint;
      out := out || jsonb_build_object('t11_assign_hint', h);
    end;
    out := out || jsonb_build_object('t11_assign', assigned);
    if assigned then
      begin
        perform public.office_undo_removal((r->>'removal_id')::uuid);
        out := out || jsonb_build_object('t11a', 'undone');
      exception when sqlstate '23514' then
        get stacked diagnostics h = pg_exception_hint;
        out := out || jsonb_build_object('t11a', 'refused', 't11a_hint', h);
      end;
      perform public.office_remove_player(p, bos);
      begin
        perform public.office_undo_removal((r->>'removal_id')::uuid);
        out := out || jsonb_build_object('t11b', 'undone');
      exception when sqlstate '23514' then
        get stacked diagnostics h = pg_exception_hint;
        out := out || jsonb_build_object('t11b', 'refused', 't11b_hint', h);
      end;
    end if;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;

  -- T12: no cap room for the salary
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    r := public.office_remove_player(p, col);
    execute 'reset role';
    update public.seasons set salary_cap = public.team_cap_used(s, col) + (r->>'salary')::bigint - 1 where id = s;
    execute 'set local role authenticated';
    begin
      perform public.office_undo_removal((r->>'removal_id')::uuid);
      out := out || jsonb_build_object('t12', 'undone');
    exception when sqlstate '23514' then
      get stacked diagnostics h = pg_exception_hint;
      out := out || jsonb_build_object('t12', 'refused', 't12_hint', h,
        't12_words', regexp_replace(sqlerrm, '^Putting .* back at ', 'Putting <player> back at '));
    end;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;

  -- T14: two forwards removed together; neither draw hands the club back the other
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    r := public.office_remove_player(pb, bos);
    u := public.office_remove_player(pb2, bos);
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    insert into public.market_bid_nights (season_id, night, opens_at, new_until)
      values (s, date '2099-01-03', now(), now() + interval '1 hour') returning id into nid;
    insert into public.market_lots (night_id, season_id, profile_id, position, ord, gp_at_open)
      select nid, s, mp.profile_id, mp.position, row_number() over (order by mp.profile_id), 0
        from public.market_pool(s) mp where mp.pos_group = 'F' and mp.profile_id not in (pb, pb2);
    execute 'set constraints all immediate';
    out := out || jsonb_build_object('t14_short', (u->>'short')::int,
      't14_in_pool', (select count(*) from public.market_pool(s) mp where mp.profile_id in (pb, pb2) and not mp.suspended),
      't14_owed', (select count(*) from public.replacement_signings x where x.season_id = s and x.team_id = bos and x.used_at is null and x.departed_profile_id in (pb, pb2)));
    n := public._market_draw_shortfalls(s);
    out := out || jsonb_build_object('t14_drawn', n,
      't14_back', (select count(*) from public.roster_spots x where x.season_id = s and x.profile_id in (pb, pb2)),
      't14_open', (select count(*) from public.replacement_signings x where x.season_id = s and x.team_id = bos and x.used_at is null
                     and x.alerted_at is not null and x.departed_profile_id in (pb, pb2)));
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;

  -- T15 to T17: the player no longer where the removal put them (app.role_grant, the house's trusted writer, so
  -- guard_profile_role keeps the ban and the Discord flag; app.quiet_expulsion, the house's switch for a ban that expels
  -- no one, so announce_expulsion_move queues no post even inside this rolled-back transaction)
  foreach k in array array['t15', 't16', 't17'] loop
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      r := public.office_remove_player(p, col);
      execute 'reset role';
      perform set_config('app.role_grant', 'on', true);
      if k = 't15' then
        perform set_config('app.quiet_expulsion', 'on', true);
        update public.profiles set banned = true where id = p;
      elsif k = 't16' then
        delete from public.season_registrations where season_id = s and profile_id = p;
      else
        update public.profiles set in_guild = false where id = p;
        update public.guild_members set present = false where profile_id = p;
      end if;
      perform set_config('app.role_grant', '', true); perform set_config('app.quiet_expulsion', '', true);
      out := out || jsonb_build_object(k || '_state', jsonb_build_object(
        'banned', (select pr.banned from public.profiles pr where pr.id = p),
        'signup', exists (select 1 from public.season_registrations x where x.season_id = s and x.profile_id = p),
        'in_guild', (select pr.in_guild from public.profiles pr where pr.id = p),
        'present', exists (select 1 from public.guild_members g where g.profile_id = p and g.present)));
      execute 'set local role authenticated';
      begin
        perform public.office_undo_removal((r->>'removal_id')::uuid);
        out := out || jsonb_build_object(k, 'undone');
      exception when sqlstate '23514' then
        get stacked diagnostics h = pg_exception_hint;
        out := out || jsonb_build_object(k, 'refused', k || '_hint', h);
      end;
      execute 'reset role'; perform set_config('request.jwt.claims', '', true);
      raise exception using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
  end loop;

  -- T18: the minimums, with the Bruins left one open spot
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    u := public.office_remove_player(pd, bos);
    r := public.office_remove_player(pb, bos);
    execute 'reset role';
    update public.seasons set roster_max = (select count(*) from public.roster_spots x where x.season_id = s and x.team_id = bos and x.status = 'active') + 1
     where id = s;
    out := out || jsonb_build_object('t18_limit', (public.season_rules(s)->>'roster_max')::int,
      't18_open', (public.roster_min_gap(s, bos, null, null)->>'open')::int, 't18_short', (public.roster_min_gap(s, bos, null, null)->>'F')::int);
    execute 'set local role authenticated';
    begin
      perform public.office_undo_removal((u->>'removal_id')::uuid);
      out := out || jsonb_build_object('t18_d', 'undone');
    exception when sqlstate '23514' then
      get stacked diagnostics h = pg_exception_hint;
      out := out || jsonb_build_object('t18_d', 'refused', 't18_d_hint', h,
        't18_d_words', regexp_replace(sqlerrm, '^Putting .* back would', 'Putting <player> back would'));
    end;
    begin
      perform public.office_undo_removal((r->>'removal_id')::uuid);
      out := out || jsonb_build_object('t18_f', 'undone');
    exception when sqlstate '23514' then
      get stacked diagnostics h = pg_exception_hint;
      out := out || jsonb_build_object('t18_f', 'refused', 't18_f_hint', h);
    end;
    execute 'reset role'; perform set_config('request.jwt.claims', '', true);
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  return out;
end $f$;

-- >>> record
do $pre$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.admin_remove_from_roster(uuid,uuid)'::regprocedure) is distinct from '8687aa66b1385085b1d506c870b2324e'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.reinstate_roster_spot(uuid)'::regprocedure) is distinct from '61d7196908e03c359c21887809c14eee'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.notify_roster_remove()'::regprocedure) is distinct from '03ae77f287776f260a8f5de0abc31ca7'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public._market_draw_shortfalls(uuid)'::regprocedure) is distinct from '0f12b3f16ec82a75869aa8b0c16d7ef6'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.notify_roster_add()'::regprocedure) is distinct from '58469dec6c937d41a0c9200afff96621'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public._roster_tenure_track()'::regprocedure) is distinct from 'a1c553987d510d998fbdb18f9856f543'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.check_roster_minimums()'::regprocedure) is distinct from 'fc9b13e0f3aa66be9a10a0d183e23960'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.market_club_state(uuid)'::regprocedure) is distinct from '5653dcbbc2ae9160b789b3ce58832042' then
    raise exception 'v5.66 office removal: a function this record calls, patches or relies on is not the definition it was written against (re-read them)';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname in ('office_remove_player', 'office_undo_removal')) then
    raise exception 'v5.66 office removal: office_remove_player or office_undo_removal already exists';
  end if;
end $pre$;

create function public.office_remove_player(p_profile uuid, p_team uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
/* v5.66 (commissioner, 2026-12-16: "Add the ability for commissioners to remove players from the club in the people page of
   the staff desk."): a commissioner takes a player off a club's roster for the current season. The removal is the league
   office's door, public.admin_remove_from_roster (archived as 'removed by the league office'; the sign-up pending again, so
   in a market season the player is in the training camp pool; the bell; the transactions row). This door names the club,
   so a stale page never removes a player from a club they have left, refuses a seat holder (Rule 2.6), takes the club lock
   first, and writes the audit row. The roster triggers do the rest, as for every removal, including the Rule S2.4 draw a
   club left under a minimum is owed (check_roster_minimums, at commit); the result says whether one follows. */
declare v_season uuid; v_club text; v_name text; v_spot public.roster_spots; v_other text; v_seat text; v_removal uuid;
        v_grp text; v_short int := 0;
begin
  if not public.is_commissioner() then
    raise exception 'Only a commissioner can remove a player from a club.' using errcode = '42501';
  end if;
  if p_profile is null or p_team is null then raise exception 'Choose the player and the club.' using errcode = '22023'; end if;
  v_season := public.current_season_id();
  if v_season is null then raise exception 'There is no current season to remove a player from.' using errcode = 'P0002'; end if;
  select t.name into v_club from public.teams t where t.id = p_team;
  if v_club is null then raise exception 'That club does not exist.' using errcode = 'P0002'; end if;
  perform public._market_club_lock(p_team);
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'This player') into v_name from public.profiles p where p.id = p_profile;
  v_name := coalesce(v_name, 'This player');

  select rs.* into v_spot from public.roster_spots rs where rs.season_id = v_season and rs.profile_id = p_profile;
  if v_spot.id is null then
    raise exception '% is not on a roster this season. Nothing was removed.', v_name
      using errcode = 'check_violation', hint = 'not_rostered';
  end if;
  if v_spot.team_id <> p_team then
    select t.name into v_other from public.teams t where t.id = v_spot.team_id;
    raise exception '% is no longer on the % roster: they are on the % now. Nothing was removed.', v_name, v_club, coalesce(v_other, 'another club')
      using errcode = 'check_violation', hint = 'moved';
  end if;
  /* protect_manager_spot's own test of a seat: the club's Owner, GM or AGM */
  select case when t.owner_profile_id = p_profile then 'Owner' when t.gm_profile_id = p_profile then 'GM'
              when t.agm_profile_id = p_profile then 'AGM' end
    into v_seat from public.teams t where t.id = p_team;
  if v_seat is not null then
    raise exception '% holds the % seat of the %, and the seat protects their roster spot (Rule 2.6). Take them out of the seat in the club editor first. Nothing was removed.',
      v_name, v_seat, v_club using errcode = 'check_violation', hint = 'seat_holder';
  end if;

  perform public.admin_remove_from_roster(p_profile, v_season);
  /* admin_remove_from_roster leaves the reason set; the archive has it (check_roster_minimums reads the archive at commit) */
  perform set_config('app.roster_reason', '', true);
  select r.id into v_removal from public.roster_spot_removals r
   where r.spot_id = v_spot.id and r.reason = 'removed by the league office' and r.reinstated_at is null
   order by r.removed_at desc limit 1;
  if v_removal is null then raise exception 'The removal of % was not archived, so nothing was removed.', v_name; end if;

  /* what check_roster_minimums will find at commit, read now with its own tests: an active spot, a season the market runs,
     after the draft, a group left short */
  v_grp := public.pos_group(v_spot.position);
  if v_spot.status = 'active' and public.market_on(v_season) and public._market_draft_done(v_season) then
    v_short := greatest(coalesce((public.roster_min_gap(v_season, p_team, null, null)->>v_grp)::int, 0), 0);
  end if;

  perform public.log_admin_action('office_remove_player', 'roster_spot', v_spot.id::text,
    jsonb_build_object('season_id', v_season, 'team_id', p_team, 'profile_id', p_profile, 'removal_id', v_removal,
                       'position', v_spot.position, 'salary', v_spot.salary, 'jersey', v_spot.jersey_number, 'origin', v_spot.origin));
  return jsonb_build_object('ok', true, 'removal_id', v_removal, 'spot_id', v_spot.id, 'team_id', p_team, 'profile_id', p_profile,
    'position', v_spot.position, 'salary', v_spot.salary, 'jersey', v_spot.jersey_number, 'group', v_grp, 'short', v_short,
    'draw', v_short > 0 and not public.moves_locked(v_season));
end $function$;

revoke all on function public.office_remove_player(uuid, uuid) from public, anon, authenticated;
grant execute on function public.office_remove_player(uuid, uuid) to authenticated, service_role;

create function public.office_undo_removal(p_removal uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
/* v5.66: a commissioner undoes the league office's removal (public.office_remove_player) while the player is still where
   the removal put them and the club has room for them. public.reinstate_roster_spot puts the spot back from the archive
   and revives the contract, and tests neither the ban nor the sign-up, so this door decides whether it may, after the club
   lock: only the office's own removal, not yet undone, this season, the player's latest; the player on no roster, still
   in the training camp pool (market_pool, the one definition: a ban, or a sign-up withdrawn, removed or declined, takes
   them out of it), not up for bidding and in the league Discord (the assign door's tests); and in a market season a spot,
   the cap room for the salary and room to reach the minimums (_market_min_blocked), counting the bids the club leads
   tonight, as an assignment counts them (a draw or an assignment since may have taken the spot). The club's notice is
   this door's (app.roster_notice 'batch' quiets notify_roster_add's "Drafted:" or "Signed:"). The stint the removal
   closed is reopened, in place of the one the re-inserted spot opened, when no game of the club and none the player
   played in came between, so the club's record and the one-game rule (can_move_player) read as if the removal had not
   happened; otherwise the new stint starts at the undo (the re-inserted spot's created_at). The lineups the removal
   cleared stay cleared. */
declare r public.roster_spot_removals; v_season uuid; v_name text; v_club text; v_other text; v_st jsonb; v_led int;
        v_old public.roster_tenures; v_spot public.roster_spots; v_n int; v_drawn text; v_rules jsonb;
begin
  if not public.is_commissioner() then
    raise exception 'Only a commissioner can undo a removal.' using errcode = '42501';
  end if;
  if p_removal is null then raise exception 'Choose the removal to undo.' using errcode = '22023'; end if;
  select x.* into r from public.roster_spot_removals x where x.id = p_removal;
  if r.id is null then raise exception 'That removal does not exist.' using errcode = 'P0002'; end if;
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'This player') into v_name from public.profiles p where p.id = r.profile_id;
  v_name := coalesce(v_name, 'This player');
  select t.name into v_club from public.teams t where t.id = r.team_id;
  if v_club is null then raise exception 'The club % was removed from no longer exists.', v_name using errcode = 'P0002'; end if;
  if r.reason is distinct from 'removed by the league office' then
    raise exception 'Only a removal by the league office can be undone here: % left the % roster (%).', v_name, v_club, coalesce(r.reason, 'no reason recorded')
      using errcode = 'check_violation', hint = 'not_office';
  end if;
  if r.reinstated_at is not null then
    raise exception 'The removal of % has already been undone.', v_name using errcode = 'check_violation', hint = 'undone';
  end if;
  v_season := public.current_season_id();
  if r.season_id is distinct from v_season then
    raise exception 'The removal of % was in an earlier season, so it cannot be undone.', v_name
      using errcode = 'check_violation', hint = 'season';
  end if;
  perform public._market_club_lock(r.team_id);
  /* a later removal of the player this season: one removed later, or of a spot made at or after this removal (two removals
     in one transaction share their removed_at) */
  if exists (select 1 from public.roster_spot_removals x where x.season_id = r.season_id and x.profile_id = r.profile_id and x.id <> r.id
              and (x.removed_at > r.removed_at or x.spot_created_at >= r.removed_at)) then
    raise exception '% has been on and off a roster again since this removal, so it cannot be undone.', v_name
      using errcode = 'check_violation', hint = 'stale';
  end if;
  select t.name into v_other from public.roster_spots rs join public.teams t on t.id = rs.team_id
   where rs.season_id = r.season_id and rs.profile_id = r.profile_id;
  if v_other is not null then
    raise exception '% is on the % roster now, so the removal cannot be undone.', v_name, v_other
      using errcode = 'check_violation', hint = 'rostered';
  end if;
  if exists (select 1 from public.market_lots ml where ml.season_id = r.season_id and ml.profile_id = r.profile_id and ml.state in ('open', 'running')) then
    raise exception '% is up for bidding tonight. Undo the removal after their bidding closes.', v_name
      using errcode = 'check_violation', hint = 'in_bidding';
  end if;
  /* still where the removal put them (Rule S2.4: "while the player remains in the training camp pool"), read with
     market_pool, the one definition, once the market runs; before the season's draft (market_pool answers nothing then)
     and in a season with no market, read with the pool's own tests of the sign-up and the ban. Without it the undo would
     put back a banned player, or one with no sign-up, on a live contract (review, 2026-12-17) */
  if public.market_on(r.season_id) and public._market_draft_done(r.season_id) then
    if not exists (select 1 from public.market_pool(r.season_id) mp where mp.profile_id = r.profile_id) then
      raise exception '% is no longer in the training camp pool: their sign-up was withdrawn, removed or declined, or they were banned. The removal cannot be undone.', v_name
        using errcode = 'check_violation', hint = 'not_in_pool';
    end if;
  elsif not exists (select 1 from public.season_registrations sr join public.profiles p on p.id = sr.profile_id
                     where sr.season_id = r.season_id and sr.profile_id = r.profile_id and sr.status <> 'declined' and not coalesce(p.banned, false)) then
    raise exception '% no longer has a sign-up for this season: it was withdrawn, removed or declined, or they were banned. The removal cannot be undone.', v_name
      using errcode = 'check_violation', hint = 'not_in_pool';
  end if;
  /* office_assign_player's own test, read the way the draw and sweep_roster_departures read it: a member out of the Discord
     comes off the roster within a day, and that removal would owe the club a second draw */
  if exists (select 1 from public.profiles p where p.id = r.profile_id and p.in_guild is false
              and not exists (select 1 from public.guild_members g where g.profile_id = p.id and g.present)) then
    raise exception '% is not in the league Discord. A member who has left it comes off their roster within a day, so undo the removal once they rejoin.',
      v_name using errcode = 'check_violation', hint = 'not_in_guild';
  end if;
  if public.market_on(r.season_id) then
    v_st := public.market_club_state(r.team_id);
    if v_st->'free_spots' is null or v_st->'free_room' is null then
      raise exception 'The club''s room could not be read (market_club_state gave no free_spots or free_room).';
    end if;
    v_led := jsonb_array_length(coalesce(v_st->'leading', '[]'::jsonb));
    if (v_st->>'free_spots')::int < 1 then
      raise exception '%', 'The ' || v_club || ' roster is full (' || ((v_st->>'active')::int + v_led) || ' of ' || (v_st->>'limit')
        || case when v_led > 0 then ', counting the ' || v_led || ' bid' || case when v_led = 1 then '' else 's' end || ' the club leads tonight' else '' end
        || '), so ' || v_name || ' cannot go back on it. A player drawn or assigned since the removal may have taken the spot.'
        using errcode = 'check_violation', hint = 'no_spot';
    end if;
    if (v_st->>'free_room')::bigint < coalesce(r.salary, 0) then
      raise exception '%', 'Putting ' || v_name || ' back at ' || public._money(coalesce(r.salary, 0)) || ' would put the ' || v_club || ' over the '
        || public._money((v_st->>'cap')::bigint) || ' cap: the club has ' || public._money(greatest((v_st->>'free_room')::bigint, 0)) || ' of room'
        || case when (v_st->>'committed')::bigint > 0 then ', counting the ' || public._money((v_st->>'committed')::bigint) || ' in bids it leads tonight' else '' end || '.'
        using errcode = 'check_violation', hint = 'over_cap';
    end if;
    /* office_assign_player's third test: a player of a group the club is not short in never takes the spot its minimums
       need (a club owed a forward draw keeps its open spot for the forward, or the draw finds no spot and alerts the staff
       on every tick) */
    if public._market_min_blocked(r.season_id, r.team_id, public.pos_group(r.position)) then
      v_rules := public.season_rules(r.season_id);
      raise exception '%', 'Putting ' || v_name || ' back would leave the ' || v_club || ' no room to reach the Season 2 roster minimums of '
        || public._market_group_word('F', (v_rules->'quota_min'->>'F')::int) || ', '
        || public._market_group_word('D', (v_rules->'quota_min'->>'D')::int) || ' and '
        || public._market_group_word('G', (v_rules->'quota_min'->>'G')::int) || ': the club''s open spot is needed for the group it is short in.'
        using errcode = 'check_violation', hint = 'minimums';
    end if;
  end if;

  /* the stint the removal closed; reopened below only if no game of the club, and none the player played in, came between */
  select t.* into v_old from public.roster_tenures t
   where t.season_id = r.season_id and t.profile_id = r.profile_id and t.team_id = r.team_id and t.spot_id = r.spot_id
     and t.left_at is not null and t.left_how = 'removed by the league office'
   order by t.left_at desc limit 1;
  if v_old.id is not null and (
       exists (select 1 from public.games g where g.season_id = r.season_id and r.team_id in (g.home_team_id, g.away_team_id)
                 and g.scheduled_at > r.removed_at and g.scheduled_at <= now())
    or exists (select 1 from public.game_stats gs join public.games g on g.id = gs.game_id
                where gs.profile_id = r.profile_id and g.scheduled_at > r.removed_at)) then
    v_old := null;
  end if;

  perform set_config('app.roster_notice', 'batch', true);
  perform public.reinstate_roster_spot(p_removal);
  perform set_config('app.roster_notice', '', true);
  select rs.* into v_spot from public.roster_spots rs
   where rs.season_id = r.season_id and rs.team_id = r.team_id and rs.profile_id = r.profile_id;
  if v_spot.id is null then raise exception 'The undo did not put % back on the % roster.', v_name, v_club; end if;

  if v_old.id is not null and v_old.position = v_spot.position::text and v_old.squad is not distinct from v_spot.squad then
    /* the stints _roster_tenure_track opened for the re-inserted spot (its id is new) give way to the one the removal closed */
    delete from public.roster_tenures t where t.season_id = r.season_id and t.profile_id = r.profile_id and t.spot_id = v_spot.id;
    get diagnostics v_n = row_count;
    if v_n < 1 then raise exception 'The undo found no stint for % on the % to replace.', v_name, v_club; end if;
    update public.roster_tenures t set left_at = null, left_how = null, spot_id = v_spot.id where t.id = v_old.id and t.left_at is not null;
    get diagnostics v_n = row_count;
    if v_n <> 1 then raise exception 'The stint the removal of % closed could not be reopened.', v_name; end if;
  else
    v_old := null;
  end if;

  perform public.club_notify(r.team_id, 'sign', 'Back on the roster: ' || v_name || ' (' || public._pos_word(v_spot.position) || ')',
    v_name || ' is back on the roster: the league office undid their removal, and their ' || public._money(v_spot.salary)
      || ' contract runs as before (#' || v_spot.jersey_number || ').', null, 'manager', null);
  /* a replacement drawn for this removal in the meantime stays on the roster; the page names them */
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'a player') into v_drawn
    from public.replacement_signings x
    join public.season_registrations sr on sr.id = x.used_registration_id
    join public.profiles p on p.id = sr.profile_id
   where x.season_id = r.season_id and x.team_id = r.team_id and x.departed_profile_id = r.profile_id and x.created_at >= r.removed_at
     and exists (select 1 from public.roster_spots rs where rs.season_id = r.season_id and rs.team_id = r.team_id and rs.profile_id = sr.profile_id)
   order by x.used_at desc limit 1;
  return jsonb_build_object('ok', true, 'spot_id', v_spot.id, 'team_id', r.team_id, 'profile_id', r.profile_id,
    'position', v_spot.position, 'salary', v_spot.salary, 'jersey', v_spot.jersey_number,
    'stint', case when v_old.id is null then 'new' else 'reopened' end, 'drawn', v_drawn);
end $function$;

revoke all on function public.office_undo_removal(uuid) from public, anon, authenticated;
grant execute on function public.office_undo_removal(uuid) to authenticated, service_role;

-- notify_roster_remove: no second bell for the league office's removal
do $patch$
declare
  v_old1 text := $o$  perform public.create_notification(old.profile_id, 'waive', 'Roster move',$o$;
  v_new1 text := $n$  /* v5.66: the league office's removal (admin_remove_from_roster) bells the player itself with where they now stand (the
     training camp pool, or a free agent), so this generic bell would be a second one for the same move */
  if coalesce(current_setting('app.roster_reason', true), '') <> 'removed by the league office' then
  perform public.create_notification(old.profile_id, 'waive', 'Roster move',$n$;
  v_old2 text := $o$         else 'You were released from '||coalesce(tn,'a club')||'.' end, null, null);   -- v4.58: Season 2 waiver bell$o$;
  v_new2 text := $n$         else 'You were released from '||coalesce(tn,'a club')||'.' end, null, null);   -- v4.58: Season 2 waiver bell
  end if;$n$;
  d text := pg_get_functiondef('public.notify_roster_remove()'::regprocedure); n int;
begin
  n := (length(d) - length(replace(d, v_old1, ''))) / length(v_old1);
  if n <> 1 then raise exception 'v5.66 office removal: the notify_roster_remove bell anchor matched % times', n; end if;
  n := (length(d) - length(replace(d, v_old2, ''))) / length(v_old2);
  if n <> 1 then raise exception 'v5.66 office removal: the notify_roster_remove bell end anchor matched % times', n; end if;
  d := replace(replace(d, v_old1, v_new1), v_old2, v_new2);
  if position(v_new1 in d) = 0 or position(v_new2 in d) = 0 then raise exception 'v5.66 office removal: the notify_roster_remove patch did not take'; end if;
  execute d;
end $patch$;

-- _market_draw_shortfalls: never draw for a club a player the league office removed from it
do $patch$
declare
  v_old text := $o$       where mp.pos_group = r.pos_group and not mp.suspended
$o$;
  v_new text := $n$       where mp.pos_group = r.pos_group and not mp.suspended
         /* v5.66: never the player whose departure owes the draw, and never a player the league office removed from this
            club this season: the office's removal puts them in the training camp pool, and the draw would hand them
            straight back to the club it took them from, whichever departure owes the draw (two removed together, or one
            removed earlier without a draw owed) */
         and mp.profile_id is distinct from r.departed_profile_id
         and not exists (select 1 from public.roster_spot_removals x where x.season_id = p_season and x.team_id = r.team_id
                           and x.profile_id = mp.profile_id and x.reason = 'removed by the league office' and x.reinstated_at is null)
$n$;
  d text := pg_get_functiondef('public._market_draw_shortfalls(uuid)'::regprocedure); n int;
begin
  n := (length(d) - length(replace(d, v_old, ''))) / length(v_old);
  if n <> 1 then raise exception 'v5.66 office removal: the _market_draw_shortfalls anchor matched % times', n; end if;
  d := replace(d, v_old, v_new);
  if position(v_new in d) = 0 then raise exception 'v5.66 office removal: the _market_draw_shortfalls patch did not take'; end if;
  execute d;
end $patch$;

-- self-checks: each must hold, or the migration fails and nothing is applied
do $chk$
declare
  f_rm regprocedure := 'public.office_remove_player(uuid,uuid)'::regprocedure;
  f_un regprocedure := 'public.office_undo_removal(uuid)'::regprocedure;
  s_rm text := (select p.prosrc from pg_proc p where p.oid = 'public.office_remove_player(uuid,uuid)'::regprocedure);
  s_un text := (select p.prosrc from pg_proc p where p.oid = 'public.office_undo_removal(uuid)'::regprocedure);
  s_nr text := (select p.prosrc from pg_proc p where p.oid = 'public.notify_roster_remove()'::regprocedure);
  s_dr text := (select p.prosrc from pg_proc p where p.oid = 'public._market_draw_shortfalls(uuid)'::regprocedure);
  f regprocedure; guard text := 'if coalesce(current_setting(''app.roster_reason'', true), '''') <> ''removed by the league office'' then';
  excl text := 'and mp.profile_id is distinct from r.departed_profile_id';
  excl2 text := 'and x.profile_id = mp.profile_id and x.reason = ''removed by the league office'' and x.reinstated_at is null)';
  pool text := 'from public.market_pool(r.season_id) mp where mp.profile_id = r.profile_id';
  minb text := 'public._market_min_blocked(r.season_id, r.team_id, public.pos_group(r.position))';
  rein text := 'perform public.reinstate_roster_spot(p_removal);';
begin
  foreach f in array array[f_rm, f_un] loop
    if exists (select 1 from pg_proc p where p.oid = f and (not p.prosecdef or p.proconfig is distinct from array['search_path=""'])) then
      raise exception 'v5.66 check: % is not a DEFINER with an empty search_path', f;
    end if;
    if not has_function_privilege('authenticated', f, 'execute') or not has_function_privilege('service_role', f, 'execute')
       or has_function_privilege('anon', f, 'execute')
       or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = f and a.grantee = 0) then
      raise exception 'v5.66 check: %''s grants (authenticated and service_role only)', f;
    end if;
  end loop;
  if position('if not public.is_commissioner() then' in s_rm) = 0
     or position('if not public.is_commissioner() then' in s_rm) > position('perform public._market_club_lock(p_team);' in s_rm)
     or position('perform public._market_club_lock(p_team);' in s_rm) > position('from public.roster_spots rs where rs.season_id = v_season and rs.profile_id = p_profile' in s_rm)
     or position('from public.roster_spots rs where rs.season_id = v_season and rs.profile_id = p_profile' in s_rm) > position('perform public.admin_remove_from_roster(p_profile, v_season);' in s_rm)
     or position('public.log_admin_action(''office_remove_player''' in s_rm) = 0 then
    raise exception 'v5.66 check: office_remove_player does not check the commissioner, lock, read the spot and then remove, with its audit row';
  end if;
  if position('if not public.is_commissioner() then' in s_un) = 0 or position('perform public._market_club_lock(r.team_id);' in s_un) = 0
     or position('perform set_config(''app.roster_notice'', ''batch'', true);' in s_un) = 0
     or position('if not public.is_commissioner() then' in s_un) > position('from public.roster_spot_removals x where x.id = p_removal' in s_un)
     or position('perform public._market_club_lock(r.team_id);' in s_un) > position('from public.roster_spots rs join public.teams t on t.id = rs.team_id' in s_un)
     or position('perform public._market_club_lock(r.team_id);' in s_un) > position('public.market_club_state(r.team_id)' in s_un)
     or position('perform set_config(''app.roster_notice'', ''batch'', true);' in s_un) > position('perform public.reinstate_roster_spot(p_removal);' in s_un)
     or position('perform public.reinstate_roster_spot(p_removal);' in s_un) > position('perform set_config(''app.roster_notice'', '''', true);' in s_un)
     or (length(s_un) - length(replace(s_un, 'public.reinstate_roster_spot(', ''))) / length('public.reinstate_roster_spot(') <> 1 then
    raise exception 'v5.66 check: office_undo_removal does not check the commissioner, lock before its reads, and quiet notify_roster_add around one reinstatement';
  end if;
  if position(pool in s_un) = 0 or position('hint = ''not_in_guild''' in s_un) = 0 or position(minb in s_un) = 0
     or position('perform public._market_club_lock(r.team_id);' in s_un) > position(pool in s_un)
     or position(pool in s_un) > position(rein in s_un) or position('hint = ''not_in_guild''' in s_un) > position(rein in s_un)
     or position(minb in s_un) > position(rein in s_un) then
    raise exception 'v5.66 check: office_undo_removal does not test the pool, the Discord and the minimums after the lock and before the reinstatement';
  end if;
  if (length(s_nr) - length(replace(s_nr, guard, ''))) / length(guard) <> 1
     or position(guard in s_nr) > position('perform public.create_notification(old.profile_id, ''waive'', ''Roster move'',' in s_nr) then
    raise exception 'v5.66 check: notify_roster_remove does not guard the generic bell once, before it';
  end if;
  if (length(s_dr) - length(replace(s_dr, excl, ''))) / length(excl) <> 1
     or position('from public.market_pool(p_season) mp' in s_dr) > position(excl in s_dr)
     or position(excl in s_dr) > position('order by random() limit 1' in s_dr)
     or (length(s_dr) - length(replace(s_dr, excl2, ''))) / length(excl2) <> 1
     or position(excl in s_dr) > position(excl2 in s_dr) or position(excl2 in s_dr) > position('order by random() limit 1' in s_dr) then
    raise exception 'v5.66 check: _market_draw_shortfalls does not leave out the departed player and the office''s removals from the club, once each, inside the pick';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.roster_spots'::regclass and t.tgfoid = 'public.notify_roster_remove()'::regprocedure and t.tgenabled = 'O') then
    raise exception 'v5.66 check: notify_roster_remove''s trigger is missing or disabled';
  end if;
  if exists (select 1 from pg_proc p where p.oid = 'public.notify_roster_remove()'::regprocedure and (not p.prosecdef or p.proconfig is distinct from array['search_path=public']))
     or exists (select 1 from pg_proc p where p.oid = 'public._market_draw_shortfalls(uuid)'::regprocedure and (not p.prosecdef or p.proconfig is distinct from array['search_path=""']))
     or has_function_privilege('authenticated', 'public._market_draw_shortfalls(uuid)'::regprocedure, 'execute')
     or has_function_privilege('anon', 'public._market_draw_shortfalls(uuid)'::regprocedure, 'execute') then
    raise exception 'v5.66 check: a patched function''s security, search_path or grants changed';
  end if;
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.admin_remove_from_roster(uuid,uuid)'::regprocedure) is distinct from '8687aa66b1385085b1d506c870b2324e'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.reinstate_roster_spot(uuid)'::regprocedure) is distinct from '61d7196908e03c359c21887809c14eee'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.notify_roster_add()'::regprocedure) is distinct from '58469dec6c937d41a0c9200afff96621'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public._roster_tenure_track()'::regprocedure) is distinct from 'a1c553987d510d998fbdb18f9856f543' then
    raise exception 'v5.66 check: a function the doors call or rely on changed';
  end if;
end $chk$;
-- <<< record

do $ra$ begin perform set_config('rh.a', pg_temp.rh_probe()::text, true); end $ra$;

do $end$
declare a jsonb := current_setting('rh.a')::jsonb; b jsonb := current_setting('rh.b')::jsonb; bad text[] := '{}';
begin
  -- B: the two faults before the record
  if b->'b_bells' is distinct from '["Roster move", "You are in the training camp pool"]'::jsonb then bad := bad || 'B: the baseline did not show the two bells'::text; end if;
  if (b->>'b_in_pool')::boolean is not true or (b->>'b_owed')::int is distinct from 1 or (b->>'b_drawn')::int is distinct from 1
     or b->>'b_back' is distinct from 'market_placed' then
    bad := bad || 'B: the baseline did not show the draw handing PB back'::text;
  end if;
  -- T1, T2
  if a->>'t1_remove' is distinct from 'refused' or a->>'t1_remove_words' is distinct from 'Only a commissioner can remove a player from a club.'
     or a->>'t1_undo' is distinct from 'refused' or a->>'t1_undo_words' is distinct from 'Only a commissioner can undo a removal.' then
    bad := bad || 'T1: a member was not refused'::text;
  end if;
  if a->>'t2_remove' is distinct from 'refused' or a->>'t2_undo' is distinct from 'refused' then bad := bad || 'T2: anon was not refused'::text; end if;
  -- T3: the removal
  if (a->'t3'->>'ok')::boolean is not true or (a->'t3'->>'short')::int is distinct from 0 or (a->'t3'->>'draw')::boolean is not false
     or a->'t3'->>'group' is distinct from 'F' or a->'t3'->>'removal_id' is null then
    bad := bad || 'T3: the door''s answer'::text;
  end if;
  if (a->>'t3_spot_gone')::boolean is not true or a->'t3_archive'->>'reason' is distinct from 'removed by the league office'
     or (a->'t3_archive'->>'by_c')::boolean is not true or (a->'t3_archive'->>'reinstated')::boolean is not false then
    bad := bad || 'T3: the spot or its archive'::text;
  end if;
  if a->'t3_signup'->>'status' is distinct from 'pending' or (a->'t3_signup'->>'waived')::boolean is not true or (a->>'t3_in_pool')::boolean is not true then
    bad := bad || 'T3: the sign-up or the pool'::text;
  end if;
  if a->>'t3_contract' is distinct from 'expired' then bad := bad || 'T3: the contract'::text; end if;
  if a->'t3_bells' is distinct from '["You are in the training camp pool"]'::jsonb then bad := bad || 'T3: not exactly one bell'::text; end if;
  if not exists (select 1 from jsonb_array_elements_text(a->'t3_notices') e where e like 'Removed by the league office: %')
     or exists (select 1 from jsonb_array_elements_text(a->'t3_notices') e where e like 'Drafted: %' or e like 'Signed: %') then
    bad := bad || 'T3: the club notices'::text;
  end if;
  if jsonb_array_length(a->'t3_txn') <> 1 or position('waive | League office removed <b>' in a->'t3_txn'->>0) <> 1
     or position('</b> from Avalanche; they are now in the training camp pool (Rule S2.5)' in a->'t3_txn'->>0) = 0 then
    bad := bad || 'T3: the transactions row'::text;
  end if;
  if a->'t3_audit' is distinct from '["office_remove_player roster_spot true true"]'::jsonb then bad := bad || 'T3: the audit row'::text; end if;
  if (a->'t3_stint'->>'closed')::boolean is not true or a->'t3_stint'->>'how' is distinct from 'removed by the league office' then bad := bad || 'T3: the stint'::text; end if;
  if (a->>'t3_owed')::int is distinct from 0 then bad := bad || 'T3: a draw was owed'::text; end if;
  if a->>'t3_reason_guc' is distinct from '' then bad := bad || 'T3: app.roster_reason was left set'::text; end if;
  -- T3b: the undo
  if (a->'t3b'->>'ok')::boolean is not true or a->'t3b'->>'stint' is distinct from 'reopened' or a->'t3b'->'drawn' is distinct from 'null'::jsonb then
    bad := bad || 'T3b: the door''s answer'::text;
  end if;
  if (a->'t3b_spot'->>'salary')::boolean is not true or (a->'t3b_spot'->>'pos')::boolean is not true or (a->'t3b_spot'->>'origin')::boolean is not true
     or a->'t3b_spot'->>'status' is distinct from 'active' or a->'t3b_spot'->>'squad' is distinct from 'pro' or (a->'t3b_spot'->>'id')::boolean is not true then
    bad := bad || 'T3b: the spot'::text;
  end if;
  if a->'t3b_contract'->>'status' is distinct from 'active' or (a->'t3b_contract'->>'col')::boolean is not true
     or (a->'t3b_contract'->>'salary')::boolean is not true or (a->>'t3b_active_contracts')::int is distinct from 1 then
    bad := bad || 'T3b: the contract'::text;
  end if;
  if a->'t3b_signup'->>'status' is distinct from 'assigned' or (a->'t3b_signup'->>'waived')::boolean is not false
     or (a->>'t3b_archive_reinstated')::boolean is not true or (a->>'t3b_in_pool')::boolean is not false then
    bad := bad || 'T3b: the sign-up, the archive or the pool'::text;
  end if;
  if (a->'t3b_stint'->>'same')::boolean is not true or (a->'t3b_stint'->>'spot')::boolean is not true or (a->>'t3b_stints')::int is distinct from 0 then
    bad := bad || 'T3b: the stint was not reopened in place'::text;
  end if;
  if a->'t3b_bells' is distinct from '["Added to a roster", "You are in the training camp pool"]'::jsonb then bad := bad || 'T3b: the bells'::text; end if;
  if not exists (select 1 from jsonb_array_elements_text(a->'t3b_notices') e where e like 'Back on the roster: %')
     or exists (select 1 from jsonb_array_elements_text(a->'t3b_notices') e where e like 'Drafted: %' or e like 'Signed: %')
     or position(' is back on the roster: the league office undid their removal, and their $' in coalesce(a->>'t3b_notice_body', '')) = 0
     or position(' contract runs as before (#' in coalesce(a->>'t3b_notice_body', '')) = 0 then
    bad := bad || 'T3b: the club notices'::text;
  end if;
  if jsonb_array_length(a->'t3b_txn') <> 2 or position('sign | League office reinstated <b>' in a->'t3b_txn'->>0) <> 1
     or position('waive | League office removed <b>' in a->'t3b_txn'->>1) <> 1 then
    bad := bad || 'T3b: the transactions rows'::text;
  end if;
  if a->'t3b_audit' is distinct from '["office_remove_player true", "roster_spot_reinstated true"]'::jsonb then bad := bad || 'T3b: the audit rows'::text; end if;
  if (a->>'t3b_move_same')::boolean is not true then bad := bad || 'T3b: the one-game rule changed'::text; end if;
  if a->>'t3b_notice_guc' is distinct from '' then bad := bad || 'T3b: app.roster_notice was left set'::text; end if;
  if a->>'t3c' is distinct from 'refused' or a->>'t3c_hint' is distinct from 'undone' then bad := bad || 'T3c'::text; end if;
  -- T4 to T6
  if a->>'t4' is distinct from 'refused' or a->>'t4_hint' is distinct from 'moved' then bad := bad || 'T4'::text; end if;
  if a->>'t5' is distinct from 'refused' or a->>'t5_hint' is distinct from 'seat_holder' then bad := bad || 'T5'::text; end if;
  if a->>'t6' is distinct from 'refused' or a->>'t6_hint' is distinct from 'not_rostered' then bad := bad || 'T6'::text; end if;
  -- T7: the draw
  if (a->'t7'->>'ok')::boolean is not true or (a->'t7'->>'short')::int is distinct from 1 or (a->'t7'->>'draw')::boolean is not true
     or (a->>'t7_in_pool')::boolean is not true or (a->>'t7_owed')::int is distinct from 1 then
    bad := bad || 'T7: the removal or the owed draw'::text;
  end if;
  if (a->>'t7_drawn')::int is distinct from 0 or (a->>'t7_back')::boolean is not false
     or (a->'t7_open'->>'used')::boolean is not false or (a->'t7_open'->>'alerted')::boolean is not true then
    bad := bad || 'T7: the draw took the removed player or dropped the owed draw'::text;
  end if;
  if (a->'t7_undo'->>'ok')::boolean is not true or a->'t7_undo'->>'stint' is distinct from 'reopened' or (a->>'t7_redraw')::int is distinct from 0
     or a->>'t7_lapsed' is distinct from 'The club is back at the minimum.'
     or (a->>'t7_bos_f')::bigint is distinct from 6 then
    bad := bad || 'T7: the undo or the lapse'::text;
  end if;
  -- T8 to T13
  if a->>'t8_assign' is distinct from 'assigned' or a->>'t8' is distinct from 'refused' or a->>'t8_hint' is distinct from 'no_spot' then bad := bad || 'T8'::text; end if;
  if (a->'t9'->>'ok')::boolean is not true or a->'t9'->>'stint' is distinct from 'new' or (a->>'t9_stints')::int is distinct from 1
     or (a->'t9_open'->>'spot')::boolean is not true then
    bad := bad || 'T9'::text;
  end if;
  if (a->'t9_open'->>'after_removal')::boolean is not true or (a->'t9_open'->>'after_game')::boolean is not true then
    bad := bad || 'T9: the new stint does not start at the undo'::text;
  end if;
  if a->>'t10' is distinct from 'refused' or a->>'t10_hint' is distinct from 'not_office' then bad := bad || 'T10'::text; end if;
  if (a->>'t11_assign')::boolean is not true or a->>'t11a' is distinct from 'refused' or a->>'t11a_hint' is distinct from 'rostered'
     or a->>'t11b' is distinct from 'refused' or a->>'t11b_hint' is distinct from 'stale' then
    bad := bad || 'T11'::text;
  end if;
  if a->>'t12' is distinct from 'refused' or a->>'t12_hint' is distinct from 'over_cap' then bad := bad || 'T12'::text; end if;
  if a->>'t13' is distinct from 'refused' or a->>'t13_hint' is distinct from 'season' then bad := bad || 'T13'::text; end if;
  -- T14 to T18 (the review of 2026-12-17)
  if (a->>'t14_short')::int is distinct from 2 or (a->>'t14_in_pool')::int is distinct from 2 or (a->>'t14_owed')::int is distinct from 2
     or (a->>'t14_drawn')::int is distinct from 0 or (a->>'t14_back')::int is distinct from 0 or (a->>'t14_open')::int is distinct from 2 then
    bad := bad || 'T14: a draw handed the club back a player the office removed from it'::text;
  end if;
  if a->>'t15' is distinct from 'refused' or a->>'t15_hint' is distinct from 'not_in_pool' or (a->'t15_state'->>'banned')::boolean is not true then
    bad := bad || 'T15: a banned player''s removal was undone'::text;
  end if;
  if a->>'t16' is distinct from 'refused' or a->>'t16_hint' is distinct from 'not_in_pool' or (a->'t16_state'->>'signup')::boolean is not false then
    bad := bad || 'T16: a removal was undone with no sign-up'::text;
  end if;
  if a->>'t17' is distinct from 'refused' or a->>'t17_hint' is distinct from 'not_in_guild' or (a->'t17_state'->>'in_guild')::boolean is not false
     or (a->'t17_state'->>'present')::boolean is not false or (a->'t17_state'->>'signup')::boolean is not true then
    bad := bad || 'T17: a removal was undone for a member out of the league Discord'::text;
  end if;
  if (a->>'t18_open')::int is distinct from 1 or (a->>'t18_short')::int is distinct from 1 or a->>'t18_d' is distinct from 'refused'
     or a->>'t18_d_hint' is distinct from 'minimums' or a->>'t18_f' is distinct from 'undone' then
    bad := bad || 'T18: the minimums'::text;
  end if;
  if cardinality(bad) > 0 then raise exception 'REHEARSAL FAILED (rolled back): %; B %; A %', array_to_string(bad, '; '), b, a; end if;
  raise exception 'REHEARSAL OK (rolled back): B %; A %', b, a;
end $end$;
