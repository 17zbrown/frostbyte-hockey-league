/* v6.16 (the full audit, 2026-12-22): the ten rule sentences the commissioner approved.
   v6.08 held six rows and v6.14 held four, because each changes what the book promises: a registration the league
   office confirms (Rule 1.1), a lineup under the cap (Rule 2.5), a narrow power to correct a position (Rule 2.9), a
   game the league office has verified (Rule 6.1), the lobby code as a condition of the import (Rule 6.2, twice), the
   movement deadline week (Rule 2.4), a ban change posted with the week's schedule (Rule 4.5), the week's lineups on
   My Hub (Rule 5.3) and the Honors and history tab (Rule 6.1). The site does none of those today. The commissioner
   read all ten on 2026-12-22 and answered: "Ship the ten".
   Before they shipped, one reader proved each sentence against the site and the SQL records and a second tried to
   prove it wrong. Three things changed on the way, each to the narrower wording:
   - Rule 5.3 says "their own page on the league's website" (the book has no second person) and stops at what a
     player sees about themselves. A sentence about the Game Center was cut: the commissioner did not read it.
     v6.17: he read it later the same day and answered "Ship both", so Rule 5.3 carries it now (tools/rules-followups-v617.test.cjs).
   - Rule 6.1 says "the number of regular-season games played in that stint", which is what the profile prints.
   - Rules 0.1 and 10.1 list the movement deadline week with the season settings, as decision 30 said they would.
   Four places in the shelved full format drop old page names in the same release (Rule 0.3 once, Rule 2.6 three times).
   Rows are [finding id, rule, where, old text, new text]. */
const fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fails = 0, n = 0;
function A(name, cond, extra) { n++; if (cond) console.log("ok   " + name); else { fails++; console.log("FAIL " + name + (extra ? "  (" + JSON.stringify(extra).slice(0, 300) + ")" : "")); } }
const count = (hay, needle) => hay.split(needle).length - 1;

const src = R("src/live/part3_content.js");
const C = JSON.parse(src.slice("CG.CONTENT = ".length, src.lastIndexOf(";")));
const SEC = {};
(function walk(o) { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { if (Array.isArray(o.paragraphs) && (o.num != null || o.id != null)) SEC[String(o.num != null ? o.num : o.id)] = o; Object.keys(o).forEach((k) => { if (k !== "changelog") walk(o[k]); }); } })(C.rulebook);
const para = (rule, where) => { const m = /^(paragraphs|full)\[(\d+)\]$/.exec(where), s = SEC[rule]; return s && m && s[m[1]] ? String(s[m[1]][+m[2]] || "") : ""; };
const basicOf = (rule) => (SEC[rule] ? SEC[rule].paragraphs.join("\n") : "");

