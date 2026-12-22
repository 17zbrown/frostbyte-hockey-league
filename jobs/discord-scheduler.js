// Scheduled job (a Supabase Edge Function fired by pg_cron since v4.06): time-based Discord posts (runs every 5 min, gated to America/New_York,
// de-duped so nothing ever double-posts across the 5-min cadence).
//   (A) #schedule  — Tuesdays 5:00pm ET: the week's slate + 3 featured matchups.
//   (B) #standings — Friday nights, once every game that week is final: a standings snapshot.
//   (C) team private channels, at the night's lock (30 min before its first game): their matchups. Paused by
//       app_config.game_night_post_enabled (v5.44, commissioner 2026-12-12).
//
// De-dupe: each one-shot post claims a row in public.discord_post_log (unique kind+ref); only the
// first claimant posts. Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DISCORD_BOT_TOKEN. Node 18+.

import crypto from "node:crypto";
import { noLinkPreviews, noLinkPreviewsEdit } from "../shared/discord-links.cjs";
/* v6.11: whole reads walk a key in pages, and the run result carries its last failure (shared/job-io.cjs says why) */
import { sbAllBy, withLastFailure } from "../shared/job-io.cjs";

/* v4.06: no schedule here. The database decides which host runs this job (public.job_hosts) and pg_cron's edge-discord-scheduler fires it every 5 minutes (edge/serve-job.mjs). */

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BOT = process.env.DISCORD_BOT_TOKEN;
const GUILD = process.env.DISCORD_GUILD_ID;   // only the #rules mirror needs it (it resolves the channel by name)
const UA = "DiscordBot (https://chelgamingleague.com,1.0)";

const sbHead = () => ({ apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" });
async function sbGet(path) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers: sbHead() });
  if (!r.ok) throw new Error(`GET ${path} -> ${r.status} ${(await r.text()).slice(0, 140)}`);
  const rows = await r.json();
  /* v6.03: exactly 1,000 rows is the API's silent cap, so the list may be cut short. Thrown, never acted on.
     KEEP IN SYNC with sbGet in jobs/discord-sync.js, which says why. */
  if (Array.isArray(rows) && rows.length === 1000 && !/[?&]limit=1000(&|$)/.test(path)) {
    throw Object.assign(new Error(`GET ${path.split("?")[0]} answered exactly 1,000 rows, the API's cap, so the list may be cut short. This read needs paging.`), { truncated: true });
  }
  return rows;
}
// Claim a one-shot post; true only for the first caller (unique PK -> 409 for the rest).
/* v6.11: a claim the database could not answer (anything but 201 or 409, or no answer at all) used to return false with
   a console line, and every caller reads false as "already posted". So a database error at 5:00 PM on a Tuesday read as
   a schedule that had gone out, and the run reported clean. It still returns false (never post without the claim), but
   the failure goes on the run's error list. It never throws: weeklySchedule and weeklyStandings are not in their own
   try, and a throw there would skip the game-night, casework, lineup and server reminders below them. */
async function claim(kind, ref, errors) {
  const fail = (why) => {
    const msg = `claim ${kind}/${ref} failed (${why}), so nothing was posted`;
    console.error(msg);
    if (errors) errors.push(msg);
    return false; // stay safe and don't post
  };
  let r;
  try {
    r = await fetch(`${SB_URL}/rest/v1/discord_post_log`, {
      method: "POST", headers: { ...sbHead(), Prefer: "return=minimal" }, body: JSON.stringify({ kind, ref }),
    });
  } catch (e) { return fail(String(e.message || e).slice(0, 120)); }
  if (r.status === 201) return true;
  if (r.status === 409) return false;
  return fail(`${r.status} ${(await r.text().catch(() => "")).slice(0, 120)}`);
}
// Hand a one-shot claim back so the next tick can retry. Only call this when Discord PROVABLY
// never took the message (non-2xx, or 429s we gave up on) — a transport error is ambiguous, the
// message may well have landed, and releasing on those would double-post.
async function release(kind, ref) {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/discord_post_log?kind=eq.${encodeURIComponent(kind)}&ref=eq.${encodeURIComponent(ref)}`,
      { method: "DELETE", headers: { ...sbHead(), Prefer: "return=minimal" } });
    if (!r.ok) console.error(`release ${kind}/${ref} -> ${r.status} ${(await r.text()).slice(0, 120)}`);
  } catch (e) { console.error(`release ${kind}/${ref} -> ${String(e.message || e)}`); }
}
// The single choke point for every Discord delivery, so it is also the only place that decides
// what "delivered" means. Always resolves to an outcome object — never undefined, never a raw
// Response — so an exhausted retry loop can't be mistaken for success by a caller that ignores it.
// `ambiguous` marks the one case where we don't know whether the message landed.
async function postWithRetry(url, headers, payload) {
  const ATTEMPTS = 4;
  /* No link previews (commissioner, 2026-09-22; every message on the server, 2026-10-01). Every
     post through here is a new message, so shared/discord-links.cjs sets SUPPRESS_EMBEDS on a plain
     one and wraps the links instead on one that carries its own embeds (the flag would hide them). */
  payload = noLinkPreviews(payload);
  for (let i = 0; i < ATTEMPTS; i++) {
    let r;
    try {
      r = await fetch(url, { method: "POST", headers, body: JSON.stringify(payload) });
    } catch (e) {
      return { ok: false, status: 0, ambiguous: true, error: `network error: ${String(e.message || e)}` };
    }
    if (r.ok) return { ok: true, status: r.status };
    if (r.status !== 429) {
      // A 4xx is a definitive rejection: bad payload, deleted webhook, missing permission. The
      // message did not land, so the claim is safe to release and retry.
      // A 5xx (or the Cloudflare error page that fronts Discord) may mean the message WAS delivered
      // and only the response was lost. Releasing on that would post the same reminder twice, which
      // is a worse outcome than missing one — so it stays claimed.
      const ambiguous = r.status >= 500 || r.status === 408;
      return { ok: false, status: r.status, ambiguous, error: `${r.status} ${(await r.text()).slice(0, 160)}` };
    }
    if (i === ATTEMPTS - 1) break; // out of attempts: don't burn the Retry-After wait we'll never use
    const ra = +(r.headers.get("retry-after") || 1);
    await new Promise((s) => setTimeout(s, (ra + 0.3) * 1000));
  }
  return { ok: false, status: 429, error: `rate limited, gave up after ${ATTEMPTS} attempts` };
}
// Informational posts (the schedule slate, the standings table) name every club, and every club
// name is a role mention — parse:["roles"] would fire a league-wide notification twice a week for
// a table, which trains people to mute the exact channels that later carry game reminders. The
// role pills still RENDER with parse:[], they just don't notify. A post that is genuinely FOR the people it names lists
// them: { users } or { roles } (v4.92: the broad { ping: true } is gone; it let member-written text ping any role).
/* Discord caps a message at 2000 characters. Split on line boundaries so nothing is lost; a
   single line longer than the cap is the only thing ever truncated. */
function splitForDiscord(text) {
  const chunks = [];
  let buf = "";
  for (const line of String(text == null ? "" : text).split("\n")) {
    const piece = line.length > 1990 ? line.slice(0, 1990) : line;
    if ((buf + "\n" + piece).length > 1990) { if (buf) chunks.push(buf); buf = piece; }
    else buf = buf ? buf + "\n" + piece : piece;
  }
  if (buf) chunks.push(buf);
  return chunks;
}
async function postWebhook(url, content, opts = {}) {
  if (!url) return { ok: false, status: 0, error: "no webhook url" };
  /* Discord caps a message at 2000 characters. Silently slicing meant the weekly schedule lost
     its last ~20 games AND the whole Featured Matchups block while the job reported success.
     Split on line boundaries and post every part; the first part decides ok/failed. */
  const text = String(content == null ? "" : content);
  /* v4.39: `roles` pings exactly the listed role ids and nothing else in the copy; `ping` keeps the broad parse */
  /* v4.89: `users` pings exactly the listed member ids and nothing else in the copy (the casework nudge, whose lines carry
     member-written case subjects).
     shortcut: Discord honors at most 100 listed users, so past 100 the rest are named but not pinged; revisit if the
     office ever owes more than 100 people in one nudge */
  const mentions = opts.users ? { parse: [], users: opts.users.slice(0, 100).map(String) }
    : (opts.roles && opts.roles.length) ? { parse: [], roles: opts.roles.map(String) } : { parse: [] };
  if (text.length <= 1990) {
    return postWithRetry(url, { "Content-Type": "application/json" }, { content: text, allowed_mentions: mentions });
  }
  const chunks = splitForDiscord(text);
  let first = null;
  for (const c of chunks) {
    const r = await postWithRetry(url, { "Content-Type": "application/json" }, { content: c, allowed_mentions: mentions });
    if (!first) first = r;
    if (!r.ok) break;      /* stop rather than spray half a schedule at a broken webhook */
  }
  return first || { ok: false, status: 0, error: "nothing to post" };
}
// Game reminders go to a club's own private room and are addressed to that club — this ping is
// the whole point of the message, so it keeps parse:["roles"].
/* v6.03: no broad parse any more. This helper also carries text a member controls (the availability reminder prints a
   gamertag raw when the player has no Discord id, and a club name), and with parse ["users", "roles"] a gamertag written
   as a role mention would have pinged that role. Each caller now passes the ids it put in the text, as postWebhook
   above has since v4.39, and nothing else in the copy can ping. Who is pinged is unchanged. */
const mgmtRoleIds = (roles) => (roles["cghl management"] ? [roles["cghl management"]]
  : ["owner", "general manager", "assistant general manager"].map((k) => roles[k]).filter(Boolean));
async function postChannel(channelId, content, mention = {}) {
  if (!BOT || !channelId) return { ok: false, status: 0, error: BOT ? "no channel id" : "no bot token" };
  const url = `https://discord.com/api/v10/channels/${channelId}/messages`;
  const head = { Authorization: `Bot ${BOT}`, "User-Agent": UA, "Content-Type": "application/json" };
  /* shortcut: Discord honors at most 100 listed ids of a kind and past 100 the rest are named but not pinged, revisit
     if one post ever tags more than 100 people (a club room holds a roster) */
  const allowed = { parse: [] };
  for (const k of ["users", "roles"]) {
    const ids = [...new Set((mention[k] || []).filter(Boolean).map(String))].slice(0, 100);
    if (ids.length) allowed[k] = ids;
  }
  let first = null;
  for (const c of splitForDiscord(content)) {
    const r = await postWithRetry(url, head, { content: c, allowed_mentions: allowed });
    if (!first) first = r;
    if (!r.ok) break;
  }
  return first || { ok: false, status: 0, error: "nothing to post" };
}
// This endpoint is publicly HTTP-invocable; debounce anonymous floods (posts are already dedup'd by claim()).
async function ranRecently(key, sec) {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/app_config?key=eq.rl_${key}&select=value`, { headers: sbHead() });
    const rows = await r.json();
    const last = rows && rows[0] && rows[0].value ? Date.parse(rows[0].value) : 0;
    if (Date.now() - last < sec * 1000) return true;
    await fetch(`${SB_URL}/rest/v1/app_config`, { method: "POST", headers: { ...sbHead(), Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ key: `rl_${key}`, value: new Date().toISOString(), updated_at: new Date().toISOString() }) });
    return false;
  } catch (e) { return false; }
}

// ---- America/New_York time helpers (DST-safe: everything is evaluated in ET) ----
function etParts(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(d).map((x) => [x.type, x.value]));
  const wd = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[p.weekday];
  return { wd, hr: (+p.hour) % 24, mi: +p.minute, ymd: `${p.year}-${p.month}-${p.day}` };
}
/* A stable day index off the ET CALENDAR date. Not Date.now()/86400000 — that drifts by an hour
   twice a year and would let a window open early or late around a DST change. */
const etDayNum = (ymd) => { const [y, m, d] = ymd.split("-").map(Number); return Math.floor(Date.UTC(y, m - 1, d) / 86400000); };
const fmtTime = (iso) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso)) + " ET";
const fmtDay = (iso) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));

/* ---------- #rules — mirror the published rulebook, and keep it mirrored ----------
   The rulebook is CG.CONTENT.rulebook in the site bundle. v4.06: the card needs only its current version and its chapter
   titles, and the site build publishes exactly those as `rulesCard` in version.json (src/live/build.cjs). The database
   already reads that file every 10 minutes for the live pulse (live_site_build_check) and keeps the card in
   app_config.rules_card, so this job reads the published card without opening a file: a Supabase Edge Function has no
   repo files on disk. One source of truth still, the deployed rulebook.
   Messages are EDITED in place against stored ids, so a new version updates the channel
   rather than appending another 16-message wall. A content hash makes it a cheap no-op
   on every tick until the rules actually change. */
const RULES_BRAND = 0xFFE500;
/* The card as published, or null when it is missing or not the shape build.cjs writes. */
export function readRulesCard(value) {
  let rb;
  try { rb = typeof value === "string" ? JSON.parse(value) : value; } catch (e) { return null; }
  if (!rb || !Array.isArray(rb.changelog) || !rb.changelog.length || !rb.changelog[0] || !rb.changelog[0].version) return null;
  if (!Array.isArray(rb.chapters) || !rb.chapters.length || !rb.chapters.every((c) => c && c.num != null && c.title)) return null;
  return rb;
}
/* Posting 16 messages back-to-back trips Discord's per-channel limit, so this honours Retry-After
   instead of dropping the tail of the rulebook. */
async function rulesApi(method, p, body, tries = 5) {
  /* No link previews (commissioner, 2026-10-01): a message created or edited through here goes
     through shared/discord-links.cjs. Reads, deletes and every other call are sent as given. */
  if (method === "POST" && /^\/channels\/[^/]+\/(messages|threads)$/.test(p)) body = noLinkPreviews(body);
  else if (method === "PATCH" && /^\/channels\/[^/]+\/messages\/[^/]+$/.test(p)) body = noLinkPreviewsEdit(body);
  for (let i = 0; i < tries; i++) {
    let r;
    try {
      r = await fetch(`https://discord.com/api/v10${p}`, {
        method, headers: { Authorization: `Bot ${BOT}`, "User-Agent": UA, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) { throw new Error(`${method} ${p} -> ${String(e.message || e)}`); }
    if (r.status === 429) {
      const j = await r.json().catch(() => ({}));
      await new Promise((s) => setTimeout(s, ((+j.retry_after || 1) + 0.25) * 1000));
      continue;
    }
    // A Discord-side 5xx is transient. Only 429 was retried, so one blip aborted the run.
    if (r.status >= 500) { await new Promise((s) => setTimeout(s, 600 * (i + 1))); continue; }
    if (!r.ok) throw new Error(`${method} ${p} -> ${r.status} ${(await r.text()).slice(0, 140)}`);
    return r.status === 204 ? null : r.json();
  }
  throw new Error(`${method} ${p} -> still rate limited after ${tries} attempts`);
}
const rulesPace = () => new Promise((s) => setTimeout(s, 400));   // stay under the per-channel burst cap
/* One card in #rules pointing at the rulebook page, instead of the whole book mirrored chapter by
   chapter. The mirror was a dozen-plus messages that had to be rewritten on every amendment — it
   tripped the per-channel rate limit, and it meant two copies of the rules that could disagree the
   moment one edit failed. The site is the rulebook; Discord links to it.
   The card carries the version and effective date so it is obvious at a glance whether it is
   current, and the chapter list so nobody has to click just to see what is covered. */
