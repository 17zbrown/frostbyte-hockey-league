/* v5.70 (2026-12-17): Twitch streams on the Season 2 site. Commissioner, 2026-12-17, the day after Opening Night: "I could
   not find any streams linked to the games last night. Can you make sure that feature works and is shown at the top of the
   matchup's page and an icon showing that there is an active twitch stream in the matchup's box on the landing page?"
   The twitch-live-sync job found the streams that night (profiles.live); the Season 2 site never read them: the league read
   (s2_league) left the channel and the live flag out, the model dropped them, no page drew a stream and no page let a
   member set a channel.
   1. Runs the site's model (js/cg-engine.js, js/model.js) on a made-up Season 2 night: S2.twitchLogin against the job's own
      cleanHandle, M.twitch, M.anyStreaming, and M.streams, the one definition of who streams a game (live games only, a
      player in the game only, a club's locked sheet before its roster, a Training Camp player who dresses, deleted
      accounts never).
   2. Runs the Game Center's stream functions as written (js/pages/today.js, sliced) against a stand-in lineup read: the
      first draw reads the sheets once, the read repaints the stream slots in place, a failed read falls back to the
      rosters and says so, a night with nobody on air reads nothing; and pins the tile's Twitch mark and the room's Watch
      live row.
   3. Pins the You page's Twitch channel field, the Privacy page, the CSS (Twitch purple only on the Twitch mark, press and
      hover feedback, nothing animates), the database record and its rehearsal, and the changelog entry, found by version.
   No member's name or channel appears here: the repo is public. */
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
const tick = () => new Promise((r) => setImmediate(r));

const MODEL = R("src/s2/js/model.js"), TODAY = R("src/s2/js/pages/today.js"), YOU = R("src/s2/js/pages/you.js"), OFFICE = R("src/s2/js/pages/office.js");
const CSS = R("src/s2/css/today.css"), JOB = R("jobs/twitch-live-sync.js");
const SQLF = "sql/2026-12-17-twitch-streams-v570.sql", SQL = R(SQLF), REH = R("sql/2026-12-17-twitch-streams-v570.rehearsal.sql");

/* a made-up Season 2 night, read at 9:10 PM ET: game 1 (BOS at NYI) dropped at 9:00 and is live; game 2 dropped 50 minutes
   ago and is past the live window; game 3 is later tonight; game 4 is final */
