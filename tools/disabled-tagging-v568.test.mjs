// v5.68: a member who wears Disabled Tagging cannot tag anyone. Commissioner, 2026-12-17: "I have added a 'Disabled
// Tagging' role to the discord but I dont think I set it up correctly. Players we assign that role to should not be able to
// tag any players or roles in any channel throughout the league server." Run: node tools/disabled-tagging-v568.test.mjs
//
// What it pins: Disabled Tagging is adopted by its stored id (a hand rename is followed) or its one name, never guessed
// between two, and never built twice; Disabled Tagging and Can Tag are labels that grant nothing; the sweep's own pass gives
// Can Tag to every member without Disabled Tagging (past the ten-minute join wait, bots included) and takes it from every
// member with it, one role at a time, never touching Disabled Tagging itself; the AutoMod rule "Disabled Tagging" exempts
// exactly Can Tag, blocks member and role mentions and @everyone/@here everywhere, alerts where the invite rule alerts, is
// made or switched on only once Can Tag covers everyone it should, and is put back after a hand edit; the run report and
// diag=guild show it; Rule 1.3 says it. Every behavior is RUN against a stubbed transport: nothing leaves this process.
process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";
process.env.DISCORD_GUILD_ID ||= "guild1";

import fs from "node:fs";

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x !== undefined && !p ? "  : " + x : ""}`); };
const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
let calls = [], rules = [], refuse = new Set();
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url), m = (opts.method || "GET").toUpperCase();
  if (!u.includes("discord.com/api")) return J([]);
  const path = u.split("/api/v10")[1];
  const body = opts.body ? JSON.parse(opts.body) : null;
  calls.push({ m, path, body });
  if (path.endsWith("/auto-moderation/rules")) {
    if (m === "GET") return J(rules);
    if (m === "POST") return J({ ...body, id: "AM-TAG" });
  }
  if (path.includes("/auto-moderation/rules/")) return J({});
  const who = (path.match(/\/members\/([^/]+)\/roles\//) || [])[1];
  if (who && refuse.has(who)) return J({ message: "Missing Permissions", code: 50013 }, 403);
  if (m === "PUT" || m === "DELETE") return new Response(null, { status: 204 });
  return J({});
};
const R = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const roles = await import(new URL("../shared/roles.mjs", import.meta.url).pathname);
const I = (await import(new URL("../jobs/discord-sync.js", import.meta.url).pathname))._internals;
const sync = R("jobs/discord-sync.js");
const FULL = (1n << 40n) - 1n;

console.log("# the two roles");
{
  A("the keys are Disabled Tagging and Can Tag", roles.DISABLED_TAGGING === "disabled tagging" && roles.CAN_TAG === "can tag");
  const managed = roles.MANAGED_STATIC.map((n) => n.toLowerCase());
  A("neither is a managed role, so the linked pass, the unlinked pass and the bot leave both alone",
    !managed.includes("can tag") && !managed.includes("disabled tagging"));
  const rs = [{ id: "dt", name: "Disabled Tagging" }, { id: "x", name: "Player" }];
  A("with nothing on file it is the one role of that name", roles.taggingRoleId(rs, null) === "dt");
  A("a hand rename is followed through the stored id", roles.taggingRoleId([{ id: "dt", name: "No Pings" }], "dt") === "dt");
  A("the stored id wins over a second role of that name", roles.taggingRoleId([{ id: "dt", name: "No Pings" }, { id: "dt2", name: "Disabled Tagging" }], "dt") === "dt");
  A("two of that name and nothing on file is never guessed between",
    roles.taggingRoleId([{ id: "a", name: "Disabled Tagging" }, { id: "b", name: "disabled tagging" }], null) === null);
  A("a stored id that is gone falls back to the name", roles.taggingRoleId(rs, "gone") === "dt");
  A("the sign-up role is still mapped as before", roles.roleIdMap([{ id: "n", name: "S2 Not Signed Up" }], "n")["not signed up"] === "n" && roles.roleIdMap.length === 2);
  const env = [{ id: "guild1", permissions: String(FULL) }];
  A("Can Tag is born with no permissions", I.rolePermissionsAtBirth("Can Tag", env) === "0");
  A("so is Disabled Tagging, when the sweep has to make it", I.rolePermissionsAtBirth("Disabled Tagging", env) === "0");
  A("both are labels", I.LABEL_ROLES.has("can tag") && I.LABEL_ROLES.has("disabled tagging"));
  A("the sweep creates Can Tag unmentionable and unhoisted", /\["Can Tag", false\],/.test(sync) && /\["Can Tag", false, false\]/.test(sync));
  A("Disabled Tagging is made only when no role carries the name, and its id is kept on file",
    /tagNamed\.length > 1\) \{\n\s+sum\.errors\.push\(\{ tagging:[^\n]+\n\s+\} else ENSURE_ROLES\.push\(\["Disabled Tagging", false\]\);\n/.test(sync)
    && sync.indexOf('ENSURE_ROLES.push(["Disabled Tagging", false])') < sync.indexOf("for (const [name, mentionable] of ENSURE_ROLES)")
    && /sbUpsertCfg\(TAG_ROLE_KEY, roleId\[DISABLED_TAGGING\]\)/.test(sync));
  A("...through the one creation loop, which skips a role already found by id or name",
    /if \(roleId\[name\.toLowerCase\(\)\]\) continue;/.test(sync) && !/name: "Disabled Tagging"/.test(sync));
  A("the sweep files the role under its key, by stored id (a rename is followed) or its one name, and none for two",
    /const storedTagId = \(await sbCfgMany\(\[TAG_ROLE_KEY\]\)\)\[TAG_ROLE_KEY\];\n\s+const tagRoleId = taggingRoleId\(guildRoles, storedTagId\);\n\s+if \(tagRoleId\) roleId\[DISABLED_TAGGING\] = tagRoleId; else delete roleId\[DISABLED_TAGGING\];/.test(sync)
    && I.TAG_ROLE_KEY === "discord_disabled_tagging_role_id");
}

console.log("\n# both roles are held at no permissions, a renamed Disabled Tagging included");
{
  calls = [];
  const rs = [{ id: "r-dt", name: "Muted Pings", permissions: String(FULL) }, { id: "r-ct", name: "Can Tag", permissions: "2048" }];
  await I.enforcePostingPolicy(rs, [], { errors: [] }, { "disabled tagging": "r-dt", "can tag": "r-ct" });
  const p = (id) => { const c = calls.find((x) => x.m === "PATCH" && x.path.endsWith("/roles/" + id)); return c && c.body.permissions; };
  A("Disabled Tagging (renamed, matched by its id) is set to nothing", p("r-dt") === "0", String(p("r-dt")));
  A("Can Tag is set to nothing", p("r-ct") === "0", String(p("r-ct")));
  calls = [];
  await I.enforcePostingPolicy([{ id: "r-dt", name: "Disabled Tagging", permissions: "0" }, { id: "r-ct", name: "Can Tag", permissions: "0" }], [], { errors: [] }, {});
  A("correct roles need no write", calls.length === 0);
}

const OLD = "2026-01-01T00:00:00.000Z", NEW = new Date(Date.now() - 60e3).toISOString();
const mem = (id, roleIds, { joined = OLD, bot = false } = {}) => [id, { user: { id, bot }, roles: roleIds, joined_at: joined }];
const ROLE = { "disabled tagging": "r-dt", "can tag": "r-ct", verified: "r-v" };
const GROLES = [{ id: "r-admin", name: "Commissioner", permissions: "8" }, { id: "r-p", name: "Player", permissions: "2048" }];
const invite = { id: "AM1", name: "Block invite links", actions: [{ type: 1 }, { type: 2, metadata: { channel_id: "chan-logs" } }] };
const goodRule = () => ({ id: "AM-TAG", name: "Disabled Tagging", enabled: true, trigger_type: 1,
  trigger_metadata: { keyword_filter: [], regex_patterns: [...I.AUTOMOD_TAG_PATTERNS], allow_list: [] },
  actions: [{ type: 1, metadata: { custom_message: I.AUTOMOD_TAG_MESSAGE } }, { type: 2, metadata: { channel_id: "chan-logs" } }],
  exempt_roles: ["r-ct"], exempt_channels: [] });
const roleCalls = () => calls.filter((c) => c.path.includes("/members/"));
const did = (m, id) => calls.some((c) => c.m === m && c.path === `/guilds/guild1/members/${id}/roles/r-ct`);
const ruleWrites = () => calls.filter((c) => c.path.includes("/auto-moderation/rules") && c.m !== "GET");

console.log("\n# the pass: Can Tag follows Disabled Tagging");
{
  calls = []; rules = [invite]; refuse = new Set();
  const memberById = new Map([
    mem("plain", ["r-p"]), mem("has", ["r-p", "r-ct"]), mem("off", ["r-p", "r-dt", "r-ct"]), mem("offBare", ["r-dt"]),
    mem("fresh", [], { joined: NEW }), mem("bot", [], { bot: true }), mem("noroles", [])]);
  const sum = { errors: [] };
  await I.syncTagging({ memberById, memberListOk: true, inputsOk: true, roleId: ROLE }, sum, () => false, GROLES);
  A("a member without Disabled Tagging gets Can Tag", did("PUT", "plain") && did("PUT", "noroles"));
  A("one who has it already is left alone", !calls.some((c) => c.path.includes("/has/")));
  A("a member who wears Disabled Tagging loses Can Tag", did("DELETE", "off"));
  A("one who wears it and has no Can Tag is left alone", !calls.some((c) => c.path.includes("/offBare/")));
  A("a member inside the ten-minute join wait waits", !calls.some((c) => c.path.includes("/fresh/")));
  A("bots get it too (AutoMod would otherwise judge them)", did("PUT", "bot"));
  A("only the Can Tag role is ever written: never a member's role list, never Disabled Tagging",
    roleCalls().every((c) => (c.m === "PUT" || c.m === "DELETE") && c.path.endsWith("/roles/r-ct")) && !calls.some((c) => c.path.includes("r-dt")));
  A("it counts what it did", sum.canTagAdded === 3 && sum.canTagRemoved === 1 && sum.canTagMissing === 0, JSON.stringify(sum));
  const made = ruleWrites();
  A("with everyone covered, the rule is made, switched on", made.length === 1 && made[0].m === "POST" && made[0].body.enabled === true);
  const b = made[0] && made[0].body;
  A("...named Disabled Tagging, a keyword rule on every message", b && b.name === "Disabled Tagging" && b.trigger_type === 1 && b.event_type === 1);
  A("...exempting exactly Can Tag and no room", b && JSON.stringify(b.exempt_roles) === '["r-ct"]' && b.exempt_channels.length === 0);
  A("...blocking member, nickname and role mentions and @everyone/@here",
    b && JSON.stringify(b.trigger_metadata.regex_patterns) === JSON.stringify(["<@[!&]?\\d+>", "@(everyone|here)"]));
  A("...with a note to the member and an alert where the invite rule alerts",
    b && b.actions[0].type === 1 && b.actions[0].metadata.custom_message === I.AUTOMOD_TAG_MESSAGE && b.actions[1].type === 2 && b.actions[1].metadata.channel_id === "chan-logs");
  A("the note fits Discord's 150 characters and keeps the house style", I.AUTOMOD_TAG_MESSAGE.length <= 150 && !/[—–]| - /.test(I.AUTOMOD_TAG_MESSAGE));
  A("the report carries the new rule's id", sum.taggingRule === "AM-TAG" && sum.taggingRuleOn === true && sum.taggingRuleCreated === true);
  A("no error", sum.errors.length === 0, JSON.stringify(sum.errors));
}

console.log("\n# the patterns catch what they must (Discord runs Rust regex; these patterns mean the same in JavaScript)");
{
  const hit = (t) => I.AUTOMOD_TAG_PATTERNS.some((p) => new RegExp(p).test(t));
  const ID = "7".repeat(18);   /* an id of Discord's length, built here: the repo holds no snowflake (tools/s2-privacy) */
  A("a member mention", hit(`gg <@${ID}>`));
  A("an old nickname mention", hit(`<@!${ID}> nice`));
  A("a role mention", hit(`let's go <@&${ID}>`));
  A("@everyone and @here", hit("@everyone look") && hit("@here now"));
  A("a channel link or an emoji is not a tag", !hit(`see <#${ID}>`) && !hit(`<:bruins:${ID}>`));
  A("a plain word is not a tag", !hit("what a game everyone"));
}

