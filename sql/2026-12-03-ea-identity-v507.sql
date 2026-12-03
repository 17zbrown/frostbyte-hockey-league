-- v5.07 (2026-12-03): ruling R10, the EA identity (review of v4.97 to v5.03, ea-identity 0, 1 and 2).
--
-- Commissioner, 2026-12-03, asked "Send the fixes, with the EA ID lock and the two re-posted guides?": "Yes, send all".
-- The ruling: members can no longer change their own EA ID (profiles.ea_id) or EA account link (profiles.ea_player_id)
-- after sign-up; a change goes through the league office as a request, decided like a position change; every change writes
-- an audit row; the importer checks the club before crediting a line by persona or EA ID (a mismatch is left unlinked and
-- flagged: netlify/functions/ingest-stats.js, in the site part of this change); uniqueness on ea_player_id is checked
-- (profiles_ea_player_id_key, a unique index where not null, already stands; the self-checks below hold it). Rule 1.1.
--
-- Live data first (2026-12-03, counts only): one EA ID is shared by two profiles, one holding the persona and every line,
-- the other with no line, sign-up or roster spot, and neither in the Discord nor expelled (an abandoned duplicate, the
-- 2026-12-02 check). Left as it is: nothing here changes an existing EA ID, and a new copy of it is refused.
--
-- What changes:
--   guard_profile_role: after the trusted and commissioner return, a member's own change refuses (42501, hint
--     ea_by_request): ea_player_id at trigger depth 1 (the league's relink stamps it from inside a trigger, at depth 2,
--     and the importer is the trusted service role); ea_id once the member has signed up for any season; and an ea_id that
--     another profile already carries (case and spaces ignored). Raised, not reverted: it fails loud.
--   guard_registration_columns: a sign-up keeps the EA ID it was made with (only a commissioner or a trusted door changes
--     it). The held _filing_bar match on past EA IDs stays unbuilt: an EA ID now never moves on a member's own word.
--   action_requests: the type ea_id_change and the column requested_ea_id; guard_ea_id_change (one open request, a value
--     that differs from the profile's); ar_label names it; decide_ea_id_change(request, approve, statement), league staff or
--     a commissioner, never on their own request (Rule 7.1), refuses an EA ID another profile carries, writes the profile
--     and this season's sign-up through the trusted door, and records the decision (Rule 1.4).
--   audit_ea_identity on profiles and season_registrations: every change of an EA ID or an EA account link writes an
--     admin_audit row (who, from, to, and how: a request, a commissioner, a league job).
--
-- Applied as migration v507_ea_identity (2026-12-03): the text below from the alter table on, less the one comment line
-- "-- self-checks: each must hold, ..."; its self-checks passed, then tools/sql/grant-audit.sql returned zero rows.
-- Rehearsal: sql/2026-12-03-ea-identity-v507.rehearsal.sql.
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
