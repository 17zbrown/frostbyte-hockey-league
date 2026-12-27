/* v4.94: the captures for the "Game night: lineups and servers" guide (#front-office-faq since v5.04). Run:
     GUIDE_TOPIC=gamenight node tools/ui/run.cjs --suite guides/shots
   Pittsburgh's front office on Week 2's second night (Thu, Jan 7, 2027, 5:00 PM ET): the night's plan, one game's sheet,
   a pool player dressed for one game, the server picks and the Action Center. Every club carries twelve (Rule S2.4: two
   goaltenders, four defense, six forwards, from the Season 1 rosters, names made fictional by the kit) and everyone has
   said Available, so Fill from ratings has players to use (lineups.js fill reads only "yes" answers).
   2026-12-27 (commissioner: "Replace all three"): it was Week 1's first night. Thursday is the day the pool and bidding
   guides show, a normal 9:00 PM start with the 8:30 PM ET lock (Wed, Jan 6 locks at 8:05). The pool player's picture has
   five of Pittsburgh's own Available for that game and all five dressed, because a club may ask only while fewer than six
   said Available, on the day of the game, and each of them dresses first (Rule S2.5).
   DECISIONS 13 (2026-12-01): every front-office deck shows the same club, Pittsburgh, with the same seats: Owner
   NorthDeke85 (the signed-in persona), GM SteelPost88, AGM HighDeke69 (named after the draft). None of the three may show
   in another role, so they are kept out of the sample six and out of the pool. The world puts Pittsburgh away in all three
   games tonight; its 9:00 PM game with Boston is made a home game so the server picks show both sides (Rule 4.2). */
