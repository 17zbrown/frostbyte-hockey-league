/* v5.77 (commissioner, 2026-12-17): "The rulebook still shows a lot of conflicting rules from season 1 that we changed for
   season 2. The 6 game weekly limit still appears in the rulebook, the disconnect in the first 10 minutes rule is not a
   simple restart, the offending team still needs to serve a penalty. Please scan the whole rulebook and find any incorrect
   rules, list them, and send me either the edits for those rules or if they need to be straight up deleted." Asked whether
   to delete the Season 1 rules or keep them in an appendix, the commissioner answered: "Delete them".
   So Chapters 0 to 10 now state the Season 2 rules as the standing text (they apply "for season 2 and beyond", the
   2026-11-23 ruling): no weekly game limit, no club training camps, call-ups, send-downs or weekly roster freeze, no depth
   placement or placement rotation, no free agency or signings, no divisions or byes, minimum service of one (1) game, and
   no Season 1 history (the Season 1 composition, the Season 1 deadline extension, the Season 1 floor of fourteen). A
   per-season figure keeps "For Season 2"; a standing mechanism does not. Chapter S2 keeps the detail and the calendar.
   Rule 4.3's first-ten-minutes restart keeps the recorded ruling (2026-09-28 audit Q19: "Yes keep the penalty"), now as its
   own sentence. The emergency goaltender survives as a commissioner's assignment (the database still exempts a goaltender
   seated after the deadline: _playoff_floor_exempt, v4.61). The single-game exception moved from Rule 5.2's deleted
   weekly paragraph to Rule 8.3, where Rule S2.7 now points. Appendix A, the full format held in reserve, is not touched:
   the renderer shelves there the full paragraphs the basic text no longer carries (A.2.1 jersey numbers, A.8.1 divisions).
   The v5.67 removal sentences (Rules 2.2 and 2.5, ruling A) are kept word for word. Earlier tests that pinned the deleted
   Season 1 text now pin this release's text, each with a v5.77 note. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let n = 0, fails = 0;
const A = (name, cond, info) => { n++; if (cond) console.log("  ok  " + name); else { fails++; console.log("  FAIL " + name + (info !== undefined ? " :: " + JSON.stringify(info).slice(0, 400) : "")); } };
const count = (hay, needle) => hay.split(needle).length - 1;

const ctx = { CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const RENDER = R("src/live/part5b_public2.js").match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/g) || [];
A("the renderer is found once", RENDER.length === 1);
vm.runInContext(RENDER[0], ctx);
const rb = ctx.CG.CONTENT.rulebook;
const book = ctx.CG.rulebookForFormat(rb, "basic");
const binding = book.chapters.filter((c) => String(c.num) !== "A");
const appendix = book.chapters.filter((c) => String(c.num) === "A");
const secs = {}; binding.forEach((c) => (c.sections || []).forEach((s) => { secs[s.id] = s; }));
const P = (id, i) => ((secs[id] || {}).paragraphs || [])[i - 1] || "";
const ALL = binding.flatMap((c) => (c.sections || []).flatMap((s) => s.paragraphs)).join("\n");
const CH0_10 = binding.filter((c) => String(c.num) !== "S2").flatMap((c) => (c.sections || []).flatMap((s) => s.paragraphs)).join("\n");

console.log("# the commissioner's three: no weekly limit, a restart that is not simple, the penalty served");
A("Rule 5.2 says there is no weekly limit, for rostered and pool players alike (Rule S2.7)",
  P("5.2", 2) === "There is no weekly limit on the games a player, rostered or in the training camp pool, may play (Rule S2.7).", P("5.2", 2));
A("Chapter 0 says so too, and no weekly availability quota", P("0.7", 1).includes("There is no weekly limit on the games a player may play (Rule S2.7), and there is no weekly availability quota."));
A("no six-game week anywhere in the binding book", !/six \(6\) games in a game-week|weekly limit of six|in more than six \(6\) games/.test(ALL));
A("no weekly appearance cap and no camp cap of three a week", !/weekly appearance (cap|total)|weekly cap|cap of three \(3\) games in a game-week/i.test(ALL));
const r43 = (secs["4.3"] || {}).paragraphs || [];
A("Rule 4.3 keeps its ten paragraphs, so 4.3.N citations still land", r43.length === 10, r43.length);
A("4.3.4 is still the second disconnection and 4.3.7 the third", /second disconnection/.test(P("4.3", 4)) && /third disconnection/.test(P("4.3", 7)));
A("4.3.2: a first-ten-minutes disconnection restarts the game from the first period and strikes the stopped sitting",
  P("4.3", 2).includes("Where the disconnection occurs within the first ten (10) minutes of the first period, the game is not resumed: the clubs restart it from the beginning of the first period, and the stopped sitting is struck from the record with its statistics."));
A("4.3.2: the restart does not excuse it: the penalty is taken in the restarted game and the disconnection counts",
  P("4.3", 2).includes("The restart does not excuse the disconnection: the club that lost the player still takes its one (1) penalty in the restarted game, within one (1) minute of the game-clock time at which the disconnection occurred, and the disconnection counts among the club's disconnections in that game (Rules 4.3.4 and 4.3.7)."));
A("...and the old buried clause is gone (the third-period 'owed penalty' of 4.3.3 is a different rule and stays)", !ALL.includes("the stopped sitting is struck from the record with its statistics, and the owed penalty is taken within one (1) minute of the game-clock time of the disconnection"));

console.log("\n# Season 1 mechanics are gone from the binding text (Chapters 0 to 10 and S2; Appendix A is the shelved full format)");
const STALE = [
  [/training-camp/, "the hyphenated Season 1 'training-camp' (club camps)"],
  [/\bcalled up\b|\bcall(s|ed)? (that |a |the )?(depth )?player up\b|\bsent down\b|\bsend(s)? down\b|call-ups?|send-downs?/, "call-ups and send-downs"],
  [/weekly roster freeze|the roster freezes/, "the weekly roster freeze"],
  [/\bas depth\b|depth placement|depth player|“Depth”/, "depth placement"],
  [/placement rotation|by rotation among the clubs|camp limit|ten \(10\) training-camp/, "the placement rotation and the camp limit"],
  [/automatic placement/i, "automatic placement"],
  [/\bfree agents?\b/, "free agents"],
  [/sign one free agent|may sign (a|the) waived player|signing of (a )?waived player|signing of waived players/, "signing a waived player or a replacement"],
  [/East and West divisions|division champion|first seed in each division|in each division/, "divisions"],
  [/For Season 1|Season 1 extension|for the league's inaugural season|fourteen \(14\) games/, "Season 1 history"],
  [/The figure in force under this paragraph is zero|figure in force is zero/, "minimum service of zero"],
  [/Outside Season 2/, "a Season 1 carve-out"],
  [/forfeit appeal/, "the weekly-limit forfeit appeal"],
  [/placement rule of Rule 2\.1/, "the club-camp trade placement"],
  /* the final review (2026-12-17): the deleted 2.1 camp sentence, however it is reworded ("make that move" or "the move") */
  [/special circumstances[^.]*move for a club/, "the league office moving a player within a club's camp"],
];
/* Chapters 0 to 10 only: Chapter S2 states the Season 2 detail and may say what Season 2 does not have ("there is no placement as depth") */
STALE.forEach(([re, what]) => { const m = CH0_10.match(re); A("no " + what + " in Chapters 0 to 10", !m, m && CH0_10.slice(Math.max(0, m.index - 120), m.index + 120)); });
A("no 'For Season 2' rider on the standing waiver, lineup deadline, pool code or bye sentences",
  !/For Season 2 a waived player|For Season 2, a club that has not set|For Season 2, a training camp pool player|For Season 2, no club receives a bye|For Season 2 the lineup deadline/.test(ALL));

