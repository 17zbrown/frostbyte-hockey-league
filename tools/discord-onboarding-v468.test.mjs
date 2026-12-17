/* v4.68 (2026-11-28): the server's onboarding, declared in jobs/discord-sync.js and kept by the sweep.
   Run: node tools/discord-onboarding-v468.test.mjs

   Commissioner, 2026-11-28: "Can you set up the onboarding settings for the discord server?" The July setup
   (setup=community, 2026-07-25) had exactly five default channels open to @everyone for posting; one of them left the
   server, onboarding fell below Discord's floor (seven default channels, five open for posting) and was off by
   November, and nothing said so. This pins: the declaration inside Discord's limits and the house rules, every public
   channel of today's server reachable for a new member, the build (ids reused, the floor, loud failures), the
   read-back, the sweep's keep-it-in-place loop with its off switch and its 30-minute brake, setup=community, the
   read-only diag, the rule text and the changelog entry. */
process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";
process.env.DISCORD_GUILD_ID ||= "guild1";
import fs from "fs";
import vm from "vm";
import { fileURLToPath } from "url";

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };
/* fileURLToPath, not .pathname: .pathname keeps %20 and the repo path has a space (ENOENT, 2026-12-02). */
const REPO = fileURLToPath(new URL("..", import.meta.url));
const src = fs.readFileSync(REPO + "jobs/discord-sync.js", "utf8");

/* ---- a fixture server shaped like production after the v4.78 layout (shared/discord-layout.cjs); it was the
   2026-11-28 server until the commissioner's go-ahead on 2026-12-01 ---- */
const G = "guild1", VIEW = 1024, SEND = 2048, READ = 65536;
const everyoneRole = { id: G, name: "@everyone", permissions: String(VIEW | SEND | READ) };
const readOnly = [{ id: G, type: 0, allow: String(VIEW | READ), deny: String(SEND) }];
const hidden = [{ id: G, type: 0, allow: "0", deny: String(VIEW) }];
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
    ch("canucks", 0, hidden), ch("owners-chat", 0, hidden),
  ];
}
/* every public channel of the v4.78 layout (shared/discord-layout.cjs). One more exists, "server-hub", of type 20 with no
   category: not a text, voice, forum or announcement channel and not one a member chats in, so it is left out on purpose */
const PUBLIC_TODAY = ["welcome", "rules", "website", "announcements", "season", "games", "league-moves", "member-departures",
  "news", "draft-room", "general-chat", "trash-talk", "highlight-reel", "player-faq", "league-forums", "General Voice",
  "drop-ins", "Game Voice 1", "Game Voice 2", "Game Voice 3"];

