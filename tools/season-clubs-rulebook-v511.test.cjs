/* v5.11 season clubs: the rulebook for the Season 2 clubs and the single-table playoffs. Commissioner, 2026-12-05: "Our 7
   teams for season 2 will be the following: Ottawa Senators, Boston Bruins, Florida Panthers, New York Islanders, Columbus
   Blue Jackets, Chicago Blackhawks, Colorado Avalanche, Carolina Hurricanes" (asked and confirmed: all eight listed); "Keep
   S1 history intact"; "remove conferences for season 2. The top 4 teams in points make the playoffs and the bracket will be
   1 v4 and 2 v 3" (the two winners then meet in the final).
   The reading kept: Chapters 0 and 8 keep the two-division format as the basic format's default (the format Season 1 was
   played in, and the database's default while seasons.playoff_field is null), and Season 2's single table is its
   exception, stated in Rule S2.9 with a "Season 2" sentence where the general rule states the field or the bracket, as
   Rules 2.6 and 8.3 already point to Chapter S2.
   Pins, in the rendered book (CG.rulebookForFormat, the live site's renderer) and in the Season 2 site's copy
   (src/s2/js/rulebook.js): every new sentence in force, every replaced phrase gone, the Season 1 default untouched, the
   Appendix A trap (v3.26) still closed, and the house register.
   Run: node tools/season-clubs-rulebook-v511.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const ctx = { CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const RENDER = R("src/live/part5b_public2.js").match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/g) || [];
if (RENDER.length !== 1) throw new Error("CG.rulebookForFormat is found " + RENDER.length + " times in part5b_public2.js; expected once");
vm.runInContext(RENDER[0], ctx);
const rb = ctx.CG.CONTENT.rulebook;
const books = { basic: ctx.CG.rulebookForFormat(rb, "basic"), full: ctx.CG.rulebookForFormat(rb, "full") };
const bound = (fmt, id) => books[fmt].chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === id) || { paragraphs: [] };
const sec = (id) => bound("basic", id).paragraphs;
const s2book = R("src/s2/js/rulebook.js");

/* the new text, word for word */
const T = {
  p01: "six (6) game-weeks, a postseason of best-of-seven series, and every player returned to the draft pool at its end.",
  p08: "Season 2 has no divisions or conferences: the top four (4) clubs in points qualify, the first seed meets the fourth and the second seed meets the third, and the two winners meet in the final, so that the Season 2 postseason is played over two (2) rounds in two (2) game-weeks (Rule S2.9).",
  p81: "Season 2 has no divisions or conferences: its clubs are ranked in a single table, and Rule S2.9 governs their qualification and seeding in place of paragraphs 1 and 4 of this rule.",
  p83: "For Season 2, no club receives a bye, and in every series, the final included, the higher seed is the club seeded higher under Rule S2.9.",
  s21: "and the playoffs are played February 10 to 12 and February 17 to 19, 2027 (Rule S2.9).",
  /* v5.17 (commissioner, 2026-12-07): Carolina and Columbus withdrawn; S2.9 lists the six clubs ("List the six clubs now but keep it quiet") */
  /* v5.18 (commissioner, 2026-12-08): "Bring back the Kraken team ... for season 2": seven clubs, the Kraken last */
  /* v5.21 (commissioner, 2026-12-10): "add the St Louis Blues to the league": eight clubs, the Blues last */
  /* v5.27 (commissioner, 2026-12-11): "Change The Ottawa Senators to the Utah Mammoth.": still eight, the Mammoth in Ottawa's place, last */
  s29a: "Season 2 is played by eight (8) clubs: the Boston Bruins, the Chicago Blackhawks, the Colorado Avalanche, the Florida Panthers, the New York Islanders, the Seattle Kraken, the St. Louis Blues and the Utah Mammoth. A club that played in Season 1 and is not among them does not play in Season 2, and its Season 1 record stands unchanged (Rule 6.1). Season 2 has no divisions or conferences: the eight (8) clubs are ranked in a single table by total points earned (Rule 8.1).",
  s29b: "At the conclusion of the regular season, the top four (4) clubs in the table qualify for the playoffs, with ties broken under Rule 8.2, and are seeded one through four in the order of the table. No club receives a bye. The playoffs are played over two (2) rounds in two (2) game-weeks: in the semi-finals the first seed meets the fourth and the second seed meets the third, and the two winners meet in the final. Each round is a best-of-seven series played within a single game-week in the 2-2-3 format of Rule 8.3, and in every series, the final included, the higher seed is the Home club for games 1, 2, 5 and 7 and the lower seed for games 3, 4 and 6. Seeding is fixed as Rule 8.1 provides and does not change between rounds, and every other provision of Chapter 8 applies unchanged."
};

