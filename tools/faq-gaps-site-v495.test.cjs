/* v4.95 (2026-12-02): the Season 2 site items of docs/audits/2026-12-01-faq-rewrite-gaps.md, the mismatches the FAQ
   guide rewrite found between the site, the rulebook and the database (sections A and C). Pins each fix in src/s2: the
   Training camp page's channel, lock and pool wording and the Request button after a decline (items 7, 22, 23, 24), the
   draft order line (29), the Lobby settings box (1), the sign-up withdraw door (2), the Game nights repaint after the
   freeze and the roster's suggested servers (3, 4), Counter on a received offer (5), the movement deadline in words (6),
   the position change and forfeit appeal gates (9, 11), the unrostered floor line (12), the GM nominee note (13, 29), the
   permission and menu names on the site and in the database (25, migration v495_mgmt_page_names) and the seat Remove
   confirm and the Team HQ menu (33); then the audit file's marks and
   the changelog entry, found by version. Item 8 stays by design (the database fills skipped picks ten minutes after the
   draft), and the audit says why.
   Run: node tools/faq-gaps-site-v495.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 300))); } };
const R = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const camp = R("src/s2/js/pages/camp.js"), draft = R("src/s2/js/pages/draft.js"), hq = R("src/s2/js/pages/hq.js"), lobby = R("src/s2/js/lobby.js");
const you = R("src/s2/js/pages/you.js"), flows = R("src/s2/js/flows.js"), core = R("src/s2/js/core.js"), model = R("src/s2/js/model.js");

console.log("\n1. Training camp page (items 7, 22, 23, 24)");
A("7: the pool's channel is #training-camp, and #free-agency is gone", camp.includes("The pool's Discord channel, #training-camp, is private") && !camp.includes("#free-agency"));
A("22: requests close at the night's lock, and the time says ET", camp.includes('function lockTime(tn) { return M.etTime(iso(tn.requestsCloseAt)) + " ET"; }')
  && camp.includes("before the night's lock at \" + esc(lockTime(tn))") && camp.includes("\", the night's lock. An unanswered request lapses.\"")
  && camp.includes("\"Requests closed at the night's lock\"") && camp.includes("Requests and answers close at the night\\'s lock, ' + lockTime(tn) + ', when the server picks freeze"));
A("22: no copy says requests close \"when lineups lock\" (only the comment that bans it)", (camp.match(/when lineups lock/g) || []).length === 1 && !/when lineups locked/.test(camp));
A("22: How the pool works tells the night's lock from each game's own lineup lock", camp.includes("close at the night's lock, when the server picks freeze, 30 minutes before the night's first puck drop (8:30 PM ET for a 9:00 PM first game), while each game's lineup locks 30 minutes before its own puck drop"));
A("22: the countdown and the title read the one lockTime", camp.includes("    var at = lockTime(tn);\n") && camp.includes('(same ? "Requests close at " + lockTime(tn)'));
A("23: the pool is the signed-up players without a roster spot, in the hero, the pre-draft hero and the rules",
  camp.includes('every player signed up for " + esc(seasonNm()) + " who holds no club roster spot once the draft is complete')   /* v6.06: the season is read, never typed in */
  && camp.includes("The training camp pool is every player signed up for the season who holds no club roster spot. Clubs request")
  && camp.includes("\"Every player signed up for the season who holds no club roster spot, the players not drafted included.")
  && !camp.includes("every player without a club roster spot") && !camp.includes("Every player without a club roster spot"));
A("24: a declined game offers no Request button, and says why", camp.includes('st === "lapsed" || st === "declined" ? "" : \'<button type="button" class="btn sm" data-cg="request"')
  && camp.includes('declined: "Declined: your club cannot ask them for this game again"') && camp.includes("A club cannot ask again for a game the player declined."));
A("24: the database's refusal is named in the comment", camp.includes('(market_pool_request: "already declined this game")'));
A("6: the camp page's last-bid-night line names the deadline through the one helper", camp.includes("before the movement deadline, \" + esc(M.deadlineWords(K.deadline))") && !camp.includes("M.etLong(iso(K.deadline))"));

