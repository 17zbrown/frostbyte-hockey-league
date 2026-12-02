-- Rehearsal for sql/2026-12-01-case-filing-rules-v493.sql. The main session runs it on production as ONE execute_sql call:
-- one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2).
-- Agents never run it. Its probes insert suspensions, cases and replies, seat a club Owner, ban a member, lock Season 2's
-- movement and file as members; they write notices and audit rows and may queue posts and DMs through pg_net and
-- discord_dms, all inside the transaction, so nothing leaves.
--
-- The record's text from "do $patch$" on is carried below byte for byte between the markers
-- (tools/case-filing-rules-v493.test.cjs pins it).
--
-- K a commissioner; S a staff member; A a member with no suspension and no case; G another member, seated as Owner of
-- club T; T2 a second club with no front office; B a banned member. Each probe runs in its own block that ends in a
-- caught 'probe' raise.
--   R0 before: A's appeal of a trade reversal is linked to A's suspension; A routes a complaint to club T and files a
--      trade request with T though not rostered there; a staffer assigns a trade request; a reply on a trade request
--      rings the commissioners and not the Owner; a banned member files a complaint; a ban with no grounds goes in; a
--      club's open trade request counts against A's cap.
--   R1 the record runs.
--   R2 after: each of those is refused or corrected, and what must keep working still does.
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: a trade reversal appeal was linked to the suspension true; a complaint went to the club true, a trade
-- request to a club A is not on went in true, a staffer claimed the trade request true; a reply rang the commissioner
-- 1 and the Owner 0; a banned member filed a complaint true, a ban went in with no grounds true; with four league
-- cases and a trade request open a complaint refused; R1 record ran; R2 P3 a trade reversal appeal stays unlinked
-- true, an appeal naming it is linked true, a second one refused, the index is there true; P5 a complaint routed to a
-- club lands with the office true in the current season true, a trade request to a club A is not on refused 42501, a
-- staffer assigning it refused 42501, ruling from it refused 42501, the commissioner may true; deadline: a trade
-- request after Season 2's movement locks refused, hint trade_requests_closed; P7 a reply on a seated club's request
-- rings the Owner 1 and the commissioner 0, on a club with no front office the commissioner 1, on a league case the
-- commissioner 1; P9 a banned member's complaint refused 42501, their appeal goes in to the office true, a ban with
-- blank grounds refused (true), with grounds true; P4 with four league cases and a trade request open a complaint went
-- in, then at five a named appeal went in, a general appeal refused (true)". A run of R0 alone came first and found
-- the same. Not exercised here: two filings sent at once (the lock and the unique index are pinned by the
-- self-checks), and a forfeit appeal past the cap (it needs a real forfeit). Afterwards production still had the old
-- link_appeal, no one-appeal index, no deadline trigger, no seated Owner and no rehearsal row: nothing stuck.

begin;

do $setup$
declare k uuid; s uuid; a uuid; g uuid; t uuid; t2 uuid; b uuid;
begin
  select p.id into k from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1;
  select p.id into s from public.profiles p where p.role = 'staff' and not p.banned and not public.is_staff_suspended(p.id) order by p.id limit 1;
  select p.id into a from public.profiles p where p.role = 'member' and not p.banned
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id)
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id) order by p.id limit 1;
  select p.id into g from public.profiles p where p.role = 'member' and not p.banned and p.id <> a
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id and q.status = 'active')
     and not exists (select 1 from public.teams x where p.id in (x.owner_profile_id, x.gm_profile_id, x.agm_profile_id))
   order by p.id desc limit 1;
  select x.id into t from public.teams x order by x.id limit 1;
  select x.id into t2 from public.teams x where x.id <> t and x.owner_profile_id is null and x.gm_profile_id is null and x.agm_profile_id is null order by x.id limit 1;
  select p.id into b from public.profiles p where p.banned and coalesce(p.ban_reason, '') <> '' order by p.id limit 1;
  if k is null or s is null or a is null or g is null or t is null or t2 is null or b is null then raise exception 'setup: K, S, A, G, T, T2 or B not found'; end if;
  perform set_config('rh.k', k::text, true); perform set_config('rh.s', s::text, true); perform set_config('rh.a', a::text, true);
  perform set_config('rh.g', g::text, true); perform set_config('rh.t', t::text, true); perform set_config('rh.t2', t2::text, true);
  perform set_config('rh.b', b::text, true);
