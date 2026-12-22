/* Rule 2.2 free agency as a negotiation, Rule 2.3 trade review, Rule 5.2 pre-season uncapping.
   Run: node tools/rule22-offers.test.cjs

   Commissioner rulings (2026-08-29): a club offers, the player accepts, and the move passes —
   the league office confirms nothing. Transactions staff may send a completed trade back if it
   is not a natural hockey deal. Pre-season appearances are uncapped.

   The DB half is pinned by rolled-back rehearsals against production, which verified:
     · offers before free agency opens are refused; an offer moves nothing until accepted;
       a stranger cannot accept another player's offer ("awaiting the player");
     · the PLAYER accepting is the whole signing — roster spot, contract, registration flipped to
       'assigned', and a transaction row, with no league-office step;
     · a second club offering an already-rostered player is refused;
     · reverse_trade: refused for a club manager ("only the transactions department"), refused for
       a too-short reason, and a clean reversal put the player back on his original club and logged
       it publicly;
     · set_game_lineup dressed the SAME skater in 5 pre-season games (the cap was 3) while the
       regular season still refuses the 4th with the Rule 5.2 message;
     · guard_registration_columns silently reverted the registration status for BOTH signing paths
       (a pre-existing bug in sign_free_agent) until they raised the trusted-writer GUC. */
const fs = require("fs"), path = require("path");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const live = R("src/live/part_live.js");
const desks = R("src/live/part9_staffdesks.js");
const content = R("src/live/part3_content.js");

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };

