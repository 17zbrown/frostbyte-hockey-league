/* v6.06 (2026-12-22): the count-wording sweep of 2026-12-17 found thirty counts on the Season 2 site that read wrong at
   zero or one ("1 points", "1 games to play", "About 0 days old", "all 1 finals", "1 match the filter"). The site audit
   of 2026-12-22 fixed them (finding debt-10). This file pins a sample: it reads each page's own sentence out of the
   source, runs it with that page's own plural helper, and checks what it says at 0, 1 and 2. A count that cannot be
   zero where its sentence is drawn is checked at 1 and 2 only, and the guard is named.
   The sentences run here are this repository's own source text, the same code the browser runs.
   Not here: the lineup sheet's "1 camp players in a lineup of 1" (pages/lineups.js), which another release held. v6.18
   took it, and tools/site-copy-v618.test.cjs runs that sentence at 1 and 2.
   Run: node tools/count-wording-v606.test.cjs */
const fs = require("fs"), path = require("path");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 300))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const core = R("src/s2/js/core.js"), P = (f) => R("src/s2/js/pages/" + f + ".js");
const td = P("today"), lg = P("league"), pf = P("profile"), dr = P("draft"), hq = P("hq"), cc = P("control"), dk = P("desk"), gd = P("gamedesk"), tb = P("tradebuild"), you = P("you");

/* the helpers, each read from its own file */
const line = (src, start) => { const i = src.indexOf(start); return i < 0 ? "" : src.slice(i, src.indexOf("\n", i)); };
const fn = (src, start, name) => { const s = line(src, start); return s ? new Function("S2", s + "\nreturn " + name + ";") : null; };
const S2 = { fmt: (x) => String(x) };
const s2plural = line(core, "  S2.plural = function (n, one, many) {");
A("core: S2.plural is found", !!s2plural);
new Function("S2", s2plural)(S2);
const lgPlural = fn(lg, "  function plural(n, one, many) {", "plural")(S2), dkPlural = fn(dk, "  function plural(n, one, many) {", "plural")(S2), hqPlural = fn(hq, "  function plural(n, one, many) {", "plural")(S2);
A("S2.plural: 0 points, 1 point, 2 points", [0, 1, 2].map((x) => S2.plural(x, "point")).join("|") === "0 points|1 point|2 points");
A("league.js plural needs both forms: 0 moves, 1 move, 2 moves", [0, 1, 2].map((x) => lgPlural(x, "move", "moves")).join("|") === "0 moves|1 move|2 moves");
A("desk.js plural takes the singular whole: 0 games, 1 game, 2 games", [0, 1, 2].map((x) => dkPlural(x, "1 game", "games")).join("|") === "0 games|1 game|2 games");
A("gamedesk.js, tradebuild.js and profile.js use the shared helpers", /plural = DESK\.plural|plural = S2\.desk\.plural|DESK\.plural/.test(gd) && tb.includes("function plural(n, one, many) { return S2.plural(n, one, many); }") && pf.includes("plural = S2.plural"));

/* a sentence is pinned only if the page still holds it, then run at each count */
const say = (src, expr, names, at) => { if (!src.includes(expr)) return ["MISSING: " + expr]; const f = new Function(names.join(","), "return " + expr + ";"); return at.map((args) => f.apply(null, args)); };
const eq = (name, got, want) => A(name, JSON.stringify(got) === JSON.stringify(want), got);

