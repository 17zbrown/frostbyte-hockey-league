-- v5.84 (2026-12-17): Rule 9.3 award eligibility reads Rule 8.3 in full.
-- Numbering: built and rehearsed as v5.84, shipped as v6.05 (other sessions claimed v5.85 to v5.87 as build
-- numbers, and the releases numbered v5.88 to v6.04 shipped first). The comments and errors below keep v5.84;
-- the migration keeps its name, v584c_award_eligible_deadline.
-- Commissioner, 2026-12-17, Q8 (a): "Rule 9.3 stands and the database is corrected" (approved as "Approve all (a)").
-- Why: Rule 9.3 gives an individual award or a statistical title only to "a player who is playoff-eligible under Rule
-- 8.3". Rule 8.3 asks for the games-played floor, a place on the club's roster at the movement deadline (Rule 2.4) and
-- no suspension, and makes a goaltender a commissioner assigns after the deadline playoff-eligible notwithstanding the
-- floor (kept by Q5 (a)). public.award_eligible (v3.60, v3.94, v4.61) read only the floor and season-length
-- suspensions: a training camp pool player who reached the floor at their group through nightly requests counted as
-- eligible, and the exempt goaltender below the floor did not. No function said "on a roster at the deadline", and
-- the playoff lineup gate does not read the clause either: set_game_lineup's playoff branch and
-- check_playoff_violations read only player_playoff_floor, playoff_eligibility_gp and _playoff_floor_exempt, while a
-- commissioner may still seat a player after the deadline (office_assign_player calls the deadline "Not binding" for
-- the league office; Rule S2.4). Such a player, once at their prorated floor, can be dressed in a playoff game, and
-- after this record award_eligible answers false for them (adversarial review, 2026-12-17, findings F1 and F2).
-- What: public._rostered_at_deadline (new, private) is the one text of that clause, at public.fa_moves_close_at, the
-- instant public._playoff_floor_exempt reads. public.award_eligible becomes (the floor and on a roster at the deadline)
-- or the exempt goaltender, and no season-length suspension; its signature and SECURITY DEFINER stay, its search_path is
-- now '', and PUBLIC loses the EXECUTE it has held since v3.60 (sql/2026-09-28-awards-v360.sql granted the three API
-- roles and revoked nothing), as a SECURITY DEFINER function must; anon, authenticated and service_role keep their own
-- grants, which CREATE OR REPLACE keeps (check of the rebase onto v6.01, 2026-12-22, finding F2).
-- public.playoff_eligibility_board, the set-based twin that statistical_title_board reads, gets two anchored patches so
-- its eligible column matches. Untouched: the callers, whose
-- answers follow these two. Directly: _award_leaders and awards_board (the v5.88 Awards desk) call award_eligible, and
-- statistical_title_board reads the board. Through them: statistical_titles (any visitor may call it) and
-- file_statistical_titles, which trg_playoff_clinches runs to file the titles into public.awards and public.news;
-- _finalize_season_award, finalize_season_award (the Control Center's Finalize award) and close_season_awards (the
-- awards-close cron); and the Awards desk's _awards_cands, awards_desk, award_pick and award_publish (adversarial check,
-- 2026-12-17 evening (Eastern), finding F2: the list named the direct callers and two of the rest). Also untouched:
-- the rulebook (Rules 9.3 and 8.3 already say this) and the playoff lineup gate (set_game_lineup,
-- check_playoff_violations).
-- shortcut: the playoff lineup gate does not read Rule 8.3's roster-at-deadline clause, so a player the league office
--   seats after the movement deadline can be dressed in a playoff game once at their prorated floor; patch both
--   functions with public._rostered_at_deadline before Season 2's first playoff lineup (its movement deadline is
--   2027-01-23 05:00 UTC, midnight Eastern at the end of January 22, and its regular season ends February 5, 2027 at
--   11:59 PM ET).
-- Season 1: unchanged (self-checks below; rehearsal R8). Season 2: no answer changes today (no one has reached the
-- floor). Until the deadline the clause reads the roster as it stands, so a player at the floor who is on no roster (the
-- training camp pool, or removed before the deadline) is not eligible and is left out of the statistical title race
-- (statistical_title_board); once the deadline passes, a player removed after it stays eligible and a skater seated
-- after it does not.
-- Rehearsal: sql/2026-12-17-award-eligible-deadline-v605.rehearsal.sql; its result is recorded at the end of this record.

