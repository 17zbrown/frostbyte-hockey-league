/* v5.04 (2026-12-02): the front office's FAQ guides get a forum of their own, #front-office-faq, in Front Office.
   Commissioner: "put the management faq posts into its own front office faq forum in the front office category".
   v5.02 had posted the six management guides in #front-office-help, the forum where clubs ask the office.

   The server that day: #mgnt-faq (the September forum) was deleted between 22:10 and 22:12 UTC outside the reap, and the
   next sweep, still declaring "management-faq", made an empty #management-faq in Front Office and stored its id
   (discord_management_faq_channel_id) with the September topic and tags. This pins, on a copy of that server: the forum
   is adopted by its stored id (never duplicated), renamed in place by the layout and placed just above #front-office-help,
   given the Season 2 topic and tags (the September tags retired, Draft and Rules kept by id), hidden from everyone but the
   front office seats and the office, posted and replied in exactly as #player-faq is; #player-faq's tags and topic are
   left alone; a second sweep writes nothing; with nothing on file the forum is made under its new name; every guide's
   tag is declared on each forum it posts to; the poster's destination; diag=guild's tag readout; the changelog entry.
   node tools/front-office-faq-v504.test.mjs */
process.env.SUPABASE_URL ||= "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ||= "k";
process.env.DISCORD_BOT_TOKEN ||= "t";
process.env.DISCORD_GUILD_ID ||= "guild1";
import fs from "fs";
import vm from "vm";
import os from "os";
import { createRequire } from "module";
import { fileURLToPath } from "url";

