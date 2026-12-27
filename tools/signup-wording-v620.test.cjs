/* v6.20 (2026-12-27): how long sign-ups run, said one way.
   Run: node tools/signup-wording-v620.test.cjs
   The commissioner, "Fix the wording": the join page, the Join with Discord box and Your season read Season 2's draft cutoff
   (Dec 11) as the day sign-ups closed, and so did the Season page, which also shut its Register door. The cutoff "is a
   draft-eligibility cutoff and not a closure of registration" (Rule 0.3): a season takes sign-ups until its movement deadline
   (Rules 1.1 and 2.4), and one filed after the cutoff joins the training camp pool (Rule S2.5). Every page now reads
   M.signupWindow (js/model.js). The real model and the real page functions run here on a made-up league at four moments:
   before the cutoff, now, the last day, and after the flip (Season 3 takes sign-ups and has no dates yet).
   When a check fails, fix the code, never the check. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const R = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
let n = 0, fail = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + (typeof got === "string" ? got : JSON.stringify(got)).slice(0, 500))); } };
const cut = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + 1); if (i < 0 || j < 0 || src.indexOf(a, i + 1) >= 0) throw new Error("anchors not found once: " + a); return src.slice(i, j); };
const id = (k) => "00000000-0000-4000-8000-" + String(k).padStart(12, "0");

const ROW = { id: id(2), number: 2, name: "Season 2", status: "active", format: "basic", weeks: 6, nights_per_week: 3, night_slots: "21:00,21:35,22:10", trade_deadline_week: 4, roster_max: 15, salary_cap: 32000000, draft_rounds: 13,
  playoff_min_gp: 12, skip_holidays: ["christmas-day", "new-years-day"], playoff_field: 4, quota_min: { F: 6, D: 4, G: 1 }, registration_open: true, owner_app_deadline: "2026-11-29T04:59:00+00:00", registration_deadline: "2026-12-12T04:59:00+00:00",
  signup_deadline_at: "2026-12-12T04:59:00+00:00", draft_at: "2026-12-13T02:00:00+00:00", starts_at: "2026-12-17T02:00:00+00:00", ends_at: "2027-02-06T04:59:00+00:00", playoffs_start_at: "2027-02-11T02:00:00+00:00", movement_deadline_fixed: null };
const NODATES = { owner_app_deadline: null, registration_deadline: null, signup_deadline_at: null, draft_at: null, starts_at: null, ends_at: null, playoffs_start_at: null, movement_deadline_fixed: null };
const TEAMS = ["BOS", "NYI"].map((c, i) => ({ id: id(100 + i), code: c, city: c, name: c + "s", division: null, color: "#123456", color2: "#654321", logo_url: null, founded_season: 1, seasons: [{ n: 2, division: null }, { n: 3, division: null }] }));
/* a regular-season game a week: week 1 played, the next on Wed, Jan 6 at 8:35 PM ET, the deadline week's last on Fri, Jan 22 */
const GAMES = [["2026-12-17T02:00:00+00:00", 1], ["2027-01-07T01:35:00+00:00", 2], ["2027-01-15T02:00:00+00:00", 3], ["2027-01-23T02:00:00+00:00", 4], ["2027-02-05T02:00:00+00:00", 6]];
function model(at, seasons) {
  const c = { console: { log() {}, warn() {}, error: (...a) => c.errors.push(a.join(" ")) }, errors: [], Intl, Date, Math, Object, Array, String, Number, JSON, Set, Map };
  c.window = c; vm.createContext(c);
  c.S2 = { data: { source: "live", archive: null, body: { generated: at, source: "live", season: 2, site_season: 2, pulse: null,
    sections: ["league", "teams", "seasons", "config", "games", "box", "pct", "rosters", "ratings", "people", "career", "honors", "tenures", "signups", "suspensions", "draft"],
    league: { leagues: [{ code: "CGHL", name: "Chel Gaming Hockey League", sort_order: 1 }], divisions: [] }, teams: TEAMS, seasons: seasons || [ROW], config: {}, pct: { min_gp: 6 }, box: { cols: [], byGame: {} },
    games: GAMES.map((g, i) => { const f = g[0] < at; return { id: id(200 + i), week: g[1], stage: "regular", scheduled_at: g[0], status: f ? "final" : "scheduled", home: "BOS", away: "NYI", home_team_id: id(100), away_team_id: id(101), home_score: f ? 3 : null, away_score: f ? 1 : null, went_ot: false, forfeit: null, voided: false }; }),
    rosters: { spots: [], contracts: [] }, ratings: [], people: [], career: {}, honors: [], tenures: [], signups: [{ id: id(300), profile_id: id(400), gamertag: "[A member]", status: "pending", position: "C", created_at: "2026-12-01T00:00:00+00:00", waived_at: null }],
    suspensions: [], draft: at > "2026-12-13T05" ? { state: { status: "complete", season_number: 2 }, picks: [] } : {} } } };
  vm.runInContext(R("src/s2/js/cg-engine.js"), c, { filename: "cg-engine.js" });
  vm.runInContext(R("src/s2/js/model.js"), c, { filename: "model.js" });
  return c;
}
const AT = { before: model("2026-12-06T17:00:00+00:00"), now: model("2026-12-27T23:00:00+00:00"), last: model("2027-01-22T17:00:00+00:00"),
  flip: model("2027-01-24T17:00:00+00:00", [Object.assign({}, ROW, { registration_open: false, movement_deadline_fixed: "2027-01-23T05:00:00+00:00" }), Object.assign({}, ROW, NODATES, { id: id(3), number: 3, name: "Season 3", status: "upcoming" })]) };
