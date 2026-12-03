-- Rehearsal for sql/2026-12-03-fix-first-v506.sql. The main session runs it on production as ONE execute_sql call: one
-- transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2).
-- Agents never run it. Its probes seat club Owners and GMs, give members Season 2 roster spots (trusted, app.role_grant),
-- file trade requests, appeals and a statistics correction, issue, extend and lift a suspension, ban a commissioner and
-- unban a member; they write notices and audit rows and may queue posts and DMs through pg_net and discord_dms, all inside
-- the transaction, so nothing leaves.
--
-- The record's text from "create or replace function public._club_this_season" on is carried below byte for byte between
-- the markers (tools/fix-first-v506.test.cjs pins it).
--
-- K, K2, K3 the three commissioners; CM the seated committee manager; S another staff member; BS the banned staff member;
-- A, M, G members (M rostered in Season 1, given a Season 2 spot on T1 in a probe); B a banned member with a Discord login;
-- T2 a club with no front office; FF a club with a filing from an earlier season. pg_temp.rh_probe runs every probe, each in
-- its own block ending in a caught 'probe' raise, as the role the site calls it with (authenticated: the v5.00b lesson); it
-- runs before the record (R0) and after it (R2). pg_temp.rh_opposite (R2 only) shows what must keep working.
--
-- REHEARSAL (2026-12-03, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: TR5 a new request beside last season's open one refused 42501; TRW the filer withdraws refused 42883, status
-- open, the Owner told 0, the filer told 0; TRR a reply on the decided one leaves two open true; EXP the expulsion appeal
-- went in, marked false, a committee manager decides it after the unban went in; SEAT another seat's reply rang the
-- commissioner 0, the filer 1; SEAS a new seat reads last season's club filing 1; EXT the manager extends went in, extends
-- again refused 42501, decides the appeal of their extension refused 42501, decides the appeal of the original refused
-- 42501, lifts it refused 42501; BC an expelled commissioner holds the draft department true, statistics true, club access
-- office, is rung 1; BS the banned staffer reads other members' availability true; SWB an expelled member switches their
-- Discord account went in; BAN a commissioner bans themselves went in; LAST the last commissioner not expelled is demoted
-- went in; R1 record ran; R2 TR5 a new request beside last season's open one went in; TRW the filer withdraws went in,
-- status resolved, the Owner told 1, the filer told 0; TRR a reply on the decided one leaves two open false; EXP the
-- expulsion appeal went in, marked true, a committee manager decides it after the unban refused 42501; SEAT another seat's
-- reply rang the commissioner 1, the filer 1; SEAS a new seat reads last season's club filing 0; EXT the manager extends
-- went in, extends again went in, decides the appeal of their extension refused 42501, decides the appeal of the original
-- went in, lifts it went in; BC an expelled commissioner holds the draft department false, statistics false, club access
-- none, is rung 0; BS the banned staffer reads other members' availability false; SWB an expelled member switches their
-- Discord account refused 42501; BAN a commissioner bans themselves refused 42501; LAST the last commissioner not expelled
-- is demoted refused That is the last commissioner who is not; still working: the commissioner holds the draft department
-- true, a staffer reads availability true, a member edits their own profile true, a reply reopens the decided request
-- true, a member's appeal naming no ruling is unmarked true, a seat reads this season's club filing true, a commissioner
-- bans a member went in". A run of R0 alone came first and found the same holes. Two earlier full runs fixed three probes,
-- not the record: the unban ran with the banned member's own claims still set (so the new guard refused it, as it should
-- for the member), the banned staffer's count included their own availability rows, and switch_discord_account returns
-- early when the Discord id is unchanged, so the probe first points the profile at another id.

begin;

do $setup$
declare k uuid; k2 uuid; k3 uuid; cm uuid; s uuid; bs uuid; a uuid; b uuid; m uuid; g uuid; t1 uuid; t2 uuid; s1 uuid; cur uuid; ff uuid; ffid uuid;
begin
  select p.id into k from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1;
  select p.id into k2 from public.profiles p where p.role = 'commissioner' and not p.banned and p.id <> k order by p.id limit 1;
  select p.id into k3 from public.profiles p where p.role = 'commissioner' and not p.banned and p.id not in (k, k2) order by p.id limit 1;
  select c.manager_profile_id into cm from public.committees c join public.profiles p on p.id = c.manager_profile_id
   where p.role = 'staff' and not p.banned and public.is_any_committee_manager(p.id) order by c.key limit 1;
  select p.id into s from public.profiles p where p.role = 'staff' and not p.banned and p.id <> cm and not public.is_staff_suspended(p.id)
     and not public.is_media_only_staff(p.id) order by p.id limit 1;
  select p.id into bs from public.profiles p where p.role = 'staff' and p.banned order by p.id limit 1;
  select p.id into a from public.profiles p where p.role = 'member' and not p.banned
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id)
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id)
     and not exists (select 1 from public.teams x where p.id in (x.owner_profile_id, x.gm_profile_id, x.agm_profile_id)) order by p.id limit 1;
  select p.id into b from public.profiles p where p.banned and p.role = 'member'
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id)
     and exists (select 1 from auth.identities i where i.user_id = p.id and i.provider = 'discord') order by p.id limit 1;
  select se.id into s1 from public.seasons se where se.status = 'complete' order by se.number desc limit 1;
  cur := public.current_season_id();
  select rs.profile_id, rs.team_id into m, t1 from public.roster_spots rs join public.profiles p on p.id = rs.profile_id
   where rs.season_id = s1 and p.role = 'member' and not p.banned and p.id <> a
     and not exists (select 1 from public.teams x where p.id in (x.owner_profile_id, x.gm_profile_id, x.agm_profile_id))
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id)
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id) order by rs.profile_id limit 1;
  select p.id into g from public.profiles p where p.role = 'member' and not p.banned and p.id not in (a, m)
     and not exists (select 1 from public.teams x where p.id in (x.owner_profile_id, x.gm_profile_id, x.agm_profile_id)) order by p.id desc limit 1;
  select x.id into t2 from public.teams x where x.id <> t1 and x.owner_profile_id is null and x.gm_profile_id is null and x.agm_profile_id is null order by x.id limit 1;
  select r.id, r.team_id into ffid, ff from public.action_requests r where r.type in ('forfeit_appeal', 'stats_correction')
     and r.season_id is distinct from cur and r.team_id is not null order by r.created_at limit 1;
  if k is null or k2 is null or k3 is null or cm is null or s is null or bs is null or a is null or b is null or m is null or g is null
     or t1 is null or t2 is null or cur is null or s1 is null or ff is null then
    raise exception 'setup: a subject was not found';
  end if;
  perform set_config('rh.k', k::text, true); perform set_config('rh.k2', k2::text, true); perform set_config('rh.k3', k3::text, true);
  perform set_config('rh.cm', cm::text, true); perform set_config('rh.s', s::text, true); perform set_config('rh.bs', bs::text, true);
  perform set_config('rh.a', a::text, true); perform set_config('rh.b', b::text, true); perform set_config('rh.m', m::text, true);
  perform set_config('rh.g', g::text, true); perform set_config('rh.t1', t1::text, true); perform set_config('rh.t2', t2::text, true);
  perform set_config('rh.cur', cur::text, true); perform set_config('rh.s1', s1::text, true);
  perform set_config('rh.ff', ff::text, true); perform set_config('rh.ffid', ffid::text, true);
