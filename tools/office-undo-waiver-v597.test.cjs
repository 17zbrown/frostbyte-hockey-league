/* v5.97 (2026-12-19): a commissioner undoes an open waiver from the Staff Desk, in one click.
   Commissioner, 2026-12-19: "[A member] was accidentally placed on waivers, can you reverse that?" The main session put the
   player back by hand; asked whether to build a commissioner "Undo waiver" button on the Staff Desk so the next one is one
   click, the commissioner answered "Build it". Staff Desk, People, Camp now opens with the season's open waivers, and a
   commissioner's row ends in Undo waiver (public.office_undo_waiver, through the put-back Undo removal uses).
   1. Runs desk.js's waiver rows and its Undo waiver sheet as written, sliced, on the site's model of a made-up Season 2
      league (no member names: the repo is public): the rows for a commissioner and for a staffer, the sub line, the first
      turn not yet open, the search, member text escaped, the sheet's words, the door's answer (landed, refused,
      unconfirmed), an answer after a change of member, a waiver no longer open, and where focus lands after a repaint.
   2. Runs market.js's undoWaiver and camp.js's words for an undone waiver as written, and pins the wiring and the CSS.
   3. Pins the database record (sql/2026-12-19-office-undo-waiver-v597.sql), its bodies as read back live, its rehearsal,
      carried byte for byte, and the grant audit's list of the doors the site calls.
   4. Pins Rule S2.5 in the rendered book and in the Season 2 site's copy, and the changelog entry, found by its version. */
const fs = require("fs"), path = require("path"), vm = require("vm"), crypto = require("crypto");
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + more + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const md5 = (s) => crypto.createHash("md5").update(s, "utf8").digest("hex");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const id = (k) => "00000000-0000-4000-8000-" + String(k).padStart(12, "0");
const slice = (src, from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i + 1); if (i < 0 || j < 0 || src.indexOf(from, i + 1) >= 0) throw new Error("slice anchors not found once: " + from + " / " + to); return src.slice(i, j); };
/* a top-level function of a page file, whole: from its head to the first line that closes at its own indent */
const fn = (src, head) => { const i = src.indexOf(head), j = src.indexOf("\n  }\n", i); if (i < 0 || j < 0 || src.indexOf(head, i + 1) >= 0) throw new Error("function not found once: " + head); return src.slice(i, j + 4); };
const escH = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const VERSION = "5.97", DATE = "2026-12-19";

/* the model as the site builds it, on a made-up Season 2 league: the Bruins and the Islanders */
function model() {
  const teams = ["BOS", "NYI"].map((c, i) => ({ id: id(100 + i), code: c, city: c === "BOS" ? "Boston" : "New York", name: c === "BOS" ? "Bruins" : "Islanders", division: null, color: "#123456", color2: "#654321",
    logo_url: null, founded_season: 1, seasons: [{ n: 2, division: null }], gm_profile_id: null }));
  const S2row = { id: id(2), number: 2, name: "Season 2", status: "active", format: "basic", weeks: 6, nights_per_week: 3, night_slots: "21:00,21:35,22:10", trade_deadline_week: 4, roster_max: 15,
    salary_cap: 32000000, draft_rounds: 13, playoff_min_gp: 6, skip_holidays: [], playoff_field: 4, quota_min: { F: 6, D: 4, G: 1 }, starts_at: "2026-12-17T02:00:00+00:00", draft_at: "2026-12-13T02:00:00+00:00",
    owner_app_deadline: "2026-11-29T04:59:00+00:00", registration_deadline: "2026-12-12T04:59:00+00:00" };
  const spot = (k, team, pos, salary, num) => ({ id: id(900 + k), team, squad: "pro", origin: "drafted", salary, status: "active", team_id: team === "BOS" ? id(100) : id(101), on_block: false, position: pos,
    created_at: "2026-12-13T03:00:00Z", profile_id: id(500 + k), jersey_number: num });
  const su = (k, pos) => ({ id: id(700 + k), profile_id: id(500 + k), gamertag: "Skater " + k, status: "assigned", position: pos, created_at: "2026-11-01T00:00:00Z", waived_at: null });
  const body = { generated: "2026-12-19T20:00:00Z", source: "live", season: 2, site_season: 2, pulse: null,
    sections: ["league", "teams", "seasons", "config", "games", "box", "pct", "rosters", "ratings", "people", "career", "honors", "tenures", "signups", "suspensions", "draft"],
    league: { leagues: [{ code: "CGHL", name: "CGHL", sort_order: 1 }], divisions: [] }, teams, seasons: [S2row], config: {}, games: [], box: { cols: [], byGame: {} }, pct: { min_gp: 6 },
    rosters: { spots: [spot(0, "BOS", "C", 1000000, 11), spot(10, "NYI", "C", 750000, 9)], contracts: [] },
    ratings: [], career: {}, honors: [], tenures: [], suspensions: [], draft: {},
    people: [0, 3, 4, 10].map((k) => ({ id: id(500 + k), gamertag: "Skater " + k, display_name: null, role: "player" })),
    signups: [su(0, "C"), su(3, "RD"), su(4, "G"), su(10, "C")] };
  const ctx = { console: { log() {}, warn() {}, error: (...a) => ctx.errors.push(a.join(" ")) }, errors: [], Intl, Date, Math, Object, Array, String, Number, JSON, Set, Map };
  ctx.window = ctx; vm.createContext(ctx);
  ctx.S2 = { data: { source: "live", body, archive: null } };
  vm.runInContext(slice(R("src/s2/js/core.js"), "  S2.us = function (s) {", "  S2.plural = function"), ctx, { filename: "core.js (S2.us)" });
  vm.runInContext(R("src/s2/js/cg-engine.js"), ctx, { filename: "cg-engine.js" });
  vm.runInContext(R("src/s2/js/model.js"), ctx, { filename: "model.js" });
  return { M: ctx.S2.M, errors: ctx.errors };
}

