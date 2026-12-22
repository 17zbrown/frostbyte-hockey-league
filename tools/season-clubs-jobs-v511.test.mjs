// v5.11: the Season 2 clubs in the automation lanes. Run: node tools/season-clubs-jobs-v511.test.mjs
//
// Commissioner, 2026-12-05: "Our 7 teams for season 2 will be the following: Ottawa Senators, Boston Bruins, Florida
// Panthers, New York Islanders, Columbus Blue Jackets, Chicago Blackhawks, Colorado Avalanche, Carolina Hurricanes" (all
// eight); "If the teams existed in season 1, keep their same roles. For the new teams, change the now unused teams' roles
// to the new teams or delete them and add the new teams roles"; "Keep S1 history intact"; "remove conferences for season
// 2. The top 4 teams in points make the playoffs and the bracket will be 1 v4 and 2 v 3."
//
// public.teams keeps every club that ever played; public.season_club_ids() (public.team_seasons) says which clubs the
// season in play has. Each lane below is driven in a stubbed world holding a RETIRED club (Dallas: role, room and EA id
// still on its row) that must be left alone, a continuing club (Boston), and a NEW club with no role or room (Ottawa)
// that gets both. A failed or empty membership read must change no roles at all.
process.env.SUPABASE_URL = "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "k";
process.env.DISCORD_BOT_TOKEN = "t";
process.env.DISCORD_GUILD_ID = "guild1";

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  (" + x + ")" : ""}`); };
const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
const GUILD = "guild1";

const { seasonClubs } = await import(new URL("../shared/roles.mjs", import.meta.url).pathname);

/* ---------------- the world ---------------- */
const TEAMS = () => [
  { id: "T_BOS", code: "BOS", name: "Boston Bruins", color: "#ffb81c", color2: null, logo_url: null, ea_club_id: "222",
    owner_profile_id: null, gm_profile_id: null, agm_profile_id: null, discord_role_id: "R_BOS", discord_channel_id: "C_BOS" },
  /* retired after Season 1: its role, room and EA id are still on the row, and it still names an owner, so every lane
     that forgets the season would rename, recolor, relock, re-seat or poll it */
  { id: "T_DAL", code: "DAL", name: "Dallas Stars", color: "#006847", color2: "#8f8f8c", logo_url: "https://x.invalid/dal.png", ea_club_id: "111",
    owner_profile_id: "p3", gm_profile_id: null, agm_profile_id: null, discord_role_id: "R_DAL", discord_channel_id: "C_DAL" },
  /* new for Season 2: no role, no room yet */
  { id: "T_OTT", code: "OTT", name: "Ottawa Senators", color: "#c8102e", color2: null, logo_url: null, ea_club_id: null,
    owner_profile_id: null, gm_profile_id: null, agm_profile_id: null, discord_role_id: null, discord_channel_id: null },
];
const MEMBERS_S2 = ["T_BOS", "T_OTT"];
const ROLES = () => [
  { id: GUILD, name: "@everyone", permissions: "0", position: 0 },
  { id: "R_PLAYER", name: "Player", permissions: "0", position: 2 },
  { id: "R_FA", name: "Free Agent", permissions: "0", position: 3 },
  { id: "R_OWNER", name: "Owner", permissions: "0", position: 4, mentionable: true, hoist: true },
  { id: "R_STAFF", name: "Staff", permissions: "0", position: 9 },
  { id: "R_COMM", name: "Commissioner", permissions: "8", position: 10 },
  { id: "R_BOS", name: "Boston Bruins", permissions: "0", position: 6, color: 0xffb81c, mentionable: true },
  /* off-color, unmentionable and under the seat roles: a sweep that still saw Dallas would patch every one of these */
  { id: "R_DAL", name: "Dallas Stars", permissions: "0", position: 1, color: 0, mentionable: false },
];
const CHANS = () => [
  { id: "CAT_CLUBS", name: "Clubs", type: 4, position: 5, permission_overwrites: [] },
  { id: "C_BOS", name: "boston-bruins", type: 0, parent_id: "CAT_CLUBS", position: 1,
    /* v6.03: the topic the sweep keeps today (a colon, no dash), so this room is already in step and is not rewritten */
    topic: "Private room for the Boston Bruins: roster, lineups, and team talk. Visible only to the club and staff.",
    permission_overwrites: [{ id: GUILD, type: 0, deny: "1024", allow: "0" }, { id: "R_BOS", type: 0, allow: "68608", deny: "0" },
      { id: "R_COMM", type: 0, allow: "68608", deny: "0" }, { id: "R_STAFF", type: 0, allow: "68608", deny: "0" }] },
  /* the retired room: kept on its row with its history, open to nobody but its old role; the lock pass and the topic
     sync would both rewrite it if they still walked Dallas */
  { id: "C_DAL", name: "dallas-stars", type: 0, parent_id: "CAT_CLUBS", position: 2, topic: "old", permission_overwrites: [] },
];
/* p1 is rostered on the retired club (a link the database should never produce, here to prove the map refuses it),
   p2 on Boston, p3 holds the retired club's Owner seat */
