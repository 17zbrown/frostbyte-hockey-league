/* v5.90 (2026-12-17): a finding in the staff notifications channel when a box score records a Season 2 training camp pool
   player for a club without that club's request for that game, accepted by the player, or records a pool player in any
   playoff game; a finding when a club played a training camp player in a regular-season game while one of its own rostered
   players who said yes for that game did not play; one finding per game and player (per game and club for the second);
   and the Opening Night backfill.
   Numbering: built and rehearsed as v5.83, applied as v5.87 (migration v587_unrequested_camp_player), shipped as v5.90
   (other sessions shipped v5.88 and v5.89 first). The record, the live functions and the pins on their text keep v5.87, as
   applied; the site, the changelog and this file's name say v5.90.
   Commissioner, 2026-12-17 (relayed by the main session): "also can you send a notification to the staff notifications
   channel if a TC was recorded in a box score without being requested and accepted, and scheduled for the game?" Then:
   "including any from last night". Then two rulings the same day: "A team MUST play a roster player over a training camp
   player regardless of position as long as they are available." And: "remember, there is no position lock, so any player
   can play any position at the end of the day".
   The behavior was proved on production in a rolled-back rehearsal (sql/2026-12-17-unrequested-camp-player-alert-v587
   .rehearsal.sql, its results recorded in the record). This file pins what reading the source can check:
   1. The database record: the seven new functions and their grants, v5.85's reading of an answer called as it stands (its
      body pinned), the relink's one reading
      of a line's member, the pool test, the camp test's cases and words, roster first and its words, the review's two
      passes, their ledgers and their fence, the playoff routing, the self-checks, the rehearsal, the apply and the Opening
      Night check.
   2. What the checks lean on: the importer unlinks a pool player who was on none of the club's lineups (so unlinked lines
      are read), and files a game's box score in one statement (so "did not play" is read from a whole box score).
   3. Rules 6.3, S2.5 and 4.2 in the rendered book (both formats) and the Season 2 site's copy: Rule 6.3's position group
      sentence gone (the commissioner's approval of question 7 of the position rulings of 2026-12-17), the rulebook
      session's S2.5 and 4.2 sentences in place; and the changelog entry, found by its version. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const code = (b) => b.replace(/\/\*[\s\S]*?\*\//g, "");   /* a body without its comments */
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

console.log("1. The database record");
const SQLF = "sql/2026-12-17-unrequested-camp-player-alert-v587.sql", sql = R(SQLF), reh = R("sql/2026-12-17-unrequested-camp-player-alert-v587.rehearsal.sql");
const fnBody = (head) => { const i = sql.indexOf(head); return i < 0 ? "" : sql.slice(i, sql.indexOf("$f$;", i) + 4); };
const lineMember = fnBody("create function public._line_member(p_season uuid, p_ea_player_id text, p_skater_name text)");
const pool = fnBody("create function public._market_camp_player(p_game uuid, p_profile uuid)");
const box = fnBody("create function public._market_camp_box(p_game uuid, p_team uuid, p_profile uuid)");
const finds = fnBody("create function public._market_camp_findings(p_game uuid)");
const leftOut = fnBody("create function public._market_camp_left_out(p_game uuid, p_team uuid)");
const over = fnBody("create function public._market_camp_over_roster(p_game uuid)");
const wasRun = fnBody("create function public.suspension_was_running_at(s public.suspensions, p_at timestamptz)");
const NEW = [lineMember, pool, box, finds, leftOut, over, wasRun];
A("seven new functions, each a stable SECURITY DEFINER with an empty search_path, granted to nobody",
  /returns uuid\s+language sql stable security definer set search_path to ''/.test(lineMember)
  && /returns boolean\s+language sql stable security definer set search_path to ''/.test(pool)
  && /returns table \(why text, line text\)\s+language plpgsql stable security definer set search_path to ''/.test(box)
  && /returns table \(team_id uuid, profile_id uuid, player text, club text, why text, line text, lines uuid\[\]\)\s+language sql stable security definer set search_path to ''/.test(finds)
  && /returns table \(profile_id uuid, player text\)\s+language sql stable security definer set search_path to ''/.test(leftOut)
  && /returns table \(team_id uuid, club text, line text, camp uuid\[\], left_out uuid\[\]\)\s+language plpgsql stable security definer set search_path to ''/.test(over)
  && /returns boolean\s+language sql stable security definer set search_path to ''/.test(wasRun)
  && ["_line_member(uuid, text, text)", "_market_camp_player(uuid, uuid)", "_market_camp_box(uuid, uuid, uuid)", "_market_camp_findings(uuid)",
      "_market_camp_left_out(uuid, uuid)", "_market_camp_over_roster(uuid)", "suspension_was_running_at(public.suspensions, timestamptz)"]
    .every((f) => sql.includes("revoke all on function public." + f + " from public, anon, authenticated;"))
  && !/grant [^;]*on function public\.(_line_member|_market_camp_\w+|available_for_game|suspension_was_running_at)\(/i.test(sql));
A("...and none of them posts or writes: no staff door, webhook, HTTP call, audit row, insert, update or delete (the words the self-check refuses)",
  NEW.every((b) => b.length > 300 && !/(notify_|discord_http_post|net\.http_|log_admin_action|insert |update |delete )/i.test(b)));
/* the relink's member rule (sql/2026-10-15-two-way-stats-v408.sql), read with the line's columns as parameters */
const v408 = R("sql/2026-10-15-two-way-stats-v408.sql");
const oldRule = v408.slice(v408.indexOf("     where (r.ea_player_id is not null and p.ea_player_id = r.ea_player_id)"), v408.indexOf("    continue when v_cands <> 1;"));
const asParams = oldRule.replace(/r\.ea_player_id/g, "p_ea_player_id").replace(/r\.skater_name/g, "p_skater_name").replace(/v_season/g, "p_season")
  .replace(/;\s*$/, "").split("\n").map((l) => l.trim()).join(" ");
A("_line_member is the relink's v4.08 rule, word for word with the line's columns as parameters: the one member, else null",
  oldRule.length > 300 && lineMember.split("\n").map((l) => l.trim()).join(" ").includes(asParams)
  && lineMember.includes("select case when count(distinct p.id) = 1 then (array_agg(distinct p.id))[1] end"), asParams);
A("the relink asks it, its own count gone: the old block and its variables are the patch's anchors, the call its replacement",
  sql.includes("select pg_temp.v587_patch('public._relink_member_lines(uuid,text)',")
  && sql.includes("array[$a$ n int := 0; v_cands int;\n        v_pos text; v_squad text; v_grp text; v_rowgrp text; v_how text;$a$,")
  && sql.includes("    continue when v_cands <> 1;$a$,") && sql.includes("array[$b$ n int := 0;$b$,")
  && sql.includes("    continue when public._line_member(v_season, r.ea_player_id, r.skater_name) is distinct from p_profile;$b$,"));
const relinkCall = sql.slice(sql.indexOf("select pg_temp.v587_patch('public._relink_member_lines(uuid,text)',"), sql.indexOf("-- 3. a training camp pool player at a game"));
const v414c = R("sql/2026-10-15-tenure-fixes-v414.sql");
/* v5.87: the commissioner, 2026-12-17, approving question 7 of the position rulings ("Approve all (a)"): "Delete that sentence
   in the book and the rule in the database together, so the line is credited like any other." Ruling 1 of that day: "there is
   no position lock, so any player can play any position at the end of the day ... the game would still count towards your
   stats." Found first by a teammate's read-only sweep the same day */
const newHalf = relinkCall.slice(relinkCall.indexOf("],\n  array[$b$"));
const sqlCode = sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "");   /* the record without its comments */
A("the relink holds no line to a position group: the test v4.14c left is the anchor, the club evidence stays as a test of a row alone, and nothing of the group test, the lock or a pool exemption is left",
  relinkCall.indexOf("select pg_temp.v587_patch") === 0 && newHalf.length > 500
  && relinkCall.includes("$a$       or that club's own lineup for the game naming him; a traded or waived player's line for his former club counts),")
  && relinkCall.includes("    continue when coalesce(v_squad, '') <> 'tc' and v_grp <> v_rowgrp;$a$,")
  && v414c.includes("  b2 text := $b$    continue when coalesce(v_squad, '') <> 'tc' and v_grp <> v_rowgrp;$b$;")
  && newHalf.includes("    perform 1 from public._club_evidence(p_profile, r.team_id, r.game_id) limit 1;\n    continue when not found;$b$,")
  && !/v_grp|v_rowgrp|v_squad|v_pos|position_locks_on|_market_camp_player/.test(newHalf)
  && count(relinkCall, "    continue when not found;") === 2
  && newHalf.includes("\"Delete that sentence in the book and the rule in the database together, so the line is\n       credited like any other.\"")
  && !/naming him|for his former club/.test(newHalf));