let ok = true, n = 0;
const A = (l, p, x) => { n++; if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${!p && x ? "  got: " + x : ""}`); };
/* fileURLToPath, not .pathname: the repo path has a space */
const REPO = fileURLToPath(new URL("..", import.meta.url));
const R = (f) => fs.readFileSync(REPO + f, "utf8");
const require = createRequire(import.meta.url);
const L = require(REPO + "shared/discord-layout.cjs");
const G = "guild1";
const DASH = /[—–]|\s-\s/;
const VIEW = 1024n, SEND = 2048n, REACT = 64n, HIST = 65536n, MANAGE_THREADS = 1n << 34n, PUB = 1n << 35n, PRIV = 1n << 36n, IN_THREADS = 1n << 38n;
const ROLE = { commissioner: "r-comm", staff: "r-staff", owner: "r-own", "general manager": "r-gm", "assistant general manager": "r-agm" };
const SEPT_TOPIC = "How-to guides for the front office — lineups, trades, waivers, the draft, the banned-ability list. One post per guide, kept current by the league office. Ask under the guide it belongs to; for anything else, #front-office-help.";
/* v6.03: the topic the sweep keeps on #player-faq today (it names the four Season 2 player guides, with no dash), and the
   September text it replaces on the live room */
const PLAYER_TOPIC = "How-to guides for every player: signing up, your game week, the training camp pool and loadout bans. One post per guide, kept current by the league office. Ask under the guide it belongs to.";
const PLAYER_TOPIC_SEPT = "How-to guides for every player — signing up, availability, the banned-ability list. One post per guide, kept current by the league office. Ask under the guide it belongs to.";

let chans, cfg, calls, cfgRefuse = false;
const J = (b, s = 200) => (s === 204 ? new Response(null, { status: 204 }) : new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } }));
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url), m = (opts.method || "GET").toUpperCase(), body = opts.body ? JSON.parse(opts.body) : undefined;
  calls.push({ m, u, body });
  if (u.startsWith("https://sb.invalid/rest/v1/app_config")) {
    if (m === "POST") { if (cfgRefuse) return J({ message: "refused" }, 500); cfg[body.key] = body.value; return J([], 201); }
    const keys = decodeURIComponent((u.match(/key=in\.\(([^)]*)\)/) || [])[1] || "").split(",");
    return J(keys.filter((k) => k in cfg).map((k) => ({ key: k, value: cfg[k] })));
  }
  if (u.startsWith("https://sb.invalid/")) return J([]);
  const path = u.replace("https://discord.com/api/v10", "");
  let mm;
  if (path === `/guilds/${G}/channels` && m === "GET") return J(chans);
  /* Discord answers with the new channel; the sweep itself adds it to its list */
  if (path === `/guilds/${G}/channels` && m === "POST") return J({ id: "new" + calls.length, position: 999, permission_overwrites: [], ...body });
  if (path === `/guilds/${G}/channels` && m === "PATCH") { for (const p of body) { const c = chans.find((x) => x.id === p.id); if (c) c.position = p.position; } return J(null, 204); }
  if ((mm = path.match(/^\/channels\/(\w+)$/)) && m === "PATCH") { const c = chans.find((x) => x.id === mm[1]); Object.assign(c, body); return J({ ...c }); }
  if ((mm = path.match(/^\/channels\/(\w+)\/permissions\/(\w+)$/)) && m === "PUT") return J(null, 204);
  if (/^\/webhooks\//.test(path)) return J({ message: "Unknown Webhook" }, 404);
  return J({});
};
const mod = await import(REPO + "jobs/discord-sync.js");
const I = mod._internals;
const writes = () => calls.filter((c) => c.m !== "GET" && c.u.includes("discord.com"));
const patchesOf = (id) => calls.filter((c) => c.m === "PATCH" && c.u.endsWith("/channels/" + id)).map((c) => c.body);

/* ---- the server on 2026-12-02 after the 22:12 sweep: every declared room in its category, the sweep-made forum still
   named management-faq at the end of Front Office, the September tags on it (ids made up) ---- */
function today() {
  let seq = 100;
  const out = [];
  L.CATEGORY_LAYOUT.forEach((c, i) => out.push({ id: "cat-" + c.key, name: c.name, type: 4, position: i, permission_overwrites: [] }));
  for (const c of L.CATEGORY_LAYOUT) for (const spec of L.CHANNEL_LAYOUT[c.key] || []) {
    if (spec.name === "front-office-faq") continue;
    out.push({ id: "c" + (seq++), name: spec.name, type: spec.type || 0, parent_id: "cat-" + c.key, position: seq, permission_overwrites: [] });
  }
  const pf = out.find((c) => c.name === "player-faq");
  Object.assign(pf, { id: "f-player", topic: PLAYER_TOPIC, available_tags: ["Getting started", "Availability", "Rules", "Game week", "Training camp"].map((name, i) => ({ id: "p" + i, name, moderated: false, emoji_id: null, emoji_name: null })) });
  out.push({ id: "f-made", name: "management-faq", type: 15, parent_id: "cat-front-office", position: 999, permission_overwrites: [], topic: SEPT_TOPIC,
    available_tags: ["Lineups", "Trades", "Waivers", "Draft", "Rules"].map((name, i) => ({ id: "t" + i, name, moderated: false, emoji_id: null, emoji_name: null })) });
  return out;
}
function reset() { chans = today(); cfg = { discord_management_faq_channel_id: "f-made", discord_player_faq_channel_id: "f-player" }; calls = []; }

console.log("— the declaration");
{
  const fo = L.CHANNEL_LAYOUT["front-office"].map((c) => c.name);
  const spec = L.CHANNEL_LAYOUT["front-office"].find((c) => c.name === "front-office-faq");
  A("#front-office-faq is a forum declared in Front Office, just above #front-office-help", !!spec && spec.type === 15 && fo.indexOf("front-office-faq") === fo.indexOf("front-office-help") - 1, fo.join(","));
  A("...adopting the forum under the names it carried: management-faq (what the sweep made) and mgnt-faq", !!spec && JSON.stringify(spec.old) === JSON.stringify(["management-faq", "mgnt-faq"]));
  A("...declared once in the whole layout", Object.values(L.CHANNEL_LAYOUT).flat().filter((c) => c.name === "front-office-faq").length === 1);
  A("the sweep keeps it under the September key (one forum, one stored id)", /\{ name: "front-office-faq", key: "discord_management_faq_channel_id", old: \["management-faq", "mgnt-faq"\], parent: mgmtCat,/.test(R("jobs/discord-sync.js")));
  A("no FAQ forum named management-faq is declared any more", !/\{ name: "management-faq"/.test(R("jobs/discord-sync.js")));
}

console.log("\n— the sweep on today's server: adopted by its stored id, given the Season 2 topic and tags");
{
  reset();
  const sum = { errors: [] };
  await I.ensureFaqForums(chans, ROLE, sum);
  const p = patchesOf("f-made");
  A("nothing is created: the sweep-made forum is the forum", !calls.some((c) => c.m === "POST" && c.u.endsWith(`/guilds/${G}/channels`)) && !sum.faqForumsCreated, String(sum.faqForumsCreated));
  A("...counted as adopted, no error", sum.faqForumsAdopted === 1 && sum.errors.length === 0, JSON.stringify(sum.errors));
  A("...one write to it, and the forum itself never renames it (the layout does)", p.length === 1 && !("name" in p[0]));
  A("...the stored id stays (no config write)", !calls.some((c) => c.m === "POST" && c.u.includes("app_config")));
  const topic = (p[0] || {}).topic || "";
  A("the Season 2 topic: what the guides cover, where else to ask, no dash as punctuation", /^How-to guides for club front offices: your front office, draft night, game night, waivers and trades, pool requests and bidding, and the banned X-Factors and builds\./.test(topic)
    && /Ask under the guide it belongs to\. For anything else, use #front-office-help\.$/.test(topic) && !DASH.test(topic) && !topic.includes(";"), topic);
  const tags = (p[0] || {}).available_tags || [];
  A("the tags: the Season 2 guides', in order", JSON.stringify(tags.map((t) => t.name)) === JSON.stringify(["Front office", "Draft", "Game night", "Trades and waivers", "Bidding", "Rules"]), tags.map((t) => t.name).join(","));
  A("...Draft and Rules kept by id (a post's tag stays), the new ones made fresh", tags[1].id === "t3" && tags[5].id === "t4" && [0, 2, 3, 4].every((i) => !tags[i].id));
  A("...the September tags (Lineups, Trades, Waivers) retired", !tags.some((t) => ["Lineups", "Trades", "Waivers"].includes(t.name)));
  const ow = (p[0] || {}).permission_overwrites || [];
  const o = (id) => ow.find((x) => x.id === id) || { allow: "0", deny: "0" };
  const has = (v, bits) => (BigInt(v) & bits) === bits, none = (v, bits) => (BigInt(v) & bits) === 0n;
  A("hidden from everyone else (Front Office's privacy)", has(o(G).deny, VIEW) && none(o(G).allow, VIEW));
  A("the Owner, GM and AGM read, react and reply under a guide, and never open a post", ["r-own", "r-gm", "r-agm"].every((r) =>
    has(o(r).allow, VIEW | HIST | REACT | IN_THREADS) && has(o(r).deny, SEND | PUB | PRIV) && none(o(r).allow, SEND | PUB | PRIV)));
  A("the Commissioner and Staff post and moderate", ["r-comm", "r-staff"].every((r) => has(o(r).allow, VIEW | SEND | PUB | MANAGE_THREADS | IN_THREADS) && o(r).deny === "0"));
  A("no other role is on it", ow.length === 6);
  const pp = patchesOf("f-player");
  const ev = ((pp[0] || {}).permission_overwrites || []).find((x) => x.id === G) || {};
  A("posting and replying are exactly #player-faq's: the front office seats carry what every member carries there",
    ["r-own", "r-gm", "r-agm"].every((r) => o(r).allow === ev.allow && o(r).deny === ev.deny), JSON.stringify([o("r-own"), ev]));
  A("#player-faq: its topic and tags are left alone (every tag it needs is there, nothing retired, order kept)", pp.length === 1 && !("topic" in pp[0]) && !("available_tags" in pp[0]));

  calls = [];
  const again = { errors: [] };
  await I.ensureFaqForums(chans, ROLE, again);
  A("a second sweep writes nothing", writes().length === 0 && again.errors.length === 0, writes().map((c) => c.m + " " + c.u).join(" | "));
}

console.log("\n— the layout renames it in place and puts it above #front-office-help");
{
  reset();
  await I.ensureFaqForums(chans, ROLE, { errors: [] });
  const sum = { errors: [] };
  await I.ensureLayout(chans, ROLE, sum);
  const f = chans.find((c) => c.id === "f-made");
  A("the sweep-made #management-faq is #front-office-faq, the same forum, still in Front Office", f.name === "front-office-faq" && f.parent_id === "cat-front-office"
    && chans.filter((c) => c.name === "front-office-faq").length === 1);
  A("...and the layout reports nothing about it", !sum.errors.some((e) => /front-office-faq|management-faq/.test(JSON.stringify(e))), JSON.stringify(sum.errors));
  const inFo = chans.filter((c) => c.parent_id === "cat-front-office" && [0, 5, 15].includes(c.type)).sort((a, b) => a.position - b.position).map((c) => c.name);
  A("Front Office in order: the guides just above the help forum", inFo.join(",") === "management-announcements,owners-chat,management-chat,trade-block,front-office-faq,front-office-help", inFo.join(","));   /* v5.10: #club-ids removed */
  calls = [];
  const s2 = { errors: [] };
  await I.ensureFaqForums(chans, ROLE, s2);
  await I.ensureLayout(chans, ROLE, s2);
  A("the next sweep writes nothing to the forum and adopts nothing", !writes().some((c) => c.u.endsWith("/channels/f-made")) && !s2.faqForumsAdopted);
}

console.log("\n— with nothing on file");
{
  reset();
  chans = chans.filter((c) => c.id !== "f-made"); cfg = {};
  const sum = { errors: [] };
  await I.ensureFaqForums(chans, ROLE, sum);
  const made = calls.filter((c) => c.m === "POST" && c.u.endsWith(`/guilds/${G}/channels`)).map((c) => c.body);
  const fo = made.find((b) => b.name === "front-office-faq");
  A("the forum is made under its new name, as a forum, in Front Office", !!fo && fo.type === 15 && fo.parent_id === "cat-front-office" && !made.some((b) => b.name === "management-faq"));
  A("...with the Season 2 tags and topic", !!fo && JSON.stringify(fo.available_tags.map((t) => t.name)) === JSON.stringify(["Front office", "Draft", "Game night", "Trades and waivers", "Bidding", "Rules"]) && /^How-to guides for club front offices:/.test(fo.topic));
  A("...and its id stored under the September key", !!fo && cfg.discord_management_faq_channel_id && cfg.discord_management_faq_channel_id === (chans.find((c) => c.name === "front-office-faq") || {}).id);
  A("#player-faq is adopted by name, not made again", !made.some((b) => b.name === "player-faq") && cfg.discord_player_faq_channel_id === "f-player");

  reset();
  cfg.discord_management_faq_channel_id = "f-gone";
  await I.ensureFaqForums(chans, ROLE, { errors: [] });
  A("a dead stored id falls back to a forum under an old name in Front Office: adopted, never duplicated",
    !calls.some((c) => c.m === "POST" && c.u.endsWith(`/guilds/${G}/channels`)) && cfg.discord_management_faq_channel_id === "f-made");
  reset();
  chans.find((c) => c.id === "f-made").parent_id = "cat-general";
  cfg = {};
  await I.ensureFaqForums(chans, ROLE, { errors: [] });
  A("...but a forum of that name in another category is not taken for it", calls.some((c) => c.m === "POST" && c.body && c.body.name === "front-office-faq"));
}

console.log("\n— the guides and the poster");
{
  reset();
  chans = chans.filter((c) => c.id !== "f-made" && c.id !== "f-player"); cfg = {};
  await I.ensureFaqForums(chans, ROLE, { errors: [] });
  const made = calls.filter((c) => c.m === "POST" && c.u.endsWith(`/guilds/${G}/channels`)).map((c) => c.body);
  const tagsOf = { management: made.find((b) => b.name === "front-office-faq").available_tags.map((t) => t.name), player: made.find((b) => b.name === "player-faq").available_tags.map((t) => t.name) };
  const GD = require(REPO + "tools/guides/s2/guides.cjs");
  const gaps = [];
  for (const t of GD.GUIDES) {
    const { meta } = GD.readMeta(t);
    for (const forum of GD.FORUMS[meta.forum]) if (!tagsOf[forum].includes(meta.tag)) gaps.push(t + " (" + forum + "): " + meta.tag);
  }
  A("every guide's tag is declared on each forum it posts to (the poster refuses a missing tag)", !gaps.length, gaps.join("; "));
  A("the six management guides go to the front office forum (loadout to both)", JSON.stringify(GD.GUIDES.filter((t) => GD.FORUMS[GD.readMeta(t).meta.forum].includes("management"))) === JSON.stringify(["loadout", "office", "draft", "gamenight", "moves", "bidding"]));
  const P = R("tools/discord/post-faq-guides.mjs");
  A("the poster posts the management guides to #front-office-faq", /const forumIds = \{ player: process\.env\.DISCORD_PLAYER_FAQ, management: process\.env\.DISCORD_FRONT_OFFICE_FAQ \};/.test(P));
  A("...reads #front-office-help only to list the old copies", /process\.env\.DISCORD_FRONT_OFFICE_HELP \? \{ "front-office-help": process\.env\.DISCORD_FRONT_OFFICE_HELP \}/.test(P) && !/DISCORD_MANAGEMENT_FAQ/.test(P));
  A("...and still never deletes anything", !/"DELETE"/.test(P));
  /* the move itself: six posts, all to the front office forum; the banned list is not posted in #player-faq again */
  const PM = await import(REPO + "tools/discord/post-faq-guides.mjs");
  const tmp = fs.mkdtempSync(os.tmpdir() + "/faq-v504-");
  const png = () => { const b = Buffer.alloc(33); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0); b.write("IHDR", 12, "ascii"); b.writeUInt32BE(3840, 16); b.writeUInt32BE(2160, 20); return b; };
  const MOVE = ["loadout", "office", "draft", "gamenight", "moves", "bidding"];
  for (const t of MOVE) { fs.mkdirSync(tmp + "/" + t); for (let i = 1; i <= 9; i++) fs.writeFileSync(tmp + "/" + t + "/" + t + "-0" + i + ".png", png()); fs.writeFileSync(tmp + "/" + t + "/" + t + ".pdf", "%PDF-1.4\n"); }
  const plan = PM.buildPlan(tmp, MOVE, "management");
  A("--forum management: the six guides, once each, all to the front office forum", plan.length === 6 && plan.every((x) => x.forum === "management") && JSON.stringify(plan.map((x) => x.topic)) === JSON.stringify(MOVE));
  A("...each the same post v5.02 made: its title, its tag, its text and ten files", plan.every((x) => x.files.length === 10 && x.content === GD.readMeta(x.topic).meta.body + "\n\nThe slides are below, and the PDF is the same guide in one file." && x.title === GD.readMeta(x.topic).meta.title));
  A("without --forum the banned list would go to both forums (why the flag exists)", PM.buildPlan(tmp, ["loadout"]).map((x) => x.forum).join() === "player,management");
  const refuses = (f) => { try { PM.buildPlan(tmp, MOVE, f); return false; } catch (e) { return /--forum is player or management/.test(e.message); } };
  A("...and a --forum with no value, \"both\" or a wrong name is refused, never read as every forum", refuses("") && refuses("both") && refuses("front-office"));
  A("the command passes a bare --forum on as a refusal", /flag\("--forum"\) \? val\("--forum"\) \|\| "" : null/.test(P));
  fs.rmSync(tmp, { recursive: true, force: true });
  A("diag=guild reads a forum's tags by name", /tags: c\.type === 15 \? \(c\.available_tags \|\| \[\]\)\.map\(\(t\) => t\.name\) : undefined,/.test(R("jobs/discord-sync.js")));
}

/* v6.03: the live #player-faq still carries the September topic (a dash, and "availability, the banned-ability list").
   The sweep re-applies the topic, so the first run after a deploy replaces it, once. */
console.log("\n# #player-faq: the September topic is replaced by the one naming the four player guides");
{
  reset();
  chans.find((c) => c.id === "f-player").topic = PLAYER_TOPIC_SEPT;
  const sum = { errors: [] };
  await I.ensureFaqForums(chans, ROLE, sum);
  const pp = patchesOf("f-player").filter((b) => "topic" in b);
  A("the sweep writes the new topic", pp.length === 1 && pp[0].topic === PLAYER_TOPIC, JSON.stringify(pp));
  A("...which names the four guides players have and carries no dash or semicolon", /signing up, your game week, the training camp pool and loadout bans\./.test(PLAYER_TOPIC) && !DASH.test(PLAYER_TOPIC) && !PLAYER_TOPIC.includes(";"));
  A("...and no error", sum.errors.length === 0, JSON.stringify(sum.errors));
  calls = [];
  await I.ensureFaqForums(chans, ROLE, { errors: [] });
  A("the next sweep leaves it alone", !patchesOf("f-player").some((b) => "topic" in b));
}

/* v6.03: sbUpsertCfg never read the answer and its callers caught and dropped a thrown one, so a forum id the database
   refused looked saved. The sweep still goes on (the forum is found by name next run), and the run says so. */
console.log("\n# a forum id the database refuses to save is an error on the run, never silence");
{
  reset();
  delete cfg.discord_management_faq_channel_id;
  cfgRefuse = true;
  const sum = { errors: [] };
  await I.ensureFaqForums(chans, ROLE, sum);
  cfgRefuse = false;
  const e = sum.errors.find((x) => x.cfgSave === "discord_management_faq_channel_id");
  A("the refused write is recorded with its key and the answer", !!e && /did not save: 500/.test(e.error), JSON.stringify(sum.errors));
  A("...the forum is still found by name and brought up to date", patchesOf("f-made").length === 1 && !sum.faqForumsCreated);
  A("...and nothing was stored", !("discord_management_faq_channel_id" in cfg));
  reset();
  delete cfg.discord_management_faq_channel_id;
  const again = { errors: [] };
  await I.ensureFaqForums(chans, ROLE, again);
  A("a write that saves stores the id with no error", cfg.discord_management_faq_channel_id === "f-made" && again.errors.length === 0, JSON.stringify(again.errors));
}

console.log("\n— the changelog");
{
  const cx = { CG: {}, window: {} }; vm.createContext(cx); vm.runInContext(R("src/live/part3_content.js"), cx);
  const e = cx.CG.CONTENT.rulebook.changelog.find((c) => c.version === "5.04");
  A("the 5.04 entry, newest first, on the day", !!e && e.dateIso === "2026-12-02" && JSON.stringify(Object.keys(e)) === JSON.stringify(["version", "dateIso", "summary", "items"]));
  const words = e ? [e.summary, ...e.items].join(" ") : "";
  A("...says the front office guides have their own forum, #front-office-faq, in Front Office", !!e && /#front-office-faq/.test(words) && /Front Office/.test(words) && /#front-office-help/.test(words));
  A("...in the house style: no dash as punctuation, no gendered pronoun", !!e && !DASH.test(words) && !/\b(he|him|his|she|her)\b/i.test(words));
}

console.log(ok ? `\nall ${n} passed` : "\nFAILED");
process.exit(ok ? 0 : 1);
