-- Rehearsal for sql/2026-12-01-suspension-notices-site-only-v484.sql. The main session runs it on production as ONE
-- execute_sql call: one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change
-- protocol step 2). Agents never run it. Its probes insert suspensions, appeals and a trade request and seat a club's Owner,
-- which write notices and DM rows and queue posts through pg_net; pg_net is transactional, so nothing leaves.
--
-- The record's text from "do $patch$" on is carried below byte for byte between the markers
-- (tools/suspension-notices-site-only-v484.test.cjs pins it).
--
-- Y: a linked member with no running suspension; L: another linked member, seated as Owner of club T inside the
-- transaction (no club has a seat now, so without it "no DM" proves nothing); A: a member serving a suspension, who files
-- the appeals; K: a commissioner.
--   R0 before: a suspension of Y queues one DM to Y; an appeal from A with route 'manager' and club T queues a DM to L.
--   R1 the record runs.
--   R2 after: a suspension of Y writes exactly one "You have been suspended" notice (view 'actions', naming File a case)
--      and no DM; A's hand-routed appeal is stored with route 'commissioner' and L gets no DM; a trade request to club T
--      still DMs L (Rule 2.3) when the league takes one; K withdrawing a warning tells the member "Your warning has been
--      withdrawn".
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R0
-- before: suspension DMs 1; appeal DMs to the Owner 1; R1 record ran; R2 one notice (actions, File a case) and no DM; the
-- hand-routed appeal stored as commissioner, no DM to the Owner; trade request DMed the Owner 1; a withdrawn warning says
-- so". Afterwards production still had the DM block in notify_suspension, no rehearsal case or suspension, and no seated
-- Owner: nothing stuck.

begin;

do $r0$
declare
  y uuid; l uuid; a uuid; t uuid; n0 int; n1 int; got text := '';
