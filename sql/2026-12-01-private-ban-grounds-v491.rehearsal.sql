-- Rehearsal for sql/2026-12-01-private-ban-grounds-v491.sql. The main session runs it on production as ONE execute_sql call:
-- one transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2).
-- Agents never run it. Every probe reads; the one write is a member updating their own row to the same value. Results
-- are counts and booleans only: no ban grounds or audit text is printed.
--
-- The record's text from "do $grant$" on is carried below byte for byte between the markers
-- (tools/private-ban-grounds-v491.test.cjs pins it).
--
-- M a member (not staff, not banned); B a banned member; S a staff member who is not a commissioner; K a commissioner.
--   R0 before: M reads every banned member's grounds; S reads the archived trade requests.
--   R1 the record runs.
--   R2 after: M is refused ban_reason, banned_by and a star read, still reads the named columns, the league read and
--      their own row's update; ban_grounds answers B (their own), S and K, and refuses M; anon reads as before; S reads
--      no archived trade request but still reads the rest of the audit; K reads all ten.
--
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R0
-- before: a member reads 5 ban grounds; a staffer reads 10 archived trade requests; R1 record ran; R2 member ban_reason
-- refused 42501, banned_by refused 42501, star read refused 42501, named columns read true, own row updates 1, league read
-- true, ban_grounds refused 42501; the banned member reads their own true, staff read it true and a member in good
-- standing has none true; staff read archived trade requests 0, other audit rows true, the commissioner 10, grounds true,
-- s2_control true; anon reads the public columns true, ban_reason refused 42501". Afterwards production still had
-- authenticated's table-wide SELECT on profiles, no ban_grounds and the old audit policy: nothing stuck.

begin;

do $setup$
declare m uuid; b uuid; s uuid; k uuid;
begin
  select p.id into m from public.profiles p where p.role = 'member' and not p.banned order by p.id limit 1;
  select p.id into b from public.profiles p where p.banned and coalesce(p.ban_reason, '') <> '' order by p.id limit 1;
  select p.id into s from public.profiles p where p.role = 'staff' and not p.banned and not public.is_staff_suspended(p.id) order by p.id limit 1;
  select p.id into k from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1;
  if m is null or b is null or s is null or k is null then raise exception 'setup: M, B, S or K not found'; end if;
  perform set_config('rh.m', m::text, true); perform set_config('rh.b', b::text, true);
  perform set_config('rh.s', s::text, true); perform set_config('rh.k', k::text, true);
end $setup$;

do $r0$
declare m uuid := current_setting('rh.m'); s uuid := current_setting('rh.s'); n1 int; n2 int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
  select count(*) into n1 from public.profiles where coalesce(ban_reason, '') <> '';
  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  select count(*) into n2 from public.admin_audit where action = 'trade_request_deleted';
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  if n1 = 0 or n2 = 0 then raise exception 'R0: not as found: grounds % archived trade requests %', n1, n2; end if;
  perform set_config('rh.log', 'R0 before: a member reads ' || n1 || ' ban grounds; a staffer reads ' || n2 || ' archived trade requests', true);
end $r0$;

-- >>> record
do $grant$
declare v_cols text;
begin
  revoke select on table public.profiles from authenticated;
  select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position) into v_cols
    from information_schema.columns c
   where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name not in ('ban_reason', 'banned_by');
  execute 'grant select (' || v_cols || ') on public.profiles to authenticated';
end
$grant$;

/* P1: a ban's written grounds, to the member themselves (the ban screen) and to league staff and commissioners (Rule 7.2) */
create or replace function public.ban_grounds(p_profile uuid) returns text
  language plpgsql stable security definer set search_path to '' as $fn$
declare v text;
begin
  if p_profile is null then raise exception 'Name the member whose ban to read.' using errcode = '22004'; end if;
  if not (p_profile = (select auth.uid()) or public.is_staff() or public.is_commissioner()) then
    raise exception 'A ban''s grounds are shown only to the member and to league staff (Rule 7.2).' using errcode = '42501';
  end if;
  select p.ban_reason into v from public.profiles p where p.id = p_profile and p.banned;
  return v;
end $fn$;
revoke all on function public.ban_grounds(uuid) from public, anon, authenticated;
grant execute on function public.ban_grounds(uuid) to authenticated;

/* P2: staff read no archived record of a club's front office (Rule 2.3); commissioners read every row */
drop policy if exists "office reads audit" on public.admin_audit;
create policy "office reads audit" on public.admin_audit for select using (
  public.is_commissioner()
  or (public.is_staff() and not jsonb_path_exists(coalesce(detail, '{}'::jsonb), '$.** ? (@.route == "manager")')));

