/* v5.50: the Drop-In cards never show a member's console name. Rule 1.1 shows the console name (profiles.platform_gamertag)
   only to the member, their club's management and league staff; the Drop-In queue card posts in the public #drop-ins
   channel, and both of its readers (the pickup bot, netlify/functions/discord-interactions.js, and the lobby clock,
   jobs/lfg-timers.js) fell back to the console name for a member with no EA ID on file. v5.48 closed the column to the
   API roles, but these two read with the service role, so the leak stayed until this change. Now one rule,
   shared/drop-in-names.cjs, decides what follows a member's mention: the EA ID, else the site name (gamertag, else
   display_name) marked "(site name)", always inside inline code. This drives the shared rule, the bot's reader and
   cards, and the real lobby clock against a stubbed network that offers every console name, and checks none is posted.
   Run: node tools/dropin-card-name-v550.test.cjs */
const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let fails = 0, n = 0;
function A(name, cond, extra) {
  n++;
  if (cond) console.log("  ok  " + name);
  else { fails++; console.log("  FAIL " + name + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 300) : "")); }
}

process.env.SUPABASE_URL = "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "k";
process.env.DISCORD_BOT_TOKEN = "t";
process.env.DISCORD_PUBLIC_KEY = process.env.DISCORD_PUBLIC_KEY || "0".repeat(64);

const { DROP_IN_NAME_COLUMNS, dropInTag, DROP_IN_NAMES_FOOTER } = require("../shared/drop-in-names.cjs");

/* Four members as the database holds them. Every one has a console name, and the stub hands it back even though no
   reader asks for it, so a reader that ever looked at it again would show it. */
const SECRET = /Secret/;
const ROWS = [
  { discord_id: "d1", ea_id: "IceWizard99", platform_gamertag: "XboxSecret1", gamertag: "Ice", display_name: "Disc One" },
  { discord_id: "d2", ea_id: null, platform_gamertag: "PSNSecret2", gamertag: "Site_Two", display_name: "Disc Two" },
  { discord_id: "d3", ea_id: "  ", platform_gamertag: "XboxSecret3", gamertag: null, display_name: "DiscThree" },
  { discord_id: "d4", ea_id: null, platform_gamertag: "XboxSecret4", gamertag: " ", display_name: null },
];

