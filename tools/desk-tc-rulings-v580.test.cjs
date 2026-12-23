/* v5.80 (2026-12-17): the commissioner's two rulings of December 17, on Team HQ and the Staff Desk.
   Commissioner, 2026-12-17: "remember, there is no position lock, so any player can play any position at the end of the
   day, so even if both team goalies do no have availability to play, someone else on the roster can still play goalie.
   The rule is only that if you do not play the game in your position group, the game will not count as a playoff
   eligibility game, however the game would still count towards your stats." And: "A team MUST play a roster player over a
   training camp player regardless of position as long as they are available."
   The Staff Desk side is driven in a real browser by tools/ui/deskavail.test.cjs (node tools/ui/run.cjs deskavail): a
   night whose goaltender is out and six skaters in ices a lineup, each request's count, the marks, the rostered player
   who said Available and was not dressed named at any position, and the head's count. This file pins what it cannot see:
   1. Team HQ's one count (canIce, which Can ice a lineup on both pages and Lineup readiness read): any six who said
      Available, run here on its own source, and its words.
   2. The Staff Desk: one list of a game's rostered players, no position group named anywhere on the page, the marks'
      words and the rule they turn on, still read-only with no new read.
   3. The style for a request row's marks.
   4. Rules S2.5 and 5.1 in the rendered book and the Season 2 site's copy, and the changelog entry, found by its version. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const flat = (s) => s.replace(/\s*\n\s*/g, " ");   /* a quote may wrap across a comment's lines */
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const Q1 = "remember, there is no position lock, so any player can play any position at the end";
const Q2 = "A team MUST play a roster player over a training camp player regardless of position as long as they are available";

const av = R("src/s2/js/pages/deskav.js"), hq = R("src/s2/js/pages/hq.js"), trade = R("src/s2/js/trade.js"), dcss = R("src/s2/css/desk.css");
const avCode = av.replace(/\/\*[\s\S]*?\*\//g, "");   /* v5.85: the page without its comments, for the checks on its reads and writes (a comment may quote a call) */
const ui = R("tools/ui/deskavail.test.cjs");

console.log("1. Team HQ counts any six who said Available");
const src = (hq.match(/\n  function canIce\(code, g, av, list\) \{[\s\S]*?\n  \}\n/) || [""])[0];
/* run the repo's own source in a sandbox, the way the other vm tests do: M, availOf and SLOTS are its only free names */
const SLOTS = ["LW", "C", "RW", "LD", "RD", "G"], box = { M: null, availOf: null, SLOTS: SLOTS };
vm.createContext(box);
let canIce = null;
try { vm.runInContext(src + "\nthis.canIce = canIce;", box); canIce = box.canIce; } catch (e) { canIce = null; }
const P = (id, unit) => ({ id: id, unit: unit });
const roster = [P("f1", "F"), P("f2", "F"), P("f3", "F"), P("f4", "F"), P("d1", "D"), P("d2", "D"), P("d3", "D"), P("g1", "G"), P("g2", "G")];
const said = (yes, no) => (p) => (yes.indexOf(p.id) >= 0 ? "yes" : no && no.indexOf(p.id) >= 0 ? "no" : null);
const run = (av, list, dflt) => { box.M = { roster: () => ({ active: roster }) }; box.availOf = dflt || (() => null); return canIce("BOS", { id: "g" }, av, list); };
A("canIce is one function, its source found once", !!src && count(hq, "function canIce(code, g, av, list) {") === 1 && typeof canIce === "function");
if (canIce) {
  const a = run(said(["f1", "f2", "f3", "f4", "d1", "d2"], ["g1", "g2"]), roster);
  A("both goaltenders out and six skaters in: the club can ice a lineup (someone else can play goalie)", a.ok === true && a.n === 6, JSON.stringify(a));
  const b = run(said(["f1", "f2", "g1", "d1", "d2"]), roster);
  A("five who said Available, at any positions: short, the one case a camp player may be requested for (Rule S2.5)", b.ok === false && b.n === 5, JSON.stringify(b));
  const c = run(said(["f1", "f2", "f3", "f4", "d1", "d2", "d3"]), roster);
  A("seven skaters and no goaltender: a lineup, counted seven", c.ok === true && c.n === 7, JSON.stringify(c));
  const d = run(said(["f1", "d1", "g1"], ["f2", "f3", "f4", "d2", "d3", "g2"]), roster);
  A("a no and no answer count for nothing", d.ok === false && d.n === 3, JSON.stringify(d));
  const e = run(undefined, undefined, said(["f1", "f2", "f3", "d1", "d2", "d3"]));
  A("with no reader or list given it counts the club's own roster through Team HQ's answers, as Team HQ's readiness calls it", e.ok === true && e.n === 6, JSON.stringify(e));
  const f = run(said(["f1", "f2", "f3", "f4", "d1", "d2"]), roster.slice(0, 5));
  A("...and with a list, only that list (the Staff Desk's players on the club at the game)", f.ok === false && f.n === 5, JSON.stringify(f));
}
A("the count reads no position: no unit, no group, the lineup's size from Team HQ's SLOTS", !/unit|GROUP|\.F >=|\.G >=/.test(src) && src.includes("return { n: n, ok: n >= SLOTS.length };"), src);
const hqf = flat(hq);
A("...and its comment quotes both rulings, after the v5.72 note it keeps", count(hqf, Q1) === 1 && count(hqf, Q2) === 1 && hqf.indexOf(Q1) > hqf.indexOf("v5.72: av and list let the Staff Desk's Availability page") && hqf.indexOf(Q2) < hqf.indexOf("function canIce(code, g, av, list) {"));
/* v5.84 (edit 17 to Rule S2.5, approved 2026-12-17: "fewer than six (6) of the club's eligible rostered players"): the
   caption counts eligible rostered players, as its count (canIce with no list) does since v5.84 (adversarial review) */
A("Lineup readiness says any six at any position, and when a camp player may be requested",
  hq.includes("p: \"From the eligible rostered players who said Available (a suspended player is not one): any six for each game, at any position, goal included (Rule 5.2). A camp player may be requested only for a game with fewer than six of them (Rule S2.5).\" })")
  && !/"[^"\n]*three forwards, two defense and a goaltender/.test(hq));