console.log("\n# the Season 2 mechanisms read as the standing rules");
A("8.1: one table, the top four (4) qualify, 1 v 4 and 2 v 3, the winners meet in the final",
  P("8.1", 1).startsWith("The clubs are ranked in a single table.") && P("8.1", 1).includes("the top four (4) clubs in the table qualify") && P("8.1", 1).includes("the first seed meets the fourth and the second seed meets the third"));
A("8.1 no longer has its Season 1 division paragraphs", !/(paragraphs 1 and 4 of this rule)/.test(ALL) && !(secs["8.1"].paragraphs || []).some((p) => /divisions/.test(p) && !/no divisions/.test(p)));
A("0.8: the top four (4), no divisions or conferences, no bye, two rounds", P("0.8", 1).includes("The top four (4) clubs in points qualify; there are no divisions or conferences.") && P("0.8", 1).includes("No club receives a bye") && P("0.8", 1).includes("two (2) rounds in two (2) game-weeks"));
A("0.8: both series limits are named", P("0.8", 2).includes("No player may play in more than two (2) of the first four (4) games of a series (Rule S2.7)."));
A("2.2: no free agency and no signings, keeping the v5.67 removal clause once",
  P("2.2", 1).includes("The basic format has no free agency and no signings:") && count(ALL, "a player leaves a club's roster through waivers or the league office's removal (Rule S2.4), and players without a club form the training camp pool (Rule S2.5)") === 1);
