-- v5.97: a commissioner undoes a waiver placed by mistake (Staff Desk, People, Camp: Undo waiver), through the put-back
-- that the Staff Desk's Undo removal now shares.
--
-- Commissioner, 2026-12-19: "[A member] was accidentally placed on waivers, can you reverse that?" No door could do it:
-- the main session closed the waiver, put the spot back through reinstate_roster_spot, reopened the stint and told the
-- club by hand, in one transaction as the commissioner (7:40 PM ET). Asked whether to build a commissioner "Undo waiver"
-- button on the Staff Desk so the next one is one click, the commissioner answered "Build it".
--
-- What this record does:
-- 1. public._office_put_back(p_removal uuid, p_what text) is the put-back of public.office_undo_removal (v5.66), moved
--    word for word. It holds every test after the archive row is read: not undone, this season, the player's latest, on
--    no roster, not up for bidding, in the training camp pool, in the league Discord, and the club's spot, cap room and
--    minimums, counting the bids the club leads tonight. Then the reinstatement with notify_roster_add's club notice
--    quieted, the stint reopened when no game came between, the club's "Back on the roster" notice, and the replacement
--    drawn meanwhile. p_what ('removal' or 'waiver') is the word its refusals and the club's notice use, and the stint it
--    reopens is the one the archive row's own reason closed (left_how = r.reason). For 'removal' every refusal reads
--    exactly as before. It is a DEFINER that no client may run: only the two doors call it.
-- 2. public.office_undo_removal checks the commissioner, the removal and its reason as before, then calls the put-back.
--    Its behavior and its words are unchanged; the rehearsal compares its answers before and after this record.
-- 3. public.office_undo_waiver(p_waiver uuid): commissioners only, and an open waiver only. It locks the waiver row (a
--    claim or a pass holding it decides first), refuses a claimed, cleared or void waiver in words, finds the archive row
--    the waive's own delete wrote, closes the waiver as void ('undone by the league office', announced nowhere, as the
--    tick closes one), puts the player back through the put-back, and writes its audit row. Anything the put-back refuses
--    rolls the close back.
--
-- Who is told, unchanged from an undone removal: the player gets notify_roster_add's "Added to a roster" bell, the club's
-- front office gets the put-back's "Back on the roster" notice, and the transactions list gets reinstate_roster_spot's
-- line. The club on turn hears nothing: its turn ends with the waiver, as when the tick voids one, and the DM that told it
-- of its turn carried a stale_at of the turn's end (v5.93).
--
-- REHEARSAL (2026-12-19, main session, one transaction on the live database, rolled back by a closing raise;
-- sql/2026-12-19-office-undo-waiver-v597.rehearsal.sql). C the commissioner; M a rostered member; W a defenseman (RD,
-- $750K, #3) and X a Mammoth right wing ($750K, #15), neither holding a seat, each on a club at every minimum; OW the
-- latest waive's archive row (a Blues waive). Each call made as that member (the API's role and claims), each pass undone.
-- The first run stopped when the put-back was created: a PL/pgSQL IF condition ends at the first THEN, and its CASE held
-- one, so that CASE is in parentheses now. The second run, on this text save the quotation named below (the record
-- as run had md5 f12ff9cd5442bfa1fec69952bc8210ae), passed:
--   B and A (office_undo_removal before and after the record): the same three answers. C removed X and undid it: ok,
--      stint reopened, RW, #15, $750K, no replacement drawn; a second undo: "The removal of X has already been undone."
--      (undone); OW: "Only a removal by the league office can be undone here: ... left the Blues roster (waived)."
--      (not_office).
--   T1 M was refused, 42501, "Only a commissioner can undo a waiver."; anon, 42501, "permission denied for function
--      office_undo_waiver" (no EXECUTE).
--   T2 C waived W through waive_player, then undid the waiver: ok, stint reopened, RD, #3, $750K, and every read-back held:
--      the spot back as it was (club, number, position, salary, status, squad, origin); the same contract the only active
--      one; the sign-up assigned, waived_at cleared; the waiver void ('undone by the league office', cleared_at set, no
--      turn, no claim); the archive row reinstated; the same stint open again and no stint added; one club notice "Back on
--      the roster: W" saying the league office undid their waiver, and no "Signed:" or "Drafted:"; the player's bell "Added
--      to a roster"; one transactions row "League office reinstated <b>W</b> ..."; the audit rows office_undo_waiver (on the
--      waiver) and roster_spot_reinstated (on the player); W out of the training camp pool.
--      T2b a second undo: refused, "W's waiver is already closed: undone by the league office." (void).
--   T3 a claimed waiver: "W was claimed off waivers by the Mammoth, so the waiver cannot be undone." (claimed); a cleared
--      one: "W's waiver has ended: no club claimed them, and they joined the training camp pool, so it can no longer be
--      undone. A commissioner may assign them to a club from the pool (Rule S2.4)." (cleared).
--   T4 W out of the league Discord: "W is not in the league Discord. A member who has left it comes off their roster within
--      a day, so undo the waiver once they rejoin." (not_in_guild); the waiver still open after, W on no roster.
--   T5 W's sign-up declined: "W is no longer eligible for the training camp pool: their sign-up was withdrawn, removed or
--      declined, or they were banned. The waiver cannot be undone." (not_in_pool); the waiver still open, W on no roster.
--   T6 no id: 22023, "Choose the waiver to undo."; an unknown id: P0002, "That waiver does not exist."
--   T7 C calling _office_put_back as a client: 42501, "permission denied for function _office_put_back".
--
-- Applied as migration v597_office_undo_waiver at 2026-12-20 01:11 UTC: the tail from the pre-check block on, byte for
-- byte the record the rehearsal ran (md5 f12ff9cd5442bfa1fec69952bc8210ae). Live md5(prosrc) then: _office_put_back
-- a385e2b81722aece08489681506cfcf0 and office_undo_removal 2fb688d103841d2817706e3e537aaddf, this file's bodies, and
-- office_undo_waiver cee47ef6eed5c4527c82371868a26b8f, its text as run. EXECUTE on _office_put_back: postgres and
-- service_role only; on office_undo_removal and office_undo_waiver: authenticated and service_role as well.
-- No member is named in a committed file (COMMON.md; tools/ui/privacy-names.cjs), so the commissioner's quotation in this
-- header and in office_undo_waiver's comment reads [A member], as the v4.74 record writes it. The rehearsal and the
-- migration above ran with the member's name in that comment: the record as committed differs from the record as run
-- only there, and the rehearsal file carries the committed one. Migration
-- v597b_office_undo_waiver_quote then replaced office_undo_waiver by create or replace with this file's text, after a
-- rehearsal in one rolled-back transaction: REHEARSAL OK, body md5 b409b37e6f9ae9744b57dbd4618c159d, a DEFINER with an
-- empty search_path, grants kept. Read back after: the three live bodies are this file's (a385e2b8, 2fb688d1 and b409b37e)
-- and the grants as above.
-- Grant audit (tools/sql/grant-audit.sql with check 4b regenerated by node tools/sql/client-rpcs.cjs --write, which added
-- office_undo_waiver and nothing else, run whole on production after each of the two applies): zero rows for this version's
-- objects. It returned two rows in all, both column-not-granted for v5.85's columns market_pool_requests.asked_available
-- and asked_eligible, private on purpose and added to check 12's list by another session's unpushed commit; the records
-- of v5.86, v5.87 and v5.91 found the same two.
-- Rehearsal script: sql/2026-12-19-office-undo-waiver-v597.rehearsal.sql. Test: tools/office-undo-waiver-v597.test.cjs.

