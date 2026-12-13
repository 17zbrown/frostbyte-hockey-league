/* v4.94: the screenshots for the Season 2 FAQ guides, taken from the REAL Season 2 site (tools/ui/mock live mode: the page
   as the site build ships it, signed in as a persona, every network read answered here, nothing reaching production).
   Commissioner, 2026-12-01: "rewrite all the FAQs to match the new site design and rules", then "Make sure they are all
   in 16x9 ratio". The September guides drove the classic site through a fake league and came out as tall posters; this
   suite feeds tools/guides/s2/build-deck.cjs, which lays the captures on 1920x1080 slides.
     GUIDE_TOPIC=signup node tools/ui/run.cjs --suite guides/shots        (one topic a run: the watchdog ends a run at 10 minutes)
   Each topic is tools/guides/s2/<topic>/shots.cjs: { clock: "<ISO>", shots: async (kit) => { ... } }. The clock is the
   world's "now" (Node's and the page's, flowing from there), so a slide never prints the recording's date.
   Outputs go to GUIDE_OUT (default ~/Developer/cghl-private/guides/s2/shots/<topic>/), never into git: they come from
   private recordings. Every member in them is FICTIONAL: each real gamertag and display name in a body is replaced by a
   made-up handle, and every capture's page text is checked against the private denylist (tools/ui/privacy-names.cjs);
   a hit fails the capture and its PNG is deleted. A capture also fails on a page error, a read the mock did not expect,
   or a clip or mark selector that matches nothing. */
const S2_BASE = process.env.S2_BASE || (() => { throw new Error("S2_BASE unset: run through tools/ui/run.cjs"); })();
const fs = require("fs"), os = require("os"), path = require("path");
const REPO = path.resolve(__dirname, "../../..");
const PRIV = path.join(os.homedir(), "Developer/cghl-private");
const TOPIC = process.env.GUIDE_TOPIC || (() => { throw new Error("GUIDE_TOPIC unset: name one folder of tools/guides/s2"); })();
const SPEC = require(path.join(REPO, "tools/guides/s2", TOPIC, "shots.cjs"));
const OUT = path.join(process.env.GUIDE_OUT || path.join(PRIV, "guides/s2/shots"), TOPIC);

/* the world's clock, set before anything reads Date.now (market-world.cjs dates its nights at require time) */
const T0 = Date.parse(SPEC.clock), R0 = Date.now(), realNow = Date.now;
if (!T0) throw new Error(TOPIC + "/shots.cjs: clock must be an ISO instant, not " + SPEC.clock);
Date.now = () => T0 + (realNow() - R0);

const mock = require(process.env.S2_MOCK);
const { chromium } = require(mock.PW);
const { loadDenylist, nameMatcher, mask } = require(path.join(REPO, "tools/ui/privacy-names.cjs"));
const FIX = path.join(PRIV, "fixtures"), LOGOS = path.join(PRIV, "assets/logos");
/* v5.11: the recordings predate public.team_seasons; mock.v511 gives them the structure migration's backfill */
const need = (f) => { const p = path.join(FIX, f); if (!fs.existsSync(p)) throw new Error("missing private input " + p); return mock.v511(JSON.parse(fs.readFileSync(p, "utf8"))); };
/* the b-current recording: Season 2 as production holds it (ten rounds, $30M); the harness's default Season 2 recording
   is older (nine rounds, $50M), so every read the guides show is answered from this one */
const CUR = need("s2_league-anon-2026-11-24b-current.json"), S1 = need("s2_league-anon-2026-11-24b-season1.json");
/* 2026-12-12 (commissioner: "Rebuild any FAQ files that hold old data or rules"): Season 2's rules as production holds them
   since the rulings of 2026-12-11 (v5.34) and 2026-12-12 (v5.43), read from public.seasons and season_rules(Season 2) that
   night: a fifteen-player roster (Owner, GM and thirteen picks), thirteen rounds paying $3.75M down to $750K, a $32M cap, a
   twelve-game playoff floor, and three games before a pool player can be bid on (mk.bid_gp). The b-current recording
   predates them (twelve, ten rounds, $30M, six games), and the guides showed those numbers until this, so every Season 2
   body and every market world takes these. The minimums (six forwards, four defensemen, one goaltender) are the mock's
   QUOTA_MIN, the recordings' one stand-in (v5.45). A change to Season 2's rules changes these two lines and the decks. */