export function buildRulesLink(rb) {
  const cur = (rb.changelog || [])[0] || {};
  const toc = (rb.chapters || []).map((c) => `**${c.num}.** ${c.title}`).join("\n");
  const when = (cur.dateIso || cur.date)
    ? new Date((cur.dateIso || cur.date) + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
    : null;
  return {
    embeds: [{
      title: "📖 CGHL Official Rulebook",
      url: "https://chelgamingleague.com/#/rulebook",
      description:
        /* v4.15: no em dash in the rulebook's Discord card either (commissioner, 2026-10-16) */
        "The rulebook lives on the site, where it is always current, searchable and linkable: " +
        "cite any rule by its number and the link goes straight to it.\n\n" +
        "**→ [Read the rulebook](https://chelgamingleague.com/#/rulebook)**\n\n" + toc,
      color: RULES_BRAND,
      footer: { text: cur.version ? `Version ${cur.version}${when ? ` · effective ${when}` : ""}` : "Chel Gaming Hockey League" },
    }],
  };
}
async function rulesUpkeep(errors) {
  const out = { checked: 1, posted: 0, edited: 0, removed: 0, skipped: null };
  if (!BOT || !GUILD) { out.skipped = "no bot/guild"; return out; }
  let cfg;
  try { cfg = await sbGet("app_config?key=in.(rules_sync_hash,rules_message_ids,rules_card)&select=key,value"); }
  catch (e) { errors.push(`rules state read: ${String(e.message || e)}`); return out; }
  const get = (k) => (cfg.find((c) => c.key === k) || {}).value || "";
  /* v4.06: a missing card is a FAILED run, never a quiet skip. "rulebook not readable" used to be recorded as a skip, so
     #rules could fall behind for good while every result row said ok:true. */
  const rb = readRulesCard(get("rules_card"));
  if (!rb) { errors.push("rules card: app_config.rules_card is missing or malformed (the site build publishes it in version.json; live_site_build_check copies it)"); return out; }
  const card = buildRulesLink(rb);
  const hash = crypto.createHash("sha256").update(JSON.stringify(card)).digest("hex").slice(0, 32);

  let ids = [];
  try { ids = JSON.parse(get("rules_message_ids") || "[]"); } catch (e) { ids = []; }
  if (get("rules_sync_hash") === hash && ids.length === 1) return out;   // already in sync

  // resolve #rules — prefer the one under the Information category over any stray duplicate
  let chan = null;
  try {
    const chans = await rulesApi("GET", `/guilds/${GUILD}/channels`);
    const cats = Object.fromEntries((chans || []).filter((c) => c.type === 4).map((c) => [c.id, (c.name || "").toLowerCase()]));
    const named = (chans || []).filter((c) => c.type === 0 && (c.name || "").toLowerCase() === "rules");
    chan = named.find((c) => cats[c.parent_id] === "information") || named[0] || null;
  } catch (e) { errors.push(`rules channel lookup: ${String(e.message || e)}`); return out; }
  if (!chan) { out.skipped = "no #rules channel"; return out; }

  const body = { embeds: card.embeds, allowed_mentions: { parse: [] } };
  let keep = ids[0] || null;

  // Reuse the first mirrored message so the card sits where the rules already were, at the top of
  // the channel. If it is gone (deleted by hand), post a fresh one.
  if (keep) {
    try { await rulesPace(); await rulesApi("PATCH", `/channels/${chan.id}/messages/${keep}`, body); out.edited++; }
    catch (e) { keep = null; }
  }
  if (!keep) {
    try {
      await rulesPace();
      const posted = await rulesApi("POST", `/channels/${chan.id}/messages`, body);
      if (posted && posted.id) { keep = posted.id; out.posted++; }
    } catch (e) { errors.push(`rules card: ${String(e.message || e)}`); return out; }
  }

  // every other message this sync ever posted — the chapter-by-chapter mirror — comes down.
  // Only ids we recorded ourselves are touched, so nothing anyone else posted is at risk.
  for (const stale of ids) {
    if (stale === keep) continue;
    try { await rulesPace(); await rulesApi("DELETE", `/channels/${chan.id}/messages/${stale}`); out.removed++; }
    catch (e) { /* already gone by hand — nothing to do */ }
  }

  try {
    await fetch(`${SB_URL}/rest/v1/app_config`, { method: "POST",
      headers: { ...sbHead(), Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify([
        { key: "rules_message_ids", value: JSON.stringify(keep ? [keep] : []), updated_at: new Date().toISOString() },
        { key: "rules_sync_hash", value: hash, updated_at: new Date().toISOString() },
      ]) });
  } catch (e) { errors.push(`rules state save: ${String(e.message || e)}`); }
  return out;
}

/* The season, the clubs, the config and the schedule: every step reads the same four, so they are
   loaded once here and handed down. The ops door (runAvailabilityReminder) calls this too, which is
   the point: the season is picked by ONE rule, in one place, rather than re-queried per entry. */
async function loadWorld() {
  const active = await sbGet("seasons?select=id,number&status=eq.active&order=number.desc&limit=1");
  /* v2.36: no active season yet -> the LOWEST-numbered open one (the season next up), never the
     newest — a Season 2 row created ahead of time would otherwise have swallowed the pre-season slate */
  const season = active[0] || (await sbGet("seasons?select=id,number&status=neq.complete&order=number.asc&limit=1"))[0];
  if (!season) return null;
  const teams = await sbGet("teams?select=id,name,code,discord_channel_id,discord_role_id");
  const teamById = Object.fromEntries(teams.map((t) => [t.id, t]));
  /* v5.11 (commissioner, 2026-12-05: the eight Season 2 clubs; "remove conferences for season 2. The top 4 teams in points
     make the playoffs"): teams keeps every club that ever played, so the clubs of THIS season, and their division in it,
     come from public.team_seasons (division null: the season has none, Season 2). The standings post and its featured
     captions read only clubById; teamById (every club) still names and tags any club a game carries. teams.division is a
     legacy column and is no longer read. A failed read is an error on every tick, but only the two posts that need the
     clubs wait for it: the game-night, lineup, server and availability posts go out from the games as before. */
  const clubById = {};
  let clubsError = null;
  try {
    for (const m of await sbGet(`team_seasons?season_id=eq.${season.id}&select=team_id,division`)) {
      if (teamById[m.team_id]) clubById[m.team_id] = { ...teamById[m.team_id], division: m.division || null };
    }
  } catch (e) { clubsError = `season clubs (team_seasons): ${String(e.message || e)}`; }
  /* v6.11: read by key in pages. app_config gains a row for every once-marker and never loses one, and past the API's
     1,000 rows a webhook key could have fallen off the end of this read, which stops that post. */
  const cfg = Object.fromEntries((await sbAllBy(sbGet, "app_config?select=key,value", "key")).map((c) => [c.key, c.value]));
  /* v2.98: no game_code here. The private lobby codes come from public.night_board, which hands
     them over only once the night has locked. Pulling them into every 5-minute tick with the
     service key, where nothing reads them, was a masked column fetched for no reason. */
  const games = await sbGet(`games?season_id=eq.${season.id}&select=id,week,stage,home_team_id,away_team_id,scheduled_at,home_score,away_score,went_ot,status,forfeit_team_id,voided&order=scheduled_at`);
  return { season, teams, teamById, clubById, clubsError, cfg, games };
}

export default async (req) => {
  if (!SB_URL || !SB_KEY) return json({ skipped: "missing supabase env" });
  // ?run=casework|signups bypasses the time gate for a manual check; &dry=1 computes without posting.
  const params = (() => { try { return new URL(req.url).searchParams; } catch { return new URLSearchParams(); } })();
  const forceRun = params.get("run"), dry = params.get("dry") === "1";
  if (!forceRun && await ranRecently("discord-scheduler", 60)) return json({ skipped: "ran moments ago" });
  // Delivery failures land in sum.errors rather than throwing, so a dead standings webhook can't
  // take the game reminders down with it. Both feed the ok/errCount record the Automations chip reads.
  // `unconfigured` is deliberately SEPARATE from `errors`: a feed nobody has set up yet must be
// visible without paging the watchdog forever, but it must not read as healthy silence either.
// These four used to return a bare string, so an unset webhook left errors empty and the result
// row said ok:true while a public feed was dark.
  const now = new Date(), et = etParts(now), sum = { errors: [], unconfigured: [] };
  try {
    /* mirror the rulebook into #rules — a no-op on every tick until the published version changes */
    try { sum.rules = await rulesUpkeep(sum.errors); } catch (e) { sum.errors.push(`rules: ${String(e.message || e)}`); }

    const world = await loadWorld();
    if (!world) return json({ skipped: "no season" });
    const { season, teamById, clubById, clubsError, cfg, games } = world;
    if (clubsError) sum.errors.push(clubsError);

    // (A) weekly schedule — Tuesday from 5:00pm ET. v4.06: the window is half an hour, not two ticks, so one tick lost to
    //     a failed run cannot cost the week's post; the claim in weeklySchedule still lets only one through.
    if (et.wd === 2 && et.hr === 17 && et.mi < 30) sum.schedule = await weeklySchedule(season, games, teamById, clubById, cfg, sum.errors, sum.unconfigured);
    // (B) standings — Friday 11pm ET through Saturday 2am ET, once the week's games are all final
    if ((et.wd === 5 && et.hr >= 23) || (et.wd === 6 && et.hr < 2)) sum.standings = await weeklyStandings(season, games, clubById, cfg, sum.errors, sum.unconfigured);
    // (C) team reminders — ~30 min before a club's first game of the night
    sum.reminders = await gameReminders(games, teamById, cfg, now, sum.errors);
    // (D) casework nudge — daily 12pm ET: @ reviewers who still owe an application vote, and staff
    //     sitting on a claimed case. (E) sign-up reminder: tags the season's sign-up role (v4.39) until the draft
    //     cutoff (v5.42), and pausable from app_config.
    if (forceRun === "casework" || (et.hr === 12 && et.mi < 30)) sum.casework = await caseworkNudge(cfg, teamById, et, dry, sum.errors, sum.unconfigured);
    if (forceRun === "signups"  || (et.hr === 18 && et.mi < 30)) sum.signups  = await signupReminder(cfg, et, dry, sum.errors, sum.unconfigured);
    // (F) availability + lineup reminder: self-gating on the week's own reminder hour, 9:00 PM ET on the day before its
    //     availability deadline (v5.56, public.availability_reminder_at), so it needs no clock window here (a
    //     holiday-shifted week moves its own reminder with it). v5.56: in its own try, as rulesUpkeep is, so a failed
    //     read in this step is reported and never costs tonight's lineup and server-pick reminders below it.
    try { sum.availability = await availabilityReminder(season, games, teamById, cfg, now, dry, forceRun === "availability", sum.errors, sum.unconfigured); }
    catch (e) { sum.errors.push(`availability reminder: ${String(e.message || e)}`); }
    // (G) tonight's lineups — self-gating on the night's own first lock, four hours ahead
    sum.lineups = await lineupReminder(season, games, teamById, cfg, now, dry, forceRun === "lineups", sum.errors, sum.unconfigured);
    // (H) tonight's server picks — self-gating on the night's own first puck drop, 90 min ahead
    sum.serverPicks = await serverPickReminder(season, games, teamById, cfg, now, dry, forceRun === "servers", sum.errors, sum.unconfigured);
  } catch (e) { sum.error = String(e.message || e); console.error("discord-scheduler:", sum.error); }
  console.log("discord-scheduler:", JSON.stringify(sum));
  const errs = (sum.error ? [sum.error] : []).concat(sum.errors);
  /* v6.03: a result that did not save cannot say so in itself, and the page kept showing the last good run. The run
     answers 500 instead, which the job host records as a failed run (edge/serve-job.mjs, jobs/host-gate.mjs). */
  let resultSaved = false;
  try {
    /* v6.11: this result is rewritten every 5 minutes and read every 15, so a failed run was gone before the watchdog
       looked. It carries its last failure for six hours now (shared/job-io.cjs). */
    const result = await withLastFailure(sbGet, "rl_discord-scheduler_result", {
      at: new Date().toISOString(), ok: errs.length === 0, errCount: errs.length, lastError: errs[0] ? String(errs[0]).slice(0, 200) : null,
      unconfigured: sum.unconfigured, unconfiguredCount: sum.unconfigured.length
    });
    const saved = await fetch(`${SB_URL}/rest/v1/app_config`, { method: "POST", headers: { ...sbHead(), Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({ key: "rl_discord-scheduler_result", value: JSON.stringify(result), updated_at: new Date().toISOString() }) });
    if (!saved.ok) throw new Error(`${saved.status} ${(await saved.text()).slice(0, 140)}`);
    resultSaved = true;
  } catch (e) {
    sum.errors.push(`the run result did not save: ${String(e.message || e)}`);
    console.error("discord-scheduler: the run result did not save:", String(e.message || e));
  }
  return json(sum, resultSaved ? 200 : 500);
};

function computeStandings(games, teamById) {
  const t = {};
  for (const id in teamById) t[id] = { id, name: teamById[id].name, division: teamById[id].division, gp: 0, w: 0, l: 0, otl: 0, gf: 0, ga: 0, pts: 0 };
  for (const g of games) {
    if (g.status !== "final" || g.voided) continue;
    if ((g.stage || "regular") !== "regular") continue;   // pre-season + playoffs keep their own tables
    const h = t[g.home_team_id], a = t[g.away_team_id]; if (!h || !a) continue;
    const hs = g.home_score || 0, as = g.away_score || 0;
    h.gp++; a.gp++; h.gf += hs; h.ga += as; a.gf += as; a.ga += hs;
    if (g.forfeit_team_id) {
      // a forfeit is a regulation result (Rule 8.2): winner is the club that did NOT forfeit, no OT point
      const hw = g.forfeit_team_id !== g.home_team_id;
      if (hw) { h.w++; h.pts += 2; a.l++; } else { a.w++; a.pts += 2; h.l++; }
    } else if (hs > as) { h.w++; h.pts += 2; if (g.went_ot) { a.otl++; a.pts += 1; } else a.l++; }
    else if (as > hs) { a.w++; a.pts += 2; if (g.went_ot) { h.otl++; h.pts += 1; } else h.l++; }
  }
  return t;
}
const nameOf = (teamById, id) => (teamById[id] || {}).name || "?";
// A club's role mention (pings everyone on the club) when we know its Discord role, else the plain name.
const teamTag = (teamById, id) => { const t = teamById[id] || {}; return t.discord_role_id ? `<@&${t.discord_role_id}>` : (t.name || "?"); };

// Captions are bare noun phrases — the line they land on already reads "AWAY @ HOME — **caption**",
// so a caption with a verb ("visits") has to agree with a club name, and 7 of the 8 are plural.
// Each game carries a RANKED LIST of captions rather than one string: three featured games can
// easily share a headline fact (two same-division games in a week; on opening night every game
// falls into the same one or two early-season buckets), and the list lets the assignment below give
// each game something nobody else took. If a game genuinely has nothing left to say it gets NO
// caption — better a bare matchup line than a repeated one or an invented distinction.
function pickFeatured(weekGames, allGames, teamById, order) {
  const st = computeStandings(allGames, teamById);
  const finals = allGames.filter((g) => g.status === "final");
  /* v5.11: the ranks are the database's one table, public.standings_order (Rule 8.2), as the Friday post and the bracket
     read it, when that read answered for every club; otherwise the old points, wins and differential sort (weeklySchedule
     has already recorded why) */
  const byOrder = (order || []).slice().sort((a, b) => a.pos - b.pos).map((o) => st[o.team_id]).filter(Boolean);
  const ranked = byOrder.length && byOrder.length === Object.keys(st).length ? byOrder
    : Object.values(st).sort((a, b) => b.pts - a.pts || b.w - a.w || (b.gf - b.ga) - (a.gf - a.ga));
  const rank = {}; ranked.forEach((tm, i) => (rank[tm.id] = i + 1));
  const met = (x, y) => finals.some((g) => (g.home_team_id === x && g.away_team_id === y) || (g.home_team_id === y && g.away_team_id === x));
  const scored = weekGames.map((g) => {
    const h = st[g.home_team_id], a = st[g.away_team_id];
    if (!h || !a) return { g, s: -1, whys: [] };
    const sameDiv = h.division && h.division === a.division;
    const whys = [];
    if (finals.length < 6) { // early season: standings aren't meaningful yet, so lead with what is
      const debut = h.gp === 0 && a.gp === 0;
      if (sameDiv) {
        if (debut) whys.push(`${h.division} Division opener`);
        whys.push(`${h.division} Division rivalry`);
        if (!met(g.home_team_id, g.away_team_id)) whys.push(`first ${h.division} Division meeting of the season`);
        whys.push(`${h.division} Division points on the line`);
      } else {
        /* v5.11: a season with no divisions (Season 2) has no cross-division game */
        if (debut) whys.push(h.division && a.division ? "cross-division opener" : "season opener");
        whys.push("early-season measuring stick");
        if (!met(g.home_team_id, g.away_team_id)) whys.push("first meeting of the season");
      }
      return { g, s: 2 + (sameDiv ? 5 : 0), whys };
    }
    const gap = Math.abs(h.pts - a.pts), topClash = rank[g.home_team_id] <= 3 && rank[g.away_team_id] <= 3;
    const s = (h.pts + a.pts) - gap * 0.6 + (sameDiv ? 4 : 0) + (topClash ? 8 : 0);
    if (topClash) whys.push(`top-of-the-table clash, #${rank[g.away_team_id]} at #${rank[g.home_team_id]}`);
    if (sameDiv && gap <= 3) whys.push(`${h.division} Division rivalry with seeding on the line`);
    if (sameDiv) whys.push(`${h.division} Division rivalry`);
    if (gap <= 3) whys.push("two clubs neck-and-neck in the table");
    whys.push(`#${rank[g.away_team_id]} at #${rank[g.home_team_id]} in the table`);
    return { g, s, whys };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);

  // Highest-scoring game gets first pick of its captions; the rest take the best one still free.
  const top = scored.slice(0, 3), taken = new Set();
  for (const f of top) {
    f.why = f.whys.find((w) => !taken.has(w)) || "";
    if (f.why) taken.add(f.why);
  }
  return top;
}

async function weeklySchedule(season, games, teamById, clubById, cfg, errors, unconfigured) {
  const nowMs = Date.now();
  const wk = games.filter((g) => g.status !== "final" && new Date(g.scheduled_at).getTime() < nowMs + 6 * 864e5 && new Date(g.scheduled_at).getTime() > nowMs - 3600e3);
  if (!wk.length) return "no upcoming games this week";
  const url = cfg.discord_schedule_webhook || cfg.discord_default_webhook;
  if (!url) { unconfigured.push("weekly schedule (discord_schedule_webhook)"); return "no schedule webhook configured"; } // checked before claim() so the slot isn't burned
  const ref = "sched-" + etParts(new Date(wk[0].scheduled_at)).ymd;
  /* v5.11: the featured matchups rank clubs by public.standings_order, like the Friday post; read before the claim. A
     failed read is an error, and the week still posts with the local sort (a caption is not worth a missing schedule) */
  let order = null;
  try { order = await sbGet(`rpc/standings_order?p_season=${season.id}`); }
  catch (e) { errors.push(`weekly schedule: the standings order could not be read (${String(e.message || e)}), so the featured matchups rank by points`); }
  if (!(await claim("weekly_schedule", ref, errors))) return "already posted";
  const tag = (id) => teamTag(teamById, id);
  const byDay = {};
  for (const g of wk) (byDay[fmtDay(g.scheduled_at)] = byDay[fmtDay(g.scheduled_at)] || []).push(g);
  const lines = ["📅 **This Week in the CGHL**", ""];
  for (const day of Object.keys(byDay)) {
    lines.push(`__${day}__`);
    for (const g of byDay[day].sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at)))
      lines.push(`• ${tag(g.away_team_id)} @ ${tag(g.home_team_id)} · ${fmtTime(g.scheduled_at)}`);
    lines.push("");
  }
  /* v5.11: featured from the season's own clubs and divisions (loadWorld); with none on record the week still posts, and
     the missing membership is an error rather than a quiet post with no featured games */
  if (!Object.keys(clubById).length) errors.push("weekly schedule: the season has no clubs in public.team_seasons, so no featured matchups");
  const feat = pickFeatured(wk, games, clubById, order);
  if (feat.length) {
    lines.push("⭐ **Featured Matchups**");
    for (const f of feat) lines.push(`• ${tag(f.g.away_team_id)} @ ${tag(f.g.home_team_id)}${f.why ? `: **${f.why}**` : ""}`);
  }
  const res = await postWebhook(url, lines.join("\n"));
  if (!res.ok) {
    errors.push(`weekly schedule: ${res.error}`);
    if (!res.ambiguous) await release("weekly_schedule", ref); // nothing landed — let a later tick retry
    return `post failed: ${res.error}`;
  }
  return `posted ${wk.length} games`;
}

async function weeklyStandings(season, games, teamById, cfg, errors, unconfigured) {
  const nowMs = Date.now();
  const wk = games.filter((g) => { const t = new Date(g.scheduled_at).getTime(); return t > nowMs - 5 * 864e5 && t <= nowMs; });
  if (!wk.length) return "no games this week";
  if (wk.some((g) => g.status !== "final")) return "week not complete yet"; // re-checks next tick
  const url = cfg.discord_standings_webhook || cfg.discord_default_webhook;
  if (!url) { unconfigured.push("weekly standings (discord_standings_webhook)"); return "no standings webhook configured"; } // checked before claim() so the slot isn't burned
  const anchor = wk.reduce((m, g) => (g.scheduled_at > m ? g.scheduled_at : m), wk[0].scheduled_at);
  const ref = "standings-" + etParts(new Date(anchor)).ymd; // stable across the Fri-night / Sat-early window
  /* v5.11: teamById here is the season's clubs (loadWorld clubById), and the ORDER is the database's one table,
     public.standings_order(season, null): the Rule 8.2 tiebreakers the site's standings and the playoff seeding read (Season 2
     has no divisions, and its top four by this order make the playoffs, 1 v 4 and 2 v 3). It used to sort here by points,
     wins and differential, which could put a different fourth club on the Friday post than the bracket draws. Read before
     the claim, and every club must be in it, so a failed read or a short table posts nothing and says why. */
  const st = computeStandings(games, teamById);
  let order;
  try { order = await sbGet(`rpc/standings_order?p_season=${season.id}`); }
  catch (e) { errors.push(`weekly standings: ${String(e.message || e)}`); return "standings order unavailable"; }
  const rows = (order || []).slice().sort((a, b) => a.pos - b.pos).map((o) => st[o.team_id]).filter(Boolean);
  if (!rows.length || rows.length !== Object.keys(st).length) {
    errors.push(`weekly standings: Season ${season.number} has ${Object.keys(st).length} club(s) in public.team_seasons and the standings order placed ${rows.length}; nothing posted`);
    return "standings incomplete";
  }
  if (!(await claim("weekly_standings", ref, errors))) return "already posted";
  // Ranked list rather than a code block so the club role mentions render as pills (they don't ping).
  const lines = [`🏒 **CGHL Standings** through ${fmtDay(anchor)}`, ""];
  rows.forEach((t, i) => {
    const diff = (t.gf - t.ga >= 0 ? "+" : "") + (t.gf - t.ga);
    lines.push(`\`${String(i + 1).padStart(2)}\` ${teamTag(teamById, t.id)} · **${t.pts}** PTS · ${t.w}-${t.l}-${t.otl} · ${diff}`);
  });
  const res = await postWebhook(url, lines.join("\n"));
  if (!res.ok) {
    errors.push(`weekly standings: ${res.error}`);
    if (!res.ambiguous) await release("weekly_standings", ref); // nothing landed — let a later tick retry
    return `post failed: ${res.error}`;
  }
  return `posted standings (${rows.length} clubs)`;
}

/* ---------- (C) the club's game-night post ----------
   Commissioner's ruling (2026-09-23): ONE message per club per night, and it WAITS for the night
   to lock so that everything can be in it at once. Before v2.97 it went out as soon as a club's
   first game was 75 minutes away, with the private lobby codes already in it: 45 minutes before
   Rule 4.2 releases them, and while the server picks were still open, so the servers could not be
   in it at all and a second message would have been needed to carry them.

   THE GATE IS THE DATABASE, not this file. public.night_board(day) returns no rows until the
   night has locked (its first scheduled puck drop minus 30 minutes, public.night_lock_at), so an
   early tick has nothing to post even if the clock here were wrong. The board also SETTLES each
   game's server on its way through, so a game no longer waits for a manager to open the site
   before it has one.

   The window then stays open until the night's last game starts, so a tick lost to a cold start
   or a deploy is a catch-up rather than a night with no post. claim() per (club, night) is what
   makes that safe: the first tick to post takes the row and every later tick short-circuits. */
/* The league's servers and the standard one, mirroring CG.SERVERS / CG.DEFAULT_SERVER in the
   browser and public.server_options() / public.default_server() in the database, which is what
   actually resolves a game. Quoted in the nightly ask so a club never has to go looking. */
const SERVER_LIST = ["NA Northeast", "NA Southeast", "NA Central", "NA West"];
const DEFAULT_SERVER = "NA Central";
/* Rule 4.2 again, for the "not yet" line only: the post itself is gated by the board, never by
   this number. nightLockAt() below is the same definition and is shared with the lineup reminder. */
const NIGHT_LOCK_MS = 30 * 60000;

/* v5.44 OFF SWITCH (commissioner, 2026-12-12: "Can you disable the game night info discord messages that are sent to the
   team channels that show the games and codes and servers?"): PAUSED, not deleted. app_config.game_night_post_enabled set
   to off (or false, 0, no, paused, any case) stops the post on the scheduled tick AND on the ops door
   (?post=game-night, whose dry run says paused), because "stopped" has to mean stopped; "on" or deleting the row turns it back on,
   with no deploy either way. Unset means ON, as for every switch here, so a fresh environment never loses a job in silence.
   The gate sits BELOW the night board read on purpose: public.night_board also settles every game's server at the night's
   lock (resolve_due_servers only reaches each game at its own T-30), and that must not stop with the post. A paused night
   still reads the board, takes no claim and posts nothing.
   Clubs read the night (times, servers, lobby codes) on the site's Game nights page and the matchup page (Rule 4.2). */
function gameNightPaused(cfg) {
  const sw = String((cfg || {}).game_night_post_enabled ?? "").trim().toLowerCase();
  return ["off", "0", "false", "no", "paused"].includes(sw) ? `paused (app_config.game_night_post_enabled=${sw})` : null;
}

async function gameReminders(games, teamById, cfg, now, errors) {
  const paused = gameNightPaused(cfg);
  const nowMs = now.getTime();
  /* THE night in play: the earliest ET day whose LAST game has not started yet. That is the whole
     window. It opens at the night's lock (the board refuses anything earlier) and closes when the
     night's last puck drop passes, because after that a post naming games already under way helps
     nobody dress. A night part-way through still posts, codes and all, which is the point of a
     catch-up: a cron tick lost between the lock and the last puck drop does not cost a club its
     message. Games already under way stay IN the post, so it lists the whole night either way. */
  const nights = {};
  for (const g of games) {
    if (g.voided) continue;
    (nights[etParts(new Date(g.scheduled_at)).ymd] ||= []).push(g);
  }
  const ymd = Object.keys(nights).sort()
    .find((d) => Math.max(...nights[d].map((g) => Date.parse(g.scheduled_at))) > nowMs);
  if (!ymd) return "no game night ahead";
  const tonight = nights[ymd].slice().sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at));
  const lockMs = Date.parse(tonight[0].scheduled_at) - NIGHT_LOCK_MS;

  /* ONE definition of "the night has locked", and it is the database's. An empty board means the
     night is not ready, whatever the clock here thinks. */
  let board = [];
  try {
    board = await sbRpc("night_board", { p_day: ymd });
  } catch (e) {
    errors.push(`game reminder ${ymd}: could not read the night board — ${String(e.message || e)}`);
    return `night board failed: ${String(e.message || e)}`;
  }
  if (!Array.isArray(board) || !board.length) {
    return `${ymd}: the night locks at ${fmtTime(new Date(lockMs).toISOString())}, nothing to post yet${paused ? ` (${paused})` : ""}`;
  }
  /* v5.44: here, after the board read that settles the night's servers, and before any claim (gameNightPaused) */
  if (paused) return `${ymd}: ${paused}, no game-night post sent`;
  const byGame = Object.fromEntries(board.map((r) => [r.game_id, r]));

  /* every club playing tonight, with its own games */
  const byTeam = {};
  for (const g of tonight) for (const tid of [g.home_team_id, g.away_team_id]) (byTeam[tid] = byTeam[tid] || []).push(g);

  let posted = 0, skipped = 0;
  for (const tid of Object.keys(byTeam)) {
    const team = teamById[tid];
    if (!team || !team.discord_channel_id) {
      /* v2.78: say so. This used to drop a club's whole game-night post with the run still green. */
      errors.push({ gameReminder: `${(team && team.code) || tid} has no Discord room — its game-night post was not sent` });
      continue;
    }
    const ref = `${tid}:${ymd}`;
    if (!(await claim("game_reminder", ref, errors))) { skipped++; continue; }
    const mine = byTeam[tid];
    const lines = [`${teamTag(teamById, tid)} 🚨 **Game night.** ${mine.length} matchup${mine.length > 1 ? "s" : ""} tonight, and everything below is settled:`, ""];
    for (const g of mine) {
      const row = byGame[g.id] || {};
      const oppId = g.home_team_id === tid ? g.away_team_id : g.home_team_id;
      const ha = g.home_team_id === tid ? "vs" : "@";
      /* Say what the resolver settled, never a guess. The standard server is only the answer when
         neither club picked AND it was not the away club's veto, which is the resolver's call:
         asserting it here would put a wrong server in a message that calls itself final. */
      const srv = row.server ? `server **${row.server}**` : "**server still settling**, check the schedule desk";
      const code = row.game_code ? `lobby \`${row.game_code}\`` : "lobby code pending, ask the league office";
      lines.push(`• ${ha} ${teamTag(teamById, oppId)} · ${fmtTime(g.scheduled_at)} · ${srv} · ${code}`);
    }
    /* Rule 5.3: a LINEUP locks 30 minutes before its OWN puck drop, so at the night's lock only
       the first game's sheet is shut. Say which are still open rather than implying all of them.
       v5.30 (commissioner, 2026-12-11: "Can you make the deadline for all 3 games each night to be 30 minutes before the
       first game?"): the night's lock is now the lineup deadline for every game of the night (Rule 3.2), so this says the
       deadline has passed and names when each later sheet is published, not a time it can still be filed by. */
    const open = mine.filter((g) => Date.parse(g.scheduled_at) - NIGHT_LOCK_MS > nowMs);
    const allSettled = mine.every((g) => (byGame[g.id] || {}).server);
    lines.push("",
      allSettled
        ? `🔒 Server picks are locked for the night and the servers above are final (Rule 4.2). The codes are yours alone: rostered players and your front office, never a public channel.`
        : `🔒 Server picks are locked for the night (Rule 4.2). One or more servers had not settled when this went out. The schedule desk has the final word. The codes are yours alone: rostered players and your front office, never a public channel.`,
      open.length
        ? `📋 Tonight's lineup deadline has passed: a game without a full lineup of six on file at the night's lock is forfeited (Rule 3.2). Each sheet is published to your opponent 30 minutes before its OWN puck drop (Rule 5.3): ${open.map((g) => `the ${fmtTime(g.scheduled_at).replace(" ET", "")} sheet at ${fmtTime(new Date(Date.parse(g.scheduled_at) - NIGHT_LOCK_MS).toISOString()).replace(" ET", "")}`).join(", ")}. Until 10 minutes after puck drop you can still swap a player at no cost, as long as the player is on your active roster or is a training camp player who accepted your request for that game, the lineup stays eligible (Rule 5.2), and no eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5). Any player may play any position, goal included.`
        /* v5.84 (commissioner, 2026-12-17: "there is no position lock, so any player can play any position"; "A team MUST
           play a roster player over a training camp player regardless of position as long as they are available"): a late
           change has no position condition. Rule 5.3 asks only for a rostered player or a camp player who accepted the
           request for that game, and an eligible lineup (Rule 5.2); an available rostered player still plays first (Rule S2.5).
           Edits 19 and 20 to Rule 5.3 (commissioner, 2026-12-17: "Approve 19 and 20") made that order a condition of a free
           late change, so the post states it inside the "as long as" list. Both branches say so: the one sent at the night's
           lock, while later sheets are still open, was missed until the adversarial check of 2026-12-17 (late evening Eastern). */
        : `📋 Every sheet for tonight is locked, which publishes it to your opponent but does not close it. You can still change a line at no cost until 10 minutes after puck drop, as long as the player is on your active roster or is a training camp player who accepted your request for that game, the lineup stays eligible (Rule 5.2), and no eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5). Any player may play any position, goal included. The other club is told automatically (Rule 5.3).`,
      `https://chelgamingleague.com/#/hub/schedule`);
    const res = await postChannel(team.discord_channel_id, lines.join("\n"), { roles: [tid].concat(mine.map((g) => (g.home_team_id === tid ? g.away_team_id : g.home_team_id))).map((id) => (teamById[id] || {}).discord_role_id) });
    if (!res.ok) {
      errors.push(`game reminder ${team.name || tid}: ${res.error}`);
      if (!res.ambiguous) await release("game_reminder", ref); // nothing landed — a later tick can still catch it
      continue;
    }
    posted++;
  }
  return `${ymd}: posted ${posted} game-night message(s)${skipped ? `, ${skipped} already sent` : ""}`;
}

