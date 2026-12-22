/* #/draft, the Season 2 draft room. Moved whole from js/pages/league.js by the e0 split (2026-11-24). It loads after
   league.js and reads the league pages' shared pieces (the hero, section heads, tabs) from S2._league.
   v5.00 swap (g4, 2026-11-24): the room is the REAL draft: the board, the clock and every pick come from s2_league's
   draft section (S2.M.draft) and the Realtime channel the current site's room uses, and every action is a database door
   through S2.write (THE LIVE ROOM, below). v5.00 swap (i3b, 2026-11-25): the mock room the commissioner played with
   (commissioner, 2026-10-19: "The concept should be fully open for all buttons to play with") is gone, with its sample
   pool, its simulated clubs, its rule overrides and its carried state; the room runs only its real path.
   The rules the room mirrors (the database is the gate; the room only explains), from the rulebook (part3_content.js):
     Rule 2.8   the order is drawn at random (a snake when the board was generated as one); one clock a pick (120 seconds
                by default, a commissioner sets it); a clock that runs out skips the pick; pay is by round, the last round
                $750,000 and each round above it one $250,000 step (CG.draftRoundSalary); the commissioner pauses, resets the
                clock, skips, reverses a pick, picks for a club or concludes the draft.
     Rule S2.3  the season's rounds (the board's own; thirteen for Season 2 since v5.34, ten before), the Owner and GM seated before the night; the AGM is nominated only after the
                draft, from the club's own roster (commissioner, 2026-11-23); every selection a club never used is replaced
                after the draft by a random registered player who fits, at $750,000 (RULED 2026-11-23), and a pick with no
                fill that fits lapses.
     Rule S2.4  the season's roster limit for the whole season (fifteen since v5.34), and the database refuses a pick that
                would leave a club unable to reach the minimums inside it (draft_fits; 6 F / 4 D / 1 G since v5.43, 2026-12-12; 2 G under v5.34).
     Rule S2.5  everyone not drafted joins the league-wide training camp pool. */
