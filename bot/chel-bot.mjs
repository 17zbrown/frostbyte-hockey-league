// Chel Gaming gateway bot — the always-on process that runs on the Oracle Cloud VM.
//
// This is the SAME bot identity the Netlify functions use (same DISCORD_BOT_TOKEN, same
// application) — it just holds a live gateway connection so joins and departures are heard
// the second they happen, instead of on the next 2–5 minute sweep. The sweeps stay on as
// the reconciliation backstop; if this process dies, they quietly take over.
//
// All real logic lives in handlers.mjs (testable without discord.js). This file only maps
// discord.js events onto it, heartbeats every minute, and dies loudly so systemd restarts it.
//
// NOT in this process, on purpose: the EA score poller. It ran here until 2026-09-17, which
// meant the exit below on an unrecoverable gateway close took the league's only working
// box-score importer down with it (audit P2-15). It is its own systemd unit now —
// ea-poll-service.mjs / deploy/chel-ea-poll.service — with its own heartbeat (rl_ea-poll-vm),
// so a Discord-side outage on a game night costs welcomes, not box scores.
//
// Env (same four the Netlify functions use):
//   DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { Client, GatewayIntentBits, Partials, Events } from "discord.js";
import { createHandlers, createLiveLanes } from "./handlers.mjs";
import { createStaffAlerter } from "./staff-alerts.mjs";
import { createRoleSyncer } from "./role-sync.mjs";
import { createClubNotices } from "./club-notices.mjs";
import { createDms } from "./dms.mjs";
import { createClient } from "@supabase/supabase-js";

const env = {
  SB_URL: process.env.SUPABASE_URL,
  SB_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  BOT: process.env.DISCORD_BOT_TOKEN,
  GUILD: process.env.DISCORD_GUILD_ID,
};
const missing = Object.entries(env).filter(([, v]) => !v).map(([k]) => k);
if (missing.length) {
  console.error(`gateway-bot: missing env (${missing.join(", ")}) — check /etc/chel-bot.env`);
  process.exit(1);
}

/* The heartbeat must answer "is this bot hearing Discord", not "is this process running".
   Without this the timer below keeps stamping a healthy row while the gateway is dead, and
   both the Automations panel and automation_watchdog stay green over a deaf bot. */
let ready = false;
const H = createHandlers(env, {
  gatewayState: () => {
    // discord.js Status.Ready === 0; ws.status is the live shard state, not a cached flag.
    const st = client && client.ws ? client.ws.status : null;
    return { connected: ready && st === 0, detail: ready ? `ws status ${st}` : "never reached ready" };
  },
});

// Guilds for channel metadata; GuildMembers (privileged — already enabled in the Developer
// Portal for the welcome sweep) for join/leave events. Partials so a leave still fires for
// members who joined before this process started.
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
  partials: [Partials.GuildMember, Partials.User],
});

// discord.js members -> the plain shape handlers.mjs expects.
const shape = (m) => ({
  id: m.id,
  bot: !!(m.user && m.user.bot),
  pending: !!m.pending,
  username: (m.user && m.user.username) || null,
  globalName: (m.user && m.user.globalName) || null,
  nick: m.nickname || null,
  joinedAt: m.joinedAt ? m.joinedAt.toISOString() : null,
});
const ours = (m) => m && m.guild && m.guild.id === env.GUILD;

client.on(Events.GuildMemberAdd, (m) => {
  if (!ours(m)) return;
  H.onMemberAdd(shape(m)).then((r) => console.log(`join ${m.id}: ${r}`));
});
client.on(Events.GuildMemberUpdate, (before, after) => {
  if (!ours(after)) return;
  H.onMemberUpdate(shape(before), shape(after)).then((r) => { if (r !== "ignored") console.log(`screening-pass ${after.id}: ${r}`); });
});
client.on(Events.GuildMemberRemove, (m) => {
  if (!ours(m)) return;
  H.onMemberRemove(shape(m)).then((r) => console.log(`leave ${m.id}: ${r}`));
});

