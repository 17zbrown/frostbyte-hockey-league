-- Rehearsal for sql/2026-12-16-office-removal-pool-v562.sql. The main session runs it on production as ONE execute_sql
-- call: one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2).
-- Agents never run it. Nothing in it is caught. The roster removal it makes, its bells, the club notice (club_notify, whose
-- Discord post is a pg_net request: transactional, so it is never sent), the archive row and the wire row are all written
-- inside the transaction and roll back with it.
--
-- The record's text from "do $patch$" to the end of "do $chk$" is carried below byte for byte between the markers
-- (tools/s2-stale-wording-v562.test.cjs pins it).
--
-- C a commissioner; P a Colorado forward who holds no seat (Colorado carries 9 forwards on 2026-12-16 against the minimum
-- of 6, so the Rule S2.4 draw does not fire). After the record:
--   T1 C removes P through the API's role and claims: the roster spot is gone.
--   T2 P's bell reads "You are in the training camp pool" / "The league office removed you from <club>. You are now in the
--      training camp pool (Rule S2.5).", links manager/freeagents (the S2 site's #/camp), and no free-agent bell was written.
--   T3 the wire row reads "League office removed <b>P</b> from <club>; they are now in the training camp pool (Rule S2.5)",
--      and no Season 2 wire row says "free agent".
--   T4 P is in the training camp pool (market_pool), their sign-up pending.
-- The closing raise reports each tag (P's gamertag replaced by <tag>) and the patched function's md5.
-- ---- record text begins ----
do $patch$
declare
  v_fn constant regprocedure := 'public.admin_remove_from_roster(uuid,uuid)';
  v_a text[] := array[
$q$  perform public.create_notification(p_profile, 'waive', 'You are a free agent',
    'The league office removed you from '||coalesce(v_club, 'your club')||'. You are a free agent'
      /* v4.17b: once signings have closed, no club may sign the player this season except as a replacement (Rule 2.4) */
      ||case when public.fa_moves_closed(v_season.id)
             then ', but signings have closed for the season, so no club may sign you this season except as a replacement signing (Rule 2.4).'
             else ': any club may sign you, at the salary you were earning (Rule 2.2).' end,
    'manager', 'freeagents');$q$,
$q$      || coalesce(' from ' || v_club, '') || '; they are a free agent (Rule 2.2)');$q$];
  v_b text[] := array[
$q$  /* v5.61: a season the Season 2 market runs has no free agents and no signings (Rule S2.5): the player the league office
     removes holds no roster spot and their sign-up is pending again, so they are in the training camp pool (market_pool).
     The free-agent notice stays, unchanged, for a season the market does not run */
  if public.market_on(v_season.id) then
    perform public.create_notification(p_profile, 'waive', 'You are in the training camp pool',
      'The league office removed you from '||coalesce(v_club, 'your club')||'. You are now in the training camp pool (Rule S2.5).',
      'manager', 'freeagents');
  else
  perform public.create_notification(p_profile, 'waive', 'You are a free agent',
    'The league office removed you from '||coalesce(v_club, 'your club')||'. You are a free agent'
      /* v4.17b: once signings have closed, no club may sign the player this season except as a replacement (Rule 2.4) */
      ||case when public.fa_moves_closed(v_season.id)
             then ', but signings have closed for the season, so no club may sign you this season except as a replacement signing (Rule 2.4).'
             else ': any club may sign you, at the salary you were earning (Rule 2.2).' end,
    'manager', 'freeagents');
  end if;$q$,
$q$      || coalesce(' from ' || v_club, '')
      /* v5.61: the training camp pool in a market season, as the notice above says */
      || case when public.market_on(v_season.id) then '; they are now in the training camp pool (Rule S2.5)'
              else '; they are a free agent (Rule 2.2)' end);$q$];
  v_def text; v_n int; i int;
begin
  for i in 1 .. 2 loop
    v_def := pg_get_functiondef(v_fn);
    v_n := (length(v_def) - length(replace(v_def, v_a[i], ''))) / length(v_a[i]);
    if v_n <> 1 then raise exception 'v5.61 admin_remove_from_roster patch %: anchor found % times', i, v_n; end if;
    execute replace(v_def, v_a[i], v_b[i]);
  end loop;
end $patch$;

-- self-checks: both patches in, the free-agent words kept exactly once for a season without the market, and the
-- function's rights, settings and grants as they were
do $chk$
declare
  v_fn constant regprocedure := 'public.admin_remove_from_roster(uuid,uuid)';
  d text := pg_get_functiondef('public.admin_remove_from_roster(uuid,uuid)'::regprocedure);
  cnt int;
  p record;
