/* v5.61 (2026-12-16): two tooling gaps found while shipping v5.60 (the Staff Desk's Camp list); no rule, page or database
   function changed.
   1. tools/sql/client-rpcs.cjs writes check 4b of tools/sql/grant-audit.sql: the RPCs either site calls, which must stay
      executable by authenticated. Its /rpc/x pattern needed a slash before rpc/, so the market's read door,
      rest("rpc/x") in src/s2/js/market.js, matched nothing, and waiver_priority, market_pool, market_club_state and
      market_calendar were in no audit list (all four executable on 2026-12-16, so nothing was broken yet, only unwatched).
      rpc/x now counts after a slash or a quote, and --write added the four to 4b. Checks 4 and 4b, run read-only on
      production on 2026-12-16 with the four in the list: zero rows.
   2. tools/ui/live-model.test.cjs failed one check on main since v5.45 ("the Oct 19 fixture builds with no error logged"):
      the private Oct 19 fixture predates public.season_rules, so its Season 2 row carried no quota_min and model.js logged
      "carries no roster minimums". The fixture's loader now gives its rows the recordings' upgrade (tools/ui/mock v545,
      split out of v511 so both read one definition: 6 F / 4 D / 1 G from Season 2 on, what s2_league answers), and
      model.js's loud check is untouched: a live row without the figure still logs it (the suite pins both modes).
   Run: node tools/audit-reads-fixture-v561.test.cjs */
const fs = require("fs"), path = require("path"), os = require("os"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + JSON.stringify(got).slice(0, 400))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");

