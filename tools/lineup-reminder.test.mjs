// Tonight's lineup call: the nightly post that asks the front offices for that night's sheets by
// the moment the night's FIRST game locks. Run: node tools/lineup-reminder.test.mjs
//
// Commissioner's ruling (2026-09-22): clubs set lines the DAY OF, not for the whole week at once.
// What must never break: the deadline is derived from the night's own first puck drop (8:30 PM for
// a 9:00 start) and never pinned to a clock, so a shifted or rescheduled night moves with it; the
// window opens four hours out and stays open until that first lock, claimed once per ET day; the
// post counts only TONIGHT's sheets, not the week's; and it never implies the later games lock at
// 8:30 too, because Rule 5.3 locks each game 30 minutes before its own puck drop.
process.env.SUPABASE_URL = "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "k";
process.env.DISCORD_BOT_TOKEN = "t";

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };
const H = 3600 * 1000, MIN = 60000;
let lineupUrl = "";   /* v6.13: the last game_lineups read, to pin its columns */
const TEAMS = [
  { id: "t1", code: "BOS", name: "Bruins", discord_channel_id: "ch1" },
  { id: "t2", code: "DAL", name: "Stars", discord_channel_id: "ch2" },
];
const ROLES = JSON.stringify({ owner: "OWN", "general manager": "GM", "assistant general manager": "AGM", "cghl management": "MGMT" });

let games, posts, claims, released, cfgRows, lineups, postStatus;
/* v6.13 (two-way rules check, mirror-gamenight-v4): a filed sheet names all six, as a game_lineups row does (Rule 3.2) */
const SIX = { center: "p1", lw: "p2", rw: "p3", ld: "p4", rd: "p5", goalie: "p6" };
/* A night is three games 35 minutes apart. For the CONTENT blocks the night is anchored at
   01:00 UTC two days out, which is 9:00 PM Eastern in either half of the year and therefore cannot
   straddle midnight ET however long this suite takes to run; those blocks force the step through
   the ops door, so the window does not apply. The WINDOW blocks pass count:1 and place that single
   game `leadH` hours from now, which is the only way to exercise the real clock without a night
   that splits across two ET days when the suite happens to run late in the evening. */
function reset(over = {}) {
  const count = over.count ?? 3;
  const first = over.leadH != null
    ? Date.now() + over.leadH * H
    : (() => { const d = new Date(Date.now() + 2 * 86400000); d.setUTCHours(1, 0, 0, 0); return d.getTime(); })();
  games = over.games || [0, 35, 70].slice(0, count).map((m, i) => ({
    id: `g${i}`, week: 1, stage: "regular", voided: false, status: "scheduled",
    home_team_id: i % 2 ? "t2" : "t1", away_team_id: i % 2 ? "t1" : "t2",
    scheduled_at: new Date(first + m * MIN).toISOString(),
  }));
  lineups = over.lineups || [{ game_id: "g0", team_id: "t1", ...SIX }];
  cfgRows = over.cfgRows || [
    { key: "discord_mgmt_room_management_announcements_id", value: "mgmtroom" },
    { key: "discord_role_ids", value: ROLES },
  ];
  postStatus = over.postStatus || 204;
  posts = []; claims = new Set(); released = [];
}
reset();

