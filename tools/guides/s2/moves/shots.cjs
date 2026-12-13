/* v4.94: the captures for the "Waivers and trades" guide (#front-office-faq since v5.04). Run:
     GUIDE_TOPIC=moves node tools/ui/run.cjs --suite guides/shots
   The Season 2 market world (tools/ui/market-world.cjs) on Tue, Dec 15, 2026, 6:00 PM ET: the draft is done, puck drop
   is tomorrow, waivers and trades are open. Seen by Pittsburgh's Owner (the gm persona, NorthDeke85, in the Owner's
   seat: DECISIONS 13 makes them the Owner in every front-office deck); Boston is the trade partner. None of
   Pittsburgh's three seat handles (NorthDeke85, SteelPost88, HighDeke69) is on a roster, the wire or the block here.
   Cross-deck critic (2026-12-01): the waived Boston defenseman was BlueLine33, Pittsburgh's first-round pick in draft,
   and Pittsburgh's roster held three of the draft's picks. Every handle gamenight, draft and office show
   (../bidding/handles.cjs TAKEN) now gives way to a stand-in of the same position, in the one league bidding stages
   too, and a capture is taken only when no such handle shows on its page. Draft's pass 3 (same day) dropped BlueLine33
   from its room, so they are the waived Boston defenseman again, now with no other role; Pittsburgh's active count
   (11 of 12) is set in league(), shared with bidding.
   Critic pass 2 (same day): this deck's Pittsburgh was its own (BlueBar87 a Center in #9 at a first-round $3M, WristGap81
   a Center in #12) against gamenight's LateDeke99 in #9 and LateGap36 in #12. league() now seats gamenight's and
   office's Pittsburgh with their jerseys (../bidding/handles.cjs PIT): the waive step shows ColdDeke77, the round-five
   Center whose waiver the claim step lists as Yours; the claim is on Boston's waived WristEdge79, gamenight's twelfth;
   the piece Pittsburgh sends is LateDeke99, the Center the office deck shows asking for a trade.
   2026-12-12 (commissioner: "Rebuild any FAQ files that hold old data or rules"): fifteen-player rosters, the thirteen-round
   scale and the $32M cap (Rules S2.3, S2.4), and waivers offered one club at a time (Rule S2.5, v5.34): Pittsburgh
   carries fourteen of fifteen, Boston fourteen, and the claim step shows Pittsburgh's turn on WristEdge79. */
const { league, clubRpcs, pageClean, WAIVED } = require("../bidding/handles.cjs");
const clean = (kit, p, where) => pageClean(kit, p, "moves: the " + where);
const CLOCK = "2026-12-15T23:00:00Z";
const ago = (min) => new Date(Date.parse(CLOCK) - min * 60000).toISOString();
/* the Season 2 draft scale (Rule S2.3): $3,000,000 in round 1, $250,000 less each round, $750,000 in round 10.
   2026-12-12: thirteen rounds since v5.34, $3,750,000 in round 1 down to $750,000 in round 13 */
