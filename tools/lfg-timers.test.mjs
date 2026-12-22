// Exercise the REAL lfg-timers handler and the REAL applyJoin against a stubbed network.
// Run: node tools/lfg-timers.test.mjs   (exit 0 = all good)
//
// This covers the pickup lobby's per-player queue clock, which is timing-critical and otherwise
// only observable in production 30 minutes after somebody clicks. The invariant that matters most,
// and the one every drop path is asserted against: NOBODY IS EVER DROPPED WITHOUT A WARNING FIRST.
process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";

const HERE = new URL(".", import.meta.url).pathname;
const TIMERS = HERE + "../jobs/lfg-timers.js";
const INTERACTIONS = HERE + "../netlify/functions/discord-interactions.js";

const MIN = 60000;
const ago = (m) => new Date(Date.now() - m * MIN).toISOString();
let ok = true;
const assert = (label, pass, extra) => {
  if (!pass) ok = false;
  console.log(`${pass ? "ok  " : "FAIL"} ${label}${extra ? "  — " + extra : ""}`);
};

/* ---------- stubbed Supabase + Discord ---------- */
let LOBBIES = [], CAPT = [], CAS_LOSES = false, DISCORD_POST = "ok";   // "ok" | "throw" | "null"
let CFG_REFUSED = false;   // v6.03: the database refuses the run result
const log = { posts: [], patches: [] };
const asJson = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url), m = opts.method || "GET";
  if (u.includes("/rest/v1/lfg_lobbies") && m === "GET") return asJson(u.includes("status=eq.open") ? LOBBIES : CAPT);
  if (u.includes("/rest/v1/lfg_lobbies") && m === "PATCH") {
    if (CAS_LOSES && u.includes("updated_at=eq.")) return asJson([]);   // 0 rows = someone clicked first
    const body = JSON.parse(opts.body);
    log.patches.push(body);
    const id = (u.match(/id=eq\.([^&]+)/) || [])[1];
    const row = LOBBIES.find((l) => l.id === id) || CAPT.find((l) => l.id === id);
    if (row) Object.assign(row, body);
    return asJson([row || { id }]);
  }
  if (u.includes("/rest/v1/app_config")) return CFG_REFUSED && m === "POST" ? new Response("refused", { status: 500 }) : asJson([]);
  if (u.includes("discord.com")) {
    if (m === "GET") return asJson([{ id: "some-other-message" }]);
    if (m === "DELETE") return new Response("", { status: 204 });
    log.posts.push(JSON.parse(opts.body || "{}"));
    if (DISCORD_POST === "throw") return new Response("nope", { status: 403 });   // dApi throws
    if (DISCORD_POST === "null") return new Response("", { status: 404 });        // dApi returns null
    return asJson({ id: "posted" });
  }
  return asJson([]);
};

const timers = await import(TIMERS);
const INTER_SRC = (await import("node:fs")).readFileSync(INTERACTIONS, "utf8");
const { _internals: I } = await import(INTERACTIONS);

const sweep = async (lobbies, captains = [], casLoses = false, discordPost = "ok") => {
  LOBBIES = structuredClone(lobbies); CAPT = structuredClone(captains); CAS_LOSES = casLoses; DISCORD_POST = discordPost;
  log.posts.length = log.patches.length = 0;
  const res = await timers.default();
  const out = await res.json();
  const state = (log.patches.find((p) => p.state) || {}).state;
  const said = (re) => log.posts.find((p) => re.test(JSON.stringify(p)));
  return { out, state, said, status: res.status, kept: state ? state.signups.map((x) => x.id) : null };
};
const P = (id, minsAgo, pos = "C", extra = {}) => ({ id, name: id, pos, at: ago(minsAgo), ...extra });
const lobby = (signups, extra = {}) => ({
  id: "L1", channel_id: "chan", message_id: "msg", created_at: ago(40), updated_at: ago(40),
  state: { signups, captains: [], teams: { A: [], B: [] } }, ...extra });

console.log("— per-player queue clock");
{
  const r = await sweep([lobby([P("fresh", 5), P("soon", 27), P("lapsed", 31, "RW", { warned: true }), P("already", 28, "LW", { warned: true })])]);
  assert("fresh + near-lapse + already-warned are kept, the warned-and-lapsed one goes", r.kept.join(",") === "fresh,soon,already", `kept ${r.kept.join(",")}`);
  const warn = r.said(/about to lapse/);
  assert("only the newly-at-risk player is pinged", warn && /soon/.test(warn.content) && !/already/.test(warn.content));
  assert("the ping states real minutes remaining", warn && /\*\*3 min\*\*/.test(warn.content), warn && warn.content.split("\n")[0]);
  assert("the ping actually mentions them", warn && warn.allowed_mentions.users.includes("soon"));
  assert("the warned flag is persisted so nobody is pinged twice", r.state.signups.find((x) => x.id === "soon").warned === true);
  assert("the drop is announced", !!r.said(/Taken off the board/));
}

