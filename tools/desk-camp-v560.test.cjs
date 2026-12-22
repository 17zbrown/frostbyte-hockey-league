/* v5.60 (2026-12-16): the Staff Desk's Camp list is the season's training camp pool: each player's signed-up position, whether
   they signed up on time or late, their overall and games played, and for a commissioner alone an Assign that puts the
   player on a club (Rule S2.4). Commissioner, 2026-12-16: "No players are shown in the "Camp" tab of the player page in the
   staff desk. Add all training camp/free agent players to this list and one of the columns should be whether or not they
   signed up before the signup deadline or if they are a late signups, another column should be an assign button where only
   commissioners can assign the player to a specific team, and of the columns should be what exact position the player is
   signed up as", then "and their overall and their games played count". Camp read p.squad === "tc", Season 1's club camps,
   which Season 2 does not have, so the list was always empty.
   1. Runs the site's model (js/cg-engine.js, js/model.js) on a made-up Season 2 league and desk.js's Camp functions as
      written, sliced: lateness at the cutoff (on time at the instant itself, late a microsecond after), not known without a
      time or a cutoff, each row's columns and the sub line a screen reader hears, Assign for a commissioner only, the count
      caption, the states before the pool is read, the search.
   2. Runs market.js's assign as written against a stand-in door, and pins the desk's sheet, the model's cutoff and the CSS.
   3. Pins the database record (sql/2026-12-16-office-assign-player-v560.sql) and its rehearsal, carried byte for byte, and
      the grant audit's list of the doors the site calls.
   4. Pins Rules S2.3, S2.4, S2.5 and 2.2 in the rendered book and in the Season 2 site's copy, and the changelog entry,
      found by its version. The browser suite tools/ui/deskcamp.test.cjs drives the same list and sheet on the page. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + more + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const id = (k) => "00000000-0000-4000-8000-" + String(k).padStart(12, "0");
const slice = (src, from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i + 1); if (i < 0 || j < 0 || src.indexOf(from, i + 1) >= 0) throw new Error("slice anchors not found once: " + from + " / " + to); return src.slice(i, j); };
const escH = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/* the model as the site builds it, on a made-up Season 2 league (no member names: the repo is public) */
const CUT = "2026-12-12T04:59:00+00:00";
function model(seasonExtra) {
  const teams = ["BOS", "NYI", "OTT", "FLA"].map((c, i) => ({ id: id(100 + i), code: c, city: c, name: c, division: null, color: "#123456", color2: "#654321", logo_url: null, founded_season: 1, seasons: [{ n: 2, division: null }] }));
  const S2row = Object.assign({ id: id(2), number: 2, name: "Season 2", status: "active", format: "basic", weeks: 6, nights_per_week: 3, night_slots: "21:00,21:35,22:10", trade_deadline_week: 4, roster_max: 15,
    salary_cap: 32000000, draft_rounds: 13, playoff_min_gp: 6, skip_holidays: [], playoff_field: 4, quota_min: { F: 6, D: 4, G: 1 }, starts_at: "2026-12-17T02:00:00+00:00", draft_at: "2026-12-13T02:00:00+00:00",
    owner_app_deadline: "2026-11-29T04:59:00+00:00", registration_deadline: CUT }, seasonExtra || {});
  const su = (k, pos, at) => ({ id: id(700 + k), profile_id: id(500 + k), gamertag: "Pool Player " + k, status: "pending", position: pos, created_at: at, waived_at: null });
  const body = { generated: "2026-12-16T20:00:00Z", source: "live", season: 2, site_season: 2, pulse: null,
    sections: ["league", "teams", "seasons", "config", "games", "box", "pct", "rosters", "ratings", "people", "career", "honors", "tenures", "signups", "suspensions", "draft"],
    league: { leagues: [{ code: "CGHL", name: "CGHL", sort_order: 1 }], divisions: [] }, teams, seasons: [S2row], config: {}, games: [], box: { cols: [], byGame: {} }, pct: { min_gp: 6 },
    rosters: { spots: [{ id: id(900), team: "BOS", squad: "pro", origin: "drafted", salary: 750000, status: "active", team_id: id(100), on_block: false, position: "C", created_at: "2026-12-13T03:00:00Z", profile_id: id(500), jersey_number: 9 }], contracts: [] },
    ratings: [], people: [], career: {}, honors: [], tenures: [], suspensions: [], draft: {},
    signups: [su(0, "C", "2026-11-01T00:00:00Z"),                 /* drafted: on a roster, so never in the pool */
      su(1, "C", "2026-11-01T00:00:00Z"),                         /* weeks before the cutoff */
      su(2, "LD", "2026-12-12T04:59:00.000000+00:00"),            /* at the cutoff itself: on time, as is_draft_eligible counts it */
      su(3, "G", "2026-12-12T04:59:00.000001+00:00"),             /* a microsecond after: late */
      su(4, "RW", "2026-12-14T00:00:00Z"),                         /* after the draft: late */
      su(5, "LW", "2026-12-12T04:58:59.999999+00:00")] };         /* a microsecond before: on time */
  const ctx = { console: { log() {}, warn() {}, error: (...a) => ctx.errors.push(a.join(" ")) }, errors: [], Intl, Date, Math, Object, Array, String, Number, JSON, Set, Map };
  ctx.window = ctx; vm.createContext(ctx);
  ctx.S2 = { data: { source: "live", body, archive: null } };
  /* the house's microsecond reader, which M.signupLate reads (js/core.js loads before js/model.js on the page) */
  vm.runInContext(slice(R("src/s2/js/core.js"), "  S2.us = function (s) {", "  S2.plural = function"), ctx, { filename: "core.js (S2.us)" });
  vm.runInContext(R("src/s2/js/cg-engine.js"), ctx, { filename: "cg-engine.js" });
  vm.runInContext(R("src/s2/js/model.js"), ctx, { filename: "model.js" });
  return { M: ctx.S2.M, errors: ctx.errors };
}