console.log("\n# the rule waits until Can Tag covers everyone it should");
{
  calls = []; rules = [invite]; refuse = new Set(["plain"]);
  const memberById = new Map([mem("plain", ["r-p"]), mem("boss", ["r-admin"])]);
  const sum = { errors: [] };
  refuse.add("boss");
  await I.syncTagging({ memberById, memberListOk: true, inputsOk: true, roleId: ROLE }, sum, () => false, GROLES);
  A("a member Discord refused is still without it, so no rule is made", ruleWrites().length === 0 && sum.canTagMissing === 1);
  A("an Administrator left without it is not counted (AutoMod never judges one)", sum.canTagMissing === 1);
  A("the run says why, loudly", sum.errors.some((e) => /still need Can Tag/.test(e.tagging || "")));

  calls = []; rules = [invite, goodRule()];
  const s2 = { errors: [] };
  await I.syncTagging({ memberById, memberListOk: true, inputsOk: true, roleId: ROLE }, s2, () => false, GROLES);
  const w = ruleWrites();
  A("a rule already on is switched off while someone is left without Can Tag", w.length === 1 && w[0].m === "PATCH" && w[0].body.enabled === false);
  A("...and the report says it is off", s2.taggingRuleOn === false && s2.taggingRule === "AM-TAG");

  calls = []; refuse = new Set(); rules = [invite, { ...goodRule(), enabled: false }];
  const s3 = { errors: [] };
  await I.syncTagging({ memberById: new Map([mem("plain", ["r-p"])]), memberListOk: true, inputsOk: true, roleId: ROLE }, s3, () => false, GROLES);
  const w3 = ruleWrites();
  A("once everyone has it, the rule is switched back on", w3.length === 1 && w3[0].body.enabled === true && Object.keys(w3[0].body).length === 1);
}

