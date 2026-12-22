// The club's game-night Discord post. Run: node tools/game-night-post.test.mjs
//
// Commissioner's ruling (2026-09-23), reversing the v2.78 lead: the post must WAIT for the night
// to lock and then say everything in ONE message. Before this it became eligible when a club's
// first game was 75 minutes away and carried the private lobby codes with it: 45 minutes before
// Rule 4.2 releases them, and while the server picks were still open, so it could not name a
// server at all.
//
// What must never break:
//   - nothing is posted before the night locks, and the gate is the DATABASE (public.night_board
//     returns no rows until then), not this file's clock;
//   - the one message names every one of that club's games tonight, with its time, its settled
//     server and its lobby code;
//   - a club's post is claimed once per night, so a wide catch-up window cannot double-post;
//   - it tells the truth about Rule 5.3: at the night's lock only the FIRST game's sheet is shut.
process.env.SUPABASE_URL = "https://sb.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "k";
process.env.DISCORD_BOT_TOKEN = "t";

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };
const MIN = 60000;
const TEAMS = [
  { id: "t1", code: "BOS", name: "Bruins", discord_channel_id: "ch1", discord_role_id: "r1" },
  { id: "t2", code: "DAL", name: "Stars", discord_channel_id: "ch2", discord_role_id: "r2" },
  { id: "t3", code: "VAN", name: "Canucks", discord_channel_id: null, discord_role_id: "r3" },
];

let games, posts, claims, released, boardCalls, boardGate, cfgRows, fetched = [];

/* THE CLOCK. The scheduler decides "tonight" from the clock (a night is an ET calendar day, as it is for
   public.night_board), so a suite that builds its fixtures from the REAL clock passes or fails by the
   hour it runs: late in the evening a catch-up night (first game 24 minutes ago, last one 16 minutes
   ahead) runs past ET midnight and splits into two nights. Earlier fixes slid fixtures around the
   real time and still missed the upcoming midnight. So the clock is not real here: every block pins
   "now" to an instant relative to ONE fixed game night, and the scheduler, which reads Date.now() and
   new Date(), reads this clock too. Nothing in this file depends on when it runs. */
const RealDate = Date;
let NOW = RealDate.now();
class TestDate extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(NOW); }
  static now() { return NOW; }
}
globalThis.Date = TestDate;
/* the night: Thursday October 8, 2026, first puck drop 9:00 PM EDT (01:00 UTC on the 9th) */
const FIRST = RealDate.parse("2026-10-09T01:00:00Z");

/* A night of three games `spacing` minutes apart (35 by default: 9:00, 9:35 and 10:10 PM ET), and the
   clock set `atMin` minutes after its first puck drop (negative is before it). The night's lock is
   first puck drop minus 30 minutes, so atMin -30 is exactly the lock. */
function reset(over = {}) {
  const sp = over.spacing ?? 35;
  NOW = FIRST + (over.atMin ?? -75) * MIN;
  games = over.games || [
    { id: "g1", week: 1, stage: "regular", voided: false, status: "scheduled", home_team_id: "t1", away_team_id: "t2", scheduled_at: new Date(FIRST).toISOString(), game_code: "AAA111" },
    { id: "g2", week: 1, stage: "regular", voided: false, status: "scheduled", home_team_id: "t2", away_team_id: "t1", scheduled_at: new Date(FIRST + sp * MIN).toISOString(), game_code: "BBB222" },
    { id: "g3", week: 1, stage: "regular", voided: false, status: "scheduled", home_team_id: "t1", away_team_id: "t2", scheduled_at: new Date(FIRST + sp * 2 * MIN).toISOString(), game_code: "CCC333" },
  ];
  cfgRows = over.cfgRows || [{ key: "discord_mgmt_room_management_announcements_id", value: "mgmtroom" }];
  boardGate = over.boardGate ?? null;   // null = honor the real lock; true/false = force
  posts = []; claims = new Set(); released = []; boardCalls = []; fetched = [];
}
reset();

