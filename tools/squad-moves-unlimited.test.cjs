/* Rulebook v2.30 (2026-09-02): a player may be moved between the active roster and training camp
   freely, all season — the three-changes-a-season cap is abolished.
   Run: node tools/squad-moves-unlimited.test.cjs
   The database half (guard_squad_move no longer refuses a 4th change; set_roster_squad /
   swap_roster_squad no longer return moves_left; the 3-player camp limit still refuses a 4th camp
   player) was verified by a rolled-back rehearsal against production on 2026-09-02. */
const fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const hub = R("src/live/part6_hub.js"), live = R("src/live/part_live.js"), content = R("src/live/part3_content.js");
let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };
const rb = JSON.parse(content.match(/CG\.CONTENT = (\{[\s\S]*?\});\n/)[1]).rulebook;
const sec = {}; rb.chapters.forEach(c => c.sections.forEach(s => { sec[s.id] = s; }));
const p21 = sec["2.1"].paragraphs.join(" "), p24 = sec["2.4"].paragraphs.join(" ");
/* v5.77: the whole binding book (Chapters 0 to 10 and S2; Appendix A is the renderer's shelf and not in rb.chapters) */
const book = rb.chapters.flatMap(c => c.sections.flatMap(s => s.paragraphs)).join(" ");

console.log("— the rulebook says it");
/* v5.77 (commissioner 2026-12-17, "Delete them"): Season 2 has no club training camps, so the unlimited roster to camp move is gone */
A("Rule 2.1 states there are no club training camps, and no roster to camp move is left", /no club training camps \(Rules S2\.4 and S2\.5\)/.test(p21) && !/move a player between the active roster and training camp without limit, in either direction/.test(book));
/* v3.40 added the ONE restriction: a weekly window, not a count. "at any time" had to go. */
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */
/* v5.77 (commissioner 2026-12-17, "Delete them"): the weekly roster freeze is deleted, so its window is pinned gone from the binding book */
A("...and no weekly roster freeze is left in the binding book",
  !/weekly roster freeze/.test(book) &&
  !/no player may be called up or sent down in that window/.test(book));
/* v3.72: trades stay open through the freeze, so the reason is the call-up/send-down stop, not a fixed roster */
/* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed): the explanatory tail ("so a club's roster may
   change during the week by those means, but never by its own call-up or send-down") was removed; the operative sentence stays */
/* v5.77 (commissioner 2026-12-17, "Delete them"): no freeze and no signings; trades stay open until the movement deadline with waivers, claims and bids (Rule 2.4) */
A("...and trades stay open until the movement deadline, with waivers, claims and bids", /All player movement \(trades, waivers, waiver claims and bidding events\) closes at midnight Eastern Time at the end of the Friday of the fourth \(4th\) game-week/.test(p24) && !/Trades and the signing of waived players stay open during the freeze/.test(book) && !/but never by its own call-up or send-down/.test(p21));
/* v5.77 (commissioner 2026-12-17, "Delete them"): the league-office door is a commissioner's assignment from the pool (Rule S2.4), after the deadline too; the freeze door is gone */
/* v5.84 (commissioner, 2026-12-17, approving the position-ruling list: "Approve all (a)", edit 4; the ruling: "even if both
   team goalies do no have availability to play, someone else on the roster can still play goalie"): the door stays, a
   commissioner's removal and assignment from the pool at any time, but the emergency goaltender rider is deleted, since
   no club is unable to ice a goaltender while any rostered player may play goal */
A("...and a league-office door for a club that cannot ice a lineup, with no emergency goaltender rider",
  /* v3.76: the freeze binds the club's management; a commissioner moves players at any time */ /except that a commissioner may remove a player from a club's roster and may assign a player from the training camp pool to a club \(Rule S2\.4\)\./.test(p24) && !/emergency goaltender|unable to ice a goaltender/.test(p24) && !/The freeze binds the club's own management only/.test(book));
A("...and no longer caps them at three", !/three \(3\) times/.test(p21) && !/swap cap/.test(p21));
/* v3.55: moves stay unlimited; the CAMP itself is capped at eight (commissioner, 2026-09-28) */
/* v5.77 (commissioner 2026-12-17, "Delete them"): no club camp, so the camp of ten (v3.58) is gone */
A("...and no camp limit is left in the binding book", !/may carry up to ten \(10\) training-camp players/.test(book) && !/carries no more than three players in camp/.test(p21));
/* v5.77 (commissioner 2026-12-17, "Delete them"): with no club camp, Rule 2.4 no longer carves roster to camp moves out of the deadline */
A("Rule 2.4 restricts trades, waivers, claims and bids, with no roster to camp carve-out", /The movement deadline restricts club-initiated trades, waivers, waiver claims and bids/.test(p24) && !/is not restricted by the deadline \(Rule 2\.1\)/.test(book) && !/Movement between a club's own active roster and its training camp/.test(book));
A("a v2.30 changelog entry exists (pinned by version, never by index)", rb.changelog.some(e => e.version === "2.30" && /unlimited/.test(e.summary)));

console.log("\n— Team HQ no longer rations moves");
A("no 'Squad locked' button", !/Squad locked/.test(hub));
A("no 'of 3 squad changes left' tooltip", !/of 3 squad changes left/.test(hub) && !/squadMovesLeft/.test(hub));
/* v3.72: still no count, but "all season" was untrue since the v3.40 weekly freeze */
A("the squad button says changes have no limit outside the weekly freeze", /No limit on squad changes outside the weekly roster freeze, Wednesday 7:30 PM to Friday midnight ET \(Rule 2\.1\)/.test(hub));
A("the Squads card copy says so too", /as often as you like, except during the weekly roster freeze from Wednesday 7:30 PM to midnight at the end of Friday ET/.test(hub));
/* v2.48: the camp cap is no longer a hardcoded 3 in the meter — it reads CG.CAMP_MAX. v2.51: basic
   camp is unlimited (CAMP_MAX 999), so the meter draws no cap at all rather than "of 999". */
A("...and the camp meter reads the format's camp cap (CG.CAMP_MAX), not a hardcoded 3 — and no cap when camp is unlimited",
  /meter\("training camp",tcSq\.length,CG\.CAMP_MAX>=999\?null:CG\.CAMP_MAX\)/.test(hub));
A("no comment still claims a 3-swaps ceiling or the pre-v2.7 2/4/6 shape", !/3-swaps-a-season|2\/4\/6|2 G \/ 4 D \/ 6 F/.test(live + hub));
/* v3.79: the tooltip now leads with why (CG.squadSwapWhy), then the freeze line */
A("the Swap tooltip does not nest parentheses", !/\('\+title\+'\)/.test(hub) && /title="'\+esc\(CG\.squadSwapWhy\(club, p\)\+' '\+title\)\+'">Swap…<\/button>/.test(hub));

console.log("\n— the swap picker and call-up toast");
A("the picker no longer filters by swaps remaining", !/\(3-\(x\.squadMoves\|\|0\)\)>0/.test(live));
A("...and never says 'swaps left'", !/swaps left/.test(live) && !/three season swaps/.test(live));
A("the call-up toast no longer reads moves_left from the RPC", !/moves_left/.test(live));
A("the picker matches the position GROUP (v2.41 shape: a wing for a center, either side of defense; goalie for goalie)", /CG\.posGroup\(x\.pos\)===CG\.posGroup\(me\.pos\)( &&|;)/.test(live) && !/x\.pos===me\.pos;/.test(live));

console.log(`\n${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);
