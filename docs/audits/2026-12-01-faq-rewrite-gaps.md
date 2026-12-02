# Gaps the Season 2 FAQ rewrite found (2026-12-01, v4.94)

Found while writing the nine guides against the v4.85 rulebook and the Season 2 site (src/s2). The guides avoid each one
(they say only what is true today). Checked again on 2026-12-02 against v4.93 (the rulebook, src/s2 and sql/): an item
v4.86 to v4.93 closed says "Closed in v4.NN" and one they reshaped says "Changed in v4.NN", each below its first text;
every other item stands as written, with line numbers moved where the file moved. Paths are in the repo.
From v4.95 the site items of sections A and C are worked through on their own (2026-12-02): each fixed one says "Closed
in v4.NN", one fixed only on the site says so and names what is left, and one that stays says "Stays" and why.

## A. The Season 2 site lacks what the rulebook promises, or has a bug
1. **No Lobby settings box.** Rule 4.1 p1 incorporates "the Lobby settings box of each game's match card" by reference;
   the Season 2 Game Center's Lobby section shows only the code, server and release time (src/s2/js/lobby.js:163-180).
   The classic box (src/live/part5b_public2.js:769-777) also lists "Grudge Match: Off" and "Allow Replay Skips: On",
   which Chapter 4 itself never states. The week guide prints only what Chapter 4 says.
   Closed in v4.95: the Game Center's Lobby section ends with a Lobby settings box of what Chapter 4 and Rule 6.2 state
   (server, mode, periods, overtime, sides, streaming; lobby.js settingsHtml). Grudge Match and Allow Replay Skips are
   left out until the commissioner says whether they belong there.
   Closed in v4.98: commissioner, 2026-12-02, "Yes, add both". The box lists Grudge Match Off and Allow Replay Skips On
   after Mode, as the classic box did, so through Rule 4.1 p1 they are league settings; the week guide's lobby slide
   names them.
2. **No button to withdraw a sign-up.** Rule 1.1 p3 and 0.3 p3 promise one "from the Register page"; src/s2 only upserts
   season_registrations (flows.js:320). The sign-up guide never mentions withdrawing.
   Closed in v4.95: You > Your season offers "Withdraw my sign-up" while registration is open and the sign-up is still
   pending with no roster spot, through the classic door withdraw_registration (S2.forms.withdrawSignup). The rule's
   "from the Register page" is the rulebook task's wording to settle.
3. **Team HQ > Game nights does not show the settled server or the code after the freeze** until the page is redrawn:
   lobby.js readCodes repaints only the Game Center's [data-lb] sections, and hq.js serversInner listens only for
   "s2:lobby" from readPicks. The game-night guide points to the game's page and the club room instead.
   Closed in v4.95: every codes read fires "s2:lobby" too (lobby.js paintNight), so the block repaints in place once
   the night's server and codes are read after the freeze.
4. **Players' server answers are not shown to management.** Rule 4.2 p9 says management sees them beside the pick
   controls, and You > Settings tells players so (you.js:517); Game nights (hq.js:989-1018) shows none.
   Closed in v4.95: Game nights shows "What your roster suggests" under the picks until the freeze, read from
   profiles.preferred_server for the active roster (hq.js sugHtml), most-suggested first, with who named each server.
5. **A receiving club cannot reach Counter.** Team HQ offer rows have only Accept and Decline (hq.js:853), the bell
   sends trade notices to #/hq?tab=trades (core.js:1090; a case link goes there through v4.93's #/case, core.js:1046),
   and Counter lives only on #/trade?offer=<id>
   (tradebuild.js:856), which nothing links to; yet the send page says "They can accept, counter or decline"
   (tradebuild.js:837) and Rule 2.3 names counters. The trades guide does not promise Counter.
   Closed in v4.95: a received open offer in Team HQ > Trades has Counter beside Accept and Decline, opening
   #/trade?counter=<id> (S2.tradePage.href), which builds the counter with the sides swapped.
