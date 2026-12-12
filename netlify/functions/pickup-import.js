// POST /api/pickup-import  — import an EASHL club-match box score as a PICKUP game.
// Pickup stats live in their own tables (pickup_games / pickup_stats) and are DISPLAY-ONLY:
// no league rule (eligibility, overall, standings, leaders) ever reads them.
//
// Actions (JSON body { action, ... }, caller must send Authorization: Bearer <supabase user JWT>):
//   { action: "search",  clubName }            -> [{ clubId, name, memberCount }]
//   { action: "matches", clubId }              -> [{ matchId, playedAt, a:{name,score}, b:{name,score}, wentOt }]
//   { action: "import",  clubId, matchId }     -> { ok, pickupGameId, players:[{name,profile_id,goals,...}], unmatched }
//
// v4.34: EA (behind Akamai) refuses Netlify, so the three actions ask EA through the bot's server
// (shared/ea-relay.cjs): an action with no stored answer files a request and replies { eaPending: id };
// the browser waits on public.ea_lookup_state(id) and posts the same action again with { eaLookup: id }.
// eaFetch below is kept only for the key-gated GET diagnostics, which show what Netlify itself is served.
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, optional HTTPS_PROXY (diagnostics), optional PLATFORM. Node 18+.

import { noLinkPreviews } from "../../shared/discord-links.cjs";
import { eaRelay } from "../../shared/ea-relay.cjs";

