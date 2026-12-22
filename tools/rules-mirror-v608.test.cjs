/* v6.08 (2026-12-22, the full audit): the rulebook sentences that state what the site does.
   The commissioner asked that the functions of the website for league operations mirror the rulebook and the rulebook
   mirror them. A two-way check of every league operation against the published book found places where the book
   promised something the site no longer does, or was silent on something the site does to a member or a club. This
   release closes the ones whose fix is rule text. No rule's requirement changes: each sentence states what the live
   functions already do, or stops stating what they no longer do. Six rows that would change a stated requirement were
   held for the commissioner (HELD below) and shipped in v6.16 on his yes ("Ship the ten", 2026-12-22).
   The commissioner's standard for the text: "I want the rulebook to sound like a team of lawyers wrote it but it needs
   to be simple to read and easy to understand." And: "I dont like "-" or ";" in my sentences as it make it feel like AI."
   So every sentence added here carries no dash and no semicolon.
   This file pins, in the RENDERED book (the live renderer's basic format, and the Season 2 site's built copy S2.RB):
   1. each new sentence is in its rule exactly once, and each stale phrase is gone from that rule;
   2. the writing rules hold for every sentence added;
   3. Appendix A, the shelved full format, carries none of the added sentences. The full text is not touched, save one
      paragraph of Rule 2.6 that reads word for word the same in both formats and so takes the same new sentence, or the
      renderer would shelve the old paragraph in Appendix A as if it were a full-format rule;
   4. the staffing flip's record of the text in force (tools/s2-rulebook/rulebook-s2.json) still matches the book.
   Each row is [finding, rule, the text now in the rule, the stale text that is gone (null for an added sentence)]. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more !== undefined ? "  (" + String(more).slice(0, 500) + ")" : "")); } };
const count = (hay, needle) => hay.split(needle).length - 1;
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]| - ");

const ROWS = [
  ["mirror-critic-4", "0.1", "and the league's announcement on the day of the draft states the number of rounds and the roster size.", "and the league office announces them when they are set."],
  ["mirror-draft-v3", "0.4", "No player other than a club's Owner and General Manager (Rule S2.3) is assigned to a club before the draft, and no appearance requirement applies.", "No player is assigned to a club before the draft, and no appearance requirement applies."],
  ["mirror-draft-7", "0.5", "No one drafts on behalf of a club, except that a commissioner or the manager of Draft and Bidding may make the selection on the clock for a club (Rules 2.8 and S2.8).", "No one drafts on behalf of a club."],
  ["mirror-signup-v2", "1.4", "A reply from the club's Owner, General Manager or Assistant General Manager reopens a statistics correction in the same way. A reply reopens a decided trade request only in the season in which it was filed, and only while the player is still on the same club, has no other open trade request and holds no front-office seat.", null],
  ["mirror-trades-10", "2.3", "A club may list any of its players on the league's trade block, except a player who holds a seat in its front office (Rule 2.6).", "A club may list any of its players on the league's trade block."],
  ["mirror-trades-13", "2.4", "A commissioner may also complete a trade between two clubs after the deadline (Rule 2.6).", null],
  ["mirror-trades-12", "2.4", "and state the number of games required.", "and show the games that player still needs."],
  ["mirror-management-11a", "2.6", "The Owner may withdraw a nomination before it is decided.", null],
  ["mirror-trades-3", "2.6", "a placement by the league office, a completed trade or a reversed trade)", "a placement by the league office, each step of a trade or a trade-block flag)"],
  ["mirror-trades-11a", "2.6", "(a waiver, a trade proposed, accepted, declined or withdrawn, a trade-block listing, a lineup or line, a server pick, a draft pick or a draft-board change)", "(a waiver, a trade proposed, accepted or declined, a lineup or line, a server pick, a draft pick or a draft-board change)"],
  ["mirror-lineups-6, mirror-management-9", "2.6", "A request for a training camp pool player, the withdrawal of such a request and the withdrawal of a filed lineup cannot wait either, so none of them may be made from a seat whose access to the lineup builder is subject to the Owner's approval.", null],
  ["mirror-trades-11b", "2.6", "fails and is not applied in part. The Owner is shown the reason at once, and the manager is notified of it.", "fails and is not applied in part, and both the Owner and the manager are notified of the reason."],
  ["mirror-management-11b", "2.6", "An applicant may change a pending staff application, and the votes already cast on it stand.", null],
  ["mirror-draft-6", "2.8", "the draft does not start while one of those seats is vacant, and the refusal to start it names each club with either seat still vacant.", "the draft does not start while one of those seats is vacant, and the draft room identifies, before the draft, any club with either seat still vacant."],
  ["mirror-draft-v4", "2.8", "visible only to that club's management and the commissioners.", "visible only to that club's management and the league office."],
  ["mirror-draft-v1", "2.8", "A selection made before the league records the expiry of the clock stands.", null],
  ["mirror-gamenight-8", "3.3", "A moved game keeps its lobby code, each club's server picks and any lineup already filed for it, takes the lineup deadline of the night to which it is moved (Rule 5.3), and is announced in the league moves channel of the league Discord.", null],
  ["mirror-lineups-10", "5.1", "the league office notifies every rostered player who has answered none of the club's games that week, on the site and by Discord message", "the league office notifies every rostered player whose availability has not been submitted, on the site and by Discord message"],
  ["mirror-lineups-10", "5.1", "A player who has reached the deadline with no answer in two consecutive weeks is identified as such", "A player who has now missed two consecutive weeks is identified as such"],
  ["mirror-lineups-9", "5.3", "A player who leaves a club's roster for any reason is removed from every lineup the club has filed for a game not yet played, and the club's management and the player are notified.", null],
  ["mirror-record-11", "6.1", "Statistics from Drop-In games (Rule 4.7) are shown on a player's profile apart from league play and are not part of the official record.", null],
  ["mirror-record-v3", "6.1", "A game combined from more than one sitting credits no player with the game-winning goal, because EA's record does not show which goal decided it.", null],
  ["mirror-record-10", "6.2", "Where the same two clubs play more than once in a night, the window of each later game opens no later than the scheduled puck drop of the game before it.", null],
  ["mirror-record-v1", "6.2", "Where the same two clubs are still to play again that night, the import cannot tell a replay from the next game, so it files the sitting on neither and statistics staff or a commissioner assign it by hand.", null],
  ["mirror-record-7", "6.2", "the league office replays the archived EA match data or a commissioner re-opens the game", "the league office replays the archived EA match data or re-opens the game"],
  ["mirror-record-7", "6.2", "Re-opening a final is entered in the transaction log and clears the game's result, its box score and any forfeit or void ruling on it.", null],
  ["mirror-record-4", "6.3", "Statistics staff or a commissioner may also correct a box score line, a game's result or its overtime mark without a request, and a corrected score is announced in the games channel of the league Discord.", null],
  ["mirror-discipline-16", "7.1", "A complaint is filed under the subject it concerns, chosen on the filing form, and every member of league staff is notified the moment one is filed.", "A complaint is filed under the conduct it concerns, conduct on the ice or conduct in the Discord, and every member of league staff is notified the moment one is filed."],
  ["mirror-discipline-16", "7.1", "only the fact that a complaint was filed, and under which subject, appears there", "only the fact that a complaint was filed, and under which heading, appears there"],
  ["mirror-discipline-17", "7.2", "The member of league staff who filed a request may withdraw it while it is pending.", null],
  ["mirror-management-5, mirror-trades-9, mirror-discipline-5", "7.2", "While a suspension from playing runs, a member who holds a front-office seat may not file or withdraw a lineup or a line, waive a player, claim, pass on, bid on or request a player, or propose, accept, decline or withdraw a trade, and may neither send such a move for the Owner's approval nor approve one (Rule 2.6).", null],
  ["mirror-discipline-12", "7.2", "The league's tools record a buy-out role once for each member, and the league office records a second purchase of the same role by hand.", null],
  ["mirror-postseason-v3", "9.1", "Where a game of the week is still not final twelve (12) hours after the week's last scheduled puck drop, the choice opens without it. A game that is not final when the Players of the Week are named does not count toward that week's ranking.", null],
  ["mirror-postseason-8", "9.2", "A finalist must be on a club's roster, both when named and when voted for. A finalist for Best Goaltender must have reached the playoff eligibility floor of Rule 8.3 in games played in goal, and a finalist for Best Defenseman in games played on defense.", null],
  ["mirror-postseason-9", "9.4", "who reached the playoff eligibility floor of Rule 8.3 in that position's group (forward, defense or goaltender), with no player on both teams", "who reached the playoff eligibility floor of Rule 8.3 at that position, with no player on both teams"],
  ["mirror-draft-5", "S2.3", "is filled by a random assignment ten (10) minutes after the draft ends (Rule 2.8).", "is filled by a random assignment once the draft ends."],
  ["mirror-draft-5", "S2.3", "The assignment is made once.", "The assignment is made once, when the draft ends."],
  ["mirror-draft-5", "S2.3", "because the club's roster is full, the club cannot pay the league minimum, or no player who was not selected keeps the club able to meet the minimums, lapses", "because the club's roster is full or no player who was not selected keeps the club able to meet the minimums, lapses"],
  ["mirror-roster-9", "S2.4", "The draw does not place a player who is up for bidding (Rule S2.6) or who is not a member of the league Discord. A draw that cannot be made at once stays owed and is made as soon as it can be, and league staff and the commissioners are notified.", null],
  ["mirror-roster-10", "S2.5", "An open waiver ends at once, with no claim, when the player is banned, when the player's sign-up for the season is withdrawn or when the league office places the player on a roster, and a player who is banned or whose sign-up is withdrawn does not join the training camp pool.", null],
  ["mirror-roster-7", "S2.5", "A waiver that would take a club below the minimums of Rule S2.4 is refused, unless a commissioner makes it (Rule 2.6), in which case the club is restored by the draw of Rule S2.4.", "A waiver that would take a club below the minimums of Rule S2.4 is refused."],
  ["mirror-lineups-v2", "S2.5", "Once three (3) pool players have accepted a club's requests for the same night, the club's unanswered requests to other pool players for that night close.", null],
  ["mirror-lineups-7", "S2.5", "A club may not request a player again for a game the player has declined, and a player who withdraws an acceptance has declined that game.", null],
  ["mirror-lineups-8", "S2.5", "A request also closes when its game is moved, when the player leaves the training camp pool or when the player is suspended. An accepted request stays in force where its game is moved within the same night after that night's lineup lock.", null],
  ["mirror-roster-8", "S2.6", "The players in a bidding event are fixed when it opens, and a pool player who is not then a member of the league Discord is left out.", null],
  ["mirror-roster-8", "S2.6", "The bidding on a player ends with no sale if the player is suspended or leaves the training camp pool before the countdown ends, or if the club's roster or the salary cap can no longer take the player when it ends.", null],
  ["mirror-management-11c", "S2.8", "An applicant may withdraw a pending application and may apply again while the seat is vacant.", null],
  ["mirror-management-v2", "S2.8", "A committee manager who leaves the league staff, becomes a commissioner or is banned loses the seat,", "A committee manager who leaves the league staff, or is banned, loses the seat,"]
];

/* the book as the live site renders it (one renderer, found once), chapters in force apart from Appendix A */
const ctx = { CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const RENDER = R("src/live/part5b_public2.js").match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/g) || [];
A("the renderer is found once", RENDER.length === 1);
vm.runInContext(RENDER[0], ctx);
const book = ctx.CG.rulebookForFormat(ctx.CG.CONTENT.rulebook, "basic");
/* the Season 2 site's own copy, built by tools/s2-rulebook-js-build.cjs */
const w = {}; w.window = w; vm.createContext(w); vm.runInContext(R("src/s2/js/rulebook.js"), w);
/* v6.08: six rows are HELD for the commissioner. Each one drops or widens a condition the book states (a registration
   the league office confirms, a lineup under the cap, a narrow power to correct a position, a game the league office
   has verified, the lobby code as a condition of the import), so it changes what a rule requires on paper, and the
   audit ships those only on his yes (decision list, "Rule sentences held"). Until then the book kept the old text, and
   this file pinned it so a later release would move the rows on purpose.
   v6.16 (2026-12-22): the commissioner read the six and answered "Ship the ten" (these six and four more, decisions 24
   and 30). They are in the book now, so block 1b pins the new text once and the old text gone.
   Each row is [finding, rule, the text now in force (held until v6.16), the text it replaced]. */
