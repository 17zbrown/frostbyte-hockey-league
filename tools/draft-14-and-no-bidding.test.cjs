/* Rulebook v2.33 — fourteen rounds, a complete front office before the draft, no rookie bidding.
   Run: node tools/draft-14-and-no-bidding.test.cjs   (build index.html first)

   NOT COVERED HERE: the database — the 140-pick board (verified linear, every round identical,
   overall 1..140), start_draft's gate via draft_management_gaps() (rehearsed: refused naming
   SJS (GM); VAN (AGM); VGK (AGM)), and the removal of place_rookie_bid / resolve_rookie_auctions /
   is_rookie_bid_eligible / the rookie_bid_board view / both tables / the settle cron (verified gone,
   with no remaining function body naming any of them). Re-run those checks if you touch the SQL. */
const fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const content = R("src/live/part3_content.js"), live = R("src/live/part_live.js");
let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };
const rb = JSON.parse(content.match(/CG\.CONTENT = (\{[\s\S]*?\});\n?$/)[1]).rulebook;
const sec = (id) => { for (const ch of rb.chapters) for (const s of ch.sections) if (s.id === id) return s.paragraphs.join(" "); throw new Error("no " + id); };
const secFull = (id) => { for (const ch of rb.chapters) for (const s of ch.sections) if (s.id === id) return (s.full || s.paragraphs).join(" "); throw new Error("no " + id); };
/* v5.77 (commissioner 2026-12-17, "Delete them"): the binding book's basic text (Chapters 0 to 10 and S2), so a deleted Season 1 sentence is checked gone everywhere */
const book = rb.chapters.map((ch) => ch.sections.map((s) => s.paragraphs.join(" ")).join(" ")).join(" ");