/* ---- fetch stub: Discord and Supabase, every call recorded ---- */
let chans, live, calls, cfg, saveBroken, welcomeSaved, readBackBroken, putRefused;
function reset() {
  chans = server(); live = { guild_id: G, enabled: false, mode: 0, default_channel_ids: [], prompts: [] };
  calls = []; cfg = {}; saveBroken = false; welcomeSaved = null; readBackBroken = false; putRefused = false;
}
const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url), m = (opts.method || "GET").toUpperCase(), body = opts.body ? JSON.parse(opts.body) : undefined;
  calls.push({ m, u, body });
  if (u.startsWith("https://sb.invalid/rest/v1/app_config")) {
    if (m === "POST") { if (!saveBroken) cfg[body.key] = body.value; return J([], 201); }
    const k = decodeURIComponent((u.match(/key=eq\.([^&]+)/) || [])[1] || "");
    return J(k in cfg ? [{ value: cfg[k] }] : []);
  }
  if (u.startsWith("https://sb.invalid/rest/v1/teams")) return J([{ name: "Canucks", discord_role_id: "role-canucks" }]);
  const path = u.replace("https://discord.com/api/v10", "");
  if (path === `/guilds/${G}/channels`) return J(chans);
  if (path === `/guilds/${G}/roles`) return J([everyoneRole, { id: "role-canucks", name: "Canucks", permissions: "0" }]);
  if (path === `/guilds/${G}/onboarding`) {
    if (m === "PUT" && putRefused) return J({ message: "Cannot update onboarding while below requirements", code: 350001 }, 400);
    if (m === "PUT") {
      /* Discord assigns ids, sends emoji back as an object, and its order is its own: the shape check must not care */
      live = { guild_id: G, enabled: body.enabled, mode: body.mode, default_channel_ids: [...body.default_channel_ids].reverse(),
        prompts: body.prompts.map((p, i) => ({ ...p, id: "srv-p" + i, options: p.options.map((o, j) => ({ id: o.id || `srv-o${i}${j}`, title: o.title,
          description: o.description, channel_ids: o.channel_ids, role_ids: o.role_ids, emoji: { id: null, name: o.emoji_name, animated: false } })).reverse() })) };
      if (readBackBroken) live.enabled = false;
      return J(live);
    }
    return J(live);
  }
  if (path === `/guilds/${G}/welcome-screen`) {
    if (m === "PATCH") { welcomeSaved = body; return J({ description: body.description, welcome_channels: body.welcome_channels }); }
    return J({ description: "old", welcome_channels: [] });
  }
  /* v4.83: a guide with one to-do and one resource, so the full read can be checked */
  if (path === `/guilds/${G}/new-member-welcome`) return J({ guild_id: G, enabled: false, welcome_message: { author_ids: ["u9"], message: "Hi" },
    new_member_actions: [{ channel_id: chans.find((c) => c.name === "general-chat").id, action_type: 1, title: "Say hi", description: "Post once", emoji: { id: null, name: "👋" } }],
    resource_channels: [{ channel_id: chans.find((c) => c.name === "rules").id, title: "Rulebook", description: "The rules", emoji: null }] });
  if (path.startsWith(`/guilds/${G}/audit-logs`)) return J({ audit_log_entries: [], users: [] });
  if (path.startsWith(`/guilds/${G}/members`)) {
    return J([{ user: { id: "u1", username: "a" }, roles: ["role-canucks"], flags: 2, joined_at: "2026-09-01T00:00:00Z" },
              { user: { id: "u2", username: "b" }, roles: [], flags: 2 }, { user: { id: "u3", username: "c" }, roles: ["role-canucks"], flags: 0 }]);
  }
  return J({});
};

const mod = await import(REPO + "jobs/discord-sync.js");
const I = mod._internals;
const writes = () => calls.filter((c) => c.m !== "GET" && c.u.includes("discord.com"));
const puts = () => calls.filter((c) => c.m === "PUT" && c.u.endsWith("/onboarding"));

