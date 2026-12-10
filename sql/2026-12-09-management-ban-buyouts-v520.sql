-- v5.20 (2026-12-09): a ban from club management, suspension buy-outs read from the Discord roles, and a commissioner's
-- change to a suspension's length from the Staff Desk.
--
-- Commissioner, 2026-12-09, after the appeal of the Dec 6 Club abandonment suspension was decided on the site
-- ("Suspension length reduced to one(1) season, ending after Season 2, and a full management ban."):
--   "1. build it. Also all suspensions/bans to be edited on the player tab in the staff desk."
--   "2. ... Since the appeal reduced the sentence to one season, and a management ban, announce that."
--   "[The member] also purchased the Single Season Suspension Buy Out, so technically he can play now but still have the
--    management ban for life. Can you make sure to read the roles so you can automatically allow him to act as an
--    non-suspended member like signing up for the season and whatnot?"
-- Asked, they chose: the management ban bars the club front office (Owner, General Manager and Assistant General Manager
-- seats, owner and GM/AGM applications and nominations), not staff positions; the announcement leaves out "for life"; a
-- buy-out ends every suspension, one for conduct in the Discord and its timeout included; a buy-out is announced in
-- #league-moves, "but keep it silent for this one".
--
-- Parts:
--   1. management_bans + is_management_banned + guard_management_ban on teams, owner_applications and
--      management_applications; _ban_from_management (the one door), ban_from_management and lift_management_ban
--      (commissioner), management_ban_record (the desk's read).
--   2. edit_suspension: a commissioner changes a suspension's length in its own terms; the member is told.
--   3. suspension_buyouts + _suspension_season_span + sync_suspension_buyouts (service role, called by discord-sync with
--      every holder of a buy-out role); app.buyout keeps the lift and expulsion announcements and the staff line honest.
--   4. The data: the buy-out roles, the quiet list, and this appeal's management ban with its announcement.

-- ===================================================================================================== part 1: tables
create table public.management_bans (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  reason      text not null check (btrim(reason) <> ''),
  request_id  uuid references public.action_requests(id) on delete set null,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  lifted_at   timestamptz,
  lifted_by   uuid references public.profiles(id) on delete set null,
  lift_reason text
);
/* one ban in force per member; a lifted one stays as history */
create unique index management_bans_one_active on public.management_bans (profile_id) where lifted_at is null;
alter table public.management_bans enable row level security;
revoke all on table public.management_bans from public, anon, authenticated;
create trigger live_mark_management_bans_ins after insert on public.management_bans
  referencing new table as new_rows for each statement execute function public._live_mark('discipline', '', '');
create trigger live_mark_management_bans_upd after update on public.management_bans
  referencing old table as old_rows new table as new_rows for each statement execute function public._live_mark('discipline', '', '');

/* v5.20: one row per member and buy-out role, ever. A role is a purchase, and a used one is spent even while the member
   keeps wearing it: a fresh row for a role seen again after an absence would let a member leave the server, rejoin and
   collect a second buy-out from one purchase. The commissioner re-arms a spent one by hand (redeemed_at null).
   shortcut: a second purchase of a role the member still wears is invisible (Discord shows one role), so it is re-armed by
   hand; revisit if members start buying the same tier twice. */
create table public.suspension_buyouts (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid not null references public.profiles(id) on delete cascade,
  role_id       text not null,
  covers        text not null check (covers in ('1', '2', 'any')),
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  redeemed_at   timestamptz,
  suspension_id uuid references public.suspensions(id) on delete set null,
  expulsion     boolean not null default false,
  quiet         boolean not null default false,
  unique (profile_id, role_id)
);
alter table public.suspension_buyouts enable row level security;
revoke all on table public.suspension_buyouts from public, anon, authenticated;

-- ============================================================================================ part 1: management ban
create or replace function public.is_management_banned(p_profile uuid)
 returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.management_bans b where b.profile_id = p_profile and b.lifted_at is null);
$$;

/* v5.20 (commissioner, 2026-12-09, chose "Club front office"): a member banned from club management may not hold an
   Owner, General Manager or Assistant General Manager seat or apply or be nominated for one (Rule 7.2). One guard on the
   three tables every route writes (the seat columns on teams, owner_applications, management_applications), so a seat
   door added later is held to it too. An application is refused when it is filed or moved into pending or approved;
   one already decided is history and is left alone. */
create or replace function public.guard_management_ban()
 returns trigger language plpgsql security definer set search_path to '' as $$
