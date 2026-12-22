/* v4.80: the follow-up to the v4.79 rulebook revision. Commissioner, 2026-12-01: "Fix everything in your "not done"
   notes. If you need my ruling on anything, just ask." His rulings on the four questions put to him:
   reschedules: "Special circumstances"; disconnections: "Resume the time left"; dangerous contact: "There is no such
   thing as dangerous contact in this league as it is a video game and not real."; a player at a series limit: "they are
   removed from any future lineups for that series and unable to be re-added to them until the next series schedule is
   available and the team must fill that hole with an eligible player before the lineup deadline."
   Run: node tools/rulebook-followup-v480.test.cjs */
const fs = require("fs"), path = require("path");
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
let fails = 0, n = 0;
function A(name, cond, extra) { n++; if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 400) : "")); } }
const raw = R("src/live/part3_content.js");
const rb = JSON.parse(raw.slice("CG.CONTENT = ".length, raw.lastIndexOf(";"))).rulebook;
const sec = (id) => { for (const c of rb.chapters) for (const s of c.sections) if (s.id === id) return s; };
const all = [];
for (const c of rb.chapters) { if (c.intro) all.push([c.num + " intro", c.intro]); for (const s of c.sections) { (s.paragraphs || []).forEach((t, i) => all.push([s.id + " p" + (i + 1), t])); (Array.isArray(s.full) ? s.full : []).forEach((t, i) => all.push([s.id + " full " + (i + 1), String(t)])); } }
const hits = (re) => all.filter((u) => re.test(u[1])).map((u) => u[0]);

