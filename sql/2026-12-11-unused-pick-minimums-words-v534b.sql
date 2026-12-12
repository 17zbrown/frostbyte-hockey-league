-- v5.34b (2026-12-11): the post-draft notice for an unused pick that cannot be filled named the old minimums ("three
-- forwards, two defensemen and one goaltender"). Since v5.34 (commissioner, 2026-12-11: "6 forwards, 4 defensemen, 2
-- goalies") the figures are read from season_rules quota_min, so the notice can never state a stale number again.
-- One anchored patch on _place_for_unused_picks, asserted to match exactly once; CREATE OR REPLACE keeps grants.
do $patch$
declare v_def text := pg_get_functiondef('public._place_for_unused_picks(uuid, integer)'::regprocedure); n int;
        a text := $a$          else 'no undrafted player was left who fits its roster and keeps it able to reach the minimums of three forwards, two defensemen and one goaltender' end ||$a$;
        b text := $b$          else 'no undrafted player was left who fits its roster and keeps it able to reach the minimums of '
               || public._market_group_word('F', (public.season_rules(p_season)->'quota_min'->>'F')::int) || ', '
               || public._market_group_word('D', (public.season_rules(p_season)->'quota_min'->>'D')::int) || ' and '
               || public._market_group_word('G', (public.season_rules(p_season)->'quota_min'->>'G')::int) end ||$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.34b: anchor found % times', n; end if;
  execute replace(v_def, a, b);
  if position(b in pg_get_functiondef('public._place_for_unused_picks(uuid, integer)'::regprocedure)) = 0 then
    raise exception 'v5.34b check: the new text is not in place';
  end if;
end $patch$;
-- REHEARSAL (2026-12-11, rolled back by a closing raise): anchor matched once, the self-check passed, and the live
-- definition then carried the quota_min read (1 function). Applied as migration v534b_unused_pick_minimums_words.
