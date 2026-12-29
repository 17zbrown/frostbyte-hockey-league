// v5.98: the Discord Suspension role. Commissioner, 2026-12-20: "create a "Discord Suspension" role for players suspended
// for discord related issues like slurs or vulgar language that does not allow them to send messages in any league discord
// channel." Run: node tools/discord-suspension-role-v598.test.mjs
//
// What it pins: the role is adopted by its stored id (a hand rename is followed) or its one name, never guessed between two
// and never built twice, and it is a label that grants and denies nothing (a role cannot silence anyone: another role's
// allow in a club room beats its deny). The sweep's own pass (syncSuspensionRole) gives it to every member serving a
// Discord-conduct suspension (discord_timeout_board) and takes it back when the suspension is served or lifted, writing what
// it gave BEFORE giving it, one role at a time, keeping the census in step; a role the office gave by hand is never taken
// back by code. Whoever wears it is held in the Discord timeout (syncTimeouts): a hand wearer with no end, under their
// member's key or "did:<account>", kept through a tick that cannot read who wears it, and handed between keys instead of
// cleared and set again. Rules 7.7 and 1.3 say so. Every behavior is RUN against a stubbed transport: nothing leaves this
// process.
// v6.22: how the role is found, made and kept on file is one loop for the three roles the office gives by hand; its pins
// below read that loop, and tools/messaging-disabled-v622.test.mjs runs whole sweeps through each case for each role.
process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";
process.env.DISCORD_GUILD_ID ||= "guild1";