console.log("\n— the guarantee: never dropped without a warning");
{
  const r = await sweep([lobby([P("nevertold", 45)])]);           // 15 min overdue, never warned
  assert("a long-overdue player who was never warned is HELD, not dropped", r.out.dropped === 0 && r.out.warned === 1);
  const left = (30 - (Date.now() - Date.parse(r.state.signups[0].at)) / MIN);
  assert("they are handed a fresh warning window", Math.abs(left - 4) < 0.2, `${left.toFixed(1)} min granted`);
  const r2 = await sweep([lobby([P("nevertold", 45, "C", { warned: true })])]);
  assert("on the next sweep, now warned, they are dropped", r2.out.retired === 1);
}

console.log("\n— an undelivered warning must never count as a warning");
for (const [mode, label] of [["throw", "Discord rejects the post (403)"], ["null", "the channel is gone (404)"]]) {
  const r = await sweep([lobby([P("atrisk", 27), P("safe", 5)])], [], false, mode);
  assert(`${label}: the warned flag is NOT persisted`, !r.state || !(r.state.signups.find((x) => x.id === "atrisk") || {}).warned);
  assert(`${label}: the failure is surfaced, not swallowed`, r.out.errors.length > 0, r.out.errors[0]);
  assert(`${label}: warned is not counted as delivered`, r.out.warned === 0);
  // the decisive one: the next sweep must re-warn rather than drop
  const later = await sweep([lobby([P("atrisk", 33), P("safe", 5)])], [], false, "ok");
  assert(`${label}: two ticks on, the player is re-warned and HELD, not dropped`, later.out.dropped === 0 && later.out.warned === 1 && later.kept.includes("atrisk"));
}

console.log("\n— lobby lifecycle");
{
  assert("an empty lobby inside the creation grace window is untouched", (await sweep([lobby([], { created_at: ago(1) })])).out.retired === 0);
  assert("an abandoned empty lobby is retired", (await sweep([lobby([], { created_at: ago(20) })])).out.retired === 1);
  const q = await sweep([lobby([P("x", 2), P("y", 3)])]);
  assert("a quiet tick warns nobody and drops nobody", q.out.warned === 0 && q.out.dropped === 0);
  assert("a quiet tick still keeps the summary at the bottom", q.out.refreshed === 1);
  const all = await sweep([lobby([P("a", 33, "C", { warned: true }), P("b", 40, "LW", { warned: true })])]);
  assert("a lobby whose every spot lapsed is retired", all.out.retired === 1 && !!all.said(/lobby reset/i));
}

/* v6.03: exactly 1,000 rows is the API's silent cap, so the clock stops and says so instead of working on part of the list */
console.log("\n# a list the API may have cut short stops the clock, loudly");
{
  const capped = await sweep(Array.from({ length: 1000 }, (_, i) => lobby([P("a" + i, 33, "C", { warned: true })], { id: "L" + i })));
  assert("1,000 open lobbies is reported as a list that may be cut short", capped.out.ok === false && capped.out.errors.some((e) => /lfg open load: GET lfg_lobbies answered exactly 1,000 rows/.test(e)), JSON.stringify(capped.out.errors).slice(0, 160));
  assert("...and nobody is dropped off a partial list", capped.out.dropped === 0 && capped.out.retired === 0);
}

/* v6.03: the result write was in a try with an empty catch and never read its answer, so a run whose result did not
   save left the last good one standing as current. The run answers 500 now, which the job host records as a failure. */
console.log("\n# a run result the database refuses is a failed run, never a quiet one");
{
  const fine = await sweep([lobby([P("a", 5, "C")])]);
  assert("a result that saves answers 200 with no error", fine.status === 200 && fine.out.ok === true && fine.out.errors.length === 0, JSON.stringify(fine.out.errors));
  CFG_REFUSED = true;
  const lost = await sweep([lobby([P("a", 5, "C")])]);
  CFG_REFUSED = false;
  assert("a refused result answers 500", lost.status === 500, String(lost.status));
  assert("...and says the result did not save", lost.out.ok === false && lost.out.errors.some((e) => /the run result did not save: 500/.test(e)), JSON.stringify(lost.out.errors));
}

console.log("\n— races against a live click (compare-and-swap)");
{
  const r = await sweep([lobby([P("a", 31, "C", { warned: true }), P("b", 27)])], [], true);
  assert("a lost CAS drops nobody", r.out.dropped === 0 && r.out.raced === 1);
  assert("a lost CAS announces no drop", !r.said(/Taken off the board/));
  assert("a lost CAS is not an error", r.out.errors.length === 0);
  const r2 = await sweep([lobby([P("a", 40, "C", { warned: true })])], [], true);
  assert("a lost CAS does not retire the lobby", r2.out.retired === 0 && !r2.said(/lobby reset/i));
}