A("...a link's audit row says so, the record reads no lock and asks for none, and its self-check refuses any of the group test left",
  relinkCall.includes("$a$'how', 'automatic four-way check (v4.08; club at the time of the game, v4.14)'$a$],")
  && relinkCall.includes("$b$'how', 'automatic four-way check (v4.08; club at the time of the game, v4.14; at any position, v5.87)'$b$]);")
  && !/position_locks_on\(|position_locks\s*=/.test(sqlCode)
  && sql.includes("  s := 'perform 1 from public._club_evidence(p_profile, r.team_id, r.game_id) limit 1;';")
  && sql.includes("     or v_rel ~ '(v_grp|v_rowgrp|v_squad|v_pos|position_locks_on|_market_camp_player)'")
  && sql.includes("    raise exception 'v5.87 check: _relink_member_lines still holds a line to a position group, asks the club evidence otherwise than once, or lost its audit words';"));
A("the patch helper is the v4.59 one: every anchor exactly once, one create, the old body back byte for byte, the live body shown on a miss",
  sql.includes("create or replace function pg_temp.v587_patch(p_fn text, p_old text[], p_new text[]) returns void")
  && sql.includes("if v_back <> v_old then") && sql.includes("LIVE BODY: %"));
A("THE pool test (_market_camp_player): a market season, on no club at the game, and market_pool's tests; both checks read it and the camp box keeps no copy",
  pool.includes("select coalesce(public.market_on(g.season_id), false)") && pool.includes("and not exists (select 1 from public._tenures_at_game(p_profile, g.id))")
  && pool.includes("and r.status <> 'declined')") && pool.includes("and not coalesce((select p.banned from public.profiles p where p.id = p_profile), false)")
  && pool.includes("and w.status = 'open')") && count(box, "public._market_camp_player(p_game, p_profile)") === 1 && !box.includes("market_waivers")
  && count(over, "public._market_camp_player(p_game, l.profile_id)") === 1);
A("the camp test reads only a regular season or playoff game (a NULL stage as the regular season)",
  box.includes("coalesce(g.stage, 'regular') not in ('regular', 'playoff')"));
/* the shortcut: _market_camp_player restates three of market_pool's pool tests (as they stand now) and reads the club at
   the time of the game in place of its roster test. The newest record of market_pool must still hold the pool test it
   copied, or the copy is stale: revisit _market_camp_player. */
const mpFile = fs.readdirSync(path.join(root, "sql")).filter((f) => /\.sql$/.test(f) && !/rehearsal/.test(f)).sort()
  .filter((f) => /function public\.market_pool\(|_patch\('public\.market_pool\(uuid\)'/i.test(R("sql/" + f))).pop() || "";   /* a text patch counts too */
const mp = mpFile ? R("sql/" + mpFile) : "", mpPool = mp.slice(mp.lastIndexOf("  with pool as ("), mp.indexOf("  ), box as (", mp.lastIndexOf("  with pool as (")));
const squash = (t) => t.replace(/\s+/g, " ").trim();
A("the copy is pinned: market_pool's newest record (" + mpFile + ") still tests a sign-up not declined, no ban, no roster spot and no open waiver, and nothing more",
  squash(mpPool) === squash(`  with pool as (
    select r.profile_id as pid, r.position as pos, r.created_at as reg_at
      from public.season_registrations r join public.profiles p on p.id = r.profile_id
     where r.season_id = p_season and r.status <> 'declined' and not coalesce(p.banned, false)
       and not exists (select 1 from public.roster_spots rs where rs.season_id = p_season and rs.profile_id = r.profile_id)
       and not exists (select 1 from public.market_waivers w where w.season_id = p_season and w.profile_id = r.profile_id and w.status = 'open')`)
  && /-- shortcut: _market_camp_player reads a member's sign-up, ban and open waiver as they stand when the box score is checked/.test(sql)
  && sql.includes("if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.market_pool(uuid)'::regprocedure) is distinct from '652fb26cdb3247148a28eeb29d6581e4' then"), squash(mpPool));
A("in the regular season the club's accepted request for this game is the guest's permission (v4.59), and nothing is raised; in a playoff game it is not (the guest test is the playoff test's else)",
  box.includes("  if g.stage = 'playoff' then\n    why := 'playoffs';")
  && box.includes("    v_why := 'No pool player plays in the playoffs. (Rule S2.7)';\n  elsif exists (select 1 from public.market_pool_requests x where x.game_id = p_game and x.team_id = p_team\n                  and x.profile_id = p_profile and x.status = 'accepted') then\n    return;"));
A("the commissioner's three cases, and the playoffs, each with its reason in words",
  box.includes("why := 'not_accepted';") && box.includes("why := 'other_game';") && box.includes("why := 'no_request';") && box.includes("why := 'playoffs';")
  && box.includes("'The club asked for this game, but the request was ' || case q.status") && box.includes("when 'declined' then 'declined by the player.'")
  && box.includes("when 'withdrawn' then 'withdrawn by the club.'") && box.includes("when 'lapsed' then 'not answered before the night''s lineups locked.'")
  && box.includes("when 'closed' then 'closed by the league.'") && box.includes("when 'pending' then 'still waiting for the player''s answer.'")
  && box.includes("'The player accepted the club''s request for a different game, '") && box.includes("'The club made no request for the player for this game. (Rule S2.5)'")
  && box.includes("'No pool player plays in the playoffs. (Rule S2.7)'"));
A("not_accepted reads the club's latest request for the game; other_game the nearest game of the season the player accepted for the club",
  box.includes("order by x.created_at desc, x.id desc limit 1;") && box.includes("and og.season_id = g.season_id")
  && box.includes("order by abs(extract(epoch from og.scheduled_at - g.scheduled_at)), og.scheduled_at, og.id"));
A("the finding names the player, the club, the game in the request doors' own words, the reason, and the club's week on the Staff Desk",
  box.includes("v_head := '**Training camp player without an accepted request.** ';") && box.includes("v_head := '**Training camp player in a playoff game.** ';")
  && box.includes("v_words := public._market_pool_game_words(p_game, p_team);")
  && box.includes("' played for the ' || coalesce(v_club, v_code, 'club') || ' '")
  && box.includes("' https://chelgamingleague.com/#/desk?tab=availability&club=' || coalesce(v_code, '') || '&g=' || p_game::text;"));
A("the findings read linked lines and unlinked ones alike (_line_member), leave a withdrawn credit alone (Rule 6.3), and name each member's lines for each club once",
  finds.includes("coalesce(gs.profile_id,") && finds.includes("then public._line_member(g.season_id, gs.ea_player_id, gs.skater_name) end) as profile_id,")
  && finds.includes("where w.game_id = gs.game_id and w.ea_player_id = gs.ea_player_id)") && finds.includes("array_agg(gs.id order by gs.id) as lines")
  && finds.includes("group by 1, 2) x") && finds.includes("cross join lateral public._market_camp_box(p_game, x.team_id, x.profile_id) c")
  && finds.includes("coalesce((select coalesce(nullif(p.gamertag, ''), nullif(p.display_name, '')) from public.profiles p where p.id = x.profile_id), 'a player'),"));
/* "said yes for this game": the database reads it as the site does, through v5.85's public.available_for_game (the record's
   item 6). v5.85 applied the reading this record carried first, and gave the function a caller, so this record keeps the
   one definition: it defines nothing, and refuses to apply over any other body of it or header */
A("available_for_game is v5.85's, called as it stands: the record defines none, refuses to apply over any other body of it (md5 of prosrc) or header, and roster first calls it",
  !/create (or replace )?function public\.available_for_game/i.test(sqlCode) && !/revoke [^;]*available_for_game/i.test(sqlCode)
  && !/v587_patch\('public\.available_for_game|alter function public\.available_for_game/i.test(sqlCode)
  && sqlCode.includes("'public.available_for_game(uuid,uuid)'::regprocedure) is distinct from '3843e936054ae14081b158c3dc36ed2c' then")
  && sqlCode.includes("raise exception 'v5.87 camp box: public.available_for_game is not v5.85''s reading of an answer (md5 of its body %); re-read it before applying',")
  && sqlCode.includes("where p.oid = 'public.available_for_game(uuid,uuid)'::regprocedure and p.prosecdef and p.provolatile = 's'")
  && sqlCode.includes("and p.proconfig = array['search_path=\"\"'] and p.prorettype = 'boolean'::regtype")
  && sqlCode.includes("and p.prolang = (select l.oid from pg_language l where l.lanname = 'sql');")
  && sqlCode.includes("raise exception 'v5.87 camp box: public.available_for_game is not a STABLE SECURITY DEFINER sql function returning boolean with search_path \"\"';")
  && code(leftOut).includes("public.available_for_game(h.profile_id, p_game)")
  && !/has a caller/.test(sql) && !/'available_for_game', 'suspension_was_running_at'/.test(sql));
/* the copy is pinned: the site's reading (S2.lineups weekKey, nightKey, avGame; a game's night is its Eastern date) */
const LU = R("src/s2/js/pages/lineups.js"), MD = R("src/s2/js/model.js");
A("...and the site still reads it that way (src/s2/js/pages/lineups.js weekKey, nightKey, avGame; model.js night = the Eastern date)",
  LU.includes('function weekKey(g) { return (g.stage === "preseason" ? "pre" : g.stage === "playoff" ? "po" : "w") + g.week; }')
  && LU.includes('var days = []; M.games.forEach(function (x) { if (x.week === g.week && (x.stage || "regular") === (g.stage || "regular") && days.indexOf(x.night) < 0) days.push(x.night); });')
  && LU.includes('return "n" + (days.sort().indexOf(g.night) + 1);')
  && LU.includes('if (n.games && n.games[g.id]) return n.games[g.id] === "yes" ? "yes" : n.games[g.id] === "no" ? "no" : null;')
  && LU.includes('if (!n.games || !Object.keys(n.games).length) return n.st === "yes" ? "yes" : n.st === "no" ? "no" : null;')
  && MD.includes("x.night = M.etDay(g.at);") && MD.includes('M.etDay = fmt("day");          /* "2026-10-21" (the ET night key) */'));
/* roster first */
const leftSql = code(leftOut), overSql = code(over);
/* found in review, 2026-12-17: _tenures_at_game's window counts a stint begun up to three hours after puck drop, so a player
   the club took on later that night was named as left out; the Staff Desk reads the stint that held puck drop */
A("the players left out: held by the club at puck drop other than in a training camp squad, a yes for this game, not banned, not suspended from play at puck drop as the suspension stood then, and no line of theirs in the box score, linked or unlinked; the rehearsal's pick reads the club the same way",
  leftSql.includes("where t.team_id = p_team and coalesce(t.squad::text, '') <> 'tc'\n                            and t.joined_at <= g.scheduled_at and (t.left_at is null or t.left_at > g.scheduled_at))) h")
  && reh.includes("where t.team_id = v_b and coalesce(t.squad::text, '') <> 'tc'\n                              and t.joined_at <= v_g.scheduled_at and (t.left_at is null or t.left_at > v_g.scheduled_at))) h") && leftSql.includes("where public.available_for_game(h.profile_id, p_game)")
  && leftSql.includes("and not coalesce(p.banned, false)")
  && leftSql.includes("where s.profile_id = h.profile_id and s.scope in ('play', 'both')\n                        and public.suspension_was_running_at(s, g.scheduled_at))")
  && !/suspension_running_at\(/.test(leftSql)
  && leftSql.includes("and (gs.profile_id = h.profile_id")
  && leftSql.includes("and public._line_member(g.season_id, gs.ea_player_id, gs.skater_name) = h.profile_id)))"));
/* found in review, 2026-12-17: suspension_running_at reads a served or lifted suspension as never running, so a box score
   reviewed after the suspension ended (the Opening Night backfill, a re-import) read a suspended player as free to play.
   Found in the final review: a date suspension shortened after the game (edit_suspension) read by its new length, so the
   length in force at puck drop is read from the first 'suspension_changed' audit row after it, and the record refuses to
   apply over an edit_suspension that stops keeping it */
A("a suspension as it stood at puck drop (suspension_was_running_at): active or served then, lifted only after it, by suspension_running_at's own terms asked as if still active, in the length it had then (the first 'suspension_changed' audit row after puck drop keeps the length it replaced); the rehearsal's pick reads it the same way, and T17 checks it, a shortened one and one changed before puck drop included",
  wasRun.includes("  select (s.status in ('active', 'served') or (s.status = 'lifted' and s.lifted_at > p_at))\n         and public.suspension_running_at(jsonb_populate_record(s, '{\"status\": \"active\"}'::jsonb\n               || coalesce((select jsonb_build_object('games_total', a.detail -> 'games_total', 'ends_at', a.detail -> 'ends_at',\n                                                      'until_season', a.detail -> 'until_season')\n                              from public.admin_audit a\n                             where a.action = 'suspension_changed' and a.target_id = s.id::text and a.created_at > p_at\n                             order by a.created_at, a.id limit 1), '{}'::jsonb)), p_at)")
  && sql.includes("pg_get_functiondef(to_regprocedure('public.edit_suspension(uuid,integer,timestamp with time zone,integer,text)')) !~ $q$'suspension_changed'$q$")
  && sql.includes("raise exception 'v5.87 camp box: public.edit_suspension no longer keeps the length it replaced in its suspension_changed audit row';")
  && reh.includes("raise exception 'T17 FAIL: a date suspension shortened after puck drop reads by its new length at that game'")
  && reh.includes("raise exception 'T17 FAIL: a shortened suspension reads by the length it replaced after the change'")
  && reh.includes("raise exception 'T17 FAIL: a length changed before puck drop is not the length at puck drop'")
  && reh.includes("where su.profile_id = h.pid and su.scope in ('play', 'both')\n                        and public.suspension_was_running_at(su, v_g.scheduled_at))") && !/suspension_running_at\(su, v_g/.test(reh)
  && reh.includes("if not public.suspension_was_running_at(v_su, v_g.scheduled_at) or public.suspension_running_at(v_su, v_g.scheduled_at)"));
A("roster first reads a market season's regular-season games, per club: camp players are pool players (requested or not) and members held only in a training camp squad, and a row needs someone on both sides",
  overSql.includes("if g.id is null or coalesce(g.stage, 'regular') <> 'regular' or not coalesce(public.market_on(g.season_id), false) then")
  && overSql.includes("for t in select x.tid from (values (g.home_team_id), (g.away_team_id)) x(tid) where x.tid is not null loop")
  && overSql.includes("where tt.team_id = t.tid and tt.squad::text = 'tc')") && overSql.includes("where tt.team_id = t.tid and coalesce(tt.squad::text, '') <> 'tc')))")
  && overSql.includes("where w.game_id = gs.game_id and w.ea_player_id = gs.ea_player_id)")
  && overSql.includes("continue when cardinality(v_camp) = 0;") && overSql.includes("continue when cardinality(v_left) = 0;")
  && count(overSql, "public._market_camp_left_out(p_game, t.tid)") === 1);
A("its finding names the camp players, the club, the game, the players left out and the rule, and links the club's week on the Staff Desk",
  overSql.includes("line := '**Training camp player over an available roster player.** ' || v_cnames || ' played for the '")
  && overSql.includes("|| coalesce(v_club, v_code, 'club') || ' ' || coalesce(v_words, 'in this game') || ' while ' || v_lnames")
  && overSql.includes("|| ', on the club''s roster and marked available for this game, did not play. A club must play its available'")
  && overSql.includes("|| ' rostered players, at any position, before any training camp pool player. (Rule S2.5)'")
  && overSql.includes("|| ' https://chelgamingleague.com/#/desk?tab=availability&club=' || coalesce(v_code, '') || '&g=' || p_game::text;")
  && overSql.includes("else array_to_string(v_cn[1:cardinality(v_cn) - 1], ', ') || ' and ' || v_cn[cardinality(v_cn)] end;"));
A("...and where the club's box score holds a line no member is read as, it says that line may be one of the players named, instead of accusing them outright",
  overSql.includes("select count(*) into v_unm from public.game_stats gs\n     where gs.game_id = p_game and gs.team_id = t.tid and gs.profile_id is null\n       and public._line_member(g.season_id, gs.ea_player_id, gs.skater_name) is null;")
  && overSql.includes("|| case when v_unm > 0 then ' The club''s box score also has ' || case when v_unm = 1 then 'a line' else v_unm || ' lines' end")
  && overSql.includes("|| ' the league could not match to a member, which may be one of theirs.' else '' end")
  && overSql.indexOf("(Rule S2.5)'") < overSql.indexOf("then ' The club''s box score also has '")
  && overSql.indexOf("then ' The club''s box score also has '") < overSql.indexOf("|| ' https://chelgamingleague.com/#/desk?tab=availability&club='")
  && reh.includes("which may be one of theirs. ' || v_link_b in o.line) > 0) <> 1 then"));
A("no position plays a part: nothing reads a position, a goalie or a group, and nothing calls a club short (commissioner: \"there is no position lock\")",
  !/position_lock|is_goalie|goalie|goaltend|\.position\b|squad::text = 'g|short|needed/i.test(leftSql + overSql) && !/position/i.test(leftSql)
  && count(overSql, "position") === 1);
/* the review patch: five anchors on review_game_records's live body */
const rp = sql.slice(sql.indexOf("select pg_temp.v587_patch('public.review_game_records(uuid)',"), sql.indexOf("-- 9. a playoff game going final is reviewed too"));
A("the review lets a playoff game in, runs the training camp passes first, and fences every other check to the regular season, as before (a NULL stage reads as the regular season, as the house reads it)",
  rp.includes("  if g.id is null or g.stage <> 'regular' or g.status <> 'final' or coalesce(g.voided,false) then return; end if;\n$a$,")
  && rp.includes("  if g.id is null or coalesce(g.stage, 'regular') not in ('regular', 'playoff') or g.status <> 'final' or coalesce(g.voided,false) then return; end if;")
  && rp.includes("  if coalesce(g.stage, 'regular') = 'regular' then\n$b$,") && rp.includes("  end if;  /* v5.87: the end of the regular season checks */\n\n  if array_length(v_find,1) is null then return; end if;$b$]);"));
A("one camp finding per game and member: logged under unrostered_player with the reason and the member, and read back by the member's profile where a row has one (a new Discord name never posts it twice), else by the player name (an older \"On no squad\", an office ruling)",
  rp.includes("    for r in select * from public._market_camp_findings(p_game) loop")
  && rp.includes("if not exists (select 1 from public.admin_audit a where a.action in ('unrostered_player','unrostered_cleared')\n                      and a.target_id = p_game::text\n                      and case when a.detail ? 'profile' then a.detail->>'profile' = r.profile_id::text\n                               else a.detail->>'player' = r.player end) then")
  && rp.includes("jsonb_build_object('player',r.player,'club',r.club,'week',g.week,'camp',r.why,'profile',r.profile_id));")
  && rp.includes("        v_find := v_find || r.line;"));
A("one roster-first finding per game and club: logged as camp_over_roster with the club, the camp players and the players left out, and read back by the club",
  rp.includes("    for r in select * from public._market_camp_over_roster(p_game) loop")
  && rp.includes("      if not exists (select 1 from public.admin_audit a where a.action = 'camp_over_roster' and a.target_id = p_game::text\n                      and a.detail->>'team' = r.team_id::text) then")
  && rp.includes("        perform public.log_admin_action('camp_over_roster','game',p_game::text,\n          jsonb_build_object('club',r.club,'team',r.team_id,'week',g.week,'camp',to_jsonb(r.camp),'left_out',to_jsonb(r.left_out)));")
  && rp.indexOf("public._market_camp_findings(p_game) loop") < rp.indexOf("public._market_camp_over_roster(p_game) loop")
  && rp.indexOf("public._market_camp_over_roster(p_game) loop") < rp.indexOf("  exception when others then"));
A("a member the pass reported is not raised as \"On no squad\" too, whatever their name is now (the On no squad test is the anchor, unchanged after it)",
  rp.includes("v_camp_who := v_camp_who || r.profile_id;") && rp.includes("$a$    if not v_rostered and not exists (select 1 from public.admin_audit a\n$a$,")
  && rp.includes("    if not v_rostered and not (r.profile_id = any (v_camp_who)) and not exists (select 1 from public.admin_audit a\n$b$,"));
A("the lines a finding explains leave the \"Not linked to a member\" count", rp.includes("v_camp_lines := v_camp_lines || r.lines;")
  && rp.includes("where gs.game_id = p_game and gs.profile_id is null and not (gs.id = any (v_camp_lines)) group by gs.team_id, t.code loop$b$,"));
A("fail loud: an error in either pass becomes a finding saying the check could not run, once per game and error (its own ledger), and the rest of the review still runs",
  rp.includes("  exception when others then\n    raise warning 'review_game_records: the training camp pass failed for game %: %', p_game, sqlerrm;")
  && rp.includes("    v_camp_lines := '{}'; v_camp_who := '{}'; v_find := '{}';")
  && rp.includes("if not exists (select 1 from public.admin_audit a where a.action = 'camp_check_failed'\n                    and a.target_id = p_game::text and a.detail->>'error' = sqlerrm) then")
  && rp.includes("v_find := array['**Training camp check failed.** The league could not check this box score for training camp players ('")
  && rp.includes("perform public.log_admin_action('camp_check_failed','game',p_game::text, jsonb_build_object('error',sqlerrm,'week',g.week));")
  && count(sql, "exception when others") === 1);
A("a playoff game going final is reviewed too (check_weekly_cap_violations)",
  sql.includes("  if not (new.stage in ('regular', 'playoff') and new.status = 'final' and old.status is distinct from new.status) then return new; end if;$b$]);"));
A("the migration checks itself (do $chk$: the seven functions, the pool test read once, roster first, the relink's call, the review's passes, ledgers and fence, the playoff routing, the triggers)",
  sql.includes("do $chk$") && count(sql, "raise exception 'v5.87 check:") === 10
  && sql.includes("'public._market_camp_over_roster(p_game)', $s$a.action = 'camp_over_roster'$s$,")
  && sql.includes("foreach s in array array['public._market_camp_player(p_game, l.profile_id)', 'public._market_camp_left_out(p_game, t.tid)'] loop"));
/* v5.87 (fixes10): the shortcut saying the book did not yet describe this version retired with the rulebook session's
   handoff of 2026-12-17 ("two sentence edits are yours to carry, because your database change is what makes them true");
   the relink sweep's persona stamp, refused outside a trusted session (v5.07), is marked since the review of that day */
A("the known limits are marked: a line linked later by an update is not reviewed again; the pool tests and the answers read the present; a box score filed a line at a time would be read early; a suspension's length changed outside edit_suspension is read as if always so; the relink sweep's persona stamp is refused outside a trusted session",
  /-- shortcut: a line linked later by an UPDATE/.test(sql) && /-- shortcut: _market_camp_player reads a member's sign-up, ban and open waiver/.test(sql)
  && /-- shortcut: the roster-first test reads who is missing from the box score at each statement that writes lines/.test(sql)
  && /-- shortcut: _market_camp_left_out reads each player's availability answer as it stands when the box score is checked/.test(sql)
  && /-- shortcut: a season-length suspension is read by the seasons' status today/.test(sql)
  && /-- shortcut: a member with neither a gamertag nor a display name is keyed 'a player' in the unrostered ledger/.test(sql)
  && /-- shortcut: _market_camp_left_out reads a member's ban as it stands when the box score is checked/.test(sql)
  && /-- shortcut: roster first reads no weekly game limit, since Season 2 sets none/.test(sql)
  && /-- shortcut: _market_camp_player reads the club through public._tenures_at_game's window/.test(sql)
  && /-- shortcut: a suspension's length changed outside edit_suspension/.test(sql)
  && /-- shortcut: the 15-minute relink sweep \(cron relink-unlinked-lines, public\._relink_all_unlinked\) runs as no trusted/.test(sql)
  && !/until the rulebook session's release/.test(sql));
A("the rehearsal is recorded: rolled back by an uncaught raise, its results, and nothing stuck",
  /REHEARSAL OK: B Opening Night/.test(sql) && /Nothing stuck/.test(sql) && /raise exception 'REHEARSAL OK/.test(reh) && !/exception\s+when/i.test(reh));
A("the rehearsal covers every case: Opening Night, the three reasons, a re-filing, a guest, a rostered player, Season 1, unlinked lines, roster first and its re-filing, a playoff game, the relink",
  ["T1 ", "T2 ", "T3 ", "T4 ", "T5 ", "T6 ", "T7 ", "T8 ", "T9 ", "T10 ", "T11 ", "T12 ", "T13 ", "T14 ", "T15 ", "T16 ", "T17 "].every((t) => reh.includes("--   " + t) && reh.includes("raise exception '" + t.trim() + " FAIL"))
  && reh.includes("--   B   Opening Night") && reh.includes("if not public.available_for_game(v_hb, v_g.id) then")
  && reh.includes("public._market_camp_over_roster(x.id) o;") && count(reh, "a.action = 'camp_over_roster'") >= 5);
A("...and the relink: the sweep run once on the live data (what it credits, and how many of those lines the old test refused), and a line moved outside the member's group credited, with no lock set or read and no season row written",
  reh.includes("--   R   the relink sweep") && reh.includes("raise exception 'R FAIL") && reh.includes("    v_rs_n := public._relink_all_unlinked();")
  && reh.includes("        update public.game_stats set profile_id = null, is_goalie = true, position = 'G' where id = v_rl.id;")
  && reh.includes("|| ' credited (' || v_k || ' line(s) linked, on try ' || v_t16_n || ' of 3)';")
  && !/position_locks|update public\.seasons/.test(reh)
  && reh.includes("of them training camp rows, and queued % notice(s) (%); R %; T1 (A left % out) %;") && reh.includes("; T12 %; T16 %; T17 ")
  && reh.includes("    v_both, v_oldonly, v_t12, v_t16;"));
A("step B reviews the twelve one game at a time, fails on a training camp check that could not run or on training camp output it did not predict, and reports every other heading game by game; T13's mask holds every member B's finding names",
  reh.includes("  foreach v_x in array v_night loop\n    select coalesce(max(id), 0) into v_q0 from net.http_request_queue;\n    perform public.review_game_records(v_x);")
  && reh.includes("raise exception 'B FAIL: a training camp check could not run on an Opening Night game: %',")
  && reh.includes("  if v_own1 - v_own0 <> v_new or v_cor1 - v_cor0 <> v_new2\n     or (v_new + v_new2 > 0 and v_on_posts = 0)\n     or (v_new + v_new2 = 0 and position('**Training camp' in coalesce(v_heads, '')) > 0) then")
  && reh.includes("    v_aud1 - v_aud0, v_own1 - v_own0 + v_cor1 - v_cor0, v_on_posts, coalesce(v_heads, 'no notice'), v_rs, cardinality(v_leftA),")
  && reh.includes("   where p.id = any (v_leftB || coalesce((select o.camp || o.left_out from public._market_camp_over_roster(v_g.id) o where o.team_id = v_b), '{}'));")
  && reh.indexOf("insert into public.game_stats (game_id, team_id, profile_id, position, is_goalie) values (v_g.id, v_b, v_p6, 'LW', false);") < reh.indexOf("into v_tagsB"));
/* found in review, 2026-12-17: -> and @> bind at one level, left to right, so "x @> a.detail -> 'k'" read as
   "(x @> a.detail) -> 'k'" and the probe raised at T1 on every run; a notice with no allowed_mentions passed the ping
   test; the picks read a suspension as of now; two lookups were keyed on a fallback name */
A("the probe parenthesizes every path on the right of @>, fails a notice with no allowed_mentions, picks players free of any suspension running at puck drop, finds camp rows by profile, and ends on a check that no training camp check failed on its games",
  !/(@>|<@|\|\|)\s*[\w.]+\s*->/.test(sql + reh)
  && reh.includes("if v_body -> 'allowed_mentions' -> 'parse' is distinct from '[]'::jsonb")
  && count(reh, "and not exists (select 1 from public.suspensions su where su.profile_id = r.profile_id and public.suspension_was_running_at(su, v_g.scheduled_at))") === 3
  && count(reh, "and not exists (select 1 from public.suspensions su where su.profile_id = rs.profile_id and public.suspension_was_running_at(su, v_g.scheduled_at))") === 1
  && reh.includes("and a.detail ->> 'player' = v_name and a.detail ->> 'profile' = v_p[1]::text;")
  && reh.includes("and a.detail ->> 'profile' = v_px::text and a.detail ? 'camp') then")
  && reh.includes("raise exception 'END FAIL: a training camp check could not run on the probe games: %',"));
/* v5.87 (review, 2026-12-17): the rehearsal's own guards are pinned, so none can go missing unseen */
A("the rehearsal's guards hold: the persona pre-check reads only lines the sweep may credit and raises outside a trusted session, and T12 and T16 pick lines the relink can credit and say when none fits",
  reh.includes("and not exists (select 1 from public.stat_credit_withdrawals w where w.game_id = gs.game_id and w.ea_player_id = gs.ea_player_id);")
  && reh.includes("if not v_tw and v_rs_stamp_ev > 0 then")
  && reh.includes("raise exception 'R FAIL: up to % unlinked line(s) the sweep may credit would stamp an EA persona on a member who has none")
  && count(reh, "and (gs.ea_player_id is null or exists (select 1 from public.profiles p where p.id = gs.profile_id and p.ea_player_id is not null))") === 2
  && reh.includes("raise exception 'T12 FAIL: no rostered player''s Opening Night line fits the selection';")
  && reh.includes("raise exception 'T16 FAIL: no rostered player''s Opening Night line fits the selection';"));
A("the apply is recorded: the migration's name, a clean grant audit, and the Opening Night check with its result",
  /Applied as migration v587_unrequested_camp_player/.test(sql) && /grant audit[^\n]*zero rows/i.test(sql) && /Opening Night check \(after the apply\):\s*\S/.test(sql)
  && !/NOTES ARE ADDED HERE ONCE RUN/.test(sql));
A("the record keeps the house rules: no dashes, no snowflakes or webhook addresses", !DASHES.test(sql) && !DASHES.test(reh)
  && !/\b\d{17,20}\b/.test(sql + reh) && !/discord(app)?\.com\/api\/webhooks/.test(sql + reh));

console.log("\n2. What the checks lean on");
const ing = R("netlify/functions/ingest-stats.js");
A("the importer unlinks a line whose member has no stint on the club and is on none of its lineups (clubCheck, v5.07), as an unrequested pool player is",
  ing.includes('try { ev = await sbRpc("_club_evidence", { p_profile: r.profile_id, p_team: r.team_id, p_game: game.id }); }')
  && ing.includes('if (!Array.isArray(ev) || !ev.length) { off.push(r.skater_name || r.ea_player_id || "a player"); r.profile_id = null; }'));
const fixb = R("sql/2026-09-17-audit-fixes-b.sql"), gd = R("src/s2/js/pages/gamedesk.js");
A("a box score is filed in one statement and reviewed once over all of it: the importer's one POST, the review trigger per statement, and the Game desk only edits lines it already has",
  ing.includes('try { await sbSend("POST", "game_stats", rows, "return=minimal"); return true; }')
  && fixb.includes("create trigger review_records_on_stats_write_trg after insert on public.game_stats\n  referencing new table as inserted for each statement execute function public.review_records_on_stats_write();")
  && gd.includes('S2.write("stats_game_row", { p_row_id: l.id, p_game: id, p: patch }') && !/p_row_id:\s*null/.test(gd));

/* found in the final review, 2026-12-17: suspension_was_running_at reads the length a suspension had at puck drop from
   edit_suspension's audit row, so the newest edit_suspension must keep in that row the three terms it replaced */
const edsF = fs.readdirSync(path.join(root, "sql")).filter((f) => /\.sql$/.test(f) && !/rehearsal/.test(f)
  && /create or replace function public\.edit_suspension\(/.test(R("sql/" + f))).sort().pop() || "";
const eds = edsF ? R("sql/" + edsF) : "";
A("edit_suspension (its newest record) writes a 'suspension_changed' audit row keeping the games total, last day and final season it replaced",
  /'suspension_changed'/.test(eds) && /'games_total',\s*s\.games_total,\s*'ends_at',\s*s\.ends_at,\s*'until_season',\s*s\.until_season/.test(eds), edsF);
/* found in the final review, 2026-12-17: the rehearsal's texts are masked pills first, then names longest first, and a
   leftover id-length digit run is masked; step B counts new camp findings by game and member, as the camp pass logs them;
   step R reports the persona stamp it cannot assume */
A("the rehearsal masks the game and pills before names, names longest first, then any id-length digit run; counts step B's new camp findings by game and member; and reports step R's persona stamps and trusted writer",
  reh.includes("  t := regexp_replace(t, '<@[!&]?[0-9]+>', '@pill', 'g');\n  for r in select x.tag, x.i from unnest(p_tags) with ordinality x(tag, i)")
  && reh.includes("order by length(x.tag) desc, x.i loop") && reh.includes("  return regexp_replace(t, '[0-9]{15,}', '<id>', 'g');")
  && reh.indexOf("'<@[!&]?[0-9]+>', '@pill'") < reh.indexOf("t := replace(t, r.tag, '<player ' || r.i || '>');")
  && reh.includes("count(distinct (x.id, f.profile_id)) filter (where g.status = 'final'")
  && reh.includes("v_tw := coalesce(public.trusted_writer(), false);") && reh.includes("' a trusted writer';"));

console.log("\n3. Rules 6.3, S2.5 and 4.2, and the changelog");
/* v5.90 edits three rules. Rule 6.3: the commissioner, 2026-12-17, approving question 7 of the position rulings ("Approve
   all (a)"): "Delete that sentence in the book and the rule in the database together, so the line is credited like any
   other." Rules S2.5 and 4.2: the rulebook session handed this version the sentences that describe its findings the same
   evening, "because your database change is what makes them true", to ship "only once your migration is live (the book
   must not promise a notice before the database sends it)". The text is that session's, placed as anchored sentence
   edits, and each sentence is pinned whole here, in both rendered formats and in the Season 2 site's copy. */
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const R63_GONE = "The line must also be in the position group the member held with that club at the time, on the roster or in the place the lineup gave the member.";
const R63_JOIN = "or that club's own lineup for the game names the member. A traded or waived player's line for the club the player has since left is credited the same way.";
const p63 = (fmt) => ctx.CG.rulebookForFormat(rb, fmt).chapters.flatMap((ch) => ch.sections).filter((x) => x.id === "6.3").map((x) => x.paragraphs.join(" ")).join(" ");
A("Rule 6.3 (rendered, both formats): a late-matched line is held to no position group: the group sentence is gone and the club test runs straight into the traded-player sentence",
  ["basic", "full"].every((f) => p63(f).length > 500 && !p63(f).includes(R63_GONE) && count(p63(f), R63_JOIN) === 1 && !/position group/.test(p63(f))
    && !DASHES.test(p63(f)) && !/\b(he|his|him|she|her)\b/i.test(p63(f))),
  p63("basic").slice(p63("basic").indexOf("credited automatically"), p63("basic").indexOf("credited automatically") + 600));
const S2RB = R("src/s2/js/rulebook.js");
A("...and the Season 2 site's copy of the book agrees (src/s2/js/rulebook.js)", !S2RB.includes(R63_GONE) && count(S2RB, R63_JOIN) === 1);
const S25_ANCHOR = "On the Staff Desk, each request also shows how many of the club's eligible rostered players had said they were available for that game when the request was made and, where the pool player is on the club's filed lineup for that game, every eligible rostered player who has said they are available for it and is not on that lineup.";
const S25_ADD1 = "Where a box score records a pool player whom the league can identify, either for a club without that club's request for that game, accepted by the player, or in any playoff game (Rule S2.7), league staff are notified in the staff notifications channel (Rule S2.8), with the reason, and the league office reviews the matter as the case requires (Rules 4.2, 5.2 and 5.3).";
const S25_ADD2 = "Where a regular-season box score records a pool player whom the league can identify playing for a club while one of the club's eligible rostered players who has said they are available for that game (Rule 5.1) did not play in it, league staff are notified in the staff notifications channel (Rule S2.8), with the names of the players left out, and the league office reviews the matter as the case requires.";
const R42_NEW = "Playoff box scores come from the same automatic record and are not put through this review, though the playoff appearance cap of Rule 8.3 is checked and league staff are notified of any training camp pool player whom the league can identify in a playoff box score (Rule S2.5).", R42_GONE = "the playoff appearance cap of Rule 8.3 is checked.";
const secT = (fmt, id) => ctx.CG.rulebookForFormat(rb, fmt).chapters.flatMap((ch) => ch.sections).filter((x) => x.id === id).map((x) => x.paragraphs.join(" ")).join(" ");
A("Rule S2.5 (rendered, both formats): right after the Staff Desk sentence, staff are notified of an identifiable pool player without the club's accepted request for the game or in a playoff game, and of one who played while an eligible rostered player who said Available did not; the league office reviews, and the two added sentences write no penalty",
  ["basic", "full"].every((f) => { const t = secT(f, "S2.5"); return count(t, S25_ANCHOR + " " + S25_ADD1 + " " + S25_ADD2) === 1 && !DASHES.test(S25_ADD1 + S25_ADD2)
    && !/forfeit|suspen|fine|penalt/i.test(S25_ADD1 + S25_ADD2); }), secT("basic", "S2.5").slice(secT("basic", "S2.5").indexOf("On the Staff Desk"), secT("basic", "S2.5").indexOf("On the Staff Desk") + 900));
A("Rule 4.2 (rendered, both formats): playoff box scores stay outside the roster review, but staff are notified of an identifiable training camp pool player in one; the old sentence end is gone",
  ["basic", "full"].every((f) => { const t = secT(f, "4.2"); return count(t, R42_NEW) === 1 && !t.includes(R42_GONE); }));
A("...and the Season 2 site's copy of the book carries both", count(S2RB, S25_ADD1) === 1 && count(S2RB, S25_ADD2) === 1 && count(S2RB, R42_NEW) === 1 && !S2RB.includes(R42_GONE));
const log = (rb.changelog || []).find((x) => x.version === "5.90"), logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
A("the changelog has a 5.90 entry dated 2026-12-17, its keys in the order the build reads", !!log && log.dateIso === "2026-12-17" && same(Object.keys(log), ["version", "dateIso", "summary", "items"]), JSON.stringify(log && Object.keys(log)));
A("...it says what changed: the staff notifications channel findings, the three reasons, the playoffs, roster first at any position in a regular-season box score, once per game, Opening Night, a line credited at whatever position it was played (the Statistics item), and the three rules it edits, Rules 6.3, S2.5 and 4.2 (the rulebook session's handoff of 2026-12-17)",
  /staff notifications channel/.test(logT) && /no request/i.test(logT) && /declined/.test(logT) && /different game/.test(logT) && /playoff/.test(logT)
  && /answered Available/.test(logT) && /left out/.test(logT) && /any position/.test(logT)
  && /once/.test(logT) && /Opening Night/.test(logT)
  && /position group/.test(logT) && /no position lock/.test(logT) && /credited at whatever position/.test(logT)
  && count(logT, "Rulebook:") === 1 && /Rulebook: Rule 6\.3 /.test(logT) && /Rule S2\.5 now says league staff are notified/.test(logT)
  && /Rule 4\.2 now says playoff box scores are checked for training camp pool players/.test(logT), logT);
A("...and keeps the house rules: no dashes, no spaced hyphens", !!log && !DASHES.test(logT) && !/ - /.test(logT));
/* found in review, 2026-12-17: the line is public (the repo and the Discord post), so it names no club or member, and an
   empty line or the placeholder fails (the Why item begins "Why:", so it is not read as the line). Found in the final
   review: only a club code was refused, so a gamertag or a city passed, and nothing tied the line to the result. The line
   is now the one sentence built from the two counts the record's note of the check after the apply states (part3_edit
   builds it the same way, and the Discord post carries it), so it carries no name and cannot disagree with the record.
   v5.90: it says what the check found and no more. When the entry shipped, the Opening Night post was waiting for the
   commissioner's go-ahead in chat (the session's auto mode stopped it), so "league staff were notified of each" was not
   yet true. */
const onl = log ? (log.items || []).filter((x) => /^Opening Night\b/.test(x)) : [];
const onM = /-- Opening Night check \(after the apply\): (\d+) training camp finding\(s\) and (\d+) roster-first finding\(s\)/.exec(sql);
const onLine = (n, m) => n === 0 && m === 0
  ? "Opening Night (December 16): the check found no training camp player without an accepted request and none played over an available rostered player."
  : "Opening Night (December 16): the check found " + (n === 0 ? "no training camp player" : n === 1 ? "one training camp appearance" : n + " training camp appearances")
    + " without an accepted request and " + (m === 0 ? "none played over an available rostered player"
    : (m === 1 ? "one case" : m + " cases") + " of a club playing a training camp player over an available rostered player") + ".";
A("...and its one Opening Night line is the sentence built from the counts in the record's note of the check after the apply, so it names no one and agrees with the record",
  onl.length === 1 && !!onM && onl[0] === onLine(Number(onM[1]), Number(onM[2])), JSON.stringify(onl) + (onM ? " " + onM[0] : " (no counts in the record)"));

console.log("\n" + pass + "/" + (pass + fail) + " checks passed" + (fail ? "\n" + fail + " FAILED" : ""));
process.exit(fail ? 1 : 0);