declare v_who uuid;
begin
  if tg_table_name = 'teams' then
    if new.owner_profile_id is not null and (tg_op = 'INSERT' or new.owner_profile_id is distinct from old.owner_profile_id)
       and public.is_management_banned(new.owner_profile_id) then v_who := new.owner_profile_id;
    elsif new.gm_profile_id is not null and (tg_op = 'INSERT' or new.gm_profile_id is distinct from old.gm_profile_id)
       and public.is_management_banned(new.gm_profile_id) then v_who := new.gm_profile_id;
    elsif new.agm_profile_id is not null and (tg_op = 'INSERT' or new.agm_profile_id is distinct from old.agm_profile_id)
       and public.is_management_banned(new.agm_profile_id) then v_who := new.agm_profile_id;
    end if;
  elsif new.status in ('pending', 'approved') and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    if tg_table_name = 'owner_applications' then
      if public.is_management_banned(new.profile_id) then v_who := new.profile_id; end if;
    elsif public.is_management_banned(coalesce(new.nominee_id, new.submitted_by)) then
      v_who := coalesce(new.nominee_id, new.submitted_by);
    end if;
  end if;
  if v_who is not null then
    raise exception '% is banned from club management, so they may not hold or apply for an Owner, General Manager or Assistant General Manager seat (Rule 7.2).',
      coalesce((select nullif(p.gamertag, '') from public.profiles p where p.id = v_who), 'This member') using errcode = '42501';
  end if;
  return new;
end $$;
create trigger a_guard_management_ban before insert or update of owner_profile_id, gm_profile_id, agm_profile_id
  on public.teams for each row execute function public.guard_management_ban();
create trigger a_guard_management_ban before insert or update on public.owner_applications
  for each row execute function public.guard_management_ban();
create trigger a_guard_management_ban before insert or update on public.management_applications
  for each row execute function public.guard_management_ban();

/* the one door: the ban, the seat it costs, the member's notice, the audit row and the announcement. p_by is the
   commissioner who entered it (the public door passes auth.uid(); a records fix names them) */
create or replace function public._ban_from_management(p_profile uuid, p_reason text, p_request uuid, p_by uuid)
 returns uuid language plpgsql security definer set search_path to '' as $$
declare v_id uuid; v_gt text; r record; v_seats int := 0; v_apps int := 0; v_n int; v_why text := rtrim(btrim(coalesce(p_reason, '')), '.');
begin
  if v_why = '' then raise exception 'Write the grounds for the ban from club management.'; end if;
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'A member') into v_gt from public.profiles p where p.id = p_profile;
  if v_gt is null then raise exception 'That member does not exist.'; end if;
  if public.is_management_banned(p_profile) then raise exception '% is already banned from club management.', v_gt; end if;
  insert into public.management_bans (profile_id, reason, request_id, created_by)
  values (p_profile, v_why || '.', p_request, p_by) returning id into v_id;
  /* the seat goes now (Rule 7.2); the guard has nothing to say about a seat being emptied */
  for r in select t.id, case when t.owner_profile_id = p_profile then 'owner' when t.gm_profile_id = p_profile then 'gm' else 'agm' end as role
             from public.teams t where p_profile in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id) loop
    perform public._set_team_seat(r.id, r.role, null, 'office');
    v_seats := v_seats + 1;
  end loop;
  /* and every application for a seat waiting on a decision, under app.app_decide as the sign-up follower withdraws one
     (owner_app_follows_signup). No handler: a guard that refuses stops the ban, and the commissioner sees why */
  perform set_config('app.app_decide', 'on', true);
  update public.owner_applications set status = 'withdrawn' where profile_id = p_profile and status = 'pending';
  get diagnostics v_n = row_count; v_apps := v_n;
  update public.management_applications
     set status = 'withdrawn', decided_at = now(), response = 'Withdrawn: the nominee is banned from club management (Rule 7.2).'
   where status = 'pending' and coalesce(nominee_id, submitted_by) = p_profile;
  get diagnostics v_n = row_count; v_apps := v_apps + v_n;
  perform set_config('app.app_decide', '', true);
  perform public.create_notification(p_profile, 'flag', 'You are banned from club management',
    'You may not hold or apply for an Owner, General Manager or Assistant General Manager seat while the ban stands'
    || case when v_seats > 0 then ', and you have been removed from your front-office seat' else '' end
    || case when v_apps > 0 then case when v_seats > 0 then ' and' else ',' end || ' your application for a seat has been withdrawn' else '' end
    || '. Grounds: ' || v_why || '. The ban does not by itself stop you from playing or signing up for a season. You may appeal it at any time (Rule 7.6).',
    'rulebook', null);
  insert into public.admin_audit (actor, action, target_type, target_id, detail)
  values (p_by, 'management_ban', 'profile', p_profile::text,
          jsonb_build_object('ban', v_id, 'reason', v_why, 'request', p_request, 'seats_removed', v_seats, 'applications_withdrawn', v_apps));
  /* announced like an expulsion (Rule 7.2 paragraph 6): the member's name, never the grounds. A records fix that posts
     its own wording sets app.mgmt_quiet and posts under the same reference, so a later lift still finds it */
  if coalesce(current_setting('app.mgmt_quiet', true), '') = 'on' then
    perform public.log_admin_action('league_moves_post_skipped', 'discord_post', 'mgmt_ban:' || v_id,
      jsonb_build_object('why', 'app.mgmt_quiet is on'));
  else
    perform public._league_moves_post('mgmt_ban:' || v_id,
      '🚫 ' || public._mention(p_profile) || ' is banned from club management (Rule 7.2).');
  end if;
  return v_id;