console.log("1. The Camp list, as desk.js draws it");
const W = model(), M = W.M;
A("the model builds the made-up league without an error, the season being played on view", W.errors.length === 0 && M.view.season === 2 && M.currentSeason === 2, W.errors.join(" | "));
A("the season's sign-up cutoff is the one the database reads (registration_deadline here)", Date.parse(M.cal(2).signupsClose) === Date.parse(CUT), M.cal(2).signupsClose);
const W2 = model({ signup_deadline_at: "2026-12-11T04:59:00+00:00" });
A("...and signup_deadline_at wins when a season sets it (coalesce(signup_deadline_at, registration_deadline), as is_draft_eligible)",
  Date.parse(W2.M.cal(2).signupsClose) === Date.parse("2026-12-11T04:59:00+00:00"), W2.M.cal(2).signupsClose);

const DK = R("src/s2/js/pages/desk.js");
const campSrc = slice(DK, "  function campLive() {", "  /* the market's read landed (the first read, the pulse after a change");
/* a pool entry as js/market.js's lEntry builds one: the member from the model, the pool's position and games */
const ovrs = { [id(501)]: { ovr: 91, provisional: false }, [id(503)]: { ovr: 84, provisional: true } };
const entry = (k, pos, gp) => { const p = M.player(id(500 + k)); return { pid: id(500 + k), player: p ? Object.assign({}, p, { ovr: ovrs[id(500 + k)] || null }) : null, tag: p ? p.tag : "A player", pos, gp, tonight: {} }; };
const POOL = [entry(1, "C", 4), entry(2, "LD", 0), entry(3, "G", 2), entry(4, "RW", 1), entry(5, "LW", 0)];
const mk = { status: { loaded: true, error: null, draftDone: true }, pool: POOL };
const d = vm.createContext({ M, esc: escH, initials: (t) => String(t || "?").slice(0, 2).toUpperCase(), cm: true,
  me() { return { commish: d.cm }; }, stateBox: (k, t, x) => '<div class="empty ' + k + '"><b>' + escH(t) + "</b> " + x + "</div>",   /* S2.empty escapes the title */
  /* v5.97: Camp opens with the open waivers (S2.market.waivers, tools/office-undo-waiver-v597.test.cjs); none here, so the
     list is drawn exactly as v5.60 drew it */
  S2: { market: { status: () => mk.status, pool: () => mk.pool, waivers: () => [], MIN: 750000 }, loading: (t) => '<p class="loading">' + escH(t) + "</p>", sbox: (o) => '<div class="' + o.cls + '" data-key="' + o.key + '" aria-label="' + o.label + '">' + o.html + "</div>" } });
vm.runInContext(campSrc + "\nthis.F = { campLive: campLive, campState: campState, campRows: campRows, campLate: campLate, campRow: campRow, campBody: campBody };", d, { filename: "desk.js (Camp)" });
const F = d.F, byK = (k) => POOL.find((e) => e.pid === id(500 + k));

A("Camp shows the pool for the season being played", F.campLive() === true);
d.M = Object.assign(Object.create(M), { view: Object.assign({}, M.view, { season: 1 }) });
A("...and not for a past season, which keeps its club camp squads", F.campLive() === false);
d.M = M;
A("lateness: weeks before the cutoff is on time", F.campLate(byK(1)) === false);
A("...at the cutoff itself is on time (the database counts created_at > the cutoff as late)", F.campLate(byK(2)) === false);
A("...a microsecond after the cutoff is late (Postgres keeps microseconds; the digits past the millisecond decide a tie)", F.campLate(byK(3)) === true);
A("...a microsecond before is on time", F.campLate(byK(5)) === false);
A("...after the draft is late", F.campLate(byK(4)) === true);
const at = (s) => ({ pid: "x", tag: "X", pos: "C", gp: 0, player: { signup: { at: s } } });
A("...the same instant written with Z, or with whole seconds, reads the same", F.campLate(at("2026-12-12T04:59:00Z")) === false && F.campLate(at("2026-12-12T04:59:01Z")) === true && F.campLate(at("2026-12-12T04:59:00.001+00:00")) === true);
A("...a member the model does not know (no sign-up time) is not known, never guessed", F.campLate({ pid: "y", tag: "A player", pos: "C", gp: 0, player: null }) === null && F.campLate(at("")) === null);
const W3 = model({ registration_deadline: null });
A("...and a season with no cutoff is not known either", W3.errors.length === 0 && W3.M.cal(2).signupsClose == null && W3.M.signupLate("2026-12-14T00:00:00Z", 2) === null, W3.errors.join(" | "));
A("lateness is one definition, M.signupLate (js/model.js), which the Camp list and the draft room both read",
  M.signupLate("2026-12-12T04:59:00.000000+00:00", 2) === false && M.signupLate("2026-12-12T04:59:00.000001+00:00", 2) === true && M.signupLate("2026-12-12T04:58:59.999999+00:00", 2) === false
  && M.signupLate(null, 2) === null && M.signupLate("not a time", 2) === null && M.signupLate("2026-12-14T00:00:00Z", 1) === null
  && DK.includes("  function campLate(e) { return e.player && e.player.signup ? M.signupLate(e.player.signup.at, M.currentSeason) : null; }"));