const S2_NOW = { roster_max: 15, salary_cap: 32000000, draft_rounds: 13, playoff_min_gp: 12 };
const MK_NOW = Object.assign({}, mock.MARKET_RULES, { bid_gp: 3 });
/* the roster minimums of Rule S2.4 (season_rules quota_min: six forwards, four defensemen, one goaltender since v5.43) */
const QUOTA_NOW = { F: 6, D: 4, G: 1 };
Object.assign(CUR.seasons.find((x) => x.number === CUR.season), S2_NOW);
const clone = (x) => JSON.parse(JSON.stringify(x));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, passes = 0;
const A = (name, cond, more) => { console.log((cond ? "PASS " : "FAIL ") + name + (cond || more == null ? "" : "  (" + more + ")")); if (cond) passes++; else fails++; return cond; };

/* ---------- fictional members ---------- */
const W1 = ["Frost", "Ridge", "Slap", "Blue", "Iron", "North", "Split", "Point", "Crease", "Wrist", "Snap", "Rink", "Cold", "Steel", "Bench", "Late", "Top", "Back", "Low", "High", "Far", "Quick"];
const W2 = ["Line", "Shot", "Wolf", "Pass", "Wall", "Hawk", "Lane", "Edge", "Drift", "Blade", "Post", "Bar", "Deke", "Rush", "Gap", "Fox", "Owl", "Bear", "Jet", "Mitt", "Lace", "Tape"];
const ids = [...new Set(CUR.people.concat(S1.people).map((x) => x.id))].sort();
const FAKE = new Map(ids.map((id, i) => [id, W1[i % W1.length] + W2[Math.floor(i / W1.length) % W2.length] + (11 + ((i * 37) % 89))]));
const realToFake = new Map();
for (const x of CUR.people.concat(S1.people)) for (const k of ["gamertag", "display_name"]) if (x[k] && x[k].trim().length > 1) realToFake.set(x[k], FAKE.get(x.id));
for (const x of CUR.signups.concat(S1.signups || [])) if (x.gamertag && FAKE.has(x.profile_id)) realToFake.set(x.gamertag, FAKE.get(x.profile_id));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NAME_RE = new RegExp("(?<![A-Za-z0-9])(" + [...realToFake.keys()].sort((a, b) => b.length - a.length).map(esc).join("|") + ")(?![A-Za-z0-9])", "g");
/* every string in a body: a whole real name becomes its member's fictional one (keys too: career is keyed by id, not name) */
function fictional(x) {
  if (typeof x === "string") return x.replace(NAME_RE, (m) => realToFake.get(m));
  if (Array.isArray(x)) return x.map(fictional);
  if (x && typeof x === "object") { const o = {}; for (const k of Object.keys(x)) o[k] = fictional(x[k]); return o; }
  return x;
}
for (const f of FAKE.values()) if (realToFake.has(f)) throw new Error("a fictional handle equals a real member's name; change the word lists");
/* v4.96: each fictional member's suggested server (profiles.preferred_server, a production column Team HQ's Game nights
   reads for Rule 4.2 p9), made up and fixed by position in the list; some answer nothing, as real rosters do */
const SRV = (i) => [null, "NA Central", "NA Central", "NA Northeast", null, "NA Central", "NA West", "NA Northeast"][i % 8];
const DENY_RE = nameMatcher(loadDenylist(process.env.CGHL_DENYLIST || path.join(PRIV, "privacy-denylist.txt")));

