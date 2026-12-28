// Direct messages — what the league asks the gateway bot to say to one member, in his DMs
// (2026-09-20, v2.75). The database is the writer: public.discord_dms holds one row per message
// (the first use is the Rule 5.1 nudge: "your Week N availability is not in"). This lane listens to
// the table and sends each row once: open the member's DM channel (POST /users/@me/channels), post
// the content, stamp sent_at.
//
// Exactly-once the same way club notices are (bot/club-notices.mjs): a row is claimed on
// discord_post_log (kind "dm", ref "dm:<id>") before it is sent, so the live path and the catch-up
// cannot both send it. A provable refusal (a 4xx: the member has DMs closed, 50007, or left the
// server) releases the claim, stamps send_error and is NOT retried — a closed door does not open
// on the fifth knock, and the site notification written in the same transaction still reaches him.
// A 5xx or a timeout on the message POST is an unknown outcome: the claim is kept and the row is marked unconfirmed.
//
// v5.93 (review of v5.79, 2026-12-17: four gaps, none seen in 1,044 DMs, each a silent loss or a wrong DM when it lands):
//   - A row can carry stale_at, the time it stops being true (a waiver turn DM: the turn's end). Past it the row is
//     stamped send_error 'stale: ...' and not sent, so a DM queued while this process was down never arrives after its
//     turn is over. Counted in sum.stale (the heartbeat's dmsStale).
//   - A held claim nobody in this process is sending, on a row ORPHAN_MS old, belongs to a process that stopped between
//     the claim and Discord's answer. It is stamped unconfirmed and noted. Before, every later catch-up got 409 and
//     skipped it in silence, forever, and it kept its slot in the catch-up's 100-row page.
//   - Only the message POST can deliver anything. A 5xx, timeout or network error opening the DM channel posted nothing,
//     so it is deferred like a 429 (claim released, retried by a later sweep), not marked unconfirmed for good.
//   - drain(): on SIGTERM no new claim is taken and the sends under way get a few seconds to finish (bot/chel-bot.mjs).
//
// v6.11 (audit 2026-12-22):
//   - The catch-up read one page of 100, oldest first. After a long outage the rest waited for later passes, and rows
//     that can never settle here kept their slots at the front of that page. It walks every waiting row by id now
//     (shared/job-io.cjs sbAllBy), sends oldest first, and one catch-up runs at a time.
//   - A DM over Discord's 2,000 characters was sliced at 1,990 with no mark and no record. It is cut with an ellipsis
//     (cutText), counted in sum.cut (the heartbeat's dmsCut) and noted, so the writer that made it can be shortened.
import { timedFetch, withRetries, cutText, SB_TIMEOUT_MS, DISCORD_TIMEOUT_MS } from "./handlers.mjs";
import { noLinkPreviews, noLinkPreviewsEdit } from "../shared/discord-links.cjs";
/* v6.21: the request builder on a line of its own, so the v5.79 check of the line above still reads it as it was */
import { discordRequest } from "../shared/discord-links.cjs";
import { sbAllBy } from "../shared/job-io.cjs";

const DM_MAX = 2000;   // Discord's limit on one message

const UA = "DiscordBot (https://chelgamingleague.com,1.0)";
/* the Discord calls that write a message: a create (or a forum post carrying one) and an edit */
const MSG_CREATE = /^\/channels\/[^/]+\/(messages|threads)$/;
const MSG_EDIT = /^\/channels\/[^/]+\/messages\/[^/]+$/;

