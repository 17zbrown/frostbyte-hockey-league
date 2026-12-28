/* v6.21 (2026-12-29): the discord-sync sweep failed on every pass from 2026-12-28 02:14 UTC at the latest
   (rl_discord-sync_result ok false, errCount 1): its unban call, DELETE /guilds/<guild>/bans/<member>, came back
   400 code 50109 "The request body contains invalid JSON". Every Discord helper sent Content-Type: application/json
   on every call, a body-less DELETE or PUT included, and Discord refuses that on the ban route. So a site Unban
   never lifted the member's Discord ban. Now one shared builder, discordRequest in shared/discord-links.cjs, sends
   the JSON Content-Type only with a body, and every helper that talks to Discord (the five Edge jobs' helpers, the
   gateway bot's three and the interactions function's) builds its request with it.
   The member that unban was for had never been banned on the site: the Discord ban was placed by hand. Commissioner,
   2026-12-29: "do not lift any current bans" and "if someone is banned via discord manually, do not override it". So
   every ban the sweep places now carries the league's reason, and the sweep lifts only a ban that carries it: a hand
   ban, and every ban placed before v6.21, stays until it is lifted in Discord (Rule 7.7, paragraph 4).
   Run: node tools/discord-request-v621.test.cjs */
const fs = require("fs"), path = require("path");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 220))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const { discordRequest } = require("../shared/discord-links.cjs");
const J = (x) => JSON.stringify(x);
const AUTH = { Authorization: "Bot t", "User-Agent": "ua" };

console.log("# the shared builder");
{
  const del = discordRequest("DELETE", AUTH);
  A("a body-less DELETE (the unban) carries no Content-Type", !Object.keys(del.headers).some((k) => /content-type/i.test(k)), J(del));
  A("...and no body at all", !("body" in del), J(del));
  A("...but keeps the caller's Authorization and User-Agent", del.headers.Authorization === "Bot t" && del.headers["User-Agent"] === "ua" && del.method === "DELETE");
  const put = discordRequest("PUT", AUTH, undefined);
  A("a body-less PUT (a role add) carries no Content-Type either", !("Content-Type" in put.headers) && !("body" in put), J(put));
  A("a null body counts as none", !("Content-Type" in discordRequest("PATCH", AUTH, null).headers));
  const ban = discordRequest("PUT", AUTH, { delete_message_seconds: 0 });
  A("a call with a body declares JSON and sends it serialized", ban.headers["Content-Type"] === "application/json" && ban.body === J({ delete_message_seconds: 0 }), J(ban));
  A("an empty object is still a body (Discord reads {} as JSON)", discordRequest("PATCH", AUTH, {}).body === "{}");
  A("the caller's headers object is never mutated", (() => { const a = { ...AUTH }; discordRequest("POST", a, { x: 1 }); return J(a) === J(AUTH); })());
}

