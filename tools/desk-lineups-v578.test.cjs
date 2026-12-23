/* v5.78 (2026-12-17): the Staff Desk's Availability page shows the club's lineups for the week, a table a night.
   Commissioner, 2026-12-17: "Can you also show what the game lineups were for the completed games per day and the
   scheduled lineups for the coming days of the week?"
   The section is drawn and driven in a real browser by tools/ui/deskavail.test.cjs (node tools/ui/run.cjs deskavail): its
   place between the grid and the camp requests, the head's count, a table per night, the game heads and their words, the
   spots, a camp player and a player who said no marked, Open, a game with no sheet, a finished week, a failed read and a
   phone. This file pins what that suite cannot see:
   1. One definition: a sheet's words are Team HQ's (planState, which planRow now draws through, the v5.30 deadline line
      kept word for word), a filed six is read by the lineup layer's slotsOf, the spots are Team HQ's SLOTS, the flags are
      the lineup sheet's words, and a begun game's word is the model's label.
   2. Read-only and no new read: the week's one read already brings the sheets; the page still writes nothing.
   3. The styles: the night groups, a name kept to one line, the hover gated to a real pointer, the phone width.
   4. Rule 5.3 in the rendered book and the Season 2 site's copy, and the changelog entry, found by its version. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(more).slice(0, 600) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

const av = R("src/s2/js/pages/deskav.js"), hq = R("src/s2/js/pages/hq.js"), lu = R("src/s2/js/pages/lineups.js"), dcss = R("src/s2/css/desk.css");
const avCode = av.replace(/\/\*[\s\S]*?\*\//g, "");   /* v5.85: the page without its comments, for the checks on its reads and writes (a comment may quote a call) */
const ui = R("tools/ui/deskavail.test.cjs");

console.log("1. One definition");
A("planState is Team HQ's one reading of a sheet's state, exported for any reader", count(hq, "function planState(g, L, t) {") === 1 && /S2\._hq = \{[\s\S]*planState: planState[\s\S]*\}/.test(hq));
A("...planRow draws through it, and the deadline rule is written once (the v5.30 line, word for word, now in planState)",
  hq.includes("P = planState(g, L, t), st = P.st, k = P.k, f = P.f, past = P.past, lost = P.lost, state = P.tag;")
  /* v6.13 (mirror-lineups-3, mirror-lineups-v1): the line as it reads now, every stage and the pulled sheet */
  && count(hq, "var past = (t == null ? now() : t) >= k.due, pulled = past && !L.filed && L.at > k.due, lost = past && !L.filed && !pulled;") === 1
  && count(hq, "\"Forfeit: no lineup\"") === 1 && count(hq, "\"Draft \" + f + \"/6\"") === 1);
A("...and the commissioner's deadline ruling stays quoted beside it", count(hq, "commissioner, 2026-11-24: \"If a team does not set their initial lineup for that game before the deadline to set the") === 1
  && hq.indexOf("commissioner, 2026-11-24: \"If a team does not set") > hq.indexOf("function planState(g, L, t) {") && hq.indexOf("commissioner, 2026-11-24: \"If a team does not set") < hq.indexOf("function planRow(code, g, t) {"));
A("the page reads a game to come through planState and a begun game through the model's label", av.includes("g.state === \"upcoming\" ? HQ.planState(g, L).tag : HQ.tag(\"\", g.label)"));
A("a filed six is read by the lineup layer's slotsOf and counted by Team HQ's filledN (a full six is set, Rule 3.2)",
  /* v6.13 (mirror-lineups-v1): the sheet carries the row's time too, which planState reads for a pulled sheet */
  av.includes("function sheetOf(R, g) { var row = R.lu[g.id] || null, L = { row: row, slots: row ? LU.slotsOf(row) : {}, at: row ? Date.parse(row.updated_at) : null }; L.filed = HQ.filledN(L) === 6; return L; }"));
A("the spots are Team HQ's SLOTS, in its order, and a game with no sheet spans them once", av.includes("HQ.SLOTS.map(function (s, r) {") && av.includes("'<td rowspan=\"' + HQ.SLOTS.length + '\" class=\"dk-lu-none\"><span class=\"t-foot\">No lineup on file</span></td>'"));
A("the flags are the lineup sheet's own words (lineups.js slotHtml), and a player off the club says the grid's words",
  lu.includes("flags.push([\"warn\", \"Said not available\"])") && lu.includes("flags.push([\"\", \"Camp, this game\"])") && av.includes("[\"\", \"Camp, this game\"]") && av.includes("[\"warn\", \"Said not available\"]")
  && av.includes("[\"loss\", \"Not on the club for this game\"]") && hq.includes("OFF = \"Not on the club for this game\""));
A("who was on the club, a camp guest and an answer come from the page's own readers (tenAt, guest, avFn), as the grid and the camp list use them",
  av.includes("if (!tenAt(p, x.code, g.at)) flags.push(guest(R, g.id, pid) ?") && av.includes("if (avFn(x, R)(p, g) === \"no\")"));
