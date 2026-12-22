// Scheduled job (a Supabase Edge Function fired by pg_cron since v4.06), every 2 minutes.
// Detects which members (profiles.twitch) are ACTUALLY live on Twitch and flips
// profiles.live accordingly, so the site's LIVE badges + the "Live Now" Twitch
// chips light up on their own — no manual Go Live toggle needed.
//
// Twitch's API is reachable from cloud IPs (no proxy needed).
// Env: TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// Node 18+ runtime (global fetch, no dependencies).

/* v6.11: the profile read walks a key in pages, and the run result carries its last failure (shared/job-io.cjs says why) */
import { sbAllBy, withLastFailure } from "../shared/job-io.cjs";

/* v4.06: no schedule here. The database decides which host runs this job (public.job_hosts) and pg_cron's edge-twitch-live-sync fires it every 2 minutes (edge/serve-job.mjs). */

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TW_ID = process.env.TWITCH_CLIENT_ID;
const TW_SECRET = process.env.TWITCH_CLIENT_SECRET;

const sbHeaders = () => ({ apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" });
async function sbGet(path) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers: sbHeaders() });
  if (!r.ok) throw new Error(`GET ${path} -> ${r.status} ${await r.text()}`);
  const rows = await r.json();
  /* v6.03: exactly 1,000 rows is the API's silent cap, so the list may be cut short. Thrown, never acted on.
     KEEP IN SYNC with sbGet in jobs/discord-sync.js, which says why. */
  if (Array.isArray(rows) && rows.length === 1000 && !/[?&]limit=1000(&|$)/.test(path)) {
    throw Object.assign(new Error(`GET ${path.split("?")[0]} answered exactly 1,000 rows, the API's cap, so the list may be cut short. This read needs paging.`), { truncated: true });
  }
  return rows;
}
async function sbPatch(path, body) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { method: "PATCH", headers: { ...sbHeaders(), Prefer: "return=minimal" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`PATCH ${path} -> ${r.status} ${await r.text()}`);
}
// This endpoint is publicly HTTP-invocable; debounce so anonymous floods can't burn Twitch API calls.
async function ranRecently(key, sec) {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/app_config?key=eq.rl_${key}&select=value`, { headers: sbHeaders() });
    const rows = await r.json();
    const last = rows && rows[0] && rows[0].value ? Date.parse(rows[0].value) : 0;
    if (Date.now() - last < sec * 1000) return true;
    await fetch(`${SB_URL}/rest/v1/app_config`, { method: "POST", headers: { ...sbHeaders(), Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ key: `rl_${key}`, value: new Date().toISOString(), updated_at: new Date().toISOString() }) });
    return false;
  } catch (e) { return false; }
}

// normalize a stored handle to a bare Twitch login (strip @, URL, trailing path, lowercase)
function cleanHandle(h) {
  return String(h || "").trim()
    .replace(/^@/, "")
    .replace(/^https?:\/\/(www\.)?twitch\.tv\//i, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
}

export default async () => {
  if (!SB_URL || !SB_KEY || !TW_ID || !TW_SECRET) {
    console.log("twitch-live-sync: missing env (need TWITCH_CLIENT_ID/SECRET + Supabase) — skipping");
    return new Response("skipped: missing env", { status: 200 });
  }
  if (await ranRecently("twitch-live-sync", 60)) return new Response("skipped: ran moments ago", { status: 200 });

  try {
  // 1. members who have set a Twitch handle
  const profs = await sbAllBy(sbGet, "profiles?twitch=not.is.null&select=id,twitch,live");   /* v6.11: paged by id, one row a member with a channel */
  const withHandle = profs.filter((p) => cleanHandle(p.twitch));
  if (!withHandle.length) return new Response("no twitch handles set", { status: 200 });

  // 2. mint an app access token (client-credentials). v4.06: the credentials go in the form body, never the URL. On
  //    Supabase a network failure's message carries the full request URL, and that message is stored and posted to the
  //    office as the run's lastError, which would have put the client secret in Discord.
  const tokRes = await fetch("https://id.twitch.tv/oauth2/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: TW_ID, client_secret: TW_SECRET, grant_type: "client_credentials" }),
  });
  if (!tokRes.ok) throw new Error(`twitch token -> ${tokRes.status} ${await tokRes.text()}`);
  const token = (await tokRes.json()).access_token;

  // 3. ask Twitch who's live (streams endpoint only returns CURRENTLY-live channels), 100 logins/call
  const live = new Set();
  const logins = [...new Set(withHandle.map((p) => cleanHandle(p.twitch)))];
  for (let i = 0; i < logins.length; i += 100) {
    const qs = logins.slice(i, i + 100).map((l) => `user_login=${encodeURIComponent(l)}`).join("&");
    const r = await fetch(`https://api.twitch.tv/helix/streams?${qs}`, { headers: { "Client-Id": TW_ID, Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`twitch streams -> ${r.status} ${await r.text()}`);
    (await r.json()).data.forEach((s) => live.add(String(s.user_login).toLowerCase()));
  }

  // 4. reconcile profiles.live (only write the ones that changed)
  let changed = 0;
  for (const p of withHandle) {
    const isLive = live.has(cleanHandle(p.twitch));
    if (Boolean(p.live) !== isLive) { await sbPatch(`profiles?id=eq.${p.id}`, { live: isLive }); changed++; }
  }
  const msg = `twitch-live-sync: ${logins.length} handles checked, ${live.size} live, ${changed} updated`;
  console.log(msg);
  /* v6.03: a result that did not save cannot say so in itself, and the page kept showing the last good run. The run
     answers 500 instead, which the job host records as a failed run (edge/serve-job.mjs, jobs/host-gate.mjs). */
  try {
    const saved = await fetch(`${SB_URL}/rest/v1/app_config`, { method: "POST", headers: { ...sbHeaders(), Prefer: "resolution=merge-duplicates" },
      /* v6.11: a clean run carries the last failure for six hours (lastFailure), so the watchdog still reads it */
      body: JSON.stringify({ key: "rl_twitch-live-sync_result", value: JSON.stringify(await withLastFailure(sbGet, "rl_twitch-live-sync_result", {
        at: new Date().toISOString(), ok: true, checked: logins.length, live: live.size
      })), updated_at: new Date().toISOString() }) });
    if (!saved.ok) throw new Error(`${saved.status} ${(await saved.text()).slice(0, 140)}`);
  } catch (e) {
    console.error("twitch-live-sync: the run result did not save:", String(e.message || e));
    return new Response(`${msg}, but the run result did not save`, { status: 500 });
  }
  return new Response(msg, { status: 200 });
  } catch (e) {
    console.error("twitch-live-sync error:", e && (e.message || e));
    try {
      const saved = await fetch(`${SB_URL}/rest/v1/app_config`, { method: "POST", headers: { ...sbHeaders(), Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify({ key: "rl_twitch-live-sync_result", value: JSON.stringify(await withLastFailure(sbGet, "rl_twitch-live-sync_result", {
          /* capped, with any query string cut off: an error message can quote the URL it failed on */
          at: new Date().toISOString(), ok: false, errCount: 1,
          lastError: String(e && (e.message || e)).replace(/\?[^\s)]*/g, "?...").slice(0, 300)
        })), updated_at: new Date().toISOString() }) });
      if (!saved.ok) throw new Error(`${saved.status}`);
    } catch (e2) {
      /* v6.03: the failure is on record nowhere, so the host must hear of it */
      console.error("twitch-live-sync: the failure result did not save either:", String(e2.message || e2));
      return new Response("error, and the run result did not save", { status: 500 });
    }
    return new Response("skipped: error", { status: 200 });
  }
};
