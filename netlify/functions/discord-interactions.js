// Discord interactions endpoint for the all-in-Discord #pickup-games pickup system.
// Flow: each player runs /join and picks a position from a private (ephemeral) picker that shows the
// open spots. A public roster SUMMARY in #pickup-games updates as people join and gets bumped to the
// bottom (lfg-timers keeps it there and runs each signup's own 30-minute clock). On the 12th signup a dedicated
// CHANNEL is spun up (under "Pickup Lobbies") with a full how-to briefing; two players run /captain to
// volunteer (first two become the captains. lfg-timers fills an open spot from the top of the room list, a Center, if
// nobody claims it), then the captains' snake draft -> server pick -> a private lobby code.
// State lives in lfg_lobbies: the summary message id in message_id, the room channel id in thread_id.
//
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DISCORD_BOT_TOKEN. Node 18+ (global fetch). ESM.
// The interaction PUBLIC KEY is not a secret (Discord uses it so anyone can verify its signatures),
// so it is inlined; update it only if the Discord application's key is regenerated.

import crypto from "node:crypto";
import { noLinkPreviews, noLinkPreviewsEdit } from "../../shared/discord-links.cjs";
/* v4.78: the drop-in room's name and the lobby rooms' prefix, declared once with the server layout */
import { DROP_IN_CHANNEL, DROP_IN_ROOM_PREFIX } from "../../shared/discord-layout.cjs";
/* v5.50: the name beside each player on a Drop-In card (EA ID, else site name, never the console name), one definition */
import { DROP_IN_NAME_COLUMNS, dropInTag, DROP_IN_NAMES_FOOTER } from "../../shared/drop-in-names.cjs";
/* v6.03: a server nickname in a kick line goes in the same inline code (its markdown shows literally). A line of its
   own because tools/dropin-card-name-v550.test.cjs pins the import above word for word. */
import { inCode } from "../../shared/drop-in-names.cjs";

const PUBLIC_KEY = "4a2af92fd2cdfa5fdad8d2f1e3fd2eb9e8e17f76dc2c82a154491ebabac3d369";
const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BOT = process.env.DISCORD_BOT_TOKEN;   // for the public summary + spinning up the per-lobby channel
/* v6.03: Discord only makes a link of an address that carries https://, so the bare addresses in the lobby cards were
   plain text a player had to retype. They are masked links now, with a label that does not repeat the address. Each
   sits inside a rich embed, where a link never unfurls (shared/discord-links.cjs), so it is written plain, as the
   rulebook post (jobs/discord-scheduler.js) and the desk link (bot/staff-alerts.mjs) are: the angle brackets are for
   links in a message's content. The import page is linked ONLY from the lobby room messages (commissioner, 2026-11-30),
   and tools/pickup-import-links-v472.test.cjs counts the address: twice in this file (the how-to card and STATS_HOWTO),
   once in jobs/lfg-timers.js. Keep it written out in each. */
const CLUB_SEARCH = "[the Stats manager](https://chelgamingleague.com/#/hub/statsmgr)";   // staff stats-manager (add game by club search)

const POS = [
  { key: "C",  label: "Center" },
  { key: "LW", label: "Left Wing" },
  { key: "RW", label: "Right Wing" },
  { key: "LD", label: "Left Defense" },
  { key: "RD", label: "Right Defense" },
  { key: "G",  label: "Goaltender" },
];
const POS_LABEL = POS.reduce((m, p) => (m[p.key] = p.label, m), {});
const PER_POS = 2;                            // players per position IN A GAME (not a signup cap)
const FULL = POS.length * PER_POS;            // 12

/* The board is an unlimited queue. A game forms when every position has at least PER_POS
   signed up; the first PER_POS at each position (insertion order = who signed up first) play,
   and everyone else stays on the board, first in line for the next lobby. Renewing with /join
   refreshes the 30-minute hold WITHOUT moving anyone back in line, so waiting your turn is never
   punished for staying alive. */
function readyToForm(s) {
  return POS.every((p) => posCount(s, p.key) >= PER_POS);
}
function selectTwelve(signups) {
  const chosen = [], taken = {};
  POS.forEach((p) => {
    (signups || []).filter((x) => x.pos === p.key).slice(0, PER_POS)
      .forEach((x) => { chosen.push(x); taken[x.id] = 1; });
  });
  return { chosen, rest: (signups || []).filter((x) => !taken[x.id]) };
}
/* The league's server list (commissioner, 2026-09-23), the same four the site and
   public.server_options() offer. `s.vetoed` is an INDEX into this array, so a lobby mid-veto when
   the list changes would read the wrong name: every lobby also records `vetoedName` and display
   prefers it, so a list change can never rename a veto after the fact. */
const SERVERS = ["NA Northeast", "NA Southeast", "NA Central", "NA West"];
const vetoName = (s) => s.vetoedName || SERVERS[s.vetoed] || "that server";
const BRAND = 0xFFE500;

/* ---------- Discord response envelopes ---------- */
const PONG = { type: 1 };
const UPDATE = 7;              // edit the message the component is attached to
const REPLY = 4;              // new message (channel or ephemeral)
const EPHEMERAL = 64;
// Classic Netlify handler responses: { statusCode, headers, body } (matches ingest-stats / parse-screenshots)
// No link previews (commissioner, 2026-10-01): every callback goes out through here. Type 4 is a new
// message, type 7 an edit; pongs and anything else pass through unchanged.
const respond = (obj) => ({ statusCode: 200, headers: { "content-type": "application/json" }, body: JSON.stringify(noLinkPreviews(obj)) });
const ephemeral = (content) => respond({ type: REPLY, data: { content, flags: EPHEMERAL } });

/* ---------- Ed25519 signature verification (dependency-free) ---------- */
function loadEdKey(pubHex) {
  // wrap the raw 32-byte ed25519 public key in a DER SPKI header so Node can load it
  const der = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(pubHex, "hex")]);
  return crypto.createPublicKey({ key: der, format: "der", type: "spki" });
}
function verifySignature(rawBody, sig, ts, pubHex) {
  try {
    if (!sig || !ts) return false;
    // rawBody may be a Buffer (from req.arrayBuffer, byte-exact) or a string; concat the timestamp
    // as bytes either way so the signed message matches Discord exactly.
    const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody);
    const msg = Buffer.concat([Buffer.from(String(ts)), body]);
    return crypto.verify(null, msg, loadEdKey(pubHex || PUBLIC_KEY), Buffer.from(sig, "hex"));
  } catch (e) { return false; }
}

