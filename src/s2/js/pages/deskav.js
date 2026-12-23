/* =====================================================================================================================
   Staff Desk: Availability (v5.72). Every club's week, read-only, and the training camp requests its management made.
   desk.js keeps the rail, the gate, the lede and the routing, and forwards the pane, its mount, its one change handler
   and its Try again here, as it does for the Game desk (js/pages/gamedesk.js).

   Commissioner, 2026-12-17: "In the staff desk, I would like staff to have the ability to see a read-only version of
   every teams' availability submissions. I would also like this page to hold info on TCs that are being used. If a team
   requests a TC or a TC has been used for that week, I want it to be shown here. Separate teams via a dropdown, and
   list the TCs for each team below the main availability graphs separated by day so it is easier to see why the TC
   took a spot from if that was the case."
   v5.78, commissioner, 2026-12-17: "Can you also show what the game lineups were for the completed games per day and the
   scheduled lineups for the coming days of the week?" Between the grid and the requests, the six the club filed for each of
   the week's games, a table a night (luHtml).
   v5.80, commissioner, 2026-12-17: "A team MUST play a roster player over a training camp player regardless of position
   as long as they are available", and the same day: "there is no position lock, so any player can play any position".
   Each training camp request says how many of the club's rostered players said Available for its game (a club asks for
   a camp player only for a game with fewer than six, Rule S2.5), and an accepted camp player on the filed six names
   every rostered player who said Available and was not dressed, at any position. Can ice a lineup counts any six
   (hq.js canIce).
   v5.81, commissioner, 2026-12-17, of a camp player's line as it read before v5.80 ("Club defensemen not dressed: ..."):
   "I want every players who marked availability to be shown, not just defensemen but I also want the skipped over roster
   players to be shown more prominently so it is easier for staff to identify which roster players were benched over a tc
   player". An accepted camp player on the filed six lists every rostered player not dressed for the game, at any position,
   with their answer (notDressed), and a request whose camp player went in ahead of one who said Available opens with them,
   by name and position, in Team HQ's callout (benchHtml).
   v5.85 (Rule S2.5; commissioner, 2026-12-17, "Approve all (a)": a pool player "may be requested only for a game in which,
   when the request is made, fewer than six (6) of the club's eligible rostered players have said they are available"):
   each request's count and its mark are the database's, taken as the request was written (askLine). Until v5.85 the desk
   counted the answers as they stood when it read them, so an answer given after a request could mark it, and a request
   that ended unplayed was never marked.

   One definition of availability: Team HQ draws the grid (S2._hq.gridFor: the same cells, words and Can ice a lineup
   count, from the club's own players, one suspended now drawn apart and left out on a night with a game still to come,
   as Team HQ leaves them out: rosterAt and soonOn, v5.85), names the nights and the deadline (byNight, nightSeg,
   dueOf), and the lineup layer reads every answer and every filed six (S2.lineups.avGame, slotsOf); a request's count
   is the database's reading of the same answers (public.available_for_game, v5.85). Nothing here writes.
   Who sees it: the desk's gate (desk.js lvGate: the database's is_staff() or is_commissioner(), both of which read the
   ban), and the three tables' own row security, which answers these reads in full only to league staff, commissioners
   and the club itself (a camp request until the night's lineup lock, Rule S2.5); the counts taken at each request, league
   staff and the commissioners alone (public.market_pool_request_counts, v5.85).
   The rows are the players on the club at each game, from their tenures (Rule S2.4), so a past week shows the club as
   it was: a game outside a player's time on the club reads "Not on the club for this game", never an answer owed.
   ===================================================================================================================== */