console.log("\n— auto-captain fallback (5 min)");
{
  const full = (mins) => ({ id: "L9", thread_id: "room", updated_at: ago(mins),
    state: { filledAt: ago(mins), signups: Array.from({ length: 12 }, (_, i) => P("u" + i, mins)), captains: [], teams: { A: [], B: [] } } });
  const late = await sweep([], [full(6)]);
  assert("captains are auto-assigned after 5 min", late.out.autoCaptained === 1);
  assert("the first two on the room's list become the captains", JSON.stringify(late.state.captains) === '["u0","u1"]');
  /* v6.03: the room's list is by position, Centers first (selectTwelve), so the captains are the two Centers even when
     they were the last two to sign up. The post and the how-to card said "the first two who signed up". */
  const lastIn = ["G", "RD", "LD", "RW", "LW", "C"].flatMap((k) => [1, 2].map((n) => P(k + n, 6, k)));   // goalies first, Centers last
  const room = I.selectTwelve(lastIn).chosen;
  const auto = await sweep([], [{ id: "L8", thread_id: "room", updated_at: ago(6), state: { filledAt: ago(6), signups: room, captains: [], teams: { A: [], B: [] } } }]);
  const post = auto.said(/Centers/) || {};
  assert("the two Centers are the captains, though they signed up last", JSON.stringify(auto.state.captains) === '["C1","C2"]');
  assert("...and the post says so, not \"the first two signups\"", /the two Centers are your captains: <@C1> \(Home\) & <@C2> \(Away\)/.test(post.content || "") && !/first two/.test(JSON.stringify(log.posts)), JSON.stringify(log.posts).slice(0, 200));
  assert("...pinging only those two", JSON.stringify(post.allowed_mentions) === '{"parse":[],"users":["C1","C2"]}', JSON.stringify(post.allowed_mentions));
  const one = await sweep([], [{ id: "L7", thread_id: "room", updated_at: ago(6), state: { filledAt: ago(6), signups: room, captains: ["G2"], teams: { A: [], B: [] } } }]);
  assert("a lone volunteer keeps Home and a Center takes Away", JSON.stringify(one.state.captains) === '["G2","C1"]' && !!one.said(/second captain spot, so it goes to a Center: <@G2> \(Home\) & <@C1> \(Away\)/));
  assert("the how-to card says the same thing", /A captain spot still open after 5 minutes goes to a Center\./.test(INTER_SRC) && !/first two who signed up/.test(INTER_SRC));
  assert("the draft starts on Team A", late.state.turn === "A" && late.state.pickIndex === 0);
  assert("nothing happens before 5 min", (await sweep([], [full(3)])).out.autoCaptained === 0);
  assert("a real /captain landing first is not overridden", (await sweep([], [full(6)], true)).out.autoCaptained === 0);
}

console.log("\n— /join renewal (the action the warning asks for)");
{
  const lb = { id: "L", status: "open", state: { signups: [P("u1", 27, "C", { warned: true }), P("u2", 2, "LW")], captains: [], teams: { A: [], B: [] } } };
  const same = I.applyJoin(lb, "u1", "U1", "C");
  const u1 = same.state.signups.find((x) => x.id === "u1");
  assert("re-joining renews instead of erroring", !same.error && same.renewed === true);
  assert("the clock is reset", (Date.now() - Date.parse(u1.at)) / MIN < 0.2);
  assert("the warned flag is cleared so they can be warned again", u1.warned === undefined);
  assert("no duplicate signup is created", same.state.signups.length === 2);

  const moved = I.applyJoin(lb, "u1", "U1", "RD");
  assert("re-joining at an open position moves them", moved.moved === true && moved.state.signups.find((x) => x.id === "u1").pos === "RD");

  /* Sign-ups are unlimited now: a position that already has its two takes more players, who
     queue behind them for the NEXT lobby. Renewal must never cost a player their place in line. */
  lb.state.signups.push(P("u3", 1, "LW"));                        // LW already has its two
  lb.state.signups.find((x) => x.id === "u1").at = ago(29);
  const moved2 = I.applyJoin(lb, "u1", "U1", "LW");
  const after = moved2.state.signups.find((x) => x.id === "u1");
  assert("re-joining renews the clock", !moved2.error && moved2.renewed === true && (Date.now() - Date.parse(after.at)) / MIN < 0.2);
  assert("...and a stacked position still accepts the move", after.pos === "LW");

  const fresh = I.applyJoin(lb, "u9", "New", "G");
  assert("a new joiner is stamped with a clock", !!fresh.state.signups.find((x) => x.id === "u9").at);
  const extra = I.applyJoin(lb, "u10", "X", "LW");
  assert("a third player at a position is accepted, not refused", !extra.error && extra.state.signups.some((x) => x.id === "u10"));

  const idxBefore = lb.state.signups.findIndex((x) => x.id === "u3");
  I.applyJoin(lb, "u3", "U3", "LW");
  assert("renewing does not move you back in line", lb.state.signups.findIndex((x) => x.id === "u3") === idxBefore);
}

console.log(`\n${ok ? "PASS — all assertions held" : "FAIL — see above"}`);
process.exit(ok ? 0 : 1);
