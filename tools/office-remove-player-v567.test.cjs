/* v5.67 (2026-12-16; built as v5.66, a parallel release shipped v5.66 first): a commissioner removes a player from their club on the Staff Desk's People page, and can undo it.
   Commissioner, 2026-12-16: "Add the ability for commissioners to remove players from the club in the people page of the
   staff desk." On Rostered, for the season being played, each of a commissioner's rows ends in Remove (a seat holder's
   names the seat instead, Rule 2.6); the removed player goes to the training camp pool (Rule S2.5) and their row stays,
   saying so, with Undo while the page is open.
   1. Runs the site's model (js/cg-engine.js, js/model.js) on a made-up Season 2 league, and desk.js's People code as
      written, sliced: the rows, the seat, the removed row and its busy Undo, the list's order and caption, the search, the
      staffer's list, the Remove sheet (its words, the minimum's note before and after the movement deadline), the answer
      of the door, and Undo (landed, refused, pressed twice), and an answer that lands after a change of member.
   2. Runs market.js's remove and undoRemoval as written against a stand-in door, and pins the wiring and the CSS.
   3. Pins the database record (sql/2026-12-16-office-remove-player-v567.sql) and its rehearsal, carried byte for byte,
      and the grant audit's list of the doors the site calls.
   4. Pins Rules S2.4, S2.5, 2.2 and 2.5 in the rendered book and in the Season 2 site's copy, and the changelog entry, found by
      its version. */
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

/* the model as the site builds it, on a made-up Season 2 league (no member names: the repo is public). The Bruins hold
   four players, one of them their GM; the Islanders one */
function model() {
  const teams = ["BOS", "NYI"].map((c, i) => ({ id: id(100 + i), code: c, city: c === "BOS" ? "Boston" : "New York", name: c === "BOS" ? "Bruins" : "Islanders", division: null, color: "#123456", color2: "#654321",
    logo_url: null, founded_season: 1, seasons: [{ n: 2, division: null }], gm_profile_id: c === "BOS" ? id(502) : null }));
  const S2row = { id: id(2), number: 2, name: "Season 2", status: "active", format: "basic", weeks: 6, nights_per_week: 3, night_slots: "21:00,21:35,22:10", trade_deadline_week: 4, roster_max: 15,
    salary_cap: 32000000, draft_rounds: 13, playoff_min_gp: 6, skip_holidays: [], playoff_field: 4, quota_min: { F: 6, D: 4, G: 1 }, starts_at: "2026-12-17T02:00:00+00:00", draft_at: "2026-12-13T02:00:00+00:00",
    owner_app_deadline: "2026-11-29T04:59:00+00:00", registration_deadline: "2026-12-12T04:59:00+00:00" };
  const spot = (k, team, pos, salary, num) => ({ id: id(900 + k), team, squad: "pro", origin: "drafted", salary, status: "active", team_id: team === "BOS" ? id(100) : id(101), on_block: false, position: pos,
    created_at: "2026-12-13T03:00:00Z", profile_id: id(500 + k), jersey_number: num });
  const su = (k, pos) => ({ id: id(700 + k), profile_id: id(500 + k), gamertag: "Skater " + k, status: k === 20 ? "pending" : "assigned", position: pos, created_at: "2026-11-01T00:00:00Z", waived_at: null });
  const body = { generated: "2026-12-16T20:00:00Z", source: "live", season: 2, site_season: 2, pulse: null,
    sections: ["league", "teams", "seasons", "config", "games", "box", "pct", "rosters", "ratings", "people", "career", "honors", "tenures", "signups", "suspensions", "draft"],
    league: { leagues: [{ code: "CGHL", name: "CGHL", sort_order: 1 }], divisions: [] }, teams, seasons: [S2row], config: {}, games: [], box: { cols: [], byGame: {} }, pct: { min_gp: 6 },
    rosters: { spots: [spot(1, "BOS", "LW", 750000, 7), spot(0, "BOS", "C", 1000000, 11), spot(2, "BOS", "RW", 2500000, 19), spot(3, "BOS", "LD", 750000, 4), spot(10, "NYI", "C", 750000, 9)], contracts: [] },
    ratings: [], career: {}, honors: [], tenures: [], suspensions: [], draft: {},
    people: [0, 1, 2, 3, 10, 20].map((k) => ({ id: id(500 + k), gamertag: "Skater " + k, display_name: null, role: "player" })),
    signups: [su(0, "C"), su(1, "LW"), su(2, "RW"), su(3, "LD"), su(10, "C"), su(20, "G")] };
  const ctx = { console: { log() {}, warn() {}, error: (...a) => ctx.errors.push(a.join(" ")) }, errors: [], Intl, Date, Math, Object, Array, String, Number, JSON, Set, Map };
  ctx.window = ctx; vm.createContext(ctx);
  ctx.S2 = { data: { source: "live", body, archive: null } };
  vm.runInContext(slice(R("src/s2/js/core.js"), "  S2.us = function (s) {", "  S2.plural = function"), ctx, { filename: "core.js (S2.us)" });
  vm.runInContext(R("src/s2/js/cg-engine.js"), ctx, { filename: "cg-engine.js" });
  vm.runInContext(R("src/s2/js/model.js"), ctx, { filename: "model.js" });
  return { M: ctx.S2.M, errors: ctx.errors };
}

console.log("1. The People list, as desk.js draws it for a commissioner");
const W = model(), M = W.M;
A("the model builds the made-up league without an error, the season being played on view", W.errors.length === 0 && M.view.season === 2 && M.currentSeason === 2, W.errors.join(" | "));
A("...the Bruins' GM carries the seat, as the club's seats name it", M.player(id(502)).seat === "GM" && M.player(id(500)).seat === null && M.player(id(500)).rostered && !M.player(id(520)).rostered);

