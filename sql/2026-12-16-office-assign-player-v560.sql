-- v5.60 (2026-12-16): a commissioner assigns a training camp pool player to a club (public.office_assign_player), and the
-- club's notice says so.
--
-- Commissioner, 2026-12-16 (the Staff Desk's People pane, Camp filter): "Add all training camp/free agent players to this
-- list ... another column should be an assign button where only commissioners can assign the player to a specific team".
-- Season 2 had no door for it: sign_free_agent refuses in a market season (commissioners included), move_player only moves
-- a spot that exists and is service role only, the random placements (_assign_reg_random, the post-draft fill, the Rule
-- S2.4 draw) choose the player themselves, and market_claim places only a player on an open waiver. A commissioner's raw
-- INSERT on roster_spots still passes RLS, but it is three writes with no lock, no market checks, no sign-up update and no
-- audit row (the Season 1 site did it that way); this door is the one way the site assigns.
--
-- What it does:
--   1. public.office_assign_player(p_profile, p_team), SECURITY DEFINER, commissioners only (42501 otherwise). The player
--      must be in the training camp pool (public.market_pool, the one definition: a sign-up not declined, not banned, on no
--      roster this season, not on an open waiver); a refusal says why a player is not (on a roster, on waivers, no sign-up).
--      The player joins the club at the league minimum (season_rules mk.bid_open, the price of every league placement in
--      Season 2: the post-draft fill and the Rule S2.4 draw), at the position they signed up for, on the active roster,
--      origin 'assigned' (league_tenures buckets it as placed, as before). apply_contract_on_roster writes the contract to
--      the end of the season, as on every Season 2 placement. The sign-up is marked assigned (app.role_grant, row count
--      asserted), a transactions row goes to the public feed, the player is told by DM (_market_dm) and a bell
--      (notify_roster_add), and the assignment is written to admin_audit.
--   2. What binds the assignment, each counting the bids the club leads tonight, in market_club_state's numbers (the room
--      the Assign sheet shows the commissioner): a roster spot under the roster limit, room under the salary cap for the
--      salary, and the 6/4/1 minimums of Rule S2.4 (_market_min_blocked, the one test the bid and the claim share).
--      Rule 2.6 keeps the roster limits on the office ("Open" in the 2026-10-21 ruling; not changed here), and
--      guard_roster_cap (Q52) and place_new_roster_spot stay the final authority on the insert. Also refused: a player up
--      for bidding tonight (an open or running lot: the assignment would take them out from under the clubs bidding, the
--      Rule S2.4 draw's own rule) and a member out of the league Discord (sweep_roster_departures would take them off the
--      roster within a day and owe the club a draw), each in words the sheet shows.
--   3. What does not bind it. Commissioner, 2026-10-21: "Commissioners may move remove or edit any player at any time." So
--      the movement deadline does not close it (market_claim lets the office claim after it too), and a suspended pool
--      player may be assigned (block_suspended_roster lets a commissioner through, as market_claim does); the suspension
--      still keeps them out of every lineup until it is served. A player who accepted a club's request for a game tonight
--      may be assigned too: market_tick's pool sweep closes that request before puck drop, takes the guest off that club's
--      sheet and tells the club and the player (the Assign sheet warns the commissioner first).
--   4. public.notify_roster_add: a new first branch for the door's insert, read from app.office_assign, which the door sets
--      to the player's id for its one insert and clears after it. Before this, origin 'assigned' fell through to the
--      "Signed:" notice (a Season 1 contract line) or, for a player the club drafted, a false "Drafted:" notice.
--   Grants: EXECUTE to authenticated (the site's S2.write calls it) and service_role; none to PUBLIC or anon. Nothing else
--   changes: no table, column or policy, and no other door's words.
--
-- Written against the definitions read on 2026-12-16 (md5 of prosrc): notify_roster_add c07c90f53ed5953b4b59cd89020d4aef,
-- market_pool 652fb26cdb3247148a28eeb29d6581e4 (sql/2026-11-24-s2-waivers-v458.sql) and market_club_state
-- 5653dcbbc2ae9160b789b3ce58832042. The notify_roster_add patch is anchored on the full exact text, which must match once.
--
-- REHEARSAL (2026-12-16, main session, one transaction on the live database, rolled back by a closing raise;
-- sql/2026-12-16-office-assign-player-v560.rehearsal.sql). C the commissioner; M a rostered member; P (a left defenseman in
-- the Discord) and P2 pool players; each call made as that member (the API's role and claims), each pass undone. Before the
-- record the door did not exist. After it (the record's self-checks passed):
--   T1 M was refused, 42501, "Only a commissioner can assign a player from the training camp pool."
--   T2 anon was refused, 42501 ("permission denied for function office_assign_player": no EXECUTE).
--   T3 C assigned P to the Bruins: ok, jersey 6, salary 750000. The spot: origin assigned, $0.75M, the active roster, at LD
--      (P's sign-up position); the sign-up assigned; the contract $0.75M on the Bruins for Season 2 alone; the stint opened
--      as assigned; the Bruins at 14; P out of the pool; app.office_assign cleared. The club notice: "Assigned by the league
--      office: P (LD) | P was assigned to the club from the training camp pool by the league office, and joins the roster
--      at $0.75M to the end of the season (#6)." The transactions row: "placed | Bruins received <b>P</b> from the training
--      camp pool, assigned by the league office at $0.75M to the end of the season." The DM: "The league office assigned
--      you from the training camp pool to the Bruins at $0.75M, on a contract to the end of the season." The bell: "Added
--      to a roster". The audit row: office_assign_player on the spot, actor C.
--   T4 C assigning P again, to the Mammoth: refused, "P is already on the Bruins roster."
--   T5 P2 to the Blackhawks: refused, "The Blackhawks roster is full (15 of 15). The club must waive a player first."
--   T6 the cap set to the Bruins' payroll plus $500,000: refused, "Assigning P2 at $0.75M would put the Bruins over the $24M
--      cap: the club has $0.5M of room."
--   T7 not reached: guard_profile_role kept P2's in_guild (t7_marked false), so the pass assigned P2, as it would any member
--      in the Discord (rolled back with the rest).
--   T8 (run after the record was applied, the same day, as its own transaction rolled back by a closing raise; the script is
--      in the rehearsal file's header): the season's movement lock forced on inside the pass (seasons.moves_lock_override
--      'locked': moves_locked false before, true after); C assigned P to the Bruins: ok, jersey 6, salary 750000, one active
--      spot as assigned. The movement deadline does not bind a commissioner's assignment (Rule S2.4), and no roster trigger
--      gates a new spot on it.
--   T9 (run after the record was applied, the same day, as its own transaction rolled back by a closing raise; the script is
--      in the rehearsal file's header): the three refusals the first pass did not reach. T9a P2 marked out of the league
--      Discord under app.role_grant, which guard_profile_role honors (t9a_marked true): refused, 23514, hint not_in_guild,
--      "P2 is not in the league Discord. A member who has left it comes off their roster within a day, so assign them once
--      they rejoin." T9b a bidding night made inside the pass with P's lot open: refused, hint in_bidding, "P is up for
--      bidding tonight. Assign them after their bidding closes." T9c two of the Bruins' forwards listed as defensemen inside
--      the pass (roster_min_gap with one more defenseman: forwards short 0 before, 2 after, one spot open; market_club_state:
--      two spots free and room for the salary): a defenseman from the pool refused, hint minimums, "Assigning PD would
--      leave the Bruins no room to reach the Season 2 roster minimums of 6 forwards, 4 defensemen and 1 goaltender. Assign
--      a player of the group the club is short instead." Read after: no bidding night or lot for the season, the Bruins at
--      six forwards, the pool at 22.
--   A first run failed only on its own expected words: it expected $750,000 where the league's money format (_money)
--   writes $0.75M. Rehearsed under the label v5.59; relabeled v5.60 (comments and check messages only) once v5.59 shipped
--   in parallel.
--
-- Applied as migration v560_office_assign_player (2026-12-16 17:38:00 UTC; the pre-check, the door, the patch and the
-- self-checks below, which passed). tools/sql/grant-audit.sql returned zero rows, run after node tools/sql/client-rpcs.cjs
-- --write had added office_assign_player, and the market's other dbAct doors, to its check 4b. md5 of prosrc after:
-- office_assign_player c88ce9d490112d6856932494a8f26c1d, notify_roster_add 58469dec6c937d41a0c9200afff96621.

do $pre$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.notify_roster_add()'::regprocedure) is distinct from 'c07c90f53ed5953b4b59cd89020d4aef'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.market_pool(uuid)'::regprocedure) is distinct from '652fb26cdb3247148a28eeb29d6581e4'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.market_club_state(uuid)'::regprocedure) is distinct from '5653dcbbc2ae9160b789b3ce58832042' then
    raise exception 'v5.60 office assign: notify_roster_add, market_pool or market_club_state is not the definition this record was written against (re-read them)';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'office_assign_player') then
    raise exception 'v5.60 office assign: public.office_assign_player already exists';
  end if;
end $pre$;

create function public.office_assign_player(p_profile uuid, p_team uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
/* v5.60 (commissioner, 2026-12-16: "an assign button where only commissioners can assign the player to a specific team"):
   a commissioner places a training camp pool player (public.market_pool, the one definition) on a club at the league
   minimum (season_rules mk.bid_open), at the position they signed up for, on a contract to the end of the season (Rule
   S2.4). Binding, counting the bids the club leads tonight: a roster spot, room under the cap, the 6/4/1 minimums (Rule 2.6
   keeps the roster limits on the office). Refused: a player up for bidding tonight, a member out of the league Discord.
   Not binding (commissioner, 2026-10-21: "Commissioners may move remove or edit any player at any time"): the movement
   deadline and a running suspension. Races: the club lock first, so every spot and cap read here is after any claim, bid,
   draw or trade holding it has committed; two moves placing the same player meet roster_spots' (season_id, profile_id) key,
   and the second is told the player was just placed. guard_roster_cap and place_new_roster_spot stay the final authority. */
declare v_season uuid; v_rules jsonb; v_price bigint; v_mp record; v_st jsonb; v_led int; v_name text; v_clean text;
        v_club text; v_spot uuid; v_sal bigint; v_jersey int; v_n int; v_con text;
begin
  if not public.is_commissioner() then
    raise exception 'Only a commissioner can assign a player from the training camp pool.' using errcode = '42501';
  end if;
  if p_profile is null or p_team is null then raise exception 'Choose the player and the club.' using errcode = '22023'; end if;
  v_season := public._market_ctx(p_team, 'freeagents');
  /* the post-draft fill for skipped picks draws from this pool first, as claims wait for it (market_claim) */
  if not exists (select 1 from public.app_config c where c.key = 'postdraft_done_' || v_season::text) then
    raise exception 'The post-draft fill for skipped picks runs first. Assignments open as soon as it has run.'
      using errcode = 'check_violation', hint = 'fill_pending';
  end if;
  select t.name into v_club from public.teams t where t.id = p_team;
  if v_club is null then raise exception 'That club does not exist.' using errcode = 'P0002'; end if;
  perform public._market_club_lock(p_team);
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'This player') into v_name from public.profiles p where p.id = p_profile;
  v_name := coalesce(v_name, 'This player');

  select mp.profile_id, mp.position, mp.pos_group into v_mp from public.market_pool(v_season) mp where mp.profile_id = p_profile;
  if v_mp.profile_id is null then
    select t.name into v_clean from public.roster_spots rs join public.teams t on t.id = rs.team_id
     where rs.season_id = v_season and rs.profile_id = p_profile;
    if v_clean is not null then
      raise exception '% is already on the % roster.', v_name, v_clean using errcode = 'check_violation', hint = 'rostered';
    end if;
    if exists (select 1 from public.market_waivers w where w.season_id = v_season and w.profile_id = p_profile and w.status = 'open') then
      raise exception '% is on waivers, so they join the training camp pool only if no club claims them. A commissioner can claim them for a club from the waiver list instead.',
        v_name using errcode = 'check_violation', hint = 'on_waivers';
    end if;
    raise exception '% is not in the training camp pool: they have no sign-up for this season, or are banned.', v_name
      using errcode = 'check_violation', hint = 'not_in_pool';
  end if;
  /* the Rule S2.4 draw's own rule: never a player the clubs are bidding on tonight */
  if exists (select 1 from public.market_lots ml where ml.season_id = v_season and ml.profile_id = p_profile and ml.state in ('open', 'running')) then
    raise exception '% is up for bidding tonight. Assign them after their bidding closes.', v_name
      using errcode = 'check_violation', hint = 'in_bidding';
  end if;
  /* read the way the draw and sweep_roster_departures read it: a member out of the Discord comes off the roster within a
     day, and that removal would owe the club a draw */
  if exists (select 1 from public.profiles p where p.id = p_profile and p.in_guild is false
              and not exists (select 1 from public.guild_members g where g.profile_id = p.id and g.present)) then
    raise exception '% is not in the league Discord. A member who has left it comes off their roster within a day, so assign them once they rejoin.',
      v_name using errcode = 'check_violation', hint = 'not_in_guild';
  end if;

  v_rules := public.season_rules(v_season);
  v_price := (v_rules->'mk'->>'bid_open')::bigint;
  if v_price is null then raise exception 'The Season 2 rules carry no opening price (season_rules mk.bid_open).'; end if;
  /* the room the Assign sheet shows: free_spots and free_room count the bids the club leads tonight (commissioners read them) */
  v_st := public.market_club_state(p_team);
  if v_st->'free_spots' is null or v_st->'free_room' is null then
    raise exception 'The club''s room could not be read (market_club_state gave no free_spots or free_room).';
  end if;
  v_led := jsonb_array_length(coalesce(v_st->'leading', '[]'::jsonb));
  if (v_st->>'free_spots')::int < 1 then
    raise exception '%', 'The ' || v_club || ' roster is full (' || ((v_st->>'active')::int + v_led) || ' of ' || (v_st->>'limit')
      || case when v_led > 0 then ', counting the ' || v_led || ' bid' || case when v_led = 1 then '' else 's' end || ' the club leads tonight' else '' end
      || '). The club must waive a player first.'
      using errcode = 'check_violation', hint = 'no_spot';
  end if;
  if (v_st->>'free_room')::bigint < v_price then
    raise exception '%', 'Assigning ' || v_name || ' at ' || public._money(v_price) || ' would put the ' || v_club || ' over the '
      || public._money((v_st->>'cap')::bigint) || ' cap: the club has ' || public._money(greatest((v_st->>'free_room')::bigint, 0)) || ' of room'
      || case when (v_st->>'committed')::bigint > 0 then ', counting the ' || public._money((v_st->>'committed')::bigint) || ' in bids it leads tonight' else '' end || '.'
      using errcode = 'check_violation', hint = 'over_cap';
  end if;
  if public._market_min_blocked(v_season, p_team, v_mp.pos_group) then
    raise exception '%', 'Assigning ' || v_name || ' would leave the ' || v_club || ' no room to reach the Season 2 roster minimums of '
      || public._market_group_word('F', (v_rules->'quota_min'->>'F')::int) || ', '
      || public._market_group_word('D', (v_rules->'quota_min'->>'D')::int) || ' and '
      || public._market_group_word('G', (v_rules->'quota_min'->>'G')::int) || '. Assign a player of the group the club is short instead.'
      using errcode = 'check_violation', hint = 'minimums';
  end if;

  v_jersey := public._market_jersey(v_season, p_team);
  /* notify_roster_add reads this for the club's notice; it names this one insert's player and is cleared after it */
  perform set_config('app.office_assign', p_profile::text, true);
  begin
    insert into public.roster_spots (season_id, team_id, profile_id, jersey_number, position, salary, origin, squad)
      values (v_season, p_team, p_profile, v_jersey, v_mp.position, v_price, 'assigned', 'pro')
      returning id, salary, jersey_number into v_spot, v_sal, v_jersey;
  exception when unique_violation then
    get stacked diagnostics v_con = constraint_name;
    if v_con = 'roster_spots_season_id_profile_id_key' then
      raise exception '% was just placed on a roster by another move. Nothing was assigned.', v_name
        using errcode = 'check_violation', hint = 'taken';
    end if;
    raise;
  end;
  perform set_config('app.office_assign', '', true);
  perform set_config('app.role_grant', 'on', true);
  update public.season_registrations set status = 'assigned' where season_id = v_season and profile_id = p_profile;
  get diagnostics v_n = row_count;
  perform set_config('app.role_grant', '', true);
  if v_n <> 1 then raise exception '% has no sign-up for the season to mark assigned. Nothing was assigned.', v_name; end if;

  v_clean := replace(replace(v_name, '<', ''), '>', '');
  insert into public.transactions (season_id, type, description)
    values (v_season, 'placed', v_club || ' received <b>' || v_clean || '</b> from the training camp pool, assigned by the league office at '
            || public._money(v_sal) || ' to the end of the season.');
  perform public._market_dm(p_profile, 'The league office assigned you from the training camp pool to the ' || v_club || ' at '
    || public._money(v_sal) || ', on a contract to the end of the season.');
  perform public.log_admin_action('office_assign_player', 'roster_spot', v_spot::text,
    jsonb_build_object('season_id', v_season, 'team_id', p_team, 'profile_id', p_profile, 'position', v_mp.position,
                       'salary', v_sal, 'jersey', v_jersey));
  return jsonb_build_object('ok', true, 'spot_id', v_spot, 'team_id', p_team, 'profile_id', p_profile, 'salary', v_sal, 'jersey', v_jersey);
end $function$;

revoke all on function public.office_assign_player(uuid, uuid) from public, anon, authenticated;
grant execute on function public.office_assign_player(uuid, uuid) to authenticated, service_role;

-- notify_roster_add: the club's notice for the door's insert
do $patch$
declare
  v_old text := $o$  if new.origin in ('waiver_claim', 'market_bid', 'market_placed') then$o$;
  v_new text := $n$  if coalesce(current_setting('app.office_assign', true), '') = new.profile_id::text then
    /* v5.60: a commissioner's assignment from the training camp pool (public.office_assign_player sets app.office_assign to
       the player's id for its one insert): a contract to the end of the season at the salary the door set */
    v_title := 'Assigned by the league office: ' || v_name || ' (' || v_pos || ')';
    v_body := v_name || ' was assigned to the club from the training camp pool by the league office, and joins the roster at '
      || public._money(new.salary) || ' to the end of the season (#' || new.jersey_number || ').';
  elsif new.origin in ('waiver_claim', 'market_bid', 'market_placed') then$n$;
  d text := pg_get_functiondef('public.notify_roster_add()'::regprocedure); n int;
begin
  n := (length(d) - length(replace(d, v_old, ''))) / length(v_old);
  if n <> 1 then raise exception 'v5.60 office assign: the notify_roster_add anchor matched % times', n; end if;
  d := replace(d, v_old, v_new);
  if position(v_new in d) = 0 then raise exception 'v5.60 office assign: the notify_roster_add patch did not take'; end if;
  execute d;
end $patch$;

-- self-checks: each must hold, or the migration fails and nothing is applied
do $chk$
declare
  f regprocedure := 'public.office_assign_player(uuid,uuid)'::regprocedure;
  s text := (select p.prosrc from pg_proc p where p.oid = 'public.office_assign_player(uuid,uuid)'::regprocedure);
  m text := (select p.prosrc from pg_proc p where p.oid = 'public.notify_roster_add()'::regprocedure);
  at_office int; at_market int;
begin
  if exists (select 1 from pg_proc p where p.oid = f and (not p.prosecdef or p.proconfig is distinct from array['search_path=""'])) then
    raise exception 'v5.60 check: office_assign_player is not a DEFINER with an empty search_path';
  end if;
  if not has_function_privilege('authenticated', f, 'execute') or not has_function_privilege('service_role', f, 'execute')
     or has_function_privilege('anon', f, 'execute')
     or exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = f and a.grantee = 0) then
    raise exception 'v5.60 check: office_assign_player''s grants (authenticated and service_role only)';
  end if;
  if position('if not public.is_commissioner() then' in s) = 0
     or position('if not public.is_commissioner() then' in s) > position('public._market_ctx(p_team, ''freeagents'')' in s) then
    raise exception 'v5.60 check: office_assign_player does not check the commissioner first';
  end if;
  if position('public.market_pool(v_season)' in s) = 0 or position('public.market_club_state(p_team)' in s) = 0
     or position('public._market_min_blocked(v_season, p_team, v_mp.pos_group)' in s) = 0
     or position('perform public._market_club_lock(p_team);' in s) > position('public.market_pool(v_season)' in s) then
    raise exception 'v5.60 check: office_assign_player does not read the pool, the room and the minimums after the club lock';
  end if;
  at_office := position('if coalesce(current_setting(''app.office_assign'', true), '''') = new.profile_id::text then' in m);
  at_market := position('elsif new.origin in (''waiver_claim'', ''market_bid'', ''market_placed'') then' in m);
  if at_office = 0 or at_market = 0 or at_office > at_market
     or (length(m) - length(replace(m, 'current_setting(''app.office_assign'', true)', ''))) / length('current_setting(''app.office_assign'', true)') <> 1 then
    raise exception 'v5.60 check: notify_roster_add does not read app.office_assign once, before the market branch';
  end if;
  if position('Assigned by the league office: ' in m) = 0 then raise exception 'v5.60 check: the notice''s title'; end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.roster_spots'::regclass and t.tgname = 'on_roster_add_notify'
                    and t.tgfoid = 'public.notify_roster_add()'::regprocedure and t.tgenabled = 'O') then
    raise exception 'v5.60 check: notify_roster_add''s trigger is missing or disabled';
  end if;
  if exists (select 1 from pg_proc p where p.oid = 'public.notify_roster_add()'::regprocedure
              and (not p.prosecdef or p.proconfig is distinct from array['search_path=public'])) then
    raise exception 'v5.60 check: notify_roster_add''s security or search_path changed';
  end if;
end $chk$;