const HELD = [
  ["mirror-signup-5", "1.1", "until the player has registered for the season and is on a club's roster", "until the league office has confirmed their registration and the player is on a club's roster"],
  ["mirror-roster-12", "2.5", "A club shall not complete a trade, claim a waived player or make a bid if the move would place its payroll above the cap.", "A club shall not ice a lineup, complete a trade, claim a waived player or make a bid if the move would place its payroll above the cap."],
  ["mirror-trades-5", "2.9", "A commissioner may still approve a position change after the deadline, as a commissioner may edit any player at any time (Rule 2.6).", "The commissioner retains a narrow authority to correct a position after the deadline where the error was the league office's own."],
  ["mirror-record-9", "6.1", "the official record controls once the game's result is published, subject to correction under Rule 6.3.", "the official record controls once the league office has verified the game under this chapter."],
  ["mirror-record-2", "6.2", "it must be played as a private club game between the two clubs' linked EASHL clubs", "it must be played in the correct private lobby (the game's 6-digit code) between the two clubs' linked EASHL clubs"],
  ["mirror-record-2", "6.2", "Repeated play outside the assigned lobby (Rule 4.2) is subject to discipline under Chapter 7.", "Repeated play outside the assigned lobby, which breaks the automatic import, is subject to discipline under Chapter 7."],
];

