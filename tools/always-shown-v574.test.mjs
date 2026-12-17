/* v5.74: #rules and #news are always shown, like #games (v5.69). Run: node tools/always-shown-v574.test.mjs

   Commissioner, 2026-12-17, asked whether #rules and #news should stay hidden as Server Guide resource pages: "Unhide
   them too", the option reading "Remove their resource pages as well, so they always show in the channel list like
   #games". Their resource pages (and #games's) were removed by hand that day; bots cannot edit the guide. This pins: the
   three rooms ruled always shown, the sweep's guard naming each one the guide hides (and none it does not), Rule 1.3 and
   the changelog entry. Both rooms were already onboarding defaults. */
process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";
process.env.DISCORD_GUILD_ID ||= "guild1";
import fs from "fs";
import { fileURLToPath } from "url";

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };
const REPO = fileURLToPath(new URL("..", import.meta.url));
const R = (f) => fs.readFileSync(REPO + f, "utf8");

const G = "guild1";
let guide, calls;
const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
globalThis.fetch = async (url, opts = {}) => {
  calls.push({ m: (opts.method || "GET").toUpperCase(), u: String(url) });
  if (String(url).endsWith(`/guilds/${G}/new-member-welcome`)) return J(guide);
  return J({});
};
const I = (await import(REPO + "jobs/discord-sync.js"))._internals;
const chans = ["welcome", "rules", "website", "games", "news"].map((name, i) => ({ id: "c" + i, name, type: 0 }));
const res = (name) => ({ channel_id: chans.find((c) => c.name === name).id, title: name, description: "", emoji: null });

console.log("\n# #rules, #games and #news are ruled always shown");
{
  A("the three rooms, and only those", JSON.stringify(I.ALWAYS_SHOWN) === JSON.stringify(["rules", "games", "news"]));
  A("all three are onboarding defaults, so every member who onboards has them", I.ALWAYS_SHOWN.every((n) => I.ONBOARDING_DEFAULTS.includes(n)));
}

console.log("\n# the guard names every ruled room the guide hides, and nothing else");
{
  calls = []; guide = { enabled: true, resource_channels: [res("rules"), res("welcome"), res("news")] };
  let sum = { errors: [] };
  await I.keepAlwaysShown(chans, sum);
  const msg = (sum.errors[0] || {}).alwaysShown || "";
  A("#rules and #news as resource pages fail the run, one error naming both", sum.errors.length === 1 && /#rules, #news/.test(msg), msg);
  A("...not #welcome, which nobody ruled on", !/#welcome/.test(msg));
  A("...in the plural", /takes them out of every channel list; remove those resource pages by hand/.test(msg));
  A("...and with no dashes", !/[—–]| - /.test(msg));
  A("it only reads", calls.every((c) => c.m === "GET"));
  guide = { enabled: true, resource_channels: [res("news")] };
  sum = { errors: [] }; await I.keepAlwaysShown(chans, sum);
  A("one room hidden reads in the singular", /#news as a resource page, so Discord takes it out of every channel list; remove that resource page by hand/.test((sum.errors[0] || {}).alwaysShown || ""));
  guide = { enabled: true, resource_channels: [] };
  sum = { errors: [] }; await I.keepAlwaysShown(chans, sum);
  A("a guide with no resource pages (the server since 2026-12-17) is clean", sum.errors.length === 0);
}

console.log("\n# Rule 1.3 and the changelog");
{
  const C = JSON.parse(R("src/live/part3_content.js").replace(/^CG\.CONTENT = /, "").replace(/;\s*$/, ""));
  let s; for (const c of C.rulebook.chapters) for (const x of c.sections) if (x.id === "1.3") s = x;
  const RULE = "The rules channel and the news channel are likewise always shown in the channel list of every member.";
  A("Rule 1.3 says #rules and #news are always shown", s.paragraphs[0].includes(RULE));
  A("...right after the games channel's sentence", s.paragraphs[0].includes("is always shown in the channel list of every member. " + RULE));
  const e = C.rulebook.changelog.find((c) => c.version === "5.74");
  const j = JSON.stringify(e || {});
  A("5.74 has its entry", !!e && /rules channel/i.test(j) && /news channel/i.test(j) && /Rule 1\.3/.test(j));
  A("...with no dashes", !/[—–]| - /.test(j));
  A("the Season 2 site's rulebook carries the same text", R("src/s2/js/rulebook.js").includes(RULE));
}

console.log(ok ? "\nall passed" : "\nFAILED");
process.exit(ok ? 0 : 1);
