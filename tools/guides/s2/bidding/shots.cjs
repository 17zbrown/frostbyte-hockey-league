/* The pool requests and Saturday bidding guide (#front-office-faq since v5.04): the Season 2 market world (tools/ui/market-world.cjs)
   on Sat, Dec 19, 2026 at 9:20 PM ET, the first bid night, as the GM persona (Pittsburgh). The world dates its game night
   "tomorrow" and its bid nights from "today", so both are moved onto the real Season 2 calendar (Rules S2.1, S2.6): the
   next game night is Wed, Jan 6 (Week 2, after the holiday weeks of Dec 21 and Dec 28), and the bid nights are Dec 19
   (live), Jan 9 and Jan 16, with Dec 26 and Jan 2 skipped. The club's board holds three targets. */
const DAY = 86400000;
/* DECISIONS 13 (2026-12-01): Pittsburgh's seats are the same people in every front-office deck (Owner NorthDeke85, the
   signed-in persona; GM SteelPost88; AGM HighDeke69), and no capture may show them in another role. The market world's
   second eligible pool player (W.L2) is HighDeke69, and a seat holder is never in the pool (Rule 2.6).
   Cross-deck critic (2026-12-01): the world's first pool player (W.L1) was LateEdge34, Pittsburgh's own Right Defense in
   gamenight and Dallas's first overall pick in draft. So every handle gamenight, draft and office show (handles.cjs
   TAKEN, the seats among them) gives way to a stand-in of the same position, and the league is the one moves stages
   (handles.cjs league), so each stand-in is the same person in the same role in both decks. ID(x): the player the
   world's x became.
   Critic pass 2 (same day): Pittsburgh is gamenight's and office's own (handles.cjs PIT: eleven, $16M), so the rail
   counts their figures (clubRpcs), and the persona sits in the Owner's seat as in every front-office deck (DECISIONS 13;
   the default gm persona held the GM's seat, which is SteelPost88's). */
const { league, clubRpcs, pageClean } = require("./handles.cjs");
const OWNER = { seat: "owner" };   /* mock withSession merges it into the gm persona's session */
let ID = (x) => x;
function world(kit) {
  const W = kit.market();
  if (!W.__moved) { W.GAMES.forEach((g) => { g.scheduled_at = new Date(Date.parse(g.scheduled_at) + 17 * DAY).toISOString(); g.week = 2; }); W.__moved = true; }
  const w = W.reset();
  const bn = (night, opens, skipped, state, id) => ({ night, skipped, why: skipped ? "No league games that week, so no bidding." : null, opens_at: opens,
    new_until: new Date(Date.parse(opens) + 3600e3).toISOString(), id: id || null, state, paused: false });
  /* the night the database opened at 9:00 PM, closing to new players at 10:00 PM */
  Object.assign(w.nights[0], { night: "2026-12-19", opens_at: "2026-12-20T02:00:00.000Z", new_until: "2026-12-20T03:00:00.000Z" });
  w.calendar = { season_id: W.S, market: true, deadline: "2027-01-23T05:00:00.000Z", moves_locked: false, draft_done: true,
    game_nights: [{ night: "2027-01-06", week: 2, stage: "regular", games: 4, first_puck: "2027-01-07T02:00:00.000Z", lock_at: "2027-01-07T01:30:00.000Z" }],
    bid_nights: [bn("2026-12-19", "2026-12-20T02:00:00.000Z", false, "live", W.NIGHT), bn("2026-12-26", "2026-12-27T02:00:00.000Z", true, "skipped"),
      bn("2027-01-02", "2027-01-03T02:00:00.000Z", true, "skipped"), bn("2027-01-09", "2027-01-10T02:00:00.000Z", false, "upcoming"), bn("2027-01-16", "2027-01-17T02:00:00.000Z", false, "upcoming")],
    next_bid_night: "2026-12-19" };
  w.board[W.MINE] = [W.boardRow(W.L1, 1, 1500000, "Can play either wing"), W.boardRow(W.L2, 2, 1250000, null), W.boardRow(W.S1, 3, null, "Watch for three games")];   /* 2026-12-12: three games to be bid on (Rule S2.6, v5.34) */
  const m = league(W, kit);
  ID = (x) => m.get(x) || x;
  return W;
}
const region = (p, sels, pad, off) => p.evaluate((a) => {
  const els = a.sels.map((q) => document.querySelector(q));
  if (els.some((e) => !e)) throw new Error("region: no " + a.sels[els.findIndex((e) => !e)]);
  els[0].scrollIntoView({ block: "start" }); window.scrollBy(0, -a.off);
  const rs = els.map((e) => e.getBoundingClientRect()), x = Math.max(0, Math.min(...rs.map((r) => r.left)) - a.pad), y = Math.max(0, Math.min(...rs.map((r) => r.top)) - a.pad);
  return { x, y, width: Math.min(innerWidth, Math.max(...rs.map((r) => r.right)) + a.pad) - x, height: Math.min(innerHeight, Math.max(...rs.map((r) => r.bottom)) + a.pad) - y };
}, { sels, pad: pad == null ? 16 : pad, off: off == null ? 100 : off });
/* no seat holder of Pittsburgh's shows up as a pool player or a lot (DECISIONS 13), and no handle another deck shows in
   another role shows anywhere on the page (handles.cjs): each capture is taken only when its page passes */
const clean = (kit, p, where) => pageClean(kit, p, "bidding: the " + where);
const open = (kit, W, hash, o) => kit.openMarket("gm", hash, Object.assign({ session: OWNER, rpcs: clubRpcs(W) }, o));
const noToasts = (p) => p.evaluate(() => document.querySelectorAll(".toast-root .toast").forEach((t) => t.remove()));

