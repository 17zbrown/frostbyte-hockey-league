-- v5.43 (2026-12-12): the Season 2 goaltender minimum drops from two to one. Commissioner, 2026-12-12 (afternoon ET, the
-- day of the Season 2 draft): "allow teams to only have 1 goalie minimum instead of 2".
-- Numbering: written and applied as v5.40 (migration v540_goalie_minimum_one); 5.40 and 5.41 were claimed by held work
-- and a parallel change (the sign-up notice cutoff) shipped as v5.42 first, so this ships as v5.43. The body below is
-- exactly what was applied, so its comments and messages still say v5.40.
--
-- public.season_rules(uuid) is the ONE definition of the minimums (quota_min) for every basic season from Season 2 on
-- (v4.58), and nothing else holds the figure: every check reads it through public.roster_min_gap, namely draft_fits (the
-- live pick in draft_make_pick and the fill of skipped picks in _place_for_unused_picks), the waive and claim checks
-- (_market_min_breach, market_claim), the bid check (_market_min_blocked, market_bid), trade arrivals (accept_trade and
-- reverse_trade), check_roster_minimums with its involuntary-shortfall draw (_market_draw_shortfalls), and
-- market_club_state, which the site reads. Their words come from the figure (_market_group_word, and draft_fits already
-- says "1 goaltender"), so this record patches one line: quota_min 6 F / 4 D / 2 G (v5.34) becomes 6 F / 4 D / 1 G.
-- Unchanged: the roster limit (15), the forward and defense minimums (6 and 4), the playoff floor (twelve games at the
-- signed-up position group, Rules 8.3 and S2.7; the "12" of v5.34, which is not a sum of the minimums), Season 1 (no
-- quota_min) and the full format. A club may now waive or trade its second goaltender; a club's own move that would leave
-- it with no goaltender is still refused, and a club left without one by an act that is not its own still gets the
-- random draw (Rule S2.4).
-- One anchored patch on the live definition, asserted to match exactly once (CLAUDE.md step 3); CREATE OR REPLACE keeps
-- owner and grants. The v5.34 comment above the line stays: it records the ruling this one replaces.
do $patch$
declare v_def text := pg_get_functiondef('public.season_rules(uuid)'::regprocedure); n int;
        a text := $a$                     'quota_min', jsonb_build_object('F', 6, 'D', 4, 'G', 2),$a$;
        b text := $b$                     /* v5.40 (commissioner, 2026-12-12): "allow teams to only have 1 goalie minimum instead of 2" */
                     'quota_min', jsonb_build_object('F', 6, 'D', 4, 'G', 1),$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.40: season_rules anchor found % times', n; end if;
  execute replace(v_def, a, b);
end $patch$;

-- self-checks
do $chk$
declare s1 uuid := (select id from public.seasons where number = 1);
        s2 uuid := (select id from public.seasons where number = 2);
        r jsonb; v_bad int;
begin
  if s1 is null or s2 is null then raise exception 'v5.40 check: Season 1 or Season 2 is missing'; end if;
  r := public.season_rules(s2);
  if r->'quota_min' <> '{"F":6,"D":4,"G":1}'::jsonb then raise exception 'v5.40 check: Season 2 quota_min is %', r->'quota_min'; end if;
  if (r->>'roster_max')::int <> 15 or (r->>'draft_rounds')::int <> 13 or (r->'mk'->>'bid_gp')::int <> 3 or (r->'mk'->>'move_club_gp')::int <> 1
     or r->'quota' <> '{"F":15,"D":15,"G":15}'::jsonb or (r->>'camp_max')::int <> 0 or public.playoff_min_gp(s2) <> 12 then
    raise exception 'v5.40 check: another Season 2 rule moved (%)', r;
  end if;
  if public.season_rules(s1) ? 'quota_min' or public.playoff_min_gp(s1) <> 14 then raise exception 'v5.40 check: Season 1 moved'; end if;
  if position('/* v5.34 (commissioner, 2026-12-11): "6 forwards, 4 defensemen, 2 goalies" (was 3/2/1, v4.58) */'
              in pg_get_functiondef('public.season_rules(uuid)'::regprocedure)) = 0 then
    raise exception 'v5.40 check: the v5.34 ruling comment is gone from season_rules';
  end if;
  -- every Season 2 club's goaltender gap is now measured against one: max(1 - goaltenders on the active roster, 0)
  select count(*) into v_bad
    from public.season_club_ids(s2) c(team_id)
   where (public.roster_min_gap(s2, c.team_id)->>'G')::int
         <> greatest(1 - (select count(*) from public.roster_spots rs
                           where rs.season_id = s2 and rs.team_id = c.team_id and rs.status = 'active'
                             and coalesce(rs.squad, 'pro') <> 'tc' and coalesce(rs.origin, '') not in ('preseason_random', 'latecomer_random')
                             and public.pos_group(rs.position) = 'G'), 0);
  if v_bad > 0 then raise exception 'v5.40 check: % clubs measure goaltenders against another minimum', v_bad; end if;
end $chk$;

/* REHEARSAL (2026-12-12 ~4:22 PM ET, before the Season 2 draft, one execute_sql transaction on the live database opened
   with BEGIN and ended by an uncaught raise, so everything rolled back; no exception handler anywhere). The anchor matched
   once and every self-check above passed. The probe, around the record:
     quota_min 6/4/2 -> 6/4/1; the goaltender gap per club BOS 1 -> 0 (its seated goaltender), CHI, COL, FLA, NYI, SEA,
     STL, UTA 2 -> 1; each club's total shortfall 10 -> 9; BOS without its goaltender 2 -> 1 (the gap a waive or trade
     of that goaltender is judged by)
     draft_fits for an undrafted forward and an undrafted goaltender: no club refused, before or after (every club still
     holds all thirteen picks, so neither figure binds yet)
     market_club_state (the site's read, current_season_id() is Season 2): mins {"F":6,"D":4,"G":1}
     the v5.34 ruling comment is kept and the v5.40 one is in
   Read after: season_rules still said 6/4/2 and carried no v5.40 text (rolled back). */

/* Applied as migration v540_goalie_minimum_one (2026-12-12 about 6:20 PM ET, before the Season 2 draft, on the
   commissioner's "Before the draft"); tools/sql/grant-audit.sql returned zero rows. */
