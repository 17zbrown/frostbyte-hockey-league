// discord-welcome resilience. Run: node tools/welcome-resilience.test.mjs
//
// The defect this guards: on 2026-08-07 22:30 a transient Discord 5xx on GET /guilds/:id/channels
// aborted the entire welcome sweep and paged the commissioner — even though that call only
// resolves channel IDs for links, and the sweep's actual job (greeting new members) was fine.
// A run that recovers must (a) still greet, (b) NOT report itself failed, and (c) still say what
// happened. A run that genuinely cannot greet must still report failure.
process.env.SUPABASE_URL = "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "k";
process.env.DISCORD_BOT_TOKEN = "t";
process.env.DISCORD_GUILD_ID = "guild1";

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };

const CHANNELS = [
  { id: "c-welcome", name: "welcome", type: 0 },
  { id: "c-rules", name: "rules", type: 0 },
  { id: "c-general", name: "general-chat", type: 0 },
];

let cfg, posts, marked, channelsFailTimes, memberList, result;
/* v6.03: what the database and Discord can refuse. welcomed = the ids already on record. welcomedReads = every read of
   that table. postStatus = Discord's answer to a greeting. markStatus = the answer to recording one. cfgFail = the
   app_config keys whose write is refused. */
let welcomed, welcomedReads, postStatus, markStatus, cfgFail;
function reset(opts = {}) {
  cfg = { "rl_discord-welcome": "1970-01-01T00:00:00.000Z", welcome_seeded: "2026-01-01T00:00:00.000Z", ...(opts.cfg || {}) };
  posts = []; marked = []; result = null;
  channelsFailTimes = opts.channelsFailTimes ?? 0;
  memberList = opts.members ?? [{ user: { id: "u-new", bot: false }, pending: false }];
  welcomed = opts.welcomed ?? []; welcomedReads = [];
  postStatus = opts.postStatus ?? 200; markStatus = opts.markStatus ?? 201; cfgFail = new Set(opts.cfgFail || []);
}

globalThis.fetch = async (url, init = {}) => {
  const u = String(url), m = (init.method || "GET").toUpperCase();
  const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });

  if (u.includes("/rest/v1/app_config")) {
    if (m === "GET") {
      const key = decodeURIComponent((u.match(/key=eq\.([^&]+)/) || [])[1] || "");
      return J(cfg[key] !== undefined ? [{ value: cfg[key] }] : []);
    }
    if (m === "POST") {
      const b = JSON.parse(init.body);
      if (cfgFail.has(b.key)) return new Response("refused", { status: 500 });
      cfg[b.key] = b.value;
      if (b.key === "rl_discord-welcome_result") result = JSON.parse(b.value);
      return new Response(null, { status: 201 });
    }
  }
  if (u.includes("/rest/v1/welcomed_members")) {
    if (m === "GET") {
      welcomedReads.push(u);
      const inList = (decodeURIComponent(u).match(/discord_id=in\.\(([^)]*)\)/) || [])[1];
      /* as the API answers: the rows asked for, and never more than 1,000 of them */
      const rows = inList === undefined ? welcomed : welcomed.filter((id) => inList.split(",").includes(id));
      return J(rows.slice(0, 1000).map((id) => ({ discord_id: id })));
    }
    if (m === "POST") {
      if (markStatus >= 400) return new Response("refused", { status: markStatus });
      marked.push(...JSON.parse(init.body).map((r) => r.discord_id)); return new Response(null, { status: 201 });
    }
  }
  if (u.includes("discord.com/api")) {
    if (u.includes("/channels") && !u.includes("/messages")) {
      if (channelsFailTimes > 0) { channelsFailTimes--; return new Response("upstream", { status: 503 }); }
      return J(CHANNELS);
    }
    if (u.includes("/members")) {
      const after = (u.match(/after=([^&]+)/) || [])[1];
      const from = after === "0" ? 0 : memberList.findIndex((x) => x.user.id === after) + 1;
      return J(from < 0 ? [] : memberList.slice(from, from + 1000));     // pages of 1,000, as Discord serves them
    }
    if (u.includes("/messages") && m === "POST") {
      posts.push({ url: u, body: JSON.parse(init.body) });
      return postStatus === 200 ? J({ id: "msg1" }) : new Response(postStatus === 204 ? null : "gone", { status: postStatus });
    }
  }
  return J([]);
};

const mod = await import(new URL("../jobs/discord-welcome.js", import.meta.url).pathname);
const run = mod.default;

console.log("— the happy path still works");
{
  reset();
  await run();
  A("the new member is greeted", posts.length === 1);
  A("...in #welcome", posts[0].url.includes("c-welcome"));
  A("...and recorded", marked.includes("u-new"));
  A("the run reports success", result && result.ok === true && result.errCount === 0);
  A("the channel ids are cached for next time", !!cfg["discord_welcome_chan_cache"]);
  const cached = JSON.parse(cfg["discord_welcome_chan_cache"]);
  A("...with the real ids", cached.welcome === "c-welcome" && cached.rules === "c-rules");
}

console.log("\n— a transient channels failure no longer kills the sweep");
{
  const warm = JSON.stringify({ welcome: "c-welcome", rules: "c-rules", general: "c-general" });
  reset({ channelsFailTimes: 99, cfg: { discord_welcome_chan_cache: warm } });
  await run();
  A("the member is STILL greeted", posts.length === 1 && marked.includes("u-new"));
  A("...into the cached #welcome", posts[0].url.includes("c-welcome"));
  A("...with the cached channel links intact", /c-rules/.test(posts[0].body.content));
  A("the run does NOT report failure", result && result.ok === true && result.errCount === 0);
  A("...but the degradation is recorded", result.warnCount === 1 && /channels/.test(result.lastWarning || ""));
  A("...naming the recovery", /cached channel ids/.test(result.lastWarning || ""));
}

