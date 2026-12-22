const S2_BASE = process.env.S2_BASE || (() => { throw new Error("S2_BASE unset: run through tools/ui/run.cjs") })();
/* v5.72 (commissioner, 2026-12-17: "In the staff desk, I would like staff to have the ability to see a read-only version of
   every teams' availability submissions. I would also like this page to hold info on TCs that are being used. If a team
   requests a TC or a TC has been used for that week, I want it to be shown here. Separate teams via a dropdown, and list
   the TCs for each team below the main availability graphs separated by day so it is easier to see why the TC took a
   spot from if that was the case."). node tools/ui/run.cjs deskavail.
   The Staff Desk's Availability pane (js/pages/deskav.js): a club picker and a week picker, Team HQ's grid for one night at a
   time (the night strip), and under it the club's training camp requests for the week, by night, an accepted one saying
   where the camp player dressed and which of the club's own players in that group sat out, with their answers. The page is
   the real site on the harness's live mode (tools/ui/desklive.cjs). The recorded league predates the Season 2 schedule, so
   the league read here gains two weeks of the first rostered club's games and two tenures (one player joins between the
   first night's two games, one leaves after that night), and the three tables the pane reads (market_pool_requests,
   game_lineups, availability) answer from the world below. Nothing here writes to the league.
   v5.78 (commissioner, 2026-12-17: "Can you also show what the game lineups were for the completed games per day and the
   scheduled lineups for the coming days of the week?"): between the grid and the requests, the club's filed six for each
   of the week's games, a table a night, each game headed as the grid heads it with Team HQ's word for its sheet (or the
   model's, once it has begun), a camp player and a player who said they could not play marked. The first night's second
   game has three of six on file, one of them a forward who said they could not play it.
   v5.80 (commissioner, 2026-12-17: "remember, there is no position lock, so any player can play any position" and "A team
   MUST play a roster player over a training camp player regardless of position as long as they are available"): Can ice
   a lineup counts any six who said Available (the third night's game, its goaltender out and six skaters in, ices one),
   out of the club's rostered players then; each request carries its game's count of them, the marks Roster can ice a
   lineup and Available rostered player not dressed, and an accepted camp player's spot line names every rostered player
   who said Available and was not dressed, at any position, by name alone (the v5.72 line above named the camp player's
   own group, with answers); the section's head counts the camp players dressed ahead of one.
   v5.81 (commissioner, 2026-12-17, of the v5.72 line: "I want every players who marked availability to be shown, not just
   defensemen but I also want the skipped over roster players to be shown more prominently so it is easier for staff to
   identify which roster players were benched over a tc player"): a request whose camp player is on the filed six while a
   rostered player who said Available is not opens with Team HQ's callout, Benched for a training camp player, naming them
   with their positions, the whole width of the request above its title; under the spot line every other rostered player
   not dressed follows with their answer, no answer first, then not available (a spare player of the club says no for the
   first game), in rink order. The mark Available rostered player not dressed became the callout. Read aloud, the callout's
   lead names its camp player (ui.css .sr), and a camp player left off a filed six while a rostered player who said Available
   sits gets no callout and no count ahead (v5.81, review).
   v5.85 (Rule S2.5; commissioner, 2026-12-17, "Approve all (a)": a pool player "may be requested only for a game in which,
   when the request is made, fewer than six (6) of the club's eligible rostered players have said they are available"): each
   request's count is the one the database took when it was made (the staff read market_pool_request_counts, answered here
   from W.ask), and a request made with six or more is marked Roster could ice a lineup when asked, whatever became of it. The
   accepted camp player was asked for when five had said Available, seven since (no mark, and the callout still names who
   sits); the lapsed request when six had (marked, its camp player never played); the declined one before the league counted;
   the later game's waiting request when two had, six since (no mark). A refused read of the counts fails the week loud.
   Ninth review: a player suspended now (v5.84's p.suspended) is drawn apart under Team HQ's heading and left out of the
   count and the callout for a game still to come, and stays on the active roster for a week played; a change that lands
   while the week is read is read once more when that read settles. */
const mock = require(process.env.S2_MOCK);
const { chromium } = require(mock.PW);
const live = require("./desklive.cjs");
const path = require("path");
let fails = 0;
const A = (name, cond, more) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || more == null ? "" : "  (" + (typeof more === "string" ? more : JSON.stringify(more)).slice(0, 700) + ")")); if (!cond) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOTS = process.env.DESKAVAIL_SHOTS || "";   /* a folder for screenshots, when a reviewer asks for them */
const DAY = 86400e3, HOUR = 3600e3;
const UNIT = { C: "F", LW: "F", RW: "F", LD: "D", RD: "D", D: "D", G: "G" };

/* the world, from the recorded league: the club with a roster (the harness copies one club's Season 1 roster into the
   season on screen), its pro players by group, and camp players from the season's sign-ups who are on no roster */