do $pre$
begin
  if md5((select p.prosrc from pg_proc p where p.oid = 'public.award_eligible(uuid,uuid)'::regprocedure)) <> 'bb136638edd366f84ce38c8bbad634ca' then
    raise exception 'v5.84: award_eligible is not the v4.61 text this record replaces (sql/2026-11-24-s2-playoff-rules-v461.sql)';
  end if;
  if to_regprocedure('public._rostered_at_deadline(uuid,uuid)') is not null then
    raise exception 'v5.84: public._rostered_at_deadline already exists';
  end if;
end $pre$;

-- before: the old award_eligible for every player a season ranks or has rostered, and Season 1's title board
create temp table _v584_before on commit drop as
  select s.id season_id, s.number, x.profile_id, public.award_eligible(s.id, x.profile_id) award
    from public.seasons s
   cross join lateral (select e.profile_id from public.playoff_eligibility_board(s.id) e
                       union select rs.profile_id from public.roster_spots rs where rs.season_id = s.id
                       union select r.profile_id from public.roster_spot_removals r where r.season_id = s.id) x;
create temp table _v584_titles on commit drop as
  select md5(string_agg(to_jsonb(t)::text, '|' order by to_jsonb(t)::text)) h
    from public.statistical_title_board((select s.id from public.seasons s where s.number = 1), 1000) t;

create function public._rostered_at_deadline(p_season uuid, p_profile uuid)
 returns boolean
 language sql
 stable
 set search_path to ''
as $function$
  /* v5.84 (commissioner, 2026-12-17, Q8 (a): "Rule 9.3 stands and the database is corrected"): was the player on a
     club's roster at the movement deadline (Rule 8.3, Rule 2.4)? The ONE text of that clause: Rule 9.3 award eligibility
     (public.award_eligible) calls it and public.playoff_eligibility_board restates it set-based; change them together.
     The instant is public.fa_moves_close_at, the one public._playoff_floor_exempt reads, so every spot is either on the
     roster at the deadline or seated after it. Yes when this season's spot was made at or before it, or an archived spot
     (public.roster_spot_removals) was made at or before it and removed after it: a player removed after the deadline was
     on the roster at it. Before the deadline it is the roster as it stands. A trade keeps the spot and its date
     (public.move_player), and so does a spot passed to a merged account; an undone removal makes a new spot
     (public.reinstate_roster_spot), which past the deadline is a signing in effect (v3.98, v4.17). Any club and any squad
     (Season 1's training camp squad 'tc' included, as the floor has always read them): an award belongs to the player,
     not the club. Private: no client grant. */
  with d as (select coalesce(public.fa_moves_close_at(p_season), 'infinity'::timestamptz) dl)
  select exists (select 1 from public.roster_spots rs, d
                  where rs.season_id = p_season and rs.profile_id = p_profile and rs.created_at <= d.dl)
      or exists (select 1 from public.roster_spot_removals r, d
                  where r.season_id = p_season and r.profile_id = p_profile
                    and r.spot_created_at <= d.dl and r.removed_at > d.dl)
$function$;
revoke all on function public._rostered_at_deadline(uuid, uuid) from public, anon, authenticated;

create or replace function public.award_eligible(p_season uuid, p_profile uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  /* Rule 9.3 (v3.60): playoff eligible (the season's games-played floor, Rule 8.3) and not serving a
     season-length suspension */
  /* v4.61: the games toward the floor are public.playoff_eligibility_gp: regular_gp in Season 1, and from Season 2 on only
     the games at the player's registered position group (commissioner, 2026-11-24) */
  /* v5.84 (commissioner, 2026-12-17, Q8 (a): "Rule 9.3 stands and the database is corrected"): playoff-eligible under
     Rule 8.3 in full, not the floor alone. Either the floor AND a place on a club's roster at the movement deadline
     (public._rostered_at_deadline), so a training camp pool player who reaches the floor through nightly requests is
     not eligible; or a goaltender a commissioner seated after the deadline (public._playoff_floor_exempt: Rule 8.3 makes
     them "playoff-eligible notwithstanding the floor", kept by Q5 (a)). A statistical title still needs Rule 9.2's
     floor at the title's position (public.statistical_title_board). search_path is now '' (every name was already
     qualified); the signature and SECURITY DEFINER are unchanged, and PUBLIC no longer holds EXECUTE (anon,
     authenticated and service_role keep theirs). The set-based twin is
     public.playoff_eligibility_board (eligible): change them together. */
  select ((public.playoff_eligibility_gp(p_season, p_profile) >= public.player_playoff_floor(p_season, p_profile)   -- v3.94: prorated
           and public._rostered_at_deadline(p_season, p_profile))
          or exists (select 1 from public.roster_spots rs where rs.season_id = p_season and rs.profile_id = p_profile
                       and public._playoff_floor_exempt(p_season, rs.team_id, p_profile)))
     and not exists (select 1 from public.suspensions s where s.profile_id = p_profile and s.status = 'active'
                       and s.mode = 'seasons' and s.until_season >= (select number from public.seasons where id = p_season))
$function$;
-- v5.84 (check of the rebase onto v6.01, 2026-12-22, finding F2): PUBLIC has held EXECUTE on award_eligible since
-- v3.60; a SECURITY DEFINER function revokes it, and the three API roles keep their own grants (the self-checks)
revoke execute on function public.award_eligible(uuid, uuid) from public;

do $p$
declare v_def text; a text; b text; n int;
begin
  -- public.playoff_eligibility_board: the deadline once in se, then eligible as award_eligible now reads it
  v_def := pg_get_functiondef('public.playoff_eligibility_board(uuid)'::regprocedure);
  a := $a$           public.market_on(p_season) mk),
