/* v5.75: a member who wears Disabled Tagging cannot tag anyone through the league's bot either.
   Run: node tools/kick-no-tag-v575.test.mjs

   Commissioner, 2026-12-17: "If a player has the "Disabled Tagging" role, they should not be able to tag members or roles
   at all." v5.68 blocks their own messages (the AutoMod rule). /kick is the one slash command that names a member, and its
   proposal pings the player named and the other captain, so a captain wearing the role pings nobody (fail closed when the
   role id cannot be read). This pins the rule, the wiring, Rule 1.3 and the changelog entry. */
process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";
import fs from "fs";
import { fileURLToPath } from "url";

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };
const REPO = fileURLToPath(new URL("..", import.meta.url));
const R = (f) => fs.readFileSync(REPO + f, "utf8");
const { _internals: I } = await import(REPO + "netlify/functions/discord-interactions.js");
const src = R("netlify/functions/discord-interactions.js");

console.log("\n# the kick proposal's pings follow Disabled Tagging");
{
  const as = (roles) => ({ member: { user: { id: "capA" }, roles } });
  const m = (roles, tag) => JSON.stringify(I.kickMentions(as(roles), tag, "p7", "capB"));
  A("a captain without the role pings the player named and the other captain", m(["r-player"], "r-dt") === JSON.stringify({ users: ["p7", "capB"] }));
  A("a captain wearing Disabled Tagging pings nobody", m(["r-player", "r-dt"], "r-dt") === JSON.stringify({ parse: [] }));
  A("a role id that could not be read pings nobody (fail closed)", m(["r-player"], null) === JSON.stringify({ parse: [] }));
  A("an interaction with no member (a DM) pings nobody it is not sure of", JSON.stringify(I.kickMentions({}, null, "p7", "capB")) === JSON.stringify({ parse: [] }));
  A("the role id is the one the sweep keeps on file", I.TAG_ROLE_KEY === "discord_disabled_tagging_role_id"
    && /const TAG_ROLE_KEY = "discord_disabled_tagging_role_id";/.test(R("jobs/discord-sync.js")));
}

console.log("\n# wiring");
{
  const k = src.slice(src.indexOf("async function handleKick("), src.indexOf("async function handleKick(") + 2600);
  A("/kick reads the role id once the player is named", /if \(!targetId\) return ephemeral\([^\n]+\n\s+const tagRoleId = await sbGetConfig\(TAG_ROLE_KEY\);/.test(k));
  A("...and its proposal takes its pings from kickMentions", /allowed_mentions: kickMentions\(interaction, tagRoleId, targetId, out\.otherCaptain\),/.test(k));
  A("no proposal pings the named player directly any more", !/allowed_mentions: \{ users: \[targetId, out\.otherCaptain\] \}/.test(src));
  A("/kick is still the only command that takes a member (option type 6)", (R("jobs/discord-sync.js").match(/type: 6,/g) || []).length === 1);
}

console.log("\n# Rule 1.3 and the changelog");
{
  const C = JSON.parse(R("src/live/part3_content.js").replace(/^CG\.CONTENT = /, "").replace(/;\s*$/, ""));
  let s; for (const c of C.rulebook.chapters) for (const x of c.sections) if (x.id === "1.3") s = x;
  const RULE = "The league’s bot does not mention anyone on such a member’s behalf.";
  A("Rule 1.3 says the bot does not tag for such a member", s.paragraphs[2].includes("reports it to the league office. " + RULE));
  const e = C.rulebook.changelog.find((c) => c.version === "5.75");
  const j = JSON.stringify(e || {});
  A("5.75 has its entry", !!e && /kick/i.test(j) && /Disabled Tagging/.test(j) && /Rule 1\.3/.test(j));
  A("...with no dashes", !/[—–]| - /.test(j));
  A("the Season 2 site's rulebook carries the same text", R("src/s2/js/rulebook.js").includes(RULE));
}

console.log(ok ? "\nall passed" : "\nFAILED");
process.exit(ok ? 0 : 1);