// (D) Daily nudge to #staff-casework: for every pending application, @ the reviewers who still owe a
// vote; for every claimed-but-unresolved case, @ the assignee. Posts only when something's outstanding.
async function caseworkNudge(cfg, teamById, et, dry, errors, unconfigured) {
  const url = cfg.discord_staff_casework_webhook || cfg.discord_staff_webhook;   // staff channels only — NEVER the public default
  if (!url) { unconfigured.push("casework nudge (discord_staff_casework_webhook)"); return "no casework webhook"; }
  const [profs, links, oaAll, sa, ma, ballots, cases, seasons] = await Promise.all([
    /* v6.11: the three whole-table reads walk a key in pages (shared/job-io.cjs), so none stops at 1,000 rows */
    sbAllBy(sbGet, "profiles?select=id,role,gamertag"),
    sbAllBy(sbGet, "discord_links?select=profile_id,discord_id", "profile_id"),
    sbGet("owner_applications?status=eq.pending&select=id,profile_id,season_id,filed_at"),
    sbGet("staff_applications?status=eq.pending&select=id,profile_id,filed_at"),
    sbGet("management_applications?status=eq.pending&select=id,role,team_id,nominee_id"),
    sbAllBy(sbGet, "application_ballots?select=id,app_type,application_id,voter_id,updated_at"),
    /* v4.92 (review of v4.89, L4): a case routed to a club's front office (a trade request, Rule 2.3) is never the office's,
       so it never appears here; _staff_attention leaves it out the same way */
    sbGet("action_requests?status=not.in.(resolved,denied)&assigned_to=not.is.null&or=(route.is.null,route.neq.manager)&select=id,subject,type,assigned_to"),
    sbGet("seasons?select=id,owner_app_deadline"),
  ]);
  // v3.98: an owner application is decided only after its season's applications close (v3.95), so nobody owes a vote
  // before then. Season 2's open on Oct 17 and close Dec 12; without this the nudge pinged reviewers daily for two months.
  const appsClose = Object.fromEntries(seasons.map((x) => [x.id, x.owner_app_deadline ? Date.parse(x.owner_app_deadline) : 0]));
  const oa = oaAll.filter((a) => !(appsClose[a.season_id] > Date.now()));
  const did = Object.fromEntries(links.filter((l) => l.discord_id).map((l) => [l.profile_id, l.discord_id]));
  const gt = Object.fromEntries(profs.map((p) => [p.id, p.gamertag || "a member"]));
  /* v4.89 (review of v4.84, item B5): the post pings exactly the people it names (allowed_mentions users), never by parse.
     A case subject is the filer's own text, and with parse ["users", "roles"] a subject holding a role or member mention
     pinged it in the staff channel (CLAUDE.md: user-supplied text cannot ping everyone, here or roles) */
  const pinged = new Set();
  const mention = (pid) => { if (!did[pid]) return `**${gt[pid] || "a reviewer"}**`; pinged.add(String(did[pid])); return `<@${did[pid]}>`; };
  /* v463 (commissioner, 2026-11-23: "Every staff member votes on owner, staff and front-office applications"): who owes
     a vote is the database's answer, public.is_app_reviewer, never a list rebuilt here. Today it is the applications
     department (the same set this line used to compute); once the all-staff voting record applies it is every staff
     voter (is_staff_voter: commissioners and staff, not banned, not suspended from staff duties), and back again if
     that record is reversed, with no deploy. A failed answer fails the nudge loudly rather than chasing the wrong people. */
  const office = profs.filter((p) => p.role === "staff" || p.role === "commissioner");
  const votes = await Promise.all(office.map((p) => sbRpc("is_app_reviewer", { p_uid: p.id })));
  const reviewers = office.filter((p, i) => votes[i] === true);
  // v4.22 ("Fresh vote", commissioner 2026-10-19): a ballot counts only if cast or changed since the application was last
  // filed, exactly as resolve_application_if_ready counts it, so a refiled application chases every reviewer again.
  // Management nominations have no filed_at and count every ballot.
  const filedAt = {};
  for (const a of oaAll) filedAt["owner:" + a.id] = a.filed_at ? Date.parse(a.filed_at) : 0;
  for (const a of sa) filedAt["staff:" + a.id] = a.filed_at ? Date.parse(a.filed_at) : 0;
  const votedBy = {};
  for (const b of ballots) {
    const key = b.app_type + ":" + b.application_id;
    if (filedAt[key] && Date.parse(b.updated_at) < filedAt[key]) continue;   // an earlier vote: on the record, not counted
    (votedBy[key] = votedBy[key] || new Set()).add(b.voter_id);
  }

  const appLines = [];
  const owe = (key) => reviewers.filter((r) => !(votedBy[key] || new Set()).has(r.id));
  // the applicant/nominee and their club are named here too — all three render as mentions
  for (const a of oa) { const o = owe("owner:" + a.id); if (o.length) appLines.push(`• **Owner application**: ${mention(a.profile_id)} · still needs: ${o.map((r) => mention(r.id)).join(" ")}`); }
  for (const a of sa) { const o = owe("staff:" + a.id); if (o.length) appLines.push(`• **Staff application**: ${mention(a.profile_id)} · still needs: ${o.map((r) => mention(r.id)).join(" ")}`); }
  for (const a of ma) {
    const o = owe("management:" + a.id); if (!o.length) continue;
    appLines.push(`• **${a.role === "gm" ? "GM" : "AGM"} application**: ${mention(a.nominee_id)} (${teamTag(teamById, a.team_id)}) · still needs: ${o.map((r) => mention(r.id)).join(" ")}`);
  }
  const caseLines = cases.map((c) => `• ${c.subject || c.type || "Case"} · ${mention(c.assigned_to)}`);

  if (!appLines.length && !caseLines.length) return "nothing outstanding";
  const lines = ["🗳️ **League office: items awaiting you**"];
  if (appLines.length) { lines.push("", "__Applications awaiting your vote__", ...appLines); }
  if (caseLines.length) { lines.push("", "__Claimed cases awaiting a ruling__", ...caseLines); }
  lines.push("", "Open the Staff Desk to act: https://chelgamingleague.com/#/hub/staffdesk");
  const content = lines.join("\n");
  if (dry) return { would_post: content, apps: appLines.length, cases: caseLines.length, pings: Array.from(pinged) };
  if (!(await claim("casework_nudge", et.ymd, errors))) return "already posted today";
  const res = await postWebhook(url, content, { users: Array.from(pinged) });
  if (!res.ok) { errors.push(`casework nudge: ${res.error}`); if (!res.ambiguous) await release("casework_nudge", et.ymd); return `post failed: ${res.error}`; }
  return `nudged (${appLines.length} apps, ${caseLines.length} cases)`;
}

