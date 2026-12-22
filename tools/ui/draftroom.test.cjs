const S2_BASE = process.env.S2_BASE || (() => { throw new Error("S2_BASE unset: run through tools/ui/run.cjs") })();
/* The live draft room (v5.00 swap, stream g4, 2026-11-24): node tools/ui/run.cjs draftroom
   The Season 2 draft (Saturday, December 12, 9 PM ET) runs on js/pages/draft.js's LIVE room when the switch lands first.
   This drives that room in headless Chromium against a minimal local stub of the client contract
   (~/Developer/cghl-private/contracts/client-api.md): S2.LIVE on, S2.session per reader, S2._writeImpl recording every
   door and answering as the database would (a confirmed pick, a refusal with the database's words, an Owner-approval
   queue), S2.ensureSb returning a fake client whose Realtime channel the suite pushes payloads through, and
   S2.load.sections recording each re-read. The fixture's Season 1 players stand in for the Season 2 sign-ups; every
   club keeps only its Owner and GM. Proves, for each door of the room: who sees it, the exact RPC and arguments, that
   nothing shows as made before the database answers, that a refusal shows the database's reason, the 3/2/1 mirror of
   draft_fits (D-SUPPLY included), the channel, the jittered reconcile, the safety re-read and the auto-advance (front
   offices, staff and commissioners only), the spread re-read when the draft completes, repaint in place (the room's node
   and a typed search survive), and no demo door (S2.override, S2.locked, S2.demo) and no sample copy in the live room.
   v5.00 swap (i3b, 2026-11-25): the mock room is gone (js/pages/draft.js runs only the live room), so every page boots as
   the site build ships it (stream h0's live mode, tools/ui/mock/index.cjs: supabase-js from vendor/, S2.LIVE by itself, the
   recorded production s2_league, no fixture), with install's page layer off so the room's own doubles above stand in for
   the client (page: false): the readings below are the same doors and payloads, now on the real boot. Deleted: "outside
   live mode the room is still the commissioner's mock" (there is no outside now). */
const PW = process.env.PLAYWRIGHT || "/Users/zackbrown/.npm-global/lib/node_modules/@playwright/cli/node_modules/playwright";
const { chromium } = require(PW);
let fails = 0, n = 0;
const A = (name, cond, more) => { n++; console.log((cond ? "PASS " : "FAIL ") + name + (cond || more == null ? "" : "  (" + (typeof more === "string" ? more : JSON.stringify(more)).slice(0, 600) + ")")); if (!cond) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const S2_DET = "Red Wings";   /* the clock band names the club by its name (M.team(code).name), as the mock does */

const PERSONAS = {
  anon: { user: null, profileId: null, accessToken: null, isStaff: false, isCommissioner: false, teamId: null, teamCode: null, seat: null, committees: [] },
  gm: { user: { id: "u-gm" }, profileId: "u-gm", accessToken: "t", isStaff: false, isCommissioner: false, teamId: "team-DET", teamCode: "DET", seat: "gm", committees: [] },
  commish: { user: { id: "u-c" }, profileId: "u-c", accessToken: "t", isStaff: true, isCommissioner: true, teamId: null, teamCode: null, seat: null, committees: [] },
  manager: { user: { id: "u-m" }, profileId: "u-m", accessToken: "t", isStaff: true, isCommissioner: false, teamId: null, teamCode: null, seat: null, committees: ["draft"] },
  staff: { user: { id: "u-s" }, profileId: "u-s", accessToken: "t", isStaff: true, isCommissioner: false, teamId: null, teamCode: null, seat: null, committees: [] }
};
const MODE = process.env.S2_MODE || "fixture", PERSONA = process.env.S2_PERSONA || "anon";
const H = require(process.env.S2_MOCK);   /* the harness: every context boots the real site */
const mock = MODE === "mock" ? H : null;

/* runs in the page: turns the fixture into a Season 2 draft night and installs the stub client */
function setup(o) {
  const M = S2.M, now = Date.now();
  S2.LIVE = true;
  M.view = { season: 2 };
  M.teams.forEach((t) => { t.id = "team-" + t.code; });
  const row = M.control.season(2).settings;
  /* v5.34 re-pin (commissioner, 2026-12-11): the Season 2 row as it stands now, roster 15 and thirteen rounds (minimums 6 F / 4 D / 2 G; 1 G since v5.43) */
  Object.assign(row, { id: "season-2", signup_deadline_at: "2026-12-12T04:59:00Z", roster_max: 15, draft_rounds: 13 });
  /* every club keeps only its Owner and GM; Detroit's are a forward and a defenseman */
  M.players.forEach((p) => { if (p.rostered && p.seat !== "Owner" && p.seat !== "GM") { p.rostered = false; p.seat = null; } });
  ["Owner", "GM"].forEach((seat, i) => { if (!M.players.some((p) => p.rostered && p.club === "DET" && p.seat === seat)) {
    const spare = M.players.filter((p) => !p.rostered && p.unit); Object.assign(spare[spare.length - 1 - i], { rostered: true, club: "DET", seat: seat, squad: "pro" }); } });
  M.players.filter((p) => p.rostered && p.club === "DET").forEach((p) => { if (p.seat === "Owner") { p.pos = "C"; p.unit = "F"; } if (p.seat === "GM") { p.pos = "LD"; p.unit = "D"; } p.squad = "pro"; p.salary = 0; });
  const free = M.players.filter((p) => !p.rostered && p.unit && p.pos);
  const take = (u, k) => free.filter((p) => p.unit === u).slice(0, k);
  let pool = take("F", 40).concat(take("D", 20), take("G", o.noGoalies ? 0 : 6));
  pool.forEach((p) => { p.tenures = []; });
  M.signups = pool.map((p) => ({ pid: p.id, tag: p.tag, pos: p.pos, status: "pending", at: "2026-12-01T00:00:00Z", player: p }));
  const late = free.filter((p) => p.unit === "F")[45];
  if (late) { late.tenures = []; M.signups.push({ pid: late.id, tag: late.tag, pos: late.pos, status: "pending", at: "2026-12-12T12:00:00Z", player: late }); window.__late = late.id; }
  window.__pool = { F: take("F", 40).map((p) => p.id), D: take("D", 20).map((p) => p.id), G: o.noGoalies ? [] : take("G", 6).map((p) => p.id) };
  /* v5.54: the club's board on record, by place in the pool ([group, index] pairs), for the room's one read of draft_boards */
  window.__board = (o.board || []).map((x) => window.__pool[x[0]][x[1]]);
  /* the database's side of that board (draft_pick_clears_boards, save_draft_board): a pick takes its player off, the rows
     under them moving up, and keeps the place they held; a reversal puts them back there, or at the end of a board now
     shorter. A save never writes a drafted player, keeps a player its sender did not know (p_known) at their place, and
     answers with the board as saved */
  window.__held = {};
  window.__dbPick = (pid) => { const i = window.__board.indexOf(pid); if (i >= 0) { window.__board.splice(i, 1); window.__held[pid] = i + 1; } };
  window.__dbUnpick = (pid) => { const at = window.__held[pid]; delete window.__held[pid];
    if (at != null && window.__board.indexOf(pid) < 0) window.__board.splice(Math.min(at, window.__board.length + 1) - 1, 0, pid); };
  const order = ["DET"].concat(M.teams.map((t) => t.code).filter((c) => c !== "DET")), nC = order.length, picks = [];
  for (let r = 1; r <= 13; r++) for (let s = 1; s <= nC; s++) {
    const c = r % 2 ? order[s - 1] : order[nC - s], ov = (r - 1) * nC + s;
    picks.push({ id: "pk-" + ov, round: r, overall_pick: ov, original_team: c, current_team: c, original_team_id: "team-" + c, current_team_id: "team-" + c, player_id: null, used: false, skipped: false, picked_at: null });
  }
  /* Detroit's first picks already made, with forwards, when a section needs a nearly full club */
  (o.detForwards ? picks.filter((k) => k.current_team === "DET").slice(0, o.detForwards) : []).forEach((k, i) => {
    k.used = true; k.player_id = window.__pool.F[i]; k.picked_at = new Date(now - 60000 + i).toISOString(); });
  const at = o.atDetPick ? picks.filter((k) => k.current_team === "DET" && !k.used)[0].overall_pick : o.current || 1;
  M.draft = o.empty ? { state: null, picks: [] } : {
    state: o.status === "none" ? null : { season_number: 2, status: o.status, pick_seconds: 120, current_overall: at,
      clock_ends_at: o.status === "live" ? new Date(now + (o.expired ? -2000 : 115000)).toISOString() : null,
      paused_remaining: o.status === "paused" ? 77 : null, order_meta: { snake: true }, updated_at: new Date(now).toISOString() },
    picks: picks };
  if (!o.mock) S2.session = JSON.parse(o.session);   /* in --mode mock the persona's session is j1's, and stays */
  Object.assign(S2._draftRoom, o.knobs || {});
  /* the stub client */
  window.__calls = []; window.__rereads = []; window.__demo = []; window.__toasts = [];
  /* every toast in the order it was raised (an error toast sits in its own lane, so the DOM order is not the time order) */
  const toast0 = S2.toast; S2.toast = function (m) { window.__toasts.push(String(m)); return toast0.apply(this, arguments); };
  window.__pickMode = o.pickMode || "confirm";
  const advance = () => { const st = M.draft.state; if (st) { const next = M.draft.picks.filter((k) => !k.used && !k.skipped && k.overall_pick > st.current_overall)[0]; st.current_overall = next ? next.overall_pick : st.current_overall; } };
  if (!o.mock) S2._writeImpl = (rpc, args, opts) => {
    window.__calls.push({ rpc: rpc, args: JSON.parse(JSON.stringify(args)), approval: opts.approval || null, sections: opts.sections || null, action: opts.action || null,
      queue: opts.queueArgs ? JSON.parse(JSON.stringify(opts.queueArgs)) : null });
    return new Promise((res, rej) => setTimeout(() => {
      const fail = (code, message) => rej(Object.assign(new Error(message), { code: code, hint: null }));
      if (window.__refuse && window.__refuse[rpc]) return fail("P0001", window.__refuse[rpc]);
      if (rpc === "draft_make_pick") {
        if (window.__pickMode === "refuse") return fail("P0001", "That pick does not fit: after this pick the club would still need 1 goaltender to reach the roster minimums, with 1 pick left. Draft a player of another position.");
        if (window.__pickMode === "queue") return res({ data: "move-1", queued: true });
        if (window.__pickMode === "confirm") { const k = M.draft.picks.filter((x) => x.id === args.p_pick)[0]; k.used = true; k.player_id = args.p_player; k.picked_at = new Date().toISOString(); advance(); window.__dbPick(args.p_player); }
      }
      if (rpc === "save_draft_board") {
        const gone = {}, list = []; M.draft.picks.forEach((k) => { if (k.used && k.player_id) gone[k.player_id] = true; });
        args.p_players.forEach((x) => { if (!gone[x] && list.indexOf(x) < 0) list.push(x); });
        if (args.p_known) window.__board.slice().forEach((x, i) => { if (args.p_known.indexOf(x) < 0 && list.indexOf(x) < 0) list.splice(Math.min(i + 1, list.length + 1) - 1, 0, x); });
        if (list.length > 60) return fail("P0001", "The board caps at 60 players.");
        window.__board = list;
        return res({ data: list.slice() });
      }
      if (opts.repaint) opts.repaint({ data: null });
      res({ data: null });
    }, 120));
  };
  window.__rt = { joins: [], handlers: {}, cb: null, removed: 0, boardReads: [], rpcs: [] };
  window.__dept = o.dept == null ? false : o.dept;
  window.__con = o.con || null;
  S2.ensureSb = () => ({
    channel(name) { const ch = { binds: [], on(ev, f, fn) { window.__rt.handlers[f.table] = fn; ch.binds.push(f.table + ":" + f.event); return ch; },
      subscribe(cb) { window.__rt.joins.push({ name: name, binds: ch.binds.slice() }); window.__rt.cb = cb; setTimeout(() => cb("SUBSCRIBED"), 0); return ch; } }; return ch; },
    removeChannel() { window.__rt.removed++; },
    /* has_department(p_key), the database's answer to "may this staffer run the draft room"; "error" refuses the read.
       v5.37: draft_pool_console_names(p_season), the pool's console names for the card's ChelHead link, as the database
       answers it: every staged pool player (drafted ones too: the room, not the stub, keeps a drafted player's link off
       the card), each named "<tag> Pad&1" so the link's encoding shows; window.__con { error } refuses it, { delay } answers late */
    rpc(name, args) { window.__rt.rpcs.push({ name: name, args: args });
      if (name === "draft_pool_console_names") { const c = window.__con || {}, ids = [].concat(window.__pool.F, window.__pool.D, window.__pool.G);
        const out = c.error ? { data: null, error: { code: "42501", message: c.error } } : { data: ids.map((id) => ({ profile_id: id, console_name: M.player(id).tag + " Pad&1" })), error: null };
        return new Promise((ok) => setTimeout(() => ok(out), c.delay || 0)); }
      const d = window.__dept;
      return Promise.resolve(d === "error" ? { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } } : { data: d === true, error: null }); },
    /* draft_boards is the room's read; any other table (the real boot's own session reads, js/live.js) answers empty */
    from(t) { const q = { f: [], select(c) { q.sel = c; return q; }, eq(k, v) { q.f.push(k + "=" + v); return q; }, order(k) { q.o = k; return q; }, maybeSingle() { q.one = true; return q; },
      then(ok, bad) { if (t !== "draft_boards") return Promise.resolve({ data: q.one ? null : [], error: null }).then(ok, bad);
        window.__rt.boardReads.push({ t: t, f: q.f.slice(), sel: q.sel, o: q.o });
        /* v5.54: window.__readErr refuses the read; window.__readDelay answers it late, with the board as it stood when read */
        const out = window.__readErr ? { data: null, error: { message: window.__readErr } } : { data: (window.__board || []).map((id, i) => ({ profile_id: id, rank: i + 1 })), error: null };
        return (window.__readDelay ? new Promise((w) => setTimeout(w, window.__readDelay)) : Promise.resolve()).then(() => out).then(ok, bad); } }; return q; }
  });
  /* S2.reread, the one re-read (js/live.js), recorded: the fixture has no s2_league body to read again */
  S2.reread = (sections) => { window.__rereads.push(sections.join(",")); return Promise.resolve(true); };
  window.__push = (table, eventType, row) => window.__rt.handlers[table]({ eventType: eventType, new: row || {}, old: {} });
  /* every demo door, watched: the live room must never open one. Only a call from js/pages/draft.js counts (the shell's
     own inbox reads S2.demo.transactions; that is its owner's to wire, not the room's) */
  const fromRoom = () => /\/pages\/draft\.js/.test(new Error().stack || "");
  ["override", "locked"].forEach((k) => { const f = S2[k]; S2[k] = function () { if (fromRoom()) window.__demo.push(k); return f.apply(this, arguments); }; });
  if (S2.demo) Object.keys(S2.demo).forEach((k) => { const f = S2.demo[k]; if (typeof f === "function") S2.demo[k] = function () { if (fromRoom()) window.__demo.push("demo." + k); return f.apply(this, arguments); }; });
}