/* The stand-in for public.night_board: it applies the SAME rule the real one does — no rows until
   the night's first puck drop minus 30 minutes — and settles a server for each game. */
const nightBoard = (day) => {
  boardCalls.push(day);
  const night = games.filter((g) => !g.voided && etYmd(g.scheduled_at) === day)
    .sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at));
  if (!night.length) return [];
  const lock = Date.parse(night[0].scheduled_at) - 30 * MIN;
  const open = boardGate === null ? Date.now() >= lock : boardGate;
  if (!open) return [];
  const SRV = ["NA Central", "NA West", "NA Northeast"];
  return night.map((g, i) => ({
    game_id: g.id, scheduled_at: g.scheduled_at, home_team_id: g.home_team_id, away_team_id: g.away_team_id,
    game_code: g.game_code, server: SRV[i % SRV.length],
    lineup_lock_at: new Date(Date.parse(g.scheduled_at) - 30 * MIN).toISOString(),
  }));
};
const etYmd = (iso) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(iso));

globalThis.fetch = async (url, init = {}) => {
  const u = String(url), m = (init.method || "GET").toUpperCase();
  fetched.push(u);
  const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
  if (u.includes("/rest/v1/rpc/night_board")) return J(nightBoard(JSON.parse(init.body).p_day));
  if (u.includes("/rest/v1/rpc/week_availability_deadline")) return J(null);
  if (u.includes("/rest/v1/rpc/availability_unanswered")) return J([]);
  if (u.includes("/rest/v1/game_lineups")) return J([]);
  if (u.includes("/rest/v1/game_vetoes")) return J([]);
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
    posts.push({ channel: u.match(/channels\/([^/]+)\//)[1], ...JSON.parse(init.body) });
    return new Response(null, { status: 204 });
  }
  return J([]);
};

const mod = await import(new URL("../jobs/discord-scheduler.js", import.meta.url).pathname);
const tick = () => mod.default(new Request("https://x/.netlify/functions/discord-scheduler"));
/* only the club game-night post: the tick also fires the lineup and server-pick asks */
const clubPosts = () => posts.filter((p) => /Game night\./.test(p.content || ""));

console.log("— the codes come from the board, and only from the board");
{
  reset({ atMin: -75 });
  await tick();
  const sel = fetched.find((u) => u.includes("/rest/v1/games?"));
  A("the scheduler's own games query no longer pulls the lobby codes", sel && !/game_code/.test(sel), sel && sel.slice(sel.indexOf("select="), sel.indexOf("select=") + 130));
}

console.log("\n— before the night locks, nothing goes out");
{
  reset({ atMin: -75 });                  // 75 minutes out: exactly where the old bug fired
  const body = await (await tick()).json();
  A("no club post at T-75", clubPosts().length === 0, String(body.reminders));
  A("...and it says when the night locks", /nothing to post yet/.test(String(body.reminders)), String(body.reminders));
  A("no lobby code reached Discord", !posts.some((p) => /AAA111|BBB222|CCC333/.test(p.content || "")));
  A("no claim was taken, so the real post is not blocked later", ![...claims].some((k) => k.startsWith("game_reminder/")));

  reset({ atMin: -36 });                  // 36 minutes out: still 6 minutes before the lock
  await tick();
  A("still nothing six minutes before the lock", clubPosts().length === 0);
}

console.log("\n— at the lock, one message per club with everything in it");
{
  reset({ atMin: -30, boardGate: true });                    // the lock exactly
  const body = await (await tick()).json();
  A("both roomed clubs are posted to", clubPosts().length === 2, String(body.reminders));
  const bos = clubPosts().find((p) => p.channel === "ch1");
  A("BOS got its own room", !!bos);
  /* v6.03: the roles in the text are listed one by one (the club and tonight's opponents), with no broad parse */
  const am = bos.allowed_mentions || {}, tagged = [...new Set((bos.content.match(/<@&\w+>/g) || []).map((t) => t.slice(3, -1)))];
  A("its ping lists exactly the club roles in its text", JSON.stringify(am.parse) === "[]" && !am.users && tagged.includes("r1") && JSON.stringify((am.roles || []).slice().sort()) === JSON.stringify(tagged.slice().sort()), JSON.stringify(am));
  const c = bos.content;
  A("it names all three of the night's games", (c.match(/^• /gm) || []).length === 3, (c.match(/^• /gm) || []).length);
  A("...each with its time", /9:|10:|:\d\d [AP]M ET/.test(c));
  A("...each with its settled server", /server \*\*NA Central\*\*/.test(c) && /server \*\*NA West\*\*/.test(c) && /server \*\*NA Northeast\*\*/.test(c));
  A("...each with its lobby code", /`AAA111`/.test(c) && /`BBB222`/.test(c) && /`CCC333`/.test(c));
  A("it is ONE message, not one per game", clubPosts().filter((p) => p.channel === "ch1").length === 1);
  A("it says the picks are locked and the servers final", /Server picks are locked for the night/.test(c));
  A("it says the codes are not for a public channel", /never a public channel/.test(c));
  /* v5.30 (commissioner, 2026-12-11): the night's lock is the lineup deadline for every game of the night (Rule 3.2); each
     later sheet is still published at its own lock (Rule 5.3), so the post says both and names no time to file by */
  A("it says tonight's lineup deadline has passed, at the night's lock (Rule 3.2)",
    /Tonight's lineup deadline has passed/.test(c) && /forfeited \(Rule 3\.2\)/.test(c) && !/still open/.test(c),
    c.split("\n").find((l) => /deadline/.test(l)));
  A("...and it names when each later sheet is published, before its OWN puck drop (Rule 5.3)",
    /published to your opponent 30 minutes before its OWN puck drop/.test(c) && /the \d?\d:\d\d [AP]M sheet at \d?\d:\d\d [AP]M/.test(c) && /at no cost/.test(c),
    c.split("\n").find((l) => /sheet at/.test(l)));
  /* v5.84 (edits 19 and 20 to Rule 5.3, commissioner, 2026-12-17: "Approve 19 and 20"): the post sent at the night's lock,
     while later sheets are still open, gives a swap the same three conditions as the catch-up below, S2.5's order among
     them, and no position rule (the adversarial check of 2026-12-17, late evening Eastern, found this branch with none) */
  A("...and a swap is free only within Rule 5.3's three conditions, S2.5's order among them, any position allowed",
    /swap a player at no cost, as long as the player is on your active roster or is a training camp player who accepted your request for that game, the lineup stays eligible \(Rule 5\.2\), and no eligible rostered player who said Available for the game sits for a training camp player \(Rule S2\.5\)\. Any player may play any position, goal included\./.test(c)
      && !/at no cost\.\s*$/m.test(c), c.split("\n").find((l) => /sheet at/.test(l)));
  A("no link preview", bos.flags === 4);
  A("the board was asked for exactly one night", new Set(boardCalls).size === 1, boardCalls.join(","));
}

console.log("\n— it never double-posts, and it catches up");
{
  reset({ atMin: -30, boardGate: true });
  await tick();
  const firstRound = clubPosts().length;
  await tick();
  A("a second tick in the same night posts nothing more", clubPosts().length === firstRound, `${firstRound} then ${clubPosts().length}`);

  reset({ atMin: 24, spacing: 20 });      // first game started 24 min ago, last is 16 min away: a catch-up
  await tick();
  A("a tick after puck drop still delivers the night", clubPosts().length === 2, String(clubPosts().length));
  const c = clubPosts()[0].content;
  A("...and still lists the game already under way", (c.match(/^• /gm) || []).length === 3);
  /* 24 minutes after the first puck drop the 9:20 and 9:40 PM sheets have locked too (each 30 minutes
     before its own game), so every sheet is locked: the clock is fixed, so this is exact now. */
  A("...and says every sheet for tonight is locked",
    /Every sheet for tonight is locked/.test(c), c.split("\n").find((l) => /\u{1F4CB}/u.test(l)));
  /* v5.84 (commissioner, 2026-12-17: "there is no position lock, so any player can play any position"; "A team MUST play a
     roster player over a training camp player regardless of position as long as they are available"): a late change needs
     a rostered or accepted camp player and an eligible lineup (Rule 5.3), never "the positions still work". Edits 19 and 20
     to Rule 5.3 (commissioner, 2026-12-17: "Approve 19 and 20"): S2.5's order is the third condition of a free late change */
  A("...with Rule 5.3's three late-change conditions, S2.5's order among them, and no position rule",
    /or is a training camp player who accepted your request for that game, the lineup stays eligible \(Rule 5\.2\), and no eligible rostered player who said Available for the game sits for a training camp player \(Rule S2\.5\)\. Any player may play any position, goal included\./.test(c)
      && !/plays before any training camp player/.test(c) && !/positions still work/.test(c), c.split("\n").find((l) => /\u{1F4CB}/u.test(l)));

  reset({ atMin: 6, spacing: 4 });        // the first game is under way, the last is not
  await tick();
  const late = clubPosts()[0];
  A("a catch-up mid-night still delivers the whole night",
    late && (late.content.match(/^• /gm) || []).length === 3);

  reset({ atMin: 120 });                  // the night's LAST game has already started
  const over = await (await tick()).json();
  A("once the night's last game has started the window is shut", clubPosts().length === 0, String(over.reminders));
  A("...and it says so rather than failing silently", /no game night ahead/.test(String(over.reminders)), String(over.reminders));
}

console.log("\n— a club with no Discord room is reported, never silently dropped");
{
  reset({ atMin: -30, games: [
    { id: "gx", week: 1, stage: "regular", voided: false, status: "scheduled", home_team_id: "t1", away_team_id: "t3", scheduled_at: new Date(FIRST).toISOString(), game_code: "ZZZ999" },
  ] });
  const body = await (await tick()).json();
  const errs = JSON.stringify(body.errors || []);
  A("the roomless club is named in errors", /VAN has no Discord room/.test(errs), errs.slice(0, 160));
  A("...and its opponent is still posted to", clubPosts().length === 1);
}

console.log("\n— it never asserts a server the resolver did not choose");
{
  reset({ atMin: -30, boardGate: true });
  const real = globalThis.fetch;
  globalThis.fetch = async (u, i) => {
    if (String(u).includes("rpc/night_board")) {
      const rows = nightBoard(JSON.parse(i.body).p_day).map((r, k) => (k === 1 ? { ...r, server: null } : r));
      return new Response(JSON.stringify(rows), { status: 200, headers: { "content-type": "application/json" } });
    }
    return real(u, i);
  };
  await tick();
  globalThis.fetch = real;
  const c = clubPosts()[0].content;
  const settling = c.split("\n").find((l) => /settling/.test(l)) || "";
  A("an unsettled game says so", /still settling/.test(c), settling);
  A("...and that line names NO server at all, standard or otherwise", settling && !/server \*\*/.test(settling), settling);
  A("...and it points at where the answer will be", /check the schedule desk/.test(settling));
  A("...and the post drops the word 'final' when one is missing", !/servers above are final/.test(c));
  A("the settled games in the same post still name their own server", /server \*\*NA Central\*\*/.test(c));
}

console.log("\n— a voided game is never announced");
{
  reset({ atMin: -30, boardGate: true });
  games[1].voided = true;
  await tick();
  const c = clubPosts()[0].content;
  A("the voided game is left out", !/BBB222/.test(c) && (c.match(/^• /gm) || []).length === 2);
}

console.log("\n— if the board cannot be read, nothing is invented");
{
  reset({ atMin: -30, boardGate: true });
  const real = globalThis.fetch;
  globalThis.fetch = async (u, i) => (String(u).includes("rpc/night_board")
    ? new Response("boom", { status: 500 }) : real(u, i));
  const body = await (await tick()).json();
  globalThis.fetch = real;
  A("no post goes out on a failed board", clubPosts().length === 0, String(body.reminders));
  A("...and the failure is reported, not swallowed", /night board/i.test(JSON.stringify(body.errors || []) + String(body.reminders)));
}

console.log("\nv5.44: the off switch stops the post, on the tick and on the ops door");
/* commissioner, 2026-12-12: "Can you disable the game night info discord messages that are sent to the team channels that
   show the games and codes and servers?" Paused, not deleted: app_config.game_night_post_enabled. */
{
  const withSwitch = (v) => [{ key: "discord_mgmt_room_management_announcements_id", value: "mgmtroom" }, { key: "game_night_post_enabled", value: v }];
  for (const v of ["off", "OFF", " paused ", "false", "0", "no"]) {
    reset({ atMin: -30, boardGate: true, cfgRows: withSwitch(v) });
    const body = await (await tick()).json();
    A(`"${v}": no club post at the night's lock`, clubPosts().length === 0, String(body.reminders));
    A(`"${v}": no lobby code reached Discord`, !posts.some((p) => /AAA111|BBB222|CCC333/.test(p.content || "")));
    A(`"${v}": no claim taken, so turning it back on still posts that night`, ![...claims].some((k) => k.startsWith("game_reminder/")));
    A(`"${v}": the run says why`, new RegExp(`paused \\(app_config\\.game_night_post_enabled=${v.trim().toLowerCase()}\\)`).test(String(body.reminders)), String(body.reminders));
    A(`"${v}": and is not an error`, !JSON.stringify(body.errors || []).includes("game") && !body.error, JSON.stringify(body.errors));
  }

  /* the board still read: public.night_board settles every game's server at the night's lock, and that is not the post */
  reset({ atMin: -30, boardGate: true, cfgRows: withSwitch("off") });
  await tick();
  A("paused, the night board is still read (it settles the night's servers)", boardCalls.length === 1, boardCalls.join(","));

  /* before the lock a paused post says both things */
  reset({ atMin: -75, cfgRows: withSwitch("off") });
  const early = await (await tick()).json();
  A("before the lock it says nothing is due yet, and that it is paused", /nothing to post yet \(paused/.test(String(early.reminders)), String(early.reminders));
  A("the switch is this post's alone: the management room asks still go out", posts.some((p) => p.channel === "mgmtroom"), posts.map((p) => p.channel).join(","));

  /* the ops door: ?post=game-night, posting and dry */
  reset({ atMin: -30, boardGate: true, cfgRows: withSwitch("off") });
  const door = await mod.runGameNight({ dry: false });
  A("the ops door posts nothing while paused", clubPosts().length === 0 && /paused/.test(String(door.reminders)), JSON.stringify(door).slice(0, 160));
  A("...and takes no claim", ![...claims].some((k) => k.startsWith("game_reminder/")));
  const dryRun = await mod.runGameNight({ dry: true });
  A("its dry run says paused", /paused \(app_config\.game_night_post_enabled=off\)/.test(String(dryRun.paused)), JSON.stringify(dryRun.paused));
  A("...and posts nothing", posts.length === 0);

  /* on, or anything that is not an off word, posts exactly as before */
  for (const v of ["on", "yes", ""]) {
    reset({ atMin: -30, boardGate: true, cfgRows: withSwitch(v) });
    await tick();
    A(`"${v}": both roomed clubs are posted to`, clubPosts().length === 2, String(clubPosts().length));
  }
  reset({ atMin: -30, boardGate: true, cfgRows: withSwitch("on") });
  const dryOn = await mod.runGameNight({ dry: true });
  A("switched on, the dry run reports no pause", dryOn.paused === null, JSON.stringify(dryOn.paused));
}

console.log(`\n${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);