end $setup$;

create function pg_temp.rh_spot(p_m uuid, p_t uuid, p_s uuid) returns void language plpgsql as $f$
begin
  perform set_config('app.role_grant', 'on', true);
  insert into public.roster_spots (season_id, team_id, profile_id, jersey_number, position)
    select p_s, p_t, p_m, 97, coalesce((select rs.position from public.roster_spots rs where rs.profile_id = p_m order by rs.created_at desc limit 1), 'C');
  perform set_config('app.role_grant', '', true);
end $f$;
create function pg_temp.rh_as(p_uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $f$;
create function pg_temp.rh_set_ban(p_uid uuid, p_on boolean) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', '', true);   -- the league office acting, not the member
  perform set_config('app.role_grant', 'on', true);
  update public.profiles set banned = p_on, banned_at = case when p_on then now() else null end where id = p_uid;
  perform set_config('app.role_grant', '', true);
end $f$;
create function pg_temp.rh_probe() returns text language plpgsql as $f$
declare k uuid := current_setting('rh.k'); k2 uuid := current_setting('rh.k2'); k3 uuid := current_setting('rh.k3');
  cm uuid := current_setting('rh.cm'); s uuid := current_setting('rh.s'); bs uuid := current_setting('rh.bs'); a uuid := current_setting('rh.a');
  b uuid := current_setting('rh.b'); m uuid := current_setting('rh.m'); g uuid := current_setting('rh.g'); t1 uuid := current_setting('rh.t1');
  t2 uuid := current_setting('rh.t2'); cur uuid := current_setting('rh.cur'); s1 uuid := current_setting('rh.s1');
  ff uuid := current_setting('rh.ff'); ffid uuid := current_setting('rh.ffid');
  got text := ''; tr uuid; c uuid; sid uuid; ap1 uuid; ap2 uuid; n int; e text; e2 text; e3 text; e4 text; e5 text; did text; x1 boolean; x2 boolean; mg text;
begin
  begin   -- rulings-v500 0: an open request of last season blocks every later one
    perform pg_temp.rh_spot(m, t1, cur);
    insert into public.action_requests (profile_id, type, route, team_id, season_id, subject, details) values (m, 'trade_request', 'manager', t1, cur, 'Trade request', 'rehearsal old') returning id into tr;
    update public.action_requests set season_id = s1 where id = tr;
    perform pg_temp.rh_as(m);
    begin insert into public.action_requests (profile_id, type, subject, details) values (m, 'trade_request', 'Trade request', 'rehearsal new'); e := 'went in';
    exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || 'TR5 a new request beside last season''s open one ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || 'TR5 ERR ' || sqlerrm; end if; end;
  begin   -- the filer withdraws their own request; the club's Owner is told, the filer is not
    perform pg_temp.rh_spot(m, t1, cur);
    update public.teams set owner_profile_id = g where id = t1;
    perform pg_temp.rh_as(m);
    insert into public.action_requests (profile_id, type, subject, details) values (m, 'trade_request', 'Trade request', 'rehearsal') returning id into tr;
    begin perform public.withdraw_trade_request(tr); e := 'went in'; exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || '; TRW the filer withdraws ' || e || ', status ' || (select status from public.action_requests where id = tr)
      || ', the Owner told ' || (select count(*) from public.notifications where profile_id = g and title = 'Trade request withdrawn' and link_param = tr::text)
      || ', the filer told ' || (select count(*) from public.notifications where profile_id = m and title like 'Your % was %' and link_param = tr::text);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; TRW ERR ' || sqlerrm; end if; end;
  begin   -- rulings-v500 4: a reply on a decided request while another is open
    perform pg_temp.rh_spot(m, t1, cur);
    insert into public.action_requests (profile_id, type, route, team_id, season_id, subject, details) values (m, 'trade_request', 'manager', t1, cur, 'Trade request', 'rehearsal one') returning id into tr;
    update public.action_requests set status = 'resolved', response = 'Rehearsal decision.' where id = tr;
    insert into public.action_requests (profile_id, type, route, team_id, season_id, subject, details) values (m, 'trade_request', 'manager', t1, cur, 'Trade request', 'rehearsal two');
    perform pg_temp.rh_as(m);
    insert into public.action_messages (request_id, author_id, body) values (tr, m, 'rehearsal reply');
    execute 'reset role';
    got := got || '; TRR a reply on the decided one leaves two open '
      || ((select count(*) from public.action_requests where profile_id = m and route = 'manager' and status not in ('resolved', 'denied')) = 2);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; TRR ERR ' || sqlerrm; end if; end;
  begin   -- v503-trade-appeals 0 and rulings-v500 5: the expulsion appeal beside an older one, then decided after an unban
    insert into public.action_requests (profile_id, type, subject, details) values (b, 'appeal', 'Older appeal', 'rehearsal') returning id into c;
    update public.action_requests set appeal_of = null, created_at = (select banned_at from public.profiles where id = b) - interval '1 day' where id = c;
    perform pg_temp.rh_as(b);
    begin insert into public.action_requests (profile_id, type, subject, details) values (b, 'appeal', 'Appeal of my expulsion', 'rehearsal') returning id into tr; e := 'went in';
    exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    perform pg_temp.rh_set_ban(b, false);
    perform pg_temp.rh_as(cm);
    begin update public.action_requests set status = 'denied', response = 'Rehearsal decision.' where id = tr; get diagnostics n = row_count;
      e2 := case when n = 1 then 'went in' else 'no row' end;
    exception when others then e2 := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || '; EXP the expulsion appeal ' || e || ', marked ' || ((select appeal_of from public.action_requests where id = tr) is not null)
      || ', a committee manager decides it after the unban ' || e2;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; EXP ERR ' || sqlerrm; end if; end;
  begin   -- messages-v501 4: another seat's reply on the club's statistics correction
    update public.teams set owner_profile_id = g, gm_profile_id = a where id = t2;
    perform pg_temp.rh_as(g);
    insert into public.action_requests (profile_id, type, subject, details) values (g, 'stats_correction', 'Rehearsal correction', 'rehearsal') returning id into c;
    execute 'reset role'; perform pg_temp.rh_as(a);
    insert into public.action_messages (request_id, author_id, body) values (c, a, 'rehearsal seat reply');
    execute 'reset role';
    got := got || '; SEAT another seat''s reply rang the commissioner ' || (select count(*) from public.notifications where profile_id = k and title = 'New reply on a ticket' and link_param = c::text)
      || ', the filer ' || (select count(*) from public.notifications where profile_id = g and title = 'New reply on your ticket' and link_param = c::text);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; SEAT ERR ' || sqlerrm; end if; end;
  begin   -- site-book-tests 1: a new seat reads the club's filing of an earlier season
    update public.teams set owner_profile_id = a where id = ff;
    perform pg_temp.rh_as(a);
    select count(*) into n from public.action_requests where id = ffid;
    execute 'reset role';
    got := got || '; SEAS a new seat reads last season''s club filing ' || n;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; SEAS ERR ' || sqlerrm; end if; end;
  begin   -- v503-rule71-desk-notices 1: the extender extends again and lifts; the appeals of the extension and of the original
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue, created_by, created_at)
      values (m, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice', k, now() - interval '1 day') returning id into sid;
    perform pg_temp.rh_as(m);
    insert into public.action_requests (profile_id, type, subject, details, suspension_id) values (m, 'appeal', 'Appeal', 'rehearsal original', sid) returning id into ap1;
    execute 'reset role'; perform pg_temp.rh_as(cm);
    begin perform public.extend_suspension(sid, null, 1, 'Rehearsal extension one.', null); e := 'went in'; exception when others then e := 'refused ' || sqlstate; end;
    begin perform public.extend_suspension(sid, null, 1, 'Rehearsal extension two.', null); e2 := 'went in'; exception when others then e2 := 'refused ' || sqlstate; end;
    execute 'reset role'; perform pg_temp.rh_as(m);
    insert into public.action_requests (profile_id, type, subject, details, suspension_id) values (m, 'appeal', 'Appeal', 'rehearsal extension', sid) returning id into ap2;
    execute 'reset role'; perform pg_temp.rh_as(cm);
    begin update public.action_requests set status = 'denied', response = 'Rehearsal decision.' where id = ap2; get diagnostics n = row_count;
      e3 := case when n = 1 then 'went in' else 'no row' end; exception when others then e3 := 'refused ' || sqlstate; end;
    begin update public.action_requests set status = 'denied', response = 'Rehearsal decision.' where id = ap1; get diagnostics n = row_count;
      e4 := case when n = 1 then 'went in' else 'no row' end; exception when others then e4 := 'refused ' || sqlstate; end;
    begin perform public.lift_suspension(sid); e5 := 'went in'; exception when others then e5 := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || '; EXT the manager extends ' || e || ', extends again ' || e2 || ', decides the appeal of their extension ' || e3
      || ', decides the appeal of the original ' || e4 || ', lifts it ' || e5;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; EXT ERR ' || sqlerrm; end if; end;
  begin   -- fix-first-v497 0: an expelled commissioner's department, statistics, club access and bells
    perform pg_temp.rh_set_ban(k2, true);
    perform pg_temp.rh_as(k2);
    x1 := public.has_department('draft');
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', k2, 'role', 'authenticated')::text, true);
    x2 := public._is_stats_staff(); mg := public.mgmt_access_for(k2, t1, 'roster');
    perform set_config('request.jwt.claims', '', true);
    perform public.notify_commissioners(null, 'request', 'Rehearsal bell', 'rehearsal', 'admin', null);
    got := got || '; BC an expelled commissioner holds the draft department ' || x1 || ', statistics ' || x2 || ', club access ' || mg
      || ', is rung ' || (select count(*) from public.notifications where profile_id = k2 and title = 'Rehearsal bell');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; BC ERR ' || sqlerrm; end if; end;
  begin   -- critic 1: the banned staffer reads availability
    perform pg_temp.rh_as(bs);
    select count(*) into n from public.availability where profile_id <> bs;
    execute 'reset role';
    got := got || '; BS the banned staffer reads other members'' availability ' || (n > 0);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; BS ERR ' || sqlerrm; end if; end;
  begin   -- fix-first-v497 1: an expelled member's own Discord switch, a role_grant door
    select coalesce(i.identity_data->>'provider_id', i.identity_data->>'sub') into did from auth.identities i where i.user_id = b and i.provider = 'discord' limit 1;
    perform set_config('request.jwt.claims', '', true); perform set_config('app.role_grant', 'on', true);
    update public.profiles set discord_id = 'rehearsal-' || b::text where id = b;   -- so switching back to their login changes the row
    perform set_config('app.role_grant', '', true);
    perform pg_temp.rh_as(b);
    begin perform public.switch_discord_account(did); e := 'went in'; exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || '; SWB an expelled member switches their Discord account ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; SWB ERR ' || sqlerrm; end if; end;
  begin   -- fix-first-v497 3: a commissioner bans themselves
    perform pg_temp.rh_as(k);
    begin perform public.ban_player(k, 'Rehearsal grounds.'); e := 'went in'; exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || '; BAN a commissioner bans themselves ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; BAN ERR ' || sqlerrm; end if; end;
  begin   -- fix-first-v497 3: the last commissioner not expelled is demoted
    perform pg_temp.rh_set_ban(k2, true); perform pg_temp.rh_set_ban(k3, true);
    perform pg_temp.rh_as(k);
    begin perform public.set_member_role(k, 'member', null); e := 'went in'; exception when others then e := 'refused ' || left(sqlerrm, 40); end;
    execute 'reset role';
    got := got || '; LAST the last commissioner not expelled is demoted ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; LAST ERR ' || sqlerrm; end if; end;
  return got;
end $f$;
create function pg_temp.rh_opposite() returns text language plpgsql as $f$
declare k uuid := current_setting('rh.k'); s uuid := current_setting('rh.s'); a uuid := current_setting('rh.a'); m uuid := current_setting('rh.m');
  g uuid := current_setting('rh.g'); t1 uuid := current_setting('rh.t1'); t2 uuid := current_setting('rh.t2'); cur uuid := current_setting('rh.cur');
  got text := 'still working:'; tr uuid; c uuid; n int; e text; x1 boolean;
begin
  begin   -- a commissioner's department, a staffer's availability read, a member's own profile edit
    perform pg_temp.rh_as(k); x1 := public.has_department('draft'); execute 'reset role';
    perform pg_temp.rh_as(s); select count(*) into n from public.availability; execute 'reset role';
    got := got || ' the commissioner holds the draft department ' || x1 || ', a staffer reads availability ' || (n > 0);
    perform pg_temp.rh_as(a); update public.profiles set timezone = timezone where id = a; get diagnostics n = row_count; execute 'reset role';
    got := got || ', a member edits their own profile ' || (n = 1);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR1 ' || sqlerrm; end if; end;
  begin   -- a reply reopens a decided request when none other is open; a member's appeal naming no ruling is unmarked
    perform pg_temp.rh_spot(m, t1, cur);
    insert into public.action_requests (profile_id, type, route, team_id, season_id, subject, details) values (m, 'trade_request', 'manager', t1, cur, 'Trade request', 'rehearsal') returning id into tr;
    update public.action_requests set status = 'resolved', response = 'Rehearsal decision.' where id = tr;
    perform pg_temp.rh_as(m); insert into public.action_messages (request_id, author_id, body) values (tr, m, 'rehearsal reply'); execute 'reset role';
    got := got || ', a reply reopens the decided request ' || ((select status from public.action_requests where id = tr) = 'reviewing');
    perform pg_temp.rh_as(a); insert into public.action_requests (profile_id, type, subject, details) values (a, 'appeal', 'Appeal', 'rehearsal') returning id into c; execute 'reset role';
    got := got || ', a member''s appeal naming no ruling is unmarked ' || ((select appeal_of from public.action_requests where id = c) is null);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR2 ' || sqlerrm; end if; end;
  begin   -- a seat reads this season's club filing; a commissioner bans a member
    update public.teams set owner_profile_id = g where id = t2;
    perform pg_temp.rh_as(g);
    insert into public.action_requests (profile_id, type, subject, details) values (g, 'stats_correction', 'Rehearsal correction', 'rehearsal') returning id into c;
    select count(*) into n from public.action_requests where id = c;
    execute 'reset role';
    got := got || ', a seat reads this season''s club filing ' || (n = 1);
    perform pg_temp.rh_as(k);
    begin perform public.ban_player(a, 'Rehearsal grounds.'); e := 'went in'; exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || ', a commissioner bans a member ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR3 ' || sqlerrm; end if; end;
  return got;
end $f$;

do $r0$ begin perform set_config('rh.log', 'R0 before: ' || pg_temp.rh_probe(), true); end $r0$;

-- >>> record
create or replace function public._club_this_season(p_profile uuid) returns uuid
language sql stable security definer set search_path to '' as $f$
  /* v5.06 (review of v5.03, rulings-v500 0): the club a member is rostered on in the current season, their newest spot:
     the ONE definition the trade request doors read (guard_case_insert, _open_trade_request, a reply that reopens one) */
  select rs.team_id from public.roster_spots rs
   where rs.profile_id = p_profile and rs.season_id = public.current_season_id()
   order by rs.created_at desc limit 1;
$f$;
revoke all on function public._club_this_season(uuid) from public, anon, authenticated;

create or replace function public._open_trade_request(p_profile uuid, p_except uuid) returns uuid
language sql stable security definer set search_path to '' as $f$
  /* v5.06 (commissioner, 2026-12-03, "Yes, send all"; ruling R5 read with R6): the open trade request a player holds with
     the club they are rostered on, in the current season, other than p_except. R5's one-at-a-time counts only this one: a
     request of an earlier season, or with a club the player has left, no longer blocks them (nothing closed one) */
  select a.id from public.action_requests a
   where a.profile_id = p_profile and a.route = 'manager' and a.status not in ('resolved', 'denied')
     and a.season_id = public.current_season_id() and a.team_id = public._club_this_season(p_profile)
     and a.id is distinct from p_except
   order by a.created_at limit 1;
$f$;
revoke all on function public._open_trade_request(uuid, uuid) from public, anon, authenticated;

create or replace function public.withdraw_trade_request(p_request uuid) returns void
language plpgsql security definer set search_path to '' as $f$
declare v_uid uuid := auth.uid(); r public.action_requests; v_name text;
begin
  /* v5.06 (commissioner, 2026-12-03, "Yes, send all"; Rule 2.3): the player who filed a trade request may withdraw it while
     it is open. The withdrawal is its decision, with a statement saying so (guard_decision_statement), and the club's seats
     are told. Nothing else changes: a withdrawn request stays on the record */
  if v_uid is null then raise exception 'Sign in to withdraw a request.' using errcode = '42501'; end if;
  select * into r from public.action_requests where id = p_request for update;
  if r.id is null or r.profile_id is distinct from v_uid or r.type is distinct from 'trade_request' then
    raise exception 'Only the player who filed a trade request may withdraw it (Rule 2.3).' using errcode = '42501';
  end if;
  if r.status in ('resolved', 'denied') then
    raise exception 'This trade request is already decided, so there is nothing to withdraw.' using errcode = '22023';
  end if;
  update public.action_requests
     set status = 'resolved', updated_at = now(),
         response = 'Withdrawn by the player on ' || to_char(now() at time zone 'America/New_York', 'FMMonth FMDD, YYYY, FMHH12:MI:SS AM') || ' ET (Rule 2.3).'
   where id = r.id;
  if r.team_id is not null and r.season_id = public.current_season_id() then
    select coalesce(nullif(gamertag, ''), 'A player') into v_name from public.profiles where id = v_uid;
    perform public.create_notification(x.seat, 'request', 'Trade request withdrawn', v_name || ' withdrew their trade request.', 'actions', r.id::text)
       from (select distinct s.seat from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) s(seat)
              where t.id = r.team_id and s.seat is not null and s.seat <> v_uid) x;
  end if;
