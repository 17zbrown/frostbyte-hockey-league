-- Rehearsal for sql/2026-12-02-rulings-r1-r7-v500.sql. The main session runs it on production as ONE execute_sql call:
-- one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2).
-- Agents never run it. Its probes insert suspensions, cases, a Season 2 roster spot and a club seat, extend and lift
-- suspensions and decide appeals; they write notices, club notices and audit rows and may queue posts and DMs through
-- pg_net and discord_dms, all inside the transaction, so nothing leaves.
--
-- The record's text from "alter table" on is carried below byte for byte between the markers
-- (tools/rulings-r1-r7-v500.test.cjs pins it).
--
-- K a commissioner; CM the seated committee manager (a staff member); A a member with no case and no suspension; B a
-- banned member; G another member with no seat, seated in a probe as Owner of T2, a club with no front office; M a member
-- rostered on T1 in Season 1 (complete), given a Season 2 roster spot on T1 in a probe (trusted, app.role_grant). Each
-- probe runs in its own block that ends in a caught 'probe' raise.
--   R0 before: CM denies B's expulsion appeal; A's appeal of an extension, after appealing the suspension, is refused; CM
--      lifts G's departure suspension with no appeal; M files two open trade requests, and with five league cases open a
--      trade request is refused; G, seated on T2, reads, opens and answers T2's Season 1 trade request.
--   R1 the record runs.
--   R2 after: each of those is refused or allowed as ruled, and what must keep working still does.
--
-- REHEARSAL (2026-12-02, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: R2 a committee manager denied an expulsion appeal 1; R3 an appeal of the extension after one of the
-- suspension refused; R4 a committee manager lifted a departure suspension with no appeal true; R5 a second open trade
-- request went in, with five league cases open a trade request refused; R6 a seat reads a Season 1 request 1, opens its
-- thread true, answers it 1; R1 record ran; R2 R2 a committee manager deciding an expulsion appeal 42501, a commissioner
-- 1; R3 a second appeal of the suspension refused, an appeal of the extension went in, a second appeal of the extension
-- refused, the notice says so true, extended_at stamped true; R4 a committee manager lifting a departure suspension with
-- no appeal 42501, after the appeal was granted true, a commissioner with no appeal true; R5 a second open trade request
-- 42501, one after the first is answered true, with five league cases open a trade request went in and a sixth
-- complaint refused; R6 a seat reads a Season 1 request 0, opens its thread false, answers it 0; this season's: reads 1,
-- opens true, answers 1; the league read carries extended_at true". A run of R0 alone came first and found the same. A
-- first full run failed R3 as written: its probe suspension was issued and extended in one transaction, where now() is one
-- instant, so the extension carried the suspension's own time; the probe now issues it a day earlier (a real extension
-- always comes later). Afterwards production had no extended_at or appeal_of column, the old one-appeal index, no
-- Season 2 roster spot, no seated Owner and no rehearsal row: nothing stuck.

begin;

