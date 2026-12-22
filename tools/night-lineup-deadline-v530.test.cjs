/* v5.30: the Season 2 lineup deadline for every game of a night is the night's lock, 30 minutes before its first puck drop.
   Run: node tools/night-lineup-deadline-v530.test.cjs
   The ruling (commissioner, 2026-12-11, after reading how the v4.59 deadline works, each game's own lock): "Can you make the
   deadline for all 3 games each night to be 30 minutes before the first game?"
   What must hold:
     the database   public._market_lineup_forfeits rules every game of a night at public.night_lock_at (the one definition)
                    plus 5 seconds; set_game_lineup refuses to complete a short sheet from that moment until the ruling;
                    clear_game_lineup refuses a withdrawal from it; the Owner's approval notice names it. Each game keeps
                    its own lock (30 minutes before its own puck drop) for publication and the post-lock notices.
     the site       Team HQ reads the deadline as lockOf(g).due, the client's reading of night_lock_at (S2.lobby.releaseAt),
                    and keeps lockOf(g).lock for publication.
     Discord        the nightly reminder, the game-night post and the weekly availability post say the deadline.
     the rulebook   Rules 3.2, 5.1, 5.3 and S2.5 say it, and the per-game wording is gone.
   This file reads the SQL record, the rehearsal, the site's source, the scheduler and the rendered rulebook. When a check
   fails, fix the code or the text, never the check. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const REPO = path.resolve(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(REPO, f), "utf8");
let n = 0, fail = 0;
function A(name, cond, info) { n++; if (!cond) fail++; console.log((cond ? "ok   " : "FAIL ") + name + (!cond && info !== undefined ? "  :: " + String(typeof info === "string" ? info : JSON.stringify(info)).slice(0, 300) : "")); }

console.log("## the SQL record and its rehearsal");
const SQL = R("sql/2026-12-11-night-lineup-deadline-v530.sql"), REH = R("sql/2026-12-11-night-lineup-deadline-v530.rehearsal.sql");
const START = "create or replace function pg_temp.v530_patch";
A("the header quotes the commissioner", SQL.includes("\"Can you make the deadline for all 3 games each night to be 30 minutes before the first game?\""));
A("the header records the rehearsal and the migration name", /REHEARSAL \(2026-12-11, main session[\s\S]*REHEARSAL OK[\s\S]*T5 G1 set, G2 forfeited by C 1-0, G3 voided, all at the night's lock, G4 not ruled; T6 the night's lock held/.test(SQL.replace(/\n-- /g, " ")) && SQL.includes("migration v530_night_lineup_deadline"));
{
  const rec = SQL.slice(SQL.indexOf(START));
  const a = REH.indexOf("-- ===== the record, byte for byte =====\n"), b = REH.indexOf("-- ===== end of the record =====\n");
  const carried = a >= 0 && b > a ? REH.slice(a + "-- ===== the record, byte for byte =====\n".length, b) : null;
  A("the rehearsal carries the record byte for byte, from the patch helper on", SQL.indexOf(START) > 0 && carried === rec, carried && carried.length + " vs " + rec.length);
}
A("the rehearsal ends in an uncaught raise and catches nothing at its top level", /do \$end\$ begin raise exception 'REHEARSAL OK \(rolled back\): %'/.test(REH) && REH.trim().endsWith("$end$;") && !/^exception when/m.test(REH));
A("the rehearsal proves the deadline before each game's own lock: G2 refused 35 minutes before its own lock", /T2 after the night's lock, 35 minutes before G2's own lock/.test(REH) && /pg_exception_hint/.test(REH));
{
  const f = SQL.slice(SQL.indexOf("create or replace function public._market_lineup_forfeits"), SQL.indexOf("-- 2. the lineup save"));
  A("the ruling's live text is guarded before it is replaced (md5 of the text this record was written from)", /md5\(pg_get_functiondef\('public\._market_lineup_forfeits\(uuid\)'::regprocedure\)\) <> 'abb523dce17bf15510d3d5ddcb77777f'/.test(SQL));
  A("the ruling rules each game 5 seconds after the night's lock and before its own puck drop",
    f.includes("and clock_timestamp() < g.scheduled_at\n") && f.includes("and clock_timestamp() >= public.night_lock_at(g.season_id, (g.scheduled_at at time zone 'America/New_York')::date) + interval '5 seconds'"));
  A("...and records the night's lock as the ruling's lock", f.includes("v_lock := public.night_lock_at(p_season, v_night);") && !/g\.scheduled_at - interval '30 minutes'|r\.scheduled_at - interval '30 minutes'/.test(f));
  A("...still once per game and night, 1-0 or void, skip locked", f.includes("where d.game_id = g.id and d.night = (g.scheduled_at at time zone 'America/New_York')::date)") && f.includes("for update of g skip locked") && f.includes("forfeit_team_id = v_lose") && f.includes("voided = true"));
  A("...keeps the v4.59 ruling comment and adds the v5.30 one", f.includes("Decisions (2026-11-24): the deadline is each game's own") && f.includes("v5.30 (commissioner, 2026-12-11"));
  A("...and names the night's deadline in the staff note", f.includes("set by the night''s lineup deadline (") && f.includes("(automatic, at the night''s lineup deadline)"));
  A("...with its limits marked", (f.match(/shortcut: /g) || []).length === 3 && f.includes("moves onto a night whose lock has passed"));
}
A("set_game_lineup: the deadline gate reads the night's lock, and its own lock stays for publication",
  SQL.includes("  if public.market_on(v_game.season_id) and not public.is_commissioner()\n     and now() >= public.night_lock_at(p_game)\n") && SQL.includes("v_lock and v_locked stay the game's own lock") && /hint = 'lineup_deadline';\n  end if;\n\$b\$\);/.test(SQL));
A("clear_game_lineup: no withdrawal after the night's lock in a market season, the office excepted",
  SQL.includes("  if public.market_on(v_game.season_id) and not public.is_commissioner() and now() >= public.night_lock_at(p_game) then\n    raise exception 'The lineup deadline for this game passed at % ET, 30 minutes before the night''s first game, so its lineup can no longer be withdrawn."));
A("mgmt_request_move: the approval notice names the night's lock", SQL.includes("to_char(public.night_lock_at(g.id) at time zone 'America/New_York', 'Dy, Mon FMDD, FMHH12:MI AM')") && SQL.includes("30 minutes before the night''s first game: approve before then"));
A("the series-limit pull asks for the refill by the night's deadline (v4.80: before the lineup deadline, no puck-drop allowance added)", SQL.includes("if public.market_on(p_season) and now() < public.night_lock_at(s.game_id) then\n      v_tail := ' Fill the open spot before the night''s lineup deadline at '") && SQL.includes("(Rules 3.2 and 8.3)."));
A("a pool player who backs out: the club refiles by the night's deadline", SQL.includes("refile it with a full six before the night''s lineup deadline, 30 minutes before the night''s first game, or the club forfeits the game."));
A("night_lock_at and the table say the night's lock is now the deadline", SQL.includes("in a market season this is also the lineup deadline for every game of the night (Rule 5.3)") && /comment on table public\.market_lineup_deadlines is 'v4\.59: [\s\S]*?v5\.30: the deadline, and lock_at, is the night''s lock/.test(SQL));
A("every patch anchors once and checks nothing else changed", (SQL.match(/select pg_temp\.v530_patch\(/g) || []).length === 8 && SQL.includes("if n <> 1 then raise exception") && SQL.includes("changed by more than its patch"));
A("the self-checks raise on a wrong result, keep SECURITY DEFINER, no API grant and the tick", /do \$check\$[\s\S]*bool_and\(prosecdef\)[\s\S]*has_function_privilege\('anon', 'public\._market_lineup_forfeits\(uuid\)'[\s\S]*jobname = 'market-tick' and active[\s\S]*\$check\$;\s*$/.test(SQL));
A("nothing in the record posts to Discord or writes league data", !/discord_http_post|net\.http_post|insert into public\.(games|game_lineups|roster_spots)|update public\.games/i.test(SQL.slice(0, SQL.indexOf("create or replace function public._market_lineup_forfeits"))) && !/notify_discord|discord_http_post/.test(SQL.slice(SQL.indexOf("-- 2. the lineup save"))));

console.log("\n## the site");
const HQ = R("src/s2/js/pages/hq.js"), LU = R("src/s2/js/pages/lineups.js"), LB = R("src/s2/js/lobby.js");
A("lockOf carries the deadline from the one client reading of night_lock_at, and keeps the game's own lock", HQ.includes("function lockOf(g) { var at = Date.parse(g.at); return { due: S2.lobby.releaseAt(g), lock: at - LOCK_MS, at: at, close: at + LATE_MS }; }") && /function releaseAt\(g\)/.test(LB));
/* v6.13 (two-way rules check, mirror-lineups-3 and mirror-lineups-v1): the playoff exception is gone (Rule 3.2 rules every
   stage) and a sheet the league took a player off after the deadline is "pulled", never lost */