do $check$
begin
  if has_column_privilege('authenticated', 'public.profiles', 'ban_reason', 'SELECT') or has_column_privilege('authenticated', 'public.profiles', 'banned_by', 'SELECT')
     or has_column_privilege('anon', 'public.profiles', 'ban_reason', 'SELECT') or has_column_privilege('anon', 'public.profiles', 'banned_by', 'SELECT') then
    raise exception 'v4.91 check: an API role can still read ban_reason or banned_by';
  end if;
  if exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles'
              and c.column_name not in ('ban_reason', 'banned_by') and not has_column_privilege('authenticated', 'public.profiles', c.column_name, 'SELECT')) then
    raise exception 'v4.91 check: authenticated lost a profiles column it read before';
  end if;
  if has_function_privilege('anon', 'public.ban_grounds(uuid)', 'EXECUTE') or not has_function_privilege('authenticated', 'public.ban_grounds(uuid)', 'EXECUTE') then
    raise exception 'v4.91 check: ban_grounds grants';
  end if;
  if (select count(*) from pg_policy where polrelid = 'public.admin_audit'::regclass and polcmd = 'r') <> 1
     or position('jsonb_path_exists' in (select pg_get_expr(polqual, polrelid) from pg_policy where polrelid = 'public.admin_audit'::regclass and polname = 'office reads audit')) = 0 then
    raise exception 'v4.91 check: admin_audit read policy';
  end if;
end
$check$;
-- <<< record

do $r2$
declare m uuid := current_setting('rh.m'); b uuid := current_setting('rh.b'); s uuid := current_setting('rh.s'); k uuid := current_setting('rh.k');
  got text := ''; e text; n int; n2 int; t text; j jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true); execute 'set local role authenticated';
  begin select count(ban_reason) into n from public.profiles; got := got || 'member read ban_reason';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || 'member ban_reason refused ' || e; end;
  begin select count(banned_by) into n from public.profiles; got := got || ', banned_by read';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', banned_by refused ' || e; end;
  begin perform * from public.profiles limit 1; got := got || ', star read';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', star read refused ' || e; end;
  select count(*) into n from (select id, gamertag, display_name, avatar_url, role, banned, discord_id, discord_username, in_guild from public.profiles) x;
  got := got || ', named columns read ' || (n > 0);
  update public.profiles set timezone = timezone where id = m;
  get diagnostics n = row_count;
  got := got || ', own row updates ' || n;
  j := public.s2_league(null, array['people'], null);
  got := got || ', league read ' || (jsonb_array_length(j -> 'people') > 0);
  begin t := public.ban_grounds(b); got := got || ', ban_grounds answered another member';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || ', ban_grounds refused ' || e; end;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  got := got || '; the banned member reads their own ' || (coalesce(public.ban_grounds(b), '') <> '');
  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  got := got || ', staff read it ' || (coalesce(public.ban_grounds(b), '') <> '') || ' and a member in good standing has none ' || (public.ban_grounds(m) is null);
  select count(*) filter (where action = 'trade_request_deleted'), count(*) into n, n2 from public.admin_audit;
  got := got || '; staff read archived trade requests ' || n || ', other audit rows ' || (n2 > 0);
  perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
  select count(*) into n from public.admin_audit where action = 'trade_request_deleted';
  got := got || ', the commissioner ' || n || ', grounds ' || (coalesce(public.ban_grounds(b), '') <> '');
  j := public.s2_control();
  got := got || ', s2_control ' || (j ? 'pop');
  execute 'reset role'; perform set_config('request.jwt.claims', '', true);
  execute 'set local role anon';
  select count(*) into n from (select id, gamertag, display_name, avatar_url, role, banned from public.profiles) x;
  begin select count(ban_reason) into n2 from public.profiles; got := got || '; anon read ban_reason';
  exception when others then get stacked diagnostics e = returned_sqlstate; got := got || '; anon reads the public columns ' || (n > 0) || ', ban_reason refused ' || e; end;
  execute 'reset role';
  if got <> 'member ban_reason refused 42501, banned_by refused 42501, star read refused 42501, named columns read true, own row updates 1, league read true, ban_grounds refused 42501'
      || '; the banned member reads their own true, staff read it true and a member in good standing has none true'
      || '; staff read archived trade requests 0, other audit rows true, the commissioner 10, grounds true, s2_control true'
      || '; anon reads the public columns true, ban_reason refused 42501' then
    raise exception 'R2: not as expected: %', got;
  end if;
  perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 ' || got, true);
end $r2$;

do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