end $setup$;

do $r0$
declare k uuid := current_setting('rh.k'); s uuid := current_setting('rh.s'); a uuid := current_setting('rh.a'); g uuid := current_setting('rh.g');
  t uuid := current_setting('rh.t'); b uuid := current_setting('rh.b'); got text := ''; sid uuid; tr uuid; ap uuid; n int; i int; e text;
begin
  begin   -- P3
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue) values (a, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice') returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, subject, details) values (a, 'appeal', 'commissioner', 'Trade reversal', 'rehearsal appeal') returning id into ap;
    execute 'reset role';
    got := got || 'a trade reversal appeal was linked to the suspension ' || ((select suspension_id from public.action_requests where id = ap) = sid);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || 'P3 ERR ' || sqlerrm; end if; end;
  begin   -- P5
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (a, 'complaint', 'manager', t, 'Rehearsal', 'rehearsal') returning id into tr;
    insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (a, 'trade_request', 'manager', t, 'Trade request', 'rehearsal') returning id into ap;
    execute 'reset role';
    got := got || '; a complaint went to the club ' || ((select route from public.action_requests where id = tr) = 'manager') || ', a trade request to a club A is not on went in ' || (ap is not null);
    perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    perform public.assign_case(ap, s);
    execute 'reset role';
    got := got || ', a staffer claimed the trade request ' || ((select assigned_to from public.action_requests where id = ap) = s);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P5 ERR ' || sqlerrm; end if; end;
  begin   -- P7
    update public.teams set owner_profile_id = g where id = t;
    insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (a, 'trade_request', 'manager', t, 'Trade request', 'rehearsal') returning id into tr;
    insert into public.action_messages (request_id, author_id, body) values (tr, a, 'rehearsal reply');
    got := got || '; a reply rang the commissioner ' || (select count(*) from public.notifications where profile_id = k and title = 'New reply on a ticket' and link_param = tr::text)
               || ' and the Owner ' || (select count(*) from public.notifications where profile_id = g and title = 'New reply on a ticket' and link_param = tr::text);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P7 ERR ' || sqlerrm; end if; end;
  begin   -- P9
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, subject, details) values (b, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal') returning id into tr;
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
    perform public.ban_player(a, '');
    execute 'reset role';
    got := got || '; a banned member filed a complaint ' || (tr is not null) || ', a ban went in with no grounds ' || ((select ban_reason from public.profiles where id = a) is null and (select banned from public.profiles where id = a));
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P9 ERR ' || sqlerrm; end if; end;
  begin   -- P4
    for i in 1 .. 4 loop
      insert into public.action_requests (profile_id, type, route, subject, details, created_at) values (a, 'complaint', 'commissioner', 'Rehearsal ' || i, 'rehearsal', now() - interval '1 hour');
    end loop;
    insert into public.action_requests (profile_id, type, route, team_id, subject, details, created_at) values (a, 'trade_request', 'manager', t, 'Trade request', 'rehearsal', now() - interval '1 hour');
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin insert into public.action_requests (profile_id, type, route, subject, details) values (a, 'complaint', 'commissioner', 'Fifth', 'rehearsal'); e := 'went in';
    exception when others then e := 'refused'; end;
    execute 'reset role';
    got := got || '; with four league cases and a trade request open a complaint ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; P4 ERR ' || sqlerrm; end if; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if got <> 'a trade reversal appeal was linked to the suspension true; a complaint went to the club true, a trade request to a club A is not on went in true, a staffer claimed the trade request true; a reply rang the commissioner 1 and the Owner 0; a banned member filed a complaint true, a ban went in with no grounds true; with four league cases and a trade request open a complaint refused' then
    raise exception 'R0: not as found: %', got;
  end if;
  perform set_config('rh.log', 'R0 before: ' || got, true);
end $r0$;

-- >>> record
do $patch$
declare
  v_fn text[] := array['public.guard_action_request_flood()', 'public.guard_action_request_flood()', 'public.guard_action_request_flood()',
                       'public.link_appeal()', 'public.assign_case(uuid,uuid)', 'public.discipline_from_case(uuid,uuid,text,integer,timestamp with time zone,integer,text,text[],text,boolean,text)',
                       'public.notify_action_message()', 'public.ban_player(uuid,text)'];
  v_old text[] := array[
    $o$  if public.is_commissioner() or public.is_staff() or coalesce(current_setting('app.abandonment_case', true), '') = '1' then return new; end if;
$o$,
    $o$    where profile_id = new.profile_id and status not in ('resolved','denied');$o$,
    $o$  if v_open >= 5 and not (new.type = 'appeal' and exists (
       select 1 from public.suspensions x
        where x.profile_id = new.profile_id and x.status <> 'lifted'
          and (new.suspension_id is null or x.id = new.suspension_id)
          and not exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = x.id))) then$o$,
    $o$  if new.suspension_id is null then
    select x.* into s from public.suspensions x
     where x.profile_id = new.profile_id and x.status <> 'lifted'
       /* v4.86 (commissioner, 2026-12-01): discipline may be appealed at any time, so no 48-hour window here */
       and not exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = x.id)
     order by x.created_at desc limit 1;   /* v4.30: the newest not yet appealed */
    if s.id is null then
      select x.* into s from public.suspensions x
       where x.profile_id = new.profile_id and x.status <> 'lifted'
         and (public.suspension_running_at(x, now()) or x.created_at > now() - interval '48 hours')
       order by x.created_at desc limit 1;
    end if;
    new.suspension_id := s.id;
  else$o$,
    $o$  if not (public.is_staff() or public.is_commissioner()) then raise exception 'Staff only.'; end if;$o$,
    $o$  if not found then raise exception 'That case no longer exists.'; end if;$o$,
    $o$    perform notify_commissioners(array[new.author_id], 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text);
    if r.route = 'manager' and r.team_id is not null then
      perform create_notification(t.gm_profile_id, 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text)
        from teams t where t.id = r.team_id and t.gm_profile_id is not null and t.gm_profile_id <> new.author_id;
    end if;$o$,
    $o$  if p_profile is null then raise exception 'No player specified.'; end if;$o$];
  v_new text[] := array[
    $n$  if public.is_commissioner() or public.is_staff() or coalesce(current_setting('app.abandonment_case', true), '') = '1' then return new; end if;
  /* v4.93 (review of v4.89, P3): one filer's filings are counted one at a time, so two sent at once cannot both pass the
     caps (each later query in this trigger takes a fresh snapshot under read committed) */
  perform pg_advisory_xact_lock(hashtext('action_requests:' || new.profile_id::text));
$n$,
    $n$    where profile_id = new.profile_id and status not in ('resolved','denied')
      and coalesce(route, '') <> 'manager';   /* v4.93 (P4): a club's trade requests are the club's to close, not the member's */$n$,
    $n$  /* v4.93 (review of v4.89, P3 and P4): past the cap go a forfeit appeal (one per game, the forfeiting club's seats,
     within 48 hours of the forfeit: guard_forfeit_appeal, Rule 7.6) and an appeal of a suspension or warning the member
     names and has not appealed; a general appeal with no suspension stays under the cap (v4.89 read any unappealed row of
     the member, which link_appeal no longer links) */
  if v_open >= 5 and not (new.type = 'forfeit_appeal'
       or (new.type = 'appeal' and new.suspension_id is not null and exists (
            select 1 from public.suspensions x
             where x.id = new.suspension_id and x.profile_id = new.profile_id and x.status <> 'lifted'
               and not exists (select 1 from public.action_requests a where a.type = 'appeal' and a.suspension_id = x.id)))) then$n$,
    $n$  if new.suspension_id is null then
    /* v4.93 (review of v4.89, P3): an appeal is linked only to the suspension or warning its filer names (the Season 2 form
       asks which). This branch linked one filed with none to the member's newest unappealed row whatever it was about, so
       an appeal of a trade reversal used up an old suspension's one appeal (Rule 7.6). Kept from that query, a ruling:
       v4.86 (commissioner, 2026-12-01): discipline may be appealed at any time, so no 48-hour window here */
    null;
  else$n$,
    $n$  if not (public.is_staff() or public.is_commissioner()) then raise exception 'Staff only.'; end if;
  /* v4.93 (review of v4.89, P5): a case routed to a club's front office (a trade request, Rule 2.3) is not the office's */
  if not public.is_commissioner() and exists (select 1 from public.action_requests a where a.id = p_request and a.route = 'manager') then
    raise exception 'A trade request is between the player and their club''s front office (Rule 2.3); the league office does not take it up.'
      using errcode = '42501';
  end if;$n$,
    $n$  if not found then raise exception 'That case no longer exists.'; end if;
  /* v4.93 (review of v4.89, P5): a case routed to a club's front office (a trade request, Rule 2.3) is not the office's */
  if not public.is_commissioner() and exists (select 1 from public.action_requests a where a.id = p_request and a.route = 'manager') then
    raise exception 'A trade request is between the player and their club''s front office (Rule 2.3); the league office does not rule on it.'
      using errcode = '42501';
  end if;$n$,
    $n$    /* v4.93 (review of v4.89, P7; Rule 2.3 and v3.23): a reply on a trade request reaches the club's three seats except
       its author, and the commissioners only when the club has no front office, as notify_action_request does; it rang
       every commissioner and only the GM. A reply on any other case reaches the league office as before */
    if r.route = 'manager' and r.team_id is not null then
      perform create_notification(v.seat, 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text)
        from (select distinct x.seat from public.teams t, unnest(array[t.owner_profile_id, t.gm_profile_id, t.agm_profile_id]) x(seat)
               where t.id = r.team_id and x.seat is not null and x.seat <> new.author_id) v;
      if not exists (select 1 from public.teams t where t.id = r.team_id
                      and coalesce(t.owner_profile_id, t.gm_profile_id, t.agm_profile_id) is not null) then
        perform notify_commissioners(array[new.author_id], 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text);
      end if;
    else
      perform notify_commissioners(array[new.author_id], 'action_reply', 'New reply on a ticket', snippet, 'actions', new.request_id::text);
    end if;$n$,
    $n$  if p_profile is null then raise exception 'No player specified.'; end if;
  /* v4.93 (review of v4.89, P9): Rule 7.2 shows the expelled member the grounds at sign-in, so a ban states them */
  if nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'Write the grounds for the ban: the member is shown them when they sign in (Rule 7.2).';
  end if;$n$];
  v_def text; v_out text; i int; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_old, 1) <> array_length(v_new, 1) then
    raise exception 'v4.93: % functions, % anchors, % replacements', array_length(v_fn, 1), array_length(v_old, 1), array_length(v_new, 1);
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v4.93: anchor % in % matched % times', i, v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v4.93: % changed by more than patch %', v_fn[i], i; end if;
  end loop;