globalThis.fetch = async (url, init = {}) => {
  const u = String(url), m = (init.method || "GET").toUpperCase();
  const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
  if (u.includes("/rest/v1/rpc/week_availability_deadline")) return J(null);   // the weekly half stands down
  if (u.includes("/rest/v1/rpc/availability_unanswered")) return J([]);
  if (u.includes("/rest/v1/game_lineups")) { lineupUrl = u; return J(lineups); }
  if (u.includes("/rest/v1/app_config")) {
    if (m !== "GET") return new Response(null, { status: 201 });
    if (u.includes("key=eq.")) return J([]);
    return J(cfgRows);
  }
  if (u.includes("/rest/v1/seasons")) return J([{ id: "S1", number: 1 }]);
  if (u.includes("/rest/v1/teams")) return J(TEAMS);
  if (u.includes("/rest/v1/games")) return J(games);
  if (u.includes("/rest/v1/discord_post_log")) {
    if (m === "POST") {
      const b = JSON.parse(init.body), k = `${b.kind}/${b.ref}`;
      if (claims.has(k)) return new Response(null, { status: 409 });
      claims.add(k); return new Response(null, { status: 201 });
    }
    if (m === "DELETE") { released.push(decodeURIComponent(u.split("ref=eq.")[1] || "")); return new Response(null, { status: 204 }); }
  }
  if (/discord\.com\/api\/v10\/channels\/[^/]+\/messages/.test(u)) {
    if (postStatus !== 204) return new Response("no", { status: postStatus });
    posts.push({ channel: u.match(/channels\/([^/]+)\//)[1], ...JSON.parse(init.body) });
    return new Response(null, { status: 204 });
  }
  return J([]);
};

const mod = await import(new URL("../jobs/discord-scheduler.js", import.meta.url).pathname);
const tick = () => mod.default(new Request("https://x/.netlify/functions/discord-scheduler"));
const now = (dry = false) => mod.runLineupReminder({ dry });
/* the ordinary tick ALSO fires the club game-night reminders through postChannel, and since v2.96
   the server-pick ask lands in the SAME management room, so neither a count of every post nor a
   count of that room's posts is a count of this one. Match the post itself. */
const calls = () => posts.filter((p) => p.channel === "mgmtroom" && /Set tonight's lines now/.test(p.content || ""));
const serverCalls = () => posts.filter((p) => p.channel === "mgmtroom" && /Server picks for tonight/.test(p.content || ""));

console.log("— the call itself");
{
  reset();
  const r = await now();
  A("the run is clean", r.ok && r.errors.length === 0, JSON.stringify(r.errors));
  A("one post, to the management room", posts.length === 1 && posts[0].channel === "mgmtroom");
  const c = posts[0].content;
  A("it pings the one management role", /<@&MGMT>/.test(c) && !/<@&OWN>/.test(c));
  A("...by listing that role, with no broad parse (v6.03)", JSON.stringify(posts[0].allowed_mentions) === JSON.stringify({ parse: [], roles: ["MGMT"] }), JSON.stringify(posts[0].allowed_mentions));
  A("it says tonight, and how many games", /\*\*Tonight: 3 games/.test(c), c.split("\n")[1].slice(0, 90));
  A("it names the deadline as the night's FIRST lock", /All of tonight's sheets are due by .* when the night's first game locks/.test(c.replace(/\*/g, "")), c.split("\n")[2]);
  A("...counting only tonight's sheets (6 slots, 1 filed)", /Still to file tonight: \*\*5 of 6\*\*/.test(c), c.split("\n")[3]);
  A("...naming the clubs", /BOS 2/.test(c) && /DAL 3/.test(c), c.split("\n")[3]);
  A("it does NOT claim the later games lock then (Rule 5.3)",
    /own lock 30 minutes before its own puck drop/.test(c));
  /* v3.08 — this block used to demand "the price of a post-lock change": one in-game minor per
     player. v3.05 abolished that penalty on the commissioner's ruling, so the pin was holding a
     post in place that promised clubs a punishment the league no longer has. Re-pointed at what
     Rule 5.3 says now: the lock publishes the sheet, it does not close it. */
  A("...and it says what the lock actually does",
    /publishes the sheet to your opponent, it does not close it/.test(c), c.split("\n").pop().slice(0, 150));
  A("...that a late change is free", /at no cost/.test(c) && !/in-game minor/.test(c));
  /* v5.84 (commissioner, 2026-12-17: "there is no position lock, so any player can play any position"; "A team MUST play a
     roster player over a training camp player regardless of position as long as they are available"): the conditions are
     Rule 5.3's (a rostered or accepted camp player, an eligible lineup) and Rule S2.5's precedence; no position rule, and
     no weekly appearance limit (deleted in v5.77). Edits 19 and 20 to Rule 5.3 (commissioner, 2026-12-17: "Approve 19 and
     20"): S2.5's order is the third condition of a free late change */
  A("...with the conditions it still has to meet",
    /active roster or is a training camp player who accepted your request for that game, the lineup stays eligible \(Rule 5\.2\), and no eligible rostered player who said Available for the game sits for a training camp player \(Rule S2\.5\)\. Any player may play any position, goal included\./.test(c)
      && !/plays before any training camp player/.test(c) && !/position rules/.test(c) && !/appearance limits/.test(c), c.split("\n").pop().slice(0, 400));
  A("...and that the opponent is told", /reported to the other club automatically/.test(c));
  A("no link preview", posts[0].flags === 4);
}

console.log("\n— the deadline is derived, never a fixed clock");
{
  reset();
  const r = await now(true);
  const firstPd = Math.min(...games.map((g) => Date.parse(g.scheduled_at)));
  A("due exactly 30 minutes before the night's first puck drop", Date.parse(r.lineups.dueAt) === firstPd - 30 * MIN,
    new Date(r.lineups.dueAt).toISOString() + " vs " + new Date(firstPd - 30 * MIN).toISOString());
  /* a night that starts at 8:15 must move its own deadline, not sit at 8:30 */
  reset({ leadH: 2.25, count: 1 });
  const r2 = await now(true);
  A("...so a night that starts earlier moves its own deadline with it",
    Date.parse(r2.lineups.dueAt) === Math.min(...games.map((g) => Date.parse(g.scheduled_at))) - 30 * MIN);
}

console.log("\n— the window");
{
  reset({ leadH: 6, count: 1 });
  let body = await (await tick()).json();
  A("six hours out it waits and says when it is due", /the reminder is due in \d+ min/.test(String(body.lineups)) && calls().length === 0, String(body.lineups));

  reset({ leadH: 3.5, count: 1 });
  body = await (await tick()).json();
  A("inside four hours the ordinary tick sends it", calls().length === 1, String(body.lineups));

  reset({ leadH: 0.6, count: 1 });
  body = await (await tick()).json();
  A("still open at T-36m, so a lost tick catches up", calls().length === 1, String(body.lineups));
  /* v2.96: the server-pick ask shares this room and this window. The two are separate posts with
     separate claims, so one must never be mistaken for, or suppressed by, the other. */
  A("...and the server-pick ask is its own post, not folded into it", serverCalls().length === 1, String(body.serverPicks));
  A("...which lists the management role to ping, with no broad parse (v6.03)", JSON.stringify((serverCalls()[0] || {}).allowed_mentions) === JSON.stringify({ parse: [], roles: ["MGMT"] }), JSON.stringify((serverCalls()[0] || {}).allowed_mentions));

  reset({ leadH: 0.4, count: 1 });          // first lock already passed
  body = await (await tick()).json();
  A("once the first game has locked, tonight's call is over", calls().length === 0 && /no game night ahead/.test(String(body.lineups)), String(body.lineups));
}

console.log("\n— once a night, and only for that night");
{
  reset();
  await now();
  const first = posts.length;
  const again = await now();
  A("a second run posts nothing", posts.length === first && /already posted/.test(String(again.lineups)), String(again.lineups));
  A("the claim is keyed on the ET day", [...claims].length === 1 && /^lineup_reminder\/S1-\d{4}-\d{2}-\d{2}$/.test([...claims][0]), [...claims][0]);
}

console.log("\n— quiet and failure cases");
{
  reset({ lineups: [0, 1, 2].flatMap((i) => [{ game_id: `g${i}`, team_id: "t1", ...SIX }, { game_id: `g${i}`, team_id: "t2", ...SIX }]) });
  await now();
  A("a night with every sheet filed says so instead of a count", /Every sheet for tonight is already filed/.test(posts[0].content));

  /* v6.13 (mirror-gamenight-v4): five named is not a lineup of six. The call asked each row only whether it existed, so a
     club one player short read "nothing to do" on a game it would forfeit at the deadline (Rule 3.2) */
  reset({ lineups: [0, 1, 2].flatMap((i) => [{ game_id: `g${i}`, team_id: "t1", ...SIX }, { game_id: `g${i}`, team_id: "t2", ...SIX, goalie: null }]) });
  await now();
  A("a sheet with five named is still owed: the call counts it and names the club", /Still to file tonight: \*\*3 of 6\*\*/.test(posts[0].content) && /DAL 3/.test(posts[0].content) && !/BOS \d/.test(posts[0].content.split("\n")[3]),
    posts[0].content.split("\n")[3]);
  A("...and the read asks for the six columns", /select=game_id,team_id,center,lw,rw,ld,rd,goalie/.test(lineupUrl), lineupUrl);

  for (const v of ["off", "paused", "false"]) {
    reset({ cfgRows: [{ key: "lineup_reminder_enabled", value: v }] });
    const r = await now();
    A(`"${v}" stops it`, posts.length === 0 && /^paused/.test(String(r.lineups)), String(r.lineups));
  }
  reset({ cfgRows: [{ key: "discord_role_ids", value: ROLES }] });
  let r = await now();
  A("an unset management room is reported as unconfigured", r.unconfigured.some((u) => /nightly lineup reminder/.test(u)) && posts.length === 0);

  reset({ postStatus: 403 });
  r = await now();
  A("a definitive rejection is reported and the claim handed back", /403/.test(String(r.errors[0])) && released.length === 1, JSON.stringify(r.errors));

  reset({ postStatus: 500 });
  r = await now();
  A("a 5xx keeps its claim", released.length === 0);
}

console.log(`\n${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);