do $setup$
declare k uuid; cm uuid; a uuid; b uuid; g uuid; m uuid; t1 uuid; t2 uuid; s1 uuid; cur uuid;
begin
  select p.id into k from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1;
  select c.manager_profile_id into cm from public.committees c join public.profiles p on p.id = c.manager_profile_id
   where p.role = 'staff' and not p.banned and public.is_any_committee_manager(p.id) order by c.key limit 1;
  select p.id into a from public.profiles p where p.role = 'member' and not p.banned
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id)
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id) order by p.id limit 1;
  select p.id into b from public.profiles p where p.banned and p.role = 'member' order by p.id limit 1;
  select p.id into g from public.profiles p where p.role = 'member' and not p.banned and p.id <> a
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id)
     and not exists (select 1 from public.teams x where p.id in (x.owner_profile_id, x.gm_profile_id, x.agm_profile_id))
   order by p.id desc limit 1;
  select se.id into s1 from public.seasons se where se.status = 'complete' order by se.number desc limit 1;
  cur := public.current_season_id();
  select rs.profile_id, rs.team_id into m, t1 from public.roster_spots rs join public.profiles p on p.id = rs.profile_id
   where rs.season_id = s1 and p.role = 'member' and not p.banned and p.id not in (a, g)
     and not exists (select 1 from public.teams x where p.id in (x.owner_profile_id, x.gm_profile_id, x.agm_profile_id))
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id)
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id)
   order by rs.profile_id limit 1;
  select x.id into t2 from public.teams x where x.id <> t1 and x.owner_profile_id is null and x.gm_profile_id is null and x.agm_profile_id is null order by x.id limit 1;
  if k is null or cm is null or a is null or b is null or g is null or m is null or t1 is null or t2 is null or s1 is null or cur is null then
    raise exception 'setup: K, CM, A, B, G, M, T1, T2, Season 1 or the current season not found';
  end if;
  perform set_config('rh.k', k::text, true); perform set_config('rh.cm', cm::text, true); perform set_config('rh.a', a::text, true);
  perform set_config('rh.b', b::text, true); perform set_config('rh.g', g::text, true); perform set_config('rh.m', m::text, true);
  perform set_config('rh.t1', t1::text, true); perform set_config('rh.t2', t2::text, true); perform set_config('rh.s1', s1::text, true);
  perform set_config('rh.cur', cur::text, true);
end $setup$;

-- a helper for the probes only: M's Season 2 roster spot on T1, as the league's own jobs would place it
create function pg_temp.rh_spot(p_m uuid, p_t uuid, p_s uuid) returns void language plpgsql as $f$
begin
  perform set_config('app.role_grant', 'on', true);
  insert into public.roster_spots (season_id, team_id, profile_id, jersey_number, position)
    select p_s, p_t, p_m, 98, rs.position from public.roster_spots rs where rs.profile_id = p_m order by rs.created_at desc limit 1;
  perform set_config('app.role_grant', '', true);
end $f$;

do $r0$
declare k uuid := current_setting('rh.k'); cm uuid := current_setting('rh.cm'); a uuid := current_setting('rh.a'); b uuid := current_setting('rh.b');
  g uuid := current_setting('rh.g'); m uuid := current_setting('rh.m'); t1 uuid := current_setting('rh.t1'); t2 uuid := current_setting('rh.t2');
  s1 uuid := current_setting('rh.s1'); cur uuid := current_setting('rh.cur'); got text := ''; ap uuid; sid uuid; tr uuid; tr2 uuid; n int; e text; i int;
