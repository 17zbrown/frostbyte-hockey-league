/* v4.78 (2026-12-01): the Discord server's new layout, declared once in shared/discord-layout.cjs and put in place by the
   sweep (jobs/discord-sync.js ensureLayout and enforceCommunitySettings).
   Run: node tools/discord-layout-v476.test.mjs

   Commissioner, 2026-12-01, after eleven versions of a mockup: "push this new layout to the real discord server including
   the onboarding layout." Along the way: the category order ("move Commissioner and staff categories to be below the
   League category then the front office category goes below staff and above general", Drop In Games next with "the
   custom lobbies" in it, then the club rooms), #pickup-games renamed #drop-ins and #lfg removed, a Game Voice 3,
   #website kept, #league-forums open to everyone and in onboarding, #software-updates in Staff, #member-departures in
   League, and one name for drop-ins everywhere ("yes rename everything").

   This pins: the declaration and its rulings; the sweep on a copy of today's server (every rename in place, every move,
   the staff #draft-room left alone, the order, the webhooks moved, nothing deleted), a second sweep that writes nothing,
   loud failures; Discord's Community settings; the drop-in name in the bot and the site; the shared greeting; the
   rulebook and the changelog. */
process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";
process.env.DISCORD_GUILD_ID ||= "guild1";
import fs from "fs";
import vm from "vm";
import { createRequire } from "module";
import { fileURLToPath } from "url";

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };
/* fileURLToPath, not .pathname: .pathname keeps %20 and the repo path has a space (ENOENT, 2026-12-02). */
const REPO = fileURLToPath(new URL("..", import.meta.url));
const R = (f) => fs.readFileSync(REPO + f, "utf8");
const require = createRequire(import.meta.url);
const L = require(REPO + "shared/discord-layout.cjs");
const DASH = /[—–]| - /;