client.once(Events.ClientReady, (c) => {
  ready = true;
  console.log(`gateway-bot: connected as ${c.user.tag} — watching guild ${env.GUILD}`);
  H.beat().catch((e) => console.error("first heartbeat failed:", e.message));
  /* Anything that arrived while this process was down was never delivered to anyone — Realtime
     does not replay. Sweep on the way up, and every 10 minutes after, so a restart during a busy
     evening does not quietly eat a complaint. The claim log makes a repeat impossible. */
  const sweep = () => DESK.catchUp()
    .then((r) => { if (r && (r.announced || r.seeded)) console.log(`desk catch-up: ${JSON.stringify(r)}`); })
    .catch((e) => console.error("desk catch-up failed:", e.message));
  sweep();
  setInterval(sweep, 600_000);
  /* role queue replay: rows written while this process was down were never delivered — re-read
     the recent window; the debounce dedupes and converged members cost one no-op each */
  const roleSweep = () => RS.catchUp()
    .then((r) => { if (r && r.replayed) console.log(`role-sync catch-up: replayed ${r.replayed}`); })
    .catch((e) => console.error("role-sync catch-up failed:", e.message));
  roleSweep();
  /* club notices: a signing, waiver, trade or roster move written while this process was down is
     otherwise never posted into the club's room */
  const clubSweep = () => CLUB.catchUp()
    .then((n) => { if (n) console.log(`club-notice catch-up: posted ${n}`); })
    .catch((e) => console.error("club-notice catch-up failed:", e.message));
  clubSweep();
  setInterval(clubSweep, 300_000);
  const dmSweep = () => DMS.catchUp()
    .then((n) => { if (n) console.log(`dm catch-up: sent ${n}`); })
    .catch((e) => console.error("dm catch-up failed:", e.message));
  dmSweep();
  setInterval(dmSweep, 300_000);
  setInterval(roleSweep, 600_000);
});
client.on(Events.Error, (e) => console.error("gateway error:", e.message));
/* Events.ShardError carries the real reason for a fatal close ("Used disallowed intents",
   "Authentication failed"). discord.js does not surface it anywhere else, so without this
   listener the one useful line is discarded. */
client.on(Events.ShardError, (e) => console.error("shard error:", (e && e.message) || e));
client.on(Events.ShardReconnecting, () => console.warn("gateway reconnecting…"));
/* discord.js emits ShardDisconnect ONLY for close codes it will NOT recover from — bad token,
   disallowed/invalid intents, invalid shard. It does not reconnect, does not throw, and does not
   exit: the process would sit here forever, event loop held open by the heartbeat interval,
   looking healthy to systemd and to the watchdog while hearing nothing. Exit instead, so
   Restart=always cycles it and — if the cause is permanent — the start limit trips, the
   heartbeat goes stale, and the watchdog pages. The Netlify sweeps carry the load throughout. */
client.on(Events.ShardDisconnect, (event) => {
  const code = event && event.code;
  console.error(`gateway closed unrecoverably (code ${code}) — exiting so this cannot sit here deaf`);
  H.beat({ fatal: `gateway closed with code ${code}` })
    .catch(() => {})
    .finally(() => process.exit(1));
});

/* v3.73 (commissioner, 2026-09-29): the game-incident log and its instant rulings lane were retired
   ("You can remove the game-incident log. I dont think that will be used."). */
const DESK = createStaffAlerter(env);
const RS = createRoleSyncer(env);
const CLUB = createClubNotices(env);
/* direct messages the league asks the bot to send one member (v2.75: the Rule 5.1 availability nudge) */
const DMS = createDms(env);
/* v6.11: whether each instant lane is on Realtime, and since when it has not been (bot/handlers.mjs createLiveLanes).
   These were four booleans the heartbeat carried and nothing read. A lane off Realtime for more than ten minutes now
   fails the heartbeat, counted from startup for a lane that never subscribes. The keys are the LANES keys below. */
const LIVE = createLiveLanes(["staff-alerts", "role-sync", "club-notices", "dms"]);
/* Tables whose arrival is work for a department. Adding a table here is the whole job:
   staff-alerts.mjs decides the room, or stays silent. */
const DESK_TABLES = ["action_requests", "owner_applications", "staff_applications",
  "management_applications", "ea_ingest_log", "staff_votes"];