begin
  begin   -- R2
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, subject, details) values (b, 'appeal', 'commissioner', 'Appeal of my expulsion', 'rehearsal') returning id into ap;
    perform set_config('request.jwt.claims', json_build_object('sub', cm, 'role', 'authenticated')::text, true);
    update public.action_requests set status = 'denied', response = 'Rehearsal statement.', updated_at = now() where id = ap; get diagnostics n = row_count;
    execute 'reset role';
    got := got || 'R2 a committee manager denied an expulsion appeal ' || n;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || 'R2 ERR ' || sqlerrm; end if; end;
  begin   -- R3
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue) values (a, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice') returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, subject, details, suspension_id) values (a, 'appeal', 'commissioner', 'Suspension', 'rehearsal', sid);
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
    perform public.extend_suspension(sid, null, 1, 'rehearsal extension', null);
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    begin insert into public.action_requests (profile_id, type, route, subject, details, suspension_id) values (a, 'appeal', 'commissioner', 'Extension', 'rehearsal', sid); e := 'went in';
    exception when others then e := 'refused'; end;
    execute 'reset role';
    got := got || '; R3 an appeal of the extension after one of the suspension ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; R3 ERR ' || sqlerrm; end if; end;
  begin   -- R4
    insert into public.suspensions (profile_id, reason, mode, until_season, scope, venue, grounds) values (g, 'rehearsal', 'seasons', 2, 'play', 'ice', 'departure') returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', cm, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    perform public.lift_suspension(sid);
    execute 'reset role';
    got := got || '; R4 a committee manager lifted a departure suspension with no appeal ' || ((select status from public.suspensions where id = sid) = 'lifted');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; R4 ERR ' || sqlerrm; end if; end;
  begin   -- R5
    perform pg_temp.rh_spot(m, t1, cur);
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (m, 'trade_request', 'manager', t1, 'Trade request', 'rehearsal') returning id into tr;
    begin insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (m, 'trade_request', 'manager', t1, 'Again', 'rehearsal'); e := 'went in';
    exception when others then e := 'refused'; end;
    execute 'reset role';
    got := got || '; R5 a second open trade request ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; R5 ERR ' || sqlerrm; end if; end;
  begin   -- R5, the league office cap
    perform pg_temp.rh_spot(m, t1, cur);
    for i in 1 .. 5 loop
      insert into public.action_requests (profile_id, type, route, subject, details, created_at) values (m, 'complaint', 'commissioner', 'Rehearsal ' || i, 'rehearsal', now() - interval '1 hour');
    end loop;
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (m, 'trade_request', 'manager', t1, 'Trade request', 'rehearsal'); e := 'went in';
    exception when others then e := 'refused'; end;
    execute 'reset role';
    got := got || ', with five league cases open a trade request ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; R5 cap ERR ' || sqlerrm; end if; end;
  begin   -- R6
    update public.teams set owner_profile_id = g where id = t2;
    insert into public.action_requests (profile_id, type, route, team_id, season_id, subject, details) values (a, 'trade_request', 'manager', t2, s1, 'Old request', 'rehearsal') returning id into tr;
    perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    select count(*) into n from public.action_requests where id = tr;
    got := got || '; R6 a seat reads a Season 1 request ' || n || ', opens its thread ' || public.can_see_request(tr);
    update public.action_requests set status = 'denied', response = 'Rehearsal statement.', updated_at = now() where id = tr; get diagnostics n = row_count;
    execute 'reset role';
    got := got || ', answers it ' || n;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; R6 ERR ' || sqlerrm; end if; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if got <> 'R2 a committee manager denied an expulsion appeal 1; R3 an appeal of the extension after one of the suspension refused; R4 a committee manager lifted a departure suspension with no appeal true; R5 a second open trade request went in, with five league cases open a trade request refused; R6 a seat reads a Season 1 request 1, opens its thread true, answers it 1' then
    raise exception 'R0: not as found: %', got;
  end if;
  perform set_config('rh.log', 'R0 before: ' || got, true);
end $r0$;

-- >>> record
alter table public.suspensions add column if not exists extended_at timestamptz;
comment on column public.suspensions.extended_at is
  'v4.98 (R3): when the suspension was last extended (extend_suspension); an extension is a new decision, appealable once on its own (Rule 7.6)';
alter table public.action_requests add column if not exists appeal_of timestamptz;
comment on column public.action_requests.appeal_of is
  'v4.98 (R3): the decision an appeal contests: its suspension''s created_at, or extended_at once extended (link_appeal sets it)';

do $patch$
declare
  v_fn text[] := array['public.extend_suspension(uuid,integer,integer,text,text[])', 'public.extend_suspension(uuid,integer,integer,text,text[])',
                       'public.extend_suspension(uuid,integer,integer,text,text[])', 'public.link_appeal()', 'public.link_appeal()',
                       'public.guard_action_request_flood()', 'public.guard_action_request_flood()', 'public.guard_action_request_flood()',
                       'public.guard_appeal_decider()', 'public.lift_suspension(uuid)', 'public.can_see_request(uuid)',
                       'public.s2_league(integer,text[],uuid[])'];
  v_old text[] := array[
    $o$    update public.suspensions set games_total = games_total + p_games,
$o$,
    $o$    update public.suspensions set ends_at = v_new,
$o$,
    $o$    ' You may appeal at any time (Rule 7.6).', 'rulebook', null);$o$,
    $o$    if exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = new.suspension_id) then
      raise exception 'You have already appealed this suspension. Each suspension may be appealed once (Rule 7.6).';
    end if;