console.log("\n# a pass the time budget cuts short changes nothing");
{
  calls = []; refuse = new Set(); rules = [invite];
  const memberById = new Map([mem("a", ["r-p"]), mem("b", ["r-p"])]);
  const sum = { errors: [] };
  await I.syncTagging({ memberById, memberListOk: true, inputsOk: true, roleId: ROLE }, sum, () => true, GROLES);
  A("no role is written and no rule is made", calls.filter((c) => c.m !== "GET").length === 0);
  A("the run is marked partial with what is left", sum.partial === true && sum.membersLeft === 2);
  calls = []; rules = [invite, goodRule()];
  const s2 = { errors: [] };
  await I.syncTagging({ memberById, memberListOk: true, inputsOk: true, roleId: ROLE }, s2, () => true, GROLES);
  A("a rule that is on and exempts Can Tag stays on", ruleWrites().length === 0 && s2.taggingRuleOn === true);
  calls = []; rules = [invite, { ...goodRule(), exempt_roles: ["old-can-tag"] }];
  const s3 = { errors: [] };
  await I.syncTagging({ memberById, memberListOk: true, inputsOk: true, roleId: ROLE }, s3, () => true, GROLES);
  const w = ruleWrites();
  A("but one that no longer exempts the current Can Tag (a rebuilt role) is switched off", w.length === 1 && w[0].body.enabled === false);
}