end $$;

create or replace function public.ban_from_management(p_profile uuid, p_reason text, p_request uuid default null)
 returns uuid language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_commissioner() then
    raise exception 'Only a commissioner bans a member from club management, entering what the vote of Rule 7.2 or an appeal under Rule 7.6 decided.' using errcode = '42501';
  end if;
  if p_profile = auth.uid() then raise exception 'You can''t rule on yourself (Rule 7.1).'; end if;
  return public._ban_from_management(p_profile, p_reason, p_request, auth.uid());
end $$;

create or replace function public.lift_management_ban(p_id uuid, p_reason text)
 returns void language plpgsql security definer set search_path to '' as $$
declare b public.management_bans; v_why text := rtrim(btrim(coalesce(p_reason, '')), '.');
begin
  if not public.is_commissioner() then
    raise exception 'Only a commissioner lifts a ban from club management (Rules 7.2 and 7.6).' using errcode = '42501';
  end if;
  if v_why = '' then raise exception 'Say why the ban is being lifted: the member is told the reason.'; end if;
  select * into b from public.management_bans where id = p_id for update;
  if b.id is null or b.lifted_at is not null then raise exception 'That ban from club management is not in force.'; end if;
  if b.profile_id = auth.uid() then raise exception 'You can''t rule on yourself (Rule 7.1).'; end if;
  update public.management_bans set lifted_at = now(), lifted_by = auth.uid(), lift_reason = v_why || '.' where id = p_id;
  perform public.create_notification(b.profile_id, 'flag', 'Your ban from club management is lifted',
    'You may hold and apply for a front-office seat again. Reason: ' || v_why || '. A seat you held before the ban is not restored by this.',
    'rulebook', null);
  insert into public.admin_audit (actor, action, target_type, target_id, detail)
  values (auth.uid(), 'management_ban_lifted', 'profile', b.profile_id::text, jsonb_build_object('ban', p_id, 'reason', v_why));
  if exists (select 1 from public.discord_post_log l where l.kind = 'league_moves' and l.ref = 'mgmt_ban:' || p_id) then
    perform public._league_moves_post('mgmt_ban_lifted:' || p_id,
      '↩️ ' || public._mention(b.profile_id) || ' is no longer banned from club management (Rule 7.2).');
  end if;
end $$;

/* the desk's read: whether a ban stands, since when, and its grounds for the member and league staff only (Rule 7.2) */
create or replace function public.management_ban_record(p_profile uuid)
 returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('id', b.id, 'since', b.created_at,
           'reason', case when auth.uid() = p_profile or public.is_staff() or public.is_commissioner() then b.reason end)
    from public.management_bans b where b.profile_id = p_profile and b.lifted_at is null;
$$;

-- ====================================================================================== part 2: edit a suspension
/* v5.20 (commissioner, 2026-12-09: "all suspensions/bans to be edited on the player tab in the staff desk"): a
   commissioner sets a suspension's length in its own terms (a game total, a last day or a final season), shorter or
   longer, to enter what a vote or an appeal decided or to correct the record. The grounds gain one dated line, the member
   is told the new length and the reason (Rule 7.2 paragraph 6), and the audit row keeps what it replaced. Nothing is
   announced: the length is not news the way an imposition or an overturn is. */
