/* =====================================================================================================================
   Staff Desk: Awards (v5.88). Every award the league hands out, its ranked candidates, the pick and the publish.
   desk.js keeps the rail, the gate, the lede and the routing, and forwards the pane, its mount, its clicks and its one
   change handler here, as it does for Availability (js/pages/deskav.js).

   Commissioner, 2026-12-17: "Create a page in the staff desk that is only visible to the commissioners and the statistics
   manager for awarding player of the week awards, season awards, "all team" awards for the season, and other relevant
   awards that are handed out by a league. to assist, give a few different options for each award to help them pick for
   the best options. Align the page with the Apple design skill like the rest of the site. Make the page feel built in,
   not bolted on."
   The rulings of the same day (sql/2026-12-17-awards-desk-v583.sql holds them in full; league law):
     - Players of the Week: "Your pick, else automatic". A pick made before Monday 10 AM ET is the one Monday names; with
       none, the first place is (Rule 9.1).
     - The four voted awards: "Members vote on finalists". The desk names three to five; members vote among them (Rule 9.2).
     - Also here (Rule 9.4): the Player of the Month, the All-CGHL First and Second Teams, the Playoff MVP, GM and Owner of
       the Year and Most Improved. The four statistical titles stay automatic ("If it is statistical, no").
     - "A but it is posted on the site and in #news": a pick stays on this desk until Publish, which posts the story on the
       site and in #news. "Just list the awarded players and their stats. No need for chosen by or where the hardware
       lives or any extra words": a story is its title and one line per player, and the Publish sheet shows it word for
       word before anything posts.
   One read (awards_desk) and three writes (award_pick, award_unpick, award_publish). The database refuses each to anyone
   but a commissioner or the Statistics and imports committee manager (awards_desk_may) and writes an audit row for each
   write. The candidates are the database's (awards_board: every line counts, at every position played, by the box
   scores); nothing is ranked here.
   The feel is the site's own: the house grouped list, a picked row carrying the check a Settings picker carries, the
   press shading every row button has, the desk's own row of views for its sections (v6.15: it was the kit's segmented
   control, the one pane with a different switch), Undo on every pick in the toast (Control or Command
   Z), and in-place repaints that keep focus (S2.keepFocus). No motion of its own: a pick is made many times a season,
   and the list answering at once is the feedback.
   ===================================================================================================================== */