function world(o) {
  o = o || {};
  const base = live.league({}), spots = base.rosters.spots, club = spots[0].team, team = (c) => base.teams.find((t) => t.code === c);
  const sid = base.seasons.find((s) => s.number === base.season).id, opp = base.teams.map((t) => t.code).filter((c) => c !== club);
  const pro = (u) => spots.filter((s) => s.squad !== "tc" && UNIT[s.position] === u).map((s) => s.profile_id);
  const F = pro("F"), D = pro("D"), G = pro("G");
  const onRoster = new Set(spots.map((s) => s.profile_id)), su = base.signups.filter((s) => !onRoster.has(s.profile_id) && s.status !== "withdrawn");
  const fc = su.filter((s) => UNIT[s.position] === "F").map((s) => s.profile_id), dc = su.filter((s) => UNIT[s.position] === "D").map((s) => s.profile_id);
  if (F.length < 4 || D.length < 3 || !G.length || fc.length < 2 || !dc.length) throw new Error("deskavail: the recorded league lacks the players this suite needs");
  /* game times: a whole hour in UTC, 21:00 and 22:00 in New York for the season's winter dates (EST) */
  const day0 = Math.floor(Date.now() / DAY) * DAY, at = (d, h) => new Date(day0 + d * DAY + (h + 5) * HOUR).toISOString();
  const id = (n) => "00000000-0000-4000-8000-0000000000" + n;
  const game = (n, wk, d, h, home, away, fin) => ({ id: id(n), season_id: sid, week: wk, stage: "regular", scheduled_at: at(d, h), status: fin ? "final" : "scheduled",
    home: home, away: away, home_team_id: team(home).id, away_team_id: team(away).id, home_score: fin ? fin[0] : null, away_score: fin ? fin[1] : null,
    voided: false, forfeit: null, forfeit_team_id: null, went_ot: false, home_shots: null, away_shots: null, limit_week: null, limits_exempt: false });
  const g = {
    P: game("b1", 1, -14, 21, club, opp[6], [3, 2]), Q: game("b2", 1, -13, 21, opp[0], club, [1, 4]),
    A: game("a1", 2, 7, 21, club, opp[0]), B: game("a2", 2, 7, 22, opp[1], club),
    C: game("a3", 2, 8, 21, club, opp[2]), Dg: game("a4", 2, 8, 22, opp[4], club), E: game("a5", 2, 9, 21, club, opp[5])
  };
  /* a note is the database's own words (why a request closed or lapsed), yet the page escapes it like any text: this one
     would draw a bold element and an entity if it were not */
  const W = { base, club, sid, team, g, F, D, G, fc, dc, join: F[3], left: D[2], fail: null, took: [], NOTE: "Closed <b>early</b> & by the sweep &amp; nothing else",
    tcN: spots.filter((s) => s.team === club && s.squad === "tc").length };
  /* v5.81: Season 1's camp squad the copied roster carries (never one of the club's rostered players for a game), and a spare
     rostered player of the club, in none of the lineups, who says they cannot play the first game */
  W.tcIds = spots.filter((s) => s.team === club && s.squad === "tc").map((s) => s.profile_id);
  const busy = [F[0], F[1], F[2], F[3], D[0], D[1], D[2], G[0]], spare = spots.find((s) => s.team === club && s.squad !== "tc" && busy.indexOf(s.profile_id) < 0);
  if (!spare) throw new Error("deskavail: the recorded league lacks a spare rostered player");
  W.nope = spare.profile_id;
  W.ten = [
    { profile_id: W.join, team: club, position: "RW", squad: "pro", joined_at: new Date(Date.parse(g.A.scheduled_at) + 30 * 60e3).toISOString(), left_at: null, how_in: "placed", how_out: null },
    { profile_id: W.left, team: club, position: "LD", squad: "pro", joined_at: new Date(Date.now() - 60 * DAY).toISOString(), left_at: new Date(Date.parse(g.B.scheduled_at) + 2 * HOUR).toISOString(), how_in: "drafted", how_out: "office" }
  ];
  const tid = team(club).id, ts = (ms) => new Date(ms).toISOString();
  /* v5.85 (ninth review): on request (o.susp), a running suspension from play for the defenseman who said yes for the first
     game and sits off its six: v5.84's model marks them suspended, and Team HQ leaves them out of every game to come */
  W.susp = o.susp ? [{ id: id("e1"), mode: "games", scope: "play", venue: null, status: "active", ends_at: null, running: true, team_id: tid, lifted_at: null,
    season_id: sid, served_at: null, created_at: ts(Date.now() - DAY), profile_id: W.left, games_total: 3, games_served: 0, until_season: null }] : [];
  const rq = (n, pid, gm, status, created, answered, ended, note, tm) => ({ id: id("c" + n), season_id: sid, game_id: gm.id, team_id: tm || tid, profile_id: pid, game_at: gm.scheduled_at,
    created_at: ts(created), status: status, answered_at: answered ? ts(answered) : null, ended_at: ended ? ts(ended) : null, note: note || null });
  const tA = Date.parse(g.A.scheduled_at), tC = Date.parse(g.C.scheduled_at), tP = Date.parse(g.P.scheduled_at), tQ = Date.parse(g.Q.scheduled_at), tDg = Date.parse(g.Dg.scheduled_at);
  W.rq = [
    rq(1, fc[0], g.A, "accepted", tA - 2 * DAY, tA - DAY),
    rq(2, dc[0], g.B, "pending", tA - DAY),
    rq(3, fc[1], g.C, "lapsed", tC - DAY, null, tC - 30 * 60e3, "Not answered before the night's lineups locked."),
    rq(4, dc[0], g.C, "declined", tC - 2 * DAY, tC - 1.5 * DAY, null, W.NOTE),
    rq(5, fc[1], g.P, "accepted", tP - 2 * DAY, tP - DAY),
    rq(6, fc[0], g.A, "pending", tA - DAY, null, null, null, team(opp[0]).id),   /* the opponent's own request: never on this club's list */
    rq(7, fc[1], g.Q, "accepted", tQ - 2 * DAY, tQ - DAY),   /* v5.80 (review): the same camp player for the finished week's second night, no sheet filed */
    rq(8, dc[0], g.Dg, "pending", tDg - DAY)   /* v5.80 (review): waiting, for a game six rostered players said yes for: the request the mark was for until v5.85 */
  ];
  /* v5.85: the counts the database took as each request was written (asked_available, asked_eligible; null on a request made
     before the count began), keyed by request */
  W.rid = (n) => id("c" + n);
  W.ask = { [W.rid(1)]: [5, 16], [W.rid(2)]: [2, 16], [W.rid(3)]: [6, 16], [W.rid(4)]: [null, null], [W.rid(5)]: [1, 16], [W.rid(6)]: [0, 0], [W.rid(7)]: [3, 16], [W.rid(8)]: [2, 16] };
  W.asks = [];
  const lu = (gm, s) => ({ game_id: gm.id, team_id: tid, center: s.C || null, lw: s.LW || null, rw: s.RW || null, ld: s.LD || null, rd: s.RD || null, goalie: s.G || null,
    updated_at: ts(Date.parse(gm.scheduled_at) - 3 * HOUR), post_lock: false, post_lock_at: null, post_lock_count: 0 });
  W.lu = [lu(g.A, { LW: fc[0], C: F[0], RW: F[1], LD: D[0], RD: D[1], G: G[0] }), lu(g.P, { C: fc[1], LW: F[0], RW: F[1], LD: D[0], RD: D[1], G: G[0] }),
    lu(g.B, { LW: F[2], C: F[0], RW: F[1] }),   /* v5.78: a draft, three of six; F[2] said no for B */
    lu(g.Dg, { LW: F[1], C: F[0], RW: F[2], LD: D[0], RD: D[1], G: G[0] })];   /* v5.78 (review): the night's second game filed, its first not */
  /* v5.81 (review): the finished week's second game filed without its accepted camp player (fc[1]) or F[0], who said yes for
     it: a camp player left off the six benched no one, whoever sits */
  if (o.qSheet) W.lu.push(lu(g.Q, { LW: F[1], C: F[2], LD: D[0], RD: D[1], G: G[0] }));
  const av = (pid, wk, nights) => ({ id: id("d" + W.av.length), season_id: sid, profile_id: pid, week_key: wk, nights: nights, submitted_at: ts(tA - 3 * DAY), late: false });
  W.av = [];
  /* the six who answered every game of week 2: all yes for the first game; only the first two forwards for the second */
  /* v5.80: night 3's one game (E) has its goaltender out (no) and the player who joined in the week in, six skaters who said
     yes, a lineup under the no position lock ruling of 2026-12-17 ("someone else on the roster can still play goalie") */
  [F[0], F[1], F[2], D[0], D[1], G[0]].forEach((pid, i) => {
    /* v5.85 (tenth review): on request (o.f2no), the third forward says no for the first game, so the suspended defenseman
       is the only rostered player off its six who said Available */
    const gm = {}; gm[g.A.id] = o.f2no && i === 2 ? "no" : "yes"; gm[g.B.id] = i < 2 ? "yes" : "no";
    const n2 = {}; n2[g.C.id] = "yes"; n2[g.Dg.id] = "yes"; const n3 = {}; n3[g.E.id] = i === 5 ? "no" : "yes";
    W.av.push(av(pid, "w2", { n1: { st: "yes", games: gm }, n2: { st: "yes", games: n2 }, n3: { st: "yes", games: n3 } }));
  });
  W.av.push(av(fc[0], "w2", { n1: { st: "yes", games: { [g.A.id]: "yes" } } }));
  /* v5.80 (review): a defenseman on the club for A said yes and is not on its six, where the camp player dressed at Left
     Wing: the spot line names rostered players at any position, not the camp player's own group */
  W.av.push(av(W.left, "w2", { n1: { st: "yes", games: { [g.A.id]: "yes" } } }));
  W.av.push(av(W.nope, "w2", { n1: { st: "no", games: { [g.A.id]: "no" } } }));   /* v5.81: the one Not available below the rest */
  W.av.push(av(W.join, "w2", { n3: { st: "yes", games: { [g.E.id]: "yes" } } }));
  W.av.push(av(F[0], "w1", { n1: { st: "yes", games: { [g.P.id]: "yes" } }, n2: { st: "yes", games: { [g.Q.id]: "yes" } } }));
  W.av.push(av(fc[1], "w1", { n1: { st: "yes", games: { [g.P.id]: "yes" } } }));
  /* v5.85 (tenth review): on request (o.liveA), the league read says it was taken ten minutes into the first night's first
     game, which the model takes as now (M.now = generated), so that game is live and the night's second still to come */
  W.at = o.liveA ? Date.parse(g.A.scheduled_at) + 10 * 60e3 : null;
  const tweak = (b) => {
    if (W.at) b.generated = new Date(W.at).toISOString();
    if (Array.isArray(b.games)) b.games = b.games.concat(Object.keys(g).map((k) => g[k]));
    if (Array.isArray(b.tenures)) b.tenures = b.tenures.concat(W.ten);
    if (Array.isArray(b.suspensions)) b.suspensions = b.suspensions.concat(W.susp);
    return b;
  };
  /* each read is kept with its filters, so a check can tell the pane's reads (by club and week) from any other page's */
  /* v5.85 (tenth review): a failing read waits at W.gate as well, so a check can hold a failure, then let it land */
  const table = (name, rows) => (q) => { W.took.push({ t: name, f: (q.filters || []).map((x) => x.join("=")).join("&") });
    if (W.fail === name) { const f = mock.fail("57014", "canceling statement due to statement timeout"), g = W.gate; return g ? g.then(() => f) : f; } return rows(); };
  W.rpcs = { s2_league: (a) => mock.ok(tweak(live.league(a || {}))),
    /* v5.85: the staff read of those counts, each call kept with the ids it asked for */
    market_pool_request_counts: (a) => {
      const ids = (a && a.p_requests) || null; W.asks.push(ids);
      if (W.fail === "counts") return mock.fail("42501", "Only league staff can read the counts taken at training camp requests.");
      return mock.ok((ids || []).filter((q) => q in W.ask).map((q) => ({ id: q, asked_available: W.ask[q][0], asked_eligible: W.ask[q][1] })));
    } };
  /* v5.85 (ninth review): while W.gate is set, a read of the requests answers what it saw when it came in, once the gate opens */
  W.tables = { market_pool_requests: table("market_pool_requests", () => { const rows = W.rq.slice(); return W.gate ? W.gate.then(() => rows) : rows; }), game_lineups: table("game_lineups", () => W.lu), availability: table("availability", () => W.av) };
  W.paneReads = () => W.took.filter((r) => (r.t === "availability" && /week_key=eq\./.test(r.f)) || (r.t !== "availability" && /team_id=eq\./.test(r.f))).length;
  return W;
}