/* ---------- Supabase REST (service role) ---------- */
const sbHead = () => ({ apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" });
// hard 2.5s cap on every DB call so a slow round-trip surfaces as an error, never a Discord timeout
const withTimeout = (opts) => ({ ...opts, signal: AbortSignal.timeout(2500) });
async function sbRpc(fn, args) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, withTimeout({ method: "POST", headers: sbHead(), body: JSON.stringify(args) }));
  if (!r.ok) throw new Error(`rpc ${fn}: ${r.status} ${await r.text()}`);
  return r.json();
}
async function sbGetLobby(id) {
  const r = await fetch(`${SB_URL}/rest/v1/lfg_lobbies?id=eq.${id}&select=*`, withTimeout({ headers: sbHead() }));
  const rows = await r.json();
  return Array.isArray(rows) ? rows[0] : null;
}
// the open lobby (signup phase) for a channel, or null — read-only, used by /join to show live counts
async function sbGetOpenLobby(channelId) {
  const r = await fetch(`${SB_URL}/rest/v1/lfg_lobbies?channel_id=eq.${encodeURIComponent(channelId)}&status=eq.open&select=*&order=updated_at.desc&limit=1`, withTimeout({ headers: sbHead() }));
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) ? rows[0] : null;
}
// the lobby whose per-lobby room channel is `channelId` and is still awaiting captains, or null
async function sbGetRoomLobby(channelId, status) {
  const r = await fetch(`${SB_URL}/rest/v1/lfg_lobbies?thread_id=eq.${encodeURIComponent(channelId)}&status=eq.${status}&select=*&limit=1`, withTimeout({ headers: sbHead() }));
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) ? rows[0] : null;
}
// the lobby whose room channel is `channelId`, in ANY post-fill state — /kick works from the moment
// the room exists to the moment the game is reported, including "done" (a no-show is usually
// discovered at puck drop, well after the code went out)
const KICKABLE_STATES = "captains,drafting,server,done";
async function sbGetRoomLobbyAny(channelId) {
  const r = await fetch(`${SB_URL}/rest/v1/lfg_lobbies?thread_id=eq.${encodeURIComponent(channelId)}&status=in.(${KICKABLE_STATES})&select=*&limit=1`, withTimeout({ headers: sbHead() }));
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) ? rows[0] : null;
}
// The active game (post-fill room, not yet closed) a player is in, or null. Someone mid-game may
// not queue for the next one — their room has to CLOSE first (box score entered, majority /delete,
// or the sweep). Fail-open on a transient DB error: a hiccup must not lock the whole server out of
// signups; the worst case is one early signup that the next check would have caught.
async function sbActiveGameOf(userId) {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/lfg_lobbies?status=in.(${KICKABLE_STATES})&select=id,thread_id,state&limit=20`, withTimeout({ headers: sbHead() }));
    const rows = await r.json().catch(() => []);
    return (Array.isArray(rows) ? rows : []).find((lo) => ((lo.state && lo.state.signups) || []).some((x) => x.id === userId)) || null;
  } catch (e) { return null; }
}
// optimistic compare-and-swap on updated_at so two simultaneous clicks can't clobber each other
/* Form a game out of the board: the twelve move into a NEW lobby row and the board keeps the
   rest, in ONE transaction. Two separate writes could either leave the twelve on the board (and
   immediately form a second lobby with the same people) or drop them from both. Returns the new
   room row, or null when the CAS was lost so the caller re-reads and retries. */
async function sbFormLobby(boardId, prevUpdatedAt, roomState, boardState) {
  const row = await sbRpc("lfg_form_lobby", {
    p_board_id: boardId, p_prev_updated: prevUpdatedAt,
    p_room_state: roomState, p_board_state: boardState,
  });
  const out = Array.isArray(row) ? row[0] : row;
  return out && out.id ? out : null;
}
async function sbSaveLobby(id, prevUpdatedAt, state, status) {
  const r = await fetch(`${SB_URL}/rest/v1/lfg_lobbies?id=eq.${id}&updated_at=eq.${encodeURIComponent(prevUpdatedAt)}`, withTimeout({
    method: "PATCH",
    headers: { ...sbHead(), Prefer: "return=representation" },
    body: JSON.stringify({ state, status, updated_at: new Date().toISOString() }),
  }));
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) && rows.length ? rows[0] : null;   // null => CAS lost, caller retries
}
// Stash the room channel id on the lobby. NOT best-effort: /captain, the auto-captain sweep and the
// room cleanup all look the lobby up by thread_id, so a lost write here has no fallback path.
// Verified + retried rather than fire-and-forget: a PATCH that 200s with zero rows is a silent loss,
// and this is the one write in the whole flow that has no second chance.
async function sbStashThread(id, threadId) {
  let last = "no attempt";
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${SB_URL}/rest/v1/lfg_lobbies?id=eq.${id}`, { method: "PATCH",
        headers: { ...sbHead(), Prefer: "return=representation" },
        body: JSON.stringify({ thread_id: threadId }), signal: AbortSignal.timeout(1500) });
      if (r.ok) {
        const rows = await r.json().catch(() => []);
        if (Array.isArray(rows) && rows.length) return true;
        last = "patch matched 0 rows";
      } else last = `${r.status} ${(await r.text()).slice(0, 80)}`;
    } catch (e) { last = String(e.message || e); }
  }
  throw new Error(`thread_id stash failed: ${last}`);
}
// best-effort: remember the public summary's message id so lfg-timers can bump/expire it.
async function sbStashMessage(id, messageId) {
  await fetch(`${SB_URL}/rest/v1/lfg_lobbies?id=eq.${id}`, { method: "PATCH", headers: sbHead(),
    body: JSON.stringify({ message_id: messageId }), signal: AbortSignal.timeout(1200) }).catch(() => {});
}
// Sign-up gate: does this Discord user have a Chel Gaming website account (a profile linked to their id)?
async function sbHasAccount(discordId) {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/profiles?discord_id=eq.${encodeURIComponent(discordId)}&select=id&limit=1`, withTimeout({ headers: sbHead() }));
    const rows = await r.json().catch(() => []);
    return Array.isArray(rows) && rows.length > 0;
  } catch (e) { return true; }   // fail-open on a transient DB error (the join's own DB call will fail anyway)
}
// app_config lookup (used for the Pickup Lobbies category id that new lobby channels are created under)
async function sbGetConfig(key) {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/app_config?key=eq.${encodeURIComponent(key)}&select=value`, withTimeout({ headers: sbHead() }));
    const rows = await r.json().catch(() => []);
    return (Array.isArray(rows) && rows[0] && rows[0].value) || null;
  } catch (e) { return null; }
}
// Delete gate: only statistics staff or a commissioner may remove a lobby channel (they're the ones
// entering the box score). Fail-CLOSED: a transient DB error blocks the delete rather than allowing it.
/* v463 (Season 2 flip, commissioner 2026-10-19 and 2026-11-23: no departments): who holds the statistics key is the
   database's answer, profile_has_department (the one department test, created by the staff powers record), asked with
   the service role because a Discord click carries no member JWT. A banned member is refused and a commissioner passes
   before the question, so until that record applies only a commissioner can delete a lobby from Discord (the call
   fails closed, and says so in the log). */
async function sbIsStatsStaff(discordId) {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/profiles?discord_id=eq.${encodeURIComponent(discordId)}&select=id,role,banned&limit=1`, withTimeout({ headers: sbHead() }));
    const rows = await r.json().catch(() => []);
    const p = Array.isArray(rows) && rows[0];
    if (!p || p.banned) return false;
    if (p.role === "commissioner") return true;
    return (await sbRpc("profile_has_department", { p_profile: p.id, p_key: "statistics" })) === true;
  } catch (e) { console.error("lobby delete gate: " + ((e && e.message) || e)); return false; }
}

/* ---------- Discord REST (bot token) — the public summary + per-lobby channel ---------- */
// No link previews (commissioner, 2026-10-01), applied to MESSAGE writes only: a POST that creates a
// message (or a forum post carrying one) and a PATCH that edits one. Channels, permissions and
// deletes are left alone.
const MSG_CREATE = /^\/channels\/[^/?]+\/(?:messages|threads)(?:\?|$)/;
const MSG_EDIT = /^\/channels\/[^/?]+\/messages\/[^/?]+(?:\?|$)/;
function previewSafe(method, path, body) {
  if (method === "POST" && MSG_CREATE.test(path)) return noLinkPreviews(body);
  if (method === "PATCH" && MSG_EDIT.test(path)) return noLinkPreviewsEdit(body);
  return body;
}
async function dApi(method, path, body, ms) {
  body = previewSafe(method, path, body);
  const r = await fetch(`https://discord.com/api/v10${path}`, {
    /* v6.03: the User-Agent Discord asks every bot for, the same one the jobs and the gateway bot send */
    method, headers: { Authorization: `Bot ${BOT}`, "User-Agent": "DiscordBot (https://chelgamingleague.com,1.0)", "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(ms || 1600),
  });
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${(await r.text()).slice(0, 140)}`);
  const t = await r.text();               // tolerate 204 (DELETE) with an empty body
  return t ? JSON.parse(t) : null;
}
// Keep the public roster summary current + at the bottom of #pickup-games: edit it in place if it's
// still the last message, otherwise repost it at the bottom (deleting the buried one). Returns the
// live message id.
async function ensureSummary(channelId, state, curMsgId, ea) {
  const view = summaryView(state, ea);
  let last = null;
  try { const arr = await dApi("GET", `/channels/${channelId}/messages?limit=1`, undefined, 1400); last = arr && arr[0]; } catch (e) {}
  if (curMsgId && last && last.id === curMsgId) {
    try { await dApi("PATCH", `/channels/${channelId}/messages/${curMsgId}`, { embeds: view.embeds }, 1400); return curMsgId; } catch (e) {}
  }
  let posted;
  try { posted = await dApi("POST", `/channels/${channelId}/messages`, { embeds: view.embeds, allowed_mentions: { parse: [] } }, 1600); }
  catch (e) { return curMsgId; }
  if (curMsgId) { dApi("DELETE", `/channels/${channelId}/messages/${curMsgId}`, undefined, 1400).catch(() => {}); }  // remove the buried one (fire-and-forget)
  return posted && posted.id ? posted.id : curMsgId;
}
// On fill: create the dedicated lobby channel (under the Pickup Lobbies category if configured) and
// post the how-to briefing + Delete button, pinging the 12. Returns the channel id. Throws if the
// channel can't be made (caller still confirms the signup).
/* v6.03: the room id is saved on the lobby the moment the room exists, BEFORE the how-to is posted. It used to be
   saved by the caller afterwards, so a how-to post that failed or timed out (twelve pings on a 1.6 second budget) left
   the row with no room: /captain, /kick and /delete found no lobby there, and sbActiveGameOf held all twelve out of
   /join for up to 12 hours. The how-to is best effort now. The lobby clock's room card (jobs/lfg-timers.js
   sweepRoomCards) restates the next step within a minute, and the failure is logged. */
async function launchLobbyRoom(lobby, guildId, categoryId) {
  const shortId = String(lobby.id).slice(0, 4).toLowerCase();
  const ids = (lobby.state.signups || []).map((p) => p.id);
  /* Private to the twelve players in this lobby, granted in the SAME create call that denies
     @everyone so the room is never even briefly public. The bot itself operates on admin.
     /kick keeps these overwrites in step when the roster changes. */
  const ALLOW = "68608";   // VIEW + SEND + READ_HISTORY
  const body = { name: `${DROP_IN_ROOM_PREFIX}${shortId}`, type: 0,
    topic: "Drop-in lobby: run /captain to set captains, then draft, play and report by club search.",
    permission_overwrites: [{ id: guildId, type: 0, deny: "1024", allow: "0" }]
      .concat(ids.map((id) => ({ id, type: 1, allow: ALLOW, deny: "0" }))) };
  if (categoryId) body.parent_id = categoryId;
  const ch = await dApi("POST", `/guilds/${guildId}/channels`, body);
  await sbStashThread(lobby.id, ch.id);
  const pings = ids.map((id) => `<@${id}>`).join(" ");
  try {
    await dApi("POST", `/channels/${ch.id}/messages`, {
      content: `${pings}\n**Lobby's full. Let's set it up! 🏒**`,
      embeds: [instructionsEmbed()],
      allowed_mentions: { parse: [], users: ids.slice(0, 100) },
    });
  } catch (e) { console.error("lfg: lobby", lobby.id, "room", ch.id, "is up but its how-to post failed:", String(e.message || e)); }
  return ch.id;
}
function instructionsEmbed() {
  return {
    title: "🏒 Drop-in lobby: how to run it",
    description:
      "**1 · Captains**: two of you run **/captain** to volunteer. The first volunteer captains **Home**, the second **Away**. " +
      /* v6.03: the card said the first two to sign up are set, but the room lists its twelve by position, Centers first
         (selectTwelve), and the clock (jobs/lfg-timers.js sweepCaptains) fills an open captain spot from the top of that
         list. So it is a Center, whoever signed up first. No ruling says otherwise, so the text now says what happens. */
      "(A captain spot still open after 5 minutes goes to a Center.)\n\n" +
      "**2 · Mini draft**: the other player at each captain's position starts on the opposite team automatically. Captains then take turns picking (snake order), one of each position per team. The dropdown only shows who's legal.\n\n" +
      "**3 · Server & code**: **Away** vetoes the server they don't want, **Home** picks one of the others, then the bot drops a **private 6-digit lobby code**.\n\n" +
      "**4 · Play**: set a private match with that code on the chosen server.\n\n" +
      `**5 · Stats**: after the game, import the box score on [the Drop-In import page](https://chelgamingleague.com/#/drop-in-import). If the game lagged out, select **every session** you played and press **Import as one game** so the combined stats count as one full game. (Staff can also enter it by club search in ${CLUB_SEARCH}.)\n\n` +
      "**6 · Done**: entering the box score clears this channel on its own a couple of minutes later. Want it gone sooner? When a **majority of the lobby runs /delete**, it closes, and any quiet room clears within 12 hours regardless. Someone no-show or out of line? A captain can start a vote with **/kick**. The other captain approves, and the spot refills from #drop-ins.",
    color: BRAND,
  };
}
const fullSummaryEmbed = (roomId) => ({
  title: "🔒 Lobby full: 12/12",
  description: `Head to <#${roomId}> to set captains and draft.\n\nRun **/join** anytime to start the next lobby.`,
  color: BRAND,
});