// (E) Recurring #season-signups notice while registration is open. It used to @-ping the bot-maintained
// "Not Signed Up" role; the commissioner removed that ping on 2026-09-08. The notice still posts — it
// carries the deadline and the link — and now mentions nobody: postWebhook without `ping` sends
// allowed_mentions {parse:[]}, so even a stray <@&…> in the copy could not fire a notification.
// The ROLE itself stays: discord-sync still uses it for channel permissions and the GIF carve-out.
// v4.39 (commissioner, 2026-10-31): "ensure you tag the not signed up role in the season signup reminders." The ping is
// back, for that ONE role only: allowed_mentions names its id ({parse:[], roles:[id]}), so nothing else in the copy can
// fire. The role is the stored one, named for the season (S2 Not Signed Up, v4.38).
// v5.42 (commissioner, 2026-12-12): "you can end the not signed up notifications now that the sign up deadline for the
// draft has ended". The notice stops at the draft cutoff (signupReminder); registration stays open for late sign-ups.
/* ---------- (G) tonight's lineups, due when the night's first game locks ----------
   Commissioner's ruling (2026-09-22): a club sets its lines the DAY OF, not for the whole week at
   once. Each game day the office asks for that night's sheets by the moment the night's FIRST game
   locks, which is 8:30 PM ET for a 9:00 PM start and moves with the night rather than being pinned
   to a clock. It is still a request, not a lock: every game keeps its own T-30 under Rule 5.3, so a
   10:10 game is genuinely editable until 9:40. The reminder opens four hours before the night's
   first puck drop and stays open until that first lock, claimed once per ET day.
   v5.30 (commissioner, 2026-12-11: "Can you make the deadline for all 3 games each night to be 30 minutes before the first
   game?"): that first lock is now the lineup DEADLINE for every game of the night (Rule 3.2: no full six by then forfeits
   the game); each game still publishes its sheet at its own T-30 (Rule 5.3), and a club that was set may still swap.
   shortcut: the posts say the deadline without reading public.market_on (every season since Season 2 runs the market),
   revisit if a season runs without it */
