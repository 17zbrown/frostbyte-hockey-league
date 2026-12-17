/* v5.69: #games is in every member's channel list. Run: node tools/games-channel-v569.test.mjs

   Commissioner, 2026-12-17: "The 'Games' channel kept reappearing then being removed, i assume by the frequent discord
   sweeps. Make sure that channel is always displayed." No sweep touched it: three days of discord-sync run logs (2,160
   runs) hold no layout, onboarding or reap write, and the room is the July original. The Server Guide listed #games as a
   resource page, which Discord takes out of the channel list (it shows only while opened from the guide), and #games was
   not an onboarding default. This pins: #games is a default and no answer lists it, the build sends it, the sweep's guard
   fails the run while the guide hides it (and only then), the wiring, Rule 1.3 and the changelog entry. */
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
const src = R("jobs/discord-sync.js");

/* the v4.78 layout's public rooms, as in tools/discord-onboarding-v468.test.mjs */
const G = "guild1", VIEW = 1024, SEND = 2048, READ = 65536;
const everyoneRole = { id: G, name: "@everyone", permissions: String(VIEW | SEND | READ) };
const readOnly = [{ id: G, type: 0, allow: String(VIEW | READ), deny: String(SEND) }];
let seq = 100;
const ch = (name, type, overwrites) => ({ id: "c" + seq++, name, type, permission_overwrites: overwrites || [] });
function server() {
  seq = 100;
  return [
    ch("Information", 4), ch("League", 4), ch("General", 4), ch("Drop In Games", 4),
    ...["welcome", "rules", "website", "announcements", "season"].map((n) => ch(n, 0, readOnly)),
    ...["games", "league-moves", "member-departures", "news"].map((n) => ch(n, 0, readOnly)), ch("draft-room", 0),
    ch("general-chat", 0), ch("trash-talk", 0), ch("highlight-reel", 0), ch("player-faq", 15, readOnly),
    ch("league-forums", 15, [{ id: G, type: 0, allow: String(VIEW | READ | SEND), deny: "0" }]), ch("General Voice", 2),
    ch("drop-ins", 0), ch("Game Voice 1", 2), ch("Game Voice 2", 2), ch("Game Voice 3", 2),
  ];
}

/* Discord's Server Guide, as the bot reads it */
let guide, calls;
const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url), m = (opts.method || "GET").toUpperCase();
  calls.push({ m, u });
  if (u.endsWith(`/guilds/${G}/new-member-welcome`)) return typeof guide === "number" ? J({ message: "no" }, guide) : J(guide);
  return J({});
};
const I = (await import(REPO + "jobs/discord-sync.js"))._internals;

console.log("\n# #games is an onboarding default, for every member");
{
  const D = I.ONBOARDING_DEFAULTS;
  A("#games is a default", D.includes("games"));
  A("fifteen defaults, none twice", D.length === 15 && new Set(D).size === 15, String(D.length));
  A("no answer lists it any more (a default needs no answer)", I.ONBOARDING_PROMPTS.every((p) => p.options.every((o) => !o.channels.includes("games"))));
  A("each answer still adds a room of its own", I.ONBOARDING_PROMPTS.every((p) => p.options.every((o) => o.channels.some((c) => !D.includes(c)))));
  const chans = server();
  const b = I.buildOnboarding(chans, [everyoneRole], { guild_id: G, enabled: false, mode: 0, default_channel_ids: [], prompts: [] }, Date.now());
  const gid = chans.find((c) => c.name === "games").id;
  A("the build sends #games among the default channels", b.payload.default_channel_ids.includes(gid));
  A("...and in no answer", b.payload.prompts.every((p) => p.options.every((o) => !(o.channel_ids || []).includes(gid))));
}

