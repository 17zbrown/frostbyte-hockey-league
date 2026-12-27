// Instant department alerts — "something just landed on your desk".
//
// The Staff Desk splits into eight department desks (part9_staffdesks.js), each with its own
// private Discord room (discord-sync's STAFF_DEPARTMENTS). Until now a staffer only learned that
// work had arrived by opening the site, or from the once-a-day casework nudge. This posts into
// the owning department's room the moment the row is written, so the Review Board hears about an
// application in seconds rather than at noon tomorrow.
//
// Kept dependency-free of discord.js so tools/staff-alerts.test.mjs can drive it with a stubbed
// fetch. The Realtime subscriptions are wired in chel-bot.mjs; discord-sync runs the same routing
// as a catch-up backstop for anything that landed while the bot was down.
//
// TWO RULES THIS FILE EXISTS TO ENFORCE:
//  1. The SUBSTANCE of a case never travels. Only the heading it was filed under and a link to the
//     desk go to Discord; staff open the case to read it. That holds for every case type.
//  2. A club's private business never leaves the club. `trade_request` cases are routed to a
//     club's own management, not to the league office, so they are dropped here.
//
// DELIBERATELY NOT A RULE: hiding "Commissioner or staff conduct" complaints. An earlier draft
// suppressed those, which contradicted a standing commissioner ruling (2026-07-20) that ALL
// officials see ALL filings — action_requests' ar_read policy carries no subject carve-out, so
// every non-media staffer can already read them on the site. Suppressing the announcement would
// have hidden nothing and only delayed the response. The protection that actually applies is on
// AUTHORITY, not visibility: ar_update refuses a staffer who is the filer or the subject, so a
// case involving someone is worked by someone else.

import { timedFetch, SB_TIMEOUT_MS, DISCORD_TIMEOUT_MS } from "./handlers.mjs";
import { noLinkPreviews } from "../shared/discord-links.cjs";
import { STAFF_MODEL_KEY, committeesLive } from "../shared/roles.mjs";

/* Desk routes mirror CG.STAFF_DESKS — key is the department, value the hash route of its desk. */
const DESK_PATH = {
  applications: "#/hub/reviewboard",
  officiating: "#/hub/officials",
  operations: "#/hub/opsdesk",
  draft: "#/hub/draftroom",
  transactions: "#/hub/transdesk",
  community: "#/hub/community",
  statistics: "#/hub/statsmgr",
  media: "#/hub/newsroom",
};
const DEPT_LABEL = {
  applications: "Review Board", officiating: "Officials", operations: "Operations",
  draft: "Draft Room", transactions: "Transactions", community: "Community",
  statistics: "Statistics", media: "Media",
};
const SITE = "https://chelgamingleague.com/";

/* Discord moderation is Community's, not Officials'. */
const DISCORD_SUBJECT = "discord behavior";

/* v463 (FLIP; commissioner, 2026-11-23: "There should be a staff notifications channel in the discord which is where
   all the automated notifications should go that the bot sends out for staff"): once app_config.staff_model is
   "committees" (shared/roles.mjs committeesLive) there are no department rooms. What is left for the bot goes to the ONE
   staff channel through the database's own door, public.notify_staff_ch, which the staff powers record points at
   #staff-casework for every caller; the bot never names a channel of its own. Only the applications are the bot's to
   announce there: a new case and a new staff vote are already posted to that same channel by the database
   (notify_action_request, staff_vote_create), so a second alert would be the same notice twice. Every staffer and
   commissioner votes on an application after the flip (the all-staff voting record), so the post tags the Staff role
   and nothing else.
   The claim ref keeps the department key ("applications"), so an application announced in #review-board just before
   the flip is never announced again by the catch-up just after it. */
function routeCommittees(table, row, extra) {
  const r = routeDepartments(table, row, extra);
  if (!r || r.suppressed) return r;
  if (table === "action_requests") return { dept: null, suppressed: "the database posts every new case to the staff channel (notify_action_request)" };
  if (table === "staff_votes") return { dept: null, suppressed: "the database posts every new staff vote to the staff channel (staff_vote_create)" };
  if (r.dept !== "applications") return { dept: null, suppressed: `no staff channel route for ${table}` };
  const who = extra.gamertag || "A member";
  const line = table === "staff_applications" ? `**${who}** applied to join the league staff.` : r.line;
  /* v6.03: an owner application keeps its own line (routeDepartments): a commissioner decides it. The alert said every
     staff member and commissioner votes on it, which read as the vote deciding. Staff and management applications keep
     their majority tally and their line. */
  return { ...r, line, one: true, cta: table === "owner_applications" ? r.cta : "Every staff member and commissioner votes on it." };
}