const inForce = (chapters) => { const o = {}; chapters.filter((c) => String(c.num) !== "A").forEach((c) => (c.sections || []).forEach((s) => { o[s.id] = (s.paragraphs || []).join("\n"); })); return o; };
const LIVE = inForce(book.chapters), S2 = inForce(w.S2.RB.chapters);
const APPENDIX = book.chapters.filter((c) => String(c.num) === "A").flatMap((c) => (c.sections || []).flatMap((s) => s.paragraphs || [])).join("\n");
A("both renders hold the rules in force", Object.keys(LIVE).length > 60 && Object.keys(LIVE).join() === Object.keys(S2).join());

console.log("\n1. each new sentence is in its rule once, and each stale phrase is gone");
for (const [id, rule, now, stale] of ROWS) {
  const where = "Rule " + rule + " (" + id + "): ";
  A(where + "the rendered rule states " + JSON.stringify(now.slice(0, 70)), count(LIVE[rule] || "", now) === 1, "found " + count(LIVE[rule] || "", now) + " times");
  A(where + "the Season 2 site's copy states it too", count(S2[rule] || "", now) === 1);
  if (stale) A(where + "the stale text is gone: " + JSON.stringify(stale.slice(0, 70)), count(LIVE[rule] || "", stale) === 0 && count(S2[rule] || "", stale) === 0);
}
console.log("\n1b. the six rows held at v6.08 are in the book since v6.16 (the commissioner: \"Ship the ten\")");
A("six rows were held", HELD.length === 6);
for (const [id, rule, now, old] of HELD) {
  A("Rule " + rule + " (" + id + "): states " + JSON.stringify(now.slice(0, 70)), count(LIVE[rule] || "", now) === 1 && count(S2[rule] || "", now) === 1);
  A("Rule " + rule + " (" + id + "): the text it replaced is gone", count(LIVE[rule] || "", old) === 0 && count(S2[rule] || "", old) === 0);
}
/* v6.08 review (2026-12-22): two added sentences were reworded for plain reading before the release. An added sentence
   sits beside an anchor that stays, so applying the newer rows over the first build would leave both wordings in the rule.
   The first wording must be in neither copy of the book */