$o$,
    $o$  else
    new.dept := coalesce(new.dept, 'officiating');$o$,
    $o$  if public.is_commissioner() or public.is_staff() or coalesce(current_setting('app.abandonment_case', true), '') = '1' then return new; end if;
$o$,
    $o$  if v_open >= 5 and not (new.type = 'forfeit_appeal'$o$,
    $o$               and not exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = x.id)))) then$o$,
    $o$  if new.suspension_id is not null then
    select * into s from public.suspensions where id = new.suspension_id;$o$,
    $o$  if not (public.is_commissioner() or public.is_any_committee_manager(auth.uid())$o$,
    $o$      or (r.route = 'manager' and public.is_gm_of(r.team_id))
$o$,
    $o$                  'lifted_at', x.lifted_at, 'created_at', x.created_at)$o$];
  v_new text[] := array[
    $n$    /* v4.98 (commissioner, 2026-12-02, ruling R3): an extension is a new decision, appealable once on its own */
    update public.suspensions set games_total = games_total + p_games, extended_at = now(),
$n$,
    $n$    update public.suspensions set ends_at = v_new, extended_at = now(),   /* v4.98 (R3) */
$n$,
    $n$    ' An extension is a new decision: you may appeal it on its own, once, at any time (Rule 7.6).', 'rulebook', null);   /* v4.98 (R3) */$n$,
    $n$    /* v4.98 (commissioner, 2026-12-02, ruling R3: an extension is a new decision, appealable once on its own): an appeal
       records the decision it contests, the suspension as issued or as last extended, and each decision is appealed once
       (the index action_requests_one_appeal_per_decision). One filer's filings are counted one at a time (the flood
       guard's lock, taken here too: that guard lets staff and commissioners through before it) */
    perform pg_advisory_xact_lock(hashtext('action_requests:' || new.profile_id::text));
    new.appeal_of := coalesce(s.extended_at, s.created_at);
    if exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = new.suspension_id
                and a.appeal_of is not distinct from new.appeal_of) then
      raise exception 'You have already appealed this decision. Each decision may be appealed once, and an extension is a new decision you may appeal on its own (Rule 7.6).';
    end if;
$n$,
    $n$  else
    new.appeal_of := null;   /* v4.98 (R3): an appeal that names no suspension contests no recorded decision */
    new.dept := coalesce(new.dept, 'officiating');$n$,
    $n$  /* v4.98 (commissioner, 2026-12-02, ruling R5): one open trade request per player at a time, counted on route manager,
     for every filer (staff and commissioners included, so before their return below) and under the per-member lock. The
     league office's cap below does not count or apply to one: a club's request is the club's to close (F3, appeals-cases 2) */
  if new.route = 'manager' then
    perform pg_advisory_xact_lock(hashtext('action_requests:' || new.profile_id::text));
    if exists (select 1 from public.action_requests a where a.profile_id = new.profile_id and a.route = 'manager'
                and a.status not in ('resolved', 'denied')) then
      raise exception 'You already have an open trade request. Your club''s front office answers it before you file another (Rule 2.3).'
        using errcode = '42501';
    end if;
  end if;
  if public.is_commissioner() or public.is_staff() or coalesce(current_setting('app.abandonment_case', true), '') = '1' then return new; end if;