console.log("# Today");
eq("the next game line: a club's points", say(td, 'S2.plural(A.pts, "point")', ["S2", "A"], [0, 1, 2].map((x) => [S2, { pts: x }])), ["0 points", "1 point", "2 points"]);
eq("the Games page heading (shown only while a game is left)", say(td, 'S2.plural(left, "game") + " to play"', ["S2", "left"], [[S2, 1], [S2, 2]]), ["1 game to play", "2 games to play"]);
eq("the race news: games left", say(td, '" Every club has " + S2.plural(gl[0], "game") + " left."', ["S2", "gl"], [[S2, [1]], [S2, [2]]]), [" Every club has 1 game left.", " Every club has 2 games left."]);
eq("the night summary: goals", say(td, 'S2.plural(Math.max(hi.hs, hi.as), "goal") + " against "', ["S2", "hi"], [[S2, { hs: 1, as: 0 }], [S2, { hs: 2, as: 1 }]]), ["1 goal against ", "2 goals against "]);
A("...no hard-coded plural is left on those lines", !td.includes('left + " games to play"') && !td.includes('gl[0] + " games left."') && !td.includes('A.pts + " points. "') && !td.includes('lede = n + " games "'));

console.log("# Stats, standings, clubs and the season page (league.js)");
eq("the count line: former players and two-role players",
  say(lg, 'former + (former === 1 ? " belongs" : " belong") + " to former players and " + plural(both, "player has", "players have") + " a line in both roles."', ["plural", "former", "both"], [0, 1, 2].map((x) => [lgPlural, x, x])),
  ["0 belong to former players and 0 players have a line in both roles.", "1 belongs to former players and 1 player has a line in both roles.", "2 belong to former players and 2 players have a line in both roles."]);