const DK = R("src/s2/js/pages/desk.js");
const peopleSrc = slice(DK, "  function people(f, q) {", "  function pfCount(k) {");
const NUMW = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const toasts = [], says = [], sheets = [], repaints = [], marketCalls = [];
const mk = { status: { loaded: true, error: null, draftDone: true, movesLocked: false }, cs: null, answer: null };
const d = vm.createContext({ M, esc: escH, initials: (t) => String(t || "?").slice(0, 2).toUpperCase(), cm: true,
  me() { return { commish: d.cm }; }, teamName: (c) => { const t = M.team(c); return t ? t.full : c; },
  stateBox: (k, t, x) => '<div class="empty ' + k + '"><b>' + escH(t) + "</b> " + x + "</div>",   /* S2.empty escapes the title */
  LV: { removed: {}, staff: [] }, lvNow: () => d.LV, st: { pfilter: "active", view: "people", pq: "" }, R: "",
  writeSheet: (o) => { sheets.push(o); return { el: null }; }, busyBtn: (b, on, label) => { if (b) { b.busy = on; b.label = label; } }, pSay: (t) => says.push(t),
  pfRecount: () => {}, $: () => null, $$: () => [], landOn: () => {}, document: { activeElement: null, body: {} },
  S2: { sbox: (o) => '<div class="' + o.cls + '" data-key="' + o.key + '" aria-label="' + o.label + '">' + o.html + "</div>", words: (n, z) => (n === 0 && z != null ? z : NUMW[n] || String(n)),
    toast: (t, k) => toasts.push([k, t]), keepFocus: (f) => f(),
    market: { status: () => mk.status, clubState: () => mk.cs,
      remove: (pid, club) => { marketCalls.push(["remove", pid, club]); return Promise.resolve(mk.answer); },
      undoRemoval: (rid) => { marketCalls.push(["undo", rid]); return Promise.resolve(mk.answer); } } } });
vm.runInContext(peopleSrc + "\nthis.F = { people: people, personRow: personRow, rostLive: rostLive, rostRow: rostRow, goneRow: goneRow, rostBody: rostBody, peopleBody: peopleBody, personRemove: personRemove, personUndo: personUndo, rostRepaint: rostRepaint };",
  d, { filename: "desk.js (People)" });
d.rostRepaint = (pid, act) => repaints.push([pid, act]);   /* the page's own repaint is the browser suite's; here each call is noted */
const F = d.F;

A("Remove is the commissioner's, for the season being played", F.rostLive() === true);
d.cm = false;
A("...a staffer has none", F.rostLive() === false);
d.cm = true;
d.M = Object.assign(Object.create(M), { view: Object.assign({}, M.view, { season: 1 }) });
A("...nor a commissioner looking at a past season (the door removes from the current season only)", F.rostLive() === false);
d.M = M;

/* personRow drew these columns itself before v5.67: the shared pSub and pCols draw the same markup */
const oldRow = (p) => '<a class="dk-prow" href="#/desk/person/' + p.id + '" data-person="' + p.id + '" data-row="' + p.id + '" data-kbd-item><span class="avatar">' + String(p.tag).slice(0, 2).toUpperCase() + '</span><span class="dk-pname"><span class="title" title="' + escH(p.tag) + '">' + escH(p.tag) + '</span><span class="sub">' +
  escH([p.posName, p.former ? "Former player" : p.squad === "tc" ? "Training camp" : p.squad === "pro" ? "Active roster" : "Not rostered", p.seat].filter(Boolean).join(" · ")) + '</span></span><span class="dk-pclub">' + M.crest(p.club) + "<span>" + escH(p.club || "None") + '</span></span><span class="num dk-pc">' + escH(p.pos || "–") +
  '</span><span class="num dk-pc">' + (p.ovr ? p.ovr.ovr + (p.ovr.provisional ? "*" : "") : "–") + '</span><span class="num dk-pc">' + p.gp + "</span></a>";
A("everyone else's People rows are drawn exactly as before (personRow, its sub line and columns now shared)", [500, 502, 510, 520].every((k) => F.personRow(M.player(id(k))) === oldRow(M.player(id(k)))), F.personRow(M.player(id(500))).slice(0, 200));

const r0 = F.rostRow(M.player(id(500)));
A("a commissioner's row: the People row's shape, with data-row so a repaint keeps the reader's row", r0.startsWith('<div class="dk-prow dk-rostrow" data-pid="' + id(500) + '" data-row="' + id(500) + '">'), r0.slice(0, 120));
A("...the name links to the member's record, as every People row does", r0.includes('<a class="title" href="#/desk/person/' + id(500) + '" data-person="' + id(500) + '" data-kbd-item title="Skater 0">Skater 0</a>'));
A("...the sub line and the club, position, OVR and GP columns are the People row's own", r0.includes('<span class="sub">Center · Active roster</span>') && r0.includes('<span class="dk-pclub">' + M.crest("BOS") + "<span>BOS</span></span>") && r0.includes('<span class="num dk-pc">C</span>'));
A("...and it ends in Remove, named for the player and the club", r0.endsWith('<span class="dk-cact"><button type="button" class="btn sm secondary" data-act="person-remove" data-pid="' + id(500) + '" aria-label="Remove Skater 0 from the Boston Bruins">Remove</button></span></div>'), r0.slice(-260));
const rs = F.rostRow(M.player(id(502)));
A("a seat holder's row has no Remove: it names the seat (Rule 2.6), which its sub line says to a screen reader", !rs.includes("person-remove") && rs.includes('<span class="dk-cact"><span class="dk-rseat" aria-hidden="true">GM seat</span></span>') && rs.includes('<span class="sub">Right Wing · Active roster · GM</span>'), rs.slice(-200));

const gone = { pid: id(501), tag: "Skater 1", club: "BOS", full: "Boston Bruins", pos: "LW", gp: 0, removal: id(800), season: 2, busy: false };
const g0 = F.goneRow(gone);
A("a player removed while the page is open: their row says where they went, with no club now", g0.startsWith('<div class="dk-prow dk-rostrow dk-rgone" data-pid="' + id(501) + '" data-row="' + id(501) + '">') && g0.includes('<span class="sub">Removed from the Boston Bruins · In the training camp pool</span>')
  && g0.includes('<span class="dk-pclub">' + M.crest(null) + "<span>None</span></span>") && g0.includes('<span class="num dk-pc">LW</span>'), g0);
A("...and Undo, named for the player and the club", g0.endsWith('<span class="dk-cact"><button type="button" class="btn sm secondary" data-act="person-undo" data-pid="' + id(501) + '" aria-label="Undo the removal of Skater 1 from the Boston Bruins">Undo</button></span></div>'));
A("...while its undo is out, the button is busy and has no action, so a repaint meanwhile never offers a second press",
  F.goneRow(Object.assign({}, gone, { busy: true })).includes('<button type="button" class="btn sm secondary" disabled aria-busy="true">Undoing…</button>') && !F.goneRow(Object.assign({}, gone, { busy: true })).includes("person-undo"));
const odd = F.rostRow(Object.assign(Object.create(M.player(id(500))), { tag: "<img src=x onerror=alert(1)>", id: 'p"1' }));
A("member text is escaped wherever it lands (the name, the title, the labels, the ids)", !/<img/.test(odd) && odd.includes("&lt;img src=x onerror=alert(1)&gt;") && odd.includes('data-pid="p&quot;1"') && odd.includes('aria-label="Remove &lt;img'), odd.slice(0, 300));

