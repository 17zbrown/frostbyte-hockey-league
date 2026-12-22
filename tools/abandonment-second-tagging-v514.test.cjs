/* v5.14 (2026-12-05): the commissioner's rulings of 2026-12-05, second-tagging (Rule 1.1) and club abandonment (the new Rule
   1.5), with their sanctions (Rule 7.2 paragraphs 8 and 9) and the appeal standard (Rule 7.6). Pins the text in the RENDERED
   book, both formats, the reconciliation of Rule 1.1's departure wording, that the dormant Rule 7.8 draft never appears,
   the Action Center's complaint subjects, the Season 2 site's copy and the changelog entry, found by version.
   Run: node tools/abandonment-second-tagging-v514.test.cjs */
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
const book = (fmt) => ctx.CG.rulebookForFormat(rb, fmt).chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections);
const text = (fmt, id) => ((book(fmt).find((s) => s.id === id) || { paragraphs: [] }).paragraphs || []).join(" ");

for (const fmt of ["basic", "full"]) {
  console.log("\n" + fmt + " format");
  A(fmt + ": Rule 1.1 defines second-tagging and prohibits it, with the approved-replacement exception and the cross-reference",
    text(fmt, "1.1").includes("Second-tagging is prohibited. “Second-tagging” means creating or using a second league account in order to act in the league as two (2) different identities at the same time.")
    && text(fmt, "1.1").includes("An account that the league office approves to replace a member's account, including a replacement for an account the member no longer controls, is not a second account under this paragraph.")
    && text(fmt, "1.1").includes("Second-tagging and account misrepresentation are disciplined under paragraph 9 of Rule 7.2."));
  const r15 = book(fmt).find((s) => s.id === "1.5");
  /* v5.77 (commissioner 2026-12-17, "Delete them"): 1.5.1 runs from every way a player joins a club (assignment, claim, bid, trade, draw), in place of "a signing or a trade" */
  A(fmt + ": Rule 1.5 Club abandonment: the definition, its timing, missed games excluded, management and the Owner's agreement, the report",
    !!r15 && r15.title === "Club abandonment" && text(fmt, "1.5").includes("Club abandonment is prohibited. “Club abandonment” means that a player placed on a club quits the club")
    /* v5.15 (commissioner, 2026-12-05): a seat held before the draft counts from the appointment */
    && text(fmt, "1.5").includes("This rule applies from the player's placement on the club, by the draft, an assignment, a waiver claim, a bidding event, a trade or a draw, or from the member's appointment to the club's management, until the end of that season.")
    && !text(fmt, "1.5").includes("by the draft, a signing or a trade")
    && text(fmt, "1.5").includes("A missed game, a late arrival or a failure to submit availability is not club abandonment")
    && text(fmt, "1.5").includes("An Owner who steps away from the club with the agreement of the other members of the club's management and of the league office has not abandoned the club.")
    && text(fmt, "1.5").includes("through the Action Center on the league's website, with the evidence it holds")
    /* v6.14 (audit of 2026-12-22, rulesA-15): a club has no release (a rostered player leaves by waivers or by the league
       office's removal, Rule S2.5), so "or release" is deleted. The check held "rather than to waive or release the
       player." It now holds that "waive or release" is GONE and that the kept sentence stays. The duty to report, from
       the rulings of 2026-12-05, is unchanged. */
    && text(fmt, "1.5").includes("A club is urged to report such a player rather than to waive the player.")
    && !text(fmt, "1.5").includes("waive or release"));
  A(fmt + ": Rule 7.2 carries both sanctions, the Owner's two (2) full seasons, decided by the vote",
    /* v5.15 (commissioner, 2026-12-05): the remainder of the season counts only after that season's draft; the wording is
       tools/abandonment-before-draft-v515.test.cjs's to pin */
    text(fmt, "7.2").includes("after the draft of the season in which it occurs carries a suspension of at least the remainder of that season, including the playoffs, and the whole of the following season")
    && text(fmt, "7.2").includes("and of at least the remainder of that season and the two (2) full seasons that follow for an Owner")
    && text(fmt, "7.2").includes("The sanction applies to the member and to every account involved, and the second account is closed."));
  A(fmt + ": Rule 7.6: an appeal of either brings evidence", text(fmt, "7.6").includes("shall be supported by evidence that the member did not commit the violation."));
  A(fmt + ": Rule 1.1's departure sentences reconciled: no suspension only before placement; removal is not the abandonment ruling",
    text(fmt, "1.1").includes("Leaving the server before placement on a club carries no suspension") && !text(fmt, "1.1").includes("Leaving the server carries no suspension")
    && (fmt === "basic" ? text(fmt, "1.1").includes("A removal under this paragraph does not decide whether the player has abandoned the club; the league office decides that on review under Rule 1.5.")
         : text(fmt, "1.1").includes("Whether a player placed on a club who leaves has abandoned the club is decided by the league office on review under Rule 1.5."))
    && text(fmt, "7.2").includes("No member is suspended automatically for leaving the league Discord.") && !/No member is suspended for leaving/.test(text(fmt, "7.2")));
  A(fmt + ": the dormant Rule 7.8 draft never appears", !book(fmt).some((s) => s.id === "7.8") && !/Rule 7\.8/.test(book(fmt).map((s) => (s.paragraphs || []).join(" ")).join(" ")));
}

console.log("\nThe paragraph numbers the cross-references name");
const raw = (id) => rb.chapters.flatMap((ch) => ch.sections).find((s) => s.id === id);
A("paragraph 8 of Rule 7.2 is club abandonment and paragraph 9 second-tagging", /^Club abandonment \(Rule 1\.5\)/.test(raw("7.2").paragraphs[7]) && /^Second-tagging and account misrepresentation/.test(raw("7.2").paragraphs[8]));
A("paragraph 7 of Rule 7.2 is still the Discord departure paragraph", /^No member is suspended automatically for leaving the league Discord\./.test(raw("7.2").paragraphs[6]));
A("no dashes and no spaced hyphens in the new text", [raw("1.5").paragraphs.join(" "), raw("7.2").paragraphs.slice(6).join(" "), raw("7.6").paragraphs.join(" ")].every((t) => !DASHES.test(t) && !/ - /.test(t)));

console.log("\nThe site");
const flows = R("src/s2/js/flows.js");
A("a club seat can file the report: Complaint subjects for refusing to play or abandoning a club, and second-tagging",
  flows.includes('"Refusing to play or abandoning a club", "A second account (second-tagging)", "Something else"]') && flows.includes('["complaint", "Complaint",'));
A("the Season 2 site's copy is rebuilt", R("src/s2/js/rulebook.js").includes("“Club abandonment” means that a player placed on a club quits the club"));

console.log("\nThe changelog");
const log = rb.changelog.find((e) => e.version === "5.14");
A("v5.14 (found by version), plain words, no dashes, the rules named", log && log.dateIso === "2026-12-05" && [log.summary].concat(log.items).every((t) => !DASHES.test(t) && !/ - /.test(t))
  && log.items.some((i) => i === "Rules 1.1, 1.5 (new), 7.2 and 7.6."));

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
