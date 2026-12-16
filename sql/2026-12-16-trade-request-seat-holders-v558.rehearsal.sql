-- Rehearsal for sql/2026-12-16-trade-request-seat-holders-v558.sql. The main session runs it on production as ONE execute_sql
-- call: one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2).
-- Agents never run it. Each pass undoes itself (SQLSTATE ZZ001, caught by that code alone); a refusal a pass expects is
-- caught by its own code (42501) and recorded. Bells, queued DMs (discord_dms) and pg_net calls the filings and replies make
-- are written inside the transaction and roll back with it, so nothing leaves.
--
-- The record's text from "do $pre$" on is carried below byte for byte between the markers
-- (tools/trade-request-seat-holders-v558.test.cjs pins it).
--
-- S a member who holds a club seat and is rostered on that club this season; P a member rostered this season who holds no
-- seat. Each run (B, the live definitions before the record; A, after it) makes four passes:
--   T1 S files a trade request as themselves (the API's role and claims).
--   T2 P files one as themselves: it must still be filed, routed to P's own club's front office.
--   T3 a trade request of S's with S's club this season, written by the rehearsal (filed open, then denied with a statement,
--      as guard_decision_statement asks); then S replies on it as themselves. Before: the reply reopens it. After: it stays
--      closed.
--   T4 the same for P: the reply reopens it, before and after.
--
-- REHEARSAL (2026-12-16, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): B
-- {"t1": "filed", "t2": "filed", "t3": "reviewing", "t4": "reviewing", "t1_route": "manager", "t2_route": "manager",
-- "t1_own_club": true, "t2_own_club": true}; A {"t1": "refused", "t2": "filed", "t3": "denied", "t4": "reviewing",
-- "t1_words": "Owners, General Managers and Assistant General Managers cannot request a trade: a manager may not be traded
-- while they hold the seat (Rules 2.3 and 2.6). Step down from your club seat first, then file the request.", "t2_route":
-- "manager", "t2_own_club": true}". A first run stopped at T3's own setup (guard_decision_statement refuses a request
-- filed decided); T3 and T4 now file it open, then decide it.

begin;

do $setup$
declare s uuid; sc uuid; p uuid; pc uuid;
begin
  select x.seat, t.id into s, sc
    from public.teams t cross join lateral unnest(array[t.agm_profile_id, t.gm_profile_id, t.owner_profile_id]) x(seat)
    join public.profiles pr on pr.id = x.seat and pr.role = 'member' and not pr.banned
   where x.seat is not null and public._club_this_season(x.seat) = t.id
   order by x.seat limit 1;
  select rs.profile_id, rs.team_id into p, pc
    from public.roster_spots rs join public.profiles pr on pr.id = rs.profile_id and pr.role = 'member' and not pr.banned
   where rs.season_id = public.current_season_id() and not public.holds_club_seat(rs.profile_id)
     and public._club_this_season(rs.profile_id) = rs.team_id
   order by rs.profile_id limit 1;
  if s is null or p is null then raise exception 'setup: a subject was not found'; end if;
  if not public.holds_club_seat(s) or public.holds_club_seat(p) then raise exception 'setup: the subjects are not a seat holder and a player'; end if;
  perform set_config('rh.s', s::text, true); perform set_config('rh.sc', sc::text, true);
  perform set_config('rh.p', p::text, true); perform set_config('rh.pc', pc::text, true);
end $setup$;

create function pg_temp.rh_probe() returns jsonb language plpgsql as $f$
declare
  s uuid := current_setting('rh.s'); sc uuid := current_setting('rh.sc'); p uuid := current_setting('rh.p'); pc uuid := current_setting('rh.pc');
  out jsonb := '{}'; tr uuid; st text; rt text; tm uuid; who uuid; k text;
