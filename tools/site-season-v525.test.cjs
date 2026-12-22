/* v5.25: the Season 2 site follows the season the commissioner ruled, not Season 2 by number.
   Run: node tools/site-season-v525.test.cjs
   The ruling (commissioner, 2026-12-10, on docs/audits/2026-12-10-season3-readiness-inventory.md): "the pages should
   follow the season currently running. If it is the off season, the pages should show the previous season until the new
   owners have been set, then it should move to the upcoming season. Sign ups and owner applications are different. After
   the current season's move deadline, signups and owner applications for the next season should open."
   Three seasons, each read once:
     the site season      public.site_season_number(), sent by s2_league as site_season, M.siteSeason: what pages show
     the current season   public.current_season_id(), M.currentSeason: what every write acts on
     the season taking sign-ups   the newest row with registration open (flip_season_status opens it when moves lock),
                          M.regSeason: sign-ups and owner applications
   This file reads the SQL record and the site's source, and builds js/model.js on a made-up league (codes only, no
   member and no id from production): Season 1 complete, Season 2 upcoming and taking sign-ups, then a Season 3 row as the
   season flip inserted it before v5.26 (no draft, puck drop, sign-up or owner dates; no draft rounds or playoff floor), the
   worst case a row can still be in. When a check
   fails, fix the code, never the check. */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const REPO = path.resolve(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(REPO, f), "utf8");
let n = 0, fail = 0;
const A = (name, cond, info) => { n++; if (cond) console.log("PASS " + name); else { fail++; console.log("FAIL " + name + (info !== undefined ? " :: " + JSON.stringify(info).slice(0, 400) : "")); } };
const clone = (x) => JSON.parse(JSON.stringify(x));
/* code with its comments taken out, so a check on what the code does is not met or broken by a comment about it */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/[^\n]*/g, "$1");

/* ------------------------------------------------------------------ the database record */
console.log("## the SQL record (applied as migration v524_site_season)");
const sql = R("sql/2026-12-10-site-season-v525.sql");
A("it quotes the ruling", sql.includes('"the pages should follow the season currently running. If it is the off season, the pages should show the previous') && sql.includes("season until the new owners have been set, then it should move to the upcoming season."));
A("site_season_number(): SECURITY DEFINER, empty search_path, one number", /create or replace function public\.site_season_number\(\)\s+returns integer\s+language sql\s+stable\s+security definer\s+set search_path to ''/.test(sql));
A("...the active season, else the upcoming one once every club in it has an Owner, else the newest complete one before it",
  sql.includes("when c.status = 'active' then c.number") && /exists \(select 1 from public\.team_seasons ts where ts\.season_id = c\.id\)\s+and not exists \(select 1 from public\.team_seasons ts join public\.teams t on t\.id = ts\.team_id\s+where ts\.season_id = c\.id and t\.owner_profile_id is null\) then c\.number/.test(sql)
  && sql.includes("else coalesce((select max(p.number) from public.seasons p where p.status = 'complete' and p.number < c.number), c.number)") && sql.includes("from public.seasons c where c.id = public.current_season_id()"));
A("...revoked from everyone, then granted to the API roles the league read runs as", sql.includes("revoke all on function public.site_season_number() from public, anon, authenticated;") && sql.includes("grant execute on function public.site_season_number() to anon, authenticated, service_role;"));
A("s2_league opens on it and sends it, two anchors each asserted once and the patch reversible",
  sql.includes("b1 text := $b$coalesce(p_season, public.site_season_number())$b$;") && sql.includes("b2 text := $b$'season', v_num, 'site_season', public.site_season_number(), 'sections'$b$;") &&
  /the s2_league season anchor matched % times/.test(sql) && /the s2_league body anchor matched % times/.test(sql) && /s2_league changed by more than the two anchors/.test(sql));