const LINEUP_LEAD_MS = 4 * 60 * 60 * 1000;
/* THE definition of "tonight's lineups are due": the night's first puck drop minus the lock. */
const nightLockAt = (list) => Math.min(...list.map((g) => Date.parse(g.scheduled_at))) - NIGHT_LOCK_MS;
/* v6.13 (two-way rules check, mirror-gamenight-v4): a sheet is filed only when all six are named, as Rule 3.2 words it
   ("a full lineup of six (6)") and as the deadline reads it (public._market_lineup_forfeits counts the six columns). A row
   with five named counted as filed, so the call told a club "nothing to do" on a game it was about to forfeit. The ONE
   read the game-day call and the weekly count both use: "game:team" for every full sheet. */
const SHEET_SLOTS = ["center", "lw", "rw", "ld", "rd", "goalie"];
async function filedSheets(gameIds) {
  if (!gameIds.length) return new Set();
  const rows = await sbGet(`game_lineups?game_id=in.(${gameIds.join(",")})&select=game_id,team_id,${SHEET_SLOTS.join(",")}`);
  return new Set((rows || []).filter((r) => SHEET_SLOTS.every((k) => r[k] != null)).map((r) => `${r.game_id}:${r.team_id}`));
}
async function lineupReminder(season, games, teamById, cfg, now, dry, forced, errors, unconfigured) {
  const sw = String(cfg.lineup_reminder_enabled ?? "").trim().toLowerCase();
  if (["off", "0", "false", "no", "paused"].includes(sw)) return `paused (app_config.lineup_reminder_enabled=${sw})`;
  const nowMs = now.getTime();
  const byDay = {};
  for (const g of games) {
    if ((g.stage || "regular") !== "regular" || g.voided) continue;
    const ms = Date.parse(g.scheduled_at);
    if (ms < nowMs - 6 * 60 * 60 * 1000) continue;
    const ymd = etParts(new Date(ms)).ymd;
    (byDay[ymd] = byDay[ymd] || []).push(g);
  }
  let ymd = null, dl = null;
  for (const d of Object.keys(byDay).sort()) {
    const lock = nightLockAt(byDay[d]);
    if (lock > nowMs) { ymd = d; dl = lock; break; }
  }
  if (ymd === null) return "no game night ahead";
  if (!forced && dl - nowMs > LINEUP_LEAD_MS) return `${ymd} sheets are due ${fmtTime(new Date(dl).toISOString())}; the reminder is due in ${Math.round((dl - nowMs - LINEUP_LEAD_MS) / 60000)} min`;
  const room = cfg.discord_mgmt_room_management_announcements_id;
  if (!room) { unconfigured.push("nightly lineup reminder (app_config.discord_mgmt_room_management_announcements_id)"); return "no management room configured"; }
  let roles = {};
  try { roles = JSON.parse(cfg.discord_role_ids || "{}") || {}; } catch { roles = {}; }

  const tonight = byDay[ymd].slice().sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at));
  const filedSet = await filedSheets(tonight.map((g) => g.id));   /* v6.13: full sheets of six only */
  const owed = {};
  for (const g of tonight) for (const tid of [g.home_team_id, g.away_team_id]) {
    if (!filedSet.has(`${g.id}:${tid}`)) owed[tid] = (owed[tid] || 0) + 1;
  }
  const short = Object.keys(owed).sort((a, b) => owed[b] - owed[a]).map((tid) => `${(teamById[tid] || {}).code || "?"} ${owed[tid]}`).join(" · ");
  const missing = Object.values(owed).reduce((a, b) => a + b, 0), total = tonight.length * 2;
  const slots = [...new Set(tonight.map((g) => fmtTime(g.scheduled_at)))].join(", ");
  const ping = roles["cghl management"]
    ? `<@&${roles["cghl management"]}>`
    : ["owner", "general manager", "assistant general manager"].map((k) => roles[k]).filter(Boolean).map((id) => `<@&${id}>`).join(" ");
  const body = `${ping}\n🗓️ **Tonight: ${tonight.length} game${tonight.length === 1 ? "" : "s"}, ${slots}.** Set tonight's lines now, on the day, with the week's availability in front of you.`
    + `\n**All of tonight's sheets are due by ${fmtTime(new Date(dl).toISOString())}**, when the night's first game locks: a club without a full lineup of six for a game by then forfeits that game (Rule 3.2).`
    + (missing ? `\nStill to file tonight: **${missing} of ${total}** (${short}).` : `\nEvery sheet for tonight is already filed. Nothing to do.`)
    + `\nTeam HQ, Lineups: https://chelgamingleague.com/#/hub/lineup`
    /* v5.84 (commissioner, 2026-12-17: "there is no position lock, so any player can play any position"; "A team MUST play
       a roster player over a training camp player regardless of position as long as they are available"): Rule 5.3's two
       conditions and Rule S2.5's precedence, in place of "the position rules and the appearance limits" (the weekly
       appearance limits went in v5.77, Rule 5.2 para 2). Edits 19 and 20 to Rule 5.3 (commissioner, 2026-12-17: "Approve
       19 and 20") made S2.5's order a condition of a free late change, so it sits inside the "provided" list. */
    + `\nEach later game still has its own lock 30 minutes before its own puck drop. The lock publishes the sheet to your opponent, it does not close it: you can still change a line **at no cost** until 10 minutes after puck drop, provided the player is on your active roster or is a training camp player who accepted your request for that game, the lineup stays eligible (Rule 5.2), and no eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5). Any player may play any position, goal included. A change after the lock is reported to the other club automatically (Rule 5.3).`;
  if (dry) return { day: ymd, dueAt: new Date(dl).toISOString(), games: tonight.length, missing, total, body };
  const ref = `${season.id}-${ymd}`;
  if (!(await claim("lineup_reminder", ref, errors))) return `already posted for ${ymd}`;
  const res = await postChannel(room, body, { roles: mgmtRoleIds(roles) });
  if (!res.ok) {
    errors.push(`lineup reminder ${ymd}: ${res.error}`);
    if (!res.ambiguous) await release("lineup_reminder", ref);
    return `post failed: ${res.error}`;
  }
  return `posted tonight's lineup call (${ymd}: ${missing} of ${total} still to file)`;
}

