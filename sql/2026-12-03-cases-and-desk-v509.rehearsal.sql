-- Rehearsal for sql/2026-12-03-cases-and-desk-v509.sql. The main session runs it on production as ONE execute_sql call: one
-- transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2).
-- Agents never run it. Its probes file and decide cases, assign them, post an internal note, issue a suspension and a
-- departure suspension, file an extension request and an appeal, and lift; notices and queued DMs are written inside the
-- transaction and roll back, so nothing leaves.
--
-- The record's text from "alter table public.action_requests add column if not exists last_decision" on is carried below
-- byte for byte between the markers (tools/cases-and-desk-v509.test.cjs pins it).
--
-- K a commissioner; CM the seated committee manager; S another staff member; BS the banned staff member; A, M members (M
-- with a Season 1 spot). Every probe runs as the role the site calls with (authenticated), before the record (R0) and
-- after it (R2); pg_temp.rh_opposite (R2 only) shows what must keep working.
--
-- REHEARSAL (2026-12-03, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: CF1 a staffer rewrites a decided statement went in, reopens it by hand went in, the filer's reply reopens it
-- true; AS1 a table update assigns a case to an expelled staffer went in; AM1 a staff filer posts an internal note on their
-- own trade request went in; DSR the manager whose case it came from denies the extension request went in; ASG a complaint
-- assigned to the official it names went in; R4 after the grant and a reply, the manager lifts refused 42501; DASH
-- decide_position_change has an em dash true; R1 record ran; R2 CF1 a staffer rewrites a decided statement refused 42501,
-- reopens it by hand refused 42501, the filer's reply reopens it true; AS1 a table update assigns a case to an expelled
-- staffer refused 42501; AM1 a staff filer posts an internal note on their own trade request refused 42501; DSR the manager
-- whose case it came from denies the extension request refused 42501; ASG a complaint assigned to the official it names
-- refused 42501; R4 after the grant and a reply, the manager lifts went in; DASH decide_position_change has an em dash
-- false; still working: a staffer takes a case, dated now true, decides it true, last decision denied, a commissioner
-- corrects the statement went in". Two earlier runs fixed the probes, not the record: complaints filed as the database need
-- a route (guard_case_insert sets it only for a signed-in filer), and the probe's own setup update ran with the staffer's
-- claims still set, so the new guard refused it as it should.

begin;

do $setup$
declare k uuid; cm uuid; s uuid; bs uuid; a uuid; m uuid; t1 uuid; s1 uuid;
begin
  select p.id into k from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1;
  select c.manager_profile_id into cm from public.committees c join public.profiles p on p.id = c.manager_profile_id
   where p.role = 'staff' and not p.banned and public.is_any_committee_manager(p.id) order by c.key limit 1;
  select p.id into s from public.profiles p where p.role = 'staff' and not p.banned and p.id <> cm and not public.is_staff_suspended(p.id)
     and not public.is_media_only_staff(p.id) and not public.is_any_committee_manager(p.id)
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id and r.status not in ('resolved', 'denied')) order by p.id limit 1;
  select p.id into bs from public.profiles p where p.role = 'staff' and p.banned order by p.id limit 1;
  select p.id into a from public.profiles p where p.role = 'member' and not p.banned
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id) order by p.id limit 1;
  select se.id into s1 from public.seasons se where se.status = 'complete' order by se.number desc limit 1;
  select rs.profile_id, rs.team_id into m, t1 from public.roster_spots rs join public.profiles p on p.id = rs.profile_id
   where rs.season_id = s1 and p.role = 'member' and not p.banned and p.id <> a
     and not exists (select 1 from public.teams x where p.id in (x.owner_profile_id, x.gm_profile_id, x.agm_profile_id))
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id)
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id) order by rs.profile_id limit 1;
  if k is null or cm is null or s is null or bs is null or a is null or m is null or t1 is null then raise exception 'setup: a subject was not found'; end if;
  perform set_config('rh.k', k::text, true); perform set_config('rh.cm', cm::text, true); perform set_config('rh.s', s::text, true);
  perform set_config('rh.bs', bs::text, true); perform set_config('rh.a', a::text, true); perform set_config('rh.m', m::text, true);
  perform set_config('rh.t1', t1::text, true);