const SB_URL = process.env.SUPABASE_URL;
const BOT = process.env.DISCORD_BOT_TOKEN;   // optional: lets an import announce + close its lobby room
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PLATFORM = process.env.PLATFORM || "common-gen5";
const PROXY = process.env.HTTPS_PROXY;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const sbHeaders = (extra) => ({ apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...extra });
async function sbGet(path) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers: sbHeaders() });
  if (!r.ok) throw new Error(`GET ${path} -> ${r.status} ${(await r.text()).slice(0, 140)}`);
  return r.json();
}
async function sbSend(method, path, body, prefer) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { method, headers: sbHeaders(prefer ? { Prefer: prefer } : undefined),
    body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${(await r.text()).slice(0, 140)}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
const reply = (obj, code) => ({ statusCode: code || 200, headers: { "content-type": "application/json" }, body: JSON.stringify(obj) });
const DB = { get: sbGet, send: sbSend };   // the relay's service-role pair

/* ---------- close the lobby room a just-imported game came from ----------
   A pickup_games row carries no lobby reference, so the link is inferred from PEOPLE: the lobby
   whose Discord roster overlaps the imported box score's matched players. The bar is deliberately
   high — at least 6 of the lobby's 12, and a strictly unique best match — because the failure mode
   of a wrong guess is deleting a channel mid-draft. No match simply means the room waits for the
   staff Delete button or the 12-hour sweep, exactly as before. */
function matchLobbyForImport(lobbies, discordIds) {
  const ids = new Set(discordIds);
  let best = null, bestOverlap = 0, tied = false;
  for (const lo of lobbies || []) {
    const sign = ((lo.state && lo.state.signups) || []).map((x) => String(x.id));
    const overlap = sign.filter((id) => ids.has(id)).length;
    if (overlap > bestOverlap) { best = lo; bestOverlap = overlap; tied = false; }
    else if (overlap === bestOverlap && overlap > 0 && best && lo.id !== best.id) tied = true;
  }
  if (!best || bestOverlap < 6 || tied) return null;
  return { lobby: best, overlap: bestOverlap };
}
async function closePlayedLobby(rows) {
  const profileIds = [...new Set(rows.map((r) => r.profile_id).filter(Boolean))];
  if (profileIds.length < 4) return null;   // too few matched accounts to identify a lobby safely
  const profs = await sbGet(`profiles?id=in.(${profileIds.join(",")})&select=id,discord_id`);
  const discordIds = profs.map((p) => String(p.discord_id || "")).filter(Boolean);
  if (discordIds.length < 4) return null;
  const lobbies = await sbGet("lfg_lobbies?thread_id=not.is.null&status=in.(captains,drafting,server,done)&select=id,thread_id,status,state");
  const hit = matchLobbyForImport(lobbies, discordIds);
  if (!hit) return null;
  if (BOT) {
    try {
      /* no link previews in anything the league posts (commissioner, 2026-10-01) */
      await fetch(`https://discord.com/api/v10/channels/${hit.lobby.thread_id}/messages`, {
        method: "POST", headers: { Authorization: `Bot ${BOT}`, "Content-Type": "application/json", "User-Agent": "DiscordBot (https://chelgamingleague.com,1.0)" },
        body: JSON.stringify(noLinkPreviews({ embeds: [{ title: "\uD83D\uDCCA Box score is in \u2014 GG!",
          description: `${hit.overlap} of this lobby's players matched the imported game. Stats are on your profiles at chelgamingleague.com \u2014 this channel clears itself in a couple of minutes.`,
          color: 0xFFE500 }] })), signal: AbortSignal.timeout(4000) });
    } catch (e) { /* the announcement is a courtesy; the close below is the point */ }
  }
  await sbSend("PATCH", `lfg_lobbies?id=eq.${hit.lobby.id}`, { status: "closed", updated_at: new Date().toISOString() });
  return { lobbyId: hit.lobby.id, overlap: hit.overlap };
}

// Verify the caller's Supabase JWT and return their auth user id (so an import is tied to a real login).
async function authUser(token) {
  if (!token) return null;
  try {
    const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    const u = await r.json(); return u && u.id ? u.id : null;
  } catch (e) { return null; }
}

/* ---------- EA Pro Clubs from Netlify: the key-gated diagnostics only (v4.34: the actions use the relay) ---------- */
// A PROXIED attempt must use undici's OWN fetch: on Node 24 the global fetch silently drops the
// `dispatcher` option, so the ProxyAgent would be ignored. The direct attempt deliberately uses
// global fetch instead, which keeps the handler stubbable from tools/*.test.mjs.
const EA_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
async function eaFetch(url, opts = {}) {
  const { ProxyAgent, fetch: uFetch } = await import("undici");
  const headers = {
    "User-Agent": EA_UA, "Accept": "application/json, text/plain, */*", "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://www.ea.com/", "Origin": "https://www.ea.com",
    "sec-ch-ua": '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
    "sec-ch-ua-mobile": "?0", "sec-ch-ua-platform": '"Windows"',
    "sec-fetch-dest": "empty", "sec-fetch-mode": "cors", "sec-fetch-site": "same-site",
  };
  /* EA blocks by CLIENT FINGERPRINT, not by datacenter IP — verified 2026-09-07: curl is refused
     (403) from a residential address while undici/global fetch is served (200) from BOTH a
     residential and a datacenter address. So try DIRECT first: it needs no paid proxy and is a hop
     faster. The residential proxy stays only as a fallback for the day EA starts refusing this
     range again — a lapsed proxy can no longer take the whole EA pipeline down with it, which is
     exactly what happened when IPRoyal expired and every import went dark.

     v3.06: report what EVERY route said, not just the last. This loop used to keep only the final
     error, so a lapsed proxy's "fetch failed" masked whatever the direct attempt had actually
     answered, and the staff desk showed "EA unreachable (fetch failed)" whichever leg was really
     broken. `timeoutMs` and `tries` let an interactive caller (the club search on the stats desk)
     wait longer and only once, inside Netlify's own 10-second budget, instead of spending it on
     three identical attempts. */
  const perTry = opts.timeoutMs || 2800;
  const routes = PROXY
    ? (opts.tries === 1 ? [null, PROXY] : [null, PROXY, PROXY])
    : (opts.tries === 1 ? [null] : [null, null, null]);
  const said = [];
  for (const proxy of routes) {
    const label = proxy ? "proxy" : "direct";
    try {
      const o = { headers, signal: AbortSignal.timeout(perTry) };
      if (proxy) o.dispatcher = new ProxyAgent(proxy);
      /* the direct attempt uses global fetch so tests can stub it; only a PROXIED attempt needs
         undici's own fetch, because Node's global fetch silently drops `dispatcher` */
      const r = await (proxy ? uFetch(url, o) : fetch(url, o));
      if (r.ok) return r.json();
      said.push(`${label}: EA ${r.status}`);
      if (r.status !== 403) break;   // only a 403 is worth trying another route
    } catch (e) {
      const cause = e && e.cause ? ` (${e.cause.code || e.cause.message || e.cause})` : "";
      said.push(`${label}: ${String((e && e.message) || e)}${cause}`);
    }
  }
  const all = said.join("; ") || "no route answered";
  throw new Error(`EA unreachable (${all}${all.includes("403") ? " — EA is throttling this host; the VM lane still reaches it" : ""})`);
}

/* ---------- EA position -> profile position ---------- */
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
// Normalize one raw EA match into { ea_match_id, played_at, clubs:[{ea_club_id,name,score,result,players[]}], went_ot }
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
        goals: +(p.skgoals || 0), assists: +(p.skassists || 0), shots: +(p.skshots || 0), hits: +(p.skhits || 0), pim: +(p.skpim || 0),
        plus_minus: +(p.skplusmin || 0), takeaways: +(p.sktakeaways || 0), giveaways: +(p.skgiveaways || 0),
        faceoffs_won: +(p.skfow || 0), faceoffs_lost: +(p.skfol || 0), time_on_ice_seconds: +(p.toiseconds || 0),
        is_goalie: isG,
        saves: isG ? +(p.glsaves || 0) : 0, shots_against: isG ? +(p.glshots || 0) : 0, goals_against: isG ? +(p.glga || 0) : 0,
        shutout: isG && +(p.glga || 0) === 0 && +(p.glshots || 0) > 0,
      };
    });
    return { ea_club_id: String(cid), name: c.details ? c.details.name : null, score: +(c.score || 0), result: +(c.result || 0), players };
  };
  const clubs = [club(clubIds[0]), club(clubIds[1])];
  return { ea_match_id: String(raw.matchId), played_at: raw.timestamp ? new Date(raw.timestamp * 1000).toISOString() : null,
           clubs, went_ot: clubs.some((c) => c.result === 5 || c.result === 6) };
}
/* Merge several normalized sessions of ONE game (a lagout chain) into a single box score.
   Sides are aligned by ea_club_id — EA does not promise the same club order across matches, and
   summing Home's stats into Away's would be a quiet catastrophe. Counting stats sum per player
   (someone who missed the resume keeps their first-session line); the score aggregates because the
   resume plays only the remaining time; overtime counts only if the DECIDING session went to OT;
   shutouts are re-judged on the combined goals against. */
