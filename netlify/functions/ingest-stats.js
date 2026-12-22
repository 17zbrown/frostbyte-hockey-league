// Netlify Function: POST /api/ingest-stats  (redirected from netlify.toml)
// Receives raw EA Pro Clubs match objects (forwarded by the score pollers), files each on the
// fixture between exactly its two clubs whose GAME WINDOW (shared/game-window.cjs: puck drop
// − 10 min … + 3 h) contains the match's end time, and writes the final score + per-player box
// score into Supabase. Idempotent: a match whose id already lives on a game (games.ea_match_id)
// is skipped. Anything that fits no fixture is archived, never guessed onto one.
//
// Write order, every filing path: the EA payload is archived in ea_ingest_log BEFORE a single
// game_stats or games row is touched. EA serves each club's last few matches only, so a filed
// game whose payload was never archived (an invocation killed between the writes) could never be
// replayed, re-merged or audited. The archive row is the durable thing; the game rows are derived.
//
// Auth: the fetcher must send  x-ingest-key: <INGEST_KEY>  — OR the SUPABASE_SERVICE_ROLE_KEY,
// which the always-on VM poller (bot/ea-poll.mjs) already holds, so it needs no second secret.
// Either value is compared timing-safely; a missing header fails closed. Writes use the Supabase
// SERVICE ROLE key (bypasses RLS) — all of these are Netlify env vars, never in the browser.
//   Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, INGEST_KEY
// Node 18+ runtime (global fetch, no dependencies).

export { normalizeMatch, mergeSegments, segElapsed, ingestOne };

import { timingSafeEqual } from "node:crypto";
import { matchInWindow, fixtureForMatch, describeWindow, FULL_GAME_CLOCK_S, GAME_WINDOW_BEFORE_MS, GAME_WINDOW_AFTER_MS } from "../../shared/game-window.cjs";
import { eaRelay } from "../../shared/ea-relay.cjs";

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const INGEST_KEY = process.env.INGEST_KEY;

/* Constant-time secret compare for the x-ingest-key header. timingSafeEqual throws on buffers of
   unequal length, so a length mismatch is answered with a plain false first; an absent header or
   an unset expected value never matches anything (fail closed). */
function keyMatches(presented, expected) {
  if (!presented || !expected) return false;
  const a = Buffer.from(String(presented)), b = Buffer.from(String(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---- Supabase REST helpers (PostgREST) ----
const sbHeaders = (extra) => ({ apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...extra });
async function sbGet(path) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers: sbHeaders() });
  if (!r.ok) throw new Error(`GET ${path} -> ${r.status} ${await r.text()}`);
  return r.json();
}
/* v2.94: an RPC call for the importer's own lane (forfeit_abandoned_game). sbSend would do, but
   naming it keeps the call sites honest about what they are: a function, not a table write. */
async function sbRpc(fn, body) {
  return sbSend("POST", `rpc/${fn}`, body || {});
}
async function sbSend(method, path, body, prefer) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method, headers: sbHeaders(prefer ? { Prefer: prefer } : undefined),
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${await r.text()}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
/* PostgREST answers a unique-index collision with 409 and Postgres's own code in the body.
   game_stats is unique per (game, club, player, role), so a collision on a box-score POST has exactly
   one meaning: another writer filed this game between our DELETE and our POST. */
const isUniqueViolation = (e) => /"code":\s*"23505"/.test(String((e && e.message) || e));

// ---- ET calendar day (matches the site's Eastern game-day convention) ----
const etFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const etDayUnix = (s) => etFmt.format(new Date(s * 1000));
const etDayISO = (iso) => etFmt.format(new Date(iso));

// ---- EA position -> hockey_position enum ----
function mapPos(p) {
  const s = String(p || "").toLowerCase();
  if (s.includes("goalie")) return "G";
  if (s.includes("center")) return "C";
  if (s.includes("left") && s.includes("wing")) return "LW";
  if (s.includes("right") && s.includes("wing")) return "RW";
  if (s.includes("left") && s.includes("def")) return "LD";
  if (s.includes("right") && s.includes("def")) return "RD";
  if (s.includes("def")) return "D";
  return "C";
}

// ---- Normalize ONE raw EA match. All EA-field assumptions live HERE. ----
function normalizeMatch(raw) {
  const clubIds = Object.keys(raw.clubs || {});
  if (clubIds.length !== 2 || !raw.matchId) return null;
  const club = (cid) => {
    const c = raw.clubs[cid] || {};
    const roster = (raw.players && raw.players[cid]) || {};
    const players = Object.entries(roster).map(([eaPlayerId, p]) => {
      const isG = String(p.position || "").toLowerCase().includes("goalie");
      return {
        ea_player_id: eaPlayerId, gamertag: p.playername, position: mapPos(p.position),
        goals: +(p.skgoals || 0), assists: +(p.skassists || 0),
        shots: +(p.skshots || 0), hits: +(p.skhits || 0), pim: +(p.skpim || 0),
        plus_minus: +(p.skplusmin || 0), takeaways: +(p.sktakeaways || 0), giveaways: +(p.skgiveaways || 0),
        faceoffs_won: +(p.skfow || 0), faceoffs_lost: +(p.skfol || 0), time_on_ice_seconds: +(p.toiseconds || 0),
        pp_goals: +(p.skppg || 0), sh_goals: +(p.skshg || 0), gwg: +(p.skgwg || 0),
        blocked_shots: +(p.skbs || 0), interceptions: +(p.skinterceptions || 0),
        passes_completed: +(p.skpasses || 0), passes_attempted: +(p.skpassattempts || 0),
        shot_attempts: +(p.skshotattempts || 0), possession_seconds: +(p.skpossession || 0),
        penalties_drawn: +(p.skpenaltiesdrawn || 0), deflections: +(p.skdeflections || 0), saucer_passes: +(p.sksaucerpasses || 0),
        offense_rating: +(p.ratingOffense || 0), defense_rating: +(p.ratingDefense || 0), team_play_rating: +(p.ratingTeamplay || 0),
        is_goalie: isG,
        saves: isG ? +(p.glsaves || 0) : 0, shots_against: isG ? +(p.glshots || 0) : 0, goals_against: isG ? +(p.glga || 0) : 0,
        breakaway_shots: isG ? +(p.glbrkshots || 0) : 0, breakaway_saves: isG ? +(p.glbrksaves || 0) : 0,
        poke_checks: isG ? +(p.glpokechecks || 0) : 0,
        /* v3.81: the four goaltending stats the ratings engine (v3.49) reads. They were added to game_stats and
           backfilled on 2026-09-26, but never mapped here, so every goalie line imported from Sep 30 on had them
           null and every goaltender's rating was computed without them. */
        diving_saves: isG ? +(p.gldsaves || 0) : 0, shutout_periods: isG ? +(p.glsoperiods || 0) : 0,
        pen_shot_saves: isG ? +(p.glpensaves || 0) : 0, pen_shots_against: isG ? +(p.glpenshots || 0) : 0,
        shutout: isG && +(p.glga || 0) === 0 && +(p.glshots || 0) > 0,
        /* v3.88: EA's own flag for a player who left before the end of the session (Rule 4.3.6, stopCause) */
        left_early: String(p.player_dnf || "0") === "1"
      };
    });
    /* v3.06 — THE SCORE IS THE PLAYERS' GOALS, not EA's club `score`.
       On a clean game the two are identical: checked against all eleven full-length games of the
       first game night, every one agreed exactly. They part company on a DISCONNECTED session,
       where EA replaces the played score with its 3-0 did-not-finish placeholder. VAN vs DAL
       arrived as two sittings of 20 and 40 minutes; EA called them 3-0 and 3-0 while the players'
       own goals said 2-0 and 4-2, so the merged game was filed 3-3 (a tie, which Rule 4.1 does not
       allow) instead of 6-2 to Vancouver.
       Summing the goals is also what makes a merge arithmetically sound: two sittings of a game
       add up player by player, whereas two DNF placeholders add up to nonsense. `ea_score` is kept
       beside it so a disagreement can be reported rather than silently papered over. */
    const scored = players.reduce((n, p) => n + (p.goals || 0), 0);
    const eaScore = +(c.score || 0);
    /* v3.18: EA states a disconnect outright. winnerByDnf / winnerByGoalieDnf are set on the club
       AWARDED the did-not-finish win, and they are what turns `score` into the 3-0 placeholder
       above. Carried through as a second, independent witness to the clock: on the SEA v PIT
       sitting that was wrongly filed as a result, both flags were 1 and the clock read 2400. */
    const dnf = +(c.winnerByDnf || 0) === 1 || +(c.winnerByGoalieDnf || 0) === 1;
    /* v3.88: gfraw is EA's raw goal count. It equals the official score on every clean sitting in the archive (114 of
       114) and the players' goals on every disconnected one (38 of 38), and unlike the players' sum it counts a goal no
       player holds, such as one scored in a dropped player's place (Rule 4.3.6). */
    const gfraw = c.gfraw != null && c.gfraw !== "" ? +c.gfraw : null;
    return { ea_club_id: String(cid), name: c.details ? c.details.name : null,
             score: scored, ea_score: eaScore, score_disputed: scored !== eaScore, dnf, gfraw,
             goalie_dnf: +(c.winnerByGoalieDnf || 0) === 1,
             ppg: +(c.ppg || 0), ppo: +(c.ppo || 0), result: +(c.result || 0),
             /* v4.45: EA's own club shot count (commissioner, 2026-11-04, on the team shot numbers: "fix them"). The skaters'
                lines add up to about 11% less; this one agrees with what the other goaltender faced. Null if EA ever sends
                none, and the site then adds up the lines. */
             shots: c.shots != null && c.shots !== "" ? +c.shots : null, players };
  };
  const clubs = [club(clubIds[0]), club(clubIds[1])];
  /* v3.83 (commissioner, 2026-10-02: DET v NYI Oct 1 was filed 6-1; EA's official result, and the Islanders'
     goaltender, said 7-1). The players' goals stand in for the score ONLY on a disconnected sitting, where EA's
     club score is the 3-0 placeholder (v3.06). On a clean sitting EA's own score is the record: it counts a goal no
     player in the payload holds, an own goal or one scored by a player who left the lobby, and the players' sum
     would drop it. Never below the players' goals, and any disagreement is carried as `unattributed` so the
     filing tells the statistics desk (noteUnattributed). */
  const matchDnf = clubs.some((c) => c.dnf);
  for (const c of clubs) {
    const sum = c.score;
    c.goals_sum = sum;
    /* v3.88: on a disconnected sitting EA's raw count, never below the players' goals: a goal scored in a dropped
       player's place is kept there too (it was lost before, the placeholder being unusable) */
    c.score = matchDnf ? Math.max(c.gfraw || 0, sum) : Math.max(c.ea_score, sum);
    c.unattributed = matchDnf ? Math.max(0, (c.gfraw || 0) - sum) : c.ea_score - sum;
  }
  // EA's per-club `result` code: 1 = regulation win, 2 = regulation loss, 5 = OT win, 6 = OT loss.
  // CGHL plays continuous sudden-death OT and no shootout (Rule 4.1), so any non-regulation
  // finish is overtime. If either club reports 5 or 6, the game went to OT.
  const wentOt = clubs.some((c) => c.result === 5 || c.result === 6);
  return { ea_match_id: String(raw.matchId), et_day: etDayUnix(raw.timestamp), ts: +raw.timestamp || 0,
           clubs, went_ot: wentOt, dnf: clubs.some((c) => c.dnf) };
}

// ---- Merge the sittings of a disconnected game into one box score ----
//
// A mid-game disconnect produces TWO (or more) EA matches: the abandoned first sitting, then the
// fresh lobby in which the clubs replay the game under Rule 4.3 — the whole game, or a single
// period when the drop came early in the third. League rule (4.3 P2): however many sittings a
// game takes, they are ONE game record, and everything earned in the abandoned sitting counts in
// full. So the sittings are summed per player (per role, v4.11) and per club; the win/OT outcome comes from the
// FINAL sitting; a shutout is re-derived from the combined line (a goalie clean in the replay but
// scored on in the first sitting has no shutout); the per-game ratings are time-on-ice-weighted
// rather than summed. The game-winning goal cannot be attributed without goal timings, so it is
// zeroed rather than guessed.
/* ---- the fixture desk's on-demand EA lookups ----
   v4.34: through the bot's server (shared/ea-relay.cjs). The live transport that used to sit here (direct first,
   then a residential proxy) has been refused by Akamai since the proxy lapsed on 2026-09-05; only the Oracle VM
   reaches EA, so the desk files a request there and the browser waits for the answer (public.ea_lookup_state). */
const DB = { get: sbGet, send: sbSend };   // the relay's service-role pair

/* EA's toiseconds runs on the DISPLAYED 20-minute clock: 3600 for a full regulation game, more in
   overtime, less when the game ended early (a disconnection or a quit). See shared/game-window.cjs;
   the old value here (720, the real-time length of the league's four-minute periods) meant no real
   sitting ever read as unfinished, so the lag-out merge could never fire. */
const REGULATION_S = FULL_GAME_CLOCK_S;
const RESUME_WINDOW_S = 3 * 3600;         // sittings further apart than this are not one game
const SITTING_CAP_S = Math.round(REGULATION_S * 1.5);   // longer than a game plus a long overtime is not a sitting

function segElapsed(seg) {
  // the longest time-on-ice in a segment is how long that sitting actually ran
  return seg.clubs.reduce((m, c) => c.players.reduce((m2, p) => Math.max(m2, p.time_on_ice_seconds || 0), m), 0);
}

/* v3.53 — WHEN A GAME IS A RESULT. One test, shared by the automatic import, the continuation merge,
   the manual merge and the abandoned-game sweep, so they can never disagree about whether a game is over.
   Commissioner, 2026-09-28 (Q18): "Once it reaches a full game but keep in mind there may be a simulated
   overtime played so if a game comes back over the 60 minutes had is only a 1 goal game, that probably
   means it was an overtime win. Flag any games that go over the 60 minutes but is more than a 1 goal
   game to staff." And (go-ahead #9): "the 2nd game may run long if they need to play an overtime."
     finished    the clock reached a full game (or EA says overtime) AND the score is not level. This
                 league has no ties (Rule 4.1), so a game level after sixty minutes is an overtime
                 disconnection waiting for its overtime reload (Q20), not a result.
     wentOt      EA's own overtime flag, or: past sixty minutes and decided by exactly one goal
                 (inferredOt), because the reload that played the overtime is an ordinary game to EA.
     overlong    past sixty minutes and decided by more than one goal: filed, and put in front of
                 statistics staff.
   v4.50: the manual merge (the Stats manager, leagueMerge) no longer follows `finished`. A filing by hand is a ruling
   (Rule 4.3.3): a decided score files final at any clock, and only a level score is held (Rule 4.1). The desk still
   reads this function for the score, the clock, overtime and overlong; the automatic import, the continuation merge
   and the abandoned-game sweep still share `finished`. */
const EARLY_RESTART_S = 600;   // Q19: stopped inside the first ten minutes of the first period = restart from the beginning
/* v3.88: THE FINAL FIVE MINUTES (Rule 4.3.6). Commissioner, 2026-10-07: "any disconnects after 5 minutes remaining in
   the 3rd period is to finish out the game with no reloading. Make sure to have the api track any points from the players
   that lag out as well if possible." And: "the only reason a game would end early is if someone either lagged out
   individually or if they manually quit." And, when a drop ends the game anyway: "Reload the time left, usual penalty."
   What EA does (the archive, Sep 24 to Oct 7): a SKATER who drops usually leaves the session running; EA keeps his line,
   flagged player_dnf, with everything he did before he left, and normalizeMatch credits it like any other line (all 38
   dropped players' lines are in the box scores with their points). A GOALTENDER who drops ends the session on the spot
   (all 17 archived goalie drops; the other club gets winnerByGoalieDnf), and now and then a skater's drop does too. So:
     played out      a drop that leaves the session running needs nothing from the importer: the game reaches sixty
                     minutes and files like any other;
     game-ending     a drop that ends the session (stopCause goalie/player): the clubs reload the TIME LEFT, so the
                     game is held for that reload exactly as before, and the reload, ended by hand on a fast clock,
                     gets CLOCK_SLACK_S either side of sixty minutes (sittingsState);
     club left       a whole club flagged at the final clock, or nobody flagged: the game stopped in the final five
                     minutes with no drop to explain it, so the league office rules on it. It is held, the officials
                     are told at once, and a reload that comes anyway is combined as played but NOT published; the
                     office publishes it or rules otherwise. (A club that lost a player just before the final five
                     minutes and reached its whistle inside them looks the same, which is why a person decides.)
   Only games scheduled from Thursday, October 8 (Eastern) on: earlier games were played under the old rule. */
const THIRD_START_S = 2400;          // 40:00 on EA's displayed clock: the third period begins
const FINAL_STRETCH_S = 300;         // the final five minutes of regulation
const CLOCK_SLACK_S = 60;            // a reload of the time left lands this far either side of sixty minutes
const FINAL_STRETCH_FROM_MS = Date.parse("2026-10-08T04:00:00Z");   // midnight Eastern, Thursday, October 8
const inFinalStretch = (secs) => secs >= REGULATION_S - FINAL_STRETCH_S && secs < REGULATION_S;
const clockLeft = (secs) => { const left = Math.max(0, REGULATION_S - Math.round(secs)); return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`; };
const finalStretchApplies = (game) => Date.parse((game && game.scheduled_at) || 0) >= FINAL_STRETCH_FROM_MS;

/* v3.88: where on the game clock a run of sittings stands. The sittings' clocks add up, except after a stop in the
   first five minutes of the third: Rule 4.3.6 replays that whole period as a new one, so the next sitting starts the
   third again at 40:00, not where play stopped. (The raw sum would run up to five minutes ahead of the real clock.) */
function gameClock(sittings) {
  const ps = sittings.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0));
  let pos = 0;
  ps.forEach((p, i) => {
    if (i > 0 && pos > THIRD_START_S && pos <= THIRD_START_S + FINAL_STRETCH_S) pos = THIRD_START_S;
    pos += segElapsed(p);
  });
  return pos;
}

/* v3.88: why a sitting stopped before the end of regulation, from EA's own flags.
     club_left   every player of one club flagged player_dnf: the club left the game (a goalie drop flags only him);
     goalie      EA set winnerByGoalieDnf (on the OTHER club), or the one goaltender flagged at the final clock. EA
                 often flags a second player at that same moment (5 of the 16 archived goalie drops), so its club flag
                 is read first;
     player      one skater flagged at the final clock, or EA set winnerByDnf with somebody flagged there;
     unknown     nothing flagged: no disconnection explains the stop. */
function stopCause(norm) {
  if (!norm || !norm.clubs) return { kind: "unknown" };
  const clock = segElapsed(norm);
  for (const c of norm.clubs) if (c.players.length && c.players.every((p) => p.left_early)) return { kind: "club_left", club: c.ea_club_id };
  const atEnd = norm.clubs.flatMap((c) => c.players.filter((p) => p.left_early && clock - (p.time_on_ice_seconds || 0) <= 3)
    .map((p) => ({ club: c.ea_club_id, who: p.gamertag || null, goalie: !!p.is_goalie })));
  const gWin = norm.clubs.find((c) => c.goalie_dnf);
  if (gWin) {
    const g = atEnd.find((p) => p.goalie && p.club !== gWin.ea_club_id) || atEnd.find((p) => p.goalie);
    const other = norm.clubs.find((c) => c.ea_club_id !== gWin.ea_club_id);
    return { kind: "goalie", club: g ? g.club : (other ? other.ea_club_id : null), who: g ? g.who : null };
  }
  const goalies = atEnd.filter((p) => p.goalie);
  if (goalies.length === 1) return { kind: "goalie", club: goalies[0].club, who: goalies[0].who };
  if (atEnd.length === 1) return { kind: "player", club: atEnd[0].club, who: atEnd[0].who };
  if (atEnd.length && norm.clubs.some((c) => c.dnf)) return { kind: "player", club: atEnd[0].club, who: null };
  return { kind: "unknown" };
}

/* v3.88: the hold reason for a game that stopped inside the final five minutes, shared by every hold (the import, a
   restart, a merge, a club's attach). null when the game did not stop there, or was played before the rule. */
function finalStretchHold(game, st) {
  if (!st || st.reachedFull || !finalStretchApplies(game) || !inFinalStretch(st.total)) return null;
  const cause = stopCause(st.last), left = clockLeft(st.total);
  if (cause.kind === "goalie" || cause.kind === "player")
    return { office: false, cause, left,
      why: `${cause.kind === "goalie" ? "the goaltender" : "a player"}${cause.who ? " (" + cause.who + ")" : ""} disconnected with ${left} left in the third and EA ended the game: waiting for the reload of the time left, with the usual penalty (Rule 4.3.6)` };
  return { office: true, cause, left,
    why: `stopped with ${left} left in the third ${cause.kind === "club_left" ? "when a club left the game" : "with no disconnection flagged"}: a disconnection in the final five minutes is played out, so the league office rules on it (Rule 4.3.6)` };
}

function sittingsState(sittings) {
  const ps = sittings.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const last = ps[ps.length - 1];
  const raw = ps.reduce((a, p2) => a + segElapsed(p2), 0);
  const total = gameClock(ps);   // v3.88: the game clock, which equals the raw sum unless the third was replayed whole
  const merged = ps.length > 1 ? mergeSegments(ps) : ps[0];
  if (!merged || merged.error || !merged.clubs || merged.clubs.length !== 2)
    return { error: (merged && merged.error) || "unreadable sittings", total, raw, last, finished: false };
  const margin = Math.abs((merged.clubs[0].score || 0) - (merged.clubs[1].score || 0));
  /* v3.88: the reload of the time left after a game-ending drop in the final five minutes (Rule 4.3.6) is ended by hand
     on a clock running about five times real time, so it lands a little either side of sixty minutes: a few seconds
     over is not an overtime, and a few seconds short is still the end of regulation when the clubs ended it (not when
     another drop did; that one is reloaded again). Granted ONCE, to the sitting that completes regulation: a sitting
     after a game already level at the end of regulation is its overtime, read as one. */
  const stPrior = ps.length > 1 ? sittingsState(ps.slice(0, -1)) : null;
  const lateReload = !!stPrior && !stPrior.error && !stPrior.reachedFull && inFinalStretch(stPrior.total)
    && segElapsed(last) <= FINAL_STRETCH_S + CLOCK_SLACK_S;
  const lastCause = lateReload ? stopCause(last).kind : null;
  const short = lateReload && segElapsed(last) > 0 && lastCause !== "goalie" && lastCause !== "player" ? CLOCK_SLACK_S : 0;
  const slack = lateReload ? CLOCK_SLACK_S : 0;
  const reachedFull = total >= REGULATION_S - short || segElapsed(last) >= REGULATION_S || !!last.went_ot;
  const eaOt = !!merged.went_ot;
  const inferredOt = !eaOt && total > REGULATION_S + slack && margin === 1;
  return { total, raw, last, merged, margin, level: margin === 0, reachedFull, lateReload,
           finished: reachedFull && margin > 0, wentOt: eaOt || inferredOt, inferredOt,
           overlong: total > REGULATION_S + slack && margin > 1 };
}

/* The staff hear about a result the clock had to decide (an inferred overtime) and about a game that
   ran past sixty minutes by more than a goal. Best effort: the filing already stands. */
async function noteGameLength(game, st, summary) {
  if (!st || (!st.inferredOt && !st.overlong)) return;
  let fx = "a league game";
  try {
    const t = await sbGet(`teams?id=in.(${game.home_team_id},${game.away_team_id})&select=id,code`);
    const code = (id) => ((t || []).find((x) => x.id === id) || {}).code || "?";
    fx = `${code(game.away_team_id)} @ ${code(game.home_team_id)}`;
  } catch { /* the name is a courtesy */ }
  const mins = Math.round(st.total / 60);
  const [a, b] = st.merged.clubs.map((c) => c.score || 0);
  const score = `${Math.max(a, b)}-${Math.min(a, b)}`;
  (summary.warnings = summary.warnings || []);
  if (st.inferredOt) {
    summary.warnings.push({ game_id: game.id, warning: `filed as an overtime result: ${mins} minutes of play, decided by one goal` });
    await tellStaff(`\u2139\ufe0f **Overtime read from the clock** \u00b7 ${fx}: the sittings add up to ${mins} minutes and the game was decided ${score}, by one goal, so it is filed as an overtime result (Rule 4.3). If it was decided in regulation, correct it on the game's Game desk (Staff Desk, Games).`);   /* v6.13 (mirror-record-v4): the Season 2 site has no page named Stats manager; a game is worked from its Game desk */
  }
  if (st.overlong) {
    summary.warnings.push({ game_id: game.id, warning: `ran ${mins} minutes and was decided by ${st.margin} goals; statistics staff were flagged` });
    const body = `${fx} ran ${mins} minutes of game clock and was decided ${score}. A game that goes past sixty minutes should be a one-goal overtime result (Rule 4.3), so a sitting may have been a full replay rather than the rest of the game. Check the sittings on the game's Game desk.`;   /* v6.13: was "in the Stats manager" */
    await tellStaff(`\u26a0\ufe0f **Past 60 minutes by more than a goal** \u00b7 ${body}`);
    try { await sbRpc("notify_department", { p_dept: "statistics", p_type: "flag", p_title: "A game ran past 60 minutes by more than a goal", p_body: body, p_view: "game", p_param: game.id }); }
    catch (e) { console.warn("overlong flag bell failed:", String((e && e.message) || e)); }
  }
}