end
$patch$;

/* P3: one appeal per suspension, held by the database itself (0 duplicates on 2026-12-01) */
create unique index if not exists action_requests_one_appeal_per_suspension on public.action_requests (suspension_id)
  where type = 'appeal' and suspension_id is not null;

/* P5 and P9: guard_case_insert, written whole (v4.89 made it; its unclaimed and dated-now rule is kept) */
create or replace function public.guard_case_insert() returns trigger
  language plpgsql security definer set search_path to '' as $fn$
declare v_season uuid;
begin
  if public.trusted_writer() or (select auth.uid()) is null then return new; end if;
  /* v4.93 (review of v4.89, P9): an expelled member keeps their session but not the league; the one filing open to them
     is an appeal (Rule 7.6), which the ban screen offers */
  if exists (select 1 from public.profiles p where p.id = new.profile_id and p.banned) and new.type is distinct from 'appeal' then
    raise exception 'Your access to the league has been revoked. The one filing open to you is an appeal of the expulsion (Rule 7.6).'
      using errcode = '42501';
  end if;
  /* v4.93 (review of v4.89, P8): a case is filed under the current season unless the site names one; the Season 2 site
     names none, and the guards that read a season (the position change cutoff) read the same one */
  new.season_id := coalesce(new.season_id, public.current_season_id());
  /* v4.93 (review of v4.89, P5): where a case goes follows its kind, for every filer through the API. A trade request goes
     to the front office of the club the filer is rostered on that season (Rule 2.3); everything else goes to the league
     office. The site sent the route and the club, and nothing checked them */
  if new.type = 'trade_request' then
    new.route := 'manager';
    v_season := new.season_id;
    if new.team_id is null or not exists (select 1 from public.roster_spots rs
                                           where rs.profile_id = new.profile_id and rs.season_id = v_season and rs.team_id = new.team_id) then
      raise exception 'A trade request goes to the front office of the club you are rostered on this season (Rule 2.3).' using errcode = '42501';
    end if;
  else
    new.route := 'commissioner';
  end if;
  if public.is_commissioner() or (public.is_staff() and not public.is_media_only_staff((select auth.uid()))) then return new; end if;
  /* v4.89 (B5): a member's case is filed unclaimed and dated now (assign_case is the door that claims one) */
  new.assigned_to := null;
  new.assigned_at := null;
  new.created_at := now();
  return new;