console.log("— the club offers, it does not sign");
{
  A("the free-agent board calls offer_free_agent", /rpc\("offer_free_agent",\{ p_registration:regId, p_salary:sal, p_years:yrs, p_note:note, p_team:faTeamId \}\)/.test(live)   /* v3.76: names the club */);
  /* v2.57: the FULL format offers and the player decides; the BASIC format has no player-side step —
     the club signs a waived player outright at the minimum (sign_free_agent) and the button says Sign */
  /* v3.46: the basic format still signs outright, but at HIS salary; p_salary is null so the
     database reads his contract rather than the client naming a figure. */
  A("the full format offers; the basic format signs outright", /rpc\("offer_free_agent"/.test(live) && /rpc\("sign_free_agent",\{ p_registration:regId, p_salary:null, p_team:faTeamId \}/.test(live));
  A("the direct signing is gated to the basic format", /if \(basicOffer\)\{[\s\S]{0,400}sign_free_agent/.test(live));
  A("the button says Offer in full and Sign in basic", /\(basicFA\?'Sign':'Offer'\)/.test(live));
  A("the modal collects salary, term and a note", /id="faSal"/.test(live) && /id="faYears"/.test(live) && /id="faNote"/.test(live));
  A("the copy says the player decides", /You offer, the player decides \(Rule 2\.2\)/.test(live));
}

console.log("\n— the player decides, from his own dashboard");
{
  A("offers load for the signed-in player", /CG\.loadMyOffers = function\(\)/.test(live));
  A("...only the live ones", /\.in\("status", \["pending","countered"\]\)/.test(live));
  A("...and are cleared on sign-out", /CG\._myOffers = null; CG\._myOffersFp = "";/.test(live));
  A("the card renders on every dashboard variant",
    (live.match(/offers \+ _hubDashboardProto\(\)/g)||[]).length === 1 &&
    (live.match(/offers \+ CG\._mgmtDashboard\(mt\)/g)||[]).length === 1 &&
    /roster spot\.<\/p><\/div>'\+offers;/.test(live));
  A("accept / counter / decline are wired", /data-offer-accept/.test(live) && /data-offer-counter/.test(live) && /data-offer-deny/.test(live));
  /* seven since v2.34: accept/deny/counter on each side, plus the player withdrawing his own ask */
  A("...through respond_offer, from both sides", (live.match(/rpc\("respond_offer"/g)||[]).length === 7);
  A("...and bound before the hub's sub-page early returns", /if \(CG\.wireOfferActions\) CG\.wireOfferActions\(\);[\s\S]{0,1100}?\n  if \(param==="messages"\)/.test(live)   /* v2.38: the approval banner's Withdraw wiring sits between; v2.49 adds the hub-rail scroll */);
  /* v2.31 moved this guard from an inline ">= 0.75" check to the shared CG.salaryProblem(), which
     enforces the league minimum AND the $250K lattice (Rule 2.5). The rule this line exists to
     pin — a counter can never go below the minimum — is unchanged; only its mechanism moved. */
  /* four since v2.34: offer, revise, counter, and the player's ask-to-re-sign — every negotiated
     figure on the site goes through the one predicate */
  A("a counter cannot go below the league minimum, or land off the $250K lattice",
    (live.match(/CG\.salaryProblem\(Math\.round\(v\*1e6\)\)/g) || []).length === 4 &&
    !/Salary must be at least/.test(live));
  A("the card says acceptance of a free-agent offer is the signing", /Accepting a free-agent offer puts you on the club\\u2019s roster immediately/.test(live));
  A("...and that an extension changes nothing this season", /Accepting an extension signs your next deal and changes nothing this season/.test(live));
}

console.log("\n— transactions staff can send a trade back");
{
  A("completed trades carry a Send back control", /t\.status==="accepted"[\s\S]{0,120}data-tx-reverse/.test(desks));
  A("...calling reverse_trade with a reason", /rpc\("reverse_trade",\{ p_trade:id, p_reason:why\.trim\(\) \}\)/.test(desks));
  A("...refusing a thin reason client-side too", /Give a reason — both clubs are told what it says/.test(desks));
  A("the desk no longer calls itself read-only", !/This desk reads\./.test(desks));
  A("...and states the league has no say up front", /The league has no say in a trade as it is made/.test(desks));
}

console.log("\n— the rulebook says what the site does (v2.28)");
{
  const rb = JSON.parse(content.match(/CG\.CONTENT = (\{[\s\S]*?\});\n/)[1]).rulebook;
  const sec = (id) => { for (const c of rb.chapters) for (const s of c.sections) if (s.id === id) return s.paragraphs.join(" "); throw new Error("no " + id); };
  const secFull = (id) => { for (const c of rb.chapters) for (const s of c.sections) if (s.id === id) return (s.full || s.paragraphs).join(" "); throw new Error("no " + id); };
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the binding book's basic text (Chapters 0 to 10 and S2), so a deleted Season 1 sentence is checked gone everywhere */
  const book = rb.chapters.map((c) => c.sections.map((s) => s.paragraphs.join(" ")).join(" ")).join(" ");
  /* FULL format: the open-market negotiation, preserved word for word in Appendix A */
  A("[full] 2.2: acceptance is the signing", /the signing takes effect the moment the player accepts/.test(secFull("2.2")));
  A("[full] 2.2: the league office confirms nothing", /The league office does not confirm or approve the signing\./.test(secFull("2.2")) /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */);
  A("[full] 2.2: the counter loop is described", /The player may accept, decline, or counter with their own figure, and the club may then accept the counter, revise again, or withdraw\./.test(secFull("2.2")) /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */);
  A("[full] 2.2: accepting one offer withdraws the rest", /accepting one offer withdraws every other offer they hold/.test(secFull("2.2")));
  A("[full] 2.2 no longer promises a league-office confirmation", !/only once the league office confirms it/.test(secFull("2.2")));
  A("[full] 2.3: league staff may send a trade back (the v5.00 swap staffing flip)", /Afterward, league staff may review any completed trade and reverse it where, in their judgment,/.test(secFull("2.3")) /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */);
  A("[full] 2.3: ...and cannot once a piece has moved on", /A trade cannot be reversed once a player or pick in it has since moved again\./.test(secFull("2.3")) /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */);
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the weekly appearance cap is deleted; Rule 5.2 says there is no weekly limit, and a playoff lineup is held to the series limits of Rules 8.3 and S2.7 */
  A("5.2: no weekly limit in any stage, and the series limits of Rules 8.3 and S2.7 govern a playoff game",
    /There is no weekly limit on the games a player, rostered or in the training camp pool, may play \(Rule S2\.7\)\./.test(sec("5.2")) && /is within the series limits of Rules 8\.3 and S2\.7 in a playoff game/.test(sec("5.2"))
    && !/weekly appearance cap/.test(sec("5.2")) && !/In the playoffs the cap of Rule 8\.3 applies in its place/.test(sec("5.2")));
  A("[full] 5.2: ...and explicitly not the pre-season", /cap does not apply in the pre-season/.test(secFull("5.2")));
  /* BASIC format is now the live standard: waived-player signing, players-only trades */
  A("[basic] 2.2: no free-agency period and no open market", /The basic format has no free-agency period: no window in the calendar during which contracts are negotiated, and no open market in which a club bids for a player who is not on a roster/.test(sec("2.2")));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): free agency is deleted; the free-agents sentence gave way to "other than the weekly bidding event (Rule S2.6)", and 2.2 says there is no free agency and no signing */
  A("[basic] 2.2: ...its one market is the weekly bidding event, and it says there is no free agency and no signing", /no open market in which a club bids for a player who is not on a roster, other than the weekly bidding event \(Rule S2\.6\)\./.test(sec("2.2")) && /The basic format has no free agency and no signings:/.test(sec("2.2")) && !/Free agents, and the manner in which a club signs one/.test(book) /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */);
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the waived-player signing is deleted; a waiver claim under Rule S2.5 "is accepted at once", with no league-office step */
  A("[basic] S2.5: the league office confirms nothing about a waiver claim either: it is accepted at once", /room to meet the minimums of Rule S2\.4, and the claim is accepted at once/.test(sec("S2.5")) && !/the league office confirms nothing and has no part in the move/.test(book));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): signing a waived player into camp is deleted; waivers open when the draft is complete, claims close at the movement deadline, and a claiming club needs an open roster spot (Rule S2.5) */
  A("[basic] S2.5: waived players are claimable from the draft's completion until the deadline, by a club with an open roster spot", /Waivers open when the draft is complete, and claims open once the assignment for skipped selections under Rule S2\.3 has been made; both close at the movement deadline \(Rule 2\.4\)\./.test(sec("S2.5")) && /During its turn a club may claim the player if it has an open roster spot/.test(sec("S2.5")) && !/any club may sign a waived player/.test(book) && !/the player joins its training camp, which must have room under Rule 2\.1/.test(book));   /* v3.55: a full active roster signs the player into camp */
  /* v3.46: the signing is at HIS salary now, not the league minimum. */
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the signing is deleted; a claimed player "carries the salary they already had" (Rule 2.5) and is offered "at the salary they carried" (Rule S2.5) */
  A("[basic] 2.5: ...at the salary the player was already earning", /A player claimed off waivers carries the salary they already had \(Rule S2\.5\)/.test(sec("2.5")) && /offered to the other clubs one at a time, in the waiver order, at the salary they carried/.test(sec("S2.5")) && !/at the salary the player was already earning/.test(book));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): "being waived does not reduce it" went with the signing; the claiming club "assumes that contract in full" (Rule S2.5) */
  A("[basic] S2.5: ...and a waiver does not reduce it: the claiming club assumes the contract in full", /and the club that claims the player assumes that contract in full\./.test(sec("S2.5")) && !/being waived does not reduce it/.test(book));
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the signing's cap sentence is deleted; Rule 2.5 bars a claim that would put a club over the cap, and Rule S2.5 asks for room under the cap for that salary */
  A("[basic] 2.5: ...with the cap consequence spelled out", /A club shall not complete a trade, claim a waived player or make a bid if the move would place its payroll above the cap\./.test(sec("2.5")) /* v6.16 (commissioner 2026-12-22, "Ship the ten"): "ice a lineup" left the list, no lineup reads the cap */ && /room under the salary cap for that salary/.test(sec("S2.5")) && !/the club that signs the player assumes the figure the former club carried/.test(book) /* v4.79 wording (commissioner, 2026-12-01: plain legal wording, no rule changed) */);
  /* v5.77 (commissioner 2026-12-17, "Delete them"): the floor served only the deleted signing (every rostered player now holds a contract, Rule 2.5), so the check is that it stays gone */
  A("[basic] 2.2: ...and the signing's league-minimum floor is gone from the binding book", !/Where a player has no salary on record for the season, the league minimum applies as a floor/.test(book));
  A("[basic] 2.3: trades are players only — no pick is a trade asset", /Draft picks are not tradeable assets in the basic format: a trade consists of players for players, and an offer that includes a draft pick is refused at the point of entry/.test(sec("2.3")));
  /* by version, not by position: pinning changelog[0] made every LATER rulebook change fail this
     unrelated test (v2.29 did exactly that) */
  A("the changelog records v2.28", rb.changelog.some((e) => e.version === "2.28" && e.dateIso === "2026-08-29"));
  A("...with dateIso throughout", rb.changelog.every((e) => !!e.dateIso));
}

console.log("\n— roadToFive's arithmetic states its dependency");
{
  A("it records that the pre-season is uncapped", /weekly appearance cap does not apply in the pre-season \(v2\.28\)/.test(live));
}

console.log("\n— the negotiation has BOTH sides (adversarial review, 2026-08-29)");
{
  A("the club's outgoing offers load too", /\.eq\("from_team_id", myTid\)/.test(live));
  A("...into their own store", /CG\._clubOffers = club;/.test(live));
  A("turn ownership comes from last_actor, not status", /CG\.offerAwaitsClub = function\(o\)\{ return \(o\.last_actor\|\|"team"\) === "player"; \}/.test(live));
  A("a countered offer reaches the club with his number", /His number — your move/.test(live));
  A("...and the club can accept his terms", /data-coffer-accept/.test(live) && /Accept his terms/.test(live));
  A("...revise", /data-coffer-counter/.test(live));
  A("...or walk away", /data-coffer-deny/.test(live));
  A("the club card is rendered on the dashboard", /CG\.offersCardHtml\(\) \+ CG\.clubOffersCardHtml\(\)/.test(live));
  A("...and its actions are wired", /CG\.wireClubOfferActions\(\);/.test(live));
  A("the player card no longer shows dead read-only rows", /var mine = false;   \/\* offers awaiting the club are filtered out above \*\//.test(live));
  A("a GM doesn't see his own offer twice", /o\.player_id !== \(CG\.auth\.user\|\|\{\}\)\.id/.test(live));
  A("offers refresh with every league reload", /CG\.loadTrades\(\), CG\.loadMyOffers\(\)/.test(live));
  A("an empty first load doesn't force a repaint", /CG\._myOffers = null; CG\._myOffersFp = "";/.test(live));
  A("the board lede describes offers, not first-come-first-served",
    !/first come, first served/.test(live) && /sends real terms the player can accept, counter, or decline/.test(live));
}

console.log("\n— the pre-season uncapping reaches the client too");
{
  const hub = R("src/live/part6_hub.js");
  A("a helper knows when only pre-season games lie ahead", /CG\.preseasonOnlyAhead = function\(club\)/.test(hub));
  /* v3.54: the Line Creator refuses no goalie line in ANY stage now (the pre-season carve-out went
     with the refusal); it outlines a player whose lines may take him past his week instead */
  A("the Line Creator stops refusing a third goalie line", !/function goalieCapped/.test(hub) && /CG\.lineCapState = function/.test(hub));
  A("...and the copy stops stating the caps flatly", /There is no weekly appearance cap in the pre-season/.test(hub));
  A("...in both places", /No weekly cap applies in the pre-season/.test(hub));
  A("the rulebook carries no literal markup", !/<b>The cap does not apply/.test(content));
}

console.log(`\n${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);