const SCALE = [3750000, 3500000, 3250000, 3000000, 2750000, 2500000, 2250000, 2000000, 1750000, 1500000, 1250000, 1000000, 750000];
const JERSEY = [9, 17, 22, 4, 31, 12, 44, 8, 27, 19];
const OWNER = { seat: "owner" };   /* the persona's own club, the Owner's seat (mock withSession merges it) */
module.exports = {
  clock: CLOCK,
  async shots(kit) {
    const W = kit.market();
    /* the world before each page: Pittsburgh and Boston each left the draft full at twelve (Rule S2.3) and have waived
       one player since, so each carries eleven (review 2026-12-01: the ten and six of the first draft showed open spots
       no club has the day before puck drop); every other club six. The recording's sign-ups hold seventeen defensemen,
       so Boston carries two defensemen and two goaltenders (that fill now lives in handles.cjs league, shared with
       bidding). Jerseys and draft-scale salaries replace the world's 99 and $750K on the other clubs; Pittsburgh's come
       from league() (critic pass 2: its $16M payroll is counted from its spots by clubRpcs, no longer forced to the
       world's flat $20M). waive: the waive step's world, where ColdDeke77 is still Pittsburgh's twelfth (Rule S2.5 p2:
       the waiver the claim step lists as Yours is theirs) */
    const world = (waive) => {
      W.reset();
      league(W, kit);
      const by = {};
      /* other clubs' shown players start at round three's pay: the draft deck names every club's first- and second-round
         picks, so a player shown here on $3M or $2.75M would be a second first-round pick (cross-deck critic, 2026-12-02) */
      W.w.spots.forEach((s) => { if (s.team === W.MINE) return; const k = (by[s.team] = (by[s.team] || 0) + 1); s.jersey_number = JERSEY[k - 1] || 50 + k; s.salary = SCALE[k + 1] || 750000; });
      if (waive) {
        const wv = W.w.wire.find((x) => x.from_team_id === W.ID(W.MINE));
        if (!wv || wv.salary !== WAIVED) throw new Error("moves: Pittsburgh's waiver is not the round-five $2.75M Center");
        W.w.wire = W.w.wire.filter((x) => x !== wv);
        W.w.spots.push(Object.assign(W.spot(2950, W.MINE, wv.profile_id), { salary: wv.salary, jersey_number: 27 }));
        W.w.active[W.MINE] += 1;
      }
      W.w.deadline = Date.parse("2027-01-23T05:00:00Z");   /* midnight ET at the end of Fri, Jan 22, 2027 (Rule S2.1) */
      W.before(Date.parse("2026-12-20T02:00:00Z") - Date.now());   /* no bid night open: the first is Sat, Dec 19, 9:00 PM ET */
      return W.w;
    };
    const spotsOf = (code) => W.w.spots.filter((s) => s.team === code);
    const byTag = (tag) => { const s = spotsOf(W.MINE).find((x) => kit.fakeName(x.profile_id) === tag); if (!s) throw new Error("moves: " + tag + " is not Pittsburgh's"); return s; };
    const RPC = clubRpcs(W);
    const tid = (code) => W.ID(code);
    const fake = (id) => ({ gamertag: kit.fakeName(id) });
    const rect = (p, q) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, q);
    /* a box around two elements (a's top to the lower bottom, unless h is given), padded */
    const span = async (p, a, b, pad, h) => { const r1 = await rect(p, a), r2 = await rect(p, b);
      if (!r1 || !r2) throw new Error("no " + (!r1 ? a : b) + " to frame");
      const x = Math.min(r1.x, r2.x) - pad, y = r1.y - pad;
      return { x, y, width: Math.max(r1.x + r1.w, r2.x + r2.w) - x + pad, height: h || (Math.max(r1.y + r1.h, r2.y + r2.h) - y + pad) }; };
    /* the pucks: each mark is the control itself, and the deck's data-pos puts the puck 50 slide px outside it (the
       builder, 2026-12-01), so a capture keeps about 65 CSS px of margin on the side a puck sits */
    const top = (p, q, off) => p.evaluate((a) => { const e = document.querySelector(a.q); e.scrollIntoView({ block: "start" }); window.scrollBy(0, -a.off); }, { q, off }).then(() => kit.wait(400));

    /* 1. waive: Roster & cap, a player's sheet, the confirm popup with its box ticked */
    world(true);
    let r = await kit.openMarket("gm", "#/hq?tab=roster", { session: OWNER, rpcs: RPC });
    const victim = byTag("ColdDeke77");
    await r.p.click('[data-act="player"][data-pid="' + victim.profile_id + '"]'); await kit.wait(700);
    await r.p.click('.sheet [data-x="waive"]'); await kit.wait(800);
    await r.p.click(".sheet [data-mk-ok]"); await kit.wait(200);
    /* a margin of the dimmed page around the popup, wider on the left where the two pucks sit beside the box and the
       button; the page under the scrim is hidden so the margin is plain (the popup and its scrim are the site's own) */
    await r.p.evaluate(() => { document.querySelector("#page").style.visibility = "hidden"; }); await kit.wait(150);
    const sh = await rect(r.p, ".sheet");
    if (await clean(kit, r.p, "waive popup")) await kit.snap(r.p, "waive-confirm", { box: { x: sh.x - 60, y: sh.y - 20, width: sh.w + 76, height: sh.h + 40 }, marks: { "2": ".sheet [data-mk-ok]", "3": '.sheet [data-cf="ok"]' } });

    /* 2. claim: Bidding's waiver list (Pittsburgh's own waiver reads Yours, Boston's waived defenseman Claim) */
    world();
    r = await kit.openMarket("gm", "#/hq?tab=bidding", { session: OWNER, rpcs: RPC, width: 920, height: 760 });
    await top(r.p, '[data-w="bwire"]', 70);
    if (await clean(kit, r.p, "waiver list")) await kit.snap(r.p, "claim-list", { clip: '[data-w="bwire"]', pad: 16, marks: { "1": '[data-w="bwire"] .btn[data-act="claim"]:not(.secondary)' } });

    /* 3. trades: offers in and out, a player's request, three listings on the block */
    world();
    const mine = spotsOf(W.MINE), ca = spotsOf(W.CA), cb = spotsOf(W.CB);
    /* the offer's words name the positions, so the players are picked by position, not by place in the fill */
    const pick = (list, re, what) => { const s = list.find((x) => re.test(x.position)); if (!s) throw new Error("moves: no " + what + " to stage"); return s; };
    const bosWing = pick(ca, /^(LW|RW)$/, "Boston winger"), pitC = byTag("LateDeke99");
    bosWing.on_block = true; pitC.on_block = true; cb[1].on_block = true;
    const offer = (id, from, to, give, get, note, min) => ({ id, season_id: W.S, from_team_id: tid(from), to_team_id: tid(to), from_profile_id: null,
      offered_profile_ids: [give.profile_id], requested_profile_ids: [get.profile_id], offered_pick_ids: [], requested_pick_ids: [], note, status: "proposed", created_at: ago(min), updated_at: ago(min) });
    /* Boston offers its listed winger for Pittsburgh's listed center; Pittsburgh has an offer out to Dallas */
    const offers = [offer("00000000-0000-4000-8000-00000000b001", W.CA, W.MINE, bosWing, pitC, "We need a center, you need a winger.", 95),
      offer("00000000-0000-4000-8000-00000000b002", W.MINE, W.CB, byTag("ColdDrift25"), cb[3], null, 40)];
    /* the office deck's request (Mon, Dec 14, 5 h before its capture), in its words; v5.00 (ruling R6) reads a club's requests
       by season, so the row carries the season (without it the mock answers 42703 and the whole front office fails to read) */
    const reqs = [{ id: "rq-1", profile_id: pitC.profile_id, type: "trade_request", route: "manager", team_id: tid(W.MINE), season_id: W.S, decided_at: null, status: "open", subject: "Trade request",
      details: "I would like more ice time at center. Happy to go anywhere that needs one.", response: null, created_at: ago(60 * 29), updated_at: ago(60 * 29), filer: fake(pitC.profile_id) }];
    const office = { trades: () => offers, action_requests: () => reqs, action_messages: () => [] };
    r = await kit.openMarket("gm", "#/hq?tab=trades", { session: OWNER, tables: office, rpcs: RPC, width: 920, height: 760 });
    await top(r.p, '[data-w="troffers"] .hqx-tgrp', 40);
    const grps = await r.p.$$eval('[data-w="troffers"] .hqx-tgrp', (els) => els.map((e) => { const x = e.getBoundingClientRect(); return { x: x.left, y: x.top, w: x.width, h: x.height }; }));
    /* the pucks sit under their buttons, in the empty lower right of the offer (review 2026-12-01: beside Decline the
       puck straddled the frame, and the 920 px page has no room to its right: kit.snap clamps a box to the viewport
       without moving the marks, so a box past the edge misplaces every puck). v4.96 retake: v4.95 put Counter between
       Accept and Decline (hq.js trRow, a link to #/trade?counter=), so it is step 2 and Decline step 3 */
    if (await clean(kit, r.p, "offers")) await kit.snap(r.p, "answer", { box: { x: grps[0].x - 16, y: grps[0].y - 16, width: grps[0].w + 32, height: grps[grps.length - 1].y + grps[grps.length - 1].h - grps[0].y + 32 },
      marks: { "1": '[data-act="tr-accept"]', "2": '[data-w="troffers"] .hqx-ap-b a.btn[href*="counter="]', "3": '[data-act="tr-decline"]' } });
    /* the trade block alone, its head (List a player) down to the three listings. The player's request above it is the
       office guide's now (cross-deck critic 2026-12-01: two decks wrote trade requests two ways); puck 1 sits right of
       List a player, in the empty row beside it */
    await top(r.p, '[data-w="tblockh"]', 40);
    const bk = await rect(r.p, 'section.hqx-block:has([data-w="tblockh"])');
    if (!bk) throw new Error("moves: no trade block section to frame");
    if (await clean(kit, r.p, "trade block")) await kit.snap(r.p, "block", { box: { x: bk.x - 16, y: bk.y - 16, width: bk.w + 32, height: bk.h + 32 }, marks: { "1": '[data-act="block-list"]' } });

    /* 4. the trade page with Boston, Pittsburgh's LateDeke99 and Boston's first forward ticked as a member would (the rows
       run in rink order, so the picks show in the picture, which ends under the third forward row of each roster), then
       the send with a note */
    r = await kit.openMarket("gm", "#/trade?with=" + W.CA, { session: OWNER, tables: office, rpcs: RPC });
    /* Pittsburgh's piece is LateDeke99 by id (critic pass 2: rink order runs Left Wing, Center, Right Wing, so the first
       open row was SplitShot68); Boston's is its first forward */
    for (const q of ['.tp-panel[data-side="me"] tr.tp-row[data-pid="' + pitC.profile_id + '"] .tp-tick', '.tp-panel[data-side="them"] tr.tp-row:not(.is-seat) .tp-tick']) { await r.p.click(q); await kit.wait(300); }
    await top(r.p, '.tp-panel[data-side="me"]', 140);
    const b0 = await span(r.p, '.tp-panel[data-side="me"]', '.tp-panel[data-side="them"]', 16, 1);
    /* critic pass 2: Pittsburgh's header counts its own eleven and their $16M (handles.cjs PIT), and LateDeke99 is the
       forward ticked (rink order: Centers first, by jersey) */
    const me = await kit.text(r.p, '.tp-panel[data-side="me"] .tp-panel-h');
    /* 2026-12-12: fourteen of fifteen (PIT and EXTRA) on $25M under the $32M cap (handles.cjs) */
    kit.check("moves: Pittsburgh reads 14 of 15 active (8 F, 4 D, 2 G), $7M cap room", /14 of 15 active \(8 F, 4 D, 2 G\) · \$7M cap room/.test(me), me);
    kit.check("moves: LateDeke99 is the Pittsburgh player picked", (await kit.text(r.p, '.tp-panel[data-side="me"] tr.tp-row.is-picked .tp-n')) === "LateDeke99");
    const row3 = await r.p.evaluate(() => document.querySelectorAll('.tp-panel[data-side="them"] tr.tp-row')[2].getBoundingClientRect().bottom);
    if (await clean(kit, r.p, "trade page")) await kit.snap(r.p, "build", { box: Object.assign(b0, { height: row3 - b0.y + 1 }) });
    await r.p.fill("#tpNote", "Looking to shake up our forward lines."); await kit.wait(300);
    /* the send's words, note and buttons, with 72 px of margin on the left where both pucks sit. The picture ends at the
       buttons: the fine print under them promises the receiving club a counter, and Team HQ's offer rows give it only
       Accept and Decline (review 2026-12-01; pages/hq.js trRow, pages/tradebuild.js sendActs). v4.96 retake: v4.95 gave
       the offer rows Counter, so the fine print is true now; the crop stays, as that line runs the section's full width
       and the deck's answer slide shows Counter */
    await top(r.p, "#tpSend", 60);
    const sk = await rect(r.p, "#tpSend .kicker"), nt = await rect(r.p, "#tpNote"), ac = await rect(r.p, "#tpSend .tp-acts");
    /* the right edge: the widest line of words above the buttons (the section's blocks run the page's width), and the
       bottom: just above the fine print */
    const ext = await r.p.evaluate((bottom) => {
      let right = 0, fine = Infinity; const w = document.createTreeWalker(document.querySelector("#tpSend"), NodeFilter.SHOW_TEXT), g = document.createRange();
      for (let n = w.nextNode(); n; n = w.nextNode()) { if (!n.nodeValue.trim()) continue; g.selectNodeContents(n);
        for (const b of g.getClientRects()) { if (b.bottom <= bottom + 1) right = Math.max(right, b.right); else fine = Math.min(fine, b.top); } }
      return { right, fine };
    }, ac.y + ac.h);
    const sx = sk.x - 72, sb = Math.min(ac.y + ac.h + 20, ext.fine - 6);
    if (await clean(kit, r.p, "send")) await kit.snap(r.p, "send", { box: { x: sx, y: sk.y - 20, width: Math.max(ext.right, nt.x + nt.w) + 24 - sx, height: sb - sk.y + 20 }, marks: { "1": "#tpNote", "2": '#tpSend [data-act="propose"]' } });
  }
};