(async () => {
  const b = await chromium.launch(), errs = [];
  async function room(o) {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage();
    p.on("pageerror", (e) => errs.push(e.message));
    /* the three the room logs on purpose: a refused auto-advance, an unread draft key and unread console names (v5.37),
       each also said on the page */
    p.on("console", (m) => { if (m.type() === "error" && !/draft_auto_advance failed|has_department\('draft'\) could not be read|draft_pool_console_names could not be read/.test(m.text())) errs.push(m.text()); });
    await p.addInitScript(() => { try { localStorage.setItem("s2.introSeen", "true"); localStorage.setItem("s2.survey", JSON.stringify({ done: "2026-11-01" })); } catch (e) { /* storage blocked */ } });
    /* main session 2026-11-25 (release check): --mode mock boots the real site too (i3f retired demo mode), so the context
       opts into live mode before the page loads, as the persona with its writes and the page layer (S2_MOCK, the session) */
    await H.install(ctx, mock ? { live: true, persona: PERSONA, writes: o.writes || {} } : { live: true, persona: "anon", page: false });
    await p.goto(S2_BASE + "#/season");
    await p.waitForFunction(() => window.S2 && S2.M && S2._draftRoom && S2.LIVE && S2.auth && S2.auth.sub, null, { timeout: 30000 });
    await p.evaluate(setup, Object.assign({ status: "live" }, o, { mock: !!mock, session: JSON.stringify(PERSONAS[o.persona || "anon"] || {}) }));
    await p.evaluate(() => { location.hash = "#/draft"; });
    await p.waitForSelector("#drRoom"); await wait(250);
    await p.evaluate(() => { document.getElementById("drRoom").__kept = 1; });
    return p;
  }
  const done = (p) => p.context().close();
  const calls = (p) => p.evaluate(() => window.__calls);
  const toast = (p) => p.evaluate(() => window.__toasts[window.__toasts.length - 1] || "");
  const kept = (p) => p.evaluate(() => document.getElementById("drRoom").__kept === 1);
  const cell = (p, n) => p.evaluate((x) => { const c = document.querySelector('[data-cell="' + x + '"]'); return c ? c.textContent + "|" + c.className : null; }, n);
  const poolIds = (p) => p.evaluate(() => [...document.querySelectorAll("#drPoolList .lg-dr-pr .lg-dr-pt")].map((a) => a.getAttribute("href").replace("#/player/", "")));

  const rpcs = (p) => p.evaluate(() => window.__rt.rpcs);
  /* v5.37: every front office, staffer and commissioner is asked for the console names behind the ChelHead link; the checks
     of what else the room asks set that one read aside ("the ChelHead link (v5.37)" checks it), and still fail on any other */
  const asksBut = async (p) => (await rpcs(p)).filter((x) => x.name !== "draft_pool_console_names");
  if (mock) { await mockRun(); return; }

  console.log("## a spectator (signed out) watches the live board, read-only");
  let p = await room({ persona: "anon", knobs: { reconcile: [20, 40] } }), r;
  r = await p.evaluate(() => ({ drafts: document.querySelectorAll("[data-draft]").length, stars: document.querySelectorAll("[data-star]").length, cc: !!document.querySelector(".lg-dr-cc"),
    doors: [...document.querySelectorAll("[data-dr]")].map((x) => x.dataset.dr), clock: document.getElementById("drClock").textContent, head: document.getElementById("drHead").textContent,
    text: document.getElementById("app").textContent, joins: window.__rt.joins, rereads: window.__rereads.slice() }));
  A("no Draft button, no star, no controls, and no Show more (v5.35: the whole pool shows at once)", r.drafts === 0 && r.stars === 0 && !r.cc && r.doors.length === 0, r);
  A("the clock runs from the league's clock_ends_at", /^1:5\d$/.test(r.clock), r.clock);
  A("Detroit is first on the clock", r.head === S2_DET, r.head);
  A("the room joins the draft-live channel on draft_state and draft_picks", r.joins.length === 1 && r.joins[0].name === "draft-live" && r.joins[0].binds.join() === "draft_state:*,draft_picks:*", r.joins);
  A("entering a running draft reads nothing more (the pulse and the channel keep it)", r.rereads.length === 0, r.rereads);
  A("no sample chip, no mock or demo copy in the live room", !/\(demo\)|\bsample\b|\bmock\b/i.test(r.text), (r.text.match(/.{40}(\(demo\)|\bsample\b|\bmock\b).{40}/i) || [""])[0]);
  const pid1 = (await poolIds(p))[0];
  await p.evaluate((pid) => { window.__push("draft_picks", "UPDATE", { id: "pk-1", season_number: 2, round: 1, overall_pick: 1, original_team_id: "team-DET", current_team_id: "team-DET", player_id: pid, used: true, skipped: false, picked_at: new Date().toISOString() });
    window.__push("draft_state", "UPDATE", { season_number: 2, status: "live", current_overall: 2, pick_seconds: 120, clock_ends_at: new Date(Date.now() + 120000).toISOString(), paused_remaining: null }); }, pid1);
  await wait(150);
  r = await p.evaluate(() => ({ head: document.getElementById("drHead").textContent, last: (document.querySelector(".lg-dr-last") || {}).textContent || "" }));
  A("a pick's payload lands at once: cell 1 names the player, the last pick line too", /made/.test(await cell(p, 1)) && r.last.length > 10, [await cell(p, 1), r.last]);
  A("the drafted player leaves the pool", (await poolIds(p)).indexOf(pid1) < 0);
  A("the next club is on the clock", /On the clock/.test(await cell(p, 2)) && r.head !== S2_DET && r.head.length > 0, r.head);
  /* QA motion 4 (2026-11-25): a pick that lands is marked where the eye is, its board cell and its row in the round list
     (when that round is shown), with a color fade from the accent (kept under Reduce Motion: color only) */
  const fading = (q, sel) => q.evaluate((sel) => sel.map((s) => { const el = document.querySelector(s); return el ? el.getAnimations().some((a) => a.playState === "running" && a.effect && a.effect.getKeyframes().some((k) => "backgroundColor" in k)) : null; }), sel);
  r = await fading(p, ['#drRoom [data-cell="1"]', "#drp1"]);
  A("the pick that landed fades from the accent on its board cell and its round row", r[0] === true && r[1] !== false, r);
  A("repainted in place: the room's node survives", await kept(p));
  await wait(150);
  A("a spectator does not reconcile after a pick (v2.71: the payload is enough)", (await p.evaluate(() => window.__rereads.length)) === 0);
  await p.evaluate(() => window.__push("draft_picks", "DELETE", { id: "pk-80" })); await wait(120);
  A("a DELETE (a board regenerated) re-reads the draft for everyone", (await p.evaluate(() => window.__rereads.slice(-1)[0])) === "draft");
  await p.evaluate(() => S2.live.emit("picks", { sections: ["draft"] })); await wait(80);
  A("a league pulse repaints the room in place", await kept(p));
  /* the rejoin is held back while the line is read, then let go (the tick joins at most every resub ms) */
  await p.evaluate(() => { S2._draftRoom.resub = 600000; window.__rt.cb("CHANNEL_ERROR"); }); await wait(150);
  r = await p.evaluate(() => ({ line: (document.querySelector('#drNow [role="status"]') || {}).textContent || "", removed: window.__rt.removed }));
  A("a dead channel is let go and said: the board refreshes itself every 90 seconds until it is back", r.removed === 1 && /Reconnecting to the live board\. Until it is back, the board refreshes itself every 90 seconds\./.test(r.line), r);
  await p.evaluate(() => { S2._draftRoom.resub = 0; }); await wait(400);
  r = await p.evaluate(() => ({ joins: window.__rt.joins.length, line: !!document.querySelector('#drNow [role="status"]') }));
  A("the tick joins a new channel, and the line goes", r.joins === 2 && !r.line, r);
  await p.evaluate(() => { const st = S2.M.draft.state; window.__push("draft_state", "UPDATE", { season_number: 2, status: "live", current_overall: st.current_overall, pick_seconds: 120, clock_ends_at: new Date(Date.now() - 3000).toISOString() }); });
  await wait(2200);
  A("a spectator never advances an expired clock", (await calls(p)).length === 0, await calls(p));
  A("no demo door was opened", (await p.evaluate(() => window.__demo)).length === 0, await p.evaluate(() => window.__demo));
  await done(p);

  console.log("## Detroit's GM on the clock");
  p = await room({ persona: "gm", pickMode: "silent", knobs: { boardSave: 100 } });
  r = await p.evaluate(() => ({ hot: document.querySelectorAll('#drPoolList [data-draft]:not(.secondary)').length, stars: document.querySelectorAll("#drPoolList [data-star]").length,
    cc: !!document.querySelector(".lg-dr-cc"), start: !!document.querySelector('[data-dr="start"]'), reads: window.__rt.boardReads, toast: window.__toasts.join(" | ") }));
  A("the pool's Draft buttons are live and every row has a star", r.hot > 10 && r.stars > 10, r);
  A("a GM sees no room controls, and is never asked for the draft key (not staff)", !r.cc && !r.start && (await asksBut(p)).length === 0, await rpcs(p));
  A("the club's board is read from draft_boards: this season, this club, by rank", r.reads.length === 1 && r.reads[0].t === "draft_boards" && r.reads[0].f.join() === "season_id=season-2,team_id=team-DET" && r.reads[0].o === "rank" && r.reads[0].sel === "profile_id,rank", r.reads);
  A("the GM is told they are on the clock", /You are on the clock: 120 seconds/.test(r.toast || ""), r.toast);
  let pid = (await poolIds(p))[0];
  await p.click('#drPoolList [data-draft="' + pid + '"]'); await wait(30);
  r = await p.evaluate((x) => { const b = document.querySelector('#drPoolList [data-draft="' + x + '"]'); return { t: b.textContent, d: b.disabled, others: [...document.querySelectorAll("#drPoolList [data-draft]")].every((y) => y.disabled) }; }, pid);
  A("while the pick is in flight its button says Drafting and every Draft button waits", r.t === "Drafting" && r.d && r.others, r);
  await wait(250);
  let c = (await calls(p))[0];
  A("the pick is draft_make_pick on the clock's pick, through the Owner-approval door, re-reading the draft and rosters",
    c.rpc === "draft_make_pick" && c.args.p_pick === "pk-1" && c.args.p_player === pid && c.approval === "owner" && c.sections.join() === "draft,rosters", c);
  A("a write that changed nothing on record shows nothing made: cell 1 still on the clock, the player still in the pool", /On the clock/.test(await cell(p, 1)) && (await poolIds(p)).indexOf(pid) >= 0, await cell(p, 1));
  await p.evaluate(() => { window.__pickMode = "refuse"; });
  await p.click('#drPoolList [data-draft="' + pid + '"]'); await wait(300);
  r = { toast: await toast(p), btn: await p.evaluate((x) => { const b = document.querySelector('#drPoolList [data-draft="' + x + '"]'); return b.textContent + "|" + b.disabled; }, pid) };
  A("a refused pick shows the database's own reason, and the button is back", r.toast === "Not drafted: That pick does not fit: after this pick the club would still need 1 goaltender to reach the roster minimums, with 1 pick left. Draft a player of another position." && r.btn === "Draft|false", r);
  A("refused: still nothing made", /On the clock/.test(await cell(p, 1)));
  await p.evaluate(() => { window.__pickMode = "queue"; });
  await p.click('#drPoolList [data-draft="' + pid + '"]'); await wait(300);
  A("a GM whose Owner approves draft moves is told the pick went to the Owner", /^Sent to your Owner for approval: .+ is drafted only if they approve it while your club is still on the clock$/.test(await toast(p)), await toast(p));
  await p.evaluate(() => { window.__pickMode = "confirm"; });
  await p.click('#drPoolList [data-draft="' + pid + '"]'); await wait(300);
  r = await p.evaluate(() => ({ sum: document.querySelector(".lg-dr-sum").textContent, roster: [...document.querySelectorAll(".lg-dr-roster li")].map((x) => x.textContent) }));
  A("confirmed: the pick shows as made, the player leaves the pool, the club card counts them", /made/.test(await cell(p, 1)) && (await poolIds(p)).indexOf(pid) < 0 && /^3 of 15 spots filled/.test(r.sum), r.sum);
  /* v5.34 re-pin: thirteen rounds pay $3.75M in round one, down to $750K */
  A("the club card lists the seated Owner and GM, then the pick at round one's pay", /^SeatedOwner/.test(r.roster[0]) && /^SeatedGeneral Manager/.test(r.roster[1]) && /R1.+\$3\.75M$/.test(r.roster[2]), r.roster.slice(0, 3));
  A("the success toast names the player and the club", /to the Detroit Red Wings$/.test(await toast(p)), await toast(p));
  pid = (await poolIds(p))[0];
  await p.click('#drPoolList [data-draft="' + pid + '"]'); await wait(80);
  A("off the clock, Draft says whose turn it is and sends nothing", /are on the clock \(round 1, pick 2\)\. Your next selection is round 2, pick \d+, \d+th overall\./.test(await toast(p)) && (await calls(p)).length === 4, [await toast(p), (await calls(p)).map((x) => x.rpc)]);
  await p.click('#drPoolList [data-star="' + pid + '"]'); await wait(250);
  c = (await calls(p)).slice(-1)[0];
  A("a star saves the club's board whole: save_draft_board with the club and the ranked ids, Owner approval", c.rpc === "save_draft_board" && c.args.p_team === "team-DET" && JSON.stringify(c.args.p_players) === JSON.stringify([pid]) && c.approval === "owner" && c.action === "save_draft_board", c);
  A("the board lists the player", await p.evaluate((x) => !!document.querySelector('#drBoardHost a[href="#/player/' + x + '"]'), pid));
  await p.evaluate(() => { window.__refuse = { save_draft_board: "Only this club's management can edit its draft board." }; });
  await p.click('#drPoolList [data-star="' + pid + '"]'); await wait(300);
  r = await p.evaluate(() => window.__rt.boardReads.length);
  A("a refused board save says why and reads the board back from the league", /^Your board did not save: Only this club's management can edit its draft board\.$/.test(await toast(p)) && r === 2, [await toast(p), r]);
  A("no demo door was opened", (await p.evaluate(() => window.__demo)).length === 0, await p.evaluate(() => window.__demo));
  await done(p);

  console.log("## v5.54: a drafted player leaves the board, whoever drafts them");
  /* commissioner, 2026-12-13: "automatically remove players from a team's draft board after the player has been selected in
     the draft either by another team or the team that had the player on their draft board" */
  p = await room({ persona: "gm", pickMode: "confirm", knobs: { boardSave: 100 }, board: [["F", 0], ["F", 1], ["D", 0]] });
  const bIds = await p.evaluate(() => window.__board.slice());
  const boardRows = (p) => p.evaluate(() => [...document.querySelectorAll("#drBoardHost .lg-dr-bl li")].map((li) => li.getAttribute("data-row") + "#" + li.querySelector(".lg-rk").textContent));
  /* pick 2 as Realtime brings it, made or reversed; the stub database takes its player off the board or puts them back */
  const pick2 = (p, row) => p.evaluate((row) => { const k = S2.M.draft.picks.filter((q) => q.overall_pick === 2)[0];
    if (row.used) { window.__dbPick(row.player_id); window.__pick2 = row.player_id; } else if (window.__pick2) { window.__dbUnpick(window.__pick2); window.__pick2 = null; }
    window.__push("draft_picks", "UPDATE", Object.assign({ id: k.id, season_number: 2, round: 1, overall_pick: 2, current_team_id: k.current_team_id, original_team_id: k.original_team_id, skipped: false }, row)); }, row);
  A("the board reads its three players, ranked 1 to 3", (await boardRows(p)).join() === bIds.map((x, i) => x + "#" + (i + 1)).join(), await boardRows(p));
  await p.click('#drBoardHost [data-draft="' + bIds[0] + '"]'); await wait(350);
  r = { rows: await boardRows(p), rpcs: (await calls(p)).map((x) => x.rpc) };
  A("the club drafts its own board's first: the player leaves the board at once, the rest rank from 1, and nothing saves the board",
    r.rows.join() === [bIds[1] + "#1", bIds[2] + "#2"].join() && r.rpcs.join() === "draft_make_pick", r);
  await pick2(p, { used: true, player_id: bIds[1], picked_at: new Date().toISOString() }); await wait(150);
  r = { rows: await boardRows(p), rpcs: (await calls(p)).map((x) => x.rpc) };
  A("another club drafts the next (the pick arrives over Realtime): it leaves the board too, and still nothing saves", r.rows.join() === bIds[2] + "#1" && r.rpcs.join() === "draft_make_pick", r);
  A("the drafted players are gone from the page's board, not struck through", await p.evaluate(() => !document.querySelector("#drBoardHost li.gone") && !/drafted by/.test(document.getElementById("drBoardHost").textContent)));
  const add = (await poolIds(p)).filter((x) => bIds.indexOf(x) < 0)[0];
  await p.click('#drPoolList [data-star="' + add + '"]'); await wait(300);
  c = (await calls(p)).slice(-1)[0];
  A("a star after the picks saves the board without the drafted players, and sends the board as last read without them too (p_known), to the Owner's queue as well",
    c.rpc === "save_draft_board" && JSON.stringify(c.args.p_players) === JSON.stringify([bIds[2], add]) && JSON.stringify(c.args.p_known) === JSON.stringify([bIds[2]])
    && JSON.stringify(c.queue) === JSON.stringify({ p_players: [bIds[2], add], p_known: [bIds[2]] }), c);
  /* the office reverses pick 2: the stub database puts the player back at the place they held (draft_pick_clears_boards) */
  let reads0 = await p.evaluate(() => window.__rt.boardReads.length);
  await pick2(p, { used: false, player_id: null, picked_at: null }); await wait(200);
  r = { rows: await boardRows(p), reads: (await p.evaluate(() => window.__rt.boardReads.length)) - reads0, rpcs: (await calls(p)).length };
  A("a reversed pick reads the board again, once, and its player is back at the place they held, with no save",
    r.reads === 1 && r.rows.join() === [bIds[1] + "#1", bIds[2] + "#2", add + "#3"].join() && r.rpcs === 2, r);
  /* the same pick drafted and reversed again while a save of the room's own waits: the save goes first, then the read */
  await pick2(p, { used: true, player_id: bIds[1], picked_at: new Date().toISOString() }); await wait(150);
  const add2 = (await poolIds(p)).filter((x) => [add].concat(bIds).indexOf(x) < 0)[0];
  await p.evaluate(() => { S2._draftRoom.boardSave = 400; });
  await p.click('#drPoolList [data-star="' + add2 + '"]'); await wait(50);
  reads0 = await p.evaluate(() => window.__rt.boardReads.length);
  await pick2(p, { used: false, player_id: null, picked_at: null }); await wait(100);
  r = { early: (await p.evaluate(() => window.__rt.boardReads.length)) - reads0 };
  await wait(700);
  c = (await calls(p)).slice(-1)[0];
  r.reads = (await p.evaluate(() => window.__rt.boardReads.length)) - reads0; r.sent = c.args.p_players; r.known = c.args.p_known; r.rows = await boardRows(p);
  A("a reversal while a save waits: no read before the save; the save, sent without the returned player, keeps them at the place they held; then one read",
    r.early === 0 && c.rpc === "save_draft_board" && JSON.stringify(r.sent) === JSON.stringify([bIds[2], add, add2]) && JSON.stringify(r.known) === JSON.stringify([bIds[2], add])
    && r.reads === 1 && r.rows.join() === [bIds[1] + "#1", bIds[2] + "#2", add + "#3", add2 + "#4"].join(), r);
  /* a read still out when the club edits its board: it would show the board without the edit, and the save after it would
     take off the returned player. It is set aside, and the board is read again once the save settles */
  await pick2(p, { used: true, player_id: bIds[1], picked_at: new Date().toISOString() }); await wait(150);
  await p.evaluate(() => { S2._draftRoom.boardSave = 100; window.__readDelay = 600; });
  reads0 = await p.evaluate(() => window.__rt.boardReads.length);
  await pick2(p, { used: false, player_id: null, picked_at: null }); await wait(100);
  await p.click('#drBoardHost [data-star="' + add2 + '"]'); await wait(1700);
  c = (await calls(p)).slice(-1)[0];
  r = { sent: c.args.p_players, known: c.args.p_known, db: await p.evaluate(() => window.__board.slice()), rows: await boardRows(p), reads: (await p.evaluate(() => window.__rt.boardReads.length)) - reads0 };
  A("a read out when the club removes a player is set aside: the removal stands, the returned player keeps the place they held, and the board is read again after the save",
    JSON.stringify(r.sent) === JSON.stringify([bIds[2], add]) && JSON.stringify(r.known) === JSON.stringify([bIds[2], add, add2]) && r.db.join() === [bIds[1], bIds[2], add].join()
    && r.rows.join() === [bIds[1] + "#1", bIds[2] + "#2", add + "#3"].join() && r.reads === 2, r);
  await p.evaluate(() => { window.__readDelay = 0; });
  /* a row moved to the top: its Up button is drawn disabled, so focus moves to the same row's Down button, never the page */
  await p.focus('#drBoardHost [data-key="up-' + add + '"]'); await p.keyboard.press("Enter"); await wait(60); await p.keyboard.press("Enter"); await wait(60);
  r = { rows: await boardRows(p), focus: await p.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-key")) };
  A("a row moved up to first keeps the keyboard on its row: focus goes to its Down button", r.rows[0] === add + "#1" && r.focus === "down-" + add, r);
  await wait(300);
  /* the draft completes: the board keeps its rows with no control on them, and says why */
  await p.evaluate(() => { S2._draftRoom.done = 50; window.__push("draft_state", "UPDATE", { season_number: 2, status: "complete", current_overall: 80, pick_seconds: 120, clock_ends_at: null, paused_remaining: null }); });
  await wait(200);
  r = await p.evaluate(() => ({ x: document.querySelectorAll("#drBoardHost .lg-dr-x").length, mv: document.querySelectorAll("#drBoardHost [data-mv]").length,
    dr: document.querySelectorAll("#drBoardHost [data-draft]").length, rows: document.querySelectorAll("#drBoardHost .lg-dr-bl li").length, note: (document.querySelector("#drBoardHost .lg-dr-note") || {}).textContent || "" }));
  A("the draft complete: the board's rows stay, with no remove, move or Draft control, and a line says the board no longer changes",
    r.x === 0 && r.mv === 0 && r.dr === 0 && r.rows === 3 && /^The draft is complete\. Your board stays as it stood when the draft ended\.$/.test(r.note), r);
  A("no demo door was opened", (await p.evaluate(() => window.__demo)).length === 0, await p.evaluate(() => window.__demo));
  await done(p);
  /* a read that fails after a reversal keeps the board the room holds, under a note, and the room reads again when reopened */
  p = await room({ persona: "gm", pickMode: "confirm", knobs: { boardSave: 100 }, board: [["F", 0], ["D", 0]] });
  const fIds = await p.evaluate(() => window.__board.slice());
  await pick2(p, { used: true, player_id: fIds[0], picked_at: new Date().toISOString() }); await wait(150);
  await p.evaluate(() => { window.__readErr = "permission denied for table draft_boards"; });
  await pick2(p, { used: false, player_id: null, picked_at: null }); await wait(200);
  r = { rows: await boardRows(p), note: await p.evaluate(() => (document.querySelector('#drBoardHost [role="alert"]') || {}).textContent || "") };
  A("a failed read keeps the board on screen under a note that says so",
    r.rows.join() === fIds[1] + "#1" && r.note === "Your board could not be read again: permission denied for table draft_boards. It shows your board as last read, and reads again when you reopen the room.", r);
  /* away to a page that reads no league data (the season page reads parts of the league this stub does not build) */
  await p.evaluate(() => { window.__readErr = null; location.hash = "#/terms"; }); await wait(400);
  await p.evaluate(() => { location.hash = "#/draft"; }); await wait(600);
  r = { rows: await boardRows(p), note: await p.evaluate(() => !!document.querySelector('#drBoardHost [role="alert"]')) };
  A("reopened, the room reads its board again: the returned player is back at the place they held, and the note is gone", r.rows.join() === [fIds[0] + "#1", fIds[1] + "#2"].join() && !r.note, r);
  await done(p);

  console.log("## the minimums mirror of draft_fits (Rule S2.4; 6/4/1 since v5.43)");
  /* v5.43 re-pin (commissioner, 2026-12-12: "allow teams to only have 1 goalie minimum instead of 2"): Detroit has made nine forward picks, not
     eight, so its last four picks must still bring three defensemen and one goaltender and a tenth forward is refused, as
     the eighth was refused under two goaltenders */
  p = await room({ persona: "gm", detForwards: 9, atDetPick: true });
  r = await p.evaluate(() => {
    const row = (pid) => { const a = document.querySelector('#drPoolList a[href="#/player/' + pid + '"]'); if (!a) return null; const li = a.closest("li"), b = li.querySelector("[data-draft]"); return { text: li.textContent, cls: b.className, title: b.title }; };
    return { f: row(window.__pool.F[12]), g: row(window.__pool.G[0]), d: row(window.__pool.D[0]), sum: document.querySelector(".lg-dr-sum").textContent };
  });
  A("eleven of fifteen after nine forward picks; needs three defensemen and a goaltender (v5.43 minimums)", /^11 of 15 spots filled/.test(r.sum) && /Still needs 3 defensemen and a goaltender\./.test(r.sum), r.sum);
  A("a forward would leave Detroit short: the row says so and the button names the database's question",
    r.f && /would leave the club short of the minimums/.test(r.f.text) && /secondary/.test(r.f.cls) && r.f.title === "After this pick the Detroit Red Wings would still need 3 defensemen and a goaltender to reach the minimums, with 3 picks left (Rule S2.4).", r.f);
  A("a goaltender and a defenseman fit", r.g && !/short/.test(r.g.text) && !/secondary/.test(r.g.cls) && r.d && !/short/.test(r.d.text), [r.g, r.d]);
  await done(p);
  p = await room({ persona: "gm", detForwards: 9, atDetPick: true, noGoalies: true });
  r = await p.evaluate(() => { const a = document.querySelector('#drPoolList a[href="#/player/' + window.__pool.F[12] + '"]').closest("li"); return a.textContent; });
  A("D-SUPPLY: with no goaltender left to draft, a forward no longer counts as leaving the club short", !/short/.test(r), r);
  await done(p);

  console.log("## the commissioner runs the room");
  p = await room({ persona: "commish", status: "none" });
  r = await p.evaluate(() => ({ doors: [...document.querySelectorAll("[data-dr]")].map((x) => x.dataset.dr), kick: (document.querySelector(".lg-dr-cc .kicker") || {}).textContent, secs: document.querySelectorAll("[data-sec]").length }));
  A("before the start: Start the draft, the seconds and Redraw the order, under Commissioner", JSON.stringify(r.doors) === '["start","redraw"]' && r.kick === "Commissioner" && r.secs === 4, r);
  A("a commissioner is never asked for the draft key", (await asksBut(p)).length === 0, await rpcs(p));
  A("entering before the start reads the draft once (draft_state is not on the league pulse)", JSON.stringify(await p.evaluate(() => window.__rereads)) === '["draft"]', await p.evaluate(() => window.__rereads));
  await p.click('[data-sec="60"]'); await wait(60);
  A("a seconds choice before the start is the room's, not a write", (await calls(p)).length === 0 && /starts with 60 seconds/.test(await toast(p)));
  await p.click('[data-dr="start"]'); await wait(300);
  A("Start asks first, naming the seats the league requires", await p.evaluate(() => /Owner and General Manager seated/.test(document.querySelector(".sheet").textContent)));
  await p.click('.sheet [data-cf="ok"]'); await wait(300);
  c = (await calls(p))[0];
  A("start_draft with the season and the chosen seconds", c.rpc === "start_draft" && c.args.p_season_number === 2 && c.args.p_pick_seconds === 60 && c.sections.join() === "draft", c);
  await p.click('[data-dr="redraw"]'); await wait(300); await p.click('.sheet [data-cf="ok"]'); await wait(300);
  c = (await calls(p)).slice(-1)[0];
  A("Redraw is generate_draft_board: the season's thirteen rounds, random, no manual order (Season 2: fully random)", c.rpc === "generate_draft_board" && JSON.stringify(c.args) === '{"p_season_number":2,"p_rounds":13,"p_style":"random","p_manual":null}', c);
  await done(p);
  p = await room({ persona: "commish", status: "live", detForwards: 1, current: 2 });
  r = await p.evaluate(() => [...document.querySelectorAll("[data-dr]")].map((x) => x.dataset.dr));
  A("live: Pause, Reset, Skip, Reverse the last pick, Conclude", JSON.stringify(r) === '["pause","reset","skip","undo","conclude"]', r);
  await p.click('[data-dr="pause"]'); await wait(20);
  A("a door in flight is disabled until the database answers", await p.evaluate(() => document.querySelector('[data-dr="pause"]').disabled));
  await wait(250);
  await p.click('[data-dr="reset"]'); await wait(250);
  await p.click('[data-sec="30"]'); await wait(250);
  c = await calls(p);
  A("pause, reset and a new clock: draft_pause, draft_reset_clock (null), draft_reset_clock (30)",
    c[0].rpc === "draft_pause" && JSON.stringify(c[0].args) === '{"p_season_number":2}' && c[1].rpc === "draft_reset_clock" && c[1].args.p_seconds === null && c[2].rpc === "draft_reset_clock" && c[2].args.p_seconds === 30, c);
  A("a new clock says it restarts the pick now too", /reset to 30 seconds, and every pick from now gets 30 seconds/.test(await toast(p)), await toast(p));
  await p.click('[data-dr="skip"]'); await wait(300);
  A("Skip asks first and says a skip cannot be reversed, and the fill at $750K", await p.evaluate(() => { const t = document.querySelector(".sheet").textContent; return /cannot be reversed/.test(t) && /\$750K/.test(t) && /Rule S2\.3/.test(t); }));
  await p.click('.sheet [data-cf="ok"]'); await wait(300);
  await p.click('[data-dr="undo"]'); await wait(300); await p.click('.sheet [data-cf="ok"]'); await wait(300);
  await p.click('[data-dr="conclude"]'); await wait(300); await p.click('.sheet [data-cf="ok"]'); await wait(300);
  c = (await calls(p)).slice(3);
  A("skip, reverse and conclude: draft_skip_pick, draft_reverse_pick on the last pick made, draft_conclude",
    c[0].rpc === "draft_skip_pick" && c[1].rpc === "draft_reverse_pick" && c[1].args.p_pick === "pk-1" && c[1].sections.join() === "draft,rosters" && c[2].rpc === "draft_conclude" && c[2].args.p_season_number === 2, c);
  await p.evaluate(() => { window.__refuse = { draft_pause: "The draft room is run by a commissioner or the draft department." }; });
  await p.click('[data-dr="pause"]'); await wait(300);
  A("a refused control shows the database's words", (await toast(p)) === "The draft room is run by a commissioner or the draft department.", await toast(p));
  await done(p);
  p = await room({ persona: "commish", status: "paused", current: 2 });
  A("paused: the clock shows the paused remainder", (await p.evaluate(() => document.getElementById("drClock").textContent)) === "1:17");
  pid = (await poolIds(p))[0];
  await p.click('#drPoolList [data-draft="' + pid + '"]'); await wait(300);
  c = (await calls(p))[0];
  A("the commissioner picks for the club on the clock while paused, with no Owner queue", c.rpc === "draft_make_pick" && c.args.p_pick === "pk-2" && c.approval === null && /picked on their behalf \(Rule 2\.8\)$/.test(await toast(p)), [c, await toast(p)]);
  await p.click('[data-dr="resume"]'); await wait(300);
  A("Resume is draft_resume", (await calls(p)).slice(-1)[0].rpc === "draft_resume");
  A("no demo door was opened", (await p.evaluate(() => window.__demo)).length === 0, await p.evaluate(() => window.__demo));
  await done(p);

  console.log("## v5.38: On the clock only while the clock runs");
  /* commissioner, 2026-12-12: "Do not show they are on the clock unless the countdown has started. If it is paused, show the
     label as "Paused" or if we have not started the draft, show the label of "Waiting for Draft" or something." A watcher
     follows Detroit, who picks first in the fixture. The room is read before the start (setup with current_overall 1, as
     production stood at 2:36 PM ET on draft day, and with no draft_state row at all), then the same page goes live and
     pauses through the draft_state channel: every label that names the pick reads the state, and the room repaints in place */
  const clockWords = (p) => p.evaluate(() => {
    const room = document.getElementById("drRoom"), t = (s) => (room.querySelector(s) || {}).textContent || "", cell = room.querySelector('#drGrid [data-cell="1"]');
    return { kick: t("#drNow .lg-dr-who .kicker"), meta: t("#drNow .lg-dr-who .lg-dr-meta"), timer: document.getElementById("drClock").getAttribute("aria-label"), role: document.getElementById("drClock").getAttribute("role"),
      status: t(".lg-dr-ms"), chips: [...room.querySelectorAll(".lg-dr-roster .chip, .lg-dr-rl .chip")].map((x) => x.className + "|" + x.textContent),
      cell: t('#drGrid [data-cell="1"] .lg-dr-ct'), cellLabel: cell ? cell.getAttribute("aria-label") : "", cellNow: !!cell && cell.classList.contains("now"),
      dots: [...room.querySelectorAll(".lg-dr-dot")].map((x) => x.className + "|" + (x.nextElementSibling && x.nextElementSibling.classList.contains("sr") ? x.nextElementSibling.textContent : "")),
      mark: [...room.querySelectorAll(".lg-dr-dot")].map((x) => { const c = getComputedStyle(x); return [c.borderLeftWidth, c.borderRightWidth, c.backgroundColor, c.borderLeftColor === getComputedStyle(x.parentElement).color].join(" "); }),
      said: /on the clock/i.test(room.textContent) || [...room.querySelectorAll("[aria-label]")].some((x) => /on the clock/i.test(x.getAttribute("aria-label"))),
      kept: room.__kept === 1 };
  });
  /* pin round 3, read whether Follow the clock is offered, then go back to round 1 (which follows again) */
  const followOffered = async (p) => {
    await p.click('#drRoom [data-round="3"]'); await wait(60);
    const f = await p.evaluate(() => !!document.querySelector('#drRoom [data-round="live"]'));
    await p.click('#drRoom [data-round="1"]'); await wait(60);
    return f;
  };
  for (const st of ["setup", "none"]) {
    p = await room({ status: st });
    r = await clockWords(p);
    A("before the start (" + st + "): the head waits and names the first pick, and the still clock is no timer",
      r.kick === "Waiting for the draft" && /^First pick when the draft starts: round 1, pick 1, 1st overall\. The pick pays \$3\.75M\.$/.test(r.meta) && r.timer === null && r.role === null, r);
    A("before the start (" + st + "): Detroit's card says Waiting for the draft, picks first, and its R1 row and the round list wear the plain chip",
      r.status === "Waiting for the draft, picks first" && r.chips.length === 2 && r.chips.every((x) => x === "chip|Waiting for the draft"), r);
    A("before the start (" + st + "): the board's first cell says Waiting (its label the full words), still marked as the first pick",
      r.cell === "Waiting" && / waiting for the draft$/.test(r.cellLabel) && r.cellNow, r);
    A("before the start (" + st + "): no round dot, no Follow the clock, and nothing in the room says on the clock",
      r.dots.length === 0 && !(await followOffered(p)) && !r.said, r);
    if (st === "none") { await done(p); break; }
    await p.evaluate(() => window.__push("draft_state", "UPDATE", { season_number: 2, status: "live", current_overall: 1, pick_seconds: 120, clock_ends_at: new Date(Date.now() + 120000).toISOString(), paused_remaining: null }));
    await wait(150);
    r = await clockWords(p);
    A("live: On the clock in the head, the timer, the card, both chips, the cell and the red dot, repainted in place",
      r.kick === "On the clock" && /^Round 1, pick 1, 1st overall\./.test(r.meta) && r.timer === "Time left on the clock" && r.role === "timer" && r.status === "On the clock now" &&
      r.chips.length === 2 && r.chips.every((x) => x === "chip live|On the clock") && r.cell === "On the clock" && / on the clock$/.test(r.cellLabel) &&
      JSON.stringify(r.dots) === '["lg-dr-dot|, on the clock"]' && r.kept, r);
    A("live: Follow the clock is offered once another round is pinned", await followOffered(p));
    await p.evaluate(() => window.__push("draft_state", "UPDATE", { season_number: 2, status: "paused", current_overall: 1, pick_seconds: 120, clock_ends_at: null, paused_remaining: 77 }));
    await wait(150);
    r = await clockWords(p);
    A("paused: Paused in the head, the timer, the card, both chips (warn), the cell, and a pause mark in the tab's ink, and nothing says on the clock",
      r.kick === "Paused" && r.timer === "Time left, paused" && r.role === "timer" && r.status === "Paused, picks next when the draft resumes" &&
      r.chips.length === 2 && r.chips.every((x) => x === "chip warn|Paused") && r.cell === "Paused" && / paused$/.test(r.cellLabel) &&
      JSON.stringify(r.dots) === '["lg-dr-dot paused|, paused"]' && JSON.stringify(r.mark) === '["2px 2px rgba(0, 0, 0, 0) true"]' && !r.said && r.kept, r);
    A("paused: the clock shows the paused remainder and Follow the clock still finds the round", (await p.evaluate(() => document.getElementById("drClock").textContent)) === "1:17" && await followOffered(p));
    await done(p);
  }

  console.log("## who runs the clock: the database's own answer (has_department('draft')), asked once");
  const doorsOf = (p) => p.evaluate(() => ({ doors: [...document.querySelectorAll("[data-dr]")].map((x) => x.dataset.dr),
    kick: (document.querySelector(".lg-dr-cc .kicker") || {}).textContent || null, note: (document.querySelector('#drNow .lg-dr-meta[role="status"]') || {}).textContent || "" }));
  p = await room({ persona: "manager", dept: true, detForwards: 1, current: 2 });
  r = await doorsOf(p);
  A("the seated Draft and Bidding manager: the database says yes, so the clock and a skip, never reverse, conclude or the order",
    JSON.stringify(r.doors) === '["pause","reset","skip"]' && r.kick === "Draft and Bidding manager", r);
  /* v5.37: a staffer is also asked for the pool's console names (the ChelHead link), so this counts has_department alone */
  const deptAsks = async (p) => (await rpcs(p)).filter((x) => x.name === "has_department");
  A("asked once: has_department with p_key draft", JSON.stringify(await deptAsks(p)) === '[{"name":"has_department","args":{"p_key":"draft"}}]', await rpcs(p));
  await done(p);
  p = await room({ persona: "staff", dept: false, detForwards: 1, current: 2 });
  r = await doorsOf(p);
  A("an ordinary staffer: the database says no, so no controls (the flip keeps the draft key closed to them)", r.doors.length === 0 && !r.kick && !r.note, r);
  A("the staffer was asked, once", (await deptAsks(p)).length === 1);
  await done(p);
  p = await room({ persona: "staff", dept: true, detForwards: 1, current: 2 });
  r = await doorsOf(p);
  A("a staffer the database lets in (the draft department, before the flip): the controls, headed Draft staff", JSON.stringify(r.doors) === '["pause","reset","skip"]' && r.kick === "Draft staff", r);
  await done(p);
  p = await room({ persona: "staff", dept: "error", detForwards: 1, current: 2 });
  r = await doorsOf(p);
  A("an answer that did not come is said, never read as no", r.doors.length === 0 && /Whether you may run the room could not be checked \(canceling statement due to statement timeout\)\. Reload the page to try again\./.test(r.note), r);
  await done(p);

  console.log("## the clock that ran out, the safety re-read, the reconcile");
  p = await room({ persona: "gm", expired: true, current: 2, knobs: { refire: 15000 } });
  await wait(1900);
  c = (await calls(p)).filter((x) => x.rpc === "draft_auto_advance");
  A("a front office's browser asks the league to advance an expired clock, once", c.length === 1 && c[0].args.p_season_number === 2, c);
  await done(p);
  p = await room({ persona: "gm", current: 2, knobs: { beat: [300, 600], reconcile: [20, 40] } });
  await wait(1300);
  r = await p.evaluate(() => window.__rereads.filter((x) => x === "draft").length);
  A("the safety re-read runs on its beat (45 s for a front office, turned down here)", r >= 3, r);
  await p.evaluate(() => { window.__rereads = []; S2._draftRoom.beat = [60000, 90000]; window.__push("draft_picks", "UPDATE", { id: "pk-2", season_number: 2, round: 1, overall_pick: 2, original_team_id: S2.M.draft.picks[1].original_team_id, current_team_id: S2.M.draft.picks[1].current_team_id, player_id: window.__pool.D[3], used: true, skipped: false, picked_at: new Date().toISOString() }); });
  await wait(120);
  A("a front office reconciles a pick with one jittered draft-only read", JSON.stringify(await p.evaluate(() => window.__rereads)) === '["draft"]', await p.evaluate(() => window.__rereads));
  await p.fill("#drQ", "a"); await wait(60);
  await p.evaluate(() => window.__push("draft_picks", "UPDATE", { id: "pk-3", season_number: 2, round: 1, overall_pick: 3, original_team_id: S2.M.draft.picks[2].original_team_id, current_team_id: S2.M.draft.picks[2].current_team_id, player_id: window.__pool.D[4], used: true, skipped: false, picked_at: new Date().toISOString() }));
  await wait(100);
  r = await p.evaluate(() => ({ v: document.getElementById("drQ").value, f: document.activeElement && document.activeElement.id }));
  A("a pick arriving while the reader types keeps the search and its focus", r.v === "a" && r.f === "drQ" && await kept(p), r);
  await p.evaluate(() => document.getElementById("drRoom").getAnimations({ subtree: true }).forEach((a) => { if (a.effect && a.effect.getComputedTiming().endTime !== Infinity) a.finish(); }));
  await p.evaluate(() => { S2._draftRoom.done = 50; window.__rereads = []; window.__push("draft_state", "UPDATE", { season_number: 2, status: "complete", current_overall: 80, pick_seconds: 120, clock_ends_at: null, paused_remaining: null }); });
  await wait(200);
  /* QA motion 4: a jump of many picks (here to the end) is a catch-up, not a pick landing: nothing is marked */
  A("a catch-up of many picks marks no cell", await p.evaluate(() => !document.getElementById("drRoom").getAnimations({ subtree: true }).some((a) => a.playState === "running" && a.effect && a.effect.getKeyframes().some((k) => "backgroundColor" in k))));
  r = await p.evaluate(() => ({ rr: window.__rereads, head: document.getElementById("drHead").textContent, meta: document.querySelector(".lg-dr-meta").textContent }));
  A("complete: the room says so, with the fill at $750K and the pool", r.head === "The draft is over" && /filled at random about ten minutes after the draft, at \$750K/.test(r.meta) && /training camp pool \(Rule S2\.5\)/.test(r.meta), r);
  A("complete: one spread re-read of the draft, the rosters, their stints and the sign-ups", r.rr.indexOf("draft,rosters,tenures,signups") >= 0, r.rr);
  await done(p);

  console.log("## no board yet");
  p = await room({ persona: "commish", empty: true });
  r = await p.evaluate(() => ({ empty: (document.querySelector("#drRoom .empty-state .t-head") || {}).textContent, draw: !!document.querySelector('#drRoom [data-dr="redraw"]'), now: !!document.getElementById("drNow") }));
  A("the room says there is no board yet and offers the commissioner Draw the order", r.empty === "No draft board yet" && r.draw && !r.now, r);
  /* v5.22 (commissioner, 2026-12-10: "make sure the draft is Snake format"): with no picks to read, the order is the season's
     format rule (a basic season snakes), never "the same every round" */
  r = await p.evaluate(() => (document.querySelector("#drRoom .lg-spec") || {}).textContent || "");
  A("v5.22: before the board, How draft night works says the order reverses every other round", /Drawn at random before the night, reversed every other round/.test(r) && !/the same every round/.test(r), r);
  await p.evaluate(() => { S2.M.teams.forEach((t, i) => window.__push("draft_picks", "INSERT", { id: "n-" + i, season_number: 2, round: 1, overall_pick: i + 1, original_team_id: t.id, current_team_id: t.id, player_id: null, used: false, skipped: false })); });
  await wait(150);
  r = await p.evaluate(() => ({ now: !!document.getElementById("drNow"), cells: document.querySelectorAll("[data-cell]").length }));
  A("a board generated elsewhere appears in place: the room's body is drawn again, not the page", r.now && r.cells === (await p.evaluate(() => S2.M.teams.length)) && await kept(p), r);
  const before = await p.evaluate(() => document.getElementById("drPoolCount").textContent);
  await p.fill("#drQ", "zzzzqq"); await wait(80);
  A("the redrawn body's search is bound", (await p.evaluate(() => document.getElementById("drPoolCount").textContent)) !== before);
  await done(p);
  /* v6.13 (two-way rules check, mirror-draft-3): Rules 0.4, 0.5 and 2.8 have club management ranking the published pool from
     the sign-up cutoff, so the pool and the club's own board are in the room before the order is drawn, with no Draft
     button, no clock and no grid. save_draft_board never asked for a drawn order */
  p = await room({ persona: "gm", empty: true, knobs: { boardSave: 100 } });
  /* v6.15 (components-2): the room's empty box is the kit's (S2.empty), so its title is read as line 540 reads it */
  r = await p.evaluate(() => ({ empty: (document.querySelector("#drRoom .empty-state .t-head") || {}).textContent, pool: document.querySelectorAll("#drPoolList .lg-dr-pr").length, stars: document.querySelectorAll("#drPoolList [data-star]").length,
    draft: document.querySelectorAll("#drRoom [data-draft]").length, board: !!document.getElementById("drBoardHost"), now: !!document.getElementById("drNow"), grid: !!document.getElementById("drGrid"),
    status: (document.querySelector("#drMineHost .lg-dr-ms") || {}).textContent, short: /short of the minimums/.test(document.getElementById("drPoolList").textContent) }));
  A("v6.13: before the order is drawn a club sees the pool, a star on every row and its own board", r.empty === "No draft board yet" && r.pool > 0 && r.stars === r.pool && r.board, r);
  A("v6.13: before the order there is no Draft button, clock, grid or minimums warning, and the club card says the order is not drawn", !r.draft && !r.now && !r.grid && !r.short && r.status === "The order is not drawn yet", r);
  pid = (await poolIds(p))[0];
  await p.click('#drPoolList [data-star="' + pid + '"]'); await wait(250);
  c = (await calls(p)).slice(-1)[0];
  A("v6.13: a star before the order saves the club's board through save_draft_board, and the board lists the player with no Draft button", !!c && c.rpc === "save_draft_board" && JSON.stringify(c.args.p_players) === JSON.stringify([pid]) &&
    await p.evaluate((x) => !!document.querySelector('#drBoardHost a[href="#/player/' + x + '"]') && !document.querySelector("#drBoardHost [data-draft]"), pid), c);
  await p.fill("#drQ", "a"); await p.focus("#drQ");
  await p.evaluate(() => { S2.M.teams.forEach((t, i) => window.__push("draft_picks", "INSERT", { id: "m-" + i, season_number: 2, round: 1, overall_pick: i + 1, original_team_id: t.id, current_team_id: t.id, player_id: null, used: false, skipped: false })); });
  await wait(150);
  r = await p.evaluate(() => ({ now: !!document.getElementById("drNow"), v: document.getElementById("drQ").value, f: document.activeElement && document.activeElement.id }));
  A("v6.13: the order landing while a reader types in the search keeps the search and its focus", r.now && r.v === "a" && r.f === "drQ" && await kept(p), r);
  await done(p);

  console.log("## the late sign-up");
  p = await room({ persona: "anon" });
  r = await p.evaluate(() => ({ late: [...document.querySelectorAll("#drPoolList a")].some((a) => a.getAttribute("href") === "#/player/" + window.__late), count: document.getElementById("drPoolCount").textContent }));
  A("a sign-up after the cutoff is not in the pool, and the count says where they go", !r.late && /1 player signed up after the cutoff and joins the training camp pool after the draft/.test(r.count), r.count);
  await done(p);

  /* v5.24 (commissioner, 2026-12-10: "when clicking on a players name listed in the pool in the draft room, instead of it
     taking you to a different page, can you keep the user on the draft room page and create a pop up of the players stats
     that the user can exit out of quickly?"): the name opens the house sheet over the room; the room, its address and its
     node stay; Escape, the X and the full-page link each close it */
  console.log("## the player card");
  const SHOTS = process.env.S2_SHOTS || null;
  /* v5.37: the open card's ChelHead link (or the note said in its place), the link it should be (the stub names every pool
     player "<tag> Pad&1"), and what the room asked */
  const chel = (p) => p.evaluate(() => { const sh = document.querySelector(".sheet.lg-pk-sheet"), a = sh && sh.querySelector(".lg-pk-out"), go = sh && sh.querySelector(".lg-pk-go");
    const pid = go ? decodeURIComponent(go.getAttribute("href").replace("#/player/", "")) : null, pl = pid && S2.M.player(pid);
    return { open: !!sh, pid: pid, href: a ? a.getAttribute("href") : null, target: a ? a.target : null, rel: a ? a.rel : null, text: a ? a.textContent : null,
      want: pl ? "https://chelhead.com/view-player/common-gen5/" + encodeURIComponent(pl.tag + " Pad&1") : null, kept: !!(sh && sh.__kept),
      note: ((sh && sh.querySelector(".lg-pk-links .lg-pk-sub")) || {}).textContent || null, asks: window.__rt.rpcs.filter((x) => x.name === "draft_pool_console_names") }; });
  const card = (p) => p.evaluate(() => {
    const sh = document.querySelector(".sheet.lg-pk-sheet"); if (!sh) return null;
    const a = sh.querySelector(".lg-pk-go"), pid = a ? decodeURIComponent(a.getAttribute("href").replace("#/player/", "")) : null, pl = pid && S2.M.player(pid);
    const now = pl ? pl.roles.map((r) => pl.lines[r]) : [], prior = pid ? S2.M.priorLines(pid) : [], lines = now.length ? now : prior, hr = pid ? S2.M.ratings(pid)[0] : null;
    const r = sh.getBoundingClientRect();
    return { open: sh.classList.contains("open") || getComputedStyle(sh).transform !== "none", title: sh.querySelector(".sheet-h h2").textContent, pid: pid, hash: location.hash,
      ring: (sh.querySelector(".lg-pk-n") || {}).textContent || null, ovr: hr ? String(hr.ovr) : null,
      tiles: [...sh.querySelectorAll(".lg-pk-line dt")].map((d) => d.textContent), gp: (sh.querySelector(".lg-pk-line dd") || {}).textContent || null,
      want: lines.length ? String(lines.slice().sort((x, y) => y.gp - x.gp)[0].gp) : null, none: !!sh.querySelector(".lg-pk-none"),
      cats: sh.querySelectorAll(".lg-pk-cats li").length, axes: hr ? hr.radar.axes.length : 0, top: !!(S2.layer.top() && S2.layer.top().el === sh), inert: !!document.getElementById("app").inert,
      grabber: getComputedStyle(sh.querySelector(".grabber")).display !== "none", bottom: Math.round(window.innerHeight - r.bottom), w: Math.round(r.width),
      cols: sh.querySelector(".lg-pk-line") ? getComputedStyle(sh.querySelector(".lg-pk-line")).gridTemplateColumns.split(" ").length : null,
      junk: (sh.innerText.match(/\b(undefined|null|NaN)\b/) || [null])[0] };
  });
  p = await room({ persona: "anon" });
  let tag = await p.evaluate(() => document.querySelector("#drPoolList .lg-dr-pt").textContent);
  await p.click("#drPoolList .lg-dr-pt"); await wait(450);
  r = await card(p);
  A("v5.24: a name in the pool opens its card over the room: the address stays #/draft and the room's node is kept", !!r && r.title === tag && r.hash === "#/draft" && r.top && r.inert && await kept(p), r);
  A("v5.24: the card shows the league's numbers: the rating the ring says, the season line's games, and one row per rating category",
    !!r && r.ring === r.ovr && (r.want ? r.gp === r.want && r.tiles[0] === "Games" : r.none) && r.cats === r.axes && !r.junk, r);
  A("v5.24: on a desk it is the centered card", !!r && !r.grabber && r.w <= 620, r);
  /* v5.37: the ChelHead link is for club management and staff (chel below); a spectator's card has none, unasked */
  r = await chel(p);
  A("v5.37: a spectator's card has no ChelHead link, and the room never asks for console names", r.open && !r.href && !r.note && r.asks.length === 0, r);
  if (SHOTS) await p.screenshot({ path: SHOTS + "/peek-desk.png" });
  await p.keyboard.press("Escape"); await wait(350);
  r = await p.evaluate(() => ({ sheet: !!document.querySelector(".lg-pk-sheet"), hash: location.hash, inert: !!document.getElementById("app").inert }));
  A("v5.24: Escape closes it, and the room is live again where it was", !r.sheet && r.hash === "#/draft" && !r.inert && await kept(p), r);
  /* v5.47: the pool filters by position (commissioner, 2026-12-12: "Can you make it per position?"): All, then the six codes in
     rink order, each with its full name as its title; a tab shows only that position, and the six together are the whole pool */
  {
    const tabs = await p.evaluate(() => Array.from(document.querySelectorAll("#drPos button")).map((b) => ({ v: b.dataset.v, t: b.textContent.trim(), title: b.getAttribute("title") })));
    A("v5.47: the pool's tabs are All, LW, C, RW, LD, RD, G, each code with its full name as its title",
      tabs.map((x) => x.v).join() === "all,LW,C,RW,LD,RD,G" && tabs.map((x) => x.t).join() === "All,LW,C,RW,LD,RD,G" && tabs[0].title === null &&
      tabs.slice(1).map((x) => x.title).join() === "Left Wing,Center,Right Wing,Left Defense,Right Defense,Goaltender", tabs);
    const rowsAt = () => p.evaluate(() => Array.from(document.querySelectorAll("#drPoolList .lg-dr-pr .lg-dr-rs")).map((e) => e.textContent.split(",")[0]));
    const all = (await rowsAt()).length, per = {};
    for (const x of tabs.slice(1)) { await p.click('#drPos button[data-v="' + x.v + '"]'); await wait(300); const rs = await rowsAt(); per[x.v] = { n: rs.length, only: rs.every((t) => t === x.title) }; }
    A("v5.47: a position tab shows only that position, and the six together are the whole pool",
      all > 0 && Object.keys(per).every((k) => per[k].only) && Object.keys(per).reduce((t, k) => t + per[k].n, 0) === all, { all, per });
    await p.click('#drPos button[data-v="all"]'); await wait(300);
    A("v5.47: All brings the whole pool back", (await rowsAt()).length === all);
  }
  /* a goaltender's card reads like a goaltender's line */
  await p.click('#drPos button[data-v="G"]'); await wait(250);
  await p.click("#drPoolList .lg-dr-pt"); await wait(450);
  r = await card(p);
  A("v5.24: a goaltender's card leads with games in goal and the save percentage", !!r && (r.none || (r.tiles.indexOf("Save percentage") >= 0 && r.tiles.indexOf("Goals against average") >= 0) || r.tiles.indexOf("Points") >= 0), r);
  await p.click(".lg-pk-sheet [data-close]"); await wait(350);
  A("v5.24: the X closes it", !(await p.evaluate(() => !!document.querySelector(".lg-pk-sheet"))));
  await p.click('#drPos button[data-v="all"]'); await wait(250);
  /* the phone: the bottom sheet, the line three numbers a row */
  await p.setViewportSize({ width: 390, height: 844 }); await wait(200);
  r = await p.evaluate(() => Array.from(document.querySelectorAll("#drPos button")).map((b) => Math.round(b.getBoundingClientRect().width)));
  A("v5.47: on a phone every position tab is a 44 px target (C and G are one letter)", r.length === 7 && r.every((w) => w >= 44), r);
  tag = await p.evaluate(() => document.querySelector("#drPoolList .lg-dr-pt").textContent);
  await p.click("#drPoolList .lg-dr-pt"); await wait(650);
  r = await card(p);
  A("v5.24: on a phone it is the bottom sheet, grabber and all, with the season line three numbers a row", !!r && r.title === tag && r.grabber && Math.abs(r.bottom) <= 1 && (r.cols === 3 || r.cols === null), r);
  if (SHOTS) await p.screenshot({ path: SHOTS + "/peek-phone.png" });
  const pkPid = r && r.pid;
  /* the phone sheet leaves on its spring, so the check waits for it to come to rest (up to 2 s) */
  await p.click(".lg-pk-sheet .lg-pk-go");
  await p.waitForFunction(() => !document.querySelector(".lg-pk-sheet"), null, { timeout: 2000 }).catch(() => {});
  r = await p.evaluate(() => ({ sheet: !!document.querySelector(".lg-pk-sheet"), hash: location.hash }));
  A("v5.24: Full player page goes to the player's page and the card closes on the way", !r.sheet && r.hash === "#/player/" + pkPid, [r, pkPid]);
  /* the profile's radar reads the same median now (M.ratingMedian, moved from profile.js): its dashed shape and its gaps.
     The page draws the radar beside a season line on screen, so it is read on the player's Season 1 page */
  await p.goto(S2_BASE + "?season=1#/player/" + pkPid);
  await p.waitForSelector("#pfRadarB", { timeout: 15000 }).catch(() => {});
  r = await p.evaluate((pid) => { const rt = S2.M.ratings(pid)[0], med = rt && S2.M.ratingMedian(rt.pos), box = document.getElementById("pfRadarB");
    return { rated: !!rt, med: !!med, dashed: box ? box.querySelectorAll('polygon[stroke="var(--chart-b)"]').length : -1,
      gaps: box ? [...box.querySelectorAll(".pf-delta")].map((d) => d.textContent) : [],
      want: rt && med ? rt.radar.values.map((v, i) => (v == null || med.values[i] == null ? "" : Math.round(v - med.values[i]) === 0 ? "even" : (Math.round(v - med.values[i]) > 0 ? "+" : "") + Math.round(v - med.values[i]))) : [] }; }, pkPid);
  A("v5.24: the player page's radar still draws the median player (M.ratingMedian) and the same gaps the card shows", !r.rated || (r.med && r.dashed === 1 && JSON.stringify(r.gaps) === JSON.stringify(r.want)), r);
  await done(p);

  /* v5.37 (commissioner, 2026-12-12: asked "Do you rule that every club's management and league staff may see a pool
     player's console name through a ChelHead link, so I can build it before tonight's draft?", answered "Yes, build it"):
     the card links a pool player's EASHL stats on ChelHead by their console name, from the database's own answer
     (draft_pool_console_names), for a front office, staff and a commissioner. A drafted player has left the pool, so their
     card has no link even though the answer read before the pick still names them */
  console.log("## the ChelHead link (v5.37)");
  p = await room({ persona: "gm", detForwards: 1, current: 2 });
  await p.click("#drPoolList .lg-dr-pt"); await wait(450);
  r = await chel(p);
  A("v5.37: a front office's card links the player's EASHL stats on ChelHead by their console name, encoded, in a new tab",
    !!r.href && r.href === r.want && r.target === "_blank" && /noopener/.test(r.rel) && /noreferrer/.test(r.rel) && /^EASHL stats on ChelHead/.test(r.text) && !r.note, r);
  A("v5.37: asked once, at the room's door, with the season number", JSON.stringify(r.asks) === '[{"name":"draft_pool_console_names","args":{"p_season":2}}]', r.asks);
  await p.keyboard.press("Escape"); await wait(350);
  /* Detroit's first pick took the first staged forward: a [data-peek] name (as on the club's board) opens their card */
  await p.evaluate(() => { const a = document.createElement("a"), id = window.__pool.F[0]; a.href = "#/player/" + id; a.dataset.peek = id; a.textContent = "probe";
    document.getElementById("drRoom").appendChild(a); a.click(); a.remove(); });
  await wait(450);
  r = await chel(p);
  A("v5.37: a drafted player's card has no ChelHead link (they have left the pool)", r.open && r.pid === (await p.evaluate(() => window.__pool.F[0])) && !r.href && !r.note, r);
  await done(p);
  p = await room({ persona: "gm", con: { delay: 1500 } });
  await p.click("#drPoolList .lg-dr-pt"); await wait(300);
  await p.evaluate(() => { document.querySelector(".sheet.lg-pk-sheet").__kept = 1; });
  const early = await chel(p);
  await p.evaluate(() => { const go = document.querySelector(".sheet.lg-pk-sheet .lg-pk-go"); if (go) go.focus(); });   /* v5.65, below */
  await wait(1600);
  r = await chel(p);
  A("v5.37: an answer that comes after the card opened lands in it in place (no link before, the link after, the same sheet)",
    early.open && !early.href && r.kept && r.href === r.want && r.asks.length === 1, [early, r]);
  /* v5.65: the links row is redrawn under the reader's focus on Full player page: kept within the card's sheet
     (S2.keepFocus with the sheet as its root), where it fell to BODY */
  const fkPk = await p.evaluate(() => { const a = document.activeElement; return { at: a === document.body ? "BODY" : a.tagName + " " + (a.getAttribute("href") || ""), go: a.classList.contains("lg-pk-go"), inSheet: !!a.closest(".sheet.lg-pk-sheet") }; });
  A("v5.65: the answer lands under the card's Full player page link, and focus stays on that link, never BODY", fkPk.go && fkPk.inSheet, fkPk);
  await done(p);
  p = await room({ persona: "staff", dept: false, con: { error: "canceling statement due to statement timeout" } });
  await p.click("#drPoolList .lg-dr-pt"); await wait(450);
  r = await chel(p);
  A("v5.37: an answer that did not come is said on the card, never read as no console name",
    !r.href && r.note === "The ChelHead link could not be loaded (canceling statement due to statement timeout). Reload the page to try again." && r.asks.length === 1, r);
  await done(p);

  /* v5.39 (2026-12-12): the ONE scroll box (S2.sbox, core.js). Commissioner: "can you fix the scrolling mechanics on the site
     where it separates the scrolling mechanics for the entire page, and the lists inside the page so you dont have to scroll
     down entire lists just to see items under those lists on the same page?" The pool is the room's long list: it scrolls in
     its own box, the board under it is a short page scroll away, a pick taken above the reader moves nothing they are
     reading, and the box never traps a scroll. Static pins: tools/scroll-box-v539.test.cjs */
  console.log("## the pool scrolls in its own box (v5.39)");
  p = await room({ persona: "anon" });
  const boxSays = (q) => q.evaluate(() => { const b = document.getElementById("drPoolList"), cs = getComputedStyle(b), g = document.getElementById("drGrid");
    return { sbox: b.classList.contains("sbox"), key: b.getAttribute("data-sbox"), role: b.getAttribute("role"), label: b.getAttribute("aria-label"), tab: b.getAttribute("tabindex"),
      on: b.classList.contains("sb-on"), up: b.classList.contains("sb-up"), dn: b.classList.contains("sb-dn"), h: b.clientHeight, sh: b.scrollHeight, top: b.scrollTop, oy: cs.overflowY,
      oby: cs.overscrollBehaviorY, obx: cs.overscrollBehaviorX, gap: g ? Math.round(g.getBoundingClientRect().top - b.getBoundingClientRect().bottom) : null, y: window.scrollY }; });
  r = await boxSays(p);
  A("v5.39: the pool is the one scroll box, a labeled region and a tab stop while it scrolls, with the bottom fade on",
    r.sbox && r.key === "drPool" && r.role === "region" && r.label === "Draft pool" && r.tab === "0" && r.on && r.dn && !r.up, r);
  A("v5.39: it is capped at 640 px at most and the rest of the pool scrolls inside it", r.h <= 641 && r.sh > r.h + 200 && r.oy === "auto", r);
  A("v5.39: the board is a short page scroll from the pool, not past the whole pool", r.gap !== null && r.gap < 400, r);
  A("v5.39: at either end the box hands the scroll to the page (no trap); sideways it keeps it", r.oby === "auto" && r.obx === "contain", r);
  /* a wheel over the box scrolls the box and leaves the page where it was; once the box is at its end, the next wheel moves
     the page (the chain a phone's swipe takes too) */
  /* the pool brought into view first (the board sits above it), the pointer inside it, below the pinned header */
  await p.evaluate(() => { const b = document.getElementById("drPoolList"); b.scrollTop = 0; window.scrollTo(0, Math.max(0, b.getBoundingClientRect().top + window.scrollY - 120)); }); await wait(300);
  const over = await p.evaluate(() => { const b = document.getElementById("drPoolList").getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + Math.min(200, b.height / 2)),
    y0: window.scrollY, room: document.documentElement.scrollHeight - window.innerHeight - window.scrollY }; });
  await p.mouse.move(over.x, over.y); await p.mouse.wheel(0, 500); await wait(450);
  r = await boxSays(p);
  A("v5.39: a wheel over the pool scrolls the pool, and the page stays put", r.top > 100 && r.y === over.y0, [over, r]);
  await p.evaluate(() => { const b = document.getElementById("drPoolList"); b.scrollTop = b.scrollHeight; }); await wait(300);
  await p.mouse.move(over.x, over.y); await p.mouse.wheel(0, 400); await wait(450);
  r = await boxSays(p);
  A("v5.39: at the pool's end the next wheel scrolls the page (no scroll trap)", over.room > 50 && r.top >= r.sh - r.h - 1 && r.y > over.y0, [over, r]);
  /* a pick of a player above the rows on screen: the first row the reader sees stays exactly where it was */
  await p.evaluate(() => { window.scrollTo(0, 0); document.getElementById("drPoolList").scrollTop = 900; }); await wait(250);
  const firstSeen = (q) => q.evaluate(() => { const b = document.getElementById("drPoolList"), t = b.getBoundingClientRect().top;
    const row = [...b.querySelectorAll("[data-row]")].find((x) => x.getBoundingClientRect().bottom > t + 1);
    return row ? { id: row.getAttribute("data-row"), off: Math.round(row.getBoundingClientRect().top - t), top: b.scrollTop } : null; });
  const seenBefore = await firstSeen(p), taken = (await poolIds(p))[0];
  await p.evaluate((pid) => { window.__push("draft_picks", "UPDATE", { id: "pk-1", season_number: 2, round: 1, overall_pick: 1, original_team_id: "team-DET", current_team_id: "team-DET", player_id: pid, used: true, skipped: false, picked_at: new Date().toISOString() });
    window.__push("draft_state", "UPDATE", { season_number: 2, status: "live", current_overall: 2, pick_seconds: 120, clock_ends_at: new Date(Date.now() + 120000).toISOString(), paused_remaining: null }); }, taken);
  await wait(250);
  r = await firstSeen(p);
  A("v5.39: a pick taken above the reader leaves the pool, and the row they had at the top stays put",
    (await poolIds(p)).indexOf(taken) < 0 && !!seenBefore && !!r && r.id === seenBefore.id && Math.abs(r.off - seenBefore.off) <= 2 && r.top < seenBefore.top, [seenBefore, r]);
  A("v5.39: the pick repainted the room in place (its node survives)", await kept(p));
  /* a search is a new list: its box opens at the top; a search that matches nobody leaves no scroll box behind */
  await p.fill("#drQ", "a"); await wait(200);
  r = await boxSays(p);
  A("v5.39: a search opens the pool's box at its top", r.top === 0, r);
  await p.fill("#drQ", "zzzzqqqq"); await wait(200);
  r = await boxSays(p);
  A("v5.39: an empty pool (no match) is no scroll box: no fade, no tab stop", !r.on && !r.dn && r.tab === null && r.sh <= r.h + 1, r);
  await p.fill("#drQ", ""); await wait(200);
  /* a phone: the cap is in small-viewport units, under two thirds of the screen, and the chain to the page holds */
  await p.setViewportSize({ width: 390, height: 812 }); await wait(400);
  r = await boxSays(p);
  A("v5.39: on a phone the pool's box is capped under two thirds of the screen and still hands a swipe to the page",
    r.on && r.h <= Math.round(812 * 0.62) + 1 && r.oby === "auto" && r.obx === "contain", r);
  await done(p);

  A("no page errors", errs.length === 0, errs.slice(0, 4));
  await b.close();
  console.log(fails ? fails + " of " + n + " FAILED" : "all " + n + " passed");
  process.exit(fails ? 1 : 0);

  /* --mode mock (tools/ui/run.cjs --suite draftroom --mode mock --persona commissioner|member|...): the persona's session
     and j1's S2.write mock (tools/ui/mock), the fixture's league as above, and the room's own fake channel, because j1's
     Realtime socket stays quiet. Every write is read back from mock.calls; the network fence must see nothing */
  async function mockRun() {
    const W = {}; ["start_draft", "draft_pause", "draft_resume", "draft_skip_pick", "draft_reset_clock", "draft_reverse_pick", "draft_make_pick", "draft_auto_advance", "generate_draft_board", "save_draft_board"].forEach((k) => { W[k] = mock.ok(null); });
    W.draft_conclude = mock.fail("P0001", "Commissioners only.");
    const last = (p) => mock.calls(p.context()).slice(-1)[0] || null;
    const fence = async (p, who) => {
      A(who + ": no demo door from the room, nothing blocked, nothing past the fence",
        (await p.evaluate(() => window.__demo.length + S2_MOCK.blocked.length)) === 0 && mock.unexpected(p.context()).length === 0, [await p.evaluate(() => [window.__demo, S2_MOCK.blocked]), mock.unexpected(p.context())]);
    };
    if (PERSONA === "commissioner") {
      console.log("## --mode mock, the commissioner: every control through j1's write mock");
      let p = await room({ status: "none", writes: W }), r;
      r = await p.evaluate(() => ({ live: S2.LIVE, commish: S2.session.isCommissioner, doors: [...document.querySelectorAll("[data-dr]")].map((x) => x.dataset.dr) }));
      A("the persona is the commissioner's, and the room is live: Start and Redraw", r.live && r.commish && JSON.stringify(r.doors) === '["start","redraw"]', r);
      A("a commissioner is never asked for the draft key", (await asksBut(p)).length === 0, await rpcs(p));
      await p.click('[data-dr="start"]'); await wait(300); await p.click('.sheet [data-cf="ok"]'); await wait(400);
      r = last(p);
      A("Start: start_draft for Season 2 at 120 seconds, recorded by the mock", r && r.rpc === "start_draft" && JSON.stringify(r.args) === '{"p_season_number":2,"p_pick_seconds":120}' && r.approval === null, r);
      await fence(p, "idle");
      await done(p);
      p = await room({ status: "live", detForwards: 1, current: 2, writes: W });
      await p.click('[data-dr="pause"]'); await wait(300);
      A("Pause: draft_pause", (last(p) || {}).rpc === "draft_pause" && JSON.stringify(last(p).args) === '{"p_season_number":2}', last(p));
      await p.click('[data-dr="skip"]'); await wait(300); await p.click('.sheet [data-cf="ok"]'); await wait(400);
      A("Skip: draft_skip_pick", (last(p) || {}).rpc === "draft_skip_pick", last(p));
      await p.click('[data-dr="undo"]'); await wait(300); await p.click('.sheet [data-cf="ok"]'); await wait(400);
      A("Reverse: draft_reverse_pick on the last pick made", (last(p) || {}).rpc === "draft_reverse_pick" && last(p).args.p_pick === "pk-1", last(p));
      await p.click('[data-dr="conclude"]'); await wait(300); await p.click('.sheet [data-cf="ok"]'); await wait(400);
      A("a refusal from the mock shows the database's words", (await toast(p)) === "Commissioners only." && (last(p) || {}).rpc === "draft_conclude", await toast(p));
      await fence(p, "live");
      await done(p);
      p = await room({ status: "paused", current: 2, writes: W });
      const pid = (await poolIds(p))[0];
      await p.click('#drPoolList [data-draft="' + pid + '"]'); await wait(400);
      r = last(p);
      A("paused: the commissioner picks for the club on the clock, no Owner queue", r && r.rpc === "draft_make_pick" && r.args.p_pick === "pk-2" && r.args.p_player === pid && r.approval === null, r);
      await p.click('[data-dr="resume"]'); await wait(300);
      A("Resume: draft_resume", (last(p) || {}).rpc === "draft_resume", last(p));
      await fence(p, "paused");
      await done(p);
    } else {
      console.log("## --mode mock, " + PERSONA + ": the live board, read-only unless the database says otherwise");
      let p = await room({ status: "live", expired: true, current: 2, writes: W }), r;
      r = await p.evaluate(() => ({ s: S2.session, drafts: document.querySelectorAll("[data-draft]").length, stars: document.querySelectorAll("[data-star]").length, cc: !!document.querySelector(".lg-dr-cc"),
        joins: window.__rt.joins.length, rr: window.__rereads.slice() }));
      const staff = !!(r.s && r.s.isStaff), seat = !!(r.s && r.s.seat);
      A("the persona's session is j1's (" + PERSONA + "), and the room joins its channel, reading nothing more while the draft runs", r.joins === 1 && r.rr.length === 0, r);
      if (!seat) A("no Draft button, no star, no controls", r.drafts === 0 && r.stars === 0 && !r.cc, r);
      A(staff ? "a staffer is asked for the draft key once, and without it gets no controls" : "a member who is not staff is never asked for the draft key",
        staff ? (await asksBut(p)).length === 1 && !r.cc : (await asksBut(p)).length === 0, await rpcs(p));
      await wait(2200);
      const adv = mock.calls(p.context()).filter((x) => x.rpc === "draft_auto_advance").length;
      A(r.s && r.s.user && (seat || staff) ? "a front office or staffer advances the expired clock, once" : "a member or guest never advances an expired clock", r.s && r.s.user && (seat || staff) ? adv === 1 : adv === 0, adv);
      await fence(p, PERSONA);
      await done(p);
    }
    A("no page errors", errs.length === 0, errs.slice(0, 4));
    await b.close();
    console.log(fails ? fails + " of " + n + " FAILED" : "all " + n + " passed");
    process.exit(fails ? 1 : 0);
  }
})().catch((e) => { console.error(e); process.exit(1); });