console.log("# 1. the audit's client list reads rpc/x after a quote");
const cr = require("./sql/client-rpcs.cjs"), audit = R("tools/sql/grant-audit.sql"), gen = R("tools/sql/client-rpcs.cjs");
const FOUR = ["market_calendar", "market_club_state", "market_pool", "waiver_priority"];
{
  const calls = cr.calls(ROOT), lists = cr.listed(audit), mk = R("src/s2/js/market.js");
  A("market.js reads the four through rest(\"rpc/x\"), the form the slash-only pattern missed", FOUR.every((x) => mk.includes('rest("rpc/' + x + '"')));
  A("...and the generator now finds all four among the RPCs src/s2 calls", FOUR.every((x) => calls.s2.includes(x)), FOUR.filter((x) => !calls.s2.includes(x)));
  A("check 4b lists each of the four once, and check 4's hand list none of them", FOUR.every((x) => lists.gen.filter((y) => y === x).length === 1 && !lists.hand.includes(x)));
  A("nothing either site calls is missing from checks 4 and 4b (" + calls.all.length + " names)", calls.all.length > 150 && calls.all.every((x) => lists.all.includes(x)), calls.all.filter((x) => !lists.all.includes(x)));
}
{
  /* the forms on a scratch tree: what counts, and what must not */
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "client-rpcs-v561-"));
  try {
    fs.mkdirSync(path.join(tmp, "src/live"), { recursive: true }); fs.mkdirSync(path.join(tmp, "src/s2/js"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "src/live/a.js"), 'fetch(URL + "/rest/v1/rpc/slash_read", {});\nvar p = "rpc/" + name;\n');
    fs.writeFileSync(path.join(tmp, "src/s2/js/b.js"), "rest(\"rpc/double_read\", {}); rest('rpc/single_read'); rest(`rpc/tick_read`);\nvar g = grpc/not_a_read; // xrpc/nor_this\n");
    const c = cr.calls(tmp);
    A("rpc/x counts after a slash (as before), a double quote, a single quote or a backtick; never after a letter, and a name built at run time is not found",
      JSON.stringify(c.all) === JSON.stringify(["double_read", "single_read", "slash_read", "tick_read"]), c.all);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
A("the generator's pattern, with its v5.61 note (the old slash-only pattern is gone)",
  gen.includes("/[\\/\"'`]rpc\\/([a-z_0-9]+)/g") && !gen.includes("/\\/rpc\\/([a-z_0-9]+)/g") && /v5\.61: \/rest\/v1\/rpc\/x needed a slash before rpc\/, so the market's read door,/.test(gen));
A("check 4b still checks EXECUTE for authenticated, and says how it is generated",
  /-- 4b\) \(v5\.00 swap\) the same check for every other RPC src\/live or src\/s2 calls\. Generated: node tools\/sql\/client-rpcs\.cjs --write/.test(audit)
  && (audit.match(/where not coalesce\(\(select bool_or\(has_function_privilege\('authenticated', p\.oid, 'EXECUTE'\)\)/g) || []).length >= 2);

console.log("\n# 2. the Oct 19 fixture carries the roster minimums the model needs; live data still fails loud");
const mockSrc = R("tools/ui/mock/index.cjs"), lm = R("tools/ui/live-model.test.cjs"), model = R("src/s2/js/model.js");
{
  const mock = require("./ui/mock/index.cjs");
  const body = { seasons: [{ number: 1, format: "basic" }, { number: 2, format: "basic" }, { number: 3, format: "full" }, { number: 4, format: "basic", quota_min: { F: 1, D: 1, G: 1 } }] };
  const out = mock.v545(body);
  A("v545 gives a row without quota_min what s2_league answers (6/4/1 from Season 2 on in the basic format, null otherwise) and keeps a row's own",
    out === body && JSON.stringify(body.seasons.map((s) => s.quota_min)) === JSON.stringify([null, { F: 6, D: 4, G: 1 }, null, { F: 1, D: 1, G: 1 }]), body.seasons.map((s) => s.quota_min));
  A("...a fresh object each time, so one row's change never reaches another", body.seasons[1].quota_min !== mock.v545({ seasons: [{ number: 2, format: "basic" }] }).seasons[0].quota_min);
  A("v511 runs v545 for the recordings (one definition, still the line the v5.45 tests pin) and the module exports both",
    mockSrc.includes('function v545(body) {\n  body.seasons.forEach((s) => { if (!("quota_min" in s)) s.quota_min = s.number >= 2 && s.format !== "full" ? Object.assign({}, QUOTA_MIN) : null; });\n  return body;\n}')
    && mockSrc.includes('  body.seasons.forEach((s) => { if (!("playoff_field" in s)) s.playoff_field = null; });\n  return v545(body);\n}')
    && /const QUOTA_MIN = \{ F: 6, D: 4, G: 1 \};/.test(mockSrc) && mockSrc.includes("  v511, v545\n};") && typeof mock.v511 === "function");
}
A("the live-model suite loads the fixture through v545 (fixtureIn), and keeps the fixture as recorded beside it (fixtureRaw)",
  lm.includes('const { v511, v545 } = require("./mock/index.cjs");') && lm.includes("const fixtureIn = (c) => { fixtureRaw(c); v545(c.S2DATA); };")
  && lm.includes("const fixtureRaw = (c) => { vm.runInContext(FIXTURE, c); const D = c.S2DATA; D.teams.forEach((t) => { if (!t.seasons) t.seasons = D.seasons.map((x) => ({ n: x.number, division: t.division || null })); }); };"));
A("...and pins the figure the fixture's Season 2 row now carries, and the error for the fixture as recorded and for a live row without it",
  lm.includes('A("the Oct 19 fixture builds with no error logged", F.errors.length === 0, F.errors);')
  && lm.includes("JSON.stringify(MF.RULES.s2.min) === JSON.stringify({ F: 6, D: 4, G: 1 })")
  && lm.includes("fixture mode has no exemption\", said(raw) && raw.S2.M.RULES.s2.min === null") && lm.includes("(live data fails loud)\", said(lb) && lb.S2.M.RULES.s2.min === null"));
A("model.js still logs a rule-set row without whole minimums and leaves min null, in every mode (no fixture or source test in the check)",
  /const q = row\.quota_min, whole = !!q && \["F", "D", "G"\]\.every\(\(g\) => Number\.isInteger\(q\[g\]\) && q\[g\] >= 0\);\n    if \(row\.number >= 2 && row\.format !== "full" && !whole\) \{\n      console\.error\("M\.RULES: " \+ \(row\.name \|\| "Season " \+ row\.number\) \+ "'s row carries no roster minimums \(s2_league seasons quota_min, from public\.season_rules\): " \+ JSON\.stringify\(q\)\);\n    \}/.test(model)
  && /draftRounds: row\.draft_rounds, min: whole \? q : null \}\);/.test(model));

console.log("\n# 3. the changelog");
{
  const ctx = { CG: { ROUTES: {}, AFTER: {} } }; vm.createContext(ctx);
  vm.runInContext(R("src/live/part3_content.js"), ctx);
  const e = ctx.CG.CONTENT.rulebook.changelog.find((x) => x.version === "5.61");
  A("a 5.61 entry dated 2026-12-16, its keys in the order the build reads", !!e && e.dateIso === "2026-12-16" && JSON.stringify(Object.keys(e)) === JSON.stringify(["version", "dateIso", "summary", "items"]), e && Object.keys(e));
  const words = e ? e.summary + " " + e.items.join(" ") : "";
  A("...that says what changed: the permissions audit now watches the market's reads, and the site check's minimums, with no rule change",
    /permissions audit/i.test(words) && /market/i.test(words) && /minimums/i.test(words) && /no rule/i.test(words), words);
  A("...in the house style: no dashes, no spaced hyphens, no code names", !!e && !DASHES.test(words) && !/ - /.test(words) && !/[a-z]+_[a-z_]+|\.cjs|\.js\b|\bv5\d{2}\b/.test(words), words);
}

console.log("\n" + (n - fail) + "/" + n + " passed");
process.exit(fail ? 1 : 0);
