-- Ships as v5.36 (built as v5.33; see the record's numbering note). The runs below are as they ran, so they say v5.33.
-- v5.33 rehearsal: run on production inside ONE transaction, after the whole migration file, ended by an UNCAUGHT raise,
-- so nothing was kept. Subjects are chosen by query (no member ids or names in this file): A, a member who is not banned,
-- has left the server, played Season 1 and sits in a Drop-In lobby record; B, a banned member with Season 1 lines and an
-- EA ID. A direct message from A is inserted first, so the message path is exercised. Calls ran as the role the site uses
-- (authenticated, request.jwt.claims); fingerprints are md5 of whole rows.
-- RESULT, run 1 (2026-12-11 afternoon, built as v5.31) and run 2 (2026-12-11, about 9 PM ET, as v5.33, after the v5.32
-- one-account check shipped and network_marks joined the deletion): each one transaction on the live database after the
-- whole migration, rolled back by the closing raise. After run 2 a follow-up read found no deleted_at column, none of the
-- five functions, no member_deletions table, no purge job, the old name constraint in place, no probe message, neither
-- probe network value and an empty network queue. Run 2's numbers (run 1's differed only in timings and network_marks):
--   T1 refusals: staff 42501, staff search 42501, self 42501, blank reason 22023, wrong name 22023, a Season 2 sign-up 55000
--      ("is signed up for Season 2"), a seat holder 55000 ("holds a front-office seat"), restore with nothing deleted P0002;
--      anon holds no EXECUTE on the door or the search.
--   T2 A deleted in 256 ms: 9 box score lines, 14 match files, 2 Drop-In lobby records, 36 notifications, 6 availability rows,
--      1 DM sent, 1 draft board, 1 queued Discord DM, the server records (member row, departure, welcome), 1 sign-up
--      removal and 1 coded network value; text changed in 2 transactions, 8 news posts, 50 club notices, 157
--      notifications; 0 names shared with another live member. B (banned) deleted in 287 ms, 9 lines. A second delete
--      of A: 55000.
--   T3 the search no longer lists A as a member and lists both deletions, A under the old name.
--   T4 the league read, as anon: A is "Former member" with deleted true; a live member deleted false.
--   T5 A's record: named Former member, every identifying column empty, rating and role unchanged; sign-in: no identity,
--      no email, empty metadata, blocked to 2999, no session.
--   T6 9 of 9 lines renamed, every stat on them unchanged; games, lineups and rosters byte-identical.
--   T7 no bold name, no whole-word name in news or club notices, no Discord ID in a lobby record (2 signups now Former
--      member), no name in a match file.
--   T8 no sign-up, notification, sent DM or coded network value left (A 0, B 0); no discord_links row for A; B's row kept
--      with the Discord ID; B's deletion record holds the Discord ID and EA ID; B's identity keeps only sub and provider_id.
--   T9 the Rule 1.1 bar, asked about B's old EA ID for another member: a ban, naming Former member.
--   T10 (undone by ZZ001) a rename and a ban of the deleted record: 42501 each; an in_guild flip: allowed.
--   T11 nothing sent: network queue +0, club notices +0; discord_dms -8 (the two members' queued DMs, erased); audit +2
--      (member_deleted twice).
--   T12 restore refused (55000) while another account held A's Discord login.
--   T13 B restored first under the old name, 438 texts put back, 0 changed since; A restored in 103 ms, private rows back
--      (36 notifications, the DM, the draft board, the server records), the loud rows kept in the record (1 queued DM,
--      6 availability rows, 1 sign-up removal), 274 texts put back, 0 changed since.
--   T14 no coded network value came back with either restore (0: they are recorded again at the next visit); after both
--      restores, byte-identical to before: both profiles, both sign-in rows and identities, every box score line,
--      transactions, news, club notices, notifications, match files and lobby records; the DM back; A's discord_links row
--      back; no open deletion.

set local statement_timeout = '120s';

do $reh$
declare
  com uuid := (select p.id from public.profiles p where p.role = 'commissioner' and not coalesce(p.banned, false) order by p.created_at limit 1);
  stf uuid := (select p.id from public.profiles p where p.role = 'staff' and not coalesce(p.banned, false) order by p.created_at limit 1);
  a uuid; b uuid; s2 uuid; seat uuid; other uuid;
  pa0 public.profiles; pa1 public.profiles; pb0 public.profiles; pb1 public.profiles;
  a_disc text; b_disc text; b_ea text; a_ident text;
  out text := ''; res jsonb; n int; n2 int; m text;
  q0 bigint; q1 bigint; dms0 bigint; dms1 bigint; notices0 bigint; notices1 bigint; t0 timestamptz;
  fp_games0 text; fp_lineups0 text; fp_spots0 text; fp_stats0 text; fp_tx0 text; fp_news0 text; fp_cn0 text; fp_nt0 text;
  fp_ea0 text; fp_lob0 text; fp_ua0 text; fp_ub0 text; fp_ia0 text; fp_ib0 text; fp_pa0 text; fp_pb0 text; fp_aud0 bigint;
  fp_x text; dm uuid := gen_random_uuid(); a_lines int; a_stats0 text;
begin
  -- subjects
  select p.id into a from public.profiles p
   where not coalesce(p.banned, false) and not coalesce(p.in_guild, false) and p.role not in ('commissioner', 'staff')
     and not coalesce(p.is_admin, false) and coalesce(cardinality(p.departments), 0) = 0
     and not exists (select 1 from public.teams t where p.id in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id))
     and not exists (select 1 from public.committees c where c.manager_profile_id = p.id)
     and not exists (select 1 from public.roster_spots rs join public.seasons s on s.id = rs.season_id where rs.profile_id = p.id and s.status <> 'complete')
     and not exists (select 1 from public.season_registrations sr join public.seasons s on s.id = sr.season_id where sr.profile_id = p.id and s.status <> 'complete')
     and not exists (select 1 from public.action_requests x where x.status in ('open', 'reviewing', 'acknowledged') and p.id in (x.profile_id, x.target_profile_id))
     and not exists (select 1 from public.suspensions x where x.profile_id = p.id and x.status = 'active')
     and not exists (select 1 from public.management_bans x where x.profile_id = p.id and x.lifted_at is null)
     and not exists (select 1 from public.suspension_buyouts x where x.profile_id = p.id and x.redeemed_at is null)
     and not exists (select 1 from public.owner_applications x where x.profile_id = p.id and x.status = 'pending')
     and not exists (select 1 from public.management_applications x where x.nominee_id = p.id and x.status = 'pending')
     and not exists (select 1 from public.staff_applications x where x.profile_id = p.id and x.status = 'pending')
     and not exists (select 1 from public.committee_applications x where x.profile_id = p.id and x.status = 'pending')
     and not exists (select 1 from public.market_lots x where x.profile_id = p.id and x.state in ('open', 'running'))
     and not exists (select 1 from public.contract_offers x where x.player_id = p.id and x.status in ('pending', 'countered'))
     and exists (select 1 from public.lfg_lobbies l where strpos(l.state::text, '"' || coalesce(p.discord_id, '~') || '"') > 0)
     and exists (select 1 from public.game_stats gs where gs.profile_id = p.id)
   order by (select count(*) from public.news x where strpos(coalesce(x.body, ''), p.gamertag) > 0) desc, p.id
   limit 1;
  select p.id into b from public.profiles p
   where coalesce(p.banned, false) and nullif(btrim(coalesce(p.ea_id, '')), '') is not null and p.role not in ('commissioner', 'staff')
     and not exists (select 1 from public.teams t where p.id in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id))
     and not exists (select 1 from public.roster_spots rs join public.seasons s on s.id = rs.season_id where rs.profile_id = p.id and s.status <> 'complete')
     and not exists (select 1 from public.season_registrations sr join public.seasons s on s.id = sr.season_id where sr.profile_id = p.id and s.status <> 'complete')
     and not exists (select 1 from public.action_requests x where x.status in ('open', 'reviewing', 'acknowledged') and p.id in (x.profile_id, x.target_profile_id))
     and not exists (select 1 from public.suspension_buyouts x where x.profile_id = p.id and x.redeemed_at is null)
     and not exists (select 1 from public.committees c where c.manager_profile_id = p.id)
     and not exists (select 1 from public.owner_applications x where x.profile_id = p.id and x.status = 'pending')
     and not exists (select 1 from public.management_applications x where x.nominee_id = p.id and x.status = 'pending')
     and not exists (select 1 from public.market_lots x where x.profile_id = p.id and x.state in ('open', 'running'))
     and exists (select 1 from public.game_stats gs where gs.profile_id = p.id)
   order by (select count(*) from public.game_stats gs where gs.profile_id = p.id) desc, p.id
   limit 1;
  select sr.profile_id into s2 from public.season_registrations sr join public.seasons s on s.id = sr.season_id join public.profiles p on p.id = sr.profile_id
   where s.status <> 'complete' and p.role not in ('commissioner', 'staff') and not coalesce(p.is_admin, false) and coalesce(cardinality(p.departments), 0) = 0
     and not exists (select 1 from public.teams t where p.id in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id))
     and not exists (select 1 from public.committees c where c.manager_profile_id = p.id)
     and not exists (select 1 from public.roster_spots rs join public.seasons x on x.id = rs.season_id where rs.profile_id = p.id and x.status <> 'complete')
   order by p.id limit 1;
  select t.owner_profile_id into seat from public.teams t join public.profiles p on p.id = t.owner_profile_id
   where p.role not in ('commissioner', 'staff') and not coalesce(p.is_admin, false) and coalesce(cardinality(p.departments), 0) = 0 order by t.code limit 1;
  select p.id into other from public.profiles p join auth.users u on u.id = p.id
   where p.id not in (a, b, com) and p.deleted_at is null and not coalesce(p.banned, false) order by p.id limit 1;
  if a is null or b is null or com is null or stf is null or s2 is null or seat is null or other is null then
    raise exception 'REHEARSAL SETUP: a subject is missing (a %, b %, com %, stf %, s2 %, seat %)', a is not null, b is not null, com is not null, stf is not null, s2 is not null, seat is not null;
  end if;

  -- a direct message from A, so the message path runs
  insert into public.direct_messages (id, sender_id, recipient_id, body, created_at) values (dm, a, other, 'Rehearsal message v5.33', now() - interval '40 days');
  -- a coded network value for each (v5.32 network_marks), so the deletion's erasure of them runs
  insert into public.network_marks (profile_id, mark) values (a, decode(md5('v5.33 rehearsal A'), 'hex')), (b, decode(md5('v5.33 rehearsal B'), 'hex'));

  select * into pa0 from public.profiles where id = a;
  select * into pb0 from public.profiles where id = b;
  a_disc := coalesce(nullif(pa0.discord_id, ''), (select u.raw_user_meta_data ->> 'provider_id' from auth.users u where u.id = a));
  b_disc := coalesce(nullif(pb0.discord_id, ''), (select u.raw_user_meta_data ->> 'provider_id' from auth.users u where u.id = b));
  b_ea := pb0.ea_id;
  select i.provider_id into a_ident from auth.identities i where i.user_id = a and i.provider = 'discord' limit 1;
  select count(*) into a_lines from public.game_stats where profile_id = a;
  select md5(string_agg((to_jsonb(gs) - 'skater_name' - 'ea_player_id')::text, '' order by gs.id)) into a_stats0 from public.game_stats gs where gs.profile_id = a;

  q0 := (select count(*) from net.http_request_queue);
  dms0 := (select count(*) from public.discord_dms);
  notices0 := (select count(*) from public.club_notices);
  fp_aud0 := (select count(*) from public.admin_audit);
  fp_games0 := (select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.games g);
  fp_lineups0 := (select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.game_lineups g);
  fp_spots0 := (select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.roster_spots g);
  fp_stats0 := (select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.game_stats g);
  fp_tx0 := (select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.transactions g);
  fp_news0 := (select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.news g);
  fp_cn0 := (select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.club_notices g);
  fp_nt0 := (select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.notifications g);
  fp_ea0 := (select md5(string_agg(to_jsonb(g)::text, '' order by g.ea_match_id)) from public.ea_ingest_log g);
  fp_lob0 := (select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.lfg_lobbies g);
  fp_ua0 := (select md5(to_jsonb(u)::text) from auth.users u where u.id = a);
  fp_ub0 := (select md5(to_jsonb(u)::text) from auth.users u where u.id = b);
  fp_ia0 := (select md5(string_agg(to_jsonb(i)::text, '' order by i.id)) from auth.identities i where i.user_id = a);
  fp_ib0 := (select md5(string_agg(to_jsonb(i)::text, '' order by i.id)) from auth.identities i where i.user_id = b);
  fp_pa0 := md5(to_jsonb(pa0)::text);
  fp_pb0 := md5(to_jsonb(pb0)::text);

  -- T1 refusals, as the site's role
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', stf, 'role', 'authenticated')::text, true);
  begin perform public.office_delete_member(a, 'Rehearsal reason', pa0.gamertag); out := out || ' T1 staff:ALLOWED!';
  exception when others then out := out || ' T1 staff:' || sqlstate; end;
  begin perform public.office_member_search('ab'); out := out || ' staff-search:ALLOWED!';
  exception when others then out := out || ' staff-search:' || sqlstate; end;
  perform set_config('request.jwt.claims', json_build_object('sub', com, 'role', 'authenticated')::text, true);
  begin perform public.office_delete_member(com, 'Rehearsal reason', (select gamertag from public.profiles where id = com)); out := out || ' self:ALLOWED!';
  exception when others then out := out || ' self:' || sqlstate; end;
  begin perform public.office_delete_member(a, '  ', pa0.gamertag); out := out || ' blank:ALLOWED!';
  exception when others then out := out || ' blank:' || sqlstate; end;
  begin perform public.office_delete_member(a, 'Rehearsal reason', pa0.gamertag || 'x'); out := out || ' confirm:ALLOWED!';
  exception when others then out := out || ' confirm:' || sqlstate; end;
  begin perform public.office_delete_member(s2, 'Rehearsal reason', (select gamertag from public.profiles where id = s2)); out := out || ' s2-signup:ALLOWED!';
  exception when others then out := out || ' s2-signup:' || sqlstate || ' ' || left(regexp_replace(sqlerrm, '^.* is ', 'is '), 40); end;
  begin perform public.office_delete_member(seat, 'Rehearsal reason', (select gamertag from public.profiles where id = seat)); out := out || ' seat:ALLOWED!';
  exception when others then out := out || ' seat:' || sqlstate || ' ' || left(regexp_replace(sqlerrm, '^.* holds ', 'holds '), 30); end;
  begin perform public.office_restore_member(a, 'Rehearsal reason'); out := out || ' restore-none:ALLOWED!';
  exception when others then out := out || ' restore-none:' || sqlstate; end;
  out := out || ' anon-exec=' || has_function_privilege('anon', 'public.office_delete_member(uuid,text,text)', 'EXECUTE')
             || '/' || has_function_privilege('anon', 'public.office_member_search(text)', 'EXECUTE');

  -- T2 the deletes
  t0 := clock_timestamp();
  res := public.office_delete_member(a, 'Rehearsal reason', pa0.gamertag);
  out := out || ' | T2 A ' || round(extract(epoch from clock_timestamp() - t0) * 1000) || 'ms removed=' || (res -> 'removed')::text || ' text=' || (res -> 'text_changed')::text
             || ' shared=' || (res ->> 'names_shared_with_others');
  t0 := clock_timestamp();
  res := public.office_delete_member(b, 'Rehearsal reason', pb0.gamertag);
  out := out || ' | B ' || round(extract(epoch from clock_timestamp() - t0) * 1000) || 'ms lines=' || (res -> 'removed' ->> 'box_score_lines') || ' banned=' || (res ->> 'banned');
  begin perform public.office_delete_member(a, 'Rehearsal reason', 'Former member'); out := out || ' twice:ALLOWED!';
  exception when others then out := out || ' twice:' || sqlstate; end;
  res := public.office_member_search(pa0.gamertag);
  out := out || ' | T3 search members=' || jsonb_array_length(res -> 'members') || ' hasA=' || exists (select 1 from jsonb_array_elements(res -> 'members') e where e ->> 'id' = a::text)
             || ' deleted=' || jsonb_array_length(res -> 'deleted')
             || ' deletedA=' || exists (select 1 from jsonb_array_elements(res -> 'deleted') e where e ->> 'id' = a::text and e ->> 'name' = pa0.gamertag);
  execute 'set local role anon';
  res := public.s2_league(null, array['people'], null);
  execute 'reset role';
  out := out || ' | T4 league read as anon: A=' || coalesce((select (e ->> 'gamertag') || '/deleted=' || (e ->> 'deleted') from jsonb_array_elements(res -> 'people') e where e ->> 'id' = a::text), 'MISSING')
             || ' live member deleted=' || coalesce((select e ->> 'deleted' from jsonb_array_elements(res -> 'people') e where e ->> 'id' = other::text), 'MISSING');

  -- T5 what the delete left (as postgres)
  select * into pa1 from public.profiles where id = a;
  select * into pb1 from public.profiles where id = b;
  out := out || ' | T5 A profile=' || pa1.gamertag || ' deleted=' || (pa1.deleted_at is not null)
             || ' cleared=' || (pa1.display_name is null and pa1.discord_id is null and pa1.discord_username is null and pa1.ea_id is null and pa1.ea_player_id is null
                                and pa1.platform is null and pa1.platform_gamertag is null and pa1.avatar_url is null and pa1.jersey_number is null and pa1.timezone is null and pa1.preferred_server is null)
             || ' overall same=' || (pa1.overall is not distinct from pa0.overall) || ' role same=' || (pa1.role = pa0.role);
  select count(*) into n from auth.identities where user_id = a;
  out := out || ' auth: identities=' || n || (select ' email=' || coalesce(u.email, 'null') || ' meta keys=' || (select count(*) from jsonb_object_keys(u.raw_user_meta_data)) || ' blocked=' || (u.banned_until > now() + interval '900 years') from auth.users u where u.id = a)
             || ' sessions=' || (select count(*) from auth.sessions where user_id = a);
  select count(*), count(*) filter (where skater_name = 'Former member' and ea_player_id is null) into n, n2 from public.game_stats where profile_id = a;
  out := out || ' | T6 lines ' || n || '/' || a_lines || ' renamed=' || n2
             || ' stats same=' || ((select md5(string_agg((to_jsonb(gs) - 'skater_name' - 'ea_player_id')::text, '' order by gs.id)) from public.game_stats gs where gs.profile_id = a) = a_stats0);
  out := out || ' games same=' || ((select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.games g) = fp_games0)
             || ' lineups same=' || ((select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.game_lineups g) = fp_lineups0)
             || ' rosters same=' || ((select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.roster_spots g) = fp_spots0);
  out := out || ' | T7 bold left=' || (select count(*) from public.transactions t where strpos(t.description, '<b>' || pa0.gamertag || '</b>') > 0)
             || ' news left=' || (select count(*) from public.news x where x.body ~ ('(^|[^[:alnum:]_])' || regexp_replace(pa0.gamertag, '([.^$*+?()[\]{}|\\-])', '\\\1', 'g') || '([^[:alnum:]_]|$)'))
             || ' notices left=' || (select count(*) from public.club_notices x where (coalesce(x.body, '') || ' ' || x.title) ~ ('(^|[^[:alnum:]_])' || regexp_replace(pa0.gamertag, '([.^$*+?()[\]{}|\\-])', '\\\1', 'g') || '([^[:alnum:]_]|$)'))
             || ' lobby id left=' || (select count(*) from public.lfg_lobbies l where strpos(l.state::text, '"' || a_disc || '"') > 0)
             || ' lobby former=' || (select count(*) from public.lfg_lobbies l, jsonb_array_elements(case when jsonb_typeof(l.state -> 'signups') = 'array' then l.state -> 'signups' else '[]' end) e
                                       where e ->> 'id' = 'former-member' and e ->> 'name' = 'Former member')
             || ' payload names left=' || (select count(*) from public.ea_ingest_log l, jsonb_each(case when jsonb_typeof(l.payload -> 'players') = 'object' then l.payload -> 'players' else '{}' end) c,
                                             jsonb_each(case when jsonb_typeof(c.value) = 'object' then c.value else '{}' end) pl
                                           where pl.value ->> 'playername' = pa0.gamertag);
  out := out || ' | T8 private rows: regs=' || (select count(*) from public.season_registrations where profile_id = a)
             || ' notifs=' || (select count(*) from public.notifications where profile_id = a)
             || ' dm=' || (select count(*) from public.direct_messages where id = dm)
             || ' marks A=' || (select count(*) from public.network_marks where profile_id = a) || ' B=' || (select count(*) from public.network_marks where profile_id = b)
             || ' links A=' || (select count(*) from public.discord_links where profile_id = a)
             || ' links B=' || coalesce((select (discord_id = b_disc)::text from public.discord_links where profile_id = b), 'MISSING')
             || ' B kept=' || coalesce((select (d.kept_discord_id = b_disc and lower(d.kept_ea_id) = lower(b_ea))::text from public.member_deletions d where d.profile_id = b and d.restored_at is null), 'MISSING')
             || ' B identity keys=' || coalesce((select string_agg(k, ',' order by k) from auth.identities i, jsonb_object_keys(i.identity_data) k where i.user_id = b), 'NONE');
  res := public._filing_bar(other, null, b_ea);
  out := out || ' | T9 bar by kept EA=' || coalesce(left(res::text, 60), 'NONE');

  -- T10 the guard: no writer changes a deleted record but the doors; the jobs' columns still move. The whole test undoes
  -- itself (ZZ001), so a trigger the in_guild flip sets off leaves nothing for T11 and T14 to count
  begin
    begin update public.profiles set gamertag = 'Rehearsal rename' where id = a; out := out || ' | T10 rename:ALLOWED!';
    exception when others then out := out || ' | T10 rename:' || sqlstate; end;
    begin update public.profiles set banned = true where id = a; out := out || ' ban:ALLOWED!';
    exception when others then out := out || ' ban:' || sqlstate; end;
    begin update public.profiles set in_guild = true where id = a; update public.profiles set in_guild = false where id = a; out := out || ' in_guild:ok';
    exception when others then out := out || ' in_guild:REFUSED ' || sqlstate || ' ' || left(sqlerrm, 80); end;
    raise exception 'undo T10' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;

  -- T11 nothing was sent or announced
  q1 := (select count(*) from net.http_request_queue);
  dms1 := (select count(*) from public.discord_dms);
  notices1 := (select count(*) from public.club_notices);
  out := out || ' | T11 net queue +' || (q1 - q0) || ' discord_dms ' || (dms1 - dms0) || ' (A had ' || coalesce(jsonb_array_length((select snapshot -> 'rows' -> 'discord_dms' from public.member_deletions where profile_id = a and restored_at is null)), 0)
             || ') notices +' || (notices1 - notices0) || ' audit +' || ((select count(*) from public.admin_audit) - fp_aud0)
             || ' (' || (select string_agg(action, ',' order by action) from public.admin_audit where created_at >= now() - interval '5 minutes' and actor::text = com::text and target_id in (a::text, b::text)) || ')';

  -- T12 restore refused while another account holds A's Discord login
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', com, 'role', 'authenticated')::text, true);
  if a_ident is not null then
    execute 'reset role';
    insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
    values (gen_random_uuid(), other, a_ident, 'discord', jsonb_build_object('sub', a_ident), now(), now());
    execute 'set local role authenticated';
    begin perform public.office_restore_member(a, 'Rehearsal reason'); out := out || ' | T12 restore with a second login:ALLOWED!';
    exception when others then out := out || ' | T12 restore with a second login:' || sqlstate; end;
    execute 'reset role';
    delete from auth.identities where user_id = other and provider = 'discord' and provider_id = a_ident;
    execute 'set local role authenticated';
  end if;

  -- T13 restore both, newest deletion first (a notice naming both is put back exactly only in that order; the other order
  -- reports the overlap as text changed since)
  res := public.office_restore_member(b, 'Rehearsal reason');
  out := out || ' | T13 B restored name=' || (res ->> 'name' = pb0.gamertag) || ' text=' || (res ->> 'text_restored') || '/' || (res ->> 'text_changed_since');
  t0 := clock_timestamp();
  res := public.office_restore_member(a, 'Rehearsal reason');
  out := out || ' A restored ' || round(extract(epoch from clock_timestamp() - t0) * 1000) || 'ms back=' || (res -> 'rows_restored')::text
             || ' not=' || (res -> 'rows_not_restored')::text || ' text=' || (res ->> 'text_restored') || '/' || (res ->> 'text_changed_since');
  execute 'reset role';

  -- T14 the restores put everything back that they promise. A's sign-ups, availability, applications and DM queue stay in
  -- the record by design, so A's profile row, sign-in and identity are compared whole, and the shared tables compared whole
  out := out || ' | T14 marks after restores (none come back)=' || (select count(*) from public.network_marks where profile_id in (a, b));
  out := out || ' | T14 same: profileA=' || (md5((to_jsonb((select p from public.profiles p where p.id = a)) - 'deleted_at')::text) = md5((to_jsonb(pa0) - 'deleted_at')::text))
             || ' profileB=' || (md5((to_jsonb((select p from public.profiles p where p.id = b)) - 'deleted_at')::text) = md5((to_jsonb(pb0) - 'deleted_at')::text))
             || ' userA=' || ((select md5(to_jsonb(u)::text) from auth.users u where u.id = a) = fp_ua0)
             || ' userB=' || ((select md5(to_jsonb(u)::text) from auth.users u where u.id = b) = fp_ub0)
             || ' identA=' || ((select md5(string_agg(to_jsonb(i)::text, '' order by i.id)) from auth.identities i where i.user_id = a) is not distinct from fp_ia0)
             || ' identB=' || ((select md5(string_agg(to_jsonb(i)::text, '' order by i.id)) from auth.identities i where i.user_id = b) is not distinct from fp_ib0)
             || ' lines=' || ((select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.game_stats g) = fp_stats0)
             || ' tx=' || ((select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.transactions g) = fp_tx0)
             || ' news=' || ((select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.news g) = fp_news0)
             || ' notices=' || ((select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.club_notices g) = fp_cn0)
             || ' notifs=' || ((select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.notifications g) = fp_nt0)
             || ' payloads=' || ((select md5(string_agg(to_jsonb(g)::text, '' order by g.ea_match_id)) from public.ea_ingest_log g) = fp_ea0)
             || ' lobbies=' || ((select md5(string_agg(to_jsonb(g)::text, '' order by g.id)) from public.lfg_lobbies g) = fp_lob0)
             || ' dm back=' || (select count(*) from public.direct_messages where id = dm)
             || ' links A=' || (select count(*) from public.discord_links where profile_id = a)
             || ' open deletions=' || (select count(*) from public.member_deletions where restored_at is null);
  raise exception 'REHEARSAL v5.33 (rolled back):%', out;