(async () => {
  console.log("# the shared rule: EA ID, else the site name, never the console name");
  A("an EA ID shows in inline code", dropInTag(ROWS[0]) === "`IceWizard99`", dropInTag(ROWS[0]));
  A("no EA ID: the site name, in code and marked", dropInTag(ROWS[1]) === "`Site_Two` (site name)", dropInTag(ROWS[1]));
  A("no EA ID and no gamertag: the display name, the site's own fallback", dropInTag(ROWS[2]) === "`DiscThree` (site name)", dropInTag(ROWS[2]));
  A("nothing but a console name: nothing at all", dropInTag(ROWS[3]) === "", dropInTag(ROWS[3]));
  A("no row: nothing", dropInTag(null) === "" && dropInTag(undefined) === "" && dropInTag({}) === "");
  A("the console name never comes out, whatever else is missing", ROWS.every((p) => !SECRET.test(dropInTag(p))));
  const hostile = dropInTag({ gamertag: "[free](https://evil.example) <@&1> **b** `x`" });
  A("a member's own text stays inside one code span (no link, mention or markdown can render)",
    hostile.startsWith("`[free](https://evil.example) <@&1> **b** 'x'`") && (hostile.match(/`/g) || []).length === 2, hostile);
  A("the readers select exactly four columns, and not the console name",
    DROP_IN_NAME_COLUMNS === "discord_id,ea_id,gamertag,display_name" && !/platform_gamertag/.test(DROP_IN_NAME_COLUMNS));
  A("the footer says what the code names are and what (site name) means",
    /^Names in `code` are EA IDs: search those in NHL/.test(DROP_IN_NAMES_FOOTER) && /\(site name\) marks a player with no EA ID on file/.test(DROP_IN_NAMES_FOOTER));
  A("...in the house style", !/[–—]| - /.test(DROP_IN_NAMES_FOOTER));

  /* One stubbed network for both modules: Supabase answers every profile read with ROWS, Discord records every post. */
  const seen = { profileUrls: [], posts: [] };
  let OPEN = [], ROOMS = [];
  const asJson = (b) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url), m = opts.method || "GET";
    if (u.includes("/rest/v1/profiles")) {
      seen.profileUrls.push(u);
      const ids = decodeURIComponent((u.match(/discord_id=in\.\(([^)]*)\)/) || [])[1] || "").split(",");
      return asJson(ROWS.filter((r) => ids.includes(r.discord_id)));
    }
    if (u.includes("/rest/v1/lfg_lobbies") && m === "GET") {
      if (u.includes("status=eq.open")) return asJson(OPEN);
      if (u.includes("status=in.(captains,drafting,server,done)")) return asJson(ROOMS);
      return asJson([]);
    }
    if (u.includes("/rest/v1/lfg_lobbies")) return asJson([{ id: "x" }]);
    if (u.includes("discord.com")) {
      if (m === "GET") return asJson([{ id: "someone-else-spoke-last" }]);
      if (m === "DELETE") return new Response("", { status: 204 });
      seen.posts.push(JSON.parse(opts.body || "{}"));
      return asJson({ id: "posted" });
    }
    return asJson([]);
  };

  console.log("\n# the pickup bot (netlify/functions/discord-interactions.js)");
  const { _internals: I } = await import(path.join(ROOT, "netlify/functions/discord-interactions.js"));
  const map = await I.sbEaIds(["d1", "d2", "d3", "d4"]);
  const botUrl = seen.profileUrls[seen.profileUrls.length - 1] || "";
  A("it selects the shared columns, never the console name",
    botUrl.endsWith("&select=" + DROP_IN_NAME_COLUMNS) && !/platform_gamertag/.test(botUrl), botUrl);
  A("its map follows the shared rule", map.d1 === "`IceWizard99`" && map.d2 === "`Site_Two` (site name)" && map.d3 === "`DiscThree` (site name)" && !("d4" in map), map);
  const S = (id, pos) => ({ id, name: id.toUpperCase(), pos, at: new Date().toISOString() });
  const queue = JSON.stringify(I.summaryView({ signups: [S("d1", "C"), S("d2", "G"), S("d3", "LW"), S("d4", "RD")] }, map));
  A("the public queue card names each member by EA ID or site name", queue.includes("<@d1> `IceWizard99`") && queue.includes("<@d2> `Site_Two` (site name)") && queue.includes("<@d3> `DiscThree` (site name)"));
  A("...and shows no console name", !SECRET.test(queue));
  A("...and a member with nothing to show is still listed", queue.includes("<@d4>"));
  const done = I.doneView({ state: { captains: ["d1", "d2"], teams: { A: ["d1", "d3"], B: ["d2", "d4"] }, server: "NA Central", code: "123456" } }, map);
  A("the ready card shows no console name and carries the shared footer", !SECRET.test(JSON.stringify(done)) && done.embeds[0].footer.text === DROP_IN_NAMES_FOOTER);

  console.log("\n# the lobby clock (jobs/lfg-timers.js), the real job against the stub");
  const now = new Date().toISOString();
  OPEN = [{ id: "lb1", channel_id: "ch1", message_id: "queue-card-old", updated_at: now, created_at: now,
    state: { signups: [S("d1", "C"), S("d2", "G"), S("d3", "LW"), S("d4", "RD")], captains: [], teams: { A: [], B: [] } } }];
  ROOMS = [{ id: "r1", thread_id: "room1", message_id: "room-card-old", updated_at: now,
    state: { signups: [S("d1", "C"), S("d2", "C"), S("d3", "G"), S("d4", "G")], captains: ["d1", "d2"],
      teams: { A: ["d1", "d3"], B: ["d2", "d4"] }, server: "NA Central", code: "654321" } }];
  seen.profileUrls.length = 0; seen.posts.length = 0;
  const timers = await import(path.join(ROOT, "jobs/lfg-timers.js"));
  const run = await (await timers.default()).json();
  A("the job runs clean", run.ok === true, run.errors);
  A("it reposted the queue card and the room card", run.refreshed === 1 && run.cardsBumped === 1, run);
  A("every profile read selects the shared columns, never the console name",
    seen.profileUrls.length >= 2 && seen.profileUrls.every((u) => u.endsWith("&select=" + DROP_IN_NAME_COLUMNS)), seen.profileUrls);
  const posted = JSON.stringify(seen.posts);
  A("nothing it posted carries a console name", !SECRET.test(posted));
  A("the queue card it posts names members by EA ID or site name",
    posted.includes("<@d1> `IceWizard99`") && posted.includes("<@d2> `Site_Two` (site name)") && posted.includes("<@d3> `DiscThree` (site name)"));
  const card = seen.posts.map((p) => (p.embeds || [])[0]).find((e) => e && /This lobby/.test(e.title || ""));
  A("the room card carries the shared footer", !!card && card.footer.text === DROP_IN_NAMES_FOOTER, card);

  console.log("\n# the source: one definition, no console name");
  const bot = R("netlify/functions/discord-interactions.js"), clock = R("jobs/lfg-timers.js");
  for (const [f, src] of [["discord-interactions.js", bot], ["lfg-timers.js", clock]]) {
    A(f + " never names the console name column", !/platform_gamertag/.test(src));
    A(f + " takes the columns, the rule and the footer from the shared file",
      /import \{ DROP_IN_NAME_COLUMNS, dropInTag, DROP_IN_NAMES_FOOTER \} from "(\.\.\/)+shared\/drop-in-names\.cjs";/.test(src));
    A(f + " has no footer of its own about EA names", !/EA gamertags/.test(src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")));
  }
  const shared = R("shared/drop-in-names.cjs").replace(/\/\*[\s\S]*?\*\//g, "");
  A("the shared rule's code never reads the console name", !/platform_gamertag/.test(shared));
  A("the shared file uses exports.x lines, so ESM imports it by name", /exports\.DROP_IN_NAME_COLUMNS = /.test(shared) && /exports\.dropInTag = /.test(shared) && /exports\.DROP_IN_NAMES_FOOTER = /.test(shared));

  console.log("\n# the Edge job carries it");
  const jobs = JSON.parse(R("edge/jobs.json"));
  A("edge/jobs.json lists the shared file for lfg-timers", jobs.jobs["lfg-timers"].inputs.includes("shared/drop-in-names.cjs"));
  const { bundleJob } = await import(path.join(ROOT, "tools/edge/build.mjs"));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "cghl-dropin-name-"));
  try {
    const b = bundleJob("lfg-timers", out);
    const code = fs.readFileSync(b.outfile, "utf8");
    A("the bundle Supabase runs holds the shared footer", code.includes("(site name) marks a player with no EA ID on file"));
    A("...and never the console name column", !/platform_gamertag/.test(code));
  } catch (e) { A("the lfg-timers bundle builds", false, String(e.message || e)); }
  finally { fs.rmSync(out, { recursive: true, force: true }); }

  console.log("\n# the records");
  const record = R("sql/2026-12-12-private-console-name-v548.sql");
  A("the v5.48 record no longer lists the Drop-In card as open", !/shortcut: the Drop-In card/.test(record) && /Closed in v5\.50/.test(record));
  const raw = R("src/live/part3_content.js");
  const content = JSON.parse(raw.slice("CG.CONTENT = ".length, raw.lastIndexOf(";")));
  const book = JSON.stringify(content.rulebook.chapters || content.rulebook);
  A("Rule 1.1 still keeps the console name from the public (the promise this enforces)",
    /it is shown to the management of the player's club and to league staff rather than publicly/.test(book));
  const e = (content.rulebook.changelog || []).find((c) => c.version === "5.50");
  const t = JSON.stringify(e || {});
  A("5.50 has its changelog entry", !!e);
  A("...naming the Drop-In card, the console name and the site name", /Drop-In/.test(t) && /console name/.test(t) && /site name/.test(t));
  A("...in the house style", !/[–—]| - /.test(t));

  console.log(fails ? "\n" + fails + " of " + n + " FAILED" : "\nall " + n + " passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  FAIL the test crashed: " + (e && e.stack || e)); process.exit(1); });
