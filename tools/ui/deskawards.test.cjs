const S2_BASE = process.env.S2_BASE || (() => { throw new Error("S2_BASE unset: run through tools/ui/run.cjs") })();
/* v5.88 (commissioner, 2026-12-17: "Create a page in the staff desk that is only visible to the commissioners and the
   statistics manager for awarding player of the week awards, season awards, "all team" awards for the season, and other
   relevant awards that are handed out by a league. to assist, give a few different options for each award to help them
   pick for the best options. Align the page with the Apple design skill like the rest of the site. Make the page feel
   built in, not bolted on."). node tools/ui/run.cjs deskawards.
   The Staff Desk's Awards pane (js/pages/deskawards.js) on the harness's live mode (tools/ui/desklive.cjs): who sees it
   (a commissioner and the Statistics and imports manager; the rail, the address, the Workspaces menu and search leave it
   out for anyone else), its four sections (Week, Month, Season, All-CGHL), a pick and its Undo, taking a pick back,
   replacing one, the finalists' three to five, the twelve places of the two teams, and Publish, whose sheet shows the
   story exactly as award_publish words it ("Just list the awarded players and their stats"). The awards read
   (awards_desk) and the three doors (award_pick, award_unpick, award_publish) answer from a small world below in the
   database's own shapes and words (sql/2026-12-17-awards-desk-v583.sql); its names are placeholders, the clubs the
   recorded league's. Nothing here writes to the league. */
const mock = require(process.env.S2_MOCK);
const { chromium } = require(mock.PW);
const live = require("./desklive.cjs");
const path = require("path");
let fails = 0;
const A = (name, cond, more) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || more == null ? "" : "  (" + (typeof more === "string" ? more : JSON.stringify(more)).slice(0, 700) + ")")); if (!cond) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOTS = process.env.DESKAWARDS_SHOTS || "";   /* a folder for screenshots, when a reviewer asks for them */
const NASTY = "Tag <b>bold</b> & co";   /* a gamertag the page must escape, never draw as markup */

/* the world: the season on screen, its clubs, and placeholder players on real profile ids from the recording (the page links
   each to its player page). end: the regular season and the final are over, so every season award is open */
