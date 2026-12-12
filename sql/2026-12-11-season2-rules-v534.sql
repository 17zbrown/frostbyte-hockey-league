-- v5.34 (2026-12-11): Season 2 roster, draft, playoff-floor, waiver and movement rules. Commissioner, 2026-12-11, the
-- day before the Season 2 draft:
--   "increase the minimum games played count for playoff eligibility to 12 games in the regular season. There is no
--    position lock, however games played outside of a player's position group do no count toward their playoff
--    eligibility." Answers: "do the same prorated game limits for late joins"; the group is "the one they are currently
--    signed up with. Forwards can play any forward position, Defensemen can play any defense position, and goalies need
--    to play goalie"; training camp nights count; every game still counts in the statistics.
--   "Make sure the waiver wire mirrors the NHL style ... priority based on lowest points percentage, and the claiming
--    team assumes his full contract. The team who claimed the lastest waiver player goes to the back of the line for
--    the next player placed on waivers." Answers: "Whoever claims them gets them instantly however the league should
--    only offer the player to teams one at a time beginning with the team with the lowest points percentage"; "the
--    order continues on until the end of the season"; "24 hours but the clock does not run between 10PM ET and 8AM ET";
--    an unclaimed player still joins the training camp pool and the waiving club still cannot claim back.
--   "Increase the roster sizes to 15 players." "Yes, 13 rounds." Minimums "6 forwards, 4 defensemen, 2 goalies". Cap
--    "Raise to $32M" (13 rounds pay $29.25M; the AGM's $2,000,000 seat salary can add up to $1.25M more).
--   "they must play 1 game at the club before being waived or traded" ("Just 1 here": the three games are not kept),
--    "it counts for every player that changes teams at any point", rostered games only, and "Teams cannot trade draft
--    picks" (already refused in every basic season by guard_trade_insert; rulebook only).
--
-- 1. format_rules('basic') playoff_min_gp 6 -> 12. season_playoff_floor writes it onto every basic season without a ruled
--    floor (Season 1 keeps its ruled fourteen); player_playoff_floor still prorates it for a late placement (v3.94,
--    rounded per v4.00); playoff_eligibility_gp already counts only games at the registered group in a market season
--    (v4.61), so nothing else changes for the floor.
-- 2. season_rules: quota_min 3/2/1 -> 6/4/2; the market constants gain the waiver quiet hours (22:00 to 08:00 ET) and
--    move_club_gp 1.
-- 3. can_move_player: in a market season a player must have played move_club_gp (one) final regular-season game for the
--    club that holds them, counted from the start of their current stay there (roster_tenures), before that club may
--    waive or trade them. waive_player and guard_trade_insert already call it for every player on both sides, and both
--    already exempt the league office (v3.79). min_service_gp stays Season 1's setting (zero).
-- 4. Waivers become one club at a time. public.waiver_priority(season) is the order: every club that has not claimed a
--    player this season, lowest points percentage first (ties by reverse standings, and before any game by the first
--    round of the draft), then every club that has claimed, the earliest claim first, so a club that claims goes to the
--    back of the line. _market_waive snapshots that order (the waiving club left out) on the waiver, and the waiver's
--    twenty-four hours of running clock (public._waiver_clock_add stops it from 10 PM to 8 AM ET) are split evenly into
--    one turn per club. market_tick opens each turn (_market_expire_waivers -> _market_waiver_advance) and tells the club's
--    front office on the site; only the club on turn may claim, and the claim still wins at once; a club may pass
--    (market_waiver_pass) to hand the turn on early; after the last turn the player clears to the training camp pool as
--    before. Every club gets its turn whether or not it has room today: it may make room during the turn, and the claim
--    itself still needs the open spot, the cap room and the minimums. After the movement deadline the next turn boundary
--    clears the waiver (claims are already closed then).
-- 5. Season 2: roster_max 15, draft_rounds 13, salary_cap $32,000,000; the board gains rounds 11 to 13 in the same snake
--    order (the drawn first-round order is kept, so the board is extended, not drawn again), and draft_state's order_meta
--    says thirteen rounds. draft_pick_salary sizes the scale from the board, so picks pay $3.75M down to $750K.
-- 6. Copy: the waiver notices (notify_roster_remove, _market_waive's line and DM) and the draft-done announcement.
-- Patched by exact-anchor text replacement on the live definitions, each anchor asserted to match exactly once (CLAUDE.md
-- step 3); market_claim and _market_expire_waivers are replaced whole (their logic changes throughout). CREATE OR REPLACE
-- keeps owner, grants and trigger bindings.

-- ---------------------------------------------------------------------------------------------------------------------
-- New columns: the waiver's order and its turns. Readable like the rest of the row (market_waivers has column grants).
alter table public.market_waivers
  add column turn_order uuid[] not null default '{}',
  add column turn_idx int not null default 0,
  add column turn_minutes numeric,
  add column turn_ends_at timestamptz,
  add column turn_log jsonb not null default '[]'::jsonb;
comment on column public.market_waivers.turn_order is 'v5.34: the clubs offered the player, in waiver order (waiver_priority at the moment of the waiver, the waiving club left out)';
comment on column public.market_waivers.turn_idx is 'v5.34: 1-based index into turn_order of the club on turn; 0 until market_tick opens the first turn';
comment on column public.market_waivers.turn_ends_at is 'v5.34: when the current turn ends (running clock, quiet hours skipped)';
comment on column public.market_waivers.turn_log is 'v5.34: each turn that ended: {team, how: lapsed|passed|claimed|skipped, at}';
grant select (turn_order, turn_idx, turn_minutes, turn_ends_at, turn_log) on public.market_waivers to anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public._waiver_clock_add(p_season uuid, p_from timestamptz, p_minutes numeric)
 returns timestamptz
 language plpgsql
 stable
 set search_path to ''
as $function$
/* v5.34 (commissioner, 2026-12-11: "24 hours but the clock does not run between 10PM ET and 8AM ET"): p_from plus
   p_minutes of running waiver clock. The quiet hours are the season's (season_rules mk.waiver_quiet_from/_to, Eastern
   Time, running over midnight); a start inside them waits for the morning. A season without them adds plain time. */
declare mk jsonb := public.season_rules(p_season)->'mk'; q1 time; q2 time; t timestamptz := p_from; v_left interval;
        l timestamp; v_shut timestamptz;
begin
  if p_from is null or p_minutes is null or p_minutes < 0 then
    raise exception '_waiver_clock_add: a start and a length of zero or more minutes are required (% / %)', p_from, p_minutes;
  end if;
  v_left := make_interval(secs => (p_minutes * 60)::double precision);
  q1 := (mk->>'waiver_quiet_from')::time; q2 := (mk->>'waiver_quiet_to')::time;
  if q1 is null or q2 is null then return t + v_left; end if;
  if q1 <= q2 then raise exception '_waiver_clock_add: the quiet hours must run over midnight (% to %)', q1, q2; end if;
  for i in 1..1000 loop
    l := t at time zone 'America/New_York';
    if l::time >= q1 or l::time < q2 then   -- quiet: wait for the next morning's opening
      t := ((case when l::time >= q1 then l::date + 1 else l::date end) + q2) at time zone 'America/New_York';
      l := t at time zone 'America/New_York';
    end if;
    v_shut := (l::date + q1) at time zone 'America/New_York';
    if t + v_left <= v_shut then return t + v_left; end if;
    v_left := v_left - (v_shut - t);
    t := v_shut;
  end loop;
  raise exception '_waiver_clock_add: no end found for % plus % minutes', p_from, p_minutes;
end $function$;
revoke all on function public._waiver_clock_add(uuid, timestamptz, numeric) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.waiver_priority(p_season uuid)
 returns table(place integer, team_id uuid, code text, gp integer, pts integer, pct numeric, last_claim timestamptz)
 language sql
 stable security definer
 set search_path to ''
as $function$
  /* v5.34 (commissioner, 2026-12-11): the waiver order, public like the standings it comes from. First every club of the
     season that has not claimed a player off waivers this season, lowest points percentage first (points over twice the
     regular-season finals played, as public.standings_order scores them); a tie goes to the club placed lower in the
     standings, and before a club has played, to its first-round draft slot. Then every club that has claimed, the
     earliest latest claim first: "The team who claimed the lastest waiver player goes to the back of the line", and "the
     order continues on until the end of the season". */
  with st as (select s.team_id, s.code, s.pts, s.pos from public.standings_order(p_season, null) s),
  fin as (select g.home_team_id, g.away_team_id from public.games g
           where g.season_id = p_season and coalesce(g.stage, 'regular') = 'regular' and g.status = 'final'
             and not g.voided and g.home_score is not null and g.away_score is not null),
  gp as (select x.tid, count(*)::int as n from (select f.home_team_id as tid from fin f union all select f.away_team_id from fin f) x group by x.tid),
  slot as (select d.original_team_id as tid, min(d.overall_pick) as s
             from public.draft_picks d join public.seasons se on se.number = d.season_number
            where se.id = p_season and d.round = 1 group by d.original_team_id),
  lc as (select w.claimed_team_id as tid, max(w.claimed_at) as at from public.market_waivers w
          where w.season_id = p_season and w.status = 'claimed' group by w.claimed_team_id),
  j as (select st.team_id, st.code, st.pts, st.pos, coalesce(gp.n, 0) as n, slot.s, lc.at,
               coalesce(st.pts::numeric / nullif(2 * gp.n, 0), 0) as pct
          from st left join gp on gp.tid = st.team_id left join slot on slot.tid = st.team_id left join lc on lc.tid = st.team_id)
  select (row_number() over (order by j.at is not null, j.at, j.pct, case when j.n = 0 then j.s end nulls last, j.pos desc))::int,
         j.team_id, j.code, j.n, j.pts, round(j.pct, 3), j.at
    from j
   order by 1
$function$;
revoke all on function public.waiver_priority(uuid) from public, anon, authenticated;
grant execute on function public.waiver_priority(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public._market_waiver_advance(p_waiver uuid, p_from timestamptz)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.34: open the next club's turn on an open waiver, or clear it when no club is left. The caller holds the waiver row
   (FOR UPDATE) and has written the ended turn into turn_log. A club no longer in the season is skipped. After the
   movement deadline no club may claim (Rule 2.4), so the waiver clears at once. Cleared: the player joins the training
   camp pool with the notices v4.58 sent (transactions line, #free-agency line, bell and DM). */
declare v_w public.market_waivers; v_team uuid; v_end timestamptz; v_name text; v_clean text; v_club text; v_from text;
        v_when text; v_left int;
begin
  select w.* into v_w from public.market_waivers w where w.id = p_waiver;
  if not found then raise exception '_market_waiver_advance: no waiver %', p_waiver; end if;
  if v_w.status <> 'open' then return; end if;
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'a player') into v_name from public.profiles p where p.id = v_w.profile_id;
  v_clean := replace(replace(v_name, '<', ''), '>', '');
  select t.name into v_from from public.teams t where t.id = v_w.from_team_id;

  if not public.moves_locked(v_w.season_id) then
    loop
      v_w.turn_idx := v_w.turn_idx + 1;
      exit when v_w.turn_idx > coalesce(cardinality(v_w.turn_order), 0);
      v_team := v_w.turn_order[v_w.turn_idx];
      exit when v_team in (select c.id from public.season_club_ids(v_w.season_id) c(id));
      v_w.turn_log := v_w.turn_log || jsonb_build_array(jsonb_build_object('team', v_team, 'how', 'skipped', 'at', clock_timestamp()));
    end loop;
    if v_w.turn_idx <= coalesce(cardinality(v_w.turn_order), 0) then
      v_end := public._waiver_clock_add(v_w.season_id, p_from, v_w.turn_minutes);
      update public.market_waivers set turn_idx = v_w.turn_idx, turn_ends_at = v_end, turn_log = v_w.turn_log where id = v_w.id;
      v_when := to_char(v_end at time zone 'America/New_York', 'Dy, Mon FMDD, FMHH12:MI AM') || ' ET';
      v_left := cardinality(v_w.turn_order) - v_w.turn_idx;
      /* front office only (p_room false): the waiver order is public, a club's turn is its own business */
      perform public.club_notify(v_team, 'waive', 'Your turn on waivers: ' || v_clean,
        v_clean || ' (' || public._pos_word(v_w.position) || ', ' || public._money(v_w.salary) || ') is on waivers from the '
        || coalesce(v_from, 'club') || '. It is your club''s turn to claim them until ' || v_when
        || '. A claim wins at once and needs an open roster spot, cap room for the salary and the Season 2 minimums; your club may also pass. '
        || case when v_left > 0 then 'After your turn the offer moves to the next club in the waiver order.'
                else 'Your club is the last in the waiver order: if it does not claim them, they join the training camp pool.' end,
        null, 'camp', null, null, false);
      return;
    end if;
  end if;

  update public.market_waivers set status = 'cleared', cleared_at = clock_timestamp(), turn_idx = least(v_w.turn_idx, coalesce(cardinality(v_w.turn_order), 0)),
         turn_ends_at = null, turn_log = v_w.turn_log
   where id = v_w.id;
  insert into public.transactions (season_id, type, description)
    values (v_w.season_id, 'clear', '<b>' || v_clean || '</b> cleared waivers from the ' || coalesce(v_from, 'club')
            || ' and joined the training camp pool.');
  /* commissioner, 2026-11-23: "#free-agency becomes the training camp pool channel"; no pings */
  perform public.notify_discord('discord_freeagency_webhook',
    '**' || v_clean || '** (' || public._pos_word(v_w.position) || ') cleared waivers and joined the training camp pool.', false);
  perform public.create_notification(v_w.profile_id, 'waive', 'You cleared waivers',
    'No club claimed you, so you are in the training camp pool. Clubs may request you for a game night, and once you have played enough games you can be bid on at Saturday bidding.',
    null, null);
  perform public._market_dm(v_w.profile_id, 'No club claimed you off waivers, so you are in the training camp pool. Clubs may request you for a game night, and once you have played enough games you can be bid on at Saturday bidding.');
end $function$;
revoke all on function public._market_waiver_advance(uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public._market_expire_waivers(p_season uuid)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v4.58: open waivers past their window clear to the training camp pool. v5.34 (commissioner, 2026-12-11: "the league
   should only offer the player to teams one at a time beginning with the team with the lowest points percentage"): this
   is the turn clock now. Each open waiver whose first turn has not opened, or whose current turn has ended, moves on
   (_market_waiver_advance), which clears it after the last club. SKIP LOCKED, so a claim or a pass holding the row at the
   same moment decides it and the sweep moves on; a turn that ended while held is moved on at the next tick (10 seconds).
   Review, 2026-11-23: an open waiver whose player left the pool's reach while it ran (_market_waiver_void_why: banned,
   placed on a roster, sign-up withdrawn) is closed as 'void' at once, whatever its clock, with the reason for the
   office, and announced nowhere: the pool post, the bell and the DM would tell members something false. */
declare r record; v_n int := 0; v_why text;
begin
  for r in
    select x.id, x.profile_id, x.turn_idx, x.turn_order, x.turn_ends_at, x.waived_at from public.market_waivers x
     where x.season_id = p_season and x.status = 'open'
     order by x.waived_at for update skip locked
  loop
    v_why := public._market_waiver_void_why(p_season, r.profile_id);
    if v_why is not null then
      update public.market_waivers set status = 'void', void_why = v_why, cleared_at = clock_timestamp(), turn_ends_at = null where id = r.id;
      continue;
    end if;
    continue when r.turn_idx > 0 and r.turn_ends_at > clock_timestamp();
    if r.turn_idx > 0 then
      update public.market_waivers
         set turn_log = turn_log || jsonb_build_array(jsonb_build_object('team', r.turn_order[r.turn_idx], 'how', 'lapsed', 'at', r.turn_ends_at))
       where id = r.id;
    end if;
    perform public._market_waiver_advance(r.id, coalesce(r.turn_ends_at, r.waived_at));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $function$;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.market_waiver_pass(p_waiver uuid, p_team uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v5.34: the club on turn hands the waiver to the next club in the order at once (or, if it is the last, the player
   clears to the training camp pool). The same seats as a claim: the club's Owner, GM or AGM, or a commissioner acting for
   the club on turn; a seat whose Owner approves market moves leaves it to the Owner, as a claim does. */
declare v_office boolean := public.is_commissioner(); v_season uuid; v_w public.market_waivers; v_name text; v_next text;
begin
  if p_waiver is null or p_team is null then raise exception 'Choose the waiver and the club.' using errcode = '22023'; end if;
  if not (v_office or public.is_gm_of(p_team)) then
    raise exception 'Only that club''s Owner, GM or AGM can pass for it.' using errcode = '42501';
  end if;
  if not v_office and public.mgmt_access(p_team, 'freeagents') = 'approve' then
    raise exception 'Your Owner approves this seat''s waiver and bidding moves, so ask your Owner to claim or pass.'
      using errcode = '42501', hint = 'owner_claims';
  end if;
  v_season := public._market_ctx(p_team, 'freeagents');
  select w.* into v_w from public.market_waivers w where w.id = p_waiver for update;
  if not found or v_w.season_id <> v_season then raise exception 'That waiver does not exist.' using errcode = 'P0002'; end if;
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'This player') into v_name from public.profiles p where p.id = v_w.profile_id;
  if v_w.status <> 'open' then
    raise exception '% is no longer on waivers.', v_name using errcode = 'check_violation', hint = 'closed';
  end if;
  if v_w.turn_idx = 0 or v_w.turn_order[v_w.turn_idx] is distinct from p_team or clock_timestamp() >= v_w.turn_ends_at then
    raise exception 'It is not your club''s turn on %.', v_name using errcode = 'check_violation', hint = 'not_your_turn';
  end if;
  update public.market_waivers
     set turn_log = turn_log || jsonb_build_array(jsonb_build_object('team', p_team, 'how', 'passed', 'at', clock_timestamp()))
   where id = v_w.id;
  perform public._market_waiver_advance(v_w.id, clock_timestamp());
  select case when w.status = 'open' then t.code end into v_next
    from public.market_waivers w left join public.teams t on t.id = w.turn_order[w.turn_idx] where w.id = v_w.id;
  return jsonb_build_object('ok', true, 'waiver_id', v_w.id, 'next', v_next);
end $function$;
revoke all on function public.market_waiver_pass(uuid, uuid) from public, anon, authenticated;
grant execute on function public.market_waiver_pass(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.market_claim(p_waiver uuid, p_team uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
/* v4.58 (commissioner, 2026-11-02 and 2026-11-23): the waiving club cannot claim back; the claiming club needs a roster
   spot and the cap room for the salary. The claimed player keeps the waiver salary, on a contract to the end of the
   season (apply_contract_on_roster).
   v5.34 (commissioner, 2026-12-11: "Whoever claims them gets them instantly however the league should only offer the
   player to teams one at a time"): only the club on turn (turn_order[turn_idx], public.waiver_priority's order) may
   claim, until its turn ends; a commissioner may claim for any club on the order. The claim still wins at once, and the
   claiming club goes to the back of the line for the next waiver (waiver_priority reads claimed_at).
   Races: the club lock, then the waiver row FOR UPDATE; market_tick's turn sweep skips a held row. Times are judged on
   clock_timestamp(), never the transaction's start. guard_roster_cap and the deferred roster checks stay the final
   authority on the insert. */
declare v_office boolean := public.is_commissioner(); v_season uuid; v_w public.market_waivers; v_rules jsonb;
        v_max int; v_cap bigint; v_pay bigint; v_led_n int; v_led bigint; v_active int; v_grp text; v_turn uuid;
        v_bid_gp int; v_name text; v_clean text; v_club text; v_from text; v_jersey int; v_spot uuid; v_n int; v_ahead int;
begin
  if p_waiver is null or p_team is null then raise exception 'Choose the waiver and the club.' using errcode = '22023'; end if;
  if not (v_office or public.is_gm_of(p_team)) then
    raise exception 'Only that club''s Owner, GM or AGM can claim for it.' using errcode = '42501';
  end if;
  /* v4.58 (review, 2026-11-23): a claim wins at once, so it cannot wait in the Owner's approval queue */
  if not v_office and public.mgmt_access(p_team, 'freeagents') = 'approve' then
    raise exception 'Your Owner approves this seat''s waiver and bidding moves, and a claim on a waiver wins at once, so ask your Owner to make the claim.'
      using errcode = '42501', hint = 'owner_claims';
  end if;
  v_season := public._market_ctx(p_team, 'freeagents');
  /* v4.58 (main session, 2026-11-23): claims open after the post-draft fill for skipped picks (postdraft_done_ mark) */
  if not exists (select 1 from public.app_config c where c.key = 'postdraft_done_' || v_season::text) then
    raise exception 'The post-draft fill for skipped picks runs first. Claims open as soon as it has run.'
      using errcode = 'check_violation', hint = 'fill_pending';
  end if;
  if public.moves_locked(v_season) and not v_office then
    raise exception 'Claims closed at the movement deadline.' using errcode = 'check_violation', hint = 'deadline';
  end if;
  perform public._market_club_lock(p_team);
  select w.* into v_w from public.market_waivers w where w.id = p_waiver for update;
  if not found or v_w.season_id <> v_season then raise exception 'That waiver does not exist.' using errcode = 'P0002'; end if;
  select coalesce(nullif(p.gamertag, ''), p.display_name, 'This player') into v_name from public.profiles p where p.id = v_w.profile_id;
  v_rules := public.season_rules(v_season);
  v_bid_gp := (v_rules->'mk'->>'bid_gp')::int;
  if v_w.status = 'claimed' then
    select t.name into v_club from public.teams t where t.id = v_w.claimed_team_id;
    raise exception 'The % already claimed % at % ET.', v_club, v_name,
      to_char(v_w.claimed_at at time zone 'America/New_York', 'FMHH12:MI AM') using errcode = 'check_violation', hint = 'already_claimed';
  end if;
  /* v4.58 (review, 2026-11-23): re-check the player where the waiver is used */
  if v_w.status = 'void' or public._market_waiver_void_why(v_season, v_w.profile_id) is not null then
    raise exception '% can no longer be claimed: they are no longer in the training camp pool.', v_name
      using errcode = 'check_violation', hint = 'unavailable';
  end if;
  if v_w.status = 'cleared' then
    raise exception '% cleared waivers and joined the training camp pool.', v_name using errcode = 'check_violation', hint = 'cleared';
  end if;
  if v_w.from_team_id = p_team then
    raise exception 'Your club placed % on waivers, so it cannot claim them back. Once they clear waivers and have played % games, your club may bid on them on a Saturday.',
      v_name, coalesce(v_bid_gp::text, 'enough') using errcode = 'check_violation', hint = 'own_waiver';
  end if;
  /* v5.34: the club on turn, and only during its turn */
  v_turn := case when v_w.turn_idx > 0 and clock_timestamp() < v_w.turn_ends_at then v_w.turn_order[v_w.turn_idx] end;
  if v_turn is distinct from p_team and not (v_office and p_team = any(v_w.turn_order)) then
    if v_w.turn_idx = 0 then
      raise exception '% is just going on waivers. The first club''s turn opens within a few seconds.', v_name
        using errcode = 'check_violation', hint = 'not_open';
    end if;
    v_ahead := array_position(v_w.turn_order, p_team);
    if v_ahead is null then
      raise exception 'Your club is not in the waiver order for %.', v_name using errcode = 'check_violation', hint = 'not_in_order';
    elsif v_ahead <= v_w.turn_idx and v_turn is distinct from p_team then
      raise exception 'Your club''s turn on % has passed.', v_name using errcode = 'check_violation', hint = 'turn_passed';
    end if;
    if v_turn is null and v_ahead = v_w.turn_idx + 1 then
      raise exception 'Your club''s turn on % opens within a few seconds.', v_name using errcode = 'check_violation', hint = 'not_open';
    end if;
    select t.name into v_club from public.teams t where t.id = v_turn;
    raise exception '%', 'It is ' || coalesce('the ' || v_club || '''s', 'another club''s') || ' turn on ' || v_name
      || '. Your club''s turn comes after ' || (v_ahead - v_w.turn_idx - case when v_turn is null then 0 else 1 end)::text
      || ' more club' || case when v_ahead - v_w.turn_idx - case when v_turn is null then 0 else 1 end = 1 then '' else 's' end
      || ' in the waiver order, unless one of them claims first.'
      using errcode = 'check_violation', hint = 'not_your_turn';
  end if;
  if public.is_suspended(v_w.profile_id) and not v_office then
    raise exception '% is suspended and cannot join a roster until the suspension is served.', v_name
      using errcode = 'check_violation', hint = 'suspended';
  end if;
  v_max := (v_rules->>'roster_max')::int;
  select s.salary_cap into v_cap from public.seasons s where s.id = v_season;
  if v_max is null or v_cap is null then raise exception 'This season has no roster limit or salary cap set.'; end if;
  select count(*), coalesce(sum(l.amount), 0) into v_led_n, v_led from public._market_led(p_team) l;
  select count(*) into v_active from public.roster_spots rs where rs.season_id = v_season and rs.team_id = p_team and rs.status = 'active';
  if v_active + v_led_n + 1 > v_max then
    raise exception '%', 'Your roster is full (' || (v_active + v_led_n) || ' of ' || v_max
      || case when v_led_n > 0 then ', counting the ' || v_led_n || ' bid' || case when v_led_n = 1 then '' else 's' end || ' your club leads tonight' else '' end
      || '). Waive a player first, then claim during your turn.'
      using errcode = 'check_violation', hint = 'no_spot';
  end if;
  v_pay := public.team_cap_used(v_season, p_team);
  if v_pay + v_led + v_w.salary > v_cap then
    raise exception 'Claiming % at % would put your club at %, over the % cap%.', v_name, public._money(v_w.salary),
      public._money(v_pay + v_led + v_w.salary), public._money(v_cap),
      case when v_led > 0 then ', counting the ' || public._money(v_led) || ' in bids your club leads tonight' else '' end
      using errcode = 'check_violation', hint = 'over_cap';
  end if;
  v_grp := public.pos_group(v_w.position);
  /* v4.59 (review, 2026-11-24): the one minimums test the bid shares; each led lot fills a spot of its own group */
  if public._market_min_blocked(v_season, p_team, v_grp) then
    raise exception '%', 'Claiming ' || v_name || ' would leave your club no room to reach the Season 2 roster minimums of '
      || public._market_group_word('F', (v_rules->'quota_min'->>'F')::int) || ', '
      || public._market_group_word('D', (v_rules->'quota_min'->>'D')::int) || ' and '
      || public._market_group_word('G', (v_rules->'quota_min'->>'G')::int) || '. Claim a player of the group your club is short instead.'
      using errcode = 'check_violation', hint = 'minimums';
  end if;

  v_jersey := public._market_jersey(v_season, p_team);
  insert into public.roster_spots (season_id, team_id, profile_id, jersey_number, position, salary, origin, squad)
    values (v_season, p_team, v_w.profile_id, v_jersey, v_w.position, v_w.salary, 'waiver_claim', 'pro')
    returning id into v_spot;
  update public.market_waivers set status = 'claimed', claimed_team_id = p_team, claimed_by = auth.uid(), claimed_at = clock_timestamp(),
         turn_ends_at = null,
         turn_log = turn_log || jsonb_build_array(jsonb_build_object('team', p_team, 'how', 'claimed', 'at', clock_timestamp()))
   where id = v_w.id and status = 'open';
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'The claim could not be recorded. Nothing was claimed; try again.'; end if;
  perform set_config('app.role_grant', 'on', true);
  update public.season_registrations set status = 'assigned' where season_id = v_season and profile_id = v_w.profile_id;
  get diagnostics v_n = row_count;
  perform set_config('app.role_grant', '', true);
  if v_n <> 1 then raise exception 'The claim could not be recorded: % has no sign-up for the season. Nothing was claimed.', v_name; end if;

  v_clean := replace(replace(v_name, '<', ''), '>', '');
  select t.name into v_club from public.teams t where t.id = p_team;
  select t.name into v_from from public.teams t where t.id = v_w.from_team_id;
  insert into public.transactions (season_id, type, description)
    values (v_season, 'claim', v_club || ' claimed <b>' || v_clean || '</b> off waivers from the ' || v_from || ' at '
            || public._money(v_w.salary) || ' and move to the back of the waiver order.');
  perform public._market_dm(v_w.profile_id, 'The ' || v_club || ' claimed you off waivers at ' || public._money(v_w.salary)
    || ', on a contract to the end of the season.');
  return jsonb_build_object('ok', true, 'waiver_id', v_w.id, 'spot_id', v_spot, 'team_id', p_team,
                            'profile_id', v_w.profile_id, 'salary', v_w.salary);
end $function$;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.can_move_player(p_season uuid, p_profile uuid)
 returns text
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare v_need int; v_gp int; v_name text; v_club uuid; v_since timestamptz; v_club_name text;
begin
  /* v3.40: this is now the WAIVE check only. The commissioner's announcement of 2026-09-26 removed
     the minimum before a trade and kept it before a waiver, so the two call sites in accept_trade
     and guard_trade_insert were deleted rather than this function being loosened: a club may trade
     a player the day they sign, and still may not waive one it has not played. */
  /* Privacy fix 2026-11-24: v3.68 (Q63) put the call back in guard_trade_insert, so this text can reach a club proposing a trade for another
     club's player. It names the minimum and never the count: regular_gp folds in the office's private adjustment
     (sql/2026-11-24-playoff-floor-reads-scoped.sql). The comparison still uses the full figure. */
  /* v5.34 (commissioner, 2026-12-11: "they must play 1 game at the club before being waived or traded", and "it counts
     for every player that changes teams at any point"): in a market season the test is games for the club that holds
     the player, counted from the start of the player's current stay there (roster_tenures, so a drafted, claimed,
     bought, drawn or traded player starts again at zero), from the box scores of the club's final regular-season games:
     rostered games only, never a training camp guest game for another club, and never the office's private adjustment.
     The roster spot's own date stands in only if no open tenure row exists. Both callers (waive_player and
     guard_trade_insert) already exempt the league office (v3.79). */
  if public.market_on(p_season) then
    v_need := coalesce((public.season_rules(p_season)->'mk'->>'move_club_gp')::int, 0);
    if v_need <= 0 then return null; end if;
    select rs.team_id, rs.created_at into v_club, v_since from public.roster_spots rs
     where rs.season_id = p_season and rs.profile_id = p_profile limit 1;
    if v_club is null then return null; end if;   -- not on a roster: the caller refuses that itself
    select coalesce(max(t.joined_at), v_since) into v_since from public.roster_tenures t
     where t.season_id = p_season and t.profile_id = p_profile and t.team_id = v_club and t.left_at is null;
    select count(distinct g.id)::int into v_gp
      from public.game_stats gs join public.games g on g.id = gs.game_id
     where gs.profile_id = p_profile and gs.team_id = v_club and g.season_id = p_season
       and coalesce(g.stage, 'regular') = 'regular' and g.status = 'final' and not coalesce(g.voided, false)
       and g.scheduled_at >= v_since;
    if v_gp >= v_need then return null; end if;
    select coalesce(nullif(p.gamertag, ''), 'That player') into v_name from public.profiles p where p.id = p_profile;
    select t.name into v_club_name from public.teams t where t.id = v_club;
    return 'Rule S2.5: ' || v_name || ' has not yet played ' || case when v_need = 1 then 'a game' else v_need || ' games' end
      || ' for the ' || coalesce(v_club_name, 'club') || '. A player must play ' || case when v_need = 1 then 'one (1) game' else v_need || ' games' end
      || ' for the club that holds them before that club can waive or trade them.';
  end if;
  v_need := public.min_service_gp(p_season);
  if v_need <= 0 then return null; end if;
  v_gp := public.regular_gp(p_season, p_profile);
  if v_gp >= v_need then return null; end if;
  select coalesce(nullif(p.gamertag, ''), 'That player') into v_name from public.profiles p where p.id = p_profile;
  return 'Rule 2.4: ' || v_name || ' has not yet played the ' || v_need || ' regular-season games a player needs this season before they can be waived.';
end $function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Anchored patches on the live definitions
create temp table _v534_patch (ord int primary key, fn text not null, a text not null, b text not null) on commit drop;

insert into _v534_patch (ord, fn, a, b) values
(1, 'public.format_rules(text)',
 $a$"series_cap":4,"playoff_min_gp":6,$a$,
 $b$"series_cap":4,"playoff_min_gp":12,$b$),
(2, 'public.format_rules(text)',
 $a$    /* v4.52 (commissioner, 2026-11-17): the playoff floor is six games,$a$,
 $b$    /* v5.34 (commissioner, 2026-12-11): "increase the minimum games played count for playoff eligibility to 12 games
       in the regular season", prorated for a late placement as before; it was six (v4.52) */
    /* v4.52 (commissioner, 2026-11-17): the playoff floor is six games,$b$),
(3, 'public.season_rules(uuid)',
 $a$                     'quota_min', jsonb_build_object('F', 3, 'D', 2, 'G', 1),$a$,
 $b$                     /* v5.34 (commissioner, 2026-12-11): "6 forwards, 4 defensemen, 2 goalies" (was 3/2/1, v4.58) */
                     'quota_min', jsonb_build_object('F', 6, 'D', 4, 'G', 2),$b$),
(4, 'public.season_rules(uuid)',
 $a$                     'mk', jsonb_build_object('bid_open', 750000, 'bid_step', 250000, 'lot_seconds', 300, 'waiver_hours', 24,$a$,
 $b$                     /* v5.34: waiver_hours is running clock, stopped from 10 PM to 8 AM ET ("the clock does not run between
                        10PM ET and 8AM ET"), and a player plays move_club_gp games for a club before it may waive or
                        trade them ("they must play 1 game at the club before being waived or traded") */
                     'mk', jsonb_build_object('bid_open', 750000, 'bid_step', 250000, 'lot_seconds', 300, 'waiver_hours', 24,
                                              'waiver_quiet_from', '22:00', 'waiver_quiet_to', '08:00', 'move_club_gp', 1,$b$),
(5, 'public._market_waive(uuid,uuid,uuid,boolean)',
 $a$        v_hours int; v_n int; v_name text; v_clean text; v_club text; v_when text;$a$,
 $b$        v_hours int; v_n int; v_name text; v_clean text; v_club text; v_when text; v_order uuid[];$b$),
(6, 'public._market_waive(uuid,uuid,uuid,boolean)',
 $a$  insert into public.market_waivers (season_id, profile_id, from_team_id, position, salary, waived_by, by_office,
                                     not_inactive_at, expires_at)
    values (p_season, p_profile, p_team, v_spot.position, v_spot.salary, auth.uid(), v_office,
            case when coalesce(p_not_inactive, false) then clock_timestamp() end,
            clock_timestamp() + make_interval(hours => v_hours))
    returning * into v_w;$a$,
 $b$  /* v5.34 (commissioner, 2026-12-11): the player is offered to the other clubs one at a time, in the waiver order of
     this moment (public.waiver_priority, the waiving club left out); the hours of running clock are split evenly into
     one turn per club, and expires_at is the latest the waiver can run. market_tick opens the first turn. */
  v_order := array(select wp.team_id from public.waiver_priority(p_season) wp where wp.team_id <> p_team order by wp.place);
  insert into public.market_waivers (season_id, profile_id, from_team_id, position, salary, waived_by, by_office,
                                     not_inactive_at, expires_at, turn_order, turn_idx, turn_minutes)
    values (p_season, p_profile, p_team, v_spot.position, v_spot.salary, auth.uid(), v_office,
            case when coalesce(p_not_inactive, false) then clock_timestamp() end,
            public._waiver_clock_add(p_season, clock_timestamp(), v_hours * 60),
            v_order, 0, v_hours * 60.0 / greatest(cardinality(v_order), 1))
    returning * into v_w;$b$),
(7, 'public._market_waive(uuid,uuid,uuid,boolean)',
 $a$    values (p_season, 'waive', v_club || ' placed <b>' || v_clean || '</b> on waivers. Any other club may claim them at '
            || public._money(v_w.salary) || ' until ' || v_when || '.');
  perform public._market_dm(p_profile, 'You were placed on waivers by the ' || v_club || '. Any other club may claim you until '
    || v_when || '. If no club claims you, you join the training camp pool.');$a$,
 $b$    values (p_season, 'waive', v_club || ' placed <b>' || v_clean || '</b> on waivers at ' || public._money(v_w.salary)
            || '. The other clubs get the chance to claim them one at a time, in waiver order, until ' || v_when || ' at the latest.');
  perform public._market_dm(p_profile, 'You were placed on waivers by the ' || v_club || '. The other clubs get the chance to claim you one at a time, in waiver order, until '
    || v_when || ' at the latest. If no club claims you, you join the training camp pool.');$b$),
(8, 'public.notify_roster_remove()',
 $a$'. Any other club may claim you for the next '
              || coalesce(public.season_rules(old.season_id)->'mk'->>'waiver_hours', '24') || ' hours; if none does, you join the training camp pool.'$a$,
 $b$'. The other clubs get the chance to claim you one at a time, in waiver order, for up to '
              || coalesce(public.season_rules(old.season_id)->'mk'->>'waiver_hours', '24') || ' hours of waiver clock (it stops from 10 PM to 8 AM ET); if none does, you join the training camp pool.'$b$),
(9, 'public.notify_roster_remove()',
 $a$') was placed on waivers: their cap hit clears, and any other club may claim them for the next '
        || coalesce(public.season_rules(old.season_id)->'mk'->>'waiver_hours', '24')
        || ' hours. If no club claims them$a$,
 $b$') was placed on waivers: their cap hit clears, and the other clubs get the chance to claim them one at a time, in waiver order, for up to '
        || coalesce(public.season_rules(old.season_id)->'mk'->>'waiver_hours', '24')
        || ' hours of waiver clock. If no club claims them$b$),
(10, 'public.announce_lifecycle()',
 $a$A waived player spends 24 hours on waivers and joins the pool if no club claims them.$a$,
 $b$A waived player is offered to the other clubs one at a time, in waiver order, for up to 24 hours of waiver clock (it stops from 10 PM to 8 AM ET), and joins the pool if no club claims them.$b$),
(11, 'public.guard_trade_insert()',
 $a$  /* v3.68 (Q63): a season that sets a service minimum applies it to a trade as it does to a waiver ("in
     theory, yes"). can_move_player returns nothing while the minimum is zero, as it is today. */$a$,
 $b$  /* v3.68 (Q63): a season that sets a service minimum applies it to a trade as it does to a waiver ("in
     theory, yes"). can_move_player returns nothing while the minimum is zero, as it is today.
     v5.34: in a market season can_move_player requires one game for the club that holds the player (commissioner,
     2026-12-11: "they must play 1 game at the club before being waived or traded"), so this loop refuses a Season 2
     trade naming any player, on either side, who has not yet played for their club. */$b$);

do $patch$
declare f text; r record; v_def text; n int; v_fns int := 0;
begin
  for f in select fn from _v534_patch group by fn order by min(ord) loop
    v_def := pg_get_functiondef(f::regprocedure);
    for r in select * from _v534_patch where fn = f order by ord loop
      n := (length(v_def) - length(replace(v_def, r.a, ''))) / length(r.a);
      if n <> 1 then raise exception 'v5.34: % anchor % found % times', f, r.ord, n; end if;
      v_def := replace(v_def, r.a, r.b);
    end loop;
    execute v_def;
    v_fns := v_fns + 1;
  end loop;
  if v_fns <> 6 then raise exception 'v5.34: patched % functions, expected 6', v_fns; end if;
end $patch$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Season 2's settings and board. The floor trigger writes twelve onto the row as it saves (season_playoff_floor_trg).
do $board$
declare s2 record; v_n int;
begin
  select * into s2 from public.seasons where number = 2;
  if s2.id is null or s2.status <> 'upcoming' then raise exception 'v5.34: Season 2 is not upcoming (%)', s2.status; end if;
  if (select ds.status from public.draft_state ds where ds.season_number = 2) is distinct from 'setup' then
    raise exception 'v5.34: the Season 2 draft has left setup; the board cannot be extended now';
  end if;
  if exists (select 1 from public.draft_picks d where d.season_number = 2 and (d.used or d.skipped or d.player_id is not null
                                                                               or d.current_team_id <> d.original_team_id)) then
    raise exception 'v5.34: a Season 2 pick is already used, skipped or traded';
  end if;
  select count(*) into v_n from public.draft_picks where season_number = 2;
  if v_n <> 80 or (select max(round) from public.draft_picks where season_number = 2) <> 10 then
    raise exception 'v5.34: the Season 2 board is not the ten-round board of eighty picks (% picks)', v_n;
  end if;
  update public.seasons set roster_max = 15, draft_rounds = 13, salary_cap = 32000000 where id = s2.id;
  -- rounds 11 to 13 in the board's own snake: odd rounds in the first round's order, even rounds reversed
  insert into public.draft_picks (season_number, round, original_team_id, current_team_id, overall_pick, used, skipped)
  select 2, r.rnd, p.original_team_id, p.original_team_id,
         80 + (r.rnd - 11) * 8 + row_number() over (partition by r.rnd order by case when r.rnd % 2 = 1 then p.overall_pick else -p.overall_pick end),
         false, false
    from (select d.original_team_id, d.overall_pick from public.draft_picks d where d.season_number = 2 and d.round = 1) p
   cross join (values (11), (12), (13)) r(rnd);
  update public.draft_state set order_meta = jsonb_set(order_meta, '{rounds}', '13'::jsonb) where season_number = 2;
end $board$;

-- ---------------------------------------------------------------------------------------------------------------------
-- self-checks
do $chk$
declare r record; v_def text; s1 record; s2 record; v_bad int; t0 timestamptz; t1 timestamptz;
begin
  for r in select * from _v534_patch order by ord loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if position(r.b in v_def) = 0 then raise exception 'v5.34 check: % lacks the new text of row %', r.fn, r.ord; end if;
  end loop;
  select * into s1 from public.seasons where number = 1;
  select * into s2 from public.seasons where number = 2;
  if s2.roster_max <> 15 or s2.draft_rounds <> 13 or s2.salary_cap <> 32000000 or s2.playoff_min_gp <> 12 or s2.playoff_floor_ruled is not null then
    raise exception 'v5.34 check: Season 2 is roster % rounds % cap % floor %', s2.roster_max, s2.draft_rounds, s2.salary_cap, s2.playoff_min_gp;
  end if;
  if s1.roster_max <> 15 or s1.playoff_min_gp <> 14 or s1.draft_rounds <> 12 or s1.salary_cap <> 50000000 then
    raise exception 'v5.34 check: Season 1 moved';
  end if;
  if public.season_rules(s2.id)->'quota_min' <> '{"F":6,"D":4,"G":2}'::jsonb or (public.season_rules(s2.id)->'mk'->>'move_club_gp')::int <> 1
     or public.season_rules(s1.id) ? 'quota_min' or public.playoff_min_gp(s2.id) <> 12 or public.playoff_min_gp(s1.id) <> 14 then
    raise exception 'v5.34 check: season_rules is wrong';
  end if;
  -- the board: 104 picks, 13 rounds of eight, each club once a round, overall 1..104 unique, rounds 11-13 snake
  select count(*) into v_bad from (select round from public.draft_picks where season_number = 2 group by round
                                    having count(*) <> 8 or count(distinct original_team_id) <> 8) x;
  if v_bad > 0 or (select count(*) from public.draft_picks where season_number = 2) <> 104
     or (select count(distinct overall_pick) from public.draft_picks where season_number = 2) <> 104
     or (select max(overall_pick) from public.draft_picks where season_number = 2) <> 104 then
    raise exception 'v5.34 check: the Season 2 board is not thirteen rounds of eight';
  end if;
  if exists (select 1 from public.draft_picks a join public.draft_picks b on b.season_number = 2 and b.original_team_id = a.original_team_id
              where a.season_number = 2 and ((a.round = 1 and b.round in (11, 13)) or (a.round = 2 and b.round = 12))
                and (a.overall_pick - (a.round - 1) * 8) <> (b.overall_pick - (b.round - 1) * 8)) then
    raise exception 'v5.34 check: rounds 11 to 13 do not follow the snake';
  end if;
  if public.draft_pick_salary(2, 1) <> 3750000 or public.draft_pick_salary(2, 13) <> 750000
     or (select sum(public.draft_pick_salary(2, g)) from generate_series(1, 13) g) <> 29250000 then
    raise exception 'v5.34 check: the draft scale is not $3.75M to $750K';
  end if;
  -- the waiver clock: 9 PM ET plus 3 hours = 1 hour tonight, 2 hours from 8 AM tomorrow = 10 AM; 9 AM + 2 h = 11 AM
  t0 := ('2026-12-15 21:00'::timestamp) at time zone 'America/New_York';
  t1 := public._waiver_clock_add(s2.id, t0, 180);
  if t1 <> ('2026-12-16 10:00'::timestamp) at time zone 'America/New_York' then raise exception 'v5.34 check: clock gave %', t1; end if;
  if public._waiver_clock_add(s2.id, ('2026-12-15 23:30'::timestamp) at time zone 'America/New_York', 120)
     <> ('2026-12-16 10:00'::timestamp) at time zone 'America/New_York'
     or public._waiver_clock_add(s2.id, ('2026-12-16 09:00'::timestamp) at time zone 'America/New_York', 120)
     <> ('2026-12-16 11:00'::timestamp) at time zone 'America/New_York'
     or public._waiver_clock_add(s2.id, ('2026-12-16 08:00'::timestamp) at time zone 'America/New_York', 24 * 60)
     <> ('2026-12-17 18:00'::timestamp) at time zone 'America/New_York' then
    raise exception 'v5.34 check: the waiver clock is wrong';
  end if;
  -- the order lists every Season 2 club once
  if (select count(*) from public.waiver_priority(s2.id)) <> (select count(*) from public.season_club_ids(s2.id))
     or (select count(distinct team_id) from public.waiver_priority(s2.id)) <> (select count(*) from public.season_club_ids(s2.id)) then
    raise exception 'v5.34 check: waiver_priority does not list each club once';
  end if;
  if exists (select 1 from public.market_waivers where status = 'open') then
    raise exception 'v5.34 check: an open waiver predates the turn order';
  end if;
end $chk$;

/* REHEARSAL (2026-12-11 ~10:56 PM ET, one transaction on the live database through `supabase db query --linked`, opened
   with BEGIN and ended by an uncaught raise, so everything rolled back). Every anchor matched once, six functions
   patched, every self-check above passed (board 104 picks in the snake, scale $3.75M to $750K = $29.25M, Season 2
   15 / 13 / $32M / floor 12, Season 1 unchanged, quota_min 6/4/2, clock cases). The probe then inserted a test waiver
   (three clubs, 60-minute turns) and ran the sweep:
     order=1:NYI 2:CHI 3:COL 4:SEA 5:BOS 6:UTA 7:FLA 8:STL, every club 0 GP (so the first-round draft order decides)
     first tick: turn 1 opened, ends 2026-12-12 09:00 ET (placed at 10:55 PM: the clock waits for 8 AM, then 60 minutes);
       the club's two seats got "Your turn on waivers" bells
     second tick inside the turn: no move
     turn forced past its end: turn 2 opened, the log says NYI lapsed
     after the third club: status cleared, three log entries (the clear's transactions line, #free-agency post, bell and
       DM all inside the rolled-back transaction; pg_net is transactional, so nothing was sent)
     can_move_player for a player on no roster: null (the callers refuse that themselves); Season 1: null (min service 0) */