console.log("— the declaration sits inside Discord's limits and the house rules");
{
  const P = I.ONBOARDING_PROMPTS, all = [];
  A("at least seven default channels are declared", I.ONBOARDING_DEFAULTS.length >= I.ONBOARDING_FLOOR.defaults, String(I.ONBOARDING_DEFAULTS.length));
  A("the floor is Discord's: seven defaults, five open for posting", I.ONBOARDING_FLOOR.defaults === 7 && I.ONBOARDING_FLOOR.sendable === 5);
  A("at most 15 questions", P.length >= 1 && P.length <= 15);
  for (const p of P) {
    all.push(p.title);
    A(`question "${p.title}" has a title of 1 to 100 characters`, p.title.length >= 1 && p.title.length <= 100);
    A(`...and 1 to 50 answers`, p.options.length >= 1 && p.options.length <= 50);
    A(`...asked while joining`, p.in_onboarding === true);
    A(`...and optional (commissioner, 2026-11-28: "Same, but question optional")`, p.required === false);
    for (const o of p.options) {
      all.push(o.title, o.description);
      A(`answer "${o.title}": title up to 50, description up to 100`, o.title.length <= 50 && o.description.length <= 100);
      A(`...reveals channels only, never roles (the July rule)`, !("roles" in o) && o.channels.length >= 1);
      A(`...adds at least one channel that is not already a default`, o.channels.some((c) => !I.ONBOARDING_DEFAULTS.includes(c)));
    }
  }
  const W = I.WELCOME_SCREEN;
  A("welcome screen: description up to 140, up to 5 channels, each 1 to 50", W.description.length <= 140 && W.channels.length <= 5 && W.channels.every((c) => c.description.length >= 1 && c.description.length <= 50));
  all.push(W.description, ...W.channels.map((c) => c.description));
  A("no em dash, en dash or spaced hyphen in any member-facing text", all.every((t) => !/[—–]| - /.test(t)), all.find((t) => /[—–]| - /.test(t)));
  A("the brand is CGHL, never \"Chel Gaming League\"", all.some((t) => /CGHL/.test(t)) && all.every((t) => !/Chel Gaming League/.test(t)));
  const covered = new Set([...I.ONBOARDING_DEFAULTS, ...P.flatMap((p) => p.options.flatMap((o) => o.channels))]);
  const lost = PUBLIC_TODAY.filter((n) => !covered.has(n));
  A("every public channel on today's server is a default or on an answer, so no new member loses one", !lost.length, lost.join(", "));
  A("no channel is listed twice among the defaults", new Set(I.ONBOARDING_DEFAULTS).size === I.ONBOARDING_DEFAULTS.length);
  A("the dead July channel (#league-suggestions) is gone from the declaration", !covered.has("league-suggestions"));
}

console.log("\n— the build: names to ids, live ids kept, loud on anything it cannot build exactly");
{
  reset();
  const b = I.buildOnboarding(chans, [everyoneRole], live, Date.UTC(2026, 10, 28));
  const id = (n) => chans.find((c) => c.name === n).id;
  A("every default resolves to its channel id, in order", JSON.stringify(b.payload.default_channel_ids) === JSON.stringify(I.ONBOARDING_DEFAULTS.map(id)));
  A("onboarding is turned on in mode 0", b.payload.enabled === true && b.payload.mode === 0);
  /* v4.78: six, one over Discord's five: #league-forums (a forum open for posting) joined the defaults so that locking
     #draft-room on draft night cannot take onboarding below the floor */
  A("the posting floor counts only text and forum channels open to @everyone (six, one to spare)", b.sendable.length === 6 && b.sendable.includes("league-forums") && !b.sendable.includes("General Voice") && !b.sendable.includes("welcome"), b.sendable.join(","));
  const p0 = b.payload.prompts[0];
  A("a new question gets a snowflake id (Discord requires one)", /^\d{17,20}$/.test(p0.id), p0.id);
  A("new answers carry no id, so Discord assigns them", p0.options.every((o) => !("id" in o)));
  A("answers send emoji_name with emoji_id null, never an emoji object (Discord drops it)", p0.options.every((o) => o.emoji_id === null && o.emoji_name && !("emoji" in o)));
  A("answers grant no roles", p0.options.every((o) => Array.isArray(o.role_ids) && !o.role_ids.length));
  const ans = p0.options.find((o) => o.title === "Drop-in games");
  A("answer channels resolve by name, voice channels included", JSON.stringify(ans.channel_ids) === JSON.stringify([id("Game Voice 1"), id("Game Voice 2"), id("Game Voice 3")]));

  const withLive = { ...live, prompts: [{ id: "P-LIVE", title: p0.title, options: [{ id: "O-LIVE", title: "Drop-in games" }] }] };
  const b2 = I.buildOnboarding(chans, [everyoneRole], withLive, Date.now());
  A("a live question keeps its id (the PUT replaces the set)", b2.payload.prompts[0].id === "P-LIVE");
  A("a live answer keeps its id, so members keep their answers", b2.payload.prompts[0].options.find((o) => o.title === "Drop-in games").id === "O-LIVE");

  const throws = (label, mutate, re) => {
    reset(); mutate(chans);
    let msg = "";
    try { I.buildOnboarding(chans, [everyoneRole], live, Date.now()); } catch (e) { msg = String(e.message); }
    A(label, re.test(msg), msg || "did not throw");
  };
  throws("a missing channel is an error that names it", (c) => c.splice(c.findIndex((x) => x.name === "drop-ins"), 1), /drop-ins is missing/);
  throws("a missing answer channel is an error too, never a silent skip", (c) => c.splice(c.findIndex((x) => x.name === "Game Voice 3"), 1), /Game Voice 3 is missing/);
  throws("a default hidden from @everyone is an error (Discord refuses it)", (c) => { c.find((x) => x.name === "draft-room").permission_overwrites = hidden; }, /draft-room is hidden from @everyone/);
  throws("two channels with one name is an error, never a guess", (c) => c.push(ch("rules", 0, readOnly)), /two channels are named rules/);
  throws("below five open for posting is the July failure: refused with the count", (c) => {
    for (const n of ["trash-talk", "highlight-reel"]) c.find((x) => x.name === n).permission_overwrites = readOnly;
  /* v5.69: fifteen defaults since #games joined them (commissioner, 2026-12-17: "Make sure that channel is always
     displayed"); the refusal itself is unchanged */
  }, /needs 7 default channels with 5 open to @everyone for posting; the setup has 15 with 4/);
  let noEveryone = "";
  try { I.buildOnboarding(server(), [], live, Date.now()); } catch (e) { noEveryone = String(e.message); }
  A("no @everyone role in the list is an error", /@everyone role/.test(noEveryone));
  A("everyoneMay: a channel deny beats the base role, an allow beats a base deny",
    !I.everyoneMay({ permission_overwrites: readOnly }, String(VIEW | SEND), SEND) && I.everyoneMay({ permission_overwrites: [{ id: G, allow: String(SEND), deny: "0" }] }, String(VIEW), VIEW | SEND));
}

