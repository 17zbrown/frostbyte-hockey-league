/* v5.96 (2026-12-18): Rule S2.5 (one game for the club that holds the player before it may waive or trade them) is
   tested on a trade BEFORE anyone moves. Commissioner, 2026-12-18: "The players in this trade both had over the 1 game
   played minimum but still got that error ... The one game played can be at any position."
   accept_trade moved every player and only then set the status; guard_trade_insert then ran can_move_player on the
   accepted row, reading each player on their NEW club with a stay that had just begun, so every Season 2 trade a club
   accepted was refused (the message named the club the player was going to). One definition now: _trade_move_why,
   called by guard_trade_insert for an offer and by accept_trade before the first move_player.
   The SQL ran as a rolled-back rehearsal on production before it was applied (results recorded in the SQL file).
   Run: node tools/trade-accept-s25-v596.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + got)); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const sql = R("sql/2026-12-18-trade-accept-s25-v596.sql");
const body = sql.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");
const rows = [...body.matchAll(/\((\d+), '([^']+)',\s*\$a\$([\s\S]*?)\$a\$,\s*\$b\$([\s\S]*?)\$b\$\)/g)].map((m) => ({ ord: +m[1], fn: m[2], a: m[3], b: m[4] }));
const row = (ord) => rows.find((r) => r.ord === ord) || { a: "", b: "", fn: "" };
const helper = (body.match(/create or replace function public\._trade_move_why\(([\s\S]*?)\$function\$;/) || [, ""])[1];

console.log("# the shared test, _trade_move_why");
A("a SECURITY DEFINER function with an empty search path, revoked from every client role",
  /security definer/.test(helper) && /set search_path to ''/.test(helper)
  && /revoke all on function public\._trade_move_why\(uuid, uuid\[\], uuid\) from public, anon, authenticated;/.test(body));
A("the league office stays exempt (v3.79): the acting commissioner, or a trade the office proposed",
  /if public\.is_commissioner\(\) or public\._is_commissioner_profile\(p_from_profile\) then return null; end if;/.test(helper));
A("it asks can_move_player for every player named and returns the first refusal",
  /foreach v_p in array coalesce\(p_players, '\{\}'::uuid\[\]\) loop\s+v_why := public\.can_move_player\(p_season, v_p\);\s+if v_why is not null then return v_why; end if;/.test(helper));

console.log("# guard_trade_insert: an offer, never the step into accepted");
A("two anchored patches, each anchor found once or the migration raises",
  rows.length === 2 && /if n <> 1 then raise exception 'v5\.96: % anchor % found % times'/.test(body), rows.length);
A("the old loop that read can_move_player on the accepted row is the anchor replaced",
  row(1).fn === "public.guard_trade_insert()" && /v_why := public\.can_move_player\(new\.season_id, v_p\);/.test(row(1).a));
A("the guard skips only proposed -> accepted under accept_trade's own app.trade_op",
  /and not \(tg_op = 'UPDATE' and old\.status = 'proposed' and new\.status = 'accepted'\s+and coalesce\(current_setting\('app\.trade_op', true\), ''\) = 'accept'\)/.test(row(1).b)
  && !/can_move_player/.test(row(1).b.replace(/\/\*[\s\S]*?\*\//g, "")));
A("an offer (a new row, or a proposed one changed) still tests every player through the helper",
  /if new\.status in \('proposed', 'accepted'\)/.test(row(1).b) && /public\._trade_move_why\(new\.season_id,/.test(row(1).b) && /raise exception '%', v_why using errcode = 'check_violation'/.test(row(1).b));

console.log("# accept_trade: tested before anyone moves");
A("the test goes in ahead of the v3.72 block, after the staleness checks and before the first move_player",
  row(2).fn === "public.accept_trade(uuid)" && /^  \/\* v3\.72 \(Rule 2\.1\): each arrival takes the place/.test(row(2).a)
  && row(2).b.indexOf("public._trade_move_why(t.season_id") >= 0 && row(2).b.indexOf("public._trade_move_why(t.season_id") < row(2).b.indexOf("/* v3.72 (Rule 2.1)"));
A("the migration's self-check raises unless the helper is called before the first move_player",
  /position\('public\._trade_move_why\(t\.season_id' in a\) > position\('perform public\.move_player' in a\)/.test(body)
  && /position\('public\.can_move_player' in g\) > 0/.test(body));

console.log("# the count itself (can_move_player, v5.34): any position, the club that holds the player");
const cmp = R("sql/2026-12-11-season2-rules-v534.sql").match(/create or replace function public\.can_move_player\([\s\S]*?\$function\$;/)[0];
const count = cmp.match(/select count\(distinct g\.id\)::int into v_gp[\s\S]*?;/)[0];
A("games are counted from every game_stats line for the club, skater or goalie, with no position filter",
  /gs\.team_id = v_club/.test(count) && !/is_goalie|position|pos_group/.test(count));

console.log("# the rehearsal on production");
A("rehearsed with an uncaught raise; club acceptance refused before, accepted after; S2.5 still refuses a player with no game for the club",
  /REFUSED: Rule S2\.5: BORZY has not yet played a game for the Mammoth/.test(sql) && /C after patch: Mammoth Owner accepts: ACCEPTED; Maniac -> Avalanche, BORZY -> Mammoth; status accepted/.test(sql)
  && /D Kraken offers Mr\. Plow \(0 Kraken games\): REFUSED: Rule S2\.5/.test(sql) && /raise exception 'REHEARSAL \(rolled back\)/.test(R("sql/2026-12-18-trade-accept-s25-v596.rehearsal.sql")));

console.log("# the rulebook (Rule S2.5) and the changelog");
const ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(R("src/s2/js/rulebook.js"), ctx);
const RB = ctx.window.S2 ? ctx.window.S2.RB : ctx.S2 && ctx.S2.RB;
const sec = (id) => { let s = null; (RB ? RB.chapters : []).forEach((c) => (c.sections || []).forEach((x) => { if (x.id === id) s = x; })); return s; };
const s25 = sec("S2.5"), s25t = s25 ? JSON.stringify(s25) : "";
A("the rendered Season 2 book says the one game counts at any position, in goal included",
  /played one \(1\) regular-season game for that club since joining it, at any position, in goal included, by whatever means the player joined/.test(s25t));
A("and no longer the sentence without it", !/since joining it, by whatever means the player joined/.test(s25t));
const p3 = R("src/live/part3_content.js");
A("the changelog has a v5.96 entry", /\{"version":"5\.96","dateIso":"2026-12-1[89]"/.test(p3));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) process.exit(1);