const AT = { live: "2026-12-17T02:00:00Z", old: "2026-12-17T01:20:00Z", later: "2026-12-17T03:00:00Z", fin: "2026-12-17T01:30:00Z" };
const G = { live: id(801), old: id(802), later: id(803), fin: id(804) };
const P = { awayOn: id(501), awayBench: id(502), camp: id(503), homeOff: id(504), homeOn: id(505), gone: id(506), ottOn: id(507), quiet: id(508) };
function model(people) {
  const teams = ["BOS", "NYI", "OTT"].map((c, i) => ({ id: id(100 + i), code: c, city: c, name: c, division: null, color: "#123456", color2: "#654321", logo_url: null, founded_season: 1, seasons: [{ n: 2, division: null }] }));
  const S2row = { id: id(2), number: 2, name: "Season 2", status: "active", format: "basic", weeks: 6, nights_per_week: 3, night_slots: "21:00,21:35,22:10", trade_deadline_week: 4, roster_max: 15,
    salary_cap: 32000000, draft_rounds: 13, playoff_min_gp: 6, skip_holidays: [], playoff_field: 4, quota_min: { F: 6, D: 4, G: 1 }, starts_at: "2026-12-17T02:00:00+00:00", draft_at: "2026-12-13T02:00:00+00:00",
    owner_app_deadline: "2026-11-29T04:59:00+00:00", registration_deadline: "2026-12-12T04:59:00+00:00" };
  const game = (gid, at, away, home, fin) => ({ id: gid, season: 2, week: 1, stage: "regular", scheduled_at: at, status: fin ? "final" : "scheduled", home, away, home_score: fin ? 3 : null, away_score: fin ? 2 : null, went_ot: false, forfeit: null, voided: false });
  const spot = (k, pid, team, pos) => ({ id: id(900 + k), team, squad: "pro", origin: "drafted", salary: 750000, status: "active", team_id: id(100 + ["BOS", "NYI", "OTT"].indexOf(team)), on_block: false, position: pos, created_at: "2026-12-13T03:00:00Z", profile_id: pid, jersey_number: 10 + k });
  const body = { generated: "2026-12-17T02:10:00Z", source: "live", season: 2, site_season: 2, pulse: null,
    sections: ["league", "teams", "seasons", "config", "games", "box", "pct", "rosters", "ratings", "people", "career", "honors", "tenures", "signups", "suspensions", "draft"],
    league: { leagues: [{ code: "CGHL", name: "CGHL", sort_order: 1 }], divisions: [] }, teams, seasons: [S2row], config: {}, box: { cols: [], byGame: {} }, pct: { min_gp: 6 },
    games: [game(G.live, AT.live, "BOS", "NYI"), game(G.old, AT.old, "BOS", "OTT"), game(G.later, AT.later, "NYI", "BOS"), game(G.fin, AT.fin, "OTT", "NYI", true)],
    rosters: { spots: [spot(1, P.awayOn, "BOS", "C"), spot(2, P.awayBench, "BOS", "LW"), spot(4, P.homeOff, "NYI", "C"), spot(5, P.homeOn, "NYI", "RW"), spot(6, P.gone, "NYI", "LD"), spot(7, P.ottOn, "OTT", "C")], contracts: [] },
    ratings: [], people, career: {}, honors: [], tenures: [], suspensions: [], draft: {}, signups: [] };
  const ctx = { console: { log() {}, warn() {}, error: (...a) => ctx.errors.push(a.join(" ")) }, errors: [], Intl, Date, Math, Object, Array, String, Number, JSON, Set, Map, RegExp };
  ctx.window = ctx; vm.createContext(ctx);
  ctx.S2 = { data: { source: "live", body, archive: null } };
  vm.runInContext(slice(R("src/s2/js/core.js"), "  S2.us = function (s) {", "  S2.plural = function"), ctx, { filename: "core.js (S2.us)" });
  vm.runInContext(R("src/s2/js/cg-engine.js"), ctx, { filename: "cg-engine.js" });
  vm.runInContext(MODEL, ctx, { filename: "model.js" });
  return { M: ctx.S2.M, S2: ctx.S2, errors: ctx.errors };
}
const person = (pid, tag, twitch, live, deleted) => ({ id: pid, gamertag: tag, display_name: null, role: "member", deleted: !!deleted, twitch: twitch, live: !!live, platform: "xbox", banned: false });
const PEOPLE = [person(P.awayOn, "Away Player 1", "Away_Caster", true), person(P.awayBench, "Away Player 2", "benched_caster", true), person(P.camp, "Camp Player 3", "camp_caster", true),
  person(P.homeOff, "Home Player 4", "Home_Caster", false), person(P.homeOn, "Home Player 5", "home_live", true), person(P.gone, "Gone Player 6", "gone_caster", true, true),
  person(P.ottOn, "Ott Player 7", "ott_caster", true), person(P.quiet, "Quiet Player 8", null, false)];

console.log("1. The model: who is streaming a game");
const W = model(PEOPLE), M = W.M, S2 = W.S2;
A("the model builds the made-up night without an error", W.errors.length === 0 && M.view.season === 2, W.errors.join(" | "));
A("the four games read live, pending, upcoming and final at 9:10 PM ET (M.gameState, the one live window)",
  same([G.live, G.old, G.later, G.fin].map((g) => M.game(g) && M.game(g).state), ["live", "pending", "upcoming", "final"]), JSON.stringify([G.live, G.old, G.later, G.fin].map((g) => M.game(g) && M.game(g).state)));
A("M.twitch: a member's channel as a bare login, whether Twitch has them on air, and their gamertag",
  same(M.twitch(P.awayOn), { login: "away_caster", live: true, tag: "Away Player 1" }) && same(M.twitch(P.homeOff), { login: "home_caster", live: false, tag: "Home Player 4" }), JSON.stringify(M.twitch(P.awayOn)));
