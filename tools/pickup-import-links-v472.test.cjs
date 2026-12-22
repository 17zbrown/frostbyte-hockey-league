/* v4.72: where the pickup import page is linked from. Commissioner, 2026-11-30: "Remove the "Import a Pickup game" page
   from the Season dropdown on the site. The only place a link to that page should be displayed is in the automated
   discord messages to custom Pickup Game lobby channels."

   So: the page itself stays (#/pickup-import on the Season 2 site, CG.ROUTES["pickup-import"] on the classic backup),
   no menu, tab, search result or page on either site links to it, and the LFG bot's lobby room messages keep the link:
   the instructions posted when a lobby room is created, the "Lobby ready" view and the room card that lfg-timers keeps at
   the bottom of the room. No database function or app_config text carries the link (checked on production
   2026-11-30: pg_proc, app_config and site_config hold no "pickup-import"). Run: node tools/pickup-import-links-v472.test.cjs */
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let fails = 0;
function A(name, cond, extra) {
  if (cond) console.log("  ok  " + name);
  else { fails++; console.log("  FAIL " + name + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 300) : "")); }
}

/* comments may name the page (the record of where it lives); code may not link it. Block comments and whole-line //
   comments are dropped; a // inside a string (a URL) is left alone, so nothing that renders is hidden from the scan. */
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
function walk(d) {
  const abs = path.join(ROOT, d);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
}
/* v4.78: the page answers to #/drop-in-import too (one name, drop-in, commissioner 2026-12-01), and the same rule holds for
   both addresses: only the bot's lobby room messages link it */
const LINK = /#\/(pickup|drop-in)-import/g;
const linkers = (dirs) => dirs.flatMap(walk).filter((f) => /\.(js|mjs|cjs|html)$/.test(f))
  .map((f) => [f, (strip(R(f)).match(LINK) || []).length]).filter((x) => x[1] > 0);

console.log("\n— the site: no menu, tab, search result or page links to it");
{
  const core = R("src/s2/js/core.js");
  const season = core.slice(core.indexOf('{ id: "season", t: "Season"'), core.indexOf('{ id: "rulebook", t: "Rulebook"'));
  A("the Season menu no longer offers Import a pickup game", season.length > 200 && !/Import a pickup game/.test(season) && !/pickup-import/.test(strip(season)));
  A("...and no tab claims the page (the Season tab's here list drops it)", /here: \["season", "draft", "bidding", "camp"\]/.test(core) && !/here: \[[^\]]*"pickup-import"/.test(core));
  A("...with the ruling quoted where it was removed", /v4\.72: #\/pickup-import left the Season menu/.test(core) && /The only place a link to that page should be displayed/.test(core));
  const model = R("src/s2/js/model.js");
  A("the Season 2 search no longer lists it", !/\["Import a pickup game", "#\/pickup-import"/.test(model) && !/pickup-import/.test(strip(model)));
  const ui = R("src/live/part4_ui.js");
  A("the classic backup's search no longer lists it", !/route:"#\/pickup-import"/.test(ui) && /v4\.72: the pickup import page is not offered in search/.test(ui));
  const site = linkers(["src/s2", "src/live"]);
  A("nothing in either site's code links #/pickup-import", site.length === 0, site);
}

console.log("\n— the page itself stays, for the lobby links");
{
  A("the Season 2 page is still registered", /S2\.page\("pickup-import", \{/.test(R("src/s2/js/pages/office.js")));
  A("...and the classic backup's route", /CG\.ROUTES\["pickup-import"\] = function\(\)\{/.test(R("src/live/part_live.js")));
  A("...and #/pickup-import is not aliased away", !/"pickup-import":\s*(arg|alias|to)\(/.test(R("src/s2/js/core.js")));
}

console.log("\n— Discord: only the LFG bot's lobby room messages link it");
{
  const inter = R("netlify/functions/discord-interactions.js");
  const timers = R("jobs/lfg-timers.js");
  const instr = inter.slice(inter.indexOf("function instructionsEmbed()"), inter.indexOf("const fullSummaryEmbed"));
  /* v6.03: each of the three is a masked link that can be clicked (the bare address was plain text in Discord), under a
     label that does not repeat the address (so the counts below hold). Written plain, with no angle brackets: all three
     sit inside a rich embed, where a link never unfurls */
  A("the instructions posted into a new lobby room link the page", /import the box score on \[the Drop-In import page\]\(https:\/\/chelgamingleague\.com\/#\/drop-in-import\)/.test(instr));
  A("...and they are posted into that room (the channel just created for the lobby)",
    /const ch = await dApi\("POST", `\/guilds\/\$\{guildId\}\/channels`, body\);[\s\S]{0,200}await dApi\("POST", `\/channels\/\$\{ch\.id\}\/messages`, \{[\s\S]{0,160}embeds: \[instructionsEmbed\(\)\]/.test(inter));
  A("the Lobby ready view links it (STATS_HOWTO)", /const STATS_HOWTO =\s*\n\s*"📊 \*\*After the game: entering stats\*\*\\n" \+\s*\n\s*"\[Open the Drop-In import page\]\(https:\/\/chelgamingleague\.com\/#\/drop-in-import\), search your EASHL club/.test(inter)
    && /function doneView\([\s\S]{0,600}\$\{STATS_HOWTO\}/.test(inter));
  A("lfg-timers' room card links it and is posted only into the lobby room",
    /const STATS_HOWTO =\s*\n\s*"📊 \*\*After the game\*\*: \[open the Drop-In import page\]\(https:\/\/chelgamingleague\.com\/#\/drop-in-import\)/.test(timers)
    && /dApi\("POST", `\/channels\/\$\{lo\.thread_id\}\/messages`, \{ embeds: \[roomCardEmbed\(s, ea\)\]/.test(timers));
  const hub = inter.slice(inter.indexOf("const fullSummaryEmbed"), inter.indexOf("/* ---------- state helpers"));
  A("the public #drop-ins summary does not link it", hub.length > 50 && !/(pickup|drop-in)-import/.test(hub));
  A("no lobby message carries the address bare (Discord would not make a link of it)", !/[^/]chelgamingleague\.com\/#\/(pickup|drop-in)-import/.test(strip(inter)) && !/[^/]chelgamingleague\.com\/#\/(pickup|drop-in)-import/.test(strip(timers)));
  const discord = linkers(["jobs", "netlify/functions", "bot", "shared", "edge"]);
  A("no other Discord writer links it: exactly those three messages in those two files",
    discord.length === 2 && discord.some((x) => x[0] === path.join("jobs", "lfg-timers.js") && x[1] === 1)
      && discord.some((x) => x[0] === path.join("netlify", "functions", "discord-interactions.js") && x[1] === 2), discord);
}

console.log("\n— the changelog");
{
  const live = R("src/live/part3_content.js");
  const m = live.match(/"changelog":\[[\s\S]*$/);
  const entry = m && (m[0].match(/\{"version":"4\.72"[^{}]*\}/) || [])[0];
  A("4.72 has its entry", !!entry, (m || [""])[0].slice(0, 120));
  A("...which says where the link went and where it stays", !!entry && /Season menu/.test(entry) && /search/.test(entry) && /lobby/.test(entry));
  A("...in the house style (no em dashes)", !!entry && !/—|–/.test(entry));
}

console.log(fails ? "\n" + fails + " FAILED" : "\nall passed");
process.exit(fails ? 1 : 0);
