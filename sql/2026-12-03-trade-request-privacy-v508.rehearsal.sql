-- Rehearsal for sql/2026-12-03-trade-request-privacy-v508.sql. The main session runs it on production as ONE execute_sql
-- call: one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2).
-- Agents never run it. Its probes seat a club Owner, give a member a Season 2 roster spot (trusted) and file trade requests
-- and a complaint as that member; the notices and queued DMs (discord_dms) are written inside the transaction and roll back,
-- so nothing leaves.
--
-- The record's text from "do $patch$" on is carried below byte for byte between the markers
-- (tools/trade-request-privacy-v508.test.cjs pins it).
--
-- K a commissioner; M a member with a Season 1 spot (given a Season 2 one on T1 in a probe); G a member with a Discord id,
-- seated as T1's Owner; T2 a club with no front office.
--
-- REHEARSAL (2026-12-03, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: DM says private true, DM says the commissioners can read it false, receipt says not the league office true,
-- receipt says the commissioners can read it false; with no front office the receipt says it went to the commissioners
-- false, the commissioner is told true; a complaint rings the commissioner true; R1 record ran; R2 DM says private false, DM
-- says the commissioners can read it true, receipt says not the league office false, receipt says the commissioners can
-- read it true; with no front office the receipt says it went to the commissioners true, the commissioner is told true; a
-- complaint rings the commissioner true". A first run stopped at the record's own self-check: the new comment quoted the
-- old receipt's words, which the check looks for; the comment was reworded.
-- Applied as migration v508_trade_request_privacy (2026-12-03), the patch block and self-checks below; its self-checks passed.

begin;

do $setup$
declare k uuid; m uuid; g uuid; t1 uuid; t2 uuid; s1 uuid;
begin
  select p.id into k from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1;
  select se.id into s1 from public.seasons se where se.status = 'complete' order by se.number desc limit 1;
  select rs.profile_id, rs.team_id into m, t1 from public.roster_spots rs join public.profiles p on p.id = rs.profile_id
   where rs.season_id = s1 and p.role = 'member' and not p.banned
     and not exists (select 1 from public.teams x where p.id in (x.owner_profile_id, x.gm_profile_id, x.agm_profile_id))
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id and r.status not in ('resolved', 'denied'))
   order by rs.profile_id limit 1;
  select p.id into g from public.profiles p where p.role = 'member' and not p.banned and p.id <> m and coalesce(p.discord_id, '') <> ''
     and not exists (select 1 from public.teams x where p.id in (x.owner_profile_id, x.gm_profile_id, x.agm_profile_id)) order by p.id desc limit 1;
  select x.id into t2 from public.teams x where x.id <> t1 and x.owner_profile_id is null and x.gm_profile_id is null and x.agm_profile_id is null order by x.id limit 1;
  if k is null or m is null or g is null or t1 is null or t2 is null then raise exception 'setup: a subject was not found'; end if;
  perform set_config('rh.k', k::text, true); perform set_config('rh.m', m::text, true); perform set_config('rh.g', g::text, true);
  perform set_config('rh.t1', t1::text, true); perform set_config('rh.t2', t2::text, true);
end $setup$;

create function pg_temp.rh_spot(p_m uuid, p_t uuid) returns void language plpgsql as $f$
begin
  perform set_config('app.role_grant', 'on', true);
  insert into public.roster_spots (season_id, team_id, profile_id, jersey_number, position)
    select public.current_season_id(), p_t, p_m, 97, coalesce((select rs.position from public.roster_spots rs where rs.profile_id = p_m order by rs.created_at desc limit 1), 'C');
  perform set_config('app.role_grant', '', true);
end $f$;
create function pg_temp.rh_probe() returns text language plpgsql as $f$
declare k uuid := current_setting('rh.k'); m uuid := current_setting('rh.m'); g uuid := current_setting('rh.g');
  t1 uuid := current_setting('rh.t1'); t2 uuid := current_setting('rh.t2'); got text := ''; tr uuid;
