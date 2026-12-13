-- Rehearsal for sql/2026-12-13-draft-board-restore-v554.sql. The main session runs each part on production as ONE
-- execute_sql call: "begin;", the record's text from "-- 1. the trigger" on (carried below byte for byte between the
-- markers; tools/draft-board-drafted-v554.test.cjs pins it), the two helpers, then that part's probe. Each ends in an
-- uncaught error, so everything rolls back; pg_net is transactional, so the picks' and reversals' triggers send nothing.
-- Agents never run it. Results are counts, places and the probe's own labels for members it picked (F0, F1, D0, AD, G0,
-- G1), never a name. The results are recorded in the record's REHEARSAL block.
begin;
-- >>> record
-- 1. the trigger: no gap when a pick takes a player off; a reversal puts them back at the place they held
create or replace function public._draft_pick_clears_boards()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.50 (commissioner, 2026-12-13: "automatically remove players from a team's draft board after the player has been
   selected in the draft either by another team or the team that had the player on their draft board"). Fail loud: no
   exception handler, so a fault here refuses the pick rather than leave a drafted player on a board.
   v5.52 (review, 2026-12-13): a board's ranks stay 1..n with no gap, so the rank archived is the place the player held when
   selected, and a reversal puts them back there on every board they left, a full one included */
declare v_season uuid; r record; v_n int; v_at int;
begin
  /* the pick no longer names the player it named: draft_reverse_pick un-uses it, or the office swaps the player. Each board
     row it took away goes back at the place it held (the rows from there down move one place), or at the end when the
     board is now shorter, unless the club has the player again already. Never on player_id going null with used still
     true: that is a hard-deleted profile, whose archive rows the same delete cascades away */
  if tg_op = 'UPDATE' and old.used and old.player_id is not null
     and (not new.used or (new.player_id is not null and new.player_id <> old.player_id)) then
    for r in select x.id, x.season_id, x.team_id, x.profile_id, x.rank from public.draft_board_removals x
              where x.pick_id = old.id and x.profile_id = old.player_id and x.restored_at is null
              order by x.removed_at, x.team_id
    loop
      if not exists (select 1 from public.draft_boards b where b.season_id = r.season_id and b.team_id = r.team_id and b.profile_id = r.profile_id) then
        select count(*) into v_n from public.draft_boards b where b.season_id = r.season_id and b.team_id = r.team_id;
        v_at := least(greatest(r.rank, 1), v_n + 1);
        update public.draft_boards b set rank = b.rank + 1 where b.season_id = r.season_id and b.team_id = r.team_id and b.rank >= v_at;
        insert into public.draft_boards (season_id, team_id, profile_id, rank) values (r.season_id, r.team_id, r.profile_id, v_at);
      end if;
      update public.draft_board_removals x set restored_at = now() where x.id = r.id;
    end loop;
  end if;
  /* a pick that names its player: the player leaves every club's board for the season, the picking club's too, and the
     rows under them move up one place */
  if new.used and new.player_id is not null
     and (tg_op = 'INSERT' or not old.used or old.player_id is distinct from new.player_id) then
    select s.id into v_season from public.seasons s where s.number = new.season_number;
    if v_season is null then
      raise exception 'v5.52: pick % names a player in season %, which has no seasons row', new.id, new.season_number;
    end if;
    with gone as (
      delete from public.draft_boards b where b.season_id = v_season and b.profile_id = new.player_id
      returning b.season_id, b.team_id, b.profile_id, b.rank),
    kept as (
      insert into public.draft_board_removals (pick_id, season_id, team_id, profile_id, rank)
      select new.id, g.season_id, g.team_id, g.profile_id, g.rank from gone g
      returning 1)
    update public.draft_boards b set rank = b.rank - 1 from gone g
     where b.season_id = g.season_id and b.team_id = g.team_id and b.rank > g.rank;
  end if;
  return null;
end $function$;
revoke all on function public._draft_pick_clears_boards() from public, anon, authenticated;

-- 2. the one door to a board: never a drafted player, never a player its sender did not know was there
drop function public.save_draft_board(uuid, uuid[]);
create function public.save_draft_board(p_team uuid, p_players uuid[], p_known uuid[] default null)
 returns uuid[]
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.50: a board never holds a player already drafted this season (commissioner, 2026-12-13). Ids a room still shows from
   before a pick, or an Owner-approved save replayed later (_mgmt_execute), are left out here; a repeated id keeps its
   first place.
   v5.52 (review, 2026-12-13): p_known is the board as the sender last read it. A player on the board now who is in neither
   list (put back by a reversed pick, or added by another seat since) stays, at the place they hold now; a player the sender
   saw and left out is taken off. Without p_known (the classic site, a request queued before v5.52) the list replaces the
   board. The answer is the board as saved, in rank order */
declare v_season uuid; v_snum int; v_list uuid[]; r record; v_at int;
begin
  if not (public.is_gm_of(p_team) or public.is_commissioner()) then   -- v3.76: the league office too
    raise exception 'Only this club''s management can edit its draft board.';
  end if;
  perform public.mgmt_gate(p_team, 'draft');
  if cardinality(p_players) > 60 then raise exception 'The board caps at 60 players.'; end if;
  if array_position(p_players, null) is not null or array_position(p_known, null) is not null then
    raise exception 'The board was sent an empty player. Open the draft room again and retry.';
  end if;
  if cardinality(p_known) > 200 then raise exception 'The board was sent too long a list. Open the draft room again and retry.'; end if;
  select s.id, s.number into v_season, v_snum from public.seasons s where s.id = public.current_season_id();
  if v_season is null then raise exception 'No season.'; end if;
  /* a save waits for a pick in flight (draft_make_pick holds this row FOR UPDATE), so it never puts back the player that
     pick takes */
  perform 1 from public.draft_state ds where ds.season_number = v_snum for key share;
  select coalesce(array_agg(x.pid order by x.ord), '{}') into v_list
    from (select u.pid, min(u.ord) as ord from unnest(coalesce(p_players, '{}'::uuid[])) with ordinality as u(pid, ord) group by u.pid) x
   where not exists (select 1 from public.draft_picks dp where dp.season_number = v_snum and dp.used and dp.player_id = x.pid);
  if p_known is not null then
    for r in select b.profile_id, b.rank from public.draft_boards b
              where b.season_id = v_season and b.team_id = p_team
                and b.profile_id <> all(p_known) and b.profile_id <> all(v_list)
              order by b.rank
    loop
      v_at := least(greatest(r.rank, 1), cardinality(v_list) + 1);
      v_list := v_list[1:(v_at - 1)] || r.profile_id || v_list[v_at:];
    end loop;
  end if;
  if cardinality(v_list) > 60 then
    raise exception 'The board caps at 60 players, and % since you opened it (a reversed pick, or another seat of your club). Remove one first.',
      case when cardinality(v_list) - 60 = 1 then 'a player was added to it' else (cardinality(v_list) - 60) || ' players were added to it' end;
  end if;
  delete from public.draft_boards b where b.season_id = v_season and b.team_id = p_team;
  insert into public.draft_boards (season_id, team_id, profile_id, rank)
  select v_season, p_team, u.pid, u.ord from unnest(v_list) with ordinality as u(pid, ord);
  return v_list;
end $function$;
revoke all on function public.save_draft_board(uuid, uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.save_draft_board(uuid, uuid[], uuid[]) to authenticated;

-- 3. an Owner's approval replays a queued save with the board its sender had read
do $patch$
declare d text; a1 text := $a$when 'save_draft_board'   then perform public.save_draft_board(v.team_id, public._mgmt_uuid_array(a->'p_players'));$a$;
begin
  d := pg_get_functiondef('public._mgmt_execute(public.team_mgmt_moves)'::regprocedure);
  if (length(d) - length(replace(d, a1, ''))) / length(a1) <> 1 then
    raise exception 'v5.52 patch: the save_draft_board line of _mgmt_execute does not match exactly once';
  end if;
  execute replace(d, a1, $b$when 'save_draft_board'   then perform public.save_draft_board(v.team_id, public._mgmt_uuid_array(a->'p_players'),
                                                       case when jsonb_typeof(a->'p_known') = 'array' then public._mgmt_uuid_array(a->'p_known') end);   -- v5.52: the board its sender had read$b$);
end $patch$;

-- 4. the archive's ranks become places, then every board is numbered 1..n in its order. Each open archive row: one, plus
--    the rows on its board today ranked above it, plus the rows archived from its board ranked above it whose pick came
--    later (they were still there when it was picked). One statement: every count reads the ranks as they stood
update public.draft_board_removals x
   set rank = 1 + (select count(*) from public.draft_boards b
                    where b.season_id = x.season_id and b.team_id = x.team_id and b.rank < x.rank)
                + (select count(*) from public.draft_board_removals y join public.draft_picks py on py.id = y.pick_id
                    where y.season_id = x.season_id and y.team_id = x.team_id and y.id <> x.id and y.restored_at is null
                      and y.rank < x.rank and py.overall_pick > px.overall_pick)
  from public.draft_picks px
 where px.id = x.pick_id and x.restored_at is null;
update public.draft_boards b set rank = z.at
  from (select c.id, row_number() over (partition by c.season_id, c.team_id order by c.rank, c.id) as at from public.draft_boards c) z
 where z.id = b.id and b.rank <> z.at;

-- self-checks
do $chk$
declare n int; d text;
begin
  select count(*) into n from (select 1 from public.draft_boards b group by b.season_id, b.team_id
                                having min(b.rank) <> 1 or max(b.rank) <> count(*) or count(distinct b.rank) <> count(*)) z;
  if n > 0 then raise exception 'v5.52 check: % boards are not numbered 1..n', n; end if;
  select count(*) into n from public.draft_board_removals x where x.restored_at is null and (x.rank < 1 or x.pick_id is null);
  if n > 0 then raise exception 'v5.52 check: % open archive rows have no place or no pick', n; end if;
  select count(*) into n from public.draft_boards b join public.seasons s on s.id = b.season_id
    join public.draft_picks dp on dp.season_number = s.number and dp.used and dp.player_id = b.profile_id;
  if n > 0 then raise exception 'v5.52 check: % board rows name a drafted player', n; end if;
  d := pg_get_functiondef('public._draft_pick_clears_boards()'::regprocedure);
  if position('SECURITY DEFINER' in d) = 0 or position('SET search_path TO ''''' in d) = 0 or position('exception when' in lower(d)) > 0
     or position('set rank = b.rank - 1 from gone g' in d) = 0 or position('< 60' in d) > 0 or position('least(greatest(r.rank, 1), v_n + 1)' in d) = 0 then
    raise exception 'v5.52 check: the trigger function is not the v5.52 one';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.draft_picks'::regclass and t.tgname = 'draft_pick_clears_boards'
                   and t.tgenabled = 'O' and t.tgfoid = 'public._draft_pick_clears_boards()'::regprocedure) then
    raise exception 'v5.52 check: the trigger draft_pick_clears_boards is missing or disabled';
  end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'save_draft_board'
               and pg_get_function_identity_arguments(p.oid) <> 'p_team uuid, p_players uuid[], p_known uuid[]') then
    raise exception 'v5.52 check: another save_draft_board is still defined';
  end if;
  d := pg_get_functiondef('public.save_draft_board(uuid,uuid[],uuid[])'::regprocedure);
  if position('SECURITY DEFINER' in d) = 0 or position('SET search_path TO ''''' in d) = 0 or position('RETURNS uuid[]' in d) = 0
     or position('dp.used and dp.player_id = x.pid' in d) = 0 or position('for key share' in d) = 0
     or position('b.profile_id <> all(p_known) and b.profile_id <> all(v_list)' in d) = 0 then
    raise exception 'v5.52 check: save_draft_board is not the v5.52 door';
  end if;
  if not has_function_privilege('authenticated', 'public.save_draft_board(uuid,uuid[],uuid[])', 'EXECUTE')
     or has_function_privilege('anon', 'public.save_draft_board(uuid,uuid[],uuid[])', 'EXECUTE')
     or exists (select 1 from pg_proc p, aclexplode(p.proacl) g where p.oid = 'public.save_draft_board(uuid,uuid[],uuid[])'::regprocedure
                  and g.grantee = 0 and g.privilege_type = 'EXECUTE')
     or has_function_privilege('authenticated', 'public._draft_pick_clears_boards()', 'EXECUTE') then
    raise exception 'v5.52 check: function grants are wrong';
  end if;
  d := pg_get_functiondef('public._mgmt_execute(public.team_mgmt_moves)'::regprocedure);
  if position('jsonb_typeof(a->''p_known'') = ''array''' in d) = 0
     or position($a$public.save_draft_board(v.team_id, public._mgmt_uuid_array(a->'p_players'));$a$ in d) > 0 then
    raise exception 'v5.52 check: _mgmt_execute does not replay p_known';
  end if;
end $chk$;
-- <<< record

-- the probe's helpers (pg_temp, gone with the transaction): a board, or a list, written with the probe's labels
create function pg_temp.reh_board(p_season uuid, p_team uuid, p_ids uuid[], p_names text[]) returns text language sql as $f$
  select coalesce(string_agg(coalesce(p_names[array_position(p_ids, b.profile_id)], '?') || b.rank, ' ' order by b.rank), '(empty)')
    from public.draft_boards b where b.season_id = p_season and b.team_id = p_team
$f$;
create function pg_temp.reh_list(p_list uuid[], p_ids uuid[], p_names text[]) returns text language sql as $f$
  select coalesce(string_agg(coalesce(p_names[array_position(p_ids, u.x)], '?'), ' ' order by u.o), '(empty)')
    from unnest(p_list) with ordinality as u(x, o)
$f$;

-- part A (run alone after the record and the helpers): the conversion's places, then three clubs' boards made for the
-- probe: two picks, a save, a reversal through the real door (C3), a save from a room that never saw it and two Owner
-- approvals replayed (C2), the other reversal by an office edit, and a full board a reversal takes to 61 (C4); ends in a
-- raise that carries the results
do $reh$
declare
  v_s uuid := public.current_season_id(); v_snum int; v_out jsonb := '{}'::jsonb; v_cm uuid;
  v_t uuid; v_u uuid; v_v uuid; v_ot uuid; v_ov uuid; v_sp uuid[]; v_ids uuid[]; v_full uuid[];
  v_nm text[] := array['F0', 'F1', 'D0', 'AD', 'G0', 'G1', 'Q'];
  k0 uuid; k1 uuid; k2 uuid; v_res uuid[]; v_mv public.team_mgmt_moves;
begin
  select s.number into v_snum from public.seasons s where s.id = v_s;
  select p.id into v_cm from public.profiles p where p.role = 'commissioner' and not coalesce(p.banned, false) and p.deleted_at is null order by p.id limit 1;
  -- 0. the conversion and the numbering, on two boards worked by hand (overall pick : place held)
  v_out := v_out || jsonb_build_object(
    '0_boards_not_dense', (select count(*) from (select 1 from public.draft_boards b group by b.season_id, b.team_id
                             having min(b.rank) <> 1 or max(b.rank) <> count(*) or count(distinct b.rank) <> count(*)) z),
    '0_s2_stl', (select string_agg(p.overall_pick || ':' || x.rank, ' ' order by p.overall_pick) from public.draft_board_removals x
                   join public.draft_picks p on p.id = x.pick_id join public.teams t on t.id = x.team_id join public.seasons se on se.id = x.season_id
                  where t.code = 'STL' and se.number = 2),
    '0_s2_stl_board', (select string_agg(b.rank::text, ' ' order by b.rank) from public.draft_boards b join public.teams t on t.id = b.team_id
                         join public.seasons se on se.id = b.season_id where t.code = 'STL' and se.number = 2),
    '0_s1_sea', (select string_agg(p.overall_pick || ':' || x.rank, ' ' order by p.overall_pick) from public.draft_board_removals x
                   join public.draft_picks p on p.id = x.pick_id join public.teams t on t.id = x.team_id join public.seasons se on se.id = x.season_id
                  where t.code = 'SEA' and se.number = 1),
    '0_s1_sea_board', (select string_agg(b.rank::text, ' ' order by b.rank) from public.draft_boards b join public.teams t on t.id = b.team_id
                         join public.seasons se on se.id = b.season_id where t.code = 'SEA' and se.number = 1));
  -- the probe's clubs, this season's by id: T and V hold an Owner and no board this season; U is a third with no board
  select t.id, t.owner_profile_id into v_t, v_ot from public.teams t join public.team_seasons ts on ts.team_id = t.id and ts.season_id = v_s
   where t.owner_profile_id is not null and not exists (select 1 from public.draft_boards b where b.season_id = v_s and b.team_id = t.id)
   order by t.id limit 1;
  select t.id, t.owner_profile_id into v_v, v_ov from public.teams t join public.team_seasons ts on ts.team_id = t.id and ts.season_id = v_s
   where t.owner_profile_id is not null and not exists (select 1 from public.draft_boards b where b.season_id = v_s and b.team_id = t.id)
   order by t.id offset 1 limit 1;
  select t.id into v_u from public.teams t join public.team_seasons ts on ts.team_id = t.id and ts.season_id = v_s
   where t.id not in (v_t, v_v) and not exists (select 1 from public.draft_boards b where b.season_id = v_s and b.team_id = t.id)
   order by t.id limit 1;
  -- spare members: on no board, never named by a pick this season
  select array_agg(z.id order by z.id) into v_sp from (select p.id from public.profiles p where p.deleted_at is null
      and not exists (select 1 from public.draft_picks dp where dp.season_number = v_snum and dp.player_id = p.id)
      and not exists (select 1 from public.draft_boards b where b.profile_id = p.id) order by p.id limit 68) z;
  v_ids := v_sp[1:7]; v_full := v_sp[8:67];
  v_out := v_out || jsonb_build_object('spares', cardinality(v_sp),
    'clubs_found', v_t is not null and v_u is not null and v_v is not null and v_ot is not null and v_ov is not null);
  insert into public.draft_boards (season_id, team_id, profile_id, rank)
  values (v_s, v_t, v_ids[1], 1), (v_s, v_t, v_ids[2], 2), (v_s, v_t, v_ids[3], 3), (v_s, v_u, v_ids[5], 1), (v_s, v_u, v_ids[1], 2), (v_s, v_u, v_ids[6], 3);
  -- 1. F0 picked (U's pick): off both boards, the rows under them up one place, archived at the place held
  insert into public.draft_picks (season_number, round, original_team_id, current_team_id, player_id, used, overall_pick, skipped)
  values (v_snum, 99, v_u, v_u, v_ids[1], true, 991, false) returning id into k0;
  v_out := v_out || jsonb_build_object('1_t', pg_temp.reh_board(v_s, v_t, v_ids, v_nm), '1_u', pg_temp.reh_board(v_s, v_u, v_ids, v_nm),
    '1_archived', (select string_agg(case when x.team_id = v_t then 'T' else 'U' end || x.rank, ' ' order by x.team_id = v_u, x.rank)
                     from public.draft_board_removals x where x.pick_id = k0));
  -- 2. F1 picked (T's own pick)
  insert into public.draft_picks (season_number, round, original_team_id, current_team_id, player_id, used, overall_pick, skipped)
  values (v_snum, 99, v_t, v_t, v_ids[2], true, 992, false) returning id into k1;
  v_out := v_out || jsonb_build_object('2_t', pg_temp.reh_board(v_s, v_t, v_ids, v_nm),
    '2_archived', (select string_agg('T' || x.rank, ' ') from public.draft_board_removals x where x.pick_id = k1));
  -- 3. T's Owner stars AD: the room sends [D0, AD] and the board it read, [D0]
  perform set_config('request.jwt.claims', json_build_object('sub', v_ot, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_res := public.save_draft_board(v_t, array[v_ids[3], v_ids[4]], array[v_ids[3]]);
  execute 'reset role';
  v_out := v_out || jsonb_build_object('3_answer', pg_temp.reh_list(v_res, v_ids, v_nm), '3_t', pg_temp.reh_board(v_s, v_t, v_ids, v_nm));
  -- 4. the commissioner reverses F1's pick (the real door): F1 back at the place held, above D0 (C3)
  perform set_config('request.jwt.claims', json_build_object('sub', v_cm, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.draft_reverse_pick(k1);
  execute 'reset role';
  v_out := v_out || jsonb_build_object('4_t', pg_temp.reh_board(v_s, v_t, v_ids, v_nm),
    '4_open_rows', (select count(*) from public.draft_board_removals x where x.pick_id = k1 and x.restored_at is null));
  -- 5. a save from a room that never saw the reversal: [AD, D0], having read [D0, AD]. F1 stays, at the place held now (C2)
  perform set_config('request.jwt.claims', json_build_object('sub', v_ot, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_res := public.save_draft_board(v_t, array[v_ids[4], v_ids[3]], array[v_ids[3], v_ids[4]]);
  execute 'reset role';
  v_out := v_out || jsonb_build_object('5_answer', pg_temp.reh_list(v_res, v_ids, v_nm), '5_t', pg_temp.reh_board(v_s, v_t, v_ids, v_nm));
  -- 6. the Owner approves a request queued before the reversal: [D0], read as [D0, AD]. F1 stays, AD goes (C2)
  v_mv.team_id := v_t; v_mv.action := 'save_draft_board';
  v_mv.args := jsonb_build_object('p_players', jsonb_build_array(v_ids[3]), 'p_known', jsonb_build_array(v_ids[3], v_ids[4]));
  perform public._mgmt_execute(v_mv);
  v_out := v_out || jsonb_build_object('6_t', pg_temp.reh_board(v_s, v_t, v_ids, v_nm));
  -- 6b. a request queued with no p_known (the classic site, or before v5.52): the list replaces the board, as before
  v_mv.args := jsonb_build_object('p_players', jsonb_build_array(v_ids[3], v_ids[4]));
  perform public._mgmt_execute(v_mv);
  v_out := v_out || jsonb_build_object('6b_t', pg_temp.reh_board(v_s, v_t, v_ids, v_nm));
  -- 7. F0's pick undone by an office edit of the table (the trigger runs whoever writes): back on both boards at the place held
  update public.draft_picks set used = false, player_id = null where id = k0;
  v_out := v_out || jsonb_build_object('7_t', pg_temp.reh_board(v_s, v_t, v_ids, v_nm), '7_u', pg_temp.reh_board(v_s, v_u, v_ids, v_nm),
    '7_open_rows', (select count(*) from public.draft_board_removals x where x.pick_id = k0 and x.restored_at is null));
  -- 8. a full board: 60 rows, the 30th picked (59 left, 1..59), the Owner adds Q (60), the pick reversed: 61 (C4)
  insert into public.draft_boards (season_id, team_id, profile_id, rank) select v_s, v_v, u.x, u.o from unnest(v_full) with ordinality as u(x, o);
  insert into public.draft_picks (season_number, round, original_team_id, current_team_id, player_id, used, overall_pick, skipped)
  values (v_snum, 99, v_v, v_v, v_full[30], true, 993, false) returning id into k2;
  v_out := v_out || jsonb_build_object('8_after_pick', (select count(*) || ' rows, last ' || max(b.rank) from public.draft_boards b where b.season_id = v_s and b.team_id = v_v),
    '8_archived_place', (select x.rank from public.draft_board_removals x where x.pick_id = k2));
  perform set_config('request.jwt.claims', json_build_object('sub', v_ov, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_res := public.save_draft_board(v_v, array_remove(v_full, v_full[30]) || v_sp[68], array_remove(v_full, v_full[30]));
  execute 'reset role';
  v_out := v_out || jsonb_build_object('8_saved', cardinality(v_res));
  update public.draft_picks set used = false, player_id = null where id = k2;
  v_out := v_out || jsonb_build_object('8_after_reversal', (select count(*) || ' rows, last ' || max(b.rank) from public.draft_boards b where b.season_id = v_s and b.team_id = v_v),
    '8_place', (select b.rank from public.draft_boards b where b.season_id = v_s and b.team_id = v_v and b.profile_id = v_full[30]),
    '8_open_rows', (select count(*) from public.draft_board_removals x where x.pick_id = k2 and x.restored_at is null));
  -- 9. every board numbered 1..n after all of it
  v_out := v_out || jsonb_build_object('9_boards_not_dense', (select count(*) from (select 1 from public.draft_boards b group by b.season_id, b.team_id
                             having min(b.rank) <> 1 or max(b.rank) <> count(*) or count(distinct b.rank) <> count(*)) z));
  raise exception 'v5.52 REHEARSAL A (rolled back): %', v_out;
end $reh$;

-- part B (run alone after the record and the helpers, in place of A): the full board of A's step 8 at 61, then a save from
-- a room that read the 60 before the reversal; the merge keeps the returned player, 61, so the save is refused, uncaught
do $reh$
declare v_s uuid := public.current_season_id(); v_snum int; v_v uuid; v_ov uuid; v_sp uuid[]; v_full uuid[]; k2 uuid; v_res uuid[];
begin
  select s.number into v_snum from public.seasons s where s.id = v_s;
  select t.id, t.owner_profile_id into v_v, v_ov from public.teams t join public.team_seasons ts on ts.team_id = t.id and ts.season_id = v_s
   where t.owner_profile_id is not null and not exists (select 1 from public.draft_boards b where b.season_id = v_s and b.team_id = t.id)
   order by t.id offset 1 limit 1;
  select array_agg(z.id order by z.id) into v_sp from (select p.id from public.profiles p where p.deleted_at is null
      and not exists (select 1 from public.draft_picks dp where dp.season_number = v_snum and dp.player_id = p.id)
      and not exists (select 1 from public.draft_boards b where b.profile_id = p.id) order by p.id limit 68) z;
  v_full := v_sp[8:67];
  insert into public.draft_boards (season_id, team_id, profile_id, rank) select v_s, v_v, u.x, u.o from unnest(v_full) with ordinality as u(x, o);
  insert into public.draft_picks (season_number, round, original_team_id, current_team_id, player_id, used, overall_pick, skipped)
  values (v_snum, 99, v_v, v_v, v_full[30], true, 993, false) returning id into k2;
  perform set_config('request.jwt.claims', json_build_object('sub', v_ov, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_res := public.save_draft_board(v_v, array_remove(v_full, v_full[30]) || v_sp[68], array_remove(v_full, v_full[30]));
  execute 'reset role';
  update public.draft_picks set used = false, player_id = null where id = k2;
  execute 'set local role authenticated';
  v_res := public.save_draft_board(v_v, array_remove(v_full, v_full[30]) || v_sp[68], array_remove(v_full, v_full[30]) || v_sp[68]);
  raise exception 'v5.52 REHEARSAL B: the save went through with % players; it should have been refused', cardinality(v_res);
end $reh$;

-- part C (run alone after the record and the helpers, in place of A): a visitor who is not signed in calls the door; refused
set local role anon;
select public.save_draft_board((select t.id from public.teams t order by t.id limit 1), array[]::uuid[], array[]::uuid[]);
