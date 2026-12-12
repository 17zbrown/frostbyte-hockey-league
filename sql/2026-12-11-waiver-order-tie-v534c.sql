-- v5.34c (2026-12-11): the waiver order's day-one tie. The end-to-end check of v5.34 (rolled back) placed a club that had
-- lost two games (0 points of 4, 0%) behind the clubs that had not played (0 of 0, also 0%), because the tie went to the
-- first-round draft slot, which only the clubs without games carry. At the same points percentage a club that has played
-- now ranks ahead of one that has not; clubs that have not played keep the draft order among themselves, and clubs that
-- have played keep the reverse standings. Only public.waiver_priority changes (CREATE OR REPLACE keeps its grants).

create or replace function public.waiver_priority(p_season uuid)
 returns table(place integer, team_id uuid, code text, gp integer, pts integer, pct numeric, last_claim timestamptz)
 language sql
 stable security definer
 set search_path to ''
as $function$
  /* v5.34 (commissioner, 2026-12-11): the waiver order, public like the standings it comes from. First every club of the
     season that has not claimed a player off waivers this season, lowest points percentage first (points over twice the
     regular-season finals played, as public.standings_order scores them); a tie goes to the club placed lower in the
     standings, and before a club has played, to its first-round draft slot. v5.34c (main session, 2026-12-11, found by the
     end-to-end check): at the same percentage a club that has played ranks ahead of one that has not, so a club that lost
     its first games (0%) is not placed behind clubs with no games yet (also 0%). Then every club that has claimed, the
     earliest latest claim first: "The team who claimed the lastest waiver player goes to the back of the line", and "the
     order continues on until the end of the season". */
  with st as (select s.team_id, s.code, s.pts, s.pos from public.standings_order(p_season, null) s),
  fin as (select g.home_team_id, g.away_team_id from public.games g
           where g.season_id = p_season and coalesce(g.stage, 'regular') = 'regular' and g.status = 'final'
             and not g.voided and g.home_score is not null and g.away_score is not null),
  gp as (select x.tid, count(*)::int as n from (select f.home_team_id as tid from fin f union all select f.away_team_id from fin f) x group by x.tid),
  slot as (select d.original_team_id as tid, min(d.overall_pick) as s
             from public.draft_picks d join public.seasons se on se.number = d.season_number
            where se.id = p_season and d.round = 1 group by d.original_team_id),
  lc as (select w.claimed_team_id as tid, max(w.claimed_at) as at from public.market_waivers w
          where w.season_id = p_season and w.status = 'claimed' group by w.claimed_team_id),
  j as (select st.team_id, st.code, st.pts, st.pos, coalesce(gp.n, 0) as n, slot.s, lc.at,
               coalesce(st.pts::numeric / nullif(2 * gp.n, 0), 0) as pct
          from st left join gp on gp.tid = st.team_id left join slot on slot.tid = st.team_id left join lc on lc.tid = st.team_id)
  select (row_number() over (order by j.at is not null, j.at, j.pct, j.n = 0, case when j.n = 0 then j.s end nulls last, j.pos desc))::int,
         j.team_id, j.code, j.n, j.pts, round(j.pct, 3), j.at
    from j
   order by 1
$function$;

-- The same end-to-end check showed market_claim's out-of-turn refusal saying "the Islanders's turn" and "comes after 0
-- more clubs". A club name ending in s takes a bare apostrophe, and the next club is told it is next.
do $patch$
declare v_def text := pg_get_functiondef('public.market_claim(uuid,uuid)'::regprocedure); n int;
        a text := $a$    raise exception '%', 'It is ' || coalesce('the ' || v_club || '''s', 'another club''s') || ' turn on ' || v_name
      || '. Your club''s turn comes after ' || (v_ahead - v_w.turn_idx - case when v_turn is null then 0 else 1 end)::text
      || ' more club' || case when v_ahead - v_w.turn_idx - case when v_turn is null then 0 else 1 end = 1 then '' else 's' end
      || ' in the waiver order, unless one of them claims first.'$a$;
        b text := $b$    v_ahead := v_ahead - v_w.turn_idx - case when v_turn is null then 0 else 1 end;   -- clubs still ahead of this one
    raise exception '%', 'It is ' || coalesce('the ' || v_club || case when right(v_club, 1) = 's' then '''' else '''s' end, 'another club''s')
      || ' turn on ' || v_name
      || case when v_ahead = 0 then '. Your club is next in the waiver order, unless that club claims first.'
              else '. Your club''s turn comes after ' || v_ahead::text || ' more club' || case when v_ahead = 1 then '' else 's' end
                   || ' in the waiver order, unless one of them claims first.' end$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.34c: market_claim anchor found % times', n; end if;
  execute replace(v_def, a, b);
  if position(b in pg_get_functiondef('public.market_claim(uuid,uuid)'::regprocedure)) = 0 then raise exception 'v5.34c check: market_claim'; end if;
  if position('j.pct, j.n = 0, case when j.n = 0' in pg_get_functiondef('public.waiver_priority(uuid)'::regprocedure)) = 0 then raise exception 'v5.34c check: waiver_priority'; end if;
end $patch$;

/* REHEARSAL (2026-12-11 ~11:15 PM ET): run inside the v5.34 end-to-end check (one transaction, ended by an uncaught raise,
   rolled back). With two STL finals (STL 4 of 4 points, NYI 0 of 4, six clubs without games) the order read NYI first and
   STL last of the unclaimed, NYI's claim moved it to the back, and the out-of-turn refusal read "It is the Islanders' turn
   on <player>. Your club is next in the waiver order, unless that club claims first." Applied as migration
   v534c_waiver_order_tie; tools/sql/grant-audit.sql returned zero rows. */