import fs from "node:fs";
import vm from "node:vm";

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x !== undefined && !p ? "  : " + x : ""}`); };
const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
const DAY = 864e5;

/* ---------------- the stubbed network ---------------- */
let calls = [], saveStatus = 204;
const refuse = new Set(), gone = new Set();
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url), m = (opts.method || "GET").toUpperCase();
  const body = opts.body ? JSON.parse(opts.body) : null;
  if (u.includes("/rest/v1/app_config") && m === "POST") {
    let value; try { value = JSON.parse(body.value); } catch (e) { value = body.value; }
    calls.push({ kind: "save", key: body.key, value });
    return new Response(saveStatus === 204 ? null : "boom", { status: saveStatus });
  }
  if (!u.includes("discord.com/api")) return J([]);
  const path = u.split("/api/v10")[1];
  const who = (path.match(/\/members\/([^/]+)/) || [])[1];
  const timeout = m === "PATCH" && /\/members\/[^/]+$/.test(path);
  calls.push({ kind: timeout ? "timeout" : "role", m, path, who, until: timeout ? body.communication_disabled_until : undefined, body });
  if (who && gone.has(who)) return J({ message: "Unknown Member", code: 10007 }, 404);
  if (who && refuse.has(who)) return J({ message: "Missing Permissions", code: 50013 }, 403);
  if (m === "PUT" || m === "DELETE") return new Response(null, { status: 204 });
  return J({});
};
const R = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const roles = await import(new URL("../shared/roles.mjs", import.meta.url).pathname);
const I = (await import(new URL("../jobs/discord-sync.js", import.meta.url).pathname))._internals;
const sync = R("jobs/discord-sync.js");
const FULL = (1n << 40n) - 1n;

const OLD = "2026-01-01T00:00:00.000Z";
const RID = "r-ds", ROLE = { "discord suspension": RID, "messaging disabled": "r-md" };   /* v6.22: a sweep knows both or lets nobody go */
const suspensionRoleId = (rs, stored) => roles.storedRoleId(rs, stored, roles.DISCORD_SUSPENSION), taggingRoleId = (rs, stored) => roles.storedRoleId(rs, stored, roles.TAGGING_DISABLED);
const mem = (id, roleIds = [], { joined = OLD, pending = false, cur = 0 } = {}) =>
  [id, { user: { id }, roles: roleIds, joined_at: joined, pending, communication_disabled_until: cur ? new Date(cur).toISOString() : null }];
const roleCalls = () => calls.filter((c) => c.kind === "role");
const saves = () => calls.filter((c) => c.kind === "save");
const near = (iso, t) => !!iso && Math.abs(Date.parse(iso) - t) < 5000;
const links3 = [{ profile_id: "p1", discord_id: "d1" }, { profile_id: "p2", discord_id: "d2" }, { profile_id: "p3", discord_id: "d3" }];
const G0 = () => ({ v: 1, byAccount: {} });
async function pass({ board, given, members, links = links3, inputsOk = true, listOk = true, roleId = ROLE }) {
  calls = [];
  const sum = { errors: [] }, memberById = new Map(members);
  await I.syncSuspensionRole({ links, memberById, memberListOk: listOk, inputsOk, roleId, timeoutUntil: board, suspensionGiven: given }, sum);
  return { sum, memberById, given };
}

console.log("# the role");
{
  A("its key is discord suspension", roles.DISCORD_SUSPENSION === "discord suspension");
  A("it is not a managed role, so the linked pass, the unlinked pass and the bot's instant sync leave it alone",
    !roles.MANAGED_STATIC.map((n) => n.toLowerCase()).includes("discord suspension"));
  const rs = [{ id: "ds", name: "Discord Suspension" }, { id: "dt", name: "Tagging Disabled" }];
  A("with nothing on file it is the one role of that name", suspensionRoleId(rs, null) === "ds");
  A("a hand rename is followed through the stored id", suspensionRoleId([{ id: "ds", name: "Muted" }], "ds") === "ds");
  A("the stored id wins over a second role of that name", suspensionRoleId([{ id: "ds", name: "Muted" }, { id: "ds2", name: "Discord Suspension" }], "ds") === "ds");
  A("two of that name and nothing on file is none, never a guess",
    suspensionRoleId([{ id: "a", name: "Discord Suspension" }, { id: "b", name: "discord suspension" }], null) === null);
  A("a stored id that is gone falls back to the name", suspensionRoleId(rs, "gone") === "ds");
  A("Tagging Disabled is still found the same way (one rule, storedRoleId)",
    taggingRoleId(rs, null) === "dt" && taggingRoleId([{ id: "dt", name: "No Pings" }], "dt") === "dt"
    && taggingRoleId([{ id: "a", name: "Tagging Disabled" }, { id: "b", name: "tagging disabled" }], null) === null);
  A("the keys on file are named", I.SUSP_ROLE_KEY === "discord_suspension_role_id" && I.SUSP_GIVEN_KEY === "discord_suspension_roles_given");
}

console.log("\n# a label that grants and denies nothing, a renamed one included");
{
  const env = [{ id: "guild1", permissions: String(FULL) }];
  A("it is a label", I.LABEL_ROLES.has("discord suspension"));
  A("it is born with no permissions", I.rolePermissionsAtBirth("Discord Suspension", env) === "0");
  calls = [];
  await I.enforcePostingPolicy([{ id: RID, name: "Muted Members", permissions: String(FULL) }], [], { errors: [] }, { "discord suspension": RID });
  const c = calls.find((x) => x.m === "PATCH" && x.path.endsWith("/roles/" + RID));
  A("every sweep sets it back to nothing, matched by its stored id after a rename", !!c && c.body.permissions === "0", JSON.stringify(c && c.body));
  calls = [];
  await I.enforcePostingPolicy([{ id: RID, name: "Discord Suspension", permissions: "0" }], [], { errors: [] }, {});
  A("a role already at nothing needs no write", calls.length === 0);
}

console.log("\n# the sweep creates it once, through the one creation loop, and keeps its id on file");
{
  const iPush = sync.indexOf("else ENSURE_ROLES.push([name, false]);");
  A("it is made only when no role carries the name and the stored id read",
    /if \(handIdErr\) sum\.errors\.push\(\{ handRoles: "the stored ids of the hand-given roles did not read[^\n]+\n\s+else for \(const \[logical, name, key\] of HAND_ROLES\) \{\n[^\n]+\n\s+if \(!roleId\[logical\] && named\.length > 1\) sum\.errors\.push\(\{ handRoles: [^\n]+\n\s+else ENSURE_ROLES\.push\(\[name, false\]\);\n/.test(sync)
    && I.HAND_ROLES.some((h) => h.join() === "discord suspension,Discord Suspension,discord_suspension_role_id"));
  A("...pushed after Tagging Disabled and before the committee roles and the creation loop",
    iPush > 0 && I.HAND_ROLES.findIndex((h) => h[1] === "Discord Suspension") > I.HAND_ROLES.findIndex((h) => h[1] === "Tagging Disabled")
    && iPush < sync.indexOf("if (committeesOn === true) for (const c of committees) ENSURE_ROLES.push(")
    && iPush < sync.indexOf("for (const [name, mentionable] of ENSURE_ROLES)"));
  A("...and never by a POST of its own", !/name: "Discord Suspension"/.test(sync));
  A("its stored id is read with a checked read, never sbCfgMany (which answers a failed read with nothing on file)",
    /for \(const r of await sbGet\(`app_config\?key=in\.\(\$\{HAND_ROLES\.map\(\(\[, , key\]\) => key\)\.join\(","\)\}\)&select=key,value`\)\) handIds\[r\.key\] = /.test(sync) && !/sbCfgMany\(\[(SUSP|TAG|SILENT)_ROLE_KEY\]\)/.test(sync)
    && /const rid = storedRoleId\(guildRoles, handIds\[key\], logical\);\n\s+if \(rid\) roleId\[logical\] = rid; else delete roleId\[logical\];/.test(sync));
  A("...and written with a checked write when it changes",
    /if \(!handIdErr\) for \(const \[logical, , key\] of HAND_ROLES\) \{\n\s+if \(roleId\[logical\] && roleId\[logical\] !== handIds\[key\]\) await sbUpsertCfg\(key, roleId\[logical\]\)\.catch\(cfgNotSaved\(sum, key\)\);/.test(sync)
    && /async function sbUpsertCfg\(key, value\) \{[\s\S]{0,260}?if \(!r\.ok\) throw new Error/.test(sync));
  A("it is never mentionable and never hoisted", /\["Discord Suspension", false, false\],/.test(sync));
}

console.log("\n# readSuspensionGiven");
{
  A("nothing on file is an empty ledger", JSON.stringify(I.readSuspensionGiven(null)) === JSON.stringify(G0()) && JSON.stringify(I.readSuspensionGiven("")) === JSON.stringify(G0()));
  const g = { v: 1, byAccount: { d1: { pid: "p1", at: OLD } } };
  A("a v1 ledger reads back as it is", JSON.stringify(I.readSuspensionGiven(JSON.stringify(g))) === JSON.stringify(g));
  let threw = false; try { I.readSuspensionGiven(JSON.stringify({ d1: "x" })); } catch (e) { threw = /is not a v1 ledger/.test(e.message); }
  A("any other shape throws, so the pass stops instead of starting over empty", threw);
}

console.log("\n# syncSuspensionRole: given to every member serving a Discord-conduct suspension");
{
  const board = new Map([["p1", I.TIMEOUT_OPEN], ["p2", new Date(Date.now() + 3 * DAY).toISOString()]]);
  const r = await pass({ board, given: G0(), members: [mem("d1"), mem("d2", [RID]), mem("d3")] });
  const rc = roleCalls();
  A("the suspended member without it gets it, one role at a time", rc.length === 1 && rc[0].m === "PUT" && rc[0].path === `/guilds/guild1/members/d1/roles/${RID}`, JSON.stringify(rc.map((c) => c.m + " " + c.path)));
  A("the ledger is saved first, and holds the account it is about to dress", calls[0].kind === "save" && calls[0].key === "discord_suspension_roles_given"
    && calls[0].value.byAccount.d1 && calls[0].value.byAccount.d1.pid === "p1" && calls[1].kind === "role", JSON.stringify(calls.map((c) => c.kind)));
  A("a member already wearing it (by hand) is left as they are and not written down as the sweep's", !r.given.byAccount.d2 && !rc.some((c) => c.who === "d2"));
  A("nobody off the board is touched", !calls.some((c) => c.who === "d3"));
  A("the census is kept in step, so the member passes after it keep the role", r.memberById.get("d1").roles.includes(RID));
  A("the run counts it", r.sum.suspensionRoleGiven === 1 && r.sum.errors.length === 0, JSON.stringify(r.sum));

  const r2 = await pass({ board: new Map(), given: r.given, members: [mem("d1", [RID]), mem("d2", [RID]), mem("d3")] });
  const rc2 = roleCalls();
  A("served or lifted: the role the sweep gave comes off", rc2.length === 1 && rc2[0].m === "DELETE" && rc2[0].path === `/guilds/guild1/members/d1/roles/${RID}`, JSON.stringify(rc2.map((c) => c.m + " " + c.path)));
  A("...the role given by hand stays", !rc2.some((c) => c.who === "d2"));
  A("...the ledger forgets it and is saved", !r2.given.byAccount.d1 && saves().length === 1 && JSON.stringify(saves()[0].value.byAccount) === "{}");
  A("...the census follows, and the run counts it", !r2.memberById.get("d1").roles.includes(RID) && r2.sum.suspensionRoleTaken === 1);
}

console.log("\n# a refused save, a refused role, a member who left, an account switch, the join wait");
{
  const board = new Map([["p1", I.TIMEOUT_OPEN]]);
  saveStatus = 503;
  let r = await pass({ board, given: G0(), members: [mem("d1")] });
  A("a refused ledger save gives no role, keeps no unrecorded entry, and says so",
    roleCalls().length === 0 && !r.given.byAccount.d1 && r.sum.errors.some((e) => /503/.test(e.suspensionRoleLedger || "")), JSON.stringify(r.sum.errors));
  saveStatus = 204;
  refuse.add("d1");
  r = await pass({ board, given: G0(), members: [mem("d1")] });
  A("a role Discord refuses is said, and its entry stands (taken back if the suspension ends first)",
    r.sum.errors.some((e) => /was not given/.test(e.suspensionRole || "")) && !!r.given.byAccount.d1 && !r.sum.suspensionRoleGiven);
  refuse.delete("d1");
  gone.add("d1");
  r = await pass({ board, given: G0(), members: [mem("d1")] });
  A("a member who left mid-sweep (404) is not counted; the entry waits", !r.sum.suspensionRoleGiven && !!r.given.byAccount.d1 && r.sum.errors.length === 0);
  gone.delete("d1");
  r = await pass({ board, given: { v: 1, byAccount: { d1: { pid: "p1", at: OLD } } }, members: [] });
  A("out of the server while serving: nothing is asked and the entry stays", calls.length === 0 && !!r.given.byAccount.d1);
  r = await pass({ board: new Map(), given: r.given, members: [] });
  A("...and once served, an account out of the server is dropped with no call (Discord took its roles when it left)",
    roleCalls().length === 0 && !r.given.byAccount.d1 && saves().length === 1);
  r = await pass({ board, given: { v: 1, byAccount: { dOld: { pid: "p1", at: OLD } } }, members: [mem("dOld", [RID]), mem("dNew")], links: [{ profile_id: "p1", discord_id: "dNew" }] });
  const rc = roleCalls();
  A("an account switch moves the role to the account linked now", rc.some((c) => c.m === "PUT" && c.who === "dNew") && rc.some((c) => c.m === "DELETE" && c.who === "dOld")
    && !!r.given.byAccount.dNew && !r.given.byAccount.dOld, JSON.stringify(rc.map((c) => c.m + " " + c.who)));
  r = await pass({ board, given: G0(), members: [mem("d1", [], { pending: true })] });
  A("a member inside the join wait gets it once past it (the timeout already silences them)", calls.length === 0 && !r.given.byAccount.d1);
}

console.log("\n# nothing moves on a tick that cannot see the whole picture");
{
  const board = new Map([["p1", I.TIMEOUT_OPEN]]), given = { v: 1, byAccount: { d9: { pid: "p9", at: OLD } } };
  const members = [mem("d1"), mem("d9", [RID])];
  for (const [label, o] of [["league inputs failed", { inputsOk: false }], ["no whole census", { listOk: false }], ["no board", { board: null }], ["no ledger", { given: null }]]) {
    const r = await pass({ board, given: JSON.parse(JSON.stringify(given)), members, ...o });
    A(`${label}: no role call and no save`, calls.length === 0 && r.sum.errors.length === 0, JSON.stringify(calls));
  }
  const r = await pass({ board, given: JSON.parse(JSON.stringify(given)), members, roleId: {} });
  A("no role id: no call, and it is said", calls.length === 0 && r.sum.errors.some((e) => /Discord Suspension role is missing/.test(e.suspensionRole || "")));
}

console.log("\n# suspensionHolds: who wears it without the sweep having given it");
{
  const given = { v: 1, byAccount: { d1: { pid: "p1", at: OLD } } };
  const memberById = new Map([mem("d1", [RID]), mem("d2", [RID, "r-x"]), mem("d9", [RID]), mem("d3", ["r-x"])]);
  const h = I.suspensionHolds({ memberById, memberListOk: true, roleId: ROLE, links: links3, suspensionGiven: given });
  A("a hand wearer with a linked account is keyed by their member", h.get("p2") === "d2");
  A("...one without, by their account", h.get("did:d9") === "d9");
  A("...the sweep's own wearer follows the board instead, and a member without the role is not held", !h.has("p1") && !h.has("p3") && h.size === 2, JSON.stringify([...h]));
  A("unknown (null) without a whole census, a role id or the ledger",
    I.suspensionHolds({ memberById, memberListOk: false, roleId: ROLE, links: links3, suspensionGiven: given }) === null
    && I.suspensionHolds({ memberById, memberListOk: true, roleId: {}, links: links3, suspensionGiven: given }) === null
    && I.suspensionHolds({ memberById, memberListOk: true, roleId: ROLE, links: links3, suspensionGiven: null }) === null);
}

/* ---------------- the timeout ---------------- */
async function tick({ board = new Map(), ledger = { v: 2, byProfile: {} }, members, links = links3, held, listOk = true }) {
  calls = [];
  const sum = { errors: [] };
  await I.syncTimeouts({ links, memberById: new Map(members), memberListOk: listOk, timeoutUntil: board, timeoutLedger: ledger, suspensionHeld: held }, sum);
  return { L: ledger, sum, patches: calls.filter((c) => c.kind === "timeout") };
}
console.log("\n# whoever wears it is held in the Discord timeout");
{
  const now = Date.now();
  let r = await tick({ members: [mem("d9", [RID])], held: new Map([["did:d9", "d9"]]) });
  A("a hand wearer with no linked account is timed out with no end (the longest Discord allows, renewed)",
    r.patches.length === 1 && r.patches[0].who === "d9" && near(r.patches[0].until, now + I.TIMEOUT_MAX_MS), JSON.stringify(r.patches));
  const e9 = r.L.byProfile["did:d9"] && r.L.byProfile["did:d9"].d9;
  A("...recorded under their account's key, marked as a hand role's, before the call", !!e9 && e9.role === true && e9.prior === null && calls[0].kind === "save" && calls[1].kind === "timeout");
  const end = new Date(now + 3 * DAY).toISOString();
  r = await tick({ board: new Map([["p2", end]]), members: [mem("d2", [RID])], held: new Map([["p2", "d2"]]) });
  A("a hand role outlasts the board: a member serving three more days is held with no end", r.patches.length === 1 && near(r.patches[0].until, now + I.TIMEOUT_MAX_MS) && r.L.byProfile.p2.d2.role === true);
  r = await tick({ board: new Map([["p2", end]]), ledger: r.L, members: [mem("d2", [], { cur: Date.parse(r.L.byProfile.p2.d2.until) })], held: new Map() });
  A("the hand role comes off while the suspension still runs: no call, the timeout stays for the suspension, the mark goes",
    r.patches.length === 0 && !!r.L.byProfile.p2.d2 && !r.L.byProfile.p2.d2.role && r.sum.errors.length === 0, JSON.stringify(r.L.byProfile));
  const mine = now + 20 * DAY, iso = new Date(mine).toISOString();
  const ledger = () => ({ v: 2, byProfile: { "did:d9": { d9: { until: iso, prior: null, role: true } } } });
  r = await tick({ ledger: ledger(), members: [mem("d9", [], { cur: mine })], held: new Map() });
  A("the role comes off by hand: the timeout this sync set is cleared", r.patches.length === 1 && r.patches[0].until === null && !r.L.byProfile["did:d9"] && r.sum.timeoutCleared === 1);
  r = await tick({ ledger: ledger(), members: [mem("d9", [RID], { cur: mine })], held: null });
  A("a tick that cannot read who wears it lets no hand hold go", r.patches.length === 0 && !!r.L.byProfile["did:d9"].d9 && r.sum.errors.length === 0);
  r = await tick({ ledger: { v: 2, byProfile: { p1: { d1: { until: iso, prior: null } } } }, members: [mem("d1", [], { cur: mine })], held: null });
  A("...while a served suspension's timeout is still cleared on such a tick", r.patches.length === 1 && r.patches[0].until === null);
}

console.log("\n# a timeout passing between keys is handed over, never cleared and set again");
{
  const now = Date.now(), fresh = now + 25 * DAY;
  let r = await tick({ ledger: { v: 2, byProfile: { "did:d9": { d9: { until: new Date(fresh).toISOString(), prior: null, role: true } } } },
    members: [mem("d9", [RID], { cur: fresh })], links: [{ profile_id: "p9", discord_id: "d9" }], held: new Map([["p9", "d9"]]) });
  A("a hand wearer who links an account: no call at all, and the entry moves to their member",
    r.patches.length === 0 && !r.L.byProfile["did:d9"] && r.L.byProfile.p9 && r.L.byProfile.p9.d9.until === new Date(fresh).toISOString() && r.L.byProfile.p9.d9.role === true,
    JSON.stringify(r.L.byProfile));
  const dueA = now + 10 * DAY, mod = new Date(now + 40 * DAY).toISOString();
  r = await tick({ ledger: { v: 2, byProfile: { "did:d9": { d9: { until: new Date(dueA).toISOString(), prior: mod, role: true } } } },
    members: [mem("d9", [RID], { cur: dueA })], links: [{ profile_id: "p9", discord_id: "d9" }], held: new Map([["p9", "d9"]]) });
  const e = r.L.byProfile.p9 && r.L.byProfile.p9.d9;
  A("...when a renewal is due, the new key renews it once and keeps the moderator's timeout, not the job's own, as the one to put back",
    r.patches.length === 1 && !!e && e.prior === mod && near(e.until, now + I.TIMEOUT_MAX_MS) && !r.L.byProfile["did:d9"], JSON.stringify(r.L.byProfile));
  const later = new Date(fresh + DAY).toISOString();
  r = await tick({ board: new Map([["p1", I.TIMEOUT_OPEN]]),
    ledger: { v: 2, byProfile: { p1: { dOld: { until: new Date(fresh).toISOString(), prior: null } }, "did:dOld": { dOld: { until: later, prior: null, role: true } } } },
    members: [mem("dOld", [], { cur: Date.parse(later) }), mem("dNew", [], { cur: fresh })], links: [{ profile_id: "p1", discord_id: "dNew" }],
    held: new Map() });
  A("an old account still on a serving member's books passes to that member when its hand role comes off, keeping the later end",
    !r.patches.some((p) => p.who === "dOld") && !r.L.byProfile["did:dOld"] && r.L.byProfile.p1.dOld.until === later && !r.L.byProfile.p1.dOld.role, JSON.stringify(r.L.byProfile));
  const due = now + 10 * DAY;
  r = await tick({ board: new Map([["p1", I.TIMEOUT_OPEN]]), ledger: { v: 2, byProfile: { p1: { dOld: { until: new Date(due).toISOString(), prior: null } } } },
    members: [mem("dOld", [RID], { cur: due })], links: [{ profile_id: "p1", discord_id: "dNew" }], held: new Map([["did:dOld", "dOld"]]) });
  A("a member's old account held by hand as well is renewed once a tick, and the hand key keeps no entry of its own",
    r.patches.length === 1 && r.patches[0].who === "dOld" && !r.L.byProfile["did:dOld"] && near(r.L.byProfile.p1.dOld.until, now + I.TIMEOUT_MAX_MS), JSON.stringify(r.patches));
}

console.log("\n# wiring and the run report");
{
  const iT = sync.indexOf("await syncTimeouts(ctx, sum)"), iS = sync.indexOf("await syncSuspensionRole(ctx, sum)"), iL = sync.indexOf("await syncLinkedMembers(ctx, sum, outOfTime)");
  A("the pass runs after the timeout pass and before the member passes, and says if it throws",
    iT > 0 && iS > iT && iS < iL && /try \{ await syncSuspensionRole\(ctx, sum\); \}\n  catch \(e\) \{ sum\.errors\.push\(\{ suspensionRole: /.test(sync));
  A("its ledger is read with a checked read before the passes, and the holds come from the census",
    /const row = \(await sbGet\(`app_config\?key=eq\.\$\{SUSP_GIVEN_KEY\}&select=value`\)\)\[0\];\n\s+suspensionGiven = readSuspensionGiven\(row && row\.value\);/.test(sync)
    && /await keepHandRoles\(\{ memberById, memberListOk, inputsOk, roleId, suspensionGiven \}, sum\);\n\s+suspensionHeld = suspensionHolds\(\{ memberById, memberListOk, roleId, links, suspensionGiven \}\);/.test(sync)
    && /timeoutUntil, timeoutLedger, suspensionGiven, suspensionHeld \};/.test(sync));
  A("the pass is gated like every role the sweep moves", /async function syncSuspensionRole\(ctx, sum\) \{\n[^\n]+\n[^\n]+\n\s+if \(!\(inputsOk && memberListOk\)\) return;/.test(sync));
  const report = sync.slice(sync.indexOf('key: "rl_discord-sync_result"'), sync.indexOf("errCount: sum.errors.length"));
  for (const f of ["suspensionRole", "suspensionRoleGiven", "suspensionRoleTaken", "suspensionHeld"]) A(`the run report carries ${f}`, report.includes(f + ":"));
  const pass0 = sync.slice(sync.indexOf("async function syncSuspensionRole"), sync.indexOf("function cutShort"));
  A("the pass only ever gives or takes this one role (no whole-list write)", !/roles: /.test(pass0) && !/"PATCH"/.test(pass0));
}

console.log("\n# Rules 7.7 and 1.3 (rendered), the Season 2 copy and the changelog");
{
  const ctx = { window: {} }; ctx.CG = {}; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  const pub2 = R("src/live/part5b_public2.js"), c0 = pub2.indexOf("CG.rulebookForFormat = function");
  vm.runInContext(pub2.slice(c0, pub2.indexOf("\nCG.ROUTES.rulebook", c0)), ctx);
  const book = ctx.CG.rulebookForFormat(ctx.CG.CONTENT.rulebook, "basic");
  const sec = (id) => (book.chapters.filter((c) => !c.shelved).flatMap((c) => c.sections).find((s) => s.id === id) || { paragraphs: [] }).paragraphs.join(" ");
  const r77 = sec("7.7"), r13 = sec("1.3");
  A("Rule 7.7: the member holds the role while the suspension runs, given and taken automatically",
    r77.includes("The member also holds the Discord Suspension role while the suspension runs; the role is assigned automatically within minutes of the start of the suspension and removed automatically when it is served or lifted."));
  A("...the league office may give it by hand, and only a hand removes it", r77.includes("The league office may also assign the Discord Suspension role to any member by hand, and a role so assigned is removed only by hand."));
  A("...and whoever holds it is in the timeout: no message, reaction or voice anywhere, reading allowed",
    r77.includes("A member who holds the role, however it was assigned, is placed in the same timeout for as long as they hold it, and so may not send a message, add a reaction or join a voice channel anywhere in the league Discord, though they may still read every channel open to them."));
  A("Rule 1.3 points to it beside Tagging Disabled",
    r13.includes("The league office may also assign a member the Discord Suspension role, which a member serving a suspension for conduct in the league Discord holds while it runs (Rule 7.7). A member who holds it is placed in a timeout for as long as they hold it and cannot send a message, add a reaction or join a voice channel anywhere in the server."));
  A("the timeout sentence it builds on is unchanged", r77.includes("is also placed in a timeout in the league Discord for as long as the suspension runs; the timeout is renewed as often as the Discord requires and ends when the suspension is served or lifted."));
  const added = [r77.slice(r77.indexOf("The member also holds the Discord Suspension role"), r77.indexOf("While such a suspension runs")), r13.slice(r13.indexOf("The league office may also assign a member the Discord Suspension role"))];
  A("the new text keeps the house register: no dashes, they/them, no bare numerals",
    added.every((t) => t.length > 100 && !/—|–| - /.test(t) && !/\b(he|his|him|she|her)\b/i.test(t) && !/(^|[^(])\b\d+ (days?|games?|hours?|minutes?)\b/.test(t)), JSON.stringify(added.map((t) => t.length)));
  const s2 = R("src/s2/js/rulebook.js");
  A("the Season 2 site's rulebook carries the same text", s2.includes("The league office may also assign the Discord Suspension role to any member by hand") && s2.includes("A member who holds it is placed in a timeout for as long as they hold it"));
  const e = ctx.CG.CONTENT.rulebook.changelog.find((c) => c.version === "5.98");
  A("5.98 has its entry, in the house style", !!e && /Discord Suspension/.test(JSON.stringify(e)) && !/[—–]| - /.test(JSON.stringify(e)) && !/[‘’]/.test(JSON.stringify(e)), String(JSON.stringify(e)).slice(0, 200));
}
console.log(ok ? "\nall passed" : "\nFAILED");
process.exit(ok ? 0 : 1);