console.log("\n# the sweep fails the run while the Server Guide hides #games, and only then");
{
  const chans = server(), id = (n) => chans.find((c) => c.name === n).id;
  const res = (n, title) => ({ channel_id: id(n), title, description: "", emoji: null });
  /* v5.74: the commissioner ruled #rules and #news always shown too ("Unhide them too"); tools/always-shown-v574.test.mjs
     pins those two, so the other resource pages here are rooms nobody has ruled on */
  A("#games is a room ruled always shown", JSON.stringify(I.ALWAYS_SHOWN) === JSON.stringify(["rules", "games", "news"]));

  calls = []; guide = { enabled: true, resource_channels: [res("welcome", "Start here"), res("games", "Games, scores and standings"), res("website", "The website")] };
  let sum = { errors: [] };
  await I.keepAlwaysShown(chans, sum);
  const msg = (sum.errors[0] || {}).alwaysShown || "";
  A("a guide that is on and lists #games as a resource page fails the run", sum.errors.length === 1 && /#games/.test(msg), JSON.stringify(sum.errors));
  A("...saying what to do, by hand (bots cannot edit the guide)", /remove that resource page by hand/.test(msg) && /Server Guide/.test(msg));
  A("...naming only the room ruled always shown, not #welcome or #website", !/#welcome|#website/.test(msg));
  A("...with no dashes", !/[—–]| - /.test(msg));
  A("it only reads: one GET, no write", calls.length === 1 && calls[0].m === "GET");

  guide = { enabled: true, resource_channels: [res("welcome", "Start here"), res("website", "The website")] };
  sum = { errors: [] }; await I.keepAlwaysShown(chans, sum);
  A("once #games is off the guide's resources, the run is clean", sum.errors.length === 0);
  guide = { enabled: false, resource_channels: [res("games", "Games")] };
  sum = { errors: [] }; await I.keepAlwaysShown(chans, sum);
  A("a guide that is switched off hides nothing", sum.errors.length === 0);
  guide = 404;
  sum = { errors: [] }; await I.keepAlwaysShown(chans, sum);
  A("a guide never saved (404) hides nothing", sum.errors.length === 0);
  guide = 403;
  let thrown = "";
  try { await I.keepAlwaysShown(chans, { errors: [] }); } catch (e) { thrown = String(e.message || e); }
  A("a read that fails throws (the sweep reports it), never a pass", /403/.test(thrown), thrown);
}

console.log("\n# wiring");
{
  A("the sweep runs the guard right after the guide switch, with the server's rooms, caught into the run's errors",
    /try \{ await keepWelcomeGuideSwitch\(sum\); \} catch \(e\) \{ sum\.errors\.push\(\{ welcomeGuide: String\(e\.message \|\| e\) \}\); \}\n[^\n]*\n\s*try \{ await keepAlwaysShown\(guildChannels, sum\); \} catch \(e\) \{ sum\.errors\.push\(\{ alwaysShown: String\(e\.message \|\| e\) \}\); \}/.test(src));
  A("the guide switch itself is unchanged", /async function keepWelcomeGuideSwitch\(sum\) \{/.test(src));
}

console.log("\n# Rule 1.3 and the changelog");
{
  const C = JSON.parse(R("src/live/part3_content.js").replace(/^CG\.CONTENT = /, "").replace(/;\s*$/, ""));
  let s; for (const c of C.rulebook.chapters) for (const x of c.sections) if (x.id === "1.3") s = x;
  const RULE = "The games channel, where the league posts the schedule, scores, and standings, is always shown in the channel list of every member.";
  A("Rule 1.3 says #games is always shown to every member", s.paragraphs[0].includes(RULE));
  A("the rule text keeps the house style", !/[—–]| - /.test(s.paragraphs[0]));
  const e = C.rulebook.changelog.find((c) => c.version === "5.69");
  const j = JSON.stringify(e || {});
  A("5.69 has its entry", !!e && /games/i.test(j) && /Server Guide/.test(j) && /Rule 1\.3/.test(j));
  A("...with no dashes", !/[—–]| - /.test(j));
  A("the Season 2 site's rulebook carries the same text", R("src/s2/js/rulebook.js").includes(RULE));
}

console.log(ok ? "\nall passed" : "\nFAILED");
process.exit(ok ? 0 : 1);