A("...null for a member with no channel and for a deleted account (Rule 1.1)", M.twitch(P.quiet) === null && M.twitch(P.gone) === null);
A("M.anyStreaming is true while anyone with a channel is on air", M.anyStreaming === true);
const g1 = M.game(G.live), pick = (l) => l.map((s) => [s.pid, s.club, s.login]);
const sheets = { BOS: [P.awayOn, P.camp, id(520)], NYI: [P.homeOn, P.gone, P.homeOff] };
const bySheet = M.streams(g1, sheets);
A("with both sheets held: the players who dress and are on air, the away club first, in sheet order",
  same(pick(bySheet), [[P.awayOn, "BOS", "away_caster"], [P.camp, "BOS", "camp_caster"], [P.homeOn, "NYI", "home_live"]]), JSON.stringify(pick(bySheet)));
A("...a Training Camp player on a sheet counts (no roster spot), and a rostered player left off the sheet does not",
  bySheet.some((s) => s.pid === P.camp) && !bySheet.some((s) => s.pid === P.awayBench));
A("...a player off air does not count, nor a deleted account on a sheet", !bySheet.some((s) => s.pid === P.homeOff || s.pid === P.gone));
A("...each stream links the channel on twitch.tv and names the player by gamertag (the camp player by the league read's)",
  bySheet.every((s) => s.url === "https://www.twitch.tv/" + s.login) && bySheet.find((s) => s.pid === P.camp).tag === "Camp Player 3" && bySheet.find((s) => s.pid === P.awayOn).tag === "Away Player 1");
const byRoster = M.streams(g1, null);
A("with no sheets held (a failed read): the two rosters stand in", same(pick(byRoster), [[P.awayOn, "BOS", "away_caster"], [P.awayBench, "BOS", "benched_caster"], [P.homeOn, "NYI", "home_live"]]), JSON.stringify(pick(byRoster)));
A("...where the camp player, who holds no roster spot, does not show, and a deleted account on a roster never does", !byRoster.some((s) => s.pid === P.camp || s.pid === P.gone));
const mixed = M.streams(g1, { BOS: null, NYI: [P.homeOn] });
A("a club with no sheet on file stands in with its roster while the other club's sheet decides", same(pick(mixed), [[P.awayOn, "BOS", "away_caster"], [P.awayBench, "BOS", "benched_caster"], [P.homeOn, "NYI", "home_live"]]), JSON.stringify(pick(mixed)));
A("no stream outside the live window: 50 minutes after puck drop, before it, or once final (ruling v3.03)",
  M.streams(M.game(G.old), null).length === 0 && M.streams(M.game(G.later), null).length === 0 && M.streams(M.game(G.fin), null).length === 0);
A("...though a player in that game is on air (OTT's streamer, in games 2 and 4)", M.twitch(P.ottOn).live === true);
const W0 = model(PEOPLE.map((p) => Object.assign({}, p, { live: false })));
A("a night with nobody on air: M.anyStreaming is false and no game has a stream", W0.M.anyStreaming === false && W0.M.streams(W0.M.game(G.live), sheets).length === 0);
A("the model keeps the channel and the flag from the league read (people[].twitch, people[].live)",
  MODEL.includes("        twitch: p.twitch || null, live: !!p.live,   /* v5.70: the member's Twitch channel and whether it is on air (M.streams) */\n        deleted: !!p.deleted }))   /* v5.36: deleted, Rule 1.1 */"));