console.log("\n— drift: what a member sees, not ids or order");
{
  reset();
  const b = I.buildOnboarding(chans, [everyoneRole], live, Date.now());
  A("the live July-off setup differs in enabled, defaults and questions", JSON.stringify(I.onboardingDrift(live, b.payload)) === JSON.stringify(["enabled", "defaults", "questions"]), JSON.stringify(I.onboardingDrift(live, b.payload)));
  const echoed = { ...b.payload, default_channel_ids: [...b.payload.default_channel_ids].reverse(),
    prompts: b.payload.prompts.map((p) => ({ ...p, id: "x", options: p.options.map((o) => ({ ...o, id: "y", emoji_name: undefined, emoji: { name: o.emoji_name }, description: o.description })).reverse() })) };
  A("the same setup with other ids, other order and emoji as an object is no drift", I.onboardingDrift(echoed, b.payload).length === 0, JSON.stringify(I.onboardingDrift(echoed, b.payload)));
  A("one answer's wording changed by hand is drift", I.onboardingDrift({ ...echoed, prompts: [{ ...echoed.prompts[0], options: echoed.prompts[0].options.map((o, i) => i ? o : { ...o, description: "edited" }) }] }, b.payload).includes("questions"));
}

console.log("\n— apply: a write only when it differs, and success is the read-back");
{
  reset();
  const r = await I.applyOnboarding(chans, [everyoneRole]);
  A("a drifted setup is written once and reported applied", r.applied === true && puts().length === 1, JSON.stringify(r));
  A("...then read back with a GET after the PUT", calls.filter((c) => c.u.endsWith("/onboarding")).map((c) => c.m).join(",") === "GET,PUT,GET");
  calls = [];
  const again = await I.applyOnboarding(chans, [everyoneRole]);
  A("in place: no write", !again.applied && !again.drift.length && puts().length === 0);
  reset();
  const dry = await I.applyOnboarding(chans, [everyoneRole], { dry: true });
  A("dry builds and compares but never writes", dry.drift.length > 0 && !dry.applied && writes().length === 0);
  reset(); readBackBroken = true;
  let msg = "";
  try { await I.applyOnboarding(chans, [everyoneRole]); } catch (e) { msg = String(e.message); }
  A("a read-back that still differs throws, never reports success", /read-back still differs in enabled/.test(msg), msg);
}