begin
  select p.id into y from public.profiles p where p.role = 'member' and not p.banned and coalesce(p.discord_id, '') <> ''
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id and q.status = 'active')
   order by p.id limit 1;
  select p.id into l from public.profiles p where p.role = 'member' and not p.banned and coalesce(p.discord_id, '') <> '' and p.id <> y
     and not exists (select 1 from public.suspensions q where q.profile_id = p.id and q.status = 'active')
     and not exists (select 1 from public.teams x where p.id in (x.owner_profile_id, x.gm_profile_id, x.agm_profile_id))
   order by p.id desc limit 1;
  select q.profile_id into a from public.suspensions q join public.profiles p on p.id = q.profile_id
   where q.status = 'active' and q.mode = 'seasons' and not p.banned and p.id not in (y, l)
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id and r.type = 'appeal')
   order by q.profile_id limit 1;
  select x.id into t from public.teams x order by x.id limit 1;
  if y is null or l is null or a is null or t is null then raise exception 'R0: Y, L, A or T not found'; end if;
  perform set_config('rh.y', y::text, true); perform set_config('rh.l', l::text, true);
  perform set_config('rh.a', a::text, true); perform set_config('rh.t', t::text, true);
  begin
    select count(*) into n0 from public.discord_dms where profile_id = y;
    insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue) values (y, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice');
    select count(*) into n1 from public.discord_dms where profile_id = y;
    got := got || 'suspension DMs ' || (n1 - n0);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR ' || sqlerrm; end if; end;
  begin
    update public.teams set owner_profile_id = l where id = t;
    select count(*) into n0 from public.discord_dms where profile_id = l;
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    insert into public.action_requests (profile_id, type, route, team_id, subject, details)
      values (a, 'appeal', 'manager', t, 'Season ban', 'rehearsal appeal');
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    select count(*) into n1 from public.discord_dms where profile_id = l;
    got := got || '; appeal DMs to the Owner ' || (n1 - n0);
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR ' || sqlerrm; end if; end;
  execute 'reset role';
  if got <> 'suspension DMs 1; appeal DMs to the Owner 1' then raise exception 'R0: not as found: %', got; end if;
  perform set_config('rh.log', 'R0 before: ' || got, true);
end $r0$;

-- >>> record
do $patch$
declare
  v_fn text[] := array['public.notify_suspension()', 'public.notify_suspension()', 'public.notify_suspension()',
                       'public.link_appeal()', 'public.flip_season_status()', 'public.lift_suspension(uuid)'];
  v_old text[] := array[
    $o$  begin
    insert into public.discord_dms (profile_id, discord_id, kind, content)
      select p.id, p.discord_id, 'suspension',
        left(':no_entry: **You have been suspended '||v_len||'.** Reason: '||
             coalesce(nullif(btrim(new.reason),''),'not stated')||'. '||v_takes||
             ' To appeal you have 48 hours and must state your grounds (Rule 7.6): https://chelgamingleague.com/#/hub/actions', 1900)
        from public.profiles p where p.id = new.profile_id and coalesce(p.discord_id,'') <> ''
          and new.grounds is distinct from 'departure';   /* v4.30: a member who left the server cannot receive a DM */
  exception when others then
    raise warning 'suspension DM failed for %: %', new.profile_id, sqlerrm;
  end;
$o$,
    $o$  perform public.create_notification(new.profile_id, 'flag', 'You have been suspended', v_body, 'rulebook', null);$o$,
    $o$' If you want to appeal, you have 48 hours from now and must state your grounds (Rule 7.6).'$o$,
    $o$  if new.type <> 'appeal' then return new; end if;$o$,
    $o$  update public.suspensions su set status='served', served_at=now()
    where su.status='active' and su.mode='seasons' and su.until_season is not null
      and exists (select 1 from public.seasons s
                  where s.status='complete' and s.number >= su.until_season);$o$,
    $o$  perform public.create_notification(s.profile_id, 'flag', 'Your suspension has been lifted',
    case when s.grounds = 'departure'$o$];
  v_new text[] := array[
    $n$  /* v4.84 (commissioner, 2026-12-01: "do not send DMs about suspensions. It should be a notification via the site."):
     the Discord DM that stood here is gone; the site notice above is the member's notice (Rule 7.2) */
$n$,
    $n$  /* v4.84: the notice opens the member's cases, where an appeal is filed (the removed DM carried the way to appeal) */
  perform public.create_notification(new.profile_id, 'flag', 'You have been suspended', v_body, 'actions', null);$n$,
    $n$' If you want to appeal, you have 48 hours from now and must state your grounds: use File a case in your inbox on the league''s website (Rule 7.6).'$n$,
    $n$  if new.type <> 'appeal' then return new; end if;
  /* v4.84: an appeal goes to the league office, as the site files it; a hand-made route 'manager' with any club DMed that
     club's front office about a suspension (notify_action_request's manager branch) */
  new.route := 'commissioner';$n$,
    $n$  /* v4.84: a season-long suspension is served by mark_served_suspensions, the one door that also tells the member and
     the club (Rule 7.2); this flip marked them served silently and raced it */
  perform public.mark_served_suspensions();$n$,
    $n$  perform public.create_notification(s.profile_id, 'flag',
    case when s.mode = 'warning' then 'Your warning has been withdrawn' else 'Your suspension has been lifted' end,
    case when s.mode = 'warning'   /* v4.84: a withdrawn warning is not a lifted suspension */
         then 'The league office withdrew the formal warning on your record (Chapter 7).'
         when s.grounds = 'departure'$n$];
  v_def text; v_out text; i int; n int;
begin
  for i in 1 .. array_length(v_fn, 1) loop
    v_def := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v4.84: anchor % in % matched % times', i, v_fn[i], n; end if;
    execute replace(v_def, v_old[i], v_new[i]);
    v_out := pg_get_functiondef(v_fn[i]::regprocedure);
    if replace(v_out, v_new[i], v_old[i]) <> v_def then raise exception 'v4.84: % changed by more than patch %', v_fn[i], i; end if;
  end loop;
end
$patch$;

do $check$
declare ns text := pg_get_functiondef('public.notify_suspension()'::regprocedure);
begin
  if position('discord_dms' in ns) > 0 then raise exception 'v4.84 check: notify_suspension still writes discord_dms'; end if;
  if position('''You have been suspended'', v_body, ''actions''' in ns) = 0 or position('notify_staff_ch(''casework''' in ns) = 0 then
    raise exception 'v4.84 check: the site notice or the staff post is gone';
  end if;
  if position('new.route := ''commissioner'';' in pg_get_functiondef('public.link_appeal()'::regprocedure)) = 0 then
    raise exception 'v4.84 check: link_appeal does not set the route';
  end if;
  if position('perform public.mark_served_suspensions();' in pg_get_functiondef('public.flip_season_status()'::regprocedure)) = 0
     or position('update public.suspensions' in pg_get_functiondef('public.flip_season_status()'::regprocedure)) > 0 then
    raise exception 'v4.84 check: flip_season_status still serves suspensions itself';
  end if;
  if position('Your warning has been withdrawn' in pg_get_functiondef('public.lift_suspension(uuid)'::regprocedure)) = 0 then
    raise exception 'v4.84 check: lift_suspension has no warning wording';
  end if;
end
$check$;
-- <<< record

do $r2$
declare
  y uuid := current_setting('rh.y')::uuid; l uuid := current_setting('rh.l')::uuid;
  a uuid := current_setting('rh.a')::uuid; t uuid := current_setting('rh.t')::uuid;
  k uuid := (select id from public.profiles where role = 'commissioner' order by id limit 1);
  n0 int; n1 int; nb int; v_body text; v_view text; v_route text; v_trade text; wid uuid; v_title text; e text;
begin
  select count(*) into n0 from public.discord_dms where profile_id = y;
  select count(*) into nb from public.notifications where profile_id = y and title = 'You have been suspended';
  insert into public.suspensions (profile_id, reason, mode, ends_at, scope, venue) values (y, 'rehearsal', 'date', now() + interval '3 days', 'play', 'ice');
  select count(*) into n1 from public.discord_dms where profile_id = y;
  select body, link_view into v_body, v_view from public.notifications where profile_id = y and title = 'You have been suspended' order by created_at desc limit 1;
  if n1 <> n0 or (select count(*) from public.notifications where profile_id = y and title = 'You have been suspended') <> nb + 1
     or v_view <> 'actions' or position('use File a case in your inbox on the league''s website (Rule 7.6)' in v_body) = 0 then
    raise exception 'R2 suspension: DMs %, view %, body %', n1 - n0, v_view, v_body;
  end if;
  update public.teams set owner_profile_id = l where id = t;
  select count(*) into n0 from public.discord_dms where profile_id = l;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.action_requests (profile_id, type, route, team_id, subject, details)
    values (a, 'appeal', 'manager', t, 'Season ban', 'rehearsal appeal') returning route into v_route;
  execute 'reset role';
  select count(*) into n1 from public.discord_dms where profile_id = l;
  if v_route <> 'commissioner' or n1 <> n0 then raise exception 'R2 appeal: route %, % DMs to the Owner', v_route, n1 - n0; end if;
  execute 'set local role authenticated';
  begin
    insert into public.action_requests (profile_id, type, route, team_id, subject, details)
      values (a, 'trade_request', 'manager', t, 'Trade request', 'rehearsal trade request');
    execute 'reset role';
    select count(*) into nb from public.discord_dms where profile_id = l;
    v_trade := 'trade request DMed the Owner ' || (nb - n1);
  exception when others then get stacked diagnostics e = message_text; v_trade := 'trade request refused by its own guard: ' || e; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  if v_trade like 'trade request DMed the Owner %' and v_trade <> 'trade request DMed the Owner 1' then raise exception 'R2 trade: %', v_trade; end if;
  insert into public.suspensions (profile_id, reason, mode, scope, venue) values (l, 'rehearsal warning', 'warning', 'play', 'ice') returning id into wid;
  perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
  perform public.lift_suspension(wid);
  perform set_config('request.jwt.claims', '', true);
  select title into v_title from public.notifications where profile_id = l and created_at >= now() and title in ('Your warning has been withdrawn', 'Your suspension has been lifted') order by created_at desc limit 1;
  if v_title is distinct from 'Your warning has been withdrawn' then raise exception 'R2 warning: %', v_title; end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 one notice (actions, File a case) and no DM; the hand-routed appeal stored as commissioner, no DM to the Owner; ' || v_trade || '; a withdrawn warning says so', true);
end $r2$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
