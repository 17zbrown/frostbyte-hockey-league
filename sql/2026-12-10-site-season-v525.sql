-- v5.25 (2026-12-10): the season the site's pages show, as the commissioner ruled.
-- Numbering: written and applied as v5.24 (migration v524_site_season); a parallel change (the draft room player card)
-- shipped as v5.24 first, so this ships as v5.25. The body below is exactly what was applied, so its comments and
-- messages still say v5.24.
--
-- Commissioner, 2026-12-10, on the Season 3 readiness inventory (docs/audits/2026-12-10-season3-readiness-inventory.md):
-- "the pages should follow the season currently running. If it is the off season, the pages should show the previous
-- season until the new owners have been set, then it should move to the upcoming season. Sign ups and owner applications
-- are different. After the current season's move deadline, signups and owner applications for the next season should open."
--
-- Why: s2_league (the Season 2 site's one league read) opened on public.current_season_id(), which is the upcoming season
-- the moment the last one completes. Between seasons that put an empty season on every page (no clubs seated, no rosters,
-- no games) for weeks, while the season just finished, its champion and its final table, moved behind ?season=n.
--
-- What changes:
--   public.site_season_number()  the season the pages show, the ONE definition of the ruling:
--       the active season; else the current season (current_season_id(): the upcoming one) once every club in it
--       (team_seasons) has an Owner seated; else the newest complete season before it; else the current season.
--       "Owners set" is read as every club of the upcoming season with an Owner (teams.owner_profile_id): the
--       club-season-close job (close_finished_clubs, every 10 minutes) ends every seat 24 hours after a club is out, so the
--       seats of the finished season are gone before the new owners are decided, and a club with no Owner holds the move.
--       A season with no clubs yet never counts as set.
--       SECURITY DEFINER returning one number: s2_league runs as the reader (INVOKER), and an Owner column a visitor
--       cannot read must not decide what a visitor sees.
--   s2_league  opens on site_season_number() when the address names no season (it was current_season_id()), and its
--       body carries site_season, so the site never computes the rule a second way (js/model.js M.siteSeason).
-- NOT changed: public.current_season_id() (registration, seats, rosters, the market and 30-odd functions write to it),
-- and the sign-up and owner-application windows: flip_season_status already opens the next season's sign-ups when moves
-- lock (moves_locked), and guard_owner_app_deadline already treats a season with no owner deadline yet as open.
-- Nothing here posts to Discord.
--
-- Applied as migration v524_site_season (2026-12-10); its self-checks passed and tools/sql/grant-audit.sql returned zero rows.
-- REHEARSAL (2026-12-10, main session, one transaction through `supabase db query`, rolled back): this file, then a block
-- that ended in an uncaught raise: "REHEARSAL OK (rolled back): R1 now: 2; R2 S2 active: 2; R3 S2 complete, S3 upcoming
-- with 8 clubs copied, owners still seated: 3; R4 one Owner missing: 2 (s2_league opens on 2); R5 no Owners: 2; R6 S3 with
-- no clubs: 2". The first run stopped at guard_season_format (the test Season 3 row needs the roster limit the real flip
-- copies). Afterwards production had no site_season_number(), s2_league unchanged, Season 1 complete, Season 2 upcoming
-- with sign-ups open and every Season 2 club with its Owner: nothing stuck.

create or replace function public.site_season_number()
returns integer
language sql
stable
security definer
set search_path to ''
as $fn$
  /* v5.24: the season the site's pages show (commissioner, 2026-12-10): the active season; else the upcoming one once
     every club in it has an Owner; else the newest complete season before it */
  select coalesce(
    (select case
       when c.status = 'active' then c.number
       when exists (select 1 from public.team_seasons ts where ts.season_id = c.id)
        and not exists (select 1 from public.team_seasons ts join public.teams t on t.id = ts.team_id
                         where ts.season_id = c.id and t.owner_profile_id is null) then c.number
       else coalesce((select max(p.number) from public.seasons p where p.status = 'complete' and p.number < c.number), c.number)
     end
     from public.seasons c where c.id = public.current_season_id()),
    (select max(s.number) from public.seasons s));
$fn$;

revoke all on function public.site_season_number() from public, anon, authenticated;
grant execute on function public.site_season_number() to anon, authenticated, service_role;

do $patch$
declare
  a1 text := $a$coalesce(p_season, (select c.number from public.seasons c where c.id = public.current_season_id()))$a$;
  b1 text := $b$coalesce(p_season, public.site_season_number())$b$;
  a2 text := $a$'season', v_num, 'sections'$a$;
  b2 text := $b$'season', v_num, 'site_season', public.site_season_number(), 'sections'$b$;
  v_old text := pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure); v_new text; n int;
begin
  n := (length(v_old) - length(replace(v_old, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'v5.24: the s2_league season anchor matched % times', n; end if;
  n := (length(v_old) - length(replace(v_old, a2, ''))) / length(a2);
  if n <> 1 then raise exception 'v5.24: the s2_league body anchor matched % times', n; end if;
  execute replace(replace(v_old, a1, b1), a2, b2);
  v_new := pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure);
  if replace(replace(v_new, b1, a1), b2, a2) <> v_old then raise exception 'v5.24: s2_league changed by more than the two anchors'; end if;
end
$patch$;

do $check$
declare v int := public.site_season_number(); b jsonb; b1 jsonb;
begin
  if v is null then raise exception 'v5.24 check: site_season_number() is null'; end if;
  b := public.s2_league(null, array['league']);
  if (b->>'season')::int <> v or (b->>'site_season')::int <> v then
    raise exception 'v5.24 check: s2_league opened on % and named % as the site season, the rule says %', b->>'season', b->>'site_season', v;
  end if;
  b1 := public.s2_league(1, array['league']);
  if (b1->>'season')::int <> 1 or (b1->>'site_season')::int <> v then raise exception 'v5.24 check: ?season=1 lost the season or the site season'; end if;
  if (select prosecdef from pg_proc where oid = 'public.site_season_number()'::regprocedure) is not true then raise exception 'v5.24 check: not SECURITY DEFINER'; end if;
  if has_function_privilege('anon', 'public.site_season_number()', 'execute') is not true then raise exception 'v5.24 check: anon cannot run it, so a visitor''s league read fails'; end if;
end
$check$;