$n$,
    $n$  if v_open >= 5 and coalesce(new.route, '') <> 'manager' and not (new.type = 'forfeit_appeal'$n$,
    $n$               and not exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = x.id
                                and a.appeal_of is not distinct from coalesce(x.extended_at, x.created_at))))) then   /* v4.98 (R3): this decision */$n$,
    $n$  /* v4.98 (commissioner, 2026-12-02, ruling R2): only a commissioner decides the appeal of a ban, and for a ban entered
     from November 30, 2026, enters the result of a new vote (Rules 7.2 and 7.6). The ban screen's appeal names no
     suspension, so an appeal with none, from a member banned when it is decided, is an expulsion appeal; a committee
     manager could close one, and could not have lifted the ban had they granted it (unban_player) */
  if new.suspension_id is null and exists (select 1 from public.profiles p where p.id = new.profile_id and p.banned) then
    raise exception 'An appeal of an expulsion is decided only by a commissioner; for a ban entered on or after November 30, 2026, the commissioner enters the result of a new vote of league staff and the commissioners (Rules 7.2 and 7.6).'
      using errcode = '42501';
  end if;
  if new.suspension_id is not null then
    select * into s from public.suspensions where id = new.suspension_id;$n$,
    $n$  /* v4.98 (commissioner, 2026-12-02, ruling R4): a suspension for leaving the league Discord (Rule 7.2 paragraph 7) is
     lifted only once the member's appeal of it is granted (Rule 7.6 paragraph 3); a commissioner keeps the power to lift
     one at any time */
  if not public.is_commissioner() and coalesce(s.grounds, '') = 'departure'
     and not exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = p_id and a.status = 'resolved') then
    raise exception 'A suspension for leaving the league Discord is lifted only when the member''s appeal of it is granted (Rules 7.2 and 7.6). Grant the appeal first; a commissioner may lift it at any time.'
      using errcode = '42501';
  end if;
  if not (public.is_commissioner() or public.is_any_committee_manager(auth.uid())$n$,
    $n$      /* v4.98 (commissioner, 2026-12-02, ruling R6): a club's seats read only the current season's trade requests, so a
         later front office does not read what players wrote to an earlier one (Rule 2.3) */
      or (r.route = 'manager' and public.is_gm_of(r.team_id) and r.season_id = (select public.current_season_id()))
$n$,
    $n$                  'lifted_at', x.lifted_at, 'created_at', x.created_at,
                  'extended_at', (select s.extended_at from public.suspensions s where s.id = x.id))   /* v4.98 (R3): the appeal form tells a decision already appealed */$n$];
  v_def text; v_out text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_fn, 1) <> array_length(v_new, 1) then
    raise exception 'v4.98: % functions, % anchors, % replacements', array_length(v_fn, 1), array_length(v_old, 1), array_length(v_new, 1);
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v4.98: anchor % in % matched % times', i, v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v4.98: % changed by more than patch %', v_fn[i], i; end if;
  end loop;
end $patch$;

-- R3: one appeal per decision. No appeal is linked to a suspension yet and no suspension has been extended (production,
-- 2026-12-02), so nothing needs a value before the index; the self-checks below hold that.
drop index if exists public.action_requests_one_appeal_per_suspension;
create unique index if not exists action_requests_one_appeal_per_decision on public.action_requests (suspension_id, appeal_of) nulls not distinct
  where type = 'appeal' and suspension_id is not null;

-- R6: the seats' clause in the two policies; everything else in them is as it was (v4.93), with the helpers named by schema
alter policy ar_read on public.action_requests using (
  (profile_id = (select auth.uid())) or public.is_commissioner()
  or (coalesce(route, '') <> 'manager' and public.is_staff() and not public.is_media_only_staff((select auth.uid())))
  or (route = 'manager' and public.is_gm_of(team_id) and season_id = (select public.current_season_id()))   -- v4.98 (R6)
  or (type = 'forfeit_appeal' and public.is_gm_of(team_id))
  or (type = 'stats_correction' and public.is_gm_of(team_id)));
alter policy ar_update on public.action_requests using (
  public.is_commissioner()
  or (public.is_staff() and not public.is_media_only_staff((select auth.uid()))
      and target_profile_id is distinct from (select auth.uid()) and profile_id is distinct from (select auth.uid()))
  or (route = 'manager' and public.is_gm_of(team_id) and season_id = (select public.current_season_id())));   -- v4.98 (R6)