A("a game's head is the grid's own (crest, vs or at, the time), linked to its game page", av.includes("'<th scope=\"col\"><a class=\"dk-lu-g\" href=\"' + esc(g.href) + '\"><span class=\"hqx-gh\">' + M.crest(o)"));
A("the section sits between the grid and the camp requests, with its own labeled section",
  av.includes("'<div id=\"dkAvailGrid\">' + gridHtml(x, R) + '</div><section class=\"dk-mt\" aria-labelledby=\"dkAvailLuH\">' + luHtml(x, R) + \"</section>\" +\n      '<section class=\"dk-mt\" aria-labelledby=\"dkAvailCampH\">' + campHtml(x, R) + \"</section>\";"));
A("its night groups take their own class, so the camp list's nights are read alone (the browser suite reads .dk-avail-day for those)",
  av.includes("'<div class=\"dk-lu-day\"><h4 class=\"label-h\">' + esc(n.label)") && count(av, "class=\"dk-avail-day\"") === 1);

console.log("\n2. Read-only, no new read");
/* v5.85: a fourth read, the counts taken at each request (tools/desk-asked-count-v612.test.cjs); the sheets still come in the
   week's one read */
A("the week's one read already brings the sheets: the lineup columns as v5.72 asked for them, and no read of their own (v5.85: four reads in all)",
  count(avCode, "rd(function (c) {") === 4 && count(avCode, 'c.from("game_lineups")') === 1 && avCode.includes('c.from("game_lineups").select("game_id,center,lw,rw,ld,rd,goalie,updated_at").eq("team_id", tid).in("game_id", ids)'));