console.log("— round count is now a season setting (basic, v2.50)");
A("Rule 2.8 makes the round count a season setting", /The commissioner shall determine the number of rounds for each season's draft and shall publish it to the clubs/.test(sec("2.8")));
A("Chapter 0.5 defers to the number of rounds published for the season", /over the number of rounds published for the season \(Rule 2\.8\)/.test(sec("0.5")));
A("the pay table is a formula on the $750,000 minimum and $250,000 increment", /round N pays \$750,000 and round one pays \$750,000 plus \$250,000 multiplied by \(N − 1\)/.test(sec("2.8")));
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("...and ties the scale to the round count: the final round pays the minimum and each round above it adds one increment (the 'scale follows' aside is gone)", /The final round pays the league minimum salary, and each round above it adds one increment of \$250,000 \(Rule 2\.5\)\. In a draft of N rounds, round N pays \$750,000/.test(sec("2.8")) && !/so that the scale follows/.test(sec("2.8")));
A("...and the full scale is published with the round count", /The full scale for the season is published with the round count, before the draft/.test(sec("2.8")));

console.log("— fourteen rounds (full format, shelved)");
A("Rule 2.8 (full) says fourteen (14) rounds", /over fourteen \(14\) rounds/.test(secFull("2.8")));
A("...and no longer ten", !/ten \(10\) rounds/.test(secFull("2.8")));
/* v4.80 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("Chapter 0.5 (full) says fourteen", /each of the fourteen \(14\) rounds/.test(secFull("0.5")));
A("the pay table (full) is the fourteen-round one, ending at $750,000", /round fourteen \$750,000/.test(secFull("2.8")));
A("...opening at $4,000,000", /round one \$4,000,000/.test(secFull("2.8")));
A("...and prices the class at $33,250,000", /\$33,250,000/.test(secFull("2.8")));
A("...and discloses the cap consequence", /within \$750,000 of the cap/.test(secFull("2.8")));

console.log("— a complete front office before the draft");
/* v2.62: the AGM seat may be open on draft night */
A("Rule 2.8 requires Owner and GM, and lets the AGM seat stay open", /must hold an Owner and a General Manager \(Rule 2\.6\) before the draft may begin; the Assistant General Manager's seat may be open/.test(sec("2.8")));
A("...and says the draft will not start while one of those seats is empty", /the draft does not start while one of those seats is vacant/.test(sec("2.8")));
A("Rule 2.6 cross-references it", /Owner and General Manager seats before the entry draft begins/.test(sec("2.6")));
A("the draft room asks the database before confirming", /CG\.sb\.rpc\("draft_management_gaps"\)/.test(live));
A("...and names who is short", /The draft can’t start yet/.test(live) && /Still open:/.test(live));
A("...from a helper built on the loaded seats", /CG\.draftSeatGaps = function/.test(live));
A("...shown on the Build-the-board card too", /The draft cannot start yet<\/b> — every club needs an Owner and a GM/.test(live));

console.log("— rookie bidding is gone");
for (const id of ["0.6", "2.2", "2.5"]) A(`section ${id} no longer mentions rookie bidding`, !/rookie bidding/i.test(sec(id)));
A("basic Rule 2.2 says there is no free-agency period and no bidding market", /The basic format has no free-agency period: no window in the calendar during which contracts are negotiated, and no open market in which a club bids for a player who is not on a roster/.test(sec("2.2")));
/* v5.77 (commissioner 2026-12-17, "Delete them"): depth placement is deleted; the leftover and the late registrant now join the training camp pool (Rules S2.3 and S2.5), and still nobody signs them */
A("...every leftover and late registrant joins the training camp pool, not signed", /every player remaining after the draft who is not assigned to a club for a selection it never used, and every player who registers after the cutoff, joins the training camp pool \(Rules S2\.3 and S2\.5\)/.test(sec("2.2")) && /The basic format has no free agency and no signings/.test(sec("2.2")) && !/as depth/.test(sec("2.2")));
A("...and there are no rights classes in the basic format", /The basic format recognizes no classes of player rights/.test(sec("2.2")) && /no player is restricted/.test(sec("2.2")));
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("(full) Rule 2.2 says free agency is for ended contracts, not rookies", /Free agency is open to players whose contracts have ended and is not open to rookies: an undrafted first-year player is placed on a club by the league office/.test(secFull("2.2")));
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("...and states the exclusive re-signing window as a tampering rule with a start AND an end", /may negotiate only with the club that holds it, at any point in that season, from the day that season's free agency opens until the free-agency period that follows the contract's final season opens\. Either party may initiate negotiations\./.test(secFull("2.2")) && /Approaching, or being approached by, any other club in that window is tampering under this rule\./.test(secFull("2.2")));
A("...says the club's right survives the rollover", /survives the contract's expiry at the season rollover/.test(secFull("2.2")));
A("...and is honest that the Season 2 draft-or-free-agency path is still to be published", /published before that season's registration opens/.test(secFull("2.2")));
A("...leaving the restricted-free-agent rights sentences in place (v2.35: the match mechanism is the office's to publish)", /RESTRICTED free agent until they have accrued four \(4\) off-seasons/.test(secFull("2.2")) && /exercises those rights when another club makes the player an offer is set by the league office/.test(secFull("2.2")));
A("the free-agent page has no bidding board", !/Rookie bidding board|data-rookie-bid|rbAmt|rbGo/.test(live));
A("...and never calls the removed RPC or table", !/place_rookie_bid|rookie_auctions|_rookieAuctions/.test(live));
A("...and keeps one pool built from faFree, narrowed to genuine free agents (v2.35)", /var pool=\(lg\._registrationsRaw\|\|\[\]\)\.filter\(function\(r\)\{\n\s*if \(!faFree\(r\)\) return false;/.test(live) && /return ps==="free_agent" \|\| ps==="rfa";/.test(live));
A("no surviving copy still routes undrafted players to bidding", !/go to free agency and rookie bidding|first-year → rookie bidding/.test(live));
A("the Draft Room channel topic no longer promises a bidding board", !/bidding board/.test(R("shared/roles.mjs")));

console.log("— post-draft placement (v2.33)");
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
/* v5.77 (commissioner 2026-12-17, "Delete them"): the second pass (every unplaced player seated as depth) is deleted; ten minutes after the draft the league office places players once, for the selections never used, and everyone else joins the pool */
A("Rule 2.8 P8: ten minutes after the draft the league office places players once, for the selections never used; everyone else joins the training camp pool", /a ten \(10\) minute period, after which the league office places players, once, for the selections the clubs never used\./.test(sec("2.8")) && /Every registered player who is neither selected nor placed for a selection a club never used joins the training camp pool \(Rule S2\.5\)\./.test(sec("2.8")) && !/places players in two passes/.test(sec("2.8")) && !/Then the league office places every registered player still without a club/.test(sec("2.8")));
/* v5.77 (commissioner 2026-12-17, "Delete them"): "in random order" and "No club selects" went with the second pass; the player for a selection never used is "chosen at random", so still no club chooses */
A("...chosen at random, no club choosing", /receives one registered player for each such selection, chosen at random from the players not selected who keep the club able to meet the minimums of Rule S2\.4/.test(sec("2.8")) && !/in random order/.test(sec("2.8")) && !/No club selects/.test(sec("2.8")));
/* v5.77 (commissioner 2026-12-17, "Delete them"): "on a contract for the season (Rule 2.5)" went with the depth pass; Rule 2.5 gives the player placed for a selection never used a one-season contract at the league minimum */
A("...as a one-season contract", /a term of one \(1\) season: the season in which it is signed/.test(sec("2.5")) && /the contract of a player the league office places, for a selection a club never used \(Rule 2\.8\) or by a draw or a commissioner's assignment \(Rule S2\.4\), carries the league minimum salary/.test(sec("2.5")) && !/on a contract for the season \(Rule 2\.5\)/.test(sec("2.8")));
/* v5.77 (commissioner 2026-12-17, "Delete them"): "no registered player is left without a club" is deleted (the training camp pool holds the rest); a selection that cannot be filled now lapses (Rule S2.3) */
A("...and a selection that cannot be filled lapses, so no player is promised a club", /A club that cannot pay the league minimum receives no player for a selection it never used, and a selection that cannot be filled lapses \(Rule S2\.3\)\./.test(sec("2.8")) && !/no registered player is left without a club/.test(book));
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
/* v5.77 (commissioner 2026-12-17, "Delete them"): a late registrant is no longer placed as depth under paragraph 8; they do not enter the draft pool and join the training camp pool (Rule S2.5) */
A("Rule 2.8 P3 makes the sign-up cutoff an explicit test", /A player who registers after the cutoff does not enter the draft pool; that player joins the training camp pool \(Rule S2\.5\)\./.test(sec("2.8")) && !/is placed on a club as depth under paragraph 8/.test(sec("2.8")));
A("Rule 2.5 says every contract has a term of exactly one season", /a term of one \(1\) season: the season in which it is signed/.test(sec("2.5")) && /A drafted player's contract carries the salary that Rule 2\.8 fixes for the round in which the player was drafted/.test(sec("2.5")));
A("Chapter 0.6 says there is no free-agency week at all", /The basic format has no free-agency period/.test(sec("0.6")));
A("(full) ...as a one-season contract, unseatable reported not dropped", /The placement is a one-season contract/.test(secFull("2.8")) && /A player the league office cannot seat, because every club with room at that player's position is at its cap or roster limit, is reported to the commissioners\./.test(secFull("2.8")));
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("(full) Rule 2.8 P3 makes the deadline an explicit test", /a player who registers after the deadline does not enter the draft pool, however many pre-season games/.test(secFull("2.8")));
A("(full) Rule 2.5 says a first contract runs one season", /runs exactly one season at the salary Rule 2\.8 fixes/.test(secFull("2.5")));
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
A("(full) Chapter 0.6 says no rookie goes to free agency", /No club chooses the players placed with it, and no rookie enters free agency\./.test(secFull("0.6")));
A("the client eligibility mirror tests the deadline first", /Date\.parse\(_reg\.created_at\) > Date\.parse\(_dl\)\) return false;/.test(live));
A("the pool state names the transient as awaiting placement, not a free agent", /label:"Awaiting placement"/.test(live) && !/label:"Undrafted FA"/.test(live));
A("the office button places everyone unplaced", /Place everyone unplaced/.test(live) && /CG\.sb\.rpc\("distribute_unproven_rookies"/.test(live));
A("...and its confirm no longer calls itself a no-op", !/Currently a stamped no-op/.test(live));
A("the jobs board describes the real job", /name:"Post-draft placement"/.test(live) && /Reports anyone it cannot seat/.test(live));
A("a placed player's profile says how he got there", /postdraft_random" \? "Placed by the league office after the draft"/.test(R("src/live/part5a_public.js")));
A("...and so does a late sign-up's", /latecomer_random" \? "Placed by the league office as a late sign-up"/.test(R("src/live/part5a_public.js")));
A("the free-agent page explains an empty board honestly", /Free agency is for players whose contracts have ended\. Undrafted players are placed on clubs automatically/.test(live));

console.log("— the record and the briefings");
{
  const v233 = rb.changelog.find((c) => c.version === "2.33");
  A("the changelog records v2.33", !!v233 && !!v233.dateIso);
  A("...naming all three rulings", !!v233 && /fourteen \(14\) rounds/.test(v233.summary) && /full front office/.test(v233.summary) && /Rookie bidding is abolished/.test(v233.summary) && /ten minutes after the draft concludes/.test(v233.summary) && /eighteen such contracts were closed/.test(v233.summary));
  A("...and the newest entry sits first", rb.changelog[0].version >= "2.33", rb.changelog[0].version);
}
for (const f of ["CGHL-Season1-Owners-Briefing.md", "CGHL-Season1-Owners-Briefing-DISCORD.txt"]) {
  const b = R(f);
  /* v2.64: Season 1 is published at 12 rounds (three management seats + 12 picks = the 15-man roster) */
  A(`${f}: 12 rounds in a snake (v2.64)`, /the published figure is 12 rounds in a snake order/.test(b) && !/^10 rounds,/m.test(b) && !/^14 rounds,/m.test(b));
  A(`${f}: no rookie bidding, no free agency`, /There is no free agency/.test(b) && !/go to rookie bidding/.test(b) && !/rookie bidding/.test(b));
  A(`${f}: says the unplaced are placed, not signed`, /placed on one by the league office at \$750K/.test(b) && !/signs in open free agency like everyone else/.test(b));
  A(`${f}: says ten clubs, not twelve`, !/twelve clubs/.test(b));
  A(`${f}: front office must be complete`, /Your front office must be complete/.test(b));
  A(`${f}: the cap consequence is spelled out`, /\$27\.5M of the \$50M cap/.test(b));
  A(`${f}: the full-format edition is shelved beside it, not deleted`, /\$39\.25M of a \$40M cap/.test(R("docs/" + f.replace(/\.md$/, "-FULL-FORMAT.md").replace(/-DISCORD\.txt$/, "-DISCORD-FULL-FORMAT.txt"))));
}
console.log(ok ? "\nPASS" : "\nFAIL"); process.exit(ok ? 0 : 1);