do $pre$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.office_undo_removal(uuid)'::regprocedure) is distinct from '34f4f5f53e2b461f5a9739c54a47f29f'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.reinstate_roster_spot(uuid)'::regprocedure) is distinct from '61d7196908e03c359c21887809c14eee'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.market_pool(uuid)'::regprocedure) is distinct from '652fb26cdb3247148a28eeb29d6581e4'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public._market_waive(uuid,uuid,uuid,boolean)'::regprocedure) is distinct from '13244931273e71fb7b5931c9598297ff'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.market_claim(uuid,uuid)'::regprocedure) is distinct from '1eaaa90492555cf54018d0de9ec18201'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.market_waiver_pass(uuid,uuid)'::regprocedure) is distinct from 'd3dc09efa95ebc7332ea72f504efee27'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public._market_expire_waivers(uuid)'::regprocedure) is distinct from '63c8b5fe0a0aa521d6435933485ad987'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.notify_roster_add()'::regprocedure) is distinct from '58469dec6c937d41a0c9200afff96621' then
    raise exception 'v5.97 undo waiver: a function this record replaces, calls or relies on is not the definition it was written against (re-read them)';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname in ('_office_put_back', 'office_undo_waiver')) then
    raise exception 'v5.97 undo waiver: _office_put_back or office_undo_waiver already exists';
  end if;
