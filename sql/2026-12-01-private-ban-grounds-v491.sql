-- v4.91 (2026-12-01): a ban's written grounds and the trade requests the league office archived are no longer readable by
-- every member or every staffer.
--
-- Commissioner, 2026-12-01, asked whether to send the fixes a read-only review of v4.87 and v4.89 confirmed: "Yes, send
-- fixes". This record is that review's two live privacy leaks, shipped first and on their own (P1, P2). (v4.90 is a
-- parallel session's position-change change, which touches neither table.)
--
-- P1: public.profiles is readable by everyone (policy "profiles readable by all", USING true) and authenticated held SELECT
--     on the whole table, so any signed-in member could read every expelled member's ban_reason, and banned_by, through
--     the API (5 banned profiles, all with grounds). Rule 7.2 keeps a sanction's written grounds to the member and league
--     staff, and the Staff Desk's ban sheet says "The member and league staff see them". anon already reads a column list
--     (lock_down_profiles_columns). Now authenticated reads every column but those two, and the two readers that need the
--     grounds go through one door, public.ban_grounds(profile): the member's own grounds (the ban screen at sign-in,
--     Rule 7.2 paragraph 6), or any member's to league staff and commissioners. A star read of profiles by a signed-in
--     member is now refused, as anon's already was: the Season 2 site and the classic site name their columns.
--     shortcut: a column added to profiles later is NOT readable by anon or authenticated until it is granted by name;
--     grant it in the record that adds it (tools/sql/grant-audit.sql check 11 keeps these two closed).
-- P2: admin_audit's SELECT policy ("office reads audit": is_commissioner() or is_staff()) let every staffer read the 10
--     trade_request_deleted rows (the Season 1 trade requests archived 2026-11-23 with each player's written reason, 3
--     messages and their bells), though Rule 2.3 keeps a trade request between the player and the club's front office.
--     Staff now read no audit row whose detail holds a record routed to a club's front office (route 'manager', at any
--     depth), which also covers any later archive of such a row; commissioners read every row, as before.
-- Nothing here posts to Discord or DMs anyone.
--
-- Applied as migration v491_private_ban_grounds (2026-12-01), right after the site that reads through ban_grounds went
-- live; its self-checks passed and tools/sql/grant-audit.sql returned zero rows, check 11 included.
-- Rehearsal: sql/2026-12-01-private-ban-grounds-v491.rehearsal.sql.
-- REHEARSAL (2026-12-01, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back): R0
-- before: a member reads 5 ban grounds; a staffer reads 10 archived trade requests; R1 record ran; R2 member ban_reason
-- refused 42501, banned_by refused 42501, star read refused 42501, named columns read true, own row updates 1, league read
-- true, ban_grounds refused 42501; the banned member reads their own true, staff read it true and a member in good
-- standing has none true; staff read archived trade requests 0, other audit rows true, the commissioner 10, grounds true,
-- s2_control true; anon reads the public columns true, ban_reason refused 42501". Afterwards production still had
-- authenticated's table-wide SELECT on profiles, no ban_grounds and the old audit policy: nothing stuck.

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
