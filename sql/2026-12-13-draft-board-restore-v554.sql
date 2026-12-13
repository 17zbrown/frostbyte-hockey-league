-- v5.54 (2026-12-13), second record: the place a reversed pick returns a player to, and a board save that never takes off
-- a player its sender did not know was there. Written and applied as v5.52 (migration v552_draft_board_restore), after
-- v550_draft_board_drafted (sql/2026-12-13-draft-board-drafted-v554.sql); parallel changes took v5.52 and v5.53 first, so
-- this ships as v5.54. The body below is exactly what was applied, so its comments and messages say v5.52.
--
-- Commissioner, 2026-12-13: "During the draft, players on a team's draft board who were drafted were not removed from their
-- draft board. Can you automatically remove players from a team's draft board after the player has been selected in the
-- draft either by another team or the team that had the player on their draft board?" The first record does that. An
-- adversarial review of it (2026-12-13, four agents per claim) confirmed three faults in what it promised about a reversal
-- (Rule 2.8: "should the league office reverse the selection, the player is returned to each board the player left"):
--  C3. The trigger left a gap where a drafted player stood, while save_draft_board numbers a board 1..n. So the rank kept in
--      draft_board_removals stopped meaning a place once the club saved: a board F0 F1 D0, F0 and F1 drafted, the club
--      stars A (saved as D0 1, A 2), F1's pick reversed: F1 came back at rank 2, below D0, which the club had ranked under
--      them. The same gaps sit on the boards on record now (Season 2 STL holds one row, at rank 17).
--  C4. "Returned to each board" had three exceptions: a full board (60) was skipped while its archive row was stamped
--      restored anyway (a false audit row), and two kinds of save erased a returned player for good:
--  C2. a save sent by a room that had not yet seen the reversal (inside the room's 1.2 second wait, or with its Realtime
--      line down), and a GM's or AGM's save queued for the Owner (mgmt_request_move) and approved after the reversal
--      (_mgmt_execute replays the list it was sent). save_draft_board replaced the board with whatever list came, so a
--      player the sender never saw on the board was deleted, with no archive row left to bring them back.
--
-- The rules now, in the one place every door meets them:
--  1. A board's ranks are always 1..n with no gap. The trigger's pick branch moves every row below the drafted player up one
--     place in the same statement that archives them, so the archived rank is the place the player held when selected.
--     A reversal puts the player back at that place (the rows from there down move one place), or at the end when the
--     board is now shorter, on every board the player left, a full one included: a board may then hold 61 until the club
--     removes one (a save over 60 is refused), and every restored_at stamp is true.
--  2. save_draft_board(p_team, p_players, p_known) takes the board as the sender last read it (p_known). A player on the
--     board now who is in neither list (put back by a reversal, or added by another seat since the sender read the board)
--     stays, at the place they hold now. A player the sender saw and left out is taken off, as before. Without p_known
--     (the classic site, src/live/part_live.js CG.saveMyBoard, which members no longer use, and any request queued before
--     this) the list replaces the board as before. It answers with the board as saved, in rank order (it answered a count),
--     so the room shows a merged board at once. The signature and the answer change, so the function is dropped and made
--     again: EXECUTE to authenticated only, as before.
--  3. _mgmt_execute replays a queued save with the p_known it was queued with (the room sends it in queueArgs). An anchored
--     patch, asserted to match exactly once; the line passes null when the request carries no list.
--  4. The boards and archive on record: each open archive row's rank becomes the place its player held when picked,
--     replaying the season's picks in order over the board as it stood (its rows today and the rows archived from it; no
--     board has been saved since the 2026-12-13 cleanup, so the rows are as that cleanup left them), then every board is
--     numbered 1..n in its order.
-- The room (src/s2/js/pages/draft.js) keeps the board it last read (BOARD.base), sends it as p_known, shows the answer, and
-- never lets a read land over an edit not yet saved.
--
-- Undo: re-run sections 2 and 3 of sql/2026-12-13-draft-board-drafted-v554.sql (the trigger function and the two-argument
-- save_draft_board, after "drop function public.save_draft_board(uuid, uuid[], uuid[])"), and put the _mgmt_execute line
-- back: when 'save_draft_board'   then perform public.save_draft_board(v.team_id, public._mgmt_uuid_array(a->'p_players'));
-- The rank conversion and the numbering need no undo (the order of every board is unchanged).

-- REHEARSAL (2026-12-13, about 2:00 PM ET, execute_sql transactions on the live database, each ended by an uncaught error,
-- so each rolled back): sql/2026-12-13-draft-board-restore-v554.rehearsal.sql. Each run sent this record's statements from
-- "-- 1. the trigger" on, with the comment lines left out, then the two helpers and the part. The probe made its own boards
-- on three Season 2 clubs with no board (two with an Owner), from spare members on no board and never picked this season,
-- written here by the probe's labels.
--   A: the conversion gave, for Season 2 STL (overall pick : place), 8:1 9:1 25:1 40:1 41:1 53:2 56:1 57:1 58:7 70:6 72:1
--      73:1 78:1 88:1 89:1 104:1, and for Season 1 SEA 19:13 26:11 31:1 35:1 53:4 63:3 66:10 76:5 83:7 84:2 85:1 86:3 92:5
--      95:2, each the place worked out by hand from the picks; their boards read 1 and 1 2 3, and no board anywhere was off
--      1..n. Then, with T = F0 F1 D0 and U = G0 F0 G1: F0 picked left T = F1 D0 and U = G0 G1 (archived at T1 and U2); F1
--      picked left T = D0 (archived at 1); the Owner's save of [D0, AD], read as [D0], answered D0 AD; the commissioner's
--      draft_reverse_pick put F1 back above D0, T = F1 D0 AD, no archive row left open (C3). A save of [AD, D0] from a room
--      that had read [D0, AD] answered F1 AD D0 (F1 kept at the place held). _mgmt_execute replaying [D0] queued with
--      p_known [D0, AD] left F1 D0 (F1 kept, AD off); replaying [D0, AD] with no p_known left D0 AD (the list replaces the
--      board, as before) (C2). F0's pick undone by an office edit put F0 back at 1 on T (F0 D0 AD) and at 2 on U (G0 F0
--      G1). A full board V of 60: the 30th picked left 59 rows, last 59, archived at 30; the Owner's save adding Q answered
--      60 rows; the reversal made 61 rows, last 61, the player at 30, no archive row open (C4). Every board 1..n after.
--   B: the same full board at 61, then a save from a room that had read the 60 before the reversal: ERROR P0001 "The board
--      caps at 60 players, and a player was added to it since you opened it (a reversed pick, or another seat of your
--      club). Remove one first."
--   C: as anon, save_draft_board: ERROR 42501 permission denied for function save_draft_board.
-- A check afterward read the live database unchanged: save_draft_board(p_team, p_players) alone, _mgmt_execute without
-- p_known, 132 archive rows, no probe pick, STL's board row still at 17.
-- APPLIED (2026-12-13, about 2:06 PM ET) as v552_draft_board_restore, every self-check passing; tools/sql/grant-audit.sql
-- then returned zero rows. Live after: save_draft_board(p_team uuid, p_players uuid[], p_known uuid[]) returning uuid[] is
-- the only one, _mgmt_execute replays p_known, the 132 archive rows hold places (none restored), and every board is
-- numbered 1..n (Season 1 NYI 1 2, SEA 1 2 3, UTA 1 2 3 4; Season 2 COL 1, STL 1).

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