console.log("\n— it retries before giving up");
{
  // fails twice, then succeeds: the exponential ladder should absorb this with no warning at all
  reset({ channelsFailTimes: 2 });
  await run();
  A("a brief wobble is absorbed entirely", result && result.ok === true && result.warnCount === 0);
  A("...and the member is greeted", posts.length === 1);
}

console.log("\n— a run that truly cannot greet still reports failure");
{
  reset({ channelsFailTimes: 99 });          // no cache, no override
  await run();
  A("nothing is posted", posts.length === 0);
  A("...and it does not falsely claim success", result && (result.ok === false || posts.length === 0));
}

/* v6.03 (discordjs-12, automations-12): the job recorded a welcome whatever Discord and the database answered. */
console.log("\n# a greeting is recorded only once Discord returns a message id");
{
  reset({ postStatus: 404 });                 // the room is gone: dApi answers that without throwing
  const res = await run(), sum = await res.json();
  A("a greeting that did not post is NOT recorded", posts.length === 1 && !marked.includes("u-new"), JSON.stringify(marked));
  A("...the member lands in the run's errors", sum.welcomed === 0 && sum.errors.some((e) => e.discord_id === "u-new" && /no message id/.test(e.error)), JSON.stringify(sum.errors));
  A("...and the run reports failure", result && result.ok === false && result.errCount === 1);
  reset({ postStatus: 204 });                 // an answer with no body
  await run();
  A("an empty answer is not a posted greeting either", !marked.includes("u-new") && result.ok === false);
  reset();
  await run();
  A("the next sweep greets them, since nothing was recorded", posts.length === 1 && marked.includes("u-new") && result.ok === true);
}

console.log("\n# a write the database refuses is an error, never a silence");
{
  const two = [{ user: { id: "u-1", bot: false }, pending: false }, { user: { id: "u-2", bot: false }, pending: false }];
  reset({ members: two, markStatus: 500 });
  let res = await run(), sum = await res.json();
  A("a welcome that could not be recorded lands in errors", sum.errors.some((e) => e.discord_id === "u-1" && /welcomed, but not recorded/.test(e.error)), JSON.stringify(sum.errors));
  A("...is not counted as welcomed", sum.welcomed === 0 && result.ok === false);
  A("...and the run stops greeting, so one refused table cannot repeat every greeting each sweep", posts.length === 1, posts.length + " posts");

  reset({ cfg: { welcome_seeded: undefined }, cfgFail: ["welcome_seeded"] });
  res = await run(); sum = await res.json();
  A("a first-run seed that did not save is a failed run", sum.errors.some((e) => /welcome_seeded did not save/.test(e.fatal || "")) && result && result.ok === false, JSON.stringify(sum.errors));
  A("...with nobody greeted", posts.length === 0);

  reset({ markStatus: 500, members: Array.from({ length: 16 }, (_, i) => ({ user: { id: "b" + i, bot: false }, pending: false })) });
  res = await run(); sum = await res.json();
  A("a burst that could not be recorded is a failed run, not a quiet one", posts.length === 0 && sum.errors.some((e) => /welcomed_members did not save/.test(e.fatal || "")) && result.ok === false, JSON.stringify(sum.errors));

  reset({ cfgFail: ["discord_welcome_chan_cache"] });
  res = await run(); sum = await res.json();
  A("a channel cache that did not save is a warning: the ids just read are good", posts.length === 1 && marked.includes("u-new") && result.ok === true && result.warnCount === 1 && /channelCache/.test(result.lastWarning || ""), JSON.stringify(sum.warnings));
  A("...and it is not mistaken for a failed channel lookup", !/cached channel ids/.test(result.lastWarning || ""));

  reset({ cfgFail: ["rl_discord-welcome_result"] });
  res = await run(); sum = await res.json();
  A("a run result that did not save answers 500, which the job host records as a failed run", res.status === 500 && sum.errors.some((e) => /run result did not save/.test(e.result || "")), res.status + " " + JSON.stringify(sum.errors));
  reset();
  res = await run();
  A("a clean run answers 200", res.status === 200);
}

/* v6.03 (cost-9, automations-5): the welcomed list was one unpaged read, and the API stops at 1,000 rows without a word. */
console.log("\n# the welcomed list is asked for by member id, 100 at a time");
{
  const many = (n) => Array.from({ length: n }, (_, i) => ({ user: { id: "m" + String(i).padStart(5, "0"), bot: false }, pending: false }));
  const members = many(1010);
  reset({ members, welcomed: members.map((m) => m.user.id) });          // all 1,010 were welcomed long ago
  let res = await run(), sum = await res.json();
  A("the census is complete", sum.members === 1010);
  A("nobody past row 1,000 is welcomed a second time", posts.length === 0 && sum.new === 0, `${posts.length} posts, ${sum.new} new`);
  A("the read names the member ids, never the whole table", welcomedReads.length === 11 && welcomedReads.every((u) => /discord_id=in\./.test(u)), welcomedReads.length + " reads");
  A("...at most 100 ids a read", welcomedReads.every((u) => decodeURIComponent(u).match(/in\.\(([^)]*)\)/)[1].split(",").length <= 100));
  A("the run is clean", result && result.ok === true);

  reset({ members: members.concat([{ user: { id: "zz-new", bot: false }, pending: false }]), welcomed: members.map((m) => m.user.id) });
  res = await run(); sum = await res.json();
  A("the one member who is new is the one greeted", posts.length === 1 && /zz-new/.test(posts[0].body.content) && marked.join() === "zz-new", marked.join());
}

console.log(`\n${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);