const LINKS = [
  { profile_id: "p1", gamertag: "Ghost", role: "member", discord_id: "d1", team_id: "T_DAL", discord_username: "ghost", season_over: false },
  { profile_id: "p2", gamertag: "Bear", role: "member", discord_id: "d2", team_id: "T_BOS", discord_username: "bear", season_over: false },
  { profile_id: "p3", gamertag: "Boss", role: "member", discord_id: "d3", team_id: null, discord_username: "boss", season_over: false },
];
const member = (id, name, roles = []) => ({ user: { id, username: name, global_name: name[0].toUpperCase() + name.slice(1) }, roles, joined_at: "2026-09-01T00:00:00Z" });

let W, rec;
function resetWorld(over = {}) {
  W = { teams: TEAMS(), membership: { status: 200, body: MEMBERS_S2 }, roles: ROLES(), chans: CHANS(),
    members: [member("d1", "ghost"), member("d2", "bear"), member("d3", "boss")], ...over };
  rec = { discord: [], sb: [], memberReads: 0 };
}
let seq = 0;
const sweepFetch = async (url, opts = {}) => {
  const u = decodeURIComponent(String(url)), m = (opts.method || "GET").toUpperCase();
  const body = opts.body ? (() => { try { return JSON.parse(opts.body); } catch { return opts.body; } })() : undefined;
  if (u.includes("discord.com/api/v10")) {
    const path = u.split("/api/v10")[1];
    if (m !== "GET") rec.discord.push({ m, path, body });
    if (m === "GET") {
      if (path === `/guilds/${GUILD}/roles`) return J(W.roles);
      if (path === `/guilds/${GUILD}/channels`) return J(W.chans);
      if (path === `/guilds/${GUILD}`) return J({ id: GUILD, name: "CGHL", features: [], verification_level: 4, icon: null });
      if (path.startsWith(`/guilds/${GUILD}/members?`)) return J(W.members);
      const one = path.match(/^\/guilds\/guild1\/members\/([^/?]+)$/);
      if (one) { const mm = W.members.find((x) => x.user.id === one[1]); return mm ? J(mm) : J({ message: "Unknown Member" }, 404); }
      return J([]);
    }
    if (m === "POST" && path === `/guilds/${GUILD}/roles`) return J({ id: "NEW_ROLE_" + (++seq), name: body.name, color: body.color || 0, position: 1, permissions: body.permissions || "0" });
    if (m === "POST" && path === `/guilds/${GUILD}/channels`) return J({ id: "NEW_CHAN_" + (++seq), ...body });
    return J({});
  }
  if (u.includes("/rest/v1/")) {
    const path = u.split("/rest/v1/")[1];
    if (m !== "GET") rec.sb.push({ m, path, body });
    if (path.startsWith("rpc/season_club_ids")) { rec.memberReads++; return J(W.membership.body, W.membership.status); }
    if (m === "GET") {
      if (path.startsWith("teams?")) return J(W.teams);
      if (path.startsWith("discord_links?")) return J(LINKS);
      if (path.startsWith("profiles?select=id,in_guild")) return J(LINKS.map((l) => ({ id: l.profile_id, in_guild: true, avatar_url: null, gamertag: l.gamertag })));
      if (path.startsWith("seasons?")) return J([{ id: "S2", number: 2, status: "upcoming", registration_open: false, format: "basic" }]);
      if (path.startsWith("roster_spots?")) return J([{ profile_id: "p2", season_id: "S2", position: "C", squad: null, status: "active" }]);
      if (path.startsWith("rpc/market_on")) return J(false);
      return J([]);
    }
    if (path.startsWith("rpc/")) return J([]);
    return new Response(null, { status: m === "POST" ? 201 : 204 });
  }
  return J([]);
};
const mentions = (needle) => [...rec.discord].filter((c) => c.path.includes(needle) || JSON.stringify(c.body || "").includes(needle));
const memberPatches = () => rec.discord.filter((c) => c.m === "PATCH" && /^\/guilds\/guild1\/members\/[^/]+$/.test(c.path) && c.body && c.body.roles);
/* v5.11 (review 2026-12-05, should-fix 5): the per-run result the sweep writes to app_config rl_discord-sync_result */
const runResult = () => { const c = rec.sb.find((x) => x.m === "POST" && x.path.startsWith("app_config") && x.body && x.body.key === "rl_discord-sync_result"); return c ? JSON.parse(c.body.value) : null; };
const clubCreates = (name) => rec.discord.filter((c) => c.m === "POST" && /^\/guilds\/guild1\/(roles|channels)$/.test(c.path) && c.body && (c.body.name === name || c.body.name === name.toLowerCase().replace(/[^a-z0-9]+/g, "-")));

