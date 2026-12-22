// The importer's batch path (netlify/functions/ingest-stats.js, the poller's POST): what it
// writes, in what order, and how little it asks. Run: node tools/ingest-batch.test.mjs
//
// What must never break: the EA payload is archived BEFORE any game row is touched (a killed
// invocation can leave a half-filed game, never a filed game whose payload is gone when EA's
// short history rolls over); a match already filed costs the batch nothing further; a box score
// another writer filed a moment earlier is left standing rather than clobbered or failed; and a
// roster resolves to profiles with one query per lookup step, not one per player.
// The real importer runs here against a stubbed Supabase; nothing touches the network.
process.env.SUPABASE_URL = "https://sb.invalid"; process.env.SUPABASE_SERVICE_ROLE_KEY = "svc"; process.env.INGEST_KEY = "ingest";
const { handler, _internals: I } = await import("../netlify/functions/ingest-stats.js");

let ok = true;
const A = (l, p, x) => { if (!p) ok = false; console.log(`${p ? "ok  " : "FAIL"} ${l}${x ? "  — " + x : ""}`); };
const ms = (s) => Date.parse(s);
const MIN = 60_000;

/* ---- the stubbed world ---- */
const TEAMS = [{ id: "tA", ea_club_id: 111 }, { id: "tB", ea_club_id: 222 }];
const PUCK = "2026-10-21T21:00:00-04:00";
const G900 = { id: "g900", season_id: "s1", home_team_id: "tA", away_team_id: "tB", scheduled_at: PUCK };
const fx = (over) => ({ ...G900, ea_match_id: null, ...over });   // a fresh copy: the stub marks a fixture claimed when it is filed
const at = (minsAfter) => new Date(ms(PUCK) + minsAfter * MIN).toISOString();
const world = {
  open: [],          // open fixtures
  finals: [],        // final fixtures (each {…, ea_match_id})
  filed: {},         // ea_match_id -> game id, what games.ea_match_id already says
  archived: {},      // ea_match_id -> {status, game_id}, archive rows WITH a payload
  logs: [],          // ea_ingest_log rows for the resume check (payloads)
  prior: {},         // ea_player_id -> profile_id, prior links in game_stats
  profiles: [],      // [{id, gamertag}]
  statPostStatus: 204,
  cfg: [],           // app_config rows (the staff webhook, when a test wants one)
  forfeits: [],      // what the abandoned-game sweep ruled
  subs: [],          // v4.37: game_club_substitutions rows (Rule 4.6), empty unless a case records one
  toStaff: [],       // what tellStaff posted
};
const calls = [];                 // every fetch, in order: {m, u, body}
const J = (b, c) => new Response(JSON.stringify(b), { status: c || 200, headers: { "content-type": "application/json" } });
const NIL = () => new Response(null, { status: 204 });
const pairOf = (u) => { const m = u.match(/home_team_id\.eq\.([^,)]+),away_team_id\.eq\.([^,)]+)/); return m ? [m[1], m[2]] : null; };
const inList = (u) => decodeURIComponent(u.match(/in\.\(([^)]+)\)/)[1]).split(",");
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url), m = opts.method || "GET";
  calls.push({ m, u, body: opts.body ? JSON.parse(opts.body) : null, prefer: (opts.headers || {}).Prefer || null });
  if (u.includes("proclubs.ea.com")) throw new Error("the importer must never call EA in this test");
  if (u.includes("/rest/v1/games?ea_match_id=in.")) return J(inList(u).filter((id) => world.filed[id]).map((id) => ({ id: world.filed[id], ea_match_id: id })));
  if (u.includes("/rest/v1/ea_ingest_log?ea_match_id=in.") && u.includes("payload=not.is.null"))
    return J(inList(u).filter((id) => world.archived[id]).map((id) => ({ ea_match_id: id, ...world.archived[id] })));
  const pairRows = (rows) => { const p = pairOf(u); return rows.filter((g) => p && ((g.home_team_id === p[0] && g.away_team_id === p[1]) || (g.home_team_id === p[1] && g.away_team_id === p[0]))); };
  /* two different callers land here: the abandoned-game sweep (per team) and the resume-candidate
     query (per pair). Both asked for status=in.(final,scheduled): the candidate query since v3.18,
     because a first sitting short of regulation is HELD and leaves the game scheduled, and the sweep
     since v3.53, because a held game is exactly the unfinished game Rule 4.3.9 rules on. v4.50: both
     ask for HELD games only (status=eq.scheduled): a final short of sixty minutes was filed by hand
     (Rule 4.3.3) and is never resumed or ruled abandoned. The mock answers whatever the URL asks. */
  const stQ = (u.match(/status=(eq\.final|eq\.scheduled|in\.\(final,scheduled\))&ea_match_id=not\.is\.null/) || [])[1]
    || (u.includes("status=eq.final") ? "eq.final" : null);
  if (u.includes("/rest/v1/games?") && stQ) {
    const wantF = stQ !== "eq.scheduled", wantH = stQ !== "eq.final";
    /* the abandoned-game sweep asks per TEAM: or=(home_team_id.eq.T,away_team_id.eq.T) */
    const one = u.match(/home_team_id\.eq\.([^,)]+),away_team_id\.eq\.([^,)]+)/);
    if (one && one[1] === one[2]) {
      const t = one[1];
      const mine = (g) => g.home_team_id === t || g.away_team_id === t;
      const fin = wantF ? world.finals.filter(mine).map((g) => ({ status: "final", voided: false, forfeit_team_id: null, ...g })) : [];
      return J(fin.concat(wantH ? (world.held || []).filter(mine).map((g) => ({ voided: false, forfeit_team_id: null, home_score: null, away_score: null, ...g, status: "scheduled" })) : []));
    }
    const fin = wantF ? pairRows(world.finals).map((g) => ({ ...g, status: "final" })) : [];
    return J(fin.concat(wantH ? pairRows(world.held || []).map((g) => ({ ...g, status: "scheduled" })) : []));
  }
  if (u.includes("/rest/v1/games?") && u.includes("scheduled_at=gte.")) {
    const open = pairRows(world.open).map((g) => ({ status: "scheduled", ea_match_id: null, voided: false, forfeit_team_id: null, ...g }));
    const fin = pairRows(world.finals).map((g) => ({ status: "final", voided: false, forfeit_team_id: null, ...g }));
    return J(open.concat(fin));
  }
  if (u.includes("/rest/v1/games?id=eq.") && m === "PATCH") {
    /* a filed fixture leaves the open set, as games.ea_match_id does in the real schedule */
    const id = u.match(/id=eq\.([^&]+)/)[1], b = JSON.parse(opts.body);
    for (const g of world.open) if (g.id === id && b.ea_match_id) g.ea_match_id = b.ea_match_id;
    return NIL();
  }
  /* v3.53: a game past sixty minutes by more than a goal rings the statistics department's bell */
  if (u.includes("/rest/v1/rpc/notify_department")) { (world.bells = world.bells || []).push(JSON.parse(opts.body)); return J(null); }
  if (u.includes("/rest/v1/rpc/forfeit_abandoned_game")) {
    const b = JSON.parse(opts.body); world.forfeits.push(b);
    return J({ ok: true, winner: "w", kept_result: true, score: "2-1" });
  }
  if (u.includes("/rest/v1/teams?ea_club_id=not.is.null")) return J(TEAMS.map((t) => ({ ...t, code: t.id })));
  /* v3.20 Rule 4.6: the substitution table is empty unless a case records one (v4.37), so every other case behaves
     exactly as before. Read by club (the importer's pin) and by game (the resume, the restart and the sweep, by side). */
  if (u.includes("/rest/v1/game_club_substitutions?")) {
    const d = decodeURIComponent(u), g = (d.match(/game_id=eq\.([^&]+)/) || [])[1], ein = (d.match(/ea_club_id=in\.\(([^)]*)\)/) || [])[1];
    return J((world.subs || []).filter((x) => (!g || x.game_id === g) && (!ein || ein.split(",").includes(String(x.ea_club_id)))));
  }
  /* the pin's window check reads the recorded games by id */
  if (u.includes("/rest/v1/games?id=in.")) { const ids = inList(u); return J(world.open.concat(world.finals, world.held || []).filter((g) => ids.includes(g.id))); }
  if (u.includes("/rest/v1/teams?ea_club_id=in.")) { const ids = inList(u); return J(TEAMS.filter((t) => ids.includes(String(t.ea_club_id)))); }
  if (u.includes("/rest/v1/teams?id=in.")) { const ids = inList(u); return J(TEAMS.filter((t) => ids.includes(t.id)).map((t) => ({ ...t, name: t.id, code: t.id }))); }
  if (u.includes("/rest/v1/ea_ingest_log?or=")) return J(world.logs);
  if (u.includes("/rest/v1/ea_ingest_log") && m === "POST") return NIL();
  /* v3.08 — the status touch is a PATCH that asks for the row back: an UPDATE matching nothing
     returns 200 and an empty array with no error, so the representation is what proves it landed.
     Returning 204 here would model a reply the importer must read as "no such row". */
  if (u.includes("/rest/v1/ea_ingest_log") && m === "PATCH") {
    const id = decodeURIComponent((u.match(/ea_match_id=eq\.([^&]+)/) || [])[1] || "");
    return J([{ ea_match_id: id, ...JSON.parse(opts.body) }]);
  }
  /* Rule 6.3 withdrawals: none in this suite, but the importer asks once per game */
  if (u.includes("/rest/v1/stat_credit_withdrawals?")) return J([]);
  if (u.includes("/rest/v1/game_stats?ea_player_id=in.")) return J(inList(u).filter((id) => world.prior[id]).map((id) => ({ ea_player_id: id, profile_id: world.prior[id] })));
  if (u.includes("/rest/v1/game_stats") && m === "DELETE") return NIL();
  if (u.includes("/rest/v1/game_stats") && m === "POST") {
    if (world.statPostStatus === 409) return J({ code: "23505", message: "duplicate key value violates unique constraint \"game_stats_one_row_per_player\"" }, 409);
    return NIL();
  }
  if (u.includes("/rest/v1/profiles?or=(")) {
    /* the roster-wide ILIKE list: gamertag.ilike.<escaped name>, exact, case-insensitive */
    const pats = decodeURIComponent(u.match(/or=\(([^)]*)\)/)[1]).split(",").map((s) => s.replace(/^gamertag\.ilike\./, "").replace(/\\([\\%_])/g, "$1").toLowerCase());
    return J(world.profiles.filter((p) => pats.includes(String(p.gamertag).toLowerCase())));
  }
  if (u.includes("/rest/v1/profiles?")) return J([]);
  if (u.includes("/rest/v1/season_registrations?")) return J([]);
  /* v5.57 (third review of v5.57): the game's recaps (postGameRecaps) as a list, so a linked roster's recaps are read, sent,
     corrected and withdrawn here as on the league. The stand-in answered only DELETE and POST: every recap read failed,
     and no run here ever sent one. world.notifFail names a method the league refuses (a recap failure's warning and bell) */
  if (u.includes("/rest/v1/notifications")) {
    const L = (world.notifs = world.notifs || []);
    if (world.notifFail === m) return J({ code: "XX000", message: "the league refused it" }, 500);
    const q = new URL(u).searchParams;
    if (m === "GET") return J(L.filter((n) => n.type === q.get("type").replace(/^eq\./, "") && n.link_param === q.get("link_param").replace(/^eq\./, "")));
    if (m === "POST") { [].concat(JSON.parse(opts.body)).forEach((r) => L.push({ id: "n" + (L.length + 1) + "-" + r.profile_id, read: false, hidden_at: null, ...r })); return NIL(); }
    if (m === "PATCH") { const id = q.get("id").replace(/^eq\./, ""), b = JSON.parse(opts.body); L.forEach((n) => { if (n.id === id) Object.assign(n, b); }); return NIL(); }
    if (m === "DELETE") { const ids = q.get("id").replace(/^in\.\(|\)$/g, "").split(","); world.notifs = L.filter((n) => !ids.includes(n.id)); return NIL(); }
  }
  if (u.includes("/rest/v1/app_config")) return J(world.cfg || []);
  if (u.includes("/rest/v1/rpc/notify_staff_ch")) { world.toStaff.push(JSON.parse(opts.body).p_content); return NIL(); }
  /* v5.07 (ruling R10): the importer credits a line only with club evidence; this world's members played for their club */
  if (u.includes("/rest/v1/rpc/_club_evidence")) return J([{ how: "roster", pos: null, squad: null }]);
  throw new Error("unexpected fetch " + m + " " + u);
};
const reset = () => {
  calls.length = 0;
  world.open = []; world.finals = []; world.held = []; world.filed = {}; world.archived = {}; world.logs = []; world.prior = {}; world.profiles = []; world.statPostStatus = 204; world.cfg = []; world.toStaff = []; world.forfeits = []; world.bells = []; world.subs = []; world.notifs = []; world.notifFail = null;
};
/* an EA match between two clubs that ENDED at `end` and ran `toi` seconds of game clock, with the
   given rosters ({eaPlayerId: name}) on each side */
