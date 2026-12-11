-- v5.29 (2026-12-11): players can no longer change their own console or console name once they have signed up.
-- Commissioner, 2026-12-11, asked "Should players also be locked out of changing their console and console name?": "Lock
-- them too".
--
-- v5.07 (ruling R10) fixed a member's EA ID once they had signed up for any season; the console and the console name stayed
-- theirs to correct on You (Rule 1.1). They are now fixed the same way: guard_profile_role refuses a member's own change of
-- either once a value is on file and they have signed up (a first entry stays free), and guard_registration_columns keeps a
-- sign-up's console details for anyone but a commissioner or a trusted door, staff included. The suggested server stays the
-- member's: it is a preference their management reads (Rule 4.2), not identity.
-- A member asks for a change with the one request the EA ID already used (type key ea_id_change, now "EA ID or console
-- change"): two new columns, requested_platform and requested_platform_gamertag; guard_ea_id_change needs at least one
-- value that differs from the profile, still one open request at a time; decide_ea_id_change applies each value asked for to
-- the profile and this season's sign-up, records a console change in admin_audit (console_details_changed) and tells the
-- member what changed in its response. A commissioner corrects them directly with office_set_member_details (v5.28).
-- action_requests carries table-level grants, so the two columns are readable and insertable as the others are.
--
-- Rehearsed 2026-12-11 on production in one transaction ended by an UNCAUGHT raise (nothing kept; afterwards the columns
-- absent, the lock absent, the member's console unchanged), probes as the roles the site uses:
--   self-console:refused(42501) self-tag:refused(42501) self-server:allowed self-signup-tag:refused(42501)
--   empty-req:refused(22023) console-req:filed subject=Console change second-open:refused(42501) never-signed-up:allowed
--   | a staffer approved it: profile and this season's sign-up both changed console, console name changed, EA ID unchanged
--   | response "Approved: your console is now PlayStation; your console name is now ...." | audit=1
--   | commissioner-correction (office_set_member_details) still ok.

alter table public.action_requests add column if not exists requested_platform text;
alter table public.action_requests add column if not exists requested_platform_gamertag text;
do $c$ begin
  if not exists (select 1 from pg_constraint where conname = 'action_requests_requested_platform_ck') then
    alter table public.action_requests add constraint action_requests_requested_platform_ck
      check (requested_platform is null or requested_platform in ('XSX', 'PS5'));
  end if;
end $c$;

create or replace function public.guard_ea_id_change()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
declare pr public.profiles;
begin
  /* v5.07 (ruling R10; Rule 1.1): an EA ID change request names what it asks for, differing from the profile, one open at
     a time. v5.29 (commissioner, 2026-12-11: "Lock them too"): the console and the console name are fixed the same way once
     a member has signed up, so the one request now asks for any of the three; the type key stays ea_id_change. A copy of
     another member's EA ID may still be filed: the office looks into it, and decide_ea_id_change refuses to approve it
     while the other profile carries it */
  if new.type is distinct from 'ea_id_change' then return new; end if;
  select * into pr from public.profiles p where p.id = new.profile_id;
  new.requested_ea_id := nullif(btrim(coalesce(new.requested_ea_id, '')), '');
  new.requested_platform := nullif(btrim(coalesce(new.requested_platform, '')), '');
  new.requested_platform_gamertag := nullif(btrim(coalesce(new.requested_platform_gamertag, '')), '');
  if new.requested_ea_id is not null and lower(new.requested_ea_id) = lower(btrim(coalesce(pr.ea_id, ''))) then new.requested_ea_id := null; end if;
  if new.requested_platform is not null and new.requested_platform = coalesce(pr.platform, '') then new.requested_platform := null; end if;
  if new.requested_platform_gamertag is not null and new.requested_platform_gamertag = btrim(coalesce(pr.platform_gamertag, '')) then new.requested_platform_gamertag := null; end if;
  if new.requested_ea_id is null and new.requested_platform is null and new.requested_platform_gamertag is null then
    raise exception 'Write the EA ID, console or console name you want on your profile, different from what is there now (Rule 1.1).' using errcode = '22023';
  end if;
  if char_length(coalesce(new.requested_ea_id, '')) > 64 or char_length(coalesce(new.requested_platform_gamertag, '')) > 64 then
    raise exception 'An EA ID or a console name is at most 64 characters.' using errcode = '22023';
  end if;
  if new.requested_platform is not null and new.requested_platform not in ('XSX', 'PS5') then
    raise exception 'The console is Xbox or PlayStation.' using errcode = '22023';
  end if;
  if exists (select 1 from public.action_requests a where a.profile_id = new.profile_id and a.type = 'ea_id_change'
              and a.status not in ('resolved', 'denied')) then
    raise exception 'You already have a change request for your EA ID or console open. The league office decides it before you file another (Rule 1.1).' using errcode = '42501';
  end if;
  new.route := 'commissioner';
  new.subject := case when new.requested_ea_id is not null and new.requested_platform is null and new.requested_platform_gamertag is null then 'EA ID change'
                      when new.requested_ea_id is null then 'Console change' else 'EA ID and console change' end;
  return new;
end
$fn$;

create or replace function public.decide_ea_id_change(p_request uuid, p_approve boolean, p_note text)
returns void
language plpgsql
security definer
set search_path to ''
as $fn$
declare req public.action_requests; pr public.profiles; v_resp text := nullif(btrim(coalesce(p_note, '')), ''); v_said text[] := '{}';
begin
  /* v5.07 (ruling R10, "decided like a position change"; Rule 1.1): league staff or a commissioner decide; never one's own
     request (Rule 7.1); an approval writes the profile and this season's sign-up through the trusted door, the relink
     trigger links the member's unlinked lines by the club check, and audit_ea_identity records an EA ID change. A denial
     carries its reason (Rule 1.4).
     v5.29 (commissioner, 2026-12-11: "Lock them too"): the request may also ask for a console or console name; an approval
     applies each value it asks for, and a console change is recorded in admin_audit as console_details_changed */
  if not (public.is_commissioner() or (public.is_staff() and not public.is_media_only_staff((select auth.uid())))) then
    raise exception 'EA ID and console changes are decided by league staff (Rule 1.1).' using errcode = '42501';
  end if;
  select * into req from public.action_requests where id = p_request and type = 'ea_id_change' for update;
  if req.id is null then raise exception 'Change request not found.'; end if;
  if req.status in ('resolved', 'denied') then raise exception 'This request was already decided.'; end if;
  if not public.is_commissioner() and (select auth.uid()) in (req.profile_id, req.target_profile_id) then
    raise exception 'This is your own request, so another official or a commissioner decides it (Rule 7.1).' using errcode = '42501';
  end if;
  if p_approve then
    if req.requested_ea_id is not null and exists (select 1 from public.profiles x where x.id <> req.profile_id and lower(btrim(coalesce(x.ea_id, ''))) = lower(req.requested_ea_id)) then
      raise exception 'That EA ID is on another member''s profile. A commissioner clears it there first (Rule 1.1).' using errcode = '42501';
    end if;
    select * into pr from public.profiles where id = req.profile_id;
    perform set_config('app.ea_change', 'request ' || req.id::text, true);
    perform set_config('app.role_grant', 'on', true);
    update public.profiles
       set ea_id = coalesce(req.requested_ea_id, ea_id), platform = coalesce(req.requested_platform, platform),
           platform_gamertag = coalesce(req.requested_platform_gamertag, platform_gamertag)
     where id = req.profile_id;
    update public.season_registrations
       set ea_id = coalesce(req.requested_ea_id, ea_id), platform = coalesce(req.requested_platform, platform),
           platform_gamertag = coalesce(req.requested_platform_gamertag, platform_gamertag)
     where profile_id = req.profile_id and season_id = public.current_season_id();
    perform set_config('app.role_grant', '', true);
    perform set_config('app.ea_change', '', true);
    if req.requested_ea_id is not null then v_said := v_said || ('your EA ID is now ' || req.requested_ea_id || coalesce(' (it was ' || nullif(btrim(pr.ea_id), '') || ')', '')); end if;
    if req.requested_platform is not null then v_said := v_said || ('your console is now ' || case req.requested_platform when 'XSX' then 'Xbox' else 'PlayStation' end); end if;
    if req.requested_platform_gamertag is not null then v_said := v_said || ('your console name is now ' || req.requested_platform_gamertag); end if;
    if req.requested_platform is not null or req.requested_platform_gamertag is not null then
      insert into public.admin_audit (actor, action, target_type, target_id, detail)
      values ((select auth.uid()), 'console_details_changed', 'profile', req.profile_id::text,
              jsonb_build_object('request', req.id, 'platform', jsonb_build_object('from', pr.platform, 'to', coalesce(req.requested_platform, pr.platform)),
                                 'platform_gamertag', jsonb_build_object('from', pr.platform_gamertag, 'to', coalesce(req.requested_platform_gamertag, pr.platform_gamertag))));
    end if;
    v_resp := coalesce(v_resp, 'Approved: ' || array_to_string(v_said, '; ') || '.');
  elsif v_resp is null then
    raise exception 'Write why the change is denied. The member reads it with the decision (Rule 1.4).' using errcode = '22023';
  end if;
  update public.action_requests set status = case when p_approve then 'resolved' else 'denied' end, response = v_resp, updated_at = now()
   where id = req.id;
end
$fn$;

/* guard_profile_role: the console and console name are fixed for a member once they have signed up, like the EA ID */
do $p$
declare src text := pg_get_functiondef('public.guard_profile_role()'::regprocedure); n int;
  anchor text := E'  if new.ea_id is distinct from old.ea_id and nullif(btrim(coalesce(new.ea_id, \'\')), \'\') is not null\n';
  ins text := E'  /* v5.29 (commissioner, 2026-12-11: "Lock them too"; Rule 1.1): the console and the console name are fixed the same way once\n     a member has signed up for any season; a change is a change request decided by the league office, or a commissioner\'s\n     correction (office_set_member_details). A first entry is free, so a member who never gave one may still add it */\n  if (new.platform is distinct from old.platform and nullif(btrim(coalesce(old.platform, \'\')), \'\') is not null\n      or new.platform_gamertag is distinct from old.platform_gamertag and nullif(btrim(coalesce(old.platform_gamertag, \'\')), \'\') is not null)\n     and exists (select 1 from public.season_registrations sr where sr.profile_id = new.id) then\n    raise exception \'Your console and console name are fixed once you have signed up. To change them, file a change request in the Action Center (Rule 1.1).\' using errcode = \'42501\', hint = \'console_by_request\';\n  end if;\n';
begin
  n := (length(src) - length(replace(src, anchor, ''))) / length(anchor);
  if n <> 1 then raise exception 'v5.29: guard_profile_role anchor found % times', n; end if;
  execute replace(src, anchor, ins || anchor);
end $p$;

/* guard_registration_columns: a sign-up keeps its console and console name too; only a commissioner or a trusted door changes them */
do $r$
declare src text := pg_get_functiondef('public.guard_registration_columns()'::regprocedure); n int;
  anchor text := E'  if public.trusted_writer() or public.is_commissioner() or public.is_staff() then return new; end if;\n';
  ins text := E'  /* v5.29 (commissioner, 2026-12-11: "Lock them too"; Rule 1.1): a sign-up keeps its console and console name; only a\n     commissioner or a trusted door (decide_ea_id_change, office_set_member_details) changes them, staff included */\n  if tg_op = \'UPDATE\' and (new.platform is distinct from old.platform or new.platform_gamertag is distinct from old.platform_gamertag)\n     and not (public.trusted_writer() or public.is_commissioner()) then\n    raise exception \'A sign-up keeps the console details it was made with. To change them, file a change request in the Action Center (Rule 1.1).\' using errcode = \'42501\', hint = \'console_by_request\';\n  end if;\n';
begin
  n := (length(src) - length(replace(src, anchor, ''))) / length(anchor);
  if n <> 1 then raise exception 'v5.29: guard_registration_columns anchor found % times', n; end if;
  execute replace(src, anchor, ins || anchor);
end $r$;

do $chk$ begin
  if pg_get_functiondef('public.guard_profile_role()'::regprocedure) not like '%console_by_request%' then raise exception 'v5.29: profile lock missing'; end if;
  if pg_get_functiondef('public.guard_registration_columns()'::regprocedure) not like '%console_by_request%' then raise exception 'v5.29: sign-up lock missing'; end if;
  if has_function_privilege('anon', 'public.decide_ea_id_change(uuid,boolean,text)', 'EXECUTE') then raise exception 'v5.29: anon may decide'; end if;
  if not has_function_privilege('authenticated', 'public.decide_ea_id_change(uuid,boolean,text)', 'EXECUTE') then raise exception 'v5.29: decide lost its grant'; end if;
end $chk$;