end
$reh$;

-- PART B (run 3, after the first apply and the grant audit's one row): part b of the record, then this probe, in one
-- transaction ended by an uncaught raise. It counts the audit's ban-grounds rows and runs the patched door as a
-- commissioner on a member of the kind A is, so the link scan and the whole delete run on the patched text.
-- RESULT, 2026-12-11 about 9 PM ET, rolled back by the closing raise: the audit's ban-grounds rows 0; the door names no
-- ban-grounds column; its link scan leaves the profile's own columns out; the delete ran on the patched text (deleted
-- true, 9 box score lines); the door's body md5 equal to part 1's patched body.
do $rb$
declare
  com uuid := (select p.id from public.profiles p where p.role = 'commissioner' and not coalesce(p.banned, false) order by p.created_at limit 1);
  a uuid; res jsonb; n int;
  src text := pg_get_functiondef('public.office_delete_member(uuid,text,text)'::regprocedure);
begin
  select p.id into a from public.profiles p
   where not coalesce(p.banned, false) and not coalesce(p.in_guild, false) and p.role not in ('commissioner', 'staff')
     and not coalesce(p.is_admin, false) and coalesce(cardinality(p.departments), 0) = 0
     and not exists (select 1 from public.teams t where p.id in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id))
     and not exists (select 1 from public.committees c where c.manager_profile_id = p.id)
     and not exists (select 1 from public.roster_spots rs join public.seasons s on s.id = rs.season_id where rs.profile_id = p.id and s.status <> 'complete')
     and not exists (select 1 from public.season_registrations sr join public.seasons s on s.id = sr.season_id where sr.profile_id = p.id and s.status <> 'complete')
     and not exists (select 1 from public.action_requests x where x.status in ('open', 'reviewing', 'acknowledged') and p.id in (x.profile_id, x.target_profile_id))
     and not exists (select 1 from public.suspensions x where x.profile_id = p.id and x.status = 'active')
     and not exists (select 1 from public.management_bans x where x.profile_id = p.id and x.lifted_at is null)
     and not exists (select 1 from public.suspension_buyouts x where x.profile_id = p.id and x.redeemed_at is null)
     and not exists (select 1 from public.owner_applications x where x.profile_id = p.id and x.status = 'pending')
     and not exists (select 1 from public.management_applications x where x.nominee_id = p.id and x.status = 'pending')
     and not exists (select 1 from public.staff_applications x where x.profile_id = p.id and x.status = 'pending')
     and not exists (select 1 from public.committee_applications x where x.profile_id = p.id and x.status = 'pending')
     and not exists (select 1 from public.market_lots x where x.profile_id = p.id and x.state in ('open', 'running'))
     and not exists (select 1 from public.contract_offers x where x.player_id = p.id and x.status in ('pending', 'countered'))
     and exists (select 1 from public.lfg_lobbies l where strpos(l.state::text, '"' || coalesce(p.discord_id, '~') || '"') > 0)
     and exists (select 1 from public.game_stats gs where gs.profile_id = p.id)
   order by (select count(*) from public.news x where strpos(coalesce(x.body, ''), p.gamertag) > 0) desc, p.id
   limit 1;
  n := (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
         where s.nspname = 'public' and p.prokind = 'f' and p.prosecdef and p.prorettype <> 'trigger'::regtype
           and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
           and p.prosrc ~ '(ban_reason|banned_by)' and p.proname not in ('ban_grounds', 'ban_player', 'unban_player'));
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', com, 'role', 'authenticated')::text, true);
  res := public.office_delete_member(a, 'Rehearsal reason', (select gamertag from public.profiles where id = a));
  execute 'reset role';
  raise exception 'REHEARSAL v5.33b (rolled back): audit ban-grounds rows=% door names a ban column=% scan leaves profiles out=% deleted=% lines=% body md5=%',
    n, src ~ '(ban_reason|banned_by)', strpos(src, 'and kc.conrelid <> ''public.profiles''::regclass') > 0,
    (select deleted_at is not null from public.profiles where id = a), res -> 'removed' ->> 'box_score_lines',
    (select md5(prosrc) from pg_proc where oid = 'public.office_delete_member(uuid,text,text)'::regprocedure);
