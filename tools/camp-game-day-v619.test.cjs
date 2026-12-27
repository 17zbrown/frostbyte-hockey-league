/* v6.19 (2026-12-27): a training camp player is requested only on the day of the game (Rule S2.5).
   Commissioner, 2026-12-27 (verbatim): "Some teams are requesting training camp players for games in the future that are not
   during the current day. Teams can only request training camp players on the same day as a game, so any requests that were
   sent out for future games, remove them, and remove any accepted requests as well."
   1. Pins the database record (sql/2026-12-27-camp-request-game-day-v619.sql): the refusal by the game's Eastern date, the
      sweep's sentence, the requests closed with a reason and never deleted, and no Discord post.
   2. Runs camp.js's reqOpen and lineups.js's gameDay and fillShort as written, sliced, on stubs: the day before, the day,
      and after the night's lock.
   3. Pins Rule S2.5 in the rendered book, and the changelog entry, found by its version.
   The pages themselves are checked in a browser by the camp, market and lineups suites (tools/ui).
   Run: node tools/camp-game-day-v619.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + more + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const once = (src, head, end) => { const i = src.indexOf(head), j = src.indexOf(end, i); if (i < 0 || j < 0 || src.indexOf(head, i + 1) >= 0) throw new Error("not found once: " + head); return src.slice(i, j + end.length); };

console.log("# 1. the database record");
const SQL = R("sql/2026-12-27-camp-request-game-day-v619.sql"), FLAT = SQL.replace(/\n-- /g, " ");
A("the record quotes the ruling word for word", FLAT.includes("Teams can only request training camp players on the same day as a game, so any requests that were sent out for future games, remove them, and remove any accepted requests as well."));
A("a game on a later Eastern day than today is refused, with the day its requests open", SQL.includes("if (v_g.scheduled_at at time zone 'America/New_York')::date > (clock_timestamp() at time zone 'America/New_York')::date then")
  && SQL.includes("'A camp player is requested only on the day of the game (Rule S2.5). Requests for this game open at midnight ET on %.'") && SQL.includes("hint = 'game_day';"));
A("a moved game's closed request says when the club may ask again", SQL.includes("$n$The club may ask again on the day of the game, until that night''s lineups lock.$n$"));
A("each body is checked by md5 and each anchor must match exactly once", SQL.includes("is distinct from r.h then") && SQL.includes("if n <> 1 then raise exception"));
A("every request open for a later day, asked or accepted, is closed with a reason, and nothing is deleted",
  SQL.includes("where q.status in ('pending', 'accepted')") && SQL.includes("update public.market_pool_requests set status = 'closed', ended_at = clock_timestamp(), note = c_why where id = r.id;") && !/\bdelete from\b/i.test(SQL));
A("a player who had accepted comes off that game's lineup and is told", SQL.includes("v_off := public._market_guest_off_sheet(r.game_id, r.team_id, r.profile_id);") && SQL.includes("'A training camp request closed'"));
A("the club is told on the site alone: no room post, no Discord post, no direct message", SQL.includes("null, 'camp', null, null, false);") && !/discord_http_post|discord_dms|net\.http/.test(SQL));
A("the header records the rehearsal and the day it was applied", /REHEARSED 2026-12-27/.test(SQL) && /APPLIED 2026-12-27 as migration v619_camp_request_game_day/.test(SQL));

console.log("# 2. the pages, run as written");
const ET = (x) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(x));
const AT = Date.parse("2026-01-07T01:35:00Z"), LOCK = AT - 30 * 60e3;   /* Tue, Jan 6, 8:35 PM ET, a game whose UTC date is the 7th */
const CAMP = R("src/s2/js/pages/camp.js"), LU = R("src/s2/js/pages/lineups.js");
{
  const ctx = vm.createContext({ clock: 0, M: { etDay: ET }, iso: (x) => x });
  vm.runInContext("var K = { now: function () { return clock; } };\n" + once(CAMP, "  function sameDay(a, b)", "}\n") + once(CAMP, "  function reqOpen(tn)", "}\n"), ctx);
  const open = (t) => { ctx.clock = t; return vm.runInContext("reqOpen({ at: " + AT + ", requestsCloseAt: " + LOCK + " })", ctx); };
  A("camp.js: closed the day before, however late", open(Date.parse("2026-01-06T04:59:00Z")) === false);
  A("camp.js: open from midnight ET on the day of the games", open(Date.parse("2026-01-06T05:00:00Z")) === true && open(LOCK - 1) === true);
  A("camp.js: closed at the night's lock", open(LOCK) === false);
  ctx.clock = AT; A("camp.js: no night on the calendar is never open", vm.runInContext("reqOpen(null)", ctx) === false);
}
{
  const ctx = vm.createContext({ clock: 0, M: { etDay: ET }, G: { stage: "regular", night: "2026-01-06" }, ice: { ok: false }, LOCK });
  vm.runInContext("function now() { return clock; } function lockOf() { return { due: LOCK }; } function canIce() { return ice; }\n" + once(LU, "  function gameDay(g)", "}\n") + once(LU, "  function fillShort(code, g) {", "\n  }\n"), ctx);
  const say = (t) => { ctx.clock = t; return vm.runInContext("fillShort('AAA', G)", ctx); };
  A("lineups.js: before game day Fill says the club may ask on the day it is played", say(Date.parse("2026-01-06T04:59:00Z")).endsWith("so your club may request a camp player for this game on the day it is played (Rule S2.5)."));
  A("lineups.js: on game day it says the club may ask now", say(Date.parse("2026-01-06T05:00:00Z")).endsWith("so your club may request a camp player for this game (Rule S2.5)."));
  A("lineups.js: after the night's lock it names no request", !/camp player/.test(say(LOCK)));
}
A("lineups.js: the sheet offers the button on game day only, and says when it opens before that", LU.includes("!past && !ice.ok && !gameDay(g) ? '<p class=\"t-foot\">Your club may request a camp player for this game from midnight ET on the day it is played (Rule S2.5).</p>'"));
A("camp.js: the page says when requests open", CAMP.includes("\"Requests open on \" + tn.label.split(\",\")[0]") && CAMP.includes("Requests open at midnight ET on the day of the game."));

console.log("# 3. the rulebook and the changelog");
{
  const ctx = vm.createContext({ CG: {} });
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  vm.runInContext(R("src/live/part5b_public2.js").match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/)[0], ctx);
  const rb = ctx.CG.CONTENT.rulebook, book = ctx.CG.rulebookForFormat(rb, "basic");
  const s25 = [].concat(...book.chapters.map((c) => c.sections)).filter((s) => s.id === "S2.5")[0].paragraphs.join("\n");
  const RULE = "A club may make a request only on the day its game is played, from midnight Eastern Time on that day.";
  A("Rule S2.5 says it once, and the site's own copy of the book carries it", count(s25, RULE) === 1 && count(R("src/s2/js/rulebook.js"), RULE) === 1);
  const e = rb.changelog.filter((x) => x.version === "6.19")[0];
  A("the 6.19 changelog entry tells members the rule", !!e && /on the day of the game/.test(e.summary + " " + e.items.join(" ")), e ? e.summary : "no entry yet");
}

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