const ea = (id, end, home, away, toi = 3600, scores = [3, 2], rosterH = { p1: "HomeGuy" }, rosterA = { p2: "AwayGuy" }) => ({
  matchId: id, timestamp: Math.floor(ms(end) / 1000),
  clubs: { [home]: { score: scores[0], details: { name: "H" } }, [away]: { score: scores[1], details: { name: "A" } } },
  /* v3.06: each club's goals sit on its players, because that is where the importer reads the
     score from now. A club `score` that none of its players scored is a payload EA does not
     produce (all eleven clean games of the first game night agreed exactly); the goals go to the
     first player of each club so the roster SIZE, which other assertions count, is unchanged. */
  players: {
    [home]: Object.fromEntries(Object.entries(rosterH).map(([pid, nm], i) => [pid, { playername: nm, position: "center", skgoals: String(i === 0 ? scores[0] : 0), toiseconds: String(toi) }])),
    [away]: Object.fromEntries(Object.entries(rosterA).map(([pid, nm], i) => [pid, { playername: nm, position: "goalie", skgoals: String(i === 0 ? scores[1] : 0), glsaves: "5", glshots: "8", glga: "3", toiseconds: String(toi) }])),
  },
});
const post = async (matches) => JSON.parse((await handler({ httpMethod: "POST", headers: { "x-ingest-key": "ingest" }, body: JSON.stringify({ matches }) })).body);
const of = (pred) => calls.filter((c) => pred(c));
const isLogPost = (c) => c.m === "POST" && c.u.includes("/rest/v1/ea_ingest_log");
/* v3.08 — a status-only touch is a PATCH now, not an upsert. The upsert omitted `payload`, which
   is NOT NULL, and Postgres checks NOT NULL before ON CONFLICT can turn the insert into an
   update, so it died 23502 every time and the throw was swallowed. */
