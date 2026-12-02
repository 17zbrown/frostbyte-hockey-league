/* v4.94: the captures for the "Your front office" guide (#front-office-faq since v5.04). Run:
     GUIDE_TOPIC=office node tools/ui/run.cjs --suite guides/shots
   The Pittsburgh front office on Mon, Dec 14, 2026 (after the draft, before puck drop), seen by its Owner; the GM
   nomination is shot in the "draft" world (before the draft, the GM seat open). Every name is the kit's fictional one. */
const PIT = "PIT";
const CLOCK = "2026-12-14T22:00:00Z";   /* Mon, Dec 14, 5:00 PM ET */
const ago = (min) => new Date(Date.parse(CLOCK) - min * 60000).toISOString();
module.exports = {
  clock: CLOCK,
  async shots(kit) {
    const T = (code) => kit.CUR.teams.find((t) => t.code === code);
    const tid = T(PIT).id;
    const owner = { teamId: tid, seat: "owner" };
    let ids = null;   /* Pittsburgh's seat holders and one player, from the last body built (seat() fills it) */
    /* a club's seats are its league-body teams row's pointers (hq.js seatsOf), so every club gets an Owner and a GM from
       its own roster; Pittsburgh's Owner is the persona, its GM and (o.agm) its AGM come from its roster */
    const seat = (o) => (b) => {
      const me = b.rosters.spots.find((x) => x.id === "mock-me");
      b.teams.forEach((t) => {
        const sp = b.rosters.spots.filter((x) => x.team === t.code && x.id !== "mock-me");
        if (t.code === PIT) {
          t.owner_profile_id = me.profile_id;
          t.gm_profile_id = o.noGm ? null : sp[0].profile_id;
          t.agm_profile_id = o.agm ? sp[1].profile_id : null;
          ids = { gm: sp[0].profile_id, agm: sp[1].profile_id, player: sp[3] && sp[3].profile_id };
        } else { t.owner_profile_id = sp[0] && sp[0].profile_id; t.gm_profile_id = sp[1] && sp[1].profile_id; t.agm_profile_id = null; }
      });
      /* Rule S2.3: the Owner and GM count $0, the AGM $2,000,000 */
      b.rosters.spots.forEach((x) => {
        const t = b.teams.find((y) => y.code === x.team);
        if (x.profile_id === t.owner_profile_id || x.profile_id === t.gm_profile_id) x.salary = 0;
        if (x.profile_id === t.agm_profile_id) x.salary = 2000000;
      });
      return b;
    };
    const fake = (id) => ({ gamertag: kit.fakeName(id) });
    /* a wide crop's margins reach the Team HQ tab rail (the ends of "Game nights" and "Front office" showed at its left
       edge), so the rail is hidden for such a capture and shown again after it */
    const rail = (p, v) => p.evaluate((x) => { document.querySelector(".hqx-side").style.visibility = x; }, v);
    /* a box (CSS px, the viewport's) from the top of one element to the bottom of another, after putting the first under
       the header: for crops that end on a row boundary instead of cutting a row */
    /* padX widens the box past the element, so a short, wide crop keeps the slide's picture under its height limit.
       Each wide slide's padX is set so its frame fits the room under that slide's words (a frame taller than its slot is
       centered on it and spills up over the words and rule chips; the deck builder's audit does not catch that) */
    const span = (p, top, bottom, side, padX, padY) => p.evaluate((a) => {
      const t = document.querySelector(a.top); t.scrollIntoView({ block: "start" }); window.scrollBy(0, -90);
      const r1 = t.getBoundingClientRect(), r2 = document.querySelector(a.bottom).getBoundingClientRect(), s = document.querySelector(a.side).getBoundingClientRect();
      return { x: s.left - a.padX, y: r1.top - a.padY, width: s.width + 2 * a.padX, height: r2.bottom - r1.top + 2 * a.padY };
    }, { top, bottom, side, padX: padX == null ? 16 : padX, padY: padY == null ? 16 : padY });

    /* slide 2: the header's Team HQ menu, open (its tabs come from the page's own views) */
    let r = await kit.open({ persona: "gm", session: owner, world: "schedule", edit: seat({ agm: true }), hash: "#/hq?tab=office" });
    await r.p.evaluate(() => S2.nav.open("work", "key")); await kit.wait(500);
    await kit.snap(r.p, "menu", { box: { x: 140, y: 44, width: 670, height: 376 },
      marks: { "1": "#navT-work", "2": '#navP-work a[href="#/hq?tab=office"]' } });
    await r.p.evaluate(() => S2.nav.close(true)); await kit.wait(300);

    /* slide 3: the three seats, all seated, with their cap figures */
    /* padX 72 (was 40): v4.94 r2 added the Remove and season-end lines to the slide, so the frame is shorter to fit under them */
    await rail(r.p, "hidden");
    await kit.snap(r.p, "seats", { box: await span(r.p, ".hqx-seats", ".hqx-seats", ".hqx-seats", 72, 14) });
    await rail(r.p, "");
    /* the seat holders every front-office deck shows (DECISIONS 13: GM SteelPost88, AGM HighDeke69); the nominations
       below pick these same two, so no capture shows the club naming anyone else to their seats */
    const GM = ids.gm, AGM = ids.agm;

    /* the whole site under a popup's scrim (#app: the header and the page) is hidden, so the margin around the popup is
       plain (no page or header text in its corners) and gives the pucks room; the popup and its scrim are the site's own,
       on document.body. Hiding #page alone (moves/shots.cjs) left the header's menu showing above a tall popup */
    const plain = (p) => p.evaluate(() => { document.querySelector("#app").style.visibility = "hidden"; }).then(() => kit.wait(150));

    /* slide 4: nominating a GM before the draft (the draft world: the GM seat open). The Owner narrows the list with
       Find a member and picks the GM the seats slide shows. Both pucks sit LEFT of their targets, in a 56 px plain margin left of the
       popup (20 px on the other sides, so the picture stays at 1.35x or more): above Submit nomination is always content
       (the list, or the Why them? box under it), and to its right is Cancel. 56 px clears the 72 px puck at that size */
    /* six letters narrow the list so the Why them? box is not cut at the sheet's scroll edge. The GM-to-be has no Season 2 sign-up in the recording, and the list before the draft is the season's sign-ups
       (hq.js nomPool), so one is added for them */
    const signGm = (b) => {
      const sp = b.rosters.spots.find((x) => x.profile_id === GM);
      if (!b.signups.some((x) => x.profile_id === GM)) b.signups.push({ id: "00000000-0000-4000-8000-00000000a001", status: "pending", gamertag: kit.fakeName(GM),
        position: sp ? sp.position : "LD", waived_at: null, created_at: "2026-11-20T20:00:00+00:00", profile_id: GM });
      return b;
    };
    /* r3 (recheck round 1): before the draft nobody but the seated Owner is on Pittsburgh's roster (rosters are built by
       the draft, Rules S2.3 and 2.8), so the draft world's other Pittsburgh spots go once seat() and signGm have read
       them; the GM-to-be's row then reads "Left Defense" with no club, as the site shows a signed-up member (hq.js nomPool) */
    const preDraft = (b) => { b.rosters.spots = b.rosters.spots.filter((x) => x.team !== PIT || x.id === "mock-me"); return b; };
    r = await kit.open({ persona: "gm", session: owner, world: "draft", edit: (b) => preDraft(signGm(seat({ noGm: true })(b))), hash: "#/hq?tab=office", height: 680 });
    await r.p.click('[data-act="seat-nominate"][data-seat="GM"]'); await kit.wait(700);
    await r.p.fill('.sheet [data-x="q"]', kit.fakeName(GM).slice(0, 6).toLowerCase()); await kit.wait(300);
    await r.p.click('.sheet [data-pick="' + GM + '"]'); await kit.wait(300);
    /* the ring the builder draws round mark 1 reaches past the row; a little room under the list keeps it off the Why them? label */
    await r.p.evaluate(() => { document.querySelector('.sheet [data-x="list"]').style.marginBottom = "18px"; }); await kit.wait(100);
    await plain(r.p);
    const around = await r.p.evaluate(() => { const b = document.querySelector(".sheet").getBoundingClientRect(); return { x: b.left - 56, y: b.top - 20, width: b.width + 76, height: b.height + 40 }; });
    await kit.snap(r.p, "nom-gm", { box: around, marks: { "1": '.sheet [data-pick][aria-pressed="true"]', "2": '.sheet [data-x="go"]' } });

    /* slide 5: nominating the AGM after the draft, from the club's own roster */
    r = await kit.open({ persona: "gm", session: owner, world: "schedule", edit: seat({}), hash: "#/hq?tab=office", height: 680 });
    await r.p.click('[data-act="seat-nominate"][data-seat="AGM"]'); await kit.wait(700);
    await r.p.click('.sheet [data-pick="' + AGM + '"]'); await kit.wait(300);
    await plain(r.p);
    await kit.snap(r.p, "nom-agm", { clip: ".sheet", pad: 28 });

    /* slides 6 and 7: the AGM's trades wait for the Owner (Owner approves), and one is waiting */
    r = await kit.open({ persona: "gm", session: owner, world: "schedule", edit: seat({ agm: true }), hash: "#/hq?tab=office",
      tables: {
        team_mgmt_policy: () => [{ team_id: tid, policy: { agm: { tradehub: "approve" } }, updated_at: ago(60 * 26) }],
        team_mgmt_moves: () => [
          { id: "mv-1", team_id: tid, page: "tradehub", action: "propose_trade", summary: "Propose a trade to the Bruins (1 for 1)", requested_by: ids.agm, status: "pending", note: null, result: null, decided_at: null, created_at: ago(35), requester: fake(ids.agm) },
          { id: "mv-0", team_id: tid, page: "tradehub", action: "trade_decline", summary: "Decline the Stars' trade offer", requested_by: ids.agm, status: "approved", note: "Agreed, not enough coming back", result: null, decided_at: ago(60 * 20), created_at: ago(60 * 22), requester: fake(ids.agm) }]
      } });
    /* r3 (recheck round 1): the slide's note names the Waivers row (claims and bids), so the crop runs to it (row 5);
       before, it stopped at Trades and the only row on screen that said "waivers" was Roster (waiving your own players).
       Thead to Waivers is 439 CSS px, too tall for the room under the slide's words (1.06x, under the 1.1x floor), so the
       Game nights row (server picks, not on the slide) is left out of this one capture and shown again after it.
       The builder sizes a wide frame by its width first, so the 378 px crop is 1236 px wide (padX 190): 1.36x, and 514 px
       tall under the slide's one-line note (516 px of room). The table (856 px, fixed) has that much room on both sides
       only in a wider window, so this one capture is taken at 1920 px and the window goes back to 1440 after it.
       v4.96: the row is "Waivers and bidding" (v4.95) and the note names no row; its claims and bids are that row and its
       pool requests the Lineups row (market_pool_request gates on 'lines'), so both stay in the crop. The row's text is
       shorter now: the crop is 360 px (1.37x, about 493 px tall), still too tall to bring Game nights back.
       v4.96 recheck r1: the note names both rows again (an Owner who sets Waivers and bidding to Owner approves to stop pool
       requests changes nothing; one who sets Lineups to it only to review lineups finds the GM's pool requests refused,
       never queued: _market_ctx, v463). No wording with both names fits one line, so the note is two and the room under
       it is 464 px: padX 255 (1360 px wide, 1.24x, about 447 px tall; padX 232 filled the room and the frame touched the
       note, since a wide frame is centered in its slot). Hiding Roster as well would keep 1.37x but drop
       the row that holds waiving your own players, which the note's "waiver claims" must not be mistaken for */
    await r.p.setViewportSize({ width: 1920, height: 810 }); await kit.wait(400);
    await rail(r.p, "hidden");
    await r.p.evaluate(() => { document.querySelector(".hqx-perm tbody tr:nth-child(3)").style.display = "none"; });
    await kit.snap(r.p, "perms", { box: await span(r.p, ".hqx-perm thead", ".hqx-perm tbody tr:nth-child(5)", ".hqx-perm", 255, 4),
      marks: { "1": '[data-perm-seat="agm"][data-perm-page="tradehub"]' } });   /* the whole control: its puck sits in the margin right of the table */
    await r.p.evaluate(() => { document.querySelector(".hqx-perm tbody tr:nth-child(3)").style.display = ""; });
    await rail(r.p, "");
    await r.p.setViewportSize({ width: 1440, height: 810 }); await kit.wait(400);
    /* the queue's rows (the waiting move and the recent decision), under the block's own heading on the slide */
    await kit.snap(r.p, "approvals", { box: await span(r.p, ".hqx-approvals", '[data-w="approvals"] .hqx-list:last-child', '[data-w="approvals"]', 76, 14),
      marks: { "1": '[data-act="mv-decide"][data-v="1"]', "2": '[data-act="mv-decide"][data-v="0"]' } });

    /* slide 8: a player's trade request on Team HQ's Overview (v5.00, ruling R7: requests left the Trades tab, so every seat
       answers them whatever the Owner set for Trades; R6: a seat reads only the current season's, so the row carries it) */
    r = await kit.open({ persona: "gm", session: owner, world: "schedule", edit: seat({ agm: true }), hash: "#/hq?tab=overview",
      tables: {
        action_requests: () => [{ id: "rq-1", profile_id: ids.player, type: "trade_request", route: "manager", team_id: tid, season_id: kit.CUR.seasons.find((x) => x.number === kit.CUR.season).id, decided_at: null, status: "open", subject: "Trade request",
          details: "I would like more ice time at center. Happy to go anywhere that needs one.", response: null, created_at: ago(60 * 5), updated_at: ago(60 * 5), filer: fake(ids.player) }],
        action_messages: []
      } });
    /* padX 118 (was 42): r2 added the movement-deadline line to the slide, so the frame is shorter to fit under it */
    await rail(r.p, "hidden");
    await kit.snap(r.p, "treq", { box: await span(r.p, '[data-w="treqs"]', '[data-w="treqs"]', '[data-w="treqs"]', 118, 14),
      marks: { "1": '[data-act="rq-reply"]', "2": '[data-act="rq"][data-v="resolved"]', "3": '[data-act="rq"][data-v="denied"]' } });
  }
};