A("current_season_id() is not changed (writes keep acting on it)", !/create or replace function public\.current_season_id/.test(sql));
A("the rehearsal is recorded, rolled back, and nothing posts to Discord", /REHEARSAL/.test(sql) && /rolled back/.test(sql) && sql.includes("Nothing here posts to Discord.") && !/discord_http_post|net\.http_post/.test(sql));

/* ------------------------------------------------------------------ the site's source */
console.log("## the site reads each season once");
const S = {};
["model.js", "core.js", "flows.js", "trade.js", "survey.js"].forEach((f) => { S[f] = R("src/s2/js/" + f); });
fs.readdirSync(path.join(REPO, "src/s2/js/pages")).filter((f) => /\.js$/.test(f)).forEach((f) => { S["pages/" + f] = R("src/s2/js/pages/" + f); });
const model = S["model.js"], core = S["core.js"], flows = S["flows.js"];
A("the model takes the site season from the league read, and says so loudly when it is missing", /M\.siteSeason = num\(D\.site_season\);/.test(model) && /if \(!M\.siteSeason\) \{ if \(D\.source === "live"\) console\.error\(/.test(model));
A("...and the live read carries it through to the model", /season: n, site_season: body\.site_season,/.test(model));
A("the season taking sign-ups is the newest row with registration open", /M\.regSeason = \(SEASONS\.filter\(\(s\) => s\.registration_open\)\.slice\(-1\)\[0\] \|\| \{\}\)\.number \|\| null;/.test(model));
A("core.js keeps no rule of its own: both seasons are the model's", /function currentSeason\(\) \{ var m = S2\.M; return m \? rowFor\(m\.currentSeason\) : null; \}/.test(core) && /function siteSeason\(\) \{ var m = S2\.M; return m \? rowFor\(m\.siteSeason\) : null; \}/.test(core));
A("a page that belongs to the current season moves to the site season", /cur = siteSeason\(\), view = S2\.M && S2\.M\.view;/.test(core));
A("the season menu names the site season and does not list it again as an archive", /var cur = siteSeason\(\), out = \[/.test(core) && /s\.status === "complete" && !\(cur && s\.number === cur\.number\)/.test(core));
A("a write refused on another season names where the current one is", /S2\.currentSeasonAt = function/.test(core) &&
  /* v6.06: the helper answers a whole sentence a member can follow (it was a fragment, "without ?season in the address") */
  core.includes('"Open " + n + " from the Season menu, then try again." : "Add ?season=" + c.number + " to the address, then try again."') &&
  S["pages/hq.js"].includes('Its tools act on " + name + ". " + S2.currentSeasonAt())') && S["trade.js"].includes('(cur.name || "Season " + cur.number) + ". " + S2.currentSeasonAt())'));
A("owner applications are open from the moment a season takes sign-ups until its own deadline, a deadline not set yet leaving them open (as guard_owner_app_deadline does)",
  /return !!\(s && \(!s\.owner_app_deadline \|\| Date\.parse\(s\.owner_app_deadline\) > now\)\);/.test(flows));
A("the sign-up form names the season taking sign-ups", flows.includes('return signedUp() ? "Update your " + n + " sign-up" : "Register for " + n;') && /function regName\(\)/.test(flows));
/* v6.13 (two-way rules check, mirror-trades-6): the reader takes the database's answer and the override first; the deadline
   it falls back to is still the current season's own */
A("moves lock on the current season's deadline", /function movesLocked\(\) \{[\s\S]{0,700}var c = M\(\) && M\(\)\.cal\(M\(\)\.currentSeason\), d = c && !c\.deadlineProjected \? c\.deadline : null;/.test(flows));
A("Season setup works on the model's setup season, no longer a constant", /function setupN\(\) \{ return M\(\)\.setupSeason; \}/.test(S["pages/control.js"]) && !/SETUP_N/.test(code(S["pages/control.js"])));

console.log("## no page reads Season 2 by number where the season should follow (the inventory's 32 hits)");
const offenders = [];
Object.keys(S).forEach((f) => {
  if (f === "survey.js") return;   /* the Season 2 survey stays Season 2's (inventory decision D4) */
  const c = code(S[f]);
  [/M\.s2cal\b/, /\bcal\(2,/, /calText\(2,/, /\.season\(2\)/, /view\.season [!=]== 2\b/, /S2ROW/, /S2S\b/, /own\["2:pending"\]/].forEach((re) => { if (re.test(c)) offenders.push(f + " " + re); });
});
A("no M.s2cal, cal(2, ...), season(2), view.season === 2 or Season 2 row by number in the site's code", offenders.length === 0, offenders);
A("the Season 2 survey keeps its own Season 2 deadline on purpose", /S2\.M\.control\.season\(2\)/.test(S["survey.js"]));
A("Season 2's owner decision date stays a ruling of Season 2's alone", /ownersDecided: n === 2 \? CG\.etISO\("2026-12-05", "23:59"\) : null,/.test(model));

/* ------------------------------------------------------------------ the model, built */
const id = (k) => "00000000-0000-4000-8000-" + String(k).padStart(12, "0");
const CODES = ["BOS", "NYI", "OTT", "FLA"];
const teams = CODES.map((c, i) => ({ id: id(100 + i), code: c, city: c + " City", name: c + "s", division: null, color: "#123456", color2: "#654321", logo_url: null, founded_season: 1,
  seasons: [{ n: 1, division: null }, { n: 2, division: null }, { n: 3, division: null }] }));
const row = (num, status, extra) => Object.assign({ id: id(num), number: num, name: "Season " + num, status: status, format: "basic", weeks: 6, nights_per_week: 3, night_slots: "21:00,21:35,22:10",
  trade_deadline_week: 4, roster_max: num === 1 ? 15 : 12, salary_cap: num === 1 ? 25000000 : 30000000, draft_rounds: num === 1 ? 14 : 10, playoff_min_gp: num === 1 ? 14 : 6, skip_holidays: ["christmas-day"], playoff_field: 4,
  /* v5.45: s2_league's season rows carry quota_min from public.season_rules, as production answers it (null for Season 1) */
  quota_min: num === 1 ? null : { F: 6, D: 4, G: 1 },
  starts_at: num === 1 ? "2026-09-24T01:00:00+00:00" : "2026-12-17T02:00:00+00:00", draft_at: num === 1 ? "2026-09-20T01:00:00+00:00" : "2026-12-13T02:00:00+00:00",
  owner_app_deadline: num === 1 ? null : "2026-11-29T04:59:00+00:00", registration_deadline: num === 1 ? null : "2026-12-12T04:59:00+00:00", registration_open: false }, extra || {});
/* Season 3 as flip_season_status inserted it before v5.26: the format, limit, cap and weeks copied, every date and the rounds and
   floor left NULL (v5.26 copies the rounds, floor and field too; tools/season-flip-copies-format-v526.test.cjs) */
const S3FLIP = row(3, "upcoming", { starts_at: null, draft_at: null, owner_app_deadline: null, registration_deadline: null, draft_rounds: null, playoff_min_gp: null, playoff_field: null, registration_open: true });
const SECTIONS = ["league", "teams", "seasons", "config", "games", "box", "pct", "rosters", "ratings", "people", "career", "honors", "tenures", "signups", "suspensions", "draft"];
function body(season, site, seasons) {
  return { generated: "2026-12-10T20:00:00Z", source: "live", season: season, site_season: site, sections: SECTIONS.slice(), pulse: null,
    league: { leagues: [{ code: "CGHL", name: "Chel Gaming Hockey League", sort_order: 1 }], divisions: [] },
    teams: clone(teams), seasons: clone(seasons), config: {}, games: [], box: { cols: [], byGame: {} }, pct: { min_gp: 6 }, rosters: { spots: [], contracts: [] }, ratings: [], people: [],
    career: {}, honors: [], tenures: [], signups: [], suspensions: [], draft: {} };
}
const ENGINE = R("src/s2/js/cg-engine.js"), MODEL = R("src/s2/js/model.js");
function build(b) {
  const ctx = { console: { log() {}, warn() {}, error: (...a) => ctx.errors.push(a.join(" ")) }, errors: [], Intl, Date, Math, Object, Array, String, Number, JSON, Set, Map };
  ctx.window = ctx; vm.createContext(ctx);
  ctx.S2 = { data: { source: "live", body: b, archive: null } };
  vm.runInContext(ENGINE, ctx, { filename: "cg-engine.js" });
  try { vm.runInContext(MODEL, ctx, { filename: "model.js" }); } catch (e) { ctx.threw = String(e && e.message || e); }
  return ctx;
}

console.log("## today: Season 1 complete, Season 2 upcoming and taking sign-ups, its owners still to be set");
const today = [row(1, "complete"), row(2, "upcoming", { registration_open: true })];
let L = build(body(1, 1, today)), M = L.S2.M;
A("the model builds with no error logged", !L.threw && L.errors.length === 0, L.threw || L.errors);
A("the pages show Season 1, writes act on Season 2, Season 2 takes sign-ups and is set up", M.siteSeason === 1 && M.currentSeason === 2 && M.regSeason === 2 && M.setupSeason === 2, [M.siteSeason, M.currentSeason, M.regSeason, M.setupSeason]);
A("each season has its own calendar: Season 2's draft and sign-up close from its row", M.cal(2).draft === "2026-12-13T02:00:00.000Z" && M.cal(2).signupsClose === "2026-12-12T04:59:00.000Z" && M.cal(1).draft === "2026-09-20T01:00:00.000Z");
A("...one object per season, and none for a season the read does not hold", M.cal(2) === M.cal(2) && M.cal(9) === null);
A("Season 2's owner decision date is its ruling; Season 1 has none", M.cal(2).ownersDecided === "2026-12-06T04:59:00.000Z" && M.cal(1).ownersDecided === null, [M.cal(2).ownersDecided]);
A("the rule set the tools act on is the current season's numbers", M.RULES.s2.season === 2 && M.RULES.s2.limit === 12 && M.RULES.s2.draftRounds === 10 && M.RULES.s2.min.F === 6);   /* v5.34 (commissioner, 2026-12-11: "6 forwards, 4 defensemen, 2 goalies"): limit and rounds are the recorded row's */
A("each season keeps its own rules: Season 1's groups, Season 2's twelve", M.rulesFor(1) === M.RULES.s1 && M.rulesFor(2) === M.RULES.s2 && M.control.season(1).rules === M.RULES.s1 && M.control.season(2).rules.limit === 12);
A("the owner decision row appears on Season 2's calendar only", M.control.season(2).calendar.some((c) => c.key === "owners_decided_by") && !M.control.season(1).calendar.some((c) => c.key === "owners_decided_by"));
A("the setup stepper names Season 2 and its rounds", M.control.setup.filter((s) => s.key === "draft")[0].detail.indexOf("10 rounds") > 0, M.control.setup.filter((s) => s.key === "draft")[0].detail);
A("the sign-up count is labeled with the season taking sign-ups", M.control.kpis.filter((k) => k.key === "s2_signups")[0].label === "Season 2 sign-ups");

console.log("## the owners are set: the database moves the site season, and the model follows it");
L = build(body(2, 2, today)); M = L.S2.M;
A("the pages show Season 2 (s2_league opened on it)", !L.threw && L.errors.length === 0 && M.siteSeason === 2 && M.view.season === 2, L.threw || L.errors);

console.log("## after Season 2's movement deadline: the flip inserts Season 3 with no dates");
const flipped = [row(1, "complete"), row(2, "active", { registration_open: false }), S3FLIP];
L = build(body(2, 2, flipped)); M = L.S2.M;
A("the model builds (a season with no draft or puck drop used to throw and stop the whole site)", !L.threw && L.errors.length === 0, L.threw || L.errors);
A("Season 2 is still on screen and written to; Season 3 takes sign-ups and is set up", M.siteSeason === 2 && M.currentSeason === 2 && M.regSeason === 3 && M.setupSeason === 3, [M.siteSeason, M.currentSeason, M.regSeason, M.setupSeason]);
const c3 = M.cal(3);
A("Season 3's calendar is empty where its row is: every date null, no nights, no bid nights", c3.draft === null && c3.puckDrop === null && c3.signupsClose === null && c3.ownersClose === null && c3.ownersDecided === null && c3.deadline === null && c3.nights.length === 0 && c3.bidNights.length === 0, c3);
A("Season 3's rules carry its own limit and cap, and no rounds or floor until they are set", M.rulesFor(3).limit === 12 && M.rulesFor(3).cap === 30000000 && M.rulesFor(3).draftRounds == null && M.rulesFor(3).floor == null && M.rulesFor(3).min.F === 6);   /* v5.34: the minimums are S2_SET.min, 6/4/2; v5.45: Season 3's own row's quota_min */
A("...while the tools keep Season 2's (the season they act on)", M.RULES.s2.season === 2 && M.RULES.s2.draftRounds === 10);
const st3 = M.control.setup;
A("the setup stepper says a date is still to be set, never a crash or \"Invalid Date\"", st3.filter((s) => s.key === "draft")[0].detail === "Date to be set, rounds to be set" && !/Invalid|undefined|null|NaN/.test(JSON.stringify(st3.map((s) => s.detail))), st3.map((s) => s.detail));
A("the sign-up count is labeled with Season 3", M.control.kpis.filter((k) => k.key === "s2_signups")[0].label === "Season 3 sign-ups");

console.log("## Season 2 complete, Season 3 upcoming, its owners not set yet");
const between = [row(1, "complete"), row(2, "complete"), S3FLIP];
L = build(body(2, 2, between)); M = L.S2.M;
A("the pages show the season just finished while writes act on Season 3", !L.threw && L.errors.length === 0 && M.siteSeason === 2 && M.view.season === 2 && M.currentSeason === 3, L.threw || L.errors);
A("a league read with no site_season (an s2_league older than v5.25) logs an error and falls back to the current season", (() => { const X = build(body(2, undefined, between)); return X.errors.length === 1 && /site_season/.test(X.errors[0]) && X.S2.M.siteSeason === 3; })());

console.log("## the rulebook and the changelog");
const ctx = { CG: {} }; vm.createContext(ctx);
vm.runInContext(R("src/live/part3_content.js"), ctx);
const e = ctx.CG.CONTENT.rulebook.changelog.find((x) => x.version === "5.25"), ej = JSON.stringify(e || {});
A("5.25 has an entry for the season the pages follow and the owner applications", !!e && /season just finished/.test(ej) && /owner applications/.test(ej), ej);
A("...in the house register (no em dash, no spaced hyphen)", !!e && !/\u2014| - /.test(ej));
/* the rendered book the Season 2 site serves (S2.RB, built by tools/s2-rulebook-js-build.cjs from CG.rulebookForFormat) */
const RB = R("src/s2/js/rulebook.js");
A("Rule 2.4 says owner applications open with registration at the movement deadline", RB.includes("Registration and owner applications for the following season open when the deadline passes (Rule 1.1)."));
A("...and Steps 0.2 and 0.9 say it too", RB.includes("Registration and owner applications for a season open automatically when the previous season's movement deadline passes (Rule 2.4).") && RB.includes("Registration and owner applications for the following season open automatically when the current season's movement deadline passes (Rule 2.4)"));
A("the stale wording is gone from the rendered book", !RB.includes("Registration for the following season opens when the deadline passes") && !RB.includes("Registration for a season opens automatically when the previous season's movement deadline passes"));

console.log("\n" + (fail ? fail + " of " + n + " FAILED" : "all " + n + " passed"));
process.exit(fail ? 1 : 0);
