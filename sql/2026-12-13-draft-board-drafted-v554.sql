-- Numbering: written and applied as v5.50 (migration v550_draft_board_drafted); parallel changes shipped as v5.50 to v5.53
-- first (Drop-In card names, the availability notice, that notice's wording, the Discord message reaper), so this ships as
-- v5.54. The body below is exactly what was applied, so its comments and messages still say v5.50.
-- Superseded in part the same day: sections 2 and 3 below (the trigger function and the two-argument save_draft_board) were
-- replaced by sql/2026-12-13-draft-board-restore-v554.sql (migration v552_draft_board_restore), after an adversarial review
-- found that a reversal could put a player back at the wrong place, skip a full board, or lose them to a stale save.
--
-- v5.54 (2026-12-13): a drafted player leaves every club's draft board. Commissioner, 2026-12-13: "During the draft, players
-- on a team's draft board who were drafted were not removed from their draft board. Can you automatically remove players
-- from a team's draft board after the player has been selected in the draft either by another team or the team that had
-- the player on their draft board?"
--
-- Why it happened: nothing in the database ever took a drafted player off a board (public.draft_boards had no trigger and no
-- pick door touched it), and the Season 2 draft room only greyed a drafted row out ("drafted by ..."), kept it in its copy
-- of the board and saved that whole copy back on every star or move. save_draft_board deletes the club's board and inserts
-- whatever list it is sent, so the drafted rows were written back: on 2026-12-13, 83 of Season 2's 85 board rows named a
-- player already drafted, 70 of them written again by a save made after their pick (read-only map, 2026-12-13).
--
-- One rule, enforced where every door meets it:
--  1. public._draft_pick_clears_boards(), an AFTER INSERT OR UPDATE OF player_id, used row trigger on public.draft_picks: a
--     pick that names its player (draft_make_pick, use_draft_pick, an office edit of the table) deletes that player from
--     every club's board for the season, the picking club's included, and keeps each row in public.draft_board_removals
--     (the audit row and the undo). A reversal (draft_reverse_pick, the only door that un-uses a pick) puts each row back
--     in the place it held. SECURITY DEFINER with an empty search_path: a club manager's pick must clear the other clubs'
--     rows, which their RLS hides from them. The restore is keyed on the pick no longer naming its player while used goes
--     false (or the office swaps the player), never on player_id going null with used still true: that is a hard-deleted
--     profile (draft_picks_player_id_fkey ON DELETE SET NULL), whose archive rows the same delete cascades away.
--  2. save_draft_board leaves out any player already drafted this season, so a room still showing one, or an Owner's
--     approval of a queued save replayed later (_mgmt_execute), never writes them back. What is left is ranked 1..n in the
--     order sent (a repeated id keeps its first place), and the answer is how many players the board holds. It reads the
--     season's draft_state row FOR KEY SHARE first, so a save waits for a pick in flight (draft_make_pick holds that row
--     FOR UPDATE) instead of racing it; _draft_advance's plain UPDATE takes FOR NO KEY UPDATE, which does not wait on it.
--     Rewritten whole, with an empty search_path and schema-qualified names (CREATE OR REPLACE keeps owner and grants).
--  3. draft_boards is read-only to the API roles: the "club manages own board" ALL policy becomes a SELECT policy and the
--     write grants go, so save_draft_board (its management check, mgmt_gate and now the drafted filter) is the one door.
--     Before this a GM or AGM could write the table directly and skip the Owner's approval (no client did).
--  4. The member-delete door sorts the new foreign key to profiles (office_delete_member refuses every deletion until a new
--     one is sorted): draft_board_removals.profile_id is erased with the member's board rows, and office_restore_member puts
--     it back with them. Anchored patches, each asserted to match exactly once.
--  5. Every board row already naming a player drafted in its season is archived and removed: Season 2's and Season 1's, so
--     the invariant the self-check reads holds for every season.
-- The room (src/s2/js/pages/draft.js) drops a drafted player from its copy the moment the pick lands, never sends one in a
-- save, and reads the board again when a pick is reversed. Rule 2.8 (both formats) says a selected player leaves every board.
--
-- Undo: drop trigger draft_pick_clears_boards and function _draft_pick_clears_boards; put the archived rows back
-- (insert into draft_boards select season_id, team_id, profile_id, rank from draft_board_removals where restored_at is null);
-- drop policy "club reads own board", create policy "club manages own board" on public.draft_boards for all using
-- (is_gm_of(team_id)) with check (is_gm_of(team_id)), grant insert, update, delete on draft_boards to anon, authenticated;
-- reverse the three member-delete patches; and re-create save_draft_board as it stood before (the 2026-07-18 body with the
-- v3.76 patch, search_path public):
--   declare v_season uuid; i int;
--   begin
--     if not (public.is_gm_of(p_team) or public.is_commissioner()) then   -- v3.76: the league office too
--       raise exception 'Only this club''s management can edit its draft board.';
--     end if;
--     perform public.mgmt_gate(p_team, 'draft');
--     if array_length(p_players,1) > 60 then raise exception 'The board caps at 60 players.'; end if;
--     select id into v_season from public.seasons where id = public.current_season_id();
--     if v_season is null then raise exception 'No season.'; end if;
--     delete from public.draft_boards where season_id=v_season and team_id=p_team;
--     if p_players is not null then
--       for i in 1..coalesce(array_length(p_players,1),0) loop
--         insert into public.draft_boards(season_id, team_id, profile_id, rank)
--           values (v_season, p_team, p_players[i], i)
--           on conflict (season_id, team_id, profile_id) do nothing;
--       end loop;
--     end if;
--     return coalesce(array_length(p_players,1),0);
--   end

-- REHEARSAL (2026-12-13, about 12:55 PM ET, two execute_sql transactions on the live database, each ended by an uncaught
-- error, so both rolled back): sql/2026-12-13-draft-board-drafted-v554.rehearsal.sql. Each run sent this record's
-- statements from "-- 1. the archive" on, with the comments left out, then the probes. An earlier run of A stopped at its
-- use_draft_pick call made as authenticated (42501: that door is granted to no API role), rolled back; A now calls it as
-- the owner role with the commissioner's claims, which is how the database's own doors reach it.
--   A: the cleanup archived 83 Season 2 board rows and 49 Season 1 rows (2 and 9 rows stay on boards), and every
--      self-check passed. The Season 2 pick whose player stood on the most boards (3): draft_reverse_pick, as the
--      commissioner, put the player back on all 3 at the rank each held (all 3 archive rows stamped restored, no rank
--      repeated on any board); use_draft_pick took them off all 3 again (6 archive rows, 3 open). Setting the pick's
--      player_id to null with used still true (what the profile foreign key's SET NULL does) put nobody back (3 rows stay
--      open). A used pick inserted for a member on two boards took them off both (2 archived). As the picking club's
--      Owner, save_draft_board(club, [a drafted player, Y, Y, Z]) answered 2, with Y at rank 1 and Z at rank 2, and the
--      Owner read 0 rows of other clubs' boards; an empty list answered 0 and left the board empty; the commissioner read
--      every board. Policies after: "club reads own board" SELECT and "office reads boards" SELECT; authenticated keeps
--      SELECT and has no INSERT.
--   B: the same Owner's direct insert into draft_boards: ERROR 42501 permission denied for table draft_boards.
-- APPLIED (2026-12-13, about 1:05 PM ET) as v550_draft_board_drafted, every self-check passing; tools/sql/grant-audit.sql
-- then returned zero rows. Live after: 83 Season 2 and 49 Season 1 board rows archived in draft_board_removals, 2 and 9
-- rows left on boards, none naming a drafted player.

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