console.log("\n   S2.twitchLogin, against the job's cleanHandle");
const jc = vm.createContext({ String }); vm.runInContext(slice(JOB, "function cleanHandle(h) {", "\nexport default") + "\nthis.cleanHandle = cleanHandle;", jc, { filename: "twitch-live-sync.js (cleanHandle)" });
const clean = jc.cleanHandle, tl = S2.twitchLogin, DBCHECK = /^[A-Za-z0-9_]{1,25}$/;
const TYPED = { "@Sample_Caster9": "sample_caster9", "https://www.twitch.tv/Sample_Caster9/": "sample_caster9", "twitch.tv/Sample_Caster9?ref=x": "sample_caster9", "HTTP://M.TWITCH.TV/Up_Case#chat": "up_case",
  "  Spaced_9  ": "spaced_9", "www.twitch.tv/abc/videos": "abc" };
A("a channel typed any common way becomes the bare login", Object.keys(TYPED).every((k) => tl(k) === TYPED[k]), JSON.stringify(Object.keys(TYPED).map((k) => tl(k))));
A("what is not a channel is refused (null): spaces, dots, other sites, empty, 26 letters",
  ["bad name", "has.dot", "https://www.youtube.com/@x", "", null, undefined, "a".repeat(26)].every((k) => tl(k) === null) && tl("a".repeat(25)) === "a".repeat(25));
A("whatever it returns is a value the database's check accepts", Object.keys(TYPED).every((k) => DBCHECK.test(tl(k))));
const STORABLE = ["Sample_Caster9", "UPPER", "lower_case", "x", "A1_b2_C3", "a".repeat(25), "_under_"];
A("for every value the database can hold, the site's login is the job's cleanHandle (the site links the channel the job asks Twitch about)",
  STORABLE.every((v) => DBCHECK.test(v) && tl(v) === clean(v)), JSON.stringify(STORABLE.map((v) => [tl(v), clean(v)])));
A("...and the job is unchanged: it reads every profile with a channel and cleans it the same way",
  JOB.includes(".replace(/^https?:\\/\\/(www\\.)?twitch\\.tv\\//i, \"\")") && JOB.includes("const withHandle = profs.filter((p) => cleanHandle(p.twitch));"));