console.log("\n— the sweep keeps it: inert until set up, off switch, restore, 30-minute brake");
{
  reset();
  let sum = { errors: [] };
  await I.ensureOnboarding(chans, [everyoneRole], sum);
  A("never set up by setup=community: the sweep reads only and says so", writes().length === 0 && /not set up/.test(sum.onboarding), sum.onboarding);
  reset(); cfg[I.ONBOARDING_KEY] = "off"; sum = { errors: [] };
  await I.ensureOnboarding(chans, [everyoneRole], sum);
  A("off: the sweep leaves Discord alone entirely", calls.every((c) => !c.u.includes("discord.com")) && /paused/.test(sum.onboarding), sum.onboarding);
  reset(); cfg[I.ONBOARDING_KEY] = JSON.stringify({ managed: true, appliedAt: "2026-11-28T00:00:00Z" }); sum = { errors: [] };
  await I.ensureOnboarding(chans, [everyoneRole], sum);
  A("set up and drifted: put back, and the restore time recorded", puts().length === 1 && /restored/.test(sum.onboarding) && JSON.parse(cfg[I.ONBOARDING_KEY]).lastRestoreAt, sum.onboarding);
  calls = []; sum = { errors: [] };
  await I.ensureOnboarding(chans, [everyoneRole], sum);
  A("in place on the next sweep: no write", puts().length === 0 && sum.onboarding === "in place");
  live.enabled = false; calls = []; sum = { errors: [] };
  let msg = "";
  try { await I.ensureOnboarding(chans, [everyoneRole], sum); } catch (e) { msg = String(e.message); }
  A("drifted again within 30 minutes: an error (the watchdog's), and no second PUT", /again within 30 minutes/.test(msg) && puts().length === 0, msg);
  cfg[I.ONBOARDING_KEY] = JSON.stringify({ managed: true, lastRestoreAt: new Date(Date.now() - I.ONBOARDING_RESTORE_GAP_MS - 1000).toISOString() });
  calls = []; sum = { errors: [] };
  await I.ensureOnboarding(chans, [everyoneRole], sum);
  A("after 30 minutes it may restore again", puts().length === 1);
  /* review, 2026-11-28: the brake must hold for the two failures it exists for, a refused PUT and a read-back that
     differs, and both throw out of applyOnboarding; so it is written, and read back, before the PUT */
  for (const [label, arm] of [["a PUT Discord refuses", () => { putRefused = true; }], ["a read-back that still differs", () => { readBackBroken = true; }]]) {
    reset(); arm(); cfg[I.ONBOARDING_KEY] = JSON.stringify({ managed: true }); msg = "";
    try { await I.ensureOnboarding(chans, [everyoneRole], { errors: [] }); } catch (e) { msg = String(e.message); }
    const braked = JSON.parse(cfg[I.ONBOARDING_KEY]).lastRestoreAt;
    A(`${label}: the run fails loud and the attempt time is already saved`, !!msg && !!braked && puts().length === 1, msg);
    calls = []; msg = "";
    try { await I.ensureOnboarding(chans, [everyoneRole], { errors: [] }); } catch (e) { msg = String(e.message); }
    A(`${label}: the next sweep sends no PUT, it fails loud instead`, puts().length === 0 && /within 30 minutes of the last restore attempt/.test(msg), msg);
  }
  reset(); cfg[I.ONBOARDING_KEY] = JSON.stringify({ managed: true }); saveBroken = true; msg = "";
  try { await I.ensureOnboarding(chans, [everyoneRole], { errors: [] }); } catch (e) { msg = String(e.message); }
  A("a brake that does not save means no PUT at all", puts().length === 0 && /restore time did not save, so no restore was tried/.test(msg), msg);
  reset(); cfg[I.ONBOARDING_KEY] = "{broken"; msg = "";
  try { await I.ensureOnboarding(chans, [everyoneRole], { errors: [] }); } catch (e) { msg = String(e.message); }
  A("an unreadable switch is an error, never a guess", /neither JSON nor off/.test(msg), msg);
  reset(); cfg[I.ONBOARDING_KEY] = JSON.stringify({ managed: true }); chans.splice(chans.findIndex((x) => x.name === "drop-ins"), 1); msg = "";
  try { await I.ensureOnboarding(chans, [everyoneRole], { errors: [] }); } catch (e) { msg = String(e.message); }
  A("a channel the setup needs has left the server: the run fails loud and writes nothing", /drop-ins is missing/.test(msg) && writes().length === 0, msg);
  /* the wiring: after `const sum` (the TDZ lesson), caught into sum.errors so the result says ok:false */
  const sumAt = src.indexOf("const sum = {"), callAt = src.indexOf("try { await ensureOnboarding(guildChannels, guildRoles, sum); } catch (e) { sum.errors.push({ onboarding:");
  A("the sweep calls it below the declaration of sum, caught into sum.errors", sumAt > 0 && callAt > sumAt, `${sumAt} ${callAt}`);
  A("a failed run is what the watchdog reads (ok is errors.length === 0)", /ok: sum\.errors\.length === 0/.test(src));
}

