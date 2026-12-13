/* v5.45: the Season 2 site reads the roster minimums from the database. public.season_rules(uuid) quota_min is the one
   figure every database check enforces (through roster_min_gap: draft_fits, waivers, claims, bids, trades, the minimums
   trigger, the shortfall draw), but the site kept a hard-coded copy (M.RULES.s2.min in src/s2/js/model.js and a DR_MIN
   fallback in src/s2/js/pages/league.js), so v5.34 and v5.43 each changed two places. s2_league's season rows now carry
   quota_min from season_rules (sql/2026-12-12-s2-league-quota-min-v545.sql, rehearsed rolled back on production, then
   applied), the model takes it from the row, and every page reads the model: the draft room (draft.js drMin), the Team
   HQ gauge, the training camp page, the trade builder, the Staff Desk, Control and the Season page. A row of the rule
   set without the figure is logged and leaves min null: no stale constant stands in. Browser checks: tools/ui/rulings
   ("## 12."), draftroom, ports, today, hq-market, tradepage, trade and camp, whose recordings get production's answer
   (tools/ui/mock v511). Numbering: written and applied as v5.44 (migration v544_s2_league_quota_min, whose body says v5.44); a parallel
   v5.44 shipped first, so this ships as v5.45. Run: node tools/s2-minimums-from-db-v545.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 400))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

console.log("# the database record");
const sql = R("sql/2026-12-12-s2-league-quota-min-v545.sql"), reh = R("sql/2026-12-12-s2-league-quota-min-v545.rehearsal.sql");
const code = sql.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n").replace(/\/\*[\s\S]*?\*\/(?=\s*(\n|$))/g, (m) => (/REHEARSAL|Applied as/.test(m) ? "" : m));
A("the header says why: one figure, the site kept a copy, v5.34 and v5.43 each changed two places",
  /public\.season_rules\(uuid\) quota_min is the ONE figure every database check enforces/.test(sql) && /so v5\.34\s+-- \(6\/4\/2\) and v5\.43 \(6\/4\/1\) each had to change two places/.test(sql));
A("one anchored patch on s2_league's live definition, asserted to match once",
  code.includes("pg_get_functiondef('public.s2_league(integer,text[],uuid[])'::regprocedure)")
  && code.includes("$a$\n                  'draft_rounds', s.draft_rounds, 'playoff_min_gp', s.playoff_min_gp,\n$a$;")
  && /if n <> 1 then raise exception 'v5\.44: s2_league anchor found % times', n;/.test(code) && /execute replace\(v_def, a, b\);/.test(code));
A("the added line reads season_rules for the row's own season, behind a v5.45 comment",
  code.includes("                  'quota_min', public.season_rules(s.id)->'quota_min',\n$b$;") && code.includes("/* v5.44: the season's roster minimums {F, D, G} from public.season_rules"));
A("self-checks: every row equals season_rules (null where none), Season 2 reads 6/4/1, Season 1 none, still INVOKER with an empty search_path",
  /r->'quota_min' is distinct from coalesce\(public\.season_rules\(\(r->>'id'\)::uuid\)->'quota_min', 'null'::jsonb\)/.test(code)
  && code.includes(`where (r->>'number')::int = 2) <> '{"F":6,"D":4,"G":1}'::jsonb`) && code.includes(`where (r->>'number')::int = 1) <> 'null'::jsonb`)
  && /position\('SECURITY DEFINER' in d\) > 0/.test(code) && /position\('SET search_path TO ''''' in d\) = 0/.test(code));
A("no exception handler, so a failed check aborts the migration", !/exception\s+when/i.test(sql + reh));
A("the rehearsal script carries the record's patch and checks byte for byte, between anon and authenticated probes, and ends in an uncaught raise",
  reh.includes(sql.slice(sql.indexOf("do $patch$"), sql.indexOf("end $chk$;") + "end $chk$;".length)) && /^begin;$/m.test(reh)
  && /set local role anon;/.test(reh) && /set local role authenticated;/.test(reh) && /raise exception 'v5\.44 REHEARSAL \(rolled back\)/.test(reh));
A("the rehearsal results are recorded: anon before and after, authenticated, read back rolled back",
  /REHEARSAL \(2026-12-12 ~7:12 PM ET, before the Season 2 draft/.test(sql) && /Season 1 null, Season 2 \{"D": 4, "F": 6, "G": 1\}/.test(sql)
  && /after, as authenticated: Season 1 null, Season 2/.test(sql) && /Read after: s2_league carried no quota_min \(rolled back\)/.test(sql));
A("applied under its migration name (written as v5.44, ships as v5.45) and the grant audit recorded", /Applied as migration v544_s2_league_quota_min/.test(sql) && /grant-audit\.sql returned zero\s+rows/.test(sql)
  && /so this ships as v5\.45\. The body below is exactly what was\n-- applied, so its comments and messages still say v5\.44\./.test(sql));
A("no em or en dashes in the record or the rehearsal", !DASHES.test(sql + reh));

console.log("\n# the model takes the figure from the row");
const model = R("src/s2/js/model.js");
const fn = (model.match(/const s2Rules = \(row\) => \{[\s\S]*?\n  \};/) || [])[0];
A("s2Rules is one block in model.js", !!fn);
{
  const errors = [];
  const ctx = { S2_SET: { poolNight: 3, ownMin: 3 }, console: { error: (m) => errors.push(String(m)) } };
  vm.createContext(ctx);
  vm.runInContext("var S2_SET = this.S2_SET; " + String(fn).replace("const s2Rules", "var s2Rules"), ctx);
  const run = (row) => { errors.length = 0; const r = ctx.s2Rules(row); return { r: r, errors: errors.slice() }; };
  let x = run({ number: 2, name: "Season 2", format: "basic", roster_max: 15, salary_cap: 32000000, playoff_min_gp: 12, draft_rounds: 13, quota_min: { F: 6, D: 4, G: 1 } });
  A("Season 2's row: min is its quota_min, the other numbers its own, the rulings kept, no error",
    JSON.stringify(x.r.min) === '{"F":6,"D":4,"G":1}' && x.r.limit === 15 && x.r.cap === 32000000 && x.r.draftRounds === 13 && x.r.poolNight === 3 && x.errors.length === 0, x);
  x = run({ number: 3, name: "Season 3", format: "basic", roster_max: 15, quota_min: { F: 5, D: 3, G: 2 } });
  A("a later season's own figure comes through as the database sends it (a Season 3 change needs no site code)", JSON.stringify(x.r.min) === '{"F":5,"D":3,"G":2}' && x.errors.length === 0, x);
  x = run({ number: 2, name: "Season 2", format: "basic", roster_max: 15 });
  A("a rule-set row with no quota_min is logged and leaves min null (no stale constant)", x.r.min === null && x.errors.length === 1 && /Season 2's row carries no roster minimums/.test(x.errors[0]), x);
  x = run({ number: 2, name: "Season 2", format: "basic", quota_min: { F: "6", D: 4, G: 1 } });
  A("...and so does a figure that is not three whole numbers", x.r.min === null && x.errors.length === 1, x);
  x = run({ number: 1, name: "Season 1", format: "basic", quota_min: null });
  A("Season 1 (no minimums in season_rules) logs nothing", x.r.min === null && x.errors.length === 0, x);
  x = run({ number: 4, name: "Season 4", format: "full", quota_min: null });
  A("nor does a full-format season (season_rules gives it none)", x.r.min === null && x.errors.length === 0, x);
  x = run({});
  A("nor the empty row the model passes when the season has no row yet", x.r.min === null && x.errors.length === 0, x);
}
A("the rule set's rulings hold no minimums any more", /s2: \(S2_SET = \{ poolNight: 3, ownMin: 3,/.test(model) && !/S2_SET = \{[^}]*\bmin:/.test(model));

console.log("\n# no copy left on the Season 2 site, every reader on the one figure");
{
  const files = [];
  const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).forEach((e) => {
    const p = d + "/" + e.name; if (e.isDirectory()) { if (e.name !== "data") walk(p); } else if (/\.js$/.test(e.name) && p !== "src/s2/js/rulebook.js" && p !== "src/s2/js/cg-engine.js") files.push(p); });
  walk("src/s2/js");
  /* a minimums literal: { F: n, D: n, G: n } in code with any n above zero ({ F: 0, D: 0, G: 0 } starts a count; cg-engine.js
     is the classic engine's format table of maximums, the quota) */
  const lit = (t) => (t.match(/\{\s*F:\s*\d+,\s*D:\s*\d+,\s*G:\s*\d+\s*\}/g) || []).filter((m) => /[1-9]/.test(m));
  const left = files.filter((f) => lit(strip(R(f))).length);
  A("no { F, D, G } literal in the Season 2 site's code (comments aside)", files.length > 20 && left.length === 0, left);
}
const league = R("src/s2/js/pages/league.js");
A("league.js: no DR_MIN (a copy taken at load, with a 6/4/1 fallback); the draft door reads M.RULES.s2.min when it draws",
  !/DR_MIN[.:,]/.test(strip(league)) && !/var DR_MIN\b/.test(league) && /S2\._league = \{ DR_LIMIT: DR_LIMIT, M: M,/.test(league)
  && league.includes('reach " + word(M.RULES.s2.min.F) + " forwards, " + word(M.RULES.s2.min.D) + " defense and " + word(M.RULES.s2.min.G) + (M.RULES.s2.min.G === 1 ? " goaltender" : " goaltenders") + " inside its "')
  && !/\bRv\.min\./.test(league));
A("the draft room's mirror reads the model when it draws (draft.js drMin)", /function drMin\(\) \{ return M\.RULES\.s2\.min; \}/.test(R("src/s2/js/pages/draft.js")));
A("Team HQ's gauge, the camp page and the trade builder read M.RULES.s2.min",
  /var over = Math\.max\(0, n\.total - lim\), mins = s2\.min,/.test(R("src/s2/js/pages/hq.js"))
  && /word\(M\.RULES\.s2\.min\.F\) \+ " forwards, "/.test(R("src/s2/js/pages/camp.js"))
  && /lim = s2\.limit, min = s2\.min, cap = s2\.cap;/.test(R("src/s2/js/trade.js")) && /' forwards, ' \+ M\(\)\.RULES\.s2\.min\.D \+ ' defense and ' \+ M\(\)\.RULES\.s2\.min\.G/.test(R("src/s2/js/trade.js")));
A("the Staff Desk reads the club state's mins (market_club_state, season_rules) and the model",
  (R("src/s2/js/pages/desk.js").match(/cs0\.mins\.F/g) || []).length === 2 && /s2\.min\.F \+ "F, " \+ s2\.min\.D \+ "D, " \+ s2\.min\.G \+ "G/.test(R("src/s2/js/pages/desk.js")));
A("the market's club state: live mins from market_club_state, the offline one built from the model",
  /mins: \{ F: s2\.min\.F, D: s2\.min\.D, G: s2\.min\.G \}/.test(R("src/s2/js/market.js")) && /mins: cs\.mins \|\| M\.RULES\.s2\.min,/.test(R("src/s2/js/market.js")));

console.log("\n# the browser suites' recordings get production's answer");
const mk = R("tools/ui/mock/index.cjs");
A("v511 gives a recorded row without quota_min what s2_league answers: 6/4/1 for a basic season from Season 2 on, null otherwise",
  /const QUOTA_MIN = \{ F: 6, D: 4, G: 1 \};/.test(mk)
  && mk.includes('body.seasons.forEach((s) => { if (!("quota_min" in s)) s.quota_min = s.number >= 2 && s.format !== "full" ? Object.assign({}, QUOTA_MIN) : null; });'));

console.log("\n# the changelog");
{
  const ctx = { CG: { ROUTES: {}, AFTER: {} } }; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  const e = ctx.CG.CONTENT.rulebook.changelog.filter((x) => x.version === "5.45")[0];
  A("a 5.45 entry dated 2026-12-12", !!e && e.dateIso === "2026-12-12", e && { v: e.version, d: e.dateIso });
  const words = e ? e.summary + " " + e.items.join(" ") : "";
  A("...that says the minimums now come from the database and that the rule did not change", /minimums/i.test(words) && /database/i.test(words) && /(no rule changes|rule is unchanged|rules are unchanged|nothing about the rule changes)/i.test(words), words);
  A("...with no em or en dashes", !DASHES.test(words));
}

console.log("\n" + (n - fail) + "/" + n + " passed");
process.exit(fail ? 1 : 0);
