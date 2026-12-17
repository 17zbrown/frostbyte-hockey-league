-- v5.67 (2026-12-16): a commissioner removes a player from their club on the Staff Desk's People page
-- (public.office_remove_player), and undoes it from the same row (public.office_undo_removal).
--
-- Commissioner, 2026-12-16: "Add the ability for commissioners to remove players from the club in the people page of the
-- staff desk." The league office's removal already existed as public.admin_remove_from_roster (the Season 1 site's door,
-- worded for Season 2 by v5.62): it archives the spot as 'removed by the league office', sets the sign-up pending again
-- (so in a season the market runs the player is in the training camp pool, public.market_pool), bells the player and writes
-- the transactions row. It took no club, so a page drawn before a trade would remove the player from the club they had
-- moved to; it took no club lock; and it wrote no audit row. The undo already existed as public.reinstate_roster_spot
-- (spot, origin, salary, squad and jersey from the archive; the contract revived), open to staff and blind to the club's
-- room. The Season 2 site called neither.
--
-- What it does:
--   1. public.office_remove_player(p_profile, p_team), SECURITY DEFINER, commissioners only (42501 otherwise; is_commissioner
--      reads the ban). It takes the club lock first (the one every move that changes a club's spots takes), then refuses
--      a player not on a roster this season (not_rostered), a player on another club now (moved: nothing is removed from a
--      club the player has left), and a seat holder of the club (seat_holder: Rule 2.6, a seat protects its holder's spot,
--      and protect_manager_spot refuses the delete anyway, in words about waivers; the seat is vacated in the club editor
--      first). Then it calls admin_remove_from_roster for the current season and writes the audit row (office_remove_player,
--      with the removal, salary, jersey and origin). The roster triggers do the rest, as for every removal: the stint closes
--      ('removed by the league office'), the contract ends, the player comes off the club's filed lineups for upcoming
--      games (club and player told), the club is told, and a club left under a Season 2 minimum owes a random draw before
--      the movement deadline and is told it is short after it (check_roster_minimums, Rule S2.4). The result names the
--      removal (for the undo), the group and how short the club now is, and whether a draw follows, so the page can say so.
--   2. public.office_undo_removal(p_removal), SECURITY DEFINER, commissioners only. It undoes a removal by the league office
--      while the player is still where the removal put them and the club still has room for them: refused are another kind
--      of removal (not_office: a waiver, a departure, a ban each has its own road back), one already undone (undone), one
--      from an earlier season (season), one the player has since gone past (stale: a later removal), a player on a roster
--      now (rostered), up for bidding tonight (in_bidding), out of the training camp pool (not_in_pool: banned, or the
--      sign-up withdrawn, removed or declined; market_pool decides once the market runs, the pool's own tests of the
--      sign-up and the ban before the draft and in a season with no market) or out of the league Discord (not_in_guild, the
--      assign door's test), and in a season the market runs, a club with no spot (no_spot: a draw or an assignment made
--      since may have taken it), no cap room (over_cap) or no room left to reach the minimums (minimums, the assign door's
--      _market_min_blocked), counting the bids it leads tonight, in market_club_state's numbers.
--      reinstate_roster_spot puts the spot back. The club's notice is this door's ("Back on the roster"): app.roster_notice
--      'batch' quiets notify_roster_add's, which would announce an undone draft pick as "Drafted:" and anyone else as
--      "Signed:". The stint the removal closed is reopened in place of the one the re-inserted spot opened when no game of
--      the club, and none the player played in, came between, so the club's record and the one-game rule (can_move_player,
--      which counts from the open stint's start) read as if the removal had not happened; otherwise the gap stays on record
--      and the new stint starts at the undo. The lineups the removal cleared stay cleared: the club files them again. The
--      result says which (stint reopened or new) and names a replacement drawn meanwhile, who stays.
--   3. public.notify_roster_remove: no generic "Roster move" bell for the league office's removal, which bells the player
--      itself with where they now stand (the training camp pool, or a free agent); the player got both.
--   4. public._market_draw_shortfalls: the Rule S2.4 draw never picks the player whose departure owes it, nor any player
--      the league office removed from that club this season and has not put back. The league office's removal puts them in
--      the training camp pool, and the draw could hand them straight back to the club the office took them from (two
--      removed together would each be drawn for the other's draw: review, 2026-12-17).
--   Grants: EXECUTE on both doors to authenticated (the site's market calls them) and service_role; none to PUBLIC or anon.
--   Nothing else changes: no table, column or policy. The transactions rows are the existing doors' (the removal's and the
--   reinstatement's), so the public feed lists the removal and the undo as it already listed both.
--
-- Written against the definitions read on 2026-12-16 (md5 of prosrc): admin_remove_from_roster
-- 8687aa66b1385085b1d506c870b2324e (sql/2026-12-16-office-removal-pool-v562.sql), reinstate_roster_spot
-- 61d7196908e03c359c21887809c14eee, notify_roster_remove 03ae77f287776f260a8f5de0abc31ca7, _market_draw_shortfalls
-- 0f12b3f16ec82a75869aa8b0c16d7ef6, notify_roster_add 58469dec6c937d41a0c9200afff96621 (its 'batch' return),
-- _roster_tenure_track a1c553987d510d998fbdb18f9856f543 (the stint an insert opens), check_roster_minimums
-- fc9b13e0f3aa66be9a10a0d183e23960 (reads the archived reason, not the setting) and market_club_state
-- 5653dcbbc2ae9160b789b3ce58832042. Each patch is anchored on the full exact text, which must match once.
--
-- REHEARSAL (2026-12-16, main session, one transaction on the live database, rolled back by a closing raise;
-- sql/2026-12-16-office-remove-player-v567.rehearsal.sql). C the commissioner; M a rostered member; P an Avalanche center
-- ($1M, #11) and PB a Bruins left wing ($2.5M), with PB2 a second Bruins forward and PD a Bruins defenseman, none holding
-- a seat; P2 and PP pool players; each call made as that member (the API's role and claims), each pass undone. It passed
-- on its first run, and again on 2026-12-17 on the text before the review. After the review's fixes (the undo's pool,
-- Discord and minimums tests; the draw leaving out every player the office removed from the club) it ran a third time on
-- 2026-12-17, on this final text (the record as applied), with T14 to T18 added: every result below is from that run.
--   B (before the record, admin_remove_from_roster on PB, every other pool forward up for bidding inside the pass): PB got
--      two bells, "Roster move" and "You are in the training camp pool"; the minimums check owed one draw; the draw handed
--      PB straight back to the Bruins (origin market_placed). Both faults this record fixes.
--   T1 M was refused, 42501, "Only a commissioner can remove a player from a club." and "Only a commissioner can undo a
--      removal." T2 anon was refused, 42501 ("permission denied for function office_remove_player", and the same for
--      office_undo_removal: no EXECUTE).
--   T3 C removed P from the Avalanche: ok, short 0, no draw. The spot gone; the archive 'removed by the league office',
--      removed_by C; the sign-up pending with waived_at set; P in the training camp pool; the contract expired; one bell,
--      "You are in the training camp pool"; the club notice "Removed by the league office: P"; the transactions row "waive
--      | League office removed <b>P</b> from Avalanche; they are now in the training camp pool (Rule S2.5)"; the audit row
--      office_remove_player on the spot, actor C; the stint closed as 'removed by the league office'; no draw owed;
--      app.roster_reason cleared.
--   T3b C undid it: ok, stint reopened, no replacement drawn. The spot back with the same salary, position, origin and
--      jersey (#11), active, on the active roster; the same contract active on the Avalanche at the same salary, the only
--      active one; the sign-up assigned, waived_at cleared; the archive reinstated; the same stint open again, on the new
--      spot, no stint added; the bells "Added to a roster" and T3's, nothing else; the club notice "Back on the roster: P
--      (C)", "P is back on the roster: the league office undid their removal, and their $1M contract runs as before
--      (#11).", and no "Drafted:" or "Signed:"; the transactions rows "sign | League office reinstated <b>P</b> to COL (C
--      #11)" and T3's; the audit rows office_remove_player and roster_spot_reinstated, both actor C; can_move_player as
--      before; P out of the pool; app.roster_notice cleared. T3c undoing it again: refused, undone.
--   T4 P from the Bruins: refused, moved. T5 a seat holder: refused, seat_holder. T6 a pool player: refused, not_rostered.
--   T7 C removed PB through the door: short 1, draw true, one draw owed; with every other pool forward up for bidding, the
--      draw made none (0), PB stayed in the pool and the owed draw stayed open, alerted. C undid the removal (stint
--      reopened); the next draw lapsed the owed draw, "The club is back at the minimum."; the Bruins at six forwards.
--   T8 P2 assigned to the Avalanche after P's removal: the undo refused, no_spot, "The Avalanche roster is full (15 of 15),
--      so P cannot go back on it. A player drawn or assigned since the removal may have taken the spot."
--   T9 the removal moved two hours back and an Avalanche game an hour back: the undo opened a new stint (joined as
--      assigned, on the new spot, starting at the undo, after the removal and the game) and left the old one closed.
--   T10 a removal for another reason: refused, not_office. T13 an office removal from an earlier season: refused, season.
--   T11 P assigned to the Bruins after the removal: the undo refused, rostered; P removed from the Bruins: the undo of the
--      first removal refused, stale.
--   T12 the season's cap set to the Avalanche's payroll plus P's salary less one dollar: refused, over_cap, "Putting P back
--      at $1M would put the Avalanche over the $29.25M cap: the club has $1M of room." (the league's money format rounds
--      $999,999 to $1M).
--   T14 C removed PB and PB2 together: short 2, both in the pool, two draws owed; with every other pool forward up for
--      bidding, the draw made none (0), each draw leaving out the other removed forward as well as its own; neither was
--      back, and both owed draws stayed open, alerted.
--   T15 P banned after the removal (the ban kept by app.role_grant, its announcement skipped by app.quiet_expulsion): the
--      undo refused, not_in_pool. T16 P's sign-up deleted: refused, not_in_pool. T17 P out of the league Discord
--      (in_guild false, not present, the sign-up kept): refused, not_in_guild.
--   T18 PD and then PB removed, and the season's roster limit set to 12 (the Bruins at 11: one open spot, a forward
--      short): the undo of PD refused, minimums, "Putting PD back would leave the Bruins no room to reach the Season 2
--      roster minimums of 6 forwards, 4 defensemen and 1 goaltender: the club's open spot is needed for the group it is
--      short in."; the undo of PB done.
--   Result, 2026-12-17 (third run): REHEARSAL OK (rolled back), B and every tag as above (the raw result names members,
--   so it is summarized here, not quoted). Read afterward: no door, both patched functions at their old md5, the roster
--   limit 15 and the cap $32M, the Avalanche at 15 and the Bruins at 13, no draw owed, no removal or transactions row
--   written.
--   Applied as migration v566_office_remove_player on 2026-12-17: its self-checks passed, and the doors' live bodies match
--   this file byte for byte (md5 6f47a0854ae55f31b0b3a9c127b0432e and 34f4f5f53e2b461f5a9739c54a47f29f);
--   tools/sql/grant-audit.sql returned zero rows.
-- Numbering: built as v5.66, ships as v5.67 (a parallel release shipped v5.66 first). The text below is as rehearsed and
-- applied, so its comments and errors say v5.66, and the migration keeps the name v566_office_remove_player.

do $pre$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.admin_remove_from_roster(uuid,uuid)'::regprocedure) is distinct from '8687aa66b1385085b1d506c870b2324e'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.reinstate_roster_spot(uuid)'::regprocedure) is distinct from '61d7196908e03c359c21887809c14eee'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.notify_roster_remove()'::regprocedure) is distinct from '03ae77f287776f260a8f5de0abc31ca7'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public._market_draw_shortfalls(uuid)'::regprocedure) is distinct from '0f12b3f16ec82a75869aa8b0c16d7ef6'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.notify_roster_add()'::regprocedure) is distinct from '58469dec6c937d41a0c9200afff96621'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public._roster_tenure_track()'::regprocedure) is distinct from 'a1c553987d510d998fbdb18f9856f543'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.check_roster_minimums()'::regprocedure) is distinct from 'fc9b13e0f3aa66be9a10a0d183e23960'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.market_club_state(uuid)'::regprocedure) is distinct from '5653dcbbc2ae9160b789b3ce58832042' then
    raise exception 'v5.66 office removal: a function this record calls, patches or relies on is not the definition it was written against (re-read them)';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname in ('office_remove_player', 'office_undo_removal')) then
    raise exception 'v5.66 office removal: office_remove_player or office_undo_removal already exists';
  end if;