console.log("\n2. Draft room (items 8, 29)");
A("29: the order is drawn before the draft, not before draft night", draft.includes('esc("A commissioner draws the order before the draft, " + drWhen()') && !draft.includes("before draft night"));
A("8: the room still says the fill comes about ten minutes after the draft (the database's rookie-distribution wait)", draft.includes("filled at random about ten minutes after the draft, at $750K"));

console.log("\n3. Game Center lobby (items 1, 3)");
A("1: the Lobby section carries a Lobby settings box", lobby.includes("body + settingsHtml(c) + \"</section>\"") && lobby.includes("'<h3 class=\"kicker lb-set-h\">Lobby settings</h3>"));
const set = lobby.slice(lobby.indexOf("function settingsHtml(c)"), lobby.indexOf("S2.lobby = {"));
A("1: its rows are Chapter 4's: server, mode, periods, overtime, sides, streaming",
  ["[\"Server\",", "[\"Mode\", \"EASHL 6v6 club game in a private lobby", "[\"Periods\", \"Three periods of 4:00 (the game clock shows 20:00, and the last minute of the third runs in real time)\"]",
    "[\"Overtime\", \"Sudden death, five on five, in continuous 4:00 periods until a club scores, with no shootout and no tie\"]",
    "[\"Sides\", \"The club listed Home selects Home, and the club listed Away selects Away\"]", "[\"Streaming\", \"Not required in the regular season or the playoffs, but recommended as evidence (Rule 6.2)\"]"].every((s) => set.includes(s)));
/* v4.98: the commissioner ruled both rows in (2026-12-02, "Yes, add both"); tools/faq-gaps-site-v498.test.cjs pins them */
A("1: Grudge Match and Allow Replay Skips are decided by the commissioner, not left to the code", /Grudge Match/.test(set) && lobby.includes('"Yes, add both"'));
A("1: the settled server is the database's, else the standard with the night's lock", set.includes("c && c.server ? c.server : STANDARD + \" unless the clubs' picks name another, settled at the night's lock (Rule 4.2)\""));
A("1: the code area keeps its release time and no longer repeats the server", lobby.includes("body = '<dl class=\"spec lb-spec\"><div><dt>Released</dt><dd>' + esc(at) + \"</dd></div></dl>\";"));
A("3: every codes read tells Team HQ's Game nights block (s2:lobby with the codes)", lobby.includes('document.dispatchEvent(new CustomEvent("s2:lobby", { detail: { codes: ids } }));')
  && hq.includes('document.addEventListener("s2:lobby", function () { SRV_OWED = true; paintServers(); });'));

console.log("\n4. Team HQ (items 4, 5, 6, 13, 25, 29, 33)");
A("4: Game nights shows the roster's suggested servers before the freeze", hq.includes('}).join("") + "</div>" + (frozen ? "" : sugHtml(code));') && hq.includes("function sugHtml(code)"));
A("4: the answers are read from profiles.preferred_server for the active roster, once per roster", hq.includes('c.from("profiles").select("id,preferred_server").in("id", ids)') && hq.includes("if (SUG.key !== key) {"));
A("4: a failed read is said, never drawn as nobody answering", hq.includes("The roster's answers could not be read: ") && hq.includes("if (SUG.err) return"));
A("4: advisory words and the count answered", hq.includes("A suggestion, not a vote: the picks and the veto are the front office\\'s (Rule 4.2).") && hq.includes('answered + " of " + ids.length + " answered</span></h4>"'));
A("5: a received open offer offers Counter, to the trade page's counter address", hq.includes("'<a class=\"btn secondary sm\" href=\"' + esc(S2.tradePage.href({ counter: x.id })) + '\">Counter</a>'")
  && R("src/s2/js/pages/tradebuild.js").includes('if (ctx.counter) return "#/trade?counter=" + encodeURIComponent(ctx.counter);'));