function world(end) {
  const base = live.league({}), sid = base.seasons.find((s) => s.number === base.season).id, T = base.teams;
  const ids = [...new Set(base.rosters.spots.map((s) => s.profile_id).concat(base.signups.map((s) => s.profile_id)))].filter(Boolean);
  if (ids.length < 26 || T.length < 4) throw new Error("deskawards: the recorded league lacks the players this suite needs");
  const P = ids.slice(0, 26).map((id, i) => ({ profile_id: id, tag: i === 7 ? NASTY : "Player " + String.fromCharCode(65 + i), team: T[i % T.length].code, club: T[i % T.length].name }));
  const sk = (i, gp) => gp + " GP, " + (9 - i % 5) + " G, " + (11 - i % 4) + " A, " + (20 - i % 7) + " PTS, +" + (8 - i % 3);
  const gl = (i, gp) => gp + " GP, ." + (930 - i) + " SV%, " + (1.9 + i / 10).toFixed(2) + " GAA";
  const fo = (i) => (12 - i % 6) + "-" + (3 + i % 6) + "-1, +" + (25 - (i % 6) * 4) + " goal difference, " + (4 - i % 3) + " completed trades";
  const cands = (list, line, slot) => list.map((i, n) => Object.assign({}, P[i], { place: n + 1, slot: slot || null, stat_line: line(i, 3 + (i % 3)), gp: 3 + (i % 3) }));
  const W = { sid, P, base, end, picks: [], winners: {}, took: [], fail: {}, readFail: false, n: 0 };
  W.week = {
    1: { potw_forward: cands([0, 1, 2, 3, 4], sk), potw_defense: cands([5, 6, 7, 8, 9], sk), potw_goalie: cands([10, 11, 12], gl) },
    2: { potw_forward: [], potw_defense: [], potw_goalie: [] }
  };
  W.month = { 12: cands([0, 2, 4, 1, 3], sk), 1: [], 2: [] };
  const team = (pos, list, line) => cands(list, line, pos);
  W.award = {
    finalist_mvp: { kind: "finalists", label: "Most Valuable Player", c: cands([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], sk) },
    finalist_best_goalie: { kind: "finalists", label: "Best Goaltender", c: cands([10, 11, 12], gl) },
    finalist_best_defenseman: { kind: "finalists", label: "Best Defenseman", c: cands([5, 6, 7, 8, 9], sk) },
    finalist_rookie_of_year: { kind: "finalists", label: "Rookie of the Year", c: cands([13, 14, 15, 16, 17], sk) },
    all_cghl: { kind: "teams", label: "All-CGHL Teams", c: [].concat(team("LW", [0, 1, 13], sk), team("C", [2, 14, 15], sk), team("RW", [3, 4, 16], sk),
      team("D", [5, 6, 7, 8, 9, 17], sk), team("G", [10, 11, 12], gl)) },
    playoff_mvp: { kind: "single", label: "Playoff MVP", c: cands([0, 1, 2, 3, 4], sk) },
    gm_of_year: { kind: "single", label: "GM of the Year", c: cands([18, 19, 20], fo) },
    owner_of_year: { kind: "single", label: "Owner of the Year", c: cands([21, 22, 23], fo) },
    most_improved: { kind: "single", label: "Most Improved Player", c: cands([24, 25, 0], (i) => "+" + (2 - i / 50).toFixed(2) + " Three Stars score a game over Season 1") }
  };
  return W;
}
const LABEL = { 12: "December", 1: "January", 2: "February" };
const pub = (W, award, period) => W.picks.filter((k) => k.award === award && (period == null || k.period === period) && k.published_at);
/* public.awards_desk's answer, from the world */
function desk(W) {
  const out = (k) => ({ id: k.id, profile_id: k.profile_id, tag: k.tag, team: k.team, club: k.club, slot: k.slot || null, stat_line: k.stat_line, place: k.place, picked_at: k.picked_at, by: "Commissioner One", published_at: k.published_at });
  const picks = (award, period) => W.picks.filter((k) => k.award === award && (period == null ? k.period == null : k.period === period)).map(out);
  const weeks = [1, 2].map((wk) => {
    const done = wk === 1 || W.end, named = !!W.winners["w" + wk];
    return { week: wk, done: done, named: named, names_at: wk === 1 ? "2026-12-21T15:00:00+00:00" : "2026-12-28T15:00:00+00:00",
      groups: ["potw_forward", "potw_defense", "potw_goalie"].map((a) => ({ award: a, candidates: done && !named ? W.week[wk][a] : [], picks: picks(a, wk),
        winner: named ? W.winners["w" + wk][a] || null : null })) };
  });
  const months = [12, 1, 2].map((m) => ({ month: m, label: LABEL[m], done: m === 12 && W.end, candidates: m === 12 && W.end ? W.month[12] : [], picks: picks("potm", m),
    winner: W.winners["m" + m] || null }));
  const awards = Object.keys(W.award).map((a) => {
    const x = W.award[a], p = picks(a, null), at = p.filter((k) => k.published_at).map((k) => k.published_at).sort().pop() || null;
    const open = a === "playoff_mvp" ? W.end : W.end;
    return { award: a, kind: x.kind, label: x.label, candidates: x.c, winner: W.winners[a] || null, picks: p, published_at: at,
      ready: open && !at, why_not: open ? null : a === "playoff_mvp" ? "The Playoff MVP can be published once the final is decided."
        : x.kind === "finalists" ? "Finalists can be named once the regular season's last game is final." : "This award can be published once the regular season's last game is final.",
      finalists_on: true };
  });
  return { season: { id: W.sid, number: W.base.season, name: "Season " + W.base.season }, regular_done: !!W.end, champion: !!W.end, vote_closes_at: null,
    weeks: weeks, months: months, awards: awards };
}
/* the three doors, in the database's words (award_pick, award_unpick, award_publish) */
function doors(W) {
  const err = (code, msg) => mock.fail(code, msg);
  const board = (award, period) => award.indexOf("potw_") === 0 ? W.week[period][award] : award === "potm" ? W.month[period] : W.award[award].c;
  return {
    award_pick: async (a) => {
      W.took.push({ d: "award_pick", a: a }); await wait(120);
      if (W.fail.award_pick) return err(W.fail.award_pick[0], W.fail.award_pick[1]);
      const slot = a.p_slot || "", pos = a.p_award === "all_cghl" ? (/^[12](LW|C|RW|G)$/.test(slot) ? slot.slice(1) : /^[12]D[12]$/.test(slot) ? "D" : null) : null;
      const c = board(a.p_award, a.p_period).filter((x) => x.profile_id === a.p_profile && (!pos || x.slot === pos))[0];
      if (!c) return err("22023", "That player is not among the eligible candidates for this award.");
      const same = (k) => k.award === a.p_award && k.period === a.p_period;
      if (W.picks.some((k) => same(k) && k.published_at && (a.p_award.indexOf("finalist_") === 0 || k.slot === slot))) return err("22023", "That award has been published; it is on the record now.");
      let old = null;
      if (a.p_award.indexOf("finalist_") === 0) {
        if (W.picks.some((k) => same(k) && k.profile_id === a.p_profile)) return err("22023", c.tag + " is already a finalist.");
        if (W.picks.filter(same).length >= 5) return err("22023", "An award has at most five finalists; take one off first (Rule 9.2).");
      } else if (a.p_award === "all_cghl") {
        const other = W.picks.filter((k) => same(k) && k.profile_id === a.p_profile && k.slot !== slot)[0];
        if (other) return err("22023", c.tag + " is already on the " + (other.slot[0] === "1" ? "First" : "Second") + " Team; take them off there first.");
        old = W.picks.filter((k) => same(k) && k.slot === slot)[0] || null;
      } else old = W.picks.filter(same)[0] || null;
      if (old && old.profile_id === a.p_profile) return mock.ok({ id: old.id, replaced: null, unchanged: true });
      if (old) W.picks = W.picks.filter((k) => k !== old);
      const id = "00000000-0000-4000-8000-0000000a" + String(++W.n).padStart(4, "0");
      W.picks.push(Object.assign({}, c, { id: id, award: a.p_award, period: a.p_period, slot: slot, picked_at: new Date().toISOString(), published_at: null }));
      return mock.ok({ id: id, unchanged: false, replaced: old ? { profile_id: old.profile_id, slot: old.slot || null } : null });
    },
    award_unpick: async (a) => {
      W.took.push({ d: "award_unpick", a: a }); await wait(120);
      const k = W.picks.filter((x) => x.id === a.p_pick)[0];
      if (!k) return err("22023", "That pick is no longer on the desk.");
      if (k.published_at) return err("22023", "That award has been published; it is on the record now.");
      W.picks = W.picks.filter((x) => x !== k);
      return mock.ok({ id: k.id, award: k.award, period: k.period, slot: k.slot || null, profile_id: k.profile_id });
    },
    award_publish: async (a) => {
      W.took.push({ d: "award_publish", a: a }); await wait(120);
      if (W.fail.award_publish) return err(W.fail.award_publish[0], W.fail.award_publish[1]);
      const p = W.picks.filter((k) => k.award === a.p_award && k.period === a.p_period), at = new Date().toISOString();
      if (a.p_award.indexOf("finalist_") === 0 && (p.length < 3 || p.length > 5)) return err("22023", "Name three to five finalists first (Rule 9.2); " + p.length + " picked.");
      if (a.p_award === "all_cghl" && p.length !== 12) return err("22023", "Fill all twelve places on the two teams first; " + p.length + " filled.");
      if (a.p_award !== "all_cghl" && a.p_award.indexOf("finalist_") !== 0 && p.length !== 1) return err("22023", "Pick the winner first.");
      p.forEach((k) => { k.published_at = at; });
      if (a.p_award === "potm") W.winners["m" + a.p_period] = Object.assign({}, p[0], { decided_by: "office" });
      else if (W.award[a.p_award].kind === "single") W.winners[a.p_award] = Object.assign({}, p[0], { decided_by: "office" });
      return mock.ok({ published: p.length, stories: [] });
    }
  };
}

