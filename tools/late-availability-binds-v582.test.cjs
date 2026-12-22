/* v5.82 (2026-12-17): a late Available answer binds the roster-first rule (Rule 5.1).
   Commissioner, 2026-12-17, answering whether a late Available answer binds roster-first: "Yes, late binds". The same
   day's ruling it applies: "A team MUST play a roster player over a training camp player regardless of position as long
   as they are available" (v5.80 wrote that into Rules 5.1, 5.3 and S2.5).
   Rule 5.1 paragraph 1 accepts an answer given after the availability deadline "at club management's discretion for
   lineup purposes". Read alone, that let a club set aside a rostered player's late Available answer and dress a training
   camp pool player instead. The new sentence, right after it, keeps the discretion for everything else and takes the
   precedence out of it. This file pins:
   1. Rule 5.1 in the rendered book: the sentence once, right after the late-answer sentence, with the discretion, the
      late record and the v5.80 precedence sentence all still in place; nowhere else in the book; the house rules.
   2. The Season 2 site's copy of the book (src/s2/js/rulebook.js).
   3. The deadline nudge (the site bell and Discord DM a player gets when the week's deadline passes with no answer
      from them): sql/2026-12-17-late-availability-binds-v582.sql patches its one line, rehearsed and applied.
   4. The changelog entry, found by its version. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const RQ = "’";   /* the book's apostrophe in this paragraph */

/* the sentence the ruling adds, and the one it follows (unchanged since before Season 2) */
const LATE = "Availability submitted after the deadline is accepted at club management" + RQ + "s discretion for lineup purposes but is recorded as late by the league office.";
const BINDS = "That discretion does not extend to the training camp rules (Rule S2.5), under which an answer of Available counts whether or not it is late.";
/* v5.80's precedence sentence in paragraph 3, which the new one mirrors so the two read as one rule */
/* v6.14 (audit of 2026-12-22, rulesB-19): wording only, "nonetheless takes precedence" now reads "still takes
   precedence". Every other word of the ruling's sentence is unchanged. */
const R51_2 = "An eligible rostered player who has said they are available for a game still takes precedence in that game over any training camp pool player, whatever the positions of either (Rule S2.5).";
/* v6.14 (audit of 2026-12-22, rulesB-9): the paragraph's last sentence now says what the record keeps (the first answer
   and the last change, one late mark for the week), where it read "marks a post-deadline answer late, and the record
   cannot be back-dated." The paragraph must still end on the late mark and the no back-dating clause. */
const R51_END = "The system marks the week" + RQ + "s availability late once an answer is given or changed after the deadline, and the record cannot be back-dated.";

console.log("1. Rule 5.1 in the rendered book");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const book = ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections);
const secOf = (sid) => book.find((x) => x.id === sid) || { paragraphs: [] };
const p51 = secOf("5.1").paragraphs, all = book.map((x) => (x.paragraphs || []).join(" ")).join(" ");
A("5.1 paragraph 1: a late Available answer still puts the rostered player ahead of any camp player, right after the late-answer sentence",
  count(p51[0] || "", BINDS) === 1 && (p51[0] || "").indexOf(LATE + " " + BINDS) >= 0, p51[0]);
A("...the discretion stays for everything else, and a late answer is still recorded late and cannot be back-dated",
  count(p51[0] || "", LATE) === 1 && (p51[0] || "").endsWith(R51_END), p51[0]);
A("...and paragraph 3 keeps v5.80's precedence sentence, so the two read as one rule", count(p51[2] || "", R51_2) === 1, p51[2]);
A("the sentence appears once in the whole book (paragraphs of every chapter in force)", count(all, BINDS) === 1);
A("Rule 5.1 has no full-format text, so Appendix A is untouched", (() => { let s = null; rb.chapters.forEach((c) => (c.sections || []).forEach((x) => { if (x.id === "5.1") s = x; })); return !!s && !s.full; })());
A("Rule 5.1 keeps the house rules: no dashes, neutral pronouns, American spelling",
  !DASHES.test(p51.join(" ")) && !/ - /.test(p51.join(" ")) && !/\b(he|his|him|she|her|hers)\b/i.test(p51.join(" ")) && !/defence|centre|cancelled|colour|honour/i.test(p51.join(" ")));

