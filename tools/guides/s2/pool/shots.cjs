/* The training camp pool guide (#player-faq): the Season 2 market world (tools/ui/market-world.cjs) on Thu, Jan 7, 2027 at
   6:00 PM ET, the second night of Week 2, with the member persona in the pool (three games played; two since 2026-12-12, one
   short of the three that make a player bid-eligible, the guide kit sets it) and clubs' requests
   waiting for an answer. The world dates its game night "tomorrow" and its bid nights from "today", so both are moved
   onto the real Season 2 calendar (Rules S2.1, S2.6): tonight's games at 9:00, 9:35 and 10:10 PM ET, requests closing at
   the 8:30 PM lock, and bid nights Sat, Dec 19 (held), Jan 9 and Jan 16, with Dec 26 and Jan 2 skipped for the holidays.
   2026-12-27 (commissioner: "Replace the guides"): it was Wed, Jan 6, whose first game moved to 8:35 PM ET, so that night
   locks at 8:05 PM ET; Thursday shows the 9:00 PM start and the 8:30 PM lock every other night left on the schedule has.
   Cards are shot at a 600 px viewport so a step slide shows them at about 1.6x.
   Cross-deck critic pass 2 (2026-12-01): SplitRush46, Dallas's first overall pick in the draft deck, was a pool player on
   this deck's Road to six. This world was its own fill and never met ../bidding/handles.cjs; it is now the one league the
   front-office decks stage (league: Pittsburgh's own roster, every handle another deck shows in another role given a
   stand-in of the same position from a sign-up no deck uses), and each capture is taken only when no such handle shows on
   its page. The member persona (PointWall55, on Pittsburgh's pre-draft board in draft, undrafted, so in the pool) keeps
   their own pool row and requests. */
const { league, pageClean } = require("../bidding/handles.cjs");
const DAY = 86400000;
/* reqs: "two" (the member asked by two clubs for a 9:00 PM game), "one" (asked by one club), "accepted" (said yes to it) */
function world(kit, reqs) {
  const W = kit.market();
  if (!W.__moved) { W.GAMES.forEach((g) => { g.scheduled_at = new Date(Date.parse(g.scheduled_at) - DAY).toISOString(); g.week = 2; }); W.__moved = true; }
  const w = W.reset();
  const bn = (night, opens, skipped, state, id) => ({ night, skipped, why: skipped ? "No league games that week, so no bidding." : null, opens_at: opens,
    new_until: new Date(Date.parse(opens) + 3600e3).toISOString(), id: id || null, state, paused: false });
  w.nights = [{ id: W.NIGHT, season_id: W.S, night: "2026-12-19", opens_at: "2026-12-20T02:00:00.000Z", new_until: "2026-12-20T03:00:00.000Z", state: "closed", paused_at: null, closed_at: "2026-12-20T03:06:00.000Z" }];
  w.lots = []; w.bids = [];
  w.calendar = { season_id: W.S, market: true, deadline: "2027-01-23T05:00:00.000Z", moves_locked: false, draft_done: true,
    game_nights: [{ night: "2027-01-07", week: 2, stage: "regular", games: 4, first_puck: "2027-01-08T02:00:00.000Z", lock_at: "2027-01-08T01:30:00.000Z" }],
    bid_nights: [bn("2026-12-19", "2026-12-20T02:00:00.000Z", false, "closed", W.NIGHT), bn("2026-12-26", "2026-12-27T02:00:00.000Z", true, "skipped"),
      bn("2027-01-02", "2027-01-03T02:00:00.000Z", true, "skipped"), bn("2027-01-09", "2027-01-10T02:00:00.000Z", false, "upcoming"), bn("2027-01-16", "2027-01-17T02:00:00.000Z", false, "upcoming")],
    next_bid_night: "2027-01-09" };
  const t = Date.now();
  w.reqs = [W.req(401, 0, W.MINE, W.MEMBER, reqs === "accepted" ? "accepted" : "pending", t - 1800e3), W.req(402, 3, W.CA, W.S1, "accepted", t - 800e3)];
  if (reqs === "two") w.reqs.push(W.req(409, 3, W.CD, W.MEMBER, "pending", t - 900e3));
  league(W, kit);
  return W;
}
/* the union of some elements, scrolled near the top first, in viewport px for kit.snap's box */
const region = (p, sels, pad, off) => p.evaluate((a) => {
  const els = a.sels.map((q) => document.querySelector(q));
  if (els.some((e) => !e)) throw new Error("region: no " + a.sels[els.findIndex((e) => !e)]);
  els[0].scrollIntoView({ block: "start" }); window.scrollBy(0, -a.off);
  const rs = els.map((e) => e.getBoundingClientRect()), x = Math.max(0, Math.min(...rs.map((r) => r.left)) - a.pad), y = Math.max(0, Math.min(...rs.map((r) => r.top)) - a.pad);
  return { x, y, width: Math.min(innerWidth, Math.max(...rs.map((r) => r.right)) + a.pad) - x, height: Math.min(innerHeight, Math.max(...rs.map((r) => r.bottom)) + a.pad) - y };
}, { sels, pad: pad == null ? 16 : pad, off: off == null ? 90 : off });
const NARROW = { width: 600, height: 1000 };   /* a 600 px card shows at 1.58x on a step slide, so a puck beside a button leaves its label readable */
const noToasts = (p) => p.evaluate(() => document.querySelectorAll(".toast-root .toast").forEach((t) => t.remove()));
/* the capture only when its page shows no handle another deck gives another role (the member's own allowed) */
const clean = (kit, p, W, where) => pageClean(kit, p, "pool: the " + where);