/* ---- today's server, as diag=guild read it on 2026-12-01 (names, categories, kinds; ids made up) ---- */
const G = "guild1", VIEW = 1024n, SEND = 2048n;
const hidden = [{ id: G, type: 0, allow: "0", deny: "1024" }];
let seq, chans, calls, hooks, cfg, guild, guideResp;
const cat = (name, position) => ({ id: "cat-" + name.toLowerCase().replace(/ /g, "-"), name, type: 4, position, permission_overwrites: [] });
const ch = (name, type, parent, extra) => ({ id: "c" + (seq++), name, type, parent_id: parent, position: seq, permission_overwrites: [], ...(extra || {}) });
function today() {
  seq = 100;
  const C = ["Commissioners", "Staff", "Team Management", "Player Transactions", "Information", "General", "Games", "Pickup Lobbies", "Team Rooms"].map((n, i) => cat(n, i));
  const id = (n) => C.find((c) => c.name === n).id;
  return [...C,
    ...["commissioner-chat", "design-suggestions", "advertisement", "software-updates", "bot-logs"].map((n) => ch(n, 0, id("Commissioners"), { permission_overwrites: hidden })),
    ch("staff-room", 2, id("Staff")), ch("staff-welcome", 0, id("Staff")), ch("staff-general", 0, id("Staff")), ch("staff-casework", 0, id("Staff")),
    /* the Season 1 department room that shares the public room's new name: it must never be taken for it */
    ch("draft-room", 0, id("Staff"), { permission_overwrites: hidden, topic: "Draft Room: draft night and the bidding board." }),
    ch("Management Voice", 2, id("Team Management")), ch("Owners Voice", 2, id("Team Management")),
    ...["management-announcements", "owners-chat", "management-chat", "management-moves", "club-ids"].map((n) => ch(n, 0, id("Team Management"))),
    ch("management-forums", 15, id("Team Management")), ch("mgnt-faq", 15, id("Team Management")), ch("player-abandonment-cases", 15, id("Team Management")),
    ch("free-agency", 0, id("Player Transactions"), { permission_overwrites: hidden }), ch("trade-block", 0, id("Player Transactions"), { permission_overwrites: hidden }),
    ch("transactions", 0, id("Player Transactions")),
    ...["welcome", "member-departures", "rules", "website", "schedule", "standings", "announcements", "news", "season-signups"].map((n) => ch(n, 0, id("Information"))),
    ch("General Voice", 2, id("General")), ...["general-chat", "trash-talk", "highlight-reel", "pickup-games", "lfg", "scouting-links"].map((n) => ch(n, 0, id("General"))),
    ch("league-forums", 15, id("General"), { permission_overwrites: hidden }), ch("player-faq", 15, id("General")),
    ch("Home", 2, id("Games")), ch("Away", 2, id("Games")), ch("Game Voice 1", 2, id("Games")), ch("Game Voice 2", 2, id("Games")),
    ch("game-scores", 0, id("Games")), ch("draft-hub", 0, id("Games")),
    ch("canucks", 0, id("Team Rooms"), { permission_overwrites: hidden }),
  ];
}
function reset() {
  chans = today(); calls = []; cfg = {};
  const games = (n) => chans.find((c) => c.name === n);
  hooks = { 901: { id: "901", channel_id: games("schedule").id }, 902: { id: "902", channel_id: games("standings").id }, 903: { id: "903", channel_id: games("management-moves").id } };
  cfg.discord_schedule_webhook = "https://discord.com/api/web" + "hooks/901/tok1";
  cfg.discord_standings_webhook = "https://discord.com/api/web" + "hooks/902/tok2";
  cfg.discord_mgmt_moves_webhook = "https://discord.com/api/web" + "hooks/903/tok3";
  guild = { id: G, rules_channel_id: "c-old-rules", public_updates_channel_id: "c-staff-welcome-old", safety_alerts_channel_id: null,
    system_channel_id: games("welcome").id, system_channel_flags: 16 | 2, default_message_notifications: 0, explicit_content_filter: 2, verification_level: 3 };
}
const J = (b, s = 200) => (s === 204 ? new Response(null, { status: 204 }) : new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } }));
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url), m = (opts.method || "GET").toUpperCase(), body = opts.body ? JSON.parse(opts.body) : undefined;
  calls.push({ m, u, body });
  if (u.startsWith("https://sb.invalid/rest/v1/app_config")) {
    if (m === "POST") { cfg[body.key] = body.value; return J([], 201); }
    const keys = decodeURIComponent((u.match(/key=in\.\(([^)]*)\)/) || [])[1] || "").split(",");
    return J(keys.filter((k) => k in cfg).map((k) => ({ key: k, value: cfg[k] })));
  }
  const path = u.replace("https://discord.com/api/v10", "");
  let mm;
  if (path === `/guilds/${G}/new-member-welcome`) {
    if (guideResp === 404) return J({ message: "Unknown Guild Home Settings" }, 404);
    if (guideResp === 403) return J({ message: "Missing Access" }, 403);
    return J(guideResp || { enabled: false });
  }
  if ((mm = path.match(/^\/webhooks\/(\w+)$/))) {
    const h = hooks[mm[1]];
    if (!h) return J({ message: "Unknown Webhook" }, 404);
    if (m === "PATCH") { h.channel_id = body.channel_id; return J({ ...h }); }
    return J({ ...h });
  }
  if (path === `/guilds/${G}/channels` && m === "GET") return J(chans);
  if (path === `/guilds/${G}/roles` && m === "GET") return J([{ id: G, name: "@everyone", position: 0, permissions: String(1024 | 2048 | 65536) },
    { id: "r-comm", name: "Commissioner", position: 9, permissions: "8" }, { id: "r-staff", name: "Staff", position: 8, permissions: "0" }]);
  if (path === `/guilds/${G}` && m === "GET") return J({ ...guild });
  /* Discord answers with the new channel; the sweep itself adds it to its list (the stub must not, or it is listed twice) */
  if (path === `/guilds/${G}/channels` && m === "POST") return J({ id: "new" + (seq++), position: 999, permission_overwrites: [], ...body });
  if (path === `/guilds/${G}/channels` && m === "PATCH") { for (const p of body) { const c = chans.find((x) => x.id === p.id); if (c) c.position = p.position; } return J(null, 204); }
  if (path === `/guilds/${G}` && m === "PATCH") { Object.assign(guild, body); return J({ ...guild }); }
  if ((mm = path.match(/^\/channels\/(\w+)$/)) && m === "PATCH") { const c = chans.find((x) => x.id === mm[1]); Object.assign(c, body); return J({ ...c }); }
  if ((mm = path.match(/^\/channels\/(\w+)\/permissions\/(\w+)$/)) && m === "PUT") return J(null, 204);
  return J({});
};

const mod = await import(REPO + "jobs/discord-sync.js");
const I = mod._internals;
const ROLE = { commissioner: "r-comm", staff: "r-staff" };
const writes = () => calls.filter((c) => c.m !== "GET" && c.u.includes("discord.com"));
const named = (n, catName) => chans.filter((c) => c.name === n && (!catName || c.parent_id === chans.find((x) => x.type === 4 && x.name === catName).id));

