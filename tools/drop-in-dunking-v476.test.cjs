/* v4.76: Rule 4.7, Drop-Ins: dunking. Commissioner, 2026-12-01: "add a rule for drop in games in the rulebook that
   "dunking" is not allowed in any organized drop in games that use the league's automated system. This rule does not
   apply to team vs team unofficial scrimmages or official league season games. "Dunking" is allowed in official league
   season games ... The only league sanctioned event where "Dunking" is prohibited is in the official drop in lobbies",
   with the definition, the retreat to the blue line, the give-back after an unintentional recovery, the goal owed after
   a goal scored off the pass, and "acted on by officials only with visual proof of the infraction via a screen recording
   or other form a video. Hearsay will not be taken seriously in a report." He asked for the wording to be reworked for
   clarity, approved the draft, and ruled on the name: "keep "drop-in" as we are currently changing "Pickup game(s)" to
   "Drop-In(s)"". Run: node tools/drop-in-dunking-v476.test.cjs */
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let fails = 0, n = 0;
function A(name, cond, extra) {
  n++;
  if (cond) console.log("  ok  " + name);
  else { fails++; console.log("  FAIL " + name + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 300) : "")); }
}

/* the content file is one JSON object behind a fixed prefix: read as data */
const raw = R("src/live/part3_content.js");
const PRE = "CG.CONTENT = ";
const content = JSON.parse(raw.slice(PRE.length, raw.lastIndexOf(";")));
const rb = content.rulebook;
const ch4 = rb.chapters.find((c) => String(c.num) === "4");
const sec = ch4.sections.find((s) => s.id === "4.7");

console.log("\n# Rule 4.7 exists, last in Chapter 4, in the basic text");
A("Chapter 4 ends 4.6, 4.7", ch4.sections.map((s) => s.id).join(" ") === "4.1 4.2 4.3 4.4 4.5 4.6 4.7");
A("its title names Drop-Ins and dunking", !!sec && sec.title === "Drop-Ins: dunking", sec && sec.title);
A("four paragraphs: scope, definition, duties, enforcement", !!sec && Array.isArray(sec.paragraphs) && sec.paragraphs.length === 4);
A("no Rule 7.8 was created (that number is held by unpublished work)", !rb.chapters.some((c) => c.sections.some((s) => s.id === "7.8")));
const P = (sec && sec.paragraphs) || ["", "", "", ""];

console.log("\n# scope: Drop-Ins only");
A("it governs games run through the league's automated lobby system in the Discord", /This rule governs Drop-Ins: games organized through the league's automated lobby system in the league Discord\./.test(P[0]));
A("official league games are outside it, and dunking is permitted there", /It does not govern official league games, in which dunking is permitted\./.test(P[0]));
A("an unofficial scrimmage is outside it, is not league-sanctioned, and the two teams decide",
  /It does not govern an unofficial scrimmage that two teams arrange between themselves without league staff\. Such a scrimmage is not a league-sanctioned event, and whether dunking is permitted in it is for the two teams to decide\./.test(P[0]));
A("Drop-Ins are the only league-sanctioned games where it is prohibited", /Drop-Ins are the only league-sanctioned games in which dunking is prohibited\.$/.test(P[0]));

console.log("\n# the definition");
A("the goaltender's pass-out to keep the clock running", /A goaltender who has covered the puck may pass it out, instead of holding it for a whistle, to keep the game clock running\./.test(P[1]));
A("dunking is attempting to score directly off that pass", /"Dunking" means attempting to score directly off that pass\.$/.test(P[1]));

console.log("\n# what the opposing team must do");
A("no intentional recovery of the pass", /no player on the opposing team may intentionally take possession of the pass\./.test(P[2]));
A("withdraw to the blue line and allow the recovery", /The opposing team must withdraw to the blue line of the goaltender's zone and allow the goaltender's team to recover the puck\./.test(P[2]));
A("an unintentional recovery: give the puck back and leave the zone", /An opposing player who recovers the pass unintentionally must return the puck to the goaltender's team at once and leave the zone\./.test(P[2]));
A("a goal scored off the pass: one uncontested goal owed", /If the opposing team recovers the pass and scores as a result, it must allow the goaltender's team to score one \(1\) uncontested goal as restitution\.$/.test(P[2]));

console.log("\n# enforcement: reportable, video only");
A("reported to league staff, ruled on under Chapter 7", /A violation of this rule may be reported to league staff, who rule on it under Chapter 7\./.test(P[3]));
A("acted on only with video, such as a screen recording", /League staff act on a report only where it is supported by video of the play, such as a screen recording\./.test(P[3]));
A("a member's account alone is not acted on", /A report supported only by a member's account is not acted on\.$/.test(P[3]));

console.log("\n# the name, the register and the other copies");
const all = P.join(" ");
A("the rule says Drop-In, never pickup (the commissioner's ruling on the name)", /Drop-Ins/.test(all) && !/pick-?up/i.test(all) && !/pick-?up/i.test(sec ? sec.title : ""));
A("house style: no em or en dashes, no spaced hyphen, they/them, American spelling", !/[–—]| - /.test(all) && !/\b(he|him|his|she|her)\b/.test(all) && !/defence|centre|colour/.test(all));
A("the Season 2 site's book carries the rule", /"id":"4\.7","title":"Drop-Ins: dunking"/.test(R("src/s2/js/rulebook.js")) && R("src/s2/js/rulebook.js").includes(P[2]));
A("the classic backup renders it too (the rulebook is one source)", /CG\.CONTENT\.rulebook|rulebook\.chapters/.test(R("src/live/part5a_public.js") + R("src/live/part_live.js")));

console.log("\n# the changelog");
const e = rb.changelog.find((c) => c.version === "4.76");
const t = JSON.stringify(e || {});
A("4.76 has its entry", !!e);
A("...naming the rule, Drop-Ins, the goal owed and the video requirement", /Rule 4\.7/.test(t) && /Drop-In/.test(t) && /uncontested goal/.test(t) && /video/.test(t));
A("...and saying where dunking stays legal", /official league games/.test(t) && /scrimmage/.test(t));
A("...in the house style", !/[–—]| - /.test(t));

console.log(fails ? "\n" + fails + " of " + n + " FAILED" : "\nall " + n + " passed");
process.exit(fails ? 1 : 0);