const CLUB = "PIT";
const SEATS = { owner: "NorthDeke85", gm: "SteelPost88", agm: "HighDeke69" };
module.exports = {
  clock: "2027-01-07T22:00:00Z",
  async shots(kit) {
    const T = kit.CUR.teams.find((t) => t.code === CLUB);
    const SESS = { teamId: T.id, seat: "owner" };
    const me = kit.mock.liveSessionOf("gm", SESS).profileId;
    const cur = kit.CUR.seasons.find((x) => x.number === kit.CUR.season);
    const grp = (pos) => pos === "G" ? "G" : /D$/.test(pos) ? "D" : "F";
    const idOf = (name) => [...new Set(kit.CUR.people.concat(kit.S1.people || []).map((x) => x.id).concat(kit.S1.rosters.spots.map((x) => x.profile_id)))].find((id) => kit.fakeName(id) === name);
    const seatId = { gm: idOf(SEATS.gm), agm: idOf(SEATS.agm) };
    kit.check("seats: the persona is " + SEATS.owner + ", the GM and AGM are in the world", kit.fakeName(me) === SEATS.owner && !!seatId.gm && !!seatId.agm, kit.fakeName(me));
    const seatIds = new Set([me, seatId.gm, seatId.agm]);
    /* twelve a club (the persona is Pittsburgh's twelfth, a Center), Pittsburgh's three seats on the body's team row, and
       the 9:00 PM game Boston v Pittsburgh turned into Pittsburgh v Boston */
    const edit = (b) => {
      const mine = b.rosters.spots.find((x) => x.id === "mock-me");
      const want = { G: 2, D: 4, F: 6 }, spots = [];
      b.teams.forEach((t) => {
        const n = { G: 0, D: 0, F: t.code === CLUB ? 1 : 0 };
        kit.S1.rosters.spots.filter((x) => x.team === t.code && x.profile_id !== me).forEach((x) => {
          const g = grp(x.position);
          if (n[g] < want[g]) { n[g]++; spots.push(Object.assign({}, x, { team_id: t.id, team: t.code, squad: "pro", status: "active", salary: Math.max(750000, x.salary || 0) })); }
        });
        if (t.code === CLUB) Object.assign(t, { owner_profile_id: me, gm_profile_id: seatId.gm, agm_profile_id: seatId.agm });
        else Object.assign(t, { owner_profile_id: null, gm_profile_id: null, agm_profile_id: null });
      });
      b.rosters.spots = spots.concat([mine]);
      b.games.forEach((g) => { if (g.scheduled_at === kit.NIGHT[0] && g.away === CLUB) {
        Object.assign(g, { home: g.away, away: g.home, home_team_id: g.away_team_id, away_team_id: g.home_team_id }); } });
      /* the kit's night (Wed, Dec 16) moved 22 days on, to Thu, Jan 7 in Week 2: the same three starts in Eastern time */
      b.games.forEach((g) => { g.scheduled_at = kit.iso(Date.parse(g.scheduled_at) + 22 * 864e5); g.week = 2; });
      b.generated = kit.iso(Date.now());
      return b;
    };
    const b0 = edit(kit.body("tonight", "gm", SESS));
    const games = b0.games.filter((g) => g.home === CLUB || g.away === CLUB);   /* 9:00 vs BOS, 9:35 at VAN, 10:10 at DET */
    if (games.length !== 3 || games[0].home !== CLUB || games[1].home === CLUB) throw new Error("Pittsburgh should play at home at 9:00 and away at 9:35 tonight: " + games.map((g) => g.home + "-" + g.away).join(", "));
    const rost = b0.rosters.spots.filter((x) => x.team === CLUB);
    kit.check("seats: the GM and AGM are Pittsburgh players", rost.some((x) => x.profile_id === seatId.gm) && rost.some((x) => x.profile_id === seatId.agm));
    /* the sample six: no seat holder; a wing may stand in for a wing, a defenseman for either side (anyone may play any
       position, Rule S2.7) */
    const free = rost.filter((x) => !seatIds.has(x.profile_id)), used = new Set();
    const pick = (pos) => { const x = free.find((y) => !used.has(y) && y.position === pos) || free.find((y) => !used.has(y) && grp(y.position) === grp(pos) && pos !== "C" && y.position !== "C");
      if (x) used.add(x); return x; };
    const six = { G: pick("G"), C: pick("C"), LW: pick("LW"), RW: pick("RW"), LD: pick("LD"), RD: pick("RD") };
    for (const k of Object.keys(six)) if (!six[k]) throw new Error("Pittsburgh has no " + k + " for the sample six");
    const on = new Set(b0.rosters.spots.map((x) => x.profile_id));
    /* a training camp pool player: a Season 2 sign-up on no roster, a Center, none of Pittsburgh's seats */
    const guest = b0.signups.find((s) => !on.has(s.profile_id) && !seatIds.has(s.profile_id) && s.position === "C" && b0.people.some((x) => x.id === s.profile_id));
    if (!guest) throw new Error("no pool Center in the recording");
    const avail = b0.rosters.spots.map((x) => ({ profile_id: x.profile_id, season_id: cur.id, week_key: "w2", nights: { n1: { games: {}, st: "yes" } }, submitted_at: null, late: false }));
    /* the 9:00 game with five of Pittsburgh's own Available, the five dressed beside the pool player below */
    const five = new Set(["G", "LW", "RW", "LD", "RD"].map((k) => six[k].profile_id));
    const short = avail.map((x) => Object.assign({}, x, { nights: { n1: { st: "part", games: Object.fromEntries(games.map((g, i) => [g.id, i > 0 || five.has(x.profile_id) ? "yes" : "no"])) } } }));
    const vetoes = [{ game_id: games[0].id, team_id: T.id, pref1: "NA Central", pref2: "NA Northeast", veto: null, preferred: null },
      { game_id: games[1].id, team_id: T.id, veto: "NA West", preferred: "NA Central", pref1: null, pref2: null }];
    const base = (hash, o) => Object.assign({ persona: "gm", session: SESS, world: "tonight", edit, hash }, o, { tables: Object.assign({ availability: avail }, (o || {}).tables) });
    const place = async (p, list) => { for (const [slot, x] of list) {
      await p.click('.sheet .hqx-chip[data-pid="' + x.profile_id + '"]'); await kit.wait(150);
      await p.click('.sheet .hqx-slot[data-slot="' + slot + '"]'); await kit.wait(250); } };
    /* the sheet's body scrolled so the rink sits at its top (the sheet keeps its own scroll; the footer stays pinned) */
    const rinkTop = (p) => p.evaluate(() => { const b = document.querySelector(".sheet.hqx-lineup .sheet-b"), k = document.querySelector(".sheet .hqx-rink"); b.scrollTop += k.getBoundingClientRect().top - b.getBoundingClientRect().top - 12; });
    const rect = (p, q) => p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; }, q);
    /* no capture may name a Pittsburgh seat holder (they are kept off every sheet and out of the pool above) */
    const noSeats = async (p, sel, key) => { const t = await kit.text(p, sel) || ""; kit.check(key + ": no seat holder shown", !Object.values(SEATS).some((n) => t.includes(n)), t.slice(0, 200)); };
    let p;

    /* 1. the night's plan at 5:00 PM ET, 940 px wide so the pane crops to a step slide's column. The 9:00 row runs to the
       capture's edge, so it is ringed alone ("row") and puck 1 sits inside it, in the empty space left of its status */
    ({ p } = await kit.open(base("#/hq?tab=lineups", { width: 940, height: 900 })));
    kit.check("plan: three rows, none filed", /0 of 3 set/.test(await kit.text(p, '[data-w="plan"]')) && (await p.$$('[data-act="sheet"]')).length === 3);
    await kit.snap(p, "plan", { scroll: '[data-w="plan"]', clip: '[data-w="plan"]', pad: 16, marks: { row: '[data-act="sheet"]', "1": '[data-act="sheet"] .hqx-plan-s', "2": ".hqx-plan-acts" } });

    /* 2. one game's sheet, four placed by hand: two empty spots, Fill from ratings and File lineup in one frame */
    ({ p } = await kit.open(base("#/hq?tab=lineups", { width: 1180, height: 680 })));
    await p.click('[data-act="sheet"][data-g="' + games[0].id + '"]'); await kit.wait(600);
    await place(p, [["G", six.G], ["C", six.C], ["LD", six.LD], ["RD", six.RD]]);
    await rinkTop(p); await kit.wait(200);
    kit.check("sheet: four of six, Fill from ratings offered", /4 of 6 from your club/.test(await kit.text(p, ".sheet.hqx-lineup")) && !!(await p.$('.sheet [data-x="fill"]')));
    await noSeats(p, ".sheet .hqx-rink", "sheet");
    /* the page (#app), the scrim and the sheet's shadow hidden and the background painted the sheet's own surface color, so
       its rounded corners blend in (review: the pad 0 clip caught dark crescents of the dimmed page; with those gone, the
       sheet's shadow still left faint gray ones); the sheet sits on body, not #app */
    await p.evaluate(() => { document.querySelector("#app").style.visibility = "hidden"; const s = document.querySelector(".scrim"); if (s) s.style.visibility = "hidden";
      const sh = document.querySelector(".sheet.hqx-lineup"); sh.style.boxShadow = "none";
      document.documentElement.style.background = document.body.style.background = getComputedStyle(sh).backgroundColor; });
    await kit.wait(150);
    await kit.snap(p, "sheet", { clip: ".sheet.hqx-lineup", pad: 0, marks: { "3": '.sheet [data-x="fill"]', "4": '.sheet [data-x="file"]' } });

    /* 3. a pool player who accepted the 9:00 game, dressed at Center */
    ({ p } = await kit.open(base("#/hq?tab=lineups", { width: 1180, height: 1000,
      tables: { availability: short, market_pool_requests: [{ id: "q1", game_id: games[0].id, team_id: T.id, profile_id: guest.profile_id, status: "accepted" }] } })));
    await p.click('[data-act="sheet"][data-g="' + games[0].id + '"]'); await kit.wait(600);
    await place(p, [["G", six.G], ["LW", six.LW], ["RW", six.RW], ["LD", six.LD], ["RD", six.RD], ["C", { profile_id: guest.profile_id }]]);
    await rinkTop(p); await kit.wait(200);
    const st = await kit.text(p, ".sheet.hqx-lineup");
    kit.check("camp: five of six own, the guest marked for this game", /5 of 6 from your club/.test(st) && /Camp, this game/.test(st) && /1 of 3 tonight/.test(st), st);
    kit.check("camp: with five Available the club may still ask (Rule S2.5)", /Request a camp player/.test(st) && !/may not request a camp player/.test(st), st);
    await noSeats(p, ".sheet .hqx-rink", "camp");
    await noSeats(p, ".sheet .hqx-pooled", "camp pool line");
    const sh = await rect(p, ".sheet.hqx-lineup"), rk = await rect(p, ".sheet .hqx-rink"), pl = await rect(p, ".sheet .hqx-pooled");
    await kit.snap(p, "camp", { box: { x: sh.x, y: rk.y - 16, width: sh.width, height: pl.y + pl.height + 16 - (rk.y - 16) } });

    /* 4. the server picks on Game nights at 5:00 PM ET: home first and second choice, away veto and preferred. No puck: the
       rows leave no clear spot beside the 9:00 home picks, so they are ringed alone ("home").
       v4.96: Game nights also lists "What your roster suggests" under the picks until the freeze (Rule 4.2 p9; hq.js
       sugHtml, from each fictional member's suggested server). The whole block shrank the capture to 1.13x, so the box
       starts at the picks list (the block's heading and intro are cut; the slide's words give the 8:30 PM ET freeze) and
       ends under the suggestions' fine print */
    ({ p } = await kit.open(base("#/hq?tab=nights", { width: 940, height: 900, tables: { game_vetoes: vetoes } })));
    const srvText = await kit.text(p, '[data-w="servers"]');
    kit.check("servers: picks shown, freeze at 8:30 PM ET", /Picks freeze at 8:30 PM ET/i.test(srvText));
    kit.check("servers: the roster's suggestions shown", /What your roster suggests/.test(srvText) && /A suggestion, not a vote/.test(srvText), srvText.slice(-300));
    await p.evaluate(() => { document.querySelector(".hqx-srv").scrollIntoView({ block: "start" }); window.scrollBy(0, -110); });
    const sw = await rect(p, '[data-w="servers"]'), sl = await rect(p, ".hqx-srv");
    await kit.snap(p, "servers", { box: { x: sw.x - 16, y: sl.y - 16, width: sw.width + 32, height: sw.y + sw.height + 16 - (sl.y - 16) }, marks: { home: '.hqx-srv-r .hqx-srv-c' } });

    /* 5. where to get help: the Action Center's File a case list (Statistics correction shows to a front office only) */
    ({ p } = await kit.open(base("#/hq?tab=lineups", { width: 1440, height: 810 })));
    await p.click("#navT-action"); await kit.wait(500);
    kit.check("help: Statistics correction offered", /Statistics correction/.test(await kit.text(p, "#navP-action")));
    /* 2026-12-27: the box ends inside the menu; at 300 px it caught a strip of the club's gold band under the menu */
    const c0 = await rect(p, "#navP-action .nav-col"), menu = await rect(p, "#navP-action");
    await kit.snap(p, "help", { box: { x: c0.x - 24, y: c0.y - 24, width: 640, height: Math.min(300, Math.floor(menu.y + menu.height - 6 - (c0.y - 24))) } });
  }
};