const VER = "6.16";
const ROWS = [
 [
  "mirror-signup-5",
  "1.1",
  "paragraphs[0]",
  "until the league office has confirmed their registration and the player is on a club's roster",
  "until the player has registered for the season and is on a club's roster"
 ],
 [
  "mirror-roster-12",
  "2.5",
  "paragraphs[0]",
  "A club shall not ice a lineup, complete a trade, claim a waived player or make a bid if the move would place its payroll above the cap.",
  "A club shall not complete a trade, claim a waived player or make a bid if the move would place its payroll above the cap."
 ],
 [
  "mirror-trades-5",
  "2.9",
  "paragraphs[1]",
  "The commissioner retains a narrow authority to correct a position after the deadline where the error was the league office's own.",
  "A commissioner may still approve a position change after the deadline, as a commissioner may edit any player at any time (Rule 2.6)."
 ],
 [
  "rulesA-19",
  "2.4",
  "paragraphs[0]",
  "game-week, which is the league-posted deadline week announced before the season.",
  "game-week, which is the deadline week the commissioner has set for Season 2. The commissioner sets the deadline week for each season and publishes it before the season begins."
 ],
 [
  "rulesA-19-c1",
  "0.1",
  "paragraphs[2]",
  "once published for a season, they are binding for its duration.",
  "once published for a season, they are binding for its duration. The game-week in which the movement deadline falls is also a season setting (Rule 2.4)."
 ],
 [
  "rulesA-19-c2",
  "10.1",
  "paragraphs[2]",
  "and the number of draft rounds.",
  "and the number of draft rounds. The game-week in which the movement deadline falls is a season setting (Rule 2.4)."
 ],
 [
  "mirror-record-9",
  "6.1",
  "paragraphs[0]",
  "the official record controls once the league office has verified the game under this chapter.",
  "the official record controls once the game's result is published, subject to correction under Rule 6.3."
 ],
 [
  "rulesB-7",
  "6.1",
  "paragraphs[3]",
  "keeps one season line, shown on the main page of the player's profile, and the Honors and history tab of that profile divides it by club, each club's line counting only the games played for that club and the club lines together making up the season line.",
  "keeps one season line, shown on the player's profile. The Clubs section of that profile lists each stint the player has had with a club and the number of regular-season games played in that stint. Each club's line counts only the games played for that club, and the club lines together make up the season line."
 ],
 [
  "mirror-record-2",
  "6.2",
  "paragraphs[0]",
  "it must be played in the correct private lobby (the game's 6-digit code) between the two clubs' linked EASHL clubs",
  "it must be played as a private club game between the two clubs' linked EASHL clubs"
 ],
 [
  "mirror-record-2b",
  "6.2",
  "paragraphs[1]",
  "Repeated play outside the assigned lobby, which breaks the automatic import, is subject to discipline under Chapter 7.",
  "Repeated play outside the assigned lobby (Rule 4.2) is subject to discipline under Chapter 7."
 ],
 [
  "rulesA-7",
  "4.5",
  "paragraphs[1]",
  "and any change is posted with that week’s schedule and in the changelog.",
  "and any change is posted in the changelog."
 ],
 [
  "rulesB-6",
  "5.3",
  "paragraphs[2]",
  "Every rostered player can also see, from My Hub, the lineups their club's management has set for the week and which six (6) players are dressed for each game.",
  "Every rostered player can also see, on their own page on the league's website, whether they are dressed for each of their club's upcoming games in the current game-week."
 ],
 [
  "main-2",
  "0.3",
  "full[3]",
  "may withdraw their own sign-up from the Register page (Rule 1.1)",
  "may withdraw their sign-up from their own page on the league's website (Rule 1.1)"
 ],
 [
  "main-3",
  "2.6",
  "full[1]",
  "From the Management page of Team HQ",
  "From the Front office tab of Team HQ"
 ],
 [
  "main-4",
  "2.6",
  "full[1]",
  "with one exception: the Management page (the front office, this permissions table and the approval queue)",
  "with one exception: the Front office tab (the club's seats, this permissions table and the approval queue)"
 ],
 [
  "main-5",
  "2.6",
  "full[1]",
  "The Management page carries no roster or cap moves",
  "The Front office tab carries no roster or cap moves"
 ]
];

console.log("## each approved text is in its paragraph once, and the text it replaced is gone");
A("16 rows over 12 rules: the ten sentences, two companions and four shelved page names", ROWS.length === 16 && new Set(ROWS.map((r) => r[1])).size === 12, [ROWS.length, new Set(ROWS.map((r) => r[1])).size]);
ROWS.forEach((r) => {
  const p = para(r[1], r[2]);
  A(r[0] + ", Rule " + r[1] + " " + r[2] + ": " + r[4].slice(0, 60), count(p, r[4]) === 1 && (r[4].includes(r[3]) || !p.includes(r[3])), [count(p, r[4]), p.includes(r[3])]);
});
const TEN = ROWS.filter((r) => r[2].startsWith("paragraphs") && !/-c\d$/.test(r[0]));
A("ten of them are the sentences the commissioner read (Rules 1.1, 2.4, 2.5, 2.9, 4.5, 5.3, 6.1 twice, 6.2 twice)",
  TEN.length === 10 && TEN.map((r) => r[1]).sort().join() === "1.1,2.4,2.5,2.9,4.5,5.3,6.1,6.1,6.2,6.2", TEN.map((r) => r[1]).sort().join());

console.log("## the Season 2 site's copy of the book carries them (src/s2/js/rulebook.js is generated)");
const s2 = R("src/s2/js/rulebook.js");
const inS2 = (t) => s2.includes(JSON.stringify(t).slice(1, -1)) || s2.includes(t);
A("every new basic text is in the generated file", ROWS.filter((r) => r[2].startsWith("paragraphs") && !inS2(r[4])).length === 0, ROWS.filter((r) => r[2].startsWith("paragraphs") && !inS2(r[4])).map((r) => r[0]));
A("no replaced basic text is left in it", ROWS.filter((r) => r[2].startsWith("paragraphs") && !r[4].includes(r[3]) && inS2(r[3])).length === 0, ROWS.filter((r) => r[2].startsWith("paragraphs") && !r[4].includes(r[3]) && inS2(r[3])).map((r) => r[0]));