/* ---------- state helpers ---------- */
const nameOf = (interaction) => {
  const m = interaction.member || {};
  const u = m.user || interaction.user || {};
  return m.nick || u.global_name || u.username || "Player";
};
const userIdOf = (interaction) => (interaction.member && interaction.member.user && interaction.member.user.id) || (interaction.user && interaction.user.id);
const posCount = (s, pos) => (s.signups || []).filter((x) => x.pos === pos).length;
const teamNames = (s, side, ea) => (s.teams[side] || []).map((id) => nameWithEa(id, ea)).join(", ") || "nobody yet";
const draftOrder = () => ["A", "B", "B", "A", "A", "B", "B", "A", "A", "B"]; // snake for 2 teams x 10 picks
const currentCaptain = (s) => (s.turn === "A" ? s.captains[0] : s.captains[1]);
const remainingPool = (s) => (s.signups || []).filter((x) => x.id !== s.captains[0] && x.id !== s.captains[1] &&
  !s.teams.A.includes(x.id) && !s.teams.B.includes(x.id));
/* Who a side may still take: one of each position per team, and the captain fills their own. */
function legalPicks(s, side) {
  const posOf = {}; (s.signups || []).forEach((x) => { posOf[x.id] = x.pos; });
  const filled = ((s.teams && s.teams[side]) || []).map((id) => posOf[id]);
  return remainingPool(s).filter((x) => !filled.includes(x.pos));
}
/* v6.03: put the clock on the next side that has somebody it can take, and say whether the draft goes on. A kick with
   nobody waiting at that position leaves one player there, so one side can never fill it. The snake order alone then gave
   the turn to a captain with no legal pick: a menu with no options, which Discord refuses, and the draft was dead
   (tools/lfg-kick.test.mjs reproduces it). A side with nothing to take is passed over. When the order is spent and a side
   can still pick it gets the turn. False means nobody can pick, so the draft is over and that side plays short. */
function settleTurn(s) {
  for (let i = s.pickIndex; i < s.order.length; i++) {
    if (legalPicks(s, s.order[i]).length) { s.pickIndex = i; s.turn = s.order[i]; return true; }
  }
  const side = ["A", "B"].find((k) => legalPicks(s, k).length);
  if (!side) return false;
  s.pickIndex = s.order.length; s.turn = side;
  return true;
}

/* ---------- EA gamertags beside names ----------
   Once teams are set, players have to FIND each other in EA's client, where the site gamertag is
   useless, so every roster line carries the EA name. The map is discordId -> the tag to print after
   the mention; anything unresolved simply renders without one rather than blocking the view.
   v5.50: the tag comes from shared/drop-in-names.cjs: the EA ID, else the site name marked "(site name)".
   It once fell back to the console name, which these public cards may never show (Rule 1.1). */
function nameWithEa(entry, ea) {
  const id = typeof entry === "string" ? entry : entry.id;
  const tag = ea && ea[id];
  return `<@${id}>${tag ? ` ${tag}` : ""}`;
}
async function sbEaIds(discordIds) {
  const ids = [...new Set((discordIds || []).map(String).filter(Boolean))];
  if (!ids.length) return {};
  try {
    const r = await fetch(`${SB_URL}/rest/v1/profiles?discord_id=in.(${ids.map(encodeURIComponent).join(",")})&select=${DROP_IN_NAME_COLUMNS}`, withTimeout({ headers: sbHead() }));
    const rows = await r.json().catch(() => []);
    const map = {};
    (Array.isArray(rows) ? rows : []).forEach((p) => {
      const tag = dropInTag(p);
      if (tag) map[String(p.discord_id)] = tag;
    });
    return map;
  } catch (e) { return {}; }   // a roster without EA names beats no roster at all
}