(function () {
  "use strict";
  var S2 = window.S2;
  var DESK = S2._desk;
  var M = DESK.M, $ = DESK.$, esc = DESK.esc, secHead = DESK.secHead, stateBox = DESK.stateBox;

  var TABS = [["week", "Week"], ["month", "Month"], ["season", "Season"], ["teams", "All-CGHL"]];
  var POTW = { potw_forward: "Forward of the Week", potw_defense: "Defenseman of the Week", potw_goalie: "Goaltender of the Week" };
  /* the story's title words for a single award (award_publish: "<player> named <label>") */
  var NAMED = { playoff_mvp: "Playoff MVP", gm_of_year: "GM of the Year", owner_of_year: "Owner of the Year", most_improved: "Most Improved Player" };
  /* why each single award is given, in one sentence (Rule 9.4); the desk's own words, never posted */
  var WHY = {
    finalist_mvp: "Ranked by the Three Stars score a game over the regular season, among playoff-eligible players on a club.",
    finalist_best_goalie: "Ranked by save percentage, then goals against a game, among goaltenders who reached their playoff floor in goal.",
    finalist_best_defenseman: "Ranked by points a game, then plus-minus, then blocked shots and takeaways a game, among defensemen who reached their playoff floor on defense.",
    finalist_rookie_of_year: "Playoff-eligible players in their first CGHL season, ranked by the Three Stars score a game.",
    playoff_mvp: "Ranked by the Three Stars score over the playoffs, then that score a game.",
    gm_of_year: "Each club's General Manager, in standings order, with the club's record, goal difference and completed trades.",
    owner_of_year: "Each club's Owner, in standings order, with the club's record, goal difference and completed trades.",
    most_improved: "The biggest rise in the Three Stars score a game over the player's own previous season, at the same position group."
  };
  /* a team's six places in rink order (M.POS_RANK: LW, C, RW, D, D, G), each with the board's position for it */
  var SPOTS = [["LW", "LW"], ["C", "C"], ["RW", "RW"], ["D1", "D"], ["D2", "D"], ["G", "G"]];
  var TEAM = { 1: "First Team", 2: "Second Team" };

  /* what was read, for the member signed in (v5.59: a read answers only the member it was asked for; another sign-in
     starts over), and what is on screen. The address carries the section, week and month
     (#/desk?tab=awards&aw=week&wk=3), so a reload and Back land on them */
  var AW = { who: null, state: "idle", data: null, err: null, p: null, at: 0, tab: null, wk: null, mo: null, busy: {} };
  function who() { return (S2.session && S2.session.profileId) || null; }
  function fresh() {
    var w = who();
    if (AW.who !== w) { AW.who = w; AW.state = "idle"; AW.data = null; AW.err = null; AW.p = null; AW.at = 0; AW.busy = {}; }
    return AW;
  }
  function seasonId() { return AW.data && AW.data.season ? AW.data.season.id : null; }
  function seasonNo() { return AW.data && AW.data.season ? AW.data.season.number : null; }

  /* ---------- the read ---------- */
  /* the ONE read door (js/live.js S2.rd). Fails loud: a desk that could not be read is never drawn as empty, and a failed
     re-read keeps what was drawn and says so */
  function rd(q) { return S2.rd(q, { offline: "Not connected to the league, so the awards cannot be read here. Reload the page and try again." }); }
  /* read when the pane draws, unless it was read in the last minute (every write reads it again at once) */
  function ensure() { fresh(); if (AW.p || (AW.state === "ready" && Date.now() - AW.at < 60000)) return; load(); }
  function load() {
    var w0 = fresh().who;
    if (AW.state !== "ready") AW.state = "loading";
    var p = AW.p = rd(function (c) { return c.rpc("awards_desk", { p_season: null }); }).then(function (d) {
      if (AW.p !== p || AW.who !== w0) return;   /* a newer read replaced it, or another member signed in */
      if (!d || !d.season || !d.weeks || !d.awards) throw new Error("The league answered without the season's awards.");
      AW.data = d; AW.state = "ready"; AW.err = null; AW.at = Date.now(); AW.p = null;
      repaint();
    }).then(null, function (e) {
      if (AW.p !== p || AW.who !== w0) return;
      AW.p = null;
      console.error("Staff Desk awards: the desk could not be read", e);
      if (AW.state === "ready") S2.toast("The awards could not be read again: " + e.message + " What is shown may be out of date.", "err");
      else { AW.state = "error"; AW.err = e; }
      repaint();
    });
    return p;
  }

  /* ---------- what waits ---------- */
  /* what can be decided now: an award waits on a pick (a finished week's position, a finished month, a season award whose
     window is open) until it has one (three finalists, all twelve places), and is then ready to publish until it is. A
     week needs no publish: Monday names it. The lede's numbers */
  function tally(d) {
    var t = { pick: 0, pub: 0 };
    d.weeks.forEach(function (w) { if (w.done && !w.named) w.groups.forEach(function (g) { if (!g.picks.length && g.candidates.length) t.pick++; }); });
    (d.months || []).forEach(function (m) { if (m.done && !m.winner && m.candidates.length) t[m.picks.length ? "pub" : "pick"]++; });
    d.awards.forEach(function (a) {
      if (!a.ready || !a.finalists_on || !a.candidates.length) return;
      var n = a.picks.length;
      t[(a.kind === "finalists" ? n >= 3 : a.kind === "teams" ? n === 12 : n === 1) ? "pub" : "pick"]++;
    });
    return t;
  }
  function lede() {
    var d = AW.data, say = " Players of the Week are named every Monday at 10 AM ET, the first place when nobody picks (Rule 9.1). Every other award waits here until it is published on the site and in #news.";
    if (AW.state !== "ready" || !d) return "Every award the league hands out, its ranked candidates and the pick." + say;
    var t = tally(d), a = t.pick === 1 ? "One award waits on a pick" : t.pick + " awards wait on a pick", b = t.pub === 1 ? "one is ready to publish" : t.pub + " are ready to publish";
    return (!t.pick && !t.pub ? "No award waits on a pick." : !t.pub ? a + "." : !t.pick ? (t.pub === 1 ? "One award is ready to publish." : t.pub + " awards are ready to publish.") : a + ", and " + b + ".") + say;
  }
  /* a section's kicker is its state, so the page can be read down its kickers: what waits, what is picked, what is out */
  function stateOf(picked, out) { return out ? "Published" : picked ? "Picked" : "To pick"; }

  /* ---------- the sections ---------- */
  /* the week or month on screen: the address's, else the first that waits on a pick, else the one being played, else the last */
  function weekOf(d) {
    var W = d.weeks; if (!W.length) return null;
    return W.filter(function (x) { return x.week === AW.wk; })[0] || W.filter(function (x) { return x.done && !x.named; })[0] || W.filter(function (x) { return !x.done; })[0] || W[W.length - 1];
  }
  function monthOf(d) {
    var L = d.months || []; if (!L.length) return null;
    return L.filter(function (x) { return x.month === AW.mo; })[0] || L.filter(function (x) { return x.done && !x.winner; })[0] || L.filter(function (x) { return !x.done; })[0] || L[L.length - 1];
  }
  /* the section that opens first: the one with something to decide, in the order the season decides them */
  function tabNow(d) {
    if (AW.tab) return AW.tab;
    if (d.weeks.some(function (w) { return w.done && !w.named; })) return "week";
    if ((d.months || []).some(function (m) { return m.done && !m.winner; })) return "month";
    return d.regular_done ? "season" : "week";
  }
  function address() {
    var d = AW.data, q = "#/desk?tab=awards&aw=" + (d ? tabNow(d) : AW.tab || "week");
    if (AW.wk) q += "&wk=" + AW.wk;
    if (AW.mo) q += "&mo=" + AW.mo;
    return q;
  }

  /* ---------- drawing: one candidate, one pick ---------- */
  function key(act, award, period, slot, pid) { return [act, award, period == null ? "" : period, slot || "", pid || ""].join("|"); }
  function btnData(act, award, period, slot, pid, tag, what) {
    return ' data-act="' + act + '" data-award="' + esc(award) + '" data-period="' + (period == null ? "" : period) + '" data-slot="' + esc(slot || "") +
      '" data-pid="' + esc(pid || "") + '" data-tag="' + esc(tag || "") + '" data-what="' + esc(what) + '"' +
      (AW.busy[key(act, award, period, slot, pid)] ? ' disabled aria-busy="true"' : "");
  }
  function clubOf(c) { return c.team ? ' <span class="t-foot">' + esc(c.team) + "</span>" : ""; }
  function placeOf(c) { return '<span class="dk-aw-place num" aria-hidden="true">' + (c.place || "") + "</span>"; }
  /* a candidate on a pick list: the whole row is the button (the house grouped list's button row, which shades on press),
     and a picked one carries the check. Pressing the picked row takes the pick back (Undo in the toast) */
  function pickRow(o, c, on) {
    var lbl = (on ? c.tag + " is " + (o.multi ? "a finalist for " : "picked for ") + o.what + ". Press to take " + (o.multi ? "them off the list" : "the pick back")
      : (o.multi ? "Add " + c.tag + " as a finalist for " : "Pick " + c.tag + " for ") + o.what) + ". " + (c.place ? "Place " + c.place + ", " : "") + c.stat_line + ".";
    return '<button type="button" class="row dk-aw-row' + (on ? " on" : "") + '" data-row="' + esc(o.award + "|" + (o.period || "") + "|" + c.profile_id) + '" aria-pressed="' + on + '" aria-label="' + esc(lbl) + '"' +
      btnData(on ? "aw-unpick" : "aw-pick", o.award, o.period, "", c.profile_id, c.tag, o.what) + (on ? ' data-pick="' + esc(on === true ? "" : on) + '"' : "") + ">" +
      placeOf(c) + '<span class="grow"><span class="title">' + esc(c.tag) + clubOf(c) + '</span><span class="sub">' + esc(c.stat_line) + "</span></span>" +
      '<span class="tick" aria-hidden="true">' + (on ? S2.ic("check") : "") + "</span></button>";
  }
  /* a row that is only read: a named winner, a published pick */
  function readRow(c, mark) {
    return '<div class="row dk-aw-row">' + placeOf(c) + '<span class="grow"><span class="title"><a href="#/player/' + esc(c.profile_id) + '">' + esc(c.tag) + "</a>" + clubOf(c) + "</span>" +
      '<span class="sub">' + esc(c.stat_line || "") + "</span></span>" + (mark ? '<span class="trail">' + esc(mark) + "</span>" : "") + "</div>";
  }
  /* a pick list: the candidates, first places first; a pick that is no longer among the first few (a correction moved it)
     stays on top, so it is never picked twice or lost from sight */
  function pickList(o, cands, picks) {
    var on = {}; picks.forEach(function (k) { on[k.profile_id] = k.id; });
    var shown = {}; cands.forEach(function (c) { shown[c.profile_id] = 1; });
    var extra = picks.filter(function (k) { return !shown[k.profile_id]; });
    if (!cands.length && !extra.length) return '<p class="t-foot dk-aw-none">' + esc(o.none) + "</p>";
    return '<div class="list dk-aw-list" role="group" aria-label="' + esc(o.what + " candidates") + '">' +
      extra.map(function (k) { return pickRow(o, k, k.id); }).join("") + cands.map(function (c) { return pickRow(o, c, on[c.profile_id] || false); }).join("") + "</div>";
  }
  /* k and h are plain text (S2.secHead escapes them); p is markup whose member text the caller escaped */
  function section(id, k, h, p, inner, foot) {
    return '<section class="dk-aw-sec" id="' + id + '" aria-labelledby="' + id + 'H">' + secHead({ id: id + "H", k: k, h: h, sm: true, p: p }) + inner +
      (foot ? '<div class="dk-aw-foot">' + foot + "</div>" : "") + "</section>";
  }
  function winnerOf(w, mark) { return '<div class="list dk-aw-list">' + readRow(w, mark) + "</div>"; }

  /* ---------- Week: Players of the Week ---------- */
  function weekHtml(d) {
    var w = weekOf(d);
    if (!w) return stateBox("muted", "No week has started", "Players of the Week begin with the first week of " + esc(d.season.name) + ". A week's candidates appear here once its last game ends.");
    var pick = '<div class="field dk-aw-field"><label for="dkAwWeek">Week</label><select class="input" id="dkAwWeek">' + d.weeks.map(function (x) {
      return '<option value="' + x.week + '"' + (x.week === w.week ? " selected" : "") + ">Week " + x.week + (x.named ? ", named" : x.done ? ", to pick" : ", in play") + "</option>"; }).join("") + "</select></div>";
    var at = esc(M.etDateTime(w.names_at));
    var say = w.named ? "Monday named Week " + w.week + "'s Players of the Week. They are on the record, on the Awards page and in #news."
      : w.done ? "Monday names Week " + w.week + " on " + at + ". Pick one player at each position before then, or Monday names the first place (Rule 9.1). Your picks stay on this desk until Monday."
      : "Week " + w.week + " is still being played. Its candidates appear once its last game ends, and Monday names it on " + at + ".";
    var body = !w.done && !w.named ? "" : '<div class="dk-aw-grid">' + w.groups.map(function (g) {
      var what = POTW[g.award], id = "dkAw-" + g.award;
      if (w.named) return section(id, "Named", what, "", g.winner ? winnerOf(g.winner, g.winner.decided_by === "office" ? "Picked here" : "First place") : '<p class="t-foot dk-aw-none">Nobody qualified this week.</p>');
      return section(id, stateOf(g.picks.length, false), what, "", pickList({ award: g.award, period: w.week, what: what + " for Week " + w.week,
        none: "Nobody has played three games at one position this week yet, so there is no one to name (Rule 9.1)." }, g.candidates, g.picks));
    }).join("") + "</div>";
    return '<div class="dk-aw-head">' + pick + '<p class="dk-aw-say">' + say + "</p></div>" + body;
  }

  /* ---------- Month: Player of the Month ---------- */
  function monthHtml(d) {
    var m = monthOf(d);
    if (!m) return stateBox("muted", "No month has started", "The Player of the Month is named once each month of the regular season ends (Rule 9.4).");
    var pick = '<div class="field dk-aw-field"><label for="dkAwMonth">Month</label><select class="input" id="dkAwMonth">' + d.months.map(function (x) {
      return '<option value="' + x.month + '"' + (x.month === m.month ? " selected" : "") + ">" + esc(x.label) + (x.winner ? ", published" : x.done ? ", to pick" : ", in play") + "</option>"; }).join("") + "</select></div>";
    var what = "Player of the Month for " + m.label, o = { award: "potm", period: m.month, what: what, none: "Nobody played three games in " + m.label + "." };
    var say = m.winner ? "Published. It is on the record, on the Awards page and in #news."
      : m.done ? "Ranked by the Three Stars score over the month's games, at least three of them. Pick one, then publish it on the site and in #news (Rule 9.4)."
      : esc(m.label) + " is still being played. Its candidates appear once its last game ends.";
    var inner = m.winner ? winnerOf(m.winner, "Published") : m.done ? pickList(o, m.candidates, m.picks) : "";
    var foot = m.winner || !m.done ? "" : publishBtn("potm", m.month, what, m.picks.length === 1, "Pick the winner first.");
    return '<div class="dk-aw-head">' + pick + '<p class="dk-aw-say">' + say + "</p></div>" + (inner || foot ? section("dkAw-potm", stateOf(m.picks.length, m.winner), what, "", inner, foot) : "");
  }

  /* ---------- Season: the finalists and the single awards ---------- */
  function seasonHtml(d) {
    var fin = d.awards.filter(function (a) { return a.kind === "finalists"; }), one = d.awards.filter(function (a) { return a.kind === "single"; });
    var s1 = fin[0] && !fin[0].finalists_on;
    return '<div class="dk-aw-head"><p class="dk-aw-say">' + (s1 ? "Season " + esc(seasonNo()) + " voted on its awards without finalists (Rule 9.2)." :
        "Members vote on each of these four awards among the three to five finalists named here (Rule 9.2). Naming them opens the vote and posts the list on the site and in #news.") +
        /* v6.06: the votes are counted and an award is finalized in the Control Center, a commissioner's page, which links here */
        (S2.has("commish") ? ' <a href="#/control">The vote count is in the Control Center.</a>' : "") + "</p></div>" +
      '<div class="dk-aw-grid">' + fin.map(finCard).join("") + "</div>" +
      '<div class="dk-aw-head dk-mt"><p class="dk-aw-say">Picked here and published on the site and in #news (Rule 9.4). The Playoff MVP once the final is decided. The rest once the regular season ends.</p></div>' +
      '<div class="dk-aw-grid">' + one.map(oneCard).join("") + "</div>";
  }
  function finCard(a) {
    var id = "dkAw-" + a.award, n = a.picks.length;
    if (!a.finalists_on) return section(id, "Voted", a.label, "", a.winner ? winnerOf(a.winner, "Voted") : '<p class="t-foot dk-aw-none">Not decided.</p>');
    if (a.winner) return section(id, "Voted", a.label, "The members' vote decided it.", winnerOf(a.winner, "Winner"));
    if (a.published_at) return section(id, "Finalists named", a.label, "Named " + esc(M.etDateTime(a.published_at)) + ". Members are voting.",
      '<div class="list dk-aw-list">' + a.picks.slice().sort(byTag).map(function (k) { return readRow(k, ""); }).join("") + "</div>");
    var o = { award: a.award, period: null, what: a.label, multi: true, none: "No player is eligible yet: a finalist plays on a club and reaches their playoff floor (Rule 9.3)." };
    var count = n === 0 ? "No finalist named yet." : (n === 1 ? "One finalist" : S2.words(n, "zero").replace(/^./, function (x) { return x.toUpperCase(); }) + " finalists") + " of three to five.";
    return section(id, stateOf(n, false), a.label, esc(WHY[a.award]) + " " + count, pickList(o, a.candidates, a.picks),
      publishBtn(a.award, null, a.label + " finalists", a.ready && n >= 3 && n <= 5, a.why_not || (n < 3 ? "Name at least three finalists first." : "Name at most five finalists."), "Name the finalists"));
  }
  function oneCard(a) {
    var id = "dkAw-" + a.award;
    if (a.winner) return section(id, "Published", a.label, "Published " + esc(M.etDateTime(a.published_at || "")) + ".", winnerOf(a.winner, ""));
    var o = { award: a.award, period: null, what: a.label, none: a.award === "most_improved" && seasonNo() === 1 ? "A first season has no earlier season to improve on." : "No candidate yet." };
    return section(id, stateOf(a.picks.length, false), a.label, esc(WHY[a.award]), pickList(o, a.candidates, a.picks),
      publishBtn(a.award, null, a.label, a.ready && a.picks.length === 1, a.why_not || "Pick the winner first."));
  }
  function byTag(x, y) { return String(x.tag).toLowerCase() < String(y.tag).toLowerCase() ? -1 : String(x.tag).toLowerCase() > String(y.tag).toLowerCase() ? 1 : (x.place || 0) - (y.place || 0); }

  /* ---------- All-CGHL: two teams of six, in rink order ---------- */
  function teamsHtml(d) {
    var a = d.awards.filter(function (x) { return x.award === "all_cghl"; })[0];
    if (!a) return stateBox("err", "The All-CGHL Teams did not load", "The league's answer has no All-CGHL Teams, so nothing here can be read as empty. Reload the page.");
    var at = {}; a.picks.forEach(function (k) { at[k.slot] = k; });
    var on = {}; a.picks.forEach(function (k) { on[k.profile_id] = k; });
    var pub = !!a.published_at, n = a.picks.length;
    var team = function (t) {
      var placed = a.picks.filter(function (k) { return k.slot.charAt(0) === String(t); }).length;
      return '<section class="dk-aw-sec" aria-labelledby="dkAwT' + t + 'H">' + secHead({ id: "dkAwT" + t + "H", k: pub ? "Published" : placed + " of 6 placed", h: TEAM[t], sm: true }) +
        '<div class="list dk-aw-list">' + SPOTS.map(function (s) {
          var k = at[t + s[0]], pos = esc(s[1]);
          /* an open place takes focus from a script (tabindex -1), so Take off leaves the keyboard on the place it opened */
          if (!k) return '<div class="row dk-aw-row dk-aw-open" data-row="' + esc("all_cghl|" + t + s[0]) + '" tabindex="-1"><span class="dk-aw-pos" title="' + esc(M.POS_NAME[s[1]]) + '">' + pos + '</span><span class="grow"><span class="sub">Open</span></span></div>';
          return '<div class="row dk-aw-row" data-row="' + esc("all_cghl|" + t + s[0]) + '"><span class="dk-aw-pos" title="' + esc(M.POS_NAME[s[1]]) + '">' + pos + "</span>" +
            '<span class="grow"><span class="title">' + esc(k.tag) + clubOf(k) + '</span><span class="sub">' + esc(k.stat_line) + "</span></span>" +
            (pub ? "" : '<button type="button" class="btn sm secondary"' + btnData("aw-unpick", "all_cghl", null, t + s[0], k.profile_id, k.tag, TEAM[t] + " " + M.POS_NAME[s[1]]) + ' data-pick="' + esc(k.id) + '">Take off</button>') + "</div>";
        }).join("") + "</div></section>";
    };
    var head = '<div class="dk-aw-head"><p class="dk-aw-say">' + (pub ? "Published " + esc(M.etDateTime(a.published_at)) + ". Both teams are on the record, on the Awards page and in #news."
      : "Each player once, at the position they played most and past their playoff floor there: forwards by points a game, defensemen as the Best Defenseman's finalists, goaltenders by save percentage. Two defensemen a team. " + (n === 12 ? "Every place is filled." : (12 - n === 1 ? "One place is" : S2.words(12 - n, "zero").replace(/^./, function (x) { return x.toUpperCase(); }) + " places are") + " still open.") + " Publish both teams together on the site and in #news (Rule 9.4).") + "</p></div>";
    var teams = '<div class="dk-aw-grid dk-aw-teams">' + team(1) + team(2) + "</div>";
    if (pub) return head + teams;
    var pos = ["LW", "C", "RW", "D", "G"].map(function (p) {
      var list = a.candidates.filter(function (c) { return c.slot === p; });
      return section("dkAwP-" + p, "Candidates", M.POS_NAME[p], "", !list.length ? '<p class="t-foot dk-aw-none">No ' + esc(M.POS_NAME[p].toLowerCase()) + " has reached the playoff floor yet.</p>" :
        '<div class="list dk-aw-list">' + list.map(function (c) { return teamRow(c, on[c.profile_id], at); }).join("") + "</div>");
    }).join("");
    return head + teams + '<div class="dk-aw-grid dk-mt">' + pos + "</div>" +
      '<div class="dk-aw-foot dk-mt">' + publishBtn("all_cghl", null, "the All-CGHL Teams", a.ready && n === 12, a.why_not || "Fill all twelve places first.", "Publish both teams") + "</div>";
  }
  /* a candidate for the teams: where they are, or a button for each team. A defenseman fills the team's first open
     defense place; with both filled the button says so, and a place is freed with Take off */
  function teamRow(c, k, at) {
    var spot = function (t) { return c.slot === "D" ? (!at[t + "D1"] ? "D1" : !at[t + "D2"] ? "D2" : null) : c.slot; };
    /* on a team: which one, and its Take off, where the buttons were, so the keyboard stays in the row */
    var trail = k ? '<span class="t-foot">' + esc(TEAM[k.slot.charAt(0)]) + '</span><button type="button" class="btn sm secondary"' +
      btnData("aw-unpick", "all_cghl", null, k.slot, k.profile_id, k.tag, TEAM[k.slot.charAt(0)] + " " + M.POS_NAME[c.slot]) + ' data-pick="' + esc(k.id) + '">Take off</button>' : [1, 2].map(function (t) {
      var s = spot(t), what = TEAM[t] + " " + M.POS_NAME[c.slot];
      if (!s) return '<button type="button" class="btn sm secondary" disabled title="Both ' + esc(TEAM[t]) + ' defense places are filled. Take one off first.">' + (t === 1 ? "First" : "Second") + "</button>";
      return '<button type="button" class="btn sm secondary" aria-label="' + esc("Put " + c.tag + " on the " + what + (at[t + s] ? ", in place of " + at[t + s].tag : "")) + '"' +
        btnData("aw-pick", "all_cghl", null, t + s, c.profile_id, c.tag, what) + ">" + (t === 1 ? "First" : "Second") + "</button>";
    }).join("");
    return '<div class="row dk-aw-row' + (k ? " on" : "") + '" data-row="' + esc("all_cghl|" + c.slot + "|" + c.profile_id) + '">' + placeOf(c) +
      '<span class="grow"><span class="title">' + esc(c.tag) + clubOf(c) + '</span><span class="sub">' + esc(c.stat_line) + "</span></span>" +
      '<span class="dk-aw-two">' + trail + "</span></div>";
  }

  /* ---------- Publish: the story, word for word, before anything posts ---------- */
  function publishBtn(award, period, what, ok, why, label) {
    return '<button type="button" class="btn sm"' + (ok ? btnData("aw-publish", award, period, "", "", "", what) : ' disabled aria-disabled="true"') + ">" + esc(label || "Publish") + "</button>" +
      (ok ? '<span class="t-foot">Posts on the site and in #news.</span>' : '<span class="t-foot">' + esc(why) + "</span>");
  }
  /* award_publish's words (sql/2026-12-17-awards-desk-v583.sql): "<player> (<club>), <line>." a line, the All-CGHL lines
     led by the position, finalists by name. Each pick's line is the board's as the desk read it, else the line kept with
     the pick.
     shortcut: Publish reads every line from the board once more, so a box score corrected after the desk was last read
     posts its corrected numbers, which this sheet does not show; revisit if a correction ever lands between the two */
  function storyOf(award, period) {
    var d = AW.data, n = seasonNo(), line = function (k) { return k.tag + (k.club ? " (" + k.club + ")" : "") + ", " + k.stat_line + "."; };
    var cur = function (k, cands) { var c = cands.filter(function (x) { return x.profile_id === k.profile_id && (!k.slot || x.slot === k.slot.slice(1).replace(/[12]$/, "")); })[0]; return c ? Object.assign({}, k, { stat_line: c.stat_line, club: c.club || k.club }) : k; };
    if (award === "potm") {
      var m = d.months.filter(function (x) { return x.month === period; })[0], k = cur(m.picks[0], m.candidates);
      return [{ title: k.tag + " named Player of the Month for " + m.label, lines: [line(k)] }];
    }
    var a = d.awards.filter(function (x) { return x.award === award; })[0];
    var picks = a.picks.map(function (k) { return cur(k, a.candidates); });
    if (a.kind === "finalists") return [{ title: "Season " + n + " " + a.label + " finalists", lines: picks.slice().sort(byTag).map(line) }];
    if (award === "all_cghl") return [1, 2].map(function (t) {
      return { title: "All-CGHL " + TEAM[t] + ": Season " + n, lines: SPOTS.map(function (s) { return picks.filter(function (k) { return k.slot === t + s[0]; })[0]; }).filter(Boolean)
        .map(function (k) { return k.slot.slice(1).replace(/[12]$/, "") + " " + line(k); }) };
    });
    return [{ title: picks[0].tag + " named " + NAMED[award], lines: [line(picks[0])] }];
  }
  function storyHtml(S) {
    return '<p class="t-foot">On the site and in #news, exactly as below. Published is final: it goes on the record and on the Awards page.</p>' + S.map(function (s) {
      return '<div class="dk-aw-story"><p class="dk-aw-story-t">' + esc(s.title) + "</p>" + s.lines.map(function (l) { return "<p>" + esc(l) + "</p>"; }).join("") + "</div>";
    }).join("");
  }

  /* ---------- the writes ---------- */
  /* busy while its write is out (the site's aria-busy, which keeps keyboard focus on it, v5.66); every answer reads the
     desk again, so what is drawn is the database's. An answer that lands after another member signed in is dropped. A
     refusal is said in the database's own words in the toast, as every desk write says one (no console error: the
     database answered) */
  function hold(o, on) { var k = key(o.act, o.award, o.period, o.slot, o.pid); if (on) AW.busy[k] = 1; else delete AW.busy[k]; }
  function busyBtn(btn) { btn.disabled = true; btn.setAttribute("aria-busy", "true"); }
  function failed(o, w0) {
    return function (e) {
      if (AW.who !== w0) return;
      hold(o, false);
      S2.toast(e.message || "The league did not take it.", "err");
      load();
    };
  }
  function args(o, extra) { return Object.assign({ p_season: seasonId(), p_award: o.award, p_period: o.period }, extra || {}); }
  function pick(o, btn) {
    var w0 = AW.who; hold(o, true); busyBtn(btn);
    S2.write("award_pick", args(o, { p_slot: o.slot || "", p_profile: o.pid })).then(function (res) {
      if (AW.who !== w0) return;
      var r = (res && res.data) || {};
      hold(o, false); load();
      if (r.unchanged) return;
      S2.toast((o.award === "all_cghl" ? "Put " + o.tag + " on the " + o.what : o.award.indexOf("finalist_") === 0 ? "Named " + o.tag + " a finalist for " + o.what : "Picked " + o.tag + " for " + o.what) + ".", "ok",
        { group: "aw", action: { label: "Undo", key: "z", run: function () { undoPick(o, r, w0); } } });
    }, failed(o, w0));
  }
  /* Undo puts back what the pick replaced, in its own place. v5.88 (v5.59's rule, tools/late-writes-member-v559.test.cjs):
     the put-back goes out only once the take-back lands, so both name the member who pressed Undo (who, opts.as), never
     one who signed in on this browser meanwhile */
  function undoPick(o, r, w0) {
    if (AW.who !== w0) return;
    var who = S2.pressedBy();
    S2.write("award_unpick", { p_pick: r.id }, { as: who }).then(function () {
      return r.replaced ? S2.write("award_pick", args(o, { p_slot: r.replaced.slot || "", p_profile: r.replaced.profile_id }), { as: who }) : null;
    }).then(function () { if (AW.who === w0) load(); }, failed({ act: "undo", award: o.award }, w0));
  }
  function unpick(o, btn) {
    var w0 = AW.who; hold(o, true); busyBtn(btn);
    S2.write("award_unpick", { p_pick: btn.getAttribute("data-pick") }).then(function () {
      if (AW.who !== w0) return;
      hold(o, false); load();
      S2.toast("Took " + o.tag + (o.award.indexOf("finalist_") === 0 ? " off the " + o.what + " finalists" : o.award === "all_cghl" ? " off the " + o.what : " back as the pick for " + o.what) + ".", "ok",
        { group: "aw", action: { label: "Undo", key: "z", run: function () {
          if (AW.who !== w0) return;
          S2.write("award_pick", args(o, { p_slot: o.slot || "", p_profile: o.pid })).then(function () { if (AW.who === w0) load(); }, failed({ act: "undo", award: o.award }, w0));
        } } });
    }, failed(o, w0));
  }
  function publish(o, btn) {
    var S; try { S = storyOf(o.award, o.period); } catch (e) { console.error("Staff Desk awards: the story could not be drawn", e); S2.toast("The story could not be drawn, so nothing was published. Reload the page and try again.", "err"); return; }
    /* the award's name: where focus goes once the published section has no button to come back to */
    var head = function () { return $("#" + (o.award === "all_cghl" ? "dkAwT1H" : "dkAw-" + o.award + "H")); };
    DESK.confirmSheet({ title: "Publish " + o.what + "?", body: storyHtml(S), ok: "Publish", focus: function () { return btn.isConnected ? btn : head(); },
      onOk: function () {
        var w0 = AW.who; hold(o, true); if (btn.isConnected) busyBtn(btn);
        S2.write("award_publish", args(o), { sections: ["news", "honors"] }).then(function () {
          if (AW.who !== w0) return;
          hold(o, false);
          S2.toast("Published on the site and in #news.", "ok");
          /* the button is gone from the published section: focus goes to the award's name, never to the page */
          return load().then(function () {
            var root = $("#dkAw"), a = document.activeElement, h = head();
            if (root && h && (!a || a === document.body || a === root || !root.contains(a))) DESK.landOn(h);
          });
        }, failed(o, w0));
      } });
  }

  /* ---------- the pane and its handlers ---------- */
  function bodyHtml() {
    if (AW.state === "error") return stateBox("err", "The awards did not load", esc((AW.err && AW.err.message) || "The league did not answer.") + " Nothing here can be read as empty until it loads.", '<button type="button" class="btn sm secondary" data-act="aw-retry">Try again</button>');
    if (AW.state !== "ready") return stateBox("wait", "Loading the awards", "Every award's candidates and picks for " + esc(M.view.name) + ".");
    var d = AW.data, tab = tabNow(d);
    /* v6.15 (nav-20): the sections are a row of the desk's own views (.dk-views, as Cases, Games, Applications and People
       switch theirs). It was the kit's segmented pill, the one pane on the desk with a different control. The id and
       each button's data-v are as they were */
    return '<div class="dk-views" id="dkAwSeg" role="group" aria-label="Awards">' + TABS.map(function (t) {
      return '<button type="button" class="dk-chip" data-v="' + t[0] + '" aria-pressed="' + (t[0] === tab) + '">' + t[1] + "</button>"; }).join("") + "</div>" +
      '<div id="dkAwBody">' + sectionHtml(d, tab) + "</div>";
  }
  function sectionHtml(d, tab) { return tab === "week" ? weekHtml(d) : tab === "month" ? monthHtml(d) : tab === "season" ? seasonHtml(d) : teamsHtml(d); }
  function pane(r) {
    if (!DESK.may("awards")) return stateBox("lock", "For the commissioners and the Statistics manager", "The Awards desk opens to a commissioner and to the manager of the Statistics and imports committee (Rule S2.8). What it publishes is on the Awards page.");
    fresh();
    var q = (r && r.q) || {};
    if (TABS.some(function (t) { return t[0] === q.aw; })) AW.tab = q.aw;
    if (q.wk) AW.wk = +q.wk || null;
    if (q.mo) AW.mo = +q.mo || null;
    ensure();
    return '<div class="' + DESK.R + '" id="dkAw">' + bodyHtml() + "</div>";
  }
  /* the pane listens on its own root, drawn again with the desk (swapTo) and kept through its own repaints; the row of
     views switches sections at once (no motion: a control used many times a visit), and the address follows */
  function mount() {
    var root = $("#dkAw"); if (!root) return;
    if (!root.dataset.bound) { root.dataset.bound = "1"; root.addEventListener("click", click); root.addEventListener("change", change); }
  }
  /* v6.15 (nav-20): a press on the row of views (bodyHtml), marked as the desk's other rows mark theirs */
  function showSection(v) {
    AW.tab = v; history.replaceState(history.state, "", address());
    DESK.$$("#dkAwSeg [data-v]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.v === v)); });
    var host = $("#dkAwBody"); if (host && AW.data) S2.keepFocus(function () { host.innerHTML = sectionHtml(AW.data, v); }, $("#dkAw"));
  }
  function repaint() {
    var root = $("#dkAw"); if (!root) return;
    S2.keepFocus(function () { root.innerHTML = bodyHtml(); }, root);
    var sub = $("#dkSub"); if (sub && DESK.st.view === "awards") sub.innerHTML = lede();
    mount();
  }
  function retry() { if (AW.p) return; AW.state = "idle"; AW.err = null; load(); repaint(); }
  /* a picked week or month redraws its section and leaves the picker that has focus alone */
  function change(e) {
    var id = e.target.id; if (id !== "dkAwWeek" && id !== "dkAwMonth") return false;
    if (id === "dkAwWeek") AW.wk = +e.target.value || null; else AW.mo = +e.target.value || null;
    history.replaceState(history.state, "", address());
    var host = $("#dkAwBody"); if (host && AW.data) S2.keepFocus(function () { host.innerHTML = sectionHtml(AW.data, tabNow(AW.data)); }, $("#dkAw"));
    return true;
  }
  function click(e) {
    var view = e.target.closest("#dkAwSeg [data-v]");
    if (view) { if (view.getAttribute("aria-pressed") !== "true") showSection(view.dataset.v); return true; }
    var t = e.target.closest('[data-act^="aw-"]'), root = $("#dkAw");
    if (!t || !root || !root.contains(t)) return false;
    var a = t.getAttribute("data-act");
    if (a === "aw-retry") { retry(); return true; }
    if (t.disabled) return true;
    var o = { act: a, award: t.getAttribute("data-award"), period: t.getAttribute("data-period") ? +t.getAttribute("data-period") : null, slot: t.getAttribute("data-slot") || "",
      pid: t.getAttribute("data-pid"), tag: t.getAttribute("data-tag"), what: t.getAttribute("data-what") };
    if (a === "aw-pick") pick(o, t);
    else if (a === "aw-unpick") unpick(o, t);
    else if (a === "aw-publish") publish(o, t);
    return true;
  }
  /* the pulse: an award published from another desk, or Monday naming a week, re-reads the desk on screen */
  S2.live.on("news", function () {
    if (DESK.st.view !== "awards" || !$("#dkAw") || AW.p || AW.state !== "ready") return;
    load();
  });

  S2._deskawards = { pane: pane, mount: mount, lede: lede };
})();
