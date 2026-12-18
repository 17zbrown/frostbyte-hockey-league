/* v5.92 (2026-12-17): the Players of the Week section on the Awards tab counts the season's weeks only once the season has
   closed. The commissioner asked for the count to be fixed ("Fix it here"); the wording is this change's, not a ruling.
   The paragraph after Rule 9.1 ended with "All", the number of weeks named in words and "weeks of the regular season" at
   any count: wrong with no week named (Season 2 that night), wrong after the first naming on Monday, Dec 21, and false
   from the second while the season ran on, because the tab shows the running season once it has a final. The review
   of the first draft (a guard on two or more weeks alone) found that last case, the title and the hero saying a zero
   count as a figure, and an empty list of earlier weeks drawn as a lone rule. The page itself is drawn by
   tools/ui/awards.test.cjs (node tools/ui/run.cjs awards): a closed season cut to none, one and two weeks, a running
   season with two and with none, and everything put back. This file pins the source:
   1. The total is guarded on a closed season (M.seasonClose) with two weeks or more, right after Rule 9.1's period.
   2. That guard, evaluated with league.js's own word(), reads right at each count, closed and running.
   3. With none named the section title and the tab's hero say so in words; no empty list of earlier weeks.
   4. The comment says the wording is this change's, quoting the request, and no unguarded count is left.
   5. MVP has a name on hover: v5.88 put the Playoff MVP in Rule 9.4 and the abbreviation glossary lacked it.
   6. The changelog entry, found by its version, in the house words. */
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const count = (hay, needle) => hay.split(needle).length - 1;

const L = R("src/s2/js/pages/league.js");
const GUARD = '(weeks.length > 1 && M.seasonClose(AW) ? " All " + word(weeks.length) + " weeks of the regular season." : "")';

console.log("## 1. the total is guarded on a closed season with two weeks or more");
A("the week total appears once in league.js, inside the closed-season guard", count(L, GUARD) === 1 && count(L, '" All " + word(weeks.length)') === 1);
A("...right after Rule 9.1's closing, so the paragraph ends with a period at any count",
  /rule\("9\.1"\) \+ "\)\." \+\s*\(weeks\.length > 1 && M\.seasonClose\(AW\) \? " All " \+ word\(weeks\.length\) \+ " weeks of the regular season\." : ""\)/.test(L));

console.log("## 2. the sentence at each count, with league.js's own word()");
const wsrc = (/^\s*function word\(n\) \{[^\n]*\}$/m.exec(L) || [""])[0];
A("league.js has its own word()", !!wsrc, wsrc);
let word = null, line = null;
/* the guard and word() are this repository's own source text, evaluated as the page would run them */
try { word = new Function(wsrc + "; return word;")(); line = new Function("word", "weeks", "M", "AW", "return " + GUARD + ";"); } catch (e) { A("word() and the guard evaluate", false, e.message); }
const CLOSED = { seasonClose: (n) => (n === 1 ? { season: 1, table: [] } : null) }, RUNNING = { seasonClose: () => null };
const at = (n, m) => (word && line) ? line(word, new Array(n).fill({}), m, 1) : null;
A("closed, no week named: no total", at(0, CLOSED) === "", at(0, CLOSED));
A("closed, one week: no total (the Week 1 heading says it)", at(1, CLOSED) === "", at(1, CLOSED));
A("closed, two weeks: in words", at(2, CLOSED) === " All two weeks of the regular season.", at(2, CLOSED));
A("closed, six weeks (Season 1): in words", at(6, CLOSED) === " All six weeks of the regular season.", at(6, CLOSED));
A("closed, sixteen weeks: past word()'s list, in figures", at(16, CLOSED) === " All 16 weeks of the regular season.", at(16, CLOSED));
A("running, two weeks: no total (the season is not over)", at(2, RUNNING) === "", at(2, RUNNING));
A("running, twelve weeks: still no total", at(12, RUNNING) === "", at(12, RUNNING));