(async () => {
  const b = await chromium.launch();
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: true }); };
  const T = (s) => String(s || "").replace(/\s+/g, " ").trim();
  /* what the pane shows, read off the page */
  const paneOf = (L) => L.p.evaluate(() => {
    const T = (s) => String(s || "").replace(/\s+/g, " ").trim(), q = (s, r) => (r || document).querySelector(s), qa = (s, r) => [...(r || document).querySelectorAll(s)];
    const club = q("#dkAvailClub"), week = q("#dkAvailWeek"), grid = q("#dkAvailGrid table");
    const rowsIn = (grid) => { const out = []; let grp = null; qa("tbody tr", grid).forEach((tr) => { if (tr.classList.contains("hqx-grp")) { grp = T(tr.textContent); return; }
      out.push({ grp: grp, tag: T((q(".hqx-gtag", tr) || {}).textContent), cells: qa("td .hqx-a", tr).map((c) => c.classList.contains("off") ? "off" : c.classList.contains("yes") ? "yes" : c.classList.contains("no") ? "no" : "none"),
        sr: qa("td .sr", tr).map((c) => T(c.textContent)) }); }); return out; };
    return {
      rail: qa(".dk-side a[data-pane]").map((a) => ({ k: a.dataset.pane, t: T((a.querySelector("span") || {}).textContent), cur: a.getAttribute("aria-current") === "page" })),
      lede: T((q("#dkSub") || {}).textContent),
      clubs: club ? qa("option", club).map((o) => ({ v: o.value, t: T(o.textContent), sel: o.selected })) : null,
      weeks: week ? qa("option", week).map((o) => ({ v: o.value, t: T(o.textContent), sel: o.selected })) : null,
      kicker: T((q("#dkAvailBody .kicker") || {}).textContent), h: T((q("#dkAvailH") || {}).textContent), p: T((q("#dkAvailBody .dk-sh p") || {}).textContent),
      nights: qa("#dkAvailNight button").map((x) => ({ v: x.dataset.v, t: T(x.textContent), on: x.getAttribute("aria-pressed") === "true" })),
      caption: grid ? T((q("caption", grid) || {}).textContent) : null,
      cols: grid ? qa("thead th", grid).slice(1).map((th) => T(th.textContent)) : [],
      rows: grid ? rowsIn(grid) : [],
      foot: grid ? qa("tfoot td", grid).map((td) => ({ ok: !!q(".hqx-ice.ok", td), n: T((q(".t-foot", td) || {}).textContent) })) : [],
      campH: T((q("#dkAvailCampH") || {}).textContent), campP: T((q('[aria-labelledby="dkAvailCampH"] .dk-sh p') || {}).textContent),
      days: qa(".dk-avail-day").map((d) => ({ h: T((q("h4", d) || {}).textContent), none: T((q(":scope > .t-foot", d) || {}).textContent),
        rows: qa(".row", d).map((r) => ({ title: T((q(".title", r) || {}).textContent), subs: qa(".sub", r).map((s) => T(s.textContent)), tag: T((q(".hqx-tag", r) || {}).textContent),
          flags: qa(".hqx-flag", r).map((x) => T(x.textContent)),
          /* v5.81: the callout a request opens with, whether it is the request's first part, and the quieter list of the rest */
          bench: T((q(".dk-avail-bench", r) || {}).textContent), first: !!r.firstElementChild && r.firstElementChild.classList.contains("dk-avail-bench"),
          rest: T((q(".dk-avail-rest", r) || {}).textContent) })) })),
      /* v5.78: the lineups, a table a night: the section's head, the order of the pane's parts, and per night its games
         (head words, Team HQ's or the model's word, the link) and per spot its cells (a name or Open or No lineup on file,
         the flags, how many rows a cell spans) */
      luH: T((q("#dkAvailLuH") || {}).textContent), luP: T((q('[aria-labelledby="dkAvailLuH"] .dk-sh p') || {}).textContent),
      order: qa("#dkAvailBody > #dkAvailGrid, #dkAvailBody > section").map((e) => e.id || e.getAttribute("aria-labelledby")),
      lu: qa(".dk-lu-day").map((d) => ({ h: T((q("h4", d) || {}).textContent), caption: T((q("caption", d) || {}).textContent),
        heads: qa("thead th", d).slice(1).map((th) => ({ g: T((q(".hqx-gh", th) || {}).textContent), st: qa(".dk-lu-st .hqx-tag", th).map((x) => T(x.textContent)), href: q("a", th) ? q("a", th).getAttribute("href") : null })),
        rows: qa("tbody tr", d).map((tr) => ({ s: T((q("th", tr) || {}).textContent), cells: qa("td", tr).map((td) => ({ t: T((q(".dk-lu-p", td) || q(".t-foot", td) || {}).textContent),
          flags: qa(".hqx-flag", td).map((x) => T(x.textContent)), span: td.rowSpan })) })) })),
      state: T((q("#dkAvailBody .empty-state, #dkAvailBody .empty") || {}).textContent),
      retry: !!q('#dkAvailBody [data-act="av-retry"]'),
      hash: location.hash, focus: document.activeElement ? document.activeElement.id || document.activeElement.tagName : null
    };
  });
  const tagOf = (L, pid) => L.p.evaluate((id) => (S2.M.player(id) || {}).tag || null, pid);
  const label = (L, gid) => L.p.evaluate((id) => { const g = S2.M.game(id); return { long: S2.M.etLong(g.at), night: g.night, time: g.time }; }, gid);

  console.log("## a staffer: the rail, the pickers, the week's head, the night strip and Team HQ's grid");
  let W = world();
  let L = await live.open(b, S2_BASE, { persona: "staff", hash: "#/desk?tab=availability&club=" + W.club, rpcs: W.rpcs, tables: W.tables });
  await L.p.waitForSelector("#dkAvailGrid table", { timeout: 10000 }).catch(() => {});
  let v = await paneOf(L);
  A("the rail lists Availability right after Games, as the section on screen",
    v.rail.map((x) => x.k).join() === "today,cases,games,availability,applications,people,transactions,newsroom,committees" && v.rail.filter((x) => x.cur).map((x) => x.k).join() === "availability" && v.rail[3].t === "Availability", v.rail);
  /* v5.78: the lede names the week's lineups too (Rule 5.3), the same exact match */
  A("the lede names the pane's work and its rules", v.lede === "Every club's week, read-only: its availability, the lineups it filed and the training camp requests its management made, by night (Rules 5.1, 5.3 and S2.5).", v.lede);
  const clubsWant = await L.p.evaluate(() => S2.M.teams.map((t) => ({ v: t.code, t: t.full })).sort((a, b) => a.t.localeCompare(b.t)));
  A("the club picker lists every club of the season by name, alphabetically, the address's club picked",
    !!v.clubs && JSON.stringify(v.clubs.map((o) => ({ v: o.v, t: o.t }))) === JSON.stringify(clubsWant) && v.clubs.filter((o) => o.sel).map((o) => o.v).join() === W.club, v.clubs);
  A("the week picker lists the club's two weeks, the next game week picked", !!v.weeks && v.weeks.map((o) => o.v).join() === "w1,w2" && v.weeks.filter((o) => o.sel).map((o) => o.v).join() === "w2" &&
    /^Week 1, [A-Z][a-z]{2} \d{1,2} to (\d{1,2}|[A-Z][a-z]{2} \d{1,2})$/.test(v.weeks[0].t) && /^Week 2, /.test(v.weeks[1].t), v.weeks);
  A("the head: the week, and who still owes an answer (14 of the 20 on the club that week; six answered every game)", v.kicker === v.weeks[1].t && v.h === "14 players still to answer", [v.kicker, v.h]);
  A("...and its sentence names the deadline rule and that the page is read-only", /answers each game by .+ ET \(Rule 5\.1\)\. Read-only: the answers as the club sees them on Team HQ\./.test(v.p), v.p);
  const n1 = await label(L, W.g.A.id), n2 = await label(L, W.g.C.id), n3 = await label(L, W.g.E.id);
  A("the night strip has the week's three nights, the first pressed", v.nights.map((x) => x.v).join() === [n1.night, n2.night, n3.night].join() && v.nights[0].on && !v.nights[1].on, v.nights);
  A("the grid is the first night's: its caption, and one column per game, home or away", v.caption === "Availability for " + n1.long && v.cols.length === 2 && /^vs /.test(v.cols[0]) && /^at /.test(v.cols[1]), [v.caption, v.cols]);
  const own = v.rows.filter((r) => r.grp === "Active roster"), camp = v.rows.filter((r) => r.grp === "Training camp");
  const tg = {}; for (const pid of [W.F[0], W.F[1], W.F[2], W.join, W.left, W.fc[0], W.dc[0]]) tg[pid] = await tagOf(L, pid);
  const row = (pid) => v.rows.find((r) => r.tag === tg[pid]);
  A("every player on the club that night is a row (the one who joined between the games too), and the camp player who accepted",
    own.length === 20 && camp.length === 1 && camp[0].tag === tg[W.fc[0]] && !v.rows.some((r) => r.tag === tg[W.dc[0]]), [own.length, camp.map((r) => r.tag)]);
  A("the answers are the club's: yes and yes, yes and no", JSON.stringify(row(W.F[0]).cells) === '["yes","yes"]' && JSON.stringify(row(W.F[2]).cells) === '["yes","no"]', [row(W.F[0]), row(W.F[2])]);
  A("a player who joined between the games: not on the club for the first, no answer yet for the second", JSON.stringify(row(W.join).cells) === '["off","none"]' && row(W.join).sr[0] === "Not on the club for this game" && row(W.join).sr[1] === "No answer yet", row(W.join));
  A("the camp player: their answer for the game they accepted, not on the club for the other", JSON.stringify(row(W.fc[0]).cells) === '["yes","off"]', row(W.fc[0]));
  /* v5.80: out of the club's rostered players then, the list it counts (19 and 20 on the club, less Season 1's camp squad the
     fixture's copied roster carries), the totals each game's requests gave below until v5.85. Since v5.85 each request
     shows the count the database took when it was made (W.ask, 16 eligible here), which need not match the foot */
  const rosA = 19 - W.tcN, rosB = 20 - W.tcN;
  A("Can ice a lineup counts the club's own players: the first game iced (7 of its rostered players then said Available), the second short (2)",
    v.foot.length === 2 && v.foot[0].ok && v.foot[0].n === "7 of " + rosA && !v.foot[1].ok && v.foot[1].n === "2 of " + rosB, v.foot);

  console.log("## the training camp requests, by night");
  /* v5.80: and the camp players dressed while a rostered player who said Available was not (Rule S2.5) */
  A("the head counts the camp players used, those ahead of an available rostered player, and the requests waiting",
    v.campH === "One camp player used, one ahead of an available rostered player, 2 requests waiting", v.campH);
  A("...and its sentence states the rule the count turns on, as the answers stood when the request was made (v5.80; v5.85)", /^Every request the club's management made for this week's games, by night, with how many of the club's eligible rostered players had said Available for that game when it was made\. A club may ask for a camp player only for a game in which fewer than six had, so a request made with six or more is marked, and no camp player may play while an eligible rostered player who said Available sits, whatever their position \(Rule S2\.5\)\./.test(v.campP)
    /* v5.85 (ninth review): a suspended player is left out of a game still to come, and the sentence says so; tenth review:
       on every game of a night with a game still to come, and the rule's clause says eligible */
    && /with every rostered player not dressed and their answer \(a suspended player is left out on a night with a game still to come, as on Team HQ\): any who said Available come first, called out as benched for a training camp player\.$/.test(v.campP) && !/in that group/.test(v.campP), v.campP);
  A("one group per night, each named for its night", v.days.map((d) => d.h).join("|") === [n1.long, n2.long, n3.long].join("|"), v.days.map((d) => d.h));
  const d1 = v.days[0], d2 = v.days[1], d3 = v.days[2];
  A("the first night: the accepted request, then the one waiting (game order); the opponent's own request is not listed",
    d1.rows.length === 2 && d1.rows[0].title.indexOf(tg[W.fc[0]]) === 0 && d1.rows[0].tag === "Accepted" && d1.rows[1].title.indexOf(tg[W.dc[0]]) === 0 && d1.rows[1].tag === "Requested", d1.rows);
  const sp = d1.rows[0].subs;
  A("the accepted row says the game, when it was asked and accepted", /^vs [A-Z]{2,4}, \d{1,2}:\d{2} [AP]M\. Asked .+ ET\. Accepted .+ ET\.$/.test(sp[0]), sp[0]);
  /* v5.80 (commissioner, 2026-12-17: "A team MUST play a roster player over a training camp player regardless of position as
     long as they are available"): each request says how many of the club's rostered players have said Available for its game,
     out of those it held then (the grid's count less Season 1's camp squad); a camp player on the filed six names every
     rostered player who said Available and was not dressed, at any position, where until v5.80 it named the forwards alone */
  /* v5.85: the count the database took when the request was made: five (ninth review: one below the mark), though seven of
     the grid's players say yes now */
  A("the accepted row says how many of the club's eligible rostered players had said Available for its game when it was asked: five (v5.85)",
    sp.length === 4 && sp[1] === "When this was asked, 5 of the club's 16 eligible rostered players had said Available for this game.", sp);
  /* v5.81 (commissioner, 2026-12-17: "...the skipped over roster players to be shown more prominently"): the rostered players
     who said Available and were not dressed, a forward and a defenseman, open the request in a callout, by name and position
     in rink order; the spot line says where the camp player dressed, and no longer names them */
  const pn = (pid) => L.p.evaluate((id) => S2.M.posName((S2.M.player(id) || {}).pos), pid);
  tg[W.nope] = await tagOf(L, W.nope);
  A("...where the camp player dressed, the spot line alone", sp[2] === "Dressed at Left Wing on the club's filed lineup.", sp[2]);
  A("...the request opens with the rostered players benched for them, by name and position, a forward then a defenseman (v5.81)",
    d1.rows[0].first && d1.rows[0].bench === "Benched for " + tg[W.fc[0]] + ", a training camp player. Said Available and not dressed: " + tg[W.F[2]] + " (" + (await pn(W.F[2])) + "), " + tg[W.left] + " (" + (await pn(W.left)) + ").", d1.rows[0].bench);
  /* the rest, from the grid's own rows (Team HQ's rink order): on the club for the game, not on its six, not benched, not
     Season 1's camp squad, each with no answer, then the spare player's Not available */
  for (const pid of [W.D[0], W.D[1], W.G[0]]) tg[pid] = await tagOf(L, pid);
  const dressed = [W.F[0], W.F[1], W.D[0], W.D[1], W.G[0]].map((pid) => tg[pid]);
  for (const pid of W.tcIds) tg[pid] = await tagOf(L, pid);
  const skip = new Set(dressed.concat([tg[W.F[2]], tg[W.left], tg[W.nope]], W.tcIds.map((pid) => tg[pid])));
  const quiet = own.filter((r) => r.cells[0] !== "off" && !skip.has(r.tag)).map((r) => r.tag + " (No answer yet)").concat([tg[W.nope] + " (Not available)"]);
  A("...then, quieter, every other rostered player not dressed, at any position: no answer first, then not available, in rink order, with Team HQ's words (v5.81)",
    sp[3] === d1.rows[0].rest && d1.rows[0].rest === "Also not dressed: " + quiet.join(", ") + "." && quiet.length >= 3, [d1.rows[0].rest, quiet]);
  A("...and no mark: five had said Available when it was asked, while the callout names who sits now, a late answer binding (v5.85; the callout replaced the mark Available rostered player not dressed, v5.81)",
    !d1.rows[0].flags.length && d1.rows[0].bench !== "", d1.rows[0].flags);
  const box = await L.p.evaluate(() => { const r = document.querySelector(".dk-avail-day .row"), c = r && r.querySelector(".dk-avail-bench"), t = r && r.querySelector(".title");
    if (!c || !t) return null; const cb = c.getBoundingClientRect(), tb = t.getBoundingClientRect(), cs = getComputedStyle(c), rs = getComputedStyle(r);
    return { above: cb.bottom <= tb.top, wide: Math.abs(cb.width - (r.clientWidth - parseFloat(rs.paddingLeft) - parseFloat(rs.paddingRight))) < 1.5,
      edge: /inset/.test(cs.boxShadow), fill: cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent", alert: c.getAttribute("role"),
      seen: (() => { const k = c.querySelector("b").cloneNode(true); k.querySelectorAll(".sr").forEach((n) => n.remove()); return k.textContent.replace(/\s+/g, " ").trim(); })(), sr: (() => { const n = c.querySelector("b .sr"); const ns = n && getComputedStyle(n); return !!ns && ns.position === "absolute" && ns.width === "1px"; })() }; });
  A("...the callout is Team HQ's (its fill and its one inset edge), the request's whole width, above its title, and no alert (v5.81)",
    !!box && box.above && box.wide && box.edge && box.fill && box.alert === null, box);
  /* v5.81 (review): read aloud the callout comes first in its request, so its lead names the camp player; on screen the name
     is the title right under it, so the lead reads as the commissioner's words alone */
  A("...its lead names the camp player to a screen reader alone (ui.css .sr), and reads Benched for a training camp player on screen (v5.81)",
    !!box && box.sr && box.seen === "Benched for a training camp player.", box);
  A("the other night's requests carry no callout and no list of the rest: none was accepted onto a filed six with a rostered player benched",
    d1.rows[1].bench === "" && d1.rows[1].rest === "" && v.days[1].rows.every((r) => r.bench === "" && r.rest === ""), [d1.rows[1], v.days[1].rows]);
  A("the waiting request has its count and no spot line or mark (two of the club's players said Available for that game)",
    d1.rows[1].subs.length === 2 && /Asked .+ ET\.$/.test(d1.rows[1].subs[0]) && d1.rows[1].subs[1] === "When this was asked, 2 of the club's 16 eligible rostered players had said Available for this game." && !d1.rows[1].flags.length, d1.rows[1]);
  A("a note is drawn as text, never as markup", d2.rows[0].subs[2] === W.NOTE && !(await L.p.$(".dk-avail-day .sub b")), d2.rows[0].subs);
  A("the second night: the declined request, then the lapsed one with the sweep's note, then the later game's waiting one", d2.rows.length === 3 && d2.rows[0].tag === "Declined" && /Declined .+ ET\.$/.test(d2.rows[0].subs[0]) &&
    d2.rows[1].tag === "Lapsed" && /Lapsed .+ ET\.$/.test(d2.rows[1].subs[0]) && d2.rows[1].subs[2] === "Not answered before the night's lineups locked.", d2.rows);
  A("...the declined request was made before the league recorded a count (no count, no mark), and the lapsed one when six had said Available: marked, though its camp player never played (v5.85)",
    d2.rows[0].subs[1] === "Asked before the league began recording, at each request, how many of the club's eligible rostered players had said Available." && !d2.rows[0].flags.length
    && d2.rows[1].subs[1] === "When this was asked, 6 of the club's 16 eligible rostered players had said Available for this game." && d2.rows[1].flags.join() === "Roster could ice a lineup when asked", d2.rows);
  A("...and the waiting request for the later game, asked when two had said Available, is not marked, though six have said yes since (v5.85)",
    d2.rows[2].tag === "Requested" && d2.rows[2].subs[1] === "When this was asked, 2 of the club's 16 eligible rostered players had said Available for this game." && !d2.rows[2].flags.length, d2.rows[2]);
  A("the third night says it has none", d3.rows.length === 0 && d3.none === "No request for this night.", d3);
  A("the pane read the three tables for this club and week once each, the camp player's answers in a second read", W.paneReads() === 4, W.took);
  A("...and the counts taken at the club's requests for the week once, by their ids (v5.85)",
    W.asks.length === 1 && JSON.stringify((W.asks[0] || []).slice().sort()) === JSON.stringify([1, 2, 3, 4, 8].map(W.rid).sort()), W.asks);

  console.log("## the week's lineups, a table a night (v5.78)");
  for (const pid of [W.D[0], W.D[1], W.G[0]]) tg[pid] = await tagOf(L, pid);
  A("the lineups sit between the grid and the camp requests", v.order.join() === "dkAvailGrid,dkAvailLuH,dkAvailCampH", v.order);
  A("the head counts the lineups ahead not set yet: two of the week's five are set", v.luH === "3 lineups ahead not set yet", v.luH);
  A("...and its sentence says what a game to come and a game played show, and what a mark means",
    v.luP.indexOf("filed for each of the week's games, by night.") > 0 && /says who played \(Rule 5\.3\)/.test(v.luP) && /\(Rule S2\.5\)/.test(v.luP) && /\(Rule 5\.1\)\.$/.test(v.luP), v.luP);
  A("one table per night, named for its night", v.lu.map((d) => d.h).join("|") === [n1.long, n2.long, n3.long].join("|") && v.lu[0].caption === "Lineups for " + n1.long, v.lu.map((d) => [d.h, d.caption]));
  const l1 = v.lu[0], l2 = v.lu[1], l3 = v.lu[2], cell = (r, i) => (l1.rows[r] || { cells: [] }).cells[i] || {};
  A("the first night's games head its columns as the grid heads them, each a link to its game page, with Team HQ's word for its sheet",
    l1.heads.length === 2 && /^vs [A-Z]{2,4} ?\d{1,2}:\d{2} [AP]M$/.test(l1.heads[0].g) && /^at [A-Z]{2,4} ?\d{1,2}:\d{2} [AP]M$/.test(l1.heads[1].g)
    && l1.heads[0].href === "#/game/" + W.g.A.id && l1.heads[1].href === "#/game/" + W.g.B.id && l1.heads[0].st.join() === "Filed" && l1.heads[1].st.join() === "Draft 3/6", l1.heads);
  A("the spots run down the side in Team HQ's order", l1.rows.map((r) => r.s).join() === "LW,C,RW,LD,RD,G", l1.rows.map((r) => r.s));
  A("a camp player dressed for that game is marked so, and a player who said they could not play is marked so",
    cell(0, 0).t === tg[W.fc[0]] && (cell(0, 0).flags || []).join() === "Camp, this game" && cell(0, 1).t === tg[W.F[2]] && (cell(0, 1).flags || []).join() === "Said not available", [cell(0, 0), cell(0, 1)]);
  A("the club's own players who said yes carry no mark, one player may dress in both games, and a spot not named reads Open",
    cell(1, 0).t === tg[W.F[0]] && !(cell(1, 0).flags || [1]).length && cell(1, 1).t === tg[W.F[0]] && cell(3, 0).t === tg[W.D[0]] && cell(3, 1).t === "Open"
    && cell(5, 0).t === tg[W.G[0]] && cell(5, 1).t === "Open", l1.rows);
  /* v5.78 (review): the second night has its first game with no sheet and its second filed, so the one cell that spans the
     first column shares the first row with the filed game's LW, and every row after holds the filed game's name alone */
  A("a game with no sheet says so once, down its whole column, and its head reads Not filed; the night's other game keeps its own column",
    l2.heads.map((h) => h.st.join()).join() === "Not filed,Filed" && l2.rows[0].cells.length === 2 && l2.rows[0].cells[0].t === "No lineup on file" && l2.rows[0].cells[0].span === 6
    && l2.rows[0].cells[1].t === tg[W.F[1]] && l2.rows.slice(1).map((r) => r.cells.length === 1 ? r.cells[0].t : "?").join() === [W.F[0], W.F[2], W.D[0], W.D[1], W.G[0]].map((p) => tg[p]).join()
    && l3.heads.length === 1 && l3.heads[0].st.join() === "Not filed" && l3.rows[0].cells[0].t === "No lineup on file", [l2, l3.heads]);
  const al = await L.p.evaluate(() => { const th = document.querySelector(".dk-lu tbody th"); return th ? getComputedStyle(th).verticalAlign : null; });
  A("...a spot's label sits on its name's line, at the top of its row (v5.78, review)", al === "top", al);
  await shot(L.p, "avail-1280");

  console.log("## the night strip redraws the grid alone, at once, and the address follows");
  const before = W.paneReads();
  await L.p.click('#dkAvailNight button[data-v="' + n2.night + '"]'); await wait(150);
  v = await paneOf(L);
  A("the second night's grid: its caption and games; the player who left after the first night is not a row",
    v.caption === "Availability for " + n2.long && v.cols.length === 2 && !v.rows.some((r) => r.tag === tg[W.left]) && v.rows.some((r) => r.tag === tg[W.join]), [v.caption, v.rows.length]);
  A("...the strip says so, the address carries the night, and nothing was read again", v.nights[1].on && !v.nights[0].on && v.hash.indexOf("&night=" + n2.night) > 0 && W.paneReads() === before, [v.nights, v.hash]);
  await L.p.click('#dkAvailNight button[data-v="' + n3.night + '"]'); await wait(150);
  v = await paneOf(L);
  A("v5.80: the third night's game, its goaltender out and six skaters in, can ice a lineup (no position lock, Rule 5.2)",
    v.foot.length === 1 && v.foot[0].ok && v.foot[0].n === "6 of " + rosA && JSON.stringify(row(W.G[0]).cells) === '["no"]' && JSON.stringify(row(W.join).cells) === '["yes"]',
    [v.foot, row(W.G[0]), row(W.join)]);
  await L.p.click('#dkAvailNight button[data-v="' + n2.night + '"]'); await wait(150);
  v = await paneOf(L);

  console.log("## the club picker: another club, the address follows, focus stays on the picker");
  await L.p.focus("#dkAvailClub");
  const other = await L.p.evaluate(() => S2.M.team(S2.M.game("00000000-0000-4000-8000-0000000000a1").away).code);
  await L.p.selectOption("#dkAvailClub", other);
  await L.p.waitForFunction(() => /No camp player used|camp player/.test((document.getElementById("dkAvailCampH") || {}).textContent || ""), null, { timeout: 8000 }).catch(() => {});
  v = await paneOf(L);
  A("the week picker now lists that club's weeks (it plays in both), its next game week picked; the address names the club",
    v.weeks.map((o) => o.v).join() === "w1,w2" && v.weeks.filter((o) => o.sel).map((o) => o.v).join() === "w2" && v.hash.indexOf("club=" + other + "&wk=w2") > 0, [v.weeks, v.hash]);
  A("a club the league read gives no players says so instead of an empty grid", v.h === "No players on the club this week" && /No players to show/.test(v.state), [v.h, v.state]);
  A("its own request is on its list, and focus is still on the club picker", v.campH === "No camp player used, one request waiting" && v.days[0].rows.length === 1 && v.focus === "dkAvailClub", [v.campH, v.days, v.focus]);
  A("...and its count is the database's, taken when it asked: no eligible rostered player then, though the league read gives it no players now (v5.85)", v.days[0].rows[0].subs[1] === "When this was asked, the club had no eligible rostered player.", v.days[0].rows[0].subs);
  const reads1 = W.paneReads();
  await L.p.selectOption("#dkAvailClub", W.club); await wait(200);
  v = await paneOf(L);
  A("back to the first club: drawn from what was read a moment ago, with no new read", v.h === "14 players still to answer" && W.paneReads() === reads1, [v.h, W.paneReads(), reads1]);

  console.log("## the week picker: a finished week");
  await L.p.selectOption("#dkAvailWeek", "w1");
  await L.p.waitForFunction(() => /left a game unanswered|Everyone answered/.test((document.getElementById("dkAvailH") || {}).textContent || ""), null, { timeout: 8000 }).catch(() => {});
  v = await paneOf(L);
  const tgc = await tagOf(L, W.fc[1]);
  A("a finished week says who left a game unanswered (the player who joined later is not on that week's club)", v.h === "18 players left a game unanswered" && !v.rows.some((r) => r.tag === tg[W.join]), v.h);
  A("its camp player is in the grid and on the list, where they dressed: asked when one rostered player had said Available, so no mark, and that player dressed too (v5.85)",
    v.rows.some((r) => r.grp === "Training camp" && r.tag === tgc) && v.days[0].rows[0].subs[1] === "When this was asked, 1 of the club's 16 eligible rostered players had said Available for this game."
    && v.days[0].rows[0].subs[2] === "Dressed at Center on the club's filed lineup. Every eligible rostered player who said Available is dressed." && !v.days[0].rows[0].flags.length,   /* v5.85 (tenth review): eligible */ [v.campH, v.days[0] && v.days[0].rows]);
  /* v5.81: nobody benched, so no callout; every other rostered player not dressed follows, none of them having answered */
  A("...with no one benched there is no callout, and the rest follow as Not dressed, each with no answer (v5.81)",
    v.days[0].rows[0].bench === "" && /^Not dressed: .+\.$/.test(v.days[0].rows[0].rest) && v.days[0].rows[0].subs[3] === v.days[0].rows[0].rest
    && v.days[0].rows[0].rest.slice(13, -1).split(", ").every((x) => / \(No answer yet\)$/.test(x)), v.days[0].rows[0]);
  A("...accepted for both nights, they are one camp player used, not two (v5.80 review), and the second night's game had no sheet",
    v.campH === "One camp player used" && v.days.length === 2 && v.days[1].rows.length === 1 && v.days[1].rows[0].tag === "Accepted"
    && v.days[1].rows[0].subs[2] === "No lineup was on file for this game." && !v.days[1].rows[0].flags.length
    && v.days[1].rows[0].subs.length === 3 && v.days[1].rows[0].bench === "" && v.days[1].rows[0].rest === "", [v.campH, v.days]);
  A("its lineups (v5.78): each game carries the model's word, Final, its camp player is marked, the game with no sheet says so, and the head counts it",
    v.luH === "One game without a full lineup on file" && v.lu.length === 2 && v.lu.every((d) => d.heads.length === 1 && d.heads[0].st.join() === "Final")
    && v.lu[0].rows[1].cells[0].t === tgc && v.lu[0].rows[1].cells[0].flags.join() === "Camp, this game" && v.lu[1].rows[0].cells[0].t === "No lineup on file", [v.luH, v.lu]);
  await shot(L.p, "avail-week1-1280");
  A("no page error, nothing unanswered", L.errors.length === 0 && L.unexpected().length === 0, [L.errors, L.unexpected()]);
  await L.close();

  console.log("## a staff alert's link: a game names its week and night");
  W = world();
  L = await live.open(b, S2_BASE, { persona: "staff", hash: "#/desk?tab=availability&club=" + W.club + "&g=" + W.g.C.id, rpcs: W.rpcs, tables: W.tables });
  await L.p.waitForSelector("#dkAvailGrid table", { timeout: 10000 }).catch(() => {});
  v = await paneOf(L);
  A("the link lands on the game's week and night", v.weeks.filter((o) => o.sel).map((o) => o.v).join() === "w2" && v.nights[1] && v.nights[1].on && v.caption === "Availability for " + n2.long, [v.weeks, v.nights, v.caption]);
  A("no page error", L.errors.length === 0, L.errors);
  await L.close();

  console.log("## a camp player left off a filed six while a rostered player who said Available sits: benched for no one (v5.81, review)");
  W = world({ qSheet: true });
  L = await live.open(b, S2_BASE, { persona: "staff", hash: "#/desk?tab=availability&club=" + W.club, rpcs: W.rpcs, tables: W.tables });
  await L.p.waitForSelector("#dkAvailGrid table", { timeout: 10000 }).catch(() => {});
  await L.p.selectOption("#dkAvailWeek", "w1");
  await L.p.waitForFunction(() => /left a game unanswered|Everyone answered/.test((document.getElementById("dkAvailH") || {}).textContent || ""), null, { timeout: 8000 }).catch(() => {});
  v = await paneOf(L);
  const qr = v.days[1] && v.days[1].rows[0];
  A("its request says the camp player is not on the filed six, with no callout and no list of the rest",
    !!qr && qr.tag === "Accepted" && qr.subs[2] === "Not on the club's filed lineup for this game." && qr.subs.length === 3 && qr.bench === "" && !qr.first && qr.rest === "" && !qr.flags.length, qr);
  A("...and the head counts no camp player ahead of an available rostered player (the head and the callout read one list)", v.campH === "One camp player used", v.campH);
  A("no page error", L.errors.length === 0, L.errors);
  await L.close();

  console.log("## a player suspended now: drawn apart and out of the count and the callout for a game still to come, kept for a week played (v5.85, ninth review)");
  W = world({ susp: true });
  L = await live.open(b, S2_BASE, { persona: "staff", hash: "#/desk?tab=availability&club=" + W.club, rpcs: W.rpcs, tables: W.tables });
  await L.p.waitForSelector("#dkAvailGrid table", { timeout: 10000 }).catch(() => {});
  v = await paneOf(L);
  const SUSP = "Suspended, cannot dress (Rule 7.2)", sus = v.rows.filter((r) => r.grp === SUSP);
  A("the first night, its games still to come: the suspended player in Team HQ's own group for them, not on the active roster",
    sus.length === 1 && sus[0].tag === tg[W.left] && !v.rows.some((r) => r.grp === "Active roster" && r.tag === tg[W.left]), v.rows.map((r) => r.grp + ": " + r.tag));
  A("...and out of each game's count, the first still iced (six who said Available, of one fewer)",
    v.foot.length === 2 && v.foot[0].ok && v.foot[0].n === "6 of " + (rosA - 1) && !v.foot[1].ok && v.foot[1].n === "2 of " + (rosB - 1), v.foot);
  const s1 = v.days[0] && v.days[0].rows[0];
  A("...and the callout names only who could dress: the forward who said Available, not the suspended defenseman",
    !!s1 && s1.first && s1.bench === "Benched for " + tg[W.fc[0]] + ", a training camp player. Said Available and not dressed: " + tg[W.F[2]] + " (" + (await pn(W.F[2])) + ").", s1 && s1.bench);
  A("...and the head still counts one camp player ahead of an available rostered player", v.campH === "One camp player used, one ahead of an available rostered player, 2 requests waiting", v.campH);
  await L.p.selectOption("#dkAvailWeek", "w1");
  await L.p.waitForFunction(() => /left a game unanswered|Everyone answered/.test((document.getElementById("dkAvailH") || {}).textContent || ""), null, { timeout: 8000 }).catch(() => {});
  v = await paneOf(L);
  A("a week played: the same player on the active roster and no suspended group (the read cannot say which games a suspension covered)",
    v.rows.some((r) => r.grp === "Active roster" && r.tag === tg[W.left]) && !v.rows.some((r) => r.grp === SUSP), v.rows.map((r) => r.grp + ": " + r.tag));
  A("no page error", L.errors.length === 0, L.errors);
  await L.close();

  console.log("## a night with one game begun and one still to come: the suspended player is apart for the night and out of both games (v5.85, tenth review)");
  W = world({ susp: true, liveA: true });
  L = await live.open(b, S2_BASE, { persona: "staff", clock: W.at, hash: "#/desk?tab=availability&club=" + W.club, rpcs: W.rpcs, tables: W.tables });
  await L.p.waitForSelector("#dkAvailGrid table", { timeout: 10000 }).catch(() => {});
  v = await paneOf(L);
  const mixed = await L.p.evaluate((ids) => ids.map((i) => S2.M.game(i).state), [W.g.A.id, W.g.B.id]);
  A("the clock sits ten minutes into the first night's first game: it is live, the night's second game still to come, and that night is the one shown",
    mixed.join() === "live,upcoming" && v.caption === "Availability for " + n1.long && v.cols.length === 2, [mixed, v.caption]);
  A("...the suspended player in Team HQ's group for them, and out of both games' counts, the begun one too (six who said Available, of one fewer)",
    v.rows.filter((r) => r.grp === SUSP).length === 1 && v.rows.some((r) => r.grp === SUSP && r.tag === tg[W.left])
    && v.foot.length === 2 && v.foot[0].ok && v.foot[0].n === "6 of " + (rosA - 1) && !v.foot[1].ok && v.foot[1].n === "2 of " + (rosB - 1), [v.rows.filter((r) => r.grp === SUSP), v.foot]);
  const m1 = v.days[0] && v.days[0].rows[0];
  A("...and the begun game's callout names only who could dress, not the suspended defenseman who said Available for it",
    !!m1 && m1.first && m1.bench === "Benched for " + tg[W.fc[0]] + ", a training camp player. Said Available and not dressed: " + tg[W.F[2]] + " (" + (await pn(W.F[2])) + ").", m1 && m1.bench);
  A("no page error", L.errors.length === 0, L.errors);
  await L.close();

  console.log("## the suspended player the only one off the six who said Available: no callout, and every eligible one is dressed (v5.85, tenth review)");
  W = world({ susp: true, f2no: true });
  L = await live.open(b, S2_BASE, { persona: "staff", hash: "#/desk?tab=availability&club=" + W.club, rpcs: W.rpcs, tables: W.tables });
  await L.p.waitForSelector("#dkAvailGrid table", { timeout: 10000 }).catch(() => {});
  v = await paneOf(L);
  const e1 = v.days[0] && v.days[0].rows[0];
  A("the camp player's request opens with no callout, and its spot line says every eligible rostered player who said Available is dressed, never every rostered player",
    !!e1 && e1.bench === "" && !e1.first && e1.subs.some((s) => /^Dressed at .+ on the club's filed lineup\. Every eligible rostered player who said Available is dressed\.$/.test(s))
    && !e1.subs.some((s) => /Every rostered player who said Available/.test(s)), e1);
  A("...and the head counts no camp player ahead of an available rostered player (the head and the callout read one list)", v.campH === "One camp player used, 2 requests waiting", v.campH);
  A("no page error", L.errors.length === 0, L.errors);
  await L.close();

  console.log("## a change that lands while the week is read is read once more when that read settles (v5.85, ninth review)");
  W = world();
  L = await live.open(b, S2_BASE, { persona: "staff", hash: "#/desk?tab=availability&club=" + W.club, rpcs: W.rpcs, tables: W.tables });
  await L.p.waitForSelector("#dkAvailGrid table", { timeout: 10000 }).catch(() => {});
  const reqReads = () => W.took.filter((r) => r.t === "market_pool_requests" && /team_id=eq\./.test(r.f)).length, q0 = reqReads();
  let openGate = null; W.gate = new Promise((res) => { openGate = res; });
  await L.p.evaluate(() => S2.live.emit("market", {}));   /* a change: the pane reads the week again, and the read waits at the gate */
  for (let i = 0; i < 100 && reqReads() === q0; i++) await wait(50);
  const held = reqReads() === q0 + 1;
  /* a second change lands while that read is held: a request for the third night's game */
  W.rq.push(Object.assign({}, W.rq[1], { id: W.rid(9), game_id: W.g.E.id, game_at: W.g.E.scheduled_at, created_at: new Date(Date.now() - 60e3).toISOString() }));
  W.ask[W.rid(9)] = [1, 16];
  await L.p.evaluate(() => S2.live.emit("market", {}));
  await wait(150);
  W.gate = null; openGate();
  await L.p.waitForFunction(() => { const d = document.querySelectorAll(".dk-avail-day")[2]; return !!d && d.querySelectorAll(".row").length === 1; }, null, { timeout: 8000 }).catch(() => {});
  await wait(300);
  v = await paneOf(L);
  A("the request made while the week was being read is drawn: the read held at the gate, then one more read, none after",
    held && !!v.days[2] && v.days[2].rows.length === 1 && /^When this was asked, 1 of the club's 16 /.test(v.days[2].rows[0].subs[1] || "") && reqReads() === q0 + 2,
    [held, reqReads() - q0, v.days.map((d) => d.rows.length)]);
  A("no page error", L.errors.length === 0, L.errors);
  await L.close();

  console.log("## a change that lands while a failing read is under way reads the week again, and the pane says it is reading (v5.85, tenth review)");
  W = world(); W.fail = "market_pool_requests";
  let open1 = null, open2 = null; W.gate = new Promise((res) => { open1 = res; });
  L = await live.open(b, S2_BASE, { persona: "staff", hash: "#/desk?tab=availability&club=" + W.club, rpcs: W.rpcs, tables: W.tables, allow: /Staff Desk availability: the week could not be read/ });
  const fr = () => W.took.filter((r) => r.t === "market_pool_requests" && /team_id=eq\./.test(r.f)).length;
  for (let i = 0; i < 100 && fr() === 0; i++) await wait(50);
  const held1 = fr() === 1;
  W.fail = null;   /* the held read fails when it lands; every read after it answers */
  await L.p.evaluate(() => S2.live.emit("market", {}));
  await wait(150);
  W.gate = new Promise((res) => { open2 = res; });
  open1();
  for (let i = 0; i < 100 && fr() < 2; i++) await wait(50);
  await wait(150);
  v = await paneOf(L);
  A("the first read fails as the change lands: the week is read again at once, and the pane says it is reading, not the failure with a Try again that would wait",
    held1 && fr() === 2 && /^Loading the week/.test(v.state) && !v.retry && !v.caption, [held1, fr(), v.state]);   /* v6.15 (components-1): every wait drawn through the kit says Loading. The check is the same: the pane waits, it does not show the failure */
  W.gate = null; open2();
  await L.p.waitForSelector("#dkAvailGrid table", { timeout: 8000 }).catch(() => {});
  await wait(200);
  v = await paneOf(L);
  A("...and that read draws the week, with no read after it", v.h === "14 players still to answer" && v.days.length === 3 && fr() === 2, [v.h, fr()]);
  A("no page error beyond the failure the page reported", L.errors.length === 0, L.errors);
  await L.close();

  console.log("## a change made while staff look at another week is read when they come back to it (v5.85, tenth review)");
  W = world();
  L = await live.open(b, S2_BASE, { persona: "staff", hash: "#/desk?tab=availability&club=" + W.club, rpcs: W.rpcs, tables: W.tables });
  await L.p.waitForSelector("#dkAvailGrid table", { timeout: 10000 }).catch(() => {});
  await L.p.selectOption("#dkAvailWeek", "w1");
  await L.p.waitForFunction(() => /left a game unanswered|Everyone answered/.test((document.getElementById("dkAvailH") || {}).textContent || ""), null, { timeout: 8000 }).catch(() => {});
  /* a request for the second week's third night, made while the first week is on screen */
  W.rq.push(Object.assign({}, W.rq[1], { id: W.rid(9), game_id: W.g.E.id, game_at: W.g.E.scheduled_at, created_at: new Date(Date.now() - 60e3).toISOString() }));
  W.ask[W.rid(9)] = [1, 16];
  await L.p.evaluate(() => S2.live.emit("market", {}));
  await wait(300);
  await L.p.selectOption("#dkAvailWeek", "w2");
  await L.p.waitForFunction(() => { const d = document.querySelectorAll(".dk-avail-day")[2]; return !!d && d.querySelectorAll(".row").length === 1; }, null, { timeout: 8000 }).catch(() => {});
  v = await paneOf(L);
  A("back on the week, the request made while another week was shown is drawn: the week was read again, not drawn from its read a minute before",
    !!v.days[2] && v.days[2].rows.length === 1 && /^When this was asked, 1 of the club's 16 /.test(v.days[2].rows[0].subs[1] || ""), v.days.map((d) => d.rows.length));
  A("no page error", L.errors.length === 0, L.errors);
  await L.close();

  console.log("## a read that fails is said, never drawn as empty, and Try again reads it");
  W = world(); W.fail = "market_pool_requests";
  L = await live.open(b, S2_BASE, { persona: "staff", hash: "#/desk?tab=availability&club=" + W.club, rpcs: W.rpcs, tables: W.tables, allow: /Staff Desk availability: the week could not be read/ });
  await L.p.waitForSelector('#dkAvailBody [data-act="av-retry"]', { timeout: 10000 }).catch(() => {});
  v = await paneOf(L);
  A("the failure is said with the database's words and a Try again, and no grid or list is drawn", /This week did not load/.test(v.state) && /canceling statement due to statement timeout/.test(v.state) && v.retry && !v.caption && !v.days.length, v.state);
  A("...and no lineup table either (v5.78)", !v.lu.length && !v.luH, v.lu);
  W.fail = null;
  await L.p.click('#dkAvailBody [data-act="av-retry"]');
  await L.p.waitForSelector("#dkAvailGrid table", { timeout: 8000 }).catch(() => {});
  v = await paneOf(L);
  A("Try again reads the week and draws it", v.h === "14 players still to answer" && v.days.length === 3, v.h);
  A("...its lineups too (v5.78)", v.lu.length === 3 && v.luH === "3 lineups ahead not set yet", [v.lu.length, v.luH]);
  A("no page error beyond the failure the page reported", L.errors.length === 0, L.errors);
  await L.close();

  console.log("## a refused read of the counts is said too, never drawn as a request without its count (v5.85)");
  W = world(); W.fail = "counts";
  L = await live.open(b, S2_BASE, { persona: "staff", hash: "#/desk?tab=availability&club=" + W.club, rpcs: W.rpcs, tables: W.tables, allow: /Staff Desk availability: the week could not be read/ });
  await L.p.waitForSelector('#dkAvailBody [data-act="av-retry"]', { timeout: 10000 }).catch(() => {});
  v = await paneOf(L);
  /* v6.15 (components-3): a failed read on a staff page says what did not load ("This week did not load") */
  A("the database's words and a Try again, and no request drawn", /This week did not load/.test(v.state) && /Only league staff can read the counts taken at training camp requests\./.test(v.state) && v.retry && !v.days.length, v.state);
  W.fail = null;
  await L.p.click('#dkAvailBody [data-act="av-retry"]');
  await L.p.waitForSelector("#dkAvailGrid table", { timeout: 8000 }).catch(() => {});
  v = await paneOf(L);
  A("...Try again reads it and draws all five requests, two, three and none a night, each with its count (the first: 5 of 16)", v.days.map((d) => d.rows.length).join() === "2,3,0"
    && v.days[0].rows[0].subs[1] === "When this was asked, 5 of the club's 16 eligible rostered players had said Available for this game."
    && v.days.every((d) => d.rows.every((r) => r.subs.some((s) => /^When this was asked, |^Asked before the league began recording/.test(s)))), v.days);
  A("no page error beyond the failure the page reported", L.errors.length === 0, L.errors);
  await L.close();

  console.log("## a commissioner sees it; a member is kept off the desk and reads nothing of it");
  W = world();
  L = await live.open(b, S2_BASE, { persona: "commissioner", hash: "#/desk?tab=availability&club=" + W.club, rpcs: W.rpcs, tables: W.tables });
  await L.p.waitForSelector("#dkAvailGrid table", { timeout: 10000 }).catch(() => {});
  v = await paneOf(L);
  A("a commissioner: the same pane", v.h === "14 players still to answer" && v.campH === "One camp player used, one ahead of an available rostered player, 2 requests waiting" && L.errors.length === 0, [v.h, L.errors]);
  await L.close();
  W = world();
  L = await live.open(b, S2_BASE, { persona: "member", hash: "#/desk?tab=availability&club=" + W.club, rpcs: W.rpcs, tables: W.tables, locked: true });
  A("a member: the staff-only page, and none of the pane's reads, the counts' staff read included (v5.85)", !(await L.p.$("#dkAvail")) && W.paneReads() === 0 && W.asks.length === 0, [W.took, W.asks]);
  await L.close();

  console.log("## a phone: the pickers stack, nothing runs off the side");
  W = world();
  L = await live.open(b, S2_BASE, { persona: "staff", w: 390, hash: "#/desk?tab=availability&club=" + W.club, rpcs: W.rpcs, tables: W.tables });
  await L.p.waitForSelector("#dkAvailGrid table", { timeout: 10000 }).catch(() => {});
  const ph = await L.p.evaluate(() => ({ cols: getComputedStyle(document.querySelector(".dk-avail-pick")).gridTemplateColumns.split(" ").length, over: document.documentElement.scrollWidth - window.innerWidth }));
  A("one column of pickers, and the page no wider than the phone", ph.cols === 1 && ph.over <= 0, ph);
  const cph = await L.p.evaluate(() => { const c = document.querySelector(".dk-avail-bench"), r = c && c.closest(".row"); if (!c) return null;
    const cb = c.getBoundingClientRect(), rb = r.getBoundingClientRect(); return { inside: cb.left >= rb.left && cb.right <= rb.right + 0.5, fits: c.scrollWidth <= c.clientWidth }; });
  A("the callout keeps inside its request on a phone, its names wrapping (v5.81)", !!cph && cph.inside && cph.fits, cph);
  const lph = await L.p.evaluate(() => { const t = document.querySelector(".dk-lu"), w = t && t.closest(".tbl-wrap"); return w ? { x: getComputedStyle(w).overflowX, wide: t.scrollWidth, box: w.clientWidth } : null; });
  A("a night's lineup table scrolls sideways in its own box, as the grid does (v5.78)", !!lph && lph.x === "auto", lph);
  const corner = await L.p.evaluate(() => { const th = document.querySelector(".dk-lu thead th"), cs = th && getComputedStyle(th); return cs ? { pos: cs.position, left: cs.left, z: cs.zIndex } : null; });
  A("...its corner stays pinned over the spots, so the game heads slide under it, never over them (v5.78, review)", !!corner && corner.pos === "sticky" && corner.left === "0px" && corner.z === "2", corner);
  await shot(L.p, "avail-390");
  A("no page error", L.errors.length === 0, L.errors);
  await L.close();

  console.log("## a sheet's word turns at the night's lock while the page sits open: in place, with nothing written or read (v5.78, review)");
  W = world();
  const lockA = Date.parse(W.g.A.scheduled_at) - 30 * 60e3;   /* the first game of the night: its own lock is the night's deadline */
  L = await live.open(b, S2_BASE, { persona: "staff", clock: lockA - 2 * 60e3, hash: "#/desk?tab=availability&club=" + W.club, rpcs: W.rpcs, tables: W.tables });
  await L.p.waitForSelector(".dk-lu", { timeout: 10000 }).catch(() => {});
  const words = () => L.p.evaluate(() => { const d = document.querySelector(".dk-lu-day"); return d ? [...d.querySelectorAll(".dk-lu-st")].map((s) => s.textContent.trim()) : null; });
  const w0 = await words(), r0 = W.paneReads();
  await L.p.evaluate(() => { const t = document.querySelector(".dk-lu"); if (t) t.dataset.kept = "1"; });
  A("two minutes before the night's lock: the first game Filed, the second a draft", (w0 || []).join() === "Filed,Draft 3/6", w0);
  await L.ctx.clock.fastForward(3 * 60e3);
  await L.p.waitForFunction(() => { const d = document.querySelector(".dk-lu-day"); return !!d && /Published/.test(d.textContent); }, null, { timeout: 5000 }).catch(() => {});
  const w1 = await words(), kept = await L.p.evaluate(() => { const t = document.querySelector(".dk-lu"); return !!t && t.dataset.kept === "1"; });
  A("...past it: the filed sheet reads Published, the draft Forfeit: no lineup, as Team HQ's own turn (Rules 3.2 and 5.3)", (w1 || []).join() === "Published,Forfeit: no lineup", w1);
  A("...the words alone were rewritten, in the table already drawn, and nothing was read again", kept && W.paneReads() === r0, [kept, W.paneReads(), r0]);
  A("no page error", L.errors.length === 0, L.errors);
  await L.close();

  await b.close();
  console.log(fails ? "\n" + fails + " FAILED" : "\nall passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