/* ---------- Season 2 bodies ---------- */
const iso = (ms) => new Date(ms).toISOString();
const NIGHT = ["2026-12-17T02:00:00+00:00", "2026-12-17T02:35:00+00:00", "2026-12-17T03:10:00+00:00"];   /* Wed Dec 16: 9:00, 9:35, 10:10 PM ET */
const PAIRS = [[[0, 1], [2, 3], [4, 5], [6, 7]], [[0, 2], [1, 3], [4, 6], [5, 7]], [[0, 3], [1, 2], [4, 7], [5, 6]]];
/* world: "signup" (Season 2 taking sign-ups, as recorded), "draft" (clubs seated, the draft not yet run), "schedule" (the
   draft done, eight players a club, no games yet), "tonight" (the same clubs and Week 1's first night: twelve games over
   9:00, 9:35 and 10:10 PM ET). persona/session put that member on a club (a roster spot, or the seat's club) */
function body(world, persona, session) {
  const b = clone(CUR);
  b.teams.forEach((t) => { if (t.logo_url) t.logo_url = "assets/logos/" + t.logo_url.split("/").pop(); });
  const s = persona ? mock.liveSessionOf(persona, session) : {};
  if (world !== "signup") {
    const per = world === "draft" ? 2 : 8;
    b.rosters.spots = b.teams.flatMap((t) => S1.rosters.spots.filter((x) => x.team === t.code).slice(0, per)
      .map((x) => Object.assign({}, x, { team_id: t.id, team: t.code, squad: "pro", status: "active", salary: Math.max(750000, x.salary || 0) })));
    if (s.profileId && s.teamId) {
      const t = b.teams.find((x) => x.id === s.teamId);
      b.rosters.spots = b.rosters.spots.filter((x) => x.profile_id !== s.profileId)
        .concat([Object.assign({}, b.rosters.spots[0], { id: "mock-me", profile_id: s.profileId, team_id: t.id, team: t.code, position: "C", salary: s.seat ? 0 : 750000 })]);
    }
  }
  if (world === "schedule" || world === "tonight") b.draft = { state: { status: "complete", season_number: 2 }, picks: [] };
  if (world === "tonight") {
    const T = b.teams; let n = 0;
    b.games = [];
    NIGHT.forEach((at, k) => PAIRS[k].forEach((pr) => { const h = T[pr[0]], a = T[pr[1]];
      b.games.push({ id: "00000000-0000-4000-8000-0000000001" + String(n++).padStart(2, "0"), week: 1, stage: "regular", status: "scheduled", voided: false, forfeit: null, went_ot: false,
        home: h.code, away: a.code, home_team_id: h.id, away_team_id: a.id, home_score: null, away_score: null, scheduled_at: at, rescheduled_from: null }); }));
  }
  b.generated = iso(Date.now());
  return b;
}
/* the tables live.js and the pages read, from the same body (the harness's defaults come from its older recording) */
function tablesFor(b, s) {
  const cur = b.seasons.find((x) => x.number === b.season);
  const teams = clone(b.teams).map((t) => Object.assign({ ea_club_id: null, ea_club_name: null, discord_role_id: null, discord_channel_id: null }, t));
  if (s.seat) teams.find((t) => t.id === s.teamId)[s.seat + "_profile_id"] = s.profileId;
  return {
    profiles: b.people.map((x, i) => ({ id: x.id, gamertag: x.gamertag, display_name: x.display_name, avatar_url: x.avatar_url, role: x.role, banned: !!x.banned, ban_reason: null, discord_id: null, discord_username: null, in_guild: true, preferred_server: SRV(i) })),
    teams, seasons: clone(b.seasons), season_registrations: [],   /* v4.99: the Register form reads the member's own sign-up */
    roster_spots: b.rosters.spots.map((x) => Object.assign({ season_id: cur.id, teams: { code: x.team } }, x)),
    availability: [], team_lines: [], team_line_plan: [], games_public: [], game_lineups: [], game_vetoes: [], pickup_stats: []
  };
}

