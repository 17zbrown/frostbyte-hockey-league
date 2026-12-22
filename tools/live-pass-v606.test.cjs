/* v6.06 (2026-12-22): two things the full audit's look at the live pages found, both on public pages.
   - Today's quiet-day headline named the next game night by its weekday however far off it was. Over the holiday break
     it read "Week 2 starts Wednesday" on December 22 with the night on January 6. A weekday now names a night in the next
     six days only, and past that the headline says the date.
   - The league hero breaks a long word anywhere, so a 16-character console name split mid-word on a 375px phone
     ("MIKETYSONZTIGE" over "R-"). A headline holding such a word takes a smaller floor.
   No rule of the league changed.
   Run: node tools/live-pass-v606.test.cjs */
const fs = require("fs"), path = require("path");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 400))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const today = R("src/s2/js/pages/today.js"), league = R("src/s2/js/pages/league.js"), css = R("src/s2/css/league.css");

/* the headline's own rule, run here on real dates: the line is lifted from this repo's source (never from input), so the
   check follows the code */
const line = (today.match(/when = (d === 1 \? "tomorrow" : [^;]+);/) || [])[1];
A("the quiet-day headline picks its word for the night in one expression", !!line, line);
const etLong = (iso) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" }).format(new Date(iso));
const weekday = (iso) => etLong(iso).split(",")[0];
const when = (d, at) => new Function("d", "at", "M", "weekday", "return " + line)(d, at, { etLong: etLong }, weekday);
const JAN6 = "2027-01-07T01:35:00+00:00";   /* Wednesday, January 6, 8:35 PM ET */
A("tomorrow is said as tomorrow", when(1, JAN6) === "tomorrow", when(1, JAN6));
A("a night two to six days off is named by its weekday", when(2, JAN6) === "Wednesday" && when(6, JAN6) === "Wednesday", [when(2, JAN6), when(6, JAN6)]);
A("a night a week off or more is named by its date, never a bare weekday", when(7, JAN6) === "January 6" && when(15, JAN6) === "January 6", [when(7, JAN6), when(15, JAN6)]);

/* the hero's long-word class, lifted the same way */
const wordyLine = (league.match(/var wordy = (.+);\n/) || [])[1];
A("the league hero marks a headline that holds a long word", !!wordyLine && /\(wordy \? " wordy" : ""\)/.test(league), wordyLine);
const wordy = (title) => new Function("o", "return " + wordyLine)({ title: title });
A("a 16-character console name marks it", wordy("Miketysonztiger- has 26 points in 6 games") === true);
A("an ordinary headline does not", wordy("Chicago leads the league on 18 points") === false && wordy("Goaltenders and statistics") === false);
const rule = (css.match(/\.lg-h1\.wordy\s*\{([^}]*)\}/) || [])[1] || "";
const floor = parseFloat((rule.match(/clamp\(([\d.]+)rem/) || [])[1]);
/* measured on the live page: a 16-character name is about 8.3 times the font size wide, and a 375px phone leaves 343px */
A("the long-word floor fits a 16-character name on a 375px phone", floor > 0 && floor * 16 * 8.3 <= 343, floor);
A("...and is declared after the long size it overrides", css.indexOf(".lg-h1.wordy") > css.indexOf(".lg-h1.long"));

console.log(fail ? `\n${fail} of ${n} FAILED` : `\nall ${n} passed`);
process.exit(fail ? 1 : 0);