if (env.SB_URL && env.SB_KEY) {
  const sb = createClient(env.SB_URL, env.SB_KEY, { auth: { persistSession: false } });
  /* ---- instant staff-desk alerts ----
     A member files a complaint or an application and the owning department hears about it in its
     own room within a second. The daily casework nudge stays on as the "still unresolved" chaser;
     this is the arrival bell. discord-sync re-runs the same routing as a catch-up, and the shared
     discord_post_log claim means only one of the two ever posts. */
  const deskCh = sb.channel("staff-desk-alerts");
  for (const table of DESK_TABLES) {
    /* v6.19 (Rule 2.6): a nomination is work for the staff once its nominee accepts it, an update of the row (asked to
       pending). The insert is the question to the nominee, or an appointment by the league office, which has no vote */
    const event = table === "management_applications" ? "UPDATE" : "INSERT";
    deskCh.on("postgres_changes", { event, schema: "public", table }, (payload) => {
      DESK.announce(table, payload.new)
        .then((r) => { if (r !== "skip") console.log(`desk alert ${table}/${payload.new && payload.new.id}: ${r}`); });
    });
  }
  /* an EA import is INSERTed as pending and only later marked unmatched, so the update matters
     more than the insert for that one table */
  deskCh.on("postgres_changes", { event: "UPDATE", schema: "public", table: "ea_ingest_log" }, (payload) => {
    const before = payload.old || {}, after = payload.new || {};
    if (before.status === after.status) return;              // only the transition INTO unmatched
    DESK.announce("ea_ingest_log", after)
      .then((r) => { if (r !== "skip") console.log(`desk alert ea_ingest_log/${after.id}: ${r}`); });
  });
  deskCh.subscribe((status) => {
    LIVE.set("staff-alerts", status === "SUBSCRIBED");
    console.log(`staff-desk alerts: ${status}`);
  });

  /* ---- instant role sync ----
     A signup, withdrawal, roster move, seat appointment, or role/department change reflects in
     the member's Discord roles within seconds instead of on the next 2-minute sweep. Database
     triggers decide who a change affects and write role_sync_queue; the bot listens to that ONE
     table — its INSERT payloads always name the member, where raw DELETE events on RLS tables
     arrive stripped to a bare id (realtime.apply_rls filters old rows to pkey even for the
     service role). Same rules module as the sweep (shared/roles.mjs). The sweep remains the
     backstop for everything the triggers can't see: new links, Discord-side edits, season flips. */
  /* ---- club notices, instantly ----
     public.club_notify() writes one row per club per event (signing, waiver, trade step, loan,
     squad move, block flag, offer); this posts it into the club's private room within a second.
     The site notifications for the Owner/GM/AGM are written by the database in the same call. */
  sb.channel("club-notices")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "club_notices" }, (payload) => {
      CLUB.announce(payload.new).then((r) => { if (r !== "skip") console.log(`club notice ${payload.new && payload.new.id}: ${r}`); });
    })
    .subscribe((status) => {
      LIVE.set("club-notices", status === "SUBSCRIBED");
      console.log(`club notices: ${status}`);
    });

  sb.channel("discord-dms")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "discord_dms" }, (payload) => {
      DMS.send(payload.new).then((r) => { if (r !== "skip") console.log(`dm ${payload.new && payload.new.id}: ${r}`); });
    })
    .subscribe((status) => {
      LIVE.set("dms", status === "SUBSCRIBED");
      console.log(`direct messages: ${status}`);
    });

  sb.channel("role-sync")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "role_sync_queue" }, (payload) => {
      const row = payload.new || {};
      RS.enqueue(row.profile_id, row.reason || "queue");
    })
    .subscribe((status) => {
      LIVE.set("role-sync", status === "SUBSCRIBED");
      console.log(`instant role sync: ${status}`);
    });
}

// The heartbeat is the watchdog's view of this process: rl_gateway-bot every minute, and the
// per-run result alongside it. Stop beating and the automation_watchdog pages within ~25 min.
// `lanes` is what lets a failed role PATCH or club-room post flip ok:false — each lane counts its
// own failures (sum.errors / lastErrorAt / lastError) and beat() grades the last hour of them.
const LANES = [
  { key: "role-sync", sum: RS.sum }, { key: "club-notices", sum: CLUB.sum }, { key: "dms", sum: DMS.sum },
  { key: "staff-alerts", sum: DESK.sum },
];
setInterval(() => H.beat({ extra: {
    deskAlertsLive: LIVE.isLive("staff-alerts"), deskAlerts: DESK.sum.announced, deskSuppressed: DESK.sum.suppressed, deskErrors: DESK.sum.errors,
    roleSyncLive: LIVE.isLive("role-sync"), roleSynced: RS.sum.synced, rolePatched: RS.sum.patched, roleErrors: RS.sum.errors,
    roleRetried: RS.sum.retried, roleDropped: RS.sum.dropped, roleTimedOut: RS.sum.timedOut,
    clubNoticesLive: LIVE.isLive("club-notices"), clubNotices: CLUB.sum.announced, clubNoticesFailed: CLUB.sum.failed,
    clubNoticesUnconfirmed: CLUB.sum.unconfirmed, clubNoticesUnstamped: CLUB.sum.stampFailed, clubNoticeErrors: CLUB.sum.errors,
    dmsLive: LIVE.isLive("dms"), dmsSent: DMS.sum.sent, dmsRefused: DMS.sum.refused, dmsUnconfirmed: DMS.sum.unconfirmed, dmErrors: DMS.sum.errors,
    dmsStale: DMS.sum.stale,     // v5.93: DMs past their stale_at, recorded and not sent
    dmsCut: DMS.sum.cut },       // v6.11: DMs longer than Discord's 2,000 characters, sent cut with an ellipsis
  lanes: LANES, realtime: LIVE.report() })
  .catch((e) => console.error("heartbeat failed:", e.message)), 60_000);

for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, async () => {
    console.log(`gateway-bot: ${sig} — shutting down`);
    /* v5.93: a DM between its claim and Discord's answer is stranded if the process exits under it (a later process
       stamps it unconfirmed ten minutes on). Stop claiming and give the sends under way up to 5 s; systemd waits 90. */
    try { const left = await DMS.drain(5000); if (left) console.warn(`gateway-bot: ${left} DM send(s) still under way at exit`); }
    catch (e) { console.error("gateway-bot: DM drain failed:", e.message); }
    try { await client.destroy(); } catch {}
    process.exit(0);
  });
}

client.login(env.BOT).catch((e) => {
  // An invalid token can't self-heal; exit non-zero so systemd's restart budget applies.
  console.error("gateway-bot: login failed —", e.message);
  process.exit(1);
});
