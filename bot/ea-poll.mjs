// Chel Gaming gateway bot — the VM-side EA score poller.
//
// WHY THIS EXISTS: EA's Pro Clubs API sits behind Akamai, which answers Netlify's own address
// with a 403, and the residential proxy the Netlify poller (netlify/functions/ea-poll.js) fell
// back on has lapsed. This VM reaches proclubs.ea.com directly with plain global fetch
// (verified 2026-09-11: 200 on clubs/info), so it is now the PRIMARY lane for box scores. The
// Netlify poller stays deployed as the backstop; both lanes hand every match to the same
// /api/ingest-stats endpoint, which dedupes by ea_match_id, so whichever lane reaches EA first
// wins and the other's delivery is a no-op.
//
// Same gate as the Netlify poller, defined once in shared/game-window.cjs: EA is only asked while
// a fixture's game window (puck drop − 10 min … + 3 h, plus a 15-min fetching grace) contains
// now, and only for the clubs in those fixtures. Everything EA returns for those clubs is handed
// to the importer, which is the one place that files: it takes only a match between the two
// scheduled clubs that ended inside their fixture's window, archives the rest, and merges a
// disconnected game's replay into its first sitting (Rule 4.3) — which is why a fixture already
// filed by a first sitting stays in the poll set while its window is open. An idle cycle costs
// one cheap Supabase query and the heartbeat, nothing more. On game nights this polls about every
// two minutes (60-s cycles with a 90-s floor between EA calls) instead of Netlify's 5 min, which
// is the whole point of running it here.
//
// Ledgers (app_config), in the shapes the Automations panel and automation_watchdog read:
//   rl_ea-poll-vm       every cycle — "this lane is alive"
//   rl_ea-poll          after every real EA poll — the poller's shared last-run marker (the
//                       Netlify lane reads it as its 90-s debounce, so it yields while we poll)
//   rl_ea-poll_result   the per-run record, lane:'vm' (idle: at most once per 30 minutes)
//
// Dependency-free of discord.js so tools/ea-poll-vm.test.mjs can drive it with an injected
// fetch and clock. Also runnable one-shot on the VM:
//   set -a; . /etc/chel-bot.env; set +a; node /opt/chel-gaming/bot/ea-poll.mjs --once [--force]

import { pathToFileURL } from "node:url";
import { realpathSync } from "node:fs";
import { openFixtureFilter, fixtureForMatch, describeWindow, GAME_WINDOW_BEFORE_MS, GAME_WINDOW_AFTER_MS, POLL_GRACE_MS } from "../shared/game-window.cjs";
import { cleanArg } from "../shared/ea-relay.cjs";
import { seasonClubs } from "../shared/roles.mjs";

/* KEEP IN SYNC with EA_HEADERS in netlify/functions/ea-poll.js (and eaFetch in ingest-stats.js /
   pickup-import.js). EA blocks by CLIENT FINGERPRINT, not by address: this exact browser-shaped
   header set is what gets served where curl is refused. No title-pinned referer, so nothing here
   needs touching when a new NHL ships. tools/ea-poll-vm.test.mjs asserts the UA still matches. */
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
export const EA_HEADERS = Object.freeze({
  "User-Agent": UA, "Accept": "application/json, text/plain, */*", "Accept-Language": "en-US,en;q=0.9",
  "Referer": "https://www.ea.com/", "Origin": "https://www.ea.com",
  "sec-ch-ua": '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
  "sec-ch-ua-mobile": "?0", "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-dest": "empty", "sec-fetch-mode": "cors", "sec-fetch-site": "same-site",
});

/* v4.34: the one place an EA Pro Clubs URL is built on this server: the score poller's club matches and the site
   lookup lane (ea-lookup.mjs) both use it. The argument must pass cleanArg (shared/ea-relay.cjs, the one definition
   the Netlify side checks too): a club name of plain characters or an EA club id, so a request row can never steer
   the server to another EA path or put attack-shaped text on the wire (v4.35). Throws cleanArg's plain sentence. */
