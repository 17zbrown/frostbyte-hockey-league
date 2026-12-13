-- Rehearsal for sql/2026-12-13-draft-board-drafted-v554.sql (written as v5.50; see its numbering note). The main session runs each part on production as ONE
-- execute_sql call: "begin;", the record's text from "-- 1. the archive" on (carried below byte for byte between the
-- markers; tools/draft-board-drafted-v554.test.cjs pins it), then that part's probe. Each ends in an uncaught error, so
-- everything rolls back; pg_net is transactional, so the reversal's and the re-pick's triggers send nothing. Agents never
-- run it. Results are counts and booleans only. The results are recorded in the record's REHEARSAL block.
begin;
-- >>> record
-- 1. the archive: one row for each board row a pick took away (no API access: only the trigger and the member door use it)
create table public.draft_board_removals (
  id uuid primary key default gen_random_uuid(),
  pick_id uuid references public.draft_picks(id) on delete set null,
  season_id uuid not null references public.seasons(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  rank integer not null,
  removed_at timestamptz not null default now(),
  restored_at timestamptz
);
create index draft_board_removals_pick_idx on public.draft_board_removals (pick_id) where restored_at is null;
alter table public.draft_board_removals enable row level security;
revoke all on table public.draft_board_removals from public, anon, authenticated;

-- 2. the pick takes its player off every board; a reversal puts them back
create or replace function public._draft_pick_clears_boards()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.50 (commissioner, 2026-12-13: "automatically remove players from a team's draft board after the player has been
   selected in the draft either by another team or the team that had the player on their draft board"). Fail loud: no
   exception handler, so a fault here refuses the pick rather than leave a drafted player on a board */
declare v_season uuid; r record;
begin
  /* the pick no longer names the player it named: draft_reverse_pick un-uses it, or the office swaps the player. Each board
     row it took away goes back in the place it held (the rows from there down move one place), unless the club has the
     player again already or its board is full (60). Never on player_id going null with used still true: that is a
     hard-deleted profile, whose archive rows the same delete cascades away */
  if tg_op = 'UPDATE' and old.used and old.player_id is not null
     and (not new.used or (new.player_id is not null and new.player_id <> old.player_id)) then
    for r in select x.id, x.season_id, x.team_id, x.profile_id, x.rank from public.draft_board_removals x
              where x.pick_id = old.id and x.profile_id = old.player_id and x.restored_at is null
              order by x.removed_at, x.team_id
    loop
      if not exists (select 1 from public.draft_boards b where b.season_id = r.season_id and b.team_id = r.team_id and b.profile_id = r.profile_id)
         and (select count(*) from public.draft_boards b where b.season_id = r.season_id and b.team_id = r.team_id) < 60 then
        update public.draft_boards b set rank = b.rank + 1 where b.season_id = r.season_id and b.team_id = r.team_id and b.rank >= r.rank;
        insert into public.draft_boards (season_id, team_id, profile_id, rank) values (r.season_id, r.team_id, r.profile_id, r.rank);
      end if;
      update public.draft_board_removals x set restored_at = now() where x.id = r.id;
    end loop;
  end if;
  /* a pick that names its player: the player leaves every club's board for the season, the picking club's too */
  if new.used and new.player_id is not null
     and (tg_op = 'INSERT' or not old.used or old.player_id is distinct from new.player_id) then
    select s.id into v_season from public.seasons s where s.number = new.season_number;
    if v_season is null then
      raise exception 'v5.50: pick % names a player in season %, which has no seasons row', new.id, new.season_number;
    end if;
    with gone as (
      delete from public.draft_boards b where b.season_id = v_season and b.profile_id = new.player_id
      returning b.season_id, b.team_id, b.profile_id, b.rank)
    insert into public.draft_board_removals (pick_id, season_id, team_id, profile_id, rank)
    select new.id, g.season_id, g.team_id, g.profile_id, g.rank from gone g;
  end if;
  return null;
end $function$;
revoke all on function public._draft_pick_clears_boards() from public, anon, authenticated;
create trigger draft_pick_clears_boards after insert or update of player_id, used on public.draft_picks
  for each row execute function public._draft_pick_clears_boards();

-- 3. the one door to a board: never a drafted player
create or replace function public.save_draft_board(p_team uuid, p_players uuid[])
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.50: a board never holds a player already drafted this season (commissioner, 2026-12-13). Ids a room still shows from
   before a pick, or an Owner-approved save replayed later (_mgmt_execute), are left out here; the rest are ranked 1..n in
   the order sent, a repeated id keeping its first place. The answer is how many players the board holds now */
declare v_season uuid; v_snum int; n int;
begin
  if not (public.is_gm_of(p_team) or public.is_commissioner()) then   -- v3.76: the league office too
    raise exception 'Only this club''s management can edit its draft board.';
  end if;
  perform public.mgmt_gate(p_team, 'draft');
  if array_length(p_players, 1) > 60 then raise exception 'The board caps at 60 players.'; end if;
  if array_position(p_players, null) is not null then
    raise exception 'The board was sent an empty player. Open the draft room again and retry.';
  end if;
  select s.id, s.number into v_season, v_snum from public.seasons s where s.id = public.current_season_id();
  if v_season is null then raise exception 'No season.'; end if;
  /* a save waits for a pick in flight (draft_make_pick holds this row FOR UPDATE), so it never puts back the player that
     pick takes */
  perform 1 from public.draft_state ds where ds.season_number = v_snum for key share;
  delete from public.draft_boards b where b.season_id = v_season and b.team_id = p_team;
  insert into public.draft_boards (season_id, team_id, profile_id, rank)
  select v_season, p_team, x.pid, row_number() over (order by x.ord)
    from (select u.pid, min(u.ord) as ord from unnest(p_players) with ordinality as u(pid, ord) group by u.pid) x
   where not exists (select 1 from public.draft_picks dp where dp.season_number = v_snum and dp.used and dp.player_id = x.pid);
  get diagnostics n = row_count;
  return n;
end $function$;
revoke all on function public.save_draft_board(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.save_draft_board(uuid, uuid[]) to authenticated;

-- 4. the table: read by the club's management and the league office, written only through save_draft_board
drop policy "club manages own board" on public.draft_boards;
create policy "club reads own board" on public.draft_boards for select using (public.is_gm_of(team_id));
revoke insert, update, delete, truncate on table public.draft_boards from anon, authenticated;

-- 5. the member-delete door sorts draft_board_removals.profile_id: erased with the member's board rows, put back with them
do $patch$
declare v_def text; n int;
  a1 text := $a$'discord_dms.profile_id', 'draft_boards.profile_id',$a$;
  b1 text := $b$'discord_dms.profile_id', 'draft_board_removals.profile_id', 'draft_boards.profile_id',$b$;
  a2 text := $a$'draft_boards.profile_id', 'market_boards.profile_id', 'season_survey_responses.profile_id',$a$;
  b2 text := $b$'draft_boards.profile_id', 'draft_board_removals.profile_id', 'market_boards.profile_id', 'season_survey_responses.profile_id',$b$;
  a3 text := $a$'notifications', 'draft_boards', 'market_boards',$a$;
  b3 text := $b$'notifications', 'draft_boards', 'draft_board_removals', 'market_boards',$b$;
begin
  v_def := pg_get_functiondef('public.office_delete_member(uuid,text,text)'::regprocedure);
  n := (length(v_def) - length(replace(v_def, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'v5.50: office_delete_member v_erase anchor found % times', n; end if;
  n := (length(v_def) - length(replace(v_def, a2, ''))) / length(a2);
  if n <> 1 then raise exception 'v5.50: office_delete_member v_plain anchor found % times', n; end if;
  execute replace(replace(v_def, a1, b1), a2, b2);
  v_def := pg_get_functiondef('public.office_restore_member(uuid,text)'::regprocedure);
  n := (length(v_def) - length(replace(v_def, a3, ''))) / length(a3);
  if n <> 1 then raise exception 'v5.50: office_restore_member v_quiet anchor found % times', n; end if;
  execute replace(v_def, a3, b3);
end $patch$;

-- 6. the rows already standing on a board after their player was drafted, archived and removed (every season)
with gone as (
  delete from public.draft_boards b
   using public.seasons s, public.draft_picks dp
   where s.id = b.season_id and dp.season_number = s.number and dp.used and dp.player_id = b.profile_id
  returning dp.id as pick_id, b.season_id, b.team_id, b.profile_id, b.rank)
insert into public.draft_board_removals (pick_id, season_id, team_id, profile_id, rank)
select g.pick_id, g.season_id, g.team_id, g.profile_id, g.rank from gone g;

-- self-checks
do $chk$
declare n int; d text; k text := '''draft_board_removals.profile_id''';
begin
  select count(*) into n from public.draft_boards b join public.seasons s on s.id = b.season_id
    join public.draft_picks dp on dp.season_number = s.number and dp.used and dp.player_id = b.profile_id;
  if n > 0 then raise exception 'v5.50 check: % board rows still name a drafted player', n; end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.draft_picks'::regclass and t.tgname = 'draft_pick_clears_boards'
                   and not t.tgisinternal and t.tgfoid = 'public._draft_pick_clears_boards()'::regprocedure) then
    raise exception 'v5.50 check: the trigger draft_pick_clears_boards is missing';
  end if;
  d := pg_get_functiondef('public._draft_pick_clears_boards()'::regprocedure);
  if position('SECURITY DEFINER' in d) = 0 or position('SET search_path TO ''''' in d) = 0 or position('exception when' in lower(d)) > 0 then
    raise exception 'v5.50 check: the trigger function is not a DEFINER with an empty search_path and no handler';
  end if;
  d := pg_get_functiondef('public.save_draft_board(uuid,uuid[])'::regprocedure);
  if position('SECURITY DEFINER' in d) = 0 or position('SET search_path TO ''''' in d) = 0
     or position('dp.used and dp.player_id = x.pid' in d) = 0 or position('for key share' in d) = 0 then
    raise exception 'v5.50 check: save_draft_board is not the v5.50 door';
  end if;
  if not has_function_privilege('authenticated', 'public.save_draft_board(uuid,uuid[])', 'EXECUTE')
     or has_function_privilege('anon', 'public.save_draft_board(uuid,uuid[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._draft_pick_clears_boards()', 'EXECUTE')
     or has_function_privilege('anon', 'public._draft_pick_clears_boards()', 'EXECUTE') then
    raise exception 'v5.50 check: function grants are wrong';
  end if;
  if has_table_privilege('authenticated', 'public.draft_boards', 'INSERT') or has_table_privilege('authenticated', 'public.draft_boards', 'UPDATE')
     or has_table_privilege('authenticated', 'public.draft_boards', 'DELETE') or has_table_privilege('anon', 'public.draft_boards', 'INSERT')
     or has_table_privilege('anon', 'public.draft_boards', 'UPDATE') or has_table_privilege('anon', 'public.draft_boards', 'DELETE')
     or not has_table_privilege('authenticated', 'public.draft_boards', 'SELECT') then
    raise exception 'v5.50 check: draft_boards grants are wrong';
  end if;
  if exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'draft_boards' and p.cmd <> 'SELECT') then
    raise exception 'v5.50 check: draft_boards still has a write policy';
  end if;
  if has_table_privilege('authenticated', 'public.draft_board_removals', 'SELECT') or has_table_privilege('anon', 'public.draft_board_removals', 'SELECT')
     or not (select c.relrowsecurity from pg_class c where c.oid = 'public.draft_board_removals'::regclass) then
    raise exception 'v5.50 check: draft_board_removals is open to the API roles';
  end if;
  d := pg_get_functiondef('public.office_delete_member(uuid,text,text)'::regprocedure);
  if (length(d) - length(replace(d, k, ''))) / length(k) <> 2 then
    raise exception 'v5.50 check: office_delete_member does not list draft_board_removals.profile_id in v_erase and v_plain';
  end if;
  d := pg_get_functiondef('public.office_restore_member(uuid,text)'::regprocedure);
  if position('''draft_boards'', ''draft_board_removals'', ''market_boards''' in d) = 0 then
    raise exception 'v5.50 check: office_restore_member does not put draft_board_removals back';
  end if;
end $chk$;
-- <<< record

-- part A (run alone after the record): the cleanup, a reversal, the re-pick, the foreign key's SET NULL, an inserted
-- pick, the Owner's save, an empty save and the office read; ends in a raise that carries the results
do $reh$
declare
  v_s2 uuid := (select id from public.seasons where number = 2);
  v_out jsonb := '{}'::jsonb; k record; n int; v_ok boolean; v_cm uuid; v_team uuid; v_own uuid; v_ta uuid; v_tb uuid;
  v_x uuid; v_y uuid; v_y2 uuid; v_z uuid; v_b jsonb;
begin
  v_out := v_out || jsonb_build_object('archived_by_season', (select jsonb_object_agg(se.number::text, z.c) from (select x.season_id, count(*) c from public.draft_board_removals x group by 1) z join public.seasons se on se.id = z.season_id),
    'boards_left_by_season', (select jsonb_object_agg(se.number::text, z.c) from (select b.season_id, count(*) c from public.draft_boards b group by 1) z join public.seasons se on se.id = z.season_id));
  select p.id into v_cm from public.profiles p where p.role = 'commissioner' and not coalesce(p.banned, false) and p.deleted_at is null order by p.id limit 1;
  -- a Season 2 pick whose player stood on the most boards
  select x.pick_id, x.profile_id, count(*) as c into k from public.draft_board_removals x where x.season_id = v_s2
   group by x.pick_id, x.profile_id order by count(*) desc, x.pick_id limit 1;
  v_out := v_out || jsonb_build_object('probe_pick_boards', k.c);
  -- 1. the commissioner reverses it (the real door): back on each board at the rank it held
  perform set_config('request.jwt.claims', json_build_object('sub', v_cm, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.draft_reverse_pick(k.pick_id);
  execute 'reset role';
  select bool_and(exists (select 1 from public.draft_boards b where b.season_id = x.season_id and b.team_id = x.team_id and b.profile_id = x.profile_id and b.rank = x.rank))
    into v_ok from public.draft_board_removals x where x.pick_id = k.pick_id;
  v_out := v_out || jsonb_build_object('1_reversed_back_at_rank', v_ok,
    '1_restored_stamped', (select count(*) from public.draft_board_removals x where x.pick_id = k.pick_id and x.restored_at is not null),
    '1_dup_ranks', (select count(*) from (select b.team_id, b.rank from public.draft_boards b where b.season_id = v_s2 group by 1, 2 having count(*) > 1) d));
  -- 2. the office makes the pick again (use_draft_pick, the real door): off every board, archived again
  -- use_draft_pick is granted to no API role: the owner role calls it, with the commissioner's claims still set
  perform public.use_draft_pick(k.pick_id, k.profile_id);
  v_out := v_out || jsonb_build_object('2_left_on_boards', (select count(*) from public.draft_boards b where b.season_id = v_s2 and b.profile_id = k.profile_id),
    '2_archive_rows', (select count(*) from public.draft_board_removals x where x.pick_id = k.pick_id),
    '2_open_archive_rows', (select count(*) from public.draft_board_removals x where x.pick_id = k.pick_id and x.restored_at is null));
  -- 3. the hard-deleted profile's path (the foreign key's SET NULL): player_id null with used still true puts nobody back
  update public.draft_picks set player_id = null where id = k.pick_id;
  v_out := v_out || jsonb_build_object('3_null_player_restored', (select count(*) from public.draft_boards b where b.season_id = v_s2 and b.profile_id = k.profile_id),
    '3_open_archive_rows', (select count(*) from public.draft_board_removals x where x.pick_id = k.pick_id and x.restored_at is null));
  -- 4. the INSERT path: a member on two boards, then a used pick naming them inserted
  select p.id into v_y from public.profiles p where p.deleted_at is null
     and not exists (select 1 from public.draft_picks dp where dp.player_id = p.id)
     and not exists (select 1 from public.draft_boards b where b.profile_id = p.id) order by p.id limit 1;
  select t.id into v_ta from public.teams t order by t.id limit 1;
  select t.id into v_tb from public.teams t order by t.id offset 1 limit 1;
  insert into public.draft_boards (season_id, team_id, profile_id, rank) values (v_s2, v_ta, v_y, 1), (v_s2, v_tb, v_y, 5);
  insert into public.draft_picks (season_number, round, original_team_id, current_team_id, player_id, used, overall_pick, skipped)
  values (2, 99, v_ta, v_ta, v_y, true, 999, false);
  v_out := v_out || jsonb_build_object('4_insert_left_on_boards', (select count(*) from public.draft_boards b where b.season_id = v_s2 and b.profile_id = v_y),
    '4_insert_archived', (select count(*) from public.draft_board_removals x where x.profile_id = v_y and x.restored_at is null));
  -- 5. the door, as the picking club's Owner: [a drafted player, Y2, Y2 again, Z] keeps Y2 and Z, ranked 1 and 2, answers 2
  select dp.player_id, dp.current_team_id into v_x, v_team from public.draft_picks dp
   where dp.season_number = 2 and dp.used and dp.player_id is not null and dp.id <> k.pick_id order by dp.overall_pick limit 1;
  select t.owner_profile_id into v_own from public.teams t where t.id = v_team;
  select p.id into v_y2 from public.profiles p where p.deleted_at is null and p.id <> v_y
     and not exists (select 1 from public.draft_picks dp where dp.player_id = p.id) order by p.id offset 1 limit 1;
  select p.id into v_z from public.profiles p where p.deleted_at is null and p.id not in (v_y, v_y2)
     and not exists (select 1 from public.draft_picks dp where dp.player_id = p.id) order by p.id offset 2 limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_own, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  n := public.save_draft_board(v_team, array[v_x, v_y2, v_y2, v_z]);
  select jsonb_agg(jsonb_build_object('y2', b.profile_id = v_y2, 'z', b.profile_id = v_z, 'x', b.profile_id = v_x, 'rank', b.rank) order by b.rank)
    into v_b from public.draft_boards b where b.season_id = v_s2 and b.team_id = v_team;
  v_out := v_out || jsonb_build_object('5_owner_seat', v_own is not null, '5_answer', n, '5_board', v_b,
    '5_owner_sees_other_boards', (select count(*) from public.draft_boards b where b.team_id <> v_team));
  -- 5b. an empty list clears the board and answers 0
  n := public.save_draft_board(v_team, array[]::uuid[]);
  v_out := v_out || jsonb_build_object('5b_empty_answer', n, '5b_left', (select count(*) from public.draft_boards b where b.season_id = v_s2 and b.team_id = v_team));
  -- 5c. the office reads every board
  perform set_config('request.jwt.claims', json_build_object('sub', v_cm, 'role', 'authenticated')::text, true);
  v_out := v_out || jsonb_build_object('5c_office_reads', (select count(*) from public.draft_boards b where b.season_id = v_s2));
  execute 'reset role';
  -- 6. the table door
  v_out := v_out || jsonb_build_object('6_auth_insert', has_table_privilege('authenticated', 'public.draft_boards', 'INSERT'),
    '6_auth_select', has_table_privilege('authenticated', 'public.draft_boards', 'SELECT'),
    '6_policies', (select jsonb_agg(p.policyname || ':' || p.cmd order by p.policyname) from pg_policies p where p.schemaname = 'public' and p.tablename = 'draft_boards'));
  raise exception 'v5.50 REHEARSAL A (rolled back): %', v_out;
end $reh$;

-- part B (run alone after the record, in place of A): the club's Owner writes the table directly; refused, uncaught
select set_config('request.jwt.claims', json_build_object('sub', (select t.owner_profile_id from public.teams t
         join public.team_seasons ts on ts.team_id = t.id join public.seasons s on s.id = ts.season_id and s.number = 2
        where t.owner_profile_id is not null order by t.id limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.draft_boards (season_id, team_id, profile_id, rank)
select s.id, t.id, t.owner_profile_id, 1 from public.seasons s, public.teams t where s.number = 2 and t.owner_profile_id = auth.uid() limit 1;