console.log("\n# the rulings");
A("Rule 7.4 is repealed, in one paragraph, and keeps its number", sec("7.4").title === "Dangerous contact (repealed)" && sec("7.4").paragraphs.length === 1 && /^This rule is repealed\. Contact between players in a game is part of the game and is not by itself a ground for league discipline\. Conduct in a game is governed by Rule 7\.3\.$/.test(sec("7.4").paragraphs[0]));
A("...no baseline, no definition, no other rule relies on it", hits(/baseline sanction|mandatory: a verified violation/).length === 0 && !/Dangerous contact/.test(sec("10.1").paragraphs[1]) && !/dangerous/.test(sec("7.3").paragraphs[0]) && /Conduct in a game is ruled on under Rule 7\.3\./.test(sec("7.7").paragraphs[2]) && hits(/Rules 7\.3 and 7\.4/).length === 0);
A("...and the site's discipline forms no longer cite it", !/Rules 7\.3 and 7\.4/.test(R("src/s2/js/pages/desk.js")) && !/Rule 7\.4 dangerous contact/.test(R("src/live/part_live.js")));
A("Rule 3.2 follows Rule 3.3: special circumstances", /a reschedule is available only in special circumstances approved by league staff under Rule 3\.3, of which a genuine connection problem affecting both clubs is one\./.test(sec("3.2").paragraphs[4]));
A("Rule 4.3: reload and resume, only the time that remained", /The clubs then reload and resume the game, playing only the time that remained on the game clock, and/.test(sec("4.3").paragraphs[1]) && hits(/reload and replay the game/).length === 0);
A("Rule 8.3: the spot is filled with an eligible player by the lineup lock, and the player is out until the next series", /must fill the open spot with an eligible player by the night's lineup lock \(Rule 3\.2\)\. The player may not be added to a lineup again until the next series\./.test(sec("8.3").paragraphs[2]));
A("Rule S2.7: the same deadline, no puck-drop allowance, four games ends the series for the player", /must fill each open spot with an eligible player by the night's lineup lock for the game in which it arises \(Rule 3\.2\); the player may be dressed again from the fifth game\. A player removed for reaching the limit of four \(4\) games may not be added to a lineup again in that series\./.test(sec("S2.7").paragraphs[1]) && hits(/by puck drop if the lock has passed/).length === 0);

console.log("\n# out-of-date statements");
/* v5.77 (commissioner 2026-12-17, "Delete them"): Season 1's composition is deleted instead of stated as past; 2.1.1 states the Season 2 roster and minimums */
A("Season 1's composition is gone and Rule 2.1 states the Season 2 roster", /For Season 2 the commissioner has set the roster at fifteen \(15\) players for the whole season, with minimums of six \(6\) forwards, four \(4\) defensemen and one \(1\) goaltender/.test(sec("2.1").paragraphs[0]) && hits(/For Season 1 the composition was/).length === 0 && !/The composition in force is seven/.test(sec("2.1").paragraphs[0]));
/* v6.14 (audit of 2026-12-22, rulesB-13): the opening sentence of Rule S2.2, which ended "Rule S2.1 sets the date on
   which each closes.", is spent and was deleted with two other Season 1 sentences. The check that the clause was
   PRESENT is now a check that it is GONE from the whole book and that the three sentences the row kept are the
   paragraph, word for word. Nothing may say "remain open", as before. */
A("nothing says Season 2 registration or owner applications remain open, or when they opened", hits(/remain open \(Rule (1\.1|2\.4)\)/).length === 0 && hits(/Rule S2\.1 sets the date on which each closes|Registration for Season 2 and owner applications opened/).length === 0
  && sec("S2.2").paragraphs[0] === "Every club's ownership is decided again for Season 2: a sitting Owner applies for Season 2 like any other member. An application is made for one season, and an application for an earlier season carries no weight. Only a member signed up to play in Season 2 may apply.");
A("Chapter S2 no longer speaks of Season 1 as unfinished", !/Until Season 1 is complete|Season 1's final scheduled|If Season 1's final moves/.test(JSON.stringify(rb.chapters.find((c) => String(c.num) === "S2"))));
A("the retired game stats desk is gone from Rule 2.6, both formats", hits(/game stats desk/).length === 0);
A("the Discord grace period is twenty-four (24) hours, both formats", /out of the server for twenty-four \(24\) hours,/.test(sec("1.1").paragraphs[3]) && /out of the server for twenty-four \(24\) hours,/.test(sec("1.1").full[3]) && hits(/about a day,/).length === 0);
A("Chapter 0 names the seats Rule 2.8 requires before a draft", /each club's Owner and General Manager are seated \(Rule 2\.8\)\./.test(sec("0.2").paragraphs[1]) && /every club's Owner and General Manager are seated \(Rule 2\.8\)\./.test(sec("0.9").paragraphs[0]));
A("Rule 1.3 no longer promises chat \"immediately\" beside the ten-minute wait", !/read and chat immediately/.test(sec("1.3").paragraphs[3]) && /ten \(10\) minutes before they can post at all/.test(sec("1.3").paragraphs[3]));
A("Players of the Week speaks of position groups, as the automation does", /every one of them in that position group; a player who played in two position groups that week is eligible for neither\./.test(sec("9.1").paragraphs[1]));
A("the floor is rounded to a whole game, not \"the nearest\"", /The result is rounded to a whole game, with/.test(sec("8.3").paragraphs[3]));

console.log("\n# one form throughout");
A("every clock time says Eastern Time", hits(/\b(AM|PM|midnight) Eastern(?! Time)/).length === 0, hits(/\b(AM|PM|midnight) Eastern(?! Time)/));
A("the league Discord, not the league's Discord", hits(/the league's Discord/).length === 0);
A("no archaic \"save that\"", hits(/\bsave that\b/).length === 0, hits(/\bsave that\b/));
A("operative periods carry the house figure", hits(/\b(ten|five|sixty) minutes\b/).length === 0, hits(/\b(ten|five|sixty) minutes\b/));
A("the rendered schedule sentence carries it too (the generator)", /word\(sh\.nights\) \+ " \(" \+ sh\.nights \+ "\)"/.test(R("src/live/part5b_public2.js")) && /word\(sh\.perNight\) \+ " \(" \+ sh\.perNight \+ "\)"/.test(R("src/live/part5b_public2.js")));

console.log("\n# the changelog");
const e = rb.changelog.find((c) => c.version === "4.80"), t = JSON.stringify(e || {});
A("4.80 has its entry", !!e);
A("...naming the repeal and the rules changed", /Rule 7\.4/.test(t) && /repealed/.test(t) && /Rule 3\.2/.test(t) && /Rule 4\.3/.test(t) && /S2\.7/.test(t));
A("...in the house style", !/[–—]| - /.test(t));
console.log(fails ? "\n" + fails + " of " + n + " FAILED" : "\nall " + n + " passed");
process.exit(fails ? 1 : 0);