/* ---------- view builders ---------- */
// The private per-player picker (ephemeral): six position buttons showing what's open, plus Leave if
// they're already in. Buttons are keyed by CHANNEL id so the lobby is created lazily on first click.
function pickerView(channelId, s, userId, renewedPos) {
  const mine = (s.signups || []).find((x) => x.id === userId);
  return {
    embeds: [{
      title: renewedPos ? "\uD83D\uDD04 Spot renewed" : "\uD83C\uDFD2 Pick your position",
      description: (renewedPos
          ? `Thirty fresh minutes at **${POS_LABEL[renewedPos] || renewedPos}**. You're safe, and you keep your place in line. Tap a different position to move there, or just dismiss this.`
          : mine ? `You're in at **${POS_LABEL[mine.pos]}**. Tap a different position to move there, or **Leave** to drop.`
                 : "Tap your position to jump in. Sign-ups are unlimited.") +
        `\n\n**${(s.signups || []).length}** signed up. A game forms as soon as **every position has two**. The first two at each spot play and everyone else stays in line for the next one. The number on each button is how many are waiting there.`,
      color: BRAND,
    }],
    components: [
      { type: 1, components: POS.slice(0, 5).map((p) => ({ type: 2, style: 1, label: `${p.label} (${posCount(s, p.key)})`, custom_id: `lfg:join:${channelId}:${p.key}` })) },
      { type: 1, components: [
        { type: 2, style: 1, label: `Goaltender (${posCount(s, "G")})`, custom_id: `lfg:join:${channelId}:G` },
        { type: 2, style: 2, label: "Leave", custom_id: `lfg:leave:${channelId}`, disabled: !mine },
      ] },
    ],
  };
}
// The public roster summary (no buttons) that lives in #pickup-games and gets bumped to the bottom.
function summaryView(s, ea) {
  const need = POS.filter((p) => posCount(s, p.key) < PER_POS);
  const fields = POS.map((p) => {
    const line = (s.signups || []).filter((x) => x.pos === p.key);
    /* the first two at a position are the ones who'd play if the lobby formed right now — the
       rest are shown as the queue behind them, so waiting players can see exactly where they sit */
    const who = line.map((x, i) => `${i < PER_POS ? "**" : ""}${i + 1}. ${nameWithEa(x, ea)}${i < PER_POS ? "**" : ""}`).join("\n");
    return { name: `${p.label} (${line.length})`, value: who || "_nobody yet_", inline: true };
  });
  return {
    embeds: [{
      title: "🏒 Drop-in queue: who's in",
      description: `**${(s.signups || []).length}** signed up. Sign-ups are unlimited. Run **/join** anytime.\n` +
        (need.length
          ? `A game forms once every position has two. Still needed: **${need.map((p) => `${p.label} ×${PER_POS - posCount(s, p.key)}`).join(", ")}**.`
          : "Every position is covered. The next **/join** forms a lobby.") +
        `\nThe first two at each position (**bold**) play. Everyone else keeps their place in line for the next lobby.`,
      color: BRAND, fields,
    }],
  };
}
function draftView(lobby, ea) {
  const s = lobby.state;
  const pool = remainingPool(s);
  const capName = `<@${currentCaptain(s)}>`;
  /* the dropdown only offers LEGAL picks — a position the team already holds isn't a choice */
  const options = legalPicks(s, s.turn).slice(0, 25).map((x) => ({ label: `${x.name}`.slice(0, 100), description: POS_LABEL[x.pos], value: x.id }));
  return {
    embeds: [{
      title: "🧢 Captains' draft",
      description: `${capName} is on the clock. Pick a player.\n\n**Home** (<@${s.captains[0]}>): ${teamNames(s, "A", ea)}\n**Away** (<@${s.captains[1]}>): ${teamNames(s, "B", ea)}`,
      color: BRAND,
      footer: { text: `${pool.length} player${pool.length === 1 ? "" : "s"} left on the board` },
    }],
    /* v6.03: Discord refuses a menu with no options, and with it the whole message, so a card with nobody to pick
       carries no menu. settleTurn keeps a live draft from reaching that. KEEP IN SYNC with jobs/lfg-timers.js. */
    components: options.length ? [{ type: 1, components: [{ type: 3, custom_id: `lfg:pick:${lobby.id}`, placeholder: "Captain: pick a player", options, min_values: 1, max_values: 1 }] }] : [],
  };
}
/* The server is settled by VETO: Away first knocks out the server they don't want, then Home
   picks any of the rest (three, while SERVERS holds four. v6.03: this comment and the how-to card still said
   "the other two" from the three-server list). One view, two stages, keyed on s.vetoed. */
function serverView(lobby, ea) {
  const s = lobby.state;
  const teams = `**Home**: ${teamNames(s, "A", ea)}\n**Away**: ${teamNames(s, "B", ea)}`;
  if (s.vetoed == null) {
    return {
      embeds: [{
        title: "🚫 Server veto: Away goes first",
        description: `Teams are set. <@${s.captains[1]}> (Away), knock out the server you **don't** want. <@${s.captains[0]}> (Home) then picks any of the other ${SERVERS.length - 1}.\n\n${teams}`,
        color: BRAND,
      }],
      components: [{ type: 1, components: SERVERS.map((sv, i) => ({ type: 2, style: 2, label: `🚫 ${sv}`, custom_id: `lfg:veto:${lobby.id}:${i}` })) }],
    };
  }
  return {
    embeds: [{
      title: "🌐 Pick the server",
      description: `<@${s.captains[1]}> (Away) vetoed **${vetoName(s)}**. <@${s.captains[0]}> (Home), pick any of the other ${SERVERS.length - 1}.\n\n${teams}`,
      color: BRAND,
    }],
    components: [{ type: 1, components: SERVERS.map((sv, i) => (i === s.vetoed
      ? { type: 2, style: 2, label: `${sv} (vetoed)`, custom_id: `lfg:server:${lobby.id}:${i}`, disabled: true }
      : { type: 2, style: 1, label: sv, custom_id: `lfg:server:${lobby.id}:${i}` })) }],
  };
}
const STATS_HOWTO =
  "📊 **After the game: entering stats**\n" +
  "[Open the Drop-In import page](https://chelgamingleague.com/#/drop-in-import), search your EASHL club, then pick the game.\n" +
  "**Lagged out?** Tick the circle on **every session** you played (the first half plus each relaunch) and press " +
  "**Import as one game**. They combine into a single full-length game: stats summed, score aggregated, so nobody " +
  "loses a period's worth of numbers. (Staff can also enter it by club search in " + CLUB_SEARCH + ".)";

function doneView(lobby, ea) {
  const s = lobby.state;
  return {
    embeds: [{
      title: "✅ Lobby ready. Good luck out there",
      description: `**Home** (<@${s.captains[0]}>): ${teamNames(s, "A", ea)}\n**Away** (<@${s.captains[1]}>): ${teamNames(s, "B", ea)}\n\n**Server:** ${s.server}${s.vetoed != null ? ` (Away vetoed ${vetoName(s)})` : ""}\n**Private lobby code:** \`${s.code}\`\n\n${STATS_HOWTO}`,
      color: BRAND,
      footer: { text: DROP_IN_NAMES_FOOTER },
    }],
    components: [],
  };
}

/* ---------- mutations (return { status, state, ... } to render, or { error } ephemeral) ---------- */
function applyJoin(lobby, userId, name, pos) {
  const s = lobby.state;
  if (!POS_LABEL[pos]) return { error: "Unknown position." };
  const now = new Date().toISOString();
  // Every signup carries its own clock: lfg-timers holds the spot for 30 minutes from `at`, warns
  // once when it's nearly up, then takes the player off the board. Running /join again is the
  // renewal that warning asks for, so an existing member is refreshed here rather than rejected —
  // and moved, if they named a different position and it has room.
  const mine = (s.signups || []).find((x) => x.id === userId);
  if (mine) {
    /* Renewal keeps your place in the queue: only the hold clock moves, never the array position
       that decides who plays next. Moving position is always allowed now that nothing caps. */
    const moved = mine.pos !== pos;
    if (moved) mine.pos = pos;
    mine.at = now; delete mine.warned;
    return { status: "open", state: s, renewed: true, moved, formed: readyToForm(s) ? selectTwelve(s.signups) : null };
  }
  s.signups = (s.signups || []).concat([{ id: userId, name, pos, at: now }]);
  return { status: "open", state: s, formed: readyToForm(s) ? selectTwelve(s.signups) : null };
}
function applyLeave(lobby, userId) {
  const s = lobby.state;
  if (!(s.signups || []).some((x) => x.id === userId)) return { error: "You're not in this lobby." };
  s.signups = s.signups.filter((x) => x.id !== userId);
  return { status: "open", state: s };
}
// Set up the snake draft once both captains are known (from /captain or lfg-timers' fallback).
function startDraft(s, capA, capB) {
  s.captains = [capA, capB];
  s.teams = { A: [capA], B: [capB] };
  /* Each team ends with ONE of every position and a captain fills their own slot — so the other
     player at a captain's position can only legally land on the opposite team. Place them there up
     front rather than letting a doomed pick happen. (Two same-position captains ARE each other's
     twins, so there is nothing to place.) The draft then runs 8 picks instead of 10; the existing
     pool-empty check ends it, and the snake's first eight turns split 4/4. KEEP IN SYNC with the
     auto-captain path in lfg-timers.js. */
  const posOf = {}; (s.signups || []).forEach((x) => { posOf[x.id] = x.pos; });
  if (posOf[capA] !== posOf[capB]) {
    const twinA = (s.signups || []).find((x) => x.pos === posOf[capA] && x.id !== capA);
    const twinB = (s.signups || []).find((x) => x.pos === posOf[capB] && x.id !== capB);
    if (twinA) s.teams.B.push(twinA.id);
    if (twinB) s.teams.A.push(twinB.id);
  }
  s.order = draftOrder();
  s.pickIndex = 0;
  s.turn = s.order[0];
  return s;
}
// /captain: volunteer. First volunteer -> Home (team key A), second -> Away (key B) — the keys
// stay A/B in state and custom_ids; Home/Away is the display language.
function applyCaptain(lobby, userId) {
  const s = lobby.state;
  if (!(s.signups || []).some((x) => x.id === userId)) return { error: "Only players signed up in this lobby can be captains." };
  s.captains = s.captains || [];
  if (s.captains.includes(userId)) return { error: "You're already a captain." };
  if (s.captains.length >= 2) return { error: "Both captains are already set." };
  s.captains.push(userId);
  if (s.captains.length === 2) {
    startDraft(s, s.captains[0], s.captains[1]);
    lobby.status = "drafting";
    return { status: "drafting", state: s, started: true };
  }
  return { status: "captains", state: s, started: false };
}
/* ---------- /kick: captain vote-kick with position-matched replacement ----------
   A kick is a two-key launch: one captain proposes, the OTHER captain approves. The kicked spot
   refills from the public #pickup-games signup sheet with someone at the same position, who
   inherits the kicked player's team slot if the draft had already placed them. */
