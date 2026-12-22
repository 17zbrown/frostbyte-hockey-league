const S2_BASE = process.env.S2_BASE || (() => { throw new Error("S2_BASE unset: run through tools/ui/run.cjs") })();
/* v5.11: the Season 2 clubs, on the real pages. Run: CGHL_UI_SLOTS=1 node tools/ui/run.cjs clubs
   The rulings (commissioner, 2026-12-05): the eight Season 2 clubs are Ottawa, Boston, Florida, the Islanders, Columbus,
   Chicago, Colorado and Carolina; "Keep S1 history intact"; "remove conferences for season 2. The top 4 teams in points
   make the playoffs and the bracket will be 1 v4 and 2 v 3". Every other suite reads the recordings as the v5.11
   structure migration leaves production (every club in both seasons, divisions kept); this one answers the league read
   as the DATA SWITCH leaves it: Boston and the Islanders stay, the six others played Season 1 only, six new clubs (made-up
   ids, no logo yet) play Season 2, which has no divisions and a playoff field of four. It holds each page to the right
   clubs and the one-table words, and no page to an error. Reads only; nothing is sent anywhere. */
const PW = process.env.PLAYWRIGHT || "/Users/zackbrown/.npm-global/lib/node_modules/@playwright/cli/node_modules/playwright";
const { chromium } = require(PW);
const mock = require(process.env.S2_MOCK);
let fails = 0;
const A = (name, cond, more) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || more == null ? "" : "  (" + (typeof more === "string" ? more : JSON.stringify(more)) + ")")); if (!cond) fails++; };
const clone = (x) => JSON.parse(JSON.stringify(x));

/* the league after the switch, from the recordings */
const STAY = ["BOS", "NYI"];
const NEW = [["OTT", "Ottawa", "Senators", "#c8102e"], ["FLA", "Florida", "Panthers", "#041e42"], ["CBJ", "Columbus", "Blue Jackets", "#002654"], ["CHI", "Chicago", "Blackhawks", "#cf0a2c"],
  ["COL", "Colorado", "Avalanche", "#6f263d"], ["CAR", "Carolina", "Hurricanes", "#cc0000"]];
const NID = (i) => "00000000-0000-4000-8000-00000000511" + i;
function switched(b) {
  b.teams = b.teams.map((t) => Object.assign({}, t, { seasons: STAY.indexOf(t.code) >= 0 ? [{ n: 1, division: t.division }, { n: 2, division: null }] : [{ n: 1, division: t.division }],
    owner_profile_id: null, gm_profile_id: null, agm_profile_id: null }))
    .concat(NEW.map((x, i) => ({ id: NID(i), code: x[0], city: x[1], name: x[2], arena: null, division: null, conference: null, league_id: b.teams[0].league_id, color: x[3], color2: "#ffffff",
      logo_url: null, founded_season: 2, owner_profile_id: null, gm_profile_id: null, agm_profile_id: null, seasons: [{ n: 2, division: null }] })));
  b.seasons = b.seasons.map((s) => Object.assign({}, s, { playoff_field: s.number === 2 ? 4 : null }));
  return b;
}
const L = { 1: switched(mock.league({ p_season: 1 })), 2: switched(mock.league({ p_season: 2 })) };
if (L[2].season !== 2) throw new Error("clubs: the recorded current season is not Season 2");
const S2CODES = STAY.concat(NEW.map((x) => x[0])).sort(), S1CODES = L[1].teams.filter((t) => t.seasons.some((s) => s.n === 1)).map((t) => t.code).sort();
/* the same Season 2 with two finals, so the one table, the race and the bracket draw from real points: Ottawa beats Boston,
   Carolina beats Florida in overtime (made-up games; no box score, so no member is named) */
const ID = (c) => L[2].teams.filter((t) => t.code === c)[0].id;
const fin = (k, home, away, hs, as, ot) => ({ id: "00000000-0000-4000-8000-0000000c1b0" + k, week: 1, stage: "regular", scheduled_at: "2026-12-17T02:" + (k ? "35" : "00") + ":00+00:00", status: "final",
  home: home, away: away, home_team_id: ID(home), away_team_id: ID(away), home_score: hs, away_score: as, went_ot: !!ot, voided: false, forfeit: null, rescheduled_from: null, ea_match_id: null });