end $pre$;

create function public.office_remove_player(p_profile uuid, p_team uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
/* v5.66 (commissioner, 2026-12-16: "Add the ability for commissioners to remove players from the club in the people page of
   the staff desk."): a commissioner takes a player off a club's roster for the current season. The removal is the league
   office's door, public.admin_remove_from_roster (archived as 'removed by the league office'; the sign-up pending again, so
   in a market season the player is in the training camp pool; the bell; the transactions row). This door names the club,
   so a stale page never removes a player from a club they have left, refuses a seat holder (Rule 2.6), takes the club lock
   first, and writes the audit row. The roster triggers do the rest, as for every removal, including the Rule S2.4 draw a
   club left under a minimum is owed (check_roster_minimums, at commit); the result says whether one follows. */
declare v_season uuid; v_club text; v_name text; v_spot public.roster_spots; v_other text; v_seat text; v_removal uuid;
        v_grp text; v_short int := 0;
begin
  if not public.is_commissioner() then
    raise exception 'Only a commissioner can remove a player from a club.' using errcode = '42501';
  end if;
  if p_profile is null or p_team is null then raise exception 'Choose the player and the club.' using errcode = '22023'; end if;
  v_season := public.current_season_id();
  if v_season is null then raise exception 'There is no current season to remove a player from.' using errcode = 'P0002'; end if;
  select t.name into v_club from public.teams t where t.id = p_team;
  if v_club is null then raise exception 'That club does not exist.' using errcode = 'P0002'; end if;
  perform public._market_club_lock(p_team);
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'This player') into v_name from public.profiles p where p.id = p_profile;
  v_name := coalesce(v_name, 'This player');

  select rs.* into v_spot from public.roster_spots rs where rs.season_id = v_season and rs.profile_id = p_profile;
  if v_spot.id is null then
    raise exception '% is not on a roster this season. Nothing was removed.', v_name
      using errcode = 'check_violation', hint = 'not_rostered';
  end if;
  if v_spot.team_id <> p_team then
    select t.name into v_other from public.teams t where t.id = v_spot.team_id;
    raise exception '% is no longer on the % roster: they are on the % now. Nothing was removed.', v_name, v_club, coalesce(v_other, 'another club')
      using errcode = 'check_violation', hint = 'moved';
  end if;
  /* protect_manager_spot's own test of a seat: the club's Owner, GM or AGM */
  select case when t.owner_profile_id = p_profile then 'Owner' when t.gm_profile_id = p_profile then 'GM'
              when t.agm_profile_id = p_profile then 'AGM' end
    into v_seat from public.teams t where t.id = p_team;
  if v_seat is not null then
    raise exception '% holds the % seat of the %, and the seat protects their roster spot (Rule 2.6). Take them out of the seat in the club editor first. Nothing was removed.',
      v_name, v_seat, v_club using errcode = 'check_violation', hint = 'seat_holder';
  end if;

  perform public.admin_remove_from_roster(p_profile, v_season);
  /* admin_remove_from_roster leaves the reason set; the archive has it (check_roster_minimums reads the archive at commit) */
  perform set_config('app.roster_reason', '', true);
  select r.id into v_removal from public.roster_spot_removals r
   where r.spot_id = v_spot.id and r.reason = 'removed by the league office' and r.reinstated_at is null
   order by r.removed_at desc limit 1;
  if v_removal is null then raise exception 'The removal of % was not archived, so nothing was removed.', v_name; end if;

  /* what check_roster_minimums will find at commit, read now with its own tests: an active spot, a season the market runs,
     after the draft, a group left short */
  v_grp := public.pos_group(v_spot.position);
  if v_spot.status = 'active' and public.market_on(v_season) and public._market_draft_done(v_season) then
    v_short := greatest(coalesce((public.roster_min_gap(v_season, p_team, null, null)->>v_grp)::int, 0), 0);
  end if;

  perform public.log_admin_action('office_remove_player', 'roster_spot', v_spot.id::text,
    jsonb_build_object('season_id', v_season, 'team_id', p_team, 'profile_id', p_profile, 'removal_id', v_removal,
                       'position', v_spot.position, 'salary', v_spot.salary, 'jersey', v_spot.jersey_number, 'origin', v_spot.origin));
  return jsonb_build_object('ok', true, 'removal_id', v_removal, 'spot_id', v_spot.id, 'team_id', p_team, 'profile_id', p_profile,
    'position', v_spot.position, 'salary', v_spot.salary, 'jersey', v_spot.jersey_number, 'group', v_grp, 'short', v_short,
    'draw', v_short > 0 and not public.moves_locked(v_season));