console.log("— the declaration: one definition of the layout, the commissioner's rulings in it");
{
  A("the categories, top to bottom, in the order the commissioner set",
    L.CATEGORY_LAYOUT.map((c) => c.name).join(" > ") === "Information > League > Commissioners > Staff > Front Office > General > Drop In Games > Clubs",
    L.CATEGORY_LAYOUT.map((c) => c.name).join(" > "));
  A("...each renamed category keeps its old name to be adopted by", L.CATEGORY_LAYOUT.find((c) => c.key === "league").old[0] === "Games"
    && L.CATEGORY_LAYOUT.find((c) => c.key === "front-office").old[0] === "Team Management" && L.CATEGORY_LAYOUT.find((c) => c.key === "drop-in").old[0] === "Pickup Lobbies"
    && L.CATEGORY_LAYOUT.find((c) => c.key === "clubs").old[0] === "Team Rooms");
  const names = (k) => L.CHANNEL_LAYOUT[k].map((c) => c.name);
  A("Information keeps #website and holds #season", JSON.stringify(names("information")) === JSON.stringify(["welcome", "rules", "website", "announcements", "season"]));
  A("League: #games, #league-moves, #member-departures, #news, #draft-room, #training-camp",
    JSON.stringify(names("league")) === JSON.stringify(["games", "league-moves", "member-departures", "news", "draft-room", "training-camp"]));
  A("#software-updates is in Staff, a feed staff read and the commissioners post in",
    names("staff").includes("software-updates") && JSON.stringify(L.CHANNEL_LAYOUT.staff.find((c) => c.name === "software-updates").feed) === JSON.stringify({ readers: ["staff"], posters: ["commissioner"] }));
  A("#league-forums is open to every member", L.CHANNEL_LAYOUT.general.find((c) => c.name === "league-forums").open === true);
  A("Drop In Games: #drop-ins, then Game Voice 1, 2 and 3 (the third is made)", JSON.stringify(names("drop-in")) === JSON.stringify(["drop-ins", "Game Voice 1", "Game Voice 2", "Game Voice 3"])
    && L.CHANNEL_LAYOUT["drop-in"].every((c) => c.type !== 2 || c.create === true));
  const all = Object.values(L.CHANNEL_LAYOUT).flat().map((c) => c.name);
  const gone = ["lfg", "scouting-links", "Home", "Away", "player-abandonment-cases", "staff-welcome", "schedule", "standings", "management-moves", "Owners Voice", "design-suggestions", "advertisement"];
  A("no room the commissioner removed is declared", gone.every((n) => !all.includes(n) && !Object.values(L.CHANNEL_LAYOUT).flat().some((c) => (c.old || []).includes(n))), gone.filter((n) => all.includes(n)).join(","));
  A("no room is declared twice", new Set(all).size === all.length);
  A("the drop-in room and the lobby prefix are one definition: the bot reads them from here",
    L.DROP_IN_CHANNEL === "drop-ins" && L.DROP_IN_ROOM_PREFIX === "drop-in-" && !L.DROP_IN_CHANNEL.startsWith(L.DROP_IN_ROOM_PREFIX)
    && /const PICKUP_CHANNEL = DROP_IN_CHANNEL;/.test(R("netlify/functions/discord-interactions.js"))
    && /name: `\$\{DROP_IN_ROOM_PREFIX\}\$\{shortId\}`/.test(R("netlify/functions/discord-interactions.js")));
  A("nothing in the layout file deletes anything", !/DELETE|discord_reap\s*=/.test(R("shared/discord-layout.cjs").replace(/\/\*[\s\S]*?\*\//g, "")));
}

console.log("\n— the sweep on today's server: renamed and moved in place, nothing deleted, the staff room left alone");
{
  reset();
  const sum = { errors: [] };
  const staffDraft = chans.find((c) => c.name === "draft-room");
  const ids = Object.fromEntries(chans.map((c) => [c.name + "|" + c.parent_id, c.id]));
  await I.ensureLayout(chans, ROLE, sum);
  A("the sweep reports no error", sum.errors.length === 0, JSON.stringify(sum.errors));
  A("no channel or category is deleted", !calls.some((c) => c.m === "DELETE"));
  for (const [catName, was] of [["League", "Games"], ["Front Office", "Team Management"], ["Drop In Games", "Pickup Lobbies"], ["Clubs", "Team Rooms"]])
    A(`${was} is renamed ${catName}, same category`, chans.some((c) => c.type === 4 && c.name === catName && c.id === "cat-" + was.toLowerCase().replace(/ /g, "-")));
  const placed = (n, catName, was) => { const c = named(n, catName); return c.length === 1 && (!was || c[0].id === ids[was]); };
  A("#game-scores is #games, in League, the same channel", placed("games", "League", "game-scores|cat-games"));
  A("#transactions is #league-moves, moved from Player Transactions into League", placed("league-moves", "League", "transactions|cat-player-transactions"));
  A("#news and #member-departures moved into League", placed("news", "League", "news|cat-information") && placed("member-departures", "League", "member-departures|cat-information"));
  A("#draft-hub is #draft-room in League", placed("draft-room", "League", "draft-hub|cat-games"));
  A("...and the Season 1 staff #draft-room is untouched: same name, same category, same topic", staffDraft.parent_id === "cat-staff" && staffDraft.name === "draft-room"
    && staffDraft.topic === "Draft Room: draft night and the bidding board." && !calls.some((c) => c.u.endsWith("/channels/" + staffDraft.id)));
  A("#free-agency is #training-camp in League, still private", placed("training-camp", "League", "free-agency|cat-player-transactions") && named("training-camp")[0].permission_overwrites[0].deny === "1024");
  A("#season-signups is #season in Information", placed("season", "Information", "season-signups|cat-information"));
  A("staff rooms renamed: #staff-chat, #staff-notifications, Staff Voice", placed("staff-chat", "Staff", "staff-general|cat-staff") && placed("staff-notifications", "Staff", "staff-casework|cat-staff") && placed("Staff Voice", "Staff", "staff-room|cat-staff"));
  A("#software-updates moved into Staff", placed("software-updates", "Staff", "software-updates|cat-commissioners"));
  const su = named("software-updates")[0].permission_overwrites;
  const so = (id) => su.find((o) => o.id === id);
  A("...hidden from everyone, staff read but do not post, the commissioners post",
    so(G).deny === "1024" && (BigInt(so("r-staff").allow) & VIEW) === VIEW && (BigInt(so("r-staff").deny) & SEND) === SEND && (BigInt(so("r-comm").allow) & SEND) === SEND);
  A("#trade-block moved into Front Office", placed("trade-block", "Front Office", "trade-block|cat-player-transactions"));
  A("#management-forums is #front-office-help", placed("front-office-help", "Front Office", "management-forums|cat-team-management"));
  A("#pickup-games is #drop-ins, moved into Drop In Games", placed("drop-ins", "Drop In Games", "pickup-games|cat-general"));
  A("Game Voice 1 and 2 moved into Drop In Games, Game Voice 3 made there", placed("Game Voice 1", "Drop In Games") && placed("Game Voice 2", "Drop In Games") && placed("Game Voice 3", "Drop In Games")
    && calls.filter((c) => c.m === "POST" && c.u.endsWith(`/guilds/${G}/channels`)).length === 1);
  const lf = named("league-forums")[0].permission_overwrites.find((o) => o.id === G);
  A("#league-forums is opened: everyone reads, posts and replies", lf && BigInt(lf.allow) === I.OPEN_EVERYONE_ALLOW && lf.deny === "0");
  A("the rooms the layout drops are still there, for the approved reap", ["lfg", "scouting-links", "Home", "Away", "schedule", "standings", "management-moves", "player-abandonment-cases"].every((n) => named(n).length === 1));
  const order = chans.filter((c) => c.type === 4).sort((a, b) => a.position - b.position).map((c) => c.name);
  A("the categories are in the declared order, the emptied one last", order.join(" > ") === "Information > League > Commissioners > Staff > Front Office > General > Drop In Games > Clubs > Player Transactions", order.join(" > "));
  const inCat = (catName, kinds) => chans.filter((c) => c.parent_id === chans.find((x) => x.type === 4 && x.name === catName).id && kinds.includes(c.type)).sort((a, b) => a.position - b.position).map((c) => c.name);
  A("inside League the declared rooms come in order", inCat("League", [0, 5, 15]).join(",") === "games,league-moves,member-departures,news,draft-room,training-camp", inCat("League", [0, 5, 15]).join(","));
  A("...and in Drop In Games, voice in order after the text rooms", inCat("Drop In Games", [2]).join(",") === "Game Voice 1,Game Voice 2,Game Voice 3" && inCat("Drop In Games", [0]).join(",") === "drop-ins");
  A("the schedule and standings webhooks moved into #games, the same webhooks", hooks[901].channel_id === named("games")[0].id && hooks[902].channel_id === named("games")[0].id
    && calls.filter((c) => c.m === "PATCH" && /\/webhooks\/90[12]$/.test(c.u)).length === 2);
  A("the seat-change webhook moved into #management-announcements", hooks[903].channel_id === named("management-announcements")[0].id);
  A("...and no webhook address changed or was made", cfg.discord_schedule_webhook.endsWith("/901/tok1") && !calls.some((c) => c.m === "POST" && /webhooks/.test(c.u)));

  calls = [];
  const again = { errors: [] };
  await I.ensureLayout(chans, ROLE, again);
  A("a second sweep over the finished layout writes nothing", writes().length === 0 && again.errors.length === 0, writes().map((c) => c.m + " " + c.u).join(" | "));
}

console.log("\n— loud failures");
{
  reset(); chans.splice(chans.findIndex((c) => c.name === "game-scores"), 1);
  let sum = { errors: [] };
  await I.ensureLayout(chans, ROLE, sum);
  A("a declared room nobody can find is an error naming it, not a skip", sum.errors.some((e) => e.layoutMissing && /\bgames\b/.test(e.layoutMissing)), JSON.stringify(sum.errors));
  A("...and #schedule's webhook is not moved into thin air", sum.errors.some((e) => e.layoutHook === "discord_schedule_webhook"));
  reset(); delete hooks[902];
  sum = { errors: [] };
  await I.ensureLayout(chans, ROLE, sum);
  A("a webhook on file that is gone is an error naming the feed, and none is made", sum.errors.some((e) => e.layoutHook === "discord_standings_webhook" && /gone/.test(e.error))
    && !calls.some((c) => c.m === "POST" && /webhooks/.test(c.u)), JSON.stringify(sum.errors));
  reset();
  chans.find((c) => c.name === "pickup-games").parent_id = "cat-staff";
  sum = { errors: [] };
  await I.ensureLayout(chans, ROLE, sum);
  A("a room is looked for only in its own categories: a #pickup-games under Staff is not taken for #drop-ins", named("pickup-games", "Staff").length === 1 && named("drop-ins").length === 0
    && sum.errors.some((e) => e.layoutMissing && /drop-ins/.test(e.layoutMissing)));
}

console.log("\n— the room's owners follow the new names");
{
  reset();
  await I.ensureLayout(chans, ROLE, { errors: [] });
  calls = [];
  const sum = { errors: [] };
  await I.ensureCommunityChannels(chans, [], ROLE, sum);
  const staffDraft = chans.find((c) => c.name === "draft-room" && c.parent_id === "cat-staff");
  A("the community rooms make nothing new on the finished layout", !calls.some((c) => c.m === "POST" && c.u.endsWith(`/guilds/${G}/channels`)), JSON.stringify(sum.errors));
  A("...never touch the staff #draft-room", !calls.some((c) => c.u.endsWith("/channels/" + staffDraft.id)));
  A("...and store Drop In Games as the category lobby rooms open in", cfg.pickup_lobby_category_id === "cat-pickup-lobbies");
  A("the lobby rooms' category is the renamed Pickup Lobbies (same id), so the bot needs no change of key", chans.find((c) => c.id === "cat-pickup-lobbies").name === "Drop In Games");
  A("a public room is found by name only outside the private categories", /const isPublic = \(c\) => !privateCatIds\.has\(c\.parent_id\);/.test(R("jobs/discord-sync.js"))
    && /c\.name === name && isPublic\(c\)/.test(R("jobs/discord-sync.js")));
  A("the private categories include Front Office and Clubs", I.lockAudienceChannels && /front office\$\|clubs\$/.test(R("jobs/discord-sync.js")));
  A("#season is the sign-up feed under either name, inside Information only", I.INFO_FEEDS.find((f) => f.cfgKey === "discord_signup_webhook").name === "season"
    && JSON.stringify(I.INFO_FEEDS.find((f) => f.cfgKey === "discord_signup_webhook").old) === JSON.stringify(["season-signups"]));
  A("the read-only feeds are #games, #league-moves, #news and #member-departures", JSON.stringify(Object.keys(I.POST_ONLY_FEEDS)) === JSON.stringify(["league-moves", "games", "news", "member-departures"]));
  A("the slash commands say drop-in and #drop-ins, with no dash as punctuation", /description: "Join or start a drop-in game lobby\. Run it in #drop-ins"/.test(R("jobs/discord-sync.js"))
    && !/#pickup-games/.test(R("jobs/discord-sync.js").match(/const GUILD_COMMANDS = \[[\s\S]*?\];/)[0]));
  A("the sweep runs the layout before the rooms' owners, and the Community settings beside the verification level",
    /await ensureLayout\(guildChannels, roleId, sum\);[\s\S]{0,300}await ensureAnnouncements\(guildChannels, roleId, sum\);/.test(R("jobs/discord-sync.js"))
    && /enforceVerificationLevel\(g0, sum\);[\s\S]{0,300}enforceCommunitySettings\(g0, guildChannels, sum\)/.test(R("jobs/discord-sync.js")));
}

console.log("\n— Discord's Community settings");
{
  reset();
  await I.ensureLayout(chans, ROLE, { errors: [] });
  calls = [];
  const sum = { errors: [] };
  await I.enforceCommunitySettings({ ...guild }, chans, sum);
  const p = calls.find((c) => c.m === "PATCH" && c.u.endsWith(`/guilds/${G}`));
  const id = (n, catName) => named(n, catName)[0].id;
  A("the rules channel is #rules", p && p.body.rules_channel_id === id("rules", "Information"));
  A("Community updates and safety alerts go to #bot-logs", p && p.body.public_updates_channel_id === id("bot-logs", "Commissioners") && p.body.safety_alerts_channel_id === id("bot-logs", "Commissioners"));
  A("system messages: #welcome kept, so not rewritten", p && !("system_channel_id" in p.body));
  A("Discord's own join message, setup tips and join stickers off; boost thanks on; a bit the layout does not own is kept",
    p && p.body.system_channel_flags === (1 | 4 | 8 | 16), String(p && p.body.system_channel_flags));
  A("new members notified of mentions only", p && p.body.default_message_notifications === 1);
  A("the media filter already right, so not rewritten", p && !("explicit_content_filter" in p.body));
  A("the write is checked and reported", JSON.stringify(sum.communitySettings) === JSON.stringify(Object.keys(p.body)));
  calls = [];
  await I.enforceCommunitySettings({ ...guild }, chans, { errors: [] });
  A("in place: no write", calls.length === 0);
  let msg = "";
  try { await I.enforceCommunitySettings({ ...guild, default_message_notifications: 0 }, chans.filter((c) => c.name !== "bot-logs"), { errors: [] }); } catch (e) { msg = String(e.message); }
  A("a room it needs is missing: an error naming it, and no write", /no room for updates, safety/.test(msg) && calls.length === 0, msg);
  const real = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => (String(url).endsWith(`/guilds/${G}`) && (opts.method || "") === "PATCH") ? J({ ...guild, default_message_notifications: 0 }) : real(url, opts);
  msg = "";
  try { await I.enforceCommunitySettings({ ...guild, default_message_notifications: 0 }, chans, { errors: [] }); } catch (e) { msg = String(e.message); }
  globalThis.fetch = real;
  A("a write Discord does not keep is an error, never reported as done", /did not take: default_message_notifications/.test(msg), msg);
}

console.log("\n— diag=guild gives ids and where the Community settings point (read-only)");
{
  reset();
  Object.assign(guild, { rules_channel_id: chans.find((c) => c.name === "rules").id, public_updates_channel_id: "gone1" });
  calls = [];
  const d = await mod.ops.diagGuild();
  A("...and it only reads", calls.every((c) => c.m === "GET"));
  A("channels and categories carry their ids", d.channels.every((c) => c.id) && d.categories.every((c) => c.id && c.name));
  A("the Community settings by name, a dangling id said so", d.community.rules === "#rules" && d.community.updates === "(gone: gone1)");
}

console.log("\n— v4.81: diag=guild shows who may post in each room (a Server Guide resource page must be read-only)");
{
  /* commissioner, 2026-12-01: "The announcements channel should be read only so I can add it to the resource pages" */
  reset();
  Object.assign(chans.find((c) => c.name === "announcements"), { permission_overwrites: [
    { id: G, type: 0, allow: String(1024 | 65536), deny: String(2048) }, { id: "r-comm", type: 0, allow: String(2048 | 1024), deny: "0" },
    { id: "u-7", type: 1, allow: String(2048), deny: "0" }] });
  calls = [];
  const d = await mod.ops.diagGuild();
  const row = (n) => d.channels.find((c) => c.name === n);
  A("a room whose @everyone overwrite denies posting reads as not open to everyone", row("announcements").everyoneCanPost === false);
  A("...and names every overwrite that still grants posting, a role by name and a member as (member)",
    JSON.stringify(row("announcements").postAllowedTo) === JSON.stringify(["Commissioner", "(member)"]), JSON.stringify(row("announcements").postAllowedTo));
  A("a room with no overwrite of its own follows @everyone's own permission (open)", row("general-chat").everyoneCanPost === true && row("general-chat").postAllowedTo.length === 0);
  A("a room hidden from @everyone is not open for posting", row("canucks").everyoneCanPost === false);
  A("roles say which are Administrators (they post anywhere whatever the room says)", d.roles.find((r) => r.name === "Commissioner").admin === true && d.roles.find((r) => r.name === "Staff").admin === false);
  /* v4.82: every overwrite by name with its bits named, so two rooms that read the same on posting can still be told apart */
  const ann = row("announcements").overwrites;
  A("v4.82: each overwrite is listed by who it is for, with its allowed and denied bits by name",
    JSON.stringify(ann[0]) === JSON.stringify({ who: "@everyone", allow: ["VIEW_CHANNEL", "READ_MESSAGE_HISTORY"], deny: ["SEND_MESSAGES"] })
    && JSON.stringify(ann[1]) === JSON.stringify({ who: "Commissioner", allow: ["VIEW_CHANNEL", "SEND_MESSAGES"], deny: [] })
    && ann[2].who === "(member)", JSON.stringify(ann));
  A("...a bit with no name is shown by number, never dropped", JSON.stringify(I.PERM_NAMES_OF(String((1n << 60n) | 1024n))) === JSON.stringify(["VIEW_CHANNEL", "bit 60"]));
  A("...and a room with none lists none", Array.isArray(row("general-chat").overwrites) && row("general-chat").overwrites.length === 0);
  A("...and it still only reads", calls.every((c) => c.m === "GET"));
  const c481 = { CG: {} }; vm.createContext(c481); vm.runInContext(R("src/live/part3_content.js"), c481);
  const e481 = c481.CG.CONTENT.rulebook.changelog.find((x) => x.version === "4.81") || {};
  A("the changelog has its 4.81 entry, with no dashes", e481.dateIso === "2026-12-01" && Array.isArray(e481.items) && !DASH.test(JSON.stringify(e481)));
  const e482 = c481.CG.CONTENT.rulebook.changelog.find((x) => x.version === "4.82") || {};
  A("the changelog has its 4.82 entry, with no dashes", e482.dateIso === "2026-12-01" && Array.isArray(e482.items) && !DASH.test(JSON.stringify(e482)));
}

console.log("\n— the greeting: one definition, short only while the Server Guide is live");
{
  const W = require(REPO + "shared/welcome-text.cjs");
  const long = W.welcomeText("u1", { rules: "r1", general: "g1" }, false), short = W.welcomeText("u1", {}, true);
  A("the short greeting points to the Server Guide, as the commissioner approved", short === "🏒 Welcome to the **CGHL**, <@u1>! Everything you need to get started is in the Server Guide, at the top of the channel list.");
  A("the longer one stays until then, linking #rules and #general-chat", /<#r1>/.test(long) && /<#g1>/.test(long) && /#\/register/.test(long));
  A("both say CGHL and use no dash as punctuation", !/Chel Gaming\*\*/.test(long) && /\*\*CGHL\*\*/.test(long) && !DASH.test(long) && !DASH.test(short));
  A("the switch is strict: only \"on\"", W.guideOn("on") && W.guideOn(" ON ") && !W.guideOn("off") && !W.guideOn("") && !W.guideOn(null) && !W.guideOn("yes"));
  for (const f of ["jobs/discord-welcome.js", "bot/handlers.mjs"]) {
    const t = R(f);
    A(`${f} uses the shared greeting and its switch, with no copy of its own`, /from "\.\.\/shared\/welcome-text\.cjs"/.test(t) && /guideOn\(await cfgGet\(WELCOME_GUIDE_KEY\)\)/.test(t) && !/function welcomeText/.test(t));
  }
  const jobs = JSON.parse(R("edge/jobs.json")).jobs;
  A("the Edge bundles list the shared files", jobs["discord-sync"].inputs.includes("shared/discord-layout.cjs") && jobs["discord-sync"].inputs.includes("shared/welcome-text.cjs") && jobs["discord-welcome"].inputs.includes("shared/welcome-text.cjs"));
}

console.log("\n— one name, drop-in: the bot and both sites");
{
  const inter = R("netlify/functions/discord-interactions.js"), timers = R("jobs/lfg-timers.js");
  const strings = (t) => (t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").match(/(["'`])(?:\\.|(?!\1).)*?\1/g) || []).join("\n");
  A("no member-facing string in the bot says pickup", !/[Pp]ickup(?![\w-])/.test(strings(inter).replace(/pickup_lobby_category_id|pickup-import/g, "")) && !/#pickup-games/.test(strings(inter)));
  A("...nor in the lobby clock", !/[Pp]ickup(?![\w-])/.test(strings(timers)));
  A("the bot links the import page at its drop-in address", /chelgamingleague\.com\/#\/drop-in-import/.test(inter) && /chelgamingleague\.com\/#\/drop-in-import/.test(timers));
  const live = R("src/live/part_live.js"), pub = R("src/live/part5a_public.js");
  A("the classic site answers to the drop-in addresses, and the old ones still work", /CG\.ROUTES\["drop-in-import"\] = function\(\)\{ return CG\.ROUTES\["pickup-import"\]\(\); \};/.test(live)
    && /CG\.ROUTES\["drop-in"\] = function\(id\)\{ return CG\.ROUTES\.pickup\(id\); \};/.test(pub) && /CG\.ROUTES\.pickup = function\(id\)\{/.test(pub));
  A("...and labels the stats Drop-in", /\["pickup","Drop-in Stats"\]/.test(pub) && /"Import a drop-in game"/.test(live) && !/"Pickup game"/.test(R("src/live/part4_ui.js")));
  A("the Season 2 site: the import page answers to both names, the game address lands on the drop-in games page",
    /S2\.page\("drop-in-import", S2\.pages\["pickup-import"\]\);/.test(R("src/s2/js/pages/office.js")) && /"drop-in": arg\("#\/pickups\/", "#\/pickups"\)/.test(R("src/s2/js/core.js")));
  A("...says drop-in where members read it", /<h1 class="d-hero">Drop-in games<\/h1>/.test(R("src/s2/js/pages/pickups.js")) && /title: "Import a drop-in game"/.test(R("src/s2/js/pages/office.js")));
  A("...and its internal mode value stayed \"pickup\" (an identifier, not copy)", (R("src/s2/js/pages/gamedesk.js").match(/mode: "pickup"/g) || []).length === 2);
  const site = [live, pub, R("src/live/part7_admin.js"), R("src/live/part9_staffdesks.js"), R("src/s2/js/pages/gamedesk.js"), R("src/s2/js/pages/pickups.js")].join("\n");
  A("no page names a renamed channel by its old name", !/#(game-scores|pickup-games|season-signups|draft-hub|staff-casework|staff-general)\b/.test(strings(site)));
}

console.log("\n— the rulebook, as rendered, and the changelog");
{
  const c = { CG: {} }; vm.createContext(c); vm.runInContext(R("src/live/part3_content.js"), c);
  const rb = c.CG.CONTENT.rulebook;
  const r13 = rb.chapters.flatMap((x) => x.sections || []).find((s) => s.id === "1.3").paragraphs.join(" ");
  A("Rule 1.3 no longer describes #scouting-links", !/scouting-links/.test(r13) && !/Club recruitment has its own channel/.test(r13));
  A("Rule 1.3 says a new member is offered the onboarding question and may skip it",
    /On joining the Discord, a member is offered the server's onboarding question, which asks what brings them to the CGHL; they may answer it or skip it\./.test(r13));
  A("no chapter of the book names a removed or renamed channel", !/#(scouting-links|pickup-games|lfg|game-scores|season-signups|draft-hub)\b/.test(JSON.stringify(rb.chapters)));
  A("the Season 2 site's copy of the book is the same book", /On joining the Discord, a member is offered the server's onboarding question/.test(R("src/s2/js/rulebook.js")) && !/#scouting-links/.test(R("src/s2/js/rulebook.js").split("changelog")[0]));
  const e = rb.changelog.find((x) => x.version === "4.78") || {};
  const j = JSON.stringify(e);
  A("the changelog has its 4.78 entry", typeof e.summary === "string" && Array.isArray(e.items) && e.items.length >= 4 && e.dateIso === "2026-12-01");
  A("...naming Rule 1.3, the onboarding question and the drop-in name", /1\.3/.test(j) && /onboarding/i.test(j) && /drop-in/i.test(j));
  A("...with no dashes and no gendered pronouns", !DASH.test(j) && !/\b(he|his|him|she|her)\b/i.test(j));
  A("...and nothing about the dormant abandonment work", !/abandon/i.test(j));
}

console.log("\n— v4.83: the #welcome greeting follows the Server Guide");
{
  /* commissioner, 2026-12-01: "I think its on now. Double check for me and fix any of my mistakes" (the guide read as off) */
  const W = require(REPO + "shared/welcome-text.cjs");
  reset(); guideResp = { enabled: true };
  let sum = { errors: [] };
  await I.keepWelcomeGuideSwitch(sum);
  A("the guide switched on turns the short greeting on, and says so", cfg[W.WELCOME_GUIDE_KEY] === "on" && sum.welcomeGuide === "on");
  calls = []; sum = { errors: [] };
  await I.keepWelcomeGuideSwitch(sum);
  A("in step: no write on the next sweep", !calls.some((c) => c.m === "POST" && c.u.includes("app_config")) && !("welcomeGuide" in sum));
  guideResp = { enabled: false };
  await I.keepWelcomeGuideSwitch({ errors: [] });
  A("the guide switched off brings the longer greeting back", cfg[W.WELCOME_GUIDE_KEY] === "off");
  reset(); cfg[W.WELCOME_GUIDE_KEY] = "on"; guideResp = 404;
  await I.keepWelcomeGuideSwitch({ errors: [] });
  A("a guide never saved (Discord answers 404) is off", cfg[W.WELCOME_GUIDE_KEY] === "off");
  reset(); cfg[W.WELCOME_GUIDE_KEY] = "on"; guideResp = 403;
  let msg = "";
  try { await I.keepWelcomeGuideSwitch({ errors: [] }); } catch (e) { msg = String(e.message); }
  A("a read that fails leaves the switch as it is and fails the run, never a guess", cfg[W.WELCOME_GUIDE_KEY] === "on" && /403/.test(msg), msg);
  const src = R("jobs/discord-sync.js");
  A("the sweep runs it after onboarding, caught into the run's errors",
    /await ensureOnboarding\(guildChannels, guildRoles, sum\);[^\n]*\n[^\n]*\n\s*try \{ await keepWelcomeGuideSwitch\(sum\); \} catch \(e\) \{ sum\.errors\.push\(\{ welcomeGuide:/.test(src));
  A("both greeting lanes read that same switch", ["jobs/discord-welcome.js", "bot/handlers.mjs"].every((f) => /guideOn\(await cfgGet\(WELCOME_GUIDE_KEY\)\)/.test(R(f))));
  guideResp = undefined;
  const c483 = { CG: {} }; vm.createContext(c483); vm.runInContext(R("src/live/part3_content.js"), c483);
  const e483 = c483.CG.CONTENT.rulebook.changelog.find((x) => x.version === "4.83") || {};
  A("the changelog has its 4.83 entry, with no dashes", e483.dateIso === "2026-12-01" && Array.isArray(e483.items) && /greeting/i.test(JSON.stringify(e483)) && !DASH.test(JSON.stringify(e483)));
}

console.log(`\n${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);