end
$rb$;

-- PART C (run 4): part c of the record, then this probe, in one transaction ended by an uncaught raise. It counts what still
-- cites Rule 2.6, reads a refusal as a member who is not a commissioner (the search door's), and the three doors' bodies.
-- RESULT, 2026-12-11 about 9:35 PM ET, rolled back by the closing raise: no function cites Rule 2.6; a member's search is
-- refused 42501 "Only a commissioner searches every member on file (Rule 1.1)."; the three door bodies' md5 equal part 1's
-- as the record now reads (delete 880ea966..., restore 0a921dd2..., search feadbc46...).
do $rcc$
declare
  out text := ''; who uuid := (select p.id from public.profiles p where p.role = 'member' and p.deleted_at is null and not coalesce(p.banned, false) order by p.created_at limit 1);
  msg text; st text;
begin
  out := 'cite 2.6 left=' || (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('office_delete_member', 'office_restore_member', 'office_member_search', 'guard_profile_role',
             'audit_ea_identity', '_relink_on_identity_change', 'trg_limit_forfeit_stats_upd', 'trg_series_limit_stats') and p.prosrc like '%Rule 2.6%');
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
  begin
    perform public.office_member_search('ab');
    msg := 'no refusal'; st := '';
  exception when others then get stacked diagnostics msg = message_text, st = returned_sqlstate;
  end;
  execute 'reset role';
  out := out || ' | member search ' || st || ': ' || msg
    || ' | md5 delete=' || (select md5(prosrc) from pg_proc where oid = 'public.office_delete_member(uuid,text,text)'::regprocedure)
    || ' restore=' || (select md5(prosrc) from pg_proc where oid = 'public.office_restore_member(uuid,text)'::regprocedure)
    || ' search=' || (select md5(prosrc) from pg_proc where oid = 'public.office_member_search(text)'::regprocedure);
  raise exception 'REHEARSAL v5.33c (rolled back): %', out;
end
$rcc$;

-- PART D (run 5): part d of the record, then this probe, in one transaction ended by an uncaught raise. Five members the
-- door would delete are chosen by query: P is in the server and linked, with a welcome ledger row; W is given a warning, G
-- an unserved games suspension, R (in the server, with its EA details, as the sign-up trigger requires) a sign-up in
-- the running season that the office then declined and Q a pending suspension request (all inserted inside the transaction). A news post
-- naming both P and W is inserted first (app.news_quiet, so its Discord trigger stays quiet). Calls run as a commissioner
-- (authenticated, request.jwt.claims), the direct messages as the member named; the network queue is counted throughout.
-- RESULT (2026-12-11, one transaction on the live database, rolled back by the closing raise). Earlier tries stopped on the
-- probe's own setup, each rolled back: a sign-up insert always lands as pending (so the decline is now the office's update),
-- and two deletions in one transaction shared a deleted_at, so neither was "later" (the clock stamp added to d5 fixed it):
--   REHEARSAL v5.33d (rolled back): d1 deleted=true in 165ms | d2 warning deleted=true | games suspension 55000 is serving
--   a suspension or a management ban. Delete the account after it ends, or expel the member first so the ban is kept
--   (Rule 1.1). | d3 declined deleted=true | d4 55000 has a suspension request waiting for a decision. Decide it or have it
--   withdrawn first (Rule 1.1). | d6 to deleted 42501 new row violates row-level security policy for table "direct, to
--   live sent, from deleted 42501 new row violates row-level security policy for table "direct | d7 55000 That account was
--   deleted (Rule 1.1), so it cannot be disciplined. | P welcome row kept=true, server row kept unlinked=true, P
--   discord_links=0 | R sign-ups left=0 | W warning kept=true | news after both=true | d5 oldest first 55000 names W=true,
--   W restored text=120/0, P restored text=253/0, news whole=true, P server row relinked=true | queue: setup +3, deletes +0,
--   messages and d7 +0, restores +0 | md5 delete=b1751be7109269f5c61dcdce85429efa restore=a8f7e0f1a016e1ad507e7eefe1b488dd
--   The three queued requests are the setup's own inserts; the doors, the messages, d7 and the restores queued nothing, and
--   the rollback sent none. Both stored bodies equal part 1's as the record now reads.
set local statement_timeout = '120s';