/* the list: Skater 1 removed (by this commissioner, this season); entries the list must not draw: another season's, and a
   player on a roster again */
d.LV.removed = { [id(501)]: gone, [id(520)]: { pid: id(520), tag: "Skater 20", club: "NYI", full: "New York Islanders", pos: "G", gp: 0, removal: id(801), season: 1, busy: false },
  [id(510)]: { pid: id(510), tag: "Skater 10", club: "BOS", full: "Boston Bruins", pos: "C", gp: 0, removal: id(802), season: 2, busy: false } };
/* the model has Skater 1 on the Bruins: the list draws the removed row only once the rosters say they left */
const body0 = F.rostBody("");
A("a removed player who is still on a roster in the model is drawn as rostered (the roster's own row stands)", count(body0, 'data-row="' + id(501) + '"') === 1 && !body0.includes("dk-rgone"));
const Mx = Object.assign(Object.create(M), { players: M.players.filter((p) => p.id !== id(501)).concat([Object.assign(Object.create(M.player(id(501))), { rostered: false, club: null })]),
  player: (pid) => (pid === id(501) ? Object.assign(Object.create(M.player(id(501))), { rostered: false, club: null }) : M.player(pid)) });
Mx.players.sort((a, b) => String(a.tag).toLowerCase().localeCompare(String(b.tag).toLowerCase()));
d.M = Mx;
const body = F.rostBody("");
A("the list: the People headings and a column for Remove, hidden from screen readers (each row names its button)",
  body.includes('<section class="card pad-0 dk-rost-cm" id="dkPList"><div class="dk-phead" aria-hidden="true"><span></span><span>Member</span><span>Club</span><span class="dk-pc">Pos</span><span class="dk-pc">OVR</span><span class="dk-pc">GP</span><span></span></div>'));
const order = (body.match(/data-row="([^"]+)"/g) || []).map((x) => x.slice(10, -1));
A("...the rostered players by gamertag, and the removed player in the place their row held", same(order, [id(500), id(501), id(510), id(502), id(503)]), JSON.stringify(order));
A("...the removed player's row is the removed row; another season's entry and a player on a roster again are not drawn as removed",
  count(body, "dk-rgone") === 1 && body.includes("Removed from the Boston Bruins") && !body.includes("Skater 20") && !body.includes('data-act="person-undo" data-pid="' + id(510) + '"'));
A("...the count caption counts the roster, says how many were removed while the page has been open, and what Remove does",
  body.includes('<p class="caption dk-pad" id="dkPCount">4 of ') && body.includes(" shown, and one player removed while this page has been open. OVR with * is provisional (under 6 games at that position). Remove takes a player off their club's roster: they go to the training camp pool (Rule S2.5), their contract ends, and the club and the player are told. A seat holder (Owner, GM or AGM) leaves the seat in the club editor first (Rule 2.6).</p>"),
  body.slice(body.indexOf('id="dkPCount"')));
A("...the scroll box is keyed by the filter and the search, as every People list's is", body.includes('data-key="dkPeople-active-"') && body.includes('aria-label="Members"'));
A("search: a removed player is found by gamertag or club like the rest", F.rostBody("skater 1").includes("dk-rgone") && F.rostBody("bruins").includes("dk-rgone") && !F.rostBody("islanders").includes("dk-rgone"));
A("...a search with no match says so", F.rostBody("zzz").includes("No one matches “zzz”") && F.rostBody("zzz").includes("Search covers gamertags, club codes and club names."));
A("Rostered draws these rows for a commissioner", F.peopleBody("active", "") === F.rostBody(""));
d.cm = false;
const bodySt = F.peopleBody("active", "");
A("...a staffer's Rostered is the People list as before: no Remove, no removed rows", !bodySt.includes("person-remove") && !bodySt.includes("dk-rgone") && !bodySt.includes("dk-rost-cm") && bodySt.includes('<a class="dk-prow" href="#/desk/person/'));
d.cm = true; d.M = M; d.LV.removed = {};

