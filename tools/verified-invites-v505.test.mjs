// v5.05: only members who completed the Discord's onboarding may create invites. Commissioner, 2026-12-02: "allow anyone
// to invite people to the discord server", then before that shipped: "Only allow members to send invites after they have
// completed the server's onboarding process." and "The role name should be \"Verified\"". Run: node tools/verified-invites-v505.test.mjs
//
// What it pins: @everyone and Not Signed Up still lose Create Invite; the Verified role is born with Create Invite and
// nothing else and is set back to exactly that every sweep; the sweep's own pass gives Verified to a member whose Discord
// flag COMPLETED_ONBOARDING is set (once past the ten-minute join wait) and takes it from one whose flag is not, one role
// at a time, never a bot; Verified is not a managed role, so the other passes and the bot leave it alone; Rule 1.3 says it.
// Every behavior is RUN against a stubbed transport: nothing leaves this process.
process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";
process.env.DISCORD_GUILD_ID ||= "guild1";

import fs from "node:fs";

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x !== undefined && !p ? "  : " + x : ""}`); };
const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
let calls = [];
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url), m = (opts.method || "GET").toUpperCase();
  if (u.includes("discord.com/api")) { calls.push({ m, path: u.split("/api/v10")[1], body: opts.body ? JSON.parse(opts.body) : null }); return m === "DELETE" || m === "PUT" ? new Response(null, { status: 204 }) : J({}); }
  return J([]);
};
const R = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const roles = await import(new URL("../shared/roles.mjs", import.meta.url).pathname);
const I = (await import(new URL("../jobs/discord-sync.js", import.meta.url).pathname))._internals;
const INVITE = 1n, EMBED = 1n << 14n, ATTACH = 1n << 15n, FULL = (1n << 40n) - 1n;

console.log("# the role");
A("its name is Verified", roles.ONBOARDED === "verified" && roles.COMPLETED_ONBOARDING === 2);
A("it is not a managed role, so the linked pass, the unlinked pass and the bot leave it alone", !roles.MANAGED_STATIC.map((n) => n.toLowerCase()).includes("verified"));
A("it is born with Create Invite and nothing else", I.rolePermissionsAtBirth("Verified", [{ id: "guild1", permissions: String(FULL) }]) === "1");
A("other new roles are still born without Create Invite", (BigInt(I.rolePermissionsAtBirth("Goalie", [{ id: "guild1", permissions: String(FULL) }])) & INVITE) === 0n);
const sync = R("jobs/discord-sync.js");
A("the sweep creates it unmentionable and unhoisted", /\["Verified", false\]\]/.test(sync) && /\["Verified", false, false\]/.test(sync));

console.log("\n# its permissions are held at exactly Create Invite; @everyone and Not Signed Up still lose it");
{
  calls = [];
  const rs = [{ id: "guild1", name: "@everyone", permissions: String(FULL) }, { id: "r-v", name: "Verified", permissions: String(FULL) },
    { id: "r-nsu", name: "Not Signed Up", permissions: String(FULL) }];
  await I.enforcePostingPolicy(rs, [], { errors: [] }, { "not signed up": "r-nsu" });
  const p = (id) => { const c = calls.find((x) => x.m === "PATCH" && x.path.endsWith("/roles/" + id)); return c && BigInt(c.body.permissions); };
  A("Verified is set back to Create Invite only", p("r-v") === INVITE, String(p("r-v")));
  A("@everyone still loses Create Invite (and links and attachments)", p("guild1") !== undefined && (p("guild1") & (INVITE | EMBED | ATTACH)) === 0n);
  A("Not Signed Up still loses Create Invite", p("r-nsu") !== undefined && (p("r-nsu") & INVITE) === 0n);
  calls = [];
  await I.enforcePostingPolicy([{ id: "r-v", name: "Verified", permissions: "1" }], [], { errors: [] }, {});
  A("a correct Verified role needs no write", calls.length === 0);
}

console.log("\n# the pass follows Discord's onboarding flag");
{
  calls = [];
  const OLD = "2026-01-01T00:00:00.000Z", NEW = new Date(Date.now() - 60e3).toISOString();
  const mem = (id, flags, roles, joined = OLD, bot = false) => [id, { user: { id, bot }, flags, roles, joined_at: joined }];
  const memberById = new Map([
    mem("done", 2, []), mem("doneHas", 2, ["r-v"]), mem("notDone", 0, ["r-v"]), mem("never", 0, []),
    mem("doneNew", 2, [], NEW), mem("bot", 2, [], OLD, true), mem("startedOnly", 8, ["r-v"])]);
  const sum = { errors: [] };
  await I.syncOnboarded({ memberById, memberListOk: true, roleId: { verified: "r-v" } }, sum, () => false);
  const did = (m, id) => calls.some((c) => c.m === m && c.path === `/guilds/guild1/members/${id}/roles/r-v`);
  A("a member who completed onboarding gets Verified", did("PUT", "done"));
  A("one who already has it is left alone", !calls.some((c) => c.path.includes("/doneHas/")));
  A("one who has not completed it loses it", did("DELETE", "notDone") && did("DELETE", "startedOnly"));
  A("one who never did and has none is left alone", !calls.some((c) => c.path.includes("/never/")));
  A("a member inside the ten-minute join wait waits", !calls.some((c) => c.path.includes("/doneNew/")));
  A("bots are never given it", !calls.some((c) => c.path.includes("/bot/")));
  A("only the one role is touched, never a member's whole role list", calls.every((c) => c.m === "PUT" || c.m === "DELETE"));
  A("it counts what it did", sum.onboardedAdded === 1 && sum.onboardedRemoved === 2);
  const s2 = { errors: [] };
  await I.syncOnboarded({ memberById, memberListOk: true, roleId: {} }, s2, () => false);
  A("a missing role fails loudly", s2.errors.some((e) => /Verified role is missing/.test(e.onboardedPass || "")));
  calls = [];
  await I.syncOnboarded({ memberById, memberListOk: false, roleId: { verified: "r-v" } }, { errors: [] }, () => false);
  A("no member list read, no changes", calls.length === 0);
}

console.log("\n# Rule 1.3 and the changelog");
{
  const C = JSON.parse(R("src/live/part3_content.js").replace(/^CG\.CONTENT = /, "").replace(/;\s*$/, ""));
  let s; for (const ch of C.rulebook.chapters) for (const x of ch.sections) if (x.id === "1.3") s = x;
  A("Rule 1.3 says who may create invites", /Only a member who has completed the Discord server's onboarding may create invites to the server\./.test(s.paragraphs[3]) &&
    /receives the Verified role, which carries the permission to create invites and no other/.test(s.paragraphs[3]));
  const e = C.rulebook.changelog.find((c) => c.version === "5.05");
  A("5.05 has its entry", !!e && /Verified/.test(JSON.stringify(e)) && !/[—–]| - /.test(JSON.stringify(e)));
}
console.log(ok ? "\nall passed" : "\nFAILED");
process.exit(ok ? 0 : 1);