console.log("## what the ten did not touch");
A("Rule 2.4 still fixes Season 2's deadline at the Friday of the fourth (4th) game-week", count(basicOf("2.4"), "closes at midnight Eastern Time at the end of the Friday of the fourth (4th) game-week, which is the deadline week the commissioner has set for Season 2.") === 1);
A("Rule 2.9 still closes requests and approvals at the deadline, and the commissioner's sentence is its one exception",
  /no request may be filed and none may be approved/.test(basicOf("2.9")) && basicOf("2.9").indexOf("A commissioner may still approve a position change after the deadline") > basicOf("2.9").indexOf("none may be approved"));
A("Rule 2.6 still carries the power Rule 2.9 cites", /A commissioner may move, remove or edit any player at any time/.test(basicOf("2.6")));
A("the duty to play in the league's private lobby stays in Rule 4.2", /League games are played in private lobbies secured by a lobby code issued by the league office/.test(basicOf("4.2")));
A("Rule 4.6 still points at Rule 6.2 for play outside the assigned lobby", /playing outside the assigned lobby under Rule 6\.2/.test(basicOf("4.6")) && /Repeated play outside the assigned lobby \(Rule 4\.2\) is subject to discipline under Chapter 7\./.test(basicOf("6.2")));
A("Rule 6.3 is still the correction rule Rule 6.1 cites", !!SEC["6.3"] && /orrection/.test(SEC["6.3"].title || SEC["6.3"].heading || JSON.stringify(SEC["6.3"]).slice(0, 200)));
A("Rule 2.5 still bars a trade, a claim and a bid over the cap", /A club shall not complete a trade, claim a waived player or make a bid if the move would place its payroll above the cap\./.test(basicOf("2.5")));
A("Rule 5.3 carries the Game Center sentence once, since the commissioner read it (2026-12-22, \"Ship both\")", count(basicOf("5.3"), "From a game's own lock until the game is final or voided, that game's Game Center shows the lineup each club has filed.") === 1);

console.log("## the house rules for rule text");
const basic = Object.keys(SEC).map((k) => SEC[k].paragraphs.join("\n")).join("\n");
A("the book still has no second person", !/\b(you|your)\b/i.test(basic));
A("no row added a dash or a semicolon", ROWS.every((r) => !/[\u2014\u2013]| - /.test(r[4]) && count(r[4], ";") <= count(r[3], ";")));
["My Hub", "Honors and history tab", "league-posted deadline week", "has verified the game under this chapter", "which breaks the automatic import", "with that week\u2019s schedule and in the changelog"]
  .forEach((w) => A('no basic paragraph says "' + w + '"', !basic.includes(w)));
const full = Object.keys(SEC).map((k) => (SEC[k].full || []).join("\n")).join("\n");
A("the shelved full format no longer names the Register page in Rule 0.3 or the Management page in Rule 2.6", !para("0.3", "full[3]").includes("Register page") && !para("2.6", "full[1]").includes("Management page") && full.length > 1000 && !full.includes("Register page") && !full.includes("Management page"));

console.log("## the profile's Clubs column, which Rule 6.1 now names (src/s2/js/pages/profile.js)");
const pf = R("src/s2/js/pages/profile.js");
A("the column is still called Clubs and counts regular-season games by stint", pf.includes('kicker: "Clubs"') && pf.includes("r.club === t.club && r.at >= t.from && (!t.to || r.at <= t.to)"));
A("the one-club caption claims every game only when no counted game sits outside the listed stints",
  pf.includes('outside ? "This stint\'s games. The season numbers above also count games played from the training camp pool." : "Every game in the season numbers above was played for this club."') &&
  pf.includes("var outside = log.some(function (r) { return !p.tenures.some(function (t) {"));

console.log("## the changelog");
const e = (C.rulebook.changelog || []).find((x) => x.version === VER);
const eT = e ? e.summary + " " + e.items.join(" ") : "";
A("the changelog has a " + VER + " entry with no dash and no semicolon", !!e && !/[\u2014\u2013;]/.test(eT), e && e.summary);
["0.1", "1.1", "2.4", "2.5", "2.9", "4.5", "5.3", "6.1", "6.2", "10.1"].forEach((r) => A("the entry names Rule " + r, new RegExp("(Rules?|and|,) (?:[0-9S.]+(?:, | and ))*" + r.replace(".", "\\.") + "(?![0-9])").test(eT), eT.slice(0, 200)));
A("the entry says these change what the book promises", /promise|requires|no longer/.test(eT));

console.log(fails ? "\n" + fails + " of " + n + " FAILED" : "\nall " + n + " passed");
process.exit(fails ? 1 : 0);
