-- v5.85 rehearsal probe: run in ONE execute_sql call right after the body of
-- sql/2026-12-17-tc-request-asked-count-v585.sql (its own do $chk$ block runs first). It ends in an UNCAUGHT raise, so the
-- call fails with 'REHEARSAL OK: ...' and everything rolls back: the columns, the functions, the trigger, the probe's rows,
-- and the staff alert posts its insert and acceptance queue (pg_net is transactional, so nothing reaches Discord). No
-- exception handler anywhere. It writes the table straight, as postgres, as the v5.72 probe did: the trigger fires on any
-- insert, whichever door makes it. The body's ALTER holds ACCESS EXCLUSIVE on market_pool_requests until the closing raise,
-- so the probe is quick and says how long it took.
--   A  public.available_for_game against the site's reading, written out here as public.availability_unanswered writes it,
--      for every active rostered player of the current season and every game of their club in a week that has any answer:
--      no difference allowed. How many answers the v3.65 reading would have read differently is counted for the record.
--   B  a request inserted for an open game, with 99 supplied for both counts, records what the probe counts on its own: the
--      club's eligible rostered players (an active spot, not a camp squad, not suspended, not banned) and those of them who
--      said Available, read the site's way
--   C  the same request again, through the door's ON CONFLICT ... DO NOTHING, inserts nothing and leaves the counts
--   D  an update naming the counts keeps them as they were taken
--   E  the player accepting (a status update) keeps them
--   F  a staff member reads them through public.market_pool_request_counts; an id that names no request returns no row
--   G  a member who is neither staff nor a commissioner fails the read's gate (the same two functions it calls), anon cannot
--      execute it, and no API role can select the two columns
do $probe$
declare
  v_t0 timestamptz := clock_timestamp(); v_s uuid := public.current_season_id();
  v_pairs int; v_yes int; v_diff int; v_old int; v_g record; v_p1 uuid; v_id uuid; v_id2 uuid;
  v_ea int; v_ee int; v_a int; v_e int; v_n int; v_staff uuid; v_mem uuid; v_gate boolean;