A("Team HQ's availability heading says no camp player plays while a player who said Available sits",
  hq.includes("(Rule 5.1). Availability informs the lineup, and no camp player plays while an eligible rostered player who said Available sits, whatever their position (Rule S2.5).\" });") && !hq.includes("it does not bind it"));
A("the grid's foot shows canIce's own count out of the list it counts, one definition, on both pages",
  hq.includes("var d = o.dress(g), c = canIce(code, g, av, d);") && hq.includes("<span class=\"t-foot num\">' + c.n + \" of \" + d.length") && !hq.includes("yes[i]") && !hq.includes("var yes = n.games.map(")
  && !hq.includes("o.of(g).length") && !/\bof: (on|function)/.test(hq + av));

console.log("\n2. The Staff Desk names no position group and counts the club's rostered players");
/* v5.85 (ninth review): and, for a game still to come, never a player suspended now (v5.84's p.suspended), as Team HQ counts;
   tenth review: for every game of a night with a game still to come (soonOn), the night the grid draws them apart for */
A("one list of a game's rostered players (on the club at puck drop, never a camp player, on a night with a game still to come never one suspended now), the grid's count reading it too",
  av.includes("function rosterAt(x, g) { var soon = soonOn(x, g.night); return ownOf(x.code, [g]).filter(function (p) { return tenAt(p, x.code, g.at).squad !== \"tc\" && !(soon && p.suspended); }); }")
  && av.includes("dress: function (g) { return rosterAt(x, g); } });"));
/* v5.81: the ones not on the filed six, ranked (notDressed, pinned in tools/desk-benched-v581.test.cjs), and of those the ones
   who said Available, spotOf's bench, the one list the callout draws and the head counts (review: leftOut, a second copy, is
   gone) */
A("...of them the ones not on the filed six, and of those the ones who said Available",
  av.includes("return rosterAt(x, g).filter(function (p) { return !on[p.id]; }).map(function (p, i) { return { p: p, a: av(p, g), i: i }; })")
  && av.includes("var all = notDressed(x, R, g, L), bench = all.filter(function (m) { return m.a === \"yes\"; });") && !av.includes("function availOwn(") && !av.includes("function leftOut("));
/* v5.85 (ninth review): the limit narrowed: a game still to come leaves out a player suspended now (rosterAt), so the marker
   names a game begun or played */
/* v5.85 (tenth review): the limit is a night whose games have all begun (rosterAt reads soonOn), no longer a game */
A("...with the limit it accepts marked (a suspension at a game's time is not in the read: a night whose games have all begun counts every rostered player)",
  /shortcut: a night whose games have all begun counts every rostered player, one a suspension covered then included/.test(av));