const SAY = "Sign-ups are open until the end of Friday, January 22, and a new player joins the training camp pool";

console.log("\n1. The one reading (js/model.js M.signupWindow) and the calendar every page draws");
A("each moment's model builds with no error", Object.keys(AT).every((k) => AT[k].errors.length === 0), Object.keys(AT).map((k) => AT[k].errors));
const w = (k, s) => AT[k].S2.M.signupWindow(s);
A("before the cutoff: open, not late, the last day is the cutoff, and nothing is said of the pool", w("before", 2).open && !w("before", 2).late && w("before", 2).last === "2026-12-12T04:59:00.000Z" && w("before", 2).say === "", w("before", 2));
A("now: open and late, the last minute is the one before the movement deadline", w("now", 2).open && w("now", 2).late && w("now", 2).last === "2027-01-23T04:59:00.000Z" && w("now", 2).say === SAY, w("now", 2));
A("after the flip: Season 2 takes none and says nothing, Season 3 is open, never late, with no date", !w("flip", 2).open && w("flip", 2).say === "" && w("flip", 3).open && !w("flip", 3).late && w("flip", 3).last === null && w("flip", 3).say === "", [w("flip", 2), w("flip", 3)]);
const rows = (k, s) => AT[k].S2.M.control.season(s).calendar.filter((c) => /ign-ups/.test(c.label)).map((c) => c.label + " " + c.date);
A("the calendar before the cutoff: one row, Sign-ups close", rows("before", 2).join() === "Sign-ups close Fri, Dec 11, 2026", rows("before", 2));
A("...now: the cutoff is named for the draft, and the day sign-ups end has its row", rows("now", 2).join("; ") === "Draft sign-ups close Fri, Dec 11, 2026; Sign-ups close Fri, Jan 22, 2027", rows("now", 2));
A("...after the flip: the row that ended is gone, and a season with no dates has none", rows("flip", 2).join() === "Draft sign-ups close Fri, Dec 11, 2026" && rows("flip", 3).length === 0, [rows("flip", 2), rows("flip", 3)]);