console.log("\n# a hand edit on the rule reverts");
{
  calls = []; refuse = new Set();
  rules = [invite, { ...goodRule(), exempt_roles: ["r-ct", "r-p"], exempt_channels: ["general"],
    trigger_metadata: { keyword_filter: ["x"], regex_patterns: ["<@\\d+>"], allow_list: [] }, actions: [{ type: 1 }] }];
  const sum = { errors: [] };
  await I.syncTagging({ memberById: new Map([mem("has", ["r-ct"])]), memberListOk: true, inputsOk: true, roleId: ROLE }, sum, () => false, GROLES);
  const w = ruleWrites();
  const b = w[0] && w[0].body;
  A("one write puts it back", w.length === 1 && w[0].m === "PATCH" && w[0].path.endsWith("/AM-TAG"));
  A("...exempt roles exactly Can Tag", b && JSON.stringify(b.exempt_roles) === '["r-ct"]');
  A("...no exempt room", b && Array.isArray(b.exempt_channels) && b.exempt_channels.length === 0);
  A("...the patterns, and nothing else to match", b && b.trigger_metadata && b.trigger_metadata.keyword_filter.length === 0 && b.trigger_metadata.regex_patterns.length === 2);
  A("...the note and the alert", b && b.actions && b.actions.length === 2);
  A("...and the report names what was put back", /exempt_roles/.test(sum.taggingRuleHealed || "") && /actions/.test(sum.taggingRuleHealed || ""));
  calls = []; rules = [invite, goodRule()];
  await I.syncTagging({ memberById: new Map([mem("has", ["r-ct"])]), memberListOk: true, inputsOk: true, roleId: ROLE }, { errors: [] }, () => false, GROLES);
  A("a correct rule needs no write", ruleWrites().length === 0);
}