const W4 = model({ signup_deadline_at: "2026-12-12T04:59:00.0005+00:00" });
A("...read to the microsecond on both sides: a cutoff written with digits past the millisecond (now()) keeps them, so a tie is on time, as created_at <= the cutoff is",
  W4.M.signupLate("2026-12-12T04:59:00.0004+00:00", 2) === false && W4.M.signupLate("2026-12-12T04:59:00.0005+00:00", 2) === false && W4.M.signupLate("2026-12-12T04:59:00.0006+00:00", 2) === true
  && W4.M.signupLate("2026-12-12 04:59:00.0006+00", 2) === true, [W4.M.signupLate("2026-12-12T04:59:00.0004+00:00", 2), W4.M.signupLate("2026-12-12T04:59:00.0005+00:00", 2)].join());
const DRJ = R("src/s2/js/pages/draft.js");
A("...the draft room's late count reads it (the room's own millisecond copy, drCutoff, is gone)", DRJ.includes("      if (M.signupLate(s.at, sn) === true) { late++; return false; }") && !/function drCutoff|drCutoff\(/.test(DRJ));

const rowCm = F.campRow(byK(4), true), rowSt = F.campRow(byK(4), false);
A("a row: the member's name links to their record", rowCm.includes('<a class="title" href="#/desk/person/' + id(504) + '" data-person="' + id(504) + '" data-kbd-item'), rowCm.slice(0, 300));
A("...the row carries data-row, so the scroll box keeps the reader's row across a repaint", rowCm.startsWith('<div class="dk-prow dk-camprow" data-pid="' + id(504) + '" data-row="' + id(504) + '">'));
A("...the exact position they signed up as, in words (Right Wing)", rowCm.includes('<span class="dk-cpos" aria-hidden="true">Right Wing</span>'));
A("...Late with its day in Eastern Time (Dec 13), the chip saying it in words, not color alone", rowCm.includes('<span class="dk-csign" aria-hidden="true"><span class="chip warn">Late</span> Dec 13</span>'));
A("...OVR and GP in their columns", /<span class="num dk-pc" aria-hidden="true">–<\/span><span class="num dk-pc" aria-hidden="true">1<\/span>/.test(rowCm), rowCm);
A("...the sub line a screen reader hears says it all in words (the columns are hidden from it)", rowCm.includes('<span class="sub">Right Wing · Late sign-up, Dec 13 · No rating yet · 1 GP</span>'), rowCm);
A("...a rated player's sub line gives the OVR, a provisional one its star", F.campRow(byK(1), true).includes("Center · Signed up on time · OVR 91 · 4 GP") && F.campRow(byK(3), true).includes("Goaltender · Late sign-up, Dec 11 · OVR 84* · 2 GP"),
  F.campRow(byK(3), true));
A("...a commissioner's row has Assign, named for the player", rowCm.includes('<span class="dk-cact"><button type="button" class="btn sm secondary" data-act="camp-assign" data-pid="' + id(504) + '" aria-label="Assign Pool Player 4 to a club">Assign</button></span>'));
A("...a staffer's row has no Assign at all", !rowSt.includes("camp-assign") && !rowSt.includes("dk-cact") && rowSt === rowCm.replace(/<span class="dk-cact">[\s\S]*?<\/span><\/div>$/, "</div>"));
const odd = F.campRow({ pid: "p\"1", tag: "<img src=x onerror=alert(1)>", pos: "C", gp: 0, player: null }, true);
A("...member text is escaped wherever it lands (the name, the title, the label, the ids)", !/<img/.test(odd) && odd.includes("&lt;img src=x onerror=alert(1)&gt;") && odd.includes('data-pid="p&quot;1"'), odd);
A("...an unknown member's row says Not known and Sign-up time not known", odd.includes('<span class="dk-csign" aria-hidden="true">Not known</span>') && odd.includes("Sign-up time not known"));

const body = F.campBody("");
A("the list: headings Member, Position, Sign-up, OVR and GP, hidden from screen readers (each row says them)",
  body.includes('<div class="dk-phead" aria-hidden="true"><span></span><span>Member</span><span class="dk-cpos">Position</span><span class="dk-csign">Sign-up</span><span class="dk-pc">OVR</span><span class="dk-pc">GP</span><span></span></div>'), body.slice(0, 400));
A("...one row per pool player, in the pool's order", count(body, 'class="dk-prow dk-camprow"') === 5 && body.indexOf(id(501)) < body.indexOf(id(505)));
A("...the count caption: how many, how many late, the cutoff in Eastern Time, what * and GP mean",
  body.includes("5 of 5 in the training camp pool, 2 of them late sign-ups. Late: signed up after the sign-up cutoff, Fri, Dec 11, 11:59 PM ET. OVR with * is provisional (under 6 games at that position). GP counts this season's regular-season games."), body.slice(body.indexOf('id="dkPCount"')));
A("...and for a commissioner what Assign does, at the league minimum", body.includes("Assign puts the player on a club at $750K, the league minimum, to the end of the season (Rule S2.4).") && body.includes('class="card pad-0 dk-camp dk-camp-cm"'));
d.cm = false;
const bodySt = F.campBody("");
A("a staffer sees the same list without Assign, and is told only a commissioner assigns", !bodySt.includes("camp-assign") && bodySt.includes("Only a commissioner can assign a player to a club (Rule S2.4).") && bodySt.includes('class="card pad-0 dk-camp"') && !bodySt.includes("dk-camp-cm"));
d.cm = true;
A("search: by position in words or its code, and by gamertag", same(F.campRows("left def").map((e) => e.pid), [id(502)]) && same(F.campRows("rw").map((e) => e.pid), [id(504)]) && same(F.campRows("player 3").map((e) => e.pid), [id(503)]));
A("...the search text in the no-match title is escaped once, not twice (S2.empty escapes a title itself)",
  F.campBody("O'Neil & co").includes("No one matches “O&#39;Neil &amp; co”") && !/&amp;(amp|#39);/.test(F.campBody("O'Neil & co")) && R("src/s2/js/pages/desk.js").includes('stateBox("muted", q ? "No one matches “" + q + "”" : "Nobody here"'));
A("...a search with no match says so, and what search covers", /No one matches “zzz”/.test(F.campBody("zzz")) && F.campBody("zzz").includes("Search covers gamertags and positions.") && F.campBody("zzz").includes("0 of 5 in the training camp pool"));
mk.pool = [];
A("an empty pool says so, never a blank", F.campBody("").includes("Nobody in the pool") && F.campBody("").includes("Every signed-up player is on a roster or on waivers."));
mk.pool = POOL; mk.status = { loaded: false, error: null, draftDone: false };
A("before the pool is read: a caption, not an empty list", F.campState() === "loading" && F.campBody("").includes("Loading the training camp pool") && !F.campBody("").includes("Nobody"));
mk.status = { loaded: true, error: "The league could not be reached.", draftDone: false };
A("a failed read says so, with the error, and that an empty list would not mean an empty pool", F.campState() === "err" && F.campBody("").includes("The training camp pool did not load") && F.campBody("").includes("The league could not be reached.") && F.campBody("").includes("An empty list here would not mean an empty pool."));
mk.status = { loaded: true, error: null, draftDone: false };
A("before the draft: no pool yet, said as such", F.campState() === "predraft" && F.campBody("").includes("No pool before the draft"));
mk.status = { loaded: true, error: null, draftDone: true };

console.log("\n2. The assign door, the sheet, the cutoff and the styles");
const MK = R("src/s2/js/market.js");
const assignSrc = slice(MK, "  function lAssign(pid, code) {", "\n  }\n") + "\n  }\n";
const calls = [];
const m = vm.createContext({ ROSTER: ["rosters"], idOf: (c) => ({ BOS: id(100) })[c] || null, rowOf: (p) => (p === id(504) ? { profile_id: p } : null),
  no: (code, text) => Promise.resolve({ ok: false, problems: [{ code, text }] }), dbAct: (rpc, args, sections) => { calls.push({ rpc, args, sections }); return Promise.resolve({ ok: true, data: { ok: true } }); } });
vm.runInContext(assignSrc + "\nthis.lAssign = lAssign;", m, { filename: "market.js (assign)" });
(async () => {
  const r1 = await m.lAssign(id(504), "XXX"), r2 = await m.lAssign(id(599), "BOS"), r3 = await m.lAssign(id(504), "BOS");
  A("S2.market.assign: no club, no call, and the page is told to choose one", !r1.ok && r1.problems[0].text === "Choose the club." && calls.length <= 1);
  A("...a player no longer in the pool is told so before any call", !r2.ok && r2.problems[0].text === "That player is no longer in the training camp pool.");
  A("...otherwise one call to office_assign_player with the player and the club's id, the rosters read again after it",
    r3.ok && calls.length === 1 && same(calls[0], { rpc: "office_assign_player", args: { p_profile: id(504), p_team: id(100) }, sections: ["rosters"] }), JSON.stringify(calls));
  A("...exported as S2.market.assign beside the market's other doors", MK.includes("    assign: lAssign,   /* v5.60: the office's assignment from the pool (Rule S2.4) */"));
  A("the desk asks the market (and so the database) for the pool, and Camp, its chip and its search read it",
    DK.includes('    if (f === "camp" && campLive()) return campBody(q);') && DK.includes("    if (campLive()) S2.market.ensure();")
    && DK.includes('k === "camp" && campLive() ? (campState() === "ok" ? S2.market.pool().length : null)') && DK.includes('f === "camp" && campLive() ? "Search by gamertag or position"'));
  A("...repainted in place when the market's read lands (never a page reset)", DK.includes('document.addEventListener("s2:market", function (e) { if (e.detail && e.detail.type === "load") campRepaint(); });')
    && slice(DK, "  function campRepaint() {", "  function campLand(").includes('l.outerHTML = peopleBody("camp", st.pq);') && !slice(DK, "  function campRepaint() {", "  function campLand(").includes("router("));
  const sheet = slice(DK, "  function campAssign(pid, btn) {", "  /* v5.36 (commissioner, 2026-12-11");
  A("the Assign sheet: a commissioner's alone, from the click the row's button sends", sheet.indexOf("    if (!me().commish) return;") === sheet.indexOf("{") + 2 && DK.includes('case "camp-assign": campAssign(t.dataset.pid, t); break;'));
  A("...clubs that are full or short of cap room for the salary cannot be chosen, and say why",
    sheet.includes('cs.freeSpots < 1 ? "Roster full (" + (cs.active.total + led) + " of " + cs.limit + (led ? ", counting the " + (led === 1 ? "bid" : led + " bids") + " it leads tonight" : "") + ")."')
    && sheet.includes("led = cs && cs.leading ? cs.leading.length : 0") && sheet.includes('cs.freeRoom < price ? "Only " + M.money(cs.freeRoom) + " of cap room, short of the " + M.money(price) + " salary."') && sheet.includes('(why ? " disabled" : "")'));
  A("...says what the assignment does: the league minimum, to the end of the season, the signed-up position, who is told (Rule S2.4)",
    sheet.includes('" joins the club chosen at " + M.money(price) + ", the league minimum, on a contract to the end of the season. Their roster position is the one they signed up for: " + pos + ". The club and the player are told, and the move is listed with the league\'s transactions (Rule S2.4)."'));
  A("...warns of tonight's request it closes, and of a running suspension", sheet.includes("Assigning closes it before the game starts: they come off that club's lineup for it, and the club and the player are told.") && sheet.includes(' is suspended, and the suspension stays in force on the club.'));
  A("...writes through S2.market.assign and keeps a refusal in the sheet in the database's words", sheet.includes("return S2.market.assign(pid, x.club).then(function (r) {") && sheet.includes('if (!r.ok) throw new Error((r.problems[0] && r.problems[0].text) || "The league did not take that. Try again.");'));
  A("...and says it landed only on the database's confirmation of this player's new spot (fail loud)", sheet.includes("if (!d || !d.ok || d.profile_id !== pid || !d.spot_id) {") && sheet.includes('"The league did not confirm the assignment. Reload the page to see the rosters."'));
  A("...the press names the club chosen, and names it again after a refusal (a club checked while the write was out)",
    sheet.includes('if (r && b && b.getAttribute("aria-busy") !== "true") b.textContent = "Assign to the " + (t ? t.name : r.value);')
    && sheet.includes('el.addEventListener("change", function (ev) { if (ev.target.name === "dkCampClub") campOkLabel(el); });') && sheet.includes("failed: function (e, el) { campOkLabel(el); },"));
  A("...a success that lands after the sheet was closed early never moves focus: only an owed repaint lands it, in the list it was in",
    sheet.includes("if (campOwed) campRepaint();\n      },") && !/campLand\(|document\.body/.test(sheet));
  /* the list's repaint under a sheet (review of v5.60), and writeSheet's close and late refusal */
  const rp = slice(DK, "  var campOwed = false, campOweT = 0;", "  function campLand(pid, at, onBtn) {"), ws = slice(DK, "  function writeSheet(o) {", "    return sh;");
  A("the Camp list never repaints under an open sheet: it is owed, and repaints once nothing is open (the close, else a check each second)",
    rp.includes("if (S2.layer.top()) { campOwe(); return; }") && rp.includes("if (!campOweT) campOweT = setInterval(function () { if (S2.layer.top()) return; clearInterval(campOweT); campOweT = 0; if (campOwed) campRepaint(); }, 1000);")
    && sheet.includes("onClose: function () { if (campOwed) campRepaint(); },"));
  A("...focus on the scroll box itself stays on the new box, made a Tab stop first", rp.includes('onBox = had && a.hasAttribute("data-sbox")')
    && rp.includes('if (onBox) { var b = $("#dkPList [data-sbox]"); if (b) { if (!b.hasAttribute("tabindex")) b.setAttribute("tabindex", "0"); b.focus({ preventScroll: true }); return; } }'));
  A("writeSheet says when its sheet has gone, landed only after a confirmed write, and says a refusal that lands after its sheet closed in a toast",
    ws.includes("onClose: function () { if (o.onClose) o.onClose(landed); },") && ws.includes("busyBtn(okb, false); landed = true; s.close();")
    && ws.includes("var top = S2.layer.top(), shown = !!(top && top.el === s.el), msg = e.message || String(e);") && ws.includes('if (!shown) S2.toast(msg, "err");'));
  A("the model's cutoff is signup_deadline_at, else registration_deadline", R("src/s2/js/model.js").includes("signupsClose: iso(row.signup_deadline_at || row.registration_deadline), draft: iso(row.draft_at),"));
  const css = R("src/s2/css/desk.css");
  A("the dimmed look of a club that cannot be chosen is the Assign sheet's alone (the Stats manager's choices keep theirs)",
    css.includes(".dk-campclubs .dk-radio:has(input:disabled) { opacity: .62; cursor: default; }") && !/(^|\n)\.dk-radio:has\(input:disabled\)/.test(css));
  const TB = R("src/s2/js/pages/tradebuild.js");
  A("the trade builder names the ways a pool player joins a club (Rules S2.4 and S2.6), with no waiver claim among them",
    TB.includes("In Season 2 a pool player joins a roster through Saturday bidding (Rule S2.6), a draw or a commissioner's assignment (Rule S2.4), never a trade.") && !TB.includes("only through a waiver claim or Saturday bidding"));
  /* one cutoff on every screen: the season calendar, the Control Center's step and editor (second review of v5.60) */
  const MJ = R("src/s2/js/model.js"), CJ = R("src/s2/js/pages/control.js");
  A("the season calendar's Sign-ups close and the Control Center's step read the cutoff the database reads",
    MJ.includes('.map((c) => [c[0], c[1], c[0] === "registration_deadline" ? s.signup_deadline_at || s.registration_deadline : s[c[0]]])')
    && MJ.includes('(SC.signupsClose ? M.etFull(SC.signupsClose) + ", 11:59 PM ET" : "a date to be set")'));
  /* the season editor's Save, as written (control.js seasonChanges), run on rows the database can hold */
  const ed = vm.createContext({ Intl, Date, String, Object, TZ: "America/New_York" });
  vm.runInContext(slice(CJ, "  function seasonDate(row, k) {", "  var SEASON_MONEY = [") + slice(CJ, "  function etLocal(iso) {", "  function seasonSheet(root, isNew) {"), ed, { filename: "control.js (season editor)" });
  const SEC = "2026-12-12T04:59:59.5+00:00", MIN = "2026-12-12T04:59:00.000Z";   /* 11:59:59.5 PM ET, and the minute its field shows */
  const row = { registration_deadline: SEC, signup_deadline_at: SEC, draft_at: "2026-12-13T02:00:30+00:00", weeks: 6, name: "Season 2" };
  const form = (o) => Object.assign({ name: "Season 2", registration_deadline: MIN, signup_deadline_at: MIN, draft_at: "2026-12-13T02:00:00.000Z", weeks: 6 }, o || {});
  A("the season editor's Save leaves a date alone when its field was left alone, even stored with seconds and digits past them (shown to the minute)",
    same(ed.seasonChanges(form({ weeks: 7 }), row), { weeks: 7 }) && ed.etLocal(SEC) === "2026-12-11T23:59", JSON.stringify(ed.seasonChanges(form({ weeks: 7 }), row)));
  const moved = "2026-12-12T03:00:00.000Z";
  A("...and sends both cutoff columns when the Sign-ups close field changed, compared with what it showed, or neither",
    same(ed.seasonChanges(form({ registration_deadline: moved, signup_deadline_at: moved }), row), { registration_deadline: moved, signup_deadline_at: moved })
    && same(ed.seasonChanges(form(), { registration_deadline: "2026-12-10T04:59:00+00:00", signup_deadline_at: SEC, draft_at: row.draft_at, weeks: 6, name: "Season 2" }), {})
    && same(ed.seasonChanges(form({ registration_deadline: null, signup_deadline_at: null }), row), { registration_deadline: null, signup_deadline_at: null }),
    JSON.stringify(ed.seasonChanges(form({ registration_deadline: moved, signup_deadline_at: moved }), row)));
  const W5 = model({ registration_deadline: null, signup_deadline_at: CUT });
  A("...so a season with signup_deadline_at alone names its date, never undefined", W5.errors.length === 0
    && /sign-ups close [A-Z][a-z]+, [A-Z][a-z]+ \d+, 2026, 11:59 PM ET, and later sign-ups join the training camp pool/i.test(JSON.stringify((W5.M.control.setup || []).filter((x) => x.key === "signups")[0] || {}))
    && !/undefined/.test(JSON.stringify((W5.M.control.setup || []).filter((x) => x.key === "signups")[0] || {})), JSON.stringify((W5.M.control.setup || []).filter((x) => x.key === "signups")[0] || W5.errors));
  A("the Season 2 season editor shows that cutoff and writes both columns, as the classic season form does",
    CJ.includes('function seasonDate(row, k) { return k === "registration_deadline" ? row.signup_deadline_at || row.registration_deadline : row[k]; }')
    && CJ.includes('etLocal(seasonDate(s, d[0]))') && CJ.includes("rec.signup_deadline_at = rec.registration_deadline;") && CJ.includes("kv(SEASON_DATES.filter(function (d) { return seasonDate(sr0, d[0]); })")
    && R("src/live/part_live.js").includes('signup_deadline_at:iso("ssRegDl")'));
  A("the styles: the columns from 700px (Position, Sign-up, OVR, GP, and Assign for a commissioner), folded into the sub line below",
    css.includes("grid-template-columns: 36px minmax(0, 1fr) 112px 104px 48px 44px;") && css.includes("grid-template-columns: 36px minmax(0, 1fr) 112px 104px 48px 44px 88px;")
    && /\.dk-camprow \.sub \{[^}]*white-space: normal;/.test(css), (css.match(/grid-template-columns: 36px minmax\(0, 1fr\) 112px[^;]*;/g) || []).join(" | "));
  A("...the name's link covers the row, Assign sits above it, and the row shows the keyboard's focus",
    /\.dk-camprow \.title::after \{[^}]*inset: 0;/.test(css) && /\.dk-cact \{[^}]*z-index: 1;/.test(css) && css.includes(".dk-camprow:has(.title:focus-visible)"));
  A("the browser suite for the list and the sheet is in place (node tools/ui/run.cjs deskcamp)", fs.existsSync(path.join(root, "tools/ui/deskcamp.test.cjs")));

  console.log("\n3. The database record, its rehearsal and the grant audit");
  const sql = R("sql/2026-12-16-office-assign-player-v560.sql"), reh = R("sql/2026-12-16-office-assign-player-v560.rehearsal.sql");
  const head = sql.slice(0, sql.indexOf("\ndo $pre$")).replace(/\n-- ?/g, " ").replace(/\s+/g, " ");
  const fn = slice(sql, "create function public.office_assign_player(p_profile uuid, p_team uuid)", "end $function$;");
  A("the door: a DEFINER with an empty search_path, refusing anyone but a commissioner first, in words (42501)",
    /returns jsonb\nlanguage plpgsql\nsecurity definer\nset search_path to ''\nas \$function\$/.test(fn) && fn.indexOf("if not public.is_commissioner() then") > 0
    && fn.indexOf("if not public.is_commissioner() then") < fn.indexOf("public._market_ctx(p_team, 'freeagents')") && fn.includes("raise exception 'Only a commissioner can assign a player from the training camp pool.' using errcode = '42501';"));
  A("...under the club's lock it reads the pool (market_pool, the one definition), the roster room, the cap room and the minimums",
    fn.indexOf("perform public._market_club_lock(p_team);") > 0 && fn.indexOf("perform public._market_club_lock(p_team);") < fn.indexOf("from public.market_pool(v_season) mp")
    && fn.indexOf("perform public._market_club_lock(p_team);") < fn.indexOf("v_st := public.market_club_state(p_team);") && fn.includes("public._market_min_blocked(v_season, p_team, v_mp.pos_group)"));
  A("...refuses a player up for bidding tonight and a member out of the league Discord, in words (Rule S2.4)",
    fn.includes("if exists (select 1 from public.market_lots ml where ml.season_id = v_season and ml.profile_id = p_profile and ml.state in ('open', 'running')) then")
    && fn.includes("raise exception '% is up for bidding tonight. Assign them after their bidding closes.', v_name") && fn.includes("hint = 'in_bidding'")
    && fn.includes("if exists (select 1 from public.profiles p where p.id = p_profile and p.in_guild is false") && fn.includes("and not exists (select 1 from public.guild_members g where g.profile_id = p.id and g.present)) then")
    && fn.includes("hint = 'not_in_guild'"));
  A("...places the player at the season's opening bid, at their sign-up position, on the active roster, and marks the sign-up assigned",
    fn.includes("values (v_season, p_team, p_profile, v_jersey, v_mp.position, v_price, 'assigned', 'pro')") && fn.includes("update public.season_registrations set status = 'assigned' where season_id = v_season and profile_id = p_profile;"));
  A("...fails loud when the sign-up is not marked, and lists, tells and records the move", fn.includes("if v_n <> 1 then raise exception") && fn.includes("insert into public.transactions (season_id, type, description)")
    && fn.includes("perform public._market_dm(p_profile,") && fn.includes("perform public.log_admin_action('office_assign_player', 'roster_spot', v_spot::text,"));
  const handlers = sql.match(/exception\s+when\s+[^\n]*/gi) || [];
  A("the record holds one exception handler, for the race on the player's roster key, and it raises whatever else it catches",
    same(handlers, ["exception when unique_violation then"]) && /exception when unique_violation then\n\s+get stacked diagnostics v_con = constraint_name;\n\s+if v_con = 'roster_spots_season_id_profile_id_key' then\n[\s\S]{0,220}?end if;\n\s+raise;\n\s+end;/.test(fn), JSON.stringify(handlers));
  A("...grants: authenticated and the service role only (revoked from public and anon)",
    sql.includes("revoke all on function public.office_assign_player(uuid, uuid) from public, anon, authenticated;\ngrant execute on function public.office_assign_player(uuid, uuid) to authenticated, service_role;"));
  A("the club's notice is patched on the full anchor, which must match once", sql.includes("v_old text := $o$  if new.origin in ('waiver_claim', 'market_bid', 'market_placed') then$o$;")
    && sql.includes("if n <> 1 then raise exception 'v5.60 office assign: the notify_roster_add anchor matched % times', n; end if;") && sql.includes("v_title := 'Assigned by the league office: ' || v_name || ' (' || v_pos || ')';"));
  A("...and the record ends in self-checks (DEFINER, grants, the commissioner first, the lock, the notice, its trigger)",
    sql.includes("do $chk$") && sql.includes("raise exception 'v5.60 check: office_assign_player''s grants (authenticated and service_role only)';") && sql.includes("raise exception 'v5.60 check: notify_roster_add''s trigger is missing or disabled';"));
  A("the header records the rehearsal, the migration applied and the audit's zero rows",
    head.includes("REHEARSAL (2026-12-16, main session, one transaction on the live database, rolled back by a closing raise;") && head.includes("Applied as migration v560_office_assign_player") && head.includes("tools/sql/grant-audit.sql returned zero rows"));
  A("...and the pass after the deadline: the movement lock forced on, the commissioner's assignment still made (Rule S2.4)",
    head.includes("T8 (run after the record was applied") && head.includes("moves_locked false before, true after); C assigned P to the Bruins: ok")
    && reh.includes("--     update public.seasons set moves_lock_override = 'locked' where id = s;") && reh.includes("It raised \"T8 (rolled back): moves_locked before f after t; result {\"ok\": true,"));
  A("...and the three refusals the first pass did not reach, rehearsed on the live door: out of the Discord, up for bidding, the minimums (T9)",
    head.includes("T9 (run after the record was applied") && head.includes("refused, 23514, hint not_in_guild") && head.includes("refused, hint in_bidding") && head.includes("refused, hint minimums")
    && reh.includes("--       update public.profiles set in_guild = false where id = p2;") && reh.includes("--       insert into public.market_lots (night_id, season_id, profile_id, position, ord, gp_at_open)")
    && reh.includes("--       update public.roster_spots set position = 'D' where id = fs[1];")
    && reh.includes("-- It raised \"T9 (rolled back): {\"t9a\": \"refused\", \"t9b\": \"refused\", \"t9c\": \"refused\", \"t9b_lot\": \"open\", \"t9a_hint\":\n-- \"not_in_guild\", \"t9b_hint\": \"in_bidding\", \"t9c_hint\": \"minimums\","));
  A("the record's words keep the house rules: no dashes, no spaced hyphens", !DASHES.test(sql) && !/ - /.test(head));
  const car = (reh.match(/-- >>> record\n([\s\S]*?)-- <<< record/) || [])[1] || "";
  A("the rehearsal carries the record from do $pre$ on, byte for byte", !!car && car === sql.slice(sql.indexOf("do $pre$")), car.length + " vs " + sql.slice(sql.indexOf("do $pre$")).length);
  const rh = reh.replace(car, "").match(/exception\s+when\s+[^\n]*/gi) || [];
  A("...a pass undoes itself only by SQLSTATE ZZ001 and an expected refusal is caught only by its own code (42501, 23514)",
    rh.length >= 3 && rh.every((h) => /^exception when sqlstate '(ZZ001|42501|23514)' then/.test(h)), JSON.stringify(rh));
  A("...and it ends in an uncaught raise, so the whole call rolls back", /raise exception 'REHEARSAL OK \(rolled back\): A %', a;\nend \$end\$;\s*$/.test(reh) && !/\bcommit\b/i.test(reh.replace(car, "")));
  const cr = require(path.join(root, "tools/sql/client-rpcs.cjs")), audit = R("tools/sql/grant-audit.sql");
  A("the audit's client list reads the market's write door, dbAct(\"x\"), so its doors are checked for EXECUTE (check 4b)",
    R("tools/sql/client-rpcs.cjs").includes("/dbAct\\(\\s*[\"']([a-z_0-9]+)[\"']/g") && cr.calls(root).s2.indexOf("office_assign_player") >= 0 && cr.listed(audit).all.indexOf("office_assign_player") >= 0);
  A("...every door the market calls through dbAct is listed (market_bid, market_claim, the pool requests, the boards)",
    ["market_bid", "market_claim", "market_pool_request", "market_pool_answer", "market_waiver_pass", "save_market_board", "office_assign_player"].every((x) => cr.listed(audit).all.indexOf(x) >= 0));

  console.log("\n4. The rulebook and the changelog");
  const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
  vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
  const rb = ctx.CG.CONTENT.rulebook;
  const secOf = (sid) => ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((x) => x.id === sid) || { paragraphs: [] };
  const s = (sid) => secOf(sid).paragraphs.join(" ");
  const POWER = "A commissioner may assign a player in the training camp pool (Rule S2.5) to a club at any time during Season 2, including after the movement deadline (Rule 2.4). The player joins the club at the league minimum salary, $750,000, on a contract to the end of the season, at the position for which the player registered.";
  A("Rule S2.4 (rendered, basic format): a commissioner may assign a pool player to a club, at any time, at the league minimum, at the registered position", count(s("S2.4"), POWER) === 1);
  A("...refused when the roster is full, over the cap or short of the minimums, counting the bids the club leads, or while the player is up for bidding or out of the Discord",
    s("S2.4").includes("An assignment is refused when the club's roster is full, when the salary would take the club over the salary cap, or when it would leave the club unable to meet the minimums of this rule, in each case counting any player the club is leading for in a bidding event then under way (Rule S2.6). It is refused as well while the player is up for bidding (Rule S2.6) and while the player is not a member of the league Discord.")
    && s("S2.4").includes("Only a commissioner may make an assignment. The club and the player are notified, and the assignment is published with the league's transactions."));
  A("...a paragraph of its own after the draw's, which is unchanged", secOf("S2.4").paragraphs.length === 2 && secOf("S2.4").paragraphs[1].indexOf(POWER) === 0 && /No draw is made after the movement deadline \(Rule 2\.4\)\.$/.test(secOf("S2.4").paragraphs[0]));
  A("Rule S2.3 names it among the only ways the league office places a player, keeping no placement as depth",
    s("S2.3").includes("Apart from that assignment, and the draw and a commissioner's assignment under Rule S2.4, the league office places no player on a club: there is no placement as depth, and a player who registers after the cutoff joins the training camp pool (Rule S2.5)."));
  A("Rule S2.5 lists it among the ways a player joins a club, and keeps its three paragraphs",
    s("S2.5").includes("a player joins a club only by the draft, the assignment for a skipped selection (Rule S2.3), a waiver claim, a bidding event (Rule S2.6), a trade, or a draw or a commissioner's assignment under Rule S2.4.") && secOf("S2.5").paragraphs.length === 3);
  A("Rule 2.2 points to it from the training camp pool", s("2.2").includes("players without a club form the training camp pool (Rule S2.5), from which a commissioner may assign a player to a club (Rule S2.4)."));
  A("no stale sentence survives (the draw alone as the office's one placement)", !s("S2.3").includes("Apart from that assignment and the draw of Rule S2.4,") && !s("S2.5").includes("a trade, or a draw under Rule S2.4."));
  A("the changed sections keep the house rules: no dashes, neutral pronouns", ["S2.3", "S2.4", "S2.5", "2.2"].every((x) => !DASHES.test(s(x)) && !/\b(he|his|him|she|her)\b/.test(s(x))));
  const S2RB = R("src/s2/js/rulebook.js");
  A("the Season 2 site's copy of the book carries the new paragraph and the amended sentences (src/s2/js/rulebook.js)",
    count(S2RB, POWER) === 1 && S2RB.includes("or a draw or a commissioner's assignment under Rule S2.4.") && S2RB.includes("from which a commissioner may assign a player to a club (Rule S2.4).") && !S2RB.includes("Apart from that assignment and the draw of Rule S2.4,"));
  const log = (rb.changelog || []).find((x) => x.version === "5.60"), logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
  A("the changelog has a 5.60 entry dated 2026-12-16, its keys in the order the build reads", !!log && log.dateIso === "2026-12-16" && same(Object.keys(log), ["version", "dateIso", "summary", "items"]), JSON.stringify(log && Object.keys(log)));
  A("...it says what changed: the Camp list, late sign-ups, position, OVR and GP, the commissioner's Assign, Rule S2.4",
    /Camp/.test(logT) && /late sign-up/i.test(logT) && /position/.test(logT) && /OVR/.test(logT) && /games played|GP/.test(logT) && /commissioner/i.test(logT) && /Assign/.test(logT) && /Rule S2\.4/.test(logT), logT);
  A("...and keeps the house rules: no dashes, no spaced hyphens", !!log && !DASHES.test(logT) && !/ - /.test(logT));

  console.log("\n" + pass + " passed, " + fail + " failed");
  if (fail) process.exit(1);
})().catch((e) => { console.log("FAIL the test itself threw: " + (e && e.stack || e)); process.exit(1); });