(function () {
  "use strict";
  var S2 = window.S2;
  var LEAGUE = S2._league;
  var M = LEAGUE.M, about = LEAGUE.about, arrow = LEAGUE.arrow,
    cal = LEAGUE.cal, cap = LEAGUE.cap, cr = LEAGUE.cr, esc = LEAGUE.esc, fact = LEAGUE.fact, fail = LEAGUE.fail,
    hero = LEAGUE.hero, inkBand = LEAGUE.inkBand, intoRow = LEAGUE.intoRow, list = LEAGUE.list,
    ord = LEAGUE.ord, paras = LEAGUE.paras, plural = LEAGUE.plural, rule = LEAGUE.rule, searchBox = LEAGUE.searchBox,
    secHead = LEAGUE.secHead, swap = LEAGUE.swap, teamName = LEAGUE.teamName, utabs = LEAGUE.utabs, word = LEAGUE.word;

  /* the room's state, rebuilt from S2.M on every paint (drFromLive); the database holds the draft, so nothing is carried */
  var DR = null, DR_IV = 0;
  var DR_SECS = [15, 30, 60, 120];
  var DR_UNIT = { F: ["forward", "forwards"], D: ["defenseman", "defensemen"], G: ["goaltender", "goaltenders"] };
  /* v5.47: the pool filters by position, in rink order (M.POS, the mirror of CG.POS_RANK), no longer by group. Each tab is
     the position's code with its full name (M.posName) as its title, as the camp page writes <abbr title="Left Wing">LW</abbr>:
     the house abbreviation popup reads it (one-letter C and G too) and a screen reader says it. Built when the room draws, from
     the model's own list. Commissioner, 2026-12-12: "The draft room sorter shows position groups. Can you make it per
     position? but keep it clean and match the style of the site design?" */
  function drPosTabs() { return [["all", "All"]].concat(M.POS.map(function (p) { return [p, p, M.posName(p)]; })); }
  var DR_STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
  /* the rounds are the board's (draft_pick_salary sizes the pay scale from the board that exists) */
  function drRounds() { return DR.rounds; }
  function drPay(round) { return 750000 + (drRounds() - round) * 250000; }
  function drTaken() { var t = {}; DR.picks.forEach(function (k) { if (k.pid) t[k.pid] = k.club; }); return t; }
  function drOn() { return DR.status === "done" ? null : DR.picks[DR.cur] || null; }
  /* v5.38 (commissioner, 2026-12-12, on the club card naming the Islanders before the draft began): "Do not show they are
     on the clock unless the countdown has started. If it is paused, show the label as "Paused" or if we have not started
     the draft, show the label of "Waiting for Draft" or something." drOn() still names the pick the draft starts or
     resumes at (its .now highlight marks it), but only a running clock says On the clock: one word per state for every
     label that names that pick (the head, the board, the rounds, the followed club). short: the board cell clamps to two
     lines (.lg-dr-ct), so it says Waiting; any other state reads as not started, never as a running clock */
  function drOnWord(short) { return DR.status === "live" ? "On the clock" : DR.status === "paused" ? "Paused" : short ? "Waiting" : "Waiting for the draft"; }
  function drOnChip() { return '<span class="chip' + (DR.status === "live" ? " live" : DR.status === "paused" ? " warn" : "") + '">' + drOnWord() + "</span>"; }
  function drLast() { return drLastLive(); }
  /* the club this reader drafts for: the club whose seat they hold (S2.session), and nobody else */
  function drMine() { return drMeLive().mine; }
  function drShown() { return drMine() || (DR.watch && M.team(DR.watch) ? DR.watch : DR.order[0] || (M.clubsNow[0] || {}).code); }
  /* the season's rules, read each time (S2.buildModel refills S2.M in place, so a copy taken at load would go stale) */
  function drMin() { return M.RULES.s2.min; }
  function drLimit() { return drRow().roster_max || M.RULES.s2.limit; }
  function drNeed(c) { var o = { total: 0 }, mn = drMin(); ["F", "D", "G"].forEach(function (g) { o[g] = Math.max(0, mn[g] - c[g]); o.total += o[g]; }); return o; }
  function drNeedText(n) {
    return list(["F", "D", "G"].filter(function (g) { return n[g]; }).map(function (g) { return n[g] === 1 ? (g === "G" ? "a goaltender" : "one more " + DR_UNIT[g][0]) : n[g] + " " + DR_UNIT[g][1]; }));
  }
  function drWhen() { var d = cal(drSeasonNo(), "draft_at");   /* v5.25: the room's own season */ return d ? M.etLong(d.at) + " at " + d.time + " ET" : "on draft night"; }

  /* ---------- the clock: one interval while the room is on screen ---------- */
  function drArm() { if (!DR_IV) DR_IV = setInterval(drTickLive, 100); }
  function drStop() { clearInterval(DR_IV); DR_IV = 0; }
  function drClock() {
    var el = document.getElementById("drClock"), bar = document.getElementById("drBar"); if (!el) return;
    var ms = DR.status === "live" ? Math.max(0, DR.endsAt - Date.now()) : DR.status === "paused" ? DR.left : DR.secs * 1000;
    var s = Math.ceil(ms / 1000), t = Math.floor(s / 60) + ":" + ("0" + s % 60).slice(-2);
    if (el.textContent !== t) el.textContent = t;
    if (bar) bar.style.transform = "scaleX(" + Math.max(0, Math.min(1, ms / (DR.secs * 1000))).toFixed(3) + ")";
    var k = drOn(); el.classList.toggle("low", DR.status === "live" && ms <= 10000 && !!k && k.club === drMine());
  }
  /* a board cell shows its round below and points to the pick */
  function drCell(n) {
    var k = DR.picks.filter(function (x) { return x.n === n; })[0], cur = drOn(); if (!k) return;
    DR.view = k.round; DR.follow = !!cur && cur.round === k.round;
    var h = document.getElementById("drRoundHost"); if (h) h.innerHTML = drRoundHtml();
    var li = document.getElementById("drp" + n); if (!li) return;
    li.scrollIntoView({ block: "center", behavior: S2.reduce.matches ? "auto" : "smooth" });
    if (li.animate) li.animate([{ backgroundColor: "var(--accent-soft)" }, { backgroundColor: "transparent" }], { duration: 1400, easing: "ease-out" });
  }
  function drRound(v) {
    var cur = drOn();
    if (v === "live") { DR.follow = true; if (cur) DR.view = cur.round; }
    else { DR.view = +v; DR.follow = !!cur && cur.round === DR.view; }
    var h = document.getElementById("drRoundHost"); if (h) h.innerHTML = drRoundHtml();
    var b = h && h.querySelector('[data-round="' + (v === "live" ? DR.view : v) + '"]'); if (b) { b.focus({ preventScroll: true }); intoRow(b); }
  }

  /* ---------- the room's widgets, each repainted in place (never the page) ---------- */
  function drNowHtml() {
    var k = drOn(), st = DR.status, mine = drMine(), last = drLast(), head;
    if (st === "done") {
      var open = DR.picks.filter(function (x) { return !x.pid; }).length, made = DR.picks.length - open;
      head = '<div class="lg-dr-who"><span class="kicker">Complete</span><p class="d-1 lg-dr-club" id="drHead" tabindex="-1">The draft is over</p>' +
        '<p class="lg-dr-meta">' + esc(plural(made, "selection", "selections") + " made." + (open ? (open === 1 ? " The skipped pick is" : " Each of the " + open + " skipped picks is") +
          " filled at random about ten minutes after the draft, at $750K, by an undrafted player who keeps the club able to reach the minimums. A pick with no such player lapses (Rule S2.3)." : "") +
          " Players not drafted join the league-wide training camp pool (Rule S2.5).") + "</p></div>";
    } else if (!k) {
      /* between a pick and the state that names the next one (or a board whose current pick is not on it): the room says
         so instead of guessing; the next state or the reconcile read settles it */
      head = '<div class="lg-dr-who"><span class="kicker">' + (st === "paused" ? "Paused" : "Live") + '</span><p class="d-1 lg-dr-club" id="drHead" tabindex="-1">Moving to the next pick</p></div>';
    } else {
      var you = k.club === mine;
      head = '<div class="lg-dr-who"><span class="kicker">' + (st === "live" ? (you ? "You are on the clock" : "On the clock") : drOnWord()) + "</span>" +
        '<div class="lg-dr-team">' + cr(k.club, "lg") + '<p class="d-1 lg-dr-club" id="drHead" tabindex="-1">' + esc(M.team(k.club).name) + "</p></div>" +
        '<p class="lg-dr-meta">' + esc((st === "idle" ? "First pick when the draft starts: round " : "Round ") + k.round + ", pick " + k.slot + ", " + ord(k.n) + " overall. The pick pays " + M.money(drPay(k.round)) + ".") + "</p></div>" +
        '<div class="lg-dr-clockbox' + (you ? " you" : "") + '"><span class="d-num lg-dr-clock" id="drClock"' + (st === "live" ? ' role="timer" aria-label="Time left on the clock"' : st === "paused" ? ' role="timer" aria-label="Time left, paused"' : "") + '>0:00</span><span class="lg-dr-bar" aria-hidden="true"><i id="drBar"></i></span>' +
        '<span class="lg-dr-secl">' + DR.secs + " seconds a pick</span></div>";
    }
    var lp = last && last.pid && M.player(last.pid);
    var lastLine = last ? '<p class="lg-dr-last"><span class="kicker">Last pick</span><span>' + (lp ? '<a href="' + esc(lp.href) + '">' + esc(lp.tag) + "</a>, " + esc(lp.posName || lp.pos || drPosName(last.pid)) + ", to the " + esc(teamName(last.club)) + " (" + ord(last.n) + " overall)" :
      "The " + esc(teamName(last.club)) + " pick (" + ord(last.n) + " overall) was skipped") + "</span></p>" : "";
    return '<div class="lg-dr-now">' + head + "</div>" + lastLine + drSyncLine() + drActsLive();
  }
  function drMineHtml() { return drMineHtmlLive(); }
  function drBoardHtml() { return drBoardHtmlLive(); }
  function drPoolCount() { return drPoolCountLive(); }
  function drPoolHtml() { return drPoolHtmlLive(); }
  /* the board: clubs across in the drawn order, rounds down, so the snake reads in the pick numbers */
  function drGridHtml() {
    var mine = drMine(), cur = drOn(), html = '<span class="lg-dr-gh lg-dr-g0" aria-hidden="true"></span>';
    DR.order.forEach(function (c) { html += '<span class="lg-dr-gh' + (c === mine ? " me" : "") + '" title="' + esc(teamName(c)) + '">' + cr(c) + '<span class="lg-dr-gc">' + esc(c) + "</span></span>"; });
    for (var r = 1; r <= drRounds(); r++) {
      html += '<span class="lg-dr-gr num" aria-hidden="true">R' + r + "</span>";
      DR.order.forEach(function (c) {
        /* the cell is the pick of the club across, its original owner (orig), so a pick traded away keeps its column and
           names the club that holds it now (draft_make_pick follows current_team_id) */
        var k = DR.picks.filter(function (x) { return x.round === r && (x.orig || x.club) === c; })[0];
        if (!k) { html += '<span class="lg-dr-cell" aria-hidden="true"></span>'; return; }
        var p = k.pid && M.player(k.pid), u = p && drUnitOf(k.pid);
        var state = p ? "made u-" + u : k.skipped ? "skip" : k === cur ? "now" : "";
        var via = k.club !== c ? ", held by the " + teamName(k.club) : "";
        var label = ord(k.n) + " overall, round " + r + ", " + teamName(c) + via + ": " + (p ? p.tag + ", " + (p.posName || p.pos || drPosName(k.pid)) : k.skipped ? "skipped" : k === cur ? drOnWord().toLowerCase() : "still to come");
        html += '<button type="button" class="lg-dr-cell ' + state + (k.club === mine ? " me" : "") + '" data-cell="' + k.n + '" data-key="g-' + k.n + '" aria-label="' + esc(label) + '">' +
          '<span class="lg-dr-cn num">' + k.n + '</span><span class="lg-dr-ct">' + (p ? esc(p.tag) : k.skipped ? "Skipped" : k === cur ? drOnWord(true) : "") + '</span><span class="lg-dr-cu">' + (p ? u : "") + "</span></button>";
      });
    }
    return '<div class="lg-dr-grid" role="group" aria-label="Draft board: clubs in the drawn order, one row a round">' + html + "</div>";
  }
  function drRoundHtml() {
    var cur = drOn(), live = cur ? cur.round : null, chips = [], run = DR.status === "live" || DR.status === "paused";
    if (DR.follow && live) DR.view = live;
    for (var r = 1; r <= drRounds(); r++) chips.push('<button type="button" class="lg-dr-rt" data-round="' + r + '" data-key="r-' + r + '" aria-pressed="' + (r === DR.view) + '">Round ' + r + (r === live && run ? '<i class="lg-dr-dot' + (DR.status === "paused" ? " paused" : "") + '" aria-hidden="true"></i><span class="sr">, ' + drOnWord().toLowerCase() + "</span>" : "") + "</button>");
    if (live && run && !DR.follow) chips.push('<button type="button" class="lg-dr-rt live" data-round="live" data-key="r-live">Follow the clock</button>');
    var picks = DR.picks.filter(function (x) { return x.round === DR.view; });
    return '<div class="lg-hscroll"><div class="lg-dr-rtabs" role="group" aria-label="Round">' + chips.join("") + "</div></div>" +
      '<p class="lg-dr-rh">' + esc("Round " + DR.view + " pays " + M.money(drPay(DR.view)) + " a pick and runs " + (DR.view % 2 || !DR.snake ? "in the drawn order." : "in reverse order.")) + "</p>" +
      '<ol class="lg-dr-rl">' + picks.map(function (k) {
        var p = k.pid && M.player(k.pid);
        var what = p ? '<a href="' + esc(p.href) + '">' + esc(p.tag) + '</a><span class="lg-dr-rs">' + esc(p.posName || p.pos || drPosName(k.pid)) + "</span>" :
          k.skipped ? '<span class="lg-dr-rs">Skipped, filled at random after the draft</span>' : k === cur ? drOnChip() : "";
        var from = k.orig && k.orig !== k.club ? ", from the " + teamName(k.orig) : "";
        return '<li id="drp' + k.n + '" class="' + (k === cur ? "now" : "") + (k.club === drMine() ? " me" : "") + '"><span class="lg-dr-on d-num">' + k.n + "</span>" + cr(k.club) +
          '<span class="lg-dr-rb"><span class="lg-dr-rc">' + esc(M.team(k.club).name) + '</span><span class="lg-dr-rs">' + esc("Pick " + k.slot + from) + "</span></span>" + '<span class="lg-dr-rw">' + what + "</span></li>";
      }).join("") + "</ol>";
  }
  function drPaint() {
    var room = document.getElementById("drRoom"); if (!room) return;
    /* QA motion 4 (2026-11-25): the pick on the clock before this paint, so the pick that just landed can be marked once
       the hosts are drawn again (below). None on the first paint */
    var was = DR && DR.picks && DR.picks.length && DR.status !== "done" ? (drOn() || {}).n || null : null;
    DR = drFromLive(DR);
    drBoardKeep();
    /* a board that appears (generated) or goes (regenerated to nothing) changes the room's shape: the room's body is drawn
       again in place and its fields bound again, never the page (the router) */
    /* v6.13 (mirror-draft-3): the room has a search before the order is drawn now, so a reader may be typing in it when the
       order lands. The redraw goes through the house keeper (S2.keepFocus), which puts focus and the caret back */
    if (!!DR.picks.length !== !!document.getElementById("drNow")) S2.keepFocus(function () { room.innerHTML = drRoomInner(); drBindParts(room); }, room);
    drOnClockToast();
    if (DR.status !== "done" && DR.picks.length) drArm();
    var act = document.activeElement, key = act && room.contains(act) ? act.getAttribute("data-key") : null, had = act && room.contains(act);
    [["drNow", drNowHtml], ["drMineHost", drMineHtml], ["drBoardHost", drBoardHtml], ["drPoolList", drPoolHtml], ["drPoolCount", drPoolCount], ["drGrid", drGridHtml], ["drRoundHost", drRoundHtml]].forEach(function (x) {
      var h = document.getElementById(x[0]); if (h) h.innerHTML = x[1]();
    });
    drClock();
    drFlash(was);
    /* focus stays on the control that was pressed; if that control is gone (the player was drafted), it goes to the clock.
       A field the repaint did not touch (the search, the club to follow) keeps its focus: a pick that lands while the
       reader types never takes the field from them (picks arrive from other clubs at any moment) */
    if (had && !act.isConnected) {
      var n = key && room.querySelector('[data-key="' + key + '"]');
      /* v5.54: a move button drawn disabled (its row is now first or last) cannot take focus, which fell to the page: the
         row's other move button takes it. Any other disabled control hands it to the clock, never to a Draft button */
      if (n && n.disabled) n = n.getAttribute("data-mv") ? n.parentNode.querySelector("button:not([disabled])") : null;
      (n || document.getElementById("drHead") || room).focus({ preventScroll: true });
    }
  }
  /* QA motion 4 (2026-11-25): a pick that lands from Realtime (draft_picks or draft_state) is marked where the eye is, its
     board cell and its row in the round list, with the bid room's 900 ms accent fade (bidding.js) and the same fill as a
     cell the reader opens (drCell). Color only, so Reduce Motion keeps it. Only the pick that was on the clock, and only
     when the clock moved one pick (or the draft ended on it): a jump of several picks is a catch-up, not a pick landing */
  function drFlash(was) {
    if (!was) return;
    var k = DR.picks.filter(function (x) { return x.n === was; })[0]; if (!k || !(k.pid || k.skipped)) return;
    var cur = drOn(), last = DR.picks.reduce(function (m, x) { return Math.max(m, x.n); }, 0);
    if (cur ? cur.n !== was + 1 : !(DR.status === "done" && was === last)) return;
    [document.getElementById("drp" + was), document.querySelector('#drRoom [data-cell="' + was + '"]')].forEach(function (el) {
      if (el && el.animate) el.animate([{ backgroundColor: "var(--accent-soft)" }, { backgroundColor: "transparent" }], { duration: 900, easing: "ease-out" });
    });
  }
  function drBind(root) {
    var room = S2.$("#drRoom", root); if (!room) return;
    room.addEventListener("click", function (e) {
      /* v5.24: a name in the pool or on the board opens its card over the room; a new tab or window still follows the link */
      var pk = e.target.closest("[data-peek]");
      if (pk) { if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); drPeek(pk.dataset.peek); return; }
      var b = e.target.closest("[data-dr], [data-draft], [data-star], [data-mv], [data-cell], [data-round], [data-sec]"); if (!b) return;
      if (b.dataset.dr) drActLive(b.dataset.dr);
      else if (b.dataset.mv) drMoveLive(b.dataset.pid, b.dataset.mv);
      else if (b.dataset.draft) drTryLive(b.dataset.draft);
      else if (b.dataset.star) drStarLive(b.dataset.star);
      else if (b.dataset.cell) drCell(+b.dataset.cell);
      else if (b.dataset.round) drRound(b.dataset.round);
      else if (b.dataset.sec) drSecsLive(+b.dataset.sec);
    });
    drBindParts(room);
    drClock();
    drEnterLive();
  }
  /* the room's own fields (the search, the position tabs, the club to follow), bound again whenever the room's body is
     drawn again; the clicks are the room's, bound once above */
  function drBindParts(room) {
    var q = S2.$("#drQ", room), list = S2.$("#drPoolList", room), count = S2.$("#drPoolCount", room);
    /* v5.39: a search, a position group (a position since v5.47) or another club to follow is a new list, so its box opens at its top (S2.sbox.top);
       a pick, a star or the pulse keeps the reader's place */
    if (q) q.addEventListener("input", function () { DR.q = q.value; list.innerHTML = drPoolHtml(); count.innerHTML = drPoolCount(); S2.sbox.top(list); });
    var seg = S2.$("#drPos", room);
    if (seg) S2.segmented(seg, function (v, b) { DR.pos = v; intoRow(b); swap(list, drPoolHtml(), true); count.innerHTML = drPoolCount(); S2.sbox.top(list); });
    var sel = S2.$("#drClubSel", room);
    if (sel) sel.addEventListener("change", function () { DR.watch = sel.value; drPaint(); S2.sbox.top(S2.$("#drMineHost [data-sbox]", room)); });
  }

  /* =====================================================================================================
     THE LIVE ROOM (v5.00 swap, stream g4, 2026-11-24). The Season 2 draft runs here when the switch lands before
     Saturday, December 12. The current site's room is the reference for every action and every database call
     (src/live/part_live.js CG.ROUTES.draft, CG.hubDraftLive, CG.admDraftLive, CG.draftMinFit, CG.subscribeDraft):
       reads    S2.M.draft {state, picks} from s2_league (draft_state and draft_picks of the season on screen), the
                season's sign-ups (registration_pool), its rosters and the season row; the club's private board from
                draft_boards (RLS: the club's management and the league office), which s2_league does not carry.
       writes   every door through S2.write, nothing shown as done before the database answers: draft_make_pick (the
                club's own pick while live; a commissioner or the draft department for the club on the clock, paused
                too), start_draft, draft_conclude, draft_reverse_pick and generate_draft_board (commissioners only),
                draft_pause, draft_resume, draft_skip_pick and draft_reset_clock (a commissioner or the draft department;
                after the staffing flip, has_department('draft') is a commissioner or the seated Draft and Bidding
                manager), save_draft_board (the club's management, Owner approval through mgmt_gate) and
                draft_auto_advance (any signed-in member; only front offices, staff and commissioners call it).
       live     the Realtime channel "draft-live" on draft_state and draft_picks: the payload is applied to S2.M.draft at
                once and the room repaints in place; a jittered draft-only re-read through S2.reread, the one re-read
                (js/live.js; 1.5 to 9 s, front offices, staff and commissioners) covers a partial event; a safety re-read every 45 s (90 s for everyone else), never from
                a hidden tab, covers a socket that died quietly, and the channel is joined again on the next tick. Memory
                draft-night-api-stall-2026-09-19: that night 25 tabs stalled the API, so nothing here re-reads per pick
                for spectators, and when the draft completes every open room re-reads once, spread over two minutes.
     The rules the room mirrors (the database is the gate; the room only explains): Rule 2.8 (the order, the clock, a
     skipped pick, pay by round, the commissioner's controls), Rule S2.3 (the season's rounds; a skipped pick filled at
     random after the draft at $750K, or lapsing) and Rule S2.4 (the season's limit; the minimums, 6 F / 4 D / 1 G since
     v5.43 (2 G under v5.34), reachable after every pick,
     draft_fits with roster_min_gap and _undrafted_left, D-SUPPLY 2026-11-23).
     ===================================================================================================== */
  /* knobs the room's suite turns down (tools/ui/draftroom.test.cjs); the numbers are the current site's (v2.71) */
  var DRL = S2._draftRoom = { reconcile: [1500, 9000], beat: [45000, 90000], done: 120000, boardSave: 1200, refire: 15000, resub: 5000 };
  var SYNC = { ch: null, ok: false, tried: false, none: false, subAt: 0, beatAt: 0, beating: false, recon: 0, doneT: 0, told: null, enterAt: 0 };
  var ADV = { busy: false, fails: 0, after: 0, fired: 0, jit: Math.floor(Math.random() * 1500) };
  /* the board's save line (v5.54): t the wait before a save goes, pending the edit still to send, inflight a save on its
     way, base the board as the league last gave it (a read, or an applied save's answer), which every save sends as
     p_known; gen counts the club's edits, so a read sent before one is known to be stale when it lands; taken the drafted
     players at the last paint; reread a read owed once the saves settle */
  var BOARD = { t: 0, pending: null, inflight: false, base: null, gen: 0, taken: null, reread: false, by: null };   /* by: drBoardSave */
  var DR_SEAT = { Owner: "Owner", GM: "General Manager", AGM: "Assistant General Manager" };
  function drSess() { return S2.session || {}; }
  function drCodeOf(id) { var t = M.teamById(id); return t ? t.code : null; }   /* v5.11: every club, by id */
  /* who is reading, from the session (display hints only: the database decides every write). mine: the club whose
     seat they hold; runs: who may run the clock, skip and pick for the club on the clock, which is the database's own
     answer (DEPT below) or a commissioner; priv: a front office, staff or a commissioner, the browsers that advance an
     expired clock and reconcile within seconds (v2.71) */
  function drMeLive() {
    var s = drSess(), mine = s.seat ? s.teamCode || drCodeOf(s.teamId) : null;
    return { mine: mine && M.team(mine) ? mine : null, commish: !!s.isCommissioner, runs: !!s.isCommissioner || drDeptOk(), manager: (s.committees || []).indexOf("draft") >= 0,
      signedIn: !!s.user, priv: !!s.user && (!!s.seat || !!s.isStaff || !!s.isCommissioner) };
  }
  /* the draft key, asked of the database once per signed-in staffer (coordinator, 2026-11-24: mirror the gate, never guess
     it). draft_pause, draft_resume, draft_skip_pick, draft_reset_clock and a pick for the club on the clock allow
     is_commissioner() or has_department('draft'): before the staffing flip that is staff in the draft department, after
     it the seated Draft and Bidding manager (profile_has_department), and ordinary staff stay refused either way. So the
     room shows those controls exactly when has_department answers true (granted to authenticated, STABLE, a read), and
     needs no change when the flip lands. A commissioner is never asked; a failed answer is said, never read as no */
  var DEPT = { uid: null, ok: null, err: null, asking: false };
  function drDeptUid() { var s = drSess(); return s.user && !s.isCommissioner && (s.isStaff || (s.committees || []).length) ? s.user.id || s.profileId || "me" : null; }
  function drDeptOk() { var u = drDeptUid(); return !!u && DEPT.uid === u && DEPT.ok === true; }
  function drDeptAsk() {
    var u = drDeptUid(); if (!u || (DEPT.uid === u && (DEPT.asking || DEPT.ok !== null))) return;
    var sb = S2.ensureSb && S2.ensureSb();
    DEPT.uid = u; DEPT.ok = null; DEPT.err = null;
    if (!sb) { DEPT.err = "the league could not be reached"; drPaint(); return; }
    DEPT.asking = true;
    Promise.resolve(sb.rpc("has_department", { p_key: "draft" })).then(function (r) {
      if (r && r.error) throw r.error;
      DEPT.ok = !!(r && r.data === true);
    }).then(null, function (e) { DEPT.ok = null; DEPT.err = drErr(e); console.error("draft room: has_department('draft') could not be read", e); })
      .then(function () { DEPT.asking = false; drPaint(); });
  }
  /* v5.37 (commissioner, 2026-12-12: asked "Do you rule that every club's management and league staff may see a pool
     player's console name through a ChelHead link, so I can build it before tonight's draft?", answered "Yes, build it"):
     the player card links a pool player's EASHL stats on ChelHead. ChelHead looks players up by the console name EA
     reports, which Rule 1.1 keeps from the public, so the room never selects it: public.draft_pool_console_names(p_season)
     is the one door (sql/2026-12-12-draft-chelhead-v537.sql). The database decides who may read (a commissioner, staff, or
     the Owner, GM or AGM of a club of the season) and answers for the pool only; the room asks once per signed-in front
     office, staffer or commissioner and season, and a failed answer is said on the card and logged, never read as "no
     console name".
     shortcut: read once per page load, so a player whose pick is reversed after the read has no link until a reload; read
     again on a reversal if clubs ask for it */
  var CON = { key: null, map: null, err: null, asking: false };
  function drConKey() { var s = drSess(), n = drSeasonNo(); return s.user && (s.seat || s.isStaff || s.isCommissioner) && n ? (s.user.id || s.profileId || "me") + ":" + n : null; }
  function drConAsk() {
    var k = drConKey(); if (!k || (CON.key === k && (CON.asking || CON.map || CON.err))) return;
    var sb = S2.ensureSb && S2.ensureSb();
    CON.key = k; CON.map = null; CON.err = null;
    if (!sb) { CON.err = "the league could not be reached"; drPkRelink(); return; }
    CON.asking = true;
    Promise.resolve(sb.rpc("draft_pool_console_names", { p_season: drSeasonNo() })).then(function (r) {
      if (r && r.error) throw r.error;
      var m = {}; ((r && r.data) || []).forEach(function (x) { m[x.profile_id] = x.console_name; });
      CON.map = m;
    }).then(null, function (e) { CON.map = null; CON.err = drErr(e); console.error("draft room: draft_pool_console_names could not be read", e); })
      .then(function () { CON.asking = false; drPkRelink(); });
  }
  function drSeasonNo() { var st = M.draft && M.draft.state; return (st && st.season_number) || (M.view && M.view.season) || null; }
  function drRow() { var s = M.control && M.control.season(DR && DR.season || drSeasonNo()); return (s && s.settings) || {}; }
  /* the room's state from the league's records; what the reader chose (search, tab, round, the club followed, the board,
     the seconds a commissioner will start with, writes in flight) is kept from the room before */
  function drFromLive(prev) {
    prev = prev || {};
    var D = M.draft || {}, st = D.state || null, codeOf = {}, sign = {};
    M.allTeams.forEach(function (t) { if (t.id) codeOf[t.id] = t.code; });
    (M.signups || []).forEach(function (r) { sign[r.pid] = r; });
    var rows = (D.picks || []).filter(function (r) { return r.overall_pick != null; }).slice().sort(function (a, b) { return a.overall_pick - b.overall_pick; });
    var slot = {}, rounds = 0;
    var picks = rows.map(function (r) {
      slot[r.round] = (slot[r.round] || 0) + 1; rounds = Math.max(rounds, r.round);
      /* the id first: a pick traded during the draft changes current_team_id, and the realtime row carries ids only */
      return { id: r.id, n: r.overall_pick, round: r.round, slot: slot[r.round], club: codeOf[r.current_team_id] || r.current_team || null,
        orig: codeOf[r.original_team_id] || r.original_team || null, pid: r.used ? r.player_id : null, skipped: !!r.skipped && !r.used, at: r.picked_at || null, by: null, forced: false };
    });
    var order = []; picks.forEach(function (k) { if (k.round === 1 && order.indexOf(k.orig) < 0) order.push(k.orig); });
    /* the board snakes when round two opens with the club that closed round one (generate_draft_board, format_rules
       draft_snake); read from the picks, so the room never disagrees with the board it shows */
    var r1 = picks.filter(function (k) { return k.round === 1; }), r2 = picks.filter(function (k) { return k.round === 2; });
    /* v5.22 (commissioner, 2026-12-10: "make sure the draft is Snake format"): with no board built yet there is nothing to
       read, so the room states the season's format rule (S2.CG.FORMAT_RULES, the mirror of public.format_rules, whose
       draft_snake generate_draft_board builds from); it said "the same every round" until the board was generated */
    var srow = ((M.control && M.control.season(st ? st.season_number : drSeasonNo())) || {}).settings || {};
    var snake = r2.length ? r1.length > 1 && r2[0].orig === r1[r1.length - 1].orig : !!S2.CG.FORMAT_RULES[srow.format === "full" ? "full" : "basic"].draft_snake;
    var status = !st || st.status === "setup" ? "idle" : st.status === "complete" ? "done" : st.status;
    var cur = 0;
    if (status === "live" || status === "paused") { cur = -1; picks.forEach(function (k, i) { if (k.n === st.current_overall) cur = i; }); }
    else if (status === "done") cur = picks.length;
    var secs = status === "idle" ? prev.chosen || (st && st.pick_seconds) || 120 : (st && st.pick_seconds) || 120;
    return { live: true, season: st ? st.season_number : drSeasonNo(), rounds: rounds || drRow().draft_rounds || M.RULES.s2.draftRounds, snake: snake,
      order: order, picks: picks, sign: sign, status: status, cur: cur, secs: secs, chosen: prev.chosen || null,
      endsAt: st && st.clock_ends_at ? Date.parse(st.clock_ends_at) : 0, left: (st && st.paused_remaining != null ? st.paused_remaining : secs) * 1000,
      placed: [], board: prev.board || {}, boardAt: prev.boardAt || 0, boardErr: prev.boardErr || null, busy: prev.busy || {},
      q: prev.q || "", pos: prev.pos || "all", view: prev.view || 1, follow: prev.follow == null ? true : prev.follow,
      watch: prev.watch || null, away: false, fast: false, reserved: null };
  }
  /* a player's position group in the draft: the sign-up's (draft_make_pick and draft_fits read season_registrations) */
  function drUnitOf(pid) { var s = DR.sign[pid], p = M.player(pid); return (s && M.UNIT[s.pos]) || (p && p.unit) || "F"; }
  function drPosName(pid) { var s = DR && DR.sign && DR.sign[pid]; return (s && M.posName(s.pos)) || ""; }
  function drLastLive() {
    return DR.picks.filter(function (k) { return k.pid; }).sort(function (a, b) { return (Date.parse(b.at || "") || 0) - (Date.parse(a.at || "") || 0) || b.n - a.n; })[0] || null;
  }
  /* the club's active roster now (the Owner's and GM's spots among it, Rule 2.6) plus every pick it has made that the
     rosters read has not brought in yet: the realtime pick lands before the roster does (CG.applyPickToRoster) */
  function drClubLive(code) {
    var c = { F: 0, D: 0, G: 0, total: 0, pay: 0, made: 0, next: null, left: 0, unused: 0, fills: 0, roster: [] }, seen = {};
    var r = M.roster(code);
    (r ? r.active : []).forEach(function (p) {
      seen[p.id] = true; c.roster.push(p); if (p.unit) c[p.unit]++; c.total++; c.pay += p.salary || 0;
      if (p.origin === "postdraft_random") c.fills++;
    });
    DR.picks.forEach(function (k, i) {
      if (k.club !== code) return;
      if (k.pid) { c.made++; if (!seen[k.pid]) { seen[k.pid] = true; c[drUnitOf(k.pid)]++; c.total++; c.pay += drPay(k.round); } return; }
      c.unused++;
      if (!k.skipped && DR.status !== "done" && i >= DR.cur) { c.left++; if (!c.next) c.next = k; }
    });
    return c;
  }
  /* the players a club may draft (draft_make_pick): signed up for the season and not declined (registration_pool leaves
     out the banned), on no club's roster, not yet picked, and signed up by the cutoff (is_draft_eligible, basic format:
     signup_deadline_at, else registration_deadline). A late sign-up joins the training camp pool after the draft.
     v5.60 (review of v5.60): late is M.signupLate (js/model.js), the one definition the Staff Desk's Camp list reads too,
     compared to the microsecond as the database does; drCutoff, the room's own copy, compared to the millisecond, so a
     sign-up under a millisecond after the cutoff read as draftable here and as late on the desk */
  function drPoolLive() {
    if (DR._pool) return DR._pool;
    var taken = drTaken(), sn = DR && DR.season || drSeasonNo(), late = 0, held = 0;
    /* v4.77 (ruling 2, commissioner 2026-12-01): a member serving a Discord-conduct suspension from playing keeps their
       sign-up but is held out of the draft until it ends (is_draft_eligible, draft_make_pick); the room leaves them out of
       the pool and says how many (suspension_record.running is suspension_running_at, the database's own test) */
    var barred = {};
    (M.suspensions || []).forEach(function (x) { if (x.running && x.venue === "discord" && (x.scope === "play" || x.scope === "both")) barred[x.profile_id] = true; });
    var list = (M.signups || []).filter(function (s) {
      var p = M.player(s.pid);
      if (s.status === "declined" || taken[s.pid] || (p && p.rostered)) return false;
      if (M.signupLate(s.at, sn) === true) { late++; return false; }
      if (barred[s.pid]) { held++; return false; }
      return true;
    }).map(function (s) { return M.player(s.pid) || { id: s.pid, tag: s.tag, href: "#/player/" + s.pid, lines: {} }; });
    list.sort(function (a, b) { return ((b.ovr || {}).ovr || 0) - ((a.ovr || {}).ovr || 0) || String(a.tag).localeCompare(String(b.tag)); });
    DR._late = late; DR._held = held;
    return (DR._pool = list);
  }
  /* _undrafted_left: is a player of this group still left to draft or to fill a skipped pick with? The pool, less anyone
     who has held a roster spot this season (a tenure) and anyone serving a suspension.
     shortcut: "serving a suspension" reads suspension_record.running, a mirror of is_suspended; the database decides,
     and revisit if a refused pick ever disagrees with this */
  function drSupply(g, except) {
    var susp = {}; (M.suspensions || []).forEach(function (x) { if (x.running) susp[x.profile_id] = true; });
    return drPoolLive().some(function (p) { return p.id !== except && drUnitOf(p.id) === g && !susp[p.id] && !(p.tenures || []).length; });
  }
  /* draft_fits for a market season (Rule S2.4), the same question in the same order: null when the pick fits, else the
     shortfall in words. After the pick the club must still reach the minimums (M.RULES.s2.min) with the spots and the picks it has
     left (its unused picks, less the fills already made for them, less this one); a pick in a short group always fits,
     and a group nobody is left to draft never blocks another (D-SUPPLY). The room never refuses on this: the pick goes to
     the database, which is the gate, and its own words come back if it refuses */
  function drFitsLive(code, pid) {
    var c = drClubLive(code), g = drUnitOf(pid), before = drNeed(c);
    var after = { F: c.F, D: c.D, G: c.G }; after[g]++;
    var open = drLimit() - (c.total + 1);
    if (open < 0) return "The " + teamName(code) + " roster is full (" + drLimit() + " players, management included).";
    var gap = drNeed(after);
    if (gap.total < before.total) return null;
    var need = { F: 0, D: 0, G: 0 }, short = 0;
    ["F", "D", "G"].forEach(function (x) { if (gap[x] && drSupply(x, pid)) { need[x] = gap[x]; short += gap[x]; } });
    if (!short) return null;
    var picks = Math.max(0, c.unused - c.fills - 1);
    if (short <= Math.min(open, picks)) return null;
    return "After this pick the " + teamName(code) + " would still need " + drNeedText(need) + " to reach the minimums, with " +
      (picks <= open ? (picks ? plural(picks, "pick", "picks") + " left" : "no picks left") : "only " + plural(open, "roster spot", "roster spots") + " left") + " (Rule S2.4).";
  }

  /* ---------- the live room's widgets ---------- */
  function drSyncLine() {
    if (DR.status === "done" || !DR.picks.length) return "";
    var t = SYNC.none ? "Live updates are off on this page. Reload it to see new picks." :
      SYNC.tried && !SYNC.ok ? "Reconnecting to the live board. Until it is back, the board refreshes itself every " + (drMeLive().priv ? 45 : 90) + " seconds." : "";
    return t ? '<p class="lg-dr-meta" role="status">' + esc(t) + "</p>" : "";
  }
  /* each button names its door's state: a door in flight is disabled until the database answers */
  function drBtn(id, label, cls, small) {
    var busy = !!DR.busy[id];
    return '<button type="button" class="btn ' + (small ? "sm secondary" : "site" + (cls ? " " + cls : "")) + '" data-dr="' + id + '" data-key="' + (small ? "c-" : "a-") + id + '"' + (busy ? " disabled" : "") + ">" + label + "</button>";
  }
  function drActsLive() {
    var me = drMeLive(), st = DR.status, b = [];
    if (st === "idle" && me.commish) b.push(drBtn("start", "Start the draft"));
    if (st === "live" && me.runs) b.push(drBtn("pause", "Pause", "outline"));
    if (st === "paused" && me.runs) b.push(drBtn("resume", "Resume"));
    var said = drDeptUid() && DEPT.err ? '<p class="lg-dr-meta" role="status">' + esc("Whether you may run the room could not be checked (" + DEPT.err + "). Reload the page to try again.") + "</p>" : "";
    return (b.length ? '<div class="lg-dr-acts">' + b.join("") + "</div>" : "") + said + (me.runs ? drCCLive(me) : "");
  }
  /* the controls that mean something now, each shown only to who the database lets use it: the clock and a skip to a
     commissioner or the Draft and Bidding manager, the season-shaping ones (reverse, conclude, redraw) to a
     commissioner (the split CG.admDraftLive keeps). A pick that went (a skip, the clock) cannot be undone: only a pick
     made can be reversed (draft_reverse_pick) */
  function drCCLive(me) {
    var st = DR.status, run = st === "live" || st === "paused", c = [];
    if (run) c.push(drBtn("reset", "Reset the clock", null, true), drBtn("skip", "Skip this pick", null, true));
    if (me.commish && run && drLastLive()) c.push(drBtn("undo", "Reverse the last pick", null, true));
    if (me.commish && run) c.push(drBtn("conclude", "Conclude the draft", null, true));
    if (me.commish && st === "idle" && !DR.picks.some(function (k) { return k.pid; })) c.push(drBtn("redraw", "Redraw the order", null, true));
    var secs = run || (st === "idle" && me.commish);
    if (!c.length && !secs) return "";
    return '<div class="lg-dr-cc" role="group" aria-label="Draft controls"><span class="kicker">' + (me.commish ? "Commissioner" : me.manager ? "Draft and Bidding manager" : "Draft staff") + "</span>" +
      (secs ? '<span class="lg-dr-secs" role="group" aria-label="Seconds per pick">' + DR_SECS.map(function (s) {
        return '<button type="button" class="lg-dr-sec num" data-sec="' + s + '" data-key="s-' + s + '" aria-pressed="' + (s === DR.secs) + '"' + (DR.busy.secs ? " disabled" : "") + ">" + s + "s</button>"; }).join("") + "</span>" : "") +
      c.join("") + "</div>";
  }
  function drMineHtmlLive() {
    var code = drShown(); if (!code || !M.team(code)) return '<p class="lg-dr-note">No club to follow yet.</p>';
    var c = drClubLive(code), n = drNeed(c), cur = drOn(), rows = [], picked = {}, mn = drMin(), lim = drLimit();
    var meter = function (g) {
      var ok = c[g] >= mn[g];
      return '<li class="' + (ok ? "ok" : "") + '"><span class="lg-dr-mk" aria-hidden="true">' + (ok ? S2.ic("check") : "") + '</span><span class="lg-dr-ml">' + cap(DR_UNIT[g][1]) + '</span><span class="num lg-dr-mv">' + c[g] + " of " + mn[g] + "</span></li>";
    };
    DR.picks.forEach(function (k) { if (k.club === code && k.pid) picked[k.pid] = true; });
    /* the club's own players who are not picks of this draft: its seat holders (Rule 2.6), and after the draft the
       players placed at random for its skipped picks (Rule S2.3) */
    c.roster.forEach(function (p) {
      if (picked[p.id]) return;
      var what = p.seat ? DR_SEAT[p.seat] || p.seat : p.origin === "postdraft_random" ? "Placed for a skipped pick" : "On the roster";
      rows.push('<li class="seat"><span class="lg-dr-rr">' + (p.seat ? "Seated" : "Roster") + '</span><span class="lg-dr-rn">' + esc(what) +
        '<span class="lg-dr-rs"><a href="' + esc(p.href) + '">' + esc(p.tag) + "</a>" + esc(p.unit ? ", " + DR_UNIT[p.unit][0] : "") + '</span></span><span class="num lg-dr-rp">' + M.money(p.salary || 0) + "</span></li>");
    });
    DR.picks.forEach(function (k) {
      if (k.club !== code) return;
      var p = k.pid && M.player(k.pid);
      var what = p ? '<a href="' + esc(p.href) + '">' + esc(p.tag) + '</a><span class="lg-dr-rs">' + esc(p.posName || p.pos || drPosName(k.pid)) + "</span>" :
        k.skipped ? '<span class="lg-dr-rs">' + esc(DR.status === "done" ? "Skipped: filled at random after the draft at $750K, or lapses if no player fits" : "Skipped, filled at random after the draft") + "</span>" :
        k === cur ? drOnChip() : '<span class="lg-dr-rs">' + ord(k.n) + " overall" + esc(k.orig !== k.club ? ", from the " + teamName(k.orig) : "") + "</span>";
      rows.push('<li class="' + (p ? "made" : k === cur ? "now" : "") + '"><span class="lg-dr-rr num">R' + k.round + '</span><span class="lg-dr-rn">' + what + '</span><span class="num lg-dr-rp">' +
        (p ? M.money(drPay(k.round)) : '<span class="lg-dr-rs">' + M.money(drPay(k.round)) + "</span>") + "</span></li>");
    });
    /* v6.13 (mirror-draft-3): the club's card shows before the order is drawn, and says so (it read "Every selection made") */
    var status = !DR.picks.length ? "The order is not drawn yet" : DR.status === "done" ? "The draft is over" : c.next ? (c.next === cur ? (DR.status === "live" ? "On the clock now" : DR.status === "paused" ? "Paused, picks next when the draft resumes" : "Waiting for the draft, picks first") : "Next pick: round " + c.next.round + ", pick " + c.next.slot + ", " + ord(c.next.n) + " overall") : "Every selection made";
    return '<div class="lg-dr-mh">' + cr(code, "lg") + '<span><span class="d-3">' + esc(M.team(code).full) + '</span><span class="lg-dr-ms">' + esc(status) + "</span></span></div>" +
      '<p class="lg-dr-sum">' + esc(c.total + " of " + lim + " spots filled, payroll " + M.money(c.pay) + "." + (n.total ? " Still needs " + drNeedText(n) + "." : " The minimums are met.")) + "</p>" +
      '<ul class="lg-dr-need" aria-label="Minimums">' + ["F", "D", "G"].map(meter).join("") + "</ul>" +
      S2.sbox({ key: "drClub", cls: "lg-dr-rbox", label: M.team(code).full + " draft", html: '<ol class="lg-dr-roster">' + rows.join("") + "</ol>" });
  }
  /* the board is the club's own (draft_boards: its management and the league office read it), saved whole by
     save_draft_board, as CG.saveMyBoard does */
  function drBoardHtmlLive() {
    var me = drMeLive(), mine = me.mine;
    if (!mine) return '<p class="lg-dr-note">Each club keeps a private board, a ranked list only its management and the league office see (Rule 2.8).</p>';
    var ids = DR.board[mine], open = DR.status !== "done";
    /* v5.54: a read that fails over a board the room already holds (the read after a reversed pick) keeps that board on
       screen under the note; the note used to replace it */
    var err = DR.boardErr ? '<p class="lg-dr-note" role="alert">' + esc((ids ? "Your board could not be read again: " : "Your board could not be read: ") + DR.boardErr +
      (ids ? ". It shows your board as last read, and reads again when you reopen the room." : ". It reads again when you reopen the room.")) + "</p>" : "";
    if (!ids) return err || '<p class="lg-dr-note">Reading your board.</p>';
    /* v5.54: the draft over, the board keeps what it held and nothing on it can be changed, so it offers no control (the
       remove button was dead after the draft: drStarLive refuses every edit then) */
    if (!ids.length) return err + '<p class="lg-dr-note">' + (open ? "Star players in the pool to rank them here, in the order you add them, then move them up or down. Your club&rsquo;s management shares one board. On the clock, draft from it in one tap. A drafted player leaves every club&rsquo;s board, yours included." : "The draft is complete, and your board is empty.") + "</p>";
    return err + (open ? "" : '<p class="lg-dr-note">The draft is complete. Your board stays as it stood when the draft ended.</p>') +
      S2.sbox({ key: "drBoard", cls: "lg-dr-bbox", label: "Your board", html: '<ol class="lg-dr-bl">' + ids.map(function (pid, i) {
      /* v5.54: a drafted player is never here (drBoardKeep). One rostered another way, a front-office seat, stays struck
         through with no Draft button: they cannot be drafted, and only the club's management takes them off */
      var p = M.player(pid) || { tag: "A player", href: "#/player/" + pid }, gone = !!p.rostered;
      var mv = function (d, off) { return '<button type="button" class="icon-btn lg-dr-' + (d === "up" ? "up" : "dn") + '" data-mv="' + d + '" data-pid="' + pid + '" data-key="' + d + "-" + pid + '"' + (off ? " disabled" : "") + ' aria-label="Move ' + esc(p.tag) + (d === "up" ? " up" : " down") + '">' + S2.ic("chev") + "</button>"; };
      return '<li class="' + (gone ? "gone" : "") + '" data-row="' + esc(pid) + '"><span class="lg-rk num">' + (i + 1) + '</span><span class="lg-dr-bn"><a href="' + esc(p.href) + '" data-peek="' + esc(pid) + '">' + esc(p.tag) + '</a><span class="lg-dr-rs">' + esc(drPosName(pid) || p.pos || "") + (gone ? ", on a roster" : "") + "</span></span>" +
        (gone || !open ? "" : !DR.picks.length ? "" : '<button type="button" class="btn sm" data-draft="' + pid + '" data-key="b-' + pid + '"' + (DR.busy.pick ? " disabled" : "") + ">" + (DR.busy.pick === pid ? "Drafting" : "Draft") + "</button>") +
        (open && ids.length > 1 ? '<span class="lg-dr-mv">' + mv("up", i === 0) + mv("down", i === ids.length - 1) + "</span>" : "") +
        (open ? '<button type="button" class="icon-btn lg-dr-x" data-star="' + pid + '" data-key="x-' + pid + '" aria-label="Remove ' + esc(p.tag) + ' from your board">' + S2.ic("x") + "</button>" : "") + "</li>";
    }).join("") + "</ol>" });
  }
  /* v5.47: a tab matches the position the row shows (drPosName), the player's sign-up position */
  function drPoolRowsLive() {
    var q = DR.q.trim().toLowerCase();
    return drPoolLive().filter(function (p) { return (DR.pos === "all" || (DR.sign[p.id] || {}).pos === DR.pos) && (!q || String(p.tag).toLowerCase().indexOf(q) >= 0); });
  }
  function drPoolCountLive() {
    var rows = drPoolRowsLive(), left = drPoolLive().length, late = DR._late || 0, held = DR._held || 0;
    return esc((DR.status === "done" ? left + " players were not drafted and join the training camp pool (Rule S2.5). " : left + " players are still available. ") +
      (rows.length === left ? "" : rows.length + (rows.length === 1 ? " matches" : " match") + " the filter. ") + (late ? plural(late, "player", "players") + " signed up after the cutoff and " + (late === 1 ? "joins" : "join") + " the training camp pool after the draft. " : "") +
      (held ? plural(held, "player", "players") + " signed up but " + (held === 1 ? "is" : "are") + " held out of the draft while serving a suspension for conduct in the league Discord (Rule 7.7). " : "") +
      "Best rating first.");
  }
  /* who may draft now: the club on the clock while the draft is live, and a commissioner or the Draft and Bidding
     manager for the club on the clock, paused too (draft_make_pick: v3.79, the league office picks while paused) */
  function drForClub(me) {
    var k = drOn(), st = DR.status;
    return k && ((st === "live" && k.club === me.mine) || (me.runs && (st === "live" || st === "paused"))) ? k.club : null;
  }
  function drPoolHtmlLive() {
    var rows = drPoolRowsLive(), me = drMeLive(), done = DR.status === "done", board = me.mine ? DR.board[me.mine] || [] : [];
    /* v6.13 (mirror-draft-3): before the order is drawn the pool is for ranking only. No Draft button, and no warning about
       the minimums (drFitsLive counts the club's picks, and there are none to count yet) */
    var drawn = !!DR.picks.length;
    var forClub = drForClub(me), fitFor = drawn ? forClub || me.mine : null, canDraft = drawn && !done && (me.runs || (!!me.mine && !!drClubLive(me.mine).next));
    if (!rows.length) return '<div class="lg-empty"><p class="d-3">No one matches</p><p>' + (DR.q ? "Nobody available has a gamertag containing “" + esc(DR.q) + "”." : "Nobody at this position is still available.") + " Clear the filter to see everyone.</p></div>";
    /* v5.35: the whole pool shows at once, no Show more paging. Commissioner, 2026-12-12: "remove the 'Show more' buttons so
       the whole list is shown at once" */
    return '<ul class="lg-dr-pool">' + rows.map(function (p) {
      var gp = (M.careerGames || {})[p.id] || 0, on = board.indexOf(p.id) >= 0, why = fitFor && !done ? drFitsLive(fitFor, p.id) : null, busy = DR.busy.pick;
      var text = drPosName(p.id) + ", " + (gp ? plural(gp, "league game", "league games") + " before this season" : "new to the league") + (why ? ", would leave the club short of the minimums" : "");
      return '<li class="lg-dr-pr" data-row="' + esc(p.id) + '"><span class="lg-ovr num' + (p.ovr ? (p.ovr.provisional ? " prov" : "") : " none") + '"' + (p.ovr ? ' title="Rating ' + p.ovr.ovr + (p.ovr.provisional ? ", provisional" : "") + '"' : ' title="No rating yet"') + ">" + (p.ovr ? p.ovr.ovr : "–") + "</span>" +
        '<span class="lg-dr-pb"><a class="lg-dr-pt" href="' + esc(p.href) + '" data-peek="' + esc(p.id) + '">' + esc(p.tag) + '</a><span class="lg-dr-rs">' + esc(text) + "</span></span>" +
        (done ? '<span class="lg-tag">Pool</span>' :
          (me.mine ? '<button type="button" class="icon-btn lg-dr-star" data-star="' + p.id + '" data-key="t-' + p.id + '" aria-pressed="' + on + '" aria-label="' + (on ? "On your board: " : "Add to your board: ") + esc(p.tag) + '">' + DR_STAR + "</button>" : "") +
          (canDraft ? '<button type="button" class="btn sm' + (forClub && !why ? "" : " secondary") + '" data-draft="' + p.id + '" data-key="d-' + p.id + '"' + (why ? ' title="' + esc(why) + '"' : "") + (busy ? " disabled" : "") + ">" + (busy === p.id ? "Drafting" : "Draft") + "</button>" : "")) + "</li>";
    }).join("") + "</ul>";
  }
  /* ---------- the player card (v5.24) ----------
     Commissioner, 2026-12-10: "when clicking on a players name listed in the pool in the draft room, instead of it taking
     you to a different page, can you keep the user on the draft room page and create a pop up of the players stats that
     the user can exit out of quickly? ... Make it look built in, not bolted on." A name in the pool or on the club's board
     opens the house sheet (core.js S2.sheet: on a phone a bottom sheet that tracks the finger and closes on a flick down,
     on a desk the centered card; the X, Escape and a tap outside close it), so the room, its clock and its scroll stay
     where they were. A click that asks for a new tab or window (a modifier key, the middle button) still follows the link.
     The card says only what the league holds, in the order a front office reads it: the CGHL rating (M.ratings, its
     headline position first), the season line (this season's when it has games, else the last complete season's regular
     season, M.priorLines), and the rating categories against the median settled player at that position
     (M.ratingMedian, the profile's own reference). A veteran whose line the archive read did not carry is pointed to their
     page with their games counted, never shown as new. The motion is the house's: the sheet's own entrance, then the ring
     and the bars drawn once by S2.charts.hydrate (Reduce Motion: none) */
  var DR_PK = {
    S: [["gp", "Games"], ["g", "Goals"], ["a", "Assists"], ["p", "Points"], ["pm", "Plus-minus"], ["pim", "Penalty minutes"]],
    G: [["gp", "Games in goal"], ["rec", "Record"], ["sv_pct", "Save percentage"], ["gaa", "Goals against average"], ["so", "Shutouts"]] };
  var DR_PK_ROLE = { S: "Skating", G: "In goal" };
  function drPkTiles(L, role) {
    return '<dl class="lg-pk-line">' + DR_PK[role].map(function (x) {
      var v = x[0] === "rec" ? [L.w, L.l, L.otl].map(function (n) { return S2.fmt(n || 0); }).join("-") : M.display(x[0], L[x[0]]);
      return '<div><dt>' + esc(x[1]) + '</dt><dd class="d-num">' + esc(v) + "</dd></div>";
    }).join("") + "</dl>";
  }
  function drPkSeason(p, pid) {
    var now = p ? p.roles.map(function (r) { return { role: r, line: p.lines[r] }; }) : [];
    var prior = now.length ? [] : M.priorLines(pid).map(function (l) { return { role: l.role, line: l }; });
    var rows = now.length ? now : prior, n = now.length ? M.view.season : M.priorSeason;
    if (!rows.length) {
      var earlier = M.careerEarlier(pid);
      return '<p class="lg-pk-none">' + esc(earlier ? plural(earlier, "league game", "league games") + " in earlier seasons. Their season lines are on their player page." :
        "New to the league: no league games yet, so no season line.") + "</p>";
    }
    var name = S2.seasonName(n) + (now.length ? ", regular season so far" : ", regular season");
    return '<h3 class="lg-pk-h">' + esc(name) + "</h3>" + rows.sort(function (a, b) { return b.line.gp - a.line.gp; }).map(function (x) {
      return (rows.length > 1 ? '<p class="lg-pk-role">' + DR_PK_ROLE[x.role] + "</p>" : "") + drPkTiles(x.line, x.role);
    }).join("");
  }
  function drPkCats(hr) {
    var med = M.ratingMedian(hr.pos);
    var rows = hr.radar.axes.map(function (a, i) {
      var v = hr.radar.values[i], m = med ? med.values[i] : null, d = v != null && m != null ? Math.round(v - m) : null;
      var said = d == null ? "" : d === 0 ? ", even with the median" : ", " + Math.abs(d) + (d > 0 ? " above" : " below") + " the median";
      return '<li><span class="lg-pk-cl">' + esc(a) + '</span><span class="lg-pk-bar" aria-hidden="true"><i class="c-pct" style="--p:' + (hr.radar.a[i] * 100).toFixed(1) + '%"></i></span>' +
        '<b class="num">' + (v == null ? "–" : v) + '</b><span class="lg-pk-d num ' + (d > 0 ? "up" : d < 0 ? "down" : "") + '" aria-hidden="true">' + (d == null ? "" : d === 0 ? "even" : (d > 0 ? "+" : "") + d) + "</span>" +
        '<span class="sr">' + esc(said) + "</span></li>";
    }).join("");
    var many = M.GROUP_MANY[hr.pos] || "players";
    return '<h3 class="lg-pk-h">Rating categories</h3><p class="lg-pk-sub">' + esc(med ? "Each score against the median of the " + plural(med.n, "settled " + many.replace(/s$/, ""), "settled " + many) + "." : "No settled " + many + " to measure against yet.") + "</p>" +
      '<ul class="lg-pk-cats">' + rows + "</ul>";
  }
  function drPkHtml(pid) {
    var p = M.player(pid), rts = M.ratings(pid), hr = rts[0] || null, signed = drPosName(pid);
    var rate = hr ? '<div class="lg-pk-top"><span class="lg-pk-ring" aria-hidden="true">' +
        S2.charts.rings({ size: 88, stroke: 7, rings: [{ value: M.ovrUnit(hr.ovr), color: "currentColor", label: hr.posName, text: String(hr.ovr) }] }) +
        '<span class="lg-pk-n d-num">' + hr.ovr + '</span></span><p class="lg-pk-id"><span class="sr">CGHL rating ' + hr.ovr + ". </span><b aria-hidden=\"true\">CGHL rating</b>" +
        "<span>" + esc(hr.posName + ", " + plural(hr.gp, "game", "games") + (hr.provisional ? ", provisional until " + M.SETTLE_GP + " games" : "")) + "</span>" +
        (signed ? "<span>" + esc("Signed up at " + signed) + "</span>" : "") + "</p></div>" +
        (rts.length > 1 ? '<p class="lg-pk-also">' + esc("Also rated " + list(rts.slice(1).map(function (r) { return r.posName + " " + r.ovr; }))) + ".</p>" : "")
      : '<div class="lg-pk-top"><p class="lg-pk-id"><b>CGHL rating</b><span>Not rated yet: a rating follows a player’s first league games.</span>' + (signed ? "<span>" + esc("Signed up at " + signed) + "</span>" : "") + "</p></div>";
    return '<div class="lg-pk">' + rate + '<section class="lg-pk-sec">' + drPkSeason(p, pid) + "</section>" +
      (hr && hr.radar.axes.length ? '<section class="lg-pk-sec">' + drPkCats(hr) + "</section>" : "") + drPkLinks(pid) + "</div>";
  }
  /* v5.37: ChelHead's player page, by the console name alone: view-player/common-gen5/<name> is the link ChelHead's own
     club rosters use, and works without EA's numeric player id. common-gen5 is the current generation, both consoles
     (Xbox Series X|S and PlayStation 5), the only consoles a sign-up may name */
  var DR_CHELHEAD = "https://chelhead.com/view-player/common-gen5/";
  function drPkLinks(pid) {
    var p = M.player(pid), k = drConKey(), chel = "";
    if (k && CON.key === k && drPoolLive().some(function (x) { return x.id === pid; })) {
      if (CON.err) chel = '<p class="lg-pk-sub" role="status">' + esc("The ChelHead link could not be loaded (" + CON.err + "). Reload the page to try again.") + "</p>";
      else if (CON.map && CON.map[pid]) chel = '<a class="arrow lg-pk-out" href="' + esc(DR_CHELHEAD + encodeURIComponent(CON.map[pid])) + '" target="_blank" rel="noopener noreferrer">' +
        '<span>EASHL stats on ChelHead<i class="sr"> (opens in a new tab)</i></span>' + S2.ic("out") + "</a>";
    }
    return '<div class="lg-pk-links"><a class="arrow lg-pk-go" href="' + esc(p ? p.href : "#/player/" + pid) + '"><span>Full player page</span>' + S2.ic("chev") + "</a>" + chel + "</div>";
  }
  /* the open card, so the ChelHead answer can land in it in place (the links row only: the sheet, its scroll and focus stay) */
  var DR_PK_OPEN = { el: null, pid: null };
  function drPkRelink() {
    var box = DR_PK_OPEN.el && document.body.contains(DR_PK_OPEN.el) && DR_PK_OPEN.el.querySelector(".lg-pk-links");
    /* v5.65: the links row is redrawn under focus (Full player page): kept within the card's sheet (S2.keepFocus, root) */
    if (box) S2.keepFocus(function () { box.outerHTML = drPkLinks(DR_PK_OPEN.pid); }, DR_PK_OPEN.el);
  }
  function drPeek(pid) {
    var p = M.player(pid);
    drConAsk();
    var sh = S2.sheet({ title: p ? p.tag : "Player", label: (p ? p.tag : "Player") + ": rating and stats", html: drPkHtml(pid) });
    sh.el.classList.add("lg-pk-sheet");
    DR_PK_OPEN.el = sh.el; DR_PK_OPEN.pid = pid;
    /* the full page is a different page, so the sheet closes on the press (profile.js openCompare does the same); the
       ChelHead link opens a new tab and leaves the card open */
    sh.el.addEventListener("click", function (e) { if (e.target.closest('a[href^="#/"]')) sh.close(); });
    S2.charts.hydrate(sh.body);
  }
  function drEmptyHtml() {
    var me = drMeLive();
    return '<div class="lg-empty"><p class="d-3">No draft board yet</p><p>' + esc("A commissioner draws the order before the draft, " + drWhen() + ". The board appears here the moment they do, and every pick lands on it live.") + "</p>" +
      (me.commish ? drBtn("redraw", "Draw the order") : "") + "</div>";   /* the pool and each club's own board follow it (drRoomInner, v6.13) */
  }

  /* ---------- the live room's doors: each one waits for the database, says what it did, or says why not ---------- */
  function drErr(e) { return (e && e.message) || "The league did not answer. Try again."; }
  function drWrite(id, rpc, args, ok, o) {
    o = o || {};
    if (DR.busy[id]) return Promise.resolve(null);
    DR.busy[id] = true; drPaint();
    return S2.write(rpc, args, { sections: o.sections || ["draft"], repaint: function () { drPaint(); } })
      .then(function (res) { S2.toast(ok, "ok"); return res; }, function (e) { S2.toast(drErr(e), "err"); return null; })
      .then(function (res) { delete DR.busy[id]; drPaint(); return res; });
  }
  function drAsk(id, o) {
    S2.confirm({ title: o.title, why: o.why, ok: o.ok, danger: !!o.danger, onOk: function () { drWrite(id, o.rpc, o.args, o.done, o); } });
  }
  function drActLive(id) {
    var k = drOn(), sn = DR.season, me = drMeLive();
    if (!sn) { S2.toast("The room does not know which season's draft this is. Reload the page.", "err"); return; }
    if (id === "start") drAsk(id, { title: "Start the draft", ok: "Start the draft", rpc: "start_draft", args: { p_season_number: sn, p_pick_seconds: DR.secs },
      why: ["The first club goes on the clock with " + DR.secs + " seconds, and every club then picks in the drawn order (Rule 2.8). Each club needs its Owner and General Manager seated. The league refuses to start otherwise and names who is missing (Rule S2.3)."],
      done: "The draft is live" });
    else if (id === "pause") drWrite(id, "draft_pause", { p_season_number: sn }, "The draft is paused: the clock is frozen until it resumes");
    else if (id === "resume") drWrite(id, "draft_resume", { p_season_number: sn }, "The draft resumes: the clock is running");
    else if (id === "reset") drWrite(id, "draft_reset_clock", { p_season_number: sn, p_seconds: null }, "The clock is back to " + DR.secs + " seconds");
    else if (id === "skip" && k) drAsk(id, { title: "Skip this pick", ok: "Skip it", danger: true, rpc: "draft_skip_pick", args: { p_season_number: sn },
      why: ["The " + teamName(k.club) + " pick (round " + k.round + ", pick " + k.slot + ") is skipped and cannot be made up, and this cannot be reversed.",
        "Once the draft is over, a random undrafted player who keeps the club able to reach the minimums fills it at $750K. If none fits, the pick lapses (Rule S2.3)."],
      done: "The " + teamName(k.club) + " pick is skipped. A random undrafted player fills it after the draft at $750K (Rule S2.3)" });
    else if (id === "undo") {
      var l = drLastLive(), lp = l && M.player(l.pid); if (!l) return;
      drAsk(id, { title: "Reverse the last pick", ok: "Reverse it", danger: true, rpc: "draft_reverse_pick", args: { p_pick: l.id },
        why: [(lp ? lp.tag : "The player") + " comes off the " + teamName(l.club) + " roster and back into the pool, and the pick (" + ord(l.n) + " overall) reopens. The draft moves back to the first open pick, with a fresh clock if it is running."],
        done: (lp ? lp.tag : "The player") + " is back in the pool, and the " + teamName(l.club) + " pick reopens", sections: ["draft", "rosters"] });
    }
    else if (id === "conclude") drAsk(id, { title: "Conclude the draft", ok: "Conclude it", danger: true, rpc: "draft_conclude", args: { p_season_number: sn },
      why: ["Every pick not yet made is skipped and the draft ends. About ten minutes later each club receives one random undrafted player who fits for each pick it missed, at $750K. A pick with no such player lapses (Rule S2.3). Everyone else joins the training camp pool (Rule S2.5)."],
      done: "The draft is concluded" });
    else if (id === "redraw" && me.commish) {
      var rounds = drRow().draft_rounds || M.RULES.s2.draftRounds;
      drAsk(id, { title: DR.picks.length ? "Redraw the order" : "Draw the order", ok: DR.picks.length ? "Draw again" : "Draw it", rpc: "generate_draft_board",
        args: { p_season_number: sn, p_rounds: rounds, p_style: "random", p_manual: null },
        why: ["The order of all " + M.clubsNow.length + " clubs is drawn at random, " + rounds + " rounds, and every club sees it at once (Rule 2.8)." + (DR.picks.length ? " It replaces the order drawn before. The league refuses once a pick is made or traded." : "")],
        done: "The order is drawn", sections: ["draft", "seasons"] });
    }
  }
  function drSecsLive(v) {
    if (DR_SECS.indexOf(v) < 0) return;
    var st = DR.status;
    if (st === "idle") { if (v === DR.secs) return; DR.chosen = v; drPaint(); S2.toast("The draft starts with " + v + " seconds a pick"); return; }
    if (st !== "live" && st !== "paused") return;
    /* draft_reset_clock sets the seconds a pick AND restarts the clock on the pick now, so the toast says both */
    drWrite("secs", "draft_reset_clock", { p_season_number: DR.season, p_seconds: v }, "The clock is reset to " + v + " seconds, and every pick from now gets " + v + " seconds");
  }
  function drTryLive(pid) {
    var me = drMeLive(), p = M.player(pid), tag = p ? p.tag : "That player", k = drOn(), st = DR.status;
    if (st === "done" || (!me.mine && !me.runs)) return;
    var by = drTaken()[pid];
    if (by) { S2.toast(tag + " has already gone to the " + teamName(by)); return; }
    var forClub = drForClub(me);
    if (!forClub) {
      var next = me.mine ? drClubLive(me.mine).next : null;
      S2.toast(st === "idle" ? "The draft has not started. A commissioner starts the clock on draft night, " + drWhen() + "." :
        st === "paused" ? "The draft is paused, so no selection can be made until it resumes." :
        !k ? "The room is moving to the next pick. Try again in a moment." :
        !next ? "The " + teamName(me.mine) + " have no selection left in this draft." :
        "The " + teamName(k.club) + " are on the clock (round " + k.round + ", pick " + k.slot + "). Your next selection is round " + next.round + ", pick " + next.slot + ", " + ord(next.n) + " overall.");
      return;
    }
    if (DR.busy.pick) return;   /* one pick at a time: the first answer decides the next */
    var seat = forClub === me.mine && !me.runs, args = { p_pick: k.id, p_player: pid };
    DR.busy.pick = pid; drPaint();
    /* a GM or AGM whose Owner approves draft moves is queued by the database's own gate (mgmt_gate), never by the room */
    S2.write("draft_make_pick", args, { approval: seat ? "owner" : null, queueArgs: seat ? args : undefined, sections: ["draft", "rosters"], repaint: function () { drPaint(); } })
      .then(function (res) {
        if (res && res.queued) S2.toast("Sent to your Owner for approval: " + tag + " is drafted only if they approve it while your club is still on the clock");
        else S2.toast(tag + " to the " + teamName(forClub) + (forClub === me.mine ? "" : ", picked on their behalf (Rule 2.8)"), "ok");
      }, function (e) { S2.toast("Not drafted: " + drErr(e), "err"); })
      .then(function () { DR.busy.pick = null; drPaint(); });
  }
  function drStarLive(pid) {
    var mine = drMeLive().mine; if (!mine || DR.status === "done") return;
    if (!DR.board[mine]) { S2.toast("Your board is still being read. Try again in a moment."); return; }
    var b = DR.board[mine], i = b.indexOf(pid);
    if (i >= 0) b.splice(i, 1);
    else if (b.length >= 60) { S2.toast("A board holds at most 60 players. Remove one first.", "err"); return; }
    else b.push(pid);
    drPaint(); drBoardSave(mine);
  }
  /* v4.95 (FAQ rewrite audit, item 29): Rule 2.8 p6 calls the board a ranked list, and the room could only add and remove
     (the rank was the order players were starred in). A player moves one place up or down, and the order saves through the
     same door, once it settles (save_draft_board takes the ranked ids) */
  function drMoveLive(pid, dir) {
    var mine = drMeLive().mine; if (!mine || DR.status === "done") return;
    var b = DR.board[mine]; if (!b) { S2.toast("Your board is still being read. Try again in a moment."); return; }
    var i = b.indexOf(pid), j = dir === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= b.length) return;
    b[i] = b[j]; b[j] = pid;
    drPaint(); drBoardSave(mine);
  }
  /* one save once the ranking settles, as CG.saveMyBoard; a refusal says why and reads the board back from the league.
     v5.54 (review, 2026-12-13): one save on its way at a time, each sending the board as the league last gave it
     (p_known), so the database keeps a player the room never showed there (one a reversed pick put back, or another seat
     added) at the place they hold, where it used to erase them. An applied save answers with the board as saved, which the
     room shows unless a newer edit waits to go; an Owner who approves a queued save replays the same p_known */
  function drBoardSave(mine) {
    clearTimeout(BOARD.t);
    BOARD.gen++;
    BOARD.pending = (DR.board[mine] || []).slice();
    /* v5.59: the save goes out once the ranking settles (DRL.boardSave) and the save before it lands, so it names the member
       who made this edit and the club they ranked for, read now (by: S2.write's opts.as and opts.team, and the club's row
       id). Read when it went out, an edit by the last member went out as whoever had signed in on this browser meanwhile,
       for that member's club */
    BOARD.by = { as: S2.pressedBy(), team: mine, tid: drSess().teamId || (M.team(mine) || {}).id };
    BOARD.t = setTimeout(function () { BOARD.t = 0; drBoardSend(mine); }, DRL.boardSave);
  }
  function drBoardSend(mine) {
    if (BOARD.inflight || !BOARD.pending) return;   /* the save on its way sends this one when it settles (drBoardNext) */
    var by = BOARD.by, taken = drTaken(), tid = by.tid, keep = function (pid) { return !taken[pid]; };
    /* a player drafted while the save waited is neither sent nor known (save_draft_board leaves one out as well) */
    var ids = BOARD.pending.filter(keep), known = (BOARD.base || []).filter(keep);
    BOARD.pending = null; BOARD.inflight = true;
    S2.write("save_draft_board", { p_team: tid, p_players: ids, p_known: known }, { approval: "owner", action: "save_draft_board", queueArgs: { p_players: ids, p_known: known }, as: by.as, team: by.team })
      .then(function (res) {
        BOARD.inflight = false;
        if (res && res.queued) S2.toast("Your board went to the Owner for approval: it changes when they approve it");
        else if (res && Array.isArray(res.data)) {
          var now = drTaken(), saved = res.data.filter(function (pid) { return !now[pid]; }), cur = DR.board[mine];
          /* a newer edit waiting keeps the screen, and only what this save sent counts as seen: a player the database kept
             that the room never showed stays unknown, so the next save keeps them too */
          if (BOARD.pending) BOARD.base = saved.filter(function (pid) { return ids.indexOf(pid) >= 0; });
          else { BOARD.base = saved.slice(); if (!cur || cur.join() !== saved.join()) { DR.board[mine] = saved; drPaint(); } }
        } else BOARD.reread = true;   /* an answer with no board in it: the board is read from the league instead */
        drBoardNext(mine);
      }, function (e) {
        BOARD.inflight = false; clearTimeout(BOARD.t); BOARD.t = 0; BOARD.pending = null; BOARD.reread = false;
        S2.toast("Your board did not save: " + drErr(e), "err");
        drBoardRead(true);
      });
  }
  /* after a save settles: the edit that waited for it goes (once its own wait is over), else an owed read runs */
  function drBoardNext(mine) {
    if (BOARD.pending) { if (!BOARD.t) drBoardSend(mine); }
    else if (BOARD.reread) { BOARD.reread = false; drBoardRead(true); }
  }
  /* v5.54 (commissioner, 2026-12-13: "automatically remove players from a team's draft board after the player has been
     selected in the draft either by another team or the team that had the player on their draft board"). The database
     takes a drafted player off every club's board (draft_pick_clears_boards, sql/2026-12-13-draft-board-drafted-v554.sql)
     and save_draft_board never writes one back. On every paint the room drops them from its copy the moment the pick lands,
     and saves nothing for it: the board on record is already right, and a save by a seat whose Owner approves draft moves
     would go to the Owner on every pick. The board as last read (BOARD.base) drops them too: a save that names a player as
     known takes them off. A pick the office reverses (draft_reverse_pick) puts its player back on the boards they left, at
     the place they held, so the room reads its board again; that read waits for a save still to go or on its way, and a
     save sent before the room has seen the reversal keeps the player there (p_known, drBoardSend) */
  function drBoardKeep() {
    var mine = drMeLive().mine, taken = drTaken(), was = BOARD.taken, keep = function (pid) { return !taken[pid]; };
    BOARD.taken = taken;
    if (mine && DR.board[mine]) DR.board[mine] = DR.board[mine].filter(keep);
    if (BOARD.base) BOARD.base = BOARD.base.filter(keep);
    if (!mine || !was || !Object.keys(was).some(function (pid) { return !taken[pid]; })) return;
    setTimeout(function () { drBoardRead(true); }, 0);   /* after this paint, never inside it */
  }
  if (S2.holds && S2.holds.push) S2.holds.push(function () { return !!BOARD.pending || BOARD.inflight; });
  function drBoardRead(force) {
    var mine = drMeLive().mine; if (!mine || (DR.boardAt && !force)) return;
    /* v5.54: a read never lands over an edit made after it was sent, nor goes while an edit waits or a save is on its way:
       it would show the board without the edit, and as the new base it would make the next save take off a player the
       room never showed. It runs again once the saves settle */
    if (BOARD.pending || BOARD.inflight) { BOARD.reread = true; return; }
    var sb = S2.ensureSb && S2.ensureSb(), sid = drRow().id, tid = drSess().teamId || (M.team(mine) || {}).id, gen = BOARD.gen;
    var held = function () { if (BOARD.gen === gen) return false; BOARD.reread = true; drBoardNext(mine); return true; };
    DR.boardAt = Date.now();
    /* a failed read clears the stamp, so opening the room again reads again, as the note says */
    if (!sb || !sid || !tid) { DR.boardAt = 0; DR.boardErr = "the league could not be reached"; drPaint(); return; }
    sb.from("draft_boards").select("profile_id,rank").eq("season_id", sid).eq("team_id", tid).order("rank").then(function (r) {
      if (held()) return;   /* an edit made while this read was out: it runs again after that edit's save */
      if (r && r.error) { DR.boardAt = 0; DR.boardErr = r.error.message; }
      else { DR.board[mine] = ((r && r.data) || []).map(function (x) { return x.profile_id; }); BOARD.base = DR.board[mine].slice(); DR.boardErr = null; }
      drPaint();
    }, function (e) { if (held()) return; DR.boardAt = 0; DR.boardErr = drErr(e); drPaint(); });
  }

  /* ---------- the live room's clock and its line to the league ---------- */
  function drTickLive() {
    if (!document.getElementById("drRoom")) { drStop(); return; }   /* leaving the room stops the tick; the draft runs on */
    drBeat();
    var k = drOn();
    if (DR.status === "live" && k && DR.endsAt && Date.now() >= DR.endsAt + ADV.jit) drAdvance();
    drClock();
  }
  /* an expired clock: the database skips the pick (draft_auto_advance, v2.70: never an automatic choice). Only front
     offices, staff and commissioners ask, one at a time, at most every 15 s, backing off after a refusal and saying so
     after three (CG._armDraftTick) */
  function drAdvance() {
    var now = Date.now();
    if (!drMeLive().priv || ADV.busy || now < ADV.after || now - ADV.fired < DRL.refire) return;
    ADV.fired = now; ADV.busy = true;
    S2.write("draft_auto_advance", { p_season_number: DR.season }, {}).then(function () { ADV.fails = 0; ADV.after = 0; }, function (e) {
      ADV.fails++; ADV.after = Date.now() + Math.min(60000, 1500 * Math.pow(2, ADV.fails - 1));
      console.error("draft room: draft_auto_advance failed", e);
      if (ADV.fails === 3) S2.toast("The draft clock cannot advance itself (" + drErr(e) + "). A commissioner or the Draft and Bidding manager should skip the pick.", "err");
    }).then(function () { ADV.busy = false; });
  }
  /* a read of the named sections through S2.reread, the one re-read (js/live.js: s2_league p_sections for the season on
     screen, merged into the body, S2.M refilled in place, one at a time); the room keeps its own jitter and spacing */
  function drReread(sections) {
    return Promise.resolve().then(function () { return S2.reread(sections, {}); }).then(function (ok) { drPaint(); return ok; },
      function (e) { console.error("draft room: reading " + sections.join(", ") + " again failed", e); return false; });
  }
  function drReconcileSoon(everyone) {
    if (SYNC.recon || document.visibilityState === "hidden") return;
    if (!everyone && !drMeLive().priv) return;   /* spectators already have the pick from the payload (v2.71) */
    var d = DRL.reconcile;
    SYNC.recon = setTimeout(function () { SYNC.recon = 0; drReread(["draft"]); }, d[0] + Math.floor(Math.random() * Math.max(0, d[1] - d[0])));
  }
  /* the safety net under a socket that died quietly: the channel is joined again, and the board read again every 45 s
     (90 s for spectators), stamped when the read settles, never from a hidden tab (v2.71) */
  function drBeat() {
    if (DR.status === "done" || !DR.picks.length) return;
    if (!SYNC.ch) drSubscribe();
    var ms = drMeLive().priv ? DRL.beat[0] : DRL.beat[1];
    if (SYNC.beating || Date.now() - SYNC.beatAt < ms || document.visibilityState === "hidden") return;
    SYNC.beating = true;
    drReread(["draft"]).then(function () { SYNC.beating = false; SYNC.beatAt = Date.now(); });
  }
  function drSubscribe() {
    /* at most one join every five seconds, so a socket that keeps failing is not hammered from the tick */
    if (SYNC.ch || Date.now() - SYNC.subAt < DRL.resub) return;
    SYNC.subAt = Date.now();
    var sb = S2.ensureSb && S2.ensureSb();
    /* the line under the board says it to every reader. A page that is not live (S2.LIVE false: a read-only rehearsal, the
       fixture suites) has no client by contract (client-api.md, as the pulse and the market's room channel), so only a
       live page with none is a fault worth the console (i3b, review 2026-11-25) */
    if (!sb) { if (!SYNC.none) { SYNC.none = true; if (S2.LIVE) console.error("draft room: there is no league client on this page, so the board cannot update itself"); drPaint(); } return; }
    SYNC.none = false;
    var ch = SYNC.ch = sb.channel("draft-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "draft_state" }, drOnState)
      .on("postgres_changes", { event: "*", schema: "public", table: "draft_picks" }, drOnPick)
      .subscribe(function (status) {
        if (SYNC.ch !== ch) return;
        SYNC.tried = true; SYNC.ok = status === "SUBSCRIBED";
        /* a dead socket must not look like a live one: let the channel go, so the next tick joins a new one */
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          SYNC.ch = null; SYNC.ok = false;
          try { sb.removeChannel(ch); } catch (e) { console.warn("draft room: removing the dead channel", e); }
        }
        drPaint();
      });
  }
  function drOnState(p) {
    var row = p && p["new"], D = M.draft = M.draft || { state: null, picks: [] };
    if (!row || row.season_number == null || row.season_number !== drSeasonNo()) return;
    var was = D.state && D.state.status;
    D.state = Object.assign({}, D.state || {}, row);
    drPaint(); drReconcileSoon(false);
    if (row.status === "complete" && was !== "complete") drAfterDone();
  }
  function drOnPick(p) {
    var D = M.draft = M.draft || { state: null, picks: [] };
    /* a DELETE carries only the key (the board regenerated): everyone reads the board again, spread out */
    if (!p || p.eventType === "DELETE") { drReconcileSoon(true); return; }
    var row = p["new"]; if (!row || row.season_number !== drSeasonNo()) return;
    var i = -1; D.picks = D.picks || [];
    D.picks.forEach(function (x, j) { if (x.id === row.id) i = j; });
    var merged = Object.assign({}, i >= 0 ? D.picks[i] : {}, row);
    if (i >= 0) D.picks[i] = merged; else D.picks.push(merged);
    drPaint(); drReconcileSoon(false);
  }
  /* the draft is complete: every open room reads the draft, the rosters, their stints and the sign-ups once, spread over
     two minutes, and a hidden tab when it is looked at again (v2.72: rosters, team pages and the pool agree with the
     record for everyone, without every tab asking at once) */
  function drAfterDone() {
    clearTimeout(SYNC.doneT);
    SYNC.doneT = setTimeout(function go() {
      if (document.visibilityState === "hidden") {
        var once = function () { if (document.visibilityState === "hidden") return; document.removeEventListener("visibilitychange", once); go(); };
        document.addEventListener("visibilitychange", once); return;
      }
      drReread(["draft", "rosters", "tenures", "signups"]).then(function () { if (S2.quietRepaint && S2.parse().name !== "draft") S2.quietRepaint(); });
    }, Math.floor(Math.random() * DRL.done));
  }
  function drOnClockToast() {
    var k = drOn(), mine = drMine();
    if (DR.status === "live" && k && mine && k.club === mine && SYNC.told !== k.id) { SYNC.told = k.id; S2.toast("You are on the clock: " + DR.secs + " seconds"); }
  }
  /* entering the room: join the channel, read the draft once for this visit while it has not started (draft_state is
     not on the league pulse, so a page opened before the start would not know it had begun; once the draft runs, every
     pick is on the pulse, which keeps S2.M.draft current on the other pages, and the channel, the reconcile and the
     safety re-read keep it here, so the crowd that opens the room at 9 PM does not read it again), read the club's
     board, run the tick */
  function drEnterLive() {
    drSubscribe();
    /* once per visit: a repaint of this page (a theme or role change re-runs it) within ten seconds does not read again */
    var st = M.draft && M.draft.state, running = !!st && (st.status === "live" || st.status === "paused");
    if (!running && Date.now() - SYNC.enterAt > 10000) drReread(["draft"]);
    SYNC.enterAt = SYNC.beatAt = Date.now();
    drDeptAsk();
    drConAsk();
    drBoardRead(false);
    drOnClockToast();
    if (DR.status !== "done" && DR.picks.length) drArm();
  }
  /* the league pulse re-reads its sections on every other page; on this one the room repaints itself in place */
  ["picks", "rosters", "signups", "people", "scores", "discipline", "league"].forEach(function (d) {
    S2.live.on(d, function () { if (DR && document.getElementById("drRoom")) { DR._pool = null; drPaint(); } });
  });

  /* the room's body: the clock band, the pool and the club, the board and how the night works (or, with no board yet,
     the empty state, the pool and the club's own board to rank it on, and how the night works) */
  function drRoomInner() {
    /* v5.11: the draft is the current season's, so its clubs are M.clubsNow (never the archive's on ?season=1) */
    var n = DR.order.length || M.clubsNow.length, R = drRounds(), lim = drLimit(), mn = drMin(), mine = drMine(), code = drShown();
    var pick = !mine ? '<label class="lg-dr-sel"><span class="sr">Follow</span><select class="input" id="drClubSel">' + M.clubsNow.map(function (t) {
      return '<option value="' + t.code + '"' + (t.code === code ? " selected" : "") + ">" + esc(t.full) + "</option>"; }).join("") + "</select></label>" : "";
    var scale = []; for (var r = 1; r <= R; r++) scale.push('<li><span class="lg-dr-sk">Round ' + r + '</span><span class="num">' + M.money(drPay(r)) + "</span></li>");
    var drafter = !!mine || drMeLive().runs;
    var how = '<section class="lg-sec" aria-labelledby="hdrh">' + secHead({ kicker: "How draft night works", id: "hdrh", title: "One clock, " + word(n) + " front offices",
        text: "The draft rebuilds every roster. A club drafts to " + word(lim) + " with its Owner and GM seated first, names its AGM from them after, and the room holds it to the minimums." }) +
      '<dl class="spec lg-spec">' +
        fact("Order", "Drawn at random before the night" + (DR.snake ? ", reversed every other round" : ", the same every round")) + fact("Clock", "Set by a commissioner or the Draft and Bidding manager, 120 seconds a pick by default") +
        fact("Roster", cap(word(lim)) + " all season, Owner, GM and AGM included") + fact("Minimums", cap(word(mn.F)) + " forwards, " + word(mn.D) + " defense, " + word(mn.G) + (mn.G === 1 ? " goaltender" : " goaltenders")) +
        fact("A missed pick", "Goes empty. A random player who fits is placed ten minutes after the draft at $750K, and if none fits, the pick lapses") + fact("Not drafted", "Joins the league-wide training camp pool") +
      '</dl><h3 class="kicker lg-dr-sch">Salary by round</h3><ol class="lg-dr-scale">' + scale.join("") + "</ol></section>";
    /* v6.13 (two-way rules check, mirror-draft-3): "In the interval between the sign-up cutoff and draft night, club
       management prepares draft boards against the published pool" (Rules 0.4, 0.5 and 2.8), and the room showed no pool,
       no star and no board until a commissioner drew the order. save_draft_board never asked for a drawn order (the seat,
       the Owner's approval and the 60 cap only), so the page was the side that was wrong. The pool and the club's own
       board are one section, drawn under the empty note before the order and under the clock after it. Before the order
       there is no clock band, no grid and no Draft button (drPoolHtmlLive, drBoardHtmlLive) */
    var drawn = !!DR.picks.length;
    var main =
      '<section class="lg-sec lg-dr-main" aria-label="The pool and your club">' +
        '<div class="lg-dr-pcol">' + secHead({ kicker: "The pool", title: "Best available", size: "d-2",
            text: !drawn ? (mine ? "Star a player to rank them on your board. Draft buttons appear once the order is drawn." : "Every player in the pool, best rating first.")
              : drafter ? "Tap Draft when your club is on the clock, or star a player to rank them on your board." : "Every player still available, best rating first. Each pick leaves this list the moment the league records it." }) +
          '<div class="lg-tools">' + searchBox("drQ", "Find a player", DR.q) + '<div class="lg-hscroll lg-hscroll-in">' + utabs("drPos", drPosTabs(), DR.pos, "Position", "sm lg-dr-pos") + "</div></div>" +
          '<p class="lg-count" id="drPoolCount" aria-live="polite">' + drPoolCount() + "</p>" +
          /* v5.39: the pool scrolls in its own box (core.js S2.sbox), so the board under it is a short page scroll away on draft
             night; the box is the host the room repaints, so a pick that lands keeps the reader's row where it was */
          S2.sbox({ key: "drPool", id: "drPoolList", cls: "lg-dr-pbox", label: "Draft pool", html: drPoolHtml() }) + "</div>" +
        '<aside class="lg-dr-side" aria-label="' + (mine ? "Your club" : "A club") + '"><div class="lg-dr-sideh"><span class="kicker">' + (mine ? "Your club" : "Follow a club") + "</span>" + pick + "</div>" +
          '<div id="drMineHost">' + drMineHtml() + "</div>" +
          '<div class="lg-dr-boardw"><span class="kicker">Your board</span><div id="drBoardHost">' + drBoardHtml() + "</div></div></aside>" +
      "</section>";
    if (!drawn) return drEmptyHtml() + main + how;
    return inkBand("lg-dr-band", '<div id="drNow">' + drNowHtml() + "</div>", "Draft clock") + main +
      '<section class="lg-sec" aria-labelledby="hdrb">' + secHead({ kicker: "The board", id: "hdrb", title: "Every pick, round by round",
          text: DR.snake ? "Clubs run across in the drawn order. Pick numbers run forward in odd rounds and back in even rounds, so the club that picks last in one round picks first in the next." : "Clubs run across in the drawn order, the same order every round." }) +
        '<div class="lg-dr-gridw" id="drGrid">' + drGridHtml() + '</div><div id="drRoundHost">' + drRoundHtml() + "</div></section>" + how;
  }

  S2.page("draft", {
    title: "Draft room", repaintsItself: true,
    /* v5.23 (commissioner, 2026-12-10: "After the end of the season, the draft room should show the upcoming draft info"):
       the router opens it on the current season (the active one, else the next), never an archive's finished draft */
    current: "The draft room shows the current season's draft.",
    render: function () {
      if (!M) return fail("Draft room");
      DR = drFromLive(DR);
      drBoardKeep();   /* v5.54: the first paint drops a drafted player as well, not only the repaints (drPaint) */
      var R = drRounds(), n = DR.order.length || M.clubsNow.length, mine = drMine(), me = drMeLive();
      var total = DR.picks.length ? DR.picks.length : R * n, sn = DR.season || 2;
      var who = mine ? "You pick for the " + teamName(mine) + "." + (me.runs ? " You also run the room." : "") : me.runs ? "You run the room, and may pick for the club on the clock (Rule 2.8)." : "You are watching: every club picks for itself.";
      return '<div class="lg-dr-crumbs">' + S2.crumbs([["#/season", "Season " + sn], ["", "Draft room"]]) + "</div>" +
        hero({ kicker: "Season " + sn + " draft", title: cap(word(R)) + " rounds, " + total + " picks",
          lede: esc("Draft night, " + drWhen() + ". " + who),
          cta: arrow("#/rulebook?rule=S2.3", "Rule S2.3") }) +
        '<div id="drRoom" class="lg-dr">' + drRoomInner() + "</div>" +
        about(paras(["This is the league&rsquo;s draft room. The order, the clock and every pick are the league&rsquo;s own records, and they update here for everyone at once. A pick shows as made only once the league has recorded it. A refused pick shows the league&rsquo;s reason.",
          /* v6.06: the AGM line reads the season's roster number as the next paragraph does (it said twelve, the roster
             before v5.34 made it fifteen) */
          "The pool is every player signed up for the season by the cutoff and not yet on a club, best headline rating first. Each club&rsquo;s Owner and General Manager are seated before the draft and hold roster spots. The Assistant General Manager is named from the club&rsquo;s " + word(drLimit()) + " after the draft (" + rule("2.6") + ").",
          "The rules are Rule 2.8 (the random order, the snake, the clock, a skipped pick, pay by round, replacing unused picks, the commissioner&rsquo;s controls), " + rule("S2.3") + " (" + word(drRounds()) + " rounds, the Owner and General Manager seated first), " + rule("S2.4") + " (" + word(drLimit()) + " players all season and the minimums) and " + rule("S2.5") + " (the training camp pool)."]));
    },
    after: function (root) { if (M) drBind(root); }
  });
})();
