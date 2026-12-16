/* v5.62 (2026-12-16): Season 2 wording that still described old rules, found while shipping v5.60 (the Staff Desk's Camp list).
   1. Rule S2.6 said a player with no bid "stays eligible for the next bidding event without playing six more games". Six was
      the 2026-11-02 figure; v5.34d made bid eligibility three games (commissioner, 2026-12-12: "TC players need 3 games played
      to be eligible for Saturday bidding but drafted players only need 1 game played before they can be moved"), and
      eligibility counts the season's box-score games at any club (market_pool), so an unbid player owes no games at all.
      Production read mk.bid_gp 3 for Season 2 on 2026-12-16. The bid room's recap said the same ("without six more games").
   2. The Control Center's sign-up step said "Late sign-ups are placed in rotation: every club receives one before any club
      receives a second", Season 1's Rule 2.8 rotation (v3.89). From Season 2 on a late sign-up joins the training camp pool
      (Rule S2.3) and reaches a club by a request for one game (S2.5), Saturday bidding (S2.6) or a commissioner's assignment
      (S2.4, v5.60).
   3. The league office's roster removal (admin_remove_from_roster) called a Season 2 player "a free agent (Rule 2.2)" in their
      bell and on the transaction wire; a market season has no free agents (Rule S2.5), and the removal already puts the player
      in the training camp pool. The SQL ran as a rolled-back rehearsal on production before it was applied (results recorded
      in sql/2026-12-16-office-removal-pool-v562.sql).
   Pins the rule in the source, in both rendered formats and in the Season 2 site's copy of the book, the bid room's note
   (run as written, both branches), the Control Center's line, a sweep of the Season 2 site, the SQL record and its
   rehearsal, and the changelog entry, found by its version.
   Built as v5.61; a parallel release shipped that number first, so this ships as v5.62. The SQL keeps v5.61 inside, as applied.
   Run: node tools/s2-stale-wording-v562.test.cjs */
const fs = require("fs"), path = require("path"), vm = require("vm");
let fail = 0, n = 0;
const A = (name, cond, got) => { n++; if (cond) console.log("ok   " + name); else { fail++; console.log("FAIL " + name + (got === undefined ? "" : "  got: " + String(got).slice(0, 240))); } };
const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const DASHES = new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]");
const PRONOUN = /\b(he|his|him|she|her|hers)\b/i;
const count = (s, a) => s.split(a).length - 1;
/* code and copy only: a v5.62 comment quotes the old words on purpose (comments keep the history), so block comments and
   whole-line // comments are left out before a sweep */
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const NEW_RULE = "A player who receives no bid during the event returns to the training camp pool and stays eligible for the next bidding event, with no further games required.";
const OLD_RULE = "without playing six more games";

console.log("1. Rule S2.6");
/* eval reads the project's own rulebook source and renderer, as tools/s2-holiday-bidding-v433.test.cjs does; nothing else */
global.window = global; global.CG = {}; eval(R("src/live/part3_content.js"));
const rb = CG.CONTENT.rulebook, sec = (id) => [].concat(...rb.chapters.map((c) => c.sections || [])).find((x) => x.id === id) || { paragraphs: [] };
eval(R("src/live/part5b_public2.js").match(/CG\.rulebookForFormat = function\(rb, fmt\)\{[\s\S]*?\n\};/)[0]);
const s26 = sec("S2.6"), p0 = s26.paragraphs[0] || "";
A("the source says an unbid player stays eligible with no further games required", p0.endsWith(" " + NEW_RULE), p0.slice(-200));
A("...and no longer says six more games", !p0.includes(OLD_RULE) && !/six more games/.test(R("src/live/part3_content.js")));
A("...beside the eligibility it carries over: at least three (3) games", /Only a pool player who has played at least three \(3\) games may be bid on\./.test(p0));
A("...the figure Rule S2.5 gives too (three (3) games, both places)", /a pool player who reaches three \(3\) games becomes eligible for the weekly bidding event \(Rule S2\.6\)/.test(sec("S2.5").paragraphs[0] || "") &&
  /including toward the three \(3\) games of Rule S2\.6/.test(sec("S2.5").paragraphs[2] || ""));
A("S2.6 has no full text of its own, so both formats read this paragraph", !s26.full);
for (const fmt of ["basic", "full"]) {
  const b = JSON.stringify(CG.rulebookForFormat(rb, fmt).chapters);
  A("the rendered " + fmt + " book carries the new sentence and not the old", b.includes(NEW_RULE) && !b.includes(OLD_RULE));
}
{
  const ctx = {}; ctx.window = ctx; vm.createContext(ctx); vm.runInContext(R("src/s2/js/rulebook.js"), ctx);
  const book = JSON.stringify(ctx.S2.RB.chapters);
  A("the Season 2 site's book (src/s2/js/rulebook.js, rebuilt) carries it too", book.includes(NEW_RULE) && !book.includes(OLD_RULE));
}
A("no dash as punctuation or gendered pronoun in S2.6", !DASHES.test(p0) && !/ - /.test(p0) && !PRONOUN.test(p0));