function applyKickPropose(lobby, byId, targetId) {
  const s = lobby.state;
  const caps = s.captains || [];
  if (caps.length < 2) return { error: "Captains aren't set yet. Run **/captain** first. Kicks are a captains' vote." };
  if (!caps.includes(byId)) return { error: "Only a captain can start a kick vote." };
  if (caps.includes(targetId)) return { error: "Captains can't be vote-kicked. Flag a staff member instead." };
  if (byId === targetId) return { error: "You can't kick yourself." };
  const entry = (s.signups || []).find((x) => x.id === targetId);
  if (!entry) return { error: "They're not in this lobby." };
  s.kickVote = { target: targetId, by: byId, at: new Date().toISOString() };
  return { state: s, targetName: entry.name, otherCaptain: caps.find((c) => c !== byId) };
}
function applyKickDecline(lobby, presserId) {
  const s = lobby.state;
  if (!s.kickVote) return { error: "There's no kick vote open." };
  if (!(s.captains || []).includes(presserId)) return { error: "Only a captain can rule on a kick vote." };
  const kv = s.kickVote;
  delete s.kickVote;
  return { state: s, target: kv.target };
}
/* openSignups: the CURRENT public signup sheet (may be null/empty). Mutates only the ROOM state;
   the caller removes the chosen replacement from the open lobby afterwards under its own CAS. */
function applyKickApprove(lobby, presserId, openSignups) {
  const s = lobby.state;
  const kv = s.kickVote;
  if (!kv) return { error: "There's no kick vote open." };
  const caps = s.captains || [];
  if (!caps.includes(presserId)) return { error: "Only a captain can approve a kick." };
  if (presserId === kv.by) return { error: "Your vote is already counted. The **other** captain has to approve." };
  const entry = (s.signups || []).find((x) => x.id === kv.target);
  delete s.kickVote;
  if (!entry) return { error: "They already left the lobby. Vote closed.", state: s };
  s.signups = s.signups.filter((x) => x.id !== kv.target);
  s.kicked = (s.kicked || []).concat([kv.target]);
  /* same position, not previously kicked from this lobby, not already in this lobby */
  const inRoom = {}; s.signups.forEach((x) => { inRoom[x.id] = 1; });
  const sub = (openSignups || []).find((x) => x.pos === entry.pos && !inRoom[x.id] && (s.kicked || []).indexOf(x.id) < 0);
  let side = null;
  ["A", "B"].forEach(function(k){
    const i = ((s.teams && s.teams[k]) || []).indexOf(kv.target);
    if (i >= 0){ side = k; if (sub) s.teams[k][i] = sub.id; else s.teams[k].splice(i, 1); }
  });
  if (sub) s.signups = s.signups.concat([{ id: sub.id, name: sub.name, pos: sub.pos, at: new Date().toISOString() }]);
  /* v6.03: a kick in the middle of the draft can take the only player the side on the clock could pick, or the last
     player on the board. The turn is settled again here, and the draft ends when nobody is left to take. */
  let status = lobby.status;
  if (status === "drafting" && s.order && !settleTurn(s)) status = "server";
  return { state: s, status: status, target: kv.target, targetName: entry.name, pos: entry.pos, replacement: sub || null, side: side };
}
/* ---------- /delete: majority vote to close the lobby ----------
   The only manual way a lobby room goes away: each member runs /delete, and when a MAJORITY of the
   current roster has voted, the lobby closes (the sync sweep then removes the channel). Votes are
   idempotent and there is no withdraw — walking a vote back on a room half the lobby wants gone
   buys nothing but confusion. */
function applyDeleteVote(lobby, userId) {
  const s = lobby.state;
  const roster = (s.signups || []).map((x) => x.id);
  if (!roster.includes(userId)) return { error: "Only players in this lobby can vote to close it." };
  s.deleteVotes = (s.deleteVotes || []).filter((id) => roster.includes(id));   // a kicked voter's vote dies with them
  const already = s.deleteVotes.includes(userId);
  if (!already) s.deleteVotes.push(userId);
  const needed = Math.floor(roster.length / 2) + 1;
  return { state: s, votes: s.deleteVotes.length, needed, already, closed: s.deleteVotes.length >= needed };
}
function applyPick(lobby, userId, pickId) {
  const s = lobby.state;
  if (userId !== currentCaptain(s)) return { error: "Only the captain on the clock can pick right now." };
  if (!remainingPool(s).some((x) => x.id === pickId)) return { error: "That player is no longer on the board." };
  /* one of each position per team — the captain already fills their own slot, so their position is
     blocked from the start and every other position caps at one */
  const posOf = {}; (s.signups || []).forEach((x) => { posOf[x.id] = x.pos; });
  const filled = (s.teams[s.turn] || []).map((id) => posOf[id]);
  if (filled.includes(posOf[pickId])) return { error: `${s.turn === "A" ? "Home" : "Away"} already has a ${POS_LABEL[posOf[pickId]] || posOf[pickId]}. Pick a different position.` };
  s.teams[s.turn] = s.teams[s.turn].concat([pickId]);
  s.pickIndex += 1;
  /* v6.03: the draft ends when nobody has a legal pick left (settleTurn), not only when the order runs out */
  if (!settleTurn(s)) {
    lobby.status = "server";
    return { view: serverView(lobby), status: "server", state: s };
  }
  return { view: draftView(lobby), status: "drafting", state: s };
}
function applyVeto(lobby, userId, idx) {
  const s = lobby.state;
  if (userId !== s.captains[1]) return { error: "Only the Away captain vetoes a server." };
  if (s.vetoed != null) return { error: `The veto is in: **${vetoName(s)}** is out. Waiting on the Home captain to pick.` };
  if (!(idx >= 0 && idx < SERVERS.length)) return { error: "Unknown server." };
  s.vetoed = idx;
  s.vetoedName = SERVERS[idx];   /* the name, not just the index: see SERVERS above */
  return { view: serverView(lobby), status: "server", state: s };
}
function applyServer(lobby, userId, idx) {
  const s = lobby.state;
  if (userId !== s.captains[0]) return { error: "Only the Home captain picks the server." };
  /* guards for stale buttons: a pick can't jump the veto, and can't land on the vetoed server */
  if (s.vetoed == null) return { error: `The Away captain (<@${s.captains[1]}>) vetoes a server first.` };
  if (idx === s.vetoed) return { error: `**${SERVERS[idx]}** was vetoed. Pick one of the other ${SERVERS.length - 1}.` };
  s.server = SERVERS[idx] || SERVERS[0];
  s.code = cleanLobbyCode();
  lobby.status = "done";
  return { view: doneView(lobby), status: "done", state: s };
}

/* v3.15 (commissioner): "account for potential profanity combinations like 69 being next to each
   other and such". The same list the league games use, which lives in SQL as public.game_code_ok;
   a pickup lobby code is read out in Discord exactly like a league one, so it gets the same
   treatment. Keep the two in step: if one list changes, change the other.
     69, 420, 666, 88 (and so 1488), 8008 (and so 58008 / 80085), 911, 187, 1312
   11.2% of the six-digit pool is rejected, so a draw almost never needs a second try; the loop is
   bounded anyway so a bad list can never spin here forever. */
const LOBBY_CODE_BANNED = /(69|420|666|88|8008|911|187|1312)/;
function cleanLobbyCode() {
  for (let i = 0; i < 200; i++) {
    const c = String(Math.floor(100000 + Math.random() * 900000));
    if (!LOBBY_CODE_BANNED.test(c)) return c;
  }
  /* unreachable with the list above; if it ever is reached, a readable code still beats none */
  return String(Math.floor(100000 + Math.random() * 900000));
}