const MERGE_SUM = ["goals","assists","shots","hits","pim","plus_minus","takeaways","giveaways",
  "faceoffs_won","faceoffs_lost","time_on_ice_seconds","saves","shots_against","goals_against"];
function mergeMatches(norms) {
  if (!Array.isArray(norms) || norms.length < 2) throw new Error("nothing to merge");
  norms = norms.slice().sort((a, b) => String(a.played_at || "").localeCompare(String(b.played_at || "")));
  const base = norms[0];
  const ids = base.clubs.map((c) => c.ea_club_id);
  const pairKey = ids.slice().sort().join("|");
  for (const nrm of norms.slice(1)) {
    if (nrm.clubs.map((c) => c.ea_club_id).sort().join("|") !== pairKey)
      throw new Error("Those sessions aren't all between the same two clubs — a lagout chain always is.");
  }
  const clubs = ids.map((cid) => {
    const byPlayer = {};
    let score = 0;
    for (const nrm of norms) {
      const side = nrm.clubs.find((c) => c.ea_club_id === cid);
      score += side.score || 0;
      for (const p of side.players) {
        const cur = byPlayer[p.ea_player_id];
        if (!cur) byPlayer[p.ea_player_id] = { ...p };
        else {
          MERGE_SUM.forEach((k) => { cur[k] = (cur[k] || 0) + (p[k] || 0); });
          cur.is_goalie = cur.is_goalie || p.is_goalie;
        }
      }
    }
    const players = Object.values(byPlayer);
    players.forEach((p) => { if (p.is_goalie) p.shutout = (p.goals_against || 0) === 0 && (p.shots_against || 0) > 0; });
    const first = base.clubs.find((c) => c.ea_club_id === cid);
    return { ea_club_id: cid, name: first.name, score, result: 0, players };
  });
  return {
    ea_match_id: base.ea_match_id,
    ea_match_ids: norms.map((nrm) => nrm.ea_match_id),
    played_at: base.played_at,
    went_ot: !!norms[norms.length - 1].went_ot,
    clubs,
  };
}
// Best-effort EA player -> CGHL profile (prior pickup link, then site gamertag).
/* The exact ea_id match dies on the smallest drift — a space ("Magsin EH" vs "MagsinEH"), a
   variant spelling, an emoji-wrapped site gamertag, an EA id the player never filled in. Fall
   back to a squashed-pattern search across every name field a player owns (* is PostgREST's
   ilike wildcard): first the tokens joined by wildcards (spacing-insensitive), then wrapped in
   wildcards (containment, for decorated gamertags). A pattern matching MORE than one profile is
   treated as NO match — crediting the wrong person's stats is far worse than leaving a line
   unlinked for staff to attach. KEEP IN SYNC with fuzzyProfile in ingest-stats.js. */