(function () {
  "use strict";
  var S2 = window.S2;
  var DESK = S2._desk, HQ = S2._hq, LU = S2.lineups;
  var M = DESK.M, $ = DESK.$, esc = DESK.esc, plural = DESK.plural, secHead = DESK.secHead, stateBox = DESK.stateBox;

  /* what is on screen and what was read. The address carries the club, week and night
     (#/desk?tab=availability&club=BOS&wk=w1&night=2026-12-16), so a reload and Back land on them; a staff alert's link
     names a game instead (g=<id>) for its week and night. Reads are kept per club and week for the member signed in
     (v5.59: a read answers only the member it was asked for; another sign-in starts over) */
  var AV = { code: null, wk: null, night: null, who: null, reads: {} };
  function who() { return (S2.session && S2.session.profileId) || null; }
  function reads() { var w = who(); if (AV.who !== w) { AV.who = w; AV.reads = {}; } return AV.reads; }
  function seasonId() { var s = M.control && M.control.season(M.view.season); return (s && s.settings && s.settings.id) || null; }
  /* the ONE read door (js/live.js S2.rd): an empty answer always means the league answered empty */
  function rd(q) { return S2.rd(q, { list: true, offline: "Not connected to the league, so this week's availability cannot be read. Reload the page and try again." }); }

  /* ---------- clubs, weeks and nights ---------- */
  function clubs() { return M.teams.slice().sort(function (a, b) { return a.full.localeCompare(b.full); }); }
  /* the club's weeks in order, each with its games, keyed as availability is stored (js/pages/lineups.js weekKey) */
  function weeksOf(code) {
    var out = [], at = {};
    HQ.clubGames(code).slice().sort(function (a, b) { return Date.parse(a.at) - Date.parse(b.at); }).forEach(function (g) {
      var k = LU.weekKey(g); if (!(k in at)) { at[k] = out.length; out.push({ key: k, games: [] }); } out[at[k]].games.push(g);
    });
    return out;
  }
  function weekLabel(w) {
    var a = w.games[0], b = w.games[w.games.length - 1], d1 = M.etMonthDay(a.at), d2 = M.etMonthDay(b.at);
    var name = a.stage === "playoff" ? "Playoff week " : a.stage === "preseason" ? "Pre-season week " : "Week ";
    return name + a.week + ", " + (d1 === d2 ? d1 : d1 + " to " + (d1.split(" ")[0] === d2.split(" ")[0] ? d2.split(" ")[1] : d2));
  }
  /* the club, week and night on screen: the address first, then what was on screen, then the club's next game week (Team
     HQ's weekGames) or else its last, and in it the first night with a game still to play */
  function resolve(q) {
    var list = clubs(), has = function (c) { return list.some(function (t) { return t.code === c; }); };
    var g = q.g ? M.game(q.g) : null, code = String(q.club || "").toUpperCase();
    if (!has(code)) code = g && has(g.home) ? g.home : has(AV.code) ? AV.code : list[0] ? list[0].code : null;
    if (!code) return null;
    var ws = weeksOf(code), mine = g && (g.home === code || g.away === code) ? g : null;
    var wk = mine ? LU.weekKey(mine) : q.wk || (code === AV.code ? AV.wk : null), w = ws.filter(function (x) { return x.key === wk; })[0];
    if (!w) { var up = HQ.weekGames(code)[0]; w = (up && ws.filter(function (x) { return x.key === LU.weekKey(up); })[0]) || ws[ws.length - 1] || null; }
    var nights = w ? HQ.byNight(w.games) : [], night = mine ? mine.night : q.night || (code === AV.code && w && w.key === AV.wk ? AV.night : null);
    var n = nights.filter(function (x) { return x.night === night; })[0] ||
      nights.filter(function (x) { return x.games.some(function (y) { return y.state === "upcoming"; }); })[0] || nights[0] || null;
    AV.code = code; AV.wk = w ? w.key : null; AV.night = n ? n.night : null;
    return { code: code, team: M.team(code), ws: ws, w: w, nights: nights, n: n };
  }
  function here() { return resolve({ club: AV.code, wk: AV.wk, night: AV.night }); }
  function address() { return "#/desk?tab=availability&club=" + AV.code + (AV.wk ? "&wk=" + AV.wk : "") + (AV.night ? "&night=" + AV.night : ""); }

  /* ---------- who was on the club ---------- */
  /* on the club at a game: a tenure at the club that began by puck drop and had not ended by it (Rule S2.4). A player the
     roster lists with no tenure at the club at all (a tenure read behind the roster) counts as on it, as Team HQ draws them */
  function tenAt(p, code, at) {
    var t = Date.parse(at), ts = (p.tenures || []).filter(function (x) { return x.club === code; });
    if (!ts.length) return p.rostered && p.club === code ? { squad: p.squad } : null;
    return ts.filter(function (x) { return Date.parse(x.from) <= t && (!x.to || Date.parse(x.to) > t); })[0] || null;
  }
  function ownOf(code, games) { return M.players.filter(function (p) { return games.some(function (g) { return tenAt(p, code, g.at); }); }).sort(M.byRink); }
  /* a camp player the league read may not list (no sign-up, line or rating) is named from the members list */
  function person(pid) {
    var p = M.player(pid); if (p) return p;
    var m = M.members.filter(function (x) { return x.id === pid; })[0];
    return { id: pid, tag: m ? m.tag : "A member", pos: "", unit: null, num: null, tenures: [] };
  }
  function guest(R, gid, pid) { return R.rq.some(function (q) { return q.status === "accepted" && q.game_id === gid && q.profile_id === pid; }); }
  /* a player's answer for a game, or "off" for a game they were neither on the club for nor accepted as a camp player */
  function avFn(x, R) { return function (p, g) { return tenAt(p, x.code, g.at) || guest(R, g.id, p.id) ? LU.avGame(R.av[p.id], g) : "off"; }; }
  /* v5.80: the club's rostered players for a game, on the club at its puck drop and not as a camp player: the players its
     lineup dresses before any camp player (Rule S2.5). The grid's count and its total (dress) and the training camp section
     read this one list; of it, the ones not on the six filed for it (sheetOf; v5.81: notDressed, each with their answer), and
     of those, the ones who said Available for the game (v5.81: spotOf's bench, which the callout draws and the section's head
     counts through overRoster). A request's own count and mark do not read it (v5.85: askLine, askMark).
     v5.85 (ninth review): a player suspended now (a running suspension from play, which v5.84 marks p.suspended and Team
     HQ's grid, count and lineup builder leave out) is not one of them for a game still to come, so the desk's count, its
     callout and the players not dressed agree with Team HQ's; the grid draws them apart (gridHtml).
     v5.85 (tenth review): and for every game of a night with a game still to come (soonOn), one begun that night
     included: the grid draws a night's rows once, so a begun game's count kept a player its rows showed under Team HQ's
     heading for them. Team HQ shows only games still to come, so it never meets such a night.
     shortcut: a night whose games have all begun counts every rostered player, one a suspension covered then included
     (the league read's M.suspensions says only whether a suspension runs now, not which games it covers, which the
     database's suspension_running_at decides; a request's count, the database's since v5.85, leaves out a player
     suspended or banned when it was made), revisit when the read carries a suspension per game */
  function soonOn(x, night) { return x.w.games.some(function (h) { return h.night === night && h.state === "upcoming"; }); }
  function rosterAt(x, g) { var soon = soonOn(x, g.night); return ownOf(x.code, [g]).filter(function (p) { return tenAt(p, x.code, g.at).squad !== "tc" && !(soon && p.suspended); }); }
  /* v5.81: each of them not on the six filed for the game, with their answer, in the order staff read them: those who said
     Available (each one a camp player on the six went in ahead of, Rule S2.5), then those who gave no answer, then those who
     said they were not available, in rink order within each (ownOf) */
  function notDressed(x, R, g, L) {
    var on = {}, av = avFn(x, R), rank = function (a) { return a === "yes" ? 0 : a === "no" ? 2 : 1; };
    HQ.SLOTS.forEach(function (s) { if (L.slots[s]) on[L.slots[s]] = 1; });
    return rosterAt(x, g).filter(function (p) { return !on[p.id]; }).map(function (p, i) { return { p: p, a: av(p, g), i: i }; })
      .sort(function (m, n) { return rank(m.a) - rank(n.a) || m.i - n.i; });
  }

  /* ---------- the read ---------- */
  /* one read for the club's week: its training camp requests in every state, its filed sheets and its players' answers,
     then the answers of a camp player who accepted, when the club has one, and the counts taken at its requests
     (v5.85). Fails loud: a week that could not be read is
     never drawn as empty, and a failed re-read keeps what was drawn and says so */
  function recOf(x) { var S = reads(), k = x.code + "|" + x.w.key; return S[k] || (S[k] = { key: k, state: "idle", at: 0, p: null, err: null, rq: [], lu: {}, av: {}, ask: {} }); }
  /* read when the pane draws, unless this week was read in the last minute (a camp request's change re-reads it at once) */
  function ensure(x) {
    if (!x || !x.w) return;
    var R = recOf(x);
    if (R.p || (R.state === "ready" && Date.now() - R.at < 60000)) return;
    load(x, R);
  }
  function load(x, R) {
    var sid = seasonId(), tid = S2.lobby.teamId(x.code), ids = x.w.games.map(function (g) { return g.id; }), wk = x.w.key, w0 = AV.who;
    /* a failure keeps a week already drawn and says so; a week never drawn shows the failure with Try again */
    var failed = function (e) {
      console.error("Staff Desk availability: the week could not be read", e);
      if (R.state === "ready") S2.toast("This week's availability could not be read again: " + e.message + " What is shown may be out of date.", "err");
      else { R.state = "error"; R.err = e; }
      repaint(R.key);
    };
    if (!sid || !tid) return failed(new Error("This club or season has no league record to read availability from."));
    if (R.state !== "ready") R.state = "loading";
    var own = ownOf(x.code, x.w.games).map(function (p) { return p.id; });
    var avOf = function (pids) { return pids.length ? rd(function (c) { return c.from("availability").select("profile_id,nights").eq("season_id", sid).eq("week_key", wk).in("profile_id", pids); }) : Promise.resolve([]); };
    var p = R.p = Promise.all([
      rd(function (c) { return c.from("market_pool_requests").select("id,game_id,profile_id,status,created_at,answered_at,ended_at,note").eq("team_id", tid).in("game_id", ids); }),
      /* v6.13 (mirror-lineups-v1): updated_at, so a sheet the league took a player off after the deadline reads "Open spot"
         here as in Team HQ, never "Forfeit: no lineup" (hq.js planState reads L.at) */
      rd(function (c) { return c.from("game_lineups").select("game_id,center,lw,rw,ld,rd,goalie,updated_at").eq("team_id", tid).in("game_id", ids); }),
      avOf(own)
    ]).then(function (y) {
      var camp = [], qids = y[0].map(function (q) { return q.id; });
      y[0].forEach(function (q) { if (q.status === "accepted" && own.indexOf(q.profile_id) < 0 && camp.indexOf(q.profile_id) < 0) camp.push(q.profile_id); });
      /* v5.85: and the counts the database took as each request was written (askLine), through its staff door */
      var asked = qids.length ? rd(function (c) { return c.rpc("market_pool_request_counts", { p_requests: qids }); }) : Promise.resolve([]);
      return Promise.all([avOf(camp), asked]).then(function (z) { return [y[0], y[1], y[2].concat(z[0]), z[1]]; });
    }).then(function (y) {
      if (R.p !== p || AV.who !== w0) return;   /* a newer read replaced it, or another member signed in */
      R.rq = y[0]; R.lu = {}; y[1].forEach(function (row) { R.lu[row.game_id] = row; });
      R.av = {}; y[2].forEach(function (a) { R.av[a.profile_id] = Object.assign(R.av[a.profile_id] || {}, a.nights || {}); });
      R.ask = {}; y[3].forEach(function (a) { R.ask[a.id] = a; });
      R.state = "ready"; R.err = null; R.at = Date.now(); R.p = null;
      repaint(R.key);
      again(x, R);
    }, function (e) {
      if (R.p !== p || AV.who !== w0) return;
      R.p = null;
      failed(e);
      again(x, R);
    });
  }

  /* ---------- drawing ---------- */
  function clubSelect(x) {
    return '<div class="field"><label for="dkAvailClub">Club</label><select class="input" id="dkAvailClub">' + clubs().map(function (t) {
      return '<option value="' + esc(t.code) + '"' + (t.code === x.code ? " selected" : "") + ">" + esc(t.full) + "</option>"; }).join("") + "</select></div>";
  }
  function weekSelect(x) {
    return '<div class="field" id="dkAvailWk"><label for="dkAvailWeek">Week</label><select class="input" id="dkAvailWeek"' + (x.ws.length ? "" : " disabled") + ">" + x.ws.map(function (w) {
      return '<option value="' + esc(w.key) + '"' + (x.w && w.key === x.w.key ? " selected" : "") + ">" + esc(weekLabel(w)) + "</option>"; }).join("") + "</select></div>";
  }
  /* the head says what Team HQ's says of the week: who still owes an answer (once the week is over, who left one blank) */
  function headHtml(x, R) {
    var own = ownOf(x.code, x.w.games), av = avFn(x, R), live = x.w.games.some(function (g) { return g.state === "upcoming"; });
    var owed = own.filter(function (p) { return x.w.games.some(function (g) { return av(p, g) === null; }); }).length;
    return secHead({ id: "dkAvailH", k: esc(weekLabel(x.w)),
      h: !own.length ? "No players on the club this week" : owed ? plural(owed, "One player", "players") + (live ? " still to answer" : " left a game unanswered") : live ? "Everyone has answered" : "Everyone answered",
      /* v6.18: "eligible", as Rule S2.5 and the request counts say it: a suspended player who said Available sits lawfully
         (Rule 7.2), and the grid draws them apart */
      p: "Every player on the " + esc(x.team.full) + " answers each game by " + esc(HQ.stamp(HQ.dueOf(x.w.games))) + " (Rule 5.1). Read-only: the answers as the club sees them on Team HQ. No camp player may play while one of the club's eligible rostered players who said Available sits, whatever their position (Rule S2.5)." });
  }
  /* one night's grid, Team HQ's own: the club's players at that night's games, then the camp players who accepted one */
  function gridHtml(x, R) {
    var own = ownOf(x.code, x.n.games), seen = {}, camp = [];
    own.forEach(function (p) { seen[p.id] = 1; });
    R.rq.forEach(function (q) { if (q.status === "accepted" && !seen[q.profile_id] && x.n.games.some(function (g) { return g.id === q.game_id; })) { seen[q.profile_id] = 1; camp.push(person(q.profile_id)); } });
    if (!own.length && !camp.length) return stateBox("muted", "No players to show", "The league read lists no player on the " + esc(x.team.full) + " for the games of " + esc(x.n.label) + ".");
    /* v5.85 (ninth review): a night with a game still to come draws a player suspended now apart, under Team HQ's heading
       for them (hq.js gridInner, v5.84), and its counts leave them out of every game of that night (rosterAt; one test
       of such a night for both, soonOn, tenth review) */
    var soon = soonOn(x, x.n.night), out = function (p) { return soon && !!p.suspended; };
    return HQ.gridFor({ code: x.code, n: x.n, av: avFn(x, R), groups: [["Active roster", own.filter(function (p) { return !out(p); })],
      ["Suspended, cannot dress (Rule 7.2)", own.filter(out)], ["Training camp", camp.sort(M.byRink)]],
      dress: function (g) { return rosterAt(x, g); } });
  }
  /* ---------- the week's lineups (v5.78) ---------- */
  /* the six the club filed for each of the week's games, a table a night: the spots down the side in Team HQ's order (SLOTS),
     the night's games across, headed as the grid heads them, each a link to its game page, where the box score says who
     played (Rule 5.3). A game still to come carries Team HQ's word for its sheet (planState: Filed, Published, Draft, Not
     filed, Forfeit: no lineup), a game begun the model's (Live, Result pending, Final, Final/OT, Forfeit, Voided). A name
     carries the lineup sheet's own flags (js/pages/lineups.js slotHtml): a camp player dressed for that game alone (Rule
     S2.5) and a player who said they were not available (Rule 5.1); one the club did not hold at puck drop says so.
     shortcut: the rows are the week's one read, so a sheet filed while the page sits open shows when the pane next draws a
     week read over a minute ago (the pulse has no lineups domain); re-read on a lineups pulse if staff come to watch a
     night's sheets arrive */
  function sheetOf(R, g) { var row = R.lu[g.id] || null, L = { row: row, slots: row ? LU.slotsOf(row) : {}, at: row ? Date.parse(row.updated_at) : null }; L.filed = HQ.filledN(L) === 6; return L; }
  function luHead(x, g, L) {
    var o = HQ.opp(g, x.code), word = g.state === "upcoming" ? HQ.planState(g, L).tag : HQ.tag("", g.label);
    return '<th scope="col"><a class="dk-lu-g" href="' + esc(g.href) + '"><span class="hqx-gh">' + M.crest(o) + "<span>" + (g.home === x.code ? "vs " : "at ") + esc(o) +
      '</span><span class="num">' + esc(g.time) + '</span></span></a><span class="dk-lu-st" data-st="' + esc(g.id) + '">' + word + "</span></th>";
  }
  function luCell(x, R, g, L, s) {
    var pid = L.slots[s]; if (!pid) return '<td><span class="t-foot">Open</span></td>';
    var p = person(pid), flags = [];
    if (!tenAt(p, x.code, g.at)) flags.push(guest(R, g.id, pid) ? ["", "Camp, this game"] : ["loss", "Not on the club for this game"]);
    if (avFn(x, R)(p, g) === "no") flags.push(["warn", "Said not available"]);
    return '<td><span class="dk-lu-p" title="' + esc(p.tag) + '">' + esc(p.tag) + "</span>" + (flags.length ? '<span class="hqx-flags">' + flags.map(function (f) {
      return '<span class="hqx-flag ' + f[0] + '">' + esc(f[1]) + "</span>"; }).join("") + "</span>" : "") + "</td>";
  }
  /* a game with no sheet on file says so once, down its whole column */
  function luNight(x, R, n) {
    var sh = n.games.map(function (g) { return sheetOf(R, g); });
    return '<div class="dk-lu-day"><h4 class="label-h">' + esc(n.label) + '</h4><div class="hqx-surface"><div class="tbl-wrap hqx-gridwrap"><table class="tbl hqx-grid dk-lu"><caption class="sr">Lineups for ' + esc(n.label) + "</caption>" +
      '<thead><tr><th scope="col">Spot</th>' + n.games.map(function (g, i) { return luHead(x, g, sh[i]); }).join("") + "</tr></thead><tbody>" + HQ.SLOTS.map(function (s, r) {
        return '<tr><th scope="row">' + s + "</th>" + n.games.map(function (g, i) {
          return sh[i].row ? luCell(x, R, g, sh[i], s) : r ? "" : '<td rowspan="' + HQ.SLOTS.length + '" class="dk-lu-none"><span class="t-foot">No lineup on file</span></td>'; }).join("") + "</tr>";
      }).join("") + "</tbody></table></div></div></div>";
  }
  /* the head says what is left to do: the lineups not yet set for the games ahead, and once the week is over, the games that
     had no full six on file (Rule 3.2) */
  function luHtml(x, R) {
    var set = function (g) { return sheetOf(R, g).filed; }, up = x.w.games.filter(function (g) { return g.state === "upcoming"; });
    var open = up.filter(function (g) { return !set(g); }).length, short = x.w.games.filter(function (g) { return g.state !== "upcoming" && !set(g); }).length;
    var h = up.length ? (open ? plural(open, "One lineup ahead", "lineups ahead") + " not set yet" : up.length === 1 ? "The lineup for the game ahead is set" : "Every lineup ahead is set") :
      short ? plural(short, "One game", "games") + " without a full lineup on file" : "A full lineup on file for every game";
    return secHead({ id: "dkAvailLuH", k: "Lineups", h: h, sm: true,
      p: "The six the " + esc(x.team.full) + " filed for each of the week's games, by night. A game still to come shows the lineup on file now, which its opponent sees from the game's lock. A game under way or over shows the lineup on file for it, and its box score, a click away on its game page, says who played (Rule 5.3). A player is marked when they were a camp player for that game alone (Rule S2.5) or had said they were not available (Rule 5.1)." }) +
      x.nights.map(function (n) { return luNight(x, R, n); }).join("");
  }
  /* v5.78: a sheet's word turns with the clock and nothing written: at the night's deadline (Forfeit: no lineup), at the
     game's lock (Published) and ten minutes after puck drop (Under way), Team HQ's lockOf. Team HQ's ticker turns its own
     (hq.js sig); this pane keeps one timer for the next of those in the week shown and at it rewrites the words alone, in
     place, so a night's table scrolled sideways on a phone stays where it was. Every draw ends in mount(), which arms it
     again; a pane gone, another week shown or another member signed in ends it */
  var TURN = 0;
  function arm() {
    clearTimeout(TURN); TURN = 0;
    var x = here(), R = x && x.w ? recOf(x) : null; if (!R || R.state !== "ready") return;
    var t = Date.now(), at = Infinity;
    x.w.games.forEach(function (g) { if (g.state !== "upcoming") return; var k = HQ.lockOf(g); [k.due, k.lock, k.close].forEach(function (b) { if (b > t && b < at) at = b; }); });
    if (at - t > 2147483647) return;   /* none ahead, or past the longest timer a browser keeps (it would fire at once): a later draw arms it */
    TURN = setTimeout(function () {
      TURN = 0; var y = $("#dkAvail") ? here() : null;
      if (!y || !y.w || recOf(y) !== R) return;
      y.w.games.forEach(function (g) {
        var el = $('#dkAvail [data-st="' + g.id + '"]'), h = el && g.state === "upcoming" ? HQ.planState(g, sheetOf(R, g)).tag : "";
        if (h && el.innerHTML !== h) el.innerHTML = h;
      });
      arm();
    }, at - t);
  }
  var STATE = { pending: ["Requested", "accent"], accepted: ["Accepted", "win"], declined: ["Declined", "loss"], withdrawn: ["Withdrawn", ""], closed: ["Closed", ""], lapsed: ["Lapsed", "warn"] };
  var ENDED = { withdrawn: "Withdrawn", closed: "Closed", lapsed: "Lapsed" };
  /* where an accepted camp player dressed and, when they did, the club's rostered players not on the filed six, whatever their
     positions: those who said Available (bench), each one the camp player went in ahead of (Rule S2.5), and the rest with
     their answers. Until v5.80 it listed the camp player's own position group alone (forwards for a forward's spot, the
     goaltender for the net) with every answer in it, which the same day's ruling ended (commissioner, 2026-12-17: "there is
     no position lock, so any player can play any position"); v5.80 named the ones who said Available alone, and v5.81 lists
     every one, as the commissioner asked ("I want every players who marked availability to be shown"). Its bench is the one
     list of the players benched for the camp player: the callout draws it and overRoster counts it for the section's head,
     so the two never disagree (v5.81, review). v5.85 (tenth review): its closing sentence says eligible, as Rule S2.5
     does, for on a night with a game still to come a player suspended now is in neither list (rosterAt), so "every
     rostered player" could be false of one who said Available */
  function spotOf(x, R, g, q) {
    var L = sheetOf(R, g), at = HQ.slotOf(L, q.profile_id);
    if (!at) return { line: L.row ? "Not on the club's filed lineup for this game." : g.state === "upcoming" ? "No lineup is on file for this game yet." : "No lineup was on file for this game.", bench: [], rest: [] };
    var all = notDressed(x, R, g, L), bench = all.filter(function (m) { return m.a === "yes"; });
    return { line: "Dressed at " + esc(M.posName(at)) + " on the club's filed lineup." + (bench.length ? "" : " Every eligible rostered player who said Available is dressed."),
      bench: bench, rest: all.filter(function (m) { return m.a !== "yes"; }) };
  }
  /* v5.81 (the commissioner's "shown more prominently"): a request whose camp player is on the filed six while a rostered
     player who said Available is not opens with them, by name and position in rink order, in Team HQ's own callout (hq.css
     .hqx-callout: a quiet fill and one edge in the loss color, no banner, no icon), the whole width of the request above its
     lines (desk.css .dk-avail-bench). Until v5.81 they were named in the spot line and marked Available rostered player not
     dressed, under it. Read aloud, the callout comes first in its request, so its lead names the camp player to a screen
     reader (ui.css .sr), and the names never run on from the request before it (v5.81, review) */
  function benchHtml(bench, p) {
    return '<div class="hqx-callout dk-avail-bench"><p class="t-sub hqx-ink"><b>Benched for <span class="sr">' + esc(p.tag) + ', </span>a training camp player.</b> Said Available and not dressed: ' +
      bench.map(function (m) { var n = M.posName(m.p.pos); return esc(m.p.tag) + (n ? " (" + esc(n) + ")" : ""); }).join(", ") + ".</p></div>";
  }
  /* v5.81 (the commissioner's "I want every players who marked availability to be shown"): the rest, quieter, under the spot
     line: no answer first, then not available, each with Team HQ's word for the answer */
  function restHtml(sp) {
    return (sp.bench.length ? "Also not dressed: " : "Not dressed: ") + sp.rest.map(function (m) { return esc(m.p.tag) + " (" + esc(HQ.availWord(m.a)) + ")"; }).join(", ") + ".";
  }
  /* v5.80: an accepted camp player on the filed six was marked when a rostered player who said Available is not on it,
     which v5.81 made the callout the request opens with (benchHtml), and overRoster counts them for the section's head from
     the same bench (spotOf: empty unless the camp player is on the six). Both read every answer as it stands, a late one
     included (Rule 5.1; v5.82) */
  function overRoster(x, R, g, q) { return q.status === "accepted" && spotOf(x, R, g, q).bench.length > 0; }
  /* v5.85 (Rule S2.5, quoted above): the count each request carries is the one the database took as it was written (trigger
     market_pool_requests_asked; load reads it through public.market_pool_request_counts): the club's eligible rostered
     players then (an active roster spot, not a camp squad, not suspended, not banned) and how many of them had said Available
     for the game, each answer read as S2.lineups.avGame reads it (public.available_for_game). A request made when six or
     more had is marked (campRow), whatever became of it: as this count reads it, making it broke the rule, and the league
     office judges that under Chapter 7 (Rule S2.5). The database refuses none. The site's request doors send none their own
     count puts at six or more (v5.84), so a marked request either got past them (such as a page whose league read was older
     than an ended suspension or a roster move, or an answer saved as the request was sent) or never met them: made after
     the count began (the apply, 22:19 UTC 2026-12-17) but before v5.84 reached the club's page, from a tab still on an
     older build, or by a direct call to public.market_pool_request (third review). From v5.80 to v5.85 the count and the
     mark were Team HQ's canIce over the answers as they stood when the desk read them, so an answer given after a request
     could mark it, and a request that ended unplayed was never marked (the read keeps no time for each answer). A request
     made before the count began has no count and says so; one missing from the counts' answer can only be one gone since
     its row was read. v5.85 (ninth review): a count the answer gives in any shape but two numbers or two nulls is logged
     and said as missing, never read as a count or as a request made before the count began. v5.85 (tenth review): one
     test of what counts as a count, two numbers, for the line and the mark (askCount), so the desk never marks a
     request whose count it says is missing */
  function askCount(a) { return !!a && typeof a.asked_available === "number" && typeof a.asked_eligible === "number"; }
  function askLine(a) {
    var MISSING = "The count taken when this was asked is not in the league's answer. Reload the page to read it again.";
    if (!a) return MISSING;
    if (a.asked_eligible === null && a.asked_available === null) return "Asked before the league began recording, at each request, how many of the club's eligible rostered players had said Available.";
    if (!askCount(a)) { console.error("Staff Desk availability: a request's count is not a number", a); return MISSING; }
    return a.asked_eligible ? "When this was asked, " + a.asked_available + " of the club's " + a.asked_eligible + " eligible rostered players had said Available for this game." :
      "When this was asked, the club had no eligible rostered player.";
  }
  /* v5.85 (ninth review): the mark, from the count alone: six or more of the club's eligible rostered players had said
     Available when the request was made, whatever became of the request and whatever they say now */
  function askMark(a) { return askCount(a) && a.asked_available >= HQ.SLOTS.length; }
  function campRow(x, R, g, q) {
    var s = STATE[q.status] || [String(q.status), ""], p = person(q.profile_id), times = ["Asked " + M.etDateTime(q.created_at)];
    if (q.answered_at) times.push((q.status === "declined" ? "Declined " : "Accepted ") + M.etDateTime(q.answered_at));
    if (q.ended_at && ENDED[q.status]) times.push(ENDED[q.status] + " " + M.etDateTime(q.ended_at));
    var a = R.ask[q.id], flags = [], sp = q.status === "accepted" ? spotOf(x, R, g, q) : null;
    if (askMark(a)) flags.push(["warn", "Roster could ice a lineup when asked"]);
    return '<div class="row dk-avail-rq">' + (sp && sp.bench.length ? benchHtml(sp.bench, p) : "") +
      '<span class="grow"><span class="title">' + esc(p.tag) + (p.pos ? ' <span class="t-foot">' + esc(p.pos) + "</span>" : "") + "</span>" +
      '<span class="sub">' + (g.home === x.code ? "vs " : "at ") + esc(HQ.opp(g, x.code)) + ", " + esc(g.time) + ". " + esc(times.join(". ")) + ".</span>" +
      '<span class="sub dk-avail-n">' + askLine(a) + "</span>" +
      (q.note ? '<span class="sub">' + esc(q.note) + "</span>" : "") +
      (sp ? '<span class="sub dk-avail-spot">' + sp.line + "</span>" + (sp.rest.length ? '<span class="sub dk-avail-rest">' + restHtml(sp) + "</span>" : "") : "") +
      (flags.length ? '<span class="hqx-flags dk-avail-flags">' + flags.map(function (f) { return '<span class="hqx-flag ' + f[0] + '">' + esc(f[1]) + "</span>"; }).join("") + "</span>" : "") +
      "</span>" + HQ.tag(s[1], s[0]) + "</div>";
  }
  /* below the grid, by night (the commissioner's "separated by day"): every request the club made for the week's games.
     Its head takes the desk's step down (sm): a part of the week above it, not a second page */
  function campHtml(x, R) {
    var gs = {}; x.w.games.forEach(function (g) { gs[g.id] = g; });
    var rq = R.rq.filter(function (q) { return gs[q.game_id]; }).sort(function (a, b) { return Date.parse(gs[a.game_id].at) - Date.parse(gs[b.game_id].at) || Date.parse(a.created_at) - Date.parse(b.created_at); });
    /* v5.80: camp players, not requests: a player accepted for two of the club's games is one camp player used, and one ahead
       of an available rostered player however many games it was (Rule S2.5 lets a club ask the same player for more of its
       games); until v5.80 the count of used was the count of accepted requests */
    var who = function (l) { var o = {}; l.forEach(function (q) { o[q.profile_id] = 1; }); return Object.keys(o).length; };
    var used = who(rq.filter(function (q) { return q.status === "accepted"; })), open = rq.filter(function (q) { return q.status === "pending"; }).length;
    var over = who(rq.filter(function (q) { return overRoster(x, R, gs[q.game_id], q); }));
    var h = (used ? plural(used, "One camp player", "camp players") + " used" : rq.length ? "No camp player used" : "No training camp requests") +
      (over ? ", " + (over === 1 ? "one" : over) + " ahead of an available rostered player" : "") +
      (open ? ", " + (open === 1 ? "one request waiting" : open + " requests waiting") : "");
    /* v5.85 (ninth review): the sentence says a suspended player is left out on a night with a game still to come, as
       rosterAt leaves them (tenth review: every game of that night, soonOn) */
    return secHead({ id: "dkAvailCampH", k: "Training camp", h: h, sm: true, p: !rq.length ? "The " + esc(x.team.full) + " asked no training camp player to play this week's games (Rule S2.5)." :
        "Every request the club's management made for this week's games, by night, with how many of the club's eligible rostered players had said Available for that game when it was made. A club may ask for a camp player only for a game in which fewer than six had, so a request made with six or more is marked, and no camp player may play while an eligible rostered player who said Available sits, whatever their position (Rule S2.5). An accepted camp player shows where they dressed on the filed lineup, with every rostered player not dressed and their answer (a suspended player is left out on a night with a game still to come, as on Team HQ): any who said Available come first, called out as benched for a training camp player." }) +
      (!rq.length ? "" : x.nights.map(function (n) {
        var list = rq.filter(function (q) { return n.games.some(function (g) { return g.id === q.game_id; }); });
        return '<div class="dk-avail-day"><h4 class="label-h">' + esc(n.label) + "</h4>" +
          (list.length ? '<div class="list flat">' + list.map(function (q) { return campRow(x, R, gs[q.game_id], q); }).join("") + "</div>" : '<p class="t-foot">No request for this night.</p>') + "</div>";
      }).join(""));
  }
  function bodyHtml(x) {
    if (!x.w) return stateBox("muted", "No games on the schedule", "The " + esc(x.team.full) + " have no games on the " + esc(M.view.name) + " schedule yet, so there is no availability to read.");
    var R = recOf(x);
    if (R.state === "error") return stateBox("err", "This week did not load", esc((R.err && R.err.message) || "The league did not answer.") + " Nothing here can be read as empty until it loads.", '<button type="button" class="btn sm secondary" data-act="av-retry">Try again</button>');
    if (R.state !== "ready") return stateBox("wait", "Loading the week", "The answers, filed lineups and training camp requests of the " + esc(x.team.full) + " for " + esc(weekLabel(x.w)) + ".");
    return headHtml(x, R) + (x.nights.length > 1 ? '<div class="hqx-tools">' + HQ.nightSeg(x.nights, x.n, "dkAvailNight") + "</div>" : "") +
      '<div id="dkAvailGrid">' + gridHtml(x, R) + '</div><section class="dk-mt" aria-labelledby="dkAvailLuH">' + luHtml(x, R) + "</section>" +
      '<section class="dk-mt" aria-labelledby="dkAvailCampH">' + campHtml(x, R) + "</section>";
  }
  function pane(r) {
    var x = resolve(r.q || {});
    if (!x) return stateBox("err", "No clubs to show", "The league read lists no club for " + esc(M.view.name) + ", so there is no availability to read. Reload the page. If it stays, check the season's clubs in the Control Center.");
    ensure(x);
    return '<div class="' + DESK.R + '" id="dkAvail"><div class="dk-avail-pick">' + clubSelect(x) + weekSelect(x) + '</div><div id="dkAvailBody">' + bodyHtml(x) + "</div></div>";
  }

  /* ---------- in place: a read landing, a club, week or night picked ---------- */
  /* the night strip is Team HQ's segmented control; switching nights redraws the grid alone, at once (no motion: a control
     used many times a visit), and the address follows */
  function mount() {
    arm();   /* v5.78: every draw ends here, so the next turn of a sheet's word is always armed */
    var seg = $("#dkAvailNight"); if (!seg || seg.dataset.bound) return;
    seg.dataset.bound = "1";
    S2.segmented(seg, function (v) {
      AV.night = v; history.replaceState(history.state, "", address());
      var x = here(), host = $("#dkAvailGrid"); if (host && x && x.w && recOf(x).state === "ready") host.innerHTML = gridHtml(x, recOf(x));
    });
  }
  function repaint(key) {
    var root = $("#dkAvail"), host = $("#dkAvailBody"); if (!root || !host || AV.code + "|" + AV.wk !== key) return;
    S2.keepFocus(function () { host.innerHTML = bodyHtml(here()); }, root);
    mount();
  }
  /* a picked club or week redraws what it changes and leaves the picker that has focus alone */
  function change(e) {
    var id = e.target.id; if (id !== "dkAvailClub" && id !== "dkAvailWeek") return false;
    if (id === "dkAvailClub") { AV.code = e.target.value; AV.wk = null; } else AV.wk = e.target.value;
    AV.night = null;
    var x = here(); history.replaceState(history.state, "", address());
    if (!x) return true;
    ensure(x);
    var wk = $("#dkAvailWk"), host = $("#dkAvailBody");
    if (id === "dkAvailClub" && wk) wk.outerHTML = weekSelect(x);
    if (host) host.innerHTML = bodyHtml(x);
    mount();
    return true;
  }
  function retry() {
    var x = here(); if (!x || !x.w) return;
    var R = recOf(x); if (R.p) return;
    R.state = "idle"; R.err = null; load(x, R);
    repaint(R.key);
  }
  /* the pulse: a camp request made, answered, withdrawn or swept (market) re-reads the week on screen. A roster or score
     change reaches this pane through the league read, which repaints the desk. v5.85 (ninth review): a change that lands
     while the week is being read may postdate what that read saw, so it is kept, and the week is read once more when the
     read settles (again); until v5.85 it was dropped, and the pane showed the older answer until the next change */
  S2.live.on("market", function () {
    /* v5.85 (tenth review): every week this page has read is now out of date, the ones off screen too (another club,
       week or desk tab), so the next draw of one reads it again (ensure) and a read under way reads once more; until
       then a change made while staff looked elsewhere was lost to a week read in the last minute */
    var S = reads(); Object.keys(S).forEach(function (k) { if (S[k].p) S[k].again = true; else S[k].at = 0; });
    if (DESK.st.view !== "availability" || !$("#dkAvailBody")) return;
    var x = here(); if (!x || !x.w) return;
    var R = recOf(x);
    if (R.p) R.again = true;
    else if (R.state === "ready") load(x, R);
  });
  /* v5.85 (tenth review): a read again over a failure shows the wait, as Try again does, so the failure's box (whose
     Try again waits while a read runs) is not left up over a read under way */
  function again(x, R) { if (!R.again) return; R.again = false; var shown = R.state === "error"; load(x, R); if (shown) repaint(R.key); }

  S2._deskav = { pane: pane, mount: mount, change: change, retry: retry };
})();