/* ---------- the one sanctioned room ---------- */
// The signup sheet lives in exactly ONE channel. Interactions carry a partial channel object
// with its name, so the gate needs no config and no extra API call. The per-lobby rooms are
// named drop-in-<id> and can never equal "drop-ins", so /join and /leave are dead there —
// and everywhere else — by construction. Fails closed: no channel name, no signup.
/* v4.78: the room is #drop-ins (was #pickup-games), its name read from shared/discord-layout.cjs, which the sweep
   renames the room by, so the two cannot drift apart */
const PICKUP_CHANNEL = DROP_IN_CHANNEL;
const inPickupChannel = (interaction) =>
  String((interaction.channel && interaction.channel.name) || "").toLowerCase() === PICKUP_CHANNEL;

/* ---------- component dispatch with CAS retry ---------- */
const SIGNUP_ACTIONS = { join: 1, leave: 1 };
const CLOSED_STATES = { cancelled: 1, done: 1, expired: 1, closed: 1 };
async function handleComponent(interaction) {
  const parts = (interaction.data.custom_id || "").split(":");   // lfg:<action>:<channelId|lobbyId>:<arg?>
  const action = parts[1], key = parts[2], arg = parts[3];
  const userId = userIdOf(interaction);
  const name = nameOf(interaction);
  const guildId = interaction.guild_id || "";

  // Signup buttons only act in #pickup-games — a picker left open in another channel (or a
  // forwarded message) must not mint a shadow lobby keyed to that channel.
  if (SIGNUP_ACTIONS[action] && !inPickupChannel(interaction)) {
    return ephemeral("Drop-in sign-ups live in **#drop-ins**. Head there and run **/join**.");
  }
  // Only players with a Chel Gaming website account may sign up. Checked before any lobby is touched.
  if (action === "join" && !(await sbHasAccount(userId))) {
    return ephemeral("You need a CGHL website account to join drop-in games. Sign in at https://chelgamingleague.com first (10 seconds with Discord), then run /join again.");
  }
  // One game at a time: a player whose lobby hasn't closed yet can't queue for the next one.
  if (action === "join") {
    const active = await sbActiveGameOf(userId);
    if (active) return ephemeral("You're in an active drop-in game" + (active.thread_id ? " (<#" + active.thread_id + ">)" : "") +
      ". Finish that one first. The lobby closes when its box score is entered (or by a majority **/delete**), and then you can sign up again.");
  }

  // Kick-vote buttons. Handled ahead of the generic loop: its closed-lobby guard treats "done" as
  // closed, and a done lobby (code issued, game about to start) is exactly when a no-show surfaces.
  if (action === "kickok" || action === "kickno") {
    for (let attempt = 0; attempt < 4; attempt++) {
      const lobby = await sbGetLobby(key);
      if (!lobby || KICKABLE_STATES.indexOf(lobby.status) < 0) return ephemeral("This lobby has closed. The vote is moot.");
      if (action === "kickno") {
        const out = applyKickDecline(lobby, userId);
        if (out.error) return ephemeral(out.error);
        const saved = await sbSaveLobby(lobby.id, lobby.updated_at, out.state, lobby.status);
        if (!saved) continue;
        return respond({ type: UPDATE, data: { content: `Kick vote declined by <@${userId}>.`, embeds: [], components: [], allowed_mentions: { parse: [] } } });
      }
      /* approve: the replacement pool is the CURRENT public signup sheet in #pickup-games */
      let openLobby = null;
      try { openLobby = await sbGetOpenLobby(lobby.channel_id); } catch (e) {}
      const out = applyKickApprove(lobby, userId, (openLobby && openLobby.state && openLobby.state.signups) || []);
      if (out.error && !out.state) return ephemeral(out.error);
      const saved = await sbSaveLobby(lobby.id, lobby.updated_at, out.state, out.status || lobby.status);
      if (!saved) continue;
      if (out.error) return respond({ type: UPDATE, data: { content: out.error, embeds: [], components: [], allowed_mentions: { parse: [] } } });
      /* Take the replacement OFF the public sheet. Room-first ordering on purpose: if this write
         loses, the player is briefly on both lists and their public-sheet 30-minute clock
         self-heals it — the reverse order could lose their signup entirely. */
      if (out.replacement && openLobby) {
        for (let a2 = 0; a2 < 4; a2++) {
          const ol = await sbGetLobby(openLobby.id);
          if (!ol || ol.status !== "open") break;
          const st = ol.state || {};
          if (!((st.signups || []).some((x) => x.id === out.replacement.id))) break;
          st.signups = st.signups.filter((x) => x.id !== out.replacement.id);
          if (await sbSaveLobby(ol.id, ol.updated_at, st, ol.status)) {
            if (BOT) { try { const mid = await ensureSummary(ol.channel_id, st, ol.message_id); if (mid && mid !== ol.message_id) await sbStashMessage(ol.id, mid); } catch (e) {} }
            break;
          }
        }
      }
      /* the room is member-private, so access must follow the roster: the kicked player loses the
         channel, the replacement gains it. Best-effort — a miss leaves a readable-but-consistent
         room and the errors surface in the Netlify log. */
      if (lobby.thread_id && BOT) {
        try { await dApi("DELETE", `/channels/${lobby.thread_id}/permissions/${out.target}`); } catch (e) {}
        if (out.replacement) {
          try { await dApi("PUT", `/channels/${lobby.thread_id}/permissions/${out.replacement.id}`, { type: 1, allow: "68608", deny: "0" }); } catch (e) {}
        }
      }
      const posName = POS_LABEL[out.pos] || out.pos || "player";
      const line = out.replacement
        ? `\u2705 ${inCode(out.targetName)} was kicked. <@${out.replacement.id}> steps in at **${posName}**${out.side ? (out.side === "A" ? " for Home" : " for Away") : ""}. Welcome!`
        : `\u2705 ${inCode(out.targetName)} was kicked. Nobody is waiting at **${posName}** on the #drop-ins sheet right now, so the lobby plays one short. Anyone who signs up there can be pulled in by staff.`;
      /* v6.03: a kick during the draft changes who can be picked and maybe whose turn it is, and the draft card above
         still shows the old menu. The result carries the live card (or the server vote when the kick ended the draft),
         so the captain on the clock always has a menu that works. */
      let card = { embeds: [], components: [] };
      if (lobby.status === "drafting") {
        const now = { ...lobby, state: out.state };
        const ea = await sbEaIds((out.state.signups || []).map((x) => x.id));
        card = out.status === "server" ? serverView(now, ea) : draftView(now, ea);
      }
      return respond({ type: UPDATE, data: { content: line, embeds: card.embeds, components: card.components,
        allowed_mentions: out.replacement ? { users: [out.replacement.id] } : { parse: [] } } });
    }
    return ephemeral("The lobby was busy. Try that again.");
  }
  // Delete-lobby button — NO LONGER RENDERED anywhere (removed 2026-08-03 so a delete control
  // never sits in front of players; cleanup is the stats-import auto-close plus the 12-hour
  // sweep). The handler stays because messages posted before the removal still carry the button,
  // and a click on one of those must degrade gracefully, not error. Staff-only, as it always was. Marks it closed; discord-sync removes the
  // channel on its next sweep (avoids responding to an interaction whose channel you just deleted).
  if (action === "closelobby") {
    /* the delete button is retired — messages posted before the removal still carry it, and a
       click must degrade into directions, not an error */
    return ephemeral("The delete button is retired. A lobby closes when a **majority of its players run /delete**, when its box score is entered, or on its own after 12 quiet hours.");
  }

  for (let attempt = 0; attempt < 4; attempt++) {
    // signup buttons carry the CHANNEL id and get-or-create the lobby; draft/server buttons carry the lobby id
    let lobby;
    if (SIGNUP_ACTIONS[action]) {
      lobby = await sbRpc("lfg_open_lobby", { p_guild: guildId, p_channel: key });
      lobby = Array.isArray(lobby) ? lobby[0] : lobby;
    } else {
      lobby = await sbGetLobby(key);
    }
    if (!lobby || CLOSED_STATES[lobby.status]) {
      return ephemeral("This lobby has closed. Run `/join` to start a fresh one.");
    }
    let out;
    if (action === "join") {
      if (lobby.status !== "open") return ephemeral("Sign-ups are closed. The lobby is already full.");
      out = applyJoin(lobby, userId, name, arg);
    } else if (action === "leave") {
      if (lobby.status !== "open") return ephemeral("Sign-ups are closed. The lobby is already full.");
      out = applyLeave(lobby, userId);
    } else if (action === "pick") {
      out = applyPick(lobby, userId, (interaction.data.values || [])[0]);
    } else if (action === "veto") {
      out = applyVeto(lobby, userId, parseInt(arg, 10));
    } else if (action === "server") {
      out = applyServer(lobby, userId, parseInt(arg, 10));
    } else return ephemeral("Unknown action.");

    if (out.error) return ephemeral(out.error);
    if (action === "join" || action === "leave") out.state.lastSignupAt = new Date().toISOString();

    /* A game is ready: split the board. The twelve become their own lobby row, the queue keeps
       everyone else. Done in one RPC under the same CAS the normal save uses. */
    if (out.formed && BOT && guildId) {
      const nowIso = new Date().toISOString();
      const roomState = { signups: out.formed.chosen, captains: [], teams: { A: [], B: [] },
        turn: null, server: null, code: null, filledAt: nowIso };
      const boardState = { ...out.state, signups: out.formed.rest, lastSignupAt: nowIso };
      const room = await sbFormLobby(lobby.id, lobby.updated_at, roomState, boardState);
      if (!room) continue;   // CAS lost — re-read and retry
      const iPlay = out.formed.chosen.some((x) => x.id === userId);
      try {
        const categoryId = await sbGetConfig("pickup_lobby_category_id");
        /* /captain, the auto-captain sweep and the room cleanup ALL find the lobby by thread_id, and losing that write
           strands the room. v6.03: launchLobbyRoom saves it (sbStashThread) as soon as the room exists. */
        const roomId = await launchLobbyRoom({ id: room.id, state: roomState }, guildId, categoryId);
        /* the board message stays: it now shows the leftover queue, not a "full" card */
        if (lobby.message_id) { try { await dApi("PATCH", `/channels/${lobby.channel_id}/messages/${lobby.message_id}`, { embeds: summaryView(boardState, await sbEaIds((boardState.signups || []).map((x) => x.id))).embeds }, 1600); } catch (e) {} }
        return respond({ type: UPDATE, data: { embeds: [{ title: "🔒 Lobby formed!",
          description: iPlay
            ? `You're in this one. Head to <#${roomId}> to set captains and draft.`
            : `A lobby just formed from the first two at each position. You're still signed up and **next in line** for the following one.`,
          color: BRAND }], components: [] } });
      } catch (e) {
        console.error("lfg: lobby", room.id, "formed but room setup failed:", String(e.message || e));
        return respond({ type: UPDATE, data: { embeds: [{ title: "🔒 Lobby formed: 12 players",
          description: "The room is being set up. Captains, run **/captain** in the new channel.", color: BRAND }], components: [] } });
      }
    }

    const saved = await sbSaveLobby(lobby.id, lobby.updated_at, out.state, out.status);
    if (!saved) continue;   // CAS lost — another click landed first; re-read and retry

    // Signup actions: keep the public summary fresh + at the bottom.
    if (action === "join" || action === "leave") {
      let newMsgId = lobby.message_id;
      if (BOT) { try { newMsgId = await ensureSummary(lobby.channel_id, out.state, lobby.message_id, await sbEaIds((out.state.signups || []).map((x) => x.id))); } catch (e) {} }
      if (newMsgId && newMsgId !== lobby.message_id) await sbStashMessage(lobby.id, newMsgId);  // await: the fn freezes on response, so a fire-and-forget PATCH never lands
      const held = `Your spot is held for **30 minutes**. You'll get a ping in <#${lobby.channel_id}> before it lapses, and running **/join** again renews it.`;
      const confirm = action === "join"
        ? { title: out.renewed ? "🔄 Spot renewed" : "✅ You're in",
            description: (out.moved ? `Moved to **${POS_LABEL[arg]}**. `
                        : `${out.renewed ? "Renewed at" : "Signed up at"} **${POS_LABEL[arg]}**. `) + held, color: BRAND }
        : { title: "👋 You left the lobby", description: "Run /join again anytime to jump back in.", color: BRAND };
      return respond({ type: UPDATE, data: { embeds: [confirm], components: [] } });
    }

    /* Draft / server actions edit the draft message in the lobby channel. Re-render with EA
       gamertags attached: the apply* functions stay pure + synchronous (they're unit-tested that
       way), so the map is fetched here and the same builder is re-run from the new status. */
    const roster = ((out.state && out.state.signups) || []).map((x) => x.id);
    const ea = await sbEaIds(roster);
    const rebuilt = out.status === "drafting" ? draftView({ ...lobby, state: out.state }, ea)
      : out.status === "server" ? serverView({ ...lobby, state: out.state }, ea)
      : out.status === "done" ? doneView({ ...lobby, state: out.state }, ea)
      : out.view;
    return respond({ type: UPDATE, data: rebuilt });
  }
  return ephemeral("The lobby was busy. Try that again.");
}