6. **The player sheet's trade row says "date to be set" all season**: calText reads movement_deadline_fixed, set only
   once the deadline passes (hq.js:1261, model.js:102).
   Closed in v4.95: the row reads M.s2cal.deadline through one new helper, M.deadlineWords, which says "the end of
   Friday, January 22" (Rule 0.3 p4) and marks a projection. The camp page, the Bidding tab and a Control Center step
   printed the deadline's instant as the Saturday after it; they read the same helper now.
7. **The Training camp page names "#free-agency"** (camp.js:419); the channel is #training-camp since v4.78.
   Closed in v4.95: How the pool works names #training-camp.
8. **The Draft room says skipped picks are filled "about ten minutes after the draft"** (draft.js:89, :540); Rule S2.3 p2
   and the room's own spec line say right after.
   Stays: the site is right. The fill runs from pg_cron job rookie-distribution (every two minutes), and
   distribute_unproven_rookies waits until ten minutes after draft_state.updated_at before it calls
   _place_for_unused_picks (read on production 2026-12-02), so "about ten minutes after the draft" is what happens. Rule
   S2.3 p2's "once the draft ends" is not wrong; whether it should say ten minutes is the rulebook task's call.
9. **Position change after the cutoff is offered.** The Action Center lists it with no cutoff gate (flows.js caseTypes);
   Rule 2.9 p2 bars a request after the cutoff. Not checked whether the database refuses it.
   Changed in v4.90: a request is open until the movement deadline (end of Fri, Jan 22, 2027; Rules 0.3 p4, 2.9 p2), so
   the offer is right until then, and the database refuses a filing and an approval once moves lock
   (guard_position_change_deadline, sql/2026-12-01-position-change-trade-deadline-v490.sql:63-88; decide_position_change).
   The Action Center still has no deadline gate for it (flows.js:220, :231-236), as the trade request beside it has, so
   after the deadline a member writes the request and is refused only on sending.
   Closed in v4.95: the Action Center drops it once the movement deadline passes (flows.js movesLocked, the trade
   request's own test), and You > Settings and Your season say the position is fixed for the season (Rule 2.9).
10. **"Change your sign-up" reopens the Register form with the position pills** (You > Your season), which may let a
    member change position without the request Rule 2.9 p1 requires. Not checked against the database.
    Closed in v4.99: commissioner, 2026-12-02, "No, by request only". The database allowed it (the "update own pending
    reg" policy and guard_registration_columns); guard_registration_columns now refuses a signed-in member changing a
    position by editing a sign-up (hint position_by_request), staff decisions and commissioners excepted, and the form
    shows a sign-up's position read-only and keeps it (sql/2026-12-02-position-by-request-v499.sql). Rules 0.3 p4 and 2.9
    p1 already said so. Left on purpose: withdrawing a sign-up and signing up again declares a position afresh.
11. **Forfeit appeal is still offered** (flows.js:223-225) and listed in Rule 1.4 p1, but in Season 2 it covers only
    weekly-limit forfeits, which Season 2 does not have. The guides send front offices to Complaint.
    Changed in v4.88 and v4.93: the appeal now has 48 hours from the forfeit (guard_forfeit_appeal,
    sql/2026-12-01-private-trade-block-v488.sql:62-65; the card says so) and passes the open-case cap, but it
    still takes only a weekly-limit forfeit (an admin_audit limit_forfeit row), so the gap stands.
    Closed in v4.95 (site): the Action Center offers the forfeit appeal only in a season with a weekly limit (Season 1),
    so Season 2 members are not offered a filing the database refuses. Rule 1.4 p1 still lists it, for the rulebook task.
12. Your season shows an unrostered member "Floor: None (prorated)".
    Closed in v4.95: a member on no roster reads where they stand (for example Training camp pool) and "Floor: None".
13. The GM nominee picker filters only seats (hq.js nomPool); Rule 2.7 also bars staff (the database refuses them, the
    note on screen does not say so).
    Closed in v4.95: the nominee sheet says league staff and commissioners cannot hold a seat and gives the former staff
    and former commissioner waits (Rule 2.7); the database refuses current staff, and the vote weighs the waits (item 32).

## B. Rulebook text that still reads like Season 1, or disagrees with itself or the database
14. Rule 5.1 p1: "training-camp players included" (pool players answer per-game requests, Rule S2.5) and an optional
    per-night note (Your week has no note box).
15. Rule 5.3 p3 names "My Hub" (the Season 2 site has none).
16. Rule 2.8 p7: a deferred selection "remains the club's to use" until the draft concludes, against 2.8 p6 and 0.5 p2;
    the room has no Defer control.
17. Rule 2.6 p2 says "Management page" and "free-agent board" (the tab is Front office; there is no free agency). The
    database notice in sql/2026-10-21-suspended-squad-moves-v425.sql:182-183 says "Team HQ → Management" (with an em dash).
18. Rule 4.2 p5 says picks are made "on the schedule desk" (the site calls it Game nights).
19. Rule S2.6 says "any club" may bid; the database allows only the Owner, GM or AGM and refuses a seat whose Owner set
    approval. The bidding guide states Owner, GM or AGM.
20. The trade-request close at the movement deadline (ruled 2026-11-23) is not in Rule 2.3, and its database guard was
    never applied (the site hides the option; flows.js:66-72).
    Closed in v4.93: Rule 2.3 p4 says that from Season 2 a request may not be filed once the season's movement is locked,
    and guard_trade_request_deadline refuses one (sql/2026-12-01-case-filing-rules-v493.sql:202-226; the site's gate is
    now flows.js:65-71). Held for the commissioner, not shipped: the sweep of requests still open at the deadline
    (db/s2-deadline part 2).
21. Not in the rulebook at all: the puck-drop times (9:00, 9:35, 10:10 PM ET; seasons.night_slots) and the draft clock
    length (the room defaults to 120 seconds a pick).

## C. Found in the review pass (site wording, database messages, rule gaps)
22. The Training camp page says pool requests close "before lineups lock" (camp.js:220, and "Answer by 8:30 PM, when lineups lock" at :276, :304, :327, with no ET); requests close at the night's
    lock, 8:30 PM ET, while each game's lineup locks 30 minutes before its own puck drop (Rule S2.5 p3, 5.3 p1).
    Closed in v4.95: every line says "the night's lock" with the time in ET (camp.js lockTime), and How the pool works
    tells the night's lock from each game's own lineup lock.
23. The Training camp hero calls the pool "every player without a club roster spot" (camp.js:134, :502); it is the
    signed-up players without one (Rule S2.5 p1).
    Closed in v4.95: the hero, the pre-draft hero and Who is in it say the players signed up for the season who hold no
    club roster spot.
24. "Request this game" still shows on a game the player declined or withdrew from (camp.js:225-227), and the database
    then refuses it (sql/2026-11-24-s2-pool-requests-v459.sql:302-303, :333). Rule S2.5 never says a decline is final
    for that club and game.
    Closed in v4.95 (site): a declined game shows no Request button and reads "Declined: your club cannot ask them for
    this game again"; a request the club itself withdrew may still be made again, as the database allows. That a decline
    is final for that club and game is still not in Rule S2.5 (the rulebook task).
25. One Owner permission has three names: the settings row "Waivers" (hq.js:688) also controls the Bidding tab and live
    bids (hq.js:515), and the database refusal says "Free agents moves" (sql v458:476, bid-nights v459:426). The Season
    menu's "Saturday bidding" opens the bid board, not the "Bid room" (core.js:493, :500).
    Closed in v4.95: the settings row reads "Waivers and bidding" and says a claim or a live bid cannot wait for approval,
    the Season menu's club link reads "Your bid board" beside the public Bid room, and migration v495_mgmt_page_names
    makes the database say the same (mgmt_page_label returns the Season 2 page names; market_claim and market_bid refuse
    with "this seat's waiver and bidding moves"; sql/2026-12-02-mgmt-page-names-v495.sql).
26. Rule 2.6 p2 says moves on an Owner-approves page are queued (naming "the signing of a waived player"); Season 2's
    database refuses claims, bids and pool requests from that seat instead (v458, v459). The site also queues trade
    withdrawals (hq.js:893-898), which the rule's list does not name.
27. Rule 2.6 p6 restricts block listings to "the management groups involved"; v4.85 Rule 2.3 p5 shows them to every
    club's front office.
    Changed in v4.88: the data follows Rule 2.3 p5 (public.trade_block_spots answers every club's front office, league
    staff and the commissioners, sql/2026-12-01-private-trade-block-v488.sql:42-50), so Rule 2.6 p6 now disagrees with
    the database as well as with Rule 2.3 p5.
28. Rule 2.9 p1 says a position change is filed "from the league office page"; Season 2 files it in the Action Center.
29. Draft room: the order is drawn "before draft night" on screen (draft.js:502) vs "before the draft" (Rule 2.8 p3), and
    no board can be built until the draw; the board cannot be reordered (Rule 2.8 p6 calls it a ranked list); only
    "Reverse the last pick" exists (draft.js:409) though Rule 2.8 p8 lets a commissioner reverse any selection; the GM
    nomination popup never says the league office fills an open GM seat (Rule 2.8 p2).
    Closed in v4.95, in part: the room says the order is drawn "before the draft"; a board player moves up or down one
    place (draft.js drMoveLive, saved through save_draft_board), so the board is a ranked list; and the GM nomination
    sheet says the league office fills a GM seat still open before the draft. Stays: no board before the draw (the board
    is the club's ranking of the pool, which needs no order, but the room shows it only once the order exists; harmless),
    and the room reverses only the last pick. Reversing any selection mid-draft reopens a pick behind the clock and needs a
    database door built and rehearsed for it; that is not one to ship days before the draft without the commissioner.
30. Rule 5.2 p1 ties any-position play to Rule 2.1's lifted lock, which is Season 1's; Season 2 rests on Rule S2.7 alone.
31. Unclear in the rulebook: whether Rule 3.2 p3's matchmaking excuse also shields the ten-minute forfeit; whether a
    Complaint against an automatic lineup-lock forfeit falls under Rule 7.6's 48-hour window; Rule 4.5 gives no build
    for a skater dressed in goal.
    Changed in v4.88 and v4.93: the forfeit appeal has 48 hours in the database (item 11), and the v4.93 note at
    flows.js:239-240 reads a complaint about a forfeit as bound by the same 48 hours, but the Complaint form states no
    window, the database enforces none, and Rule 7.6 p1 still does not say whether such a complaint is an appeal of a
    decision on a game.
32. Database: guard_mgmt_nominee does not enforce the former-staff wait of Rule 2.7 p4 (only the vote catches it).
    Stays for now (checked 2026-12-02): the database keeps no record of when a member left the staff. profiles.role is
    the current role only, set_member_role writes no audit row, and admin_audit holds nine role_change rows from older
    paths, so a guard could not tell a former staffer from anyone else. Enforcing the wait needs a staff tenure record
    first (a database task of its own). Until then the vote catches it, and since v4.95 the nominee sheet states the
    wait (item 13).
33. Site: the seat Remove confirm omits that a pre-seat salary is restored (Rule 2.6 p3; the database does restore it);
    the Team HQ menu lists Front office for a GM or AGM even when the Owner hid it (a lock pane opens).
    Closed in v4.95: the Remove confirm names the cap figure the database sets (the highest of the league minimum, the
    seat's figure and the pre-seat salary, _set_team_seat), and the header menu reads Team HQ's tabs through the same
    access test as the page's own tab list (hq.js views getter).
