/* v5.35 (commissioner, 2026-12-12): "Show the full list of players in the selected position category on the draft board so
   no players are hidden. In short, remove the 'Show more' buttons so the whole list is shown at once." The draft room's
   pool renders every row of the chosen group; no paging state, no Show more door. Browser check in
   tools/ui/draftroom.test.cjs ("no Show more (v5.35 ...)"). */
const fs = require("fs"), path = require("path");
const dr = fs.readFileSync(path.join(__dirname, "..", "src/s2/js/pages/draft.js"), "utf8");
let n = 0, fails = 0;
const A = (name, cond) => { n++; console.log((cond ? "  ok  " : "  FAIL ") + name); if (!cond) fails++; };
console.log("# the draft pool shows everyone");
A("the pool maps every row, never a slice", /return '<ul class="lg-dr-pool">' \+ rows\.map\(function \(p\) \{/.test(dr));
A("no Show more button or door in the room", !/data-dr="more"/.test(dr) && !/id === "more"/.test(dr) && !/Show ' \+/.test(dr));
A("no paging state left (DR.shown)", !/DR\.shown|shown: prev\.shown/.test(dr));
console.log(n + " checks, " + fails + " failed");
if (fails) process.exit(1);
