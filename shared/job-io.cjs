// v6.11: two things every scheduled job needs and each one used to do alone, or not at all. ONE definition for the
// five jobs (jobs/*.js) and the gateway bot (bot/dms.mjs):
//
//   1. sbAllBy: a whole read, walked in pages along one unique column. The API answers at most 1,000 rows however many
//      match and says nothing when it cuts a list short (v4.12, confirmed: limit=5000 still answers rows 0 to 999). The
//      site has read by key since v4.12 (CG.sbAll). The jobs did not: v6.03 made each job's sbGet throw at exactly 1,000
//      rows, which stops a job acting on part of a table, but it also means the job stops for good the day a table
//      reaches 1,000 (guild_members held 626 rows and contracts 580 on 2026-12-22, and both grow). With this walk that
//      guard is a backstop for a read nobody paged, not the day the sweep dies.
//
//   2. withLastFailure: the run result remembers its last failure. A job writes rl_<job>_result on every run (every 2
//      or 5 minutes) and the watchdog reads it every 15, so one failed run was overwritten by the next clean one before
//      anybody read it (audit 2026-12-22, automations-4: a weekly post lost to an unclear answer, reported clean five
//      minutes later). The failure now rides along as
//        lastFailure: { at: <ISO time>, errCount: <number>, lastError: <string, at most 300 characters> }
//      for six hours and is then dropped. `at` never moves while it is carried, so a reader can tell one failure from
//      the next. automation_watchdog() reads exactly these names: do not rename them here without it.
//
// CommonJS on purpose, like shared/discord-links.cjs: the ES-module jobs and the bot import it by name, because Node's
// lexer reads the `exports.x =` lines at the foot of this file. Keep them in that form. Every Edge bundle reads this
// file, so it is listed under each job's inputs in edge/jobs.json (the build refuses a bundle that reads an unlisted file).

const PAGE_ROWS = 1000;                       // the API's cap. A job's sbGet lets a page of exactly this size through (its limit=1000 test)
const MAX_PAGES = 500;                        // half a million rows: a walk that long is a bug, not a table
const FAILURE_KEEP_MS = 6 * 60 * 60 * 1000;   // how long a failure is carried
const FAILURE_TEXT_MAX = 300;

/* Every row `path` matches. `get` is the caller's own reader (its sbGet: its deadline, its retries, its error text), so
   this adds paging and nothing else. `key` is ONE unique column (a primary key), and the select must carry it: the walk
   orders by it and asks each page for the rows after the last one seen, so a row is never read twice or skipped while
   others are written. A key that is not unique would drop the rows that share a page's last value, so never pass one.
   `path` must not set order, limit or offset: the walk owns them. Throws what `get` throws. Rows come back in key order. */
async function sbAllBy(get, path, key, pageRows) {
  key = key || "id";
  const size = pageRows || PAGE_ROWS, what = String(path).split("?")[0];
  if (/[?&](order|limit|offset)=/.test(path)) throw new Error(`sbAllBy: the read of ${what} sets its own order, limit or offset, and the paged walk owns those`);
  /* checked on every call, so a select that leaves the key out fails the first time it runs and not at row 1,000 */
  const sel = /[?&]select=([^&]*)/.exec(path);
  if (sel && !sel[1].split(",").some((c) => c === key || c === "*")) throw new Error(`sbAllBy: the select of ${what} must carry ${key}, the column the pages walk`);
  const out = [];
  let after = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = await get(path + (path.includes("?") ? "&" : "?") + `order=${key}.asc&limit=${size}` +
      (after === null ? "" : `&${key}=gt.${encodeURIComponent(after)}`));
    if (!Array.isArray(rows)) throw new Error(`sbAllBy: the read of ${what} did not answer a list`);
    for (const r of rows) out.push(r);
    if (rows.length < size) return out;
    after = rows[rows.length - 1][key];
    if (after === undefined || after === null) throw new Error(`sbAllBy: a full page of ${what} carries no ${key}, so the next page has nowhere to start`);
  }
  throw new Error(`sbAllBy: the read of ${what} did not end after ${MAX_PAGES} pages`);
}

const failed = (r) => !!r && (r.ok === false || r.errCount > 0);
const asFailure = (r) => ({
  at: r.at,
  errCount: r.errCount > 0 ? Number(r.errCount) : 1,
  lastError: String(r.lastError || "the run failed and recorded no error text").slice(0, FAILURE_TEXT_MAX),
});

/* The lastFailure a result should carry, or null. `result` is this run's { at, ok, errCount, lastError }, `prev` the
   stored result it is about to replace (null when there is none). A failed run is its own last failure. A clean run
   carries the stored one while it is under six hours old. A stored result that failed and has no lastFailure (written
   by a build older than this field) counts as one, so the first clean run after a deploy does not erase it. */
function lastFailureOf(prev, result, nowMs) {
  if (failed(result)) return asFailure(result);
  const f = prev && prev.lastFailure ? prev.lastFailure : failed(prev) ? prev : null;
  if (!f) return null;
  const age = nowMs - Date.parse(f.at);
  return age >= 0 && age < FAILURE_KEEP_MS ? asFailure(f) : null;   // no readable time, or six hours old: dropped
}

/* `result` with its lastFailure set, carried or left out: what a job saves under `key` (rl_<job>_result). A clean run
   reads the stored result once to see what to carry. If that read fails, an earlier failure can no longer be carried,
   so the run itself is marked failed: a failure nobody can read must never turn into a clean record. A stored value
   that is not JSON holds no failure to carry and is replaced like a missing one. A failed run reads nothing (it is its
   own last failure), so a job that cannot reach the database is not asked to try again here. */
async function withLastFailure(get, key, result, nowMs) {
  let prev = null;
  if (!failed(result)) {
    let rows = null;
    try { rows = await get(`app_config?key=eq.${encodeURIComponent(key)}&select=value`); }
    catch (e) {
      result = { ...result, ok: false, errCount: 1,
        lastError: `the last run result could not be read, so an earlier failure may be lost: ${String((e && e.message) || e)}`.slice(0, 200) };
    }
    try { prev = rows && rows[0] && rows[0].value ? JSON.parse(rows[0].value) : null; } catch (e) { prev = null; }
  }
  const out = { ...result };
  delete out.lastFailure;
  const f = lastFailureOf(prev, result, nowMs == null ? Date.now() : nowMs);
  if (f) out.lastFailure = f;
  return out;
}

exports.PAGE_ROWS = PAGE_ROWS;
exports.FAILURE_KEEP_MS = FAILURE_KEEP_MS;
exports.sbAllBy = sbAllBy;
exports.lastFailureOf = lastFailureOf;
exports.withLastFailure = withLastFailure;