begin
  /* A */
  with wk as (
    select g.id, g.home_team_id, g.away_team_id,
           case coalesce(g.stage, 'regular') when 'preseason' then 'pre' when 'playoff' then 'po' else 'w' end || g.week as week_key,
           'n' || dense_rank() over (partition by coalesce(g.stage, 'regular'), g.week
                                     order by (g.scheduled_at at time zone 'America/New_York')::date) as nk
      from public.games g
     where g.season_id = v_s),
  pairs as (
    select rs.profile_id, wk.id as game_id, wk.week_key, wk.nk
      from public.roster_spots rs join wk on rs.team_id in (wk.home_team_id, wk.away_team_id)
     where rs.season_id = v_s and rs.status = 'active'
       and exists (select 1 from public.availability a where a.season_id = v_s and a.week_key = wk.week_key)),
  site as (
    select p.profile_id, p.game_id,
           coalesce(case when nullif(nullif(av.nights -> p.nk -> 'games', '{}'::jsonb), 'null'::jsonb) is not null
                         then av.nights -> p.nk -> 'games' ->> p.game_id::text
                         else av.nights -> p.nk ->> 'st' end, '') = 'yes' as yes,
           exists (select 1 from jsonb_each(coalesce(av.nights, '{}'::jsonb)) n
                    where jsonb_typeof(n.value) = 'object' and n.value -> 'games' ->> p.game_id::text = 'yes') as old_yes
      from pairs p
      left join public.availability av on av.season_id = v_s and av.profile_id = p.profile_id and av.week_key = p.week_key)
  select count(*), count(*) filter (where s.yes),
         count(*) filter (where s.yes is distinct from public.available_for_game(s.profile_id, s.game_id)),
         count(*) filter (where s.yes is distinct from s.old_yes)
    into v_pairs, v_yes, v_diff, v_old
    from site s;
  if v_pairs = 0 or v_yes = 0 then raise exception 'A FAIL: nothing to compare (% pairs, % of them yes)', v_pairs, v_yes; end if;
  if v_diff <> 0 then raise exception 'A FAIL: available_for_game read % of % answers differently from the site', v_diff, v_pairs; end if;

  /* B: of the open regular-season games of the coming week (a short list, so the probe stays quick under the lock), the
     first whose home club has an answer of Available, else the first */
  select g.id, g.home_team_id, g.scheduled_at into v_g from public.games g
   where g.season_id = v_s and g.status = 'scheduled' and not coalesce(g.voided, false) and coalesce(g.stage, 'regular') = 'regular'
     and clock_timestamp() < public.night_lock_at(g.id) and g.scheduled_at < clock_timestamp() + interval '7 days'
   order by exists (select 1 from public.roster_spots rs where rs.season_id = v_s and rs.team_id = g.home_team_id
                      and rs.status = 'active' and public.available_for_game(rs.profile_id, g.id)) desc, g.scheduled_at
   limit 1;
  if v_g.id is null then raise exception 'B FAIL: no open game to rehearse on'; end if;
  select r.profile_id into v_p1 from public.season_registrations r
   where r.season_id = v_s
     and not exists (select 1 from public.roster_spots rs where rs.season_id = v_s and rs.profile_id = r.profile_id)
     and not exists (select 1 from public.market_pool_requests q where q.game_id = v_g.id and q.profile_id = r.profile_id
                      and q.status in ('pending', 'accepted'))
   order by r.created_at limit 1;
  if v_p1 is null then raise exception 'B FAIL: no pool player to rehearse with'; end if;
  /* the probe's own count: the roster written out, each answer read the site's way */
  with nk as (
    select 'n' || (select count(distinct (x.scheduled_at at time zone 'America/New_York')::date) from public.games x
                    where x.season_id = g.season_id and x.week = g.week and coalesce(x.stage, 'regular') = coalesce(g.stage, 'regular')
                      and (x.scheduled_at at time zone 'America/New_York')::date <= (g.scheduled_at at time zone 'America/New_York')::date) as k,
           'w' || g.week as week_key
      from public.games g where g.id = v_g.id)
  select count(*),
         count(*) filter (where coalesce(case when nullif(nullif(av.nights -> nk.k -> 'games', '{}'::jsonb), 'null'::jsonb) is not null
                                              then av.nights -> nk.k -> 'games' ->> v_g.id::text
                                              else av.nights -> nk.k ->> 'st' end, '') = 'yes')
    into v_ee, v_ea
    from public.roster_spots rs cross join nk
    left join public.availability av on av.season_id = v_s and av.profile_id = rs.profile_id and av.week_key = nk.week_key
   where rs.season_id = v_s and rs.team_id = v_g.home_team_id and rs.status = 'active' and rs.squad is distinct from 'tc'
     and not public.is_suspended(rs.profile_id) and not public.is_banned(rs.profile_id);
  insert into public.market_pool_requests (season_id, game_id, team_id, profile_id, game_at, requested_by, asked_available, asked_eligible)
    values (v_s, v_g.id, v_g.home_team_id, v_p1, v_g.scheduled_at, v_p1, 99, 99)
    returning id, asked_available, asked_eligible into v_id, v_a, v_e;
  if v_a is distinct from v_ea or v_e is distinct from v_ee then
    raise exception 'B FAIL: the request recorded % of %, the probe counted % of %', v_a, v_e, v_ea, v_ee;
  end if;

  /* C */
  insert into public.market_pool_requests (season_id, game_id, team_id, profile_id, game_at, requested_by)
    values (v_s, v_g.id, v_g.home_team_id, v_p1, v_g.scheduled_at, v_p1)
    on conflict (game_id, team_id, profile_id) where status in ('pending', 'accepted') do nothing
    returning id into v_id2;
  select count(*) into v_n from public.market_pool_requests q
   where q.game_id = v_g.id and q.team_id = v_g.home_team_id and q.profile_id = v_p1;
  if v_id2 is not null or v_n <> 1 then raise exception 'C FAIL: a repeated request inserted a row (% rows now)', v_n; end if;

  /* D */
  update public.market_pool_requests set asked_available = 0, asked_eligible = 0 where id = v_id;
  select q.asked_available, q.asked_eligible into v_a, v_e from public.market_pool_requests q where q.id = v_id;
  if v_a is distinct from v_ea or v_e is distinct from v_ee then raise exception 'D FAIL: an update changed the counts to % of %', v_a, v_e; end if;

  /* E */
  update public.market_pool_requests set status = 'accepted', answered_at = clock_timestamp() where id = v_id;
  select q.asked_available, q.asked_eligible into v_a, v_e from public.market_pool_requests q where q.id = v_id;
  if v_a is distinct from v_ea or v_e is distinct from v_ee then raise exception 'E FAIL: an acceptance changed the counts to % of %', v_a, v_e; end if;

  /* F */
  select p.id into v_staff from public.profiles p
   where p.role = 'staff' and not p.banned and not public.is_staff_suspended(p.id) order by p.id limit 1;
  if v_staff is null then raise exception 'F FAIL: no staff member to read as'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*), max(c.asked_available), max(c.asked_eligible) into v_n, v_a, v_e
    from public.market_pool_request_counts(array[v_id, gen_random_uuid()]) c;
  execute 'reset role';
  if v_n <> 1 or v_a is distinct from v_ea or v_e is distinct from v_ee then
    raise exception 'F FAIL: the staff read returned % row(s), % of %', v_n, v_a, v_e;
  end if;

  /* G */
  select p.id into v_mem from public.profiles p
   where coalesce(p.role, 'member') not in ('staff', 'commissioner') and not coalesce(p.banned, false) order by p.id limit 1;
  if v_mem is null then raise exception 'G FAIL: no member to read as'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mem, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_gate := public.is_staff() or public.is_commissioner();
  execute 'reset role';
  if v_gate then raise exception 'G FAIL: a member who is neither staff nor a commissioner passes the gate'; end if;
  if has_function_privilege('anon', 'public.market_pool_request_counts(uuid[])', 'execute')
     or has_column_privilege('authenticated', 'public.market_pool_requests', 'asked_available', 'select')
     or has_column_privilege('anon', 'public.market_pool_requests', 'asked_eligible', 'select') then
    raise exception 'G FAIL: anon can run the read, or an API role can select the counts';
  end if;

  -- ninth review: the verdict names no club, since the record that quotes it is public (as rehearsed it named the home club)
  raise exception 'REHEARSAL OK: A % answers of % rostered players'' club games compared (% of them Available), 0 read differently from the site, % would have under v3.65; B a home game recorded % of % (the probe counted % of %), the 99s supplied replaced; C a repeated request inserted 0 rows; D an update naming the counts kept % of %; E the acceptance kept them; F the staff read returned 1 row (% of %) and none for an unknown id; G a member fails the gate, anon cannot run the read, no API role selects the counts; the probe took % ms',
    v_pairs, (select count(distinct rs.profile_id) from public.roster_spots rs where rs.season_id = v_s and rs.status = 'active'), v_yes, v_old,
    v_ea, v_ee, v_ea, v_ee, v_ea, v_ee, v_ea, v_ee,
    round(extract(epoch from clock_timestamp() - v_t0) * 1000);
end $probe$;