do $rcd$
declare
  com uuid := (select p.id from public.profiles p where p.role = 'commissioner' and not coalesce(p.banned, false) and p.deleted_at is null order by p.created_at limit 1);
  s2 uuid := (select s.id from public.seasons s where s.status <> 'complete' order by s.number desc limit 1);
  cand text := $q$select p.id from public.profiles p
   where p.deleted_at is null and not coalesce(p.banned, false) and p.role not in ('commissioner', 'staff') and length(p.gamertag) >= 4
     and not coalesce(p.is_admin, false) and coalesce(cardinality(p.departments), 0) = 0
     and not exists (select 1 from public.teams t where p.id in (t.owner_profile_id, t.gm_profile_id, t.agm_profile_id))
     and not exists (select 1 from public.committees c where c.manager_profile_id = p.id)
     and not exists (select 1 from public.roster_spots rs join public.seasons s on s.id = rs.season_id where rs.profile_id = p.id and s.status <> 'complete')
     and not exists (select 1 from public.season_registrations sr join public.seasons s on s.id = sr.season_id where sr.profile_id = p.id and s.status <> 'complete')
     and not exists (select 1 from public.action_requests x where x.status in ('open', 'reviewing', 'acknowledged') and p.id in (x.profile_id, x.target_profile_id))
     and not exists (select 1 from public.suspension_requests x where x.profile_id = p.id and x.status = 'pending')
     and not exists (select 1 from public.suspensions x where x.profile_id = p.id and x.status = 'active')
     and not exists (select 1 from public.management_bans x where x.profile_id = p.id and x.lifted_at is null)
     and not exists (select 1 from public.suspension_buyouts x where x.profile_id = p.id and x.redeemed_at is null)
     and not exists (select 1 from public.owner_applications x where x.profile_id = p.id and x.status = 'pending')
     and not exists (select 1 from public.management_applications x where x.nominee_id = p.id and x.status = 'pending')
     and not exists (select 1 from public.staff_applications x where x.profile_id = p.id and x.status = 'pending')
     and not exists (select 1 from public.committee_applications x where x.profile_id = p.id and x.status = 'pending')
     and not exists (select 1 from public.market_lots x where x.profile_id = p.id and x.state in ('open', 'running'))
     and not exists (select 1 from public.market_waivers x join public.seasons s on s.id = x.season_id where x.profile_id = p.id and s.status <> 'complete')
     and not exists (select 1 from public.market_pool_requests x join public.seasons s on s.id = x.season_id where x.profile_id = p.id and s.status <> 'complete')
     and not exists (select 1 from public.contract_offers x where x.player_id = p.id and x.status in ('pending', 'countered'))
     and not exists (select 1 from public.lfg_lobbies l join auth.users u on u.id = p.id where l.status not in ('closed', 'cancelled', 'expired')
                       and strpos(l.state::text, '"' || coalesce(nullif(p.discord_id, ''), u.raw_user_meta_data ->> 'provider_id', '~') || '"') > 0)
     and not exists (select 1 from public.profiles o where o.id <> p.id and (strpos(o.gamertag, p.gamertag) > 0 or strpos(coalesce(o.display_name, ''), p.gamertag) > 0))
     and p.id <> all ($1)$q$;
  pp uuid; w uuid; g uuid; rr uuid; qq uuid; used uuid[] := '{}';
  tp text; tw text; tg text; tr text; tq text; pdisc text; nid uuid; t_old text; b_old text;
  out text := ''; res jsonb; msg text; st text; q0 bigint := (select count(*) from net.http_request_queue); t0 timestamptz;
  q1 bigint; q2 bigint; q3 bigint; q4 bigint;