/* the real page functions, on each moment's real model; only the shell (heads, sheets, helpers from other files) is a stub */
const YOU = R("src/s2/js/pages/you.js"), LEAGUE = R("src/s2/js/pages/league.js"), HQ = R("src/s2/js/pages/hq.js");
const text = (h) => String(h).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([.,])/g, "$1").trim();
function pages(k) {
  const M = AT[k].S2.M, esc = (s) => String(s == null ? "" : s), c = { M, esc, console, Date, Math, Object, Array, String, JSON, sheets: [], inkAttrs: () => "", soft: () => false, stamp: () => "Dec 1",
    head: (o) => "<h2>" + (o.h || "") + "</h2><p>" + (o.p || "") + "</p>", sheet: (o) => { c.sheets.push(o.html); return { el: { addEventListener() {} }, close() {} }; },
    S2: { esc, fmt: String, words: String, ic: () => "", chev: () => "", has: () => false, state: { role: "member" }, session: { profileId: null }, siteConfig: () => "https://discord.gg/example", seasonName: (x) => "Season " + x, signIn() {},
      market: { bidGames: () => "three games" }, forms: { regSeason: () => (M.regSeason ? {} : null), movesLocked: () => false }, sheet: (o) => c.sheet(o), confirm: (o) => { c.why = o.why; } } };
  vm.createContext(c);
  const run = (src, f) => vm.runInContext("(function () { " + src + " }).call(this);", c, { filename: f });
  run(cut(HQ, "  function plural(", "\n  /*") + cut(HQ, "  function noYear(", "\n") + cut(HQ, "  function cal(n, key)", "\n") + "\n" + cut(HQ, "  function tbc()", "\n") + "\n" + cut(HQ, "  function calText(", "\n") +
    "\n" + cut(YOU, "  function sn()", "\n") + "\n" + cut(YOU, "  function s2RegInner(p) {", "  function lastRow(") + cut(YOU, "  function daysTo(at)", "  /* the look changes in place") +
    "\nthis.join = guestHtml; this.box = joinSheet; this.reg = s2RegInner; this.withdraw = withdrawSignupSheet;", "you.js");
  c.DOORS = null; Object.assign(c, { linkRules: (s) => s, biddingCopy: () => [], bidNights: () => [], word: String, list: (a) => a.join(", "), fact: (a, b) => a + " " + b });
  run(cut(LEAGUE, "  function cap(s)", "\n") + "\n" + cut(LEAGUE, "  function cal(n, key)", "\n") + "\n" + cut(LEAGUE, "  function md(c)", "\n") + "\n" + cut(LEAGUE, "  function regEve() {", "  /* the calendar as a big date list") +
    cut(LEAGUE, "  function ahead(c)", "  /* the reader's own Season 2 sign-up") + cut(LEAGUE, "  function signups()", "  /* the Register button, said one way") + cut(LEAGUE, "  function doorSheet(k) {", "  /* the bidding door's sheet") +
    "\nthis.door = function () { return doorList().filter(function (d) { return d.k === 'register'; })[0]; }; this.doorSheet = doorSheet;", "league.js");
  return c;
}
const P = {}; Object.keys(AT).forEach((k) => { P[k] = pages(k); });
const box = (k) => { P[k].sheets.length = 0; P[k].box(); return text(P[k].sheets[0]); }, regSheet = (k) => { P[k].sheets.length = 0; P[k].doorSheet("register"); return text(P[k].sheets[0]); };

console.log("\n2. The join page and its box");
const J = {}; Object.keys(P).forEach((k) => { J[k] = text(P[k].join()); });
A("now: the hero says how long sign-ups run and where a new player goes", J.now.includes("1 member has signed up for Season 2. " + SAY + "."), J.now.slice(0, 400));
A("...the steps are sign up, join the pool, play, with the last sign-up day, the next bid night and the next game night",
  J.now.includes("Sign up. Join the pool. Play.") && J.now.includes("Sign-ups close Jan 22") && /After three games, a club may bid to sign you on a Saturday\./.test(J.now) && J.now.includes("Next bidding Jan 9") && J.now.includes("Next game night Jan 6"), J.now);
A("...nothing on it sends a new player to the draft, and no date has passed", !/Get drafted|draft night|Dec \d|December/.test(J.now) && J.now.includes("Owner applications closed Nov 28"), J.now);
A("...the band counts to the last sign-up day, over the dates ahead", J.now.includes("26 days to sign up") && /Jan 6 Next game night Wed, 8:35 PM ET Jan 22 Sign-ups close Fri, 11:59 PM ET Feb 5 Regular season ends Fri, 11:59 PM ET Feb 10 Playoffs begin Wed, 9:00 PM ET/.test(J.now), J.now);
A("the last day says so", J.last.includes("Last day to sign up") && !/-?\d+ days? to /.test(J.last), J.last);
A("before the cutoff: the draft, its date and the count to puck drop, as before", J.before.includes("Sign up. Get drafted. Play.") && J.before.includes("Sign-ups close Dec 11") && J.before.includes("Draft Dec 12, 9:00 PM") && J.before.includes("10 days to puck drop") && !/pool/.test(J.before), J.before);
A("after the flip: Season 3 with no dates draws no empty band and no count", J.flip.includes("Season 3 · Sign-ups open") && !/Every date from the league office|days to/.test(J.flip) && J.flip.includes("Sign up. Get drafted. Play."), J.flip);
A("a count of days is never negative at any of them", Object.keys(J).every((k) => !/-\d+ days?/.test(J[k])));
A("the box now: no day gone by, and the same sentence", box("now").includes("Sign up for Season 2 with your EA ID, console and position. " + SAY + ".") && !/before|Dec/.test(box("now")), box("now"));
A("...before the cutoff it keeps its date, and with no date it names none", box("before").includes("Sign up for Season 2 before Fri, Dec 11, 11:59 PM ET, with your EA ID, console and position.") && box("flip").includes("Sign up for Season 3 with your EA ID, console and position.") && !/to be set/.test(box("flip")), [box("before"), box("flip")]);