end $fn$;
revoke all on function public.guard_case_insert() from public, anon, authenticated;

/* P5 deadline: part 1 of db/s2-deadline (fa8c595, commissioner 2026-11-23: "Trade requests should be removed following the
   passing of the trade deadline."), the refusal alone */
create or replace function public.guard_trade_request_deadline()
returns trigger
language plpgsql
security definer
set search_path to ''
as $f$
/* v4.93 (commissioner, 2026-11-23): "Trade requests should be removed following the passing of the trade deadline."
   From Season 2 (market_on) a trade request closes with trades: once the season's moves are locked (Rule 2.4) a new one
   is refused here. The removal of the ones still open (db/s2-deadline part 2) waits for the commissioner. Season 1 passes
   untouched. */
declare v_season uuid;
begin
  if new.type <> 'trade_request' then return new; end if;
  v_season := coalesce(new.season_id, public.current_season_id());
  if v_season is null or not public.market_on(v_season) then return new; end if;
  if public.moves_locked(v_season) then
    raise exception 'Trades are closed for this season (Rule 2.4), and trade requests close with them, so a request cannot be filed now (Rule 2.3).'
      using errcode = 'check_violation', hint = 'trade_requests_closed';
  end if;
  return new;
end $f$;
revoke all on function public.guard_trade_request_deadline() from public, anon, authenticated;
drop trigger if exists trg_trade_request_deadline on public.action_requests;
create trigger trg_trade_request_deadline before insert on public.action_requests
  for each row execute function public.guard_trade_request_deadline();

