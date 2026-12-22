// Scheduled job (a Supabase Edge Function fired by pg_cron since v4.06): the pickup lobby clock. Sole owner of every timer on lfg_lobbies,
// so there is exactly one writer and no two jobs can clobber each other's state.
//
//   (1) Per-player queue timer. Each signup holds its own spot for 30 minutes from the moment it was
//       made. This replaced a lobby-wide idle timer that wiped EVERYONE the moment the room went
//       quiet for half an hour — which is why no lobby ever accumulated 12 players.
//       At a few minutes left the player is pinged once in the lobby channel; at zero they're
//       dropped from the board. Running /join again renews their full 30 minutes.
//   (2) The public summary stays the last message in the channel, rebuilt whenever the roster
//       actually moves — never on a quiet tick, which would be pure churn.
//   (3) A lobby that empties out is retired, so the next /join starts clean.
//   (4) A full lobby nobody claimed /captain on within 5 minutes gets the first two of its room list as
//       captains and starts the draft itself. The room lists its twelve by position, Centers first, so that is
//       the two Centers (v6.03: the posts said "the first two signups". That was true until 2026-08-04, when the
//       board became a queue and selectTwelve began listing a room by position. Sign-up order across positions is
//       not kept, so giving the spot to the first two to sign up needs a ruling and a change there, not here).
//
// Cadence is every 2 minutes and the warning band is deliberately WIDER than the tick (4 min vs 2),
// so some tick always lands inside it: nobody is ever dropped without being warned first. The ping
// prints the real remaining minutes rather than a fixed number, because the tick that catches a
// player may find them at 2 minutes rather than 4 — a message promising "3 minutes" would be a lie
// most of the time.
//
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DISCORD_BOT_TOKEN. Node 18+.

import { noLinkPreviews, noLinkPreviewsEdit } from "../shared/discord-links.cjs";
/* v5.50: the name beside each player on a Drop-In card (EA ID, else site name, never the console name), one definition */
import { DROP_IN_NAME_COLUMNS, dropInTag, DROP_IN_NAMES_FOOTER } from "../shared/drop-in-names.cjs";
/* v6.11: the run result carries its last failure (shared/job-io.cjs says why) */
import { withLastFailure } from "../shared/job-io.cjs";

/* v4.06: no schedule here. The database decides which host runs this job (public.job_hosts) and pg_cron's edge-lfg-timers fires it every 2 minutes (edge/serve-job.mjs). */

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BOT = process.env.DISCORD_BOT_TOKEN;
const UA = "DiscordBot (https://chelgamingleague.com,1.0)";
const BRAND = 0xFFE500;

const HOLD_MS = 30 * 60 * 1000;      // how long one signup holds its spot
const WARN_MS = 4 * 60 * 1000;       // ping once when this little is left (> the tick, so it can't be skipped)
const CAPTAIN_MS = 5 * 60 * 1000;    // full lobby, nobody volunteered -> auto-assign captains
const EMPTY_GRACE_MS = 5 * 60 * 1000; // don't retire a row in the seconds between its creation and the click that made it
/* v6.11: how many players one lapse warning names. A line is about 60 characters, so 25 of them stay well under
   Discord's 2,000, and under its limit of 100 pinged members a message. */