const isLogTouch = (c) => c.m === "PATCH" && c.u.includes("/rest/v1/ea_ingest_log");
const isStatDel = (c) => c.m === "DELETE" && c.u.includes("/rest/v1/game_stats");
const isStatPost = (c) => c.m === "POST" && c.u.includes("/rest/v1/game_stats");
const isGamePatch = (c) => c.m === "PATCH" && c.u.includes("/rest/v1/games?id=eq.");
const idx = (pred) => calls.findIndex(pred);

console.log("— a fresh filing: the payload is archived BEFORE the box score and the game row are written");
{
  reset(); world.open = [fx()];
  const s = await post([ea("m1", at(38), 111, 222)]);
  A("filed", s.ingested.length === 1 && s.ingested[0].game_id === "g900", JSON.stringify(s));
  const stage = of(isLogPost)[0];
  A("the first archive write carries the payload, as `unmatched` (true until the game row is stamped) with a reason that names the game",
    stage && stage.body[0].payload && stage.body[0].payload.matchId === "m1" && stage.body[0].status === "unmatched" && /ahead of filing on game g900/.test(stage.body[0].reason), stage && JSON.stringify(stage.body[0]).slice(0, 200));
  A("...as an upsert on the match id", stage && /on_conflict=ea_match_id/.test(stage.u) && /merge-duplicates/.test(stage.prefer));
  A("...and it lands before game_stats is deleted, before it is posted, and before the game is patched",
    idx(isLogPost) < idx(isStatDel) && idx(isStatDel) < idx(isStatPost) && idx(isStatPost) < idx(isGamePatch),
    calls.filter((c) => isLogPost(c) || isStatDel(c) || isStatPost(c) || isGamePatch(c)).map((c) => `${c.m} ${c.u.replace(/^.*\/rest\/v1\//, "").split("?")[0]}`).join(" → "));
  const final = of(isLogTouch).slice(-1)[0];
  A("the archive row is then finished as `ingested` with the game id — a status touch, no second upload of the body",
    final && final.body.status === "ingested" && final.body.game_id === "g900" && !("payload" in final.body), JSON.stringify(final && final.body));
  A("...and only one body was ever uploaded for this match", of(isLogPost).length === 1);
  A("the game row is patched exactly once, to final", of(isGamePatch).length === 1 && of(isGamePatch)[0].body.status === "final" && of(isGamePatch)[0].body.ea_match_id === "m1");
  A("no per-match dedupe lookups: the batch prefetch is the only games?ea_match_id query, and the only archive lookup",
    of((c) => c.m === "GET" && c.u.includes("games?ea_match_id=")).length === 1 && of((c) => c.m === "GET" && c.u.includes("ea_ingest_log?ea_match_id=in.")).length === 1
      /* a PATCH names one match id by design; what must not happen is a per-match READ */
      && !calls.some((c) => c.m === "GET" && c.u.includes("ea_match_id=eq.")));
}