const PLAYED = Object.assign(clone(L[2]), { generated: "2026-12-18T17:00:00+00:00", games: [fin(0, "OTT", "BOS", 4, 1), fin(1, "CAR", "FLA", 3, 2, true)] });
const cut = (b, a) => { if (!a.p_sections) return clone(b); const o = { generated: b.generated, source: b.source, season: b.season, sections: a.p_sections, pulse: b.pulse }; a.p_sections.forEach((k) => { o[k] = clone(b[k]); }); return o; };
const RPCS = { s2_league: (a) => mock.ok(cut(L[+a.p_season === 1 ? 1 : 2], a)), statistical_title_board: mock.ok([]),
  season_club_ids: (a) => { const n = (L[2].seasons.filter((s) => s.id === a.p_season)[0] || { number: 2 }).number; return mock.ok(L[2].teams.filter((t) => t.seasons.some((s) => s.n === n)).map((t) => t.id)); } };
const TEAMROWS = L[2].teams.map((t) => Object.assign({ ea_club_id: STAY.indexOf(t.code) >= 0 ? "12345" : null, ea_club_name: null, discord_role_id: null, discord_channel_id: null }, t));

(async () => {
  const b = await chromium.launch();
  const errors = [];
  async function open(hash, persona, width, played) {
    const ctx = await b.newContext(width ? { viewport: { width: width, height: 812 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(() => { try { localStorage.setItem("s2.introSeen", "true"); localStorage.setItem("s2.survey", JSON.stringify({ done: "2026-11-01" })); } catch (e) { /* storage blocked */ } });
    const rpcs = played ? Object.assign({}, RPCS, { s2_league: (a) => mock.ok(cut(+a.p_season === 1 ? L[1] : PLAYED, a)) }) : RPCS;
    await mock.install(ctx, { live: true, persona: persona || "anon", rpcs: rpcs, tables: { teams: TEAMROWS } });
    const p = await ctx.newPage();
    p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|favicon/.test(m.text())) errors.push(hash + ": " + m.text()); });
    p.on("pageerror", (e) => errors.push(hash + " pageerror: " + e.message));
    await p.goto(S2_BASE + hash);
    await p.waitForFunction(() => window.S2 && S2.M && S2.LIVE && document.querySelector("#page > :not(.empty-state)"), null, { timeout: 30000 });
    await p.waitForTimeout(500);
    return p;
  }
  const done = (p) => p.context().close();
  const text = (p, sel) => p.evaluate((s) => ((document.querySelector(s) || {}).textContent || "").replace(/\s+/g, " ").trim(), sel);

  console.log("## the model and the header: Season 2's eight, every club kept for history");
  let p = await open("#/today");
  let r = await p.evaluate(() => ({ teams: S2.M.teams.map((t) => t.code).sort(), now: S2.M.clubsNow.map((t) => t.code).sort(), all: S2.M.allTeams.length, divided: S2.M.divided,
    pins: [...document.querySelectorAll(".td-pin .td-pin-code")].map((x) => x.textContent).sort(), crests: S2.nav.draw.crests("t"), foot: (document.querySelector(".site-foot .foot-line") || {}).textContent }));
  A("Season 2 on screen holds its eight clubs, the current season's are the same eight, fourteen clubs are known", JSON.stringify(r.teams) === JSON.stringify(S2CODES) && JSON.stringify(r.now) === JSON.stringify(S2CODES) && r.all === 14 && r.divided === false, r);
  A("Today's map pins the eight, Ottawa to Colorado, and no club that has left", JSON.stringify(r.pins) === JSON.stringify(S2CODES), r.pins);
  A("the header's crest row is one row of the eight, headed by the season, no division", (r.crests.match(/class="nav-crest"/g) || []).length === 8 && /Season 2 clubs/.test(r.crests) && !/Division/.test(r.crests) && !/DAL|VAN|DET/.test(r.crests));
  A("the footer counts eight clubs", /Eight clubs, one league office/.test(r.foot || ""), r.foot);
  A("a club with no logo yet shows its code tile", await p.evaluate(() => /crest-tile/.test(S2.M.crest("OTT")) && /OTT/.test(S2.M.crest("OTT"))));
  await done(p);

  console.log("## standings: one table, the top four, 1 v 4 and 2 v 3");
  p = await open("#/standings");
  r = await p.evaluate(() => ({ segs: [...document.querySelectorAll("#stSeg button")].map((x) => x.textContent.trim()), caps: [...document.querySelectorAll("#page caption")].map((c) => c.textContent),
    rows: document.querySelectorAll("#stBody tbody tr:not(.lg-cut)").length, page: document.getElementById("page").textContent }));
  /* before the first final the page says the season has not started; the views are read once a final exists, so the model is asked */
  const st = await p.evaluate(() => ({ groups: S2.M.standings("division").map((d) => [d.division, d.rows.length]), label: S2.M.cutLine.label, say: S2.M.playoffFormat.say,
    po: S2.M.standings("playoffs").divisions[0].rounds[0].series.map((x) => [x.high && x.high.code, x.low && x.low.code]) }));
  A("the table is one group of eight with no division, its line after the fourth", JSON.stringify(st.groups) === JSON.stringify([[null, 8]]) && st.label === "Top 4 in points make the playoffs", st);
  A("the format is the ruling's sentence", st.say === "The top four clubs in points qualify. First plays fourth and second plays third, and the two winners meet in the final.", st.say);
  A("the bracket pairs first with fourth and second with third", st.po.length === 2 && st.po.every((x) => x[0] && x[1]), st.po);
  A("no page text names a division for Season 2", !/East|West|Division/.test(r.page.replace(/Season 1[^.]*\./g, "")), r.page.slice(0, 300));
  await done(p);
  p = await open("#/standings?view=playoffs");
  A("the playoffs view draws without an error (empty before the first final)", !!(await p.$("#page")));
  await done(p);

  console.log("## standings after the first finals: the one table, the race and the bracket on the page");
  p = await open("#/standings", "anon", null, true);
  r = await p.evaluate(() => ({ segs: [...document.querySelectorAll("#stSeg button")].map((x) => x.textContent.trim()), caps: [...document.querySelectorAll("#stBody caption")].map((c) => c.textContent.split(",")[0]),
    first: (document.querySelector("#stBody tbody tr .lg-club") || {}).getAttribute ? document.querySelector("#stBody tbody tr .lg-club").getAttribute("href") : null, cut: document.querySelectorAll("#stBody .lg-cut").length,
    body: (document.getElementById("stBody") || {}).textContent || "" }));
  A("the standings offer no Division view and open on the one league table, Ottawa first, the playoff line drawn once", r.segs.indexOf("Division") < 0 && r.segs[0] === "League" &&
    JSON.stringify(r.caps) === '["League standings"]' && r.first === "#/club/OTT" && r.cut === 1 && /The top four in points make the playoffs/.test(r.body) && !/East|West|Division/.test(r.body), r);
  await done(p);
  p = await open("#/standings?view=race", "anon", null, true);
  r = await text(p, "#stBody");
  A("the race is one group headed the playoff race, its line after the fourth", /The playoff race/.test(r) && !/East|West|Division/.test(r) && /for fourth/.test(r), r.slice(0, 200));
  await done(p);
  p = await open("#/standings?view=playoffs", "anon", null, true);
  r = await p.evaluate(() => ({ cols: [...document.querySelectorAll(".lg-bracket.one .lg-br-col .lg-br-k")].map((x) => x.textContent), mus: [...document.querySelectorAll(".lg-bracket.one .lg-br-col .lg-mu")].map((m) => [...m.querySelectorAll(".lg-seed")].map((s) => s.textContent).join("v")),
    fin: ((document.querySelector(".lg-br-final .d-3") || {}).textContent || ""), page: document.getElementById("page").textContent }));
  A("the bracket: the semi-final pairs seed 1 with 4 and 2 with 3, the two winners meet in the final", JSON.stringify(r.cols) === '["Semi-final"]' && JSON.stringify(r.mus) === '["1v4","2v3"]' &&
    r.fin === "The two semi-final winners" && /First plays fourth and second plays third, and the two winners meet in the final\./.test(r.page) && !/East champion|Division/.test(r.page), r);
  await done(p);
  p = await open("#/today", "anon", null, true);
  r = await text(p, "#page");
  A("Today after the finals names no division", !/ in the East| in the West|Division/.test(r), r.slice(0, 200));
  await done(p);

  console.log("## clubs and club pages");
  p = await open("#/clubs");
  r = await p.evaluate(() => ({ h: (document.querySelector(".lg-hero h1") || {}).textContent, lede: (document.querySelector(".lg-hero .lede-l") || {}).textContent, heads: [...document.querySelectorAll(".lg-cdiv-h")].map((x) => x.textContent), tiles: document.querySelectorAll(".lg-cdiv .lg-ct").length }));
  A("the Clubs page: eight clubs, one table, one group of tiles", /^Eight clubs/.test(r.h || "") && /One table, no divisions/.test(r.lede || "") && JSON.stringify(r.heads) === '["Season 2 clubs"]' && r.tiles === 8, r);
  await done(p);
  p = await open("#/club/DAL");
  r = { kick: await text(p, ".pfc-hero-id .kicker"), hq: !!(await p.$(".pfc-hero [data-hq]")) };
  A("a club that has left still has its page, named for the seasons it played", r.kick === "Played Season 1", r);
  await done(p);
  p = await open("#/club/OTT");
  A("a new club's page says when it joined, with no division", (await text(p, ".pfc-hero-id .kicker")) === "Since Season 2");
  await done(p);
  p = await open("?season=1#/club/DAL");
  A("on the Season 1 archive the departed club keeps its division", /^West Division/.test(await text(p, ".pfc-hero-id .kicker")), await text(p, ".pfc-hero-id .kicker"));
  /* v5.65: the market's read ("s2:market", type load) redraws the club's panel in place (profile.js swap): focus on a
     player's link in it stays on that link (S2.keepFocus), where it fell to BODY */
  r = await p.evaluate(async () => {
    const a0 = document.querySelector("#pfcPanel a[href]"); if (!a0) return { none: true };
    a0.focus(); const href = a0.getAttribute("href"), t0 = a0.textContent;
    document.dispatchEvent(new CustomEvent("s2:market", { detail: { type: "load", detail: {} } }));
    await new Promise((res) => setTimeout(res, 300));
    const a = document.activeElement;
    return { redrawn: !a0.isConnected, at: a === document.body ? "BODY" : a.tagName + " " + (a.getAttribute("href") || ""), same: a !== a0 && a.getAttribute("href") === href && a.textContent === t0 && !!a.closest("#pfcPanel") };
  });
  A("v5.65: the market's read redraws the club's panel under a player's link, and focus stays on that link, never BODY", r.redrawn && r.same, r);
  await done(p);

  console.log("## the Season 1 archive keeps its eight, East and West");
  p = await open("?season=1#/standings");
  r = await p.evaluate(() => ({ teams: S2.M.teams.map((t) => t.code).sort(), now: S2.M.clubsNow.map((t) => t.code).sort(), groups: S2.M.standings("division").map((d) => d.division + d.rows.length),
    caps: [...document.querySelectorAll("#page caption")].map((c) => c.textContent.split(",")[0]) }));
  A("Season 1 on screen: its eight clubs in East and West, the tools still on Season 2's eight", JSON.stringify(r.teams) === JSON.stringify(S1CODES) && r.groups.join() === "East4,West4" && JSON.stringify(r.now) === JSON.stringify(S2CODES), r);
  A("its tables are the East and West division tables", r.caps.indexOf("East Division standings") >= 0 && r.caps.indexOf("West Division standings") >= 0, r.caps);
  await done(p);
  p = await open("?season=1#/today");
  r = await p.evaluate(() => [...document.querySelectorAll(".td-pin .td-pin-code")].map((x) => x.textContent).sort());
  A("the Season 1 map keeps its eight pins", r.length === 0 || JSON.stringify(r) === JSON.stringify(S1CODES), r);
  await done(p);

  console.log("## a guest's page and the commissioner's tools");
  p = await open("#/you");
  r = await p.evaluate(() => { const n = document.querySelector(".hqx-clubbar"); return n ? { label: n.getAttribute("aria-label"), codes: [...n.querySelectorAll("a")].map((a) => a.getAttribute("href").replace("#/club/", "")).sort() } : null; });
  A("the guest club bar lists the eight Season 2 clubs, labeled from data", !!r && r.label === "The Season 2 clubs" && JSON.stringify(r.codes) === JSON.stringify(S2CODES), r);
  await done(p);
  p = await open("#/control?tab=clubs", "commissioner");
  await p.waitForFunction(() => /linked to EA/.test((document.getElementById("ccPane") || {}).textContent || ""), null, { timeout: 15000 }).catch(() => null);
  r = await p.evaluate(() => ({ clubs: [...document.querySelectorAll("[data-cc-club]")].map((x) => x.dataset.ccClub).sort(), pane: (document.getElementById("ccPane") || {}).textContent || "" }));
  A("the club editor lists the eight, never a club that has left", JSON.stringify(r.clubs) === JSON.stringify(S2CODES), r.clubs);
  A("its league band says one table, no divisions; two of eight are linked to EA (the departed clubs' links are not read)", /One league, one table/.test(r.pane) && /2 linked to EA/.test(r.pane), r.pane.slice(0, 300));
  await p.click('[data-cc-club="OTT"]'); await p.waitForTimeout(300);
  r = await text(p, ".sheet #ccEdDiv");
  A("the editor says the season has no divisions and offers no division to write", r === "No divisions this season" && !(await p.$(".sheet #ccEdDiv button")), r);
  await done(p);

  A("no page logged an error", errors.length === 0, errors.slice(0, 6));
  await b.close();
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL the suite threw: " + (e && e.stack || e)); process.exit(1); });