/* ---------- (H) server picks, 7:30 PM ET on the night itself (Rule 4.2) ----------
   Commissioner's ruling (2026-09-23): on a game night the office asks the clubs still owing server
   picks to file them, and it asks at 7:30 PM ET, an hour before the picks freeze. Like every other
   deadline here it is anchored to the NIGHT rather than to a clock: 90 minutes before the night's
   first puck drop, which is 7:30 for a 9:00 start and moves with a night that does not start at 9.
   That is the same 90 minutes Rule 5.1 uses for availability, deliberately: a club answers both
   halves of game night from one picture.

   The window opens there and stays open until the picks actually lock (the night's first puck drop
   minus 30 minutes), so a tick lost to a cold start becomes a catch-up rather than a silent miss.
   The claim, one per ET day, is what makes the wide window safe.

   Silence is the condition, not the subject: a night where every club has already filed gets NO
   post. The commissioner asked for a reminder for clubs that have not submitted, and a cheerful
   "nothing to do" every game night is how a channel stops being read. */
const SERVER_PICK_LEAD_MS = 90 * 60000;     /* before the night's FIRST puck drop */
/* A club has answered for a game when it has named something for the side it is on: the home club
   a 1st choice, the away club a veto or a preferred. A row of nulls is not an answer. */
const vetoAnswered = (row, isHome) => !!(row && (isHome ? row.pref1 : (row.veto || row.preferred)));
async function serverPickReminder(season, games, teamById, cfg, now, dry, forced, errors, unconfigured) {
  const sw = String(cfg.server_pick_reminder_enabled ?? "").trim().toLowerCase();
  if (["off", "0", "false", "no", "paused"].includes(sw)) return `paused (app_config.server_pick_reminder_enabled=${sw})`;
  const nowMs = now.getTime();
  const byDay = {};
  for (const g of games) {
    if ((g.stage || "regular") !== "regular" || g.voided) continue;
    const ms = Date.parse(g.scheduled_at);
    if (ms < nowMs - 6 * 60 * 60 * 1000) continue;
    (byDay[etParts(new Date(ms)).ymd] ||= []).push(g);
  }
  let ymd = null, lock = null;
  for (const d of Object.keys(byDay).sort()) {
    const l = nightLockAt(byDay[d]);
    if (l > nowMs) { ymd = d; lock = l; break; }
  }
  if (ymd === null) return "no game night ahead";
  const firstAt = Math.min(...byDay[ymd].map((g) => Date.parse(g.scheduled_at)));
  const opensAt = firstAt - SERVER_PICK_LEAD_MS;
  if (!forced && nowMs < opensAt) return `${ymd}: the ask opens ${fmtTime(new Date(opensAt).toISOString())}, in ${Math.round((opensAt - nowMs) / 60000)} min`;
  const room = cfg.discord_mgmt_room_management_announcements_id;
  if (!room) { unconfigured.push("server pick reminder (app_config.discord_mgmt_room_management_announcements_id)"); return "no management room configured"; }
  let roles = {};
  try { roles = JSON.parse(cfg.discord_role_ids || "{}") || {}; } catch { roles = {}; }

  const tonight = byDay[ymd].slice().sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at));
  const picks = await sbGet(`game_vetoes?game_id=in.(${tonight.map((g) => g.id).join(",")})&select=game_id,team_id,veto,preferred,pref1,pref2`);
  const byPick = Object.fromEntries((picks || []).map((r) => [`${r.game_id}:${r.team_id}`, r]));
  const owed = {};      /* club -> games it has filed nothing for */
  for (const g of tonight) {
    for (const [tid, isHome] of [[g.home_team_id, true], [g.away_team_id, false]]) {
      if (!vetoAnswered(byPick[`${g.id}:${tid}`], isHome)) owed[tid] = (owed[tid] || 0) + 1;
    }
  }
  const missing = Object.values(owed).reduce((a, b) => a + b, 0), total = tonight.length * 2;
  if (!missing) return `${ymd}: every club has filed its picks, nothing to ask`;
  const short = Object.keys(owed).sort((a, b) => owed[b] - owed[a])
    .map((tid) => `${(teamById[tid] || {}).code || "?"} ${owed[tid]}`).join(" \u00b7 ");
  const ping = roles["cghl management"]
    ? `<@&${roles["cghl management"]}>`
    : ["owner", "general manager", "assistant general manager"].map((k) => roles[k]).filter(Boolean).map((id) => `<@&${id}>`).join(" ");
  const body = `${ping}\n\ud83c\udf10 **Server picks for tonight are still open. They freeze at ${fmtTime(new Date(lock).toISOString())}.**`
    + `\nHome clubs name a 1st and a 2nd choice. Away clubs name the server they will not play on and one they prefer. Picks are private to each club and the server resolves from both sides when the night locks (Rule 4.2).`
    + `\nStill to file: **${missing} of ${total}** (${short}).`
    + `\nThe four servers: ${SERVER_LIST.join(", ")}. **With no pick from either club the game is played on ${DEFAULT_SERVER}.**`
    + `\nYour roster's own suggestions are on the same page, under "What your roster suggests".`
    + `\nTeam HQ, Game nights: https://chelgamingleague.com/#/hub/schedule`;
  if (dry) return { day: ymd, opensAt: new Date(opensAt).toISOString(), locksAt: new Date(lock).toISOString(), games: tonight.length, missing, total, body };
  const ref = `${season.id}-${ymd}`;
  if (!(await claim("server_pick_reminder", ref, errors))) return `already posted for ${ymd}`;
  const res = await postChannel(room, body, { roles: mgmtRoleIds(roles) });
  if (!res.ok) {
    errors.push(`server pick reminder ${ymd}: ${res.error}`);
    if (!res.ambiguous) await release("server_pick_reminder", ref);
    return `post failed: ${res.error}`;
  }
  return `asked for tonight's server picks (${ymd}: ${missing} of ${total} still to file)`;
}

