-- v5.84 rehearsal of sql/2026-12-17-award-eligible-deadline-v605.sql. One transaction on the live database, rolled back
-- by the closing raise; no exception handler anywhere (a caught error would commit what came before). Send it as ONE
-- execute_sql call, off game hours. Setup moves Season 2's deadline (fa_moves_closed_at) to one second before the
-- earlier of its latest skater spot with no archived spot and its latest goaltender spot, so that skater and that
-- goaltender are seated after it while the draft-day spots and a player removed after it were on the roster at it (on
-- 2026-12-17 the rule was one second before the latest skater spot, with the 2026-12-17 goaltender and the two players
-- removed that day; on 2026-12-22 the latest skater spot was a player seated again after a removal and no goaltender
-- was seated after it, so setup found no R3 and no R4 and raised before the record ran);
-- season_playoff_floor_trg keeps the floor at twelve and
-- live_mark_seasons_upd marks the pulse, both rolled back. It gives the probe players gp_credits up to their floor
-- (playoff_eligibility_gp adds them; 1 to 82 games), reads the old award_eligible, runs the record unchanged, then the
-- probes. No table DDL, so nothing holds a lock s2_league waits on (TRAP 12-17).
create temp table _v584_reh (tag text primary key, profile_id uuid, before boolean) on commit drop;
do $setup$
declare v_s2 uuid := (select s.id from public.seasons s where s.number = 2);
        v_t timestamptz;