end $f$;
revoke all on function public.withdraw_trade_request(uuid) from public, anon;
grant execute on function public.withdraw_trade_request(uuid) to authenticated;

create or replace function public.notify_action_message() returns trigger
language plpgsql security definer set search_path to '' as $f$
declare r record; snippet text; v_club_side boolean;
begin
  select profile_id, route, team_id, status, type, season_id, coalesce(subject, type::text, 'ticket') as subj into r
    from public.action_requests where id = new.request_id;
  snippet := left(coalesce(nullif(btrim(new.body),''), 'Added evidence'), 90);
  /* v5.06 (review of v5.03, messages-v501 4 and site-book-tests 1; F6): a club's statistics correction or forfeit appeal is
     the club's filing, which each of its seats reads (ar_read) and answers from the inbox. A reply from any seat of that
     club is the club's reply, as the filer's is: it reaches the league office. It rang only the filer, so the office never
     heard a seat's reply. Calls by schema (search_path '') */
  v_club_side := new.author_id = r.profile_id
    or (r.type in ('stats_correction', 'forfeit_appeal') and r.team_id is not null and exists (
          select 1 from public.teams t where t.id = r.team_id and new.author_id in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id)));
  if v_club_side then
    /* v4.93 (review of v4.89, P7; Rule 2.3 and v3.23): a reply on a trade request reaches the club's three seats except
       its author, and the commissioners only when the club has no front office, as notify_action_request does; it rang
       every commissioner and only the GM. A reply on any other case reaches the league office as before */
    /* v5.02 (review of v4.93, trade-requests 3 and live-state 2; ruling R6): notify_action_request's one definition, "no
       seat other than the filer": a filer who is the club's only seat no longer leaves a reply ringing nobody. The seats are
       rung only on this season's request (a club's seats read no other, ar_read), else the commissioners. Calls by schema */
    if r.route = 'manager' and r.team_id is not null and r.season_id = public.current_season_id()
       and exists (select 1 from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) x(seat)
                    where t.id = r.team_id and x.seat is not null and x.seat <> r.profile_id) then
      perform public.create_notification(v.seat, 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text)
        from (select distinct x.seat from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) x(seat)
               where t.id = r.team_id and x.seat is not null and x.seat <> new.author_id) v;
    else
      perform public.notify_commissioners(array[new.author_id], 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text);
    end if;
    /* v5.06: another seat's reply on the club's filing reaches its filer too */
    if r.profile_id is not null and r.profile_id <> new.author_id and coalesce(new.internal, false) = false then
      perform public.create_notification(r.profile_id, 'action_reply', 'New reply on your ticket', snippet, 'actions', new.request_id::text);
    end if;
    /* v3.79: the subject's reply on a ruled abandonment review does not reopen it (only a ruling closes one) */
    /* v5.06 (review of v5.03, rulings-v500 4; ruling R5): a reply reopens a decided trade request only when it is this
       season's, with the club its filer is rostered on now, and they hold no other open one, so a reply never leaves a
       player with two open requests; otherwise the reply stays on the closed request */
    if r.status in ('resolved','denied','acknowledged') and r.type is distinct from 'abandonment'
       and (r.route is distinct from 'manager'
            or (r.season_id = public.current_season_id() and r.team_id = public._club_this_season(r.profile_id)
                and public._open_trade_request(r.profile_id, new.request_id) is null)) then
      update public.action_requests set status = 'reviewing', updated_at = now() where id = new.request_id;
    else
      update public.action_requests set updated_at = now() where id = new.request_id;
    end if;
  else
    if r.profile_id is not null and r.profile_id <> new.author_id and coalesce(new.internal, false) = false then
      perform public.create_notification(r.profile_id, 'action_reply', 'New reply on your ticket', snippet, 'actions', new.request_id::text);
    end if;
    update public.action_requests set updated_at = now() where id = new.request_id;
  end if;
  return new;