/* ---------- the kit a topic's shots.cjs drives ---------- */
const run = { browser: null, ctxs: [], manifest: {} };
const crests = (ctx) => ctx.route("**/storage/v1/object/public/team-logos/**", (r) => {
  const f = path.join(LOGOS, path.basename(new URL(r.request().url()).pathname));
  return fs.existsSync(f) ? r.fulfill({ status: 200, contentType: "image/webp", body: fs.readFileSync(f) }) : r.fallback();
});
const pinPage = (ctx, theme) => ctx.addInitScript((a) => {
  /* the page's clock is the world's: Date.now() and an argless new Date() both flow from it */
  const R = Date, real = R.now.bind(R), r0 = real(), now = () => a.t + (real() - r0);
  function D(...x) { if (!new.target) return new R(now()).toString(); return x.length ? new R(...x) : new R(now()); }
  D.prototype = R.prototype; D.now = now; D.parse = R.parse; D.UTC = R.UTC;
  window.Date = D;
  try { localStorage.setItem("s2.introSeen", "true"); localStorage.setItem("s2.survey", JSON.stringify({ done: "2026-11-24T00:00:00.000Z", from: "daily" })); localStorage.setItem("s2.theme", JSON.stringify(a.theme)); } catch (e) { /* storage blocked: the pop-ups would show and the denylist check still runs */ }
}, { t: Date.now(), theme: theme || "light" });
const errsOf = new WeakMap();
function watch(ctx, p) { const e = []; errsOf.set(p, { e, ctx }); p.on("pageerror", (x) => e.push("pageerror: " + x.message)); return p; }