begin
  begin   -- a request to a club with an Owner: the Owner's direct message and the filer's receipt
    perform pg_temp.rh_spot(m, t1); update public.teams set owner_profile_id = g where id = t1;
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, subject, details) values (m, 'trade_request', 'Trade request', 'rehearsal') returning id into tr;
    execute 'reset role';
    got := got || 'DM says private ' || exists (select 1 from public.discord_dms d where d.profile_id = g and d.content like '%private to your front office%' and d.content like '%' || tr::text || '%')
      || ', DM says the commissioners can read it ' || exists (select 1 from public.discord_dms d where d.profile_id = g and d.content like '%The commissioners can also read it%' and d.content like '%' || tr::text || '%')
      || ', receipt says not the league office ' || exists (select 1 from public.notifications n where n.profile_id = m and n.link_param = tr::text and n.body like '%not the league office%')
      || ', receipt says the commissioners can read it ' || exists (select 1 from public.notifications n where n.profile_id = m and n.link_param = tr::text and n.body like '%the commissioners can also read it%');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || 'P1 ERR ' || sqlerrm; end if; end;
  begin   -- a request to a club with no front office: the receipt
    perform pg_temp.rh_spot(m, t2);
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, subject, details) values (m, 'trade_request', 'Trade request', 'rehearsal') returning id into tr;
    execute 'reset role';
    got := got || '; with no front office the receipt says it went to the commissioners ' || exists (select 1 from public.notifications n where n.profile_id = m and n.link_param = tr::text and n.body like 'It went to the commissioners%')
      || ', the commissioner is told ' || exists (select 1 from public.notifications n where n.profile_id = k and n.link_param = tr::text);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P2 ERR ' || sqlerrm; end if; end;
  begin   -- what must keep working: a complaint still reaches the commissioners
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, subject, details) values (m, 'complaint', 'Rehearsal', 'rehearsal') returning id into tr;
    execute 'reset role';
    got := got || '; a complaint rings the commissioner ' || exists (select 1 from public.notifications n where n.profile_id = k and n.link_param = tr::text);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P3 ERR ' || sqlerrm; end if; end;
  return got;
end $f$;

do $r0$ begin perform set_config('rh.log', 'R0 before: ' || pg_temp.rh_probe(), true); end $r0$;

-- >>> record
do $patch$
declare
  v_fn text[] := array['public.notify_action_request()', 'public.notify_action_request()'];
  v_old text[] := array[
    $o$'It is private to your front office. Read it and reply here: '||$o$,
    $o$'It went to '||coalesce(v_tn,'your club')||'''s management, not the league office. '||$o$];
  v_new text[] := array[
    $n$'The commissioners can also read it; league staff never see it (Rule 2.3). Read it and reply here: '||$n$,
    $n$/* v5.08 (commissioner, 2026-12-03, ruling R11): who has it, truly: the club's front office, which the commissioners may also
         read; or, where the club has no front office, the commissioners (the old receipt said the league office had no part, either way) */
      case when v_n = 0 then 'It went to the commissioners, because '||coalesce(v_tn,'your club')||' has no Owner, GM or AGM to receive it (Rule 2.3). '
           else 'It went to '||coalesce(v_tn,'your club')||'''s front office; the commissioners can also read it, and league staff never see it (Rule 2.3). ' end||$n$];
  i int; d text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_old, 1) <> array_length(v_new, 1) then
    raise exception 'v5.08: the patch arrays differ in length';
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    d := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(d) - length(replace(d, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v5.08: anchor % in % matched % times', i, v_fn[i], n; end if;
    d := replace(d, v_old[i], v_new[i]);
    if position(v_new[i] in d) = 0 then raise exception 'v5.08: patch % in % did not take', i, v_fn[i]; end if;
    execute d;
  end loop;
end $patch$;

-- self-checks: each must hold, or the migration fails and nothing is applied
do $check$
begin
  if position('private to your front office' in pg_get_functiondef('public.notify_action_request()'::regprocedure)) > 0
     or position('not the league office' in pg_get_functiondef('public.notify_action_request()'::regprocedure)) > 0 then
    raise exception 'v5.08 check: a notice still promises privacy';
  end if;
  if position('The commissioners can also read it; league staff never see it (Rule 2.3).' in pg_get_functiondef('public.notify_action_request()'::regprocedure)) = 0 then
    raise exception 'v5.08 check: the seats'' message';
  end if;
end $check$;
-- <<< record

do $r2$ begin perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 ' || pg_temp.rh_probe(), true); end $r2$;
do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