end $pre$;

create function public._office_put_back(p_removal uuid, p_what text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
/* v5.97: the put-back both undo doors share (office_undo_removal, v5.66, and office_undo_waiver, v5.97), so an undone
   removal and an undone waiver test the player and the club's room the same way, now and after any later change. It is
   office_undo_removal's body from the archive row's tests on, moved word for word: p_what ('removal' or 'waiver') is the
   word its refusals and the club's notice use, and the stint it reopens is the one the row's own reason closed. For
   'removal' every refusal reads as it did before v5.97. "The removal" in the comments below is the archive row being
   undone, whichever door it came from. Each door checks the commissioner and the row's reason first, in its own words;
   this function checks them again, so no caller can put a player back by any other row. No client may run it. */
declare r public.roster_spot_removals; v_season uuid; v_name text; v_club text; v_other text; v_st jsonb; v_led int;
        v_old public.roster_tenures; v_spot public.roster_spots; v_n int; v_drawn text; v_rules jsonb;
begin
  if not public.is_commissioner() then
    raise exception 'Only a commissioner can put a player back on a roster.' using errcode = '42501';
  end if;
  if p_what is null or p_what not in ('removal', 'waiver') then
    raise exception 'The put-back is for a removal or a waiver, not %.', coalesce(p_what, 'nothing') using errcode = '22023';
  end if;
  if p_removal is null then raise exception 'Choose the % to undo.', p_what using errcode = '22023'; end if;
  select x.* into r from public.roster_spot_removals x where x.id = p_removal;
  if r.id is null then raise exception 'That % does not exist.', p_what using errcode = 'P0002'; end if;
  if r.reason is distinct from (case p_what when 'waiver' then 'waived' else 'removed by the league office' end) then
    raise exception 'The put-back for a % cannot take a row whose reason is %.', p_what, coalesce(r.reason, 'not recorded');
  end if;
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'This player') into v_name from public.profiles p where p.id = r.profile_id;
  v_name := coalesce(v_name, 'This player');
  select t.name into v_club from public.teams t where t.id = r.team_id;
  if v_club is null then raise exception 'The club % was removed from no longer exists.', v_name using errcode = 'P0002'; end if;
  if r.reinstated_at is not null then
    raise exception 'The % of % has already been undone.', p_what, v_name using errcode = 'check_violation', hint = 'undone';
  end if;
  v_season := public.current_season_id();
  if r.season_id is distinct from v_season then
    raise exception 'The % of % was in an earlier season, so it cannot be undone.', p_what, v_name
      using errcode = 'check_violation', hint = 'season';
  end if;
  perform public._market_club_lock(r.team_id);
  /* a later removal of the player this season: one removed later, or of a spot made at or after this removal (two removals
     in one transaction share their removed_at) */
  if exists (select 1 from public.roster_spot_removals x where x.season_id = r.season_id and x.profile_id = r.profile_id and x.id <> r.id
              and (x.removed_at > r.removed_at or x.spot_created_at >= r.removed_at)) then
    raise exception '% has been on and off a roster again since this %, so it cannot be undone.', v_name, p_what
      using errcode = 'check_violation', hint = 'stale';
  end if;
  select t.name into v_other from public.roster_spots rs join public.teams t on t.id = rs.team_id
   where rs.season_id = r.season_id and rs.profile_id = r.profile_id;
  if v_other is not null then
    raise exception '% is on the % roster now, so the % cannot be undone.', v_name, v_other, p_what
      using errcode = 'check_violation', hint = 'rostered';
  end if;
  if exists (select 1 from public.market_lots ml where ml.season_id = r.season_id and ml.profile_id = r.profile_id and ml.state in ('open', 'running')) then
    raise exception '% is up for bidding tonight. Undo the % after their bidding closes.', v_name, p_what
      using errcode = 'check_violation', hint = 'in_bidding';
  end if;
  /* still where the removal put them (Rule S2.4: "while the player remains in the training camp pool"), read with
     market_pool, the one definition, once the market runs; before the season's draft (market_pool answers nothing then)
     and in a season with no market, read with the pool's own tests of the sign-up and the ban. Without it the undo would
     put back a banned player, or one with no sign-up, on a live contract (review, 2026-12-17) */
  if public.market_on(r.season_id) and public._market_draft_done(r.season_id) then
    if not exists (select 1 from public.market_pool(r.season_id) mp where mp.profile_id = r.profile_id) then
      raise exception '% is no longer % the training camp pool: their sign-up was withdrawn, removed or declined, or they were banned. The % cannot be undone.',
        v_name, case when p_what = 'waiver' then 'eligible for' else 'in' end, p_what
        using errcode = 'check_violation', hint = 'not_in_pool';
    end if;
  elsif not exists (select 1 from public.season_registrations sr join public.profiles p on p.id = sr.profile_id
                     where sr.season_id = r.season_id and sr.profile_id = r.profile_id and sr.status <> 'declined' and not coalesce(p.banned, false)) then
    raise exception '% no longer has a sign-up for this season: it was withdrawn, removed or declined, or they were banned. The % cannot be undone.', v_name, p_what
      using errcode = 'check_violation', hint = 'not_in_pool';
  end if;
  /* office_assign_player's own test, read the way the draw and sweep_roster_departures read it: a member out of the Discord
     comes off the roster within a day, and that removal would owe the club a second draw */
  if exists (select 1 from public.profiles p where p.id = r.profile_id and p.in_guild is false
              and not exists (select 1 from public.guild_members g where g.profile_id = p.id and g.present)) then
    raise exception '% is not in the league Discord. A member who has left it comes off their roster within a day, so undo the % once they rejoin.',
      v_name, p_what using errcode = 'check_violation', hint = 'not_in_guild';
  end if;
  if public.market_on(r.season_id) then
    v_st := public.market_club_state(r.team_id);
    if v_st->'free_spots' is null or v_st->'free_room' is null then
      raise exception 'The club''s room could not be read (market_club_state gave no free_spots or free_room).';
    end if;
    v_led := jsonb_array_length(coalesce(v_st->'leading', '[]'::jsonb));
    if (v_st->>'free_spots')::int < 1 then
      raise exception '%', 'The ' || v_club || ' roster is full (' || ((v_st->>'active')::int + v_led) || ' of ' || (v_st->>'limit')
        || case when v_led > 0 then ', counting the ' || v_led || ' bid' || case when v_led = 1 then '' else 's' end || ' the club leads tonight' else '' end
        || '), so ' || v_name || ' cannot go back on it. '
        || case when p_what = 'waiver' then 'A player who joined the club since the waiver' else 'A player drawn or assigned since the removal' end || ' may have taken the spot.'
        using errcode = 'check_violation', hint = 'no_spot';
    end if;
    if (v_st->>'free_room')::bigint < coalesce(r.salary, 0) then
      raise exception '%', 'Putting ' || v_name || ' back at ' || public._money(coalesce(r.salary, 0)) || ' would put the ' || v_club || ' over the '
        || public._money((v_st->>'cap')::bigint) || ' cap: the club has ' || public._money(greatest((v_st->>'free_room')::bigint, 0)) || ' of room'
        || case when (v_st->>'committed')::bigint > 0 then ', counting the ' || public._money((v_st->>'committed')::bigint) || ' in bids it leads tonight' else '' end || '.'
        using errcode = 'check_violation', hint = 'over_cap';
    end if;
    /* office_assign_player's third test: a player of a group the club is not short in never takes the spot its minimums
       need (a club owed a forward draw keeps its open spot for the forward, or the draw finds no spot and alerts the staff
       on every tick) */
    if public._market_min_blocked(r.season_id, r.team_id, public.pos_group(r.position)) then
      v_rules := public.season_rules(r.season_id);
      raise exception '%', 'Putting ' || v_name || ' back would leave the ' || v_club || ' no room to reach the Season 2 roster minimums of '
        || public._market_group_word('F', (v_rules->'quota_min'->>'F')::int) || ', '
        || public._market_group_word('D', (v_rules->'quota_min'->>'D')::int) || ' and '
        || public._market_group_word('G', (v_rules->'quota_min'->>'G')::int) || ': the club''s open spot is needed for the group it is short in.'
        using errcode = 'check_violation', hint = 'minimums';
    end if;
  end if;

  /* the stint the removal closed; reopened below only if no game of the club, and none the player played in, came between */
  select t.* into v_old from public.roster_tenures t
   where t.season_id = r.season_id and t.profile_id = r.profile_id and t.team_id = r.team_id and t.spot_id = r.spot_id
     and t.left_at is not null and t.left_how = r.reason
   order by t.left_at desc limit 1;
  if v_old.id is not null and (
       exists (select 1 from public.games g where g.season_id = r.season_id and r.team_id in (g.home_team_id, g.away_team_id)
                 and g.scheduled_at > r.removed_at and g.scheduled_at <= now())
    or exists (select 1 from public.game_stats gs join public.games g on g.id = gs.game_id
                where gs.profile_id = r.profile_id and g.scheduled_at > r.removed_at)) then
    v_old := null;
  end if;

  perform set_config('app.roster_notice', 'batch', true);
  perform public.reinstate_roster_spot(p_removal);
  perform set_config('app.roster_notice', '', true);
  select rs.* into v_spot from public.roster_spots rs
   where rs.season_id = r.season_id and rs.team_id = r.team_id and rs.profile_id = r.profile_id;
  if v_spot.id is null then raise exception 'The undo did not put % back on the % roster.', v_name, v_club; end if;

  if v_old.id is not null and v_old.position = v_spot.position::text and v_old.squad is not distinct from v_spot.squad then
    /* the stints _roster_tenure_track opened for the re-inserted spot (its id is new) give way to the one the removal closed */
    delete from public.roster_tenures t where t.season_id = r.season_id and t.profile_id = r.profile_id and t.spot_id = v_spot.id;
    get diagnostics v_n = row_count;
    if v_n < 1 then raise exception 'The undo found no stint for % on the % to replace.', v_name, v_club; end if;
    update public.roster_tenures t set left_at = null, left_how = null, spot_id = v_spot.id where t.id = v_old.id and t.left_at is not null;
    get diagnostics v_n = row_count;
    if v_n <> 1 then raise exception 'The stint the % of % closed could not be reopened.', p_what, v_name; end if;
  else
    v_old := null;
  end if;

  perform public.club_notify(r.team_id, 'sign', 'Back on the roster: ' || v_name || ' (' || public._pos_word(v_spot.position) || ')',
    v_name || ' is back on the roster: the league office undid their ' || p_what || ', and their ' || public._money(v_spot.salary)
      || ' contract runs as before (#' || v_spot.jersey_number || ').', null, 'manager', null);
  /* a replacement drawn for this removal in the meantime stays on the roster; the page names them */
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'a player') into v_drawn
    from public.replacement_signings x
    join public.season_registrations sr on sr.id = x.used_registration_id
    join public.profiles p on p.id = sr.profile_id
   where x.season_id = r.season_id and x.team_id = r.team_id and x.departed_profile_id = r.profile_id and x.created_at >= r.removed_at
     and exists (select 1 from public.roster_spots rs where rs.season_id = r.season_id and rs.team_id = r.team_id and rs.profile_id = sr.profile_id)
   order by x.used_at desc limit 1;
  return jsonb_build_object('ok', true, 'spot_id', v_spot.id, 'team_id', r.team_id, 'profile_id', r.profile_id,
    'position', v_spot.position, 'salary', v_spot.salary, 'jersey', v_spot.jersey_number,
    'stint', case when v_old.id is null then 'new' else 'reopened' end, 'drawn', v_drawn);
