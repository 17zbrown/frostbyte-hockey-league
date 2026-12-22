/* v5.11: the Season 2 site reads a club's membership per season. Run: node tools/season-clubs-site-v511.test.cjs
   The rulings (commissioner, 2026-12-05): "Our 7 teams for season 2 will be the following: Ottawa Senators, Boston Bruins,
   Florida Panthers, New York Islanders, Columbus Blue Jackets, Chicago Blackhawks, Colorado Avalanche, Carolina
   Hurricanes" (all eight); "Keep S1 history intact"; "do not display the old team IDs publicly on the site or discord";
   "remove conferences for season 2. The top 4 teams in points make the playoffs and the bracket will be 1 v4 and 2 v 3".
   s2_league returns every club with its seasons ([{n, division}], public.team_seasons) and each season row's
   playoff_field; js/model.js keeps every club (M.allTeams), the season on screen's (M.teams) and the current season's
   (M.clubsNow). This file builds the model on a made-up league of fourteen clubs (codes only, no member and no id from
   production), runs the schedule generator on Season 2's one group, reads its clubs through public.season_club_ids, and
   measures the map's pins for both seasons. When a check fails, fix the code, never the check. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const REPO = path.resolve(__dirname, ".."), JS = path.join(REPO, "src/s2/js");
const R = (f) => fs.readFileSync(path.join(REPO, f), "utf8");
let n = 0, fail = 0;
const A = (name, cond, info) => { n++; if (cond) console.log("PASS " + name); else { fail++; console.log("FAIL " + name + (info !== undefined ? " :: " + JSON.stringify(info).slice(0, 400) : "")); } };
const clone = (x) => JSON.parse(JSON.stringify(x));

/* ------------------------------------------------------------------ a made-up league in s2_league's shape */
const id = (k) => "00000000-0000-4000-8000-" + String(k).padStart(12, "0");
const S1C = [["BOS", "East"], ["DET", "East"], ["NYI", "East"], ["PIT", "East"], ["DAL", "West"], ["SEA", "West"], ["UTA", "West"], ["VAN", "West"]];
const NEW = ["OTT", "FLA", "CBJ", "CHI", "COL", "CAR"];
const S2C = ["BOS", "NYI"].concat(NEW);
const teams = S1C.map((x, i) => ({ id: id(100 + i), code: x[0], city: x[0] + " City", name: x[0] + "s", division: x[1], color: "#123456", color2: "#654321", logo_url: null, founded_season: 1,
  seasons: [{ n: 1, division: x[1] }].concat(S2C.indexOf(x[0]) >= 0 ? [{ n: 2, division: null }] : []) }))
  .concat(NEW.map((c, i) => ({ id: id(200 + i), code: c, city: c + " City", name: c + "s", division: null, color: "#abcdef", color2: "#fedcba", logo_url: null, founded_season: 2, seasons: [{ n: 2, division: null }] })));
const row = (num, status, field, extra) => Object.assign({ id: id(num), number: num, name: "Season " + num, status: status, format: "basic", weeks: 6, nights_per_week: 3, night_slots: "21:00,21:35,22:10",
  trade_deadline_week: 4, roster_max: num === 1 ? 15 : 12, salary_cap: 30000000, draft_rounds: 9, playoff_min_gp: num === 1 ? 14 : 6, skip_holidays: ["christmas-day"], playoff_field: field,
  /* v5.45: s2_league's season rows carry quota_min from public.season_rules, as production answers it (null for Season 1) */
  quota_min: num === 1 ? null : { F: 6, D: 4, G: 1 },
  starts_at: num === 1 ? "2026-09-24T01:00:00+00:00" : "2026-12-17T02:00:00+00:00", draft_at: num === 1 ? "2026-09-20T01:00:00+00:00" : "2026-12-13T02:00:00+00:00",
  owner_app_deadline: num === 1 ? null : "2026-11-29T04:59:00+00:00", registration_deadline: num === 1 ? null : "2026-12-12T04:59:00+00:00" }, extra || {});