do $check$
declare d text;
begin
  d := pg_get_functiondef('public.guard_action_request_flood()'::regprocedure);
  if position('pg_advisory_xact_lock(hashtext(''action_requests:'' || new.profile_id::text))' in d) = 0
     or position('coalesce(route, '''') <> ''manager''' in d) = 0 or position('new.type = ''forfeit_appeal''' in d) = 0
     or position('new.suspension_id is null or x.id = new.suspension_id' in d) > 0 then
    raise exception 'v4.93 check: guard_action_request_flood';
  end if;
  d := pg_get_functiondef('public.link_appeal()'::regprocedure);
  if position('order by x.created_at desc limit 1' in d) > 0 then raise exception 'v4.93 check: link_appeal still auto-links'; end if;
  if not exists (select 1 from pg_indexes where tablename = 'action_requests' and indexname = 'action_requests_one_appeal_per_suspension') then
    raise exception 'v4.93 check: the one-appeal index is missing';
  end if;
  if position('a.route = ''manager''' in (select pg_get_functiondef(p.oid) from pg_proc p where p.proname = 'assign_case')) = 0
     or position('a.route = ''manager''' in (select pg_get_functiondef(p.oid) from pg_proc p where p.proname = 'discipline_from_case')) = 0 then
    raise exception 'v4.93 check: an office door still takes a club case';
  end if;
  d := pg_get_functiondef('public.notify_action_message()'::regprocedure);
  if position('t.gm_profile_id is not null and t.gm_profile_id <> new.author_id' in d) > 0 or position('t.owner_profile_id, t.gm_profile_id, t.agm_profile_id' in d) = 0 then
    raise exception 'v4.93 check: notify_action_message';
  end if;
  if position('Write the grounds for the ban' in pg_get_functiondef('public.ban_player(uuid,text)'::regprocedure)) = 0 then
    raise exception 'v4.93 check: ban_player';
  end if;
  d := pg_get_functiondef('public.guard_case_insert()'::regprocedure);
  if position('new.route := ''manager'';' in d) = 0 or position('p.banned) and new.type is distinct from ''appeal''' in d) = 0
     or position('new.season_id := coalesce(new.season_id, public.current_season_id());' in d) = 0 then
    raise exception 'v4.93 check: guard_case_insert';
  end if;
  if (select count(*) from pg_trigger where tgrelid = 'public.action_requests'::regclass and tgname = 'trg_trade_request_deadline' and tgenabled = 'O') <> 1 then
    raise exception 'v4.93 check: the trade request deadline guard is not on';
  end if;
  if has_function_privilege('authenticated', 'public.guard_case_insert()', 'EXECUTE') or has_function_privilege('authenticated', 'public.guard_trade_request_deadline()', 'EXECUTE') then
    raise exception 'v4.93 check: a guard is executable by an API role';
  end if;