A("the page writes nothing (its one RPC, v5.85, is the staff read of the counts taken at its requests)", !/S2\.write\(|\.insert\(|\.update\(|\.upsert\(|\.delete\(/.test(avCode) && count(avCode, ".rpc(") === 1
  && avCode.includes('c.rpc("market_pool_request_counts", { p_requests: qids })'));
A("names and nights are escaped before they reach HTML", av.includes("'<td><span class=\"dk-lu-p\" title=\"' + esc(p.tag) + '\">' + esc(p.tag)") && av.includes("caption class=\"sr\">Lineups for ' + esc(n.label)"));
A("the limit of a sheet filed while the page sits open is marked, with the trigger to revisit it", av.includes("shortcut: the rows are the week's one read, so a sheet filed while the page sits open shows when the pane next draws"));
const hqNew = hq.slice(hq.indexOf("/* v5.78: a game's sheet in Team HQ's words"), hq.indexOf("function planRow(code, g, t) {"));
/* v5.78 (review): Team HQ's words turn at the night's deadline, the game's lock and ten minutes after puck drop with nothing
   written; Team HQ's ticker turns its own, and the desk keeps one timer for the next of those */
const armSrc = av.slice(av.indexOf("function arm() {"), av.indexOf("var STATE = {"));
A("a sheet's word turns with the clock: one timer for the next deadline, lock or close (Team HQ's lockOf) of the week shown, armed again at every draw",
  count(av, "function arm() {") === 1 && armSrc.includes("clearTimeout(TURN); TURN = 0;") && armSrc.includes("var k = HQ.lockOf(g); [k.due, k.lock, k.close].forEach(")
  && armSrc.includes("TURN = setTimeout(function () {") && av.includes("function mount() {\n    arm();") && !/setInterval\(/.test(av), armSrc.slice(0, 200));
A("...a timer past the longest a browser keeps is never set (it would fire at once and turn in a loop)", armSrc.includes("if (at - t > 2147483647) return;"));
A("...at it the words alone are rewritten in place, by game, through planState; a pane gone, another week or another member ends it",
  av.includes("<span class=\"dk-lu-st\" data-st=\"' + esc(g.id) + '\">' + word") && armSrc.includes("$('#dkAvail [data-st=\"' + g.id + '\"]')")
  && armSrc.includes("HQ.planState(g, sheetOf(R, g)).tag") && armSrc.includes("if (!y || !y.w || recOf(y) !== R) return;") && armSrc.includes("arm();\n    }, at - t);"));
A("...and the browser suite drives it: the page's clock starts before the lock and jumps past it",
  ui.includes("clock: lockA - 2 * 60e3") && ui.includes("await L.ctx.clock.fastForward(3 * 60e3);") && R("tools/ui/desklive.cjs").includes("if (o.clock) await ctx.clock.install({ time: new Date(o.clock) });"));
A("the new code keeps the house rules: no dashes, the version on what it adds (the section, its sentence, the timer and mount's call)", !DASHES.test(av) && hqNew.length > 400 && !DASHES.test(hqNew) && count(av, "v5.78") === 4 && count(hq, "/* v5.78: a game's sheet in Team HQ's words") === 1);

console.log("\n3. The styles");
const css = dcss.slice(dcss.indexOf("/* v5.78"));
A("the v5.78 block: night groups, a name on one line, a no-sheet cell centered down its column, the state words under the head",
  dcss.indexOf("/* v5.78") > dcss.indexOf("/* v5.72") && css.includes(".dk-lu-day { margin-top: 20px; }") && css.includes(".dk-lu-p { display: block; max-width: 10rem; margin: 0 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }")
  && css.includes(".dk-lu td.dk-lu-none { vertical-align: middle; }") && css.includes(".dk-lu-st {"));
A("...the table ends on the card's edge with no rule (the sticky spot heading and a no-sheet column), and the spot column keeps one width every night",
  css.includes(".dk-lu tbody tr:last-child th, .dk-lu td.dk-lu-none { border-bottom: 0; }") && css.includes(".dk-lu thead th:first-child { width: 5rem; left: 0; z-index: 2; }"));
/* v5.78 (review): the corner pins over the spots and the game heads on a phone, a spot's label sits on its name's line, and
   the hover underline leaves a crest's lettered tile alone */
A("...the corner stays pinned as a night scrolls sideways (as .td-box and .pf-tbl pin theirs), and a spot's label tops its row",
  /\.dk-lu thead th:first-child \{[^}]*left: 0; z-index: 2;/.test(css) && css.includes(".dk-lu td, .dk-lu tbody th { vertical-align: top; }"));
A("...the head's underline only where a pointer can hover, and a narrower name on a phone",
  css.includes("@media (hover: hover) and (pointer: fine) { .dk-lu-g:hover .hqx-gh > span:not(.num):not(.crest) { text-decoration: underline; } }") && css.includes("@media (max-width: 559px) { .dk-lu-p { max-width: 6.5rem; } }") && !DASHES.test(css));
A("the v5.72 rules are untouched", dcss.includes(".dk-avail-day { margin-top: 20px; }") && dcss.includes(".dk-avail-day > h4 { margin: 0 0 8px; }"));
A("the browser suite drives the section (its v5.78 checks are there)", count(ui, "(v5.78)") >= 5 && ui.includes("lu(g.B, { LW: F[2], C: F[0], RW: F[1] })"));

console.log("\n4. The rulebook and the changelog");
const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
const rb = ctx.CG.CONTENT.rulebook;
const secOf = (sid) => ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((x) => x.id === sid) || { paragraphs: [] };
const R53 = "League staff may view every lineup each club has filed for the week, read-only, on the Staff Desk, night by night beside the club's availability (Rule 5.1), including a lineup not yet published by its lock.";
/* v6.16 (commissioner 2026-12-22, "Ship the ten"): the sentence before it now says what the Season 2 site shows a
   rostered player, their own line for each upcoming game of the week, on their own page (there is no My Hub) */
/* v6.17 (commissioner 2026-12-22, "Ship both"): the Game Center sentence now sits between that one and the staff sentence */
const AFTER = "that game's Game Center shows the lineup each club has filed. ";
const p53 = secOf("5.3").paragraphs;
A("Rule 5.3 (rendered, basic format): league staff may view every club's lineups, read-only, on the Staff Desk, right after who else sees them",
  p53.length === 4 && count(p53[2], R53) === 1 && p53[2].indexOf(R53) === p53[2].indexOf(AFTER) + AFTER.length, p53[2]);
A("...the rest of the paragraph is kept: what a rostered player sees, and the box score as the record", /can also see, on their own page on the league's website, whether they are dressed for each of their club's upcoming games in the current game-week\./.test(p53[2]) && !/My Hub/.test(p53[2]) && p53[2].indexOf(R53 + " For statistics under Chapter 6 and for eligibility review, the record is the box score, not the filed sheet.") >= 0);
A("the changed section keeps the house rules: no dashes, neutral pronouns", !DASHES.test(p53.join(" ")) && !/\b(he|his|him|she|her)\b/.test(p53.join(" ")));
A("the Season 2 site's copy of the book carries the sentence (src/s2/js/rulebook.js)", count(R("src/s2/js/rulebook.js"), R53) === 1);
const log = (rb.changelog || []).find((x) => x.version === "5.78"), logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
A("the changelog has a 5.78 entry dated 2026-12-17, its keys in the order the build reads", !!log && log.dateIso === "2026-12-17" && same(Object.keys(log), ["version", "dateIso", "summary", "items"]), JSON.stringify(log && Object.keys(log)));
A("...it says what changed: the Staff Desk's Availability page, the lineups by night, games played and to come, the marks, Rule 5.3",
  /Staff Desk/.test(logT) && /Availability/.test(logT) && /lineups/.test(logT) && /by night|night by night/.test(logT) && /camp player/.test(logT) && /not available/.test(logT) && /Rule 5\.3/.test(logT), logT);
A("...and keeps the house rules: no dashes, no spaced hyphens", !!log && !DASHES.test(logT) && !/ - /.test(logT));

console.log("\n" + pass + "/" + (pass + fail) + " checks passed" + (fail ? "\n" + fail + " FAILED" : ""));
process.exit(fail ? 1 : 0);