const SEASONS = [row(1, "complete", null), row(2, "upcoming", 4)];
const SECTIONS = ["league", "teams", "seasons", "config", "games", "box", "pct", "rosters", "ratings", "people", "career", "honors", "tenures", "signups", "suspensions", "draft"];
function body(season, games) {
  /* v5.25: s2_league sends site_season (public.site_season_number()); every S2 club here has an Owner seat to come, so 2 */
  return { generated: "2026-12-05T20:00:00Z", source: "live", season: season, site_season: 2, sections: SECTIONS.slice(), pulse: null,
    league: { leagues: [{ code: "CGHL", name: "Chel Gaming Hockey League", sort_order: 1 }], divisions: [{ name: "East", sort_order: 1 }, { name: "West", sort_order: 2 }] },
    teams: clone(teams), seasons: clone(SEASONS), config: {}, games: games || [], box: { cols: [], byGame: {} }, pct: { min_gp: 6 }, rosters: { spots: [], contracts: [] }, ratings: [], people: [],
    career: {}, honors: [], tenures: [], signups: [], suspensions: [], draft: {} };
}
/* two Season 2 finals, so the one table ranks on real points: OTT beats BOS, CAR beats FLA in overtime */
const g2 = [{ id: id(901), week: 1, stage: "regular", scheduled_at: "2026-12-17T02:00:00Z", status: "final", home: "OTT", away: "BOS", home_team_id: id(200), away_team_id: id(100), home_score: 4, away_score: 1, went_ot: false, voided: false },
  { id: id(902), week: 1, stage: "regular", scheduled_at: "2026-12-17T02:35:00Z", status: "final", home: "CAR", away: "FLA", home_team_id: id(205), away_team_id: id(201), home_score: 3, away_score: 2, went_ot: true, voided: false }];

const ENGINE = R("src/s2/js/cg-engine.js"), MODEL = R("src/s2/js/model.js");
function build(b) {
  const ctx = { console: { log() {}, warn() {}, error: (...a) => ctx.errors.push(a.join(" ")) }, errors: [], Intl, Date, Math, Object, Array, String, Number, JSON, Set, Map };
  ctx.window = ctx; vm.createContext(ctx);
  ctx.S2 = { data: { source: "live", body: b, archive: null } };
  vm.runInContext(ENGINE, ctx, { filename: "cg-engine.js" });
  vm.runInContext(MODEL, ctx, { filename: "model.js" });
  return ctx;
}