/* ---------- slash commands ---------- */
async function handleCommand(interaction) {
  const cmd = interaction.data.name || "";
  if (cmd === "join" || cmd === "lfg") {                                 // /lfg kept as a legacy alias
    if (!inPickupChannel(interaction)) return ephemeral("Drop-in sign-ups live in **#drop-ins**. Run **/join** there.");
    return handleJoin(interaction);
  }
  if (cmd === "leave") {
    if (!inPickupChannel(interaction)) return ephemeral("**/leave** only works in **#drop-ins**, where the sign-up sheet lives. A full lobby that's moved to its own room can't be left. Flag a staff member there instead.");
    return handleLeaveCmd(interaction);
  }
  if (cmd === "captain") return handleCaptain(interaction);
  if (cmd === "kick") return handleKick(interaction);
  if (cmd === "delete") return handleDelete(interaction);
  return ephemeral("Unknown command.");
}
// /join -> a private position picker showing what's open. For someone already on the sheet, the
// slash command ITSELF is the renewal: the lapse warning says "run /join again to renew", so the
// renewal cannot hide behind a second click on the position button — a player racing a two-minute
// clock through Discord's command UI would lose their spot to a technicality.
async function handleJoin(interaction) {
  const channelId = interaction.channel_id;
  const userId = userIdOf(interaction);
  let state = { signups: [] };
  let renewed = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    let lobby = null;
    try { lobby = await sbGetOpenLobby(channelId); } catch (e) {}
    if (!lobby || !lobby.state) break;
    state = lobby.state;
    const mine = (state.signups || []).find((x) => x.id === userId);
    if (!mine) break;                       // not on the sheet — just show the picker
    mine.at = new Date().toISOString();     // fresh 30 minutes
    delete mine.warned;                     // eligible to be warned again next time
    state.lastSignupAt = new Date().toISOString();
    const saved = await sbSaveLobby(lobby.id, lobby.updated_at, state, lobby.status);
    if (saved) { renewed = mine.pos; break; }
    // CAS lost — a click landed at the same moment; re-read and retry
  }
  return respond({ type: REPLY, data: { ...pickerView(channelId, state, userId, renewed), flags: EPHEMERAL } });
}
// /leave -> drop off the open signup sheet without reopening the picker. Same CAS loop as the
// buttons so a simultaneous click can't eat the write; only ever touches an OPEN lobby (a full
// one has moved to its own room and is out of reach by the channel gate anyway).
async function handleLeaveCmd(interaction) {
  const channelId = interaction.channel_id;
  const userId = userIdOf(interaction);
  for (let attempt = 0; attempt < 4; attempt++) {
    let lobby = null;
    try { lobby = await sbGetOpenLobby(channelId); } catch (e) {}
    if (!lobby || lobby.status !== "open") return ephemeral("There's no open sign-up sheet here right now, so there is nothing to leave.");
    const onSheet = ((lobby.state && lobby.state.signups) || []).some((x) => x.id === userId);
    if (!onSheet) return ephemeral("You're not on the current sign-up sheet.");
    const out = applyLeave(lobby, userId);
    if (out.error) return ephemeral(out.error);
    out.state.lastSignupAt = new Date().toISOString();
    const saved = await sbSaveLobby(lobby.id, lobby.updated_at, out.state, out.status);
    if (!saved) continue;   // CAS lost — re-read and retry
    let newMsgId = lobby.message_id;
    if (BOT) { try { newMsgId = await ensureSummary(lobby.channel_id, out.state, lobby.message_id); } catch (e) {} }
    if (newMsgId && newMsgId !== lobby.message_id) await sbStashMessage(lobby.id, newMsgId);
    return respond({ type: REPLY, data: { embeds: [{ title: "👋 You left the lobby",
      description: "Your spot is open again. Run **/join** anytime to jump back in.", color: BRAND }], flags: EPHEMERAL } });
  }
  return ephemeral("The lobby was busy. Try that again.");
}
/* v5.75 (commissioner, 2026-12-17: "If a player has the "Disabled Tagging" role, they should not be able to tag members
   or roles at all."): /kick is the one command that names a member, and its proposal pings the player named and the
   other captain. A proposer who wears Disabled Tagging (the role whose id the sweep keeps in app_config,
   jobs/discord-sync.js TAG_ROLE_KEY) pings nobody: the names still show, and the other captain still sees the vote in
   the room. A role id that cannot be read pings nobody either (fail closed). */