/* v6.14 (audit of 2026-12-22, rulesA-11): the v5.67 removal sentence is a standing rule, so its words "in Season 2" are
   deleted (Rule S2.4 keeps the Season 2 detail). The check held the sentence with those words. It now holds that the
   words are GONE from the binding book and that the kept sentence stays once, in the same place. */
const REMOVED = "A player the league office removes from a club's roster joins the training camp pool without passing through waivers; the draw of Rule S2.4 may place the player on another club, but not back on the club from which the player was removed.";
A("2.5.4: the v5.67 removal sentence is kept once, without 'in Season 2', right after 'no club signs a waived player. '", count(ALL, REMOVED) === 1 && !ALL.includes("removes from a club's roster in Season 2 joins") && P("2.5", 4).includes("no club signs a waived player. " + REMOVED), P("2.5", 4));
A("2.5.4: a waived player goes on waivers in waiver order (Rule S2.5), with no Season 1 'no claim'",
  P("2.5", 4).includes("A waived player is offered to the other clubs in waiver order for up to twenty-four (24) hours of waiver clock and may be claimed as Rule S2.5 provides") && !/There is no waiver period and no claim/.test(ALL));
/* v5.84 (commissioner, 2026-12-17, approving the position-ruling list: "Approve all (a)", edit 4; the ruling: "even if both team goalies do no have availability to play, someone else on the
   roster can still play goalie"): the power stays, the emergency goaltender rider goes */
A("2.4.1: after the deadline a commissioner may still remove a player and assign one from the pool, with no emergency goaltender rider",
  P("2.4", 1).includes("except that a commissioner may remove a player from a club's roster and may assign a player from the training camp pool to a club (Rule S2.4).") && !/emergency goaltender|unable to ice a goaltender/.test(P("2.4", 1)));
A("8.3.4: a goaltender a commissioner assigns after the deadline is playoff-eligible notwithstanding the floor",
  /* v6.14 (audit of 2026-12-22, rulesB-19): wording only, the exemption is unchanged. The sentence ended
     "is playoff-eligible notwithstanding the floor and the date on which the goaltender joined." */
  P("8.3", 4).includes("A goaltender a commissioner assigns to a club after the movement deadline (Rule S2.4) is playoff-eligible even if the goaltender has not reached the floor, whatever the date on which the goaltender joined."));
const exempt = (R("sql/2026-11-24-s2-playoff-rules-v461.rehearsal.sql").match(/create or replace function public\._playoff_floor_exempt[\s\S]*?\$f\$;/) || [""])[0];
A("...which the database still grants: a goaltender spot created after the movement deadline is exempt",
  /rs\.position = 'G'/.test(exempt) && /rs\.created_at > coalesce\(public\.fa_moves_close_at\(p_season\), 'infinity'::timestamptz\)/.test(exempt));
A("2.4.3: minimum service is one (1) game for the club since joining it, still a season setting",
  P("2.4", 3).startsWith("Minimum service. A club may waive or trade a player only after the player has played one (1) regular-season game for that club since joining it (Rule S2.5). Minimum service remains a season setting"));
A("10.1: minimum service is defined as games for the club since joining it, the figure in force one (1)", P("10.1", 3).includes("it is a season setting and the figure in force is one (1).") && !/“Depth”/.test(P("10.1", 3)));
A("10.1: the training camp pool and the waiver order are defined by Rule S2.5", P("10.1", 2).includes("“Training camp pool” and “waiver order” carry the meanings given in Rule S2.5."));
A("0.3 and 2.8: a late registrant joins the training camp pool; after the deadline, the following season's draft pool",
  P("0.3", 1).includes("joins the training camp pool rather than being drafted (Rule S2.5).") && P("0.3", 2).includes("enters the following season's draft pool.") && P("2.8", 4).includes("does not enter the draft pool; that player joins the training camp pool (Rule S2.5)."));