/* One arrival -> one department, or null to stay silent. Pure: no I/O, so the test can walk every
   branch. `row` is the raw inserted row; `extra` carries anything the caller looked up (a gamertag,
   a club code) and is never required for routing. `committees` is the staff model (v463, above). */
export function route(table, row, extra = {}, committees = false) {
  return committees ? routeCommittees(table, row, extra) : routeDepartments(table, row, extra);
}
function routeDepartments(table, row, extra = {}) {
  if (!row) return null;
  const who = extra.gamertag || "A member";

  if (table === "owner_applications") {
    return { dept: "applications", kind: "Owner application",
      line: `**${who}** applied to own${extra.teamChoice ? ` **${extra.teamChoice}**` : " a club"}.`,
      /* v6.03: never decided by a vote. Commissioner, 2026-11-30 (v4.70, Rules 2.6 and S2.2): "do not auto decide any
         owner applications. Commissioners will manually decide those". This said the board's vote decides it. */
      cta: "A commissioner decides it. Staff ballots are advice." };
  }
  if (table === "staff_applications") {
    const want = Array.isArray(row.departments) && row.departments.length
      ? row.departments.map((k) => DEPT_LABEL[k] || k).join(" · ") : "unspecified";
    return { dept: "applications", kind: "Staff application",
      line: `**${who}** applied to join league staff: ${want}.`,
      cta: "The board's vote decides it." };
  }
  if (table === "management_applications") {
    /* v6.19 (commissioner, 2026-12-27; Rule 2.6): a nomination reaches the staff when its nominee accepts it, which makes it
       pending. Asked, declined, withdrawn or decided, there is nothing to vote on */
    if (row.status && row.status !== "pending") return { dept: null, suppressed: "no vote is open on this nomination" };
    const seat = row.role === "gm" ? "General Manager" : row.role === "agm" ? "Assistant GM" : "management";
    return { dept: "applications", kind: "Management appointment",
      line: `**${who}** was nominated as ${seat}${extra.club ? ` of **${extra.club}**` : ""} and accepted.`,
      cta: "The board's vote decides it." };
  }

  if (table === "action_requests") {
    const type = String(row.type || "");
    const subject = String(row.subject || "").trim();
    const subjLower = subject.toLowerCase();
    /* a club's own management handles these — the league office is not a party to them */
    if (type === "trade_request") return null;
    if (type === "complaint") {
      const dept = subjLower === DISCORD_SUBJECT ? "community" : "officiating";
      return { dept, kind: "New complaint",
        line: subject ? `Filed under **${subject}**.` : "A complaint was filed.",
        cta: "Open the case to read it. The details are not repeated here." };
    }
    if (type === "appeal") {
      return { dept: "officiating", kind: "Discipline appeal",
        line: subject ? `Appealing **${subject}**.` : "A ruling is being appealed.",
        cta: "Rule 7.6: discipline may be appealed at any time." };   /* v4.85 (commissioner, 2026-12-01) */
    }
    if (type === "position_change") {
      /* no department carries a position-change capability — it is commissioner work, and there is
         no commissioner-only room to announce into, so it stays on the site. */
      return { dept: null, suppressed: "commissioner-only" };
    }
    return { dept: null, suppressed: `unrouted case type "${type}"` };
  }

  /* v3.09 (commissioner, 2026-09-24): "You fixed the problem with the automatic stats so you dont
     need to send the statistics room a link to the manual entry since they can do that at their
     staff desk." This used to ping Statistics for every `unmatched` archive row with a "link it by
     hand in the Stats manager" CTA. Two things made it noise: the import works now, and on the
     first game night the status touch was failing with 23502 (see the archive-status fix), so
     TEN clean imports sat marked unmatched and raised a false alarm each.
     An unmatched row is still visible on the Statistics desk, where the tools to resolve it live.
     It no longer interrupts anyone. */
  if (table === "ea_ingest_log") return null;

  if (table === "staff_votes") {
    const depts = Array.isArray(row.departments) ? row.departments.filter((d) => DESK_PATH[d]) : [];
    return { depts: depts.length ? depts : null, kind: "A vote opened",
      line: `**${row.title || "A staff vote"}** is open${row.closes_at ? "" : " with no closing date"}.`,
      cta: "Cast your ballot from the Staff Desk." };
  }

  return null;
}