create or replace function public.edit_suspension(p_id uuid, p_games integer default null, p_ends_at timestamptz default null,
                                                  p_until_season integer default null, p_reason text default null)
 returns void language plpgsql security definer set search_path to '' as $$
declare s public.suspensions; v_new public.suspensions; v_snum int; v_ends timestamptz; v_old text; v_len text;
        v_why text := rtrim(btrim(coalesce(p_reason, '')), '.');
begin
  if not public.is_commissioner() then
    raise exception 'Only a commissioner changes the length of a suspension (Rule 7.2).' using errcode = '42501';
  end if;
  if v_why = '' then raise exception 'Say why the length is changing: the member is told the reason.'; end if;
  select * into s from public.suspensions where id = p_id for update;
  if s.id is null then raise exception 'That suspension no longer exists.'; end if;
  if s.status <> 'active' or s.mode = 'warning' then
    raise exception 'Only a suspension in force can be changed; a lifted or served one, or a formal warning, cannot.';
  end if;
  if s.profile_id = auth.uid() then raise exception 'You can''t rule on yourself (Rule 7.1).'; end if;
  v_old := public._league_moves_len(s);
  if s.mode = 'games' then
    if coalesce(p_games, 0) < 1 then raise exception 'Enter the total number of games.'; end if;
    if p_games = s.games_total then raise exception 'That is the length it already has.'; end if;
    update public.suspensions set games_total = p_games where id = p_id;
  elsif s.mode = 'date' then
    if p_ends_at is null then raise exception 'Pick the last day.'; end if;
    v_ends := (((p_ends_at at time zone 'America/New_York')::date + time '23:59:59') at time zone 'America/New_York');
    if v_ends is not distinct from s.ends_at then raise exception 'That is the length it already has.'; end if;
    update public.suspensions set ends_at = v_ends where id = p_id;
  else
    select se.number into v_snum from public.seasons se where se.id = s.season_id;
    if p_until_season is null or p_until_season < coalesce(v_snum, 1) then
      raise exception 'Enter a final season of % or later.', coalesce(v_snum, 1);
    end if;
    if p_until_season is not distinct from s.until_season then raise exception 'That is the length it already has.'; end if;
    update public.suspensions set until_season = p_until_season where id = p_id;
  end if;
  select * into v_new from public.suspensions where id = p_id;
  v_len := public._league_moves_len(v_new);
  update public.suspensions set reason = reason || E'\nChanged by a commissioner on '
         || to_char(now() at time zone 'America/New_York', 'FMMonth FMDD, YYYY') || ': it now runs ' || v_len || '. ' || v_why || '.'
   where id = p_id;
  perform public.create_notification(s.profile_id, 'flag', 'Your suspension has been changed',
    'It now runs ' || v_len || ' (it ran ' || v_old || '). Reason: ' || v_why || '. You may appeal it at any time (Rule 7.6).',
    'rulebook', null);
  insert into public.admin_audit (actor, action, target_type, target_id, detail)
  values (auth.uid(), 'suspension_changed', 'suspension', p_id::text,
          jsonb_build_object('profile', s.profile_id, 'was', v_old, 'now', v_len, 'games_total', s.games_total,
                             'ends_at', s.ends_at, 'until_season', s.until_season, 'reason', v_why));
end $$;

-- ================================================================================================= part 3: buy-outs
/* how many seasons a suspension runs, for the buy-out it needs: a suspension in games or to a date counts as one, one
   with no final season as none can say (null: only the 3+ buy-out covers it) */
create or replace function public._suspension_season_span(s public.suspensions)
 returns integer language sql stable security definer set search_path to '' as $$
  select case when s.mode in ('games', 'date') then 1
              when s.mode = 'seasons' and s.until_season is not null then
                greatest(1, s.until_season - coalesce((select se.number from public.seasons se where se.id = s.season_id), s.until_season) + 1)
         end;
$$;

/* v5.20 (commissioner, 2026-12-09: "read the roles so you can automatically allow him to act as an non-suspended member";
   asked, "Every suspension", and a buy-out is announced unless kept quiet): discord-sync sends every guild member
   wearing a role in app_config.discord_buyout_roles ({"<role id>": 1 | 2 | "any"}), from a member list that loaded whole.
   Each member and role is one purchase (suspension_buyouts); an unused one ends the first sanction it covers, the one
   the member is serving or, failing that, the next one imposed (Rule 7.2): status lifted, one dated line on the grounds,
   the member told, the audit row, and a #league-moves line when the sanction itself was announced and its id is not in
   app_config.buyout_quiet. app.buyout tells the lift and expulsion triggers that this door speaks for itself. One member
   failing never stops the rest: the error is returned, and the sweep fails its run loudly with it. */