end $setup$;

create function pg_temp.rh_as(p_uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $f$;
create function pg_temp.rh_spot(p_m uuid, p_t uuid) returns void language plpgsql as $f$
begin
  perform set_config('app.role_grant', 'on', true);
  insert into public.roster_spots (season_id, team_id, profile_id, jersey_number, position)
    select public.current_season_id(), p_t, p_m, 97, coalesce((select rs.position from public.roster_spots rs where rs.profile_id = p_m order by rs.created_at desc limit 1), 'C');
  perform set_config('app.role_grant', '', true);
end $f$;
create function pg_temp.rh_probe() returns text language plpgsql as $f$
declare k uuid := current_setting('rh.k'); cm uuid := current_setting('rh.cm'); s uuid := current_setting('rh.s'); bs uuid := current_setting('rh.bs');
  a uuid := current_setting('rh.a'); m uuid := current_setting('rh.m'); t1 uuid := current_setting('rh.t1');
  got text := ''; c uuid; tr uuid; sid uuid; q uuid; ap uuid; n int; e text; e2 text;
begin
  begin   -- fix-first-v497 2: a staffer rewrites a decided case's statement, then reopens it by hand; the filer's reply reopens it
    insert into public.action_requests (profile_id, type, route, subject, details) values (a, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal') returning id into c;
    perform pg_temp.rh_as(s);
    update public.action_requests set status = 'resolved', response = 'Rehearsal decision one.' where id = c;
    begin update public.action_requests set response = 'Rehearsal decision two.' where id = c; get diagnostics n = row_count; e := case when n = 1 then 'went in' else 'no row' end;
    exception when others then e := 'refused ' || sqlstate; end;
    begin update public.action_requests set status = 'open' where id = c; get diagnostics n = row_count; e2 := case when n = 1 then 'went in' else 'no row' end;
    exception when others then e2 := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || 'CF1 a staffer rewrites a decided statement ' || e || ', reopens it by hand ' || e2;
    perform set_config('request.jwt.claims', '', true);   -- the probe's own setup, as the database
    update public.action_requests set status = 'resolved', response = 'Rehearsal decision three.' where id = c;
    perform pg_temp.rh_as(a); insert into public.action_messages (request_id, author_id, body) values (c, a, 'rehearsal reply'); execute 'reset role';
    got := got || ', the filer''s reply reopens it ' || ((select status from public.action_requests where id = c) = 'reviewing');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || 'CF1 ERR ' || sqlerrm; end if; end;
  begin   -- fix-first-v497 5: a table update assigns a case to an expelled staffer, backdated
    insert into public.action_requests (profile_id, type, route, subject, details) values (a, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal') returning id into c;
    perform pg_temp.rh_as(s);
    begin update public.action_requests set assigned_to = bs, assigned_at = '2020-01-01' where id = c; get diagnostics n = row_count; e := case when n = 1 then 'went in' else 'no row' end;
    exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || '; AS1 a table update assigns a case to an expelled staffer ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; AS1 ERR ' || sqlerrm; end if; end;
  begin   -- v503-trade-appeals 6: a staff filer posts an internal note on their own trade request
    perform pg_temp.rh_spot(s, t1);
    perform pg_temp.rh_as(s);
    insert into public.action_requests (profile_id, type, subject, details) values (s, 'trade_request', 'Trade request', 'rehearsal') returning id into tr;
    begin insert into public.action_messages (request_id, author_id, body, internal) values (tr, s, 'rehearsal note', true); e := 'went in';
    exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || '; AM1 a staff filer posts an internal note on their own trade request ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; AM1 ERR ' || sqlerrm; end if; end;
  begin   -- v503-rule71-desk-notices 0: the manager whose case the suspension came from denies a request to extend it
    insert into public.action_requests (profile_id, type, route, subject, details, target_profile_id) values (cm, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal', m) returning id into c;
    insert into public.suspensions (profile_id, reason, mode, games_total, scope, venue, request_id, created_by) values (m, 'rehearsal', 'games', 3, 'play', 'ice', c, k) returning id into sid;
    insert into public.suspension_requests (profile_id, mode, games, reason, filed_by, extends_id, status) values (m, 'games', 3, 'rehearsal', s, sid, 'pending') returning id into q;
    perform pg_temp.rh_as(cm);
    begin perform public.decide_suspension_request(q, false, 'Rehearsal denial.'); e := 'went in'; exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || '; DSR the manager whose case it came from denies the extension request ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; DSR ERR ' || sqlerrm; end if; end;
  begin   -- v503-rule71-desk-notices 9: a complaint is assigned to the official it names
    insert into public.action_requests (profile_id, type, route, subject, details, target_profile_id) values (a, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal', s) returning id into c;
    perform pg_temp.rh_as(cm);
    begin perform public.assign_case(c, s); e := 'went in'; exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || '; ASG a complaint assigned to the official it names ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; ASG ERR ' || sqlerrm; end if; end;
  begin   -- rulings-v500 3: the departure appeal is granted, the member replies, then the manager lifts
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue, grounds, created_at)
      values (m, 'rehearsal', 'date', now() + interval '3 days', 'play', 'discord', 'departure', now() - interval '1 day') returning id into sid;
    perform pg_temp.rh_as(m);
    insert into public.action_requests (profile_id, type, subject, details, suspension_id) values (m, 'appeal', 'Appeal', 'rehearsal', sid) returning id into ap;
    execute 'reset role'; perform pg_temp.rh_as(cm);
    update public.action_requests set status = 'resolved', response = 'Rehearsal grant.' where id = ap;
    execute 'reset role'; perform pg_temp.rh_as(m);
    insert into public.action_messages (request_id, author_id, body) values (ap, m, 'rehearsal thanks');
    execute 'reset role'; perform pg_temp.rh_as(cm);
    begin perform public.lift_suspension(sid); e := 'went in'; exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || '; R4 after the grant and a reply, the manager lifts ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; R4 ERR ' || sqlerrm; end if; end;
  got := got || '; DASH decide_position_change has an em dash ' || (position(chr(8212) in pg_get_functiondef('public.decide_position_change(uuid, boolean, text)'::regprocedure)) > 0);
  return got;
end $f$;
create function pg_temp.rh_opposite() returns text language plpgsql as $f$
declare k uuid := current_setting('rh.k'); s uuid := current_setting('rh.s'); a uuid := current_setting('rh.a');
  got text := 'still working:'; c uuid; n int; e text;
begin
  begin   -- a staffer decides an open case with a statement and assigns one to themselves (dated now); a commissioner corrects a statement
    insert into public.action_requests (profile_id, type, route, subject, details) values (a, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal') returning id into c;
    perform pg_temp.rh_as(s);
    update public.action_requests set assigned_to = s, assigned_at = '2020-01-01' where id = c;
    got := got || ' a staffer takes a case, dated now ' || ((select assigned_at from public.action_requests where id = c) = now());
    update public.action_requests set status = 'denied', response = 'Rehearsal decision.' where id = c; get diagnostics n = row_count;
    execute 'reset role';
    got := got || ', decides it ' || (n = 1) || ', last decision ' || coalesce((select last_decision from public.action_requests where id = c), 'none');
    perform pg_temp.rh_as(k);
    begin update public.action_requests set response = 'Rehearsal correction.' where id = c; get diagnostics n = row_count; e := case when n = 1 then 'went in' else 'no row' end;
    exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || ', a commissioner corrects the statement ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR ' || sqlerrm; end if; end;
  return got;
end $f$;

do $r0$ begin perform set_config('rh.log', 'R0 before: ' || pg_temp.rh_probe(), true); end $r0$;

-- >>> record
alter table public.action_requests add column if not exists last_decision text;
alter table public.action_requests drop constraint if exists action_requests_last_decision_check;
alter table public.action_requests add constraint action_requests_last_decision_check check (last_decision is null or last_decision in ('resolved', 'denied'));
comment on column public.action_requests.last_decision is
  'v5.09 (ruling R4; review of v5.03, rulings-v500 3): the last decision on a filing, stamped with decided_at by stamp_case_decided and kept through a reopen.';
update public.action_requests set last_decision = status where status in ('resolved', 'denied') and last_decision is null;

alter policy am_insert on public.action_messages with check (
  (author_id = (select auth.uid())) and public.can_see_request(request_id)
  /* v5.09 (review of v5.03, v503-trade-appeals 6): an internal note on a club's trade request only from a commissioner, as
     am_read lets only a commissioner read one there */
  and ((coalesce(internal, false) = false) or public.is_commissioner()
       or (public.is_staff() and not exists (select 1 from public.action_requests r where r.id = request_id and r.route = 'manager'))));

do $patch$
declare
  v_fn text[] := array['public.guard_case_fields()', 'public.notify_action_message()', 'public.decide_suspension_request(uuid, boolean, text)',
    'public.assign_case(uuid, uuid)', 'public.stamp_case_decided()', 'public.stamp_case_decided()', 'public.stamp_case_decided()',
    'public.lift_suspension(uuid)', 'public.decide_position_change(uuid, boolean, text)'];
  v_old text[] := array[
    $o$raise exception 'Only a case''s status and answer may be changed here; the rest is fixed once it is filed.' using errcode = '42501';
  end if;$o$,
    $o$      update public.action_requests set status = 'reviewing', updated_at = now() where id = new.request_id;$o$,
    $o$  if not public.is_commissioner() then
    if v_req.profile_id = v_uid then$o$,
    $o$  if p_assignee is not null and not exists (select 1 from public.profiles where id=p_assignee and role in ('staff','commissioner')) then
    raise exception 'Cases can only be assigned to staff or commissioners.';
  end if;$o$,
    $o$    new.decided_at := null;$o$,
    $o$    new.decided_at := now();$o$,
    $o$    new.decided_at := old.decided_at;$o$,
    $o$and a.status = 'resolved') then$o$,
    $o$'The member has no registration for the current season $o$ || chr(8212) || $o$ nothing to change.'$o$];
  v_new text[] := array[
    $n$raise exception 'Only a case''s status and answer may be changed here; the rest is fixed once it is filed.' using errcode = '42501';
  end if;
  /* v5.09 (review of v5.03, fix-first-v497 2; Rule 1.4): a decided case's decision and its statement change only by a
     commissioner (returned above). The one other change is the reopen a reply from the member who filed it causes
     (notify_action_message sets app.case_reopen for that update). A staffer could replace a ruled case's statement, or
     move it back to open, by a table update */
  if old.status in ('resolved', 'denied') and (new.status is distinct from old.status or new.response is distinct from old.response)
     and coalesce(current_setting('app.case_reopen', true), '') <> 'on' then
    raise exception 'This case is decided. Only a commissioner changes a decision or its statement (Rule 1.4); a reply from the member who filed it reopens it.' using errcode = '42501';
  end if;
  /* v5.09 (review of v5.03, fix-first-v497 5): an assignment names league staff or a commissioner who is not expelled and is
     dated now; a table update skipped assign_case's check and could backdate it */
  if new.assigned_to is distinct from old.assigned_to then
    if new.assigned_to is not null and not exists (select 1 from public.profiles p where p.id = new.assigned_to and p.role::text in ('staff', 'commissioner') and not p.banned) then
      raise exception 'A case is assigned only to league staff or a commissioner who is not expelled.' using errcode = '42501';
    end if;
    new.assigned_at := case when new.assigned_to is null then null else now() end;
  elsif new.assigned_at is distinct from old.assigned_at then
    new.assigned_at := old.assigned_at;
  end if;$n$,
    $n$      perform set_config('app.case_reopen', 'on', true);   -- v5.09: guard_case_fields lets this one reopen through (Rule 1.4)
      update public.action_requests set status = 'reviewing', updated_at = now() where id = new.request_id;
      perform set_config('app.case_reopen', '', true);$n$,
    $n$  if not public.is_commissioner() then
    /* v5.09 (review of v5.03, v503-rule71-desk-notices 0; Rule 7.1): nor on a request to extend a suspension they had a part
       in, approving or denying (a denial went through; an approval was refused only inside extend_suspension) */
    if v_req.extends_id is not null and public._official_involved_in_suspension(v_req.extends_id, v_uid) then
      raise exception 'SUSPENSION REQUEST: You had a part in the suspension this request would extend, so another committee manager or a commissioner decides it (Rule 7.1).' using errcode = '42501';
    end if;
    if v_req.profile_id = v_uid then$n$,
    $n$  /* v5.09 (review of v5.03, v503-rule71-desk-notices 9; Rule 7.1): an assignee who is not expelled, and, unless a
     commissioner, not the case's filer or the member it names (they could not act on it) */
  if p_assignee is not null and not exists (select 1 from public.profiles where id=p_assignee and role in ('staff','commissioner') and not banned) then
    raise exception 'Cases can only be assigned to league staff or a commissioner who is not expelled.';
  end if;
  if p_assignee is not null and p_assignee in (v_target, v_filer) and not public._is_commissioner_profile(p_assignee) then
    raise exception 'This case involves that official, so it goes to another official or a commissioner (Rule 7.1).' using errcode = '42501';
  end if;$n$,
    $n$    new.decided_at := null;
    new.last_decision := null;$n$,
    $n$    new.decided_at := now();
    new.last_decision := new.status;   /* v5.09 (ruling R4): the decision itself, kept through a reopen */$n$,
    $n$    new.decided_at := old.decided_at;
    new.last_decision := old.last_decision;$n$,
    $n$and (a.status = 'resolved' or a.last_decision = 'resolved')) then   /* v5.09 (rulings-v500 3): the grant, not the status a reply reopens */$n$,
    $n$'The member has no registration for the current season, so there is nothing to change.'$n$];
  i int; d text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_old, 1) <> array_length(v_new, 1) then
    raise exception 'v5.09: the patch arrays differ in length';
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    d := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(d) - length(replace(d, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v5.09: anchor % in % matched % times', i, v_fn[i], n; end if;
    d := replace(d, v_old[i], v_new[i]);
    if position(v_new[i] in d) = 0 then raise exception 'v5.09: patch % in % did not take', i, v_fn[i]; end if;
    execute d;
  end loop;
end $patch$;

-- self-checks: each must hold, or the migration fails and nothing is applied
do $check$
begin
  if position('app.case_reopen' in pg_get_functiondef('public.guard_case_fields()'::regprocedure)) = 0
     or position('app.case_reopen' in pg_get_functiondef('public.notify_action_message()'::regprocedure)) = 0 then
    raise exception 'v5.09 check: the decided-case guard or its reopen flag';
  end if;
  if position('last_decision' in pg_get_functiondef('public.lift_suspension(uuid)'::regprocedure)) = 0 then
    raise exception 'v5.09 check: lift_suspension';
  end if;
  if position(chr(8212) in pg_get_functiondef('public.decide_position_change(uuid, boolean, text)'::regprocedure)) > 0 then
    raise exception 'v5.09 check: decide_position_change still has an em dash';
  end if;
  if exists (select 1 from public.action_requests where status in ('resolved', 'denied') and last_decision is null) then
    raise exception 'v5.09 check: a decided filing has no last decision';
  end if;
  if not exists (select 1 from pg_policies where tablename = 'action_messages' and policyname = 'am_insert' and with_check ~ 'manager') then
    raise exception 'v5.09 check: am_insert';
  end if;
end $check$;
-- <<< record

do $r2$ begin perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 ' || pg_temp.rh_probe() || '; ' || pg_temp.rh_opposite(), true); end $r2$;
do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