module.exports = {
  clock: "2026-12-20T02:20:00Z",
  async shots(kit) {
    /* 1. the Training camp page's next game night: a Request door on every pool player (600 px, for a step slide) */
    let W = world(kit);
    let { p } = await open(kit, W, "#/camp", { width: 600, height: 1000 });
    const req = (pid) => '#cpTn [data-cp="games"][data-pid="' + pid + '"]', P2 = ID(W.L2), L1 = ID(W.L1);
    if (await clean(kit, p, "Training camp page")) await kit.snap(p, "request", { box: await region(p, ["#cpTn .cp-you", "#cpTn .cp-list"], 12, 90), marks: { "1": req(P2) } });

    /* 2. the request sheet: the club's three games that night, one request each */
    W = world(kit);
    ({ p } = await open(kit, W, "#/camp"));
    await p.evaluate((q) => document.querySelector(q).scrollIntoView({ block: "center" }), req(P2));
    await p.click(req(P2));
    await p.waitForSelector(".sheet .cp-gsheet", { timeout: 8000 }); await kit.wait(500);
    /* review 2026-12-01: the card's rounded corners showed the dark scrim and page as black wedges in a rectangular clip;
       square them so the slide frame's own rounding is the only corner */
    await p.evaluate(() => { document.querySelector(".sheet").style.borderRadius = "0"; });
    if (await clean(kit, p, "request sheet")) await kit.snap(p, "sheet", { clip: ".sheet", pad: 0, marks: { "2": '.sheet [data-cg="request"][data-game="1"]' } });
    await p.keyboard.press("Escape"); await kit.wait(300);

    /* 3. Team HQ > Bidding: the private bid board (900 px: the pane beside the section list) */
    W = world(kit);
    ({ p } = await open(kit, W, "#/hq?tab=bidding", { width: 900, height: 1000 }));
    if (await clean(kit, p, "bid board")) await kit.snap(p, "board", { box: await region(p, ['[data-w="bboardh"]', '[data-w="bboard"] .hqx-bd:nth-child(2)'], 14, 90),
      marks: { "1": '[data-act="badd"]', "2": '[data-w="bboard"] .hqx-bd:first-child .hqx-step' } });

    /* 4. the Bid room on the night: the band, the clock and the Saturdays */
    W = world(kit);
    ({ p } = await open(kit, W, "#/bidding"));
    if (await clean(kit, p, "bid room")) await kit.snap(p, "room", { box: await region(p, ["#bdNow", "#bdNights"], 20, 140) });

    /* 5. the lots: one button with the exact price (before the club bids) */
    const lot = (pid) => '.bd-lot[data-pid="' + pid + '"]';
    if (await clean(kit, p, "lots")) await kit.snap(p, "lots", { box: await region(p, [lot(L1), lot(P2)], 14, 120), marks: { "1": lot(L1) + " [data-bd-bid]", "2": lot(P2) + " [data-bd-bid]" } });

    /* 6. the GM raises, as they would; the rail counts the bid the club now leads */
    await p.click(lot(P2) + " [data-bd-bid]");
    await p.waitForFunction((q) => /Your club leads/.test((document.querySelector(q) || {}).textContent || ""), lot(P2), { timeout: 8000 });
    await kit.wait(500); await noToasts(p);
    kit.check("bidding: the raise was $1.25M and the rail counts it", /\$1\.25M/.test(await kit.text(p, lot(P2))) && /Bids you lead\s*1/.test(await kit.text(p, "#bdRail")));
    /* the rail from its own top edge down to "Free to bid after them" (review 2026-12-01: the big figures are gross of the
       bids the club leads, so the net line must be in the picture); each figure ringed whole (label, number, line). 60 px
       of page on the right, so the pucks (placed outside their target) land on the picture */
    const rb = await region(p, ["#bdRail", "#bdRail .bd-lead + .bd-note"], 0, 110);
    const rl = await p.evaluate(() => document.querySelector("#bdRail .bd-lead + .bd-note").getBoundingClientRect().bottom);
    rb.x -= 12; rb.width += 72; rb.y -= 12; rb.height = rl + 16 - rb.y;
    /* cross-deck critic (2026-12-01): Pittsburgh carries moves' eleven (handles.cjs league), so the one open spot is held by
       the bid it leads and the rail says no spot is left; the cap room is moves' too. Critic pass 2: those eleven are
       Pittsburgh's own at $16M (handles.cjs PIT), so the room is $14M and $12.75M is free after the $1.25M bid */
    const pay = W.w.spots.filter((s) => s.team === W.MINE).reduce((t, s) => t + s.salary, 0);
    /* 2026-12-12: Pittsburgh's fourteen on the thirteen-round scale cost $25M (handles.cjs PIT and EXTRA), $7M under the
       $32M cap, so $5.75M is free after the $1.25M bid */
    kit.check("bidding: Pittsburgh's fourteen cost $25M, as in moves", pay === 25000000, pay);
    const rail = await kit.text(p, "#bdRail");
    kit.check("bidding: the rail reads 14 of 15 active, the one spot held by the bid, $7M room, 0 spots and $5.75M left",
      /Open spots\s*1\s*14 of 15 active, 1 held by a bid you lead/i.test(rail) && /cap room\s*\$7M/i.test(rail) && /No open spot left after the bids you lead/.test(rail) &&
      /Free to bid after them: 0 spots and \$5\.75M/.test(rail), rail);
    if (await clean(kit, p, "rail")) await kit.snap(p, "rail", { box: rb, marks: { "1": "#bdRail .bd-figs > div:nth-child(1)", "2": "#bdRail .bd-figs > div:nth-child(2)" } });
  }
};