/* v3.88: the officials hear at once about a game the league office has to rule on under Rule 4.3.6. Best effort,
   like every note here: the hold already stands. kind "stopped": it stopped in the final five minutes with no
   game-ending drop to explain it. kind "reload": a reload came after such a stop; it is combined as played and held. */
async function noteFinalStretch(game, kind, fsh, hs, as, summary) {
  let code = () => "?";
  try {
    const t = await sbGet(`teams?id=in.(${game.home_team_id},${game.away_team_id})&select=id,code`);
    code = (id) => ((t || []).find((x) => x.id === id) || {}).code || "?";
  } catch { /* the names are a courtesy */ }
  const fx = `${code(game.away_team_id)} @ ${code(game.home_team_id)}`;
  const score = `${code(game.away_team_id)} ${as}, ${code(game.home_team_id)} ${hs}`;
  const how = fsh.cause && fsh.cause.kind === "club_left" ? "a club left the game" : "EA flagged no disconnection that ended it";
  (summary.warnings = summary.warnings || []).push({ game_id: game.id,
    warning: kind === "stopped" ? `stopped with ${fsh.left} left in the third (${how}); held for the league office (Rule 4.3.6)` : `reloaded after a stop with ${fsh.left} left in the third (${how}); combined as played and held for the league office (Rule 4.3.6)` });
  const text = kind === "stopped"
    ? `⏱️ **Stopped in the final five minutes** · ${fx}: the game ended with ${fsh.left} left in the third (${score}), and ${how}. A disconnection in the final five minutes is played out, and one that ends the game is reloaded for the time left (Rule 4.3.6), so this one is yours to rule on: check the clubs' reports. If the disconnection came before the final five minutes, a reload is due as usual. The game is held. If a club goes on to another opponent first, it is filed as an unfinished game (Rule 4.3.9).`
    : `🔁 **Reloaded after a stop in the final five minutes** · ${fx}: the game stopped with ${fsh.left} left in the third (${how}) and the clubs reloaded. The sittings are combined as played (${score}) but NOT published: under Rule 4.3.6 the league office rules on a stop like this. Publish it, or rule otherwise, on the game's Game desk (Staff Desk, Games).`;   /* v6.13: was "in Control Center, Stats manager" */
  try { await tellStaff(text); } catch (e) { console.warn("final-stretch note failed:", String((e && e.message) || e)); }
  /* durable: the officiating desk's bell, so the ruling does not hang on one Discord post */
  try {
    await sbRpc("notify_department", { p_dept: "officiating", p_type: "flag",
      p_title: kind === "stopped" ? "A game stopped in the final five minutes" : "A reload after a final-five stop is held for a ruling",
      p_body: text.replace(/^\S+ \*\*[^*]+\*\* \u00b7 /, "").replace(/\*\*/g, ""), p_view: "game", p_param: game.id });
  } catch (e) { console.warn("final-stretch bell failed:", String((e && e.message) || e)); }
}

/* v3.83 — a clean sitting whose official score and players' goals disagree is filed on EA's score (normalizeMatch);
   the goal no player holds is a question for the statistics desk (an own goal, or a player who left the lobby), so
   say which game and how many. Never fails a filing: the record is already right. */
async function noteUnattributed(game, homeClub, awayClub, summary) {
  const off = [[game.home_team_id, homeClub], [game.away_team_id, awayClub]].filter(([, c]) => c && c.unattributed);
  if (!off.length) return;
  let code = () => "?";
  try {
    const t = await sbGet(`teams?id=in.(${game.home_team_id},${game.away_team_id})&select=id,code`);
    code = (id) => ((t || []).find((x) => x.id === id) || {}).code || "?";
  } catch { /* the name is a courtesy */ }
  const what = off.map(([tid, c]) => `${code(tid)} ${c.score} on EA's record, ${c.goals_sum != null ? c.goals_sum : c.score - c.unattributed} by its players`).join("; ");
  (summary.warnings = summary.warnings || []).push({ game_id: game.id, warning: `filed on EA's official score; goals no player holds: ${what}` });
  try {
    await tellStaff(`\u2139\ufe0f **A goal no player holds** \u00b7 ${code(game.away_team_id)} @ ${code(game.home_team_id)}: filed on EA's official score (${what}). Usually an own goal or a player who left the lobby. The box score lines are EA's as sent. Check it on the game's Game desk (Staff Desk, Games) if it looks wrong.`);   /* v6.13: was "in Control Center, Stats manager" */
  } catch (e) { console.warn("unattributed-goal note failed:", String((e && e.message) || e)); }
}

/* v4.37: Rule 4.6 reads a fixture by SIDE: each club's own EA club plus every club recorded for it in THAT game
   (game_club_substitutions), so a game lagged out under a club's own EA club and resumed under a borrowed one, or played
   under borrowed clubs throughout, is one game between the same two sides. One definition for the desk's merge
   (leagueMerge), the importer's resume and restart (ingestContinuation) and the abandoned-game sweep (closeOutAbandoned). */
function fixtureSides(home, away, subs) {
  const ids = (t) => new Set(t ? [t.ea_club_id].concat((subs || []).filter((x) => x.team_id === t.id).map((x) => x.ea_club_id))
    .filter((x) => x != null).map(String) : []);
  return { home: ids(home), away: ids(away) };
}
/* the sittings with every club relabeled "H" or "A" by side, for mergeSegments and sittingsState (which pair clubs by
   id); the archive keeps the real ids. A club on neither side keeps its id, or what `other` names it. */
function bySide(norms, sides, other) {
  const lab = (id) => (sides.home.has(String(id)) ? "H" : sides.away.has(String(id)) ? "A" : other ? other(String(id)) : String(id));
  return norms.map((n) => Object.assign({}, n, { clubs: n.clubs.map((c) => Object.assign({}, c, { ea_club_id: lab(c.ea_club_id) })) }));
}

function mergeSegments(segments) {
  const segs = segments.slice().sort((a, b) => a.ts - b.ts);
  const last = segs[segs.length - 1];
  const ids = segs[0].clubs.map((c) => c.ea_club_id).sort();
  for (const sg of segs) {
    const here = sg.clubs.map((c) => c.ea_club_id).sort();
    if (here[0] !== ids[0] || here[1] !== ids[1]) return { error: "segments are not between the same two clubs" };
  }
  const outClubs = segs[0].clubs.map((c0) => {
    const cid = c0.ea_club_id;
    const parts = segs.map((sg) => sg.clubs.find((c) => c.ea_club_id === cid));
    /* v4.11 (Rule 6.1): the sittings add up per player AND ROLE. A player who skated in one sitting and played goal in
       another keeps a skating line and an in-goal line for the game, each summed from the sittings played that way.
       They used to be summed into ONE line flagged as a goalie's (either sitting in goal made it one), so the skating
       goals and assists sat on a goalie line that every reader counts as goaltending only, and were never shown. */
    const players = new Map();
    for (const part of parts) {
      for (const p of part.players) {
        const key = `${p.ea_player_id}|${p.is_goalie ? "G" : "S"}`;
        const prev = players.get(key);
        if (!prev) { players.set(key, { ...p, _toiW: [(p.time_on_ice_seconds || 0)], _rat: [[p.offense_rating, p.defense_rating, p.team_play_rating]] }); continue; }
        for (const k of ["goals","assists","shots","hits","pim","plus_minus","takeaways","giveaways",
                         "faceoffs_won","faceoffs_lost","time_on_ice_seconds","pp_goals","sh_goals",
                         "blocked_shots","interceptions","passes_completed","passes_attempted",
                         "shot_attempts","possession_seconds","penalties_drawn","deflections",
                         "saucer_passes","saves","shots_against","goals_against",
                         "breakaway_shots","breakaway_saves","poke_checks",
                         "diving_saves","shutout_periods","pen_shot_saves","pen_shots_against"]) prev[k] = (prev[k] || 0) + (p[k] || 0);
        // the segment the player skated longest in (in this role) names the position and the latest gamertag wins
        if ((p.time_on_ice_seconds || 0) > Math.max(...prev._toiW)) prev.position = p.position;
        if (p.gamertag) prev.gamertag = p.gamertag;
        prev._toiW.push(p.time_on_ice_seconds || 0);
        prev._rat.push([p.offense_rating, p.defense_rating, p.team_play_rating]);
      }
    }
    const merged = [...players.values()].map((p) => {
      const w = p._toiW, tot = w.reduce((a, b) => a + b, 0);
      const wavg = (idx) => tot ? Math.round(p._rat.reduce((a, r, i) => a + (r[i0(idx)] || 0) * w[i], 0) / tot) : (p._rat[0][i0(idx)] || 0);
      function i0(n){ return n; }
      p.offense_rating = wavg(0); p.defense_rating = wavg(1); p.team_play_rating = wavg(2);
      p.gwg = 0;                                            // not attributable across segments
      p.shutout = !!p.is_goalie && (p.goals_against || 0) === 0 && (p.shots_against || 0) > 0;
      delete p._toiW; delete p._rat;
      return p;
    });
    return {
      ea_club_id: cid, name: parts.map((x) => x.name).filter(Boolean).pop() || null,
      score: parts.reduce((a, x) => a + (x.score || 0), 0),
      unattributed: parts.reduce((a, x) => a + (x.unattributed || 0), 0),
      ppg: parts.reduce((a, x) => a + (x.ppg || 0), 0),
      ppo: parts.reduce((a, x) => a + (x.ppo || 0), 0),
      shots: parts.some((x) => x.shots == null) ? null : parts.reduce((a, x) => a + x.shots, 0),   // v4.45: every sitting added together
      result: parts[parts.length - 1].result,
      players: merged
    };
  });
  return {
    ea_match_id: segs[0].ea_match_id,      // the fixture keeps the FIRST sitting's id
    et_day: segs[0].et_day, ts: last.ts,
    clubs: outClubs,
    went_ot: last.clubs.some((c) => c.result === 5 || c.result === 6),   // only the final sitting can end in OT
    merged_from: segs.map((sg) => sg.ea_match_id)
  };
}

// ---- Resolve an EA roster entry to one of our profiles (best effort) ----
/* KEEP IN SYNC with fuzzyProfile in pickup-import.js — same squashed-pattern fallback, same
   refuse-on-ambiguity rule. The exact matchers below die on a single space of drift between the
   EA box-score name and whatever the player typed at signup; this catches the drift without ever
   guessing between two candidates. */
async function fuzzyProfile(gt) {
  const toks = gt.split(/\s+/).filter(Boolean);
  if (!toks.length) return null;
  /* v2.99: escape the LIKE metacharacters in each TOKEN, then join with `*`. `*` is the wildcard
     this step exists to use; `_` is one by accident, and gamertags are full of underscores, so
     "Dangle_47" matched "DangleX47" here exactly as the exact-match steps were fixed not to.
     A single wrong match is the worst outcome available: the stat line is welded to the wrong
     human, and the unrostered-player check downstream sees a rostered player and stays quiet. */
  const escTok = (t) => t.replace(/([\\%_])/g, "\\$1");
  for (const pat of [toks.map(escTok).join("*"), `*${toks.map(escTok).join("*")}*`]) {
    const q = encodeURIComponent(pat);
    /* v3.02: discord_username is gone from here. A Discord handle is not evidence about who was
       in an EA lobby, and it is the one field a member can change at will without telling the
       league. The three that remain are all in-game identities. */
    /* v5.36: never a deleted record ("Former member" contains "Member" and "Former"); a re-filed game's exact name still
       links by the exact steps above (review 2026-12-11) */
    const rows = await sbGet(`profiles?or=(ea_id.ilike.${q},platform_gamertag.ilike.${q},gamertag.ilike.${q})&deleted_at=is.null&select=id&limit=2`);
    const ids = [...new Set((rows || []).map((r) => r.id))];
    if (ids.length === 1) return ids[0];
    if (ids.length > 1) return null;   // ambiguous — a looser pattern can only get MORE ambiguous
  }
  return null;
}

/* The EA name as the exact-match steps see it. `*` is PostgREST's LIKE wildcard, `%,()` and `"`
   are its filter syntax — none of them belongs in a gamertag, and one in a pattern would either
   widen the match or break the query. Both lookup sources clean the name the same way, so a
   player resolves identically whether he is looked up alone or with his whole box score. */