console.log("\n— setup=community: applies, keeps, sets the welcome screen, fails loud");
{
  reset();
  const out = await mod.ops.setupCommunity();
  A("onboarding applied through the read-back", out.onboarding && out.onboarding.applied === true);
  A("app_config.discord_onboarding written and confirmed, so the sweep keeps it", out.keptBySweep === true && JSON.parse(cfg[I.ONBOARDING_KEY]).managed === true);
  A("the welcome screen gets the declared copy and five channels", welcomeSaved && welcomeSaved.description === I.WELCOME_SCREEN.description && welcomeSaved.welcome_channels.length === 5 && welcomeSaved.enabled === true);
  reset(); saveBroken = true;
  let msg = "";
  try { await mod.ops.setupCommunity(); } catch (e) { msg = String(e.message); }
  A("a switch that did not save is an error, not a success", /did not save, so the sweep will not keep it/.test(msg), msg);
  reset(); chans.splice(chans.findIndex((x) => x.name === "general-chat"), 1); msg = "";
  try { await mod.ops.setupCommunity(); } catch (e) { msg = String(e.message); }
  A("a missing channel stops it before any write", /general-chat is missing/.test(msg) && writes().length === 0, msg);
  const r = await mod.runOp("setupCommunity");
  A("through the door a failure answers 500 with the reason, never a 200", r.status === 500 && /general-chat is missing/.test(r.body.diagError), JSON.stringify(r));
}

