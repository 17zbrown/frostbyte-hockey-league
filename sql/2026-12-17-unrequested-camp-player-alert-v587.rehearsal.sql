-- v5.87 rehearsal probe: run in ONE execute_sql call right after the body of
-- sql/2026-12-17-unrequested-camp-player-alert-v587.sql (its own do $chk$ block runs first). It ends in an UNCAUGHT raise,
-- so the call fails with 'REHEARSAL OK: ...' and everything rolls back: the functions, the patches, the probe's rows and the
-- posts it queued (pg_net is transactional, so nothing reaches Discord). No exception handler in the probe.
-- It writes the tables straight, as postgres, so the box score triggers run as they do for an import:
--   B   Opening Night first, before any probe row: public._market_camp_findings and public._market_camp_over_roster over
--       the twelve games of 2026-12-16 (each hit is named by club, game and reason, or by club, game and how many camp
--       players and players left out; no member is named), then public.review_game_records over each of the twelve as the
--       patched definition reads them, one game at a time. It must write exactly one training camp audit row for each new
--       hit (a final game, not already logged for the member) and one roster-first row for each new roster-first hit (not
--       already logged for the club), and queue a notice when there is one and no training camp notice when there is
--       none. A training camp check that could not run fails B. Any other
--       heading the review would post now is reported game by game, not failed: the older checks key some findings on a
--       member's name, so a member renamed since is posted again on correct code, and the commissioner sees every
--       heading before a backfill posts.
--   R   the relink sweep (public._relink_all_unlinked, as patched) run once over the season's unlinked lines, as its first
--       15-minute run after the apply will run it: how many lines it credits, at which clubs, and how many of those lines
--       are outside the member's position group, which the old test refused (no member is named)
--   On the last final Opening Night game with member lines on both sides, no unlinked-line finding and no roster-first
--   finding on record after B, one with no guest first (A its home club, B its away club), with five pool players for A
--   and a sixth for B, who never played this season (so no game limit or bid count is touched) and are free of any
--   suspension now and of any running at puck drop, as it stood then; the sixth has
--   never been requested at all:
--   T1  a linked line for a pool player the club never asked for: one notice to the staff webhook (no-preview flag, nobody
--       but the staff role may be pinged) whose finding names the game words, "The club made no request for the player for
--       this game. (Rule S2.5)" and the desk link for A and the game, and is not "On no squad"; one audit row,
--       unrostered_player, camp no_request, profile the player. Where A had players of its own who said yes for the game
--       and did not play (public._market_camp_left_out, read before the line), the notice also holds the roster-first
--       finding and one camp_over_roster row names them; where it had none, neither appears
--   T2  the game filed again (the line deleted and written back, then the review run once more): no notice, no second row
--   T3  a pool player whose request from A for this game the player declined: one notice, "declined by the player",
--       camp not_accepted
--   T4  a pool player who accepted A's request for A's next game, not this one: one notice naming that game's words,
--       camp other_game
--   T5  a pool player who accepted A's request for this game (a guest): no notice, no audit row, no finding
--   T6  a player on another club's roster at the time: the unchanged "On no squad" finding naming that club, no camp key
--   T7  no Season 1 game is read: no finding for a finished Season 1 game
--   T8  an UNLINKED line whose name is a fifth pool player's gamertag (as the importer leaves an unrequested pool player's
--       line): one notice holding one training camp finding and no "Not linked to a member"; its audit row names that
--       player (camp no_request, profile the player)
--   T9  an unlinked line no member's name matches: one notice, "Not linked to a member" counting that line alone (the T8 line
--       stays explained by its camp finding)
--   T13 (run after T9, before T10) roster first: B's players at the game who said yes and did not play, or, with none on
--       record, one of B's players at the game without a line made to say yes for this game in their answer row for the
--       week; the sixth pool player accepts B's request for this game and plays for B: one notice holding the roster-first
--       finding alone ("did not play", the rule, the desk link for B), no camp finding for the guest, and one
--       camp_over_roster row for B naming the guest among the camp players and exactly the players left out
--   T14 B's game filed again (the guest's line deleted and written back, the review run once more): no notice, no second
--       camp_over_roster row; then a line for B that no member's name matches: the roster-first finding for B now says
--       the box score has a line the league could not match, which may be one of theirs
--   T15 every player T13 read as left out given a line for B: nobody is left out any more, the roster-first test finds
--       nothing for B, and no notice is queued
--   T10 the game made a playoff game (stage only): the guests of T5 and T13 are now findings (playoffs); a new unlinked
--       line for B brings one notice holding those two playoff findings, and one for each of the game's own guests if it
--       had any (a playoff game gets neither the unlinked count, nor "On no squad", nor roster first); then every pool
--       player in the game is a playoffs finding
--   T11 public._line_member against the relink's old count over every linked line of Opening Night: wherever the old count
--       found exactly one member, _line_member names that member, and nowhere else does it name one (it reads the old
--       count's WHERE word for word, so this guards the copy against drift, as the Node test pins it); counted too, the
--       linked lines whose name points to another single member
--   T12 the relink still links: a rostered player's Opening Night line, played in the position group of their roster spot
--       (so T12 proves the link alone, and T16 a line outside the group), unlinked, then public._relink_member_lines puts
--       it back (skipped, and said, when the active season is not the current one)
--   T16 a line outside the member's position group is credited, the relink holding no line to a group (Rule 6.3 as this
--       version leaves it, question 7 of the position rulings of 2026-12-17): a rostered player's Opening Night line,
--       moved to the other side of the old group test (a skater's line made a goalie's, a goalie's a center's) and
--       unlinked, is put back by public._relink_member_lines; no lock is set or read (the record's self-check proves the
--       relink reads none), so the season's row is never written (skipped, and said, when the active season is not the
--       current one)
--   T17 a suspension read as it stood at puck drop (public.suspension_was_running_at), on rows built in memory: a date
--       suspension served since still counts at a game it covered, and not after it ended; one lifted before puck drop
--       does not count, one lifted after it does; one issued after puck drop does not; a warning never does;
--       public.suspension_running_at alone reads the served one as not running; one shortened after the game to end
--       before it (edit_suspension's audit row, written in this rolled-back transaction only) still counts at that game,
--       and by its new length after the change; and a length changed before puck drop is the length at puck drop
--   END the probe games hold no row of a training camp check that could not run
-- Other jobs queue pg_net requests all the time and a statement sees what they commit, so every count reads only this
-- probe's posts: queued after a marker, to the staff webhook, carrying a notice title of the games read. notify_staff_ch
-- runs every post through public._pillify, which turns a member's gamertag into their member pill and a club's name into
-- its role pill, so every expected text is compared as _pillify leaves it (pg_temp.v587_has), and the desk link is
-- compared as written too (the v5.72 rehearsal saw it come through untouched). Texts are reported with pills, ids and
-- member names masked, and a failure on the twelve games reports only the findings' headings, so the record names no
-- member.
/* found in the final review, 2026-12-17: the game id and the pills are masked first, then the names longest first (each
   keeping its number), so an all-digit name cannot cut a pill open and a short name cannot leave the rest of a longer one
   readable; a run of fifteen or more digits still left (a Discord id in a shape the pill pattern misses) is masked last,
   not raised, since the mask runs inside every failure message */
create or replace function pg_temp.v587_mask(p_text text, p_tags text[], p_game uuid) returns text
language plpgsql as $f$
declare t text := coalesce(p_text, '(none)'); r record;
begin
  if p_game is not null then t := replace(t, p_game::text, '<game>'); end if;
  t := regexp_replace(t, '<@[!&]?[0-9]+>', '@pill', 'g');
  for r in select x.tag, x.i from unnest(p_tags) with ordinality x(tag, i)
            where coalesce(x.tag, '') <> '' order by length(x.tag) desc, x.i loop
    t := replace(t, r.tag, '<player ' || r.i || '>');
  end loop;
  return regexp_replace(t, '[0-9]{15,}', '<id>', 'g');
end $f$;
create or replace function pg_temp.v587_has(p_content text, p_text text) returns boolean
language sql as $f$ select position(public._pillify(p_text) in coalesce(p_content, '')) > 0 $f$;
create or replace function pg_temp.v587_heads(p_content text) returns text
language sql as $f$ select coalesce(string_agg(m[1], ', '), '(no finding)') from regexp_matches(coalesce(p_content, ''), '- (\*\*[^*]+\*\*)', 'g') m $f$;

do $probe$
declare
  v_s uuid := public.current_season_id(); v_hook text; v_night uuid[]; v_lines int; v_unl int; v_hits int; v_hit_list text;
  v_aud0 int; v_aud1 int; v_q0 bigint; v_on_posts int;
  v_g record; v_a uuid; v_b uuid; v_a_code text; v_b_code text; v_g2 uuid; v_p uuid[]; v_p5 uuid; v_px uuid; v_px_club text;
  v_tags text[]; v_title_like text; v_n int; v_au int; v_body jsonb; v_line uuid; v_why text; v_name text;
  v_c1 text; v_c3 text; v_c4 text; v_c6 text; v_c8 text; v_c9 text; v_c10 text; v_s1g uuid; v_rand text; v_rand2 text;
  v_both int; v_oldonly int; v_newonly int; v_active uuid; v_rl record; v_k int; v_t12 text;
  v_titles text[]; v_new int; v_heads text; v_real_all int; v_real_new int; v_tags10 text[]; v_n10 int; v_link text;
  v_hits2 int; v_hit_list2 text; v_new2 int; v_p6 uuid; v_leftA uuid[]; v_tagsA text[]; v_nA int; v_leftB uuid[];
  v_tagsB text[]; v_hb uuid; v_link_b text; v_wk text; v_nk text; v_c13 text; v_made text;
  v_rs_ids uuid[]; v_rs_n int; v_rs_linked int; v_rs_out int; v_rs_clubs text; v_rs text; v_t16 text;
  v_x uuid; v_h text; v_own0 int; v_own1 int; v_cor0 int; v_cor1 int; v_cf0 int; v_cf1 int; v_t16_n int := 0;
  v_su public.suspensions; v_rs_stamp int; v_tw boolean; v_rs_stamp_ev int; v_t12_n int := 0;
begin
  select value into v_hook from public.app_config where key = 'discord_staff_casework_webhook' and value <> '';
  if v_hook is null then select value into v_hook from public.app_config where key = 'discord_staff_webhook' and value <> ''; end if;
  if v_hook is null then raise exception 'P0 FAIL: no staff webhook is configured, so notify_staff_ch posts nothing and the probe cannot see a post'; end if;
  if not public.market_on(v_s) then raise exception 'P0 FAIL: the current season is not a market season'; end if;

  /* B: Opening Night */
  select array_agg(g.id order by g.scheduled_at, g.id) into v_night from public.games g
   where g.season_id = v_s and (g.scheduled_at at time zone 'America/New_York')::date = date '2026-12-16';
  if coalesce(array_length(v_night, 1), 0) <> 12 then
    raise exception 'B FAIL: expected the twelve Opening Night games, found %', coalesce(array_length(v_night, 1), 0);
  end if;
  select count(*) filter (where gs.profile_id is not null), count(*) filter (where gs.profile_id is null)
    into v_lines, v_unl from public.game_stats gs where gs.game_id = any (v_night);
  /* new camp findings are counted by game and member: _market_camp_findings gives a member one row per club they have
     lines for, and the camp pass logs a member once per game (found in the final review, 2026-12-17) */
  select count(*), string_agg(f.club || ' ' || public._market_pool_game_words(x.id, f.team_id) || ': ' || f.why, '; ' order by f.club),
         count(distinct (x.id, f.profile_id)) filter (where g.status = 'final' and not coalesce(g.voided, false)
                            and not exists (select 1 from public.admin_audit a where a.action in ('unrostered_player','unrostered_cleared')
                                             and a.target_id = x.id::text
                                             and case when a.detail ? 'profile' then a.detail->>'profile' = f.profile_id::text
                                                      else a.detail->>'player' = f.player end))
    into v_hits, v_hit_list, v_new
    from unnest(v_night) x(id) join public.games g on g.id = x.id cross join lateral public._market_camp_findings(x.id) f;
  select count(*), string_agg(o.club || ' ' || public._market_pool_game_words(x.id, o.team_id) || ': ' || cardinality(o.camp)
                              || ' camp player(s) over ' || cardinality(o.left_out) || ' left out', '; ' order by o.club),
         count(*) filter (where g.status = 'final' and not coalesce(g.voided, false)
                            and not exists (select 1 from public.admin_audit a where a.action = 'camp_over_roster'
                                             and a.target_id = x.id::text and a.detail->>'team' = o.team_id::text))
    into v_hits2, v_hit_list2, v_new2
    from unnest(v_night) x(id) join public.games g on g.id = x.id cross join lateral public._market_camp_over_roster(x.id) o;
  /* the twelve games' notice titles, as _pillify leaves them */
  select array_agg(public._pillify('%to check on ' || th.code || ' v ' || ta.code || '**%')) into v_titles
    from public.games g join public.teams th on th.id = g.home_team_id join public.teams ta on ta.id = g.away_team_id
   where g.id = any (v_night);
  /* the review over the twelve, one game at a time: the audit rows for them before and after, in all and of this change's
     three kinds (training camp findings, roster-first findings, a check that could not run), each kind's change held to
     what was foreseen above, and each game's notice headings. The older checks key some findings on a member's name, so
     one for a member renamed since is posted again on correct code: reported here, not failed, so the commissioner sees
     every heading before a backfill posts */
  select count(*), count(*) filter (where a.action = 'unrostered_player' and a.detail ? 'camp'),
         count(*) filter (where a.action = 'camp_over_roster'), count(*) filter (where a.action = 'camp_check_failed')
    into v_aud0, v_own0, v_cor0, v_cf0 from public.admin_audit a where a.target_id = any (array(select unnest(v_night)::text));
  v_on_posts := 0;
  foreach v_x in array v_night loop
    select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
    perform public.review_game_records(v_x);
    select count(*), string_agg(pg_temp.v587_heads(convert_from(q.body, 'UTF8')::jsonb ->> 'content'), ', ')
      into v_n, v_h from net.http_request_queue q
     where q.id > v_q0 and q.url = v_hook and convert_from(q.body, 'UTF8') like any (v_titles);
    if v_n > 0 then
      v_on_posts := v_on_posts + v_n;
      select concat_ws('; ', v_heads, th.code || ' v ' || ta.code || ' ' || to_char(g.scheduled_at at time zone 'America/New_York', 'FMHH12:MI AM') || ': ' || v_h)
        into v_heads from public.games g join public.teams th on th.id = g.home_team_id join public.teams ta on ta.id = g.away_team_id
       where g.id = v_x;
    end if;
  end loop;
  select count(*), count(*) filter (where a.action = 'unrostered_player' and a.detail ? 'camp'),
         count(*) filter (where a.action = 'camp_over_roster'), count(*) filter (where a.action = 'camp_check_failed')
    into v_aud1, v_own1, v_cor1, v_cf1 from public.admin_audit a where a.target_id = any (array(select unnest(v_night)::text));
  if v_cf1 > v_cf0 then
    raise exception 'B FAIL: a training camp check could not run on an Opening Night game: %',
      (select string_agg(distinct left(a.detail ->> 'error', 200), '; ') from public.admin_audit a
        where a.action = 'camp_check_failed' and a.target_id = any (array(select unnest(v_night)::text)));
  end if;
  if v_own1 - v_own0 <> v_new or v_cor1 - v_cor0 <> v_new2
     or (v_new + v_new2 > 0 and v_on_posts = 0)
     or (v_new + v_new2 = 0 and position('**Training camp' in coalesce(v_heads, '')) > 0) then
    raise exception 'B FAIL: % new training camp finding(s) (%) and % new roster-first finding(s) (%) foreseen, yet the review of the twelve games wrote % and % such audit row(s) and queued % notice(s) (%)',
      v_new, coalesce(v_hit_list, 'none'), v_new2, coalesce(v_hit_list2, 'none'), v_own1 - v_own0, v_cor1 - v_cor0, v_on_posts, coalesce(v_heads, 'none');
  end if;

  /* R the relink sweep, run once over the season's unlinked lines as its first run after the apply will run it (v5.87: a
     line's position group is no longer checked): what it credits, at which clubs, and how many of those lines the old
     test refused; no member is named */
  select s.id into v_active from public.seasons s where s.status = 'active' order by s.number limit 1;
  if v_active is distinct from v_s then
    v_rs := 'skipped: the active season is not the current season';
  else
    select coalesce(array_agg(gs.id), '{}') into v_rs_ids from public.game_stats gs join public.games g on g.id = gs.game_id
     where gs.profile_id is null and g.season_id = v_s;
    /* found in the final review, 2026-12-17: crediting a member with no EA persona stamps one on their profile, through
       guard_profile_role, which refuses an EA persona change at trigger depth 1 unless the writer is trusted; how many of
       the lines are such a member's, and whether this session is a trusted writer, are reported, so the sweep's behavior
       is read and not assumed. Found in the review of the rework, the same day: from an untrusted session the guard's
       refusal would end the probe inside the sweep, on its member-facing words and before this report, so a credit it
       would refuse (such a member's line with club evidence) ends the probe here instead, with the counts */
    select count(*), count(*) filter (where exists (select 1 from public._club_evidence(p.id, gs.team_id, gs.game_id)))
      into v_rs_stamp, v_rs_stamp_ev
      from public.game_stats gs join public.games g on g.id = gs.game_id
      join public.profiles p on p.id = public._line_member(g.season_id, gs.ea_player_id, gs.skater_name)
     where gs.id = any (v_rs_ids) and gs.ea_player_id is not null and p.ea_player_id is null
       and not exists (select 1 from public.stat_credit_withdrawals w where w.game_id = gs.game_id and w.ea_player_id = gs.ea_player_id);
    v_tw := coalesce(public.trusted_writer(), false);
    if not v_tw and v_rs_stamp_ev > 0 then
      raise exception 'R FAIL: up to % unlinked line(s) the sweep may credit would stamp an EA persona on a member who has none, in a session that is not a trusted writer, which guard_profile_role refuses (v5.07; % unlinked line(s) not withdrawn read as such a member)', v_rs_stamp_ev, v_rs_stamp;
    end if;
    v_rs_n := public._relink_all_unlinked();
    select count(*),
           count(*) filter (where coalesce(e1.squad::text, '') <> 'tc'
                              and case when e1.pos::text = 'G' then 'G' when e1.pos::text in ('D', 'LD', 'RD') then 'D' else 'F' end
                               <> case when gs.is_goalie then 'G' when gs.position::text in ('D', 'LD', 'RD') then 'D' else 'F' end),
           string_agg(distinct t.code, ', ')
      into v_rs_linked, v_rs_out, v_rs_clubs
      from public.game_stats gs join public.teams t on t.id = gs.team_id
      left join lateral (select e.pos, e.squad from public._club_evidence(gs.profile_id, gs.team_id, gs.game_id) e limit 1) e1 on true
     where gs.id = any (v_rs_ids) and gs.profile_id is not null;
    /* another session's commit (the 15-minute sweep, an import) may credit one of these lines between two statements, so
       the check is only that the sweep credited no line it cannot show */
    if v_rs_linked < v_rs_n then
      raise exception 'R FAIL: the sweep says it credited % line(s), but only % of the season''s % unlinked line(s) are credited now', v_rs_n, v_rs_linked, cardinality(v_rs_ids);
    end if;
    v_rs := cardinality(v_rs_ids) || ' unlinked line(s) in the season, ' || v_rs_n || ' credited by the sweep'
            || coalesce(' (' || v_rs_clubs || ')', '') || ', ' || v_rs_out || ' of the credited lines outside the member''s position group (refused before v5.87); '
            || v_rs_stamp || ' of the unlinked lines were read as a member with no EA persona, and this session '
            || case when v_tw then 'is' else 'is not' end || ' a trusted writer';
  end if;

  /* the probe game: the last final Opening Night game with member lines on both sides and no unlinked-line finding, one
     with no guest first (a guest of the game becomes a playoffs finding in T10, counted there when there is no choice) */
  select g.id, g.home_team_id, g.away_team_id, g.scheduled_at into v_g from public.games g
   where g.id = any (v_night) and g.forfeit_team_id is null and g.status = 'final' and not coalesce(g.voided, false)
     and exists (select 1 from public.game_stats gs where gs.game_id = g.id and gs.team_id = g.home_team_id and gs.profile_id is not null)
     and exists (select 1 from public.game_stats gs where gs.game_id = g.id and gs.team_id = g.away_team_id and gs.profile_id is not null)
     and not exists (select 1 from public.admin_audit a where a.action = 'unidentified_player' and a.target_id = g.id::text)
     and not exists (select 1 from public.admin_audit a where a.action = 'camp_over_roster' and a.target_id = g.id::text)
   order by exists (select 1 from public.market_pool_requests q where q.game_id = g.id and q.status = 'accepted'),
            g.scheduled_at desc, g.id limit 1;
  if v_g.id is null then raise exception 'P0 FAIL: no final Opening Night game with lines on both sides, no unlinked-line finding and no roster-first finding'; end if;
  v_a := v_g.home_team_id; v_b := v_g.away_team_id;
  select t.code into v_a_code from public.teams t where t.id = v_a;
  select t.code into v_b_code from public.teams t where t.id = v_b;
  v_title_like := public._pillify('%to check on ' || v_a_code || ' v ' || v_b_code || '**%');
  v_link := 'https://chelgamingleague.com/#/desk?tab=availability&club=' || v_a_code || '&g=' || v_g.id::text;
  v_link_b := 'https://chelgamingleague.com/#/desk?tab=availability&club=' || v_b_code || '&g=' || v_g.id::text;
  /* the game's availability keys, worked out here on their own (the site's reading: the week's row, the night by the
     game's Eastern day among the league's game days of that week), so T13 checks public.available_for_game, v5.85's
     reading (the record's item 6), against them */
  v_wk := 'w' || (select g.week from public.games g where g.id = v_g.id);
  select 'n' || count(distinct (y.scheduled_at at time zone 'America/New_York')::date) into v_nk
    from public.games y join public.games g on g.id = v_g.id
   where y.season_id = g.season_id and coalesce(y.stage, 'regular') = 'regular' and y.week = g.week
     and (y.scheduled_at at time zone 'America/New_York')::date <= (g.scheduled_at at time zone 'America/New_York')::date;
  select g.id into v_g2 from public.games g
   where g.season_id = v_s and g.id <> v_g.id and v_a in (g.home_team_id, g.away_team_id) and g.scheduled_at > v_g.scheduled_at
   order by g.scheduled_at, g.id limit 1;
  if v_g2 is null then raise exception 'P0 FAIL: club A has no later game for the other_game case'; end if;

  /* five pool players: a live sign-up, not banned, no roster spot, no stint at the game, not on open waivers, not suspended,
     no request of any kind with A or for this game or A's next game, and no box score line this season; the fifth also
     with a gamertag that names them alone (public._line_member) and no line of that name in the game */
  select array_agg(x.profile_id order by x.created_at, x.profile_id) into v_p
    from (select r.profile_id, min(r.created_at) as created_at
            from public.season_registrations r join public.profiles p on p.id = r.profile_id
           where r.season_id = v_s and r.status <> 'declined' and not coalesce(p.banned, false)
             and not exists (select 1 from public.roster_spots rs where rs.season_id = v_s and rs.profile_id = r.profile_id)
             and not exists (select 1 from public._tenures_at_game(r.profile_id, v_g.id))
             and not exists (select 1 from public.market_waivers w where w.season_id = v_s and w.profile_id = r.profile_id and w.status = 'open')
             and not public.is_suspended(r.profile_id)
             and not exists (select 1 from public.suspensions su where su.profile_id = r.profile_id and public.suspension_was_running_at(su, v_g.scheduled_at))
             and not exists (select 1 from public.market_pool_requests q where q.profile_id = r.profile_id
                              and (q.team_id = v_a or q.game_id in (v_g.id, v_g2)))
             and not exists (select 1 from public.game_stats gs join public.games g on g.id = gs.game_id
                              where gs.profile_id = r.profile_id and g.season_id = v_s)
           group by r.profile_id order by 2, 1 limit 4) x;
  if coalesce(array_length(v_p, 1), 0) < 4 then raise exception 'P0 FAIL: fewer than four pool players to rehearse with'; end if;
  select r.profile_id into v_p5
    from public.season_registrations r join public.profiles p on p.id = r.profile_id
   where r.season_id = v_s and r.status <> 'declined' and not coalesce(p.banned, false) and r.profile_id <> all (v_p)
     and coalesce(p.gamertag, '') <> '' and public._line_member(v_s, null, p.gamertag) = r.profile_id
     and not exists (select 1 from public.game_stats gs where gs.game_id = v_g.id and lower(coalesce(gs.skater_name, '')) = lower(p.gamertag))
     and not exists (select 1 from public.roster_spots rs where rs.season_id = v_s and rs.profile_id = r.profile_id)
     and not exists (select 1 from public._tenures_at_game(r.profile_id, v_g.id))
     and not exists (select 1 from public.market_waivers w where w.season_id = v_s and w.profile_id = r.profile_id and w.status = 'open')
     and not public.is_suspended(r.profile_id)
     and not exists (select 1 from public.suspensions su where su.profile_id = r.profile_id and public.suspension_was_running_at(su, v_g.scheduled_at))
     and not exists (select 1 from public.market_pool_requests q where q.profile_id = r.profile_id
                      and (q.team_id = v_a or q.game_id in (v_g.id, v_g2)))
     and not exists (select 1 from public.game_stats gs join public.games g on g.id = gs.game_id
                      where gs.profile_id = r.profile_id and g.season_id = v_s)
   order by r.created_at, r.profile_id limit 1;
  if v_p5 is null then raise exception 'P0 FAIL: no fifth pool player whose gamertag names them alone'; end if;
  /* a sixth, for B: never requested by any club at all */
  select r.profile_id into v_p6
    from public.season_registrations r join public.profiles p on p.id = r.profile_id
   where r.season_id = v_s and r.status <> 'declined' and not coalesce(p.banned, false) and r.profile_id <> all (v_p || v_p5)
     and not exists (select 1 from public.roster_spots rs where rs.season_id = v_s and rs.profile_id = r.profile_id)
     and not exists (select 1 from public._tenures_at_game(r.profile_id, v_g.id))
     and not exists (select 1 from public.market_waivers w where w.season_id = v_s and w.profile_id = r.profile_id and w.status = 'open')
     and not public.is_suspended(r.profile_id)
     and not exists (select 1 from public.suspensions su where su.profile_id = r.profile_id and public.suspension_was_running_at(su, v_g.scheduled_at))
     and not exists (select 1 from public.market_pool_requests q where q.profile_id = r.profile_id)
     and not exists (select 1 from public.game_stats gs join public.games g on g.id = gs.game_id
                      where gs.profile_id = r.profile_id and g.season_id = v_s)
   order by r.created_at, r.profile_id limit 1;
  if v_p6 is null then raise exception 'P0 FAIL: no sixth pool player, never requested, to rehearse roster first with'; end if;
  /* a player on another club's roster at the time of the game, not on A, with no line this season */
  select rs.profile_id, t.code into v_px, v_px_club
    from public.roster_spots rs join public.teams t on t.id = rs.team_id
   where rs.season_id = v_s and rs.team_id <> v_a
     and exists (select 1 from public._tenures_at_game(rs.profile_id, v_g.id) tg where tg.team_id = rs.team_id)
     and not exists (select 1 from public._tenures_at_game(rs.profile_id, v_g.id) tg where tg.team_id = v_a)
     and (select count(distinct tg.team_id) from public._tenures_at_game(rs.profile_id, v_g.id) tg) = 1
     and not exists (select 1 from public.game_stats gs join public.games g on g.id = gs.game_id
                      where gs.profile_id = rs.profile_id and g.season_id = v_s)
     and not public.is_suspended(rs.profile_id)
     and not exists (select 1 from public.suspensions su where su.profile_id = rs.profile_id and public.suspension_was_running_at(su, v_g.scheduled_at))
   order by rs.profile_id limit 1;
  if v_px is null then raise exception 'P0 FAIL: no rostered player of another club without a line this season'; end if;
  select array_agg(coalesce(nullif(p.gamertag, ''), nullif(p.display_name, '')) order by x.o) into v_tags
    from unnest(v_p || v_p5 || v_px || v_p6) with ordinality x(id, o) join public.profiles p on p.id = x.id;
  /* A's own players who said yes for the game and did not play, before any probe line: T1's line brings the roster-first
     finding with its own, unless there are none */
  select coalesce(array_agg(o.profile_id order by o.profile_id), '{}'), coalesce(array_agg(o.player order by o.profile_id), '{}')
    into v_leftA, v_tagsA from public._market_camp_left_out(v_g.id, v_a) o;
  v_nA := case when cardinality(v_leftA) > 0 then 2 else 1 end;

  /* T1 no_request */
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  insert into public.game_stats (game_id, team_id, profile_id, position, is_goalie) values (v_g.id, v_a, v_p[1], 'C', false);
  select count(*) into v_n from net.http_request_queue q
   where q.id > v_q0 and q.url = v_hook and convert_from(q.body, 'UTF8') like v_title_like;
  if v_n <> 1 then raise exception 'T1 FAIL: a line for an unrequested pool player queued % notice(s)', v_n; end if;
  select convert_from(q.body, 'UTF8')::jsonb into v_body from net.http_request_queue q
   where q.id > v_q0 and q.url = v_hook and convert_from(q.body, 'UTF8') like v_title_like;
  if coalesce((v_body ->> 'flags')::int, 0) & 4 = 0 then raise exception 'T1 FAIL: the notice lacks the no-preview flag'; end if;
  if v_body -> 'allowed_mentions' -> 'parse' is distinct from '[]'::jsonb
     or coalesce(jsonb_array_length(v_body -> 'allowed_mentions' -> 'roles'), 0) > 1
     or coalesce(v_body -> 'allowed_mentions' -> 'users', '[]'::jsonb) <> '[]'::jsonb then
    raise exception 'T1 FAIL: the notice may ping more than the staff role: %', v_body -> 'allowed_mentions';
  end if;
  v_c1 := v_body ->> 'content';
  if not pg_temp.v587_has(v_c1, '- **Training camp player without an accepted request.** ')
     or not pg_temp.v587_has(v_c1, ' ' || public._market_pool_game_words(v_g.id, v_a) || '. The club made no request for the player for this game. (Rule S2.5) ' || v_link)
     or position(v_link in v_c1) = 0
     or not pg_temp.v587_has(v_c1, v_nA || ' thing' || case when v_nA = 1 then '' else 's' end || ' to check on')
     or pg_temp.v587_has(v_c1, 'On no squad') or pg_temp.v587_has(v_c1, 'Not linked')
     or pg_temp.v587_has(v_c1, '- **Training camp player over an available roster player.** ') <> (v_nA = 2) then
    raise exception 'T1 FAIL: the findings are not the training camp finding (and roster first where A left % out): %',
      cardinality(v_leftA), pg_temp.v587_mask(v_c1, v_tags || v_tagsA, v_g.id);
  end if;
  if (select count(*) from public.admin_audit a where a.action = 'camp_over_roster' and a.target_id = v_g.id::text
        and a.detail ->> 'team' = v_a::text and a.detail -> 'camp' @> to_jsonb(array[v_p[1]])
        and (a.detail -> 'left_out') @> to_jsonb(v_leftA) and to_jsonb(v_leftA) @> (a.detail -> 'left_out'))
     <> (case when v_nA = 2 then 1 else 0 end)
     or (v_nA = 1 and exists (select 1 from public.admin_audit a where a.action = 'camp_over_roster' and a.target_id = v_g.id::text)) then
    raise exception 'T1 FAIL: the roster-first ledger for A does not match the % player(s) A left out', cardinality(v_leftA);
  end if;
  /* the name a camp row is keyed on since this version: the gamertag, else the display name (_market_camp_findings) */
  select coalesce(nullif(p.gamertag, ''), nullif(p.display_name, ''), 'a player') into v_name from public.profiles p where p.id = v_p[1];
  select count(*) into v_au from public.admin_audit a where a.action = 'unrostered_player' and a.target_id = v_g.id::text
     and a.detail ->> 'player' = v_name and a.detail ->> 'camp' = 'no_request' and a.detail ->> 'profile' = v_p[1]::text;
  if v_au <> 1 then raise exception 'T1 FAIL: expected one audit row with camp no_request, found %', v_au; end if;

  /* T2 the game filed again: the line deleted and written back (a re-import or a Stats manager repair; one line per player,
     game and role, game_stats_one_credit_per_game), then the review run once more as a game going final runs it */
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  delete from public.game_stats where game_id = v_g.id and profile_id = v_p[1];
  insert into public.game_stats (game_id, team_id, profile_id, position, is_goalie) values (v_g.id, v_a, v_p[1], 'LW', false);
  perform public.review_game_records(v_g.id);
  select count(*) into v_n from net.http_request_queue q
   where q.id > v_q0 and q.url = v_hook and convert_from(q.body, 'UTF8') like v_title_like;
  select count(*) into v_au from public.admin_audit a where a.action = 'unrostered_player' and a.target_id = v_g.id::text
     and a.detail ->> 'player' = v_name and a.detail ->> 'profile' = v_p[1]::text;
  if v_n <> 0 or v_au <> 1 then raise exception 'T2 FAIL: a line written again queued % notice(s), audit rows now %', v_n, v_au; end if;

  /* T3 not_accepted: the player declined A's request for this game */
  insert into public.market_pool_requests (season_id, game_id, team_id, profile_id, game_at, requested_by, status, answered_at)
    values (v_s, v_g.id, v_a, v_p[2], v_g.scheduled_at, v_p[2], 'declined', v_g.scheduled_at - interval '2 hours');
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  insert into public.game_stats (game_id, team_id, profile_id, position, is_goalie) values (v_g.id, v_a, v_p[2], 'RW', false);
  select count(*), min(convert_from(q.body, 'UTF8')::jsonb ->> 'content') into v_n, v_c3 from net.http_request_queue q
   where q.id > v_q0 and q.url = v_hook and convert_from(q.body, 'UTF8') like v_title_like;
  if v_n <> 1 or not pg_temp.v587_has(v_c3, '. The club asked for this game, but the request was declined by the player. (Rule S2.5) ')
     or not pg_temp.v587_has(v_c3, '1 thing to check on') then
    raise exception 'T3 FAIL: % notice(s): %', v_n, pg_temp.v587_mask(v_c3, v_tags, v_g.id);
  end if;
  if not exists (select 1 from public.admin_audit a where a.action = 'unrostered_player' and a.target_id = v_g.id::text
                   and a.detail ->> 'camp' = 'not_accepted' and a.detail ->> 'profile' = v_p[2]::text) then
    raise exception 'T3 FAIL: no audit row with camp not_accepted';
  end if;

  /* T4 other_game: the player accepted A's request for A's next game */
  insert into public.market_pool_requests (season_id, game_id, team_id, profile_id, game_at, requested_by, status, answered_at)
    select v_s, g.id, v_a, v_p[3], g.scheduled_at, v_p[3], 'accepted', v_g.scheduled_at - interval '2 hours'
      from public.games g where g.id = v_g2;
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  insert into public.game_stats (game_id, team_id, profile_id, position, is_goalie) values (v_g.id, v_a, v_p[3], 'LD', false);
  select count(*), min(convert_from(q.body, 'UTF8')::jsonb ->> 'content') into v_n, v_c4 from net.http_request_queue q
   where q.id > v_q0 and q.url = v_hook and convert_from(q.body, 'UTF8') like v_title_like;
  if v_n <> 1 or not pg_temp.v587_has(v_c4, '. The player accepted the club''s request for a different game, ' || public._market_pool_game_words(v_g2, v_a)
                          || ', not this one. (Rule S2.5) ') or not pg_temp.v587_has(v_c4, '1 thing to check on') then
    raise exception 'T4 FAIL: % notice(s): %', v_n, pg_temp.v587_mask(v_c4, v_tags, v_g.id);
  end if;
  if not exists (select 1 from public.admin_audit a where a.action = 'unrostered_player' and a.target_id = v_g.id::text
                   and a.detail ->> 'camp' = 'other_game' and a.detail ->> 'profile' = v_p[3]::text) then
    raise exception 'T4 FAIL: no audit row with camp other_game';
  end if;

  /* T5 a guest: the player accepted A's request for this game */
  insert into public.market_pool_requests (season_id, game_id, team_id, profile_id, game_at, requested_by, status, answered_at)
    values (v_s, v_g.id, v_a, v_p[4], v_g.scheduled_at, v_p[4], 'accepted', v_g.scheduled_at - interval '2 hours');
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  insert into public.game_stats (game_id, team_id, profile_id, position, is_goalie) values (v_g.id, v_a, v_p[4], 'RD', false);
  select count(*) into v_n from net.http_request_queue q
   where q.id > v_q0 and q.url = v_hook and convert_from(q.body, 'UTF8') like v_title_like;
  if v_n <> 0 or exists (select 1 from public.admin_audit a where a.target_id = v_g.id::text and a.detail ->> 'profile' = v_p[4]::text)
     or exists (select 1 from public._market_camp_box(v_g.id, v_a, v_p[4])) then
    raise exception 'T5 FAIL: a guest raised a finding (% notice(s))', v_n;
  end if;

  /* T6 a player on another club's roster at the time */
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  insert into public.game_stats (game_id, team_id, profile_id, position, is_goalie) values (v_g.id, v_a, v_px, 'C', false);
  select count(*), min(convert_from(q.body, 'UTF8')::jsonb ->> 'content') into v_n, v_c6 from net.http_request_queue q
   where q.id > v_q0 and q.url = v_hook and convert_from(q.body, 'UTF8') like v_title_like;
  if v_n <> 1 or not pg_temp.v587_has(v_c6, ' and was on neither its active roster nor its training camp when the game was played. At the time the player was on '
                          || v_px_club || '. (Rule 4.2)') or pg_temp.v587_has(v_c6, 'Training camp player') then
    raise exception 'T6 FAIL: % notice(s): %', v_n, pg_temp.v587_mask(v_c6, v_tags, v_g.id);
  end if;
  if exists (select 1 from public.admin_audit a where a.action = 'unrostered_player' and a.target_id = v_g.id::text
               and a.detail ->> 'profile' = v_px::text and a.detail ? 'camp') then
    raise exception 'T6 FAIL: a rostered player''s finding carries a camp reason';
  end if;

  /* T7 no Season 1 game */
  select g.id into v_s1g from public.games g
   where not coalesce(public.market_on(g.season_id), false) and g.status = 'final' and g.stage = 'regular'
     and exists (select 1 from public.game_stats gs where gs.game_id = g.id)
   order by g.scheduled_at desc limit 1;
  if v_s1g is null or exists (select 1 from public._market_camp_box(v_s1g, v_a, v_p[1]))
     or exists (select 1 from public._market_camp_findings(v_s1g)) then
    raise exception 'T7 FAIL: the test read a Season 1 game (%)', v_s1g;
  end if;

  /* T8 an unlinked line named as a pool player, as the importer leaves an unrequested one */
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  insert into public.game_stats (game_id, team_id, profile_id, skater_name, position, is_goalie)
    values (v_g.id, v_a, null, v_tags[5], 'C', false) returning id into v_line;
  if (select gs.profile_id from public.game_stats gs where gs.id = v_line) is not null then
    raise exception 'T8 FAIL: a trigger linked the probe line, so it does not stand for an unlinked one';
  end if;
  select count(*), min(convert_from(q.body, 'UTF8')::jsonb ->> 'content') into v_n, v_c8 from net.http_request_queue q
   where q.id > v_q0 and q.url = v_hook and convert_from(q.body, 'UTF8') like v_title_like;
  if v_n <> 1 or not pg_temp.v587_has(v_c8, '1 thing to check on')
     or not pg_temp.v587_has(v_c8, '- **Training camp player without an accepted request.** ') or not pg_temp.v587_has(v_c8, ' played for the ')
     or not pg_temp.v587_has(v_c8, '. The club made no request for the player for this game. (Rule S2.5) ')
     or pg_temp.v587_has(v_c8, 'Not linked to a member') then
    raise exception 'T8 FAIL: % notice(s): %', v_n, pg_temp.v587_mask(v_c8, v_tags, v_g.id);
  end if;
  if not exists (select 1 from public.admin_audit a where a.action = 'unrostered_player' and a.target_id = v_g.id::text
                   and a.detail ->> 'camp' = 'no_request' and a.detail ->> 'profile' = v_p5::text) then
    raise exception 'T8 FAIL: no audit row with camp no_request for the unlinked line''s player';
  end if;

  /* T9 an unlinked line nobody's name matches */
  v_rand := 'zzv587probe' || substr(md5(clock_timestamp()::text || 'nine'), 1, 10);
  if public._line_member(v_s, null, v_rand) is not null then raise exception 'P0 FAIL: the random probe name matched a member'; end if;
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  insert into public.game_stats (game_id, team_id, profile_id, skater_name, position, is_goalie) values (v_g.id, v_a, null, v_rand, 'LW', false);
  select count(*), min(convert_from(q.body, 'UTF8')::jsonb ->> 'content') into v_n, v_c9 from net.http_request_queue q
   where q.id > v_q0 and q.url = v_hook and convert_from(q.body, 'UTF8') like v_title_like;
  if v_n <> 1 or not pg_temp.v587_has(v_c9, '1 thing to check on')
     or not pg_temp.v587_has(v_c9, '- **Not linked to a member.** ' || v_a_code || ' has 1 box score line the league could not match to anyone: ' || v_rand || '. ')
     or pg_temp.v587_has(v_c9, 'Training camp player') then
    raise exception 'T9 FAIL: % notice(s): %', v_n, pg_temp.v587_mask(v_c9, v_tags, v_g.id);
  end if;

  /* T13 roster first: a guest of B's while one of B's own players who said yes for the game did not play */
  select coalesce(array_agg(o.profile_id order by o.profile_id), '{}') into v_leftB from public._market_camp_left_out(v_g.id, v_b) o;
  v_made := 'on record';
  if cardinality(v_leftB) = 0 then
    /* none on record: one of B's players at the game, without a line in it and with an answer row for the week, says yes */
    select h.pid into v_hb
      from (select distinct rt.profile_id as pid from public.roster_tenures rt
             where rt.team_id = v_b and rt.season_id = v_s
               and exists (select 1 from public._tenures_at_game(rt.profile_id, v_g.id) t
                            where t.team_id = v_b and coalesce(t.squad::text, '') <> 'tc'
                              and t.joined_at <= v_g.scheduled_at and (t.left_at is null or t.left_at > v_g.scheduled_at))) h
     where not exists (select 1 from public.game_stats gs where gs.game_id = v_g.id and gs.profile_id = h.pid)
       and not coalesce((select p.banned from public.profiles p where p.id = h.pid), false)
       and not exists (select 1 from public.suspensions su where su.profile_id = h.pid and su.scope in ('play', 'both')
                        and public.suspension_was_running_at(su, v_g.scheduled_at))
       and exists (select 1 from public.availability a where a.season_id = v_s and a.profile_id = h.pid and a.week_key = v_wk)
     order by h.pid limit 1;
    if v_hb is null then raise exception 'P0 FAIL: B has no player at the game without a line and with an answer row for the week'; end if;
    update public.availability a
       set nights = jsonb_set(case when jsonb_typeof(a.nights) = 'object' then a.nights else '{}'::jsonb end, array[v_nk],
             (case when jsonb_typeof(a.nights -> v_nk) = 'object' then a.nights -> v_nk else '{}'::jsonb end)
             || jsonb_build_object('games', (case when jsonb_typeof(a.nights -> v_nk -> 'games') = 'object'
                                                  then a.nights -> v_nk -> 'games' else '{}'::jsonb end)
                                            || jsonb_build_object(v_g.id::text, 'yes')))
     where a.season_id = v_s and a.profile_id = v_hb and a.week_key = v_wk;
    if not public.available_for_game(v_hb, v_g.id) then
      raise exception 'T13 FAIL: a yes written to night % of week % does not read as a yes for the game', v_nk, v_wk;
    end if;
    select coalesce(array_agg(o.profile_id order by o.profile_id), '{}') into v_leftB from public._market_camp_left_out(v_g.id, v_b) o;
    if v_leftB <> array[v_hb] then
      raise exception 'T13 FAIL: B''s player who said yes and has no line is not the one player left out (% left out)', cardinality(v_leftB);
    end if;
    v_made := 'made for the probe';
  end if;
  insert into public.market_pool_requests (season_id, game_id, team_id, profile_id, game_at, requested_by, status, answered_at)
    values (v_s, v_g.id, v_b, v_p6, v_g.scheduled_at, v_p6, 'accepted', v_g.scheduled_at - interval '2 hours');
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  insert into public.game_stats (game_id, team_id, profile_id, position, is_goalie) values (v_g.id, v_b, v_p6, 'LW', false);
  /* every member B's roster-first finding names (its camp players, a real guest of B's included, and the players left out)
     joins the mask, by the name the finding gives them */
  select coalesce(array_agg(coalesce(nullif(p.gamertag, ''), nullif(p.display_name, ''), 'a player')), '{}') into v_tagsB
    from public.profiles p
   where p.id = any (v_leftB || coalesce((select o.camp || o.left_out from public._market_camp_over_roster(v_g.id) o where o.team_id = v_b), '{}'));
  select count(*), min(convert_from(q.body, 'UTF8')::jsonb ->> 'content') into v_n, v_c13 from net.http_request_queue q
   where q.id > v_q0 and q.url = v_hook and convert_from(q.body, 'UTF8') like v_title_like;
  if v_n <> 1 or not pg_temp.v587_has(v_c13, '1 thing to check on')
     or not pg_temp.v587_has(v_c13, '- **Training camp player over an available roster player.** ')
     or not pg_temp.v587_has(v_c13, ' played for the ')
     or not pg_temp.v587_has(v_c13, ', on the club''s roster and marked available for this game, did not play. A club must play its available rostered players, at any position, before any training camp pool player. (Rule S2.5) ' || v_link_b)
     or position(v_link_b in v_c13) = 0
     or pg_temp.v587_has(v_c13, 'Training camp player without an accepted request') then
    raise exception 'T13 FAIL: % notice(s): %', v_n, pg_temp.v587_mask(v_c13, v_tags || v_tagsB, v_g.id);
  end if;
  if (select count(*) from public.admin_audit a where a.action = 'camp_over_roster' and a.target_id = v_g.id::text
        and a.detail ->> 'team' = v_b::text and a.detail -> 'camp' @> to_jsonb(array[v_p6])
        and (a.detail -> 'left_out') @> to_jsonb(v_leftB) and to_jsonb(v_leftB) @> (a.detail -> 'left_out')) <> 1 then
    raise exception 'T13 FAIL: expected one camp_over_roster row for B naming the guest and the % player(s) left out', cardinality(v_leftB);
  end if;
  if exists (select 1 from public.admin_audit a where a.action = 'unrostered_player' and a.target_id = v_g.id::text
               and a.detail ->> 'profile' = v_p6::text) then
    raise exception 'T13 FAIL: the guest was also logged as a training camp player without an accepted request';
  end if;

  /* T14 B's game filed again */
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  delete from public.game_stats where game_id = v_g.id and profile_id = v_p6;
  insert into public.game_stats (game_id, team_id, profile_id, position, is_goalie) values (v_g.id, v_b, v_p6, 'RW', false);
  perform public.review_game_records(v_g.id);
  select count(*) into v_n from net.http_request_queue q
   where q.id > v_q0 and q.url = v_hook and convert_from(q.body, 'UTF8') like v_title_like;
  select count(*) into v_au from public.admin_audit a where a.action = 'camp_over_roster' and a.target_id = v_g.id::text
     and a.detail ->> 'team' = v_b::text;
  if v_n <> 0 or v_au <> 1 then raise exception 'T14 FAIL: B''s game filed again queued % notice(s), roster-first rows for B now %', v_n, v_au; end if;
  v_rand2 := 'zzv587probe' || substr(md5(clock_timestamp()::text || 'fourteen'), 1, 10);
  if public._line_member(v_s, null, v_rand2) is not null then raise exception 'P0 FAIL: the second random probe name matched a member'; end if;
  insert into public.game_stats (game_id, team_id, profile_id, skater_name, position, is_goalie) values (v_g.id, v_b, null, v_rand2, 'D', false);
  if (select count(*) from public._market_camp_over_roster(v_g.id) o where o.team_id = v_b
        and position('(Rule S2.5) The club''s box score also has a line the league could not match to a member, which may be one of theirs. ' || v_link_b in o.line) > 0) <> 1 then
    raise exception 'T14 FAIL: the roster-first finding for B does not say its box score has a line the league could not match';
  end if;

  /* T15 nobody left out: each player T13 read as left out plays for B */
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  insert into public.game_stats (game_id, team_id, profile_id, position, is_goalie) select v_g.id, v_b, x, 'C', false from unnest(v_leftB) x;
  if exists (select 1 from public._market_camp_left_out(v_g.id, v_b))
     or exists (select 1 from public._market_camp_over_roster(v_g.id) o where o.team_id = v_b) then
    raise exception 'T15 FAIL: B''s players with a line in the game are still read as left out';
  end if;
  select count(*) into v_n from net.http_request_queue q
   where q.id > v_q0 and q.url = v_hook and convert_from(q.body, 'UTF8') like v_title_like;
  if v_n <> 0 then raise exception 'T15 FAIL: lines for B''s own players queued % notice(s)', v_n; end if;

  /* T10 the same game as a playoff game */
  update public.games set stage = 'playoff' where id = v_g.id;
  select c.why into v_why from public._market_camp_box(v_g.id, v_a, v_p[4]) c;
  if v_why is distinct from 'playoffs' then raise exception 'T10 FAIL: the guest in a playoff game reads %', coalesce(v_why, 'no finding'); end if;
  v_rand2 := 'zzv587probe' || substr(md5(clock_timestamp()::text || 'ten'), 1, 10);
  /* the game's own pool players (its guests), now playoffs findings too: in all, and those not yet logged, which the notice
     carries; their names join the mask */
  select count(*), count(*) filter (where not exists (select 1 from public.admin_audit a where a.action in ('unrostered_player','unrostered_cleared')
                                                       and a.target_id = v_g.id::text
                                                       and case when a.detail ? 'profile' then a.detail->>'profile' = f.profile_id::text
                                                                else a.detail->>'player' = f.player end)),
         coalesce(array_agg(f.player), '{}')
    into v_real_all, v_real_new, v_tags10
    from public._market_camp_findings(v_g.id) f where f.profile_id <> all (v_p || v_p5 || v_p6);
  v_tags10 := v_tags || v_tagsA || v_tagsB || v_tags10;
  v_n10 := 2 + v_real_new;
  select coalesce(max(id), 0) into v_q0 from net.http_request_queue;
  insert into public.game_stats (game_id, team_id, profile_id, skater_name, position, is_goalie) values (v_g.id, v_b, null, v_rand2, 'RW', false);
  select count(*), min(convert_from(q.body, 'UTF8')::jsonb ->> 'content') into v_n, v_c10 from net.http_request_queue q
   where q.id > v_q0 and q.url = v_hook and convert_from(q.body, 'UTF8') like v_title_like;
  if v_n <> 1 or not pg_temp.v587_has(v_c10, v_n10 || ' thing' || case when v_n10 = 1 then '' else 's' end || ' to check on ')
     or not pg_temp.v587_has(v_c10, '- **Training camp player in a playoff game.** ') or not pg_temp.v587_has(v_c10, ' played for the ')
     or not pg_temp.v587_has(v_c10, '. No pool player plays in the playoffs. (Rule S2.7) ' || v_link)
     or pg_temp.v587_has(v_c10, 'Not linked') or pg_temp.v587_has(v_c10, 'On no squad') then
    raise exception 'T10 FAIL: % notice(s), % expected finding(s): %', v_n, v_n10, pg_temp.v587_mask(v_c10, v_tags10, v_g.id);
  end if;
  if (select count(*) from public.admin_audit a where a.action = 'unrostered_player' and a.target_id = v_g.id::text
        and a.detail ->> 'camp' = 'playoffs' and a.detail ->> 'profile' in (v_p[4]::text, v_p6::text)) <> 2 then
    raise exception 'T10 FAIL: the two guests do not each have one audit row with camp playoffs';
  end if;
  select count(*), count(*) filter (where f.why = 'playoffs') into v_n, v_k from public._market_camp_findings(v_g.id) f;
  if v_n <> 6 + v_real_all or v_k <> v_n then
    raise exception 'T10 FAIL: % finding(s) in the playoff game, % of them playoffs (expected %, all playoffs)', v_n, v_k, 6 + v_real_all;
  end if;
  if exists (select 1 from public._market_camp_over_roster(v_g.id)) then
    raise exception 'T10 FAIL: roster first reads a playoff game';
  end if;

  /* T11 _line_member against the relink's old count */
  select count(*) filter (where o.c = 1 and n.m = gs.profile_id), count(*) filter (where o.c = 1 and n.m is distinct from gs.profile_id),
         count(*) filter (where (o.c = 1) is distinct from (n.m is not null)
                             or (o.c = 1 and not exists (select 1 from public.profiles p2 where p2.id = n.m)))
    into v_both, v_oldonly, v_newonly
    from public.game_stats gs
    cross join lateral (select count(distinct p.id) as c from public.profiles p
                         where (gs.ea_player_id is not null and p.ea_player_id = gs.ea_player_id)
                            or lower(coalesce(gs.skater_name, '')) in (lower(coalesce(p.ea_id, '')), lower(coalesce(p.platform_gamertag, '')), lower(coalesce(p.gamertag, '')))
                            or exists (select 1 from public.season_registrations sr where sr.profile_id = p.id and sr.season_id = v_s
                                        and lower(coalesce(gs.skater_name, '')) in (lower(coalesce(sr.ea_id, '')), lower(coalesce(sr.platform_gamertag, ''))))) o
    cross join lateral (select public._line_member(v_s, gs.ea_player_id, gs.skater_name) as m) n
   where gs.game_id = any (v_night) and gs.profile_id is not null
     and gs.id not in (select x.id from public.game_stats x where x.game_id = v_g.id and x.profile_id = any (v_p || v_p5 || v_px || v_p6 || v_leftB));
  if v_newonly <> 0 then raise exception 'T11 FAIL: _line_member and the old count disagree on % line(s)', v_newonly; end if;

  /* T12 the relink still links */
  select s.id into v_active from public.seasons s where s.status = 'active' order by s.number limit 1;
  if v_active is distinct from v_s then
    v_t12 := 'skipped: the active season is not the current season';
  else
    for v_rl in select gs.id, gs.profile_id from public.game_stats gs
                 where gs.game_id = any (v_night) and gs.game_id <> v_g.id and gs.profile_id is not null
                   and public._line_member(v_s, gs.ea_player_id, gs.skater_name) = gs.profile_id
                   and (select count(*) from public.game_stats x where x.game_id = gs.game_id and x.profile_id = gs.profile_id) = 1
                   and exists (select 1 from public._club_evidence(gs.profile_id, gs.team_id, gs.game_id) e where e.how = 'roster')
                   /* found in the review of the rework: a line with no EA persona, or a member who has one already, so the
                      relink stamps none and guard_profile_role has nothing to refuse */
                   and (gs.ea_player_id is null or exists (select 1 from public.profiles p where p.id = gs.profile_id and p.ea_player_id is not null))
                   /* its first evidence row, and a line played in that spot's position group, so T12 proves the link alone */
                   and exists (select 1 from (select e.pos, e.squad from public._club_evidence(gs.profile_id, gs.team_id, gs.game_id) e limit 1) e1
                                where coalesce(e1.squad::text, '') = 'tc'
                                   or case when e1.pos::text = 'G' then 'G' when e1.pos::text in ('D', 'LD', 'RD') then 'D' else 'F' end
                                    = case when gs.is_goalie then 'G' when gs.position::text in ('D', 'LD', 'RD') then 'D' else 'F' end)
                 order by gs.game_id, gs.id limit 3 loop
      v_t12_n := v_t12_n + 1;
      update public.game_stats set profile_id = null where id = v_rl.id;
      v_k := public._relink_member_lines(v_rl.profile_id, 'v5.87 rehearsal');
      if (select x.profile_id from public.game_stats x where x.id = v_rl.id) = v_rl.profile_id then
        v_t12 := 'an unlinked rostered line relinked (' || v_k || ' line(s) linked)';
        exit;
      end if;
    end loop;
    if v_t12_n = 0 then raise exception 'T12 FAIL: no rostered player''s Opening Night line fits the selection'; end if;
    if v_t12 is null then raise exception 'T12 FAIL: the relink linked none of % rostered player line(s) unlinked', v_t12_n; end if;
  end if;

  /* T16 a line outside the member's position group is credited: the relink holds no line to a group (Rule 6.3 as this
     version leaves it, question 7 of the position rulings of 2026-12-17), and no lock is set or read here */
  if v_active is distinct from v_s then
    v_t16 := 'skipped: the active season is not the current season';
  else
    for v_rl in select gs.id, gs.profile_id, coalesce(gs.is_goalie, false) as in_goal from public.game_stats gs
                 where gs.game_id = any (v_night) and gs.game_id <> v_g.id and gs.profile_id is not null
                   and public._line_member(v_s, gs.ea_player_id, gs.skater_name) = gs.profile_id
                   and (select count(*) from public.game_stats x where x.game_id = gs.game_id and x.profile_id = gs.profile_id) = 1
                   and not public._market_camp_player(gs.game_id, gs.profile_id)
                   /* found in the review of the rework: a line with no EA persona, or a member who has one already, so the
                      relink stamps none and guard_profile_role has nothing to refuse */
                   and (gs.ea_player_id is null or exists (select 1 from public.profiles p where p.id = gs.profile_id and p.ea_player_id is not null))
                   /* a roster stint other than Season 1's camp, held in the line's own role, so the moved line lands outside
                      the stint's group: a skater's stint and a line in goal, or a goalie's stint and a line at center */
                   and exists (select 1 from (select e.how, e.pos, e.squad from public._club_evidence(gs.profile_id, gs.team_id, gs.game_id) e limit 1) e1
                                where e1.how = 'roster' and coalesce(e1.squad::text, '') <> 'tc'
                                  and (e1.pos::text = 'G') = coalesce(gs.is_goalie, false))
                 order by gs.game_id, gs.id limit 3 loop
      v_t16_n := v_t16_n + 1;
      if v_rl.in_goal then
        update public.game_stats set profile_id = null, is_goalie = false, position = 'C' where id = v_rl.id;
      else
        update public.game_stats set profile_id = null, is_goalie = true, position = 'G' where id = v_rl.id;
      end if;
      v_k := public._relink_member_lines(v_rl.profile_id, 'v5.87 rehearsal');
      if (select x.profile_id from public.game_stats x where x.id = v_rl.id) = v_rl.profile_id then
        v_t16 := 'a rostered player''s line moved ' || case when v_rl.in_goal then 'out of goal' else 'into goal' end
                 || ' credited (' || v_k || ' line(s) linked, on try ' || v_t16_n || ' of 3)';
        exit;
      end if;
    end loop;
    if v_t16_n = 0 then
      raise exception 'T16 FAIL: no rostered player''s Opening Night line fits the selection';
    end if;
    if v_t16 is null then
      raise exception 'T16 FAIL: the relink credited none of % rostered player line(s) moved outside their position group', v_t16_n;
    end if;
  end if;

  /* T17 a suspension read as it stood at puck drop (public.suspension_was_running_at), on rows built in memory, so no
     suspension is written: a date suspension served since still counts at a game it covered, and not after it ended; one
     lifted before puck drop does not count, one lifted after it does; one issued after puck drop does not; a warning never
     does; and public.suspension_running_at alone reads the served one as not running */
  v_su := jsonb_populate_record(null::public.suspensions, jsonb_build_object('id', gen_random_uuid(), 'status', 'served',
            'mode', 'date', 'scope', 'play', 'created_at', v_g.scheduled_at - interval '2 days', 'ends_at', v_g.scheduled_at + interval '1 hour'));
  if not public.suspension_was_running_at(v_su, v_g.scheduled_at) or public.suspension_running_at(v_su, v_g.scheduled_at)
     or public.suspension_was_running_at(v_su, v_g.scheduled_at + interval '2 hours') then
    raise exception 'T17 FAIL: a date suspension served since is not read as it stood at puck drop';
  end if;
  v_su.status := 'lifted'; v_su.lifted_at := v_g.scheduled_at - interval '1 hour';
  if public.suspension_was_running_at(v_su, v_g.scheduled_at) then
    raise exception 'T17 FAIL: a suspension lifted before puck drop reads as running then';
  end if;
  v_su.lifted_at := v_g.scheduled_at + interval '1 hour';
  if not public.suspension_was_running_at(v_su, v_g.scheduled_at) then
    raise exception 'T17 FAIL: a suspension lifted after puck drop does not read as running then';
  end if;
  v_su.status := 'active'; v_su.lifted_at := null; v_su.created_at := v_g.scheduled_at + interval '1 hour';
  if public.suspension_was_running_at(v_su, v_g.scheduled_at) then
    raise exception 'T17 FAIL: a suspension issued after puck drop reads as running then';
  end if;
  v_su.created_at := v_g.scheduled_at - interval '2 days'; v_su.mode := 'warning';
  if public.suspension_was_running_at(v_su, v_g.scheduled_at) then
    raise exception 'T17 FAIL: a warning reads as a suspension';
  end if;
  /* found in the final review, 2026-12-17: a date suspension shortened after the game (edit_suspension) to end before it
     reads by the length it had at puck drop, which its 'suspension_changed' audit row keeps. The rows are written here, in
     this rolled-back transaction only: the first at the transaction's own time (now(), after the probe game), the second
     an hour before puck drop. */
  v_su := jsonb_populate_record(null::public.suspensions, jsonb_build_object('id', gen_random_uuid(), 'status', 'served',
            'mode', 'date', 'scope', 'play', 'created_at', v_g.scheduled_at - interval '2 days', 'ends_at', v_g.scheduled_at - interval '1 day'));
  if public.suspension_was_running_at(v_su, v_g.scheduled_at) then
    raise exception 'T17 FAIL: a date suspension that ended before puck drop reads as running then';
  end if;
  insert into public.admin_audit (action, target_type, target_id, detail)
  values ('suspension_changed', 'suspension', v_su.id::text,
          jsonb_build_object('games_total', null, 'ends_at', now() + interval '7 days', 'until_season', null, 'reason', 'v5.87 rehearsal'));
  if not public.suspension_was_running_at(v_su, v_g.scheduled_at) then
    raise exception 'T17 FAIL: a date suspension shortened after puck drop reads by its new length at that game';
  end if;
  if public.suspension_was_running_at(v_su, now() + interval '1 minute') then
    raise exception 'T17 FAIL: a shortened suspension reads by the length it replaced after the change';
  end if;
  v_su.id := gen_random_uuid();
  insert into public.admin_audit (action, target_type, target_id, detail, created_at)
  values ('suspension_changed', 'suspension', v_su.id::text,
          jsonb_build_object('games_total', null, 'ends_at', now() + interval '7 days', 'until_season', null, 'reason', 'v5.87 rehearsal'),
          v_g.scheduled_at - interval '1 hour');
  if public.suspension_was_running_at(v_su, v_g.scheduled_at) then
    raise exception 'T17 FAIL: a length changed before puck drop is not the length at puck drop';
  end if;

  /* END: a training camp check that could not run on the probe games fails the rehearsal, whatever the steps found */
  if exists (select 1 from public.admin_audit a where a.action = 'camp_check_failed' and a.target_id in (v_g.id::text, v_g2::text)) then
    raise exception 'END FAIL: a training camp check could not run on the probe games: %',
      (select string_agg(distinct left(a.detail ->> 'error', 200), '; ') from public.admin_audit a
        where a.action = 'camp_check_failed' and a.target_id in (v_g.id::text, v_g2::text));
  end if;

  raise exception 'REHEARSAL OK: B Opening Night: % linked and % unlinked lines, % training camp finding(s)%, % of them new, % roster-first finding(s)%, % of them new, the review of the 12 games wrote % audit row(s), % of them training camp rows, and queued % notice(s) (%); R %; T1 (A left % out) %; T2 0 notices, 1 audit row; T3 %; T4 %; T5 0 notices, no finding; T6 %; T7 no finding in a Season 1 game; T8 %; T9 %; T13 (% left out, %) %; T14 0 notices, 1 roster-first row, then the unmatched-line sentence for B; T15 nobody left out, nothing found, 0 notices; T10 %, then % playoffs findings in the game (the six probe players and % guest(s) of its own), no roster first; T11 % Opening Night lines read alike, % linked line(s) whose name points to another single member; T12 %; T16 %; T17 a suspension read as it stood at puck drop (served since, lifted before and after, issued after, a warning, shortened after the game, changed before it)',
    v_lines, v_unl, v_hits, coalesce(' (' || v_hit_list || ')', ''), v_new, v_hits2, coalesce(' (' || v_hit_list2 || ')', ''), v_new2,
    v_aud1 - v_aud0, v_own1 - v_own0 + v_cor1 - v_cor0, v_on_posts, coalesce(v_heads, 'no notice'), v_rs, cardinality(v_leftA),
    pg_temp.v587_mask(v_c1, v_tags || v_tagsA, v_g.id),
    pg_temp.v587_mask(substr(v_c3, position('- **' in v_c3)), v_tags, v_g.id),
    pg_temp.v587_mask(substr(v_c4, position('- **' in v_c4)), v_tags, v_g.id),
    pg_temp.v587_mask(substr(v_c6, position('- **' in v_c6)), v_tags, v_g.id),
    pg_temp.v587_mask(substr(v_c8, position('- **' in v_c8)), v_tags, v_g.id),
    pg_temp.v587_mask(substr(v_c9, position('- **' in v_c9)), v_tags, v_g.id),
    cardinality(v_leftB), v_made, pg_temp.v587_mask(substr(v_c13, position('- **' in v_c13)), v_tags || v_tagsB, v_g.id),
    pg_temp.v587_mask(substr(v_c10, position('- **' in v_c10)), v_tags10, v_g.id), 6 + v_real_all, v_real_all,
    v_both, v_oldonly, v_t12, v_t16;
end $probe$;