console.log("# Rule S2.9: the eight clubs and the single table");
const S2 = rb.chapters.find((c) => c.num === "S2");
const s29 = S2.sections[S2.sections.length - 1];
A("Chapter S2 ends with S2.9, The clubs and the playoffs, after S2.8 (no section renumbered)", S2.sections.length === 9 && S2.sections[7].id === "S2.8" && s29.id === "S2.9" && s29.title === "The clubs and the playoffs");
A("S2.9 holds the two paragraphs, word for word, with no full text", s29.paragraphs.length === 2 && s29.paragraphs[0] === T.s29a && s29.paragraphs[1] === T.s29b && !s29.full, s29.paragraphs);
A("S2.9 binds in both formats (Chapter S2 has no shelved copy)", ["basic", "full"].every((f) => bound(f, "S2.9").paragraphs.join(" ") === T.s29a + " " + T.s29b));
/* v5.18: the Seattle Kraken returned (2026-12-08), so they leave the departing list below */
/* v5.21: the St. Louis Blues joined (2026-12-10) */
/* v5.27: the Utah Mammoth took the Ottawa Senators' place (2026-12-11), so the Mammoth leave the departing list below and the
   Senators join the clubs S2.9 must not name */
const EIGHT = ["Boston Bruins", "Chicago Blackhawks", "Colorado Avalanche", "Florida Panthers", "New York Islanders", "Seattle Kraken", "St. Louis Blues", "Utah Mammoth"];
A("the eight clubs of the rulings, each named once, and no withdrawn or replaced club (v5.17, v5.18, v5.21, v5.27)", EIGHT.every((c) => T.s29a.split(c).length === 2) && !/Carolina|Columbus|Ottawa|Senators/.test(T.s29a));
A("no departing club is named, and no EASHL club id or other long number is printed", !/Stars|Red Wings|Penguins|Canucks|Ottawa|Senators/.test(JSON.stringify(S2)) && !/\d{5,}/.test(T.s29a + T.s29b));

