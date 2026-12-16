-- v5.62 (2026-12-16): the league office's roster removal (admin_remove_from_roster) told a Season 2 player "You are a free
-- agent: any club may sign you, at the salary you were earning (Rule 2.2)" and wrote "they are a free agent (Rule 2.2)" on
-- the transaction wire. A season run by the Season 2 market has no free agency and no signings (Rule S2.5; commissioner,
-- 2026-11-02: "Any team can pick up a player placed on waivers up to 24 hours after they have been waived", then the
-- training camp pool). The removal already puts the player there: it sets their sign-up back to pending, and market_pool
-- lists every sign-up not declined whose member holds no roster spot. Only the words were Season 1's. Found while shipping
-- v5.60 (the Staff Desk's Camp list).
--
-- Now, in a season where public.market_on() is true, the player's notice reads "You are in the training camp pool" /
-- "The league office removed you from <club>. You are now in the training camp pool (Rule S2.5)." (it opens the training
-- camp pool page: manager/freeagents is the S2 site's #/camp), and the wire line ends "; they are now in the training camp
-- pool (Rule S2.5)". A season the market does not run keeps the v4.17b free-agent words byte for byte. The removal itself,
-- the sign-up write, the grants, the definer rights and the search_path are unchanged (CREATE OR REPLACE keeps grants).
-- No Season 2 wire row says "free agent" yet (checked 2026-12-16: 0 rows), so nothing published needs correcting.
-- Nothing here posts to Discord: create_notification is the site bell, and the wire line is a transactions row.
--
-- Two anchored patches on the live definition (pg_get_functiondef), each asserted to match exactly once, then self-checks.
--
-- REHEARSAL on production, 2026-12-16 about 4:00 PM ET (puck drop 9:00 PM, no bidding live): one transaction on the live
-- database, the record's text then the probe of sql/2026-12-16-office-removal-pool-v562.rehearsal.sql, rolled back by a
-- closing raise. Both anchors were first counted read-only on the live definition (md5 220730780417b37d639ae2221b2dc05d):
-- once each. In the rehearsal a commissioner, through the API's role and claims, removed a Colorado forward who holds no seat
-- (Colorado carries 9 forwards against the minimum of 6, so no Rule S2.4 draw):
--   T1 the door returned the player's name and their Season 2 roster spot was gone;
--   T2 their bell read "You are in the training camp pool" / "The league office removed you from Avalanche. You are now in
--      the training camp pool (Rule S2.5)." linking manager/freeagents, and no free-agent bell was written;
--   T3 the wire row read "League office removed <b><tag></b> from Avalanche; they are now in the training camp pool
--      (Rule S2.5)" (once), and no Season 2 wire row says "free agent";
--   T4 the player was in market_pool, their sign-up pending.
-- Result: REHEARSAL OK (T1 to T4 as above; patched prosrc md5 8687aa66b1385085b1d506c870b2324e). Afterwards nothing had
-- stuck: the live md5 was still 220730780417b37d639ae2221b2dc05d, Colorado still had 15 active players, Season 2 still 118,
-- and no bell or wire row carried the new words.
-- Applied as migration v561_office_removal_pool (2026-12-16, about 4:10 PM ET); the live prosrc md5 is then
-- 8687aa66b1385085b1d506c870b2324e, as rehearsed, with grants, definer rights and search_path unchanged;
-- tools/sql/grant-audit.sql returned zero rows.
-- Numbering: built as v5.61, ships as v5.62 (a parallel release shipped v5.61 first). The text below is as rehearsed and
-- applied, so its comments and errors say v5.61, and the migration keeps the name v561_office_removal_pool.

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
