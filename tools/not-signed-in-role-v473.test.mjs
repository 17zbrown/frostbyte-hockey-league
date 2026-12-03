// v4.73: the "Not Signed In" Discord role. Commissioner, 2026-11-30: "do we have a discord role for people who have not
// signed into the website yet?", then "Yes add that role." Run: node tools/not-signed-in-role-v473.test.mjs
//
// What it pins: every human in the Discord with no site link wears Not Signed In, whatever the sign-up window says, and
// no linked member ever does; it sits beside the season's Not Signed Up (the sign-up reminder still reaches the unlinked);
// it is a label that grants no permission, born with none and set back to none every sweep; no unlinked account gets any
// role inside the server's ten-minute join wait (Discord skips its verification level for a member holding a role while
// onboarding is off: the review found the sweep had been opening that hole with Not Signed Up); the office's role audit
// checks all of it; Rule 1.3 says it. Every behavior below is RUN against a stubbed transport: nothing leaves this process.
process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";
process.env.DISCORD_GUILD_ID ||= "guild1";

import fs from "node:fs";

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x !== undefined && !p ? "  : " + x : ""}`); };
const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });

/* the stub: member and role PATCHes are recorded; GETs answer from the small world below */
let patchedMembers = [], patchedRoles = [];
let world = { roles: [], members: [], cfg: {}, seasons: [], regs: [], links: [] };
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url), m = (opts.method || "GET").toUpperCase();
  if (u.includes("discord.com/api")) {
    const path = u.split("/api/v10")[1];
    if (m === "PATCH" && /\/guilds\/[^/]+\/members\/[^/]+$/.test(path)) { patchedMembers.push({ id: path.split("/members/")[1], body: JSON.parse(opts.body) }); return J({}); }
    if (m === "PATCH" && /\/guilds\/[^/]+\/roles\/[^/]+$/.test(path)) { patchedRoles.push({ id: path.split("/roles/")[1], body: JSON.parse(opts.body) }); return J({}); }
    if (m === "GET" && /\/guilds\/[^/]+\/roles$/.test(path)) return J(world.roles);
    if (m === "GET" && /\/guilds\/[^/]+\/members\?/.test(path)) return J(/after=0/.test(path) ? world.members : []);
    return J({});
  }
  if (u.includes("/rest/v1/")) {
    if (m !== "GET") return new Response(null, { status: m === "POST" ? 201 : 204 });
    if (u.includes("/app_config")) {
      const inm = u.match(/key=in\.\(([^)]*)\)/);
      const keys = inm ? inm[1].split(",").map(decodeURIComponent) : [];
      return J(keys.filter((k) => k in world.cfg).map((k) => ({ key: k, value: world.cfg[k] })));
    }
    if (u.includes("/seasons?")) return J(/registration_open=is\.true/.test(u) ? world.seasons.filter((s) => s.registration_open) : world.seasons);
    if (u.includes("/season_registrations?")) return J(world.regs);
    if (u.includes("/discord_links?")) return J(world.links);
    return J([]);
  }
  return J([]);
};

const R = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const roles = await import(new URL("../shared/roles.mjs", import.meta.url).pathname);
const mod = await import(new URL("../jobs/discord-sync.js", import.meta.url).pathname);
const I = mod._internals;
const sync = R("jobs/discord-sync.js"), rolesSrc = R("shared/roles.mjs"), bot = R("bot/role-sync.mjs");
const OLD = "2026-01-01T00:00:00.000Z";                                   // joined long ago
const NEW = () => new Date(Date.now() - 60e3).toISOString();              // joined a minute ago

console.log("# the role is managed, and only the unlinked pass grants it");
{
  A("Not Signed In is a managed static role", roles.MANAGED_STATIC.includes("Not Signed In") && roles.NOT_SIGNED_IN === "not signed in");
  const roleId = { "not signed in": "r-nsi", "not signed up": "r-nsu", player: "r-play", "free agent": "r-fa" };
  A("managedRoleIds carries its id, so a reconcile can take it off", roles.managedRoleIds(roleId, [], []).has("r-nsi"));
  const base = { roleId, teamRoleId: {}, mgmtRoleByProfile: {}, deptByProfile: {}, posOf: {}, rfa: new Set(), rookies: new Set(), camp: new Set(), pool: new Set(), playing: new Set(), committeeSeats: {} };
  const m = { profile_id: "p1", discord_id: "d1", role: "player", team_id: null };
  const states = [
    { regOpen: true, registered: new Set() }, { regOpen: true, registered: new Set(["p1"]) },
    { regOpen: false, registered: new Set() }, { regOpen: false, registered: new Set(["p1"]) },
  ];
  A("desiredRolesFor never gives it to a linked member (open or closed sign-ups, signed up or not)",
    states.every((st) => !roles.desiredRolesFor(m, { ...base, ...st }).has("r-nsi")));
}

console.log("\n# the sweep's first pass takes it off a member who signs in");
{
  patchedMembers = [];
  const link = { profile_id: "p1", discord_id: "d1", gamertag: "Tag1", role: "player", team_id: null, discord_username: "u1" };
  const mem = { user: { id: "d1", username: "u1", global_name: "Tag1", bot: false }, nick: null, roles: ["r-nsi", "r-other"], joined_at: OLD };
  const roleId = { player: "r-play", "not signed up": "r-nsu", "not signed in": "r-nsi" };
  const ctx = { links: [link], bannedIds: new Set(), guildBans: new Set(), memberById: new Map([["d1", mem]]), memberListOk: true,
    markGuild: async () => {}, avatarById: {}, tagOwner: new Map([["tag1", "p1"]]), inputsOk: true, roleId, teamRoleId: {},
    registered: new Set(["p1"]), regOpen: true, mgmtRoleByProfile: {}, deptByProfile: {}, posOf: {}, rfa: new Set(), rookies: new Set(),
    managedIds: roles.managedRoleIds(roleId, [], []) };
  await I.syncLinkedMembers(ctx, { checked: 0, renamed: 0, roleUpdated: 0, notInServer: 0, errors: [] }, () => false);
  const b = (patchedMembers.find((p) => p.id === "d1") || {}).body;
  A("syncLinkedMembers drops Not Signed In from a linked member, gives their real role, keeps an unmanaged one",
    !!b && !b.roles.includes("r-nsi") && b.roles.includes("r-play") && b.roles.includes("r-other"), JSON.stringify(b));
  A("the bot's instant sync builds its managed and desired sets from the same shared/roles.mjs (tools/role-sync.test.mjs drives it)",
    /import \{ desiredRolesFor, applyManagedRoles, managedRoleIds, roleIdMap/.test(bot) && /const managedIds = managedRoleIds\(C\.roleId, teams, committees\);/.test(bot)
    && /if \(!m \|\| !m\.discord_id\) \{ sum\.skipped\+\+; return "unlinked"; \}/.test(bot));
}

console.log("\n# the sweep's unlinked pass, and the ten-minute join wait");
{
  const mem = (id, rs = [], extra = {}) => ({ user: { id, username: id, bot: false }, nick: null, roles: rs, joined_at: OLD, ...extra });
  const mk = (regOpen, roleId) => {
    const memberById = new Map([["d1", mem("d1")], ["x1", mem("x1")], ["x2", mem("x2", ["r-nsu", "r-other"])], ["x3", mem("x3", ["r-nsi"])],
      ["new1", mem("new1", [], { joined_at: NEW() })], ["pend1", mem("pend1", [], { pending: true })], ["nodate", mem("nodate", [], { joined_at: null })],
      ["bot1", { user: { id: "bot1", bot: true }, roles: [] }]]);
    const rid = roleId || { "not signed in": "r-nsi", "not signed up": "r-nsu", player: "r-play" };
    return { links: [{ profile_id: "p1", discord_id: "d1" }], memberById, memberListOk: true, inputsOk: true, roleId: rid, regOpen,
      managedIds: roles.managedRoleIds(rid, [], []) };
  };
  const after = (id) => (patchedMembers.find((p) => p.id === id) || {}).body;

  patchedMembers = [];
  let sum = { errors: [] };
  await I.syncUnlinkedMembers(mk(true), sum, () => false);
  A("sign-ups open: an unlinked member gets Not Signed In AND Not Signed Up", !!after("x1") && after("x1").roles.includes("r-nsi") && after("x1").roles.includes("r-nsu"), JSON.stringify(after("x1")));
  A("...one who already wore Not Signed Up gains Not Signed In and keeps a role the league does not manage",
    !!after("x2") && after("x2").roles.includes("r-nsi") && after("x2").roles.includes("r-nsu") && after("x2").roles.includes("r-other"), JSON.stringify(after("x2")));
  A("...the linked member and the bot are never touched by this pass", !after("d1") && !after("bot1"));
  A("an account that joined a minute ago gets NO role (Discord would let a role holder skip the server's join wait)", !after("new1"));
  A("...nor one Discord still holds as pending, nor one with no join time (held, never guessed)", !after("pend1") && !after("nodate"));
  A("...and the run counts the held accounts", sum.unlinkedHeld === 3 && sum.unlinkedSeen === 6, JSON.stringify(sum));
  A("the hold is the gate's own wait: ten minutes at HIGH, derived from MIN_VERIFICATION_LEVEL",
    I.MIN_VERIFICATION_LEVEL === 3 && /const UNLINKED_ROLE_HOLD_MS = MIN_VERIFICATION_LEVEL >= 3 \? 10 \* 60e3 : 0;/.test(sync));
  A("...and the result record carries unlinkedHeld and unlinkedSkipped", /unlinkedHeld: sum\.unlinkedHeld \|\| 0, unlinkedSkipped: sum\.unlinkedSkipped \|\| 0,/.test(sync));

  patchedMembers = [];
  sum = { errors: [] };
  await I.syncUnlinkedMembers(mk(false), sum, () => false);
  A("sign-ups closed: an unlinked member still gets Not Signed In, without Not Signed Up", !!after("x1") && after("x1").roles.includes("r-nsi") && !after("x1").roles.includes("r-nsu"), JSON.stringify(after("x1")));
  A("...Not Signed Up comes off, Not Signed In goes on, the unmanaged role stays", !!after("x2") && !after("x2").roles.includes("r-nsu") && after("x2").roles.includes("r-nsi") && after("x2").roles.includes("r-other"), JSON.stringify(after("x2")));
  A("...and a member already right is left alone (no PATCH)", !after("x3"));

  patchedMembers = [];
  sum = { errors: [] };
  await I.syncUnlinkedMembers(mk(true, { "not signed up": "r-nsu" }), sum, () => false);
  A("Not Signed In missing (its creation failed): the sign-up role still reaches the unlinked, and the run fails loudly",
    !!after("x1") && after("x1").roles.includes("r-nsu") && sum.errors.some((e) => /Not Signed In role is missing/.test(e.unlinkedPass || "")), JSON.stringify(sum.errors));
  patchedMembers = [];
  await I.syncUnlinkedMembers(mk(true, { "not signed in": "r-nsi" }), { errors: [] }, () => false);
  A("Not Signed Up missing: the pass touches nobody, as before v4.73", patchedMembers.length === 0);
}

console.log("\n# a label: it grants no permission, from birth and every sweep after");
{
  const EMBED = 1n << 14n, ATTACH = 1n << 15n, INVITE = 1n << 0n, MENTION_ALL = 1n << 17n;
  const everyone = { id: "guild1", permissions: String(EMBED | ATTACH | INVITE | MENTION_ALL | (1n << 43n) | (1n << 44n) | 1024n | 2048n) };
  A("born with no permissions at all, whatever @everyone holds", I.rolePermissionsAtBirth("Not Signed In", [everyone]) === "0");
  A("...while Not Signed Up keeps its own deny set (unchanged)", I.rolePermissionsAtBirth("Not Signed Up", [everyone]) !== "0");
  patchedRoles = [];
  const sum = { errors: [] };
  const hand = { id: "r-nsi", name: "Not Signed In", permissions: String(EMBED | ATTACH | 1024n) };   // bits added by hand in the UI
  const clean = { id: "r-nsi2", name: "Not Signed In", permissions: "0" };
  await I.enforcePostingPolicy([hand, clean], [], sum, { "not signed in": "r-nsi", "not signed up": "r-nsu" });
  A("a bit added by hand is set back to none on the next sweep", patchedRoles.some((p) => p.id === "r-nsi" && p.body.permissions === "0"), JSON.stringify(patchedRoles));
  A("...and a role already at none is not touched", !patchedRoles.some((p) => p.id === "r-nsi2"));
  A("it is not exempt from the AutoMod link gate", !I.AUTOMOD_EXEMPT.includes("not signed in"));
  A("created unmentionable, and kept unmentionable and unhoisted", /\["Not Signed In", false\][\],]/.test(sync) /* v5.05: Verified now follows it in the list */ && /\["Not Signed In", false, false\],/.test(sync));
  A("its id is published with the league's role map (the database can draw its pill)", /"cghl management", NOT_SIGNED_IN\];/.test(sync));
  A("the limit accepted on purpose (found by name) carries its shortcut marker", /shortcut: found by its plain name/.test(rolesSrc) && /Yes add that role/.test(rolesSrc));
}

console.log("\n# the office's role audit (diag=rolecheck), run");
{
  world = {
    roles: [{ id: "r-nsi", name: "Not Signed In" }, { id: "r-nsu", name: "S2 Not Signed Up" }, { id: "r-play", name: "Player" }],
    cfg: { discord_not_signed_up_role_id: "r-nsu" },
    seasons: [{ id: "s2", registration_open: true }],
    regs: [{ profile_id: "p2" }],
    links: [{ profile_id: "p1", gamertag: "One", discord_id: "d1" }, { profile_id: "p2", gamertag: "Two", discord_id: "d2" }],
    members: [
      { user: { id: "d1", username: "one", global_name: "One" }, roles: ["r-nsu"], joined_at: OLD },              // linked, not signed up: right
      { user: { id: "d2", username: "two", global_name: "Two" }, roles: ["r-play", "r-nsi"], joined_at: OLD },    // linked, wears the label: wrong
      { user: { id: "x1", username: "xone", global_name: "XOne" }, roles: ["r-nsi", "r-nsu"], joined_at: OLD },   // unlinked, right
      { user: { id: "x2", username: "xtwo", global_name: "XTwo" }, roles: [], joined_at: OLD },                   // unlinked, missing both
      { user: { id: "x3", username: "xnew", global_name: "XNew" }, roles: [], joined_at: NEW() },                 // inside the wait: not a mismatch
      { user: { id: "b1", username: "bot", bot: true }, roles: [], joined_at: OLD },
    ],
  };
  const out = await mod.ops.diagRolecheck();
  A("an unlinked member missing Not Signed In is listed", JSON.stringify(out.unlinkedMissingNotSignedIn) === '["XTwo"]', JSON.stringify(out));
  A("...and missing the sign-up role while sign-ups are open", JSON.stringify(out.unlinkedMissingNotSignedUp) === '["XTwo"]', JSON.stringify(out.unlinkedMissingNotSignedUp));
  A("a linked member wearing Not Signed In is listed", JSON.stringify(out.linkedWearingNotSignedIn) === '["Two"]', JSON.stringify(out.linkedWearingNotSignedIn));
  A("an account inside the join wait is counted, not listed", out.unlinkedHeldAtGate === 1);
  A("...and the verdict reports mismatches", /^MISMATCHES/.test(out.verdict) && out.notSignedInRole === true, out.verdict);
  world.members = world.members.filter((m) => m.user.id !== "x2" && m.user.id !== "d2");
  const clean = await mod.ops.diagRolecheck();
  A("with those two put right the audit is clean", /^clean/.test(clean.verdict), clean.verdict);
}

console.log("\n# Rule 1.3 and the changelog");
{
  globalThis.CG = {};
  new Function("CG", R("src/live/part3_content.js"))(globalThis.CG);   // the repo's own content file, as the other rulebook tests read it
  const rb = globalThis.CG.CONTENT.rulebook;
  let sec = null;
  for (const c of rb.chapters) for (const s of c.sections) if (s.id === "1.3") sec = s;
  const para = sec && sec.paragraphs.find((p) => /Posting links, images/.test(p));
  const SENT = "An account in the Discord that is not linked to a member's account on the website receives the Not Signed In role after its first ten (10) minutes in the server, and the role is removed automatically once that account signs in to the website. The role is a label only and grants no ability to post.";
  A("Rule 1.3 says who wears Not Signed In, when it comes on and off, and that it grants nothing", !!para && para.includes(SENT));
  A("...the ten-minute wait it rests on is still in the rule", !!para && /ten \(10\) minutes before they can post at all/.test(para));
  A("...and the Season 2 site's book carries the same sentence", R("src/s2/js/rulebook.js").includes(SENT));
  const e = rb.changelog.find((c) => c.version === "4.73");
  const t = JSON.stringify(e || {});
  A("4.73 has its changelog entry", !!e);
  A("...naming the role, the reminder, the security fix and the rule", /Not Signed In/.test(t) && /reminder/i.test(t) && /ten-minute wait/.test(t) && /Rule 1\.3/.test(t));
  A("...in the house style (no em or en dashes)", !/—|–/.test(t));
}

console.log(ok ? "\nall passed" : "\nFAILED");
process.exit(ok ? 0 : 1);