end $function$;

create or replace function public.office_undo_removal(p_removal uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
/* v5.66: a commissioner undoes the league office's removal (public.office_remove_player) while the player is still where
   the removal put them and the club has room for them. public.reinstate_roster_spot puts the spot back from the archive
   and revives the contract, and tests neither the ban nor the sign-up, so this door decides whether it may, after the club
   lock: only the office's own removal, not yet undone, this season, the player's latest; the player on no roster, still
   in the training camp pool (market_pool, the one definition: a ban, or a sign-up withdrawn, removed or declined, takes
   them out of it), not up for bidding and in the league Discord (the assign door's tests); and in a market season a spot,
   the cap room for the salary and room to reach the minimums (_market_min_blocked), counting the bids the club leads
   tonight, as an assignment counts them (a draw or an assignment since may have taken the spot). The club's notice is
   this door's (app.roster_notice 'batch' quiets notify_roster_add's "Drafted:" or "Signed:"). The stint the removal
   closed is reopened, in place of the one the re-inserted spot opened, when no game of the club and none the player
   played in came between, so the club's record and the one-game rule (can_move_player) read as if the removal had not
   happened; otherwise the new stint starts at the undo (the re-inserted spot's created_at). The lineups the removal
   cleared stay cleared.
   v5.97: everything after the reason is public._office_put_back, moved there word for word so office_undo_waiver shares
   it; this door's checks, their order and every word it answers with are unchanged. */
declare r public.roster_spot_removals; v_name text; v_club text;
begin
  if not public.is_commissioner() then
    raise exception 'Only a commissioner can undo a removal.' using errcode = '42501';
  end if;
  if p_removal is null then raise exception 'Choose the removal to undo.' using errcode = '22023'; end if;
  select x.* into r from public.roster_spot_removals x where x.id = p_removal;
  if r.id is null then raise exception 'That removal does not exist.' using errcode = 'P0002'; end if;
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'This player') into v_name from public.profiles p where p.id = r.profile_id;
  v_name := coalesce(v_name, 'This player');
  select t.name into v_club from public.teams t where t.id = r.team_id;
  if v_club is null then raise exception 'The club % was removed from no longer exists.', v_name using errcode = 'P0002'; end if;
  if r.reason is distinct from 'removed by the league office' then
    raise exception 'Only a removal by the league office can be undone here: % left the % roster (%).', v_name, v_club, coalesce(r.reason, 'no reason recorded')
      using errcode = 'check_violation', hint = 'not_office';
  end if;
  return public._office_put_back(p_removal, 'removal');
