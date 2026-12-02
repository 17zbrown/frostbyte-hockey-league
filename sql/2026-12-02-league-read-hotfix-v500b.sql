-- v5.00b (2026-12-02): INCIDENT. The Season 2 site could not load for anyone for about eight minutes, from 15:00:38 to
-- 15:08:17 Eastern (migration v498_rulings_r1_r7 to this one).
--
-- What happened: v5.00's record (sql/2026-12-02-rulings-r1-r7-v500.sql, ruling R3) added extended_at to the suspensions
-- section of public.s2_league as a subquery on public.suspensions. s2_league is SECURITY INVOKER (it runs as the caller)
-- and the API roles hold no grant on public.suspensions (they read public.suspension_record), so every league read, signed
-- out or signed in, failed with "permission denied for table suspensions" and the site showed its load error. The
-- rehearsal called s2_league as postgres, which owns the table, so it passed. It was found by the post-release check of
-- the live site (a headless load: "S2 load: Error: permission denied for table suspensions").
--
-- The fix: the extended_at line comes out of s2_league again (nothing on the site reads it yet). Rehearsed rolled back
-- first: with the line out, s2_league read the suspensions section as anon (18 rows) and as a signed-in member (18 rows).
-- Afterwards a rolled-back probe as a member, a staff member and anon read action_requests, suspension_record,
-- can_see_request and s2_league (suspensions, people, rosters) without error. extended_at stays on public.suspensions,
-- stamped by extend_suspension; it reaches the site through public.suspension_record when the appeal form needs it.
--
-- TRAP (recorded for every later change): a function the site calls as anon or authenticated must be probed as that role
-- in the rehearsal (set local role anon / authenticated), never only as postgres. Check whether it is SECURITY DEFINER
-- (pg_proc.prosecdef) before adding a read of a table the API roles cannot select.
--
-- Applied as migration v500b_league_read_hotfix (2026-12-02); its self-check passed.

do $patch$
declare
  v_old text := $o$,
                  'extended_at', (select s.extended_at from public.suspensions s where s.id = x.id))   /* v4.98 (R3): the appeal form tells a decision already appealed */$o$;
  v_new text := $n$)$n$;
  v_def text := pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure); n int;
begin
  n := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
  if n <> 1 then raise exception 'v5.00b: anchor matched % times', n; end if;
  execute replace(v_def, v_old, v_new);
  if position('extended_at' in pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure)) > 0 then
    raise exception 'v5.00b check: s2_league still reads extended_at';
  end if;
end $patch$;
