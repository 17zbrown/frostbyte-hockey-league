/* v6.11 (audit 2026-12-22, bot and job reliability). Run: node tools/job-reliability-v6.11.test.mjs
   Every fetch is stubbed: nothing leaves this process, and nothing is posted anywhere.

   What it pins:
   - shared/job-io.cjs sbAllBy: a whole read walks one unique key in pages, so the v6.03 check at exactly 1,000 rows is a
     backstop and no longer the day a job stops (automations-5).
   - shared/job-io.cjs withLastFailure: a run result carries its last failure for six hours, in the exact shape the
     watchdog reads: lastFailure { at, errCount, lastError } (automations-4).
   - jobs/discord-scheduler.js claim(): an answer that is neither 201 nor 409 is an error on the run, and never a throw.
   - jobs/discord-welcome.js cfgGet: a failed read is an error, not "never seeded".
   - jobs/lfg-timers.js: the lapse warning goes out in messages of 25 players (discordjs-18).
   - bot/: the heartbeat fails when a lane has been off Realtime for more than ten minutes (automations-11), the DM
     catch-up reads every waiting row (debt-20), and long text is cut with a visible mark (discordjs-18). */
import fs from "node:fs";
import { createRequire } from "node:module";

process.env.SUPABASE_URL = "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "k";
process.env.DISCORD_BOT_TOKEN = "t";
process.env.TWITCH_CLIENT_ID = "tw";
process.env.TWITCH_CLIENT_SECRET = "tws";
delete process.env.DISCORD_GUILD_ID;   // the scheduler is loaded without it, so its #rules mirror stays out of these runs

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  (" + String(x).slice(0, 400) + ")" : ""}`); };
const R = (rel) => fs.readFileSync(new URL("../" + rel, import.meta.url), "utf8");
const J = (b, s = 200) => new Response(b === null ? null : JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
const io = createRequire(import.meta.url)("../shared/job-io.cjs");
const JOBS = ["discord-sync", "discord-scheduler", "discord-welcome", "lfg-timers", "twitch-live-sync"];

/* ---- one stub for every section: app_config is a small table, everything else goes to the section's own route ---- */
const cfg = new Map();
let route = () => J([]);
let cfgGetFails = null;   // a RegExp of app_config keys whose read answers 500
const calls = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), m = (init.method || "GET").toUpperCase();
  calls.push({ u, m, body: init.body });
  if (u.includes("/rest/v1/app_config")) {
    if (m === "GET") {
      const q = new URL(u).searchParams, k = q.get("key") || "";
      if (cfgGetFails && cfgGetFails.test(k)) return new Response("db down", { status: 500 });
      if (k.startsWith("eq.")) return J(cfg.has(k.slice(3)) ? [{ key: k.slice(3), value: cfg.get(k.slice(3)) }] : []);
      if (k.startsWith("in.(")) return J(k.slice(4, -1).split(",").filter((x) => cfg.has(x)).map((x) => ({ key: x, value: cfg.get(x) })));
      const after = k.startsWith("gt.") ? k.slice(3) : "";
      return J([...cfg.keys()].sort().filter((x) => !after || x > after).slice(0, +q.get("limit") || 1000).map((x) => ({ key: x, value: cfg.get(x) })));
    }
    for (const row of [].concat(JSON.parse(init.body))) cfg.set(row.key, row.value);
    return new Response(null, { status: 201 });
  }
  return route(u, m, init);
};
const result = (job) => JSON.parse(cfg.get(`rl_${job}_result`) || "null");
const fresh = (job) => { cfg.delete(`rl_${job}`); calls.length = 0; };   // lifts the job's own "ran moments ago" debounce