begin
  execute cand || ' and exists (select 1 from public.guild_members gm join public.welcomed_members wm on wm.discord_id = gm.discord_id where gm.present and gm.profile_id = p.id) order by p.id limit 1' into pp using used;
  used := used || pp;
  execute cand || ' order by p.id limit 1' into w using used; used := used || w;
  execute cand || ' order by p.id limit 1' into g using used; used := used || g;
  /* R is signed up below, so it is in the server with full details (require_registration_details) */
  execute cand || $x$ and coalesce(p.in_guild, false) and nullif(btrim(coalesce(p.ea_id, '')), '') is not null and coalesce(p.platform, '') <> ''
     and nullif(btrim(coalesce(p.platform_gamertag, '')), '') is not null order by p.id limit 1$x$ into rr using used; used := used || rr;
  execute cand || ' order by p.id limit 1' into qq using used; used := used || qq;
  if com is null or s2 is null or pp is null or w is null or g is null or rr is null or qq is null then
    raise exception 'REHEARSAL SETUP v5.33d: a subject is missing (com %, s2 %, p %, w %, g %, r %, q %)', com is not null, s2 is not null, pp is not null, w is not null, g is not null, rr is not null, qq is not null;
  end if;
  select gamertag into tp from public.profiles where id = pp;  select gamertag into tw from public.profiles where id = w;
  select gamertag into tg from public.profiles where id = g;   select gamertag into tr from public.profiles where id = rr;
  select gamertag into tq from public.profiles where id = qq;
  select gm.discord_id into pdisc from public.guild_members gm where gm.profile_id = pp and gm.present limit 1;
  insert into public.suspensions (profile_id, mode, status, scope) values (w, 'warning', 'active', 'play');
  insert into public.suspensions (profile_id, mode, status, scope, games_total) values (g, 'games', 'active', 'play', 3);
  /* an insert always lands as pending (the sign-up triggers); a decline is the office's later update */
  insert into public.season_registrations (season_id, profile_id, position)
    values (s2, rr, (select x.position from public.season_registrations x limit 1));
  perform set_config('request.jwt.claims', json_build_object('sub', com, 'role', 'authenticated')::text, true);
  update public.season_registrations set status = 'declined' where season_id = s2 and profile_id = rr;
  if (select string_agg(status::text, ',') from public.season_registrations where profile_id = rr and season_id = s2) is distinct from 'declined' then
    raise exception 'REHEARSAL SETUP v5.33d: the sign-up did not stay declined';
  end if;
  insert into public.suspension_requests (profile_id, mode, games, scope, reason, filed_by, status) values (qq, 'games', 1, 'play', 'Rehearsal v5.33d request', com, 'pending');
  perform set_config('app.news_quiet', 'on', true);
  t_old := 'Rehearsal v5.33d: ' || tp || ' and ' || tw;
  b_old := 'Both ' || tp || ' and ' || tw || ' were named here.';
  insert into public.news (title, body) values (t_old, b_old) returning id into nid;
  perform set_config('app.news_quiet', '', true);

  q1 := (select count(*) from net.http_request_queue);
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', com, 'role', 'authenticated')::text, true);
  -- d1: the member in the server
  t0 := clock_timestamp();
  res := public.office_delete_member(pp, 'Rehearsal v5.33d: a member still in the server', tp);
  out := out || 'd1 deleted=' || coalesce((res ->> 'id' = pp::text)::text, 'no id') || ' in ' || round(extract(epoch from clock_timestamp() - t0) * 1000) || 'ms';
  -- d2: a warning does not block; an unserved games suspension does
  res := public.office_delete_member(w, 'Rehearsal v5.33d: a warning on record', tw);
  out := out || ' | d2 warning deleted=' || coalesce((res ->> 'id' = w::text)::text, 'no id');
  begin
    perform public.office_delete_member(g, 'Rehearsal v5.33d: an unserved games suspension', tg);
    msg := 'no refusal'; st := '';
  exception when others then get stacked diagnostics msg = message_text, st = returned_sqlstate;
  end;
  out := out || ' | games suspension ' || st || ' ' || regexp_replace(msg, '^.*? is serving', 'is serving');
  -- d3: a declined sign-up does not block, and goes with the deletion
  res := public.office_delete_member(rr, 'Rehearsal v5.33d: a declined sign-up', tr);
  out := out || ' | d3 declined deleted=' || coalesce((res ->> 'id' = rr::text)::text, 'no id');
  -- d4: a pending suspension request blocks
  begin
    perform public.office_delete_member(qq, 'Rehearsal v5.33d: a pending suspension request', tq);
    msg := 'no refusal'; st := '';
  exception when others then get stacked diagnostics msg = message_text, st = returned_sqlstate;
  end;
  out := out || ' | d4 ' || st || ' ' || regexp_replace(msg, '^.*? has a', 'has a');
  q2 := (select count(*) from net.http_request_queue);
  -- d6: no direct message to a deleted account, nor from one; a message between live members still goes
  begin
    insert into public.direct_messages (sender_id, recipient_id, body) values (com, pp, 'Rehearsal v5.33d to a deleted account');
    msg := 'ALLOWED!'; st := '';
  exception when others then get stacked diagnostics msg = message_text, st = returned_sqlstate;
  end;
  out := out || ' | d6 to deleted ' || st || ' ' || left(msg, 60);
  begin
    insert into public.direct_messages (sender_id, recipient_id, body) values (com, qq, 'Rehearsal v5.33d to a live member');
    msg := 'sent'; st := '';
  exception when others then get stacked diagnostics msg = message_text, st = returned_sqlstate;
  end;
  out := out || ', to live ' || st || msg;
  perform set_config('request.jwt.claims', json_build_object('sub', pp, 'role', 'authenticated')::text, true);
  begin
    insert into public.direct_messages (sender_id, recipient_id, body) values (pp, com, 'Rehearsal v5.33d from a deleted account');
    msg := 'ALLOWED!'; st := '';
  exception when others then get stacked diagnostics msg = message_text, st = returned_sqlstate;
  end;
  out := out || ', from deleted ' || st || ' ' || left(msg, 60);
  perform set_config('request.jwt.claims', json_build_object('sub', com, 'role', 'authenticated')::text, true);
  execute 'reset role';
  -- d7: no discipline for a deleted account (the internal door every discipline path takes, as the commissioner)
  begin
    perform public._issue_suspension(pp, 'games', 1, null, null, 'Rehearsal v5.33d', null, 'play', false, null);
    msg := 'ALLOWED!'; st := '';
  exception when others then get stacked diagnostics msg = message_text, st = returned_sqlstate;
  end;
  out := out || ' | d7 ' || st || ' ' || msg;

  out := out || ' | P welcome row kept=' || exists (select 1 from public.welcomed_members x where x.discord_id = pdisc)
    || ', server row kept unlinked=' || exists (select 1 from public.guild_members x where x.discord_id = pdisc and x.present and x.profile_id is null)
    || ', P discord_links=' || (select count(*) from public.discord_links x where x.profile_id = pp)
    || ' | R sign-ups left=' || (select count(*) from public.season_registrations x where x.profile_id = rr)
    || ' | W warning kept=' || exists (select 1 from public.suspensions x where x.profile_id = w and x.mode = 'warning')
    || ' | news after both=' || ((select title from public.news where id = nid) = 'Rehearsal v5.33d: Former member and Former member');

  q3 := (select count(*) from net.http_request_queue);
  -- d5: P was deleted first and W second, and both deletions changed the news post: P's restore is refused naming W;
  -- W's then P's put it back whole
  execute 'set local role authenticated';
  begin
    perform public.office_restore_member(pp, 'Rehearsal v5.33d: oldest first');
    msg := 'ALLOWED!'; st := '';
  exception when others then get stacked diagnostics msg = message_text, st = returned_sqlstate;
  end;
  out := out || ' | d5 oldest first ' || st || ' names W=' || (strpos(msg, 'Restore ' || tw || ' first.') = 1);
  res := public.office_restore_member(w, 'Rehearsal v5.33d: newest first');
  out := out || ', W restored text=' || (res ->> 'text_restored') || '/' || (res ->> 'text_changed_since');
  res := public.office_restore_member(pp, 'Rehearsal v5.33d: then the older');
  out := out || ', P restored text=' || (res ->> 'text_restored') || '/' || (res ->> 'text_changed_since');
  execute 'reset role';
  out := out || ', news whole=' || ((select title from public.news where id = nid) = t_old and (select body from public.news where id = nid) = b_old)
    || ', P server row relinked=' || exists (select 1 from public.guild_members x where x.discord_id = pdisc and x.profile_id = pp)
    || ' | queue: setup +' || (q1 - q0) || ', deletes +' || (q2 - q1) || ', messages and d7 +' || (q3 - q2)
    || ', restores +' || ((select count(*) from net.http_request_queue) - q3)
    || ' | md5 delete=' || (select md5(prosrc) from pg_proc where oid = 'public.office_delete_member(uuid,text,text)'::regprocedure)
    || ' restore=' || (select md5(prosrc) from pg_proc where oid = 'public.office_restore_member(uuid,text)'::regprocedure);
  raise exception 'REHEARSAL v5.33d (rolled back): %', out;
end
$rcd$;