end $function$;

revoke all on function public.office_remove_player(uuid, uuid) from public, anon, authenticated;
grant execute on function public.office_remove_player(uuid, uuid) to authenticated, service_role;

create function public.office_undo_removal(p_removal uuid)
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
   cleared stay cleared. */
declare r public.roster_spot_removals; v_season uuid; v_name text; v_club text; v_other text; v_st jsonb; v_led int;
        v_old public.roster_tenures; v_spot public.roster_spots; v_n int; v_drawn text; v_rules jsonb;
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
  if r.reinstated_at is not null then
    raise exception 'The removal of % has already been undone.', v_name using errcode = 'check_violation', hint = 'undone';
  end if;
  v_season := public.current_season_id();
  if r.season_id is distinct from v_season then
    raise exception 'The removal of % was in an earlier season, so it cannot be undone.', v_name
      using errcode = 'check_violation', hint = 'season';
  end if;
  perform public._market_club_lock(r.team_id);
  /* a later removal of the player this season: one removed later, or of a spot made at or after this removal (two removals
     in one transaction share their removed_at) */
  if exists (select 1 from public.roster_spot_removals x where x.season_id = r.season_id and x.profile_id = r.profile_id and x.id <> r.id
              and (x.removed_at > r.removed_at or x.spot_created_at >= r.removed_at)) then
    raise exception '% has been on and off a roster again since this removal, so it cannot be undone.', v_name
      using errcode = 'check_violation', hint = 'stale';
  end if;
  select t.name into v_other from public.roster_spots rs join public.teams t on t.id = rs.team_id
   where rs.season_id = r.season_id and rs.profile_id = r.profile_id;
  if v_other is not null then
    raise exception '% is on the % roster now, so the removal cannot be undone.', v_name, v_other
      using errcode = 'check_violation', hint = 'rostered';
  end if;
  if exists (select 1 from public.market_lots ml where ml.season_id = r.season_id and ml.profile_id = r.profile_id and ml.state in ('open', 'running')) then
    raise exception '% is up for bidding tonight. Undo the removal after their bidding closes.', v_name
      using errcode = 'check_violation', hint = 'in_bidding';
  end if;
  /* still where the removal put them (Rule S2.4: "while the player remains in the training camp pool"), read with
     market_pool, the one definition, once the market runs; before the season's draft (market_pool answers nothing then)
     and in a season with no market, read with the pool's own tests of the sign-up and the ban. Without it the undo would
     put back a banned player, or one with no sign-up, on a live contract (review, 2026-12-17) */
  if public.market_on(r.season_id) and public._market_draft_done(r.season_id) then
    if not exists (select 1 from public.market_pool(r.season_id) mp where mp.profile_id = r.profile_id) then
      raise exception '% is no longer in the training camp pool: their sign-up was withdrawn, removed or declined, or they were banned. The removal cannot be undone.', v_name
        using errcode = 'check_violation', hint = 'not_in_pool';
    end if;
  elsif not exists (select 1 from public.season_registrations sr join public.profiles p on p.id = sr.profile_id
                     where sr.season_id = r.season_id and sr.profile_id = r.profile_id and sr.status <> 'declined' and not coalesce(p.banned, false)) then
    raise exception '% no longer has a sign-up for this season: it was withdrawn, removed or declined, or they were banned. The removal cannot be undone.', v_name
      using errcode = 'check_violation', hint = 'not_in_pool';
  end if;
  /* office_assign_player's own test, read the way the draw and sweep_roster_departures read it: a member out of the Discord
     comes off the roster within a day, and that removal would owe the club a second draw */
  if exists (select 1 from public.profiles p where p.id = r.profile_id and p.in_guild is false
              and not exists (select 1 from public.guild_members g where g.profile_id = p.id and g.present)) then
    raise exception '% is not in the league Discord. A member who has left it comes off their roster within a day, so undo the removal once they rejoin.',
      v_name using errcode = 'check_violation', hint = 'not_in_guild';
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
        || '), so ' || v_name || ' cannot go back on it. A player drawn or assigned since the removal may have taken the spot.'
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
     and t.left_at is not null and t.left_how = 'removed by the league office'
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
    if v_n <> 1 then raise exception 'The stint the removal of % closed could not be reopened.', v_name; end if;
  else
    v_old := null;
  end if;

  perform public.club_notify(r.team_id, 'sign', 'Back on the roster: ' || v_name || ' (' || public._pos_word(v_spot.position) || ')',
    v_name || ' is back on the roster: the league office undid their removal, and their ' || public._money(v_spot.salary)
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

revoke all on function public.office_undo_removal(uuid) from public, anon, authenticated;
grant execute on function public.office_undo_removal(uuid) to authenticated, service_role;

-- notify_roster_remove: no second bell for the league office's removal
do $patch$
declare
  v_old1 text := $o$  perform public.create_notification(old.profile_id, 'waive', 'Roster move',$o$;
  v_new1 text := $n$  /* v5.66: the league office's removal (admin_remove_from_roster) bells the player itself with where they now stand (the
     training camp pool, or a free agent), so this generic bell would be a second one for the same move */
  if coalesce(current_setting('app.roster_reason', true), '') <> 'removed by the league office' then
  perform public.create_notification(old.profile_id, 'waive', 'Roster move',$n$;
  v_old2 text := $o$         else 'You were released from '||coalesce(tn,'a club')||'.' end, null, null);   -- v4.58: Season 2 waiver bell$o$;
  v_new2 text := $n$         else 'You were released from '||coalesce(tn,'a club')||'.' end, null, null);   -- v4.58: Season 2 waiver bell
  end if;$n$;
  d text := pg_get_functiondef('public.notify_roster_remove()'::regprocedure); n int;
begin
  n := (length(d) - length(replace(d, v_old1, ''))) / length(v_old1);
  if n <> 1 then raise exception 'v5.66 office removal: the notify_roster_remove bell anchor matched % times', n; end if;
  n := (length(d) - length(replace(d, v_old2, ''))) / length(v_old2);
  if n <> 1 then raise exception 'v5.66 office removal: the notify_roster_remove bell end anchor matched % times', n; end if;
  d := replace(replace(d, v_old1, v_new1), v_old2, v_new2);
  if position(v_new1 in d) = 0 or position(v_new2 in d) = 0 then raise exception 'v5.66 office removal: the notify_roster_remove patch did not take'; end if;
  execute d;
end $patch$;

-- _market_draw_shortfalls: never draw for a club a player the league office removed from it
do $patch$
declare
  v_old text := $o$       where mp.pos_group = r.pos_group and not mp.suspended
$o$;
  v_new text := $n$       where mp.pos_group = r.pos_group and not mp.suspended
         /* v5.66: never the player whose departure owes the draw, and never a player the league office removed from this
            club this season: the office's removal puts them in the training camp pool, and the draw would hand them
            straight back to the club it took them from, whichever departure owes the draw (two removed together, or one
            removed earlier without a draw owed) */
         and mp.profile_id is distinct from r.departed_profile_id
         and not exists (select 1 from public.roster_spot_removals x where x.season_id = p_season and x.team_id = r.team_id
                           and x.profile_id = mp.profile_id and x.reason = 'removed by the league office' and x.reinstated_at is null)
$n$;
  d text := pg_get_functiondef('public._market_draw_shortfalls(uuid)'::regprocedure); n int;
begin
  n := (length(d) - length(replace(d, v_old, ''))) / length(v_old);
  if n <> 1 then raise exception 'v5.66 office removal: the _market_draw_shortfalls anchor matched % times', n; end if;
  d := replace(d, v_old, v_new);
  if position(v_new in d) = 0 then raise exception 'v5.66 office removal: the _market_draw_shortfalls patch did not take'; end if;
  execute d;
end $patch$;

-- self-checks: each must hold, or the migration fails and nothing is applied
do $chk$
declare
  f_rm regprocedure := 'public.office_remove_player(uuid,uuid)'::regprocedure;
  f_un regprocedure := 'public.office_undo_removal(uuid)'::regprocedure;
  s_rm text := (select p.prosrc from pg_proc p where p.oid = 'public.office_remove_player(uuid,uuid)'::regprocedure);
  s_un text := (select p.prosrc from pg_proc p where p.oid = 'public.office_undo_removal(uuid)'::regprocedure);
  s_nr text := (select p.prosrc from pg_proc p where p.oid = 'public.notify_roster_remove()'::regprocedure);
  s_dr text := (select p.prosrc from pg_proc p where p.oid = 'public._market_draw_shortfalls(uuid)'::regprocedure);
  f regprocedure; guard text := 'if coalesce(current_setting(''app.roster_reason'', true), '''') <> ''removed by the league office'' then';
  excl text := 'and mp.profile_id is distinct from r.departed_profile_id';
  excl2 text := 'and x.profile_id = mp.profile_id and x.reason = ''removed by the league office'' and x.reinstated_at is null)';
  pool text := 'from public.market_pool(r.season_id) mp where mp.profile_id = r.profile_id';
  minb text := 'public._market_min_blocked(r.season_id, r.team_id, public.pos_group(r.position))';
  rein text := 'perform public.reinstate_roster_spot(p_removal);';
begin
  foreach f in array array[f_rm, f_un] loop
    if exists (select 1 from pg_proc p where p.oid = f and (not p.prosecdef or p.proconfig is distinct from array['search_path=""'])) then
      raise exception 'v5.66 check: % is not a DEFINER with an empty search_path', f;
    end if;
    if not has_function_privilege('authenticated', f, 'execute') or not has_function_privilege('service_role', f, 'execute')
       or has_function_privilege('anon', f, 'execute')
       or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = f and a.grantee = 0) then
      raise exception 'v5.66 check: %''s grants (authenticated and service_role only)', f;
    end if;
  end loop;
  if position('if not public.is_commissioner() then' in s_rm) = 0
     or position('if not public.is_commissioner() then' in s_rm) > position('perform public._market_club_lock(p_team);' in s_rm)
     or position('perform public._market_club_lock(p_team);' in s_rm) > position('from public.roster_spots rs where rs.season_id = v_season and rs.profile_id = p_profile' in s_rm)
     or position('from public.roster_spots rs where rs.season_id = v_season and rs.profile_id = p_profile' in s_rm) > position('perform public.admin_remove_from_roster(p_profile, v_season);' in s_rm)
     or position('public.log_admin_action(''office_remove_player''' in s_rm) = 0 then
    raise exception 'v5.66 check: office_remove_player does not check the commissioner, lock, read the spot and then remove, with its audit row';
  end if;
  if position('if not public.is_commissioner() then' in s_un) = 0 or position('perform public._market_club_lock(r.team_id);' in s_un) = 0
     or position('perform set_config(''app.roster_notice'', ''batch'', true);' in s_un) = 0
     or position('if not public.is_commissioner() then' in s_un) > position('from public.roster_spot_removals x where x.id = p_removal' in s_un)
     or position('perform public._market_club_lock(r.team_id);' in s_un) > position('from public.roster_spots rs join public.teams t on t.id = rs.team_id' in s_un)
     or position('perform public._market_club_lock(r.team_id);' in s_un) > position('public.market_club_state(r.team_id)' in s_un)
     or position('perform set_config(''app.roster_notice'', ''batch'', true);' in s_un) > position('perform public.reinstate_roster_spot(p_removal);' in s_un)
     or position('perform public.reinstate_roster_spot(p_removal);' in s_un) > position('perform set_config(''app.roster_notice'', '''', true);' in s_un)
     or (length(s_un) - length(replace(s_un, 'public.reinstate_roster_spot(', ''))) / length('public.reinstate_roster_spot(') <> 1 then
    raise exception 'v5.66 check: office_undo_removal does not check the commissioner, lock before its reads, and quiet notify_roster_add around one reinstatement';
  end if;
  if position(pool in s_un) = 0 or position('hint = ''not_in_guild''' in s_un) = 0 or position(minb in s_un) = 0
     or position('perform public._market_club_lock(r.team_id);' in s_un) > position(pool in s_un)
     or position(pool in s_un) > position(rein in s_un) or position('hint = ''not_in_guild''' in s_un) > position(rein in s_un)
     or position(minb in s_un) > position(rein in s_un) then
    raise exception 'v5.66 check: office_undo_removal does not test the pool, the Discord and the minimums after the lock and before the reinstatement';
  end if;
  if (length(s_nr) - length(replace(s_nr, guard, ''))) / length(guard) <> 1
     or position(guard in s_nr) > position('perform public.create_notification(old.profile_id, ''waive'', ''Roster move'',' in s_nr) then
    raise exception 'v5.66 check: notify_roster_remove does not guard the generic bell once, before it';
  end if;
  if (length(s_dr) - length(replace(s_dr, excl, ''))) / length(excl) <> 1
     or position('from public.market_pool(p_season) mp' in s_dr) > position(excl in s_dr)
     or position(excl in s_dr) > position('order by random() limit 1' in s_dr)
     or (length(s_dr) - length(replace(s_dr, excl2, ''))) / length(excl2) <> 1
     or position(excl in s_dr) > position(excl2 in s_dr) or position(excl2 in s_dr) > position('order by random() limit 1' in s_dr) then
    raise exception 'v5.66 check: _market_draw_shortfalls does not leave out the departed player and the office''s removals from the club, once each, inside the pick';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.roster_spots'::regclass and t.tgfoid = 'public.notify_roster_remove()'::regprocedure and t.tgenabled = 'O') then
    raise exception 'v5.66 check: notify_roster_remove''s trigger is missing or disabled';
  end if;
  if exists (select 1 from pg_proc p where p.oid = 'public.notify_roster_remove()'::regprocedure and (not p.prosecdef or p.proconfig is distinct from array['search_path=public']))
     or exists (select 1 from pg_proc p where p.oid = 'public._market_draw_shortfalls(uuid)'::regprocedure and (not p.prosecdef or p.proconfig is distinct from array['search_path=""']))
     or has_function_privilege('authenticated', 'public._market_draw_shortfalls(uuid)'::regprocedure, 'execute')
     or has_function_privilege('anon', 'public._market_draw_shortfalls(uuid)'::regprocedure, 'execute') then
    raise exception 'v5.66 check: a patched function''s security, search_path or grants changed';
  end if;
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.admin_remove_from_roster(uuid,uuid)'::regprocedure) is distinct from '8687aa66b1385085b1d506c870b2324e'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.reinstate_roster_spot(uuid)'::regprocedure) is distinct from '61d7196908e03c359c21887809c14eee'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.notify_roster_add()'::regprocedure) is distinct from '58469dec6c937d41a0c9200afff96621'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public._roster_tenure_track()'::regprocedure) is distinct from 'a1c553987d510d998fbdb18f9856f543' then
    raise exception 'v5.66 check: a function the doors call or rely on changed';
  end if;
end $chk$;
