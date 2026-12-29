// v6.22: the Messaging Disabled role, and the tagging role's new name. Commissioner, 2026-12-29: "build a role for the
// discord that disallows the user from sending any messages in the server whatsoever. It is the next step after the no
// tagging role. I would like you to name the no tagging role to "Tagging Disabled" and make the new role named "Messaging
// Disabled". Do we need the "Can Tag" role at all?" Run: node tools/messaging-disabled-v622.test.mjs
//
// What it pins, by running whole sweeps against a pretend Discord that remembers what it is told: "Disabled Tagging" is
// renamed Tagging Disabled where it stands (same id, its AutoMod rule too), once, and nothing is built beside it; Messaging
// Disabled is made once, as a label; whoever wears it is timed out with no end, whatever other role they wear, until it
// comes off by hand; leaving the server and coming back sheds none of the hand-given roles, and taking one off by hand still
// does; the three hand-given roles are found by the id on file, else their one name, and never made or guessed at when the
// ids did not read; a tick that cannot tell who wears them lets nobody go. Then Rule 1.3 and the changelog. Nothing leaves
// this process.
process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";
process.env.DISCORD_GUILD_ID = "guild1";

import fs from "node:fs";
import vm from "node:vm";

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x !== undefined && !p ? "  : " + x : ""}`); };
const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
const R = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const copy = (x) => JSON.parse(JSON.stringify(x));
const DAY = 864e5, MIN = 60e3;

/* the test's own clock: a check says what time it is */
const realNow = Date.now; let skew = 0;
Date.now = () => realNow() + skew;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

/* ---------------- the pretend Discord and database ---------------- */
let W, calls = [];
const G = "guild1", KEY_TAG = "discord_disabled_tagging_role_id", KEY_SILENT = "discord_messaging_disabled_role_id", KEY_SUSP = "discord_suspension_role_id";
const BASE = () => [{ id: G, name: "@everyone", permissions: "0", position: 0 }, { id: "r-comm", name: "Commissioner", permissions: "8", position: 9 },
  { id: "r-player", name: "Player", permissions: "49152", position: 2 }, { id: "r-club", name: "Boston Bruins", permissions: "49152", position: 3, mentionable: true }];
const ruleNamed = (name) => ({ id: "am-tag", name, enabled: true, trigger_type: 1, exempt_roles: ["r-can"], exempt_channels: [],
  trigger_metadata: { keyword_filter: [], regex_patterns: [...I.AUTOMOD_TAG_PATTERNS], allow_list: [] }, actions: [{ type: 1, metadata: { custom_message: I.AUTOMOD_TAG_MESSAGE } }] });
const member = (id, roles = [], joined = ago(60 * DAY)) => ({ user: { id, username: id, global_name: id }, roles: [...roles], joined_at: joined, flags: 0, pending: false, communication_disabled_until: null });
function world({ roles = [], cfg = {}, members = [], rules = [], fail = () => 0 } = {}) {
  W = { roles: [...BASE(), ...roles], cfg: { discord_buyout_roles: "{\"none\":1}", ...cfg }, members, rules, chans: [], fail, made: 0 };
}
/* as the server stands today: the hand-made role by its old name and its rule, both on file */
const TODAY = () => ({ roles: [{ id: "r-tag", name: "Disabled Tagging", permissions: "0", position: 5 }, { id: "r-can", name: "Can Tag", permissions: "0", position: 1 },
  { id: "r-susp", name: "Discord Suspension", permissions: "0", position: 1 }], cfg: { [KEY_TAG]: "r-tag", [KEY_SUSP]: "r-susp" }, rules: [ruleNamed("Disabled Tagging")] });
globalThis.fetch = async (url, opts = {}) => {
  const u = decodeURIComponent(String(url)), m = (opts.method || "GET").toUpperCase();
  const body = opts.body && typeof opts.body === "string" ? JSON.parse(opts.body) : undefined;
  if (u.includes("discord.com/api/v10")) {
    const path = u.split("/api/v10")[1];
    if (m !== "GET") calls.push({ m, path, body });
    const bad = W.fail(m, path); if (bad) return J({ message: "refused", code: 50013 }, bad);
    const one = path.match(/^\/guilds\/guild1\/members\/([^/?]+)(?:\/roles\/([^/]+))?$/);
    if (one) {
      const mm = W.members.find((x) => x.user.id === one[1]);
      if (!mm) return J({ message: "Unknown Member", code: 10007 }, 404);
      if (one[2]) { mm.roles = mm.roles.filter((r) => r !== one[2]); if (m === "PUT") mm.roles.push(one[2]); return new Response(null, { status: 204 }); }
      if (m === "PATCH") for (const k of ["roles", "communication_disabled_until"]) if (body && k in body) mm[k] = body[k];
      return J(mm);
    }
    if (path.startsWith(`/guilds/${G}/members?`)) return J(W.members);
    if (path === `/guilds/${G}/roles`) { if (m !== "POST") return J(W.roles); const r = { id: "made-" + (++W.made), position: 1, hoist: false, ...body }; W.roles.push(r); return J(r); }
    if (path.startsWith(`/guilds/${G}/roles/`)) { const r = W.roles.find((x) => x.id === path.split("/roles/")[1]); if (!r) return J({}, 404); Object.assign(r, body || {}); return J(r); }
    if (path === `/guilds/${G}/auto-moderation/rules`) { if (m !== "POST") return J(W.rules); const r = { id: "am-" + (++W.made), ...body }; W.rules.push(r); return J(r); }
    if (path.startsWith(`/guilds/${G}/auto-moderation/rules/`)) { const r = W.rules.find((x) => x.id === path.split("/rules/")[1]); Object.assign(r, body || {}); return J(r); }
    if (path === `/guilds/${G}/channels`) { if (m !== "POST") return J(W.chans); const c = { id: "chan-" + (++W.made), permission_overwrites: [], ...body }; W.chans.push(c); return J(c); }
    if (path === `/guilds/${G}`) return J({ id: G, name: "CGHL", features: [], verification_level: 4 });
    return J(m === "GET" ? [] : {});
  }
  if (!u.includes("/rest/v1/")) return J([]);
  const path = u.split("/rest/v1/")[1];
  const bad = W.fail(m, path); if (bad) return J({ message: "no" }, bad);
  if (path.startsWith("app_config")) {
    if (m === "POST") { W.cfg[body.key] = body.value; return new Response(null, { status: 201 }); }
    const eq = (path.match(/key=eq\.([^&]+)/) || [])[1], list = (path.match(/key=in\.\(([^)]*)\)/) || [])[1];
    return J((eq ? [eq] : (list || "").split(",")).filter((k) => k in W.cfg).map((key) => ({ key, value: W.cfg[key] })));
  }
  if (path.startsWith("rpc/season_club_ids")) return J(["T_BOS"]);
  if (path.startsWith("rpc/market_on")) return J(false);
  if (path.startsWith("rpc/discord_timeout_board")) return J(W.board || []);
  if (m === "GET" && path.startsWith("teams?")) return J([{ id: "T_BOS", code: "BOS", name: "Boston Bruins", discord_role_id: "r-club" }]);
  if (m === "GET" && path.startsWith("seasons?")) return J([{ id: "S2", number: 2, status: "active", registration_open: false, format: "basic" }]);
  if (m === "GET" && path.startsWith("discord_links?")) return J(W.links || []);
  if (m === "GET" && path.startsWith("profiles?select=id,in_guild")) return J((W.links || []).map((l) => ({ id: l.profile_id, in_guild: true, gamertag: l.gamertag })));
  return J(path.startsWith("rpc/") || m === "GET" ? [] : {});
};
const job = await import(new URL("../jobs/discord-sync.js", import.meta.url).pathname), I = job._internals;
const roles = await import(new URL("../shared/roles.mjs", import.meta.url).pathname);
/* two minutes between sweeps, as they really run (a second one sooner is skipped as a repeat, and would prove nothing) */
const sweep = async () => { calls = []; skew += 2 * MIN; const r = await job.runSweep({ budgetMs: 60_000 });
  if (!r.body || typeof r.body.elapsedMs !== "number") throw new Error("the sweep did not run to the end: " + JSON.stringify(r).slice(0, 300));
  return { status: r.status, sum: r.body, report: JSON.parse(W.cfg["rl_discord-sync_result"] || "null"), hand: (r.body.errors || []).filter((e) => e.handRoles || e.tagging || e.suspensionRole || e.cfgSave) }; };
const tagRules = () => W.rules.filter((x) => /tagging/i.test(x.name));
const roleNamed = (n) => W.roles.filter((r) => r.name.toLowerCase() === n.toLowerCase());
const who = (id) => W.members.find((m) => m.user.id === id);
const until = (id) => { const t = who(id).communication_disabled_until; return t ? Date.parse(t) : 0; };
const memberCalls = (id) => calls.filter((c) => c.path.includes(`/members/${id}`));
const kept = () => JSON.parse(W.cfg.discord_hand_roles_kept || "null");

console.log("# the roles");
{
  A("the keys are Tagging Disabled and Messaging Disabled", roles.TAGGING_DISABLED === "tagging disabled" && roles.MESSAGING_DISABLED === "messaging disabled");
  A("neither is a managed role, so the member passes and the bot's instant sync leave both alone",
    !roles.MANAGED_STATIC.some((n) => /^(tagging|messaging) disabled$/i.test(n)));
  A("the three roles the office gives by hand are declared once, each with its name and the key of its id",
    JSON.stringify(I.HAND_ROLES) === JSON.stringify([["tagging disabled", "Tagging Disabled", KEY_TAG], ["messaging disabled", "Messaging Disabled", KEY_SILENT], ["discord suspension", "Discord Suspension", KEY_SUSP]]));
  A("each is a label, born with no permissions whatever @everyone has", I.HAND_ROLES.every(([k, n]) => I.LABEL_ROLES.has(k) && I.rolePermissionsAtBirth(n, [{ id: G, permissions: String((1n << 40n) - 1n) }]) === "0"));
}

console.log("\n# the first sweep on the server as it stands");
{
  world({ ...TODAY(), members: [member("plain", ["r-player", "r-can"]), member("noTag", ["r-player", "r-tag"])] });
  const r = await sweep();
  A("the sweep runs to the end with no error about these roles", r.status === 200 && r.hand.length === 0, JSON.stringify(r.hand));
  const tag = W.roles.find((x) => x.id === "r-tag");
  A("the tagging role is renamed Tagging Disabled where it stands, same id", tag.name === "Tagging Disabled" && W.cfg[KEY_TAG] === "r-tag");
  A("...only its name is written", calls.filter((c) => c.path.endsWith("/roles/r-tag")).every((c) => JSON.stringify(c.body) === '{"name":"Tagging Disabled"}'));
  A("...no second tagging role is made, by either name", roleNamed("Tagging Disabled").length === 1 && roleNamed("Disabled Tagging").length === 0);
  A("...and whoever wore it still does", who("noTag").roles.includes("r-tag") && !who("noTag").roles.includes("r-can"));
  A("its AutoMod rule is renamed too, never built twice, and still blocks", tagRules().length === 1 && tagRules()[0].id === "am-tag" && tagRules()[0].name === "Tagging Disabled" && tagRules()[0].enabled === true, JSON.stringify(tagRules()));
  A("...with nothing but its name written", calls.filter((c) => c.path.endsWith("/rules/am-tag")).every((c) => JSON.stringify(c.body) === '{"name":"Tagging Disabled"}'), JSON.stringify(calls.filter((c) => c.path.endsWith("/rules/am-tag"))));
  const silent = roleNamed("Messaging Disabled");
  A("Messaging Disabled is made once: no permissions, not mentionable", silent.length === 1 && silent[0].permissions === "0" && silent[0].mentionable === false, JSON.stringify(silent));
  A("...and its id is put on file", W.cfg[KEY_SILENT] === silent[0].id);
  A("Can Tag stays, on everyone but the wearer", roleNamed("Can Tag").length === 1 && who("plain").roles.includes("r-can"));
  A("nobody is timed out", !calls.some((c) => c.body && "communication_disabled_until" in c.body));
  const r2 = await sweep();
  A("a second sweep renames nothing and makes nothing", r2.hand.length === 0 && !calls.some((c) => c.body && (c.body.name === "Tagging Disabled" || c.body.name === "Messaging Disabled")), JSON.stringify(calls.filter((c) => c.body && c.body.name)));
  tag.name = "No Pings";
  await sweep();
  A("a later rename by hand stands, and still builds nothing beside it", tag.name === "No Pings" && roleNamed("Tagging Disabled").length === 0 && tagRules().length === 1);
}

console.log("\n# a member who wears it cannot send a message, until it comes off by hand");
{
  world({ ...TODAY(), members: [member("d1", ["r-player", "r-club", "r-can"]), member("d2", ["r-can"]), member("d3", ["r-can"])] });
  W.links = [{ profile_id: "p1", gamertag: "d1", role: "member", discord_id: "d1", team_id: "T_BOS", season_over: false }];
  await sweep();
  const rid = W.cfg[KEY_SILENT];
  who("d1").roles.push(rid); who("d2").roles.push(rid);
  let r = await sweep();
  A("a rostered player and an account with no site link are both timed out for the longest Discord allows",
    ["d1", "d2"].every((d) => Math.abs(until(d) - (Date.now() + I.TIMEOUT_MAX_MS)) < MIN) && r.sum.timedOut === 2, JSON.stringify(W.members));
  A("...nobody else is", until("d3") === 0);
  A("...the sweep never takes the role off, and says how many it holds", who("d1").roles.includes(rid) && r.report.suspensionHeld === 2 && r.report.handRoles["Messaging Disabled"] === 2, JSON.stringify(r.report.handRoles));
  await sweep();
  A("nothing is written again while the timeout has weeks left", memberCalls("d1").length === 0 && memberCalls("d2").length === 0);
  skew += 8 * DAY; r = await sweep();
  A("it is renewed for as long as the role is worn", Math.abs(until("d1") - (Date.now() + I.TIMEOUT_MAX_MS)) < MIN);

  who("d1").roles.push("r-susp");
  await sweep();
  who("d1").roles = who("d1").roles.filter((x) => x !== rid);
  await sweep();
  A("wearing Discord Suspension too, taking Messaging Disabled off leaves them silenced", until("d1") > Date.now());
  who("d1").roles = [...who("d1").roles.filter((x) => x !== "r-susp"), rid];
  await sweep();
  A("...and the other way round", until("d1") > Date.now());
  who("d1").roles = who("d1").roles.filter((x) => x !== rid);
  r = await sweep();
  A("with the role off they may post again on the next sweep", who("d1").communication_disabled_until === null && r.report.suspensionHeld === 1);
  A("...while the other wearer stays silenced", until("d2") > Date.now());
}

console.log("\n# leaving the server and coming back sheds none of them");
{
  world({ ...TODAY(), members: [member("d1", ["r-can"]), member("d2", ["r-tag"]), member("d3", ["r-can", "r-susp"])] });
  await sweep();
  const rid = W.cfg[KEY_SILENT];
  who("d1").roles.push(rid);
  await sweep();
  const gone = copy(W.members);
  W.members = []; W.members.push(member("d4", ["r-can"]));
  await sweep();
  A("while they are away they stay on file", !!kept()["messaging disabled"].d1 && !!kept()["tagging disabled"].d2 && !!kept()["discord suspension"].d3, JSON.stringify(kept()));
  /* Discord takes every role off a member who leaves and keeps their timeout */
  for (const g of gone) W.members.push({ ...member(g.user.id, [], ago(MIN)), communication_disabled_until: g.communication_disabled_until });
  let r = await sweep();
  A("back inside the ten-minute join wait: no role yet, and the timeout is left exactly as it was",
    ["d1", "d2", "d3"].every((d) => who(d).roles.length === 0) && until("d1") === Date.parse(gone[0].communication_disabled_until) && until("d3") > Date.now() && memberCalls("d1").length === 0, JSON.stringify(W.members));
  skew += 15 * MIN;
  r = await sweep();
  A("past it, each gets their role back", who("d1").roles.includes(rid) && who("d2").roles.includes("r-tag") && who("d3").roles.includes("r-susp") && r.report.handRolesPutBack === 3, JSON.stringify(W.members));
  A("...the one who may not tag never gets Can Tag in between", !who("d2").roles.includes("r-can") && !calls.some((c) => c.path === `/guilds/${G}/members/d2/roles/r-can`));
  A("...and the silenced ones are still silenced", until("d1") > Date.now() && until("d3") > Date.now());
  await sweep();
  A("once", !calls.some((c) => c.m === "PUT" && /\/roles\/(r-tag|r-susp|made)/.test(c.path)));
  for (const d of ["d1", "d2", "d3"]) who(d).roles = who(d).roles.filter((x) => ![rid, "r-tag", "r-susp"].includes(x));
  r = await sweep();
  A("taken off by hand after all that, a role stays off and the timeout ends", who("d1").communication_disabled_until === null && who("d3").communication_disabled_until === null
    && who("d2").roles.includes("r-can") && !r.report.handRolesPutBack && Object.values(r.report.handRoles).every((n) => n === 0), JSON.stringify(W.members));
}

console.log("\n# a suspension the sweep dressed is not a hand role");
{
  world({ ...TODAY(), members: [member("d1", ["r-can"])] });
  W.links = [{ profile_id: "p1", gamertag: "d1", role: "member", discord_id: "d1", team_id: null, season_over: false }];
  W.board = [{ profile_id: "p1", ends_at: null }];
  await sweep(); await sweep();
  A("the suspended member wears it and is not on file as a hand wearer", who("d1").roles.includes("r-susp") && !("d1" in kept()["discord suspension"]), JSON.stringify(kept()));
  W.members = []; W.board = [];
  W.members.push(member("d4", ["r-can"]));
  await sweep();
  W.members.push({ ...member("d1", [], ago(20 * MIN)), communication_disabled_until: new Date(Date.now() + 9 * DAY).toISOString() });
  await sweep();
  A("served while they were away: they come back without it, free to post", !who("d1").roles.includes("r-susp") && who("d1").communication_disabled_until === null, JSON.stringify(who("d1")));
}

console.log("\n# a role that cannot be put back, and a tick that cannot tell who wears what");
{
  world({ ...TODAY(), members: [member("d1", ["r-can"])] });
  await sweep();
  const rid = W.cfg[KEY_SILENT];
  who("d1").roles.push(rid); await sweep();
  const t = who("d1").communication_disabled_until;
  W.members = [{ ...member("d1", [], ago(20 * MIN)), communication_disabled_until: t }];
  W.fail = (m, p) => (m === "PUT" && p.endsWith(`/roles/${rid}`) ? 403 : 0);
  let r = await sweep();
  A("Discord refuses the role: it is said, and the member stays silenced", r.hand.some((e) => /Messaging Disabled did not go back/.test(e.handRoles || "")) && who("d1").communication_disabled_until === t, JSON.stringify(r.hand));
  W.fail = (m, p) => (m === "GET" && p.includes("discord_hand_roles_kept") ? 400 : 0);
  r = await sweep();
  A("the wearers on file do not read: it is said, no role moves and nobody is let go",
    r.hand.some((e) => /could not be used/.test(e.handRoles || "")) && who("d1").communication_disabled_until === t && !who("d1").roles.includes(rid) && r.report.suspensionHeld === null, JSON.stringify(r.hand));
  W.cfg.discord_hand_roles_kept = "not json"; W.fail = () => 0;
  r = await sweep();
  A("...nor when what is on file is broken, and the sweep still finishes", r.status === 200 && r.hand.length > 0 && who("d1").communication_disabled_until === t && W.cfg.discord_hand_roles_kept === "not json");
  W.cfg.discord_hand_roles_kept = JSON.stringify({ "messaging disabled": { d1: ago(90 * DAY) } });
  r = await sweep();
  A("...and the next good tick puts it right", who("d1").roles.includes(rid) && r.hand.length === 0, JSON.stringify(r.hand));
}

console.log("\n# each of the three is found by the id on file, else its one name, and never guessed at");
for (const [logical, name, key] of I.HAND_ROLES) {
  const others = I.HAND_ROLES.filter((h) => h[1] !== name);
  const set = (list, cfg = {}) => world({ members: [member("d1", ["r-can"])], rules: [ruleNamed("Tagging Disabled")],
    roles: [{ id: "r-can", name: "Can Tag", permissions: "0", position: 1 }, ...others.map(([, n], i) => ({ id: "o" + i, name: n, permissions: "0", position: 1 })), ...list],
    cfg: { ...Object.fromEntries(others.map(([, , k], i) => [k, "o" + i])), ...cfg } });
  const role = (id, n = name) => ({ id, name: n, permissions: "0", position: 1 });
  set([]); let r = await sweep();
  A(`${name}: made when no role has the name, id on file`, roleNamed(name).length === 1 && W.cfg[key] === roleNamed(name)[0].id && r.hand.length === 0, JSON.stringify(r.hand));
  set([role("x")]); await sweep();
  A(`${name}: the one role of that name is adopted`, roleNamed(name).length === 1 && W.cfg[key] === "x");
  set([role("x", "Renamed By Hand")], { [key]: "x" }); await sweep();
  A(`${name}: the id on file follows a rename by hand`, roleNamed(name).length === 0 && W.cfg[key] === "x");
  set([role("x"), role("y")]); r = await sweep();
  A(`${name}: two of that name and none on file is an error, and a third is not made`, roleNamed(name).length === 2 && !W.cfg[key] && r.hand.some((e) => (e.handRoles || "").includes(`2 roles are named ${name}`)), JSON.stringify(r.hand));
  set([role("x", "Renamed By Hand")], { [key]: "x" });
  W.fail = (m, p) => (m === "GET" && p.startsWith("app_config?key=in.") && p.includes(key) ? 400 : 0);
  r = await sweep();
  A(`${name}: ids that did not read make nothing and overwrite nothing`, roleNamed(name).length === 0 && W.cfg[key] === "x" && r.hand.some((e) => /ids of the hand-given roles did not read/.test(e.handRoles || "")), JSON.stringify(r.hand));
}

console.log("\n# suspensionHolds");
{
  const byId = new Map([["d1", member("d1", ["r-md"])], ["d2", member("d2", ["r-ds"])], ["d3", member("d3", ["r-md", "r-ds"])], ["d4", member("d4")]]);
  const o = { memberById: byId, memberListOk: true, links: [{ profile_id: "p1", discord_id: "d1" }], roleId: { "discord suspension": "r-ds", "messaging disabled": "r-md" }, suspensionGiven: { byAccount: { d2: { pid: "p2" }, d3: { pid: "p3" } } } };
  const h = I.suspensionHolds(o);
  A("a wearer of Messaging Disabled is held, the sweep's own suspension or not", h.get("p1") === "d1" && h.get("did:d3") === "d3" && h.size === 2, JSON.stringify([...h]));
  A("unknown without either role's id, so nobody is let go", I.suspensionHolds({ ...o, roleId: { "discord suspension": "r-ds" } }) === null && I.suspensionHolds({ ...o, roleId: { "messaging disabled": "r-md" } }) === null);
}

console.log("\n# Rule 1.3 (rendered), the Season 2 copy and the changelog");
{
  const ctx = { window: {} }; ctx.CG = {}; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
  vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
  const book = ctx.CG.rulebookForFormat(ctx.CG.CONTENT.rulebook, "basic");
  const text = book.chapters.filter((c) => !c.shelved).flatMap((c) => c.sections);
  const r13 = text.find((s) => s.id === "1.3").paragraphs.join(" ");
  const NEW = ["The next step is the Messaging Disabled role, which the league office may also assign to any member. A member who holds it is placed in a timeout for as long as they hold it, and so may not send a message, add a reaction or join a voice channel anywhere in the server, though they may still read every channel open to them. The league office assigns and removes both roles by hand.",
    "Leaving the server ends none of these three (3) roles: a member who returns is given the role again, unless the suspension it came from has been served or lifted."];
  A("Rule 1.3 names Tagging Disabled, then Messaging Disabled as the next step", r13.includes("The league office may assign a member the Tagging Disabled role.") && r13.includes(NEW[0]));
  A("...and says leaving the server ends none of them", r13.includes(NEW[1]));
  A("no rule keeps the old name", !text.some((s) => JSON.stringify(s).includes("Disabled Tagging")));
  A("the new text keeps the house register", NEW.every((t) => !/[—–;]| - /.test(t) && !/\b(he|his|him|she|her)\b/i.test(t)));
  const s2 = R("src/s2/js/rulebook.js");
  A("the Season 2 site's rulebook carries the same text", NEW.every((t) => s2.includes(t)));
  const e = ctx.CG.CONTENT.rulebook.changelog.find((c) => c.version === "6.22"), j = JSON.stringify(e || {});
  A("6.22 has its entry, in the house style", !!e && /Messaging Disabled/.test(j) && /Tagging Disabled/.test(j) && /Rule 1\.3/.test(j) && !/[—–;]| - /.test(j), j.slice(0, 200));
}
console.log(ok ? "\nall passed" : "\nFAILED");
process.exit(ok ? 0 : 1);