(async () => {
  console.log("## Season 2 on screen: its eight clubs, one table, the top four");
  const L2 = build(body(2, g2)), M2 = L2.S2.M, CG = L2.S2.CG;
  A("Season 2 builds with no error logged", L2.errors.length === 0, L2.errors);
  A("M.allTeams keeps every club the league has had (fourteen), so history and crests resolve", M2.allTeams.length === 14 && !!M2.team("DAL") && M2.team("DAL").full === "DAL City DALs" && M2.teamById(id(104)) === M2.team("DAL"));
  A("M.teams is the season on screen's eight, M.clubsNow the current season's eight (the same while Season 2 is on screen)",
    JSON.stringify(M2.teams.map((t) => t.code).sort()) === JSON.stringify(S2C.slice().sort()) && M2.clubsNow.length === 8 && M2.clubsNow.every((t) => M2.teams.indexOf(t) >= 0), M2.teams.map((t) => t.code));
  A("the current season is Season 2 (upcoming, the lowest not complete), as current_season_id() picks it", M2.currentSeason === 2);
  A("Season 2 has no divisions: no division names, every club's division null, and the place phrase is the league", M2.divided === false && M2.league.divisions.length === 0 && M2.teams.every((t) => t.division === null) &&
    M2.inTable(null) === "the league" && M2.inTable("East") === "the East");
  A("a departed club keeps its Season 1 division by season (t.divs), and is in no Season 2 list", M2.team("DAL").divs[1] === "West" && M2.team("DAL").division === null && M2.clubsNow.indexOf(M2.team("DAL")) < 0);
  A("the live engine counts Season 2's clubs only (CG.TEAMS)", JSON.stringify(CG.TEAMS.map((t) => t.code).sort()) === JSON.stringify(S2C.slice().sort()), CG.TEAMS.map((t) => t.code));
  const divs = M2.standings("division"), lg = M2.standings("league");
  A("one table of eight, ranked on points: OTT first, CAR second (an overtime win), BOS and FLA level last on the ladder's tail", divs.length === 1 && divs[0].division === null && divs[0].rows.length === 8 &&
    divs[0].rows[0].code === "OTT" && divs[0].rows[1].code === "CAR" && lg.length === 8, divs[0].rows.map((r) => r.code + r.pts));
  const f = M2.playoffFormat;
  A("the playoff format is the row's playoff_field: four in points, two rounds (semi-final, final), cut after fourth", f.field === 4 && f.perDiv === null && f.cut === 4 && f.rounds === 2 &&
    JSON.stringify(f.roundNames) === JSON.stringify(["semi-final", "final"]) && M2.cutLine.after === 4 && M2.cutLine.label === "Top 4 in points make the playoffs", f);
  A("the format in words is the ruling's", f.say === "The top four clubs in points qualify. First plays fourth and second plays third, and the two winners meet in the final.", f.say);
  const P = M2.standings("playoffs"), r1 = P.divisions[0].rounds[0];
  A("the projected bracket seeds 1 v 4 and 2 v 3 from the table, then the final", P.divisions.length === 1 && P.divisions[0].rounds.length === 1 && r1.name === "semi-final" && !r1.bye &&
    r1.series.length === 2 && r1.series[0].high.code === divs[0].rows[0].code && r1.series[0].low.code === divs[0].rows[3].code && r1.series[1].high.code === divs[0].rows[1].code &&
    r1.series[1].low.code === divs[0].rows[2].code && P.final.name === "final", r1.series.map((x) => [x.high && x.high.code, x.low && x.low.code]));
  A("the first four hold playoff spots, the fifth does not (rankDiv's line at the field)", divs[0].rows.slice(0, 4).every((r) => r.inPlayoffs) && divs[0].rows.slice(4).every((r) => !r.inPlayoffs));
  L2.S2.has = () => false;
  const ix = L2.S2.searchIndex().filter((x) => x.icon === "clubs" && /^#\/club\//.test(x.href)), hint = (c) => (ix.filter((x) => x.href === "#/club/" + c)[0] || {}).hint;
  A("the search lists the eight with no division, then the departed six as Season 1 clubs", ix.length === 14 && hint("OTT") === "OTT" && hint("DAL") === "Season 1 club · DAL", ix.map((x) => x.hint));
  A("the setup step names the row's format", (M2.control.setup.filter((s) => s.key === "playoffs")[0] || {}).detail.indexOf("The top four in points, two rounds, best of seven") === 0, (M2.control.setup.filter((s) => s.key === "playoffs")[0] || {}).detail);

  console.log("## Season 1 on screen: its eight clubs, East and West, unchanged");
  const L1 = build(body(1, [])), M1 = L1.S2.M;
  A("Season 1 builds with no error logged", L1.errors.length === 0, L1.errors);
  A("M.teams is Season 1's eight with their divisions; M.clubsNow stays Season 2's eight (the tools never follow ?season=1)",
    JSON.stringify(M1.teams.map((t) => t.code + t.division).sort()) === JSON.stringify(S1C.map((x) => x[0] + x[1]).sort()) && JSON.stringify(M1.clubsNow.map((t) => t.code).sort()) === JSON.stringify(S2C.slice().sort()));
  A("two divisions, three a division, the division-format words", M1.divided && JSON.stringify(M1.league.divisions) === '["East","West"]' && M1.playoffFormat.field === null && M1.playoffFormat.perDiv === 3 &&
    M1.playoffFormat.cut === 3 && M1.cutLine.label === "Top 3 in each division make the playoffs" && /first seed in each division has a bye/.test(M1.playoffFormat.say));
  A("the standings are two division tables of four", M1.standings("division").map((d) => d.division + d.rows.length).join() === "East4,West4");
  A("Ottawa, a Season 2 club, is a known club but not on Season 1's table", !!M1.team("OTT") && M1.teams.indexOf(M1.team("OTT")) < 0 && L1.S2.CG.TEAMS.every((t) => t.code !== "OTT"));

  console.log("## the contract: a club without its seasons is an error, never every season");
  let msg = ""; try { const b = body(2, []); delete b.teams[3].seasons; build(b); } catch (e) { msg = e.message; }
  A("s2_league without a club's seasons is refused, naming public.team_seasons", /PIT carries no seasons \(public\.team_seasons, v5\.11\)/.test(msg), msg);

  console.log("## the schedule generator: Season 2's clubs, one group, as even as Season 1's");
  const noop = () => {};
  const SX = { esc: (s) => String(s == null ? "" : s), fmt: String, words: String, COMMITTEE_DEFS: [], committeeCovers: () => "", page: noop, carry: { register: noop, op: (nm, fn) => fn }, ic: () => "", chev: () => "", $: () => null, $$: () => [], on: noop };
  const win = { S2: SX, addEventListener: noop, removeEventListener: noop, requestAnimationFrame: noop };
  const cx = { window: win, S2: SX, document: { addEventListener: noop, querySelectorAll: () => [] }, console, Intl, Date, Math, Object, Array, String, Number, JSON, setTimeout, clearTimeout, Promise,
    Element: function () {}, getComputedStyle: () => ({}), CSS: { escape: String } };
  win.window = win; vm.createContext(cx);
  for (const file of ["src/s2/js/cg-engine.js", "src/s2/js/pages/control.js"]) vm.runInContext(R(file), cx, { filename: file });
  const S2row = Object.assign({}, SEASONS[1], { skip_holidays: [] });
  const out = SX._control.genRun(S2row, S2C.map((c) => ({ id: M2.team(c).id, code: c, division: null })), []);
  const per = {}, meet = {};
  out.rows.forEach((r) => { per[r.home_team_id] = (per[r.home_team_id] || 0) + 1; per[r.away_team_id] = (per[r.away_team_id] || 0) + 1; const k = [r.home_team_id, r.away_team_id].sort().join("|"); meet[k] = (meet[k] || 0) + 1; });
  const mv = Object.values(meet), byNight = {};
  out.rows.forEach((r) => { const k = r.scheduled_at.slice(0, 10) + [r.home_team_id, r.away_team_id].sort().join("|"); byNight[k] = (byNight[k] || 0) + 1; });
  A("eight clubs and no divisions: it builds 216 games and refuses nothing", !out.refused && out.rows.length === 216, out.refused);
  A("every club plays 54, and every pair meets 7 or 8 times (the circle rotation weighs no division)", Object.keys(per).length === 8 && Object.values(per).every((v) => v === 54) && Object.keys(meet).length === 28 && Math.max(...mv) - Math.min(...mv) <= 1, { per, mv });
  A("no pair meets twice on one night", Object.values(byNight).every((v) => v === 1));

  console.log("## the generator reads Season 2's clubs through public.season_club_ids");
  const MM = { generated: "g", control: { season: (k) => (k === 2 ? { settings: Object.assign({}, S2row) } : null) }, allTeams: M2.allTeams, teamById: M2.teamById, team: M2.team, view: { season: 2 }, setupSeason: 2, games: [] };   /* v5.25: Season setup reads the model's setup season */
  SX.M = MM;
  const answers = (ids) => {
    const asked = [];
    SX.ensureSb = () => ({});
    SX.rd = (q) => Promise.resolve(q({
      rpc: (name, args) => { asked.push(name + ":" + args.p_season); return ids; },
      from: (table) => { const chain = { t: table, select() { return chain; }, eq() { return chain; }, limit() { return []; }, maybeSingle() { return S2row; } };
        return table === "teams" ? { select: (cols) => { asked.push("teams:" + cols); return teams.map((t) => ({ id: t.id, code: t.code })); } } : chain; } }));
    return asked;
  };
  let asked = answers(S2C.map((c) => M2.team(c).id));
  const inp = await SX._control.genInputs(2);
  A("one call of season_club_ids for the season's row, and the teams read carries no division", asked.indexOf("season_club_ids:" + S2row.id) >= 0 && asked.indexOf("teams:id,code") >= 0, asked);
  A("only Season 2's eight are handed to the generator; DAL, DET, PIT, SEA, UTA and VAN are never scheduled", JSON.stringify(inp.teams.map((t) => t.code).sort()) === JSON.stringify(S2C.slice().sort()) && inp.teams.every((t) => t.division === null), inp.teams.map((t) => t.code));
  answers(null);
  let err = ""; try { await SX._control.genInputs(2); } catch (e) { err = e.message; }
  A("no answer from season_club_ids generates nothing, and says so", /did not say which clubs play Season 2/.test(err), err);
  answers(S2C.map((c) => M2.team(c).id).concat([id(999)]));
  err = ""; try { await SX._control.genInputs(2); } catch (e) { err = e.message; }
  A("a listed club the teams read does not return generates nothing (no partial league is scheduled)", /lists 9 clubs but the league returned 8/.test(err), err);
  /* v5.11 (review 2026-12-05, should-fix 8): the answer is read as shared/roles.mjs seasonClubs reads it */
  asked = answers(S2C.map((c) => ({ season_club_ids: M2.team(c).id })));
  const inpRows = await SX._control.genInputs(2);
  A("{season_club_ids} rows are read like bare uuids: the same eight", JSON.stringify(inpRows.teams.map((t) => t.code).sort()) === JSON.stringify(S2C.slice().sort()), inpRows.teams.map((t) => t.code));
  answers([]);
  err = ""; try { await SX._control.genInputs(2); } catch (e) { err = e.message; }
  A("an empty answer generates nothing, and says so", /lists no clubs for Season 2/.test(err), err);
  answers([{ season_club_ids: null }]);
  err = ""; try { await SX._control.genInputs(2); } catch (e) { err = e.message; }
  A("an answer of empty rows is an empty answer", /lists no clubs for Season 2/.test(err), err);

  console.log("## the playoff card: the season's own rounds and round names (review 2026-12-05, must-fix 2)");
  const poWith = (p) => { MM.control.season = (k) => (k === 2 ? { settings: Object.assign({}, S2row), playoff: p } : null); };
  poWith(M2.control.season(2).playoff);
  A("Season 2 (playoff_field 4) has two rounds: the semi-finals, then the final", SX._control.poFormat().rounds === 2 && SX._control.poName(1) === "semi-finals" && SX._control.poName(2) === "final",
    [SX._control.poFormat().rounds, SX._control.poName(1), SX._control.poName(2)]);
  poWith(M1.control.season(1).playoff);
  A("a season in the two-division format (Season 1) keeps three rounds with the division names", SX._control.poFormat().rounds === 3 && SX._control.poName(1) === "division semi-finals" &&
    SX._control.poName(2) === "division finals" && SX._control.poName(3) === "final", [SX._control.poName(1), SX._control.poName(2), SX._control.poName(3)]);
  poWith(null);
  err = ""; try { SX._control.poFormat(); } catch (e) { err = e.message; }
  A("a season without its rounds is an error, never three rounds typed in", /carries no playoff rounds/.test(err), err);
  poWith(M2.control.season(2).playoff);

  console.log("## the source: every reader takes the right list");
  const src = {}; ["model.js", "pages/control.js", "pages/gamedesk.js", "pages/hq.js", "pages/tradebuild.js", "pages/camp.js", "pages/bidding.js", "pages/draft.js", "pages/desk.js", "flows.js",
    "pages/today.js", "pages/you.js", "pages/league.js", "pages/profile.js", "core.js", "abbr.js", "trade.js", "lobby.js"].forEach((f) => { src[f] = fs.readFileSync(path.join(JS, f), "utf8"); });
  A("s2_league's teams are read through S2.clubSeasons, the one reader of public.team_seasons", (src["model.js"].match(/S2\.clubSeasons\(t\)/g) || []).length >= 3 && /window\.S2\.clubSeasons = function/.test(src["model.js"]));
  /* v5.24: the archive count is kept (alg) so its season lines feed M.priorLines; the order is unchanged: count with the
     archive's clubs, close the season, then CG.TEAMS goes back to the season on screen's, last, in the same branch */
  A("the archive count restores CG.TEAMS to the season on screen's clubs", /const alg = count\(teams, clubsOf\(an\), archive, posHints\(archive\.tenures, null\)\);\n\s+closeFor\(an, alg, arr\(archive\.tenures\)\);\n\s+try \{ prior = [^\n]+\n\s+catch \(e\) \{[^\n]+\n\s+setTeams\(CG, clubsOf\(n\)\);\n\s+\}/.test(src["model.js"]));
  A("the generator no longer reads every teams row with its legacy division", !/from\("teams"\)\.select\("id,code,division"\)/.test(src["pages/control.js"]) && /c\.rpc\("season_club_ids", \{ p_season: row\.id \}\)/.test(src["pages/control.js"]));
  A("the club editor never writes teams.division (a division belongs to a season)", !/set\.division\s*=/.test(src["pages/control.js"]) && /No divisions this season/.test(src["pages/control.js"]));
  A("the club editor and the overview list the current season's clubs, their EA links kept only for those", /return Mm\.clubsNow\.map\(function \(t\) \{/.test(src["pages/control.js"]) && /Mm\.clubsNow\.forEach\(function \(t\) \{/.test(src["pages/control.js"]) &&
    /\(rows \|\| \[\]\)\.filter\(function \(t\) \{ return now\[t\.code\]; \}\)/.test(src["pages/control.js"]));
  A("the game desk keeps an EA id only for a current club", /ea: t\.ea_club_id == null \|\| !now\[t\.code\] \? null : String\(t\.ea_club_id\)/.test(src["pages/gamedesk.js"]));
  A("the playoff card counts and names its rounds from the season (poFormat), never three typed in", !/PO_NAMES/.test(src["pages/control.js"].replace(/\/\*[\s\S]*?\*\//g, "")) &&
    !/r >= 3|n < 3|" of 3 drawn"|poRounds\(\) >= 3/.test(src["pages/control.js"]) && /poRounds\(\) >= poFormat\(\)\.rounds/.test(src["pages/control.js"]) && (src["pages/control.js"].match(/poFormat\(\)\.rounds/g) || []).length >= 3 && /name = poName\(r\);/.test(src["pages/control.js"]));
  A("the playoff copy on the Control Center comes from the row (S2.playoffWords), never typed in", /esc\(S2\.playoffWords\(pf\)\)/.test(src["pages/control.js"]) && !/'<p class="t-sub">The first seed in each division has a bye/.test(src["pages/control.js"]));
  A("the tools that act on the current season list M.clubsNow (Team HQ, trades, camp, bidding, the draft, the desk's market, the owner form)",
    ["pages/hq.js", "pages/tradebuild.js", "pages/camp.js", "pages/bidding.js", "pages/draft.js", "pages/desk.js", "flows.js"].every((f) => /M\(?\)?\.clubsNow/.test(src[f]) && !/M\(?\)?\.teams\.(map|filter)\(function \(t\) \{ (return t\.code !== (w\.from|ST\.club)|var cs)/.test(src[f])));
  A("a lookup by id or code reads every club (M.teamById, M.allTeams)", /M\(\)\.teamById\(id\)/.test(src["trade.js"]) && /M\.teamById\(s\.teamId\)/.test(src["lobby.js"]) && /M\.allTeams\.forEach/.test(src["abbr.js"]) && /M\.teamById\(id\)/.test(src["pages/hq.js"]));
  A("the guest page's club bar is the current season's, its label from data", !/The Season 1 clubs/.test(src["pages/you.js"]) && /M\.clubsNow\.map\(function \(t\)/.test(src["pages/you.js"]) && !/"Season 1, division by division"/.test(src["pages/you.js"]));
  A("the header's crest rows are the season on screen's, one row when it has no divisions", /\(M\.divided \? M\.league\.divisions : \[null\]\)\.map\(function \(d, i\) \{\n      var id = "navD-"/.test(src["pages/league.js"]));
  A("no page prints a division it does not have (\"in the \" + a division name)", ["pages/today.js", "pages/league.js", "pages/profile.js", "pages/hq.js", "pages/tradebuild.js"].every((f) => !/" in the " \+ (r|st|A|H|sa|sb|t|fin|f|row)\.division/.test(src[f])));
  A("a closed season's division is that season's (the trophy room, the club page)", /t\.divs\[x\.season\]/.test(src["pages/league.js"]) && /team\.divs\[x\.season\]/.test(src["pages/profile.js"]) && /r\.division = r\.team \? r\.team\.divs\[n\]/.test(src["model.js"]));

  console.log("## the map: the six new cities, and no two pins touch in either season");
  const today = src["pages/today.js"];
  const lit = (name) => { const m = new RegExp("var " + name + " = (\\{[\\s\\S]*?\\});").exec(today); return m ? vm.runInNewContext("(" + m[1] + ")") : null; };
  const CITY = lit("CITY"), NUDGE = lit("NUDGE");
  A("Ottawa, Sunrise, Columbus, Chicago, Denver and Raleigh have a city and a place for the crest; Season 1's eight keep theirs",
    NEW.concat(S1C.map((x) => x[0])).every((c) => CITY && NUDGE && Array.isArray(CITY[c]) && Array.isArray(NUDGE[c])) && JSON.stringify(NUDGE.DAL) === "[0,-100]" && JSON.stringify(NUDGE.BOS) === "[0,-105]");
  /* the page's own projection, read from mapData */
  const proj = /var R = Math\.PI \/ 180[\s\S]*?var toXY = function \(ll\) \{[^\n]*\n/.exec(today);
  const geo = proj ? vm.runInNewContext(proj[0] + "({ toXY: toXY, W: W, H: H })") : null;
  A("the map's projection is read from today.js", !!geo && geo.W === 1000);
  /* today.css: a pin is clamp(30px, 6.2cqw, 58px) with a 7 px target ring; the code label 4 px off the disc, 11 px tall, below
     it unless the nudge points up */
  const clash = (codes, Wc) => {
    const s = Wc / geo.W, pin = Math.max(30, Math.min(58, 0.062 * Wc)), lw = 26, out = [];
    const P = codes.map((c) => { const p = geo.toXY(CITY[c]), nd = NUDGE[c], x = (p[0] + nd[0]) * s, y = (p[1] + nd[1]) * s, up = nd[1] < 0 && Math.abs(nd[1]) > Math.abs(nd[0]);
      return { c, x, y, r: (pin + 14) / 2, lab: up ? [x - lw / 2, y - pin / 2 - 15, x + lw / 2, y - pin / 2 - 4] : [x - lw / 2, y + pin / 2 + 4, x + lw / 2, y + pin / 2 + 15] }; });
    const cr = (c, r) => Math.hypot(Math.max(r[0] - c.x, 0, c.x - r[2]), Math.max(r[1] - c.y, 0, c.y - r[3])) < c.r;
    const rr = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    P.forEach((a, i) => P.slice(i + 1).forEach((b) => {
      if (Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r) out.push(a.c + "/" + b.c + " targets");
      if (cr(a, b.lab) || cr(b, a.lab)) out.push(a.c + "/" + b.c + " label");
      if (rr(a.lab, b.lab)) out.push(a.c + "/" + b.c + " labels");
    }));
    P.forEach((a) => { if (a.lab[1] < -4 || a.lab[3] > geo.H * s + 4) out.push(a.c + " label off the map"); });
    return out;
  };
  [336, 480, 880].forEach((Wc) => {
    const c1 = clash(S1C.map((x) => x[0]), Wc), c2 = clash(S2C, Wc);
    A("at " + Wc + " px no two pins, targets or code labels touch: Season 1 " + (c1.length ? c1.join(", ") : "clear") + ", Season 2 " + (c2.length ? c2.join(", ") : "clear"), !c1.length && !c2.length, { c1, c2 });
  });
  /* v5.21 (commissioner, 2026-12-10: "add the St Louis Blues to the league"): Season 2's clubs as they stand, the Blues among them.
     v5.27 (commissioner, 2026-12-11: "Change The Ottawa Senators to the Utah Mammoth."): the Mammoth take Ottawa's place, on
     their Season 1 pin, which now sits beside Colorado's (Colorado was not a Season 1 club, so the two never shared the map) */
  const S2NOW = ["BOS", "CHI", "COL", "FLA", "NYI", "SEA", "STL", "UTA"];
  A("v5.21: St. Louis has a city and a place for its crest, below the city", Array.isArray(CITY.STL) && JSON.stringify(NUDGE.STL) === "[0,95]");
  [336, 480, 880].forEach((Wc) => {
    const c3 = clash(S2NOW, Wc);
    A("v5.21: at " + Wc + " px no two of Season 2's eight pins touch now: " + (c3.length ? c3.join(", ") : "clear"), !c3.length, c3);
  });
  A("the heat dots glow around the clubs on the map, never every city the league has had", /var glow = codes\.filter/.test(today) && /mapData\(order\.map\(function \(t\) \{ return t\.code; \}\)\)/.test(today));

  console.log("\n" + (fail ? fail + " of " + n + " FAILED" : "all " + n + " passed"));
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL the run threw: " + (e && e.stack || e)); process.exit(1); });