console.log("\n— diag=onboarding: read-only, and it counts who went through onboarding");
{
  reset();
  A("the route exists", mod.OPS_ROUTES.diag.onboarding === "diagOnboarding");
  const d = await mod.ops.diagOnboarding();
  A("it makes no write of any kind", calls.every((c) => c.m === "GET"), calls.filter((c) => c.m !== "GET").map((c) => c.m + " " + c.u).join(" | "));
  A("it shows the plan's changes and the posting count", d.plan && d.plan.changes.includes("enabled") && d.plan.sendable.length === 6, JSON.stringify(d.plan));
  A("it reads the Server Guide (bots may read it, never write it)", d.serverGuide && d.serverGuide.enabled === false);
  /* v4.83 (commissioner, 2026-12-01: "Double check for me and fix any of my mistakes"): every to-do and resource in full */
  A("v4.83: each to-do in full: words, room, whether it asks the member to post, emoji",
    JSON.stringify(d.serverGuide.todos[0]) === JSON.stringify({ title: "Say hi", description: "Post once", channel: "general-chat", action: "TALK", emoji: "👋" }), JSON.stringify(d.serverGuide.todos));
  A("...each resource in full, and who the welcome message is from",
    JSON.stringify(d.serverGuide.resources[0]) === JSON.stringify({ title: "Rulebook", description: "The rules", channel: "rules", action: null, emoji: null })
    && JSON.stringify(d.serverGuide.authors) === JSON.stringify(["u9"]), JSON.stringify(d.serverGuide.resources));
  A("it counts members who finished onboarding and names the club members among them",
    d.members.total === 3 && d.members.completedOnboarding === 2 && d.members.clubMembersWhoCompleted.length === 1 && d.members.clubMembersWhoCompleted[0].clubs[0] === "Canucks", JSON.stringify(d.members));
  /* a message id built from a known time, never a literal snowflake (tools/s2-privacy.test.cjs refuses those) */
  /* v4.78: the fixture opens with four categories, so the first room is chans[4] (#welcome) */
  chans[4].last_message_id = String((BigInt(Date.UTC(2025, 10, 28, 16, 20, 28, 222)) - 1420070400000n) << 22n); calls = [];
  const g = await mod.ops.diagGuild();
  const w = g.channels.find((c) => c.name === chans[4].name), v = g.channels.find((c) => c.name === "General Voice");
  A("diag=guild also tells when each channel last saw a message (the layout audit), read-only", w.lastMessageAt === "2025-11-28T16:20:28.222Z" && v.lastMessageAt === null && calls.every((c) => c.m === "GET"), JSON.stringify([w, v]));
  A("the Server Guide stays a read: the source has no write to it", !/"(PUT|PATCH|POST)", `\/guilds\/\$\{GUILD\}\/new-member-welcome/.test(src));
}

console.log("\n— rulebook and changelog");
{
  const c = { CG: {} }; vm.createContext(c); vm.runInContext(fs.readFileSync(REPO + "src/live/part3_content.js", "utf8"), c);
  const rb = c.CG.CONTENT.rulebook;
  /* the rule sentence ships with the version that turns onboarding on: v4.78 (commissioner, 2026-12-01: "push this new
     layout to the real discord server including the onboarding layout") */
  const r13 = rb.chapters.flatMap((x) => x.sections || []).find((s) => s.id === "1.3");
  A("Rule 1.3 says a new member is offered the onboarding question and may answer or skip it",
    /offered the server's onboarding question/.test(r13.paragraphs.join(" ")) && /may answer it or skip it/.test(r13.paragraphs.join(" ")), r13.paragraphs.join(" ").slice(-400));
  const e = rb.changelog.find((x) => x.version === "4.68");
  A("a 4.68 changelog entry exists, about onboarding, saying it stays off until approved", !!e && /onboarding/i.test(e.summary + e.items.join(" ")) && /stays off until/.test(e.items.join(" ")), e && e.summary);
  A("...with no dashes as punctuation", !!e && !/[—–]| - /.test(e.summary + e.items.join(" ")));
  /* review, 2026-11-28: the entry was first written with spaces after its colons, and src/live/build.cjs reads the
     site's version with this exact regex, so version.json would not have said 4.68 */
  const head = fs.readFileSync(REPO + "src/live/part3_content.js", "utf8").match(/"changelog":\[\{"version":"([0-9.]+)"/);
  /* v4.69: pinned to "4.68" this check broke on the next release (the house rule finds an entry by version, never by
     position); what it guards is that the build can read the newest entry, so it reads the highest version on file */
  const newest = rb.changelog.map((x) => x.version).sort((a, b) => parseFloat(b) - parseFloat(a))[0];
  A("the build's own version regex reads the newest version from the file", !!head && head[1] === newest, head && head[1]);
}

console.log(`\n${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);
