-- v4.88 (2026-12-01): a trade block listing is private in the data too, and a forfeit appeal has its 48-hour deadline.
--
-- Commissioner, 2026-12-01: "Players listed on the trade block shall remain private." and "Game infraction appeals have a
-- 48 hour deadline." Asked afterwards to check and settle what v4.85 and v4.86 left open.
--
-- What was open:
--   A. v4.85 hid a listing on the pages, but roster_spots.on_block stayed readable by every visitor: the table's SELECT
--      policy is `true`, anon and authenticated held SELECT on the whole table, and s2_league (SECURITY INVOKER, the read
--      the Season 2 site is built on) returned on_block to everyone.
--   B. guard_forfeit_appeal took a forfeit appeal at any age. Rule 7.6 gives forty-eight (48) hours.
--   (Bans were checked too: ban_player and unban_player send the member no notice, so no text about appeals was stale.)
--
-- What changes:
--   1. trade_block_spots(season): the one reader of the flag for the API roles. SECURITY DEFINER; it returns the listed
--      roster spots only to a club's Owner, GM or AGM, league staff and commissioners (Rule 2.3), and an empty list to
--      anyone else. anon and authenticated may execute it because s2_league runs as its caller.
--   2. s2_league reads on_block through it (one scalar subquery, evaluated once per call).
--   3. roster_spots: the table-wide SELECT of anon and authenticated is replaced by SELECT on every column except
--      on_block. TRAP for later: a new roster_spots column needs its own `grant select (col)` (as games columns do), and
--      `select *` on roster_spots now fails for the API roles: name the columns. authenticated keeps UPDATE (on_block),
--      which RLS limits to the club's own front office, and the site's update returns `id` only.
--   4. guard_forfeit_appeal refuses a forfeit appeal filed more than 48 hours after the forfeit was recorded (the
--      limit_forfeit audit row is the league's record of that moment). A commissioner can still reverse a forfeit
--      directly (Rule 3.2).
-- Checked on production first (2026-12-01): s2_league is the only SECURITY INVOKER function that reads on_block; no RLS
-- policy reads it; trigger functions see it through NEW and OLD; jobs and the bot use the service role and name their
-- columns. The classic site (src/live, not served since the Season 2 swap) names its columns from this version on.
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction on the live database, rolled back by a closing raise).
-- Inside it, with triggers off for the setup only, one Season 1 roster spot was listed, a member was seated as Owner of
-- two clubs and a limit_forfeit record dated three days back was written for a forfeited game:
--   T1 a visitor (role anon) reads the rosters through s2_league with no listing, reads roster rows by named column, and
--      is refused on_block; T2 a signed-in member with no seat sees no listing; T3 the club's Owner sees exactly the one
--      listing and takes it down with the site's own update (returning id); T4 a forfeit appeal is refused when the
--      forfeit was recorded three days ago and accepted when it was recorded an hour ago.
--   Result: REHEARSAL OK (rolled back): T1 a visitor reads the rosters with no listing and is refused on_block; T2 a member
--   with no seat sees none; T3 a club Owner sees the one listing and takes it down; T4 a forfeit appeal is refused after
--   48 hours and accepted inside them (t)
--   Afterwards production held no rehearsal case, no listing, no seated Owner and no trade_block_spots function: nothing stuck.
-- Applied as migration v488_private_trade_block (2026-12-01); its self-checks passed and tools/sql/grant-audit.sql returned zero rows.

create or replace function public.trade_block_spots(p_season uuid)
returns uuid[]
language sql stable security definer
set search_path to ''
as $fn$
  select case when public.is_commissioner() or public.is_staff() or public.is_any_manager()
    then coalesce((select array_agg(rs.id) from public.roster_spots rs where rs.season_id = p_season and rs.on_block), '{}'::uuid[])
    else '{}'::uuid[] end;
$fn$;
revoke all on function public.trade_block_spots(uuid) from public, anon, authenticated;
grant execute on function public.trade_block_spots(uuid) to anon, authenticated;

do $patch$
declare
  v_fn  text[] := array['public.s2_league(integer,text[],uuid[])', 'public.guard_forfeit_appeal()'];
  v_old text[] := array[
    $o$'on_block', rs.on_block, 'created_at', rs.created_at)$o$,
    $o$  if exists (select 1 from public.action_requests x where x.type = 'forfeit_appeal' and x.game_id = g.id) then$o$];
  v_new text[] := array[
    $n$'on_block', rs.id = any ((select public.trade_block_spots(v_sid))::uuid[]), 'created_at', rs.created_at)$n$,
    $n$  /* v4.88 (commissioner, 2026-12-01: "Game infraction appeals have a 48 hour deadline."; Rule 7.6) */
  if (select a.created_at from public.admin_audit a
       where a.action = 'limit_forfeit' and a.target_id = g.id::text order by a.created_at desc limit 1) < now() - interval '48 hours' then
    raise exception 'This forfeit was recorded more than 48 hours ago. A decision on a game must be appealed within 48 hours of its final score (Rule 7.6).' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.action_requests x where x.type = 'forfeit_appeal' and x.game_id = g.id) then$n$];
  v_def text; i int;
begin
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    if (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]) <> 1 then
      raise exception 'v4.88 patch %: the anchor in % does not match exactly once', i, v_fn[i];
    end if;
    execute replace(v_def, v_old[i], v_new[i]);
  end loop;
end $patch$;

revoke select on public.roster_spots from anon, authenticated;
grant select (id, season_id, team_id, profile_id, jersey_number, position, status, created_at, salary, origin, squad, squad_moves, pre_seat_salary)
  on public.roster_spots to anon, authenticated;

do $chk$
declare r text; c text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if has_column_privilege(r, 'public.roster_spots', 'on_block', 'SELECT') then raise exception 'v4.88 check: % can still read on_block', r; end if;
    for c in select column_name from information_schema.columns where table_schema = 'public' and table_name = 'roster_spots' and column_name <> 'on_block' loop
      if not has_column_privilege(r, 'public.roster_spots', c, 'SELECT') then raise exception 'v4.88 check: % lost SELECT on roster_spots.%', r, c; end if;
    end loop;
    if not has_function_privilege(r, 'public.trade_block_spots(uuid)', 'EXECUTE') then raise exception 'v4.88 check: % cannot execute trade_block_spots', r; end if;
  end loop;
  if not has_column_privilege('authenticated', 'public.roster_spots', 'on_block', 'UPDATE') then raise exception 'v4.88 check: a front office can no longer list a player'; end if;
  if pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure) like '%rs.on_block%' then raise exception 'v4.88 check: s2_league still reads on_block itself'; end if;
  if pg_get_functiondef('public.guard_forfeit_appeal()'::regprocedure) not like '%recorded more than 48 hours ago%' then raise exception 'v4.88 check: guard_forfeit_appeal'; end if;
end $chk$;