console.log("\n2. The Season 2 site's copy of the book");
const s2rb = R("src/s2/js/rulebook.js");
A("src/s2/js/rulebook.js carries the sentence once, right after the late-answer sentence", count(s2rb, BINDS) === 1 && s2rb.indexOf(LATE + " " + BINDS) >= 0);

console.log("\n3. The deadline nudge (sql/2026-12-17-late-availability-binds-v582.sql)");
const sql = R("sql/2026-12-17-late-availability-binds-v582.sql");
const OLD_LINE = "            || 'Your club sets its lineups without knowing whether you can play. Submit it now on the site (You, Your week): it is recorded as late, and your club''s management decides whether to use it. '";
const NEW_LINE = "            || 'Your club sets its lineups without knowing whether you can play. Submit it now on the site (You, Your week): it is recorded as late but still counts, and no training camp player may play in a game you are available for while you sit out. '";
A("the record quotes the ruling and the rule it adds", sql.includes('"Yes, late binds"') && sql.includes("That discretion does not extend to the training camp rules (Rule S2.5), under which an") && sql.includes("A team MUST play a roster player over a training camp player regardless of position as long"));
A("...guards on the definition v5.52 left (md5) and patches the one line by its full exact text, found exactly once",
  sql.includes("if v_md5 <> '2530eac7d48cda31da08f0e9bd1a87e5' then") && count(sql, "a text := $a$" + OLD_LINE + "$a$;") === 1 && count(sql, "b text := $b$" + NEW_LINE + "$b$;") === 1
  && sql.includes("if n <> 1 then raise exception 'v5.82: availability_nudge_tick anchor found % times', n; end if;") && sql.includes("execute replace(v_def, a, b);"));
A("...checks the old wording is gone, the rest of the message and the link kept, and the grants and SECURITY DEFINER kept",
  sql.includes("if position('decides whether to use it' in v_def) > 0 then") && sql.includes("https://chelgamingleague.com/#/hub/availability") && sql.includes("has_function_privilege('authenticated', v_p.oid, 'execute')") && sql.includes("not v_p.prosecdef"));
A("...and records the rolled-back rehearsal, the migration and a clean grant audit",
  sql.includes("Result: REHEARSAL OK: T1 new line once, old line gone; T3 room line kept; T2 undo restores md5") && sql.includes("Applied as migration v582_late_availability_binds; tools/sql/grant-audit.sql returned zero rows.") && sql.includes("md5 e374f605458f5390b578e2e12e484793"));
A("the new line keeps the house rules: no dashes, no spaced hyphens", !DASHES.test(NEW_LINE) && !/ - /.test(NEW_LINE) && /recorded as late but still counts/.test(NEW_LINE) && /training camp player/.test(NEW_LINE));

console.log("\n4. The changelog");
const log = (rb.changelog || []).find((x) => x.version === "5.82"), logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
A("the changelog has a 5.82 entry dated 2026-12-17, its keys in the order the build reads", !!log && log.dateIso === "2026-12-17" && same(Object.keys(log), ["version", "dateIso", "summary", "items"]), JSON.stringify(log && Object.keys(log)));
A("...it says what changed and where: a late Available answer, the training camp player, Rule 5.1",
  /late/i.test(logT) && /Available/.test(logT) && /training camp/.test(logT) && /Rule 5\.1/.test(logT), logT);
A("...and keeps the house rules: no dashes, no spaced hyphens", !!log && !DASHES.test(logT) && !/ - /.test(logT));

console.log("\n" + pass + "/" + (pass + fail) + " checks passed" + (fail ? "\n" + fail + " FAILED" : ""));
process.exit(fail ? 1 : 0);
