/* v6.17 (the full audit, 2026-12-22): the two rule sentences left over from the check of the ten.
   Both were found while the ten held sentences of v6.16 were being proved against the site, and neither had been read
   by the commissioner, so they waited. He was asked "Ship the two leftover rule sentences (Rule 5.3 Game Center, Rule
   5.1 changelog)?" and answered: "Ship both".
   - Rule 5.3 paragraph 3 gains one sentence: from a game's own lock until the game is final or voided, that game's
     Game Center shows the lineup each club has filed. The page draws the sheets in every state but final and voided
     (src/s2/js/pages/today.js), and the read policy opens a sheet to every reader at the lock.
   - Rule 5.1 paragraph 4: the commissioner's minimum for an unusual week is announced "in the changelog". The book said
     "with the week's schedule", and the weekly schedule post has no line for a note (the same promise left Rule 4.5 in
     v6.16). No part of the site knows a weekly minimum: it is a hand ruling, so the sentence only names where it is said.
   One reader proved each sentence against the site and the SQL records and a second tried to prove it wrong.
   The Rulebook page now names its list of releases "changelog", the word Rules 4.5 and 5.1 send a member to. */
const fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let fails = 0, n = 0;
function A(name, cond, extra) { n++; if (cond) console.log("ok   " + name); else { fails++; console.log("FAIL " + name + (extra ? "  (" + JSON.stringify(extra).slice(0, 300) + ")" : "")); } }
const count = (hay, needle) => hay.split(needle).length - 1;

const src = R("src/live/part3_content.js");
const C = JSON.parse(src.slice("CG.CONTENT = ".length, src.lastIndexOf(";")));
const SEC = {};
(function walk(o) { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { if (Array.isArray(o.paragraphs) && (o.num != null || o.id != null)) SEC[String(o.num != null ? o.num : o.id)] = o; Object.keys(o).forEach((k) => { if (k !== "changelog") walk(o[k]); }); } })(C.rulebook);
const s2 = R("src/s2/js/rulebook.js");
const inS2 = (t) => count(s2, JSON.stringify(t).slice(1, -1)) + (JSON.stringify(t).slice(1, -1) === t ? 0 : count(s2, t));

const VER = "6.17";
const GC = "From a game's own lock until the game is final or voided, that game's Game Center shows the lineup each club has filed.";
const SEES = "Every rostered player can also see, on their own page on the league's website, whether they are dressed for each of their club's upcoming games in the current game-week.";
const STAFF = "League staff may view every lineup each club has filed for the week, read-only, on the Staff Desk";
const MIN = "For an unusual week, the commissioner may set a minimum number of games for which each player must mark themselves available, by announcing that minimum in the changelog.";

console.log("## Rule 5.3: the Game Center sentence");
const p53 = SEC["5.3"].paragraphs;
A("Rule 5.3 paragraph 3 carries the sentence once", count(p53[2], GC) === 1 && count(p53.join("\n"), GC) === 1);
A("it sits between what a rostered player sees and what league staff see", p53[2].indexOf(SEES + " " + GC + " " + STAFF) >= 0, p53[2].slice(0, 200));
A("paragraph 1 still says the lock publishes the sheet to the opposing club", /The lock publishes the sheet: from that moment the opposing club can see it\./.test(p53[0]));
A("the held words about pool requests are not borrowed", !/public from then/.test(p53.join("\n")));
A("the Season 2 site's copy carries it once", inS2(GC) === 1, inS2(GC));

console.log("## what the Game Center draws (src/s2/js/pages/today.js) and who may read a sheet");
const td = R("src/s2/js/pages/today.js");
A("a final game draws the box score and no lineups", /if \(v\.state === "final"\) html \+= \(boxed \? starsSection\(g\) \+ statsSection\(g\) \+ boxSection\(g\) : ""\) \+ h2hSection\(g\);/.test(td));
A("every state but final and voided draws the lineups, locked from the game's own lock", /else if \(v\.state !== "voided"\) \{\s*var lockAt = lockOf\(g\), locked = v\.state !== "upcoming" \|\| now\(\) >= Date\.parse\(lockAt\);/.test(td) && /lineupsSection\(g, lockAt, locked\)/.test(td));
const pol = R("sql/2026-09-17-audit-fixes.sql");
A("the read policy on record opens a sheet to every reader thirty minutes before puck drop", pol.includes("create policy game_lineups_read on public.game_lineups for select using (") && pol.includes("now() >= g.scheduled_at - interval '30 minutes'"));

console.log("## Rule 5.1: the unusual week's minimum is announced in the changelog");
const p51 = SEC["5.1"].paragraphs;
A("Rule 5.1 paragraph 4 carries the sentence once", count(p51[3], MIN) === 1);
A("the promise of a note with the week's schedule is gone from Rule 5.1", !/with the week.s schedule/.test(p51.join("\n")));
A("the league still sets no weekly availability quota", /The league sets no weekly availability quota:/.test(p51[3]));
A("Rule 4.5 uses the same word for the same list", /and any change is posted in the changelog\./.test(SEC["4.5"].paragraphs.join("\n")));
A("the Season 2 site's copy carries it once and the old words are gone", inS2(MIN) === 1 && !/announcing that minimum with the week/.test(s2), inS2(MIN));

console.log("## the Rulebook page names its changelog (src/s2/js/pages/league.js)");
const lg = R("src/s2/js/pages/league.js");
A("the About text says the changelog is below", lg.includes('" releases since " + esc(day(first.dateIso)) + ". The changelog below lists each one, newest first."'));
A("the list is labeled Changelog", lg.includes('<ol class="lg-rb-hist" aria-label="Changelog">') && !lg.includes('aria-label="Version history"'));
A("the page shows a release's summary, so an announcement belongs in the summary", /changelog: rb\.changelog\.map\(\(c\) => HELD\.indexOf\(c\.version\) < 0 \? \{ version: c\.version, dateIso: c\.dateIso, summary: c\.summary \}/.test(R("tools/s2-rulebook-js-build.cjs")) && lg.includes('(c.summary ? "<p>" + esc(c.summary) + "</p>" : "")'));

console.log("## the house rules for rule text");
const basic = Object.keys(SEC).map((k) => SEC[k].paragraphs.join("\n")).join("\n");
A("the book still has no second person", !/\b(you|your)\b/i.test(basic));
A("neither sentence carries a dash or a semicolon", [GC, MIN].every((t) => !/[\u2014\u2013;]| - /.test(t)));

console.log("## the changelog");
const e = (C.rulebook.changelog || []).find((x) => x.version === VER);
const eT = e ? e.summary + " " + e.items.join(" ") : "";
A("the changelog has a " + VER + " entry with no dash and no semicolon", !!e && !/[\u2014\u2013;]/.test(eT), e && e.summary);
A("the entry names Rules 5.1 and 5.3", /Rule 5\.1(?![0-9])/.test(eT) && /Rule 5\.3(?![0-9])/.test(eT), eT.slice(0, 200));
A("its summary names both rules, since the Rulebook page shows the summary only", !!e && /5\.1/.test(e.summary) && /5\.3/.test(e.summary), e && e.summary);

console.log(fails ? "\n" + fails + " of " + n + " FAILED" : "\nall " + n + " passed");
process.exit(fails ? 1 : 0);