end $f$;

create unique index if not exists action_requests_one_expulsion_appeal on public.action_requests (profile_id, appeal_of)
  where type = 'appeal' and suspension_id is null and appeal_of is not null;
comment on index public.action_requests_one_expulsion_appeal is
  'v5.06: one appeal per expulsion (Rule 7.6). link_appeal marks an expulsion appeal with the ban it contests (profiles.banned_at in appeal_of).';

alter policy "availability visible to club + league" on public.availability using (
  (profile_id = (select auth.uid())) or public.is_commissioner()
  /* v5.06 (review of v5.03, critic 1): staff by is_staff(), which reads the ban and a staff suspension (v4.60); it compared
     profiles.role directly, so a banned staffer still read every member's availability */
  or (select public.is_staff())
  or exists (select 1 from public.roster_spots rs join public.teams t on t.id = rs.team_id
              where rs.profile_id = availability.profile_id and rs.season_id = availability.season_id
                and ((t.owner_profile_id = (select auth.uid())) or (t.gm_profile_id = (select auth.uid())) or (t.agm_profile_id = (select auth.uid())))));

alter policy ar_read on public.action_requests using (
  (profile_id = (select auth.uid())) or public.is_commissioner()
  or ((coalesce(route, '') <> 'manager') and public.is_staff() and not public.is_media_only_staff((select auth.uid())))
  or ((route = 'manager') and public.is_gm_of(team_id) and (season_id = (select public.current_season_id())))
  /* v5.06 (review of v5.03, site-book-tests 1; ruling R6's frame): a club's seats read its statistics corrections and
     forfeit appeals of the current season only, so a later front office does not read an earlier one's filings */
  or ((type in ('forfeit_appeal', 'stats_correction')) and public.is_gm_of(team_id) and (season_id = (select public.current_season_id()))));

