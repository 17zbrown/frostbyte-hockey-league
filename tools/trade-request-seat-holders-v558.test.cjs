/* v5.58 (2026-12-16): seat holders (Owner, General Manager, Assistant General Manager) are never offered the trade request
   card, even when their seat lookup is refused. Commissioner, 2026-12-03 ("Yes, send all"), ruling R11: seat holders get no
   trade request card. Found by the eighth review of v5.57: on a page load whose seat lookup the league refused, the site read
   the refusal as "no seat", showed a seat holder their club from the roster without the seat and offered them the card; the
   database did not refuse the filing either.
   1. Runs js/live.js's viewerOf and apply as written (strict, with the names js/live.js declares beside them) and
      js/flows.js's S2.caseTypes against a stand-in league that refuses chosen lookups: the card fails closed while the seat
      is unknown (S2.session.seatUnread), the member is read again once a few seconds on (a retry, never a loop), and the
      card comes back only when a read answers no seat.
   2. Pins the database record (sql/2026-12-16-trade-request-seat-holders-v558.sql: the request door refuses a seat holder,
      a reply never reopens a seat holder's request, the self-checks) and its rehearsal, carried byte for byte.
   3. Pins Rule 2.3's new sentence in the rendered book and in the Season 2 site's copy, and the changelog entry, found by
      its version. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const STRICT = "\"use strict\";\n";
const root = path.join(__dirname, "..");
const R = (f) => fs.readFileSync(path.join(root, f), "utf8");
let pass = 0, fail = 0;
const A = (name, cond, more) => { if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (more ? "  (" + more + ")" : "")); } };
const count = (s, a) => s.split(a).length - 1;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const HANDLER = /exception\s+when\s+[a-z_]+/i;   /* a handler, not a self-check's own search for one */
const drain = () => new Promise((r) => setImmediate(r));   /* every promise the stand-in league settles has run */