A("5: the comment that said Counter is not offered here is replaced", !hq.includes("until then they are not offered here"));
A("6: the trade row no longer reads movement_deadline_fixed (set only once the deadline passes)", !hq.includes('calText(2, "movement_deadline_fixed")') && hq.includes('seat ? "Holds the " + seat + " seat: a manager can\'t be traded (Rule 2.6)" : tradeUntil())'));
/* v5.25 (Season 3 readiness): the model's calendar is per season (M.cal(n)); Team HQ reads the current season's, where M.s2cal was Season 2's */
A("6: tradeUntil reads the current season's deadline through M.deadlineWords and says a projection", hq.includes("var c = M.cal(M.currentSeason) || {}, w = M.deadlineWords(c.deadline),") && hq.includes('", projected until the schedule is set"'));
A("6: the Bidding tab's last-night line reads the helper too", hq.includes("before the movement deadline, \" + M.deadlineWords(K.deadline) + \", and waivers") && !hq.includes("M.etLong(iso(K.deadline))"));
A("13: the nominee note names the Rule 2.7 bars", hq.includes('say += " League staff and commissioners cannot hold a seat, and a former staff member waits one full season before taking one, and a former commissioner two (Rule 2.7).";'));
A("29: before the draft the GM note says the league office fills an open seat", hq.includes("A General Manager seat still open before the draft is filled by the league office (Rule 2.8).\";"));
A("33: the Remove confirm names all three figures, as _set_team_seat sets them", hq.includes("their cap figure becomes the highest of the league minimum, the seat's figure and the salary they earned before their first seat (Rule 2.6).")
  && !hq.includes("becomes the league minimum unless the seat paid more"));
A("33: the header menu reads Team HQ's tabs through the access test (a hidden Front office is not listed)", hq.includes("get views() { return hqTabs().map(function (x) { return [x[0], x[1]]; }); },") && !hq.includes("views: HQ_TABS"));   /* v6.13: still through hqTabs(), the access test. The menu now gets the key and the name only (tools/nav-views-v613.test.cjs) */
/* v4.96 cut the row's description to one line (tools/faq-gaps-site-v496.test.cjs pins it); the name is v4.95's */
A("25: the one freeagents permission is named for both doors it gates", hq.includes('["freeagents", "Waivers and bidding", "Waiver claims and Saturday bids.'));
A("25: the Season menu's club link is Your bid board, the public room stays Bid room", core.includes('{ t: "Your bid board", href: "#/hq?tab=bidding", hat: "office" }') && core.includes('{ t: "Bid room", href: "#/bidding" }') && !core.includes('{ t: "Saturday bidding", href: "#/hq?tab=bidding"'));

console.log("\n5. You and the Action Center (items 2, 9, 11, 12)");
A("2: the forms layer withdraws through withdraw_registration for the season taking sign-ups", flows.includes('return S2.write("withdraw_registration", { p_season: s.id }, { sections: ["signups"] });') && flows.includes("withdrawSignup: withdrawSignup };"));
A("2: with no season taking sign-ups it refuses before sending", flows.includes("No season is taking sign-ups right now, so a sign-up is withdrawn only through the league office (Rule 1.1)."));
A("2: Your season offers Withdraw only where the database takes it", you.includes("(su && su.status === \"pending\" && !p.rostered && regOpen() ? '<div class=\"hqx-actions\"><button class=\"btn secondary sm\" data-ya=\"su-withdraw\">Withdraw my sign-up</button></div>' : \"\")"));
A("2: the confirm waits for the database and says the cutoff and the owner application", you.includes('else if (x === "su-withdraw") withdrawSignupSheet();') && you.includes("A sign-up after the draft cutoff joins the training camp pool instead of the draft (Rules 1.1 and 0.3).")
  && you.includes('"A pending owner application for this season is withdrawn with it."') && you.includes("S2.forms.withdrawSignup().then("));
A("9: the position change leaves the Action Center at the movement deadline", flows.includes('(c[0] !== "position_change" || !movesLocked()) &&') && flows.includes("function movesLocked() {") && flows.includes("function tradeRequestsClosed() { return tradeClosedSaid || movesLocked(); }"));
A("9: Settings and Your season say the position is fixed after it", you.includes("Fixed for the season since the movement deadline (Rule 2.9).") && you.includes('" · fixed for the season (Rule 2.9)"') && you.includes("function posFixed() {"));
A("11: the forfeit appeal is offered only in a season with a weekly limit", flows.includes('(c[0] !== "forfeit_appeal" || ((S2.currentSeason && S2.currentSeason()) || {}).number < 2);'));
A("12: an unrostered member's floor reads None, never \"None (prorated)\", under where they stand", you.includes('(fl.floor || "None") + (fl.prorated && p.rostered ? " (prorated)" : "")') && you.includes("var head_ = !p.rostered ? unrostered(p).where :"));

