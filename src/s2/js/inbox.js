/* The member's Inbox (alerts, messages and cases in one list, #/you?tab=inbox) and the header's Action Center
   reading of it: moved whole from js/pages/hq.js by the e0 split (2026-11-24); since i3a (2026-11-25) it holds only the
   real Inbox (the member's own notifications). It loads after hq.js and before js/pages/you.js, reads hq.js's pieces
   from S2._hq, and hq.js and you.js reach the functions here through S2._inbox.
   QA core (2026-11-25): the member's own cases (with the official's answers and a reply box) and direct-message
   conversations (with a reply box) join the alerts, read by js/live.js (S2.notifs.mine); every receipt that sends a
   member here is true now. */
(function () {
  "use strict";
  var S2 = window.S2;
  if (!S2 || !S2.page) return;
  var HQ = S2._hq;
  var M = HQ.M, ST = HQ.ST, closeOnLinks = HQ.closeOnLinks, empty = HQ.empty, esc = HQ.esc, head = HQ.head, me = HQ.me,
    plural = HQ.plural, refreshNav = HQ.refreshNav, repaint = HQ.repaint, sheet = HQ.sheet, tabName = HQ.tabName, tag = HQ.tag;
  /* the header's Action Center reads the viewer's cases from the Inbox (header v2): its badge counts answers not yet
     read, its panel lists the newest four with their status */
  function cases(p) { return inbox(p).filter(function (i) { return i.kind === "cases"; }); }
  S2.nav.info.action = function () { var n = cases(me()).filter(function (i) { return !isRead(i); }).length; return { n: n, label: plural(n, "new answer") }; };
  S2.nav.draw.cases = function () {
    var rows = cases(me()).slice(0, 4);
    if (!rows.length) return '<p class="nav-empty">Nothing filed yet. A case you file shows here with its status.</p>';
    return '<ul class="nav-reqs">' + rows.map(function (i) {
      var un = !isRead(i);
      return '<li><a class="nav-req' + (un ? " is-unread" : "") + '" href="#/you?tab=inbox&amp;show=cases"><span class="nav-req-t">' + (un ? '<span class="nav-dot"><span class="sr">New answer: </span></span>' : "") + esc(i.title) + "</span>" +
        '<span class="nav-req-m"><span>' + esc([i.status, i.from === "You" ? "" : i.from, M.ago(i.mins)].filter(Boolean).join(" · ")) + "</span></span></a></li>";
    }).join("") + "</ul>";
  };
  /* ---- Inbox: alerts, messages and cases in one list ---- */
  /* v5.00 swap (f, 2026-11-24): the alerts are the member's own notifications (js/live.js S2.notifs, live over the member's
     channel). QA core (2026-11-25): their cases and conversations join them (S2.notifs.cases and dms, null until read).
     A case is one row: its title, its status and the newest answer. A conversation is one row per member: the newest
     message, unread while the other member's messages wait unread (direct_messages.read_at).
     v5.57 (commissioner, 2026-12-13: "the mark all as read button seems to allow old messages to appear as unread after a
     next load"): what the member has read is kept by the league, so every load and every device agrees. A case is unread
     while an answer from someone else (a message on its thread, or its decision) is newer than the member's read mark on it
     (public.inbox_marks, S2.notifs.marks). Until v5.57 a case's read was a map in this browser's own storage (S2.store
     "inbox.seen"; "reading never writes to the league"), so it came back unread on the next device and after Mark all
     read, which wrote alerts only; that map is no longer read. Every item can be removed from the member's own view
     (inbox_hide; commissioner: "allow messages to be deleted from view"): an alert stays removed; a case or a conversation
     comes back when something newer arrives, and a conversation then shows only what came after. Each mark names the
     item's own time as the league sent it (through), never this device's clock, so an answer that lands while the page is
     open is never marked read unseen */
  var CASE_NAME = { complaint: "Complaint", appeal: "Appeal", trade_request: "Trade request", position_change: "Position change", stats_correction: "Statistics correction", forfeit_appeal: "Forfeit appeal", ea_id_change: "EA ID or console change" };
  var CASE_STATUS = { open: ["", "Open"], reviewing: ["warn", "Reviewing"], acknowledged: ["", "Acknowledged"], resolved: ["win", "Resolved"], denied: ["loss", "Denied"] };
  function mins(iso) { return Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); }
  function minsUs(us) { return Math.max(0, Math.round((Date.now() - us / 1000) / 60000)); }
  function uid() { return S2.session && S2.session.profileId; }
  /* a time as the league sent it, with its microseconds (S2.us), and the later of two (either may be missing) */
  function stamp(ts) { return ts ? { ts: ts, us: S2.us(ts) } : null; }
  function later(a, b) { return !a ? b : !b ? a : b.us > a.us ? b : a; }
  /* a row's time in microseconds, read once per row (the list is drawn several times a repaint) */
  function usOf(m) { return m._us != null ? m._us : (m._us = S2.us(m.created_at)); }
  function marksOf(kind) { var k = S2.notifs && S2.notifs.marks; return (k && k[kind]) || {}; }
  /* the answers to the member on a case, each as a stamp: a message in its thread from someone other than the member, or the
     decision on it. The same definition seeded the read marks (sql/2026-12-13-inbox-read-hide-v557.sql, item 5), and the
     league's own copy is public._inbox_case_answer_after (sql/2026-12-13-inbox-hide-floor-v557.sql), which a removal's
     floor and a withdrawal read. v5.57 (third review of v5.57): a list, so the floor (floorOf) finds the oldest one past a
     time where answeredAt finds the newest, from one definition. v5.57 (fourth review of v5.57): the fourth record
     (sql/2026-12-13-inbox-own-decisions-v557.sql) holds its definition now, and only a removal's floor reads it */
  /* v5.57 (fourth review of v5.57): a decision the member or the case's filer made (decided_by: a withdrawal) is theirs, as
     their messages are; a job's decision, and one made before v5.57 other than a withdrawal, name no one */
  function ownDecision(c) { return !!c.decided_by && (c.decided_by === uid() || c.decided_by === c.profile_id); }
  function answers(c) {
    /* v5.06 (review of v5.03, site-book-tests 1): a club filing another seat made is the club's: its filer's messages are not
       answers to this reader */
    var out = []; (c.thread || []).forEach(function (m) { if (m.author_id !== uid() && m.author_id !== c.profile_id) out.push(stamp(m.created_at)); });
    /* v5.57: the decision's own time. It read updated_at, which moves with any change to the case (a staff-only note, a
       reassignment, the member's own withdrawal), so a decided case lit up again, unread, each time. v5.57 (third review of
       v5.57): the member's own withdrawal is a decision too, at decided_at; withdraw_trade_request moves their read mark
       through it, so it is never shown to them as an answer. v5.57 (fourth review of v5.57): it moves no mark now. With an
       answer waiting unread it moved none, so once that answer was read on another device the withdrawal lit the case
       unread on every device. A decision the member or the filer made is left out here (ownDecision), as the league's copy
       leaves it out */
    if (c.response && (c.status === "resolved" || c.status === "denied") && !ownDecision(c)) out.push(stamp(c.decided_at || c.created_at));
    return out;
  }
  /* when someone other than the member last answered a case */
  function answeredAt(c) { var t = null; answers(c).forEach(function (s) { t = later(t, s); }); return t; }
  /* the newest thing about a case: its filing, its thread, its decision, and the member's own alerts about it on hand (a
     decision statement edited later, a change of status). A case removed from view comes back when this moves.
     shortcut: the alerts are the pages on hand, so an old alert about a case read in by Show older alerts can bring that case
     back on this device alone; read every alert about the member's cases if that is ever reported */
  function caseItem(c, linked) {
    var st = CASE_STATUS[c.status] || ["", c.status || "Open"], thread = c.thread || [], last = thread[thread.length - 1];
    var act = later(stamp(c.created_at), stamp(c.decided_at)), ans = answeredAt(c), mk = marksOf("case")[c.id] || {}, al = linked[c.id];
    thread.forEach(function (m) { act = later(act, stamp(m.created_at)); });
    if (al) act = later(act, al.at);
    return { id: "c-" + c.id, kind: "cases", ref: c.id, through: act.ts, us: act.us, icon: "doc", from: c.route === "manager" ? "Your front office" : "League office", mins: minsUs(act.us),
      title: c.subject || CASE_NAME[c.type] || "Case", body: last ? (last.author_id === uid() ? "You: " : "") + last.body : c.response || c.details || "", status: st[1], tone: st[0],
      read: !ans || !!(mk.read && mk.read.us >= ans.us), unreadAlerts: al ? al.unread : 0, hidden: !!(mk.hidden && mk.hidden.us >= act.us), rec: c };
  }
  function convoItems(dms) {
    var me = uid(), by = {}, mk = marksOf("dm");
    dms.forEach(function (m) { var o = m.sender_id === me ? m.recipient_id : m.sender_id; (by[o] = by[o] || []).push(m); });
    return Object.keys(by).map(function (o) {
      /* oldest first to the microsecond; a conversation removed from view shows only what came after (v5.57) */
      var cut = mk[o] && mk[o].hidden, list = by[o].slice().sort(function (a, b) { return usOf(a) - usOf(b); })
        .filter(function (m) { return !cut || usOf(m) > cut.us; });
      if (!list.length) return { id: "d-" + o, kind: "messages", ref: o, other: o, hidden: true, read: true, rec: [] };
      var last = list[list.length - 1], us = usOf(last), waiting = list.filter(function (m) { return m.sender_id === o && !m.read_at; }).length, name = S2.notifs.name(o);
      return { id: "d-" + o, kind: "messages", ref: o, through: last.created_at, us: us, icon: "people", from: name, mins: minsUs(us), title: (last.sender_id === me ? "You: " : "") + last.body,
        body: waiting ? plural(waiting, "new message") : list.length === 1 ? "1 message" : list.length + " messages", read: !waiting, hidden: false, other: o, rec: list };
    });
  }
  /* every item the member holds, removed ones included (hidden), newest first to the microsecond */
  function every() {
    var N = S2.notifs || {}, linked = {};
    (N.list || []).forEach(function (n) {
      if (!n.param) return;
      var l = linked[n.param] = linked[n.param] || { at: null, unread: 0 };
      l.at = later(l.at, { ts: n.ts, us: n.us }); if (!n.read) l.unread++;
    });
    return (N.list || []).map(function (n) {
      return { id: "n-" + n.id, kind: "alerts", ref: n.id, through: n.ts, us: n.us, icon: "bell", from: "League office", mins: minsUs(n.us), title: n.title, body: n.body,
        go: ["Open it", n.route], read: n.read, hidden: false, rec: n };
    }).concat((N.cases || []).map(function (c) { return caseItem(c, linked); }), convoItems(N.dms || []))
      .sort(function (a, b) { return (b.us || 0) - (a.us || 0); });   /* whatever order the channel delivered them in */
  }
  function inbox() { return every().filter(function (i) { return !i.hidden; }); }
  /* an open item, removed or not. v5.57 (second review of v5.57): the reply, Withdraw and the open thread's repaint found it
     in inbox(), so once it was removed on another device (or the member deleted the one message that had brought it back)
     Send and Withdraw did nothing and said nothing, and the thread kept a deleted message. A reply is newer than any
     removal, so it brings the item back */
  function held(id) { return every().filter(function (x) { return x.id === id; })[0]; }
  /* v5.57: read is what the league holds. The page's own overrides (ST.read: opened, or Mark all read or unread on this
     page) lasted until the next load, which is how a marked item came back unread; Mark all unread went with them, as the
     league keeps no unread mark */
  function isRead(i) { return !!i.read; }
  /* the Inbox's one unread count, which the bell, the You tab and the Inbox's own heading show: the items on hand, plus the
     member's unread alerts beyond the pages read (the database's exact count, S2.notifs.unreadTotal); while that count is
     unknown and older alerts are left to read, plus is true ("35+", QA worst-case 2026-11-25). -> { n, plus } */
  S2.inboxUnread = function () {
    var N = S2.notifs || {}, n = inbox().filter(function (i) { return !i.read; }).length, onPage = (N.list || []).filter(function (x) { return !x.read; }).length;
    return { n: n + (N.unreadTotal != null ? Math.max(0, N.unreadTotal - onPage) : 0), plus: N.unreadTotal == null && !!N.more };
  };
  var KIND = [["all", "All"], ["alerts", "Alerts"], ["messages", "Messages"], ["cases", "Cases"]];
  function paneInbox(p) {
    return '<div class="hqx-stack"><section class="hqx-block"><div data-w="inboxh">' + inboxHead(p) + "</div>" +
      '<div class="hqx-tools"><div class="seg" id="hqxKind" aria-label="Show">' + KIND.map(function (k) { return '<button data-v="' + k[0] + '" aria-pressed="' + (ST.filter === k[0]) + '">' + k[1] + "</button>"; }).join("") + "</div>" +
      '<span data-w="readall">' + readAllBtn(p) + "</span></div>" +
      /* a message goes to the member the sender picks; a case is the door to the league office (QA functional 2026-11-25:
         "Message the league office" opened a form asking which member to write to) */
      '<div class="hqx-actions"><button class="btn secondary sm" data-flow="message">New message</button><button class="btn secondary sm" data-flow="case">File a case</button></div>' +
      '<div data-w="ibnoms" id="ibNoms">' + nomsInner() + "</div>" +
      (S2.poolAsks ? S2.poolAsks.html() : "") + '<div data-w="inbox">' + inboxInner(p) + "</div></section></div>";
  }
  /* v6.19 (commissioner, 2026-12-27: "a request is sent to the requestee to accept or deny the request before it goes to the
     staff desk for a final vote. We had some issues where owners nominated players who were not wanting to be a part of
     management and were approved"; Rule 2.6): each nomination waiting for this member (js/live.js N.noms), above their items
     until they answer it. The card is the pool request's (js/pages/camp.js asksCard), and nobody else can answer it: the
     database asks who is signed in (mgmt_nomination_answer). Its host is ibnoms, never noms: that is Front office's own
     list (js/pages/hq.js), and an Inbox repaint can land after the reader has moved on to Team HQ. Its id is where the
     focus of a pressed button waits (js/core.js focusLand): the next nomination, else this spot, not the top of the page */
  var nomOut = null;   /* the answer being sent, { id, v }: a repaint meanwhile (a new alert) keeps that nomination's buttons off */
  function nomsInner() {
    var L = (S2.notifs && S2.notifs.noms) || [];
    if (!L.length) return "";
    return '<div class="cp-ask" role="group" aria-labelledby="ibNomH"><h3 class="cp-ask-h" id="ibNomH">' + (L.length > 1 ? "Nominations" : "A nomination") + ' for you</h3>' +
      '<p class="t-foot">Accept only if you want the seat. The league office votes on it after you accept (Rule 2.6).</p><div class="list cp-ask-l">' + L.map(function (a) {
        var t = M.teamById(a.team_id), btn = function (v, cls, word) { return '<button type="button" class="btn sm' + cls + '" data-nom="' + v + '" data-id="' + esc(a.id) + '"' + (nomOut && nomOut.id === a.id ? " disabled" + (nomOut.v === v ? ' aria-busy="true"' : "") : "") + ">" + word + "</button>"; };
        return '<div class="row cp-ask-r">' + (t ? M.crest(t.code) : "") + '<span class="grow"><span class="title">' + esc((a.role === "gm" ? "General Manager" : "Assistant General Manager") + (t ? " of the " + t.full : "")) + "</span>" +
          '<span class="sub">' + esc("Nominated by " + S2.notifs.name(a.submitted_by) + " on " + M.etDate(a.created_at)) + '</span></span><span class="cp-ask-b">' + btn("yes", "", "Accept") + btn("no", " secondary", "Decline") + "</span></div>";
      }).join("") + "</div></div>";
  }
  function inboxHead() {
    var u = S2.inboxUnread();
    return head({ k: "Inbox", h: u.n ? (u.plus ? S2.fmt(u.n) + "+ unread items" : plural(u.n, "unread item")) : "All caught up",
      p: "Alerts from the league office, your messages and the answers to your cases, newest first. Remove an item to clear it from your Inbox." });
  }
  /* QA visual 2026-11-25: an empty Inbox offered Mark all unread, so with nothing at all there is no button. v5.57: with
     nothing unread it stays, switched off, so the tools row never shifts (Mark all unread is gone, see isRead). The host
     span stays for the in-place repaint */
  function readAllBtn() {
    if (!inbox().length) return "";
    return '<button class="btn plain sm" data-act="read-all"' + (S2.inboxUnread().n ? "" : " disabled") + ">Mark all read</button>";
  }
  /* v5.57 (third review of v5.57): an error box is announced once (S2.empty gives an "err" box role="alert"). Every repaint
     (the count's answer, a message arriving, the channel joining) drew it again with the role, and a screen reader read
     the same error out each time. It is said again when its words change, or after a read that succeeds clears it */
  var announced = {};   /* not "said": the message menu's own said() below is a top-level name of this file */
  /* v5.57 (fifth review of v5.57): how many times each box was said, which Try again reads (below) */
  var saidN = {};
  function sayOnce(key, msg, html) {
    if (announced[key] === msg) return html.replace(' role="alert"', "");
    announced[key] = msg; saidN[key] = (saidN[key] || 0) + 1; return html;
  }
  function paintInbox(p) { repaint("ibnoms", nomsInner); repaint("inbox", function () { return inboxInner(p); }); repaint("inboxh", function () { return inboxHead(p); }); repaint("readall", function () { return readAllBtn(p); }); refreshNav(); S2.nav.sync(); if (S2.notifs && S2.notifs.sync) S2.notifs.sync(); }
  function inboxInner(p) {
    if (S2.notifs && S2.notifs.mine) S2.notifs.mine();   /* at most every 30 seconds; the answer repaints this in place */
    var N = S2.notifs || {}, f = ST.filter, list = inbox(p).filter(function (i) { return f === "all" || i.kind === f; });
    var mineToo = f === "all" || f === "messages" || f === "cases";
    /* a failed read is said, never drawn as "nothing here" (fail loud). Try again is given to S2.empty as an action, so it
       is drawn in the page's own furniture (QA round 2 nit: the button was written by hand; the Inbox shows on a member's
       You page and Team HQ, both workspaces, so it stays the app's pill there, and a public page would get the website's) */
    var err = mineToo && N.mineErr ? sayOnce("mine", N.mineErr, S2.empty("err", "Your cases and messages could not be read", esc(N.mineErr), { t: "Try again", data: { "inbox-retry": "" } })) : "";
    if (!N.mineErr) announced.mine = null;
    /* v5.57 (second review of v5.57): and the alerts' own (a failed read was drawn as "No alerts right now") */
    var alertsToo = f === "all" || f === "alerts";
    if (alertsToo && N.alertsErr) err = sayOnce("alerts", N.alertsErr, S2.empty("err", "Your alerts could not be read", esc(N.alertsErr), { t: "Try again", data: { "inbox-retry-alerts": "" } })) + err;
    if (!N.alertsErr) announced.alerts = null;
    if (!list.length) {
      if (err) return err;
      if (uid() && ((mineToo && (N.cases == null || N.dms == null)) || (alertsToo && N.list == null))) return S2.empty("wait", "Loading your Inbox");
      /* QA visual 2026-11-25: the All filter read "No all right now." */
      return empty("Nothing here", f === "all" ? "No alerts, messages or case answers right now." : "No " + tabName(KIND, f).toLowerCase() + " right now.");
    }
    var older = (f === "all" || f === "alerts") && N.more ? '<div class="hqx-actions"><button type="button" class="btn secondary sm" data-inbox-older>Show older alerts</button></div>' : "";
    /* v5.57: a row is a list item holding two buttons, the item (opens it) and Remove (a button cannot hold another) */
    return err + '<div class="list hqx-list hqx-inbox" role="list">' + list.map(function (i) {
      var unread = !isRead(i);
      return '<div class="row hqx-msg' + (unread ? " is-unread" : "") + '" role="listitem" data-row="' + esc(i.id) + '">' +
        '<button type="button" class="hqx-open" data-act="msg" data-id="' + esc(i.id) + '">' + (unread ? '<span class="hqx-dot"><span class="sr">Unread</span></span>' : '<span class="hqx-dot off" aria-hidden="true"></span>') +
        /* a case's status rides the title line, so the sender keeps its width at 320 ("Officia..." could not say who answered) */
        '<span class="grow"><span class="hqx-msg-top"><span class="hqx-from">' + esc(i.from) + '</span><span class="t-foot hqx-when">' + esc(M.ago(i.mins)) + "</span></span>" +
        '<span class="hqx-msg-tl"><span class="title hqx-msg-t">' + esc(i.title) + "</span>" + (i.status ? tag(i.tone, i.status) : "") + '</span><span class="sub">' + esc(i.body) + "</span></span></button>" +
        '<button type="button" class="icon-btn hqx-rm" data-act="msg-hide" data-id="' + esc(i.id) + '" aria-label="' + esc("Remove from your Inbox: " + nameOf(i)) + '">' + S2.ic("x") + "</button></div>";
    }).join("") + "</div>" + older;
  }
  /* ---- v5.57: the Inbox's writes. Each shows the member's change at once, is sent through its door (inbox_read,
     inbox_hide, inbox_read_all), and on a refusal puts the page back and says why (fail loud). The writes on one item run in
     order (a Remove, then its Undo), and S2.notifs counts them while they are out (pending, gen; js/live.js), so a read of
     the league that crosses one is read again and never puts back what the member just changed. Each caller names its door
     as a literal S2.write("...") (tools/sql/client-rpcs.cjs finds the client's RPCs by that text, for grant-audit check 4) ---- */
  /* v5.57 (eighth review of v5.57): each write names the member who pressed (opts.as), and the write door sends it only as
     them (js/live.js writeImpl). A write queued here is built when the one ahead of it lands, by when another member may
     have signed in on this browser: a Remove queued behind a read, or an Undo behind its Remove, went out as that member,
     against their own conversation or club filing */
  var CHAIN = {};
  function send(key, write) {
    var N = S2.notifs, run = function () {
      /* a write that throws before it is sent still lands, so the count never stays raised */
      return new Promise(function (res) { res(write()); }).then(function (r) { landed(); return r; }, function (e) { landed(); throw e; });
    };
    function landed() { N.gen++; if (--N.pending <= 0) { N.pending = 0; N.flushSettled(); } }
    N.pending++; N.gen++;
    var p = CHAIN[key] = (CHAIN[key] || Promise.resolve()).then(run, run);
    p.then(function () { if (CHAIN[key] === p) delete CHAIN[key]; }, function () { if (CHAIN[key] === p) delete CHAIN[key]; });
    return p;
  }
  /* the league's words for a refusal (the message-menu's own said() below reads its codes) */
  function whyNot(e) { return S2.forms ? S2.forms.said(e) : (e && e.message) || "Try again."; }
  /* the league's truth after a refusal: the newest alerts, the count, the cases and the conversations */
  function reread() { var N = S2.notifs; if (N.reload) N.reload(); return N.mine(true); }
  /* an item's own read or removal, shown at once. -> { undo(), keep(), was }: undo puts every change back (a refusal); keep,
     after a removal, brings the item back into view and leaves it read (the Undo: inbox_hide reads what it removes); was is
     the removal bound it replaced, which the Undo puts back */
  /* the bound a removal of a case or a conversation stops at, worked out as the league works it out (inbox_hide): the
     member's own newest part on hand when it is newer than to, unless a part they have not read lies before it (a message
     from the other member still unread; on a case, an answer past read, their read mark before this change, or an alert
     about it unread), which it stops a microsecond short of */
  function floorOf(i, kind, to, read) {
    var N = S2.notifs, me = uid(), own = null, first = null;
    var earliest = function (s) { if (s.us > to.us && (!first || s.us < first.us)) first = s; };
    if (kind === "case") {
      own = ownCase(i.rec);
      if (!own || own.us <= to.us) return to;
      answers(i.rec).forEach(function (s) { if (!read || s.us > read.us) earliest(s); });
      (N.list || []).forEach(function (x) { if (x.param === i.ref && !x.read) earliest({ ts: x.ts, us: x.us }); });
      /* v5.57 (fourth review of v5.57): and the oldest unread alert about it the league holds past the pages on hand, which
         hideMsg reads first when some are left unread (S2.notifs.firstUnreadAbout) */
      if (i.alsoUnread) earliest(i.alsoUnread);
    } else {
      (N.dms || []).forEach(function (m) { if (m.sender_id === me && m.recipient_id === i.ref) own = later(own, stamp(m.created_at)); });
      if (!own || own.us <= to.us) return to;
      (N.dms || []).forEach(function (m) { if (m.sender_id === i.ref && m.recipient_id === me && !m.read_at) earliest(stamp(m.created_at)); });
    }
    return first && first.us - 1 < own.us ? { ts: justBefore(first.us), us: first.us - 1 } : own;
  }
  /* the member's own newest part of a case, as inbox_hide reads it: their newest reply the page shows, or (v5.57, fourth
     review of v5.57) a decision they made on it, their own withdrawal (decided_by) */
  function ownCase(c) {
    var me = uid(), own = null;
    (c.thread || []).forEach(function (m) { if (m.author_id === me) own = later(own, stamp(m.created_at)); });
    if (me && c.decided_by === me) own = later(own, stamp(c.decided_at));
    return own;
  }
  /* the time a microsecond before us, written as the league writes one ("2026-12-13T19:06:01.123455Z", which S2.us reads) */
  function justBefore(us) {
    var t = us - 1;
    return new Date(Math.floor(t / 1000)).toISOString().slice(0, 19) + "." + ("00000" + (t % 1000000)).slice(-6) + "Z";
  }
  function applyLocal(i, hide) {
    var N = S2.notifs, mk, prev, alerts = [], msgs = [], dec = 0;
    var readAlert = function (n) { if (!n.read) { alerts.push(n); n.read = true; if (N.unreadTotal != null && N.unreadTotal > 0) { N.unreadTotal--; dec++; } } };
    var unread = function () { alerts.forEach(function (x) { x.read = false; }); if (N.unreadTotal != null) N.unreadTotal += dec; };
    if (i.kind === "alerts") {
      var n = i.rec, at = (N.list || []).indexOf(n);
      readAlert(n);
      if (hide && at >= 0) N.list.splice(at, 1);
      return {
        undo: function () { unread(); if (hide) putBack(n); },
        keep: function () { putBack(n); }
      };
    }
    /* the mark is looked up each time it changes (review of v5.57): a read of the member's marks (N.mine) puts a new map in
       place, so an Undo kept on the old one, after the row's own repaint had read them again, did nothing on screen */
    var kind = i.kind === "cases" ? "case" : "dm", cur = function () { var all = N.marks = N.marks || { "case": {}, dm: {} }; return all[kind][i.ref] = all[kind][i.ref] || {}; };
    mk = cur(); prev = { read: mk.read, hidden: mk.hidden };
    var to = stamp(i.through);
    /* v5.57 (third review of v5.57): a removal draws the league's floor (floorOf, sql/2026-12-13-inbox-hide-floor-v557.sql),
       so the page reads, removes and says what the league stores. The toast said "Something newer arrived, so it stays in
       your Inbox" for an item the league removed (the newer part was the member's own reply from another device) */
    if (hide) to = floorOf(i, kind, to, prev.read);
    if (kind === "case") {
      mk.read = later(mk.read, to);
      (N.list || []).forEach(function (x) { if (x.param === i.ref && x.us <= to.us) readAlert(x); });
    } else (N.dms || []).forEach(function (m) { if (m.sender_id === i.ref && m.recipient_id === uid() && !m.read_at && usOf(m) <= to.us) { msgs.push(m); m.read_at = i.through; } });
    if (hide) mk.hidden = to;
    /* v5.57 (second review of v5.57): the Undo puts back the bound this removal replaced, so a conversation removed a second
       time (after a newer message brought it back) shows, after Undo, only what came after the first removal again. It
       cleared the bound, which brought back on every device the messages the first removal had cut */
    return {
      undo: function () { var m0 = cur(); m0.read = prev.read; m0.hidden = prev.hidden; unread(); msgs.forEach(function (m) { m.read_at = null; }); },
      keep: function () { cur().hidden = prev.hidden || null; },
      was: prev.hidden || null
    };
  }
  function putBack(n) {
    /* by id: a read of the newest alerts puts new rows in place, and one may hold this alert already */
    var N = S2.notifs; if (!N.list || N.list.some(function (x) { return x.id === n.id; })) return;
    var at = 0; while (at < N.list.length && (N.list[at].us > n.us || (N.list[at].us === n.us && N.list[at].id > n.id))) at++;
    N.list.splice(at, 0, n);
  }
  /* was: on an Undo (hide false), the bound the removal replaced (applyLocal), sent back so the league puts it back */
  function rpcArgs(i, hide, was) {
    var kind = i.kind === "alerts" ? "alert" : i.kind === "cases" ? "case" : "dm", a = { p_kind: kind, p_ref: i.ref };
    if (hide != null) a.p_hide = hide;
    if (kind !== "alert" && hide !== false) a.p_through = i.through;
    if (kind !== "alert" && hide === false && was) a.p_through = was.ts;
    return a;
  }
  /* opening an item reads it: an alert; a conversation, up to its newest message; a case, up to its newest answer, with the
     member's own alerts about it (QA 2026-12-13: an alert opened here was read on this page only, back unread on the next
     load) */
  function markRead(p, i) {
    if (i.read && !i.unreadAlerts) return;
    var st = applyLocal(i, false), who = uid();
    paintInbox(p);
    send(i.id, function () { return S2.write("inbox_read", rpcArgs(i), { as: who }); }).catch(function (e) {
      if (uid() !== who) return;   /* v5.57 (seventh review of v5.57): another member is shown now (hideMsg) */
      st.undo(); paintInbox(me());
      S2.toast("It could not be marked read. " + whyNot(e), "err");
      reread();
    });
  }
  /* Remove (a row's button, or the open item's): the item leaves the list at once, the next row takes the focus, and the
     toast offers Undo for six seconds. upTo (an open case or conversation's own Remove) is the newest part its sheet shows
     (review of v5.57): an answer or a message that arrived while the sheet was open is left unread, and it brings the item
     straight back. It took the newest part on hand, so that answer was read, and removed, unseen */
  /* what the Inbox calls an item when it names one: the row's Remove, and a toast that does not hold the Undo slot */
  function nameOf(i) { return i.kind === "messages" ? "your conversation with " + i.from : i.title; }
  /* v5.57 (fourth review of v5.57): the removals waiting on their floor's read (below), so a second press waits with them.
     v5.57 (sixth review of v5.57): each holds its press's number, and the read's landing goes on only while that number is
     still there. A press that removes the item at once, or a reply to it, drops the wait (the newer act wins): the landing
     removed the item again after the member had put it back with Undo, and removed a case the member had just answered.
     v5.57 (seventh review of v5.57): a reply to the item, or its withdrawal, sent while the wait is on holds it until the
     act lands (acting, actOn): written, the act drops the removal (the member answered or withdrew it); not written, the
     removal goes on, or says it could not be made. The reply dropped it when sent, so a reply that failed lost the member's
     Remove with no word, and a withdrawal never dropped it, so the landing removed the request through the member's own
     withdrawal. A press while an act is out reads again under its own number, and wins over the act */
  var floorRead = {}, acting = {};
  /* acting[id]: the acts still out that hold the removal waiting on id ({ n, wait }); wait holds the landings parked until
     the last of them lands */
  function actOn(id, w) {
    var s = floorRead[id]; if (!s) return w;
    var a = acting[id] = acting[id] || { n: 0, wait: [] };
    a.n++;
    var landed = function (written) {
      if (written && floorRead[id] === s) delete floorRead[id];
      if (acting[id] === a && --a.n === 0) { delete acting[id]; a.wait.forEach(function (f) { f(); }); }
    };
    w.then(function () { landed(true); }, function () { landed(false); });
    return w;
  }
  /* v5.57 (fifth review of v5.57): each press that removes is numbered (pressed). A removal whose floor read lands after a
     newer press is not the latest, so its toast keeps its own Undo but takes neither the Undo slot (group) nor Ctrl+Z from
     the newer one, and the landing moves the focus only if the member left it where the press put it. The late toast took
     both, so Undo and Ctrl+Z put back the earlier case and the newer removal could not be undone.
     v5.57 (sixth review of v5.57): slot is the number of the press whose toast holds the slot and Ctrl+Z (0 when none does),
     and a landing takes them when it is newer than that press. It gave them up to any newer press, so a newer press that
     showed no toast (its own read still out, or failed), or one whose toast had gone (Undo, Ctrl+Z, a refusal, its six
     seconds), left the late removal with no Ctrl+Z, or left Ctrl+Z on an older removal. A toast without the slot names its
     item: two that read "Removed from your Inbox" could not be told apart */
  var pressed = 0, slot = 0;
  function hideMsg(p, id, upTo, also) {
    var i = inbox(p).filter(function (x) { return x.id === id; })[0]; if (!i) return;
    var seq = also ? also.seq : 0, f0 = also ? also.f0 : document.activeElement, who = uid();
    if (upTo && i.kind !== "alerts" && S2.us(upTo) < i.us) { i.through = upTo; i.us = S2.us(upTo); }   /* i is this call's own */
    /* v5.57 (fourth review of v5.57): a case whose member's own part is newer than its bound stops a microsecond before an
       unread alert about it (floorOf). With older alerts left unread on the league (Show older) or none read, the one the
       league stops before may not be on hand, and the page said removed what came back: so it is read first
       (S2.notifs.firstUnreadAbout), and the removal waits for it. A read that fails removes nothing and says so. also is
       what that read found, with the bound it was read for: an item that moved meanwhile is read again */
    var N = S2.notifs, ownAt = i.kind === "cases" && (N.more || N.alertsErr || !N.list) ? ownCase(i.rec) : null;
    if (ownAt && ownAt.us > i.us && !(also && also.at === i.through)) {
      if (floorRead[id] && !acting[id]) return;
      var at = i.through;
      if (!seq) seq = ++pressed;   /* a read again for an item that moved meanwhile is still its first press */
      delete acting[id];   /* a press after a reply or a withdrawal was sent: that act no longer drops this removal (above) */
      floorRead[id] = seq;
      /* a landing parks while an act that holds the removal is out (acting); one that finds another member shown says
         nothing (seventh review of v5.57: it said "It could not be removed. You signed out." over the new member's Inbox) */
      var after = function (go) { return function (x) { var run = function () { if (floorRead[id] !== seq) return; delete floorRead[id]; if (uid() !== who) return; go(x); }; if (acting[id]) acting[id].wait.push(run); else run(); }; };
      N.firstUnreadAbout(i.ref, at).then(after(function (n) { hideMsg(me(), id, upTo, { at: at, n: n, seq: seq, f0: f0 }); }),
        after(function (e) { S2.toast("It could not be removed. " + whyNot(e), "err"); }));
      return;
    }
    if (!also) delete floorRead[id];   /* this press removes it now: a read still out for it lands on nothing (above) */
    if (!seq) seq = ++pressed;
    var latest = seq > slot;
    i.alsoUnread = also && also.n ? { ts: also.n.ts, us: also.n.us } : null;
    var row = S2.$('[data-w="inbox"] [data-row="' + CSS.escape(id) + '"]'), next = row && (row.nextElementSibling || row.previousElementSibling);
    var nextId = next && next.getAttribute("data-row"), st = applyLocal(i, true), own = function () { return S2.$('[data-w="inbox"] .hqx-open[data-id="' + CSS.escape(id) + '"]'); };
    /* where the press left the focus (fifth review of v5.57): on its own row, on the opener the sheet gave it back to, or
       nowhere. Read before the repaint, which keeps a focus elsewhere in the list and drops one inside the leaving row.
       v5.57 (sixth review of v5.57): or on the list itself, where hq.js keep() puts the focus when a repaint inside the
       leaving row's fade (a new alert's, after the read landed) draws the list without that row; the fade's end left it
       there (seventh review of v5.57: this said the repaint came while the read was out, where keep() finds the row's new
       opener instead) */
    var focusHere = function () { var a = document.activeElement; return !also || !a || a === document.body || a === f0 || a === S2.$('[data-w="inbox"]') || !!(row && row.contains(a)); };
    /* v5.57 (second review of v5.57): removed from its open sheet after something newer arrived, the item stays (the newer
       part is unread and brings it back), so its row stays put and keeps the focus, and the toast says why. It faded out
       and came back, the next row took the focus, and the toast said it was removed */
    var stays = inbox(p).some(function (x) { return x.id === id; });
    if (S2.notifs.sync) S2.notifs.sync();
    if (stays) { var k0 = focusHere(); paintInbox(me()); var o = own(); if (o && k0) o.focus({ preventScroll: true }); }
    else leave(row, function () {
      var k = focusHere();
      paintInbox(me());
      var to = nextId && S2.$('[data-w="inbox"] [data-row="' + CSS.escape(nextId) + '"] .hqx-open');
      if (to && k) to.focus({ preventScroll: true });
    });
    var undone = false, offer = null;
    send(id, function () { return S2.write("inbox_hide", rpcArgs(i, true), { as: who }); }).catch(function (e) {
      /* v5.57 (seventh review of v5.57): another member is shown now, so none of this member's Inbox is on the page to put
         back: it drew the last member's alert in the new member's Inbox, and said a removal of theirs failed */
      if (uid() !== who) { if (offer) offer.close(); return; }
      if (undone) return reread();
      if (offer) offer.close();   /* nothing to undo: the item is back */
      st.undo(); paintInbox(me());
      S2.toast("It could not be removed. " + whyNot(e), "err");
      reread();
    });
    /* the latest removal's Undo also answers Ctrl+Z (Cmd+Z), and the toast waits while it holds the pointer or the focus
       (js/core.js S2.toast): a keyboard user could not reach it at the foot of the page in six seconds. After it, the item's
       row takes the focus (v5.57, second review of v5.57: the toast's button left and focus fell to <body>). One that is not
       the latest (fifth review of v5.57, above) keeps its Undo button in a toast of its own */
    var undo = { label: "Undo", run: function () {
      /* v5.57 (seventh review of v5.57): only for the member who removed it. The toast outlives a sign-in in another tab (its
         six seconds wait while its tab is hidden), and its Undo went out as the member signed in there: it undid their own
         removal of the same conversation or club filing, and drew the last member's alert in their Inbox */
      /* v5.57 (eighth review of v5.57): after a sign-out it says so (it said another member had signed in) */
      if (uid() !== who) return S2.toast(uid() ? "Another member is signed in now, so it was not put back." : "You are signed out now, so it was not put back.", "err");
      undone = true; st.keep(); paintInbox(me());
      var o = own(); if (o) o.focus({ preventScroll: true });
      send(id, function () { return S2.write("inbox_hide", rpcArgs(i, false, st.was), { as: who }); }).catch(function (e) {
        if (uid() !== who) return;
        S2.toast("It could not be put back. " + whyNot(e), "err");
        reread();
      });
    } };
    if (latest) { undo.key = "z"; slot = seq; }
    offer = S2.toast((stays ? "Something newer arrived, so it stays in your Inbox" : "Removed from your Inbox") + (latest ? "" : ": " + nameOf(i)), "",
      latest ? { group: "inbox-hide", action: undo, onGone: function () { if (slot === seq) slot = 0; } } : { action: undo });
  }
  /* the row leaves before the list closes over it: a short fade (the member asked for it, so it is not a surprise to soften
     for long); no movement under reduced motion */
  function leave(row, then) {
    if (!row || !row.animate) return then();
    var done = false, fin = function () { if (!done) { done = true; then(); } };
    var a = row.animate(S2.reduce.matches ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(-12px)" }],
      { duration: 160, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "forwards" });
    a.onfinish = fin; a.oncancel = fin;
    setTimeout(fin, 400);   /* a hidden tab holds the animation; the list must not wait on it */
  }
  /* Mark all read: every alert and every message to the member up to the newest the page holds, and each unread case the
     Inbox shows, up to its newest answer (inbox_read_all), so nothing marked comes back unread on the next load (QA
     2026-12-13: it wrote the alerts alone; a conversation or a case came back unread, and with only those unread the
     button did nothing at all) */
  function readAll(p, btn) {
    var N = S2.notifs, me0 = uid(), list = N.list || [], back = [], dec = 0;
    if (!S2.inboxUnread().n) return;
    var newest = function (rows, ts) { var t = null; rows.forEach(function (r) { t = later(t, stamp(ts(r))); }); return t; };
    var mine = (N.dms || []).filter(function (m) { return m.recipient_id === me0; });
    var a = newest(list, function (n) { return n.ts; }), d = newest(mine, function (m) { return m.created_at; });
    var open = inbox(p).filter(function (i) { return i.kind === "cases" && !i.read; });
    if (btn) btn.disabled = true;
    /* shown at once: every alert and message on hand read, and each unread case read up to its newest answer */
    list.forEach(function (n) { if (!n.read) { n.read = true; back.push(function () { n.read = false; }); } });
    if (N.unreadTotal != null) { dec = N.unreadTotal; N.unreadTotal = 0; }
    mine.forEach(function (m) { if (!m.read_at) { m.read_at = d.ts; back.push(function () { m.read_at = null; }); } });
    var all = N.marks = N.marks || { "case": {}, dm: {} };
    open.forEach(function (i) {
      var mk = all["case"][i.ref] = all["case"][i.ref] || {}, was = mk.read;
      mk.read = later(mk.read, stamp(i.through)); back.push(function () { mk.read = was; });
    });
    paintInbox(p);
    var args = { p_alerts_through: a ? a.ts : null, p_dms_through: d ? d.ts : null, p_cases: open.map(function (i) { return { id: i.ref, through: i.through }; }) };
    return send("all", function () { return S2.write("inbox_read_all", args, { as: me0 }); })
      .then(function () { if (N.recount) N.recount(); }, function (e) {
        /* v5.57 (seventh review of v5.57): another member is shown now (hideMsg): it raised their unread count by this one's */
        if (uid() !== me0) return;
        back.forEach(function (f) { f(); }); if (N.unreadTotal != null) N.unreadTotal += dec;
        paintInbox(me());
        S2.toast("Not marked read. " + whyNot(e), "err");
        reread();
      });
  }
  /* a case's or a conversation's thread, oldest first, and the box that answers it */
  function threadHtml(i) {
    /* v5.06 (review of v5.03, messages-v501 4 and site-book-tests 1): a case's first message is its filer's, which on a club
       filing another seat made is not this reader's own (it was drawn as "You") */
    var me = uid(), rows = i.kind === "cases" ? [{ author_id: i.rec.profile_id || me, body: i.rec.details || "", created_at: i.rec.created_at }].concat(i.rec.thread || []) : i.rec;
    /* the kit's grouped list (ui.css .list and .row): who and when above each message, the message in the reading size */
    /* v5.01 (R8): the member's own message carries the menu (edit and delete while the case is open and the message came
       after its last decision; a direct message any time), and an edited one says so */
    var line = function (who, at, body, m) {
      var can = m && m.id ? (i.kind === "cases" ? { edit: m.author_id === me && S2.msgOpen(i.rec, m), del: m.author_id === me && S2.msgOpen(i.rec, m) } : { edit: m.sender_id === me, del: m.sender_id === me }) : null;
      return '<div class="row"' + (can && S2.msgAttrs ? S2.msgAttrs(i.kind === "cases" ? "action" : "direct", m, can, me) : "") + '><span class="grow"><span class="sub">' + esc(who) + " · " + esc(M.ago(mins(at))) + (m && S2.msgEdited ? S2.msgEdited(m) : "") + '</span><span class="title">' + esc(body) + "</span></span></div>";
    };
    var out = rows.filter(function (m) { return m.body; }).map(function (m) { return line(m.author_id === me || m.sender_id === me ? "You" : S2.notifs.name(m.author_id || m.sender_id), m.created_at, m.body, m); });
    /* v5.57: at the decision's own time (decided_at); updated_at moves with any later change to the case */
    if (i.kind === "cases" && i.rec.response) out.push(line("The decision", i.rec.decided_at || i.rec.updated_at || i.rec.created_at, i.rec.response));
    return '<div class="list" role="list" aria-label="The conversation">' + out.join("") + "</div>";
  }
  /* an open thread drawn again in place; data-through is the newest part it shows, which its Remove hides up to (hideMsg).
     i missing or removed: the item is no longer the member's to read (every message gone, a seat lost) or no longer in their
     Inbox (removed on another device, or the one message that had brought it back deleted, which left a conversation with
     nothing after its removal to draw), and the thread says so. A reply still goes (held), and brings it back.
     v5.57 (second review of v5.57): focus held inside it stays there, on the same message while it is drawn, else on the
     thread itself (hq.js keep() does this for the panes), so a keyboard user never falls out to <body> with the sheet open */
  function paintThread(host, i) {
    var a = document.activeElement, inside = !!a && a !== host && host.contains(a), msg = inside && a.getAttribute("data-msg"), shown = !!i && !i.hidden;
    host.innerHTML = shown ? threadHtml(i) : '<p class="t-foot">This is no longer in your Inbox.</p>';
    /* v5.57 (third review of v5.57): the bound is the newest part the sheet has shown, so the note keeps the last one. It was
       blanked, and the sheet's Remove (which stays on screen under the note) then removed and read up to the newest part on
       hand: a message that brought the item back while the note showed was read and removed without ever being drawn */
    if (shown) host.setAttribute("data-through", i.through || "");
    if (!inside) return;
    var to = msg && S2.$('[data-msg="' + CSS.escape(msg) + '"]', host);
    if (!to) { if (!host.hasAttribute("tabindex")) host.setAttribute("tabindex", "-1"); to = host; }
    to.focus({ preventScroll: true });
  }
  /* v5.06 (commissioner, 2026-12-03, "Yes, send all"; Rule 2.3): the player who filed a trade request may withdraw it while
     it is open (withdraw_trade_request). A request left open no longer blocks every later one, and this is the way to close
     one the player no longer wants */
  function withdrawHtml(i) {
    var r = i.kind === "cases" && i.rec;
    if (!r || r.type !== "trade_request" || r.profile_id !== uid() || r.status === "resolved" || r.status === "denied") return "";
    return '<div class="hqx-actions" style="margin-top:12px"><button type="button" class="btn secondary" data-inbox-withdraw="' + esc(i.id) + '">Withdraw this request</button></div>';
  }
  function replyHtml(i) {
    /* v5.36 (Rule 1.1): a deleted account reads no messages and the league refuses one to it (review 2026-12-11), so the
       thread says so instead of offering a box whose Send could only fail */
    if (i.kind === "messages" && S2.notifs.isGone(i.other)) return '<p class="t-foot" style="margin-top:16px">This account was deleted, so replies cannot be sent (Rule 1.1).</p>';
    return '<form class="field" data-inbox-reply="' + esc(i.id) + '" style="margin-top:16px"><label for="ibReply">' + "Reply to " + (i.kind === "cases" ? (i.rec.route === "manager" ? "your front office" : "the league office") : esc(i.from)) + "</label>" +
      '<textarea class="input" id="ibReply" rows="3" maxlength="2000"></textarea>' +
      '<p class="hqx-err t-foot" role="alert" hidden></p><div class="hqx-actions"><button type="submit" class="btn">Send</button></div></form>';
  }
  function openMsg(p, id) {
    var i = inbox(p).filter(function (x) { return x.id === id; })[0]; if (!i) return;
    markRead(p, i);   /* repaints first (focus kept), so the sheet returns focus to a live row */
    if (i.kind !== "alerts") return removable(openThread(p, i), i);
    /* an alert's link to the server invite (an https address) opens in a new tab, as the current site's bell does */
    var out = i.go && /^https?:\/\//.test(i.go[1]) ? ' target="_blank" rel="noopener"' : "";
    removable(closeOnLinks(sheet({ title: i.title, who: uid(), back: openerOf(i), html: '<div class="hqx-sheet-msg"><p class="t-foot">' + esc(i.from) + " · " + esc(M.ago(i.mins)) + (i.status ? " · " + esc(i.status) : "") + "</p>" +
      '<p class="t-body">' + esc(i.body) + "</p>" + '<div class="hqx-actions">' + (i.go ? '<a class="btn" href="' + esc(i.go[1]) + '"' + out + " data-close-go>" + esc(i.go[0]) + "</a>" : "") + rmBtn() + "</div></div>" })), i);
  }
  /* v5.57 (review of v5.57): opening an unread item reads it, and the read repaints the list under the sheet, so focus goes
     back to the row's live button when the sheet closes; it went to the Inbox heading */
  function openerOf(i) { return ['[data-w="inbox"] .hqx-open[data-id="' + CSS.escape(i.id) + '"]']; }
  /* v5.57: an open item's own Remove: the sheet closes (focus back on its row), then the row leaves as Remove on the row does */
  function rmBtn() { return '<button type="button" class="btn plain sm" data-inbox-rm>Remove from Inbox</button>'; }
  function removable(sh, i) {
    if (sh && sh.el) sh.el.addEventListener("click", function (e) {
      if (!e.target.closest("[data-inbox-rm]")) return;
      var th = S2.$("[data-inbox-thread]", sh.el), upTo = th && th.getAttribute("data-through");
      sh.close(); hideMsg(me(), i.id, upTo);
    });
    return sh;
  }
  /* a case or a conversation: its thread and a reply that goes through the league's own door (action_messages.insert,
     never a staff-only note; direct_messages.insert), then the thread is read again and repainted in the open sheet */
  function openThread(p, i) {
    /* v5.57 (eleventh review of v5.57): each sheet of the Inbox's names the member it is drawn for (who: js/core.js layerWho),
       as its writes do: the Inbox is drawn for a new member at once, while the page waits on the league read, so by the page
       a thread the new member opened then was the last member's, and their own repaint closed it */
    var sh = closeOnLinks(sheet({ title: i.kind === "cases" ? i.title : i.from, who: uid(), back: openerOf(i), html: '<div class="hqx-sheet-msg">' + (i.kind === "cases" ? '<p class="t-foot">' + esc(i.from) + (i.status ? " · " + esc(i.status) : "") + "</p>" : "") +
      '<div data-inbox-thread data-through="' + esc(i.through || "") + '">' + threadHtml(i) + "</div>" + withdrawHtml(i) + replyHtml(i) + '<div class="hqx-actions hqx-rm-line">' + rmBtn() + "</div></div>" }));
    /* v5.57: a conversation is read by openMsg (markRead: inbox_read, up to its newest message), no longer by mark_dm_read,
       which read every message from the other member, including one that arrived after the page was drawn */
    return sh;
  }
  /* the Inbox's own buttons, delegated once: Show older alerts, Try again, and a reply */
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-inbox-older], [data-inbox-retry], [data-inbox-retry-alerts]"); if (!b) return;
    b.disabled = true;
    /* v5.57 (fourth review of v5.57): a Try again that fails again in the same words is said again. An error box is said
       once (sayOnce), so the read's own repaint drew it without its alert role and a screen reader heard nothing back. New
       words were said by that repaint already */
    /* v5.57 (fifth review of v5.57): and only if nothing said it since the click (saidN). Try again on the alerts waits for
       its count read too, so a later read failing in the same words, said by its own repaint while that count was out, was
       said a second time when it landed */
    var key = b.hasAttribute("data-inbox-retry-alerts") ? "alerts" : b.hasAttribute("data-inbox-retry") ? "mine" : null;
    var errNow = function () { return key === "alerts" ? S2.notifs.alertsErr : key === "mine" ? S2.notifs.mineErr : null; }, was = errNow(), n0 = saidN[key] || 0;
    var run = b.hasAttribute("data-inbox-older") ? S2.notifs.older() : b.hasAttribute("data-inbox-retry-alerts") ? S2.notifs.reload() : S2.notifs.mine(true);
    Promise.resolve(run).then(function () {
      if (was && errNow() === was && (saidN[key] || 0) === n0) { announced[key] = null; if (S2.$('#page [data-w="inbox"]')) paintInbox(me()); }
    }, function (er) { S2.toast(er && er.message || "That could not be read. Try again.", "err"); b.disabled = false; });
  });
  /* v6.19: Accept or Decline on a nomination. One press, as a pool request is answered. Refused or not, the nominations are
     read again, so one the Owner withdrew meanwhile leaves the page with the reason said */
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-nom]"); if (!b || b.disabled) return;
    var v = b.getAttribute("data-nom"), yes = v === "yes", id = b.getAttribute("data-id"), who = uid();
    nomOut = { id: id, v: v };
    S2.$$("[data-nom]", b.parentNode).forEach(function (x) { x.disabled = true; }); b.setAttribute("aria-busy", "true");
    var landed = function (say, kind) {
      nomOut = null; if (uid() !== who) return;
      if (kind === "ok") S2.notifs.noms = (S2.notifs.noms || []).filter(function (x) { return x.id !== id; });
      repaint("ibnoms", nomsInner); S2.toast(say, kind); return S2.notifs.mine(true);
    };
    S2.write("mgmt_nomination_answer", { p_id: id, p_accept: yes }, { as: who }).then(function () {
      return landed(yes ? "You accepted the nomination. The league office votes on it next." : "You declined the nomination. The Owner has been told.", "ok");
    }, function (er) { return landed(whyNot(er), "err"); });
  });
  document.addEventListener("submit", function (e) {
    var f = e.target.closest("[data-inbox-reply]"); if (!f) return;
    e.preventDefault();
    var id = f.getAttribute("data-inbox-reply"), i = held(id), ta = S2.$("textarea", f), err = S2.$(".hqx-err", f), btn = S2.$("button[type=submit]", f), who = uid();
    var txt = (ta.value || "").trim();
    if (!i) { err.textContent = "This is no longer in your Inbox, so it cannot be answered here."; err.hidden = false; return; }
    if (!txt) { err.textContent = "Write a reply first."; err.hidden = false; ta.focus(); return; }
    btn.disabled = true; err.hidden = true;
    /* a removal still waiting on its read is dropped: the member answered it (sixth review of v5.57). v5.57 (seventh review
       of v5.57): once the reply is written (actOn), not when it is sent: a reply that failed dropped the Remove unsaid */
    /* v5.57 (ninth review of v5.57): a reply names the member who sends it (opts.as), as the Inbox's other writes do. It went
       by the page, which another member's sign-in leaves drawn for the last member until the league is read again as them
       (js/live.js drawnFor), so the new member's own reply in their own thread, drawn for them at once, was refused
       meanwhile. One that lands after another member signed in says nothing to them (it told them "Message sent") */
    var w = actOn(id, i.kind === "cases" ? S2.write("action_messages.insert", { row: { request_id: i.rec.id, author_id: who, body: txt, internal: false } }, { as: who })
      : S2.write("direct_messages.insert", { row: { sender_id: who, recipient_id: i.other, body: txt } }, { as: who }));
    w.then(function () { return S2.notifs.mine(true); }).then(function () {
      if (uid() !== who) return;
      ta.value = ""; btn.disabled = false;
      var host = f.parentNode && S2.$("[data-inbox-thread]", f.parentNode);
      if (host) paintThread(host, held(id));
      S2.toast(i.kind === "cases" ? "Reply sent" : "Message sent", "ok");
    }, function (er) { if (uid() !== who) return; btn.disabled = false; err.textContent = S2.forms ? S2.forms.said(er) : er && er.message || "Not sent. Try again."; err.hidden = false; });
  });
  /* v5.06: Withdraw this request, through the one confirm sheet; the request closes with a statement saying it was withdrawn,
     the front office is told, and the open thread repaints in place. v5.57 (third review of v5.57): the league moves the
     member's read mark through their own withdrawal (withdraw_trade_request), so the read after it finds the case read; it
     lit up as answered. v5.57 (fourth review of v5.57): it moves no mark now. The withdrawal names the member as its decider
     (decided_by), and answers() leaves a decision the member made out, so the read after it finds nothing new to them */
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-inbox-withdraw]"); if (!b) return;
    var id = b.getAttribute("data-inbox-withdraw"), i = held(id), who = uid();
    if (!i) return S2.toast("This request is no longer in your Inbox, so it cannot be withdrawn here.", "err");
    var busy = false;
    S2.confirm({ title: "Withdraw your trade request?", who: who, ok: "Withdraw it", cancel: "Keep it", danger: true,
      why: ["Your front office is told, and the request closes with a statement saying you withdrew it. You may file another while trade requests are open (Rule 2.3)."],
      html: '<p class="fl-err" role="alert" data-wd-err hidden></p>',
      onOk: function (sh) {
        var ok = S2.$('[data-cf="ok"]', sh.el), err = S2.$("[data-wd-err]", sh.el);
        if (busy) return false;
        busy = true; ok.disabled = true; err.hidden = true;
        /* v5.57 (seventh review of v5.57): a removal still waiting on its read is dropped once the withdrawal is written, as a
           reply's is (actOn): the landing removed the request through the member's own withdrawal */
        /* v5.57 (ninth review of v5.57): it names the member who withdraws, and a landing after another member signed in says
           nothing to them, as a reply's (above) */
        actOn(id, S2.write("withdraw_trade_request", { p_request: i.rec.id }, { as: who })).then(function () { return S2.notifs.mine(true); }).then(function () {
          if (uid() !== who) return;
          busy = false; sh.close();
          var host = b.closest(".hqx-sheet-msg");
          if (host) {
            var th = S2.$("[data-inbox-thread]", host), w = b.parentNode, had = w && w.contains(document.activeElement);
            if (th) paintThread(th, held(id));
            if (w && w.parentNode) w.parentNode.removeChild(w);
            /* v5.57 (second review of v5.57): the confirm gave the focus back to Withdraw, which goes: the thread takes it */
            if (had && th) { if (!th.hasAttribute("tabindex")) th.setAttribute("tabindex", "-1"); th.focus({ preventScroll: true }); }
          }
          S2.toast("Trade request withdrawn", "ok");
        }, function (er) {
          if (uid() !== who) return;
          busy = false; ok.disabled = false;
          err.textContent = S2.forms ? S2.forms.said(er) : er && er.message || "Not withdrawn. Try again."; err.hidden = false;
        });
        return false;
      } });
  });
  /* a case or a message just filed shows here at once */
  document.addEventListener("s2:filed", function (e) { var f = e.detail && e.detail.flow; if ((f === "case" || f === "message") && S2.notifs && S2.notifs.mine) S2.notifs.mine(true); });
  /* a new alert, a read or a removal (this device's or another's, v5.57), repaints the Inbox widgets in place when the
     Inbox is on screen (the standing rule: never the router, never a page reset) */
  var waitsFor = null;
  S2.live.on("notifs", function () {
    /* v5.57 (eighth review of v5.57): a change of member (a sign-out, or another member signed in over this one, whose clear
       in js/live.js notifsFor says so first) ends the last member's waits: a removal waiting on its read, and the acts holding
       it. They are kept by item, so the next member's Remove of the same item waited on the last member's read and was
       dropped with it. Told by the member, not by the list: a list of none also comes with the count or the cases landing
       before the alerts are read, while a removal may be waiting on its read */
    if (uid() !== waitsFor) { floorRead = {}; acting = {}; waitsFor = uid(); }
    /* v5.57 (fourth review of v5.57): a read that succeeds clears what was said, with the Inbox on screen or not, so the same
       words after a later failure are said again. Only the Inbox's own repaint cleared it, so a read that succeeded while
       the member was on another page left the old words marked as said */
    var N = S2.notifs || {};
    if (!N.mineErr) announced.mine = null;
    if (!N.alertsErr) announced.alerts = null;
    if (S2.$('#page [data-w="inbox"]')) paintInbox(me()); else { refreshNav(); S2.nav.sync(); }
  });
  /* ---------- v5.01 (commissioner, 2026-12-02: "Yes, send all", ruling R8): v4.56's message edit and delete, on the Season 2
     site. The commissioner's words of 2026-11-23: "allow people to edit and delete messages ... right click the text on
     desktop, or hold on mobile and a mini menu pops up with a copy, edit or delete option". The rulings then: a deleted
     message is gone for members and the league office keeps a copy; an edited one is marked (edited) and the office keeps
     what it said; the author changes their own only until the filing or application is decided (a direct message any
     time), and a message written before a filing's decision stays the record even when a reply reopens it (the v5.01 record);
     league staff and the commissioners delete any message on a filing or an application, but not on one they filed or are
     named in, nor on their own application. edit_message and delete_message are the only doors and re-check all of it;
     a row says only what this reader may try: S2.msgAttrs(source, message, { edit, del }). The menu opens on a
     right-click, a 450 ms hold, the Menu key or Shift+F10 on a focused row (Rule 1.3) ---------- */
  var MSGS = {};   /* id -> { src, body, edit, del }, written as each row is drawn */
  S2.msgAttrs = function (src, m, can, who) {
    if (!m || !m.id || !can || !(can.edit || can.del)) return "";
    /* v5.57 (ninth review of v5.57): and the member the row was drawn for, whom its edit and its deletion name (editSheet,
       deleteSheet). Another member's sign-in leaves a page drawn for the last member until the league is read again as them,
       while a thread they open in their Inbox is drawn for them at once: by the page alone, their own edit there was refused */
    /* v5.57 (tenth review of v5.57): an Inbox thread names the member it is drawn for (who, threadHtml's me); any other row
       is the page's (js/live.js S2.drawnFor). Team HQ and the Staff Desk redraw their rows in place, from reads made before
       the page is drawn for a new member and under the last member's role, so a row redrawn then is still the last member's:
       named for the member signed in, its Delete (offered by the last member's role) went out as the new member */
    MSGS[m.id] = { src: src, body: m.body || "", edit: !!can.edit, del: !!can.del, who: (who !== undefined ? who : (S2.drawnFor && S2.drawnFor()) || uid()) || null };
    return ' data-msg="' + S2.esc(m.id) + '" tabindex="0" aria-haspopup="dialog" aria-label="' + S2.esc("Message actions: right-click, hold, or press Shift+F10") + '"';
  };
  S2.msgEdited = function (m) { return m && m.edited_at ? ' <span class="t-foot">(edited)</span>' : ""; };
  /* a filing's message is the author's to change while the filing is open and the message came after its last decision */
  S2.msgOpen = function (rec, m) {
    return !!rec && rec.status !== "resolved" && rec.status !== "denied" && (!rec.decided_at || !m || Date.parse(m.created_at) > Date.parse(rec.decided_at));
  };
  var SAID = { LOCKED: "This has been decided, so its messages stand as the record and can no longer be changed (Rule 1.3).",
    NOT_AUTHORIZED: "This account cannot change that message.", NOT_FOUND: "That message no longer exists.", GONE: "That message was deleted.",
    EMPTY: "A message needs some text. Delete it instead.", TOO_LONG: "A direct message holds at most 2,000 characters." };
  function said(e) { var m = (e && e.message) || "", k = m.split(":")[0]; return SAID[k] || m || "That did not save. Try again."; }
  function changed(id, src) { document.dispatchEvent(new CustomEvent("s2:msgchanged", { detail: { id: id, src: src } })); }
  function editSheet(id) {
    var x = MSGS[id]; if (!x) return;
    var sh = S2.sheet({ title: "Edit your message", who: x.who, html: '<div class="field"><label for="msgEdit">Your message</label><textarea class="input" id="msgEdit" rows="4" maxlength="2000" data-autofocus></textarea></div>' +
      '<p class="t-foot">It is marked (edited), and the league office keeps what it said before (Rule 1.3).</p><p class="hqx-err" role="alert"></p>' +
      '<div class="fl-actions"><button type="button" class="btn" data-x="save">Save</button><button type="button" class="btn secondary" data-x="keep">Cancel</button></div>' });
    var ta = S2.$("#msgEdit", sh.el), err = S2.$(".hqx-err", sh.el); ta.value = x.body;
    sh.el.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-x]"); if (!b || b.disabled) return;
      if (b.dataset.x === "keep") return sh.close();
      var t = (ta.value || "").trim();
      if (!t) { err.textContent = SAID.EMPTY; return; }
      b.disabled = true; err.textContent = "";
      /* v5.57 (ninth review of v5.57): as the member the row was drawn for (S2.msgAttrs); landed after another member signed in,
         it says nothing to them */
      S2.write("edit_message", { p_source: x.src, p_id: id, p_body: t }, { as: x.who }).then(function () {
        x.body = t; sh.close(); changed(id, x.src);
        if (uid() === x.who) S2.toast("Message edited", "ok");
      }, function (e2) { b.disabled = false; err.textContent = said(e2); });
    });
  }
  /* v5.57 (inbox check, 2026-12-13): through the one confirm sheet (S2.confirm), which focuses Keep it. This sheet focused
     Delete, so Enter or Space on opening deleted the message for everyone in the conversation */
  function deleteSheet(id) {
    var x = MSGS[id]; if (!x) return;
    var busy = false;
    S2.confirm({ title: "Delete this message?", who: x.who, ok: "Delete", cancel: "Keep it", danger: true,
      why: ["It leaves the conversation for everyone in it. The league office keeps a copy (Rule 1.3)."],
      html: '<p class="hqx-err" role="alert" data-del-err hidden></p>',
      onOk: function (sh) {
        if (busy) return false;
        var ok = S2.$('[data-cf="ok"]', sh.el), err = S2.$("[data-del-err]", sh.el);
        busy = true; ok.disabled = true; err.hidden = true;
        S2.write("delete_message", { p_source: x.src, p_id: id }, { as: x.who }).then(function () {   /* v5.57: as an edit (above) */
          busy = false; delete MSGS[id]; sh.close(); changed(id, x.src);
          if (uid() === x.who) S2.toast("Message deleted", "ok");
        }, function (e2) { busy = false; ok.disabled = false; err.textContent = said(e2); err.hidden = false; });
        return false;
      } });
  }
  function openMenu(id) {
    var x = MSGS[id]; if (!x) return;
    var sh = S2.sheet({ title: "Message", who: x.who, html: '<div class="fl-actions">' + '<button type="button" class="btn secondary" data-x="copy" data-autofocus>Copy text</button>' +
      (x.edit ? '<button type="button" class="btn secondary" data-x="edit">Edit message</button>' : "") +
      (x.del ? '<button type="button" class="btn secondary" data-x="del">Delete message</button>' : "") + "</div>" });
    sh.el.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-x]"); if (!b) return;
      sh.close();
      if (b.dataset.x === "copy") {
        var done = function () { S2.toast("Copied", "ok"); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(x.body).then(done, function () { S2.toast("Copy was blocked by the browser.", "err"); });
        else S2.toast("Copy is not available in this browser.", "err");
      } else if (b.dataset.x === "edit") editSheet(id);
      else deleteSheet(id);
    });
  }
  document.addEventListener("contextmenu", function (e) {
    var r = e.target.closest && e.target.closest("[data-msg]"); if (!r || !MSGS[r.dataset.msg]) return;
    e.preventDefault(); openMenu(r.dataset.msg);
  });
  document.addEventListener("keydown", function (e) {
    var r = e.target.closest && e.target.closest("[data-msg]"); if (!r || r !== e.target) return;
    if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) { e.preventDefault(); openMenu(r.dataset.msg); }
  });
  /* a 450 ms hold on a touch screen (iOS Safari never fires contextmenu for one); a move or a lift first cancels it */
  var hold = null;
  document.addEventListener("pointerdown", function (e) {
    if (e.pointerType !== "touch") return;
    var r = e.target.closest && e.target.closest("[data-msg]"); if (!r) return;
    var x0 = e.clientX, y0 = e.clientY;
    hold = { id: r.dataset.msg, x: x0, y: y0, t: setTimeout(function () { var id = hold && hold.id; hold = null; if (id) openMenu(id); }, 450) };
  });
  ["pointerup", "pointercancel"].forEach(function (k) { document.addEventListener(k, function () { if (hold) { clearTimeout(hold.t); hold = null; } }); });
  document.addEventListener("pointermove", function (e) { if (hold && (Math.abs(e.clientX - hold.x) > 8 || Math.abs(e.clientY - hold.y) > 8)) { clearTimeout(hold.t); hold = null; } });
  /* v5.01 (R8): a message edited or deleted in an open thread: the member's cases and conversations are read again and
     the open thread repaints in place (never the router) */
  document.addEventListener("s2:msgchanged", function (e) {
    var src = e.detail && e.detail.src; if (src !== "action" && src !== "direct") return;
    var f = S2.$("[data-inbox-reply]"), id = f && f.getAttribute("data-inbox-reply");
    S2.notifs.mine(true).then(function () {
      var host = f && f.parentNode && S2.$("[data-inbox-thread]", f.parentNode);
      if (id && host) paintThread(host, held(id));
    });
  });
  /* what js/pages/hq.js and js/pages/you.js use from this file, looked up by name when called */
  S2._inbox = { KIND: KIND, inbox: inbox, inboxInner: inboxInner, isRead: isRead, openMsg: openMsg, hideMsg: hideMsg, readAll: readAll,
    paintInbox: paintInbox, paneInbox: paneInbox };
})();