const finalsSay = line(lg, "  function finalsSay(nm) {");
A("finalsSay is found, and the source line, the club stats note and the Clubs page read it", !!finalsSay && lg.includes('"Source: " + finalsSay(VIEW.name)') && lg.includes('"Goals and special teams come from " + finalsSay() + ". Everything else') && lg.includes('records and points from " + finalsSay(VIEW.name) + " "'));
const fs1 = (k) => new Function("FINALS", finalsSay + "\nreturn [finalsSay('Season 2'), finalsSay()];")(k);
eq("the finals count (never drawn at zero: the page shows its empty state until the first final)", [fs1(1), fs1(2)], [["the one Season 2 final", "the one final"], ["all 2 Season 2 finals", "all 2 finals"]]);
A("...and both empty guards stand", lg.includes("if (NOGAMES) return stEmpty();") && lg.includes("concat(NOGAMES ? [] : [esc(source())])"));
eq("the Clubs heading: moves since the draft", say(lg, 'plural(all.list.length, "move", "moves") + " since the draft"', ["plural", "all"], [1, 2].map((x) => [lgPlural, { list: { length: x } }])), ["1 move since the draft", "2 moves since the draft"]);
eq("the season page: games left", say(lg, 'left + " of " + reg.length + " regular-season games " + (left === 1 ? "is" : "are") + " left. "', ["left", "reg"], [1, 2].map((x) => [x, { length: 56 }])), ["1 of 56 regular-season games is left. ", "2 of 56 regular-season games are left. "]);
eq("the stats heading: points in games", say(lg, 'plural(top.value, "point", "points") + " in " + plural(top.gp, "game", "games")', ["plural", "top"], [1, 2].map((x) => [lgPlural, { value: x, gp: x }])), ["1 point in 1 game", "2 points in 2 games"]);
A("...no hard-coded plural is left on those lines", !lg.includes('" belong to former players and "') && !lg.includes('" moves since the draft"') && !/"all " \+ FINALS \+ " finals/.test(lg) && !lg.includes('top.gp + " games" : VIEW.name'));

console.log("# Player and club pages, the draft board, Team HQ, You, the trade page");
eq("a league high on the player page", say(pf, 'plural(num(L.g), "goal") + ". Nobody has more."', ["plural", "num", "L"], [1, 2].map((x) => [S2.plural, Number, { g: x }])), ["1 goal. Nobody has more.", "2 goals. Nobody has more."]);
eq("the ring note: club games", say(pf, '"Of " + plural(cg, "club game")', ["plural", "cg"], [0, 1, 2].map((x) => [S2.plural, x])), ["Of 0 club games", "Of 1 club game", "Of 2 club games"]);
eq("the draft board filter", say(dr, 'rows.length + (rows.length === 1 ? " matches" : " match") + " the filter. "', ["rows"], [0, 1, 2].map((x) => [{ length: x }])), ["0 match the filter. ", "1 matches the filter. ", "2 match the filter. "]);
eq("Team HQ: the record line's points", say(hq, 'plural(st.pts, "point")', ["plural", "st"], [0, 1, 2].map((x) => [hqPlural, { pts: x }])), ["0 points", "1 point", "2 points"]);
eq("You: games left for the floor", say(you, 'plural(leftG, "regular-season game") + " left"', ["plural", "leftG"], [1, 2].map((x) => [hqPlural, x])), ["1 regular-season game left", "2 regular-season games left"]);
eq("the trade page: points in games, and no game yet", say(tb, 'sa.gp ? sa.pts + " in " + plural(sa.gp, "game") : none', ["plural", "sa", "none"], [0, 1, 2].map((x) => [S2.plural, { gp: x, pts: 2 * x }, "No games yet"])), ["No games yet", "2 in 1 game", "4 in 2 games"]);
eq("the trade page: level on points", say(tb, '"Level on " + plural(sa.pts, "point")', ["plural", "sa"], [0, 1, 2].map((x) => [S2.plural, { pts: x }])), ["Level on 0 points", "Level on 1 point", "Level on 2 points"]);

console.log("# Staff pages");
eq("Control Center: an item's age", say(cc, '(days >= 1 ? "About " + (days === 1 ? "a day" : days + " days") + " old" : "Under a day old")', ["days"], [[0], [1], [2]]), ["Under a day old", "About a day old", "About 2 days old"]);
A("...the age is counted from the item's hours, and the old line is gone", cc.includes("var days = Math.round((a.ageHours || 0) / 24), age = a.ageHours ? ") && !cc.includes('Math.round(a.ageHours / 24) + " days old"'));
eq("Control Center: committees with a manager", say(cc, 'n + " of " + COMMITTEES.length + " committees " + (n === 1 ? "has" : "have") + " a manager"', ["n", "COMMITTEES"], [0, 1, 2].map((x) => [x, { length: 6 }])), ["0 of 6 committees have a manager", "1 of 6 committees has a manager", "2 of 6 committees have a manager"]);
eq("Control Center: finals cleared with a schedule", say(cc, '(played === 1 ? "1 final with its box score" : played + " finals with their box scores")', ["played"], [[1], [2]]), ["1 final with its box score", "2 finals with their box scores"]);
eq("Staff Desk: a suspension request", say(dk, '(q.mode === "games" ? plural(q.games, "1 game", "games") : plural(q.days, "1 day", "days") + ", through " + M.etDate(q.ends_at))', ["plural", "q", "M"],
  [[dkPlural, { mode: "games", games: 1 }, null], [dkPlural, { mode: "games", games: 2 }, null], [dkPlural, { mode: "date", days: 1 }, { etDate: () => "Jan 4" }]]), ["1 game", "2 games", "1 day, through Jan 4"]);
eq("Game desk: the finals checked", say(gd, '"Checked against " + (n === 1 ? "the one final" : "all " + n + " finals") + " this season."', ["n"], [[1], [2]]), ["Checked against the one final this season.", "Checked against all 2 finals this season."]);
A("...and with no final the box says so, never \"all 0 finals\"", gd.includes('return n ? stateBox("ok", "Every final has a box score",') && gd.includes(': stateBox("muted", "No final yet",') && !gd.includes('"Checked against all " + M.games'));
eq("Game desk: the next night's games and slots", say(gd, 'plural(n.next.games.length, "1 game", "games") + " in " + plural(n.next.slots.length, "1 slot", "slots") + "."', ["plural", "n"], [1, 2].map((x) => [dkPlural, { next: { games: { length: x }, slots: { length: x } } }])), ["1 game in 1 slot.", "2 games in 2 slots."]);

console.log(fail ? "\n" + fail + " of " + n + " FAILED" : "\nALL " + n + " PASSED");
process.exit(fail ? 1 : 0);