/* ---------- (F) availability, the evening before, and the lineups that hang on it (Rule 5.1) ----------
   A week's availability closes at 7:30 PM ET on the night of its FIRST game: Wednesday in a normal
   week, and whatever the first night is in a holiday-shifted one. The deadline itself is computed
   in ONE place, public.week_availability_deadline, and the reminder's hour in one more,
   public.availability_reminder_at: 9:00 PM ET on the day before the deadline's day, so Tuesday at
   9:00 PM in a normal week. v5.56, the commissioner (2026-12-14): "Can you send out reminders to
   submit availability by tagging the players who have not submitted their availability by Tuesday
   9PM ET for each game week?" From v2.79 it opened 24 hours before the deadline, Tuesday at
   7:30 PM. Postgres converts the Eastern wall time, so daylight saving time never moves it.

   Who it tags is public.availability_unanswered (v5.56): every rostered player with at least one
   of the club's games that week unanswered, the players Team HQ counts as "still to answer", each
   with how many games are open. Season 2 saves each game's answer as its own write, so a player
   can answer some games and not others, and v2.79's list, public.availability_missing (no answer
   at all), missed them. availability_missing stays what the post-deadline nudge and the
   second-week referral act on (Rule 5.1): a player with no answer has every game open, so every
   player the nudge names was tagged by the reminder first.

   The window OPENS at the reminder hour and stays open until the deadline, the same shape every
   timed post here uses: a tick lost to a cold start or a deploy becomes a catch-up, not a missed
   week. What makes a wide window safe is the claim, one per club per week plus one for the front
   offices, so the first tick inside the window posts and every later tick is refused. A club
   whose post fails keeps its own retry without re-posting to the other seven. */
/* Commissioner's ruling (2026-09-22): the office asks for lineups ONE HOUR after availability
   closes, 8:30 PM ET in a normal week, so that a club builds its sheets on the finished
   availability picture rather than racing the same clock its players are on. It is still a
   request and not a lock: Rule 5.3 locks each game 30 minutes before its own puck drop. */
const LINEUP_LAG_MS = 60 * 60 * 1000;
async function sbRpc(fn, body) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: sbHead(), body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`rpc ${fn} -> ${r.status} ${(await r.text()).slice(0, 140)}`);
  return r.json();
}
/* a timestamptz as an RPC returns it (a JSON string, or a one-element array), in epoch ms; null when there is none */
function rpcTimeMs(v) {
  const at = typeof v === "string" ? v : (v && v.length ? v[0] : null);
  const ms = at ? Date.parse(at) : NaN;
  return Number.isFinite(ms) ? ms : null;
}
/* the deadline is the database's to define, not this file's (there is already one structural copy
   in the browser, which cannot call a function at render time; a third would be the regression) */
async function weekDeadlineMs(seasonId, weekKey) {
  return rpcTimeMs(await sbRpc("week_availability_deadline", { p_season: seasonId, p_week_key: weekKey }));
}
/* and so is the reminder's hour (v5.56): 9:00 PM ET on the day before the deadline's day */
async function reminderAtMs(deadlineMs) {
  return rpcTimeMs(await sbRpc("availability_reminder_at", { p_deadline: new Date(deadlineMs).toISOString() }));
}
async function availabilityReminder(season, games, teamById, cfg, now, dry, forced, errors, unconfigured) {
  /* OFF SWITCH: set app_config.availability_reminder_enabled to off/paused to stop it with no
     deploy. Unset means ON, so a fresh environment never silently loses it. */
  const sw = String(cfg.availability_reminder_enabled ?? "").trim().toLowerCase();
  if (["off", "0", "false", "no", "paused"].includes(sw)) return `paused (app_config.availability_reminder_enabled=${sw})`;
  const nowMs = now.getTime();
  const regular = games.filter((g) => (g.stage || "regular") === "regular" && !g.voided);
  /* look only at the week in play and the one after it: two RPC calls at most per tick */
  const weeks = [...new Set(regular.filter((g) => Date.parse(g.scheduled_at) > nowMs - 6 * 60 * 60 * 1000).map((g) => g.week || 1))].sort((a, b) => a - b).slice(0, 2);
  let wk = null, dl = null;
  for (const w of weeks) {
    const at = await weekDeadlineMs(season.id, `w${w}`);
    if (at && at > nowMs) { wk = w; dl = at; break; }
  }
  if (wk === null) return "no game week with an open availability window";
  const opensAt = await reminderAtMs(dl);
  /* fail loud: a week with a deadline but no reminder hour before it would otherwise go unreminded in silence */
  if (opensAt === null || opensAt >= dl) {
    errors.push(`availability reminder: week ${wk} has no reminder time before its deadline (public.availability_reminder_at)`);
    return `week ${wk}: no reminder time before the deadline`;
  }
  const isoAt = (ms) => new Date(ms).toISOString();
  if (!forced && nowMs < opensAt) return `week ${wk} closes ${fmtDay(isoAt(dl))} ${fmtTime(isoAt(dl))}; the reminder is due in ${Math.round((opensAt - nowMs) / 60000)} min (${fmtDay(isoAt(opensAt))} ${fmtTime(isoAt(opensAt))})`;
  const wkKey = `w${wk}`, closes = `${fmtDay(new Date(dl).toISOString())}, ${fmtTime(new Date(dl).toISOString())}`;
  const linesBy = `${fmtDay(new Date(dl + LINEUP_LAG_MS).toISOString())}, ${fmtTime(new Date(dl + LINEUP_LAG_MS).toISOString())}`;
  const mgmtRoom = cfg.discord_mgmt_room_management_announcements_id;
  if (!mgmtRoom) unconfigured.push("management lineup reminder (app_config.discord_mgmt_room_management_announcements_id)");
  let roles = {};
  try { roles = JSON.parse(cfg.discord_role_ids || "{}") || {}; } catch { roles = {}; }

  const weekGames = regular.filter((g) => (g.week || 1) === wk).sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at));
  const byClub = {};
  for (const g of weekGames) for (const tid of [g.home_team_id, g.away_team_id]) (byClub[tid] = byClub[tid] || []).push(g);
  /* v5.56: every player with a game of the week still unanswered, each with open_games of week_games */
  const unanswered = (await sbRpc("availability_unanswered", { p_season: season.id, p_week_key: wkKey })) || [];
  const openByClub = {};
  for (const m of unanswered) (openByClub[m.team_id] = openByClub[m.team_id] || []).push(m);
  const filedSet = await filedSheets(weekGames.map((g) => g.id));   /* v6.13: full sheets of six only */
  const owed = {};      /* club -> sheets not yet filed this week */
  for (const tid of Object.keys(byClub)) owed[tid] = byClub[tid].filter((g) => !filedSet.has(`${g.id}:${tid}`)).length;

  /* a week is three nights of three games: group them by night so the line reads like a schedule
     rather than nine repetitions of the same date */
  const opp = (g, tid) => (g.home_team_id === tid ? "vs " : "at ") + ((teamById[g.home_team_id === tid ? g.away_team_id : g.home_team_id] || {}).code || "?");
  const clubLine = (tid) => {
    const nights = [];
    for (const g of byClub[tid]) {
      const day = fmtDay(g.scheduled_at).split(",")[0];
      const last = nights[nights.length - 1];
      const at = `${fmtTime(g.scheduled_at).replace(" ET", "")} ${opp(g, tid)}`;
      if (last && last.day === day) last.games.push(at); else nights.push({ day, games: [at] });
    }
    return nights.map((n) => `${n.day} ${n.games.join(", ")}`).join(" · ");
  };
  const clubBody = (tid) => {
    const team = teamById[tid] || {}, out = openByClub[tid] || [];
    /* v3.57 (Q41, commissioner: "game times will always stay the same"): the deadline is the fixed
       7:30 PM Eastern on the week's first game day, which is how week_availability_deadline has always
       computed it; the "90 minutes before" wording described a coincidence, not the rule. */
    const head = `📋 **Week ${wk} availability closes ${closes}** (Rule 5.1: 7:30 PM Eastern on the week's first game day).`;
    /* v5.56: a player who answered some of the week's games and not the rest is tagged too, with what is left */
    const tag = (m) => (m.discord_id ? `<@${m.discord_id}>` : m.gamertag)
      + (m.open_games < m.week_games ? ` (${m.open_games} of ${m.week_games} games left)` : "");
    const who = out.length
      ? `\nStill to answer (${out.length}): ` + out.map(tag).join(" ")
        + `\nIt takes a minute, one answer per game, on the site under You, Your week: https://chelgamingleague.com/#/hub/availability`
      : `\nEvery ${team.name || team.code || "club"} player has answered every game. Nothing to do.`;
    return head + who + `\n${team.code || ""} this week (times ET): ${clubLine(tid)}`;
  };
  const mgmtBody = () => {
    /* One role covers all three front-office seats. The three separate pings are kept only as a
       fallback for a guild that has no such role yet, so this never silently pings nobody. */
    const ping = roles["cghl management"]
      ? `<@&${roles["cghl management"]}>`
      : ["owner", "general manager", "assistant general manager"].map((k) => roles[k]).filter(Boolean).map((id) => `<@&${id}>`).join(" ");
    const sheets = Object.values(owed).reduce((a, b) => a + b, 0), total = weekGames.length * 2;
    const still = Object.keys(owed).filter((tid) => owed[tid] > 0)
      .sort((a, b) => owed[b] - owed[a]).map((tid) => `${(teamById[tid] || {}).code || "?"} ${owed[tid]}`).join(" · ");
    return `${ping}\n🗓️ **Week ${wk} availability closes ${closes}** (Rule 5.1).`
      + `\n**Lineups are set day by day**: each night's sheets are due when that night's FIRST game locks, ${linesBy.split(", ").pop()} on a normal night, and a club without a full lineup of six for a game by then forfeits that game (Rule 3.2). You get a reminder that afternoon, and you are never asked to file the whole week at once.`
      + `\nSheets filed for the week so far: **${total - sheets} of ${total}**${still ? ` (still to file: ${still})` : ""}.`
      + `\nTeam HQ, Lineups: https://chelgamingleague.com/#/hub/lineup`
      + `\nAvailability still outstanding: ${unanswered.length} player${unanswered.length === 1 ? "" : "s"}; each club's list is in its own room.`
      /* v5.84 (commissioner, 2026-12-17: "there is no position lock, so any player can play any position"; "A team MUST
         play a roster player over a training camp player regardless of position as long as they are available"): Rule
         5.3's two conditions and Rule S2.5's precedence, in place of "the position rules and the appearance limits" (the
         weekly appearance limits went in v5.77, Rule 5.2 para 2). Edits 19 and 20 to Rule 5.3 (commissioner, 2026-12-17:
         "Approve 19 and 20") made S2.5's order a condition of a free late change, so it sits inside the "provided" list. */
      + `\nEach game still locks 30 minutes before its own puck drop. What the lock does is publish the sheet to your opponent; it does not close it. You can still change a line **at no cost**, with no permission needed, until 10 minutes after puck drop, provided the player is on your active roster or is a training camp player who accepted your request for that game, the lineup stays eligible (Rule 5.2), and no eligible rostered player who said Available for the game sits for a training camp player (Rule S2.5). Any player may play any position, goal included. Late changes are reported to the other club automatically. From then the box score, not the filed sheet, is the record (Rule 5.3).`;
  };
  if (dry) return { week: wk, opensAt: isoAt(opensAt), closes, missing: unanswered.length, partial: unanswered.filter((m) => m.open_games < m.week_games).length, sheetsOwed: Object.values(owed).reduce((a, b) => a + b, 0), clubs: Object.keys(byClub).map((tid) => clubBody(tid)), management: mgmtBody() };

  let posted = 0;
  for (const tid of Object.keys(byClub)) {
    const team = teamById[tid];
    if (!team || !team.discord_channel_id) {
      errors.push(`availability reminder: ${(team && team.code) || tid} has no Discord room, so its club was not reminded`);
      continue;
    }
    const ref = `${season.id}-${wkKey}-${team.code || tid}`;
    if (!(await claim("availability_reminder", ref, errors))) continue;
    const res = await postChannel(team.discord_channel_id, clubBody(tid), { users: (openByClub[tid] || []).map((m) => m.discord_id) });
    if (!res.ok) {
      errors.push(`availability reminder ${team.code || tid}: ${res.error}`);
      if (!res.ambiguous) await release("availability_reminder", ref);
      continue;
    }
    posted++;
  }
  let mgmt = "no management room configured";
  if (mgmtRoom) {
    const ref = `${season.id}-${wkKey}-management`;
    if (!(await claim("availability_reminder", ref, errors))) mgmt = "already posted";
    else {
      const res = await postChannel(mgmtRoom, mgmtBody(), { roles: mgmtRoleIds(roles) });
      if (!res.ok) {
        errors.push(`lineup reminder (management): ${res.error}`);
        if (!res.ambiguous) await release("availability_reminder", ref);
        mgmt = `post failed: ${res.error}`;
      } else mgmt = "posted";
    }
  }
  return `week ${wk}: reminded ${posted} club${posted === 1 ? "" : "s"} (${unanswered.length} players outstanding), management ${mgmt}`;
}
/* The scheduler is a SCHEDULED job and its ?run= is unreachable in production: the Supabase wrapper hands it a clean
   request (edge/serve-job.mjs), as Netlify did by refusing HTTP to scheduled functions.
   /api/discord-ops?post=availability-reminder calls this instead: the
   same step, the same claims, forced past the reminder hour (v5.56; the 24-hour window before it) so the office can
   send it early or re-send a week that failed. One implementation, two doors. */
