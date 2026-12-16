/* v5.59 (2026-12-16): every Season 2 site write that is built or sent later than its press names the member who pressed
   it, and the survey keeps its state for the member it belongs to (follow-ups 4 and 5 of the v5.57 reviews).
   v5.57 made the write door (js/live.js writeImpl) check the stored sign-in against the member a write was made for:
   opts.as, else the member the page was drawn for, read when the write is asked for. A write asked for later than its
   press (a queue, a debounce, a chain behind another write or a read) read the member then, so once the new member's page
   was drawn it went out as them. The worst (MAJOR, found by the ninth review of v5.57): Available for the rest queued one
   answer per game, and an answer whose turn came after another member signed in on the browser was written to the new
   member's week, under the new member's account.
   RUNS, over stand-in doors that refuse a write naming a member who is not the one signed in (the v5.57 test's 5b and 5d
   pattern): S2.pressedBy (js/core.js); the write door's Owner step for a later write (opts.team, js/live.js); the
   availability queue (js/pages/lineups.js) and You's answers, Available for the rest included (js/pages/you.js); the
   draft room's board save (js/pages/draft.js); the Staff Desk's reads kept per member (js/pages/desk.js); the survey's
   records, its server ask, its save and its sign-up door (js/survey.js). PINS the other later writes: the Game Desk's
   box-score queue and club substitution, the night lineup sheet, the market board, a counter-offer's decline, the sign-up
   and Settings forms, the lobby's server reads and picks, the Control Center's schedule and club save, Team HQ's office
   appointment and You's account switch. SWEEPS every S2.write in js/: one asked for inside a later callback (a promise
   chain, a queue, a timer) names its member. No rule changes (what a member or staffer may or must do is the same); the
   5.59 changelog entry in both books.
   Run: node tools/late-writes-member-v559.test.cjs */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 700))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const STRICT = "\"use strict\";\n";
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const GENDERED = /\b(he|his|him|she|her|hers|himself|herself)\b/i;
/* a piece of a file from an anchor found once to the next anchor after it (to null: the anchor's own line); a missing
   anchor stops the test loudly, never an empty run */
const cut = (src, from, to, label) => {
  const i = src.indexOf(from), j = to == null ? src.indexOf("\n", i) + 1 : src.indexOf(to, i + from.length);
  if (i < 0 || src.indexOf(from, i + 1) >= 0 || j <= 0) throw new Error(label + ": an anchor is missing or not unique");
  return src.slice(i, j);
};
const tick = () => new Promise((r) => setImmediate(r));
const flush = async (k) => { for (let i = 0; i < (k || 8); i++) await tick(); };
const changedHands = () => { const e = new Error("Another member signed in on this browser. Reload the page to go on."); e.code = "S2_CHANGED_HANDS"; return e; };