console.log("\n3. Your season");
const none = { signup: null, pos: null }, mine = { signup: { status: "pending", pos: "C", at: "2026-12-20T00:00:00+00:00" }, pos: "C" }, reg = (k, p) => text(P[k].reg(p));
A("not signed up, now: open until Jan 22, for the pool", reg("now", none).startsWith("You have not signed up " + SAY + "."), reg("now", none));
A("signed up, now: no line about days gone by", reg("now", mine).startsWith("You are signed up Signed up for Season 2") && !/Sign-ups close|The draft is/.test(reg("now", mine)), reg("now", mine));
A("before the cutoff: both dates, as before", reg("before", none).startsWith("You have not signed up Sign-ups close Fri, Dec 11, 11:59 PM ET. The draft is Sat, Dec 12, 9:00 PM ET."), reg("before", none));
A("after the flip: Season 2's are closed, and the row names the season it signs up for", reg("flip", none).startsWith("You have not signed up Sign-ups for Season 2 are closed.") && reg("flip", none).includes("Sign up for Season 3 with your EA ID, console and position"), reg("flip", none));
P.now.withdraw(); P.before.withdraw();
A("Withdraw names what a member leaves: the pool once the draft is held, the draft pool before it", /out of the training camp pool\. You may sign up again/.test(P.now.why[0]) && /out of the draft pool\. You may sign up again/.test(P.before.why[0]), [P.now.why, P.before.why]);

console.log("\n4. The Season page");
const door = (k) => { const d = P[k].door(); return [d.state, d.open].concat(d.spec.map((s) => s.join(" "))).join(" | "); };
A("Register stays open past the cutoff, says when it closes and where a sign-up goes", door("now") === "Open now | true | Closes Fri, Jan 22, 11:59 PM ET | Signed up 1 member so far | New sign-ups Join the camp pool | Format Basic", door("now"));
A("...before it, the cutoff and the draft", door("before") === "Open now | true | Closes Fri, Dec 11, 11:59 PM ET | Signed up 1 member so far | Draft Sat, Dec 12 | Format Basic", door("before"));
A("...after the flip Season 3's door never carries Season 2's draft night", door("flip") === "Open now | true | Closes a date still to be set | Signed up Open | Draft to be set | Format Basic", door("flip"));
A("its sheet says the same at each", regSheet("now").includes("Sign-ups close Fri, Jan 22, 11:59 PM ET. A new player joins the training camp pool (Rule S2.5).") && regSheet("before").includes("Sign-ups close Fri, Dec 11, 11:59 PM ET, before the draft on Sat, Dec 12.") && regSheet("flip").includes("The dates are still to be set."), [regSheet("now"), regSheet("flip")]);
A("the hero reads the window's sentence, and no branch says a season's sign-ups closed on the cutoff", LEAGUE.includes('(w.say ? w.say + "." : regDoor.open ? "Sign-ups" + other + " are open"') && !LEAGUE.includes('" closed " + (reg'));

console.log("\n5. The bar at the top and the Control Center read the same window");
const CORE = R("src/s2/js/core.js"), CTRL = R("src/s2/js/pages/control.js");
A("the bar: late from the window, and a season with no date is open, never late", CORE.includes('var line = w.late ? "Late sign-ups join the training camp pool" : w.last ? "Sign-ups close " + M.etDate(w.last) : "Sign-ups are open";'));
A("the Control Center's sign-ups step", CTRL.includes('(w.say || "Sign-ups close " + a)'));

console.log("\n6. The changelog");
const cx = { CG: {}, window: {} }; vm.createContext(cx); vm.runInContext(R("src/live/part3_content.js"), cx);
const e = cx.CG.CONTENT.rulebook.changelog.find((x) => x.version === "6.20"), ej = JSON.stringify(e || {});
A("6.20 has its entry, keys in order", !!e && JSON.stringify(Object.keys(e)) === '["version","dateIso","summary","items"]', e && Object.keys(e));
A("...it says sign-ups run to January 22 and where a new player goes", /January 22/.test(ej) && /training camp pool/.test(ej) && /Season page/.test(ej), ej);
A("...in the house style: no dash as punctuation, no semicolon, no code name", !!e && !/[\u2013\u2014;]| - /.test(ej) && !/signupWindow|registration_/.test(ej), ej);

console.log(fail ? "\n" + fail + " of " + n + " FAILED" : "\nALL PASS (" + n + ")");
process.exit(fail ? 1 : 0);