begin
  -- T1 and T2: a filing by S, then by P, each as themselves
  foreach k in array array['t1', 't2'] loop
    who := case k when 't1' then s else p end;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      begin
        insert into public.action_requests (profile_id, type, subject, details) values (who, 'trade_request', 'Trade request', 'rehearsal') returning id into tr;
        select a.route, a.team_id into rt, tm from public.action_requests a where a.id = tr;
        out := out || jsonb_build_object(k, 'filed', k || '_route', rt, k || '_own_club', tm = case k when 't1' then sc else pc end);
      exception when sqlstate '42501' then
        out := out || jsonb_build_object(k, 'refused', k || '_words', sqlerrm);
      end;
      execute 'reset role'; perform set_config('request.jwt.claims', '', true);
      raise exception using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
  end loop;
  -- T3 and T4: the filer's reply on their own decided request, S's then P's
  foreach k in array array['t3', 't4'] loop
    who := case k when 't3' then s else p end;
    begin
      execute 'reset role'; perform set_config('request.jwt.claims', '', true);
      insert into public.action_requests (profile_id, type, route, team_id, season_id, subject, details)
        values (who, 'trade_request', 'manager', case k when 't3' then sc else pc end, public.current_season_id(), 'Trade request', 'rehearsal')
        returning id into tr;
      update public.action_requests set status = 'denied', response = 'Rehearsal decision.' where id = tr;   -- filed open, then decided (guard_decision_statement)
      perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
      insert into public.action_messages (request_id, author_id, body) values (tr, who, 'rehearsal reply');
      execute 'reset role'; perform set_config('request.jwt.claims', '', true);
      select a.status into st from public.action_requests a where a.id = tr;
      out := out || jsonb_build_object(k, st);
      raise exception using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
  end loop;
  return out;
end $f$;

do $rb$ begin perform set_config('rh.b', pg_temp.rh_probe()::text, true); end $rb$;

-- >>> record
do $pre$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.guard_case_insert()'::regprocedure) is distinct from '6c2ac9d7a26a35ebc4b47f6477c196c6'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.notify_action_message()'::regprocedure) is distinct from 'e97811ca7fe1482f065d0f8b6976f762'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.holds_club_seat(uuid)'::regprocedure) is distinct from '8a034fd0f287319476eb55f294adc927' then
    raise exception 'v5.58 seat holders: guard_case_insert, notify_action_message or holds_club_seat is not the definition this record was written against (read 2026-12-16)';
  end if;
end $pre$;

do $patch$
declare
  v_fn text[] := array['public.guard_case_insert()', 'public.notify_action_message()'];
  v_old text[] := array[
    $o$    new.route := 'manager';
    v_season := new.season_id;
$o$,
    $o$                and public._open_trade_request(r.profile_id, new.request_id) is null)) then
$o$];
  v_new text[] := array[
    $n$    new.route := 'manager';
    v_season := new.season_id;
    /* v5.58 (commissioner, 2026-12-03, "Yes, send all", ruling R11: seat holders get no trade request card): a member who
       holds an Owner, General Manager or Assistant General Manager seat files no trade request (Rule 2.3). A manager may not
       be traded while they hold the seat (Rule 2.6), and the request would go to their own front office. The seat is read at
       the time of the request (public.holds_club_seat, the application doors' one definition), so a page that could not read
       it (the eighth review of v5.57: a refused seat lookup read as no seat) cannot file one */
    if public.holds_club_seat(new.profile_id) then
      raise exception 'Owners, General Managers and Assistant General Managers cannot request a trade: a manager may not be traded while they hold the seat (Rules 2.3 and 2.6). Step down from your club seat first, then file the request.'
        using errcode = '42501';
    end if;
$n$,
    $n$                and public._open_trade_request(r.profile_id, new.request_id) is null
                /* v5.58 (ruling R11): nor while its filer holds a club seat (a seat taken since the request was decided), so
                   a reply never makes a seat holder's request open again; guard_case_insert refuses them a new one */
                and not public.holds_club_seat(r.profile_id))) then