A("no position group is named anywhere on the page, and the trade layer's v5.72 export for it is gone", !/unitWord|M\.UNIT|\.unit\b|in that group|Club forwards/.test(av) && !trade.includes("S2.trade.unitWord"));
/* v5.81: the spot line says where the camp player dressed; those who said Available and were not dressed open the request in
   Team HQ's callout (benchHtml), by name and position */
/* v5.85 (tenth review): its closing sentence says eligible, as Rule S2.5 does (a player suspended now is in neither list on a
   night with a game still to come) */
A("the spot line: where the camp player dressed, and the rostered players who said Available and were not dressed, each name escaped",
  av.includes("line: \"Dressed at \" + esc(M.posName(at)) + \" on the club's filed lineup.\" + (bench.length ? \"\" : \" Every eligible rostered player who said Available is dressed.\"),")
  && av.includes("<b>Benched for <span class=\"sr\">' + esc(p.tag) + ', </span>a training camp player.</b> Said Available and not dressed: ' +") && av.includes("return esc(m.p.tag) + (n ? \" (\" + esc(n) + \")\" : \"\");"));
/* v5.85 (Rule S2.5 as approved on 2026-12-17, "Approve all (a)"): the count is the one the database took when the request was
   made (askLine, pinned with its cases in tools/desk-asked-count-v612.test.cjs), no longer canIce over the answers as they stand */
A("every request carries its game's count: the database's, taken when the request was made (v5.85)",
  av.includes("'<span class=\"sub dk-avail-n\">' + askLine(a) + \"</span>\" +") && !av.includes("ice.n + \" of the club's \"") && !av.includes("\"The league read lists none of the club's players for this game.\""));
/* v5.81: the second mark, Available rostered player not dressed, became the callout a request opens with */
A("the marks: the club could ice a lineup when the request was made (v5.85: the database's count); a camp player dressed ahead of one of them opens the request instead (v5.81)",
  av.includes("var a = R.ask[q.id], flags = [], sp = q.status === \"accepted\" ? spotOf(x, R, g, q) : null;")   /* v5.85 (ninth review): the mark is askMark */
  && av.includes("if (askMark(a)) flags.push([\"warn\", \"Roster could ice a lineup when asked\"]);")
  && av.includes("function askMark(a) { return askCount(a) && a.asked_available >= HQ.SLOTS.length; }")   /* v5.85 (tenth review): one test of a count, askCount */
  && !/yes >= HQ\.SLOTS\.length/.test(av) && !av.includes("\"Available rostered player not dressed\"")
  && av.includes("function overRoster(x, R, g, q) { return q.status === \"accepted\" && spotOf(x, R, g, q).bench.length > 0; }"));   /* v5.81 (review): the callout's own bench */
/* v5.85: no request is judged by answers given after it was made, so the v5.80 review's inPlay, which kept the mark to a request
   still in play or played, and its shortcut (an ended request asked with six available went unmarked) are gone */
A("...the mark judges every request by the answers as they stood when it was made, whatever became of it: no inPlay, no canIce here (v5.85)",
  !av.includes("function inPlay(") && !av.includes("inPlay(R, g, q)") && !av.includes("HQ.canIce("));
A("the section's head counts camp players, not requests: those used and those dressed ahead of an available rostered player (review)",
  av.includes("var who = function (l) { var o = {}; l.forEach(function (q) { o[q.profile_id] = 1; }); return Object.keys(o).length; };")
  && av.includes("var used = who(rq.filter(function (q) { return q.status === \"accepted\"; })),") && av.includes("var over = who(rq.filter(function (q) { return overRoster(x, R, gs[q.game_id], q); }));")
  && av.includes("\" ahead of an available rostered player\""));
A("the section and the page's head state the rule (Rule S2.5)",
  /* v5.85 (tenth review): an eligible rostered player, the rule's own word */
  av.includes("A club may ask for a camp player only for a game in which fewer than six had, so a request made with six or more is marked, and no camp player may play while an eligible rostered player who said Available sits, whatever their position (Rule S2.5).")
  && av.includes("No camp player may play while one of the club's eligible rostered players who said Available sits, whatever their position (Rule S2.5).") && !av.includes("it does not bind it"));
A("the header quotes both rulings once, the spot line's comment the first again", count(flat(av), Q2) === 1 && count(flat(av), "there is no position lock, so any player can play any position") === 2);
/* v5.85: one more read, the counts the database took at each request, through its staff door (a STABLE function gated on league
   staff, sql/2026-12-17-tc-request-asked-count-v585.sql): the one RPC the page calls, so it still writes nothing */