async function fuzzyProfile(gt) {
  const toks = gt.split(/\s+/).filter(Boolean);
  if (!toks.length) return null;
  for (const pat of [toks.join("*"), `*${toks.join("*")}*`]) {
    const q = encodeURIComponent(pat);
    /* v5.36: never a deleted record; this importer has no club-evidence check after it (review 2026-12-11) */
    const rows = await sbGet(`profiles?or=(ea_id.ilike.${q},platform_gamertag.ilike.${q},gamertag.ilike.${q},discord_username.ilike.${q})&deleted_at=is.null&select=id&limit=2`);
    const ids = [...new Set((rows || []).map((r) => r.id))];
    if (ids.length === 1) return ids[0];
    if (ids.length > 1) return null;   // ambiguous — a looser pattern can only get MORE ambiguous
  }
  return null;
}

async function resolveProfile(entry, cache) {
  if (cache.has(entry.ea_player_id)) return cache.get(entry.ea_player_id);
  let pid = null;
  const gt = (entry.gamertag || "").replace(/[%,()*]/g, "").trim();
  const eid = encodeURIComponent(entry.ea_player_id);
  // prior EA-persona link, from pickups OR from league box scores (read-only; league data is untouched)
  let prev = await sbGet(`pickup_stats?ea_player_id=eq.${eid}&profile_id=not.is.null&select=profile_id&limit=1`);
  if (!prev[0]) prev = await sbGet(`game_stats?ea_player_id=eq.${eid}&profile_id=not.is.null&select=profile_id&limit=1`);
  if (prev[0]) pid = prev[0].profile_id;
  // Match the EA gamertag from the box score to the EA ID the player entered on their profile
  // (profiles.ea_id) — NOT their site gamertag/display name.
  if (!pid && gt) { const pr = await sbGet(`profiles?ea_id=ilike.${encodeURIComponent(gt)}&select=id&limit=1`); if (pr[0]) pid = pr[0].id; }
  if (!pid && gt) pid = await fuzzyProfile(gt);
  cache.set(entry.ea_player_id, pid); return pid;
}

export const _internals = { matchLobbyForImport, normalizeMatch, mapPos, mergeMatches, resolveProfile };

