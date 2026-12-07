-- v5.17 (2026-12-07): the Columbus Blue Jackets are withdrawn from Season 2; their Owner and General Manager take the same
-- seats on the Chicago Blackhawks. Done quietly.
--
-- Commissioner, 2026-12-07: "Remove the Blue Jackets team on the site, discord roles, channel, and stickers. Transfer
-- ownership of the Blackhawks over to [the Blue Jackets' Owner] ... Do not make any announcements about the switch." Asked, they chose:
-- the Blue Jackets' General Manager becomes "GM of the Blackhawks"; "Fully silent" (no private notices either); and Rule
-- S2.9 lists the six clubs now, "but keep it quiet" (no #software-updates post).
--
-- Order (one transaction): app.mgmt_quiet on (no club-room or management-feed post); the Blue Jackets' Owner and GM are
-- seated as Chicago's Owner and GM through _set_team_seat, which moves their roster spots to Chicago; the Discord role and
-- room are queued in app_config.discord_reap and the role leaves discord_role_icons_applied; the club's team_private row
-- (NO ACTION) and the teams row are deleted (no games, no draft picks; the rest cascades). Last, the two seat notices and
-- the two "named ... Owner/General Manager" transactions rows this transaction wrote are deleted, so nothing is announced:
-- rehearsed 2026-12-07 (rolled back), every row the transaction wrote was teams 1, transactions 2, notifications 2,
-- roster_tenures 4, role_sync_queue 6, contracts 2, roster_spots 2, and nothing was queued in net.http_request_queue.
-- The Blue Jackets had no EA club id (nothing to keep privately). Their club sticker did not exist.
begin;
do $run$
declare cbj uuid; chi uuid; v_owner uuid; v_gm uuid; v_role text; v_room text; q0 bigint; n int;
  tx text := (pg_current_xact_id()::text::bigint % 4294967296)::text;
begin
  select id, owner_profile_id, gm_profile_id, discord_role_id, discord_channel_id into cbj, v_owner, v_gm, v_role, v_room
    from public.teams where code = 'CBJ';
  select id into chi from public.teams where code = 'CHI';
  if cbj is null or chi is null or v_owner is null or v_gm is null or v_role is null or v_room is null then
    raise exception 'v5.17: the Blue Jackets or the Blackhawks are not as expected';
  end if;
  if (select owner_profile_id is not null or gm_profile_id is not null from public.teams where id = chi) then
    raise exception 'v5.17: the Blackhawks seats are no longer empty';
  end if;
  select coalesce(max(id), 0) into q0 from net.http_request_queue;
  perform set_config('app.mgmt_quiet', 'on', true);
  perform public._set_team_seat(chi, 'owner', v_owner, 'office');
  perform public._set_team_seat(chi, 'gm', v_gm, 'office');

  update public.app_config set value = jsonb_build_object('roles', jsonb_build_array(v_role), 'channels', jsonb_build_array(v_room))::text
   where key = 'discord_reap';
  get diagnostics n = row_count;
  if n = 0 then
    insert into public.app_config(key, value) values ('discord_reap', jsonb_build_object('roles', jsonb_build_array(v_role), 'channels', jsonb_build_array(v_room))::text);
  end if;
  update public.app_config set value = ((value::jsonb) - v_role)::text where key = 'discord_role_icons_applied';

  delete from public.team_private where team_id = cbj;
  delete from public.teams where id = cbj;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'v5.17: the Blue Jackets row was not deleted'; end if;

  -- fully silent: the seat notices and feed lines this transaction wrote
  delete from public.notifications where xmin::text = tx and profile_id in (v_owner, v_gm);
  get diagnostics n = row_count;
  if n <> 2 then raise exception 'v5.17: expected 2 seat notices, found %', n; end if;
  delete from public.transactions where xmin::text = tx and type = 'management';
  get diagnostics n = row_count;
  if n <> 2 then raise exception 'v5.17: expected 2 feed lines, found %', n; end if;

  if (select count(*) from net.http_request_queue where id > q0) <> 0 then raise exception 'v5.17: something was queued for Discord'; end if;
  if (select owner_profile_id <> v_owner or gm_profile_id <> v_gm from public.teams where id = chi) then raise exception 'v5.17: Chicago seats wrong'; end if;
  if (select count(*) from public.roster_spots r where r.team_id = chi and r.profile_id in (v_owner, v_gm) and r.season_id = public.current_season_id()) <> 2 then
    raise exception 'v5.17: the two are not rostered on Chicago';
  end if;
  if exists (select 1 from public.teams where code = 'CBJ') then raise exception 'v5.17: CBJ still exists'; end if;
end $run$;
commit;