/* ================= 1. the paged read ================= */
console.log("# sbAllBy walks a unique key in pages (shared/job-io.cjs)");
{
  const table = Array.from({ length: 2500 }, (_, i) => ({ id: "r" + String(i).padStart(5, "0"), n: i }));
  const asked = [];
  const get = async (path) => {
    asked.push(path);
    const q = new URLSearchParams(path.split("?")[1]), after = (q.get("id") || "").replace(/^gt\./, "");
    return table.filter((r) => !after || r.id > after).slice(0, +q.get("limit"));
  };
  let rows = await io.sbAllBy(get, "things?select=id,n&kind=eq.a");
  A("2,500 rows come back whole, in key order", rows.length === 2500 && rows.every((r, i) => r.n === i));
  A("...in three pages of 1,000, each starting after the last id seen", asked.length === 3 &&
    asked[0] === "things?select=id,n&kind=eq.a&order=id.asc&limit=1000" && asked[1].endsWith("&order=id.asc&limit=1000&id=gt.r00999") &&
    asked[2].endsWith("&id=gt.r01999"), asked.join(" | "));
  /* the check every job's sbGet carries (v6.03) lets these pages through and still stops a read nobody paged */
  const guard = /[?&]limit=1000(&|$)/;
  A("every page passes the jobs' own 1,000-row check (it asks for limit=1000)", asked.every((p) => guard.test(p)));
  asked.length = 0; table.length = 1000;
  rows = await io.sbAllBy(get, "things?select=id,n");
  A("exactly 1,000 rows is a whole list: one more page comes back empty", rows.length === 1000 && asked.length === 2);
  asked.length = 0; table.length = 7;
  rows = await io.sbAllBy(get, "things");
  A("a short list costs one request, as it did before", rows.length === 7 && asked.length === 1 && asked[0] === "things?order=id.asc&limit=1000");
  asked.length = 0;
  await io.sbAllBy(async (p) => { asked.push(p); return asked.length === 1 ? [{ key: "a b&c" }, { key: "z/é" }] : []; }, "app_config?select=key,value", "key", 2);
  A("a text key is walked the same way, with its value encoded", asked[1] === "app_config?select=key,value&order=key.asc&limit=2&key=gt." + encodeURIComponent("z/é"), asked[1]);
  const throws = async (fn) => { try { await fn(); return ""; } catch (e) { return String(e.message || e); } };
  A("a read that sets its own order or limit is refused", /order, limit or offset/.test(await throws(() => io.sbAllBy(get, "things?select=id&order=n.asc"))) &&
    /order, limit or offset/.test(await throws(() => io.sbAllBy(get, "things?select=id&limit=10000"))));
  A("a select without the key is refused on the first call, short list or not", /must carry id/.test(await throws(() => io.sbAllBy(get, "things?select=n"))));
  A("a full page with no key to go on from is an error", /carries no id/.test(await throws(() => io.sbAllBy(async () => [{ n: 1 }, { n: 2 }], "things", "id", 2))));
  A("the reader's own failure is passed on, never an empty list", /GET things -> 500/.test(await throws(() => io.sbAllBy(async () => { throw new Error("GET things -> 500"); }, "things"))));
  A("an answer that is not a list is an error", /did not answer a list/.test(await throws(() => io.sbAllBy(async () => ({ message: "nope" }), "things"))));
}