end $function$;

create function public.office_undo_waiver(p_waiver uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
/* v5.97 (commissioner, 2026-12-19: "[A member] was accidentally placed on waivers, can you reverse that?", then "Build
   it" to a commissioner "Undo waiver" button on the Staff Desk, so the next one is one click): a commissioner undoes a
   waiver while it is open. The player goes back on the club that waived them, on the same contract, with the same salary,
   position and number, as if the waiver had not been placed; their games and the one-game rule read as before when no
   game came between (the stint reopens). A claimed waiver put the player on another club, a cleared one put them in the
   training camp pool, and a void one ended when the player left the pool's reach or was undone already: each is refused
   in words.
   The waiver row is read first, locked: a claim (market_claim) or a pass (market_waiver_pass) that holds it decides first,
   and this door then reads what it decided; the tick (_market_expire_waivers, SKIP LOCKED) passes over a row this door
   holds and finds it void after. The waiver closes as void, the way the tick closes one whose player left the pool's
   reach, and is announced nowhere. Closing it first lets market_pool (the one definition: no open waiver) read the player
   in the pool, so the put-back (public._office_put_back, the one Undo removal uses) tests the player and the club's room
   exactly as an undone removal is tested; anything it refuses rolls the close back with it.
   The archive row is the waive's own delete: _market_waive deletes the spot (archive_roster_spot writes the row), then
   inserts the waiver, whose waived_at (clock_timestamp()) falls a few milliseconds after the row's removed_at. So the row
   is the latest 'waived' removal of the player from that club at or before waived_at. */
declare v_w public.market_waivers; v_name text; v_club text; v_rid uuid; v_n int; v_out jsonb;
begin
  if not public.is_commissioner() then
    raise exception 'Only a commissioner can undo a waiver.' using errcode = '42501';
  end if;
  if p_waiver is null then raise exception 'Choose the waiver to undo.' using errcode = '22023'; end if;
  select w.* into v_w from public.market_waivers w where w.id = p_waiver for update;
  if v_w.id is null then raise exception 'That waiver does not exist.' using errcode = 'P0002'; end if;
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'This player') into v_name from public.profiles p where p.id = v_w.profile_id;
  v_name := coalesce(v_name, 'This player');
  -- shortcut: an open waiver only; a waiver that has cleared to the training camp pool is not undone here (Assign places a
  -- pool player at the league minimum, Rule S2.4), revisit if the commissioner asks to undo a cleared waiver on the same contract
  if v_w.status = 'claimed' then
    select t.name into v_club from public.teams t where t.id = v_w.claimed_team_id;
    raise exception '% was claimed off waivers by the %, so the waiver cannot be undone.', v_name, coalesce(v_club, 'another club')
      using errcode = 'check_violation', hint = 'claimed';
  elsif v_w.status = 'cleared' then
    raise exception '%''s waiver has ended: no club claimed them, and they joined the training camp pool, so it can no longer be undone. A commissioner may assign them to a club from the pool (Rule S2.4).',
      v_name using errcode = 'check_violation', hint = 'cleared';
  elsif v_w.status = 'void' then
    raise exception '%''s waiver is already closed: %.', v_name, coalesce(v_w.void_why, 'no reason recorded')
      using errcode = 'check_violation', hint = 'void';
  elsif v_w.status is distinct from 'open' then
    raise exception 'The waiver of % is in a state this door does not know (%).', v_name, coalesce(v_w.status, 'none');
  end if;
  select x.id into v_rid from public.roster_spot_removals x
   where x.season_id = v_w.season_id and x.profile_id = v_w.profile_id and x.team_id = v_w.from_team_id
     and x.reason = 'waived' and x.removed_at <= v_w.waived_at
   order by x.removed_at desc, x.id limit 1;
  if v_rid is null then
    raise exception 'The roster spot % held before the waiver is not in the removal archive, so it cannot be put back.', v_name;
  end if;
  update public.market_waivers set status = 'void', void_why = 'undone by the league office', cleared_at = clock_timestamp(), turn_ends_at = null
   where id = v_w.id and status = 'open';
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'The waiver of % could not be closed.', v_name; end if;
  v_out := public._office_put_back(v_rid, 'waiver');
  if v_out is null or not coalesce((v_out->>'ok')::boolean, false) then
    raise exception 'The put-back of % did not confirm.', v_name;
  end if;
  perform public.log_admin_action('office_undo_waiver', 'market_waiver', v_w.id::text,
    jsonb_build_object('profile', v_w.profile_id, 'club', v_w.from_team_id, 'removal', v_rid, 'turn', v_w.turn_idx, 'waived_at', v_w.waived_at));
  return v_out || jsonb_build_object('waiver_id', v_w.id);