create or replace function public.sync_suspension_buyouts(p_holders jsonb)
 returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_cfg jsonb; v_quietl jsonb; h record; v_pid uuid; v_banned boolean; v_bat timestamptz; v_gt text; v_cover text;
        b public.suspension_buyouts; s public.suspensions; v_span int; v_mb boolean; v_quiet boolean; v_who text;
        v_out jsonb := jsonb_build_object('holders', 0, 'unlinked', 0, 'redeemed', '[]'::jsonb, 'waiting', '[]'::jsonb, 'errors', '[]'::jsonb);
begin
  select c.value::jsonb into v_cfg from public.app_config c where c.key = 'discord_buyout_roles';
  if v_cfg is null or jsonb_typeof(v_cfg) <> 'object' or v_cfg = '{}'::jsonb then
    raise exception 'app_config discord_buyout_roles is not set: no buy-out role is known';
  end if;
  if p_holders is null or jsonb_typeof(p_holders) <> 'array' then raise exception 'p_holders must be an array of {discord_id, role_id}'; end if;
  select coalesce(c.value::jsonb, '[]'::jsonb) into v_quietl from public.app_config c where c.key = 'buyout_quiet';
  v_quietl := coalesce(v_quietl, '[]'::jsonb);
  /* the cheapest buy-out that covers a suspension is spent first, so a member holding two keeps the larger one */
  for h in select d.did, d.rid from (select distinct x->>'discord_id' as did, x->>'role_id' as rid from jsonb_array_elements(p_holders) x) d
            order by d.did, case v_cfg ->> d.rid when '1' then 1 when '2' then 2 else 3 end loop
    v_cover := v_cfg ->> h.rid;
    if v_cover is null then
      v_out := jsonb_set(v_out, '{errors}', (v_out->'errors') || to_jsonb('role ' || coalesce(h.rid, '?') || ' is not a buy-out role'));
      continue;
    end if;
    select p.id, coalesce(p.banned, false), p.banned_at, coalesce(nullif(p.gamertag, ''), 'A member')
      into v_pid, v_banned, v_bat, v_gt from public.profiles p where p.discord_id = h.did;
    if v_pid is null then v_out := jsonb_set(v_out, '{unlinked}', to_jsonb((v_out->>'unlinked')::int + 1)); continue; end if;
    v_out := jsonb_set(v_out, '{holders}', to_jsonb((v_out->>'holders')::int + 1));
    insert into public.suspension_buyouts (profile_id, role_id, covers) values (v_pid, h.rid, v_cover)
    on conflict (profile_id, role_id) do update set last_seen_at = now()
    returning * into b;
    continue when b.redeemed_at is not null;
    begin
      if v_banned then
        if v_cover <> 'any' then
          v_out := jsonb_set(v_out, '{waiting}', (v_out->'waiting') || jsonb_build_object('member', v_gt, 'needs', 'the 3+ Season Suspension/Ban Buy Out for an expulsion'));
          continue;
        end if;
        perform set_config('app.buyout', 'on', true);
        perform set_config('app.role_grant', 'on', true);   -- banned is a protected profile column (guard_profile_role)
        update public.profiles set banned = false, ban_reason = null, banned_at = null, banned_by = null where id = v_pid;
        insert into public.ban_events (profile_id, action, reason, actor_id) values (v_pid, 'unban', 'Bought out (Rule 7.2)', null);
        perform set_config('app.role_grant', '', true);
        perform set_config('app.buyout', '', true);
        if (select p.banned from public.profiles p where p.id = v_pid) then raise exception 'the expulsion did not lift'; end if;
        update public.suspension_buyouts set redeemed_at = now(), expulsion = true where id = b.id;
        perform public.create_notification(v_pid, 'flag', 'Your expulsion is bought out',
          'You are a member of the league again (Rule 7.2). Nothing you lost when you were expelled comes back by itself: the league office restores a roster spot or a sign-up at its discretion.',
          'rulebook', null);
        insert into public.admin_audit (action, target_type, target_id, detail)
        values ('expulsion_bought_out', 'profile', v_pid::text, jsonb_build_object('role', h.rid, 'buyout', b.id));
        v_who := public._mention(v_pid);
        if v_who like '<@%' then v_who := v_who || ' (**' || v_gt || '**)'; end if;
        if exists (select 1 from public.discord_post_log l where l.kind = 'league_moves'
                    and l.ref = 'expelled:' || v_pid || ':' || extract(epoch from coalesce(v_bat, now()))) then
          perform public._league_moves_post('expulsion_bought_out:' || v_pid || ':' || extract(epoch from coalesce(v_bat, now())),
            '💳 The expulsion of ' || v_who || ' is bought out (Rule 7.2).');
        end if;
        v_out := jsonb_set(v_out, '{redeemed}', (v_out->'redeemed') || jsonb_build_object('member', v_gt, 'profile', v_pid, 'kind', 'expulsion'));
        continue;
      end if;
      select x.* into s from public.suspensions x
       where x.profile_id = v_pid and x.status = 'active' and x.mode <> 'warning'
       order by x.created_at limit 1;
      continue when s.id is null;   -- nothing to end yet: the purchase waits for the next suspension
      v_span := public._suspension_season_span(s);
      if not (v_cover = 'any' or (v_span is not null and v_span <= v_cover::int)) then
        v_out := jsonb_set(v_out, '{waiting}', (v_out->'waiting') || jsonb_build_object('member', v_gt,
          'needs', case when v_span is null then 'the 3+ Season Suspension/Ban Buy Out' else 'a buy-out of ' || v_span || ' seasons' end));
        continue;
      end if;
      v_quiet := v_quietl ? s.id::text;
      perform set_config('app.buyout', 'on', true);
      update public.suspensions set status = 'lifted', lifted_at = now(),
             reason = reason || E'\nBought out on ' || to_char(now() at time zone 'America/New_York', 'FMMonth FMDD, YYYY') || ' (Rule 7.2).'
       where id = s.id and status = 'active';
      perform set_config('app.buyout', '', true);
      update public.suspension_buyouts set redeemed_at = now(), suspension_id = s.id, quiet = v_quiet where id = b.id;
      v_mb := public.is_management_banned(v_pid);
      perform public.create_notification(v_pid, 'flag', 'Your suspension is bought out',
        'Your suspension ' || public._league_moves_len(s) || ' has ended with your buy-out (Rule 7.2). You may be scheduled again and sign up for a season. Nothing you lost when it began comes back by itself: the league office restores a roster spot or a sign-up at its discretion.'
        || case when v_mb then ' Your ban from club management stands.' else '' end, 'rulebook', null);
      insert into public.admin_audit (action, target_type, target_id, detail)
      values ('suspension_bought_out', 'suspension', s.id::text, jsonb_build_object('profile', v_pid, 'role', h.rid, 'covers', v_cover, 'buyout', b.id, 'quiet', v_quiet));
      if exists (select 1 from public.discord_post_log l where l.kind = 'league_moves' and l.ref = 'suspension:' || s.id) then
        if v_quiet then
          perform public.log_admin_action('league_moves_post_skipped', 'discord_post', 'buyout:' || s.id,
            jsonb_build_object('why', 'kept quiet by the commissioner (app_config buyout_quiet)'));
        else
          perform public._league_moves_post('buyout:' || s.id, '💳 ' || public._mention(v_pid) || '''s suspension is bought out (Rule 7.2).'
            || case when v_mb then ' The ban from club management stands.' else '' end);
        end if;
      end if;
      v_out := jsonb_set(v_out, '{redeemed}', (v_out->'redeemed') || jsonb_build_object('member', v_gt, 'profile', v_pid, 'kind', 'suspension', 'quiet', v_quiet));
    exception when others then
      v_out := jsonb_set(v_out, '{errors}', (v_out->'errors') || to_jsonb(v_gt || ': ' || sqlerrm));
    end;
  end loop;
  return v_out;
end $$;

-- ================================================= part 3b: the lift and expulsion triggers defer to a buy-out (app.buyout)
do $patch$
declare v_def text; v_new text; v_old text; v_rep text;
begin
  -- an overturn post never fires for a buy-out (a resolved appeal plus a lift would otherwise read as overturned)
  v_def := pg_get_functiondef('public._announce_suspension_overturn(uuid)'::regprocedure);
  v_old := E'  if s.id is null or s.status <> ''lifted'' then return false; end if;\n';
  v_rep := v_old || E'  /* v5.20: a buy-out lifts the suspension and posts its own line (sync_suspension_buyouts); it is not a ruling on appeal */\n'
                 || E'  if coalesce(current_setting(''app.buyout'', true), '''') = ''on'' then return false; end if;\n';
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then raise exception 'PATCH: overturn anchor not found exactly once'; end if;
  execute replace(v_def, v_old, v_rep);

  -- an expulsion lifted by a buy-out is not announced as a plain lift
  v_def := pg_get_functiondef('public.announce_expulsion_move()'::regprocedure);
  v_old := E'  v_why := case when coalesce(current_setting(''app.quiet_expulsion'', true), '''') = ''on'' then ''app.quiet_expulsion is on''\n';
  v_rep := E'  /* v5.20: a buy-out lifts the expulsion and posts its own line (sync_suspension_buyouts) */\n'
        || E'  if coalesce(current_setting(''app.buyout'', true), '''') = ''on'' then return null; end if;\n' || v_old;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then raise exception 'PATCH: expulsion anchor not found exactly once'; end if;
  execute replace(v_def, v_old, v_rep);

  -- the staff line says bought out, not "lifted by the league office"
  v_def := pg_get_functiondef('public.notify_suspension_lifted()'::regprocedure);
  v_old := E'case when new.mode = ''warning'' then ''**Warning withdrawn**: '' else ''**Suspension lifted**: '' end || coalesce(v_name, ''A member'')\n'
        || E'    || '', by '' || coalesce(v_by, ''the league office'') || ''.'', false);';
  v_rep := E'case when new.mode = ''warning'' then ''**Warning withdrawn**: ''\n'
        || E'         when coalesce(current_setting(''app.buyout'', true), '''') = ''on'' then ''**Suspension bought out**: ''   /* v5.20 */\n'
        || E'         else ''**Suspension lifted**: '' end || coalesce(v_name, ''A member'')\n'
        || E'    || case when coalesce(current_setting(''app.buyout'', true), '''') = ''on'' then '' (Rule 7.2).''\n'
        || E'            else '', by '' || coalesce(v_by, ''the league office'') || ''.'' end, false);';
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then raise exception 'PATCH: staff-line anchor not found exactly once'; end if;
  execute replace(v_def, v_old, v_rep);
end $patch$;

-- ============================================================================================================ grants
revoke all on function public.is_management_banned(uuid) from public, anon, authenticated;
revoke all on function public.guard_management_ban() from public, anon, authenticated;
revoke all on function public._ban_from_management(uuid, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.ban_from_management(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.lift_management_ban(uuid, text) from public, anon, authenticated;
revoke all on function public.management_ban_record(uuid) from public, anon, authenticated;
revoke all on function public.edit_suspension(uuid, integer, timestamptz, integer, text) from public, anon, authenticated;
revoke all on function public._suspension_season_span(public.suspensions) from public, anon, authenticated;
revoke all on function public.sync_suspension_buyouts(jsonb) from public, anon, authenticated;
grant execute on function public.ban_from_management(uuid, text, uuid) to authenticated;
grant execute on function public.lift_management_ban(uuid, text) to authenticated;
grant execute on function public.management_ban_record(uuid) to authenticated;
grant execute on function public.edit_suspension(uuid, integer, timestamptz, integer, text) to authenticated;
grant execute on function public.sync_suspension_buyouts(jsonb) to service_role;

-- ================================================================================================= part 4: the data
/* The three buy-out roles are stored by id in app_config.discord_buyout_roles, as
   {"<1 Season Suspension Buy Out id>": 1, "<2 Season Suspension Buy Out id>": 2, "<3+ Season Suspension/Ban Buy Out id>": "any"}.
   The ids were read from the guild diagnostic (diag=guild, which reports role ids since v5.19) and written into this insert
   when it was applied; they are not spelled in this public record (tools/s2-privacy.test.cjs: no Discord snowflake in the
   repo). To re-run it, put them back from the diagnostic. */
insert into public.app_config (key, value) values
  ('discord_buyout_roles', :'buyout_roles_json'),
  ('buyout_quiet', '["b0ebc961-53e4-4ba6-a9cb-2e695c4eca7c"]');

/* the appeal decided 2026-12-09 (action_requests cb4c2a91): the management ban, entered quietly so the one
   announcement the commissioner approved says both halves, under the ban's own reference */
do $ban$
declare v_id uuid;
begin
  if not exists (select 1 from public.action_requests a where a.id = 'cb4c2a91-fd80-4f8d-b346-78fac5b6542b'
                  and a.status = 'resolved' and a.response like '%full management ban%') then
    raise exception 'DATA: the appeal decision is not on record as expected';
  end if;
  perform set_config('app.mgmt_quiet', 'on', true);
  v_id := public._ban_from_management('77331d2c-f61c-4d15-99b1-c63c82a86513',
    'Club abandonment (Rule 1.5). On the member''s appeal (Rule 7.6), the commissioner reduced the suspension to Season 2 and banned the member from club management on December 9, 2026',
    'cb4c2a91-fd80-4f8d-b346-78fac5b6542b', 'fa5f47dc-5380-4965-9258-82ed954b6fa7');
  perform set_config('app.mgmt_quiet', '', true);
  if not public._league_moves_post('mgmt_ban:' || v_id,
    '⚖️ ' || public._mention('77331d2c-f61c-4d15-99b1-c63c82a86513') || '''s appeal is decided: their suspension for club abandonment is reduced to all of Season 2, and they are banned from club management, so they may not hold or apply for an Owner, General Manager or Assistant General Manager seat (Rules 7.2 and 7.6).') then
    raise exception 'DATA: the announcement was not queued';
  end if;
end $ban$;

-- ======================================================================================================= self-checks
do $chk$
declare v_n int;
begin
  if not public.is_management_banned('77331d2c-f61c-4d15-99b1-c63c82a86513') then raise exception 'CHK: the ban is not in force'; end if;
  if (select count(*) from public.discord_post_log where kind = 'league_moves' and ref like 'mgmt_ban:%') <> 1 then raise exception 'CHK: expected one announcement claim'; end if;
  select count(*) into v_n from pg_trigger where tgname = 'a_guard_management_ban' and not tgisinternal;
  if v_n <> 3 then raise exception 'CHK: % management-ban guards, expected 3', v_n; end if;
  if position('app.buyout' in pg_get_functiondef('public._announce_suspension_overturn(uuid)'::regprocedure)) = 0
     or position('app.buyout' in pg_get_functiondef('public.announce_expulsion_move()'::regprocedure)) = 0
     or position('app.buyout' in pg_get_functiondef('public.notify_suspension_lifted()'::regprocedure)) = 0 then
    raise exception 'CHK: a trigger does not defer to a buy-out';
  end if;
  if has_function_privilege('anon', 'public.sync_suspension_buyouts(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.sync_suspension_buyouts(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public._ban_from_management(uuid,text,uuid,uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.edit_suspension(uuid,integer,timestamptz,integer,text)', 'execute')
     or not has_function_privilege('service_role', 'public.sync_suspension_buyouts(jsonb)', 'execute') then
    raise exception 'CHK: a grant is not what was meant';
  end if;
  if (select count(*) from jsonb_each_text((select value::jsonb from public.app_config where key = 'discord_buyout_roles')) e
       where e.value in ('1', '2', 'any')) <> 3 then
    raise exception 'CHK: discord_buyout_roles does not name the three buy-out roles';
  end if;
  if has_table_privilege('authenticated', 'public.management_bans', 'select') or has_table_privilege('anon', 'public.suspension_buyouts', 'select') then
    raise exception 'CHK: a new table is readable through the API';
  end if;
end $chk$;

-- Rehearsal, 2026-12-09: one transaction on the live database, rolled back by a closing raise (the migration above plus a
-- probe). Stand-ins were real members inside the rolled-back transaction; nothing was kept and nothing was sent.
--   T1 the appeal's ban is in force, the member has one notice, and one #league-moves claim was made.
--   T2 _set_team_seat refuses to seat the banned member ("banned from club management").
--   T3 a seated stand-in banned quietly loses the seat; a stand-in's pending nomination is withdrawn by the ban, and
--      moving it back to pending is refused by the guard.
--   T4 edit_suspension as the commissioner lengthens the suspension to Season 3 (grounds line and member notice), a
--      one-season buy-out then waits ("a buy-out of 2 seasons"), and the length goes back to Season 2.
--   T5 sync_suspension_buyouts with the 1 Season role: the suspension is lifted with a "Bought out on" line, is_suspended
--      and _filing_bar clear (the member may sign up), the member is told and that the management ban stands, and nothing
--      is claimed for #league-moves (the id is in buyout_quiet); staff get one "Suspension bought out" line.
--   T8 a stand-in expelled quietly and wearing the 3+ role is unbanned by the same pass.
--   T6 a second pass redeems nothing.
-- Result: REHEARSAL OK: T1 ok; T2 ok; T3 ok; T4 ok (a buy-out of 2 seasons); T5 ok; T8 ok; T6 ok
-- (The first two runs failed in the probe, not the code: the notice was searched by the top transaction id, but the sweep
--  writes it inside its per-member subtransaction; the probe now finds it by transaction time.)