console.log("\n2. The bid room's note on players back in the pool");
{
  const src = R("src/s2/js/pages/bidding.js");
  const fn = src.match(/  function backNote\(R\) \{[\s\S]*?\n  \}\n/);
  A("backNote is defined once", !!fn && count(src, "function backNote(") === 1);
  A("...and the closed night's recap reads it under Back to the pool", /Back to the pool<span class="num">' \+ back\.length \+ '<\/span><\/h3><p class="bd-note">' \+ backNote\(R\) \+ '<\/p>/.test(src));
  const run = (next) => { const box = { R: { night: { key: "2026-12-19" } }, out: null };
    vm.runInNewContext(fn[0] + "\nout = backNote(R);", Object.assign(box, { nextAfter: (k) => (k === "2026-12-19" ? next : "wrong key") })); return box.out; };
  const withNext = run({ key: "2027-01-09", label: "Saturday, January 9" }), last = run(null);
  A("with a bid night after this one: they stay eligible for it, with no more games needed",
    withNext === "No bid, so they stay in the training camp pool and stay eligible for the next bid night, with no more games needed.", withNext);
  A("after the last bid night before the movement deadline: no next night is promised, single-game requests are named (Rule S2.5)",
    last === "No bid, so they stay in the training camp pool. No bid night is left before the movement deadline, so clubs request them for single games (Rule S2.5).", last);
  A("the page's code and copy no longer say six more games", !/six more games/i.test(code(src)));
  A("...and the note's words carry no dash or gendered pronoun", !DASHES.test(fn[0]) && !PRONOUN.test(withNext + last));
}

console.log("\n3. The Control Center's sign-up step");
{
  const src = R("src/s2/js/pages/control.js");
  const i = src.indexOf('else if (s.key === "signups") {'), j = src.indexOf('else if (s.key === "draft")', i);
  const step = i >= 0 && j > i ? src.slice(i, j) : "";
  A("the sign-up step is found once", step && count(src, 'else if (s.key === "signups") {') === 1);
  A("Season 1's rotation sentence is gone from the code and copy", !/placed in rotation/.test(code(src)) && !/before any club receives a second/.test(code(src)));
  A("late sign-ups join the training camp pool (Rule S2.3)", step.includes("'<p class=\"t-sub\">Late sign-ups join the training camp pool (Rule S2.3). "));
  A("...reach a club by a single-game request (S2.5) or Saturday bidding once they have the bid games, read from mk.bid_gp (S2.6)",
    step.includes("Clubs can request them for single games (Rule S2.5) or bid on them on a Saturday once they have played ' +\n          S2.market.bidGames() + \" (Rule S2.6)"));
  A("...or the commissioner's assignment (S2.4), and Season 1's count stays for scale", step.includes(", and you can assign one to a club (Rule S2.4).\" + (s1s ? \" Season 1 for scale: \""));
  A("the bid-games row's comment no longer calls the figure six", !/\/\* six games this season at any club/.test(src) && /mk\.bid_gp: six by the 2026-11-02 ruling, three since v5\.34d/.test(src));
}

console.log("\n4. The Season 2 site, swept");
{
  const files = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(path.join(d, e.name)) : /\.js$/.test(e.name) ? [path.join(d, e.name)] : []);
  /* the book's chapters are read from S2.RB below: its version history keeps the v3.89 and v3.92 summaries of Season 1's
     rotation, which are history */
  const STALE = /six more games|without six|placed in rotation|receives one before any club receives a second/i;
  const hits = files("src/s2/js").filter((f) => !/rulebook\.js$/.test(f) && STALE.test(code(R(f))));
  A("no Season 2 page's code or copy says six more games or places late sign-ups in rotation", hits.length === 0, hits.join(", "));
  const ctx = {}; ctx.window = ctx; vm.createContext(ctx); vm.runInContext(R("src/s2/js/rulebook.js"), ctx);
  A("...nor any chapter of the Season 2 site's book", !STALE.test(JSON.stringify(ctx.S2.RB.chapters)));
  A("the old v4.33 pin was moved to the new sentence, not loosened",
    /stays eligible for the next bidding event, with no further games required\\\./.test(R("tools/s2-holiday-bidding-v433.test.cjs")) && !/without playing six more games\\\./.test(R("tools/s2-holiday-bidding-v433.test.cjs")));
}