console.log("\n6. M.deadlineWords, run");
const src = model.slice(model.indexOf("  M.deadlineWords = (x) =>"), model.indexOf("  M.ago = "));
const TZ = "America/New_York", F = { long: new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" }), time: new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }),
  hm: new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) };
const ctx = { M: {}, F, toDate: (x) => { if (!x) return null; const d = new Date(x); return isNaN(d) ? null : d; } };
vm.runInNewContext(src, ctx);
const W = ctx.M.deadlineWords;
A("midnight ET after Friday reads the end of Friday (Rule 0.3 p4)", W("2027-01-23T05:00:00Z") === "the end of Friday, January 22", W("2027-01-23T05:00:00Z"));
A("milliseconds work (the market's K.deadline)", W(Date.parse("2027-01-23T05:00:00Z")) === "the end of Friday, January 22");
A("any other instant reads as its date and time", /^Friday, January 22, 11:59\sPM ET$/.test(W("2027-01-23T04:59:00Z")), W("2027-01-23T04:59:00Z"));
A("no deadline is null, so callers say it is set with the schedule", W(null) === null);
A("the control step reads it too (v5.25: the setup season's calendar, SC = M.cal(M.setupSeason))", model.includes('"and after the movement deadline, " + M.deadlineWords(SC.deadline) + ", that is') && model.includes("SC = M.cal(M.setupSeason) || {}"));

console.log("\n7. The database's page names (item 25, migration v495_mgmt_page_names)");
const sql = R("sql/2026-12-02-mgmt-page-names-v495.sql");
A("mgmt_page_label returns the Season 2 names", sql.includes("when 'lines' then 'Lineups' when 'schedule' then 'Game nights'") && sql.includes("when 'tradehub' then 'Trades' when 'freeagents' then 'Waivers and bidding'") && sql.includes("when 'management' then 'Front office'"));
A("the claim and bid refusals are patched on full anchors, each matched exactly once",
  sql.includes("$o$'Your Owner approves this seat''s Free agents moves, and the first claim on a waiver wins at once, so ask your Owner to make the claim.'$o$")
  && sql.includes("$n$'Your Owner approves this seat''s waiver and bidding moves, and a live bid cannot wait for approval, so ask your Owner to bid.'$n$")
  && sql.includes("if n <> 1 then raise exception 'v4.95: the anchor in % matched % times', r.f, n; end if;"));
A("self-checks cover the names, the words, SECURITY DEFINER, the search_path and the grants", sql.includes("do $chk$") && sql.includes("is distinct from array['search_path=\"\"']") && sql.includes("has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute')"));
A("the rehearsal, the application and the grant audit are recorded", /Result: REHEARSAL OK: T1 labels \[Waivers and bidding\|Lineups\|Front office\]/.test(sql) && sql.includes("nothing stuck") && sql.includes("Applied as migration v495_mgmt_page_names; tools/sql/grant-audit.sql returned zero rows."));

console.log("\n8. The audit file and the changelog");
const audit = R("docs/audits/2026-12-01-faq-rewrite-gaps.md");
[1, 2, 3, 4, 5, 6, 7, 9, 11, 12, 13, 22, 23, 24, 25, 29, 33].forEach((k) => {
  const at = audit.indexOf("\n" + k + ". "), next = audit.indexOf("\n" + (k + 1) + ". ", at + 1), body = audit.slice(at, next > 0 ? next : at + 3000);
  A("item " + k + " is marked closed in v4.95", at > 0 && /Closed in v4\.95/.test(body), body.slice(0, 160));
});
A("item 8 says why it stays", /Stays: the site is right/.test(audit.slice(audit.indexOf("\n8. "), audit.indexOf("\n9. "))));
global.window = global; global.CG = {};
vm.runInThisContext(R("src/live/part3_content.js"));
const e = CG.CONTENT.rulebook.changelog.find((c) => c.version === "4.95");
A("the changelog has a 4.95 entry with a summary and items", !!e && !!e.summary && Array.isArray(e.items) && e.items.length >= 5);
A("the entry keeps the house rules (no em or en dashes)", !!e && !/[–—]/.test(JSON.stringify(e)));

console.log("\n" + (n - fail) + " of " + n + " passed");
if (fail) { console.log("FAILED"); process.exit(1); }