begin
  select least((select max(rs.created_at) from public.roster_spots rs
                 where rs.season_id = v_s2 and rs.position <> 'G'
                   and not exists (select 1 from public.roster_spot_removals r
                                    where r.season_id = v_s2 and r.profile_id = rs.profile_id)),
               (select max(rs.created_at) from public.roster_spots rs where rs.season_id = v_s2 and rs.position = 'G'))
         - interval '1 second' into v_t;
  update public.seasons set fa_moves_closed_at = v_t where id = v_s2;
  -- R9's before: whether PUBLIC executes award_eligible today (it has since v3.60); kept as text for the probe
  perform set_config('v584.pub_before', has_function_privilege('public', 'public.award_eligible(uuid,uuid)', 'EXECUTE')::text, true);
  if public.fa_moves_close_at(v_s2) is distinct from v_t then raise exception 'setup: the Season 2 deadline did not move'; end if;
  insert into _v584_reh (tag, profile_id) values
    -- R1: a training camp pool player: a final line at their group this season, no spot, no archived spot, no season-length suspension
    ('R1', (select gs.profile_id from public.game_stats gs join public.games g on g.id = gs.game_id
             where g.season_id = v_s2 and g.status = 'final' and gs.profile_id is not null
               and not exists (select 1 from public.roster_spots rs where rs.season_id = v_s2 and rs.profile_id = gs.profile_id)
               and not exists (select 1 from public.roster_spot_removals r where r.season_id = v_s2 and r.profile_id = gs.profile_id)
               and not exists (select 1 from public.suspensions su where su.profile_id = gs.profile_id and su.status = 'active'
                                 and su.mode = 'seasons' and su.until_season >= 2)
               and public.playoff_eligibility_gp(v_s2, gs.profile_id) >= 1
             limit 1)),
    -- R2: a skater on a roster at the deadline (a draft-day spot) with a line this season, so the twin answers too
    ('R2', (select rs.profile_id from public.roster_spots rs
             where rs.season_id = v_s2 and rs.position <> 'G' and rs.created_at <= v_t
               and exists (select 1 from public.game_stats gs join public.games g on g.id = gs.game_id
                            where g.season_id = v_s2 and g.status = 'final' and gs.profile_id = rs.profile_id)
               and not exists (select 1 from public.suspensions su where su.profile_id = rs.profile_id and su.status = 'active'
                                 and su.mode = 'seasons' and su.until_season >= 2)
             limit 1)),
    -- R3: the skater seated after the deadline, with no archived spot
    ('R3', (select rs.profile_id from public.roster_spots rs
             where rs.season_id = v_s2 and rs.position <> 'G' and rs.created_at > v_t
               and not exists (select 1 from public.roster_spot_removals r where r.season_id = v_s2 and r.profile_id = rs.profile_id)
             limit 1)),
    -- R4: a goaltender seated after the deadline, below the floor (no credits)
    ('R4', (select rs.profile_id from public.roster_spots rs
             where rs.season_id = v_s2 and rs.position = 'G' and rs.created_at > v_t
               and not exists (select 1 from public.suspensions su where su.profile_id = rs.profile_id and su.status = 'active'
                                 and su.mode = 'seasons' and su.until_season >= 2)
             limit 1)),
    -- R5: a player removed after the deadline from a spot made before it, on no roster now
    ('R5', (select r.profile_id from public.roster_spot_removals r
             where r.season_id = v_s2 and r.spot_created_at <= v_t and r.removed_at > v_t
               and not exists (select 1 from public.roster_spots rs where rs.season_id = v_s2 and rs.profile_id = r.profile_id)
               and not exists (select 1 from public.suspensions su where su.profile_id = r.profile_id and su.status = 'active'
                                 and su.mode = 'seasons' and su.until_season >= 2)
             limit 1)),
    -- R6: a player serving a season-length suspension, with an archived spot this season
    ('R6', (select su.profile_id from public.suspensions su
             where su.status = 'active' and su.mode = 'seasons' and su.until_season >= 2
               and exists (select 1 from public.roster_spot_removals r where r.season_id = v_s2 and r.profile_id = su.profile_id)
             limit 1));
  if exists (select 1 from _v584_reh h where h.profile_id is null) then
    raise exception 'setup: no probe player for %', (select string_agg(h.tag, ', ') from _v584_reh h where h.profile_id is null);
  end if;
  -- twelve games toward the floor for R1 (each probe's own floor): credits count like games (playoff_eligibility_gp)
  insert into public.gp_credits (season_id, profile_id, games, reason)
  select v_s2, h.profile_id,
         greatest(1, public.player_playoff_floor(v_s2, h.profile_id) - public.playoff_eligibility_gp(v_s2, h.profile_id)),
         'Rehearsal only (rolled back): v5.84 award eligibility probe'
    from _v584_reh h where h.tag in ('R1', 'R2', 'R3', 'R5', 'R6');
  update _v584_reh h set before = public.award_eligible(v_s2, h.profile_id);
end $setup$;


do $pre$
begin
  if md5((select p.prosrc from pg_proc p where p.oid = 'public.award_eligible(uuid,uuid)'::regprocedure)) <> 'bb136638edd366f84ce38c8bbad634ca' then
    raise exception 'v5.84: award_eligible is not the v4.61 text this record replaces (sql/2026-11-24-s2-playoff-rules-v461.sql)';
  end if;
  if to_regprocedure('public._rostered_at_deadline(uuid,uuid)') is not null then
    raise exception 'v5.84: public._rostered_at_deadline already exists';
  end if;
end $pre$;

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



do $reh$
declare v_s2 uuid := (select s.id from public.seasons s where s.number = 2);
        v_s1 uuid := (select s.id from public.seasons s where s.number = 1);
        v_r1 uuid := (select h.profile_id from _v584_reh h where h.tag = 'R1');
        v_r2 uuid := (select h.profile_id from _v584_reh h where h.tag = 'R2');
        v_a1 boolean; v_a2 boolean; v_after boolean; r record; out text := '';
begin
  for r in select h.tag, h.profile_id, h.before from _v584_reh h order by h.tag loop
    v_after := public.award_eligible(v_s2, r.profile_id);
    out := out || format(' %s before=%s after=%s rostered=%s gp=%s floor=%s;', r.tag, r.before, v_after,
             public._rostered_at_deadline(v_s2, r.profile_id), public.playoff_eligibility_gp(v_s2, r.profile_id),
             public.player_playoff_floor(v_s2, r.profile_id));
    if r.tag = 'R1' and not (r.before and not v_after) then
      raise exception 'R1 FAIL: a pool player at the floor (twelve games) must lose award eligibility:%', out; end if;
    if r.tag = 'R2' and not (r.before and v_after) then
      raise exception 'R2 FAIL: a skater on a roster at the deadline with the floor must stay eligible:%', out; end if;
    if r.tag = 'R3' and not (r.before and not v_after) then
      raise exception 'R3 FAIL: a skater seated after the deadline must lose eligibility:%', out; end if;
    if r.tag = 'R4' and not (not r.before and v_after) then
      raise exception 'R4 FAIL: a goaltender seated after the deadline is eligible notwithstanding the floor:%', out; end if;
    if r.tag = 'R5' and not (r.before and v_after and public._rostered_at_deadline(v_s2, r.profile_id)) then
      raise exception 'R5 FAIL: a player removed after the deadline was on the roster at it:%', out; end if;
    if r.tag = 'R6' and (r.before or v_after) then
      raise exception 'R6 FAIL: a season-length suspension bars the award:%', out; end if;
  end loop;
  -- the twin answers as award_eligible for the probe players on the board (R1 and R2 have lines)
  if (select count(*) from public.playoff_eligibility_board(v_s2) e join _v584_reh h on h.profile_id = e.profile_id
       where h.tag in ('R1', 'R2')) <> 2
     or exists (select 1 from public.playoff_eligibility_board(v_s2) e join _v584_reh h on h.profile_id = e.profile_id
                 where e.eligible is distinct from public.award_eligible(v_s2, e.profile_id)) then
    raise exception 'twin FAIL: the board disagrees with award_eligible for a probe player:%', out;
  end if;
  -- R7: a signed-out visitor's award_eligible still answers; the helper and the board stay closed to them
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'anon', true);
  v_a1 := public.award_eligible(v_s2, v_r1);
  v_a2 := public.award_eligible(v_s2, v_r2);
  perform set_config('role', 'none', true);
  if v_a1 is distinct from false or v_a2 is distinct from true
     or has_function_privilege('anon', 'public._rostered_at_deadline(uuid,uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.playoff_eligibility_board(uuid)', 'EXECUTE') then
    raise exception 'R7 FAIL: anon read R1 % and R2 %, want false and true, and must not execute the helper or the board:%', v_a1, v_a2, out;
  end if;
  -- R8: Season 1 unchanged (the record's self-checks raised otherwise); the counts for the record
  out := out || format(' R7 ok; R8 Season 1 board %s, eligible %s, player awards still eligible %s of %s.',
    (select count(*) from public.playoff_eligibility_board(v_s1) e),
    (select count(*) from public.playoff_eligibility_board(v_s1) e where e.eligible),
    (select count(*) from public.awards a where a.season_id = v_s1 and a.week is null and a.profile_id is not null
        and public.award_eligible(v_s1, a.profile_id)),
    (select count(*) from public.awards a where a.season_id = v_s1 and a.week is null and a.profile_id is not null));
  -- R9: PUBLIC executed award_eligible before the record and does not after it; the three API roles still do (finding F2)
  if current_setting('v584.pub_before')::boolean is not true
     or has_function_privilege('public', 'public.award_eligible(uuid,uuid)', 'EXECUTE')
     or not has_function_privilege('anon', 'public.award_eligible(uuid,uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.award_eligible(uuid,uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.award_eligible(uuid,uuid)', 'EXECUTE') then
    raise exception 'R9 FAIL: PUBLIC must lose EXECUTE on award_eligible while anon, authenticated and service_role keep it:%', out;
  end if;
  out := out || format(' R9 PUBLIC executes award_eligible before=%s after=%s; anon, authenticated and service_role still do.',
    current_setting('v584.pub_before')::boolean, has_function_privilege('public', 'public.award_eligible(uuid,uuid)', 'EXECUTE'));
  raise exception 'REHEARSAL v5.84 (rolled back):%', out;
end $reh$;