end $function$;

revoke all on function public._office_put_back(uuid, text) from public, anon, authenticated;
revoke all on function public.office_undo_removal(uuid) from public, anon, authenticated;
grant execute on function public.office_undo_removal(uuid) to authenticated, service_role;
revoke all on function public.office_undo_waiver(uuid) from public, anon, authenticated;
grant execute on function public.office_undo_waiver(uuid) to authenticated, service_role;

do $chk$
declare
  f_pb regprocedure := 'public._office_put_back(uuid,text)'::regprocedure;
  f_un regprocedure := 'public.office_undo_removal(uuid)'::regprocedure;
  f_uw regprocedure := 'public.office_undo_waiver(uuid)'::regprocedure;
  s_pb text := (select p.prosrc from pg_proc p where p.oid = 'public._office_put_back(uuid,text)'::regprocedure);
  s_un text := (select p.prosrc from pg_proc p where p.oid = 'public.office_undo_removal(uuid)'::regprocedure);
  s_uw text := (select p.prosrc from pg_proc p where p.oid = 'public.office_undo_waiver(uuid)'::regprocedure);
  rein text := 'perform public.reinstate_roster_spot(p_removal);';
  pool text := 'from public.market_pool(r.season_id) mp where mp.profile_id = r.profile_id';
  minb text := 'public._market_min_blocked(r.season_id, r.team_id, public.pos_group(r.position))';
  f regprocedure;
