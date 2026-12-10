/* v5.24 (commissioner, 2026-12-10): "when clicking on a players name listed in the pool in the draft room, instead of it
   taking you to a different page, can you keep the user on the draft room page and create a pop up of the players stats
   that the user can exit out of quickly? Make sure this feature following the same guidelines as the rest of the site
   involving the professional look and movement with animations and pop ups with the Apple design style. Make it look
   built in, not bolted on." The card is the house sheet (core.js S2.sheet), its numbers the model's: M.ratings,
   M.ratingMedian (moved from profile.js, one definition) and M.priorLines (the archive count's own linesOf). Browser checks
   in tools/ui/draftroom.test.cjs ("v5.24: ..."). */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let n = 0, fails = 0;
const A = (name, cond, info) => { n++; if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name + (info !== undefined ? " :: " + JSON.stringify(info).slice(0, 300) : "")); } };

console.log("# the draft room");
const dr = R("src/s2/js/pages/draft.js");
A("pool names carry data-peek with the player's id", /<a class="lg-dr-pt" href="' \+ esc\(p\.href\) \+ '" data-peek="' \+ esc\(p\.id\) \+ '">/.test(dr));
A("board names do too", /<span class="lg-dr-bn"><a href="' \+ esc\(p\.href\) \+ '" data-peek="' \+ esc\(pid\) \+ '">/.test(dr));
A("the room's one click handler opens the card, and a new tab or window still follows the link",
  /var pk = e\.target\.closest\("\[data-peek\]"\);\n\s+if \(pk\) \{ if \(e\.button \|\| e\.metaKey \|\| e\.ctrlKey \|\| e\.shiftKey \|\| e\.altKey\) return; e\.preventDefault\(\); drPeek\(pk\.dataset\.peek\); return; \}/.test(dr));
const peek = dr.slice(dr.indexOf("function drPeek(pid)"), dr.indexOf("function drEmptyHtml"));
A("the card is the house sheet, never a sheet of its own", /S2\.sheet\(\{ title: p \? p\.tag : "Player"/.test(peek) && !/createElement|position:\s*fixed/.test(peek));
A("it draws its ring and bars with the house entrance (S2.charts.hydrate) and closes when the full page link is pressed",
  /S2\.charts\.hydrate\(sh\.body\);/.test(peek) && /if \(e\.target\.closest\('a\[href\^="#\/"\]'\)\) sh\.close\(\);/.test(peek));
A("the card reads the model's numbers: ratings, the median, this season's lines, else the last complete season's",
  /M\.ratings\(pid\)/.test(dr) && /M\.ratingMedian\(hr\.pos\)/.test(dr) && /M\.priorLines\(pid\)/.test(dr) && /M\.careerEarlier\(pid\)/.test(dr));
A("a veteran with no line on hand is pointed to their page, never shown as new",
  /earlier \? plural\(earlier, "league game", "league games"\) \+ " in earlier seasons\. Their season lines are on their player page\."/.test(dr));
A("every plural in the card names both forms (the room's plural needs them)", !/plural\([^,()]+, "[^"]*"\)/.test(dr.slice(dr.indexOf("the player card (v5.24)"), dr.indexOf("function drEmptyHtml"))));

console.log("\n# the model");
const md = R("src/s2/js/model.js");
A("the archive count keeps its season lines through linesOf, the one definition of a season line",
  /const alg = count\(teams, clubsOf\(an\), archive, posHints\(archive\.tenures, null\)\);/.test(md) && /prior = \{ season: an, lines: linesOf\(CG, alg, alg\.pstats, tagOf, \(\) => null\) \};/.test(md));
A("a failure there is said (console and M.partial.prior), not swallowed", /catch \(e\) \{ console\.error\("S2\.buildModel:", e\); partial\.prior = /.test(md));
A("the teams go back to the season on screen's after the archive count", /partial\.prior = [^\n]+\n\s+setTeams\(CG, clubsOf\(n\)\);/.test(md));
A("M.priorLines and M.priorSeason read it", /M\.priorSeason = num\(PRIOR\.season\) \|\| null;/.test(md) && /M\.priorLines = \(pid\) => arr\(PRIOR\.lines\)\.filter\(\(l\) => l\.pid === pid\)/.test(md));
A("M.ratingMedian counts settled ratings only", /M\.ratingMedian = \(pos\) => \{/.test(md) && /M\.ratings\(\)\.forEach\(\(r\) => \{ if \(!r\.provisional\) \(by\[r\.pos\] = by\[r\.pos\] \|\| \[\]\)\.push\(r\); \}\);/.test(md));
const pf = R("src/s2/js/pages/profile.js");
A("the profile reads the model's median and keeps no copy", /function catMedian\(group\) \{ return M\.ratingMedian\(group\); \}/.test(pf) && !/CAT_MED/.test(pf));

console.log("\n# the look");
const css = R("src/s2/css/league.css");
A("the card's styles use the site's tokens and no glass", /\.lg-pk \{/.test(css) && !/backdrop-filter/.test(css.slice(css.indexOf(".lg-pk {"))));
A("a name dims under the press", /\.lg-dr-pt:active, \.lg-dr-bn a:active \{ opacity: \.55; \}/.test(css));

console.log("\n# the changelog");
const ctx = { CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const e = ctx.CG.CONTENT.rulebook.changelog.find((x) => x.version === "5.24"), ej = JSON.stringify(e || {});
A("5.24 has an entry for the draft room's player card", !!e && /draft room/i.test(ej) && /pop-up|card/i.test(ej), ej);
A("...in the house register", !/[—–]| - /.test(ej) && !/\b(he|him|his|she|her)\b/i.test(ej));

console.log(fails ? "\n" + fails + " FAILED" : "\nall " + n + " passed");
process.exit(fails ? 1 : 0);