A("2.8.8: the one assignment for unused selections, then the pool; the ten-minute window kept",
  P("2.8", 8).includes("begins a ten (10) minute period, after which the league office places players, once, for the selections the clubs never used.") && P("2.8", 8).includes("Every registered player who is neither selected nor placed for a selection a club never used joins the training camp pool (Rule S2.5)."));
A("3.2.7 and 5.3.4: the night lineup deadline forfeit is a standing rule", P("3.2", 7).startsWith("A club that has not set a full lineup of six (6) for a game by the night's lineup deadline") && P("5.3", 4).startsWith("The lineup deadline for every game of a night is the night's lineup lock"));
A("5.2.1: a lineup holds rostered players and at most three (3) accepted pool players, within the series limits in the playoffs",
  P("5.2", 1).includes("is on the club's confirmed roster or is a training camp pool player who has accepted the club's request for that game (Rule S2.5)") && P("5.2", 1).includes("is within the series limits of Rules 8.3 and S2.7 in a playoff game") && P("5.2", 1).includes("includes no more than three (3) training camp pool players"));
A("4.2.1: an accepted pool player gets the code by direct message, as a standing rule", P("4.2", 1).includes("A training camp pool player who has accepted a club's request for a game also receives that game's code, at the same moment, by direct message (Rule S2.5)."));
A("1.3.1: lobby codes are shown on the website (Rule 4.2), the game-night Discord post being off since v5.44",
  P("1.3", 1).includes("Schedule releases are delivered through Discord, lobby codes are shown on the league's website (Rule 4.2),") && /Clubs read the night \(times, servers, lobby codes\) on the site's Game nights page and the matchup page \(Rule 4\.2\)/.test(R("jobs/discord-scheduler.js")));
A("1.4: no forfeit appeal is listed, as the Season 2 site offers none", !/forfeit appeal/.test(P("1.4", 1) + P("1.4", 2)) && /it is offered only in a season\s+that has one/.test(R("src/s2/js/flows.js")));
A("1.5.1: abandonment counts from every way a player joins a club", P("1.5", 1).includes("by the draft, an assignment, a waiver claim, a bidding event, a trade or a draw,"));
A("2.6.2: a claim, a pass and a bid cannot wait for the Owner's approval", P("2.6", 2).includes("A waiver claim, a pass on a waiver and a bid cannot wait for approval (Rules S2.5 and S2.6), so none of them may be made from a seat whose access to waivers and bidding is subject to the Owner's approval."));
A("7.2.2: a suspended member with no roster spot may not be claimed or bid on (Rules S2.5 and S2.6)", P("7.2", 2).includes("A suspended member who holds no roster spot may not be claimed off waivers or bid on by a club while the suspension runs (Rules S2.5 and S2.6)."));

console.log("\n# the single-game exception moved with the weekly paragraph");
A("8.3.3 carries the league office's single-game exception, for both series limits",
  P("8.3", 3).includes("The league office may, in rare cases only, except one named player from the cap for one named game. An officiating official or a commissioner records the exception before the game, with a reason.") && P("8.3", 3).includes("A player may also play in no more than two (2) of the first four (4) games of a series, subject to the same exception (Rule S2.7)."));
A("S2.7.2 points at Rule 8.3 for it, and nothing points at Rule 5.2 for an exception", P("S2.7", 2).includes("records an exception for that player and game under Rule 8.3.") && !/exception (for that player and game )?under Rule 5\.2/.test(ALL));

console.log("\n# every citation in the binding text still lands");
const bad = [];
const cites = ALL.match(/Rules? (?:[0-9S]+\.[0-9]+(?:\.[0-9]+)?)(?:(?:, | and )(?:[0-9S]+\.[0-9]+(?:\.[0-9]+)?))*/g) || [];
cites.forEach((c) => (c.match(/[0-9S]+\.[0-9]+(?:\.[0-9]+)?/g) || []).forEach((id) => {
  const parts = id.split("."), sid = parts[0] + "." + parts[1];
  if (!secs[sid]) bad.push(id); else if (parts[2] && !secs[sid].paragraphs[Number(parts[2]) - 1]) bad.push(id);
}));
A("every Rule X.Y and Rule X.Y.Z cited in the binding text exists", !bad.length && cites.length > 300, bad.slice(0, 10));
/* v5.84 (commissioner, 2026-12-17, approving the position-ruling list: "Approve all (a)"; the ruling: "there is no position lock"): paragraph 3 no longer holds a lock, so "the next paragraph" of
   paragraph 2 now means where any player may be dressed, and "the preceding paragraph" still means the composition */
A("2.1's next and preceding paragraphs still mean where a player may be dressed and the composition", /next paragraph/.test(P("2.1", 2)) && /does not limit where the player may be dressed/.test(P("2.1", 3)) && !/position lock/.test(P("2.1", 3)) && /preceding paragraph/.test(P("2.1", 3)) && /composition/.test(P("2.1", 2)));
A("2.2 no longer sends the reader to a paragraph after next", !/paragraph after next/.test((secs["2.2"].paragraphs || []).join(" ")));
A("Rule 2.3.3 is still the reversal paragraph", /reverse it, before or after the movement deadline/.test(P("2.3", 3)));

console.log("\n# Appendix A is the full format held in reserve, not Season 1");
const AP = appendix.flatMap((c) => (c.sections || []).flatMap((s) => s.paragraphs)).join("\n");
A("the appendix is rendered and says nothing in it is in force", appendix.length === 1 && /Nothing in this appendix is in force this season/.test(JSON.stringify(appendix[0])));
A("its division paragraph is shelved there now that the basic 8.1 no longer carries it", AP.includes("The league office assigns clubs to the East and West divisions"));

console.log("\n# the Season 2 site's book says the same");
const s2 = R("src/s2/js/rulebook.js");
A("src/s2/js/rulebook.js carries the restart penalty and the no-weekly-limit sentences", s2.includes("The restart does not excuse the disconnection: the club that lost the player still takes its one (1) penalty in the restarted game") && s2.includes("There is no weekly limit on the games a player, rostered or in the training camp pool, may play (Rule S2.7)."));
A("...and none of the deleted Season 1 sentences", !s2.includes("No active-roster player, skater or goaltender, may play in more than six (6) games in a game-week") && !s2.includes("the owed penalty is taken within one (1) minute") && !s2.includes("Rule S2.9 governs their qualification and seeding in place of paragraphs 1 and 4 of this rule"));

console.log("\n# the Season 2 site cites no rule for Season 1 content, and only rules that hold what it says");
/* the final review of 2026-12-17 (findings F1, F2, F7 to F11, I, J, K, P): copy the release left citing deleted text */
const LG = R("src/s2/js/pages/league.js"), YOU = R("src/s2/js/pages/you.js"), FLOWS = R("src/s2/js/flows.js");
A("Season page: the Season 1 column cites no rule", !/free agent \(Rule 2\.2\)|"Yes \(Rule 5\.2\)"/.test(LG) && LG.includes('return "A waived player is a free agent"') && LG.includes('["Weekly game limit"].concat(pair(function () { return "Yes"; }'));
A("You page: the floor line names Season 1's limit, not Rule 5.2", YOU.includes("Season 1's weekly limit: ") && !YOU.includes('"Rule 5.2: "'));
A("You page: the floor head cites Rule 8.3 only from Season 2", YOU.includes('k: "Playoff floor" + (M.view.season >= 2 ? " · Rule 8.3" : "")') && !YOU.includes('k: "Playoff floor · Rule 8.3"'));
A("Playoffs tab: only the one-table bracket links Rule 8.1, and the divided one cites no floor rule", count(LG, 'arrow("#/rulebook?rule=8.1", "Rule 8.1")') === 1 && count(LG, 'prorated for a late arrival (Rule 8.3)') === 1 && LG.includes('fact("To be dressed", FLOOR + " regular-season games, prorated for a late arrival") + fact("Seeds"'));
A("Playoffs tab: seeds are fixed automatically, never by a certification (Rule 8.1 ¶2)", !/certif/i.test(LG) && count(LG, "when the last regular-season game is final") === 3);
A("Stats: the floor is not called 30% of the schedule, and Rule 8.3 is cited for it only from Season 2", !/30% of the 54-game schedule/.test(LG) && LG.includes('is the playoff eligibility floor, lower for a player who joined after opening night (" + rule("9.2") + (VIEW.season >= 2 ? ", with the floor from " + rule("8.3") : "")'));
A("Stats: the Waived label is not a free agent, and points at the pool (Rule S2.5)", !LG.includes("Waived for a waived free agent") && LG.includes("Waived for a player a club placed on waivers who is on no roster now") &&
  /* v6.06: the directory has the pool's own label from Season 2 on (M.signupState), so the About names it with its rule */
  LG.includes('Training camp pool for a signed-up player on no roster once the draft is complete (" + rule("S2.5") + ")'));
A("Join the staff: recusal cites Rule 7.1, which holds it", LG.includes("an official never rules on a game they play in or manage (Rule 7.1).") && !LG.includes("play in or manage (Rule 3.2)"));
A("trade reversal confirm: rejoins the roster under Rule 2.3, not the deleted 2.1 placement", FLOWS.includes("Every player returns to the club that held them and rejoins its roster (Rule 2.3)") && !FLOWS.includes("placed by the same rule (Rule 2.1)"));
A("Season 1 club pages cite the ruling that set 7/5/3, not Rule 2.1", R("src/s2/js/model.js").includes('source: "the commissioner\'s ruling of September 28, 2026"') && !R("src/s2/js/model.js").includes("Rule 2.1 (set September 28, 2026)"));
/* v6.15: the menu reads the Standings page's own views (js/core.js pageViews), and the page leaves the Division view out of a season with no divisions.
   The menu carried its own copy of that rule beside names typed a second time */
A("the League menu offers the Division view only on a season that had divisions", R("src/s2/js/core.js").includes('{ h: "Standings", links: pageViews("standings", "view") }')
  && LG.includes('function stViews() { return M.divided ? ST_VIEWS : ST_VIEWS.filter(function (x) { return x[0] !== "division"; }); }') && LG.includes("get views() { return M ? stViews() : ST_VIEWS; }"));
A("the forfeit appeal cites no deleted Rule 5.2 (Staff Desk, duplicate refusal)", !R("src/s2/js/pages/desk.js").includes("forfeit appeal (Rule 5.2)") && R("src/s2/js/pages/desk.js").includes("Only a commissioner decides a forfeit appeal.") && !R("src/s2/js/live.js").includes("(Rules 5.2 and 7.6)"));

console.log("\n# the splice fails loud when an edit marked gone still has text in the book (review F3)");
const { splice } = require("./s2-rulebook-splice.cjs");
const SPEC = JSON.parse(R("tools/s2-rulebook/rulebook-s2.json"));
const gone = SPEC.edits.find((x) => x.gone);
A("the spec documents gone beside now", SPEC._about.some((x) => /an edit may carry gone/.test(x)) && !!gone);
const p3 = R("src/live/part3_content.js");
let clean; try { clean = splice(p3, SPEC); } catch (err) { clean = { err: err.message }; }
A("the current book splices clean (every edit in place, nothing applied)", !!clean && !clean.err && clean.applied === 0, clean);
const sec = rb.chapters.flatMap((c) => c.sections || []).find((s) => s.id === gone.id);
const host = sec[gone.field][0];
const planted = p3.split(JSON.stringify(host).slice(1, -1)).join(JSON.stringify(host + " " + gone.old).slice(1, -1));
let left; try { left = splice(planted, SPEC); } catch (err) { left = { err: err.message }; }
A("a book that still holds the gone edit's old text stops the splice", planted !== p3 && !!left && /marked gone, but its text is still in the section/.test(left.err || JSON.stringify(left)), left);

console.log("\n# the changelog");
const e = rb.changelog.find((x) => x.version === "5.77");
const ej = JSON.stringify(e || {});
A("5.77 has an entry dated 2026-12-17 naming Rules 4.3, 5.2 and 8.1", !!e && e.dateIso === "2026-12-17" && /4\.3/.test(ej) && /5\.2/.test(ej) && /8\.1/.test(ej), ej.slice(0, 300));
A("...in the house register (no dashes, no gendered pronouns, no ids)", !/[—–]| - /.test(ej) && !/\b(he|him|his|she|her)\b/i.test(ej) && !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(ej) && !/\d{6,}/.test(ej));
A("...quoting none of the deleted phrases (whole-file scans read every string)", !/six \(6\) games in a game-week|weekly roster freeze|training-camp|as depth|free agents?\b|East and West|owed penalty/.test(ej));

console.log(fails ? "\n" + fails + " FAILED" : "\nall " + n + " passed");
process.exit(fails ? 1 : 0);