export function eaUrl(kind, arg, platform = "common-gen5") {
  const a = cleanArg(kind, arg);
  const plat = String(platform).replace(/[^a-z0-9-]/gi, "") || "common-gen5";
  if (kind === "search") return `https://proclubs.ea.com/api/nhl/clubs/search?platform=${plat}&clubName=${encodeURIComponent(a)}`;
  return `https://proclubs.ea.com/api/nhl/clubs/matches?matchType=club_private&platform=${plat}&clubIds=${a}`;
}

export function createEaPoller(env, opts = {}) {
  const { SB_URL, SB_KEY } = env || {};
  /* The ingest hand-off's secret: the dedicated INGEST_KEY when the VM has one, else the service
     key (ingest-stats accepts either, timing-safe). A scoped secret is the better thing to put on
     the wire every two minutes — the service key opens the whole database, INGEST_KEY opens one
     endpoint. process.env is the fallback so every embedder (the systemd service, the one-shot,
     an older checkout mid-deploy) honors /etc/chel-bot.env without having to know the key. */
  const INGEST_KEY = (env && env.INGEST_KEY) || process.env.INGEST_KEY || null;
  /* resolved per call, not captured, so a caller may stub globalThis.fetch after import (the
     tests inject opts.fetch) */
  const F = (...a) => (opts.fetch || globalThis.fetch)(...a);
  const now = opts.now || Date.now;
  const site = String(opts.site || "https://chelgamingleague.com").replace(/\/+$/, "");
  const log = opts.log || console.log;
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const platform = opts.platform || "common-gen5";

  const CYCLE_MS = opts.cycleMs ?? 60_000;                 // how often a cycle runs
  const MIN_GAP_MS = opts.minPollGapMs ?? 90_000;          // floor between two EA polls
  const IDLE_STAMP_MS = opts.idleStampMs ?? 30 * 60_000;   // "no fixture in its game window" result, at most this often
  const BACKOFF_MS = opts.backoffMs ?? 5 * 60_000;         // after any 403: no EA call for this long
  const CLUB_GAP_MS = opts.clubGapMs ?? 300;               // pause between clubs
  const EA_TIMEOUT_MS = opts.eaTimeoutMs ?? 8000;
  /* Netlify's synchronous function limit is 60 s, and the importer is sequential (a worst-case
     slot of several new games with a lag-out merge runs well past the old 30 s). The abort here
     is the binding limit on the whole import, so it is aligned with the platform's; and because
     an aborted POST may still have COMPLETED server-side, an abort is "result unknown", never a
     failure (see the hand-off below). */
  const INGEST_TIMEOUT_MS = opts.ingestTimeoutMs ?? 60_000;

  /* the host process's view of this lane (returned to whoever embeds the poller). ingestUnknown
     counts hand-offs that timed out client-side — outcome unknown, re-checked by the next
     cycle's resend. */
  const sum = { live: true, polls: 0, matches: 0, ingested: 0, ingestUnknown: 0, lastPollAt: null, lastError: null, backoffUntil: null };
  let lastIdleStampAt = -Infinity, lastPollAt = -Infinity, backoffUntil = 0;
  const iso = (t) => new Date(t == null ? now() : t).toISOString();

  /* ---- Supabase REST, service role ---- */
  const sbHead = () => ({ apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" });
  async function sbGet(path) {
    const r = await F(`${SB_URL}/rest/v1/${path}`, { headers: sbHead() });
    if (!r.ok) throw new Error(`GET ${path.split("?")[0]} -> ${r.status} ${(await r.text().catch(() => "")).slice(0, 120)}`);
    return r.json();
  }
  async function cfgSet(key, value) {
    const r = await F(`${SB_URL}/rest/v1/app_config`, { method: "POST",
      headers: { ...sbHead(), Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({ key, value, updated_at: iso() }) });
    if (!r.ok) throw new Error(`POST app_config ${key} -> ${r.status} ${(await r.text().catch(() => "")).slice(0, 120)}`);
  }
  const record = (obj) => cfgSet("rl_ea-poll_result", JSON.stringify({ at: iso(), lane: "vm", ...obj }));

  /* ---- one pass over the linked clubs. Per-club try/catch: one club failing never costs the
     others their box scores. Matches are deduped by matchId because both clubs of a league game
     report the same match. ---- */
  async function pollClubs(clubs) {
    const byId = new Map();
    const clubErrors = [];      // STRING channel: [0] becomes lastError and lands in the chip tooltip
    let blocked = false, incomplete = 0;
    for (let i = 0; i < clubs.length; i++) {
      const c = clubs[i];
      if (i) await sleep(CLUB_GAP_MS);
      try {
        const url = eaUrl("matches", c, platform);
        const r = await F(url, { headers: EA_HEADERS, signal: AbortSignal.timeout(EA_TIMEOUT_MS) });
        if (!r.ok) {
          /* three distinct failure classes, so the Automations chip says what actually broke:
             a stale club id (title rollover reset it), an Akamai block, or a transient EA error.
             None of them may ever read as "0 new games". Same wording as the Netlify lane. */
          const body = await r.text().catch(() => "");
          const akamai = r.status === 403 || /Access Denied|edgesuite/i.test(body);
          /* v6.13 (two-way rules check, mirror-record-12): the EA club link lives in the Control Center (Clubs) alone.
             Team HQ lost its Club game stats desk in v4.49 (clubs never file box scores), so the pointer named a page
             that is gone */
          const msg = /CLUBS_ERR_INVALID_CLUB_ID/i.test(body)
            ? `club ${c}: EA says this club id no longer exists. An NHL title rollover resets every club id. Re-link the club's EA id in the Control Center (Clubs).`
            : akamai
              ? `club ${c}: EA blocked the request (Akamai 403) — no EA calls for the next ${Math.round(BACKOFF_MS / 60000)} min`
              : `club ${c}: EA ${r.status} (transient?)`;
          if (akamai) blocked = true;
          clubErrors.push(msg); log("ea-poll: " + msg);
        } else {
          const data = await r.json();
          /* EA also returns half-formed records with a single club (an opponent that never
             registered, an abandoned lobby). They can never be a league game, and ingest counts
             them as errors — so they are dropped here and only counted. */
          if (Array.isArray(data)) for (const m of data) {
            if (!m || m.matchId == null) continue;
            if (!m.clubs || Object.keys(m.clubs).length < 2) { incomplete++; continue; }
            byId.set(String(m.matchId), m);
          }
        }
      } catch (e) {
        const msg = `club ${c}: ${String((e && e.message) || e)}`;
        clubErrors.push(msg); log("ea-poll: " + msg);
      }
    }
    return { matches: [...byId.values()], clubErrors, blocked, incomplete };
  }

  /* ---- one cycle. Throws only on infrastructure failure (Supabase unreachable); every EA and
     ingest outcome is captured in the result record instead. ---- */
  async function runOnce({ force = false } = {}) {
    const t0 = now();
    /* refreshed every cycle, not only after a poll: a backoff that expired during a quiet stretch
       (nothing due, so no poll ever re-evaluated it) must not keep advertising itself in the
       heartbeat as if EA were still blocked */
    if (lastPollAt === -Infinity) {
      /* first cycle of THIS process: honor the poll floor and any 403 backoff a previous process
         (a restart, a one-shot) left in the ledgers, so a crash loop can never hammer EA */
      try {
        const rows = await sbGet("app_config?key=in.(rl_ea-poll,rl_ea-poll_backoff)&select=key,value");
        for (const r of rows || []) {
          const t = Date.parse(r && r.value);
          if (!Number.isFinite(t)) continue;
          if (r.key === "rl_ea-poll") lastPollAt = t;
          if (r.key === "rl_ea-poll_backoff" && t > t0) backoffUntil = t;
        }
      } catch (e) { log("ea-poll: could not read the ledgers, starting unseeded — " + String((e && e.message) || e)); }
      if (lastPollAt === -Infinity) lastPollAt = 0;
    }
    sum.backoffUntil = t0 < backoffUntil ? iso(backoffUntil) : null;
    await cfgSet("rl_ea-poll-vm", iso(t0));                       // (1) alive
    try {
      /* (2) DUE GATE — the fixtures (scheduled OR already filed final; a forfeit-ruled or voided
         one too, because the office still wants what was played archived) whose game window —
         plus the fetching grace — contains now. Same definition as the Netlify lane and the
         importer (shared/game-window.cjs), and the importer alone decides what files. A fixture a
         first sitting has already filed stays in the set: its Rule 4.3 replay still has to be
         collected and merged. No window open means no EA call at all: an EA hiccup on a night
         with no fixture must never read as a failing import. */
      const fixtures = await sbGet(`games?status=in.(scheduled,final)&${openFixtureFilter(t0, GAME_WINDOW_BEFORE_MS, GAME_WINDOW_AFTER_MS + POLL_GRACE_MS)}&select=id,home_team_id,away_team_id,scheduled_at,status,ea_match_id`);
      const open = Array.isArray(fixtures) ? fixtures.filter((g) => g && g.home_team_id && g.away_team_id && g.scheduled_at) : [];
      const fixtureDue = open.length > 0;
      if (!fixtureDue && !force) {
        /* the idle record is what keeps the chip honest ("nothing to do" rather than a stale
           success), but once per cycle would be 1,440 identical upserts a day */
        if (t0 - lastIdleStampAt >= IDLE_STAMP_MS) {
          await record({ ok: true, skipped: "no fixture in its game window" });
          lastIdleStampAt = t0;
        }
        return { skipped: "no fixture in its game window" };
      }
      if (t0 < backoffUntil) return { skipped: "EA backoff after a 403", backoffUntil: iso(backoffUntil) };
      if (t0 - lastPollAt < MIN_GAP_MS) return { skipped: "polled moments ago", nextPollAt: iso(lastPollAt + MIN_GAP_MS) };

      /* (3) poll — ONLY the clubs playing in a fixture whose window is open. With none open (a
         forced one-shot) every linked club is asked, purely as a diagnostic. */
      const teamIds = [...new Set(open.flatMap((g) => [g.home_team_id, g.away_team_id]))];
      const teamQ = teamIds.length
        ? `teams?id=in.(${teamIds.map(encodeURIComponent).join(",")})&ea_club_id=not.is.null&select=id,ea_club_id`
        : "teams?ea_club_id=not.is.null&select=id,ea_club_id";
      let rows = await sbGet(teamQ);
      /* v5.11: the forced diagnostic asks the clubs of the season in play only (shared/roles.mjs seasonClubs), never a
         retired club's EA club; a fixture's two clubs are that season's by construction */
      if (!teamIds.length) rows = seasonClubs(rows, await sbGet("rpc/season_club_ids"));
      const teamByClub = {};
      for (const t of rows || []) if (t && t.ea_club_id != null && t.ea_club_id !== "") teamByClub[String(t.ea_club_id)] = t.id;
      const clubs = Object.keys(teamByClub);
      if (!clubs.length) {
        /* NOT ok. Without a linked club no box score can ever import — this is the one skip that
           must show red rather than pass quietly (but written at the idle cadence, not once a
           minute for the length of the outage). */
        const lastError = fixtureDue
          ? `None of the ${teamIds.length} clubs in tonight's open fixtures has an EA club linked — their box scores cannot import. Link each club's EA id in Control Center → Clubs.`
          : "No club has an ea_club_id — the EA import cannot run. Link each club's EA id in Control Center → Clubs.";
        sum.lastError = lastError;
        if (t0 - lastIdleStampAt >= IDLE_STAMP_MS) {
          await record({ ok: false, polled: 0, matches: 0, errCount: 1, lastError, linkedClubs: 0 });
          lastIdleStampAt = t0;
        }
        return { skipped: "no linked EA club among the open fixtures", ok: false, lastError };
      }
      const unlinked = teamIds.filter((id) => !rows.some((t) => t && t.id === id));

      lastPollAt = t0; sum.polls++; sum.lastPollAt = iso(t0);
      const polled = await pollClubs(clubs);
      const { clubErrors, blocked, incomplete } = polled;
      /* (4) everything EA returned for these clubs goes to the importer — it is the one place that
         files, and it needs the whole picture: the archive it keeps (every payload replayable by
         a commissioner) and the Rule 4.3 merge (which asks whether a club played anyone else
         between two sittings) both break if the poller pre-trims. `offWindow` is the count the
         importer is expected to refuse: matches that are not between the two clubs of a fixture
         in window, or that ended outside it (a scrimmage before the slot, a rematch after). */
      const matches = polled.matches;
      let offWindow = 0;
      for (const m of matches) {
        const cl = Object.keys(m.clubs || {});
        const a = teamByClub[String(cl[0])], b = teamByClub[String(cl[1])];
        if (!(a && b && fixtureForMatch(open, a, b, (+m.timestamp || 0) * 1000))) offWindow++;
      }
      if (blocked) {
        backoffUntil = now() + BACKOFF_MS;
        log(`ea-poll: EA answered 403 — backing off, no EA calls until ${iso(backoffUntil)}`);
        /* persisted so a restarted process (or a one-shot) inherits it — see the first-cycle seed */
        try { await cfgSet("rl_ea-poll_backoff", iso(backoffUntil)); } catch (e) { log("ea-poll: could not persist the backoff — " + String((e && e.message) || e)); }
      }
      sum.backoffUntil = backoffUntil > now() ? iso(backoffUntil) : null;
      sum.matches += matches.length;

      let ir = null, out = {}, ingestFail = null, ingestUnknown = 0;
      if (matches.length) {
        try {
          /* redirect:"error" — this request carries a secret, and fetch keeps custom headers
             across a cross-origin redirect; a redirect must fail loud, never be followed */
          ir = await F(`${site}/api/ingest-stats`, { method: "POST", redirect: "error",
            headers: { "Content-Type": "application/json", "x-ingest-key": INGEST_KEY || SB_KEY },
            body: JSON.stringify({ matches }), signal: AbortSignal.timeout(INGEST_TIMEOUT_MS) });
          out = await ir.json().catch(() => ({}));
          if (!out || typeof out !== "object") out = {};
        } catch (e) {
          /* A client-side abort says nothing about the import: the function may have finished
             filing every game a moment after we hung up (Netlify's own limit is the same 60 s).
             So it is not a failure and must not paint the lane red — it is an UNKNOWN, counted
             on its own, and the next cycle resends the same matches; the importer dedupes on
             games.ea_match_id, so a resend of a completed import is a no-op. A real transport
             error (a reset, a refused connection) is still a failure. */
          if (e && (e.name === "TimeoutError" || e.name === "AbortError")) {
            ingestUnknown = 1;
            log(`ea-poll: ingest did not answer within ${Math.round(INGEST_TIMEOUT_MS / 1000)} s — result unknown, the next cycle re-sends`);
          } else ingestFail = `ingest: ${String((e && e.message) || e)}`;
        }
      }
      const ingestErrs = Array.isArray(out.errors) ? out.errors : [];
      /* Warnings are things the officials must rule on (a resumed game that ended level), not
         transport failures. They must NOT turn the run red or the watchdog would page for a poll
         that worked, and the real signal would drown. They ride on the record and in the log. */
      const ingestWarns = Array.isArray(out.warnings) ? out.warnings : [];
      const ingestStatus = ir ? ir.status : null;
      const ingestOk = !matches.length || ingestUnknown === 1 || (ingestStatus === 200 && ingestErrs.length === 0);
      const ok = clubErrors.length === 0 && ingestOk;
      const firstIngestErr = ingestErrs[0] && (ingestErrs[0].error || ingestErrs[0].reason || JSON.stringify(ingestErrs[0]));
      const lastError = clubErrors[0] || ingestFail || firstIngestErr
        || (matches.length && !ingestUnknown && ingestStatus !== 200 ? `ingest HTTP ${ingestStatus}` : null) || null;
      const res = {
        ok, polled: clubs.length, matches: matches.length,
        errCount: clubErrors.length + ingestErrs.length + (ingestFail ? 1 : 0), lastError,
        ingest: ingestStatus,
        ingested: Array.isArray(out.ingested) ? out.ingested.length : 0,
        unmatched: Array.isArray(out.unmatched) ? out.unmatched.length : 0,
        skipped: Array.isArray(out.skipped) ? out.skipped.length : 0,
        errors: ingestErrs.length,
        ...(ingestWarns.length ? { warnings: ingestWarns.length,
          ingestWarning: ingestWarns[0].warning || ingestWarns[0].error || null } : {}),
        ingestUnknown,
        incomplete, offWindow, fixturesOpen: open.length,
        ...(unlinked.length ? { unlinkedInFixtures: unlinked.length,
          warning: `${unlinked.length} club${unlinked.length === 1 ? "" : "s"} in tonight's fixtures ${unlinked.length === 1 ? "has" : "have"} no EA club linked. Their games cannot import until they are linked in the Control Center (Clubs)` } : {}),   /* v6.13: was "in Team HQ" */
      };
      sum.ingested += res.ingested;
      sum.ingestUnknown += ingestUnknown;
      sum.lastError = lastError;
      await cfgSet("rl_ea-poll", iso());
      await record(res);
      log(`ea-poll: ${open.length} fixture${open.length === 1 ? "" : "s"} in window, polled ${clubs.length} club${clubs.length === 1 ? "" : "s"}, ${matches.length} match${matches.length === 1 ? "" : "es"}` +
        (offWindow ? ` (${offWindow} outside any fixture's window — the importer will refuse them)` : "") +
        (matches.length ? (ingestUnknown ? ", ingest timed out (result unknown, re-sent next cycle)" : `, ingest ${ingestStatus} (ingested ${res.ingested}, unmatched ${res.unmatched}, skipped ${res.skipped}, errors ${res.errors})`) : "") +
        (clubErrors.length ? `, ${clubErrors.length} club error${clubErrors.length === 1 ? "" : "s"}` : "") +
        (ingestWarns.length ? `, ${ingestWarns.length} for the officials: ${ingestWarns.map((w) => w.warning || w.error).join("; ")}` : ""));
      return { at: iso(), lane: "vm", ...res, clubErrors, fixtureDue };
    } catch (e) {
      const msg = String((e && e.message) || e);
      sum.lastError = msg;
      try { await record({ ok: false, errCount: 1, lastError: msg }); } catch {}
      throw e;
    }
  }

  /* ---- the loop. A cycle that throws is logged and the next one runs on schedule; a slow cycle
     never overlaps the next. The interval is unref'd so it can never be what keeps a process
     alive on its own. ---- */
  let timer = null, running = null;
  function tick() {
    if (!running) {
      running = runOnce()
        .catch((e) => log("ea-poll: cycle failed — " + String((e && e.message) || e)))
        .finally(() => { running = null; });
    }
    return running;
  }
  function start() {
    if (timer) return;
    sum.live = true;
    timer = setInterval(tick, CYCLE_MS);
    if (timer && typeof timer.unref === "function") timer.unref();
    tick();
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    sum.live = false;
  }

  /* v4.34: the site lookup lane in the same process (ea-lookup.mjs) reads this. Box scores come first: while EA is
     refusing the poller, no lookup is sent. The reverse never holds (v4.35): a lookup's 403 pauses only the lane, since
     it may be Akamai refusing that one request rather than the address; if the address is blocked, this poller's own
     next call draws its own 403 and backs off by itself. */
  const blockedUntil = () => (backoffUntil > now() ? backoffUntil : 0);

  return { start, stop, runOnce, tick, sum, blockedUntil };
}

/* ---- one-shot CLI, for the VM: prints the cycle's result as JSON on stdout, logs on stderr.
   Exit 0 when the cycle ran (even one that recorded ok:false — that is a result, not a crash);
   exit 1 when it threw (Supabase unreachable, missing env). ---- */
const isMain = (() => {
  try { return !!process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href; }
  catch { return false; }
})();
if (isMain) {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`usage: node bot/ea-poll.mjs --once [--force]\n  --once   run one poll cycle and exit (the only mode; the loop lives in ea-poll-service.mjs)\n  --force  ask EA even when no fixture's game window (${describeWindow()}) is open — a diagnostic: with no open fixture nothing found can be filed\nenv: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, optional INGEST_KEY (the scoped secret for the ingest hand-off; the service key is used without it) — source /etc/chel-bot.env`);
    process.exit(0);
  }
  const force = args.includes("--force");
  /* --once is accepted for readability; one cycle is the only mode here */
  const env = { SB_URL: process.env.SUPABASE_URL, SB_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY, INGEST_KEY: process.env.INGEST_KEY };
  if (!env.SB_URL || !env.SB_KEY) {
    console.error("ea-poll: missing env — need SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (set -a; . /etc/chel-bot.env; set +a)");
    process.exit(1);
  }
  createEaPoller(env, { log: (...a) => console.error(...a) }).runOnce({ force })
    .then((r) => { console.log(JSON.stringify(r, null, 2)); process.exit(0); })
    .catch((e) => { console.error("ea-poll:", String((e && e.stack) || e)); process.exit(1); });
}