do $patch$
declare
  v_fn text[] := array[
    'public.guard_action_request_flood()', 'public.guard_action_request_flood()', 'public.guard_action_request_flood()',
    'public.guard_appeal_decider()', 'public.guard_appeal_decider()', 'public.guard_appeal_decider()',
    'public.guard_case_insert()', 'public.mgmt_access_for(uuid, uuid, text)', 'public.notify_action_status()',
    'public.set_member_role(uuid, public.user_role, text)', 'public.set_member_role(uuid, public.user_role, text)',
    'public.ban_player(uuid, text)', 'public.profile_has_department(uuid, text)', 'public._is_stats_staff()',
    'public._is_commissioner_profile(uuid)', 'public.notify_commissioners(uuid[], text, text, text, text, text)',
    'public._official_involved_in_suspension(uuid, uuid)', 'public.guard_profile_role()', 'public.guard_profile_role()',
    'public.link_appeal()', 'public.link_appeal()', 'public.link_appeal()', 'public.can_see_request(uuid)'];
  v_old text[] := array[
    $o$if exists (select 1 from public.action_requests a where a.profile_id = new.profile_id and a.route = 'manager'
                and a.status not in ('resolved', 'denied')) then$o$,
    $o$'You already have an open trade request. Your club''s front office answers it before you file another (Rule 2.3).'$o$,
    $o$'You''re filing requests too quickly $o$ || chr(8212) || $o$ please wait a few minutes and try again.'$o$,
    $o$if new.suspension_id is null and exists (select 1 from public.profiles p where p.id = new.profile_id and p.banned) then$o$,
    $o$raise exception 'You had a part in this suspension (its case, its request or an extension), so another official decides the appeal (Rule 7.6).' using errcode = '42501';$o$,
    $o$/* v4.69 (commissioner, 2026-11-29): a sanction decided by vote is appealed to a new vote, from which the same members$o$,
    $o$select rs.team_id into new.team_id from public.roster_spots rs
     where rs.profile_id = new.profile_id and rs.season_id = v_season order by rs.created_at desc limit 1;$o$,
    $o$if exists (select 1 from public.profiles where id = p_profile and role = 'commissioner') then return 'office'; end if;$o$,
    $o$perform public.create_notification(new.profile_id, 'request', v_title, new.response, 'actions', new.id::text);$o$,
    $o$and (select count(*) from public.profiles where role = 'commissioner') <= 1 then$o$,
    $o$'That is the last commissioner - promote another commissioner before changing this one.'$o$,
    $o$if p_profile is null then raise exception 'No player specified.'; end if;$o$,
    $o$and (p.role = 'commissioner'
         or (p.role = 'staff'$o$,
    $o$and (role = 'commissioner' or (role = 'staff' and public.has_department('statistics')$o$,
    $o$where id = p_profile and role = 'commissioner');$o$,
    $o$where role = 'commissioner' and (p_exclude is null or id <> all(p_exclude)) loop$o$,
    $o$
      or exists (select 1 from public.admin_audit a where a.action = 'suspension_extended' and a.target_id = s.id::text and a.actor = p_uid)));$o$,
    $o$if public.trusted_writer() or public.is_commissioner() then return new; end if;$o$,
    $o$raise exception 'Your access to the league has been revoked, so your profile cannot be changed (Rule 7.2).' using errcode = '42501';
  end if;$o$,
    $o$if exists (select 1 from public.profiles bp where bp.id = new.profile_id and bp.banned) then$o$,
    $o$and a.created_at >= coalesce(bp.banned_at, '-infinity'::timestamptz)) then$o$,
    $o$new.appeal_of := null;   /* v4.98 (R3): an appeal that names no suspension contests no recorded decision */$o$,
    $o$or (r.type in ('forfeit_appeal', 'stats_correction') and public.is_gm_of(r.team_id))   -- v3.93 forfeit appeal; v4.32 statistics correction$o$];
  v_new text[] := array[
    $n$/* v5.06 (commissioner, 2026-12-03, "Yes, send all"; review of v5.03, rulings-v500 0): one open request with the club
       the player is rostered on, this season (_open_trade_request); one of an earlier season or another club no longer
       blocks them, and the filer may withdraw one (withdraw_trade_request) */
    if public._open_trade_request(new.profile_id, null) is not null then$n$,
    $n$'You already have an open trade request with your club. Its front office answers it, or you withdraw it, before you file another (Rule 2.3).'$n$,
    $n$'You''re filing requests too quickly. Please wait a few minutes and try again.'$n$,
    $n$/* v5.06 (review of v5.03, v503-trade-appeals 0 and rulings-v500 5): an expulsion appeal is the one link_appeal marked
     when it was filed (appeal_of holds the ban it contests), not any appeal naming no ruling from a member banned when it is
     decided: an older appeal is no longer taken for it, and one decided after an unban stays a commissioner's */
  if new.suspension_id is null and new.appeal_of is not null then$n$,
    $n$raise exception 'You had a part in this suspension (its case or its request), so another official decides the appeal (Rule 7.6).' using errcode = '42501';$n$,
    $n$/* v5.06 (review of v5.03, v503-rule71-desk-notices 1; Rule 7.6): the official who extended a suspension never decides
       the appeal of that extension (appeal_of is the extension's instant, the instant its audit row carries); they keep
       extend and lift, as the issuer does */
    if new.appeal_of is not null and exists (select 1 from public.admin_audit a where a.action = 'suspension_extended'
         and a.target_id = new.suspension_id::text and a.actor = auth.uid() and a.created_at = new.appeal_of) then
      raise exception 'You imposed this extension, so another official decides its appeal (Rule 7.6).' using errcode = '42501';
    end if;
    /* v4.69 (commissioner, 2026-11-29): a sanction decided by vote is appealed to a new vote, from which the same members$n$,
    $n$new.team_id := public._club_this_season(new.profile_id);   /* v5.06: the one definition (v_season is the current season here) */$n$,
    $n$/* v5.06 (review of v5.03, fix-first-v497 0): an expelled commissioner holds no commissioner power (Rule 7.2) */
  if exists (select 1 from public.profiles where id = p_profile and role = 'commissioner' and not banned) then return 'office'; end if;$n$,
    $n$/* v5.06 (withdraw_trade_request): a member is not told about a decision they made themselves */
  if new.profile_id is distinct from (select auth.uid()) then
    perform public.create_notification(new.profile_id, 'request', v_title, new.response, 'actions', new.id::text);
  end if;$n$,
    $n$and (select count(*) from public.profiles where role = 'commissioner' and not banned) <= 1 then   -- v5.06 (fix-first-v497 3): an expelled one holds no power$n$,
    $n$'That is the last commissioner who is not expelled. Promote another commissioner before changing this one.'$n$,
    $n$if p_profile is null then raise exception 'No player specified.'; end if;
  /* v5.06 (review of v5.03, fix-first-v497 3): since v4.97 a ban takes every commissioner door, and only another
     commissioner who is not expelled can lift it, so the league may not be left without one (Rule 7.2) */
  if p_profile = auth.uid() then
    raise exception 'A commissioner may not expel themselves (Rule 7.2).' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles where id = p_profile and role = 'commissioner' and not banned)
     and not exists (select 1 from public.profiles where role = 'commissioner' and not banned and id <> p_profile) then
    raise exception 'That would leave the league with no commissioner who is not expelled (Rule 7.2).' using errcode = '42501';
  end if;$n$,
    $n$and ((p.role = 'commissioner' and not p.banned)   -- v5.06 (fix-first-v497 0): an expelled commissioner holds no department
         or (p.role = 'staff'$n$,
    $n$and ((role = 'commissioner' and not banned) /* v5.06 (fix-first-v497 0) */ or (role = 'staff' and public.has_department('statistics')$n$,
    $n$where id = p_profile and role = 'commissioner' and not banned /* v5.06 (fix-first-v497 0): an expelled commissioner's offer is not the office's */);$n$,
    $n$where role = 'commissioner' and not banned /* v5.06 (fix-first-v497 0) */ and (p_exclude is null or id <> all(p_exclude)) loop$n$,
    $n$));
  /* v5.06 (review of v5.03, v503-rule71-desk-notices 1): the official who extended it is no longer counted: v5.03 barred them
     from extending it again or lifting it, which the issuer never was (Rules 7.2 and S2.8). guard_appeal_decider bars them
     only from the appeal of their own extension (Rule 7.6) */$n$,
    $n$/* v5.06: the trusted_writer and commissioner return moved below the expelled member's refusal */$n$,
    $n$raise exception 'Your access to the league has been revoked, so your profile cannot be changed (Rule 7.2).' using errcode = '42501';
  end if;
  /* v5.06 (review of v5.03, fix-first-v497 1): the refusal above comes first, so a door that sets app.role_grant
     (switch_discord_account) no longer lets an expelled member change their profile. The league's jobs have no auth.uid(),
     and a commissioner edits other members' rows, so both still pass */
  if public.trusted_writer() or public.is_commissioner() then return new; end if;$n$,
    $n$/* v5.06 (review of v5.03, v503-trade-appeals 0): an expulsion appeal is marked with the ban it contests, so the ban
       screen, the Staff Desk and guard_appeal_decider read the mark, and one appeal per ban is a unique index
       (action_requests_one_expulsion_appeal) */
    new.appeal_of := (select bp.banned_at from public.profiles bp where bp.id = new.profile_id and bp.banned);
    if new.appeal_of is not null then$n$,
    $n$and a.appeal_of = new.appeal_of) then   /* v5.06: this ban's appeal, by the mark */$n$,
    $n$/* v4.98 (R3): an appeal that names no suspension contests no recorded decision; v5.06: an expulsion appeal, marked
       above with the ban it contests, is the one exception */$n$,
    $n$/* v5.06 (review of v5.03, site-book-tests 1; ruling R6's frame): the current season's only */
      or (r.type in ('forfeit_appeal', 'stats_correction') and public.is_gm_of(r.team_id) and r.season_id = (select public.current_season_id()))   -- v3.93 forfeit appeal; v4.32 statistics correction$n$];
  i int; d text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_old, 1) <> array_length(v_new, 1) then
    raise exception 'v5.06: the patch arrays differ in length';
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    d := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(d) - length(replace(d, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v5.06: anchor % in % matched % times', i, v_fn[i], n; end if;
    d := replace(d, v_old[i], v_new[i]);
    if position(v_new[i] in d) = 0 then raise exception 'v5.06: patch % in % did not take', i, v_fn[i]; end if;
    execute d;
  end loop;
end $patch$;

-- self-checks: each must hold, or the migration fails and nothing is applied
do $check$
begin
  if position('_open_trade_request(new.profile_id, null)' in pg_get_functiondef('public.guard_action_request_flood()'::regprocedure)) = 0
     or position(chr(8212) in pg_get_functiondef('public.guard_action_request_flood()'::regprocedure)) > 0 then
    raise exception 'v5.06 check: guard_action_request_flood';
  end if;
  if position('new.appeal_of is not null then' in pg_get_functiondef('public.guard_appeal_decider()'::regprocedure)) = 0
     or position('You imposed this extension' in pg_get_functiondef('public.guard_appeal_decider()'::regprocedure)) = 0 then
    raise exception 'v5.06 check: guard_appeal_decider';
  end if;
  if position('admin_audit' in pg_get_functiondef('public._official_involved_in_suspension(uuid, uuid)'::regprocedure)) > 0 then
    raise exception 'v5.06 check: _official_involved_in_suspension still counts the extender';
  end if;
  if position('not p.banned)   -- v5.06' in pg_get_functiondef('public.profile_has_department(uuid, text)'::regprocedure)) = 0
     or position('not banned' in pg_get_functiondef('public._is_stats_staff()'::regprocedure)) = 0
     or position('not banned' in pg_get_functiondef('public._is_commissioner_profile(uuid)'::regprocedure)) = 0
     or position('not banned' in pg_get_functiondef('public.notify_commissioners(uuid[], text, text, text, text, text)'::regprocedure)) = 0
     or position('not banned) then return ''office''' in pg_get_functiondef('public.mgmt_access_for(uuid, uuid, text)'::regprocedure)) = 0 then
    raise exception 'v5.06 check: a commissioner test still ignores the ban';
  end if;
  if position('revoked' in pg_get_functiondef('public.guard_profile_role()'::regprocedure))
     > position('if public.trusted_writer() or public.is_commissioner() then return new' in pg_get_functiondef('public.guard_profile_role()'::regprocedure)) then
    raise exception 'v5.06 check: guard_profile_role refuses the expelled member after the trusted return';
  end if;
  if position('may not expel themselves' in pg_get_functiondef('public.ban_player(uuid, text)'::regprocedure)) = 0 then
    raise exception 'v5.06 check: ban_player';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.notify_action_message()'::regprocedure) is distinct from true
     or (select proconfig from pg_proc where oid = 'public.notify_action_message()'::regprocedure) is distinct from array['search_path=""'] then
    raise exception 'v5.06 check: notify_action_message attributes';
  end if;
  if not exists (select 1 from pg_indexes where indexname = 'action_requests_one_expulsion_appeal') then
    raise exception 'v5.06 check: the expulsion appeal index';
  end if;
  if exists (select 1 from pg_policies where tablename = 'availability' and qual ~ 'role = ''staff''') then
    raise exception 'v5.06 check: the availability policy still compares the role';
  end if;
  if has_function_privilege('anon', 'public.withdraw_trade_request(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.withdraw_trade_request(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public._open_trade_request(uuid, uuid)', 'execute')
     or has_function_privilege('authenticated', 'public._club_this_season(uuid)', 'execute') then
    raise exception 'v5.06 check: grants';
  end if;
end $check$;
-- <<< record

do $r2$ begin perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 ' || pg_temp.rh_probe() || '; ' || pg_temp.rh_opposite(), true); end $r2$;
do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