console.log("\n2. The Game Center and the Today tiles (js/pages/today.js)");
const BLOCK = slice(TODAY, "  var SLOTS = [", "  function lineupsSection(g, lockAt, locked) {");
const TWB = slice(TODAY, "  /* ---------- Twitch (v5.70): the streams of a live game ---------- */", "  function lineupsSection(g, lockAt, locked) {");
const numw = TODAY.match(/  var NUMW = \[[^\]]*\];\n/), wordsF = TODAY.match(/  function words\(n\) \{[^\n]*\n/);
function page(MM, answer) {
  const calls = [], els = [], errs = [];
  const fakeEl = (isTile, href) => { const e = { classList: { contains: (c) => c === "td-tile" && isTile }, dataset: href ? { href } : {}, outerHTML: null }; els.push(e); return e; };
  const client = { from(t) { calls.push(["from", t]); return { select(c) { calls.push(["select", c]); return { eq(k, v) { calls.push(["eq", k, v]); return { in(k2, v2) { calls.push(["in", k2, v2.slice()]); return answer(); } }; } }; } }; } };
  const c = vm.createContext({ M: MM, esc: escH, full: (code) => code + " Full", console: { error: (...a) => errs.push(a.join(" ")) }, Promise, Date, String, Array, Math, Error,
    tile: (g, href) => "TILE " + g.id + " " + (href || "-"), lineupsSection: () => "LINEUPS",
    S2: { lobby: { teamId: (code) => ({ BOS: id(100), NYI: id(101), OTT: id(102) })[code] || null }, ensureSb: () => client, keepFocus: (draw) => draw(), fmt: String,
      $$: (sel) => (/data-st-g/.test(sel) ? [fakeEl(true, "#/today"), fakeEl(false)] : []), ic: (n, cls) => '<svg class="' + cls + '" data-ic="' + n + '"></svg>' } });
  vm.runInContext(numw[0] + wordsF[0] + BLOCK + "\nthis.F = { sheetsOf: sheetsOf, streamsOf: streamsOf, watchLive: watchLive, twSaid: twSaid, twChip: twChip }; this.LUref = function () { return LU; };", c, { filename: "today.js (Twitch)" });
  return { F: c.F, LU: c.LUref, calls, els, errs };
}
(async () => {
  const rows = [{ team_id: id(100), lw: id(520), center: P.awayOn, rw: P.camp, ld: null, rd: null, goalie: null, post_lock: false, post_lock_count: 0 },
    { team_id: id(101), lw: null, center: P.homeOn, rw: P.homeOff, ld: P.gone, rd: null, goalie: null, post_lock: false, post_lock_count: 0 }];
  const T = page(M, () => Promise.resolve({ data: rows, error: null }));
  const g = M.game(G.live);
  A("the first draw shows no stream yet and asks for the two sheets (a mark never shows and then goes)", T.F.streamsOf(g).length === 0 && T.LU()[G.live] && T.LU()[G.live].wait === true);
  T.F.streamsOf(g); T.F.watchLive(g);
  await tick(); await tick();
  A("...through the Game Center's own read: game_lineups, this game, the two clubs", same(T.calls.slice(0, 3).map((x) => x[0] + " " + x[1]), ["from game_lineups", "select team_id,center,lw,rw,ld,rd,goalie,post_lock,post_lock_count", "eq game_id"]) && T.calls[2][2] === G.live && same(T.calls[3][2], [id(100), id(101)]), JSON.stringify(T.calls));
  A("...once, though the page drew the game again while it was under way", T.calls.filter((x) => x[0] === "from").length === 1);
  const st = T.F.streamsOf(g);
  A("once the sheets are in, the streams are the players who dress (the camp player in, the benched one out)", same(pick(st), [[P.awayOn, "BOS", "away_caster"], [P.camp, "BOS", "camp_caster"], [P.homeOn, "NYI", "home_live"]]), JSON.stringify(pick(st)));
  A("the read repaints the stream slots in place: a live tile through tile() with its own link, the Watch live row through watchLive()",
    T.els.length === 2 && T.els[0].outerHTML === "TILE " + G.live + " #/today" && /^<div class="td-room-tw" data-st-g="/.test(T.els[1].outerHTML) && T.els[1].outerHTML.includes("away_caster"), JSON.stringify(T.els.map((e) => String(e.outerHTML).slice(0, 80))));
  A("sheetsOf reads each club's six slots from its row, in the sheet's order (LW, C, RW, LD, RD, G)", same(T.F.sheetsOf(g), { BOS: [id(520), P.awayOn, P.camp], NYI: [P.homeOn, P.homeOff, P.gone] }), JSON.stringify(T.F.sheetsOf(g)));
  const html = T.F.watchLive(g);
  A("Watch live: a labeled group under the scoreboard with the house kicker", html.includes(' role="group" aria-label="Watch live on Twitch"') && html.includes('<span class="kicker">Watch live</span>') && !/ hidden/.test(html.split(">")[0]));
  A("...one real link per stream, to the channel, in a new tab without an opener",
    count(html, '<a class="td-room-tw-a" ') === 3 && html.includes('href="https://www.twitch.tv/away_caster" target="_blank" rel="noopener"') && html.includes('href="https://www.twitch.tv/camp_caster"') && html.includes('href="https://www.twitch.tv/home_live"'));
  A("...each link says whom it opens, for which club, and that it opens a new tab", html.includes('aria-label="Watch Away Player 1, BOS Full, live on Twitch (opens in a new tab)"') && html.includes('<span class="nm">Camp Player 3</span><span class="cc">BOS</span>'));
  A("...with the Twitch mark and the outward arrow", count(html, '<span class="tw-chip" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path fill="currentColor"') === 3 && count(html, 'data-ic="out"') === 3);
  A("a game that is not live has no Watch live row at all", T.F.watchLive(M.game(G.later)) === "" && T.F.watchLive(M.game(G.fin)) === "");
  A("the tile's label: one streamer by gamertag, more by count", T.F.twSaid([{ tag: "Away Player 1" }]) === "Away Player 1 is streaming it on Twitch" && T.F.twSaid(st) === "three players are streaming it on Twitch");
  A("the tile's mark is the small chip", T.F.twChip("td-tw").startsWith('<span class="tw-chip td-tw" aria-hidden="true"><svg'));

  const E = page(M, () => Promise.resolve({ data: null, error: { message: "permission denied" } }));
  E.F.streamsOf(g); await tick(); await tick();
  A("a failed sheet read is said (console.error) and the rosters stand in, so a stream still shows", E.errs.length === 1 && /lineups of .* could not be read/.test(E.errs[0]) && same(pick(E.F.streamsOf(g)), pick(byRoster)), E.errs.join(" | "));
  const H = page(M, () => Promise.resolve({ data: [], error: null }));
  H.F.streamsOf(g); await tick(); await tick();
  A("no sheet on file for either club: the rosters stand in", same(pick(H.F.streamsOf(g)), pick(byRoster)));
  A("...and a live game with no stream keeps an empty, hidden slot for the read to fill", page(W0.M, () => Promise.resolve({ data: rows, error: null })).F.watchLive(W0.M.game(G.live)) === '<div class="td-room-tw" data-st-g="' + G.live + '" hidden></div>');
  const Q = page(W0.M, () => { throw new Error("read"); });
  A("a night with nobody on air reads nothing more: no sheet read, no stream", Q.F.streamsOf(W0.M.game(G.live)).length === 0 && Q.calls.length === 0 && Q.LU()[G.live] === undefined);
  const N = page(M, () => Promise.resolve({ data: rows, error: null }));
  A("...nor does a game outside the live window", N.F.streamsOf(M.game(G.old)).length === 0 && N.F.streamsOf(M.game(G.later)).length === 0 && N.calls.length === 0);

  A("the tile asks for streams only while live, puts the mark beside Live, and says who in its label",
    TODAY.includes('var st = g.state, fin = st === "final", ff = fin && g.forfeit, tw = st === "live" ? streamsOf(g) : [];')
    && TODAY.includes(`'<span class="td-ts live"><i class="dot-live" aria-hidden="true"></i>Live' + (tw.length ? twChip("td-tw") : "") + "</span>"`)
    && TODAY.includes('(st === "live" ? "live" + (tw.length ? ", " + twSaid(tw) : "") :'));
  A("...a live tile is a stream slot, keeping the link it was drawn with", TODAY.includes(`(st === "live" ? ' data-st-g="' + esc(g.id) + '"' + (href ? ' data-href="' + esc(href) + '"' : "") : "")`));
  A("the Watch live row sits at the top of the Game Center, under the scoreboard in the match room",
    TODAY.includes(`side(g.home) + goalsRow + "</div>" + watchLive(g) +`) && count(TODAY, "watchLive(g)") === 2);
  A("the sheet read repaints the stream slots under S2.keepFocus, beside the lineups",
    TODAY.includes(`S2.$$('[data-st-g="' + g.id + '"]').forEach(function (el) { var n = M.game(g.id); if (n) el.outerHTML = el.classList.contains("td-tile") ? tile(n, el.dataset.href) : watchLive(n); });`));
  A("nothing new polls: no timer in the Twitch functions (the pulse re-reads people when someone goes on or off air)",
    !/setInterval|setTimeout|requestAnimationFrame/.test(TWB) && R("src/s2/js/live.js").includes('people: { sections: ["people"], jitter: 25000 },'));
  A("the accepted limit is marked: a late swap shows after a reload", TWB.includes("shortcut: the sheets are read once per game and visit (the pulse has no lineups domain)"));
  A("the commissioner's words are quoted where the feature lives (model and page)", count(MODEL, "I could not find any streams linked to the games") === 1 && count(TODAY, "I could not find any streams linked to the games") === 1);

  console.log("\n3. The You page, the Privacy page, the CSS");
  A("You: a Twitch channel field in the League profile, the fine print saying what it does",
    YOU.includes('<div class="field"><label for="yxTw">Twitch channel</label><input class="input" id="yxTw" data-pf="tw" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="60"')
    && YOU.includes("Optional. While you are on air during one of your games, the game\\'s page links your channel and its tile on Today shows the Twitch mark. The league checks with Twitch every two minutes."));
  A("...filled from the league read (M.twitch), so the own-row read keeps its pinned columns", YOU.includes("tw = M.twitch(p.id);") && YOU.includes('value="\' + esc(tw ? tw.login : "") + \'"') && YOU.includes('var PF_COLS = "id,ea_id,platform,preferred_server,jersey_number,ea_player_id";'));
  A("...saved as the bare login, a value that is not a channel refused in words, an empty field clearing it",
    YOU.includes('var twEl = S2.$(\'[data-pf="tw"]\', f), twRaw = val("tw"), tw = twRaw ? S2.twitchLogin(twRaw) : null, twWas = twEl ? S2.twitchLogin(twEl.defaultValue) : null;')
    && YOU.includes("if (twRaw && !tw) return pfSay(\"That is not a Twitch channel. Enter the name from your channel's address (twitch.tv/name): letters, numbers and underscores, up to 25.\", true);")
    && YOU.includes("preferred_server: srv || null };") && !YOU.includes("twitch: tw }"));
  /* v5.73: the channel goes only when the member changed it from what the field showed (the base is the field, never the
     league read: a field drawn from a read without the channel would otherwise clear it); tools/ui/you.test.cjs runs it */
  A("...a changed or cleared channel goes, off air until the job checks it; an untouched one never goes (v5.73)", YOU.includes("if (twEl && tw !== twWas) { set.twitch = tw; set.live = false; }") && !YOU.includes("M.twitch(S2.session.profileId)"));
  A("...the saved field shows what the league holds, and counts as clean for the pulse's repaint", YOU.includes('["ea", "plat", "tag", "srv", "tw"].forEach(function (k) {') && YOU.includes('el.value = k === "tw" ? tw || "" : el.value.trim();'));
  A("...the foot says the channel is public", YOU.includes("Your gamertag, position and EA ID are public on your profile (Rule 1.1), and so is your Twitch channel if you add one."));
  A("Privacy: the channel is named among what the league keeps from a member (the pinned start of the sentence unchanged)",
    OFFICE.includes("<b>From you:</b> your EA ID, platform and console name, your Twitch channel if you add one, season registrations,") && OFFICE.includes('t: "Privacy", upd: "December 17, 2026",'));   /* v6.06: Privacy carries its own date, the day this sentence joined it (v5.70) */
  const s2css = fs.readdirSync(path.join(root, "src/s2/css")).filter((f) => /\.css$/.test(f)).map((f) => R("src/s2/css/" + f)).join("\n");
  const TWCSS = slice(CSS, "/* v5.70: Twitch.", ".td-mrow {") + slice(CSS, "/* v5.70: Watch live,", "/* Three Stars, set large */");
  A("Twitch purple is on the Twitch mark alone, never the site's color (no purple primary)", count(s2css.replace(/\/\*[\s\S]*?\*\//g, ""), "#9146ff") === 1 && /\.tw-chip \{[^}]*background: #9146ff; color: #fff; \}/.test(CSS) && !/#9146ff/i.test(R("src/s2/css/tokens.css")));
  A("the links answer the press (scale .97) and hover only where a pointer hovers", CSS.includes(".td-room-tw-a:active { scale: .97; }") && CSS.includes("@media (hover: hover) and (pointer: fine) { .td-room-tw-a:hover { background: var(--fill); } }"));
  A("...take a finger's 44 px, and join the phone layer's no-flash, no-delay list", /\.td-room-tw-a \{[^}]*min-height: 44px;/.test(CSS) && CSS.includes(".td-meet a, .td-pw-r, .td-stars3 a, .td-st .cl a, .td-lu-l a, .td-room-tw-a {"));
  A("nothing animates and nothing is glass (a tile is seen all night; quiet repaints redraw it)", !/animation|@keyframes|backdrop-filter|transition: all/.test(TWCSS));
  A("a long gamertag ellipsizes inside its pill", /\.td-room-tw-a \.nm \{ min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; \}/.test(CSS));

  console.log("\n4. The database record and its rehearsal");
  A("profiles.twitch holds a bare login or nothing (the job's input, the site's links)", SQL.includes("check (twitch is null or twitch ~ '^[A-Za-z0-9_]{1,25}$');"));
  A("s2_league's people carry the channel and the live flag, patched on one anchor asserted exactly once",
    SQL.includes("b text := $b$'platform', p.platform, 'banned', p.banned, 'deleted', p.deleted_at is not null, 'twitch', p.twitch, 'live', p.live)$b$;")
    && SQL.includes("if n <> 1 then raise exception 'v5.67: the s2_league people anchor matched % times', n; end if;")
    && SQL.includes("raise exception 'v5.67: s2_league changed by more than the people anchor'"));
  A("the record says why, quotes the commissioner, and records the rehearsal, the apply and the grant audit",
    SQL.includes("I could not find any streams linked to the games last") && SQL.includes("Applied 2026-12-17 as v567_twitch_streams") && /grant-audit\.sql returned zero rows/.test(SQL));
  A("the rehearsal rolls back by an uncaught raise, its last statement, and catches nothing at its top level",
    /\n  raise exception 'REHEARSAL v5\.67 \(rolled back\):%', out;\nend\n\$reh\$;\s*$/.test(REH));
  A("...its only handlers record a member write's refusal inside the three write probes' own blocks",
    (REH.match(/exception when/g) || []).length === 3 && (REH.match(/\n  exception when others then out := out \|\| ' (malformed|good|clear):refused\(/g) || []).length === 3);
  A("the rehearsal prints no member's channel (counts and booleans only)", !/raise[^;]*twitch\s*\|\|/i.test(REH) && !/'@/.test(REH));

  console.log("\n5. The changelog");
  const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  const rb = ctx.CG.CONTENT.rulebook;
  const log = (rb.changelog || []).find((x) => x.version === "5.70"), logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
  A("the changelog has a 5.70 entry dated 2026-12-17, its keys in the order the build reads", !!log && log.dateIso === "2026-12-17" && same(Object.keys(log), ["version", "dateIso", "summary", "items"]), JSON.stringify(log && Object.keys(log)));
  A("...it says what changed: Twitch, the game page, the Today tile, the You page", /Twitch/.test(logT) && /game page|Game Center/.test(logT) && /Today/.test(logT) && /You page/.test(logT), logT);
  A("...and keeps the house rules: no dashes, no spaced hyphens", !!log && !DASHES.test(logT) && !/ - /.test(logT));
  A("the Season 2 site's copy carries it (src/s2/js/rulebook.js, tools/s2-rulebook-js-build.cjs)", R("src/s2/js/rulebook.js").includes('"version":"5.70"'));
  /* v5.73: the save sends the channel only when it changes */
  const log2 = (rb.changelog || []).find((x) => x.version === "5.73"), log2T = log2 ? [log2.summary].concat(log2.items || []).join(" ") : "";
  A("the changelog has a 5.73 entry dated 2026-12-17: the channel is saved only when it changes", !!log2 && log2.dateIso === "2026-12-17" && /Twitch/.test(log2T) && /only when you change it/.test(log2T) && !/\u2014| - /.test(log2T), log2 && log2.summary);
  A("...and the Season 2 site's copy carries it", R("src/s2/js/rulebook.js").includes('"version":"5.73"'));
  A("the new copy keeps the house rules: no dashes in the page, the model, the You field, the CSS or the record",
    !DASHES.test(TWB) && !DASHES.test(slice(MODEL, "  /* v5.70: Twitch (commissioner", "  M.streams = (g, sheets) => {")) && !DASHES.test(TWCSS) && !DASHES.test(SQL) && !DASHES.test(REH)
    && !DASHES.test(slice(YOU, "        /* v5.70: the member's Twitch channel", "        '<div class=\"field\"><label for=\"yxNum\"")));

  console.log("\n" + pass + " passed, " + fail + " failed");
  if (fail) process.exit(1);
})().catch((e) => { console.log("FAIL the test itself threw: " + (e && e.stack || e)); process.exit(1); });
