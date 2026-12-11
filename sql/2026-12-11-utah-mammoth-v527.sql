-- v5.27 (2026-12-11): the Utah Mammoth take the Ottawa Senators' place in Season 2, keeping Ottawa's place in the draft.
--
-- Commissioner, 2026-12-11: "Change The Ottawa Senators to the Utah Mammoth." Then: "Keep their position in the draft." and
-- "You can use the Mammoth's logo and Club ID from last year as well."
--
-- Why the Mammoth's own row, not a renamed Ottawa row: the Mammoth played Season 1, and their teams row was never deleted
-- (v5.11c kept Season 1 history intact). Their code, crest and colors are on it, and their Season 1 EA club was saved in
-- team_private "for its return". teams.code is unique, so Ottawa's row cannot take UTA, and a second Mammoth row would split
-- one club's history in two. So, as with the Kraken's return (v5.18), the Mammoth's row joins Season 2 and everything Ottawa
-- held for Season 2 moves onto it, in one transaction:
--   - Season 2 membership (team_seasons, no division: Season 2 has none);
--   - the Discord club role and room: their ids move to the Mammoth's row, so the members keep the role and the room keeps
--     its history; discord-sync renames both to Mammoth and recolors and re-crests the role on its next sweep (it works on
--     the season's clubs alone, and a club leaving the season keeps nothing to rebuild);
--   - the front office (Owner and General Manager; an Assistant GM too, if one is seated by then), seated straight onto the
--     Mammoth's row. trg_team_manager_sync runs ensure_manager_rostered, which carries each one's roster spot and management
--     contract over (at the Season 2 seat salary, $0). The club's access settings (team_mgmt_policy) are put back afterwards,
--     because the Owner-change trigger resets them on both rows;
--   - the roster history: the tenure trigger records the spot's move as "moved to another club", but a rename is not a move,
--     so each pair of stints is folded back into the first, now on the Mammoth: one stint from the day each was assigned;
--   - the draft: Ottawa's ten Season 2 picks (overall 6, 11, 22, 27, 38, 43, 54, 59, 70 and 75), original and current club,
--     and its slot in the draft order (draft_state.order_meta, the club ids and the codes alike), the sixth of eight;
--   - the ownership snapshot row (season_owner_baseline) and the GM applications (management_applications, moved with
--     app.app_decide on: guard_mgmt_app otherwise puts team_id back without a word);
--   - the Mammoth's Season 1 EA club comes back onto the row from team_private, which is then deleted, so the id lives in one
--     place (v5.18's way).
-- Done quietly: app.mgmt_quiet is on and the seats are written directly, not through _set_team_seat, so there is no
-- management-moves or transactions post, no "You are now the ..." notice and no club notice. Nothing in the request asked
-- for an announcement.
-- Last, Ottawa leaves Season 2, and its teams row, by then referenced by nothing (every table with a foreign key to teams is
-- counted, so the delete cascades to nothing), is deleted, as Carolina's (v5.11e) and Columbus's (v5.17) were. Ottawa never
-- played a game. An admin_audit row ('club_replaced') keeps the deleted row as it stood. For the record: code OTT, name
-- Senators, city Ottawa, colors #da1a32 and #b79257, founded in Season 2, crest file ott-1796525970410.webp (left in storage).
--
-- It refuses unless the database is as this was written against: Season 2 upcoming with eight clubs, Ottawa among them and
-- the Mammoth not; the draft in setup with no pick made, Ottawa sixth in the order with those ten picks; the Mammoth's row
-- with no seat, no Discord role or room, no EA club on the row and the saved one held by no club; Ottawa's roster exactly
-- its seated front office on the active roster, with one open Season 2 stint each; and nothing else of Ottawa's anywhere.

do $uta$
declare
  s2 uuid := public.current_season_id();
  ott uuid; uta uuid;
  v_owner uuid; v_gm uuid; v_agm uuid; v_mgrs uuid[];
  v_role text; v_room text;
  v_ea text; v_ea_name text;
  v_pol public.team_mgmt_policy;
  v_spots jsonb; v_tenures jsonb; v_meta jsonb; v_slot int;
  v_orig uuid[]; v_cur uuid[]; v_apps int; v_apps_uta int;
  v_picks constant int[] := array[6, 11, 22, 27, 38, 43, 54, 59, 70, 75];
  v_handled constant text[] := array['roster_spots', 'contracts', 'draft_picks', 'management_applications',
                                     'season_owner_baseline', 'team_mgmt_policy', 'team_seasons'];
  n int; q0 bigint; r record;
  tx text := (pg_current_xact_id()::text::bigint % 4294967296)::text;
begin
  /* ---- the state this was written against ---- */
  select id, owner_profile_id, gm_profile_id, agm_profile_id,
         nullif(btrim(discord_role_id), ''), nullif(btrim(discord_channel_id), '')
    into ott, v_owner, v_gm, v_agm, v_role, v_room
    from public.teams where code = 'OTT' and name = 'Senators' and city = 'Ottawa';
  select id into uta from public.teams where code = 'UTA' and name = 'Mammoth' and city = 'Utah';
  if ott is null or uta is null then raise exception 'v5.27: the Senators or the Mammoth row is not there'; end if;
  if (select number from public.seasons where id = s2) is distinct from 2
     or (select status from public.seasons where id = s2) is distinct from 'upcoming' then
    raise exception 'v5.27: the season in play is not the upcoming Season 2';
  end if;
  if (select count(*) from public.season_club_ids(s2)) <> 8
     or not exists (select 1 from public.season_club_ids(s2) c where c = ott)
     or exists (select 1 from public.season_club_ids(s2) c where c = uta) then
    raise exception 'v5.27: Season 2 is not the eight clubs with Ottawa and without the Mammoth';
  end if;
  if v_owner is null or v_role is null or v_room is null then
    raise exception 'v5.27: Ottawa has no Owner, or no Discord role or room';
  end if;
  v_mgrs := array_remove(array[v_owner, v_gm, v_agm], null);

  if (select status from public.draft_state where season_number = 2) is distinct from 'setup'
     or exists (select 1 from public.draft_picks where season_number = 2 and used) then
    raise exception 'v5.27: the Season 2 draft has begun';
  end if;
  select order_meta into v_meta from public.draft_state where season_number = 2;
  select (e.i - 1)::int into v_slot from jsonb_array_elements_text(v_meta -> 'order') with ordinality e(v, i) where e.v = ott::text;
  if v_slot is distinct from 5 or jsonb_array_length(v_meta -> 'order') <> 8 or jsonb_array_length(v_meta -> 'codes') <> 8
     or (v_meta -> 'codes' ->> v_slot) is distinct from 'OTT'
     or (v_meta -> 'order') @> to_jsonb(array[uta::text]) or (v_meta -> 'codes') @> '["UTA"]'::jsonb then
    raise exception 'v5.27: the Season 2 draft order is not as expected (Ottawa sixth of eight, ids and codes agreeing)';
  end if;
  if (select array_agg(overall_pick order by overall_pick) from public.draft_picks
       where season_number = 2 and original_team_id = ott and current_team_id = ott) is distinct from v_picks
     or exists (select 1 from public.draft_picks where ott in (original_team_id, current_team_id)
                   and (season_number <> 2 or original_team_id <> current_team_id)) then
    raise exception 'v5.27: Ottawa''s picks are not its own ten Season 2 picks';
  end if;

  if exists (select 1 from public.teams where id = uta and (owner_profile_id is not null or gm_profile_id is not null
             or agm_profile_id is not null or nullif(btrim(discord_role_id), '') is not null
             or nullif(btrim(discord_channel_id), '') is not null or nullif(btrim(ea_club_id), '') is not null
             or logo_url is null)) then
    raise exception 'v5.27: the Mammoth row is not as expected (seats, Discord role or room, EA club or crest)';
  end if;
  select ea_club_id, ea_club_name into v_ea, v_ea_name from public.team_private where team_id = uta;
  if nullif(btrim(v_ea), '') is null then raise exception 'v5.27: no saved EA club for the Mammoth'; end if;
  if exists (select 1 from public.teams where ea_club_id = v_ea) then
    raise exception 'v5.27: another club holds the Mammoth''s EA club';
  end if;
  if exists (select 1 from public.roster_spots where team_id = uta and season_id = s2)
     or exists (select 1 from public.draft_picks where season_number = 2 and uta in (original_team_id, current_team_id))
     or exists (select 1 from public.season_owner_baseline where season_id = s2 and team_id = uta)
     or exists (select 1 from public.team_mgmt_policy where team_id = uta)
     or exists (select 1 from public.roster_tenures where team_id = uta and season_id = s2) then
    raise exception 'v5.27: the Mammoth already hold Season 2 rows';
  end if;

  if (select count(*) from public.roster_spots where team_id = ott) <> cardinality(v_mgrs)
     or exists (select 1 from public.roster_spots where team_id = ott
                 and (season_id <> s2 or not (profile_id = any(v_mgrs)) or squad is distinct from 'pro'
                      or coalesce(squad_moves, 0) <> 0 or coalesce(on_block, false) or status is distinct from 'active')) then
    raise exception 'v5.27: Ottawa''s roster is not exactly its front office on the active roster';
  end if;
  if exists (select 1 from public.contracts where team_id = ott
              and not (profile_id = any(v_mgrs) and status = 'active' and coalesce(is_manager, false)))
     or (select count(*) from public.contracts where team_id = ott) <> cardinality(v_mgrs) then
    raise exception 'v5.27: Ottawa''s contracts are not one management contract per front-office member';
  end if;
  if (select count(*) from public.roster_tenures where team_id = ott) <> cardinality(v_mgrs)
     or exists (select 1 from public.roster_tenures where team_id = ott
                 and (left_at is not null or season_id <> s2 or not (profile_id = any(v_mgrs))))
     or exists (select 1 from public.squad_move_history where team_id = ott) then
    raise exception 'v5.27: Ottawa''s roster history is not one open Season 2 stint per front-office member';
  end if;
  for r in
    select c.relname::text as tbl, format('%I.%I', ns.nspname, c.relname) as qtbl, a.attname::text as col
      from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace ns on ns.oid = c.relnamespace
      join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any(k.conkey)
     where k.contype = 'f' and k.confrelid = 'public.teams'::regclass
  loop
    continue when r.tbl = any(v_handled);
    execute format('select count(*) from %s where %I = $1', r.qtbl, r.col) into n using ott;
    if n > 0 then raise exception 'v5.27: Ottawa has % row(s) in %.%, which this does not move', n, r.tbl, r.col; end if;
  end loop;

  /* what must come through unchanged */
  select jsonb_object_agg(profile_id::text, jsonb_build_object('id', id, 'jersey', jersey_number, 'pos', position,
           'salary', salary, 'squad', squad, 'origin', origin, 'status', status))
    into v_spots from public.roster_spots where team_id = ott;
  select jsonb_object_agg(profile_id::text, jsonb_build_object('spot', spot_id, 'pos', position, 'squad', squad,
           'joined_at', joined_at, 'joined_how', joined_how))
    into v_tenures from public.roster_tenures where team_id = ott;
  select array_agg(id order by id) filter (where original_team_id = ott), array_agg(id order by id) filter (where current_team_id = ott)
    into v_orig, v_cur from public.draft_picks where ott in (original_team_id, current_team_id);
  select * into v_pol from public.team_mgmt_policy where team_id = ott;
  select count(*) into v_apps from public.management_applications where team_id = ott;
  select count(*) into v_apps_uta from public.management_applications where team_id = uta;
  select coalesce(max(id), 0) into q0 from net.http_request_queue;

  perform set_config('app.mgmt_quiet', 'on', true);

  /* ---- 1. the Mammoth join Season 2 (a seat is filled only on a club of an open season: guard_club_in_season) ---- */
  insert into public.team_seasons (season_id, team_id, division) values (s2, uta, null);

  /* ---- 2. the Discord role and room (a role id is unique, so off Ottawa first) ---- */
  update public.teams set discord_role_id = null, discord_channel_id = null where id = ott;
  update public.teams set discord_role_id = v_role, discord_channel_id = v_room where id = uta;

  /* ---- 3. the front office, with their spots and contracts (ensure_manager_rostered) ---- */
  update public.teams set owner_profile_id = null, gm_profile_id = null, agm_profile_id = null where id = ott;
  update public.teams set owner_profile_id = v_owner, gm_profile_id = v_gm, agm_profile_id = v_agm where id = uta;
  if v_pol.team_id is not null then
    insert into public.team_mgmt_policy (team_id, policy, updated_by, updated_at)
    values (uta, v_pol.policy, v_pol.updated_by, v_pol.updated_at);
  end if;

  /* ---- 4. one stint each, on the Mammoth, from the day each was assigned ---- */
  delete from public.roster_tenures
   where season_id = s2 and team_id = uta and left_at is null and joined_how = 'moved from another club' and profile_id = any(v_mgrs);
  get diagnostics n = row_count;
  if n <> cardinality(v_mgrs) then raise exception 'v5.27: expected % new stint(s) on the Mammoth, found %', cardinality(v_mgrs), n; end if;
  update public.roster_tenures set team_id = uta, left_at = null, left_how = null
   where season_id = s2 and team_id = ott and left_how = 'moved to another club' and profile_id = any(v_mgrs);
  get diagnostics n = row_count;
  if n <> cardinality(v_mgrs) then raise exception 'v5.27: expected % closed Ottawa stint(s), found %', cardinality(v_mgrs), n; end if;

  /* ---- 5. the draft: the picks and the slot ---- */
  update public.draft_picks
     set original_team_id = case when original_team_id = ott then uta else original_team_id end,
         current_team_id  = case when current_team_id  = ott then uta else current_team_id  end
   where season_number = 2 and ott in (original_team_id, current_team_id);
  update public.draft_state
     set order_meta = jsonb_set(jsonb_set(order_meta, array['order', v_slot::text], to_jsonb(uta::text)),
                                array['codes', v_slot::text], '"UTA"'::jsonb),
         updated_at = now()
   where season_number = 2;

  /* ---- 6. the ownership snapshot row and the GM applications ---- */
  update public.season_owner_baseline set team_id = uta where season_id = s2 and team_id = ott;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'v5.27: expected one Season 2 ownership snapshot row for Ottawa, found %', n; end if;
  perform set_config('app.app_decide', 'on', true);
  update public.management_applications set team_id = uta where team_id = ott;
  perform set_config('app.app_decide', '', true);

  /* ---- 7. the Season 1 EA club comes back ---- */
  update public.teams t set ea_club_id = p.ea_club_id, ea_club_name = p.ea_club_name
    from public.team_private p where p.team_id = t.id and t.id = uta;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'v5.27: the EA club was not relinked'; end if;
  delete from public.team_private where team_id = uta;

  /* ---- 8. Ottawa leaves the season; its emptied row goes, cascading to nothing ---- */
  delete from public.team_seasons where season_id = s2 and team_id = ott;
  for r in
    select c.relname::text as tbl, format('%I.%I', ns.nspname, c.relname) as qtbl, a.attname::text as col
      from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace ns on ns.oid = c.relnamespace
      join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any(k.conkey)
     where k.contype = 'f' and k.confrelid = 'public.teams'::regclass
  loop
    execute format('select count(*) from %s where %I = $1', r.qtbl, r.col) into n using ott;
    if n > 0 then raise exception 'v5.27: Ottawa still has % row(s) in %.%', n, r.tbl, r.col; end if;
  end loop;
  if exists (select 1 from public.roster_tenures where team_id = ott) or exists (select 1 from public.squad_move_history where team_id = ott) then
    raise exception 'v5.27: Ottawa still has roster history';
  end if;
  perform public.log_admin_action('club_replaced', 'team', uta::text,
    jsonb_build_object('season', 2, 'replaced', 'OTT', 'by', 'UTA', 'draft_slot', v_slot + 1,
                       'ottawa_row', (select to_jsonb(t) from public.teams t where t.id = ott)));
  delete from public.teams where id = ott;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'v5.27: the Ottawa row was not deleted'; end if;

  /* ---- self-checks ---- */
  if (select count(*) from public.season_club_ids(s2)) <> 8 or not exists (select 1 from public.season_club_ids(s2) c where c = uta)
     or exists (select 1 from public.teams where code = 'OTT') then
    raise exception 'v5.27: Season 2 is not eight clubs with the Mammoth and without Ottawa';
  end if;
  if (select owner_profile_id is distinct from v_owner or gm_profile_id is distinct from v_gm or agm_profile_id is distinct from v_agm
             or discord_role_id is distinct from v_role or discord_channel_id is distinct from v_room
             or ea_club_id is distinct from v_ea or ea_club_name is distinct from v_ea_name
        from public.teams where id = uta)
     or exists (select 1 from public.team_private where team_id = uta) then
    raise exception 'v5.27: the Mammoth row is wrong (seats, Discord role or room, or EA club)';
  end if;
  if (select count(*) from public.roster_spots where team_id = uta and season_id = s2) <> cardinality(v_mgrs)
     or exists (select 1 from public.roster_spots rs where rs.team_id = uta and rs.season_id = s2
                 and (v_spots -> rs.profile_id::text) is distinct from jsonb_build_object('id', rs.id, 'jersey', rs.jersey_number,
                       'pos', rs.position, 'salary', rs.salary, 'squad', rs.squad, 'origin', rs.origin, 'status', rs.status)) then
    raise exception 'v5.27: a front-office roster spot changed on the way (number, position, salary, squad or status)';
  end if;
  if (select count(*) from public.contracts where team_id = uta and status = 'active' and coalesce(is_manager, false)
        and profile_id = any(v_mgrs)) <> cardinality(v_mgrs) then
    raise exception 'v5.27: the management contracts are not on the Mammoth';
  end if;
  if exists (select 1 from unnest(v_mgrs) m(pid)
              where (select count(*) from public.roster_tenures t where t.season_id = s2 and t.profile_id = m.pid) <> 1
                 or not exists (select 1 from public.roster_tenures t where t.season_id = s2 and t.profile_id = m.pid
                                  and t.team_id = uta and t.left_at is null and t.left_how is null
                                  and jsonb_build_object('spot', t.spot_id, 'pos', t.position, 'squad', t.squad,
                                        'joined_at', t.joined_at, 'joined_how', t.joined_how) = (v_tenures -> m.pid::text))) then
    raise exception 'v5.27: a front-office member does not have one Season 2 stint, on the Mammoth, from the day they were assigned';
  end if;
  if (select array_agg(id order by id) from public.draft_picks where original_team_id = uta and season_number = 2) is distinct from v_orig
     or (select array_agg(id order by id) from public.draft_picks where current_team_id = uta and season_number = 2) is distinct from v_cur
     or (select array_agg(overall_pick order by overall_pick) from public.draft_picks where current_team_id = uta and season_number = 2)
          is distinct from v_picks then
    raise exception 'v5.27: the Mammoth do not hold Ottawa''s ten Season 2 picks';
  end if;
  select order_meta into v_meta from public.draft_state where season_number = 2;
  if (v_meta -> 'order' ->> v_slot) is distinct from uta::text or (v_meta -> 'codes' ->> v_slot) is distinct from 'UTA'
     or strpos(v_meta::text, ott::text) > 0 or (v_meta -> 'codes') @> '["OTT"]'::jsonb
     or exists (select 1 from jsonb_array_elements_text(v_meta -> 'order') with ordinality o(id, i)
                  join jsonb_array_elements_text(v_meta -> 'codes') with ordinality c(code, j) on c.j = o.i
                  left join public.teams t on t.id = o.id::uuid
                 where t.code is distinct from c.code) then
    raise exception 'v5.27: the draft order does not put the Mammoth sixth, or its codes and ids disagree';
  end if;
  if not exists (select 1 from public.season_owner_baseline where season_id = s2 and team_id = uta)
     or (v_pol.team_id is not null and (select policy from public.team_mgmt_policy where team_id = uta) is distinct from v_pol.policy)
     or (select count(*) from public.management_applications where team_id = uta) <> v_apps_uta + v_apps then
    raise exception 'v5.27: the ownership snapshot row, the access settings or the GM applications did not move';
  end if;
  /* quiet: nothing told, nothing posted */
  if exists (select 1 from public.notifications where xmin::text = tx or created_at = now())
     or exists (select 1 from public.transactions where xmin::text = tx or created_at = now())
     or exists (select 1 from public.club_notices where xmin::text = tx or created_at = now())
     or exists (select 1 from public.discord_dms where xmin::text = tx or created_at = now())
     or exists (select 1 from public.mgmt_move_pending where xmin::text = tx or created_at = now()) then
    raise exception 'v5.27: a notice, feed line, club notice, DM or held management post was written';
  end if;
  if (select count(*) from net.http_request_queue where id > q0) <> 0 then
    raise exception 'v5.27: something was queued for Discord';
  end if;
end $uta$;

-- Rehearsal (2026-12-11, 17:03 UTC): the block above in one transaction on the live database, then `set constraints all
-- immediate` (so the deferred roster checks, check_roster_minimums and check_roster_structure, ran inside it) and a probe,
-- rolled back by a closing raise. The first run stopped at the first self-check on a name clash in this file (the loop
-- record r shadowed the roster_spots alias r), after every guard and all eight steps had passed, Ottawa's delete included;
-- the alias is now rs, and a read afterwards found nothing stuck (Ottawa's row, the draft order and the saved EA club
-- unchanged, no club_replaced audit row). The second run passed every guard, step and self-check: no notification,
-- transactions line, club notice, DM or held management post written by the transaction, nothing added to
-- net.http_request_queue, role_sync_queue 6 (the role re-syncs any seat or roster change queues; the role id is the same,
-- so they change no one's roles), admin_audit 1 (club_replaced).
-- Result: REHEARSAL OK: clubs BOS,CHI,COL,FLA,NYI,SEA,STL,UTA; draft order NYI,CHI,COL,SEA,BOS,UTA,FLA,STL; Mammoth picks
-- 6,11,22,27,38,43,54,59,70,75; spots 2, stints 2, GM applications 5; role t, room t, EA club t, crest t; role_sync_queue 6,
-- admin_audit 1; nothing queued for Discord; 0.10 s
-- Applied as migration v527_utah_mammoth (2026-12-11, 17:13 UTC); tools/sql/grant-audit.sql returned zero rows. Read back:
-- Season 2 clubs BOS,CHI,COL,FLA,NYI,SEA,STL,UTA and no OTT row; draft order NYI,CHI,COL,SEA,BOS,UTA,FLA,STL; the Mammoth
-- hold picks 6, 11, 22, 27, 38, 43, 54, 59, 70 and 75, both seats, the Discord role and room, the EA club and the crest;
-- team_private holds no Mammoth row; one club_replaced audit row; no notification or transactions line written.