const cleanTag = (gamertag) => String(gamertag || "").replace(/[%,()*"]/g, "").trim();
/* `_` is a single-character WILDCARD in LIKE/ILIKE, and gamertags are full of underscores:
   "Dangle_47" matched "DangleX47" just as happily. The exact-match steps escape the
   metacharacters and refuse when two people match rather than taking whichever row the database
   happened to return first — a stat line welded to the wrong human is nearly impossible to spot
   later. */
const likeSafe = (v) => v.replace(/([\\%_])/g, "\\$1");
const uniq = (xs) => [...new Set(xs)];

/* The three exact-match lookups, asked ONE PLAYER AT A TIME. This is the source for a lone
   resolve (the exported resolveProfile, the tests); a whole box score uses gameLookups below. */
function liveLookups(seasonId) {
  return {
    // 1) prior link by EA persona id
    prior: async (eaPlayerId) => {
      const prev = await sbGet(`game_stats?ea_player_id=eq.${encodeURIComponent(eaPlayerId)}&profile_id=not.is.null&select=profile_id&limit=1`);
      return prev[0] ? prev[0].profile_id : null;
    },
    // 2) site gamertag — exact (case-insensitive), and never a guess between two people
    gamertag: async (gt) =>
      uniq(((await sbGet(`profiles?gamertag=ilike.${encodeURIComponent(likeSafe(gt))}&select=id&limit=2`)) || []).map((r) => r.id)),
    // v3.04: EA's own persona id, held on the profile. The ONLY identifier in an EA payload that
    //    is not a display name, so it is asked before every name.
    profilePersona: async (eaPlayerId) =>
      uniq(((await sbGet(`profiles?ea_player_id=eq.${encodeURIComponent(String(eaPlayerId))}&select=id&limit=2`)) || []).map((r) => r.id)),
    // the EA ID on the member's own profile — the field Settings writes and registration
    //    requires. v3.02: this was missing from the exact chain entirely; a box-score name is an
    //    EA identity, so it belongs here and it belongs before the site name.
    profileEaId: async (gt) =>
      uniq(((await sbGet(`profiles?ea_id=ilike.${encodeURIComponent(likeSafe(gt))}&select=id&limit=2`)) || []).map((r) => r.id)),
    // 4) EA id captured at signup for this season — same rule
    regEaId: async (gt) => seasonId
      ? uniq(((await sbGet(`season_registrations?season_id=eq.${seasonId}&ea_id=ilike.${encodeURIComponent(likeSafe(gt))}&select=profile_id&limit=2`)) || []).map((r) => r.profile_id))
      : [],
  };
}

/* The same three lookups, prefetched for a WHOLE GAME'S roster in one query each and answered
   from memory. Twelve players used to cost up to thirty-six round trips of the same three
   queries; now a box score costs at most three, and each is fetched only the first time a
   player needs that step (a roster of returning players never asks for gamertags at all). The
   ILIKE-or list keeps step 2 and 3 case-insensitive exactly as the per-player query is — a plain
   `in.()` would be case-sensitive, and EA's spelling of a tag and the site's often differ only
   there. Rows come back for the whole list, so each is attributed to its name in memory by
   case-folded equality; the ambiguity rule (two people → nobody) is applied per name, as before. */
function gameLookups(entries, seasonId) {
  const eaIds = uniq(entries.map((e) => e.ea_player_id).filter(Boolean).map(String));
  const names = uniq(entries.map((e) => cleanTag(e.gamertag)).filter(Boolean));
  const orIlike = (col, vals) => `or=(${vals.map((v) => `${col}.ilike.${encodeURIComponent(likeSafe(v))}`).join(",")})`;
  const groupByName = (rows, nameCol, idCol) => {
    const m = new Map();
    for (const r of rows || []) {
      const k = String(r[nameCol] || "").toLowerCase();
      if (!m.has(k)) m.set(k, new Set());
      m.get(k).add(r[idCol]);
    }
    return m;
  };
  let priorP = null, tagP = null, regP = null, profEaP = null, personaP = null;
  return {
    prior: async (eaPlayerId) => {
      if (!eaIds.length) return null;
      priorP ||= sbGet(`game_stats?ea_player_id=in.(${eaIds.map(encodeURIComponent).join(",")})&profile_id=not.is.null&select=ea_player_id,profile_id`)
        .then((rows) => {
          const m = new Map();   // first row per persona, as the per-player limit=1 query took it
          for (const r of rows || []) if (!m.has(String(r.ea_player_id))) m.set(String(r.ea_player_id), r.profile_id);
          return m;
        });
      return (await priorP).get(String(eaPlayerId)) || null;
    },
    gamertag: async (gt) => {
      if (!names.length) return [];
      tagP ||= sbGet(`profiles?${orIlike("gamertag", names)}&select=id,gamertag`).then((rows) => groupByName(rows, "gamertag", "id"));
      return [...((await tagP).get(gt.toLowerCase()) || [])];
    },
    profilePersona: async (eaPlayerId) => {
      if (!eaIds.length) return [];
      personaP ||= sbGet(`profiles?ea_player_id=in.(${eaIds.map(encodeURIComponent).join(",")})&select=id,ea_player_id`)
        .then((rows) => {
          const m = new Map();
          for (const r of rows || []) {
            const k = String(r.ea_player_id);
            if (!m.has(k)) m.set(k, new Set());
            m.get(k).add(r.id);
          }
          return m;
        });
      return [...((await personaP).get(String(eaPlayerId)) || [])];
    },
    profileEaId: async (gt) => {
      if (!names.length) return [];
      profEaP ||= sbGet(`profiles?${orIlike("ea_id", names)}&select=id,ea_id`).then((rows) => groupByName(rows, "ea_id", "id"));
      return [...((await profEaP).get(gt.toLowerCase()) || [])];
    },
    regEaId: async (gt) => {
      if (!seasonId || !names.length) return [];
      regP ||= sbGet(`season_registrations?season_id=eq.${seasonId}&${orIlike("ea_id", names)}&select=profile_id,ea_id`).then((rows) => groupByName(rows, "ea_id", "profile_id"));
      return [...((await regP).get(gt.toLowerCase()) || [])];
    },
  };
}

/* The lookup chain — one implementation, whichever source feeds it. `cache` spans the caller's
   batch (keyed by season + persona, so a batch that straddles two seasons cannot cross-link);
   `src` is gameLookups for a whole box score, or the per-player live source when omitted. */
async function resolveProfile(entry, seasonId, cache, src) {
  const key = `${seasonId || ""}|${entry.ea_player_id}`;
  if (cache.has(key)) return cache.get(key);
  const L = src || liveLookups(seasonId);
  let pid = null;
  const gt = cleanTag(entry.gamertag);
  if (gt) {
    /* v3.02 (commissioner, game night 1): "make sure you are tracking player EA IDs instead of
       using their discord usernames". A box-score name is an EA identity, so it is matched against
       EA identities FIRST and against site or Discord names only after. The old order asked the
       site gamertag second and the EA ID third, which is how "Lokharov l14l" resolved to a
       duplicate, unrostered profile whose gamertag happened to match, while the rostered profile
       carrying ea_id "Lokharovl14l" was never reached. Verified against the whole of game night
       one: that was the only name where the two disagreed, and nobody resolved by Discord name
       alone. */
    // 1) EA's persona id, recorded on the profile. v3.04: the one identifier EA sends that is not
    //    a display name. Once learned (below) a member matches on it forever, whatever he renames
    //    himself to and whatever he typed into the EA ID box.
    const byPersona = await L.profilePersona(entry.ea_player_id);
    if (byPersona.length === 1) pid = byPersona[0];
    // 2) the same persona seen in an earlier box score (covers anyone linked before the column existed)
    if (!pid) pid = await L.prior(entry.ea_player_id);
    // 3) the EA ID on the member's profile
    if (!pid) {
      const ids = await L.profileEaId(gt);
      if (ids.length === 1) pid = ids[0];
    }
    // 4) the EA ID captured at signup for this season
    if (!pid && seasonId) {
      const ids = await L.regEaId(gt);
      if (ids.length === 1) pid = ids[0];
    }
    // 5) only now the site gamertag — exact, and never a guess between two people
    if (!pid) {
      const ids = await L.gamertag(gt);
      if (ids.length === 1) pid = ids[0];
    }
    // 6) squashed-pattern fallback across the names a player is known by IN GAME
    if (!pid) pid = await fuzzyProfile(gt);
  }
  cache.set(key, pid);
  return pid;
}

// ---- Archive every match + attempt outcome. EA's API only returns each club's few most
// recent matches, so a payload that isn't archived ages out of EA history forever. The log
// makes every payload replayable (commissioner re-ingest) and every failure visible.
async function logAttempt(norm, raw, status, reason, gameId) {
  try {
    await sbSend("POST", "ea_ingest_log?on_conflict=ea_match_id", [{
      ea_match_id: norm.ea_match_id, payload: raw, et_day: norm.et_day,
      ea_club_ids: norm.clubs.map((c) => c.ea_club_id),
      status, reason: reason || null, game_id: gameId || null,
      last_attempt_at: new Date().toISOString()
    }], "resolution=merge-duplicates,return=minimal");
    return true;
  } catch (e) { console.log("ea_ingest_log write failed:", String(e.message || e)); return false; }
}
/* Status-only touch for a match whose payload is ALREADY archived. EA re-serves the same recent
   matches on every poll, so the dedupe path would re-upload a full match body dozens of times per
   game; this sends the status columns only.

   v3.08 — this used to be an UPSERT on the match id, chosen over a PATCH because a PATCH on a row
   that is not there affects nothing and says nothing. THE UPSERT NEVER ONCE WORKED. `payload` is
   NOT NULL with no default, and Postgres checks NOT NULL against the proposed tuple BEFORE the
   ON CONFLICT arbiter resolves to an UPDATE — so an upsert that omits payload dies with 23502
   even though the row exists and would only have been updated. The throw was caught and logged,
   so every status after the first archive was lost in silence: on game night one all ten imported
   games sat at `unmatched`, which is what the statistics desk reads as "EA import needs a match",
   and the merge dedupe (which looks for `merged`) could have merged a lag-out sitting twice.

   So: PATCH, and then actually look. An UPDATE that matches no row comes back 200 with an empty
   array and no error, which is a false success — the representation is what tells the two apart.
   When the row is genuinely missing the caller is told, and `archive` falls back to a full insert
   on the next pass because the batch prefetch counts only rows WITH a payload as archived. */
async function touchAttempt(eaMatchId, status, reason, gameId) {
  try {
    const r = await fetch(
      `${SB_URL}/rest/v1/ea_ingest_log?ea_match_id=eq.${encodeURIComponent(eaMatchId)}`,
      { method: "PATCH", headers: sbHeaders({ Prefer: "return=representation" }),
        body: JSON.stringify({ status, reason: reason || null, game_id: gameId || null,
                               last_attempt_at: new Date().toISOString() }) });
    if (!r.ok) {
      console.warn(`ea_ingest_log touch failed: ${r.status} ${(await r.text()).slice(0, 200)}`);
      return false;
    }
    const back = await r.json().catch(() => []);
    if (Array.isArray(back) && back.length) return true;
    console.warn(`ea_ingest_log touch matched no row for match ${eaMatchId} — its archive row is missing`);
    return false;
  } catch (e) { console.warn("ea_ingest_log touch failed:", String(e.message || e)); return false; }
}

/* ---- The batch context: what the archive and the schedule already know about every match in
   this delivery, fetched ONCE per batch instead of once (or twice) per match. Two prefetches
   replace two lookups per match, and a match that is already filed then costs nothing further —
   on a game night EA re-serves each club's last few matches on every ~2-minute poll, and nearly
   all of them are already done.
     filed    ea_match_id → game id, from games.ea_match_id (the dedupe the whole pipeline keys on)
     log      ea_match_id → {status, game_id} for every match whose PAYLOAD is archived. A row with
              no payload is not an archive (see touchAttempt), so it is deliberately not counted.
     profiles the resolveProfile cache, batch-wide — a replay sitting shares its roster with the
              first sitting, and the same twelve players play every game of a series.
   Kept current as the batch writes (a filing adds itself to `filed` and `log`), so a match that
   is delivered twice in one body is still filed once. Built for a single match when a caller
   (the commissioner re-ingest, the tests) runs ingestOne on its own. ---- */
async function batchContext(norms) {
  const ctx = { filed: new Map(), log: new Map(), profiles: new Map() };
  const ids = uniq((norms || []).map((n) => n && n.ea_match_id).filter(Boolean).map(String));
  if (!ids.length) return ctx;
  const q = ids.map(encodeURIComponent).join(",");
  const [games, logRows] = await Promise.all([
    sbGet(`games?ea_match_id=in.(${q})&select=id,ea_match_id`),
    sbGet(`ea_ingest_log?ea_match_id=in.(${q})&payload=not.is.null&select=ea_match_id,status,game_id`)
  ]);
  for (const g of games || []) ctx.filed.set(String(g.ea_match_id), g.id);
  for (const r of logRows || []) ctx.log.set(String(r.ea_match_id), { status: r.status, game_id: r.game_id || null });
  return ctx;
}

/* Archive an outcome, uploading the payload only when the archive does not hold it yet. First
   sighting stores the payload; every later one (a scrimmage is re-served ~100 times a night)
   touches the status. The context remembers a successful upload so the same batch never sends
   the body twice. Returns whether the archive row landed — the callers whose next-poll dedupe
   READS that row (the merge) must fail loud when it did not. */
/* v4.50: a row STAGED on a game. stagePayload names the game a sitting is being filed on, and until that filing lands the
   row reads unmatched (or error, when the filing threw part way) with that game's id. One definition for the archive
   helper, the importer's resume (ingestContinuation) and the Stats manager's merge (leagueMerge). Before v4.50 no unmatched
   or error row carried a game id (checked on production 2026-11-12: none did). */
const stagedGame = (row) => (row && row.game_id && (row.status === "unmatched" || row.status === "error") ? row.game_id : null);

async function archive(ctx, norm, raw, status, reason, gameId) {
  const id = String(norm.ea_match_id);
  /* v4.50 review: a staged sitting keeps naming its game while it stays unfiled (a refusal, a probe, an error), so the
     importer still resumes its own cut-off merge and the Stats manager still refuses it on any other game */
  if (!gameId && (status === "unmatched" || status === "error")) gameId = stagedGame(ctx.log.get(id));
  const landed = ctx.log.has(id)
    ? await touchAttempt(id, status, reason, gameId)
    : await logAttempt(norm, raw, status, reason, gameId);
  if (landed) ctx.log.set(id, { status, game_id: gameId || null });
  return landed;
}

/* ARCHIVE BEFORE FILING. Called on the way into every automatic filing (a fresh box score, a
   Rule 4.3 resume), before the first game_stats or games row is touched: an invocation killed
   mid-write may leave a half-filed game, but never a filed game whose payload is gone when EA's
   short history rolls over. Nothing to do when the payload is archived already.
   The row is written as `unmatched`, which is literally true until the game row is stamped. If
   the filing dies, that word and this reason are what the statistics desk sees, and the next
   poll (the game does not carry the match id yet) files it again. Should the other poll lane
   have archived AND filed this very match in the moment since our prefetch, this write briefly
   reads `unmatched` over its `ingested`; the next poll finds the game filed and puts the row
   right (the dedupe branch in ingestOne). Nothing here throws quietly: a failed stage write
   fails the match, because filing without the archive is the one outcome this exists to prevent. */
async function stagePayload(ctx, norm, raw, gameId) {
  const id = String(norm.ea_match_id);
  const reason = `archived ahead of filing on game ${gameId}: if this row still reads this way, the filing was interrupted; the next poll retries it, or file it by hand`;
  const have = ctx.log.get(id);
  if (have) {
    /* v4.50 review: a sitting archived before (a refusal, a probe sent it to the desk, an error) is staged on this game
       too, with a status-only touch: the payload is there already. A failed stage still fails the match. */
    if (have.status === "unmatched" && have.game_id === gameId) return;
    if (!(await touchAttempt(id, "unmatched", reason, gameId))) throw new Error(`sitting ${id} could not be staged on game ${gameId}`);
    ctx.log.set(id, { status: "unmatched", game_id: gameId });
    return;
  }
  await sbSend("POST", "ea_ingest_log?on_conflict=ea_match_id", [{
    ea_match_id: id, payload: raw, et_day: norm.et_day,
    ea_club_ids: norm.clubs.map((c) => c.ea_club_id),
    /* v4.50: the staged row names the game it is being filed on (still status unmatched, so nothing reads it as on the
       game). An interrupted completing merge leaves its game FINAL with this sitting's stats in the box score, and the
       importer resumes a final only when the sitting was staged on it (ingestContinuation); the Stats manager refuses
       to merge it into any other game (leagueMerge), so it can never be counted twice. */
    status: "unmatched", game_id: gameId, reason,
    last_attempt_at: new Date().toISOString()
  }], "resolution=merge-duplicates,return=minimal");
  ctx.log.set(id, { status: "unmatched", game_id: gameId });
}

/* The box-score POST, with the one collision that is not an error: game_stats is unique per
   (game, club, player), so a duplicate-key answer means another writer — the other poll lane,
   the fixture desk — filed this game between our DELETE and our POST. Their rows stand; ours
   are dropped; the caller skips the game rather than failing the batch. */
async function postBoxScore(rows) {
  try { await sbSend("POST", "game_stats", rows, "return=minimal"); return true; }
  catch (e) { if (isUniqueViolation(e)) return false; throw e; }
}

export const _internals = { normalizeMatch, mergeSegments, segElapsed, isStatsStaff, authForGame, resolveProfile, gameLookups, batchContext, clubCheck, leagueBoxRows };

// ---- Ingest ONE normalized match ----
// opts.relaxed (commissioner re-ingest of an archived payload only): the fixture window widens to
// a day either side, because the commissioner is deliberately replaying something the robot
// refused. Every automatic path runs strict.
// opts.ctx: the batch context (batchContext) shared by every match of one delivery; a lone call
// builds its own.
async function ingestOne(norm, raw, summary, batch, opts = {}) {
  const ctx = opts.ctx || await batchContext([norm]);
  const winBefore = opts.relaxed ? 86400000 : undefined, winAfter = opts.relaxed ? 86400000 : undefined;
  // dedupe — a match that owns a game, or was merged into one as a resume segment, is done.
  // Without the second check every later poll would re-merge the resume segment and double it.
  const filedOn = ctx.filed.get(String(norm.ea_match_id));
  if (filedOn) {
    summary.skipped.push({ ea_match_id: norm.ea_match_id, reason: "already ingested" });
    /* A filed match costs nothing further — EA returns the same few recent matches on every poll,
       and this branch used to touch the archive row on each of them (before that, re-upload the
       whole body). The one exception is an archive row that disagrees with the game: no payload
       archived at all, or a status left behind by an interrupted filing or a lost race with the
       other lane. One write puts it right, and from then on the match is free again. */
    const row = ctx.log.get(String(norm.ea_match_id));
    if (!row) await archive(ctx, norm, raw, "ingested", "already ingested (dedupe) — payload archived late", filedOn);
    /* v3.53: 'incomplete' is a held first sitting that owns its game, which is consistent too */
    else if ((row.status !== "ingested" && row.status !== "incomplete") || row.game_id !== filedOn) {
      await touchAttempt(norm.ea_match_id, "ingested", "already ingested (dedupe)", filedOn);
      ctx.log.set(String(norm.ea_match_id), { status: "ingested", game_id: filedOn });
    }
    return;
  }
  const row = ctx.log.get(String(norm.ea_match_id));
  if (row && row.status === "merged") {
    summary.skipped.push({ ea_match_id: norm.ea_match_id, reason: "already merged into a resumed game" });
    return;
  }
  /* v3.53: a sitting struck from the record because its game restarted from the beginning (Q19)
     stays struck; EA re-serves it on every poll */
  if (row && row.status === "struck") {
    summary.skipped.push({ ea_match_id: norm.ea_match_id, reason: "struck: its game was restarted from the beginning" });
    return;
  }

  // map both clubs -> our teams
  const ids = norm.clubs.map((c) => c.ea_club_id);
  const matchEndMs = (norm.ts || 0) * 1000;
  const teams = await sbGet(`teams?ea_club_id=in.(${ids.map(encodeURIComponent).join(",")})&select=id,ea_club_id`);
  const teamByClub = Object.fromEntries(teams.map((t) => [String(t.ea_club_id), t.id]));
  /* Rule 4.6: a club whose own EASHL club could not be used plays the fixture under an outside
     club, and the league office records WHICH FIXTURE before it is filed. Here that record is
     read back: the outside club id resolves to the CGHL club that borrowed it, and `pinnedGames`
     then confines this match to that fixture and no other. The pin is the whole point. Without it
     the substitution would turn an outside club into a permanent second identity for a league
     club, and any lobby it ever played would file as a league game.
     Scoped by the fixture's own window as well as the club id, so the same outside club can be
     borrowed again on another night, by another club, without the two being confusable. */
  let pinnedGames = null;
  const unresolved = ids.filter((c) => !teamByClub[c]);
  if (unresolved.length && matchEndMs) {
    // shortcut: a Remove or re-point landing between this read and the games PATCH below (a second or two, once per game) is not re-checked; revisit if a filed game is ever found with its substitution gone or pointing at the other club
    const subs = await sbGet(`game_club_substitutions?ea_club_id=in.(${unresolved.map(encodeURIComponent).join(",")})&select=game_id,ea_club_id,team_id`) || [];
    const fx = subs.length
      ? await sbGet(`games?id=in.(${subs.map((s) => s.game_id).join(",")})&select=id,scheduled_at`) || []
      : [];
    const when = Object.fromEntries(fx.map((g) => [g.id, g.scheduled_at]));
    const live = subs.filter((s) => when[s.game_id] && matchInWindow(matchEndMs, when[s.game_id], winBefore, winAfter));
    for (const cid of unresolved) {
      const mine = live.filter((s) => String(s.ea_club_id) === String(cid));
      if (mine.length !== 1) continue;   // two fixtures in one window is nobody, same rule as everywhere else
      teamByClub[cid] = mine[0].team_id;
      /* v4.37: two outside clubs must both name the SAME fixture. Pinned to two different games is nobody's game (each
         substitution speaks for its own fixture only); before, either pin let the match file on the other's fixture */
      pinnedGames = pinnedGames === null ? [mine[0].game_id] : pinnedGames.filter((id) => id === mine[0].game_id);
    }
  }
  if (Object.keys(teamByClub).length < 2) {
    /* An unknown opponent is either a club outside the league (a scrimmage — never staff work) or
       a league club that has not linked its EA id yet (its game cannot import until it does — and
       THAT is staff work). The tell: does the club we do know have a fixture whose window holds
       this match? If so the unknown side is very likely the scheduled opponent, unlinked. */
    const known = teams[0] && teams[0].id, endMs = matchEndMs;
    const nearby = known && endMs
      ? await sbGet(`games?or=(home_team_id.eq.${known},away_team_id.eq.${known})&voided=not.is.true&scheduled_at=gte.${encodeURIComponent(new Date(endMs - (opts.relaxed ? 86400000 : GAME_WINDOW_AFTER_MS)).toISOString())}&scheduled_at=lte.${encodeURIComponent(new Date(endMs + (opts.relaxed ? 86400000 : GAME_WINDOW_BEFORE_MS)).toISOString())}&select=id&limit=1`)
      : [];
    if (nearby.length || opts.relaxed) {
      /* Two different answers, and telling staff only the first one is how a one-night substitution
         gets "fixed" by permanently repointing a club's ea_club_id at somebody else's club. */
      const why = "one club in this match is not a league club. If it is the scheduled opponent playing "
        + "under its own EA club for the first time, link that club's EA id. If the club had a game "
        + "problem and borrowed an outside club for this fixture only, record a club substitution on "
        + "the fixture instead (Rule 4.6), then re-import";
      summary.unmatched.push({ ea_match_id: norm.ea_match_id, reason: why });
      await archive(ctx, norm, raw, "unmatched", why);
    } else {
      const why = "a match against a club outside the league, with no fixture for the known club in this window — not a league game";
      summary.skipped.push({ ea_match_id: norm.ea_match_id, reason: why });
      await archive(ctx, norm, raw, "ignored", why);
    }
    return;
  }
  const tA = teamByClub[ids[0]], tB = teamByClub[ids[1]];

  // THE MATCHUP RULE (shared/game-window.cjs): a box score is filed only on an OPEN fixture between
  // exactly these two clubs whose game window (describeWindow(): puck drop − 10 min to + 3 h)
  // contains the time the match ENDED. Not the calendar day, not "a day either side": a scrimmage between two clubs the
  // afternoon of their game, a rematch after the night, a Tuesday lobby before a Wednesday fixture
  // are all refused and left for the fixture desk, where staff file by hand if one ever was the
  // league game.
  const or = `or=(and(home_team_id.eq.${tA},away_team_id.eq.${tB}),and(home_team_id.eq.${tB},away_team_id.eq.${tA}))`;
  // The pair's fixtures around this match, every status: the OPEN ones are where a box score may
  // file; the rest (claimed, ruled, final) tell the window rule which slot is which on a playoff
  // night and whether this pair was scheduled at all.
  const DAY = 86400000;
  const pairAll = matchEndMs
    ? await sbGet(`games?${or}&scheduled_at=gte.${encodeURIComponent(new Date(matchEndMs - DAY - (winAfter ?? 0)).toISOString())}&scheduled_at=lte.${encodeURIComponent(new Date(matchEndMs + DAY + (winBefore ?? 0)).toISOString())}&select=id,scheduled_at,home_team_id,away_team_id,season_id,status,ea_match_id,voided,forfeit_team_id`)
    : [];
  // Only auto-attach to a genuinely open fixture: scheduled, not voided, not forfeit-ruled. Without
  // these filters an EA payload could mark a voided game final again, or overwrite a staff forfeit
  // ruling's score with the played numbers while leaving the ruling in place (Rule 3.2 / 4.3).
  const gamesAll = pairAll
    .filter((g) => g.status === "scheduled" && g.ea_match_id == null && !g.voided && g.forfeit_team_id == null)
    /* a substituted club may file on the ONE fixture its substitution names. Applied to the open
       set itself so every path below inherits it: the window rule, the relaxed commissioner
       replay, and the no-fixture refusal that follows. */
    .filter((g) => !pinnedGames || pinnedGames.includes(g.id));
  const siblings = pairAll.filter((g) => !g.voided);
  if (!matchEndMs) {
    // EA stamps every match; without the end time the window cannot be checked, and a box score
    // that cannot be placed in time is never guessed onto a fixture.
    const why = "EA gave this match no end time — it cannot be placed in a game window; file it by hand if it was the league game";
    summary.unmatched.push({ ea_match_id: norm.ea_match_id, reason: why });
    await archive(ctx, norm, raw, "unmatched", why);
    return;
  }
  // A playoff series plays the SAME two clubs twice or three times on one night (2-2-3, Rule 8.3),
  // so several open fixtures can hold this match's end time. Matches are ingested oldest first and
  // a claimed fixture leaves the open set, so the EARLIEST open fixture in window is the slot the
  // match was played in.
  let game = fixtureForMatch(gamesAll, tA, tB, matchEndMs, undefined, undefined, siblings);
  if (!game && opts.relaxed) {
    // a commissioner replaying an archived payload: the NEAREST open fixture within a day, never
    // the earliest — a still-open Wednesday slot must not swallow Thursday's box score
    game = gamesAll.filter((g) => matchInWindow(matchEndMs, g.scheduled_at, winBefore, winAfter))
      .sort((a, b) => Math.abs(Date.parse(a.scheduled_at) - matchEndMs) - Math.abs(Date.parse(b.scheduled_at) - matchEndMs))[0] || null;
  }
  // Rule 4.3: a disconnected game is REPLAYED in a fresh lobby, and the abandoned sitting and the
  // replay are one record. So before this match claims an open fixture, ask whether a HELD game
  // between the same clubs inside this window is still unfinished (its clock never reached the
  // end of regulation; v4.50: a final is never resumed). A complete game is never resumed. When an open sibling slot could ALSO
  // take this match (a 2-2-3 playoff night after a short first game), nobody can tell a lag-out
  // replay from the next game — that case goes to statistics staff, never guessed.
  const cont = await ingestContinuation(ctx, norm, raw, summary, batch, tA, tB, winBefore, winAfter, game);
  if (cont.done) return;
  if (!game) {
    const endIso = new Date(matchEndMs).toISOString();
    // "a scheduled matchup" means ANY fixture between the pair within a day of this match,
    // whatever its status — a forfeit-ruled or voided one included. Those go to the staff board:
    // a same-pair match hours before or after its slot may be the league game played off the
    // clock, and the office should see it. Only a pair with no fixture at all is quietly archived.
    if (pairAll.length || cont.sawFixture || opts.relaxed) {
      // a scheduled matchup, but this match is not it (or ran past the window): staff should look
      const why = `no open fixture between these clubs has a game window containing ${endIso} (windows run ${describeWindow(winBefore, winAfter)}) — not the scheduled game, or played outside its window; file it by hand if it was`;
      summary.unmatched.push({ ea_match_id: norm.ea_match_id, reason: why });
      await archive(ctx, norm, raw, "unmatched", why);
    } else {
      // two league clubs that are not scheduled against each other in this window: a scrimmage,
      // never staff work — archived (replayable by a commissioner), not flagged
      const why = `not a scheduled matchup — no fixture between these clubs has a game window containing ${endIso}`;
      summary.skipped.push({ ea_match_id: norm.ea_match_id, reason: why });
      await archive(ctx, norm, raw, "ignored", why);
    }
    return;
  }

  // home/away scores from the schedule's perspective
  const clubByTeam = { [tA]: norm.clubs[0], [tB]: norm.clubs[1] };
  const homeScore = clubByTeam[game.home_team_id].score;
  const awayScore = clubByTeam[game.away_team_id].score;

  /* WRITE ORDER: (1) the payload into the archive, (2) the box score, (3) the game row — which
     fires notify_discord_game_final and updates standings, so it goes LAST — then (4) the
     archive row's final status. See the header: the archive is the durable record. */
  await stagePayload(ctx, norm, raw, game.id);
  // build box-score rows (EA data supersedes any prior manual entry for this game)
  const rows = await leagueBoxRows(game, clubByTeam, ctx.profiles);
  await sbSend("DELETE", `game_stats?game_id=eq.${game.id}`);
  if (rows.length && !(await postBoxScore(rows))) {
    /* the other lane (or the fixture desk) filed this game first; its rows stand, and the next
       poll finds the game carrying a match id and skips it for good */
    summary.skipped.push({ ea_match_id: norm.ea_match_id, reason: "another writer filed this game first — left to it" });
    console.log(`ingest: game ${game.id} was filed by another writer while match ${norm.ea_match_id} was being written — skipped`);
    return;
  }
  const homeClub = clubByTeam[game.home_team_id], awayClub = clubByTeam[game.away_team_id];

  /* v3.18 — A SITTING THAT DID NOT REACH THE END OF REGULATION IS NOT A RESULT.
     SEA v PIT, Sep 24: a 40-minute sitting arrived at 10:02 PM and was filed as a finished game,
     SEA 2 PIT 3. The 20-minute continuation arrived at 10:14 and merged to the true SEA 4 PIT 3,
     but the score had already gone out and the announced WINNER was wrong. EA had said so twice
     in that payload: the clock read 2400 of 3600, and winnerByDnf and winnerByGoalieDnf were both
     set. Neither was consulted on the way in; the clock was only ever read by the merge.
     The box score is still written (it is real, and the merge needs it) and ea_match_id is still
     stamped so the fixture is claimed and the same sitting is not reprocessed every poll. What is
     withheld is the RESULT: no status, no score, so notify_discord_game_final never fires and the
     standings do not move. ingestContinuation looks for scheduled games too, so the continuation
     finds this one and the merge finals it with the full clock. */
  const elapsed = segElapsed(norm);
  /* v3.53: finished means a full clock AND a decided score; a level game at sixty minutes is an
     overtime disconnection and waits for its overtime reload (Q20) */
  const st1 = sittingsState([norm]);
  const complete = st1.finished;
  if (!complete) {
    await sbSend("PATCH", `games?id=eq.${game.id}`,
      { ea_match_id: norm.ea_match_id,
        home_ppg: homeClub.ppg, home_ppo: homeClub.ppo, away_ppg: awayClub.ppg, away_ppo: awayClub.ppo, home_shots: homeClub.shots, away_shots: awayClub.shots },
      "return=minimal");
    ctx.filed.set(String(norm.ea_match_id), game.id);
    const fsh = finalStretchHold(game, st1);   // v3.88: a stop inside the final five minutes (Rule 4.3.6)
    const why = st1.reachedFull
      ? `held: level ${homeScore}-${awayScore} after ${Math.round(elapsed / 60)} minutes, an overtime disconnection. Waiting for the overtime reload (Rule 4.3)`
      : fsh
        ? `held: ${fsh.why}`
        : `held: ${Math.round(elapsed / 60)} of ${Math.round(REGULATION_S / 60)} minutes played`
          + `${norm.dnf ? " and EA flagged a disconnect" : ""} — waiting for the rest of the game (Rule 4.3)`;
    summary.held = summary.held || [];
    summary.held.push({ ea_match_id: norm.ea_match_id, game_id: game.id, elapsed, reason: why });
    console.log(`ingest: game ${game.id} held — ${why}`);
    if (!(await archive(ctx, norm, raw, "incomplete", why, game.id)))
      summary.errors.push({ ea_match_id: norm.ea_match_id, error: `game ${game.id} is held, but its archive row could not be marked incomplete` });
    if (fsh && fsh.office) await noteFinalStretch(game, "stopped", fsh, homeScore, awayScore, summary);
    return;
  }

  await sbSend("PATCH", `games?id=eq.${game.id}`,
    { status: "final", home_score: homeScore, away_score: awayScore, ea_match_id: norm.ea_match_id,
      went_ot: !!st1.wentOt,
      home_ppg: homeClub.ppg, home_ppo: homeClub.ppo, away_ppg: awayClub.ppg, away_ppo: awayClub.ppo, home_shots: homeClub.shots, away_shots: awayClub.shots },
    "return=minimal");
  ctx.filed.set(String(norm.ea_match_id), game.id);

  const linked = rows.filter((r) => r.profile_id).length;
  // Your night: every linked player gets their own line back, with a link to the box score.
  // The stats used to land in silence — nobody was ever told they had three points.
  // postGameRecaps corrects this game's recaps rather than appending, so re-imports are safe (v5.57: in place).
  await postGameRecaps(game, rows, homeScore, awayScore, summary).catch((e) => recapFailed(summary, game.id, e));
  summary.ingested.push({ ea_match_id: norm.ea_match_id, game_id: game.id, score: `${homeScore}-${awayScore}`, players: rows.length, linked });
  await noteGameLength(game, st1, summary);
  await noteUnattributed(game, homeClub, awayClub, summary);
  /* the game is filed either way, but a lost status leaves the archive reading `unmatched`, which
     the statistics desk reads as work it has to do by hand. Say so rather than swallow it. */
  if (!(await archive(ctx, norm, raw, "ingested", `${homeScore}-${awayScore}, ${rows.length} players (${linked} linked)`, game.id)))
    summary.errors.push({ ea_match_id: norm.ea_match_id, error: `game ${game.id} is filed, but its archive row could not be marked ingested — it will read as unmatched on the statistics desk` });
}

// ---- "Your night": one notification per linked player, carrying their own stat line ----
//
// Deliberately best-effort: a failure here must never fail the import, because the box score is
// the thing that matters and it is already written by the time we get here. Notifications are
// batched into one insert so a full 12-player game is a single request.
/* v5.57 (second review of v5.57): but never silent. A failure is said in the import's warnings, and not in the log alone:
   the correction in place runs in up to seven steps, and one that fails can leave a player with no recap, an old score's
   words, or two recaps for the night, which nothing else tidies (the game's later polls skip it). Each step names itself
   (postGameRecaps' step).
   v5.57 (third review of v5.57): the warnings reach the bot server's poll record (the count and the first one's words, and
   it stays green: the import itself worked) but no page and no one, and the fallback lane's record drops them. So the
   statistics desk's bell rings too (notify_department, as noteGameLength does), best effort: the filing already stands.
   Re-opening the final is the remedy (Rule 6.2): the import then files the game again and corrects every recap */
async function recapFailed(summary, gameId, e) {
  const msg = String((e && e.message) || e);
  console.warn(`recaps for game ${gameId} failed (the filing itself is unaffected):`, msg);
  if (summary) (summary.warnings = summary.warnings || []).push({ game_id: gameId,
    warning: `recaps: ${msg}. A player may hold no recap, an old one, or two for this game until it is imported again` });
  try {
    await sbRpc("notify_department", { p_dept: "statistics", p_type: "flag", p_title: "A game's player recaps could not be sent",
      p_body: `The game is filed and its result and box score stand, but sending its player recaps failed (${msg}). A player may hold no recap, an old one, or two for this game. To send them again, re-open the final in Control Center: the import files the game again and corrects every recap.`,
      p_view: "game", p_param: gameId });
  } catch (e2) { console.warn("recap flag bell failed:", String((e2 && e2.message) || e2)); }
}
async function postGameRecaps(game, rows, homeScore, awayScore, summary) {
  const linked = rows.filter((r) => r.profile_id);
  if (!linked.length) return;
  const step = async (what, f) => { try { return await f(); } catch (e) { throw new Error(`could not ${what}: ${String((e && e.message) || e)}`); } };
  // Replace, never append. A lag-out arrives as two EA matches: the first sitting flips the game
  // final on a PARTIAL score and would leave every player holding "Lost 2-3 — 1 point" for a game
  // that merged into a 5-4 win with a hat trick. Clearing this game's recaps first means the
  // merge simply reissues the truth, and a re-import can never announce the night twice.
  /* v5.57 (commissioner, 2026-12-13: "the mark all as read button seems to allow old messages to appear as unread after a
     next load"): the clearing is now a correction in place. Deleted and sent again on every re-import, a recap the member
     had read came back unread, at the top of their Inbox, as a new alert, and one they had removed from view came back.
     Each player's recap is read first: one whose words still hold is left alone (read, place and removal kept); one whose
     words changed (the merge's truth) is rewritten in place and is unread again, as it is news, keeping its place; a player
     new to the game gets one; a player no longer in it loses theirs; and a second recap for one player (two runs racing)
     is deleted, here or, for one a racing run sent at the same moment, just after sending (below), so the night is still
     never announced twice. A recap the member removed from their Inbox (hidden_at) stays
     removed and read when it is corrected: a removed alert never lights the bell (inbox_hide) */
  const have = await step("read the game's recaps", () => sbGet(`notifications?type=eq.stat&link_view=eq.game&link_param=eq.${game.id}&select=id,profile_id,title,body,hidden_at&order=created_at.asc,id.asc`));
  const teams = await step("read the clubs", () => sbGet(`teams?id=in.(${game.home_team_id},${game.away_team_id})&select=id,name,code`));
  const nameOf = (id) => (teams.find((t) => t.id === id) || {}).name || "your club";
  const lineOf = (r) => {
    if (!!r.is_goalie || r.position === "G") {
      const sa = r.shots_against || 0, sv = r.saves || 0;
      return `${sv} save${sv === 1 ? "" : "s"} on ${sa}` + (r.shutout ? ", a shutout." : ".");
    }
    const g = r.goals || 0, a = r.assists || 0, pts = g + a;
    return pts
      ? `${g}G ${a}A, ${pts} point${pts === 1 ? "" : "s"}.`
      : `${r.shots || 0} shot${(r.shots || 0) === 1 ? "" : "s"}, ${r.hits || 0} hit${(r.hits || 0) === 1 ? "" : "s"}.`;
  };
  /* v4.11: one notification per player per game. A player who played goal in one sitting and skated in another has two
     lines; the note carries both, the goaltending first. */
  const byPlayer = new Map();
  for (const r of linked) { if (!byPlayer.has(r.profile_id)) byPlayer.set(r.profile_id, []); byPlayer.get(r.profile_id).push(r); }
  const notes = [...byPlayer.values()].map((rs) => {
    rs.sort((x, y) => (y.is_goalie ? 1 : 0) - (x.is_goalie ? 1 : 0));
    const r = rs[0];
    const mine   = r.team_id === game.home_team_id ? homeScore : awayScore;
    const theirs = r.team_id === game.home_team_id ? awayScore : homeScore;
    const oppId  = r.team_id === game.home_team_id ? game.away_team_id : game.home_team_id;
    const won    = mine > theirs;
    const line   = rs.length > 1 ? `In goal: ${lineOf(rs[0])} Skating: ${rs.slice(1).map(lineOf).join(" ")}` : lineOf(r);
    return {
      profile_id: r.profile_id,
      type: "stat",
      title: `${won ? "Won" : "Lost"} ${mine}-${theirs} vs ${nameOf(oppId)}`,
      body: `${line} Tap to see the full box score.`,
      link_view: "game",
      link_param: game.id,
    };
  });
  const held = new Map(), gone = [];
  for (const h of have) { if (held.has(h.profile_id)) gone.push(h.id); else held.set(h.profile_id, h); }
  const fresh = [], changed = [];
  for (const n of notes) {
    const h = held.get(n.profile_id);
    if (!h) { fresh.push(n); continue; }
    held.delete(n.profile_id);
    if (h.title !== n.title || h.body !== n.body) changed.push({ id: h.id, title: n.title, body: n.body, read: !!h.hidden_at });
  }
  for (const h of held.values()) gone.push(h.id);
  await step("correct the changed recaps", () => Promise.all(changed.map((c) => sbSend("PATCH", `notifications?id=eq.${c.id}`, { title: c.title, body: c.body, read: c.read }, "return=minimal"))));
  if (gone.length) await step("withdraw the recaps no longer due", () => sbSend("DELETE", `notifications?id=in.(${gone.join(",")})`));
  if (fresh.length) await step("send the new recaps", () => sbSend("POST", "notifications", fresh, "return=minimal"));
  /* review of v5.57: two runs filing one game at once (the fallback lane while the VM lane runs, or a replay while the poller
     files the match) each read no recap above and each sent one, and nothing tidied the second: the game's later polls skip
     it. So after sending, the game's recaps are read again and only the oldest per player is kept. Both runs keep the same
     row, and the run that sends last always sees both. A page open at that moment holds the second until its next read */
  if (fresh.length) {
    const now = await step("read the recaps again after sending them (a second recap may remain)", () => sbGet(`notifications?type=eq.stat&link_view=eq.game&link_param=eq.${game.id}&select=id,profile_id&order=created_at.asc,id.asc`));
    const kept = new Set(), twice = [];
    for (const x of now) { if (kept.has(x.profile_id)) twice.push(x.id); else kept.add(x.profile_id); }
    if (twice.length) { await step("delete a second recap (it remains)", () => sbSend("DELETE", `notifications?id=in.(${twice.join(",")})`)); gone.push(...twice); }
  }
  if (summary) (summary.recaps = summary.recaps || []).push({ game_id: game.id, sent: fresh.length, corrected: changed.length, withdrawn: gone.length, kept: notes.length - fresh.length - changed.length });
}

// ---- A resume segment: merge it into the final game it continues ----
//
// The league's procedure for a mid-game disconnect is to restart the lobby and play only the time
// remaining, so ONE fixture arrives as TWO (or more) EA matches. This merges them, under four
// tests, every one of which must pass — anything that fails falls through to "unmatched" and a
// commissioner decides (or, when `probe` is set because an open sibling fixture also fits, falls
// back to filing the match on that fixture):
//   1. a HELD game between the same two clubs exists whose game window holds this end time AND
//      whose last recorded sitting is UNFINISHED — its clock never reached the end of regulation
//      (a complete game, decided or gone to overtime and decided, is never resumed; v4.50: nor is
//      any FINAL, since a final short of sixty minutes was published by hand and stands as filed);
//   2. the sittings are close in time (RESUME_WINDOW_S);
//   3. NEITHER club played anyone else in between — a club that moved on to a different opponent
//      finished its game (a quit still counts in full; it is not a disconnect);
//   4. the incoming sitting is at most one game plus a long overtime — under Rule 4.3 the replay
//      IS full length (or one period), so its length is no longer evidence against a merge.
// Returns { done, sawFixture }: done = the match was handled here (merged, or refused for the
// record when not probing); sawFixture = a same-pair held game existed in the window at all.
async function ingestContinuation(ctx, norm, raw, summary, batch, tA, tB, winBefore, winAfter, sibling = null) {
  let probe = !!sibling;   // an open same-pair fixture could take this match instead (v4.50: not for this sitting's own staged game)
  const orC = `or=(and(home_team_id.eq.${tA},away_team_id.eq.${tB}),and(home_team_id.eq.${tB},away_team_id.eq.${tA}))`;
  // a forfeit-ruled or voided game is never a resume target (Rule 3.2 / 4.3 P7: the ruling stands)
  /* v3.18: scheduled games too, not only finals. A first sitting that fell short is now HELD —
     it carries its ea_match_id and its box score but no result — and that held game is exactly
     what this continuation belongs to. ea_match_id=not.is.null still keeps the list to fixtures
     that have actually taken a sitting, so an untouched game is never a merge target. */
  /* v4.50: a FINAL is never resumed. Since v3.18 the importer publishes a game only at a full, decided clock, so every
     final short of sixty minutes was published by hand on the Stats manager (Rule 4.3.3), and a later sitting must never
     merge into it on its own and change a result staff filed: it goes to the statistics desk (unmatched) instead. So the
     candidates are HELD games, with one exception that keeps a person in the loop: when an open sibling slot could also
     take this match (`probe`, a night that plays the same clubs again), a final filed short is read too, so the probe
     below sends the sitting to the desk exactly as it does for a held game. (v4.50 review: without it, the reload of a
     game filed short would be held on the next slot, and the next game merged into it and published.) And a final this
     sitting was STAGED on (stagePayload) is the importer's own completing merge, cut off after the game went final and
     before the sitting was archived as merged: it is resumed, which re-runs that merge to the same result, as every
     poll did before v4.50 (v4.50 review: otherwise the sitting went to the desk while its stats were already in). */
  const stagedOn = stagedGame(ctx.log.get(String(norm.ea_match_id)));
  const pairGames = await sbGet(`games?${orC}&status=${probe || stagedOn ? "in.(final,scheduled)" : "eq.scheduled"}&ea_match_id=not.is.null&voided=not.is.true&forfeit_team_id=is.null&select=id,scheduled_at,home_team_id,away_team_id,season_id,ea_match_id,status`);
  const matchEndMs = (norm.ts || 0) * 1000;
  const inWindow = pairGames
    .filter((g) => (g.status !== "final" || probe || g.id === stagedOn) && matchInWindow(matchEndMs, g.scheduled_at, winBefore, winAfter))
    .sort((a, b) => Math.abs(Date.parse(a.scheduled_at) - matchEndMs) - Math.abs(Date.parse(b.scheduled_at) - matchEndMs));
  const R = (done) => ({ done, sawFixture: inWindow.length > 0 });
  if (!inWindow.length) return R(false);
  /* when an open sibling fixture could also take this match (a playoff night), a resume test that
     fails must hand the match back rather than filing it as unmatched */
  const refuse = async (why) => {
    if (probe) return R(false);
    summary.unmatched.push({ ea_match_id: norm.ea_match_id, reason: why });
    await archive(ctx, norm, raw, "unmatched", why);
    return R(true);
  };
  /* 1. the candidate is the nearest same-pair game in window that is still UNFINISHED. A game is
     complete when its sittings' clocks add up to a full game (a single-period replay under 4.3 P5
     finishes the game it continues), when its last sitting ran the whole clock, or when it went
     to overtime, AND (v3.53) its score is decided: a game level after sixty minutes is an overtime
     disconnection, and the overtime reload belongs to it (Q20). A complete game is never resumed:
     on a playoff night it is the previous game, not this one's first half. */
  /* v4.37: every candidate is read by side (fixtureSides): a club recorded for it under Rule 4.6 is that side's club, so
     a game whose sittings mix a club's own EA club and a borrowed one is judged, resumed and restarted like any other */
  const teamRowsC = await sbGet(`teams?id=in.(${tA},${tB})&select=id,ea_club_id`);
  let cand = null, priors = [], missingArchive = false, sidesC = null;
  for (const g of inWindow) {
    const logRows = await sbGet(`ea_ingest_log?or=(ea_match_id.eq.${encodeURIComponent(g.ea_match_id)},and(game_id.eq.${g.id},status.eq.merged))&select=ea_match_id,status,payload`);
    const ps = [];
    for (const rowL of logRows) {
      if (!rowL.payload) continue;
      const n2 = normalizeMatch(rowL.payload);
      if (n2 && !ps.some((x) => x.ea_match_id === n2.ea_match_id)) ps.push(n2);
    }
    if (!ps.length) { missingArchive = true; continue; }   // cannot be judged; see below
    /* a game the raw reading already finds complete is complete by side too (one pair of clubs relabels one to one):
       no substitution read for it. Mixed own and borrowed sittings read as an error raw, and go on to the side read. */
    const raw0 = sittingsState(ps);
    if (!raw0.error && raw0.finished) continue;
    const subsG = (await sbGet(`game_club_substitutions?game_id=eq.${g.id}&select=ea_club_id,team_id`)) || [];
    const sidesG = fixtureSides(teamRowsC.find((t) => t.id === g.home_team_id), teamRowsC.find((t) => t.id === g.away_team_id), subsG);
    const stp = sittingsState(bySide(ps, sidesG));
    if (stp.error || stp.finished) continue;   // finished (or unreadable): never resumed
    cand = g; priors = ps; sidesC = sidesG; break;
  }
  if (!cand) {
    /* a same-pair final with no archive cannot be judged — exactly the case a commissioner
       re-ingest exists for. Say so, unless an open sibling is waiting to take the match. */
    if (missingArchive && !probe) return refuse("looks like a resume of an ingested game, but its first sitting is not archived — commissioner re-ingest needed");
    return R(false);
  }
  /* An unfinished same-pair game AND an open same-pair slot both fit this match (a 2-2-3 playoff
     night after a short first game). A lag-out replay and the next game look identical here — a
     quit, or an abandoned game the clubs never replayed, leaves the same short sitting — so this
     is a human's call. Leave the slot open, put the match on the statistics desk, name both. */
  /* v4.50 review: the game this sitting was STAGED on is the importer's own merge, cut off after it went final (or before
     it was stamped): re-run it as an ordinary resume; it is never an open question for the desk */
  if (cand.id === stagedOn) probe = false;
  if (probe) {
    const slotEt = new Date(sibling.scheduled_at).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
    /* v4.50: the candidate may be a final filed by hand short of sixty minutes (a final is read here only to probe, and
       the one this sitting was staged on never probes) */
    const which = cand.status === "final" ? `the ${cand.id} game, filed by hand short of sixty minutes,` : `the unfinished ${cand.id} game`;
    const why = `could be the Rule 4.3 replay of ${which} or the ${slotEt} ET game between the same clubs: assign it by hand (merge it, or file it on the ${slotEt} slot) from the game's Game desk`;   /* v6.13 (mirror-record-v4): was "from the Stats manager" */
    summary.unmatched.push({ ea_match_id: norm.ea_match_id, reason: why });
    await archive(ctx, norm, raw, "unmatched", why);
    return R(true);
  }

  // 2. time proximity, against the nearest prior sitting
  const nearest = priors.reduce((m, p2) => Math.min(m, Math.abs((norm.ts || 0) - (p2.ts || 0))), Infinity);
  if (nearest > RESUME_WINDOW_S) return R(false);

  // 3. neither club played a DIFFERENT opponent between the sittings. The poll batch carries each
  //    club's recent history, so an intervening game is visible right here.
  const pair = norm.clubs.map((c) => c.ea_club_id).sort().join("|");
  const t0 = Math.min(...priors.map((p2) => p2.ts || 0)), t1 = Math.max(norm.ts || 0, ...priors.map((p2) => p2.ts || 0));
  for (const other of (batch || [])) {
    if (!other || other.ea_match_id === norm.ea_match_id) continue;
    if (priors.some((p2) => p2.ea_match_id === other.ea_match_id)) continue;
    const ids2 = other.clubs.map((c) => c.ea_club_id);
    const ours = norm.clubs.map((c) => c.ea_club_id);
    const involvesUs = ids2.some((id2) => ours.includes(id2));
    const samePair = ids2.slice().sort().join("|") === pair;
    if (involvesUs && !samePair && (other.ts || 0) > t0 && (other.ts || 0) < t1) {
      const why = "a different opponent came between the two sittings — not a disconnect resume";
      return refuse(why);
    }
  }

  // 4. the incoming sitting must be a sitting: a whole replayed game (Rule 4.3 P1), one period
  //    (P5), or another abandoned attempt — never longer than a game plus a long overtime
  const incomingLen = segElapsed(norm);
  const totalLen = priors.reduce((a, p2) => a + segElapsed(p2), 0) + incomingLen;
  if (incomingLen > SITTING_CAP_S) {
    const why = `same clubs back to back but the incoming sitting (${incomingLen}s of game clock) is longer than any one game — flagged for commissioner`;
    return refuse(why);
  }

  /* v3.53 (Q19): "If any games are restarted only 10 in game minutes into the first period, the game
     shall just be restarted from the beginning of the first period." A game stopped inside its first
     ten minutes is not resumed: the clubs start again, and the stopped sitting is struck from the
     record with its statistics. This sitting then becomes the game's first, filed or held exactly
     as a fresh one is. */
  const priorTotal = priors.reduce((a, p2) => a + segElapsed(p2), 0);
  /* v4.37: the restart and the resume map clubs by the candidate's sides (sidesC, read in the candidate loop above) */
  if (priorTotal <= EARLY_RESTART_S) {
    const hC = norm.clubs.find((c) => sidesC.home.has(String(c.ea_club_id))), aC = norm.clubs.find((c) => sidesC.away.has(String(c.ea_club_id)));
    const clubByTeamR = { [cand.home_team_id]: hC, [cand.away_team_id]: aC };
    if (!hC || !aC) {
      summary.errors.push({ ea_match_id: norm.ea_match_id, error: "restart could not map clubs to teams" });
      await archive(ctx, norm, raw, "error", "restart could not map clubs to teams");
      return R(true);
    }
    await stagePayload(ctx, norm, raw, cand.id);
    const rowsR = await leagueBoxRows(cand, clubByTeamR, ctx.profiles);
    await sbSend("DELETE", `game_stats?game_id=eq.${cand.id}`);
    if (rowsR.length && !(await postBoxScore(rowsR))) {
      summary.skipped.push({ ea_match_id: norm.ea_match_id, reason: "another writer filed this game first — left to it" });
      return R(true);
    }
    const struckMins = Math.max(1, Math.round(priorTotal / 60));
    for (const p2 of priors) {
      const ok = await touchAttempt(p2.ea_match_id, "struck",
        `struck: the game stopped after ${struckMins} minute${struckMins === 1 ? "" : "s"}, inside the first ten minutes of the first period, and was restarted from the beginning (Rule 4.3); ${norm.ea_match_id} replaces it`, cand.id);
      ctx.filed.delete(String(p2.ea_match_id));
      if (ok) ctx.log.set(String(p2.ea_match_id), { status: "struck", game_id: cand.id });
      else summary.errors.push({ ea_match_id: p2.ea_match_id, error: `restart: sitting ${p2.ea_match_id} could not be marked struck; the next poll may try to file it again` });
    }
    const stR = sittingsState([norm]);
    const ppgR = { home_ppg: hC.ppg, home_ppo: hC.ppo, away_ppg: aC.ppg, away_ppo: aC.ppo, home_shots: hC.shots, away_shots: aC.shots };
    (summary.warnings = summary.warnings || []).push({ game_id: cand.id,
      warning: `restarted from the beginning: ${priors.length} sitting${priors.length === 1 ? "" : "s"} of ${struckMins} minute${struckMins === 1 ? "" : "s"} struck with their statistics (Rule 4.3)` });
    if (stR.finished) {
      await sbSend("PATCH", `games?id=eq.${cand.id}`,
        { status: "final", home_score: hC.score, away_score: aC.score, ea_match_id: norm.ea_match_id,
          went_ot: !!stR.wentOt, ...ppgR }, "return=minimal");
      ctx.filed.set(String(norm.ea_match_id), cand.id);
      await postGameRecaps({ id: cand.id, home_team_id: cand.home_team_id, away_team_id: cand.away_team_id },
        rowsR, hC.score, aC.score, summary).catch((e) => recapFailed(summary, cand.id, e));
      if (!(await archive(ctx, norm, raw, "ingested", `restart of a game stopped inside its first ten minutes (Rule 4.3): ${hC.score}-${aC.score}, ${rowsR.length} players`, cand.id)))
        summary.errors.push({ ea_match_id: norm.ea_match_id, error: `game ${cand.id} is filed, but its archive row could not be marked ingested` });
      summary.ingested.push({ ea_match_id: norm.ea_match_id, game_id: cand.id, score: `${hC.score}-${aC.score}`, players: rowsR.length, restarted: true });
    } else {
      await sbSend("PATCH", `games?id=eq.${cand.id}`,
        { status: "scheduled", home_score: null, away_score: null, went_ot: false, ea_match_id: norm.ea_match_id, ...ppgR },
        "return=minimal");
      ctx.filed.set(String(norm.ea_match_id), cand.id);
      const fshR = finalStretchHold(cand, stR);   // v3.88 (Rule 4.3.6)
      const why = fshR ? `held: the restarted game ${fshR.why}`
        : `held: the restarted game has ${Math.round(segElapsed(norm) / 60)} of ${Math.round(REGULATION_S / 60)} minutes played — waiting for the rest of the game (Rule 4.3)`;
      summary.held = summary.held || [];
      summary.held.push({ ea_match_id: norm.ea_match_id, game_id: cand.id, elapsed: segElapsed(norm), reason: why, restarted: true });
      if (!(await archive(ctx, norm, raw, "incomplete", why, cand.id)))
        summary.errors.push({ ea_match_id: norm.ea_match_id, error: `game ${cand.id} is held, but its archive row could not be marked incomplete` });
      if (fshR && fshR.office) await noteFinalStretch(cand, "stopped", fshR, hC.score, aC.score, summary);
    }
    return R(true);
  }

  const sideAll = bySide(priors.concat([norm]), sidesC);
  const merged = mergeSegments(sideAll);
  if (merged.error) {
    return refuse(merged.error);
  }
  /* Rule 4.3 resumes a lag-out game, so the sittings' goals ADD: that total is the real score.
     v3.53: the combined game is a RESULT only once it is finished by the same test a single sitting
     meets (sittingsState): a full clock and a decided score. Short of that it is held, box score
     written and no result, until the next sitting arrives. A level total after sixty minutes is an
     overtime disconnection waiting for its overtime reload (Q20). This replaces the v3.18 rule that
     filed a level merge as a double loss and asked the officials to rule on it. */
  const st = sittingsState(sideAll);
  /* v3.88 (Rule 4.3.6): the earlier sittings stopped inside the final five minutes. After a game-ending drop the
     reload of the time left is the rule and the merge files it as usual; after a stop the office has to rule on (a
     club left, or nothing explains it), the reload is combined as played but held, never published. */
  const priorSorted = bySide(priors, sidesC).sort((a, b) => (a.ts || 0) - (b.ts || 0));
  /* the hold sticks: ANY earlier point at which the game stopped for the office keeps it held, so a later sitting
     (an overtime, a further drop) can never publish a game the office has not ruled on */
  let priorHold = null;
  for (let i = 1; i <= priorSorted.length && !priorHold; i++) {
    const h = finalStretchHold(cand, sittingsState(priorSorted.slice(0, i)));
    if (h && h.office) priorHold = h;
  }
  const officeHold = !!priorHold;

  // write exactly as a normal ingest writes, from the merged line
  const homeClub = merged.clubs.find((c) => c.ea_club_id === "H"), awayClub = merged.clubs.find((c) => c.ea_club_id === "A");
  const clubByTeam = { [cand.home_team_id]: homeClub, [cand.away_team_id]: awayClub };
  if (!homeClub || !awayClub) {
    summary.errors.push({ ea_match_id: norm.ea_match_id, error: "resume merge could not map clubs to teams" });
    await archive(ctx, norm, raw, "error", "resume merge could not map clubs to teams");
    return R(true);
  }

  /* WRITE ORDER, as in ingestOne: the replay's payload into the archive first, then the box
     score, then the game row, then the archive row's final status. */
  await stagePayload(ctx, norm, raw, cand.id);
  const rows = await leagueBoxRows(cand, clubByTeam, ctx.profiles);
  await sbSend("DELETE", `game_stats?game_id=eq.${cand.id}`);
  if (rows.length && !(await postBoxScore(rows))) {
    /* the other lane merged this replay first; its rows stand, and its archive row (status
       merged) is what the next poll's dedupe reads */
    summary.skipped.push({ ea_match_id: norm.ea_match_id, reason: "another writer filed this game first — left to it" });
    console.log(`ingest: game ${cand.id} was written by another writer while replay ${norm.ea_match_id} was being merged — skipped`);
    return R(true);
  }
  const mins = Math.round(totalLen / 60);
  if (!st.finished || officeHold) {   /* v4.50: a final reaches here only as this sitting's interrupted merge, which was finished */
    /* HELD after the merge: the combined box score is written (the next sitting's merge reads the
       archive, not these rows), the game keeps no result, and this sitting is archived as merged so
       the next continuation counts it. */
    await sbSend("PATCH", `games?id=eq.${cand.id}`,
      { home_ppg: homeClub.ppg, home_ppo: homeClub.ppo, away_ppg: awayClub.ppg, away_ppo: awayClub.ppo, home_shots: homeClub.shots, away_shots: awayClub.shots },
      "return=minimal");
    const fshM = officeHold ? null : finalStretchHold(cand, st);
    const why = officeHold
      ? `merged and held: a reload after the game ${priorHold.why}; combined as played, not published`
      : st.level && st.reachedFull
        ? `merged and held: level ${homeClub.score}-${awayClub.score} after ${mins} minutes, waiting for the overtime reload (Rule 4.3)`
        : fshM
          ? `merged and held: ${fshM.why}`
          : `merged and held: the sittings add up to ${mins} of ${Math.round(REGULATION_S / 60)} minutes, waiting for the rest of the game (Rule 4.3)`;
    const loggedH = await archive(ctx, norm, raw, "merged", `${why} — sitting ${priors.length + 1} of ${cand.ea_match_id}`, cand.id);
    if (!loggedH) summary.errors.push({ ea_match_id: norm.ea_match_id, error: `merged into ${cand.ea_match_id} but the merge could not be archived — the next poll may merge it again; check ea_ingest_log` });
    summary.held = summary.held || [];
    summary.held.push({ ea_match_id: norm.ea_match_id, game_id: cand.id, elapsed: totalLen, reason: why, merged_into: cand.ea_match_id });
    if (officeHold) await noteFinalStretch(cand, "reload", priorHold, homeClub.score, awayClub.score, summary);
    else if (fshM && fshM.office) await noteFinalStretch(cand, "stopped", fshM, homeClub.score, awayClub.score, summary);
    return R(true);
  }
  /* v4.50: the branch that kept a game published before v3.53 on the table when a merge left it short or level is gone
     with the final candidates above: the candidate is always held here, so an unfinished merge took the hold branch. */
  /* v3.18 — status:'final' is REQUIRED here, not redundant. A first sitting short of regulation is
     HELD and leaves the game 'scheduled', and this merge is what completes it: without the status the
     game would carry a correct merged score and never actually be a result. Setting it on a game that
     was already final is harmless: notify_discord_game_final posts on the transition, and separately
     on a score that changed, which is what a merge legitimately does. v3.53: overtime is EA's flag or
     the clock's (sittingsState.wentOt). */
  await sbSend("PATCH", `games?id=eq.${cand.id}`,
    { status: "final", home_score: homeClub.score, away_score: awayClub.score, went_ot: !!st.wentOt,
      home_ppg: homeClub.ppg, home_ppo: homeClub.ppo, away_ppg: awayClub.ppg, away_ppo: awayClub.ppo, home_shots: homeClub.shots, away_shots: awayClub.shots },
    "return=minimal");
  /* the first sitting was archived 'incomplete' while the game was held; it owns a finished game now */
  await touchAttempt(cand.ea_match_id, "ingested", `first sitting of a game completed by a Rule 4.3 merge (${priors.length + 1} sittings, ${totalLen}s of game clock)`, cand.id);

  // the first sitting already told everyone they lost 2-3; reissue from the merged truth
  await postGameRecaps({ id: cand.id, home_team_id: cand.home_team_id, away_team_id: cand.away_team_id },
    rows, homeClub.score, awayClub.score, summary).catch((e) => recapFailed(summary, cand.id, e));

  /* this row is what the NEXT match's completeness test and the merge dedupe read — a failed
     write must be loud, or the same replay would be merged again on every poll */
  const logged = await archive(ctx, norm, raw, "merged",
    `a later sitting of a disconnected game (Rule 4.3) — merged into ${cand.ea_match_id} (${priors.length + 1} sittings, ${totalLen}s of game clock)`, cand.id);
  if (!logged) summary.errors.push({ ea_match_id: norm.ea_match_id, error: `merged into ${cand.ea_match_id} but the merge could not be archived — the next poll may merge it again; check ea_ingest_log` });
  summary.ingested.push({ ea_match_id: norm.ea_match_id, game_id: cand.id, merged_into: cand.ea_match_id,
    score: `${homeClub.score}-${awayClub.score}`, players: rows.length, resumed: true });
  await noteGameLength(cand, st, summary);
  await noteUnattributed(cand, homeClub, awayClub, summary);
  /* a reload that was itself a whole game, after a game stopped past its first ten minutes: the clubs
     may have restarted from the beginning (an illegal loadout under Rule 4.5, or a full replay)
     instead of playing the rest. The importer cannot tell those apart, so it combines them under
     Rule 4.3 and says so. */
  if (incomingLen >= REGULATION_S) {
    await tellStaff(`\ud83d\udd01 **A reload ran a whole game** \u00b7 EA match ${cand.ea_match_id}: an unfinished game of ${Math.round(priorTotal / 60)} minutes was followed by a sitting of ${Math.round(incomingLen / 60)} minutes, and the two were combined under Rule 4.3 (${homeClub.score}-${awayClub.score}). If the clubs restarted from the beginning instead (an illegal loadout under Rule 4.5, or a full replay), re-file it from the restarted sitting alone on the game's Game desk (Staff Desk, Games).`);   /* v6.13: was "in Control Center, Stats manager" */
  }
  return R(true);
}

// ---- Commissioner re-ingest: replay an archived payload by ea_match_id ----
async function isCommissioner(jwt) {
  try {
    const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${jwt}` } });
    if (!r.ok) return false;
    const u = await r.json();
    if (!u || !u.id) return false;
    /* v5.06 (review of v5.03, critic 0): an expelled commissioner holds no commissioner power (Rule 7.2); the role alone let a
       banned one replay an archived payload, a service-role write */
    const prof = await sbGet(`profiles?id=eq.${u.id}&select=role,banned&limit=1`);
    return !!(prof[0] && prof[0].role === "commissioner" && !prof[0].banned);
  } catch (e) { console.error("ingest-stats: the commissioner check failed, so the replay is refused:", e && e.message); return false; }
}

/* Statistics staff (or a commissioner): the same set the Stats Manager page is gated to. v463: one definition, staffActor
   (it also refuses a banned member, which this used not to). */
async function isStatsStaff(jwt) {
  return (await staffActor(jwt)).ok;
}

/* v463 (Season 2 flip, commissioner 2026-10-19 and 2026-11-23: no departments, every staffer does any staff work): the
   database answers whether this member holds the statistics key, under their own JWT (rpc/is_stats_staff asks
   has_department, which the staff powers record points at profile_has_department). Before that record applies it
   answers by the departments column, after it every staff member who is not banned or suspended from staff duties,
   and back again if it is reversed: the importer desk and the Stats manager RPCs never disagree. Fails closed, loudly. */
async function dbSaysStatsStaff(jwt) {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/is_stats_staff`, {
      method: "POST", headers: { apikey: SB_KEY, Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" }, body: "{}",
    });
    if (!r.ok) { console.error(`is_stats_staff -> ${r.status} ${await r.text()}`); return false; }
    return (await r.json()) === true;
  } catch (e) { console.error("is_stats_staff failed: " + ((e && e.message) || e)); return false; }
}

/* v4.36: the staff half of authForGame, shared with leagueSessions (club-wide: no management seat applies). One
   definition of "statistics staff or a commissioner" for every desk action that names a person. A banned member
   comes back with no uid, so authForGame denies them before any seat is read; anyone else who is not staff comes
   back with their uid and gamertag (v4.49: for the refusal only; there is no club seat check any more). */
const STAFF_ONLY = "Only statistics staff or a commissioner work a game's box score. Box scores import automatically from EA, and a missing or wrong one goes to the statistics staff (Rule 6.3).";
async function staffActor(jwt) {
  const deny = { ok: false };
  if (!jwt) return deny;
  let uid = null;
  try {
    const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${jwt}` } });
    if (!r.ok) return deny;
    const u = await r.json();
    uid = u && u.id;
  } catch { return deny; }
  if (!uid) return deny;
  let prof;
  try { prof = (await sbGet(`profiles?id=eq.${uid}&select=role,gamertag,banned&limit=1`))[0]; }
  catch { return deny; }
  if (!prof || prof.banned) return deny;
  const who = prof.gamertag || uid;
  if (prof.role === "commissioner") return { ok: true, uid, who, via: "staff", commish: true };
  /* v463: the department test is the database's, never a second list here (dbSaysStatsStaff) */
  if (await dbSaysStatsStaff(jwt)) return { ok: true, uid, who, via: "staff" };
  return { ok: false, uid, who };
}

/* Who may work a SPECIFIC game's box score: statistics staff and commissioners, on any game, with no window limit.
   v4.49 (commissioner, 2026-11-10: "Do not allow teams to bring in their own box scores. They should be automatic or
   dealt with by staff."): a club's Owner, GM or AGM no longer reaches this desk at all. Until v4.49 they could work
   their own club's fixtures (the Team HQ "Game stats" desk, 2026-08-04): the seat was checked against THAT game's two
   teams, management attached one sitting only (v3.67), stayed inside the fixture's night +/- 1 day (a manager could
   otherwise graft another meeting's sitting onto the game), and staff were told of every club merge. Box scores now
   come from the EA import, and anything it misses is a staff repair. The game argument stays so every caller keeps
   loading the game BEFORE the check. Returns the actor, so each merge is stamped with who did it. */
async function authForGame(jwt, game) {
  if (!game) return { ok: false };
  const a = await staffActor(jwt);
  if (a.ok) return a;
  return { ok: false, uid: a.uid, who: a.who, reason: STAFF_ONLY };
}

/* A club rebuilding its own box score is a normal, expected repair, but staff should never
   learn about it only by noticing the number changed. Fire-and-forget: a failed post must
   never fail the merge that already succeeded (it is logged instead).
   v463 (commissioner, 2026-11-23: "There should be a staff notifications channel in the discord which is where all the
   automated notifications should go"): the note goes through public.notify_staff_ch, the database's one door for
   automated staff posts (no pings, no link previews, club names and gamertags shown as pills, the staff webhook resolved
   inside the database). It posts to the
   general staff channel today and to the one staff notifications channel once the staff powers record applies, with no
   change here. It also ends the fallback to the changelog webhook: a staff note never lands in a public channel. */
async function tellStaff(text) {
  try { await sbRpc("notify_staff_ch", { p_channel: null, p_content: String(text).slice(0, 1800), p_ping: false }); }
  catch (e) { console.error("staff note not sent: " + ((e && e.message) || e)); /* never breaks the merge */ }
}

/* THE box-score row builder — a fresh filing, a Rule 4.3 resume and a manual merge all build
   their rows here, so a game is indistinguishable downstream whichever path filed it (the three
   used to be hand-kept copies). `cache` is the caller's resolveProfile cache (batch-wide for the
   pollers); the lookups themselves are prefetched once for the whole roster (gameLookups). */
async function leagueBoxRows(game, clubByTeam, cache = new Map()) {
  const entries = [game.home_team_id, game.away_team_id].flatMap((tid) => clubByTeam[tid].players);
  const src = gameLookups(entries, game.season_id);
  const rows = [];
  for (const tid of [game.home_team_id, game.away_team_id]) {
    const c = clubByTeam[tid];
    for (const e of c.players) {
      const profile_id = await resolveProfile(e, game.season_id, cache, src);
      rows.push({
        game_id: game.id, team_id: tid, profile_id, skater_name: e.gamertag, position: e.position,
        goals: e.goals, assists: e.assists, shots: e.shots, hits: e.hits, pim: e.pim, is_goalie: e.is_goalie,
        saves: e.saves, shots_against: e.shots_against, goals_against: e.goals_against,
        ea_player_id: e.ea_player_id, plus_minus: e.plus_minus, takeaways: e.takeaways, giveaways: e.giveaways,
        faceoffs_won: e.faceoffs_won, faceoffs_lost: e.faceoffs_lost, time_on_ice_seconds: e.time_on_ice_seconds,
        pp_goals: e.pp_goals, sh_goals: e.sh_goals, gwg: e.gwg,
        blocked_shots: e.blocked_shots, interceptions: e.interceptions,
        passes_completed: e.passes_completed, passes_attempted: e.passes_attempted,
        shot_attempts: e.shot_attempts, possession_seconds: e.possession_seconds,
        penalties_drawn: e.penalties_drawn, deflections: e.deflections, saucer_passes: e.saucer_passes,
        offense_rating: e.offense_rating, defense_rating: e.defense_rating, team_play_rating: e.team_play_rating,
        breakaway_shots: e.breakaway_shots, breakaway_saves: e.breakaway_saves,
        poke_checks: e.poke_checks, shutout: e.shutout,
        diving_saves: e.diving_saves, shutout_periods: e.shutout_periods,
        pen_shot_saves: e.pen_shot_saves, pen_shots_against: e.pen_shots_against
      });
    }
  }
  await clubCheck(game, rows);   // v5.07 (ruling R10): before the one-credit pass, so a persona is learned only from a checked link
  await oneCreditPerGame(rows);
  await applyCreditWithdrawals(game.id, rows);
  await learnPersonas(rows);
  return rows;
}

/* v5.07 (commissioner, 2026-12-03, "Yes, send all", ruling R10; review of v5.03, ea-identity 0 and 1; Rule 1.1): a line is
   credited to a member only when that member was on the line's club for this game: a stint on the club at puck drop, or the
   club's own lineup naming them (public._club_evidence, the relink's one definition). Every lookup step credited a line to
   whichever single profile carried the name or the persona, on any club, so a copied EA ID or a persona written by hand took
   another player's lines, and learnPersonas then stamped that persona for good. A line that fails the check is left
   unlinked (profile_id null, name and persona kept) and the statistics staff are told; review_game_records flags it again
   as an unidentified player when the game is final. A failed check fails the build loudly: nothing is credited unchecked.
   v5.90: the review's training camp pass reads such a line first. One it reads as a Season 2 training camp pool player who
   played without the club's accepted request for the game, or in a playoff game, is reported as that training camp finding
   instead of an unidentified player, and a playoff box score gets that pass alone (Rules S2.5 and 4.2; migration
   v587_unrequested_camp_player) */
/* v6.13 (two-way rules check, mirror-record-v2): the lines on a game today that were corrected or added by hand on the
   Game desk. stats_game_row writes a box_score_line_changed or box_score_line_added audit row naming the line
   (detail.row), and a filing deletes every line of the game and writes EA's numbers again, so a correction made before
   the last filing is already gone and is not counted: only a line still on the game is. Rule 6.3 promises survival
   only for a withdrawn credit, so the desk's confirm says what a filing costs (leagueMerge's preview). A failed read
   throws, as every read here does: a preview that could not count never reads as "no corrections" */
async function handCorrectedLines(gameId) {
  const aud = await sbGet(`admin_audit?action=in.(box_score_line_changed,box_score_line_added)&target_type=eq.game&target_id=eq.${encodeURIComponent(gameId)}&select=detail`);
  const ids = uniq((aud || []).map((a) => a.detail && a.detail.row).filter(Boolean));
  if (!ids.length) return 0;
  return ((await sbGet(`game_stats?game_id=eq.${encodeURIComponent(gameId)}&id=in.(${ids.map(encodeURIComponent).join(",")})&select=id`)) || []).length;
}
async function clubCheck(game, rows) {
  const off = [];
  for (const r of rows) {
    if (!r.profile_id) continue;
    let ev;
    try { ev = await sbRpc("_club_evidence", { p_profile: r.profile_id, p_team: r.team_id, p_game: game.id }); }
    catch (e) { throw new Error(`the club check for ${r.skater_name || "a line"} could not run, so the game was not filed: ${(e && e.message) || e}`); }
    if (!Array.isArray(ev) || !ev.length) { off.push(r.skater_name || r.ea_player_id || "a player"); r.profile_id = null; }
  }
  if (!off.length) return off;
  const body = `${off.join(", ")} matched a member who was not on that club for this game, so ${off.length === 1 ? "that line was" : "those lines were"} left unlinked (Rule 1.1). Link ${off.length === 1 ? "it" : "them"} in the Stats manager if the player did play for the club.`;
  console.warn("ingest: club check left lines unlinked:", game.id, off.join(", "));
  try { await sbRpc("notify_department", { p_dept: "statistics", p_type: "flag", p_title: "A box-score line matched a member on another club", p_body: body, p_view: "game", p_param: game.id }); }
  catch (e) { console.error("ingest: the club check flag bell failed (the lines stay unlinked):", String((e && e.message) || e)); }
  return off;
}

/* v3.82 — one member, one line per game. A person cannot play on two lines of one game, least of all on both
   sides of it, yet the name-based steps of resolveProfile can hand two EA accounts to one member: on Oct 1 the
   Dallas line of vDarkiee___ was credited to LIL__Dark200, whose own persona played for Detroit in the same EA
   match, because his profile carried 'vDarkiee___' as its platform gamertag. When two lines resolve to one member,
   the line on the persona recorded on his profile keeps the credit and the rest are left unlinked (the reviewer
   then raises them as unidentified, so a person decides). With no persona to decide between them, none is credited:
   a wrong link is worse than none. If the profiles cannot be read, the same rule applies, credited to none.
   v4.11: one line per game IN EACH ROLE. A player who skated in one sitting of a restarted game and played goal in
   another has two lines on ONE EA persona (mergeSegments), and both are that member's; anything else that resolves two lines to
   one member is still the case above. */
async function oneCreditPerGame(rows) {
  const by = new Map();
  for (const r of rows || []) if (r.profile_id) { if (!by.has(r.profile_id)) by.set(r.profile_id, []); by.get(r.profile_id).push(r); }
  const twoRoles = (rs) => rs.length === 2 && rs[0].ea_player_id != null && String(rs[0].ea_player_id) === String(rs[1].ea_player_id)
    && !!rs[0].is_goalie !== !!rs[1].is_goalie;
  const dup = [...by.entries()].filter(([, rs]) => rs.length > 1 && !twoRoles(rs));
  if (!dup.length) return;
  let persona = new Map();
  try {
    const profs = await sbGet(`profiles?id=in.(${dup.map(([pid]) => encodeURIComponent(pid)).join(",")})&select=id,ea_player_id`);
    persona = new Map((profs || []).map((p) => [p.id, p.ea_player_id != null ? String(p.ea_player_id) : null]));
  } catch (e) { console.log(`ingest: could not read the profiles behind a double credit (${String((e && e.message) || e)}); crediting none of them`); }
  for (const [pid, rs] of dup) {
    const own = persona.get(pid);
    const keep = own ? rs.filter((r) => String(r.ea_player_id) === own) : [];
    const ok = keep.length === 1 || twoRoles(keep);
    for (const r of rs) if (!(ok && keep.includes(r))) r.profile_id = null;
    console.log(`ingest: ${rs.length} lines of one game resolved to member ${pid}; ` +
      (ok ? `kept the line${keep.length > 1 ? "s" : ""} on his own EA persona ${own}` : "credited none of them, no recorded persona decides"));
  }
}

/* v3.08 — Rule 6.3: a withdrawal of personal credit is the LAST word on a box-score line.
   It deliberately does NOT live inside the matcher. resolveProfile would find the member again
   anyway: his persona id is still on his profile, and his other games still teach the `prior`
   step. So the withdrawal is applied to the finished rows, after resolution, or the next poll of
   the same match (and every Rule 4.3 re-merge, which DELETEs the game's lines and re-POSTs them)
   would quietly hand the credit back.

   The line itself is untouched. Only profile_id goes, and skater_name already carries the EA name,
   so the club keeps the line in its box score and the game keeps its score; downstream, an
   unlinked row gets a synthetic `ea:<row id>` key and renders without touching anyone's totals.

   If the withdrawals cannot be read, this THROWS and the filing is abandoned with the existing
   rows left alone. Re-crediting someone the league office removed is worse than not filing. */
async function applyCreditWithdrawals(gameId, rows) {
  const list = await sbGet(
    `stat_credit_withdrawals?game_id=eq.${encodeURIComponent(gameId)}&select=ea_player_id`);
  if (!Array.isArray(list) || !list.length) return;
  const off = new Set(list.map((w) => String(w.ea_player_id)));
  let n = 0;
  for (const r of rows) {
    if (r.profile_id && r.ea_player_id && off.has(String(r.ea_player_id))) { r.profile_id = null; n++; }
  }
  if (n) console.log(`ingest: ${n} line(s) stay uncredited on game ${gameId} (Rule 6.3 withdrawal)`);
}

/* v3.04 — the system only has to recognise a member ONCE. Whenever a box-score row resolves to a
   profile by any route, EA's persona id for that row is written onto the profile if it has none.
   From the next game on he matches on the id, before any name is considered, so a rename, a
   mismatched EA ID box or a console persona that differs from the EA account name can never cost
   him his stats again.

   Deliberately conservative, because a wrong link here is worse than no link:
     - only fills a NULL; an id already on a profile is never overwritten;
     - `ea_player_id=is.null` in the filter means a concurrent writer cannot be clobbered;
     - a unique index refuses to give one persona to two profiles (that IS a duplicate account and
       should fail loudly), and a 409 is logged, not thrown, so it can never fail an import;
     - a row with no profile or no persona is skipped rather than guessed at. */
async function learnPersonas(rows) {
  const seen = new Map();
  for (const r of rows || []) {
    if (!r.profile_id || !r.ea_player_id) continue;
    const key = String(r.profile_id);
    if (!seen.has(key)) seen.set(key, String(r.ea_player_id));
  }
  if (!seen.size) return;
  let learned = 0;
  for (const [profileId, persona] of seen) {
    try {
      const r = await fetch(
        `${SB_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(profileId)}&ea_player_id=is.null`,
        { method: "PATCH", headers: sbHeaders({ Prefer: "return=representation" }),
          body: JSON.stringify({ ea_player_id: persona }) });
      if (r.status === 409) { console.log(`ingest: persona ${persona} is already another profile's — duplicate account?`); continue; }
      if (!r.ok) { console.warn(`ingest: could not learn persona ${persona}: ${r.status} ${(await r.text()).slice(0, 120)}`); continue; }
      const back = await r.json().catch(() => []);
      if (Array.isArray(back) && back.length) learned++;
    } catch (e) { console.warn("ingest: learning a persona failed (the import is unaffected):", String(e && e.message || e)); }
  }
  if (learned) console.log(`ingest: learned ${learned} EA persona id(s) — those members now match on id, not on a name`);
}

export const handler = async (event) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: JSON.stringify({ error: "Method not allowed" }) };
  if (!SB_URL || !SB_KEY) return { statusCode: 500, body: JSON.stringify({ error: "Server not configured (SUPABASE_URL / SERVICE_ROLE_KEY)" }) };

  let body;
  try { body = JSON.parse(event.body || "{}"); }
  catch (e) { return { statusCode: 400, body: JSON.stringify({ error: e.message }) }; }

  const key = event.headers["x-ingest-key"] || event.headers["X-Ingest-Key"];
  /* the dedicated INGEST_KEY, or the service-role key the VM poller (bot/ea-poll.mjs) already
     carries — both timing-safe, and no header at all is never authed */
  const authed = keyMatches(key, INGEST_KEY) || keyMatches(key, process.env.SUPABASE_SERVICE_ROLE_KEY);   /* bound to the secret by name, never to an alias that might grow a fallback */

  /* ---- Manual lag-out merge (statistics staff): the override for the sittings the automatic
     resume-merge refused — too far apart, over the length cap, a missed poll, or a wrong call.
     Candidates come from ea_ingest_log, which archives every payload precisely so this stays
     possible after EA's short history ages out. Selection is HUMAN; the guards that make the
     auto path conservative deliberately do not apply here, except the ones that protect other
     games' data. */
  if (!authed && body && body.leagueCandidates) {
    const jwt = String(event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer\s+/i, "");
    const gameId = String(body.leagueCandidates.gameId || body.leagueCandidates);
    const game = (await sbGet(`games?id=eq.${encodeURIComponent(gameId)}&select=id,season_id,week,scheduled_at,status,home_team_id,away_team_id,ea_match_id,home_score,away_score,forfeit_team_id`))[0];
    if (!game) return { statusCode: 404, body: JSON.stringify({ error: "No such game." }) };
    const actor = await authForGame(jwt, game);
    if (!actor.ok) return { statusCode: 401, body: JSON.stringify({ error: actor.reason || STAFF_ONLY }) };
    const teams = await sbGet(`teams?id=in.(${game.home_team_id},${game.away_team_id})&select=id,code,ea_club_id`);
    const home = teams.find((t) => t.id === game.home_team_id), away = teams.find((t) => t.id === game.away_team_id);
    if (!home || !away) return { statusCode: 422, body: JSON.stringify({ error: "This game's clubs no longer exist." }) };
    const linked = { home: home.ea_club_id != null, away: away.ea_club_id != null };
    /* `forfeit` lets the desk say up front that a ruled game is a commissioner's to change (the
       merge route refuses everyone else on it either way, v3.52) */
    const gameInfo = { id: game.id, week: game.week, status: game.status, home: home.code, away: away.code,
      score: game.status === "final" ? `${game.home_score}-${game.away_score}` : null,
      forfeit: game.forfeit_team_id != null };
    /* With NEITHER club linked the archive can't be searched at all — tell the desk so it can
       walk the manager through linking their own club, instead of a dead-end error. */
    if (!linked.home && !linked.away)
      return { statusCode: 200, body: JSON.stringify({ role: actor.via, game: gameInfo, linked, needsLink: true, candidates: [] }) };
    const dayS = Math.floor(Date.parse(game.scheduled_at) / 1000);
    const days = [etDayUnix(dayS - 86400), etDayUnix(dayS), etDayUnix(dayS + 86400)];
    /* One linked side is enough to find this fixture's sittings: rows containing OUR club id,
       with the opposing club read out of each payload. The merge re-verifies consistency. */
    const ourId = linked.home ? String(home.ea_club_id) : String(away.ea_club_id);
    const containQ = linked.home && linked.away
      ? `ea_club_ids=cs.{${encodeURIComponent(home.ea_club_id)},${encodeURIComponent(away.ea_club_id)}}`
      : `ea_club_ids=cs.{${encodeURIComponent(ourId)}}`;
    const logRows = await sbGet(`ea_ingest_log?${containQ}` +
      `&et_day=in.(${days.map(encodeURIComponent).join(",")})&select=ea_match_id,status,game_id,et_day,payload&order=et_day`);
    const pair = linked.home && linked.away ? [String(home.ea_club_id), String(away.ea_club_id)].sort().join("|") : null;
    const candidates = [];
    for (const row of logRows || []) {
      const nrm = normalizeMatch(row.payload); if (!nrm) continue;
      if (pair && nrm.clubs.map((c) => c.ea_club_id).sort().join("|") !== pair) continue;
      const ourClub = nrm.clubs.find((c) => c.ea_club_id === ourId);
      const oppClub = nrm.clubs.find((c) => c.ea_club_id !== ourId);
      if (!ourClub || !oppClub) continue;
      /* map scores onto the fixture's sides: ourId belongs to whichever side is linked */
      const ourSideIsHome = linked.home && String(home.ea_club_id) === ourId;
      candidates.push({
        matchId: nrm.ea_match_id, ts: nrm.ts, minutes: Math.round(segElapsed(nrm) / 60),
        homeScore: ourSideIsHome ? ourClub.score : oppClub.score,
        awayScore: ourSideIsHome ? oppClub.score : ourClub.score,
        status: row.status,
        oppEaName: pair ? null : oppClub.name || null,
        oppEaId: pair ? null : String(oppClub.ea_club_id),
        /* v4.36: a struck sitting keeps its game_id, but it is off the game for good (Rules 4.3 and 4.5), so it is
           never shown as attached; `struck` lets the club desk say why it can't be ticked */
        attached: (row.game_id === game.id && row.status !== "struck" && !stagedGame(row)) || game.ea_match_id === nrm.ea_match_id,   /* v4.50: a staged row names its game but is not on it */
        struck: row.status === "struck",
        usedElsewhere: !!(row.game_id && row.game_id !== game.id)
      });
    }
    candidates.sort((x, y) => (x.ts || 0) - (y.ts || 0));
    return { statusCode: 200, body: JSON.stringify({ role: actor.via, game: gameInfo, linked, candidates }) };
  }

  /* ---- The live-EA fallback for the fixture desk: when the archive has nothing (the poller
     wasn't watching, or the club was never linked), statistics staff search EA for the club
     (v4.49; a club's management did this for its own club until then), link it, and pull its recent sessions into the archive — after which the normal
     candidates/merge path takes over. Everything stays scoped to one fixture via authForGame. */
  if (!authed && body && body.leagueEaSearch) {
    const jwt = String(event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer\s+/i, "");
    const gameId = String(body.leagueEaSearch.gameId || "");
    const name = String(body.leagueEaSearch.clubName || "").trim();
    const game = (await sbGet(`games?id=eq.${encodeURIComponent(gameId)}&select=id,home_team_id,away_team_id`))[0];
    if (!game) return { statusCode: 404, body: JSON.stringify({ error: "No such game." }) };
    const actor = await authForGame(jwt, game);
    if (!actor.ok) return { statusCode: 401, body: JSON.stringify({ error: actor.reason || STAFF_ONLY }) };
    if (name.length < 2) return { statusCode: 400, body: JSON.stringify({ error: "Enter at least 2 characters." }) };
    /* v4.34: through the bot's server; { eaPending } sends the browser to wait and ask again with eaLookup */
    const got = await eaRelay(DB, "search", name, { answerId: body.leagueEaSearch.eaLookup, requestedBy: actor.uid }).catch((e) => ({ __err: e.message }));
    if (got.__err) return { statusCode: 502, body: JSON.stringify({ error: got.__err }) };
    if (got.pending) return { statusCode: 200, body: JSON.stringify({ eaPending: got.pending }) };
    const data = got.raw;
    const list = Array.isArray(data)
      ? data.map((c) => ({ clubId: String(c.clubId || c.clubInfo?.clubId || ""), name: c.name || c.clubInfo?.name, memberCount: c.memberCount }))
      : Object.entries(data || {}).map(([clubId, c]) => ({ clubId: String((c && c.clubId) || clubId), name: (c && (c.name || (c.clubInfo && c.clubInfo.name))) || null, memberCount: c && c.memberCount }));
    return { statusCode: 200, body: JSON.stringify({ clubs: list.filter((c) => c.clubId && c.name).slice(0, 15) }) };
  }

  if (!authed && body && body.leagueEaLink) {
    const jwt = String(event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer\s+/i, "");
    const gameId = String(body.leagueEaLink.gameId || "");
    const clubId = String(body.leagueEaLink.clubId || "").trim();
    const clubName = String(body.leagueEaLink.clubName || "").trim() || null;
    const game = (await sbGet(`games?id=eq.${encodeURIComponent(gameId)}&select=id,home_team_id,away_team_id`))[0];
    if (!game) return { statusCode: 404, body: JSON.stringify({ error: "No such game." }) };
    const actor = await authForGame(jwt, game);
    if (!actor.ok) return { statusCode: 401, body: JSON.stringify({ error: actor.reason || STAFF_ONLY }) };
    if (!clubId || !/^\d+$/.test(clubId)) return { statusCode: 400, body: JSON.stringify({ error: "Pick a club from the search results." }) };
    /* staff name the club they link (v4.49: club management no longer links its own) */
    const teamId = String(body.leagueEaLink.teamId || "");
    if (!teamId || (teamId !== game.home_team_id && teamId !== game.away_team_id))
      return { statusCode: 422, body: JSON.stringify({ error: "That club isn't in this game." }) };
    const team = (await sbGet(`teams?id=eq.${encodeURIComponent(teamId)}&select=id,code,ea_club_id`))[0];
    if (!team) return { statusCode: 404, body: JSON.stringify({ error: "No such club." }) };
    if (team.ea_club_id != null && String(team.ea_club_id) !== clubId)
      return { statusCode: 422, body: JSON.stringify({ error: `${team.code} is already linked to a different EA club — ask statistics staff to change it.` }) };
    /* one EA club can back only one league club */
    const taken = await sbGet(`teams?ea_club_id=eq.${encodeURIComponent(clubId)}&id=neq.${encodeURIComponent(teamId)}&select=code&limit=1`);
    if (taken[0]) return { statusCode: 422, body: JSON.stringify({ error: `That EA club is already linked to ${taken[0].code}.` }) };
    if (team.ea_club_id == null) {
      await sbSend("PATCH", `teams?id=eq.${encodeURIComponent(teamId)}`, { ea_club_id: clubId }, "return=minimal");
      await tellStaff(`🔗 **EA club linked** · ${actor.who} (staff) linked ${team.code} to EA club “${clubName || clubId}” (${clubId}) from the fixture desk. Auto-imports now cover ${team.code}. Correct it in the Control Center if it's wrong.`);
    }
    return { statusCode: 200, body: JSON.stringify({ ok: true, teamCode: team.code, clubId }) };
  }

  if (!authed && body && body.leagueEaFetch) {
    const jwt = String(event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer\s+/i, "");
    const gameId = String(body.leagueEaFetch.gameId || "");
    const game = (await sbGet(`games?id=eq.${encodeURIComponent(gameId)}&select=id,home_team_id,away_team_id,scheduled_at`))[0];
    if (!game) return { statusCode: 404, body: JSON.stringify({ error: "No such game." }) };
    const actor = await authForGame(jwt, game);
    if (!actor.ok) return { statusCode: 401, body: JSON.stringify({ error: actor.reason || STAFF_ONLY }) };
    const teams = await sbGet(`teams?id=in.(${game.home_team_id},${game.away_team_id})&select=id,code,ea_club_id`);
    /* fetch as the actor's own club when it's linked; otherwise any linked side of the fixture */
    /* v3.76: league staff and the league office name the club they are working for (Team HQ preview) */
    const named = String((body.leagueEaFetch && body.leagueEaFetch.teamId) || "");
    const mine = (named ? teams.find((t) => t.id === named) : null) || null;
    const src = (mine && mine.ea_club_id != null) ? mine : teams.find((t) => t.ea_club_id != null);
    if (!src) return { statusCode: 422, body: JSON.stringify({ error: "Link your club's EA club first (search above)." }) };
    const got = await eaRelay(DB, "matches", String(src.ea_club_id), { answerId: body.leagueEaFetch.eaLookup, requestedBy: actor.uid }).catch((e) => ({ __err: e.message }));
    if (got.__err) return { statusCode: 502, body: JSON.stringify({ error: got.__err }) };
    if (got.pending) return { statusCode: 200, body: JSON.stringify({ eaPending: got.pending }) };
    const raw = got.raw;
    /* Archive everything EA returned, exactly as the poller would — but NEVER clobber a row the
       pipeline already owns: ignore-duplicates leaves existing status/game_id untouched. */
    const rows = [];
    for (const m of Array.isArray(raw) ? raw : []) {
      const nrm = normalizeMatch(m); if (!nrm) continue;
      rows.push({ ea_match_id: nrm.ea_match_id, payload: m, et_day: nrm.et_day,
        ea_club_ids: nrm.clubs.map((c) => c.ea_club_id),
        status: "unmatched", reason: `fetched on demand from the fixture desk by ${actor.who}`,
        last_attempt_at: new Date().toISOString() });
    }
    if (rows.length) await sbSend("POST", "ea_ingest_log?on_conflict=ea_match_id", rows, "resolution=ignore-duplicates,return=minimal");
    return { statusCode: 200, body: JSON.stringify({ ok: true, fetched: rows.length, club: src.code }) };
  }

  /* ---- v4.36: the Stats manager's "Find a game on EA". One EA club's sittings over ten Eastern days: the league
     archive first, then (only when asked, and only for the newest window) EA itself through the bot's server, each
     sitting tagged with the league fixture it belongs to, so the desk can show one group per game. Club-wide, so
     statistics staff or a commissioner only (staffActor): no management seat covers a whole EA club. It reads only;
     the relay's request row is its one write, and leagueMerge re-checks everything when a staffer merges.
     The tagging deliberately does NOT reuse ingestOne's team resolution (D8): a sitting under a borrowed EA club
     (Rule 4.6) is shown as needs-substitution and left to the league office, and the live import stays untouched.
     Scores are the LEAGUE reading (normalizeMatch: gfraw or the players' goals on a disconnected sitting), never the
     pickup reading and never EA's 3-0 did-not-finish placeholder (v3.06, v3.88). */
  if (!authed && body && body.leagueSessions) {
    const q = body.leagueSessions || {};
    const clubId = String(q.clubId == null ? "" : q.clubId).trim();
    if (!/^[0-9]{1,20}$/.test(clubId)) return { statusCode: 400, body: JSON.stringify({ error: "Pick a club." }) };
    const before = q.before == null || q.before === "" ? null : String(q.before);
    const dayMs = (d) => Date.parse(`${d}T12:00:00Z`);   // noon UTC, so day arithmetic never lands on a DST edge
    if (before !== null && !(/^\d{4}-\d{2}-\d{2}$/.test(before) && Number.isFinite(dayMs(before)) && new Date(dayMs(before)).toISOString().slice(0, 10) === before))
      return { statusCode: 400, body: JSON.stringify({ error: "That date is not readable." }) };
    const jwt = String(event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer\s+/i, "");
    const actor = await staffActor(jwt);
    if (!actor.ok) return { statusCode: 401, body: JSON.stringify({ error: "Statistics staff or a commissioner only." }) };
    const to = before || etDayUnix(Date.now() / 1000 + 86400);
    const from = new Date(dayMs(to) - 10 * 86400000).toISOString().slice(0, 10);
    const GSEL = "id,week,scheduled_at,home_team_id,away_team_id,status,ea_match_id,voided,forfeit_team_id";
    const SUB = "One EA club here is not linked to a league club. If a club played this game under a borrowed EA club (Rule 4.6), the league office records the substitution and files it.";
    try {
      /* EA only for the newest window: an older page is the archive's alone (EA keeps a club's last few games) */
      let ea = { ok: false, skipped: true }, eaRaw = [];
      if (q.ea === true && !before) {
        const got = await eaRelay(DB, "matches", clubId, { answerId: q.eaLookup, requestedBy: actor.uid }).catch((e) => ({ __err: e.message }));
        if (got.pending) return { statusCode: 200, body: JSON.stringify({ eaPending: got.pending }) };
        if (got.__err) ea = { ok: false, error: got.__err };
        else { ea = { ok: true, answeredAt: got.answeredAt }; eaRaw = Array.isArray(got.raw) ? got.raw : []; }
      }
      // shortcut: ea_club_ids has no GIN index and the window is capped at 60 rows, a sequential scan; add the index and paging when ea_ingest_log passes ~20k rows
      const arch = await sbGet(`ea_ingest_log?ea_club_ids=cs.{${clubId}}&et_day=gte.${from}&et_day=lt.${to}&select=ea_match_id,status,game_id,et_day,payload&order=et_day.desc&limit=60`);
      const tryNorm = (raw) => { try { return normalizeMatch(raw); } catch { return null; } };
      /* one entry per sitting; the archived payload wins over EA's copy of the same match */
      const byId = new Map();
      for (const r of arch || []) byId.set(String(r.ea_match_id), { id: String(r.ea_match_id), n: tryNorm(r.payload), raw: r.payload, row: r, source: "archive" });
      for (const m of eaRaw) {
        if (!m || m.matchId == null) continue;
        const id = String(m.matchId), had = byId.get(id);
        if (had) had.source = "both";
        else byId.set(id, { id, n: tryNorm(m), raw: m, row: null, source: "ea" });
      }
      const items = [...byId.values()];
      const norms = items.map((it) => it.n).filter(Boolean);
      /* v5.11: a retired club's EA id leaves teams for the commissioner-only public.team_private (commissioner, 2026-12-05:
         "Keep the unused Club Ids somewhere safe for me ... but do not display the old team IDs publicly"), so every lookup
         here and in the importer resolves only clubs that still carry one, and a Season 2 club playing under a retired
         club's old EA club links and imports normally.
         shortcut: a Season 1 sitting of a retired club no longer resolves here, so it cannot be re-filed from this search;
         read public.team_private (the service role may) for clubs outside the season in play if an S1 game ever has to be
         re-filed. */
      const [ctx, teams] = await Promise.all([batchContext(norms), sbGet("teams?select=id,code,ea_club_id")]);
      /* an EA sitting the archive holds outside this window (or past the 60-row cap) is still the archive's */
      for (const it of items) if (!it.row && ctx.log.has(it.id)) {
        const l = ctx.log.get(it.id);
        it.row = { ea_match_id: it.id, status: l.status, game_id: l.game_id };
        it.source = "both";
      }
      const teamByClub = new Map((teams || []).filter((t) => t.ea_club_id != null).map((t) => [String(t.ea_club_id), t]));
      const teamById = new Map((teams || []).map((t) => [t.id, t]));
      /* v4.37 (commissioner, 2026-10-29: "add the ability to seach a non-league club and match it to a team so we can
         file the league games by searching the club they used and entering their league game"): a club outside the
         league that a CGHL club played under is read through the Rule 4.6 substitutions on record, exactly as the
         importer reads them (one fixture each, scoped by that fixture's window), and a sitting still unresolved is
         offered the open games it could have been */
      const unresolvedIds = uniq(norms.flatMap((n) => n.clubs.map((c) => String(c.ea_club_id))).filter((id) => !teamByClub.has(id)));
      const subRows = unresolvedIds.length
        ? (await sbGet(`game_club_substitutions?ea_club_id=in.(${unresolvedIds.map(encodeURIComponent).join(",")})&select=game_id,ea_club_id,team_id`)) || []
        : [];
      const code = (tid) => (teamById.get(tid) || {}).code || null;
      /* batched context, never a query per sitting: every league team's games around the sittings, and the pickups */
      const leagueNs = norms.filter((n) => n.ts && n.clubs.some((c) => teamByClub.has(String(c.ea_club_id))));
      const teamIds = uniq(leagueNs.flatMap((n) => n.clubs.map((c) => teamByClub.get(String(c.ea_club_id))).filter(Boolean).map((t) => t.id)));
      const allIds = items.map((it) => it.id).map(encodeURIComponent).join(",");
      const [games, pus] = await Promise.all([
        teamIds.length ? (() => {
          const ends = leagueNs.map((n) => n.ts * 1000);
          const lo = new Date(Math.min(...ends) - 86400000 - GAME_WINDOW_AFTER_MS).toISOString();
          const hi = new Date(Math.max(...ends) + 86400000).toISOString();
          const tl = teamIds.map(encodeURIComponent).join(",");
          return sbGet(`games?or=(home_team_id.in.(${tl}),away_team_id.in.(${tl}))&scheduled_at=gte.${encodeURIComponent(lo)}&scheduled_at=lte.${encodeURIComponent(hi)}&select=${GSEL}`);
        })() : Promise.resolve([]),
        allIds ? sbGet(`pickup_games?or=(ea_match_id.in.(${allIds}),ea_match_ids.ov.{${allIds}})&select=id,ea_match_id,ea_match_ids`) : Promise.resolve([])]);
      const gameById = new Map((games || []).map((g) => [g.id, g]));
      /* the games the archive points at that fall outside that span (a sitting merged days later) */
      const lacking = uniq(items.map((it) => ctx.filed.get(it.id) || (it.row && it.row.game_id)).concat(subRows.map((x) => x.game_id)).filter(Boolean)).filter((id) => !gameById.has(id));
      if (lacking.length) {
        const more = await sbGet(`games?id=in.(${lacking.map(encodeURIComponent).join(",")})&select=${GSEL}`);
        for (const g of more || []) gameById.set(g.id, g);
      }
      /* the open games a sitting with an unresolved club could have been: one read over the span of those sittings */
      const needEnds = norms.filter((n) => n.ts && n.clubs.some((c) => !teamByClub.has(String(c.ea_club_id)))).map((n) => n.ts * 1000);
      if (needEnds.length) {
        const lo = new Date(Math.min(...needEnds) - 6 * 3600000).toISOString(), hi = new Date(Math.max(...needEnds) + 600000).toISOString();
        const openG = await sbGet(`games?status=eq.scheduled&voided=not.is.true&forfeit_team_id=is.null&scheduled_at=gte.${encodeURIComponent(lo)}&scheduled_at=lte.${encodeURIComponent(hi)}&select=${GSEL}`);
        for (const g of openG || []) if (!gameById.has(g.id)) gameById.set(g.id, g);
      }
      /* v4.50: a final filed by hand short of sixty minutes (Rule 4.3.3) is the one final a later sitting may still belong
         to: the importer's probe sends such a sitting to the desk (ingestContinuation), so the listing counts that final as
         waiting too, read from the sittings this search already holds (by side when a borrowed club played, Rule 4.6, as
         the importer reads it). shortcut: a game whose sittings are not all in this search reads short (only a "could also
         be" warning, never a filing); revisit if staff see false warnings. */
      const shortFinal = new Set();
      for (const g of gameById.values()) {
        if (g.status !== "final" || g.ea_match_id == null || g.forfeit_team_id != null) continue;
        const ns = items.filter((it) => it.n && it.row && it.row.game_id === g.id && /^(ingested|incomplete|merged)$/.test(it.row.status)).map((it) => it.n);
        if (!ns.some((x) => String(x.ea_match_id) === String(g.ea_match_id))) continue;
        let stF = sittingsState(ns);
        if (stF.error) stF = sittingsState(bySide(ns, fixtureSides(teamById.get(g.home_team_id), teamById.get(g.away_team_id), subRows.filter((x) => x.game_id === g.id))));
        if (!stF.error && !stF.finished) shortFinal.add(g.id);
      }
      const pickupOf = new Map();
      for (const p of pus || []) for (const id of [p.ea_match_id, ...(p.ea_match_ids || [])]) if (id != null && !pickupOf.has(String(id))) pickupOf.set(String(id), p.id);
      const at = (g) => Date.parse(g.scheduled_at);
      const Fx = (g, endMs) => g ? { gameId: g.id, home: code(g.home_team_id), away: code(g.away_team_id),
        at: g.scheduled_at ? new Date(at(g)).toISOString() : null, status: g.status,
        held: g.status === "scheduled" && g.ea_match_id != null, forfeit: g.forfeit_team_id ? code(g.forfeit_team_id) : null,
        inWindow: !!endMs && matchInWindow(endMs, g.scheduled_at) } : null;
      const mapIt = (it) => {
        const r = it.row, n = it.n;
        const struck = !!(r && r.status === "struck");
        const pickupGameId = pickupOf.get(it.id) || null;
        const archive = r ? { status: r.status, gameId: r.game_id || null } : null;
        if (!n) {
          const ts = it.raw && +it.raw.timestamp;
          return { matchId: it.id, endedAt: ts ? new Date(ts * 1000).toISOString() : null, minutes: null, length: null, source: it.source,
            clubs: [], archive, pickupGameId, onGame: false, struck, kind: "not-league", fixture: null, ambiguous: false, alternatives: [],
            canMerge: false, canPickup: false, why: "EA's record of this sitting can't be read." };
        }
        const endMs = (n.ts || 0) * 1000;
        const st1 = sittingsState([n]);
        const length = st1.finished ? (st1.wentOt ? "full-ot" : "full") : (st1.level && st1.reachedFull ? "level" : "short");
        const filedOn = ctx.filed.get(it.id) || (r && r.game_id) || null;
        /* v4.37: a club outside the league resolves through the Rule 4.6 substitutions on record, read the way the importer
           reads them: the game must include the sitting's league club, EVERY outside club in the sitting must be recorded
           on that same game, and together they must be its two clubs. In window first (the importer's rule); else, for a
           game played late, the same six-hour span the desk's candidate list offers. A club borrowed all night is recorded
           on every fixture of the night and their windows overlap: the earliest still open (a held game counts, so a
           continuation goes to the game it continues) is the slot, and the others are offered as alternatives. */
        const linkedOf = n.clubs.map((c) => teamByClub.get(String(c.ea_club_id)) || null);
        const knownT = linkedOf.find(Boolean) || null;
        const outIdx = linkedOf.map((t, i) => (t ? -1 : i)).filter((i) => i >= 0);
        const inSpan = (g, strict) => strict ? matchInWindow(endMs, g.scheduled_at) : (at(g) <= endMs + 600000 && at(g) >= endMs - 6 * 3600000);
        const rowsAt = (i, strict) => subRows.filter((x) => {
          const g = gameById.get(x.game_id);
          if (!g || String(x.ea_club_id) !== String(n.clubs[i].ea_club_id)) return false;
          if (filedOn) return x.game_id === filedOn;
          if (!endMs || !inSpan(g, strict)) return false;
          return !knownT || g.home_team_id === knownT.id || g.away_team_id === knownT.id;
        });
        const isOpenG = (g) => g.status === "scheduled" && !g.voided && g.forfeit_team_id == null;
        /* an open game near the sitting that the substitution is NOT recorded on (the known club's, when one is known) */
        const openElse = (strict, recorded) => [...gameById.values()].some((g) => isOpenG(g) && !recorded.includes(g.id) && endMs && inSpan(g, strict)
          && (!knownT || g.home_team_id === knownT.id || g.away_team_id === knownT.id));
        const fits = (gid, idxs, rows) => {
          const g = gameById.get(gid);
          const ts = idxs.map((i, k) => (rows[k].find((x) => x.game_id === gid) || {}).team_id).concat(knownT ? [knownT.id] : []);
          return ts.every((t) => t && (t === g.home_team_id || t === g.away_team_id)) && new Set(ts).size === ts.length;
        };
        const choose = (idxs) => {
          for (const strict of [true, false]) {
            const rows = idxs.map((i) => rowsAt(i, strict));
            if (rows.some((rs) => !rs.length)) continue;
            const games = uniq(rows[0].map((x) => x.game_id)).filter((gid) => rows.every((rs) => rs.some((x) => x.game_id === gid)) && fits(gid, idxs, rows));
            if (!games.length) continue;
            const open = games.filter((gid) => isOpenG(gameById.get(gid))).sort((x, y) => at(gameById.get(x)) - at(gameById.get(y)));
            /* v4.37 review: a substitution on a game already final (or forfeited) does not pin a NEW sitting there while
               another open game is near: a final game is complete, so the sitting is most likely that next game's, and
               it stays unresolved so the desk offers it to be matched. A sitting already filed keeps its game. */
            const gid = open[0] || (games.length === 1 && (filedOn || !openElse(strict, games)) ? games[0] : null);
            if (!gid) continue;
            return { gid, idxs, rows, others: games.filter((x) => x !== gid) };
          }
          return null;
        };
        /* every outside club on one game; failing that (two outside clubs, one recorded so far), each one alone */
        let hit = outIdx.length ? choose(outIdx) : null;
        if (!hit && outIdx.length > 1) for (const i of outIdx) { hit = choose([i]); if (hit) break; }
        const pin = hit ? hit.gid : null;
        const via = linkedOf.map((t) => (t ? "linked" : null)), subGame = linkedOf.map(() => null);
        const teamsOf = linkedOf.slice();
        if (hit) hit.idxs.forEach((i, k) => {
          const row = hit.rows[k].find((x) => x.game_id === pin);
          teamsOf[i] = teamById.get(row.team_id) || null;
          if (teamsOf[i]) { via[i] = "substitution"; subGame[i] = pin; }
        });
        const nLeague = teamsOf.filter(Boolean).length;
        let kind = "not-league", fixture = null, ambiguous = false, alternatives = [], why = null, onGame = false, canMerge = null, canPickup = null;
        if (filedOn) {
          /* where the archive or the games table says it is filed, it is that game's, whatever its window says */
          kind = "league";
          fixture = Fx(gameById.get(filedOn), endMs) || { gameId: filedOn, home: null, away: null, at: null, status: null, held: false, forfeit: null, inWindow: false };
          onGame = !struck && (ctx.filed.get(it.id) === filedOn || !!(r && /^(ingested|incomplete|merged)$/.test(r.status)));
          if (nLeague < 2) { canMerge = false; why = SUB; }
        } else if (nLeague === 2 && pin) {
          /* a recorded substitution pins its sitting to that one fixture (Rule 4.6); other open games the same club was
             recorded on for that night are offered as alternatives (the desk's "Move it there") */
          kind = "league"; fixture = Fx(gameById.get(pin), endMs);
          alternatives = hit.others.map((gid) => Fx(gameById.get(gid), endMs));
          ambiguous = alternatives.some((x) => x.status === "scheduled" && !x.forfeit);
        } else if (nLeague === 2) {
          const [tA, tB] = teamsOf.map((t) => t.id);
          const pairAll = [...gameById.values()].filter((g) => !g.voided
            && ((g.home_team_id === tA && g.away_team_id === tB) || (g.home_team_id === tB && g.away_team_id === tA))
            && Math.abs(at(g) - endMs) <= 86400000).sort((x, y) => at(x) - at(y));
          if (pairAll.length) {
            /* the importer's own choice first (the earliest open fixture whose window holds the end time, siblings from
               the pair's night), then a held game in window waiting for the rest of its sittings, else the nearest */
            const open = pairAll.filter((g) => g.status === "scheduled" && g.ea_match_id == null && g.forfeit_team_id == null);
            const primary = fixtureForMatch(open, tA, tB, endMs, undefined, undefined, pairAll);
            /* v4.50: and a final filed by hand short of sixty minutes (shortFinal above) */
            const held = pairAll.filter((g) => ((g.status === "scheduled" && g.ea_match_id != null) || shortFinal.has(g.id)) && g.forfeit_team_id == null && matchInWindow(endMs, g.scheduled_at));
            const tier1 = uniq([primary, ...held].filter(Boolean));
            const fx = tier1[0] || pairAll.slice().sort((x, y) => Math.abs(at(x) - endMs) - Math.abs(at(y) - endMs))[0];
            kind = "league";
            fixture = Fx(fx, endMs);
            ambiguous = tier1.length > 1;
            alternatives = pairAll.filter((g) => g.id !== fx.id).map((g) => Fx(g, endMs));
          }
        } else if (nLeague === 1) {
          const known = teamsOf.find(Boolean);
          const inWin = [...gameById.values()].filter((g) => !g.voided && (g.home_team_id === known.id || g.away_team_id === known.id)
            && matchInWindow(endMs, g.scheduled_at)).sort((x, y) => at(x) - at(y));
          /* one club resolved through a substitution: its game is the fixture (v4.37 review); else the known club's
             earliest open game in window */
          const fx = pin ? gameById.get(pin) : (inWin.find((g) => g.status === "scheduled" && g.ea_match_id == null) || inWin[0]);
          /* v4.36: when the fixture's other club has no EA club linked yet, this is most likely its own club playing the
             game: leagueMerge takes one linked side and links the opponent from the sittings (refusing an EA club another
             league club owns), so it is a league sitting. Otherwise an outside club played: a Rule 4.6 substitution. */
          const oppT = fx ? teamById.get(fx.home_team_id === known.id ? fx.away_team_id : fx.home_team_id) : null;
          /* only when that fixture is the known club's ONE open game in window: windows overlap across a night's slots,
             and a borrowed club (Rule 4.6) against a later slot must never read as the unlinked club's own (the merge
             would then link the borrowed club to the wrong team for good) */
          const openInWin = inWin.filter((g) => g.status === "scheduled" && g.ea_match_id == null);
          /* nor when the unresolved club has been recorded as BORROWED before: then it is a stand-in, not a new club's own
             (the merge would refuse to link it, and the desk offers the substitution instead) */
          const outId = String(n.clubs[teamsOf[0] ? 1 : 0].ea_club_id);
          const borrowedBefore = subRows.some((x) => String(x.ea_club_id) === outId);
          /* v4.37 review: a pin is certain only when no other OPEN game shares the record (a club borrowed all night) */
          const pinSure = pin && !hit.others.some((gid) => isOpenG(gameById.get(gid)));
          if (fx && oppT && oppT.ea_club_id == null && (pin ? pinSure : openInWin.length <= 1) && !borrowedBefore) { kind = "league"; fixture = Fx(fx, endMs); }
          else if (fx) { kind = "needs-substitution"; fixture = Fx(fx, endMs); canMerge = false; canPickup = false; why = SUB; }
        }
        /* the games a sitting with a club outside the league could have been, for the desk's "Match to a league game":
           an open (or held) fixture that started up to six hours before it ended; with one league club known, only that
           club's games, and the club that played under the outside club is the fixture's other one */
        let subCandidates = [];
        if (nLeague < 2 && !filedOn && !struck && !pickupGameId && endMs) {
          const known = teamsOf.find(Boolean) || null;
          /* v4.37 review: one outside club already resolved through a substitution: the other outside club must be recorded
             on a game the first one is recorded on (the importer reads both on one fixture), so only those games are offered,
             never a game where a second record would stand alone. A club borrowed all night is recorded on several, and
             every open one is offered, each with the club the first outside club stands for THERE. */
          const pinGames = pin ? [pin, ...hit.others] : null;
          const knownAt = (g) => (pinGames ? teamById.get((hit.rows[0].find((x) => x.game_id === g.id) || {}).team_id) || null : known);
          const pool = (pinGames ? pinGames.map((id) => gameById.get(id)) : [...gameById.values()]).filter((g) => g && isOpenG(g)
              && (pinGames || !known || g.home_team_id === known.id || g.away_team_id === known.id));
          /* the same two steps the resolution above reads: in window first (never cut: one night's slate), else the
             six-hour span for a game played late; a substitution recorded on any game offered here is read back */
          const inWinC = pool.filter((g) => matchInWindow(endMs, g.scheduled_at)).sort((x, y) => at(x) - at(y));
          subCandidates = (inWinC.length ? inWinC : pool.filter((g) => inSpan(g, false)).sort((x, y) => Math.abs(at(x) - endMs) - Math.abs(at(y) - endMs)).slice(0, 8))
            .map((g) => { const k = knownAt(g); return Object.assign(Fx(g, endMs), { known: k ? k.code : null,
              borrower: k ? code(g.home_team_id === k.id ? g.away_team_id : g.home_team_id) : null }); });
        }
        if (pickupGameId) { canMerge = false; why = "Imported as a pickup game."; }
        if (struck) { canMerge = false; why = "Struck when its game restarted from the beginning. A struck sitting stays struck."; }
        if (canMerge === null) canMerge = kind === "league";
        /* the pickup import's own league guard (pickup-import.js, v4.36), read the same way */
        if (canPickup === null) canPickup = kind === "not-league" && it.source !== "archive" && !pickupGameId && (!r || r.status === "ignored");
        /* v4.36: say why a game outside the league cannot be imported, instead of leaving the desk to guess */
        if (kind === "not-league" && !canPickup && !why)
          why = r && r.status !== "ignored" ? "The league archive holds it as a possible league game, so it can't be imported as a pickup game. Ask the statistics desk."
            : it.source === "archive" ? "Only in the league archive: EA must still list a sitting to import it." : null;
        return { matchId: it.id, endedAt: endMs ? new Date(endMs).toISOString() : null, minutes: Math.round(segElapsed(n) / 60), length,
          source: it.source,
          clubs: n.clubs.map((c, i) => ({ eaId: String(c.ea_club_id), name: c.name || null, team: teamsOf[i] ? teamsOf[i].code : null, via: via[i] || null, subGame: subGame[i], score: c.score })),
          archive, pickupGameId, onGame, struck, kind, fixture, ambiguous, alternatives, canMerge, canPickup, why, subCandidates };
      };
      const sessions = items.map(mapIt);
      /* v4.37 review: a game's sittings already on file under ANOTHER EA club belong in its group. A club that lagged out
         under its own club and resumed under a borrowed one (Rule 4.6) has its first sitting held on the game, and that
         sitting is not in the borrowed club's list; the merge must include it (every line counts), so the desk shows it
         locked in and the bar files both. Read for every game a mergeable sitting here points at. */
      const gidsOpenMerge = uniq(sessions.filter((x) => x.kind === "league" && x.fixture && x.canMerge && !x.onGame && !x.struck).map((x) => x.fixture.gameId));
      if (gidsOpenMerge.length) {
        const onFile = (await sbGet(`ea_ingest_log?game_id=in.(${gidsOpenMerge.map(encodeURIComponent).join(",")})&select=ea_match_id,status,game_id,et_day,payload`)) || [];
        const extra = onFile.filter((r) => !byId.has(String(r.ea_match_id))).map((r) => ({ id: String(r.ea_match_id), n: tryNorm(r.payload), raw: r.payload, row: r, source: "archive" }));
        const moreIds = uniq(extra.flatMap((it) => (it.n ? it.n.clubs : []).map((c) => String(c.ea_club_id))).filter((id) => !teamByClub.has(id) && !unresolvedIds.includes(id)));
        if (moreIds.length) subRows.push(...((await sbGet(`game_club_substitutions?ea_club_id=in.(${moreIds.map(encodeURIComponent).join(",")})&select=game_id,ea_club_id,team_id`)) || []));
        for (const it of extra) { byId.set(it.id, it); sessions.push(mapIt(it)); }
      }
      const endOf = (s) => (s.endedAt ? Date.parse(s.endedAt) : 0);
      sessions.sort((x, y) => endOf(y) - endOf(x));   // newest first
      const named = norms.flatMap((n) => n.clubs).find((c) => String(c.ea_club_id) === clubId && c.name);
      const club = { eaId: clubId, name: named ? named.name : `EA club ${clubId}`, team: teamByClub.has(clubId) ? teamByClub.get(clubId).code : null };
      return { statusCode: 200, body: JSON.stringify({ ok: true, club, archiveFrom: from, archiveTo: to, ea, sessions }) };
    } catch (e) {
      return { statusCode: 500, body: JSON.stringify({ error: "Could not read the league archive: " + String((e && e.message) || e) }) };
    }
  }

  if (!authed && body && body.leagueMerge) { try {
    const jwt = String(event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer\s+/i, "");
    const gameId = String(body.leagueMerge.gameId || "");
    const matchIds = (Array.isArray(body.leagueMerge.matchIds) ? body.leagueMerge.matchIds : []).map(String).filter(Boolean);
    if (!gameId || !matchIds.length) return { statusCode: 400, body: JSON.stringify({ error: "Missing gameId/matchIds." }) };
    /* v6.13 (two-way rules check, mirror-record-v6): five, as Rule 4.3 allows (the abandoned sitting and every reload
       alike are combined into one game record); the cap was four. The Game desk's bar carries the same number
       (src/s2/js/pages/gamedesk.js SIT_MAX) */
    if (matchIds.length > 5) return { statusCode: 400, body: JSON.stringify({ error: "Five sittings is the limit." }) };
    if (new Set(matchIds).size !== matchIds.length) return { statusCode: 400, body: JSON.stringify({ error: "The same sitting is selected twice." }) };
    const game = (await sbGet(`games?id=eq.${encodeURIComponent(gameId)}&select=id,season_id,week,scheduled_at,status,home_team_id,away_team_id,ea_match_id,voided,forfeit_team_id,home_score,away_score`))[0];
    if (!game) return { statusCode: 404, body: JSON.stringify({ error: "No such game." }) };
    const actor = await authForGame(jwt, game);
    if (!actor.ok) return { statusCode: 401, body: JSON.stringify({ error: actor.reason || STAFF_ONLY }) };
    if (game.voided) return { statusCode: 422, body: JSON.stringify({ error: "That game is voided." }) };
    /* A forfeit is a ruling. A club's management could otherwise merge real sittings over it and,
       as this path once did by writing forfeit_team_id: null, erase the ruling against itself.
       v3.52 (commissioner, 2026-09-28: "Do not allow a staffer to undo any forfeits, if there is a
       mistake entered by staff, a commissioner must be notified to step in"): statistics staff no
       longer merge onto a ruled game either, because a merge rewrites the ruled game's score and box
       score. A commissioner may, and even a commissioner's merge leaves the ruling exactly as it was
       (forfeit_team_id is not in the PATCH below); undo_forfeit is the only way to lift it. Rule 4.3.7
       is unaffected: there the sittings are merged FIRST and the forfeit is ruled on the merged game.
       v4.50: a decided merge now publishes as a plain Final at any clock (Rule 4.3.3), so the ruling that follows lands
       on a final; forfeit_game's kept-result branch posts its own Forfeit line in #game-scores for that case. */
    if (game.forfeit_team_id != null && !actor.commish)
      return { statusCode: 422, body: JSON.stringify({ error: "This game carries a forfeit ruling. Only a commissioner can change a ruled game: report the mistake to the commissioners from the game page." }) };
    /* v3.67 (commissioner, 2026-09-28, Q23): combining a lagged-out game's sittings is "Only the specific
       staff for that and commissioners." A club's management attaches ONE sitting to its fixture; two or
       more are a statistics-staff merge. A held game is flagged to that staff automatically (v3.53). */
    /* v4.49: management no longer reaches this path at all (authForGame), so the single-sitting limit above went with it */
    const teams = await sbGet(`teams?id=in.(${game.home_team_id},${game.away_team_id})&select=id,code,ea_club_id`);
    const home = teams.find((t) => t.id === game.home_team_id), away = teams.find((t) => t.id === game.away_team_id);
    /* v4.37: each side is its own EA club plus any club recorded as playing for it in THIS fixture (Rule 4.6) */
    const subsHere = home && away ? ((await sbGet(`game_club_substitutions?game_id=eq.${encodeURIComponent(game.id)}&select=ea_club_id,team_id`)) || []) : [];
    const sides = fixtureSides(home, away, subsHere);
    const homeSet = sides.home, awaySet = sides.away;
    if (!home || !away || (!homeSet.size && !awaySet.size))
      return { statusCode: 422, body: JSON.stringify({ error: "Link a club's EA club first — search EA from the fixture page." }) };
    /* v3.53: a RESTART re-files the game from the sittings selected and strikes every other sitting
       on it, with its statistics. Rule 4.5 ("the game will be fully restarted and any stats will be
       removed", commissioner 2026-09-28) and Rule 4.3's restart from the beginning. Staff only: it
       deletes statistics a club earned on the ice. */
    const restart = body.leagueMerge.restart === true;
    /* v4.36: the club desk has no Restarted box; its managers are told who re-files a restarted game */
    const restartHint = "If the game was restarted from the beginning, tick \"Restarted\" to strike the sittings you leave out.";
    if (restart && actor.via !== "staff")
      return { statusCode: 403, body: JSON.stringify({ error: "Only statistics staff can re-file a restarted game." }) };
    /* v4.36: a sitting the league archive does not hold yet (the poller never saw it: the clubs played outside every
       polled window, or the night's poll died) can be taken from EA through the bot's server, exactly as the pickup
       import takes its sessions. Statistics staff or a commissioner only: the club desk works from the archive alone. */
    const eaClubId = body.leagueMerge.eaClubId != null && body.leagueMerge.eaClubId !== "" ? String(body.leagueMerge.eaClubId).trim() : null;
    if (eaClubId && actor.via !== "staff")
      return { statusCode: 403, body: JSON.stringify({ error: "Only statistics staff or a commissioner can merge a sitting the league archive does not hold yet." }) };
    /* the sitting already on the game must be part of the selection: leaving it out would orphan
       a box score the standings already counted (a restart strikes it instead, on purpose) */
    if (!restart && game.ea_match_id && matchIds.indexOf(String(game.ea_match_id)) < 0)
      return { statusCode: 422, body: JSON.stringify({ error: `Include the sitting already on this game (${game.ea_match_id}) in the selection: the merge REPLACES the box score. ${restartHint}` }) };
    const idsQ = matchIds.map(encodeURIComponent).join(",");
    const archivedRows = await sbGet(`ea_ingest_log?ea_match_id=in.(${idsQ})&select=ea_match_id,status,game_id,reason,payload`);
    const logRows = matchIds.map((id) => (archivedRows || []).find((r) => String(r.ea_match_id) === id)).filter(Boolean);
    const missing = matchIds.filter((id) => !logRows.some((r) => String(r.ea_match_id) === id));
    const fromEa = [];
    if (missing.length) {
      if (!eaClubId)
        return { statusCode: 404, body: JSON.stringify({ error: "A selected sitting has no archived payload: the poller never saw it." }) };
      /* the list the staffer picked from is the bot's stored answer (up to a day old); only a sitting missing from it
         asks EA again, once (the pickup import's rule). { eaPending } sends the browser to wait and ask again. */
      const relay = (o) => eaRelay(DB, "matches", eaClubId, { requestedBy: actor.uid, ...o }).catch((e) => ({ __err: e.message }));
      const pick = (g) => missing.map((id) => (Array.isArray(g.raw) ? g.raw : []).find((m) => m && String(m.matchId) === id));
      let got = await relay({ maxAgeMs: 86400000, answerId: body.leagueMerge.eaLookup });
      let picked = got.__err || got.pending ? null : pick(got);
      if (picked && picked.some((m) => !m) && !got.viaAnswer) { got = await relay({ maxAgeMs: 0 }); picked = got.__err || got.pending ? null : pick(got); }
      if (got.__err) return { statusCode: 502, body: JSON.stringify({ error: got.__err }) };
      if (got.pending) return { statusCode: 200, body: JSON.stringify({ eaPending: got.pending }) };
      if (picked.some((m) => !m))
        return { statusCode: 404, body: JSON.stringify({ error: "A selected sitting has no archived payload, and EA no longer lists it for that club." }) };
      /* in memory only: these rows are archived below, with the merge's provenance, before the game is touched */
      picked.forEach((m, i) => { logRows.push({ ea_match_id: missing[i], status: null, game_id: null, payload: m, fromEa: true }); fromEa.push(missing[i]); });
    }
    /* v4.36: A STRUCK SITTING STAYS STRUCK. A restart (Rules 4.3 and 4.5) removed it with its statistics, and before
       this check any merge that ticked it again wrote it back as ingested or merged, putting back stats the league
       removed. Every caller, a commissioner and a restart included: there is no door that un-strikes a sitting. */
    const struckRow = logRows.find((r) => r.status === "struck");
    if (struckRow)
      return { statusCode: 422, body: JSON.stringify({ error: `Sitting ${struckRow.ea_match_id} was struck when its game restarted from the beginning (Rules 4.3 and 4.5). A struck sitting stays struck, so it can't be merged.`, code: "struck" }) };
    const stolen = logRows.find((r) => r.game_id && r.game_id !== game.id);
    /* v4.50: a sitting the importer staged on another game and was cut off filing (stagePayload) may already be in that
       game's box score, so it is refused here too, with words that say so. shortcut: one whose filing died before it
       wrote anything is refused on every other game as well; a commissioner's re-ingest re-stages it on the game it then
       files on. Revisit if staff meet this refusal for a sitting that is plainly not in that game. */
    if (stolen && stagedGame(stolen))
      return { statusCode: 422, body: JSON.stringify({ error: `Sitting ${stolen.ea_match_id} was being filed on another game when an import stopped part way, so its stats may already be there. Merge it into that game, or ask a commissioner.` }) };
    if (stolen) return { statusCode: 422, body: JSON.stringify({ error: `Sitting ${stolen.ea_match_id} already belongs to another game — it can't be merged here.` }) };
    /* v4.36: the archive's game_id can lag behind the games table (an interrupted filing), and games.ea_match_id is
       unique only for a game's FIRST sitting, so the filed sitting of another game is refused from the games table too */
    const otherFiled = await sbGet(`games?ea_match_id=in.(${idsQ})&id=neq.${encodeURIComponent(game.id)}&select=id,ea_match_id&limit=1`);
    if (otherFiled && otherFiled[0])
      return { statusCode: 422, body: JSON.stringify({ error: `Sitting ${otherFiled[0].ea_match_id} is the filed sitting of another game, so it can't be merged here.` }) };
    /* v4.36: a sitting imported as a pickup game already shows on player profiles; merging it into a league game would
       count the same play twice. The pickup game is deleted first, from the Stats manager's list. */
    const pu = await sbGet(`pickup_games?or=(ea_match_id.in.(${idsQ}),ea_match_ids.ov.{${idsQ}})&select=id,ea_match_id,ea_match_ids&limit=1`);
    if (pu && pu[0]) {
      const hit = matchIds.find((id) => String(pu[0].ea_match_id) === id || (pu[0].ea_match_ids || []).map(String).indexOf(id) >= 0) || matchIds[0];
      return { statusCode: 409, body: JSON.stringify({ error: `Sitting ${hit} was imported as a pickup game. Delete that pickup game first (Pickup games on file), then merge.`, pickupGameId: pu[0].id }) };
    }
    /* v4.36: EVERY LINE COUNTS (standing rule). The merge REPLACES the game's box score, so a sitting already on the
       game that is left out of the selection would lose its players' stats with no trace. Only a restart (staff, Rules
       4.3 and 4.5) may leave one out, and then it is struck below, on purpose. Read once and reused for the strike. */
    const onGameAll = (await sbGet(`ea_ingest_log?game_id=eq.${encodeURIComponent(game.id)}&select=ea_match_id,status,game_id`)) || [];
    /* v4.50: and a sitting the importer staged on this game and was cut off filing (stagedGame): its lines may already be
       in this box score */
    const need = onGameAll.filter((r) => /^(ingested|incomplete|merged)$/.test(r.status) || stagedGame(r) === game.id).map((r) => String(r.ea_match_id));
    if (!restart && need.some((id) => matchIds.indexOf(id) < 0)) {
      const named = need.length === 1 ? `sitting ${need[0]}` : `sittings ${need.slice(0, -1).join(", ")} and ${need[need.length - 1]}`;
      return { statusCode: 422, body: JSON.stringify({ error: `This game already has ${named} on it. Include every one of them: the merge REPLACES the box score. ${restartHint}` }) };
    }
    /* Pair check. Both linked: exact pair. One linked: every selected sitting must contain OUR
       club and agree on a single opposing club — that consistency is what lets the merge then
       LINK the opponent from evidence: the payload of the game being attached to this fixture
       IS the proof of which EA club the opponent is. A manager never asserts the opponent's
       identity directly. */
    const bothLinked = homeSet.size > 0 && awaySet.size > 0;
    const ourLinked = homeSet.size ? { team: home, side: "home", ids: homeSet } : { team: away, side: "away", ids: awaySet };
    /* A club may only merge sittings from its fixture's own night (±1 ET day) — exactly the set
       the desk offered it. Two clubs meet several times a season, so without this a manager
       could graft a different meeting's sitting onto this game. Staff keep the unrestricted
       reach: a legitimately resumed sitting days later is theirs to judge. The window is
       recomputed from the payload through the SAME formatter the candidate list uses, so the
       two can never disagree about which day a sitting belongs to. */
    /* v4.49: only staff merge now, so no night window applies (it held management to the fixture's night +/- 1 day) */
    const norms = [];
    const normById = new Map();   // v4.36: the relay rows are archived from their own normalized payload
    let derivedOpp = null;   // {id, name} consistent across every selected sitting
    for (const row of logRows) {
      let nrm = null;
      try { nrm = normalizeMatch(row.payload); } catch { nrm = null; }
      if (!nrm) return { statusCode: 422, body: JSON.stringify({ error: `Couldn't read sitting ${row.ea_match_id}.` }) };
      if (bothLinked) {
        /* one club on each side: its own EA club, or one recorded for it in this fixture */
        const [c0, c1] = nrm.clubs.map((c) => String(c.ea_club_id));
        if (!((homeSet.has(c0) && awaySet.has(c1)) || (homeSet.has(c1) && awaySet.has(c0))))
          return { statusCode: 422, body: JSON.stringify({ error: `Sitting ${nrm.ea_match_id} is not between ${home.code} and ${away.code} (or a club recorded for one of them in this game under Rule 4.6).` }) };
      } else {
        const ourClub = nrm.clubs.find((c) => ourLinked.ids.has(String(c.ea_club_id)));
        const oppClub = nrm.clubs.find((c) => !ourLinked.ids.has(String(c.ea_club_id)));
        if (!ourClub || !oppClub)
          return { statusCode: 422, body: JSON.stringify({ error: `Sitting ${nrm.ea_match_id} doesn't involve ${ourLinked.team.code}.` }) };
        if (derivedOpp && derivedOpp.id !== String(oppClub.ea_club_id))
          return { statusCode: 422, body: JSON.stringify({ error: "The selected sittings are against different opponents — they can't be one game." }) };
        derivedOpp = { id: String(oppClub.ea_club_id), name: oppClub.name || null };
      }
      norms.push(nrm);
      normById.set(String(row.ea_match_id), nrm);
    }
    /* Evidence linkage must not silently re-point an EA club that's already backing another
       league club — that would let one wrong selection hijack auto-imports elsewhere. */
    if (derivedOpp) {
      const clash = await sbGet(`teams?ea_club_id=eq.${encodeURIComponent(derivedOpp.id)}&select=code&limit=1`);
      if (clash[0]) return { statusCode: 422, body: JSON.stringify({ error: `These sittings are against ${clash[0].code}'s EA club — not this fixture's opponent.` }) };
      /* v4.37: nor a club the league office has recorded as BORROWED (Rule 4.6): linking it would make a one-night
         stand-in a club's permanent identity. Record a substitution for this game instead. */
      const borrowed = await sbGet(`game_club_substitutions?ea_club_id=eq.${encodeURIComponent(derivedOpp.id)}&select=game_id&limit=1`);
      if (borrowed && borrowed[0]) return { statusCode: 422, body: JSON.stringify({ error: `EA club ${derivedOpp.name || derivedOpp.id} has been played under as a borrowed club (Rule 4.6), so a merge does not link it as a club's own. Match it to this game as a substitution on the game's Game desk. If it really is the club's own EA club, link it in the Control Center.` }) };   /* v6.13: was "in the Stats manager" */
    }
    norms.sort((x, y) => (x.ts || 0) - (y.ts || 0));
    /* v4.37: the merge keys clubs by EA club, so each sitting's clubs are read as the fixture's two SIDES first: a game
       played partly under a club's own EA club and partly under a borrowed one (Rule 4.6) is still one game. The
       original norms keep the real EA ids for the archive rows written below. */
    const sideNorms = bySide(norms, sides, (id) => (derivedOpp && id === derivedOpp.id ? (homeSet.size ? "A" : "H") : id));
    const merged = sideNorms.length > 1 ? mergeSegments(sideNorms) : sideNorms[0];
    if (merged.error) return { statusCode: 422, body: JSON.stringify({ error: merged.error }) };
    /* v3.53: the same finished test as the automatic import (sittingsState). A manual merge short of a
       full, decided game is written and HELD, never published. (v4.50: no longer; see `filed` below.) */
    const st = sittingsState(sideNorms);
    if (st.error) return { statusCode: 422, body: JSON.stringify({ error: `These sittings can't be read as one game: ${st.error}.` }) };
    /* v4.50: A FILING BY HAND IS A RULING. Commissioner, 2026-11-12: "If I manually file a game from multiple sittings
       on the stats manager desk, it should file even if the time does not add up to 60 minutes excactly." The clock
       decides when the importer may publish a game on its own; when statistics staff or a commissioner file sittings
       here, a decided score is published whatever the sittings add up to (Rule 4.3.3). A level score still is not
       (Rule 4.1: no ties): it stays held for the rest of the game or its overtime. The importer never resumes a final
       or rules one abandoned (ingestContinuation, closeOutAbandoned), so a game filed here short of sixty minutes
       stands until someone changes it here. */
    const filed = st.margin > 0;
    const clockShort = filed && !st.reachedFull;
    const clubByClubId = Object.fromEntries(merged.clubs.map((c) => [String(c.ea_club_id), c]));
    const clubByTeam = { [game.home_team_id]: clubByClubId.H, [game.away_team_id]: clubByClubId.A };
    const homeClub = clubByTeam[game.home_team_id], awayClub = clubByTeam[game.away_team_id];
    /* v4.50 review: a game short of sixty minutes never reads "60 of 60": round down whenever the clock fell short */
    const minutes = st.reachedFull ? Math.round(st.total / 60) : Math.floor(st.total / 60);
    /* v4.36: everything the desk's confirm states is computed here, before a single write, so the preview below and
       the merge can never disagree. v4.50: only a level score holds now, so heldWhy names the score first. The
       final-five hold text (finalStretchHold, Rule 4.3.6) left this path with it: a filing here is the office's ruling. */
    const heldWhy = filed ? null
      : st.reachedFull
        ? `Level ${homeClub.score}-${awayClub.score} after ${minutes} minutes: held for the overtime reload (Rule 4.3).`
        : `Level ${homeClub.score}-${awayClub.score} after ${minutes} of ${Math.round(REGULATION_S / 60)} minutes: a game can't end level (Rule 4.1), so it is held until the rest of the game is merged (Rule 4.3).`;
    /* what #game-scores will show (notify_discord_game_final): a final on entering final, a Corrected line on a later
       score change, nothing for a held game or an unchanged score */
    const posts = filed
      ? (game.status !== "final" ? "final" : (game.home_score !== homeClub.score || game.away_score !== awayClub.score) ? "corrected" : "none")
      : "none";
    const unpublish = game.status === "final" && !filed;
    const strike = restart ? onGameAll.filter((r) => r.status !== "struck" && matchIds.indexOf(String(r.ea_match_id)) < 0).map((r) => String(r.ea_match_id)) : [];
    const outsideWindow = norms.filter((n) => !matchInWindow((n.ts || 0) * 1000, game.scheduled_at)).map((n) => String(n.ea_match_id));
    /* v4.36: the desk previews a merge before its confirm. Writes nothing; the relay request above is the only row a
       preview can file, and only when a sitting has to come from EA. */
    if (body.leagueMerge.preview === true)
      return { statusCode: 200, body: JSON.stringify({ ok: true, preview: true,
        score: `${homeClub.score}-${awayClub.score}`, wentOt: !!st.wentOt, inferredOt: !!st.inferredOt,
        held: !filed, heldWhy, short: clockShort, overlong: !!st.overlong, minutes, sittings: norms.length,
        strike, fromEa, outsideWindow, unpublish, posts,
        /* v6.13 (mirror-record-v2): the lines corrected by hand that this filing would replace; the confirm warns */
        corrections: await handCorrectedLines(game.id),
        /* v4.36: a merge with one linked side links the opponent's EA club from these sittings; the confirm says so */
        links: derivedOpp ? { team: (ourLinked.side === "home" ? away : home).code, eaId: derivedOpp.id, name: derivedOpp.name } : null,
        current: { status: game.status, score: game.status === "final" ? `${game.home_score}-${game.away_score}` : null } }) };
    /* v4.36: a short merge onto a FINAL game takes its published result off the standings and holds the game, and
       nothing is posted (the old final stays in #game-scores). That used to happen silently on any merge; now it
       needs the desk's explicit unpublish:true, sent only after its confirm says so. Every caller, the club desk too.
       v4.50: only a LEVEL merge holds now, so only a level one can take a final off the standings. */
    if (unpublish && body.leagueMerge.unpublish !== true)
      return { statusCode: 409, body: JSON.stringify({ error: `${heldWhy} Filing it would take the game's published result off the standings and hold the game, with nothing posted. Nothing was changed. Confirm it from the game's Game desk to go ahead.`, wouldHold: true, heldWhy }) };   /* v6.13: was "from the Stats manager" */
    /* v4.36: below the preview, because the profile lookups are reads a preview does not need */
    const rows = await leagueBoxRows(game, clubByTeam);
    /* WRITE ORDER: the archive first. The archive write here is the provenance (the first sitting
       owns the game, the rest are merged, stamped with who did it), the SAME marks the automatic path
       leaves, so its dedupe treats this game identically from now on. It goes in BEFORE the game
       is touched: if the writes below die, the archive says who was rebuilding what, and the
       human who clicked sees the error and clicks again (the retry passes every check above).
       v4.36: a sitting taken from EA is archived here too, in ONE insert carrying its final provenance (D9), and an
       archived sitting is marked only if no restart struck it and no other game claimed it since the checks above;
       either race answers 409 with the game untouched. */
    const byWhom = `${actor.who} (stats staff)`;   /* v4.49: staff and commissioners only (authForGame) */
    const prov = (id) => {
      const first = id === String(merged.ea_match_id);
      return { status: first ? (filed ? "ingested" : "incomplete") : "merged", game_id: game.id, reason: first
        ? `manual lag-out merge (${norms.length} sitting${norms.length === 1 ? "" : "s"}) by ${byWhom}${filed ? (clockShort ? `, published by hand at ${minutes} of 60 minutes of game clock (Rule 4.3.3)` : "") : ", held: not yet a full, decided game"}${restart ? ", restarted from the beginning" : ""}`
        : `manually merged into ${merged.ea_match_id} by ${byWhom}` };
    };
    const archivedNow = [];
    /* v4.36: a race exit puts back what THIS request already wrote, so no sitting is left claiming a game that never got
       its stats (every line counts). Each undo is conditional on the row still naming this game, so a newer writer is
       never undone; an undo that fails is named in the answer, never swallowed. A sitting taken from EA goes back to
       unmatched: the archive keeps its payload, and the pickup import keeps refusing it as a possible league game. */
    const prior = new Map((archivedRows || []).map((r) => [String(r.ea_match_id), { status: r.status, game_id: r.game_id || null, reason: r.reason || null }]));
    const undo = async (patched) => {
      const failed = [];
      const back = async (id, body) => {
        try { await sbSend("PATCH", `ea_ingest_log?ea_match_id=eq.${encodeURIComponent(id)}&game_id=eq.${encodeURIComponent(game.id)}&status=neq.struck`, body, "return=minimal"); }
        catch (e) { failed.push(id); }
      };
      for (const id of patched) if (prior.has(id)) await back(id, prior.get(id));
      for (const id of archivedNow) await back(id, { status: "unmatched", game_id: null,
        reason: `taken from EA by the Stats manager search; the merge into this game was abandoned because another writer changed a sitting at the same moment` });
      return failed.length ? ` Sitting${failed.length === 1 ? "" : "s"} ${failed.join(", ")} could not be put back: tell a commissioner.` : "";
    };
    const toInsert = logRows.filter((r) => r.fromEa);
    if (toInsert.length) {
      const sent = toInsert.map((r) => {
        const id = String(r.ea_match_id), nrm = normById.get(id), p = prov(id);
        return { ea_match_id: id, payload: r.payload, et_day: nrm.et_day, ea_club_ids: nrm.clubs.map((c) => c.ea_club_id),
          ...p, reason: `${p.reason} (taken from EA by the Stats manager search: the poller never archived it)`,
          last_attempt_at: new Date().toISOString() };
      });
      const back = await sbSend("POST", "ea_ingest_log?on_conflict=ea_match_id", sent, "resolution=ignore-duplicates,return=representation");
      archivedNow.push(...(Array.isArray(back) ? back : []).map((r) => String(r.ea_match_id)));
      if (archivedNow.length < sent.length) {
        const left = await undo([]);
        return { statusCode: 409, body: JSON.stringify({ error: "The poller saved one of these sittings a moment ago, so the game was not touched. Load the sittings again and merge." + left, archived: archivedNow }) };
      }
    }
    const patched = [];
    for (const row of logRows) {
      if (row.fromEa) continue;
      const id = String(row.ea_match_id);
      const back = await sbSend("PATCH",
        `ea_ingest_log?ea_match_id=eq.${encodeURIComponent(id)}&status=neq.struck&or=(game_id.is.null,game_id.eq.${encodeURIComponent(game.id)})`,
        prov(id), "return=representation");
      if (!Array.isArray(back) || !back.length) {
        const left = await undo(patched);
        return { statusCode: 409, body: JSON.stringify({ error: `Sitting ${id} changed while merging, so the game was not touched. Load the sittings again and merge.` + left }) };
      }
      patched.push(id);
    }
    let struck = 0;
    for (const id of strike) {
      await sbSend("PATCH", `ea_ingest_log?ea_match_id=eq.${encodeURIComponent(id)}`,
        { status: "struck", reason: `struck by ${byWhom}: the game was restarted from the beginning (Rules 4.3 and 4.5), and its statistics were removed` });
      struck++;
    }
    await sbSend("DELETE", `game_stats?game_id=eq.${game.id}`);
    if (rows.length && !(await postBoxScore(rows)))
      return { statusCode: 409, body: JSON.stringify({ error: "Another import wrote this game's box score at the same moment — reload the fixture and try again." }) };
    /* forfeit_team_id is deliberately NOT in this PATCH. A merge files what was played; whether
       a ruling stands over it is a commissioner's call, made with undo_forfeit (v3.52). */
    await sbSend("PATCH", `games?id=eq.${game.id}`, filed
      ? { status: "final", home_score: homeClub.score, away_score: awayClub.score,
          ea_match_id: merged.ea_match_id, went_ot: !!st.wentOt,
          home_ppg: homeClub.ppg || 0, home_ppo: homeClub.ppo || 0, away_ppg: awayClub.ppg || 0, away_ppo: awayClub.ppo || 0, home_shots: homeClub.shots, away_shots: awayClub.shots }
      : { status: "scheduled", home_score: null, away_score: null, went_ot: false,
          ea_match_id: merged.ea_match_id,
          home_ppg: homeClub.ppg || 0, home_ppo: homeClub.ppo || 0, away_ppg: awayClub.ppg || 0, away_ppo: awayClub.ppo || 0, home_shots: homeClub.shots, away_shots: awayClub.shots },
      "return=minimal");
    if (filed) await noteGameLength(game, st, { warnings: [] });
    if (filed) await noteUnattributed(game, homeClub, awayClub, { warnings: [] });
    /* Evidence linkage: attaching these sittings to this fixture proves the opponent's EA club.
       Link it so auto-imports cover them from now on; staff are told either way. */
    if (derivedOpp) {
      const oppTeam = ourLinked.side === "home" ? away : home;   /* v4.37: the side with no club, own or recorded */
      await sbSend("PATCH", `teams?id=eq.${oppTeam.id}`, { ea_club_id: derivedOpp.id }, "return=minimal");
      await tellStaff(`🔗 **EA club linked by evidence** · merging sittings into ${away.code} @ ${home.code} established that ` +
        `${oppTeam.code}'s EA club is “${derivedOpp.name || derivedOpp.id}” (${derivedOpp.id}). Auto-imports now cover ${oppTeam.code}. ` +
        `Correct it in the Control Center if that looks wrong.`);
    }
    const linked = rows.filter((r) => r.profile_id).length;
    /* Staff should never find out a box score changed only by noticing the number moved. A club's merge told them (v4.49:
       clubs no longer merge; a staff merge is stamped in ea_ingest_log above) */
    return { statusCode: 200, body: JSON.stringify({ ok: true, gameId: game.id,
      score: `${homeClub.score}-${awayClub.score}`, wentOt: !!st.wentOt, inferredOt: !!st.inferredOt,
      held: !filed, heldWhy, short: clockShort, struck, overlong: !!st.overlong,
      sittings: norms.length, players: rows.length, linked, by: byWhom,
      minutes, posts, archived: archivedNow }) };
  } catch (e) {
    /* v4.36: a read or write that throws part way answers in words, never Netlify's crash page, which the desk would
       otherwise take for a reply with no error in it */
    return { statusCode: 500, body: JSON.stringify({ error: "The merge stopped part way: " + String((e && e.message) || e) + ". Check the game on its Game desk before trying again." }) };   /* v6.13: was "in the Stats manager" */
  } }

  // Commissioner re-ingest: { reingest: "<ea_match_id>" } with the signed-in user's JWT.
  // INGEST_KEY stays server-side only; the archived payload is replayed from ea_ingest_log.
  if (!authed && body && body.reingest) {
    const jwt = String(event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer\s+/i, "");
    if (!jwt || !(await isCommissioner(jwt))) return { statusCode: 401, body: JSON.stringify({ error: "Unauthorized" }) };
    const row = (await sbGet(`ea_ingest_log?ea_match_id=eq.${encodeURIComponent(String(body.reingest))}&select=payload&limit=1`))[0];
    if (!row) return { statusCode: 404, body: JSON.stringify({ error: "No archived payload for that match id" }) };
    const summary = { received: 1, ingested: [], skipped: [], unmatched: [], errors: [], warnings: [] };
    try {
      const norm = normalizeMatch(row.payload);
      if (!norm) summary.errors.push({ reason: "archived payload is unparseable" });
      else await ingestOne(norm, row.payload, summary, [norm], { relaxed: true });   /* a deliberate replay: window widens to a day either side */
    } catch (e) { summary.errors.push({ ea_match_id: body.reingest, error: String(e.message || e) }); }
    return { statusCode: 200, headers: { "content-type": "application/json" }, body: JSON.stringify(summary) };
  }

  if (!authed) return { statusCode: 401, body: JSON.stringify({ error: "Unauthorized" }) };

  const matchesRaw = Array.isArray(body) ? body : (Array.isArray(body.matches) ? body.matches : (body.matchId ? [body] : null));
  // oldest first: the first sitting of a disconnected game must be ingested before its resume
  const matches = matchesRaw && matchesRaw.slice().sort((a, b) => (+a?.timestamp || 0) - (+b?.timestamp || 0));
  if (!matches) return { statusCode: 400, body: JSON.stringify({ error: "Expected { matches: [...] } or a single match object." }) };

  const summary = { received: matches.length, ingested: [], skipped: [], unmatched: [], errors: [], warnings: [] };
  /* the whole batch, normalized, is the adjacency context: the resume check needs to see whether a
     club played someone else between two sittings, and the poll's per-club history is right here */
  const batch = matches.map((m) => { try { return normalizeMatch(m); } catch (e) { return null; } }).filter(Boolean);
  /* what the schedule and the archive already know about every match in this delivery, fetched
     once — most of a poll is matches already filed, and those now cost nothing further */
  const ctx = await batchContext(batch);
  for (const raw of matches) {
    try {
      const norm = normalizeMatch(raw);
      if (!norm) {
        /* EA also returns half-formed records with a single club (an opponent that never
           registered, an abandoned lobby). They can never be a league game — skipped, not an
           error, so a night with one of them does not read as a failing import. */
        const nClubs = raw && raw.clubs && typeof raw.clubs === "object" ? Object.keys(raw.clubs).length : 0;
        if (raw && raw.matchId != null && nClubs < 2) { summary.skipped.push({ ea_match_id: String(raw.matchId), reason: "incomplete match (one club only — never a league game)" }); continue; }
        summary.errors.push({ reason: "unparseable match (need 2 clubs + matchId)" }); continue;
      }
      await ingestOne(norm, raw, summary, batch, { ctx });
    } catch (e) {
      summary.errors.push({ ea_match_id: raw && raw.matchId, error: String(e.message || e) });
      // best-effort archive even when the attempt blew up, so the payload is never lost
      try { const n = normalizeMatch(raw); if (n) await archive(ctx, n, raw, "error", String(e.message || e)); } catch {}
    }
  }