const TAG_ROLE_KEY = "discord_disabled_tagging_role_id";
function kickMentions(interaction, tagRoleId, targetId, otherCaptain) {
  const roles = (interaction && interaction.member && interaction.member.roles) || [];
  if (!tagRoleId || roles.includes(String(tagRoleId))) return { parse: [] };
  return { users: [targetId, otherCaptain] };
}
// /kick @player (in a lobby's room channel) -> a captain proposes; the OTHER captain approves via
// buttons. On approval the player is removed and the spot refills from the public signup sheet with
// someone at the same position, who inherits the team slot if the draft had placed the kicked player.
async function handleKick(interaction) {
  const channelId = interaction.channel_id;
  const userId = userIdOf(interaction);
  const opt = ((interaction.data && interaction.data.options) || []).find((o) => o.name === "player");
  const targetId = opt ? String(opt.value || "") : "";
  if (!targetId) return ephemeral("Pick the player to kick: **/kick player:@name**");
  const tagRoleId = await sbGetConfig(TAG_ROLE_KEY);   /* v5.75: kickMentions */
  for (let attempt = 0; attempt < 4; attempt++) {
    const lobby = await sbGetRoomLobbyAny(channelId);
    if (!lobby) return ephemeral("There's no active drop-in lobby in this channel. **/kick** works inside a lobby's own room.");
    const out = applyKickPropose(lobby, userId, targetId);
    if (out.error) return ephemeral(out.error);
    const saved = await sbSaveLobby(lobby.id, lobby.updated_at, out.state, lobby.status);
    if (!saved) continue;   // CAS lost — re-read and retry
    return respond({ type: REPLY, data: {
      content: `\u2696\uFE0F <@${userId}> proposes kicking <@${targetId}>. <@${out.otherCaptain}>, your call.`,
      embeds: [{ title: "Kick vote", color: BRAND,
        description: `${inCode(out.targetName)} would be removed and their **${POS_LABEL[(out.state.signups.find((x)=>x.id===targetId)||{}).pos] || "spot"}** refilled from the #drop-ins sign-up sheet if anyone's waiting at that position.\n\nOnly the other captain's vote counts.` }],
      components: [{ type: 1, components: [
        { type: 2, style: 4, label: "Approve kick", custom_id: `lfg:kickok:${lobby.id}:${targetId}` },
        { type: 2, style: 2, label: "Decline", custom_id: `lfg:kickno:${lobby.id}` },
      ] }],
      allowed_mentions: kickMentions(interaction, tagRoleId, targetId, out.otherCaptain),
    } });
  }
  return ephemeral("The lobby was busy. Try that again.");
}
// /delete (in a lobby's room) -> vote to close it; a majority of the current roster closes the
// lobby and the sync sweep removes the channel a couple of minutes later.
async function handleDelete(interaction) {
  const channelId = interaction.channel_id;
  const userId = userIdOf(interaction);
  for (let attempt = 0; attempt < 4; attempt++) {
    const lobby = await sbGetRoomLobbyAny(channelId);
    if (!lobby) return ephemeral("There's no active drop-in lobby in this channel. **/delete** works inside a lobby's own room.");
    const out = applyDeleteVote(lobby, userId);
    if (out.error) return ephemeral(out.error);
    const saved = await sbSaveLobby(lobby.id, lobby.updated_at, out.state, out.closed ? "closed" : lobby.status);
    if (!saved) continue;   // CAS lost — re-read and retry
    if (out.closed) return respond({ type: REPLY, data: { embeds: [{ title: "\uD83D\uDDD1 Lobby closed by majority vote",
      description: `**${out.votes} of ${out.state.signups.length}** voted to close, so this channel clears itself in a couple of minutes. Run **/join** in #drop-ins any time to start the next one.`,
      color: BRAND }], allowed_mentions: { parse: [] } } });
    return respond({ type: REPLY, data: { embeds: [{ title: "\uD83D\uDDF3\uFE0F Vote to close this lobby",
      description: (out.already ? `<@${userId}>'s vote was already counted.` : `<@${userId}> voted to close.`) +
        `\n\n**${out.votes} / ${out.needed}** needed. A majority of the lobby closes it. Run **/delete** to add yours.`,
      color: BRAND }], allowed_mentions: { parse: [] } } });
  }
  return ephemeral("The lobby was busy. Try that again.");
}
// /captain (in a full lobby's channel) -> volunteer as a captain; the second volunteer starts the draft.
async function handleCaptain(interaction) {
  const channelId = interaction.channel_id;
  const userId = userIdOf(interaction);
  for (let attempt = 0; attempt < 4; attempt++) {
    const lobby = await sbGetRoomLobby(channelId, "captains");
    if (!lobby) return ephemeral("There's no lobby waiting on captains here. Run **/captain** inside a full lobby's channel.");
    const out = applyCaptain(lobby, userId);
    if (out.error) return ephemeral(out.error);
    const saved = await sbSaveLobby(lobby.id, lobby.updated_at, out.state, out.status);
    if (!saved) continue;   // CAS lost — retry
    if (out.started) {
      const dv = draftView({ id: lobby.id, state: out.state });
      /* v6.03: explicit mention lists, as everywhere else. The text is built from user ids only. */
      return respond({ type: REPLY, data: { content: `🧢 Captains set: <@${out.state.captains[0]}> (Home) & <@${out.state.captains[1]}> (Away). Draft time!`, embeds: dv.embeds, components: dv.components,
        allowed_mentions: { parse: [], users: out.state.captains.slice(0, 2) } } });
    }
    return respond({ type: REPLY, data: { content: `🧢 <@${userId}> is the **Home captain**. One more: someone else run **/captain** to take **Away** and start the draft.`,
      allowed_mentions: { parse: [], users: [userId] } } });
  }
  return ephemeral("The lobby was busy. Try /captain again.");
}

const DIAG = "lfgdiag9x";

export const handler = async (event) => {
  const q = event.queryStringParameters || {};

  // GET — health check + Ed25519 self-test (confirms the crypto path works in the deployed runtime)
  if (event.httpMethod === "GET") {
    if (q.diag !== DIAG) return { statusCode: 200, body: "ok" };
    let selftest = false, realKeyLoads = false, err = null;
    try {
      const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
      const rawPub = publicKey.export({ format: "der", type: "spki" }).slice(-32).toString("hex");
      const ts = "1700000000", body = JSON.stringify({ type: 1 });
      const sig = crypto.sign(null, Buffer.from(ts + body), privateKey).toString("hex");
      selftest = verifySignature(body, sig, ts, rawPub);
      loadEdKey(PUBLIC_KEY); realKeyLoads = true;
    } catch (e) { err = String(e.message || e); }
    return { statusCode: 200, headers: { "content-type": "application/json" }, body: JSON.stringify({ selftest, realKeyLoads, pubKeyLen: PUBLIC_KEY.length, node: process.version, err }) };
  }

  const h = event.headers || {};
  const sig = h["x-signature-ed25519"] || h["X-Signature-Ed25519"];
  const ts = h["x-signature-timestamp"] || h["X-Signature-Timestamp"];
  // event.body is the raw request body (base64 only for binary content-types); decode if flagged.
  const raw = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : (event.body || "");
  if (!verifySignature(raw, sig, ts)) return { statusCode: 401, body: "invalid request signature" };

  let interaction;
  try { interaction = JSON.parse(raw); } catch (e) { return { statusCode: 400, body: "bad json" }; }

  // PING is answered instantly with zero backend work — required for endpoint verification + keep-alive
  if (interaction.type === 1) return respond(PONG);

  try {
    if (interaction.type === 2) return await handleCommand(interaction);
    if (interaction.type === 3) return await handleComponent(interaction);
    return respond(PONG);
  } catch (e) {
    console.error("lfg-interaction error", e && (e.stack || e.message || e));
    // surface the failure to the user instead of letting Discord report a silent "did not respond"
    return ephemeral("The drop-in bot hit an error: " + String(e && (e.message || e)).slice(0, 180));
  }
};

// Exposed for local unit tests only; Netlify invokes the named handler export.
export const _internals = { kickMentions, TAG_ROLE_KEY, verifySignature, applyJoin, applyLeave, applyCaptain, applyPick, applyServer,
  applyKickPropose, applyKickApprove, applyKickDecline, applyDeleteVote, applyVeto, handleJoin, pickerView, handleComponent,
  startDraft, pickerView, summaryView, draftView, serverView, doneView, remainingPool, draftOrder, POS, FULL, SERVERS,
  readyToForm, selectTwelve, nameWithEa, sbEaIds, PER_POS, sbIsStatsStaff };
