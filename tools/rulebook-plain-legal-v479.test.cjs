/* v4.79: the rulebook's editorial revision. Commissioner, 2026-12-01: "Can you look through the actually writing of the
   rulebook and remove any AI phrases and other AI sounding sentences. I want the rulebook to sound legal, clearly
   understandable, direct and professional. I got this idea from reading "Two rules keep the postseason honest." ...
   Phrases or sentences like this should be removed to cause as little confusion as possible", then "Check your work and
   make no mistakes. I want the rulebook to feel like it was written by a Harvard Law School graduate."
   Wording only: no rule changed. This file pins the standard so the filler does not come back; the rules themselves are
   pinned by the feature tests, each of which follows the new wording with a v4.79 note.
   Run: node tools/rulebook-plain-legal-v479.test.cjs */
const fs = require("fs"), path = require("path");
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
let fails = 0, n = 0;
function A(name, cond, extra) { n++; if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 400) : "")); } }
const raw = R("src/live/part3_content.js"), PRE = "CG.CONTENT = ";
const rb = JSON.parse(raw.slice(PRE.length, raw.lastIndexOf(";"))).rulebook;
const units = [];
for (const c of rb.chapters) { if (c.intro) units.push([c.num + " intro", c.intro]); for (const s of c.sections) { (s.paragraphs || []).forEach((t, i) => units.push([s.id + " p" + (i + 1), t])); (Array.isArray(s.full) ? s.full : []).forEach((t, i) => units.push([s.id + " full " + (i + 1), String(t)])); } }
const hits = (re) => units.filter((u) => re.test(u[1])).map((u) => u[0]);

console.log("\n# the commissioner's example and its kind are gone");
A("\"Two rules keep the postseason honest\" is gone from both formats", hits(/keep the postseason honest/).length === 0);
A("no framing or commentary sentences", hits(/\bby design\b|There is no market to conduct|Between seasons the league is reset|Series are decided on depth|needs most\b|Here is how|In short,|Put simply/).length === 0, hits(/\bby design\b|There is no market to conduct|Between seasons the league is reset|Series are decided on depth/));
A("no \"the provision exists\" justifications", hits(/(provision|exception|report|ten minutes|ten-minute period) exists? (for|so|because)/).length === 0);
A("no figurative carry-a-club language", hits(/carry a club alone|carried its regular season|what a developing league/).length === 0);

console.log("\n# plain legal diction");
A("no soft or conversational words", hits(/\b(simply|genuinely|quietly|of course|in other words|right through|for good|walks? away|go-to)\b/i).length === 0, hits(/\b(simply|genuinely|quietly|of course|in other words|right through|for good|walks? away)\b/i));
A("no archaic legalese either", hits(/\b(herein|hereinafter|aforesaid|aforementioned|thereof|therein|hereby|pursuant to|witnesseth)\b/i).length === 0);
A("no second person", hits(/\b(you|your)\b/i).length === 0, hits(/\b(you|your)\b/i));
A("no em or en dashes", hits(/[–—]/).length === 0);
A("no gendered pronouns", hits(/\b(he|him|his|she|her|hers)\b/).length === 0, hits(/\b(he|him|his|she|her|hers)\b/));
A("American spelling", hits(/\b(colour|centre|defence|cancelled|afterwards|whilst)\b/i).length === 0, hits(/\b(colour|centre|defence|cancelled|afterwards|whilst)\b/i));
A("dates in American order", hits(/\b\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\b/).length === 0);

console.log("\n# one term for one thing");
A("game-week, hyphenated, including its definition", hits(/\bgame weeks?\b/i).length === 0 && /“game-week” means/.test(rb.chapters.find((c) => String(c.num) === "10").sections[0].paragraphs[0]), hits(/\bgame weeks?\b/i));
A("EASHL club, never EA club", hits(/\bEA clubs?\b/).length === 0, hits(/\bEA clubs?\b/));
A("the offices are written out", hits(/\b(GM|AGM)\b/).length === 0, hits(/\b(GM|AGM)\b/));

console.log("\n# rules the revision was checked against stay stated");
const sec = (id) => { for (const c of rb.chapters) for (const s of c.sections) if (s.id === id) return s; };
A("the playoff floor and series cap of Chapter 0", /at least twelve \(12\) regular-season games, the playoff eligibility floor \(Rule 8\.3\), to be dressed in the playoffs\./ /* v5.34: twelve */.test(sec("0.8").paragraphs[1]) && /A playoff appearance cap of four \(4\) games per player per series applies to every player \(Rule 8\.3\)\./.test(sec("0.8").paragraphs[1]));
A("the catch-all loadout ban of Rule 4.5 (an edit that cut it was rejected)", /no pre-built loadout, no special class, no special character and none of its cosmetics may be dressed in any CGHL game, at any position\./.test(sec("4.5").paragraphs[2]));
A("a manager's protection ends with the role (an edit that cut it was rejected)", /The protection from waiver and trade ends with the role/.test(sec("2.6").paragraphs[2]));
A("the ruling's own words for a skipped selection are kept", /the selection is skipped and goes empty/.test(sec("0.5").paragraphs[1]) && /the selection is skipped and goes empty/.test(sec("2.8").paragraphs[5]));
A("the Season 2 site's book is the same text", R("src/s2/js/rulebook.js").includes(sec("0.8").paragraphs[1]));

console.log("\n# the changelog");
const e = rb.changelog.find((c) => c.version === "4.79"), t = JSON.stringify(e || {});
A("4.79 has its entry", !!e);
A("...saying that no rule changed", /No rule changed/.test(t) && /No requirement, limit, deadline, number or penalty changed/.test(t));
console.log(fails ? "\n" + fails + " of " + n + " FAILED" : "\nall " + n + " passed");
process.exit(fails ? 1 : 0);