/* ---- Rule 4.3, the abandoned game (v2.94) --------------------------------------------------
   A game whose sittings never add up to a full clock is UNFINISHED: the clubs are expected to
   reload and resume, and ingestContinuation merges the sittings when they do. But once one of
   those clubs plays a DIFFERENT opponent, the unfinished game is over: nobody is coming back to
   it. Commissioner's ruling (2026-09-23): that game is a forfeit, the club ahead on the ice takes
   the win, and BOTH clubs keep every stat they earned.

   Deliberately conservative in three ways, because this writes a loss into the table:
     - it rules only a game this batch could see the evidence for (the later match against another
       opponent is in the same delivery, with a LATER end time than the last sitting);
     - it never rules a level game. Nobody is ahead, so there is no one to give the win to; the
       officials are told and it waits for a human;
     - it never touches a game that is already forfeit-ruled or voided.
   Everything it does is reversible by a commissioner (undo_forfeit, v3.52), and every ruling is logged and announced. */
async function closeOutAbandoned(ctx, summary, batch) {
  if (!batch || !batch.length) return;
  const clubsOf = (n) => n.clubs.map((c) => String(c.ea_club_id));
  const pairOf = (n) => clubsOf(n).slice().sort().join("|");
  const allClubs = [...new Set(batch.flatMap(clubsOf))];
  /* EVERY club, not just this delivery's: the abandoned game's opponent is by definition the club
     that is NOT here, and without its row the game could not even be named, let alone ruled. */
  let teams;
  try { teams = await sbGet("teams?ea_club_id=not.is.null&select=id,code,ea_club_id"); } catch { return; }
  if (!teams || !teams.length) return;
  const inBatch = teams.filter((t) => allClubs.includes(String(t.ea_club_id)));
  if (!inBatch.length) return;
  const codeOf = (tid) => (teams.find((t) => t.id === tid) || {}).code || tid;
  const clubOfTeam = new Map(teams.map((t) => [t.id, String(t.ea_club_id)]));
  /* where each club appears in this delivery: which pair, and when that match ended */
  const seenAt = new Map();
  for (const m of batch) for (const c of clubsOf(m)) {
    if (!seenAt.has(c)) seenAt.set(c, []);
    seenAt.get(c).push({ ts: m.ts || 0, pair: pairOf(m), ids: clubsOf(m) });
  }
  /* The abandoned game's OWN pair is the one NOT in this delivery, so the search starts from each
     club in the delivery and looks at its held games against anyone (v4.50: held only, never a final). */
  const done = new Set();
  for (const t of inBatch) {
    let held;
    try {
      /* v3.53: HELD games too. Since v3.18 an unfinished game is held (scheduled, carrying its
         sittings) rather than published, and this read only finals, so the ruling ordered on
         2026-09-23 could never fire. v4.50: held games ONLY. A final short of sixty minutes was published
         by hand on the Stats manager (Rule 4.3.3), so it is a result, not an abandoned game: ruling it here
         would charge a forfeit and post one over a filing staff made. It also spares the sweep an archive
         read for every final of every club in a delivery. */
      held = await sbGet(`games?or=(home_team_id.eq.${t.id},away_team_id.eq.${t.id})&status=eq.scheduled&ea_match_id=not.is.null&voided=not.is.true&forfeit_team_id=is.null&select=id,status,home_team_id,away_team_id,home_score,away_score,scheduled_at,ea_match_id,week,stage`);
    } catch { continue; }
    for (const g of held || []) {
      if (done.has(g.id)) continue;
      const cHome = clubOfTeam.get(g.home_team_id), cAway = clubOfTeam.get(g.away_team_id);
      if (!cHome || !cAway) continue;                 /* both sides must be clubs this batch names */
      const pair = [cHome, cAway].slice().sort().join("|");
      /* the same finished/unfinished test ingestContinuation uses, read from the archive */
      let ps = [];
      try {
        const rows = await sbGet(`ea_ingest_log?or=(ea_match_id.eq.${encodeURIComponent(g.ea_match_id)},and(game_id.eq.${g.id},status.eq.merged))&select=ea_match_id,payload`);
        for (const r of rows || []) {
          if (!r.payload) continue;
          const n2 = normalizeMatch(r.payload);
          if (n2 && !ps.some((x) => x.ea_match_id === n2.ea_match_id)) ps.push(n2);
        }
      } catch { continue; }
      if (!ps.length) continue;                       /* not judgeable without the payloads */
      /* the raw reading first: a game it finds complete is complete by side too, so the sweep reads substitutions only
         for the rare unfinished or mixed game, never for every filed game on every poll (v4.37 review: game-night load) */
      const raw0 = sittingsState(ps);
      if (!raw0.error && raw0.finished) continue;
      /* v4.37: read by side (fixtureSides): a club recorded for this game under Rule 4.6 IS that side, so a game whose
         sittings mix a club's own EA club and a borrowed one is judged like any other, and a later match between the two
         sides is the same game resuming, never a club moving on */
      let subsG = [];
      try { subsG = (await sbGet(`game_club_substitutions?game_id=eq.${g.id}&select=ea_club_id,team_id`)) || []; } catch { continue; }
      const sidesG = fixtureSides({ id: g.home_team_id, ea_club_id: cHome }, { id: g.away_team_id, ea_club_id: cAway }, subsG);
      /* the same finished test as everywhere else (sittingsState) */
      const stA = sittingsState(bySide(ps, sidesG));
      if (stA.error || stA.finished) continue;       /* finished, or unreadable */
      const last = stA.last, total = stA.total;
      /* the score the sittings add up to, from the home and away sides: a held game has no score on its row */
      const hClub = stA.merged.clubs.find((c) => c.ea_club_id === "H");
      const aClub = stA.merged.clubs.find((c) => c.ea_club_id === "A");
      if (!hClub || !aClub) continue;
      const hs = hClub.score || 0, as = aClub.score || 0;
      /* did either club play a DIFFERENT opponent after the last sitting? (by side, as above) */
      const sameGame = (ids) => ids.length === 2 && ((sidesG.home.has(ids[0]) && sidesG.away.has(ids[1])) || (sidesG.home.has(ids[1]) && sidesG.away.has(ids[0])));
      const movedOn = [cHome, cAway].some((c) => (seenAt.get(c) || []).some((x) => x.pair !== pair && !sameGame(x.ids) && x.ts > (last.ts || 0)));
      if (!movedOn) continue;                         /* still resumable: leave it for the merge */
      done.add(g.id);
      const mins = Math.round(total / 60);
      if (hs === as) {
        summary.warnings.push({ game_id: g.id, warning: "abandoned game is level, the officials must rule it" });
        await tellStaff(`\u26a0\ufe0f **Abandoned game, level score** \u00b7 ${codeOf(g.away_team_id)} at ${codeOf(g.home_team_id)}, week ${g.week}: ${mins} min of game clock was played, the score was level at ${hs}-${as}, and a club has moved on to another opponent. Rule 4.3 gives the win to the club ahead and neither is, so this one is the league office's to rule.`);
        continue;
      }
      const loser = hs > as ? g.away_team_id : g.home_team_id;
      const winner = loser === g.home_team_id ? g.away_team_id : g.home_team_id;
      const reason = `abandoned: ${mins} min of game clock played, and a club moved on to another opponent (Rule 4.3)`;
      try {
        const r = await sbRpc("forfeit_abandoned_game", { p_game: g.id, p_forfeiting_team: loser, p_reason: reason,
          p_home_score: hs, p_away_score: as });
        const ruled = r && (Array.isArray(r) ? r[0] : r);
        if (!ruled || ruled.ok !== true) continue;
        summary.warnings.push({ game_id: g.id, warning: `abandoned game ruled a forfeit: ${codeOf(winner)} keeps the win, both clubs keep their stats` });
        await tellStaff(`\u26a0\ufe0f **Abandoned game ruled (Rule 4.3)** \u00b7 ${codeOf(g.away_team_id)} at ${codeOf(g.home_team_id)}, week ${g.week}: only ${mins} min of game clock was played and a club went on to another opponent instead of resuming. **${codeOf(winner)} takes the win ${hs}-${as}. Both clubs keep their statistics.** Only a commissioner can reverse it, if the clubs were still going to replay it: report it to the commissioners from the game.`);
      } catch (e) {
        summary.errors.push({ game_id: g.id, error: `could not rule the abandoned game: ${String((e && e.message) || e)}` });
      }
    }
  }
}

  /* Rule 4.3 (v2.94): close out any game this delivery proved abandoned, AFTER everything in it
     has been filed — the evidence is the batch itself, and a resume in the same batch must win. */
  try { await closeOutAbandoned(ctx, summary, batch); }
  catch (e) { summary.errors.push({ reason: `abandoned-game sweep: ${String((e && e.message) || e)}` }); }
  return { statusCode: 200, headers: { "content-type": "application/json" }, body: JSON.stringify(summary) };
};