console.log("\n# the general rule keeps Season 1's format and points to S2.9");
A("Rule 0.1 names the series, not a round count", sec("0.1")[1].includes(T.p01));
A("Rule 0.8 states the Season 2 field and bracket after the default", sec("0.8")[0].endsWith("Seeding does not change between rounds. " + T.p08));
A("...and keeps the two-division default it follows", /Six \(6\) of the league's eight \(8\) clubs qualify: the top three \(3\) in each division\./.test(sec("0.8")[0]));
A("Rule 8.1 gains a fifth paragraph for Season 2", sec("8.1").length === 5 && sec("8.1")[4] === T.p81, sec("8.1")[4]);
A("...and its paragraphs 1 and 4 still state the two-division format (Season 1 kept)", /top three \(3\) clubs in each division qualify for the CGHL playoffs, producing a six-club field/.test(sec("8.1")[0]) && /^The league office assigns clubs to the East and West divisions/.test(sec("8.1")[3]));
const r81 = rb.chapters.flatMap((c) => c.sections).find((s) => s.id === "8.1");
A("8.1 paragraph 4 still equals its full text, so Appendix A does not shelve the East and West divisions (v3.26)", r81.paragraphs[3] === r81.full[3]);
const a81 = (books.basic.chapters.find((c) => c.num === "A").sections.find((s) => s.of === "8.1") || { paragraphs: [] }).paragraphs.join(" ");
A("...and A.8.1 carries no East and West sentence", !/East and West divisions/.test(a81), a81);
A("Rule 8.3 paragraph 1 ends with the Season 2 sentence", sec("8.3")[0].endsWith("its postseason begins with the division championship in the following game-week. " + T.p83));
A("...and paragraphs 3 and 4 still end with their S2.7 pointers (index-read tests line up)", /\(Rule S2\.7\)\.$/.test(sec("8.3")[2]) && /\(Rule S2\.7\)\.$/.test(sec("8.3")[3]));
A("Rule 8.2's tiebreakers and play-in are unchanged", /head-to-head record between the tied clubs; regulation wins; goal differential across all regular-season games; goals scored; and, if still tied, a one-game play-in scheduled by the league office\./.test(sec("8.2")[0]));
A("Rule S2.1 plays the playoffs in two game-weeks", sec("S2.1")[1].endsWith(T.s21));

console.log("\n# the replaced text is gone");
const whole = JSON.stringify(books.basic.chapters), wholeFull = JSON.stringify(books.full.chapters);
A("no \"three-round postseason\" anywhere in either rendered book", !/three-round postseason/.test(whole) && !/three-round postseason/.test(wholeFull));
A("no third Season 2 playoff week (February 24 to 26)", !/February 24 to 26/.test(whole) && !/February 24 to 26/.test(wholeFull));
A("the Season 2 dates no longer point at Chapter 8 for the playoffs", !/February 17 to 19 and February 24/.test(whole) && !/2027 \(Chapter 8\)\./.test(sec("S2.1").join(" ")));
const refs = (whole.match(/Rule S2\.9/g) || []).length;
A("every Rule S2.9 reference has its section (0.8, 8.1, 8.3 and S2.1)", refs === 4 && !!bound("basic", "S2.9").id, refs);

console.log("\n# the house register in the new text");
const NEW = Object.values(T).join(" ");
A("no em or en dashes and no spaced hyphens", !/[–—]/.test(NEW) && !/ - /.test(NEW));
A("no second person and no gendered pronouns", !/\b(you|your)\b/i.test(NEW) && !/\b(he|him|his|she|her|hers)\b/i.test(NEW));
A("numbers in the house form", /four \(4\)/.test(T.s29b) && /two \(2\) rounds in two \(2\) game-weeks/.test(T.s29b) && /eight \(8\) clubs/.test(T.s29a)  /* v5.21: eight clubs */ && !/\b(top 4|1 v 4|2 v 3)\b/.test(NEW));
A("American spelling",!/\b(colour|centre|defence|cancelled)\b/i.test(NEW));

console.log("\n# the Season 2 site shows the same book");
A("src/s2/js/rulebook.js carries S2.9 and the Season 2 sentences", [T.s29a, T.s29b, T.p08, T.p81, T.p83, T.s21, T.p01].every((t) => s2book.includes(JSON.stringify(t).slice(1, -1))));
A("...and none of the replaced phrases", !/three-round postseason/.test(s2book) && !/February 24 to 26/.test(s2book));

console.log("\n# the changelog entry (the main session writes it; found by version)");
const e = rb.changelog.find((c) => c.version === "5.11");
A("5.11 has its entry, dated 2026-12-05, in the house register", !!e && e.dateIso === "2026-12-05" && !/[–—]/.test(JSON.stringify(e)) && /Season 2/.test(JSON.stringify(e)), e && e.summary);

console.log(fail ? "\n" + fail + " of " + n + " FAILED" : "\nall " + n + " passed");
process.exit(fail ? 1 : 0);
