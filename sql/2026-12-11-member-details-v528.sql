-- v5.28 (2026-12-11): a commissioner edits a member's console details from the member record.
-- Commissioner, 2026-12-11: "How can a commissioner edit a player's info like EA ID, console and gamertag and such from the
-- control center?" then "Yes, Build it ... Continue to keep those features locked for the players, but allow commissioners
-- to change those details."
--
-- Until now the Season 2 site had no office door for these: a member's EA ID changed only through an EA ID change request
-- (v5.07, ruling R10), and the console, console name and server only from the member's own You page. The database already
-- let a commissioner write them (guard_profile_role and guard_registration_columns pass is_commissioner()), but only by a
-- hand-made PATCH, with no reason kept and the member told nothing.
--
-- public.office_set_member_details is the one door: a commissioner only; a reason is required (it is written to the audit
-- row and shown to the member, Rule 1.4); the EA ID is refused when another profile already carries it, in any case, the
-- same test as decide_ea_id_change; the current season's sign-up follows the profile (EA ID, console, console name) so the
-- draft board and the club's party invite read the corrected values; audit_ea_identity records an EA ID change as
-- "commissioner: <reason>" and a member_details_changed row records every field that changed; the member gets one site
-- notice (no Discord DM). A call that changes nothing is refused rather than writing an empty audit row.
-- Players keep exactly what they had: the EA ID stays fixed for them once they have signed up (Rule 1.1, R10), and they
-- may still correct their own console and console name (Rule 1.1). The site name is not editable here: it follows the
-- member's Discord name (v3.22 ruling), and discord-sync would put it back on the next sweep.

create or replace function public.office_set_member_details(
  p_profile uuid, p_ea_id text, p_platform text, p_platform_gamertag text, p_preferred_server text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  pr public.profiles;
  v_ea text := nullif(btrim(coalesce(p_ea_id, '')), '');
  v_pf text := nullif(btrim(coalesce(p_platform, '')), '');
  v_tag text := nullif(btrim(coalesce(p_platform_gamertag, '')), '');
  v_srv text := nullif(btrim(coalesce(p_preferred_server, '')), '');
  v_why text := btrim(coalesce(p_reason, ''));
  v_changed jsonb := '{}'::jsonb;
  v_said text[] := '{}';
begin
  /* v5.28: a commissioner only (is_commissioner() reads the ban, v4.97); staff decide EA ID change requests instead */
  if not public.is_commissioner() then
    raise exception 'Only a commissioner edits a member''s details (Rule 1.1).' using errcode = '42501';
  end if;
  if v_why !~ '\S' or length(v_why) < 5 then
    raise exception 'Write why the details change. The member reads it with the notice (Rule 1.4).' using errcode = '22023';
  end if;
  if length(v_why) > 500 then raise exception 'Keep the reason under 500 characters.' using errcode = '22023'; end if;
  select * into pr from public.profiles where id = p_profile for update;
  if pr.id is null then raise exception 'No member with that id.' using errcode = 'P0002'; end if;
  if v_pf is not null and v_pf not in ('XSX', 'PS5') then
    raise exception 'The console is Xbox (XSX) or PlayStation (PS5).' using errcode = '22023';
  end if;
  if length(coalesce(v_ea, '')) > 64 or length(coalesce(v_tag, '')) > 64 or length(coalesce(v_srv, '')) > 64 then
    raise exception 'A detail is too long (64 characters at most).' using errcode = '22023';
  end if;
  if v_ea is not null and lower(v_ea) is distinct from lower(btrim(coalesce(pr.ea_id, '')))
     and exists (select 1 from public.profiles x where x.id <> pr.id and lower(btrim(coalesce(x.ea_id, ''))) = lower(v_ea)) then
    raise exception 'That EA ID is on another member''s profile. Clear it there first (Rule 1.1).' using errcode = '23505';
  end if;

  if v_ea is distinct from nullif(btrim(coalesce(pr.ea_id, '')), '') then
    v_changed := v_changed || jsonb_build_object('ea_id', jsonb_build_object('from', pr.ea_id, 'to', v_ea));
    v_said := v_said || ('EA ID ' || coalesce(v_ea, 'cleared'));
  end if;
  if v_pf is distinct from pr.platform then
    v_changed := v_changed || jsonb_build_object('platform', jsonb_build_object('from', pr.platform, 'to', v_pf));
    v_said := v_said || ('console ' || coalesce(case v_pf when 'XSX' then 'Xbox' when 'PS5' then 'PlayStation' end, 'cleared'));
  end if;
  if v_tag is distinct from nullif(btrim(coalesce(pr.platform_gamertag, '')), '') then
    v_changed := v_changed || jsonb_build_object('platform_gamertag', jsonb_build_object('from', pr.platform_gamertag, 'to', v_tag));
    v_said := v_said || ('console name ' || coalesce(v_tag, 'cleared'));
  end if;
  if v_srv is distinct from nullif(btrim(coalesce(pr.preferred_server, '')), '') then
    v_changed := v_changed || jsonb_build_object('preferred_server', jsonb_build_object('from', pr.preferred_server, 'to', v_srv));
    v_said := v_said || ('suggested server ' || coalesce(v_srv, 'no preference'));
  end if;
  if v_changed = '{}'::jsonb then
    raise exception 'Nothing changed: these are already the member''s details.' using errcode = '22023';
  end if;

  perform set_config('app.ea_change', 'commissioner: ' || left(v_why, 200), true);
  update public.profiles
     set ea_id = v_ea, platform = v_pf, platform_gamertag = v_tag, preferred_server = v_srv
   where id = pr.id;
  update public.season_registrations
     set ea_id = v_ea, platform = v_pf, platform_gamertag = v_tag
   where profile_id = pr.id and season_id = public.current_season_id();
  perform set_config('app.ea_change', '', true);

  insert into public.admin_audit (actor, action, target_type, target_id, detail)
  values ((select auth.uid()), 'member_details_changed', 'profile', pr.id::text,
          jsonb_build_object('changed', v_changed, 'reason', v_why));

  /* one site notice, never a DM; silent when a commissioner edits their own record (create_notification) */
  perform public.create_notification(pr.id, 'profile', 'The league office updated your details',
    'Changed: ' || array_to_string(v_said, ', ') || '. Reason: ' || v_why, 'you', null);

  return jsonb_build_object('id', pr.id, 'ea_id', v_ea, 'platform', v_pf, 'platform_gamertag', v_tag,
                            'preferred_server', v_srv, 'changed', v_changed);
end
$fn$;

revoke all on function public.office_set_member_details(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.office_set_member_details(uuid, text, text, text, text, text) to authenticated;

-- Rehearsed 2026-12-11 (sql/2026-12-11-member-details-v528.rehearsal.sql): staff, the member and a blank reason, another
-- profile's EA ID, a bad console and an unchanged form are refused; a commissioner's change reaches the profile, the sign-up,
-- three audit rows and one site notice; no DM; anon has no EXECUTE.

-- self-checks
do $chk$
declare f regprocedure := 'public.office_set_member_details(uuid, text, text, text, text, text)'::regprocedure;
begin
  if has_function_privilege('anon', f, 'EXECUTE') then raise exception 'v5.28: anon may execute office_set_member_details'; end if;
  if not has_function_privilege('authenticated', f, 'EXECUTE') then raise exception 'v5.28: authenticated lost EXECUTE'; end if;
  if not (select prosecdef from pg_proc where oid = f) then raise exception 'v5.28: not SECURITY DEFINER'; end if;
end
$chk$;
