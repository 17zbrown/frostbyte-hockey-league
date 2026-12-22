/* v6.13 (2026-12-22): the site side of the two-way rules check.
   Commissioner, 2026-12-22: "Also make sure the functions on the website regarding league operations mirror items in
   the rulebook and visa versa." Twenty findings where a page, a job or a staff note said or did something other than the
   rule (or the database that enforces it). Each is pinned here by its finding id, one check or more a finding. The
   browser suites carry the behavior on a real page (tools/ui: draftroom, gamedesk, hq-market, lineups, discipline) and
   tools/league-merge.test.mjs and tools/lineup-reminder.test.mjs run the two server changes; this file runs the small
   pure pieces as written and pins the rest in the source, so a later edit that drops one fails by name.
   No version and no changelog entry here: the main session names both at release. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + String(typeof more === "string" ? more : JSON.stringify(more)).slice(0, 500) + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
/* a function of a page file, whole: from its head to the first line that closes at its own indent */
const fn = (src, head) => { const i = src.indexOf(head), j = src.indexOf("\n  }\n", i); if (i < 0 || j < 0 || src.indexOf(head, i + 1) >= 0) throw new Error("function not found once: " + head); return src.slice(i, j + 4); };
/* source with its comments taken out, for "this word is gone" checks (a comment may quote what a line used to say) */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");

const flows = R("src/s2/js/flows.js"), hq = R("src/s2/js/pages/hq.js"), desk = R("src/s2/js/pages/desk.js"), deskav = R("src/s2/js/pages/deskav.js"),
  lineups = R("src/s2/js/pages/lineups.js"), tb = R("src/s2/js/pages/tradebuild.js"), gd = R("src/s2/js/pages/gamedesk.js"), control = R("src/s2/js/pages/control.js"),
  draft = R("src/s2/js/pages/draft.js"), model = R("src/s2/js/model.js"), ingest = R("netlify/functions/ingest-stats.js"), sched = R("jobs/discord-scheduler.js"),
  pollVm = R("bot/ea-poll.mjs"), pollFn = R("netlify/functions/ea-poll.js");

