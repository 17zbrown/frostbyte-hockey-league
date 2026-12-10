-- v5.26 (2026-12-10): the season flip carries the draft rounds, the playoff floor and the playoff format into the next season.
--
-- Commissioner, 2026-12-10, asked after v5.25 whether the automatic season creation should copy the draft rounds, the playoff
-- games-played minimum and the playoff format from the season before: "Yes, fix the flip".
--
-- Why: flip_season_status inserts the next season when the current season's movement deadline passes (cron
-- season-status-flip, every 10 minutes). It copied the format, roster limit, cap, weeks, nights, slots, game counts, trade
-- deadline week, management salaries and holidays, but not draft_rounds, playoff_min_gp or playoff_field, which have no
-- column default. So Season 3 would have been born with no draft rounds and no playoff floor, and with playoff_field NULL,
-- which every reader (the site's model, _draw_playoff_round, the standings) reads as the two-division format the league
-- left behind in Season 2 (v5.11: one table, the top four). Found by the Season 3 readiness inventory
-- (docs/audits/2026-12-10-season3-readiness-inventory.md) and recorded as open in v5.25.
-- What changes: the insert copies the three columns from the season that triggers it, like the columns it already copies.
-- Each stays editable in Season setup (step 1), so a season that needs other numbers is changed there before its draft.
-- NOT changed: the dates (each season's own), playoff_floor_ruled (Season 1's ruling alone, v4.43), position_locks and
-- moves_lock_override (per-season switches), and a next season that already exists (the flip only opens its sign-ups).
-- Nothing here posts to Discord.
--
-- Applied as migration v526_season_flip_copies_format (2026-12-10); its self-checks passed and tools/sql/grant-audit.sql
-- returned zero rows.
-- Rehearsal: sql/2026-12-10-season-flip-copies-format-v526.rehearsal.sql.
-- REHEARSAL (2026-12-10, main session, one transaction through `supabase db query -f`, rolled back): raised "REHEARSAL OK
-- (rolled back): R0 before: the insert names none of the three; R1 record ran; R2 one tick: Season 2 active, its sign-ups
-- closed, Season 3 inserted upcoming with sign-ups open, rounds 10, floor 6, field 4 (Season 2's), 8 of 8 clubs; R3 site
-- season 2, Season 3 dates still NULL". Afterwards production still had two seasons (Season 2 upcoming, sign-ups open,
-- puck drop Dec 17 02:00 UTC, trade deadline week 4) and the unpatched flip: nothing stuck.

do $patch$
declare
  a text := $a$          owner_salary, gm_salary, agm_salary, skip_holidays)
        values (v_next, 'Season ' || v_next, 'upcoming', true, v_s.format,
          v_s.roster_max, v_s.salary_cap, v_s.weeks, v_s.nights_per_week, v_s.night_slots,
          v_s.div_games, v_s.nondiv_games, v_s.trade_deadline_week,
          v_s.owner_salary, v_s.gm_salary, v_s.agm_salary, v_s.skip_holidays);$a$;
  b text := $b$          owner_salary, gm_salary, agm_salary, skip_holidays,
          draft_rounds, playoff_min_gp, playoff_field)
        values (v_next, 'Season ' || v_next, 'upcoming', true, v_s.format,
          v_s.roster_max, v_s.salary_cap, v_s.weeks, v_s.nights_per_week, v_s.night_slots,
          v_s.div_games, v_s.nondiv_games, v_s.trade_deadline_week,
          v_s.owner_salary, v_s.gm_salary, v_s.agm_salary, v_s.skip_holidays,
          /* v5.26 (commissioner, 2026-12-10: "Yes, fix the flip"): the draft rounds, the playoff games-played floor and the
             playoff format carry forward as well. Inserted NULL (no column default), the next season had no rounds and no
             floor, and a NULL playoff_field reads as the two-division format. Each stays editable in Season setup */
          v_s.draft_rounds, v_s.playoff_min_gp, v_s.playoff_field);$b$;
  v_old text := pg_get_functiondef('public.flip_season_status()'::regprocedure); v_new text; n int;
begin
  n := (length(v_old) - length(replace(v_old, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.26: the flip_season_status insert anchor matched % times', n; end if;
  execute replace(v_old, a, b);
  v_new := pg_get_functiondef('public.flip_season_status()'::regprocedure);
  if replace(v_new, b, a) <> v_old then raise exception 'v5.26: flip_season_status changed by more than the insert'; end if;
end
$patch$;

do $check$
declare d text := pg_get_functiondef('public.flip_season_status()'::regprocedure);
begin
  if position('draft_rounds, playoff_min_gp, playoff_field)' in d) = 0 or position('v_s.draft_rounds, v_s.playoff_min_gp, v_s.playoff_field);' in d) = 0 then
    raise exception 'v5.26 check: the flip does not copy the draft rounds, the floor and the playoff format';
  end if;
  if position('perform public._latch_movement_deadlines();' in d) = 0 or position('update public.seasons set status = ''active''' in d) = 0
     or position('update public.seasons set registration_open = false where id = v_s.id;' in d) = 0 then
    raise exception 'v5.26 check: the flip lost its transitions';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.flip_season_status()'::regprocedure) is not true then
    raise exception 'v5.26 check: flip_season_status is no longer SECURITY DEFINER';
  end if;
  if not exists (select 1 from cron.job where jobname = 'season-status-flip' and active) then
    raise exception 'v5.26 check: the season-status-flip job is not scheduled';
  end if;
end
$check$;