console.log("\n# nothing changes without the facts");
{
  calls = []; rules = [invite];
  await I.syncTagging({ memberById: new Map([mem("plain", [])]), memberListOk: false, inputsOk: true, roleId: ROLE }, { errors: [] }, () => false, GROLES);
  A("no full member list, no call at all", calls.length === 0);
  await I.syncTagging({ memberById: new Map([mem("plain", [])]), memberListOk: true, inputsOk: false, roleId: ROLE }, { errors: [] }, () => false, GROLES);
  A("a run whose league inputs failed changes no role and no rule (the sweep already reports it)", calls.length === 0);
  const s = { errors: [] };
  await I.syncTagging({ memberById: new Map([mem("plain", [])]), memberListOk: true, inputsOk: true, roleId: { "can tag": "r-ct" } }, s, () => false, GROLES);
  A("a missing Disabled Tagging role fails loudly and changes nothing", calls.length === 0 && s.errors.some((e) => /Disabled Tagging role is missing/.test(e.tagging || "")));
  const s2 = { errors: [] };
  await I.syncTagging({ memberById: new Map([mem("plain", [])]), memberListOk: true, inputsOk: true, roleId: { "disabled tagging": "r-dt" } }, s2, () => false, GROLES);
  A("so does a missing Can Tag role", calls.length === 0 && s2.errors.some((e) => /Can Tag role is missing/.test(e.tagging || "")));
}

console.log("\n# wiring, the run report and diag=guild");
{
  const call = sync.indexOf("await syncTagging(ctx, sum, outOfTime, guildRoles)");
  A("the sweep runs the pass after the Verified pass", call > sync.indexOf("await syncOnboarded(ctx, sum, outOfTime)") && call > 0);
  A("...and below the sum it reports into", call > sync.indexOf("const sum = { checked: 0"));
  const report = sync.slice(sync.indexOf('key: "rl_discord-sync_result"'), sync.indexOf("errCount: sum.errors.length"));
  for (const f of ["canTagAdded", "canTagRemoved", "canTagMissing", "taggingRule", "taggingRuleOn", "taggingRuleCreated", "taggingRuleHealed"]) {
    A(`the run report carries ${f}`, report.includes(f + ":"));
  }
  A("diag=guild lists every AutoMod rule with its id and exemptions by name", /automod = Array\.isArray\(rs\) \? rs\.map\(\(r\) => \(\{ id: r\.id, name: r\.name, enabled/.test(sync) && /^\s+automod,$/m.test(sync));
}

console.log("\n# Rule 1.3 and the changelog");
{
  const C = JSON.parse(R("src/live/part3_content.js").replace(/^CG\.CONTENT = /, "").replace(/;\s*$/, ""));
  let s; for (const ch of C.rulebook.chapters) for (const x of ch.sections) if (x.id === "1.3") s = x;
  const p = s.paragraphs[2];
  A("Rule 1.3 says who may be barred from tagging", /The league office may assign a member the Disabled Tagging role\./.test(p));
  A("...what such a member shall not do", /shall not mention any member or role, or send a server-wide ping, in any channel of the server/.test(p));
  A("...that the server blocks it and reports it", /the server blocks any such message and reports it to the league office/.test(p));
  A("...that every other member holds Can Tag, which grants nothing else", /Every other member holds the Can Tag role, a label that carries no other permission/.test(p));
  A("...and that a reply ping is still a mention the server cannot block", /cannot block/.test(p));
  A("the rule text keeps the house style", !/[—–]| - /.test(p));
  const e = C.rulebook.changelog.find((c) => c.version === "5.68");
  A("5.68 has its entry", !!e && /Disabled Tagging/.test(JSON.stringify(e)) && !/[—–]| - /.test(JSON.stringify(e)));
  const s2 = R("src/s2/js/rulebook.js");
  A("the Season 2 site's rulebook carries the same text", s2.includes("The league office may assign a member the Disabled Tagging role."));
}
console.log(ok ? "\nall passed" : "\nFAILED");
process.exit(ok ? 0 : 1);