for (const [rule, first] of [
  ["1.4", "only while the player is still on that club in the season it was filed"],
  ["2.8", "A selection made before the expiry is recorded stands."]]) {
  A("Rule " + rule + ": the first wording of the added sentence is not in the book: " + JSON.stringify(first.slice(0, 60)),
    count(LIVE[rule] || "", first) === 0 && count(S2[rule] || "", first) === 0);
}

console.log("\n2. the writing rules");
A("no added sentence holds a dash", ROWS.every((r) => !DASHES.test(r[2])), ROWS.filter((r) => DASHES.test(r[2])).map((r) => r[0]).join());
A("no added sentence adds a semicolon", ROWS.every((r) => count(r[2], ";") <= count(r[3] || "", ";")), ROWS.filter((r) => count(r[2], ";") > count(r[3] || "", ";")).map((r) => r[0]).join());
A("no added sentence holds a gendered pronoun or a British spelling", ROWS.every((r) => !/\b(he|his|him|she|her|hers|himself|herself|colour|centre|defence|cancelled|grey)\b/i.test(r[2])));

console.log("\n3. Appendix A is not touched");
const ADDED = ROWS.filter((r) => r[3] === null);
A("the shelved full format carries none of the added sentences", ADDED.length > 20 && ADDED.every((r) => count(APPENDIX, r[2]) === 0), ADDED.filter((r) => count(APPENDIX, r[2]) > 0).map((r) => r[0]).join());
{
  const s26 = ctx.CG.CONTENT.rulebook.chapters.flatMap((c) => c.sections || []).find((s) => s.id === "2.6");
  A("Rule 2.6's staff application paragraph still reads the same in both formats, so Appendix A shelves no copy of it",
    !!s26 && s26.full[3] === s26.paragraphs[3] && count(APPENDIX, "An applicant may withdraw a pending staff application at any time") === 0);
}