(async () => {
  const b = await chromium.launch();
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: true }); };
  /* what the pane shows, read off the page */
  const paneOf = (L) => L.p.evaluate(() => {
    const T = (s) => String(s || "").replace(/\s+/g, " ").trim(), q = (s, r) => (r || document).querySelector(s), qa = (s, r) => [...(r || document).querySelectorAll(s)];
    const rowOf = (r) => ({ place: T((q(".dk-aw-place", r) || {}).textContent), title: T((q(".title", r) || {}).textContent), sub: T((q(".sub", r) || {}).textContent),
      on: r.getAttribute("aria-pressed") === "true" || r.classList.contains("on"), tick: !!q(".tick svg", r), btn: r.tagName === "BUTTON", busy: r.getAttribute("aria-busy") === "true",
      btns: qa("button", r).map((x) => T(x.textContent)), html: (q(".title", r) || {}).innerHTML || "" });
    return {
      rail: qa(".dk-side a[data-pane]:not(.dk-side-you)").map((a) => a.dataset.pane), cur: (q('.dk-side a[aria-current="page"]') || {}).dataset ? q('.dk-side a[aria-current="page"]').dataset.pane : null,
      lede: T((q("#dkSub") || {}).textContent), seg: qa("#dkAwSeg button").map((x) => ({ v: x.dataset.v, on: x.getAttribute("aria-pressed") === "true" })),
      say: qa(".dk-aw-say").map((x) => T(x.textContent)),
      secs: qa("#dkAwBody .dk-aw-sec").map((s) => ({ id: s.id, k: T((q(".kicker", s) || {}).textContent), h: T((q("h3", s) || {}).textContent), p: T((q(".dk-sh p", s) || {}).textContent),
        rows: qa(".dk-aw-row", s).map(rowOf), none: T((q(".dk-aw-none", s) || {}).textContent),
        pub: (() => { const x = q('[data-act="aw-publish"], .dk-aw-foot .btn', s); return x ? { t: T(x.textContent), off: x.disabled } : null; })(), foot: T((q(".dk-aw-foot .t-foot", s) || {}).textContent) })),
      teamFoot: (() => { const x = q("#dkAwBody > .dk-aw-foot .btn"); return x ? { t: T(x.textContent), off: x.disabled, why: T((q("#dkAwBody > .dk-aw-foot .t-foot") || {}).textContent) } : null; })(),
      week: q("#dkAwWeek") ? q("#dkAwWeek").value : null, weeks: qa("#dkAwWeek option").map((o) => T(o.textContent)),
      month: q("#dkAwMonth") ? q("#dkAwMonth").value : null,
      state: T((q("#dkAw .empty-state") || q("#dk .empty-state") || {}).textContent), retry: !!q('#dkAw [data-act="aw-retry"]'),
      hash: location.hash, focus: (() => { const a = document.activeElement; return a ? (a.getAttribute("data-row") || a.id || a.tagName) : null; })(),
      toast: qa(".toast").map((x) => T(x.textContent)).join(" | "), page: document.documentElement.scrollWidth, vw: window.innerWidth
    };
  });
  const open = async (persona, W, hash, o) => {
    const L = await live.open(b, S2_BASE, Object.assign({ persona: persona, hash: hash || "#/desk?tab=awards",
      rpcs: { awards_desk: () => { W.took.push({ d: "awards_desk" }); return W.readFail ? mock.fail("57014", "canceling statement due to statement timeout") : mock.ok(JSON.parse(JSON.stringify(desk(W)))); } },
      writes: doors(W) }, o || {}));
    await L.p.waitForFunction(() => !document.getElementById("dkAw") || !/Reading the awards/.test(document.getElementById("dkAw").textContent), null, { timeout: 10000 }).catch(() => {});
    return L;
  };
  const settle = async (L, W, n) => { await L.p.waitForFunction(() => !document.querySelector('#dkAw [aria-busy="true"]'), null, { timeout: 5000 }).catch(() => {}); await wait(n || 350); };
  const press = async (L, sel) => { await L.p.focus(sel); await L.p.keyboard.press("Enter"); };
  const reads = (W) => W.took.filter((x) => x.d === "awards_desk").length;

  console.log("## who sees it: a staffer without the Statistics seat does not");
  let W = world(false), L = await open("staff", W);
  let v = await paneOf(L);
  A("the rail leaves Awards out for a staffer", v.rail.indexOf("awards") < 0 && v.rail.join() === "today,cases,games,availability,applications,people,transactions,newsroom,committees", v.rail);
  A("...and the address lands on Today, with nothing read", v.cur === "today" && !(await L.p.$("#dkAw")) && reads(W) === 0, [v.cur, reads(W)]);
  const menu = await L.p.evaluate(() => (S2.pages.desk.views || []).filter((x) => !x[2] || S2.has(x[2])).map((x) => x[0]));
  const found = await L.p.evaluate(() => S2.searchIndex().filter((x) => x.href === "#/desk?tab=awards").length);
  A("the Workspaces menu and search leave it out too", menu.indexOf("awards") < 0 && found === 0, [menu, found]);
  A("no page error", L.errors.length === 0, L.errors);
  await L.close();

  console.log("## the Statistics and imports manager: the rail, the lede, the Week section");
  W = world(false); L = await open("statsmgr", W);
  v = await paneOf(L);
  A("the rail lists Awards after Newsroom, as the section on screen", v.rail.join() === "today,cases,games,availability,applications,people,transactions,newsroom,awards,committees" && v.cur === "awards", v.rail);
  A("the lede counts what waits (Week 1's three positions) and says the rule", v.lede.indexOf("3 awards wait on a pick. Players of the Week are named every Monday at 10 AM ET, the first place when nobody picks (Rule 9.1)") === 0, v.lede);
  A("each position's kicker is its state: To pick", v.secs.map((x) => x.k).join() === "To pick,To pick,To pick", v.secs.map((x) => x.k));
  A("the sections: Week first (a finished week waits), then Month, Season and All-CGHL", v.seg.map((x) => x.v).join() === "week,month,season,teams" && v.seg[0].on, v.seg);
  A("Week 1 is on screen, its picker says what each week waits on", v.week === "1" && v.weeks.join("|") === "Week 1, to pick|Week 2, in play", v.weeks);
  A("...and the sentence names Monday's time and the rule", /^Monday names Week 1 on Mon, Dec 21, 10:00 AM ET\. Pick one player at each position before then, or Monday names the first place \(Rule 9\.1\)\./.test(v.say[0]), v.say);
  const s0 = v.secs;
  A("three positions, the forwards' five, the defensemen's five, the goaltenders' three, in place order",
    s0.map((s) => s.h).join("|") === "Forward of the Week|Defenseman of the Week|Goaltender of the Week" && s0.map((s) => s.rows.length).join() === "5,5,3" && s0[0].rows.map((r) => r.place).join() === "1,2,3,4,5", s0.map((s) => [s.h, s.rows.length]));
  A("a row is a button with the player, the club's code and the line, and no check yet", s0[0].rows[0].btn && s0[0].rows[0].title === "Player A " + W.P[0].team && /^\d GP, \d G, \d+ A, \d+ PTS, \+\d$/.test(s0[0].rows[0].sub) && !s0[0].rows.some((r) => r.on || r.tick), s0[0].rows[0]);
  A("a gamertag is text, never markup", s0[1].rows[2].html.indexOf("&lt;b&gt;bold&lt;/b&gt; &amp; co") >= 0 && !(await L.p.$("#dkAwBody .title b")), s0[1].rows[2].html);
  await shot(L.p, "1-week");

  console.log("## a pick, its Undo, a replacement, taking it back");
  const fwd = (i) => '#dkAw-potw_forward [data-row="potw_forward|1|' + W.P[i].profile_id + '"]';
  await press(L, fwd(1));
  A("the row is busy while the pick is on its way", (await L.p.$eval(fwd(1), (x) => x.getAttribute("aria-busy"))) === "true");
  await settle(L, W);
  v = await paneOf(L);
  let pk = W.took.filter((x) => x.d === "award_pick").pop();
  A("the pick went through award_pick with the season, the award, the week and the player", !!pk && pk.a.p_season === W.sid && pk.a.p_award === "potw_forward" && pk.a.p_period === 1 && pk.a.p_slot === "" && pk.a.p_profile === W.P[1].profile_id, pk);
  A("the desk read again, and the picked row carries the check, the rest none", v.secs[0].rows[1].on && v.secs[0].rows[1].tick && v.secs[0].rows.filter((r) => r.on).length === 1 && reads(W) >= 2, v.secs[0].rows.map((r) => r.on));
  A("the toast says what was picked, with Undo", v.toast.indexOf("Picked Player B for Forward of the Week for Week 1.") >= 0 && /Undo/.test(v.toast), v.toast);
  A("the keyboard stays on the row", v.focus === "potw_forward|1|" + W.P[1].profile_id, v.focus);
  A("the lede counts one less, and the forwards' kicker says Picked", v.lede.indexOf("2 awards wait on a pick.") === 0 && v.secs[0].k === "Picked" && v.secs[1].k === "To pick", [v.lede, v.secs.map((x) => x.k)]);
  await press(L, fwd(3)); await settle(L, W);
  v = await paneOf(L);
  A("picking another forward replaces the first: one check, on the new pick", v.secs[0].rows[3].on && !v.secs[0].rows[1].on && W.picks.filter((k) => k.award === "potw_forward").length === 1, v.secs[0].rows.map((r) => r.on));
  await L.p.click(".toast button");
  await settle(L, W, 500);
  v = await paneOf(L);
  A("Undo puts back the pick it replaced", v.secs[0].rows[1].on && !v.secs[0].rows[3].on && W.picks.filter((k) => k.award === "potw_forward").map((k) => k.profile_id).join() === W.P[1].profile_id, v.secs[0].rows.map((r) => r.on));
  await press(L, fwd(1)); await settle(L, W);
  v = await paneOf(L);
  A("pressing the picked row takes the pick back", !v.secs[0].rows.some((r) => r.on) && W.picks.length === 0 && v.toast.indexOf("Took Player B back as the pick for Forward of the Week for Week 1.") >= 0, [v.toast, W.picks.length]);
  W.fail.award_pick = ["22023", "Week 1's Players of the Week have been named; they are on the record now."];
  await press(L, fwd(0)); await settle(L, W, 500);
  v = await paneOf(L);
  A("a refusal is said in the database's words, and nothing shows as picked", v.toast.indexOf("Week 1's Players of the Week have been named") >= 0 && !v.secs[0].rows.some((r) => r.on), v.toast);
  delete W.fail.award_pick;

  console.log("## the week and month pickers, the section control and the address");
  await L.p.selectOption("#dkAwWeek", "2"); await wait(200);
  v = await paneOf(L);
  A("Week 2 is still being played: its sentence and no lists", v.week === "2" && /^Week 2 is still being played\. Its candidates appear once its last game ends, and Monday names it on Mon, Dec 28, 10:00 AM ET\.$/.test(v.say[0]) && v.secs.length === 0 && /wk=2/.test(v.hash), [v.say, v.hash]);
  await L.p.click('#dkAwSeg button[data-v="month"]'); await wait(200);
  v = await paneOf(L);
  A("Month: December in play, the address follows", v.month === "12" && /^December is still being played/.test(v.say[0]) && /aw=month/.test(v.hash), [v.say, v.hash]);
  await L.p.click('#dkAwSeg button[data-v="season"]'); await wait(200);
  v = await paneOf(L);
  A("Season: the finalists wait for the regular season, Publish says why", v.secs.length === 8 && v.secs[0].pub && v.secs[0].pub.off && v.secs[0].foot === "Finalists can be named once the regular season's last game is final.", v.secs.map((s) => [s.h, s.pub, s.foot]));
  A("no page error", L.errors.length === 0, L.errors);
  await L.close();

  console.log("## the season's end, as the commissioner: finalists, the teams, a single award, the month");
  W = world(true); L = await open("commissioner", W, "#/desk?tab=awards&aw=season");
  v = await paneOf(L);
  A("the commissioner sees the pane on the Season section", v.cur === "awards" && v.seg.filter((x) => x.on).map((x) => x.v).join() === "season", v.seg);
  const fin = (i) => '#dkAw-finalist_mvp [data-row="finalist_mvp||' + W.P[i].profile_id + '"]';
  for (const i of [4, 0, 2]) { await press(L, fin(i)); await settle(L, W); }
  v = await paneOf(L);
  const mvp = v.secs.find((s) => s.id === "dkAw-finalist_mvp");
  A("three finalists named, each checked; the count and Name the finalists open", mvp.rows.filter((r) => r.on).length === 3 && /Three finalists of three to five\.$/.test(mvp.p) && mvp.pub && mvp.pub.t === "Name the finalists" && !mvp.pub.off && mvp.k === "Picked", mvp);
  A("...and the lede counts it ready to publish", /^\d+ awards wait on a pick, and one is ready to publish\./.test(v.lede), v.lede);
  await L.p.click('#dkAw-finalist_mvp [data-act="aw-publish"]'); await wait(300);
  const sheet = await L.p.evaluate(() => { const T = (s) => String(s || "").replace(/\s+/g, " ").trim(); const s = document.querySelector(".sheet"); return s ? { t: T((s.querySelector("h2, .sheet-title, [id$=Title]") || {}).textContent), story: [...s.querySelectorAll(".dk-aw-story p")].map((p) => T(p.textContent)) } : null; });
  const line = (i) => W.P[i].tag + " (" + W.P[i].club + "), " + W.award.finalist_mvp.c.find((c) => c.profile_id === W.P[i].profile_id).stat_line + ".";
  A("the Publish sheet shows the story word for word: the title, then the finalists by name",
    !!sheet && JSON.stringify(sheet.story) === JSON.stringify(["Season " + W.base.season + " Most Valuable Player finalists", line(0), line(2), line(4)]), sheet);
  await shot(L.p, "2-publish-sheet");
  await L.p.click(".sheet .btn:not(.secondary)"); await settle(L, W, 600);
  v = await paneOf(L);
  pk = W.took.filter((x) => x.d === "award_publish").pop();
  const mvp2 = v.secs.find((s) => s.id === "dkAw-finalist_mvp");
  A("Publish went through award_publish, and the finalists are named and read-only", !!pk && pk.a.p_award === "finalist_mvp" && pk.a.p_period === null && pk.a.p_season === W.sid &&
    /^Named .+ ET\. Members are voting\.$/.test(mvp2.p) && mvp2.rows.length === 3 && !mvp2.rows.some((r) => r.btn) && !mvp2.pub, [pk, mvp2]);
  A("...the toast says where it went, and focus is on the award's name", v.toast.indexOf("Published on the site and in #news.") >= 0 && v.focus === "dkAw-finalist_mvpH", [v.toast, v.focus]);
  const gm = (i) => '#dkAw-gm_of_year [data-row="gm_of_year||' + W.P[i].profile_id + '"]';
  await press(L, gm(19)); await settle(L, W);
  await L.p.click('#dkAw-gm_of_year [data-act="aw-publish"]'); await wait(300);
  const sheet2 = await L.p.evaluate(() => [...document.querySelectorAll(".sheet .dk-aw-story p")].map((p) => p.textContent.replace(/\s+/g, " ").trim()));
  A("a single award's story: '<player> named GM of the Year', then their line", JSON.stringify(sheet2) === JSON.stringify([W.P[19].tag + " named GM of the Year", W.P[19].tag + " (" + W.P[19].club + "), " + W.award.gm_of_year.c[1].stat_line + "."]), sheet2);
  await L.p.keyboard.press("Escape"); await wait(250);
  A("Cancel publishes nothing", W.took.filter((x) => x.d === "award_publish").length === 1);
  await shot(L.p, "3-season");

  await L.p.click('#dkAwSeg button[data-v="teams"]'); await wait(250);
  v = await paneOf(L);
  A("All-CGHL: two teams of six open places in rink order, candidates by position", v.secs.length === 7 && v.secs[0].rows.map((r) => r.title || r.sub).join() === "Open,Open,Open,Open,Open,Open" &&
    v.secs.slice(2).map((s) => s.h).join("|") === "Left Wing|Center|Right Wing|Defense|Goaltender" && v.teamFoot && v.teamFoot.off, v.secs.map((s) => s.h));
  /* each candidate row draws a First and a Second button; a defenseman fills the team's first open defense place */
  const put = async (i, pos, t) => { await L.p.click('[data-row="all_cghl|' + pos + "|" + W.P[i].profile_id + '"] [data-act="aw-pick"][data-slot^="' + t + '"]'); await settle(L, W); };
  const team1 = [[0, "LW"], [2, "C"], [3, "RW"], [5, "D"], [6, "D"], [10, "G"]], team2 = [[1, "LW"], [14, "C"], [4, "RW"], [7, "D"], [8, "D"], [11, "G"]];
  for (const [i, pos] of team1) await put(i, pos, 1);
  for (const [i, pos] of team2) await put(i, pos, 2);
  v = await paneOf(L);
  const slotOf = (i) => (W.picks.find((k) => k.award === "all_cghl" && k.profile_id === W.P[i].profile_id) || {}).slot;
  A("twelve places filled, each where it was put, the two defensemen of each team in order",
    W.picks.filter((k) => k.award === "all_cghl").length === 12 && [slotOf(0), slotOf(5), slotOf(6), slotOf(1), slotOf(7), slotOf(8)].join() === "1LW,1D1,1D2,2LW,2D1,2D2", W.picks.map((k) => k.slot));
  A("...the teams read in rink order, each place with its player", v.secs[0].rows.map((r) => r.title.split(" ").slice(0, 2).join(" ")).join() === ["Player A", "Player C", "Player D", "Player F", "Player G", "Player K"].join(), v.secs[0].rows.map((r) => r.title));
  const lw = await L.p.$eval('[data-row="all_cghl|LW|' + W.P[0].profile_id + '"] .dk-aw-two', (x) => x.textContent.replace(/\s+/g, " ").trim());
  A("...a placed candidate says which team, with Take off", lw === "First TeamTake off" || lw === "First Team Take off", lw);
  A("...and Publish both teams opens", v.teamFoot && !v.teamFoot.off && v.teamFoot.t === "Publish both teams", v.teamFoot);
  await L.p.click('#dkAwBody > .dk-aw-foot [data-act="aw-publish"]'); await wait(300);
  const sheet3 = await L.p.evaluate(() => [...document.querySelectorAll(".sheet .dk-aw-story p")].map((p) => p.textContent.replace(/\s+/g, " ").trim()));
  const tl = (i, pos) => pos + " " + W.P[i].tag + " (" + W.P[i].club + "), " + W.award.all_cghl.c.find((c) => c.profile_id === W.P[i].profile_id).stat_line + ".";
  A("the teams' sheet: two stories, each title then its six lines led by the position, in rink order",
    JSON.stringify(sheet3) === JSON.stringify(["All-CGHL First Team: Season " + W.base.season].concat(team1.map(([i, p]) => tl(i, p)), ["All-CGHL Second Team: Season " + W.base.season], team2.map(([i, p]) => tl(i, p)))), sheet3);
  await L.p.keyboard.press("Escape"); await wait(250);
  await L.p.click('[data-row="all_cghl|1LW"] [data-act="aw-unpick"]'); await settle(L, W);
  v = await paneOf(L);
  A("Take off opens the place again, and the keyboard stays on it", v.secs[0].rows[0].sub === "Open" && W.picks.filter((k) => k.award === "all_cghl").length === 11 && v.focus === "all_cghl|1LW", [v.secs[0].rows[0], v.focus]);
  await shot(L.p, "4-teams");
  A("no page error", L.errors.length === 0, L.errors);
  await L.close();

  console.log("## a phone: nothing runs off the side");
  W = world(true); L = await open("commissioner", W, "#/desk?tab=awards&aw=teams", { w: 375 });
  v = await paneOf(L);
  A("the All-CGHL section fits a 375 point screen", v.page <= v.vw + 1, [v.page, v.vw]);
  await shot(L.p, "5-phone");
  await L.close();

  console.log("## a read that fails says so, and Try again reads again");
  W = world(false); W.readFail = true; L = await open("statsmgr", W);
  v = await paneOf(L);
  A("the pane says it could not read the awards, with Try again, never an empty list", /Couldn't read the awards/.test(v.state) && v.retry && !v.secs.length, v.state);
  W.readFail = false; await L.p.click('#dkAw [data-act="aw-retry"]'); await settle(L, W, 500);
  v = await paneOf(L);
  A("...Try again reads it", v.secs.length === 3 && !v.retry, v.secs.length);
  A("console errors are only the failed read's own", L.errors.every((e) => /Staff Desk awards: the desk could not be read/.test(e)), L.errors);
  await L.close();

  await b.close();
  console.log(fails ? "FAILED " + fails : "ALL CHECKS PASSED");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