console.log("\n— a Rule 4.3 resume: the replay's payload is archived before the merged box score is written");
{
  reset();
  world.cfg = [{ key: "discord_staff_webhook", value: "https://discord.com/api/webhooks/1/x" }];
  const first = ea("r1", at(20), 111, 222, 1500, [1, 0]);
  world.held = [{ ...G900, ea_match_id: "r1" }];   // v4.50: only a HELD game is resumed
  world.filed = { r1: "g900" }; world.archived = { r1: { status: "incomplete", game_id: "g900" } };
  world.logs = [{ ea_match_id: "r1", payload: first }];
  const s = await post([ea("r1b", at(55), 111, 222, 3600, [2, 1])]);
  A("merged into the 9:00 game", s.ingested.length === 1 && s.ingested[0].resumed === true, JSON.stringify(s));
  const stage = of(isLogPost)[0];
  A("the replay's payload is archived first", stage && stage.body[0].payload && stage.body[0].payload.matchId === "r1b" && idx(isLogPost) < idx(isStatDel) && idx(isStatDel) < idx(isGamePatch),
    calls.filter((c) => isLogPost(c) || isStatDel(c) || isStatPost(c) || isGamePatch(c)).map((c) => `${c.m} ${c.u.replace(/^.*\/rest\/v1\//, "").split("?")[0]}`).join(" → "));
  const final = of(isLogTouch).slice(-1)[0];
  A("...and finished as `merged` (what the next poll's dedupe reads) without re-uploading the body",
    final && final.body.status === "merged" && final.body.game_id === "g900" && !("payload" in final.body), JSON.stringify(final && final.body));
  /* moved here in v4.50 from the retired published-before-v3.53 case: a reload that ran a whole game is combined and named */
  A("...and staff are told the reload ran a whole game", world.toStaff.some((t) => /A reload ran a whole game/.test(t) && /on the game's Game desk \(Staff Desk, Games\)/.test(t)), JSON.stringify(world.toStaff).slice(0, 220));   /* v6.13 (mirror-record-v4): the note named a "Stats manager", a page the Season 2 site does not have */
  /* v463 (commissioner, 2026-11-23: one staff notifications channel): the note leaves through the database's staff door,
     which picks the channel; the importer reads no webhook and posts to Discord itself never (the public changelog
     webhook used to be its fallback) */
  const notes = calls.filter((c) => c.u.includes("/rest/v1/rpc/notify_staff_ch"));
  A("...through public.notify_staff_ch, unpinged and to no named channel, with no webhook read or posted here",
    notes.length > 0 && notes.every((c) => c.m === "POST" && c.body.p_channel === null && c.body.p_ping === false && typeof c.body.p_content === "string")
      && !calls.some((c) => /discord\.com|_webhook/.test(c.u)),
    JSON.stringify(notes.map((c) => c.body)).slice(0, 220));

  /* v4.50: the same sittings on a game already FINAL. A final short of sixty minutes was filed by hand on the Stats
     manager (Rule 4.3.3: a filing by hand is a ruling), so the importer never merges into it on its own: the later
     sitting goes to the statistics desk, and the filed result is untouched. */
  reset();
  world.finals = [{ ...G900, ea_match_id: "r9", home_score: 1, away_score: 0 }];
  world.filed = { r9: "g900" }; world.archived = { r9: { status: "ingested", game_id: "g900" } };
  world.logs = [{ ea_match_id: "r9", payload: ea("r9", at(20), 111, 222, 1500, [1, 0]) }];
  const s9 = await post([ea("r9b", at(55), 111, 222, 3600, [2, 1])]);
  A("v4.50: a final filed by hand short of sixty minutes is never resumed: the later sitting goes to the statistics desk",
    s9.ingested.length === 0 && s9.unmatched.length === 1 && s9.unmatched[0].ea_match_id === "r9b" && /file it by hand/.test(s9.unmatched[0].reason), JSON.stringify(s9));
  A("...and the filed result and box score are untouched", !of(isGamePatch).length && !of(isStatDel).length, calls.map((c) => c.m + " " + c.u.split("?")[0]).join(" | "));

  /* v4.50 review: the importer's OWN completing merge, cut off after the game went final and before the sitting was
     archived as merged. The sitting was staged on that game (stagePayload names it), so the next poll resumes the final
     and re-runs the merge to the same result, as every poll did before v4.50; a final filed by hand has nothing staged */
  reset();
  world.finals = [{ ...G900, ea_match_id: "r8", home_score: 3, away_score: 1 }];
  world.filed = { r8: "g900" };
  world.archived = { r8: { status: "ingested", game_id: "g900" }, r8b: { status: "unmatched", game_id: "g900" } };
  world.logs = [{ ea_match_id: "r8", payload: ea("r8", at(20), 111, 222, 1500, [1, 0]) }];
  const s8 = await post([ea("r8b", at(55), 111, 222, 3600, [2, 1])]);
  A("v4.50: a sitting staged on a final (an interrupted merge) is resumed and archived merged",
    s8.ingested.length === 1 && s8.ingested[0].resumed === true && s8.ingested[0].game_id === "g900" && !s8.unmatched.length
    && of(isLogTouch).some((c) => c.u.includes("r8b") && c.body.status === "merged" && c.body.game_id === "g900"), JSON.stringify(s8));
  A("...the same result, so the final keeps its score", of(isGamePatch).some((c) => c.body.status === "final" && c.body.home_score === 3 && c.body.away_score === 1), JSON.stringify(of(isGamePatch).map((c) => c.body)));
  /* and the staging itself names the game */
  reset();
  world.held = [{ ...G900, ea_match_id: "r7" }];
  world.filed = { r7: "g900" }; world.archived = { r7: { status: "incomplete", game_id: "g900" } };
  world.logs = [{ ea_match_id: "r7", payload: ea("r7", at(20), 111, 222, 1500, [1, 0]) }];
  await post([ea("r7b", at(55), 111, 222, 3600, [2, 1])]);
  const st7 = of(isLogPost)[0];
  A("v4.50: a staged sitting names the game it is being filed on, still unmatched", st7 && st7.body[0].status === "unmatched" && st7.body[0].game_id === "g900" && /archived ahead of filing on game g900: /.test(st7.body[0].reason), JSON.stringify(st7 && { s: st7.body[0].status, g: st7.body[0].game_id }));

  /* v4.50 round-two review: a sitting the archive already held (a refusal or a probe sent it to the desk first) is staged
     too, by a status touch, before the box score is touched; otherwise a cut-off merge of it would never resume */
  reset();
  world.held = [{ ...G900, ea_match_id: "r6" }];
  world.filed = { r6: "g900" }; world.archived = { r6: { status: "incomplete", game_id: "g900" }, r6b: { status: "unmatched", game_id: null } };
  world.logs = [{ ea_match_id: "r6", payload: ea("r6", at(20), 111, 222, 1500, [1, 0]) }];
  await post([ea("r6b", at(55), 111, 222, 3600, [2, 1])]);
  const touch6 = calls.findIndex((c) => isLogTouch(c) && c.u.includes("r6b") && c.body.status === "unmatched" && c.body.game_id === "g900");
  A("v4.50: an already-archived sitting is staged on its game (a touch) before the box score is touched",
    touch6 >= 0 && touch6 < idx(isStatDel) && !of(isLogPost).some((c) => c.body[0] && c.body[0].ea_match_id === "r6b"), calls.map((c) => c.m + " " + c.u.replace(/^.*\/rest\/v1\//, "").slice(0, 60)).join(" | "));

  /* ...and the game a sitting was staged on never sends it to the desk as an open question, even with an open sibling
     slot that night: it is the importer's own merge, cut off, and re-runs (round-two review) */
  reset();
  const G901 = { ...G900, id: "g901", scheduled_at: at(35), ea_match_id: null };
  world.open = [G901];
  world.finals = [{ ...G900, ea_match_id: "r5", home_score: 3, away_score: 1 }];
  world.filed = { r5: "g900" }; world.archived = { r5: { status: "ingested", game_id: "g900" }, r5b: { status: "unmatched", game_id: "g900" } };
  world.logs = [{ ea_match_id: "r5", payload: ea("r5", at(20), 111, 222, 1500, [1, 0]) }];
  const s5 = await post([ea("r5b", at(55), 111, 222, 3600, [2, 1])]);
  A("v4.50: a staged sitting with an open sibling resumes its own game, never the desk or the sibling",
    s5.ingested.length === 1 && s5.ingested[0].resumed === true && s5.ingested[0].game_id === "g900" && !s5.unmatched.length
    && !of(isGamePatch).some((c) => c.u.includes("id=eq.g901")), JSON.stringify(s5));

  /* ...and a refusal keeps the staged game on the row (archive), so the Stats manager still refuses it elsewhere */
  reset();
  world.finals = [{ ...G900, ea_match_id: "r4", home_score: 3, away_score: 1 }];
  world.filed = { r4: "g900" }; world.archived = { r4: { status: "ingested", game_id: "g900" }, r4b: { status: "unmatched", game_id: "g900" } };
  world.logs = [{ ea_match_id: "r4", payload: ea("r4", at(20), 111, 222, 1500, [1, 0]) }];
  const s4 = await post([ea("x4", at(40), 111, 333, 3600, [3, 2]), ea("r4b", at(55), 111, 222, 3600, [2, 1])]);
  const t4 = of((c) => isLogTouch(c) && c.u.includes("r4b")).slice(-1)[0];
  A("v4.50: a refused staged sitting stays unmatched AND keeps naming its game",
    s4.unmatched.some((u) => u.ea_match_id === "r4b" && /different opponent/.test(u.reason)) && t4 && t4.body.status === "unmatched" && t4.body.game_id === "g900", JSON.stringify({ u: s4.unmatched, t: t4 && t4.body }));
}

console.log("\n— an ABANDONED game: a club moved on to another opponent, so nobody is coming back");
{
  /* Commissioner's ruling (2026-09-23): an unfinished game whose clubs went on to other opponents
     is over. The club ahead on the ice keeps the win and BOTH clubs keep their stats. The evidence
     has to be in the delivery: a later match, same club, different opponent. */
  reset();
  world.cfg = [{ key: "discord_staff_webhook", value: "https://discord.com/api/webhooks/1/x" }];
  const stub = ea("ab1", at(18), 111, 222, 900, [2, 1]);            // 15 min of clock, 2-1
  world.held = [{ ...G900, ea_match_id: "ab1" }];                     // v4.50: the sweep reads held games only
  world.filed = { ab1: "g900" }; world.archived = { ab1: { status: "incomplete", game_id: "g900" } };
  world.logs = [{ ea_match_id: "ab1", payload: stub }];
  /* tA (111) then plays club 333 — a different opponent — AFTER the abandoned sitting */
  const s1 = await post([ea("nx1", at(60), 111, 333, 3600, [3, 2])]);
  A("the unfinished game is ruled a forfeit", world.forfeits.length === 1, JSON.stringify(world.forfeits));
  A("...against the club that was BEHIND, so the club ahead keeps the win",
    world.forfeits[0] && world.forfeits[0].p_forfeiting_team === "tB" && world.forfeits[0].p_game === "g900", JSON.stringify(world.forfeits[0]));
  A("...with a reason that names the clock and the rule", /min of game clock[\s\S]*Rule 4\.3/.test(String(world.forfeits[0].p_reason)), String(world.forfeits[0].p_reason));
  A("it is reported as a warning, not an error, so the poll stays green", (s1.errors || []).length === 0 && (s1.warnings || []).some((w) => /ruled a forfeit/.test(w.warning)), JSON.stringify(s1.warnings));
  /* v3.52: only a commissioner reverses a forfeit, so the post says who can, not "undo it" */
  A("the officials are told, and who can reverse it", world.toStaff.some((t) => /Abandoned game ruled/.test(t) && /Only a commissioner can reverse it/.test(t)), JSON.stringify(world.toStaff).slice(0, 160));
  A("...on the score the sittings add up to, passed to the ruling", world.forfeits[0].p_home_score === 2 && world.forfeits[0].p_away_score === 1, JSON.stringify(world.forfeits[0]));

  /* v3.53: a HELD game (scheduled, no score on its row) is ruled too. Before v3.53 the sweep read
     finals only, so since v3.18 held its unfinished games the ruling could never fire. */
  reset();
  world.cfg = [{ key: "discord_staff_webhook", value: "https://discord.com/api/webhooks/1/x" }];
  const heldStub = ea("hb1", at(18), 111, 222, 900, [0, 2]);          // 15 min, tB ahead 2-0 (tA is home)
  world.held = [{ ...G900, ea_match_id: "hb1" }];
  world.filed = { hb1: "g900" }; world.archived = { hb1: { status: "incomplete", game_id: "g900" } };
  world.logs = [{ ea_match_id: "hb1", payload: heldStub }];
  const sH = await post([ea("nxh", at(60), 222, 333, 3600, [3, 2])]);   // tB goes on to play tC
  A("a held unfinished game is ruled abandoned too", world.forfeits.length === 1 && world.forfeits[0].p_game === "g900", JSON.stringify(world.forfeits));
  A("...the club behind (tA, home, 0-2) is charged, on the sittings' score", world.forfeits[0] && world.forfeits[0].p_forfeiting_team === "tA" && world.forfeits[0].p_home_score === 0 && world.forfeits[0].p_away_score === 2, JSON.stringify(world.forfeits[0]));
  A("...and it is a warning, not an error", (sH.errors || []).length === 0, JSON.stringify(sH.errors));

  /* v4.50: a FINAL short of sixty minutes was filed by hand (Rule 4.3.3): a result, never an abandoned game, so a club
     going on to another opponent rules nothing and posts nothing (before v4.50 the sweep charged a forfeit over it) */
  reset();
  world.cfg = [{ key: "discord_staff_webhook", value: "https://discord.com/api/webhooks/1/x" }];
  world.finals = [{ ...G900, ea_match_id: "hf1", home_score: 2, away_score: 1 }];
  world.filed = { hf1: "g900" }; world.archived = { hf1: { status: "ingested", game_id: "g900" } };
  world.logs = [{ ea_match_id: "hf1", payload: ea("hf1", at(18), 111, 222, 900, [2, 1]) }];
  await post([ea("nxf", at(60), 111, 333, 3600, [3, 2])]);
  A("v4.50: a final filed by hand short of sixty minutes is never ruled abandoned", world.forfeits.length === 0 && !world.toStaff.some((t) => /Abandoned game/.test(t)), JSON.stringify({ f: world.forfeits, s: world.toStaff }));
  A("...nor even read by the sweep (one archive read fewer per final, every poll)", !of((c) => c.u.includes("ea_ingest_log?or=(ea_match_id.eq.hf1")).length, String(of((c) => c.u.includes("ea_ingest_log?or=(ea_match_id.eq.hf1")).length));

  /* no other opponent yet: the game is still resumable and must NOT be ruled */
  reset();
  const stub2 = ea("ab2", at(18), 111, 222, 900, [2, 1]);
  world.held = [{ ...G900, ea_match_id: "ab2" }];
  world.filed = { ab2: "g900" }; world.archived = { ab2: { status: "incomplete", game_id: "g900" } };
  world.logs = [{ ea_match_id: "ab2", payload: stub2 }];
  await post([ea("ab2b", at(40), 111, 222, 2700, [1, 0])]);          // the resume itself
  A("a resume in the same delivery is merged, never ruled abandoned", world.forfeits.length === 0);

  /* a level abandoned game has nobody to give the win to */
  reset();
  world.cfg = [{ key: "discord_staff_webhook", value: "https://discord.com/api/webhooks/1/x" }];
  const stub3 = ea("ab3", at(18), 111, 222, 900, [1, 1]);
  world.held = [{ ...G900, ea_match_id: "ab3" }];
  world.filed = { ab3: "g900" }; world.archived = { ab3: { status: "incomplete", game_id: "g900" } };
  world.logs = [{ ea_match_id: "ab3", payload: stub3 }];
  const s3 = await post([ea("nx3", at(60), 111, 333, 3600, [3, 2])]);
  A("a level abandoned game is NOT ruled automatically", world.forfeits.length === 0);
  A("...it goes to the officials, saying why", world.toStaff.some((t) => /level/i.test(t)) &&
    (s3.warnings || []).some((w) => /level/.test(w.warning)), JSON.stringify(s3.warnings));

  /* a complete game is never touched, however many other games follow it */
  reset();
  const full = ea("cp1", at(18), 111, 222, 3600, [4, 1]);
  /* v4.50: a HELD game whose clock is full (a Rule 4.3.6 office hold): the sweep reads held games only, so this is
     where its finished-game guard still matters */
  world.held = [{ ...G900, ea_match_id: "cp1" }];
  world.filed = { cp1: "g900" }; world.archived = { cp1: { status: "incomplete", game_id: "g900" } };
  world.logs = [{ ea_match_id: "cp1", payload: full }];
  await post([ea("nx4", at(60), 111, 333, 3600, [3, 2])]);
  A("a game that ran its full clock is never ruled abandoned", world.forfeits.length === 0);
}

console.log("\n— a resume that adds up to a TIE (v3.53): held for its overtime; v4.50: a final is never resumed into one");
{
  /* Rule 4.1 has continuous overtime and no shootout, so a resumed game cannot end level. A level
     total means the clubs replayed in full instead of resuming, or a sitting was filed twice.
     Both sittings are real box scores, so the import must still land; what must not happen is a
     tie sitting quietly in the standings, where it charges BOTH clubs a loss until someone reads
     it. It travels as a warning, not an error: the import itself worked, and turning the poll red
     would page for a healthy run.
     v4.50: this case used a game PUBLISHED before v3.53, which a level resume kept on the table with a
     "Published game still unfinished" note to the officials. A final is never a resume candidate now
     (a final short of sixty minutes was filed by hand, Rule 4.3.3), so the later sitting goes to the
     statistics desk instead and the final stands as filed. */
  reset();
  world.cfg = [{ key: "discord_staff_webhook", value: "https://discord.com/api/webhooks/1/x" }];
  const first = ea("t1", at(20), 111, 222, 1500, [1, 0]);
  world.finals = [{ ...G900, ea_match_id: "t1", home_score: 1, away_score: 0 }];
  world.filed = { t1: "g900" }; world.archived = { t1: { status: "ingested", game_id: "g900" } };
  world.logs = [{ ea_match_id: "t1", payload: first }];
  const s = await post([ea("t1b", at(55), 111, 222, 3600, [1, 2])]);   // 1-0 + 1-2 would be 2-2
  A("a final is never resumed into a tie: the later sitting goes to the statistics desk", s.ingested.length === 0 && s.unmatched.length === 1 && (s.errors || []).length === 0, JSON.stringify(s));
  A("...the final keeps its row, and nobody is told it is unfinished", !of(isGamePatch).length && !world.toStaff.some((t) => /Published game still unfinished/.test(t)), JSON.stringify(world.toStaff).slice(0, 220));

  /* the same sittings on a HELD game: level after sixty is not a result, so it is held for the overtime */
  reset();
  world.cfg = [{ key: "discord_staff_webhook", value: "https://discord.com/api/webhooks/1/x" }];
  world.held = [{ ...G900, ea_match_id: "t2" }];
  world.filed = { t2: "g900" }; world.archived = { t2: { status: "incomplete", game_id: "g900" } };
  world.logs = [{ ea_match_id: "t2", payload: ea("t2", at(20), 111, 222, 1500, [1, 0]) }];
  const sL = await post([ea("t2b", at(40), 111, 222, 2100, [0, 1])]);   // 1-0 + 0-1 = 1-1 at 60 minutes
  A("level at sixty on a held game: held for the overtime reload, not published", (sL.held || []).length === 1 && /level 1-1 after 60 minutes/.test(sL.held[0].reason) && !of(isGamePatch).some((c) => "status" in c.body), JSON.stringify(sL));

  reset();
  world.cfg = [{ key: "discord_staff_webhook", value: "https://discord.com/api/webhooks/1/x" }];
  const a = ea("u1", at(20), 111, 222, 1500, [1, 0]);
  world.held = [{ ...G900, ea_match_id: "u1" }];
  world.filed = { u1: "g900" }; world.archived = { u1: { status: "incomplete", game_id: "g900" } };
  world.logs = [{ ea_match_id: "u1", payload: a }];
  const t = await post([ea("u1b", at(55), 111, 222, 2100, [2, 1])]);   // 1-0 + 2-1 = 3-1, 25 + 35 = 60 minutes
  A("a decided resume that adds up to a full game says nothing to anyone", (t.warnings || []).length === 0 && world.toStaff.length === 0 && world.bells.length === 0, JSON.stringify(t.warnings));
}

console.log("\n— a batch: filed matches cost nothing, one prefetch covers the whole delivery");
{
  reset(); world.open = [fx()];
  world.filed = { done: "gX", stale: "gY" };
  world.archived = { done: { status: "ingested", game_id: "gX" }, stale: { status: "unmatched", game_id: null }, mrg: { status: "merged", game_id: "gZ" } };
  const s = await post([
    ea("done", at(-2000), 111, 222),      // filed, archive consistent: zero further trips
    ea("stale", at(-1500), 111, 222),     // filed, but the archive row was left `unmatched` (an interrupted filing): one touch
    ea("mrg", at(-1000), 111, 222),       // merged into a resumed game: skipped from the prefetch alone
    ea("new", at(38), 111, 222),          // tonight's game
    ea("new", at(38), 111, 222),          // ...delivered twice in one body
  ]);
  A("the new match files once, the rest are skipped with their reasons",
    s.ingested.length === 1 && s.ingested[0].ea_match_id === "new" && s.skipped.length === 4 && s.errors.length === 0, JSON.stringify(s));
  A("skips: filed ×2, merged ×1, and the duplicate delivery as already ingested",
    s.skipped.filter((x) => x.reason === "already ingested").length === 3 && s.skipped.some((x) => /already merged/.test(x.reason)), JSON.stringify(s.skipped));
  const pre = of((c) => c.m === "GET" && c.u.includes("games?ea_match_id=in."));
  A("ONE games?ea_match_id=in.(…) prefetch, naming every distinct match in the body",
    pre.length === 1 && inList(pre[0].u).sort().join() === "done,mrg,new,stale", pre.map((c) => c.u).join(" | "));
  const preLog = of((c) => c.m === "GET" && c.u.includes("ea_ingest_log?ea_match_id=in."));
  A("ONE archive prefetch, counting only rows that hold a payload", preLog.length === 1 && /payload=not\.is\.null/.test(preLog[0].u));
  A("the consistent filed match touched nothing (no lookups, no writes)",
    !calls.some((c) => c.u.includes("done") && c.m !== "GET") && !calls.some((c) => c.m === "GET" && c.u.includes("ea_match_id=eq.done")));
  const heal = of((c) => isLogTouch(c) && c.u.includes("ea_match_id=eq.stale"));
  A("the filed match with a stale archive row got exactly one status touch, to `ingested` + its game, without the body",
    heal.length === 1 && heal[0].body.status === "ingested" && heal[0].body.game_id === "gY" && !("payload" in heal[0].body), JSON.stringify(heal.map((c) => c.body)));
  A("the merged match wrote nothing", !calls.some((c) => c.m !== "GET" && JSON.stringify(c.body || "").includes("mrg")));
  A("no fixture lookups ran for any skipped match — only the new one asked for the pair's night",
    of((c) => c.m === "GET" && c.u.includes("games?or=") && c.u.includes("scheduled_at=gte.")).length === 1);
}

console.log("\n— a box score another writer filed a moment earlier is left standing");
{
  reset(); world.open = [fx()]; world.statPostStatus = 409;
  const s = await post([ea("race", at(38), 111, 222)]);
  A("the match is skipped, naming the other writer — not an error, so the poll stays green",
    s.ingested.length === 0 && s.errors.length === 0 && s.skipped.length === 1 && /another writer filed this game first/.test(s.skipped[0].reason), JSON.stringify(s));
  A("the game row was not patched — the other writer's filing stands", of(isGamePatch).length === 0);
  A("...but the payload was archived before the attempt, so nothing is lost", of(isLogPost).length === 1 && of(isLogPost)[0].body[0].payload.matchId === "race");
}

console.log("\n— a roster resolves with one query per lookup step, not one per player");
{
  reset(); world.open = [fx()];
  world.prior = { p1: "prof-1" };                                          // p1 has skated before
  world.profiles = [{ id: "prof-2", gamertag: "away_guy" }, { id: "prof-3", gamertag: "Twin" }, { id: "prof-4", gamertag: "twin" }];
  const s = await post([ea("m9", at(38), 111, 222, 3600, [3, 2],
    { p1: "HomeGuy", p3: "Twin", p5: "Nobody" }, { p2: "Away_Guy" })]);
  A("filed", s.ingested.length === 1, JSON.stringify(s));
  const rows = of(isStatPost)[0].body;
  A("the prior link is honored from the roster-wide prefetch", rows.find((r) => r.ea_player_id === "p1").profile_id === "prof-1");
  A("a gamertag matches exactly, case-insensitively, with its underscore taken literally", rows.find((r) => r.ea_player_id === "p2").profile_id === "prof-2");
  A("two people behind one name link NOBODY, per name", rows.find((r) => r.ea_player_id === "p3").profile_id === null);
  A("a stranger stays unlinked", rows.find((r) => r.ea_player_id === "p5").profile_id === null);
  const priorQ = of((c) => c.m === "GET" && c.u.includes("game_stats?ea_player_id="));
  A("ONE prior-link query for the whole roster (ea_player_id=in.(…))", priorQ.length === 1 && /ea_player_id=in\./.test(priorQ[0].u) && inList(priorQ[0].u).sort().join() === "p1,p2,p3,p5", priorQ.map((c) => c.u).join(" | "));
  /* the roster-wide list is the query that selects id,gamertag; the fuzzy fallback's per-player
     or-lists (step 4, for the two names nothing exact could place) select id alone */
  const tagQ = of((c) => c.m === "GET" && c.u.includes("profiles?or=(") && c.u.includes("select=id,gamertag"));
  A("ONE gamertag query for the whole roster, an ILIKE list of every name on it",
    tagQ.length === 1 && decodeURIComponent(tagQ[0].u).match(/gamertag\.ilike\./g).length === 4 && !/ea_id\.ilike/.test(tagQ[0].u), tagQ.map((c) => c.u).join(" | "));
  A("the fuzzy fallback ran only for the names the exact steps could not place (Twin, Nobody)",
    of((c) => c.m === "GET" && c.u.includes("profiles?or=(") && c.u.includes("select=id&limit=2")).every((c) => /Twin|Nobody/.test(c.u) && !/HomeGuy|Away/.test(c.u)));
  A("...with LIKE metacharacters escaped (Away\\_Guy)", decodeURIComponent(tagQ[0].u).includes("gamertag.ilike.Away\\_Guy"));
  A("no per-player gamertag query at all", !calls.some((c) => c.u.includes("profiles?gamertag=ilike.")));
  A("the summary counts the links", s.ingested[0].linked === 2 && s.ingested[0].players === 4);
  /* v5.57 (third review of v5.57): the stand-in keeps the recaps now (it answered only DELETE and POST, so every recap read
     failed here): the two linked players get one each, and no recap warning or bell */
  A("the two linked players each get the game's one recap", world.notifs.length === 2 && world.notifs.every((n) => n.type === "stat" && n.link_view === "game" && n.link_param === "g900")
    && world.notifs.map((n) => n.profile_id).sort().join() === "prof-1,prof-2", JSON.stringify(world.notifs));
  A("...and no recap warning is said, and no bell rings", !(s.warnings || []).some((w) => /^recaps:/.test(w.warning)) && world.bells.length === 0, JSON.stringify(s.warnings));
}

console.log("\n— v5.57 (third review of v5.57): recaps the league refuses are said in the warnings and ring the statistics desk");
{
  reset(); world.open = [fx()]; world.prior = { p1: "prof-1" }; world.notifFail = "POST";
  const s = await post([ea("m10", at(38), 111, 222)]);
  A("the game is still filed, with no error", s.ingested.length === 1 && s.errors.length === 0, JSON.stringify(s));
  const w = (s.warnings || []).filter((x) => /^recaps: could not send the new recaps/.test(x.warning));
  A("the warning names the step that failed", w.length === 1 && w[0].game_id === "g900", JSON.stringify(s.warnings));
  A("the statistics desk's bell rings once, linked to the game, naming the step and the remedy", world.bells.length === 1 && world.bells[0].p_dept === "statistics" && world.bells[0].p_type === "flag"
    && world.bells[0].p_view === "game" && world.bells[0].p_param === "g900" && /could not send the new recaps/.test(world.bells[0].p_body) && /re-open the final/.test(world.bells[0].p_body), JSON.stringify(world.bells));
  reset(); world.open = [fx()]; world.prior = { p1: "prof-1" }; world.notifFail = "GET";
  const s2 = await post([ea("m11", at(38), 111, 222)]);
  A("a recap read the league refuses is said and rung the same way", s2.ingested.length === 1 && (s2.warnings || []).some((x) => /^recaps: could not read the game's recaps/.test(x.warning)) && world.bells.length === 1, JSON.stringify(s2.warnings));
}

console.log("\n— the resolver cache spans the batch: a replay sitting's roster is not looked up twice");
{
  reset(); world.open = [fx(), fx({ id: "g935", scheduled_at: "2026-10-21T21:35:00-04:00" })];
  world.prior = { p1: "prof-1" };
  const s = await post([ea("a", at(40), 111, 222), ea("b", at(78), 111, 222)]);
  A("both games file, each on its own slot", s.ingested.length === 2 && s.ingested[0].game_id === "g900" && s.ingested[1].game_id === "g935", JSON.stringify(s));
  A("the roster's prior links were fetched once for the whole batch", of((c) => c.m === "GET" && c.u.includes("game_stats?ea_player_id=")).length === 1);
  A("...and the gamertag list once", of((c) => c.m === "GET" && c.u.includes("profiles?or=(") && c.u.includes("select=id,gamertag")).length === 1);
  A("...and the fuzzy fallback for the unlinked goalie once, not once per game", of((c) => c.m === "GET" && c.u.includes("profiles?or=(") && c.u.includes("limit=2")).length === 2);
}

console.log("\n— a lone ingestOne (the commissioner re-ingest, the tests) builds its own context");
{
  reset(); world.open = [fx()];
  const raw = ea("solo", at(38), 111, 222);
  const norm = I.normalizeMatch(raw);
  const summary = { received: 1, ingested: [], skipped: [], unmatched: [], errors: [] };
  const { ingestOne } = await import("../netlify/functions/ingest-stats.js");
  await ingestOne(norm, raw, summary, [norm]);
  A("filed", summary.ingested.length === 1);
  A("with the same two prefetches, for just that match", of((c) => c.m === "GET" && c.u.includes("games?ea_match_id=in.(solo)")).length === 1
    && of((c) => c.m === "GET" && c.u.includes("ea_ingest_log?ea_match_id=in.(solo)")).length === 1);
}

/* v4.37: a lag-out finished under a BORROWED club recorded for the game (Rule 4.6). The game is read by side
   (fixtureSides): the borrowed club is that side's club, so the resume merges, the restart files, and the sweep never
   reads the resumed game as a club moving on to another opponent. */
console.log("\n— v4.37: a lag-out resumed or restarted under a borrowed club recorded for the game (Rule 4.6)");
{
  const gamePatch = (id) => of((c) => c.m === "PATCH" && c.u.includes(`/rest/v1/games?id=eq.${id}`)).map((c) => c.body);
  /* a. tB lags out under its own club at 30 minutes, 1-0 down, and finishes under borrowed club 999 */
  reset();
  world.cfg = [{ key: "discord_staff_webhook", value: "https://discord.com/api/webhooks/1/x" }];
  world.held = [{ ...G900, ea_match_id: "own1" }];
  world.filed = { own1: "g900" }; world.archived = { own1: { status: "incomplete", game_id: "g900" } };
  world.logs = [{ ea_match_id: "own1", payload: ea("own1", at(35), 111, 222, 1800, [1, 0]) }];
  world.subs = [{ game_id: "g900", ea_club_id: "999", team_id: "tB" }];
  let s = await post([ea("bor1", at(75), 111, 999, 1800, [0, 2])]);
  A("own club then a recorded borrowed club: the resume merges them into one final game", (s.ingested || []).some((x) => x.ea_match_id === "bor1" && x.game_id === "g900" && x.resumed) && (s.errors || []).length === 0, JSON.stringify(s));
  A("...on the sittings' combined score, 1-2, with the borrowed club's goals for tB", gamePatch("g900").some((b) => b.status === "final" && b.home_score === 1 && b.away_score === 2), JSON.stringify(gamePatch("g900")));
  A("...and the sweep never rules it abandoned", world.forfeits.length === 0, JSON.stringify(world.forfeits));

  /* b. both sittings under the borrowed club: the resume maps it by side instead of failing on every poll */
  reset();
  world.held = [{ ...G900, ea_match_id: "bb1" }];
  world.filed = { bb1: "g900" }; world.archived = { bb1: { status: "incomplete", game_id: "g900" } };
  world.logs = [{ ea_match_id: "bb1", payload: ea("bb1", at(35), 111, 999, 1800, [2, 0]) }];
  world.subs = [{ game_id: "g900", ea_club_id: "999", team_id: "tB" }];
  s = await post([ea("bb2", at(75), 111, 999, 1800, [1, 0])]);
  A("both sittings under the borrowed club: merged and filed final 3-0, no 'could not map clubs' error", (s.errors || []).length === 0 && gamePatch("g900").some((b) => b.status === "final" && b.home_score === 3 && b.away_score === 0), JSON.stringify({ errors: s.errors, patches: gamePatch("g900") }));
  A("...nothing ruled abandoned", world.forfeits.length === 0);

  /* c. stopped after five minutes under its own club, restarted in full under the borrowed club: the restart files */
  reset();
  world.held = [{ ...G900, ea_match_id: "st1" }];
  world.filed = { st1: "g900" }; world.archived = { st1: { status: "incomplete", game_id: "g900" } };
  world.logs = [{ ea_match_id: "st1", payload: ea("st1", at(12), 111, 222, 300, [0, 0]) }];
  world.subs = [{ game_id: "g900", ea_club_id: "999", team_id: "tB" }];
  s = await post([ea("st2", at(80), 111, 999, 3600, [3, 2])]);
  A("a restart under the borrowed club files 3-2 on its own (Rule 4.3), no mapping error", (s.errors || []).length === 0 && (s.ingested || []).some((x) => x.ea_match_id === "st2" && x.restarted) && gamePatch("g900").some((b) => b.status === "final" && b.home_score === 3 && b.away_score === 2), JSON.stringify({ s, patches: gamePatch("g900") }));

  /* d. the sweep itself, read by side: the continuation under the recorded borrowed club ends past the window, so it
     is not merged; it is still these two sides playing, never "a club moved on to another opponent" */
  reset();
  world.cfg = [{ key: "discord_staff_webhook", value: "https://discord.com/api/webhooks/1/x" }];
  world.held = [{ ...G900, ea_match_id: "sw1" }];
  world.filed = { sw1: "g900" }; world.archived = { sw1: { status: "incomplete", game_id: "g900" } };
  world.logs = [{ ea_match_id: "sw1", payload: ea("sw1", at(35), 111, 222, 1800, [1, 0]) }];
  world.subs = [{ game_id: "g900", ea_club_id: "999", team_id: "tB" }];
  await post([ea("sw2", at(190), 111, 999, 1800, [0, 1])]);
  A("the sweep reads a recorded borrowed club as its side: never ruled abandoned", world.forfeits.length === 0, JSON.stringify(world.forfeits));
  world.subs = []; world.forfeits = [];
  await post([ea("sw3", at(190), 111, 999, 1800, [0, 1])]);
  A("...while a club outside the league with no substitution on record is still read as another opponent (Rule 4.3, unchanged)", world.forfeits.length === 1 && world.forfeits[0].p_game === "g900", JSON.stringify(world.forfeits));
}

/* v4.37 review: a game whose sittings already MIX a club's own EA club and a borrowed one still takes its next sitting,
   and the sweep still rules it under Rule 4.3 when a club really does move on */
console.log("\n— v4.37: a game mixing own and borrowed clubs takes its third sitting; the sweep reads it by side");
{
  const gp = () => of((c) => c.m === "PATCH" && c.u.includes("/rest/v1/games?id=eq.g900")).map((c) => c.body);
  const mixed = () => {
    reset();
    world.cfg = [{ key: "discord_staff_webhook", value: "https://discord.com/api/webhooks/1/x" }];
    world.held = [{ ...G900, ea_match_id: "mx1" }];
    world.filed = { mx1: "g900" }; world.archived = { mx1: { status: "incomplete", game_id: "g900" }, mx2: { status: "merged", game_id: "g900" } };
    world.logs = [{ ea_match_id: "mx1", payload: ea("mx1", at(35), 111, 222, 1800, [1, 0]) },
                  { ea_match_id: "mx2", payload: ea("mx2", at(75), 111, 999, 1800, [0, 1]) }];   // level 1-1 after sixty: held for overtime
    world.subs = [{ game_id: "g900", ea_club_id: "999", team_id: "tB" }];
  };
  mixed();
  let s = await post([ea("mx3", at(85), 111, 999, 240, [0, 1])]);
  A("own club, then the borrowed club (held level at sixty), then the overtime reload under the borrowed club: final 1-2 in overtime", (s.errors || []).length === 0 && gp().some((b) => b.status === "final" && b.home_score === 1 && b.away_score === 2 && b.went_ot === true), JSON.stringify({ s, p: gp() }));
  mixed();
  s = await post([ea("mx4", at(85), 111, 222, 240, [1, 0])]);
  A("...and the overtime reload back under the club's own EA club: final 2-1 in overtime", (s.errors || []).length === 0 && gp().some((b) => b.status === "final" && b.home_score === 2 && b.away_score === 1 && b.went_ot === true), JSON.stringify({ s, p: gp() }));
  /* the sweep: the mixed held game is 2-0 after forty minutes, and BOS (111) then plays club 333: ruled under Rule 4.3 */
  reset();
  world.cfg = [{ key: "discord_staff_webhook", value: "https://discord.com/api/webhooks/1/x" }];
  world.held = [{ ...G900, ea_match_id: "mv1" }];
  world.filed = { mv1: "g900" }; world.archived = { mv1: { status: "incomplete", game_id: "g900" }, mv2: { status: "merged", game_id: "g900" } };
  world.logs = [{ ea_match_id: "mv1", payload: ea("mv1", at(35), 111, 222, 1800, [2, 0]) },
                { ea_match_id: "mv2", payload: ea("mv2", at(55), 111, 999, 600, [0, 0]) }];
  world.subs = [{ game_id: "g900", ea_club_id: "999", team_id: "tB" }];
  await post([ea("mv3", at(150), 111, 333, 3600, [3, 2])]);
  /* game-night load: the sweep reads substitutions only for an unfinished or mixed game, never for every filed game */
  {
    const keepF = world.forfeits.slice();
    reset();
    world.held = [{ ...G900, ea_match_id: "fn1" }];   /* v4.50: held with a full clock, so the sweep still reads it */
    world.filed = { fn1: "g900" }; world.archived = { fn1: { status: "incomplete", game_id: "g900" } };
    world.logs = [{ ea_match_id: "fn1", payload: ea("fn1", at(18), 111, 222, 3600, [4, 1]) }];
    await post([ea("fn2", at(90), 111, 333, 3600, [3, 2])]);
    A("the sweep reads no substitutions for a game that is plainly finished (one read per unfinished game, not per filed game)", of((c) => c.u.includes("game_club_substitutions?game_id=eq.")).length === 0 && world.forfeits.length === 0, String(of((c) => c.u.includes("game_club_substitutions?game_id=eq.")).length));
    world.forfeits = keepF;
  }
  A("a mixed held game whose club then plays another opponent is ruled under Rule 4.3, on the sides' score", world.forfeits.length === 1 && world.forfeits[0].p_forfeiting_team === "tB" && world.forfeits[0].p_home_score === 2 && world.forfeits[0].p_away_score === 0, JSON.stringify(world.forfeits));
}

console.log(ok ? "\nPASS" : "\nFAIL");
process.exit(ok ? 0 : 1);