end
$check$;
-- <<< record

do $r2$
declare k uuid := current_setting('rh.k'); s uuid := current_setting('rh.s'); a uuid := current_setting('rh.a'); g uuid := current_setting('rh.g');
  t uuid := current_setting('rh.t'); t2 uuid := current_setting('rh.t2'); b uuid := current_setting('rh.b');
  got text := ''; sid uuid; tr uuid; tr2 uuid; cid uuid; ap uuid; n int; i int; e text; e2 text; v_s2 uuid;
begin
  begin   -- P3: an appeal is linked only to the suspension it names, once
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue) values (a, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice') returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, subject, details) values (a, 'appeal', 'commissioner', 'Trade reversal', 'rehearsal appeal') returning id into ap;
    got := got || 'P3 a trade reversal appeal stays unlinked ' || ((select suspension_id from public.action_requests where id = ap) is null);
    insert into public.action_requests (profile_id, type, route, subject, details, suspension_id) values (a, 'appeal', 'commissioner', 'Multi-game suspension', 'rehearsal appeal', sid) returning id into ap;
    got := got || ', an appeal naming it is linked ' || ((select suspension_id from public.action_requests where id = ap) = sid);
    begin insert into public.action_requests (profile_id, type, route, subject, details, suspension_id) values (a, 'appeal', 'commissioner', 'Again', 'rehearsal appeal', sid); e := 'went in';
    exception when others then e := 'refused'; end;
    execute 'reset role';
    got := got || ', a second one ' || e || ', the index is there ' || exists (select 1 from pg_indexes where indexname = 'action_requests_one_appeal_per_suspension');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' P3 ERR ' || sqlerrm; end if; end;

  begin   -- P5 and P8: route from the kind, the club checked, the office doors, the season
    insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (a, 'trade_request', 'manager', t, 'Trade request', 'rehearsal') returning id into tr;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (a, 'complaint', 'manager', t, 'Rehearsal', 'rehearsal') returning id into cid;
    begin insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (a, 'trade_request', 'manager', t, 'Trade request', 'rehearsal'); e := 'went in';
    exception when others then get stacked diagnostics e = returned_sqlstate; e := 'refused ' || e; end;
    execute 'reset role';
    got := got || '; P5 a complaint routed to a club lands with the office ' || ((select route from public.action_requests where id = cid) = 'commissioner')
               || ' in the current season ' || ((select season_id from public.action_requests where id = cid) = public.current_season_id())
               || ', a trade request to a club A is not on ' || e;
    perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin perform public.assign_case(tr, s); e := 'went through'; exception when others then get stacked diagnostics e = returned_sqlstate; e := 'refused ' || e; end;
    begin perform public.discipline_from_case(tr, a, 'warning', p_reason := 'rehearsal'); e2 := 'went through'; exception when others then get stacked diagnostics e2 = returned_sqlstate; e2 := 'refused ' || e2; end;
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
    perform public.assign_case(tr, k);
    execute 'reset role';
    got := got || ', a staffer assigning it ' || e || ', ruling from it ' || e2 || ', the commissioner may ' || ((select assigned_to from public.action_requests where id = tr) = k);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' P5 ERR ' || sqlerrm; end if; end;

  begin   -- P5 deadline: from Season 2, refused once movement is locked
    select id into v_s2 from public.seasons where number = 2;
    update public.seasons set moves_lock_override = 'locked' where id = v_s2;
    begin insert into public.action_requests (profile_id, type, route, team_id, season_id, subject, details) values (a, 'trade_request', 'manager', t, v_s2, 'Trade request', 'rehearsal'); e := 'went in';
    exception when others then get stacked diagnostics e = pg_exception_hint; e := 'refused, hint ' || e; end;
    got := got || '; deadline: a trade request after Season 2''s movement locks ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' DL ERR ' || sqlerrm; end if; end;

  begin   -- P7: replies on a trade request
    update public.teams set owner_profile_id = g where id = t;
    insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (a, 'trade_request', 'manager', t, 'Trade request', 'rehearsal') returning id into tr;
    insert into public.action_requests (profile_id, type, route, team_id, subject, details) values (a, 'trade_request', 'manager', t2, 'Trade request', 'rehearsal') returning id into tr2;
    insert into public.action_requests (profile_id, type, route, subject, details) values (a, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal') returning id into cid;
    insert into public.action_messages (request_id, author_id, body) values (tr, a, 'rehearsal reply');
    insert into public.action_messages (request_id, author_id, body) values (tr2, a, 'rehearsal reply');
    insert into public.action_messages (request_id, author_id, body) values (cid, a, 'rehearsal reply');
    got := got || '; P7 a reply on a seated club''s request rings the Owner ' || (select count(*) from public.notifications where profile_id = g and title = 'New reply on a ticket' and link_param = tr::text)
               || ' and the commissioner ' || (select count(*) from public.notifications where profile_id = k and title = 'New reply on a ticket' and link_param = tr::text)
               || ', on a club with no front office the commissioner ' || (select count(*) from public.notifications where profile_id = k and title = 'New reply on a ticket' and link_param = tr2::text)
               || ', on a league case the commissioner ' || (select count(*) from public.notifications where profile_id = k and title = 'New reply on a ticket' and link_param = cid::text);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' P7 ERR ' || sqlerrm; end if; end;

  begin   -- P9: the banned filer and the ban's grounds
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin insert into public.action_requests (profile_id, type, route, subject, details) values (b, 'complaint', 'commissioner', 'Rehearsal', 'rehearsal'); e := 'went in';
    exception when others then get stacked diagnostics e = returned_sqlstate; e := 'refused ' || e; end;
    insert into public.action_requests (profile_id, type, route, subject, details) values (b, 'appeal', 'manager', 'Appeal of my expulsion', 'rehearsal appeal') returning id into ap;
    perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
    begin perform public.ban_player(a, '  '); e2 := 'went in'; exception when others then e2 := 'refused (' || (sqlerrm like 'Write the grounds for the ban%') || ')'; end;
    perform public.ban_player(a, 'Rehearsal grounds.');
    execute 'reset role';
    got := got || '; P9 a banned member''s complaint ' || e || ', their appeal goes in to the office ' || ((select route from public.action_requests where id = ap) = 'commissioner')
               || ', a ban with blank grounds ' || e2 || ', with grounds ' || ((select ban_reason from public.profiles where id = a) = 'Rehearsal grounds.');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' P9 ERR ' || sqlerrm; end if; end;

  begin   -- P4: the cap counts league cases; a named appeal passes it; a general appeal does not
    for i in 1 .. 4 loop
      insert into public.action_requests (profile_id, type, route, subject, details, created_at) values (a, 'complaint', 'commissioner', 'Rehearsal ' || i, 'rehearsal', now() - interval '1 hour');
    end loop;
    insert into public.action_requests (profile_id, type, route, team_id, subject, details, created_at) values (a, 'trade_request', 'manager', t, 'Trade request', 'rehearsal', now() - interval '1 hour');
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue) values (a, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice') returning id into sid;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
    begin insert into public.action_requests (profile_id, type, route, subject, details) values (a, 'complaint', 'commissioner', 'Fifth', 'rehearsal'); e := 'went in';
    exception when others then e := 'refused'; end;
    insert into public.action_requests (profile_id, type, route, subject, details, suspension_id) values (a, 'appeal', 'commissioner', 'Multi-game suspension', 'rehearsal appeal', sid);
    begin insert into public.action_requests (profile_id, type, route, subject, details) values (a, 'appeal', 'commissioner', 'Something else', 'rehearsal'); e2 := 'went in';
    exception when others then e2 := 'refused (' || (sqlerrm like 'You already have 5 open requests%') || ')'; end;
    execute 'reset role';
    got := got || '; P4 with four league cases and a trade request open a complaint ' || e || ', then at five a named appeal went in, a general appeal ' || e2;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' P4 ERR ' || sqlerrm; end if; end;

  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if got <> 'P3 a trade reversal appeal stays unlinked true, an appeal naming it is linked true, a second one refused, the index is there true'
      || '; P5 a complaint routed to a club lands with the office true in the current season true, a trade request to a club A is not on refused 42501, a staffer assigning it refused 42501, ruling from it refused 42501, the commissioner may true'
      || '; deadline: a trade request after Season 2''s movement locks refused, hint trade_requests_closed'
      || '; P7 a reply on a seated club''s request rings the Owner 1 and the commissioner 0, on a club with no front office the commissioner 1, on a league case the commissioner 1'
      || '; P9 a banned member''s complaint refused 42501, their appeal goes in to the office true, a ban with blank grounds refused (true), with grounds true'
      || '; P4 with four league cases and a trade request open a complaint went in, then at five a named appeal went in, a general appeal refused (true)' then
    raise exception 'R2: not as expected: %', got;
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 ' || got, true);
end $r2$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