/* ---------------- the one filter ---------------- */
console.log("> shared/roles.mjs seasonClubs: the clubs of the season in play");
{
  const rows = TEAMS();
  A("keeps only the season's clubs, in the rows' own order", seasonClubs(rows, MEMBERS_S2).map((t) => t.code).join() === "BOS,OTT");
  A("...reading object rows the same way as bare ids", seasonClubs(rows, [{ season_club_ids: "T_OTT" }]).map((t) => t.code).join() === "OTT");
  let e1 = null; try { seasonClubs(rows, []); } catch (e) { e1 = e; }
  A("an empty answer THROWS (never read as \"no clubs\", which would strip every club role)", e1 && /season_club_ids/.test(e1.message));
  let e2 = null; try { seasonClubs(rows, { message: "boom" }); } catch (e) { e2 = e; }
  A("...and so does an error body", !!e2);
  A("the module stays pure (no fetch, no env)", !/fetch\(|process\.env/.test((await import("node:fs")).readFileSync(new URL("../shared/roles.mjs", import.meta.url), "utf8")));
}

const sync = await import(new URL("../jobs/discord-sync.js", import.meta.url).pathname);

/* ---------------- the sweep ---------------- */
console.log("\n> the sweep, membership read: the retired club is left alone, the new one is provisioned");
{
  resetWorld(); globalThis.fetch = sweepFetch;
  const r = await sync.runSweep({ budgetMs: 60_000 });
  const sum = r.body || {};
  A("the sweep ran to the end", r.status === 200 && typeof sum.elapsedMs === "number", JSON.stringify(sum).slice(0, 160));
  A("...with no membership error", !JSON.stringify(sum.errors || []).includes("season clubs"), JSON.stringify(sum.errors || []).slice(0, 200));
  A("it asked the database for the season's clubs, once", rec.memberReads === 1, String(rec.memberReads));
  A("no Discord write touches the retired club's role (no rename, recolor, mention flag, icon, order, posting bits)", mentions("R_DAL").length === 0, JSON.stringify(mentions("R_DAL")).slice(0, 200));
  A("no Discord write touches the retired club's room (no lock, topic, rename, automod exemption)", mentions("C_DAL").length === 0, JSON.stringify(mentions("C_DAL")).slice(0, 200));
  A("no role or room is created for the retired club", clubCreates("Dallas Stars").length === 0);
  A("the retired row is never written back", !rec.sb.some((c) => c.m === "PATCH" && c.path.includes("teams?id=eq.T_DAL")));
  const role = clubCreates("Ottawa Senators").find((c) => c.path.endsWith("/roles"));
  const room = clubCreates("Ottawa Senators").find((c) => c.path.endsWith("/channels"));
  A("the new club gets its role", !!role && role.body.mentionable === true);
  A("...and its private room in Clubs, open to that role and the office", !!room && room.body.parent_id === "CAT_CLUBS"
    && room.body.permission_overwrites.some((o) => o.id === GUILD && o.deny === "1024")
    && room.body.permission_overwrites.some((o) => o.id === "R_STAFF") && room.body.permission_overwrites.some((o) => /^NEW_ROLE_/.test(o.id)));
  A("...both written back to its row", rec.sb.some((c) => c.m === "PATCH" && c.path === "teams?id=eq.T_OTT" && /^NEW_ROLE_/.test(c.body.discord_role_id || ""))
    && rec.sb.some((c) => c.m === "PATCH" && c.path === "teams?id=eq.T_OTT" && /^NEW_CHAN_/.test(c.body.discord_channel_id || "")));
  A("the continuing club's role is still managed: its rostered member is given it", memberPatches().some((c) => c.path.endsWith("/d2") && c.body.roles.includes("R_BOS")),
    JSON.stringify(memberPatches()).slice(0, 200));
  A("a member whose link points at the retired club is given no club role", !memberPatches().some((c) => c.path.endsWith("/d1") && c.body.roles.includes("R_DAL")));
  A("a seat left on the retired row grants no Owner role", !memberPatches().some((c) => c.path.endsWith("/d3") && c.body.roles.includes("R_OWNER")));
  const res = runResult();
  A("the per-run result carries seasonClubs, the clubs read (two), with its time: the switch's proof that this build runs",
    !!res && res.seasonClubs === 2 && !isNaN(Date.parse(res.at)), JSON.stringify(res).slice(0, 200));
}

for (const [label, membership] of [["a failed membership read (500)", { status: 500, body: { message: "upstream" } }], ["an empty membership answer", { status: 200, body: [] }]]) {
  console.log(`\n> the sweep, ${label}: no club work, no role changes, and it says so`);
  resetWorld({ membership }); globalThis.fetch = sweepFetch;
  const r = await sync.runSweep({ budgetMs: 60_000 });
  const errs = JSON.stringify((r.body || {}).errors || []);
  A("the run fails loud, naming the membership read", /season clubs/.test(errs) && /managed roles left untouched/.test(errs), errs.slice(0, 200));
  A("no member's roles are changed", memberPatches().length === 0, JSON.stringify(memberPatches()).slice(0, 160));
  A("no club role or room is created", clubCreates("Ottawa Senators").length === 0 && clubCreates("Dallas Stars").length === 0);
  A("no club role or room is touched, current or retired", ["R_BOS", "C_BOS", "R_DAL", "C_DAL"].every((id) => mentions(id).length === 0),
    ["R_BOS", "C_BOS", "R_DAL", "C_DAL"].map((id) => id + ":" + mentions(id).length).join(" "));
  A("the automod rules are not reconciled against an empty club list", !rec.discord.some((c) => c.path.includes("/auto-moderation/")));
  A("no club row is written", !rec.sb.some((c) => c.m === "PATCH" && c.path.startsWith("teams?")));
  A("the per-run result says the read failed (seasonClubs null), so the switch's precondition refuses on it", !!runResult() && "seasonClubs" in runResult() && runResult().seasonClubs === null,
    JSON.stringify(runResult()).slice(0, 200));
}

/* ---------------- ?reconcile=teams ---------------- */
console.log("\n> ?reconcile=teams: retired rooms and roles survive, the new club is provisioned");
{
  resetWorld({ chans: [...CHANS(), { id: "C_STRAY", name: "old-club", type: 0, parent_id: "CAT_CLUBS", permission_overwrites: [] }] });
  globalThis.fetch = sweepFetch;
  const r = await sync.runOp("reconcileTeams");
  const out = r.body || {};
  A("the action answers its report", r.status === 200 && Array.isArray(out.deletedRooms), JSON.stringify(out).slice(0, 160));
  A("the retired club's room is kept (it is stored on its row)", !rec.discord.some((c) => c.m === "DELETE" && c.path === "/channels/C_DAL"));
  A("...and its role", !rec.discord.some((c) => c.m === "DELETE" && c.path.endsWith("/roles/R_DAL")));
  A("a room no club row holds is still pruned, as before", rec.discord.some((c) => c.m === "DELETE" && c.path === "/channels/C_STRAY"));
  A("the new club is provisioned", out.createdRoles.includes("Ottawa Senators") && out.createdRooms.includes("ottawa-senators"), JSON.stringify(out));
  A("the retired club is not", !out.createdRoles.includes("Dallas Stars") && clubCreates("Dallas Stars").length === 0);

  resetWorld({ membership: { status: 500, body: {} } }); globalThis.fetch = sweepFetch;
  const bad = await sync.runOp("reconcileTeams");
  A("a failed membership read stops the action before it deletes or builds anything", bad.status === 500 && /season_club_ids/.test(JSON.stringify(bad.body))
    && !rec.discord.some((c) => c.m === "DELETE" || c.m === "POST"), JSON.stringify(bad.body));
}

/* ---------------- the bot's instant sync ---------------- */
console.log("\n> bot/role-sync.mjs: the same filter, member by member");
{
  const { createRoleSyncer } = await import(new URL("../bot/role-sync.mjs", import.meta.url).pathname);
  const ENV = { SB_URL: "https://sb.invalid", SB_KEY: "k", BOT: "t", GUILD };
  let memberRoles = {};
  const botFetch = async (url, opts = {}) => {
    const u = decodeURIComponent(String(url)), m = opts.method || "GET";
    if (u.includes("discord.com/api/v10")) {
      if (u.endsWith(`/guilds/${GUILD}/roles`)) return J(W.roles);
      const one = u.match(/\/members\/([^/?]+)$/);
      if (one && m === "GET") return J({ user: { id: one[1] }, roles: memberRoles[one[1]] || [] });
      if (one && m === "PATCH") { const b = JSON.parse(opts.body); rec.discord.push({ m, path: "/members/" + one[1], body: b }); memberRoles[one[1]] = b.roles; return J({}); }
      return J([]);
    }
    if (u.includes("/rest/v1/rpc/season_club_ids")) return J(W.membership.body, W.membership.status);
    if (u.includes("/rest/v1/discord_links")) { const pid = (u.match(/profile_id=eq\.([^&]+)/) || [])[1]; return J(LINKS.filter((l) => l.profile_id === pid)); }
    if (u.includes("/rest/v1/profiles")) { const pid = (u.match(/id=eq\.([^&]+)/) || [])[1]; return J([{ id: pid, role: "member", departments: null, banned: false }]); }
    if (u.includes("/rest/v1/seasons")) return J([{ id: "S2", number: 2, status: "upcoming", registration_open: false, format: "basic" }]);
    if (u.includes("/rest/v1/roster_spots")) return J(u.includes("p2") ? [{ position: "C", squad: null, status: "active", season_id: "S2" }] : []);
    if (u.includes("/rest/v1/teams")) return J(W.teams);
    return J([]);
  };
  globalThis.fetch = botFetch;
  const run = async (pid) => { const S = createRoleSyncer(ENV, { debounceMs: 1, retryDelaysMs: [] }); return { r: await S.syncProfile(pid, "test"), S }; };

  resetWorld(); memberRoles = { d2: [] };
  const a = await run("p2");
  A("a continuing club's member is given its role", a.r === "patched" && rec.discord[0].body.roles.includes("R_BOS"), a.r);

  resetWorld(); memberRoles = { d1: ["R_BOOSTER"] };
  const b = await run("p1");
  A("a link to the retired club grants nothing", b.r === "no-op" && rec.discord.length === 0, b.r);

  resetWorld(); memberRoles = { d1: ["R_BOOSTER", "R_DAL"] };
  const c = await run("p1");
  A("a retired role a member still wears is left alone (unmanaged; the office reaps it by id)", c.r === "no-op" && rec.discord.length === 0, c.r);

  resetWorld(); memberRoles = { d3: [] };
  const d = await run("p3");
  A("a seat on the retired row grants no Owner role", !(rec.discord[0] && rec.discord[0].body.roles.includes("R_OWNER")), d.r);

  for (const [label, membership] of [["fails", { status: 500, body: {} }], ["comes back empty", { status: 200, body: [] }]]) {
    resetWorld({ membership }); memberRoles = { d2: ["R_BOS", "R_PLAYER", "R_OWNER"] };
    const e = await run("p2");
    A(`when the membership read ${label}, the sync is an error and writes nothing`, e.r === "error" && rec.discord.length === 0 && e.S.sum.errors === 1, e.r);
  }
}

/* ---------------- the EA poller's forced run ---------------- */
console.log("\n> bot/ea-poll.mjs: a forced run with no fixture open asks only the season's clubs");
{
  const { createEaPoller } = await import(new URL("../bot/ea-poll.mjs", import.meta.url).pathname);
  const asked = [];
  const F = async (url, opts = {}) => {
    const u = decodeURIComponent(String(url)), m = opts.method || "GET";
    if (u.includes("proclubs.ea.com")) { asked.push((u.match(/clubIds=(\d+)/) || [])[1]); return J([]); }
    if (u.includes("/rest/v1/rpc/season_club_ids")) return J(W.membership.body, W.membership.status);
    if (u.includes("/rest/v1/teams")) return J(W.teams.filter((t) => t.ea_club_id).map((t) => ({ id: t.id, ea_club_id: t.ea_club_id })));
    if (u.includes("/rest/v1/app_config") && m === "POST") return new Response(null, { status: 201 });
    if (u.includes("/rest/v1/")) return J([]);
    if (u.includes("/api/ingest-stats")) return J({ ingested: [], unmatched: [], skipped: [], errors: [] });
    return J([]);
  };
  resetWorld();
  const P = createEaPoller({ SB_URL: "https://sb.invalid", SB_KEY: "k" }, { fetch: F, now: () => Date.parse("2026-12-10T18:00:00Z"), sleep: async () => {}, log: () => {} });
  const r = await P.runOnce({ force: true });
  A("the continuing club's EA club is asked", asked.includes("222"), JSON.stringify(asked));
  A("the retired club's EA club is not, though its id is still on its row", !asked.includes("111"), JSON.stringify(r).slice(0, 160));
}

/* ---------------- the scheduler ---------------- */
console.log("\n> jobs/discord-scheduler.js: the season's clubs, one table in the database's order");
{
  const RealDate = Date;
  let NOW = RealDate.parse("2026-12-19T04:30:00Z");            // Friday 11:30 PM ET: the standings window
  globalThis.Date = class extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(NOW); }
    static now() { return NOW; }
  };
  const sched = await import(new URL("../jobs/discord-scheduler.js", import.meta.url).pathname);
  const SCHED_TEAMS = [
    { id: "T_BOS", name: "Boston Bruins", code: "BOS", discord_channel_id: "C_BOS", discord_role_id: "R_BOS" },
    { id: "T_DAL", name: "Dallas Stars", code: "DAL", discord_channel_id: "C_DAL", discord_role_id: "R_DAL" },
    { id: "T_OTT", name: "Ottawa Senators", code: "OTT", discord_channel_id: null, discord_role_id: null },
    { id: "T_FLA", name: "Florida Panthers", code: "FLA", discord_channel_id: null, discord_role_id: null },
  ];
  const G = (id, at, h, a, hs, as, status = "final") => ({ id, week: 1, stage: "regular", home_team_id: h, away_team_id: a, scheduled_at: at,
    home_score: hs, away_score: as, went_ot: false, status, forfeit_team_id: null, voided: false });
  /* three clubs level on 2 points: the old local sort (points, wins, differential) reads FLA, OTT, BOS; the database's
     Rule 8.2 order below is BOS, OTT, FLA, and the post must follow the database */
  const FINALS = [G("g1", "2026-12-17T02:00:00Z", "T_BOS", "T_OTT", 3, 2), G("g2", "2026-12-17T02:35:00Z", "T_FLA", "T_BOS", 4, 1),
    G("g3", "2026-12-18T02:00:00Z", "T_OTT", "T_FLA", 2, 1)];
  let S, posts, claims, orderUrls;
  const resetS = (over = {}) => {
    S = { members: [{ team_id: "T_BOS", division: null }, { team_id: "T_OTT", division: null }, { team_id: "T_FLA", division: null }],
      games: FINALS, order: { status: 200, body: [
        { pos: 3, team_id: "T_FLA", code: "FLA", division: "East", pts: 2 }, { pos: 1, team_id: "T_BOS", code: "BOS", division: "East", pts: 2 },
        /* the function as it stands before the structure migration scopes it: every teams row */
        { pos: 4, team_id: "T_DAL", code: "DAL", division: "West", pts: 0 }, { pos: 2, team_id: "T_OTT", code: "OTT", division: "East", pts: 2 }] }, ...over };
    posts = []; claims = []; orderUrls = [];
  };
  globalThis.fetch = async (url, opts = {}) => {
    const u = decodeURIComponent(String(url)), m = opts.method || "GET";
    if (u.includes("/api/webhooks/")) { posts.push(JSON.parse(opts.body).content); return J({ id: "msg" }); }
    if (u.includes("/rest/v1/discord_post_log")) { if (m === "POST") { claims.push(JSON.parse(opts.body)); return new Response(null, { status: 201 }); } return new Response(null, { status: 204 }); }
    if (u.includes("/rest/v1/seasons?select=id,number&status=eq.active")) return J([{ id: "S2", number: 2 }]);
    if (u.includes("/rest/v1/teams?")) return J(SCHED_TEAMS);
    if (u.includes("/rest/v1/team_seasons?season_id=eq.S2")) return S.members === "down" ? J({ message: "boom" }, 503) : J(S.members);
    if (u.includes("/rest/v1/app_config?select=key,value")) return J([{ key: "discord_standings_webhook", value: "https://hooks.invalid/api/webhooks/1/s" },
      /* v5.11: a non-Discord host, so tools/s2-privacy.test.cjs finds no webhook URL; the stub above still matches /api/webhooks/ */
      { key: "discord_schedule_webhook", value: "https://hooks.invalid/api/webhooks/2/w" }]);
    if (u.includes("/rest/v1/games?season_id=eq.S2")) return J(S.games);
    if (u.includes("/rest/v1/rpc/standings_order")) { orderUrls.push(u); return J(S.order.body, S.order.status); }
    if (u.includes("/rest/v1/") && m !== "GET") return new Response(null, { status: 201 });
    return J([]);
  };
  const tick = async () => (await sched.default(new Request("https://x/.netlify/functions/discord-scheduler"))).json();

  resetS();
  let res = await tick();
  const post = posts.find((p) => /CGHL Standings/.test(p)) || "";
  const lines = post.split("\n").filter((l) => /^`/.test(l));
  A("the Friday post lists the season's three clubs, one table", lines.length === 3 && /posted standings \(3 clubs\)/.test(res.standings || ""), res.standings);
  A("...never the retired club, though teams and the unscoped order still hold it", !/Dallas|R_DAL/.test(post));
  A("...in the database's Rule 8.2 order (standings_order), not a local sort",
    /<@&R_BOS>/.test(lines[0] || "") && /Ottawa Senators/.test(lines[1] || "") && /Florida Panthers/.test(lines[2] || ""), lines.join(" | "));
  A("...asked for the whole league (no division argument)", orderUrls.length === 1 && /standings_order\?p_season=S2$/.test(orderUrls[0]), orderUrls.join());

  resetS({ members: [] });
  res = await tick();
  A("a season with no clubs on record posts nothing, takes no claim, and says so",
    !posts.some((p) => /CGHL Standings/.test(p)) && !claims.some((c) => c.kind === "weekly_standings") && /team_seasons/.test(JSON.stringify(res.errors)), JSON.stringify(res.errors).slice(0, 200));

  resetS({ members: "down" });
  res = await tick();
  A("a failed membership read is an error on the tick and no standings post, but the game-night lanes still run",
    /season clubs \(team_seasons\)/.test(JSON.stringify(res.errors)) && !posts.some((p) => /CGHL Standings/.test(p)) && res.reminders !== undefined && res.lineups !== undefined,
    JSON.stringify(res.errors).slice(0, 200));

  resetS({ order: { status: 500, body: { message: "boom" } } });
  res = await tick();
  A("a failed standings order posts nothing, takes no claim, and says so",
    !posts.some((p) => /CGHL Standings/.test(p)) && !claims.some((c) => c.kind === "weekly_standings") && /standings_order/.test(JSON.stringify(res.errors)), JSON.stringify(res.errors).slice(0, 200));

  /* Tuesday 5:10 PM ET before opening night: the weekly schedule and its featured captions */
  NOW = RealDate.parse("2026-12-15T22:10:00Z");
  resetS({ games: [G("o1", "2026-12-17T02:00:00Z", "T_BOS", "T_OTT", null, null, "scheduled"), G("o2", "2026-12-17T02:35:00Z", "T_FLA", "T_BOS", null, null, "scheduled")] });
  res = await tick();
  const week = posts.find((p) => /This Week in the CGHL/.test(p)) || "";
  A("the weekly schedule posts", /posted 2 games/.test(res.schedule || ""), res.schedule);
  A("with no divisions, no caption names one (\"season opener\", never \"cross-division\")", /season opener/.test(week) && !/division/i.test(week), week.split("\n").slice(-3).join(" | "));

  /* v5.11 (review 2026-12-05, should-fix 9): past six finals the featured captions rank by standings_order. The six finals
     below sort FLA, OTT, BOS locally (differential); the database's order is BOS, OTT, FLA, so FLA at BOS reads #3 at #1 */
  const SIX = FINALS.concat(FINALS.map((g) => ({ ...g, id: g.id + "b", scheduled_at: g.scheduled_at.replace("2026-12-1", "2026-12-0") })))
    .map((g) => ({ ...g, scheduled_at: g.scheduled_at.replace("2026-12-17", "2026-12-10").replace("2026-12-18", "2026-12-11") }));
  resetS({ games: SIX.concat([G("o3", "2026-12-17T02:00:00Z", "T_BOS", "T_FLA", null, null, "scheduled")]) });
  res = await tick();
  const ranked = posts.find((p) => /This Week in the CGHL/.test(p)) || "";
  A("past six finals the featured matchups rank clubs by standings_order, as the Friday post does (FLA at BOS: #3 at #1)",
    /#3 at #1/.test(ranked) && !/#1 at #3/.test(ranked) && orderUrls.some((u) => /standings_order\?p_season=S2$/.test(u)), ranked.split("\n").slice(-2).join(" | "));
  resetS({ games: SIX.concat([G("o3", "2026-12-17T02:00:00Z", "T_BOS", "T_FLA", null, null, "scheduled")]), order: { status: 500, body: { message: "boom" } } });
  res = await tick();
  const local = posts.find((p) => /This Week in the CGHL/.test(p)) || "";
  A("a failed order read is an error, and the week still posts on the local sort (#1 at #3)",
    /posted 1 games/.test(res.schedule || "") && /#1 at #3/.test(local) && /weekly schedule: the standings order could not be read/.test(JSON.stringify(res.errors)), JSON.stringify(res.errors).slice(0, 200));

  resetS({ members: [], games: [G("o1", "2026-12-17T02:00:00Z", "T_BOS", "T_OTT", null, null, "scheduled")] });
  res = await tick();
  A("with no clubs on record the schedule still posts, and the missing membership is an error", /posted 1 games/.test(res.schedule || "")
    && /team_seasons/.test(JSON.stringify(res.errors)), JSON.stringify(res.errors).slice(0, 200));
  globalThis.Date = RealDate;
}

/* ---------------- source pins ---------------- */
console.log("\n> source: one filter, every lane");
{
  const fs = await import("node:fs");
  const R = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const sweep = R("jobs/discord-sync.js"), bot = R("bot/role-sync.mjs"), poll = R("bot/ea-poll.mjs"), sch = R("jobs/discord-scheduler.js");
  A("the sweep filters the club rows once, through the shared rule, and a failure flips inputsOk",
    /teams = seasonClubs\(allTeams, await sbGet\("rpc\/season_club_ids"\)\); clubsOk = true; \}\n  catch \(e\) \{ inputsOk = false; inputsErr\.push\("season clubs: "/.test(sweep));
  A("...?reconcile=teams too, keeping every stored room and role", /const teams = seasonClubs\(allTeams, await sbGet\("rpc\/season_club_ids"\)\);/.test(sweep)
    && /keptRooms\.has\(c\.id\)/.test(sweep) && /keptRoles\.has\(r\.id\)/.test(sweep));
  A("the bot uses the same rule beside a fresh teams read", /const teams = seasonClubs\(await sbGet\("teams\?select=id,discord_role_id,owner_profile_id,gm_profile_id,agm_profile_id"\),\n\s+await sbGet\("rpc\/season_club_ids"\)\);/.test(bot));
  A("the EA poller's forced run too", /if \(!teamIds\.length\) rows = seasonClubs\(rows, await sbGet\("rpc\/season_club_ids"\)\);/.test(poll));
  A("the scheduler reads the season's clubs and divisions from team_seasons, and no longer reads teams.division",
    /team_seasons\?season_id=eq\.\$\{season\.id\}&select=team_id,division/.test(sch) && !/teams\?select=[^"]*division/.test(sch));
  A("...and orders the standings post by standings_order for the whole league", /rpc\/standings_order\?p_season=\$\{season\.id\}`/.test(sch));
}

console.log(ok ? "\nPASS" : "\nFAIL");
process.exit(ok ? 0 : 1);