console.log("## mirror-record-12: the poller points an unlinked club at the Control Center, the desk that links it");
for (const [name, src] of [["bot/ea-poll.mjs", pollVm], ["netlify/functions/ea-poll.js", pollFn]]) {
  A(name + ": a dead club id says where to link it again", /Re-link the club's EA id in the Control Center \(Clubs\)\./.test(src));
  A(name + ": an unlinked club says where it is linked", /cannot import until they are linked in the Control Center \(Clubs\)/.test(src));
  A(name + ": no message sends anyone to Team HQ for it", !/Team HQ/.test(code(src)), (code(src).match(/.{0,60}Team HQ.{0,40}/) || [])[0]);
}

console.log("## mirror-record-v4: staff notes name the Game desk, the page that exists");
{
  const c = code(ingest);
  A("no note sends staff to a Stats manager in the Control Center", !/Control Center, Stats manager/.test(c));
  /* one note is left on purpose: a line left unlinked by the club check still says "in the Stats manager", because the
     tool it should name (link one box-score line to a member) is not on the Season 2 site yet. That is finding
     mirror-record-1, a build of its own, and this pin moves to zero when it lands */
  A("the one note still naming it is the unlinked line, which waits on its own tool (mirror-record-1)", count(c, "in the Stats manager") === 1 &&
    /left unlinked \(Rule 1\.1\)\. Link \$\{off\.length === 1 \? "it" : "them"\} in the Stats manager if the player did play for the club\./.test(c), count(c, "in the Stats manager"));
  A("the four notes say where the game is fixed", count(c, "on the game's Game desk (Staff Desk, Games)") === 4, count(c, "on the game's Game desk (Staff Desk, Games)"));
  A("a merge that stopped part way names the Game desk", /Check the game on its Game desk before trying again\./.test(c));
  A("a merge that would hold a final is confirmed from the Game desk", /Confirm it from the game's Game desk to go ahead\./.test(c));
}

console.log("## mirror-record-v6: a game of five sittings can be filed by hand (Rule 4.3)");
A("the merge takes five sittings and refuses a sixth in words", /if \(matchIds\.length > 5\) return \{[^}]*error: "Five sittings is the limit\." \}/.test(ingest) && !/matchIds\.length > 4/.test(ingest));
A("the Game desk stops at the same five, from one number", /var SIT_MAX = 5;/.test(gd) && /sel\.sel\.length >= SIT_MAX \? " Five sittings is the most one game can take\."/.test(gd) && !/sel\.length >= 4\b/.test(code(gd)));

console.log("## mirror-record-v2: filing a game again warns when it carries hand corrections");
A("the preview answers with the corrected lines still on file", /corrections: await handCorrectedLines\(game\.id\),/.test(ingest) &&
  /admin_audit\?action=in\.\(box_score_line_changed,box_score_line_added\)&target_type=eq\.game&target_id=eq\./.test(ingest));
A("the count is of lines that still exist, each once", /const ids = uniq\(\(aud \|\| \[\]\)\.map\(\(a\) => a\.detail && a\.detail\.row\)\.filter\(Boolean\)\);/.test(ingest) && /if \(!ids\.length\) return 0;/.test(ingest));
A("the Game desk's confirm says the corrections are lost and to make them again", /if \(r\.corrections > 0\) ps\.push\("This game carries hand corrections\. Filing it again replaces every line with EA’s numbers, so make the corrections again afterward\."\);/.test(gd));

console.log("## mirror-record-6: the correction form asks for what Rule 6.3 asks for");
A("the prompt names the entry disputed and the evidence", flows.includes('d.type === "stats_correction" ? "Name the player and the entry you dispute, say what it should read, and link any evidence (Rule 6.3)."'));

console.log("## mirror-trades-8: the Trade page states the one-game rule before Propose is refused");
A("the caption says a player plays one game for a club before it may waive or trade them", tb.includes("An Owner, GM or AGM can't be traded (Rule 2.6). A player must play one game for a club before it may waive or trade them (Rule S2.5)."));

console.log("## mirror-discipline-2: resolving an appeal says it changes no sanction");
{
  const m = /var appealWhy = !ok \|\| a\.type !== "appeal" \? null : expulsionAppeal\(a\)\s*\? "([^"]+)"\s*: "([^"]+)";/.exec(desk);
  A("the Resolve sheet carries the line for an appeal, and only for one", !!m && /why: appealWhy,/.test(desk));
  A("a ban's appeal names Lift the ban", !!m && m[1] === "Resolving an appeal records the decision only. The ban stays in force until it is lifted on the member's record with Lift the ban (Rule 7.6).", m && m[1]);
  A("any other appeal names Lift, Change length and the ban from club management", !!m && m[2] === "Resolving an appeal records the decision only. The sanction stays as it is until it is changed on the member's record: Lift vacates it, and a commissioner uses Change length to reduce it or enters a ban from club management (Rules 7.2 and 7.6).", m && m[2]);
}

console.log("## mirror-management-v4: a management nomination is voted on, and the empty ballot says so");
A("the empty ballot column no longer says there is nothing to vote on", /st\.appType === "management" \? "No nominations waiting on your ballot" : "No ballots waiting on you"/.test(desk) && !/nothing to vote on/.test(code(desk)));

console.log("## mirror-discipline-v3: the appeal form lists the sanctions the rules name");
{
  const arr = (name) => { const m = new RegExp("var " + name + " = (\\[[^\\]]+\\]);").exec(flows); return m ? JSON.parse(m[1]) : null; };
  const ap = arr("APPEAL_WHAT"), di = arr("DISCIPLINE_WHAT");
  A("an appeal may name each of Rule 7.2's four, a ban from club management, and the three outside discipline",
    JSON.stringify(ap) === JSON.stringify(["Formal warning", "Suspension counted in games", "Suspension to a date", "Suspension for the rest of a season", "Ban from club management", "Roster or cap penalty", "Trade reversal", "Something else"]), ap);
  A("the discipline kinds are the first four, in the same words", !!ap && !!di && JSON.stringify(di) === JSON.stringify(ap.slice(0, 4)), di);
}

console.log("## mirror-discipline-4: a player suspended from playing carries the mark the lineup sheet reads");
/* v6.14: the position rulings release (v6.05, built as v5.84) made this fix first, so the line pinned is that release's.
   "running" is public.suspension_running_at's answer in the league read, false for a warning and for a suspension that
   is not active (sql/2026-09-28-suspensions-v351-engine.sql), so the mark never falls on either */
A("the model marks a running suspension from playing or from both, never a warning",
  model.includes('M.suspensions.forEach((x) => { if (x.running && (x.scope === "play" || x.scope === "both") && P[x.profile_id]) P[x.profile_id].suspended = true; });')
  && /when s\.status <> 'active' or s\.mode = 'warning' then false/.test(fs.readFileSync(path.join(__dirname, "..", "sql/2026-09-28-suspensions-v351-engine.sql"), "utf8")));
A("the sheet still reads that mark (the flag, Fill, who can dress)", count(lineups, "p.suspended") >= 4);

console.log("## mirror-lineups-4: the playoff floor counts at the sign-up's position group, as the lineup gate does");
/* v6.14: fixed first by the position rulings release (v6.05, built as v5.84) as floorGroup: the sign-up, else the roster
   spot, else the latest stint, the order of public._registered_group. The pin reads that release's lines */
A("the floor reads the sign-up's group first, then the roster spot's",
  model.includes("pos = (p.signup && p.signup.pos) || (p.rostered ? p.pos : null) || (tens.length ? tens[tens.length - 1].pos : null);")
  && model.includes("const g = floorGroup(pid), seen = new Set()") && model.includes("gp: M.floorGames(pid), group: floorGroup(pid),"));

console.log("## mirror-gamenight-v4: the lineup call counts a sheet as filed only with all six named");
A("one helper reads the six columns and keeps the full sheets", /const SHEET_SLOTS = \["center", "lw", "rw", "ld", "rd", "goalie"\];/.test(sched) &&
  /return new Set\(\(rows \|\| \[\]\)\.filter\(\(r\) => SHEET_SLOTS\.every\(\(k\) => r\[k\] != null\)\)\.map\(\(r\) => `\$\{r\.game_id\}:\$\{r\.team_id\}`\)\);/.test(sched));
A("the game-day call and the weekly count both use it", count(sched, "await filedSheets(") === 2, count(sched, "await filedSheets("));

console.log("## mirror-lineups-3 and mirror-lineups-v1: the deadline's forfeit on every stage, and a pulled sheet is not one");
{
  /* planState as written, on stubs: the lock is the night's (due), a sheet is L = { filed, at, saved } */
  const due = 1000000, box = { out: null };
  const ctx = { now: () => box.t, lockState: () => box.st || "locked", lockOf: () => ({ due: due }), filledN: (L) => L.n, tag: (k, t) => k + ":" + t };
  vm.runInNewContext(fn(hq, "  function planState(g, L, t) {") + "\nthis.planState = planState;", ctx);
  const ps = (L, t, st, stage) => { box.t = t; box.st = st; return ctx.planState({ stage: stage || "regular" }, L); };
  let s = ps({ filed: false, n: 5, at: due - 5000 }, due + 1);
  A("five on file from before the deadline is a forfeit", s.lost && !s.pulled && s.tag === "loss:Forfeit: no lineup", s);
  s = ps({ filed: false, n: 5, at: due - 5000 }, due + 1, "locked", "playoff");
  A("a playoff game is ruled the same way (Rule 3.2: every stage)", s.lost && s.tag === "loss:Forfeit: no lineup", s);
  s = ps({ filed: false, n: 5, at: due + 60000 }, due + 120000);
  A("a five-player sheet updated after the deadline is not drawn as a forfeit: it reads Open spot", !s.lost && s.pulled && s.tag === "warn:Open spot", s);
  s = ps({ filed: false, n: 5, at: due + 60000 }, due + 120000, "underway");
  A("once the game is under way it reads Under way", !s.lost && s.tag === ":Under way", s);
  s = ps({ filed: false, n: 5, at: due - 5000 }, due - 1, "open");
  A("before the deadline a short sheet is a draft, never a forfeit", !s.lost && !s.pulled && s.tag === "warn:Draft 5/6", s);
  s = ps({ filed: true, n: 6, at: due + 60000 }, due + 120000);
  A("a full sheet changed after the deadline is Published", !s.lost && !s.pulled && s.tag === "win:Published", s);
  A("Team HQ's row says to fill the open spot", hq.includes('P.pulled && st !== "underway" ? "A player was taken off after the " + esc(clock(k.due)) + " deadline: fill the open spot"'));
  A("the sheet's banner says the club was set and does not forfeit", lineups.includes("pulled = HQ.planState(g, L).pulled;") && lineups.includes('"A player was taken off this lineup after the "') && lineups.includes('"Your club was set at the deadline and does not forfeit."'));
  A("the Staff Desk reads the row's time too, so it draws the same state", /\.select\("[^"]*,updated_at"\)/.test(deskav) && /at: row \? Date\.parse\(row\.updated_at\) : null/.test(deskav));
}

console.log("## mirror-lineups-11: a commissioner can withdraw a sheet after the deadline, and is told what that leaves");
A("the league office's late withdraw is its own test: a commissioner, a game not final and not voided", lineups.includes("function lateOffice(g) { return !!sess().isCommissioner && !g.isFinal && !g.voided; }"));
A("Withdraw shows for it, and everyone else keeps the deadline", lineups.includes('(lateOffice(o.g) || (st === "open" && now() < lockOf(o.g).due))') && lineups.includes("if (late && !lateOffice(g)) return err("));
A("the confirm and the toast say the game stays as the deadline ruled it", lineups.includes('var LATE_WITHDRAW = "The deadline has passed. The game stays as the deadline ruled it, with no lineup on file until you file one.";') &&
  lineups.includes("late ? LATE_WITHDRAW :") && lineups.includes('"Lineup withdrawn. " + LATE_WITHDRAW'));

console.log("## mirror-trades-6: one reader of the movement lock, the database's answer first");
{
  /* movesLocked as written, on stubs: the market's loaded answer, else the override, else a deadline that is real */
  const st = { market: null, settings: {}, cal: null };
  const ctx = { S2: { market: { status: () => st.market }, currentSeason: () => ({ settings: st.settings }) }, M: () => ({ currentSeason: 2, cal: () => st.cal }), Date: Date };
  vm.runInNewContext(fn(flows, "  function movesLocked() {") + "\nthis.movesLocked = movesLocked;", ctx);
  const go = (market, settings, cal) => { st.market = market; st.settings = settings || {}; st.cal = cal || null; return ctx.movesLocked(); };
  const past = new Date(Date.now() - 864e5).toISOString(), ahead = new Date(Date.now() + 864e5).toISOString();
  A("the market's answer wins once it has loaded, either way", go({ loaded: true, movesLocked: true }, { moves_lock_override: "open" }, { deadline: ahead }) === true &&
    go({ loaded: true, movesLocked: false }, { moves_lock_override: "locked" }, { deadline: past }) === false);
  A("before it loads, the commissioner's override decides", go({ loaded: false }, { moves_lock_override: "locked" }, { deadline: ahead }) === true && go({ loaded: false }, { moves_lock_override: "open" }, { deadline: past }) === false);
  A("with no override, a real deadline that has passed locks", go({ loaded: false }, {}, { deadline: past, deadlineProjected: false }) === true && go(null, {}, { deadline: ahead, deadlineProjected: false }) === false);
  A("a projected deadline never locks (no schedule has fixed it)", go({ loaded: false }, {}, { deadline: past, deadlineProjected: true }) === false);
  A("the Staff Desk's position change reads the same reader", /return S2\.forms\.movesLocked\(\);/.test(fn(desk, "  function posClosed() {")));
  const one = '!!(S2.forms && S2.forms.movesLocked && S2.forms.movesLocked()) && !S2.has("commish")';
  A("the Trade page and Team HQ rest their doors on it, for everyone but a commissioner", tb.includes("function closed() { return " + one + "; }") && hq.includes("function tradesShut() { return (SHUT_DRAWN = " + one + "); }"));
  const said = "Trades closed at the movement deadline (Rule 2.4). You can still decline or withdraw an open offer.";
  A("both say the same line", tb.includes('var CLOSED = "' + said + '";') && hq.includes('var TRADES_SHUT = "' + said + '";'));
  A("Team HQ draws its trade doors again when the market read changes the answer", /if \(ev\.type === "load" && SHUT_DRAWN !== null && S2\.\$\('\.hqx\[data-ws="hq"\]'\)\) \{ var was = SHUT_DRAWN; if \(tradesShut\(\) !== was\) repaintTrades\(\); \}/.test(hq));
  A("a new listing on the block is refused once trades close, taking one off is not", hq.includes('if (on && tradesShut()) return done(new Error("The trade block closed with trades at the movement deadline (Rule 2.4)."));'));
}

console.log("## mirror-draft-3: clubs rank the pool before the order is drawn (Rules 0.4, 0.5 and 2.8)");
A("with no order the room draws the note, then the pool and the club's board, then how the night works", draft.includes("if (!drawn) return drEmptyHtml() + main + how;") && !draft.includes("return drEmptyHtml() + how;"));
A("the pool and the board are one section, drawn the same before and after", count(draft, 'class="lg-sec lg-dr-main"') === 1 && draft.includes('return inkBand("lg-dr-band", \'<div id="drNow">\' + drNowHtml() + "</div>", "Draft clock") + main +'));
A("no Draft button and no minimums warning before the order", draft.includes("fitFor = drawn ? forClub || me.mine : null, canDraft = drawn && !done && (me.runs || (!!me.mine && !!drClubLive(me.mine).next));") &&
  draft.includes('(gone || !open ? "" : !DR.picks.length ? "" : \'<button type="button" class="btn sm" data-draft="\''));
A("the club card says the order is not drawn", draft.includes('var status = !DR.picks.length ? "The order is not drawn yet" :'));
A("the order landing keeps a reader's place in the search (the house keeper)", draft.includes('S2.keepFocus(function () { room.innerHTML = drRoomInner(); drBindParts(room); }, room);'));

console.log("## mirror-gamenight-1: a voided game has a way out: a commissioner lifts it, staff report it (Rule 3.2)");
{
  const card = fn(gd, "  function rulCard(s) {"), lift = fn(gd, "  function liftVoid() {");
  A("the Ruling card draws something for a voided game", !/else if \(g\.voided\) body = "";/.test(gd) && /\} else if \(g\.voided\) \{/.test(card));
  A("a commissioner gets Lift the void and what a lift leaves", card.includes('data-gd="void-undo">Lift</button>') &&
    card.includes("The game returns to the schedule at its old time. The lineup deadline does not rule it again for that night, so move it to a new time if it is to be played (Rule 3.3)."));
  A("staff get the report, and who lifts it", card.includes("Only a commissioner can lift a void. If this one is wrong, report it and every commissioner is told at once.") && /data-gd="report" data-game="' \+ esc\(g\.id\)/.test(card));
  A("the lift is the commissioner's own door, for a commissioner on a voided game only", /if \(!s \|\| !s\.g\.voided \|\| !commish\(\)\) return;/.test(lift) && lift.includes('S2.write("undo_forfeit", { p_game: id }, { sections: ["games", "box"], gameIds: [id] })'));
  A("it is read back before the desk says it worked", lift.includes('c.from("games").select("status,voided").eq("id", id).maybeSingle()') && lift.includes('good = !!row && !row.voided && row.status === "scheduled";') &&
    lift.includes("The void was not lifted: the league still lists ") && lift.includes("The lift was sent, but the desk could not read "));
  A("the click is wired", gd.includes('case "void-undo": liftVoid(); break;'));
  A("the Control Center keeps Re-open for finals and names the right page for a void", control.includes('if (!g.isFinal) return say("Only a final can be re-opened. A voided game is lifted from its Game desk page.");') &&
    count(control, 'S2.write("reopen_game_final"') === 1);
}

console.log("## mirror-gamenight-5: a commissioner changes a club's server pick after the freeze (Rule 4.2)");
{
  const srv = fn(hq, "  function serversInner(code) {");
  A("after the freeze a commissioner keeps the selects", srv.includes('var office = frozen && S2.has("commish");') && srv.includes("(!frozen || (office && !perr) ?"));
  A("the settled server stays beside them, in its own marked span", srv.includes("(frozen ? '<span class=\"grow hqx-srv-s\" data-srvset=\"' + esc(g.id) + '\">' + srvSettled(g) + \"</span>\" : \"\")"));
  A("the caption says what a change does, and promises word to both clubs only when the server moves", srv.includes("\". A commissioner's change settles the server again and tells both clubs if it moves (Rule 4.2).</p>\""));
  A("a refused picks read is said for the commissioner too, with no select over it", srv.includes("var perr = (!frozen || office) && L.pickErr ? L.pickErr() : null;") && srv.includes("(!office ? \"\" : perr ? errBox() :"));
  A("a pick that settled the game again rewrites the settled server in place", hq.includes("var set = S2.$('[data-srvset=\"' + g.id + '\"]'); if (set) set.innerHTML = srvSettled(g);"));
  A("the freeze itself is never drawn under a select in hand", /function phaseChanged\(\) \{[\s\S]{0,700}SRV_OWED = true; paintServers\(\);\n  \}/.test(hq) && count(hq, 'repaint("servers", function () { return serversInner(code); })') === 0);
  /* review: Team HQ's handler says nothing on a rejection ("said by savePick"), so the settle read that fails after a kept
     pick is said by savePick itself and still rejects, never a silent stop and never a "kept" toast */
  const lobby = R("src/s2/js/lobby.js"), save = fn(lobby, "  function savePick(g, side, key, v) {");
  A("a settled server that cannot be read back after a kept pick is said, and the promise still rejects",
    save.includes('function (e) { S2.toast("The pick was kept, but the settled server could not be read back. Read the page again to see it. The league said: " + e.message, "err"); throw e; });'));
}

console.log("## mirror-discipline-7: a commissioner suspends a member of league staff from playing, staff duties or both (Rule 7.2)");
{
  const sheet = fn(desk, "  function lvDiscSheet(o) {");
  A("the choice is drawn on the commissioner's form for a suspension, never a warning or a request", sheet.includes('var scoped = !!(LV.G || {}).commish && (kind === "games" || kind === "date" || kind === "seasons" || pick);'));
  A("it offers playing, staff duties and both", sheet.includes('<select class="input" id="dkLvScope"><option value="play">Playing</option><option value="staff">Staff duties</option><option value="both">Playing and staff duties</option></select>'));
  A("it shows only for a member of league staff or a commissioner", sheet.includes("return !!m && (staffRole(m) || (LV.staff || []).some(function (s) { return s.id === m.id; }));") &&
    sheet.includes('son = k !== "warn" && scopeOn(o.pid || val(el, "dkLvWho"));') && sheet.includes('e.target.id === "dkLvWho") showFor(el);'));
  A("a hidden choice is never read: everyone else stays a suspension from playing", sheet.includes('scope: sc && !sc.hidden ? sc.value : "play"'));
  A("both issuing doors carry the scope chosen", /S2\.write\("discipline_from_case",[^\n]*p_scope: x\.scope,/.test(sheet) && /S2\.write\("suspend_player",[^\n]*p_scope: x\.scope,/.test(sheet));
  A("the caption says staff duties alone is not a league move", sheet.includes("Staff duties alone is not announced in #league-moves"));
}

console.log("## the words a member or a staffer reads: no dashes, no semicolons, American spelling");
{
  const said = [
    "Re-link the club's EA id in the Control Center (Clubs).", "Their games cannot import until they are linked in the Control Center (Clubs)",
    "Five sittings is the limit.", "Five sittings is the most one game can take.",
    "This game carries hand corrections. Filing it again replaces every line with EA’s numbers, so make the corrections again afterward.",
    "Name the player and the entry you dispute, say what it should read, and link any evidence (Rule 6.3).",
    "A player must play one game for a club before it may waive or trade them (Rule S2.5).",
    "Resolving an appeal records the decision only. The ban stays in force until it is lifted on the member's record with Lift the ban (Rule 7.6).",
    "Resolving an appeal records the decision only. The sanction stays as it is until it is changed on the member's record: Lift vacates it, and a commissioner uses Change length to reduce it or enters a ban from club management (Rules 7.2 and 7.6).",
    "No nominations waiting on your ballot", "A player was taken off after the", "deadline: fill the open spot", "A player was taken off this lineup after the",
    "Your club was set at the deadline and does not forfeit.", "Fill the open spot.",
    "The deadline has passed. The game stays as the deadline ruled it, with no lineup on file until you file one.",
    "Trades closed at the movement deadline (Rule 2.4). You can still decline or withdraw an open offer.", "The trade block closed with trades at the movement deadline (Rule 2.4).",
    "Star a player to rank them on your board. Draft buttons appear once the order is drawn.", "Every player in the pool, best rating first.", "The order is not drawn yet",
    "The game returns to the schedule at its old time. The lineup deadline does not rule it again for that night, so move it to a new time if it is to be played (Rule 3.3).",
    "Only a commissioner can lift a void. If this one is wrong, report it and every commissioner is told at once.",
    "The game goes back to scheduled at its old time with no score, and a Reversed line posts in #games.",
    "The lineup deadline does not rule it again for that night. Move it to a new time if it is to be played (Rule 3.3).",
    "is back on the schedule at its old time. A Reversed line posts in #games.", "The void was not lifted: the league still lists ", " as voided. Try again, or tell another commissioner.",
    "Only a final can be re-opened. A voided game is lifted from its Game desk page.",
    "A commissioner's change settles the server again and tells both clubs if it moves (Rule 4.2).",
    "The pick was kept, but the settled server could not be read back. Read the page again to see it. The league said: ",
    "For a member of league staff (Rule 7.2). Staff duties alone is not announced in #league-moves", "Playing and staff duties"];
  const all = [flows, hq, desk, lineups, tb, gd, control, draft, ingest, pollVm, pollFn, R("src/s2/js/lobby.js")].join("\n");
  const missing = said.filter((s) => !all.includes(s));
  A("every one of these lines is on the site as written here", missing.length === 0, missing);
  const DASH = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
  const bad = said.filter((s) => DASH.test(s) || /;/.test(s) || / - /.test(s) || /\b(colour|centre|defence|cancelled|grey|favour|honour)\b/i.test(s) || /\b(he|she|his|her|him)\b/i.test(s));
  A("none carries a dash, a spaced hyphen, a semicolon, a British spelling or a gendered pronoun", bad.length === 0, bad);
}

console.log("\n" + (fail ? fail + " FAILED, " + pass + " passed" : "all " + pass + " passed"));
process.exit(fail ? 1 : 0);