console.log("\n   The Remove sheet, the door's answer, and Undo");
(async () => {
  sheets.length = 0; toasts.length = 0;
  F.personRemove(id(502));
  A("Remove on a seat holder opens no sheet: the toast says the seat protects the spot and where to change it", !sheets.length && toasts.length === 1 && toasts[0][1] === "Skater 2 holds the GM seat, which protects their roster spot. Take them out of the seat in the club editor first (Rule 2.6).", JSON.stringify(toasts));
  toasts.length = 0;
  F.personRemove(id(520));
  A("...nor on a player no longer on a roster, which the list then shows as it is", !sheets.length && toasts.length === 1 && /no longer on a roster/.test(toasts[0][1]) && same(repaints.pop(), [id(520), "person-remove"]), JSON.stringify(toasts));
  toasts.length = 0;
  const cs = (F0, locked) => { mk.cs = { active: { F: F0, D: 4, G: 1, total: F0 + 5 }, mins: { F: 6, D: 4, G: 1 } }; mk.status = { loaded: true, error: null, draftDone: true, movesLocked: !!locked }; };
  cs(9);
  F.personRemove(id(500));
  let o = sheets.pop();
  A("the sheet: a danger confirm titled for the player and the club, its button naming the club", !!o && o.title === "Remove Skater 0 from the Bruins?" && o.ok === "Remove from the Bruins" && o.busy === "Removing…" && o.danger === true, o && JSON.stringify([o.title, o.ok, o.danger]));
  A("...it says what happens: the pool (Rule S2.5), the contract and its cap hit, the record kept, the lineups, who is told, the transactions, and Undo",
    !!o && o.why === "Skater 0 comes off the Boston Bruins roster now and goes to the training camp pool (Rule S2.5). Their contract ($1M) ends and leaves the club's cap. Their games and statistics stay on their record. They come off any lineup the club has filed for a game not yet played. The club and the player are told, and the move is listed with the league's transactions. Undo on their row puts them back on the same contract while this page is open, as long as they are still in the training camp pool and the club still has room for them. Their lineups are not restored.",
    o && o.why);
  A("...a club that stays at its minimums gets no note", !!o && o.html === "");
  cs(6);
  F.personRemove(id(500)); o = sheets.pop();
  A("...a club the removal takes under a minimum, before the movement deadline: the draw that follows (Rule S2.4)",
    o.html === '<p class="t-foot dk-campnote">The Bruins drop to five forwards, under the minimum of six. A forward is drawn at random from the training camp pool and placed on the club at the league minimum (Rule S2.4).</p>', o.html);
  cs(6, true);
  F.personRemove(id(500)); o = sheets.pop();
  A("...after the movement deadline: no draw, and the club is told", o.html === '<p class="t-foot dk-campnote">The Bruins drop to five forwards, under the minimum of six. The movement deadline has passed, so no replacement is drawn. The club is told it is below the minimum (Rule S2.4).</p>', o.html);
  mk.cs = { active: { F: 6, D: 4, G: 1, total: 11 }, mins: { F: 6, D: 4, G: 1 } }; mk.status = { loaded: true, error: null, draftDone: false, movesLocked: false };
  F.personRemove(id(500)); o = sheets.pop();
  A("...before the draft is done no minimum binds, so no note", o.html === "");
  mk.status = { loaded: true, error: null, draftDone: true, movesLocked: false }; mk.cs = null;
  F.personRemove(id(500)); o = sheets.pop();
  A("...and a club whose roster cannot be read gets none (the door's answer says it)", o.html === "");

  A("the sheet sends the club it was opened for", same(o.read(), { club: "BOS" }));
  mk.answer = { ok: false, data: null, problems: [{ code: "moved", text: "Skater 0 is no longer on the Boston Bruins roster: they are on the Islanders now. Nothing was removed." }] };
  let threw = null; await o.run({ club: "BOS" }).catch((e) => { threw = e; });
  A("...a refusal comes back in the database's words, for the sheet to show", !!threw && threw.message === mk.answer.problems[0].text && same(marketCalls.pop(), ["remove", id(500), "BOS"]));
  const ok = { ok: true, removal_id: id(810), spot_id: id(900), team_id: id(100), profile_id: id(500), position: "C", salary: 1000000, jersey: 11, group: "F", short: 0, draw: false };
  mk.answer = { ok: true, data: ok, problems: [] };
  const r1 = await o.run({ club: "BOS" });
  A("...one call to the market's remove, with the player and the club", same(marketCalls.pop(), ["remove", id(500), "BOS"]) && r1.data === ok);
  toasts.length = 0; says.length = 0;
  o.done({ ok: true, data: Object.assign({}, ok, { profile_id: id(599) }) });
  A("an answer for another player is not taken as the removal: an error toast, and no Undo", toasts[0][0] === "err" && /did not confirm the removal/.test(toasts[0][1]) && !d.LV.removed[id(500)]);
  toasts.length = 0;
  o.done({ ok: true, data: ok });
  const x = d.LV.removed[id(500)];
  A("a confirmed removal: the row's Undo is kept for the page's visit, with the removal the door made", !!x && x.removal === id(810) && x.club === "BOS" && x.full === "Boston Bruins" && x.season === 2 && x.pos === "C" && x.busy === false, JSON.stringify(x));
  A("...the toast and the screen reader say it, and the row repaints with focus for Undo",
    same(toasts.pop(), ["ok", "Skater 0 is off the Boston Bruins roster and in the training camp pool."]) && says.pop() === "Skater 0 is removed from the Boston Bruins. Undo is on their row." && same(repaints.pop(), [id(500), "person-undo"]));
  o.done({ ok: true, data: Object.assign({}, ok, { short: 1, draw: true }) });
  A("...a club left under the forward minimum: the toast says a replacement is drawn (Rule S2.4)", toasts.pop()[1] === "Skater 0 is off the Boston Bruins roster and in the training camp pool. The club is below the forward minimum: a replacement is drawn from the pool (Rule S2.4).");
  o.done({ ok: true, data: Object.assign({}, ok, { short: 1, draw: false }) });
  A("...after the movement deadline: told, and no replacement", toasts.pop()[1] === "Skater 0 is off the Boston Bruins roster and in the training camp pool. The club is below the forward minimum: the movement deadline has passed, so the club is told and no replacement is drawn.");

  const btn = {};
  mk.answer = { ok: false, data: null, problems: [{ code: "no_spot", text: "The Boston Bruins roster is full (15 of 15), so Skater 0 cannot go back on it. A player drawn or assigned since the removal may have taken the spot." }] };
  toasts.length = 0;
  const p1 = F.personUndo(id(500), btn);
  A("Undo: the button is busy and the entry marked while the write is out", btn.busy === true && btn.label === "Undoing…" && d.LV.removed[id(500)].busy === true);
  F.personUndo(id(500), {});
  A("...a second press meanwhile sends nothing", marketCalls.filter((c) => c[0] === "undo").length === 1, JSON.stringify(marketCalls));
  await new Promise((r) => setTimeout(r, 0));
  A("...one call to the market's undo, with the removal", same(marketCalls.pop(), ["undo", id(810)]));
  A("a refused undo: the database's words in a toast and to the screen reader, Undo kept for another try", toasts.pop()[1] === mk.answer.problems[0].text && says.pop() === mk.answer.problems[0].text && d.LV.removed[id(500)] && d.LV.removed[id(500)].busy === false && same(repaints.pop(), [id(500), "person-undo"]));
  mk.answer = { ok: true, data: { ok: true, spot_id: id(901), team_id: id(100), profile_id: id(500), position: "C", salary: 1000000, jersey: 11, stint: "reopened", drawn: null }, problems: [] };
  F.personUndo(id(500), {}); await new Promise((r) => setTimeout(r, 0));
  A("a confirmed undo: the toast says the player is back on the same contract, with their jersey; Undo is gone and the row repaints with focus for Remove",
    same(toasts.pop(), ["ok", "Skater 0 is back on the Boston Bruins roster on the same contract, wearing #11. Any lineup the removal took them out of is not restored: the club files it again (after the night's lineup lock, only the league office can)."]) && !d.LV.removed[id(500)] && same(repaints.pop(), [id(500), "person-remove"]) && says.pop() === "Skater 0 is back on the Boston Bruins roster.");
  d.LV.removed[id(500)] = Object.assign({}, x, { busy: false });
  mk.answer = { ok: true, data: Object.assign({}, mk.answer.data, { drawn: "Skater 20" }), problems: [] };
  F.personUndo(id(500), {}); await new Promise((r) => setTimeout(r, 0));
  A("...and names a replacement drawn in the meantime, who stays on the roster", toasts.pop()[1] === "Skater 0 is back on the Boston Bruins roster on the same contract, wearing #11. Skater 20, drawn to replace them, stays on the roster. Any lineup the removal took them out of is not restored: the club files it again (after the night's lineup lock, only the league office can).");
  d.LV.removed[id(500)] = Object.assign({}, x, { busy: false });
  mk.answer = { ok: true, data: { ok: true, spot_id: id(901), profile_id: id(599) }, problems: [] };
  F.personUndo(id(500), {}); await new Promise((r) => setTimeout(r, 0));
  A("...an answer for another player is not taken as the undo: said, and Undo kept", /did not confirm the undo/.test(toasts.pop()[1]) && !!d.LV.removed[id(500)] && d.LV.removed[id(500)].busy === false);
  d.cm = false; marketCalls.length = 0;
  F.personUndo(id(500), {}); F.personRemove(id(500));
  A("a staffer's press (a stale page) sends nothing and opens nothing", !marketCalls.length && !sheets.length);
  d.cm = true;
  /* review, 2026-12-17: writeSheet hands over its answer even after the member signed in changed (lvNow gives a new LV), and the
     answer is the presser's (v5.59): nothing of it reaches the new member's page but a repaint */
  const lvA = d.LV, lvB = { removed: {}, staff: [] };
  delete lvA.removed[id(500)];   /* the refused undo above kept it on purpose */
  F.personRemove(id(500)); o = sheets.pop();
  d.LV = lvB; toasts.length = 0; says.length = 0; repaints.length = 0;
  o.done({ ok: true, data: ok });
  A("a removal that lands after a change of member: no Undo kept for either member, nothing said, and the list only repaints",
    !!o && !lvA.removed[id(500)] && !lvB.removed[id(500)] && !toasts.length && !says.length && same(repaints, [[id(500), "person-remove"]]), JSON.stringify([toasts, repaints]));
  d.LV = lvA; repaints.length = 0;
  lvA.removed[id(500)] = Object.assign({}, x, { busy: false });
  mk.answer = { ok: true, data: { ok: true, spot_id: id(901), team_id: id(100), profile_id: id(500), position: "C", salary: 1000000, jersey: 11, stint: "reopened", drawn: null }, problems: [] };
  F.personUndo(id(500), {}); d.LV = lvB; await new Promise((r) => setTimeout(r, 0));
  A("...an undo likewise, landed or refused: nothing said to the new member, the list repainted",
    !toasts.length && !says.length && !lvB.removed[id(500)] && lvA.removed[id(500)].busy === false && same(repaints, [[id(500), "person-remove"]]), JSON.stringify([toasts, repaints]));
  d.LV = lvA; repaints.length = 0;
  mk.answer = { ok: false, data: null, problems: [{ code: "no_spot", text: "The roster is full." }] };
  F.personUndo(id(500), {}); d.LV = lvB; await new Promise((r) => setTimeout(r, 0));
  A("...(refused)", !toasts.length && !says.length && lvA.removed[id(500)].busy === false && same(repaints, [[id(500), "person-remove"]]), JSON.stringify([toasts, repaints]));
  d.LV = lvA; delete lvA.removed[id(500)]; repaints.length = 0;

  await part2({ A, R, DK, same, count, slice, DASHES, id, root, vm, fs, path });
  console.log("\n" + pass + " passed, " + fail + " failed");
  if (fail) process.exit(1);
})().catch((e) => { console.log("FAIL the test itself threw: " + (e && e.stack || e)); process.exit(1); });