(async () => {
  console.log("1. The trade request card while the seat is unknown, and the one read again");
  const L = R("src/s2/js/live.js"), F = R("src/s2/js/flows.js");
  const liveVars = (...heads) => heads.map((h) => { const i = L.indexOf(h); if (i < 0 || L.indexOf(h, i + 1) >= 0) throw new Error("js/live.js: a declaration line was not found once: " + h); return L.slice(i, L.indexOf("\n", i) + 1); }).join("");
  const stateSrc = L.slice(L.indexOf("  var A = S2.auth = "), L.indexOf("\n", L.indexOf("  var DEFAULTS = ")) + 1);
  const whoSrc = L.slice(L.indexOf("  var PROFILE_COLS = "), L.indexOf("  /* what the header and the pages draw from the viewer"));
  const typesSrc = F.slice(F.indexOf("  var CASE_TYPES = ["), F.indexOf("  var COMPLAINT_ABOUT = "));
  A("the harness finds the sign-in state, viewerOf, apply and S2.caseTypes where it reads them",
    stateSrc.includes("retryFor = null;") && stateSrc.includes("seatUnread: false") && whoSrc.includes("function viewerOf(sb, uid) {") && whoSrc.includes("function apply(sess, quiet) {")
    && !whoSrc.includes("function notifsFor(") && typesSrc.includes("S2.caseTypes = function () {") && typesSrc.includes('["trade_request", "Trade request",'));

  /* the stand-in league: each lookup answered from ans, or refused when ans names it "refuse" */
  let ans = {};
  const answer = (k) => ans[k] === "refuse" ? { data: null, error: { message: "The league could not be reached." } } : { data: ans[k] === undefined ? null : ans[k], error: null };
  const sb = {
    rpc(name) { return Promise.resolve(answer(name)); },
    from(table) {
      const b = { select() { return b; }, update() { return b; }, eq() { return b; }, or() { return b; }, limit() { return b; }, maybeSingle() { return b; }, then(res, rej) { return Promise.resolve(answer(table)).then(res, rej); } };
      return b;
    }
  };
  /* timers of a second or more are held to run by hand (the read again); shorter ones (the profile's own retry) run at once */
  const timers = [], retries = [];
  const c = { S2: { session: {}, ensureSb: () => sb, discordIdentityPatch: () => null, toast() {}, has: () => false, currentSeason: () => ({ number: 2 }), layer: { closeFor() {}, adopt() {} } },
    console: { warn() {}, error() {}, log() {} }, Promise,
    setTimeout: (f, ms) => { if (ms < 1000) { Promise.resolve().then(f); return 0; } timers.push({ f, ms }); return timers.length; } };
  /* S2.refreshViewer reads the stored sign-in and applies it again (js/live.js run); here the stored sign-in is the member shown */
  c.S2.refreshViewer = () => { retries.push(c.S2.session.profileId); return c.S2.__apply({ user: { id: c.S2.session.profileId }, access_token: "t" }, false); };
  vm.createContext(c);
  vm.runInContext(STRICT + "(function () {\n" + liveVars("  var drawnFor = null;", "  var painted = null, routeOwed = false;", "  var banAppealFiled = false;") + stateSrc + "  function notifsFor() {}\n" + whoSrc
    + "\n  S2.__apply = apply; Object.assign(S2.session, DEFAULTS);\n})();", c, { filename: "live.js (who the member is)" });
  /* the deadline and the season are open here: only the seat decides */
  vm.runInContext(STRICT + "(function () {\n  function movesLocked() { return false; }\n  function tradeRequestsClosed() { return false; }\n" + typesSrc + "})();", c, { filename: "flows.js (S2.caseTypes)" });

  const T1 = [{ id: "T1", code: "BOS", owner_profile_id: "O", gm_profile_id: "ME", agm_profile_id: null }];
  const BOS = [{ team_id: "T1", teams: { code: "BOS" } }], NYR = [{ team_id: "T2", teams: { code: "NYR" } }];   /* a manager is rostered on their club (Rule 2.6) */
  const base = (id) => ({ profiles: { id, gamertag: "member", banned: false }, is_staff: false, is_commissioner: false, teams: [], current_season_id: "S2", committees: [], roster_spots: [] });
  const signIn = async (id, o) => { ans = Object.assign(base(id), o || {}); await c.S2.__apply({ user: { id }, access_token: "t" }, true); };
  const signOut = async () => { await c.S2.__apply(null, true); timers.length = 0; retries.length = 0; };
  const answers = (id, o) => { ans = Object.assign(base(id), o || {}); };   /* what the league answers from now on */
  const fire = async () => { timers.splice(0).forEach((t) => t.f()); await drain(); };
  const view = () => { const s = c.S2.session; return { who: s.profileId, seat: s.seat, unread: s.seatUnread, team: s.teamId }; };
  const card = () => c.S2.caseTypes().some((t) => t[0] === "trade_request");
  const others = () => c.S2.caseTypes().some((t) => t[0] === "complaint");

  /* a. the gap: a page load (nothing shown) whose seat lookup is refused, for the General Manager of BOS */
  await signIn("ME", { teams: "refuse", roster_spots: BOS });
  const a1 = view(), k1 = card(), d1 = timers.map((t) => t.ms);
  A("a page load whose seat lookup is refused shows the club the roster gives with the seat unknown, not none, and offers no trade request card (it offered one to a seat holder); the other cards stay",
    same(a1, { who: "ME", seat: null, unread: true, team: "T1" }) && !k1 && others(), JSON.stringify({ a1, k1 }));
  A("...and arms one read of the member again, three to seven seconds on", d1.length === 1 && d1[0] >= 3000 && d1[0] < 7000, JSON.stringify(d1));
  answers("ME", { teams: T1, roster_spots: BOS });
  await fire();
  A("the read again finds the seat: the General Manager is shown their seat and club, the seat known, still no card, and nothing more is armed",
    same(view(), { who: "ME", seat: "gm", unread: false, team: "T1" }) && !card() && same(retries, ["ME"]) && timers.length === 0, JSON.stringify({ v: view(), retries, timers: timers.length }));

  /* b. a player with no seat: the card waits for the seat to be read, then comes back */
  await signOut();
  A("a sign-out clears the seat and its unknown state", same(view(), { who: null, seat: null, unread: false, team: null }), JSON.stringify(view()));
  await signIn("P", { teams: "refuse", roster_spots: NYR });
  const b1 = view(), kb = card(), nb = timers.length;
  answers("P", { roster_spots: NYR });
  await fire();
  A("a player with no seat whose seat lookup is refused has no card while the seat is unknown, and has it once the read again answers no seat (after a sign-out the next sign-in reads again once more)",
    same(b1, { who: "P", seat: null, unread: true, team: "T2" }) && !kb && nb === 1 && same(view(), { who: "P", seat: null, unread: false, team: "T2" }) && card() && same(retries, ["P"]),
    JSON.stringify({ b1, kb, nb, v: view(), retries }));

  /* c. the read again is refused too */
  await signOut();
  await signIn("ME", { teams: "refuse", roster_spots: BOS });
  answers("ME", { teams: "refuse", roster_spots: BOS });
  await fire();
  A("a read again that is refused too arms nothing more (a retry, never a loop), and keeps the seat unknown and the card closed",
    same(retries, ["ME"]) && timers.length === 0 && same(view(), { who: "ME", seat: null, unread: true, team: "T1" }) && !card(), JSON.stringify({ retries, timers: timers.length, v: view() }));
  await signIn("ME", { teams: "refuse", roster_spots: BOS });
  A("...nor does a later read for the same sign-in that is refused (the hourly token refresh): the seat stays unknown", timers.length === 0 && view().unread === true && !card(), JSON.stringify({ timers: timers.length, v: view() }));
  await signIn("ME", { teams: T1, roster_spots: BOS });
  A("...until a read answers it", same(view(), { who: "ME", seat: "gm", unread: false, team: "T1" }) && !card(), JSON.stringify(view()));

  /* d. a seat kept as shown keeps its own known or unknown state */
  await signIn("ME", { teams: "refuse", roster_spots: BOS });
  A("a read for the member already shown whose seat lookup is refused keeps the seat as shown, and known", same(view(), { who: "ME", seat: "gm", unread: false, team: "T1" }) && !card(), JSON.stringify(view()));
  await signOut();
  await signIn("P", { roster_spots: NYR });
  await signIn("P", { teams: "refuse", roster_spots: NYR });
  A("...and a member shown with no seat, known, keeps it (the card stays, as shown); the league refuses the filing if a seat was taken meanwhile",
    same(view(), { who: "P", seat: null, unread: false, team: "T2" }) && card(), JSON.stringify(view()));

  /* e. a read again due for a member no longer shown reads no one */
  await signOut();
  await signIn("ME", { teams: "refuse", roster_spots: BOS });
  const armed = timers.length;
  await c.S2.__apply(null, true);
  await fire();
  A("a read again due after a sign-out reads no one", armed === 1 && retries.length === 0 && view().who === null, JSON.stringify({ armed, retries }));
  await signOut();
  await signIn("ME", { teams: "refuse", roster_spots: BOS });
  await signIn("B", { roster_spots: NYR });
  const nB = timers.length;
  await fire();
  A("...nor one due after another member signed in over this one (their own sign-in read them; all answered, it armed none of its own)",
    nB === 1 && retries.length === 0 && same(view(), { who: "B", seat: null, unread: false, team: "T2" }), JSON.stringify({ nB, retries, v: view() }));

  /* f. another member over a seat holder; other refused lookups; everything answered */
  await signOut();
  await signIn("ME", { teams: T1, roster_spots: BOS });
  await signIn("B", { teams: "refuse", roster_spots: NYR });
  A("another member signed in over a seat holder, whose seat lookup is refused, keeps none of the last member's known seat: theirs is unknown and the card closed",
    same(view(), { who: "B", seat: null, unread: true, team: "T2" }) && !card() && timers.length === 1, JSON.stringify({ v: view(), timers: timers.length }));
  await signOut();
  await signIn("ME", { is_staff: "refuse", teams: T1, roster_spots: BOS });
  A("any refused lookup (here the staff role) arms the one read again", timers.length === 1 && view().unread === false, JSON.stringify({ timers: timers.length, v: view() }));
  await signOut();
  await signIn("ME", { teams: T1, roster_spots: BOS });
  A("a page load whose lookups are all answered arms no read again, and a seat holder's answered seat offers no card",
    timers.length === 0 && same(view(), { who: "ME", seat: "gm", unread: false, team: "T1" }) && !card(), JSON.stringify({ timers: timers.length, v: view() }));

  /* the code the harness ran, by its words */
  A("js/flows.js: the card is held back for an unknown seat, in a clause of its own beside the seat's (v5.03)", count(F, '(c[0] !== "trade_request" || !(S2.session && S2.session.seatUnread)) &&') === 1
    && count(F, '(c[0] !== "trade_request" || !(S2.session && S2.session.seat)) &&') === 1
    && F.includes("ruling R11: seat holders get no trade request card): nor while the"));
  A("js/live.js: a sign-out clears the unknown state and lets the next sign-in read again once; a seat kept as shown keeps its own state",
    L.includes("Object.assign(S2.session, DEFAULTS, { committees: [] }); retryFor = null;") && L.includes("seat: null, seatUnread: false, committees: [] };")
    && L.includes("seatUnread: u.seat ? !!s0.seatUnread : v.unread.seat,"));
  A("js/live.js: the read again goes through S2.refreshViewer for the member it was armed for, and a failure is reported",
    L.includes("if (S2.session.profileId !== user.id) return;") && L.includes('S2.refreshViewer().catch(function (e) { console.error("live.js: reading the member again after a refused lookup failed", e); });')
    && L.includes("}, 3000 + Math.floor(Math.random() * 4000));"));
  A("js/live.js: seatUnread stays out of the repaint key, which rebuilds the page, and says why", !/function viewerKey\(\)[^\n]*seatUnread/.test(L) && L.includes("seatUnread is left out on purpose."));
  A("js/core.js: the Action Center draws its cards when it opens (so a seat read meanwhile is honored without a repaint)",
    R("src/s2/js/core.js").includes('p.innerHTML = navCols(g, "bar"); navMark(p);   /* drawn at each open'));

  console.log("\n2. The database record and its rehearsal");
  const sql = R("sql/2026-12-16-trade-request-seat-holders-v558.sql"), reh = R("sql/2026-12-16-trade-request-seat-holders-v558.rehearsal.sql");
  const head = sql.slice(0, sql.indexOf("\ndo $pre$")).replace(/\n-- ?/g, " ").replace(/\s+/g, " ");
  const part = (h, end) => { const i = sql.indexOf(h); return i < 0 ? "" : sql.slice(i, sql.indexOf(end, i) + end.length); };
  const pre = part("do $pre$", "end $pre$;"), patch = part("do $patch$", "end $patch$;"), chk = part("do $chk$", "end $chk$;");
  const WORDS = "Owners, General Managers and Assistant General Managers cannot request a trade: a manager may not be traded while they hold the seat (Rules 2.3 and 2.6). Step down from your club seat first, then file the request.";
  A("the record says why: ruling R11 (seat holders get no trade request card), Rule 2.6's protection, and the refused seat lookup read as no seat (eighth review of v5.57)",
    head.includes("ruling R11: seat holders get no trade request card") && head.includes("may not be included in a trade, until the role is vacated") && head.includes("eighth review of v5.57") && head.includes("\"no seat\""), head.slice(0, 300));
  A("...it applies only over the three definitions it was written against (md5 of prosrc), or raises",
    pre.includes("'6c2ac9d7a26a35ebc4b47f6477c196c6'") && pre.includes("'e97811ca7fe1482f065d0f8b6976f762'") && pre.includes("'8a034fd0f287319476eb55f294adc927'") && pre.includes("raise exception 'v5.58 seat holders:"));
  A("...each patch is anchored on the full exact text, which must match once, or the migration raises",
    patch.includes("if n <> 1 then raise exception 'v5.58 seat holders: anchor % in % matched % times'") && patch.includes("did not take") && patch.includes("v_fn text[] := array['public.guard_case_insert()', 'public.notify_action_message()'];"));
  A("the request door (guard_case_insert) refuses a trade request from a member who holds a seat at the time of the request, 42501, in the trade request branch, in the words the site shows",
    patch.includes("$o$    new.route := 'manager';\n    v_season := new.season_id;\n$o$")
    && patch.includes("$n$    new.route := 'manager';\n    v_season := new.season_id;\n")
    && patch.includes("    if public.holds_club_seat(new.profile_id) then\n      raise exception '" + WORDS + "'\n        using errcode = '42501';\n    end if;\n$n$"));
  A("...and a reply never reopens a seat holder's decided request (notify_action_message)",
    patch.includes("$o$                and public._open_trade_request(r.profile_id, new.request_id) is null)) then\n$o$")
    && patch.includes("$n$                and public._open_trade_request(r.profile_id, new.request_id) is null\n") && patch.includes("                and not public.holds_club_seat(r.profile_id))) then\n$n$"));
  A("...the seat is read by the one definition, public.holds_club_seat, and nothing else is granted or changed",
    count(patch, "public.holds_club_seat(") === 2 && !/\bgrant\b|\brevoke\b|create or replace|drop /i.test(patch + pre + chk));
  A("the self-checks raise unless the refusal is there once, inside the trade request branch before the club is read, in its words; the reply clause once; both functions DEFINER with an empty search_path; no execute for anon, authenticated or PUBLIC; both triggers present and enabled",
    chk.includes("does not refuse a seat holder exactly once") && chk.includes("is not inside the trade request branch, before the club is read") && chk.includes("the refusal''s words")
    && chk.includes("does not keep a seat holder''s request closed") && chk.includes("is not a DEFINER with an empty search_path") && chk.includes("grants changed") && chk.includes("trigger is missing or disabled"));
  A("the record holds no exception handler (a caught error commits what came before it)", !HANDLER.test(sql));
  A("the record carries its rehearsal and the migration it was applied as, the grant audit at zero rows",
    head.includes("REHEARSAL OK (rolled back)") && head.includes("T1 S was refused, 42501") && head.includes("T3 S's request stayed denied")
    && head.includes("Applied as migration v558_trade_request_seat_holders") && head.includes("tools/sql/grant-audit.sql returned zero rows"));
  A("the record's words keep the house rules: no dashes, no spaced hyphens", !DASHES.test(sql) && !/ - /.test(head));
  const car = (reh.match(/-- >>> record\n([\s\S]*?)-- <<< record/) || [])[1] || "";
  A("the rehearsal carries the record from do $pre$ on, byte for byte", !!car && car === sql.slice(sql.indexOf("do $pre$")), car.length + " vs " + sql.slice(sql.indexOf("do $pre$")).length);
  const handlers = reh.match(/exception\s+when\s+[^\n]*/gi) || [];
  A("...a pass undoes itself only by SQLSTATE ZZ001 and an expected refusal is caught only by its own code (42501): no other handler",
    handlers.length >= 2 && handlers.every((h) => /^exception when sqlstate '(ZZ001|42501)' then/.test(h)), JSON.stringify(handlers));
  const tail = reh.slice(reh.indexOf("-- <<< record"));
  A("...and it ends in an uncaught raise, so the whole call rolls back, after checking each pass before (B) and after (A) the record",
    /raise exception 'REHEARSAL OK \(rolled back\): B %; A %', b, a;\nend \$end\$;\s*$/.test(reh) && !/\bcommit\b/i.test(reh)
    && tail.includes("a->>'t1' is distinct from 'refused'") && tail.includes("a->>'t3' is distinct from 'denied'") && tail.includes("b->>'t1' is distinct from 'filed'"));
  A("...and it records its result", reh.includes("REHEARSAL (2026-12-16, main session, one execute_sql transaction, rolled back): raised \"REHEARSAL OK (rolled back): B"));

  console.log("\n3. The rulebook and the changelog");
  const ctx = { window: {}, CG: {} }; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
  vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
  const rb = ctx.CG.CONTENT.rulebook;
  const s = (id) => (ctx.CG.rulebookForFormat(rb, "basic").chapters.filter((ch) => !ch.shelved).flatMap((ch) => ch.sections).find((x) => x.id === id) || { paragraphs: [] }).paragraphs.join(" ");
  const RULE = "A player who holds an Owner, General Manager or Assistant General Manager seat may not file a request while they hold it: a manager may not be included in a trade until the role is vacated (Rule 2.6), and the request would go to their own front office.";
  A("Rule 2.3 (rendered, basic format): a seat holder may not file a trade request while they hold the seat, for Rule 2.6's reason", count(s("2.3"), RULE) === 1);
  A("...set where the rule says who may file a request, before the one open request", s("2.3").includes("once that season's movement is locked (Rule 2.4). " + RULE + " A player may have one (1) open trade request"));
  A("...and Rule 2.6 still gives the reason: a manager may not be included in a trade until the role is vacated", s("2.6").includes("they may not be waived, and they may not be included in a trade, until the role is vacated"));
  A("the Season 2 site's copy of the book carries it (src/s2/js/rulebook.js)", count(R("src/s2/js/rulebook.js"), RULE) === 1);
  const log = (rb.changelog || []).find((x) => x.version === "5.58"), logT = log ? [log.summary].concat(log.items || []).join(" ") : "";
  A("the changelog has a 5.58 entry dated 2026-12-16, its keys in the order the build reads", !!log && log.dateIso === "2026-12-16" && same(Object.keys(log), ["version", "dateIso", "summary", "items"]), JSON.stringify(log && Object.keys(log)));
  A("...it says what changed: no trade request while the seat is unknown, the one read again, the league refuses a seat holder's request, Rule 2.3",
    /trade request/i.test(logT) && /could not read/i.test(logT) && /once/.test(logT) && /refuses a trade request/.test(logT) && /Rule 2\.3/.test(logT), logT);
  A("...and keeps the house rules: no dashes, no spaced hyphens", !!log && !DASHES.test(logT) && !/ - /.test(logT));

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