begin
  select pr.prosecdef, pr.proconfig, pr.proacl::text as acl into p from pg_proc pr where pr.oid = v_fn;
  cnt := (length(d) - length(replace(d, 'public.market_on(v_season.id)', ''))) / length('public.market_on(v_season.id)');
  if cnt <> 2 then raise exception 'v5.61 check: market_on read % times, expected 2 (notice and wire)', cnt; end if;
  if position($t$'You are in the training camp pool',$t$ in d) = 0
     or position($t$'. You are now in the training camp pool (Rule S2.5).'$t$ in d) = 0
     or position($t$'; they are now in the training camp pool (Rule S2.5)'$t$ in d) = 0 then
    raise exception 'v5.61 check: the training camp pool words are missing';
  end if;
  if (length(d) - length(replace(d, $t$'; they are a free agent (Rule 2.2)'$t$, ''))) / length($t$'; they are a free agent (Rule 2.2)'$t$) <> 1
     or (length(d) - length(replace(d, $t$': any club may sign you, at the salary you were earning (Rule 2.2).'$t$, ''))) / length($t$': any club may sign you, at the salary you were earning (Rule 2.2).'$t$) <> 1 then
    raise exception 'v5.61 check: the free-agent words for a season without the market are not there exactly once';
  end if;
  if not p.prosecdef or p.proconfig is distinct from array['search_path=public']
     or p.acl is distinct from '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}' then
    raise exception 'v5.61 check: rights, settings or grants changed (definer %, config %, acl %)', p.prosecdef, p.proconfig, p.acl;
  end if;
end $chk$;
-- ---- record text ends ----
do $probe$
declare
  s uuid := (select se.id from public.seasons se where se.number = 2);
  c uuid; p uuid; col uuid; v_club text; v_tag text; v_clean text; r text; spot_left int;
  bell_new int; bell_old int; n_body text; n_link text; wire_ok int; wire_fa int; in_pool boolean; reg text; out jsonb;
begin
  select pr.id into c from public.profiles pr where pr.role = 'commissioner' and not coalesce(pr.banned, false) order by pr.id limit 1;
  select t.id, coalesce(t.name, t.code) into col, v_club from public.teams t where t.code = 'COL';
  select rs.profile_id into p from public.roster_spots rs join public.teams t on t.id = rs.team_id
   where rs.season_id = s and rs.team_id = col and rs.status = 'active' and public.pos_group(rs.position) = 'F'
     and rs.profile_id is distinct from t.owner_profile_id and rs.profile_id is distinct from t.gm_profile_id
     and rs.profile_id is distinct from t.agm_profile_id
   order by rs.profile_id limit 1;
  if s is null or c is null or col is null or p is null then
    raise exception 'rehearsal setup: a subject was not found (season %, commissioner %, club %, player %)', s, c, col, p;
  end if;
  if not public.market_on(s) then raise exception 'rehearsal setup: Season 2 is not a market season'; end if;
  select coalesce(pf.gamertag, pf.display_name, 'a player') into v_tag from public.profiles pf where pf.id = p;
  v_clean := replace(replace(v_tag, '<', ''), '>', '');

  -- T1
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.admin_remove_from_roster(p, s);
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  select count(*) into spot_left from public.roster_spots x where x.season_id = s and x.profile_id = p;
  if spot_left <> 0 then raise exception 'T1: the roster spot is still there'; end if;

  -- T2
  select count(*), max(n.body), max(n.link_view || '/' || n.link_param) into bell_new, n_body, n_link from public.notifications n
   where n.profile_id = p and n.type = 'waive' and n.title = 'You are in the training camp pool';
  select count(*) into bell_old from public.notifications n
   where n.profile_id = p and n.title = 'You are a free agent' and n.created_at >= now();
  if bell_new <> 1 or n_body is distinct from 'The league office removed you from ' || v_club || '. You are now in the training camp pool (Rule S2.5).'
     or n_link is distinct from 'manager/freeagents' or bell_old <> 0 then
    raise exception 'T2: the bell is wrong (new %, body %, link %, free-agent bells %)', bell_new, n_body, n_link, bell_old;
  end if;

  -- T3
  select count(*) into wire_ok from public.transactions w
   where w.season_id = s and w.type = 'waive'
     and w.description = 'League office removed <b>' || v_clean || '</b> from ' || v_club || '; they are now in the training camp pool (Rule S2.5)';
  select count(*) into wire_fa from public.transactions w where w.season_id = s and w.description ilike '%free agent%';
  if wire_ok <> 1 or wire_fa <> 0 then raise exception 'T3: the wire is wrong (rows %, free-agent rows %)', wire_ok, wire_fa; end if;

  -- T4
  select exists (select 1 from public.market_pool(s) mp where mp.profile_id = p) into in_pool;
  select sr.status into reg from public.season_registrations sr where sr.season_id = s and sr.profile_id = p;
  if not in_pool or reg is distinct from 'pending' then raise exception 'T4: not in the pool (in pool %, sign-up %)', in_pool, reg; end if;

  out := jsonb_build_object(
    'T1', 'C removed <tag> from ' || v_club || ', the door returned ' || case when r = v_tag then '<tag>' else coalesce(r, 'null') end || ', spots left ' || spot_left,
    'T2', 'bell "You are in the training camp pool" / "' || n_body || '" (' || n_link || '), free-agent bells ' || bell_old,
    'T3', 'wire "League office removed <b><tag></b> from ' || v_club || '; they are now in the training camp pool (Rule S2.5)" x' || wire_ok || ', free-agent rows ' || wire_fa,
    'T4', 'in the pool ' || in_pool || ', sign-up ' || reg,
    'md5', (select md5(pr.prosrc) from pg_proc pr where pr.oid = 'public.admin_remove_from_roster(uuid,uuid)'::regprocedure));
  raise exception 'REHEARSAL OK: %', out::text;
end $probe$;