A("still read-only, its one new read the counts taken at the requests (v5.85)", count(avCode, "rd(function (c) {") === 4 && count(avCode, ".rpc(") === 1
  && avCode.includes("rd(function (c) { return c.rpc(\"market_pool_request_counts\", { p_requests: qids }); })") && !/S2\.write\(|\.insert\(|\.update\(|\.upsert\(|\.delete\(/.test(avCode));
A("the browser suite drives it (its v5.80 checks are there, the goaltender out on night three), and its header says so",
  count(ui, "v5.80") >= 7 && /v5\.80 \(commissioner, 2026-12-17: "remember, there is no position lock/.test(ui) && ui.includes("n3[g.E.id] = i === 5 ? \"no\" : \"yes\";") && ui.includes("W.av.push(av(W.join, \"w2\", { n3: { st: \"yes\", games: { [g.E.id]: \"yes\" } } }));"));
A("the changed code keeps the house rules: no dashes", !DASHES.test(av) && !DASHES.test(src));

console.log("\n2b. The Training camp page, where a club asks, says when it may (Rule S2.5)");
const camp = R("src/s2/js/pages/camp.js");
/* v5.84 (edit 17 to Rule S2.5, approved by the commissioner 2026-12-17: "Approve all (a)"): the copy counts the club's
   ELIGIBLE rostered players, as the rule does (a suspended player is not one), so the pins say "eligible" */
A("the request sheet: only for a game with fewer than six of the club's rostered players available, who all play first",
  camp.includes("and they play for one club a night. Ask only for a game in which fewer than six of \" + esc(city(c)) + \"'s eligible rostered players said Available: each of them who did plays before any camp player, whatever their positions (\" + rule(\"S2.5\") + \").</p>\" +"));
A("How the pool works, Game nights: the same rule, in the pool's own words", count(camp, "A club may ask only for a game in which fewer than six of its eligible rostered players said Available, and each of them who did plays before any camp player, whatever their positions.") === 1);
A("...both quote the ruling once, by version (the pinned words above carry no dash; the page's own en dash marks an empty cell)",
  count(flat(camp), Q2) === 1 && /v5\.80: Game nights says the commissioner's ruling of 2026-12-17/.test(camp));
A("the camp suite drives both (its v5.80 checks are there)", count(R("tools/ui/camp.test.cjs"), "(v5.80") >= 2);
A("tonight's line on the same page says a club requests a camp player only below six", camp.includes("'. A club requests a camp player only for a game in which fewer than six of its eligible rostered players said Available, and the player accepts or declines that game on the site.")
  && /v5\.80: tonight's line says when a club may request \(Rule S2\.5; the ruling is quoted at gamesBody\)/.test(camp));
const league = R("src/s2/js/pages/league.js");
A("the league page's bidding sheet says it too, who plays first included, with the ruling quoted",
  league.includes("at least half of every lineup comes from the club's own roster. A club may ask only for a game in which fewer than six of its eligible rostered players said Available, and each of them who did plays before any pool player, whatever their positions (Rule S2.5).")
  && !league.includes("which it may do only when fewer than six") && count(flat(league), Q2) === 1);

console.log("\n3. The style");
A("a request row's marks sit from its start, under its lines", dcss.includes(".dk-avail-flags { justify-content: flex-start; margin-top: 6px; }"));

console.log("\n4. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const secOf = (sid) => ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((x) => x.id === sid) || { paragraphs: [] };
/* v5.84 (commissioner, 2026-12-17, approving the position-ruling list: "Approve all (a)"): Q3 (a) counts the answers given when the request is made, so the request limit no longer follows
   "therefore" from the dressing condition (which counts the answers standing at game time), and Q2 (a) adds that a breach
   of either is the league office's under Chapter 7, not an ineligible lineup (edits 17 and 18) */
const S25_0 = "A club may dress a pool player in a game only when every one of its eligible rostered players who has said they are available for that game (Rule 5.1) is dressed in it, whatever their positions, because any player may be dressed at any position (Rule 5.2); a pool player may be requested only for a game in which, when the request is made, fewer than six (6) of the club's eligible rostered players have said they are available.";
const S25_0b = "A club that breaks either condition, whether before or after the lineup locks (Rule 5.3), is dealt with by the league office under Chapter 7, and its lineup is not for that reason ineligible under Rule 5.2.";
/* v5.85 (the rulebook session's OK, 2026-12-17, following the approved Q3 (a)): the Staff Desk sentence says the count is the one
   taken when the request was made, and names every eligible rostered player who said Available and is not on the filed lineup */
const S25_2 = "On the Staff Desk, each request also shows how many of the club's eligible rostered players had said they were available for that game when the request was made and, where the pool player is on the club's filed lineup for that game, every eligible rostered player who has said they are available for it and is not on that lineup.";
/* v6.14 (audit of 2026-12-22, rulesB-19): wording only, "nonetheless takes precedence" now reads "still takes
   precedence". Every other word of the ruling's sentence is unchanged. */
const R51_2 = "An eligible rostered player who has said they are available for a game still takes precedence in that game over any training camp pool player, whatever the positions of either (Rule S2.5).";
const R53_3 = "The pool player may be dressed only when every one of the club's eligible rostered players who has said they are available for that game is dressed in it, whatever their positions (Rule S2.5).";
const p53 = secOf("5.3").paragraphs;
const s25 = secOf("S2.5").paragraphs, p51 = secOf("5.1").paragraphs;
A("Rule S2.5 (rendered): a pool player only when every eligible rostered player who said Available is dressed, so a request only below six, right after how a request is made",
  count(s25[0] || "", S25_0) === 1 && (s25[0] || "").indexOf("The request is made on the site, for that one game, and the player accepts or declines it on the site. " + S25_0 + " " + S25_0b) >= 0
  && (s25[0] || "").indexOf("A club's management may request a pool player to play one specific game for the club. The request is made on the site,") >= 0, s25[0]);
A("...and league staff see the count and any rostered player left out on the Staff Desk, right after the v5.72 sentence it keeps",
  count(s25[2] || "", S25_2) === 1 && (s25[2] || "").indexOf("together with the club's availability (Rule 5.1). " + S25_2) >= 0, s25[2]);
A("Rule 5.1 (rendered): availability does not bind the lineup, but an available rostered player takes precedence over any pool player",
  count(p51[2] || "", R51_2) === 1 && (p51[2] || "").indexOf("regardless of the availability the player stated. " + R51_2) >= 0 && /does not bind the lineup/.test(p51[2] || ""), p51[2]);
A("Rule 5.3 (rendered): where it says when an accepted pool player may be dressed, the same precedence, right after the three-player limit",
  p53.join(" ").indexOf("provided no more than three (3) pool players are in the lineup (Rule S2.5). " + R53_3) >= 0 && count(p53.join(" "), R53_3) === 1, p53.join(" | "));
A("the changed sections keep the house rules: no dashes, neutral pronouns", !DASHES.test(s25.concat(p51, p53).join(" ")) && !/\b(he|his|him|she|her)\b/.test(s25.concat(p51, p53).join(" ")));
const s2rb = R("src/s2/js/rulebook.js");
A("the Season 2 site's copy of the book carries all four (src/s2/js/rulebook.js)", count(s2rb, S25_0) === 1 && count(s2rb, S25_0b) === 1 && count(s2rb, S25_2) === 1 && count(s2rb, R51_2) === 1 && count(s2rb, R53_3) === 1);
const log = (rb.changelog || []).find((x) => x.version === "5.80"), logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
A("the changelog has a 5.80 entry dated 2026-12-17, its keys in the order the build reads", !!log && log.dateIso === "2026-12-17" && same(Object.keys(log), ["version", "dateIso", "summary", "items"]), JSON.stringify(log && Object.keys(log)));
A("...it says what changed: Team HQ's count, the Staff Desk's counts and marks, Rules S2.5 and 5.1, and why",
  /Team HQ/.test(logT) && /Can ice a lineup/.test(logT) && /any six/.test(logT) && /Staff Desk/.test(logT) && /Roster can ice a lineup/.test(logT) && /Available rostered player not dressed/.test(logT)
  && /Rule S2\.5/.test(logT) && /Rule 5\.1/.test(logT) && /Rule 5\.3/.test(logT) && /Training camp page/.test(logT) && /position lock/.test(logT) && /playoff eligibility/.test(logT), logT);
A("...and keeps the house rules: no dashes, no spaced hyphens", !!log && !DASHES.test(logT) && !/ - /.test(logT));

console.log("\n" + pass + "/" + (pass + fail) + " checks passed" + (fail ? "\n" + fail + " FAILED" : ""));
process.exit(fail ? 1 : 0);