(async () => {
  console.log("1. The open waivers on Camp, as desk.js draws them");
  const W = model(), M = W.M;
  A("the model builds the made-up league without an error, the season being played on view", W.errors.length === 0 && M.view.season === 2 && M.currentSeason === 2, W.errors.join(" | "));
  A("...and the words the rows use: the clubs in full, the position's name, the money and the Eastern time",
    M.team("BOS").full === "Boston Bruins" && M.team("NYI").name === "Islanders" && M.posName("RD") === "Right Defense" && M.money(2500000) === "$2.50M" && /ET$/.test(M.etDateTime(Date.parse("2026-12-19T22:00:00Z")) || ""),
    [M.money(2500000), M.etDateTime(Date.parse("2026-12-19T22:00:00Z"))].join(" | "));

  const DK = R("src/s2/js/pages/desk.js");
  const toasts = [], says = [], sheets = [], repaints = [], recounts = [], calls = [], landed = [], campLands = [];
  const mk = { list: [], answer: null };
  /* the Camp list's rows, for the focus tests: each { wid, btn, link } */
  let rows = [];
  const $ = (sel, scope) => {
    const m = /^#dkPList \.dk-wvrow\[data-wid="([^"]*)"\]$/.exec(sel);
    if (m) return rows.filter((r) => r.wid === m[1])[0] || null;
    if (sel === '[data-act="waiver-undo"]') return scope ? scope.btn : null;
    if (sel === "[data-person]") return scope ? scope.link : null;
    throw new Error("unexpected selector " + sel);
  };
  const d = vm.createContext({ M, esc: escH, initials: (t) => String(t || "?").slice(0, 2).toUpperCase(), cm: true, live: true, campOwed: false,
    me() { return { commish: d.cm }; }, campLive: () => d.live, LV: {}, lvNow: () => d.LV,
    writeSheet: (o) => { sheets.push(o); return { el: null }; }, pSay: (t) => says.push(t), pfRecount: (k) => recounts.push(k), campRepaint: () => repaints.push(1),
    $, $$: (sel) => { if (sel !== "#dkPList .dk-wvrow") throw new Error("unexpected list " + sel); return rows.slice(); }, landOn: (x) => landed.push(x),
    campLand: (pid, at, onBtn) => campLands.push([pid, at, onBtn]),
    S2: { toast: (t, k) => toasts.push([k, t]), market: { waivers: () => mk.list, undoWaiver: (wid) => { calls.push(wid); return Promise.resolve(mk.answer); } } } });
  const teamNameSrc = DK.slice(DK.indexOf("  function teamName(c) {"), DK.indexOf("\n", DK.indexOf("  function teamName(c) {")) + 1);
  vm.runInContext(teamNameSrc + slice(DK, "  function wvRow(w, cm) {", "  function campBody(q) {") + fn(DK, "  function wvLand(wid, at, onUndo) {") + fn(DK, "  function campUndoWaiver(wid) {") +
    "\nthis.F = { wvRow: wvRow, wvGroup: wvGroup, wvLand: wvLand, campUndoWaiver: campUndoWaiver };", d, { filename: "desk.js (Camp waivers)" });
  const F = d.F;

  /* the waivers as S2.market.waivers() gives them (market.js lWireView), soonest to run out first */
  const T0 = Date.parse("2026-12-19T22:00:00Z"), T1 = Date.parse("2026-12-20T03:00:00Z");
  const wv = (k, o) => Object.assign({ id: id(600 + k), pid: id(500 + k), tag: "Skater " + k, from: "BOS", pos: "RD", salary: 2500000, at: T0, until: T0 + 864e5, claimable: true,
    onTurn: "NYI", turnEnds: T1, turnIdx: 1, order: ["NYI"] }, o || {});
  const sub3 = "Waived by the Boston Bruins, " + M.etDateTime(T0) + " · Right Defense · $2.50M · On turn: New York Islanders until " + M.etDateTime(T1);
  const r3 = F.wvRow(wv(3), true);
  A("a waiver's row: the People row's shape, keyed by the waiver and the player", r3.startsWith('<div class="dk-prow dk-wvrow" data-wid="' + id(603) + '" data-pid="' + id(503) + '"><span class="avatar">SK</span><span class="dk-pname">'), r3.slice(0, 160));
  A("...the name links to the member's record, as every People row does",
    r3.includes('<a class="title" href="#/desk/person/' + id(503) + '" data-person="' + id(503) + '" data-kbd-item title="Skater 3">Skater 3</a>'));
  A("...the sub line says who waived them and when, the position, the salary, and whose turn it is until when", r3.includes('<span class="sub">' + escH(sub3) + "</span>"), r3);
  A("...and a commissioner's row ends in Undo waiver, named for the player and the club",
    r3.endsWith('<span class="dk-cact"><button type="button" class="btn sm secondary" data-act="waiver-undo" data-wid="' + id(603) + '" aria-label="Undo the waiver of Skater 3 by the Boston Bruins">Undo waiver</button></span></div>'), r3.slice(-260));
  const r3s = F.wvRow(wv(3), false);
  A("a staffer's row is the same row with no button", !r3s.includes("waiver-undo") && !r3s.includes("dk-cact") && r3s.endsWith('</span></span></div>') && r3s.includes('<span class="sub">' + escH(sub3) + "</span>"));
  A("before the first turn opens, the row says so", F.wvRow(wv(4, { onTurn: null, turnEnds: null, turnIdx: 0 }), true).includes(" · $2.50M · The first turn opens in a few seconds</span>"));
  A("...a waiver with no position on file says that, never a blank", F.wvRow(wv(5, { pos: null }), true).includes(" · Position not given · "));
  const odd = F.wvRow(wv(6, { tag: "<img src=x onerror=alert(1)>", id: 'w"1', pid: 'p"1' }), true);
  A("member text is escaped wherever it lands (the name, the title, the label, the ids)", !/<img/.test(odd) && odd.includes("&lt;img src=x onerror=alert(1)&gt;") && odd.includes('data-wid="w&quot;1"')
    && odd.includes('data-pid="p&quot;1"') && odd.includes('aria-label="Undo the waiver of &lt;img'), odd);

  mk.list = [];
  A("no open waiver: no group at all (Camp is the pool, as before)", F.wvGroup("", true) === "");
  mk.list = [wv(3), wv(4, { from: "NYI", pos: "G", salary: 750000, onTurn: "BOS" })];
  const g = F.wvGroup("", true), order = (g.match(/data-wid="([^"]+)"/g) || []).map((x) => x.slice(10, -1));
  A("the group: a labeled group headed On waivers, its rows a keyboard list",
    g.startsWith('<div class="dk-wv" role="group" aria-labelledby="dkWvH"><p class="label-h dk-pad dk-wv-h" id="dkWvH">On waivers</p><div class="dk-prows" data-kbd-list>') && g.endsWith("</div></div>"), g.slice(0, 200));
  A("...one row a waiver, in the market's order (soonest to run out first)", same(order.filter((x, i) => order.indexOf(x) === i), [id(603), id(604)]) && count(g, "dk-wvrow") === 2, JSON.stringify(order));
  A("...a staffer sees the same waivers, with no button", count(F.wvGroup("", false), "dk-wvrow") === 2 && !F.wvGroup("", false).includes("waiver-undo"));
  const hits = (q) => (F.wvGroup(q, true).match(/data-pid="([^"]+)"/g) || []).map((x) => x.slice(10, -1));
  A("search narrows them by gamertag, position, club code or club name, as the People search reads",
    same(hits("skater 3"), [id(503)]) && same(hits("bruins"), [id(503)]) && same(hits("nyi"), [id(504)]) && same(hits("goaltender"), [id(504)]) && same(hits("RD"), [id(503)]) && F.wvGroup("zzz", true) === "",
    JSON.stringify([hits("skater 3"), hits("bruins"), hits("nyi"), hits("goaltender"), hits("RD")]));
  const campBody = slice(DK, "  function campBody(q) {", "  function campOwe() {");
  A("Camp draws the group inside its one card, above the pool, which gets its own heading only when waivers show",
    campBody.includes("late = all.filter(function (e) { return campLate(e) === true; }).length, wv = wvGroup(q, cm);")
    && campBody.includes("'\" id=\"dkPList\">' + wv + (wv ? '<p class=\"label-h dk-pad dk-wv-h\">Training camp pool</p>' : \"\") + '<div class=\"dk-phead\" aria-hidden=\"true\">"));
  A("...and its caption says what Undo waiver does, or that only a commissioner can",
    campBody.includes("(wv ? (cm ? \" Undo waiver puts a player on waivers back on the club that waived them, on the same contract, while no club has claimed them (Rule S2.5).\" : \" Only a commissioner can undo a waiver (Rule S2.5).\") : \"\")"));

  console.log("\n   The Undo waiver sheet and the door's answer");
  mk.list = [wv(3)];
  d.cm = false; F.campUndoWaiver(id(603));
  A("a staffer's press opens nothing: the door is the commissioner's", !sheets.length && !toasts.length && !calls.length);
  d.cm = true; d.live = false; F.campUndoWaiver(id(603));
  A("...nor a commissioner's on a past season's view", !sheets.length && !toasts.length);
  d.live = true;
  F.campUndoWaiver(id(699));
  A("a waiver no longer open opens no sheet: the toast says so and the list is drawn again as it is",
    !sheets.length && same(toasts.pop(), ["err", "That waiver is no longer open. The list now shows the waivers as they are."]) && repaints.pop() === 1);
  F.campUndoWaiver(id(603));
  const o = sheets.pop();
  A("the sheet: titled for the player, its button naming the club the player goes back to, not a danger button",
    !!o && o.title === "Undo the waiver of Skater 3?" && o.ok === "Put back on the Bruins" && o.busy === "Undoing…" && !o.danger, o && JSON.stringify([o.title, o.ok, o.busy, o.danger]));
  A("...it says what happens: the same contract, position and number, the waiver closed and the turn with it, who is told, the transactions, the lineups",
    !!o && o.why === "Skater 3 goes back on the Boston Bruins roster now, on the same contract ($2.50M), at the same position and number, as if the waiver had not been placed. " +
      "The waiver closes, so no club can claim them, and the turn of the New York Islanders ends with it. The club and the player are told, and the move is listed with the league's transactions. " +
      "Any lineup the waiver took them out of is not restored: the club files it again.", o && o.why);
  mk.list = [wv(4, { onTurn: null, turnEnds: null, turnIdx: 0 })];
  F.campUndoWaiver(id(604));
  A("...before the first turn opens, no turn is said to end", sheets.pop().why.includes("The waiver closes, so no club can claim them. The club and the player are told"));
  mk.list = [wv(3)];
  A("the sheet sends the waiver it was opened for", same(o.read(), { wid: id(603) }));
  mk.answer = { ok: false, data: null, problems: [{ code: "no_spot", text: "The Boston Bruins roster is full (15 of 15), so Skater 3 cannot go back on it. A player who joined the club since the waiver may have taken the spot." }] };
  let threw = null; await o.run({ wid: id(603) }).catch((e) => { threw = e; });
  A("...a refusal comes back in the database's words, for the sheet to show", !!threw && threw.message === mk.answer.problems[0].text && calls.pop() === id(603) && !calls.length);
  mk.answer = { ok: false, data: null, problems: [] }; threw = null;
  await o.run({ wid: id(603) }).catch((e) => { threw = e; });
  A("...a refusal with no words still fails loud", !!threw && threw.message === "The league did not take that. Try again." && calls.pop() === id(603));
  const ok = { ok: true, spot_id: id(903), team_id: id(100), profile_id: id(503), position: "RD", salary: 2500000, jersey: 3, stint: "reopened", drawn: null, waiver_id: id(603) };
  mk.answer = { ok: true, data: ok, problems: [] };
  const r1 = await o.run({ wid: id(603) });
  A("...one call to the market's undoWaiver, with the waiver", calls.pop() === id(603) && !calls.length && r1.data === ok);
  toasts.length = 0; says.length = 0; recounts.length = 0; repaints.length = 0;
  for (const bad of [{ profile_id: id(599) }, { waiver_id: id(698) }, { spot_id: null }, { ok: false }]) o.done({ ok: true, data: Object.assign({}, ok, bad) });
  o.done({ ok: true, data: null });
  A("an answer for another player or waiver, with no spot, or not ok, is not taken as the undo: an error toast each time, no screen reader line",
    toasts.length === 5 && toasts.every((t) => t[0] === "err" && t[1] === "The league did not confirm the undo. Reload the page to see the rosters.") && !says.length && !recounts.length, JSON.stringify(toasts));
  toasts.length = 0;
  d.campOwed = true;
  o.done({ ok: true, data: ok });
  A("a confirmed undo: the toast says where they are, on what, wearing which number, that the waiver is closed, and the lineups",
    same(toasts.pop(), ["ok", "Skater 3 is back on the Boston Bruins roster on the same contract, wearing #3. The waiver is closed, so no club can claim them. Any lineup the waiver took them out of is not restored: the club files it again (after the night's lineup lock, only the league office can)."]));
  A("...the screen reader hears it, the Rostered count is redrawn, and the list repaints once its write landed",
    says.pop() === "Skater 3 is back on the Boston Bruins roster." && same(recounts, ["active"]) && repaints.length === 1);
  o.done({ ok: true, data: Object.assign({}, ok, { jersey: null, drawn: "Skater 9" }) });
  A("...a replacement drawn meanwhile is named, and no number is claimed when none came back",
    toasts.pop()[1] === "Skater 3 is back on the Boston Bruins roster on the same contract. The waiver is closed, so no club can claim them. Skater 9, drawn to replace them, stays on the roster. Any lineup the waiver took them out of is not restored: the club files it again (after the night's lineup lock, only the league office can).");
  toasts.length = 0; says.length = 0; repaints.length = 0;
  d.LV = {};
  o.done({ ok: true, data: ok });
  A("an answer that lands after a change of member is dropped: no toast, no screen reader line, only the owed repaint", !toasts.length && !says.length && repaints.length === 1);
  repaints.length = 0;
  o.onClose(true);
  A("...and closing the sheet pays a repaint the write left owed", repaints.length === 1);
  d.campOwed = false; repaints.length = 0;
  o.onClose(false);
  A("...and none when nothing is owed", repaints.length === 0);

  console.log("\n   Focus after Camp repaints");
  const row = (w) => ({ wid: w, btn: { k: "btn " + w }, link: { k: "link " + w } });
  rows = [row("a"), row("b"), row("c")];
  landed.length = 0; F.wvLand("b", 1, true);
  A("focus on a waiver's Undo waiver stays on it when the row is still there", landed.pop() === rows[1].btn);
  F.wvLand("b", 1, false);
  A("...focus on its name stays on the name", landed.pop() === rows[1].link);
  rows = [row("a"), row("c")];
  F.wvLand("b", 1, true);
  A("an undone waiver's row is gone: focus takes the waiver row now in its place, on the same control", landed.pop() === rows[1].btn);
  F.wvLand("c", 7, false); F.wvLand("z", 7, false);
  A("...the row found by its waiver first, else the nearest one when the list got shorter", landed.pop() === rows[1].link && landed.pop() === rows[1].link);
  rows = []; campLands.length = 0;
  F.wvLand("b", 0, true);
  A("...and with no waiver left, focus goes to the pool's first row (or the Camp chip), never into the void", !landed.length && same(campLands.pop(), [null, 0, false]));
  const rep = fn(DK, "  function campRepaint() {");
  A("Camp's repaint notes a focused waiver row by its waiver and lands there, else the pool's own landing",
    rep.includes("var wrows = $$(\".dk-wvrow\", l), wat = had ? wrows.indexOf(a.closest(\".dk-wvrow\")) : -1, wid = wat >= 0 ? wrows[wat].getAttribute(\"data-wid\") : null, onUndo = had && !!a.closest('[data-act=\"waiver-undo\"]');")
    && rep.includes("    if (had && wat >= 0) { wvLand(wid, wat, onUndo); return; }   /* v5.97 */\n    if (had) campLand(pid, at, onBtn);\n")
    && rep.indexOf("var wrows = ") < rep.indexOf("l.outerHTML = peopleBody(\"camp\", st.pq);"));
  A("the press is wired: Undo waiver calls the sheet with its waiver", DK.includes('      case "waiver-undo": campUndoWaiver(t.dataset.wid); break;   /* v5.97 */\n'));
  const newWords = slice(DK, "  function wvRow(w, cm) {", "  function campBody(q) {") + fn(DK, "  function campUndoWaiver(wid) {");
  const lits = (newWords.match(/"(?:[^"\\]|\\.)*"/g) || []).join(" ");
  A("the new words keep the house rules: no dashes, no spaced hyphens, no gendered pronouns", !DASHES.test(newWords) && !/ - /.test(lits) && !/\b(he|his|him|she|her|hers)\b/i.test(lits), lits.slice(0, 200));

  console.log("\n2. The market's door, Camp's words and the styles");
  const MK = R("src/s2/js/market.js");
  const mc = vm.createContext({ ROSTER: ["rosters", "tenures", "signups"], dbCalls: [],
    no: (code, text) => Promise.resolve({ ok: false, data: null, problems: [{ code, text }] }),
    dbAct: (rpc, args, sections) => { mc.dbCalls.push([rpc, args, sections]); return Promise.resolve({ ok: true, data: { ok: true }, problems: [] }); } });
  vm.runInContext(fn(MK, "  function lUndoWaiver(waiverId) {") + "\nthis.f = lUndoWaiver;", mc, { filename: "market.js (lUndoWaiver)" });
  const m0 = await mc.f("");
  A("undoWaiver with no waiver refuses in words and calls nothing", m0.ok === false && m0.problems[0].text === "There is no waiver to undo." && !mc.dbCalls.length);
  await mc.f(id(603));
  A("...with one, it calls office_undo_waiver once and reads the rosters, stints and sign-ups again before answering", same(mc.dbCalls.pop(), ["office_undo_waiver", { p_waiver: id(603) }, ["rosters", "tenures", "signups"]]) && !mc.dbCalls.length);
  A("...it is exported beside undoRemoval, and ROSTER is the reload list it names", MK.includes("    remove: lRemove, undoRemoval: lUndoRemoval,   /* v5.67: the office's removal from a club, and its undo */\n    undoWaiver: lUndoWaiver,   /* v5.97: the office's undo of an open waiver */\n")
    && MK.includes('  var ROSTER = ["rosters", "tenures", "signups"];'));
  A("a waiver's view carries its position, the one the undo puts back, and the header says so",
    MK.includes("from: codeOf(w.from_team_id), pos: w.position || null, salary: +w.salary,") && MK.includes("{ id, pid, player, tag, from, pos, salary, at, until (the latest it can run)")
    && MK.includes("undoWaiver(waiverId) -> the league office undoes an open waiver (v5.97)") && /market_waivers\?select=id,profile_id,from_team_id,position,salary,/.test(MK));
  const CP = R("src/s2/js/pages/camp.js");
  const cc = vm.createContext({ full: (c) => ({ BOS: "Boston Bruins", NYI: "New York Islanders" })[c] || String(c || "") });
  vm.runInContext(fn(CP, "  function voidWords(w) {") + "\nthis.f = voidWords;", cc, { filename: "camp.js (voidWords)" });
  A("Camp's past waivers: an undone one says the player went back to the club that waived them",
    cc.f({ from: "BOS", player: { rostered: true, club: "BOS" } }) === "Waiver ended early: they went back to the Boston Bruins, so no club could claim them");
  A("...a player placed with another club reads as before, and so does a player no longer signed up",
    cc.f({ from: "BOS", player: { rostered: true, club: "NYI" } }) === "Waiver ended early: they were placed with the New York Islanders, so no club could claim them"
    && cc.f({ from: "BOS", player: { rostered: false, club: null } }) === "Waiver ended early: they are no longer signed up for the season, so no club could claim them and they did not join the pool");
  const css = R("src/s2/css/desk.css");
  A("the styles: a waiver row keeps the People row's shape at every width, its sub line always shown and wrapping",
    css.includes(".dk-camp .dk-prow.dk-wvrow { grid-template-columns: 36px minmax(0, 1fr) auto; }") && css.includes(".dk-wvrow .sub { white-space: normal; }")
    && css.indexOf(".dk-camp .dk-prow.dk-wvrow {") > css.indexOf("  .dk-camp-cm .dk-phead, .dk-camp-cm .dk-prow { grid-template-columns:"));
  A("...the name's link covers the row as on Camp and Rostered (one set of rules), a hairline closes the group, a caption names each part",
    css.includes(".dk-wvrow .title::after { content: \"\"; position: absolute; inset: 0; }") && css.includes(".dk-wvrow:has(.title:focus-visible) { outline: 3px solid var(--accent); outline-offset: -3px; }")
    && css.includes(".dk-wvrow .title { color: inherit; text-decoration: none; }") && css.includes(".dk-wvrow .title:focus-visible { outline: none; }")
    && css.includes(".dk-rostrow .title::after, .dk-camprow .title::after { content: \"\"; position: absolute; inset: 0; }")
    && css.includes(".dk-wv { border-bottom: 1px solid var(--separator); }") && css.includes(".dk-wv-h { margin: 0; padding-top: 14px; padding-bottom: 4px; }"));

  console.log("\n3. The database record, its rehearsal and the grant audit");
  const sql = R("sql/2026-12-19-office-undo-waiver-v597.sql"), reh = R("sql/2026-12-19-office-undo-waiver-v597.rehearsal.sql");
  const at = sql.indexOf("do $pre$");
  const head = sql.slice(0, at).replace(/\n-- ?/g, " ").replace(/\s+/g, " ");
  const pb = slice(sql, "create function public._office_put_back(p_removal uuid, p_what text)", "end $function$;");
  const un = slice(sql, "create or replace function public.office_undo_removal(p_removal uuid)", "end $function$;");
  const uw = slice(sql, "create function public.office_undo_waiver(p_waiver uuid)", "end $function$;");
  const body = (f) => f.slice(f.indexOf("$function$") + 10) + "end ";   /* prosrc: between the two $function$ marks (the slice stops at "end $function$;") */
  const definer = /returns jsonb\nlanguage plpgsql\nsecurity definer\nset search_path to ''\nas \$function\$/;
  A("the record starts at its pre-checks: the header never names the block, so the rehearsal's copy starts where the record does", at === sql.indexOf("\ndo $pre$") + 1);
  A("the three bodies are the ones read back live after both applies (md5 of prosrc)",
    md5(body(pb)) === "a385e2b81722aece08489681506cfcf0" && md5(body(un)) === "2fb688d103841d2817706e3e537aaddf" && md5(body(uw)) === "b409b37e6f9ae9744b57dbd4618c159d",
    [md5(body(pb)), md5(body(un)), md5(body(uw))].join(" "));
  A("all three are DEFINERs with an empty search_path", definer.test(pb) && definer.test(un) && definer.test(uw));
  A("_office_put_back: the commissioner first, then what it is for (a removal or a waiver), the row, and the reason that row must carry",
    pb.indexOf("if not public.is_commissioner() then") > 0 && pb.indexOf("if not public.is_commissioner() then") < pb.indexOf("if p_what is null or p_what not in ('removal', 'waiver') then")
    && pb.includes("if r.reason is distinct from (case p_what when 'waiver' then 'waived' else 'removed by the league office' end) then"));
  A("...under the club's lock it tests the pool, the league Discord, the spot, the cap and the minimums before the one reinstatement, its notice quieted",
    ["hint = 'stale'", "hint = 'rostered'", "hint = 'in_bidding'", "hint = 'not_in_pool'", "hint = 'not_in_guild'", "hint = 'no_spot'", "hint = 'over_cap'", "hint = 'minimums'"]
      .every((h) => pb.indexOf(h) > pb.indexOf("perform public._market_club_lock(r.team_id);") && pb.lastIndexOf(h) < pb.indexOf("perform public.reinstate_roster_spot(p_removal);"))
    && pb.includes("perform set_config('app.roster_notice', 'batch', true);\n  perform public.reinstate_roster_spot(p_removal);\n  perform set_config('app.roster_notice', '', true);")
    && count(pb, "public.reinstate_roster_spot(") === 1);
  A("...it reopens the stint the row's own reason closed, and tells the club in words that name a waiver or a removal",
    pb.includes("and t.left_at is not null and t.left_how = r.reason") && pb.includes("' is back on the roster: the league office undid their ' || p_what || ', and their '")
    && pb.includes("case when p_what = 'waiver' then 'A player who joined the club since the waiver' else 'A player drawn or assigned since the removal' end"));
  A("office_undo_removal checks the commissioner and the removal as before, then hands over to the put-back alone",
    un.includes("raise exception 'Only a commissioner can undo a removal.' using errcode = '42501';") && un.indexOf("hint = 'not_office'") > 0
    && un.indexOf("hint = 'not_office'") < un.indexOf("return public._office_put_back(p_removal, 'removal');") && !un.includes("reinstate_roster_spot("));
  A("office_undo_waiver: the commissioner first, then the waiver, read locked; a missing one refused by its code",
    uw.indexOf("raise exception 'Only a commissioner can undo a waiver.' using errcode = '42501';") > 0
    && uw.indexOf("if not public.is_commissioner() then") < uw.indexOf("select w.* into v_w from public.market_waivers w where w.id = p_waiver for update;")
    && uw.includes("raise exception 'Choose the waiver to undo.' using errcode = '22023';") && uw.includes("raise exception 'That waiver does not exist.' using errcode = 'P0002';"));
  A("...a claimed, cleared or closed waiver is refused in words, a state it does not know fails loud, and the limit is marked",
    uw.includes("hint = 'claimed'") && uw.includes("hint = 'cleared'") && uw.includes("hint = 'void'") && uw.includes("elsif v_w.status is distinct from 'open' then")
    && uw.includes("-- shortcut: an open waiver only; a waiver that has cleared to the training camp pool is not undone here"));
  const ix = (s) => uw.indexOf(s);
  A("...it finds the waive's own archive row, closes the waiver as void checking the row count, puts back, then audits, in that order",
    uw.includes("and x.reason = 'waived' and x.removed_at <= v_w.waived_at\n   order by x.removed_at desc, x.id limit 1;")
    && uw.includes("update public.market_waivers set status = 'void', void_why = 'undone by the league office', cleared_at = clock_timestamp(), turn_ends_at = null\n   where id = v_w.id and status = 'open';")
    && uw.includes("if v_n <> 1 then raise exception 'The waiver of % could not be closed.', v_name; end if;")
    && ix("hint = 'void'") < ix("update public.market_waivers set status = 'void'") && ix("update public.market_waivers set status = 'void'") < ix("v_out := public._office_put_back(v_rid, 'waiver');")
    && ix("v_out := public._office_put_back(v_rid, 'waiver');") < ix("perform public.log_admin_action('office_undo_waiver', 'market_waiver', v_w.id::text,")
    && uw.includes("return v_out || jsonb_build_object('waiver_id', v_w.id);") && !uw.includes("reinstate_roster_spot("));
  A("grants: no client runs the put-back; the two doors are for authenticated and the service role",
    sql.includes("revoke all on function public._office_put_back(uuid, text) from public, anon, authenticated;\nrevoke all on function public.office_undo_removal(uuid) from public, anon, authenticated;\n" +
      "grant execute on function public.office_undo_removal(uuid) to authenticated, service_role;\nrevoke all on function public.office_undo_waiver(uuid) from public, anon, authenticated;\n" +
      "grant execute on function public.office_undo_waiver(uuid) to authenticated, service_role;") && !/grant execute on function public\._office_put_back/.test(sql));
  A("the record catches no error anywhere (a caught error would commit what came before it)", !/exception\s+when/i.test(sql));
  A("it starts by checking the eight functions it moves, calls or leans on against the definitions it was written for, and ends in self-checks",
    (slice(sql, "do $pre$", "end $pre$;").match(/is distinct from '[0-9a-f]{32}'/g) || []).length === 8 && sql.includes("do $chk$")
    && sql.includes("raise exception 'v5.97 check: a client can run _office_put_back';") && sql.includes("raise exception 'v5.97 check: a function the put-back calls or relies on changed';"));
  A("the header records the rehearsal's passes, both applies, the read-back and the audit",
    head.includes("REHEARSAL (2026-12-19, main session, one transaction on the live database, rolled back by a closing raise;") && head.includes("T2 C waived W through waive_player, then undid the waiver: ok, stint reopened")
    && head.includes("T3 a claimed waiver:") && head.includes("T7 C calling _office_put_back as a client: 42501") && head.includes("Applied as migration v597_office_undo_waiver at 2026-12-20 01:11 UTC")
    && head.includes("Migration v597b_office_undo_waiver_quote then replaced office_undo_waiver by create or replace with this file's text") && head.includes("zero rows for this version's objects"));
  A("no member is named: the commissioner's quotation reads [A member] in the header and in the door's comment",
    head.includes("\"[A member] was accidentally placed on waivers, can you reverse that?\"") && uw.includes("\"[A member] was accidentally placed on waivers, can you reverse that?\""));
  A("the record's words keep the house rules: no dashes, no spaced hyphens", !DASHES.test(sql) && !/ - /.test(head));
  const car = (reh.match(/-- >>> record\n([\s\S]*?)-- <<< record/) || [])[1] || "";
  A("the rehearsal carries the record from its pre-checks on, byte for byte, and checks the copy it ran by md5",
    !!car && car === sql.slice(at) && reh.includes("is distinct from ('" + md5(car).slice(0, 16) + "' || '" + md5(car).slice(16) + "') then bad := bad || 'the record as run differs from the file'"), car.length + " vs " + sql.slice(at).length);
  const rh = reh.replace(car, "").match(/exception\s+when\s+[^\n]*/gi) || [];
  A("...a pass undoes itself only by SQLSTATE ZZ001 and an expected refusal is caught only by its own code",
    rh.length >= 10 && rh.every((h) => /^exception when sqlstate '(ZZ001|42501|23514|22023|P0002)' then/.test(h)), JSON.stringify(rh));
  A("...it opens one transaction and ends in an uncaught raise, so the whole call rolls back",
    /\nbegin;\nset local lock_timeout = '5s';\n/.test(reh) && /raise exception 'REHEARSAL OK \(rolled back\): B %; A %; T %', b, a, t;\nend \$end\$;\s*$/.test(reh) && !/\bcommit\b/i.test(reh.replace(car, "")));
  const cr = require(path.join(root, "tools/sql/client-rpcs.cjs")), audit = R("tools/sql/grant-audit.sql");
  A("the audit's client list holds the new door, so a lost grant shows (check 4b)", cr.calls(root).s2.indexOf("office_undo_waiver") >= 0 && cr.listed(audit).all.indexOf("office_undo_waiver") >= 0);

  console.log("\n4. The rulebook and the changelog");
  const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
  vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
  const rb = ctx.CG.CONTENT.rulebook;
  const secOf = (sid) => ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((x) => x.id === sid) || { paragraphs: [] };
  const UNDO = "A commissioner may undo a waiver while it remains open, before any club has claimed the player: the player returns to the club that placed them on waivers on the same contract, " +
    "with the same salary, position and number, and the waiver ends without a claim, including for the club whose turn it then is. " +
    "The undo is refused when the player is no longer eligible for the training camp pool or is not a member of the league Discord, " +
    "and on the grounds on which Rule S2.4 refuses the undoing of a removal for the club's roster, salary cap and minimums. " +
    "A waiver that a club has claimed, or that has ended with the player in the training camp pool, cannot be undone, and a lineup from which the waiver took the player is not restored. " +
    "The club and the player are notified, and the undoing is published with the league's transactions.";
  const p1 = secOf("S2.5").paragraphs[1] || "";
  A("Rule S2.5 (rendered, basic format): a commissioner may undo an open waiver, said once, in the waivers paragraph",
    count(p1, UNDO) === 1 && count(secOf("S2.5").paragraphs.join(" "), UNDO) === 1 && secOf("S2.5").paragraphs.length === 3);
  A("...right after the unclaimed player joins the pool, and before the one-game rule",
    p1.includes("A player whom no club claims joins the training camp pool. " + UNDO + " A club may waive or trade a player only after"));
  A("...the undoing of a removal it points to is still in Rule S2.4", secOf("S2.4").paragraphs.join(" ").includes("A commissioner may undo a removal during the same season while the player remains in the training camp pool"));
  A("the changed section keeps the house rules: no dashes, neutral pronouns", !DASHES.test(p1) && !/\b(he|his|him|she|her)\b/.test(p1));
  A("the Season 2 site's copy of the book carries it (src/s2/js/rulebook.js)", count(R("src/s2/js/rulebook.js"), UNDO) === 1);
  const log = (rb.changelog || []).find((x) => x.version === VERSION), logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
  A("the changelog has a " + VERSION + " entry dated " + DATE + ", its keys in the order the build reads", !!log && log.dateIso === DATE && same(Object.keys(log), ["version", "dateIso", "summary", "items"]), JSON.stringify(log && Object.keys(log)));
  A("...it says what changed: the Staff Desk, Camp, Undo waiver, the same contract, Rule S2.5", /Staff Desk/.test(logT) && /Camp/.test(logT) && /Undo waiver/.test(logT) && /same contract/.test(logT) && /Rule S2\.5/.test(logT), logT);
  A("...names no member, and keeps the house rules: no dashes, no spaced hyphens", !!log && !/\[A member\]/.test(logT) && !DASHES.test(logT) && !/ - /.test(logT));

  console.log("\n" + pass + " passed, " + fail + " failed");
  if (fail) process.exit(1);
})().catch((e) => { console.log("FAIL the test itself threw: " + (e && e.stack || e)); process.exit(1); });