A("the plan row forfeits at the deadline, not the game's own lock", HQ.includes("var past = (t == null ? now() : t) >= k.due, pulled = past && !L.filed && L.at > k.due, lost = past && !L.filed && !pulled;") && HQ.includes("\"No lineup by the \" + esc(clock(k.due)) + \" deadline, so the game is forfeited (Rule 3.2)\"") && !HQ.includes("var lost = st !== \"open\""));
A("...says Due in before the deadline, and set or not set after it", HQ.includes("\"Due in \" + cd(k.due)") && HQ.includes("(L.filed ? \"Set by the \" : \"Not set by the \") + esc(clock(k.due)) + \" deadline · locks in \" + cd(k.lock)"));
A("the next-night card counts down to the deadline first", HQ.includes("t < due ? cd(due, \"Due\", \"d-num\") + \"<span>until the night's lineups are due</span>\""));
A("the night's head names the deadline and the forfeit", LU.includes("\"Every lineup of the night is due by \" + esc(clock(lockOf(n.games[0]).due)) + \", 30 minutes before the night's first puck drop: a club that has not set a full lineup of six for a game by then forfeits that game (Rule 3.2)."));
A("the sheet's banner reads the deadline (k.due) for the forfeit and the game's lock for publication", LU.includes("var past = now() >= k.due, pulled = HQ.planState(g, L).pulled;") && LU.includes("past && !six(L.saved) ? line(\"bad\", \"lock\", \"No full lineup of six was on file at the \" + esc(clock(k.due)) + \" deadline.\"") && LU.includes("\"Set by the \" + esc(clock(k.due)) + \" deadline. You can still change players.\"") && LU.includes("then \" + esc(opc) + \" can see it."));
/* v6.13 (mirror-lineups-11): a commissioner alone keeps it past the deadline (clear_game_lineup exempts the league office) */
A("withdraw: offered and allowed only before the deadline, and its confirm names it", LU.includes("(lateOffice(o.g) || (st === \"open\" && now() < lockOf(o.g).due)) ? '<button class=\"btn danger\" data-x=\"withdraw\"'") && LU.includes("if (late && !lateOffice(g)) return err(\"A lineup can be withdrawn only before the night's deadline at \"")
  && LU.includes("function lateOffice(g) { return !!sess().isCommissioner && !g.isFinal && !g.voided; }") && LU.includes("\"File a full lineup again before the \" + clock(k.due) + \" deadline, or the club forfeits the game (Rule 3.2).\""));