console.log("## 3. none named, said in words; no empty list");
A("the section title says none named in words, never a zero count",
  count(L, 'title: pw && pw.n > 1 ? pw.p.tag + ", " + word(pw.n) + " times" : pw ? plural(M.honors.potwSeason(AW).length, "Player of the Week", "Players of the Week") : "None named yet",') === 1);
A("the Awards hero says when the first come, in Today's words",
  count(L, 'title: most && most.n > 1 ? most.p.tag + ", Player of the Week " + word(most.n) + " times" : most ? plural(M.honors.potw.length, "Player of the Week", "Players of the Week") + " so far" : "The first awards come after Week 1",') === 1);
A("...the same words Today says with no week named (today.js potwSection)", /h: "The first awards come after Week 1"/.test(R("src/s2/js/pages/today.js")));
A("the earlier weeks' list is drawn only when there is an earlier week",
  /\(weeks\.length > 1 \? '<ol class="lg-weeks">' \+ weeks\.slice\(1\)\.map\(function \(w\) \{[\s\S]{0,700}?\}\)\.join\(""\) \+ "<\/ol>" : ""\) \+ "<\/section>" \+/.test(L));
A("...and no other line opens that list unguarded", count(L, '<ol class="lg-weeks">') === 1);

console.log("## 4. the comment, and no unguarded count left");
A("the comment quotes the request and says the wording is this change's, not a ruling",
  /v5\.92 \(2026-12-17; the commissioner asked for this count to be fixed: "Fix it here"\. The wording is this change's,\s+not a ruling\)/.test(L));
A("...and names why the total waits for a closed season", /The total now shows only\s+for a season that has closed \(M\.seasonClose\) with two weeks or more/.test(L));
A("no line draws the old count straight after Rule 9.1", !/"\)\. All " \+ word\(weeks\.length\)/.test(L));

console.log("## 5. the rulebook's Playoff MVP has a name on hover");
/* v5.92: v5.88 put "Playoff MVP" in Rule 9.4, and tools/ui/abbr.test.cjs (not part of npm test) found MVP printed with no
   name. The glossary's one line names it everywhere it prints */
const AB = R("src/s2/js/abbr.js"), P3 = R("src/live/part3_content.js");
A("the glossary names MVP once, in its EXTRA list", count(AB, 'MVP: "Most Valuable Player",') === 1 && AB.indexOf('MVP: "Most Valuable Player"') > AB.indexOf("var EXTRA = {") && AB.indexOf('MVP: "Most Valuable Player"') < AB.indexOf("var HEAD_EXTRA"));
A("...and the rulebook still prints the term it names (Rule 9.4's Playoff MVP)", /Playoff MVP/.test(P3));

console.log("## 6. the changelog entry");
const CG = {};
new Function("CG", R("src/live/part3_content.js"))(CG);
const log = (CG.CONTENT.rulebook.changelog || []).find((e) => e.version === "5.92");
const logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
A("the changelog has v5.92, dated", !!log && /^\d{4}-\d{2}-\d{2}$/.test(log.dateIso), log && log.dateIso);
A("...it says what changed: Players of the Week on the Awards tab, the weeks counted once the season is over",
  /Players of the Week/.test(logT) && /Awards/.test(logT) && /weeks/.test(logT) && /season (is|has) (over|closed|ended)|closes/.test(logT), logT);
A("...and the empty state said in words", /None named yet/.test(logT) && /The first awards come after Week 1/.test(logT), logT);
A("...and the rulebook's MVP named on hover", /MVP/.test(logT) && /Most Valuable Player/.test(logT), logT);
A("...it does not quote the wrong sentences it replaces", !/All (zero|one|two) weeks/.test(logT) && !/\b0 Players of the Week/.test(logT), logT);
A("...and keeps the house rules: no dashes, no spaced hyphens, no gendered pronouns", !!log && !DASHES.test(logT) && !/ - /.test(logT) && !/\b(he|his|him|she|her)\b/i.test(logT), logT);

console.log("\n" + pass + "/" + (pass + fail) + " checks passed" + (fail ? "\n" + fail + " FAILED" : ""));
process.exit(fail ? 1 : 0);