console.log("\n4. the staffing flip's record still matches the book");
{
  const { splice, SPEC } = require("./s2-rulebook-splice.cjs");
  const spec = JSON.parse(fs.readFileSync(SPEC, "utf8"));
  const e71 = spec.edits.find((e) => e.id === "7.1" && e.field === "paragraphs");
  A("its Rule 7.1 text in force opens with the sentence the book now carries",
    !!e71 && e71.now.indexOf("A complaint is filed under the subject it concerns, chosen on the filing form, and every member of league staff is notified the moment one is filed.") === 0);
  A("that text is in the rendered Rule 7.1 once", !!e71 && count(LIVE["7.1"] || "", e71.now) === 1);
  let r = null, err = "";
  try { r = splice(R("src/live/part3_content.js"), spec); } catch (x) { err = x.message; }
  A("the splice finds every edit in place and changes nothing", !!r && r.applied === 0 && r.skipped === spec.edits.length, err);
}

console.log("\n5. the site's own sentences follow the book");
{
  const draft = R("src/s2/js/pages/draft.js"), flows = R("src/s2/js/flows.js");
  A("the draft room says a missed pick is placed ten minutes after the draft (Rules 2.8 and S2.3)", draft.includes("A random player who fits is placed ten minutes after the draft at $750K"));
  A("the Draft and Bidding charter says the same", flows.includes("skipped picks, filled ten minutes after the draft by a random undrafted player"));
  A("neither says right after the draft", !/(placed|filled) right after the draft/.test(draft + flows));
}

console.log("\n" + pass + "/" + (pass + fail) + " checks passed");
if (fail) { console.log(fail + " FAILED"); process.exit(1); }