console.log("\n5. The database: admin_remove_from_roster in a market season");
{
  const sql = R("sql/2026-12-16-office-removal-pool-v562.sql"), reh = R("sql/2026-12-16-office-removal-pool-v562.rehearsal.sql");
  const body = sql.slice(sql.indexOf("do $patch$"));
  const va = body.slice(body.indexOf("v_a text[] := array["), body.indexOf("v_b text[] := array[")), vb = body.slice(body.indexOf("v_b text[] := array["), body.indexOf("v_def text;"));
  A("two anchors, each on the full lines of the v4.17b text: the free-agent bell and the wire line",
    count(va, "$q$") === 4 && va.includes("'You are a free agent',") && va.includes("': any club may sign you, at the salary you were earning (Rule 2.2).' end,\n    'manager', 'freeagents');$q$") &&
    va.includes("$q$      || coalesce(' from ' || v_club, '') || '; they are a free agent (Rule 2.2)');$q$"));
  A("each anchor must match exactly once or the migration raises", /if v_n <> 1 then raise exception 'v5\.61 admin_remove_from_roster patch %: anchor found % times'/.test(body));
  A("in a market season the bell says the training camp pool and links the pool page (manager/freeagents is #/camp)",
    vb.includes("if public.market_on(v_season.id) then\n    perform public.create_notification(p_profile, 'waive', 'You are in the training camp pool',\n      'The league office removed you from '||coalesce(v_club, 'your club')||'. You are now in the training camp pool (Rule S2.5).',\n      'manager', 'freeagents');\n  else"));
  A("...and the wire line says it too", vb.includes("|| case when public.market_on(v_season.id) then '; they are now in the training camp pool (Rule S2.5)'\n              else '; they are a free agent (Rule 2.2)' end);$q$"));
  A("a season the market does not run keeps the v4.17b words byte for byte (the whole first anchor sits inside the else)",
    vb.includes("  else\n" + va.slice(va.indexOf("$q$") + 3, va.indexOf("$q$,")) + "\n  end if;$q$"));
  A("the S2 site maps manager/freeagents to the training camp pool page", /"hub\/freeagents": "#\/camp"/.test(R("src/s2/js/core.js")));
  A("self-checks raise on a missing patch, the free-agent words not kept once, or changed rights, settings or grants",
    /do \$chk\$/.test(body) && /market_on read % times, expected 2/.test(body) && /the training camp pool words are missing/.test(body) &&
    /not there exactly once/.test(body) && body.includes("p.proconfig is distinct from array['search_path=public']") &&
    body.includes("'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'"));
  A("the new words carry no dash or gendered pronoun", !DASHES.test(vb) && !PRONOUN.test(vb.replace(/--.*$/gm, "")));
  A("the rehearsal is recorded: one transaction rolled back by a closing raise, T1 to T4, and the result line",
    /one transaction on the live\n-- database/.test(sql) && /rolled back by a\n-- closing raise/.test(sql) && /T1 the door returned/.test(sql) && /T4 the player was in market_pool/.test(sql) &&
    /Result: REHEARSAL OK \(T1 to T4 as above; patched prosrc md5 8687aa66b1385085b1d506c870b2324e\)/.test(sql));
  A("...then applied, with the grant audit at zero rows",
    /Applied as migration v561_office_removal_pool/.test(sql) && /tools\/sql\/grant-audit\.sql returned zero rows\./.test(sql));
  const carried = reh.slice(reh.indexOf("-- ---- record text begins ----\n") + 32, reh.indexOf("-- ---- record text ends ----"));
  A("the rehearsal carries the record's text from do $patch$ byte for byte", carried === body, carried.length + " vs " + body.length);
  const probe = reh.slice(reh.indexOf("do $probe$"));
  A("...and its probe ends in an uncaught raise, with no exception handler anywhere",
    /raise exception 'REHEARSAL OK: %', out::text;\nend \$probe\$;\s*$/.test(probe) && !/exception\s+when/i.test(reh));
  A("...acts as a commissioner through the API's role and claims, on a Colorado forward who holds no seat",
    probe.includes("execute 'set local role authenticated';") && probe.includes("t.code = 'COL'") && probe.includes("public.pos_group(rs.position) = 'F'") &&
    probe.includes("rs.profile_id is distinct from t.owner_profile_id") && probe.includes("rs.profile_id is distinct from t.agm_profile_id"));
  A("...and keeps the player's gamertag out of the repo (reported as <tag>)", probe.includes("'<tag>'") && !/gamertag ['"]/.test(sql));
}

console.log("\n6. The changelog");
{
  const e = rb.changelog.find((c) => c.version === "5.62") || {};
  A("entry 5.62, in key order", e.version === "5.62" && JSON.stringify(Object.keys(e)) === JSON.stringify(["version", "dateIso", "summary", "items"]));
  const t = JSON.stringify(e);
  A("...naming Rule S2.6, the three games, the Control Center's late sign-ups and the removal notice", /Rule S2\.6/.test(t) && /three \(3\) games|three games/.test(t) &&
    /late sign-ups?/i.test(t) && /training camp pool/.test(t) && /Rule S2\.5/.test(t));
  A("...with no dash or gendered pronoun", !DASHES.test(t) && !/ - /.test(t) && !PRONOUN.test(t));
}

console.log(fail ? `\n${fail} of ${n} FAILED` : `\nall ${n} passed`);
process.exit(fail ? 1 : 0);