console.log("\n# no job reads a growing table whole without the walk");
{
  /* the tables that grow with the league. A plain sbGet of one must be narrowed to a member, a key or a short list. */
  const GROWING = ["profiles", "discord_links", "guild_members", "season_registrations", "roster_spots", "draft_picks", "contracts",
    "application_ballots", "app_config", "welcomed_members"];
  const NARROW = /(^|&)(id|key|discord_id|profile_id|player_id)=(eq|in)\.|(^|&)role=in\.\(staff,commissioner\)|(^|&)banned=eq\.true/;
  const loose = [];
  let paged = 0;
  for (const job of JOBS) {
    const src = R(`jobs/${job}.js`);
    for (const x of src.matchAll(/(sbAllBy\(sbGet, |sbGet\()(["`])([a-z_]+)\?([^"`]*)\2/g)) {
      if (x[1].startsWith("sbAllBy")) { paged++; continue; }
      if (!GROWING.includes(x[3])) continue;
      /* a season's roster is capped by the roster limit, so it stays a plain read */
      if (x[3] === "roster_spots" && /season_id=eq\./.test(x[4])) continue;
      if (!NARROW.test(x[4])) loose.push(`${job}: ${x[3]}?${x[4]}`);
    }
    A(`${job}: imports the shared helper`, /from "\.\.\/shared\/job-io\.cjs"/.test(src));
  }
  A("no unpaged whole read of a growing table is left in jobs/", loose.length === 0, loose.join(" | "));
  A("...and the walk is used where they were (20 reads)", paged === 20, paged);
  const sync = R("jobs/discord-sync.js"), sched = R("jobs/discord-scheduler.js");
  A("the server's member list and every link are walked by their own keys", /sbAllBy\(sbGet, "guild_members\?present=is\.true&select=discord_id,[^"]*", "discord_id"\)/.test(sync) &&
    (sync.match(/sbAllBy\(sbGet, "discord_links\?[^"]*", "profile_id"\)/g) || []).length === 2 && /sbAllBy\(sbGet, "discord_links\?[^"]*", "profile_id"\)/.test(sched));
  A("the limit=10000 that never lifted the cap is gone", !/[?&]limit=10000/.test(sync));
  A("the scheduler's whole app_config read is walked by key", sched.includes('sbAllBy(sbGet, "app_config?select=key,value", "key")'));
  const spec = JSON.parse(R("edge/jobs.json"));
  A("every Edge bundle lists shared/job-io.cjs, so its build id covers the file", JOBS.every((j) => spec.jobs[j].inputs.includes("shared/job-io.cjs")));
}

/* ================= 2. the last failure ================= */
console.log("\n# a run result carries its last failure for six hours (shared/job-io.cjs)");
{
  const T = Date.parse("2026-12-22T20:00:00.000Z"), iso = (ms) => new Date(ms).toISOString(), H = 3600e3;
  const bad = { at: iso(T), ok: false, errCount: 3, lastError: "x".repeat(900) };
  let f = io.lastFailureOf(null, bad, T);
  A("a failed run is its own last failure, in the shape the watchdog reads", JSON.stringify(Object.keys(f)) === '["at","errCount","lastError"]' && f.at === bad.at && f.errCount === 3);
  A("...with lastError cut to 300 characters", f.lastError.length === 300);
  const good = (ms) => ({ at: iso(ms), ok: true, errCount: 0, lastError: null });
  f = io.lastFailureOf({ ...good(T + 2 * 60e3), lastFailure: f }, good(T + 4 * 60e3), T + 4 * 60e3);
  A("a clean run carries it, and its time does not move", !!f && f.at === bad.at && f.errCount === 3);
  A("...up to six hours", !!io.lastFailureOf({ lastFailure: f }, good(T + 6 * H - 1), T + 6 * H - 1) && io.FAILURE_KEEP_MS === 6 * H);
  A("...and then it is dropped", io.lastFailureOf({ lastFailure: f }, good(T + 6 * H), T + 6 * H) === null);
  A("a stored failure written before the field existed is carried too", (io.lastFailureOf({ at: iso(T), ok: false, errCount: 1, lastError: "old build" }, good(T + 60e3), T + 60e3) || {}).lastError === "old build");
  A("nothing stored, or a clean record, carries nothing", io.lastFailureOf(null, good(T), T) === null && io.lastFailureOf(good(T - 60e3), good(T), T) === null);
  A("a failure with no readable time is dropped, never carried for good", io.lastFailureOf({ lastFailure: { at: "soon", errCount: 1, lastError: "?" } }, good(T), T) === null);

  let reads = 0;
  const get = async () => { reads++; return [{ value: JSON.stringify({ ...good(T), lastFailure: { at: iso(T - H), errCount: 2, lastError: "a weekly post did not land" } }) }]; };
  let out = await io.withLastFailure(get, "rl_x_result", { ...good(T), extra: 7 }, T);
  A("withLastFailure: a clean run reads the stored result once and carries its failure", reads === 1 && out.ok === true && out.extra === 7 && out.lastFailure.lastError === "a weekly post did not land" && out.lastFailure.at === iso(T - H));
  reads = 0;
  out = await io.withLastFailure(get, "rl_x_result", { at: iso(T), ok: false, errCount: 1, lastError: "boom" }, T);
  A("...a failed run reads nothing and records itself", reads === 0 && out.lastFailure.at === iso(T) && out.lastFailure.lastError === "boom");
  out = await io.withLastFailure(async () => { throw new Error("GET app_config -> 503"); }, "rl_x_result", good(T), T);
  A("...a stored result that cannot be read fails the run, so an earlier failure never turns into a clean record",
    out.ok === false && out.errCount === 1 && /could not be read.*503/.test(out.lastError) && !!out.lastFailure && out.lastFailure.at === iso(T));
  out = await io.withLastFailure(async () => [{ value: "not json" }], "rl_x_result", good(T), T);
  A("...a stored value that is not JSON holds nothing to carry", out.ok === true && !("lastFailure" in out));
  out = await io.withLastFailure(async () => [], "rl_x_result", { ...good(T), lastFailure: { at: "x" } }, T);
  A("...and a clean result with nothing to carry has no lastFailure field at all", !("lastFailure" in out));

  for (const job of JOBS) {
    const src = R(`jobs/${job}.js`);
    const writes = (src.match(new RegExp(`key: "rl_${job}_result", value: JSON\\.stringify\\(`, "g")) || []).length;
    const through = (src.match(new RegExp(`withLastFailure\\(sbGet, "rl_${job}_result", \\{`, "g")) || []).length;
    A(`${job}: every write of its result goes through withLastFailure`, writes >= 1 && through === writes, `${through} of ${writes}`);
  }
}

/* ================= 3. the jobs, run for real against the stub ================= */
console.log("\n# lfg-timers: a failed tick is still on the record after a clean one");
{
  let lobbiesFail = true, lobbies = [];
  const posts = [], patches = [];
  route = (u, m, init) => {
    if (u.includes("/rest/v1/lfg_lobbies") && m === "GET") return lobbiesFail ? new Response("db down", { status: 500 }) : J(u.includes("status=eq.open") ? lobbies : []);
    if (u.includes("/rest/v1/lfg_lobbies") && m === "PATCH") { const b = JSON.parse(init.body); patches.push(b); return J([{ id: "L1" }]); }
    if (u.includes("discord.com") && m === "POST") { const b = JSON.parse(init.body); posts.push(b); return posts.failOn === posts.length ? new Response("no", { status: 403 }) : J({ id: "m" + posts.length }); }
    if (u.includes("discord.com") && m === "GET") return J([{ id: "msg" }]);
    return J([]);
  };
  const lfg = (await import(new URL("../jobs/lfg-timers.js", import.meta.url).pathname)).default;
  let res = await lfg();
  const failedAt = result("lfg-timers").at;
  A("the failing tick records itself", res.status === 200 && result("lfg-timers").ok === false && result("lfg-timers").lastFailure.at === failedAt && /lfg open load/.test(result("lfg-timers").lastFailure.lastError));
  lobbiesFail = false;
  await new Promise((r) => setTimeout(r, 5));
  res = await lfg();
  let r2 = result("lfg-timers");
  A("the next clean tick is ok and still carries that failure, time unchanged", r2.ok === true && r2.errCount === 0 && r2.lastError === null && r2.at !== failedAt &&
    !!r2.lastFailure && r2.lastFailure.at === failedAt && r2.lastFailure.errCount >= 1 && typeof r2.lastFailure.lastError === "string", JSON.stringify(r2));
  cfg.set("rl_lfg-timers_result", JSON.stringify({ ...r2, lastFailure: { ...r2.lastFailure, at: new Date(Date.now() - 6 * 3600e3 - 1000).toISOString() } }));
  await lfg();
  A("six hours on, a clean tick drops it", result("lfg-timers").ok === true && !("lastFailure" in result("lfg-timers")));

  console.log("\n# lfg-timers: the lapse warning goes out 25 players a message (discordjs-18)");
  const at = new Date(Date.now() - 27 * 60000).toISOString(), old = new Date(Date.now() - 40 * 60000).toISOString();
  const sixty = Array.from({ length: 60 }, (_, i) => ({ id: "1000000000000000" + String(100 + i), name: "p" + i, pos: i % 2 ? "RD" : "LD", at }));
  lobbies = [{ id: "L1", channel_id: "chan", message_id: "msg", created_at: old, updated_at: old, state: { signups: sixty, captains: [], teams: { A: [], B: [] } } }];
  posts.length = 0; patches.length = 0;
  res = await lfg();
  let warn = posts.filter((p) => /about to lapse/.test(JSON.stringify(p)));
  A("sixty players at risk get three warnings (25, 25, 10)", warn.length === 3 && warn.map((p) => p.allowed_mentions.users.length).join() === "25,25,10", warn.map((p) => p.allowed_mentions.users.length).join());
  A("...each under Discord's 2,000 characters and naming only the players it pings", warn.every((p) => p.content.length <= 2000 && p.content.split("\n").length === p.allowed_mentions.users.length &&
    p.allowed_mentions.users.every((id) => p.content.includes(`<@${id}>`))));
  A("...one message of sixty lines would have passed 2,000 (the old failure)", sixty.map((p) => `<@${p.id}>: **3 min** left at Right Defense`).join("\n").length > 2000);
  let saved = (patches.find((p) => p.state) || {}).state;
  A("...and all sixty are marked warned, none dropped", !!saved && saved.signups.length === 60 && saved.signups.every((s) => s.warned === true) && (await res.json()).warned === 60);
  posts.length = 0; patches.length = 0; posts.failOn = 2;   // Discord refuses the second message
  res = await lfg();
  saved = (patches.find((p) => p.state) || {}).state;
  A("a refused message leaves only its own 25 unwarned, and says so", !!saved && saved.signups.filter((s) => s.warned).length === 35 && saved.signups.slice(25, 50).every((s) => !s.warned) &&
    (await res.json()).errors.some((e) => /lfg warn post/.test(e)));
  delete posts.failOn;
}

console.log("\n# twitch-live-sync: its profiles are read in pages, and a failure outlives the next clean run");
{
  let tokenStatus = 500;
  route = (u, m) => {
    if (u.includes("/rest/v1/profiles") && m === "GET") return J([{ id: "p1", twitch: "chel", live: false }]);
    if (u.includes("id.twitch.tv")) return tokenStatus === 200 ? J({ access_token: "tok" }) : new Response("nope", { status: tokenStatus });
    if (u.includes("api.twitch.tv")) return J({ data: [] });
    return J([]);
  };
  const twitch = (await import(new URL("../jobs/twitch-live-sync.js", import.meta.url).pathname)).default;
  fresh("twitch-live-sync");
  await twitch();
  const bad = result("twitch-live-sync");
  A("the profile read asks for a page by id", calls.some((c) => /\/profiles\?twitch=not\.is\.null&select=id,twitch,live&order=id\.asc&limit=1000$/.test(c.u)));
  A("a failed run records itself", bad.ok === false && bad.lastFailure.at === bad.at && /twitch token -> 500/.test(bad.lastFailure.lastError));
  tokenStatus = 200; fresh("twitch-live-sync");
  await new Promise((r) => setTimeout(r, 5));
  await twitch();
  A("the clean run after it is ok and carries the failure", result("twitch-live-sync").ok === true && result("twitch-live-sync").lastFailure.at === bad.at, JSON.stringify(result("twitch-live-sync")));
}

console.log("\n# discord-scheduler: a claim the database cannot answer is an error, and never a throw");
{
  let claimAnswer = 500;
  const posts = [];
  const season = { id: "S2", number: 2, name: "Season 2", status: "active", registration_open: true,
    signup_deadline_at: new Date(Date.now() + 10 * 86400000).toISOString(), registration_deadline: null };
  /* made up, and built from pieces: tools/s2-privacy.test.cjs refuses anything shaped like a webhook address or a Discord id */
  cfg.set("discord_signup_webhook", "https://discord.com/api/" + "webhooks/x/y");
  cfg.set("discord_not_signed_up_role_id", "1".repeat(18));
  route = (u, m, init) => {
    if (u.includes("/rest/v1/seasons")) return J([season]);
    if (u.includes("/rest/v1/profiles")) return J([{ id: "p1" }, { id: "p2" }]);
    if (u.includes("/rest/v1/season_registrations")) return J([{ id: "r1", profile_id: "p1" }]);
    if (u.includes("/rest/v1/discord_post_log") && m === "POST") {
      if (claimAnswer === "net") throw new TypeError("fetch failed");
      return new Response(claimAnswer === 201 ? null : "permission denied for table discord_post_log", { status: claimAnswer });
    }
    if (u.includes("discord.com/api/webhooks")) { posts.push(JSON.parse(init.body)); return new Response(null, { status: 204 }); }
    return J([]);
  };
  const sched = (await import(new URL("../jobs/discord-scheduler.js", import.meta.url).pathname)).default;
  const run = async () => { fresh("discord-scheduler"); const res = await sched(new Request("https://x/discord-scheduler?run=signups")); return { status: res.status, body: await res.json() }; };
  let r = await run();
  A("a 500 from the claim: nothing is posted", posts.length === 0 && r.status === 200);
  A("...and the run says so, where it used to read as already posted with no error", r.body.errors.some((e) => /^claim signup_reminder\/\S+ failed \(500 permission denied[^)]*\), so nothing was posted$/.test(e)), JSON.stringify(r.body.errors));
  A("...the result is a failed one that carries itself", result("discord-scheduler").ok === false && /claim signup_reminder/.test(result("discord-scheduler").lastFailure.lastError));
  claimAnswer = "net";
  r = await run();
  A("no answer at all from the claim is an error too, and the steps after it still run", r.body.errors.some((e) => /^claim signup_reminder\/\S+ failed \(fetch failed\)/.test(e)) && "lineups" in r.body && "serverPicks" in r.body && posts.length === 0, JSON.stringify(r.body));
  claimAnswer = 409;
  r = await run();
  A("a 409 is still already posted, with no error", r.body.errors.length === 0 && /already posted/.test(r.body.signups) && posts.length === 0, JSON.stringify(r.body));
  A("...and that clean run carries the earlier failure for the watchdog", result("discord-scheduler").ok === true && /claim signup_reminder/.test((result("discord-scheduler").lastFailure || {}).lastError || ""));
  claimAnswer = 201;
  r = await run();
  A("a 201 posts the reminder", posts.length === 1 && r.body.errors.length === 0, JSON.stringify(r.body));
  const src = R("jobs/discord-scheduler.js");
  A("every claim hands over the run's error list", (src.match(/await claim\(/g) || []).length === 9 && (src.match(/await claim\([^)]*, errors\)\)/g) || []).length === 9);
}

console.log("\n# discord-welcome: a failed settings read is an error, never \"not set\"");
{
  process.env.DISCORD_GUILD_ID = "guild1";
  const posts = [], marked = [];
  route = (u, m, init) => {
    if (u.includes("/rest/v1/welcomed_members")) { if (m === "POST") marked.push(...JSON.parse(init.body).map((x) => x.discord_id)); return m === "POST" ? new Response(null, { status: 201 }) : J([]); }
    if (u.includes("discord.com/api") && u.includes("/members")) return J([{ user: { id: "u-new", bot: false }, pending: false }, { user: { id: "u-newer", bot: false }, pending: false }]);
    if (u.includes("discord.com/api") && u.includes("/messages")) { posts.push({ u, body: JSON.parse(init.body) }); return J({ id: "m" + posts.length }); }
    if (u.includes("discord.com/api") && u.includes("/channels")) return J([{ id: "c-welcome", name: "welcome", type: 0 }, { id: "c-override", name: "new-members", type: 0 }]);
    return J([]);
  };
  const welcome = (await import(new URL("../jobs/discord-welcome.js", import.meta.url).pathname)).default;
  cfg.set("welcome_seeded", "2026-01-01T00:00:00.000Z");
  cfg.set("discord_welcome_channel_id", "c-override");
  const run = async () => { fresh("discord-welcome"); posts.length = 0; marked.length = 0; const res = await welcome(); return { status: res.status, body: await res.json() }; };

  cfgGetFails = /welcome_seeded/;
  let r = await run();
  A("welcome_seeded cannot be read: nobody is recorded as welcomed (it used to seed everyone in silence)", marked.length === 0 && posts.length === 0 && r.body.seeded === 0, JSON.stringify(r.body));
  A("...and the run fails, naming the read", r.body.errors.some((e) => /app_config\?key=eq\.welcome_seeded.*500/.test(e.fatal || "")) && result("discord-welcome").ok === false && !!result("discord-welcome").lastFailure);
  cfgGetFails = /discord_welcome_channel_id/;
  r = await run();
  A("the channel override cannot be read: nothing is posted to the default room", posts.length === 0 && marked.length === 0 && r.body.errors.some((e) => /discord_welcome_channel_id/.test(e.fatal || "")), JSON.stringify(r.body));
  cfgGetFails = null;
  r = await run();
  A("with the reads back, both members are greeted in the override room and recorded", posts.length === 2 && posts.every((p) => p.u.includes("/channels/c-override/")) && marked.join() === "u-new,u-newer" && r.body.errors.length === 0, JSON.stringify(r.body));
  A("...and that clean run still carries the failure", result("discord-welcome").ok === true && /discord_welcome_channel_id/.test((result("discord-welcome").lastFailure || {}).lastError || ""));
  cfg.delete("discord_welcome_channel_id");
  r = await run();
  A("a key that is not set still reads as not set: the default room", posts.length === 2 && posts.every((p) => p.u.includes("/channels/c-welcome/")), JSON.stringify(r.body));
  const src = R("jobs/discord-welcome.js"), body = (src.match(/async function cfgGet\(key\) \{[\s\S]*?\n\}/) || [""])[0];
  A("cfgGet reads through sbGet and catches nothing", /await sbGet\(/.test(body) && !/catch/.test(body), body);
}

/* ================= 4. the gateway bot ================= */
const env = { SB_URL: "https://sb.invalid", SB_KEY: "k", BOT: "t", GUILD: "guild1" };
const H = await import(new URL("../bot/handlers.mjs", import.meta.url).pathname);

console.log("\n# the heartbeat fails when a live lane is on catch-up only (automations-11)");
{
  route = () => J([]);
  let t = 1_000_000;
  const LIVE = H.createLiveLanes(["staff-alerts", "role-sync", "club-notices", "dms"], () => t);
  const bot = H.createHandlers(env, { gatewayState: () => ({ connected: true, detail: "ws status 0" }) });
  const beat = async (extra) => { await bot.beat({ realtime: LIVE.report(), ...(extra || {}) }); return result("gateway-bot"); };
  A("the grace is ten minutes", H.LIVE_GRACE_MS === 10 * 60 * 1000);
  t += 9 * 60000;
  let r = await beat();
  A("nine minutes after startup with nothing subscribed yet: still healthy", r.ok === true && r.catchUpOnly.length === 0 && r.lastError === null, JSON.stringify(r));
  for (const k of ["staff-alerts", "role-sync", "club-notices"]) LIVE.set(k, true);
  t += 2 * 60000;
  r = await beat();
  A("eleven minutes in, the lane that never subscribed fails the heartbeat", r.ok === false && r.catchUpOnly.join() === "dms" && r.lastError === "dms is on catch-up only (no live connection for 11 min)", JSON.stringify(r));
  LIVE.set("dms", true);
  r = await beat();
  A("once it subscribes the heartbeat is healthy again", r.ok === true && r.catchUpOnly.length === 0 && r.lastError === null && LIVE.isLive("dms"));
  LIVE.set("dms", false); LIVE.set("club-notices", false);
  t += 60000; LIVE.set("dms", false);   // a second CHANNEL_ERROR must not restart the clock
  t += 9 * 60000;
  r = await beat();
  A("a dropped lane gets the same ten minutes: not yet at ten", r.ok === true && !LIVE.isLive("dms"));
  t += 61000;
  r = await beat();
  A("...then both dropped lanes are named, counted from the first drop", r.ok === false && r.catchUpOnly.join() === "club-notices,dms" && r.lastError === "club-notices, dms are on catch-up only (no live connection for 11 min)", JSON.stringify(r));
  r = await beat({ fatal: "gateway closed with code 4014" });
  A("a fatal gateway close still wins the lastError slot", r.ok === false && r.lastError === "gateway closed with code 4014" && r.catchUpOnly.length === 2);
  await bot.beat({});
  A("a heartbeat with no lane report is unchanged", result("gateway-bot").ok === true && result("gateway-bot").catchUpOnly.length === 0);
  const main = R("bot/chel-bot.mjs");
  A("chel-bot.mjs tracks the four lanes from process start", main.includes('const LIVE = createLiveLanes(["staff-alerts", "role-sync", "club-notices", "dms"]);'));
  A("...each subscription reports its status", ["staff-alerts", "role-sync", "club-notices", "dms"].every((k) => main.includes(`LIVE.set("${k}", status === "SUBSCRIBED");`)));
  A("...and every heartbeat carries the report", /lanes: LANES, realtime: LIVE\.report\(\) \}\)/.test(main) && !/^let (dmsLive|clubNoticesLive|deskAlertsLive|roleSyncLive)/m.test(main));
}

console.log("\n# the bot's settings read fails loud too");
{
  const posts = [];
  route = (u, m, init) => {
    if (u.includes("discord.com/api") && u.includes("/messages")) { posts.push(JSON.parse(init.body)); return J({ id: "m1" }); }
    if (u.includes("discord.com/api") && u.includes("/channels")) return J([{ id: "c-welcome", name: "welcome", type: 0 }]);
    return J([]);
  };
  cfg.set("welcome_seeded", "2026-01-01T00:00:00.000Z");
  const bot = H.createHandlers(env, { sbTimeoutMs: 200 });
  cfgGetFails = /discord_welcome_channel_id/;
  const origErr = console.error; console.error = () => {};
  const out = await bot.onMemberAdd({ id: "u9", bot: false, pending: false, username: "nine" });
  console.error = origErr;
  A("a failed read of the channel override greets nobody and is recorded (the sweep greets within five minutes)", out === "error" && posts.length === 0 && bot.errors.some((e) => /welcome u9.*discord_welcome_channel_id/.test(e.error)), out);
  cfgGetFails = null;
  A("with the read back the member is greeted", (await bot.onMemberAdd({ id: "u9", bot: false, pending: false, username: "nine" })) === "welcomed" && posts.length === 1);
}

console.log("\n# the DM catch-up reads every waiting row, and a long DM is cut with a mark (debt-20, discordjs-18)");
{
  const { createDms } = await import(new URL("../bot/dms.mjs", import.meta.url).pathname);
  /* 250 waiting rows whose ids run AGAINST their age, so "oldest first" cannot pass by reading in id order */
  const base = Date.parse("2026-12-22T10:00:00.000Z");
  const waiting = Array.from({ length: 250 }, (_, i) => ({ id: "d" + String(i).padStart(4, "0"), discord_id: "u" + i, kind: "availability",
    content: "Your Week 3 availability is not in.", sent_at: null, send_error: null, created_at: new Date(base + (250 - i) * 1000).toISOString() }));
  const reads = [], sent = [], stamped = new Set(), claims = new Set();
  let gate = null;
  route = async (u, m, init) => {
    if (u.includes("/rest/v1/discord_dms?sent_at=is.null") && m === "GET") {
      reads.push(u);
      const q = new URL(u).searchParams, after = (q.get("id") || "").replace(/^gt\./, "");
      return J(waiting.filter((r) => !stamped.has(r.id) && (!after || r.id > after)).sort((a, b) => (a.id < b.id ? -1 : 1)).slice(0, +q.get("limit")));
    }
    if (u.includes("/rest/v1/discord_dms?id=eq.") && m === "PATCH") { stamped.add(new URL(u).searchParams.get("id").slice(3)); return J([{ id: "x" }]); }
    if (u.includes("/rest/v1/discord_post_log") && m === "POST") { const ref = JSON.parse(init.body).ref; if (claims.has(ref)) return J(null, 409); claims.add(ref); return J(null, 201); }
    if (u.includes("/users/@me/channels")) return J({ id: "dm-" + JSON.parse(init.body).recipient_id });
    if (u.includes("discord.com/api/v10/channels/") && m === "POST") { if (gate) await gate; sent.push({ ch: u.split("/channels/")[1].split("/")[0], body: JSON.parse(init.body) }); return J({ id: "m" + sent.length }); }
    return J([]);
  };
  const D = createDms(env, { gapMs: 0 });
  const n = await D.catchUp(0);
  A("all 250 waiting DMs are sent in one catch-up (one page of 100 used to be the limit)", n === 250 && sent.length === 250, n);
  A("...read by id, 100 a page, until a short page", reads.length === 3 && /&order=id\.asc&limit=100$/.test(reads[0]) && /&id=gt\.d0099$/.test(reads[1]) && /&id=gt\.d0199$/.test(reads[2]), reads.map((x) => x.split("created_at=")[1]).join(" | "));
  A("...and sent oldest first, whatever order the ids are in", sent[0].ch === "dm-u249" && sent[249].ch === "dm-u0");
  A("the old read is gone", !/order=created_at\.asc&limit=100/.test(R("bot/dms.mjs")));

  stamped.clear(); claims.clear(); sent.length = 0; waiting.length = 3;
  let open; gate = new Promise((res) => { open = res; });
  const first = D.catchUp(0);
  await new Promise((r) => setTimeout(r, 20));
  A("a catch-up that starts while one is running sends nothing", (await D.catchUp(0)) === 0 && sent.length === 0);
  open(); gate = null;
  A("...and the one running finishes its rows", (await first) === 3 && sent.length === 3);
  A("...after which the next catch-up runs again", (await D.catchUp(0)) === 0 && reads.length >= 5);

  sent.length = 0; claims.clear();
  const long = "Line one.\n" + "x".repeat(2500);
  const D2 = createDms(env, { gapMs: 0 });
  const r = await D2.sendNow({ id: "long1", discord_id: "u1", kind: "waiver_turn", content: long, sent_at: null, send_error: null });
  A("a 2,510 character DM is still sent", r === "sent" && sent.length === 1);
  A("...cut to Discord's 2,000 with an ellipsis as the visible mark", sent[0].body.content.length === 2000 && sent[0].body.content.endsWith("…") && sent[0].body.content.startsWith("Line one.\nxxx"));
  A("...counted, and noted so the heartbeat shows it", D2.sum.cut === 1 && D2.sum.errors === 1 && /dm:long1: the waiver_turn message is 2510 characters, over Discord's 2000, and was sent cut short/.test(D2.sum.lastError), D2.sum.lastError);
  await D2.sendNow({ id: "short1", discord_id: "u1", kind: "availability", content: "y".repeat(2000), sent_at: null, send_error: null });
  A("a DM of exactly 2,000 characters is sent whole and is no error", sent[1].body.content === "y".repeat(2000) && D2.sum.cut === 1 && D2.sum.errors === 1);
  A("the heartbeat carries the count", /dmsCut: DMS\.sum\.cut/.test(R("bot/chel-bot.mjs")));
}

console.log("\n# long text is cut to Discord's limits with a visible mark (discordjs-18)");
{
  A("text within the limit is untouched", H.cutText("abc", 3) === "abc" && H.cutText(null, 5) === "");
  A("text over it is cut to the limit and ends in an ellipsis", H.cutText("abcdef", 4) === "abc…" && H.cutText("x".repeat(5000), 256).length === 256);
  const cut = H.cutText("ab😀cd", 4);
  A("the cut never leaves half an emoji", cut === "ab…" && !/[\uD800-\uDBFF]$/.test(cut.slice(0, -1)), JSON.stringify(cut));
  const { buildNoticeEmbed } = await import(new URL("../bot/club-notices.mjs", import.meta.url).pathname);
  const e = buildNoticeEmbed({ kind: "trade", title: "T".repeat(400), body: "B".repeat(5000), created_at: "2026-12-22T00:00:00Z" }, "Sniper");
  A("a club notice title is capped at 256", e.title.length === 256 && e.title.endsWith("…"));
  A("...its body at 4,096 with the By line kept whole", e.description.length === 4096 && e.description.endsWith("…\nBy Sniper"));
  const s = buildNoticeEmbed({ kind: "sign", title: "Signed", body: "A short notice." }, "Sniper");
  A("a notice within the limits is unchanged", s.title === "✍️ Signed" && s.description === "A short notice.\nBy Sniper");
  A("the sweep's backstop builds the same embed", /import \{ buildNoticeEmbed \} from "\.\.\/bot\/club-notices\.mjs";/.test(R("jobs/discord-sync.js")));
}

console.log(ok ? "\nPASS" : "\nFAIL");
process.exit(ok ? 0 : 1);