module.exports = {
  clock: "2027-01-07T23:00:00Z",
  async shots(kit) {
    /* 1. what the pool is: the Training camp page's hero */
    let W = world(kit, "two");
    let { p } = await kit.openMarket("member", "#/camp");
    const hb = await region(p, ["#cpHeroIn h1", "#cpHeroIn .cp-hero-foot"], 20, 140);
    hb.y -= 32; hb.height += 32;   /* the condensed headline's caps rise above its line box, and the small line over it needs air above */
    if (await clean(kit, p, W, "Training camp page")) await kit.snap(p, "hero", { box: hb });

    /* 2. the requests in You > Inbox */
    W = world(kit, "two");
    ({ p } = await kit.openMarket("member", "#/you?tab=inbox", NARROW));
    if (await clean(kit, p, W, "inbox")) await kit.snap(p, "inbox", { box: await region(p, ["#cpAsk"], 16, 80) });

    /* 3. Accept or Decline on the Training camp page at 480 px: the buttons sit at the right of each request, and each
       puck sits above its button (data-pos "top", 60 px beyond the edge since the builder moved pucks clear of the ring) in the gap over the row, clear of the words and
       of the picture's edge (at 400 px the buttons sat under the words, flush with the card's left edge, and a left puck
       touched the edge) */
    W = world(kit, "two");
    ({ p } = await kit.openMarket("member", "#/camp", { width: 480, height: 1000 }));
    const pit = '#cpAsk [data-club="' + W.MINE + '"]', nyi = '#cpAsk [data-club="' + W.CD + '"]';
    /* Accept on one row and Decline on the other, so the two rings never overlap */
    if (await clean(kit, p, W, "requests")) await kit.snap(p, "answer", { box: await region(p, ["#cpAsk"], 16, 80), marks: { "1": pit + '[data-cp="accept"]', "2": nyi + '[data-cp="decline"]' } });

    /* 4. accepted: the member presses Accept, as they would */
    W = world(kit, "one");
    ({ p } = await kit.openMarket("member", "#/camp", NARROW));
    await p.click(pit + '[data-cp="accept"]');
    await p.waitForFunction(() => /Accepted: the lobby code/.test((document.getElementById("cpAsk") || {}).textContent || ""), null, { timeout: 8000 });
    await kit.wait(500); await noToasts(p);
    kit.check("pool: the accepted card offers Withdraw", !!(await p.$('#cpAsk [data-cp="decline"]')));
    if (await clean(kit, p, W, "accepted request")) await kit.snap(p, "accepted", { box: await region(p, ["#cpAsk"], 16, 80) });

    /* 5. the lobby code: the accepted game's page */
    W = world(kit, "accepted");
    ({ p } = await kit.openMarket("member", "#/game/" + W.G.g1, Object.assign({ wait: false }, NARROW)));
    await p.waitForSelector("section.lb-sec", { timeout: 10000 });
    if (await clean(kit, p, W, "game page")) await kit.snap(p, "lobby", { box: await region(p, ["section.lb-sec"], 16, 80) });

    /* 6. Road to three (Road to six until 2026-12-12, v5.34): the member's games so far, and the one tonight adds */
    W = world(kit, "accepted");
    ({ p } = await kit.openMarket("member", "#/camp", NARROW));
    if (await clean(kit, p, W, "Road to three")) await kit.snap(p, "road", { box: await region(p, ["#cpRoad"], 8, 70), marks: { "1": '#cpRoad li[data-row="' + W.MEMBER + '"] .cp-prog' } });   /* mark 1 is the games-so-far meter ("3 of 6 games"): a left puck sits in the row's gap between the gamertag and the pips, inside the picture (on the whole row it hung over the card's left edge) */
  }
};