export function createDms(env, opts = {}) {
  const { SB_URL, SB_KEY, BOT } = env;
  const SB_MS = opts.sbTimeoutMs ?? SB_TIMEOUT_MS;
  const D_MS = opts.discordTimeoutMs ?? DISCORD_TIMEOUT_MS;
  /* v5.93: a held claim on a row this old, with no send of it under way here, is orphaned. A send takes seconds. Ten
     minutes, not the watchdog's fifteen: the 5-minute catch-up then stamps an orphan before automation_watchdog's DM
     backlog section (rows waiting over 15 minutes) can page for the same row; the stamp's own note() pages instead. */
  const ORPHAN_MS = opts.orphanMs ?? 10 * 60 * 1000;
  const sum = { sent: 0, skipped: 0, refused: 0, deferred: 0, failed: 0, unconfirmed: 0, stale: 0, cut: 0, stampFailed: 0, errors: 0, lastErrorAt: null, lastError: null };
  const errors = [];
  const note = (e) => {
    const msg = String((e && e.message) || e).slice(0, 180);
    errors.push(msg); if (errors.length > 20) errors.shift();
    sum.errors++; sum.lastErrorAt = Date.now(); sum.lastError = msg;
  };
  const sbHead = () => ({ apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" });
  async function sbGet(path) {
    const r = await timedFetch(`${SB_URL}/rest/v1/${path}`, { headers: sbHead() }, SB_MS);
    if (!r.ok) throw new Error(`GET ${path} -> ${r.status}`);
    return r.json();
  }
  async function sbPatch(path, body) {
    const r = await timedFetch(`${SB_URL}/rest/v1/${path}`, { method: "PATCH", headers: { ...sbHead(), Prefer: "return=minimal" }, body: JSON.stringify(body) }, SB_MS);
    if (!r.ok) throw new Error(`PATCH ${path} -> ${r.status}`);
  }
  /* one attempt apart from a 429; 4xx = provable refusal, 5xx/timeout = ambiguous (see club-notices.mjs) */
  async function discord(method, path, body) {
    /* no link previews in anything the league posts (commissioner, 2026-10-01): message creates and
       edits go through the shared helper; the DM channel open is sent as written */
    const payload = method === "POST" && MSG_CREATE.test(path) ? noLinkPreviews(body)
      : method === "PATCH" && MSG_EDIT.test(path) ? noLinkPreviewsEdit(body) : body;
    for (let attempt = 0; attempt < 4; attempt++) {
      const r = await timedFetch(`https://discord.com/api/v10${path}`, discordRequest(method, { Authorization: `Bot ${BOT}`, "User-Agent": UA }, payload), D_MS);
      if (r.status === 429) { const ra = +(r.headers.get("retry-after") || 1); await new Promise((res) => setTimeout(res, ra * 1000 + 250)); continue; }
      if (r.status >= 500) { const e = new Error(`${method} ${path} -> ${r.status} (delivery unknown)`); e.ambiguous = true; throw e; }
      if (!r.ok) { const t = await r.text().catch(() => ""); const e = new Error(`${method} ${path} -> ${r.status} ${t.slice(0, 120)}`); e.provable = true; throw e; }
      const t = await r.text();
      const j = t ? JSON.parse(t) : null;
      if (!j || !j.id) { const e = new Error(`${method} ${path} returned no id`); e.provable = true; throw e; }
      return j;
    }
    /* v2.78: a 429 means Discord stored NOTHING, so this is not a refusal like a closed DM — it is
       "not yet". Tagged neither provable nor ambiguous: the claim is released and send_error is left
       null, so the next catch-up tries again instead of the row being excluded forever. */
    const e = new Error(`${method} ${path} -> rate-limited after retries`); e.retry = true; throw e;
  }
  /* v5.93: "held" (409) is told apart from a failed claim, because send() must decide whether the holder is gone */
  async function claim(ref) {
    const r = await timedFetch(`${SB_URL}/rest/v1/discord_post_log`, { method: "POST", headers: { ...sbHead(), Prefer: "return=minimal" }, body: JSON.stringify({ kind: "dm", ref }) }, SB_MS);
    if (r.status === 201) return "claimed";
    if (r.status === 409) return "held";
    note(new Error(`claim ${ref} -> ${r.status}`));
    return "failed";
  }
  async function release(ref) {
    /* v6.03: a release the database refused was read as done. It is noted now (the orphan stamp still catches the row). */
    try {
      const r = await timedFetch(`${SB_URL}/rest/v1/discord_post_log?kind=eq.dm&ref=eq.${encodeURIComponent(ref)}`, { method: "DELETE", headers: { ...sbHead(), Prefer: "return=minimal" } }, SB_MS);
      if (!r.ok) note(new Error(`release ${ref} -> ${r.status}`));
    } catch (e) { note(e); }
  }
  const stamp = (rowId, body) => sbPatch(`discord_dms?id=eq.${encodeURIComponent(rowId)}`, body);
  /* v5.93: a stamp that lands only on a row still waiting (neither sent nor refused), and says whether it landed. The
     row in hand may be older than the table: a send that finished after it was read must not be overwritten. */
  async function stampPending(rowId, body) {
    const r = await timedFetch(`${SB_URL}/rest/v1/discord_dms?id=eq.${encodeURIComponent(rowId)}&sent_at=is.null&send_error=is.null&select=id`,
      { method: "PATCH", headers: { ...sbHead(), Prefer: "return=representation" }, body: JSON.stringify(body) }, SB_MS);
    if (!r.ok) throw new Error(`PATCH discord_dms ${rowId} -> ${r.status}`);
    const rows = await r.json();
    return Array.isArray(rows) && rows.length > 0;
  }
  const unstamped = new Map();   // ref -> row id: Discord has it, sent_at does not
  const unconfirmed = new Set(); // ref: outcome unknown, claim held, never re-sent
  const inflight = new Set();    // v5.93: ref: claimed by this process, its send not finished
  const dmChannels = new Map();  // discord_id -> DM channel id (Discord returns the same channel every time)
  let stopping = false;          // v5.93: set by drain(); no new claim after it

  async function send(row) {
    const ref = row && row.id ? "dm:" + row.id : null;
    try {
      if (!row || !row.id || !row.discord_id || !row.content) { sum.skipped++; return "skip"; }
      if (row.sent_at || row.send_error) { sum.skipped++; return "already"; }
      if (unconfirmed.has(ref)) { sum.skipped++; return "unconfirmed"; }
      if (unstamped.has(ref)) {
        try { await stamp(row.id, { sent_at: new Date().toISOString(), send_error: null }); unstamped.delete(ref); return "stamped-late"; }
        catch (e) { note(e); return "unstamped"; }
      }
      if (stopping) { sum.skipped++; return "stopping"; }
      const got = await claim(ref);
      if (got === "held") return await orphaned(row, ref);
      if (got !== "claimed") { sum.skipped++; return "claim-failed"; }
      inflight.add(ref);
      try { return await deliver(row, ref); } finally { inflight.delete(ref); }
    } catch (e) { sum.failed++; note(e); return "error"; }
  }

  /* v5.93: someone holds this row's claim. A claim is taken right before a send and kept only by a send that delivered
     or may have delivered, so when no send of it is under way here and the row is ORPHAN_MS old, its sender stopped
     between the claim and Discord's answer (a restart mid-send, a crash). Whether Discord has it is unknown, so it is
     never re-sent: it is stamped unconfirmed and noted, which pages through the heartbeat and takes it out of the
     catch-up. Anything younger, or under way here (a catch-up overlapping the live queue), is left alone. */
  async function orphaned(row, ref) {
    if (inflight.has(ref) || !(Date.now() - Date.parse(row.created_at) >= ORPHAN_MS)) { sum.skipped++; return "claimed-elsewhere"; }
    if (!(await stampPending(row.id, { send_error: "unconfirmed: claimed by a process that stopped before it finished" }))) {
      sum.skipped++; return "already";   // settled since it was read: sent, refused or stamped by the send that held it
    }
    sum.unconfirmed++;
    note(new Error(`${ref}: claimed by a process that stopped before it finished; marked unconfirmed, not re-sent`));
    return "orphaned";
  }

  /* the claimed row: open the member's DM channel, post, stamp */
  async function deliver(row, ref) {
    /* v5.93: past its stale_at the DM is no longer true (a waiver turn that has ended): record that and send nothing.
       Checked after the claim, so a row whose claim an earlier process still holds (it may have been delivered) is
       never called "not sent". The claim goes back, as for a refusal: nothing was sent. */
    if (row.stale_at && Date.parse(row.stale_at) <= Date.now()) {
      await release(ref);
      sum.stale++;
      try { await stampPending(row.id, { send_error: `stale: not sent, it expired at ${row.stale_at}`.slice(0, 200) }); } catch (e) { note(e); }
      return "stale";
    }
    let posting = false;   // v5.93: only the message POST can deliver; a failure before it posted nothing
    try {
      let ch = dmChannels.get(row.discord_id);
      if (!ch) { const c = await discord("POST", "/users/@me/channels", { recipient_id: row.discord_id }); ch = c.id; dmChannels.set(row.discord_id, ch); }
      posting = true;
      await discord("POST", `/channels/${ch}/messages`, { content: cutText(row.content, DM_MAX), allowed_mentions: { parse: [] } });
    } catch (e) {
      const msg = String(e.message || e).slice(0, 200);
      /* a 429, or (v5.93) a 5xx, timeout or network error opening the DM channel: nothing was posted, so not yet */
      if (e.retry || (!posting && !e.provable)) {
        await release(ref);
        sum.deferred++;
        note(new Error(`${ref}: ${msg}, left for the next sweep`));
        return "deferred";
      }
      if (e.provable) {
        /* the door is closed (DMs off, left the server): record it, hand the claim back, do not knock again */
        await release(ref);
        sum.refused++;
        try { await stamp(row.id, { send_error: msg }); } catch (e2) { note(e2); }
        return "refused";
      }
      unconfirmed.add(ref);
      sum.unconfirmed++;
      note(new Error(`${ref}: delivery unconfirmed (${msg}), claim kept, not re-sent`));
      try { await stamp(row.id, { send_error: `unconfirmed: ${msg}`.slice(0, 200) }); } catch { /* observability only */ }
      return "unconfirmed";
    }
    sum.sent++;
    /* v6.11: delivered, but without its end. Noted (which fails the heartbeat for an hour), because the fix is a
       shorter message from whatever wrote the row, and nobody would look for that without being told. */
    if (String(row.content).length > DM_MAX) {
      sum.cut++;
      note(new Error(`${ref}: the ${row.kind || "DM"} message is ${String(row.content).length} characters, over Discord's ${DM_MAX}, and was sent cut short`));
    }
    try { await withRetries(() => stamp(row.id, { sent_at: new Date().toISOString(), send_error: null })); }
    catch (e) {
      unstamped.set(ref, row.id);
      sum.stampFailed++;
      note(new Error(`${ref}: delivered but sent_at would not write (${String(e.message || e).slice(0, 120)}), claim kept`));
      return "sent-unstamped";
    }
    return "sent";
  }

  /* v5.93: on SIGTERM (update.sh restarts this process for every push that touches bot/ or shared/): take no new claim,
     and give the sends under way up to ms to get Discord's answer and stamp it. Answers how many are still under way;
     any that are left become orphans, which a later process stamps unconfirmed (see orphaned). */
  async function drain(ms = 5000) {
    stopping = true;
    const end = Date.now() + ms;
    while (inflight.size && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    return inflight.size;
  }

  /* anything unsent and unrefused after a couple of minutes: a realtime event that never arrived, a restart before the
     claim. A restart after it leaves the claim held: send() stamps that row once it is ORPHAN_MS old (v5.93). */
  /* v6.11: every waiting row, read by id a page at a time until a short page, then sent oldest first (ids are not in
     time order). One catch-up at a time: a backlog longer than the 5 minutes between passes would otherwise have two
     passes sending side by side at twice the pace Discord is given. A pass that finds one running sends nothing. */
  let catching = false;
  async function catchUp(minAgeMs = opts.catchUpAgeMs ?? 2 * 60 * 1000) {
    if (catching) return 0;
    catching = true;
    try {
      const before = new Date(Date.now() - minAgeMs).toISOString();
      let rows = [];
      try { rows = await sbAllBy(sbGet, `discord_dms?sent_at=is.null&send_error=is.null&created_at=lt.${encodeURIComponent(before)}`, "id", opts.catchUpPage ?? 100); }
      catch (e) { note(e); return 0; }
      rows.sort((a, b) => (Date.parse(a.created_at) || 0) - (Date.parse(b.created_at) || 0));
      let n = 0;
      for (const row of rows) {
        if (String(await send(row)).startsWith("sent")) n++;
        await new Promise((r) => setTimeout(r, opts.gapMs ?? 350));
      }
      return n;
    } finally { catching = false; }
  }

  /* Discord's DM limits are per-recipient AND global, and the availability nudge writes one row per
     player in a single statement — a hundred realtime events at once. Everything funnels through one
     queue with a small gap between messages, so the burst is paced instead of being half-refused. */
  const GAP_MS = opts.gapMs ?? 350;
  let chain = Promise.resolve(), lastAt = 0;
  function enqueue(row){
    const run = chain.then(async () => {
      const wait = Math.max(0, GAP_MS - (Date.now() - lastAt));
      if (wait) await new Promise((r) => setTimeout(r, wait));
      try { return await send(row); } finally { lastAt = Date.now(); }
    });
    chain = run.catch(() => {});
    return run;
  }
  async function catchUpQueued(minAgeMs){ return catchUp(minAgeMs); }
  return { send: enqueue, sendNow: send, catchUp: catchUpQueued, drain, sum, errors };
}