$n$];
  i int; d text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_old, 1) <> array_length(v_new, 1) then
    raise exception 'v5.58 seat holders: the patch arrays differ in length';
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    d := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(d) - length(replace(d, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v5.58 seat holders: anchor % in % matched % times', i, v_fn[i], n; end if;
    d := replace(d, v_old[i], v_new[i]);
    if position(v_new[i] in d) = 0 then raise exception 'v5.58 seat holders: patch % in % did not take', i, v_fn[i]; end if;
    execute d;
  end loop;
end $patch$;

-- self-checks: each must hold, or the migration fails and nothing is applied
do $chk$
declare
  g text := (select p.prosrc from pg_proc p where p.oid = 'public.guard_case_insert()'::regprocedure);
  m text := (select p.prosrc from pg_proc p where p.oid = 'public.notify_action_message()'::regprocedure);
  r text := 'if public.holds_club_seat(new.profile_id) then';
  at_check int; at_branch int; at_club int;
begin
  at_check := position(r in g);
  at_branch := position($b$if new.type = 'trade_request' then
    new.route := 'manager';$b$ in g);
  at_club := position('new.team_id := public._club_this_season(new.profile_id);' in g);
  if at_check = 0 or (length(g) - length(replace(g, r, ''))) / length(r) <> 1 then
    raise exception 'v5.58 check: guard_case_insert does not refuse a seat holder exactly once';
  end if;
  if not (at_branch > 0 and at_branch < at_check and at_check < at_club) then
    raise exception 'v5.58 check: the seat refusal is not inside the trade request branch, before the club is read';
  end if;
  if position('cannot request a trade: a manager may not be traded while they hold the seat (Rules 2.3 and 2.6).' in g) = 0 then
    raise exception 'v5.58 check: the refusal''s words';
  end if;
  if (length(m) - length(replace(m, 'and not public.holds_club_seat(r.profile_id))) then', ''))) / length('and not public.holds_club_seat(r.profile_id))) then') <> 1 then
    raise exception 'v5.58 check: notify_action_message does not keep a seat holder''s request closed';
  end if;
  if exists (select 1 from pg_proc p
              where p.oid in ('public.guard_case_insert()'::regprocedure, 'public.notify_action_message()'::regprocedure)
                and (not p.prosecdef or p.proconfig is distinct from array['search_path=""'])) then
    raise exception 'v5.58 check: a patched function is not a DEFINER with an empty search_path';
  end if;
  if has_function_privilege('anon', 'public.guard_case_insert()', 'execute') or has_function_privilege('authenticated', 'public.guard_case_insert()', 'execute')
     or has_function_privilege('anon', 'public.notify_action_message()', 'execute') or has_function_privilege('authenticated', 'public.notify_action_message()', 'execute')
     or exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                 where p.oid in ('public.guard_case_insert()'::regprocedure, 'public.notify_action_message()'::regprocedure) and a.grantee = 0) then
    raise exception 'v5.58 check: a patched function''s grants changed';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.action_requests'::regclass and t.tgname = 'ab_guard_case_insert'
                    and t.tgfoid = 'public.guard_case_insert()'::regprocedure and t.tgenabled = 'O')
     or not exists (select 1 from pg_trigger t where t.tgrelid = 'public.action_messages'::regclass and t.tgname = 'trg_action_message'
                    and t.tgfoid = 'public.notify_action_message()'::regprocedure and t.tgenabled = 'O') then
    raise exception 'v5.58 check: a patched function''s trigger is missing or disabled';
  end if;
end $chk$;
-- <<< record

do $ra$ begin perform set_config('rh.a', pg_temp.rh_probe()::text, true); end $ra$;

do $end$
declare b jsonb := current_setting('rh.b')::jsonb; a jsonb := current_setting('rh.a')::jsonb; bad text[] := '{}';
begin
  if b->>'t1' is distinct from 'filed' then bad := bad || 'B T1: the live door did not file the seat holder''s request'::text; end if;
  if b->>'t2' is distinct from 'filed' or b->>'t2_route' is distinct from 'manager' or (b->>'t2_own_club')::boolean is not true then bad := bad || 'B T2'::text; end if;
  if b->>'t3' is distinct from 'reviewing' then bad := bad || 'B T3: the live reply did not reopen'::text; end if;
  if b->>'t4' is distinct from 'reviewing' then bad := bad || 'B T4'::text; end if;
  if a->>'t1' is distinct from 'refused' or position('cannot request a trade: a manager may not be traded while they hold the seat (Rules 2.3 and 2.6).' in coalesce(a->>'t1_words', '')) = 0 then bad := bad || 'A T1: the seat holder was not refused in the record''s words'::text; end if;
  if a->>'t2' is distinct from 'filed' or a->>'t2_route' is distinct from 'manager' or (a->>'t2_own_club')::boolean is not true then bad := bad || 'A T2: the player''s request was not filed with their own club'::text; end if;
  if a->>'t3' is distinct from 'denied' then bad := bad || 'A T3: the seat holder''s reply reopened their request'::text; end if;
  if a->>'t4' is distinct from 'reviewing' then bad := bad || 'A T4: the player''s reply did not reopen their request'::text; end if;
  if cardinality(bad) > 0 then raise exception 'REHEARSAL FAILED (rolled back): %; B %; A %', array_to_string(bad, '; '), b, a; end if;
  raise exception 'REHEARSAL OK (rolled back): B %; A %', b, a;
end $end$;
