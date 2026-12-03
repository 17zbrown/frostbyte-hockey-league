-- Rehearsal for sql/2026-12-03-ea-identity-v507.sql. The main session runs it on production as ONE execute_sql call: one
-- transaction that ends in an uncaught raise, so everything rolls back (CLAUDE.md, Database change protocol step 2).
-- Agents never run it. Its probes change members' EA IDs and EA account links, edit a sign-up, file and decide EA ID change
-- requests; they write notices and audit rows and may queue posts and DMs through pg_net, all inside the transaction, so
-- nothing leaves.
--
-- The record's text from "alter table public.action_requests drop constraint action_requests_type_check" on is carried
-- below byte for byte between the markers (tools/ea-identity-v507.test.cjs pins it).
--
-- K a commissioner; S a staff member (not media-only, not a committee manager's own subject); M a member signed up for a
-- season, with an EA ID; N a member who has never signed up and has no EA ID; O another member's EA ID (any other profile).
-- pg_temp.rh_probe runs every probe as the role the site calls it with (authenticated), before the record (R0) and after
-- it (R2); pg_temp.rh_opposite (R2 only) shows what must keep working.
--
-- REHEARSAL (2026-12-03, main session, one execute_sql transaction, rolled back): raised "REHEARSAL OK (rolled back):
-- R0 before: EA1 a signed-up member rewrites their EA ID went in; EA2 a member writes an EA account link went in; EA3 a
-- member takes another member's EA ID went in; EA4 a member edits their sign-up's EA ID went in; EA5 a member files an EA ID
-- change refused 42703, the profile reads it false, the sign-up reads it false, audit rows 0; EA6 staff decide their own
-- request no request 42703, an approval onto another member's EA ID no request 42703; EA7 a commissioner's edit writes an
-- audit row 0; R1 record ran; R2 EA1 a signed-up member rewrites their EA ID refused 42501; EA2 a member writes an EA account
-- link refused 42501; EA3 a member takes another member's EA ID refused 42501; EA4 a member edits their sign-up's EA ID
-- refused 42501; EA5 a member files an EA ID change went in, staff approve it went in, the profile reads it true, the sign-up
-- reads it true, audit rows 2; EA6 staff decide their own request refused 42501, an approval onto another member's EA ID
-- refused 42501; EA7 a commissioner's edit writes an audit row 1; still working: a first EA ID went in, a profile save with
-- the same EA ID went in, the importer links an EA account went in". R0 ran inside the same transaction, before the record
-- (EA5 to EA7 had no request type or column to probe before it: 42703). One full run, no probe changed.

begin;

do $setup$
declare k uuid; s uuid; m uuid; n uuid; o text;
begin
  select p.id into k from public.profiles p where p.role = 'commissioner' and not p.banned order by p.id limit 1;
  select p.id into s from public.profiles p where p.role = 'staff' and not p.banned and not public.is_staff_suspended(p.id)
     and not public.is_media_only_staff(p.id) order by p.id limit 1;
  select p.id into m from public.profiles p where p.role = 'member' and not p.banned and nullif(btrim(p.ea_id), '') is not null
     and exists (select 1 from public.season_registrations sr where sr.profile_id = p.id and sr.season_id = public.current_season_id())
     and not exists (select 1 from public.action_requests r where r.profile_id = p.id and r.status not in ('resolved', 'denied'))
   order by p.id limit 1;
  select p.id into n from public.profiles p where p.role = 'member' and not p.banned and nullif(btrim(p.ea_id), '') is null
     and not exists (select 1 from public.season_registrations sr where sr.profile_id = p.id) order by p.id limit 1;
  select p.ea_id into o from public.profiles p where p.id <> m and nullif(btrim(p.ea_id), '') is not null order by p.id limit 1;
  if k is null or s is null or m is null or n is null or o is null then raise exception 'setup: a subject was not found'; end if;
  perform set_config('rh.k', k::text, true); perform set_config('rh.s', s::text, true); perform set_config('rh.m', m::text, true);
  perform set_config('rh.n', n::text, true); perform set_config('rh.o', o, true);
end $setup$;

create function pg_temp.rh_as(p_uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $f$;
create function pg_temp.rh_probe() returns text language plpgsql as $f$
declare k uuid := current_setting('rh.k'); s uuid := current_setting('rh.s'); m uuid := current_setting('rh.m'); nn uuid := current_setting('rh.n');
  o text := current_setting('rh.o'); got text := ''; e text; e2 text; c uuid; cnt int;
begin
  begin   -- ea-identity 1: a signed-up member rewrites their own EA ID
    perform pg_temp.rh_as(m);
    begin update public.profiles set ea_id = 'RehearsalEaId' where id = m; get diagnostics cnt = row_count; e := case when cnt = 1 then 'went in' else 'no row' end;
    exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || 'EA1 a signed-up member rewrites their EA ID ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || 'EA1 ERR ' || sqlerrm; end if; end;
  begin   -- ea-identity 0: a member writes an EA account link by hand
    perform pg_temp.rh_as(m);
    begin update public.profiles set ea_player_id = 'rehearsal-persona' where id = m; get diagnostics cnt = row_count; e := case when cnt = 1 then 'went in' else 'no row' end;
    exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || '; EA2 a member writes an EA account link ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; EA2 ERR ' || sqlerrm; end if; end;
  begin   -- ea-identity 1: a member who never signed up takes another member's EA ID
    perform pg_temp.rh_as(nn);
    begin update public.profiles set ea_id = o where id = nn; get diagnostics cnt = row_count; e := case when cnt = 1 then 'went in' else 'no row' end;
    exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || '; EA3 a member takes another member''s EA ID ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; EA3 ERR ' || sqlerrm; end if; end;
  begin   -- ea-identity 1: a member edits their own sign-up's EA ID
    perform pg_temp.rh_as(m);
    begin update public.season_registrations set ea_id = 'RehearsalEaId' where profile_id = m and season_id = public.current_season_id();
      get diagnostics cnt = row_count; e := case when cnt = 1 then 'went in' else 'no row' end;
    exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || '; EA4 a member edits their sign-up''s EA ID ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; EA4 ERR ' || sqlerrm; end if; end;
  begin   -- R10: the request, the decision by staff, the profile, the sign-up and the audit rows
    perform pg_temp.rh_as(m);
    begin execute 'insert into public.action_requests (profile_id, type, subject, details, requested_ea_id) values ($1, ''ea_id_change'', ''EA ID change'', ''rehearsal'', ''RehearsalEaId'') returning id'
      into c using m; e := 'went in';
    exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    if c is not null then
      perform pg_temp.rh_as(s);
      begin execute 'select public.decide_ea_id_change($1, true, null)' using c; e2 := 'went in'; exception when others then e2 := 'refused ' || sqlstate || ' ' || left(sqlerrm, 60); end;
      execute 'reset role';
    end if;
    got := got || '; EA5 a member files an EA ID change ' || e || coalesce(', staff approve it ' || e2, '')
      || ', the profile reads it ' || ((select ea_id from public.profiles where id = m) = 'RehearsalEaId')
      || ', the sign-up reads it ' || coalesce(((select ea_id from public.season_registrations where profile_id = m and season_id = public.current_season_id()) = 'RehearsalEaId')::text, 'none')
      || ', audit rows ' || (select count(*) from public.admin_audit where target_id = m::text and action in ('ea_id_changed', 'signup_ea_id_changed') and created_at = now());
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; EA5 ERR ' || sqlerrm; end if; end;
  begin   -- R10 and Rule 7.1: staff decide their own request; an approval onto another member's EA ID
    perform set_config('app.role_grant', 'on', true);
    begin execute 'insert into public.action_requests (profile_id, type, subject, details, requested_ea_id) values ($1, ''ea_id_change'', ''EA ID change'', ''rehearsal'', ''RehearsalOwn'') returning id' into c using s;
      perform pg_temp.rh_as(s);
      begin execute 'select public.decide_ea_id_change($1, true, null)' using c; e := 'went in'; exception when others then e := 'refused ' || sqlstate; end;
      execute 'reset role';
    exception when others then e := 'no request ' || sqlstate; end;
    perform set_config('app.role_grant', '', true);
    begin execute 'insert into public.action_requests (profile_id, type, subject, details, requested_ea_id) values ($1, ''ea_id_change'', ''EA ID change'', ''rehearsal'', $2) returning id' into c using m, o;
      perform pg_temp.rh_as(s);
      begin execute 'select public.decide_ea_id_change($1, true, null)' using c; e2 := 'went in'; exception when others then e2 := 'refused ' || sqlstate; end;
      execute 'reset role';
    exception when others then e2 := 'no request ' || sqlstate; end;
    got := got || '; EA6 staff decide their own request ' || e || ', an approval onto another member''s EA ID ' || e2;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; EA6 ERR ' || sqlerrm; end if; end;
  begin   -- R10: a commissioner's own edit is audited
    perform pg_temp.rh_as(k);
    update public.profiles set ea_id = 'RehearsalByOffice' where id = m;
    execute 'reset role';
    got := got || '; EA7 a commissioner''s edit writes an audit row '
      || (select count(*) from public.admin_audit where target_id = m::text and action = 'ea_id_changed' and created_at = now() and detail->>'how' = 'a commissioner');
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || '; EA7 ERR ' || sqlerrm; end if; end;
  return got;
end $f$;
create function pg_temp.rh_opposite() returns text language plpgsql as $f$
declare m uuid := current_setting('rh.m'); nn uuid := current_setting('rh.n'); got text := 'still working:'; e text; cnt int;
begin
  begin   -- a member who never signed up writes their first EA ID; a signed-up member saves their profile with the same EA ID
    perform pg_temp.rh_as(nn);
    begin update public.profiles set ea_id = 'RehearsalFirstEaId' where id = nn; get diagnostics cnt = row_count; e := case when cnt = 1 then 'went in' else 'no row' end;
    exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || ' a first EA ID ' || e;
    perform pg_temp.rh_as(m);
    begin update public.profiles set ea_id = ea_id, timezone = timezone where id = m; get diagnostics cnt = row_count; e := case when cnt = 1 then 'went in' else 'no row' end;
    exception when others then e := 'refused ' || sqlstate; end;
    execute 'reset role';
    got := got || ', a profile save with the same EA ID ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR1 ' || sqlerrm; end if; end;
  begin   -- the league's own writer (the importer, as the service role) links an EA account
    perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
    begin update public.profiles set ea_player_id = 'rehearsal-persona' where id = m; get diagnostics cnt = row_count; e := case when cnt = 1 then 'went in' else 'no row' end;
    exception when others then e := 'refused ' || sqlstate; end;
    perform set_config('request.jwt.claims', '', true);
    got := got || ', the importer links an EA account ' || e;
    raise exception 'probe';
  exception when others then if sqlerrm <> 'probe' then got := got || ' ERR2 ' || sqlerrm; end if; end;
  return got;
end $f$;

do $r0$ begin perform set_config('rh.log', 'R0 before: ' || pg_temp.rh_probe(), true); end $r0$;

-- >>> record
alter table public.action_requests drop constraint action_requests_type_check;
alter table public.action_requests add constraint action_requests_type_check check (type = any (array['complaint'::text, 'appeal'::text,
  'trade_request'::text, 'position_change'::text, 'stats_correction'::text, 'abandonment'::text, 'forfeit_appeal'::text, 'ea_id_change'::text]));
alter table public.action_requests add column if not exists requested_ea_id text;
comment on column public.action_requests.requested_ea_id is
  'v5.07 (ruling R10): the EA ID an ea_id_change request asks for; decide_ea_id_change writes it to the profile and this season''s sign-up.';

create or replace function public.guard_ea_id_change() returns trigger
language plpgsql security definer set search_path to '' as $f$
begin
  /* v5.07 (commissioner, 2026-12-03, ruling R10; Rule 1.1): an EA ID change request names the EA ID it asks for, one that
     differs from the profile's, and a member holds one open at a time. A copy of another member's EA ID may still be filed:
     the office looks into it, and decide_ea_id_change refuses to approve it while the other profile carries it */
  if new.type is distinct from 'ea_id_change' then return new; end if;
  new.requested_ea_id := nullif(btrim(coalesce(new.requested_ea_id, '')), '');
  if new.requested_ea_id is null then
    raise exception 'Write the EA ID you want on your profile (Rule 1.1).' using errcode = '22023';
  end if;
  if char_length(new.requested_ea_id) > 64 then
    raise exception 'An EA ID is at most 64 characters.' using errcode = '22023';
  end if;
  if lower(new.requested_ea_id) = lower(btrim(coalesce((select p.ea_id from public.profiles p where p.id = new.profile_id), ''))) then
    raise exception 'That is already the EA ID on your profile.' using errcode = '22023';
  end if;
  if exists (select 1 from public.action_requests a where a.profile_id = new.profile_id and a.type = 'ea_id_change'
              and a.status not in ('resolved', 'denied')) then
    raise exception 'You already have an EA ID change request open. The league office decides it before you file another (Rule 1.1).' using errcode = '42501';
  end if;
  new.route := 'commissioner';
  new.subject := coalesce(nullif(btrim(new.subject), ''), 'EA ID change');
  return new;
end $f$;
revoke all on function public.guard_ea_id_change() from public, anon, authenticated;
create trigger guard_ea_id_change_trg before insert on public.action_requests
  for each row execute function public.guard_ea_id_change();

create or replace function public.decide_ea_id_change(p_request uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path to '' as $f$
declare req public.action_requests; v_old text; v_resp text := nullif(btrim(coalesce(p_note, '')), '');
begin
  /* v5.07 (commissioner, 2026-12-03, ruling R10: "decided like a position change"; Rule 1.1): league staff or a
     commissioner decide; never one's own request (Rule 7.1); an approval writes the profile and this season's sign-up
     through the trusted door (guard_profile_role and guard_registration_columns let only it, a commissioner and the
     league's jobs change an EA ID), the relink trigger then links the member's unlinked lines by the club check, and
     audit_ea_identity records the change. A denial carries its reason (Rule 1.4) */
  if not (public.is_commissioner() or (public.is_staff() and not public.is_media_only_staff((select auth.uid())))) then
    raise exception 'EA ID changes are decided by league staff (Rule 1.1).' using errcode = '42501';
  end if;
  select * into req from public.action_requests where id = p_request and type = 'ea_id_change' for update;
  if req.id is null then raise exception 'EA ID change request not found.'; end if;
  if req.status in ('resolved', 'denied') then raise exception 'This request was already decided.'; end if;
  if not public.is_commissioner() and (select auth.uid()) in (req.profile_id, req.target_profile_id) then
    raise exception 'This is your own request, so another official or a commissioner decides it (Rule 7.1).' using errcode = '42501';
  end if;
  if p_approve then
    if exists (select 1 from public.profiles x where x.id <> req.profile_id and lower(btrim(coalesce(x.ea_id, ''))) = lower(req.requested_ea_id)) then
      raise exception 'That EA ID is on another member''s profile. A commissioner clears it there first (Rule 1.1).' using errcode = '42501';
    end if;
    select ea_id into v_old from public.profiles where id = req.profile_id;
    perform set_config('app.ea_change', 'request ' || req.id::text, true);
    perform set_config('app.role_grant', 'on', true);
    update public.profiles set ea_id = req.requested_ea_id where id = req.profile_id;
    update public.season_registrations set ea_id = req.requested_ea_id
     where profile_id = req.profile_id and season_id = public.current_season_id();
    perform set_config('app.role_grant', '', true);
    perform set_config('app.ea_change', '', true);
    v_resp := coalesce(v_resp, 'Approved. Your EA ID is now ' || req.requested_ea_id || coalesce(' (it was ' || nullif(btrim(v_old), '') || ')', '') || '.');
  elsif v_resp is null then
    raise exception 'Write why the change is denied. The member reads it with the decision (Rule 1.4).' using errcode = '22023';
  end if;
  update public.action_requests set status = case when p_approve then 'resolved' else 'denied' end, response = v_resp, updated_at = now()
   where id = req.id;
end $f$;
revoke all on function public.decide_ea_id_change(uuid, boolean, text) from public, anon;
grant execute on function public.decide_ea_id_change(uuid, boolean, text) to authenticated;

create or replace function public.audit_ea_identity() returns trigger
language plpgsql security definer set search_path to '' as $f$
declare v_how text := coalesce(nullif(current_setting('app.ea_change', true), ''),
                               case when (select auth.uid()) is null then 'a league job' when public.is_commissioner() then 'a commissioner' else 'the member' end);
begin
  /* v5.07 (commissioner, 2026-12-03, ruling R10: "every change writes an audit row"): an EA ID or an EA account link that
     changes on a profile, or an EA ID that changes on a sign-up, by any door */
  if tg_table_name = 'profiles' then
    if new.ea_id is distinct from old.ea_id then
      insert into public.admin_audit (action, target_type, target_id, detail)
      values ('ea_id_changed', 'profile', new.id::text, jsonb_build_object('from', old.ea_id, 'to', new.ea_id, 'how', v_how));
    end if;
    if new.ea_player_id is distinct from old.ea_player_id then
      insert into public.admin_audit (action, target_type, target_id, detail)
      values ('ea_account_link_changed', 'profile', new.id::text, jsonb_build_object('from', old.ea_player_id, 'to', new.ea_player_id, 'how', v_how));
    end if;
  elsif new.ea_id is distinct from old.ea_id then
    insert into public.admin_audit (action, target_type, target_id, detail)
    values ('signup_ea_id_changed', 'profile', new.profile_id::text, jsonb_build_object('season', new.season_id, 'from', old.ea_id, 'to', new.ea_id, 'how', v_how));
  end if;
  return null;
end $f$;
revoke all on function public.audit_ea_identity() from public, anon, authenticated;
create trigger profiles_audit_ea_identity after update of ea_id, ea_player_id on public.profiles
  for each row when (old.ea_id is distinct from new.ea_id or old.ea_player_id is distinct from new.ea_player_id)
  execute function public.audit_ea_identity();
create trigger registrations_audit_ea_identity after update of ea_id on public.season_registrations
  for each row when (old.ea_id is distinct from new.ea_id)
  execute function public.audit_ea_identity();

do $patch$
declare
  v_fn text[] := array['public.guard_profile_role()', 'public.guard_registration_columns()', 'public.ar_label(text)'];
  v_old text[] := array[
    $o$if public.trusted_writer() or public.is_commissioner() then return new; end if;$o$,
    $o$if public.trusted_writer() or public.is_commissioner() or public.is_staff() then return new; end if;$o$,
    $o$when 'forfeit_appeal' then 'forfeit appeal' else 'request' end;$o$];
  v_new text[] := array[
    $n$if public.trusted_writer() or public.is_commissioner() then return new; end if;
  /* v5.07 (commissioner, 2026-12-03, "Yes, send all", ruling R10; review of v5.03, ea-identity 0 to 2; Rule 1.1): a member
     no longer changes their own EA identity. The EA account link is the league's, learned from their games (the relink
     stamps it from inside a trigger, at depth 2; the importer is the trusted service role). The EA ID is fixed once they
     have signed up for any season, and one another profile carries is refused: a change is an EA ID change request,
     decided by the league office (decide_ea_id_change). Any member could write any persona or EA ID here, which took
     another player's lines, rating and games played (the 2026-12-02 check, holes A and C) */
  if new.ea_player_id is distinct from old.ea_player_id and pg_trigger_depth() = 1 then
    raise exception 'The league links your EA account from your games; it is not set by hand (Rule 1.1).' using errcode = '42501', hint = 'ea_by_request';
  end if;
  if new.ea_id is distinct from old.ea_id and nullif(btrim(coalesce(old.ea_id, '')), '') is not null
     and exists (select 1 from public.season_registrations sr where sr.profile_id = new.id) then
    raise exception 'Your EA ID is fixed once you have signed up. To change it, file an EA ID change request in the Action Center (Rule 1.1).' using errcode = '42501', hint = 'ea_by_request';
  end if;
  if new.ea_id is distinct from old.ea_id and nullif(btrim(coalesce(new.ea_id, '')), '') is not null
     and exists (select 1 from public.profiles x where x.id <> new.id and lower(btrim(coalesce(x.ea_id, ''))) = lower(btrim(new.ea_id))) then
    raise exception 'That EA ID is already on another member''s profile. If it is yours, file an EA ID change request in the Action Center (Rule 1.1).' using errcode = '42501', hint = 'ea_by_request';
  end if;$n$,
    $n$/* v5.07 (commissioner, 2026-12-03, ruling R10; Rule 1.1): a sign-up keeps the EA ID it was made with; only a commissioner
     or a trusted door (decide_ea_id_change) changes it, staff included */
  if tg_op = 'UPDATE' and new.ea_id is distinct from old.ea_id and not (public.trusted_writer() or public.is_commissioner()) then
    raise exception 'A sign-up keeps the EA ID it was made with. To change your EA ID, file an EA ID change request in the Action Center (Rule 1.1).' using errcode = '42501', hint = 'ea_by_request';
  end if;
  if public.trusted_writer() or public.is_commissioner() or public.is_staff() then return new; end if;$n$,
    $n$when 'forfeit_appeal' then 'forfeit appeal' when 'ea_id_change' then 'EA ID change request' else 'request' end;$n$];
  i int; d text; n int;
begin
  if array_length(v_fn, 1) <> array_length(v_old, 1) or array_length(v_old, 1) <> array_length(v_new, 1) then
    raise exception 'v5.07: the patch arrays differ in length';
  end if;
  for i in 1 .. array_length(v_fn, 1) loop
    d := pg_get_functiondef(v_fn[i]::regprocedure);
    n := (length(d) - length(replace(d, v_old[i], ''))) / length(v_old[i]);
    if n <> 1 then raise exception 'v5.07: anchor % in % matched % times', i, v_fn[i], n; end if;
    d := replace(d, v_old[i], v_new[i]);
    if position(v_new[i] in d) = 0 then raise exception 'v5.07: patch % in % did not take', i, v_fn[i]; end if;
    execute d;
  end loop;
end $patch$;

-- self-checks: each must hold, or the migration fails and nothing is applied
do $check$
begin
  if not exists (select 1 from pg_indexes where indexname = 'profiles_ea_player_id_key' and indexdef ~* 'unique') then
    raise exception 'v5.07 check: ea_player_id is not unique';
  end if;
  if position('ea_by_request' in pg_get_functiondef('public.guard_profile_role()'::regprocedure)) = 0
     or position('ea_by_request' in pg_get_functiondef('public.guard_registration_columns()'::regprocedure)) = 0 then
    raise exception 'v5.07 check: an EA ID guard is missing';
  end if;
  if position('if public.trusted_writer() or public.is_commissioner() then return new' in pg_get_functiondef('public.guard_profile_role()'::regprocedure))
     > position('pg_trigger_depth() = 1' in pg_get_functiondef('public.guard_profile_role()'::regprocedure)) then
    raise exception 'v5.07 check: the EA identity guard runs before the trusted return';
  end if;
  if public.ar_label('ea_id_change') <> 'EA ID change request' then raise exception 'v5.07 check: ar_label'; end if;
  if has_function_privilege('anon', 'public.decide_ea_id_change(uuid, boolean, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.decide_ea_id_change(uuid, boolean, text)', 'execute')
     or has_function_privilege('authenticated', 'public.audit_ea_identity()', 'execute')
     or has_function_privilege('authenticated', 'public.guard_ea_id_change()', 'execute') then
    raise exception 'v5.07 check: grants';
  end if;
  if (select count(*) from pg_trigger where tgname in ('profiles_audit_ea_identity', 'registrations_audit_ea_identity', 'guard_ea_id_change_trg')) <> 3 then
    raise exception 'v5.07 check: triggers';
  end if;
end $check$;
-- <<< record

do $r2$ begin perform set_config('rh.log', current_setting('rh.log') || '; R1 record ran; R2 ' || pg_temp.rh_probe() || '; ' || pg_temp.rh_opposite(), true); end $r2$;
do $end$ begin raise exception 'REHEARSAL OK (rolled back): %', current_setting('rh.log'); end $end$;