begin
  foreach f in array array[f_pb, f_un, f_uw] loop
    if exists (select 1 from pg_proc p where p.oid = f and (not p.prosecdef or p.proconfig is distinct from array['search_path=""'])) then
      raise exception 'v5.97 check: % is not a DEFINER with an empty search_path', f;
    end if;
    if has_function_privilege('anon', f, 'execute') or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = f and a.grantee = 0) then
      raise exception 'v5.97 check: % can be run by anon or by PUBLIC', f;
    end if;
  end loop;
  if has_function_privilege('authenticated', f_pb, 'execute') then
    raise exception 'v5.97 check: a client can run _office_put_back';
  end if;
  foreach f in array array[f_un, f_uw] loop
    if not has_function_privilege('authenticated', f, 'execute') or not has_function_privilege('service_role', f, 'execute') then
      raise exception 'v5.97 check: %''s grants (authenticated and service_role)', f;
    end if;
  end loop;
  if position('if not public.is_commissioner() then' in s_pb) = 0
     or position('if not public.is_commissioner() then' in s_pb) > position('from public.roster_spot_removals x where x.id = p_removal' in s_pb)
     or position('perform public._market_club_lock(r.team_id);' in s_pb) = 0
     or position(pool in s_pb) = 0 or position('hint = ''not_in_guild''' in s_pb) = 0 or position(minb in s_pb) = 0
     or position('perform public._market_club_lock(r.team_id);' in s_pb) > position(pool in s_pb)
     or position(pool in s_pb) > position(rein in s_pb) or position('hint = ''not_in_guild''' in s_pb) > position(rein in s_pb)
     or position(minb in s_pb) > position(rein in s_pb)
     or position('perform set_config(''app.roster_notice'', ''batch'', true);' in s_pb) > position(rein in s_pb)
     or position(rein in s_pb) > position('perform set_config(''app.roster_notice'', '''', true);' in s_pb)
     or (length(s_pb) - length(replace(s_pb, 'public.reinstate_roster_spot(', ''))) / length('public.reinstate_roster_spot(') <> 1
     or position('and t.left_at is not null and t.left_how = r.reason' in s_pb) = 0
     or position('the league office undid their '' || p_what || '', and their ' in s_pb) = 0 then
    raise exception 'v5.97 check: _office_put_back does not check the commissioner, lock, test the pool, the Discord and the minimums, and quiet one reinstatement, in that order';
  end if;
  if position('hint = ''not_office''' in s_un) = 0 or position('return public._office_put_back(p_removal, ''removal'');' in s_un) = 0
     or position('hint = ''not_office''' in s_un) > position('return public._office_put_back(p_removal, ''removal'');' in s_un)
     or position('public.reinstate_roster_spot(' in s_un) > 0 then
    raise exception 'v5.97 check: office_undo_removal does not check the reason and then hand over to the put-back alone';
  end if;
  if position('if not public.is_commissioner() then' in s_uw) = 0
     or position('if not public.is_commissioner() then' in s_uw) > position('from public.market_waivers w where w.id = p_waiver for update;' in s_uw)
     or position('hint = ''claimed''' in s_uw) = 0 or position('hint = ''cleared''' in s_uw) = 0 or position('hint = ''void''' in s_uw) = 0
     or position('hint = ''void''' in s_uw) > position('update public.market_waivers set status = ''void''' in s_uw)
     or position('update public.market_waivers set status = ''void''' in s_uw) > position('v_out := public._office_put_back(v_rid, ''waiver'');' in s_uw)
     or position('v_out := public._office_put_back(v_rid, ''waiver'');' in s_uw) > position('perform public.log_admin_action(''office_undo_waiver''' in s_uw)
     or position('public.reinstate_roster_spot(' in s_uw) > 0 then
    raise exception 'v5.97 check: office_undo_waiver does not check the commissioner, lock the waiver, refuse a closed one, close it, put back and audit, in that order';
  end if;
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.reinstate_roster_spot(uuid)'::regprocedure) is distinct from '61d7196908e03c359c21887809c14eee'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.market_pool(uuid)'::regprocedure) is distinct from '652fb26cdb3247148a28eeb29d6581e4'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.notify_roster_add()'::regprocedure) is distinct from '58469dec6c937d41a0c9200afff96621' then
    raise exception 'v5.97 check: a function the put-back calls or relies on changed';
  end if;
end $chk$;