const LAPSE_BATCH = 25;

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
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
// Column-scoped patch (PostgREST only writes the keys you send, so this never touches `state`).
async function patchLobby(id, body) {
  const r = await fetch(`${SB_URL}/rest/v1/lfg_lobbies?id=eq.${id}`, { method: "PATCH", headers: sbHead(), body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`PATCH lobby -> ${r.status} ${(await r.text()).slice(0, 140)}`);
}
// Every write that replaces `state` goes through the same optimistic compare-and-swap the
// interactions endpoint uses. Without it a warning tick that read the lobby a moment before
// someone's 12th join would write its own stale roster back and erase that player.
// A lost CAS is not an error — the row moved under us, so we simply re-read it next tick.
async function casState(id, prevUpdatedAt, body) {
  const r = await fetch(`${SB_URL}/rest/v1/lfg_lobbies?id=eq.${id}&updated_at=eq.${encodeURIComponent(prevUpdatedAt)}`, {
    method: "PATCH", headers: { ...sbHead(), Prefer: "return=representation" },
    body: JSON.stringify({ ...body, updated_at: new Date().toISOString() }),
  });
  if (!r.ok) throw new Error(`CAS lobby -> ${r.status} ${(await r.text()).slice(0, 140)}`);
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) && rows.length > 0;
}
// No link previews (commissioner, 2026-10-01), applied to MESSAGE writes only: a POST that creates a
// message (or a forum post carrying one) and a PATCH that edits one. Deletes and reads are left alone.
const MSG_CREATE = /^\/channels\/[^/?]+\/(?:messages|threads)(?:\?|$)/;
const MSG_EDIT = /^\/channels\/[^/?]+\/messages\/[^/?]+(?:\?|$)/;
function previewSafe(method, path, body) {
  if (method === "POST" && MSG_CREATE.test(path)) return noLinkPreviews(body);
  if (method === "PATCH" && MSG_EDIT.test(path)) return noLinkPreviewsEdit(body);
  return body;
}
// Retries on 429 / 5xx: a rate limit mid-sweep must not silently drop a player's only warning.
async function dApi(method, path, body) {
  body = previewSafe(method, path, body);
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`https://discord.com/api/v10${path}`, {
      method, headers: { Authorization: `Bot ${BOT}`, "User-Agent": UA, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (r.status === 404) return null;
    if (r.status === 429) {
      const j = await r.json().catch(() => ({}));
      await new Promise((s) => setTimeout(s, ((+j.retry_after || 1) + 0.25) * 1000));
      continue;
    }
    if (r.status >= 500) { await new Promise((s) => setTimeout(s, 600 * (i + 1))); continue; }
    if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${(await r.text()).slice(0, 120)}`);
    const t = await r.text(); return t ? JSON.parse(t) : null;
  }
  throw new Error(`${method} ${path} -> gave up after retries (rate limit or Discord 5xx)`);
}

/* ---------- shared shape with discord-interactions.js ---------- */
const POS = [
  { key: "C", label: "Center" }, { key: "LW", label: "Left Wing" }, { key: "RW", label: "Right Wing" },
  { key: "LD", label: "Left Defense" }, { key: "RD", label: "Right Defense" }, { key: "G", label: "Goaltender" },
];
const POS_LABEL = POS.reduce((m, p) => (m[p.key] = p.label, m), {});
const PER_POS = 2, FULL = POS.length * PER_POS;
const posCount = (s, pos) => (s.signups || []).filter((x) => x.pos === pos).length;
const teamNames = (s, side, ea) => ((s.teams && s.teams[side]) || []).map((id) => nameWithEa(id, ea)).join(", ") || "nobody yet";

/* KEEP IN SYNC with summaryView in discord-interactions.js — same queue semantics, same shape. */
function summaryEmbed(s, ea) {
  const need = POS.filter((p) => posCount(s, p.key) < PER_POS);
  const fields = POS.map((p) => {
    const line = (s.signups || []).filter((x) => x.pos === p.key);
    const who = line.map((x, i) => `${i < PER_POS ? "**" : ""}${i + 1}. ${nameWithEa(x.id, ea)}${i < PER_POS ? "**" : ""}`).join("\n");
    return { name: `${p.label} (${line.length})`, value: who || "_nobody yet_", inline: true };
  });
  return { title: "🏒 Drop-in queue: who's in",   /* v4.78: one name, drop-in (commissioner, 2026-12-01) */
    description: `**${(s.signups || []).length}** signed up. Sign-ups are unlimited. Run **/join** anytime.\n` +
      (need.length
        ? `A game forms once every position has two. Still needed: **${need.map((p) => `${p.label} ×${PER_POS - posCount(s, p.key)}`).join(", ")}**.`
        : "Every position is covered. The next **/join** forms a lobby.") +
      `\nThe first two at each position (**bold**) play. Everyone else keeps their place in line for the next lobby.\n\nEach spot is held for **30 minutes**. You'll get a ping here before yours lapses. Run **/join** again to renew it (renewing keeps your place in line).`,
    color: BRAND, fields };
}
/* KEEP IN SYNC with discord-interactions.js: EA gamertags beside names so players can find each
   other in NHL, where the Discord name is useless. v5.50: the map holds the tag to print after the
   mention, from shared/drop-in-names.cjs (the EA ID, else the site name marked "(site name)"); it
   once fell back to the console name, which these public cards may never show (Rule 1.1). */
function nameWithEa(id, ea) {
  const tag = ea && ea[id];
  return `<@${id}>${tag ? ` ${tag}` : ""}`;
}
async function eaIdsFor(discordIds) {
  const ids = [...new Set((discordIds || []).map(String).filter(Boolean))];
  if (!ids.length) return {};
  try {
    const rows = await sbGet(`profiles?discord_id=in.(${ids.map(encodeURIComponent).join(",")})&select=${DROP_IN_NAME_COLUMNS}`);
    const map = {};
    (rows || []).forEach((p) => { const t = dropInTag(p); if (t) map[String(p.discord_id)] = t; });
    return map;
  } catch (e) { return {}; }
}

function draftView(lobby, ea) {
  const s = lobby.state;
  const cur = s.turn === "A" ? s.captains[0] : s.captains[1];
  const pool = (s.signups || []).filter((x) => x.id !== s.captains[0] && x.id !== s.captains[1] && !s.teams.A.includes(x.id) && !s.teams.B.includes(x.id));
  /* KEEP IN SYNC with discord-interactions.js: only legal picks appear in the dropdown */
  const posOf = {}; (s.signups || []).forEach((x) => { posOf[x.id] = x.pos; });
  const filled = ((s.teams && s.teams[s.turn]) || []).map((id) => posOf[id]);
  const options = pool.filter((x) => !filled.includes(x.pos)).slice(0, 25).map((x) => ({ label: `${x.name}`.slice(0, 100), description: POS_LABEL[x.pos], value: x.id }));
  return { embeds: [{ title: "🧢 Captains' draft",
    description: `<@${cur}> is on the clock. Pick a player.\n\n**Home** (<@${s.captains[0]}>): ${teamNames(s, "A", ea)}\n**Away** (<@${s.captains[1]}>): ${teamNames(s, "B", ea)}`,
    color: BRAND, footer: { text: `${pool.length} player${pool.length === 1 ? "" : "s"} left on the board` } }],
    /* v6.03, KEEP IN SYNC with discord-interactions.js: Discord refuses a menu with no options, so none is sent */
    components: options.length ? [{ type: 1, components: [{ type: 3, custom_id: `lfg:pick:${lobby.id}`, placeholder: "Captain: pick a player", options, min_values: 1, max_values: 1 }] }] : [] };
}

// Wind a lobby down and turn its summary into a "start a fresh one" notice. Claims the row FIRST:
// announcing a reset for a lobby somebody just joined would be worse than a tick's delay.
async function retire(lo, why, errors) {
  const cleared = { ...(lo.state || {}), signups: [], captains: [], teams: { A: [], B: [] } };
  if (!(await casState(lo.id, lo.updated_at, { status: "expired", state: cleared }))) return false;
  if (lo.message_id) {
    try {
      await dApi("PATCH", `/channels/${lo.channel_id}/messages/${lo.message_id}`, {
        embeds: [{ title: "♻️ Drop-in lobby reset", description: `${why} Run \`/join\` to start a fresh one.`, color: BRAND }], components: [] });
    } catch (e) { errors.push(`lfg reset embed: ${String(e.message || e)}`); }
  }
  return true;
}

/* ---------- (1)(2)(3) open lobbies: per-player clock + the summary ---------- */
async function sweepOpen(errors, out) {
  let open = [];
  try { open = await sbGet("lfg_lobbies?status=eq.open&select=id,channel_id,message_id,state,updated_at,created_at"); }
  catch (e) { errors.push(`lfg open load: ${String(e.message || e)}`); return; }

  for (const lo of open || []) {
    const now = Date.now();
    const st = lo.state || {};
    const signups = Array.isArray(st.signups) ? st.signups : [];

    if (!signups.length) {
      const born = Date.parse(lo.created_at || lo.updated_at) || now;
      if (now - born > EMPTY_GRACE_MS) {
        try { if (await retire(lo, "No one joined.", errors)) out.retired++; }
        catch (e) { errors.push(`lfg retire: ${String(e.message || e)}`); }
      }
      continue;
    }

    // Classify WITHOUT mutating. `warned` is the record that a ping actually landed, so nothing may
    // be stamped onto a signup until Discord has confirmed the message — see the post below.
    const keep = [], dropped = [], atRisk = [];
    for (const p of signups) {
      // `at` is stamped by applyJoin; a signup made before this shipped falls back to the row's clock.
      const since = Date.parse(p.at || lo.updated_at) || now;
      const left = HOLD_MS - (now - since);
      if (left <= 0) {
        // Being warned first is an absolute guarantee, not a best effort. Normally the 4-minute band
        // is wider than the 2-minute tick so a tick always lands inside it — but two consecutive
        // missed ticks (a Netlify hiccup, a long cold start), or a spell where the ping could not be
        // delivered, could otherwise carry a player straight past the band to zero. Anyone who
        // reaches zero un-warned is held and warned now, never dropped.
        if (!p.warned) { atRisk.push({ p, mins: Math.round(WARN_MS / 60000), rescue: true }); keep.push(p); continue; }
        dropped.push(p); continue;
      }
      if (left <= WARN_MS && !p.warned) atRisk.push({ p, mins: Math.max(1, Math.round(left / 60000)), rescue: false });
      keep.push(p);
    }

    // Post first, and only mark players warned once Discord has confirmed it. Setting the flag before
    // the send would let one failed post (a 403 in the channel, exhausted 429/5xx retries, or a 404
    // that returns null without throwing) silently consume somebody's only warning — and the next
    // tick, seeing the flag, would drop them having told them nothing. That is the precise failure
    // the guarantee above exists to prevent, so the flag has to mean "delivered", not "attempted".
    /* v6.11: one message for every LAPSE_BATCH players. The warning used to be a single message with a line a player
       and no limit. Sign-ups are unlimited, and about forty players at risk in one tick put it past Discord's 2,000
       characters: Discord refused it, nobody was marked warned, everyone stayed held, and the same oversized message
       failed again on every tick. Each message is confirmed on its own, so a player is marked warned only when the
       message naming them landed. */
    const warned = [];
    for (let i = 0; i < atRisk.length; i += LAPSE_BATCH) {
      const batch = atRisk.slice(i, i + LAPSE_BATCH);
      const ids = batch.map((w) => w.p.id);
      const lines = batch.map((w) => `<@${w.p.id}>: **${w.mins} min** left at ${POS_LABEL[w.p.pos] || w.p.pos}`);
      try {
        const posted = await dApi("POST", `/channels/${lo.channel_id}/messages`, {
          content: lines.join("\n"),
          embeds: [{ title: "⏳ Your spot is about to lapse",
            description: "Run **/join** again to renew your 30 minutes and stay on the board. If you don't, you'll be taken off the board.",
            color: BRAND }],
          allowed_mentions: { users: ids },
        });
        if (posted && posted.id) {
          for (const w of batch) {
            w.p.warned = true;
            // the rescue only hands back its window once the player has actually been told
            if (w.rescue) w.p.at = new Date(now - (HOLD_MS - WARN_MS)).toISOString();
            warned.push(w);
          }
          out.warned += batch.length;
        } else {
          // dApi maps 404 to null: the channel is gone, so nobody was told. Leave the flags unset —
          // they stay held and we retry next tick rather than dropping them on an undelivered ping.
          errors.push(`lfg warn post: no message id returned for channel ${lo.channel_id} (deleted?)`);
        }
      } catch (e) { errors.push(`lfg warn post: ${String(e.message || e)}`); }
    }
    // Nothing actually changed (a quiet tick, or a warning that could not be delivered) — leave the
    // row alone so the un-warned players are picked up again next tick.
    if (!dropped.length && !warned.length) { await keepSummaryLast(lo, st, errors, out); continue; }

    if (!keep.length) {
      try { if (await retire(lo, "Everyone's 30 minutes lapsed.", errors)) out.retired++; }
      catch (e) { errors.push(`lfg retire: ${String(e.message || e)}`); }
      continue;
    }

    const next = { ...st, signups: keep };
    let won = false;
    try { won = await casState(lo.id, lo.updated_at, { state: next }); }
    catch (e) { errors.push(`lfg save: ${String(e.message || e)}`); continue; }
    // Someone clicked between our read and our write. Their version is authoritative; the next tick
    // re-reads and re-decides. Worst case a player who was warned gets warned once more.
    if (!won) { out.raced++; continue; }

    if (dropped.length) {
      out.dropped += dropped.length;
      try {
        await dApi("POST", `/channels/${lo.channel_id}/messages`, {
          embeds: [{ title: "⌛ Taken off the board",
            description: `${dropped.map((p) => `<@${p.id}>`).join(", ")}, your 30 minutes ran out. Run **/join** to get back on.`,
            color: BRAND }],
          allowed_mentions: { parse: [] },
        });
      } catch (e) { errors.push(`lfg drop post: ${String(e.message || e)}`); }
    }
    await keepSummaryLast(lo, next, errors, out, true);
  }
}

// Keep the roster summary as the channel's last message. `force` reposts even if it already is,
// which is what a roster change needs so the embed shows the new board.
async function keepSummaryLast(lo, st, errors, out, force) {
  if (!lo.message_id || !BOT) return;
  if (!force) {
    let last;
    try { const arr = await dApi("GET", `/channels/${lo.channel_id}/messages?limit=1`); last = arr && arr[0]; }
    catch (e) { return; }
    if (!last || last.id === lo.message_id) return;
  }
  let posted;
  const ea = await eaIdsFor((st.signups || []).map((x) => x.id));
  try { posted = await dApi("POST", `/channels/${lo.channel_id}/messages`, { embeds: [summaryEmbed(st, ea)], allowed_mentions: { parse: [] } }); }
  catch (e) { errors.push(`lfg repost: ${String(e.message || e)}`); return; }
  if (!posted || !posted.id) return;
  try { await patchLobby(lo.id, { message_id: posted.id }); } catch (e) { errors.push(`lfg msgid: ${String(e.message || e)}`); }
  try { await dApi("DELETE", `/channels/${lo.channel_id}/messages/${lo.message_id}`); } catch (e) {}
  out.refreshed++;
}

/* ---------- (5) keep each active room's status card at the BOTTOM of its channel ----------
   A lobby channel fills with chatter and the card with the teams, the server and the CODE scrolls
   away exactly when people need it. Repost it whenever it is no longer the last message — and
   only then, so a quiet room isn't spammed with duplicates every sweep. The room row's own
   message_id tracks the live card (the board row uses the same column for the queue card). */
function roomCardEmbed(s, ea) {
  const stage = !((s.captains || []).length >= 2) ? "captains"
    : s.code ? "done" : (s.server || s.vetoed != null) ? "server" : "drafting";
  const roster = (s.signups || []).map((x) => `${nameWithEa(x.id, ea)} · ${POS_LABEL[x.pos] || x.pos}`).join("\n") || "nobody yet";
  const teams = `**Home** (<@${(s.captains || [])[0]}>): ${teamNames(s, "A", ea)}\n**Away** (<@${(s.captains || [])[1]}>): ${teamNames(s, "B", ea)}`;
  if (stage === "captains") {
    return { title: "🏒 This lobby: waiting on captains", color: BRAND,
      description: `Two of you run **/captain** to start the draft.\n\n**In this lobby**\n${roster}`,
      footer: { text: DROP_IN_NAMES_FOOTER } };
  }
  if (stage === "done") {
    return { title: "✅ This lobby: ready to play", color: BRAND,
      description: `${teams}\n\n**Server:** ${s.server}\n**Private lobby code:** \`${s.code}\`\n\n${STATS_HOWTO}`,
      footer: { text: DROP_IN_NAMES_FOOTER } };
  }
  return { title: stage === "server" ? "🌐 This lobby: picking the server" : "🧢 This lobby: drafting", color: BRAND,
    description: `${teams}\n\n**In this lobby**\n${roster}`,
    footer: { text: DROP_IN_NAMES_FOOTER } };
}
/* v6.03: a masked link with https:// so it can be clicked (the bare address was plain text). It sits inside a rich
   embed, where a link never unfurls, so it carries no angle brackets (KEEP IN SYNC with discord-interactions.js). The
   label does not repeat the address. */
const STATS_HOWTO =
  "📊 **After the game**: [open the Drop-In import page](https://chelgamingleague.com/#/drop-in-import). Search your EASHL club, pick the game. " +
  "**Lagged out?** Tick every session you played and press **Import as one game** so they combine into one full-length game.";

async function sweepRoomCards(errors, out) {
  let rooms = [];
  try { rooms = await sbGet("lfg_lobbies?status=in.(captains,drafting,server,done)&thread_id=not.is.null&select=id,thread_id,message_id,state,updated_at"); }
  catch (e) { errors.push(`lfg room cards load: ${String(e.message || e)}`); return; }
  for (const lo of rooms || []) {
    const s = lo.state || {};
    try {
      let last = null;
      try { const arr = await dApi("GET", `/channels/${lo.thread_id}/messages?limit=1`); last = arr && arr[0]; } catch (e) { continue; }
      if (last && lo.message_id && last.id === lo.message_id) continue;   // already at the bottom
      const ea = await eaIdsFor((s.signups || []).map((x) => x.id));
      const posted = await dApi("POST", `/channels/${lo.thread_id}/messages`, { embeds: [roomCardEmbed(s, ea)], allowed_mentions: { parse: [] } });
      if (!posted || !posted.id) continue;   // never record a card we didn't actually post
      /* delete the buried copy only AFTER the new one exists, so a failure never leaves the room
         with no card at all */
      if (lo.message_id) { try { await dApi("DELETE", `/channels/${lo.thread_id}/messages/${lo.message_id}`); } catch (e) {} }
      try { await patchLobby(lo.id, { message_id: posted.id }); } catch (e) { errors.push(`lfg card stash: ${String(e.message || e)}`); }
      out.cardsBumped = (out.cardsBumped || 0) + 1;
    } catch (e) { errors.push(`lfg room card ${lo.id}: ${String(e.message || e)}`); }
  }
}

/* ---------- (4) full lobbies nobody captained ---------- */
async function sweepCaptains(errors, out) {
  let awaiting = [];
  try { awaiting = await sbGet("lfg_lobbies?status=eq.captains&thread_id=not.is.null&select=id,thread_id,state,updated_at"); }
  catch (e) { errors.push(`lfg captains load: ${String(e.message || e)}`); return; }
  for (const lo of awaiting || []) {
    const st = lo.state || {};
    const filledAt = st.filledAt ? Date.parse(st.filledAt) : Date.parse(lo.updated_at);
    if (Date.now() - filledAt < CAPTAIN_MS) continue;
    const ids = (st.signups || []).map((x) => x.id);
    const have = st.captains || [];
    const capA = have[0] || ids[0];
    const capB = have[1] || ids.find((id) => id !== capA);
    if (!capA || !capB) continue;
    st.captains = [capA, capB];
    st.teams = { A: [capA], B: [capB] };
    /* KEEP IN SYNC with startDraft in discord-interactions.js: the other player at a captain's
       position can only legally land on the opposite team (one of each position per side), so
       they are placed there up front. Same-position captains are each other's twins — no-op. */
    const posOf = {}; (st.signups || []).forEach((x) => { posOf[x.id] = x.pos; });
    if (posOf[capA] !== posOf[capB]) {
      const twinA = (st.signups || []).find((x) => x.pos === posOf[capA] && x.id !== capA);
      const twinB = (st.signups || []).find((x) => x.pos === posOf[capB] && x.id !== capB);
      if (twinA) st.teams.B.push(twinA.id);
      if (twinB) st.teams.A.push(twinB.id);
    }
    st.order = ["A", "B", "B", "A", "A", "B", "B", "A", "A", "B"];
    st.pickIndex = 0; st.turn = "A";
    let claimed = false;
    try { claimed = await casState(lo.id, lo.updated_at, { state: st, status: "drafting" }); }
    catch (e) { errors.push(`lfg autocap save: ${String(e.message || e)}`); continue; }
    if (!claimed) { out.raced++; continue; }   // a real /captain landed first — let it run the draft
    try {
      const dv = draftView({ id: lo.id, state: st });
      await dApi("POST", `/channels/${lo.thread_id}/messages`, {
        /* v6.03: this said "the first two signups are your captains". The room lists its twelve by position, Centers
           first, so an open spot goes to a Center whoever signed up first, and a volunteer keeps Home. The post now
           says what happened, with an explicit mention list. */
        content: have.length
          ? `🧢 Nobody took the second captain spot, so it goes to a Center: <@${capA}> (Home) & <@${capB}> (Away). Draft time!`
          : `🧢 Nobody ran **/captain**, so the two Centers are your captains: <@${capA}> (Home) & <@${capB}> (Away). Draft time!`,
        embeds: dv.embeds, components: dv.components, allowed_mentions: { parse: [], users: [capA, capB] } });
    } catch (e) { errors.push(`lfg autocap post: ${String(e.message || e)}`); }
    out.autoCaptained++;
  }
}

export default async () => {
  // Without Supabase there is nowhere to record anything, so this is the one unavoidable silent exit.
  if (!SB_URL || !SB_KEY) return json({ skipped: "missing supabase env" });
  const errors = [];
  const out = { warned: 0, dropped: 0, retired: 0, refreshed: 0, autoCaptained: 0, raced: 0, cardsBumped: 0 };
  // A missing bot token is recorded as a FAILING run, never as a quiet skip. Returning early here
  // would leave no heartbeat and no result at all, so a clock that never ran would look identical to
  // one that ran with nothing to do — dead and invisible rather than dead and loud.
  if (!BOT) errors.push("DISCORD_BOT_TOKEN is not set, so the drop-in clock cannot warn or drop anyone");
  else try {
    await sweepOpen(errors, out);
    await sweepCaptains(errors, out);
    await sweepRoomCards(errors, out);
  } catch (e) { errors.push(String(e.message || e)); }
  if (errors.length) console.error("lfg-timers:", JSON.stringify(errors));
  // Heartbeat + result for the Automations page and the database watchdog.
  const stamp = new Date().toISOString();
  /* v6.03: a result that did not save cannot say so in itself, and the page kept showing the last good run. The run
     answers 500 instead, which the job host records as a failed run (edge/serve-job.mjs, jobs/host-gate.mjs). */
  let resultSaved = false;
  try {
    const saved = await fetch(`${SB_URL}/rest/v1/app_config`, { method: "POST", headers: { ...sbHead(), Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify([
        { key: "rl_lfg-timers", value: stamp, updated_at: stamp },
        /* v6.11: rewritten every 2 minutes and read every 15, so a failed tick was gone before the watchdog looked.
           The result carries its last failure for six hours now (lastFailure). */
        { key: "rl_lfg-timers_result", value: JSON.stringify(await withLastFailure(sbGet, "rl_lfg-timers_result", { at: stamp, ok: errors.length === 0, ...out,
            errCount: errors.length, lastError: errors[0] ? String(errors[0]).slice(0, 200) : null })), updated_at: stamp },
      ]) });
    if (!saved.ok) throw new Error(`${saved.status} ${(await saved.text()).slice(0, 140)}`);
    resultSaved = true;
  } catch (e) {
    errors.push(`the run result did not save: ${String(e.message || e)}`);
    console.error("lfg-timers: the run result did not save:", String(e.message || e));
  }
  return json({ ok: errors.length === 0, ...out, errors }, resultSaved ? 200 : 500);
};
