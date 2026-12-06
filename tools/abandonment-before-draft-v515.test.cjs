/* v5.15 (2026-12-05): the club abandonment minimums before and after the draft (commissioner, 2026-12-05: the remainder of
   the season applies only after that season's draft; before it, one (1) full season for a player, General Manager or
   Assistant General Manager, two (2) for an Owner). Pins Rule 7.2 paragraph 8 and Rule 1.5's appointment clause in the
   RENDERED book, both formats, and the changelog entry, found by version.
   Run: node tools/abandonment-before-draft-v515.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const sec = (fmt, id) => ctx.CG.rulebookForFormat(rb, fmt).chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((s) => s.id === id) || { paragraphs: [] };
for (const fmt of ["basic", "full"]) {
  const p8 = sec(fmt, "7.2").paragraphs[7] || "";
  A(fmt + ": after the draft, the remainder of the season plus the following season, or plus two (2) full seasons for an Owner",
    p8.includes("Club abandonment (Rule 1.5) after the draft of the season in which it occurs carries a suspension of at least the remainder of that season, including the playoffs, and the whole of the following season for a player, a General Manager or an Assistant General Manager, and of at least the remainder of that season and the two (2) full seasons that follow for an Owner."), p8);
  A(fmt + ": before the draft, no remainder: one (1) full season, or two (2) for an Owner, starting with the season about to begin",
    p8.includes("Club abandonment before that draft carries a suspension of at least one (1) full season for a player, a General Manager or an Assistant General Manager, and of at least two (2) full seasons for an Owner; the season about to begin is the first of those seasons."));
  A(fmt + ": the league office's discretion stays with the Owner, and the vote decides", p8.includes("For an Owner, the league office may impose a longer suspension or expulsion") && p8.endsWith("Each such sanction is decided by the vote of this rule."));
  A(fmt + ": Rule 1.5 covers a member from their appointment to the club's management", sec(fmt, "1.5").paragraphs.join(" ").includes("or from the member's appointment to the club's management, until the end of that season."));
}
A("no dashes in the changed text", !DASHES.test(sec("basic", "7.2").paragraphs[7]) && !DASHES.test(sec("basic", "1.5").paragraphs.join(" ")));
A("the Season 2 site's copy is rebuilt", R("src/s2/js/rulebook.js").includes("Club abandonment before that draft carries a suspension of at least one (1) full season"));
const log = rb.changelog.find((e) => e.version === "5.15");
A("v5.15 (found by version), plain words, no dashes, the rules named", log && log.dateIso === "2026-12-05" && [log.summary].concat(log.items).every((t) => !DASHES.test(t) && !/ - /.test(t))
  && log.items.some((i) => i === "Rules 1.5 and 7.2."));
console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