export async function runAvailabilityReminder({ dry = false } = {}) {
  const w = await loadWorld();
  if (!w) return { skipped: "no season" };
  const errors = [], unconfigured = [];
  const availability = await availabilityReminder(w.season, w.games, w.teamById, w.cfg, new Date(), dry, true, errors, unconfigured);
  return { availability, errors, unconfigured, ok: errors.length === 0 };
}
/* v4.39: the sign-up reminder, same door: /api/discord-ops?post=signup-reminder (&dry=1 to look first). The window
   claim still holds, so it can never post a window twice; re-sending one means releasing that window's claim first. */
export async function runSignupReminder({ dry = false } = {}) {
  const w = await loadWorld();
  if (!w) return { skipped: "no season" };
  const errors = [], unconfigured = [];
  const signups = await signupReminder(w.cfg, etParts(new Date()), dry, errors, unconfigured);
  return { signups, errors, unconfigured, ok: errors.length === 0 };
}
/* the club game-night post, same door: /api/discord-ops?post=game-night (&dry=1 to look first).
   It cannot be forced EARLY: night_board still refuses to hand out a night that has not locked,
   which is the point of putting the gate in the database. This door is for re-sending a night
   whose post failed, and for looking at what would go out. */
export async function runGameNight({ dry = false } = {}) {
  const w = await loadWorld();
  if (!w) return { skipped: "no season" };
  const errors = [];
  if (dry) {
    /* a dry run must not take the claims: read the board and show the night, post nothing */
    const nights = {};
    for (const g of w.games) { if (!g.voided) (nights[etParts(new Date(g.scheduled_at)).ymd] ||= []).push(g); }
    const nowMs = Date.now();
    const ymd = Object.keys(nights).sort().find((d) => Math.max(...nights[d].map((g) => Date.parse(g.scheduled_at))) > nowMs);
    if (!ymd) return { gameNight: "no game night ahead" };
    let board = [];
    try { board = await sbRpc("night_board", { p_day: ymd }); } catch (e) { return { gameNight: `night board failed: ${String(e.message || e)}` }; }
    /* v5.44: says so when the post is paused; the non-dry door is paused inside gameReminders */
    return { gameNight: { day: ymd, locked: Array.isArray(board) && board.length > 0, games: (board || []).length, board }, paused: gameNightPaused(w.cfg) };
  }
  const reminders = await gameReminders(w.games, w.teamById, w.cfg, new Date(), errors);
  return { reminders, errors, ok: errors.length === 0 };
}
/* the night's server picks, same door: /api/discord-ops?post=server-reminder */
export async function runServerPickReminder({ dry = false } = {}) {
  const w = await loadWorld();
  if (!w) return { skipped: "no season" };
  const errors = [], unconfigured = [];
  const serverPicks = await serverPickReminder(w.season, w.games, w.teamById, w.cfg, new Date(), dry, true, errors, unconfigured);
  return { serverPicks, errors, unconfigured, ok: errors.length === 0 };
}
/* the nightly half, on the same door: /api/discord-ops?post=lineup-reminder */
export async function runLineupReminder({ dry = false } = {}) {
  const w = await loadWorld();
  if (!w) return { skipped: "no season" };
  const errors = [], unconfigured = [];
  const lineups = await lineupReminder(w.season, w.games, w.teamById, w.cfg, new Date(), dry, true, errors, unconfigured);
  return { lineups, errors, unconfigured, ok: errors.length === 0 };
}

async function signupReminder(cfg, et, dry, errors, unconfigured) {
  /* OFF SWITCH (commissioner, 2026-09-08): the notice is PAUSED, not deleted. Turn it back on by
     setting app_config.signup_reminder_enabled to "on" — or deleting that row — with no deploy.
     Unset means ON so a fresh environment never silently loses a job it is supposed to run, and the
     gate sits above the webhook check so a paused job is never reported as misconfigured. A forced
     ?run=signups is paused too: "stopped" has to mean stopped, or the pause cannot be trusted. */
  const sw = String(cfg.signup_reminder_enabled ?? "").trim().toLowerCase();
  if (["off", "0", "false", "no", "paused"].includes(sw)) return `paused (app_config.signup_reminder_enabled=${sw})`;
  const EVERY = Math.max(1, parseInt(cfg.signup_reminder_days || "3", 10) || 3);
  const url = cfg.discord_signup_webhook || cfg.discord_default_webhook;
  if (!url) { unconfigured.push("sign-up reminder (discord_signup_webhook)"); return "no signup webhook"; }
  const s = (await sbGet("seasons?select=id,name,registration_open,signup_deadline_at,registration_deadline&registration_open=is.true&order=number.desc&limit=1"))[0];
  if (!s) return "registration closed";   /* Rule 1.1 (v2.8): open until the next season's opens */
  /* The deadline no longer CLOSES registration (Rule 1.1 v2.8): it is the draft-eligibility
     cutoff. Losing this binding when that rule shipped is what silently killed this reminder for
     four days: the template below still referenced it, so every run threw ReferenceError before
     reaching the post. Keep the date in the copy, but say what it actually means. */
  const deadline = s.signup_deadline_at || s.registration_deadline || null;
  /* v5.42 (commissioner, 2026-12-12): "you can end the not signed up notifications now that the sign up deadline for the
     draft has ended". The notice ends at the draft cutoff, as it did when it was built (2026-07-21: only while now was
     before signup_deadline_at). v2.8 dropped that test along with the deadline-as-a-close wording, so Season 2's notice
     tagged S2 Not Signed Up again on Dec 12 at 6 PM ET, the evening after the Dec 11 cutoff. Late sign-ups stay open
     (Rule 1.1) and the role stays; only the notice stops, every season, with no switch to flip. It sits above the member
     count and the window claim, so a forced ?run=signups or ?post=signup-reminder stops too. A season with no cutoff set
     yet still gets the notice. */
  if (deadline && Date.parse(deadline) <= Date.now()) return `draft sign-up cutoff passed (${fmtDay(deadline)}): no notice until the next season's sign-ups`;
  const [members, regs] = await Promise.all([
    /* v6.11: both walk a key in pages (shared/job-io.cjs) */
    sbAllBy(sbGet, "profiles?select=id&role=eq.member&banned=eq.false&in_guild=eq.true"),
    sbAllBy(sbGet, `season_registrations?season_id=eq.${s.id}&select=id,profile_id`),
  ]);
  const reg = new Set(regs.map((r) => r.profile_id));
  const remaining = members.filter((m) => !reg.has(m.id)).length;
  if (remaining === 0) return "everyone signed up";
  /* v4.38: the reminder came back on (commissioner, 2026-10-31: "every 3 days starting today ... in the new channel")
     in the house style for anything posted: no em dashes */
  /* v4.39: the sign-up role is tagged (the (E) note above); a missing or malformed id posts untagged and says so */
  const nsu = String(cfg.discord_not_signed_up_role_id || "").trim();
  const tag = /^\d{15,25}$/.test(nsu) ? `<@&${nsu}> ` : "";
  if (!tag) unconfigured.push("sign-up reminder ping (discord_not_signed_up_role_id)");
  const content = `${tag}⏰ **${s.name} sign-ups are open.** ${remaining} member${remaining === 1 ? " hasn't" : "s haven't"} registered yet.\n` +
    ((deadline && new Date(deadline).getTime() > Date.now())
      /* v6.03: this promised a late sign-up a club. Rules 0.3 and 2.8: a player who registers after the cutoff joins the
         training camp pool (Rule S2.5), which is what the database's own Season 2 announcement already says. */
      ? `Sign up before **${fmtDay(deadline)}** to go into the draft. After that you can still join. You go into the training camp pool: https://chelgamingleague.com/#/register`
      : `Grab your spot: https://chelgamingleague.com/#/register`);
  if (dry) return { would_post: content, pings: tag ? [nsu] : [], remaining, everyDays: EVERY };
  /* Every N days rather than daily (commissioner's call, 2026-08-19: 3). The claim is keyed on the
     WINDOW, not the date, which matters — keying on et.ymd would post once per day, and gating on
     `dayNum % N === 0` would skip the whole window whenever the 18:00 tick was missed on the one
     firing day. With a window key the first successful run inside each window posts and the rest
     are refused, so a missed tick simply catches up the next evening. */
  const windowRef = `w${EVERY}-${Math.floor(etDayNum(et.ymd) / EVERY)}`;
  if (!(await claim("signup_reminder", windowRef, errors))) return `already posted this ${EVERY}-day window`;
  const res = await postWebhook(url, content, tag ? { roles: [nsu] } : {});   /* only the sign-up role can be pinged */
  if (!res.ok) { errors.push(`signup reminder: ${res.error}`); if (!res.ambiguous) await release("signup_reminder", windowRef); return `post failed: ${res.error}`; }
  return `posted the sign-up notice, ${tag ? "tagging the sign-up role" : "untagged (no sign-up role id)"} (${remaining} remaining, every ${EVERY} days)`;
}

function json(o, s = 200) { return new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } }); }