export const handler = async (event) => {
  /* Both diagnostics below reach EA through the PAID residential proxy, and both used to run
     before any auth check on a public domain — anyone who learned the URL could spend our
     proxy bandwidth and our EA rate budget in a loop. Same gate parse-screenshots.js uses. */
  const _diagOk = () => {
    const k = event.headers && (event.headers["x-ingest-key"] || event.headers["X-Ingest-Key"]);
    return !!(process.env.INGEST_KEY && k === process.env.INGEST_KEY);
  };
  if (event.httpMethod === "GET" && (event.queryStringParameters || {}).diag && !_diagOk()) {
    return { statusCode: 401, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "diagnostics require x-ingest-key" }) };
  }
  // temp diag: is the residential proxy set, and does an EA call through it work?
  if (event.httpMethod === "GET" && (event.queryStringParameters || {}).diag === "puproxy9") {
    const out = { proxySet: !!PROXY, node: process.version };
    const { ProxyAgent, fetch: uFetch } = await import("undici");
    try { const d = await uFetch("https://api.ipify.org?format=json", { signal: AbortSignal.timeout(6000) }); out.directIp = (await d.json()).ip; } catch (e) { out.directIp = "err: " + String(e.message || e); }
    if (PROXY) { try { const d = await uFetch("https://api.ipify.org?format=json", { dispatcher: new ProxyAgent(PROXY), signal: AbortSignal.timeout(9000) }); out.proxyIp = (await d.json()).ip; } catch (e) { out.proxyIp = "err: " + String(e.message || e); } }
    out.proxyApplied = out.proxyIp && out.proxyIp !== out.directIp && !String(out.proxyIp).startsWith("err");
    try { const d = await eaFetch(`https://proclubs.ea.com/api/nhl/clubs/search?platform=${PLATFORM}&clubName=test`); out.eaTest = "ok"; out.shape = Array.isArray(d) ? ("array " + d.length) : ("obj " + Object.keys(d || {}).length); }
    catch (e) { out.eaTest = String(e.message || e); }
    return reply(out);
  }
  /* Release-day readiness probe (built for the NHL 27 launch, useful every year):
     GET ?diag=ea27check&club=<name>   — searches EA for the club, pulls its recent private
     matches through the production transport (residential proxy), and checks the response
     against EVERY field the ingest parsers read. "contract.ok" true = the pipeline's
     assumptions hold on whatever title EA is serving. Optional &clubId= skips the search. */
  if (event.httpMethod === "GET" && (event.queryStringParameters || {}).diag === "ea27check") {
    const qp = event.queryStringParameters || {};
    /* &platform= override: if a new title changes the platform pool token, this finds the
       working one without a deploy (e.g. platform=common-gen6) */
    const PLAT = String(qp.platform || PLATFORM).replace(/[^a-z0-9-]/gi, "");
    const out = { platform: PLAT };
    try {
      let clubId = String(qp.clubId || "").trim(), clubName = null;
      if (!clubId) {
        const name = String(qp.club || "").trim();
        if (!name) return reply({ error: "pass &club=<EA club name> (or &clubId=)" }, 400);
        const d = await eaFetch(`https://proclubs.ea.com/api/nhl/clubs/search?platform=${PLAT}&clubName=${encodeURIComponent(name)}`);
        const list = Array.isArray(d)
          ? d.map((c) => ({ clubId: String(c.clubId || c.clubInfo?.clubId || ""), name: c.name || c.clubInfo?.name }))
          : Object.entries(d || {}).map(([cid, c]) => ({ clubId: String((c && c.clubId) || cid), name: (c && (c.name || (c.clubInfo && c.clubInfo.name))) || null }));
        const found = list.filter((c) => c.clubId && c.name);
        out.search = { count: found.length, first: found[0] || null };
        if (!found.length) return reply(out);
        clubId = found[0].clubId; clubName = found[0].name;
      }
      const raw = await eaFetch(`https://proclubs.ea.com/api/nhl/clubs/matches?matchType=club_private&platform=${PLAT}&clubIds=${encodeURIComponent(clubId)}`);
      const matches = Array.isArray(raw) ? raw : [];
      out.matches = { clubId, clubName, count: matches.length };
      const m = matches[0];
      if (m) {
        const missing = [];
        if (!m.matchId) missing.push("matchId");
        if (!m.timestamp) missing.push("timestamp");
        const cids = Object.keys(m.clubs || {});
        if (cids.length !== 2) missing.push(`clubs (2 sides, saw ${cids.length})`);
        const c0 = (m.clubs || {})[cids[0]] || {};
        if (c0.score == null) missing.push("clubs.score");
        if (!(c0.details && c0.details.name)) missing.push("clubs.details.name");
        const roster = (m.players && m.players[cids[0]]) || {};
        const p0 = Object.values(roster)[0];
        if (!p0) missing.push("players roster");
        else {
          for (const f of ["position","playername","toiseconds","skgoals","skassists","skshots","skhits","skpim",
                           "skplusmin","sktakeaways","skgiveaways","skfow","skfol","skppg","skshg","skgwg","skbs",
                           "skinterceptions","skpasses","skpassattempts","skshotattempts","skpossession",
                           "skpenaltiesdrawn","skdeflections","sksaucerpasses"])
            if (p0[f] === undefined) missing.push(f);
          const goalie = Object.values(m.players[cids[0]] || {}).concat(Object.values(m.players[cids[1]] || {}))
            .find((p) => String(p.position || "").toLowerCase().includes("goalie"));
          if (goalie) for (const f of ["glsaves","glshots","glga"]) { if (goalie[f] === undefined) missing.push(f); }
          else out.matches.note = "no goalie in the sampled match — gl* fields unchecked";
        }
        out.contract = { ok: missing.length === 0, missing, matchId: String(m.matchId || "?"),
          playedAt: m.timestamp ? new Date(m.timestamp * 1000).toISOString() : null };
      } else {
        out.contract = { ok: null, note: "club has no recent private matches — EA only keeps the last few; re-run after this club plays" };
      }
    } catch (e) { out.error = String(e.message || e); }
    return reply(out);
  }
  if (event.httpMethod !== "POST") return reply({ error: "POST only" }, 405);
  if (!SB_URL || !SB_KEY) return reply({ error: "server not configured" }, 500);
  const h = event.headers || {};
  const token = String(h.authorization || h.Authorization || "").replace(/^Bearer\s+/i, "");
  const uid = await authUser(token);
  if (!uid) return reply({ error: "Sign in to import a game." }, 401);
  /* v5.06 (review of v5.03, critic 0): an expelled member keeps a session (the ban screen) but imports nothing (Rule 7.2); this
     endpoint writes with the service role, so it reads the ban itself. A failed read refuses, never lets through */
  let who;
  try { who = (await sbGet(`profiles?id=eq.${uid}&select=banned&limit=1`))[0]; }
  catch (e) { console.error("pickup-import: the member's profile could not be read:", e && e.message); return reply({ error: "The league could not check your account. Try again." }, 503); }
  if (!who) return reply({ error: "Your league profile was not found. Sign in again." }, 403);
  if (who.banned) return reply({ error: "Your access to the league has been revoked, so you cannot import a game (Rule 7.2)." }, 403);

  let body; try { body = JSON.parse(event.body || "{}"); } catch (e) { return reply({ error: "bad json" }, 400); }
  const action = body.action;

  try {
    if (action === "search") {
      const name = String(body.clubName || "").trim();
      if (name.length < 2) return reply({ error: "Enter at least 2 characters." }, 400);
      const got = await eaRelay(DB, "search", name, { answerId: body.eaLookup, requestedBy: uid });
      if (got.pending) return reply({ eaPending: got.pending });
      const data = got.raw;
      // EA returns an object keyed by clubId (or sometimes an array); normalize to a small list.
      const list = Array.isArray(data)
        ? data.map((c) => ({ clubId: String(c.clubId || c.clubInfo?.clubId || ""), name: c.name || c.clubInfo?.name, memberCount: c.memberCount }))
        : Object.entries(data || {}).map(([clubId, c]) => ({ clubId: String((c && c.clubId) || clubId), name: (c && (c.name || (c.clubInfo && c.clubInfo.name))) || null, memberCount: c && c.memberCount }));
      return reply({ clubs: list.filter((c) => c.clubId && c.name).slice(0, 15) });
    }

    if (action === "matches") {
      const clubId = String(body.clubId || "").trim();
      if (!clubId) return reply({ error: "Missing clubId." }, 400);
      const got = await eaRelay(DB, "matches", clubId, { answerId: body.eaLookup, requestedBy: uid });
      if (got.pending) return reply({ eaPending: got.pending });
      const raw = got.raw;
      const list = (Array.isArray(raw) ? raw : []).map((m) => {
        const n = normalizeMatch(m); if (!n) return null;
        /* the longest time-on-ice in the match is the best proxy for how much game was played —
           the UI flags visibly short sessions as likely lagout fragments */
        const toi = n.clubs.flatMap((c) => c.players.map((p) => p.time_on_ice_seconds || 0));
        return { matchId: n.ea_match_id, playedAt: n.played_at, wentOt: n.went_ot,
          minutes: Math.round(Math.max(0, ...toi) / 60),
          a: { name: n.clubs[0].name, score: n.clubs[0].score }, b: { name: n.clubs[1].name, score: n.clubs[1].score } };
      }).filter(Boolean);
      return reply({ matches: list });
    }

    if (action === "import") {
      const clubId = String(body.clubId || "").trim();
      /* one id imports a game; several ids merge a lagout chain into ONE game */
      const matchIds = (Array.isArray(body.matchIds) && body.matchIds.length
        ? body.matchIds : (body.matchId != null ? [body.matchId] : [])).map((x) => String(x).trim()).filter(Boolean);
      if (!clubId || !matchIds.length) return reply({ error: "Missing clubId/matchId." }, 400);
      if (matchIds.length > 4) return reply({ error: "That's more than four sessions — a lagout chain shouldn't need that. Merge fewer." }, 400);
      if (new Set(matchIds).size !== matchIds.length) return reply({ error: "The same session is selected twice." }, 400);

      /* already imported? Any selected session — whether it was a game of its own OR a segment of
         an earlier merge — refuses the whole import, or a merged game could be double-counted one
         session at a time. */
      const idList = matchIds.map(encodeURIComponent).join(",");
      const dup = await sbGet(`pickup_games?or=(ea_match_id.in.(${idList}),ea_match_ids.ov.{${idList}})&select=id&limit=1`);
      if (dup[0]) return reply({ error: matchIds.length > 1
        ? "One of those sessions is already part of an imported game." : "That game was already imported.", pickupGameId: dup[0].id }, 409);

      /* v4.36: a league sitting is never imported as a pickup game (a struck one would put back stats the league removed).
         Filed on a game, or in the league archive as anything but `ignored` (merged, struck, incomplete, or unmatched:
         a possible league game still waiting for the statistics desk), refuses before EA is asked for anything. */
      const [filedL, logL] = await Promise.all([
        sbGet(`games?ea_match_id=in.(${idList})&select=id&limit=1`),
        sbGet(`ea_ingest_log?ea_match_id=in.(${idList})&select=ea_match_id,status,game_id`)]);
      const lg = filedL[0] ? { game_id: filedL[0].id } : (logL || []).find((r) => r.game_id || r.status !== "ignored");
      if (lg) return reply({ error: lg.game_id
        ? "That session is a filed league game. League games are kept by the statistics desk, never as pickup games."
        : "The statistics desk has that session on its list as a possible league game. Ask them before importing it.", leagueGameId: lg.game_id || null }, 409);

      /* v4.34: the match list the bot fetched when the staffer listed this club's games (up to a day old) is the
         one they picked from; only when a picked session is missing from it is EA asked again, once */
      let got = await eaRelay(DB, "matches", clubId, { maxAgeMs: 24 * 3600 * 1000, answerId: body.eaLookup, requestedBy: uid });
      if (got.pending) return reply({ eaPending: got.pending });
      const pick = (raw) => matchIds.map((id) => (Array.isArray(raw) ? raw : []).find((m) => String(m.matchId) === id));
      let picked = pick(got.raw);
      if (picked.some((m) => !m) && !got.viaAnswer) {
        got = await eaRelay(DB, "matches", clubId, { maxAgeMs: 0, requestedBy: uid });
        if (got.pending) return reply({ eaPending: got.pending });
        picked = pick(got.raw);
      }
      if (picked.some((m) => !m)) return reply({ error: "A selected match is no longer in the club's recent history (EA only keeps the last few). Use the screenshot importer instead." }, 404);
      const norms = picked.map(normalizeMatch);
      if (norms.some((nrm) => !nrm)) return reply({ error: "Couldn't read one of those matches (need exactly 2 clubs)." }, 422);
      let norm;
      try { norm = matchIds.length > 1 ? mergeMatches(norms) : { ...norms[0], ea_match_ids: [norms[0].ea_match_id] }; }
      catch (e) { return reply({ error: String(e.message || e) }, 422); }

      // resolve profiles for both clubs' players
      const cache = new Map();
      const sides = ["A", "B"];
      const rows = [];
      const preview = [];
      for (let i = 0; i < 2; i++) {
        for (const p of norm.clubs[i].players) {
          const profile_id = await resolveProfile(p, cache);
          rows.push({ profile_id, ea_player_id: p.ea_player_id, skater_name: p.gamertag, team_side: sides[i], position: p.position,
            goals: p.goals, assists: p.assists, shots: p.shots, hits: p.hits, pim: p.pim, plus_minus: p.plus_minus,
            takeaways: p.takeaways, giveaways: p.giveaways, faceoffs_won: p.faceoffs_won, faceoffs_lost: p.faceoffs_lost,
            time_on_ice_seconds: p.time_on_ice_seconds, is_goalie: p.is_goalie, saves: p.saves, shots_against: p.shots_against,
            goals_against: p.goals_against, shutout: p.shutout });
          preview.push({ name: p.gamertag, matched: !!profile_id, side: sides[i], goals: p.goals, assists: p.assists });
        }
      }

      const imgProfile = await sbGet(`profiles?id=eq.${uid}&select=id&limit=1`).catch(() => []);
      const game = await sbSend("POST", "pickup_games?select=id", {
        ea_match_id: norm.ea_match_id, ea_match_ids: norm.ea_match_ids, source: "ea", played_at: norm.played_at,
        club_a: norm.clubs[0].name, club_b: norm.clubs[1].name, score_a: norm.clubs[0].score, score_b: norm.clubs[1].score,
        went_ot: norm.went_ot, imported_by: (imgProfile[0] && imgProfile[0].id) || null,
      }, "return=representation");
      const pickupGameId = Array.isArray(game) ? game[0].id : game.id;
      await sbSend("POST", "pickup_stats", rows.map((r) => ({ ...r, pickup_game_id: pickupGameId })), "return=minimal");

      const unmatched = preview.filter((p) => !p.matched).length;
      /* if this game came out of a Discord pickup lobby, thank the room and let the sweep clear it */
      let lobbyClosed = null;
      try { lobbyClosed = await closePlayedLobby(rows); } catch (e) { /* never fail an import over cleanup */ }
      /* v4.36: the club names, so the Stats manager's result line can say which game was imported */
      return reply({ ok: true, pickupGameId, players: preview, unmatched, lobbyClosed, sessions: matchIds.length,
        clubA: norm.clubs[0].name, clubB: norm.clubs[1].name });
    }

    return reply({ error: "Unknown action." }, 400);
  } catch (e) {
    return reply({ error: String(e.message || e) }, 200);
  }
};