console.log("\n# every Discord helper builds its request with it");
const HELPERS = [
  ["jobs/discord-sync.js", "../shared/discord-links.cjs"],
  ["jobs/discord-welcome.js", "../shared/discord-links.cjs"],
  ["jobs/discord-scheduler.js", "../shared/discord-links.cjs"],
  ["jobs/lfg-timers.js", "../shared/discord-links.cjs"],
  ["bot/handlers.mjs", "../shared/discord-links.cjs"],
  ["bot/role-sync.mjs", "../shared/discord-links.cjs"],
  ["bot/dms.mjs", "../shared/discord-links.cjs"],
  ["netlify/functions/discord-interactions.js", "../../shared/discord-links.cjs"],
];
for (const [file, from] of HELPERS) {
  const src = R(file);
  const imp = new RegExp("import \\{[^}]*\\bdiscordRequest\\b[^}]*\\} from \"" + from.replace(/\./g, "\\.") + "\"");
  A(file + " imports discordRequest from the shared module", imp.test(src));
  A(file + " calls it for its Discord REST call", /discordRequest\(method, /.test(src));
}
{
  const sync = R("jobs/discord-sync.js");
  A("discord-sync keeps its multipart branch (a sticker upload is not JSON)", /form \? \{ method, headers: auth, body \} : discordRequest\(method, auth, body\)/.test(sync));
  A("discord-sync's unban is a body-less DELETE (a reason header, no body)", /dApi\("DELETE", `\/guilds\/\$\{GUILD\}\/bans\/\$\{m\.discord_id\}`, undefined, "Expulsion lifted on the site"\);/.test(sync));
  A("the run report counts bans, unbans and bans kept", /banned: sum\.banned \|\| 0, unbanned: sum\.unbanned \|\| 0, bansKept: sum\.bansKept \|\| 0,/.test(sync));
}

console.log("\n# the sweep lifts only the bans the league placed (commissioner, 2026-12-29)");
{
  const sync = R("jobs/discord-sync.js");
  const m = sync.match(/const LEAGUE_BAN_REASON = "([^"]+)";/);
  A("one league ban reason is declared", !!m && sync.split("const LEAGUE_BAN_REASON").length === 2);
  A("...short enough for Discord's audit-log reason (1 to 512 characters, URL-encoded)", !!m && encodeURIComponent(m[1]).length <= 512);
  A("...and in the house style (no dashes)", !!m && !DASHES.test(m[1]) && !/ - /.test(m[1]));
  A("dApi sends a reason as X-Audit-Log-Reason, URL-encoded", /async function dApi\(method, path, body, reason\)/.test(sync) && /if \(reason\) auth\["X-Audit-Log-Reason"\] = encodeURIComponent\(reason\);/.test(sync));
  A("every ban the sweep places carries the league reason", /dApi\("PUT", `\/guilds\/\$\{GUILD\}\/bans\/\$\{m\.discord_id\}`, \{ delete_message_seconds: 0 \}, LEAGUE_BAN_REASON\)/.test(sync)
    && (sync.match(/dApi\("PUT", `\/guilds\/[^`]*\/bans\//g) || []).length === 1);
  A("the ban list keeps each ban's reason", /const guildBans = new Map\(\);/.test(sync) && /guildBans\.set\(String\(b\.user\.id\), b\.reason \|\| null\)/.test(sync));
  const block = (sync.match(/if \(guildBans\.has\(String\(m\.discord_id\)\)\) \{\n\s*if \(guildBans\.get\(String\(m\.discord_id\)\) === LEAGUE_BAN_REASON\) \{[\s\S]*?\} else sum\.bansKept = \(sum\.bansKept \|\| 0\) \+ 1;\n\s*\}/) || [""])[0];
  A("a site-unbanned member's Discord ban is lifted only when it carries the league reason", !!block && /dApi\("DELETE"/.test(block));
  A("...any other ban (by hand in Discord, or from before v6.21) is kept and counted, never lifted", /\} else sum\.bansKept/.test(block));
  A("the sweep has one ban DELETE, and it is that one", (sync.match(/dApi\("DELETE", `\/guilds\/[^`]*\/bans\//g) || []).length === 1);
}

console.log("\n# nothing else declares JSON on a call that may carry no body");
{
  /* The only Bot-authorized requests left that write the JSON header by hand are message POSTs that always carry a
     body (a new message). Anything else must go through discordRequest. */
  const ALLOWED = new Set(["bot/staff-alerts.mjs", "bot/club-notices.mjs", "jobs/discord-scheduler.js", "netlify/functions/pickup-import.js"]);
  const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === "node_modules" ? [] : walk(path.join(d, e.name))) : /\.(c|m)?js$/.test(e.name) ? [path.join(d, e.name)] : []);
  const files = ["bot", "jobs", "edge", "shared", "netlify/functions"].flatMap(walk);
  const stray = [];
  for (const f of files) {
    const lines = R(f).split("\n");
    lines.forEach((l, i) => {
      if (/Bot \$\{/.test(l) && /"Content-Type": "application\/json"/.test(l)) {
        if (!ALLOWED.has(f.split(path.sep).join("/"))) stray.push(f + ":" + (i + 1));
        else if (!/method: "POST"|const head = /.test(l)) stray.push(f + ":" + (i + 1) + " (not a message POST)");
      }
    });
  }
  A("no other hand-written JSON header beside a bot token", stray.length === 0, stray.join(", "));
  const sched = R("jobs/discord-scheduler.js");
  A("the scheduler's hand-written header is only for its message POSTs", /const url = `https:\/\/discord\.com\/api\/v10\/channels\/\$\{channelId\}\/messages`;\n  const head = \{ Authorization: `Bot \$\{BOT\}`, "User-Agent": UA, "Content-Type": "application\/json" \};/.test(sched));
}

console.log("\n# the rulebook and the changelog");
{
  const CG = {}; new Function("CG", R("src/live/part3_content.js"))(CG);
  const rb = CG.CONTENT.rulebook;
  const r77 = rb.chapters.flatMap((c) => c.sections || []).find((x) => x.id === "7.7") || {};
  const p = (r77.paragraphs || []).join("\n");
  A("Rule 7.7: lifting an expulsion on the site lifts the Discord ban the league placed", p.includes("When the expulsion is lifted on the site, the league lifts the Discord ban that it placed for it."));
  A("...a ban placed in the Discord by hand, or by the league before December 29, 2026, stands until lifted in the Discord", p.includes("A ban placed directly in the Discord, and a Discord ban the league placed before December 29, 2026, stands until it is lifted in the Discord, even when the member's Discord account is linked to the site. The league does not lift such a ban."));
  A("...and the old rule (a hand ban does not stand) is gone", !/does not stand, because the site holds/.test(J(rb.chapters)));
  const s2rb = R("src/s2/js/rulebook.js");
  A("the Season 2 site's rulebook carries the new Rule 7.7 too", s2rb.includes("The league does not lift such a ban.") && !s2rb.includes("does not stand, because the site holds"));
  const e = rb.changelog.find((c) => c.version === "6.21") || {};   /* by version: a later release takes changelog[0] */
  A("the changelog has its 6.21 entry", typeof e.summary === "string" && Array.isArray(e.items) && e.items.length > 0);
  A("...that says a ban placed by hand in Discord now stays", /Discord/.test(J(e)) && /by hand/.test(J(e)) && /7\.7/.test(J(e)));
  A("...with no dashes and no gendered pronouns", !DASHES.test(J(e)) && !/\b(he|his|him|she|her)\b/i.test(J(e)));
}

console.log(fail ? `\n${fail} of ${n} FAILED` : `\nall ${n} passed`);
process.exit(fail ? 1 : 0);
