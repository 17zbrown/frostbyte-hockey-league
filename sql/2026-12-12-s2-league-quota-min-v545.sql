-- v5.45 (2026-12-12): the Season 2 site reads the roster minimums from the database. public.s2_league's seasons section
-- gives every season row its quota_min, read from public.season_rules(uuid), so the site keeps no copy of its own.
-- Numbering: written and applied as v5.44 (migration v544_s2_league_quota_min); a parallel change (the game-night post
-- in club rooms switched off) shipped as v5.44 first, so this ships as v5.45. The body below is exactly what was
-- applied, so its comments and messages still say v5.44.
--
-- Why: public.season_rules(uuid) quota_min is the ONE figure every database check enforces (through roster_min_gap:
-- draft_fits, waivers and claims, bids, trades, the minimums trigger, the shortfall draw), but the Season 2 site kept a
-- hard-coded copy, M.RULES.s2.min in src/s2/js/model.js (plus a fallback DR_MIN in src/s2/js/pages/league.js), so v5.34
-- (6/4/2) and v5.43 (6/4/1) each had to change two places. CLAUDE.md asks for one definition per concept, reused
-- everywhere: with this line the next change of the minimums (Season 3, for example) is made in season_rules alone, and
-- the site's draft room mirror, Team HQ gauge, camp page, trade builder, Staff Desk and Season page all show it.
-- s2_league already sent each row's other season rules (roster_max, salary_cap, draft_rounds, playoff_min_gp);
-- market_club_state's mins answers only a signed-in member while the market is open, so it cannot serve the Season page,
-- a signed-out visitor or the draft room before the draft.
--
-- quota_min is JSON null where the season has none (Season 1, the full format), as season_rules answers it. s2_league
-- stays INVOKER; season_rules, format_rules and season_format are INVOKER and already executable by anon and
-- authenticated, and read only seasons columns this same section already reads, so a signed-out visitor's read works
-- as before. The seasons object goes from 39 keys to 40 (80 of jsonb_build_object's 100 arguments).
-- One anchored patch on the live definition, asserted to match exactly once (CLAUDE.md step 3); CREATE OR REPLACE keeps
-- owner and grants. Undo: the same patch reversed (the three added lines out), then the site's previous build.
do $patch$
declare v_def text := pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure); n int;
        a text := $a$
                  'draft_rounds', s.draft_rounds, 'playoff_min_gp', s.playoff_min_gp,
$a$;
        b text := $b$
                  'draft_rounds', s.draft_rounds, 'playoff_min_gp', s.playoff_min_gp,
                  /* v5.44: the season's roster minimums {F, D, G} from public.season_rules, the one figure every check
                     enforces (null where the season has none); the site keeps no copy of its own */
                  'quota_min', public.season_rules(s.id)->'quota_min',
$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.44: s2_league anchor found % times', n; end if;
  execute replace(v_def, a, b);
end $patch$;

-- self-checks
do $chk$
declare s2 uuid := (select id from public.seasons where number = 2); rows jsonb; v_bad int; d text;
begin
  if s2 is null then raise exception 'v5.44 check: Season 2 is missing'; end if;
  rows := public.s2_league(2, array['seasons'])->'seasons';
  if jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) < 2 then raise exception 'v5.44 check: the seasons section is %', rows; end if;
  -- every row carries the key, equal to season_rules for its season (JSON null where it has none)
  select count(*) into v_bad from jsonb_array_elements(rows) r
   where not (r ? 'quota_min')
      or r->'quota_min' is distinct from coalesce(public.season_rules((r->>'id')::uuid)->'quota_min', 'null'::jsonb);
  if v_bad > 0 then raise exception 'v5.44 check: % season rows disagree with season_rules (%)', v_bad, rows; end if;
  if (select r->'quota_min' from jsonb_array_elements(rows) r where (r->>'number')::int = 2) <> '{"F":6,"D":4,"G":1}'::jsonb then
    raise exception 'v5.44 check: Season 2 reads %', (select r->'quota_min' from jsonb_array_elements(rows) r where (r->>'number')::int = 2);
  end if;
  if (select r->'quota_min' from jsonb_array_elements(rows) r where (r->>'number')::int = 1) <> 'null'::jsonb then
    raise exception 'v5.44 check: Season 1 has minimums now';
  end if;
  d := pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure);
  if position('''quota_min'', public.season_rules(s.id)->''quota_min''' in d) = 0 or position('SECURITY DEFINER' in d) > 0
     or position('SET search_path TO ''''' in d) = 0 then
    raise exception 'v5.44 check: s2_league is not the patched INVOKER read with an empty search_path';
  end if;
end $chk$;

/* REHEARSAL (2026-12-12 ~7:12 PM ET, before the Season 2 draft, one execute_sql transaction on the live database opened
   with BEGIN and ended by an uncaught raise, so everything rolled back; no exception handler anywhere). The script is
   sql/2026-12-12-s2-league-quota-min-v545.rehearsal.sql: this record's patch and self-checks byte for byte, between
   probes run as anon and as authenticated. The anchor matched once and every self-check above passed. The probe:
     before, as anon: the full default read 490683 characters in 112 ms; no season row carried quota_min
     after, as anon: the full default read 490741 characters (58 more: the two keys) in 81 ms; s2_league(2, seasons):
     Season 1 null, Season 2 {"D": 4, "F": 6, "G": 1}; s2_league(1, seasons) the same rows
     after, as authenticated: Season 1 null, Season 2 {"D": 4, "F": 6, "G": 1}
   Read after: s2_league carried no quota_min (rolled back). */

/* Applied as migration v544_s2_league_quota_min (2026-12-12 about 7:15 PM ET, before the Season 2 draft; it only adds a
   key the site's earlier build does not read, so it went in ahead of the site); tools/sql/grant-audit.sql returned zero
   rows. */
