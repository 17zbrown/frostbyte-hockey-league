/* v4.94: the captures for the "Draft night" guide (#front-office-faq since v5.04). Run:
     GUIDE_TOPIC=draft node tools/ui/run.cjs --suite guides/shots
   Draft night, Sat, Dec 12, 2026, seen by the Pittsburgh Owner: the order drawn and the board built before
   the draft, then the room live with Pittsburgh on the clock in round 2. The draft room reads the league body's draft
   section (S2.M.draft: its state and picks, js/pages/draft.js drFromLive) and the club's private board (the draft_boards
   table), so both are built here. Every name is the kit's fictional one.
   v4.94 pass 2 (DECISIONS.md item 13): the front-office decks share one Pittsburgh, Owner NorthDeke85 (the persona),
   GM SteelPost88 and, after the draft, AGM HighDeke69. The first pass seated the persona as GM and SteelPost88 as Owner,
   the reverse of the office deck; and HighDeke69 must never show as anyone else's pick or in the pool, so their
   sign-up is left out of this world.
   v4.94 pass 3 (cross-deck critic 2026-12-01): the room's picks went down the sign-ups in order, so LateEdge34 went first
   overall to Dallas and NorthPost59 to the Islanders, while gamenight and office show both on Pittsburgh's roster
   (Right Defense, Right Wing). LATER is every handle those two decks show (their PNGs in
   ~/Developer/cghl-private/guides/s2/out/, read 2026-12-01): Pittsburgh's roster, plus WristDeke55, gamenight's pool
   player. No other club picks any of them; Pittsburgh's one made pick (2nd overall) is NorthPost59, signed up as a Right
   Wing as both decks show them (LateEdge34 signed up as a Center, though gamenight's lineup shows them at Right Defense,
   so they are left out of this deck).
   shortcut: a list read by eye from the other decks' captures, re-read it whenever gamenight or office is recaptured
   with other players (and then refresh ../bidding/handles.cjs TAKEN from this deck's PNGs). */