const kit = {
  mock, clone, wait, iso, body, fictional, NIGHT, CUR, S1,
  /* o: persona, session, hash, world (or body: a finished body), edit(b) (change the body), tables, rpcs, writes, width, height, dsf, theme */
  async open(o) {
    const persona = o.persona || "anon", s = mock.liveSessionOf(persona, o.session);
    let b0 = o.body || body(o.world || "signup", persona, o.session);
    if (o.edit) b0 = o.edit(b0) || b0;
    const b = fictional(b0);
    const ctx = await run.browser.newContext({ viewport: { width: o.width || 1440, height: o.height || 810 }, deviceScaleFactor: o.dsf || 2, reducedMotion: "reduce" });
    run.ctxs.push(ctx);
    await pinPage(ctx, o.theme);
    const cur = b.seasons.find((x) => x.number === b.season);
    await mock.install(ctx, Object.assign({ live: true, persona, writes: o.writes || {},
      tables: Object.assign(tablesFor(b, s), o.tables || {}),
      rpcs: Object.assign({ s2_league: (a) => mock.ok(+a.p_season === 1 ? fictional(clone(S1)) : clone(b)), statistical_title_board: mock.ok([]),
        season_rules: mock.ok({ format: cur.format, roster_max: cur.roster_max, salary_cap: cur.salary_cap, mk: clone(MK_NOW) }),
        my_discord_accounts: mock.ok({ current: null, accounts: [], in_guild: true }) }, o.rpcs || {}) }, o.session ? { session: o.session } : {}));
    await crests(ctx);
    const p = watch(ctx, await ctx.newPage());
    await p.goto(S2_BASE + (o.hash || "#/today"));
    await p.waitForFunction(() => window.S2 && S2.M && S2.LIVE && document.querySelector("#page > :not(.empty-state)"), null, { timeout: 30000 });
    await p.evaluate(() => document.fonts.ready);
    await wait(o.settle == null ? 1200 : o.settle);
    return { ctx, p, b };
  },
  /* the Season 2 market (tools/ui/market-world.cjs), its people made fictional; returns { ctx, p, W } */
  W: null,
  market() {
    if (!kit.W) {
      /* every fresh market world carries Season 2's rules as production holds them (S2_NOW, MK_NOW above), never the
         market world's own older defaults (twelve, $30M, six games) */
      /* 2026-12-12 (commissioner: "Rebuild any FAQ files that hold old data or rules"): w.s2 also carries the minimums,
         which the world's club state and bid door read with the roster limit and the cap (market-world.cjs cs), and the
         world counts a pool player's games against six (fresh, shared with the site suites), so every pool row's games
         still owed are counted against three here. The member persona has played two games (Week 1's three nights), one
         short of three, so the pool deck's Road to three shows them on it, and bidding (Sat, Dec 19) and pool (Wed, Jan 6,
         the next game night) agree. */
      const W = require(path.join(REPO, "tools/ui/market-world.cjs"))(mock), reset = W.reset, bidGp = MK_NOW.bid_gp;
      W.reset = () => { const w = reset(); w.s2 = Object.assign({ quota_min: Object.assign({}, QUOTA_NOW) }, S2_NOW); w.rules = clone(MK_NOW);
        w.pool.forEach((x) => { if (x.profile_id === W.MEMBER) x.gp = 2; x.needs = Math.max(0, bidGp - x.gp); x.eligible = x.gp >= bidGp; });
        return w; };
      kit.W = W;
    }
    return kit.W;
  },
  async openMarket(persona, hash, o) {
    o = o || {};
    const W = kit.market(), base = W.rpcs(persona).s2_league;
    const people = fictional(clone(W.S2B.people));
    const { ctx, p } = await W.open(run.browser, persona, hash, Object.assign({}, o, { width: o.width || 1440, height: o.height || 810, ctx: { reducedMotion: "reduce", deviceScaleFactor: o.dsf || 2 },
      tables: Object.assign({ season_registrations: [], availability: [], team_lines: [], team_line_plan: [], games_public: [], game_lineups: [], game_vetoes: [],
        profiles: people.map((x, i) => ({ id: x.id, gamertag: x.gamertag, display_name: x.display_name, avatar_url: x.avatar_url, role: x.role, banned: !!x.banned, ban_reason: null, discord_id: null, discord_username: null, in_guild: true, preferred_server: SRV(i) })) }, o.tables || {}),
      rpcs: Object.assign({ s2_league: (a) => { const r = base(a); if (r.data) { r.data = fictional(r.data); r.data.generated = iso(Date.now()); (r.data.teams || []).forEach((t) => { if (t.logo_url) t.logo_url = "assets/logos/" + t.logo_url.split("/").pop(); }); } return r; } }, o.rpcs || {}) }));
    run.ctxs.push(ctx);
    await pinPage(ctx, o.theme);
    await crests(ctx);
    watch(ctx, p);
    await p.reload();
    await p.waitForFunction(() => window.S2 && S2.market && S2.market.status().loaded, null, { timeout: 20000 });
    await p.evaluate(() => document.fonts.ready);
    await wait(o.settle == null ? 900 : o.settle);
    return { ctx, p, W };
  },
  /* one capture: o.clip a selector (that element, padded by o.pad px) or null (the viewport); o.scroll a selector put at
     the top first (o.offset px below the header); o.marks { "1": selector, ... } (each mark's box in % of the capture,
     for the deck's numbered pucks; the number must be the step's) */
  async snap(p, name, o) {
    o = o || {};
    const key = TOPIC + "/" + name, file = path.join(OUT, name + ".png");
    fs.mkdirSync(OUT, { recursive: true });
    try {
      if (o.scroll) {
        const found = await p.evaluate((a) => { const e = document.querySelector(a.q); if (!e) return false; e.scrollIntoView({ block: "start" }); window.scrollBy(0, -(a.off == null ? 90 : a.off)); return true; }, { q: o.scroll, off: o.offset });
        if (!A(key + ": scroll target " + o.scroll, found)) return null;
      }
      await p.evaluate(() => S2.settle && S2.settle(document.body));
      await wait(350);
      let box = null;
      if (o.clip) {
        const r = await p.evaluate((q) => { const e = document.querySelector(q); if (!e) return null; const x = e.getBoundingClientRect(); return { x: x.left, y: x.top, width: x.width, height: x.height }; }, o.clip);
        if (!A(key + ": clip " + o.clip, !!r && r.width > 0 && r.height > 0)) return null;
        const pad = o.pad == null ? 16 : o.pad, vw = await p.evaluate(() => [innerWidth, innerHeight]);
        box = { x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad) };
        box.width = Math.min(vw[0] - box.x, r.width + 2 * pad); box.height = Math.min(vw[1] - box.y, r.height + 2 * pad);
      } else if (o.box) {
        /* a box past the viewport would be cut off in the PNG while the manifest and the pucks kept the size asked for
           (pucks landed about 26 px off with no failure): the box is clamped to the viewport, so all three agree */
        const vw = await p.evaluate(() => [innerWidth, innerHeight]);
        box = { x: Math.max(0, o.box.x), y: Math.max(0, o.box.y) };
        box.width = Math.min(vw[0] - box.x, o.box.width - (box.x - o.box.x)); box.height = Math.min(vw[1] - box.y, o.box.height - (box.y - o.box.y));
        if (box.width !== o.box.width || box.height !== o.box.height) console.log("   note " + key + ": box clamped to the viewport, " + box.width + "x" + box.height);
      }
      const area = box || await p.evaluate(() => ({ x: 0, y: 0, width: innerWidth, height: innerHeight }));
      const marks = {};
      for (const n of Object.keys(o.marks || {})) {
        const m = await p.evaluate((q) => { const e = document.querySelector(q); if (!e) return null; const x = e.getBoundingClientRect(); return { x: x.left, y: x.top, width: x.width, height: x.height }; }, o.marks[n]);
        if (!A(key + ": mark " + n + " " + o.marks[n], !!m)) return null;
        marks[n] = { left: (m.x - area.x) / area.width * 100, top: (m.y - area.y) / area.height * 100, width: m.width / area.width * 100, height: m.height / area.height * 100 };
      }
      /* the names check reads the words INSIDE the capture (every text node that overlaps it): a real member's name
         elsewhere on the page never reaches the picture, and a common word on the denylist elsewhere (the rulebook's
         text) no longer fails a capture of something else */
      const text = await p.evaluate((a) => {
        const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), r = document.createRange();
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          if (!n.nodeValue.trim()) continue;
          r.selectNodeContents(n);
          for (const b of r.getClientRects()) if (b.right > a.x && b.left < a.x + a.width && b.bottom > a.y && b.top < a.y + a.height) { out.push(n.nodeValue); break; }
        }
        return out.join(" ");
      }, area);
      DENY_RE.lastIndex = 0;
      const hits = text.match(DENY_RE) || [];
      if (!A(key + ": no real member name on the page", !hits.length, hits.slice(0, 5).map(mask).join(", "))) { fs.rmSync(file, { force: true }); return null; }
      const pe = errsOf.get(p), unexpected = pe ? mock.unexpected(pe.ctx) : [];
      if (!A(key + ": no page error", !pe || !pe.e.length, pe && pe.e.slice(0, 3).join(" | "))) return null;
      if (!A(key + ": no unexpected read", !unexpected.length, JSON.stringify(unexpected.slice(0, 3)))) return null;
      await p.screenshot(Object.assign({ path: file }, box ? { clip: box } : {}));
      const dsf = await p.evaluate(() => devicePixelRatio);
      run.manifest[key] = { file, w: Math.round(area.width * dsf), h: Math.round(area.height * dsf), css: { w: area.width, h: area.height }, marks };
      A(key + ": captured " + run.manifest[key].w + "x" + run.manifest[key].h, true);
      return run.manifest[key];
    } catch (e) { A(key + ": " + (e && e.message || e).split("\n")[0], false); return null; }
  },
  text: (p, q) => p.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, " ").trim() : null; }, q),
  check: A
};
/* the names a world shows: guide prose may quote these, never a real member's */
kit.fakeName = (id) => FAKE.get(id);

(async () => {
  run.browser = await chromium.launch();
  console.log("## " + TOPIC + " at " + SPEC.clock);
  try { await SPEC.shots(kit); }
  catch (e) { A(TOPIC + ": " + (e && e.stack || e), false); }
  finally {
    for (const c of run.ctxs) await c.close().catch(() => {});
    await run.browser.close();
  }
  const mf = path.join(OUT, "manifest.json");
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(mf, JSON.stringify({ topic: TOPIC, clock: SPEC.clock, shots: run.manifest }, null, 1));
  console.log((fails ? fails + " FAILED, " : "") + passes + " passed; manifest " + mf);
  process.exit(fails ? 1 : 0);
})();
