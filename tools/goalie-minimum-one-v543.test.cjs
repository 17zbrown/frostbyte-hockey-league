/* v5.43 (commissioner, 2026-12-12, the day of the Season 2 draft): "allow teams to only have 1 goalie minimum instead of
   2". The Season 2 minimums become six forwards, four defensemen and one goaltender (6/4/2 under v5.34). The database
   figure is public.season_rules quota_min, the one every check reads through roster_min_gap (the draft room's pick check
   and the skipped-pick fill, waivers, claims, bids, trades, the involuntary-shortfall draw); the Season 2 site's figure
   is M.RULES.s2.min (src/s2/js/model.js), which every caption, the draft room's mirror and the trade builder read; the
   rule text is Rules 2.1 and S2.4. Nothing else changes: the roster limit stays fifteen, and the playoff floor of twelve
   games is a separate rule. The SQL ran as a rolled-back rehearsal on production before it was applied (results in the
   record). Browser checks: tools/ui/rulings.test.cjs ("## 12."), draftroom.test.cjs ("the minimums mirror"),
   ports.test.cjs and today.test.cjs.
   Numbering: written and applied as v5.40 (migration v540_goalie_minimum_one, whose body says v5.40); v5.42 shipped
   first, so it ships as v5.43.
   v5.45 re-pin: the site no longer keeps its own copy (S2_SET.min and the draft room's DR_MIN fallback are gone).
   M.RULES.s2.min is the season row's quota_min, which s2_league reads from season_rules
   (sql/2026-12-12-s2-league-quota-min-v545.sql), so "one figure on the Season 2 site" is pinned at the read: the model
   takes the row's figure, s2_league sends season_rules', and season_rules says six, four and one (above). The pages
   still show 6/4/1 in the browser suites, whose recordings get production's answer (tools/ui/mock v511).
   Run: node tools/goalie-minimum-one-v543.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 400))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const RULING = "allow teams to only have 1 goalie minimum instead of 2";

console.log("# the database record");
const sql = R("sql/2026-12-12-goalie-minimum-one-v543.sql");
const code = sql.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
A("it quotes the ruling", sql.includes('"' + RULING + '"'));
A("one anchored patch on season_rules: 'G', 2 becomes 'G', 1, the anchor asserted once",
  code.includes("pg_get_functiondef('public.season_rules(uuid)'::regprocedure)")
  && code.includes("a text := $a$                     'quota_min', jsonb_build_object('F', 6, 'D', 4, 'G', 2),$a$;")
  && code.includes("                     'quota_min', jsonb_build_object('F', 6, 'D', 4, 'G', 1),$b$;")
  && /if n <> 1 then raise exception 'v5\.40: season_rules anchor found % times', n;/.test(code) && /execute replace\(v_def, a, b\);/.test(code));
A("the new line carries the ruling in a v5.40 comment, and the v5.34 comment above it stays (checked after the patch)",
  sql.includes('/* v5.40 (commissioner, 2026-12-12): "' + RULING + '" */') && /the v5\.34 ruling comment is gone from season_rules/.test(code));