A("no forfeit wording on the site still ties the deadline to a game's own lock", !/by a game's lock forfeits|by the lock forfeits|at its lock is forfeited|before it locks at|withdrawn only before it locks/.test(HQ + LU));

console.log("\n## Discord");
const SC = R("jobs/discord-scheduler.js");
A("the nightly reminder: every sheet due at the night's first lock, or the game is forfeited", SC.includes("**All of tonight's sheets are due by ${fmtTime(new Date(dl).toISOString())}**, when the night's first game locks: a club without a full lineup of six for a game by then forfeits that game (Rule 3.2)."));
A("the game-night post: the deadline has passed, each later sheet published at its own lock", SC.includes("📋 Tonight's lineup deadline has passed: a game without a full lineup of six on file at the night's lock is forfeited (Rule 3.2).") && SC.includes("sheet at ${fmtTime(") && !SC.includes("sheet until ${fmtTime("));
A("the weekly post: the night's sheets are due at its first lock, or the game is forfeited", SC.includes("and a club without a full lineup of six for a game by then forfeits that game (Rule 3.2). You get a reminder that afternoon") && !SC.includes("The lock is unchanged:"));
A("the unconditional wording carries its marker", SC.includes("shortcut: the posts say the deadline without reading public.market_on"));

console.log("\n## the rulebook and the changelog");
const ctx = { CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const e = ctx.CG.CONTENT.rulebook.changelog.find((x) => x.version === "5.30"), ej = JSON.stringify(e || {});
A("5.30 has an entry naming the night's deadline", !!e && /30 minutes before the night's first/.test(ej) && /forfeit/.test(ej), ej);
A("...in the house register (no em dash, no spaced hyphen)", !!e && !/—| - /.test(ej));
const RB = R("src/s2/js/rulebook.js");
/* v5.77 (commissioner 2026-12-17, "Delete them"): the lineup deadline is a standing rule, so 3.2's "For Season 2, a club that has not set" now reads "A club that has not set" */
A("Rule 3.2 says the night's deadline, the same for every game of the night", RB.includes("A club that has not set a full lineup of six (6) for a game by the night's lineup deadline, thirty (30) minutes before the night's first scheduled puck drop (Rule 5.3), forfeits the game; the deadline is the same for every game of the night.") && !RB.includes("For Season 2, a club that has not set a full lineup") && RB.includes("The forfeit, or the void, is ruled once, at the deadline, and a lineup filed after the deadline does not undo it."));
/* v5.77 (commissioner 2026-12-17, "Delete them"): 5.3's "For Season 2 the lineup deadline" now reads "The lineup deadline", a standing rule */
A("Rule 5.3 says it, closes withdrawals then, and keeps each game's own lock", RB.includes("The lineup deadline for every game of a night is the night's lineup lock, thirty (30) minutes before the night's first scheduled puck drop: a club that has not set a full lineup of six (6) for a game by then forfeits the game (Rule 3.2), and a club may withdraw a lineup only before then.") && !RB.includes("For Season 2 the lineup deadline for every game of a night") && RB.includes("which publishes its lineup to the opposing club, is unchanged."));
/* v5.77 (commissioner 2026-12-17, "Delete them"): 5.1's "For Season 2 that time is the lineup deadline ...; in other seasons both requests are courtesies" now reads "That time is the lineup deadline", each game keeping its own lock */
A("Rule 5.1 says the night's first lock is the lineup deadline, with no other-seasons carve-out", RB.includes("That time is the lineup deadline for every game of the night (Rules 3.2 and 5.3). Each game’s own lineup lock is unchanged, falling thirty (30) minutes before that game under Rule 5.3.") && !RB.includes("For Season 2 that time is the lineup deadline") && !RB.includes("in other seasons both requests are courtesies of the league office"));
A("Rules 8.3 and S2.7 say the refill is due by the night's lineup lock", RB.includes("the club must fill the open spot with an eligible player by the night's lineup lock (Rule 3.2).") && RB.includes("the club must fill each open spot with an eligible player by the night's lineup lock for the game in which it arises (Rule 3.2);") && !/puck drop if the lock has passed/.test(RB));
A("Rule S2.5 says the night's lineup lock", RB.includes("which the club must then fill before the night's lineup lock.") && RB.includes("A club that has not set a full lineup of six (6) for a game by the night's lineup lock forfeits the game (Rule 3.2)."));
A("the per-game deadline wording is gone from the rendered book", !RB.includes("by that game's lineup lock") && !RB.includes("by the lineup lock of the game in which it arises") && !RB.includes("For Season 2 the lineup lock is also the lineup deadline") && !RB.includes("and the lineup lock is unchanged, falling thirty (30) minutes before each game"));

console.log("\n" + (fail ? fail + " of " + n + " FAILED" : "all " + n + " passed"));
process.exit(fail ? 1 : 0);