(async () => {
  const core = R("src/s2/js/core.js"), live = R("src/s2/js/live.js"), lu = R("src/s2/js/pages/lineups.js"), yu = R("src/s2/js/pages/you.js"),
    dr = R("src/s2/js/pages/draft.js"), dk = R("src/s2/js/pages/desk.js"), sv = R("src/s2/js/survey.js"), gd = R("src/s2/js/pages/gamedesk.js"),
    mk = R("src/s2/js/market.js"), tr = R("src/s2/js/trade.js"), fl = R("src/s2/js/flows.js"), lb = R("src/s2/js/lobby.js"),
    cc = R("src/s2/js/pages/control.js"), hq = R("src/s2/js/pages/hq.js");

  console.log("# 1. S2.pressedBy: the member a press belongs to, read at the press (js/core.js)");
  {
    const st = { drawn: "ME" }, pc = { S2: { session: { profileId: "ME" }, drawnFor: () => st.drawn } };
    vm.createContext(pc);
    vm.runInContext(STRICT + cut(core, "  function layerWho(l) {", null, "layerWho") + cut(core, "  S2.pressedBy = function () {", null, "S2.pressedBy"), pc, { filename: "core.js (S2.pressedBy)" });
    const at = { same: pc.S2.pressedBy() };
    pc.S2.session = { profileId: "B" }; at.gap = pc.S2.pressedBy();   /* B signed in; the page is still drawn for ME */
    st.drawn = "B"; at.drawn = pc.S2.pressedBy();
    st.drawn = null; pc.S2.session = { profileId: "C" }; at.none = pc.S2.pressedBy();
    pc.S2.session = { profileId: null }; at.out = pc.S2.pressedBy();
    A("S2.pressedBy is the member the page was drawn for, else the one signed in: a press in the seconds before a new member's page is drawn is the last member's",
      at.same === "ME" && at.gap === "ME" && at.drawn === "B" && at.none === "C" && at.out === null, at);
  }

  console.log("\n# 2. The write door's Owner step names the club the member had at the press (js/live.js, opts.team)");
  {
    const wsrc = cut(live, "  var DOOR = ", "  if (S2.LIVE && !S2._writeImpl)", "writeImpl"), vsrc = cut(live, "  function viaOwner(", "  /* the writer's own tab reads what it changed at once", "viaOwner");
    const sent = []; let sess = null;
    const signed = (id) => ({ data: { session: id ? { user: { id } } : null }, error: null });
    const sb = { auth: { getSession: () => Promise.resolve(sess) },
      rpc: (name, args) => { sent.push(name + (args.p_team_code ? "@" + args.p_team_code : "")); return Promise.resolve(name === "mgmt_request_move" ? { data: 7, error: null } : { data: null, error: new Error("MGMT_APPROVAL_REQUIRED: the Owner approves this club's moves") }); } };
    const wx = { S2: { session: { user: { id: "ME" }, profileId: "ME", teamCode: "MTL" }, SECTIONS: [], ensureSb: () => sb }, Promise, drawnFor: "ME",
      fail: (m, code) => { const e = new Error(m); e.code = code; return e; }, fromDb: (e) => e, settle: (r) => r, tableWrite: () => Promise.reject(new Error("no table writes here")) };
    vm.createContext(wx); vm.runInContext(STRICT + wsrc + vsrc, wx, { filename: "live.js (writeImpl, viaOwner)" });
    const go = async (o) => {
      sent.length = 0;
      try { const r = await wx.writeImpl("save_draft_board", { p_team: "t" }, Object.assign({ approval: "owner", action: "save_draft_board" }, o)); return (r.queued ? "queued:" : "saved:") + sent.join(); }
      catch (e) { return (e.code || e.message.split(":")[0]) + ":" + sent.join(); }
    };
    sess = signed("ME");
    const got = { none: await go({}), tor: await go({ team: "TOR" }), nul: await go({ team: null }) };
    sess = signed("B"); got.hands = await go({ as: "ME", team: "MTL" });
    A("a move the Owner approves goes to the club named at the press (opts.team), else the club of the member signed in; null sends nothing to an Owner and says the gate's refusal",
      got.none === "queued:save_draft_board,mgmt_request_move@MTL" && got.tor === "queued:save_draft_board,mgmt_request_move@TOR" && got.nul === "MGMT_APPROVAL_REQUIRED:save_draft_board", got);
    A("...and once another member signed in, the press's write and its request to the Owner send nothing, and say so", got.hands === "S2_CHANGED_HANDS:", got);
  }

  console.log("\n# 3. The availability queue answers for the member who pressed (js/pages/lineups.js; MAJOR, ninth review of v5.57)");
  const avSrc = cut(lu, "  var AV_Q = Promise.resolve();", "  function ownCount(code, L)", "the availability queue");
  const mkAv = () => {
    const st = { drawn: "ME", writes: [], reads: [], hold: false, held: [], mine: [] };
    const S2 = { session: { profileId: "ME" }, pressedBy: () => st.drawn || S2.session.profileId,
      write(rpc, args, opts) {
        const w = { rpc, profile: args.row.profile_id, as: opts && opts.as, by: S2.session.profileId };
        st.writes.push(w);
        if ((w.as || st.drawn || w.by) !== w.by) { w.refused = true; return Promise.reject(changedHands()); }
        const res = { data: [{ id: "a" + st.writes.length, week_key: args.row.week_key, nights: args.row.nights, late: false }] };
        return st.hold ? new Promise((ok) => st.held.push(() => ok(res))) : Promise.resolve(res);
      } };
    const ctx = { S2, M: { games: [{ id: "g1", night: "n1" }, { id: "g2", night: "n1" }, { id: "g3", night: "n2" }] }, LV: { avail: {} }, OPEN: false, paintSheet() {},
      seasonId: () => "S2", weekKey: () => "w1", nightKey: (g) => g.night, sess: () => S2.session,
      rd: (q) => { const asked = [], c = { from: () => c, select: () => c, eq: (k, v) => { asked.push(k + "=" + v); return c; } }; q(c); st.reads.push(asked.filter((x) => /^profile_id=/.test(x)).join()); return Promise.resolve([]); },
      mineFor: (uid) => { st.mine.push(uid); return { weeks: {}, late: {}, read: {}, saved: {}, gen: 0 }; }, Promise, JSON, Object };
    vm.createContext(ctx); vm.runInContext(STRICT + avSrc, ctx, { filename: "lineups.js (the availability queue)" });
    return { st, ctx };
  };
  {
    const { st, ctx } = mkAv(); st.hold = true;
    const out = ["g1", "g2", "g3"].map((g) => ctx.saveAvailability(g, "yes").then(() => "saved", (e) => e.code || e.message));
    await flush();
    const first = st.writes.length;
    ctx.S2.session = { profileId: "B" }; st.drawn = "B";   /* another member signs in on the browser, and their page is drawn */
    st.hold = false; st.held.splice(0).forEach((f) => f());
    const got = await Promise.all(out);
    A("Available for the rest: each queued answer is read, built and written for the member who pressed, and one whose turn comes after another member signed in is refused, never written to their week",
      first === 1 && JSON.stringify(got) === JSON.stringify(["saved", "S2_CHANGED_HANDS", "S2_CHANGED_HANDS"]) && st.writes.length === 3
      && st.writes.every((w) => w.as === "ME" && w.profile === "ME") && st.reads.length === 3 && st.reads.every((r) => r === "profile_id=ME")
      && st.writes[0].by === "ME" && !st.writes[0].refused && st.writes.slice(1).every((w) => w.refused && w.by === "B"), { got, writes: st.writes, reads: st.reads });
    A("...and the answer that landed after the change of hands is kept as the member's own (LV), never as the new member's answers (MINE)",
      st.mine.length === 0 && !!ctx.LV.avail.ME && !ctx.LV.avail.B, { mine: st.mine, avail: Object.keys(ctx.LV.avail) });
  }
  {
    const { st, ctx } = mkAv();
    ctx.S2.session = { profileId: "B" };   /* B signed in; the page is still drawn for ME */
    const got = await ctx.saveAvailability("g1", "no").then(() => "saved", (e) => e.code);
    A("a press on the last member's page in the seconds before the new member's is drawn answers for the last member, so the door refuses it: nothing is read or written for the new member",
      got === "S2_CHANGED_HANDS" && st.writes.length === 1 && st.writes[0].as === "ME" && st.writes[0].profile === "ME" && st.reads.join() === "profile_id=ME", { got, writes: st.writes, reads: st.reads });
  }
  {
    const { st, ctx } = mkAv();
    const got = await ctx.saveAvailability("g2", "yes", "ME").then(() => "saved", (e) => e.code || e.message);
    A("the member a caller passes is the one answered for (You passes its own), and a landing for the member signed in updates their answers (MINE)",
      got === "saved" && st.writes.length === 1 && st.writes[0].as === "ME" && st.mine.join() === "ME", { got, writes: st.writes, mine: st.mine });
  }

  console.log("\n# 4. You's answers mark only the page of the member who pressed (js/pages/you.js setAvail, restYes)");
  const youSrc = "var PF, DC, AP;\n" + cut(yu, "  function self() {", "  /* the season on screen by name", "self, forget, homeOf") + cut(yu, "  var YW = { who: null,", null, "YW") +
    cut(yu, "  function setAvail(gid, v) {", "  /* the window: the headline says how many games still need an answer", "setAvail, restYes");
  const mkYou = () => {
    const st = { drawn: "ME", calls: [], held: [], hold: false, toasts: [], events: [], paints: [], phase: "before" };
    const games = [{ id: "g1", home: "MTL", away: "TOR" }, { id: "g2", home: "MTL", away: "BOS" }, { id: "g3", home: "NYR", away: "MTL" }];
    const S2 = { session: { profileId: "ME" }, auth: {}, pressedBy: () => st.drawn || S2.session.profileId, $: () => null, toast: (m) => st.toasts.push(st.phase + ":" + m),
      lineups: { saveAvailability: (gid, v, who) => {
        st.calls.push({ gid, v, who, by: S2.session.profileId });
        if (who !== S2.session.profileId) return Promise.reject(changedHands());   /* the write door, as js/live.js runs it */
        const res = { data: [{ late: false }] };
        return st.hold ? new Promise((ok) => st.held.push(() => ok(res))) : Promise.resolve(res);
      } } };
    const ctx = { S2, M: { player: (id) => ({ id, rostered: true, club: "MTL" }) }, ST: { late: {} },
      gameOf: (gid) => games.filter((g) => g.id === gid)[0] || null, answerOf: () => null, weekGames: () => games,
      paintGame: (gid) => st.paints.push(st.phase + ":" + gid), repaint() {}, dueInner: () => "", refreshNav() {},
      document: { dispatchEvent: (ev) => { st.events.push(st.phase + ":" + ev.detail.gid); return true; } },
      CustomEvent: function (type, o) { this.type = type; this.detail = o.detail; }, console: { warn() {} }, Promise, Object };
    vm.createContext(ctx); vm.runInContext(STRICT + youSrc, ctx, { filename: "you.js (setAvail, restYes)" });
    return { st, ctx };
  };
  {
    const { st, ctx } = mkYou(); st.hold = true;
    const queued = ctx.restYes();
    await flush();
    const out = st.calls.length;
    /* B signs in on the browser; their page is drawn, and You's next look starts its state over for them (forget) */
    ctx.S2.session = { profileId: "B" }; st.drawn = "B"; ctx.self(); st.phase = "after";
    st.hold = false; st.held.splice(0).forEach((f) => f());
    await flush(12);
    A("Available for the rest queues an answer per game, one at a time, each for the member who pressed (who)",
      queued === 3 && out === 1 && st.calls.length === 3 && st.calls.every((c) => c.who === "ME" && c.v === "yes"), { queued, out, calls: st.calls });
    A("...and the answers that land or are refused after another member signed in mark nothing of theirs: no paint, no toast, no Try again, no s2:avail",
      ctx.YW.who === "B" && !Object.keys(ctx.YW.unsaved).length && !Object.keys(ctx.YW.busy).length
      && !st.toasts.length && !st.events.length && !st.paints.some((p) => /^after:/.test(p)), { YW: { who: ctx.YW.who, unsaved: ctx.YW.unsaved, busy: ctx.YW.busy }, toasts: st.toasts, events: st.events, paints: st.paints });
  }
  {
    const { st, ctx } = mkYou();
    const r = await ctx.setAvail("g1", "yes");
    A("an answer that lands while the member who pressed is still signed in shows on their page as before (painted, s2:avail)",
      r === true && st.calls.length === 1 && st.calls[0].who === "ME" && st.events.join() === "before:g1" && st.paints.filter((p) => p === "before:g1").length === 2, { r, calls: st.calls, events: st.events, paints: st.paints });
  }
  {
    const { st, ctx } = mkYou();
    ctx.self();   /* the page as drawn for ME */
    ctx.S2.session = { profileId: "B" };   /* B signed in; the page is still drawn for ME */
    const r = await ctx.setAvail("g2", "no");
    A("a press on the last member's page before the new member's is drawn names the last member, and its refusal is not the new member's to see or retry",
      r === false && st.calls.length === 1 && st.calls[0].who === "ME" && st.calls[0].by === "B" && !st.toasts.length && !Object.keys(ctx.YW.unsaved).length && ctx.YW.who === "B",
      { r, calls: st.calls, toasts: st.toasts, YW: ctx.YW.who });
  }
  {
    const { st, ctx } = mkYou();
    ctx.S2.lineups.saveAvailability = (gid, v, who) => { st.calls.push({ gid, v, who }); return Promise.reject(new Error("The window is closed.")); };
    const r = await ctx.setAvail("g3", "yes");
    A("a refusal while the member who pressed is still signed in is theirs: the toast and Try again",
      r === false && st.toasts.length === 1 && /The window is closed/.test(st.toasts[0]) && !!ctx.YW.unsaved.g3, { r, toasts: st.toasts });
  }

  console.log("\n# 5. The draft room's board save names the member who ranked and their club (js/pages/draft.js)");
  const boardSrc = cut(dr, "  function drBoardSave(mine) {", "  /* after a save settles: the edit that waited for it goes", "drBoardSave, drBoardSend");
  const mkBoard = () => {
    const st = { drawn: "ME", writes: [], timers: [], toasts: [], reads: 0 };
    const S2 = { session: { profileId: "ME", teamId: "t-MTL", teamCode: "MTL" }, pressedBy: () => st.drawn || S2.session.profileId, toast: (m) => st.toasts.push(m),
      write(rpc, args, opts) {
        const w = { rpc, p_team: args.p_team, players: args.p_players.join(), as: opts.as, team: opts.team, by: S2.session.profileId };
        st.writes.push(w);
        if ((w.as || st.drawn || w.by) !== w.by) { w.refused = true; return Promise.reject(changedHands()); }
        return Promise.resolve({ data: args.p_players.slice() });
      } };
    const ctx = { S2, BOARD: { t: 0, pending: null, inflight: false, base: ["p1", "p2"], gen: 0, taken: null, reread: false, by: null },
      DR: { board: { MTL: ["p2", "p1"], TOR: ["p9"] } }, DRL: { boardSave: 900 }, M: { team: (c) => ({ id: "t-" + c }) },
      drSess: () => S2.session, drTaken: () => ({}), drBoardNext() {}, drPaint() {}, drErr: (e) => e.message, drBoardRead: () => { st.reads++; },
      setTimeout: (f) => { st.timers.push(f); return st.timers.length; }, clearTimeout() {}, console };
    vm.createContext(ctx); vm.runInContext(STRICT + boardSrc, ctx, { filename: "draft.js (the board save)" });
    return { st, ctx };
  };
  {
    const { st, ctx } = mkBoard();
    ctx.drBoardSave("MTL");   /* ME, Montreal's General Manager, moves a player up */
    ctx.S2.session = { profileId: "B", teamId: "t-TOR", teamCode: "TOR" }; st.drawn = "B";   /* Toronto's signs in on the browser before the ranking settles */
    st.timers.splice(0).forEach((f) => f());
    await flush();
    const w = st.writes[0] || {};
    A("a board edit saved once the ranking settles names the member who made it, their club and its board (opts.as, opts.team, p_team), read at the edit, and is refused once another member signed in",
      st.writes.length === 1 && w.as === "ME" && w.team === "MTL" && w.p_team === "t-MTL" && w.players === "p2,p1" && w.refused === true, st.writes);
    A("...so the last member's ranking never reaches the new member's club board", !st.writes.some((x) => x.p_team === "t-TOR" || x.team === "TOR" || (!x.refused && x.by === "B")), st.writes);
  }
  {
    const { st, ctx } = mkBoard();
    ctx.drBoardSave("MTL"); st.timers.splice(0).forEach((f) => f()); await flush();
    A("with no change of hands the save goes as before, for the member and their club",
      st.writes.length === 1 && !st.writes[0].refused && st.writes[0].as === "ME" && st.writes[0].team === "MTL" && st.writes[0].p_team === "t-MTL", st.writes);
  }

  console.log("\n# 6. The Staff Desk's reads belong to the member they were read for (js/pages/desk.js lvNow, rd)");
  {
    const lvSrc = cut(dk, "  function lvFresh(who) {", "  function rpcRd(name, args)", "lvFresh, lvNow, rd");
    const q = [], dc = { S2: { session: { profileId: "ME" }, rd: () => new Promise((ok, no) => q.push({ ok, no })) }, Promise };
    vm.createContext(dc); vm.runInContext(STRICT + lvSrc, dc, { filename: "desk.js (LV per member)" });
    const mine = dc.lvNow();
    mine.state = "ready"; mine.at = 1; mine.cases = [{ id: "c1" }]; mine.msgs.c1 = ["the commissioner's note"]; mine.file = [{ id: "p1" }]; mine.G = { desk: true, override: true };
    const got = {};
    dc.rd(() => null).then((x) => { got.r1 = x; }, (e) => { got.r1 = "err:" + e.message; });
    dc.rd(() => null).then((x) => { got.r2 = x; }, (e) => { got.r2 = "err:" + e.message; });
    dc.S2.session = { profileId: "B" };   /* a member signs in over the commissioner on the same browser */
    const theirs = dc.lvNow();
    q[0].ok(["the commissioner's cases"]); q[1].no(new Error("refused")); await flush();
    dc.rd(() => null).then((x) => { got.r3 = x; });
    q[2].ok(["their own"]); await flush();
    A("a member who signs in over another on the same browser starts from a desk read for them (LV.for): none of the last member's controls, cases, notes or search",
      mine.for === "ME" && theirs !== mine && theirs.for === "B" && theirs.state === "idle" && theirs.G === null && theirs.cases === null && !Object.keys(theirs.msgs).length && theirs.file === null && dc.lvNow() === theirs,
      { mine: mine.for, theirs: { for: theirs.for, state: theirs.state, G: theirs.G, cases: theirs.cases } });
    A("...a read asked for the last member that lands after the change never settles (no answer, no failure on the new member's desk), and their own reads land",
      !("r1" in got) && !("r2" in got) && JSON.stringify(got.r3) === JSON.stringify(["their own"]), got);
    dc.S2.session = { profileId: null };
    A("...and a sign-out starts it over too", dc.lvNow().for === null && dc.lvNow() !== theirs);
    A("the desk asks for the member's state at each paint and mount, loadAll reads into the LV it began with, and S2._desk.LV (control.js, flows.js) is asked each time",
      /function paint\(r\) \{\n {4}lvNow\(\);/.test(dk) && /function loadAll\(\) \{\n {4}var lv = lvNow\(\);/.test(dk) && dk.includes('if (lv !== LV || !may("desk")) return null;')
      && dk.includes("get LV() { return lvNow(); }") && (dk.match(/\n {4}lvNow\(\);/g) || []).length === 2 && (dk.match(/\bLV = /g) || []).length === 2);
  }

  console.log("\n# 7. The survey keeps its state for the member it belongs to (js/survey.js)");
  const svState = cut(sv, "  /* ---------- state ---------- */", "  /* ---------- screens ---------- */", "the survey's state and rules");
  const svSave = cut(sv, "    var saving = false;\n", "    /* Skip, Done and Continue to sign-up", "the survey's save");
  const svFlow = cut(sv, "  var flow = S2.flow;\n", "  /* ---------- trigger 2:", "the sign-up door");
  const mkSurvey = (answers) => {
    const st = { store: {}, asked: [], held: [], hold: false, writes: [], wheld: [], toasts: [], opened: [], flows: [] };
    const S2 = { session: { profileId: "ME" }, SURVEY_ON: true, has: () => true,
      store: { get: (k, d) => (k in st.store ? JSON.parse(st.store[k]) : d), set: (k, v) => { st.store[k] = JSON.stringify(v); } },
      M: { control: { season: () => ({ calendar: [{ key: "registration_deadline", at: new Date(Date.now() + 86400000).toISOString() }] }) } },
      /* season_survey_done answers for the member signed in when it is asked */
      ensureSb: () => ({ rpc: () => { const r = { data: answers[S2.session.profileId], error: null }; st.asked.push(S2.session.profileId); return st.hold ? new Promise((ok) => st.held.push(() => ok(r))) : Promise.resolve(r); } }),
      write(rpc, args, opts) {
        const w = { rpc, as: opts && opts.as, by: S2.session.profileId };
        st.writes.push(w);
        if ((w.as || w.by) !== w.by) { w.refused = true; return Promise.reject(changedHands()); }
        return new Promise((ok, no) => st.wheld.push({ ok: () => ok({ data: true }), no: () => no(new Error("SURVEY: the survey is closed")) }));
      },
      toast: (m) => st.toasts.push(m), $: () => null, flow: (name) => st.flows.push(name) };
    const ctx = { S2, KEY: "s2-2026", console: { warn() {}, error() {} }, localStorage: { getItem: () => null, setItem() {} },
      payload: (a) => ({ worked: a.worked }), open: (o) => st.opened.push(o.from), Date, JSON, Object, Promise };
    vm.createContext(ctx);
    vm.runInContext(STRICT + svState + "\nfunction mkSave(who, o, sh, root, go, LAST) {\n" + svSave + "  return save;\n}\n" + svFlow, ctx, { filename: "survey.js (state, save, sign-up door)" });
    return { st, ctx };
  };
  const rec = (st, who) => (st.store["survey.s2-2026." + who] ? JSON.parse(st.store["survey.s2-2026." + who]) : {});
  {
    const { st, ctx } = mkSurvey({ ME: true, B: false });
    const me = await ctx.ready();
    ctx.S2.session = { profileId: "B" };   /* ME signs out; B signs in on the same page */
    const them = await ctx.ready();
    A("the server's answer is kept for the member it was asked about: a member who signs in after one who finished is asked about themselves, and their survey may open",
      me === false && them === true && st.asked.join() === "ME,B" && rec(st, "ME").done === "server" && !rec(st, "B").done, { me, them, asked: st.asked, store: st.store });
  }
  {
    const { st, ctx } = mkSurvey({ ME: true, B: false }); st.hold = true;
    const p = ctx.ready(); await flush();
    ctx.S2.session = { profileId: "B" };
    st.held.splice(0).forEach((f) => f());
    const got = await p;
    A("an ask that lands after another member signed in is noted for the member it asked about, never the new one, and opens nothing",
      got === false && rec(st, "ME").done === "server" && !rec(st, "B").done, { got, store: st.store });
  }
  {
    const { st, ctx } = mkSurvey({ ME: false, B: false }); st.hold = true;
    const p = ctx.ready(); await flush();
    ctx.S2.session = { profileId: "B" };
    st.held.splice(0).forEach((f) => f());
    const got = await p;
    A("...and the last member's \"not finished\" does not open the survey for the new member", got === false && st.asked.join() === "ME", { got, asked: st.asked });
  }
  {
    const { st, ctx } = mkSurvey({});
    const sh = { id: "sheet-ME" }, went = [];
    ctx.draftFor = "ME"; ctx.cur = { sh };
    ctx.mkSave("ME", { from: "daily" }, sh, null, (to) => went.push(to), 9)({ worked: "my answer" });
    /* B signs in: the window closes (S2.layer.closeFor), and B opens their own survey and types */
    ctx.cur = null; ctx.S2.session = { profileId: "B" }; ctx.draftFor = "B"; ctx.draft = Object.assign(ctx.blank(), { worked: "their answer" }); ctx.cur = { sh: { id: "sheet-B" } };
    st.wheld.splice(0).forEach((x) => x.ok()); await flush();
    A("Finish names the member the window is for (opts.as), and its answer lands as theirs after a change of hands: their record finished, the new member's not, the new member's draft kept, no toast to them",
      st.writes.length === 1 && st.writes[0].as === "ME" && !!rec(st, "ME").done && rec(st, "ME").last.worked === "my answer" && !rec(st, "B").done && ctx.draft.worked === "their answer"
      && !st.toasts.length && !went.length && !!ctx.askedDone.ME && !ctx.askedDone.B, { writes: st.writes, store: st.store, draft: ctx.draft, toasts: st.toasts, went });
  }
  {
    const { st, ctx } = mkSurvey({});
    const sh = { id: "sheet-ME" };
    ctx.draftFor = "ME"; ctx.cur = { sh };
    ctx.mkSave("ME", { from: "daily" }, sh, null, () => {}, 9)({ worked: "kept answer" });
    ctx.cur = null; ctx.S2.session = { profileId: "B" };
    st.wheld.splice(0).forEach((x) => x.no()); await flush();
    A("a save refused after its window closed keeps the answers as the member's own draft, and says nothing to the member signed in now",
      !!rec(st, "ME").draft && rec(st, "ME").draft.worked === "kept answer" && !rec(st, "B").draft && !st.toasts.length, { store: st.store, toasts: st.toasts });
  }
  {
    const { st, ctx } = mkSurvey({});
    const sh = { id: "sheet-ME" };
    ctx.draftFor = "ME"; ctx.cur = { sh }; ctx.S2.session = { profileId: "B" };   /* B signed in; the window is still ME's */
    ctx.mkSave("ME", { from: "daily" }, sh, null, () => {}, 9)({ worked: "x" }); await flush();
    A("a Finish pressed after another member signed in names the window's member, so the door refuses it: nothing is saved as the new member",
      st.writes.length === 1 && st.writes[0].as === "ME" && st.writes[0].refused === true && !rec(st, "B").done && !rec(st, "ME").done, st.writes);
  }
  {
    const { st, ctx } = mkSurvey({ ME: false });
    ctx.S2.flow("register", {}); await flush();
    A("the sign-up door opens the survey first for a member who has not finished", st.opened.join() === "signup" && !st.flows.length, { opened: st.opened, flows: st.flows });
  }
  {
    const { st, ctx } = mkSurvey({ ME: false }); st.hold = true;
    ctx.S2.flow("register", {}); await flush();
    ctx.S2.session = { profileId: "B" };
    st.held.splice(0).forEach((f) => f()); await flush();
    A("...and an answer that lands after another member signed in opens nothing, neither the survey nor the form: the press was the last member's",
      !st.opened.length && !st.flows.length && st.asked.join() === "ME", { opened: st.opened, flows: st.flows, asked: st.asked });
  }

  console.log("\n# 8. The other later writes name the member who pressed (pinned)");
  const before = (src, a, b) => { const i = src.indexOf(a), j = i < 0 ? -1 : src.indexOf(b, i); return i >= 0 && j > i; };
  A("the Game Desk's box-score queue: each edit names the member who typed it, read before it waits its turn (bx.q)",
    before(gd, "patch = {}, who = S2.pressedBy();", "bx.q = bx.q.then(function () {") && gd.includes('{ sections: ["box"], gameIds: [id], as: who }'));
  A("...and the club substitution's writes, one after another, name the member who pressed",
    before(gd, "var done = [], who = S2.pressedBy();", 'S2.write("set_game_club_substitution"') && /S2\.write\("set_game_club_substitution", \{[^}]*\}, \{ as: who \}\)/.test(gd));
  A("the night lineup sheet: each club's sheet names the member who filed and the club they held, read when the night was filed",
    lu.includes("by = { as: S2.pressedBy(), team: sess().teamCode || null };") && lu.includes("sendSheet(code, g, L, by)") && lu.includes("function sendSheet(code, g, L, by) {")
    && lu.includes('S2.write("set_game_lineup", args, Object.assign({ approval: "owner" }, by))'));
  A("the market board: saved for the member and the club at the edit, and refused if the page acts for another club when it goes",
    mk.includes("var code = liveClub(), who = S2.pressedBy();") && mk.includes('if (liveClub() !== code) return no("club_changed",') && mk.includes('dbAct("save_market_board", { p_team: idOf(code), p_rows: rows }, null, null, who)')
    && mk.includes("function dbAct(rpc, args, sections, approval, as) {") && mk.includes("{ sections: sections || [], approval: approval || null, as: as }"));
  A("a counter-offer: the decline that follows the new offer names the member and the club of the proposal",
    tr.includes("var by = { as: S2.pressedBy(), team: (S2.session && S2.session.teamCode) || null };") && tr.includes("as: by.as, team: by.team });") && tr.includes("T.door.decline(o.counter, by)")
    && tr.includes('decline: function (id, by) { return answer(id, "declined", "trade_decline", "decline a trade offer", by); }') && tr.includes("function answer(id, status, action, summary, by) {")
    && tr.includes('Object.assign({ approval: "owner", action: action, queueArgs: { p_trade: id }, summary: summary }, by)'));
  A("the sign-up form: the registration that follows the profile's details names the same member",
    fl.includes("var s = regSeason(), id = signedIn(), p = ctx.onFile, who = S2.pressedBy();") && fl.includes("match: { id: id } }, { as: who }).then(function () {")
    && fl.includes('onConflict: "season_id,profile_id" }, { sections: ["signups"], as: who });'));
  A("Settings: the jersey number that follows the profile names the same member",
    fl.includes("var id = signedIn(), was = ctx.onFile || {}, num = trim(d.num), who = S2.pressedBy();") && fl.includes('{ sections: ["people"], as: who }).then(function (r) {')
    && fl.includes('S2.write("set_my_jersey_number", { p_number: +d.num }, { sections: ["people", "rosters"], as: who })'));
  A("the lobby: the server reads after the codes and the pick's follow-up name the member who pressed",
    lb.includes("var ids = nightIds(g), who = S2.pressedBy();") && lb.includes('S2.write("resolve_game_server", { p_game: r.id }, { as: who })') && lb.includes("row = LB.picks[g.id] || {}, who = S2.pressedBy();")
    && lb.includes("pref2: rec.pref2 || null }, as: who }).then(function (res) {") && lb.includes('S2.write("resolve_game_server", { p_game: g.id }, { as: who })'));
  A("the Control Center: the schedule's season dates after its games, and the club save's seats after its details, name the member who pressed",
    before(cc, "var who = S2.pressedBy();", 'S2.write("games.insert", { row: out.rows }, { sections: [], as: who })') && cc.includes('{ sections: ["games", "seasons"], as: who }')
    && cc.includes(".filter(Boolean), who = S2.pressedBy();") && cc.includes('{ sections: seats.length ? [] : ["teams"], as: who })') && cc.includes('{ sections: i === seats.length - 1 ? ["teams", "rosters"] : [], as: who })')
    && /shortcut: the logo upload \(CG\.uploadArtwork, storage, not S2\.write\)/.test(cc));
  A("Team HQ: an office appointment, filed once the warnings are read, names the member who pressed as its submitter and its member",
    before(hq, "nominee = M.player(chosen), who = S2.pressedBy();", "S2.officeWarnings([chosen])") && hq.includes("submitted_by: who, nominee_id: chosen, pitch: pitch")
    && hq.includes("repaint: function () { reloadOffice(code); }, as: who })"));
  A("You: the account switch a read asks for names the member the read was for",
    yu.includes("var dc = DC, who = S2.pressedBy();") && yu.includes('return switchDc(pick.discord_id, pick.username || "your new account", who);') && yu.includes("function switchDc(id, name, who) {")
    && yu.includes('S2.write("switch_discord_account", { p_discord_id: String(id) }, { as: who })'));

  console.log("\n# 9. Every write asked for inside a later callback names its member (a sweep of js/)");
  {
    const files = [];
    const walk = (d) => fs.readdirSync(path.join(ROOT, d)).forEach((f) => { const p = d + "/" + f; if (fs.statSync(path.join(ROOT, p)).isDirectory()) walk(p); else if (/\.js$/.test(f) && f !== "rulebook.js") files.push(p); });
    walk("src/s2/js");
    const blank = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));   /* comments out, lines kept */
    const callText = (s, at) => {   /* from S2.write( to its closing parenthesis, strings skipped */
      let d = 0, q = null;
      for (let i = s.indexOf("(", at); i < s.length; i++) {
        const ch = s[i];
        if (q) { if (ch === "\\") i++; else if (ch === q) q = null; continue; }
        if (ch === '"' || ch === "'") q = ch; else if (ch === "(") d++; else if (ch === ")" && --d === 0) return s.slice(at, i + 1);
      }
      return s.slice(at);
    };
    /* the innermost callback on a line decides: a press handler is the press; a promise callback, a reduce over a chain or a
       timer is later (Promise.resolve().then is the same moment); a named function is left to its callers' pins */
    const LATE = /\.then\(function|\breduce\(function|setTimeout\(function|setInterval\(function/, PRESS = /addEventListener\(|\b(send|onOk|run): function/;
    const NAMED = /^\s*(function [\w$]+\(|S2\.[\w.$]+ = function|[\w$]+: function|var [\w$]+ = function)/;
    const lastAt = (re, t) => { let k = -1; for (let m, g = new RegExp(re.source, "g"); (m = g.exec(t));) k = m.index; return k; };
    const decide = (t) => {
      const a = lastAt(LATE, t), b = lastAt(PRESS, t);
      if (a < 0 && b < 0) return null;
      if (b > a) return "press";
      return t.slice(Math.max(0, a - 17), a) === "Promise.resolve()" ? "press" : "late";
    };
    let all = 0;
    const late = [], named = [];
    files.forEach((f) => {
      const s = blank(R(f)), L = s.split("\n"), starts = [];
      let off = 0; L.forEach((l) => { starts.push(off); off += l.length + 1; });
      for (let m, re = /S2\.write\(/g; (m = re.exec(s));) {
        all++;
        let li = 0; while (li + 1 < starts.length && starts[li + 1] <= m.index) li++;
        let verdict = decide(L[li].slice(0, m.index - starts[li])), ind = L[li].length - L[li].trimStart().length;
        for (let j = li - 1; j >= 0 && !verdict; j--) {
          const t = L[j], ti = t.length - t.trimStart().length;
          if (!t.trim() || ti >= ind || !/function\s*[\w$]*\s*\(/.test(t)) continue;
          ind = ti; verdict = decide(t) || (NAMED.test(t) ? "named" : null);
        }
        if (verdict === "late") (/\bas: /.test(callText(s, m.index)) ? named : late).push(f.replace("src/s2/", "") + ":" + (li + 1));
      }
    });
    A("every S2.write asked for inside a promise chain, a queue or a timer in js/ names the member it is for (opts.as): " + named.length + " of " + all + " writes",
      all >= 120 && named.length >= 10 && late.length === 0, { late, named });
  }

  console.log("\n# 10. The site's ES5, plain words, and the 5.59 entry");
  const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/[^\n]*/g, "$1");
  const es5 = (s) => !/=>|`|(^|[;{(\s])(let|const)\s+[A-Za-z_$][\w$]*\s*(=|;|,|\bin\b|\bof\b)/.test(code(s));
  const SRC = { "js/core.js": core, "js/live.js": live, "js/pages/lineups.js": lu, "js/pages/you.js": yu, "js/pages/draft.js": dr, "js/pages/desk.js": dk, "js/survey.js": sv,
    "js/pages/gamedesk.js": gd, "js/market.js": mk, "js/trade.js": tr, "js/flows.js": fl, "js/lobby.js": lb, "js/pages/control.js": cc, "js/pages/hq.js": hq };
  const bad = Object.keys(SRC).filter((f) => !es5(SRC[f]));
  A("the changed files stay in the site's ES5 (no let, const, arrow or template string)", !bad.length, bad);
  const notes = [].concat(...Object.keys(SRC).map((f) => SRC[f].match(/\/\*(?:(?!\*\/)[\s\S])*\*\//g) || [])).filter((c) => c.includes("v5.59"));
  A("the v5.59 notes are in plain words: no dashes, no gendered pronouns (" + notes.length + " notes)",
    notes.length >= 20 && notes.every((c) => !DASHES.test(c) && !GENDERED.test(c)), notes.filter((c) => DASHES.test(c) || GENDERED.test(c)).map((c) => c.slice(0, 160)));
  const ctx = { CG: { ROUTES: {}, AFTER: {} } }; vm.createContext(ctx); vm.runInContext(R("src/live/part3_content.js"), ctx);
  const e = (ctx.CG.CONTENT.rulebook.changelog || []).find((x) => x.version === "5.59"), ej = JSON.stringify(e || {});
  A("the 5.59 entry, dated 2026-12-16, says what a member now sees: a later save goes for the member who pressed, never for one who signed in after",
    !!e && e.dateIso === "2026-12-16" && Array.isArray(e.items) && e.items.length >= 3 && /signs? in/.test(ej) && /availability/i.test(ej) && /survey/i.test(ej), e);
  A("...in plain words: no dashes, no gendered pronouns, no code names",
    !DASHES.test(ej) && !GENDERED.test(ej) && !/(opts\.|pressedBy|S2\.|drawnFor|\bLV\b|\brpc\b|\.js\b|[a-z]+_[a-z]+)/.test(ej), ej.slice(0, 300));
  const s2c = { window: {} }; vm.createContext(s2c); vm.runInContext(R("src/s2/js/rulebook.js"), s2c);
  const s2e = (((s2c.window.S2 && s2c.window.S2.RB) || {}).changelog || []).find((x) => x.version === "5.59");
  A("the Season 2 site's rulebook carries the 5.59 entry as the live book has it", !!e && !!s2e && s2e.dateIso === e.dateIso && s2e.summary === e.summary, s2e);

  console.log("\n" + (n - fail) + "/" + n + " passed");
  if (fail) { console.log(fail + " FAILED"); process.exit(1); }
})().catch((err) => { console.log("FAIL the test itself stopped: " + ((err && err.stack) || err)); process.exit(1); });