A("self-checks: Season 2 reads 6/4/1, its other rules unmoved, Season 1 without minimums, every club measured against one",
  code.includes(`r->'quota_min' <> '{"F":6,"D":4,"G":1}'::jsonb`) && /\(r->>'roster_max'\)::int <> 15/.test(code) && /\(r->>'draft_rounds'\)::int <> 13/.test(code)
  && /public\.playoff_min_gp\(s2\) <> 12/.test(code) && /public\.season_rules\(s1\) \? 'quota_min'/.test(code)
  && /greatest\(1 - \(select count\(\*\) from public\.roster_spots rs/.test(code) && /public\.roster_min_gap\(s2, c\.team_id\)->>'G'/.test(code));
A("no exception handler, so a failed check aborts the migration", !/exception\s+when/i.test(code));
A("rehearsal recorded, before the draft, rolled back", /REHEARSAL \(2026-12-12 ~4:22 PM ET, before the Season 2 draft/.test(sql) && /quota_min 6\/4\/2 -> 6\/4\/1/.test(sql) && /Read after: season_rules still said 6\/4\/2/.test(sql));
A("applied under its migration name (written as v5.40, ships as v5.43) and the grant audit recorded", /Applied as migration v540_goalie_minimum_one/.test(sql) && /so this ships as v5\.43\. The body below is/.test(sql) && /grant-audit\.sql returned zero rows/.test(sql));
A("no em or en dashes in the record", !DASHES.test(sql));
A("the v5.34 record is left as it was (its 6/4/2 patch is history)", /'quota_min', jsonb_build_object\('F', 6, 'D', 4, 'G', 2\),\$b\$\),/.test(R("sql/2026-12-11-season2-rules-v534.sql")));

console.log("\n# one figure on the Season 2 site");
const model = R("src/s2/js/model.js"), league = R("src/s2/js/pages/league.js");
/* v5.45 re-pin: the figure is read, not written: the rule set holds no minimums, s2Rules takes the row's quota_min, the
   league read sends season_rules' quota_min, and the recordings' upgrade gives production's 6/4/1 */
A("M.RULES.s2.min is the season row's quota_min (season_rules: six, four and one), with no copy in the rule set",
  /s2: \(S2_SET = \{ poolNight: 3, ownMin: 3,/.test(model) && /const q = row\.quota_min, whole = /.test(model) && /draftRounds: row\.draft_rounds, min: whole \? q : null \}\);/.test(model)
  && R("sql/2026-12-12-s2-league-quota-min-v545.sql").includes("'quota_min', public.season_rules(s.id)->'quota_min',")
  && /const QUOTA_MIN = \{ F: 6, D: 4, G: 1 \};/.test(R("tools/ui/mock/index.cjs")));
A("...with the ruling in its comment", model.includes('v5.43\n       (commissioner, 2026-12-12): "' + RULING + '", so 6 F / 4 D / 1 G.'));
A("the draft room keeps no fallback copy (v5.45: DR_MIN is gone; the Season page's draft door reads M.RULES.s2.min when it draws)",
  !/var DR_MIN\b/.test(league) && !/DR_MIN[.:,]/.test(league.replace(/\/\*[\s\S]*?\*\//g, "")) && (league.match(/word\(M\.RULES\.s2\.min\.[FDG]\)/g) || []).length === 3);
{
  /* no copy of the two-goaltender minimum is left in the site's code (the full format's 9/6/2 quota is a maximum and stays) */
  const files = [];
  const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).forEach((e) => {
    const p = d + "/" + e.name; if (e.isDirectory()) { if (e.name !== "data") walk(p); } else if (/\.js$/.test(e.name) && p !== "src/s2/js/rulebook.js") files.push(p); });
  walk("src/s2/js"); walk("src/live");
  const left = files.filter((f) => /\bF: ?6, ?D: ?4, ?G: ?2\b|'G', ?2\)|min[^\n]{0,40}G: ?2\b/.test(R(f).replace(/\/\*[\s\S]*?\*\//g, "")));
  A("no 6/4/2 minimum left in src/s2/js or src/live (comments aside)", files.length > 20 && left.length === 0, left);
}
A("the trade reading words the goaltender figure by count (it read \"2 goaltender\" under v5.34)",
  R("src/s2/js/trade.js").includes("M().RULES.s2.min.G + (M().RULES.s2.min.G === 1 ? ' goaltender' : ' goaltenders') + ', and the payroll"));
A("the captions that print the figure say \"goaltender\" at one: Team HQ, the camp page, the Staff Desk, Season doors, draft room",
  /s2\.min\.G \+ \(s2\.min\.G === 1 \? " goaltender" : " goaltenders"\)/.test(R("src/s2/js/pages/hq.js"))
  && /M\.RULES\.s2\.min\.G\) \+ \(M\.RULES\.s2\.min\.G === 1 \? " goaltender" : " goaltenders"\)/.test(R("src/s2/js/pages/camp.js"))
  && (R("src/s2/js/pages/desk.js").match(/cs0\.mins\.G \+ \(cs0\.mins\.G === 1 \? " goaltender" : " goaltenders"\)/g) || []).length === 2
  && /\(M\.RULES\.s2\.min\.G === 1 \? " goaltender" : " goaltenders"\) \+ " inside its "/.test(league) && /r\.min\.G === 1 \? " goaltender" : " goaltenders"/.test(league)
  && /mn\.G === 1 \? " goaltender" : " goaltenders"/.test(R("src/s2/js/pages/draft.js")) && /g === "G" \? "a goaltender"/.test(R("src/s2/js/pages/draft.js")));
A("the classic site reads the figure from season_rules and words it by count", /CG\.ROSTER_MIN = _sr\.quota_min \|\| null;/.test(R("src/live/part_live.js")) && /n\+" "\+\(n === 1 \? one : many\)/.test(R("src/live/part_live.js")));

console.log("\n# the rulebook, as the site renders it");
{
  const ctx = { CG: { ROUTES: {}, AFTER: {} } }; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  const RENDER = R("src/live/part5b_public2.js").match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/g) || [];
  vm.runInContext(RENDER[0], ctx);
  const book = ctx.CG.rulebookForFormat(ctx.CG.CONTENT.rulebook, "basic");
  const sec = (id) => (book.chapters.flatMap((c) => c.sections).find((s) => s.id === id) || { paragraphs: [] }).paragraphs.join(" ");
  const s2 = (book.chapters.find((c) => c.num === "S2") || { sections: [] }).sections.map((s) => s.paragraphs.join(" ")).join(" ");
  A("S2.4: at least six (6) forwards, four (4) defensemen and one (1) goaltender, fifteen spots",
    /Every roster must include at least six \(6\) forwards, four \(4\) defensemen and one \(1\) goaltender from the draft onward, through the end of the playoffs, and no position group has a maximum;/.test(sec("S2.4"))
    && /roster limit is fifteen \(15\) players/.test(sec("S2.4")) && /within its fifteen roster spots/.test(sec("S2.4")), sec("S2.4").slice(0, 300));
  A("2.1: Season 2's minimums of six (6) forwards, four (4) defensemen and one (1) goaltender",
    /For Season 2 the commissioner has set the roster at fifteen \(15\) players for the whole season, with minimums of six \(6\) forwards, four \(4\) defensemen and one \(1\) goaltender, no maximum in any position group/.test(sec("2.1")), sec("2.1").slice(0, 600));
  A("no two-goaltender minimum left in Chapter S2 or Rule 2.1", !/two \(2\) goaltenders/.test(s2 + sec("2.1")));
  A("the full format's two goaltenders stay in Appendix A (a maximum of another format, not this rule)", /two \(2\) goaltenders/.test(JSON.stringify(book.chapters.filter((c) => /^A/.test(String(c.num))))));
  A("no em or en dashes in the changed sections", !DASHES.test(sec("S2.4") + sec("2.1")));
  const e = (ctx.CG.CONTENT.rulebook.changelog || []).find((x) => x.version === "5.43"), ej = JSON.stringify(e || {});
  A("5.43 has a changelog entry dated 2026-12-12 naming one goaltender and Rules S2.4 and 2.1", !!e && e.dateIso === "2026-12-12" && /one goaltender/.test(e.summary || "") && /S2\.4/.test(ej) && /2\.1/.test(ej) && !DASHES.test(ej), ej.slice(0, 300));
  const s2js = R("src/s2/js/rulebook.js");
  A("the Season 2 site's rulebook is rebuilt with it", s2js.includes("four (4) defensemen and one (1) goaltender from the draft onward") && !s2js.includes("four (4) defensemen and two (2) goaltenders from the draft onward"));
}

console.log("\n" + (n - fail) + "/" + n + " passed");
if (fail) { console.log(fail + " FAILED"); process.exit(1); }
