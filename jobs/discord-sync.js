// Scheduled job, every 2 minutes (a Supabase Edge Function fired by pg_cron since v4.06; edge/serve-job.mjs): keeps Discord
// in sync with the site.
//  (1) Username sync: sets each profile's gamertag to the member's current Discord
//      display name (server nick > global name > username), so name changes flow in.
//  (2) Role sync: reconciles each member's MANAGED Discord roles with the DB —
//      team role (from their roster spot), Owner/GM/AGM (from the team's front-office
//      slots), Commissioner (league role), Player, Free Agent, and a position role
//      (Center/Left Wing/Right Wing/Left Defense/Right Defense/Goalie, auto-created).
//      Never touches non-managed roles (boosters, custom, etc.).
//  (3) Guild furniture and permissions: the categories, rooms, forums, roles, AutoMod rules and
//      channel locks the league depends on, reconciled every sweep.
//
// Server resolution (resolve_due_servers) used to run at the tail of this sweep. It runs on
// pg_cron in the database since 2026-09-17, so a game's server pick no longer depends on a sweep
// reaching its last line inside the 30-second limit.
//
// The sweep body is exported as runSweep() and the diagnostic / setup entry points as `ops`:
// netlify/functions/discord-ops.js (an ordinary HTTP function) imports them and is the only way to
// reach them by request. The scheduled run itself is the Supabase Edge Function edge/discord-sync.
//
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
/* The role rules are SHARED with the Oracle gateway bot (bot/role-sync.mjs), which applies the
   same computation the moment a member's database row changes instead of on the next sweep. Both
   sides importing one module is what stops the two processes from ever disagreeing about what a
   member's roles should be — they can only disagree about when. */
import { STAFF_DEPARTMENTS, POS_LABEL, POSITION_ROLES, MANAGED_STATIC,
  desiredRolesFor, applyManagedRoles, managedRoleIds, STAFF_MODEL_KEY, committeesLive, committeeRoleName,
  NOT_SIGNED_UP, NOT_SIGNED_IN, ONBOARDED, COMPLETED_ONBOARDING, notSignedUpName, roleIdMap, notSignedUpStrays, seasonClubs,
  TAGGING_DISABLED, CAN_TAG, DISCORD_SUSPENSION, MESSAGING_DISABLED, storedRoleId } from "../shared/roles.mjs";
import { buildDepartureEmbed } from "../shared/departure-card.mjs";
import { buildNoticeEmbed } from "../bot/club-notices.mjs";
import { noLinkPreviews, noLinkPreviewsEdit, discordRequest } from "../shared/discord-links.cjs";
import { CATEGORY_LAYOUT, RETIRED_CATEGORIES, CHANNEL_LAYOUT, COMMUNITY_SETTINGS, HOOK_MOVES, DROP_IN_CHANNEL } from "../shared/discord-layout.cjs";
import { WELCOME_GUIDE_KEY } from "../shared/welcome-text.cjs";
/* v6.11: whole reads walk a key in pages, and the run result carries its last failure (shared/job-io.cjs says why) */
import { sbAllBy, withLastFailure } from "../shared/job-io.cjs";
/* This file's folder, for the role-icon fallback below. v4.06: guarded, because on Supabase the module URL
   need not be a file: URL, and a throw here would stop the whole sweep from loading over one icon. */
const HERE = (() => { try { return path.dirname(fileURLToPath(import.meta.url)); } catch (e) { return ""; } })();

// Env: DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// No-ops safely if the bot token / guild id aren't set. Node 18+ (global fetch).

/* v4.06: no schedule here. The database decides which host runs this job (public.job_hosts) and pg_cron's edge-discord-sync fires it every 2 minutes (edge/serve-job.mjs). */

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BOT = process.env.DISCORD_BOT_TOKEN;
const GUILD = process.env.DISCORD_GUILD_ID;

/* v3.22 — a member's name in CGHL is his DISCORD name, never a per-server nickname. Ranked
   global display name, then username. member.nick is deliberately not consulted: a nickname is a
   per-server label anyone with the permission can set, and it was becoming the name the whole
   league saw. TWIN: bot/handlers.mjs has the same function; change one, change the other. */
function discordName(m) {
  const u = (m && m.user) || {};
  return String(u.global_name || u.username || "").trim();
}
const UA = "DiscordBot (https://chelgamingleague.com,1.0)";

const sbHead = () => ({ apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" });

/* Every request in this file carries a deadline. A scheduled function has 30 seconds in total, and
   one hung socket — Discord or Supabase — used to hold the whole sweep until Netlify killed it,
   with nothing written down. A request that cannot answer inside its budget is a failed request
   like any other: it throws, the step records the error, and the sweep moves on. */
const DISCORD_TIMEOUT_MS = 15000;
const SB_TIMEOUT_MS = 10000;
const deadline = (ms) => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);
const sbOpts = (opts) => ({ signal: deadline(SB_TIMEOUT_MS), ...(opts || {}) });

// A transient network failure ("fetch failed" from undici — a DNS blip, connection reset, or
// timeout) throws BEFORE any HTTP response, so the 429 handling in dApi never sees it and one blip
// aborts the whole sweep (this is what kept failing lockPrivate). Retry the fetch itself a few
// times with backoff so a momentary hiccup doesn't fail the run. Each attempt gets its own
// deadline — a signal is single-use, so it cannot be built once outside the loop.
async function rfetch(url, opts, tries = 3, timeoutMs = SB_TIMEOUT_MS) {
  let err;
  for (let i = 0; i < tries; i++) {
    try { return await fetch(url, { signal: deadline(timeoutMs), ...(opts || {}) }); }
    catch (e) { err = e; if (i + 1 < tries) await new Promise((r) => setTimeout(r, 400 * (i + 1))); }
  }
  throw err;
}

// The sweep is reachable through discord-ops.js (run-now) as well as the schedule. Debounce so a
// burst of run-now calls can't drive endless Discord/DB work. Fail-open on any guard error.
async function ranRecently(key, sec) {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/app_config?key=eq.rl_${key}&select=value`, sbOpts({ headers: sbHead() }));
    const rows = await r.json();
    const last = rows && rows[0] && rows[0].value ? Date.parse(rows[0].value) : 0;
    if (Date.now() - last < sec * 1000) return true;
    await fetch(`${SB_URL}/rest/v1/app_config`, sbOpts({ method: "POST", headers: { ...sbHead(), Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ key: `rl_${key}`, value: new Date().toISOString(), updated_at: new Date().toISOString() }) }));
    return false;
  } catch (e) { return false; }
}
async function sbGet(path) {
  const r = await rfetch(`${SB_URL}/rest/v1/${path}`, { headers: sbHead() });
  if (!r.ok) throw new Error(`GET ${path} -> ${r.status} ${await r.text()}`);
  const rows = await r.json();
  /* v6.03: the API answers at most 1,000 rows however many match, and says nothing when it cuts a list short. An answer
     of exactly 1,000 to a read that did not ask for a page of 1,000 is treated as cut short and thrown, so a job stops
     instead of acting on part of a table as if it were all of it (roles stripped from member 1,001, a second welcome).
     Every job's sbGet carries this same check. A read that grows past the cap needs paging, and this names it.
     v6.11: the reads that grow with the league (members, profiles, links, sign-ups, roster history, picks, contracts)
     are paged now: sbAllBy(sbGet, path, key) in shared/job-io.cjs walks a unique key 1,000 rows at a time, and its
     pages pass this check because they ask for limit=1000. So this is the backstop for a read nobody paged, and no
     longer the day the sweep stops (guild_members held 626 rows and contracts 580 on 2026-12-22). */
  if (Array.isArray(rows) && rows.length === 1000 && !/[?&]limit=1000(&|$)/.test(path)) {
    throw Object.assign(new Error(`GET ${path.split("?")[0]} answered exactly 1,000 rows, the API's cap, so the list may be cut short. This read needs paging.`), { truncated: true });
  }
  return rows;
}
async function sbPatch(path, body) {
  const r = await rfetch(`${SB_URL}/rest/v1/${path}`, { method: "PATCH", headers: { ...sbHead(), Prefer: "return=minimal" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`PATCH ${path} -> ${r.status} ${await r.text()}`);
}
/* Posting a message is the one call here that is not safe to repeat: Discord may have delivered
   it even when we never saw the response (a timeout, or a 5xx from a proxy in front of a
   successful write). Retrying such a call is how a club room gets the same notice twice. So a
   message POST is sent exactly once and an ambiguous outcome is thrown as `unknown` — the caller
   decides what "unknown" means for its bookkeeping, never dApi. Everything else (role and channel
   PATCHes, PUT overwrites, GETs) is idempotent and retried as before. */
/* v5.64: a sticker upload is the second such call: a retry after a lost answer would put the same club's sticker in two
   of the server's slots. syncClubStickers finds a sticker that did land by its name on the next sweep. */
const isOneShotPost = (method, path) => method === "POST" && (/^\/channels\/[^/]+\/messages$/.test(path) || /^\/guilds\/[^/]+\/stickers$/.test(path));
/* v3.77, commissioner 2026-10-01: no link previews in anything the league posts. Every message write
   that passes through dApi (a create or an edit, by method) goes through the shared rule in
   shared/discord-links.cjs; role, channel, overwrite and webhook-creation calls are sent as is. */
const MESSAGE_CREATE_PATH = /^\/(channels\/[^/?]+\/(messages|threads)|webhooks\/[^/?]+\/[^/?]+|interactions\/[^/?]+\/[^/?]+\/callback)(\?.*)?$/;
const MESSAGE_EDIT_PATH = /^\/(channels\/[^/?]+|webhooks\/[^/?]+\/[^/?]+)\/messages\/[^/?]+(\?.*)?$/;
function previewSafe(method, path, body) {
  if (method === "POST" && MESSAGE_CREATE_PATH.test(path)) return noLinkPreviews(body);
  if (method === "PATCH" && MESSAGE_EDIT_PATH.test(path)) return noLinkPreviewsEdit(body);
  return body;
}
/* v6.21, commissioner 2026-12-29: "if someone is banned via discord manually, do not override it" and "do not lift any
   current bans". Every ban the sweep places carries this reason, and the sweep lifts only a ban that carries it. A ban
   placed by hand in Discord, and every ban placed before v6.21 (they carry no reason), stays until it is lifted in
   Discord (Rule 7.7). Discord shows the reason to moderators in the ban list, so it says where to lift it. */
const LEAGUE_BAN_REASON = "CGHL expulsion entered on the site. Lift it on the site.";
async function dApi(method, path, body, reason) {
  const oneShot = isOneShotPost(method, path);
  body = previewSafe(method, path, body);
  /* v5.64: a sticker upload is multipart (FormData): sent as it is, and fetch writes the Content-Type with its boundary */
  const form = typeof FormData !== "undefined" && body instanceof FormData;
  // Retry on 429 (respect Retry-After) so a busy run doesn't skip members and mis-flag them.
  for (let attempt = 0; attempt < 4; attempt++) {
    let r;
    try {
      /* v6.21: discordRequest sends the JSON Content-Type only with a body; the unban DELETE failed on every pass */
      const auth = { Authorization: `Bot ${BOT}`, "User-Agent": UA };
      if (reason) auth["X-Audit-Log-Reason"] = encodeURIComponent(reason);   // Discord reads the header URL-encoded
      r = await rfetch(`https://discord.com/api/v10${path}`, form ? { method, headers: auth, body } : discordRequest(method, auth, body),
        oneShot ? 1 : 3, DISCORD_TIMEOUT_MS);
    } catch (e) {
      if (!oneShot) throw e;
      const err = new Error(`${method} ${path} -> delivery unknown (${e && e.name === "TimeoutError" ? "timeout" : String(e.message || e)})`);
      err.unknown = true; throw err;
    }
    if (r.status === 404) return { __notfound: true };
    if (r.status === 429) { const ra = +(r.headers.get("retry-after") || 1); await new Promise((res) => setTimeout(res, ra * 1000 + 250)); continue; }
    // A Discord-side 5xx is transient. Only 429 was retried, so one blip aborted the sweep.
    if (r.status >= 500) {
      if (oneShot) { const err = new Error(`${method} ${path} -> delivery unknown (${r.status})`); err.unknown = true; throw err; }
      await new Promise((res) => setTimeout(res, 600 * (attempt + 1))); continue;
    }
    if (!r.ok) {
      /* v4.75: the status and Discord's own error code ride on the error (the message is unchanged), so a caller can tell
         a refusal (403, code 50013 Missing Permissions) from a failure worth trying again on the next tick */
      const tx = await r.text(), err = new Error(`${method} ${path} -> ${r.status} ${tx.slice(0, 120)}`);
      err.status = r.status;
      try { err.code = JSON.parse(tx).code; } catch (e) { err.code = null; }
      throw err;
    }
    const t = await r.text();
    return t ? JSON.parse(t) : null;
  }
  throw new Error(`${method} ${path} -> rate-limited after retries`);
}

async function sbPost(path, body, prefer) {
  const r = await rfetch(`${SB_URL}/rest/v1/${path}`, { method: "POST",
    headers: { ...sbHead(), Prefer: prefer || "return=minimal" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`POST ${path} -> ${r.status} ${(await r.text()).slice(0, 160)}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
/* Several app_config keys read in one round trip (the stored channel ids the adopters below key
   on). Returns {key: value}; a failed read is an empty map, so every caller falls back to its
   name-based lookup rather than failing the step. */
async function sbCfgMany(keys) {
  const out = {};
  try {
    const rows = await sbGet(`app_config?key=in.(${keys.map(encodeURIComponent).join(",")})&select=key,value`);
    for (const r of rows || []) if (r && r.key) out[r.key] = r.value;
  } catch (e) { /* the adopters fall back to name lookups */ }
  return out;
}

// Discord channel-name slug (lowercase, hyphens) to compare against team names
function slug(n) { return String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); }

/* ---- who left the server ----------------------------------------------------------------
   Discord keeps no "who left" record and this league runs no gateway bot, so a departure is only
   ever visible as the difference between two census sweeps. The census above already pulls the
   whole member list; this gives it a memory to diff against and posts what changed into the
   #member-departures room (Information — public, like #welcome, since 2026-09-13).

   The one thing that must never happen is a false mass-departure. Three guards:
     1. memberListOk — set only AFTER every page came back, so a throw mid-pagination leaves it
        false and this is skipped entirely.
     2. an empty census is treated as a failed one, never as "everybody left".
     3. a drop of more than a quarter of the server in a single 2-minute tick is recorded but NOT
        announced, and flagged in the run result instead. Real servers do not do that; a partial
        read does.
*/
const DEPART_SANITY = 0.25;
/* A present row is rewritten only when something the diff needs has changed — the member is new
   to the census (or back after an absence, so `present` flips) — or its last_seen is older than
   this. Before, every sweep rewrote every row (~150 upserts every 2 minutes) to move a timestamp
   nobody reads at that resolution. An hour is precise enough for "when were they last seen". */
const DEPART_TOUCH_MS = 60 * 60 * 1000;
async function trackDepartures(memberById, memberListOk, links, teams, sum) {
  if (!memberListOk || memberById.size === 0) { sum.departSkipped = "no complete census"; return; }
  let known = [];
  try { known = await sbAllBy(sbGet, "guild_members?present=is.true&select=discord_id,username,display_name,profile_id,joined_guild_at,is_bot,last_seen", "discord_id"); }
  catch (e) { sum.errors.push({ departLoad: String(e.message || e) }); return; }

  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const profByDiscord = new Map(links.filter((l) => l.discord_id).map((l) => [String(l.discord_id), l]));
  const codeByTeam = Object.fromEntries((teams || []).map((t) => [t.id, t.code]));
  /* whether a leaver had signed up for the season is the part a commissioner actually reacts to,
     so it is worth one small extra read */
  let registered = new Set();
  try { registered = new Set((await sbAllBy(sbGet, "season_registrations?select=id,profile_id")).map((r) => r.profile_id)); }
  /* the log is still worth writing without it. v6.03: but never quietly. A failed or cut-short read (sbGet throws at
     the 1,000-row cap) used to leave every leaver marked as not signed up with the run still green.
     v6.11: both reads above walk a key in pages (every season's sign-ups is the first list here to pass 1,000). */
  catch (e) { sum.errors.push({ departRegistrations: String(e.message || e) }); }

  // 1) everyone seen now is present — written only where the row would actually change
  const seenAt = new Map(known.map((k) => [String(k.discord_id), k.last_seen ? Date.parse(k.last_seen) : 0]));
  const rows = [];
  for (const [id, m] of memberById) {
    const last = seenAt.get(id);
    /* known, present, and touched within the hour: nothing to write */
    if (last !== undefined && nowMs - last < DEPART_TOUCH_MS) continue;
    const link = profByDiscord.get(id);
    rows.push({ discord_id: id,
      username: (m.user && (m.user.username || m.user.global_name)) || null,
      display_name: discordName(m) || null,
      profile_id: (link && link.profile_id) || null,
      is_bot: !!(m.user && m.user.bot),
      joined_guild_at: m.joined_at || null,
      last_seen: now, present: true });
  }
  sum.departRowsWritten = rows.length;
  try {
    for (let i = 0; i < rows.length; i += 200) {
      await sbPost("guild_members?on_conflict=discord_id", rows.slice(i, i + 200), "resolution=merge-duplicates,return=minimal");
    }
  } catch (e) { sum.errors.push({ departUpsert: String(e.message || e) }); return; }

  // 2) anyone we knew about who is no longer in the list has left
  const gone = known.filter((k) => !memberById.has(String(k.discord_id)));
  sum.departed = gone.length;
  if (!gone.length) return;
  const share = known.length ? gone.length / known.length : 0;
  const suspicious = share > DEPART_SANITY && gone.length > 5;

  for (const g of gone) {
    const link = profByDiscord.get(String(g.discord_id));
    const days = g.joined_guild_at ? Math.max(0, Math.round((Date.now() - Date.parse(g.joined_guild_at)) / 86400000)) : null;
    try {
      await sbPost("guild_departures", [{
        discord_id: g.discord_id, username: g.username, display_name: g.display_name,
        profile_id: g.profile_id || (link && link.profile_id) || null,
        joined_guild_at: g.joined_guild_at, left_at: now, days_in_server: days,
        was_registered: registered.has(g.profile_id || (link && link.profile_id)),
        club: (link && codeByTeam[link.team_id]) || null,
        had_roles: null
      }]);
      await sbPatch(`guild_members?discord_id=eq.${encodeURIComponent(g.discord_id)}`, { present: false, last_seen: now });
    } catch (e) { sum.errors.push({ departWrite: g.discord_id, error: String(e.message || e) }); }
  }

  if (suspicious) {
    sum.departSuspicious = `${gone.length}/${known.length} in one tick — recorded, not announced`;
    sum.errors.push({ departSanity: sum.departSuspicious });
    return;
  }
  await announceDepartures(gone, profByDiscord, codeByTeam, registered, sum);
}

/* The departures log lives in the Information category beside #welcome and carries the same
   permissions (2026-09-13 — it was a commissioner-only Staff room before). It is found by name and
   never re-permissioned here, so a commissioner's changes in Discord stand; this only creates it
   if it is missing, in the same shape it has today. */
async function ensureDeparturesChannel(guildChannels, roleId, sum) {
  const NAME = "member-departures";
  let ch = guildChannels.find((c) => c.type === 0 && c.name === NAME);
  if (ch) return ch;
  let cat = guildChannels.find((c) => c.type === 4 && /^information\b/i.test(c.name || ""))
         || guildChannels.find((c) => c.type === 4 && /^staff\b/i.test(c.name || ""));
  try {
    ch = await dApi("POST", `/guilds/${GUILD}/channels`, {
      name: NAME, type: 0, parent_id: cat ? cat.id : undefined,
      topic: "Who left the server, posted automatically within a couple of minutes: how long they were around, and whether they had signed up or held a club seat."
      /* no overwrites: it inherits the category exactly as #welcome does */
    });
    if (ch && ch.id) {
      guildChannels.push(ch);
      sum.departChanCreated = 1;
      await dApi("POST", `/channels/${ch.id}/messages`, { embeds: [{
        title: "👋 Member departures",
        /* v6.03: one line. The second paragraph explained that the server has no live connection, which stopped being true
           when the gateway bot shipped (it posts the card and this sweep is the backstop). Posted only when the room is made. */
        description: "Anyone who leaves the server is logged here within a couple of minutes, with how long they were around and whether they had signed up or held a club seat.",
        color: 0xFFE500 }] });
    }
    return ch;
  } catch (e) { sum.errors.push({ departChan: String(e.message || e) }); return null; }
}

/* The member's place in the league, described once by the database (member_league_card) so this
   lane and the gateway bot post the same thing. A failed lookup posts the visitor wording rather
   than nothing — the departure itself is already recorded. */
async function leagueCardFor(discordId, sum) {
  try {
    const r = await rfetch(`${SB_URL}/rest/v1/rpc/member_league_card`, { method: "POST", headers: sbHead(), body: JSON.stringify({ p_discord_id: String(discordId) }) });
    if (!r.ok) throw new Error(`member_league_card -> ${r.status}`);
    return await r.json();
  } catch (e) { sum.errors.push({ departCard: String(discordId), error: String(e.message || e) }); return null; }
}

async function announceDepartures(gone, profByDiscord, codeByTeam, registered, sum) {
  const chId = sum.__departChanId;
  if (!chId) { sum.departUnannounced = gone.length; return; }
  /* one message per departure, so each can be replied to — the room is public now, so the post
     is a league notice (who they were to the league, how long they were with us), not a log line */
  for (const g of gone) {
    const link = profByDiscord.get(String(g.discord_id));
    const days = g.joined_guild_at ? Math.max(0, Math.round((Date.now() - Date.parse(g.joined_guild_at)) / 86400000)) : null;
    const who = g.display_name || g.username || (link && link.gamertag) || "A member";
    const card = (await leagueCardFor(g.discord_id, sum)) || { linked: !!link, gamertag: link && link.gamertag, kind: link ? "member" : "none", registered: !!(link && registered.has(link.profile_id)) };
    try {
      await dApi("POST", `/channels/${chId}/messages`, { embeds: [buildDepartureEmbed({ who, card, days })], allowed_mentions: { parse: [] } });
      sum.departAnnounced = (sum.departAnnounced || 0) + 1;
    } catch (e) { sum.errors.push({ departPost: g.discord_id, error: String(e.message || e) }); }
  }
}

/* REINSTATED 2026-09-15 (v2.47) at the league's direction, one day after it was retired in v2.43. */
/* ---- a sign-up does not survive leaving the server ---------------------------------------
   Registering requires being in the Discord (require_guild_membership blocks the INSERT), so the
   list has to hold the same way on the way out. The removal itself is one SECURITY DEFINER RPC:
   pending sign-ups only (never a drafted player's), archived to season_registration_removals
   before deletion, and the member gets a site notification whose click is the server invite.
   The grace window exists for the same reason trackDepartures has its census guards — a
   kick-and-rejoin or a bad read must never cost anyone their sign-up date. */
const SIGNUP_REMOVAL_GRACE_HOURS = 24;
/* The window a ROSTERED member gets to come back before his sign-up is revoked and his club loses
   him. Measured from the notice in his club's room, never from when the census saw him leave, so
   nobody is removed who was not warned and given the whole window (public.sweep_roster_departures
   holds the clock in roster_departure_notices). */
const ROSTER_DEPARTURE_GRACE_HOURS = 24;
async function removeDepartedSignups(sum) {
  let rows = [];
  try {
    rows = (await sbPost("rpc/remove_departed_signups",
      { p_grace_hours: SIGNUP_REMOVAL_GRACE_HOURS }, "return=representation")) || [];
  } catch (e) { sum.errors.push({ signupRemoval: String(e.message || e) }); return; }
  /* v4.30 (commissioner, 2026-10-24: a member out of the Discord past the window is suspended through the next season):
     the RPC now warns first and reports one row per member, like sweep_roster_departures: 'warned' (the site notice
     that starts the window), 'removed', 'skipped' and 'error'. Only a removal is announced here; a warning is private
     to the member, and a failed row fails this run loudly so the watchdog cannot go green. A row with no action is the
     pre-v4.30 shape, so this file can deploy before the SQL does (deploy order: this job first, then the migration). */
  const bad = rows.filter((r) => r.action === "error");
  if (bad.length) sum.errors.push({ signupRemoval: bad.map((r) => `${r.gamertag || r.profile_id}: ${r.detail}`) });
  const warned = rows.filter((r) => r.action === "warned");
  if (warned.length) sum.signupsWarned = warned.map((r) => r.gamertag || r.profile_id);
  const removed = rows.filter((r) => !r.action || r.action === "removed");
  if (!removed.length) return;
  sum.signupsRemoved = removed.map((r) => r.gamertag || r.profile_id);
  const chId = sum.__departChanId;
  if (!chId) return;
  /* Discord caps an embed description at 4096 chars, and the big batches land exactly when the
     record matters most (first tick against a backlog). Chunk the names so no batch size can
     400 the whole announcement away; each chunk posts independently. */
  const blurb = "\n\nOut of the server for over " + SIGNUP_REMOVAL_GRACE_HOURS + " hours while still on the " +
    "sign-up board: the registration was archived and removed from the pool, and the member " +
    "was told on the site (Rule 1.1).";
  const chunks = [];
  let cur = [], len = 0;
  for (const n of sum.signupsRemoved) {
    const line = "• **" + n + "**";
    if (cur.length && len + line.length + blurb.length + 64 > 4096) { chunks.push(cur); cur = []; len = 0; }
    cur.push(line); len += line.length + 1;
  }
  if (cur.length) chunks.push(cur);
  for (let i = 0; i < chunks.length; i++) {
    try {
      await dApi("POST", `/channels/${chId}/messages`, { embeds: [{
        title: "📋 Sign-up" + (sum.signupsRemoved.length === 1 ? "" : "s") + " withdrawn" +
          (chunks.length > 1 ? " (" + (i + 1) + "/" + chunks.length + ")" : ""),
        description: chunks[i].join("\n") + (i === chunks.length - 1 ? blurb : ""),
        color: 0xC2410C, timestamp: new Date().toISOString() }], allowed_mentions: { parse: [] } });
    } catch (e) { sum.errors.push({ signupRemovalPost: String(e.message || e) }); }
  }
}

/* v6.03: this never read the answer, so a write the database refused looked exactly like one that saved, and the four
   `.catch(() => {})` callers below hid even a thrown one. It throws on a refusal now. Every caller either records it in
   sum.errors or says in a comment why it may be dropped (the "observability only" stamps). */
async function sbUpsertCfg(key, value) {
  const r = await rfetch(`${SB_URL}/rest/v1/app_config`, { method: "POST", headers: { ...sbHead(), Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ key, value: String(value), updated_at: new Date().toISOString() }) });
  if (!r.ok) throw new Error(`app_config ${key} did not save: ${r.status} ${(await r.text()).slice(0, 140)}`);
}
/* a channel id that did not save is looked up by name again next run, so the sweep goes on, but it says so */
const cfgNotSaved = (sum, key) => (e) => { sum.errors.push({ cfgSave: key, error: String(e.message || e) }); };

/* The "Team Management" category and its rooms, private to the front office (Owner / GM / AGM)
   plus the league office. Two things changed on 2026-09-17:

   IDENTITY BY ID, NOT NAME. Every room's id is stored in app_config (discord_mgmt_category_id,
   discord_mgmt_room_<slug>_id) and looked up there FIRST; a room found by its stored id is adopted
   whatever it is called now. The name+parent lookup is only the fallback for a room that has no
   stored id yet, and creation happens only when neither finds anything. Keying on the name was how
   a hand rename spawned a duplicate #management-faq (P2-8 in the 09-17 audit) — a rename is a
   commissioner's decision and the sweep follows it.

   RECONCILED EVERY SWEEP, NOT CREATE-ONLY. The rooms were created with their overwrites and never
   looked at again, so #management-announcements let every Owner/GM/AGM post. Each room now has a
   declared kind: a "chat" room (VIEW+SEND+READ for the front office, thread creation denied) or a
   "feed" the office alone posts in (front office VIEW+READ only). The category carries the chat
   shape so a room added by hand inherits a sane baseline before the next sweep sees it.

   Overwrites the sweep did not write (a muted member, a bot's own entry) are kept, with the bits
   the room denies its audience stripped from them — the same rule the Information lock applies. */
const CREATE_THREAD_BITS = (1n << 35n) | (1n << 36n);                      /* CREATE_PUBLIC + CREATE_PRIVATE */
const MGMT_CHAT_ALLOW = 1024n | 2048n | 65536n | (1n << 38n);              /* VIEW + SEND + READ_HISTORY + SEND_IN_THREADS (a forum post is a thread) */
const MGMT_CHAT_DENY = CREATE_THREAD_BITS;
const MGMT_FEED_ALLOW = 1024n | 65536n;                                    /* VIEW + READ_HISTORY */
const MGMT_FEED_DENY = 2048n | (1n << 35n) | (1n << 36n) | (1n << 38n);    /* no messages, no threads, no replies in one */
/* the office: everything a poster needs plus moderation of the room — the same grant the FAQ
   forums give it (FAQ_OFFICE_ALLOW below); declared here as a value, not a name, so the two can
   never be edited apart by accident */
const MGMT_OFFICE_ALLOW = 1024n | 65536n | 2048n | 16384n | 32768n | 8192n | (1n << 34n) | (1n << 35n) | (1n << 36n) | (1n << 38n);
const MGMT_ROOMS = [
  { name: "owners-chat", slug: "owners_chat", type: 0, kind: "chat", audience: "owners",
    topic: "Club owners only (plus the league office). Talk shop with your fellow owners." },
  { name: "management-chat", slug: "management_chat", type: 0, kind: "chat", audience: "mgmt",
    topic: "Everyone in club management: owners, GMs, and AGMs. Anything goes." },
  /* v4.78: the help forum is #front-office-help (it carried the name #management-forums by hand), and #management-moves
     is folded into #management-announcements: its webhook moves there (shared/discord-layout.cjs HOOK_MOVES) and the room
     is no longer kept, so the approved reap removes it for good */
  { name: "front-office-help", slug: "management_help", type: 15, kind: "chat", audience: "mgmt",
    topic: "Ask the league office anything: post a thread and staff will help." },
  { name: "management-announcements", slug: "management_announcements", type: 0, kind: "feed", audience: "mgmt",
    topic: "Notices from the league office to every club's front office. Read-only. Questions go in #front-office-help." },
  /* v5.10 (commissioner, 2026-12-04: "delete the club ids channel"): #club-ids is no longer kept. It had been removed by
     hand, and because it was still declared here the sweep rebuilt it empty on 2026-12-04; the rebuilt copy went through
     discord_reap. Do not declare it again. */
];
const MGMT_CFG_KEY = (slug) => `discord_mgmt_room_${slug}_id`;
const MGMT_CAT_KEY = "discord_mgmt_category_id";
/* the overwrite set a room of this kind should carry for this audience: @everyone hidden, the
   audience roles by kind, the office in full */
function mgmtOverwrites(kind, audienceIds, officeIds) {
  const allow = kind === "feed" ? MGMT_FEED_ALLOW : MGMT_CHAT_ALLOW;
  const deny = kind === "feed" ? MGMT_FEED_DENY : MGMT_CHAT_DENY;
  return [
    { id: GUILD, type: 0, allow: "0", deny: "1024" },
    ...audienceIds.map((id) => ({ id, type: 0, allow: String(allow), deny: String(deny) })),
    ...officeIds.map((id) => ({ id, type: 0, allow: String(MGMT_OFFICE_ALLOW), deny: "0" })),
  ];
}
/* order-insensitive comparison of two overwrite lists on (id, allow, deny) */
const sameOverwrites = (a, b) => JSON.stringify((a || []).map((o) => [o.id, String(BigInt(o.allow || "0")), String(BigInt(o.deny || "0"))]).sort())
                              === JSON.stringify((b || []).map((o) => [o.id, String(BigInt(o.allow || "0")), String(BigInt(o.deny || "0"))]).sort());
/* desired = ours + everything else that was there, minus the bits this kind denies its audience */
function mgmtDesired(chan, ours, kind) {
  const mine = new Set(ours.map((o) => o.id));
  const strip = kind === "feed" ? MGMT_FEED_DENY : MGMT_CHAT_DENY;
  const keep = (chan.permission_overwrites || []).filter((o) => !mine.has(o.id))
    .map((o) => ({ id: o.id, type: o.type, allow: String(BigInt(o.allow || "0") & ~strip), deny: String(o.deny || "0") }));
  return [...ours, ...keep];
}
/* find a channel by its stored id first (adopting a rename), then by name under the category */
function findMgmtChannel(guildChannels, storedId, name, catId, types) {
  if (storedId) {
    const byId = guildChannels.find((c) => c.id === storedId && types.includes(c.type));
    if (byId) return { ch: byId, via: "id" };
  }
  const byName = guildChannels.find((c) => c.name === name && c.parent_id === catId && types.includes(c.type));
  return byName ? { ch: byName, via: "name" } : { ch: null, via: null };
}
async function ensureMgmtCategory(guildChannels, roleId, sum) {
  const owner = roleId["owner"], gm = roleId["general manager"], agm = roleId["assistant general manager"];
  const office = ["commissioner", "staff"].map((n) => roleId[n]).filter(Boolean);
  if (!owner || !gm || !agm || office.length < 2) return; // roles not provisioned yet — try next run
  const audienceOf = { owners: [owner], mgmt: [owner, gm, agm] };
  const cfg = await sbCfgMany([MGMT_CAT_KEY, ...MGMT_ROOMS.map((r) => MGMT_CFG_KEY(r.slug))]);

  let cat = cfg[MGMT_CAT_KEY] ? guildChannels.find((c) => c.id === cfg[MGMT_CAT_KEY] && c.type === 4) : null;
  if (!cat) cat = layoutCat(guildChannels, "front-office");   /* v4.78: Front Office, which was Team Management */
  const catOurs = mgmtOverwrites("chat", audienceOf.mgmt, office);
  if (!cat) {
    cat = await dApi("POST", `/guilds/${GUILD}/channels`, { name: "Front Office", type: 4, permission_overwrites: catOurs });
    guildChannels.push(cat); sum.mgmtCatCreated = 1;
  } else {
    const want = mgmtDesired(cat, catOurs, "chat");
    if (!sameOverwrites(cat.permission_overwrites, want)) {
      try { await dApi("PATCH", `/channels/${cat.id}`, { permission_overwrites: want }); cat.permission_overwrites = want; sum.mgmtRoomsHealed = (sum.mgmtRoomsHealed || 0) + 1; }
      catch (e) { sum.errors.push({ mgmtCat: String(e.message || e) }); }
    }
  }
  if (cat && cat.id && cfg[MGMT_CAT_KEY] !== cat.id) await sbUpsertCfg(MGMT_CAT_KEY, cat.id).catch(cfgNotSaved(sum, MGMT_CAT_KEY));
  const catId = cat.id;

  async function ensure(spec) {
    const ours = mgmtOverwrites(spec.kind, audienceOf[spec.audience], office);
    const key = MGMT_CFG_KEY(spec.slug);
    /* a forum that had to fall back to a text room is still this room — accept either type. v5.10: an Announcement
       channel (type 5) is still a text room: #management-announcements was made an Announcement channel by hand, the
       sweep matched type 0 only, and on 2026-12-04 it built an empty second #management-announcements beside it */
    const types = spec.type === 15 ? [15, 0] : spec.type === 0 ? [0, 5] : [spec.type];
    let { ch, via } = findMgmtChannel(guildChannels, cfg[key], spec.name, catId, types);
    if (ch) {
      if (via === "id" && (ch.name !== spec.name || ch.parent_id !== catId)) sum.mgmtRoomsAdopted = (sum.mgmtRoomsAdopted || 0) + 1;
      const want = mgmtDesired(ch, ours, spec.kind);
      if (!sameOverwrites(ch.permission_overwrites, want)) {
        try { await dApi("PATCH", `/channels/${ch.id}`, { permission_overwrites: want }); ch.permission_overwrites = want; sum.mgmtRoomsHealed = (sum.mgmtRoomsHealed || 0) + 1; }
        catch (e) { sum.errors.push({ mgmtChan: spec.name, error: String(e.message || e) }); }
      }
      if (cfg[key] !== ch.id) await sbUpsertCfg(key, ch.id).catch(cfgNotSaved(sum, key));
      return ch;
    }
    const base = { name: spec.name, parent_id: catId, permission_overwrites: ours, topic: spec.topic };
    try {
      ch = await dApi("POST", `/guilds/${GUILD}/channels`, { ...base, type: spec.type });
    } catch (e) {
      // a forum (type 15) needs a Community server; fall back to a text room so the space still exists
      if (spec.type !== 15) { sum.errors.push({ mgmtChan: spec.name, error: String(e.message || e) }); return null; }
      try { ch = await dApi("POST", `/guilds/${GUILD}/channels`, { ...base, type: 0 }); sum.mgmtHelpFellBackToText = 1; }
      catch (e2) { sum.errors.push({ mgmtChan: spec.name, error: String(e2.message || e2) }); return null; }
    }
    if (!ch || !ch.id) return null;
    guildChannels.push(ch); sum.mgmtChansCreated = (sum.mgmtChansCreated || 0) + 1;
    await sbUpsertCfg(key, ch.id).catch(cfgNotSaved(sum, key));
    return ch;
  }
  for (const spec of MGMT_ROOMS) await ensure(spec);
  /* the "CGHL Moves" webhook is kept in #management-announcements by ensureLayout (HOOK_MOVES) */
}

/* The two FAQ forums (2026-09-17): where the league office posts the how-to guides — one thread
   per guide — and members ask under them. #management-faq sits in Team Management for the front
   office; #player-faq sits in General for every member (the sign-up guide is for people who are
   not rostered yet). Only the office opens posts; everyone who can see the forum may reply in a
   thread and react. Idempotent: creates what is missing and reconciles the overwrites every run,
   so a hand-edit that reopens posting to everyone self-corrects.

   A forum is identified by the id stored in app_config (discord_management_faq_channel_id /
   discord_player_faq_channel_id) FIRST: if that channel still exists and is a forum, it is the
   forum, whatever it has been renamed to. The name+parent lookup only serves a forum with no
   stored id, and creation happens only when neither finds one. The day this shipped, #management-faq
   was renamed by hand and the name-keyed version of this code created an empty duplicate beside
   the one holding the seeded guides.

   v5.04 (2026-12-02): the front office's forum is #front-office-faq. Commissioner: "put the management faq posts into
   its own front office faq forum in the front office category" (v5.02 had posted the Season 2 management guides in
   #front-office-help, the forum where clubs ask the office). It keeps the September forum's stored-id key, as
   #front-office-help keeps management_help. INCIDENT that day: #mgnt-faq (the September forum, its Season 1 guides
   archived in it) was deleted between 22:10 and 22:12 UTC, outside the reap (no reap record), and the next sweep, which
   still declared "management-faq", made an empty #management-faq in its place and stored its id. That forum is adopted
   by its stored id and renamed in place by the layout (shared/discord-layout.cjs); a dead stored id falls back to the
   forum's name OR a name it carried before, so a forum on its way to the new name is adopted, never duplicated. The
   topic and the tags are kept too: the tags are the Season 2 guides' (tools/guides/s2/<topic>/meta.json; the poster
   refuses a guide whose tag the forum lacks), and `retiredTags` are the September tags that sweep re-made, which no
   guide uses. A tag is added or retired by name, never the list replaced wholesale, so a tag on a post the office made
   by hand stays. */
const FAQ_VIEW = 1024n | 65536n;                                   /* VIEW + READ_HISTORY */
const FAQ_MEMBER_ALLOW = FAQ_VIEW | 64n | (1n << 38n);              /* + ADD_REACTIONS + SEND_IN_THREADS */
const FAQ_MEMBER_DENY = 2048n | (1n << 35n) | (1n << 36n);          /* no posts of their own (SEND, CREATE_*_THREADS) */
const FAQ_OFFICE_ALLOW = FAQ_VIEW | 2048n | 16384n | 32768n | 8192n | (1n << 34n) | (1n << 35n) | (1n << 36n) | (1n << 38n);
                                                                   /* + SEND + EMBED + ATTACH + MANAGE_MESSAGES + MANAGE_THREADS + every thread bit */
const FAQ_CFG_KEY = (name) => "discord_" + name.replace(/-/g, "_") + "_channel_id";
async function ensureFaqForums(guildChannels, roleId, sum) {
  const office = ["commissioner", "staff"].map((n) => roleId[n]).filter(Boolean);
  const front = ["owner", "general manager", "assistant general manager"].map((n) => roleId[n]).filter(Boolean);
  if (office.length < 2 || front.length < 3) return;             /* roles not provisioned yet — next run */
  const cat = (name) => (guildChannels || []).find((c) => c.type === 4 && (c.name || "").toLowerCase() === name);
  const mgmtCat = layoutCat(guildChannels, "front-office"), genCat = layoutCat(guildChannels, "general");   /* v4.78 */
  const overwrites = (everyoneAllow, everyoneDeny, memberRoles) => [
    { id: GUILD, type: 0, allow: String(everyoneAllow), deny: String(everyoneDeny) },
    ...memberRoles.map((id) => ({ id, type: 0, allow: String(FAQ_MEMBER_ALLOW), deny: String(FAQ_MEMBER_DENY) })),
    ...office.map((id) => ({ id, type: 0, allow: String(FAQ_OFFICE_ALLOW), deny: "0" })),
  ];
  const FORUMS = [
    /* v5.04: the front office's guides, hidden from everyone but the front office seats and the office (Front Office's
       privacy), posted and replied in exactly as #player-faq is */
    { name: "front-office-faq", key: "discord_management_faq_channel_id", old: ["management-faq", "mgnt-faq"], parent: mgmtCat,
      ow: overwrites(0n, 1024n, front),
      topic: "How-to guides for club front offices: your front office, draft night, game night, waivers and trades, pool requests and bidding, and the banned X-Factors and builds. One post per guide, kept current by the league office. Ask under the guide it belongs to. For anything else, use #front-office-help.",
      tags: [{ name: "Front office" }, { name: "Draft" }, { name: "Game night" }, { name: "Trades and waivers" }, { name: "Bidding" }, { name: "Rules" }],
      retiredTags: ["Lineups", "Trades", "Waivers"] },
    { name: "player-faq", parent: genCat, ow: overwrites(FAQ_MEMBER_ALLOW, FAQ_MEMBER_DENY, []),
      /* v6.03: names the four player guides as they are (tools/guides/s2: sign-up, your game week, the training camp pool,
         loadout bans). It said "availability, the banned-ability list", the September set. The sweep re-applies this topic. */
      topic: "How-to guides for every player: signing up, your game week, the training camp pool and loadout bans. One post per guide, kept current by the league office. Ask under the guide it belongs to.",
      tags: [{ name: "Getting started" }, { name: "Game week" }, { name: "Training camp" }, { name: "Rules" }] },   /* v5.04: the Season 2 guides' */
  ];
  const keyOf = (f) => f.key || FAQ_CFG_KEY(f.name);
  const cfg = await sbCfgMany(FORUMS.map(keyOf));
  for (const f of FORUMS) {
    const key = keyOf(f);
    /* by stored id first — a forum, wherever it sits and whatever it is called now */
    let ch = cfg[key] ? (guildChannels || []).find((c) => c.id === cfg[key] && c.type === 15) : null;
    if (ch && (ch.name !== f.name || (f.parent && ch.parent_id !== f.parent.id))) sum.faqForumsAdopted = (sum.faqForumsAdopted || 0) + 1;
    if (!ch) {
      if (!f.parent) continue;
      const names = [f.name, ...(f.old || [])];
      ch = (guildChannels || []).find((c) => names.includes(c.name) && c.parent_id === f.parent.id && c.type === 15);
    }
    try {
      if (!ch) {
        ch = await dApi("POST", `/guilds/${GUILD}/channels`, { name: f.name, type: 15, parent_id: f.parent.id, topic: f.topic,
          permission_overwrites: f.ow, available_tags: f.tags, default_sort_order: 0 });
        guildChannels.push(ch); sum.faqForumsCreated = (sum.faqForumsCreated || 0) + 1;
      } else {
        /* v5.04: the overwrites, the topic and the declared tags, in one write and only when one of them is off. When a
           tag is added or retired, the declared tags come first in their order (an existing one keeps its id, so its
           posts keep it), then every other tag the forum carries */
        const patch = {};
        if (!sameOverwrites(ch.permission_overwrites, f.ow)) patch.permission_overwrites = f.ow;
        if ((ch.topic || "") !== f.topic) patch.topic = f.topic;
        const have = ch.available_tags || [];
        const retire = have.filter((t) => (f.retiredTags || []).includes(t.name));
        if (retire.length || f.tags.some((t) => !have.some((h) => h.name === t.name))) {
          patch.available_tags = [...f.tags.map((t) => have.find((h) => h.name === t.name) || t),
            ...have.filter((h) => !retire.includes(h) && !f.tags.some((t) => t.name === h.name))];
        }
        if (Object.keys(patch).length) {
          await dApi("PATCH", `/channels/${ch.id}`, patch);
          Object.assign(ch, patch); sum.faqForumsHealed = (sum.faqForumsHealed || 0) + 1;
        }
      }
      if (ch && ch.id && cfg[key] !== ch.id) await sbUpsertCfg(key, ch.id).catch(cfgNotSaved(sum, key));
    } catch (e) { sum.errors.push({ faqForum: f.name, error: String(e.message || e) }); }
  }
}

// Club rooms and roles are created once and then left alone, which meant a club that rebranded or
// relocated kept its old Discord identity forever — the site said Canucks, Discord still said
// Senators. Reconcile the name, colour and topic against the DB every run, PATCHing in place so the
// role keeps its id, position and members and the channel keeps its history. Rename only: nothing
// here creates or deletes.
async function syncClubIdentity(guildChannels, guildRoles, teams, sum) {
  const snapshot = [];
  /* One gradient probe per sweep: if Discord refuses the first colors PATCH because the guild
     lacks ENHANCED_ROLE_COLORS (a boost-gated feature), every later club skips straight to flat
     color this sweep instead of burning nine more doomed API calls every two minutes. The flag
     resets next sweep, so the moment the server is boosted the gradients apply themselves. */
  let gradientBlocked = false;
  for (const t of teams) {
    if (!t.name) continue;
    const wantRole = t.name;
    const wantChan = slug(t.name);
    const wantColor = /^#?[0-9a-f]{6}$/i.test(t.color || "") ? parseInt(String(t.color).replace("#", ""), 16) : 0;
    /* null = no secondary on file; 0 is a legitimate value (pure black), so the sentinel must
       not be falsy-conflated with it */
    const wantColor2 = /^#?[0-9a-f]{6}$/i.test(t.color2 || "") ? parseInt(String(t.color2).replace("#", ""), 16) : null;

    if (t.discord_role_id) {
      const role = guildRoles.find((r) => r.id === t.discord_role_id);
      if (role && !role.managed) {
        const patch = {};
        if (role.name !== wantRole) patch.name = wantRole;
        /* Both club colors on file -> a two-color gradient role (Discord's enhanced role styles).
           The `colors` object supersedes the flat `color`; primary_color doubles as the fallback
           everywhere gradients don't render. Requires the ENHANCED_ROLE_COLORS guild feature
           (server boosts) — if Discord refuses, fall back to the flat primary and record why,
           rather than erroring the whole sweep. */
        const curColors = role.colors || {};
        const cur1 = curColors.primary_color != null ? curColors.primary_color : role.color;
        const curSecondary = curColors.secondary_color != null ? curColors.secondary_color : null;
        if (wantColor && wantColor2 != null && !gradientBlocked) {
          if (cur1 !== wantColor || curSecondary !== wantColor2) {
            patch.colors = { primary_color: wantColor, secondary_color: wantColor2 };
          }
        } else if (wantColor) {
          /* no secondary wanted: clear a stale gradient if one is showing, else fix flat drift */
          if (wantColor2 == null && curSecondary != null && !gradientBlocked) {
            patch.colors = { primary_color: wantColor, secondary_color: null };
          } else if (role.color !== wantColor) patch.color = wantColor;
        }
        if (Object.keys(patch).length) {
          try {
            await dApi("PATCH", `/guilds/${GUILD}/roles/${role.id}`, patch);
            if (patch.colors) { role.colors = patch.colors; role.color = patch.colors.primary_color; sum.roleGradients = (sum.roleGradients || 0) + 1; }
            Object.assign(role, patch.colors ? { name: patch.name || role.name } : patch);
            sum.clubRolesRenamed = (sum.clubRolesRenamed || 0) + 1;
          } catch (e) {
            const msg = String(e.message || e);
            /* Only a 400 means "this guild can't do gradients" — a 5xx or a network blip is
               transient, must NOT set the blocked flag, and simply retries next sweep. */
            if (patch.colors && / -> 400\b/.test(msg)) {
              gradientBlocked = true;
              sum.roleGradientUnsupported = msg.slice(0, 100);
              const flat = {};
              if (patch.name) flat.name = patch.name;
              if (role.color !== wantColor) flat.color = wantColor;
              if (Object.keys(flat).length) {
                try {
                  await dApi("PATCH", `/guilds/${GUILD}/roles/${role.id}`, flat);
                  Object.assign(role, flat);
                  sum.clubRolesRenamed = (sum.clubRolesRenamed || 0) + 1;
                } catch (e2) { sum.errors.push({ clubRole: t.code, error: String(e2.message || e2) }); }
              }
            } else sum.errors.push({ clubRole: t.code, error: msg });
          }
        }
      }
    }
    if (t.discord_channel_id) {
      const chan = guildChannels.find((c) => c.id === t.discord_channel_id);
      if (chan) {
        const wantTopic = `Private room for the ${t.name}: roster, lineups, and team talk. Visible only to the club and staff.`;
        const patch = {};
        if (chan.name !== wantChan) patch.name = wantChan;
        if ((chan.topic || "") !== wantTopic) patch.topic = wantTopic;
        if (Object.keys(patch).length) {
          try {
            await dApi("PATCH", `/channels/${chan.id}`, patch);
            Object.assign(chan, patch);
            sum.clubRoomsRenamed = (sum.clubRoomsRenamed || 0) + 1;
          } catch (e) { sum.errors.push({ clubRoom: t.code, error: String(e.message || e) }); }
        }
      }
    }
    snapshot.push(`${t.code}=${wantRole}/#${wantChan}`);
  }
  // the ?diag= endpoints are unreachable on a scheduled function, so leave the mapping readable
  try { await sbUpsertCfg("discord_club_identity", JSON.stringify(snapshot)); } catch (e) { /* observability only */ }
}

// Role icons — the club crest on the club role, the referee jersey on Staff, the server icon on
// Commissioner.
//
// Needs Boost Level 2; without it Discord rejects the PATCH, so the guild's feature list is checked
// first and the run records WHY it skipped rather than failing silently. If the boosts lapse the
// icons stay on the roles Discord-side and this simply stops reconciling them.
//
// Every mark is now fetched at run time from its own source of truth: a club's from the logo on the
// site, Commissioner's from the guild icon, Staff's from the one fixed PNG in the repo. Nothing is
// pre-rendered, so "the shipped image no longer matches the site" is not a state that can exist.
//
// Idempotent by source: an applied-map of roleId -> source is compared each run, and a role is only
// fetched and PATCHed when its source actually changes. A normal tick does no image work at all.
/* A club's role icon, rendered LIVE from the logo the club uploaded on the site.

   The old pipeline shipped hand-rendered PNGs in assets/role-icons/ keyed by a manifest, because
   the site stores logos as WebP and Discord refuses WebP — decoding it inside the function would
   have meant a native image dependency. That made every new club and every re-brand a manual
   commit, and Montreal sat without an icon for days as a result.

   Supabase's own image transformer removes the problem: request the object through
   /storage/v1/render/image/... and it returns image/png, resized, with no dependency at all.
   So the logo a commissioner uploads becomes the Discord role icon on the next sweep.
   v5.64: the club stickers come through here too, at 320 px and under the sticker cap (px, maxBytes); `buf` is the image
   itself, which a sticker upload sends as a file. */
async function fetchClubLogoPng(logoUrl, px = 128, maxBytes = 240 * 1024) {
  if (!logoUrl) return null;
  /* /object/public/<bucket>/<path>  ->  /render/image/public/<bucket>/<path> */
  let url = logoUrl.includes("/storage/v1/object/public/")
    ? logoUrl.replace("/storage/v1/object/public/", "/storage/v1/render/image/public/") +
      (logoUrl.includes("?") ? "&" : "?") + `width=${px}&height=${px}&resize=contain`
    : logoUrl;
  const r = await fetch(url, { signal: deadline(SB_TIMEOUT_MS) });
  if (!r.ok) throw new Error(`logo ${r.status}`);
  const ct = (r.headers.get("content-type") || "").toLowerCase();
  /* Discord accepts png/jpeg/gif only. The transformer answers png; a non-Supabase URL might not,
     and silently PATCHing a WebP would fail per-role every sweep forever. */
  if (!/^image\/(png|jpe?g|gif)/.test(ct)) throw new Error(`logo is ${ct || "unknown"}, not png/jpeg/gif`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > maxBytes) throw new Error(`logo is ${Math.round(buf.length/1024)}KB, over Discord's limit`);
  return { data: `data:${ct.split(";")[0]};base64,${buf.toString("base64")}`, buf };
}

/* Fixed artwork shipped with the repo — Staff's referee jersey, and only that. Clubs used to come
   from here too, keyed by a manifest that recorded which logo_url each PNG had been rendered from;
   they now render live, and the manifest is gone with them. It was worse than redundant: the version
   marker lived in two places (the `local:` string below and the manifest entry), so following the
   manifest's own instruction to "bump the version to force a re-apply" made the two disagree and
   parked the icon in `stale-render` permanently. The marker is a single string in this file now. */
function readRoleIcon(code) {
  /* v4.06: the Supabase build carries the artwork inside the bundle (edge/discord-sync.entry.mjs sets this map), because
     an Edge Function has no repo files on disk to read. Netlify and local runs still read the file below. */
  const packed = globalThis.__CGHL_ROLE_ICONS && globalThis.__CGHL_ROLE_ICONS[code];
  if (packed) return { data: packed };
  let roots = [];
  try {
    roots = [process.env.LAMBDA_TASK_ROOT, process.cwd(), HERE, HERE && path.join(HERE, ".."),
             HERE && path.join(HERE, "..", ".."), HERE && path.join(HERE, "..", "..", "..")].filter(Boolean);
  } catch (e) { return null; }
  for (const r of roots) {
    /* assets/, not netlify/functions/: Netlify treats every subdirectory of the functions dir as a
       function candidate, so bundled assets have to sit outside it. */
    for (const rel of [["assets", "role-icons"], ["role-icons"]]) {
      try {
        const img = path.join(r, ...rel, `${code}.png`);
        if (!fs.existsSync(img)) continue;
        return { data: "data:image/png;base64," + fs.readFileSync(img).toString("base64") };
      } catch (e) { /* try the next candidate root */ }
    }
  }
  return null;
}

/* The guild icon straight off Discord's CDN, already PNG. size=128 keeps it well inside the 256KB
   role-icon limit without any resampling on our side. */
async function fetchGuildIconPng(hash) {
  if (!hash) return null;
  try {
    const r = await rfetch(`https://cdn.discordapp.com/icons/${GUILD}/${hash}.png?size=128`,
      { headers: { "User-Agent": UA } }, 3, DISCORD_TIMEOUT_MS);
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > 240 * 1024) return null;
    return { data: "data:image/png;base64," + buf.toString("base64") };
  } catch (e) { return null; }
}

async function syncRoleIcons(guildRoles, teams, roleId, sum) {
  const guild = await dApi("GET", `/guilds/${GUILD}`);
  const features = (guild && guild.features) || [];
  /* answers "do we even have a screening gate?" from the horse's mouth, and the true member count
     with it — the client sidebar rounds, this does not */
  sum.gate = features.includes("MEMBER_VERIFICATION_GATE_ENABLED");
  sum.guildMemberCount = guild && guild.approximate_member_count;
  if (!features.includes("ROLE_ICONS")) {
    await sbUpsertCfg("discord_role_icons", JSON.stringify({
      at: new Date().toISOString(), skipped: "guild lacks ROLE_ICONS (needs Boost Level 2)" }));
    return;
  }

  const want = {};                                  // roleId -> { code, src }
  for (const t of teams) {
    if (t.discord_role_id && t.logo_url) want[t.discord_role_id] = { code: t.code, src: t.logo_url };
  }
  /* Staff wears the referee jersey — fixed artwork in the repo rather than anything from the DB, so
     its "source" is a version marker. Bump this string to force a re-apply; it is the only copy. */
  const staffId = roleId["staff"];
  if (staffId) want[staffId] = { code: "STAFF", src: "local:referee-jersey-v2" };

  /* Commissioner wears the server's own icon. Taken live from the guild rather than shipped:
     Discord's CDN already serves it as PNG, so there is nothing to pre-render and nothing to keep
     in sync — change the server icon and this follows on the next tick. */
  const commishId = roleId["commissioner"];
  const guildIcon = guild && guild.icon;
  if (commishId && guildIcon) want[commishId] = { code: "GUILD", src: `guild-icon:${guildIcon}` };

  let applied = {};
  try {
    const rows = await sbGet("app_config?key=eq.discord_role_icons_applied&select=value");
    if (rows && rows[0] && rows[0].value) applied = JSON.parse(rows[0].value);
  } catch (e) { /* first run, or unreadable — treat as nothing applied */ }

  const snap = [];
  const todo = Object.keys(want).filter((rid) => applied[rid] !== want[rid].src);

  /* The bot's own avatar, matched to the server icon. PATCH /users/@me is rate-limited far harder
     than role edits (a couple of changes an hour), so this is gated on the icon hash and runs at
     most once per change — never on a normal tick. A failure here is recorded and dropped: the
     avatar is cosmetic and must not cost the sync its role work.

     This is deliberately ABOVE the `todo` early return. It used to sit at the end of the function,
     which made a failed avatar PATCH permanent: the failure leaves `applied.__botAvatar` unset but
     the run still persists `applied`, so the next sweep finds `todo` empty, returns before ever
     reaching the retry, and the bot keeps the wrong avatar until some unrelated icon changes. The
     hash gate below is the intended "at most once per change" guard; `todo` was never meant to be a
     second one. */
  let avatarChanged = false;
  if (guildIcon && applied.__botAvatar !== guildIcon) {
    const av = await fetchGuildIconPng(guildIcon);
    if (av) {
      try {
        await dApi("PATCH", "/users/@me", { avatar: av.data });
        applied.__botAvatar = guildIcon;
        avatarChanged = true;
        snap.push("BOT=ok");
      } catch (e) {
        snap.push("BOT=error");
        sum.errors.push({ botAvatar: String(e.message || e) });
      }
    }
  }

  /* nothing changed anywhere: read no files, call nothing. `avatarChanged` keeps a successful
     avatar-only run from returning before its result is written down. */
  if (!todo.length && !avatarChanged) return;

  /* One-shot diagnostic for the single remaining bundled file. If STAFF.png cannot be found, record
     WHERE the function actually looked and what is there, rather than reporting "no-image" forever
     with no way to tell whether the included_files glob, the path or the deploy is at fault. */
  if (todo.length && !readRoleIcon("STAFF")) {
    const probe = [];
    let roots = [];
    try {
      roots = [process.env.LAMBDA_TASK_ROOT, process.cwd(), HERE,
               HERE && path.join(HERE, ".."), HERE && path.join(HERE, "..", "..")].filter(Boolean);
    } catch (e) { probe.push({ roots: String(e.message || e) }); }
    for (const r of roots) {
      let listing = "unreadable";
      try { listing = fs.readdirSync(r).slice(0, 14).join(","); } catch (e) { listing = String(e.code || e); }
      probe.push({ root: r, entries: listing,
                   hasAssets: (() => { try { return fs.existsSync(path.join(r, "assets")); } catch (e) { return "?"; } })() });
    }
    try { await sbUpsertCfg("discord_role_icons_probe", JSON.stringify(probe).slice(0, 3000)); } catch (e) { /* observability */ }
  }
  for (const rid of todo) {
    const w = want[rid];
    const role = guildRoles.find((r) => r.id === rid);
    if (!role || role.managed) { snap.push(`${w.code}=no-role`); continue; }
    let img;
    try {
      if (w.code === "GUILD") {
        img = await fetchGuildIconPng(guildIcon);
      } else if (w.src && /^https?:/.test(w.src)) {
        /* a club: render straight from the uploaded logo, so a new or re-branded club needs no
           commit. `applied[rid]` is keyed on the logo URL, so this re-applies exactly when the
           club changes its logo and never otherwise. */
        img = await fetchClubLogoPng(w.src);
      } else {
        img = readRoleIcon(w.code);                // STAFF: fixed artwork shipped with the repo
      }
    } catch (e) {
      snap.push(`${w.code}=logo-error`);
      sum.errors.push({ roleIcon: w.code, error: String(e.message || e) });
      continue;
    }
    if (!img) { snap.push(`${w.code}=no-image`); continue; }
    try {
      await dApi("PATCH", `/guilds/${GUILD}/roles/${rid}`, { icon: img.data });
      applied[rid] = w.src;
      sum.roleIcons = (sum.roleIcons || 0) + 1;
      snap.push(`${w.code}=ok`);
    } catch (e) {
      snap.push(`${w.code}=error`);
      sum.errors.push({ roleIcon: w.code, error: String(e.message || e) });
    }
  }
  try { await sbUpsertCfg("discord_role_icons_applied", JSON.stringify(applied)); } catch (e) { /* retried next run */ }
  try { await sbUpsertCfg("discord_role_icons", JSON.stringify({ at: new Date().toISOString(), result: snap })); } catch (e) { /* observability only */ }
}

/* ---- v5.64: club stickers, one for each club of the season in play, made from its logo on the site ------------------
   Commissioner, 2026-12-16: "update the discord server's sticker lineup of all the teams using the teams' logos from the
   website. Remove all the currently un used teams from the sticker options." The club stickers were made by hand on
   2026-08-04 (the ten Season 1 clubs, uploaded from the bot server with its token) and nothing kept them in step with the
   clubs after that. A club's sticker now follows the club the way its role and room do: the sweep makes one for every club
   of the season in play that has none, from its logo through Supabase's transformer (the role icon's path, fetchClubLogoPng)
   padded onto an exact 320 x 320 square, and keeps the sticker's name, full name and search words in step with the club.
   It never deletes a sticker. A club out of the season keeps its sticker until the commissioner names it for discord_reap
   ("stickers", reapStickers), and a club whose logo changed is reported as stale-logo for the same door: Discord cannot
   change a sticker's image, so the old one is reaped and the next sweep makes the new one.
   Identity: the sticker id the sweep made or adopted, kept per club in app_config discord_club_stickers (with the logo it
   was made from). A club with no record adopts a sticker that carries its name (the August set named them "bruins",
   "mammoth"), and the name, full name and search words are written once per change of the club, so a hand edit on Discord
   is left alone. */
// shortcut: an adopted sticker is taken to show the club's current logo (true of the August set's Bruins and Mammoth, made from the same files), revisit if a hand-made club sticker ever predates its club's logo
const STICKER_PX = 320;                    /* Discord: a sticker is exactly 320 x 320 */
const STICKER_MAX_BYTES = 512 * 1024;      /* Discord: 512 KiB a sticker */
const STICKER_SLOTS = [5, 15, 30, 60];     /* Discord: sticker slots by Server Boost level (premium_tier 0 to 3) */
const STICKERS_PER_RUN = 2;                /* each is a logo render and an upload; two a sweep keeps the run short */
const CLUB_STICKERS_KEY = "discord_club_stickers";
const stickerKey = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
/* the sticker as members see it: the club's name, its full name, and search words in the August set's form */
function clubStickerFields(t) {
  return { name: String(t.name || "").slice(0, 30), description: [t.city, t.name].filter(Boolean).join(" ").slice(0, 100),
    tags: ["hockey", stickerKey(t.name), t.code, stickerKey(t.city)].filter(Boolean).join(",").slice(0, 200) };
}

/* A logo set in the middle of a transparent square, so a wide or tall crest becomes a 320 x 320 sticker without being
   stretched or cut. The transformer fits a logo inside the box (resize=contain) and never pads it, and the site's logos are
   rarely square (2026-12-16: Avalanche 320 x 265, Kraken 257 x 320, Mammoth 320 x 237). No image library is bundled, so
   this is the PNG format by hand: read the transformer's 8-bit RGBA pixels, undo each row's filter, set the rows in an empty
   square and write it back unfiltered. Any other kind of PNG is refused by name rather than uploaded wrong. */
const PNG_SIG = "89504e470d0a1a0a";
const CRC_TABLE = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
function crc32(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, "latin1"); data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
/* zlib through the web streams Node and Supabase's runtime both carry, so the Edge bundle needs nothing more */
async function zlibPass(buf, Stream) {
  return Buffer.from(await new Response(new Blob([buf]).stream().pipeThrough(new Stream("deflate"))).arrayBuffer());
}
async function padPngSquare(png, side = STICKER_PX) {
  if (!Buffer.isBuffer(png) || png.subarray(0, 8).toString("hex") !== PNG_SIG) throw new Error("logo is not a PNG");
  let w = 0, h = 0, depth = 0, ctype = 0, interlace = 0;
  const idat = [];
  for (let p = 8; p + 8 <= png.length; ) {
    const len = png.readUInt32BE(p), type = png.toString("latin1", p + 4, p + 8);
    if (type === "IHDR") { w = png.readUInt32BE(p + 8); h = png.readUInt32BE(p + 12); depth = png[p + 16]; ctype = png[p + 17]; interlace = png[p + 20]; }
    else if (type === "IDAT") idat.push(png.subarray(p + 8, p + 8 + len));
    else if (type === "IEND") break;
    p += 12 + len;
  }
  if (depth !== 8 || ctype !== 6 || interlace !== 0) throw new Error(`logo PNG is depth ${depth}, color type ${ctype}, interlace ${interlace}: only 8-bit RGBA is padded`);
  if (!w || !h || w > side || h > side) throw new Error(`logo is ${w}x${h}, not inside ${side}x${side}`);
  if (w === side && h === side) return png;
  const bpp = 4, stride = w * bpp, raw = await zlibPass(Buffer.concat(idat), DecompressionStream);
  if (raw.length !== (stride + 1) * h) throw new Error(`logo PNG holds ${raw.length} bytes of pixels, not ${(stride + 1) * h}`);
  const row = side * bpp + 1, out = Buffer.alloc(row * side);   /* every row filter 0, every pixel transparent */
  const ox = Math.floor((side - w) / 2) * bpp, oy = Math.floor((side - h) / 2);
  let prev = Buffer.alloc(stride), cur = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const at = y * (stride + 1), f = raw[at];
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let pred;
      if (f === 0) pred = 0; else if (f === 1) pred = a; else if (f === 2) pred = b; else if (f === 3) pred = (a + b) >> 1;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      else throw new Error(`logo PNG row ${y} has filter ${f}`);
      cur[x] = (raw[at + 1 + x] + pred) & 255;
    }
    cur.copy(out, (oy + y) * row + 1 + ox);
    [prev, cur] = [cur, prev];
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(side, 0); ihdr.writeUInt32BE(side, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from(PNG_SIG, "hex"), pngChunk("IHDR", ihdr), pngChunk("IDAT", await zlibPass(out, CompressionStream)), pngChunk("IEND", Buffer.alloc(0))]);
}

/* the server's stickers: GET /guilds/{id} carries them, and the list endpoint answers if it ever does not */
async function guildStickers(guild) {
  const list = Array.isArray(guild && guild.stickers) ? guild.stickers : await dApi("GET", `/guilds/${GUILD}/stickers`);
  if (!Array.isArray(list)) throw new Error("Discord sent no sticker list");
  return list;
}

async function syncClubStickers(teams, sum) {
  if (!teams.length) return;   /* no clubs read this run: the sweep has already reported the failed read (inputsErr) */
  const guild = await dApi("GET", `/guilds/${GUILD}`);
  if (!guild || guild.__notfound) throw new Error("guild not found");
  const have = await guildStickers(guild);
  const stored = ((await sbGet(`app_config?key=eq.${CLUB_STICKERS_KEY}&select=value`))[0] || {}).value;
  const prev = stored ? JSON.parse(stored) : {};
  const applied = { ...(prev.applied || {}) };   /* team id -> { id: sticker, src: the logo it shows, fields: what was written } */
  const slots = STICKER_SLOTS[guild.premium_tier] || STICKER_SLOTS[0];
  const clubs = {};
  let used = have.length, made = 0;
  for (const t of teams) {
    if (!t.logo_url) { clubs[t.code] = "no-logo"; continue; }
    const want = clubStickerFields(t), wantKey = JSON.stringify(want);
    let rec = applied[t.id];
    let s = rec && have.find((x) => x.id === rec.id);
    if (!s) {
      s = have.find((x) => stickerKey(x.name) === stickerKey(t.name));
      if (s) applied[t.id] = rec = { id: s.id, src: t.logo_url };   /* adopted (the shortcut above) */
    }
    if (s) {
      /* the logo changed since: reported, never replaced here (the old sticker goes through discord_reap first) */
      if (rec.src !== t.logo_url) { clubs[t.code] = "stale-logo"; continue; }
      if (rec.fields === wantKey) { clubs[t.code] = "ok"; continue; }
      try {
        await dApi("PATCH", `/guilds/${GUILD}/stickers/${s.id}`, want);
        applied[t.id] = { ...rec, fields: wantKey };
        clubs[t.code] = "renamed";
        sum.clubStickersRenamed = (sum.clubStickersRenamed || 0) + 1;
      } catch (e) { clubs[t.code] = "error"; sum.errors.push({ clubSticker: t.code, error: String(e.message || e) }); }
      continue;
    }
    if (used >= slots) { clubs[t.code] = "no-slot"; continue; }
    if (made >= STICKERS_PER_RUN) { clubs[t.code] = "next-run"; continue; }
    try {
      const png = await padPngSquare((await fetchClubLogoPng(t.logo_url, STICKER_PX, STICKER_MAX_BYTES)).buf);
      if (png.length > STICKER_MAX_BYTES) throw new Error(`sticker is ${Math.round(png.length / 1024)}KB, over Discord's 512KB`);
      const form = new FormData();
      form.append("name", want.name);
      form.append("description", want.description);
      form.append("tags", want.tags);
      form.append("file", new Blob([png], { type: "image/png" }), `${stickerKey(t.code)}.png`);
      const got = await dApi("POST", `/guilds/${GUILD}/stickers`, form);
      if (!got || !got.id) throw new Error("Discord answered the upload with no sticker");
      applied[t.id] = { id: got.id, src: t.logo_url, fields: wantKey };
      used++; made++;
      clubs[t.code] = "made";
    } catch (e) {
      clubs[t.code] = "error";
      sum.errors.push({ clubSticker: t.code, error: String(e.message || e) });
    }
  }
  if (made) sum.clubStickersMade = made;
  /* written only when something changed, so a quiet sweep writes nothing; a checked write (sbUpsertCfg reads no status),
     though a lost one heals itself: the next sweep adopts each sticker it made by name */
  const next = { applied, clubs };
  if (JSON.stringify({ applied: prev.applied || {}, clubs: prev.clubs || {} }) !== JSON.stringify(next)) {
    const at = new Date().toISOString();
    await sbPost("app_config", { key: CLUB_STICKERS_KEY, value: JSON.stringify({ at, ...next }), updated_at: at }, "resolution=merge-duplicates,return=minimal");
  }
}

/* ---- v4.78: the server's layout (shared/discord-layout.cjs) -------------------------------------------------------
   Commissioner, 2026-12-01, after eleven versions of a mockup: "push this new layout to the real discord server including
   the onboarding layout." The layout is declared once in shared/discord-layout.cjs; this is the code that puts it in
   place and keeps it there: categories renamed and ordered, rooms renamed and moved by the names they carry now or
   carried before, the merged feeds' webhooks moved into the rooms they now post in, and Discord's Community settings.
   It never deletes: the rooms the layout drops go through discord_reap with ids the commissioner approved. */

/* a category of the layout by key, under its name or a name it used to carry: the one lookup every function here uses,
   so a category renamed in the layout is followed everywhere at once (Team Rooms is Clubs, Pickup Lobbies is Drop In
   Games, Team Management is Front Office, Games is League) */
function layoutCat(chans, key) {
  const spec = CATEGORY_LAYOUT.find((c) => c.key === key) || RETIRED_CATEGORIES.find((c) => c.key === key);
  if (!spec) throw new Error(`no layout category "${key}"`);
  const want = spec.name.toLowerCase(), names = [want, ...(spec.old || []).map((n) => n.toLowerCase())];
  const found = (chans || []).filter((c) => c.type === 4 && names.includes((c.name || "").toLowerCase()));
  return found.find((c) => (c.name || "").toLowerCase() === want) || found[0] || null;
}
const layoutTypes = (spec) => (spec.type === 2 ? [2] : spec.type === 15 ? [15] : [0, 5]);
/* a declared room inside its own category or the categories it may still sit in (`from`), never by name across the
   whole server: the Season 1 staff #draft-room shares its name with the public one */
function findLayoutChannel(chans, spec, scopeIds) {
  const types = layoutTypes(spec);
  const inScope = (chans || []).filter((c) => types.includes(c.type) && scopeIds.has(c.parent_id));
  return inScope.find((c) => c.name === spec.name) || inScope.find((c) => (spec.old || []).includes(c.name)) || null;
}
/* an open forum: every member reads, opens a post, replies in one and reacts (VIEW, READ_HISTORY, SEND, ADD_REACTIONS,
   SEND_MESSAGES_IN_THREADS; the last is set here because the sweep takes the thread bits off @everyone itself) */
const OPEN_EVERYONE_ALLOW = 1024n | 65536n | 2048n | 64n | (1n << 38n);
async function keepOpen(ch, sum) {
  const ow = ch.permission_overwrites || [];
  const e = ow.find((o) => o.id === GUILD);
  if (e && BigInt(e.allow || "0") === OPEN_EVERYONE_ALLOW && BigInt(e.deny || "0") === 0n) return;
  await dApi("PUT", `/channels/${ch.id}/permissions/${GUILD}`, { type: 0, allow: String(OPEN_EVERYONE_ALLOW), deny: "0" });
  ch.permission_overwrites = [...ow.filter((o) => o.id !== GUILD), { id: GUILD, type: 0, allow: String(OPEN_EVERYONE_ALLOW), deny: "0" }];
  sum.layoutOpened = (sum.layoutOpened || 0) + 1;
}
/* a private read-only feed: hidden from @everyone, the readers read, the posters post (#software-updates: the changelog
   is written for staff, and the commissioners may post a correction). Other overwrites stay as they are. */
const FEED_READER_ALLOW = 1024n | 65536n, FEED_READER_DENY = 2048n | (1n << 35n) | (1n << 36n) | (1n << 38n);
const FEED_POSTER_ALLOW = 1024n | 65536n | 2048n | 16384n | 32768n;
async function keepPrivateFeed(ch, feed, roleId, sum) {
  const readers = feed.readers.map((n) => roleId[n]), posters = feed.posters.map((n) => roleId[n]);
  if (readers.some((r) => !r) || posters.some((r) => !r)) throw new Error(`#${ch.name}: a role it is for did not resolve`);
  const ours = [
    { id: GUILD, type: 0, allow: "0", deny: "1024" },
    ...posters.map((id) => ({ id, type: 0, allow: String(FEED_POSTER_ALLOW), deny: "0" })),
    ...readers.map((id) => ({ id, type: 0, allow: String(FEED_READER_ALLOW), deny: String(FEED_READER_DENY) })),
  ];
  const mine = new Set(ours.map((o) => o.id));
  const want = [...ours, ...(ch.permission_overwrites || []).filter((o) => !mine.has(o.id))];
  if (sameOverwrites(ch.permission_overwrites, want)) return;
  await dApi("PATCH", `/channels/${ch.id}`, { permission_overwrites: want });
  ch.permission_overwrites = want;
  sum.layoutFeedsLocked = (sum.layoutFeedsLocked || 0) + 1;
}
/* a feed's webhook kept in the room the feed now posts in: MOVED there, so its id and address stay the same and nothing
   that holds the address changes. A webhook on file that is gone is an error naming the feed, never a silent skip and
   never a guess (the feed would otherwise fall back to discord_default_webhook and post into #announcements). */
async function keepHookIn(cfgKey, target, url, sum) {
  const m = /\/webhooks\/(\d+)\//.exec(url || "");
  if (!m) throw new Error(`${cfgKey} holds no webhook`);
  const hook = await dApi("GET", `/webhooks/${m[1]}`);
  if (!hook || hook.__notfound || !hook.id) throw new Error(`${cfgKey}: the webhook on file is gone, so this feed has no room`);
  if (hook.channel_id === target.id) return;
  const moved = await dApi("PATCH", `/webhooks/${hook.id}`, { channel_id: target.id });
  if (!moved || moved.channel_id !== target.id) throw new Error(`${cfgKey}: the move to #${target.name} did not take`);
  sum.hooksMoved = (sum.hooksMoved || 0) + 1;
}
/* by position, then by id (a snowflake: the shorter is older, then text order), as Discord lists them */
const byPosition = (a, b) => ((a.position || 0) - (b.position || 0)) || (String(a.id).length - String(b.id).length) || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
async function ensureLayout(guildChannels, roleId, sum) {
  /* 1. the categories, renamed in place (keeping id, permissions and rooms), made only when missing */
  const cats = {};
  for (const spec of CATEGORY_LAYOUT) {
    let c = layoutCat(guildChannels, spec.key);
    try {
      if (!c) {
        c = await dApi("POST", `/guilds/${GUILD}/channels`, { name: spec.name, type: 4 });
        if (!c || !c.id) throw new Error("Discord returned no category");
        guildChannels.push(c); sum.layoutCategoriesMade = (sum.layoutCategoriesMade || 0) + 1;
      } else if (c.name !== spec.name) {
        await dApi("PATCH", `/channels/${c.id}`, { name: spec.name }); c.name = spec.name;
        sum.layoutCategoriesRenamed = (sum.layoutCategoriesRenamed || 0) + 1;
      }
      cats[spec.key] = c;
    } catch (e) { sum.errors.push({ layoutCategory: spec.name, error: String(e.message || e) }); }
  }
  for (const spec of RETIRED_CATEGORIES) { const c = layoutCat(guildChannels, spec.key); if (c) cats[spec.key] = c; }

  /* 2. every declared room, renamed and moved into its category; a declared room nobody can find is an error, never a
     silent skip (a feed that lost its room posts nowhere) */
  const missing = [];
  for (const catSpec of CATEGORY_LAYOUT) {
    const parent = cats[catSpec.key];
    if (!parent) continue;
    for (const spec of CHANNEL_LAYOUT[catSpec.key] || []) {
      const scope = new Set([parent.id, ...(spec.from || []).map((k) => cats[k] && cats[k].id).filter(Boolean)]);
      let ch = findLayoutChannel(guildChannels, spec, scope);
      try {
        if (!ch) {
          if (!spec.create) { missing.push(spec.name); continue; }
          ch = await dApi("POST", `/guilds/${GUILD}/channels`, { name: spec.name, type: spec.type || 0, parent_id: parent.id });
          if (!ch || !ch.id) throw new Error("Discord returned no channel");
          guildChannels.push(ch); sum.layoutChannelsMade = (sum.layoutChannelsMade || 0) + 1;
        }
        const patch = {};
        if (ch.name !== spec.name) patch.name = spec.name;
        if (ch.parent_id !== parent.id) patch.parent_id = parent.id;   /* the room keeps its own overwrites */
        if (Object.keys(patch).length) {
          await dApi("PATCH", `/channels/${ch.id}`, patch); Object.assign(ch, patch);
          sum.layoutChannelsPlaced = (sum.layoutChannelsPlaced || 0) + 1;
        }
        if (spec.open) await keepOpen(ch, sum);
        if (spec.feed) await keepPrivateFeed(ch, spec.feed, roleId, sum);
      } catch (e) { sum.errors.push({ layoutChannel: spec.name, error: String(e.message || e) }); }
    }
  }
  if (missing.length) sum.errors.push({ layoutMissing: missing.join(", ") });

  /* 3. the order: categories as declared, then any other category as it stands; inside each declared category its
     declared rooms first, then the rest (lobby rooms, club rooms) as they stand. Discord lists text rooms above voice
     rooms whatever their positions, so each kind is ordered on its own. One write, and only when something is out of
     place. */
  const positions = [];
  const declaredCats = CATEGORY_LAYOUT.map((spec) => cats[spec.key]).filter(Boolean);
  const allCats = guildChannels.filter((c) => c.type === 4).sort(byPosition);
  const wantCats = [...declaredCats, ...allCats.filter((c) => !declaredCats.includes(c))];
  if (wantCats.map((c) => c.id).join() !== allCats.map((c) => c.id).join()) wantCats.forEach((c, i) => positions.push({ id: c.id, position: i }));
  for (const catSpec of CATEGORY_LAYOUT) {
    const parent = cats[catSpec.key];
    if (!parent) continue;
    const declared = (CHANNEL_LAYOUT[catSpec.key] || []).map((spec) => guildChannels.find((c) => c.parent_id === parent.id && c.name === spec.name && layoutTypes(spec).includes(c.type))).filter(Boolean);
    for (const kinds of [[0, 5, 15], [2, 13]]) {
      const now = guildChannels.filter((c) => c.parent_id === parent.id && kinds.includes(c.type)).sort(byPosition);
      const first = declared.filter((c) => kinds.includes(c.type));
      const want = [...first, ...now.filter((c) => !first.includes(c))];
      if (want.map((c) => c.id).join() !== now.map((c) => c.id).join()) want.forEach((c, i) => positions.push({ id: c.id, position: i }));
    }
  }
  if (positions.length) {
    try {
      await dApi("PATCH", `/guilds/${GUILD}/channels`, positions);
      for (const p of positions) { const c = guildChannels.find((x) => x.id === p.id); if (c) c.position = p.position; }
      sum.layoutOrdered = positions.length;
    } catch (e) { sum.errors.push({ layoutOrder: String(e.message || e) }); }
  }

  /* 4. the merged feeds' webhooks, in the rooms they now post in */
  try {
    const cfg = await sbCfgMany(HOOK_MOVES.map((h) => h.cfgKey));
    for (const h of HOOK_MOVES) {
      const parent = cats[h.category];
      const target = parent && guildChannels.find((c) => c.parent_id === parent.id && c.name === h.name && [0, 5].includes(c.type));
      try {
        if (!target) throw new Error(`#${h.name} is not in place yet`);
        await keepHookIn(h.cfgKey, target, cfg[h.cfgKey], sum);
      } catch (e) { sum.errors.push({ layoutHook: h.cfgKey, error: String(e.message || e) }); }
    }
  } catch (e) { sum.errors.push({ layoutHooks: String(e.message || e) }); }
  return cats;
}

/* v4.83: the short #welcome greeting points new members to the Server Guide, so it is used exactly while the guide is
   switched on. Commissioner, 2026-12-01, on the greeting: "reduce the text in the welcome channel now that we are adding
   the community onboarding"; and, with the guide set up by hand: "Double check for me and fix any of my mistakes". Bots
   can read the guide (never write it), so every sweep reads whether it is on and keeps app_config.discord_welcome_guide
   ("on" or "off") in step: the gateway bot and the backstop sweep read that switch for every greeting. A guide never saved
   answers 404, which is off. A read that fails leaves the switch as it is and fails the run, never a guess; a write is
   read back. */
async function keepWelcomeGuideSwitch(sum) {
  const g = await dApi("GET", `/guilds/${GUILD}/new-member-welcome`);
  const want = g && !g.__notfound && g.enabled === true ? "on" : "off";
  const cur = (await sbCfgMany([WELCOME_GUIDE_KEY]))[WELCOME_GUIDE_KEY];
  if (cur === want) return;
  await sbUpsertCfg(WELCOME_GUIDE_KEY, want);
  const back = (await sbCfgMany([WELCOME_GUIDE_KEY]))[WELCOME_GUIDE_KEY];
  if (back !== want) throw new Error(`the Server Guide is ${want === "on" ? "on" : "off"}, but ${WELCOME_GUIDE_KEY} did not save as "${want}"`);
  sum.welcomeGuide = want;
}

/* v5.69 (commissioner, 2026-12-17: "Make sure that channel is always displayed"): the rooms ruled always shown. Discord
   takes a Server Guide resource page out of every channel list while the guide is on, showing it only while it is open
   from the guide, and bots can read the guide but never edit it. So a room here that the guide lists as a resource fails
   the run every sweep, naming it, until the office removes that resource page by hand (Server Settings, Onboarding,
   Server Guide). A guide that is off, or never saved (404), hides nothing.
   v5.74 (commissioner, 2026-12-17, asked whether #rules and #news should stay hidden as resource pages: "Unhide them
   too", that is "Remove their resource pages as well, so they always show in the channel list like #games"): #rules and
   #news are ruled always shown as well. Their resource pages and #games's were removed that day, by hand in the browser
   pane at the commissioner's word, so the guide has none. */
const ALWAYS_SHOWN = ["rules", "games", "news"];
async function keepAlwaysShown(guildChannels, sum) {
  const g = await dApi("GET", `/guilds/${GUILD}/new-member-welcome`);
  if (!g || g.__notfound || g.enabled !== true) return;
  const nameOf = Object.fromEntries((guildChannels || []).map((c) => [c.id, c.name]));
  const hidden = (g.resource_channels || []).map((r) => nameOf[String(r.channel_id)]).filter((n) => ALWAYS_SHOWN.includes(n));
  if (hidden.length) sum.errors.push({ alwaysShown: `the Server Guide lists ${hidden.map((n) => "#" + n).join(", ")} as a resource page, so Discord takes ${hidden.length > 1 ? "them" : "it"} out of every channel list; remove ${hidden.length > 1 ? "those resource pages" : "that resource page"} by hand (Server Settings, Onboarding, Server Guide)` });
}

/* Discord's Community settings, kept like the verification level: the rules channel, where Discord's own notices to
   the server's owners and its raid and spam alerts land (#bot-logs, beside AutoMod's), the system channel and which
   system messages it shows, the default notification level and the media filter (shared/discord-layout.cjs). A room
   is found by name inside its category; one that cannot be found is an error, never a guess. Discord refuses to delete
   the room that holds the rules or the Community updates, so these are pointed at rooms the layout keeps before any
   room is removed. */
async function enforceCommunitySettings(guild, guildChannels, sum) {
  const S = COMMUNITY_SETTINGS;
  const find = (ref) => {
    const cat = layoutCat(guildChannels, ref.category);
    return cat ? guildChannels.find((c) => c.parent_id === cat.id && c.name === ref.name && [0, 5].includes(c.type)) : null;
  };
  const rooms = { rules: find(S.rules), updates: find(S.updates), safety: find(S.safety), system: find(S.system) };
  const gone = Object.keys(rooms).filter((k) => !rooms[k]);
  if (gone.length) throw new Error(`Community settings: no room for ${gone.join(", ")}`);
  const want = {
    rules_channel_id: rooms.rules.id, public_updates_channel_id: rooms.updates.id, safety_alerts_channel_id: rooms.safety.id,
    system_channel_id: rooms.system.id,
    system_channel_flags: ((guild.system_channel_flags || 0) & ~S.systemFlagsOwned) | S.systemFlags,
    default_message_notifications: S.defaultNotifications, explicit_content_filter: S.contentFilter,
  };
  const patch = {};
  for (const k of Object.keys(want)) if (guild[k] !== want[k]) patch[k] = want[k];
  if (!Object.keys(patch).length) return;
  const after = await dApi("PATCH", `/guilds/${GUILD}`, patch);
  const still = Object.keys(patch).filter((k) => !after || after[k] !== patch[k]);
  if (still.length) throw new Error(`Community settings did not take: ${still.join(", ")}`);
  sum.communitySettings = Object.keys(patch);
}

// #announcements under an Information category: everyone reads, only the commissioners write —
// the same lock enforceReadOnlyCategories holds on every channel under Information (2026-09-13;
// Staff used to be granted posting here too). Its webhook is stored so the site can post league
// news without a bot token. Creation only — if the channel already exists under Information we
// adopt it and just make sure the hook is on file.
/* v4.38 (commissioner, 2026-10-31: "delete the season signups channel and remake it. Re enable the sign up reminders
   every 3 days starting today as well in the new channel"): #season-signups is the second feed kept this way. Before,
   nothing created it: it existed only because it was made by hand, so a remade channel would have had no webhook and
   the sign-up reminder and the "Registration is OPEN" announcement (both on discord_signup_webhook) would have posted
   nowhere. Now the sweep adopts it by name or builds it under Information, and keeps a "CGHL Sign-ups" hook on file. */
const INFO_FEEDS = [
  { name: "announcements", topic: "League announcements from the commissioners. Read-only: discussion goes in #league-forums or #general-chat.",
    hookName: "CGHL Announcements", cfgKey: "discord_announcements_webhook", sumKey: "announcements" },
  /* v4.78: #season-signups is #season (the layout renames it in place, keeping this hook) */
  { name: "season", old: ["season-signups"], topic: "Season sign-ups: when they open, the deadline, and reminders. Sign up at chelgamingleague.com/#/register",
    hookName: "CGHL Sign-ups", cfgKey: "discord_signup_webhook", sumKey: "signups" },
];
async function ensureAnnouncements(guildChannels, roleId, sum) {
  const office = ["commissioner"].map((n) => roleId[n]).filter(Boolean);
  if (office.length < 1) return;                       // role not provisioned yet — try next run

  let cat = layoutCat(guildChannels, "information");
  if (!cat) {
    try {
      cat = await dApi("POST", `/guilds/${GUILD}/channels`, { name: "Information", type: 4 });
      guildChannels.push(cat); sum.infoCatCreated = 1;
    } catch (e) { sum.errors.push({ infoCat: String(e.message || e) }); return; }
  }
  for (const feed of INFO_FEEDS) await ensureInfoFeed(guildChannels, office, cat, feed, sum);
}
/* one definition of an Information feed: the channel (everyone reads; the commissioners may post) and its webhook */
async function ensureInfoFeed(guildChannels, office, cat, feed, sum) {
  /* v4.78: inside Information only, under its name or the one it used to carry (a same-named room elsewhere is not it) */
  let ch = guildChannels.find((c) => c.type !== 4 && c.parent_id === cat.id && (c.name || "").toLowerCase() === feed.name)
        || guildChannels.find((c) => c.type !== 4 && c.parent_id === cat.id && (feed.old || []).includes(c.name));
  if (!ch) {
    try {
      ch = await dApi("POST", `/guilds/${GUILD}/channels`, {
        name: feed.name, type: 0, parent_id: cat.id, topic: feed.topic,
        permission_overwrites: [
          { id: GUILD, type: 0, allow: String(INFO_EVERYONE_ALLOW), deny: String(INFO_EVERYONE_DENY) },   // everyone: read; no messages, no threads
          ...office.map((id) => ({ id, type: 0, allow: String(INFO_POSTER_ALLOW), deny: "0" })),
        ],
      });
      guildChannels.push(ch); sum[feed.sumKey + "Created"] = 1;
    } catch (e) { sum.errors.push({ [feed.sumKey]: String(e.message || e) }); return; }
  }

  try {
    const hooks = await dApi("GET", `/channels/${ch.id}/webhooks`);
    let hook = Array.isArray(hooks) ? hooks.find((h) => h.name === feed.hookName && h.token) : null;
    if (!hook) hook = await dApi("POST", `/channels/${ch.id}/webhooks`, { name: feed.hookName });
    if (hook && hook.id && hook.token) {
      await sbUpsertCfg(feed.cfgKey, `https://discord.com/api/webhooks/${hook.id}/${hook.token}`);
      sum[feed.sumKey + "Hook"] = 1;
    }
  } catch (e) { sum.errors.push({ [feed.sumKey + "Hook"]: String(e.message || e) }); }
}

// Community + game-night channels: a public #pickup-games and #draft-hub, per-club voice rooms (private to
// the club + office, mirroring the club text rooms), and a couple of public Game Voice lobbies for
// scrims. Creation only — never deletes an existing channel. Idempotent by name+parent.
async function ensureCommunityChannels(guildChannels, teams, roleId, sum) {
  const cat = (name) => guildChannels.find((c) => c.type === 4 && (c.name || "").toLowerCase() === name);
  const office = ["commissioner", "staff"].map((n) => roleId[n]).filter(Boolean);
  /* v4.78: League was Games, Drop In Games was Pickup Lobbies (shared/discord-layout.cjs) */
  const leagueCat = layoutCat(guildChannels, "league");
  const privateCatIds = new Set(guildChannels.filter((c) => c.type === 4 && PRIVATE_CATEGORY_NAME.test(c.name || "")).map((c) => c.id));
  const isPublic = (c) => !privateCatIds.has(c.parent_id);

  // Creates the channel if missing. If oldNames is given and a channel by one of those names still
  // exists, it's RENAMED in place (keeping its position, history, and id) instead of a duplicate being
  // made — this is how #lfg was migrated to #pickup-games without the sweep recreating the old name.
  async function ensurePublicText(name, parentId, topic, oldNames) {
    /* returns the channel in every successful path — callers that need to hang a webhook off it
       (the draft feed) must be able to find it whether it existed, was renamed, or was created */
    if (!parentId) return null;
    /* v4.78: public rooms only. The Season 1 staff #draft-room is private and shares a name with the public one; found by
       name across the server, it would have been taken for the draft room and had its topic rewritten. */
    const existing = guildChannels.find((c) => c.type === 0 && c.name === name && isPublic(c));
    if (existing) {
      // keep the topic current on an already-present channel (e.g. the /lfg -> /join wording) without recreating it
      if (topic && existing.topic !== topic) {
        try { await dApi("PATCH", `/channels/${existing.id}`, { topic }); existing.topic = topic; sum.communityChansRetopic = (sum.communityChansRetopic || 0) + 1; }
        catch (e) { sum.errors.push({ communityChanTopic: name, error: String(e.message || e) }); }
      }
      return existing;
    }
    const prev = (oldNames && oldNames.length)
      ? guildChannels.find((c) => c.type === 0 && oldNames.includes(c.name) && isPublic(c)) : null;
    if (prev) {
      try { await dApi("PATCH", `/channels/${prev.id}`, { name, topic }); prev.name = name;
        sum.communityChansRenamed = (sum.communityChansRenamed || 0) + 1; return prev;
      } catch (e) { sum.errors.push({ communityChanRename: name, error: String(e.message || e) }); }
    }
    try { const ch = await dApi("POST", `/guilds/${GUILD}/channels`, { name, type: 0, parent_id: parentId, topic });
      guildChannels.push(ch); sum.communityChansCreated = (sum.communityChansCreated || 0) + 1; return ch;
    } catch (e) { sum.errors.push({ communityChan: name, error: String(e.message || e) }); }
    return null;
  }
  /* v4.78: the Drop In Games category (it was Pickup Lobbies) holds the drop-in room, its lobby rooms and the game voice
     rooms; its id is what the pickup bot opens lobby rooms under. Made only when missing. */
  let plCat = layoutCat(guildChannels, "drop-in");
  try {
    if (!plCat) {
      plCat = await dApi("POST", `/guilds/${GUILD}/channels`, { name: "Drop In Games", type: 4 });
      if (plCat && plCat.id) { guildChannels.push(plCat); sum.pickupCatCreated = 1; }
    }
    if (plCat && plCat.id) await sbUpsertCfg("pickup_lobby_category_id", plCat.id);
  } catch (e) { sum.errors.push({ pickupCat: String(e.message || e) }); }
  /* #drop-ins (was #pickup-games, and #lfg before that): /join and /leave work only here. The old name is renamed in
     place; #lfg is no longer adopted (it is its own room now, and the commissioner removed it, 2026-11-30). */
  await ensurePublicText(DROP_IN_CHANNEL, plCat && plCat.id, "Drop-in games: run /join to line up 6s and scrims. Call your position and go.", ["pickup-games"]);
  /* #draft-room (was #draft-hub), in League */
  const draftHub = await ensurePublicText("draft-room", leagueCat && leagueCat.id, "Watch the CGHL entry draft live and talk picks. The draft itself runs on the site.", ["draft-hub"]);
  /* the per-pick feed: a DB trigger posts every selection through this webhook the moment it
     lands (notify_discord_draft_pick). Maintained here the same way the mgmt-moves hook is. */
  if (draftHub && draftHub.id) {
    try {
      const hooks = await dApi("GET", `/channels/${draftHub.id}/webhooks`);
      let hook = Array.isArray(hooks) ? hooks.find((h) => h.name === "CGHL Draft" && h.token) : null;
      if (!hook) hook = await dApi("POST", `/channels/${draftHub.id}/webhooks`, { name: "CGHL Draft" });
      if (hook && hook.id && hook.token) { await sbUpsertCfg("discord_draft_webhook", `https://discord.com/api/webhooks/${hook.id}/${hook.token}`); sum.draftHook = 1; }
    } catch (e) { sum.errors.push({ draftHook: String(e.message || e) }); }
  }

  // each filled /join lobby gets its own room in Drop In Games (made by the interactions endpoint on fill, its category
  // id stashed above; removed by the sweep below)

  // Sweep spent pickup-lobby channels: any lobby marked closed (staff hit Delete), or untouched for
  // 12h, has its channel (thread_id) removed and the marker cleared. Idempotent; a 404 is fine.
  try {
    const now = Date.now();
    const rooms = await sbGet("lfg_lobbies?thread_id=not.is.null&select=id,thread_id,status,updated_at&order=updated_at.asc&limit=100");
    for (const lo of (rooms || [])) {
      const stale = lo.status === "closed" || (now - Date.parse(lo.updated_at) > 12 * 3600 * 1000);
      if (!stale) continue;
      try { await dApi("DELETE", `/channels/${lo.thread_id}`); } catch (e) { /* already gone */ }
      /* Reaping a lobby MUST also close it. The one-game-at-a-time gate blocks any player whose
         lobby is still in an active state (captains/drafting/server/done); clearing only thread_id
         left all 12 players permanently unable to queue again. Close it so they are released. */
      await sbPatch(`lfg_lobbies?id=eq.${lo.id}`, { thread_id: null, status: "closed", updated_at: new Date().toISOString() });
      sum.pickupRoomsSwept = (sum.pickupRoomsSwept || 0) + 1;
    }
    // Stuck lobbies that NEVER got a channel: a formed lobby whose room-creation failed keeps
    // thread_id null forever, so the reaper above never saw it and its 12 players stayed locked
    // out with no room at all. Close any active-state, channel-less lobby older than 12h.
    const orphans = await sbGet("lfg_lobbies?thread_id=is.null&status=in.(captains,drafting,server,done)&select=id,updated_at&order=updated_at.asc&limit=100");
    for (const lo of (orphans || [])) {
      if (now - Date.parse(lo.updated_at) <= 12 * 3600 * 1000) continue;
      await sbPatch(`lfg_lobbies?id=eq.${lo.id}`, { status: "closed", updated_at: new Date().toISOString() });
      sum.pickupOrphansClosed = (sum.pickupOrphansClosed || 0) + 1;
    }
  } catch (e) { sum.errors.push({ pickupSweep: String(e.message || e) }); }

  // Clubs do NOT get their own voice rooms: teams use the shared Game Voice rooms, which the layout keeps (three of them
  // in Drop In Games since v4.78; ensureLayout makes one that is missing). ?reconcile=teams removes any per-club voice
  // channel left over from the old behavior.

  // One-time cleanup: remove the stray duplicate #league-advertisement (a topic-less Staff dup of
  // #advertisement). Guarded by a config flag so this runs exactly once and the recurring sweep
  // never deletes a future channel someone deliberately names that.
  try {
    const done = await sbGet("app_config?key=eq.cleanup_league_advertisement_done&select=value");
    if (!(Array.isArray(done) && done.length)) {
      const dup = guildChannels.find((c) => c.type === 0 && c.name === "league-advertisement");
      if (dup) { await dApi("DELETE", `/channels/${dup.id}`); sum.dupAdChanDeleted = 1;
        const i = guildChannels.indexOf(dup); if (i >= 0) guildChannels.splice(i, 1); }
      await sbUpsertCfg("cleanup_league_advertisement_done", "1");
    }
  } catch (e) { sum.errors.push({ dupAdCleanup: String(e.message || e) }); }
}

// Staff departments — one Discord role + one private room per office lane, all under the Staff
// category. Each room is visible to its department AND the commissioners (oversight), not to all
// staff. The list itself lives in shared/roles.mjs (imported above) because the gateway bot's
// instant role sync grants the same department roles and the two must never diverge.

// Ensure the department roles (mentionable) and a private room per department under the Staff
// category. Idempotent: creates only what's missing, never deletes. VIEW+SEND+READ_HISTORY=68608.
/* Give every club a Discord role + private room. This used to run only from the gated
   ?reconcile=teams action, which was fine while clubs were created by hand — but an owner
   application can now stand a club up on its own, and that club would sit on the site with no
   Discord presence until someone remembered to reconcile. Runs on the normal sweep instead:
   it's a no-op for clubs that already have both. */
async function ensureClubRooms(guildChannels, guildRoles, teams, roleId, sum) {
  const teamRoomsCat = layoutCat(guildChannels, "clubs");   /* v4.78: Clubs, which was Team Rooms */
  // A club room is for THAT club plus the league office — and the office is Commissioner + Staff
  // ONLY. The seat roles (Owner / General Manager / Assistant GM) are worn by every club's front
  // office at once, so granting them here would have handed all five front offices a key to all
  // five rooms. A club's own management reaches its room through the club role they already wear.
  const office = ["commissioner", "staff"].map((n) => roleId[n]).filter(Boolean);
  for (const t of teams) {
    if (t.discord_role_id && t.discord_channel_id) continue;   // already provisioned
    try {
      let trole = t.discord_role_id;
      if (!trole || !guildRoles.find((r) => r.id === trole)) {
        const existing = guildRoles.find((r) => !r.managed && slug(r.name) === slug(t.name));
        if (existing) trole = existing.id;
        else {
          const wantColor = /^#?[0-9a-f]{6}$/i.test(t.color || "") ? parseInt(String(t.color).replace("#", ""), 16) : 0;
          const cr = await dApi("POST", `/guilds/${GUILD}/roles`, { name: t.name, color: wantColor, mentionable: true, permissions: rolePermissionsAtBirth(t.name, guildRoles) });
          if (cr && cr.id) { trole = cr.id; guildRoles.push(cr); sum.clubRolesCreated = (sum.clubRolesCreated || 0) + 1; }
        }
        if (trole) { await sbPatch(`teams?id=eq.${t.id}`, { discord_role_id: trole }); t.discord_role_id = trole; }
      }
      let tchan = t.discord_channel_id;
      if (teamRoomsCat && (!tchan || !guildChannels.find((c) => c.id === tchan))) {
        const existing = guildChannels.find((c) => c.type === 0 && c.parent_id === teamRoomsCat.id && slug(c.name) === slug(t.name));
        if (existing) tchan = existing.id;
        else {
          const allow = String(1024 | 2048 | 65536);   // VIEW + SEND + READ_HISTORY
          const overwrites = [{ id: GUILD, type: 0, deny: "1024", allow: "0" }];
          if (trole) overwrites.push({ id: trole, type: 0, allow, deny: "0" });
          for (const oid of office) overwrites.push({ id: oid, type: 0, allow, deny: "0" });
          const topic = `Private room for the ${t.name}: roster, lineups, and team talk. Visible only to the club and staff.`;
          const cc = await dApi("POST", `/guilds/${GUILD}/channels`,
            { name: slug(t.name), type: 0, parent_id: teamRoomsCat.id, topic, permission_overwrites: overwrites });
          if (cc && cc.id) { tchan = cc.id; guildChannels.push(cc); sum.clubRoomsCreated = (sum.clubRoomsCreated || 0) + 1; }
        }
        if (tchan) { await sbPatch(`teams?id=eq.${t.id}`, { discord_channel_id: tchan }); t.discord_channel_id = tchan; }
      }
    } catch (e) { sum.errors.push({ clubProvision: t.name, error: String(e.message || e) }); }
  }
}
// Discord paints a member's name with the colour of their HIGHEST colour-bearing role, and
// POST /guilds/{id}/roles always creates a role at the BOTTOM of the list. So every club role
// was created underneath Owner / General Manager / Assistant GM, and anyone holding a seat wore
// the seat's colour instead of their club's. Sort the roles we manage into three tiers, lowest
// first:
//
//     everything else we manage   <   club colours   <   league office
//
// A player therefore reads as their club, while Commissioner and Staff still read as the office.
//
// This only ever reuses positions ALREADY held by these roles — it permutes the band rather than
// reaching for a higher slot. Discord refuses to move any role above the bot's own, and a
// permutation can never ask for that, so this can't fail on hierarchy no matter where the bot sits.
// Runs every sync, so a club role created a minute ago is in the right place on the next tick.
/* ---------- @everyone / @here is the league office's alone ----------
   MENTION_EVERYONE (bit 17) also covers @here and all-role pings, so a single role holding it
   hands every wearer a server-wide megaphone. Every registered player wears a position role and
   every staffer a department role, so a stray grant on any of those is effectively a grant to
   the whole league. This re-strips it on every sweep: a permission changed by hand in the UI, or
   inherited by a role recreated from the @everyone template, is corrected within two minutes
   rather than discovered after a 3am mass ping.

   KEPT deliberately: Commissioner and Staff — the two roles Rule 1.3 names — and managed
   integration roles the API refuses to edit, except the premium-subscriber role, which is managed
   but editable and would otherwise let anyone buy a megaphone with a boost.

   MEDIA WAS ONCE KEPT AND IS NOT ANYMORE. Media-only staffers wear only the Media role (they were
   deliberately taken off the Staff role), so exempting Media handed the megaphone to someone
   carrying neither Commissioner nor Staff — exactly what this guard exists to stop, and it went
   unnoticed because the role audit looked clean while the wearer list did not. Rule 1.3 already
   said "only commissioners and league staff"; the code was the thing that was wrong. */
/* BigInt is load-bearing, not style: Discord permissions are a 64-bit bitfield and JavaScript's
   bitwise operators coerce to INT32. `2248473465835073 & ~(1<<17)` evaluates to -2043294143 —
   writing that back would not clear one bit, it would rewrite the role's entire permission set
   with garbage. Every value here stays a BigInt until it is stringified for the API. */
const MENTION_EVERYONE = 1n << 17n;
/* ADMINISTRATOR implies EVERY permission, so a role holding it can ping the whole server without
   bit 17 ever being set. Stripping bit 17 from such a role would change nothing and hide the fact.
   This guard therefore cannot enforce the policy against an admin role — so it REPORTS them
   (sum.mentionViaAdmin) rather than pretending the server is clean. Commissioner is admin by
   design; anything else appearing there is a real finding. */
const ADMINISTRATOR = 1n << 3n;
/* Exactly the two the rulebook names (Rule 1.3). Media is NOT here: a media-only staffer wears
   only the Media role in Discord, and exempting that role let someone with no Commissioner or
   Staff role ping the entire server — which is the thing this guard exists to prevent. Media asks
   the office to post, like everyone else. */
const MENTION_ALLOWED = new Set(["commissioner", "staff"]);
async function enforceMentionPolicy(guildRoles, sum) {
  for (const r of guildRoles || []) {
    let perms;
    try { perms = BigInt(r.permissions || 0); } catch (e) { continue; }
    const name0 = String(r.name || "").toLowerCase();
    /* surfaced whether or not bit 17 is set — an admin role bypasses this policy entirely */
    if ((perms & ADMINISTRATOR) !== 0n && !MENTION_ALLOWED.has(name0) && !r.managed) {
      sum.mentionViaAdmin = (sum.mentionViaAdmin || []).concat(r.name);
    }
    if ((perms & MENTION_EVERYONE) === 0n) continue;
    const name = name0;
    if (MENTION_ALLOWED.has(name)) continue;
    /* the bot's OWN integration role must keep it — the bot posts league-wide announcements —
       and Discord refuses PATCH on integration roles anyway. The booster role is managed but
       editable, so it is not exempt. */
    if (r.managed && name !== "server booster") continue;
    const cleared = (perms & ~MENTION_EVERYONE).toString();
    try {
      await dApi("PATCH", `/guilds/${GUILD}/roles/${r.id}`, { permissions: cleared });
      sum.mentionStripped = (sum.mentionStripped || 0) + 1;
      r.permissions = cleared;
    } catch (e) { sum.errors.push({ mentionPolicy: r.name, error: String(e.message || e) }); }
  }
}

/* ---- posting policy: links and images require a league role (Rule 1.3) ----
   Ad bots join, post a link, and leave. The counter is that posting a LINK or an IMAGE requires
   proof of being a real member — a role that only exists once you have signed in to the site and
   registered — while reading and chatting stay open to everyone.

   THE TRAP THIS GUARD EXISTS FOR: "Not Signed Up" is granted by THIS SWEEP to every unlinked human
   within two minutes, ad accounts included. It carried EMBED_LINKS and ATTACH_FILES, so the gate
   was decorative until those were stripped (2026-08-08). Any role that is handed out automatically
   must never be a qualifying role — hence DENY below is enforced, not assumed.

   CREATE_INSTANT_INVITE rides along: a drive-by account should not be able to mint invites. */
const EMBED_LINKS = 1n << 14n;
const ATTACH_FILES = 1n << 15n;
const CREATE_INSTANT_INVITE = 1n << 0n;
const POST_BITS = EMBED_LINKS | ATTACH_FILES;
/* Roles that must NEVER carry the posting bits: @everyone (handled by id) and any role this sweep
   grants automatically without the member proving anything.

   GIF CARVE-OUT (2026-08-10): "Not Signed Up" KEEPS EMBED_LINKS. Discord has no GIF permission —
   the picker just posts a tenor.com link and the animation is that link's embed — so GIFs cannot be
   allowed without the embed bit. The links this bit would otherwise reopen are closed one layer up:
   the "Links require registration" AutoMod rule blocks any URL from a non-exempt member outright,
   with tenor/giphy on its allow-list. Net: unregistered members get the GIF picker, and every other
   link they try is now refused as a MESSAGE (stronger than before, when it posted as plain text).
   ATTACH_FILES and invite creation stay stripped — the picker needs neither. */
const POST_DENY = new Set(["not signed up"]);
/* v4.73: label roles grant NOTHING. "Not Signed In" (every unlinked human, all year) only names who has never linked an
   account; what its wearers may do comes from @everyone and their other roles, exactly as before the role existed. It is
   born with no permissions and every sweep sets it back to none, so a bit added by hand is gone within two minutes, and a
   later restriction on @everyone (a bot wave) still reaches every unlinked account. Not AUTOMOD_EXEMPT either. */
/* v5.68: Tagging Disabled only takes away (no tags, syncTagging) and Can Tag only marks who may tag, so both are labels too.
   v5.98: Discord Suspension as well, and v6.22 Messaging Disabled: their wearers are silenced by a Discord timeout
   (syncTimeouts), not by the role, so the role itself grants and denies nothing */
const LABEL_ROLES = new Set([NOT_SIGNED_IN, TAGGING_DISABLED, CAN_TAG, DISCORD_SUSPENSION, MESSAGING_DISABLED]);
const DENY_STRIP_NAMED = ATTACH_FILES | CREATE_INSTANT_INVITE;   /* named deny roles: keep EMBED */
const DENY_GRANT_NAMED = EMBED_LINKS;                            /* the GIF picker needs the bit ON */
/* Roles that must ALWAYS carry them: earning any of these means a real registration or a league
   office seat. Club and position roles are added dynamically below — they are data, not names. */
const POST_ALLOW_STATIC = ["player", "free agent", "commissioner", "staff", "owner",
  "general manager", "assistant general manager"];

async function enforcePostingPolicy(guildRoles, teams, sum, roleId) {
  /* v4.38: the sign-up role is named for its season ("S2 Not Signed Up"), so it is matched by its id, not its name */
  const nsuId = roleId && roleId[NOT_SIGNED_UP];
  const allow = new Set(POST_ALLOW_STATIC);
  for (const p of POSITION_ROLES) allow.add(p.toLowerCase());
  for (const d of STAFF_DEPARTMENTS) allow.add(d.role.toLowerCase());
  const clubRoleIds = new Set((teams || []).map((t) => t.discord_role_id).filter(Boolean));

  for (const r of guildRoles || []) {
    let perms;
    try { perms = BigInt(r.permissions || 0); } catch (e) { continue; }
    /* v5.68, v5.98: a hand-given role (HAND_ROLES) by its stored id too, so a hand rename keeps it a label */
    const hand = roleId && HAND_ROLES.find(([logical]) => roleId[logical] === r.id);
    const name = r.id === nsuId ? NOT_SIGNED_UP : hand ? hand[0] : String(r.name || "").toLowerCase();
    const isEveryone = r.id === GUILD;
    /* integration roles belong to their app and Discord refuses to PATCH them */
    if (r.managed) continue;

    /* v5.05: Verified holds Create Invite and nothing else; a bit added by hand is gone on the next sweep */
    if (name === ONBOARDED) {
      if (perms === CREATE_INSTANT_INVITE) continue;
      try {
        await dApi("PATCH", `/guilds/${GUILD}/roles/${r.id}`, { permissions: CREATE_INSTANT_INVITE.toString() });
        sum.postingStripped = (sum.postingStripped || 0) + 1;
        r.permissions = CREATE_INSTANT_INVITE.toString();
      } catch (e) { sum.errors.push({ postingPolicy: r.name, error: String(e.message || e) }); }
      continue;
    }
    if (LABEL_ROLES.has(name)) {
      if (perms === 0n) continue;
      try {
        await dApi("PATCH", `/guilds/${GUILD}/roles/${r.id}`, { permissions: "0" });
        sum.postingStripped = (sum.postingStripped || 0) + 1;
        r.permissions = "0";
      } catch (e) { sum.errors.push({ postingPolicy: r.name, error: String(e.message || e) }); }
      continue;
    }

    if (isEveryone || POST_DENY.has(name)) {
      /* @everyone loses everything; a NAMED deny role (Not Signed Up) keeps EMBED_LINKS for the
         GIF picker — the AutoMod URL gate is what keeps that bit from reopening links — and is
         GRANTED it if missing, or the picker stays dark for every unregistered member. */
      const strip = isEveryone ? (POST_BITS | CREATE_INSTANT_INVITE) : DENY_STRIP_NAMED;
      const grant = isEveryone ? 0n : DENY_GRANT_NAMED;
      const next = (perms & ~strip) | grant;
      if (next === perms) continue;
      const cleared = next.toString();
      try {
        await dApi("PATCH", `/guilds/${GUILD}/roles/${r.id}`, { permissions: cleared });
        sum.postingStripped = (sum.postingStripped || 0) + 1;
        r.permissions = cleared;
      } catch (e) { sum.errors.push({ postingPolicy: r.name, error: String(e.message || e) }); }
      continue;
    }

    if (allow.has(name) || clubRoleIds.has(r.id)) {
      if ((perms & POST_BITS) === POST_BITS) continue;
      const granted = (perms | POST_BITS).toString();
      try {
        await dApi("PATCH", `/guilds/${GUILD}/roles/${r.id}`, { permissions: granted });
        sum.postingGranted = (sum.postingGranted || 0) + 1;
        r.permissions = granted;
      } catch (e) { sum.errors.push({ postingPolicy: r.name, error: String(e.message || e) }); }
    }
  }
}

/* ---- elevated bits on ordinary roles (P2-9, 2026-09-17) ----
   POST /guilds/{id}/roles without `permissions` copies @everyone's permission set into the new
   role, and @everyone on this server carries CREATE_EVENTS and CREATE_GUILD_EXPRESSIONS (Discord's
   defaults for a Community server). So every role this sweep ever created — the six positions, the
   departments, the seat roles, Not Signed Up — let any member schedule server events and upload
   emoji and stickers, and @everyone plus the club roles let anyone open threads under the post-only
   feeds. None of those are a member's to hold; the office (Commissioner, Staff) keeps whatever it
   has, because moderation tooling is exactly what those bits are for.

   Two halves, so the hole cannot reopen: roles are CREATED with an explicit permission set
   (rolePermissionsAtBirth), and every role the sweep owns is RECONCILED each sweep, the way the
   mention and posting policies already are — a bit added by hand in the UI is gone within two
   minutes. @everyone loses only the two thread-creation bits; its events/expressions bits are the
   commissioners' call and are reported, not touched.

   DISBOARD.org is a third-party bump bot whose managed role arrived holding MANAGE_CHANNELS
   guild-wide. The sweep tries to strip it; Discord may refuse to edit a managed role, and when it
   does the result says "manual" so the office knows to do it in the UI — rather than the sweep
   logging the same error every two minutes forever. */
const CREATE_GUILD_EXPRESSIONS = 1n << 43n;
const CREATE_EVENTS = 1n << 44n;
const MANAGE_CHANNELS = 1n << 4n;
const ROLE_STRIP_BITS = CREATE_EVENTS | CREATE_GUILD_EXPRESSIONS | CREATE_THREAD_BITS;
const EVERYONE_STRIP_BITS = CREATE_THREAD_BITS;
const ROLE_BITS_KEEP = new Set(["commissioner", "staff"]);
const DISBOARD_ROLE = /^disboard(\.org)?$/i;
/* the permission set a role this sweep creates is born with: @everyone's, minus everything the
   reconcilers would strip on the next pass (elevated bits, the megaphone, invites), plus the
   posting bits the posting policy would grant it — so a new role is correct from its first second
   and never spends a sweep in the wrong state. ONE definition of "what a fresh role may do". */
function rolePermissionsAtBirth(name, guildRoles) {
  const everyone = (guildRoles || []).find((r) => r.id === GUILD);
  let perms = 0n;
  try { perms = BigInt((everyone && everyone.permissions) || 0); } catch (e) { perms = 0n; }
  perms &= ~(ROLE_STRIP_BITS | MENTION_EVERYONE | CREATE_INSTANT_INVITE);
  const n = String(name || "").toLowerCase();
  if (LABEL_ROLES.has(n)) return "0";   /* v4.73: a label grants nothing (LABEL_ROLES) */
  if (n === ONBOARDED) return CREATE_INSTANT_INVITE.toString();   /* v5.05: invites, nothing else */
  if (POST_DENY.has(n)) perms = (perms & ~DENY_STRIP_NAMED) | DENY_GRANT_NAMED;
  else perms |= POST_BITS;
  return perms.toString();
}
async function enforceRoleBits(guildRoles, teams, roleId, sum) {
  /* v463: committee manager roles are not passed here on purpose: they are office roles, like Commissioner and Staff
     (ROLE_BITS_KEEP), so a bit the office gives one by hand stays. They are born with the standard set. */
  const owned = managedRoleIds(roleId, teams);
  for (const r of guildRoles || []) {
    let perms;
    try { perms = BigInt(r.permissions || 0); } catch (e) { continue; }
    const name = String(r.name || "").toLowerCase();
    let strip = 0n;
    let disboard = false;
    if (r.id === GUILD) strip = EVERYONE_STRIP_BITS;
    else if (DISBOARD_ROLE.test(name)) { strip = MANAGE_CHANNELS; disboard = true; }
    else if (r.managed || ROLE_BITS_KEEP.has(name) || !owned.has(r.id)) continue;
    else strip = ROLE_STRIP_BITS;
    const next = perms & ~strip;
    if (next === perms) continue;
    try {
      await dApi("PATCH", `/guilds/${GUILD}/roles/${r.id}`, { permissions: next.toString() });
      r.permissions = next.toString();
      if (disboard) sum.disboardManageChannels = "stripped";
      else sum.roleBitsStripped = (sum.roleBitsStripped || 0) + 1;
    } catch (e) {
      /* a managed role Discord will not let the bot edit: say so once per run, in the result */
      if (disboard) sum.disboardManageChannels = "manual";
      else sum.errors.push({ roleBits: r.name, error: String(e.message || e) });
    }
  }
}

/* AutoMod's "Block invite links" rule caught a club owner posting their own team's Discord with a
   scouting note — the rule only exempted Commissioner and Staff, so every ordinary member was
   blocked from sharing any invite link. The league's line is: anyone who has signed up may post
   links; only the not-signed-up may not.

   AutoMod has no deny-list — exempt_roles is the only lever, and it is capped at 20 while the guild
   carries 33+ roles, so "exempt every role" is not available. These eight are instead the exact
   cover: desiredRolesFor gives Player to everyone registered or rostered, management and league
   office wear their own roles whether or not they play, and media-only staff wear just Media.
   Measured against the live membership when this shipped: 105 members exempt, 102 still gated, and
   all 102 of those carried "Not Signed Up" — nobody roleless, nobody stranded.

   Reconciled every sweep BY NAME rather than left as hand-entered ids, because this sweep itself
   recreates missing roles: a role rebuilt under a new id would silently drop out of a static
   exempt list and the rule would start blocking members again with nothing to say so. */
const AUTOMOD_LINK_RULE = "Block invite links";
const AUTOMOD_ADS_RULE = "Ad + scam keywords";
/* The other half of the GIF carve-out: with EMBED_LINKS back on "Not Signed Up", THIS rule is what
   keeps links registration-gated. Any schemed or www. URL from a non-exempt member blocks the whole
   message; tenor/giphy (the GIF picker's own output) ride the allow-list. Content matching, not a
   permission — a spam gate, not a security boundary — but the message-level block is stronger than
   the old embed-strip, which still let links post as plain text. */
const AUTOMOD_URL_RULE = "Links require registration";
const AUTOMOD_URL_REGEX = "(https?://|www\\.)[^\\s]+";
/* Every host Discord's GIF picker posts from. Klipy is the one that bit us: Discord has been
   moving picker results from Tenor to Klipy, so a member's GIF arrived as klipy.com/gifs/... and
   the gate blocked it (#bot-logs 2026-08-11, matched_content shows the exact URL). When a GIF is
   ever blocked again, read that alert first — it names the provider to add here; the reconciler
   pushes additions to the live rule within one sweep. */
const AUTOMOD_URL_ALLOW = ["*tenor.com/*", "*giphy.com/*", "*klipy.com/*"];
const AUTOMOD_EXEMPT = ["commissioner", "staff", "player", "free agent", "owner",
  "general manager", "assistant general manager", "media"];
/* #scouting-links is the recruitment board: club management post their club's Discord there and the
   whole league browses it. Both keyword rules are exempted IN THAT CHANNEL — the invite rule for
   obvious reasons, and the ad/scam rule because ordinary recruiting copy trips it ("dm me for",
   "cheap boosting"). Only management can post there (enforcePostOnlyBoards), so exempting the
   channel widens nothing: the audience that can write in it is already the narrowest on the server. */
/* v4.78: #scouting-links is retired, so no room is exempt from these two rules any more (exact sets: the reconcile
   takes the old exemption off) */
const AUTOMOD_EXEMPT_CHANNELS = { [AUTOMOD_LINK_RULE]: [], [AUTOMOD_ADS_RULE]: [] };
/* A club's management may @ whatever it wants in its own room, any time (2026-09-15). A GM tagging
   the six he is dressing is the point of the room, and Discord's generic "Spam content" detector —
   which flags mention-heavy messages — blocked exactly that in #stars. AutoMod exemptions cannot be
   scoped to "this role in that channel", so: the four front-office roles are exempt from both
   mention-shaped rules everywhere (accountable seats; the ML spam gate never had a reason to fire
   on them), and every club room is exempt from the mention-spam rule outright — it is a private
   room of ~20 people, and nobody outside the club is reachable from it. By NAME, like the rest of
   this reconciler, so a rebuilt role or a hand-edit heals within a sweep.

   EXACT SETS, NOT UNION (2026-09-17). The reconciler used to add what was missing and never remove
   anything, so an exemption added by hand in the UI stayed forever with nothing to say so — a role
   quietly exempted from the link gate is a role that can post ads, and no sweep would ever report
   it. Each rule's exempt_roles and exempt_channels are now set to precisely the declared set; what
   the sweep removes is counted in automodPruned. The league office (Commissioner, Staff) is part of
   the declared set on the two mention-shaped rules — it was hand-exempted with reason and must not
   be pruned by the very change that makes pruning possible. */
const AUTOMOD_SPAM_RULE = "Spam content";
const AUTOMOD_MENTION_RULE = "Mention spam";
const AUTOMOD_MGMT_EXEMPT = ["owner", "general manager", "assistant general manager", "cghl management"];
const AUTOMOD_OFFICE = ["commissioner", "staff"];
/* v4.78: the channel exemptions may be passed in (a test drives a board that no longer exists on the server); the sweep
   always uses the declared AUTOMOD_EXEMPT_CHANNELS */
async function enforceAutomodExemptions(roleId, guildChannels, sum, teams, exemptChannels = AUTOMOD_EXEMPT_CHANNELS) {
  const want = AUTOMOD_EXEMPT.map((n) => roleId[n]).filter(Boolean);
  if (!want.length) return;                       // roles not provisioned yet — try next sweep
  const wantMgmt = AUTOMOD_MGMT_EXEMPT.map((n) => roleId[n]).filter(Boolean);
  const wantOffice = AUTOMOD_OFFICE.map((n) => roleId[n]).filter(Boolean);
  const clubRooms = (teams || []).map((t) => t && t.discord_channel_id).filter(Boolean);
  /* exact-set reconcile of one list: returns the list to write, or null when it already matches;
     counts additions and removals into the two result counters */
  const exact = (have, wanted, addKey) => {
    const H = new Set(have || []), W = new Set(wanted);
    const missing = [...W].filter((id) => !H.has(id)), extra = [...H].filter((id) => !W.has(id));
    if (!missing.length && !extra.length) return null;
    if (missing.length) sum[addKey] = (sum[addKey] || 0) + missing.length;
    if (extra.length) sum.automodPruned = (sum.automodPruned || 0) + extra.length;
    return [...W];
  };
  const rules = await dApi("GET", `/guilds/${GUILD}/auto-moderation/rules`);
  if (!Array.isArray(rules)) return;
  const chanId = (name) => {
    const c = (guildChannels || []).find((x) => x.name === name && x.type === 0);
    return c && c.id;
  };
  /* The URL gate is CREATED here if absent — it is this sweep's own rule, unlike the two
     hand-created ones, so "missing" is a state to fix rather than report. The alert channel is
     inherited from the invite rule so all automod alerts land in one place. */
  const urlRule = rules.find((r) => r && r.name === AUTOMOD_URL_RULE);
  if (!urlRule) {
    const inviteRule = rules.find((r) => r && r.name === AUTOMOD_LINK_RULE);
    const alertAction = (inviteRule && (inviteRule.actions || []).find((a) => a.type === 2)) || null;
    try {
      const created = await dApi("POST", `/guilds/${GUILD}/auto-moderation/rules`, {
        name: AUTOMOD_URL_RULE, event_type: 1, trigger_type: 1, enabled: true,
        trigger_metadata: { regex_patterns: [AUTOMOD_URL_REGEX], allow_list: AUTOMOD_URL_ALLOW },
        actions: [{ type: 1 }].concat(alertAction ? [alertAction] : []),
        exempt_roles: want,
      });
      if (created && created.id) { rules.push(created); sum.automodCreated = AUTOMOD_URL_RULE; }
    } catch (e) { sum.errors.push({ automodCreate: AUTOMOD_URL_RULE, error: String(e.message || e) }); }
  }

  for (const ruleName of [AUTOMOD_LINK_RULE, AUTOMOD_ADS_RULE, AUTOMOD_URL_RULE, AUTOMOD_SPAM_RULE, AUTOMOD_MENTION_RULE]) {
    const rule = rules.find((r) => r && r.name === ruleName);
    if (!rule) { sum.automodMissing = (sum.automodMissing ? sum.automodMissing + "," : "") + ruleName; continue; }
    const patch = {};
    /* roles: the link rule and the URL gate both gate who may post a link at all. The ad/scam rule
       stays on for everyone — it catches phrases no member needs — so its role set is empty. The
       two mention-shaped rules never fire on the front office or the league office. */
    let wantRoles = null, addKey = "automodExempted";
    if (ruleName === AUTOMOD_LINK_RULE || ruleName === AUTOMOD_URL_RULE) wantRoles = want;
    else if (ruleName === AUTOMOD_ADS_RULE) wantRoles = [];
    else if (wantMgmt.length) { wantRoles = [...wantOffice, ...wantMgmt]; addKey = "automodMgmtExempted"; }
    if (wantRoles) {
      const next = exact(rule.exempt_roles, wantRoles, addKey);
      if (next) patch.exempt_roles = next;
    }
    /* the URL gate's GIF allow-list is add-only — a hand-added allowance survives (a provider the
       picker started using before this file learned its name), a hand-REMOVED tenor/giphy heals
       back (or the picker breaks) */
    if (ruleName === AUTOMOD_URL_RULE) {
      const md = rule.trigger_metadata || {};
      const haveAllow = new Set(md.allow_list || []);
      const missingAllow = AUTOMOD_URL_ALLOW.filter((a) => !haveAllow.has(a));
      const haveRegex = new Set(md.regex_patterns || []);
      if (missingAllow.length || !haveRegex.has(AUTOMOD_URL_REGEX)) {
        patch.trigger_metadata = {
          regex_patterns: Array.from(new Set([...(md.regex_patterns || []), AUTOMOD_URL_REGEX])),
          allow_list: Array.from(new Set([...(md.allow_list || []), ...AUTOMOD_URL_ALLOW])),
        };
        sum.automodGifAllow = (sum.automodGifAllow || 0) + missingAllow.length;
      }
    }
    const wantChans = (exemptChannels[ruleName] || []).map(chanId).filter(Boolean)
      .concat(ruleName === AUTOMOD_MENTION_RULE ? clubRooms : []);
    const nextChans = exact(rule.exempt_channels, wantChans, "automodChannels");
    if (nextChans) patch.exempt_channels = nextChans;
    if (!Object.keys(patch).length) continue;     // already correct: no write
    try {
      await dApi("PATCH", `/guilds/${GUILD}/auto-moderation/rules/${rule.id}`, patch);
    } catch (e) { sum.errors.push({ automodExempt: ruleName, error: String(e.message || e) }); }
  }
}

/* Read-only boards: the whole league can see and read them, only the named roles may post.
   #scouting-links is one — club management post their club's Discord for recruitment and everyone
   else browses. Reconciled every sweep like every other permission here, because a channel whose
   audience is set once by hand drifts the moment anyone edits it in the UI.
   VIEW(1024)+READ_HISTORY(65536)=66560 allowed to @everyone; SEND(2048) and both thread-creation
   bits denied (a thread under a post-only board is a side door to posting in it — the Information
   lock closes the same door); SEND+EMBED_LINKS(16384)+ATTACH_FILES(32768)=51200 allowed to the
   posting roles.

   POST-ONLY FEEDS (2026-09-17): #transactions and #game-scores are written by the database through
   webhooks, which ignore overwrites entirely, so nobody needs SEND there — @everyone reads, the
   commissioners may post a correction, and no member may open a thread beneath a feed. Same
   machinery, with the Information lock's poster grant. */
const BOARD_EVERYONE_ALLOW = 66560n, BOARD_EVERYONE_DENY = 2048n | CREATE_THREAD_BITS, BOARD_POSTER_ALLOW = 51200n;
/* the categories whose rooms are private by construction — never candidates for a public lock */
/* v4.78: Front Office and Clubs are Team Management and Team Rooms renamed */
const PRIVATE_CATEGORY_NAME = /^(staff\b|commissioners?\b|team management$|team rooms$|front office$|clubs$)/i;
/* v4.78: #scouting-links is retired (the layout removes it), so no board is kept today; #games and #league-moves are
   #game-scores and #transactions renamed, and #news and #member-departures left Information (whose lock covered them)
   for League, so they are kept read-only here */
const POST_ONLY_BOARDS = {};
const POST_ONLY_FEEDS = {
  "league-moves": ["commissioner"],
  "games": ["commissioner"],
  "news": ["commissioner"],
  "member-departures": ["commissioner"],
};
/* v4.78: the boards and feeds may be passed in the same way (no board exists today; the machinery stays for the next one) */
async function enforcePostOnlyBoards(guildChannels, roleId, sum, boards = POST_ONLY_BOARDS, feeds = POST_ONLY_FEEDS) {
  const specs = [
    ...Object.keys(boards).map((cname) => ({ cname, roles: boards[cname], posterAllow: BOARD_POSTER_ALLOW, key: "boardsLocked", types: [0] })),
    ...Object.keys(feeds).map((cname) => ({ cname, roles: feeds[cname], posterAllow: INFO_POSTER_ALLOW, key: "feedsLocked", types: [0, 5] })),
  ];
  /* a board or feed is a PUBLIC channel: a same-named room under a private category (the Staff
     department rooms once carried the plain name "transactions") must never be opened to the
     league by this lock */
  const privateCat = new Set((guildChannels || []).filter((c) => c.type === 4 && PRIVATE_CATEGORY_NAME.test(c.name || "")).map((c) => c.id));
  for (const spec of specs) {
    const { cname } = spec;
    const chan = (guildChannels || []).find((c) => c.name === cname && spec.types.includes(c.type) && !privateCat.has(c.parent_id));
    if (!chan) continue;                          // not created — nothing to enforce
    const posters = spec.roles.map((n) => roleId[n]).filter(Boolean);
    if (!posters.length) continue;                // roles not provisioned yet
    const ow = chan.permission_overwrites || [];
    const has = (id, allow, deny) => {
      const o = ow.find((x) => x.id === id);
      if (!o) return false;
      return (BigInt(o.allow || "0") & allow) === allow && (BigInt(o.deny || "0") & deny) === deny;
    };
    const everyoneOk = has(GUILD, BOARD_EVERYONE_ALLOW, BOARD_EVERYONE_DENY);
    const postersOk = posters.every((rid) => has(rid, spec.posterAllow, 0n));
    if (everyoneOk && postersOk) continue;        // already correct: no write
    /* keep any overwrite someone added deliberately (a muted member, a bot) — only the @everyone
       and poster entries are ours to state */
    const keep = ow.filter((o) => o.id !== GUILD && !posters.includes(o.id))
      .map((o) => ({ id: o.id, type: o.type, allow: String(o.allow || "0"), deny: String(o.deny || "0") }));
    const next = [
      { id: GUILD, type: 0, allow: String(BOARD_EVERYONE_ALLOW), deny: String(BOARD_EVERYONE_DENY) },
      ...posters.map((rid) => ({ id: rid, type: 0, allow: String(spec.posterAllow), deny: "0" })),
      ...keep,
    ];
    try {
      await dApi("PATCH", `/channels/${chan.id}`, { permission_overwrites: next });
      chan.permission_overwrites = next;
      sum[spec.key] = (sum[spec.key] || 0) + 1;
    } catch (e) { sum.errors.push({ postOnlyBoard: cname, error: String(e.message || e) }); }
  }
}

/* ---- club notices backstop (v2.42) ------------------------------------------------------------
   public.club_notify() writes club_notices; the always-on bot posts them into the club's private
   room within a second. If the bot is down, nothing else would ever deliver them — so every sweep
   posts whatever has sat unposted for 5 minutes, claiming each row on discord_post_log exactly the
   way the bot does, so the two lanes never double-post. */
const CLUB_NOTICE_BACKSTOP_MS = 5 * 60 * 1000;
const CLUB_NOTICE_BOOKKEEPING_TRIES = 3;
async function flushClubNotices(sum) {
  const before = new Date(Date.now() - CLUB_NOTICE_BACKSTOP_MS).toISOString();
  const rows = await sbGet(`club_notices?posted_at=is.null&created_at=lt.${encodeURIComponent(before)}&order=created_at.asc&limit=50`);
  if (!rows || !rows.length) return;
  const teamIds = Array.from(new Set(rows.map((r) => r.team_id)));
  const teams = await sbGet(`teams?id=in.(${teamIds.join(",")})&select=id,discord_channel_id`);
  const roomOf = Object.fromEntries((teams || []).map((t) => [t.id, t.discord_channel_id]));
  /* v6.03: a claim that is not released is a club notice this lane never retries, so a release that fails is recorded */
  const releaseClaim = async (ref) => {
    try {
      const r = await rfetch(`${SB_URL}/rest/v1/discord_post_log?kind=eq.club&ref=eq.${encodeURIComponent(ref)}`, { method: "DELETE", headers: { ...sbHead(), Prefer: "return=minimal" } });
      if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 140)}`);
    } catch (e) { sum.errors.push({ clubNoticeRelease: ref, error: String(e.message || e) }); }
  };
  for (const row of rows) {
    const room = roomOf[row.team_id];
    if (!room) { sum.clubNoticesNoRoom = (sum.clubNoticesNoRoom || 0) + 1; continue; }
    const ref = "club:" + row.id;
    const c = await rfetch(`${SB_URL}/rest/v1/discord_post_log`, { method: "POST", headers: { ...sbHead(), Prefer: "return=minimal" }, body: JSON.stringify({ kind: "club", ref }) });
    if (c.status !== 201) continue;                       // 409: the bot has it
    let actor = null;
    if (row.actor_profile_id) {
      try { const p = await sbGet(`profiles?id=eq.${row.actor_profile_id}&select=gamertag`); actor = p[0] && p[0].gamertag ? p[0].gamertag : null; } catch { /* fine */ }
    }
    let delivered = false;
    try {
      const r = await dApi("POST", `/channels/${room}/messages`, { embeds: [buildNoticeEmbed(row, actor)], allowed_mentions: { parse: [] } });
      if (!r || r.__notfound || !r.id) throw new Error("did not deliver");
      delivered = true;
    } catch (e) {
      /* An UNKNOWN outcome (timeout, 5xx) may well have been delivered. Releasing the claim would
         invite the bot to post it again, so the claim stays and the row says why; a definite
         refusal (4xx, a dead room) releases the claim so the next lane can try. */
      if (!(e && e.unknown)) await releaseClaim(ref);
      try { await sbPatch(`club_notices?id=eq.${row.id}`, { post_error: String(e.message || e).slice(0, 200) }); } catch { /* observability only */ }
      sum.errors.push({ clubNotice: row.id, error: String(e.message || e) });
      continue;
    }
    /* Discord accepted the message. From here the claim is NEVER released — releasing it after a
       failed bookkeeping write is exactly how the room got the same notice twice. The PATCH is
       retried a few times; if it still fails the claim stands, the row stays unposted for a human
       to see, and the summary carries the error. */
    sum.clubNoticesPosted = (sum.clubNoticesPosted || 0) + 1;
    let bookErr = null;
    for (let i = 0; i < CLUB_NOTICE_BOOKKEEPING_TRIES; i++) {
      try { await sbPatch(`club_notices?id=eq.${row.id}`, { posted_at: new Date().toISOString(), post_error: null }); bookErr = null; break; }
      catch (e) { bookErr = e; if (i + 1 < CLUB_NOTICE_BOOKKEEPING_TRIES) await new Promise((res) => setTimeout(res, 300 * (i + 1))); }
    }
    if (bookErr) {
      sum.clubNoticeBookkeeping = (sum.clubNoticeBookkeeping || 0) + 1;
      sum.errors.push({ clubNoticeBookkeeping: row.id, delivered, error: String(bookErr.message || bookErr) });
    }
  }
}

/* Read-only CATEGORIES (2026-09-13): every channel under Information — welcome, rules, schedule,
   standings, season-signups, news, website, announcements, member-departures, and whatever is added
   there next — is the league talking to its members, never the other way round. Nobody but the
   commissioners may post a message or open a thread in any of them; everyone reads. The category
   itself carries the same overwrites, so a channel created inside it inherits the lock before the
   next sweep re-asserts it. The bot is Administrator, so the feeds it writes are unaffected.
   Thread bits: CREATE_PUBLIC_THREADS 1<<35, CREATE_PRIVATE_THREADS 1<<36, SEND_MESSAGES_IN_THREADS 1<<38. */
const THREAD_BITS = (1n << 35n) | (1n << 36n) | (1n << 38n);
const INFO_EVERYONE_ALLOW = 66560n;                       /* VIEW + READ_HISTORY */
const INFO_EVERYONE_DENY = 2048n | THREAD_BITS;           /* SEND + every thread bit */
const INFO_POSTER_ALLOW = 51200n | THREAD_BITS;           /* SEND + EMBED + ATTACH + threads */
const READ_ONLY_CATEGORIES = { information: ["commissioner"] };
async function enforceReadOnlyCategories(guildChannels, roleId, sum) {
  for (const catName of Object.keys(READ_ONLY_CATEGORIES)) {
    const cat = (guildChannels || []).find((c) => c.type === 4 && new RegExp("^" + catName + "\\b", "i").test(c.name || ""));
    if (!cat) continue;                           // no such category — nothing to enforce
    const posters = READ_ONLY_CATEGORIES[catName].map((n) => roleId[n]).filter(Boolean);
    if (!posters.length) continue;                // the commissioner role is not provisioned yet
    const targets = [cat, ...(guildChannels || []).filter((c) => c.parent_id === cat.id && [0, 5, 15].includes(c.type))];
    for (const chan of targets) {
      const ow = chan.permission_overwrites || [];
      const has = (id, allow, deny) => {
        const o = ow.find((x) => x.id === id);
        if (!o) return false;
        return (BigInt(o.allow || "0") & allow) === allow && (BigInt(o.deny || "0") & deny) === deny;
      };
      /* Discord applies a role or member overwrite AFTER the @everyone one, so any other entry that
         ALLOWS a posting bit would quietly reopen the room (the Staff grant a recreated
         #announcements used to carry, a hand-added role). Those bits are stripped from every kept
         entry; everything else about it (a mute, a bot's view grant) stays as it is. */
      const POSTING = 2048n | THREAD_BITS;
      const others = ow.filter((o) => o.id !== GUILD && !posters.includes(o.id));
      const othersClean = others.every((o) => (BigInt(o.allow || "0") & POSTING) === 0n);
      if (has(GUILD, INFO_EVERYONE_ALLOW, INFO_EVERYONE_DENY) && posters.every((rid) => has(rid, INFO_POSTER_ALLOW, 0n)) && othersClean) continue;
      const keep = others.map((o) => ({ id: o.id, type: o.type, allow: String(BigInt(o.allow || "0") & ~POSTING), deny: String(o.deny || "0") }));
      const next = [
        { id: GUILD, type: 0, allow: String(INFO_EVERYONE_ALLOW), deny: String(INFO_EVERYONE_DENY) },
        ...posters.map((rid) => ({ id: rid, type: 0, allow: String(INFO_POSTER_ALLOW), deny: "0" })),
        ...keep,
      ];
      try {
        await dApi("PATCH", `/channels/${chan.id}`, { permission_overwrites: next });
        chan.permission_overwrites = next;
        sum.infoLocked = (sum.infoLocked || 0) + 1;
      } catch (e) { sum.errors.push({ readOnlyCategory: chan.name, error: String(e.message || e) }); }
    }
  }
}

/* The server's own join gate. HIGH = a new account must be in the guild ten minutes before it can
   post at all, which defeats the join-post-leave pattern outright. Raised by hand on 2026-08-08;
   re-asserted here so it cannot be quietly lowered. Never LOWERS a stricter setting the
   commissioner may have chosen (VERY HIGH = 4). */
const MIN_VERIFICATION_LEVEL = 3;
/* v4.73 (review of the Not Signed In role, 2026-11-30): Discord does not apply the verification level to a member who
   holds a role while server onboarding is off, and onboarding is off (v4.68). A role the sweep gives a brand-new account
   would let it post at once: Not Signed Up has opened that hole during every sign-up window since 2026-08, and Not Signed
   In, worn all year, would open it for good. So the sweep gives an unlinked member no role until they have been in the
   server as long as the gate makes them wait (HIGH and above: ten minutes), and never while Discord holds them as pending.
   shortcut: the hold enforces the gate's wait, not its verified-email check (Discord does not show bots a member's email
   status), so after ten minutes an account with an unverified email may post; revisit if ad accounts get through or if
   onboarding is turned on (then the level applies to role holders and the hold is belt and braces). */
const UNLINKED_ROLE_HOLD_MS = MIN_VERIFICATION_LEVEL >= 3 ? 10 * 60e3 : 0;
const heldAtGate = (mem, now) => !!(mem && (mem.pending === true
  || (UNLINKED_ROLE_HOLD_MS && !(Date.parse(mem.joined_at || "") <= now - UNLINKED_ROLE_HOLD_MS))));
async function enforceVerificationLevel(guild, sum) {
  const cur = guild && guild.verification_level;
  if (typeof cur !== "number" || cur >= MIN_VERIFICATION_LEVEL) return;
  try {
    await dApi("PATCH", `/guilds/${GUILD}`, { verification_level: MIN_VERIFICATION_LEVEL });
    sum.verificationRaised = `${cur} -> ${MIN_VERIFICATION_LEVEL}`;
  } catch (e) { sum.errors.push({ verificationLevel: String(e.message || e) }); }
}

async function ensureRoleOrder(guildRoles, teams, roleId, sum) {
  const byId = new Map(guildRoles.map((r) => [r.id, r]));
  // @everyone shares the guild id and integration-managed roles can't be moved at all
  const movable = (id) => { const r = byId.get(id); return !!r && r.id !== GUILD && !r.managed; };
  const uniq = (a) => [...new Set(a.filter(Boolean))];
  const idsOf = (names) => uniq(names.map((n) => roleId[String(n).toLowerCase()]));

  const office = idsOf(["commissioner", "staff"]).filter(movable);
  const club = uniq(teams.map((t) => t.discord_role_id)).filter(movable);
  const rest = uniq([
    ...idsOf(["owner", "general manager", "assistant general manager", "player", "free agent",
              "not signed up", "training camp", "center", "left wing", "right wing", "left defense", "right defense", "goalie"]),
    ...STAFF_DEPARTMENTS.map((d) => roleId[String(d.role).toLowerCase()]),
  ]).filter((id) => movable(id) && !club.includes(id) && !office.includes(id));

  const tiers = [rest, club, office];
  const all = tiers.flat();
  if (!club.length || all.length < 2) return;

  const slots = all.map((id) => byId.get(id).position).sort((a, b) => a - b);
  const byPos = (a, b) => byId.get(a).position - byId.get(b).position;  // keep each tier's own order
  const ordered = tiers.flatMap((t) => t.slice().sort(byPos));
  const moves = ordered.map((id, i) => ({ id, position: slots[i] }))
                       .filter((m) => byId.get(m.id).position !== m.position);

  if (moves.length) {
    const res = await dApi("PATCH", `/guilds/${GUILD}/roles`, moves);
    if (Array.isArray(res)) for (const r of res) { const cur = byId.get(r.id); if (cur) cur.position = r.position; }
    sum.roleOrderMoved = moves.length;
  }
  // The ?diag= endpoints can't be reached (Netlify refuses public HTTP on a scheduled function),
  // so leave the resulting order somewhere readable for whoever debugs the next colour complaint.
  try {
    await sbUpsertCfg("discord_role_order", JSON.stringify({
      tiers: "other < club < office",
      moved: moves.length,
      order: ordered.map((id) => `${byId.get(id).position}:${byId.get(id).name}`),
    }));
  } catch (e) { /* observability only — never fail the sync over it */ }
}

/* The guild slash commands, self-registered by the sweep. The old GET ?register=commands path
   still exists but Netlify refuses public HTTP to scheduled functions, so it can never run again —
   without this, a new command could be coded but never registered. The desired set is hashed into
   app_config (discord_cmds_hash) so steady-state sweeps cost zero Discord calls. */
const GUILD_COMMANDS = [
  /* v4.78: one name for the feature, drop-in (commissioner, 2026-12-01: "yes rename everything") */
  { name: "join", type: 1, description: "Join or start a drop-in game lobby. Run it in #drop-ins" },
  { name: "leave", type: 1, description: "Leave the drop-in sign-up sheet. Run it in #drop-ins" },
  { name: "captain", type: 1, description: "Volunteer as a captain. Run it in a full drop-in lobby's room" },
  { name: "kick", type: 1, description: "Captains: vote to kick a player from this drop-in lobby",
    options: [{ type: 6, name: "player", description: "Who to kick", required: true }] },
  { name: "delete", type: 1, description: "Vote to close this drop-in lobby. A majority of the lobby closes it" },
];
async function ensureGuildCommands(sum) {
  /* the marker only needs to CHANGE when the command set changes — the JSON itself is the
     simplest collision-free fingerprint and avoids importing crypto for a config stamp */
  const hash = JSON.stringify(GUILD_COMMANDS);
  try {
    const cur = await sbGet(`app_config?key=eq.discord_cmds_hash&select=value`);
    if (cur && cur[0] && cur[0].value === hash) return;
    const app = await dApi("GET", `/applications/@me`);
    const res = await dApi("PUT", `/applications/${app.id}/guilds/${GUILD}/commands`, GUILD_COMMANDS);
    await sbUpsertCfg("discord_cmds_hash", hash);
    sum.commandsRegistered = (res || []).map((c) => c.name);
  } catch (e) { sum.errors.push({ commands: String(e.message || e) }); }
}

async function ensureStaffDepartments(guildChannels, guildRoles, roleId, roleNameById, sum) {
  const commish = roleId["commissioner"], staff = roleId["staff"];
  if (!commish || !staff) return; // office roles not provisioned yet — next run
  const ALLOW = "68608";
  // (a) a Discord role per department
  for (const d of STAFF_DEPARTMENTS) {
    if (roleId[d.role.toLowerCase()]) continue;
    try {
      const created = await dApi("POST", `/guilds/${GUILD}/roles`, { name: d.role, mentionable: true, permissions: rolePermissionsAtBirth(d.role, guildRoles) });
      if (created && created.id) { roleId[d.role.toLowerCase()] = created.id; roleNameById[created.id] = d.role; guildRoles.push(created); sum.rolesCreated = (sum.rolesCreated || 0) + 1; }
    } catch (e) { sum.errors.push({ deptRole: d.role, error: String(e.message || e) }); }
  }
  // (b) the Staff category (created office-private if it doesn't exist)
  let cat = guildChannels.find((c) => c.type === 4 && /^staff\b/i.test(c.name || ""));
  if (!cat) {
    try {
      cat = await dApi("POST", `/guilds/${GUILD}/channels`, { name: "Staff", type: 4,
        permission_overwrites: [{ id: GUILD, type: 0, deny: "1024", allow: "0" },
          { id: commish, type: 0, allow: ALLOW, deny: "0" }, { id: staff, type: 0, allow: ALLOW, deny: "0" }] });
      guildChannels.push(cat); sum.staffCatCreated = 1;
    } catch (e) { sum.errors.push({ staffCat: String(e.message || e) }); return; }
  }
  // (c) one private room per department — visible to that department + the commissioners. The grant
  //     goes in the SAME create call as the @everyone deny, so the room is never briefly public.
  for (const d of STAFF_DEPARTMENTS) {
    const rid = roleId[d.role.toLowerCase()];
    if (!rid) continue;
    if (guildChannels.find((c) => c.name === d.channel && c.parent_id === cat.id)) continue;
    // a room created under a prior name (e.g. before a rename to dodge a public channel clash) is
    // renamed in place rather than duplicated
    if (d.alt) {
      const old = guildChannels.find((c) => d.alt.includes(c.name) && c.parent_id === cat.id);
      if (old) {
        try { await dApi("PATCH", `/channels/${old.id}`, { name: d.channel, topic: d.topic }); old.name = d.channel; sum.deptChansRenamed = (sum.deptChansRenamed || 0) + 1; continue; }
        catch (e) { sum.errors.push({ deptRename: d.channel, error: String(e.message || e) }); }
      }
    }
    try {
      const ch = await dApi("POST", `/guilds/${GUILD}/channels`, { name: d.channel, type: 0, parent_id: cat.id, topic: d.topic,
        permission_overwrites: [{ id: GUILD, type: 0, deny: "1024", allow: "0" },
          { id: commish, type: 0, allow: ALLOW, deny: "0" }, { id: rid, type: 0, allow: ALLOW, deny: "0" }] });
      if (ch && ch.id) { guildChannels.push(ch); sum.deptChansCreated = (sum.deptChansCreated || 0) + 1; }
    } catch (e) { sum.errors.push({ deptChan: d.channel, error: String(e.message || e) }); }
  }
}

/* v463: lifted out of the sweep body unchanged apart from the #free-agency audience below, so a test can drive it. */
async function lockAudienceChannels(guildChannels, roleId, marketOn, sum) {
  // #trade-block and #free-agency self-heal to their intended audience if @everyone view ever
  // gets re-added. They are NOT the same audience: #trade-block is team management only, but
  // #free-agency exists for free agents AND clubs to talk deals, so the Free Agent role must be
  // able to see it — locking it to management hid the channel from the very people it is for.
  const MGMT_ALLOW = "68608";   // VIEW_CHANNEL(1024)+SEND_MESSAGES(2048)+READ_HISTORY(65536)
  const mgmtRoleIds = ["owner", "general manager", "assistant general manager", "commissioner"].map((n) => roleId[n]).filter(Boolean);
  const faRoleId = roleId["free agent"];
  /* v463 (commissioner, 2026-11-23: "#free-agency becomes the training camp pool channel"; Rule S2.5: the training camp
     channel is "open only to league staff, club management and the training camp pool"): in a season the market runs,
     the channel's audience is the office (Commissioner and Staff), the three seat roles and Training Camp, and Free
     Agent's view comes off, so a signed-up player outside the pool no longer reads it. In any other season the audience
     is the one above, unchanged. Unknown (marketOn null: the read failed) leaves the channel exactly as it is this run. */
  const poolAudience = [...mgmtRoleIds, roleId["staff"], roleId["training camp"]].filter(Boolean);
  /* v4.78: #free-agency is #training-camp (the layout renames it in place, keeping its overwrites) */
  const CHANNEL_AUDIENCE = { "trade-block": mgmtRoleIds };
  if (marketOn === true) CHANNEL_AUDIENCE["training-camp"] = poolAudience;
  else if (marketOn === false) CHANNEL_AUDIENCE["training-camp"] = [...mgmtRoleIds, faRoleId].filter(Boolean);
  const CHANNEL_DROP = { "training-camp": marketOn === true && faRoleId ? [faRoleId] : [] };
  for (const cname of Object.keys(CHANNEL_AUDIENCE)) {
    const allowIds = CHANNEL_AUDIENCE[cname];
    const chan = guildChannels.find((c) => c.name === cname && c.type === 0);
    if (!chan || !allowIds.length) continue;
    const ow = chan.permission_overwrites || [];
    const everyone = ow.find((o) => o.id === GUILD);
    const hidden = everyone && (BigInt(everyone.deny || "0") & 1024n) === 1024n;
    // Fast-path skip only when it's hidden from @everyone AND every intended role can already
    // view it — otherwise a missing role allow (e.g. Free Agent) would never be healed.
    const allAllowed = allowIds.every((rid) => {
      const o = ow.find((x) => x.id === rid);
      return o && (BigInt(o.allow || "0") & 1024n) === 1024n;
    });
    const drops = (CHANNEL_DROP[cname] || []).filter((rid) => ow.some((o) => o.id === rid));
    if (hidden && allAllowed && !drops.length) continue;
    try {
      // Grant the audience FIRST, then deny @everyone — never deny-then-stop, or a mid-sweep
      // failure would leave the channel hidden from everyone including its own audience.
      for (const rid of allowIds) await dApi("PUT", `/channels/${chan.id}/permissions/${rid}`, { type: 0, allow: MGMT_ALLOW, deny: "0" });
      await dApi("PUT", `/channels/${chan.id}/permissions/${GUILD}`, { type: 0, deny: "1024", allow: "0" });
      /* last, once the new audience can already read it: the old audience's overwrite comes off */
      for (const rid of drops) { await dApi("DELETE", `/channels/${chan.id}/permissions/${rid}`); sum.channelViewDropped = (sum.channelViewDropped || 0) + 1; }
      sum.mgmtLocked = (sum.mgmtLocked || 0) + 1;
    } catch (e) { sum.errors.push({ lockChannel: cname, error: String(e.message || e) }); }
  }
}

/* ---- the two member passes ------------------------------------------------------------------
   Pass 1 walks every site profile with a Discord id; pass 2 walks every guild member the first
   pass did not cover. Both take `ctx` (everything the sweep loaded) and `outOfTime()`, and stop
   the moment it answers true: a Netlify scheduled function has 30 seconds, and a pass that needs
   hundreds of PATCH /members (registration opening, a ban wave, the bot down through draft day)
   used to be killed mid-loop with nothing written — a fresh heartbeat beside a stale ok:true. A
   pass cut short is recorded as partial with the count left; the next tick continues, and since
   a member who needs nothing costs no request, the passes converge across ticks. */
const MEMBER_PASS_BUDGET_MS = 18000;
/* v4.74, the Discord-conduct timeout (Rule 7.7): Discord refuses a timeout more than 28 days ahead, so the longest one set
   is five minutes under that; it is renewed once less than 21 days are left (one request a week for a suspension with
   no fixed end); TIMEOUT_OPEN marks a board row with no ends_at (a game count or a season). */
const TIMEOUT_MAX_MS = 28 * 864e5 - 5 * 60e3;
const TIMEOUT_RENEW_MS = 21 * 864e5;
const TIMEOUT_OPEN = "open";
/* v4.75: an account Discord refuses to time out (the server owner, an Administrator such as the Commissioner role, a top
   role at or above the bot's, or no Moderate Members) is asked again this often, and said once, not every tick */
const TIMEOUT_REFUSAL_RETRY_MS = 6 * 3600e3;
const TIMEOUTS_KEY = "discord_timeouts_applied";

/* v4.75 (the v4.74 review, commissioner 2026-12-01: "Yes, send fixes"): the timeout ledger, keyed by MEMBER then account.
   v4.74 keyed it by the linked Discord account alone, so a member who switched accounts (switch_discord_account) left
   the old one muted, never renewed and never cleared (review #6). Shape: { v: 2, byProfile: { <profile_id>: {
   <discord_id>: { until, prior, refused? } } } }. until is the timeout the job set (or is about to set: it is written
   first); prior is a moderator's timeout that was already on the account the first time, put back at the end (#20);
   refused is Discord's last refusal (#9). A v4.74 ledger ({ <discord_id>: until }) is read into this shape: each entry
   goes to the member linked to that account now, else to "?" (no member, so it is cleared like a lifted one). */
function readTimeoutLedger(raw, links) {
  const parsed = JSON.parse(raw || "{}") || {};
  if (parsed.v === 2) return { v: 2, byProfile: parsed.byProfile || {} };
  const pidOf = new Map((links || []).filter((l) => l.discord_id).map((l) => [String(l.discord_id), l.profile_id]));
  const out = { v: 2, byProfile: {} };
  for (const [did, until] of Object.entries(parsed)) {
    const pid = pidOf.get(did) || "?";
    (out.byProfile[pid] = out.byProfile[pid] || {})[did] = { until: String(until), prior: null };
  }
  return out;
}
/* a CHECKED write (sbPost throws on any non-2xx). v4.74 saved it through sbUpsertCfg, which never reads the answer, once
   after the whole pass: a refused save reported ok and the job lost track of a timeout it had set (review #5) */
async function saveTimeoutLedger(ledger) {
  await sbPost("app_config", { key: TIMEOUTS_KEY, value: JSON.stringify(ledger), updated_at: new Date().toISOString() },
    "resolution=merge-duplicates,return=minimal");
}
/* v3.51 + v4.74 + v4.75: the Discord-conduct timeout (Rule 7.7), its own pass. In v4.74 it was the first write inside each
   member's sync, so a refusal threw past that member's name, avatar and role sync every tick (review #9). Here:
   1) every member on discord_timeout_board(): the account linked now AND every account the ledger holds for them is
      timed out, renewed once less than TIMEOUT_RENEW_MS is left, to the suspension's end or TIMEOUT_MAX_MS;
   2) every member in the ledger no longer on the board (served or lifted): each account's timeout the job set is put
      back to the moderator's earlier one if it still runs, else cleared; a later, longer one a moderator set is left.
   An account not in the server keeps its entry (Discord keeps a timeout across leave and rejoin) and is handled when it
   is back. A refusal is recorded and asked again after TIMEOUT_REFUSAL_RETRY_MS; any other failure is said and retried
   next tick. ctx.timeoutUntil or ctx.timeoutLedger null (a failed read, said where it happened) skips the pass. */
/* v5.20 (commissioner, 2026-12-09: "read the roles so you can automatically allow him to act as an non-suspended member
   like signing up for the season and whatnot"): a member buys out a suspension or an expulsion with a buy-out role
   (Rule 7.2). Every member wearing a role named in app_config.discord_buyout_roles ({"<role id>": 1 | 2 | "any"}) is
   sent to public.sync_suspension_buyouts, which owns the rest: the purchase ledger, the lift, the member's notice and
   the announcement. Only a census that loaded whole is read, so a partial list never looks like a role taken away. A
   missing or empty role map throws (said in sum.errors), and each member the database could not act on comes back as
   an error too, never a skip. */
async function syncBuyouts(memberById, memberListOk, sum) {
  if (!memberListOk) { sum.buyouts = "waiting: the member list did not load on this tick"; return; }
  const row = (await sbGet("app_config?key=eq.discord_buyout_roles&select=value"))[0];
  const map = row && row.value ? (typeof row.value === "string" ? JSON.parse(row.value) : row.value) : null;
  const ids = new Set(Object.keys(map || {}));
  if (!ids.size) throw new Error("app_config discord_buyout_roles is not set: no buy-out role is known");
  const holders = [];
  for (const [did, mm] of memberById) {
    for (const rid of mm.roles || []) if (ids.has(String(rid))) holders.push({ discord_id: did, role_id: String(rid) });
  }
  if (!holders.length) { sum.buyouts = { holders: 0 }; return; }
  const r = (await sbPost("rpc/sync_suspension_buyouts", { p_holders: holders }, "return=representation")) || {};
  sum.buyouts = { holders: r.holders, unlinked: r.unlinked,
    redeemed: (r.redeemed || []).map((x) => `${x.kind}: ${x.member}${x.quiet ? " (quiet)" : ""}`),
    waiting: (r.waiting || []).map((x) => `${x.member} needs ${x.needs}`) };
  for (const err of r.errors || []) sum.errors.push({ buyout: String(err).slice(0, 200) });
}

async function syncTimeouts(ctx, sum) {
  const { links, memberById, memberListOk, timeoutUntil, timeoutLedger: L, suspensionHeld: held } = ctx;
  if (!timeoutUntil || !L) return;
  const now = Date.now(), book = L.byProfile;
  const linkOf = new Map((links || []).filter((l) => l.discord_id).map((l) => [l.profile_id, String(l.discord_id)]));
  /* v5.98: whoever wears Discord Suspension without this sweep having given it (a hand role: suspensionHolds) is held with
     no end, beside the board, under their member's key, else "did:<account>"; a hand role outlasts the board's end date.
     v6.22: and so is whoever wears Messaging Disabled.
     held is null when the wearers could not be read this tick, and then no timeout a hand role holds (an entry marked
     role) is let go. wantedBy names the key that wants each account, so a timeout passing from one key to another (a
     hand wearer who links an account, a member serving a suspension and held by hand) is handed over, never cleared and
     set again; ownElsewhere finds the job's own entry under another key, so its timeout is never kept as a moderator's. */
  const wanted = new Map(timeoutUntil);
  if (held) for (const key of held.keys()) wanted.set(key, TIMEOUT_OPEN);
  const wantedBy = new Map();
  const ownElsewhere = (did, key) => {
    for (const k of Object.keys(book)) if (k !== key && book[k][did] && book[k][did].until) return book[k][did];
    return null;
  };
  const member = async (did) => {
    if (memberListOk) return memberById.get(did) || null;
    const m = await dApi("GET", `/guilds/${GUILD}/members/${did}`);
    return m && !m.__notfound ? m : null;
  };
  const untilOf = (mem) => (mem.communication_disabled_until ? Date.parse(mem.communication_disabled_until) : 0);
  const patch = (did, iso) => dApi("PATCH", `/guilds/${GUILD}/members/${did}`, { communication_disabled_until: iso });
  const isRefusal = (err) => !!err && err.status >= 400 && err.status < 500;
  const said = (did, r) => (sum.timeoutRefused = sum.timeoutRefused || []).push({ discord_id: did, status: r.status, code: r.code, since: r.at });
  const waiting = (e) => !!(e && e.refused && now - Date.parse(e.refused.at) < TIMEOUT_REFUSAL_RETRY_MS);
  let dirty = false;
  const refuse = (pid, did, err) => {
    const e = book[pid][did] = book[pid][did] || {}, first = !e.refused;
    e.refused = { at: new Date(now).toISOString(), status: err.status, code: err.code == null ? null : err.code };
    said(did, e.refused);
    if (first) sum.errors.push({ timeoutRefused: did, error: String(err.message || err).slice(0, 200) });
    dirty = true;
  };

  for (const [pid, want] of wanted) {
    const accounts = new Set(Object.keys(book[pid] || {}));
    if (linkOf.has(pid)) accounts.add(linkOf.get(pid));
    if (held && held.has(pid)) accounts.add(held.get(pid));
    for (const did of accounts) {
      if (!wantedBy.has(did)) wantedBy.set(did, pid);
      const byHand = held ? held.has(pid) : null, e0 = book[pid] && book[pid][did];
      if (e0 && byHand !== null && !!e0.role !== byHand) { if (byHand) e0.role = true; else delete e0.role; dirty = true; }
      const had = book[pid] && book[pid][did] ? { ...book[pid][did] } : null;
      if (waiting(had)) { said(did, had.refused); continue; }
      let mem;
      try { mem = await member(did); } catch (err) { sum.errors.push({ timeout: did, error: String(err.message || err) }); continue; }
      if (!mem) continue;
      const cur = untilOf(mem), end = want === TIMEOUT_OPEN ? Infinity : Date.parse(want);
      if (!(cur < Math.min(end, now + TIMEOUT_RENEW_MS) - 60e3)) continue;
      const until = new Date(Math.min(end, now + TIMEOUT_MAX_MS)).toISOString();
      /* written BEFORE the call, so a lost answer or a worker stopped mid-run still leaves the job knowing its own
         timeout. The timeout already on the account the first time is a moderator's: kept as prior, put back at the end */
      const other = had ? null : ownElsewhere(did, pid), theirs = !!other && Math.abs(Date.parse(other.until) - cur) <= 60e3;
      (book[pid] = book[pid] || {})[did] = { until,
        prior: had ? had.prior || null : theirs ? other.prior || null : cur > now ? new Date(cur).toISOString() : null,
        ...((byHand === null ? !!(had && had.role) : byHand) ? { role: true } : {}) };
      try { await saveTimeoutLedger(L); dirty = false; }
      catch (err) {
        if (had) book[pid][did] = had; else delete book[pid][did];
        sum.errors.push({ timeoutsLedger: String(err.message || err) });
        return;   // nothing more is set until the ledger can record it
      }
      try {
        const res = await patch(did, until);
        if (!(res && res.__notfound)) sum.timedOut = (sum.timedOut || 0) + 1;   // a 404: left just now; the entry waits for their return
        /* v5.98: the census follows, so a second key wanting this account this tick (a member serving a suspension and a
           hand role) sees the timeout just set: no second call, and the job's own timeout is never kept as a moderator's */
        if (!(res && res.__notfound)) mem.communication_disabled_until = until;
      } catch (err) {
        if (isRefusal(err)) { if (had) book[pid][did] = had; else delete book[pid][did]; refuse(pid, did, err); }
        else sum.errors.push({ timeout: did, error: String(err.message || err) });   // may have landed: the entry stands
      }
    }
  }

  /* v5.98: an entry passes to the key that still wants its account, keeping the later end and the moderator's earlier
     timeout, and is marked role when a hand role holds that key */
  const handOff = (from, did, to) => {
    const e = book[from][did], t = (book[to] = book[to] || {})[did];
    if (!t) book[to][did] = e;
    else {
      if (Date.parse(e.until) > Date.parse(t.until || 0)) t.until = e.until;
      if (!t.prior && e.prior) t.prior = e.prior;
    }
    if (held) { if (held.has(to)) book[to][did].role = true; else delete book[to][did].role; }
    delete book[from][did]; dirty = true;
  };
  /* served or lifted: clear the timeout this sync set, and only that one (v3.51), or put back the moderator's it replaced (v4.75) */
  for (const pid of Object.keys(book)) {
    if (wanted.has(pid)) continue;
    for (const did of Object.keys(book[pid])) {
      const e = book[pid][did], mine = e.until ? Date.parse(e.until) : 0;
      if (!(mine > now)) { delete book[pid][did]; dirty = true; continue; }   // ran out on its own, or was never set
      if (e.role && !held) continue;   // v5.98: a hand role's hold, on a tick that could not read who wears it
      if (wantedBy.has(did)) { handOff(pid, did, wantedBy.get(did)); continue; }
      if (waiting(e)) { said(did, e.refused); continue; }
      try {
        const mem = await member(did);
        if (!mem) continue;
        const cur = untilOf(mem);
        if (cur > now && cur <= mine + 60e3) {
          const prior = e.prior && Date.parse(e.prior) > now + 60e3 ? e.prior : null;
          const res = await patch(did, prior);
          if (res && res.__notfound) continue;
          mem.communication_disabled_until = prior;   // v5.98: the census follows (above)
          if (prior) sum.timeoutRestored = (sum.timeoutRestored || 0) + 1; else sum.timeoutCleared = (sum.timeoutCleared || 0) + 1;
        }
        delete book[pid][did]; dirty = true;
      } catch (err) {
        if (isRefusal(err)) refuse(pid, did, err); else sum.errors.push({ timeout: did, error: String(err.message || err) });
      }
    }
  }
  for (const pid of Object.keys(book)) if (!Object.keys(book[pid]).length) { delete book[pid]; dirty = true; }
  if (dirty) { try { await saveTimeoutLedger(L); } catch (err) { sum.errors.push({ timeoutsLedger: String(err.message || err) }); } }
}
/* v5.98 (commissioner, 2026-12-20: "create a "Discord Suspension" role for players suspended for discord related issues
   like slurs or vulgar language that does not allow them to send messages in any league discord channel."): the role
   (shared/roles.mjs DISCORD_SUSPENSION says why the role is a label and a timeout does the silencing).
   1. syncSuspensionRole gives it to the linked account of every member on discord_timeout_board() (a running
      Discord-conduct suspension, Rule 7.7) who is in the server without it, and takes it back from each account it
      gave it to once that member is off the board (served or lifted). What it gave is kept in app_config
      discord_suspension_roles_given ({ v: 1, byAccount: { <discord_id>: { pid, at } } }), saved with a checked write
      BEFORE the role is given, so a lost answer never leaves a role nobody takes back. One role at a time (PUT or
      DELETE on that role), so no other role is touched, and the census is updated as it goes, so the member passes
      after it (which write a member's whole role list) keep what it did. A member inside the join wait (heldAtGate)
      gets it once past it: the timeout already silences them, and any role given sooner skips that wait.
   2. A role it did not give (the league office gave it by hand, to anyone) is never taken back by code:
      suspensionHolds lists those wearers, and syncTimeouts holds each in the timeout until the role comes off by hand.
   3. Nothing moves on a tick whose census, league inputs, board, ledger or role id did not load (each said where it
      failed), and a hand role's hold is kept through such a tick (syncTimeouts). */
const SUSP_ROLE_KEY = "discord_suspension_role_id";
const SUSP_GIVEN_KEY = "discord_suspension_roles_given";
function readSuspensionGiven(raw) {
  const parsed = raw ? JSON.parse(raw) : { v: 1, byAccount: {} };
  if (!parsed || parsed.v !== 1 || !parsed.byAccount || typeof parsed.byAccount !== "object") throw new Error(`app_config ${SUSP_GIVEN_KEY} is not a v1 ledger`);
  return { v: 1, byAccount: parsed.byAccount };
}
async function saveSuspensionGiven(given) {
  await sbPost("app_config", { key: SUSP_GIVEN_KEY, value: JSON.stringify(given), updated_at: new Date().toISOString() },
    "resolution=merge-duplicates,return=minimal");
}
/* the accounts wearing Discord Suspension that this sweep did not give it to, and (v6.22) every account wearing Messaging
   Disabled, keyed for syncTimeouts: the linked member, else "did:<account>". One hold for a wearer of both, so taking one
   role off leaves the other's. null when they cannot be known this tick (no whole census, either role id, or no ledger) */
function suspensionHolds({ memberById, memberListOk, roleId, links, suspensionGiven }) {
  const susp = roleId && roleId[DISCORD_SUSPENSION], silent = roleId && roleId[MESSAGING_DISABLED];
  if (!memberListOk || !susp || !silent || !suspensionGiven) return null;
  const pidOf = new Map((links || []).filter((l) => l.discord_id).map((l) => [String(l.discord_id), l.profile_id]));
  const holds = new Map();
  for (const [did, mem] of memberById) {
    if (!wearsOrOwed(mem, silent) && (!wearsOrOwed(mem, susp) || suspensionGiven.byAccount[did])) continue;
    holds.set(pidOf.get(did) || "did:" + did, did);
  }
  return holds;
}
/* v6.22: the roles the league office gives by hand in Discord, each found, made, kept on file and given back the same way:
   [its logical key in the sweep's role map (shared/roles.mjs), the name it is made with, the app_config key of its id] */
const TAG_ROLE_KEY = "discord_disabled_tagging_role_id";   /* the key keeps the role's first name: /kick reads it too */
const SILENT_ROLE_KEY = "discord_messaging_disabled_role_id";
const HAND_ROLES = [[TAGGING_DISABLED, "Tagging Disabled", TAG_ROLE_KEY], [MESSAGING_DISABLED, "Messaging Disabled", SILENT_ROLE_KEY],
  [DISCORD_SUSPENSION, "Discord Suspension", SUSP_ROLE_KEY]];
/* v6.22 (commissioner, 2026-12-29: "disallows the user from sending any messages in the server whatsoever"): Discord takes
   every role off a member who leaves, so leaving and coming back shed a role only the office may take off, and the timeout
   with it. The wearers of each hand role are kept in app_config discord_hand_roles_kept ({ <logical key>: { <discord_id>:
   <joined_at> } }), with the join date Discord shows for them:
   - wearing the role: written down with their join date;
   - without it, same join date: the office took it off, so the entry goes;
   - without it, another join date: they left and came back, so the role goes back on (that one role, PUT) once they are past
     the join wait (heldAtGate, like every role). Until it is on (the wait, a refused call, a run whose league inputs failed)
     the member is marked owed it, and counts as a wearer (wearsOrOwed): their timeout stays and Can Tag stays off;
   - not in the server: the entry waits.
   A Discord Suspension this sweep gave (suspensionGiven) is syncSuspensionRole's, which gives and takes it by the board.
   Runs before the timeout pass. A failed read throws: who is owed a role is then unknown, so the caller lets no hand hold
   go on that tick. */
const HAND_KEPT_KEY = "discord_hand_roles_kept";
const wearsOrOwed = (mem, rid) => (mem.roles || []).includes(rid) || (mem.owed || []).includes(rid);
async function keepHandRoles({ memberById, memberListOk, inputsOk, roleId, suspensionGiven }, sum) {
  if (!memberListOk) return;
  const row = (await sbGet(`app_config?key=eq.${HAND_KEPT_KEY}&select=value`))[0];
  const kept = row && row.value ? JSON.parse(row.value) : {};
  const before = JSON.stringify(kept), now = Date.now();
  for (const [logical, name] of HAND_ROLES) {
    const rid = roleId[logical], ours = logical === DISCORD_SUSPENSION ? suspensionGiven && suspensionGiven.byAccount : {};
    if (!rid || !ours) continue;   // no such role this run, or no telling whose it is: both said where it happened
    const book = kept[logical] = kept[logical] || {};
    for (const [did, mem] of memberById) {
      const joined = String(mem.joined_at || "");
      if (ours[did]) { delete book[did]; continue; }
      if ((mem.roles || []).includes(rid)) { book[did] = joined; continue; }
      if (!(did in book)) continue;
      if (book[did] === joined) { delete book[did]; continue; }
      mem.owed = [...(mem.owed || []), rid];
      if (!inputsOk || heldAtGate(mem, now)) continue;
      try {
        const res = await dApi("PUT", `/guilds/${GUILD}/members/${did}/roles/${rid}`);
        if (res && res.__notfound) continue;   // left again mid-sweep
        mem.roles = [...(mem.roles || []), rid]; book[did] = joined;
        sum.handRolesPutBack = (sum.handRolesPutBack || 0) + 1;
      } catch (e) { sum.errors.push({ handRoles: `${name} did not go back on a member who left and returned (${did})`, error: String(e.message || e) }); }
    }
  }
  sum.handRoles = Object.fromEntries(HAND_ROLES.map(([logical, name]) => [name, Object.keys(kept[logical] || {}).length]));
  if (JSON.stringify(kept) !== before) await sbUpsertCfg(HAND_KEPT_KEY, JSON.stringify(kept)).catch(cfgNotSaved(sum, HAND_KEPT_KEY));
}
async function syncSuspensionRole(ctx, sum) {
  const { links, memberById, memberListOk, inputsOk, roleId, timeoutUntil, suspensionGiven: G } = ctx;
  /* no whole census, or a run whose league inputs failed (reported once, as "inputs"): no role moves, like every role */
  if (!(inputsOk && memberListOk)) return;
  if (!timeoutUntil || !G) return;   // a failed read of the board or the ledger, said where it happened
  const rid = roleId && roleId[DISCORD_SUSPENSION];
  if (!rid) { sum.errors.push({ suspensionRole: "the Discord Suspension role is missing, so nobody was given it or relieved of it" }); return; }
  const linkOf = new Map((links || []).filter((l) => l.discord_id).map((l) => [l.profile_id, String(l.discord_id)]));
  const wears = (mem) => (mem.roles || []).includes(rid);
  const now = Date.now(), give = [];
  for (const pid of timeoutUntil.keys()) {
    const did = linkOf.get(pid), mem = did ? memberById.get(did) : null;
    /* not in the server (given when they are back), inside the join wait, or wearing it already (given, or by hand, or
       owed back by hand, v6.22) */
    if (!mem || heldAtGate(mem, now) || wearsOrOwed(mem, rid)) continue;
    give.push([did, pid, mem]);
  }
  if (give.length) {
    const before = JSON.stringify(G.byAccount);
    for (const [did, pid] of give) G.byAccount[did] = { pid, at: new Date(now).toISOString() };
    try { await saveSuspensionGiven(G); }
    catch (e) { G.byAccount = JSON.parse(before); sum.errors.push({ suspensionRoleLedger: String(e.message || e) }); return; }
    for (const [did, , mem] of give) {
      try {
        const res = await dApi("PUT", `/guilds/${GUILD}/members/${did}/roles/${rid}`);
        if (res && res.__notfound) continue;   // left mid-sweep: the entry waits for their return
        mem.roles = [...(mem.roles || []), rid];
        sum.suspensionRoleGiven = (sum.suspensionRoleGiven || 0) + 1;
      } catch (e) { sum.errors.push({ suspensionRole: `Discord Suspension was not given to a suspended member (${did})`, error: String(e.message || e) }); }
    }
  }
  let dirty = false;
  for (const [did, e] of Object.entries(G.byAccount)) {
    if (timeoutUntil.has(e.pid) && linkOf.get(e.pid) === did) continue;   // still serving, on this account
    const mem = memberById.get(did);
    try {
      if (mem && wears(mem)) {
        const res = await dApi("DELETE", `/guilds/${GUILD}/members/${did}/roles/${rid}`);
        if (!(res && res.__notfound)) sum.suspensionRoleTaken = (sum.suspensionRoleTaken || 0) + 1;
        mem.roles = (mem.roles || []).filter((r) => r !== rid);
      }
      delete G.byAccount[did]; dirty = true;   // not in the server: Discord took every role when they left
    } catch (err) { sum.errors.push({ suspensionRole: `Discord Suspension did not come off a member whose suspension ended (${did})`, error: String(err.message || err) }); }
  }
  if (dirty) { try { await saveSuspensionGiven(G); } catch (e) { sum.errors.push({ suspensionRoleLedger: String(e.message || e) }); } }
}
function cutShort(sum, left) {
  sum.partial = true;
  sum.membersLeft = (sum.membersLeft || 0) + left;
}
async function syncLinkedMembers(ctx, sum, outOfTime) {
  const { links, bannedIds, guildBans, memberById, memberListOk, markGuild, avatarById, tagOwner, inputsOk,
    roleId, teamRoleId, registered, playing, regOpen, mgmtRoleByProfile, deptByProfile, posOf, rfa, rookies, camp, managedIds, pool, committeesOn, committeeSeats } = ctx;
  const linked = links.filter((m) => m.discord_id);
  for (let i = 0; i < linked.length; i++) {
    if (outOfTime()) { cutShort(sum, linked.length - i); return; }
    const m = linked[i];
    try {
      // banned players are removed from the server and kept out (no return)
      if (bannedIds.has(m.profile_id)) {
        if (!guildBans.has(String(m.discord_id))) {
          const res = await dApi("PUT", `/guilds/${GUILD}/bans/${m.discord_id}`, { delete_message_seconds: 0 }, LEAGUE_BAN_REASON);
          if (!(res && res.__notfound)) sum.banned = (sum.banned || 0) + 1;
        }
        await markGuild(m.profile_id, false);
        continue;
      }
      // not banned on the site but still banned on Discord → lift it (site Unban made real), but ONLY a ban the league
      // placed (v6.21): a ban placed by hand in Discord, or before v6.21, is never overridden and is only counted
      if (guildBans.has(String(m.discord_id))) {
        if (guildBans.get(String(m.discord_id)) === LEAGUE_BAN_REASON) {
          await dApi("DELETE", `/guilds/${GUILD}/bans/${m.discord_id}`, undefined, "Expulsion lifted on the site");
          guildBans.delete(String(m.discord_id));
          sum.unbanned = (sum.unbanned || 0) + 1;
        } else sum.bansKept = (sum.bansKept || 0) + 1;
      }
      // read from the bulk listing; only fall back to a single fetch if that listing failed
      const mem = memberListOk
        ? (memberById.get(String(m.discord_id)) || { __notfound: true })
        : await dApi("GET", `/guilds/${GUILD}/members/${m.discord_id}`);
      if (mem.__notfound) { sum.notInServer++; await markGuild(m.profile_id, false); continue; }
      sum.checked++;
      await markGuild(m.profile_id, true);

      /* the Discord-conduct timeout (v3.51, v4.74) is its own pass since v4.75: syncTimeouts, run before this one */

      // (1) username sync — site gamertag follows Discord display name. Two refusals: never an
      // empty name (a nick of spaces would blank the tag the whole site keys on), and never a
      // tag another profile already holds in any case — the unique index is case-sensitive, the
      // site is not, so "SNIPER" beside "Sniper" would be two players nothing can tell apart.
      //
      // v3.22 (commissioner): "Their display name is only their discord name." This read
      // mem.nick FIRST, so a per-server nickname silently became the name the whole league saw,
      // on the roster, in the box scores and in the directory. It is the DISCORD name now, and a
      // nickname is ignored whoever set it. discordName() below is the one definition; its twin
      // lives in bot/handlers.mjs and the two must not drift.
      const disp = discordName(mem);
      if (disp && disp !== m.gamertag) {
        const holder = tagOwner.get(disp.toLowerCase());
        if (holder && holder !== m.profile_id) {
          sum.renameCollisions = (sum.renameCollisions || 0) + 1;
        } else {
          await sbPatch(`profiles?id=eq.${m.profile_id}`, { gamertag: disp });
          if (m.gamertag) tagOwner.delete(String(m.gamertag).trim().toLowerCase());
          tagOwner.set(disp.toLowerCase(), m.profile_id);
          m.gamertag = disp;
          sum.renamed++;
        }
      }
      // (1b) store the Discord @handle so the commissioner directory can show it
      const handle = mem.user && mem.user.username;
      if (handle && handle !== m.discord_username) { await sbPatch(`profiles?id=eq.${m.profile_id}`, { discord_username: handle }); }
      // (1c) avatar freshness — Discord avatar hashes rot when a member changes theirs, and the
      // stale URL 404s forever (the users table showed 38 broken discs). Keep the stored URL
      // current for everyone in the guild. A custom (supabase-hosted) avatar is the member's own
      // upload and is never touched — the same rule discordIdentityPatch applies at sign-in.
      const wantAv = mem.user && mem.user.avatar
        ? `https://cdn.discordapp.com/avatars/${m.discord_id}/${mem.user.avatar}.png?size=128` : null;
      const curAv = avatarById[m.profile_id] || null;
      if (wantAv && curAv !== wantAv && (!curAv || /cdn\.discordapp\.com|media\.discordapp\.net/.test(curAv))) {
        await sbPatch(`profiles?id=eq.${m.profile_id}`, { avatar_url: wantAv });
        avatarById[m.profile_id] = wantAv;
        sum.avatarsFreshened = (sum.avatarsFreshened || 0) + 1;
      }

      // (2) role sync — desired managed roles for this member. The rules live in
      // shared/roles.mjs, shared verbatim with the gateway bot's instant per-member sync.
      if (inputsOk) {
        const desired = desiredRolesFor(m, { roleId, teamRoleId, registered, playing, regOpen,
          mgmtRoleByProfile, deptByProfile, posOf, rfa, rookies, camp, pool, committees: committeesOn === true, committeeSeats });
        const { next, changed } = applyManagedRoles(mem.roles, desired, managedIds);
        if (changed) {
          const res = await dApi("PATCH", `/guilds/${GUILD}/members/${m.discord_id}`, { roles: next });
          if (!(res && res.__notfound)) sum.roleUpdated++;
        }
      }
    } catch (e) {
      // owner + higher-role members can't be modified by the bot — log and continue
      sum.errors.push({ discord_id: m.discord_id, error: String(e.message || e) });
    }
  }
}
/* Pass 2 — guild members with NO site link. The loop above walks site profiles that carry a
   discord_id, so a member who joined the server but never signed into the website was never
   visited: with ~150 members and ~80 linked, some seventy people sat outside the sweep, which is
   why "Not Signed Up" held 18 members when it should have held roughly 85. They cannot be
   reached from the profiles side because there is nothing to join on — so walk the guild list
   and reconcile everyone the first pass did not cover. An unlinked member's managed roles are
   exactly {Not Signed In, Not Signed Up} while sign-ups are open (they have not signed up, by definition), and
   {Not Signed In} once the window closes (v4.73). Their non-managed roles are left alone, same as pass 1. A member still
   inside the server's join wait is left alone entirely (heldAtGate, above MIN_VERIFICATION_LEVEL's hold). */
async function syncUnlinkedMembers(ctx, sum, outOfTime) {
  const { links, memberById, memberListOk, inputsOk, roleId, regOpen, managedIds } = ctx;
  if (!(inputsOk && memberListOk && roleId[NOT_SIGNED_UP])) return;
  /* v4.73: a missing Not Signed In (its creation failed this run) must not stop the sign-up role the reminder depends
     on: the pass goes on without it and the run fails loudly, so the panel says what is missing */
  if (!roleId[NOT_SIGNED_IN]) sum.errors.push({ unlinkedPass: "the Not Signed In role is missing; unlinked members get the sign-up role only" });
  const now = Date.now();
  const linkedIds = new Set(links.filter((l) => l.discord_id).map((l) => String(l.discord_id)));
  sum.unlinkedSeen = 0;
  const todo = [...memberById].filter(([uid, mem]) => !linkedIds.has(uid) && !(mem.user && mem.user.bot));
  for (let i = 0; i < todo.length; i++) {
    if (outOfTime()) { cutShort(sum, todo.length - i); return; }
    const [uid, mem] = todo[i];
    sum.unlinkedSeen++;
    if (heldAtGate(mem, now)) { sum.unlinkedHeld = (sum.unlinkedHeld || 0) + 1; continue; }
    const desired = new Set();
    if (roleId[NOT_SIGNED_IN]) desired.add(roleId[NOT_SIGNED_IN]);
    if (regOpen) desired.add(roleId[NOT_SIGNED_UP]);
    const { next, changed } = applyManagedRoles(mem.roles, desired, managedIds);
    if (!changed) continue;
    try {
      const res = await dApi("PATCH", `/guilds/${GUILD}/members/${uid}`, { roles: next });
      if (!(res && res.__notfound)) sum.unlinkedTagged = (sum.unlinkedTagged || 0) + 1;
    } catch (e) {
      // the owner and anyone above the bot cannot be edited — count it rather than fail the run
      sum.unlinkedSkipped = (sum.unlinkedSkipped || 0) + 1;
    }
  }
}

/* v5.05 (commissioner, 2026-12-02: "Only allow members to send invites after they have completed the server's onboarding
   process."): Verified (Create Invite only) follows Discord's COMPLETED_ONBOARDING member flag, for linked and unlinked
   members alike, one role at a time (PUT or DELETE on that role), so no other role is touched. A member still inside the
   server's join wait (heldAtGate) waits, as for every other role: a bot that rushes the onboarding gets no invites. */
async function syncOnboarded(ctx, sum, outOfTime) {
  const { memberById, memberListOk, roleId } = ctx;
  if (!memberListOk) return;
  const rid = roleId[ONBOARDED];
  if (!rid) { sum.errors.push({ onboardedPass: "the Verified role is missing; nobody can create invites" }); return; }
  const now = Date.now();
  for (const [uid, mem] of memberById) {
    if (outOfTime()) { cutShort(sum, 1); return; }
    if (mem.user && mem.user.bot) continue;
    const want = (Number(mem.flags || 0) & COMPLETED_ONBOARDING) === COMPLETED_ONBOARDING && !heldAtGate(mem, now);
    const has = (mem.roles || []).includes(rid);
    if (want === has) continue;
    try {
      const res = await dApi(want ? "PUT" : "DELETE", `/guilds/${GUILD}/members/${uid}/roles/${rid}`);
      if (!(res && res.__notfound)) sum[want ? "onboardedAdded" : "onboardedRemoved"] = (sum[want ? "onboardedAdded" : "onboardedRemoved"] || 0) + 1;
    } catch (e) { sum.onboardedSkipped = (sum.onboardedSkipped || 0) + 1; }
  }
}

/* v5.68 (commissioner, 2026-12-17: "Players we assign that role to should not be able to tag any players or roles in any
   channel throughout the league server."): the office gives Tagging Disabled by hand; this pass and one AutoMod rule do
   the rest (shared/roles.mjs TAGGING_DISABLED says why it takes a second role). Commissioner, 2026-12-29: "Do we need the
   "Can Tag" role at all?" Yes, for as long as Tagging Disabled exists: without it the rule would block everyone or nobody.
   1. Can Tag goes to every member without Tagging Disabled once past the join wait (heldAtGate: a role given sooner
      would let a brand-new account skip the server's ten-minute wait), bots included, and comes off every member who
      wears Tagging Disabled. One role at a time (PUT or DELETE on that role), so no other role is touched, and Tagging
      Disabled itself never is.
   2. The AutoMod rule "Tagging Disabled" blocks, for anyone without Can Tag, a message holding a member or role mention
      (<@id>, <@!id>, <@&id>) or @everyone/@here, in every channel, and alerts where the invite rule alerts (#bot-logs).
      Its exempt roles are exactly Can Tag, its exempt channels none, its patterns and actions exactly these: a hand edit
      reverts within a sweep. Discord itself exempts Administrators.
   3. The rule only blocks once Can Tag covers everyone it should: it is created, or switched on, by a pass that reached
      every member and left nobody without it, and a pass that did so with someone left over switches it off (a member
      wrongly blocked from tagging is a wrong result members see, so it fails loud in the run report instead). A pass the
      time budget cut short changes nothing, unless the rule no longer exempts the current Can Tag role.
   Known limits (Discord, not this code): a reply with its ping switched on still notifies the author replied to, and a
   member past the join wait can tag nobody until the next sweep gives them Can Tag (up to two minutes). */
const AUTOMOD_TAG_RULE = "Tagging Disabled";
/* v6.22: what the role and its rule were named until the commissioner renamed the role (2026-12-29). The role is renamed
   once, from exactly this name, so a later rename by hand still stands; the rule is found by either name and takes the new */
const OLD_TAG_NAME = "Disabled Tagging";
const AUTOMOD_TAG_PATTERNS = ["<@[!&]?\\d+>", "@(everyone|here)"];
const AUTOMOD_TAG_MESSAGE = "Tagging is turned off for your account in the CGHL server. Ask the league office if you think this is a mistake.";
async function syncTagging(ctx, sum, outOfTime, guildRoles) {
  const { memberById, memberListOk, inputsOk, roleId } = ctx;
  /* no full member list, or a run whose league inputs failed (reported once, as "inputs"): neither the roles nor the rule
     change, like every managed role that run */
  if (!(inputsOk && memberListOk)) return;
  const off = roleId[TAGGING_DISABLED], can = roleId[CAN_TAG];
  if (!off || !can) { sum.errors.push({ tagging: `the ${off ? "Can Tag" : "Tagging Disabled"} role is missing, so tagging was left as it is` }); return; }
  const adminRoles = new Set((guildRoles || []).filter((r) => { try { return (BigInt(r.permissions || "0") & ADMINISTRATOR) === ADMINISTRATOR; } catch (e) { return false; } }).map((r) => r.id));
  const now = Date.now();
  let cut = false, missing = 0;
  for (const [uid, mem] of memberById) {
    const roles = mem.roles || [];
    const want = !wearsOrOwed(mem, off) && !heldAtGate(mem, now);
    if (want === roles.includes(can)) continue;
    /* AutoMod never acts on an Administrator, so one left without Can Tag blocks nobody */
    const counts = want && !roles.some((r) => adminRoles.has(r));
    if (cut || outOfTime()) { cut = true; cutShort(sum, 1); if (counts) missing++; continue; }
    try {
      const res = await dApi(want ? "PUT" : "DELETE", `/guilds/${GUILD}/members/${uid}/roles/${can}`);
      if (res && res.__notfound) continue;   /* the member left mid-sweep */
      sum[want ? "canTagAdded" : "canTagRemoved"] = (sum[want ? "canTagAdded" : "canTagRemoved"] || 0) + 1;
    } catch (e) {
      if (want) { if (counts) missing++; }
      else sum.errors.push({ tagging: `Can Tag did not come off a member who wears Tagging Disabled (${uid}), so they can still tag`, error: String(e.message || e) });
    }
  }
  sum.canTagMissing = missing;

  const rules = await dApi("GET", `/guilds/${GUILD}/auto-moderation/rules`);
  if (!Array.isArray(rules)) throw new Error("the AutoMod rules did not read");
  const rule = rules.find((r) => r && r.name === AUTOMOD_TAG_RULE) || rules.find((r) => r && r.name === OLD_TAG_NAME);
  const on = !cut ? missing === 0 : !!(rule && rule.enabled && (rule.exempt_roles || []).includes(can));
  const inviteRule = rules.find((r) => r && r.name === AUTOMOD_LINK_RULE);
  const alert = (inviteRule && (inviteRule.actions || []).find((a) => a.type === 2)) || null;
  const want = {
    trigger_metadata: { keyword_filter: [], regex_patterns: AUTOMOD_TAG_PATTERNS, allow_list: [] },
    actions: [{ type: 1, metadata: { custom_message: AUTOMOD_TAG_MESSAGE } }].concat(alert ? [{ type: 2, metadata: { channel_id: alert.metadata && alert.metadata.channel_id } }] : []),
    exempt_roles: [can], exempt_channels: [],
  };
  if (missing && !cut) sum.errors.push({ tagging: `${missing} member(s) still need Can Tag, so the Tagging Disabled rule ${rule ? "is off" : "waits"} until they have it` });
  if (!rule) {
    if (!on) return;
    const made = await dApi("POST", `/guilds/${GUILD}/auto-moderation/rules`, { name: AUTOMOD_TAG_RULE, event_type: 1, trigger_type: 1, enabled: true, ...want });
    if (!made || !made.id) throw new Error("Discord made no Tagging Disabled rule");
    sum.taggingRule = made.id; sum.taggingRuleOn = true; sum.taggingRuleCreated = true;
    return;
  }
  sum.taggingRule = rule.id; sum.taggingRuleOn = on;
  const same = (a, b) => JSON.stringify([...(a || [])].map(String).sort()) === JSON.stringify([...(b || [])].map(String).sort());
  const md = rule.trigger_metadata || {};
  const actionKey = (a) => (a || []).map((x) => `${x.type}:${(x.metadata && (x.metadata.custom_message || x.metadata.channel_id)) || ""}`).sort().join("|");
  const patch = {};
  if (rule.name !== AUTOMOD_TAG_RULE) patch.name = AUTOMOD_TAG_RULE;
  if (!same(md.regex_patterns, AUTOMOD_TAG_PATTERNS) || (md.keyword_filter || []).length || (md.allow_list || []).length) patch.trigger_metadata = want.trigger_metadata;
  if (actionKey(rule.actions) !== actionKey(want.actions)) patch.actions = want.actions;
  if (!same(rule.exempt_roles, want.exempt_roles)) patch.exempt_roles = want.exempt_roles;
  if ((rule.exempt_channels || []).length) patch.exempt_channels = [];
  if (rule.enabled !== on) patch.enabled = on;
  if (!Object.keys(patch).length) return;
  await dApi("PATCH", `/guilds/${GUILD}/auto-moderation/rules/${rule.id}`, patch);
  sum.taggingRuleHealed = Object.keys(patch).join(",");
}

/* ---- entry points reachable by request ------------------------------------------------------
   Netlify refuses external HTTP calls to a scheduled function, so nothing here can be reached
   through THIS function's URL — the ?diag= / ?register= / ?setup= / ?reconcile= branches sat dead
   on the sweep for weeks (P2-0 in the 09-17 audit). netlify/functions/discord-ops.js, a plain HTTP
   function, imports `ops`, `OPS_ROUTES`, `runOp`, `opsKeyOk` and `runSweep` and is the door:
   /api/discord-ops?diag=…|register=…|setup=…|reconcile=…|run=now.

   The key check is exactly the one those branches always used: app_config.diag_key, presented as
   ?key= or the x-diag-key header. Describing a private room — even just its name and who may read
   it — is itself information about the league office, so a miss is a 404, never a 401: a 404
   doesn't confirm the endpoint exists to someone probing for it. Nothing here returns ids, tokens,
   or message content. */
export async function opsKeyOk(req) {
  const params = (() => { try { return new URL(req.url).searchParams; } catch { return new URLSearchParams(); } })();
  const keyRow = await sbGet("app_config?key=eq.diag_key&select=value").catch(() => []);
  const want = keyRow[0] && keyRow[0].value;
  const got = params.get("key") || (req.headers && typeof req.headers.get === "function" && req.headers.get("x-diag-key")) || "";
  return !!want && got === want;
}
/* query parameter -> value -> op, so discord-ops.js carries no knowledge of what the ops do */
export const OPS_ROUTES = {
  diag: { guild: "diagGuild", staff: "diagStaff", teamrooms: "diagTeamrooms", rolecheck: "diagRolecheck", onboarding: "diagOnboarding" },
  register: { commands: "registerCommands" },
  setup: { community: "setupCommunity", staffmod: "setupStaffmod" },
  reconcile: { teams: "reconcileTeams" },
};
export async function runOp(name) {
  if (!ops[name]) return { status: 404, body: { error: "Not found" } };
  if (!BOT || !GUILD) return { status: 200, body: { skipped: "Discord bot not configured" } };
  try { return { status: 200, body: await ops[name]() }; }
  catch (e) { return { status: 500, body: { diagError: String(e.message || e) } }; }
}
/* v3.44: read a league channel's recent messages. The league's own bot, the league's own channels,
   key-gated at the door like every other op, and read-only: no argument of this function can write.
   Written because reconstructing a chain of events from #trade-block and #transactions had NO path
   at all. A webhook is write-only, pg_net clears delivered rows so a sent post leaves no local copy,
   and block listings stopped writing club notices in v2.72. The channel itself was the only record
   and nothing could read it. Ordered newest first, exactly as Discord returns it. */
export async function readChannel({ id, limit = 50, before = null } = {}) {
  if (!BOT || !GUILD) return { skipped: "Discord bot not configured" };
  if (!id || !/^\d{5,25}$/.test(String(id))) return { error: "Give a channel id" };
  const n = Math.max(1, Math.min(100, parseInt(limit, 10) || 50));
  const q = new URLSearchParams({ limit: String(n) });
  if (before && /^\d{5,25}$/.test(String(before))) q.set("before", String(before));
  const ch = await dApi("GET", `/channels/${id}`);
  if (ch && ch.guild_id && String(ch.guild_id) !== String(GUILD)) {
    return { error: "That channel is not in this guild" };   /* the bot only reads its own league */
  }
  const msgs = await dApi("GET", `/channels/${id}/messages?${q.toString()}`);
  return {
    channel: { id: ch && ch.id, name: ch && ch.name },
    count: (msgs || []).length,
    messages: (msgs || []).map((m) => ({
      id: m.id,
      at: m.timestamp,
      author: (m.author && (m.author.global_name || m.author.username)) || null,
      viaWebhook: !!m.webhook_id,
      content: m.content || "",
      embeds: (m.embeds || []).map((e) => [e.title, e.description].filter(Boolean).join(" :: ")),
    })),
  };
}

/* v5.53: the reap's third list, messages by id: {"messages": {"<channel id>": ["<message id>", ...]}}. Commissioner,
   2026-12-13, asked "Permanently delete the 1,622 old availability notices from the club rooms?": "Yes, delete them".
   No door deleted a single message before this: the reap took roles and channels, and the bot alone holds the token.
   Explicit ids only, as for roles and channels: whoever queues them reads the channel first (read=channel) and keeps a
   record of what goes, because Discord cannot restore a deleted message. Discord deletes 2 to 100 messages under 14 days
   old in one call (bulk delete: Manage Messages, which the Administrator bot has; it skips an id that is already gone) and
   an older message only by itself. A gone message or room answers 404, which dApi maps to __notfound, so it counts as
   done. At most REAP_MESSAGE_CALLS calls a run (a Netlify run has 30 seconds in all); the ids left are returned for the
   key, so the next sweep carries on. A refused call is reported in sum.errors and not retried, like a dead role or room id.
   Ids must be strings: a JSON number loses digits in JSON.parse and the wrong id answers 404 (the v4.78b trap). */
const REAP_MESSAGE_CALLS = 20;
const BULK_DELETE_MAX_AGE_MS = 13 * 864e5;   /* Discord refuses past 14 days: a day of margin for a slow queue */
const SNOWFLAKE_ID = /^\d{17,20}$/;   /* a message's age comes from its id (snowflakeMs, below with the census) */
async function reapMessages(byChannel, sum, now = Date.now()) {
  const rest = {};
  let calls = 0;
  for (const [cid, raw] of Object.entries(byChannel || {})) {
    const ids = Array.isArray(raw) ? [...new Set(raw)] : [];
    if (!SNOWFLAKE_ID.test(cid) || !ids.length || ids.some((x) => typeof x !== "string" || !SNOWFLAKE_ID.test(x))) {
      sum.errors.push({ reapMessages: cid, error: "expected a list of message ids as strings" });
      continue;
    }
    const fresh = ids.filter((x) => now - snowflakeMs(x) < BULK_DELETE_MAX_AGE_MS);
    const batches = [];
    for (let i = 0; i < fresh.length; i += 100) batches.push(fresh.slice(i, i + 100));
    for (const x of ids) if (!fresh.includes(x)) batches.push([x]);
    const left = [];
    for (const b of batches) {
      if (calls >= REAP_MESSAGE_CALLS) { left.push(...b); continue; }
      calls++;
      try {
        if (b.length === 1) await dApi("DELETE", `/channels/${cid}/messages/${b[0]}`);
        else await dApi("POST", `/channels/${cid}/messages/bulk-delete`, { messages: b });
        sum.reapedMessages = (sum.reapedMessages || 0) + b.length;
      } catch (e) { sum.errors.push({ reapMessages: cid, ids: b.length, error: String(e.message || e) }); }
    }
    if (left.length) rest[cid] = left;
  }
  return rest;
}

/* v5.64: the reap's fourth list, stickers by id: {"stickers": ["<sticker id>", ...]}. Commissioner, 2026-12-16: "Remove all
   the currently un used teams from the sticker options." No door deleted a sticker before this, and Discord cannot restore
   one, so the ids are named by hand from diag=guild (which lists every sticker with its id) and the commissioner approves
   the list by name, as for roles and rooms. A gone sticker answers 404 (dApi's __notfound) and counts as done; a refusal
   is reported and not retried. Ids must be strings, for the reason reapMessages gives. */
async function reapStickers(ids, sum) {
  if (ids === undefined) return;
  if (!Array.isArray(ids)) { sum.errors.push({ reapStickers: "expected a list of sticker ids as strings" }); return; }
  for (const sid of ids) {
    if (typeof sid !== "string" || !SNOWFLAKE_ID.test(sid)) { sum.errors.push({ reapSticker: String(sid), error: "expected a sticker id as a string" }); continue; }
    try { await dApi("DELETE", `/guilds/${GUILD}/stickers/${sid}`); sum.reapedStickers = (sum.reapedStickers || 0) + 1; }
    catch (e) { sum.errors.push({ reapSticker: sid, error: String(e.message || e) }); }
  }
}

/* ---- v4.68: the server's onboarding, declared here and kept by the sweep ----
   Commissioner, 2026-11-28: "Can you set up the onboarding settings for the discord server?"
   INCIDENT: setup=community turned onboarding on on 2026-07-25 with twelve default channels, exactly five of them
   open to @everyone for posting (general-chat, trash-talk, highlight-reel, league-suggestions, pickup-games).
   #league-suggestions later left the server, the defaults fell below Discord's floor (seven default channels, five
   of them open to @everyone for posting), and by 2026-11-28 the public invite showed onboarding OFF
   (GUILD_ONBOARDING_EVER_ENABLED without GUILD_ONBOARDING). Nobody was told: the op was one-shot and nothing watched
   it. Now the setup is declared below, setup=community applies it and reads it back, the sweep puts it back when it
   drifts, and a setup that can no longer be built fails the sweep, which reaches the automation watchdog.
   Facts and traps (research 2026-11-28: docs.discord.com resources/guild "Modify Guild Onboarding", the Community
   Onboarding FAQ, discord-api-docs issues 6320, 7296 and PR 8306):
   - A member who finishes onboarding sees the default channels plus the channels of the answers they picked; any
     other public channel stays out of their channel list until they add it through Browse Channels. So every
     public channel is either a default or on an answer here.
   - Bots may READ the Server Guide (welcome message, to-dos, resource pages) but never write it: Discord keeps that
     route read-only for bots ("Plan is to keep it read-only at the moment", PR 8306). It is set by hand in the
     desktop app, Server Settings > Onboarding; diag=onboarding reads it back.
   - The PUT replaces the whole prompt set. Every prompt needs an id (a new prompt takes an unused snowflake), and
     members' answers are stored by option id, so the live prompt and option ids are reused by title.
   - Error 350003: once onboarding uses a channel, Discord refuses to hide it from @everyone, and the lock can
     outlast turning onboarding off. Only channels meant to stay public belong in these lists.
   - Answers reveal CHANNELS only, never roles, so nothing here fights the managed role sync (the July rule, kept).
   - Open question in Discord's own docs: whether a private room a member gains later through a role (a club room
     after the draft) appears in the channel list of someone who went through onboarding. diag=onboarding counts
     the club members who did, so the league's own record answers it. */
const ONBOARDING_KEY = "discord_onboarding";   /* app_config: unset = never applied by setup=community (the sweep only
                                                  reads), "off" = the sweep leaves it alone, JSON = the sweep keeps it */
const ONBOARDING_FLOOR = { defaults: 7, sendable: 5 };   /* Discord's minimum to enable, official docs 2026-11 */
/* v4.78, the layout (commissioner, 2026-12-01): fourteen defaults, six of them open for posting (#general-chat,
   #trash-talk, #highlight-reel, #draft-room, #drop-ins and the #league-forums forum), one over Discord's five, so locking
   #draft-room on draft night cannot drop onboarding below the floor. #league-moves, #member-departures and the game voice
   rooms come with the answers.
   v5.69 (commissioner, 2026-12-17: "The 'Games' channel kept reappearing then being removed, i assume by the frequent
   discord sweeps. Make sure that channel is always displayed."): no sweep ever touched it (three days of run logs, 2,160
   runs, no layout, onboarding or reap write; the room is the July original). Two things hid it. The Server Guide listed
   #games as a resource page, and Discord takes a resource page out of the channel list, showing it only while it is open
   from the guide (keepWelcomeGuideSwitch now reports that). And #games was not a default, so a member who skipped the
   question or chose only drop-ins never had it. It is the fifteenth default now, for everyone, and the two answers no
   longer list it. */
const ONBOARDING_DEFAULTS = ["welcome", "rules", "website", "announcements", "season", "news", "games", "draft-room",
  "general-chat", "trash-talk", "highlight-reel", "player-faq", "league-forums", "General Voice", "drop-ins"];
/* commissioner, 2026-11-28, choosing between the two: "Same, but question optional". A member who skips it sees the
   defaults only, until they add the rest through Browse Channels. */
const ONBOARDING_PROMPTS = [{
  title: "What brings you to the CGHL?", single_select: false, required: false, in_onboarding: true,
  options: [
    { title: "Playing in the league", description: "Sign up on the website, get drafted, and play on game nights.", emoji: "🏒",
      channels: ["league-moves", "Game Voice 1", "Game Voice 2", "Game Voice 3"] },
    { title: "Drop-in games", description: "Line up 6s and scrims any night with /join.", emoji: "🎮",
      channels: ["Game Voice 1", "Game Voice 2", "Game Voice 3"] },
    { title: "Following the league", description: "Scores, signings, and trades as they happen.", emoji: "📊",
      channels: ["league-moves", "member-departures"] },
  ],
}];
/* the panel Discord shows a new member when the Server Guide is off (with the guide on, Discord hides it) */
const WELCOME_SCREEN = {
  description: "Competitive 6v6 EASHL: a full season with live stats, a draft, trades, and clubs to play for or run.",
  channels: [
    { name: "welcome", description: "Start here", emoji: "👋" },
    { name: "rules", description: "The league rulebook", emoji: "📖" },
    { name: "season", description: "Sign up for the season", emoji: "📝" },
    { name: "drop-ins", description: "Drop-in 6s any night: run /join", emoji: "🏒" },
    { name: "general-chat", description: "Say hi to the league", emoji: "💬" },
  ],
};
const ONBOARDING_RESTORE_GAP_MS = 30 * 60 * 1000;
const DISCORD_EPOCH = 1420070400000n;
const snowflakeAt = (ms, n) => String(((BigInt(ms) - DISCORD_EPOCH) << 22n) + BigInt(n || 0));
const snowflakeMs = (id) => Number((BigInt(id) >> 22n) + DISCORD_EPOCH);

/* v4.82: Discord's permission bits by name, for reading an overwrite (diag=guild); a bit this list does not name is
   shown as "bit N", never dropped */
const PERM_BIT_NAMES = { 0: "CREATE_INSTANT_INVITE", 1: "KICK_MEMBERS", 2: "BAN_MEMBERS", 3: "ADMINISTRATOR", 4: "MANAGE_CHANNELS",
  5: "MANAGE_GUILD", 6: "ADD_REACTIONS", 7: "VIEW_AUDIT_LOG", 8: "PRIORITY_SPEAKER", 9: "STREAM", 10: "VIEW_CHANNEL", 11: "SEND_MESSAGES",
  12: "SEND_TTS_MESSAGES", 13: "MANAGE_MESSAGES", 14: "EMBED_LINKS", 15: "ATTACH_FILES", 16: "READ_MESSAGE_HISTORY", 17: "MENTION_EVERYONE",
  18: "USE_EXTERNAL_EMOJIS", 19: "VIEW_GUILD_INSIGHTS", 20: "CONNECT", 21: "SPEAK", 22: "MUTE_MEMBERS", 23: "DEAFEN_MEMBERS",
  24: "MOVE_MEMBERS", 25: "USE_VAD", 26: "CHANGE_NICKNAME", 27: "MANAGE_NICKNAMES", 28: "MANAGE_ROLES", 29: "MANAGE_WEBHOOKS",
  30: "MANAGE_GUILD_EXPRESSIONS", 31: "USE_APPLICATION_COMMANDS", 32: "REQUEST_TO_SPEAK", 33: "MANAGE_EVENTS", 34: "MANAGE_THREADS",
  35: "CREATE_PUBLIC_THREADS", 36: "CREATE_PRIVATE_THREADS", 37: "USE_EXTERNAL_STICKERS", 38: "SEND_MESSAGES_IN_THREADS",
  39: "USE_EMBEDDED_ACTIVITIES", 40: "MODERATE_MEMBERS", 41: "VIEW_CREATOR_MONETIZATION_ANALYTICS", 42: "USE_SOUNDBOARD",
  43: "CREATE_GUILD_EXPRESSIONS", 44: "CREATE_EVENTS", 45: "USE_EXTERNAL_SOUNDS", 46: "SEND_VOICE_MESSAGES", 49: "SEND_POLLS",
  50: "USE_EXTERNAL_APPS", 51: "PIN_MESSAGES", 52: "BYPASS_SLOWMODE" };
function PERM_NAMES_OF(bits) {
  const v = BigInt(bits || "0"), out = [];
  for (let i = 0n; i < 64n; i++) if ((v >> i) & 1n) out.push(PERM_BIT_NAMES[Number(i)] || `bit ${i}`);
  return out;
}

/* @everyone's bits in one channel: the base @everyone role, then the channel's own @everyone overwrite (a channel
   synced to its category carries the category's overwrites, so the channel alone is enough) */
function everyoneMay(ch, base, bits) {
  let p = BigInt(base || 0);
  const ow = (ch.permission_overwrites || []).find((o) => o.id === GUILD);
  if (ow) p = (p & ~BigInt(ow.deny || 0)) | BigInt(ow.allow || 0);
  const want = BigInt(bits);   /* BigInt end to end: bitwise on Numbers truncates permissions to 32 bits */
  return (p & 8n) === 8n || (p & want) === want;
}

/* The declared onboarding resolved against the live server: names to ids, live ids reused by title. Throws when it
   cannot be built exactly: a missing, duplicated or private channel, or fewer default channels than Discord's floor.
   The floor counts only text, announcement and forum channels, which is never looser than Discord's own count. */
function buildOnboarding(chans, roles, live, now) {
  const everyone = (roles || []).find((r) => r.id === GUILD);
  if (!everyone) throw new Error("onboarding: the @everyone role is not in the role list");
  const usable = (chans || []).filter((c) => ![4, 10, 11, 12].includes(c.type));
  const problems = new Set();
  const resolve = (name) => {
    const hits = usable.filter((c) => String(c.name || "").toLowerCase() === name.toLowerCase());
    if (!hits.length) { problems.add(`${name} is missing`); return null; }
    if (hits.length > 1) { problems.add(`two channels are named ${name}`); return null; }
    if (!everyoneMay(hits[0], everyone.permissions, 1024n)) { problems.add(`${name} is hidden from @everyone`); return null; }
    return hits[0];
  };
  const defaults = ONBOARDING_DEFAULTS.map(resolve);
  const livePrompts = (live && live.prompts) || [];
  const prompts = ONBOARDING_PROMPTS.map((p, pi) => {
    const lp = livePrompts.find((x) => x.title === p.title);
    return {
      id: lp ? lp.id : snowflakeAt(now, pi), type: 0, title: p.title,
      single_select: p.single_select, required: p.required, in_onboarding: p.in_onboarding,
      options: p.options.map((o) => {
        const lo = lp && (lp.options || []).find((x) => x.title === o.title);
        const opt = { title: o.title, description: o.description, emoji_id: null, emoji_name: o.emoji, emoji_animated: false,
          channel_ids: o.channels.map(resolve).filter(Boolean).map((c) => c.id), role_ids: [] };
        if (lo) opt.id = lo.id;
        return opt;
      }),
    };
  });
  if (problems.size) throw new Error(`onboarding: ${[...problems].join("; ")}`);
  const sendable = defaults.filter((c) => [0, 5, 15].includes(c.type) && everyoneMay(c, everyone.permissions, 3072n)).map((c) => c.name);
  if (defaults.length < ONBOARDING_FLOOR.defaults || sendable.length < ONBOARDING_FLOOR.sendable) {
    throw new Error(`onboarding: Discord needs ${ONBOARDING_FLOOR.defaults} default channels with ${ONBOARDING_FLOOR.sendable} open to @everyone for posting; the setup has ${defaults.length} with ${sendable.length} (${sendable.join(", ")})`);
  }
  return { payload: { prompts, default_channel_ids: defaults.map((c) => c.id), enabled: true, mode: 0 }, defaults: defaults.map((c) => c.name), sendable };
}

/* What a member experiences, with ids and order left out: Discord assigns prompt ids, and the order it returns
   prompts and options in is not documented. Description null and "" are the same; emoji arrives either way. */
function onboardingShape(o) {
  const ids = (a) => [...(a || [])].map(String).sort();
  const byTitle = (a, b) => String(a.title).localeCompare(String(b.title));
  return {
    enabled: !!(o && o.enabled), mode: (o && o.mode) || 0, defaults: ids(o && o.default_channel_ids),
    prompts: ((o && o.prompts) || []).map((p) => ({
      title: p.title, type: p.type || 0, single_select: !!p.single_select, required: !!p.required, in_onboarding: !!p.in_onboarding,
      options: (p.options || []).map((x) => ({ title: x.title, description: x.description || "",
        emoji: x.emoji_name || (x.emoji && x.emoji.name) || "", channels: ids(x.channel_ids), roles: ids(x.role_ids) })).sort(byTitle),
    })).sort(byTitle),
  };
}
function onboardingDrift(live, want) {
  const a = onboardingShape(live), b = onboardingShape(want), out = [];
  for (const k of ["enabled", "mode", "defaults"]) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push(k);
  if (JSON.stringify(a.prompts) !== JSON.stringify(b.prompts)) out.push("questions");
  return out;
}

/* GET the live onboarding, build the declared one against it, PUT it when they differ, and read it back: success is
   a read-back that matches, never the PUT's word alone. dry builds and compares without writing. */
async function applyOnboarding(chans, roles, { dry = false } = {}) {
  const live = await dApi("GET", `/guilds/${GUILD}/onboarding`);
  if (!live || live.__notfound) throw new Error("onboarding: Discord returned no onboarding for this server (Community off?)");
  const built = buildOnboarding(chans, roles, live, Date.now());
  const drift = onboardingDrift(live, built.payload);
  const res = { drift, defaults: built.defaults.length, sendable: built.sendable.length, applied: false };
  if (dry || !drift.length) return res;
  await dApi("PUT", `/guilds/${GUILD}/onboarding`, built.payload);
  const left = onboardingDrift(await dApi("GET", `/guilds/${GUILD}/onboarding`), built.payload);
  if (left.length) throw new Error(`onboarding: Discord took the update, but the read-back still differs in ${left.join(", ")}`);
  res.applied = true;
  return res;
}

/* The sweep's half. Inert until setup=community has applied the setup once; "off" in app_config.discord_onboarding
   stops it. Drift is put back like every other managed setting, so an edit made by hand in Server Settings reverts
   within a sweep: change the lists above instead. One restore ATTEMPT per 30 minutes at most, so a field Discord
   stores differently from what was sent, or a PUT Discord refuses, fails loud instead of becoming a PUT every two
   minutes. Review, 2026-11-28: the brake was first written only after a restore that read back clean, so exactly
   those two failures (both throw out of applyOnboarding) never set it. It is now written, and read back, BEFORE the
   PUT; a brake that does not save means no PUT at all. */
async function ensureOnboarding(chans, roles, sum) {
  const row = (await sbGet(`app_config?key=eq.${ONBOARDING_KEY}&select=value`))[0];
  const v = row ? String(row.value || "").trim() : "";
  if (!v) { sum.onboarding = "not set up by setup=community"; return; }
  if (["off", "0", "false", "no", "paused"].includes(v.toLowerCase())) { sum.onboarding = `paused (app_config.${ONBOARDING_KEY}=${v})`; return; }
  let state;
  try { state = JSON.parse(v); } catch (e) { throw new Error(`app_config.${ONBOARDING_KEY} is neither JSON nor off`); }
  const check = await applyOnboarding(chans, roles, { dry: true });
  if (!check.drift.length) { sum.onboarding = "in place"; return; }
  if (state.lastRestoreAt && Date.now() - Date.parse(state.lastRestoreAt) < ONBOARDING_RESTORE_GAP_MS) {
    throw new Error(`onboarding differs in ${check.drift.join(", ")} again within 30 minutes of the last restore attempt`);
  }
  const at = new Date().toISOString();
  await sbUpsertCfg(ONBOARDING_KEY, JSON.stringify({ ...state, lastRestoreAt: at }));
  const kept = (await sbGet(`app_config?key=eq.${ONBOARDING_KEY}&select=value`))[0];
  if (!kept || !String(kept.value || "").includes(at)) throw new Error(`onboarding differs in ${check.drift.join(", ")}, but the restore time did not save, so no restore was tried`);
  const r = await applyOnboarding(chans, roles);
  sum.onboarding = `restored: ${r.drift.join(", ")}`;
}

export const ops = {
  // Register the guild slash commands (idempotent bulk-overwrite). Only /join is advertised — this
  // replaces the old /lfg. (The handler still accepts an "lfg" name as a harmless safety net.)
  async registerCommands() {
    const app = await dApi("GET", `/applications/@me`);
    const res = await dApi("PUT", `/applications/${app.id}/guilds/${GUILD}/commands`, GUILD_COMMANDS);
    return { appId: app.id, registered: (res || []).map((c) => c.name) };
  },

  // Ground truth for the office: does every member's PARTICIPATION role match the database?
  // Compares the live guild against season_registrations for the three roles the sweep manages
  // around sign-ups (Not Signed Up / Player / Free Agent context), and against discord_links for Not Signed In (v4.73).
  // Read-only, names only.
  // "The sync reported no errors" is not the same as "the roles are right" — this proves it.
  async diagRolecheck() {
    const roles = await dApi("GET", `/guilds/${GUILD}/roles`);
    const rid = roleIdMap(roles, (await sbCfgMany(["discord_not_signed_up_role_id"])).discord_not_signed_up_role_id);   /* v4.38 */
    const members = [];
    let after = "0";
    for (let page = 0; page < 10; page++) {
      const chunk = await dApi("GET", `/guilds/${GUILD}/members?limit=1000&after=${after}`);
      if (!Array.isArray(chunk) || !chunk.length) break;
      members.push(...chunk);
      if (chunk.length < 1000) break;
      after = chunk[chunk.length - 1].user.id;
    }
    /* Rule 1.1 (v2.8): registration stays open until the NEXT season's opens — the deadline is
       only the draft-eligibility line. Prefer the season whose registration is open. */
    const season = (await sbGet("seasons?select=id,registration_open&registration_open=is.true&order=number.desc&limit=1"))[0]
      || (await sbGet("seasons?select=id,registration_open,status&status=neq.complete&order=number.asc&limit=1"))[0] || {};
    const regOpen = !!season.registration_open;
    /* v6.11: paged by key. The limit=10000 this asked for never lifted the API's cap: it still answered 1,000 rows. */
    const registered = new Set((await sbAllBy(sbGet, `season_registrations?season_id=eq.${season.id}&select=id,profile_id`)).map((r) => r.profile_id));
    const linkRows = await sbAllBy(sbGet, "discord_links?select=profile_id,gamertag,discord_id", "profile_id");
    const byDiscord = {}; for (const l of linkRows) if (l.discord_id) byDiscord[String(l.discord_id)] = l;
    const nsu = rid["not signed up"], player = rid["player"], nsi = rid[NOT_SIGNED_IN];
    const out = {
      guildMembers: members.length, linked: 0, registeredInDb: registered.size, regOpen, notSignedInRole: !!nsi,
      registeredWearingNotSignedUp: [], registeredMissingPlayer: [],
      unregisteredMissingNotSignedUp: [], unlinkedWearingNotSignedUp: [],
      /* v4.73: Not Signed In means exactly "no site link": every unlinked human wears it, no linked member does */
      unlinkedMissingNotSignedIn: [], linkedWearingNotSignedIn: [], unlinkedMissingNotSignedUp: [], unlinkedHeldAtGate: 0,
    };
    const now = Date.now();
    for (const m of members) {
      if (m.user && m.user.bot) continue;
      const link = byDiscord[String(m.user.id)];
      const has = new Set(m.roles || []);
      const nm = discordName(m);   /* the same name the site shows, so an audit line is recognizable */
      if (!link) {
        /* inside the server's join wait the sweep gives no role on purpose (heldAtGate): not a mismatch */
        if (heldAtGate(m, now)) { out.unlinkedHeldAtGate++; continue; }
        if (nsu && has.has(nsu)) out.unlinkedWearingNotSignedUp.push(nm);
        if (!nsi || !has.has(nsi)) out.unlinkedMissingNotSignedIn.push(nm);
        if (regOpen && nsu && !has.has(nsu)) out.unlinkedMissingNotSignedUp.push(nm);
        continue;
      }
      out.linked++;
      if (nsi && has.has(nsi)) out.linkedWearingNotSignedIn.push(nm);
      const isReg = registered.has(link.profile_id);
      if (isReg && nsu && has.has(nsu)) out.registeredWearingNotSignedUp.push(nm);
      if (isReg && player && !has.has(player)) out.registeredMissingPlayer.push(nm);
      if (!isReg && regOpen && nsu && !has.has(nsu)) out.unregisteredMissingNotSignedUp.push(nm);
    }
    out.verdict = (out.registeredWearingNotSignedUp.length || out.registeredMissingPlayer.length || out.unregisteredMissingNotSignedUp.length
      || out.unlinkedMissingNotSignedIn.length || out.linkedWearingNotSignedIn.length || out.unlinkedMissingNotSignedUp.length)
      ? "MISMATCHES: the 2-minute sweep should clear these; if one persists, that member's top role likely outranks the bot"
      : "clean: every member's participation roles and the Not Signed In role match the database";
    out.note = "unlinkedWearingNotSignedUp = in the Discord but never signed into the site; the role is telling them the truth";
    return out;
  },

  // Grant the Staff role its moderation powers: "Timeout Members" (the modern mute — blocks
  // sending, reacting and speaking) plus voice Mute. Additive and idempotent: it ORs the bits
  // into whatever the role already has and never takes a permission away. One-shot (not enforced
  // every sync) so the office can still adjust the role by hand in Discord.
  async setupStaffmod() {
    const MODERATE_MEMBERS = 1n << 40n;   // "Timeout Members" — mutes text + voice for a duration
    const MUTE_MEMBERS = 1n << 22n;       // voice mute
    const wanted = MODERATE_MEMBERS | MUTE_MEMBERS;
    const roles = await dApi("GET", `/guilds/${GUILD}/roles`);
    const role = roles.find((r) => (r.name || "").toLowerCase() === "staff");
    if (!role) return { error: "staff role not found" };
    const cur = BigInt(role.permissions || "0");
    const next = cur | wanted;
    const out = { role: role.name, alreadyHad: { timeout: (cur & MODERATE_MEMBERS) !== 0n, voiceMute: (cur & MUTE_MEMBERS) !== 0n } };
    if (next === cur) out.changed = false;
    else {
      await dApi("PATCH", `/guilds/${GUILD}/roles/${role.id}`, { permissions: next.toString() });
      out.changed = true;
    }
    // A role can only time out members whose HIGHEST role sits below it, so surface the blockers.
    const above = roles.filter((r) => r.position > role.position && r.name !== "@everyone" && !r.managed).map((r) => r.name);
    out.cannotModerate = above;   // members whose top role is one of these are out of Staff's reach
    return out;
  },

  // Reconcile the Team Rooms with the live club list: delete every per-club VOICE channel (clubs
  // no longer get voice), delete text rooms + roles for clubs that no longer exist, and provision a
  // private text room + role (no voice) for any current club missing one — e.g. a newly added club.
  async reconcileTeams() {
    const out = { deletedVoice: [], deletedRooms: [], deletedRoles: [], createdRoles: [], createdRooms: [], errors: [] };
    const chans = await dApi("GET", `/guilds/${GUILD}/channels`);
    const roles = await dApi("GET", `/guilds/${GUILD}/roles`);
    const allTeams = await sbGet("teams?select=id,code,name,color,color2,discord_role_id,discord_channel_id");
    /* v5.11: "a club that no longer exists" is one outside the season in play (shared/roles.mjs seasonClubs, which throws
       on a failed or empty read, so this action stops before deleting anything). Provisioning covers those clubs only.
       A room or role still stored on ANY club row is never deleted here, whatever its name: a retired club keeps its room
       and its history (commissioner, 2026-12-05: "Keep S1 history intact"), and only the explicit discord_reap ids remove
       a club's furniture. */
    const teams = seasonClubs(allTeams, await sbGet("rpc/season_club_ids"));
    const keptRooms = new Set(allTeams.map((t) => t.discord_channel_id).filter(Boolean));
    const keptRoles = new Set(allTeams.map((t) => t.discord_role_id).filter(Boolean));
    const teamRoomsCat = layoutCat(chans, "clubs");   /* v4.78: Clubs, which was Team Rooms */
    const currentSlugs = new Set(teams.map((t) => slug(t.name)));
    const roleIdByName = {}; for (const r of roles) roleIdByName[(r.name || "").toLowerCase()] = r.id;
    const orphanSlugs = new Set();

    if (teamRoomsCat) {
      const inCat = chans.filter((c) => c.parent_id === teamRoomsCat.id);
      // every per-club voice channel goes — clubs don't get their own voice
      for (const c of inCat.filter((c) => c.type === 2)) {
        try { await dApi("DELETE", `/channels/${c.id}`); out.deletedVoice.push(c.name); }
        catch (e) { out.errors.push({ voice: c.name, error: String(e.message || e) }); }
      }
      // text rooms for clubs that no longer exist
      for (const c of inCat.filter((c) => c.type === 0)) {
        if (currentSlugs.has(slug(c.name)) || keptRooms.has(c.id)) continue;
        orphanSlugs.add(slug(c.name));
        try { await dApi("DELETE", `/channels/${c.id}`); out.deletedRooms.push(c.name); }
        catch (e) { out.errors.push({ room: c.name, error: String(e.message || e) }); }
      }
    } else { out.errors.push({ teamRooms: "category not found" }); }

    // orphaned team roles: a role whose slug matches a room we just removed. Never a managed/booster role.
    for (const r of roles) {
      if (r.managed || (r.name || "").toLowerCase() === "@everyone" || keptRoles.has(r.id)) continue;
      if (orphanSlugs.has(slug(r.name))) {
        try { await dApi("DELETE", `/guilds/${GUILD}/roles/${r.id}`); out.deletedRoles.push(r.name); }
        catch (e) { out.errors.push({ role: r.name, error: String(e.message || e) }); }
      }
    }

    // provision a role + private text room (no voice) for any current club missing one
    // Commissioner + Staff only — the seat roles are worn across every club, so putting them on
    // one club's room opens it to all five front offices (same rule as ensureClubRooms).
    const office = ["commissioner", "staff"].map((n) => roleIdByName[n]).filter(Boolean);
    for (const t of teams) {
      try {
        let trole = t.discord_role_id;
        if (!trole || !roles.find((r) => r.id === trole)) {
          const existing = roles.find((r) => !r.managed && slug(r.name) === slug(t.name));
          if (existing) trole = existing.id;
          else {
            const wantColor = /^#?[0-9a-f]{6}$/i.test(t.color || "") ? parseInt(String(t.color).replace("#", ""), 16) : 0;
            const cr = await dApi("POST", `/guilds/${GUILD}/roles`, { name: t.name, color: wantColor, mentionable: true, permissions: rolePermissionsAtBirth(t.name, roles) });
            if (cr && cr.id) { trole = cr.id; out.createdRoles.push(t.name); }
          }
          if (trole) await sbPatch(`teams?id=eq.${t.id}`, { discord_role_id: trole });
        }
        let tchan = t.discord_channel_id;
        if (teamRoomsCat && (!tchan || !chans.find((c) => c.id === tchan))) {
          const existing = chans.find((c) => c.type === 0 && c.parent_id === teamRoomsCat.id && slug(c.name) === slug(t.name));
          if (existing) tchan = existing.id;
          else {
            const allow = String(1024 | 2048 | 65536); // VIEW + SEND + READ_HISTORY
            const overwrites = [{ id: GUILD, type: 0, deny: "1024", allow: "0" }];
            if (trole) overwrites.push({ id: trole, type: 0, allow, deny: "0" });
            for (const oid of office) overwrites.push({ id: oid, type: 0, allow, deny: "0" });
            const topic = `Private room for the ${t.name}: roster, lineups, and team talk. Visible only to the club and staff.`;
            const cc = await dApi("POST", `/guilds/${GUILD}/channels`, { name: slug(t.name), type: 0, parent_id: teamRoomsCat.id, topic, permission_overwrites: overwrites });
            if (cc && cc.id) { tchan = cc.id; out.createdRooms.push(cc.name); }
          }
          if (tchan) await sbPatch(`teams?id=eq.${t.id}`, { discord_channel_id: tchan });
        }
      } catch (e) { out.errors.push({ provision: t.name, error: String(e.message || e) }); }
    }

    return out;
  },

  /* Community onboarding and the welcome screen (idempotent). v4.68: built from ONBOARDING_* and WELCOME_SCREEN above,
     each write read back, and app_config.discord_onboarding written so the sweep keeps it from here on. Until v4.68
     every failure here came back as a field in a 200 and the July setup quietly lapsed; now any failure throws, so
     the door answers 500 with the reason. The July note, still true: the welcome bot skips members held as pending
     (Rules Screening, a separate Discord setting that stays off). */
  async setupCommunity() {
    const chans = await dApi("GET", `/guilds/${GUILD}/channels`);
    const roles = await dApi("GET", `/guilds/${GUILD}/roles`);
    const out = { onboarding: await applyOnboarding(chans, roles) };
    const at = new Date().toISOString();
    await sbUpsertCfg(ONBOARDING_KEY, JSON.stringify({ managed: true, appliedAt: at }));
    const kept = (await sbGet(`app_config?key=eq.${ONBOARDING_KEY}&select=value`))[0];
    if (!kept || !String(kept.value || "").includes(at)) throw new Error(`onboarding is applied, but app_config.${ONBOARDING_KEY} did not save, so the sweep will not keep it`);
    out.keptBySweep = true;

    const ws = WELCOME_SCREEN.channels.map((w) => ({ w, c: chans.find((c) => c.type === 0 && c.name === w.name) }));
    const missing = ws.filter((x) => !x.c).map((x) => x.w.name);
    if (missing.length) throw new Error(`welcome screen: ${missing.join(", ")} missing (onboarding itself is applied)`);
    const saved = await dApi("PATCH", `/guilds/${GUILD}/welcome-screen`, {
      enabled: true, description: WELCOME_SCREEN.description,
      welcome_channels: ws.map(({ w, c }) => ({ channel_id: c.id, description: w.description, emoji_name: w.emoji })),
    });
    if (!saved || saved.description !== WELCOME_SCREEN.description || (saved.welcome_channels || []).length !== ws.length) {
      throw new Error("welcome screen: Discord did not save it as sent (onboarding itself is applied)");
    }
    out.welcomeScreen = "set";
    return out;
  },

  /* v4.68, read-only: the live onboarding by channel name, what setup=community would change (or why it cannot be
     built), the welcome screen, the Server Guide (bots may only read it), recent onboarding changes from the audit
     log, and who has been through onboarding, with the club members among them (the open question in the note
     above ONBOARDING_KEY). No argument can make it write. */
  async diagOnboarding() {
    const chans = await dApi("GET", `/guilds/${GUILD}/channels`);
    const roles = await dApi("GET", `/guilds/${GUILD}/roles`);
    const nameOf = Object.fromEntries(chans.map((c) => [c.id, c.name]));
    const roleName = Object.fromEntries(roles.map((r) => [r.id, r.name]));
    const named = (ids) => (ids || []).map((id) => nameOf[id] || `(gone: ${id})`);
    const live = await dApi("GET", `/guilds/${GUILD}/onboarding`);
    const out = {
      live: live && !live.__notfound ? {
        enabled: live.enabled, mode: live.mode, belowRequirements: live.below_requirements, defaults: named(live.default_channel_ids),
        prompts: (live.prompts || []).map((p) => ({ title: p.title, required: p.required, singleSelect: p.single_select, inOnboarding: p.in_onboarding,
          options: (p.options || []).map((o) => ({ title: o.title, description: o.description, channels: named(o.channel_ids),
            roles: (o.role_ids || []).map((id) => roleName[id] || id) })) })),
      } : null,
    };
    try {
      const b = buildOnboarding(chans, roles, live && !live.__notfound ? live : null, Date.now());
      out.plan = { changes: onboardingDrift(live, b.payload), defaults: b.defaults, sendable: b.sendable };
    } catch (e) { out.planError = String(e.message || e); }
    try {
      const w = await dApi("GET", `/guilds/${GUILD}/welcome-screen`);
      out.welcomeScreen = w && !w.__notfound ? { description: w.description,
        channels: (w.welcome_channels || []).map((c) => `${nameOf[c.channel_id] || c.channel_id}: ${c.description}`) } : null;
    } catch (e) { out.welcomeScreenError = String(e.message || e); }
    try {
      const g = await dApi("GET", `/guilds/${GUILD}/new-member-welcome`);
      /* v4.83 (commissioner, 2026-12-01: "Double check for me and fix any of my mistakes"): every to-do and resource in
         full (bots may read the Server Guide, never write it, so the office is told what to change): its words, its room,
         whether a to-do asks the member to post (TALK) or only to look (VIEW), and its emoji */
      const emo = (e) => (e && (e.name || e.id)) || null;
      const item = (a) => ({ title: a.title, description: a.description || null, channel: nameOf[a.channel_id] || a.channel_id,
        action: a.action_type === 1 ? "TALK" : a.action_type === 0 ? "VIEW" : a.action_type == null ? null : String(a.action_type), emoji: emo(a.emoji) });
      out.serverGuide = g && !g.__notfound ? { enabled: g.enabled, message: g.welcome_message && g.welcome_message.message,
        authors: (g.welcome_message && g.welcome_message.author_ids) || [],
        todos: (g.new_member_actions || []).map(item), resources: (g.resource_channels || []).map(item) } : null;
    } catch (e) { out.serverGuideError = String(e.message || e); }
    /* audit log types: 166 onboarding created, 167 onboarding updated, 163 and 164 question created and updated,
       191 Server Guide updated. Discord keeps 45 days. */
    out.audit = [];
    for (const t of [166, 167, 163, 164, 191]) {
      try {
        const a = await dApi("GET", `/guilds/${GUILD}/audit-logs?action_type=${t}&limit=5`);
        const who = Object.fromEntries(((a && a.users) || []).map((u) => [u.id, u.global_name || u.username]));
        for (const e of (a && a.audit_log_entries) || []) {
          out.audit.push({ action: t, at: new Date(snowflakeMs(e.id)).toISOString(), by: who[e.user_id] || e.user_id,
            changed: (e.changes || []).map((c) => c.key === "enabled" ? `enabled ${c.old_value} -> ${c.new_value}` : c.key) });
        }
      } catch (e) { out.audit.push({ action: t, error: String(e.message || e) }); }
    }
    out.audit.sort((x, y) => String(y.at || "").localeCompare(String(x.at || "")));
    /* member flag COMPLETED_ONBOARDING is 1 << 1; club roles come from teams.discord_role_id */
    const clubOf = {};
    for (const t of await sbGet("teams?select=name,discord_role_id")) if (t.discord_role_id) clubOf[t.discord_role_id] = t.name;
    const members = { total: 0, completedOnboarding: 0, clubMembersWhoCompleted: [] };
    for (let after = "0"; ;) {
      const chunk = await dApi("GET", `/guilds/${GUILD}/members?limit=1000&after=${after}`);
      if (!Array.isArray(chunk) || !chunk.length) break;
      for (const m of chunk) {
        members.total++;
        if ((Number(m.flags || 0) & 2) !== 2) continue;
        members.completedOnboarding++;
        const clubs = (m.roles || []).map((r) => clubOf[r]).filter(Boolean);
        if (clubs.length) members.clubMembersWhoCompleted.push({ name: m.user.global_name || m.user.username, id: m.user.id, clubs, joined: m.joined_at });
      }
      if (chunk.length < 1000) break;
      after = chunk[chunk.length - 1].user.id;
    }
    out.members = members;
    out.keptBySweep = ((await sbGet(`app_config?key=eq.${ONBOARDING_KEY}&select=value`))[0] || {}).value || null;
    return out;
  },

  async diagGuild() {
    const roles = await dApi("GET", `/guilds/${GUILD}/roles`);
    const chans = await dApi("GET", `/guilds/${GUILD}/channels`);
    const guild = await dApi("GET", `/guilds/${GUILD}`);
    const TYPE = { 0: "text", 2: "voice", 4: "category", 5: "announcement", 13: "stage", 15: "forum" };
    const catName = Object.fromEntries(chans.filter((c) => c.type === 4).map((c) => [c.id, c.name]));
    const catChan = (id) => { const c = id && chans.find((x) => x.id === id); return c ? `#${c.name}` : (id ? `(gone: ${id})` : null); };
    /* v4.81 (commissioner, 2026-12-01: "The announcements channel should be read only so I can add it to the resource
       pages"): who may post in each room, read from the same overwrites Discord does, so a read-only room (a Server Guide
       resource page must be one) is checked from here instead of guessed. everyoneCanPost is @everyone's own VIEW and SEND
       after the room's @everyone overwrite (everyoneMay, the onboarding floor's test); postAllowedTo names every overwrite that
       grants SEND (a role by name, a single member as "(member)"); admin marks roles that post anywhere regardless. */
    const roleName = Object.fromEntries(roles.map((r) => [r.id, r.name]));
    const everyoneBase = (roles.find((r) => r.id === GUILD) || {}).permissions || "0";
    /* v4.82 (same request): every overwrite on every room, by name, with its bits named. The posting check alone could not
       say why Discord offers #welcome and #news as Server Guide resource pages but not #rules, #website, #announcements or
       #season, though all six read the same on posting; the difference is elsewhere in their overwrites. */
    const owList = (c) => (c.permission_overwrites || []).map((o) => ({
      who: o.id === GUILD ? "@everyone" : o.type === 1 ? "(member)" : roleName[o.id] || "(role)",
      allow: PERM_NAMES_OF(o.allow), deny: PERM_NAMES_OF(o.deny),
    }));
    const priv = (c) => {
      const ev = (c.permission_overwrites || []).find((o) => o.id === GUILD);
      return !!ev && (BigInt(ev.deny || "0") & 1024n) === 1024n;
    };
    /* v5.64: every sticker with its id (a removal through discord_reap needs it) and the server's sticker slots. An unreadable
       list is reported in the answer, not thrown, so the rest of the read still comes back. */
    let stickers;
    try {
      stickers = (await guildStickers(guild)).map((s) => ({ id: s.id, name: s.name, description: s.description || null, tags: s.tags || null, available: s.available !== false }));
    } catch (e) { stickers = { error: String(e.message || e) }; }
    /* v5.68: every AutoMod rule with its id, whether it blocks, its patterns and who is exempt (roles and rooms by name), so
       the rules the sweep keeps (the Tagging Disabled rule among them) are checked from here. Read-only; an unreadable list
       is reported in the answer like the stickers. */
    let automod;
    try {
      const rs = await dApi("GET", `/guilds/${GUILD}/auto-moderation/rules`);
      automod = Array.isArray(rs) ? rs.map((r) => ({ id: r.id, name: r.name, enabled: !!r.enabled, trigger: r.trigger_type,
        patterns: (r.trigger_metadata && r.trigger_metadata.regex_patterns) || [], actions: (r.actions || []).map((a) => a.type),
        exemptRoles: (r.exempt_roles || []).map((id) => roleName[id] || id),
        exemptChannels: (r.exempt_channels || []).map((id) => { const c = chans.find((x) => x.id === id); return c ? c.name : id; }) }))
        : { error: "the AutoMod rules did not read" };
    } catch (e) { automod = { error: String(e.message || e) }; }
    return {
      stickers,
      automod,
      stickerSlots: guild && !guild.__notfound ? STICKER_SLOTS[guild.premium_tier] || STICKER_SLOTS[0] : null,
      roles: roles.filter((r) => r.name !== "@everyone")
        .sort((a, b) => b.position - a.position)
        /* v5.19: the role id too, which a removal through discord_reap needs (ids are not secret) */
        .map((r) => ({ id: r.id, name: r.name, color: r.color, hoisted: r.hoist, mentionable: r.mentionable, managed: r.managed,
          admin: (BigInt(r.permissions || "0") & 8n) === 8n })),
      /* v4.78: ids too (a removal through discord_reap needs them, and they are not secret), and where Discord's
         Community settings point */
      community: guild && !guild.__notfound ? {
        rules: catChan(guild.rules_channel_id), updates: catChan(guild.public_updates_channel_id),
        safety: catChan(guild.safety_alerts_channel_id), system: catChan(guild.system_channel_id),
        systemFlags: guild.system_channel_flags, defaultNotifications: guild.default_message_notifications,
        contentFilter: guild.explicit_content_filter, verification: guild.verification_level,
      } : null,
      channels: chans.filter((c) => c.type !== 4).sort((a, b) => a.position - b.position).map((c) => ({
        id: c.id, name: c.name, type: TYPE[c.type] || c.type, category: catName[c.parent_id] || null,
        private: priv(c), topic: c.topic || null, nsfw: !!c.nsfw, slowmode: c.rate_limit_per_user || 0,
        everyoneCanPost: everyoneMay(c, everyoneBase, 1024n | 2048n),   /* posting needs both: a hidden room is not open */
        postAllowedTo: (c.permission_overwrites || []).filter((o) => o.id !== GUILD && (BigInt(o.allow || "0") & 2048n) === 2048n)
          .map((o) => (o.type === 1 ? "(member)" : roleName[o.id] || "(role)")),
        overwrites: owList(c),
        /* v4.68: when the channel last saw a message (a forum: its newest post), from the id Discord already sends, so
           a layout audit reads every channel's activity in this one call (commissioner, 2026-11-28: "reduce unused
           channels") instead of one channel read per channel */
        lastMessageAt: c.last_message_id && /^\d+$/.test(String(c.last_message_id)) ? new Date(snowflakeMs(c.last_message_id)).toISOString() : null,
        /* v5.04: a forum's tags by name, so the tags the FAQ poster needs can be checked without the bot token */
        tags: c.type === 15 ? (c.available_tags || []).map((t) => t.name) : undefined,
      })),
      categories: chans.filter((c) => c.type === 4).sort((a, b) => a.position - b.position).map((c) => ({ id: c.id, name: c.name })),
    };
  },

  async diagStaff() {
    const roles = await dApi("GET", `/guilds/${GUILD}/roles`);
    const byId = Object.fromEntries(roles.map((r) => [r.id, r.name]));
    const office = roles.filter((r) => ["commissioner", "staff"].includes(r.name.toLowerCase()));
    const cfg = await sbGet("app_config?key=eq.discord_staff_channel_ids&select=value");
    const configured = String((cfg[0] && cfg[0].value) || "").split(",").map((s) => s.trim()).filter(Boolean);
    const chans = await dApi("GET", `/guilds/${GUILD}/channels`);
    // same target set the sync enforces: every room under a private category, plus pinned ids
    const privCatIds = chans.filter((c) => c.type === 4 && (/^staff\b/i.test(c.name || "") || /^commissioners?\b/i.test(c.name || ""))).map((c) => c.id);
    const ids = [...new Set([...configured, ...chans.filter((c) => c.type !== 4 && privCatIds.includes(c.parent_id)).map((c) => c.id)])];
    const report = ids.map((cid) => {
      const c = chans.find((x) => x.id === cid);
      if (!c) return { channel: null, configuredId: cid, exists: false };
      const ow = c.permission_overwrites || [];
      const ev = ow.find((o) => o.id === GUILD);
      return {
        channel: "#" + c.name, exists: true,
        hiddenFromEveryone: !!ev && (BigInt(ev.deny || "0") & 1024n) === 1024n,
        canView: ow.filter((o) => (BigInt(o.allow || "0") & 1024n) === 1024n)
          .map((o) => (o.type === 0 ? byId[o.id] || "(role)" : "(member)")),
      };
    });
    return {
      officeRoles: office.map((r) => r.name),
      privateCategories: chans.filter((c) => privCatIds.includes(c.id)).map((c) => c.name),
      staffChannels: report,
    };
  },

  // Who can actually read each club's room. A club room is for THAT club plus the league
  // office — an Owner/GM/AGM role allow would open every club's room to every club's front
  // office, which is a scouting leak rather than a permission subtlety. Read-only; names only.
  async diagTeamrooms() {
    const roles = await dApi("GET", `/guilds/${GUILD}/roles`);
    const byId = Object.fromEntries(roles.map((r) => [r.id, r.name]));
    const chans = await dApi("GET", `/guilds/${GUILD}/channels`);
    const teams = await sbGet("teams?select=code,name,discord_role_id,discord_channel_id");
    const seatNames = ["owner", "general manager", "assistant general manager"];
    const seatIds = roles.filter((r) => seatNames.includes((r.name || "").toLowerCase())).map((r) => r.id);
    const report = teams.map((t) => {
      const c = t.discord_channel_id && chans.find((x) => x.id === t.discord_channel_id);
      if (!c) return { club: t.code, room: null, provisioned: false };
      const ow = c.permission_overwrites || [];
      const ev = ow.find((o) => o.id === GUILD);
      const viewers = ow.filter((o) => (BigInt(o.allow || "0") & 1024n) === 1024n);
      return {
        club: t.code, room: "#" + c.name, provisioned: true,
        hiddenFromEveryone: !!ev && (BigInt(ev.deny || "0") & 1024n) === 1024n,
        clubRoleCanView: viewers.some((o) => o.id === t.discord_role_id),
        canView: viewers.map((o) => (o.type === 0 ? byId[o.id] || "(role)" : "(member)")),
        // the whole point of this check: seat roles must NOT appear above
        seatRolesWithAccess: viewers.filter((o) => seatIds.includes(o.id)).map((o) => byId[o.id]),
      };
    });
    const leaking = report.filter((r) => (r.seatRolesWithAccess || []).length);
    const catsWithSeats = chans.filter((c) => c.type === 4 && /^(team rooms|clubs)$/i.test(c.name || ""))
      .map((c) => ({ category: c.name,
        seatRolesWithAccess: (c.permission_overwrites || [])
          .filter((o) => seatIds.includes(o.id) && (BigInt(o.allow || "0") & 1024n) === 1024n)
          .map((o) => byId[o.id]) }));
    return {
      verdict: leaking.length
        ? `${leaking.length} club room(s) still grant a seat role — every front office can read them`
        : "clean — each club room is visible to its own club plus the league office only",
      teamRooms: report,
      teamRoomsCategory: catsWithSeats,
    };
  },
};

/* ---- the sweep ------------------------------------------------------------------------------
   Returns { status, body } rather than a Response so the scheduled default export below and the
   run-now door in discord-ops.js can share it. opts.budgetMs overrides the member-pass budget
   (tests). */
export async function runSweep(opts = {}) {
  if (!SB_URL || !SB_KEY || !BOT || !GUILD) {
    console.log("discord-sync: missing env (need bot token + guild id + Supabase) — skipping");
    return { status: 200, body: { skipped: "missing env" } };
  }
  // collapse rapid repeat invocations (run-now bursts); scheduled runs are 2 min apart so this never blocks them
  if (await ranRecently("discord-sync", 6)) return { status: 200, body: { skipped: "ran moments ago" } };
  /* The wall clock for the whole run, and the second stamp. The heartbeat above is written at
     start and the result at the end, so a run Netlify kills at 30 s leaves a fresh heartbeat
     beside a stale ok:true result — the Automations chip stays green while nothing completes.
     rl_discord-sync_started is written here so a killed run is visible as started > result.at. */
  const T0 = Date.now();
  const BUDGET_MS = typeof opts.budgetMs === "number" ? opts.budgetMs : MEMBER_PASS_BUDGET_MS;
  try { await sbUpsertCfg("rl_discord-sync_started", new Date(T0).toISOString()); } catch (e) { /* observability only */ }

  /* Everything below runs inside one try: ranRecently already stamped the heartbeat, so a throw
     from any of the early loads would otherwise leave a fresh heartbeat next to a stale ok:true
     result — the Automations panel would show green forever while nothing ran. The catch writes
     a failing result where the panel reads it. */
  try {

  /* v2.35: a failed input load used to leave its map EMPTY and the role pass ran regardless — one
     Supabase blip stripped department, position, Player/FA/RFA/Rookie and Not-Signed-Up roles from
     every member, and the next sweep put them all back. Any load failure below flips this off and
     the managed roles are left exactly as they are for this run. */
  let inputsOk = true; const inputsErr = [];
  /* v4.55: season_over, a member whose roster spot in a season still being played is on a closed club (shared/roles.mjs) */
  /* v6.11: one row a member, so it is read by key in pages (shared/job-io.cjs). Cut short, member 1,001 would read as
     not linked and lose every managed role. */
  const links = await sbAllBy(sbGet, "discord_links?select=profile_id,gamertag,role,discord_id,team_id,discord_username,season_over", "profile_id");
  // staff department picks (site) -> department Discord roles for the officials who chose them
  const deptByProfile = {};
  try { for (const p of await sbGet("profiles?select=id,departments&role=in.(staff,commissioner)")) deptByProfile[p.id] = p.departments || []; }
  catch (e) { inputsOk = false; inputsErr.push("departments: " + String(e.message || e)); }
  /* v463 (FLIP): the staff model (shared/roles.mjs committeesLive: app_config.staff_model) and the committee seats.
     Unknown (null) when a read fails: managed roles are left untouched, and no department or committee furniture is
     built or changed, so a blip can never put the department roles back on anyone after the flip. */
  let committeesOn = null, committees = [];
  const committeeSeats = {};
  try {
    const sm = await sbGet(`app_config?key=eq.${STAFF_MODEL_KEY}&select=value`);
    const on = committeesLive(sm[0] && sm[0].value);
    committees = await sbGet("committees?select=key,name,manager_profile_id&order=sort.asc");
    for (const c of committees) if (c.manager_profile_id) (committeeSeats[c.manager_profile_id] = committeeSeats[c.manager_profile_id] || []).push(c.name);
    committeesOn = on;
  } catch (e) { committees = []; inputsOk = false; inputsErr.push("staff model: " + String(e.message || e)); }
  const bannedIds = new Set((await sbGet("profiles?banned=eq.true&select=id")).map((p) => p.id));
  // current in_guild per profile, so we only write when it changes
  const inGuildById = {};
  const avatarById = {};
  /* every gamertag in use, lower-cased -> its owner, for the rename collision check: the unique
     index on profiles.gamertag is case-sensitive while every consumer of the tag (stat linking,
     @-pills, fuzzyProfile) is case-insensitive, so "the tag is free" must be answered without case */
  const tagOwner = new Map();
  for (const p of await sbAllBy(sbGet, "profiles?select=id,in_guild,avatar_url,gamertag")) {   /* v6.11: paged by id */
    inGuildById[p.id] = p.in_guild; avatarById[p.id] = p.avatar_url;
    if (p.gamertag) tagOwner.set(String(p.gamertag).trim().toLowerCase(), p.id);
  }
  const markGuild = async (pid, v) => { if (inGuildById[pid] !== v) { await sbPatch(`profiles?id=eq.${pid}`, { in_guild: v }); inGuildById[pid] = v; } };
  /* v5.64: city too, for a club sticker's full name (clubStickerFields) */
  const allTeams = await sbGet("teams?select=id,code,name,city,color,color2,logo_url,owner_profile_id,gm_profile_id,agm_profile_id,discord_role_id,discord_channel_id");
  /* v5.11 (commissioner, 2026-12-05: "If the teams existed in season 1, keep their same roles. For the new teams, change the
     now unused teams' roles to the new teams or delete them and add the new teams roles"; "Keep S1 history intact"):
     `teams` is the clubs of the season in play (shared/roles.mjs seasonClubs over public.season_club_ids()), and every club
     pass below works on it alone: the seats, the club roles members wear, posting and role bits, the club room locks, names,
     topics, colors, crests and order, and ensureClubRooms. A retired club's role and room are never rebuilt, renamed,
     recolored or re-crested; a new club with no role or room gets both. `allTeams` (every row) serves only lookups by id
     that name history (the departure log). A failed or empty membership read is no club work this run and the managed
     roles left exactly as they are (inputsOk), never "no clubs": that would strip every club role in the server.
     (`sum` is not declared yet, so the failure goes through inputsErr: tools/tdz-guard.test.cjs.) */
  let teams = [], clubsOk = false;
  try { teams = seasonClubs(allTeams, await sbGet("rpc/season_club_ids")); clubsOk = true; }
  catch (e) { inputsOk = false; inputsErr.push("season clubs: " + String(e.message || e)); }
  const teamRoleId = Object.fromEntries(teams.filter((t) => t.discord_role_id).map((t) => [t.id, t.discord_role_id]));
  // team management role now lives on the team's slots (owner/gm/agm), not profiles.role
  const mgmtRoleByProfile = {};
  for (const t of teams) {
    if (t.owner_profile_id) mgmtRoleByProfile[t.owner_profile_id] = "owner";
    if (t.gm_profile_id) mgmtRoleByProfile[t.gm_profile_id] = "gm";
    if (t.agm_profile_id) mgmtRoleByProfile[t.agm_profile_id] = "agm";
  }

  // player position (current season) -> for position-based Discord roles
  // POS_LABEL / POSITION_ROLES come from shared/roles.mjs (imported at top)
  const posOf = {};
  const camp = new Set();   /* v2.72: roster spots in training camp this season → the Training Camp role */
  const pool = new Set();   /* v463: Season 2's league training camp pool (public.market_pool) → the Training Camp role */
  let marketOn = null;      /* v463: does the market run the season in play (public.market_on)? null = unknown this run */
  try {
    /* v2.36: sign-up positions come from the season taking sign-ups and roster positions from the
       season in play (active, else the lowest-numbered open season). "Newest season" pointed at a
       Season 2 row created ahead of time and would have emptied every position role. */
    const seasons = await sbGet("seasons?select=id,number,status,registration_open&status=neq.complete&order=number.asc");
    const curSeason = seasons.find((s) => s.status === "active") || seasons[0] || null;
    const regSeasonRow = seasons.filter((s) => s.registration_open).sort((a, b) => b.number - a.number)[0] || curSeason;
    /* v6.11: a season's sign-ups are paged by id */
    if (regSeasonRow) for (const r of await sbAllBy(sbGet, `season_registrations?season_id=eq.${regSeasonRow.id}&select=id,profile_id,position`)) if (r.position) posOf[r.profile_id] = r.position;
    if (curSeason) for (const s of await sbGet(`roster_spots?season_id=eq.${curSeason.id}&select=profile_id,position,squad,status`)) {
      if (s.position) posOf[s.profile_id] = s.position; // roster spot wins over signup
      if (s.squad === "tc" && (s.status || "active") === "active") camp.add(s.profile_id);
    }
    /* v463: the database's own pool, never a list rebuilt here. It answers nothing for a season the market does not run
       (market_on, so Season 1 is unchanged) or before that season's draft is complete; a failed read leaves roles as
       they are, like every input above. market_on also decides who sees #free-agency (the channel audience below). */
    if (curSeason) marketOn = (await sbGet(`rpc/market_on?p_season=${curSeason.id}`)) === true;
    if (curSeason) for (const r of await sbGet(`rpc/market_pool?p_season=${curSeason.id}&select=profile_id`)) pool.add(r.profile_id);
  } catch (e) { inputsOk = false; inputsErr.push("positions: " + String(e.message || e)); }


  // guild roles + channels (id -> current name) for auto-rename + id-based assignment
  const guildRoles = await dApi("GET", `/guilds/${GUILD}/roles`);
  const roleNameById = Object.fromEntries(guildRoles.map((r) => [r.id, r.name]));
  const roleColorById = Object.fromEntries(guildRoles.map((r) => [r.id, r.color]));
  const roleMentionableById = Object.fromEntries(guildRoles.map((r) => [r.id, !!r.mentionable]));
  const roleObjById = Object.fromEntries(guildRoles.map((r) => [r.id, r]));
  /* v4.38: "not signed up" is the STORED role (shared/roles.mjs roleIdMap), whatever its season name says */
  const roleId = roleIdMap(guildRoles, (await sbCfgMany(["discord_not_signed_up_role_id"])).discord_not_signed_up_role_id);
  /* v5.68: and "tagging disabled" is the stored role, whatever its name says; two of that name and none on file is none
     (storedRoleId). v5.98: so is "discord suspension", read with a checked read: a failed read is not "nothing on file"
     (sbCfgMany would answer that), so on such a run the role is found by its one name or not at all, and never made
     (ENSURE_ROLES below). v6.22: one read for every hand-given role (HAND_ROLES). The tagging role's id came through
     sbCfgMany until then: one failed read after a rename would have built a second role and dropped every wearer. */
  const handIds = {}; let handIdErr = null;
  try {
    for (const r of await sbGet(`app_config?key=in.(${HAND_ROLES.map(([, , key]) => key).join(",")})&select=key,value`)) handIds[r.key] = String(r.value || "");
  } catch (e) { handIdErr = String(e.message || e); }
  for (const [logical, , key] of HAND_ROLES) {
    const rid = storedRoleId(guildRoles, handIds[key], logical);
    if (rid) roleId[logical] = rid; else delete roleId[logical];
  }
  const guildChannels = await dApi("GET", `/guilds/${GUILD}/channels`);
  const chanNameById = Object.fromEntries(guildChannels.map((c) => [c.id, c.name]));

  const sum = { checked: 0, renamed: 0, roleUpdated: 0, roleRenamed: 0, chanRenamed: 0, notInServer: 0,
    staffChecked: 0, staffLocked: 0, staffMissing: 0, errors: [] };

  /* MUST stay below the `sum` declaration above. This block reports into sum.rights and its catch
     writes sum.errors, so sitting even one line higher puts `sum` in the temporal dead zone and the
     ReferenceError throws from both the body AND the catch — taking the entire sweep down, exactly
     as the @everyone call did once before. Roles, welcomes, departures and channel locks all stop. */
  /* Rights classes (Rule 2.2), the NHL's model: service earns freedom.
       · never held a roster spot        -> unrestricted Free Agent. That is EVERYONE in Season 1,
                                            because the league has no history to accrue against.
       · has played, contract now over,
         fewer than N off-seasons served -> Restricted Free Agent: his former club holds his rights.
       · N or more off-seasons served    -> unrestricted for good.
     N is app_config.rfa_offseasons (default 4) so the office can move the line without a deploy.
     Service counts DISTINCT PRIOR seasons with a roster spot — the current season is excluded,
     because you accrue an off-season by finishing a season, not by starting one.
     Rookie is a separate question (how new are you), not a rights class, so it is computed here
     too but applied independently: no prior-season roster spot and no pick in an EARLIER draft. */
  const rfa = new Set(), rookies = new Set();
  /* v5.19 (commissioner, 2026-12-09: "remove all the unused or old roles on the discord like the old staff roles and the
     Restricted Free Agent role"): the format read below also decides whether the role-ensure pass keeps a Restricted Free
     Agent role. null when the read fails, so nothing is created on a guess. */
  let rightsFormat = null;
  try {
    /* v2.36: "current" = the season in play (active, else the lowest-numbered open season). The
       newest row is not it once a next season exists ahead of time — with Season 2 created in
       September, "newest" made every Season 1 roster spot read as PRIOR service and would have
       handed the whole league Restricted Free Agent roles. */
    const seasonsAll = await sbGet("seasons?select=id,number,status,format&status=neq.complete&order=number.asc");
    const curSeason = seasonsAll.find((s) => s.status === "active") || seasonsAll[0] || null;
    const curId = curSeason && curSeason.id, curNum = (curSeason && curSeason.number) || 1;
    /* v2.48: rights classes exist only in the FULL season format (Rule 2.2). A basic season holds
       nobody's rights, so the Restricted Free Agent role is never granted while one is in play. */
    const rightsOn = !!curSeason && curSeason.format === "full";
    rightsFormat = rightsOn;
    const cfgRows = await sbGet("app_config?key=eq.rfa_offseasons&select=value");
    const RFA_YEARS = Math.max(1, parseInt((cfgRows[0] && cfgRows[0].value) || "4", 10) || 4);

    const priorSeasons = {};          // profile_id -> Set of prior season ids held
    /* v6.11: every season's roster spots, picks and contracts, and every profile: these four only grow, so each is
       paged by id (shared/job-io.cjs). Contracts held 580 rows on 2026-12-22. */
    for (const r of await sbAllBy(sbGet, "roster_spots?select=id,profile_id,season_id")) {
      if (!r.profile_id || !r.season_id || r.season_id === curId) continue;
      (priorSeasons[r.profile_id] = priorSeasons[r.profile_id] || new Set()).add(r.season_id);
    }
    const draftedBefore = new Set();
    for (const d of await sbAllBy(sbGet, "draft_picks?select=id,player_id,season_number")) {
      if (d.player_id && (d.season_number || 0) < curNum) draftedBefore.add(d.player_id);
    }
    // who is on a roster right now, and whose contract still runs — neither is a free agent
    const onRosterNow = new Set();
    if (curId) for (const r of await sbGet(`roster_spots?season_id=eq.${curId}&select=profile_id`)) onRosterNow.add(r.profile_id);
    const underContract = new Set();
    // a deal SIGNED for this season (an extension from last season's window, v2.34) holds the player as an active one does
    for (const c of await sbAllBy(sbGet, `contracts?status=in.(active,signed)&select=id,profile_id,is_manager,start_season,end_season`)) {
      if (c.is_manager) continue;
      if ((c.start_season || 1) <= curNum && (c.end_season || 1) >= curNum) underContract.add(c.profile_id);
    }
    for (const pid of Object.keys(priorSeasons)) {
      if (onRosterNow.has(pid) || underContract.has(pid)) continue;   // not a free agent at all
      if (rightsOn && priorSeasons[pid].size < RFA_YEARS) rfa.add(pid);   // rights still held (full format only)
    }
    for (const p of await sbAllBy(sbGet, "profiles?select=id")) {
      if (!priorSeasons[p.id] && !draftedBefore.has(p.id)) rookies.add(p.id);
    }
    sum.rights = { rfa: rfa.size, rookies: rookies.size, rfaYears: RFA_YEARS, format: rightsOn ? "full" : "basic" };
  } catch (e) { inputsOk = false; inputsErr.push("rights"); sum.errors.push({ rights: String(e.message || e) }); }

  /* @everyone/@here stays with the league office — re-checked every sweep, not just once.
     Must run AFTER `sum` exists: this call sat nine lines above the declaration for one deploy,
     and because the catch block also touches `sum`, the temporal-dead-zone ReferenceError threw
     twice and killed the whole sweep before it could write its result. */
  try { await enforceMentionPolicy(guildRoles, sum); }
  catch (e) { sum.errors.push({ mentionPolicy: String(e.message || e) }); }

  /* Anti-spam baseline, re-asserted every sweep for the same reason the mention policy is: a
     permission changed by hand in the UI, or a role recreated from a template, silently reopens
     the hole and nothing would say so. `teams` (line above) supplies the club role ids; both it
     and `sum` are declared before this point — see the TDZ note above, that mistake cost a sweep. */
  try { await enforcePostingPolicy(guildRoles, teams, sum, roleId); }
  catch (e) { sum.errors.push({ postingPolicy: String(e.message || e) }); }
  /* Elevated bits (events, expressions, thread creation) come off every role the sweep owns, and
     the thread bits off @everyone, every sweep — same reasoning as the two policies above. */
  try { await enforceRoleBits(guildRoles, teams, roleId, sum); }
  catch (e) { sum.errors.push({ roleBits: String(e.message || e) }); }
  try {
    const g0 = await dApi("GET", `/guilds/${GUILD}`);
    if (g0 && !g0.__notfound) await enforceVerificationLevel(g0, sum);
    /* v4.78: the Community settings, on the same read of the server */
    if (g0 && !g0.__notfound) try { await enforceCommunitySettings(g0, guildChannels, sum); } catch (e) { sum.errors.push({ communitySettings: String(e.message || e) }); }
  } catch (e) { sum.errors.push({ verificationLevel: String(e.message || e) }); }
  /* Signed-up members may post links; the not-signed-up may not. Runs after `roleId`,
     `guildChannels` and `sum` (all declared above), for the temporal-dead-zone reason noted on the
     mention policy. */
  /* v5.11: the club rooms' exemption is an exact set, so with no club list this run it would be emptied: skipped instead,
     the membership failure already in sum through inputsErr */
  if (clubsOk) try { await enforceAutomodExemptions(roleId, guildChannels, sum, teams); }
  catch (e) { sum.errors.push({ automodExempt: String(e.message || e) }); }
  /* #scouting-links: the league reads, club management posts. */
  try { await enforcePostOnlyBoards(guildChannels, roleId, sum); }
  catch (e) { sum.errors.push({ postOnlyBoard: String(e.message || e) }); }
  /* Information: the league posts, everyone reads — no member messages or threads anywhere in it. */
  try { await enforceReadOnlyCategories(guildChannels, roleId, sum); }
  catch (e) { sum.errors.push({ readOnlyCategory: String(e.message || e) }); }
  /* Club notices the gateway bot did not post (it is the instant lane; this is the backstop when
     it is down): anything unposted for 5 minutes goes out from here, under the same claim. */
  try { await flushClubNotices(sum); }
  catch (e) { sum.errors.push({ clubNotices: String(e.message || e) }); }

  /* ---- time-critical, cheap, and therefore EARLY (2026-09-17) ----
     The census, the departure diff, the sign-up withdrawals and the two id-keyed room checks all
     run before any guild furniture and long before the member passes, so a sweep that runs out of
     road (a registration-opening tick with hundreds of role PATCHes) has already done the part
     that cannot wait for the next one. */
  /* the departures room (Information, beside #welcome), and its id for the announcer further down */
  try { const dch = await ensureDeparturesChannel(guildChannels, roleId, sum); if (dch && dch.id) sum.__departChanId = dch.id; }
  catch (e) { sum.errors.push({ departChan: String(e.message || e) }); }
  /* One bulk member list per run instead of a GET per linked member. That was ~40 requests against
     the same route every sweep, which exhausted the rate-limit bucket (and every retry) once the
     cadence moved to 2 minutes. Uses the same paginated endpoint as discord-welcome, so it needs
     no extra intent. If the listing fails we fall back to per-member fetches rather than skipping
     the sweep entirely. */
  const memberById = new Map();
  let memberListOk = false;
  try {
    let after = "0";
    for (let page = 0; page < 10; page++) {
      const chunk = await dApi("GET", `/guilds/${GUILD}/members?limit=1000&after=${after}`);
      if (!Array.isArray(chunk) || !chunk.length) break;
      for (const mm of chunk) if (mm.user && mm.user.id) memberById.set(String(mm.user.id), mm);
      if (chunk.length < 1000) break;
      after = chunk[chunk.length - 1].user.id;
    }
    memberListOk = true;
    sum.memberList = memberById.size;
    sum.pendingAtGate = [...memberById.values()].filter((mm) => mm.pending === true).length;
    sum.bots = [...memberById.values()].filter((mm) => mm.user && mm.user.bot).length;
  } catch (e) { sum.errors.push({ memberList: String(e.message || e) }); }

  /* Diff this census against the last one to see who left. Runs before the per-member passes below
     so a departure is logged on the same tick it is noticed, not the next one. */
  /* v5.11: every club row, because the departure log names the club a leaver's link points at (a lookup by id) */
  try { await trackDepartures(memberById, memberListOk, links, allTeams, sum); }
  catch (e) { sum.errors.push({ departures: String(e.message || e) }); }

  /* Sign-ups whose owner has been out of the server past the grace window are withdrawn.
     Deliberately RIGHT after the census lands: the role passes below can take minutes of
     rate-limited Discord calls, and a member whose grace expires this tick but who rejoins
     during that stretch should not be caught by a stale read. Candidates were flagged whole
     ticks ago (the grace is measured in hours), so this never needs the passes below to run
     first. */
  try { await removeDepartedSignups(sum); }
  catch (e) { sum.errors.push({ signupRemoval: String(e.message || e) }); }

  /* v5.20: buy-outs read off the census just taken, and before the timeout pass below reads its board, so a
     Discord-conduct suspension bought out on this tick loses its timeout on this tick too */
  try { await syncBuyouts(memberById, memberListOk, sum); }
  catch (e) { sum.errors.push({ buyouts: String(e.message || e) }); }

  /* v3.11 — the same rule for a member the census finds ROSTERED rather than merely signed up.
     He cannot be told himself: Discord refuses a bot DM to anyone who shares no server with it,
     which the league proved 5 for 5 on exactly this population. So the club's room is told, with
     @cghl management on it, and the club reaches him by whatever means it has.
     Sits right here, immediately after the census, for the same reason the sign-up sweep does:
     the notice and the removal must read a fresh in_guild, not one the role passes have aged. */
  try {
    const acted = (await sbPost("rpc/sweep_roster_departures",
      { p_grace_hours: ROSTER_DEPARTURE_GRACE_HOURS }, "return=representation")) || [];
    if (acted.length) {
      sum.rosterDepartures = acted.map((a) => `${a.action}: ${a.gamertag}${a.club ? " (" + a.club + ")" : ""}`);
    }
    /* v3.50: the sweep isolates each row in its own savepoint and reports a failed row as
       action 'error' instead of rolling the whole sweep back. That keeps one bad row from stopping
       Rule 1.1 for the league, but it must still fail this run loudly, or the watchdog goes green. */
    const bad = acted.filter((a) => a.action === "error");
    if (bad.length) sum.errors.push({ rosterDepartures: bad.map((a) => `${a.gamertag}${a.club ? " (" + a.club + ")" : ""}: ${a.detail}`) });
  } catch (e) { sum.errors.push({ rosterDepartures: String(e.message || e) }); }

  /* v3.18 — a game held for the rest of its clock that never got it. The importer holds a sitting
     short of regulation instead of publishing it as a result (SEA v PIT, Sep 24, went out as a
     40-minute 2-3 and the announced winner was wrong). Almost always the continuation lands within
     minutes. When it does not, the game was abandoned rather than disconnected and a person has to
     rule it, so once the fixture's window has closed it goes to the Statistics desk. */
  try {
    const held = (await sbPost("rpc/review_held_games", { p_grace_hours: 3 }, "return=representation")) || [];
    if (held.length) sum.heldGames = held.map((h) => `${h.fixture} (${h.played_minutes} min)`);
  } catch (e) { sum.errors.push({ heldGames: String(e.message || e) }); }

  // the Team Management category + its rooms (private to the front office) and the FAQ forums —
  // both keyed by stored id, so a rename is followed rather than duplicated
  try { await ensureMgmtCategory(guildChannels, roleId, sum); } catch (e) { sum.errors.push({ mgmtCategory: String(e.message || e) }); }
  try { await ensureFaqForums(guildChannels, roleId, sum); } catch (e) { sum.errors.push({ faqForums: String(e.message || e) }); }

  // Guild ban list (paginated), fetched once per run. Two jobs:
  //  * stop re-PUTting the same ban every 5 minutes for already-banned members
  //  * UNBAN reconciliation — a site Unban must lift the Discord ban too, or the member can
  //    never rejoin the server and (since registration requires membership) is locked out forever
  // v6.21: user id → the ban's reason, so the unban lifts only the bans the league placed (LEAGUE_BAN_REASON)
  const guildBans = new Map();
  try {
    let after = null;
    for (let page = 0; page < 10; page++) {
      const batch = await dApi("GET", `/guilds/${GUILD}/bans?limit=1000${after ? "&after=" + after : ""}`);
      if (!Array.isArray(batch) || !batch.length) break;
      for (const b of batch) if (b.user && b.user.id) guildBans.set(String(b.user.id), b.reason || null);
      if (batch.length < 1000) break;
      after = batch[batch.length - 1].user.id;
    }
  } catch (e) { sum.errors.push({ banList: String(e.message || e) }); }

  // Department roles + their Staff-category rooms first, so the private-channel sweep below can
  // self-heal them the same run. deptRoleByChannel lets that sweep keep each room department-private
  // (its role + commissioners) instead of the category default (all staff).
  /* v463 (FLIP): the department roles and rooms are built only under the department model. After the flip they are left
     exactly as they are (unassigned by the member pass, never deleted: deleting them is the commissioner's later call,
     through discord_reap), and each committee gets its manager role instead (ENSURE_ROLES below). */
  if (committeesOn === false) try { await ensureStaffDepartments(guildChannels, guildRoles, roleId, roleNameById, sum); } catch (e) { sum.errors.push({ staffDepts: String(e.message || e) }); }
  try { await ensureGuildCommands(sum); } catch (e) { sum.errors.push({ commands: String(e.message || e) }); }
  /* One-shot Discord reap: when a club is removed from the league, its role and channel objects
     outlive the database row — the sync creates guild furniture but deliberately never deletes any
     on its own. The commissioner tooling writes the ids to reap into app_config (discord_reap:
     {"roles":[],"channels":[]}); this consumes the list, deletes exactly those ids, and clears the
     key. Explicit ids only — this must never infer what to delete. */
  try {
    const reapCfg = await sbGet(`app_config?key=eq.discord_reap&select=value`);
    if (reapCfg && reapCfg[0] && reapCfg[0].value) {
      const reap = JSON.parse(reapCfg[0].value);
      for (const rid of (reap.roles || [])) {
        try { await dApi("DELETE", `/guilds/${GUILD}/roles/${rid}`); sum.reapedRoles = (sum.reapedRoles || 0) + 1;
          const gi = guildRoles.findIndex((r) => r.id === String(rid)); if (gi >= 0) guildRoles.splice(gi, 1); }
        catch (e) { sum.errors.push({ reapRole: rid, error: String(e.message || e) }); }
      }
      for (const cid of (reap.channels || [])) {
        /* v4.38: dropped from this run's list too, so a reaped channel the sweep keeps (#season-signups) is rebuilt in
           this same run instead of the next one finding it gone */
        try { await dApi("DELETE", `/channels/${cid}`); sum.reapedChannels = (sum.reapedChannels || 0) + 1;
          const gi = guildChannels.findIndex((c) => c.id === String(cid)); if (gi >= 0) guildChannels.splice(gi, 1); }
        catch (e) { sum.errors.push({ reapChannel: cid, error: String(e.message || e) }); }
      }
      /* v5.64: stickers by id; see reapStickers (done in this run, so the carry-over below has no list for them) */
      await reapStickers(reap.stickers, sum);
      /* v5.53: messages by id, after the rooms (a message in a reaped room is already gone); see reapMessages */
      const restMessages = await reapMessages(reap.messages, sum);
      const left = Object.values(restMessages).reduce((n, a) => n + a.length, 0);
      if (left) sum.reapMessagesLeft = left;
      /* consumed — errors above are surfaced but do NOT re-run forever on a dead id (dApi maps
         404 to null, so an already-gone object counts as reaped). v5.53: message ids over this run's call limit go back
         on the key, alone (the roles and rooms are done), and the write is checked: a key that did not clear would run
         again on every sweep. */
      const kr = left
        ? await fetch(`${SB_URL}/rest/v1/app_config?key=eq.discord_reap`, sbOpts({ method: "PATCH", headers: sbHead(), body: JSON.stringify({ value: JSON.stringify({ roles: [], channels: [], messages: restMessages }) }) }))
        : await fetch(`${SB_URL}/rest/v1/app_config?key=eq.discord_reap`, sbOpts({ method: "DELETE", headers: sbHead() }));
      if (!kr.ok) sum.errors.push({ reap: `discord_reap ${left ? "carry-over" : "clear"} -> ${kr.status}` });
    }
  } catch (e) { sum.errors.push({ reap: String(e.message || e) }); }
  const deptRoleByChannel = {};
  for (const d of STAFF_DEPARTMENTS) { const rid = roleId[d.role.toLowerCase()]; if (rid) deptRoleByChannel[d.channel] = rid; }
  try {
    const dmap = {};
    for (const d of STAFF_DEPARTMENTS) if (roleId[d.role.toLowerCase()]) dmap[d.key] = roleId[d.role.toLowerCase()];
    if (Object.keys(dmap).length) await sbUpsertCfg("discord_dept_role_ids", JSON.stringify(dmap));
  } catch (e) { sum.errors.push({ deptRoleIds: String(e.message || e) }); }
  /* The department -> room map, the twin of discord_dept_role_ids above. The gateway bot's instant
     desk alerts (bot/staff-alerts.mjs) resolve a room from this rather than searching the guild by
     name, so a room renamed here is followed there on the next sweep. Matched under the Staff
     category only — a public channel that happens to share the name must never be posted into. */
  try {
    const staffCat = guildChannels.find((c) => c.type === 4 && /^staff\b/i.test(c.name || ""));
    const cmap = {};
    if (staffCat) {
      for (const d of STAFF_DEPARTMENTS) {
        const ch = guildChannels.find((c) => c.name === d.channel && c.parent_id === staffCat.id);
        if (ch && ch.id) cmap[d.key] = ch.id;
      }
    }
    if (Object.keys(cmap).length) await sbUpsertCfg("discord_dept_channel_ids", JSON.stringify(cmap));
    sum.deptChanMapped = Object.keys(cmap).length;
  } catch (e) { sum.errors.push({ deptChannelIds: String(e.message || e) }); }

  // VIEW_CHANNEL(1024)+SEND_MESSAGES(2048)+READ_HISTORY(65536)=68608, the grant every private room below uses
  const MGMT_ALLOW = "68608";
  try { await lockAudienceChannels(guildChannels, roleId, marketOn, sum); } catch (e) { sum.errors.push({ lockChannels: String(e.message || e) }); }

  // Team channels self-heal the same way: private to the club + the league office (Commissioner +
  // Staff). The club-role allow goes in the SAME pass as the @everyone deny (never deny first and
  // stop — the club would lose sight of its own room).
  //
  // The fast-path checks FOUR things, not two. Checking only "hidden + club can view" let two
  // real faults survive indefinitely, because a room that was hidden with its club allowed was
  // never looked at again: #hurricanes and #maple-leafs sat without Staff access, and #penguins
  // kept the Owner/GM/AGM allows its creation pass had added — which let every club's front
  // office read another club's room.
  const staffRoleIds = ["commissioner", "staff"].map((n) => roleId[n]).filter(Boolean);
  // Seat roles are worn across clubs, so they must never appear on a single club's room.
  const seatRoleIds = ["owner", "general manager", "assistant general manager"].map((n) => roleId[n]).filter(Boolean);
  for (const t of teams) {
    if (!t.discord_channel_id || !t.discord_role_id) continue;
    const chan = guildChannels.find((c) => c.id === t.discord_channel_id);
    if (!chan) continue;
    const ow = chan.permission_overwrites || [];
    const everyone = ow.find((o) => o.id === GUILD);
    const clubAllow = ow.find((o) => o.id === t.discord_role_id);
    const hidden = everyone && (BigInt(everyone.deny || "0") & 1024n) === 1024n;
    const clubOk = clubAllow && (BigInt(clubAllow.allow || "0") & 1024n) === 1024n;
    const officeOk = staffRoleIds.every((rid) => {
      const o = ow.find((x) => x.id === rid);
      return o && (BigInt(o.allow || "0") & 1024n) === 1024n;
    });
    // any seat-role overwrite at all, granting or not — none belongs on a club room
    const strays = ow.filter((o) => seatRoleIds.includes(o.id));
    if (hidden && clubOk && officeOk && !strays.length) continue;
    try {
      await dApi("PUT", `/channels/${chan.id}/permissions/${t.discord_role_id}`, { type: 0, allow: MGMT_ALLOW, deny: "0" });
      for (const rid of staffRoleIds) await dApi("PUT", `/channels/${chan.id}/permissions/${rid}`, { type: 0, allow: MGMT_ALLOW, deny: "0" });
      // remove the cross-club seat roles only — a member-specific overwrite or the bot's own
      // integration role is somebody's deliberate choice and is left exactly as it is
      for (const o of strays) {
        await dApi("DELETE", `/channels/${chan.id}/permissions/${o.id}`);
        sum.teamSeatRolesRemoved = (sum.teamSeatRolesRemoved || 0) + 1;
      }
      await dApi("PUT", `/channels/${chan.id}/permissions/${GUILD}`, { type: 0, deny: "1024", allow: "0" });
      sum.teamLocked = (sum.teamLocked || 0) + 1;
    } catch (e) { sum.errors.push({ lockChannel: t.name, error: String(e.message || e) }); }
  }

  // Private categories, and exactly who may read each. The league office is NOT one audience:
  // #commissioner-chat is commissioners only, while the staff rooms are commissioners AND staff.
  // Widening one regex to cover both categories would quietly hand Staff the commissioners' room,
  // so the permitted roles are declared per category instead.
  const PRIVATE_CATEGORIES = [
    { match: /^staff\b/i,          roles: ["commissioner", "staff"] },
    { match: /^commissioners?\b/i, roles: ["commissioner"] },
  ];

  // Each private room is self-healed on every pass, exactly like the club rooms. Membership comes
  // from the category a channel sits in, so a room added months from now is covered without anyone
  // remembering to register it — plus any ids pinned in app_config.discord_staff_channel_ids.
  // SAFETY: a category whose roles don't resolve is skipped entirely. Denying @everyone with no
  // allow in place would hide the room from everybody, including the people who need it.
  try {
    const cfgRows = await sbGet("app_config?key=eq.discord_staff_channel_ids&select=value");
    const pinned = String((cfgRows[0] && cfgRows[0].value) || "")
      .split(",").map((s) => s.trim()).filter(Boolean);

    // channel id -> the role ids permitted to see it
    const target = new Map();
    for (const spec of PRIVATE_CATEGORIES) {
      const allowIds = spec.roles.map((n) => roleId[n]).filter(Boolean);
      if (allowIds.length !== spec.roles.length) {
        sum.errors.push({ lockPrivate: `roles ${spec.roles.join("+")} did not all resolve — category skipped rather than risk hiding it from everyone` });
        continue;
      }
      const catIds = guildChannels.filter((c) => c.type === 4 && spec.match.test(c.name || "")).map((c) => c.id);
      // every channel type, not just text — a private voice room or forum is exactly as private as
      // a text room, and VIEW_CHANNEL is what gates all of them
      for (const c of guildChannels) {
        if (c.type !== 4 && catIds.includes(c.parent_id)) {
          // a department room stays private to ITS role + the commissioners, not all of staff
          const deptRid = deptRoleByChannel[c.name];
          target.set(c.id, deptRid ? [roleId["commissioner"], deptRid].filter(Boolean) : allowIds);
        }
      }
    }
    // pinned ids default to the staff audience, which is what they were registered for
    if (staffRoleIds.length) for (const id of pinned) if (!target.has(id)) target.set(id, staffRoleIds);

    if (target.size) {
      for (const [cid, allowIds] of target) {
        sum.staffChecked++;
        const chan = guildChannels.find((c) => c.id === cid);
        // a pinned room that no longer exists is a misconfiguration, not an outage — count it
        // so the Automations panel shows it, but don't page the watchdog over a deleted channel
        if (!chan) { sum.staffMissing++; continue; }
        const ow = chan.permission_overwrites || [];
        const everyone = ow.find((o) => o.id === GUILD);
        const hidden = everyone && (BigInt(everyone.deny || "0") & 1024n) === 1024n;
        const officeOk = allowIds.every((rid) => {
          const a = ow.find((o) => o.id === rid);
          return a && (BigInt(a.allow || "0") & 1024n) === 1024n;
        });
        if (hidden && officeOk) continue; // already correct
        // grant the permitted roles FIRST, then hide from @everyone (never the other way round)
        for (const rid of allowIds) await dApi("PUT", `/channels/${chan.id}/permissions/${rid}`, { type: 0, allow: MGMT_ALLOW, deny: "0" });
        await dApi("PUT", `/channels/${chan.id}/permissions/${GUILD}`, { type: 0, deny: "1024", allow: "0" });
        sum.staffLocked++;
      }
    }
  } catch (e) { sum.errors.push({ lockPrivate: String(e.message || e) }); }

  // A room's topic states who it's for, and the sweep above states who can actually read it — when
  // those disagree the topic is the one that misleads (#design-suggestions announced itself as
  // "Staff-only" while sitting in the commissioners-only category). Canonical topics live in
  // app_config.discord_channel_topics as {"channel-name": "topic"} so they can be corrected without
  // a deploy, and are reconciled here the same way club topics are.
  try {
    const rows = await sbGet("app_config?key=eq.discord_channel_topics&select=value");
    const want = rows[0] && rows[0].value ? JSON.parse(rows[0].value) : null;
    if (want) {
      // Only text-like channels carry a topic — voice and stage reject it outright with a 400.
      const TOPIC_TYPES = [0, 5, 15];
      for (const [name, topic] of Object.entries(want)) {
        const chan = guildChannels.find((c) => c.name === name && TOPIC_TYPES.includes(c.type));
        if (!chan || (chan.topic || "") === topic) continue;
        // one unhappy channel must not abandon the rest of the map
        try {
          await dApi("PATCH", `/channels/${chan.id}`, { topic });
          sum.topicsFixed = (sum.topicsFixed || 0) + 1;
        } catch (e) { sum.errors.push({ channelTopic: name, error: String(e.message || e).slice(0, 140) }); }
      }
    }
  } catch (e) { sum.errors.push({ channelTopics: String(e.message || e) }); }

  // (0) keep each team's Discord ROLE (name + color) + CHANNEL name in sync with the site
  for (const t of teams) {
    try {
      if (t.discord_role_id && roleNameById[t.discord_role_id]) {
        const patch = {};
        if (roleNameById[t.discord_role_id] !== t.name) { patch.name = t.name; sum.roleRenamed++; }
        // role color mirrors the club's primary color from the site (teams.color hex -> int)
        const wantColor = /^#?[0-9a-f]{6}$/i.test(t.color || "") ? parseInt(String(t.color).replace("#", ""), 16) : null;
        if (wantColor != null && roleColorById[t.discord_role_id] !== wantColor) {
          patch.color = wantColor; sum.roleRecolored = (sum.roleRecolored || 0) + 1;
        }
        /* Club roles are MENTIONABLE (2026-09-14): a club's management rallies its room with an
           @Club ping — in the team channel and in any channel they can post in — and Discord's only
           other way to let someone ping a non-mentionable role is MENTION_EVERYONE, which is the
           server-wide megaphone enforceMentionPolicy exists to keep with the league office. A role
           ping reaches only that club's members, so it needs none of that. Reconciled here every
           sweep so a hand-edit in the UI cannot quietly switch it back off. */
        if (roleMentionableById[t.discord_role_id] !== true) {
          patch.mentionable = true; sum.clubRoleMentionable = (sum.clubRoleMentionable || 0) + 1;
        }
        if (Object.keys(patch).length) await dApi("PATCH", `/guilds/${GUILD}/roles/${t.discord_role_id}`, patch);
      }
      const wantSlug = slug(t.name);
      // The topic names the club, so a rename has to carry into it too. Syncing only the name is how
      // every team room ended up advertising a club that no longer exists ("Private room for the
      // Aurora Blades" sitting on #dallas-stars). Name and topic go in one PATCH — same rate limit.
      const wantTopic = `Private room for the ${t.name}: roster, lineups, and team talk. Visible only to the club and staff.`;
      if (t.discord_channel_id && chanNameById[t.discord_channel_id]) {
        const cur = guildChannels.find((c) => c.id === t.discord_channel_id);
        const cpatch = {};
        if (chanNameById[t.discord_channel_id] !== wantSlug) { cpatch.name = wantSlug; sum.chanRenamed++; }
        if (cur && (cur.topic || "") !== wantTopic) { cpatch.topic = wantTopic; sum.chanRetopic = (sum.chanRetopic || 0) + 1; }
        if (Object.keys(cpatch).length) await dApi("PATCH", `/channels/${t.discord_channel_id}`, cpatch);
      }
    } catch (e) { sum.errors.push({ team: t.name, error: String(e.message || e) }); }
  }

  // ensure a Discord role exists for every position (created once, then reused)
  for (const pn of POSITION_ROLES) {
    if (!roleId[pn.toLowerCase()]) {
      try {
        const created = await dApi("POST", `/guilds/${GUILD}/roles`, { name: pn, mentionable: false, permissions: rolePermissionsAtBirth(pn, guildRoles) });
        if (created && created.id) { roleId[pn.toLowerCase()] = created.id; roleNameById[created.id] = pn; guildRoles.push(created); sum.rolesCreated = (sum.rolesCreated || 0) + 1; }
      } catch (e) { sum.errors.push({ role: pn, error: String(e.message || e) }); }
    }
  }

  // managed role ids = static roles + position roles (by name) + every team's role (by stored id)
  // MANAGED_STATIC comes from shared/roles.mjs (imported at top)
  // ensure the roles the automations depend on exist (created once, then reused; the flag is mentionable):
  //  Staff (members ping the officials), the front-office roles (gate the Team Management rooms),
  //  and "Not Signed Up" (the daily sign-up reminder pings this one role).
  const ENSURE_ROLES = [["Training Camp", true], ["Staff", true], ["Owner", true], ["General Manager", true], ["Assistant General Manager", true], ["CGHL Management", true], ["Not Signed Up", true], ["Rookie", true],
    /* v4.73: the unlinked member's role; not mentionable (only the league office, which may mention any role, can ping it) */
    ["Not Signed In", false],
    /* v5.68: worn by every member without Tagging Disabled (syncTagging); the AutoMod rule exempts it */
    ["Can Tag", false],
    /* v5.05: the one role that may create invites, given to members who completed onboarding (syncOnboarded) */
    ["Verified", false]];
  /* v5.19: Restricted Free Agent exists only while a full-format season is in play (Rule 2.2): a basic season holds nobody's
     rights, so the role was deleted on the commissioner's word (2026-12-09) and comes back only when a full-format season
     starts. ROLE_PROPS below skips it while it is absent. */
  if (rightsFormat === true) ENSURE_ROLES.push(["Restricted Free Agent", true]);
  /* v5.68: the tagging role is the office's own (made by hand on 2026-12-17), adopted by its stored id, else its one name
     (storedRoleId above), so the loop below makes it only when no role carries that name at all and never builds a second
     one. Two of that name and no stored id is an error, and nothing is guessed. Born a label, never mentionable.
     v5.98: Discord Suspension the same way, and never made on a run whose stored id did not read. v6.22: every hand-given
     role (HAND_ROLES), Messaging Disabled among them, by this one rule. */
  if (handIdErr) sum.errors.push({ handRoles: "the stored ids of the hand-given roles did not read, so none was made this run", error: handIdErr });
  else for (const [logical, name, key] of HAND_ROLES) {
    const named = guildRoles.filter((r) => String(r.name || "").toLowerCase() === logical);
    if (!roleId[logical] && named.length > 1) sum.errors.push({ handRoles: `${named.length} roles are named ${name} and none is on file (${key}): keep one, or store its id` });
    else ENSURE_ROLES.push([name, false]);
  }
  /* v463 (FLIP; commissioner 2026-11-23: "only committee managers also wear their committee manager role"): under the
     committee model, one role per public.committees row, mentionable like the department roles so staff can reach a
     committee's manager. Created when missing, never deleted (a retired committee's role is the office's to reap by id). */
  if (committeesOn === true) for (const c of committees) ENSURE_ROLES.push([committeeRoleName(c.name), true]);
  for (const [name, mentionable] of ENSURE_ROLES) {
    if (roleId[name.toLowerCase()]) continue;
    try {
      const created = await dApi("POST", `/guilds/${GUILD}/roles`, { name, mentionable, permissions: rolePermissionsAtBirth(name, guildRoles) });
      if (created && created.id) { roleId[name.toLowerCase()] = created.id; roleNameById[created.id] = name; guildRoles.push(created); sum.rolesCreated = (sum.rolesCreated || 0) + 1; }
    } catch (e) { sum.errors.push({ role: name, error: String(e.message || e) }); }
  }
  /* v5.68: each hand-given role's id is kept on file, so a rename never loses it (v5.98: with a checked write) */
  if (!handIdErr) for (const [logical, , key] of HAND_ROLES) {
    if (roleId[logical] && roleId[logical] !== handIds[key]) await sbUpsertCfg(key, roleId[logical]).catch(cfgNotSaved(sum, key));
  }
  /* v6.22 (commissioner, 2026-12-29: "I would like you to name the no tagging role to "Tagging Disabled""): OLD_TAG_NAME */
  if (roleNameById[roleId[TAGGING_DISABLED]] === OLD_TAG_NAME) {
    try { await dApi("PATCH", `/guilds/${GUILD}/roles/${roleId[TAGGING_DISABLED]}`, { name: "Tagging Disabled" }); }
    catch (e) { sum.errors.push({ handRoles: "Disabled Tagging was not renamed Tagging Disabled", error: String(e.message || e) }); }
  }
  // Reconcile properties on the EXISTING static roles — ENSURE_ROLES only sets them at creation,
  // so roles seeded before the intent changed drifted (Owner and AGM ended up mentionable:false,
  // and the senior Owner role sat un-hoisted below the hoisted GM). Enforce the declared config.
  //   [name, mentionable, hoist]
  const ROLE_PROPS = [
    ["Owner", true, true], ["General Manager", true, true], ["Assistant General Manager", true, false],
    /* the whole front office in one handle — mentionable so the league office can reach every
       Owner, GM and AGM at once; not hoisted, because the three seat roles already head the list */
    ["CGHL Management", true, false],
    ["Staff", true, true], ["Commissioner", true, true], ["Not Signed Up", true, false],
    /* the two rights classes sit beside Free Agent, and Rookie beside them — mentionable so the
       office can address a class at once, unhoisted so they do not crowd the seat roles */
    ["Restricted Free Agent", true, false], ["Rookie", true, false],
    /* v2.72: camp players, so management can address its camp at once; unhoisted, a badge not a rank */
    ["Training Camp", true, false],
    /* v4.73: a label, not a rank: unhoisted, and not mentionable by members (about a hundred accounts wear it) */
    ["Not Signed In", false, false],
    /* v5.05: a permission carrier, not a rank */
    ["Verified", false, false],
    /* v5.68: a label on nearly everyone: never a rank, never a ping */
    ["Can Tag", false, false],
    /* v5.98: a label on the suspended: never a rank, never a ping (v6.22: nor on the silenced) */
    ["Discord Suspension", false, false],
    ["Messaging Disabled", false, false],
  ];
  for (const [name, mentionable, hoist] of ROLE_PROPS) {
    const rid = roleId[name.toLowerCase()];
    const cur = rid && roleObjById[rid];
    if (!cur) continue;
    if (cur.mentionable !== mentionable || cur.hoist !== hoist) {
      try {
        await dApi("PATCH", `/guilds/${GUILD}/roles/${rid}`, { mentionable, hoist });
        sum.roleUpdated = (sum.roleUpdated || 0) + 1;
      } catch (e) { sum.errors.push({ roleProps: name, error: String(e.message || e) }); }
    }
  }
  /* v6.03: caught on its own now that sbUpsertCfg throws on a refused write, so one refused key is an error on the
     run and never the end of the sweep */
  if (roleId["not signed up"]) await sbUpsertCfg("discord_not_signed_up_role_id", roleId["not signed up"]).catch(cfgNotSaved(sum, "discord_not_signed_up_role_id"));
  // Publish a name->id map of the league roles so the DATABASE can render @role pills too
  // (public._role_tag reads this). Without it the DB can only bold a role name.
  try {
    /* "cghl management" is the one role that covers all three front-office seats; the weekly
       lineup reminder pings it instead of three separate roles (commissioner, 2026-09-22). It is
       published here with the rest so there is no second place that has to learn its id. */
    const wanted = ["staff", "commissioner", "owner", "general manager", "assistant general manager", "player", "free agent", "not signed up", "cghl management", NOT_SIGNED_IN];
    const map = {};
    for (const n of wanted) if (roleId[n]) map[n] = roleId[n];
    if (Object.keys(map).length) await sbUpsertCfg("discord_role_ids", JSON.stringify(map));
  } catch (e) { sum.errors.push({ roleIdMap: String(e.message || e) }); }
  /* v4.78: the layout first, so each room's owner below finds it under its new name in its new category */
  try { await ensureLayout(guildChannels, roleId, sum); } catch (e) { sum.errors.push({ layout: String(e.message || e) }); }
  try { await ensureAnnouncements(guildChannels, roleId, sum); } catch (e) { sum.errors.push({ announcements: String(e.message || e) }); }
  try { await ensureCommunityChannels(guildChannels, teams, roleId, sum); } catch (e) { sum.errors.push({ communityChannels: String(e.message || e) }); }
  /* v4.68: the onboarding setup=community applied, put back when it drifts; a setup that cannot be built fails the run */
  try { await ensureOnboarding(guildChannels, guildRoles, sum); } catch (e) { sum.errors.push({ onboarding: String(e.message || e) }); }
  /* v4.83: the #welcome greeting follows the Server Guide (shared/welcome-text.cjs) */
  try { await keepWelcomeGuideSwitch(sum); } catch (e) { sum.errors.push({ welcomeGuide: String(e.message || e) }); }
  /* v5.69: #games stays in every channel list (keepAlwaysShown) */
  try { await keepAlwaysShown(guildChannels, sum); } catch (e) { sum.errors.push({ alwaysShown: String(e.message || e) }); }
  /* after the Team Rooms category is in place: give any club still missing a role or room one
     (a club created by an approved owner application arrives with neither) */
  try { await ensureClubRooms(guildChannels, guildRoles, teams, roleId, sum); } catch (e) { sum.errors.push({ clubRooms: String(e.message || e) }); }
  /* a club that rebranded or relocated: bring its role + room name/colour back in line with the DB */
  try { await syncClubIdentity(guildChannels, guildRoles, teams, sum); } catch (e) { sum.errors.push({ clubIdentity: String(e.message || e) }); }
  try { await syncRoleIcons(guildRoles, teams, roleId, sum); } catch (e) { sum.errors.push({ roleIcons: String(e.message || e) }); }
  /* v5.64: a sticker for every club of the season in play, from its logo; it never deletes one (syncClubStickers) */
  try { await syncClubStickers(teams, sum); } catch (e) { sum.errors.push({ clubStickers: String(e.message || e) }); }
  /* club colours above the front-office seats, so a player's name shows their club */
  try { await ensureRoleOrder(guildRoles, teams, roleId, sum); } catch (e) { sum.errors.push({ roleOrder: String(e.message || e) }); }

  const managedIds = managedRoleIds(roleId, teams, committees);

  // Current-season registration drives the three participation roles. `registered` is populated
  // year-round (not only while the window is open) so Player and Free Agent stay coherent all
  // season; `regOpen` is the narrower "sign-ups still open" flag that drives Not Signed Up.
  let regOpen = false; const registered = new Set(), playing = new Set(); let regSeasonId = null, regNumber = null;
  try {
    const s = (await sbGet("seasons?select=id,number,registration_open&registration_open=is.true&order=number.desc&limit=1"))[0]
      || (await sbGet("seasons?select=id,number,registration_open,status&status=neq.complete&order=number.asc&limit=1"))[0];   /* v2.36: the season in play, never the newest */
    if (s) {
      regOpen = !!s.registration_open;   /* Rule 1.1 (v2.8): the deadline never closes registration */
      regNumber = s.number || null;
      for (const r of await sbAllBy(sbGet, `season_registrations?season_id=eq.${s.id}&select=id,profile_id`)) registered.add(r.profile_id);   /* v6.11: paged by id */
      regSeasonId = s.id;
    }
  } catch (e) { inputsOk = false; inputsErr.push("registrations"); sum.errors.push({ regStatus: String(e.message || e) }); }
  /* v4.38: the sign-up role carries the number of the season taking sign-ups ("S2 Not Signed Up"). Renamed only while
     a season takes sign-ups; between windows nobody wears it and the last name stands. Any other role that looks like
     it is reported (signupRoleStrays) for the office to reap by id, never deleted here. */
  if (regOpen && regNumber && roleId[NOT_SIGNED_UP]) {
    const rid = roleId[NOT_SIGNED_UP], want = notSignedUpName(regNumber);
    if (roleNameById[rid] && roleNameById[rid] !== want) {
      try { await dApi("PATCH", `/guilds/${GUILD}/roles/${rid}`, { name: want }); roleNameById[rid] = want; sum.signupRoleRenamed = want; }
      catch (e) { sum.errors.push({ signupRoleName: String(e.message || e) }); }
    }
  }
  { const strays = notSignedUpStrays(guildRoles, roleId); if (strays.length) sum.signupRoleStrays = strays; }
  /* v3.98 (commissioner): the season IN PLAY keeps its registrants Player and Free Agent until it ends (shared/roles.mjs).
     A failed load leaves managed roles untouched this run, like every other input, rather than stripping them. */
  try {
    const act = (await sbGet("seasons?select=id&status=eq.active&order=number.asc&limit=1"))[0];
    if (act && act.id !== regSeasonId)
      for (const r of await sbAllBy(sbGet, `season_registrations?season_id=eq.${act.id}&select=id,profile_id`)) playing.add(r.profile_id);   /* v6.11: paged by id */
  } catch (e) { inputsOk = false; inputsErr.push("in-play registrations"); sum.errors.push({ playing: String(e.message || e) }); }

  if (!inputsOk) sum.errors.push({ inputs: "load failed (" + inputsErr.join("; ") + ") — managed roles left untouched this run" });
  /* The two member passes are the only part of the sweep whose cost scales with the server, and
     they run LAST for that reason: everything time-critical above has already landed. They stop
     when the budget is spent and the result says so (partial, membersLeft); the next tick picks
     the remainder up, because a member that needed nothing is a no-op that costs no request. */
  const outOfTime = () => Date.now() - T0 > BUDGET_MS;
  /* (loaded here, after `sum` exists: tools/tdz-guard.test.cjs) */
  /* v3.51 (commissioner, 2026-09-28, Q7): a member suspended for Discord conduct to a date is "in
     timeout for the length of their suspension". The suspension ends at 11:59 PM ET on its last
     day; Discord caps a timeout at 28 days, so a longer one is renewed on a later tick. Only a
     timeout this sync set is ever cleared (a moderator's own is left alone): what it set is kept in
     app_config.discord_timeouts_applied.
     v4.74 (commissioner, 2026-12-01: "If a player is suspended due to discord violations like [a member] is, the should
     be set in timeout on the discord server until their suspension is complete"): every running Discord-conduct
     suspension, of any length, from public.discord_timeout_board(), which reads suspensions.venue and
     suspension_running_at (the one definition of running). The v3.51 read here took date suspensions only and judged
     "running" by its own filter, so a game-count or rest-of-season one timed nobody out (the ledger was still empty on
     2026-12-01). A board row with no ends_at has no fixed end (a game count or a season): TIMEOUT_OPEN.
     A failed read of the board or the ledger now skips the timeouts for this tick (null) and says so. Before, a failed
     board read left an empty map, which cleared every timeout this sync had set, and a failed ledger read (sbCfgMany
     swallows errors) started an empty ledger that the save below then wrote over the real one. */
  let timeoutUntil = new Map();
  try {
    for (const r of await sbGet("rpc/discord_timeout_board")) timeoutUntil.set(r.profile_id, r.ends_at || TIMEOUT_OPEN);
  } catch (e) { timeoutUntil = null; sum.errors.push({ timeouts: String(e.message || e) }); }
  /* v4.75: the ledger is keyed by member then account (readTimeoutLedger reads a v4.74 one into that shape) and is
     written by syncTimeouts itself, ahead of each call, with a checked write; the save after the member pass is gone */
  let timeoutLedger = null;
  try {
    const row = (await sbGet(`app_config?key=eq.${TIMEOUTS_KEY}&select=value`))[0];
    timeoutLedger = readTimeoutLedger(row && row.value, links);
  } catch (e) { sum.errors.push({ timeoutsLedger: String(e.message || e) }); }
  /* v5.98: the Discord Suspension role's ledger (the accounts this sweep gave it to), read with a checked read, and the
     wearers it did not dress (suspensionHolds): syncTimeouts holds those, syncSuspensionRole moves the rest */
  let suspensionGiven = null;
  try {
    const row = (await sbGet(`app_config?key=eq.${SUSP_GIVEN_KEY}&select=value`))[0];
    suspensionGiven = readSuspensionGiven(row && row.value);
  } catch (e) { sum.errors.push({ suspensionRoleLedger: String(e.message || e) }); }
  /* v6.22: a hand-given role goes back on a wearer who left and came back first (keepHandRoles). When it cannot tell who
     that is, the wearers are unknown too (null), so no hand hold is let go on that tick */
  let suspensionHeld = null;
  try {
    await keepHandRoles({ memberById, memberListOk, inputsOk, roleId, suspensionGiven }, sum);
    suspensionHeld = suspensionHolds({ memberById, memberListOk, roleId, links, suspensionGiven });
  } catch (e) { sum.errors.push({ handRoles: "the wearers on file could not be used, so no hand hold changed this run", error: String(e.message || e) }); }
  sum.suspensionHeld = suspensionHeld ? suspensionHeld.size : null;
  const ctx = { links, bannedIds, guildBans, memberById, memberListOk, markGuild, avatarById, tagOwner, inputsOk,
    roleId, teamRoleId, registered, playing, regOpen, mgmtRoleByProfile, deptByProfile, posOf, rfa, rookies, camp, managedIds, pool, committeesOn, committeeSeats,
    timeoutUntil, timeoutLedger, suspensionGiven, suspensionHeld };
  /* v4.75: before the member passes, which the budget may cut short: a timeout is enforcement, and the pass is small */
  try { await syncTimeouts(ctx, sum); }
  catch (e) { sum.errors.push({ timeoutPass: String(e.message || e) }); }
  /* v5.98: then the Discord Suspension role follows the board, still ahead of the member passes (syncSuspensionRole) */
  try { await syncSuspensionRole(ctx, sum); }
  catch (e) { sum.errors.push({ suspensionRole: String(e.message || e) }); }
  await syncLinkedMembers(ctx, sum, outOfTime);
  try { await syncUnlinkedMembers(ctx, sum, outOfTime); }
  catch (e) { sum.errors.push({ unlinkedPass: String(e.message || e) }); }
  try { await syncOnboarded(ctx, sum, outOfTime); }
  catch (e) { sum.errors.push({ onboardedPass: String(e.message || e) }); }
  /* v5.68: Can Tag, then the Tagging Disabled rule that exempts it (syncTagging) */
  try { await syncTagging(ctx, sum, outOfTime, guildRoles); }
  catch (e) { sum.errors.push({ tagging: String(e.message || e) }); }
  sum.elapsedMs = Date.now() - T0;

  console.log("discord-sync:", JSON.stringify(sum));
  // per-run result for the Automations panel — red chip + last error when a run fails
  /* v6.03: a result that did not save cannot say so in itself, and the panel kept showing the last good run. The sweep
     answers 500 instead, which the job host records as a failed run (edge/serve-job.mjs, jobs/host-gate.mjs). */
  let resultSaved = false;
  try {
    /* v6.11: this result is rewritten every 2 minutes and read every 15, so one failed sweep was gone before the
       watchdog looked. It carries its last failure for six hours now (lastFailure, shared/job-io.cjs). */
    const saved = await fetch(`${SB_URL}/rest/v1/app_config`, sbOpts({ method: "POST", headers: { ...sbHead(), Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({ key: "rl_discord-sync_result", value: JSON.stringify(await withLastFailure(sbGet, "rl_discord-sync_result", {
        at: new Date().toISOString(), ok: sum.errors.length === 0, checked: sum.checked,
        /* a run cut short by the time budget is a fact the panel must show, not an error */
        partial: !!sum.partial, membersLeft: sum.membersLeft || 0, elapsedMs: sum.elapsedMs,
        unlinkedSeen: sum.unlinkedSeen, unlinkedTagged: sum.unlinkedTagged, unlinkedHeld: sum.unlinkedHeld || 0, unlinkedSkipped: sum.unlinkedSkipped || 0,
        renamed: sum.renamed, renameCollisions: sum.renameCollisions || 0,
        /* v6.21: the site's bans made real on Discord, both ways; an unban that worked was invisible here before */
        banned: sum.banned || 0, unbanned: sum.unbanned || 0, bansKept: sum.bansKept || 0,
        roleBitsStripped: sum.roleBitsStripped || 0, disboardManageChannels: sum.disboardManageChannels || null,
        automodPruned: sum.automodPruned || 0, feedsLocked: sum.feedsLocked || 0,
        mgmtRoomsHealed: sum.mgmtRoomsHealed || 0, mgmtRoomsAdopted: sum.mgmtRoomsAdopted || 0,
        faqForumsAdopted: sum.faqForumsAdopted || 0, faqForumsHealed: sum.faqForumsHealed || 0,
        departRowsWritten: sum.departRowsWritten || 0, clubNoticeBookkeeping: sum.clubNoticeBookkeeping || 0,
        gate: sum.gate, guildMemberCount: sum.guildMemberCount, memberList: sum.memberList,
        departed: sum.departed || 0, departAnnounced: sum.departAnnounced || 0,
        signupsRemoved: (sum.signupsRemoved || []).length,
        roleGradients: sum.roleGradients || 0, roleGradientUnsupported: sum.roleGradientUnsupported || null,
        roleIcons: sum.roleIcons || 0,
        signupRoleRenamed: sum.signupRoleRenamed || null, signupRoleStrays: sum.signupRoleStrays || null,
        automodExempted: sum.automodExempted || 0, automodMgmtExempted: sum.automodMgmtExempted || 0, automodChannels: sum.automodChannels || 0,
        automodCreated: sum.automodCreated || null, automodGifAllow: sum.automodGifAllow || 0,
        automodMissing: sum.automodMissing || null, boardsLocked: sum.boardsLocked || 0, infoLocked: sum.infoLocked || 0,
        clubNoticesPosted: sum.clubNoticesPosted || 0,
        reapedRoles: sum.reapedRoles || 0, reapedChannels: sum.reapedChannels || 0,
        /* v5.55: the reap's messages (v5.53): sent to Discord this run, and carried to the next sweep over the call limit.
           Until v5.55 the report named neither, so the first message reap (2026-12-14, 511 availability notices in the club
           rooms) showed only a cleared key and errCount 0, and only reading the rooms again proved it worked */
        reapedMessages: sum.reapedMessages || 0, reapMessagesLeft: sum.reapMessagesLeft || 0,
        /* v5.64: the club stickers made and renamed this run, and the stickers the reap removed (the clubs' states are in
           app_config discord_club_stickers) */
        clubStickersMade: sum.clubStickersMade || 0, clubStickersRenamed: sum.clubStickersRenamed || 0, reapedStickers: sum.reapedStickers || 0,
        /* v5.68: the Tagging Disabled pass: Can Tag given and taken this run, members still without it, and the AutoMod
           rule's id, whether it blocks, and what a sweep put back on it */
        canTagAdded: sum.canTagAdded || 0, canTagRemoved: sum.canTagRemoved || 0, canTagMissing: sum.canTagMissing == null ? null : sum.canTagMissing,
        taggingRule: sum.taggingRule || null, taggingRuleOn: sum.taggingRuleOn == null ? null : sum.taggingRuleOn,
        taggingRuleCreated: !!sum.taggingRuleCreated, taggingRuleHealed: sum.taggingRuleHealed || null,
        /* v6.22: the accounts on file for each hand-given role, the ones who left included, and the roles put back on
           members who left and came back this run */
        handRoles: sum.handRoles || null, handRolesPutBack: sum.handRolesPutBack || 0,
        /* v5.98: the Discord Suspension role: its id, given and taken this run, and the wearers a hand role holds, Messaging
           Disabled included (null: not read this run) */
        suspensionRole: roleId[DISCORD_SUSPENSION] || null, suspensionRoleGiven: sum.suspensionRoleGiven || 0,
        suspensionRoleTaken: sum.suspensionRoleTaken || 0, suspensionHeld: sum.suspensionHeld == null ? null : sum.suspensionHeld,
        /* v5.20: the buy-out pass (holders, redeemed, and a purchase waiting on a sanction it does not cover), so a waiting
           member shows on the panel instead of only in this run's response */
        buyouts: sum.buyouts || null,
        postingStripped: sum.postingStripped || 0, postingGranted: sum.postingGranted || 0,
        verificationRaised: sum.verificationRaised || null,
        mentionStripped: sum.mentionStripped || 0,
        pendingAtGate: sum.pendingAtGate, bots: sum.bots,
        staffChecked: sum.staffChecked, staffLocked: sum.staffLocked, staffMissing: sum.staffMissing,
        /* v5.11: the number of clubs read for the season in play (null when that read failed). It is also the release-order
           proof: sql/2026-12-05-season-clubs-switch-v511c.sql refuses unless a result carrying it is under 15 minutes old,
           so the switch never runs while the sweep that walks every teams row is still deployed (review 2026-12-05) */
        seasonClubs: clubsOk ? teams.length : null,
        errCount: sum.errors.length, lastError: sum.errors[0] ? JSON.stringify(sum.errors[0]).slice(0, 200) : null
      })), updated_at: new Date().toISOString() }) }));
    if (!saved.ok) throw new Error(`${saved.status} ${(await saved.text()).slice(0, 140)}`);
    resultSaved = true;
  } catch (e) {
    sum.errors.push({ result: "the run result did not save: " + String(e.message || e) });
    console.error("discord-sync: the run result did not save:", String(e.message || e));
  }
  return { status: resultSaved ? 200 : 500, body: sum };

  } catch (e) {
    // the heartbeat is already stamped — record the failure or the panel lies green
    try {
      /* v6.11: a failed run is its own lastFailure (withLastFailure reads nothing for one), so the next clean sweep carries it */
      await fetch(`${SB_URL}/rest/v1/app_config`, sbOpts({ method: "POST", headers: { ...sbHead(), Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify({ key: "rl_discord-sync_result", value: JSON.stringify(await withLastFailure(sbGet, "rl_discord-sync_result", {
          at: new Date().toISOString(), ok: false, errCount: 1,
          lastError: String(e.message || e).slice(0, 200)
        })), updated_at: new Date().toISOString() }) }));
    } catch (e2) { console.error("discord-sync: the failure result did not save either:", String(e2.message || e2)); }   /* the 500 below still marks the run failed */
    return { status: 500, body: { error: String(e.message || e) } };
  }
}

/* the scheduled entry point: the host the database names (edge/serve-job.mjs, or the Netlify stand-in) calls this every two
   minutes with no useful request */
export default async () => {
  const r = await runSweep();
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
};

/* Exposed for tools/departures.test.mjs. The departure tracker is the one part of this file whose
   failure mode is silent and public — a false mass-departure would page the commissioners with a
   fake exodus — so it is tested directly rather than only through the whole sync. */
export const _internals = { keepWelcomeGuideSwitch, keepAlwaysShown, ALWAYS_SHOWN, PERM_NAMES_OF, ensureLayout, layoutCat, findLayoutChannel, keepHookIn, keepOpen, keepPrivateFeed, enforceCommunitySettings,
  OPEN_EVERYONE_ALLOW, FEED_READER_ALLOW, FEED_READER_DENY, FEED_POSTER_ALLOW, ensureCommunityChannels, ensureInfoFeed, INFO_FEEDS,
  ensureOnboarding, applyOnboarding, buildOnboarding, onboardingDrift, everyoneMay, ONBOARDING_KEY, ONBOARDING_DEFAULTS,
  ONBOARDING_PROMPTS, ONBOARDING_FLOOR, WELCOME_SCREEN, ONBOARDING_RESTORE_GAP_MS, fetchClubLogoPng, lockAudienceChannels, readRoleIcon, enforcePostingPolicy, enforceVerificationLevel, POST_BITS,
  removeDepartedSignups, SIGNUP_REMOVAL_GRACE_HOURS,
  dApi, reapMessages, REAP_MESSAGE_CALLS, reapStickers, syncClubStickers, padPngSquare, clubStickerFields, guildStickers,
  STICKER_PX, STICKER_MAX_BYTES, STICKER_SLOTS, STICKERS_PER_RUN, CLUB_STICKERS_KEY, flushClubNotices, syncLinkedMembers, syncUnlinkedMembers, MEMBER_PASS_BUDGET_MS, DEPART_TOUCH_MS,
  TIMEOUT_MAX_MS, TIMEOUT_RENEW_MS, TIMEOUT_OPEN, TIMEOUT_REFUSAL_RETRY_MS, TIMEOUTS_KEY, syncTimeouts, readTimeoutLedger,
  enforceRoleBits, rolePermissionsAtBirth, ROLE_STRIP_BITS, EVERYONE_STRIP_BITS, CREATE_THREAD_BITS, CREATE_EVENTS,
  CREATE_GUILD_EXPRESSIONS, MANAGE_CHANNELS, ROLE_BITS_KEEP,
  ensureMgmtCategory, MGMT_ROOMS, MGMT_CFG_KEY, MGMT_CAT_KEY, MGMT_CHAT_ALLOW, MGMT_CHAT_DENY, MGMT_FEED_ALLOW, MGMT_FEED_DENY, MGMT_OFFICE_ALLOW,
  ensureFaqForums, FAQ_CFG_KEY, POST_ONLY_FEEDS, AUTOMOD_OFFICE,
  AUTOMOD_SPAM_RULE, AUTOMOD_MENTION_RULE, AUTOMOD_MGMT_EXEMPT,
  enforceAutomodExemptions, AUTOMOD_EXEMPT, AUTOMOD_LINK_RULE, AUTOMOD_ADS_RULE,
  AUTOMOD_URL_RULE, AUTOMOD_URL_REGEX, AUTOMOD_URL_ALLOW, DENY_STRIP_NAMED, DENY_GRANT_NAMED,
  AUTOMOD_EXEMPT_CHANNELS, enforcePostOnlyBoards, POST_ONLY_BOARDS,
  BOARD_EVERYONE_ALLOW, BOARD_EVERYONE_DENY, BOARD_POSTER_ALLOW,
  enforceReadOnlyCategories, READ_ONLY_CATEGORIES, INFO_EVERYONE_ALLOW, INFO_EVERYONE_DENY, INFO_POSTER_ALLOW, THREAD_BITS,
  CREATE_INSTANT_INVITE, POST_DENY, POST_ALLOW_STATIC, MIN_VERIFICATION_LEVEL, syncOnboarded,
  syncTagging, TAG_ROLE_KEY, AUTOMOD_TAG_RULE, AUTOMOD_TAG_PATTERNS, AUTOMOD_TAG_MESSAGE, LABEL_ROLES,
  syncSuspensionRole, suspensionHolds, readSuspensionGiven, SUSP_ROLE_KEY, SUSP_GIVEN_KEY,
  keepHandRoles, HAND_ROLES, HAND_KEPT_KEY, SILENT_ROLE_KEY, OLD_TAG_NAME,
  trackDepartures, announceDepartures, ensureDeparturesChannel, DEPART_SANITY,
  enforceMentionPolicy, MENTION_EVERYONE, MENTION_ALLOWED };