$a$;
  b := $b$           public.market_on(p_season) mk,
           -- v5.84: the movement deadline, the instant public._rostered_at_deadline and public._playoff_floor_exempt read
           coalesce(public.fa_moves_close_at(p_season), 'infinity'::timestamptz) dl),
$b$;
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.84 awards: the board se anchor matched % times, expected exactly 1', n; end if;
  v_def := replace(v_def, a, b);

  a := $a$         p.n + coalesce(cr.g, 0) >= f.fl
         and not exists (select 1 from public.suspensions s where s.profile_id = p.profile_id and s.status = 'active'
$a$;
  b := $b$         /* v5.84 (commissioner, 2026-12-17, Q8 (a): "Rule 9.3 stands and the database is corrected"): eligible is the
            twin of public.award_eligible as corrected: the floor and a place on a club's roster at the movement deadline
            (a spot made by se.dl, current, or archived and removed after it: public._rostered_at_deadline), or a goaltender
            seated after the deadline (public._playoff_floor_exempt), and no season-length suspension.
            shortcut: two texts of the deadline rule (public._rostered_at_deadline and this twin), until award_eligible
            reads this board or the board can call the helper without a cost per player. Change them together. */
         ((p.n + coalesce(cr.g, 0) >= f.fl
           and (exists (select 1 from public.roster_spots rs where rs.season_id = p_season and rs.profile_id = p.profile_id
                          and rs.created_at <= se.dl)
                or exists (select 1 from public.roster_spot_removals r where r.season_id = p_season and r.profile_id = p.profile_id
                             and r.spot_created_at <= se.dl and r.removed_at > se.dl)))
          or exists (select 1 from public.roster_spots rs where rs.season_id = p_season and rs.profile_id = p.profile_id
                       and rs.position = 'G' and rs.created_at > se.dl))
         and not exists (select 1 from public.suspensions s where s.profile_id = p.profile_id and s.status = 'active'
$b$;
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.84 awards: the board eligible anchor matched % times, expected exactly 1', n; end if;
  execute replace(v_def, a, b);
end $p$;

-- self-checks: each raises when the result is wrong
do $chk$
declare v_n int; v_s1 uuid := (select s.id from public.seasons s where s.number = 1);
begin
  if not (select p.prosecdef from pg_proc p where p.oid = 'public.award_eligible(uuid,uuid)'::regprocedure) then
    raise exception 'v5.84 check: award_eligible is no longer SECURITY DEFINER';
  end if;
  if (select p.proconfig from pg_proc p where p.oid = 'public.award_eligible(uuid,uuid)'::regprocedure) is distinct from array['search_path=""']
     or (select p.proconfig from pg_proc p where p.oid = 'public._rostered_at_deadline(uuid,uuid)'::regprocedure) is distinct from array['search_path=""'] then
    raise exception 'v5.84 check: a search_path is not empty';
  end if;
  if not has_function_privilege('anon', 'public.award_eligible(uuid,uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.award_eligible(uuid,uuid)', 'EXECUTE') then
    raise exception 'v5.84 check: award_eligible lost a client grant';
  end if;
  if has_function_privilege('public', 'public.award_eligible(uuid,uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.award_eligible(uuid,uuid)', 'EXECUTE') then
    raise exception 'v5.84 check: award_eligible is still executable by PUBLIC, or service_role lost its grant';
  end if;
  if has_function_privilege('anon', 'public._rostered_at_deadline(uuid,uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._rostered_at_deadline(uuid,uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.playoff_eligibility_board(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.playoff_eligibility_board(uuid)', 'EXECUTE') then
    raise exception 'v5.84 check: _rostered_at_deadline or playoff_eligibility_board is executable by a client role';
  end if;
  select count(*) into v_n from public.seasons s cross join lateral public.playoff_eligibility_board(s.id) e
   where e.eligible is distinct from public.award_eligible(s.id, e.profile_id);
  if v_n <> 0 then raise exception 'v5.84 check: playoff_eligibility_board disagrees with award_eligible for % player(s)', v_n; end if;
  select count(*) into v_n from _v584_before b
   where b.number = 1 and b.award is distinct from public.award_eligible(b.season_id, b.profile_id);
  if v_n <> 0 then raise exception 'v5.84 check: Season 1 award eligibility changed for % player(s)', v_n; end if;
  if (select md5(string_agg(to_jsonb(t)::text, '|' order by to_jsonb(t)::text)) from public.statistical_title_board(v_s1, 1000) t)
     is distinct from (select x.h from _v584_titles x) then
    raise exception 'v5.84 check: the Season 1 title board changed';
  end if;
  select count(*) into v_n from _v584_before b
   where b.award and not public.award_eligible(b.season_id, b.profile_id) and public._rostered_at_deadline(b.season_id, b.profile_id);
  if v_n <> 0 then raise exception 'v5.84 check: % player(s) on a roster at the deadline lost award eligibility', v_n; end if;
  select count(*) into v_n from _v584_before b
   where not b.award and public.award_eligible(b.season_id, b.profile_id)
     and not exists (select 1 from public.roster_spots rs where rs.season_id = b.season_id and rs.profile_id = b.profile_id
                       and public._playoff_floor_exempt(b.season_id, rs.team_id, b.profile_id));
  if v_n <> 0 then raise exception 'v5.84 check: % player(s) gained award eligibility without the goaltender exemption', v_n; end if;
end $chk$;

-- Rehearsed again on production on 2026-12-22 at 19:22 UTC, after the rebase onto v6.01 and with the revoke of PUBLIC's
-- EXECUTE (finding F2 of that day's check; the first rehearsal of the day, at 16:10 UTC, gave R1 to R8 the same): the
-- .rehearsal.sql beside this record, one transaction on the live database rolled back by its closing raise, with this
-- record's statements unchanged (its setup's trial deadline was moved to fit that day's rosters; the rehearsal's header
-- says why).
--   Result: REHEARSAL v5.84 (rolled back): R1 before=t after=f rostered=f gp=12 floor=12; R2 before=t after=t
--   rostered=t gp=10 floor=10; R3 before=t after=f rostered=f gp=10 floor=10; R4 before=f after=t rostered=f gp=4
--   floor=10; R5 before=t after=t rostered=t gp=12 floor=12; R6 before=f after=f rostered=f gp=12 floor=12;
--   R7 ok; R8 Season 1 board 179, eligible 91, player awards still eligible 8 of 8.
--   R9 PUBLIC executes award_eligible before=t after=f; anon, authenticated and service_role still do.
--   R1, a training camp pool player at the floor, loses award eligibility; R2, a skater on a roster at the deadline,
--   keeps it; R3, a skater seated after the deadline, loses it; R4, a goaltender seated after it, gains it
--   notwithstanding the floor; R5, a player removed after the deadline, keeps it; R6, serving a season-length
--   suspension, has it neither before nor after. The board's eligible column agreed with award_eligible for every
--   player of both seasons and for the probes; a signed-out visitor still reads award_eligible and can execute neither
--   the helper nor the board; Season 1's eligibility and its title board are unchanged (the self-checks). Afterwards: no
--   helper, award_eligible's text and the board's definition unchanged (md5 d18cc15e2cf5f90d3ee14c4c090d90ac, v5.99's),
--   no rehearsal credits, and Season 2's deadline 2027-01-23 05:00 UTC: nothing stuck. R9, PUBLIC executed award_eligible
--   before the record and does not after it, while anon, authenticated and service_role keep their own grants (and a
--   signed-out visitor still reads it, R7).
--
-- Applied as migration v584c_award_eligible_deadline on 2026-12-22 at 19:32:12 UTC, after the rebase onto v6.03; read
-- back at 19:34 UTC: PUBLIC no longer holds EXECUTE on award_eligible (anon, authenticated and service_role do), no
-- client role can execute _rostered_at_deadline, the board agrees with award_eligible for every player of both seasons,
-- and Season 1's board still has 91 of its 179 players eligible.
-- tools/sql/grant-audit.sql returned, before and after, only the two rows v5.85 left, both column-not-granted for
-- market_pool_requests.asked_available and asked_eligible: v5.85's counts, private on purpose.