do $check$
declare d text;
begin
  d := pg_get_functiondef('public.extend_suspension(uuid,integer,integer,text,text[])'::regprocedure);
  if (length(d) - length(replace(d, 'extended_at = now()', ''))) / length('extended_at = now()') <> 2
     or position('You may appeal at any time (Rule 7.6).' in d) > 0 then raise exception 'v4.98 check: extend_suspension'; end if;
  d := pg_get_functiondef('public.link_appeal()'::regprocedure);
  if position('new.appeal_of := coalesce(s.extended_at, s.created_at);' in d) = 0 or position('new.appeal_of := null;' in d) = 0 then
    raise exception 'v4.98 check: link_appeal';
  end if;
  d := pg_get_functiondef('public.guard_action_request_flood()'::regprocedure);
  if position('if new.route = ''manager'' then' in d) = 0 or position('coalesce(new.route, '''') <> ''manager''' in d) = 0
     or position('a.appeal_of is not distinct from coalesce(x.extended_at, x.created_at)' in d) = 0 then
    raise exception 'v4.98 check: guard_action_request_flood';
  end if;
  if position('An appeal of an expulsion is decided only by a commissioner' in pg_get_functiondef('public.guard_appeal_decider()'::regprocedure)) = 0 then
    raise exception 'v4.98 check: guard_appeal_decider';
  end if;
  if position('coalesce(s.grounds, '''') = ''departure''' in pg_get_functiondef('public.lift_suspension(uuid)'::regprocedure)) = 0 then
    raise exception 'v4.98 check: lift_suspension';
  end if;
  if position('r.season_id = (select public.current_season_id())' in pg_get_functiondef('public.can_see_request(uuid)'::regprocedure)) = 0 then
    raise exception 'v4.98 check: can_see_request';
  end if;
  if position('''extended_at'', (select s.extended_at from public.suspensions s where s.id = x.id)' in pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure)) = 0 then
    raise exception 'v4.98 check: s2_league';
  end if;
  if exists (select 1 from pg_indexes where indexname = 'action_requests_one_appeal_per_suspension')
     or not exists (select 1 from pg_indexes where indexname = 'action_requests_one_appeal_per_decision' and indexdef ~* 'nulls not distinct') then
    raise exception 'v4.98 check: the one-appeal index';
  end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'action_requests' and policyname in ('ar_read', 'ar_update')
        and qual ~ 'current_season_id') <> 2 then
    raise exception 'v4.98 check: ar_read and ar_update';
  end if;
  if exists (select 1 from public.admin_audit where action = 'suspension_extended')
     or exists (select 1 from public.action_requests where type = 'appeal' and suspension_id is not null and appeal_of is null) then
    raise exception 'v4.98 check: an extension or a linked appeal predates the new columns; give it its value before the index';
  end if;
end $check$;
-- <<< record

do $r2$
declare k uuid := current_setting('rh.k'); cm uuid := current_setting('rh.cm'); a uuid := current_setting('rh.a'); b uuid := current_setting('rh.b');
  g uuid := current_setting('rh.g'); m uuid := current_setting('rh.m'); t1 uuid := current_setting('rh.t1'); t2 uuid := current_setting('rh.t2');
  s1 uuid := current_setting('rh.s1'); cur uuid := current_setting('rh.cur'); got text := ''; ap uuid; sid uuid; sid2 uuid; tr uuid; tr2 uuid;
  n int; e text; e2 text; i int; j jsonb;
begin
  begin   -- R2: only a commissioner decides an expulsion appeal
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, subject, details) values (b, 'appeal', 'commissioner', 'Appeal of my expulsion', 'rehearsal') returning id into ap;
    perform set_config('request.jwt.claims', json_build_object('sub', cm, 'role', 'authenticated')::text, true);
    begin update public.action_requests set status = 'denied', response = 'Rehearsal statement.', updated_at = now() where id = ap; e := 'went in';
    exception when others then get stacked diagnostics e = returned_sqlstate; end;
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
    update public.action_requests set status = 'denied', response = 'Rehearsal statement.', updated_at = now() where id = ap; get diagnostics n = row_count;
    execute 'reset role';
    got := got || 'R2 a committee manager deciding an expulsion appeal ' || e || ', a commissioner ' || n;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || 'R2 ERR ' || sqlerrm; end if; end;

  begin   -- R3: an extension is appealed once on its own; the notice says so. Issued a day earlier: in one transaction
          -- now() is one instant, and a real extension always comes after the suspension it extends
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue, created_at) values (a, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice', now() - interval '1 day') returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, subject, details, suspension_id) values (a, 'appeal', 'commissioner', 'Suspension', 'rehearsal', sid);
    begin insert into public.action_requests (profile_id, type, route, subject, details, suspension_id) values (a, 'appeal', 'commissioner', 'Again', 'rehearsal', sid); e := 'went in';
    exception when others then e := 'refused'; end;
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
    perform public.extend_suspension(sid, null, 1, 'rehearsal extension', null);
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    begin insert into public.action_requests (profile_id, type, route, subject, details, suspension_id) values (a, 'appeal', 'commissioner', 'Extension', 'rehearsal', sid); e2 := 'went in';
    exception when others then e2 := 'refused ' || sqlerrm; end;
    execute 'reset role';
    got := got || '; R3 a second appeal of the suspension ' || e || ', an appeal of the extension ' || e2;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin insert into public.action_requests (profile_id, type, route, subject, details, suspension_id) values (a, 'appeal', 'commissioner', 'Extension again', 'rehearsal', sid); e := 'went in';
    exception when others then e := 'refused'; end;
    execute 'reset role';
    got := got || ', a second appeal of the extension ' || e
               || ', the notice says so ' || exists (select 1 from public.notifications where profile_id = a and body like '%An extension is a new decision: you may appeal it on its own, once%')
               || ', extended_at stamped ' || ((select extended_at from public.suspensions where id = sid) is not null);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; R3 ERR ' || sqlerrm; end if; end;

  begin   -- R4: a departure suspension is lifted only after a granted appeal; a commissioner may lift one at any time
    insert into public.suspensions (profile_id, reason, mode, until_season, scope, venue, grounds) values (g, 'rehearsal', 'seasons', 2, 'play', 'ice', 'departure') returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', cm, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin perform public.lift_suspension(sid); e := 'went in'; exception when others then get stacked diagnostics e = returned_sqlstate; end;
    perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true);
    insert into public.action_requests (profile_id, type, route, subject, details, suspension_id) values (g, 'appeal', 'commissioner', 'Departure', 'rehearsal', sid) returning id into ap;
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
    update public.action_requests set status = 'resolved', response = 'Rehearsal statement: granted.', updated_at = now() where id = ap;
    perform set_config('request.jwt.claims', json_build_object('sub', cm, 'role', 'authenticated')::text, true);
    perform public.lift_suspension(sid);
    execute 'reset role';
    got := got || '; R4 a committee manager lifting a departure suspension with no appeal ' || e || ', after the appeal was granted '
               || ((select status from public.suspensions where id = sid) = 'lifted');
    insert into public.suspensions (profile_id, reason, mode, until_season, scope, venue, grounds) values (a, 'rehearsal', 'seasons', 2, 'play', 'ice', 'departure') returning id into sid2;
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    perform public.lift_suspension(sid2);
    execute 'reset role';
    got := got || ', a commissioner with no appeal ' || ((select status from public.suspensions where id = sid2) = 'lifted');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; R4 ERR ' || sqlerrm; end if; end;

  begin   -- R5: one open trade request; a new one once it is answered
    perform pg_temp.rh_spot(m, t1, cur);
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (m, 'trade_request', 'manager', t1, 'Trade request', 'rehearsal') returning id into tr;
    begin insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (m, 'trade_request', 'manager', t1, 'Again', 'rehearsal'); e := 'went in';
    exception when others then get stacked diagnostics e = returned_sqlstate; end;
    execute 'reset role';
    update public.action_requests set status = 'denied', response = 'Rehearsal statement.', updated_at = now() where id = tr;
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, team_id, subject, details, created_at) values (m, 'trade_request', 'manager', t1, 'After the answer', 'rehearsal', now()) returning id into tr2;
    execute 'reset role';
    got := got || '; R5 a second open trade request ' || e || ', one after the first is answered ' || (tr2 is not null);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; R5 ERR ' || sqlerrm; end if; end;
  begin   -- R5: the league office cap does not apply to a trade request, and still applies to a complaint
    perform pg_temp.rh_spot(m, t1, cur);
    for i in 1 .. 5 loop
      insert into public.action_requests (profile_id, type, route, subject, details, created_at) values (m, 'complaint', 'commissioner', 'Rehearsal ' || i, 'rehearsal', now() - interval '1 hour');
    end loop;
    perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (m, 'trade_request', 'manager', t1, 'Trade request', 'rehearsal'); e := 'went in';
    exception when others then e := 'refused'; end;
    begin insert into public.action_requests (profile_id, type, route, subject, details) values (m, 'complaint', 'commissioner', 'Sixth', 'rehearsal'); e2 := 'went in';
    exception when others then e2 := 'refused'; end;
    execute 'reset role';
    got := got || ', with five league cases open a trade request ' || e || ' and a sixth complaint ' || e2;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; R5 cap ERR ' || sqlerrm; end if; end;

  begin   -- R6: a seat reads and answers only this season's requests
    update public.teams set owner_profile_id = g where id = t2;
    insert into public.action_requests (profile_id, type, route, team_id, season_id, subject, details) values (a, 'trade_request', 'manager', t2, s1, 'Old request', 'rehearsal') returning id into tr;
    insert into public.action_requests (profile_id, type, route, team_id, season_id, subject, details) values (b, 'trade_request', 'manager', t2, cur, 'This season', 'rehearsal') returning id into tr2;
    perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    select count(*) into n from public.action_requests where id = tr;
    got := got || '; R6 a seat reads a Season 1 request ' || n || ', opens its thread ' || public.can_see_request(tr);
    update public.action_requests set status = 'denied', response = 'Rehearsal statement.', updated_at = now() where id = tr; get diagnostics n = row_count;
    got := got || ', answers it ' || n;
    select count(*) into n from public.action_requests where id = tr2;
    got := got || '; this season''s: reads ' || n || ', opens ' || public.can_see_request(tr2);
    update public.action_requests set status = 'denied', response = 'Rehearsal statement.', updated_at = now() where id = tr2; get diagnostics n = row_count;
    execute 'reset role';
    got := got || ', answers ' || n;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; R6 ERR ' || sqlerrm; end if; end;

  begin   -- R3: the league read carries extended_at
    j := public.s2_league(null, array['suspensions'], null);
    got := got || '; the league read carries extended_at ' || coalesce((j -> 'suspensions' -> 0) ? 'extended_at', false);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; s2_league ERR ' || sqlerrm; end if; end;

  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if got <> 'R2 a committee manager deciding an expulsion appeal 42501, a commissioner 1'
      || '; R3 a second appeal of the suspension refused, an appeal of the extension went in, a second appeal of the extension refused, the notice says so true, extended_at stamped true'
      || '; R4 a committee manager lifting a departure suspension with no appeal 42501, after the appeal was granted true, a commissioner with no appeal true'
      || '; R5 a second open trade request 42501, one after the first is answered true, with five league cases open a trade request went in and a sixth complaint refused'
      || '; R6 a seat reads a Season 1 request 0, opens its thread false, answers it 0; this season''s: reads 1, opens true, answers 1'
      || '; the league read carries extended_at true' then
    raise exception 'R2: not as expected: %', got;
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 ' || got, true);
end $r2$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