/* Not every queue table is keyed on `id`: ea_ingest_log has no id column at all — its identity is
   the EA match id and its clock is first_seen_at. Getting this wrong does not throw, it silently
   drops every alert from that table and writes a claim ref ending in "undefined", so the identity
   of each table is declared here rather than assumed at the call site. */
export const TABLE_KEYS = {
  action_requests: { id: "id", ts: "created_at" },
  owner_applications: { id: "id", ts: "created_at" },
  staff_applications: { id: "id", ts: "created_at" },
  /* v6.19: the catch-up reads the time of the acceptance, which can come days after the filing */
  management_applications: { id: "id", ts: "updated_at" },
  staff_votes: { id: "id", ts: "created_at" },
  ea_ingest_log: { id: "ea_match_id", ts: "first_seen_at" },
};
export function rowKey(table, row) {
  const spec = TABLE_KEYS[table];
  if (!spec || !row) return null;
  const v = row[spec.id];
  return v == null || v === "" ? null : String(v);
}

/* Colors read at a glance in a busy room: decisions amber, disputes orange, data-work blue. */
const COLOR = { applications: 0xFFE500, officiating: 0xC2410C, community: 0x7C3AED,
  statistics: 0x2563EB, operations: 0x2F9E44, transactions: 0x0891B2, draft: 0xDB2777, media: 0x475569 };

