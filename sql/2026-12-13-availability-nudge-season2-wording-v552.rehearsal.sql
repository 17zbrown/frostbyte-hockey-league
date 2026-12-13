-- v5.52 rehearsal: the record's SQL, byte for byte, between probes, in ONE execute_sql call: one transaction on the
-- live database ended by an uncaught raise (no exception handler anywhere), so everything rolls back. Nothing calls the
-- nudge itself, so no bell, DM or club notice is written even inside the transaction.
begin;
-- T0 the grants before the patch, to compare after it
select set_config('reh.acl', (select coalesce(p.proacl::text, '') from pg_proc p where p.oid = 'public.availability_nudge_tick()'::regprocedure), true);

-- 1) the live definition must be the one this patch was written against (the nudge as v5.51 left it)
do $guard$
declare v_md5 text := md5(pg_get_functiondef('public.availability_nudge_tick()'::regprocedure));
begin
  if v_md5 <> 'b1620293da1ef1296b0fe99e92272c82' then
    raise exception 'v5.52: availability_nudge_tick is not the definition this patch was written against (md5 %)', v_md5;
  end if;
end $guard$;

-- 2) the one line, by its full exact text, found exactly once
do $patch$
declare v_def text := pg_get_functiondef('public.availability_nudge_tick()'::regprocedure); n int;
        a text := $a$            || 'Your club filed its lineups without knowing whether you could play. Submit it now on the site (My Hub, Availability): it is recorded as late and your GM decides whether to use it. '$a$;
        b text := $b$            || 'Your club sets its lineups without knowing whether you can play. Submit it now on the site (You, Your week): it is recorded as late, and your club''s management decides whether to use it. '$b$;
begin
  n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
  if n <> 1 then raise exception 'v5.52: availability_nudge_tick anchor found % times', n; end if;
  execute replace(v_def, a, b);
end $patch$;

-- 3) self-checks
do $chk$
declare v_def text := pg_get_functiondef('public.availability_nudge_tick()'::regprocedure);
        b text := $b$Submit it now on the site (You, Your week): it is recorded as late, and your club''s management decides whether to use it. '$b$;
begin
  if (length(v_def) - length(replace(v_def, b, ''))) / length(b) <> 1 then
    raise exception 'v5.52 check: the new sentence is not in the nudge exactly once';
  end if;
  if position('My Hub' in v_def) > 0 or position('your GM decides' in v_def) > 0 or position('filed its lineups' in v_def) > 0 then
    raise exception 'v5.52 check: the nudge still carries the classic wording';
  end if;
  if position($l$|| ' https://chelgamingleague.com/#/hub/availability';$l$ in v_def) = 0 then
    raise exception 'v5.52 check: the DM lost its link';
  end if;
  if position('insert into public.discord_dms (profile_id, discord_id, kind, content)' in v_def) = 0
     or position('perform public.create_notification(v_p.profile_id, ''availability'', ' in v_def) = 0 then
    raise exception 'v5.52 check: the nudge no longer writes the bell and the DM';
  end if;
  if not (select p.prosecdef from pg_proc p where p.oid = 'public.availability_nudge_tick()'::regprocedure)
     or has_function_privilege('anon', 'public.availability_nudge_tick()', 'execute')
     or has_function_privilege('authenticated', 'public.availability_nudge_tick()', 'execute') then
    raise exception 'v5.52 check: the nudge is not SECURITY DEFINER, or a client role may execute it';
  end if;
end $chk$;

do $t$
declare v_def text := pg_get_functiondef('public.availability_nudge_tick()'::regprocedure); v_acl text;
        a text := $a$            || 'Your club filed its lineups without knowing whether you could play. Submit it now on the site (My Hub, Availability): it is recorded as late and your GM decides whether to use it. '$a$;
        b text := $b$            || 'Your club sets its lineups without knowing whether you can play. Submit it now on the site (You, Your week): it is recorded as late, and your club''s management decides whether to use it. '$b$;
begin
  -- T1 the new line is in once; the old line and My Hub are gone
  if (length(v_def) - length(replace(v_def, b, ''))) / length(b) <> 1 or position(a in v_def) > 0 or position('My Hub' in v_def) > 0 then
    raise exception 'T1 failed: the new line is not in exactly once, or the old wording survives';
  end if;
  -- T2 putting the old line back gives the definition as it was, byte for byte: nothing else changed
  if md5(replace(v_def, b, a)) <> 'b1620293da1ef1296b0fe99e92272c82' then
    raise exception 'T2 failed: with the old line back the md5 is %', md5(replace(v_def, b, a));
  end if;
  -- T3 the rest of the message and the DM's link are as they were
  if position($s$' availability closed at '$s$ in v_def) = 0
     or position($s$'A second week in a row without availability is referred to the league office as well as your club (Rule 5.1).'$s$ in v_def) = 0
     or position($s$' https://chelgamingleague.com/#/hub/availability'$s$ in v_def) = 0 then
    raise exception 'T3 failed: the rest of the message or the link changed';
  end if;
  -- T4 the grants are the ones it had
  select coalesce(p.proacl::text, '') into v_acl from pg_proc p where p.oid = 'public.availability_nudge_tick()'::regprocedure;
  if v_acl <> current_setting('reh.acl', true) then raise exception 'T4 failed: grants % were %', v_acl, current_setting('reh.acl', true); end if;
end $t$;

do $v$ begin raise exception 'REHEARSAL OK: T0 T1 T2 T3 T4'; end $v$;
