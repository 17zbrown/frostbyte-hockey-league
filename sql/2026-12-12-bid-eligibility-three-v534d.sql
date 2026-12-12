-- v5.34d (2026-12-12): Saturday bidding eligibility drops from six to three games. Commissioner, 2026-12-12: "TC players
-- need 3 games played to be eligible for Saturday bidding but drafted players only need 1 game played before they can be
-- moved." The second half is v5.34's mk.move_club_gp (1); this changes mk.bid_gp, the one number market_pool,
-- _market_open_night, market_claim and notify_roster_remove read (v4.58; 6 since the 2026-11-02 ruling).
-- One anchored patch on season_rules, asserted to match exactly once; CREATE OR REPLACE keeps grants.
do $patch$
declare v_def text := pg_get_functiondef('public.season_rules(uuid)'::regprocedure); n int;
        a text := $a$'bid_gp', 6, 'opens', '21:00'$a$;
        b text := $b$'bid_gp', 3, 'opens', '21:00'$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.34d: anchor found % times', n; end if;
  execute replace(v_def, a, b);
  if (public.season_rules((select id from public.seasons where number = 2))->'mk'->>'bid_gp')::int <> 3 then
    raise exception 'v5.34d check: Season 2 bid_gp is not 3';
  end if;
end $patch$;
-- REHEARSAL (2026-12-12, rolled back by a closing raise): anchor matched once, Season 2 bid_gp read 3. Applied as
-- migration v534d_bid_eligibility_three; tools/sql/grant-audit.sql returned zero rows.