export function createStaffAlerter(env, opts = {}) {
  const { SB_URL, SB_KEY, BOT } = env;
  const UA = "DiscordBot (https://chelgamingleague.com,1.0)";
  const SB_MS = opts.sbTimeoutMs ?? SB_TIMEOUT_MS;
  const D_MS = opts.discordTimeoutMs ?? DISCORD_TIMEOUT_MS;
  /* errors / lastErrorAt / lastError feed the gateway heartbeat (handlers.mjs beat) */
  const sum = { announced: 0, skipped: 0, suppressed: 0, unconfirmed: 0, errors: 0, lastErrorAt: null, lastError: null };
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

  /* One-shot claim on the shared discord_post_log, so the gateway bot and the discord-sync
     catch-up can both try the same row and only one message is ever sent. */
  async function claim(ref) {
    const r = await timedFetch(`${SB_URL}/rest/v1/discord_post_log`, {
      method: "POST", headers: { ...sbHead(), Prefer: "return=minimal" },
      body: JSON.stringify({ kind: "staff_alert", ref }),
    }, SB_MS);
    if (r.status === 201) return true;
    if (r.status === 409) return false;      // already announced
    note(new Error(`claim ${ref} -> ${r.status}`));
    return false;                            // anything else: stay quiet rather than double-post
  }
  async function release(ref) {
    try {
      await timedFetch(`${SB_URL}/rest/v1/discord_post_log?kind=eq.staff_alert&ref=eq.${encodeURIComponent(ref)}`,
        { method: "DELETE", headers: { ...sbHead(), Prefer: "return=minimal" } }, SB_MS);
    } catch (e) { note(e); }
  }

  /* Channel + role maps are published by discord-sync, which owns creating the rooms. Cached for
     a minute: a burst of applications should not re-read app_config eight times. */
  let maps = null, mapsAt = 0;
  async function loadMaps() {
    if (maps && Date.now() - mapsAt < 60_000) return maps;
    const rows = await sbGet(`app_config?key=in.(discord_dept_channel_ids,discord_dept_role_ids,${STAFF_MODEL_KEY})&select=key,value`);
    const out = { chan: {}, role: {}, committees: false };
    for (const r of rows || []) {
      /* v463 (FLIP): an unknown staff model throws here, so nothing is announced on a guess */
      if (r.key === STAFF_MODEL_KEY) { out.committees = committeesLive(r.value); continue; }
      let v = {}; try { v = JSON.parse(r.value); } catch { v = {}; }
      if (r.key === "discord_dept_channel_ids") out.chan = v || {};
      if (r.key === "discord_dept_role_ids") out.role = v || {};
    }
    maps = out; mapsAt = Date.now();
    return out;
  }

  /* A 404 from Discord returns a body with no id. Treating that as "sent" is how a delivery
     system quietly stops delivering, so demand the message id. Only a 4xx or an id-less body is
     PROVABLE (never delivered, claim handed back); a 5xx used to be marked provable too, which
     released the claim on an unknown outcome — the one case where the catch-up could post the
     alert a second time. A 429 is waited out: a definitive rejection, safe to send again. */
  async function post(channelId, body) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const r = await timedFetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
        method: "POST", headers: { Authorization: `Bot ${BOT}`, "User-Agent": UA, "Content-Type": "application/json" },
        /* no link previews in anything the league posts (commissioner, 2026-10-01) */
        body: JSON.stringify(noLinkPreviews(body)),
      }, D_MS);
      if (r.status === 429) { const ra = +(r.headers.get("retry-after") || 1); await new Promise((res) => setTimeout(res, ra * 1000 + 250)); continue; }
      if (r.status >= 500) { const e = new Error(`post ${channelId} -> ${r.status} (delivery unknown)`); e.ambiguous = true; throw e; }
      const t = await r.text();
      if (!r.ok) { const e = new Error(`post ${channelId} -> ${r.status}`); e.provable = true; throw e; }
      const j = t ? JSON.parse(t) : null;
      if (!j || !j.id) { const e = new Error(`post ${channelId} did not deliver`); e.provable = true; throw e; }
      return j;
    }
    const e = new Error(`post ${channelId} -> rate-limited after retries`); e.provable = true; throw e;
  }

  /* v463 (FLIP): the one staff channel, through public.notify_staff_ch (service role). p_ping tags the Staff role
     (app_config.discord_staff_role_id) with allowed_mentions naming only it. A 4xx from PostgREST means the call rolled
     back and nothing was queued (provable, the claim goes back); a 5xx or a timeout is unknown and keeps the claim. */
  async function postStaffChannel(content) {
    const r = await timedFetch(`${SB_URL}/rest/v1/rpc/notify_staff_ch`, {
      method: "POST", headers: sbHead(), body: JSON.stringify({ p_channel: "casework", p_content: content, p_ping: true }),
    }, SB_MS);
    if (r.status >= 500) { const e = new Error(`notify_staff_ch -> ${r.status} (delivery unknown)`); e.ambiguous = true; throw e; }
    if (!r.ok) { const e = new Error(`notify_staff_ch -> ${r.status}`); e.provable = true; throw e; }
  }

  /* Look up only what the message needs to be readable — a name, a club, a fixture. Never the
     body of a complaint: that stays behind the site's own access control. */
  async function enrich(table, row) {
    const out = {};
    try {
      const pid = row.profile_id || row.nominee_id || null;
      if (pid) {
        const p = await sbGet(`profiles?id=eq.${pid}&select=gamertag,display_name`);
        if (p && p[0]) out.gamertag = p[0].gamertag || p[0].display_name || null;
      }
      if (table === "owner_applications" && row.team_choice) out.teamChoice = row.team_choice;
      if (table === "management_applications" && row.team_id) {
        const t = await sbGet(`teams?id=eq.${row.team_id}&select=code,name`);
        if (t && t[0]) out.club = t[0].code || t[0].name;
      }
    } catch (e) { note(e); }   // a missing name must never stop the alert
    return out;
  }

  async function announce(table, row) {
    try {
      const key = rowKey(table, row);
      if (!key) { sum.skipped++; return "skip"; }
      /* v463 (FLIP): the staff model first, since it decides the route */
      const { chan, role, committees } = await loadMaps();
      /* route once WITHOUT enrichment to decide whether this is even ours — cheap, and it means a
         suppressed complaint never triggers a profile lookup */
      const first = route(table, row, {}, committees);
      if (!first) { sum.skipped++; return "skip"; }
      if (first.suppressed) { sum.suppressed++; return `suppressed:${first.suppressed}`; }

      const extra = await enrich(table, row);
      const r = route(table, row, extra, committees);
      if (!r) { sum.skipped++; return "skip"; }
      if (r.suppressed) { sum.suppressed++; return `suppressed:${r.suppressed}`; }

      const targets = r.depts || (r.dept ? [r.dept] : []);
      if (!targets.length) { sum.skipped++; return "skip"; }

      let sent = 0, missing = [];
      if (r.one) {
        const ref = `${table}:${key}:${targets[0]}`;
        if (!(await claim(ref))) return "no-op";        // already announced (before the flip too)
        try {
          await postStaffChannel(`\u{1F4E5} **${r.kind}** \u00b7 ${r.line} ${r.cta} Open the Staff Desk: ${SITE}#/hub/staffdesk`);
          sum.announced++;
          return "announced";
        } catch (e) {
          note(e);
          if (e && e.provable) await release(ref); else sum.unconfirmed++;
          return "error";
        }
      }
      for (const dept of targets) {
        const cid = chan[dept];
        if (!cid) { missing.push(dept); continue; }
        const ref = `${table}:${key}:${dept}`;
        if (!(await claim(ref))) continue;            // already announced by the other path
        const rid = role[dept];
        const path = DESK_PATH[dept] || "#/hub/staffdesk";
        try {
          await post(cid, {
            content: rid ? `<@&${rid}>` : undefined,
            embeds: [{
              title: `📥 ${r.kind}`,
              description: `${r.line}\n\n${r.cta}\n\n[Open the ${DEPT_LABEL[dept] || "staff"} desk](${SITE}${path})`,
              color: COLOR[dept] || 0x475569,
              footer: { text: "Chel Gaming · staff desk" },
            }],
            /* this post IS for these people, so it pings — but only their role, never @everyone */
            allowed_mentions: rid ? { parse: [], roles: [rid] } : { parse: [] },
          });
          sum.announced++; sent++;
        } catch (e) {
          note(e);
          /* only hand the claim back when Discord provably never took it; a timeout, a 5xx or a
             transport error is ambiguous and releasing on those is how you double-post */
          if (e && e.provable) await release(ref);
          else sum.unconfirmed++;
        }
      }
      if (missing.length) note(new Error(`no channel mapped for ${missing.join(",")} — discord-sync publishes discord_dept_channel_ids`));
      return sent ? "announced" : "no-op";
    } catch (e) { note(e); return "error"; }
  }

  /* ---- catch-up ----
     Realtime only delivers to a process that is listening. If this bot was restarting, redeploying,
     or unreachable when a member filed a complaint, that event is simply gone — nothing replays it.
     So the same routing runs on a timer over recently-arrived rows, and the shared claim means a
     row already announced live is skipped rather than repeated.

     The watermark matters as much as the window: without it, the very first run would announce
     every historical application at once. It is stamped the first time this runs and never moved
     backwards, so switching the feature on is silent for everything that predates it. */
  async function catchUp(hours = 24) {
    let watermark = null;
    try {
      const rows = await sbGet("app_config?key=eq.staff_alert_since&select=value");
      if (rows && rows[0] && rows[0].value) watermark = rows[0].value;
      else {
        const nowIso = new Date().toISOString();
        await timedFetch(`${SB_URL}/rest/v1/app_config`, {
          method: "POST",
          headers: { ...sbHead(), Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify({ key: "staff_alert_since", value: nowIso }),
        }, SB_MS);
        return { swept: 0, announced: 0, seeded: nowIso };   // first run: everything older is history
      }
    } catch (e) { note(e); return { swept: 0, announced: 0, error: true }; }

    const windowStart = new Date(Date.now() - hours * 3600_000).toISOString();
    const since = watermark > windowStart ? watermark : windowStart;
    let swept = 0; const before = sum.announced;
    for (const [table, spec] of Object.entries(TABLE_KEYS)) {
      try {
        /* v3.09: ea_ingest_log no longer announces at all, so do not sweep it either — fetching
           200 rows a tick to route every one of them to null is pure cost. */
        if (table === "ea_ingest_log") continue;
        const rows = await sbGet(`${table}?${spec.ts}=gte.${encodeURIComponent(since)}&select=*&limit=200`);
        for (const row of rows || []) { swept++; await announce(table, row); }
      } catch (e) { note(e); }
    }
    return { swept, announced: sum.announced - before, since };
  }

  return { announce, route, catchUp, sum, errors, _loadMaps: loadMaps };
}