/* sections 2 to 4, called once section 1's checks have run */
async function part2(T) {
  const { A, R, DK, same, count, slice, DASHES, id, root, vm, fs, path } = T;

  console.log("\n2. The market's doors, the wiring and the styles");
  const MK = R("src/s2/js/market.js");
  const src = slice(MK, "  function lRemove(pid, code) {", "  /* v5.34: the club on turn passes");
  const calls = [];
  const m = vm.createContext({ ROSTER: ["rosters", "tenures", "signups"], idOf: (c) => ({ BOS: id(100) })[c] || null,
    no: (code, text) => Promise.resolve({ ok: false, problems: [{ code, text }] }), dbAct: (rpc, args, sections) => { calls.push({ rpc, args, sections }); return Promise.resolve({ ok: true, data: { ok: true } }); } });
  vm.runInContext(src + "\nthis.lRemove = lRemove; this.lUndoRemoval = lUndoRemoval;", m, { filename: "market.js (remove)" });
  const r1 = await m.lRemove(id(500), "XXX"), r2 = await m.lRemove(id(500), "BOS"), r3 = await m.lUndoRemoval(null), r4 = await m.lUndoRemoval(id(810));
  A("S2.market.remove: no club, no call, and the page is told", !r1.ok && r1.problems[0].text === "Choose the player and the club.");
  A("...otherwise one call to office_remove_player with the player and the club's id; the rosters, stints and sign-ups are read again after it",
    r2.ok && same(calls[0], { rpc: "office_remove_player", args: { p_profile: id(500), p_team: id(100) }, sections: ["rosters", "tenures", "signups"] }), JSON.stringify(calls[0]));
  A("S2.market.undoRemoval: no removal, no call", !r3.ok && r3.problems[0].text === "There is no removal to undo.");
  A("...otherwise one call to office_undo_removal with the removal, the same sections read again",
    r4.ok && calls.length === 2 && same(calls[1], { rpc: "office_undo_removal", args: { p_removal: id(810) }, sections: ["rosters", "tenures", "signups"] }), JSON.stringify(calls));
  A("...both exported beside the office's assignment, and named in the market's API notes", MK.includes("    remove: lRemove, undoRemoval: lUndoRemoval,   /* v5.67: the office's removal from a club, and its undo */")
    && MK.includes("     remove(pid, club) -> the league office's removal of a player from a club's roster (v5.67)") && MK.includes("     undoRemoval(removalId) -> puts the player back from that removal, on the same contract (v5.67)"));
  A("the desk wires Remove and Undo, and Rostered draws the commissioner's rows",
    DK.includes('      case "person-remove": personRemove(t.dataset.pid); break;   /* v5.67 */') && DK.includes('      case "person-undo": personUndo(t.dataset.pid, t); break;   /* v5.67 */')
    && DK.includes('    if (f === "active" && rostLive()) return rostBody(q);   /* v5.67: the commissioner\'s Remove and Undo */'));
  A("...the visit's removals are the member's own (LV, which a change of member replaces), and an assignment of the player again ends theirs",
    DK.includes("      removed: {} };\n  }\n  var LV = lvFresh(null);") && DK.includes("  function lvNow() { var w = myId(); if (LV.for !== w) LV = lvFresh(w); return LV; }")
    && slice(DK, "  function campAssign(pid, btn) {", "  function campOkLabel(el) {").includes("delete LV.removed[pid];   /* v5.67: a removal undone by assigning the player again is done with */"));
  const rp = slice(DK, "  function rostRepaint(pid, act) {", "  function pfCount(k) {");
  A("the list repaints in place (never a page reset), its chips count again, and focus lands on the row's new button only from that row's button",
    rp.includes('l.outerHTML = peopleBody("active", st.pq);') && !/router\(|S2\.route\(/.test(rp) && rp.includes('pfRecount("active"); pfRecount("camp");')
    && rp.includes('!!a.closest(".dk-cact")') && rp.includes("if (!here) { S2.keepFocus(draw); return; }") && rp.includes("landOn((row && ($('[data-act=\"' + act + '\"]', row) || $(\"[data-person]\", row))) || $('[data-pf=\"active\"]'));"));
  const css = R("src/s2/css/desk.css");
  A("the browser suite for the list, the sheet and Undo is in place (node tools/ui/run.cjs deskremove)", fs.existsSync(path.join(root, "tools/ui/deskremove.test.cjs")));
  A("the styles: the row keeps the People shape with a column for the button, from 700px the People columns plus 88px",
    css.includes(".dk-prow.dk-rostrow { grid-template-columns: 36px minmax(0, 1fr) auto auto; }") && css.includes("  .dk-rost-cm .dk-phead, .dk-rost-cm .dk-prow { grid-template-columns: 36px minmax(0, 1fr) 96px 44px 48px 44px 88px; }")
    && css.indexOf(".dk-prow.dk-rostrow {") < css.indexOf(".dk-rost-cm .dk-phead, .dk-rost-cm .dk-prow {"));
  A("...the name's link covers the row as on Camp (one set of rules for both), and the removed row is quiet",
    css.includes(".dk-rostrow .title::after, .dk-camprow .title::after { content: \"\"; position: absolute; inset: 0; }") && css.includes(".dk-rostrow:has(.title:focus-visible), .dk-camprow:has(.title:focus-visible) {")
    && css.includes(".dk-rgone .title { color: var(--muted); }") && css.includes(".dk-rseat { font: 500 .8125rem/1.2 var(--font); color: var(--muted); white-space: nowrap; }"));
  /* the lone "–" is the desk's mark for an empty cell (personRow drew it before v5.67), not punctuation */
  A("the page's new words keep the house rules: no dashes, no spaced hyphens", !DASHES.test((slice(DK, "  function pSub(p) {", "  function peopleBody(f, q) {") + rp).split('"–"').join("")) && !DASHES.test(slice(DK, "  var UNIT_WORDS = {", "  function rostRepaint(pid, act) {"))
    /* a spaced hyphen is looked for in the words a member reads (the string literals), not in the arithmetic */
    && !/ - /.test((slice(DK, "  function pSub(p) {", "  function peopleBody(f, q) {") + rp + slice(DK, "  var UNIT_WORDS = {", "  function rostRepaint(pid, act) {")).match(/"(?:[^"\\]|\\.)*"/g).join(" ")));

  console.log("\n3. The database record, its rehearsal and the grant audit");
  const sql = R("sql/2026-12-16-office-remove-player-v567.sql"), reh = R("sql/2026-12-16-office-remove-player-v567.rehearsal.sql");
  const head = sql.slice(0, sql.indexOf("\ndo $pre$")).replace(/\n-- ?/g, " ").replace(/\s+/g, " ");
  const rm = slice(sql, "create function public.office_remove_player(p_profile uuid, p_team uuid)", "end $function$;");
  const un = slice(sql, "create function public.office_undo_removal(p_removal uuid)", "end $function$;");
  const definer = /returns jsonb\nlanguage plpgsql\nsecurity definer\nset search_path to ''\nas \$function\$/;
  A("office_remove_player: a DEFINER with an empty search_path that refuses anyone but a commissioner first, in words (42501)",
    definer.test(rm) && rm.indexOf("if not public.is_commissioner() then") > 0 && rm.indexOf("if not public.is_commissioner() then") < rm.indexOf("v_season := public.current_season_id();")
    && rm.includes("raise exception 'Only a commissioner can remove a player from a club.' using errcode = '42501';"));
  A("...under the club's lock it reads the spot, refuses a player not on a roster, on another club, or holding a seat (Rule 2.6), in words",
    rm.indexOf("perform public._market_club_lock(p_team);") > 0 && rm.indexOf("perform public._market_club_lock(p_team);") < rm.indexOf("select rs.* into v_spot from public.roster_spots rs")
    && rm.includes("hint = 'not_rostered'") && rm.includes("hint = 'moved'") && rm.includes("hint = 'seat_holder'")
    && rm.includes("select case when t.owner_profile_id = p_profile then 'Owner' when t.gm_profile_id = p_profile then 'GM'"));
  A("...removes through the league office's own door, clears the reason it leaves set, finds the archive row or fails loud, and writes the audit row",
    rm.indexOf("hint = 'seat_holder'") < rm.indexOf("perform public.admin_remove_from_roster(p_profile, v_season);") && rm.includes("perform set_config('app.roster_reason', '', true);")
    && rm.includes("if v_removal is null then raise exception") && rm.includes("perform public.log_admin_action('office_remove_player', 'roster_spot', v_spot.id::text,"));
  A("...and answers whether a Rule S2.4 draw follows, read with check_roster_minimums' own tests", rm.includes("if v_spot.status = 'active' and public.market_on(v_season) and public._market_draft_done(v_season) then")
    && rm.includes("'draw', v_short > 0 and not public.moves_locked(v_season));"));
  A("office_undo_removal: a DEFINER, the commissioner first; only the office's own removal, not undone, this season",
    definer.test(un) && un.indexOf("if not public.is_commissioner() then") < un.indexOf("from public.roster_spot_removals x where x.id = p_removal")
    && un.includes("raise exception 'Only a commissioner can undo a removal.' using errcode = '42501';") && un.includes("hint = 'not_office'") && un.includes("hint = 'undone'") && un.includes("hint = 'season'"));
  A("...under the club's lock: refuses a stale removal, a player on a roster or up for bidding, a full roster and no cap room, counting the bids the club leads",
    un.indexOf("perform public._market_club_lock(r.team_id);") < un.indexOf("hint = 'stale'") && un.includes("hint = 'rostered'") && un.includes("hint = 'in_bidding'")
    && un.includes("v_st := public.market_club_state(r.team_id);") && un.includes("hint = 'no_spot'") && un.includes("hint = 'over_cap'") && un.includes("v_led := jsonb_array_length(coalesce(v_st->'leading', '[]'::jsonb));"));
  A("...refuses a player out of the training camp pool (market_pool once the market runs, else the sign-up and the ban) or out of the league Discord, and a club whose open spot its minimums need, each before the spot comes back",
    un.includes("if not exists (select 1 from public.market_pool(r.season_id) mp where mp.profile_id = r.profile_id) then") && count(un, "hint = 'not_in_pool'") === 2
    && un.includes("if public.market_on(r.season_id) and public._market_draft_done(r.season_id) then") && un.includes("and sr.status <> 'declined' and not coalesce(p.banned, false)) then")
    && un.includes("p.in_guild is false\n              and not exists (select 1 from public.guild_members g where g.profile_id = p.id and g.present)) then") && un.includes("hint = 'not_in_guild'")
    && un.includes("if public._market_min_blocked(r.season_id, r.team_id, public.pos_group(r.position)) then") && un.includes("hint = 'minimums'")
    && ["hint = 'not_in_pool'", "hint = 'not_in_guild'", "hint = 'minimums'"].every((h) => un.indexOf(h) > un.indexOf("perform public._market_club_lock(r.team_id);") && un.lastIndexOf(h) < un.indexOf("perform public.reinstate_roster_spot(p_removal);")));
  A("...puts the spot back through reinstate_roster_spot with notify_roster_add's club notice quieted, re-reads it or fails loud",
    un.includes("perform set_config('app.roster_notice', 'batch', true);\n  perform public.reinstate_roster_spot(p_removal);\n  perform set_config('app.roster_notice', '', true);")
    && un.includes("if v_spot.id is null then raise exception 'The undo did not put % back on the % roster.', v_name, v_club; end if;"));
  A("...reopens the stint the removal closed when no game came between, checking each write's row count",
    un.includes("if v_n < 1 then raise exception 'The undo found no stint for % on the % to replace.', v_name, v_club; end if;")
    && un.includes("if v_n <> 1 then raise exception 'The stint the removal of % closed could not be reopened.', v_name; end if;")
    && un.includes("and g.scheduled_at > r.removed_at and g.scheduled_at <= now())") && un.includes("where gs.profile_id = r.profile_id and g.scheduled_at > r.removed_at)) then"));
  A("...tells the club in its own notice, and names a replacement drawn meanwhile", un.includes("perform public.club_notify(r.team_id, 'sign', 'Back on the roster: ' || v_name") && un.includes("'stint', case when v_old.id is null then 'new' else 'reopened' end, 'drawn', v_drawn);"));
  A("the record catches no error anywhere (a caught error would commit what came before it)", !/exception\s+when/i.test(sql));
  A("grants: authenticated and the service role only, on both doors",
    sql.includes("revoke all on function public.office_remove_player(uuid, uuid) from public, anon, authenticated;\ngrant execute on function public.office_remove_player(uuid, uuid) to authenticated, service_role;")
    && sql.includes("revoke all on function public.office_undo_removal(uuid) from public, anon, authenticated;\ngrant execute on function public.office_undo_removal(uuid) to authenticated, service_role;"));
  A("the generic bell is patched on full anchors, each of which must match once: no second bell for the office's removal",
    sql.includes("v_old1 text := $o$  perform public.create_notification(old.profile_id, 'waive', 'Roster move',$o$;") && sql.includes("if n <> 1 then raise exception 'v5.66 office removal: the notify_roster_remove bell anchor matched % times', n; end if;")
    && sql.includes("  if coalesce(current_setting('app.roster_reason', true), '') <> 'removed by the league office' then"));
  A("...nor any player the league office removed from that club this season and has not put back (two removed together, or one removed earlier)",
    sql.includes("         and not exists (select 1 from public.roster_spot_removals x where x.season_id = p_season and x.team_id = r.team_id\n                           and x.profile_id = mp.profile_id and x.reason = 'removed by the league office' and x.reinstated_at is null)\n$n$;"));
  A("...and the draw never hands a club back the player whose departure owes it", sql.includes("         and mp.profile_id is distinct from r.departed_profile_id\n") && sql.includes("if n <> 1 then raise exception 'v5.66 office removal: the _market_draw_shortfalls anchor matched % times', n; end if;"));
  A("the record starts by checking every function it calls or patches against the definition it was written for, and ends in self-checks",
    sql.includes("do $pre$") && (slice(sql, "do $pre$", "end $pre$;").match(/is distinct from '[0-9a-f]{32}'/g) || []).length === 8 && sql.includes("do $chk$")
    && sql.includes("raise exception 'v5.66 check: notify_roster_remove does not guard the generic bell once, before it';") && sql.includes("raise exception 'v5.66 check: a patched function''s security, search_path or grants changed';"));
  A("the header records the rehearsal's passes, the migration applied and the audit's zero rows",
    head.includes("REHEARSAL (2026-12-16, main session, one transaction on the live database, rolled back by a closing raise;") && head.includes("T3b C undid it: ok, stint reopened")
    && head.includes("T7 C removed PB through the door") && head.includes("T14 C removed PB and PB2 together: short 2, both in the pool, two draws owed;")
    && head.includes("T16 P's sign-up deleted: refused, not_in_pool. T17 P out of the league Discord (in_guild false, not present, the sign-up kept): refused, not_in_guild.")
    && head.includes("the undo of PD refused, minimums,") && head.includes("Result, 2026-12-17 (third run): REHEARSAL OK (rolled back)") && head.includes("Applied as migration v566_office_remove_player") && head.includes("Numbering: built as v5.66, ships as v5.67") && head.includes("tools/sql/grant-audit.sql returned zero rows"));
  A("the record's words keep the house rules: no dashes, no spaced hyphens", !DASHES.test(sql) && !/ - /.test(head));
  const car = (reh.match(/-- >>> record\n([\s\S]*?)-- <<< record/) || [])[1] || "";
  A("the rehearsal carries the record from do $pre$ on, byte for byte", !!car && car === sql.slice(sql.indexOf("do $pre$")), car.length + " vs " + sql.slice(sql.indexOf("do $pre$")).length);
  const rh = reh.replace(car, "").match(/exception\s+when\s+[^\n]*/gi) || [];
  A("...a pass undoes itself only by SQLSTATE ZZ001 and an expected refusal is caught only by its own code (42501, 23514)",
    rh.length >= 10 && rh.every((h) => /^exception when sqlstate '(ZZ001|42501|23514)' then/.test(h)), JSON.stringify(rh));
  A("...and it ends in an uncaught raise, so the whole call rolls back", /raise exception 'REHEARSAL OK \(rolled back\): B %; A %', b, a;\nend \$end\$;\s*$/.test(reh) && !/\bcommit\b/i.test(reh.replace(car, "")));
  const cr = require(path.join(root, "tools/sql/client-rpcs.cjs")), audit = R("tools/sql/grant-audit.sql");
  A("the audit's client list holds both doors, so a lost grant shows (check 4b)", ["office_remove_player", "office_undo_removal"].every((x) => cr.calls(root).s2.indexOf(x) >= 0 && cr.listed(audit).all.indexOf(x) >= 0));

  console.log("\n4. The rulebook and the changelog");
  const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
  vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
  const rb = ctx.CG.CONTENT.rulebook;
  const secOf = (sid) => ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((x) => x.id === sid) || { paragraphs: [] };
  const s = (sid) => secOf(sid).paragraphs.join(" ");
  const POWER = "A commissioner may also remove a player from a club's roster at any time during Season 2, except a player who holds a seat in the club's management, who must first be removed from that seat (Rule 2.6).";
  const UNDO = "A commissioner may undo a removal during the same season while the player remains in the training camp pool, unless the player is up for bidding (Rule S2.6) or is not a member of the league Discord; the undo is refused when the club's roster is full, when the player's salary would take the club over the salary cap, or when it would leave the club unable to meet the minimums of this rule, in each case counting any player the club is leading for in a bidding event then under way (Rule S2.6). The player then returns to the club on the same contract, with the same salary, position and number; a player drawn in the meantime remains on the club, and a lineup from which the removal took the player is not restored.";
  const NODRAW = "The draw never places on a club a player whom the league office removed from that club during the season, unless the removal has been undone.";
  /* v6.14 (audit of 2026-12-22, rulesA-11): the removal sentence of ruling (A) is a standing rule, so its words "in Season 2"
     are deleted (Rule S2.4 keeps the Season 2 detail). Ruling (A) itself is unchanged: the removed player joins the pool,
     never waivers, and the draw never puts them back. The checks that held the sentence with those words now hold that
     the words (R25old) are GONE and that the kept sentence stays, in the same place and once in the Season 2 site's copy. */
  const R25 = "A player the league office removes from a club's roster joins the training camp pool without passing through waivers; the draw of Rule S2.4 may place the player on another club, but not back on the club from which the player was removed.";
  const R25old = "removes from a club's roster in Season 2 joins";
  const R22 = "a player leaves a club's roster through waivers or the league office's removal (Rule S2.4), and players without a club form the training camp pool (Rule S2.5)";
  A("Rule S2.4 (rendered, basic format): a commissioner may remove a player from a club's roster, never a seat holder until the seat is vacated (Rule 2.6)", count(s("S2.4"), POWER) === 1);
  A("...the player joins the pool, the contract and its cap hit end, the record stays; a club left short gets the draw, none after the deadline",
    s("S2.4").includes("The removed player joins the training camp pool, the player's contract ends and its salary no longer counts against the club's salary cap, and the player's games and statistics remain on record.")
    && s("S2.4").includes("A club that a removal leaves below a minimum of this rule is restored by the draw described above, which is not made after the movement deadline (Rule 2.4)."));
  A("...the undo and its limits, and notice and publication of both", count(s("S2.4"), UNDO) === 1 && s("S2.4").includes("The club and the player are notified of a removal and of its undoing, and both are published with the league's transactions."));
  A("...the draw never returns a removed player to that club while the removal stands, said after the draw's sentence",
    count(s("S2.4"), NODRAW) === 1 && s("S2.4").indexOf(NODRAW) === s("S2.4").indexOf("which is not made after the movement deadline (Rule 2.4).") + "which is not made after the movement deadline (Rule 2.4). ".length);
  A("...and the undo's old wording is gone (the conditions before the review, and \"as though the removal had not been made\")",
    !s("S2.4").includes("as though the removal had not been made") && !s("S2.4").includes("provided the club has a roster spot and room under the salary cap"));
  A("...in the commissioner's paragraph, after the assignment, which is unchanged; the draw's paragraph unchanged too",
    secOf("S2.4").paragraphs.length === 2 && secOf("S2.4").paragraphs[1].indexOf("A commissioner may assign a player in the training camp pool (Rule S2.5) to a club at any time during Season 2") === 0
    && secOf("S2.4").paragraphs[1].indexOf(POWER) > secOf("S2.4").paragraphs[1].indexOf("Only a commissioner may make an assignment.") && /No draw is made after the movement deadline \(Rule 2\.4\)\.$/.test(secOf("S2.4").paragraphs[0])
    && secOf("S2.4").paragraphs[0].includes("or the player's removal by the league office or a commissioner) is restored by a random draw"));
  /* the wording the commissioner's hub asked for with the ruling (2026-12-17): the league office's removal, Rule 2.6 being where
     "A commissioner may move, remove or edit any player at any time" */
  A("Rule S2.5: a rostered player joins the pool by waivers or by the league office's removal, and the stale sentence is gone",
    s("S2.5").includes("A player on a club's roster joins the training camp pool only by being placed on waivers or by the league office's removal (Rule 2.6).") && !s("S2.5").includes("only by being placed on waivers. ") && secOf("S2.5").paragraphs.length === 3);
  A("Rule 2.5: a removed player goes to the pool without passing through waivers, and the draw may place them on another club but not back on theirs (a standing rule, no \"in Season 2\")",
    s("2.5").includes("no club signs a waived player. " + R25) && !s("2.5").includes(R25old) && !s("2.5").includes("without passing through waivers (Rule S2.4)."));
  A("Rule 2.2: in Season 2 a player leaves a club's roster through waivers or the league office's removal", count(s("2.2"), R22) === 1 && !s("2.2").includes("a player leaves a club's roster through waivers, and"));
  A("the changed sections keep the house rules: no dashes, neutral pronouns", ["S2.4", "S2.5", "2.5", "2.2"].every((x) => !DASHES.test(s(x)) && !/\b(he|his|him|she|her)\b/.test(s(x))));
  const S2RB = R("src/s2/js/rulebook.js");
  A("the Season 2 site's copy of the book carries the new text (src/s2/js/rulebook.js)", count(S2RB, POWER) === 1 && count(S2RB, UNDO) === 1 && S2RB.includes("only by being placed on waivers or by the league office's removal (Rule 2.6).")
    && count(S2RB, NODRAW) === 1 && count(S2RB, R25) === 1 && !S2RB.includes(R25old) && count(S2RB, R22) === 1 && !S2RB.includes("as though the removal had not been made"));
  const log = (rb.changelog || []).find((x) => x.version === "5.67"), logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
  A("the changelog has a 5.67 entry dated 2026-12-17, its keys in the order the build reads", !!log && log.dateIso === "2026-12-17" && same(Object.keys(log), ["version", "dateIso", "summary", "items"]), JSON.stringify(log && Object.keys(log)));
  A("...it says what changed: People, Remove, the training camp pool, Undo, the seat, the draw, Rules S2.4 and S2.5",
    /People/.test(logT) && /Remove/.test(logT) && /training camp pool/.test(logT) && /Undo/.test(logT) && /seat/.test(logT) && /draw/.test(logT) && /Rule S2\.4/.test(logT) && /Rule S2\.5/.test(logT), logT);
  A("...and keeps the house rules: no dashes, no spaced hyphens", !!log && !DASHES.test(logT) && !/ - /.test(logT));
}