const PIT_SEATS = ["NorthDeke85", "SteelPost88", "HighDeke69"];
const LATER = ["LateDeke99", "LowPost95", "LateEdge34", "LateGap36", "SplitShot68", "NorthPost59", "WristDeke55"];
const PIT_PICK = "NorthPost59", PIT_PICK_POS = "RW";
const PIT = "PIT";
const CLOCK = "2026-12-12T23:00:00Z";   /* Sat, Dec 12, 6:00 PM ET */
const ORDER = ["DAL", "PIT", "SEA", "BOS", "VAN", "NYI", "DET", "UTA"];   /* the drawn order (Rule 2.8): Pittsburgh picks 2nd */
/* 2026-12-12: thirteen rounds, Season 2's draft since the ruling of 2026-12-11 (v5.34; the suite's S2_NOW carries the row) */
const ROUNDS = 13, ON_CLOCK = 15, SKIPPED = 11;   /* live: Pittsburgh on the clock at 15th overall (round 2, pick 7); 11th skipped */
module.exports = {
  clock: CLOCK,
  async shots(kit) {
    const T = (code) => kit.CUR.teams.find((t) => t.code === code);
    const S2ROW = kit.CUR.seasons.find((s) => s.number === kit.CUR.season);
    const owner = { teamId: T(PIT).id, seat: "owner" };
    const now = Date.parse(CLOCK);
    let board = [];   /* Pittsburgh's private board (the draft_boards rows below read it at request time) */
    /* every club holds its Owner and GM (Rule S2.3): two players of its own roster, Pittsburgh's Owner the persona and its
       GM the club's other player; the board in the drawn order, snaked, thirteen rounds; o.live puts the room under way */
    const night = (o) => (b) => {
      const me = b.rosters.spots.find((x) => x.id === "mock-me");
      const pitFirst = b.rosters.spots.find((x) => x.team === PIT && x.id !== "mock-me");
      b.rosters.spots = b.rosters.spots.filter((x) => x.team !== PIT || x === me || x === pitFirst);
      b.teams.forEach((t) => {
        const sp = b.rosters.spots.filter((x) => x.team === t.code && x.id !== "mock-me");
        t.owner_profile_id = t.code === PIT ? me.profile_id : sp[0].profile_id; t.gm_profile_id = t.code === PIT ? sp[0].profile_id : sp[1].profile_id; t.agm_profile_id = null;
      });
      const seats = [me, pitFirst].map((x) => kit.fakeName(x.profile_id));
      kit.check("draft: Pittsburgh's Owner and GM are the office deck's", seats.join() === PIT_SEATS.slice(0, 2).join(), seats.join());
      b.signups = b.signups.filter((s) => kit.fakeName(s.profile_id) !== PIT_SEATS[2]);
      b.rosters.spots.forEach((x) => { x.salary = 0; });   /* Owner and GM count $0 (Rule S2.3) */
      const onRoster = new Set(b.rosters.spots.map((x) => x.profile_id));
      const pool = b.signups.filter((s) => s.status !== "withdrawn" && !onRoster.has(s.profile_id) && board.indexOf(s.profile_id) < 0);
      const picks = [];
      for (let r = 1; r <= ROUNDS; r++) for (let s = 1; s <= ORDER.length; s++) {
        const c = r % 2 ? ORDER[s - 1] : ORDER[ORDER.length - s], ov = (r - 1) * ORDER.length + s, id = T(c).id;
        picks.push({ id: "pk-" + ov, season_number: 2, round: r, overall_pick: ov, original_team_id: id, current_team_id: id, player_id: null, used: false, skipped: false, picked_at: null });
      }
      if (o.live) {
        let k = 0;
        const later = (s) => LATER.indexOf(kit.fakeName(s.profile_id)) >= 0, others = pool.filter((s) => !later(s)), mine = pool.find((s) => kit.fakeName(s.profile_id) === PIT_PICK);
        kit.check("draft: Pittsburgh's pick " + PIT_PICK + " is in the pool at the position the other decks show", !!mine && mine.position === PIT_PICK_POS, mine && mine.position);
        picks.filter((x) => x.overall_pick < ON_CLOCK).forEach((x) => {
          if (x.overall_pick === SKIPPED) { x.skipped = true; return; }
          x.used = true; x.player_id = x.current_team_id === T(PIT).id ? mine.profile_id : others[(k++ * 3) % others.length].profile_id; x.picked_at = new Date(now - (ON_CLOCK - x.overall_pick) * 70000).toISOString();
        });
        const wrong = picks.filter((x) => x.used && x.current_team_id !== T(PIT).id && (later({ profile_id: x.player_id }) || PIT_SEATS.indexOf(kit.fakeName(x.player_id)) >= 0));
        kit.check("draft: no other club picks a player gamenight or office shows", !wrong.length, wrong.map((x) => kit.fakeName(x.player_id)).join());
      }
      b.draft = { picks, state: { season_number: 2, status: o.live ? "live" : "setup", pick_seconds: 120, current_overall: o.live ? ON_CLOCK : 1,
        clock_ends_at: o.live ? new Date(now + 84000).toISOString() : null, paused_remaining: null, order_meta: { snake: true }, updated_at: new Date(now).toISOString() } };
      return b;
    };
    const tables = { draft_boards: () => board.map((pid, i) => ({ season_id: S2ROW.id, team_id: T(PIT).id, profile_id: pid, rank: i + 1 })) };
    const open = (o, height) => kit.open({ persona: "gm", session: owner, world: "draft", edit: night(o), tables, hash: "#/draft", height })
      .then(async (r) => { await kit.wait(500); await r.p.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove())); return r; });
    /* a box (the viewport's CSS px) around the union of elements, after putting the first under the header; o.wx widens
       it to the right, so a puck set beside the right-most target (data-pos "right") lands on empty page, not the edge */
    const around = (p, sels, o) => p.evaluate((a) => {
      const els = a.sels.map((q) => { const e = document.querySelector(q); if (!e) throw new Error("no element " + q); return e; });
      els[0].scrollIntoView({ block: "start" }); window.scrollBy(0, -(a.off || 100));
      const rs = els.map((e) => e.getBoundingClientRect());
      const x0 = Math.min(...rs.map((r) => r.left)), x1 = Math.max(...rs.map((r) => r.right)), y0 = Math.min(...rs.map((r) => r.top)), y1 = Math.max(...rs.map((r) => r.bottom));
      const w = a.w || x1 - x0 + 2 * a.pad + (a.wx || 0);
      return { x: x0 - a.pad, y: y0 - a.pad, width: w, height: y1 - y0 + 2 * a.pad };
    }, Object.assign({ sels, pad: 14 }, o || {}));

    /* slide 2: the Season menu, open. Mark 1 rings the tab's label and caret, not the whole 44 px button, whose ring would
       run off the picture's top edge (the black season strip sits just above the box); #guideSeason is an invisible,
       fixed box over the two, there only for that ring, and removed after the shot */
    let r = await open({});
    await r.p.evaluate(() => S2.nav.open("season", "key")); await kit.wait(500);
    await r.p.evaluate(() => {
      const a = document.querySelector("#navT-season .nav-l").getBoundingClientRect(), c = document.querySelector("#navT-season .nav-caret").getBoundingClientRect();
      const top = Math.min(a.top, c.top), d = document.createElement("div"); d.id = "guideSeason";
      Object.assign(d.style, { position: "fixed", pointerEvents: "none", left: a.left + "px", top: top + "px", width: c.right - a.left + "px", height: Math.max(a.bottom, c.bottom) - top + "px" });
      document.body.appendChild(d);
    });
    await kit.snap(r.p, "menu", { box: { x: 140, y: 44, width: 560, height: 330 }, marks: { "1": "#guideSeason", "2": '#navP-season a[href="#/draft"]' } });
    await r.p.evaluate(() => { document.getElementById("guideSeason").remove(); S2.nav.close(true); }); await kit.wait(300);

    /* slide 3: the board. The pool rows beside "Your board" are read first, and three of them (plus two further down the
       list) make the club's board, so the starred rows and the board show in one crop */
    const beside = await r.p.evaluate(() => {
      const top = document.querySelector(".lg-dr-boardw").getBoundingClientRect().top + scrollY;
      const rows = [...document.querySelectorAll("#drPoolList .lg-dr-pr")].map((li) => ({ id: li.querySelector("[data-star]").dataset.star, y: li.getBoundingClientRect().top + scrollY }));
      const i = rows.findIndex((x) => x.y >= top - 10);
      return { near: rows.slice(i, i + 6).map((x) => x.id), later: rows.slice(i + 8, i + 12).map((x) => x.id) };
    });
    kit.check("draft: pool rows beside the board panel", beside.near.length >= 5 && beside.later.length >= 2, JSON.stringify(beside));
    board = [beside.near[1], beside.near[3], beside.near[4], beside.later[0], beside.later[2]];
    /* the side column is sticky (league.css .lg-dr-side), so the board is shot in a tall window where the whole column fits */
    r = await open({}, 1500);
    /* 2026-12-27 (commissioner: "Replace the guides"): since v5.39 the pool scrolls in its own box, 640 px at most, so the
       rows beside the board were cut at the box's edge and the last one faded out. The box is opened to its whole list for
       this one capture (its own --sbox-max), then moved down by part of a row, so a row starts level with the board's top:
       the crop holds whole rows and none of the pick list above the board */
    await r.p.evaluate(() => document.getElementById("drPoolList").style.setProperty("--sbox-max", "none")); await kit.wait(300);
    await around(r.p, [".lg-dr-main"], { off: 80 });
    await r.p.evaluate(() => {
      const list = document.getElementById("drPoolList"), top = document.querySelector(".lg-dr-boardw").getBoundingClientRect().top - 10;
      const row = [...list.querySelectorAll(".lg-dr-pr")].map((li) => li.getBoundingClientRect().top).filter((y) => y <= top).pop();
      if (row == null) throw new Error("no pool row beside the board"); list.style.marginTop = top - row + "px";
    }); await kit.wait(300);
    /* the crop: the pool column and the side column, from the board's top to its last row, on pool-row boundaries */
    const crop = await r.p.evaluate(() => {
      const bw = document.querySelector(".lg-dr-boardw").getBoundingClientRect(), pc = document.querySelector(".lg-dr-pcol").getBoundingClientRect();
      const rows = [...document.querySelectorAll("#drPoolList .lg-dr-pr")].map((li) => li.getBoundingClientRect()).filter((x) => x.top >= bw.top - 30);
      /* ends on the last pool row beside the board, so the next row never peeks in under it */
      const first = rows[0], last = rows.filter((x) => x.bottom <= bw.bottom + 30).pop() || first;
      const y0 = first.top + 1, y1 = last.bottom + 4;
      return { x: pc.left - 16, y: y0, width: bw.right - pc.left + 32, height: y1 - y0 };
    });
    /* mark 2 is the first row's rank digit, not the row: the puck sits 50 px left of its target (data-pos "left"), and from
       the row's edge (or the rank cell, a 1.6em grid column whose digit is right-aligned, league.css .lg-dr-bl li) it
       touched the pool column's Draft buttons. The digit is wrapped in an inline span (no change on screen) so the puck
       lands in the gap between the two columns */
    await r.p.evaluate(() => { const s = document.querySelector("#drBoardHost .lg-dr-bl li:first-child .lg-rk"); s.innerHTML = '<span id="guideRank">' + s.innerHTML + "</span>"; });
    await kit.snap(r.p, "board", { box: crop, marks: { "1": '#drPoolList [data-star][aria-pressed="true"]', "2": "#guideRank" } });

    /* slides 4 to 7: the room live */
    r = await open({ live: true });
    /* slide 4: the snake on the board grid, rounds 1 to 3, with 80 px of empty page to the right of the last column for
       the pucks beside picks 8 and 9 (rings there would overlap, as the two cells are stacked 3 px apart) */
    await kit.snap(r.p, "grid", { box: await around(r.p, ["#drGrid .lg-dr-g0", '[data-cell="24"]'], { pad: 3, wx: 80 }), marks: { "1": '[data-cell="8"]', "2": '[data-cell="9"]' } });
    /* slide 5: on the clock */
    await kit.snap(r.p, "clock", { scroll: "#drNow", offset: 160, clip: "#drNow", pad: 22 });
    /* slide 6: a skipped pick in the round list */
    /* the row's text span is a block that runs the row's full width, so its words are wrapped in an inline span (no change
       on screen) for the puck's ring to fit them; the puck sits beside it (data-pos "right") */
    await r.p.evaluate((n) => { const s = document.querySelector("#drp" + n + " .lg-dr-rw .lg-dr-rs"); s.innerHTML = '<span id="guideSkip">' + s.innerHTML + "</span>"; }, SKIPPED);
    await kit.snap(r.p, "skip", { box: await around(r.p, ["#drRoundHost .lg-dr-rh", "#drp" + (ON_CLOCK + 1)], { w: 680 }), marks: { "1": "#guideSkip" } });
    /* slide 7: the club's minimums, with 70 px of empty page to the right for the puck beside them */
    await kit.snap(r.p, "club", { box: await around(r.p, [".lg-dr-side .lg-dr-sideh", "#drMineHost .lg-dr-roster li:nth-child(5)"], { off: 110, pad: 16, wx: 70 }), marks: { "1": ".lg-dr-need" } });
  }
};
